/**
 * Remote MCP (Model Context Protocol) server for full writequit access.
 *
 * Implements the Streamable HTTP transport in stateless mode: every POST
 * is an independent JSON-RPC 2.0 message, no session ids are issued, and
 * no SSE stream is offered (GET returns 405, which the spec allows).
 * Hand-rolled instead of `@modelcontextprotocol/sdk` because the SDK's
 * transport expects Node req/res and httpActions run in Convex's runtime.
 *
 * Auth: per-user API keys (see `apiKeys.ts`), accepted either as
 * `Authorization: Bearer wq_...` or embedded in the path (`/mcp/wq_...`)
 * for clients that cannot send custom headers (claude.ai connectors).
 *
 * Provides full feature parity with the UI (tasks, sessions, tags,
 * reports, invoices, boards, board comments & chat, inbox notifications,
 * user profile & settings) plus MCP-only endpoints for agent report notes
 * that are automatically included in exported PDF work reports.
 */
import { httpAction } from './_generated/server';
import type { ActionCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { parseISODate } from '../src/lib/parser/dueDate.js';
import { addDays } from '../src/lib/utils/datetime.js';

// ── Protocol constants ─────────────────────────────────────────────

// Streamable HTTP transport versions only — 2024-11-05 predates it
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26'];
const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];
const SERVER_INFO = { name: 'writequit', version: '2.0.0' };

const KEY_FORMAT = /^wq_[A-Za-z0-9]{32}$/;
/** Only write lastUsedAt when the previous value is older than this. */
const TOUCH_THROTTLE_MS = 60_000;

const CORS_HEADERS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
	'Access-Control-Allow-Headers':
		'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version'
};

// ── JSON-RPC helpers ───────────────────────────────────────────────

type JsonRpcId = string | number | null;

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...CORS_HEADERS }
	});
}

function rpcResult(id: JsonRpcId, result: unknown): Response {
	return jsonResponse({ jsonrpc: '2.0', id, result });
}

function rpcError(
	id: JsonRpcId,
	code: number,
	message: string,
	httpStatus = 200
): Response {
	return jsonResponse(
		{ jsonrpc: '2.0', id, error: { code, message } },
		httpStatus
	);
}

// ── Tool registry types & shared schemas ───────────────────────────

type ToolArgs = Record<string, unknown>;

interface ToolDef {
	name: string;
	description: string;
	inputSchema: Record<string, unknown>;
	run: (
		ctx: ActionCtx,
		userId: Id<'users'>,
		args: ToolArgs
	) => Promise<unknown>;
}

const TASK_STATUSES = ['inbox', 'active', 'done'] as const;
type ToolTaskStatus = (typeof TASK_STATUSES)[number];

const INVOICE_STATUSES = ['draft', 'sent', 'paid'] as const;

const DEFAULT_STATUS_FILTERS = [
	'lastUsed',
	'all',
	'inbox',
	'active',
	'done'
] as const;

const DEFAULT_TAG_FILTERS = ['lastUsed', 'all'] as const;

const INVOICE_THEMES = ['dark', 'light'] as const;

const AUTO_LINK_MODES = ['all', 'scoped', 'startOnly', 'off'] as const;

const STATUS_SCHEMA = {
	type: 'string',
	enum: [...TASK_STATUSES],
	description:
		"Task status: 'inbox' = captured but not started, 'active' = in progress, 'done' = completed."
};

const INVOICE_STATUS_SCHEMA = {
	type: 'string',
	enum: [...INVOICE_STATUSES],
	description: "Invoice status: 'draft', 'sent', or 'paid'."
};

const TIMESTAMP_SCHEMA = {
	oneOf: [{ type: 'string' }, { type: 'number' }],
	description:
		'Timestamp as ISO 8601 string (e.g. "2026-11-25T14:30:00Z"), YYYY-MM-DD date in user timezone, or Unix ms.'
};

const LINE_ITEM_SCHEMA = {
	type: 'object',
	properties: {
		label: { type: 'string', description: 'Line item description.' },
		hours: {
			type: 'number',
			description: 'Hours worked (for session-based items).'
		},
		quantity: {
			type: 'number',
			description: 'Quantity (for custom non-hourly items).'
		},
		unitPrice: {
			type: 'number',
			description: 'Unit price (for custom non-hourly items).'
		},
		amount: {
			type: 'number',
			description:
				'Line total. Optional if hours (multiplied by hourlyRate) or quantity + unitPrice are provided.'
		}
	},
	required: ['label']
};

// ── Tool argument validation ───────────────────────────────────────
// The advertised JSON Schema is not enforced by the transport, so args
// are re-checked at runtime — coercing malformed values could silently
// overwrite user data. Throws surface as isError tool results.

function requireString(args: ToolArgs, key: string): string {
	const value = args[key];
	if (typeof value !== 'string' || value.trim().length === 0) {
		throw new Error(`Argument "${key}" must be a non-empty string`);
	}
	return value;
}

function optionalString(args: ToolArgs, key: string): string | undefined {
	const value = args[key];
	if (value === undefined) return undefined;
	if (typeof value !== 'string') {
		throw new Error(`Argument "${key}" must be a string`);
	}
	return value;
}

function optionalNonEmptyString(
	args: ToolArgs,
	key: string
): string | undefined {
	const value = optionalString(args, key);
	if (value === undefined) return undefined;
	if (value.trim().length === 0) {
		throw new Error(`Argument "${key}" must be a non-empty string`);
	}
	return value;
}

function optionalNullableString(
	args: ToolArgs,
	key: string
): string | null | undefined {
	const value = args[key];
	if (value === undefined || value === null) return value;
	if (typeof value !== 'string') {
		throw new Error(`Argument "${key}" must be a string or null`);
	}
	return value;
}

function optionalNumber(args: ToolArgs, key: string): number | undefined {
	const value = args[key];
	if (value === undefined) return undefined;
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new Error(`Argument "${key}" must be a finite number`);
	}
	return value;
}

function optionalBoolean(args: ToolArgs, key: string): boolean | undefined {
	const value = args[key];
	if (value === undefined) return undefined;
	if (typeof value !== 'boolean') {
		throw new Error(`Argument "${key}" must be a boolean`);
	}
	return value;
}

function optionalStringArray(
	args: ToolArgs,
	key: string
): string[] | undefined {
	const value = args[key];
	if (value === undefined) return undefined;
	if (
		!Array.isArray(value) ||
		value.some((item) => typeof item !== 'string' || item.trim().length === 0)
	) {
		throw new Error(`Argument "${key}" must be an array of non-empty strings`);
	}
	return value as string[];
}

function requireEnum<T extends string>(
	args: ToolArgs,
	key: string,
	allowed: readonly T[]
): T {
	const value = args[key];
	if (typeof value !== 'string' || !allowed.includes(value as T)) {
		throw new Error(`Argument "${key}" must be one of: ${allowed.join(', ')}`);
	}
	return value as T;
}

function optionalEnum<T extends string>(
	args: ToolArgs,
	key: string,
	allowed: readonly T[]
): T | undefined {
	if (args[key] === undefined) return undefined;
	return requireEnum(args, key, allowed);
}

function optionalStatusArray(
	args: ToolArgs,
	key: string
): ToolTaskStatus[] | undefined {
	const value = args[key];
	if (value === undefined) return undefined;
	if (
		!Array.isArray(value) ||
		value.some(
			(s) =>
				typeof s !== 'string' || !TASK_STATUSES.includes(s as ToolTaskStatus)
		)
	) {
		throw new Error(
			`Argument "${key}" must be an array of: ${TASK_STATUSES.join(', ')}`
		);
	}
	return value as ToolTaskStatus[];
}

function requireIsoDate(args: ToolArgs, key: string): string {
	const value = requireString(args, key).trim();
	if (parseISODate(value, 'UTC') === null) {
		throw new Error(`Argument "${key}" must be a valid YYYY-MM-DD date`);
	}
	return value;
}

function optionalIsoDate(args: ToolArgs, key: string): string | undefined {
	if (args[key] === undefined) return undefined;
	return requireIsoDate(args, key);
}

/** Look up the user's IANA timezone once when parsing date-only strings. */
async function fetchUserTimezone(
	ctx: ActionCtx,
	userId: Id<'users'>
): Promise<string> {
	const profile = await ctx.runQuery(internal.users.getProfileForUser, {
		userId
	});
	return profile.settings.timezone ?? 'UTC';
}

/**
 * Parse a flexible timestamp argument: Unix ms number, ISO 8601 datetime,
 * or YYYY-MM-DD calendar date in the user's timezone.
 */
async function parseTimestampValue(
	ctx: ActionCtx,
	userId: Id<'users'>,
	value: unknown,
	key: string,
	endOfDay = false,
	cachedTz?: { value: string | undefined }
): Promise<number> {
	if (typeof value === 'number') {
		if (!Number.isFinite(value)) {
			throw new Error(`Argument "${key}" must be a finite number`);
		}
		return value;
	}
	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (trimmed.length === 0) {
			throw new Error(`Argument "${key}" cannot be empty`);
		}
		// Date-only YYYY-MM-DD string: interpret in user's timezone
		if (trimmed.length === 10 && parseISODate(trimmed, 'UTC') !== null) {
			const tz = cachedTz?.value ?? (await fetchUserTimezone(ctx, userId));
			if (cachedTz) cachedTz.value = tz;
			const midnight = parseISODate(trimmed, tz);
			if (midnight === null) {
				throw new Error(`Argument "${key}" is not a valid date: "${value}"`);
			}
			return endOfDay ? addDays(midnight, 1, tz) - 1 : midnight;
		}
		const parsed = Date.parse(trimmed);
		if (Number.isNaN(parsed)) {
			throw new Error(
				`Argument "${key}" must be a Unix ms number, YYYY-MM-DD date, or ISO 8601 datetime`
			);
		}
		return parsed;
	}
	throw new Error(
		`Argument "${key}" must be a Unix ms number, YYYY-MM-DD date, or ISO 8601 datetime`
	);
}

async function requireTimestamp(
	ctx: ActionCtx,
	userId: Id<'users'>,
	args: ToolArgs,
	key: string,
	endOfDay = false,
	cachedTz?: { value: string | undefined }
): Promise<number> {
	if (args[key] === undefined) {
		throw new Error(`Argument "${key}" is required`);
	}
	return await parseTimestampValue(
		ctx,
		userId,
		args[key],
		key,
		endOfDay,
		cachedTz
	);
}

async function optionalTimestamp(
	ctx: ActionCtx,
	userId: Id<'users'>,
	args: ToolArgs,
	key: string,
	endOfDay = false,
	cachedTz?: { value: string | undefined }
): Promise<number | undefined> {
	if (args[key] === undefined) return undefined;
	return await parseTimestampValue(
		ctx,
		userId,
		args[key],
		key,
		endOfDay,
		cachedTz
	);
}

async function optionalNullableTimestamp(
	ctx: ActionCtx,
	userId: Id<'users'>,
	args: ToolArgs,
	key: string,
	cachedTz?: { value: string | undefined }
): Promise<number | null | undefined> {
	if (args[key] === undefined || args[key] === null) {
		return args[key] as null | undefined;
	}
	return await parseTimestampValue(
		ctx,
		userId,
		args[key],
		key,
		false,
		cachedTz
	);
}

interface ParsedLineItem {
	label: string;
	hours?: number;
	quantity?: number;
	unitPrice?: number;
	amount?: number;
}

function parseLineItems(raw: unknown, key: string): ParsedLineItem[] {
	if (!Array.isArray(raw) || raw.length === 0) {
		throw new Error(
			`Argument "${key}" must be a non-empty array of line items`
		);
	}
	return raw.map((entry, idx) => {
		if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
			throw new Error(`Argument "${key}[${idx}]" must be an object`);
		}
		const obj = entry as ToolArgs;
		const label = requireString(obj, 'label');
		const hours = optionalNumber(obj, 'hours');
		const quantity = optionalNumber(obj, 'quantity');
		const unitPrice = optionalNumber(obj, 'unitPrice');
		const amount = optionalNumber(obj, 'amount');
		return { label, hours, quantity, unitPrice, amount };
	});
}

/** Convex re-validates the id format inside the internal function. */
function requireId<
	Table extends
		| 'tasks'
		| 'sessions'
		| 'tags'
		| 'invoices'
		| 'boards'
		| 'notifications'
		| 'reportNotes'
>(args: ToolArgs, key = 'id'): Id<Table> {
	return requireString(args, key) as Id<Table>;
}

// ── Tool definitions ───────────────────────────────────────────────

const TOOLS: ToolDef[] = [
	// ── Tasks ───────────────────────────────────────────────────────
	{
		name: 'list_tasks',
		description:
			"List the user's tasks sorted by priority (active first, then inbox, then done; due dates break ties). Optionally filter by status, tag name, or completion time range. Returns compact task objects without full markdown content — use get_task for that.",
		inputSchema: {
			type: 'object',
			properties: {
				status: STATUS_SCHEMA,
				tag: {
					type: 'string',
					description:
						'Filter to tasks having this tag name (case-insensitive).'
				},
				completedAfter: {
					...TIMESTAMP_SCHEMA,
					description:
						'Only include tasks completed on or after this date/timestamp.'
				},
				completedBefore: {
					...TIMESTAMP_SCHEMA,
					description:
						'Only include tasks completed on or before this date/timestamp.'
				},
				limit: {
					type: 'number',
					description: 'Max tasks to return (1-100, default 25).'
				}
			}
		},
		run: async (ctx, userId, args) => {
			const tz = { value: undefined as string | undefined };
			return await ctx.runQuery(internal.tasks.listForUser, {
				userId,
				status: optionalEnum(args, 'status', TASK_STATUSES),
				tag: optionalNonEmptyString(args, 'tag'),
				completedAfter: await optionalTimestamp(
					ctx,
					userId,
					args,
					'completedAfter',
					false,
					tz
				),
				completedBefore: await optionalTimestamp(
					ctx,
					userId,
					args,
					'completedBefore',
					true,
					tz
				),
				limit: optionalNumber(args, 'limit')
			});
		}
	},
	{
		name: 'search_tasks',
		description:
			'Full-text search across all task content (titles, bodies, tags), ranked by relevance. Returns up to 20 compact task objects.',
		inputSchema: {
			type: 'object',
			properties: {
				query: { type: 'string', description: 'Search terms.' },
				status: STATUS_SCHEMA
			},
			required: ['query']
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.tasks.searchForUser, {
				userId,
				query: requireString(args, 'query'),
				status: optionalEnum(args, 'status', TASK_STATUSES)
			})
	},
	{
		name: 'get_task',
		description:
			'Get a single task by id, including its full markdown content (rawContent) and comment counts.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Task id from list/search results.' }
			},
			required: ['id']
		},
		run: async (ctx, userId, args) => {
			const task = await ctx.runQuery(internal.tasks.getForUser, {
				userId,
				id: requireId<'tasks'>(args)
			});
			if (task === null) throw new Error('Task not found');
			return task;
		}
	},
	{
		name: 'create_task',
		description:
			"Create a new task from markdown. The first line or heading becomes the title. Add 'due:' tokens for a due date (due:2026-07-20, due:today, due:tomorrow, due:next-week, due:monday…due:sunday) and '+tagname' tokens for tags (auto-created). New tasks start in the 'inbox' status. Returns the created task so you can see how it was parsed.",
		inputSchema: {
			type: 'object',
			properties: {
				content: {
					type: 'string',
					description:
						"Markdown task content, e.g. '# Ship the report due:friday +client-acme'."
				}
			},
			required: ['content']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.tasks.createForUser, {
				userId,
				rawContent: requireString(args, 'content')
			})
	},
	{
		name: 'update_task',
		description:
			"REPLACES a task's entire markdown content and re-derives title, due date, and tags from it. Call get_task first and send back the full edited content — partial content will overwrite everything else.",
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Task id.' },
				content: {
					type: 'string',
					description: 'The complete new markdown content for the task.'
				}
			},
			required: ['id', 'content']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.tasks.updateForUser, {
				userId,
				id: requireId<'tasks'>(args),
				rawContent: requireString(args, 'content')
			})
	},
	{
		name: 'set_task_status',
		description:
			"Change a task's status. Setting 'done' records the completion time; moving away from 'done' clears it. Moving to 'active' or 'done' auto-links to a running session per user settings.",
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Task id.' },
				status: { ...STATUS_SCHEMA, description: 'The new status.' }
			},
			required: ['id', 'status']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.tasks.setStatusForUser, {
				userId,
				id: requireId<'tasks'>(args),
				status: requireEnum(args, 'status', TASK_STATUSES)
			})
	},
	{
		name: 'delete_task',
		description: 'Permanently delete a task by id.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Task id to delete.' }
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.tasks.removeForUser, {
				userId,
				id: requireId<'tasks'>(args)
			})
	},

	// ── Sessions / Time Tracking ────────────────────────────────────
	{
		name: 'list_sessions',
		description:
			'List time-tracking sessions newest-first, optionally filtered by date range and/or tag name. Includes tags and linked tasks by default.',
		inputSchema: {
			type: 'object',
			properties: {
				startAfter: {
					...TIMESTAMP_SCHEMA,
					description:
						'Include sessions starting on or after this date/timestamp.'
				},
				startBefore: {
					...TIMESTAMP_SCHEMA,
					description:
						'Include sessions starting on or before this date/timestamp.'
				},
				tag: {
					type: 'string',
					description: 'Filter to sessions having this tag name.'
				},
				includeTasks: {
					type: 'boolean',
					description: 'Include linked tasks on each session (default true).'
				},
				limit: {
					type: 'number',
					description: 'Max sessions to return (1-200, default 50).'
				}
			}
		},
		run: async (ctx, userId, args) => {
			const tz = { value: undefined as string | undefined };
			return await ctx.runQuery(internal.sessions.listForUser, {
				userId,
				startAfter: await optionalTimestamp(
					ctx,
					userId,
					args,
					'startAfter',
					false,
					tz
				),
				startBefore: await optionalTimestamp(
					ctx,
					userId,
					args,
					'startBefore',
					true,
					tz
				),
				tag: optionalNonEmptyString(args, 'tag'),
				includeTasks: optionalBoolean(args, 'includeTasks'),
				limit: optionalNumber(args, 'limit')
			});
		}
	},
	{
		name: 'get_session',
		description:
			'Get a single time-tracking session by id, including its tags and linked tasks.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Session id.' }
			},
			required: ['id']
		},
		run: async (ctx, userId, args) => {
			const session = await ctx.runQuery(internal.sessions.getForUser, {
				userId,
				id: requireId<'sessions'>(args)
			});
			if (session === null) throw new Error('Session not found');
			return session;
		}
	},
	{
		name: 'get_active_session',
		description:
			'Get the currently running timer session (with elapsed duration, tags, and linked tasks), or null if no timer is running.',
		inputSchema: {
			type: 'object',
			properties: {}
		},
		run: (ctx, userId) =>
			ctx.runQuery(internal.sessions.activeForUser, { userId })
	},
	{
		name: 'start_session',
		description:
			"Start a live timer session. Fails if a timer is already running. Automatically links active tasks according to the user's autoLinkMode setting.",
		inputSchema: {
			type: 'object',
			properties: {
				description: {
					type: 'string',
					description: 'Optional description of what is being worked on.'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description: 'Optional tag names (auto-created if new).'
				},
				startTime: {
					...TIMESTAMP_SCHEMA,
					description: 'Optional backdated start timestamp (defaults to now).'
				}
			}
		},
		run: async (ctx, userId, args) =>
			await ctx.runMutation(internal.sessions.startForUser, {
				userId,
				description: optionalString(args, 'description'),
				tags: optionalStringArray(args, 'tags'),
				startTime: await optionalTimestamp(ctx, userId, args, 'startTime')
			})
	},
	{
		name: 'stop_session',
		description:
			'Stop the currently running timer session and return the completed session.',
		inputSchema: {
			type: 'object',
			properties: {}
		},
		run: (ctx, userId) =>
			ctx.runMutation(internal.sessions.stopForUser, { userId })
	},
	{
		name: 'log_session',
		description:
			'Log a completed manual time session with explicit startTime and endTime.',
		inputSchema: {
			type: 'object',
			properties: {
				startTime: {
					...TIMESTAMP_SCHEMA,
					description: 'Session start timestamp.'
				},
				endTime: {
					...TIMESTAMP_SCHEMA,
					description: 'Session end timestamp (must be after startTime).'
				},
				description: {
					type: 'string',
					description: 'Optional session description.'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description: 'Optional tag names (auto-created if new).'
				},
				taskIds: {
					type: 'array',
					items: { type: 'string' },
					description: 'Optional task IDs to link to this session.'
				}
			},
			required: ['startTime', 'endTime']
		},
		run: async (ctx, userId, args) => {
			const tz = { value: undefined as string | undefined };
			const taskIds = optionalStringArray(args, 'taskIds') as
				| Id<'tasks'>[]
				| undefined;
			return await ctx.runMutation(internal.sessions.logForUser, {
				userId,
				startTime: await requireTimestamp(
					ctx,
					userId,
					args,
					'startTime',
					false,
					tz
				),
				endTime: await requireTimestamp(
					ctx,
					userId,
					args,
					'endTime',
					false,
					tz
				),
				description: optionalString(args, 'description'),
				tags: optionalStringArray(args, 'tags'),
				taskIds
			});
		}
	},
	{
		name: 'update_session',
		description:
			"Update a session's startTime, endTime, description (pass null to clear), or tags (replaces tag list).",
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Session id.' },
				startTime: TIMESTAMP_SCHEMA,
				endTime: TIMESTAMP_SCHEMA,
				description: {
					type: ['string', 'null'],
					description: 'New description, or null to clear.'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description: 'Complete new list of tag names.'
				}
			},
			required: ['id']
		},
		run: async (ctx, userId, args) => {
			const tz = { value: undefined as string | undefined };
			return await ctx.runMutation(internal.sessions.updateForUser, {
				userId,
				id: requireId<'sessions'>(args),
				startTime: await optionalTimestamp(
					ctx,
					userId,
					args,
					'startTime',
					false,
					tz
				),
				endTime: await optionalTimestamp(
					ctx,
					userId,
					args,
					'endTime',
					false,
					tz
				),
				description: optionalNullableString(args, 'description'),
				tags: optionalStringArray(args, 'tags')
			});
		}
	},
	{
		name: 'delete_session',
		description: 'Permanently delete a session by id.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Session id to delete.' }
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.sessions.removeForUser, {
				userId,
				id: requireId<'sessions'>(args)
			})
	},
	{
		name: 'link_task_to_session',
		description: 'Link a task to a time-tracking session.',
		inputSchema: {
			type: 'object',
			properties: {
				sessionId: { type: 'string', description: 'Session id.' },
				taskId: { type: 'string', description: 'Task id.' }
			},
			required: ['sessionId', 'taskId']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.sessions.linkTaskForUser, {
				userId,
				sessionId: requireId<'sessions'>(args, 'sessionId'),
				taskId: requireId<'tasks'>(args, 'taskId')
			})
	},
	{
		name: 'unlink_task_from_session',
		description: 'Remove a task link from a time-tracking session.',
		inputSchema: {
			type: 'object',
			properties: {
				sessionId: { type: 'string', description: 'Session id.' },
				taskId: { type: 'string', description: 'Task id.' }
			},
			required: ['sessionId', 'taskId']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.sessions.unlinkTaskForUser, {
				userId,
				sessionId: requireId<'sessions'>(args, 'sessionId'),
				taskId: requireId<'tasks'>(args, 'taskId')
			})
	},

	// ── Reports & MCP-Only Agent Report Notes ───────────────────────
	{
		name: 'get_work_report',
		description:
			'Get the structured work report for a date range (YYYY-MM-DD to YYYY-MM-DD): sessions grouped by day with durations, linked tasks, totals, and any agent report notes overlapping the period.',
		inputSchema: {
			type: 'object',
			properties: {
				startDate: {
					type: 'string',
					description: 'Period start date (YYYY-MM-DD, inclusive).'
				},
				endDate: {
					type: 'string',
					description: 'Period end date (YYYY-MM-DD, inclusive).'
				},
				tag: {
					type: 'string',
					description: 'Optional tag name to scope sessions and notes.'
				}
			},
			required: ['startDate', 'endDate']
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.sessions.getWorkReportForUser, {
				userId,
				startDate: requireIsoDate(args, 'startDate'),
				endDate: requireIsoDate(args, 'endDate'),
				tag: optionalNonEmptyString(args, 'tag')
			})
	},
	{
		name: 'list_report_notes',
		description:
			'List agent report notes (MCP-only). Optionally filter to notes overlapping a YYYY-MM-DD date range or having a specific tag.',
		inputSchema: {
			type: 'object',
			properties: {
				startDate: {
					type: 'string',
					description:
						'Optional lower bound YYYY-MM-DD (returns notes with endDate >= startDate).'
				},
				endDate: {
					type: 'string',
					description:
						'Optional upper bound YYYY-MM-DD (returns notes with startDate <= endDate).'
				},
				tag: {
					type: 'string',
					description: 'Optional tag name filter.'
				},
				limit: {
					type: 'number',
					description: 'Max notes to return (1-100, default 50).'
				}
			}
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.sessions.listReportNotesForUser, {
				userId,
				startDate: optionalIsoDate(args, 'startDate'),
				endDate: optionalIsoDate(args, 'endDate'),
				tag: optionalNonEmptyString(args, 'tag'),
				limit: optionalNumber(args, 'limit')
			})
	},
	{
		name: 'add_report_note',
		description:
			'MCP-ONLY endpoint: record an agent note summarizing what was built and shipped for a date or date range (e.g. a weekly recap). Any report note whose period overlaps the user-selected range on the Reports page is automatically included in the exported PDF work report.',
		inputSchema: {
			type: 'object',
			properties: {
				startDate: {
					type: 'string',
					description:
						'Period start date in YYYY-MM-DD format (e.g. Monday of the week).'
				},
				endDate: {
					type: 'string',
					description:
						'Period end date in YYYY-MM-DD format, inclusive (defaults to startDate for single-day notes).'
				},
				title: {
					type: 'string',
					description:
						'Optional short heading for the note (e.g. "Week of Nov 23 — Shipped Auth & Billing").'
				},
				content: {
					type: 'string',
					description:
						'Plain text / newline-separated bullet list summarizing what was built and shipped.'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description:
						'Optional project/context tag names associated with this note (auto-created if new).'
				},
				source: {
					type: 'string',
					description:
						'Optional identifier of the agent or workflow that created the note (e.g. "weekly-ship-agent").'
				}
			},
			required: ['startDate', 'content']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.sessions.addReportNoteForUser, {
				userId,
				startDate: requireIsoDate(args, 'startDate'),
				endDate: optionalIsoDate(args, 'endDate'),
				title: optionalString(args, 'title'),
				content: requireString(args, 'content'),
				tags: optionalStringArray(args, 'tags'),
				source: optionalString(args, 'source')
			})
	},
	{
		name: 'update_report_note',
		description:
			'MCP-ONLY endpoint: update an existing agent report note by id. Pass null for title or source to clear them.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Report note id.' },
				startDate: {
					type: 'string',
					description: 'New start date (YYYY-MM-DD).'
				},
				endDate: {
					type: 'string',
					description: 'New end date (YYYY-MM-DD).'
				},
				title: {
					type: ['string', 'null'],
					description: 'New heading, or null to clear.'
				},
				content: {
					type: 'string',
					description: 'Updated note content.'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description: 'Complete new list of tag names.'
				},
				source: {
					type: ['string', 'null'],
					description: 'New source identifier, or null to clear.'
				}
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.sessions.updateReportNoteForUser, {
				userId,
				id: requireId<'reportNotes'>(args),
				startDate: optionalIsoDate(args, 'startDate'),
				endDate: optionalIsoDate(args, 'endDate'),
				title: optionalNullableString(args, 'title'),
				content: optionalNonEmptyString(args, 'content'),
				tags: optionalStringArray(args, 'tags'),
				source: optionalNullableString(args, 'source')
			})
	},
	{
		name: 'delete_report_note',
		description:
			'MCP-ONLY endpoint: permanently delete an agent report note by id.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Report note id to delete.' }
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.sessions.deleteReportNoteForUser, {
				userId,
				id: requireId<'reportNotes'>(args)
			})
	},

	// ── Tags ────────────────────────────────────────────────────────
	{
		name: 'list_tags',
		description:
			'List all tags for the user, optionally filtered by type ("priority", "project", "category", "context").',
		inputSchema: {
			type: 'object',
			properties: {
				type: {
					type: 'string',
					description:
						'Optional tag type filter (e.g. "priority", "project", "category", "context").'
				}
			}
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.tags.listForUser, {
				userId,
				type: optionalNonEmptyString(args, 'type')
			})
	},
	{
		name: 'get_tag',
		description: 'Get a single tag by id or by name.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Tag id.' },
				name: { type: 'string', description: 'Tag name (case-insensitive).' }
			}
		},
		run: async (ctx, userId, args) => {
			const id = optionalNonEmptyString(args, 'id') as Id<'tags'> | undefined;
			const name = optionalNonEmptyString(args, 'name');
			if (id === undefined && name === undefined) {
				throw new Error('Provide either "id" or "name"');
			}
			const tag = await ctx.runQuery(internal.tags.getForUser, {
				userId,
				id,
				name
			});
			if (tag === null) throw new Error('Tag not found');
			return tag;
		}
	},
	{
		name: 'create_tag',
		description:
			'Create a tag (or return the existing tag if the name already exists).',
		inputSchema: {
			type: 'object',
			properties: {
				name: { type: 'string', description: 'Tag name.' },
				type: {
					type: 'string',
					description:
						'Optional tag type: "priority", "project", "category", or "context".'
				},
				color: {
					type: 'string',
					description: 'Optional hex color, e.g. "#7aa2f7".'
				}
			},
			required: ['name']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.tags.createForUser, {
				userId,
				name: requireString(args, 'name'),
				type: optionalNonEmptyString(args, 'type'),
				color: optionalNonEmptyString(args, 'color')
			})
	},
	{
		name: 'update_tag',
		description:
			"Update a tag's type and/or color. Pass null to clear a field.",
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Tag id.' },
				type: {
					type: ['string', 'null'],
					description:
						'New tag type ("priority", "project", "category", "context") or null to clear.'
				},
				color: {
					type: ['string', 'null'],
					description: 'New hex color (e.g. "#f7768e") or null to clear.'
				}
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.tags.updateForUser, {
				userId,
				id: requireId<'tags'>(args),
				type: optionalNullableString(args, 'type'),
				color: optionalNullableString(args, 'color')
			})
	},
	{
		name: 'delete_tag',
		description:
			'Delete a tag and asynchronously remove its references from tasks and sessions.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Tag id to delete.' }
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.tags.removeForUser, {
				userId,
				id: requireId<'tags'>(args)
			})
	},

	// ── Invoices ────────────────────────────────────────────────────
	{
		name: 'list_invoices',
		description:
			'List invoices newest-first, optionally filtered by status ("draft", "sent", "paid").',
		inputSchema: {
			type: 'object',
			properties: {
				status: INVOICE_STATUS_SCHEMA,
				limit: {
					type: 'number',
					description: 'Max invoices to return (1-100, default 50).'
				}
			}
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.invoices.listForUser, {
				userId,
				status: optionalEnum(args, 'status', INVOICE_STATUSES),
				limit: optionalNumber(args, 'limit')
			})
	},
	{
		name: 'get_invoice',
		description: 'Get a single invoice by id.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Invoice id.' }
			},
			required: ['id']
		},
		run: async (ctx, userId, args) => {
			const inv = await ctx.runQuery(internal.invoices.getForUser, {
				userId,
				id: requireId<'invoices'>(args)
			});
			if (inv === null) throw new Error('Invoice not found');
			return inv;
		}
	},
	{
		name: 'get_next_invoice_number',
		description:
			'Get the next sequential suggested invoice number (e.g. "INV-004").',
		inputSchema: {
			type: 'object',
			properties: {}
		},
		run: (ctx, userId) =>
			ctx.runQuery(internal.invoices.getNextNumberForUser, { userId })
	},
	{
		name: 'create_invoice',
		description:
			'Create a new draft invoice. Defaults fromName/fromEmail from the user profile and fromAddress/hourlyRate/currency/paymentTerms from user settings when omitted. Automatically computes line item amounts, subtotal, and total when omitted.',
		inputSchema: {
			type: 'object',
			properties: {
				invoiceNumber: {
					type: 'string',
					description:
						'Optional custom invoice number (auto-generated if omitted).'
				},
				startDate: {
					...TIMESTAMP_SCHEMA,
					description: 'Billing period start date.'
				},
				endDate: {
					...TIMESTAMP_SCHEMA,
					description: 'Billing period end date.'
				},
				clientName: { type: 'string', description: 'Client name.' },
				clientAddress: {
					type: 'string',
					description: 'Optional client address.'
				},
				fromName: {
					type: 'string',
					description: 'Sender name (defaults to user profile name).'
				},
				fromEmail: {
					type: 'string',
					description: 'Sender email (defaults to user profile email).'
				},
				fromAddress: {
					type: 'string',
					description: 'Sender address (defaults to user settings).'
				},
				hourlyRate: {
					type: 'number',
					description: 'Hourly rate (defaults to user settings).'
				},
				currency: {
					type: 'string',
					description:
						'Currency code, e.g. "USD" (defaults to user settings or USD).'
				},
				lineItems: {
					type: 'array',
					items: LINE_ITEM_SCHEMA,
					description: 'One or more session-based or custom line items.'
				},
				subtotal: {
					type: 'number',
					description: 'Optional subtotal override (auto-summed if omitted).'
				},
				total: {
					type: 'number',
					description: 'Optional total override (defaults to subtotal).'
				},
				paymentTerms: {
					type: 'string',
					description: 'Optional payment terms, e.g. "Net 30".'
				},
				dueDate: {
					...TIMESTAMP_SCHEMA,
					description: 'Optional due date.'
				},
				notes: { type: 'string', description: 'Optional free-form notes.' }
			},
			required: ['startDate', 'endDate', 'clientName', 'lineItems']
		},
		run: async (ctx, userId, args) => {
			const tz = { value: undefined as string | undefined };
			return await ctx.runMutation(internal.invoices.createForUser, {
				userId,
				invoiceNumber: optionalString(args, 'invoiceNumber'),
				startDate: await requireTimestamp(
					ctx,
					userId,
					args,
					'startDate',
					false,
					tz
				),
				endDate: await requireTimestamp(
					ctx,
					userId,
					args,
					'endDate',
					false,
					tz
				),
				fromName: optionalString(args, 'fromName'),
				fromEmail: optionalString(args, 'fromEmail'),
				fromAddress: optionalString(args, 'fromAddress'),
				clientName: requireString(args, 'clientName'),
				clientAddress: optionalString(args, 'clientAddress'),
				hourlyRate: optionalNumber(args, 'hourlyRate'),
				currency: optionalString(args, 'currency'),
				lineItems: parseLineItems(args.lineItems, 'lineItems'),
				subtotal: optionalNumber(args, 'subtotal'),
				total: optionalNumber(args, 'total'),
				paymentTerms: optionalString(args, 'paymentTerms'),
				dueDate: await optionalTimestamp(
					ctx,
					userId,
					args,
					'dueDate',
					false,
					tz
				),
				notes: optionalString(args, 'notes')
			});
		}
	},
	{
		name: 'update_invoice',
		description:
			'Update fields on an existing invoice. Pass null for optional fields (fromAddress, clientAddress, paymentTerms, dueDate, notes) to clear them.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Invoice id.' },
				invoiceNumber: { type: 'string' },
				fromName: { type: 'string' },
				fromEmail: { type: 'string' },
				fromAddress: { type: ['string', 'null'] },
				clientName: { type: 'string' },
				clientAddress: { type: ['string', 'null'] },
				hourlyRate: { type: 'number' },
				currency: { type: 'string' },
				lineItems: { type: 'array', items: LINE_ITEM_SCHEMA },
				subtotal: { type: 'number' },
				total: { type: 'number' },
				paymentTerms: { type: ['string', 'null'] },
				dueDate: {
					oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'null' }]
				},
				notes: { type: ['string', 'null'] }
			},
			required: ['id']
		},
		run: async (ctx, userId, args) => {
			const tz = { value: undefined as string | undefined };
			return await ctx.runMutation(internal.invoices.updateForUser, {
				userId,
				id: requireId<'invoices'>(args),
				invoiceNumber: optionalNonEmptyString(args, 'invoiceNumber'),
				fromName: optionalNonEmptyString(args, 'fromName'),
				fromEmail: optionalString(args, 'fromEmail'),
				fromAddress: optionalNullableString(args, 'fromAddress'),
				clientName: optionalNonEmptyString(args, 'clientName'),
				clientAddress: optionalNullableString(args, 'clientAddress'),
				hourlyRate: optionalNumber(args, 'hourlyRate'),
				currency: optionalNonEmptyString(args, 'currency'),
				lineItems:
					args.lineItems !== undefined
						? parseLineItems(args.lineItems, 'lineItems')
						: undefined,
				subtotal: optionalNumber(args, 'subtotal'),
				total: optionalNumber(args, 'total'),
				paymentTerms: optionalNullableString(args, 'paymentTerms'),
				dueDate: await optionalNullableTimestamp(
					ctx,
					userId,
					args,
					'dueDate',
					tz
				),
				notes: optionalNullableString(args, 'notes')
			});
		}
	},
	{
		name: 'set_invoice_status',
		description: "Change an invoice's status ('draft', 'sent', or 'paid').",
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Invoice id.' },
				status: INVOICE_STATUS_SCHEMA
			},
			required: ['id', 'status']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.invoices.setStatusForUser, {
				userId,
				id: requireId<'invoices'>(args),
				status: requireEnum(args, 'status', INVOICE_STATUSES)
			})
	},
	{
		name: 'delete_invoice',
		description: 'Permanently delete an invoice by id.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Invoice id to delete.' }
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.invoices.removeForUser, {
				userId,
				id: requireId<'invoices'>(args)
			})
	},

	// ── Boards, Comments & Board Chat ───────────────────────────────
	{
		name: 'list_boards',
		description:
			'List all shared boards owned by the user (name, slug, active state, filters).',
		inputSchema: {
			type: 'object',
			properties: {}
		},
		run: (ctx, userId) => ctx.runQuery(internal.boards.listForUser, { userId })
	},
	{
		name: 'get_board',
		description:
			'Get a single board by id, including its resolved filter tags and comment count.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Board id.' }
			},
			required: ['id']
		},
		run: async (ctx, userId, args) => {
			const board = await ctx.runQuery(internal.boards.getForUser, {
				userId,
				id: requireId<'boards'>(args)
			});
			if (board === null) throw new Error('Board not found');
			return board;
		}
	},
	{
		name: 'get_board_tasks',
		description:
			'Get the priority-sorted tasks currently visible on a shared board, with per-board comment counts.',
		inputSchema: {
			type: 'object',
			properties: {
				boardId: { type: 'string', description: 'Board id.' }
			},
			required: ['boardId']
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.boards.getTasksForUser, {
				userId,
				boardId: requireId<'boards'>(args, 'boardId')
			})
	},
	{
		name: 'create_board',
		description:
			'Create a new shared board with optional status and tag filters. Generates a random slug and password (returned once).',
		inputSchema: {
			type: 'object',
			properties: {
				name: { type: 'string', description: 'Board name.' },
				statusFilters: {
					type: 'array',
					items: STATUS_SCHEMA,
					description: 'Statuses to include (OR logic; empty = all).'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description:
						'Existing tag names (or IDs) that tasks must match (AND logic).'
				}
			},
			required: ['name']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.boards.createForUser, {
				userId,
				name: requireString(args, 'name'),
				statusFilters: optionalStatusArray(args, 'statusFilters'),
				tags: optionalStringArray(args, 'tags')
			})
	},
	{
		name: 'update_board',
		description:
			"Update a board's name, statusFilters (pass [] to clear), and/or tag filters (pass [] to clear).",
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Board id.' },
				name: { type: 'string', description: 'New board name.' },
				statusFilters: {
					type: 'array',
					items: STATUS_SCHEMA,
					description: 'New status filters (empty array clears filter).'
				},
				tags: {
					type: 'array',
					items: { type: 'string' },
					description: 'New tag names or IDs (empty array clears filter).'
				}
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.boards.updateForUser, {
				userId,
				id: requireId<'boards'>(args),
				name: optionalNonEmptyString(args, 'name'),
				statusFilters: optionalStatusArray(args, 'statusFilters'),
				tags: optionalStringArray(args, 'tags')
			})
	},
	{
		name: 'toggle_board_active',
		description: "Toggle or explicitly set a board's active/shared state.",
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Board id.' },
				isActive: {
					type: 'boolean',
					description: 'Optional explicit active state; toggles if omitted.'
				}
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.boards.toggleActiveForUser, {
				userId,
				id: requireId<'boards'>(args),
				isActive: optionalBoolean(args, 'isActive')
			})
	},
	{
		name: 'regenerate_board_password',
		description:
			'Regenerate the access password for a board. Returns the new plaintext password once.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Board id.' }
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.boards.regeneratePasswordForUser, {
				userId,
				id: requireId<'boards'>(args)
			})
	},
	{
		name: 'delete_board',
		description:
			'Permanently delete a board along with all its comments, chat messages, and notifications.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Board id to delete.' }
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.boards.removeForUser, {
				userId,
				id: requireId<'boards'>(args)
			})
	},
	{
		name: 'get_board_comments',
		description:
			'Get collaborator comments on a board, optionally filtered to a single taskId.',
		inputSchema: {
			type: 'object',
			properties: {
				boardId: { type: 'string', description: 'Board id.' },
				taskId: {
					type: 'string',
					description: 'Optional task id to filter comments.'
				}
			},
			required: ['boardId']
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.boards.getCommentsForUser, {
				userId,
				boardId: requireId<'boards'>(args, 'boardId'),
				taskId: optionalNonEmptyString(args, 'taskId') as
					| Id<'tasks'>
					| undefined
			})
	},
	{
		name: 'get_task_comments',
		description:
			'Get all board comments for a specific task across all boards, chronologically.',
		inputSchema: {
			type: 'object',
			properties: {
				taskId: { type: 'string', description: 'Task id.' }
			},
			required: ['taskId']
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.boards.getCommentsByTaskForUser, {
				userId,
				taskId: requireId<'tasks'>(args, 'taskId')
			})
	},
	{
		name: 'mark_task_comments_seen',
		description: 'Mark all unseen board comments on a task as seen.',
		inputSchema: {
			type: 'object',
			properties: {
				taskId: { type: 'string', description: 'Task id.' }
			},
			required: ['taskId']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.boards.markTaskCommentsSeenForUser, {
				userId,
				taskId: requireId<'tasks'>(args, 'taskId')
			})
	},
	{
		name: 'get_board_messages',
		description:
			'Get all board-level chat messages for a board, chronologically.',
		inputSchema: {
			type: 'object',
			properties: {
				boardId: { type: 'string', description: 'Board id.' }
			},
			required: ['boardId']
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.boards.getMessagesForUser, {
				userId,
				boardId: requireId<'boards'>(args, 'boardId')
			})
	},
	{
		name: 'send_board_message',
		description: 'Send a chat message to a shared board as the board owner.',
		inputSchema: {
			type: 'object',
			properties: {
				boardId: { type: 'string', description: 'Board id.' },
				content: { type: 'string', description: 'Message content.' }
			},
			required: ['boardId', 'content']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.boards.sendMessageForUser, {
				userId,
				boardId: requireId<'boards'>(args, 'boardId'),
				content: requireString(args, 'content')
			})
	},

	// ── Notifications / Inbox ───────────────────────────────────────
	{
		name: 'list_notifications',
		description:
			'List inbox notifications (collaborator comments, board chats, priority changes) newest-first, along with total unreadCount.',
		inputSchema: {
			type: 'object',
			properties: {
				unreadOnly: {
					type: 'boolean',
					description:
						'If true, only return unread notifications (default false).'
				},
				limit: {
					type: 'number',
					description: 'Max notifications to return (1-100, default 50).'
				}
			}
		},
		run: (ctx, userId, args) =>
			ctx.runQuery(internal.notifications.listForUser, {
				userId,
				unreadOnly: optionalBoolean(args, 'unreadOnly'),
				limit: optionalNumber(args, 'limit')
			})
	},
	{
		name: 'mark_notification_read',
		description: 'Mark a single inbox notification as read.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'Notification id.' }
			},
			required: ['id']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.notifications.markReadForUser, {
				userId,
				id: requireId<'notifications'>(args)
			})
	},
	{
		name: 'mark_all_notifications_read',
		description: 'Mark all unread inbox notifications as read.',
		inputSchema: {
			type: 'object',
			properties: {}
		},
		run: (ctx, userId) =>
			ctx.runMutation(internal.notifications.markAllReadForUser, { userId })
	},

	// ── User Profile & Settings ─────────────────────────────────────
	{
		name: 'get_user_profile',
		description:
			'Get the current user profile (name, email) and all settings (timezone, viMode, default filters, invoice defaults, autoLinkMode).',
		inputSchema: {
			type: 'object',
			properties: {}
		},
		run: (ctx, userId) =>
			ctx.runQuery(internal.users.getProfileForUser, { userId })
	},
	{
		name: 'update_user_name',
		description: "Update the current user's display name.",
		inputSchema: {
			type: 'object',
			properties: {
				name: { type: 'string', description: 'New display name.' }
			},
			required: ['name']
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.users.updateNameForUser, {
				userId,
				name: requireString(args, 'name')
			})
	},
	{
		name: 'update_user_settings',
		description:
			'Update one or more user settings (timezone, viMode, default filters, invoice defaults, autoLinkMode).',
		inputSchema: {
			type: 'object',
			properties: {
				viMode: { type: 'boolean' },
				defaultStatusFilter: {
					type: 'string',
					enum: [...DEFAULT_STATUS_FILTERS]
				},
				defaultTagFilter: {
					type: 'string',
					enum: [...DEFAULT_TAG_FILTERS]
				},
				timezone: {
					type: 'string',
					description: 'Valid IANA timezone, e.g. "America/Sao_Paulo".'
				},
				invoiceFromAddress: { type: 'string' },
				defaultHourlyRate: { type: 'number' },
				defaultCurrency: { type: 'string' },
				defaultPaymentTerms: { type: 'string' },
				defaultInvoiceTheme: {
					type: 'string',
					enum: [...INVOICE_THEMES]
				},
				tutorialCompleted: { type: 'boolean' },
				autoLinkMode: {
					type: 'string',
					enum: [...AUTO_LINK_MODES]
				}
			}
		},
		run: (ctx, userId, args) =>
			ctx.runMutation(internal.users.updateSettingsForUser, {
				userId,
				viMode: optionalBoolean(args, 'viMode'),
				defaultStatusFilter: optionalEnum(
					args,
					'defaultStatusFilter',
					DEFAULT_STATUS_FILTERS
				),
				defaultTagFilter: optionalEnum(
					args,
					'defaultTagFilter',
					DEFAULT_TAG_FILTERS
				),
				timezone: optionalNonEmptyString(args, 'timezone'),
				invoiceFromAddress: optionalString(args, 'invoiceFromAddress'),
				defaultHourlyRate: optionalNumber(args, 'defaultHourlyRate'),
				defaultCurrency: optionalNonEmptyString(args, 'defaultCurrency'),
				defaultPaymentTerms: optionalString(args, 'defaultPaymentTerms'),
				defaultInvoiceTheme: optionalEnum(
					args,
					'defaultInvoiceTheme',
					INVOICE_THEMES
				),
				tutorialCompleted: optionalBoolean(args, 'tutorialCompleted'),
				autoLinkMode: optionalEnum(args, 'autoLinkMode', AUTO_LINK_MODES)
			})
	}
];

// ── Auth ───────────────────────────────────────────────────────────

/** Copy of apiKeys.sha256Hex — kept local so this module stays self-contained. */
async function sha256Hex(input: string): Promise<string> {
	const data = new TextEncoder().encode(input);
	const hashBuffer = await crypto.subtle.digest('SHA-256', data);
	return Array.from(new Uint8Array(hashBuffer))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

/**
 * Extract the raw API key: path segment after /mcp/ (claude.ai
 * connectors can't send headers), else the Authorization bearer token.
 */
function extractApiKey(request: Request): string | null {
	const pathname = new URL(request.url).pathname;
	if (pathname.startsWith('/mcp/')) {
		const segment = decodeURIComponent(
			pathname.slice('/mcp/'.length).replace(/\/+$/, '')
		);
		if (segment.length > 0) return segment;
	}

	const auth = request.headers.get('Authorization');
	if (auth?.startsWith('Bearer ')) return auth.slice('Bearer '.length).trim();

	return null;
}

async function authenticate(
	ctx: ActionCtx,
	request: Request
): Promise<Id<'users'> | null> {
	const key = extractApiKey(request);
	// Cheap format pre-filter before hashing or touching the DB
	if (key === null || !KEY_FORMAT.test(key)) return null;

	const resolved = await ctx.runQuery(internal.apiKeys.resolve, {
		keyHash: await sha256Hex(key)
	});
	if (resolved === null) return null;

	const now = Date.now();
	if (now - (resolved.lastUsedAt ?? 0) > TOUCH_THROTTLE_MS) {
		await ctx.runMutation(internal.apiKeys.touch, { id: resolved.keyId });
	}

	return resolved.userId;
}

// ── JSON-RPC dispatch ──────────────────────────────────────────────

async function callTool(
	ctx: ActionCtx,
	userId: Id<'users'>,
	params: { name?: unknown; arguments?: unknown }
): Promise<unknown> {
	const tool = TOOLS.find((t) => t.name === params.name);
	if (tool === undefined) {
		return {
			content: [{ type: 'text', text: `Error: unknown tool "${params.name}"` }],
			isError: true
		};
	}

	try {
		const rawArgs = params.arguments;
		if (
			rawArgs !== undefined &&
			(typeof rawArgs !== 'object' ||
				rawArgs === null ||
				Array.isArray(rawArgs))
		) {
			throw new Error('Tool arguments must be a JSON object');
		}
		const args = (rawArgs ?? {}) as ToolArgs;
		const result = await tool.run(ctx, userId, args);
		return {
			content: [{ type: 'text', text: JSON.stringify(result, null, 2) }]
		};
	} catch (err) {
		// Tool execution failures (bad id, not found, validation) are
		// isError results, not JSON-RPC errors, per the MCP spec.
		const message = err instanceof Error ? err.message : String(err);
		return {
			content: [{ type: 'text', text: `Error: ${message}` }],
			isError: true
		};
	}
}

export const mcpHandler = httpAction(async (ctx, request) => {
	const userId = await authenticate(ctx, request);
	if (userId === null) {
		return new Response(
			JSON.stringify({ error: 'Invalid or missing API key' }),
			{
				status: 401,
				headers: {
					'Content-Type': 'application/json',
					'WWW-Authenticate': 'Bearer',
					...CORS_HEADERS
				}
			}
		);
	}

	// Spec: an invalid/unsupported MCP-Protocol-Version header gets a 400.
	// An absent header is fine (the dispatch below is version-independent).
	const versionHeader = request.headers.get('MCP-Protocol-Version');
	if (
		versionHeader !== null &&
		!SUPPORTED_PROTOCOL_VERSIONS.includes(versionHeader)
	) {
		return jsonResponse(
			{ error: `Unsupported MCP-Protocol-Version: ${versionHeader}` },
			400
		);
	}

	let message: unknown;
	try {
		message = await request.json();
	} catch {
		return rpcError(null, -32700, 'Parse error', 400);
	}

	// Batch requests (arrays) are not supported in stateless mode
	if (Array.isArray(message)) {
		return rpcError(null, -32600, 'Batch requests are not supported');
	}
	if (typeof message !== 'object' || message === null) {
		return rpcError(null, -32600, 'Invalid request');
	}

	const raw = message as Record<string, unknown>;

	// Notifications omit `id` entirely — acknowledged and ignored
	if (!('id' in raw)) {
		return new Response(null, { status: 202, headers: CORS_HEADERS });
	}

	const { jsonrpc, id, method, params } = raw as {
		jsonrpc?: unknown;
		id?: unknown;
		method?: unknown;
		params?: Record<string, unknown>;
	};

	// Envelope validation — note MCP forbids `id: null` on requests
	if (
		jsonrpc !== '2.0' ||
		(typeof id !== 'string' && typeof id !== 'number') ||
		typeof method !== 'string'
	) {
		return rpcError(null, -32600, 'Invalid request');
	}

	switch (method) {
		case 'initialize': {
			const requested = params?.protocolVersion;
			const protocolVersion =
				typeof requested === 'string' &&
				SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
					? requested
					: LATEST_PROTOCOL_VERSION;
			// No Mcp-Session-Id header → clients treat the server as stateless
			return rpcResult(id, {
				protocolVersion,
				capabilities: { tools: {} },
				serverInfo: SERVER_INFO
			});
		}
		case 'ping':
			return rpcResult(id, {});
		case 'tools/list':
			return rpcResult(id, {
				tools: TOOLS.map(({ name, description, inputSchema }) => ({
					name,
					description,
					inputSchema
				}))
			});
		case 'tools/call':
			return rpcResult(id, await callTool(ctx, userId, params ?? {}));
		default:
			return rpcError(id, -32601, `Method not found: ${method}`);
	}
});

/** GET/DELETE on the MCP endpoint: no SSE stream or sessions offered. */
export const mcpMethodNotAllowed = httpAction(async () => {
	return new Response(null, { status: 405, headers: CORS_HEADERS });
});

/** CORS preflight for browser-based MCP clients (e.g. MCP Inspector). */
export const mcpOptions = httpAction(async () => {
	return new Response(null, { status: 204, headers: CORS_HEADERS });
});
