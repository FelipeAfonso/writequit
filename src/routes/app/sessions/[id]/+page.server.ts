import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, params }) => {
	const client = createServerConvexClient(cookies);
	if (!client) return { preloaded: {} };

	try {
		const session = await client.query(api.sessions.get, {
			id: params.id as never
		});

		return {
			preloaded: { session }
		};
	} catch {
		return { preloaded: {} };
	}
};
