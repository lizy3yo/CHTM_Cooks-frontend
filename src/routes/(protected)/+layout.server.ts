import type { LayoutServerLoad } from './$types';
import { loadPageSeed } from '$lib/server/pageSeed';
import { seedUrlsFor } from '$lib/ssr/seeds';

/**
 * Server-rendered data for signed-in pages.
 *
 * On a full page load (a link, a refresh, a bookmark) the server fetches the
 * reads the page shows first and passes them down as `seed`, so the HTML
 * arrives with the content already in it. Its other reads follow in the same
 * response (`seedLater`). In-app navigation does not come
 * through here: it keeps using the browser's cache, which is already instant.
 */
export const load: LayoutServerLoad = async (event) => {
	if (event.isDataRequest) return { seed: null, seedLater: null };

	const user = event.locals.sessionUser;
	if (!user || user.mustChangePassword) return { seed: null, seedLater: null };

	// The HTML now carries this user's data: never let a shared cache keep it.
	event.setHeaders({ 'cache-control': 'private, no-store' });

	// Read without tracking, so client navigations never re-run this load.
	const { routeId, url } = event.untrack(() => ({ routeId: event.route.id, url: event.url }));
	const plan = seedUrlsFor(routeId, url, user.role);

	// `seedLater` holds promises: SvelteKit streams each into this same response
	// as it settles, after the HTML the `seed` reads were rendered into.
	return loadPageSeed(event.fetch, url.pathname, plan);
};
