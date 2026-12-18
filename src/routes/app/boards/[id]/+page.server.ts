import { createServerConvexClient } from '$lib/server/convex';
import { api } from '$convex/_generated/api';
import type { PageServerLoad } from './$types';
import type { Id } from '$convex/_generated/dataModel';

export const load: PageServerLoad = async ({ cookies, params }) => {
	const client = createServerConvexClient(cookies);
	if (!client) return { preloaded: {}, boardId: params.id };

	try {
		const boardId = params.id as Id<'boards'>;

		// Run all 5 queries in a single parallel batch
		const [
			boardResult,
			tagsResult,
			tasksResult,
			commentsResult,
			messagesResult
		] = await Promise.allSettled([
			client.query(api.boards.get, { id: boardId }),
			client.query(api.tags.list),
			client.query(api.boards.getTasks, { id: boardId }),
			client.query(api.boards.getComments, { boardId }),
			client.query(api.boards.getMessages, { boardId })
		]);

		// Core queries: board and tags are required for the page
		if (boardResult.status === 'rejected' || tagsResult.status === 'rejected') {
			const err =
				boardResult.status === 'rejected'
					? boardResult.reason
					: tagsResult.status === 'rejected'
						? tagsResult.reason
						: undefined;
			console.error('Board preload failed:', err);
			return { preloaded: {}, boardId: params.id };
		}

		return {
			preloaded: {
				board: boardResult.value,
				tags: tagsResult.value,
				tasks: tasksResult.status === 'fulfilled' ? tasksResult.value : [],
				comments:
					commentsResult.status === 'fulfilled' ? commentsResult.value : [],
				messages:
					messagesResult.status === 'fulfilled' ? messagesResult.value : []
			},
			boardId: params.id
		};
	} catch (err) {
		console.error('Board preload failed:', err);
		return { preloaded: {}, boardId: params.id };
	}
};
