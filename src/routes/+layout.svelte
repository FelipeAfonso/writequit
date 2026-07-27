<script lang="ts">
	import './layout.css';
	import favicon from '$lib/assets/favicon.svg';
	import { PUBLIC_CONVEX_URL } from '$env/static/public';
	import { setupConvex, useConvexClient } from 'convex-svelte';
	import { setupWorkOSAuth } from '$lib/auth';

	let { data, children } = $props();

	setupConvex(PUBLIC_CONVEX_URL);
	const client = useConvexClient();
	// One-time seed from SSR — auth state changes are tracked internally.
	// svelte-ignore state_referenced_locally
	setupWorkOSAuth(client, data.user !== null);
</script>

<svelte:head><link rel="icon" href={favicon} /></svelte:head>

{@render children()}
