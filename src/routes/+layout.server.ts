import type { LayoutServerLoad } from './$types';

/**
 * Pages that list other people's personal data, or account and security
 * settings: never saved for offline use, whatever the session.
 */
const NEVER_OFFLINE = [
	'/users',
	'/audit',
	'/security',
	'/class-codes',
	'/support',
	'/activity-logs',
	'/account',
	'/settings'
];

/**
 * The auth hook has already resolved the session for this request (one call to
 * Laravel's /api/auth/me). Passing that user to the page lets signed-in pages
 * render on the server and hydrate without waiting for a second /me request.
 * The load reads no URL or params, so SvelteKit runs it once per full page load,
 * not on client-side navigation.
 */
export const load: LayoutServerLoad = async ({ locals, cookies, setHeaders, untrack, url }) => {
	const sessionUser = locals.sessionUser ?? null;

	// The service worker saves a page for offline use only when this header
	// says so (vite.config.ts, 'pages' cache). Signed-out pages hold no one's
	// data. A signed-in page is saved only for "Keep me signed in", which is
	// the choice for a personal device: on a shared lab computer nothing that
	// belongs to the person stays behind if they close the browser without
	// signing out.
	const path = untrack(() => url.pathname);
	const offlineOk =
		!sessionUser ||
		(Boolean(cookies.get('remember_me')) && !NEVER_OFFLINE.some((p) => path.includes(p)));
	if (offlineOk) setHeaders({ 'x-offline-cache': 'allow' });

	return { sessionUser };
};
