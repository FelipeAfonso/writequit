/**
 * Timezone-aware date/time formatting and calculation utilities.
 *
 * All functions accept an IANA timezone string (e.g. "America/New_York")
 * and use `Intl.DateTimeFormat` internally for correct DST handling.
 *
 * Timestamps are always UTC ms — the timezone is only used for display
 * and local-time interpretation.
 */

// ── Constants ──────────────────────────────────────────────────────

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];

// ── Low-level: extract parts in a given timezone ───────────────────

interface DateParts {
	year: number;
	month: number; // 1-12
	day: number; // 1-31
	hour: number; // 0-23
	minute: number; // 0-59
	weekday: number; // 0=Sun … 6=Sat
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(tz: string): Intl.DateTimeFormat {
	let fmt = partsFormatterCache.get(tz);
	if (!fmt) {
		fmt = new Intl.DateTimeFormat('en-US', {
			timeZone: tz,
			year: 'numeric',
			month: 'numeric',
			day: 'numeric',
			hour: 'numeric',
			minute: 'numeric',
			weekday: 'short',
			hour12: false
		});
		partsFormatterCache.set(tz, fmt);
	}
	return fmt;
}

/**
 * Extract date/time parts for a UTC ms timestamp in a given timezone.
 *
 * Uses a cached `Intl.DateTimeFormat` for correct DST handling.
 */
function getPartsInTz(ms: number, tz: string): DateParts {
	const fmt = getPartsFormatter(tz);

	const parts = fmt.formatToParts(new Date(ms));
	const map: Record<string, string> = {};
	for (const p of parts) {
		map[p.type] = p.value;
	}

	const weekdayStr = map['weekday'] ?? 'Sun';
	const weekday = SHORT_DAYS.indexOf(weekdayStr);

	return {
		year: parseInt(map['year'] ?? '2026', 10),
		month: parseInt(map['month'] ?? '1', 10),
		day: parseInt(map['day'] ?? '1', 10),
		hour: parseInt(map['hour'] ?? '0', 10) % 24, // Intl may return 24 for midnight
		minute: parseInt(map['minute'] ?? '0', 10),
		weekday: weekday >= 0 ? weekday : 0
	};
}

/**
 * Get the day of week (0=Sun … 6=Sat) for a UTC ms timestamp in the
 * given timezone, reusing the cached `Intl.DateTimeFormat` instance.
 */
export function getWeekdayInTz(ms: number, tz: string): number {
	return getPartsInTz(ms, tz).weekday;
}

// ── Formatting functions ───────────────────────────────────────────

/**
 * Format a UTC ms timestamp as `HH:MM` in the given timezone.
 *
 * Example: `formatTime(ms, 'America/New_York')` → `"14:30"`
 */
export function formatTime(ms: number, tz: string): string {
	const { hour, minute } = getPartsInTz(ms, tz);
	return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Format a UTC ms timestamp as `YYYY-MM-DD` in the given timezone.
 *
 * Example: `formatDate(ms, 'America/New_York')` → `"2026-02-04"`
 */
export function formatDate(ms: number, tz: string): string {
	const { year, month, day } = getPartsInTz(ms, tz);
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Format a UTC ms timestamp as `MM/DD` in the given timezone.
 *
 * Used for compact date display (task cards, due dates).
 */
export function formatShortDate(ms: number, tz: string): string {
	const { month, day } = getPartsInTz(ms, tz);
	return `${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
}

/**
 * Format a UTC ms timestamp as `YYYY-MM-DD HH:MM` in the given timezone.
 */
export function formatDateTime(ms: number, tz: string): string {
	const { year, month, day, hour, minute } = getPartsInTz(ms, tz);
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Format a UTC ms timestamp into a date header for session grouping.
 *
 * Returns `{ date: 'YYYY-MM-DD', label: 'Tue, Feb 4' }`.
 */
export function formatDateHeader(
	ms: number,
	tz: string
): { date: string; label: string } {
	const p = getPartsInTz(ms, tz);
	const date = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
	const dayName = SHORT_DAYS[p.weekday];
	const monthName = SHORT_MONTHS[p.month - 1];
	const label = `${dayName}, ${monthName} ${p.day}`;
	return { date, label };
}

/**
 * Format a duration in ms as a human-readable string.
 *
 * This is timezone-agnostic (pure duration math).
 */
export function formatDuration(ms: number): string {
	const totalMinutes = Math.floor(ms / 60_000);
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	if (hours === 0) return `${minutes}m`;
	return `${hours}h ${minutes}m`;
}

// ── Midnight / date boundary calculations ──────────────────────────

/**
 * Get the UTC ms timestamp for midnight (start of day) in the given
 * timezone for a given UTC ms timestamp.
 *
 * This accounts for DST — the returned timestamp represents the exact
 * moment when the calendar day starts in that timezone.
 *
 * Example: For `America/New_York` (UTC-5), midnight of Feb 4 is
 * `2026-02-04T05:00:00Z`.
 */
export function getLocalMidnight(ms: number, tz: string): number {
	const { year, month, day } = getPartsInTz(ms, tz);
	return getMidnightForDate(year, month, day, tz);
}

/**
 * Get the UTC ms timestamp for midnight of the 1st of the month
 * containing `ms`, in the given timezone.
 */
export function getMonthStart(ms: number, tz: string): number {
	const { year, month } = getPartsInTz(ms, tz);
	return getMidnightForDate(year, month, 1, tz);
}

/**
 * Add (or subtract) whole calendar days to a timestamp, returning
 * local midnight of the resulting day in the given timezone.
 *
 * Timezone- and DST-aware: works across month/year boundaries and
 * 23/25-hour DST days, unlike `midnight + days * 86_400_000`.
 */
export function addDays(midnight: number, days: number, tz: string): number {
	const { year, month, day } = getPartsInTz(midnight, tz);
	// Date.UTC normalizes day/month/year overflow (e.g. day 0 or 32)
	const norm = new Date(Date.UTC(year, month - 1, day + days));
	return getMidnightForDate(
		norm.getUTCFullYear(),
		norm.getUTCMonth() + 1,
		norm.getUTCDate(),
		tz
	);
}

/**
 * Get the UTC ms timestamp for midnight of a specific calendar date
 * in the given timezone.
 *
 * Unlike `getLocalMidnight` (which extracts the date from a timestamp),
 * this takes an explicit year/month/day — useful when you already know
 * the target date (e.g. from parsing `YYYY-MM-DD`).
 *
 * @param year  Full year (e.g. 2026).
 * @param month Month 1–12.
 * @param day   Day 1–31.
 * @param tz    IANA timezone string.
 */
export function getMidnightForDate(
	year: number,
	month: number,
	day: number,
	tz: string
): number {
	// Start with a rough estimate: UTC midnight of that date.
	const utcEstimate = Date.UTC(year, month - 1, day);

	// Check what local time that UTC estimate maps to
	const estParts = getPartsInTz(utcEstimate, tz);

	// We want the UTC instant where the local clock shows 00:00 on `day`.
	// `utcEstimate` is midnight UTC on `day`, but in the local timezone it
	// shows as (estParts.day, estParts.hour:estParts.minute).
	//
	// Case 1: estParts.day === day  → local time is ahead of UTC (positive offset, e.g. UTC+9).
	//         Local clock shows H:M of the target day, so midnight local was H:M hours *before*
	//         utcEstimate → candidate = utcEstimate - H*60min - M*min.
	//
	// Case 2: estParts.day < day    → local time is behind UTC (negative offset, e.g. UTC-3).
	//         Local clock shows H:M of the *previous* day, so midnight of the target day is
	//         (24 - H) hours *after* utcEstimate → candidate = utcEstimate + (24-H)*60min - M*min.
	//
	// Case 3: estParts.day > day    → UTC estimate crossed a month/year boundary in local time
	//         (e.g. day=1, estParts.day=31). Same logic as Case 2 but reversed.

	let candidate: number;
	if (estParts.day === day) {
		// Positive or zero UTC offset — go backward by local time-of-day
		candidate = utcEstimate - (estParts.hour * 60 + estParts.minute) * 60_000;
	} else if (estParts.day < day || estParts.day > day + 1) {
		// Negative UTC offset — local clock hasn't reached target day yet.
		// (estParts.day > day+1 handles month wrap: e.g. day=1, estParts.day=28+)
		candidate =
			utcEstimate + ((24 - estParts.hour) * 60 - estParts.minute) * 60_000;
	} else {
		// estParts.day > day (by exactly 1) — large positive offset pushed into next day.
		// Go backward by a full day plus the hours shown.
		candidate =
			utcEstimate - ((estParts.hour + 24) * 60 + estParts.minute) * 60_000;
	}

	// Verify the candidate — it should map to 00:00 of the target day
	const verify = getPartsInTz(candidate, tz);
	if (verify.day === day && verify.hour === 0 && verify.minute === 0) {
		return candidate;
	}

	// DST edge case: try ±1 hour
	for (const delta of [3_600_000, -3_600_000, 7_200_000, -7_200_000]) {
		const attempt = candidate + delta;
		const v = getPartsInTz(attempt, tz);
		if (v.day === day && v.hour === 0 && v.minute === 0) {
			return attempt;
		}
	}

	// Fallback (should never reach here)
	return candidate;
}

/**
 * Parse a `HH:MM` string into minutes since midnight.
 *
 * Returns `null` if the format is invalid or values are out of range.
 */
export function parseHHMM(time: string): number | null {
	const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
	if (!match) return null;

	const hours = parseInt(match[1], 10);
	const minutes = parseInt(match[2], 10);

	if (hours < 0 || hours > 23) return null;
	if (minutes < 0 || minutes > 59) return null;

	return hours * 60 + minutes;
}

/**
 * Build a UTC ms timestamp from a local midnight timestamp and
 * minutes since midnight.
 *
 * @param midnight UTC ms representing local midnight in the target timezone.
 * @param minutes  Minutes since midnight (0–1439).
 */
export function buildTimestamp(midnight: number, minutes: number): number {
	return midnight + minutes * 60_000;
}

/**
 * Get the start-of-week (Monday) and start-of-month boundaries
 * in the user's timezone, returned as UTC ms timestamps.
 */
export function getDateRangeBounds(
	range: 'week' | 'month',
	tz: string
): { startAfter: number } {
	const now = Date.now();
	const parts = getPartsInTz(now, tz);

	if (range === 'week') {
		// Find Monday of this week
		const dayOfWeek = parts.weekday; // 0=Sun … 6=Sat
		const diff = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // Days since Monday
		const mondayMs = now - diff * 86_400_000;
		const mondayMidnight = getLocalMidnight(mondayMs, tz);
		return { startAfter: mondayMidnight };
	}

	// month: first of this month
	return { startAfter: getMonthStart(now, tz) };
}

// ── Timezone helpers ───────────────────────────────────────────────

/**
 * Detect the browser's timezone via the `Intl` API.
 *
 * Falls back to `'UTC'` if detection fails.
 */
export function detectTimezone(): string {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone;
	} catch {
		return 'UTC';
	}
}

/**
 * Check if an IANA timezone string is valid.
 */
export function isValidTimezone(tz: string): boolean {
	try {
		Intl.DateTimeFormat(undefined, { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

/**
 * Get all available IANA timezone names.
 *
 * Uses `Intl.supportedValuesOf('timeZone')` where available,
 * with a fallback to a common subset.
 */
/**
 * Svelte context key for the timezone getter.
 *
 * The layout sets this to `() => string`. Components call it
 * to get the current timezone. Uses a getter function to
 * maintain reactivity across component boundaries.
 */
export const TIMEZONE_CTX = 'timezone';

/** Type of the timezone context value (a getter function). */
export type TimezoneGetter = () => string;

/**
 * Get all available IANA timezone names.
 *
 * Uses `Intl.supportedValuesOf('timeZone')` where available,
 * with a fallback to a common subset.
 */
export function getTimezoneList(): string[] {
	try {
		// Available in modern browsers and Node 18+
		// Cast needed: supportedValuesOf is ES2022+ but Convex tsconfig targets ES2021
		return (
			Intl as unknown as { supportedValuesOf(key: string): string[] }
		).supportedValuesOf('timeZone');
	} catch {
		// Fallback: return a minimal set
		return [
			'UTC',
			'America/New_York',
			'America/Chicago',
			'America/Denver',
			'America/Los_Angeles',
			'America/Sao_Paulo',
			'Europe/London',
			'Europe/Paris',
			'Europe/Berlin',
			'Asia/Tokyo',
			'Asia/Shanghai',
			'Asia/Kolkata',
			'Australia/Sydney',
			'Pacific/Auckland'
		];
	}
}
