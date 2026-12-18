import {
	query,
	mutation,
	internalQuery,
	internalMutation
} from './_generated/server';
import { v } from 'convex/values';
import type { MutationCtx, QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { getOrCreateTag } from './tags.js';
import { getCurrentUser, getCurrentUserOrThrow } from './users.js';
import { parseISODate } from '../src/lib/parser/dueDate.js';
import {
	addDays,
	formatDateHeader,
	formatDuration
} from '../src/lib/utils/datetime.js';

// ── Settings helper ────────────────────────────────────────────────

type AutoLinkMode = 'all' | 'scoped' | 'startOnly' | 'off';

/** Read the user's auto-link mode, defaulting to "scoped". */
async function getAutoLinkMode(
	ctx: MutationCtx | QueryCtx,
	userId: Id<'users'>
): Promise<AutoLinkMode> {
	const settings = await ctx.db
		.query('userSettings')
		.withIndex('by_userId', (q) => q.eq('userId', userId))
		.unique();
	return settings?.autoLinkMode ?? 'scoped';
}

/** Look up the user's timezone from settings, defaulting to UTC. */
async function getUserTimezone(
	ctx: MutationCtx | QueryCtx,
	userId: Id<'users'>
): Promise<string> {
	const settings = await ctx.db
		.query('userSettings')
		.withIndex('by_userId', (q) => q.eq('userId', userId))
		.unique();
	return settings?.timezone ?? 'UTC';
}

/** Batch-fetch unique tag documents into a lookup map. */
async function fetchTagMap(
	ctx: QueryCtx | MutationCtx,
	tagIds: Iterable<Id<'tags'>>
): Promise<Map<Id<'tags'>, Doc<'tags'>>> {
	const uniqueIds = [...new Set(tagIds)];
	const docs = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
	const map = new Map<Id<'tags'>, Doc<'tags'>>();
	for (let i = 0; i < uniqueIds.length; i++) {
		const doc = docs[i];
		if (doc !== null) map.set(uniqueIds[i], doc);
	}
	return map;
}

/** Batch-fetch unique task documents into a lookup map. */
async function fetchTaskMap(
	ctx: QueryCtx | MutationCtx,
	taskIds: Iterable<Id<'tasks'>>
): Promise<Map<Id<'tasks'>, Doc<'tasks'>>> {
	const uniqueIds = [...new Set(taskIds)];
	const docs = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
	const map = new Map<Id<'tasks'>, Doc<'tasks'>>();
	for (let i = 0; i < uniqueIds.length; i++) {
		const doc = docs[i];
		if (doc !== null) map.set(uniqueIds[i], doc);
	}
	return map;
}

/** Fetch sessions for a user with optional time/tag filters, newest first. */
async function querySessionsCore(
	ctx: QueryCtx | MutationCtx,
	userId: Id<'users'>,
	args: {
		startAfter?: number;
		startBefore?: number;
		tagId?: Id<'tags'>;
	}
): Promise<Doc<'sessions'>[]> {
	let sessions: Doc<'sessions'>[];

	if (args.startAfter !== undefined && args.startBefore !== undefined) {
		sessions = await ctx.db
			.query('sessions')
			.withIndex('by_userId_startTime', (q) =>
				q
					.eq('userId', userId)
					.gte('startTime', args.startAfter!)
					.lte('startTime', args.startBefore!)
			)
			.order('desc')
			.collect();
	} else if (args.startAfter !== undefined) {
		sessions = await ctx.db
			.query('sessions')
			.withIndex('by_userId_startTime', (q) =>
				q.eq('userId', userId).gte('startTime', args.startAfter!)
			)
			.order('desc')
			.collect();
	} else if (args.startBefore !== undefined) {
		sessions = await ctx.db
			.query('sessions')
			.withIndex('by_userId_startTime', (q) =>
				q.eq('userId', userId).lte('startTime', args.startBefore!)
			)
			.order('desc')
			.collect();
	} else {
		sessions = await ctx.db
			.query('sessions')
			.withIndex('by_userId_startTime', (q) => q.eq('userId', userId))
			.order('desc')
			.collect();
	}

	if (args.tagId !== undefined) {
		sessions = sessions.filter((s) => s.tagIds.includes(args.tagId!));
	}

	return sessions;
}

async function startSessionCore(
	ctx: MutationCtx,
	userId: Id<'users'>,
	args: {
		description?: string;
		tags: string[];
		startTime?: number;
	}
): Promise<Id<'sessions'>> {
	const existing = await getActiveSession(ctx, userId);
	if (existing !== null) {
		throw new Error('A timer is already running. Stop it first with :stop');
	}

	const tagIds = await Promise.all(
		args.tags.map((name) => getOrCreateTag(ctx, name, userId))
	);

	const autoLinkMode = await getAutoLinkMode(ctx, userId);

	let taskIds: Id<'tasks'>[] = [];
	if (autoLinkMode !== 'off') {
		const activeTasks = await ctx.db
			.query('tasks')
			.withIndex('by_status_userId', (q) =>
				q.eq('status', 'active').eq('userId', userId)
			)
			.collect();

		if (autoLinkMode === 'all') {
			taskIds = activeTasks.map((t) => t._id);
		} else if (tagIds.length > 0) {
			taskIds = activeTasks
				.filter((t) => t.tagIds.some((tid) => tagIds.includes(tid)))
				.map((t) => t._id);
		} else {
			taskIds = activeTasks.map((t) => t._id);
		}
	}

	const now = Date.now();

	return await ctx.db.insert('sessions', {
		startTime: args.startTime ?? now,
		description: args.description,
		tagIds,
		taskIds,
		userId,
		createdAt: now,
		updatedAt: now
	});
}

async function stopSessionCore(
	ctx: MutationCtx,
	userId: Id<'users'>
): Promise<Id<'sessions'>> {
	const session = await getActiveSession(ctx, userId);
	if (session === null) {
		throw new Error('No timer is running');
	}

	const now = Date.now();
	await ctx.db.patch(session._id, {
		endTime: now,
		updatedAt: now
	});
	return session._id;
}

async function logSessionCore(
	ctx: MutationCtx,
	userId: Id<'users'>,
	args: {
		startTime: number;
		endTime: number;
		description?: string;
		tags: string[];
		taskIds?: Id<'tasks'>[];
	}
): Promise<Id<'sessions'>> {
	if (args.endTime <= args.startTime) {
		throw new Error('End time must be after start time');
	}

	const tagIds = await Promise.all(
		args.tags.map((name) => getOrCreateTag(ctx, name, userId))
	);

	const validatedTaskIds: Id<'tasks'>[] = [];
	if (args.taskIds && args.taskIds.length > 0) {
		const seen = new Set<string>();
		for (const taskId of args.taskIds) {
			if (seen.has(String(taskId))) continue;
			const task = await ctx.db.get(taskId);
			if (task === null || task.userId !== userId) {
				throw new Error(`Task not found: ${taskId}`);
			}
			seen.add(String(taskId));
			validatedTaskIds.push(taskId);
		}
	}

	const now = Date.now();

	return await ctx.db.insert('sessions', {
		startTime: args.startTime,
		endTime: args.endTime,
		description: args.description,
		tagIds,
		taskIds: validatedTaskIds,
		userId,
		createdAt: now,
		updatedAt: now
	});
}

async function linkTaskCore(
	ctx: MutationCtx,
	userId: Id<'users'>,
	sessionId: Id<'sessions'>,
	taskId: Id<'tasks'>
): Promise<void> {
	const session = await ctx.db.get(sessionId);
	if (session === null || session.userId !== userId) {
		throw new Error('Session not found');
	}

	const task = await ctx.db.get(taskId);
	if (task === null || task.userId !== userId) {
		throw new Error('Task not found');
	}

	if (session.taskIds.includes(taskId)) return;

	await ctx.db.patch(sessionId, {
		taskIds: [...session.taskIds, taskId],
		updatedAt: Date.now()
	});
}

async function unlinkTaskCore(
	ctx: MutationCtx,
	userId: Id<'users'>,
	sessionId: Id<'sessions'>,
	taskId: Id<'tasks'>
): Promise<void> {
	const session = await ctx.db.get(sessionId);
	if (session === null || session.userId !== userId) {
		throw new Error('Session not found');
	}

	await ctx.db.patch(sessionId, {
		taskIds: session.taskIds.filter((id) => id !== taskId),
		updatedAt: Date.now()
	});
}

// ── Queries ────────────────────────────────────────────────────────

/**
 * List sessions for the current user.
 *
 * Optionally filter by date range and/or tag. Results are ordered
 * newest-first by start time.
 */
export const list = query({
	args: {
		startAfter: v.optional(v.number()),
		startBefore: v.optional(v.number()),
		tagId: v.optional(v.id('tags'))
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return [];

		const sessions = await querySessionsCore(ctx, user._id, args);

		// Resolve tags once across all sessions
		const tagMap = await fetchTagMap(
			ctx,
			sessions.flatMap((s) => s.tagIds)
		);

		return sessions.map((session) => ({
			...session,
			tags: session.tagIds
				.map((id) => tagMap.get(id))
				.filter((t): t is Doc<'tags'> => t !== undefined)
		}));
	}
});

/**
 * List sessions for the current user, with resolved tags AND tasks.
 *
 * Used by the reports page to build work reports showing what was
 * worked on each day, including linked task details.
 */
export const listWithTasks = query({
	args: {
		startAfter: v.optional(v.number()),
		startBefore: v.optional(v.number()),
		tagId: v.optional(v.id('tags'))
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return [];

		const sessions = await querySessionsCore(ctx, user._id, args);

		// Resolve tags AND tasks once across all sessions
		const [tagMap, taskMap] = await Promise.all([
			fetchTagMap(
				ctx,
				sessions.flatMap((s) => s.tagIds)
			),
			fetchTaskMap(
				ctx,
				sessions.flatMap((s) => s.taskIds)
			)
		]);

		return sessions.map((session) => ({
			...session,
			tags: session.tagIds
				.map((id) => tagMap.get(id))
				.filter((t): t is Doc<'tags'> => t !== undefined),
			tasks: session.taskIds
				.map((id) => taskMap.get(id))
				.filter((t): t is Doc<'tasks'> => t !== undefined)
		}));
	}
});

/** Get a single session by ID, with resolved tags and tasks. */
export const get = query({
	args: { id: v.id('sessions') },
	handler: async (ctx, args) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return null;

		const session = await ctx.db.get(args.id);
		if (session === null || session.userId !== user._id) return null;

		const tags = await Promise.all(session.tagIds.map((id) => ctx.db.get(id)));
		const tasks = await Promise.all(
			session.taskIds.map((id) => ctx.db.get(id))
		);

		return {
			...session,
			tags: tags.filter((t) => t !== null),
			tasks: tasks.filter((t) => t !== null)
		};
	}
});

/** Get the currently running session (endTime undefined), or null. */
export const active = query({
	args: {},
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return null;

		const session = await getActiveSession(ctx, user._id);
		if (session === null) return null;

		// Resolve tags for display
		const tags = await Promise.all(
			session.tagIds.map(async (tagId) => {
				const tag = await ctx.db.get(tagId);
				return tag
					? { _id: tag._id, name: tag.name, color: tag.color, type: tag.type }
					: null;
			})
		);

		return {
			...session,
			tags: tags.filter((t) => t !== null)
		};
	}
});

// ── Mutations ──────────────────────────────────────────────────────

/**
 * Log a completed session (manual time entry).
 *
 * Used by the `:log` command. Accepts pre-computed start/end times,
 * tag names (resolved to IDs), and an optional description.
 */
export const log = mutation({
	args: {
		startTime: v.number(),
		endTime: v.number(),
		description: v.optional(v.string()),
		tags: v.array(v.string())
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);
		return await logSessionCore(ctx, user._id, args);
	}
});

/**
 * Start a new timer.
 *
 * Creates a session with no endTime. Fails if one is already running.
 * Auto-links all currently active tasks (scoped by tag if provided).
 */
export const start = mutation({
	args: {
		description: v.optional(v.string()),
		tags: v.array(v.string()),
		startTime: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);
		return await startSessionCore(ctx, user._id, args);
	}
});

/** Stop the running timer by setting its endTime to now. */
export const stop = mutation({
	args: {},
	handler: async (ctx) => {
		const user = await getCurrentUserOrThrow(ctx);
		await stopSessionCore(ctx, user._id);
	}
});

/** Manually link a task to a session. */
export const linkTask = mutation({
	args: {
		sessionId: v.id('sessions'),
		taskId: v.id('tasks')
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);
		await linkTaskCore(ctx, user._id, args.sessionId, args.taskId);
	}
});

/** Remove a task from a session. */
export const unlinkTask = mutation({
	args: {
		sessionId: v.id('sessions'),
		taskId: v.id('tasks')
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);
		await unlinkTaskCore(ctx, user._id, args.sessionId, args.taskId);
	}
});

/** Update a session's description, tags, or time range. */
export const update = mutation({
	args: {
		id: v.id('sessions'),
		startTime: v.optional(v.number()),
		endTime: v.optional(v.number()),
		description: v.optional(v.string()),
		tags: v.optional(v.array(v.string()))
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);
		const userId = user._id;

		const session = await ctx.db.get(args.id);
		if (session === null || session.userId !== userId) {
			throw new Error('Session not found');
		}

		const patch: Record<string, unknown> = { updatedAt: Date.now() };

		if (args.startTime !== undefined) patch.startTime = args.startTime;
		if (args.endTime !== undefined) patch.endTime = args.endTime;
		if (args.description !== undefined) patch.description = args.description;

		if (args.tags !== undefined) {
			patch.tagIds = await Promise.all(
				args.tags.map((name) => getOrCreateTag(ctx, name, userId))
			);
		}

		await ctx.db.patch(args.id, patch);
	}
});

/** Delete a session permanently. */
export const remove = mutation({
	args: { id: v.id('sessions') },
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);

		const session = await ctx.db.get(args.id);
		if (session === null || session.userId !== user._id) {
			throw new Error('Session not found');
		}

		await ctx.db.delete(args.id);
	}
});

// ── Internal helpers ───────────────────────────────────────────────

/**
 * Find the currently running session for a user.
 *
 * A running session has `endTime: undefined`. There should only ever
 * be at most one per user.
 *
 * Exported as a plain async function so it can be called from other
 * mutations (e.g. tasks.updateStatus for auto-linking).
 */
export async function getActiveSession(
	ctx: MutationCtx | QueryCtx,
	userId: Id<'users'>
) {
	return await ctx.db
		.query('sessions')
		.withIndex('by_userId_endTime', (q) =>
			q.eq('userId', userId).eq('endTime', undefined)
		)
		.first();
}

/**
 * Auto-link a task to the active session if it matches the session's
 * tag scope and the user's autoLinkMode allows it.
 *
 * Called from tasks.updateStatus when a task moves to "active" or
 * "done" and there's a running timer.
 */
export async function autoLinkTask(
	ctx: MutationCtx,
	userId: Id<'users'>,
	taskId: Id<'tasks'>,
	taskTagIds: Id<'tags'>[]
) {
	// Check user's auto-link preference
	const autoLinkMode = await getAutoLinkMode(ctx, userId);

	// "off" and "startOnly" skip linking on status changes
	if (autoLinkMode === 'off' || autoLinkMode === 'startOnly') return;

	const session = await getActiveSession(ctx, userId);
	if (session === null) return;

	// Already linked?
	if (session.taskIds.includes(taskId)) return;

	// "all" mode skips tag scope check
	if (autoLinkMode === 'scoped') {
		// Tag scope check: if session has tags, task must share at least one
		if (
			session.tagIds.length > 0 &&
			!taskTagIds.some((tid) => session.tagIds.includes(tid))
		) {
			return;
		}
	}

	await ctx.db.patch(session._id, {
		taskIds: [...session.taskIds, taskId],
		updatedAt: Date.now()
	});
}

// ── Report notes (read-only UI query + MCP-only writes) ────────────

function assertValidIsoDate(value: string, fieldName: string): string {
	const trimmed = value.trim();
	if (parseISODate(trimmed, 'UTC') === null) {
		throw new Error(
			`Invalid "${fieldName}": "${value}". Expected YYYY-MM-DD calendar date.`
		);
	}
	return trimmed;
}

async function queryReportNotesCore(
	ctx: QueryCtx | MutationCtx,
	userId: Id<'users'>,
	args: {
		startDate?: string;
		endDate?: string;
		tagId?: Id<'tags'>;
	}
) {
	let notes = await ctx.db
		.query('reportNotes')
		.withIndex('by_userId_startDate', (q) => q.eq('userId', userId))
		.collect();

	if (args.startDate !== undefined) {
		notes = notes.filter((n) => n.endDate >= args.startDate!);
	}
	if (args.endDate !== undefined) {
		notes = notes.filter((n) => n.startDate <= args.endDate!);
	}
	if (args.tagId !== undefined) {
		notes = notes.filter((n) => n.tagIds.includes(args.tagId!));
	}

	notes.sort((a, b) => {
		const startCmp = a.startDate.localeCompare(b.startDate);
		if (startCmp !== 0) return startCmp;
		const endCmp = a.endDate.localeCompare(b.endDate);
		if (endCmp !== 0) return endCmp;
		return a.createdAt - b.createdAt;
	});

	const tagMap = await fetchTagMap(
		ctx,
		notes.flatMap((n) => n.tagIds)
	);

	return notes.map((note) => ({
		...note,
		tags: note.tagIds
			.map((id) => tagMap.get(id))
			.filter((t): t is Doc<'tags'> => t !== undefined)
	}));
}

/**
 * List MCP-submitted agent report notes overlapping a date range.
 *
 * Read-only query for the Reports UI & PDF export. Writing notes is
 * intentionally exposed ONLY through the MCP endpoint.
 */
export const listReportNotes = query({
	args: {
		startDate: v.optional(v.string()),
		endDate: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUser(ctx);
		if (user === null) return [];

		const notes = await queryReportNotesCore(ctx, user._id, {
			startDate: args.startDate,
			endDate: args.endDate
		});

		return notes.map((n) => ({
			_id: n._id,
			startDate: n.startDate,
			endDate: n.endDate,
			title: n.title,
			content: n.content,
			source: n.source,
			tags: n.tags.map((t) => ({
				_id: t._id,
				name: t.name,
				color: t.color,
				type: t.type
			})),
			createdAt: n.createdAt,
			updatedAt: n.updatedAt
		}));
	}
});

// ── Internal functions (MCP endpoint — authenticated by API key) ───

function formatSerializedSession(
	session: Doc<'sessions'>,
	tagMap: Map<Id<'tags'>, Doc<'tags'>>,
	taskMap?: Map<Id<'tasks'>, Doc<'tasks'>>
) {
	const tags = session.tagIds
		.map((id) => tagMap.get(id))
		.filter((t): t is Doc<'tags'> => t !== undefined);

	const durationMs =
		session.endTime !== undefined
			? session.endTime - session.startTime
			: Date.now() - session.startTime;

	const base = {
		id: session._id,
		startTime: session.startTime,
		startTimeIso: new Date(session.startTime).toISOString(),
		endTime: session.endTime ?? null,
		endTimeIso:
			session.endTime !== undefined
				? new Date(session.endTime).toISOString()
				: null,
		durationMs,
		duration: formatDuration(Math.max(0, durationMs)),
		running: session.endTime === undefined,
		description: session.description ?? null,
		tags: tags.map((t) => t.name),
		createdAt: session.createdAt,
		updatedAt: session.updatedAt
	};

	if (taskMap === undefined) return base;

	const tasks = session.taskIds
		.map((id) => taskMap.get(id))
		.filter((t): t is Doc<'tasks'> => t !== undefined);

	return {
		...base,
		tasks: tasks.map((t) => ({
			id: t._id,
			title: t.title,
			status: t.status
		}))
	};
}

async function serializeSessions(
	ctx: QueryCtx | MutationCtx,
	sessions: Doc<'sessions'>[],
	includeTasks = true
) {
	if (sessions.length === 0) return [];

	const [tagMap, taskMap] = await Promise.all([
		fetchTagMap(
			ctx,
			sessions.flatMap((s) => s.tagIds)
		),
		includeTasks
			? fetchTaskMap(
					ctx,
					sessions.flatMap((s) => s.taskIds)
				)
			: Promise.resolve(undefined)
	]);

	return sessions.map((s) => formatSerializedSession(s, tagMap, taskMap));
}

async function serializeSession(
	ctx: QueryCtx | MutationCtx,
	session: Doc<'sessions'>,
	includeTasks = true
) {
	const [serialized] = await serializeSessions(ctx, [session], includeTasks);
	return serialized;
}

function serializeReportNote(
	note: Doc<'reportNotes'> & { tags: Doc<'tags'>[] }
) {
	return {
		id: note._id,
		startDate: note.startDate,
		endDate: note.endDate,
		title: note.title ?? null,
		content: note.content,
		tags: note.tags.map((t) => t.name),
		source: note.source ?? null,
		createdAt: note.createdAt,
		updatedAt: note.updatedAt
	};
}

export const listForUser = internalQuery({
	args: {
		userId: v.id('users'),
		startAfter: v.optional(v.number()),
		startBefore: v.optional(v.number()),
		tag: v.optional(v.string()),
		includeTasks: v.optional(v.boolean()),
		limit: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
		let tagId: Id<'tags'> | undefined;
		if (args.tag !== undefined) {
			const normalized = args.tag.toLowerCase().trim();
			const tagDoc = await ctx.db
				.query('tags')
				.withIndex('by_name_userId', (q) =>
					q.eq('name', normalized).eq('userId', args.userId)
				)
				.unique();
			if (tagDoc === null) return [];
			tagId = tagDoc._id;
		}

		const sessions = await querySessionsCore(ctx, args.userId, {
			startAfter: args.startAfter,
			startBefore: args.startBefore,
			tagId
		});

		const includeTasks = args.includeTasks ?? true;
		return await serializeSessions(ctx, sessions.slice(0, limit), includeTasks);
	}
});

export const getForUser = internalQuery({
	args: { userId: v.id('users'), id: v.id('sessions') },
	handler: async (ctx, args) => {
		const session = await ctx.db.get(args.id);
		if (session === null || session.userId !== args.userId) return null;
		return await serializeSession(ctx, session, true);
	}
});

export const activeForUser = internalQuery({
	args: { userId: v.id('users') },
	handler: async (ctx, args) => {
		const session = await getActiveSession(ctx, args.userId);
		if (session === null) return null;
		return await serializeSession(ctx, session, true);
	}
});

export const startForUser = internalMutation({
	args: {
		userId: v.id('users'),
		description: v.optional(v.string()),
		tags: v.optional(v.array(v.string())),
		startTime: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		const id = await startSessionCore(ctx, args.userId, {
			description: args.description,
			tags: args.tags ?? [],
			startTime: args.startTime
		});
		const session = await ctx.db.get(id);
		if (session === null) throw new Error('Session not found after start');
		return await serializeSession(ctx, session, true);
	}
});

export const stopForUser = internalMutation({
	args: { userId: v.id('users') },
	handler: async (ctx, args) => {
		const id = await stopSessionCore(ctx, args.userId);
		const session = await ctx.db.get(id);
		if (session === null) throw new Error('Session not found after stop');
		return await serializeSession(ctx, session, true);
	}
});

export const logForUser = internalMutation({
	args: {
		userId: v.id('users'),
		startTime: v.number(),
		endTime: v.number(),
		description: v.optional(v.string()),
		tags: v.optional(v.array(v.string())),
		taskIds: v.optional(v.array(v.id('tasks')))
	},
	handler: async (ctx, args) => {
		const id = await logSessionCore(ctx, args.userId, {
			startTime: args.startTime,
			endTime: args.endTime,
			description: args.description,
			tags: args.tags ?? [],
			taskIds: args.taskIds
		});
		const session = await ctx.db.get(id);
		if (session === null) throw new Error('Session not found after log');
		return await serializeSession(ctx, session, true);
	}
});

export const updateForUser = internalMutation({
	args: {
		userId: v.id('users'),
		id: v.id('sessions'),
		startTime: v.optional(v.number()),
		endTime: v.optional(v.number()),
		description: v.optional(v.union(v.string(), v.null())),
		tags: v.optional(v.array(v.string()))
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get(args.id);
		if (session === null || session.userId !== args.userId) {
			throw new Error('Session not found');
		}

		const nextStart = args.startTime ?? session.startTime;
		const nextEnd = args.endTime ?? session.endTime;
		if (nextEnd !== undefined && nextEnd <= nextStart) {
			throw new Error('End time must be after start time');
		}

		const patch: Record<string, unknown> = { updatedAt: Date.now() };
		if (args.startTime !== undefined) patch.startTime = args.startTime;
		if (args.endTime !== undefined) patch.endTime = args.endTime;
		if (args.description !== undefined) {
			patch.description =
				args.description === null ? undefined : args.description;
		}
		if (args.tags !== undefined) {
			patch.tagIds = await Promise.all(
				args.tags.map((name) => getOrCreateTag(ctx, name, args.userId))
			);
		}

		await ctx.db.patch(args.id, patch);
		const updated = await ctx.db.get(args.id);
		if (updated === null) throw new Error('Session not found');
		return await serializeSession(ctx, updated, true);
	}
});

export const removeForUser = internalMutation({
	args: { userId: v.id('users'), id: v.id('sessions') },
	handler: async (ctx, args) => {
		const session = await ctx.db.get(args.id);
		if (session === null || session.userId !== args.userId) {
			throw new Error('Session not found');
		}
		await ctx.db.delete(args.id);
		return { deleted: true, id: args.id };
	}
});

export const linkTaskForUser = internalMutation({
	args: {
		userId: v.id('users'),
		sessionId: v.id('sessions'),
		taskId: v.id('tasks')
	},
	handler: async (ctx, args) => {
		await linkTaskCore(ctx, args.userId, args.sessionId, args.taskId);
		const session = await ctx.db.get(args.sessionId);
		if (session === null) throw new Error('Session not found');
		return await serializeSession(ctx, session, true);
	}
});

export const unlinkTaskForUser = internalMutation({
	args: {
		userId: v.id('users'),
		sessionId: v.id('sessions'),
		taskId: v.id('tasks')
	},
	handler: async (ctx, args) => {
		await unlinkTaskCore(ctx, args.userId, args.sessionId, args.taskId);
		const session = await ctx.db.get(args.sessionId);
		if (session === null) throw new Error('Session not found');
		return await serializeSession(ctx, session, true);
	}
});

export const getWorkReportForUser = internalQuery({
	args: {
		userId: v.id('users'),
		startDate: v.string(),
		endDate: v.string(),
		tag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const startDate = assertValidIsoDate(args.startDate, 'startDate');
		const endDate = assertValidIsoDate(args.endDate, 'endDate');
		if (endDate < startDate) {
			throw new Error('endDate must be on or after startDate');
		}

		const tz = await getUserTimezone(ctx, args.userId);
		const startMs = parseISODate(startDate, tz)!;
		const endMidnight = parseISODate(endDate, tz)!;
		const endMs = addDays(endMidnight, 1, tz) - 1;

		let tagId: Id<'tags'> | undefined;
		if (args.tag !== undefined) {
			const normalized = args.tag.toLowerCase().trim();
			const tagDoc = await ctx.db
				.query('tags')
				.withIndex('by_name_userId', (q) =>
					q.eq('name', normalized).eq('userId', args.userId)
				)
				.unique();
			if (tagDoc === null) {
				return {
					startDate,
					endDate,
					timezone: tz,
					totalSessions: 0,
					totalMs: 0,
					totalHours: 0,
					totalDuration: '0m',
					days: [],
					notes: []
				};
			}
			tagId = tagDoc._id;
		}

		const rawSessions = await querySessionsCore(ctx, args.userId, {
			startAfter: startMs,
			startBefore: endMs,
			tagId
		});

		const serializedSessions = await serializeSessions(ctx, rawSessions, true);

		type SerializedSession = (typeof serializedSessions)[number];
		const dayMap = new Map<
			string,
			{
				date: string;
				label: string;
				totalMs: number;
				sessions: SerializedSession[];
			}
		>();

		let totalMs = 0;
		for (const s of serializedSessions) {
			const { date, label } = formatDateHeader(s.startTime, tz);
			if (!dayMap.has(date)) {
				dayMap.set(date, { date, label, totalMs: 0, sessions: [] });
			}
			const group = dayMap.get(date)!;
			group.sessions.push(s);
			if (!s.running) {
				group.totalMs += s.durationMs;
				totalMs += s.durationMs;
			}
		}

		const days = [...dayMap.values()]
			.sort((a, b) => b.date.localeCompare(a.date))
			.map((g) => ({
				...g,
				totalDuration: formatDuration(g.totalMs)
			}));

		const rawNotes = await queryReportNotesCore(ctx, args.userId, {
			startDate,
			endDate,
			tagId
		});

		return {
			startDate,
			endDate,
			timezone: tz,
			totalSessions: serializedSessions.length,
			totalMs,
			totalHours: Math.round((totalMs / 3_600_000) * 100) / 100,
			totalDuration: formatDuration(totalMs),
			days,
			notes: rawNotes.map(serializeReportNote)
		};
	}
});

export const listReportNotesForUser = internalQuery({
	args: {
		userId: v.id('users'),
		startDate: v.optional(v.string()),
		endDate: v.optional(v.string()),
		tag: v.optional(v.string()),
		limit: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		const limit = Math.min(Math.max(args.limit ?? 50, 1), 100);
		const startDate =
			args.startDate !== undefined
				? assertValidIsoDate(args.startDate, 'startDate')
				: undefined;
		const endDate =
			args.endDate !== undefined
				? assertValidIsoDate(args.endDate, 'endDate')
				: undefined;

		let tagId: Id<'tags'> | undefined;
		if (args.tag !== undefined) {
			const normalized = args.tag.toLowerCase().trim();
			const tagDoc = await ctx.db
				.query('tags')
				.withIndex('by_name_userId', (q) =>
					q.eq('name', normalized).eq('userId', args.userId)
				)
				.unique();
			if (tagDoc === null) return [];
			tagId = tagDoc._id;
		}

		const notes = await queryReportNotesCore(ctx, args.userId, {
			startDate,
			endDate,
			tagId
		});

		return notes.slice(0, limit).map(serializeReportNote);
	}
});

export const addReportNoteForUser = internalMutation({
	args: {
		userId: v.id('users'),
		startDate: v.string(),
		endDate: v.optional(v.string()),
		title: v.optional(v.string()),
		content: v.string(),
		tags: v.optional(v.array(v.string())),
		source: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const startDate = assertValidIsoDate(args.startDate, 'startDate');
		const endDate =
			args.endDate !== undefined
				? assertValidIsoDate(args.endDate, 'endDate')
				: startDate;
		if (endDate < startDate) {
			throw new Error('endDate must be on or after startDate');
		}

		const content = args.content.trim();
		if (content.length === 0) {
			throw new Error('Report note content cannot be empty');
		}

		const title = args.title?.trim() || undefined;
		const source = args.source?.trim() || undefined;
		const tagIds = await Promise.all(
			(args.tags ?? []).map((name) => getOrCreateTag(ctx, name, args.userId))
		);

		const now = Date.now();
		const id = await ctx.db.insert('reportNotes', {
			userId: args.userId,
			startDate,
			endDate,
			title,
			content,
			tagIds,
			source,
			createdAt: now,
			updatedAt: now
		});

		const created = await ctx.db.get(id);
		if (created === null) throw new Error('Report note not found after create');
		const resolvedTags = (
			await Promise.all(created.tagIds.map((tid) => ctx.db.get(tid)))
		).filter((t): t is Doc<'tags'> => t !== null);

		return serializeReportNote({ ...created, tags: resolvedTags });
	}
});

export const updateReportNoteForUser = internalMutation({
	args: {
		userId: v.id('users'),
		id: v.id('reportNotes'),
		startDate: v.optional(v.string()),
		endDate: v.optional(v.string()),
		title: v.optional(v.union(v.string(), v.null())),
		content: v.optional(v.string()),
		tags: v.optional(v.array(v.string())),
		source: v.optional(v.union(v.string(), v.null()))
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.get(args.id);
		if (existing === null || existing.userId !== args.userId) {
			throw new Error('Report note not found');
		}

		const nextStart =
			args.startDate !== undefined
				? assertValidIsoDate(args.startDate, 'startDate')
				: existing.startDate;
		const nextEnd =
			args.endDate !== undefined
				? assertValidIsoDate(args.endDate, 'endDate')
				: existing.endDate;
		if (nextEnd < nextStart) {
			throw new Error('endDate must be on or after startDate');
		}

		const patch: Record<string, unknown> = {
			startDate: nextStart,
			endDate: nextEnd,
			updatedAt: Date.now()
		};

		if (args.title !== undefined) {
			patch.title =
				args.title === null ? undefined : args.title.trim() || undefined;
		}
		if (args.content !== undefined) {
			const content = args.content.trim();
			if (content.length === 0) {
				throw new Error('Report note content cannot be empty');
			}
			patch.content = content;
		}
		if (args.tags !== undefined) {
			patch.tagIds = await Promise.all(
				args.tags.map((name) => getOrCreateTag(ctx, name, args.userId))
			);
		}
		if (args.source !== undefined) {
			patch.source =
				args.source === null ? undefined : args.source.trim() || undefined;
		}

		await ctx.db.patch(args.id, patch);

		const updated = await ctx.db.get(args.id);
		if (updated === null) throw new Error('Report note not found');
		const resolvedTags = (
			await Promise.all(updated.tagIds.map((tid) => ctx.db.get(tid)))
		).filter((t): t is Doc<'tags'> => t !== null);

		return serializeReportNote({ ...updated, tags: resolvedTags });
	}
});

export const deleteReportNoteForUser = internalMutation({
	args: {
		userId: v.id('users'),
		id: v.id('reportNotes')
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.get(args.id);
		if (existing === null || existing.userId !== args.userId) {
			throw new Error('Report note not found');
		}
		await ctx.db.delete(args.id);
		return { deleted: true, id: args.id };
	}
});
