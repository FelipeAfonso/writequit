import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
	const client = createServerConvexClient(cookies);
	if (!client) return { preloaded: {} };

	try {
		// Core queries: sessions and tags are required for the page.
		// Bound preloaded sessions to the last 8 days (covers 'week' across all
		// timezones) instead of fetching all-time history on SSR.
		const [sessions, tags] = await Promise.all([
			client.query(api.sessions.list, {
				startAfter: Date.now() - 8 * 86_400_000
			}),
			client.query(api.tags.list)
		]);

		return {
			preloaded: { sessions, tags }
		};
	} catch (err) {
		console.error('Sessions preload failed:', err);
		return { preloaded: {} };
	}
};
