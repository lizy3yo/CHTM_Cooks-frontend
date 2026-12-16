import type { LayoutServerLoad } from './$types';

/**
 * The auth hook has already resolved the session for this request (one call to
 * Laravel's /api/auth/me). Passing that user to the page lets signed-in pages
 * render on the server and hydrate without waiting for a second /me request.
 * The load reads no URL or params, so SvelteKit runs it once per full page load,
 * not on client-side navigation.
 */
export const load: LayoutServerLoad = async ({ locals }) => {
	return { sessionUser: locals.sessionUser ?? null };
};
