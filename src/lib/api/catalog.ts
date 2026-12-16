import type { InventoryItem, InventoryCategory } from './inventory';
import { getApiErrorMessage } from './session';
import { QueryCache } from './queryCache';
import { seeded } from '$lib/ssr/pageSeed';

/**
 * Catalog API - Professional catalog data management
 * Catalog types for unified data fetching
 */

export interface CatalogItem extends InventoryItem {
	categoryName?: string;
	isrequired?: boolean;
	isPlaceholder?: boolean;
}

export interface CatalogCategory extends InventoryCategory {}

export interface CatalogFilters {
	search?: string;
	category?: string;
	availability?: 'all' | 'available' | 'borrowed' | 'maintenance' | 'outofstock';
	required?: 'all' | 'required';
	sortBy?: 'name' | 'category' | 'availability' | 'recent' | 'updated';
	page?: number;
	limit?: number;
	/**
	 * Calendar days (YYYY-MM-DD) to compute per-date availability for. Each item
	 * comes back with an `availability` map keyed by these days.
	 */
	dates?: string[];
}

export interface CatalogResponse {
	categories: CatalogCategory[];
	items: CatalogItem[];
	total: number;
	page: number;
	limit: number;
	pages: number;
	summary: {
		totalItems: number;
		categoriesCount: number;
		filteredItemsCount?: number;
	};
	meta?: {
		userRole?: string;
		timestamp?: string;
		cached?: boolean;
	};
	error?: string;
	message?: string;
}

export interface CatalogError {
	error: string;
	message?: string;
	status?: number;
}

interface CatalogRequestOptions {
	forceRefresh?: boolean;
}

/**
 * The catalog is the largest payload in the app, so it is worth holding on to.
 * Availability moves with stock edits and with requests being picked up or
 * returned; either marks it stale, and it is revalidated on next use.
 */
const catalogCache = new QueryCache<CatalogResponse>({
	topics: ['inventory_change', 'borrow_request_change', 'donation_change'],
	maxEntries: 40
});

function buildCatalogQuery(filters: CatalogFilters = {}): string {
	const params = new URLSearchParams();

	if (filters.search) params.set('search', filters.search);
	if (filters.category) params.set('category', filters.category);
	if (filters.availability) params.set('availability', filters.availability);
	if (filters.required) params.set('required', filters.required);
	if (filters.sortBy) params.set('sortBy', filters.sortBy);
	if (filters.page) params.set('page', filters.page.toString());
	if (filters.limit) params.set('limit', filters.limit.toString());
	if (filters.dates && filters.dates.length > 0) params.set('dates', filters.dates.join(','));

	return params.toString();
}

/** URL of the catalog read (no `_t` cache-buster). */
export function catalogUrl(filters: CatalogFilters = {}): string {
	const query = buildCatalogQuery(filters);
	return `/api/inventory/catalog${query ? `?${query}` : ''}`;
}

/** Most items the server returns per catalog read (InventoryController::getCatalog). */
export const CATALOG_MAX_PAGE_SIZE = 200;

/** One response holding every item of several consecutive pages. */
function mergeCatalogPages(pages: CatalogResponse[]): CatalogResponse {
	const [first] = pages;
	const seen = new Set<string>();
	const items = pages
		.flatMap((p) => p.items)
		.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
	return { ...first, items, page: 1, pages: 1, limit: items.length };
}

function buildCatalogCacheKey(filters: CatalogFilters = {}): string {
	const query = buildCatalogQuery(filters);
	return query || 'default';
}

/** Search results are always read live, never served from the cache. */
function isSearch(filters: CatalogFilters): boolean {
	return !!filters.search && filters.search.trim() !== '';
}

/**
 * Fetch helper with automatic cookie credentials
 */
function getFetchOptions(method: string, body?: unknown): RequestInit {
	const options: RequestInit = {
		method,
		credentials: 'include', // Automatically send httpOnly cookies
		headers: {
			'Content-Type': 'application/json'
		}
	};

	if (body !== undefined) {
		options.body = JSON.stringify(body);
	}

	return options;
}

/**
 * Handle API response
 */
async function handleResponse<T>(response: Response): Promise<T> {
	const data = await response.json();

	if (!response.ok) {
		const error: CatalogError = data;
		throw new Error(
			await getApiErrorMessage(
				response,
				error.message || error.error || `Request failed with status ${response.status}`
			)
		);
	}

	return data;
}

/**
 * Catalog API client
 * Professional, industry-standard API for catalog data fetching
 */
export const catalogAPI = {
	/**
	 * Fetch catalog with categories and items
	 * Optimized for performance with caching
	 *
	 * @param filters - Filter, sort, and pagination options
	 * @returns Catalog data with categories and items
	 * @throws Error if request fails
	 *
	 * @example
	 * ```ts
	 * const catalog = await catalogAPI.getCatalog({
	 *   category: 'all',
	 *   availability: 'all',
	 *   sortBy: 'name',
	 *   page: 1,
	 *   limit: 50
	 * });
	 * ```
	 */
	async getCatalog(
		filters: CatalogFilters = {},
		options: CatalogRequestOptions = {}
	): Promise<CatalogResponse> {
		try {
			const query = buildCatalogQuery(filters);
			// Support forceRefresh by adding a cache-busting `_t` param when requested
			const url = `${catalogUrl(filters)}${options.forceRefresh ? `${query ? '&' : '?'}_t=${Date.now()}` : ''}`;
			const cacheKey = buildCatalogCacheKey(filters);

			return await catalogCache.fetch(
				cacheKey,
				async () => {
					const response = await fetch(url, getFetchOptions('GET'));
					return handleResponse<CatalogResponse>(response);
				},
				{ force: options.forceRefresh || isSearch(filters) }
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to fetch catalog';
			throw new Error(message);
		}
	},

	/**
	 * Return cached catalog response if present and fresh.
	 * Useful for instant render when revisiting the page.
	 */
	peekCachedCatalog(filters: CatalogFilters = {}): CatalogResponse | null {
		// Searches are never served from the cache, but the server-rendered seed
		// is the live read of exactly this URL.
		if (isSearch(filters)) return seeded<CatalogResponse>(catalogUrl(filters));
		return (
			catalogCache.peek(buildCatalogCacheKey(filters)) ??
			seeded<CatalogResponse>(catalogUrl(filters))
		);
	},

	/**
	 * The whole catalog for `filters`, all pages combined. The server returns at
	 * most CATALOG_MAX_PAGE_SIZE items per read, so a single large `limit` gets
	 * only the first page; callers that must know every item (e.g. to decide
	 * what a request can contain) use this instead. Each page is cached as usual.
	 */
	async getFullCatalog(
		filters: Omit<CatalogFilters, 'page' | 'limit'> = {},
		options: CatalogRequestOptions = {}
	): Promise<CatalogResponse> {
		const pageFilters = (page: number): CatalogFilters => ({
			...filters,
			page,
			limit: CATALOG_MAX_PAGE_SIZE
		});
		const first = await this.getCatalog(pageFilters(1), options);
		const rest = await Promise.all(
			Array.from({ length: Math.max(0, first.pages - 1) }, (_, i) =>
				this.getCatalog(pageFilters(i + 2), options)
			)
		);
		return mergeCatalogPages([first, ...rest]);
	},

	/** Instant counterpart of `getFullCatalog`: only when every page is known. */
	peekFullCatalog(filters: Omit<CatalogFilters, 'page' | 'limit'> = {}): CatalogResponse | null {
		const pageFilters = (page: number): CatalogFilters => ({
			...filters,
			page,
			limit: CATALOG_MAX_PAGE_SIZE
		});
		const first = this.peekCachedCatalog(pageFilters(1));
		if (!first) return null;
		const pages = [first];
		for (let page = 2; page <= first.pages; page++) {
			const next = this.peekCachedCatalog(pageFilters(page));
			if (!next) return null;
			pages.push(next);
		}
		return mergeCatalogPages(pages);
	},

	catalogUrl,

	invalidateCache(): void {
		catalogCache.markStale();
	},

	/**
	 * Invalidate all client-side catalog cache entries.
	 */
	invalidateCatalogCache(): void {
		this.invalidateCache();
	},

	/**
	 * Get categories only (lightweight operation)
	 * Useful for populating filter dropdowns
	 */
	async getCategories(): Promise<CatalogCategory[]> {
		try {
			const response = await fetch('/api/inventory/categories', getFetchOptions('GET'));
			const data = await handleResponse<{ categories: CatalogCategory[] }>(response);
			return data.categories;
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to fetch categories';
			throw new Error(message);
		}
	},

	/**
	 * Get items only (lightweight operation)
	 * Useful for list view or pagination
	 */
	async getItems(filters: Omit<CatalogFilters, 'category'> & { category?: string } = {}): Promise<{
		items: CatalogItem[];
		total: number;
		page: number;
		limit: number;
		pages: number;
	}> {
		try {
			const params = new URLSearchParams();

			if (filters.search) params.set('search', filters.search);
			if (filters.category) params.set('category', filters.category);
			if (filters.availability) params.set('availability', filters.availability);
			if (filters.required) params.set('required', filters.required);
			if (filters.sortBy) params.set('sortBy', filters.sortBy);
			if (filters.page) params.set('page', filters.page.toString());
			if (filters.limit) params.set('limit', filters.limit.toString());

			const query = params.toString();
			const url = `/api/inventory/items${query ? `?${query}` : ''}`;

			const response = await fetch(url, getFetchOptions('GET'));
			return handleResponse<{
				items: CatalogItem[];
				total: number;
				page: number;
				limit: number;
				pages: number;
			}>(response);
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to fetch items';
			throw new Error(message);
		}
	},

	/**
	 * Update an inventory item
	 * Professional API for updating catalog items with validation
	 *
	 * @param itemId - The ID of the item to update
	 * @param updates - The fields to update
	 * @returns Updated item data
	 * @throws Error if request fails or validation errors occur
	 *
	 * @example
	 * ```ts
	 * await catalogAPI.updateItem('item-123', {
	 *   name: 'Updated Name',
	 *   categoryId: 'cat-456',
	 *   quantity: 10
	 * });
	 * ```
	 */
	async updateItem(
		itemId: string,
		updates: {
			name?: string;
			categoryId?: string;
			specification?: string;
			description?: string;
			quantity?: number;
			eomCount?: number;
		}
	): Promise<CatalogItem> {
		try {
			const response = await fetch(
				`/api/inventory/items/${itemId}`,
				getFetchOptions('PATCH', updates)
			);
			const data = await handleResponse<{ item: CatalogItem }>(response);

			// Invalidate cache after successful update
			this.invalidateCache();

			return data.item;
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to update item';
			throw new Error(message);
		}
	}
};

// Force TypeScript reload
