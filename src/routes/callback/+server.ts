import { redirect } from '@sveltejs/kit';
import { ConvexHttpClient } from 'convex/browser';
import { PUBLIC_CONVEX_URL, PUBLIC_WORKOS_CLIENT_ID } from '$env/static/public';
import { WORKOS_COOKIE_PASSWORD } from '$env/static/private';
import {
	workos,
	SESSION_COOKIE_NAME,
	sessionCookieOptions
} from '$lib/server/auth';
import { api } from '$convex/_generated/api';
import type { AuthenticationResponse } from '@workos-inc/node';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const code = url.searchParams.get('code');
	if (!code) {
		redirect(302, '/?auth_error=1');
	}

	let auth: AuthenticationResponse;
	try {
		auth = await workos.userManagement.authenticateWithCode({
			code,
			clientId: PUBLIC_WORKOS_CLIENT_ID,
			session: { sealSession: true, cookiePassword: WORKOS_COOKIE_PASSWORD }
		});
	} catch (err) {
		console.error('WorkOS code exchange failed:', err);
		redirect(302, '/?auth_error=1');
	}

	if (!auth.sealedSession) {
		redirect(302, '/?auth_error=1');
	}
	cookies.set(SESSION_COOKIE_NAME, auth.sealedSession, sessionCookieOptions);

	// Upsert the user document in Convex. The access token JWT carries no
	// profile claims, so pass them from the WorkOS user object. Non-fatal:
	// the app works without it and the doc syncs on the next login.
	try {
		const { user } = auth;
		const name =
			[user.firstName, user.lastName].filter(Boolean).join(' ') || undefined;
		const client = new ConvexHttpClient(PUBLIC_CONVEX_URL);
		client.setAuth(auth.accessToken);
		await client.mutation(api.users.store, {
			name,
			email: user.email,
			image: user.profilePictureUrl ?? undefined
		});
	} catch (err) {
		console.error('Failed to store user in Convex:', err);
	}

	redirect(302, '/app');
};
