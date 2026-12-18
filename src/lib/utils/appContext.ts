import type { FunctionReturnType } from 'convex/server';
import type { api } from '$convex/_generated/api';

export type UserSettings = FunctionReturnType<typeof api.users.getSettings>;
export type ActiveSession = FunctionReturnType<typeof api.sessions.active>;

export interface LiveQueryState<T> {
	readonly data: T | undefined;
	readonly isLoading: boolean;
}

export const USER_SETTINGS_CTX = '$$_userSettings';
export const ACTIVE_SESSION_CTX = '$$_activeSession';
