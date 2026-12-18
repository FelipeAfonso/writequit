import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ cookies }) => {
	const client = createServerConvexClient(cookies);
	if (!client) {
		return { hasAuth: false, layoutPreloaded: {} };
	}

	try {
		const [settings, activeSession] = await Promise.all([
			client.query(api.users.getSettings),
			client.query(api.sessions.active)
		]);

		return {
			hasAuth: true,
			layoutPreloaded: { settings, activeSession }
		};
	} catch (err) {
		// Token expired or invalid — fall back to client-side loading
		console.error('SSR preload failed:', err);
		return { hasAuth: false, layoutPreloaded: {} };
	}
};
