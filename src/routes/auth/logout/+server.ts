import { redirect } from '@sveltejs/kit';
import { WORKOS_COOKIE_PASSWORD } from '$env/static/private';
import { workos, SESSION_COOKIE_NAME } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ cookies, url }) => {
	const sessionData = cookies.get(SESSION_COOKIE_NAME);

	// Best effort: end the session on the WorkOS side too, so the hosted
	// auth UI asks for credentials again on the next sign-in.
	let logoutUrl = '/';
	if (sessionData) {
		try {
			const session = workos.userManagement.loadSealedSession({
				sessionData,
				cookiePassword: WORKOS_COOKIE_PASSWORD
			});
			logoutUrl = await session.getLogoutUrl({ returnTo: url.origin });
		} catch (err) {
			console.error('Failed to build WorkOS logout URL:', err);
		}
	}

	cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
	redirect(302, logoutUrl);
};
