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
	/** Convex refused valid tokens. The session itself is fine. */
	readonly isRejected: boolean;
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
	let isRejected = $state(false);
	let isAttached = false;

	function detach(rejected: boolean) {
		isAuthenticated = false;
		isLoading = false;
		isRejected = rejected;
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
		isRejected = false;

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
					detach(false);
				} else {
					isAuthenticated = true;
					isLoading = false;
				}
				return token;
			},
			(isAuthd) => {
				// Also called after a null token, once we have detached. If we
				// are still attached, Convex refused freshly issued tokens.
				if (!isAuthd && isAttached) detach(true);
			}
		);
	}

	// ── Sign in / sign out ───────────────────────────────────────
	// Full navigations: both routes redirect to WorkOS-hosted pages.
	// Signing out is a POST so that a link on another site can't do it.

	function signIn() {
		window.location.href = '/auth/login';
	}

	function signOut() {
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '/auth/logout';
		document.body.append(form);
		form.submit();
	}

	// ── Expose via context ───────────────────────────────────────

	const authContext: WorkOSAuthContext = {
		state: {
			get isLoading() {
				return isLoading;
			},
			get isAuthenticated() {
				return isAuthenticated;
			},
			get isRejected() {
				return isRejected;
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
