import { error, redirect } from '@sveltejs/kit';
import { deleteSessionCookie, workos } from '$lib/server/auth';
import type { RequestHandler } from './$types';

/** POST only, so SvelteKit's origin check blocks sign-outs from other sites. */
export const POST: RequestHandler = ({ cookies, locals }) => {
	if (!locals.hasSession) redirect(303, '/');

	// The WorkOS session has to end too, or the next sign-in skips the login
	// form. If it can't be reached, say so instead of pretending.
	if (!locals.auth) error(503, 'Could not sign out. Try again in a moment.');

	deleteSessionCookie(cookies);
	// WorkOS then returns to the logout URL configured in its dashboard.
	redirect(
		303,
		workos.userManagement.getLogoutUrl({ sessionId: locals.auth.sessionId })
	);
};
