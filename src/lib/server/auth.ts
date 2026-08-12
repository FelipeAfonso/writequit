/**
 * Server-side WorkOS session management.
 *
 * The session lives in a sealed (encrypted) httpOnly cookie containing the
 * WorkOS access + refresh tokens. hooks.server.ts resolves it on every
 * request into `locals.auth`, transparently refreshing the access token
 * when it expires.
 */
import { WorkOS } from '@workos-inc/node';
import { WORKOS_API_KEY, WORKOS_COOKIE_PASSWORD } from '$env/static/private';
import { PUBLIC_WORKOS_CLIENT_ID } from '$env/static/public';
import { dev } from '$app/environment';
import type { User } from '@workos-inc/node';

export const SESSION_COOKIE_NAME = 'wq_session';

export const sessionCookieOptions = {
	path: '/',
	httpOnly: true,
	sameSite: 'lax',
	// Allow the cookie over plain http during local dev
	secure: !dev,
	maxAge: 60 * 60 * 24 * 30 // 30 days; actual session length is capped by WorkOS
} as const;

// Short-lived cookie correlating the OAuth callback with a login flow
// this browser actually started (login-CSRF protection).
export const OAUTH_STATE_COOKIE_NAME = 'wq_oauth_state';

export const oauthStateCookieOptions = {
	path: '/',
	httpOnly: true,
	sameSite: 'lax',
	secure: !dev,
	maxAge: 60 * 10
} as const;

export const workos = new WorkOS(WORKOS_API_KEY, {
	clientId: PUBLIC_WORKOS_CLIENT_ID
});

export interface AuthSession {
	user: User;
	accessToken: string;
	sessionId: string;
}

export interface ResolvedSession {
	auth: AuthSession | null;
	/** New sealed cookie value to set (the session was refreshed). */
	sealedSession?: string;
	/** The session is definitively dead — delete the cookie. */
	clearCookie?: boolean;
}

/** Seconds until the access token JWT expires (0 if expired/unparseable). */
export function accessTokenSecondsRemaining(accessToken: string): number {
	try {
		const payload = JSON.parse(
			Buffer.from(accessToken.split('.')[1], 'base64').toString()
		);
		if (typeof payload.exp === 'number') {
			return Math.max(0, payload.exp - Math.floor(Date.now() / 1000));
		}
	} catch {
		// fall through
	}
	return 0;
}

/**
 * Resolve a sealed session cookie into an authenticated session,
 * refreshing the access token if it has expired (or nearly has, so
 * downstream SSR queries don't race the expiry).
 */
export async function resolveSession(
	sessionData: string
): Promise<ResolvedSession> {
	const session = workos.userManagement.loadSealedSession({
		sessionData,
		cookiePassword: WORKOS_COOKIE_PASSWORD
	});

	let result: Awaited<ReturnType<typeof session.authenticate>>;
	try {
		result = await session.authenticate();
	} catch (err) {
		// Undecryptable cookie (e.g. rotated WORKOS_COOKIE_PASSWORD)
		console.error('Failed to unseal session cookie:', err);
		return { auth: null, clearCookie: true };
	}

	if (result.authenticated) {
		if (accessTokenSecondsRemaining(result.accessToken) >= 30) {
			return {
				auth: {
					user: result.user,
					accessToken: result.accessToken,
					sessionId: result.sessionId
				}
			};
		}
		// Token is about to expire — refresh proactively.
		return refreshSession(sessionData);
	}

	if (result.reason === 'invalid_jwt') {
		// Access token expired — refresh using the refresh token.
		return refreshSession(sessionData);
	}

	// invalid_session_cookie / no_session_cookie_provided: cookie is garbage.
	return { auth: null, clearCookie: true };
}

// Dedupe concurrent refreshes of the same sealed session within this
// instance. WorkOS refresh tokens are single-use, so two parallel
// refresh() calls with the same token would invalidate the session.
const inFlightRefreshes = new Map<string, Promise<ResolvedSession>>();

export function refreshSession(sessionData: string): Promise<ResolvedSession> {
	const existing = inFlightRefreshes.get(sessionData);
	if (existing) return existing;

	const pending = doRefresh(sessionData).finally(() =>
		inFlightRefreshes.delete(sessionData)
	);
	inFlightRefreshes.set(sessionData, pending);
	return pending;
}

async function doRefresh(sessionData: string): Promise<ResolvedSession> {
	const session = workos.userManagement.loadSealedSession({
		sessionData,
		cookiePassword: WORKOS_COOKIE_PASSWORD
	});

	let result: Awaited<ReturnType<typeof session.refresh>>;
	try {
		result = await session.refresh();
	} catch (err) {
		// The SDK only returns `authenticated: false` for terminal OAuth
		// errors; anything thrown here is transient (network, 5xx, rate
		// limit). Keep the cookie so a later request can retry — never
		// destroy a session over a transient failure.
		console.error('WorkOS session refresh failed (transient):', err);
		return { auth: null };
	}

	if (!result.authenticated) {
		// invalid_grant / mfa_enrollment / sso_required / invalid_session_cookie:
		// the refresh token is dead, the user must sign in again.
		console.warn('WorkOS session refresh rejected:', result.reason);
		return { auth: null, clearCookie: true };
	}

	const accessToken = result.session?.accessToken;
	if (!accessToken || !result.sealedSession) {
		return { auth: null };
	}

	return {
		auth: {
			user: result.user,
			accessToken,
			sessionId: result.sessionId
		},
		sealedSession: result.sealedSession
	};
}
