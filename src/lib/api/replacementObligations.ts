/**
 * replacement Obligations API Client
 *
 * Client-side cache + SSE subscription — mirrors the donations.ts pattern.
 * Credentials are sent via httpOnly cookies (credentials: 'include').
 */

import { subscribeToTopic, type RealtimeTopic } from './realtime';
import { QueryCache } from './queryCache';
import { getApiErrorMessage } from './session';
import { seeded } from '$lib/ssr/pageSeed';

export type ObligationType = 'missing' | 'damaged';
export type ObligationStatus = 'pending' | 'replaced';
export type ResolutionType = 'replacement';

/** One step in a case, naming who took it. */
export interface ReplacementCaseEvent {
	id: string;
	type: 'opened' | 'ratio' | 'price' | 'ping' | 'received' | 'due_date';
	actorName: string | null;
	actorRole: string | null;
	quantity: number | null;
	unitPrice: number | null;
	totalValue: number | null;
	oldValue: string | null;
	newValue: string | null;
	note: string | null;
	reference: string | null;
	photoUrl: string | null;
	createdAt: string;
}

export interface ReplacementObligation {
	id: string;
	/** 'walk_in' when the case came from a walk-in (no request behind it). */
	source?: 'request' | 'walk_in';
	borrowRequestId: string | null;
	walkInId?: string | null;
	/** The request number, or the walk-in reference for a walk-in case. */
	requestCode?: string;
	studentNumber?: string | null;
	className?: string | null;
	classTitle?: string | null;
	instructorName?: string | null;
	itemPicture?: string | null;
	itemSpecification?: string | null;
	/** Pieces brought back for each piece lost or broken (3 means 1:3). */
	ratio?: number;
	/** The equipment's price a piece, kept from when the case opened. */
	unitPrice?: number | null;
	totalValue?: number | null;
	pingCount?: number;
	lastPingAt?: string | null;
	events?: ReplacementCaseEvent[];
	/** Null for a walk-in guest with no account. */
	studentId: string | null;
	studentName?: string;
	studentEmail?: string;
	studentProfilePhotoUrl?: string;
	itemId: string;
	itemName: string;
	itemCategory?: string;
	/** Pieces lost or broken. */
	quantity: number;
	type: ObligationType;
	status: ObligationStatus;
	amount: number; // Quantity of items to be replaced
	amountPaid: number; // Quantity of items already replaced
	balance: number; // Remaining items to be replaced
	resolutionType?: ResolutionType;
	resolutionDate?: string;
	resolutionNotes?: string;
	paymentReference?: string; // Replacement tracking reference
	incidentDate: string;
	incidentNotes?: string;
	dueDate: string;
	createdAt: string;
	updatedAt: string;
}

export interface ReplacementObligationsListResponse {
	obligations: ReplacementObligation[];
	total: number;
	page: number;
	limit: number;
	pages: number;
}

export interface ResolveReplacementObligationRequest {
	resolutionType: ResolutionType;
	amountPaid?: number; // Quantity of items being replaced
	resolutionNotes?: string;
	paymentReference?: string; // Replacement tracking reference
	photoUrl?: string;
}

// ─── Internal types ──────────────────────────────────────────────────────────

interface ApiError {
	error?: string;
	message?: string;
}

interface RequestOptions {
	forceRefresh?: boolean;
}

// ─── Client-side cache ───────────────────────────────────────────────────────

const inFlight = new Map<string, Promise<unknown>>();

// Entries are kept until the realtime hub reports a change, then revalidated
// on next use; requests already in flight when it changes are not reused.
// Obligations are created by a return inspection, so request changes count too.
const CACHE_OPTIONS = {
	topics: ['replacement_obligation_change', 'borrow_request_change'] as RealtimeTopic[],
	onStale: () => inFlight.clear()
};
const listCache = new QueryCache<ReplacementObligationsListResponse>(CACHE_OPTIONS);
const detailCache = new QueryCache<{ obligation: ReplacementObligation }>(CACHE_OPTIONS);

function getFetchOptions(method: string, body?: unknown): RequestInit {
	const opts: RequestInit = {
		method,
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' }
	};
	if (body !== undefined) opts.body = JSON.stringify(body);
	return opts;
}

async function handleResponse<T>(response: Response): Promise<T> {
	const payload = (await response.json().catch(() => ({}))) as T & ApiError;
	if (!response.ok) {
		const message = await getApiErrorMessage(
			response,
			payload.message || payload.error || `Request failed with status ${response.status}`
		);
		throw new Error(message);
	}
	return payload;
}

function getFreshCache<T>(cache: QueryCache<T>, key: string): T | null {
	return cache.getFresh(key);
}

function setCache<T>(cache: QueryCache<T>, key: string, data: T): void {
	cache.set(key, data);
}

function buildListCacheKey(
	params: {
		status?: ObligationStatus;
		studentId?: string;
		page?: number;
		limit?: number;
	} = {}
): string {
	return [
		params.status || 'all',
		params.studentId || 'self',
		String(params.page || 1),
		String(params.limit || 50)
	].join(':');
}

/** URL of the replacement obligations list read (no `_t` cache-buster). */
export function replacementObligationsListUrl(
	params: { status?: ObligationStatus; studentId?: string; page?: number; limit?: number } = {}
): string {
	const searchParams = new URLSearchParams();
	if (params.status) searchParams.set('status', params.status);
	if (params.studentId) searchParams.set('studentId', params.studentId);
	if (params.page) searchParams.set('page', String(params.page));
	if (params.limit) searchParams.set('limit', String(params.limit));
	const query = searchParams.toString();
	return `/api/replacement-obligations${query ? `?${query}` : ''}`;
}

/** URL of the single replacement obligation read (no `_t` cache-buster). */
export function replacementObligationDetailUrl(id: string): string {
	return `/api/replacement-obligations/${id}`;
}

function invalidateAllCaches(): void {
	listCache.markStale();
	detailCache.markStale();
}

// ─── Public API ───────────────────────────────────────────────────────────────

export const replacementObligationsAPI = {
	/**
	 * Fetch paginated replacement obligations with optional filters.
	 */
	async getObligations(
		params: {
			status?: ObligationStatus;
			studentId?: string;
			page?: number;
			limit?: number;
		} = {},
		options: RequestOptions = {}
	): Promise<ReplacementObligationsListResponse> {
		let url = replacementObligationsListUrl(params);
		if (options.forceRefresh) url += `${url.includes('?') ? '&' : '?'}_t=${Date.now()}`;
		const cacheKey = buildListCacheKey(params);
		const inFlightKey = `list:${cacheKey}`;

		if (!options.forceRefresh) {
			const cached = getFreshCache(listCache, cacheKey);
			if (cached) return cached;

			const existing = inFlight.get(inFlightKey) as
				| Promise<ReplacementObligationsListResponse>
				| undefined;
			if (existing) return existing;
		}

		const req = (async () => {
			const res = await fetch(url, getFetchOptions('GET'));
			const data = await handleResponse<ReplacementObligationsListResponse>(res);
			setCache(listCache, cacheKey, data);
			return data;
		})();

		inFlight.set(inFlightKey, req);
		try {
			return await req;
		} finally {
			inFlight.delete(inFlightKey);
		}
	},

	/**
	 * Fetch a single replacement obligation by ID.
	 */
	async getObligation(
		id: string,
		options: RequestOptions = {}
	): Promise<{ obligation: ReplacementObligation }> {
		const inFlightKey = `detail:${id}`;

		if (!options.forceRefresh) {
			const cached = getFreshCache(detailCache, id);
			if (cached) return cached;

			const existing = inFlight.get(inFlightKey) as
				| Promise<{ obligation: ReplacementObligation }>
				| undefined;
			if (existing) return existing;
		}

		const url = options.forceRefresh
			? `${replacementObligationDetailUrl(id)}?_t=${Date.now()}`
			: replacementObligationDetailUrl(id);

		const req = (async () => {
			const res = await fetch(url, getFetchOptions('GET'));
			const data = await handleResponse<{ obligation: ReplacementObligation }>(res);
			setCache(detailCache, id, data);
			return data;
		})();

		inFlight.set(inFlightKey, req);
		try {
			return await req;
		} finally {
			inFlight.delete(inFlightKey);
		}
	},

	/**
	 * Resolve a replacement obligation (item replacement).
	 * Invalidates all client-side caches on success.
	 */
	async resolveObligation(
		id: string,
		resolution: ResolveReplacementObligationRequest
	): Promise<{ success: boolean; message: string; settled?: number; surplus?: number; reference?: string | null }> {
		const res = await fetch(
			`/api/replacement-obligations/${id}`,
			getFetchOptions('PATCH', resolution)
		);
		const data = await handleResponse<{ success: boolean; message: string; settled?: number; surplus?: number; reference?: string | null }>(res);
		invalidateAllCaches();
		return data;
	},

	/** Change the ratio (pieces back for each one lost); saved with who and why. */
	async changeRatio(id: string, ratio: number, reason: string): Promise<{ obligation: ReplacementObligation }> {
		const res = await fetch(`/api/replacement-obligations/${id}/ratio`, getFetchOptions('PATCH', { ratio, reason }));
		const data = await handleResponse<{ obligation: ReplacementObligation }>(res);
		invalidateAllCaches();
		return data;
	},

	/** Change the price a piece on this case only; saved with who and why. */
	async changePrice(id: string, unitPrice: number, reason: string): Promise<{ obligation: ReplacementObligation }> {
		const res = await fetch(`/api/replacement-obligations/${id}/price`, getFetchOptions('PATCH', { unitPrice, reason }));
		const data = await handleResponse<{ obligation: ReplacementObligation }>(res);
		invalidateAllCaches();
		return data;
	},

	/** Ping the student: a notification and a school email. */
	async ping(id: string, message: string): Promise<{ obligation: ReplacementObligation }> {
		const res = await fetch(`/api/replacement-obligations/${id}/ping`, getFetchOptions('POST', { message }));
		const data = await handleResponse<{ obligation: ReplacementObligation }>(res);
		invalidateAllCaches();
		return data;
	},

	/**
	 * Reconcile stale 'missing' borrow requests where all obligations are already resolved.
	 * Call once on page mount to fix any records that pre-date the auto-resolve logic.
	 * Fails silently — non-critical path.
	 */
	async reconcile(): Promise<{ reconciled: number }> {
		try {
			const res = await fetch(
				'/api/replacement-obligations/reconcile',
				getFetchOptions('POST')
			);
			return await handleResponse<{ reconciled: number }>(res);
		} catch {
			return { reconciled: 0 };
		}
	},

	/**
	 * Subscribe to real-time replacement obligation changes via SSE.
	 * Invalidates client cache and calls `onEvent` on every change.
	 * Returns an unsubscribe function — call it in component cleanup.
	 */
	subscribeToChanges(onEvent: () => void): () => void {
		return subscribeToTopic('replacement_obligation_change', onEvent);
	},

	// ─── Cache utilities ────────────────────────────────────────────────────

	peekCachedObligations(
		params: {
			status?: ObligationStatus;
			studentId?: string;
			page?: number;
			limit?: number;
		} = {}
	): ReplacementObligationsListResponse | null {
		return (
			listCache.peek(buildListCacheKey(params)) ??
			seeded<ReplacementObligationsListResponse>(replacementObligationsListUrl(params))
		);
	},

	peekCachedObligation(id: string): { obligation: ReplacementObligation } | null {
		return (
			detailCache.peek(id) ??
			seeded<{ obligation: ReplacementObligation }>(replacementObligationDetailUrl(id))
		);
	},

	listUrl: replacementObligationsListUrl,
	detailUrl: replacementObligationDetailUrl,

	invalidateCache(): void {
		invalidateAllCaches();
	}
};
