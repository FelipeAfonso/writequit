import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, url }) => {
	const client = createServerConvexClient(cookies);
	const searchQuery = url.searchParams.get('q') || '';

	if (!client) {
		return {
			preloaded: { tags: undefined, tasks: undefined },
			searchQuery,
			searchResults: null
		};
	}

	try {
		if (searchQuery) {
			// When searching, fetch tags and search results in parallel and
			// skip the paginated task list since it isn't rendered.
			const [tags, searchResults] = await Promise.all([
				client.query(api.tags.list),
				client.query(api.tasks.search, {
					query: searchQuery
				})
			]);

			return {
				preloaded: { tags, tasks: undefined },
				searchQuery,
				searchResults
			};
		}

		// Preload tags and the first page of tasks in parallel.
		// Tasks are preloaded with no status filter ("all" view) since the
		// user's active filter lives in localStorage and isn't available
		// server-side. Once the client-side paginated subscription connects,
		// it takes over with the correct filter.
		const [tags, tasksPage] = await Promise.all([
			client.query(api.tags.list),
			client.query(api.tasks.listPaginated, {
				paginationOpts: { numItems: 25, cursor: null, id: 0 }
			})
		]);

		return {
			preloaded: { tags, tasks: tasksPage.page },
			searchQuery,
			searchResults: null
		};
	} catch (err) {
		console.error('SSR preload failed:', err);
		return {
			preloaded: { tags: undefined, tasks: undefined },
			searchQuery,
			searchResults: null
		};
	}
};
