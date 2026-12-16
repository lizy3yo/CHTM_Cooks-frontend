import { browser } from '$app/environment';
import { page } from '$app/state';

/**
 * Server-rendered page data ("seed").
 *
 * On a full page load the server fetches the API reads a page needs (see
 * `/ssr/seeds`) and hands them to the page as `data.seed`, so the first
 * HTML already contains the page's content instead of a skeleton.
 *
 * Two things read the seed:
 *  - `seeded(url)` — a page initialises its state from it while rendering, on
 *    the server and again while hydrating, so both render the same content.
 *  - the fetch hand-off — when the page's existing loading code then asks for
 *    the same URL, it is answered from the seed instead of the network, once.
 *    That keeps every API module and its cache working exactly as before.
 *
 * Reads the first screen does not draw are not waited for: the server streams
 * them into the same response (`later`), and the page's request for one waits
 * for it instead of going to the network. They are never used for the first
 * render, so the server HTML and hydration always agree.
 *
 * The seed only describes the page the HTML was rendered for, at that moment:
 * it is dropped on the first in-app navigation, on any write request, and
 * after a short time, so it can never stand in for current data later.
 */

export interface PageSeed {
	/** Pathname the seed was rendered for. */
	path: string;
	/** Parsed JSON bodies keyed by `seedKey(url)`. */
	data: Record<string, unknown>;
	/** Keys of reads streamed after the HTML (see `installSeed`). */
	later?: string[];
}

/** Streamed reads by key; each settles to the body, or null if it failed. */
export type PageSeedLater = Record<string, Promise<unknown | null>>;

/** How long after hydration the seed may still answer a request. */
const HANDOFF_WINDOW_MS = 30_000;

/**
 * Canonical form of an API URL: path plus sorted query, without the `_t`
 * cache-buster some modules add. Returns null for anything but `/api/...`.
 */
export function seedKey(input: string, base = 'http://localhost'): string | null {
	let url: URL;
	try {
		url = new URL(input, base);
	} catch {
		return null;
	}
	if (!url.pathname.startsWith('/api/')) return null;
	url.searchParams.delete('_t');
	url.searchParams.sort();
	const query = url.searchParams.toString();
	return query ? `${url.pathname}?${query}` : url.pathname;
}

interface ActiveSeed {
	path: string;
	data: Map<string, unknown>;
	pending: Map<string, Promise<unknown | null>>;
	served: Set<string>;
	expiresAt: number;
}

let active: ActiveSeed | null = null;
let fetchWrapped = false;

function readActive(): ActiveSeed | null {
	if (active && Date.now() > active.expiresAt) active = null;
	return active;
}

/**
 * The seeded body for `url`, or null. Call it while a component initialises
 * (top level of `<script>`): on the server it reads this request's page data.
 */
export function seeded<T>(url: string): T | null {
	const key = seedKey(url);
	if (!key) return null;

	if (!browser) {
		const seed = page.data?.seed as PageSeed | null | undefined;
		return (seed?.data[key] as T | undefined) ?? null;
	}

	const current = readActive();
	if (!current || current.path !== location.pathname) return null;
	return (current.data.get(key) as T | undefined) ?? null;
}

/** True when the page being hydrated came with server data. */
export function hasSeed(): boolean {
	if (!browser) return !!(page.data?.seed as PageSeed | null | undefined);
	return readActive() !== null;
}

/** Forget the seed (first in-app navigation, sign-out). */
export function dropSeed(): void {
	active = null;
}

/**
 * Browser only, once per full page load: make the server data available to
 * `seeded()` and to the page's own fetches. Call before child components
 * initialise (the protected layout's script does).
 */
export function installSeed(seed: PageSeed | null | undefined, later?: PageSeedLater | null): void {
	if (!browser) return;
	const hasData =
		!!seed && (Object.keys(seed.data).length > 0 || Object.keys(later ?? {}).length > 0);
	if (!seed || !hasData || seed.path !== location.pathname) {
		active = null;
		return;
	}

	active = {
		path: seed.path,
		data: new Map(Object.entries(seed.data)),
		pending: new Map(Object.entries(later ?? {})),
		served: new Set(),
		expiresAt: Date.now() + HANDOFF_WINDOW_MS
	};

	wrapFetch();
}

function requestUrl(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	if (input instanceof URL) return input.href;
	return input.url;
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
	const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
	return method.toUpperCase();
}

/**
 * Writes some pages send on every load as background maintenance, not as a
 * user's change. They keep the seed: whatever they do change is announced by
 * the realtime hub, which marks the affected caches stale and refreshes them.
 */
const HOUSEKEEPING_WRITES = ['/api/replacement-obligations/reconcile'];

function isHousekeepingWrite(raw: string): boolean {
	try {
		return HOUSEKEEPING_WRITES.includes(new URL(raw, location.origin).pathname);
	} catch {
		return false;
	}
}

function seedResponse(value: unknown): Response {
	return new Response(JSON.stringify(value), {
		status: 200,
		headers: { 'content-type': 'application/json', 'x-served-from': 'page-seed' }
	});
}

function wrapFetch(): void {
	if (fetchWrapped) return;
	fetchWrapped = true;

	const nativeFetch = window.fetch.bind(window);

	window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const current = readActive();
		if (!current) return nativeFetch(input, init);

		const method = requestMethod(input, init);
		const raw = requestUrl(input);

		let sameOrigin = false;
		try {
			sameOrigin = new URL(raw, location.origin).origin === location.origin;
		} catch {
			sameOrigin = false;
		}

		if (sameOrigin && method !== 'GET' && method !== 'HEAD' && !isHousekeepingWrite(raw)) {
			// A write may change what was rendered: from here on, read the server.
			active = null;
			return nativeFetch(input, init);
		}

		if (sameOrigin && method === 'GET' && current.path === location.pathname) {
			const key = seedKey(raw, location.origin);
			// Served once: a later read of the same URL (a refresh, a realtime
			// change) goes to the network as usual.
			if (key && current.data.has(key) && !current.served.has(key)) {
				current.served.add(key);
				return Promise.resolve(seedResponse(current.data.get(key)));
			}
			const streamed = key ? current.pending.get(key) : undefined;
			if (key && streamed && !current.served.has(key)) {
				current.served.add(key);
				// Still on its way in this response: wait for it rather than asking
				// the server a second time. If the server could not read it, fall
				// back to the network as before.
				return streamed.then(
					(value) => (value === null ? nativeFetch(input, init) : seedResponse(value)),
					() => nativeFetch(input, init)
				);
			}
		}

		return nativeFetch(input, init);
	};
}
