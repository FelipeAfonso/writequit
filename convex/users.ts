import {
	query,
	mutation,
	internalQuery,
	internalMutation
} from './_generated/server';
import { v } from 'convex/values';
import type { QueryCtx, MutationCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { isValidTimezone } from '../src/lib/utils/datetime.js';

// ── Settings defaults ──────────────────────────────────────────────

const SETTINGS_DEFAULTS = {
	viMode: false,
	defaultStatusFilter: 'all' as const,
	defaultTagFilter: 'all' as const,
	timezone: undefined as string | undefined,
	invoiceFromAddress: undefined as string | undefined,
	defaultHourlyRate: undefined as number | undefined,
	defaultCurrency: undefined as string | undefined,
	defaultPaymentTerms: undefined as string | undefined,
	defaultInvoiceTheme: undefined as 'dark' | 'light' | undefined,
	tutorialCompleted: false,
	autoLinkMode: 'scoped' as 'all' | 'scoped' | 'startOnly' | 'off'
};

const SETTINGS_VALIDATORS = {
	viMode: v.optional(v.boolean()),
	defaultStatusFilter: v.optional(
		v.union(
			v.literal('lastUsed'),
			v.literal('all'),
			v.literal('inbox'),
			v.literal('active'),
			v.literal('done')
		)
	),
	defaultTagFilter: v.optional(
		v.union(v.literal('lastUsed'), v.literal('all'))
	),
	timezone: v.optional(v.string()),
	invoiceFromAddress: v.optional(v.string()),
	defaultHourlyRate: v.optional(v.number()),
	defaultCurrency: v.optional(v.string()),
	defaultPaymentTerms: v.optional(v.string()),
	defaultInvoiceTheme: v.optional(
		v.union(v.literal('dark'), v.literal('light'))
	),
	tutorialCompleted: v.optional(v.boolean()),
	autoLinkMode: v.optional(
		v.union(
			v.literal('all'),
			v.literal('scoped'),
			v.literal('startOnly'),
			v.literal('off')
		)
	)
};

async function getSettingsCore(
	ctx: QueryCtx | MutationCtx,
	userId: Id<'users'>
) {
	const row = await ctx.db
		.query('userSettings')
		.withIndex('by_userId', (q) => q.eq('userId', userId))
		.unique();

	if (!row) return SETTINGS_DEFAULTS;

	return {
		viMode: row.viMode,
		defaultStatusFilter: row.defaultStatusFilter,
		defaultTagFilter: row.defaultTagFilter,
		timezone: row.timezone,
		invoiceFromAddress: row.invoiceFromAddress,
		defaultHourlyRate: row.defaultHourlyRate,
		defaultCurrency: row.defaultCurrency,
		defaultPaymentTerms: row.defaultPaymentTerms,
		defaultInvoiceTheme: row.defaultInvoiceTheme,
		tutorialCompleted: row.tutorialCompleted ?? false,
		autoLinkMode: row.autoLinkMode ?? SETTINGS_DEFAULTS.autoLinkMode
	};
}

interface UpdateSettingsArgs {
	viMode?: boolean;
	defaultStatusFilter?: 'lastUsed' | 'all' | 'inbox' | 'active' | 'done';
	defaultTagFilter?: 'lastUsed' | 'all';
	timezone?: string;
	invoiceFromAddress?: string;
	defaultHourlyRate?: number;
	defaultCurrency?: string;
	defaultPaymentTerms?: string;
	defaultInvoiceTheme?: 'dark' | 'light';
	tutorialCompleted?: boolean;
	autoLinkMode?: 'all' | 'scoped' | 'startOnly' | 'off';
}

async function updateSettingsCore(
	ctx: MutationCtx,
	userId: Id<'users'>,
	args: UpdateSettingsArgs
) {
	const existing = await ctx.db
		.query('userSettings')
		.withIndex('by_userId', (q) => q.eq('userId', userId))
		.unique();

	// Build patch from only the provided fields
	const patch: Record<string, unknown> = {};
	if (args.viMode !== undefined) patch.viMode = args.viMode;
	if (args.defaultStatusFilter !== undefined)
		patch.defaultStatusFilter = args.defaultStatusFilter;
	if (args.defaultTagFilter !== undefined)
		patch.defaultTagFilter = args.defaultTagFilter;
	if (args.timezone !== undefined) patch.timezone = args.timezone;
	if (args.invoiceFromAddress !== undefined)
		patch.invoiceFromAddress = args.invoiceFromAddress;
	if (args.defaultHourlyRate !== undefined)
		patch.defaultHourlyRate = args.defaultHourlyRate;
	if (args.defaultCurrency !== undefined)
		patch.defaultCurrency = args.defaultCurrency;
	if (args.defaultPaymentTerms !== undefined)
		patch.defaultPaymentTerms = args.defaultPaymentTerms;
	if (args.defaultInvoiceTheme !== undefined)
		patch.defaultInvoiceTheme = args.defaultInvoiceTheme;
	if (args.tutorialCompleted !== undefined)
		patch.tutorialCompleted = args.tutorialCompleted;
	if (args.autoLinkMode !== undefined) patch.autoLinkMode = args.autoLinkMode;

	if (existing) {
		if (Object.keys(patch).length > 0) {
			await ctx.db.patch(existing._id, patch);
		}
	} else {
		await ctx.db.insert('userSettings', {
			userId,
			viMode: args.viMode ?? SETTINGS_DEFAULTS.viMode,
			defaultStatusFilter:
				args.defaultStatusFilter ?? SETTINGS_DEFAULTS.defaultStatusFilter,
			defaultTagFilter:
				args.defaultTagFilter ?? SETTINGS_DEFAULTS.defaultTagFilter,
			timezone: args.timezone,
			invoiceFromAddress: args.invoiceFromAddress,
			defaultHourlyRate: args.defaultHourlyRate,
			defaultCurrency: args.defaultCurrency,
			defaultPaymentTerms: args.defaultPaymentTerms,
			defaultInvoiceTheme: args.defaultInvoiceTheme,
			tutorialCompleted: args.tutorialCompleted,
			autoLinkMode: args.autoLinkMode
		});
	}
}

// ── Auth helpers ───────────────────────────────────────────────────

/**
 * Look up the current user from the WorkOS JWT identity.
 *
 * Uses `ctx.auth.getUserIdentity()` to get the JWT claims, then finds
 * the matching user document by `externalId` (the JWT `subject` field,
 * which is the WorkOS user ID).
 *
 * Returns null if not authenticated or user document doesn't exist yet.
 */
export async function getCurrentUser(ctx: QueryCtx | MutationCtx) {
	const identity = await ctx.auth.getUserIdentity();
	if (identity === null) return null;

	return await ctx.db
		.query('users')
		.withIndex('by_externalId', (q) => q.eq('externalId', identity.subject))
		.unique();
}

/**
 * Same as `getCurrentUser` but throws if not authenticated or user
 * document doesn't exist. Use in mutations that require auth.
 */
export async function getCurrentUserOrThrow(ctx: QueryCtx | MutationCtx) {
	const user = await getCurrentUser(ctx);
	if (!user) throw new Error('Not authenticated');
	return user;
}

/**
 * Get just the current user's ID, or null.
 * Convenience wrapper for code that only needs the ID.
 */
export async function getCurrentUserId(
	ctx: QueryCtx | MutationCtx
): Promise<Id<'users'> | null> {
	const user = await getCurrentUser(ctx);
	return user?._id ?? null;
}

// ── Queries ────────────────────────────────────────────────────────

/** Get the current authenticated user. */
export const currentUser = query({
	args: {},
	handler: async (ctx) => {
		return await getCurrentUser(ctx);
	}
});

/** Get user settings, falling back to defaults if none exist. */
export const getSettings = query({
	args: {},
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return SETTINGS_DEFAULTS;
		return await getSettingsCore(ctx, user._id);
	}
});

// ── Mutations ──────────────────────────────────────────────────────

/**
 * Upsert the current user from WorkOS user profile data.
 *
 * Called client-side after successful authentication. The WorkOS access
 * token JWT does NOT contain profile claims (name, email, etc.), so
 * this mutation accepts them as arguments from the client-side SDK
 * which has the full User object.
 *
 * Creates the user document if it doesn't exist, or updates
 * name/email/image if changed.
 */
export const store = mutation({
	args: {
		name: v.optional(v.string()),
		email: v.optional(v.string()),
		image: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const identity = await ctx.auth.getUserIdentity();
		if (!identity) {
			throw new Error('Called store without authentication present');
		}

		const existing = await ctx.db
			.query('users')
			.withIndex('by_externalId', (q) => q.eq('externalId', identity.subject))
			.unique();

		if (existing !== null) {
			// Update if any fields changed
			const updates: Record<string, string | undefined> = {};
			if (args.name && args.name !== existing.name) {
				updates.name = args.name;
			}
			if (args.email && args.email !== existing.email) {
				updates.email = args.email;
			}
			if (args.image !== undefined && args.image !== existing.image) {
				updates.image = args.image;
			}

			if (Object.keys(updates).length > 0) {
				await ctx.db.patch(existing._id, updates);
			}

			return existing._id;
		}

		// Create new user document
		return await ctx.db.insert('users', {
			externalId: identity.subject,
			name: args.name,
			email: args.email,
			image: args.image
		});
	}
});

/** Update the current user's display name. */
export const updateName = mutation({
	args: { name: v.string() },
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);

		const trimmed = args.name.trim();
		if (trimmed.length === 0) throw new Error('Name cannot be empty');

		await ctx.db.patch(user._id, { name: trimmed });
	}
});

/** Upsert user settings (creates if not exists, patches if exists). */
export const updateSettings = mutation({
	args: SETTINGS_VALIDATORS,
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);
		await updateSettingsCore(ctx, user._id, args);
	}
});

// ── Internal functions (MCP endpoint — authenticated by API key) ───

export const getProfileForUser = internalQuery({
	args: { userId: v.id('users') },
	handler: async (ctx, args) => {
		const user = await ctx.db.get(args.userId);
		if (user === null) throw new Error('User not found');

		const settings = await getSettingsCore(ctx, args.userId);
		return {
			id: user._id,
			name: user.name ?? null,
			email: user.email ?? null,
			role: user.role ?? 'user',
			settings: {
				...settings,
				timezone: settings.timezone ?? 'UTC'
			}
		};
	}
});

export const updateNameForUser = internalMutation({
	args: { userId: v.id('users'), name: v.string() },
	handler: async (ctx, args) => {
		const user = await ctx.db.get(args.userId);
		if (user === null) throw new Error('User not found');

		const trimmed = args.name.trim();
		if (trimmed.length === 0) throw new Error('Name cannot be empty');

		await ctx.db.patch(args.userId, { name: trimmed });
		return { name: trimmed };
	}
});

export const updateSettingsForUser = internalMutation({
	args: {
		userId: v.id('users'),
		...SETTINGS_VALIDATORS
	},
	handler: async (ctx, args) => {
		const { userId, ...rest } = args;
		if (rest.timezone !== undefined && !isValidTimezone(rest.timezone)) {
			throw new Error(`Invalid IANA timezone: "${rest.timezone}"`);
		}
		await updateSettingsCore(ctx, userId, rest);
		const settings = await getSettingsCore(ctx, userId);
		return {
			...settings,
			timezone: settings.timezone ?? 'UTC'
		};
	}
});
