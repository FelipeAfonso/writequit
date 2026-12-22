import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const client = createServerConvexClient(locals);
	if (!client) return { preloaded: {} };

	try {
		const user = await client.query(api.users.currentUser);

		return {
			preloaded: { user }
		};
	} catch {
		return { preloaded: {} };
	}
};
