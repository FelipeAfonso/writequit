import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
	const client = createServerConvexClient(cookies);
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
