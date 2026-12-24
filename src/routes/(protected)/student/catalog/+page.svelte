<script lang="ts">
	/**
	 * Student equipment catalog (catalog-settings-preview.html, and the one-request
	 * lock in f_onereq.js). One card per kind of equipment: the sizes of the same
	 * piece share a card with size buttons, the photo fills the card and opens in
	 * full, and the card shows what is free on the first two bookable days. Add
	 * straight from the card; a request bar at the bottom. Students see only what
	 * is free on the days they can book and their own history, never lab-wide
	 * counts or names.
	 */
	import '$lib/styles/redesign.css';
	import { sizedItemImage, EAGER_IMAGE_COUNT } from '$lib/utils/itemImage';
	import { onMount, tick } from 'svelte';
	import SearchWithHistory from '$lib/components/ui/SearchWithHistory.svelte';
	import { user } from '$lib/stores/auth';
	import { goto } from '$app/navigation';
	import { catalogAPI, type CatalogResponse, type CatalogFilters, type CatalogItem } from '$lib/api/catalog';
	import type { DayAvailability } from '$lib/api/inventory';
	import { subscribeToInventoryChanges } from '$lib/api/inventory';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { replacementObligationsAPI, type ReplacementObligation } from '$lib/api/replacementObligations';
	import { requestCartCount, requestCartStore, requestCartItems, requestCartInitialized } from '$lib/stores/requestCart';
	import { get } from 'svelte/store';
	import { toastStore } from '$lib/stores/toast';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import StudentEquipmentPanel from '$lib/components/student/StudentEquipmentPanel.svelte';
	import PhotoViewer, { type ViewerPhoto } from '$lib/components/ui/PhotoViewer.svelte';
	import { equipmentName, sizeLabel, equipmentGroupKey } from '$lib/utils/equipmentDisplay';
	import { statusLabel } from '$lib/utils/statusDisplay';
	import { reqCode, shownStatus } from '$lib/components/requests/requestModel';
	import { ClipboardList, Search, TriangleAlert, RotateCcw, Plus, Minus, Lock, Trash2, ChevronRight, ChevronLeft, CircleX, Expand } from 'lucide-svelte';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';

	// Where the student was on this page last time (search, filters, sort,
	// layout, page number); empty on a fresh load and on the server.
	const saved = recallView<{
		viewMode: 'grid' | 'list';
		searchQuery: string;
		selectedCategory: string;
		selectedAvailability: string;
		selectedRequired: string;
		sortBy: string;
		currentPage: number;
	}>();

	// ── The days a student can book ────────────────────────────────────────
	// The earliest day is the day after tomorrow (same-day and next-day are
	// never allowed; BorrowRequestController::bookingWindow), then the day after
	// that (the default window), in the school's time zone. The cards and the
	// equipment panel show both. The same dates as the
	// request page, so both read the same cached availability.
	function bookableDay(offset: number) {
		const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
		const [y, m, d] = today.split('-').map(Number);
		const day = new Date(Date.UTC(y, m - 1, d + offset));
		const part = (o: Intl.DateTimeFormatOptions) => day.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
		return {
			key: day.toISOString().slice(0, 10),
			short: `${part({ weekday: 'short' })} ${part({ day: 'numeric' })}`,
			long: `${part({ weekday: 'short' })}, ${part({ month: 'short', day: 'numeric' })}`
		};
	}
	const days = [2, 3].map(bookableDay);
	const CARD_DAYS = 2;

	// UI State Management
	let viewMode = $state<'grid' | 'list'>(saved.viewMode ?? 'grid');
	let isLoading = $state(true);
	// True from the moment the student types until results for that text arrive.
	let isSearching = $state(false);
	// Bumped on every keystroke; a fetch only ends "searching" if it started
	// after the latest keystroke (so an older/background fetch can't end it early).
	let searchVersion = 0;
	// Results area shows placeholders during the first load and while searching.
	const showSkeleton = $derived(isLoading || isSearching);
	let error = $state<string | null>(null);
	/** The kind of equipment open in the panel (its group key). */
	let selectedKey = $state<string | null>(null);
	let hasShownUnauthorizedToast = $state(false);
	let hasNoEnrollment = $state(false);
	let loadingClassCodes = $state(false);
	/** Enrollment is unknown until the class list has been read once. */
	let classCodesLoaded = $state(false);
	/** The class check failed: says nothing about enrollment, so offer a retry. */
	let enrollmentError = $state(false);
	let availableClassCodes = $state<any[]>([]);
	let unresolvedObligationCount = $state(0);
	let owedNow = $state<ReplacementObligation[]>([]);

	// This student's own requests (the server returns only theirs). They feed
	// the one-request lock and "Your history with it" in the panel.
	const MY_REQUESTS = { sortBy: 'createdAt' as const, limit: 1000 };
	let myRequests = $state<BorrowRequestRecord[]>(borrowRequestsAPI.peekCachedList(MY_REQUESTS)?.requests ?? []);

	/** Statuses that count as the one open request (the server blocks a second one). */
	const OPEN = ['pending_instructor', 'approved_instructor', 'ready_for_pickup', 'borrowed', 'pending_return', 'pending_appeal'];
	// A quick first answer from the small "anything in progress?" read the server
	// renders with the page; the full list above confirms it (and adds borrowed).
	const QUICK_CHECK = {
		statuses: ['pending_instructor', 'approved_instructor', 'ready_for_pickup', 'borrowed', 'pending_return', 'pending_appeal', 'missing'] as BorrowRequestRecord['status'][],
		limit: 1
	};
	let quickCheck = $state<BorrowRequestRecord | null>(borrowRequestsAPI.peekCachedList(QUICK_CHECK)?.requests[0] ?? null);
	let myRequestsLoaded = $state(false);
	const openRequest = $derived(
		myRequests.find((r) => OPEN.includes(r.status)) ?? (!myRequestsLoaded && quickCheck && quickCheck.status !== 'missing' ? quickCheck : null)
	);
	const missingRequest = $derived(
		myRequests.find((r) => r.status === 'missing') ?? (!myRequestsLoaded && quickCheck?.status === 'missing' ? quickCheck : null)
	);
	const hasUnresolvedObligations = $derived(!!missingRequest || unresolvedObligationCount > 0);
	const hasPendingRequest = $derived(!!openRequest);
	/** The latest request was declined and can still be appealed: say so, adding stays open. */
	const declinedRequest = $derived.by(() => {
		const latest = myRequests[0];
		if (!latest || latest.status !== 'rejected' || (latest.appealCount ?? 0) > 0) return null;
		if (latest.rejectReason === 'Request cancelled by student') return null;
		return new Date(latest.borrowDate).getTime() >= Date.now() - 86_400_000 ? latest : null;
	});
	const lock = $derived<'hold' | 'open' | null>(hasUnresolvedObligations ? 'hold' : hasPendingRequest ? 'open' : null);
	const notEnrolled = $derived(classCodesLoaded && !enrollmentError && (hasNoEnrollment || availableClassCodes.length === 0));

	async function loadStudentClassCodes() {
		loadingClassCodes = true;
		hasNoEnrollment = false;
		enrollmentError = false;
		try {
			const response = await fetch('/api/class-codes/my-classes', {
				method: 'GET',
				credentials: 'include',
				headers: {
					'Content-Type': 'application/json'
				}
			});
			if (!response.ok) throw new Error('Failed to fetch class codes');
			const data = await response.json();
			availableClassCodes = data.classCodes || [];
			if (availableClassCodes.length === 0) {
				hasNoEnrollment = true;
			}
		} catch (error) {
			console.error('[CLASS-CODES] Failed to load class codes:', error);
			enrollmentError = true;
		} finally {
			loadingClassCodes = false;
			classCodesLoaded = true;
		}
	}

	async function checkPendingRequest(): Promise<void> {
		try {
			const res = await borrowRequestsAPI.list(QUICK_CHECK);
			quickCheck = res.requests[0] ?? null;
		} catch (err) {
			quickCheck = null;
			console.error('[PENDING-CHECK] Failed to load pending request status:', err);
		}
	}

	async function loadMyRequests(forceRefresh = false): Promise<void> {
		try {
			const res = await borrowRequestsAPI.list(MY_REQUESTS, { forceRefresh });
			myRequests = res.requests;
			myRequestsLoaded = true;
		} catch (err) {
			console.error('[MY-REQUESTS] Failed to load your requests:', err);
		}
	}

	async function loadObligationStatus(): Promise<void> {
		try {
			const [obResponse, reqResponse] = await Promise.all([
				replacementObligationsAPI.getObligations({
					status: 'pending',
					limit: 20
				}),
				borrowRequestsAPI.list({
					status: 'missing',
					limit: 1
				})
			]);
			const pendingObligations = obResponse.total || 0;
			owedNow = obResponse.obligations ?? [];
			const missingRequests = reqResponse.total || 0;
			unresolvedObligationCount = Math.max(pendingObligations, missingRequests);
		} catch {
			unresolvedObligationCount = 0;
		}
	}

	// Filter State
	let searchQuery = $state(saved.searchQuery ?? '');
	let selectedCategory = $state(saved.selectedCategory ?? 'all');
	let selectedAvailability = $state(saved.selectedAvailability ?? 'all');
	let selectedRequired = $state(saved.selectedRequired ?? 'all');
	let sortBy = $state(saved.sortBy ?? 'name');
	let currentPage = $state(saved.currentPage ?? 1);

	// Data State & Progressive Loading Controls
	// First screen: the current view's first page from the cache or the data the
	// server rendered this page with (the default view), so it is in the HTML. A
	// remembered search/filter only exists in the browser after a client-side
	// visit, so server render and hydration still both use the defaults.
	const initialCatalog = catalogAPI.peekCachedCatalog({
		search: saved.searchQuery || undefined,
		category: saved.selectedCategory && saved.selectedCategory !== 'all' ? saved.selectedCategory : undefined,
		availability: (saved.selectedAvailability as CatalogFilters['availability']) || 'all',
		required: (saved.selectedRequired as CatalogFilters['required']) || 'all',
		sortBy: (saved.sortBy as CatalogFilters['sortBy']) || 'name',
		page: 1,
		limit: 20
	});
	let catalogData = $state<CatalogResponse | null>(initialCatalog);
	if (initialCatalog) isLoading = false;
	let categories = $derived.by(() => catalogData?.categories ?? []);

	// What is free on the two bookable days, for every piece of equipment (one
	// read of the whole catalog with per-day availability; cached and marked
	// stale by the realtime hub like every catalog read).
	const AVAIL_FILTERS = { availability: 'all' as const, sortBy: 'name' as const, dates: days.map((d) => d.key) };
	const initialAvail = catalogAPI.peekFullCatalog(AVAIL_FILTERS);
	let availItems = $state<CatalogItem[]>(initialAvail?.items ?? []);
	const availById = $derived(new Map(availItems.map((i) => [String(i.id), i.availability ?? null])));

	async function loadAvailability(forceRefresh = false): Promise<void> {
		try {
			const res = await catalogAPI.getFullCatalog(AVAIL_FILTERS, { forceRefresh });
			availItems = res.items;
		} catch (err) {
			console.error('[CATALOG-AVAILABILITY] Failed to load per-day availability:', err);
		}
	}

	/** Free pieces on each bookable day. Before the per-day read lands, the shelf count. */
	function freeOn(item: CatalogItem): number[] {
		const a: Record<string, DayAvailability> | null | undefined = availById.get(String(item.id)) ?? item.availability;
		if (a) return days.map((d) => Math.max(0, a[d.key]?.free ?? 0));
		const shelf = Math.max(0, item.available ?? item.quantity + (item.donations ?? 0));
		return days.map(() => shelf);
	}
	const canBorrow = (item: CatalogItem) => freeOn(item).some((n) => n > 0);

	/** Required equipment, from the whole catalog when it is known. */
	const requiredNames = $derived.by(() => {
		const source = availItems.length ? availItems : (catalogData?.items ?? []);
		return [...new Set(source.filter((i) => i.isrequired).map((i) => i.name))];
	});
	function listNames(names: string[]): string {
		if (names.length < 2) return names.join('');
		return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
	}

	let inFlightLoadId = 0;
	const progressivePageSize = 20;

	// Client-side pagination
	// Fills whole rows of 5, 4 or 2 cards (see .pgrid).
	const itemsPerPageGrid = 20;
	const itemsPerPageList = 10;
	const itemsPerPage = $derived(viewMode === 'grid' ? itemsPerPageGrid : itemsPerPageList);
	// One card per kind of equipment: items with the same name are its sizes
	// (Baymard: combine variations into one list item). Kept in the server's
	// order. While later pages are still loading, one placeholder per missing
	// item holds their place.
	interface EquipmentGroup {
		key: string;
		name: string;
		items: CatalogItem[];
		placeholder?: boolean;
	}
	const groups = $derived.by<EquipmentGroup[]>(() => {
		if (!catalogData) return [];
		const byKey = new Map<string, EquipmentGroup>();
		const out: EquipmentGroup[] = [];
		for (const item of catalogData.items) {
			const key = equipmentGroupKey(item.name);
			let g = byKey.get(key);
			if (!g) {
				g = { key, name: equipmentName(item.name), items: [] };
				byKey.set(key, g);
				out.push(g);
			}
			g.items.push(item);
		}
		for (let i = catalogData.items.length; i < catalogData.total; i++) out.push({ key: `placeholder-${i}`, name: '', items: [], placeholder: true });
		return out;
	});
	const sizeCount = $derived(catalogData?.items.length ?? 0);
	const totalPages = $derived(Math.max(1, Math.ceil(groups.length / itemsPerPage)));
	const pageGroups = $derived(groups.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage));

	// The size shown on each card: the one picked, else one already in the
	// request, else the first.
	let sizeSel = $state<Record<string, number>>({});
	function sizeIndexOf(g: EquipmentGroup): number {
		const picked = sizeSel[g.key];
		if (picked !== undefined && picked < g.items.length) return picked;
		const inCart = g.items.findIndex((i) => !!cartEntryFor(i.id));
		return inCart >= 0 ? inCart : 0;
	}
	const shownItem = (g: EquipmentGroup) => g.items[sizeIndexOf(g)];
	function pickSize(g: EquipmentGroup, index: number) {
		sizeSel = { ...sizeSel, [g.key]: index };
	}
	const selectedGroup = $derived(selectedKey ? (groups.find((g) => g.key === selectedKey) ?? null) : null);
	const selectedItem = $derived(selectedGroup && !selectedGroup.placeholder ? shownItem(selectedGroup) : null);

	// The full photo, opened from a card (the panel has its own).
	let viewerKey = $state<string | null>(null);
	const viewerGroup = $derived(viewerKey ? (groups.find((g) => g.key === viewerKey) ?? null) : null);
	const viewerSizes = $derived(viewerGroup ? viewerGroup.items.map((item, i) => ({ item, i })).filter((x) => !!x.item.picture) : []);
	const viewerPhotos = $derived<ViewerPhoto[]>(
		viewerSizes.map(({ item }) => ({ src: item.picture as string, alt: `${viewerGroup?.name ?? ''} ${sizeLabel(item.specification)}`.trim(), label: sizeLabel(item.specification) || undefined }))
	);
	const viewerIndex = $derived(viewerGroup ? Math.max(0, viewerSizes.findIndex((x) => x.i === sizeIndexOf(viewerGroup))) : 0);

	const sortOptions = [
		{ value: 'name', label: 'Name (A–Z)' },
		{ value: 'category', label: 'Category' },
		{ value: 'availability', label: 'Most available' },
		{ value: 'recent', label: 'Recently added' },
		{ value: 'updated', label: 'Recently updated' }
	];

	function getCategoryName(item: CatalogItem): string {
		const cat = item.categoryId ? categories.find((c) => c.id === item.categoryId) : null;
		return cat?.name ?? item.categoryName ?? item.category ?? 'Uncategorized';
	}

	function pageList(cur: number, total: number): (number | '…')[] {
		if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
		const out: (number | '…')[] = [1];
		if (cur > 3) out.push('…');
		for (let p = Math.max(2, cur - 1); p <= Math.min(total - 1, cur + 1); p++) out.push(p);
		if (cur < total - 2) out.push('…');
		out.push(total);
		return out;
	}

	/**
	 * Fetch catalog data from API with current filters using progressive offloading and Promise.allSettled
	 */
	async function fetchCatalog(options: { background?: boolean; forceRefresh?: boolean } = {}): Promise<void> {
		const background = options.background === true;
		const loadId = ++inFlightLoadId;
		const searchVersionAtStart = searchVersion;

		try {
			if (!background) {
				isLoading = true;
			}
			error = null;

			const baseFilters: CatalogFilters = {
				search: searchQuery || undefined,
				category: selectedCategory !== 'all' ? selectedCategory : undefined,
				availability: (selectedAvailability as any) || 'all',
				required: (selectedRequired as CatalogFilters['required']) || 'all',
				sortBy: (sortBy as any) || 'name',
				limit: progressivePageSize
			};

			// Step 1: Fetch first page
			const firstPageRes = await catalogAPI.getCatalog({ ...baseFilters, page: 1 }, { forceRefresh: options.forceRefresh });

			if (loadId !== inFlightLoadId) return;
			catalogData = firstPageRes;

			if (!background) {
				isLoading = false;
			}
			// Results for the latest typed text are on screen.
			if (searchVersionAtStart === searchVersion) {
				isSearching = false;
			}

			// Load required items into cart as soon as page 1 resolves
			loadrequiredItemsToCart();

			// Step 2: Fetch remaining pages concurrently using Promise.allSettled
			const totalPagesCount = firstPageRes.pages;
			if (totalPagesCount > 1) {
				const remainingPromises = [];
				for (let p = 2; p <= totalPagesCount; p++) {
					const pageNum = p;
					const promise = catalogAPI
						.getCatalog({ ...baseFilters, page: pageNum }, { forceRefresh: options.forceRefresh })
						.then((nextRes) => {
							if (loadId === inFlightLoadId && nextRes && nextRes.items && catalogData) {
								const existingIds = new Set(catalogData.items.map((i) => i.id));
								const newItems = nextRes.items.filter((i) => !existingIds.has(i.id));
								catalogData.items = [...catalogData.items, ...newItems];
								loadrequiredItemsToCart();
							}
							return nextRes;
						});
					remainingPromises.push(promise);
				}
				await Promise.allSettled(remainingPromises);
			}
		} catch (err) {
			if (loadId !== inFlightLoadId) return;
			const errorMsg = err instanceof Error ? err.message : 'Failed to load catalog';
			const isUnauthorized = /(^|\s)(unauthorized|401|session expired)(\s|$)/i.test(errorMsg);

			if (isUnauthorized) {
				if (!hasShownUnauthorizedToast) {
					hasShownUnauthorizedToast = true;
					toastStore.error('Your session has expired. Please sign in again.', 'Authentication Required', 4500);
				}
				error = null;
				await goto('/auth/login');
				return;
			}

			if (!background) {
				error = errorMsg;
			}
			console.error('Catalog fetch error:', err);

			if (!background) {
				toastStore.error(`Could not load the catalog: ${errorMsg}`, 'Catalog');
			}
		} finally {
			if (loadId === inFlightLoadId && !background) {
				isLoading = false;
			}
			// Also stop the searching state if this search failed.
			if (loadId === inFlightLoadId && searchVersionAtStart === searchVersion) {
				isSearching = false;
			}
		}
	}

	const filtersOn = $derived(!!searchQuery || selectedCategory !== 'all' || selectedRequired !== 'all' || sortBy !== 'name');

	/**
	 * Clear all filters and reset to default state
	 */
	async function clearFilters(): Promise<void> {
		clearTimeout(searchTimeout);
		searchQuery = '';
		selectedCategory = 'all';
		selectedAvailability = 'all';
		selectedRequired = 'all';
		sortBy = 'name';
		currentPage = 1;
		error = null;
		await fetchCatalog();
	}

	/** The page buttons sit under the cards, so a new page starts from the top. */
	async function goToPage(pageNum: number): Promise<void> {
		if (pageNum < 1 || pageNum > totalPages) return;
		currentPage = pageNum;
		await tick();
		window.scrollTo({ top: 0, behavior: 'instant' });
	}

	/**
	 * Handle search input (debounced)
	 */
	let searchTimeout: ReturnType<typeof setTimeout>;
	function handleSearch(query: string): void {
		searchQuery = query;
		currentPage = 1;
		searchVersion++;
		isSearching = true;
		clearTimeout(searchTimeout);
		searchTimeout = setTimeout(() => {
			fetchCatalog({ background: true, forceRefresh: true });
		}, 300);
	}

	function handleFilterChange(): void {
		currentPage = 1;
		fetchCatalog();
	}

	function setRequired(v: 'all' | 'required') {
		if (selectedRequired === v) return;
		selectedRequired = v;
		handleFilterChange();
	}

	function openDetails(item: CatalogItem): void {
		const key = equipmentGroupKey(item.name);
		const g = groups.find((x) => x.key === key);
		const index = g ? g.items.findIndex((i) => i.id === item.id) : -1;
		if (g && index >= 0) pickSize(g, index);
		selectedKey = key;
	}
	function openGroup(g: EquipmentGroup): void {
		if (!g.placeholder) selectedKey = g.key;
	}

	function closeDetails(): void {
		selectedKey = null;
	}

	/** Why adding is closed right now, or null when it is open. */
	function blockedReason(): string | null {
		if (hasUnresolvedObligations)
			return 'You have missing or damaged equipment to replace. Replace it before you request more equipment.';
		if (hasPendingRequest) return 'You already have a request in progress. You can send the next one once it is returned.';
		if (notEnrolled) return 'You must be enrolled in a class to request equipment.';
		if (enrollmentError) return "We couldn't check your classes. Retry, then add it.";
		return null;
	}

	/**
	 * Add item to request cart (shop-style behavior without redirect).
	 */
	async function requestItem(item: CatalogItem): Promise<void> {
		const blocked = blockedReason();
		if (blocked) {
			toastStore.error(blocked, 'Cannot add equipment');
			return;
		}

		if (!canBorrow(item) && !item.isrequired) {
			toastStore.error('None of this equipment is free on the days you can book.', 'Cannot add equipment');
			return;
		}

		try {
			const result = await requestCartStore.addItem({
				itemId: item.id,
				name: item.name,
				maxQuantity: availableQuantityForItem(item),
				categoryId: item.categoryId,
				picture: item.picture
			});

			if (result === 'added') {
				toastStore.success(`${item.name} was added to your request.`, 'Added');
				return;
			}

			if (result === 'incremented') {
				toastStore.success(`You now have more ${item.name} in your request.`, 'Request updated');
				return;
			}

			toastStore.info(`Your request already has the most ${item.name} you can borrow.`, 'Most you can borrow');
		} catch (error) {
			console.error('Failed to add item to cart:', error);
			toastStore.error('Could not add it to your request. Please try again.', 'Error');
		}
	}

	// Helper: find cart entry for an item
	function cartEntryFor(itemId: string) {
		return $requestCartItems.find((i) => i.itemId === itemId);
	}

	function availableQuantityForItem(item: CatalogItem): number {
		return item.currentCount ?? item.quantity + (item.donations ?? 0);
	}

	async function incrementItem(item: CatalogItem) {
		if (hasPendingRequest || hasUnresolvedObligations) return;
		const entry = cartEntryFor(item.id);
		if (!entry) {
			await requestItem(item);
			return;
		}
		if (entry.quantity >= maxQuantityForItem(item)) {
			toastStore.info(`Your request already has the most ${item.name} you can borrow.`, 'Most you can borrow');
			return;
		}
		try {
			await requestCartStore.setQuantity(item.id, entry.quantity + 1);
		} catch (err) {
			console.error('Failed to increment quantity', err);
			toastStore.error('Could not change how many.', 'Error');
		}
	}

	async function decrementItem(item: CatalogItem) {
		if (hasPendingRequest || hasUnresolvedObligations) return;
		const entry = cartEntryFor(item.id);
		if (!entry) return;
		try {
			if (entry.quantity <= 1) {
				if (item.isrequired) return;
				await requestCartStore.removeItem(item.id);
			} else {
				await requestCartStore.setQuantity(item.id, entry.quantity - 1);
			}
		} catch (err) {
			console.error('Failed to decrement quantity', err);
			toastStore.error('Could not change how many.', 'Error');
		}
	}

	function maxQuantityForItem(item: CatalogItem): number {
		const availableQuantity = availableQuantityForItem(item);
		return item.maxQuantityPerRequest ? Math.min(item.maxQuantityPerRequest, availableQuantity) : availableQuantity;
	}

	async function removeItemFromRequest(item: CatalogItem): Promise<void> {
		if (hasPendingRequest || hasUnresolvedObligations) return;
		if (!cartEntryFor(item.id)) return;
		try {
			await requestCartStore.removeItem(item.id);
			toastStore.info(`${item.name} was taken out of your request.`, 'Removed');
		} catch (err) {
			console.error('Failed to remove item from request list:', err);
			toastStore.error('Could not take it out. Please try again.', 'Error');
		}
	}

	async function handleQuantityInput(item: CatalogItem, valueStr: string, element?: HTMLInputElement) {
		if (hasPendingRequest || hasUnresolvedObligations) return;
		let quantity = parseInt(valueStr, 10);
		const maxQty = maxQuantityForItem(item);

		if (isNaN(quantity) || quantity < 1) {
			quantity = 1;
		} else if (quantity > maxQty) {
			quantity = maxQty;
			toastStore.info(`You can borrow up to ${maxQty}.`, 'Changed to the most allowed');
		}

		if (element) {
			element.value = String(quantity);
		}

		try {
			await requestCartStore.setQuantity(item.id, quantity);
		} catch (err) {
			console.error('Failed to update quantity', err);
			toastStore.error('Could not change how many.', 'Error');
		}
	}

	/**
	 * Load catalog on component mount
	 */
	onMount(() => {
		loadStudentClassCodes();
		checkPendingRequest();
		loadMyRequests();
		loadObligationStatus();
		loadAvailability();

		// Initialize cart from database
		requestCartStore.init().catch((error) => {
			console.error('Failed to initialize cart:', error);
		});

		const currentFilters: CatalogFilters = {
			search: searchQuery || undefined,
			category: selectedCategory !== 'all' ? selectedCategory : undefined,
			availability: (selectedAvailability as any) || 'all',
			required: (selectedRequired as CatalogFilters['required']) || 'all',
			sortBy: (sortBy as any) || 'name',
			page: 1,
			limit: progressivePageSize
		};

		const cached = catalogAPI.peekCachedCatalog(currentFilters);
		if (cached) {
			catalogData = cached;
			isLoading = false;
			// Load required items into cart after catalog is loaded
			loadrequiredItemsToCart();
			// Resolves from cache unless the realtime hub has flagged a change.
			fetchCatalog({ background: true });
		} else {
			fetchCatalog();
		}

		// Set up refresh timer for periodic cache refresh (optional)
		const refreshInterval = setInterval(
			() => {
				fetchCatalog({ background: true }).catch((err) => {
					console.warn('Background catalog refresh failed:', err);
				});
			},
			5 * 60 * 1000
		);

		// The lock and "Your history with it" follow the student's own requests.
		const unsubRequests = borrowRequestsAPI.subscribeToChanges(() => {
			checkPendingRequest();
			loadMyRequests();
			loadObligationStatus();
		});

		return () => {
			clearInterval(refreshInterval);
			clearTimeout(searchTimeout);
			unsubRequests();
		};
	});

	/**
	 * Load required items into the request cart
	 * This ensures required items are always available in the cart dropdown
	 */
	// The check runs after every catalog page and realtime refresh, often several
	// at once. Overlapping runs all saw the list before any add landed and each
	// added the same item — and the server raises the quantity of an item that is
	// already there. So runs never overlap (a call during a run schedules one
	// more run), and an item is added at most once per visit.
	let requiredSyncRunning: Promise<void> | null = null;
	let requiredSyncAgain = false;
	const requiredAddedThisVisit = new Set<string>();

	function loadrequiredItemsToCart(): Promise<void> {
		if (requiredSyncRunning) {
			requiredSyncAgain = true;
			return requiredSyncRunning;
		}
		requiredSyncRunning = (async () => {
			try {
				do {
					requiredSyncAgain = false;
					await syncRequiredItemsToCart();
				} while (requiredSyncAgain);
			} finally {
				requiredSyncRunning = null;
			}
		})();
		return requiredSyncRunning;
	}

	async function syncRequiredItemsToCart(): Promise<void> {
		if (!catalogData) return;

		// Filter required items from catalog
		const requiredItems = catalogData.items.filter((item) => item.isrequired === true);

		if (requiredItems.length === 0) return;

		// Wait for the saved list. Checking before it arrived made every item
		// look missing, and adding an item already in the list raises its
		// quantity on the server — so each visit inflated every required item.
		await requestCartStore.init();
		if (!get(requestCartInitialized)) return;

		// Add required items that aren't already in the cart. Read the list again
		// for each item: an add replaces it with the server's copy.
		for (const item of requiredItems) {
			const alreadyInCart = get(requestCartItems).some((cartItem) => cartItem.itemId === item.id);

			if (!alreadyInCart && !requiredAddedThisVisit.has(item.id)) {
				requiredAddedThisVisit.add(item.id);
				try {
					await requestCartStore.addItem({
						itemId: item.id,
						name: item.name,
						maxQuantity: availableQuantityForItem(item),
						categoryId: item.categoryId,
						picture: item.picture
					});
				} catch (error) {
					console.error('Failed to add required item to cart:', error);
				}
			}
		}
	}

	// Real-time inventory updates via SSE
	onMount(() => {
		const unsub = subscribeToInventoryChanges(
			(event) => {
				// A (re)connect reports 'refresh', not a change: re-read through the
				// cache (which the hub already marked stale if anything moved) instead
				// of force-reloading every catalog page a few seconds after each visit.
				const isRealChange = (event as { action?: string }).action !== 'refresh';
				loadAvailability(isRealChange);
				fetchCatalog({ background: true, forceRefresh: isRealChange })
					.then(() => {
						// Reload required items after inventory update
						loadrequiredItemsToCart();
					})
					.catch((err) => {
						console.error('[STUDENT-CATALOG-SSE] Failed to refresh catalog:', err);
					});
			},
			{
				onError: (err) => console.error('[STUDENT-CATALOG-SSE] Connection error:', err)
			}
		);
		return () => {
			unsub();
		};
	});

	// Reset to page 1 when filters or view mode changes (not on open: that would
	// undo a remembered page number).
	onViewChange(
		() => [searchQuery, selectedCategory, selectedAvailability, selectedRequired, sortBy, viewMode],
		() => (currentPage = 1)
	);

	rememberView(() => ({
		viewMode,
		searchQuery,
		selectedCategory,
		selectedAvailability,
		selectedRequired,
		sortBy,
		currentPage
	}));

	// ── Words on screen ───────────────────────────────────────────────────
	const freeLevel = (n: number) => (n >= 3 ? 'ok' : n > 0 ? 'lo' : 'no');
	/** "REQ-… is ready for pickup." */
	function openPhrase(st: string): string {
		if (st === 'pending_return') return 'being checked after the return';
		if (st === 'pending_appeal') return 'appealed and under review';
		return statusLabel(st).toLowerCase();
	}
	const holdLine = $derived.by(() => {
		// What is still owed now: a request can have one piece settled and another not.
		const o = owedNow[0];
		if (o) {
			const more = owedNow.length - 1;
			return {
				what: `${o.type === 'damaged' ? 'damaged' : 'missing'} ${o.itemName.toLowerCase()}${more ? ` and ${more} more` : ''}`,
				code: o.requestCode || (o.borrowRequestId ? reqCode(o.borrowRequestId) : 'your walk-in')
			};
		}
		const r = missingRequest;
		if (!r) return null;
		const line = r.items.find((i) => i.inspection && i.inspection.status !== 'good');
		const what = line ? `${line.inspection?.status === 'damaged' ? 'damaged' : 'missing'} ${line.name.toLowerCase()}` : 'missing equipment';
		return { what, code: reqCode(r.id) };
	});
	const lockLabel = $derived(lock === 'hold' ? 'On hold' : lock === 'open' ? 'Request in progress' : notEnrolled ? 'Enrollment required' : '');
	/** The panel's note on why adding is closed. */
	const lockNote = $derived(
		lock === 'hold'
			? 'Borrowing is on hold until the equipment you owe is replaced'
			: lock === 'open' && openRequest
				? `You can add it once ${reqCode(openRequest.id)} is returned`
				: notEnrolled
					? 'You need to be in a class to request it'
					: ''
	);

	const cartPieces = $derived($requestCartCount);
	const cartKinds = $derived($requestCartItems.length);
	const selectedEntry = $derived(selectedItem ? cartEntryFor(selectedItem.id) : undefined);
</script>

<svelte:head>
	<title>Equipment catalog - Student Portal</title>
	<meta name="description" content="Browse the lab equipment and add what you need to your request." />
</svelte:head>

<!-- [− 1 +] and a remove button; required equipment shows a lock instead (preview qtyCtl). -->
{#snippet qtyCtl(item: CatalogItem, q: number)}
	{@const max = maxQuantityForItem(item)}
	<div class="qline">
		<div class="qtyc" role="group" aria-label="How many {item.name}">
			<button type="button" aria-label="Less" disabled={item.isrequired && q <= 1} onclick={(e) => (e.stopPropagation(), decrementItem(item))}><Minus size={14} /></button>
			<input
				value={q}
				inputmode="numeric"
				aria-label="How many"
				onclick={(e) => e.stopPropagation()}
				onkeydown={(e) => e.stopPropagation()}
				onchange={(e) => handleQuantityInput(item, e.currentTarget.value, e.currentTarget)}
			/>
			<button type="button" aria-label="More" disabled={q >= max} onclick={(e) => (e.stopPropagation(), incrementItem(item))}><Plus size={14} /></button>
		</div>
		{#if item.isrequired}
			<span class="qreq" title="Required for your class, so it stays in your request" aria-label="Required for your class"><Lock size={14} /></span>
		{:else}
			<button type="button" class="qrm" aria-label="Remove {item.name}" title="Remove" onclick={(e) => (e.stopPropagation(), removeItemFromRequest(item))}><Trash2 size={15} /></button>
		{/if}
	</div>
{/snippet}

<!-- The card or row action (preview cartFoot, locked as in f_onereq.js). -->
{#snippet cartFoot(item: CatalogItem)}
	{@const entry = cartEntryFor(item.id)}
	{#if lockLabel}
		<button type="button" class="btn sm full" disabled>{lockLabel}</button>
	{:else if entry}
		{@render qtyCtl(item, entry.quantity)}
	{:else if !canBorrow(item) && !item.isrequired}
		<button type="button" class="btn sm" disabled>None available</button>
	{:else}
		<button type="button" class="btn sm primary full" onclick={(e) => (e.stopPropagation(), requestItem(item))}><Plus size={14} />Add to request</button>
	{/if}
{/snippet}

<!-- What is free on the first two bookable days (dot + day + count). -->
{#snippet dayChips(item: CatalogItem)}
	<span class="frees">
		{#each freeOn(item).slice(0, CARD_DAYS) as n, i (i)}
			<span class="frc {freeLevel(n)}"><i></i>{days[i].short}<b>{n ? `${n} free` : 'None'}</b></span>
		{/each}
	</span>
{/snippet}

<!-- Size buttons for a kind of equipment, or its one size. -->
{#snippet sizeRow(g: EquipmentGroup, max: number)}
	{#if g.items.length < 2}
		{@const one = sizeLabel(g.items[0]?.specification)}
		<span class="sz1">{#if one}Size <b>{one}</b>{:else}One size{/if}</span>
	{:else}
		{@const sel = sizeIndexOf(g)}
		{@const rest = g.items.length - max - (sel >= max ? 1 : 0)}
		<span class="szs" role="radiogroup" aria-label="Size of {g.name}">
			{#each g.items.slice(0, max) as item, i (item.id)}
				<button type="button" class="sz" class:on={i === sel} role="radio" aria-checked={i === sel} onclick={(e) => (e.stopPropagation(), pickSize(g, i))}>{sizeLabel(item.specification) || `Size ${i + 1}`}</button>
			{/each}
			{#if sel >= max}
				<button type="button" class="sz on" role="radio" aria-checked="true" onclick={(e) => e.stopPropagation()}>{sizeLabel(g.items[sel].specification) || `Size ${sel + 1}`}</button>
			{/if}
			{#if rest > 0}
				<button type="button" class="sz more" onclick={(e) => (e.stopPropagation(), openGroup(g))}>+{rest} more</button>
			{/if}
		</span>
	{/if}
{/snippet}

{#snippet pager()}
	<span class="pages">
		<button type="button" disabled={currentPage < 2} aria-label="Previous page" onclick={() => goToPage(currentPage - 1)}><ChevronLeft size={14} /></button>
		{#each pageList(currentPage, totalPages) as p, i (i)}
			{#if p === '…'}<span class="gap">…</span>{:else}<button type="button" class={p === currentPage ? 'on' : ''} onclick={() => goToPage(p)}>{p}</button>{/if}
		{/each}
		<button type="button" disabled={currentPage >= totalPages} aria-label="Next page" onclick={() => goToPage(currentPage + 1)}><ChevronRight size={14} /></button>
	</span>
{/snippet}

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1 data-tour="student-catalog-header">Equipment catalog</h1>
			<p class="sub">
				{lock ? 'See each piece clearly, pick the size you need and check what is free on your day.' : 'See each piece clearly, pick the size you need and add it to your request.'}
			</p>
		</div>
		<div class="acts">
			{#if notEnrolled && !lock}
				<button type="button" class="btn primary" disabled data-tour="student-catalog-enroll" title="You must be enrolled in a class to request equipment"><ClipboardList size={16} />My request</button>
			{:else}
				<a class="btn primary" href="/student/request"><ClipboardList size={16} />{lock === 'hold' ? 'Why on hold' : lock === 'open' ? 'My request' : `My request · ${cartPieces}`}</a>
			{/if}
		</div>
	</div>

	{#if lock === 'hold'}
		<div class="callout danger" data-tour="student-catalog-pending">
			<TriangleAlert size={18} />
			<span>
				{#if holdLine}
					<b>Borrowing is on hold</b> until the {holdLine.what} from <span class="mono">{holdLine.code}</span> is replaced.
				{:else}
					<b>Borrowing is on hold</b> until the missing or damaged equipment you owe is replaced.
				{/if}
			</span>
			<a class="btn sm" href="/student/request">Open</a>
		</div>
	{:else if lock === 'open' && openRequest}
		<div class="callout" class:danger={shownStatus(openRequest) === 'overdue'} data-tour="student-catalog-pending">
			<ClipboardList size={18} />
			{#if shownStatus(openRequest) === 'overdue'}
				<span><b><span class="mono">{reqCode(openRequest.id)}</span> is overdue.</b> Bring it back to the lab desk. You can send your next request once it is returned.</span>
			{:else}
				<span><b><span class="mono">{reqCode(openRequest.id)}</span> is {openPhrase(openRequest.status)}.</b> You can browse, and send your next request once it is returned.</span>
			{/if}
			<a class="btn sm" href="/student/request">Open</a>
		</div>
	{:else if enrollmentError}
		<div class="callout" role="alert">
			<TriangleAlert size={18} />
			<span><b>We couldn't check your classes.</b> This is usually a connection problem, not a problem with your enrollment.</span>
			<button type="button" class="btn sm" onclick={() => void loadStudentClassCodes()}><RotateCcw size={14} />Retry</button>
		</div>
	{:else if notEnrolled}
		<div class="callout danger">
			<TriangleAlert size={18} />
			<span><b>You are not enrolled in a class yet.</b> You can browse, but you need a class to request equipment. Ask your instructor to add you to their class.</span>
		</div>
	{:else}
		{#if declinedRequest}
			<div class="callout">
				<ClipboardList size={18} />
				<span><b><span class="mono">{reqCode(declinedRequest.id)}</span> was declined.</b> Start a new request from Request equipment, or appeal it there.</span>
				<a class="btn sm" href="/student/request">Open</a>
			</div>
		{/if}
		{#if requiredNames.length}
			<div class="callout">
				<TriangleAlert size={18} />
				<span><b>Required for your class:</b> {listNames(requiredNames)} {requiredNames.length === 1 ? 'was' : 'were'} added to your request for you. You can change how many, but not remove {requiredNames.length === 1 ? 'it' : 'them'}.</span>
			</div>
		{/if}
	{/if}

	{#if error}
		<div class="callout danger">
			<CircleX size={18} />
			<span><b>The catalog did not load.</b> {error}</span>
			<button type="button" class="btn sm" onclick={() => fetchCatalog({ forceRefresh: true })}>Try again</button>
		</div>
	{/if}

	<div class="tools">
		<label class="search">
			<Search size={16} />
			<SearchWithHistory
				bind:value={searchQuery}
				onSearch={handleSearch}
				storageKey={`catalog:${$user?.id ?? 'guest'}`}
				tourId="student-catalog-search"
				placeholder="Search by name or size, e.g. baking pan 10"
				ariaLabel="Search equipment"
				busy={isSearching}
			/>
		</label>
		<select
			value={selectedCategory}
			onchange={(e) => {
				selectedCategory = e.currentTarget.value;
				handleFilterChange();
			}}
			aria-label="Category"
		>
			<option value="all">All categories</option>
			{#each categories as category (category.id)}
				<option value={category.id}>{category.name}</option>
			{/each}
		</select>
		<select
			value={sortBy}
			onchange={(e) => {
				sortBy = e.currentTarget.value;
				handleFilterChange();
			}}
			aria-label="Sort"
		>
			{#each sortOptions as option (option.value)}
				<option value={option.value}>{option.label}</option>
			{/each}
		</select>
		<div class="seg tight" role="group" aria-label="Which equipment">
			<button type="button" class:on={selectedRequired !== 'required'} aria-pressed={selectedRequired !== 'required'} onclick={() => setRequired('all')}>All</button>
			<button type="button" class:on={selectedRequired === 'required'} aria-pressed={selectedRequired === 'required'} onclick={() => setRequired('required')}>Required</button>
		</div>
		<div class="seg tight" role="group" aria-label="Layout">
			<button type="button" class:on={viewMode === 'grid'} aria-pressed={viewMode === 'grid'} onclick={() => (viewMode = 'grid')}>Cards</button>
			<button type="button" class:on={viewMode === 'list'} aria-pressed={viewMode === 'list'} onclick={() => (viewMode = 'list')}>List</button>
		</div>
		{#if filtersOn}<button type="button" class="link clear" onclick={clearFilters}>Clear filters</button>{/if}
	</div>

	{#if showSkeleton}
		{#if viewMode === 'grid'}
			<div class="pgw"><div class="pgrid" aria-busy="true" aria-label="Loading equipment">
				{#each Array(10) as _, i (i)}
					<div class="pc skel"><div class="pc-media"></div><div class="pc-body"><i></i><i class="w60"></i><i class="w80"></i></div></div>
				{/each}
			</div></div>
		{:else}
			<div class="tw"><p class="empty">{isSearching && searchQuery.trim() ? `Searching for “${searchQuery.trim()}”…` : 'Loading the equipment…'}</p></div>
		{/if}
	{:else if groups.length === 0}
		<div class="tw">
			<p class="empty">
				{filtersOn ? 'No equipment matches. Try another name.' : 'No equipment in the catalog yet.'}
				{#if filtersOn}<br /><button type="button" class="link" onclick={clearFilters}>Clear filters</button>{/if}
			</p>
		</div>
	{:else}
		<div class="pcount">
			<span><b>{groups.filter((g) => !g.placeholder).length}</b> kinds of equipment{#if sizeCount > groups.length}{' · '}{sizeCount} sizes in all{/if}</span>
			<span class="legend" aria-hidden="true"><span><i class="ok"></i>3 or more free</span><span><i class="lo"></i>1–2 free</span><span><i class="no"></i>None free</span></span>
		</div>
		{#if viewMode === 'grid'}
			<div class="pgw"><div class="pgrid">
				{#each pageGroups as g, gi (g.key)}
					{#if g.placeholder}
						<div class="pc skel"><div class="pc-media"></div><div class="pc-body"><i></i><i class="w60"></i><i class="w80"></i></div></div>
					{:else}
						{@const item = shownItem(g)}
						{@const size = sizeLabel(item.specification)}
						<article class="pc" data-tour="student-catalog-item">
							<button type="button" class="pc-media" onclick={() => openGroup(g)} aria-label="See {g.name}{size ? ` ${size}` : ''}">
								{#if item.picture}
									<img
										src={sizedItemImage(item.picture, 280)}
										alt="{g.name} {size}"
										loading={gi < EAGER_IMAGE_COUNT ? 'eager' : 'lazy'}
										fetchpriority={gi < EAGER_IMAGE_COUNT ? 'high' : 'auto'}
									/>
								{:else}
									<span class="noimg"><ItemImagePlaceholder size="lg" /></span>
								{/if}
								{#if g.items.some((i) => i.isrequired)}<span class="pcb req">Required</span>{/if}
								{#if g.items.length > 1}<span class="pcb nsz">{g.items.length} sizes</span>{/if}
							</button>
							{#if item.picture}
								<button type="button" class="pc-zoom" onclick={() => (viewerKey = g.key)} aria-label="View the full photo of {g.name}" title="View full photo"><Expand size={16} /></button>
							{/if}
							<div class="pc-body">
								<span class="pc-type">{getCategoryName(item)}</span>
								<button type="button" class="pc-name" onclick={() => openGroup(g)}>{g.name}</button>
								{@render sizeRow(g, 3)}
								{@render dayChips(item)}
							</div>
							<div class="pc-foot">{@render cartFoot(item)}</div>
						</article>
					{/if}
				{/each}
			</div></div>
			{#if totalPages > 1}
				<div class="foot gridfoot">
					<span>Showing {(currentPage - 1) * itemsPerPage + 1}–{(currentPage - 1) * itemsPerPage + pageGroups.length} of {groups.length} · open a card for every size and day</span>
					{@render pager()}
				</div>
			{/if}
		{:else}
			<div class="plist">
				<div class="lrow hd" aria-hidden="true"><span></span><span>Equipment</span><span>Free to borrow</span><span></span></div>
				{#each pageGroups as g (g.key)}
					{#if g.placeholder}
						<div class="lrow"><span class="skline"></span></div>
					{:else}
						{@const item = shownItem(g)}
						<div class="lrow" data-tour="student-catalog-item">
							<button type="button" class="lth" onclick={() => openGroup(g)} aria-label="See {g.name}">
								{#if item.picture}<img src={sizedItemImage(item.picture, 72)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}
							</button>
							<div class="lmain">
								<button type="button" class="pc-name" onclick={() => openGroup(g)}>{g.name}</button>
								<span class="lmeta">{getCategoryName(item)}{#if g.items.length > 1}{' · '}{g.items.length} sizes{/if}{#if g.items.some((i) => i.isrequired)}{' · '}<span class="badge t-violet">Required</span>{/if}</span>
								{@render sizeRow(g, 5)}
							</div>
							<div class="lfree">{@render dayChips(item)}</div>
							<div class="lact">{@render cartFoot(item)}</div>
						</div>
					{/if}
				{/each}
				<div class="foot">
					<span>Showing {(currentPage - 1) * itemsPerPage + 1}–{(currentPage - 1) * itemsPerPage + pageGroups.length} of {groups.length} · open a row for every size and day</span>
					{#if totalPages > 1}{@render pager()}{/if}
				</div>
			</div>
		{/if}
	{/if}

	{#if cartKinds && !lock}
		<div class="cartbar">
			<span class="thumbs">
				{#each $requestCartItems.slice(0, 4) as c (c.itemId)}
					<span class="eph" style="--s:30px">
						{#if c.picture}<img src={sizedItemImage(c.picture, 60)} alt="" />{:else}<ItemImagePlaceholder size="xs" />{/if}
					</span>
				{/each}
			</span>
			<span><b>{cartPieces} {cartPieces === 1 ? 'piece' : 'pieces'}</b><span class="cbmore">{' '}of {cartKinds} equipment in your request</span></span>
			<a class="btn primary" href="/student/request">Continue<ChevronRight size={15} /></a>
		</div>
	{/if}
</div>

<StudentEquipmentPanel
	item={selectedItem}
	sizes={selectedGroup?.items ?? []}
	sizeIndex={selectedGroup ? sizeIndexOf(selectedGroup) : 0}
	onsize={(i) => selectedGroup && pickSize(selectedGroup, i)}
	sizeFree={selectedGroup ? selectedGroup.items.map((i) => freeOn(i)[0] ?? 0) : []}
	displayName={selectedGroup?.name ?? ''}
	categoryName={selectedItem ? getCategoryName(selectedItem) : ''}
	{days}
	free={selectedItem ? freeOn(selectedItem) : []}
	requests={myRequests}
	inCart={selectedEntry?.quantity ?? 0}
	maxPieces={selectedItem ? Math.max(1, maxQuantityForItem(selectedItem)) : 1}
	{lockNote}
	onclose={closeDetails}
>
	{#snippet footer()}
		{#if selectedItem}
			<div class="pfrow" data-tour="student-catalog-actions">
				{#if lockLabel}
					<button type="button" class="btn" disabled>{lockLabel}</button>
				{:else if selectedEntry}
					{@render qtyCtl(selectedItem, selectedEntry.quantity)}
					<a class="btn primary" href="/student/request">Go to my request</a>
				{:else if !canBorrow(selectedItem) && !selectedItem.isrequired}
					<button type="button" class="btn" disabled>None free on the days you can book</button>
				{:else}
					<button type="button" class="btn primary" onclick={() => selectedItem && requestItem(selectedItem)}><Plus size={15} />Add to my request</button>
				{/if}
			</div>
		{/if}
	{/snippet}
</StudentEquipmentPanel>

<PhotoViewer
	open={!!viewerGroup && viewerPhotos.length > 0}
	title={viewerGroup?.name ?? ''}
	photos={viewerPhotos}
	index={viewerIndex}
	onindex={(i) => viewerGroup && viewerSizes[i] && pickSize(viewerGroup, viewerSizes[i].i)}
	onclose={() => (viewerKey = null)}
/>

<style>
	/* the segmented switches (preview .seg / .seg.tight) */
	.seg {
		display: inline-flex;
		flex-wrap: wrap;
		border: 1px solid var(--line);
		border-radius: 10px;
		overflow: hidden;
		background: var(--card);
	}
	.seg button {
		border: 0;
		background: none;
		font-size: 13px;
		padding: 8px 14px;
		cursor: pointer;
		color: var(--text2);
		border-left: 1px solid var(--line);
		display: flex;
		gap: 7px;
		align-items: center;
		justify-content: center;
	}
	.seg button:first-child {
		border-left: 0;
	}
	.seg button:hover {
		background: var(--soft);
	}
	.seg button.on {
		background: var(--sel);
		color: var(--pink);
		font-weight: 600;
	}
	.tools .clear {
		align-self: center;
	}
	.callout.danger {
		border-color: #fecaca;
		background: #fef2f2;
		color: #991b1b;
	}
	.callout.danger > :global(svg) {
		color: #dc2626;
	}
	:global(html.dark) .callout.danger {
		background: #2a1215;
		border-color: #7f1d1d;
		color: #fecaca;
	}
	.callout .btn {
		margin-left: auto;
	}

	/* equipment cards (preview .eqgrid / .eqcard) */

	.skel i {
		display: block;
		height: 11px;
		border-radius: 6px;
		background: var(--soft);
		margin: 4px 0;
	}
	.skel i.w60 {
		width: 60%;
	}
	.skel i.w80 {
		width: 80%;
		height: 22px;
	}
	.skel,
	.skline {
		animation: rdpulse 1.4s ease-in-out infinite;
	}
	.skline {
		display: block;
		height: 40px;
		border-radius: 8px;
		background: var(--soft);
	}
	@keyframes rdpulse {
		50% {
			opacity: 0.55;
		}
	}
	.gridfoot {
		border-top: 0;
		padding: 14px 2px 0;
	}

	/* one compact quantity control: [− 1 +] and a remove or lock button */
	.qline {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}
	.qtyc {
		display: inline-flex;
		align-items: stretch;
		height: 32px;
		border: 1px solid var(--line2);
		border-radius: 9px;
		overflow: hidden;
		background: var(--card);
	}
	.qtyc button {
		width: 30px;
		border: 0;
		background: var(--soft);
		color: var(--text);
		cursor: pointer;
		display: grid;
		place-items: center;
		padding: 0;
	}
	.qtyc button:hover:not(:disabled) {
		background: var(--sel);
		color: var(--pink);
	}
	.qtyc button:disabled {
		color: var(--muted);
		opacity: 0.5;
		cursor: not-allowed;
	}
	.qtyc input {
		width: 38px;
		height: 100%;
		border: 0;
		border-left: 1px solid var(--line);
		border-right: 1px solid var(--line);
		border-radius: 0;
		padding: 0;
		margin: 0;
		text-align: center;
		font: inherit;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		background: var(--card);
		color: var(--text);
		box-shadow: none;
		min-height: 0;
	}
	.qtyc input:focus {
		outline: 2px solid var(--pink);
		outline-offset: -2px;
	}
	.qrm,
	.qreq {
		width: 32px;
		height: 32px;
		border-radius: 9px;
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.qrm {
		border: 1px solid var(--line2);
		background: var(--card);
		color: var(--muted);
		cursor: pointer;
		padding: 0;
	}
	.qrm:hover {
		color: #dc2626;
		border-color: #fecaca;
		background: #fef2f2;
	}
	:global(html.dark) .qrm:hover {
		background: #2a1215;
		border-color: #7f1d1d;
	}
	.qreq {
		color: #7c3aed;
		background: color-mix(in srgb, #7c3aed 10%, transparent);
	}
	:global(html.dark) .qreq {
		color: #c4b5fd;
	}
	
	.pfrow {
		display: flex;
		gap: 8px;
		width: 100%;
		align-items: center;
	}
	.pfrow > .btn {
		flex: 1;
	}

	/* the request bar at the bottom (preview .cartbar) */
	.cartbar {
		position: sticky;
		bottom: 14px;
		margin-top: 18px;
		display: flex;
		align-items: center;
		gap: 12px;
		background: var(--card);
		border: 1px solid color-mix(in srgb, var(--pink) 35%, var(--line));
		border-radius: 14px;
		padding: 10px 14px;
		box-shadow: 0 10px 30px rgba(15, 23, 42, 0.14);
		font-size: 13.5px;
		z-index: 5;
	}
	.cartbar .btn {
		margin-left: auto;
	}
	.thumbs {
		display: inline-flex;
		flex-shrink: 0;
	}
	.thumbs > :global(*) {
		margin-left: -8px;
		border: 2px solid var(--card) !important;
		border-radius: 8px !important;
		cursor: default !important;
	}
	.thumbs > :global(*:first-child) {
		margin-left: 0;
	}

	@media (max-width: 599px) {
		.tools :global(.search) {
			flex: 1 1 100%;
		}
		.tools select {
			flex: 1 1 calc(50% - 5px);
			min-width: 0;
		}
		.tools .seg.tight {
			flex: 1 1 calc(50% - 5px);
			display: flex;
		}
		.tools .seg.tight button {
			flex: 1;
			min-height: 36px;
		}

		.qtyc {
			height: 36px;
		}
		.qtyc button {
			width: 28px;
		}
		.qtyc input {
			width: 30px;
		}
		.qrm,
	.qreq {
			width: 36px;
			height: 36px;
		}
		.cbmore {
			display: none;
		}
	}
	@media (max-width: 380px) {
		
		.qtyc button {
			width: 26px;
		}
		.qtyc input {
			width: 26px;
		}
		.qrm,
	.qreq {
			width: 32px;
		}
	}

	/* ── cards: one per kind of equipment (catalog-settings-preview.html) ── */
	.pcount { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; color: var(--muted); font-size: 13px; margin: 2px 0 14px; }
	.pcount b { color: var(--text); }
	.legend { margin-left: auto; display: inline-flex; gap: 12px; }
	.legend span { display: inline-flex; align-items: center; gap: 5px; }
	.legend i, .frc i { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; }
	i.ok { background: #10b981; }
	i.lo { background: #f59e0b; }
	i.no { background: #9ca3af; }
	/* 5 cards a row, 4 on tablets, 2 on phones, by the room the cards really have
	   (the menu can be folded). 20 a page divides by each, so no row is left short. */
	.pgw { container-type: inline-size; }
	.pgrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
	@container (min-width: 580px) { .pgrid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; } }
	@container (min-width: 900px) { .pgrid { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 18px; } }
	.pc { position: relative; display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--line); border-radius: 16px; overflow: hidden; transition: box-shadow 0.15s, border-color 0.15s, transform 0.15s; min-width: 0; }
	.pc:not(.skel):hover { border-color: var(--line2); box-shadow: 0 10px 28px rgba(16, 24, 40, 0.09); transform: translateY(-2px); }
	.pc-media { position: relative; display: block; width: 100%; aspect-ratio: 4 / 5; border: 0; padding: 0; background: #f3efe8; cursor: pointer; overflow: hidden; }
	:global(html.dark) .pc-media { background: #241f1a; }
	.pc-media img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.35s; }
	.pc:hover .pc-media img { transform: scale(1.035); }
	.pc-media:focus-visible, .pc-name:focus-visible, .lth:focus-visible { outline: 2px solid #f472b6; outline-offset: 2px; }
	.noimg { position: absolute; inset: 0; display: grid; place-items: center; }
	.pcb { position: absolute; font-size: 11px; font-weight: 700; padding: 4px 9px; border-radius: 999px; }
	.pcb.req { top: 10px; left: 10px; background: rgba(255, 255, 255, 0.94); color: #6d28d9; border: 1px solid #ddd6fe; }
	.pcb.nsz { bottom: 10px; left: 10px; background: rgba(17, 24, 39, 0.8); color: #fff; }
	.pc-zoom { position: absolute; top: 10px; right: 10px; width: 34px; height: 34px; border-radius: 10px; border: 0; background: rgba(255, 255, 255, 0.94); color: #111827; display: grid; place-items: center; cursor: pointer; opacity: 0; transition: opacity 0.15s; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12); }
	.pc:hover .pc-zoom, .pc-zoom:focus-visible { opacity: 1; }
	@media (hover: none) { .pc-zoom { opacity: 1; } }
	.pc-body { padding: 13px 14px 4px; display: flex; flex-direction: column; gap: 8px; flex: 1; min-width: 0; }
	.pc-type { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
	.pc-name { margin-top: -4px; padding: 0; border: 0; background: none; text-align: left; font-size: 15.5px; line-height: 1.3; font-weight: 700; color: var(--text); cursor: pointer; overflow-wrap: anywhere; }
	.pc-name:hover { color: var(--pink); }
	.szs { display: flex; gap: 6px; flex-wrap: wrap; }
	.sz { border: 1px solid var(--line2); background: var(--card); color: var(--text2); border-radius: 8px; padding: 5px 9px; font-size: 12.5px; font-weight: 600; cursor: pointer; line-height: 1.2; white-space: nowrap; }
	.sz:hover { border-color: var(--text2); }
	.sz.on { border-color: var(--pink); background: var(--sel); color: var(--pink); box-shadow: 0 0 0 1px var(--pink) inset; }
	.sz.more { color: var(--muted); border-style: dashed; }
	.sz1 { font-size: 13px; color: var(--muted); }
	.sz1 b { color: var(--text); font-weight: 700; }
	.frees { display: flex; flex-direction: column; gap: 5px; }
	.frc { display: flex; align-items: center; gap: 7px; padding: 6px 9px; border-radius: 9px; font-size: 12px; color: var(--text2); background: var(--soft); white-space: nowrap; }
	.frc b { margin-left: auto; font-size: 13px; }
	.frc.ok i { background: #10b981; }
	.frc.ok b { color: #047857; }
	.frc.lo i { background: #f59e0b; }
	.frc.lo b { color: #b45309; }
	.frc.no i { background: #9ca3af; }
	.frc.no b { color: #6b7280; }
	:global(html.dark) .frc.ok b { color: #34d399; }
	:global(html.dark) .frc.lo b { color: #fbbf24; }
	:global(html.dark) .frc.no b { color: #9ca3af; }
	.pc-foot { padding: 10px 14px 14px; }
	.pc-foot :global(.btn) { width: 100%; }
	.pc-foot :global(.qline) { width: 100%; }
	.skel .pc-media { background: var(--soft); }

	/* ── list ── */
	.plist { background: var(--card); border: 1px solid var(--line); border-radius: 16px; overflow: hidden; }
	.lrow { display: grid; grid-template-columns: 72px minmax(0, 1.6fr) 200px 170px; align-items: center; gap: 16px; padding: 12px 16px; border-top: 1px solid var(--line); }
	.lrow:first-child { border-top: 0; }
	.lrow.hd { background: var(--soft); font-size: 12px; font-weight: 600; color: var(--muted); padding: 10px 16px; }
	.lrow > .skline { grid-column: 1 / -1; }
	.lth { width: 72px; height: 90px; border-radius: 10px; overflow: hidden; background: #f3efe8; border: 0; padding: 0; cursor: pointer; display: grid; place-items: center; }
	:global(html.dark) .lth { background: #241f1a; }
	.lth img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.lmain { display: flex; flex-direction: column; gap: 6px; min-width: 0; align-items: flex-start; }
	.lmain .pc-name { margin: 0; font-size: 14.5px; }
	.lmeta { font-size: 12.5px; color: var(--muted); }
	.lact :global(.btn) { width: 100%; }
	.plist .foot { border-top: 1px solid var(--line); }
	@media (max-width: 899px) {
		.lrow { grid-template-columns: 64px minmax(0, 1fr); }
		.lrow.hd { display: none; }
		.lth { width: 64px; height: 80px; grid-row: span 3; align-self: start; }
	}
	@media (max-width: 599px) {
		.pgrid { gap: 10px; }
		.legend { display: none; }
	}
	/* narrow cards */
	@container (max-width: 899px) {
		.pc-body { padding: 10px 10px 2px; gap: 7px; }
		.pc-name { font-size: 14px; }
		.pc-foot { padding: 8px 10px 10px; }
		.frees { gap: 4px; }
		.frc { padding: 5px 7px; font-size: 11.5px; }
		.sz { padding: 4px 7px; font-size: 12px; }
		.pc-foot :global(.btn.full), .pc-foot :global(.btn) { font-size: 12.5px; padding: 7px 6px; min-height: 36px; }
	}
	/* the list on a phone */
	@media (max-width: 599px) {
		.plist .frees { gap: 4px; }
		.plist .frc { padding: 5px 7px; font-size: 11.5px; }
		.plist .sz { padding: 4px 7px; font-size: 12px; }
		.lact :global(.btn) { font-size: 12.5px; padding: 7px 6px; min-height: 36px; }
	}
</style>
