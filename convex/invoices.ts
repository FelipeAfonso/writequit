import {
	query,
	mutation,
	internalQuery,
	internalMutation
} from './_generated/server';
import type { QueryCtx, MutationCtx } from './_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { getCurrentUser, getCurrentUserOrThrow } from './users.js';

const invoiceStatusValidator = v.union(
	v.literal('draft'),
	v.literal('sent'),
	v.literal('paid')
);

function serializeInvoice(inv: Doc<'invoices'>) {
	return {
		id: inv._id,
		invoiceNumber: inv.invoiceNumber,
		status: inv.status,
		startDate: inv.startDate,
		startDateIso: new Date(inv.startDate).toISOString(),
		endDate: inv.endDate,
		endDateIso: new Date(inv.endDate).toISOString(),
		fromName: inv.fromName,
		fromEmail: inv.fromEmail,
		fromAddress: inv.fromAddress ?? null,
		clientName: inv.clientName,
		clientAddress: inv.clientAddress ?? null,
		hourlyRate: inv.hourlyRate,
		currency: inv.currency,
		lineItems: inv.lineItems,
		subtotal: inv.subtotal,
		total: inv.total,
		paymentTerms: inv.paymentTerms ?? null,
		dueDate: inv.dueDate ?? null,
		dueDateIso:
			inv.dueDate !== undefined ? new Date(inv.dueDate).toISOString() : null,
		notes: inv.notes ?? null,
		createdAt: inv.createdAt
	};
}

// ── Helpers ─────────────────────────────────────────────────────────

/** Compute the next sequential invoice number for a user. */
async function computeNextNumber(
	ctx: QueryCtx | MutationCtx,
	userId: Id<'users'>
) {
	const existing = await ctx.db
		.query('invoices')
		.withIndex('by_userId', (q) => q.eq('userId', userId))
		.collect();

	const nextNum = existing.length + 1;
	return `INV-${String(nextNum).padStart(3, '0')}`;
}

// ── Queries ────────────────────────────────────────────────────────

/** Get the next suggested invoice number for the current user. */
export const getNextNumber = query({
	args: {},
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return 'INV-001';
		return await computeNextNumber(ctx, user._id);
	}
});

/** List all invoices for the current user, newest first. */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return [];

		const invoices = await ctx.db
			.query('invoices')
			.withIndex('by_userId_createdAt', (q) => q.eq('userId', user._id))
			.collect();

		// Newest first
		invoices.sort((a, b) => b.createdAt - a.createdAt);

		return invoices;
	}
});

/** Get a single invoice by ID. */
export const get = query({
	args: { id: v.id('invoices') },
	handler: async (ctx, args) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return null;

		const invoice = await ctx.db.get(args.id);
		if (invoice === null || invoice.userId !== user._id) return null;

		return invoice;
	}
});

// ── Mutations ──────────────────────────────────────────────────────

const lineItemValidator = v.object({
	label: v.string(),
	hours: v.optional(v.number()),
	quantity: v.optional(v.number()),
	unitPrice: v.optional(v.number()),
	amount: v.number()
});

/** Create a new invoice with all data captured at creation time. */
export const create = mutation({
	args: {
		invoiceNumber: v.optional(v.string()),
		startDate: v.number(),
		endDate: v.number(),
		fromName: v.string(),
		fromEmail: v.string(),
		fromAddress: v.optional(v.string()),
		clientName: v.string(),
		clientAddress: v.optional(v.string()),
		hourlyRate: v.number(),
		currency: v.string(),
		lineItems: v.array(lineItemValidator),
		subtotal: v.number(),
		total: v.number(),
		paymentTerms: v.optional(v.string()),
		dueDate: v.optional(v.number()),
		notes: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);
		const userId = user._id;

		// Use user-provided invoice number or generate sequential one
		const invoiceNumber =
			args.invoiceNumber?.trim() || (await computeNextNumber(ctx, userId));

		const id = await ctx.db.insert('invoices', {
			invoiceNumber,
			status: 'draft',
			startDate: args.startDate,
			endDate: args.endDate,
			fromName: args.fromName,
			fromEmail: args.fromEmail,
			fromAddress: args.fromAddress,
			clientName: args.clientName,
			clientAddress: args.clientAddress,
			hourlyRate: args.hourlyRate,
			currency: args.currency,
			lineItems: args.lineItems,
			subtotal: args.subtotal,
			total: args.total,
			paymentTerms: args.paymentTerms,
			dueDate: args.dueDate,
			notes: args.notes,
			userId,
			createdAt: Date.now()
		});

		return id;
	}
});

/** Update an invoice's contents. */
export const update = mutation({
	args: {
		id: v.id('invoices'),
		invoiceNumber: v.string(),
		fromName: v.string(),
		fromEmail: v.string(),
		fromAddress: v.optional(v.string()),
		clientName: v.string(),
		clientAddress: v.optional(v.string()),
		hourlyRate: v.number(),
		currency: v.string(),
		lineItems: v.array(lineItemValidator),
		subtotal: v.number(),
		total: v.number(),
		paymentTerms: v.optional(v.string()),
		dueDate: v.optional(v.number()),
		notes: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);

		const invoice = await ctx.db.get(args.id);
		if (invoice === null || invoice.userId !== user._id) {
			throw new Error('Invoice not found');
		}

		// List optional fields explicitly: patching a key to `undefined`
		// removes it, which lets an edit clear a previously set value.
		await ctx.db.patch(args.id, {
			invoiceNumber: args.invoiceNumber,
			fromName: args.fromName,
			fromEmail: args.fromEmail,
			fromAddress: args.fromAddress,
			clientName: args.clientName,
			clientAddress: args.clientAddress,
			hourlyRate: args.hourlyRate,
			currency: args.currency,
			lineItems: args.lineItems,
			subtotal: args.subtotal,
			total: args.total,
			paymentTerms: args.paymentTerms,
			dueDate: args.dueDate,
			notes: args.notes
		});
	}
});

/** Update an invoice's status. */
export const updateStatus = mutation({
	args: {
		id: v.id('invoices'),
		status: v.union(v.literal('draft'), v.literal('sent'), v.literal('paid'))
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);

		const invoice = await ctx.db.get(args.id);
		if (invoice === null || invoice.userId !== user._id) {
			throw new Error('Invoice not found');
		}

		await ctx.db.patch(args.id, { status: args.status });
	}
});

/** Delete an invoice permanently. */
export const remove = mutation({
	args: { id: v.id('invoices') },
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);

		const invoice = await ctx.db.get(args.id);
		if (invoice === null || invoice.userId !== user._id) {
			throw new Error('Invoice not found');
		}

		await ctx.db.delete(args.id);
	}
});

// ── Internal functions (MCP endpoint — authenticated by API key) ───

const mcpLineItemInputValidator = v.object({
	label: v.string(),
	hours: v.optional(v.number()),
	quantity: v.optional(v.number()),
	unitPrice: v.optional(v.number()),
	amount: v.optional(v.number())
});

function normalizeLineItems(
	items: {
		label: string;
		hours?: number;
		quantity?: number;
		unitPrice?: number;
		amount?: number;
	}[],
	hourlyRate: number
) {
	if (items.length === 0) {
		throw new Error('Invoice must include at least one line item');
	}
	return items.map((item) => {
		const label = item.label.trim();
		if (label.length === 0) {
			throw new Error('Line item label cannot be empty');
		}
		let amount = item.amount;
		if (amount === undefined) {
			if (item.hours !== undefined) {
				amount = Math.round(item.hours * hourlyRate * 100) / 100;
			} else if (item.quantity !== undefined && item.unitPrice !== undefined) {
				amount = Math.round(item.quantity * item.unitPrice * 100) / 100;
			} else {
				throw new Error(
					`Line item "${label}" must specify "amount", "hours", or both "quantity" and "unitPrice"`
				);
			}
		}
		return {
			label,
			hours: item.hours,
			quantity: item.quantity,
			unitPrice: item.unitPrice,
			amount
		};
	});
}

export const listForUser = internalQuery({
	args: {
		userId: v.id('users'),
		status: v.optional(invoiceStatusValidator),
		limit: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		const limit = Math.min(Math.max(args.limit ?? 50, 1), 100);
		let invoices = await ctx.db
			.query('invoices')
			.withIndex('by_userId_createdAt', (q) => q.eq('userId', args.userId))
			.collect();

		if (args.status !== undefined) {
			invoices = invoices.filter((inv) => inv.status === args.status);
		}

		invoices.sort((a, b) => b.createdAt - a.createdAt);
		return invoices.slice(0, limit).map(serializeInvoice);
	}
});

export const getForUser = internalQuery({
	args: { userId: v.id('users'), id: v.id('invoices') },
	handler: async (ctx, args) => {
		const invoice = await ctx.db.get(args.id);
		if (invoice === null || invoice.userId !== args.userId) return null;
		return serializeInvoice(invoice);
	}
});

export const getNextNumberForUser = internalQuery({
	args: { userId: v.id('users') },
	handler: async (ctx, args) => {
		return { invoiceNumber: await computeNextNumber(ctx, args.userId) };
	}
});

export const createForUser = internalMutation({
	args: {
		userId: v.id('users'),
		invoiceNumber: v.optional(v.string()),
		startDate: v.number(),
		endDate: v.number(),
		fromName: v.optional(v.string()),
		fromEmail: v.optional(v.string()),
		fromAddress: v.optional(v.string()),
		clientName: v.string(),
		clientAddress: v.optional(v.string()),
		hourlyRate: v.optional(v.number()),
		currency: v.optional(v.string()),
		lineItems: v.array(mcpLineItemInputValidator),
		subtotal: v.optional(v.number()),
		total: v.optional(v.number()),
		paymentTerms: v.optional(v.string()),
		dueDate: v.optional(v.number()),
		notes: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const user = await ctx.db.get(args.userId);
		const settings = await ctx.db
			.query('userSettings')
			.withIndex('by_userId', (q) => q.eq('userId', args.userId))
			.unique();

		const fromName = (args.fromName ?? user?.name ?? '').trim();
		if (fromName.length === 0) {
			throw new Error('fromName is required (or set your user name first)');
		}
		const fromEmail = (args.fromEmail ?? user?.email ?? '').trim();
		const clientName = args.clientName.trim();
		if (clientName.length === 0) {
			throw new Error('clientName cannot be empty');
		}

		const hourlyRate = args.hourlyRate ?? settings?.defaultHourlyRate ?? 0;
		const currency = (
			args.currency ??
			settings?.defaultCurrency ??
			'USD'
		).trim();
		const lineItems = normalizeLineItems(args.lineItems, hourlyRate);
		const computedSubtotal =
			Math.round(lineItems.reduce((sum, item) => sum + item.amount, 0) * 100) /
			100;
		const subtotal = args.subtotal ?? computedSubtotal;
		const total = args.total ?? subtotal;

		const invoiceNumber =
			args.invoiceNumber?.trim() || (await computeNextNumber(ctx, args.userId));

		const id = await ctx.db.insert('invoices', {
			invoiceNumber,
			status: 'draft',
			startDate: args.startDate,
			endDate: args.endDate,
			fromName,
			fromEmail,
			fromAddress: args.fromAddress ?? settings?.invoiceFromAddress,
			clientName,
			clientAddress: args.clientAddress,
			hourlyRate,
			currency,
			lineItems,
			subtotal,
			total,
			paymentTerms: args.paymentTerms ?? settings?.defaultPaymentTerms,
			dueDate: args.dueDate,
			notes: args.notes,
			userId: args.userId,
			createdAt: Date.now()
		});

		const created = await ctx.db.get(id);
		if (created === null) throw new Error('Invoice not found after create');
		return serializeInvoice(created);
	}
});

export const updateForUser = internalMutation({
	args: {
		userId: v.id('users'),
		id: v.id('invoices'),
		invoiceNumber: v.optional(v.string()),
		fromName: v.optional(v.string()),
		fromEmail: v.optional(v.string()),
		fromAddress: v.optional(v.union(v.string(), v.null())),
		clientName: v.optional(v.string()),
		clientAddress: v.optional(v.union(v.string(), v.null())),
		hourlyRate: v.optional(v.number()),
		currency: v.optional(v.string()),
		lineItems: v.optional(v.array(mcpLineItemInputValidator)),
		subtotal: v.optional(v.number()),
		total: v.optional(v.number()),
		paymentTerms: v.optional(v.union(v.string(), v.null())),
		dueDate: v.optional(v.union(v.number(), v.null())),
		notes: v.optional(v.union(v.string(), v.null()))
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.get(args.id);
		if (existing === null || existing.userId !== args.userId) {
			throw new Error('Invoice not found');
		}

		const hourlyRate = args.hourlyRate ?? existing.hourlyRate;
		const lineItems =
			args.lineItems !== undefined
				? normalizeLineItems(args.lineItems, hourlyRate)
				: existing.lineItems;

		const computedSubtotal =
			Math.round(lineItems.reduce((sum, item) => sum + item.amount, 0) * 100) /
			100;
		const subtotal =
			args.subtotal ??
			(args.lineItems !== undefined ? computedSubtotal : existing.subtotal);
		const total =
			args.total ??
			(args.lineItems !== undefined || args.subtotal !== undefined
				? subtotal
				: existing.total);

		const patch: Record<string, unknown> = {
			hourlyRate,
			lineItems,
			subtotal,
			total
		};

		if (args.invoiceNumber !== undefined) {
			const num = args.invoiceNumber.trim();
			if (num.length === 0) throw new Error('invoiceNumber cannot be empty');
			patch.invoiceNumber = num;
		}
		if (args.fromName !== undefined) {
			const name = args.fromName.trim();
			if (name.length === 0) throw new Error('fromName cannot be empty');
			patch.fromName = name;
		}
		if (args.fromEmail !== undefined) patch.fromEmail = args.fromEmail.trim();
		if (args.fromAddress !== undefined)
			patch.fromAddress = args.fromAddress ?? undefined;
		if (args.clientName !== undefined) {
			const name = args.clientName.trim();
			if (name.length === 0) throw new Error('clientName cannot be empty');
			patch.clientName = name;
		}
		if (args.clientAddress !== undefined)
			patch.clientAddress = args.clientAddress ?? undefined;
		if (args.currency !== undefined) patch.currency = args.currency.trim();
		if (args.paymentTerms !== undefined)
			patch.paymentTerms = args.paymentTerms ?? undefined;
		if (args.dueDate !== undefined) patch.dueDate = args.dueDate ?? undefined;
		if (args.notes !== undefined) patch.notes = args.notes ?? undefined;

		await ctx.db.patch(args.id, patch);

		const updated = await ctx.db.get(args.id);
		if (updated === null) throw new Error('Invoice not found');
		return serializeInvoice(updated);
	}
});

export const setStatusForUser = internalMutation({
	args: {
		userId: v.id('users'),
		id: v.id('invoices'),
		status: invoiceStatusValidator
	},
	handler: async (ctx, args) => {
		const invoice = await ctx.db.get(args.id);
		if (invoice === null || invoice.userId !== args.userId) {
			throw new Error('Invoice not found');
		}

		await ctx.db.patch(args.id, { status: args.status });
		const updated = await ctx.db.get(args.id);
		if (updated === null) throw new Error('Invoice not found');
		return serializeInvoice(updated);
	}
});

export const removeForUser = internalMutation({
	args: { userId: v.id('users'), id: v.id('invoices') },
	handler: async (ctx, args) => {
		const invoice = await ctx.db.get(args.id);
		if (invoice === null || invoice.userId !== args.userId) {
			throw new Error('Invoice not found');
		}

		await ctx.db.delete(args.id);
		return { deleted: true, id: args.id };
	}
});
