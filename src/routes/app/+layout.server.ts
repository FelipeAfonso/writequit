import { redirect } from '@sveltejs/kit';
import { createServerConvexClient, storeUser } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (!locals.hasSession) redirect(302, '/');

	// Logged in, but WorkOS can't be reached: let the client keep trying.
	const client = createServerConvexClient(locals);
	if (!client || !locals.auth) return { hasAuth: false, layoutPreloaded: {} };

	try {
		const [user, settings, activeSession] = await Promise.all([
			client.query(api.users.currentUser),
			client.query(api.users.getSettings),
			client.query(api.sessions.active)
		]);

		// The next login may be a month away, so repair a missing user document
		// (mutations fail without it) and pick up profile changes here. The name
		// is left alone: it can be edited in the app.
		const { email, profilePictureUrl } = locals.auth.user;
		if (
			user === null ||
			user.email !== email ||
			(profilePictureUrl && user.image !== profilePictureUrl)
		) {
			await storeUser(locals.auth, { keepName: user !== null }).catch((err) =>
				console.error('Failed to sync user to Convex:', err)
			);
		}

		return {
			hasAuth: true,
			layoutPreloaded: { settings, activeSession }
		};
	} catch (err) {
		console.error('SSR preload failed:', err);
		return { hasAuth: false, layoutPreloaded: {} };
	}
};
