import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const client = createServerConvexClient(locals);
	if (!client) return { preloaded: {} };

	try {
		const tags = await client.query(api.tags.list);

		return {
			preloaded: { tags }
		};
	} catch {
		return { preloaded: {} };
	}
};
