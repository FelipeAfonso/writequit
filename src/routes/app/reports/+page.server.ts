import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const client = createServerConvexClient(locals);
	if (!client) return { preloaded: {} };

	try {
		const [user, invoices, nextInvoiceNumber] = await Promise.all([
			client.query(api.users.currentUser),
			client.query(api.invoices.list),
			client.query(api.invoices.getNextNumber)
		]);

		return {
			preloaded: { user, invoices, nextInvoiceNumber }
		};
	} catch {
		return { preloaded: {} };
	}
};
