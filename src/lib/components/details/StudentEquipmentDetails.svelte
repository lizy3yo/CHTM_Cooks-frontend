<!--
  StudentEquipmentDetails
  The catalog's equipment panel, opened from anywhere a student sees a piece
  of equipment (their request, dashboard, history). Reads the same cached
  catalog and request list as the catalog page, so it opens instantly once
  either page has loaded.
-->
<script lang="ts">
	import { catalogAPI, type CatalogItem } from '$lib/api/catalog';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { replacementObligationsAPI } from '$lib/api/replacementObligations';
	import { requestCartItems } from '$lib/stores/requestCart';
	import { equipmentName, equipmentGroupKey } from '$lib/utils/equipmentDisplay';
	import { reqCode } from '$lib/components/requests/requestModel';
	import { OPEN_STATUSES } from '$lib/components/student/request/requestTracker';
	import StudentEquipmentPanel from '$lib/components/student/StudentEquipmentPanel.svelte';
	import { toastStore } from '$lib/stores/toast';

	interface Props {
		itemId: string;
		onclose: () => void;
	}
	let { itemId, onclose }: Props = $props();

	// The days a student can book: the day after tomorrow and the day
	// after that, in the school's time zone (same as the catalog page, so the cache is shared).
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
	const FILTERS = { availability: 'all' as const, sortBy: 'name' as const, dates: days.map((d) => d.key) };
	const MY_REQUESTS = { sortBy: 'createdAt' as const, limit: 1000 };

	let catalog = $state(catalogAPI.peekFullCatalog(FILTERS));
	let requests = $state<BorrowRequestRecord[]>(borrowRequestsAPI.peekCachedList(MY_REQUESTS)?.requests ?? []);
	let owes = $state(false);
	let sizeIndex = $state(0);

	$effect(() => {
		void catalogAPI
			.getFullCatalog(FILTERS)
			.then((r) => (catalog = r))
			.catch(() => toastStore.error('Could not load the equipment details.'));
		void borrowRequestsAPI.list(MY_REQUESTS).then((r) => (requests = r.requests)).catch(() => {});
		void replacementObligationsAPI
			.getObligations({ status: 'pending', limit: 1 })
			.then((r) => (owes = r.obligations.length > 0))
			.catch(() => {});
	});

	const clicked = $derived(catalog?.items.find((i) => String(i.id) === itemId) ?? null);
	const sizes = $derived<CatalogItem[]>(clicked && catalog ? catalog.items.filter((i) => equipmentGroupKey(i.name) === equipmentGroupKey(clicked.name)) : []);
	// Start on the size that was clicked.
	let startedFor = '';
	$effect(() => {
		if (!clicked || startedFor === itemId) return;
		startedFor = itemId;
		sizeIndex = Math.max(0, sizes.findIndex((s) => String(s.id) === itemId));
	});
	const item = $derived(sizes[sizeIndex] ?? clicked);

	function freeOn(i: CatalogItem): number[] {
		if (i.availability) return days.map((d) => Math.max(0, i.availability?.[d.key]?.free ?? 0));
		const shelf = Math.max(0, i.available ?? i.quantity + (i.donations ?? 0));
		return days.map(() => shelf);
	}
	const categoryName = $derived.by(() => {
		if (!item) return '';
		const cat = item.categoryId ? catalog?.categories.find((c) => c.id === item.categoryId) : null;
		return cat?.name ?? item.categoryName ?? item.category ?? 'Uncategorized';
	});
	// The request form takes at most this many of one kind.
	const MAX_PER_ITEM = 5;
	const maxPieces = $derived(item ? Math.max(1, Math.min(item.maxQuantityPerRequest ?? MAX_PER_ITEM, MAX_PER_ITEM, Math.max(0, ...freeOn(item)))) : 1);
	const inCart = $derived(item ? ($requestCartItems.find((c) => String(c.itemId) === String(item.id))?.quantity ?? 0) : 0);
	const openRequest = $derived(requests.find((r) => OPEN_STATUSES.includes(r.status)) ?? null);
	const onHold = $derived(owes || requests.some((r) => r.status === 'missing'));
	const lockNote = $derived(
		onHold ? 'Borrowing is on hold until the equipment you owe is replaced' : openRequest ? `You can add it once ${reqCode(openRequest.id)} is returned` : ''
	);
</script>

<StudentEquipmentPanel
	{item}
	{sizes}
	{sizeIndex}
	onsize={(i) => (sizeIndex = i)}
	sizeFree={sizes.map((s) => freeOn(s)[0] ?? 0)}
	displayName={item ? equipmentName(item.name) : ''}
	{categoryName}
	{days}
	free={item ? freeOn(item) : []}
	{requests}
	{inCart}
	{maxPieces}
	{lockNote}
	{onclose}
>
	{#snippet footer()}
		<button type="button" class="btn" onclick={onclose}>Close</button>
		{#if !lockNote}<a class="btn primary" href="/student/catalog" onclick={onclose}>Open the catalog</a>{/if}
	{/snippet}
</StudentEquipmentPanel>
