import type { UserRole } from '$lib/types/auth';
import { studentSeeds } from './student';
import { instructorSeeds } from './instructor';
import { custodianSeeds } from './custodian';
import { adminSeeds } from './admin';
import { superadminSeeds } from './superadmin';

/**
 * Which API reads the server fetches for each page.
 *
 * - `render`: what the first screen draws. The server waits for these (each
 *   within a short deadline) and renders them into the HTML.
 * - `later`: everything else the page reads on load (top-bar counts, hidden
 *   tabs, background checks). The server starts them at the same time but does
 *   not wait: they are streamed into the same response once ready, and the
 *   browser's requests for them wait for that instead of going to the network.
 *
 * Every URL must be built with the same helper the page's own loading code
 * uses (the `...Url()` functions exported by `$lib/api/*`). A URL that does not
 * match is harmless: the page just loads it in the browser as before.
 */
export type SeedUrls = (url: URL) => string[];

export interface PageSeedSpec {
	render: SeedUrls;
	later?: SeedUrls;
}

export interface RoleSeeds {
	/** Reads made by the role's shell (top bar, sidebar) on every page: streamed. */
	layout?: SeedUrls;
	/** Per page, keyed by SvelteKit route id. A plain list means "all render". */
	pages: Record<string, SeedUrls | PageSeedSpec>;
}

export interface SeedPlan {
	render: string[];
	later: string[];
}

const BY_ROLE: Record<UserRole, RoleSeeds> = {
	student: studentSeeds,
	instructor: instructorSeeds,
	custodian: custodianSeeds,
	admin: adminSeeds,
	superadmin: superadminSeeds
};

export function seedUrlsFor(routeId: string | null, url: URL, role: UserRole): SeedPlan {
	const seeds = BY_ROLE[role];
	if (!seeds || !routeId) return { render: [], later: [] };

	// A page of another role is about to redirect away; render nothing for it.
	if (!routeId.startsWith(`/(protected)/${role}`)) return { render: [], later: [] };

	const page = seeds.pages[routeId];
	const spec: PageSeedSpec | undefined = typeof page === 'function' ? { render: page } : page;

	const render = spec?.render(url) ?? [];
	const later = [...(seeds.layout?.(url) ?? []), ...(spec?.later?.(url) ?? [])].filter(
		(u) => !render.includes(u)
	);
	return { render, later };
}
