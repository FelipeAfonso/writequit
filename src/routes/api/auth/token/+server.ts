import { error, text } from '@sveltejs/kit';
import {
	SESSION_COOKIE_NAME,
	sessionCookieOptions,
	refreshSession,
	accessTokenSecondsRemaining
} from '$lib/server/auth';
import type { RequestHandler } from './$types';

// Bearer tokens must never be cached by the browser or intermediaries.
const tokenResponse = (accessToken: string) =>
	text(accessToken, { headers: { 'cache-control': 'no-store' } });

/**
 * Returns the current WorkOS access token for the Convex WebSocket client.
 * With `?force=1` (Convex's forceRefreshToken) — or when the token is close
 * to expiring — the session is refreshed first, so the client never gets
 * the same stale token back.
 */
export const GET: RequestHandler = async ({ locals, cookies, url }) => {
	if (!locals.auth) {
		error(401, 'Not authenticated');
	}

	const force = url.searchParams.get('force') === '1';
	if (force || accessTokenSecondsRemaining(locals.auth.accessToken) < 60) {
		const sessionData = cookies.get(SESSION_COOKIE_NAME);
		if (sessionData) {
			const { auth, sealedSession, clearCookie } =
				await refreshSession(sessionData);
			if (sealedSession) {
				cookies.set(SESSION_COOKIE_NAME, sealedSession, sessionCookieOptions);
			} else if (clearCookie) {
				cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
				error(401, 'Session expired');
			}
			if (auth) {
				return tokenResponse(auth.accessToken);
			}
		}
		// Transient refresh failure — fall through to the current token if it
		// still has some life left; otherwise 401 so the client retries later
		// instead of handing Convex a token it would reject.
		if (accessTokenSecondsRemaining(locals.auth.accessToken) === 0) {
			error(401, 'Token refresh failed');
		}
	}

	return tokenResponse(locals.auth.accessToken);
};
