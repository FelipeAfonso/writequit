<script lang="ts">
	import { PUBLIC_CONVEX_URL } from '$env/static/public';
	import { setupConvex, useConvexClient } from 'convex-svelte';
	import { setupWorkOSAuth } from '$lib/auth';
	import favicon from '$lib/assets/favicon.svg';
	import './layout.css';

	let { children } = $props();

	setupConvex(PUBLIC_CONVEX_URL);
	setupWorkOSAuth(useConvexClient());
</script>

<svelte:head><link rel="icon" href={favicon} /></svelte:head>

{@render children()}
