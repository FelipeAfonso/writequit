// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { AuthSession } from '$lib/server/auth';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/** The usable session, if there is one right now. */
			auth: AuthSession | null;
			/**
			 * The visitor is logged in. This stays true with `auth` null when
			 * WorkOS can't be reached to refresh the access token: the session
			 * is fine, so don't treat that visitor as logged out.
			 */
			hasSession: boolean;
			/** The access token was issued during this request. */
			sessionRefreshed: boolean;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
