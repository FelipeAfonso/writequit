/**
 * Svelte 5 auth adapter for server-side WorkOS sessions.
 *
 * The session lives in an httpOnly cookie owned by the SvelteKit server
 * (src/lib/server/auth.ts + hooks.server.ts). The browser never sees the
 * refresh token: it asks /api/auth/token for short-lived access tokens and
 * hands them to the Convex client.
 */
import { getContext, setContext } from 'svelte';
import { browser } from '$app/environment';
import { fetchAccessToken } from './token';
import type { ConvexClient } from 'convex/browser';

// ── Context key ────────────────────────────────────────────────────
const AUTH_CONTEXT_KEY = '$$_workosAuth';

/** Where the previous client-side SDK kept its refresh token. */
const LEGACY_REFRESH_TOKEN_KEY = 'workos:refresh-token';

// ── Types ──────────────────────────────────────────────────────────

export interface AuthState {
	readonly isLoading: boolean;
	readonly isAuthenticated: boolean;
}

export interface AuthActions {
	signIn(): void;
	signOut(): void;
	ensureInitialized(): void;
}

interface WorkOSAuthContext {
	readonly state: AuthState;
	readonly actions: AuthActions;
}

// ── Core: setupWorkOSAuth ──────────────────────────────────────────

/**
 * Initialize auth in a Svelte component tree. Call this once in your root
 * layout, after `setupConvex()`. Nothing is fetched until a page calls
 * `ensureInitialized()`, so public pages stay free of auth requests.
 */
export function setupWorkOSAuth(convexClient: ConvexClient) {
	let isLoading = $state(true);
	let isAuthenticated = $state(false);
	let isAttached = false;

	function markSignedOut() {
		isAuthenticated = false;
		isLoading = false;
		// Let the next visit to /app attach again without a page reload.
		isAttached = false;
	}

	/**
	 * Attach Convex auth synchronously, before any child page subscribes, so
	 * the WebSocket stays paused until the first token arrives and no query
	 * briefly returns unauthenticated results.
	 */
	function ensureInitialized() {
		if (!browser || isAttached) return;
		isAttached = true;
		isLoading = true;

		try {
			localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
		} catch {
			// Storage unavailable — nothing to clean up
		}

		convexClient.setAuth(
			async ({ forceRefreshToken }) => {
				// Resolves to null only when the session is over. Convex treats
				// null as a sign-out and does not ask again.
				const token = await fetchAccessToken(forceRefreshToken);
				if (token === null) {
					markSignedOut();
				} else {
					isAuthenticated = true;
					isLoading = false;
				}
				return token;
			},
			(isAuthd) => {
				// Convex rejected freshly issued tokens and gave up
				if (!isAuthd) markSignedOut();
			}
		);
	}

	// ── Sign in / sign out ───────────────────────────────────────
	// Full navigations: both routes redirect to WorkOS-hosted pages.

	function signIn() {
		window.location.href = '/auth/login';
	}

	function signOut() {
		window.location.href = '/auth/logout';
	}

	// ── Expose via context ───────────────────────────────────────

	const authContext: WorkOSAuthContext = {
		state: {
			get isLoading() {
				return isLoading;
			},
			get isAuthenticated() {
				return isAuthenticated;
			}
		},
		actions: { signIn, signOut, ensureInitialized }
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
