/**
 * Server-side WorkOS session management.
 *
 * The session is a sealed (encrypted) httpOnly cookie holding the WorkOS
 * access and refresh tokens. hooks.server.ts resolves it on every request and
 * refreshes the access token when it expires.
 *
 * One rule matters here: the cookie is deleted only when WorkOS says the
 * session is over. Every other failure leaves it alone, because deleting it
 * forces a new login.
 */
import { WorkOS } from '@workos-inc/node';
import { dev } from '$app/environment';
import { WORKOS_API_KEY, WORKOS_COOKIE_PASSWORD } from '$env/static/private';
import { PUBLIC_WORKOS_CLIENT_ID } from '$env/static/public';
import type { Cookies } from '@sveltejs/kit';
import type { User } from '@workos-inc/node';

const SESSION_COOKIE = 'wq_session';

const SESSION_COOKIE_OPTIONS = {
	path: '/',
	httpOnly: true,
	sameSite: 'lax',
	// Allow the cookie over plain http during local dev
	secure: !dev,
	// The longest lifetime browsers accept. WorkOS decides when a session
	// ends (dashboard: Applications > Sessions), so the cookie must not be
	// the thing that expires first.
	maxAge: 60 * 60 * 24 * 400
} as const;

/** Refresh when the access token has less than this left. */
const MIN_TOKEN_SECONDS = 30;

export const workos = new WorkOS(WORKOS_API_KEY, {
	clientId: PUBLIC_WORKOS_CLIENT_ID,
	// Fail fast instead of holding a page render. The browser retries.
	timeout: 10_000,
	maxRetries: 0
});

export interface AuthSession {
	user: User;
	accessToken: string;
	sessionId: string;
}

export type SessionResult =
	/** Usable. `sealedSession` is set when the tokens were refreshed. */
	| { status: 'active'; auth: AuthSession; sealedSession?: string }
	/** Couldn't tell right now (network, 5xx, rate limit). Try again later. */
	| { status: 'unavailable' }
	/** WorkOS ended the session, or the cookie is unreadable. */
	| { status: 'ended' };

/** Seconds until the access token JWT expires (0 if expired/unparseable). */
function secondsRemaining(accessToken: string): number {
	try {
		const payload = JSON.parse(
			Buffer.from(accessToken.split('.')[1], 'base64url').toString()
		);
		return Math.max(0, payload.exp - Math.floor(Date.now() / 1000)) || 0;
	} catch {
		return 0;
	}
}

function loadSession(sessionData: string) {
	return workos.userManagement.loadSealedSession({
		sessionData,
		cookiePassword: WORKOS_COOKIE_PASSWORD
	});
}

/** Resolve a sealed cookie, refreshing the access token if it ran out. */
export async function resolveSession(
	sessionData: string
): Promise<SessionResult> {
	try {
		const result = await loadSession(sessionData).authenticate();

		if (result.authenticated) {
			const { user, accessToken, sessionId } = result;
			if (secondsRemaining(accessToken) >= MIN_TOKEN_SECONDS) {
				return { status: 'active', auth: { user, accessToken, sessionId } };
			}
		} else if (result.reason !== 'invalid_jwt') {
			return { status: 'ended' };
		}
	} catch (err) {
		// Unreadable cookies are reported as a result, not thrown. This is
		// WorkOS's signing keys being unreachable.
		console.error('Could not verify session:', err);
		return { status: 'unavailable' };
	}

	return refreshSession(sessionData);
}

// Share one refresh between concurrent requests for the same session. This
// only saves API calls: WorkOS doesn't rotate refresh tokens for clients that
// authenticate with a secret, so parallel refreshes elsewhere are harmless.
const inFlightRefreshes = new Map<string, Promise<SessionResult>>();

export function refreshSession(sessionData: string): Promise<SessionResult> {
	let pending = inFlightRefreshes.get(sessionData);
	if (!pending) {
		pending = doRefresh(sessionData).finally(() =>
			inFlightRefreshes.delete(sessionData)
		);
		inFlightRefreshes.set(sessionData, pending);
	}
	return pending;
}

async function doRefresh(sessionData: string): Promise<SessionResult> {
	try {
		const result = await loadSession(sessionData).refresh();

		if (!result.authenticated) {
			console.warn('Session refresh failed:', result.reason);
			return { status: result.retryable ? 'unavailable' : 'ended' };
		}

		const { user, sessionId, sealedSession, session } = result;
		if (!sealedSession || !session) return { status: 'unavailable' };
		return {
			status: 'active',
			auth: { user, sessionId, accessToken: session.accessToken },
			sealedSession
		};
	} catch (err) {
		console.error('Session refresh failed:', err);
		return { status: 'unavailable' };
	}
}

// ── Cookies ────────────────────────────────────────────────────────

export function getSessionCookie(cookies: Cookies): string | undefined {
	return cookies.get(SESSION_COOKIE);
}

export function setSessionCookie(cookies: Cookies, sealedSession: string) {
	cookies.set(SESSION_COOKIE, sealedSession, SESSION_COOKIE_OPTIONS);
}

export function deleteSessionCookie(cookies: Cookies) {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

/** Record a session result in both the response cookie and `locals`. */
export function applySession(
	cookies: Cookies,
	locals: App.Locals,
	result: SessionResult
) {
	const active = result.status === 'active';
	if (active && result.sealedSession) {
		setSessionCookie(cookies, result.sealedSession);
	} else if (result.status === 'ended') {
		deleteSessionCookie(cookies);
	}
	locals.auth = active ? result.auth : null;
	locals.hasSession = result.status !== 'ended';
	locals.sessionRefreshed = active && result.sealedSession !== undefined;
}

// Ties an OAuth callback to a login this browser started (login CSRF). Each
// attempt gets its own cookie, so two login tabs don't cancel each other.

const oauthStateCookie = (state: string) => `wq_oauth_${state}`;

export function createOauthState(cookies: Cookies): string {
	const state = crypto.randomUUID();
	cookies.set(oauthStateCookie(state), '1', {
		path: '/callback',
		httpOnly: true,
		sameSite: 'lax',
		secure: !dev,
		// Long enough to sign up and go verify an email address
		maxAge: 60 * 60
	});
	return state;
}

/** Whether `state` came from this browser. Each state works once. */
export function consumeOauthState(
	cookies: Cookies,
	state: string | null
): boolean {
	if (!state || !/^[\w-]+$/.test(state)) return false;
	const name = oauthStateCookie(state);
	if (cookies.get(name) === undefined) return false;
	cookies.delete(name, { path: '/callback' });
	return true;
}
