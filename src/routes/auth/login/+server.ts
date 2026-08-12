import { redirect } from '@sveltejs/kit';
import { PUBLIC_WORKOS_CLIENT_ID } from '$env/static/public';
import {
	workos,
	OAUTH_STATE_COOKIE_NAME,
	oauthStateCookieOptions
} from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url, cookies }) => {
	const state = crypto.randomUUID();
	cookies.set(OAUTH_STATE_COOKIE_NAME, state, oauthStateCookieOptions);

	const authorizationUrl = workos.userManagement.getAuthorizationUrl({
		provider: 'authkit',
		clientId: PUBLIC_WORKOS_CLIENT_ID,
		redirectUri: `${url.origin}/callback`,
		state
	});
	redirect(302, authorizationUrl);
};
