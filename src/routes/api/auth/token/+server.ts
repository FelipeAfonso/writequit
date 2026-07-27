import { error, text } from '@sveltejs/kit';
import {
	SESSION_COOKIE_NAME,
	sessionCookieOptions,
	refreshSession,
	accessTokenSecondsRemaining
} from '$lib/server/auth';
import type { RequestHandler } from './$types';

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
				return text(auth.accessToken);
			}
			// Transient refresh failure — fall through to the current token,
			// which may still be briefly valid; Convex will retry otherwise.
		}
	}

	return text(locals.auth.accessToken);
};
