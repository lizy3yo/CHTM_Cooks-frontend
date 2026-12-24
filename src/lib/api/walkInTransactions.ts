/**
 * Walk-in (Alternative) Transactions API Client
 *
 * Desk walk-in checkouts recorded by custodians. Persisted server-side so the
 * records are visible to every staff role (custodian, instructor, admin,
 * superadmin) instead of living only in the recording browser.
 */

import { getApiErrorMessage } from './session';
import { subscribeToTopic, type RealtimeReason } from './realtime';
import { QueryCache } from './queryCache';
import { seeded } from '$lib/ssr/pageSeed';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface WalkInTransactionItem {
	itemId: string;
	name: string;
	quantity: number;
	category: string;
	specification?: string | null;
	/** Photo of the inventory item, if it has one. */
	picture?: string | null;
	inspectionStatus?: 'good' | 'damaged' | 'missing' | null;
	/** Inspection details, set when the item is returned (same as student returns). */
	inspectionNotes?: string | null;
	replacementQuantity?: number | null;
	dueDate?: string | null;
	additionalReturned?: number;
}

export interface WalkInTransactionRecord {
	/** Human reference (e.g. "W-AB12CD") — also used as the key for actions. */
	id: string;
	dbId: string;
	studentName: string;
	studentId: string;
	/** The registered borrower's account id and photo (guests have neither). */
	studentUserId?: string | null;
	studentPhotoUrl?: string | null;
	email: string;
	classCode: string;
	purpose: string;
	usageLocation: 'school' | 'outdoor';
	borrowDate: string;
	returnDate: string;
	items: WalkInTransactionItem[];
	/** 'resolved': returned with losses, and every piece owed was replaced. */
	status: 'borrowed' | 'returned' | 'missing' | 'resolved';
	returnedAt?: string | null;
	notes?: string | null;
	/** Name of the staff member who recorded the walk-in. */
	recordedBy?: string | null;
	recordedByRole?: string | null;
	/** Name of the staff member who processed the return (null before it, or for older returns). */
	returnedBy?: string | null;
	returnedByRole?: string | null;
	createdAt: string;
}

export interface CreateWalkInInput {
	studentName: string;
	/** Displayed identifier (real user id string or a guest ID). */
	studentId?: string;
	/** Real user id, when the borrower is a registered student. */
	studentUserId?: string | number | null;
	email?: string;
	classCode?: string;
	purpose?: string;
	usageLocation?: 'school' | 'outdoor';
	borrowDate?: string;
	returnDate: string;
	items: { itemId?: string; name: string; quantity: number; category?: string }[];
}

export interface ReturnWalkInInput {
	status?: 'returned' | 'missing';
	notes?: string;
	items?: {
		itemId?: string;
		inspectionStatus?: 'good' | 'damaged' | 'missing';
		notes?: string;
		replacementQuantity?: number;
		dueDate?: string;
		additionalReturned?: number;
	}[];
}

export interface WalkInsListResponse {
	walkIns: WalkInTransactionRecord[];
	total: number;
}

// ─── Internal helpers ───────────────────────────────────────────────────────

interface ApiError {
	error?: string;
	message?: string;
}

function getFetchOptions(method: string, body?: unknown): RequestInit {
	const options: RequestInit = {
		method,
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' }
	};
	if (body !== undefined) options.body = JSON.stringify(body);
	return options;
}

async function handleResponse<T>(response: Response): Promise<T> {
	const payload = (await response.json().catch(() => ({}))) as T & ApiError;
	if (!response.ok) {
		const message = await getApiErrorMessage(
			response,
			payload.message || payload.error || `Request failed: ${response.status}`
		);
		throw new Error(message);
	}
	return payload;
}

// ─── List cache (stale-while-revalidate) ────────────────────────────────────
// Lets the page render the last known list instantly on revisit. The realtime
// hub marks it stale when anyone records or returns a walk-in, so a second
// staff member's screen follows without a reload.

type ListParams = { status?: string; search?: string; limit?: number };

const listCache = new QueryCache<WalkInsListResponse>({ topics: ['walk_in_change'] });

function listKey(params: ListParams): string {
	return JSON.stringify({ status: params.status ?? '', search: params.search ?? '', limit: params.limit ?? 0 });
}

/** URL of the walk-in transactions list read. */
export function walkInsListUrl(params: { status?: string; search?: string; limit?: number } = {}): string {
	const searchParams = new URLSearchParams();
	if (params.status) searchParams.set('status', params.status);
	if (params.search) searchParams.set('search', params.search);
	if (params.limit) searchParams.set('limit', String(params.limit));
	const query = searchParams.toString();
	return `/api/walk-in-transactions${query ? `?${query}` : ''}`;
}

function isUnfiltered(key: string): boolean {
	const params = JSON.parse(key) as { status: string; search: string };
	return !params.status && !params.search;
}

// Keep remembered lists in step with a local change. Filtered lists can't be
// patched safely, so those are left stale and refetched next time.
function patchCache(update: (list: WalkInTransactionRecord[]) => WalkInTransactionRecord[]): void {
	listCache.markStale();
	listCache.updateAll((data, key) => {
		if (!isUnfiltered(key)) return data;
		const walkIns = update(data.walkIns);
		return { walkIns, total: walkIns.length };
	});
}

/** Run `onChange` whenever walk-in transactions change on the server. */
export function watchWalkIns(onChange: (reason: RealtimeReason) => void): () => void {
	return subscribeToTopic('walk_in_change', onChange);
}

// ─── Public API ─────────────────────────────────────────────────────────────

export const walkInTransactionsAPI = {
	/** List walk-in transactions (most recent first). */
	async list(
		params: ListParams = {},
		options: { forceRefresh?: boolean } = {}
	): Promise<WalkInsListResponse> {
		const url = walkInsListUrl(params);

		return listCache.fetch(
			listKey(params),
			async () => {
				const res = await fetch(url, getFetchOptions('GET'));
				return handleResponse<WalkInsListResponse>(res);
			},
			// A typed search is always read live.
			{ force: options.forceRefresh || !!params.search }
		);
	},

	/** Last list fetched with these exact params, or null. Never hits the network. */
	peekCachedList(params: ListParams = {}): WalkInsListResponse | null {
		return listCache.peek(listKey(params)) ?? seeded<WalkInsListResponse>(walkInsListUrl(params));
	},

	listUrl: walkInsListUrl,

	/** Record a new walk-in checkout. */
	async create(payload: CreateWalkInInput): Promise<WalkInTransactionRecord> {
		const res = await fetch('/api/walk-in-transactions', getFetchOptions('POST', payload));
		const created = await handleResponse<WalkInTransactionRecord>(res);
		patchCache((list) => [created, ...list]);
		return created;
	},

	/** Process a return / inspection for a walk-in transaction (by reference). */
	async markReturned(
		reference: string,
		payload: ReturnWalkInInput
	): Promise<WalkInTransactionRecord> {
		const res = await fetch(
			`/api/walk-in-transactions/${encodeURIComponent(reference)}/return`,
			getFetchOptions('POST', payload)
		);
		const updated = await handleResponse<WalkInTransactionRecord>(res);
		patchCache((list) => list.map((w) => (w.id === updated.id ? updated : w)));
		return updated;
	}
};
