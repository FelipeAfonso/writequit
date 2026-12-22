import {
	applySession,
	getSessionCookie,
	resolveSession
} from '$lib/server/auth';
import type { Handle } from '@sveltejs/kit';

export const handle: Handle = async ({ event, resolve }) => {
	const { cookies, locals } = event;
	const sessionData = getSessionCookie(cookies);

	if (sessionData) {
		applySession(cookies, locals, await resolveSession(sessionData));
	} else {
		locals.auth = null;
		locals.hasSession = false;
		locals.sessionRefreshed = false;
	}

	return resolve(event);
};
