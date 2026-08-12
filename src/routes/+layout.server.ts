import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	return {
		isLoggedIn: locals.auth !== null
	};
};
