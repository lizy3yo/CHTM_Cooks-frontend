import { browser } from '$app/environment';
import { page } from '$app/state';
import { untrack } from 'svelte';

/**
 * View memory: where the user was on a page — tab, page number, search,
 * filters, sort, layout, scroll — so that coming back to it in the same
 * session puts them back there instead of at the defaults.
 *
 * Rules (the same ones Gmail, GitHub and most dashboards follow):
 *  - Session only, in memory: nothing is written to disk, and sign-out clears
 *    it (see `clearViewMemory`), so one account's view never reaches another.
 *  - Browser only: the server always renders the defaults. A full reload is a
 *    fresh start, which also keeps server HTML and hydration identical.
 *  - An explicit request wins: a link that asks for a view (`?tab=…`,
 *    `?requestId=…`, `#…`) gets that view, and no remembered scroll position.
 *  - Only view state: never form drafts, open dialogs or selected records.
 *
 * Usage, at the top level of a page or component script:
 *
 *   const saved = recallView<{ tab: Tab; page: number; search: string }>();
 *   let tab = $state<Tab>(saved.tab ?? 'all');
 *   let currentPage = $state(saved.page ?? 1);
 *   let search = $state(saved.search ?? '');
 *   rememberView(() => ({ tab, page: currentPage, search }));
 *   onViewChange(() => [tab, search], () => (currentPage = 1));
 *
 * Several components on one page pass distinct `scope` names.
 */

const views = new Map<string, Record<string, unknown>>();
const scrollPositions = new Map<string, number>();

function viewKey(scope: string): string {
	return `${page.url.pathname}#${scope}`;
}

/**
 * The view last remembered for this page (and `scope`), or `{}`. Call during
 * component initialisation. Always `{}` on the server.
 */
export function recallView<T extends Record<string, unknown>>(scope = 'page'): Partial<T> {
	if (!browser) return {};
	return { ...(views.get(viewKey(scope)) ?? {}) } as Partial<T>;
}

/**
 * Keep the view current while the page is open: `read` returns the values to
 * remember and is re-run whenever one of them changes. Call during component
 * initialisation, after the state it reads is declared.
 */
export function rememberView<T extends Record<string, unknown>>(read: () => T, scope = 'page'): void {
	if (!browser) return;
	const key = viewKey(scope);
	$effect(() => {
		views.set(key, $state.snapshot(read()) as Record<string, unknown>);
	});
}

/** Forget every remembered view and scroll position (sign-out). */
export function clearViewMemory(): void {
	views.clear();
	scrollPositions.clear();
}

/**
 * Run `reset` when any value `read` returns changes — but not when the page
 * opens. For "filters changed, go back to page 1": run on open, that rule would
 * undo a restored page number.
 */
export function onViewChange(read: () => unknown[], reset: () => void): void {
	let previous: unknown[] | null = null;
	$effect(() => {
		const next = read();
		const changed = previous !== null && next.some((value, i) => !Object.is(value, previous![i]));
		previous = next;
		if (changed) untrack(reset);
	});
}

// ─── Scroll ─────────────────────────────────────────────────────────────────

/** Remember how far down `pathname` was scrolled when the user left it. */
export function rememberScroll(pathname: string): void {
	if (!browser) return;
	scrollPositions.set(pathname, window.scrollY);
}

/**
 * Put the page back where it was scrolled to. Only for a plain link to the
 * page (no query or hash: those ask for a specific view of their own). The
 * content may still be settling, so it retries for a moment until the page is
 * tall enough, and stops as soon as the user scrolls, clicks or types.
 */
export function restoreScroll(url: URL): void {
	if (!browser || url.search || url.hash) return;
	const target = scrollPositions.get(url.pathname);
	if (!target) return;

	const deadline = performance.now() + 1500;
	let cancelled = false;
	const cancel = () => (cancelled = true);
	const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
	events.forEach((type) => window.addEventListener(type, cancel, { once: true, passive: true }));
	const done = () => events.forEach((type) => window.removeEventListener(type, cancel));

	const attempt = () => {
		if (cancelled) return done();
		const reachable = document.documentElement.scrollHeight - window.innerHeight;
		window.scrollTo({ top: Math.min(target, Math.max(0, reachable)), behavior: 'instant' });
		if (reachable >= target || performance.now() > deadline) return done();
		requestAnimationFrame(attempt);
	};
	requestAnimationFrame(attempt);
}
