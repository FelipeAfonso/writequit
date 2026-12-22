const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 15_000;

let pendingRefresh: Promise<string | null> | null = null;

/**
 * Get a WorkOS access token from the server.
 *
 * Resolves to `null` only on a 401, which means the session is over. Any other
 * failure (offline after waking from sleep, a 5xx, WorkOS being down) says
 * nothing about the session, so it retries until it gets an answer.
 */
export function fetchAccessToken(force: boolean): Promise<string | null> {
	if (!force) return requestToken('/api/auth/token');

	pendingRefresh ??= requestToken('/api/auth/token?force=1').finally(() => {
		pendingRefresh = null;
	});
	return pendingRefresh;
}

async function requestToken(url: string): Promise<string | null> {
	for (let attempt = 0; ; attempt++) {
		try {
			const res = await fetch(url);
			if (res.ok) return await res.text();
			if (res.status === 401) return null;
		} catch {
			// Network error — retry below
		}
		const delay = Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS);
		await new Promise((resolve) => setTimeout(resolve, delay));
	}
}
