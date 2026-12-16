import type { RequestEvent } from '@sveltejs/kit';
import { seedKey, type PageSeed } from '$lib/ssr/pageSeed';

/**
 * Longest the server waits for one API read before rendering without it.
 * A read that misses the deadline is simply left out: the page then loads it
 * in the browser as it always did, so a slow backend never holds the page.
 */
const READ_TIMEOUT_MS = 2000;

/** Responses larger than this are left to the browser (keeps HTML lean). */
const MAX_BODY_CHARS = 800_000;

/**
 * Most JSON one page may carry. Reads are listed most important first; once the
 * budget is spent the rest are left to the browser, as before.
 */
const MAX_TOTAL_CHARS = 1_500_000;

interface Read {
	value: unknown;
	size: number;
}

type Fetch = RequestEvent['fetch'];

async function readOne(fetch: Fetch, url: string): Promise<Read | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => resolve(undefined), READ_TIMEOUT_MS);
	});

	const read = (async () => {
		try {
			const response = await fetch(url, { headers: { accept: 'application/json' } });
			if (!response.ok) return undefined;
			if (!(response.headers.get('content-type') ?? '').includes('application/json'))
				return undefined;
			const text = await response.text();
			if (!text || text.length > MAX_BODY_CHARS) return undefined;
			return { value: JSON.parse(text) as unknown, size: text.length };
		} catch {
			return undefined;
		}
	})();

	try {
		return await Promise.race([read, deadline]);
	} finally {
		clearTimeout(timer);
	}
}

/** Seed for a page: what was rendered, plus reads still streaming in. */
export interface LoadedPageSeed {
	seed: PageSeed | null;
	/** Streamed reads, keyed by seedKey; each resolves to the body or null. */
	seedLater: Record<string, Promise<unknown | null>> | null;
}

/**
 * Read everything through the app's own `/api` proxy (same auth, same
 * decrypted bodies the browser would get). Wait only for the `render` reads —
 * the first screen draws them — then start the `later` ones and hand them back as promises,
 * which SvelteKit streams into the same response as each one settles.
 */
export async function loadPageSeed(
	fetch: Fetch,
	path: string,
	plan: { render: readonly string[]; later: readonly string[] }
): Promise<LoadedPageSeed> {
	const render = [...new Set(plan.render)];
	const later = [...new Set(plan.later)].filter((url) => !render.includes(url));

	let budget = MAX_TOTAL_CHARS;
	const take = (body: Read | undefined): unknown | null => {
		if (!body || body.size > budget) return null;
		budget -= body.size;
		return body.value;
	};

	const renderBodies = await Promise.all(render.map((url) => readOne(fetch, url)));
	// Started only once the first screen's reads are in, so they never queue
	// ahead of them on a busy backend. Still well before the browser would ask.
	const laterReads = later.map((url) => readOne(fetch, url));

	const data: Record<string, unknown> = {};
	render.forEach((url, i) => {
		const key = seedKey(url);
		const value = take(renderBodies[i]);
		if (key && value !== null) data[key] = value;
	});

	const seedLater: Record<string, Promise<unknown | null>> = {};
	later.forEach((url, i) => {
		const key = seedKey(url);
		if (key) seedLater[key] = laterReads[i].then(take);
	});
	const laterKeys = Object.keys(seedLater);

	if (!Object.keys(data).length && !laterKeys.length) return { seed: null, seedLater: null };
	return {
		seed: { path, data, later: laterKeys },
		seedLater: laterKeys.length ? seedLater : null
	};
}
