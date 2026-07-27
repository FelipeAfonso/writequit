import { redirect } from '@sveltejs/kit';
import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (!locals.auth) {
		redirect(302, '/');
	}

	const client = createServerConvexClient(locals);
	if (!client) {
		return { preloaded: {} };
	}

	try {
		const [settings, activeSession] = await Promise.all([
			client.query(api.users.getSettings),
			client.query(api.sessions.active)
		]);

		return {
			preloaded: { settings, activeSession }
		};
	} catch (err) {
		// Token expired or invalid — fall back to client-side loading
		console.error('SSR preload failed:', err);
		return { preloaded: {} };
	}
};
