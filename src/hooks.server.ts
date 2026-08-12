import type { Handle } from '@sveltejs/kit';
import {
	SESSION_COOKIE_NAME,
	sessionCookieOptions,
	resolveSession
} from '$lib/server/auth';

// Access-token mirror cookie from the old client-side auth implementation.
const LEGACY_JWT_COOKIE = '__:wq_convex_jwt';

export const handle: Handle = async ({ event, resolve }) => {
	if (event.cookies.get(LEGACY_JWT_COOKIE) !== undefined) {
		event.cookies.delete(LEGACY_JWT_COOKIE, { path: '/' });
	}

	const sessionData = event.cookies.get(SESSION_COOKIE_NAME);
	if (!sessionData) {
		event.locals.auth = null;
		return resolve(event);
	}

	const { auth, sealedSession, clearCookie } =
		await resolveSession(sessionData);
	if (sealedSession) {
		event.cookies.set(SESSION_COOKIE_NAME, sealedSession, sessionCookieOptions);
	} else if (clearCookie) {
		event.cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
	}
	event.locals.auth = auth;

	return resolve(event);
};
