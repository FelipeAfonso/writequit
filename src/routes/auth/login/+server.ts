import { redirect } from '@sveltejs/kit';
import { PUBLIC_WORKOS_CLIENT_ID } from '$env/static/public';
import { createOauthState, workos } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url, cookies, locals }) => {
	if (locals.hasSession) redirect(302, '/app');

	const authorizationUrl = workos.userManagement.getAuthorizationUrl({
		provider: 'authkit',
		clientId: PUBLIC_WORKOS_CLIENT_ID,
		redirectUri: `${url.origin}/callback`,
		state: createOauthState(cookies)
	});
	redirect(302, authorizationUrl);
};
