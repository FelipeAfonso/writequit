import { redirect } from '@sveltejs/kit';
import { WORKOS_COOKIE_PASSWORD } from '$env/static/private';
import { PUBLIC_WORKOS_CLIENT_ID } from '$env/static/public';
import { consumeOauthState, setSessionCookie, workos } from '$lib/server/auth';
import { storeUser } from '$lib/server/convex';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const code = url.searchParams.get('code');
	const isOurLogin = consumeOauthState(cookies, url.searchParams.get('state'));
	if (!code || !isOurLogin) redirect(302, '/');

	const response = await workos.userManagement
		.authenticateWithCode({
			code,
			clientId: PUBLIC_WORKOS_CLIENT_ID,
			session: { sealSession: true, cookiePassword: WORKOS_COOKIE_PASSWORD }
		})
		.catch((err) => {
			console.error('WorkOS code exchange failed:', err);
			return null;
		});
	if (!response?.sealedSession) redirect(302, '/');

	setSessionCookie(cookies, response.sealedSession);
	await storeUser(response).catch((err) => {
		// The /app layout retries this when the user document is missing.
		console.error('Failed to store user in Convex:', err);
	});

	redirect(302, '/app');
};
