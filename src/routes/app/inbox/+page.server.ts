import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const client = createServerConvexClient(locals);
	if (!client) return { preloaded: {} };

	try {
		const notifications = await client.query(api.notifications.list);

		return {
			preloaded: { notifications }
		};
	} catch (err) {
		console.error('Notifications preload failed:', err);
		return { preloaded: {} };
	}
};
