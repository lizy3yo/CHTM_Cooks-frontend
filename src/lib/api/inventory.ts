import { browser } from '$app/environment';
import { shrinkPhoto } from '$lib/utils/shrinkPhoto';
import { subscribeToTopic, type RealtimeReason } from './realtime';
import { QueryCache } from './queryCache';
import { getApiErrorMessage } from './session';
import { seeded } from '$lib/ssr/pageSeed';

/** Stock figures for one calendar day. */
/** One row of the stock ledger. */
export interface StockMovement {
	id: string;
	itemId: string | null;
	itemName: string;
	type: string;
	typeLabel: string;
	change: number;
	before: number;
	after: number;
	quantityBefore: number;
	quantityAfter: number;
	donationsBefore: number;
	donationsAfter: number;
	shortfall: number;
	reason: string | null;
	sourceType: string | null;
	sourceId: string | null;
	sourceLabel: string | null;
	userName: string | null;
	createdAt: string;
	category?: string | null;
	picture?: string | null;
}

export interface DayAvailability {
	/** Total units the school owns, including those currently borrowed. */
	owned: number;
	/** Units already held by approved requests on this day. */
	committed: number;
	/** owned − committed. What can still be booked for this day. */
	free: number;
	/** Units overdue from an earlier booking — may not return in time. */
	delayed: number;
}

export interface InventoryItem {
	id: string;
	name: string;
	category: string;
	categoryId?: string;
	specification: string;
	toolsOrEquipment: string;
	picture?: string;
	quantity: number;
	donations?: number;
	/**
	 * Units handed over that stock could not account for, awaiting a physical
	 * recount. Non-zero means the recorded count is known to be wrong.
	 */
	stockDiscrepancy?: number;
	released?: number;
	available?: number;
	eomCount: number;
	currentCount?: number;
	variance: number;
	description?: string;
	/** Legacy column, never set. Use stockStatus. */
	status: string;
	archived: boolean;
	/** in: fine · low: owned units at or below the reorder level · out: none on the shelf */
	stockStatus?: StockStatus;
	reorderLevel?: number | null;
	/** Owned but cannot be lent until repaired. */
	underRepair?: number;
	/** Written off in total (no longer owned). */
	disposed?: number;
	location?: string | null;
	unit?: string | null;
	itemCode?: string | null;
	/** YYYY-MM-DD */
	acquiredAt?: string | null;
	supplier?: string | null;
	isrequired?: boolean; // Items that always appear on student request forms (required items)
	maxQuantityPerRequest?: number; // Maximum quantity allowed per request for required items
	/**
	 * Per-date availability, keyed by YYYY-MM-DD. Only present when the request
	 * passed `dates` — `available` above is shelf stock right now and cannot say
	 * whether an item can be borrowed on a future day.
	 */
	availability?: Record<string, DayAvailability> | null;
	createdAt: Date;
	updatedAt: Date;
}

export type StockStatus = "in" | "low" | "out";

/** Item fields about storage and ordering. */
export interface ItemDetails {
	reorderLevel?: number | null;
	location?: string | null;
	unit?: string | null;
	itemCode?: string | null;
	acquiredAt?: string | null;
	supplier?: string | null;
}

export type ConditionAction = "to_repair" | "from_repair" | "dispose_shelf" | "dispose_repair";

export interface StockCountSummary {
	id: string;
	reference: string;
	status: "submitted" | "approved" | "rejected";
	scopeLabel: string | null;
	notes: string | null;
	countedBy: string | null;
	submittedAt: string | null;
	reviewedBy: string | null;
	reviewedAt: string | null;
	reviewNote: string | null;
	itemCount?: number;
	differenceCount?: number;
	netDifference?: number;
}

export interface StockCountLine {
	id: string;
	itemId: string | null;
	itemName: string;
	location: string | null;
	expected: number;
	counted: number;
	difference: number;
	reason: string | null;
	applied: number | null;
}

export interface StockCount extends StockCountSummary {
	lines: StockCountLine[];
}

export interface InventoryCategory {
	id: string;
	name: string;
	description?: string;
	picture?: string;
	itemCount: number;
	archived: boolean;
	createdAt: Date;
	updatedAt: Date;
}

export interface CreateItemRequest {
	name: string;
	category: string;
	categoryId?: string;
	specification?: string;
	toolsOrEquipment?: string;
	picture?: string;
	quantity: number;
	donations?: number;
	eomCount?: number;
	isrequired?: boolean;
	maxQuantityPerRequest?: number;
	reorderLevel?: number | null;
	location?: string | null;
	unit?: string | null;
	itemCode?: string | null;
	acquiredAt?: string | null;
	supplier?: string | null;
}

export interface UpdateItemRequest extends Partial<CreateItemRequest> {
	archived?: boolean;
	replacePicture?: boolean;
	adjustmentType?: 'add' | 'subtract';
	adjustmentReason?: string;
}

export interface BulkCreateItemsRequest {
	items: CreateItemRequest[];
}

export interface BulkCreateItemsResponse {
	createdCount: number;
	failedCount: number;
	failures: Array<{
		index: number;
		name?: string;
		error: string;
	}>;
}

export interface CreateCategoryRequest {
	name: string;
	description?: string;
	picture?: string;
}

export interface UpdateCategoryRequest extends Partial<CreateCategoryRequest> {
	archived?: boolean;
}

/**
 * Fetch helper with automatic cookie credentials
 */
function getFetchOptionsWithFlags(
	method: string,
	body?: unknown,
	options?: { importContext?: boolean }
): RequestInit {
	const requestOptions: RequestInit = {
		method,
		credentials: 'include', // Automatically send httpOnly cookies
		headers: {
			'Content-Type': 'application/json',
			...(options?.importContext ? { 'X-Import-Context': '1' } : {})
		}
	};

	if (body !== undefined) {
		requestOptions.body = JSON.stringify(body);
	}

	return requestOptions;
}

function getFetchOptions(method: string, body?: unknown): RequestInit {
	return getFetchOptionsWithFlags(method, body);
}

let refreshAccessTokenPromise: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
	if (!browser) return false;
	if (!refreshAccessTokenPromise) {
		refreshAccessTokenPromise = fetch('/api/auth/refresh', {
			method: 'POST',
			credentials: 'include'
		})
			.then((response) => response.ok)
			.catch(() => false)
			.finally(() => {
				refreshAccessTokenPromise = null;
			});
	}

	return refreshAccessTokenPromise;
}

async function fetchWithAuthRetry(url: string, options: RequestInit, retryOnUnauthorized = true): Promise<Response> {
	let response = await fetch(url, options);

	if (response.status === 401 && retryOnUnauthorized && (await refreshAccessToken())) {
		response = await fetch(url, options);
	}

	// Our own write: flag cached reads at once instead of waiting for the
	// realtime hub to report it a moment later.
	if (response.ok && options.method && options.method !== 'GET') {
		markInventoryCachesStale();
	}

	return response;
}

/**
 * Handle API response
 */
async function handleResponse<T>(response: Response): Promise<T> {
	if (!response.ok) {
		const error = await response.json().catch(() => ({ error: 'An error occurred' }));
		throw new Error(
			await getApiErrorMessage(response, error.error || `Request failed with status ${response.status}`)
		);
	}
	return response.json();
}

/**
 * Inventory Items API
 */
type InventoryListResponse = {
	items: InventoryItem[];
	total: number;
	page: number;
	limit: number;
	pages: number;
};

/**
 * Stock moves when items are edited and when requests are picked up or
 * returned, so both topics mark the list stale. Entries are kept for an instant
 * repaint and revalidated on next use.
 */
const listCache = new QueryCache<InventoryListResponse>({
	topics: ['inventory_change', 'borrow_request_change', 'donation_change']
});

const categoriesCache = new QueryCache<{ categories: InventoryCategory[]; total: number }>({
	topics: ['inventory_change']
});

function markInventoryCachesStale(): void {
	listCache.markStale();
	categoriesCache.markStale();
}

export interface InventoryItemsListParams {
	includeArchived?: boolean;
	category?: string;
	status?: string;
	search?: string;
	page?: number;
	limit?: number;
	/** Days (YYYY-MM-DD) to compute per-date availability for. */
	dates?: string[];
}

function inventoryItemsListQuery(params?: InventoryItemsListParams): URLSearchParams {
	const queryParams = new URLSearchParams();
	if (params?.includeArchived) queryParams.set('includeArchived', 'true');
	if (params?.category) queryParams.set('category', params.category);
	if (params?.status) queryParams.set('status', params.status);
	if (params?.search) queryParams.set('search', params.search);
	if (params?.page) queryParams.set('page', params.page.toString());
	if (params?.limit) queryParams.set('limit', params.limit.toString());
	if (params?.dates && params.dates.length > 0) queryParams.set('dates', params.dates.join(','));
	return queryParams;
}

/** URL of the inventory items list read (no `_t` cache-buster). */
export function inventoryItemsListUrl(params?: InventoryItemsListParams): string {
	const query = inventoryItemsListQuery(params).toString();
	return `/api/inventory/items${query ? `?${query}` : ''}`;
}

/** URL of the inventory categories read (also its cache key). */
export function inventoryCategoriesUrl(params?: { includeArchived?: boolean; search?: string }): string {
	const queryParams = new URLSearchParams();
	if (params?.includeArchived) queryParams.set('includeArchived', 'true');
	if (params?.search) queryParams.set('search', params.search);

	const query = queryParams.toString();
	return `/api/inventory/categories${query ? `?${query}` : ''}`;
}

export const inventoryItemsAPI = {
	peekCachedList(params?: {
		includeArchived?: boolean;
		category?: string;
		status?: string;
		search?: string;
		page?: number;
		limit?: number;
		dates?: string[];
	}): { items: InventoryItem[]; total: number; page: number; limit: number; pages: number } | null {
		const key = JSON.stringify(params || {});
		return listCache.peek(key) ?? seeded<InventoryListResponse>(inventoryItemsListUrl(params));
	},

	listUrl: inventoryItemsListUrl,

	invalidateCache() {
		listCache.markStale();
	},
	/**
	 * Clear a recorded stock discrepancy after a physical recount, optionally
	 * correcting the on-hand quantity at the same time.
	 */
	async reconcileStock(
		id: string,
		input: { countedQuantity?: number; notes?: string } = {}
	): Promise<InventoryItem> {
		const response = await fetchWithAuthRetry(
			`/api/inventory/items/${id}/reconcile-stock`,
			getFetchOptions('POST', input)
		);
		const item = await handleResponse<InventoryItem>(response);
		listCache.markStale();
		return item;
	},

	/**
	 * Get all inventory items
	 */
	async getAll(params?: {
		includeArchived?: boolean;
		category?: string;
		status?: string;
		search?: string;
		page?: number;
		limit?: number;
		forceRefresh?: boolean;
		/** Days (YYYY-MM-DD) to compute per-date availability for. */
		dates?: string[];
	}): Promise<{ items: InventoryItem[]; total: number; page: number; limit: number; pages: number }> {
		console.log('[INVENTORY-API] 🌐 getAll called with params:', params);
		
		const queryParams = inventoryItemsListQuery(params);
		// Optional cache-bypass for force refresh (adds a timestamp query param)
		if (params?.forceRefresh) {
			const timestamp = String(Date.now());
			queryParams.set('_t', timestamp);
			console.log('[INVENTORY-API] 🔄 Force refresh enabled, adding timestamp:', timestamp);
		}

		const query = queryParams.toString();
		const url = `/api/inventory/items${query ? `?${query}` : ''}`;
		console.log('[INVENTORY-API] 📡 Fetching from URL:', url);

		const cacheKey = JSON.stringify({
			includeArchived: params?.includeArchived,
			category: params?.category,
			status: params?.status,
			search: params?.search,
			page: params?.page,
			limit: params?.limit,
			dates: params?.dates
		});
		
		return listCache.fetch(
			cacheKey,
			async () => {
				const response = await fetchWithAuthRetry(url, getFetchOptions('GET'));
				return handleResponse<InventoryListResponse>(response);
			},
			{ force: params?.forceRefresh }
		);
	},

	/**
	 * Get a single inventory item
	 */
	async getById(id: string): Promise<InventoryItem> {
		const response = await fetchWithAuthRetry(`/api/inventory/items/${id}`, getFetchOptions('GET'));

		return handleResponse(response);
	},

	/**
	 * Create a new inventory item
	 */
	async create(data: CreateItemRequest): Promise<InventoryItem> {
		const response = await fetchWithAuthRetry('/api/inventory/items', getFetchOptionsWithFlags('POST', data));

		return handleResponse(response);
	},

	async createForImport(data: CreateItemRequest): Promise<InventoryItem> {
		const response = await fetchWithAuthRetry('/api/inventory/items', getFetchOptionsWithFlags('POST', data, { importContext: true }));

		return handleResponse(response);
	},

	/**
	 * Bulk create inventory items
	 */
	async bulkCreate(data: BulkCreateItemsRequest): Promise<BulkCreateItemsResponse> {
		const response = await fetchWithAuthRetry(
			'/api/inventory/items/bulk',
			getFetchOptionsWithFlags('POST', data, { importContext: true })
		);

		return handleResponse(response);
	},

	/**
	 * Update an inventory item
	 */
	async update(id: string, data: UpdateItemRequest): Promise<InventoryItem> {
		const response = await fetchWithAuthRetry(`/api/inventory/items/${id}`, getFetchOptionsWithFlags('PATCH', data));

		return handleResponse(response);
	},

	/**
	 * Add (positive) or remove (negative) units. The server applies the change
	 * to the current count and records it in the stock ledger with the reason.
	 */
	async adjust(
		id: string,
		change: number,
		reason: string,
		type: 'adjustment' | 'confidential_out' | 'confidential_return' = 'adjustment',
		reference?: string
	): Promise<InventoryItem> {
		const response = await fetchWithAuthRetry(
			`/api/inventory/items/${id}/adjust`,
			getFetchOptionsWithFlags('POST', { change, reason, type, reference })
		);
		return handleResponse(response);
	},

	/** The item's stock card: every change to its count, newest first. */
	async movements(id: string, limit = 200): Promise<{ movements: StockMovement[] }> {
		const response = await fetchWithAuthRetry(`/api/inventory/items/${id}/movements?limit=${limit}`, getFetchOptions('GET'));
		return handleResponse(response);
	},

	/** Send units for repair, bring them back, or write them off. */
	async changeCondition(id: string, action: ConditionAction, units: number, reason: string): Promise<InventoryItem> {
		const response = await fetchWithAuthRetry(
			`/api/inventory/items/${id}/condition`,
			getFetchOptionsWithFlags("POST", { action, units, reason })
		);
		return handleResponse(response);
	},

	/** Stock movements across all items (newest first); `from` defaults to this month on the server. */
	async allMovements(params: { from?: string; to?: string; type?: string; itemId?: string; category?: string; limit?: number } = {}): Promise<{ from: string; to: string; types: Record<string, string>; movements: StockMovement[] }> {
		const q = new URLSearchParams();
		for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
		const response = await fetchWithAuthRetry(`/api/inventory/movements${q.toString() ? `?${q}` : ""}`, getFetchOptions("GET"));
		return handleResponse(response);
	},

	async updateForImport(id: string, data: UpdateItemRequest): Promise<InventoryItem> {
		const response = await fetchWithAuthRetry(`/api/inventory/items/${id}`, getFetchOptionsWithFlags('PATCH', data, { importContext: true }));

		return handleResponse(response);
	},

	/**
	 * Delete an inventory item (soft delete)
	 */
	async delete(id: string): Promise<{ success: boolean; message: string }> {
		const response = await fetchWithAuthRetry(`/api/inventory/items/${id}`, getFetchOptions('DELETE'));

		return handleResponse(response);
	},

	/**
	 * Delete multiple inventory items (bulk soft delete)
	 */
	async bulkDelete(ids: string[]): Promise<{ success: boolean; message: string; deleted?: number; skipped?: string[] }> {
		const response = await fetchWithAuthRetry(
			'/api/inventory/items/bulk-delete',
			getFetchOptions('DELETE', { ids: ids.map((id) => parseInt(id)) })
		);

		return handleResponse(response);
	},

	/**
	 * Get all active borrowers for inventory items
	 */
	async getAllBorrowers(): Promise<{
		borrowers: Array<{
			/** null for a walk-in (see source/reference). */
			borrow_request_id: number | null;
			source?: 'walk_in';
			reference?: string;
			item_id: number;
			item_name: string;
			item_specification: string;
			item_category: string;
			item_picture: string | null;
			quantity: number;
			due_date: string | null;
			borrow_date: string | null;
			status: string;
			student: { id: number; name: string; email: string } | null;
			instructor: { id: number; name: string; email: string } | null;
			class_code: { id: number; code: string; name: string } | null;
		}>;
	}> {
		const response = await fetchWithAuthRetry('/api/inventory/borrowers', getFetchOptions('GET'));

		return handleResponse(response);
	}
};

/**
 * Inventory Categories API
 */
export const inventoryCategoriesAPI = {
	/**
	 * Get all categories
	 */
	async getAll(params?: {
		includeArchived?: boolean;
		search?: string;
	}): Promise<{ categories: InventoryCategory[]; total: number }> {
		const url = inventoryCategoriesUrl(params);

		return categoriesCache.fetch(url, async () => {
			const response = await fetchWithAuthRetry(url, getFetchOptions('GET'));
			return handleResponse<{ categories: InventoryCategory[]; total: number }>(response);
		});
	},

	/** Cached categories (or their server-rendered seed), same params as `getAll`. */
	peekCached(params?: {
		includeArchived?: boolean;
		search?: string;
	}): { categories: InventoryCategory[]; total: number } | null {
		const url = inventoryCategoriesUrl(params);
		return (
			categoriesCache.peek(url) ??
			seeded<{ categories: InventoryCategory[]; total: number }>(url)
		);
	},

	listUrl: inventoryCategoriesUrl,

	/**
	 * Create a new category
	 */
	async create(data: CreateCategoryRequest): Promise<InventoryCategory> {
		const response = await fetchWithAuthRetry('/api/inventory/categories', getFetchOptions('POST', data));

		return handleResponse(response);
	},

	/**
	 * Update a category
	 */
	async update(id: string, data: UpdateCategoryRequest): Promise<InventoryCategory> {
		const response = await fetchWithAuthRetry(`/api/inventory/categories/${id}`, getFetchOptions('PATCH', data));

		return handleResponse(response);
	},

	/**
	 * Delete a category (soft delete)
	 */
	async delete(id: string): Promise<{ success: boolean; message: string }> {
		const response = await fetchWithAuthRetry(`/api/inventory/categories/${id}`, getFetchOptions('DELETE'));

		return handleResponse(response);
	}
};

/**
 * Upload an image for inventory item. With `purpose: 'deed'` the file is a
 * signed deed of donation, which may also be a PDF.
 */
export async function uploadInventoryImage(
	file: File,
	purpose?: 'deed'
): Promise<{ success: boolean; url: string; filename: string }> {
	if (!browser) {
		throw new Error('File upload only available in browser');
	}

	const formData = new FormData();
	formData.append('file', await shrinkPhoto(file));
	if (purpose) formData.append('purpose', purpose);
	const maxRetries = 4;
	let lastError: Error | null = null;

	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			const response = await fetchWithAuthRetry('/api/inventory/upload', {
				method: 'POST',
				credentials: 'include', // Automatically send httpOnly cookies
				body: formData
			}, true);

			if (!response.ok && (response.status === 429 || response.status >= 500) && attempt < maxRetries) {
				const retryAfterHeader = response.headers.get('retry-after');
				const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
				const backoffMs = Number.isFinite(retryAfterSeconds)
					? Math.max(500, retryAfterSeconds * 1000)
					: Math.min(8000, 500 * Math.pow(2, attempt));
				await new Promise((resolve) => setTimeout(resolve, backoffMs));
				continue;
			}

			return handleResponse(response);
		} catch (error) {
			lastError = error instanceof Error ? error : new Error('Image upload failed');
			if (attempt >= maxRetries) break;
			const backoffMs = Math.min(8000, 500 * Math.pow(2, attempt));
			await new Promise((resolve) => setTimeout(resolve, backoffMs));
		}
	}

	throw lastError ?? new Error('Image upload failed after retries');
}

// ─── required Items API ───────────────────────────────────────────────────────

export interface requiredItemsResponse {
	items: InventoryItem[];
	total: number;
	meta: {
		cached: boolean;
		timestamp: string;
	};
}

export interface BulkUpdaterequiredRequest {
	itemIds: string[];
	isrequired: boolean;
}

export interface BulkUpdaterequiredResponse {
	success: boolean;
	message: string;
	items: InventoryItem[];
	updatedCount: number;
}

/**
 * required Items API
 * For managing frequently requested items
 */
export const requiredItemsAPI = {
	/**
	 * Get all required items
	 */
	async getAll(): Promise<requiredItemsResponse> {
		const response = await fetch('/api/inventory/required', getFetchOptions('GET'));
		return handleResponse(response);
	},

	/**
	 * Bulk update required status for items
	 */
	async bulkUpdate(data: BulkUpdaterequiredRequest): Promise<BulkUpdaterequiredResponse> {
		const response = await fetch('/api/inventory/required', getFetchOptions('PATCH', data));
		return handleResponse(response);
	},

	/**
	 * Set item as required
	 */
	async setrequired(itemId: string): Promise<InventoryItem> {
		return inventoryItemsAPI.update(itemId, { isrequired: true });
	},

	/**
	 * Remove item from required
	 */
	async removerequired(itemId: string): Promise<InventoryItem> {
		return inventoryItemsAPI.update(itemId, { isrequired: false });
	}
};

// ─── Inventory Real-Time ──────────────────────────────────────────────────────

export type InventoryRealtimeAction =
	| 'item_created'
	| 'item_updated'
	| 'item_archived'
	| 'item_restored'
	| 'item_deleted'
	| 'category_created'
	| 'category_updated'
	| 'category_deleted';

export interface InventoryRealtimeEvent {
	/**
	 * Why this fired: 'change' means the server reported a real change,
	 * 'connect' means we re-read state after (re)connecting. Never notify the
	 * user on 'connect' — connections recycle constantly.
	 */
	reason?: RealtimeReason;
	action: InventoryRealtimeAction;
	entityType: 'item' | 'category';
	entityId: string;
	entityName: string;
	occurredAt: string;
}

/**
 * Subscribe to real-time inventory change events via Server-Sent Events.
 * Returns an unsubscribe function that closes the connection.
 * 
 * @param callback - Function to call when inventory changes
 * @param options - Optional configuration
 * @param options.onConnect - Called when SSE connection is established
 * @param options.onDisconnect - Called when SSE connection is lost
 * @param options.onError - Called when an error occurs
 */
export function subscribeToInventoryChanges(
	callback: (event: InventoryRealtimeEvent) => void,
	options?: {
		onConnect?: () => void;
		onDisconnect?: () => void;
		onError?: (error: Event | Error) => void;
	}
): () => void {
	// Delegates to the shared realtime hub: one multiplexed connection for the
	// whole page instead of one stream per domain. The callback also fires on
	// every (re)connect, so a reconnect gap cannot leave stale data on screen.
	options?.onConnect?.();

	// A reconnect is a defensive re-read, not news: it reports 'refresh', which
	// callers filtering on real item actions correctly ignore. Only an actual
	// change reports 'item_updated'.
	return subscribeToTopic('inventory_change', (reason) =>
		callback({
			action: reason === 'change' ? 'item_updated' : 'refresh',
			entityType: 'item',
			reason
		} as unknown as InventoryRealtimeEvent)
	);
}

/** Physical counts (count sheets): submit, review, approve or reject. */
export const stockCountsAPI = {
	async list(status?: string): Promise<{ counts: StockCountSummary[] }> {
		const q = status ? `?status=${encodeURIComponent(status)}` : "";
		const response = await fetchWithAuthRetry(`/api/inventory/counts${q}`, getFetchOptions("GET"));
		return handleResponse(response);
	},
	async get(id: string): Promise<StockCount> {
		const response = await fetchWithAuthRetry(`/api/inventory/counts/${id}`, getFetchOptions("GET"));
		return handleResponse(response);
	},
	async submit(lines: { itemId: string; counted: number; reason?: string }[], scopeLabel?: string, notes?: string): Promise<StockCount> {
		const response = await fetchWithAuthRetry(
			"/api/inventory/counts",
			getFetchOptionsWithFlags("POST", { lines: lines.map((l) => ({ ...l, itemId: Number(l.itemId) })), scopeLabel, notes })
		);
		return handleResponse(response);
	},
	async approve(id: string, note?: string): Promise<StockCount> {
		const response = await fetchWithAuthRetry(`/api/inventory/counts/${id}/approve`, getFetchOptionsWithFlags("POST", { note }));
		return handleResponse(response);
	},
	async reject(id: string, note: string): Promise<StockCount> {
		const response = await fetchWithAuthRetry(`/api/inventory/counts/${id}/reject`, getFetchOptionsWithFlags("POST", { note }));
		return handleResponse(response);
	}
};
