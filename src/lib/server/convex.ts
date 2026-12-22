/**
 * Server-side Convex utilities for SSR data preloading.
 *
 * Uses ConvexHttpClient to make one-shot queries from SvelteKit
 * server load functions, authenticated via the session in locals
 * (resolved, and refreshed if needed, by hooks.server.ts).
 */
import { PUBLIC_CONVEX_URL } from '$env/static/public';
import { ConvexHttpClient } from 'convex/browser';
import { api } from '$convex/_generated/api';
import type { AuthSession } from '$lib/server/auth';

function createClient(accessToken: string): ConvexHttpClient {
	const client = new ConvexHttpClient(PUBLIC_CONVEX_URL);
	client.setAuth(accessToken);
	return client;
}

/**
 * Create an authenticated ConvexHttpClient for server-side queries.
 * Returns null if no usable session is available.
 */
export function createServerConvexClient(
	locals: App.Locals
): ConvexHttpClient | null {
	return locals.auth ? createClient(locals.auth.accessToken) : null;
}

/**
 * Upsert the user document in Convex. The access token has no profile
 * claims (name, email, picture), so they come from the WorkOS user object.
 */
export async function storeUser(
	{ user, accessToken }: Pick<AuthSession, 'user' | 'accessToken'>,
	{ keepName = false } = {}
): Promise<void> {
	const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
	await createClient(accessToken).mutation(api.users.store, {
		name: keepName ? undefined : name || undefined,
		email: user.email,
		image: user.profilePictureUrl ?? undefined
	});
}
