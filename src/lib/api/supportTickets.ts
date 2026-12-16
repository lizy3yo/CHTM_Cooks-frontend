import { QueryCache } from './queryCache';
import { seeded } from '$lib/ssr/pageSeed';

/** The signed-in user's support tickets (staff inbox for superadmin). */
export const SUPPORT_TICKETS_URL = '/api/support';

/**
 * Last ticket list read this session, so a page opened again paints it at once
 * and refreshes quietly. Marked stale on ticket changes; cleared on sign-out
 * with every other QueryCache.
 */
const cache = new QueryCache<unknown>({ topics: ['support_change'] });

/** The last list read (or the server-rendered one on first load), or null. */
export function peekSupportTickets<T>(): T | null {
	return (cache.peek(SUPPORT_TICKETS_URL) as T | null) ?? seeded<T>(SUPPORT_TICKETS_URL);
}

/** Remember a list just read from `SUPPORT_TICKETS_URL`. */
export function rememberSupportTickets(body: unknown): void {
	cache.set(SUPPORT_TICKETS_URL, body);
}
