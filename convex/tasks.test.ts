/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { describe, expect, test } from 'vitest';
import { api } from './_generated/api.js';
import schema from './schema.js';
import type { Id } from './_generated/dataModel';

const modules = import.meta.glob('./**/!(*.test).*s');

const PAGE_SIZE = 25;
const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1);

type TaskStatus = 'inbox' | 'active' | 'done';

const STATUS_PRIORITY = { active: 0, inbox: 1, done: 2 };

/**
 * Seed an account whose history is longer than one page: `done` finished
 * tasks (oldest first), then `inbox` queued tasks, then one active task.
 */
async function setup({ done, inbox }: { done: number; inbox: number }) {
	const t = convexTest(schema, modules);

	const { userId, activeId } = await t.run(async (ctx) => {
		const userId = await ctx.db.insert('users', { externalId: 'user_1' });

		let clock = START;
		const insert = async (title: string, status: TaskStatus) => {
			clock += DAY;
			return await ctx.db.insert('tasks', {
				rawContent: title,
				title,
				status,
				statusPriority: STATUS_PRIORITY[status],
				tagIds: [],
				userId,
				createdAt: clock,
				updatedAt: clock,
				completedAt: status === 'done' ? clock + 1000 : undefined
			});
		};

		for (let i = 0; i < done; i++) await insert(`done ${i}`, 'done');
		for (let i = 0; i < inbox; i++) await insert(`inbox ${i}`, 'inbox');
		const activeId = await insert('current work', 'active');
		return { userId, activeId };
	});

	const asUser = t.withIdentity({ subject: 'user_1' });

	const page = (cursor: string | null = null, status?: TaskStatus) =>
		asUser.query(api.tasks.listPaginated, {
			status,
			paginationOpts: { numItems: PAGE_SIZE, cursor }
		});

	const allPages = async (status?: TaskStatus) => {
		const titles: string[] = [];
		let cursor: string | null = null;
		for (;;) {
			const result: Awaited<ReturnType<typeof page>> = await page(
				cursor,
				status
			);
			titles.push(...result.page.map((task) => task.title));
			if (result.isDone) return titles;
			cursor = result.continueCursor;
		}
	};

	const setStatus = (id: Id<'tasks'>, status: TaskStatus) =>
		asUser.mutation(api.tasks.updateStatus, { id, status });

	return { t, userId, activeId, page, allPages, setStatus };
}

describe('listPaginated', () => {
	test('a just-completed task leads the done group on the first page', async () => {
		const { activeId, page, setStatus } = await setup({ done: 68, inbox: 9 });

		await setStatus(activeId, 'done');

		const { page: tasks } = await page();
		const firstDone = tasks.find((task) => task.status === 'done');
		expect(firstDone?._id).toBe(activeId);
	});

	test('an old task completed today leads the done filter', async () => {
		const { t, userId, page, setStatus } = await setup({ done: 0, inbox: 1 });
		const oldId = (await page(null, 'inbox')).page[0]._id;
		await t.run(async (ctx) => {
			for (let i = 0; i < 40; i++) {
				await ctx.db.insert('tasks', {
					rawContent: `later ${i}`,
					title: `later ${i}`,
					status: 'done',
					statusPriority: STATUS_PRIORITY.done,
					tagIds: [],
					userId,
					createdAt: START + (i + 10) * DAY,
					updatedAt: START + (i + 10) * DAY,
					completedAt: START + (i + 10) * DAY
				});
			}
		});

		await setStatus(oldId, 'done');

		expect((await page(null, 'done')).page[0]._id).toBe(oldId);
	});

	test('every open task is on the first page, even past the page size', async () => {
		const { page } = await setup({ done: 30, inbox: 40 });

		const { page: tasks } = await page();

		expect(tasks[0].title).toBe('current work');
		expect(tasks.filter((task) => task.status === 'inbox')).toHaveLength(40);
	});

	test('pages cover each task exactly once, newest completion first', async () => {
		const { allPages } = await setup({ done: 68, inbox: 9 });

		const titles = await allPages();

		expect(titles).toHaveLength(78);
		expect(new Set(titles).size).toBe(78);
		expect(titles.slice(10)).toEqual(
			Array.from({ length: 68 }, (_, i) => `done ${67 - i}`)
		);
	});

	test('status filters return only that status', async () => {
		const { allPages } = await setup({ done: 30, inbox: 40 });

		expect(await allPages('active')).toEqual(['current work']);
		expect(await allPages('inbox')).toHaveLength(40);
		expect(await allPages('done')).toHaveLength(30);
	});

	test('a reopened task moves from done to the open group', async () => {
		const { activeId, page, setStatus } = await setup({ done: 68, inbox: 9 });

		await setStatus(activeId, 'done');
		await setStatus(activeId, 'inbox');

		const { page: tasks } = await page();
		const matches = tasks.filter((task) => task._id === activeId);
		expect(matches).toHaveLength(1);
		expect(matches[0].completedAt).toBeUndefined();
	});
});
