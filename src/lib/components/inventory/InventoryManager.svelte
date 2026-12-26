<script lang="ts">
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import { formatSpecification } from "$lib/utils/specification";
	/**
	 * The inventory page for every staff role. What each role may do follows
	 * the server's rules: custodian, admin and superadmin manage stock and
	 * items; the instructor can look, search, export and see who has what.
	 */
	type InventoryRole = 'custodian' | 'superadmin' | 'admin' | 'instructor';
	let { role }: { role: InventoryRole } = $props();
	const canManage = $derived(role === 'custodian' || role === 'superadmin' || role === 'admin');
	// Physical counts: the roles that manage submit and approve.
	const canSeeCounts = $derived(canManage);
	import { page } from '$app/stores';
	import { goto, afterNavigate } from '$app/navigation';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { browser } from '$app/environment';
	import type { InventoryItem, InventoryCategory } from '$lib/api/inventory';
	import type { Drill } from '$lib/components/inventory/EquipmentPanel.svelte';
	import InventoryStatPanel, { type StatKind } from '$lib/components/inventory/InventoryStatPanel.svelte';
	import EquipmentPanel from '$lib/components/inventory/EquipmentPanel.svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import StockCountPanel from '$lib/components/inventory/StockCountPanel.svelte';
	import {
		inventoryItemsAPI,
		inventoryCategoriesAPI,
		uploadInventoryImage,
		subscribeToInventoryChanges
	} from '$lib/api/inventory';
	import { donationsAPI } from '$lib/api/donations';
	import { toastStore } from '$lib/stores/toast';
	import { MAX_PHOTO_BYTES } from '$lib/utils/shrinkPhoto';
	import { confirmStore } from '$lib/stores/confirm';
	import { inventoryStore } from '$lib/stores/inventory';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';
	import InventorySkeletonLoader from '$lib/components/ui/InventorySkeletonLoader.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import {
		Package,
		FolderTree,
		AlertTriangle,
		Star,
		Archive,
		Trash2,
		Edit,
		Sliders,
		Download,
		Upload,
		Plus,
		Search,
		Clock,
		ChevronLeft,
		ChevronRight,
		TriangleAlert,
		Tag,
		Pencil,
		Camera,
		Check,
		Loader2,
		FileSpreadsheet,
		FileText,
		List
	} from 'lucide-svelte';
	import { formatDate } from '$lib/utils/dates';
	import '$lib/styles/redesign.css';
	import ActionMenu from '$lib/components/ui/ActionMenu.svelte';
	import ExportModal from '$lib/components/custodian/ExportModal.svelte';
	import { exportInventoryWorkbook } from '$lib/utils/inventoryExport';
	import ItemBorrowersModal from '$lib/components/ui/ItemBorrowersModal.svelte';

	type Tab = 'all-items' | 'required-items' | 'categories' | 'counts';

	// Where the user was on this page last time (tab, filters, search, sort,
	// page number, availability date); empty on a fresh load.
	const saved = recallView<{
		activeTab: Tab;
		requiredFilter: 'all' | 'required' | 'regular';
		statusFilter: string;
		availabilityDate: string;
		selectedCategory: InventoryCategory | null;
		sortOrder: string;
		query: string;
		currentPage: number;
	}>();

	let activeTab = $state<Tab>(saved.activeTab ?? 'all-items');
	let selectedIds = $state<string[]>([]);
	let requiredFilter = $state<'all' | 'required' | 'regular'>(saved.requiredFilter ?? 'all');
	let statusFilter = $state(saved.statusFilter ?? 'all');
	let showAddItemModal = $state(false);
	let showBorrowersModal = $state(false);
	let selectedBorrowersItem = $state<InventoryItem | null>(null);

	function openBorrowersModal(item: InventoryItem) {
		selectedBorrowersItem = item;
		showBorrowersModal = true;
	}

	// Stock adjustment modal states
	let showAdjustStockModal = $state(false);
	let adjustingItem = $state<InventoryItem | null>(null);
	let adjustmentType = $state<'add' | 'subtract'>('add');
	let adjustmentQuantity = $state<number>(1);
	let adjustmentReason = $state<string>('');
	let adjustStockLoading = $state(false);

	// Export modal state
	let showExportModal = $state(false);
	let isExporting = $state(false);
	let exportAbortController = $state<AbortController | null>(null);

	// Check for cached data before mounting to avoid unnecessary loading states
	const cachedStore = browser ? get(inventoryStore) : null;
	const hasCachedData =
		// Stale data still paints instantly; onMount revalidates it in the background.
		// A remembered availability date needs that day's figures, which the store
		// may not carry; the dated list cache is peeked instead.
		!!cachedStore &&
		cachedStore.items.length > 0 &&
		hasDateFigures(cachedStore.items, saved.availabilityDate ?? '');

	// First render (server + hydration): without store data, start from the cached
	// or server-rendered first list page and categories, with the same params the
	// onMount load uses (page 1, limit INVENTORY_FETCH_PAGE_SIZE = 500), so the
	// first HTML shows the inventory instead of skeletons.
	const peekedList = hasCachedData
		? null
		: inventoryItemsAPI.peekCachedList({
				includeArchived: true,
				page: 1,
				limit: 500,
				dates: saved.availabilityDate ? [saved.availabilityDate] : undefined
			});
	const peekedCategories = hasCachedData
		? null
		: inventoryCategoriesAPI.peekCached({ includeArchived: true });

	// Data from store with client-side caching
	let items = $state<InventoryItem[]>(
		hasCachedData ? cachedStore!.items : (peekedList?.items ?? [])
	);

	// Most recent time any inventory item was updated — surfaced in the header so
	// staff can see how fresh the data is ("the last time it updated").
	// The newest stock-ledger entry: the last time any count actually changed
	// (an edit to a description or picture does not count). Re-read whenever
	// the list changes, which is when a stock change arrives live.
	let lastStockChange = $state<Date | null>(null);
	$effect(() => {
		void items;
		inventoryItemsAPI
			.allMovements({ from: "2000-01-01", limit: 1 })
			.then((r) => {
				const at = r.movements[0]?.createdAt;
				lastStockChange = at ? new Date(at) : null;
			})
			.catch(() => {});
	});
	// Before the ledger has any entries (a fresh deploy), fall back to the
	// newest item edit so the badge never just disappears.
	const lastInventoryUpdate = $derived.by(() => {
		if (lastStockChange) return lastStockChange;
		let max = 0;
		for (const it of items) {
			const t = new Date(it.updatedAt).getTime();
			if (!Number.isNaN(t) && t > max) max = t;
		}
		return max ? new Date(max) : null;
	});
	function formatLastUpdated(d: Date | null): string {
		if (!d) return 'No equipment changes yet';
		const mins = Math.floor((Date.now() - d.getTime()) / 60000);
		if (mins < 1) return 'Last change just now';
		if (mins < 60) return `Last change ${mins} minute${mins === 1 ? '' : 's'} ago`;
		const hrs = Math.floor(mins / 60);
		if (hrs < 24) return `Last change ${hrs} hour${hrs === 1 ? '' : 's'} ago`;
		const days = Math.floor(hrs / 24);
		if (days < 7) return `Last change ${days} day${days === 1 ? '' : 's'} ago`;
		return `Last change ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
	}
	let categories = $state<InventoryCategory[]>(
		hasCachedData ? cachedStore!.categories : (peekedCategories?.categories ?? [])
	);
	let loading = $state(false); // Only show skeleton if no cached data
	let uploadingImage = $state(false);
	let initialLoadComplete = $state(true); // Mark as complete if we have cached data

	let cardsLoading = $state(!hasCachedData && !peekedList);
	let itemsTabLoading = $state(!hasCachedData && !peekedList);
	let categoriesTabLoading = $state(!hasCachedData && !peekedCategories);
	let inFlightLoadId = 0;
	let firstPageResponse: any = null;

	// Shelf stock answers "what is here now", not "what is free on Thursday".
	// Picking a day re-reads the list with per-date figures attached.
	let availabilityDate = $state(saved.availabilityDate ?? '');

	// Whether a list carries the per-date figures for `date` (always, with no date).
	function hasDateFigures(list: InventoryItem[], date: string): boolean {
		return !date || list.some((item) => item.availability?.[date] !== undefined);
	}

	// The store keeps one copy of the list: it stands in for this view only while
	// valid and carrying the selected day's figures (a remembered date is loaded
	// through the dated list cache rather than by wiping caches).
	function storeServesView(): boolean {
		return (
			inventoryStore.isItemsCacheValid() &&
			hasDateFigures(get(inventoryStore).items, availabilityDate)
		);
	}

	function freeOnSelectedDate(item: InventoryItem): number | null {
		if (!availabilityDate) return null;
		return item.availability?.[availabilityDate]?.free ?? null;
	}

	function delayedOnSelectedDate(item: InventoryItem): number {
		if (!availabilityDate) return 0;
		return item.availability?.[availabilityDate]?.delayed ?? 0;
	}

	async function applyAvailabilityDate(value: string): Promise<void> {
		availabilityDate = value;
		inventoryStore.invalidateAll();
		inventoryItemsAPI.invalidateCache();
		await loadInventoryProgressive(true);
	}

	async function fetchItemsPage(page: number, forceRefresh: boolean) {
		const cacheValid = storeServesView();
		if (!forceRefresh && cacheValid && page === 1) {
			const storeData = get(inventoryStore);
			items = storeData.items;
			firstPageResponse = {
				items: storeData.items,
				total: storeData.items.length,
				page: 1,
				limit: INVENTORY_FETCH_PAGE_SIZE,
				pages: 1
			};
			return firstPageResponse;
		}

		const response = await inventoryItemsAPI.getAll({
			page,
			limit: INVENTORY_FETCH_PAGE_SIZE,
			includeArchived: true,
			forceRefresh,
			dates: availabilityDate ? [availabilityDate] : undefined
		});

		if (page === 1) {
			firstPageResponse = response;
			items = response.items;
		} else {
			const existingIds = new Set(items.map((i) => i.id));
			const newItems = response.items.filter((i) => !existingIds.has(i.id));
			items = [...items, ...newItems];
		}

		inventoryStore.setItems(items);
		return response;
	}

	async function loadInventoryProgressive(shouldForceRefresh: boolean) {
		const loadId = ++inFlightLoadId;
		// Read before page 1 lands: afterwards the store looks valid even when it
		// did not serve this view, and the remaining pages would be skipped.
		const servedFromStore = !shouldForceRefresh && storeServesView();
		try {
			// Step 1: Load the cards (categories + page 1 items)
			await Promise.allSettled([
				loadCategories(shouldForceRefresh),
				fetchItemsPage(1, shouldForceRefresh)
			]);

			if (loadId !== inFlightLoadId) return;
			cardsLoading = false;

			// Step 2: Load/display the items tab
			itemsTabLoading = false;

			// Step 3: Load/display the categories tab
			categoriesTabLoading = false;

			// Load the remaining pages of items sequentially in the background
			const totalPagesCount = firstPageResponse?.pages ?? 1;
			if (totalPagesCount > 1 && !servedFromStore) {
				for (let p = 2; p <= totalPagesCount; p++) {
					if (loadId !== inFlightLoadId) return;
					await fetchItemsPage(p, shouldForceRefresh);
				}
			}
		} catch (err) {
			console.error('[INVENTORY-SSE] Progressive load error:', err);
		} finally {
			if (loadId === inFlightLoadId) {
				loading = false;
				initialLoadComplete = true;
				cardsLoading = false;
				itemsTabLoading = false;
				categoriesTabLoading = false;
			}
		}
	}

	// Real-time refresh state
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	let refreshInFlight = $state(false);
	let pendingRefresh = $state(false);
	let lastEventReceived = $state<string | null>(null);
	let lastRefreshTime = $state<string | null>(null);

	/** Storage and ordering fields of the item form, empty. */
	function emptyDetails() {
		return { reorderLevel: null as number | null, location: '', unit: '', itemCode: '', acquiredAt: '', supplier: '' };
	}

	// Form state for adding new item
	let newItem = $state({
		name: '',
		category: '',
		categoryId: '',
		specification: '',
		toolsOrEquipment: '',
		picture: '',
		pictureFile: null as File | null,
		quantity: 0,
		eomCount: 0,
		isrequired: false,
		maxQuantityPerRequest: undefined as number | undefined,
		...emptyDetails()
	});

	// Editing mode
	let editingItemId = $state<string | null>(null);

	// Import modal state
	let showImportModal = $state(false);
	let importFile = $state<File | null>(null);
	let importPreviewData = $state<any[]>([]);
	let importErrors = $state<string[]>([]);
	let importing = $state(false);
	let importStep = $state<'upload' | 'preview' | 'complete'>('upload');
	let importImageFiles = $state<Map<string, File>>(new Map());
	let importAmbiguousImageNames = $state<Set<string>>(new Set());
	let importProgress = $state({ current: 0, total: 0, message: '' });
	let isDraggingOver = $state(false);

	let selectedImportFields = $state({
		name: true,
		category: true,
		specification: true,
		toolsOrEquipment: true,
		quantity: true,     // Current Count
		eomCount: true,
		variance: true,     // Variance
		donations: true,
		picture: true       // Image
	});

	function toggleAllImportFields(val: boolean) {
		selectedImportFields.name = val;
		selectedImportFields.category = val;
		selectedImportFields.specification = val;
		selectedImportFields.toolsOrEquipment = val;
		selectedImportFields.quantity = val;
		selectedImportFields.eomCount = val;
		selectedImportFields.variance = val;
		selectedImportFields.donations = val;
		selectedImportFields.picture = val;
	}

	let processedImportPreviewData = $derived.by(() => {
		return importPreviewData.map((item) => {
			const isSelected = item._selected !== false;
			if (!item._valid) return { ...item, _selected: isSelected };

			if (!isSelected) {
				return {
					...item,
					_selected: false,
					_importAction: 'skip',
					_changedFields: []
				};
			}

			if (item._importAction === 'create') return { ...item, _selected: true };

			// Recalculate action and changed fields based on user toggles
			const newChangedFields: string[] = [];
			
			if (selectedImportFields.category && item._provided.category) {
				const existing = items.find(existingItem => existingItem.id === item._existingItemId);
				if (existing && normalizeKeyPart(existing.category) !== normalizeKeyPart(item.category)) {
					newChangedFields.push('category');
				}
			}
			if (selectedImportFields.toolsOrEquipment && item._provided.toolsOrEquipment) {
				const existing = items.find(existingItem => existingItem.id === item._existingItemId);
				if (existing && normalizeKeyPart(existing.toolsOrEquipment || '') !== normalizeKeyPart(item.toolsOrEquipment || '')) {
					newChangedFields.push('tools/equipment');
				}
			}
			if (selectedImportFields.quantity && item._provided.quantity) {
				const existing = items.find(existingItem => existingItem.id === item._existingItemId);
				if (existing && (existing.quantity ?? 0) !== item.quantity) {
					newChangedFields.push('quantity');
				}
			}
			if (selectedImportFields.eomCount && item._provided.eomCount) {
				const existing = items.find(existingItem => existingItem.id === item._existingItemId);
				if (existing && (existing.eomCount ?? 0) !== item.eomCount) {
					newChangedFields.push('eomCount');
				}
			}
			if (selectedImportFields.donations && item._provided.donations) {
				const existing = items.find(existingItem => existingItem.id === item._existingItemId);
				if (existing && (existing.donations ?? 0) !== item.donations) {
					newChangedFields.push('donations');
				}
			}
			if (selectedImportFields.picture && item._hasImage) {
				const existing = items.find(existingItem => existingItem.id === item._existingItemId);
				if (existing) {
					if (item._imageSource === 'url') {
						if ((existing.picture || '') !== item._pictureRef) {
							newChangedFields.push('picture');
						}
					} else {
						newChangedFields.push('picture');
					}
				}
			}

			const existing = items.find(existingItem => existingItem.id === item._existingItemId);
			if (existing && existing.archived) {
				newChangedFields.push('archived->active');
			}

			const action = newChangedFields.length > 0 ? 'update' : 'no-change';
			return {
				...item,
				_selected: true,
				_importAction: action,
				_changedFields: newChangedFields
			};
		});
	});

	let allRowsSelected = $derived(
		importPreviewData.length > 0 && importPreviewData.every((i) => i._selected !== false)
	);

	function toggleAllRows(e: Event) {
		const checked = (e.target as HTMLInputElement).checked;
		for (const item of importPreviewData) {
			item._selected = checked;
		}
	}

	$effect(() => {
		if (showImportModal) {
			toggleAllImportFields(true);
		}
	});
	let importPreviewImageUrl = $state<string | null>(null); // lightbox for import preview
	let importPreviewImageName = $state<string>('');
	let showFormatGuide = $state(false); // collapsible format guide
	const INVENTORY_FETCH_PAGE_SIZE = 500;
	const IMPORT_BATCH_SIZE = 100;
	const IMPORT_UPDATE_CONCURRENCY = 6;
	const IMPORT_PARSE_YIELD_EVERY = 150;
	const IMPORT_RECOMMENDED_FILE_SIZE_BYTES = 25 * 1024 * 1024;
	const IMPORT_RECOMMENDED_FILE_SIZE_LABEL = '25 MB';
	const IMPORT_HARD_FILE_SIZE_BYTES = 512 * 1024 * 1024;
	const IMPORT_HARD_FILE_SIZE_LABEL = '512 MB';
	let importSessionId = 0;

	// Load data on component mount
	onMount(() => {


		console.log('[INVENTORY-SSE]  Component mounted, loading data...');
		console.log('[INVENTORY-SSE]  Has cached data:', hasCachedData);

		// Check if we should force refresh based on navigation
		const shouldForceRefresh = !inventoryStore.isItemsCacheValid();

		if (shouldForceRefresh) {
			console.log('[INVENTORY-SSE]  Cache invalid, forcing refresh');
			inventoryStore.invalidateAll();
		} else {
			console.log('[INVENTORY-SSE]  Cache valid, using cached data');
		}

		// Load data using progressive loading flow
		loadInventoryProgressive(shouldForceRefresh);

		// Keyboard event handler for Escape key
		const handleKeydown = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && showFullImage) {
				closeFullImage();
			}
			if (e.key === 'Escape' && openDropdownId) {
				closeDropdown();
			}
			if (e.key === 'Escape' && showAddItemModal) {
				closeAddItemModal();
			}
		};

		// Click handler to close dropdown when clicking outside
		const handleClickOutside = (e: MouseEvent) => {
			if (openDropdownId) {
				const target = e.target as HTMLElement;
				if (!target.closest('.relative')) {
					closeDropdown();
				}
			}
		};

		window.addEventListener('keydown', handleKeydown);
		document.addEventListener('click', handleClickOutside);
		return () => {
			window.removeEventListener('keydown', handleKeydown);
			document.removeEventListener('click', handleClickOutside);
		};
	});



	/**
	 * Refresh inventory data (debounced, prevents concurrent refreshes)
	 * Industry-standard pattern used by Shopify, Stripe, etc.
	 */
	async function refreshInventory(): Promise<void> {
		console.log('[INVENTORY-SSE] 🔄 refreshInventory called, refreshInFlight:', refreshInFlight);
		console.log('[INVENTORY-SSE] 📊 Current items count BEFORE refresh:', items.length);

		if (refreshInFlight) {
			console.log('[INVENTORY-SSE] ⏸️ Already refreshing, setting pendingRefresh=true');
			pendingRefresh = true;
			return;
		}

		refreshInFlight = true;
		try {
			console.log('[INVENTORY-SSE] 🗑️ Invalidating cache...');
			// Invalidate store cache to force fresh data
			inventoryStore.invalidateAll();

			const stats = inventoryStore.getStats();
			console.log('[INVENTORY-SSE] 📊 Cache stats after invalidation:', stats);

			console.log('[INVENTORY-SSE] 📥 Fetching fresh data from API (bypassing all caches)...');

			// Fetch fresh data directly without using cache
			const freshItems = await fetchAllInventoryItems(true, true);
			const categoriesResponse = await inventoryCategoriesAPI.getAll({ includeArchived: true });

			console.log('[INVENTORY-SSE] ✅ Fresh data received from API');
			console.log('[INVENTORY-SSE] 📦 Fresh items count:', freshItems.length);
			console.log('[INVENTORY-SSE] 📦 Current items count BEFORE assignment:', items.length);

			// Update reactive state immediately
			// This triggers Svelte's reactivity system
			items = freshItems;
			categories = categoriesResponse.categories;

			console.log('[INVENTORY-SSE] 📦 Current items count AFTER assignment:', items.length);

			// Update cache with fresh data
			inventoryStore.setItems(freshItems);
			inventoryStore.setCategories(categoriesResponse.categories);

			// Update last refresh time
			lastRefreshTime = new Date().toLocaleTimeString();

			console.log('[INVENTORY-SSE] ✅ Reactive state and cache updated');
			if (items.length > 0) {
				const firstItem = items[0];
				console.log('[INVENTORY-SSE] 📦 First item details:', {
					name: firstItem.name,
					quantity: firstItem.quantity,
					donations: firstItem.donations,
					currentCount: firstItem.currentCount,
					id: firstItem.id
				});
			}

			// Force a small delay to ensure reactivity propagates
			await new Promise((resolve) => setTimeout(resolve, 50));
			console.log('[INVENTORY-SSE] ✅ Reactivity propagation complete');
		} catch (error) {
			console.error('[INVENTORY-SSE] ❌ Failed to refresh inventory:', error);
		} finally {
			refreshInFlight = false;
			if (pendingRefresh) {
				console.log('[INVENTORY-SSE] 🔁 Pending refresh detected, running again...');
				pendingRefresh = false;
				await refreshInventory();
			}
		}
	}

	/**
	 * Optimistically update a single item without refetching all data
	 * This provides instant UI updates without loading states
	 */
	async function updateSingleItem(itemId: string): Promise<void> {
		console.log('[INVENTORY-SSE] 🎯 Updating single item:', itemId);

		try {
			// Fetch just the updated item
			const updatedItem = await inventoryItemsAPI.getById(itemId);
			if (!updatedItem) {
				console.warn('[INVENTORY-SSE] ⚠️ Item not found:', itemId);
				return;
			}
			console.log('[INVENTORY-SSE] ✅ Fetched updated item:', updatedItem.name);

			// Find and update the item in the array
			const index = items.findIndex((item) => item.id === itemId);
			if (index !== -1) {
				console.log('[INVENTORY-SSE] 📝 Updating item at index:', index);
				console.log('[INVENTORY-SSE] 📊 Old values:', {
					quantity: items[index].quantity,
					donations: items[index].donations,
					currentCount: items[index].currentCount
				});
				console.log('[INVENTORY-SSE] 📊 New values:', {
					quantity: updatedItem.quantity,
					donations: updatedItem.donations,
					currentCount: updatedItem.currentCount
				});

				// Create new array with updated item to trigger reactivity
				items = [...items.slice(0, index), updatedItem, ...items.slice(index + 1)];

				// Update cache
				inventoryStore.setItems(items);

				console.log('[INVENTORY-SSE] ✅ Equipment saved');
			} else {
				console.log('[INVENTORY-SSE] ⚠️ Item not found in current list, doing full refresh');
				// Item not found (might be new), do full refresh
				await refreshInventory();
			}
		} catch (error) {
			console.error('[INVENTORY-SSE] ❌ Failed to update single item:', error);
			// Fallback to full refresh on error
			await refreshInventory();
		}
	}

	/**
	 * Schedule a debounced refresh (250ms delay)
	 * Prevents excessive API calls when multiple events arrive quickly
	 */
	function scheduleRefresh(): void {
		console.log('[INVENTORY-SSE] ⏱️ Scheduling refresh (250ms debounce)...');
		if (refreshTimer !== null) {
			console.log('[INVENTORY-SSE] ⏱️ Clearing existing refresh timer');
			clearTimeout(refreshTimer);
		}
		refreshTimer = setTimeout(() => {
			console.log('[INVENTORY-SSE] ⏱️ Debounce timer fired, calling refreshInventory()');
			refreshTimer = null;
			refreshInventory();
		}, 250);
	}

	// ─── TEST FUNCTIONS (for debugging) ───────────────────────────────────────

	/**
	 * Test function: Manually trigger a refresh
	 * Usage in browser console: window.testInventoryRefresh()
	 */
	function testInventoryRefresh() {
		console.log('[TEST] 🧪 Manual refresh triggered');
		refreshInventory();
	}

	/**
	 * Test function: Check current inventory state
	 * Usage in browser console: window.testInventoryState()
	 */
	function testInventoryState() {
		console.log('[TEST] 📊 Current inventory state:');
		console.log('[TEST] Items count:', items.length);
		console.log('[TEST] Categories count:', categories.length);
		console.log('[TEST] Loading:', loading);
		console.log('[TEST] RefreshInFlight:', refreshInFlight);
		console.log('[TEST] PendingRefresh:', pendingRefresh);
		console.log('[TEST] Cache stats:', inventoryStore.getStats());
		if (items.length > 0) {
			console.log(
				'[TEST] First 3 items:',
				items.slice(0, 3).map((i) => ({
					name: i.name,
					quantity: i.quantity,
					donations: i.donations,
					currentCount: i.currentCount
				}))
			);
		}
	}

	/**
	 * Test function: Force invalidate cache
	 * Usage in browser console: window.testInvalidateCache()
	 */
	function testInvalidateCache() {
		console.log('[TEST] 🗑️ Manually invalidating cache');
		inventoryStore.invalidateAll();
		console.log('[TEST] Cache stats after invalidation:', inventoryStore.getStats());
	}

	/**
	 * Test function: Test single item update
	 * Usage in browser console: window.testUpdateItem('ITEM_ID')
	 */
	function testUpdateItem(itemId: string) {
		console.log('[TEST] 🎯 Testing single item update for:', itemId);
		updateSingleItem(itemId);
	}

	// Expose test functions to window for debugging
	if (typeof window !== 'undefined') {
		(window as any).testInventoryRefresh = testInventoryRefresh;
		(window as any).testInventoryState = testInventoryState;
		(window as any).testInvalidateCache = testInvalidateCache;
		(window as any).testUpdateItem = testUpdateItem;
	}

	// Real-time inventory updates via SSE
	onMount(() => {
		console.log('[INVENTORY-SSE] 🚀 Setting up SSE subscriptions...');

		const unsub = subscribeToInventoryChanges(
			(event) => {
				const timestamp = new Date().toLocaleTimeString();
				lastEventReceived = `Inventory: ${event.action} at ${timestamp}`;
				console.log('[INVENTORY-SSE] 📡 Inventory change event received:', event);
				console.log('[INVENTORY-SSE] 📡 Event details:', {
					action: event.action,
					entityType: event.entityType,
					entityId: event.entityId,
					entityName: event.entityName,
					occurredAt: event.occurredAt
				});

				// For item updates, do optimistic single-item update
				if (
					event.entityType === 'item' &&
					!!event.entityId &&
					(event.action === 'item_updated' || event.action === 'item_created')
				) {
					console.log('[INVENTORY-SSE] 🎯 Performing optimistic single-item update');
					updateSingleItem(event.entityId);
				} else {
					// For other actions (delete, archive, category changes), do full refresh
					console.log('[INVENTORY-SSE] 🔄 Performing full refresh for action:', event.action);
					scheduleRefresh();
				}
			},
			{
				onConnect: () => {
					console.log('[INVENTORY-SSE] ✅ Inventory SSE connected');
				},
				onDisconnect: () => {
					console.log('[INVENTORY-SSE] ⚠️ Inventory SSE disconnected');
				},
				onError: (error) => {
					console.error('[INVENTORY-SSE] ❌ Inventory SSE error:', error);
				}
			}
		);

		// Also listen to donation stream to cover cases where donation events
		// are published on the donation channel before/alongside inventory channel.
		const unsubDonations = donationsAPI.subscribeToChanges(() => {
			const timestamp = new Date().toLocaleTimeString();
			lastEventReceived = `Donation at ${timestamp}`;
			console.log('[INVENTORY-SSE] 📡 Donation change event received (donations stream)');
			console.log('[INVENTORY-SSE] 📡 Triggering inventory refresh from donation event');
			// Donations don't include item ID, so we need to do full refresh
			scheduleRefresh();
		});

		console.log('[INVENTORY-SSE] ✅ SSE subscriptions established');
		console.log('[INVENTORY-SSE] 📊 Subscription functions:', {
			inventoryUnsub: typeof unsub,
			donationsUnsub: typeof unsubDonations
		});

		return () => {
			console.log('[INVENTORY-SSE] 🛑 Cleaning up SSE subscriptions');
			unsub();
			try {
				unsubDonations();
			} catch {}
			if (refreshTimer !== null) clearTimeout(refreshTimer);
		};
	});

	function delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}

	async function yieldToMainThread(): Promise<void> {
		await new Promise<void>((resolve) => setTimeout(resolve, 0));
	}

	async function runWithConcurrency<T>(
		entries: T[],
		concurrency: number,
		handler: (entry: T, index: number) => Promise<void>
	): Promise<void> {
		if (entries.length === 0) return;
		let nextIndex = 0;
		const workerCount = Math.max(1, Math.min(concurrency, entries.length));
		const workers = Array.from({ length: workerCount }, async () => {
			while (true) {
				const current = nextIndex;
				nextIndex += 1;
				if (current >= entries.length) break;
				await handler(entries[current], current);
			}
		});
		await Promise.all(workers);
	}

	function normalizeKeyPart(value: string | undefined | null): string {
		return (value || '').toLowerCase().trim();
	}

	function getItemCompositeKey(name: string, specification: string | undefined | null): string {
		return `${normalizeKeyPart(name)}|${normalizeKeyPart(specification)}`;
	}

	function getCurrentCount(quantity: number, donations = 0): number {
		return quantity + donations;
	}

	// Dashboard links: ?level=out|low filters the list, ?tab=counts opens counts.
	let appliedUrlFilters = false;
	$effect(() => {
		if (appliedUrlFilters) return;
		appliedUrlFilters = true;
		const params = $page.url.searchParams;
		const level = params.get('level');
		if (params.get('tab') === 'counts' && canSeeCounts) switchTab('counts');
		else if (level === 'out') statusFilter = 'out-of-stock';
		else if (level === 'low') statusFilter = 'low-stock';
	});

	// ?item=<id> (a low-stock notification or a scanned QR label) opens that
	// item once its row is loaded.
	let openedDeepLink: string | null = null;
	$effect(() => {
		const wanted = $page.url.searchParams.get('item');
		if (!wanted || wanted === openedDeepLink) return;
		const match = items.find((i) => String(i.id) === wanted);
		if (match) {
			openedDeepLink = wanted;
			openModal(match);
		}
	});

	let showMobileFilters = $state(false);
	/** Checkboxes show only after "Select", so the list stays calm by default. */
	let selecting = $state(false);

	/** Shelf figures for the stock column: total owned, available now, borrowed. */
	function stockOf(item: InventoryItem) {
		const total = item.currentCount ?? getCurrentCount(item.quantity, item.donations ?? 0);
		return { total, onShelf: item.available ?? total, onLoan: item.released ?? 0 };
	}

	function truncateName(name: string | undefined | null, maxLength = 19): string {
		if (!name) return '';
		if (name.length <= maxLength) return name;
		return name.slice(0, maxLength) + '...';
	}

	async function fetchAllInventoryItems(
		includeArchived = true,
		forceRefresh = false
	): Promise<InventoryItem[]> {
		console.log('[INVENTORY-SSE] 🔄 fetchAllInventoryItems called, forceRefresh:', forceRefresh);

		const allItems: InventoryItem[] = [];
		let page = 1;

		while (true) {
			console.log('[INVENTORY-SSE] 📄 Fetching page', page, 'with forceRefresh:', forceRefresh);

			const response = await inventoryItemsAPI.getAll({
				page,
				limit: INVENTORY_FETCH_PAGE_SIZE,
				includeArchived,
				forceRefresh
			});

			allItems.push(...response.items);
			console.log('[INVENTORY-SSE] 📄 Page', page, 'fetched:', response.items.length, 'items');

			if (page >= response.pages || response.items.length === 0) {
				break;
			}

			page += 1;
		}

		console.log('[INVENTORY-SSE] ✅ All pages fetched, total items:', allItems.length);
		return allItems;
	}

	async function createInventoryItemWithRetry(
		itemData: any,
		maxRetries = 5
	): Promise<InventoryItem> {
		let attempt = 0;

		while (true) {
			try {
				return await inventoryItemsAPI.createForImport(itemData);
			} catch (err: any) {
				const message = err?.message || '';
				const isRateLimited = /429|too many requests/i.test(message);

				if (!isRateLimited || attempt >= maxRetries) {
					throw err;
				}

				const backoffMs = Math.min(8000, 400 * Math.pow(2, attempt));
				await delay(backoffMs);
				attempt += 1;
			}
		}
	}

	async function updateInventoryItemWithRetry(
		itemId: string,
		itemData: any,
		maxRetries = 5
	): Promise<InventoryItem> {
		let attempt = 0;

		while (true) {
			try {
				return await inventoryItemsAPI.updateForImport(itemId, itemData);
			} catch (err: any) {
				const message = err?.message || '';
				const isRateLimited = /429|too many requests/i.test(message);

				if (!isRateLimited || attempt >= maxRetries) {
					throw err;
				}

				const backoffMs = Math.min(8000, 400 * Math.pow(2, attempt));
				await delay(backoffMs);
				attempt += 1;
			}
		}
	}

	/**
	 * Load all items from API (with client-side caching)
	 * Industry-standard loading pattern with proper skeleton states
	 * @param forceRefresh - If true, bypasses cache and fetches fresh data
	 */
	async function loadItems(forceRefresh = false) {
		console.log('[INVENTORY-SSE] 📥 loadItems called, forceRefresh:', forceRefresh);

		try {
			// Use cached items when still fresh to avoid refetching on route return.
			const cacheValid = inventoryStore.isItemsCacheValid();
			console.log('[INVENTORY-SSE] 🔍 Cache valid:', cacheValid);

			if (!forceRefresh && cacheValid) {
				console.log('[INVENTORY-SSE]  Using cached items');
				const storeData = get(inventoryStore);
				items = storeData.items;
				console.log('[INVENTORY-SSE]  Loaded from cache:', items.length, 'items');
				return;
			}

			console.log('[INVENTORY-SSE]  Fetching fresh items from API...');
			inventoryStore.setLoading(true);

			const freshItems = await fetchAllInventoryItems(true, forceRefresh);

			console.log('[INVENTORY-SSE]  Loaded items from API:', freshItems.length);

			// Update reactive state immediately
			items = freshItems;

			if (items.length > 0) {
				console.log(
					'[INVENTORY-SSE]  First item:',
					items[0].name,
					'quantity:',
					items[0].quantity,
					'donations:',
					items[0].donations,
					'currentCount:',
					items[0].currentCount
				);
			}

			// Update cache with fresh data
			inventoryStore.setItems(freshItems);
			console.log('[INVENTORY-SSE]  Cache updated with fresh items');
		} catch (err: any) {
			console.error('[INVENTORY-SSE] ❌ Error loading items:', err);
			toastStore.error(err.message || 'Could not load the equipment');
		} finally {
			inventoryStore.setLoading(false);
		}
	}

	/**
	 * Load all categories from API (with client-side caching)
	 * Industry-standard loading pattern with proper skeleton states
	 * @param forceRefresh - If true, bypasses cache and fetches fresh data
	 */
	async function loadCategories(forceRefresh = false) {
		console.log('[INVENTORY-SSE]  loadCategories called, forceRefresh:', forceRefresh);

		try {
			// Check if cache is still valid (unless force refresh)
			const cacheValid = inventoryStore.isCategoriesCacheValid();
			console.log('[INVENTORY-SSE]  Categories cache valid:', cacheValid);

			if (!forceRefresh && cacheValid) {
				console.log('[INVENTORY-SSE]  Using cached categories');
				// Use cached data
				const storeData = get(inventoryStore);
				categories = storeData.categories;
				return;
			}

			console.log('[INVENTORY-SSE]  Fetching fresh categories from API...');

			const response = await inventoryCategoriesAPI.getAll({ includeArchived: true });
			categories = response.categories;

			console.log('[INVENTORY-SSE]  Loaded categories from API:', categories.length);

			// Update cache
			inventoryStore.setCategories(response.categories);
			console.log('[INVENTORY-SSE]  Categories cache updated');
		} catch (err: any) {
			console.error('[INVENTORY-SSE] Error loading categories:', err);
			toastStore.error(err.message || 'Failed to load categories');
		}
	}

	async function handlePictureChange(e: Event) {
		const target = e?.target as HTMLInputElement;
		const file = target?.files?.[0];
		if (!file) return;

		if (!file.type.startsWith('image/')) {
			toastStore.error('Please select an image file');
			return;
		}

		// Large photos are made smaller when they are sent.
		if (file.size > MAX_PHOTO_BYTES) {
			toastStore.error('This photo is too large. Choose one up to 25 MB.');
			return;
		}

		// Revoke previous preview if any
		if (newItem.picture && newItem.picture.startsWith('blob:')) {
			try {
				URL.revokeObjectURL(newItem.picture);
			} catch (err) {}
		}

		newItem.pictureFile = file;
		newItem.picture = URL.createObjectURL(file);
	}

	async function handleCategoryPictureChange(e: Event) {
		const target = e?.target as HTMLInputElement;
		const file = target?.files?.[0];
		if (!file) return;

		if (!file.type.startsWith('image/')) {
			toastStore.error('Please select an image file');
			return;
		}

		if (file.size > MAX_PHOTO_BYTES) {
			toastStore.error('This photo is too large. Choose one up to 25 MB.');
			return;
		}

		// Revoke previous preview if any
		if (newCategoryPicture && newCategoryPicture.startsWith('blob:')) {
			try {
				URL.revokeObjectURL(newCategoryPicture);
			} catch (err) {}
		}

		newCategoryPictureFile = file;
		newCategoryPicture = URL.createObjectURL(file);
	}

	/** In stock / Low stock (at or below the reorder level) / Out of stock (none on the shelf). */
	function getItemStatus(item: InventoryItem): 'In Stock' | 'Low Stock' | 'Out of Stock' | 'Archived' {
		if (item.archived) return 'Archived';
		if (item.stockStatus === 'out') return 'Out of Stock';
		if (item.stockStatus === 'low') return 'Low Stock';
		if (item.stockStatus === 'in') return 'In Stock';
		const total = (item.quantity ?? 0) + (item.donations ?? 0);
		return total === 0 ? 'Out of Stock' : 'In Stock';
	}

	/** Badge colour for a status, as in the list. */
	function statusTone(status: ReturnType<typeof getItemStatus>): string {
		return status === 'Out of Stock' ? 't-red' : status === 'Low Stock' ? 't-amber' : status === 'Archived' ? 't-gray' : 't-green';
	}

	function closeCategoryDialog() {
		showCategoryModal = false;
		showEditCategoryModal = false;
		editingCategory = null;
		newCategoryName = '';
		newCategoryDescription = '';
		if (newCategoryPicture && newCategoryPicture.startsWith('blob:')) {
			try {
				URL.revokeObjectURL(newCategoryPicture);
			} catch {}
		}
		newCategoryPicture = '';
		newCategoryPictureFile = null;
	}

	/** On-screen words for the internal status values. */
	function statusText(status: ReturnType<typeof getItemStatus>): string {
		if (status === 'In Stock') return 'Available';
		if (status === 'Low Stock') return 'Running low';
		if (status === 'Out of Stock') return 'None available';
		return status;
	}

	const activeItems = $derived(items.filter((item) => !item.archived));
	const lowStockItems = $derived(activeItems.filter((item) => getItemStatus(item) === 'Low Stock'));
	const outOfStockItems = $derived(activeItems.filter((item) => getItemStatus(item) === 'Out of Stock'));
	const requiredItems = $derived(activeItems.filter((item) => item.isrequired === true));

	const totalOwned = $derived(
		activeItems.reduce((sum, item) => sum + (item.currentCount ?? (item.quantity + (item.donations ?? 0))), 0)
	);
	const totalAvailable = $derived(
		activeItems.reduce((sum, item) => sum + (item.available ?? (item.quantity + (item.donations ?? 0))), 0)
	);
	const totalReleased = $derived(
		activeItems.reduce((sum, item) => sum + (item.released ?? 0), 0)
	);
	const flowPercentage = $derived(
		totalOwned > 0 ? Math.round((totalAvailable / totalOwned) * 100) : 0
	);

	function switchTab(tab: Tab) {
		activeTab = tab;
		currentPage = 1;
		query = '';
		if (tab === 'required-items') {
			requiredFilter = 'required';
		} else if (tab === 'all-items') {
			requiredFilter = 'all';
		}
		// Note: Don't auto-clear category filter - use clearCategoryFilter() explicitly
	}

	function openAddItemModal() {
		resetForm();
		showAddItemModal = true;
	}

	function closeAddItemModal() {
		resetForm();
		showAddItemModal = false;
	}

	// Modal state for item details
	let selectedItem = $state<InventoryItem | null>(null);
	let showMenu = $state(false);
	let showFullImage = $state(false);
	let pictureInput = $state<HTMLInputElement | null>(null);

	// Selected category filter for viewing category-specific items
	let selectedCategory = $state<InventoryCategory | null>(saved.selectedCategory ?? null);
	// sort order for items list: 'az' or 'za'
	let sortOrder = $state(saved.sortOrder ?? 'az');
	const activeFilterCount = $derived((selectedCategory ? 1 : 0) + (availabilityDate ? 1 : 0) + (sortOrder !== 'az' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0));
	// search query
	let query = $state(saved.query ?? '');

	// reactive filtered + sorted items for display (use rune-style $derived)
	const PAGE_SIZE = 10;
	let currentPage = $state(saved.currentPage ?? 1);

	const filteredItems = $derived(
		items.filter((item) => {
			const isActive = !item.archived;
			const q = query.toLowerCase().trim();

			// Case-insensitive category matching with trim for robustness
			const matchesCategory =
				!selectedCategory ||
				item.category?.toLowerCase()?.trim() === selectedCategory?.name?.toLowerCase()?.trim();
			const matchesQuery =
				!q ||
				(item.name || '').toLowerCase().includes(q) ||
				(item.specification || '').toLowerCase().includes(q) ||
				(item.description || '').toLowerCase().includes(q) ||
				String(item.id ?? '').toLowerCase().includes(q);

			// Required status filter
			let matchesRequired = true;
			if (requiredFilter === 'required') {
				matchesRequired = item.isrequired === true;
			} else if (requiredFilter === 'regular') {
				matchesRequired = item.isrequired !== true;
			}

			// Stock status filter
			let matchesStatus = true;
			const itemStatus = getItemStatus(item);
			
			if (statusFilter === 'in-stock') {
				matchesStatus = itemStatus === 'In Stock';
			} else if (statusFilter === 'low-stock') {
				matchesStatus = itemStatus === 'Low Stock';
			} else if (statusFilter === 'out-of-stock') {
				matchesStatus = itemStatus === 'Out of Stock';
			}

			return isActive && matchesCategory && matchesQuery && matchesRequired && matchesStatus;
		})
	);

	const allFilteredItemsCount = $derived(
		items.filter((item) => {
			const isActive = !item.archived;
			const q = query.toLowerCase().trim();
			const matchesCategory =
				!selectedCategory ||
				item.category?.toLowerCase()?.trim() === selectedCategory?.name?.toLowerCase()?.trim();
			const matchesQuery =
				!q ||
				(item.name || '').toLowerCase().includes(q) ||
				(item.specification || '').toLowerCase().includes(q) ||
				(item.description || '').toLowerCase().includes(q) ||
				String(item.id ?? '').toLowerCase().includes(q);

			let matchesStatus = true;
			const itemStatus = getItemStatus(item);
			if (statusFilter === 'in-stock') {
				matchesStatus = itemStatus === 'In Stock';
			} else if (statusFilter === 'low-stock') {
				matchesStatus = itemStatus === 'Low Stock';
			} else if (statusFilter === 'out-of-stock') {
				matchesStatus = itemStatus === 'Out of Stock';
			}
			return isActive && matchesCategory && matchesQuery && matchesStatus;
		}).length
	);

	const requiredFilteredItemsCount = $derived(
		items.filter((item) => {
			const isActive = !item.archived;
			const q = query.toLowerCase().trim();
			const matchesCategory =
				!selectedCategory ||
				item.category?.toLowerCase()?.trim() === selectedCategory?.name?.toLowerCase()?.trim();
			const matchesQuery =
				!q ||
				(item.name || '').toLowerCase().includes(q) ||
				(item.specification || '').toLowerCase().includes(q) ||
				(item.description || '').toLowerCase().includes(q) ||
				String(item.id ?? '').toLowerCase().includes(q);

			let matchesStatus = true;
			const itemStatus = getItemStatus(item);
			if (statusFilter === 'in-stock') {
				matchesStatus = itemStatus === 'In Stock';
			} else if (statusFilter === 'low-stock') {
				matchesStatus = itemStatus === 'Low Stock';
			} else if (statusFilter === 'out-of-stock') {
				matchesStatus = itemStatus === 'Out of Stock';
			}
			return isActive && matchesCategory && matchesQuery && matchesStatus && item.isrequired === true;
		}).length
	);

	/** None available first, then running low, then the rest (by name within each), as in the preview. */
	const STATUS_RANK: Record<string, number> = { 'Out of Stock': 0, 'Low Stock': 1 };
	const sortedItems = $derived(
		[...filteredItems].sort(
			(a, b) =>
				(STATUS_RANK[getItemStatus(a)] ?? 2) - (STATUS_RANK[getItemStatus(b)] ?? 2) ||
				(sortOrder === 'az' ? (a.name || '').localeCompare(b.name || '') : (b.name || '').localeCompare(a.name || ''))
		)
	);
	/** Page numbers for the list footer; 0 marks a gap (…). */
	const pageButtons = $derived.by(() => {
		const n = totalPages, cur = currentPage, out: number[] = [];
		for (let p = 1; p <= n; p++) {
			if (n > 7 && p > 2 && p < n - 1 && Math.abs(p - cur) > 1) {
				if (p === 3 || p === n - 2) out.push(0);
				continue;
			}
			out.push(p);
		}
		return out;
	});
	const totalPages = $derived(Math.max(1, Math.ceil(sortedItems.length / PAGE_SIZE)));
	const displayItems = $derived(
		sortedItems.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
	);


	// Debug logging for display items
	$effect(() => {
		if (displayItems.length > 0) {
			console.log('[DEBUG] Display items count:', displayItems.length);
			try {
				// Snapshot to avoid logging $state proxies in devtools
				const first = displayItems[0] ? JSON.parse(JSON.stringify(displayItems[0])) : null;
				console.log('[DEBUG] First display item:', first);
				console.log('[DEBUG] First display item picture:', first?.picture ?? null);
				console.log('[DEBUG] Picture type:', typeof first?.picture);
				console.log('[DEBUG] Picture value:', JSON.stringify(first?.picture));
			} catch (err) {
				console.warn('[DEBUG] Failed to snapshot display item for logging', err);
			}
		}
	});

	// Reset to page 1 when filter criteria change (not when underlying data changes,
	// and not on open: that would undo a remembered page number)
	onViewChange(
		() => [query, selectedCategory, requiredFilter, statusFilter, sortOrder],
		() => (currentPage = 1)
	);

	rememberView(() => ({
		activeTab,
		requiredFilter,
		statusFilter,
		availabilityDate,
		selectedCategory,
		sortOrder,
		query,
		currentPage
	}));

	// A remembered page can be past the end if the list shrank meanwhile;
	// clamp only once the items are in.
	$effect(() => {
		if (itemsTabLoading) return;
		if (currentPage > totalPages) currentPage = totalPages;
	});




	const displayCategories = $derived(
		categories
			.filter((category) => {
				const q = (query || '').toLowerCase();
				return (
					!q ||
					(category.name || '').toLowerCase().includes(q) ||
					(category.description || '').toLowerCase().includes(q)
				);
			})
			.sort((a, b) =>
				sortOrder === 'az' 
					? (a.name || '').localeCompare(b.name || '') 
					: (b.name || '').localeCompare(a.name || '')
			)
	);

	/** The open item, kept in step with the list after any change. */
	const panelItem = $derived(selectedItem ? (items.find((i) => i.id === selectedItem!.id) ?? selectedItem) : null);

	/** Which number card's side panel is open. */
	let statPanel = $state<StatKind | null>(null);
	const levelOf = (i: InventoryItem): 'in' | 'low' | 'out' => {
		const st = getItemStatus(i);
		return st === 'Out of Stock' ? 'out' : st === 'Low Stock' ? 'low' : 'in';
	};

	/** The records behind a number in the equipment panel (drill-down). */
	let panelDrill = $state<Drill | null>(null);

	/** The category open in the side panel. */
	let panelCategory = $state<InventoryCategory | null>(null);
	/** Pieces and running-low count for a category (matched by name, like openCategory). */
	function categoryStats(category: InventoryCategory) {
		const name = category.name?.toLowerCase().trim();
		const mine = activeItems.filter((i) => i.category?.toLowerCase().trim() === name);
		return {
			pieces: mine.reduce((a, i) => a + stockOf(i).total, 0),
			low: mine.filter((i) => getItemStatus(i) === 'Low Stock' || getItemStatus(i) === 'Out of Stock').length
		};
	}

	function openModal(item: InventoryItem) {
		selectedItem = item;
	}

	function closeModal() {
		selectedItem = null;
		showMenu = false;
	}

	function openFullImage() {
		showFullImage = true;
	}

	function closeFullImage() {
		showFullImage = false;
	}

	function openAdjustStock(item: InventoryItem) {
		adjustingItem = item;
		adjustmentType = 'add';
		adjustmentQuantity = 1;
		adjustmentReason = '';
		showAdjustStockModal = true;
	}

	function closeAdjustStock() {
		showAdjustStockModal = false;
		adjustingItem = null;
	}

	async function handleAdjustStock() {
		const targetItem = adjustingItem;
		if (!targetItem) return;
		if (adjustmentQuantity <= 0) {
			toastStore.error('Quantity must be greater than 0');
			return;
		}

		if (!adjustmentReason.trim()) {
			toastStore.error('Please say why the count is changing (for example: new purchase, broken, found during count).');
			return;
		}

		adjustStockLoading = true;
		try {
			// Only the amount is sent; the server applies it to the live count
			// and records it in the stock ledger with the reason.
			const onShelf = (targetItem.quantity ?? 0) + (targetItem.donations ?? 0);
			if (adjustmentType === 'subtract' && adjustmentQuantity > onShelf) {
				toastStore.error(`Only ${onShelf} ${onShelf === 1 ? 'unit is' : 'units are'} on the shelf.`);
				adjustStockLoading = false;
				return;
			}

			const updatedItem = await inventoryItemsAPI.adjust(
				targetItem.id,
				adjustmentType === 'add' ? adjustmentQuantity : -adjustmentQuantity,
				adjustmentReason.trim()
			);

			const itemIndex = items.findIndex((i) => i.id === targetItem.id);
			if (itemIndex !== -1) {
				items[itemIndex] = updatedItem;
				items = [...items];
			}
			if (selectedItem && selectedItem.id === targetItem.id) {
				selectedItem = updatedItem;
			}

			inventoryStore.setItems(items);
			toastStore.success(`Count updated for "${targetItem.name}"`);
			closeAdjustStock();
		} catch (err: any) {
			toastStore.error(err.message || 'Failed to update the count');
			console.error('Error updating the count:', err);
		} finally {
			adjustStockLoading = false;
		}
	}

	function toggleMenu(e: Event) {
		e?.stopPropagation?.();
		showMenu = !showMenu;
	}

	async function handleExportConfirm(selections: {
		sheets: string[];
		columns: string[];
		categories: string[];
		specifications: string[];
		tools: string[];
	}) {
		const controller = new AbortController();
		exportAbortController = controller;
		isExporting = true;
		try {
			await exportInventoryWorkbook(selections, controller.signal);

			toastStore.success('Inventory export completed');
			showExportModal = false;
		} catch (err: any) {
			if (err.name === 'AbortError') {
				toastStore.info('Export cancelled');
			} else {
				console.error('Export error:', err);
				toastStore.error(err.message || 'Failed to export inventory');
			}
		} finally {
			isExporting = false;
			exportAbortController = null;
		}
	}

	async function archiveItem(item: InventoryItem) {
		const confirmed = await confirmStore.warning(
			`Archive "${item.name}"? Students no longer see it. You can bring it back from your Activity log.`,
			'Archive equipment',
			'Archive',
			'Cancel'
		);

		if (!confirmed) return;

		try {
			const operationLoading = loading; // Store current loading state
			loading = true;
			const updatedItem = await inventoryItemsAPI.update(item.id, { archived: true });

			// Optimistic update: Remove archived item from local array immediately
			const itemIndex = items.findIndex((i) => i.id === item.id);
			if (itemIndex !== -1) {
				items.splice(itemIndex, 1);
				items = [...items];
			}

			// Update category count
			if (item.categoryId) {
				const categoryIndex = categories.findIndex((c) => c.id === item.categoryId);
				if (categoryIndex !== -1) {
					categories[categoryIndex] = {
						...categories[categoryIndex],
						itemCount: Math.max(0, categories[categoryIndex].itemCount - 1)
					};
				}
			}

			// Update store with current arrays
			inventoryStore.setItems(items);
			inventoryStore.setCategories(categories);

			closeModal();
			toastStore.success('Equipment archived');

			// Restore loading state if it wasn't loading before
			if (!operationLoading) {
				loading = false;
			}
		} catch (err: any) {
			toastStore.error(err.message || 'Could not archive the equipment');
			console.error('Error archiving item:', err);
			loading = false;
		}
	}

	async function handleAddItem(e: Event) {
		e.preventDefault();

		try {
			const operationLoading = loading; // Store current loading state
			loading = true;
			const wasEditing = !!editingItemId; // Store edit state before async operations

			// Upload image if provided
			let imageUrl = newItem.picture;
			if (newItem.pictureFile && !newItem.picture.startsWith('blob:')) {
				// Already uploaded
			} else if (newItem.pictureFile) {
				uploadingImage = true;
				const uploadResult = await uploadInventoryImage(newItem.pictureFile);
				imageUrl = uploadResult.url;
				uploadingImage = false;
			}

			// Prepare item data
			const itemData = {
				name: newItem.name,
				category: newItem.category,
				categoryId: newItem.categoryId || undefined,
				specification: newItem.specification || '',
				toolsOrEquipment: newItem.toolsOrEquipment || '',
				picture: imageUrl,
				quantity: newItem.quantity,
				eomCount: newItem.eomCount,
				isrequired: newItem.isrequired,
				maxQuantityPerRequest:
					newItem.isrequired && newItem.maxQuantityPerRequest
						? Number(newItem.maxQuantityPerRequest)
						: undefined,
				reorderLevel:
					newItem.reorderLevel === null || (newItem.reorderLevel as unknown) === '' ? null : Number(newItem.reorderLevel),
				location: newItem.location.trim() || null,
				unit: newItem.unit.trim() || null,
				itemCode: newItem.itemCode.trim() || null,
				acquiredAt: newItem.acquiredAt || null,
				supplier: newItem.supplier.trim() || null
			};

			let savedItem: InventoryItem;
			if (wasEditing) {
				// Update existing item
				savedItem = await inventoryItemsAPI.update(editingItemId!, itemData);

				// Optimistic update: Update item in local array
				const itemIndex = items.findIndex((i) => i.id === editingItemId);
				if (itemIndex !== -1) {
					items[itemIndex] = savedItem;
					items = [...items];
				}
			} else {
				// Create new item
				savedItem = await inventoryItemsAPI.create(itemData);

				// Optimistic update: Add new item to local array immediately
				items = [...items, savedItem];

				// Update category count
				if (savedItem.categoryId) {
					const categoryIndex = categories.findIndex((c) => c.id === savedItem.categoryId);
					if (categoryIndex !== -1) {
						categories[categoryIndex] = {
							...categories[categoryIndex],
							itemCount: categories[categoryIndex].itemCount + 1
						};
					}
				}
			}

			// Update store with current arrays
			inventoryStore.setItems(items);
			inventoryStore.setCategories(categories);

			closeAddItemModal();
			toastStore.success(wasEditing ? 'Equipment saved' : 'Equipment added');

			// Restore loading state if it wasn't loading before
			if (!operationLoading) {
				loading = false;
			}
		} catch (err: any) {
			toastStore.error(err.message || 'Could not save the equipment');
			console.error('Error saving item:', err);
			loading = false;
		} finally {
			uploadingImage = false;
		}
	}

	function resetForm() {
		// Revoke object URL if exists
		if (newItem.picture && newItem.picture.startsWith('blob:')) {
			try {
				URL.revokeObjectURL(newItem.picture);
			} catch (err) {}
		}

		newItem = {
			name: '',
			category: '',
			categoryId: '',
			specification: '',
			toolsOrEquipment: '',
			picture: '',
			pictureFile: null,
			quantity: 0,
			eomCount: 0,
			isrequired: false,
			maxQuantityPerRequest: undefined,
			...emptyDetails()
		};
		editingItemId = null;
	}

	function editItem(item: InventoryItem) {
		// prefill form and open modal
		newItem = {
			name: item.name,
			category: item.category,
			categoryId: item.categoryId || '',
			specification: item.specification,
			toolsOrEquipment: item.toolsOrEquipment,
			picture: item.picture || '',
			pictureFile: null,
			quantity: item.quantity,
			eomCount: item.eomCount,
			isrequired: item.isrequired || false,
			maxQuantityPerRequest: item.maxQuantityPerRequest,
			reorderLevel: item.reorderLevel ?? null,
			location: item.location ?? '',
			unit: item.unit ?? '',
			itemCode: item.itemCode ?? '',
			acquiredAt: item.acquiredAt ?? '',
			supplier: item.supplier ?? ''
		};
		editingItemId = item.id;
		showAddItemModal = true;
		selectedItem = null;
	}

	function openCategory(category: InventoryCategory) {
		switchTab('all-items');
		selectedCategory = category;
		selectedItem = null;
		console.log('Category filter set to:', category.name);
		console.log(
			'Items in this category:',
			items
				.filter(
					(item) =>
						!item.archived &&
						item.category?.toLowerCase()?.trim() === category.name?.toLowerCase()?.trim()
				)
				.map((i) => i.name)
		);
	}

	async function togglerequiredStatus(item: InventoryItem) {
		const newStatus = !item.isrequired;

		// Confirm action with user
		const confirmed = await confirmStore.confirm({
			type: newStatus ? 'info' : 'warning',
			title: newStatus ? 'Mark as required equipment' : 'Remove from required equipment',
			message: newStatus
				? `Mark "${item.name}" as required equipment? It will always be on the student request form, even when none is available.`
				: `Remove "${item.name}" from required equipment? Students will add it themselves when they need it.`,
			confirmText: newStatus ? 'Mark as Required' : 'Remove',
			cancelText: 'Cancel'
		});

		if (!confirmed) {
			return;
		}

		try {
			const operationLoading = loading; // Store current loading state
			loading = true;
			const updatedItem = await inventoryItemsAPI.update(item.id, { isrequired: newStatus });

			// Optimistic update: Update item in local array
			const itemIndex = items.findIndex((i) => i.id === item.id);
			if (itemIndex !== -1) {
				items[itemIndex] = updatedItem;
				items = [...items];
			}

			// Update store with current arrays
			inventoryStore.setItems(items);

			toastStore.success(
				newStatus
					? `"${item.name}" is now required equipment and is always on the student request form`
					: `"${item.name}" is no longer required equipment`,
				'Required equipment updated'
			);

			// Restore loading state if it wasn't loading before
			if (!operationLoading) {
				loading = false;
			}
		} catch (err: any) {
			toastStore.error(err.message || 'Failed to update required status', 'Update Failed');
			console.error('Error updating required status:', err);
			loading = false;
		}
	}

	function clearCategoryFilter() {
		selectedCategory = null;
	}

	async function deleteItem(item: InventoryItem) {
		const confirmed = await confirmStore.danger(
			`Remove "${item.name}"? You can bring it back from your Activity log for 30 days. Equipment that is borrowed now or on an open request can't be removed.`,
			'Remove equipment',
			'Remove',
			'Cancel'
		);

		if (!confirmed) return;

		try {
			const operationLoading = loading; // Store current loading state
			loading = true;

			// Delete from API
			await inventoryItemsAPI.delete(item.id);

			// Optimistic update: Immediately remove from arrays
			const itemIndex = items.findIndex((i) => i.id === item.id);
			if (itemIndex !== -1) {
				items.splice(itemIndex, 1); // Modify array in place for reactivity
				items = [...items];
			}

			// Update category counts
			if (item.categoryId) {
				const categoryIndex = categories.findIndex((c) => c.id === item.categoryId);
				if (categoryIndex !== -1) {
					categories[categoryIndex] = {
						...categories[categoryIndex],
						itemCount: Math.max(0, categories[categoryIndex].itemCount - 1)
					};
				}
			}

			// Close modal and show success
			selectedItem = null;
			toastStore.success('Equipment removed');

			// Update store with current items array (without deleted item)
			inventoryStore.setItems(items);
			inventoryStore.setCategories(categories);

			// Restore loading state if it wasn't loading before
			if (!operationLoading) {
				loading = false;
			}
		} catch (err: any) {
			toastStore.error(err.message || 'Could not remove the equipment');
			console.error('Error deleting item:', err);
			loading = false;
		}
	}

	function toggleSelection(id: string) {
		if (selectedIds.includes(id)) {
			selectedIds = selectedIds.filter((x) => x !== id);
		} else {
			selectedIds = [...selectedIds, id];
		}
	}

	const isAllPageSelected = $derived(
		sortedItems.length > 0 && sortedItems.every((item) => selectedIds.includes(item.id))
	);

	function toggleSelectAll() {
		if (isAllPageSelected) {
			selectedIds = [];
		} else {
			selectedIds = sortedItems.map((item) => item.id);
		}
	}

	async function deleteSelected() {
		if (selectedIds.length === 0) return;

		const confirmed = await confirmStore.danger(
			`Remove the ${selectedIds.length} selected equipment? You can bring them back from your Activity log for 30 days. Any that are borrowed now or on an open request are kept.`,
			'Remove selected equipment',
			'Remove All',
			'Cancel'
		);

		if (!confirmed) return;

		try {
			loading = true;

			// Delete from API. Equipment out on loan, booked or still owed is
			// kept by the server and listed by name in `skipped`.
			const result = await inventoryItemsAPI.bulkDelete(selectedIds);
			const skippedNames = new Set(result.skipped ?? []);
			const removedIds = selectedIds.filter((id) => !skippedNames.has(items.find((i) => i.id === id)?.name ?? ''));

			// Recalculate category counts before filtering
			const deletedItems = items.filter((item) => removedIds.includes(item.id));
			deletedItems.forEach((item) => {
				if (item.categoryId) {
					const categoryIndex = categories.findIndex((c) => c.id === item.categoryId);
					if (categoryIndex !== -1) {
						categories[categoryIndex] = {
							...categories[categoryIndex],
							itemCount: Math.max(0, categories[categoryIndex].itemCount - 1)
						};
					}
				}
			});

			// Filter out deleted items from local state
			items = items.filter((item) => !removedIds.includes(item.id));

			selectedIds = [];
			if (skippedNames.size) {
				toastStore.warning(`${removedIds.length} removed. Kept ${skippedNames.size} that ${skippedNames.size === 1 ? 'is' : 'are'} borrowed now, booked or still owed: ${[...skippedNames].slice(0, 3).join(', ')}${skippedNames.size > 3 ? '…' : ''}.`);
			} else {
				toastStore.success('Selected equipment removed');
			}

			inventoryStore.setItems(items);
			inventoryStore.setCategories(categories);
		} catch (err) {
			console.error('Error during bulk deletion:', err);
			toastStore.error('Could not remove the selected equipment');
		} finally {
			loading = false;
		}
	}

	let bulkActionMenuOpen = $state(false);
	const allSelectedAreRequired = $derived(
		selectedIds.length > 0 &&
		selectedIds.every((id) => items.find((item) => item.id === id)?.isrequired === true)
	);

	async function archiveSelected() {
		if (selectedIds.length === 0) return;
		bulkActionMenuOpen = false;

		const confirmed = await confirmStore.warning(
			`Archive the ${selectedIds.length} selected equipment? Students no longer see them. You can bring them back from your Activity log.`,
			'Archive selected equipment',
			'Archive',
			'Cancel'
		);

		if (!confirmed) return;

		try {
			loading = true;

			await Promise.all(
				selectedIds.map((id) => inventoryItemsAPI.update(id, { archived: true }))
			);

			// Optimistic update: mark items as archived in local state
			items = items.map((item) =>
				selectedIds.includes(item.id) ? { ...item, archived: true } : item
			);

			selectedIds = [];
			toastStore.success('Selected equipment archived');

			inventoryStore.setItems(items);
		} catch (err) {
			console.error('Error during bulk archive:', err);
			toastStore.error('Could not archive the selected equipment');
		} finally {
			loading = false;
		}
	}

	async function markRequiredSelected(markAs: boolean) {
		if (selectedIds.length === 0) return;
		bulkActionMenuOpen = false;

		const label = markAs ? 'Mark as Required' : 'Unmark as Required';
		const confirmed = await confirmStore.confirm({
			type: markAs ? 'info' : 'warning',
			title: `${label} (${selectedIds.length} item${selectedIds.length > 1 ? 's' : ''})`,
			message: markAs
				? `Mark ${selectedIds.length} selected item${selectedIds.length > 1 ? 's' : ''} as Required? They will always appear on student request forms.`
				: `Remove ${selectedIds.length} selected item${selectedIds.length > 1 ? 's' : ''} from Required? Students will need to manually add them to their requests.`,
			confirmText: label,
			cancelText: 'Cancel'
		});

		if (!confirmed) return;

		try {
			loading = true;

			await Promise.all(
				selectedIds.map((id) => inventoryItemsAPI.update(id, { isrequired: markAs }))
			);

			// Optimistic update
			items = items.map((item) =>
				selectedIds.includes(item.id) ? { ...item, isrequired: markAs } : item
			);

			selectedIds = [];
			toastStore.success(
				markAs
					? 'Selected items marked as Required'
					: 'Selected items removed from Required',
				'Required Status Updated'
			);

			inventoryStore.setItems(items);
		} catch (err) {
			console.error('Error during bulk required update:', err);
			toastStore.error('Failed to update required status');
		} finally {
			loading = false;
		}
	}

	// Category management functions
	let showCategoryModal = $state(false);
	let showEditCategoryModal = $state(false);
	let editingCategory = $state<InventoryCategory | null>(null);
	let newCategoryName = $state('');
	let newCategoryDescription = $state('');
	let newCategoryPicture = $state('');
	let newCategoryPictureFile = $state<File | null>(null);
	let categoryPictureInput = $state<HTMLInputElement | null>(null);
	let editCategoryPictureInput = $state<HTMLInputElement | null>(null);
	let uploadingCategoryImage = $state(false);
	let openDropdownId = $state<string | null>(null);

	function toggleDropdown(categoryId: string, e: Event) {
		e.stopPropagation();
		openDropdownId = openDropdownId === categoryId ? null : categoryId;
	}

	function closeDropdown() {
		openDropdownId = null;
	}

	async function handleCreateCategory(e: Event) {
		e.preventDefault();

		if (!newCategoryName.trim()) {
			toastStore.error('Category name is required');
			return;
		}

		try {
			loading = true;

			// Upload image if provided
			let imageUrl = newCategoryPicture;
			if (newCategoryPictureFile && newCategoryPicture.startsWith('blob:')) {
				uploadingCategoryImage = true;
				const uploadResult = await uploadInventoryImage(newCategoryPictureFile);
				imageUrl = uploadResult.url;
				uploadingCategoryImage = false;
			}

			const newCategory = await inventoryCategoriesAPI.create({
				name: newCategoryName,
				description: newCategoryDescription,
				picture: imageUrl
			});

			// Optimistic update: Add new category to local array immediately
			categories = [...categories, newCategory];

			// Update store with current categories
			inventoryStore.setCategories(categories);

			showCategoryModal = false;
			newCategoryName = '';
			newCategoryDescription = '';
			newCategoryPicture = '';
			newCategoryPictureFile = null;
			toastStore.success('Category created successfully');
		} catch (err: any) {
			toastStore.error(err.message || 'Failed to create category');
			console.error('Error creating category:', err);
		} finally {
			loading = false;
			uploadingCategoryImage = false;
		}
	}

	function openEditCategory(category: InventoryCategory, e: Event) {
		e.stopPropagation();
		closeDropdown();
		editingCategory = category;
		newCategoryName = category.name;
		newCategoryDescription = category.description || '';
		newCategoryPicture = category.picture || '';
		newCategoryPictureFile = null;
		showEditCategoryModal = true;
	}

	async function handleEditCategory(e: Event) {
		e.preventDefault();

		if (!editingCategory) return;

		if (!newCategoryName.trim()) {
			toastStore.error('Category name is required');
			return;
		}

		try {
			loading = true;

			// Upload new image if provided
			let imageUrl = newCategoryPicture;
			if (newCategoryPictureFile && newCategoryPicture.startsWith('blob:')) {
				uploadingCategoryImage = true;
				const uploadResult = await uploadInventoryImage(newCategoryPictureFile);
				imageUrl = uploadResult.url;
				uploadingCategoryImage = false;
			}

			const updatedCategory = await inventoryCategoriesAPI.update(editingCategory?.id, {
				name: newCategoryName,
				description: newCategoryDescription,
				picture: imageUrl
			});

			// Optimistic update: Update category in local array immediately
			const categoryIndex = categories.findIndex((c) => c.id === editingCategory?.id);
			if (categoryIndex !== -1) {
				categories[categoryIndex] = updatedCategory;
			}

			// Update store with current categories
			inventoryStore.setCategories(categories);

			showEditCategoryModal = false;
			editingCategory = null;
			newCategoryName = '';
			newCategoryDescription = '';
			newCategoryPicture = '';
			newCategoryPictureFile = null;
			toastStore.success('Category updated successfully');
		} catch (err: any) {
			toastStore.error(err.message || 'Failed to update category');
			console.error('Error updating category:', err);
		} finally {
			loading = false;
			uploadingCategoryImage = false;
		}
	}

	async function deleteCategory(category: InventoryCategory, e: Event) {
		e.stopPropagation();
		closeDropdown();

		if (category.itemCount > 0) {
			toastStore.error(
				`Cannot delete "${category.name}" - it still has ${category.itemCount} equipment. Move or remove them first.`
			);
			return;
		}

		const confirmed = await confirmStore.danger(
			`Are you sure you want to remove category "${category.name}"?`,
			'Remove Category',
			'Remove',
			'Cancel'
		);

		if (!confirmed) return;

		try {
			loading = true;
			await inventoryCategoriesAPI.delete(category.id);

			// Optimistic update: Immediately remove from array
			const categoryIndex = categories.findIndex((c) => c.id === category.id);
			if (categoryIndex !== -1) {
				categories.splice(categoryIndex, 1); // Modify array in place for reactivity
			}

			toastStore.success(
				'Category deleted. You can bring it back from your Activity log for 30 days.'
			);

			// Update store with current categories
			inventoryStore.setCategories(categories);
		} catch (err: any) {
			toastStore.error(err.message || 'Failed to delete category');
			console.error('Error deleting category:', err);
		} finally {
			loading = false;
		}
	}

	// Import functions
	function openImagePreview(item: any) {
		if (!item._hasImage) return;
		if (item._imageSource === 'url') {
			importPreviewImageUrl = item._pictureRef;
			importPreviewImageName = item.name;
		} else {
			const file = importImageFiles.get(item._pictureRef.toLowerCase());
			if (file) {
				// Revoke any previous object URL to avoid memory leaks
				if (importPreviewImageUrl && importPreviewImageUrl.startsWith('blob:')) {
					URL.revokeObjectURL(importPreviewImageUrl);
				}
				importPreviewImageUrl = URL.createObjectURL(file);
				importPreviewImageName = item.name;
			}
		}
	}

	function closeImagePreview() {
		if (importPreviewImageUrl?.startsWith('blob:')) {
			URL.revokeObjectURL(importPreviewImageUrl);
		}
		importPreviewImageUrl = null;
		importPreviewImageName = '';
	}

	function openImportModal() {
		if (importing || importFile || importPreviewData.length > 0 || importProgress.total > 0) {
			showImportModal = true;
			return;
		}

		importSessionId += 1;
		showImportModal = true;
		importStep = 'upload';
		importFile = null;
		importPreviewData = [];
		importErrors = [];
		importAmbiguousImageNames = new Set();
	}

	function closeImportModal() {
		if (importing) {
			showImportModal = false;
			toastStore.info(
				'Import continues in the background. Open Import equipment again to see how far it is.',
				'Import Running'
			);
			return;
		}

		importSessionId += 1;
		showImportModal = false;
		importPreviewImageUrl = null;
		importPreviewImageName = '';
		importFile = null;
		importPreviewData = [];
		importErrors = [];
		importStep = 'upload';
		importImageFiles = new Map();
		importAmbiguousImageNames = new Set();
		importProgress = { current: 0, total: 0, message: '' };
	}

	function formatFileSize(bytes: number): string {
		if (bytes === 0) return '0 Bytes';
		const k = 1024;
		const sizes = ['Bytes', 'KB', 'MB', 'GB'];
		const i = Math.floor(Math.log(bytes) / Math.log(k));
		return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
	}

	function getFileIcon(fileName: string): string {
		const extension = fileName.toLowerCase().split('.').pop();
		if (extension === 'csv') return 'csv';
		if (extension === 'xlsx' || extension === 'xls') return 'excel';
		if (extension === 'zip') return 'zip';
		return 'file';
	}

	function isImportSessionActive(sessionId: number): boolean {
		return sessionId === importSessionId;
	}

	async function validateImportFile(file: File): Promise<boolean> {
		const validExtensions = ['.csv', '.xlsx', '.xls', '.zip'];
		const fileName = file.name.toLowerCase();
		const isValidType = validExtensions.some((ext) => fileName.endsWith(ext));

		if (!isValidType) {
			toastStore.error('Please upload a CSV, Excel, or ZIP file (.csv, .xlsx, .xls, .zip)');
			return false;
		}

		if (file.size > IMPORT_HARD_FILE_SIZE_BYTES) {
			toastStore.error(
				`File is extremely large (${formatFileSize(file.size)}). For stability, uploads above ${IMPORT_HARD_FILE_SIZE_LABEL} are blocked.`
			);
			return false;
		}

		if (file.size > IMPORT_RECOMMENDED_FILE_SIZE_BYTES) {
			const proceed = await confirmStore.warning(
				`This file is ${formatFileSize(file.size)}. Large imports are supported but may take longer to process. Continue?`,
				'Large Import File',
				'Continue',
				'Cancel'
			);

			if (!proceed) {
				toastStore.info(
					`Import cancelled. Recommended size is ${IMPORT_RECOMMENDED_FILE_SIZE_LABEL} for faster processing.`
				);
				return false;
			}
		}

		return true;
	}

	function removeImportFile() {
		importFile = null;
		importPreviewData = [];
		importErrors = [];
		importImageFiles = new Map();
		importAmbiguousImageNames = new Set();
	}

	async function handleImportFileSelect(e: Event) {
		const target = e.target as HTMLInputElement;
		const file = target.files?.[0];

		if (!file) return;
		if (!(await validateImportFile(file))) return;

		const fileName = file.name.toLowerCase();
		const sessionId = ++importSessionId;

		importFile = file;

		// Handle ZIP files differently
		if (fileName.endsWith('.zip')) {
			await parseZipFile(file, sessionId);
		} else {
			await parseImportFile(file, sessionId);
		}
	}

	async function parseZipFile(file: File, sessionId: number) {
		try {
			if (!isImportSessionActive(sessionId)) return;
			importing = true;
			importErrors = [];
			importPreviewData = [];
			importImageFiles.clear();
			importImageFiles = new Map();
			importAmbiguousImageNames = new Set();
			const duplicateBaseNames = new Set<string>();

			// Import JSZip dynamically
			const JSZip = (await import('jszip')).default;
			if (!isImportSessionActive(sessionId)) return;
			const zip = new JSZip();
			const contents = await zip.loadAsync(file);
			if (!isImportSessionActive(sessionId)) return;

			// Find CSV or Excel file
			let dataFile: any = null;
			let dataFileName = '';

			for (const [fileName, zipEntry] of Object.entries(contents.files)) {
				if (
					!zipEntry.dir &&
					(fileName.toLowerCase().endsWith('.csv') ||
						fileName.toLowerCase().endsWith('.xlsx') ||
						fileName.toLowerCase().endsWith('.xls'))
				) {
					dataFile = zipEntry;
					dataFileName = fileName;
					break;
				}
			}

			if (!dataFile) {
				if (!isImportSessionActive(sessionId)) return;
				importErrors = ['No CSV or Excel file found in ZIP archive'];
				return;
			}

			// Extract images
			for (const [fileName, zipEntry] of Object.entries(contents.files)) {
				if (!zipEntry.dir && /\.(jpg|jpeg|png|gif|webp)$/i.test(fileName)) {
					const blob = await zipEntry.async('blob');
					const normalizedPath = fileName.replace(/\\/g, '/').toLowerCase();
					const baseName = normalizedPath.split('/').pop() || normalizedPath;
					const imageFile = new File([blob], baseName, { type: blob.type || 'image/jpeg' });

					// Keep full relative path for precise matching when CSV supplies folder paths.
					importImageFiles.set(normalizedPath, imageFile);

					// Keep base filename for simple matching; track duplicates to avoid silent overwrites.
					if (!importImageFiles.has(baseName)) {
						importImageFiles.set(baseName, imageFile);
					} else {
						duplicateBaseNames.add(baseName);
					}
				}
			}

			if (duplicateBaseNames.size > 0) {
				importAmbiguousImageNames = duplicateBaseNames;
				toastStore.warning(
					`${duplicateBaseNames.size} duplicate image filename(s) detected in ZIP. Use unique names or folder-qualified paths in the Picture column to match all images correctly.`
				);
			}

			// Parse data file
			if (dataFileName.toLowerCase().endsWith('.csv')) {
				// Parse CSV
				const csvText = await dataFile.async('text');
				if (!isImportSessionActive(sessionId)) return;
				await parseCSVText(csvText, undefined, undefined, { sessionId });
			} else {
				// Parse all sheets in Excel file
				const XLSX = await import('xlsx');
				if (!isImportSessionActive(sessionId)) return;
				const arrayBuffer = await dataFile.async('arraybuffer');
				if (!isImportSessionActive(sessionId)) return;
				const workbook = XLSX.read(arrayBuffer, { type: 'array' });

				let appended = false;
				for (const sheetName of workbook.SheetNames) {
					const worksheet = workbook.Sheets[sheetName];
					if (!worksheet || !worksheet['!ref']) continue;

					const xlsxNonEmptyRows = getNonEmptyExcelRows(worksheet, XLSX);
					const csvText = XLSX.utils.sheet_to_csv(worksheet, { blankrows: false });
					if (!csvText.trim()) continue;

					await parseCSVText(csvText, sheetName, undefined, {
						append: appended,
						silent: true,
						csvLineToExcelRows: xlsxNonEmptyRows,
						sessionId
					});
					if (!isImportSessionActive(sessionId)) return;
					appended = true;
				}

				if (isImportSessionActive(sessionId) && importPreviewData.length > 0) {
					toastStore.success(
						`Parsed ${importPreviewData.length} items from ${workbook.SheetNames.length} sheet(s). ${importErrors.length > 0 ? `${importErrors.length} rows have errors.` : 'Click Continue to preview.'}`
					);
				}
			}

			if (isImportSessionActive(sessionId)) {
				toastStore.success(`Found ${importImageFiles.size} image(s) in ZIP file`);
			}
		} catch (err: any) {
			if (!isImportSessionActive(sessionId)) return;
			importErrors = [`Failed to parse ZIP file: ${err.message}`];
			toastStore.error(`Failed to parse ZIP file: ${err.message}`);
			console.error('ZIP parse error:', err);
		} finally {
			if (isImportSessionActive(sessionId)) {
				importing = false;
			}
		}
	}

	function getNonEmptyExcelRows(worksheet: any, XLSX: any): number[] {
		const xlsxRowSet = new Set<number>();

		for (const addr of Object.keys(worksheet)) {
			if (addr.startsWith('!')) continue;
			const cell = worksheet[addr];
			if (cell && cell.v !== null && cell.v !== undefined && String(cell.v).trim() !== '') {
				const { r } = XLSX.utils.decode_cell(addr);
				xlsxRowSet.add(r + 1);
			}
		}

		return [...xlsxRowSet].sort((a, b) => a - b);
	}

	/**
	 * Extracts embedded images from an Excel worksheet using ExcelJS.
	 *
	 * Returns an object with two maps:
	 *  - `byRow`     – Map<1-based Excel row number, File>  (anchor-position fallback)
	 *  - `byNameKey` – Map<normalised "name|spec" composite key, File>  (primary match)
	 *
	 * The name key is built by reading the Name/Specification cells in the image's anchor
	 * row so the import parser can match images by item identity instead of relying on
	 * pixel-precise floating-image anchor positions (which ExcelJS frequently reports
	 * off by 1-2 rows for tall or merged cells).
	 */
	async function extractEmbeddedImagesFromExcel(
		data: ArrayBuffer,
		sheetName: string,
		xlsxWorksheet?: any,
		nameColIndex?: number,
		specColIndex?: number
	): Promise<{ byRow: Map<number, File>; byNameKey: Map<string, File> }> {
		const byRow = new Map<number, File>();
		const byNameKey = new Map<string, File>();

		try {
			const ExcelJS = await import('exceljs');
			const workbook = new ExcelJS.Workbook();
			await workbook.xlsx.load(data);

			const worksheet = workbook.getWorksheet(sheetName) || workbook.worksheets[0];
			if (!worksheet || typeof (worksheet as any).getImages !== 'function') {
				return { byRow, byNameKey };
			}

			const images = (worksheet as any).getImages() as any[];
			if (!images || images.length === 0) {
				return { byRow, byNameKey };
			}

			// Read a cell value from the XLSX worksheet by 1-based row and 0-based col index.
			const readXlsxCell = (rowNumber: number, colIndex: number): string => {
				if (!xlsxWorksheet || typeof colIndex !== 'number') return '';
				try {
					// Encode column index (0-based) to Excel column letter(s): 0→A, 25→Z, 26→AA …
					let col = colIndex;
					let colStr = '';
					do {
						colStr = String.fromCharCode(65 + (col % 26)) + colStr;
						col = Math.floor(col / 26) - 1;
					} while (col >= 0);
					const cellAddr = `${colStr}${rowNumber}`;
					const cell = xlsxWorksheet[cellAddr];
					return cell?.v != null ? String(cell.v).trim() : '';
				} catch {
					return '';
				}
			};

			for (const img of images) {
				const tl = img?.range?.tl;
				const br = img?.range?.br;
				const tlNativeRow = typeof tl?.nativeRow === 'number' ? tl.nativeRow : tl?.row;
				if (typeof tlNativeRow !== 'number') continue;

				const brNativeRow = typeof br?.nativeRow === 'number' ? br.nativeRow : br?.row;
				// Use vertical center of the image range to reduce off-by-one anchor effects.
				const anchorNativeRow =
					typeof brNativeRow === 'number'
						? Math.floor((tlNativeRow + brNativeRow) / 2)
						: tlNativeRow;

				// ExcelJS nativeRow is 0-based -> convert to 1-based
				const excelRowNumber = anchorNativeRow + 1;

				const imageData = workbook.getImage(img.imageId) as any;
				if (!imageData?.buffer) continue;

				const ext = String(imageData.extension || 'png').toLowerCase();
				const mime =
					ext === 'jpg' || ext === 'jpeg'
						? 'image/jpeg'
						: ext === 'gif'
							? 'image/gif'
							: ext === 'webp'
								? 'image/webp'
								: 'image/png';

				let bytes: Uint8Array | null = null;
				if (imageData.buffer instanceof Uint8Array) {
					bytes = imageData.buffer;
				} else if (imageData.buffer instanceof ArrayBuffer) {
					bytes = new Uint8Array(imageData.buffer);
				} else if (Array.isArray(imageData.buffer)) {
					bytes = new Uint8Array(imageData.buffer);
				}

				if (!bytes) continue;

				// Convert to proper ArrayBuffer for File constructor
				const arrayBuffer =
					bytes.buffer instanceof ArrayBuffer ? bytes.buffer : bytes.slice().buffer;

				// Try to read the item name from the anchor row (and ±1 neighbours) to build a
				// reliable composite key — handles minor off-by-one in ExcelJS anchor reporting.
				let resolvedNameKey = '';
				if (typeof nameColIndex === 'number' && nameColIndex >= 0) {
					for (const candidateRow of [excelRowNumber, excelRowNumber - 1, excelRowNumber + 1]) {
						if (candidateRow < 1) continue;
						const cellName = readXlsxCell(candidateRow, nameColIndex);
						if (cellName) {
							const cellSpec =
								typeof specColIndex === 'number' && specColIndex >= 0
									? readXlsxCell(candidateRow, specColIndex)
									: '';
							resolvedNameKey = getItemCompositeKey(cellName, cellSpec);
							break;
						}
					}
				}

				const embeddedFile = new File(
					[arrayBuffer],
					`excel-row-${excelRowNumber}.${ext}`,
					{ type: mime }
				);

				// Primary match: by name+spec composite key (most reliable)
				if (resolvedNameKey && !byNameKey.has(resolvedNameKey)) {
					byNameKey.set(resolvedNameKey, embeddedFile);
				}
				// Fallback match: by Excel row number
				if (!byRow.has(excelRowNumber)) {
					byRow.set(excelRowNumber, embeddedFile);
				}
			}
		} catch (err) {
			console.warn('Could not extract embedded images from Excel:', err);
		}
		return { byRow, byNameKey };
	}

	async function parseImportFile(file: File, sessionId: number) {
		try {
			if (!isImportSessionActive(sessionId)) return;
			importing = true;
			importErrors = [];
			importPreviewData = [];
			importImageFiles.clear();
			importAmbiguousImageNames = new Set();

			const fileName = file.name.toLowerCase();

			// Handle Excel files
			if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
				const XLSX = await import('xlsx');
				if (!isImportSessionActive(sessionId)) return;

				const data = await file.arrayBuffer();
				if (!isImportSessionActive(sessionId)) return;
				const workbook = XLSX.read(data, { type: 'array' });

				let appended = false;
				for (const sheetName of workbook.SheetNames) {
					const worksheet = workbook.Sheets[sheetName];
					if (!worksheet || !worksheet['!ref']) continue;

					const xlsxNonEmptyRows = getNonEmptyExcelRows(worksheet, XLSX);

					// Robust header detection: scan up to 30 lines (same algorithm as
					// parseCSVText) so spreadsheets with title rows, school headers, or
					// blank rows above the real column headers are handled correctly.
					// The column index found here maps 1-to-1 to the XLSX column letter,
					// so extractEmbeddedImagesFromExcel can read the Name cell in each
					// image's anchor row to build reliable name+spec composite keys.
					const csvText = XLSX.utils.sheet_to_csv(worksheet, { blankrows: false });
					const csvLines = csvText.split(/\r?\n/).map((l: string) => l.replace(/^\uFEFF/, ''));
					const sep = csvText.includes(';') && !csvText.includes(',') ? ';' : ',';

					const normalH = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
					const isNameH = (v: string) => {
						const n = normalH(v);
						return n === 'name' || n === 'item name' || n === 'item' || n === 'itemname';
					};
					const isKnownH = (v: string) => {
						const n = normalH(v);
						return (
							isNameH(n) ||
							n === 'category' || n === 'specification' || n === 'spec' ||
							n === 'picture' || n === 'image' || n === 'photo' ||
							n === 'quantity' || n === 'qty' || n === 'count' ||
							n === 'current count' || n === 'donations' || n === 'eom count' ||
							n === 'status' || n === 'location' || n === 'storage location' ||
							n === 'remarks' || n === 'tools or equipment' || n === 'tools'
						);
					};

					let nameColIdx = -1;
					let specColIdx = -1;

					for (let li = 0; li < Math.min(30, csvLines.length); li++) {
						const cols = csvLines[li].split(sep).map(normalH);
						if (cols.some(isNameH) && cols.filter(isKnownH).length >= 2) {
							nameColIdx = cols.findIndex(isNameH);
							specColIdx = cols.findIndex((c: string) => c === 'specification' || c === 'spec');
							break;
						}
					}

					// Extract images keyed by name+spec (primary) and by row number (fallback).
					const { byRow: imagesByExcelRow, byNameKey: imagesByNameKey } =
						await extractEmbeddedImagesFromExcel(
							data,
							sheetName,
							worksheet,
							nameColIdx >= 0 ? nameColIdx : undefined,
							specColIdx >= 0 ? specColIdx : undefined
						);

					if (!csvText.trim()) continue;

					await parseCSVText(csvText, sheetName, imagesByExcelRow, {
						append: appended,
						silent: true,
						csvLineToExcelRows: xlsxNonEmptyRows,
						sessionId,
						embeddedImagesByNameKey: imagesByNameKey
					});
					if (!isImportSessionActive(sessionId)) return;
					appended = true;
				}

				if (isImportSessionActive(sessionId) && importPreviewData.length > 0) {
					toastStore.success(
						`Parsed ${importPreviewData.length} items from ${workbook.SheetNames.length} sheet(s). ${importErrors.length > 0 ? `${importErrors.length} rows have errors.` : 'Click Continue to preview.'}`
					);
				}
			} else {
				// Handle CSV files
				const text = await file.text();
				if (!isImportSessionActive(sessionId)) return;
				await parseCSVText(text, undefined, undefined, { sessionId });
			}
		} catch (err: any) {
			if (!isImportSessionActive(sessionId)) return;
			importErrors = [`Failed to parse file: ${err.message}`];
			toastStore.error(`Failed to parse file: ${err.message}`);
			console.error('File parse error:', err);
		} finally {
			if (isImportSessionActive(sessionId)) {
				importing = false;
			}
		}
	}

	// Drag and drop handlers
	function handleDragEnter(e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		isDraggingOver = true;
	}

	function handleDragOver(e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		isDraggingOver = true;
	}

	function handleDragLeave(e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		const target = e.currentTarget as HTMLElement;
		const related = e.relatedTarget as Node;
		if (!target.contains(related)) {
			isDraggingOver = false;
		}
	}

	async function handleDrop(e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		isDraggingOver = false;

		const files = e.dataTransfer?.files;
		if (!files || files.length === 0) return;

		const file = files[0];
		if (!(await validateImportFile(file))) return;

		const fileName = file.name.toLowerCase();
		const sessionId = ++importSessionId;

		importFile = file;

		// Handle ZIP files differently
		if (fileName.endsWith('.zip')) {
			await parseZipFile(file, sessionId);
		} else {
			await parseImportFile(file, sessionId);
		}
	}

	async function parseCSVText(
		text: string,
		categoryFromSheet?: string,
		embeddedImagesByExcelRow?: Map<number, File>,
		options?: {
			append?: boolean;
			silent?: boolean;
			csvLineToExcelRows?: number[];
			sessionId?: number;
			/** Name+spec keyed embedded images (primary match, more reliable than row anchor). */
			embeddedImagesByNameKey?: Map<string, File>;
		}
	) {
		try {
			const sessionId = options?.sessionId;
			if (typeof sessionId === 'number' && !isImportSessionActive(sessionId)) return;
			importing = true;

			const append = options?.append === true;
			const silent = options?.silent === true;
			const existingPreview = append ? importPreviewData : [];
			const existingErrors = append ? importErrors : [];

			if (!append) {
				importErrors = [];
				importPreviewData = [];
			}

			const lines = text.split(/\r?\n/).map((line) => line.replace(/^\uFEFF/, ''));

			if (lines.length < 2) {
				if (typeof sessionId === 'number' && !isImportSessionActive(sessionId)) return;
				importErrors = ['File is empty or contains no data rows'];
				toastStore.error('File is empty or contains no data rows');
				return;
			}

			// Parse CSV (handle both comma and semicolon separators)
			const separator = text.includes(';') && !text.includes(',') ? ';' : ',';

			const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

			const isNameHeader = (value: string) => {
				const v = normalizeHeader(value);
				return v === 'name' || v === 'item name' || v === 'item' || v === 'itemname';
			};

			const isKnownHeader = (value: string) => {
				const v = normalizeHeader(value);
				return (
					isNameHeader(v) ||
					v === 'category' ||
					v === 'specification' ||
					v === 'spec' ||
					v === 'tools or equipment' ||
					v === 'tools/equipment' ||
					v === 'tools' ||
					v === 'equipment' ||
					v === 'picture' ||
					v === 'image' ||
					v === 'photo' ||
					v === 'quantity' ||
					v === 'qty' ||
					v === 'count' ||
					v === 'current count' ||
					v === 'donations' ||
					v === 'donation' ||
					v === 'eom count' ||
					v === 'status' ||
					v === 'location' ||
					v === 'storage location' ||
					v === 'storage' ||
					v === 'min stock' ||
					v === 'minimum stock' ||
					v === 'reorder point' ||
					v === 'reorder level' ||
					v === 'remarks' ||
					v === 'remark' ||
					v === 'notes' ||
					v === 'note' ||
					v === 'variance/overage' ||
					v === 'variance overage'
				);
			};

			let headerLineIndex = -1;
			let rawHeaders: string[] = [];
			let headers: string[] = [];

			// Find the row that looks like a real table header (name + at least one other known header)
			for (let i = 0; i < Math.min(30, lines.length); i++) {
				const candidateRaw = parseCSVLine(lines[i], separator);
				const candidate = candidateRaw.map(normalizeHeader);
				const hasName = candidate.some(isNameHeader);
				const knownCount = candidate.filter(isKnownHeader).length;

				if (hasName && knownCount >= 2) {
					headerLineIndex = i;
					rawHeaders = candidateRaw;
					headers = candidate;
					break;
				}
			}

			if (headerLineIndex === -1) {
				importErrors = [
					'Could not detect the header row. Ensure one row contains columns like Name, Specification, Current Count, and Donations.'
				];
				toastStore.error('Could not detect header row in file');
				return;
			}

			const dataLineIndexes = Array.from(
				{ length: lines.length - (headerLineIndex + 1) },
				(_, offset) => headerLineIndex + 1 + offset
			).filter((lineIndex) => {
				const values = parseCSVLine(lines[lineIndex], separator);
				return values.length > 0 && values.some((v) => v.trim() !== '');
			});

			const nonEmptyLineIndexes = Array.from(
				{ length: lines.length },
				(_, lineIndex) => lineIndex
			).filter((lineIndex) => {
				const values = parseCSVLine(lines[lineIndex], separator);
				return values.length > 0 && values.some((v) => v.trim() !== '');
			});

			const lineIndexToNonEmptyPosition = new Map<number, number>();
			nonEmptyLineIndexes.forEach((lineIndex, position) => {
				lineIndexToNonEmptyPosition.set(lineIndex, position);
			});

			if (dataLineIndexes.length === 0) {
				importErrors = ['File is empty or contains no data rows'];
				toastStore.error('File is empty or contains no data rows');
				return;
			}

			const headerMap: Record<string, number> = {};
			headers.forEach((header, index) => {
				if (isNameHeader(header) && headerMap.name === undefined) {
					headerMap.name = index;
				} else if (
					(header === 'category' || header.includes('category')) &&
					headerMap.category === undefined
				) {
					headerMap.category = index;
				} else if (
					(header === 'eom count' || header.replace(/\s+/g, '') === 'eomcount') &&
					headerMap.eomcount === undefined
				) {
					headerMap.eomcount = index;
				} else if (
					(header === 'donations' || header === 'donation') &&
					headerMap.donations === undefined
				) {
					headerMap.donations = index;
				} else if (
					(header === 'current count' ||
						header.replace(/\s+/g, '') === 'currentcount' ||
						header === 'quantity' ||
						header === 'qty' ||
						header === 'count') &&
					headerMap.quantity === undefined
				) {
					headerMap.quantity = index;
				} else if (
					(header === 'specification' || header === 'spec') &&
					headerMap.specification === undefined
				) {
					headerMap.specification = index;
				} else if (
					(header === 'tools or equipment' ||
						header === 'tools/equipment' ||
						header === 'tools' ||
						header === 'equipment') &&
					headerMap.toolsorequipment === undefined
				) {
					headerMap.toolsorequipment = index;
				} else if (
					(header === 'picture' || header === 'image' || header === 'photo') &&
					headerMap.picture === undefined
				) {
					headerMap.picture = index;
				} else if (
					(header === 'remarks' ||
						header === 'remark' ||
						header === 'notes' ||
						header === 'note') &&
					headerMap.remarks === undefined
				) {
					headerMap.remarks = index;
				} else if (
					(header === 'location' || header === 'storage location' || header === 'storage') &&
					headerMap.location === undefined
				) {
					headerMap.location = index;
				} else if (
					(header === 'min stock' ||
						header === 'minimum stock' ||
						header === 'reorder point' ||
						header === 'reorder level') &&
					headerMap.minstock === undefined
				) {
					headerMap.minstock = index;
				}
			});

			if (headerMap.name === undefined) {
				importErrors = [`Missing required column: Name (found: ${rawHeaders.join(', ')})`];
				toastStore.error('Missing required column: Name');
				return;
			}

			const parsedData: any[] = [...existingPreview];
			const errors: string[] = [...existingErrors];
			const consumedEmbeddedImageRows = new Set<number>();
			const categoryNameSet = new Set(categories.map((c) => normalizeKeyPart(c.name)));
			const existingInventoryByCompositeKey = new Map<string, InventoryItem>();
			for (const existingItem of items) {
				existingInventoryByCompositeKey.set(
					getItemCompositeKey(existingItem.name, existingItem.specification),
					existingItem
				);
			}
			const seenKeys = new Set<string>(
				existingPreview.map((row: any) => getItemCompositeKey(row.name, row.specification))
			); // track name+specification composites across the full import preview

			// Start from the line after the header row
			for (let i = headerLineIndex + 1; i < lines.length; i++) {
				if ((i - headerLineIndex) % IMPORT_PARSE_YIELD_EVERY === 0) {
					if (typeof sessionId === 'number' && !isImportSessionActive(sessionId)) return;
					await yieldToMainThread();
				}

				const values = parseCSVLine(lines[i], separator);
				const nonEmptyPosition = lineIndexToNonEmptyPosition.get(i);
				const sourceRowNumber =
					typeof nonEmptyPosition === 'number'
						? (options?.csvLineToExcelRows?.[nonEmptyPosition] ?? i + 1)
						: i + 1;

				// Skip completely empty lines
				if (values.length === 0 || values.every((v) => !v.trim())) {
					continue;
				}

				// Extract values using header map
				const valueAt = (key: string) => {
					const idx = headerMap[key];
					return idx !== undefined ? values[idx]?.trim() || '' : '';
				};

				const name = valueAt('name');
				const rawCategory = valueAt('category');
				const quantityValue = valueAt('quantity');
				const specification = valueAt('specification');
				const toolsorequipment = valueAt('toolsorequipment');
				const eomcount = valueAt('eomcount');
				const donationsValue = valueAt('donations');
				const minStockValue = valueAt('minstock');
				const locationValue = valueAt('location');
				let pictureRef = valueAt('picture');
				const rawPictureRef = pictureRef;
				const remarks = valueAt('remarks');
				const category = categoryFromSheet || rawCategory;

				const providedFlags = {
					category:
						!!categoryFromSheet || (headerMap['category'] !== undefined && rawCategory !== ''),
					quantity: headerMap['quantity'] !== undefined && quantityValue !== '',
					specification: headerMap['specification'] !== undefined && specification !== '',
					toolsOrEquipment: headerMap['toolsorequipment'] !== undefined && toolsorequipment !== '',
					eomCount: headerMap['eomcount'] !== undefined && eomcount !== '',
					donations: headerMap['donations'] !== undefined && donationsValue !== '',
					minStock: headerMap['minstock'] !== undefined && minStockValue !== '',
					location: headerMap['location'] !== undefined && locationValue !== '',
					picture: headerMap['picture'] !== undefined && pictureRef !== '',
					remarks: headerMap['remarks'] !== undefined && remarks !== ''
				};

				// Skip rows without a name - they're not valid items
				if (!name || name.trim() === '') {
					errors.push(`Row ${sourceRowNumber}: Name is required`);
					continue;
				}

				// Validate row
				const rowErrors: string[] = [];
				if (!category) rowErrors.push('Category is required (use sheet name or Category column)');

				if (rawPictureRef) {
					const normalizedPictureRef = rawPictureRef.replace(/\\/g, '/').toLowerCase();
					const pictureBaseName = normalizedPictureRef.split('/').pop() || normalizedPictureRef;
					if (
						importAmbiguousImageNames.has(pictureBaseName) &&
						!normalizedPictureRef.includes('/')
					) {
						rowErrors.push(
							'Picture filename is duplicated in ZIP. Use folder-qualified path in Picture column or unique filenames.'
						);
					}
				}

				// Check for duplicate using name+specification composite (same name with different spec = different item)
				const nameLower = normalizeKeyPart(name);
				const specLower = normalizeKeyPart(specification);
				const compositeKey = getItemCompositeKey(name, specification);
				const isDuplicateInFile = seenKeys.has(compositeKey);
				if (isDuplicateInFile) {
					rowErrors.push('Duplicate: same name and specification appears earlier in this file');
				}
				seenKeys.add(compositeKey);

				// Check if item already exists in inventory (same name + same spec, case-insensitive).
				// Existing items are allowed and will be updated during import.
				const existingInventoryItem = existingInventoryByCompositeKey.get(compositeKey);
				const alreadyExistsInInventory = !!existingInventoryItem;

				// Parse quantity - default to 1 if not provided
				const quantity = providedFlags.quantity ? parseInt(quantityValue, 10) : 1;
				if (providedFlags.quantity && (isNaN(quantity) || quantity < 0)) {
					rowErrors.push('Quantity/Current Count must be a valid number');
				}

				const parsedEomCount = providedFlags.eomCount ? parseInt(eomcount, 10) : 0;
				if (providedFlags.eomCount && (isNaN(parsedEomCount) || parsedEomCount < 0)) {
					rowErrors.push('EOM Count must be a valid number');
				}

				const parsedDonations = providedFlags.donations ? parseInt(donationsValue, 10) : 0;
				if (providedFlags.donations && (isNaN(parsedDonations) || parsedDonations < 0)) {
					rowErrors.push('Donations must be a valid number');
				}

				const parsedMinStock = providedFlags.minStock ? parseInt(minStockValue, 10) : 0;
				if (providedFlags.minStock && (isNaN(parsedMinStock) || parsedMinStock < 0)) {
					// Min Stock validation removed - property not in InventoryItem type
				}

				const parsedLocation = providedFlags.location ? locationValue : '';

				// Handle Picture column - support URL or filename
				let hasImage = false;
				let imageSource = '';

				// Check for embedded Excel images — try name+spec key first (reliable),
				// then fall back to Excel row-anchor position (best-effort).
				const excelRowForLine =
					typeof nonEmptyPosition === 'number'
						? options?.csvLineToExcelRows?.[nonEmptyPosition]
						: undefined;

				if (!pictureRef && (options?.embeddedImagesByNameKey || embeddedImagesByExcelRow)) {
					let embeddedFile: File | undefined;

					// Stage 1: match by item name + specification composite key
					if (options?.embeddedImagesByNameKey && name) {
						const nameKey = getItemCompositeKey(name, specification);
						embeddedFile = options.embeddedImagesByNameKey.get(nameKey);
					}

					// Stage 2: fall back to row-anchor position
					if (!embeddedFile && embeddedImagesByExcelRow && typeof excelRowForLine === 'number') {
						const candidateRows = [excelRowForLine, excelRowForLine - 1, excelRowForLine + 1];
						for (const candidateRow of candidateRows) {
							if (
								embeddedImagesByExcelRow.has(candidateRow) &&
								!consumedEmbeddedImageRows.has(candidateRow)
							) {
								embeddedFile = embeddedImagesByExcelRow.get(candidateRow);
								consumedEmbeddedImageRows.add(candidateRow);
								break;
							}
						}
					}

					if (embeddedFile) {
						const embeddedKey = `excel_name_${getItemCompositeKey(name, specification)}_${embeddedFile.name}`;
						importImageFiles.set(embeddedKey.toLowerCase(), embeddedFile);
						pictureRef = embeddedKey;
						hasImage = true;
						imageSource = 'excel';
					}
				}

				if (pictureRef) {
					// Check if it's a URL
					if (pictureRef.startsWith('http://') || pictureRef.startsWith('https://')) {
						hasImage = true;
						imageSource = 'url';
					}
					// Check if it matches an uploaded image file
					else if (importImageFiles.has(pictureRef.toLowerCase())) {
						hasImage = true;
						imageSource = pictureRef.toLowerCase().startsWith('excel_row_') ? 'excel' : 'zip';
					}
					// Check with common extensions
					else {
						const withExt = ['.jpg', '.jpeg', '.png', '.gif', '.webp']
							.map((ext) => pictureRef + ext)
							.find((fileName) => importImageFiles.has(fileName.toLowerCase()));

						if (withExt) {
							pictureRef = withExt;
							hasImage = true;
							imageSource = 'zip';
						}
					}
				}

				const normalizedCategory = normalizeKeyPart(category);
				const normalizedTools = normalizeKeyPart(toolsorequipment || '');
				const normalizedLocation = normalizeKeyPart(parsedLocation);

				const changedFields: string[] = [];
				let importAction: 'create' | 'update' | 'no-change' | 'error' =
					rowErrors.length > 0 ? 'error' : 'create';

				if (existingInventoryItem && rowErrors.length === 0) {
					if (
						providedFlags.category &&
						normalizeKeyPart(existingInventoryItem.category) !== normalizedCategory
					)
						changedFields.push('category');
					if (
						providedFlags.toolsOrEquipment &&
						normalizeKeyPart(existingInventoryItem.toolsOrEquipment || '') !== normalizedTools
					)
						changedFields.push('tools/equipment');
					if (providedFlags.quantity && (existingInventoryItem.quantity ?? 0) !== quantity)
						changedFields.push('quantity');
					if (providedFlags.eomCount && (existingInventoryItem.eomCount ?? 0) !== parsedEomCount)
						changedFields.push('eomCount');
					if (providedFlags.donations && (existingInventoryItem.donations ?? 0) !== parsedDonations)
						changedFields.push('donations');
					if (existingInventoryItem.archived) changedFields.push('archived->active');

					if (hasImage) {
						if (imageSource === 'url') {
							if ((existingInventoryItem.picture || '') !== pictureRef)
								changedFields.push('picture');
						} else {
							// ZIP/Excel images are uploaded to a new URL, so treat as a picture update.
							changedFields.push('picture');
						}
					}

					importAction = changedFields.length > 0 ? 'update' : 'no-change';
				}

				const rowData: any = {
					name: name,
					category: category,
					quantity: quantity,
					donations: parsedDonations,
					specification: specification || '',
					toolsOrEquipment: toolsorequipment || '',
					eomCount: providedFlags.eomCount ? parsedEomCount : undefined,
					remarks: remarks || '',
					currentCount: getCurrentCount(quantity, parsedDonations),
					_rowNumber: sourceRowNumber,
					_errors: rowErrors,
					_valid: rowErrors.length === 0,
					_pictureRef: pictureRef,
					_hasImage: hasImage,
					_imageSource: imageSource,
					_categoryExists: categoryNameSet.has(normalizedCategory),
					_isDuplicateInFile: isDuplicateInFile,
					_alreadyExists: alreadyExistsInInventory,
					_existingItemId: existingInventoryItem?.id,
					_importAction: importAction,
					_changedFields: changedFields,
					_provided: providedFlags
				};

				parsedData.push(rowData);

				if (rowErrors.length > 0) {
					errors.push(`Row ${sourceRowNumber}: ${rowErrors.join(', ')}`);
				}
			}

			if (typeof sessionId === 'number' && !isImportSessionActive(sessionId)) return;
			importPreviewData = parsedData;
			importErrors = errors;

			// Show success toast
			if (parsedData.length > 0 && !silent) {
				toastStore.success(
					`Parsed ${parsedData.length} items. ${errors.length > 0 ? `${errors.length} rows have errors.` : 'Click Continue to preview.'}`
				);
			}
		} catch (err: any) {
			const sessionId = options?.sessionId;
			if (typeof sessionId === 'number' && !isImportSessionActive(sessionId)) return;
			importErrors = [`Failed to parse file: ${err.message}`];
			toastStore.error(`Failed to parse file: ${err.message}`);
			console.error('Import parse error:', err);
		} finally {
			const sessionId = options?.sessionId;
			if (typeof sessionId === 'number' && !isImportSessionActive(sessionId)) return;
			importing = false;
		}
	}

	function parseCSVLine(line: string, separator: string): string[] {
		const result: string[] = [];
		let current = '';
		let inQuotes = false;

		for (let i = 0; i < line.length; i++) {
			const char = line[i];
			const nextChar = line[i + 1];

			if (char === '"') {
				if (inQuotes && nextChar === '"') {
					current += '"';
					i++; // Skip next quote
				} else {
					inQuotes = !inQuotes;
				}
			} else if (char === separator && !inQuotes) {
				result.push(current);
				current = '';
			} else {
				current += char;
			}
		}

		result.push(current);
		return result;
	}

	async function handleImportConfirm() {
		const validItems = processedImportPreviewData.filter((item) => item._valid && item._selected !== false);
		const actionableItems = processedImportPreviewData.filter(
			(item) => item._importAction === 'create' || item._importAction === 'update'
		);
		const noChangeCount = processedImportPreviewData.filter(
			(item) => item._importAction === 'no-change'
		).length;

		if (validItems.length === 0) {
			toastStore.error('No valid equipment to import');
			return;
		}

		if (actionableItems.length === 0) {
			toastStore.info('No changes detected. All valid rows already match existing inventory.');
			return;
		}

		const confirmed = await confirmStore.warning(
			`Apply ${actionableItems.length} change${actionableItems.length > 1 ? 's' : ''}? ${noChangeCount > 0 ? `${noChangeCount} row(s) have no changes.` : ''} ${importErrors.length > 0 ? `${importErrors.length} row(s) will be skipped due to errors.` : ''}`.trim(),
			'Confirm Import',
			'Import',
			'Cancel'
		);

		if (!confirmed) return;

		try {
			importing = true;
			importProgress.total = validItems.length;
			importProgress.current = 0;
			let createdCount = 0;
			let updatedCount = 0;
			let failCount = 0;

			// Collect unique categories from import data
			const uniqueCategories = [...new Set(validItems.map((item) => item.category))];
			const categoriesByName = new Map(categories.map((c) => [normalizeKeyPart(c.name), c]));

			// Create missing categories first
			const categoryMap = new Map<string, InventoryCategory>();

			for (const categoryName of uniqueCategories) {
				const normalizedCategoryName = normalizeKeyPart(categoryName);
				const existing = categoriesByName.get(normalizedCategoryName);
				if (existing) {
					categoryMap.set(normalizedCategoryName, existing);
				} else {
					// Create new category
					try {
						importProgress.message = `Creating category: ${categoryName}...`;
						const newCategory = await inventoryCategoriesAPI.create({
							name: categoryName,
							description: `Auto-created from import`
						});
						categories.push(newCategory);
						categoriesByName.set(normalizedCategoryName, newCategory);
						categoryMap.set(normalizedCategoryName, newCategory);
						toastStore.success(`Created category: ${categoryName}`);
					} catch (err: any) {
						console.error(`Failed to create category "${categoryName}":`, err);
						toastStore.error(`Failed to create category: ${categoryName}`);
					}
				}
			}

			const existingItemsByKey = new Map<string, InventoryItem>();
			for (const existingItem of items) {
				existingItemsByKey.set(
					getItemCompositeKey(existingItem.name, existingItem.specification),
					existingItem
				);
			}

			// Pre-upload unique local images concurrently to optimize performance (only if selectedImportFields.picture is true)
			const localImageRefsToUpload = new Set<string>();
			if (selectedImportFields.picture) {
				for (const item of validItems) {
					if (item._hasImage && (item._imageSource === 'zip' || item._imageSource === 'excel')) {
						const ref = item._pictureRef.toLowerCase();
						if (importImageFiles.has(ref)) {
							localImageRefsToUpload.add(ref);
						}
					}
				}
			}

			const uploadedImagesMap = new Map<string, string>();
			const localImageRefsArray = [...localImageRefsToUpload];
			let imagesUploadedCount = 0;

			if (localImageRefsArray.length > 0) {
				await runWithConcurrency(
					localImageRefsArray,
					6, // Safe, industry-standard concurrency factor
					async (ref) => {
						const imageFile = importImageFiles.get(ref);
						if (imageFile) {
							try {
								imagesUploadedCount++;
								importProgress.message = `Uploading image ${imagesUploadedCount}/${localImageRefsArray.length}: ${imageFile.name}...`;
								const uploadResult = await uploadInventoryImage(imageFile);
								uploadedImagesMap.set(ref, uploadResult.url);
							} catch (err: any) {
								console.error(`Failed to upload image for ${ref}:`, err);
							}
						}
					}
				);
			}

			const preparedCreateItems: Array<{ rowNumber: number; name: string; data: any }> = [];
			const preparedUpdateItems: Array<{ rowNumber: number; name: string; id: string; data: any }> =
				[];

			// Reset progress count for database operations
			importProgress.current = 0;

			for (const item of validItems) {
				try {
					importProgress.current++;
					importProgress.message = `Preparing ${item.name} (${importProgress.current}/${importProgress.total})`;

					// Get category from map (already exists or just created)
					const category = categoryMap.get(item.category.toLowerCase());

					// Handle image url resolution
					let pictureUrl = '';

					if (item._hasImage) {
						if (item._imageSource === 'url') {
							// Validate URL format
							try {
								new URL(item._pictureRef);
								pictureUrl = item._pictureRef;
							} catch {
								console.warn(`Invalid image URL for ${item.name}: ${item._pictureRef}`);
							}
						} else if (item._imageSource === 'zip' || item._imageSource === 'excel') {
							// Resolve to pre-uploaded image URL
							const ref = item._pictureRef.toLowerCase();
							pictureUrl = uploadedImagesMap.get(ref) || '';
						}
					}

					const itemData = {
						name: item.name,
						category: category?.name || item.category,
						categoryId: category?.id,
						specification: item.specification || '',
						toolsOrEquipment: item.toolsOrEquipment || '',
						quantity: item.quantity,
						donations: item.donations ?? 0,
						eomCount: item.eomCount,
						minStock: item.minStock,
						location: item.location || ''
					};

					const importKey = getItemCompositeKey(itemData.name, itemData.specification);
					const existingItem = existingItemsByKey.get(importKey);

					if (existingItem) {
						const updateData: any = {};
						const provided = item._provided || {};

						if (
							selectedImportFields.category &&
							provided.category &&
							(existingItem.category || '') !== (itemData.category || '')
						) {
							updateData.category = itemData.category;
							updateData.categoryId = itemData.categoryId;
						}
						if (
							selectedImportFields.toolsOrEquipment &&
							provided.toolsOrEquipment &&
							(existingItem.toolsOrEquipment || '') !== (itemData.toolsOrEquipment || '')
						) {
							updateData.toolsOrEquipment = itemData.toolsOrEquipment;
						}
						if (
							selectedImportFields.quantity &&
							provided.quantity &&
							(existingItem.quantity ?? 0) !== (itemData.quantity ?? 0)
						) {
							updateData.quantity = itemData.quantity;
						}
						if (
							selectedImportFields.eomCount &&
							provided.eomCount &&
							(existingItem.eomCount ?? 0) !== (itemData.eomCount ?? 0)
						) {
							updateData.eomCount = itemData.eomCount;
						}
						if (
							selectedImportFields.donations &&
							provided.donations &&
							(existingItem.donations ?? 0) !== (itemData.donations ?? 0)
						) {
							updateData.donations = itemData.donations;
						}

						if (existingItem.archived) {
							updateData.archived = false;
						}

						// Replace image only when a new image is provided, is different and Image update is checked.
						if (
							selectedImportFields.picture &&
							pictureUrl &&
							pictureUrl !== existingItem.picture
						) {
							updateData.picture = pictureUrl;
							updateData.replacePicture = true;
						}

						if (Object.keys(updateData).length > 0) {
							preparedUpdateItems.push({
								rowNumber: item._rowNumber,
								name: itemData.name,
								id: existingItem.id,
								data: updateData
							});
						}
					} else {
						preparedCreateItems.push({
							rowNumber: item._rowNumber,
							name: itemData.name,
							data: {
								...itemData,
								picture: pictureUrl
							}
						});
					}
				} catch (err: any) {
					console.error(`Failed to import row ${item._rowNumber}:`, err);
					failCount++;
				}
			}

			await runWithConcurrency(
				preparedUpdateItems,
				IMPORT_UPDATE_CONCURRENCY,
				async (entry, index) => {
					try {
						importProgress.message = `Updating items (${index + 1}/${preparedUpdateItems.length})`;
						await updateInventoryItemWithRetry(entry.id, entry.data);
						updatedCount++;
					} catch (updateErr: any) {
						console.error(`Failed to update row ${entry.rowNumber} (${entry.name}):`, updateErr);
						failCount++;
					}
				}
			);

			for (let i = 0; i < preparedCreateItems.length; i += IMPORT_BATCH_SIZE) {
				const batch = preparedCreateItems.slice(i, i + IMPORT_BATCH_SIZE);
				const batchNumber = Math.floor(i / IMPORT_BATCH_SIZE) + 1;
				const totalBatches = Math.ceil(preparedCreateItems.length / IMPORT_BATCH_SIZE);
				importProgress.message = `Creating batch ${batchNumber}/${totalBatches}...`;

				try {
					const response = await inventoryItemsAPI.bulkCreate({
						items: batch.map((entry) => entry.data)
					});

					createdCount += response.createdCount;
					failCount += response.failedCount;

					if (response.failures.length > 0) {
						for (const failure of response.failures) {
							const failedItem = batch[failure.index];
							console.error(
								`Failed to import row ${failedItem?.rowNumber ?? '?'} (${failedItem?.name ?? 'unknown'}): ${failure.error}`
							);
						}
					}
				} catch (batchErr: any) {
					console.error(
						`Bulk batch ${batchNumber} failed, falling back to per-item import`,
						batchErr
					);

					await runWithConcurrency(batch, IMPORT_UPDATE_CONCURRENCY, async (entry) => {
						try {
							await createInventoryItemWithRetry(entry.data);
							createdCount++;
						} catch (singleErr: any) {
							console.error(
								`Fallback failed for row ${entry.rowNumber} (${entry.name}):`,
								singleErr
							);
							failCount++;
						}
					});
				}
			}

			const successCount = createdCount + updatedCount;

			if (successCount > 0) {
				// Complete cache reset
				inventoryStore.reset();

				// Clear all filters
				selectedCategory = null;
				query = '';

				// Delay to ensure database writes are fully committed
				await new Promise((resolve) => setTimeout(resolve, 150));

				// Force complete reload with direct API calls
				try {
					loading = true;

					// Direct API calls bypassing cache
					const [allFetchedItems, categoriesResponse] = await Promise.all([
						fetchAllInventoryItems(true),
						inventoryCategoriesAPI.getAll({ includeArchived: true })
					]);

					items = allFetchedItems;
					categories = categoriesResponse.categories;

					// Update store cache
					inventoryStore.setItems(allFetchedItems);
					inventoryStore.setCategories(categoriesResponse.categories);
				} catch (reloadErr: any) {
					console.error('Failed to reload after import:', reloadErr);
					toastStore.error('Import succeeded but failed to refresh. Please reload the page.');
				} finally {
					loading = false;
				}
			}

			importStep = 'complete';
			importProgress.message = 'Import complete!';

			if (failCount === 0) {
				toastStore.success(`Import complete: ${createdCount} created, ${updatedCount} updated`);
			} else {
				toastStore.warning(
					`Import complete: ${createdCount} created, ${updatedCount} updated, ${failCount} failed`
				);
			}

			// Switch to all items tab to show results
			switchTab('all-items');

			// Close modal after delay
			setTimeout(() => {
				closeImportModal();
			}, 2000);
		} catch (err: any) {
			toastStore.error('Import failed: ' + err.message);
			console.error('Import error:', err);
		} finally {
			importing = false;
			importProgress = { current: 0, total: 0, message: '' };
		}
	}

	function downloadTemplate() {
		const template = `Name,Category,Specification,Tools or Equipment,Picture,Current Count,Donations,EOM Count,Remarks
Chef Knife,Tools,8-inch stainless steel,Tools,https://example.com/knife.jpg,10,2,10,Sharp and ready
Mixing Bowl,Tools,Stainless steel 5L,Tools,,5,0,5,Ready to use
Kitchen Stove,Equipment,4-burner with oven,Equipment,,2,1,2,Station 1`;

		const blob = new Blob([template], { type: 'text/csv;charset=utf-8;' });
		const link = document.createElement('a');
		link.href = URL.createObjectURL(blob);
		link.download = 'inventory_import_template.csv';
		link.click();
		URL.revokeObjectURL(link.href);

		toastStore.success(
			'Template downloaded. Replace the example rows with your own equipment.'
		);
	}

	// --- Stock reconciliation -------------------------------------------------
	// A discrepancy means units were handed over that the recorded count could
	// not cover. Clearing it requires a physical recount, so the custodian is
	// asked for the real number rather than the figure simply being zeroed.
	let reconcileItem = $state<InventoryItem | null>(null);
	let reconcileCount = $state<string | number>('');
	let reconcileNotes = $state('');
	let reconcileSaving = $state(false);

	function openReconcileModal(item: InventoryItem): void {
		reconcileItem = item;
		reconcileCount = String(stockOf(item).onShelf);
		reconcileNotes = '';
	}

	function closeReconcileModal(): void {
		reconcileItem = null;
		reconcileCount = '';
		reconcileNotes = '';
	}

	async function submitReconcile(): Promise<void> {
		if (!reconcileItem || reconcileSaving) return;

		// the number box gives back a number (or '' / null when empty), not always text
		const raw = String(reconcileCount ?? '').trim();
		const counted = raw === '' ? undefined : Number(raw);
		if (counted !== undefined && (!Number.isFinite(counted) || counted < 0)) {
			toastStore.error('Enter a valid counted quantity.', 'Invalid count');
			return;
		}

		reconcileSaving = true;
		try {
			await inventoryItemsAPI.reconcileStock(reconcileItem.id, {
				countedQuantity: counted,
				notes: reconcileNotes.trim() || undefined
			});
			toastStore.success('Count saved.', reconcileItem.name);
			closeReconcileModal();
			inventoryStore.invalidateAll();
			await loadInventoryProgressive(true);
		} catch (error) {
			toastStore.error(
				error instanceof Error ? error.message : 'Failed to reconcile the count.',
				'Could not save the count'
			);
		} finally {
			reconcileSaving = false;
		}
	}
</script>

<svelte:head>
	<title>Inventory Management - CHTM Cooks</title>
</svelte:head>

{#snippet eqCard(item: InventoryItem, facts: [string, string | number][], status?: ReturnType<typeof getItemStatus>)}
	<span class="eph" style="--s:44px">{#if item.picture}<img src={sizedItemImage(item.picture, 96)} alt="" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
	<div class="mctx-t"><b>{item.name}</b><small>{item.category || '—'}</small></div>
	<dl class="mfacts">
		{#each facts as [k, v] (k)}<div><dt>{k}</dt><dd>{v}</dd></div>{/each}
		{#if status}<div><dt>Status</dt><dd><span class="badge {statusTone(status)}">{statusText(status)}</span></dd></div>{/if}
	</dl>
{/snippet}

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1 data-tour="{role}-inventory-header">Inventory</h1>
			<p class="sub">Kitchen laboratory equipment and how many pieces are on the shelf.</p>
		</div>
		<div class="acts">
			{#if canManage}
				<button type="button" class="btn" title="Add or update equipment in bulk from a spreadsheet" onclick={openImportModal} disabled={loading}><Upload size={16} />Import equipment</button>
			{/if}
			<button type="button" class="btn" title="Download the inventory as a spreadsheet" onclick={() => (showExportModal = true)} disabled={isExporting || loading}><Download size={16} />Export</button>
			{#if canManage}
				<button type="button" class="btn primary" onclick={openAddItemModal} disabled={loading}><Plus size={16} />Add new equipment</button>
			{/if}
		</div>
		<!-- Equipment details: slides in from the right so the list stays in view. -->
		<SidePanel
			open={!!panelItem}
			title={panelDrill ? `${panelDrill.n} ${panelDrill.label.toLowerCase()}` : (panelItem?.name ?? '')}
			tone={panelDrill ? 'pink' : panelItem ? (getItemStatus(panelItem) === 'Out of Stock' ? 'red' : getItemStatus(panelItem) === 'Low Stock' ? 'amber' : 'green') : 'pink'}
			onclose={closeModal}
		>
			{#snippet media()}
				{#if panelDrill}
					<span class="picon"><List size={24} /></span>
				{:else if panelItem}
					<button type="button" class="eph lg" style="--s:52px" onclick={openFullImage} disabled={!panelItem.picture} aria-label="View a photo of {panelItem.name}">
						{#if panelItem.picture}<img src={sizedItemImage(panelItem.picture, 160)} alt="" />{:else}<ItemImagePlaceholder size="md" />{/if}
					</button>
				{/if}
			{/snippet}
			{#snippet subtitle()}
				{#if panelDrill && panelItem}
					{panelItem.name} · {panelDrill.scope}
				{:else if panelItem}
					{[formatSpecification(panelItem.specification), panelItem.category].filter(Boolean).join(' · ')}{#if panelItem.isrequired}{' · '}<span class="badge t-violet">Required</span>{/if}
				{/if}
			{/snippet}
			{#snippet badges()}
				{#if panelItem && !panelDrill}
					{@const st = getItemStatus(panelItem)}
					<span class="badge {st === 'Out of Stock' ? 't-red' : st === 'Low Stock' ? 't-amber' : st === 'Archived' ? 't-gray' : 't-green'}">{statusText(st)}</span>
				{/if}
			{/snippet}
			{#if panelItem}
				<EquipmentPanel
					item={panelItem}
					{canManage}
					basePath="/{role}"
					bind:drill={panelDrill}
					onItemChange={(updated) => {
						selectedItem = updated;
						items = items.map((i) => (i.id === updated.id ? updated : i));
						inventoryStore.setItems(items);
					}}
					onToggleRequired={() => panelItem && togglerequiredStatus(panelItem)}
					onArchive={() => panelItem && archiveItem(panelItem)}
					onDelete={() => panelItem && deleteItem(panelItem)}
					onFixCount={() => panelItem && openReconcileModal(panelItem)}
				/>
			{/if}
			{#snippet footer()}
				{#if panelDrill}
					{#if panelDrill.kind === 'piece'}
						<button type="button" class="btn primary" onclick={() => (panelDrill = null)}>Back to {panelItem?.name ?? 'equipment'}</button>
					{:else}
						<a class="btn primary" href="/{role}/history">Open full list</a>
					{/if}
				{:else if canManage && panelItem}
					<button type="button" class="btn primary" onclick={() => panelItem && openAdjustStock(panelItem)}>Adjust count</button>
					<button type="button" class="btn" onclick={() => panelItem && editItem(panelItem)}>Edit equipment</button>
				{:else}
					<button type="button" class="btn" onclick={closeModal}>Close</button>
				{/if}
			{/snippet}
		</SidePanel>

		<InventoryStatPanel
			kind={statPanel}
			items={activeItems}
			{levelOf}
			basePath="/{role}"
			onclose={() => (statPanel = null)}
			onOpenItem={(item) => {
				statPanel = null;
				openModal(item);
			}}
			onShowList={(level) => {
				statPanel = null;
				switchTab('all-items');
				statusFilter = level === 'out' ? 'out-of-stock' : level === 'low' ? 'low-stock' : level === 'in' ? 'in-stock' : 'all';
			}}
		/>

		<!-- Full Screen Image Modal -->
		{#if showFullImage && selectedItem?.picture}
			<div class="fixed inset-0 z-60 flex items-center justify-center p-4">
				<div
					class="fixed inset-0 bg-black/90"
					role="button"
					tabindex="0"
					aria-label="Close full image"
					onclick={closeFullImage}
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							closeFullImage();
						}
					}}
				></div>
				<div class="relative z-61 max-h-[90vh] max-w-[90vw]">
					<button
						onclick={closeFullImage}
						class="absolute -top-12 right-0 text-white transition-colors hover:text-gray-300"
						title="Close (Esc)"
					>
						<svg class="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M6 18L18 6M6 6l12 12"
							/>
						</svg>
					</button>
					<img
						src={selectedItem.picture}
						alt={selectedItem.name}
						class="max-h-[90vh] max-w-full rounded-lg shadow-2xl"
					/>
				</div>
			</div>
		{/if}

	</div>

	{#if false}
		<InventorySkeletonLoader view={activeTab === 'categories' ? 'categories' : 'all-items'} />
	{:else}
		<div class="mbar" data-tour="{role}-inventory-stats">
			<button type="button" class="stat" onclick={() => (statPanel = 'total')}>
				<p class="ml">Total equipment</p>
				<p class="mv">{cardsLoading ? '—' : totalOwned.toLocaleString()}</p>
				<p class="mh">{activeItems.length.toLocaleString()} kinds</p>
			</button>
			<button type="button" class="stat" onclick={() => (statPanel = 'available')}>
				<p class="ml">Available on the shelf</p>
				<p class="mv">{cardsLoading ? '—' : totalAvailable.toLocaleString()}</p>
				<p class="mh">ready to lend</p>
			</button>
			<button type="button" class="stat" onclick={() => (statPanel = 'released')}>
				<p class="ml">Equipment released or out</p>
				<p class="mv">{cardsLoading ? '—' : totalReleased.toLocaleString()}</p>
				<p class="mh">with students now</p>
			</button>
			<button type="button" class="stat" onclick={() => (statPanel = 'share')}>
				<p class="ml"><span class="dot" style="background:{flowPercentage >= 80 ? '#10b981' : flowPercentage >= 50 ? '#f59e0b' : '#dc2626'}"></span>Share on the shelf</p>
				<p class="mv">{cardsLoading ? '—' : `${flowPercentage}%`}</p>
				<p class="mh">{totalAvailable.toLocaleString()} available · {totalReleased.toLocaleString()} out</p>
			</button>
		</div>

		{#if lowStockItems.length > 0 || outOfStockItems.length > 0}
			<div class="callout">
				<TriangleAlert size={18} />
				<span><b>Needs attention:</b>
					{#if outOfStockItems.length > 0}{outOfStockItems.length} {outOfStockItems.length === 1 ? 'kind of equipment has' : 'kinds of equipment have'} none on the shelf{/if}{#if outOfStockItems.length > 0 && lowStockItems.length > 0}{' · '}{/if}{#if lowStockItems.length > 0}{lowStockItems.length} {lowStockItems.length === 1 ? 'is' : 'are'} running low{/if}.</span>
				{#if outOfStockItems.length > 0}
					<button type="button" class="btn sm" onclick={() => { switchTab('all-items'); statusFilter = 'out-of-stock'; }}>Show none available</button>
				{/if}
				{#if lowStockItems.length > 0}
					<button type="button" class="btn sm" onclick={() => { switchTab('all-items'); statusFilter = 'low-stock'; }}>Show running low</button>
				{/if}
			</div>
		{/if}

		<div class="tabs" role="tablist" aria-label="Inventory tabs">
			<button type="button" role="tab" class={activeTab === 'all-items' ? 'on' : ''} aria-selected={activeTab === 'all-items'} onclick={() => switchTab('all-items')}>Equipment<span class="n">{allFilteredItemsCount}</span></button>
			<button type="button" role="tab" class={activeTab === 'required-items' ? 'on' : ''} aria-selected={activeTab === 'required-items'} onclick={() => switchTab('required-items')}>Required equipment<span class="n">{requiredFilteredItemsCount}</span></button>
			<button type="button" role="tab" class={activeTab === 'categories' ? 'on' : ''} aria-selected={activeTab === 'categories'} onclick={() => switchTab('categories')}>Categories<span class="n">{categories.length}</span></button>
			{#if canSeeCounts}
				<button type="button" role="tab" class={activeTab === 'counts' ? 'on' : ''} aria-selected={activeTab === 'counts'} onclick={() => switchTab('counts')}>Counts</button>
			{/if}
		</div>

		<div>
			{#if activeTab === 'all-items' || activeTab === 'required-items'}
				{#if itemsTabLoading}
					<InventorySkeletonLoader view="all-items" />
				{:else}
					<div class="tools">
						<label class="search" data-tour="{role}-inventory-search">
							<Search size={16} />
							<input type="search" placeholder="Search by name or description" bind:value={query} aria-label="Search equipment" />
						</label>
						<select
							aria-label="Category"
							value={selectedCategory?.id || 'all'}
							onchange={(e) => {
								const val = e.currentTarget.value;
								selectedCategory = val === 'all' ? null : categories.find((c) => c.id === val) || null;
							}}
						>
							<option value="all">All categories</option>
							{#each categories as category (category.id)}
								<option value={category.id}>{category.name}</option>
							{/each}
						</select>
						<select aria-label="Sort" bind:value={sortOrder}>
							<option value="az">Name (A–Z)</option>
							<option value="za">Name (Z–A)</option>
						</select>
						<select aria-label="Availability" bind:value={statusFilter}>
							<option value="all">Any availability</option>
							<option value="in-stock">Available</option>
							<option value="low-stock">Running low</option>
							<option value="out-of-stock">None available</option>
						</select>
						<label class="datef" title="See what is free on a future day">
							<Clock size={15} />
							<input type="date" aria-label="Show availability for a date" value={availabilityDate} onchange={(e) => applyAvailabilityDate(e.currentTarget.value)} />
						</label>
						{#if canManage}
							<button type="button" class="btn" onclick={() => { selecting = !selecting; if (!selecting) selectedIds = []; }}>{selecting ? 'Done' : 'Select'}</button>
						{/if}
						<button type="button" class="btn" title="Download this list as a spreadsheet" onclick={() => (showExportModal = true)} disabled={isExporting}><Download size={16} />Download</button>
					</div>

					{#if availabilityDate || selectedCategory || statusFilter !== 'all' || (requiredFilter !== 'all' && activeTab !== 'required-items')}
						<p class="s" style="margin:-2px 0 10px">
							{#if availabilityDate}Showing what is free on {formatDate(availabilityDate)}.{/if}
							<button type="button" class="link" style="font-size:12px" onclick={() => { query = ''; selectedCategory = null; requiredFilter = 'all'; statusFilter = 'all'; applyAvailabilityDate(''); }}>Clear filters</button>
						</p>
					{/if}

					{#if canManage && selecting}
						<div class="bulk">
							<b>{selectedIds.length} selected</b>
							<button type="button" class="btn sm" disabled={!selectedIds.length || loading} onclick={() => markRequiredSelected(!allSelectedAreRequired)}>{allSelectedAreRequired && selectedIds.length ? 'Remove required' : 'Mark as required'}</button>
							<button type="button" class="btn sm" disabled={!selectedIds.length || loading} onclick={archiveSelected}>Archive</button>
							<button type="button" class="btn sm danger" disabled={!selectedIds.length || loading} onclick={deleteSelected}>Remove</button>
							<button type="button" class="link" onclick={() => { selecting = false; selectedIds = []; }}>Clear selection</button>
						</div>
					{/if}

					{#if displayItems.length === 0}
						<div class="tw">
							<p class="empty">
								{#if query}Nothing matches “{query}”. Try another name.{:else if selectedCategory || statusFilter !== 'all'}No equipment match these filters.{:else}No equipment yet.{/if}
							</p>
							{#if canManage && !query && !selectedCategory && statusFilter === 'all'}
								<p style="text-align:center;margin:-20px 0 28px"><button type="button" class="btn primary" onclick={openAddItemModal}><Plus size={16} />Add new equipment</button></p>
							{/if}
						</div>
					{:else}
						<div class="tw">
							<table>
								<colgroup><col style="width:38%" /><col style="width:14%" /><col style="width:26%" /><col style="width:18%" /><col style="width:36px" /></colgroup>
								<thead>
									<tr>
										<th>
											{#if canManage && selecting}
												<span class="who"><input type="checkbox" checked={isAllPageSelected} onchange={toggleSelectAll} aria-label="Select all on this page" />Equipment</span>
											{:else}Equipment{/if}
										</th>
										<th>Category</th>
										<th>On the shelf</th>
										<th>Status</th>
										<th></th>
									</tr>
								</thead>
								<tbody>
									{#each displayItems as item (item.id)}
										{@const status = getItemStatus(item)}
										{@const stock = stockOf(item)}
										{@const free = freeOnSelectedDate(item)}
										<tr
											class="r {status === 'Out of Stock' ? 'tone-red' : ''} {selectedIds.includes(item.id) ? 'sel' : ''}"
											tabindex="0"
											onclick={() => (selecting && canManage ? toggleSelection(item.id) : openModal(item))}
											onkeydown={(e) => { if (e.key === 'Enter') openModal(item); }}
										>
											<td data-l="Equipment">
												<div class="who">
													{#if canManage && selecting}
														<input type="checkbox" checked={selectedIds.includes(item.id)} onclick={(e) => e.stopPropagation()} onchange={() => toggleSelection(item.id)} aria-label="Select {item.name}" />
													{/if}
													<span class="eph" style="--s:40px">
														{#if item.picture}
															<img src={sizedItemImage(item.picture, 96)} alt="" loading="lazy" />
														{:else}
															<ItemImagePlaceholder size="sm" />
														{/if}
													</span>
													<div>
														<span class="b">{item.name}</span>
														<span class="s">{formatSpecification(item.specification) || '—'}{item.isrequired ? ' · Required' : ''}</span>
													</div>
												</div>
											</td>
											<td data-l="Category">{item.category}</td>
											<td data-l="On the shelf">
												<span class="b">{stock.onShelf}</span>
												<span class="s" style="display:inline">of {stock.total}{stock.onLoan ? ` · ${stock.onLoan} borrowed` : ''}</span>
												{#if (item.stockDiscrepancy ?? 0) > 0}
													<span class="s c-red">{item.stockDiscrepancy} not on the shelf · count it again</span>
												{/if}
												{#if free !== null}
													<span class="s {free > 0 ? '' : 'c-red'}">{free} free on that day{delayedOnSelectedDate(item) > 0 ? ` · ${delayedOnSelectedDate(item)} may be late` : ''}</span>
												{/if}
											</td>
											<td data-l="Status">
												<span class="badge {status === 'Out of Stock' ? 't-red' : status === 'Low Stock' ? 't-amber' : status === 'Archived' ? 't-gray' : 't-green'}">{statusText(status)}</span>
											</td>
											<td class="chev"><ChevronRight size={16} /></td>
										</tr>
									{/each}
								</tbody>
							</table>
							<div class="foot">
								<span>Showing {(currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + displayItems.length} of {sortedItems.length} · none available first · click a row for the full details</span>
								{#if totalPages > 1}
									<span class="pages">
										<button type="button" disabled={currentPage < 2} aria-label="Previous page" onclick={() => (currentPage -= 1)}><ChevronLeft size={14} /></button>
										{#each pageButtons as p, k (k)}
											{#if p === 0}<span class="gap">…</span>{:else}<button type="button" class={p === currentPage ? 'on' : ''} onclick={() => (currentPage = p)}>{p}</button>{/if}
										{/each}
										<button type="button" disabled={currentPage >= totalPages} aria-label="Next page" onclick={() => (currentPage += 1)}><ChevronRight size={14} /></button>
									</span>
								{/if}
							</div>
						</div>
					{/if}
				{/if}
			{:else if activeTab === 'counts'}
				<StockCountPanel
					{items}
					canSubmit={canManage}
					canApprove={canSeeCounts}
					onStockChanged={() => void refreshInventory()}
				/>
			{:else if activeTab === 'categories'}
				{#if categoriesTabLoading}
					<InventorySkeletonLoader view="categories" />
				{:else}
					<div class="tools">
						<label class="search">
							<Search size={16} />
							<input type="search" placeholder="Search categories" bind:value={query} aria-label="Search categories" />
						</label>
						<select aria-label="Sort" bind:value={sortOrder}>
							<option value="az">A – Z</option>
							<option value="za">Z – A</option>
						</select>
						{#if canManage}
							<button type="button" class="btn" onclick={() => (showCategoryModal = true)} disabled={loading}><Plus size={16} />Add category</button>
						{/if}
					</div>
					{#if displayCategories.length === 0}
						<div class="tw"><p class="empty">{query ? `Nothing matches “${query}”. Try another name.` : 'No categories yet.'}</p></div>
					{:else}
						<div class="tw">
							<table>
								<colgroup><col style="width:40%" /><col style="width:18%" /><col style="width:18%" /><col style="width:18%" /><col style="width:36px" /></colgroup>
								<thead><tr><th>Category</th><th>Equipment</th><th>Pieces</th><th>Running low</th><th></th></tr></thead>
								<tbody>
									{#each displayCategories as category (category.id)}
										{@const cs = categoryStats(category)}
										<tr class="r" tabindex="0" onclick={() => (panelCategory = category)} onkeydown={(e) => { if (e.key === 'Enter') panelCategory = category; }}>
											<td data-l="Category">
												<div class="who">
													<span class="thumb">{#if category.picture}<img src={category.picture} alt="" />{:else}<Tag size={16} />{/if}</span>
													<div><span class="b">{category.name}</span>{#if category.description}<span class="s">{category.description}</span>{/if}</div>
												</div>
											</td>
											<td data-l="Equipment">{category.itemCount}</td>
											<td data-l="Pieces">{cs.pieces.toLocaleString()}</td>
											<td data-l="Running low">{#if cs.low}<span class="c-amber b">{cs.low}</span>{:else}0{/if}</td>
											<td class="chev"><ChevronRight size={16} /></td>
										</tr>
									{/each}
								</tbody>
							</table>
							<div class="foot"><span>Showing {displayCategories.length} of {categories.length} · click a row for the full details</span></div>
						</div>
					{/if}

				<SidePanel open={!!panelCategory} title={panelCategory?.name ?? ''} tone="pink" onclose={() => (panelCategory = null)}>
					{#snippet media()}<span class="picon"><Tag size={24} /></span>{/snippet}
					{#snippet subtitle()}{#if panelCategory}{@const cs = categoryStats(panelCategory)}{panelCategory.itemCount} equipment · {cs.pieces.toLocaleString()} pieces{/if}{/snippet}
					{#if panelCategory}
						{@const cs = categoryStats(panelCategory)}
						<section>
							<h4>In this category</h4>
							<dl class="pfacts">
								<div><dt>Equipment</dt><dd>{panelCategory.itemCount}</dd></div>
								<div><dt>Pieces</dt><dd>{cs.pieces.toLocaleString()}</dd></div>
								<div><dt>Running low</dt><dd class={cs.low ? 'c-amber' : ''}>{cs.low}</dd></div>
							</dl>
							{#if panelCategory.description}<p class="pnote" style="margin-top:12px">{panelCategory.description}</p>{/if}
							<p class="pnote" style="margin-top:12px"><button type="button" class="link" onclick={() => { const c = panelCategory; panelCategory = null; if (c) openCategory(c); }}>See its equipment</button></p>
						</section>
					{/if}
					{#snippet footer()}
						{#if canManage && panelCategory}
							<button type="button" class="btn primary" onclick={(e) => { const c = panelCategory; panelCategory = null; if (c) openEditCategory(c, e); }}>Edit category</button>
							<button type="button" class="btn danger" disabled={panelCategory.itemCount > 0} title={panelCategory.itemCount > 0 ? 'Move or remove its equipment first' : undefined} onclick={(e) => { const c = panelCategory; panelCategory = null; if (c) deleteCategory(c, e); }}>Delete category</button>
						{:else}
							<button type="button" class="btn" onclick={() => (panelCategory = null)}>Close</button>
						{/if}
					{/snippet}
				</SidePanel>

				<Dialog
					open={showCategoryModal || (showEditCategoryModal && !!editingCategory)}
					title={showEditCategoryModal ? 'Edit category' : 'Add category'}
					subtitle={showEditCategoryModal ? editingCategory?.name : 'Group equipment so they are easier to find.'}
					tone="violet"
					busy={loading}
					onclose={closeCategoryDialog}
				>
					{#snippet icon()}<Tag size={22} />{/snippet}
					<form id="category-form" class="contents" onsubmit={showEditCategoryModal ? handleEditCategory : handleCreateCategory}>
						<label class="fld full"><span>Name <em>*</em></span><input type="text" bind:value={newCategoryName} required placeholder="e.g. Bakeware" /></label>
						<label class="fld full"><span>Description</span><textarea rows="3" bind:value={newCategoryDescription} placeholder="Optional"></textarea></label>
						<div class="drop" role="button" tabindex="0" onclick={() => (showEditCategoryModal ? editCategoryPictureInput : categoryPictureInput)?.click()} onkeydown={(e) => { if (e.key === 'Enter') (showEditCategoryModal ? editCategoryPictureInput : categoryPictureInput)?.click(); }}>
							{#if newCategoryPicture}
								<img src={newCategoryPicture} alt="" />
								<small>{newCategoryPictureFile?.name ?? 'Current image'} · <button type="button" class="link" onclick={(e) => { e.stopPropagation(); if (newCategoryPicture.startsWith('blob:')) { try { URL.revokeObjectURL(newCategoryPicture); } catch {} } newCategoryPicture = ''; newCategoryPictureFile = null; }}>Remove</button></small>
							{:else}
								<span class="dic">{#if uploadingCategoryImage}<Loader2 size={20} class="animate-spin" />{:else}<Camera size={20} />{/if}</span>
								Category image (optional)
							{/if}
						</div>
						<input type="file" accept="image/*" class="hidden" onchange={handleCategoryPictureChange} bind:this={categoryPictureInput} />
						<input type="file" accept="image/*" class="hidden" onchange={handleCategoryPictureChange} bind:this={editCategoryPictureInput} />
					</form>
					{#snippet footer()}
						<button type="button" class="btn" onclick={closeCategoryDialog} disabled={loading}>Cancel</button>
						<button type="submit" form="category-form" class="btn primary" disabled={loading || uploadingCategoryImage}><Check size={15} />{showEditCategoryModal ? 'Save changes' : 'Add category'}</button>
					{/snippet}
				</Dialog>

				{/if}

			{/if}
		</div>
	{/if}
</div>

<!-- Stock Adjustment Modal -->
{#if adjustingItem}
	{@const aStock = stockOf(adjustingItem)}
	{@const aStatus = getItemStatus(adjustingItem)}
	<Dialog
		open={showAdjustStockModal}
		size="sm"
		title="Adjust count"
		subtitle="{adjustingItem.name}{adjustingItem.specification ? ` · ${formatSpecification(adjustingItem.specification)}` : ''} · {aStock.onShelf} on the shelf"
		tone="amber"
		busy={adjustStockLoading}
		onclose={closeAdjustStock}
	>
		{#snippet icon()}<Pencil size={22} />{/snippet}
		{#snippet context()}{@render eqCard(adjustingItem!, [['On the shelf', aStock.onShelf], ['Total', aStock.total]], aStatus)}{/snippet}
		<form id="adjust-form" class="contents" onsubmit={(e) => { e.preventDefault(); handleAdjustStock(); }}>
			<div class="fld full"><span>Change</span>
				<div class="seg3">
					<button type="button" class:on={adjustmentType === 'add'} onclick={() => (adjustmentType = 'add')}>Add pieces</button>
					<button type="button" class:on={adjustmentType === 'subtract'} onclick={() => (adjustmentType = 'subtract')}>Remove pieces</button>
				</div>
			</div>
			<label class="fld full"><span>How many</span><input type="number" min="1" required bind:value={adjustmentQuantity} /></label>
			<label class="fld full"><span>Reason</span><textarea rows="3" required bind:value={adjustmentReason} placeholder="e.g. Found in storage, broken during class"></textarea><small>Shown in the equipment history.</small></label>
		</form>
		{#snippet footer()}
			<button type="button" class="btn" onclick={closeAdjustStock} disabled={adjustStockLoading}>Cancel</button>
			<button type="submit" form="adjust-form" class="btn primary" disabled={adjustStockLoading}>{#if adjustStockLoading}<Loader2 size={15} class="animate-spin" />Saving…{:else}<Check size={15} />Save change{/if}</button>
		{/snippet}
	</Dialog>
{/if}

<!-- Add New Item / Edit Item Modal -->
<Dialog
	open={showAddItemModal}
	title={editingItemId ? 'Edit equipment' : 'Add equipment'}
	subtitle={editingItemId ? `${newItem.name || 'Equipment'} · change its details` : 'A new piece of equipment for the inventory.'}
	tone="pink"
	busy={loading}
	onclose={closeAddItemModal}
>
	{#snippet icon()}{#if editingItemId}<Pencil size={22} />{:else}<Plus size={22} />{/if}{/snippet}
	<form id="add-item-form" class="contents" onsubmit={handleAddItem}>
		<label class="fld full"><span>Equipment name <em>*</em></span><input type="text" bind:value={newItem.name} required placeholder="e.g. Baking pan round" /></label>
		<label class="fld"><span>Category <em>*</em></span>
			<select bind:value={newItem.categoryId} required onchange={(e) => { const c = categories.find((x) => x.id === e.currentTarget.value); if (c) newItem.category = c.name; }}>
				<option value="">Choose a category</option>
				{#each categories as category (category.id)}<option value={category.id}>{category.name}</option>{/each}
			</select>
		</label>
		<label class="fld"><span>Size or specification</span><input type="text" bind:value={newItem.specification} placeholder={'e.g. 10" × 3"'} /></label>
		<label class="fld"><span>Tools or equipment</span>
			<select bind:value={newItem.toolsOrEquipment}>
				<option value="">Not set</option>
				<option value="Tools">Tools</option>
				<option value="Equipment">Equipment</option>
				{#if newItem.toolsOrEquipment && !['Tools', 'Equipment'].includes(newItem.toolsOrEquipment)}<option value={newItem.toolsOrEquipment}>{newItem.toolsOrEquipment}</option>{/if}
			</select>
		</label>
		<label class="fld"><span>Current count <em>*</em></span><input type="number" min="0" required bind:value={newItem.quantity} placeholder="0" /></label>
		<label class="fld"><span>Last month's count</span><input type="number" min="0" bind:value={newItem.eomCount} placeholder="0" /><small>Starting point for the monthly count.</small></label>
		<div class="setrow">
			<div><b>Required equipment</b><small>Students must include it; you can limit how many per request</small></div>
			<button type="button" class="tog" class:on={newItem.isrequired} role="switch" aria-checked={!!newItem.isrequired} aria-label="Required equipment" onclick={() => (newItem.isrequired = !newItem.isrequired)}></button>
		</div>
		{#if newItem.isrequired}
			<label class="fld full"><span>Most pieces per request</span><input type="number" min="1" step="1" bind:value={newItem.maxQuantityPerRequest} placeholder="Leave empty for no limit" /></label>
		{/if}
		<div class="drop" role="button" tabindex="0" aria-live="polite" onclick={() => pictureInput?.click()} onkeydown={(e) => { if (e.key === 'Enter') pictureInput?.click(); }}>
			{#if newItem.picture}
				<img src={newItem.picture} alt="" />
				<small>{newItem.pictureFile ? newItem.pictureFile.name : 'Current photo'} · <button type="button" class="link" onclick={(e) => { e.stopPropagation(); try { URL.revokeObjectURL(newItem.picture); } catch {} newItem.picture = ''; newItem.pictureFile = null; }}>Remove</button></small>
			{:else}
				<span class="dic">{#if uploadingImage}<Loader2 size={20} class="animate-spin" />{:else}<Camera size={20} />{/if}</span>
				Drop a photo here or <span class="link">choose a file</span>
			{/if}
		</div>
		<input type="file" accept="image/*" class="hidden" onchange={handlePictureChange} bind:this={pictureInput} />
	</form>
	{#snippet footer()}
		<button type="button" class="btn" onclick={closeAddItemModal} disabled={loading}>Cancel</button>
		<button type="submit" form="add-item-form" class="btn primary" disabled={loading || uploadingImage}>{#if loading}<Loader2 size={15} class="animate-spin" />Saving…{:else}<Check size={15} />{editingItemId ? 'Save changes' : 'Add equipment'}{/if}</button>
	{/snippet}
</Dialog>

<!-- Import Modal -->
<Dialog
	open={showImportModal}
	size="wide"
	title="Import equipment"
	subtitle={importStep === 'upload' ? 'Add or update equipment in bulk from a spreadsheet.' : importStep === 'preview' ? 'Check the changes before they are saved.' : 'Import finished.'}
	tone="teal"
	steps={['Upload', 'Review', 'Done']}
	step={importStep === 'upload' ? 0 : importStep === 'preview' ? 1 : 2}
	onclose={closeImportModal}
>
	{#snippet icon()}<Upload size={22} />{/snippet}
	<div class="imp min-w-0">
					{#if importStep === 'upload'}
						<!-- Upload Step -->
						<div class="space-y-4">
							{#if !importFile}
								<label
									class="drop"
									class:over={isDraggingOver}
									style="padding:40px"
									ondragenter={handleDragEnter}
									ondragover={handleDragOver}
									ondragleave={handleDragLeave}
									ondrop={handleDrop}
								>
									<span class="dic"><Upload size={22} /></span>
									<b>{isDraggingOver ? 'Drop the file here' : 'Drop a file here or choose one'}</b><br />
									<small>CSV, XLSX, XLS, or a ZIP with photos</small>
									<input id="importFileInput" type="file" accept=".csv,.xlsx,.xls,.zip" onchange={handleImportFileSelect} class="hidden" />
								</label>
							{:else}
								<div class="mctx">
									<span class="micon" style="--tc:#0d9488;width:44px;height:44px"><FileSpreadsheet size={22} /></span>
									<div class="mctx-t"><b title={importFile.name}>{importFile.name}</b><small>{formatFileSize(importFile.size || 0)} · {getFileIcon(importFile.name) === 'zip' ? 'ZIP with photos' : getFileIcon(importFile.name) === 'csv' ? 'CSV file' : 'Excel file'}</small></div>
									<button type="button" class="btn sm" onclick={removeImportFile}>Choose another file</button>
								</div>
							{/if}
							<div class="callout" style="margin:0;border-color:var(--line);background:var(--hover);color:var(--text2)">
								<FileText size={16} />
								<span>Not sure about the columns? Download the template: name, category, specification, count, last month's count, photo.</span>
								<button type="button" class="btn sm" onclick={downloadTemplate}>Download template</button>
							</div>
							<!-- Collapsible Format Guide -->
							<div class="overflow-hidden rounded-lg border border-gray-200 bg-white">
								<!-- Accordion Header -->
								<button
									type="button"
									onclick={() => {
										showFormatGuide = !showFormatGuide;
									}}
									class="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-gray-50"
								>
									<div class="flex items-center gap-2.5">
										<span
											class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600"
										>
											<svg class="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 20 20">
												<path
													fill-rule="evenodd"
													d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
													clip-rule="evenodd"
												/>
											</svg>
										</span>
										<span class="text-sm font-semibold text-gray-800">File Format Guide</span>
										<span
											class="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700"
											>Required reading</span
										>
									</div>
									<svg
										class="h-4 w-4 text-gray-400 transition-transform duration-200 {showFormatGuide
											? 'rotate-180'
											: ''}"
										fill="none"
										stroke="currentColor"
										viewBox="0 0 24 24"
									>
										<path
											stroke-linecap="round"
											stroke-linejoin="round"
											stroke-width="2"
											d="M19 9l-7 7-7-7"
										/>
									</svg>
								</button>

								<!-- Accordion Body -->
								{#if showFormatGuide}
									<div
										class="space-y-4 border-t border-gray-100 bg-gray-50 px-4 py-4 text-sm text-gray-700"
									>
										<!-- Column reference -->
										<div>
											<p class="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
												Column Reference — Excel / CSV
											</p>
											<div class="overflow-hidden rounded-md border border-gray-200">
												<table class="min-w-full divide-y divide-gray-200 text-xs">
													<thead class="bg-gray-100">
														<tr>
															<th class="px-3 py-2 text-left font-semibold text-gray-600">Column</th
															>
															<th class="px-3 py-2 text-left font-semibold text-gray-600"
																>Required</th
															>
															<th class="px-3 py-2 text-left font-semibold text-gray-600">Notes</th>
														</tr>
													</thead>
													<tbody class="divide-y divide-gray-100 bg-white">
														<tr>
															<td class="px-3 py-2 font-medium text-gray-800">Name</td>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700"
																	>Required</span
																></td
															>
															<td class="px-3 py-2 text-gray-600">Item name — must be unique</td>
														</tr>
														<tr class="bg-gray-50">
															<td class="px-3 py-2 font-medium text-gray-800">Category</td>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700"
																	>Auto / Column</span
																></td
															>
															<td class="px-3 py-2 text-gray-600"
																>Uses sheet tab name automatically, or add a Category column</td
															>
														</tr>
														<tr>
															<td class="px-3 py-2 font-medium text-gray-800">Specification</td>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500"
																	>Optional</span
																></td
															>
															<td class="px-3 py-2 text-gray-600"
																>Item specifications / description</td
															>
														</tr>
														<tr class="bg-gray-50">
															<td class="px-3 py-2 font-medium text-gray-800">Tools or Equipment</td
															>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500"
																	>Optional</span
																></td
															>
															<td class="px-3 py-2 text-gray-600"
																>Associated tools or companion equipment</td
															>
														</tr>
														<tr>
															<td class="px-3 py-2 font-medium text-gray-800">Current Count</td>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500"
																	>Optional</span
																></td
															>
															<td class="px-3 py-2 text-gray-600"
																>Current count before donations — defaults to 1</td
															>
														</tr>
														<tr class="bg-gray-50">
															<td class="px-3 py-2 font-medium text-gray-800">Donations</td>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500"
																	>Optional</span
																></td
															>
															<td class="px-3 py-2 text-gray-600"
																>Donated quantity added to the current count — defaults to 0</td
															>
														</tr>
														<tr class="bg-gray-50">
															<td class="px-3 py-2 font-medium text-gray-800">Last month's count</td>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500"
																	>Optional</span
																></td
															>
															<td class="px-3 py-2 text-gray-600"
																>End-of-month count — defaults to 0</td
															>
														</tr>
														<tr>
															<td class="px-3 py-2 font-medium text-gray-800">Remarks</td>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500"
																	>Optional</span
																></td
															>
															<td class="px-3 py-2 text-gray-600">Additional notes</td>
														</tr>
														<tr class="bg-gray-50">
															<td class="px-3 py-2 font-medium text-gray-800">Picture</td>
															<td class="px-3 py-2"
																><span
																	class="inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500"
																	>Optional</span
																></td
															>
															<td class="px-3 py-2 text-gray-600"
																>Image URL (https://…) or filename from ZIP</td
															>
														</tr>
													</tbody>
												</table>
											</div>
										</div>

										<!-- Tips row -->
										<div class="grid grid-cols-2 gap-3">
											<div class="rounded-md border border-purple-200 bg-purple-50 p-3">
												<p class="mb-1 text-xs font-semibold text-purple-800">
													💡 Pro Tip — Categories
												</p>
												<p class="text-xs text-purple-700">
													Name your Excel sheet tab as the category (e.g., "Hot Kitchen", "Baking
													Lab"). The sheet name is used automatically — no Category column needed.
												</p>
											</div>
											<div class="rounded-md border border-blue-200 bg-blue-50 p-3">
												<p class="mb-1 text-xs font-semibold text-blue-800">🖼 Image Support</p>
												<ul class="mt-1 space-y-1 text-xs text-blue-700">
													<li>
														<strong>Embedded:</strong> Insert images directly into Excel cells
													</li>
													<li><strong>URL:</strong> Paste a direct image link (https://…)</li>
													<li><strong>ZIP:</strong> Bundle your Excel + image files in a .zip</li>
													<li class="text-blue-500">Supported: JPG, PNG, GIF, WebP</li>
												</ul>
											</div>
										</div>
									</div>
								{/if}
							</div>



{#if importing}
								<div class="flex items-center justify-center gap-3 py-8">
									<div
										class="h-6 w-6 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent"
									></div>
									<span class="text-sm text-gray-600">Processing file...</span>
								</div>
							{/if}
						</div>
					{:else if importStep === 'preview'}
						<!-- Preview Step -->
						<div class="space-y-4">
							<!-- Import Progress (shown during import) -->
							{#if importing && importProgress.total > 0}
								<div class="rounded-lg border border-blue-200 bg-blue-50 p-4">
									<div class="mb-3 flex items-center gap-3">
										<div
											class="h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"
										></div>
										<div class="flex-1">
											<p class="text-sm font-medium text-blue-900">{importProgress.message}</p>
											<p class="mt-1 text-xs text-blue-600">
												Progress: {importProgress.current} of {importProgress.total} items
											</p>
										</div>
									</div>
									<div class="h-2 w-full rounded-full bg-blue-200">
										<div
											class="h-2 rounded-full bg-blue-600 transition-all duration-300"
											style="width: {(importProgress.current / importProgress.total) * 100}%"
										></div>
									</div>
								</div>
							{/if}

							<!-- Summary -->
							<div class="grid grid-cols-4 gap-4">
								<div
									class="rounded-2xl border border-pink-100 bg-linear-to-br from-pink-50 to-pink-100/50 p-5 shadow-sm"
								>
									<p class="text-xs font-bold tracking-wide text-pink-600 uppercase">Total Rows</p>
									<p class="mt-1.5 text-3xl font-black text-pink-900">{processedImportPreviewData.length}</p>
								</div>
								<div
									class="rounded-2xl border border-green-100 bg-linear-to-br from-green-50 to-green-100/50 p-5 shadow-sm"
								>
									<p class="text-xs font-bold tracking-wide text-green-600 uppercase">Create</p>
									<p class="mt-1.5 text-3xl font-black text-green-900">
										{processedImportPreviewData.filter((i) => i._importAction === 'create').length}
									</p>
								</div>
								<div
									class="rounded-2xl border border-emerald-100 bg-linear-to-br from-emerald-50 to-emerald-100/50 p-5 shadow-sm"
								>
									<p class="text-xs font-bold tracking-wide text-emerald-600 uppercase">Update</p>
									<p class="mt-1.5 text-3xl font-black text-emerald-900">
										{processedImportPreviewData.filter((i) => i._importAction === 'update').length}
									</p>
								</div>
								<div
									class="rounded-2xl border border-amber-100 bg-linear-to-br from-amber-50 to-amber-100/50 p-5 shadow-sm"
								>
									<p class="text-xs font-bold tracking-wide text-amber-600 uppercase">No Change</p>
									<p class="mt-1.5 text-3xl font-black text-amber-900">
										{processedImportPreviewData.filter((i) => i._importAction === 'no-change').length}
									</p>
								</div>
							</div>

							<!-- Selective Update Configuration Panel -->
							<div class="rounded-2xl border border-pink-100 bg-pink-50/10 p-5 shadow-xs space-y-4">
								<div class="flex items-center justify-between border-b border-pink-100/50 pb-2">
									<div class="flex items-center gap-2">
										<Sliders class="h-4.5 w-4.5 text-pink-600" />
										<h3 class="text-xs font-bold text-pink-900 tracking-wide uppercase">
											Fields to Update / Import
										</h3>
									</div>
									<div class="flex gap-2.5">
										<button
											type="button"
											onclick={() => toggleAllImportFields(true)}
											class="text-[11px] font-bold text-pink-600 hover:text-pink-700 transition-colors"
										>
											Select All
										</button>
										<span class="text-pink-200 text-[11px]">|</span>
										<button
											type="button"
											onclick={() => toggleAllImportFields(false)}
											class="text-[11px] font-bold text-gray-500 hover:text-gray-700 transition-colors"
										>
											Clear All
										</button>
									</div>
								</div>

								<div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
									<!-- Name -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.name}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Name</span>
									</label>

									<!-- Category -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.category}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Category</span>
									</label>

									<!-- Specification -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.specification}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Specification</span>
									</label>

									<!-- Tools or Equipment -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.toolsOrEquipment}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Tools/Equipment</span>
									</label>

									<!-- Current Count -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.quantity}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Current Count</span>
									</label>

									<!-- EOM Count -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.eomCount}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Last month's count</span>
									</label>

									<!-- Donations -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.donations}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Donations</span>
									</label>

									<!-- Variance -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.variance}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Difference</span>
									</label>

									<!-- Image -->
									<label class="flex items-center gap-2.5 cursor-pointer rounded-xl border border-gray-100 bg-white/60 px-3 py-2.5 hover:bg-pink-50/20 hover:border-pink-200 transition-all select-none shadow-xs">
										<input
											type="checkbox"
											bind:checked={selectedImportFields.picture}
											class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
										/>
										<span class="text-xs font-semibold text-gray-800 leading-none">Image</span>
									</label>
								</div>
							</div>

							{#if processedImportPreviewData.filter((i) => i._importAction === 'error').length > 0}
								<div
									class="mt-4 rounded-2xl border border-red-100 bg-linear-to-br from-red-50 to-red-100/50 p-5 shadow-sm"
								>
									<p class="text-xs font-bold tracking-wide text-red-600 uppercase">Errors</p>
									<p class="mt-1.5 text-3xl font-black text-red-900">
										{processedImportPreviewData.filter((i) => i._importAction === 'error').length}
									</p>
								</div>
							{/if}

							{#if importErrors.length > 0}
								<div
									class="mt-4 rounded-2xl border border-yellow-200 bg-linear-to-br from-yellow-50 to-yellow-100/50 p-5 shadow-sm"
								>
									<div class="flex items-start">
										<div
											class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-yellow-200/60"
										>
											<svg
												class="h-5 w-5 text-yellow-700"
												fill="none"
												stroke="currentColor"
												viewBox="0 0 24 24"
											>
												<path
													stroke-linecap="round"
													stroke-linejoin="round"
													stroke-width="2"
													d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
												/>
											</svg>
										</div>
										<div class="ml-4">
											<h3 class="text-sm font-bold text-yellow-900">Validation Errors</h3>
											<div class="mt-2 max-h-32 overflow-y-auto text-sm text-yellow-800">
												<ul class="list-inside list-disc space-y-1">
													{#each importErrors.slice(0, 10) as error}
														<li>{error}</li>
													{/each}
													{#if importErrors.length > 10}
														<li class="font-semibold text-yellow-700">
															...and {importErrors.length - 10} more errors
														</li>
													{/if}
												</ul>
											</div>
										</div>
									</div>
								</div>
							{/if}

							<!-- Preview Table -->
							<div class="mt-4 overflow-hidden rounded-2xl border border-gray-200 shadow-sm">
								<div class="max-h-96 overflow-y-auto">
									<table class="min-w-full divide-y divide-gray-200">
										<thead class="sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm">
											<tr>
												<th class="w-12 px-4 py-4 text-center">
													<input
														type="checkbox"
														checked={allRowsSelected}
														onchange={toggleAllRows}
														class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
													/>
												</th>
												<th
													class="px-5 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase"
													>Status</th
												>
												<th
													class="px-5 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase"
													>Name</th
												>
												<th
													class="px-5 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase"
													>Category</th
												>
												<th
													class="px-5 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase"
													>Current Count</th
												>
												<th
													class="px-5 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase"
													>Donations</th
												>
												<th
													class="px-5 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase"
													>Image</th
												>
											</tr>
										</thead>
										<tbody class="divide-y divide-gray-100 bg-white">
											{#each processedImportPreviewData as item}
												<tr
													class={item._importAction === 'create'
														? 'bg-green-50/40 hover:bg-green-50'
														: item._importAction === 'update'
															? 'bg-emerald-50/40 hover:bg-emerald-50'
															: item._importAction === 'no-change'
																? 'bg-amber-50/40 hover:bg-amber-50'
																: item._importAction === 'skip'
																	? 'opacity-40 bg-gray-50'
																	: 'bg-red-50'}
												>
													<td class="w-12 px-4 py-3 text-center">
														<input
															type="checkbox"
															checked={item._selected !== false}
															onchange={(e) => {
																const originalItem = importPreviewData.find((i) => i._rowNumber === item._rowNumber);
																if (originalItem) {
																	originalItem._selected = e.currentTarget.checked;
																}
															}}
															class="h-4.5 w-4.5 rounded border-gray-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
														/>
													</td>
													<td class="px-4 py-3 whitespace-nowrap">
														{#if item._importAction === 'create'}
															<span class="inline-flex items-center gap-1 text-xs text-green-600">
																<svg class="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
																	<path
																		fill-rule="evenodd"
																		d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
																		clip-rule="evenodd"
																	/>
																</svg>
																Create
															</span>
														{:else if item._importAction === 'update'}
															<span
																class="inline-flex items-center gap-1 text-xs text-emerald-700"
																title={`Will update: ${item._changedFields?.join(', ') || 'changed fields'}`}
															>
																<svg class="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
																	<path
																		fill-rule="evenodd"
																		d="M16.707 5.293a1 1 0 010 1.414l-7.778 7.778a1 1 0 01-1.414 0L3.293 10.26a1 1 0 111.414-1.414l3.515 3.515 7.071-7.071a1 1 0 011.414 0z"
																		clip-rule="evenodd"
																	/>
																</svg>
																Update
															</span>
														{:else if item._importAction === 'no-change'}
															<span
																class="inline-flex items-center gap-1 text-xs text-amber-700"
																title="Existing item matches imported values"
															>
																<svg class="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
																	<path
																		fill-rule="evenodd"
																		d="M18 10A8 8 0 114 3.08V7a1 1 0 11-2 0V2a1 1 0 011-1h5a1 1 0 110 2H4.415A6 6 0 1016 10a1 1 0 112 0z"
																		clip-rule="evenodd"
																	/>
																</svg>
																No Change
															</span>
														{:else if item._importAction === 'skip'}
															<span class="inline-flex items-center gap-1 text-xs text-gray-400 select-none">
																<svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
																	<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
																</svg>
																Skipped
															</span>
														{:else}
															<span
																class="inline-flex items-center gap-1 text-xs text-red-600"
																title={item._errors.join(', ')}
															>
																<svg class="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
																	<path
																		fill-rule="evenodd"
																		d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
																		clip-rule="evenodd"
																	/>
																</svg>
																Error
															</span>
														{/if}
													</td>
													<td class="px-4 py-3 text-sm text-gray-900">{item.name}</td>
													<td class="px-4 py-3 text-sm text-gray-600">
														{item.category}
														{#if item._categoryExists}
															<span
																class="ml-1 rounded bg-green-100 px-1.5 py-0.5 text-xs text-green-700"
																>exists</span
															>
														{:else if item.category}
															<span
																class="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-700"
																>new</span
															>
														{/if}
													</td>
													<td class="px-4 py-3 text-sm text-gray-900"
														>{getCurrentCount(item.quantity, item.donations ?? 0)}</td
													>
													<td class="px-4 py-3 text-sm text-gray-900">{item.donations ?? 0}</td>
													<td class="px-4 py-3 whitespace-nowrap">
														{#if item._hasImage}
															{#if item._imageSource === 'url'}
																<button
																	onclick={() => openImagePreview(item)}
																	class="inline-flex cursor-pointer items-center gap-1 text-xs text-blue-600 hover:text-blue-800 hover:underline"
																	title="Click to preview"
																>
																	<svg class="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
																		<path
																			fill-rule="evenodd"
																			d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm12 12H4l4-8 3 6 2-4 3 6z"
																			clip-rule="evenodd"
																		/>
																	</svg>
																	URL
																</button>
															{:else if item._imageSource === 'zip'}
																<button
																	onclick={() => openImagePreview(item)}
																	class="inline-flex cursor-pointer items-center gap-1 text-xs text-purple-600 hover:text-purple-800 hover:underline"
																	title="Click to preview"
																>
																	<svg class="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
																		<path
																			fill-rule="evenodd"
																			d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm12 12H4l4-8 3 6 2-4 3 6z"
																			clip-rule="evenodd"
																		/>
																	</svg>
																	File
																</button>
															{:else if item._imageSource === 'excel'}
																<button
																	onclick={() => openImagePreview(item)}
																	class="inline-flex cursor-pointer items-center gap-1 text-xs text-emerald-600 hover:text-emerald-800 hover:underline"
																	title="Click to preview"
																>
																	<svg class="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
																		<path
																			fill-rule="evenodd"
																			d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm12 12H4l4-8 3 6 2-4 3 6z"
																			clip-rule="evenodd"
																		/>
																	</svg>
																	Excel
																</button>
															{/if}
														{:else}
															<span class="text-xs text-gray-400">—</span>
														{/if}
													</td>
												</tr>
											{/each}
										</tbody>
									</table>
								</div>
							</div>
						</div>
					{:else if importStep === 'complete'}
						<!-- Complete Step -->
						<div class="py-12 text-center">
							<svg
								class="mx-auto mb-4 h-16 w-16 text-green-500"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
								/>
							</svg>
							<h3 class="mb-2 text-lg font-medium text-gray-900">Import Successful!</h3>
							<p class="text-sm text-gray-500">Items have been added to your inventory</p>
						</div>
					{/if}
	</div>
	{#snippet footer()}
		{@const changes = processedImportPreviewData.filter((i) => i._importAction === 'create' || i._importAction === 'update').length}
		{#if importStep === 'preview'}
			<button type="button" class="btn" onclick={() => (importStep = 'upload')} disabled={importing}>Back</button>
		{/if}
		<button type="button" class="btn" onclick={closeImportModal}>{importing ? 'Hide' : importStep === 'complete' ? 'Close' : 'Cancel'}</button>
		{#if importStep === 'upload'}
			<button type="button" class="btn primary" onclick={() => (importStep = 'preview')} disabled={importing || processedImportPreviewData.length === 0}><Check size={15} />Continue to review</button>
		{:else if importStep === 'preview'}
			<button type="button" class="btn primary" onclick={handleImportConfirm} disabled={importing || changes === 0}>
				{#if importing}<Loader2 size={15} class="animate-spin" />Importing…{:else}<Check size={15} />Save {changes} {changes === 1 ? 'change' : 'changes'}{/if}
			</button>
		{/if}
	{/snippet}
</Dialog>

<ExportModal
	bind:show={showExportModal}
	items={items}
	isExporting={isExporting}
	onExport={handleExportConfirm}
	onCancel={() => exportAbortController?.abort()}
/>

<!-- Image preview lightbox for import review -->
{#if importPreviewImageUrl}
	<div
		class="fixed inset-0 z-9999 flex items-center justify-center bg-black/80"
		role="button"
		tabindex="0"
		aria-label="Close image preview"
		onclick={closeImagePreview}
		onkeydown={(e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				closeImagePreview();
			}
		}}
	>
		<div
			class="relative mx-4 w-full max-w-2xl"
			role="button"
			tabindex="0"
			aria-label="Image preview content"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
		>
			<!-- Header -->
			<div class="flex items-center justify-between rounded-t-xl bg-white px-4 py-3">
				<p class="truncate text-sm font-medium text-gray-800">{importPreviewImageName}</p>
				<button
					onclick={closeImagePreview}
					class="ml-4 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
					aria-label="Close preview"
				>
					<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M6 18L18 6M6 6l12 12"
						/>
					</svg>
				</button>
			</div>
			<!-- Image -->
			<div
				class="flex max-h-[70vh] items-center justify-center overflow-hidden rounded-b-xl bg-gray-50 p-4"
			>
				<img
					src={importPreviewImageUrl}
					alt={importPreviewImageName}
					class="max-h-[65vh] max-w-full rounded object-contain"
				/>
			</div>
		</div>
	</div>
{/if}

{#if showBorrowersModal && selectedBorrowersItem}
	<ItemBorrowersModal
		item={selectedBorrowersItem}
		onClose={() => {
			showBorrowersModal = false;
			selectedBorrowersItem = null;
		}}
	/>
{/if}

<!-- Stock reconciliation -->
{#if reconcileItem}
	{@const rStock = stockOf(reconcileItem)}
	<Dialog
		open={!!reconcileItem}
		size="sm"
		title="Fix the count"
		subtitle="{reconcileItem.name} · records say {rStock.onShelf} on the shelf{reconcileItem.stockDiscrepancy ? `, but ${reconcileItem.stockDiscrepancy} ${reconcileItem.stockDiscrepancy === 1 ? 'is' : 'are'} not there` : ''}"
		tone="amber"
		busy={reconcileSaving}
		onclose={closeReconcileModal}
	>
		{#snippet icon()}<Pencil size={22} />{/snippet}
		{#snippet context()}{@render eqCard(reconcileItem!, [['Records say', rStock.onShelf]], getItemStatus(reconcileItem!))}{/snippet}
		<label class="fld full"><span>Counted on the shelf</span><input type="number" min="0" bind:value={reconcileCount} /></label>
		<label class="fld full"><span>Note</span><textarea rows="3" bind:value={reconcileNotes} placeholder="Optional"></textarea></label>
		{#snippet footer()}
			<button type="button" class="btn" onclick={closeReconcileModal} disabled={reconcileSaving}>Cancel</button>
			<button type="button" class="btn primary" onclick={submitReconcile} disabled={reconcileSaving}>{#if reconcileSaving}<Loader2 size={15} class="animate-spin" />Saving…{:else}<Check size={15} />Save count{/if}</button>
		{/snippet}
	</Dialog>
{/if}

