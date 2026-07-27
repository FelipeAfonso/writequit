/**
 * Server-side Convex utilities for SSR data preloading.
 *
 * Uses ConvexHttpClient to make one-shot queries from SvelteKit
 * server load functions, authenticated via the session in locals
 * (resolved — and refreshed if needed — by hooks.server.ts).
 */
import { ConvexHttpClient } from 'convex/browser';
import { PUBLIC_CONVEX_URL } from '$env/static/public';

/**
 * Create an authenticated ConvexHttpClient for server-side queries.
 * Returns null if no auth session is available (user not logged in).
 */
export function createServerConvexClient(
	locals: App.Locals
): ConvexHttpClient | null {
	const token = locals.auth?.accessToken;
	if (!token) return null;

	const client = new ConvexHttpClient(PUBLIC_CONVEX_URL);
	client.setAuth(token);
	return client;
}
