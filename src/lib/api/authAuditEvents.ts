import { browser } from '$app/environment';
import { getApiErrorMessage } from './session';
import { seeded } from '$lib/ssr/pageSeed';

export interface AuthAuditEvent {
	id: string;
	action: 'login' | 'logout';
	userId: string;
	userName: string;
	userRole: string;
	email: string;
	ipAddress: string | null;
	userProfilePhotoUrl?: string;
	occurredAt: Date;
}

export interface AuthAuditEventsResponse {
	events: AuthAuditEvent[];
	total: number;
	page: number;
	limit: number;
	pages: number;
}

function getFetchOptions(): RequestInit {
	return { method: 'GET', credentials: 'include', headers: { 'Content-Type': 'application/json' } };
}

async function handleResponse<T>(res: Response): Promise<T> {
	const payload = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
	if (!res.ok) {
		const msg = (payload as any).message || (payload as any).error || `Request failed: ${res.status}`;
		throw new Error(await getApiErrorMessage(res, msg));
	}
	return payload;
}

export interface AuthAuditEventsParams {
	limit?: number;
	page?: number;
	userId?: string;
}

/** URL of the auth audit events read (no `_t` cache-buster). */
export function authAuditEventsUrl(params: AuthAuditEventsParams = {}): string {
	const q = new URLSearchParams();
	if (params.limit)  q.set('limit',  String(params.limit));
	if (params.page)   q.set('page',   String(params.page));
	if (params.userId) q.set('userId', params.userId);
	return `/api/auth/audit-events${q.toString() ? `?${q}` : ''}`;
}

function deserialiseEvents(data: AuthAuditEventsResponse): AuthAuditEventsResponse {
	return { ...data, events: (data.events ?? []).map(e => ({ ...e, occurredAt: new Date(e.occurredAt) })) };
}

// 2-minute client-side cache
const CACHE_TTL_MS = 2 * 60 * 1000;
let cache: { data: AuthAuditEventsResponse; expiresAt: number } | null = null;

export const authAuditEventsAPI = {
	eventsUrl: authAuditEventsUrl,

	async getEvents(
		params: { limit?: number; page?: number; userId?: string; forceRefresh?: boolean } = {}
	): Promise<AuthAuditEventsResponse> {
		if (!browser) return { events: [], total: 0, page: 1, limit: 500, pages: 0 };

		if (!params.forceRefresh && cache && Date.now() < cache.expiresAt) {
			return cache.data;
		}

		let url = authAuditEventsUrl(params);
		if (params.forceRefresh) url += `${url.includes('?') ? '&' : '?'}_t=${Date.now()}`;

		const res = await fetch(url, getFetchOptions());
		const data = await handleResponse<AuthAuditEventsResponse>(res);

		// Deserialise dates
		data.events = data.events.map(e => ({ ...e, occurredAt: new Date(e.occurredAt) }));

		cache = { data, expiresAt: Date.now() + CACHE_TTL_MS };
		return data;
	},

	invalidateCache(): void {
		cache = null;
	},

	/**
	 * The cached events, or — before anything is cached — the server-rendered
	 * seed for `params` (pass the same params the page reads with).
	 */
	peekCache(params: AuthAuditEventsParams = {}): AuthAuditEventsResponse | null {
		if (browser && cache && Date.now() < cache.expiresAt) return cache.data;
		const seed = seeded<AuthAuditEventsResponse>(authAuditEventsUrl(params));
		return seed ? deserialiseEvents(seed) : null;
	}
};
