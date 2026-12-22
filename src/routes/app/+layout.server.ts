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

		// Normally created at login. Mutations fail without it, and the next
		// login may be a month away.
		if (user === null) await storeUser(locals.auth);

		return {
			hasAuth: true,
			layoutPreloaded: { settings, activeSession }
		};
	} catch (err) {
		console.error('SSR preload failed:', err);
		return { hasAuth: false, layoutPreloaded: {} };
	}
};
