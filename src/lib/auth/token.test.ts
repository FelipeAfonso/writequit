import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fetchAccessToken } from './token';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('fetch', fetchMock.mockReset());
});
afterEach(() => vi.useRealTimers());

test('keeps asking through network errors and 5xx, then returns the token', async () => {
	fetchMock
		.mockRejectedValueOnce(new TypeError('Failed to fetch'))
		.mockResolvedValueOnce(new Response('', { status: 503 }))
		.mockResolvedValueOnce(new Response('token'));

	const token = fetchAccessToken(true);
	await vi.runAllTimersAsync();

	expect(await token).toBe('token');
	expect(fetchMock).toHaveBeenCalledTimes(3);
});

test('reports a sign-out only on 401', async () => {
	fetchMock.mockResolvedValueOnce(new Response('', { status: 401 }));

	expect(await fetchAccessToken(false)).toBeNull();
	expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('concurrent forced refreshes share one request', async () => {
	fetchMock.mockImplementation(async () => new Response('token'));

	await Promise.all([fetchAccessToken(true), fetchAccessToken(true)]);
	expect(fetchMock).toHaveBeenCalledTimes(1);

	await fetchAccessToken(true);
	expect(fetchMock).toHaveBeenCalledTimes(2);
});
