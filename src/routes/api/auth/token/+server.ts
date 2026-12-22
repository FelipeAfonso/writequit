import { error, text } from '@sveltejs/kit';
import {
	applySession,
	getSessionCookie,
	refreshSession
} from '$lib/server/auth';
import type { RequestHandler } from './$types';

/**
 * Returns a WorkOS access token for the browser's Convex client.
 *
 * `?force=1` always returns a newly issued token, which Convex needs to
 * schedule its next refresh. A 401 means the session is over. A 503 means ask
 * again: the client must not treat it as a sign-out.
 */
export const GET: RequestHandler = async ({ locals, cookies, url }) => {
	const sessionData = getSessionCookie(cookies);
	const force = url.searchParams.get('force') === '1';

	if (force && sessionData && locals.auth && !locals.sessionRefreshed) {
		applySession(cookies, locals, await refreshSession(sessionData));
	}

	if (!locals.hasSession) error(401, 'Not authenticated');
	if (!locals.auth) error(503, 'Could not refresh the session');

	return text(locals.auth.accessToken, {
		headers: { 'cache-control': 'no-store' }
	});
};
