import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
	const client = createServerConvexClient(cookies);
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
