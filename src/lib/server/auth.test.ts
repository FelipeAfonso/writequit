// @vitest-environment node
import { createSign, generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';

const PASSWORD = 'test-password-that-is-32-chars-long!';

vi.mock('$env/static/private', () => ({
	WORKOS_API_KEY: 'sk_test_fake',
	WORKOS_COOKIE_PASSWORD: 'test-password-that-is-32-chars-long!'
}));
vi.mock('$env/static/public', () => ({
	PUBLIC_WORKOS_CLIENT_ID: 'client_fake',
	PUBLIC_CONVEX_URL: 'https://fake.convex.cloud'
}));

// ── Fake WorkOS ────────────────────────────────────────────────────

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
	modulusLength: 2048
});
const JWKS = {
	keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }]
};

function accessToken(secondsLeft: number) {
	const now = Math.floor(Date.now() / 1000);
	const encode = (value: object) =>
		Buffer.from(JSON.stringify(value)).toString('base64url');
	const body = [
		encode({ alg: 'RS256', kid: 'k1' }),
		encode({
			sub: 'user_1',
			sid: 'session_1',
			iat: now - 300,
			exp: now + secondsLeft
		})
	].join('.');
	const signature = createSign('RSA-SHA256').update(body).sign(privateKey);
	return `${body}.${signature.toString('base64url')}`;
}

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

const authenticated = (secondsLeft = 300) =>
	json({
		user: { object: 'user', id: 'user_1', email: 'dev@example.com' },
		access_token: accessToken(secondsLeft),
		refresh_token: 'refresh_1'
	});

const networkError = () => {
	throw new TypeError('fetch failed');
};

let onRefresh: () => Response;
let onJwks: () => Response;
let refreshCalls: number;

vi.stubGlobal('fetch', async (input: string | URL | Request) => {
	const url = input instanceof Request ? input.url : String(input);
	if (url.includes('/sso/jwks/')) return onJwks();
	if (url.includes('/user_management/authenticate')) {
		refreshCalls++;
		return onRefresh();
	}
	throw new Error(`Unexpected request: ${url}`);
});

// ── Helpers ────────────────────────────────────────────────────────

/** Import the server code fresh, so no signing keys are cached. */
async function load() {
	vi.resetModules();
	const auth = await import('./auth');
	const { handle } = await import('../../hooks.server');
	const { GET } = await import('../../routes/api/auth/token/+server');
	return { ...auth, handle, GET };
}

/** A cookie as WorkOS login would have produced it. */
async function sealedCookie(secondsLeft: number, password = PASSWORD) {
	const { workos } = await load();
	const respond = onRefresh;
	onRefresh = () => authenticated(secondsLeft);
	const { sealedSession } =
		await workos.userManagement.authenticateWithRefreshToken({
			refreshToken: 'refresh_1',
			session: { sealSession: true, cookiePassword: password }
		});
	onRefresh = respond;
	refreshCalls = 0;
	return sealedSession!;
}

function createEvent(cookie?: string, path = '/app') {
	const jar = new Map<string, string>();
	if (cookie) jar.set('wq_session', cookie);
	const cookies = {
		get: (name: string) => jar.get(name),
		set: vi.fn((name: string, value: string) => void jar.set(name, value)),
		delete: vi.fn((name: string) => void jar.delete(name))
	};
	return {
		cookies: cookies as typeof cookies & Cookies,
		locals: {} as App.Locals,
		url: new URL(path, 'https://wq.test')
	};
}

type Event = ReturnType<typeof createEvent>;

async function visit(event: Event) {
	const app = await load();
	await app.handle({
		event: event as never,
		resolve: async () => new Response()
	});
	return app;
}

/** Status and body of the token endpoint for this cookie. */
async function requestToken(cookie: string | undefined, force = false) {
	const event = createEvent(
		cookie,
		`/api/auth/token${force ? '?force=1' : ''}`
	);
	const { GET } = await visit(event);
	try {
		const res = await GET(event as never);
		return { status: res.status, token: await res.text(), event };
	} catch (err) {
		return { status: (err as { status: number }).status, event };
	}
}

beforeEach(() => {
	refreshCalls = 0;
	onRefresh = () => authenticated();
	onJwks = () => json(JWKS);
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

// ── Tests ──────────────────────────────────────────────────────────

describe('session cookie', () => {
	test('a valid access token is used without calling WorkOS', async () => {
		const event = createEvent(await sealedCookie(300));
		await visit(event);

		expect(event.locals.auth?.sessionId).toBe('session_1');
		expect(refreshCalls).toBe(0);
	});

	test('an expired access token is refreshed and the cookie renewed', async () => {
		const cookie = await sealedCookie(-60 * 60 * 24 * 20);
		const event = createEvent(cookie);
		await visit(event);

		expect(event.locals.auth).not.toBeNull();
		expect(event.cookies.get('wq_session')).not.toBe(cookie);
		const [, , options] = event.cookies.set.mock.calls[0] as unknown[];
		expect((options as { maxAge: number }).maxAge).toBeGreaterThan(
			60 * 60 * 24 * 31
		);
	});

	test.each([
		['WorkOS is unreachable', networkError],
		['WorkOS returns a 500', () => json({ message: 'oops' }, 500)],
		['WorkOS returns a 503', () => json({ message: 'down' }, 503)],
		['WorkOS rate limits us', () => json({ message: 'slow down' }, 429)],
		['our API key is wrong', () => json({ message: 'Unauthorized' }, 401)]
	])('the session survives when %s', async (_, response) => {
		onRefresh = response;
		const cookie = await sealedCookie(-60);
		const event = createEvent(cookie);
		await visit(event);

		expect(event.cookies.delete).not.toHaveBeenCalled();
		expect(event.cookies.get('wq_session')).toBe(cookie);
		expect(event.locals).toMatchObject({ auth: null, hasSession: true });
	});

	test('the session survives when signing keys cannot be fetched', async () => {
		onJwks = networkError;
		const event = createEvent(await sealedCookie(300));
		await visit(event);

		expect(event.cookies.delete).not.toHaveBeenCalled();
		expect(event.locals.hasSession).toBe(true);
	});

	test('the session ends when WorkOS says so', async () => {
		onRefresh = () =>
			json({ error: 'invalid_grant', error_description: 'Session ended' }, 400);
		const event = createEvent(await sealedCookie(-60));
		await visit(event);

		expect(event.cookies.get('wq_session')).toBeUndefined();
		expect(event.locals).toMatchObject({ auth: null, hasSession: false });
	});

	test.each([
		['garbage', async () => 'not-a-session'],
		[
			'sealed with another password',
			() => sealedCookie(300, 'another-password-that-is-32-chars-long')
		]
	])('a cookie that is %s is dropped', async (_, cookie) => {
		const event = createEvent(await cookie());
		await visit(event);

		expect(event.cookies.get('wq_session')).toBeUndefined();
		expect(event.locals.hasSession).toBe(false);
	});
});

describe('token endpoint', () => {
	test('returns the current token, or a new one when forced', async () => {
		const cookie = await sealedCookie(200);

		expect((await requestToken(cookie)).status).toBe(200);
		expect(refreshCalls).toBe(0);
		expect((await requestToken(cookie, true)).status).toBe(200);
		expect(refreshCalls).toBe(1);
	});

	test('does not refresh twice when the request already did', async () => {
		const { status } = await requestToken(await sealedCookie(-60), true);

		expect(status).toBe(200);
		expect(refreshCalls).toBe(1);
	});

	test('answers 503, not 401, when a refresh fails for now', async () => {
		onRefresh = networkError;

		expect((await requestToken(await sealedCookie(-60))).status).toBe(503);
		const forced = await requestToken(await sealedCookie(200), true);
		expect(forced.status).toBe(503);
		expect(forced.event.cookies.delete).not.toHaveBeenCalled();
	});

	test('answers 401 without a session', async () => {
		expect((await requestToken(undefined)).status).toBe(401);
	});
});

describe('login and logout', () => {
	/** Where a route handler that always redirects sends the browser. */
	async function redirectOf(run: () => unknown) {
		try {
			await run();
		} catch (err) {
			return new URL((err as { location: string }).location, 'https://wq.test');
		}
		throw new Error('Expected a redirect');
	}

	test('login, callback, then logout', async () => {
		const event = createEvent();
		await visit(event);
		const login = await import('../../routes/auth/login/+server');
		const callback = await import('../../routes/callback/+server');
		const logout = await import('../../routes/auth/logout/+server');

		const authorize = await redirectOf(() => login.GET(event as never));
		expect(authorize.searchParams.get('redirect_uri')).toBe(
			'https://wq.test/callback'
		);

		const state = authorize.searchParams.get('state');
		event.url = new URL(`/callback?code=c&state=${state}`, event.url);
		const home = await redirectOf(() => callback.GET(event as never));
		expect(home.pathname).toBe('/app');

		const next = createEvent(event.cookies.get('wq_session'));
		await visit(next);
		expect(next.locals.auth?.sessionId).toBe('session_1');

		const end = await redirectOf(() => logout.POST(next as never));
		expect(end.searchParams.get('session_id')).toBe('session_1');
		expect(next.cookies.get('wq_session')).toBeUndefined();
	});

	test('logout fails visibly when it cannot end the WorkOS session', async () => {
		onRefresh = networkError;
		const event = createEvent(await sealedCookie(-60), '/auth/logout');
		await visit(event);
		const { POST } = await import('../../routes/auth/logout/+server');

		expect(() => POST(event as never)).toThrow(
			expect.objectContaining({ status: 503 })
		);
		expect(event.cookies.get('wq_session')).toBeDefined();
	});

	test('a callback this browser did not start is refused', async () => {
		const event = createEvent(undefined, '/callback?code=c&state=forged');
		await visit(event);
		const { GET } = await import('../../routes/callback/+server');

		expect((await redirectOf(() => GET(event as never))).pathname).toBe('/');
		expect(event.cookies.get('wq_session')).toBeUndefined();
	});

	test('two login tabs both work, and each state works once', async () => {
		const { createOauthState, consumeOauthState } = await load();
		const { cookies } = createEvent();
		const first = createOauthState(cookies);
		const second = createOauthState(cookies);

		expect(consumeOauthState(cookies, first)).toBe(true);
		expect(consumeOauthState(cookies, second)).toBe(true);
		expect(consumeOauthState(cookies, second)).toBe(false);
		expect(consumeOauthState(cookies, 'forged')).toBe(false);
		expect(consumeOauthState(cookies, null)).toBe(false);
	});
});
