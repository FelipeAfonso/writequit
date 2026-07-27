/**
 * Svelte 5 auth adapter for server-side WorkOS sessions.
 *
 * The session lives in an httpOnly cookie managed by the SvelteKit server
 * (src/lib/server/auth.ts + hooks.server.ts). This module exposes reactive
 * auth state seeded from server load data and wires the Convex client's
 * token fetching to the /api/auth/token endpoint.
 */
import { getContext, setContext } from 'svelte';
import { browser } from '$app/environment';
import type { ConvexClient } from 'convex/browser';

// ── Context key ────────────────────────────────────────────────────
const AUTH_CONTEXT_KEY = '$$_workosAuth';

// ── Types ──────────────────────────────────────────────────────────

export interface AuthState {
	readonly isLoading: boolean;
	readonly isAuthenticated: boolean;
}

export interface AuthActions {
	signIn(): Promise<void>;
	signOut(): Promise<void>;
}

interface WorkOSAuthContext {
	readonly state: AuthState;
	readonly actions: AuthActions;
}

// ── Core: setupWorkOSAuth ──────────────────────────────────────────

/**
 * Initialize auth in a Svelte component tree. Call this once in your
 * root layout, after `setupConvex()`, passing whether the server
 * resolved a session for this request.
 */
export function setupWorkOSAuth(
	convexClient: ConvexClient,
	isLoggedIn: boolean
) {
	// The server already resolved the session during SSR, so there is no
	// client-side loading phase.
	let isAuthenticated = $state(isLoggedIn);

	// Register unconditionally: an SSR render can report logged-out on a
	// transient refresh failure while the session cookie is still alive,
	// and a later token fetch recovers it.
	if (browser) {
		convexClient.setAuth(
			async ({ forceRefreshToken }) => {
				try {
					const res = await fetch(
						`/api/auth/token${forceRefreshToken ? '?force=1' : ''}`
					);
					if (!res.ok) {
						if (res.status === 401) {
							isAuthenticated = false;
						}
						return null;
					}
					isAuthenticated = true;
					return await res.text();
				} catch {
					// Network error — let Convex retry.
					return null;
				}
			},
			(isAuthd) => {
				if (!isAuthd && isAuthenticated) {
					// Server rejected our token
					isAuthenticated = false;
				}
			}
		);
	}

	// ── Sign in / sign out ───────────────────────────────────────
	// Full navigations: both routes redirect to WorkOS-hosted pages.

	async function signIn(): Promise<void> {
		window.location.href = '/auth/login';
	}

	async function signOut(): Promise<void> {
		window.location.href = '/auth/logout';
	}

	// ── Expose via context ───────────────────────────────────────

	const authContext: WorkOSAuthContext = {
		get state(): AuthState {
			return {
				isLoading: false,
				get isAuthenticated() {
					return isAuthenticated;
				}
			};
		},
		actions: {
			signIn,
			signOut
		}
	};

	setContext(AUTH_CONTEXT_KEY, authContext);

	return authContext;
}

// ── Consumer hooks ─────────────────────────────────────────────────

/** Get the reactive auth state (isLoading, isAuthenticated). */
export function useAuthState(): AuthState {
	const ctx = getContext<WorkOSAuthContext>(AUTH_CONTEXT_KEY);
	if (!ctx) {
		throw new Error(
			'No WorkOS Auth context found. Did you call setupWorkOSAuth() in a parent component?'
		);
	}
	return ctx.state;
}

/** Get the signIn and signOut actions. */
export function useAuthActions(): AuthActions {
	const ctx = getContext<WorkOSAuthContext>(AUTH_CONTEXT_KEY);
	if (!ctx) {
		throw new Error(
			'No WorkOS Auth context found. Did you call setupWorkOSAuth() in a parent component?'
		);
	}
	return ctx.actions;
}
