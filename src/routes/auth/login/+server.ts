import { redirect } from '@sveltejs/kit';
import { PUBLIC_WORKOS_CLIENT_ID } from '$env/static/public';
import { workos } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const authorizationUrl = workos.userManagement.getAuthorizationUrl({
		provider: 'authkit',
		clientId: PUBLIC_WORKOS_CLIENT_ID,
		redirectUri: `${url.origin}/callback`
	});
	redirect(302, authorizationUrl);
};
