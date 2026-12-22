import { redirect } from '@sveltejs/kit';
import { deleteSessionCookie, workos } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ cookies, locals }) => {
	deleteSessionCookie(cookies);

	// End the WorkOS session too, or the next sign-in skips the login form.
	// WorkOS then returns to the logout URL configured in its dashboard.
	redirect(
		302,
		locals.auth
			? workos.userManagement.getLogoutUrl({ sessionId: locals.auth.sessionId })
			: '/'
	);
};
