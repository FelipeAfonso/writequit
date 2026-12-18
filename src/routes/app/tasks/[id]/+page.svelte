<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { getContext } from 'svelte';
	import { useQuery, useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import { useAuthState } from '$lib/auth';
	import {
		USER_SETTINGS_CTX,
		type LiveQueryState,
		type UserSettings
	} from '$lib/utils/appContext';
	import { isEditableTarget } from '$lib/utils/keys';
	import { commandPalette } from '$lib/stores/commandPalette.svelte';
	import {
		formatDate,
		formatDateTime,
		TIMEZONE_CTX,
		type TimezoneGetter
	} from '$lib/utils/datetime';
	import TaskEditor from '$lib/components/tasks/TaskEditor.svelte';
	import TaskStatusBadge from '$lib/components/tasks/TaskStatusBadge.svelte';
	import TagBadge from '$lib/components/tags/TagBadge.svelte';
	import Markdown from '$lib/components/ui/Markdown.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';

	let { data } = $props();

	const getTz = getContext<TimezoneGetter>(TIMEZONE_CTX);
	let timezone = $derived(getTz());
	const client = useConvexClient();
	const auth = useAuthState();

	let taskId = $derived(page.params.id);

	// Server-side user settings for vi mode (shared live layout subscription)
	const userSettings =
		getContext<LiveQueryState<UserSettings>>(USER_SETTINGS_CTX);
	let viMode = $derived(userSettings.data?.viMode ?? false);

	const task = useQuery(
		api.tasks.get,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Convex ID from route param
		() => ({ id: taskId as any }),
		() => ({ initialData: data.preloaded?.task })
	);

	const allTags = useQuery(api.tags.list, {}, () => ({
		initialData: data.preloaded?.tags
	}));

	// Board comments for this task (across all boards)
	const boardComments = useQuery(
		api.boards.getCommentsByTask,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		() => ({ taskId: taskId as any }),
		() => ({ initialData: data.preloaded?.boardComments })
	);

	// Mark board comments as seen when they load
	$effect(() => {
		if (
			auth.isAuthenticated &&
			boardComments.data &&
			boardComments.data.length > 0
		) {
			client
				.mutation(api.boards.markTaskCommentsSeen, {
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
					taskId: taskId as any
				})
				.catch((error) => {
					console.error('Failed to mark comments seen:', error);
				});
		}
	});

	// Check for ?edit=1 URL param to start in edit mode (e.g. from cc on task list)
	let isEditing = $state(page.url.searchParams.get('edit') === '1');
	let editor: TaskEditor | undefined = $state();
	let showDeleteConfirm = $state(false);

	// Register page-specific command actions
	$effect(() => {
		commandPalette.registerActions({
			getCurrentTaskId: () => taskId
		});

		return () => {
			commandPalette.unregisterActions(['getCurrentTaskId']);
		};
	});

	// Register editor commands when editing
	$effect(() => {
		if (isEditing && editor) {
			commandPalette.registerActions({
				editorSubmit: () => editor?.submit() ?? false,
				editorBlur: () => editor?.blur(),
				navigateBack: () => goto('/app')
			});
			return () => {
				commandPalette.unregisterActions([
					'editorSubmit',
					'editorBlur',
					'navigateBack'
				]);
			};
		}
	});

	async function handleUpdate(rawContent: string) {
		try {
			await client.mutation(api.tasks.update, {
				id: taskId as any, // eslint-disable-line @typescript-eslint/no-explicit-any -- Convex ID from route param
				rawContent
			});
			isEditing = false;
		} catch (error) {
			console.error('Failed to update task:', error);
		}
	}

	async function handleStatusCycle() {
		if (!task.data) return;
		const nextStatus: Record<string, 'inbox' | 'active' | 'done'> = {
			inbox: 'active',
			active: 'done',
			done: 'inbox'
		};

		try {
			await client.mutation(api.tasks.updateStatus, {
				id: taskId as any, // eslint-disable-line @typescript-eslint/no-explicit-any -- Convex ID from route param
				status: nextStatus[task.data.status]
			});
		} catch (error) {
			console.error('Failed to update status:', error);
		}
	}

	function handleDelete() {
		showDeleteConfirm = true;
	}

	async function confirmDelete() {
		showDeleteConfirm = false;
		try {
			await client.mutation(api.tasks.remove, { id: taskId as any }); // eslint-disable-line @typescript-eslint/no-explicit-any -- Convex ID from route param
			goto('/app');
		} catch (error) {
			console.error('Failed to delete task:', error);
		}
	}

	// Two-key sequence state for dd / cc
	let pendingKey = $state('');
	let pendingTimer: ReturnType<typeof setTimeout> | undefined;

	function handleKeydown(e: KeyboardEvent) {
		if (isEditableTarget(e)) return;
		if (commandPalette.isOpen) return;
		if (showDeleteConfirm) return;

		// Second key of a two-key sequence
		if (pendingKey) {
			const combo = pendingKey + e.key;
			pendingKey = '';
			clearTimeout(pendingTimer);

			if (combo === 'dd') {
				e.preventDefault();
				handleDelete();
				return;
			}
			if (combo === 'cc') {
				e.preventDefault();
				if (isEditing) {
					editor?.focus();
				} else {
					isEditing = true;
				}
				return;
			}
			// Unknown combo — fall through
		}

		// Start a two-key sequence
		if (e.key === 'd' || e.key === 'c') {
			pendingKey = e.key;
			pendingTimer = setTimeout(() => {
				pendingKey = '';
			}, 500);
			return;
		}

		if (e.key === 'Backspace') {
			e.preventDefault();
			goto('/app');
		}

		if (e.key === 'i' && isEditing && editor) {
			e.preventDefault();
			editor.focus();
		}
	}
</script>

<svelte:head>
	<title>{task.data?.title ?? 'task'} | :wq</title>
</svelte:head>

<svelte:window onkeydown={handleKeydown} />

<div class="mx-auto flex max-w-3xl flex-col gap-6 p-6">
	<!-- Back link -->
	<a
		href="/app"
		class="inline-flex cursor-pointer items-center gap-1 font-mono text-xs text-fg-muted transition-colors hover:text-fg-dark"
	>
		&lt;- back
		<span class="opacity-50">(Backspace)</span>
	</a>

	{#if task.isLoading}
		<div class="py-8 text-center font-mono text-sm text-fg-muted">
			loading...
		</div>
	{:else if task.data === null}
		<div class="py-8 text-center font-mono text-sm text-red">
			task not found
		</div>
	{:else if task.data}
		<!-- Header -->
		<div class="flex flex-col gap-3">
			<div class="flex items-start justify-between gap-4">
				<h1 class="font-mono text-lg font-bold text-fg">
					{task.data.title}
				</h1>
				<div class="flex shrink-0 items-center gap-2">
					<button
						type="button"
						class="cursor-pointer border border-border px-2 py-1 font-mono text-xs text-fg-muted transition-colors hover:border-border-highlight hover:text-fg-dark"
						onclick={() => {
							isEditing = !isEditing;
						}}
					>
						{isEditing ? ':q' : ':e'}
					</button>
					<button
						type="button"
						class="cursor-pointer border border-border px-2 py-1 font-mono text-xs text-red transition-colors hover:border-red hover:bg-red hover:text-bg-dark"
						onclick={handleDelete}
					>
						:d
					</button>
				</div>
			</div>

			<!-- Status + metadata bar -->
			<div
				class="flex flex-wrap items-center gap-3 border-b border-border pb-3"
			>
				<button
					type="button"
					class="cursor-pointer transition-opacity hover:opacity-80"
					onclick={handleStatusCycle}
					title="Cycle status"
				>
					<TaskStatusBadge status={task.data.status} />
				</button>

				{#if task.data.dueDate}
					<span class="font-mono text-xs text-warning">
						due:{formatDate(task.data.dueDate, timezone)}
					</span>
				{/if}

				{#if task.data.tags && task.data.tags.length > 0}
					{#each task.data.tags as tag (tag._id)}
						<TagBadge name={tag.name} color={tag.color} type={tag.type} />
					{/each}
				{/if}

				<span class="ml-auto font-mono text-xs text-fg-muted">
					created {formatDateTime(task.data.createdAt, timezone)}
				</span>
			</div>
		</div>

		<!-- Editor or content display -->
		{#if isEditing}
			<TaskEditor
				bind:this={editor}
				initialContent={task.data.rawContent}
				onsubmit={handleUpdate}
				placeholder="Edit your task..."
				autofocus={true}
				{viMode}
				tags={allTags.data ?? []}
			/>
		{:else}
			<Markdown content={task.data.rawContent} />
		{/if}

		<!-- Board comments -->
		{#if boardComments.data && boardComments.data.length > 0}
			<div class="flex flex-col gap-3 border-t border-border pt-4">
				<h2 class="font-mono text-xs font-bold text-fg-muted">
					board comments ({boardComments.data.length})
				</h2>
				<div class="flex flex-col gap-2">
					{#each boardComments.data as comment (comment._id)}
						<div
							class="flex flex-col gap-0.5 border-l-2 border-border pl-3 font-mono"
						>
							<div class="flex items-baseline gap-2">
								<span class="text-xs font-bold text-primary">
									{comment.authorName}
								</span>
								<span class="text-[10px] text-fg-muted">
									{comment.boardName}
								</span>
								<span class="text-[10px] text-fg-muted">
									{formatDateTime(comment.createdAt, timezone)}
								</span>
							</div>
							<p class="text-xs text-fg-dark">{comment.content}</p>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	{/if}
</div>

<ConfirmDialog
	open={showDeleteConfirm}
	message="delete this task?"
	onconfirm={confirmDelete}
	oncancel={() => (showDeleteConfirm = false)}
/>
