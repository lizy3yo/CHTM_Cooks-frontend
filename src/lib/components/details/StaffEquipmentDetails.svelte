<!--
  StaffEquipmentDetails
  The inventory panel of one piece of equipment, opened from anywhere staff
  see it. Look only: counts and edits stay on the Inventory page.
-->
<script lang="ts">
	import { inventoryItemsAPI, type InventoryItem } from '$lib/api/inventory';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { formatSpecification } from '$lib/utils/specification';
	import { toastStore } from '$lib/stores/toast';
	import { details, rememberView } from '$lib/stores/details.svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import EquipmentPanel, { type Drill, type DrillStart } from '$lib/components/inventory/EquipmentPanel.svelte';
	import { List, ChevronRight } from 'lucide-svelte';

	interface Props {
		itemId: string;
		role: string;
		onclose: () => void;
		onback?: (() => void) | null;
	}
	let { itemId, role, onclose, onback = null }: Props = $props();

	let item = $state<InventoryItem | null>(null);
	let drill = $state<Drill | null>(null);
	// Opened straight on a list, or back from a record on that list: show it again.
	const start = (details.top?.view ?? null) as DrillStart | null;
	$effect(() => {
		if (item) rememberView('equipment', itemId, !drill ? null : drill.kind === 'piece' ? (drill.piece === 'shelf' ? 'shelf' : null) : drill.kind);
	});
	$effect(() => {
		const want = itemId;
		inventoryItemsAPI
			.getById(want)
			.then((r) => {
				if (want === itemId) item = r;
			})
			.catch(() => {
				toastStore.error('Could not open that equipment.');
				onclose();
			});
	});

	function status(i: InventoryItem): { text: string; badge: string; tone: 'red' | 'green' | 'gray' } {
		if (i.archived) return { text: 'Archived', badge: 't-gray', tone: 'gray' };
		const total = (i.quantity ?? 0) + (i.donations ?? 0);
		if (i.stockStatus === 'out' || (!i.stockStatus && total === 0)) return { text: 'None available', badge: 't-red', tone: 'red' };
		return { text: 'Available', badge: 't-green', tone: 'green' };
	}
</script>

<SidePanel
	open={!!item}
	title={drill ? `${drill.n} ${drill.label.toLowerCase()}` : (item?.name ?? '')}
	tone={drill ? 'pink' : item ? status(item).tone : 'pink'}
	{onclose}
>
	{#snippet media()}
		{#if drill}
			<span class="picon"><List size={24} /></span>
		{:else if item}
			<span class="eph lg" style="--s:52px">{#if item.picture}<img src={sizedItemImage(item.picture, 160)} alt="" />{:else}<ItemImagePlaceholder size="md" />{/if}</span>
		{/if}
	{/snippet}
	{#snippet subtitle()}
		{#if drill && item}
			{item.name} · {drill.scope}
		{:else if item}
			{[formatSpecification(item.specification), item.category].filter(Boolean).join(' · ')}{#if item.isrequired}{' · '}<span class="badge t-violet">Required</span>{/if}
		{/if}
	{/snippet}
	{#snippet badges()}
		{#if item && !drill}<span class="badge {status(item).badge}">{status(item).text}</span>{/if}
	{/snippet}
	{#if item}
		<EquipmentPanel {item} canManage={false} basePath="/{role}" {start} bind:drill />
	{/if}
	{#snippet footer()}
		{#if drill}
			<button type="button" class="btn primary" onclick={() => (drill = null)}>Back to {item?.name ?? 'equipment'}</button>
		{:else}
			<button type="button" class="btn" onclick={onback ?? onclose}>{onback ? 'Back' : 'Close'}</button>
			{#if item}<a class="btn primary" href="/{role}/inventory?item={item.id}" onclick={onclose}>Open in Inventory<ChevronRight size={15} /></a>{/if}
		{/if}
	{/snippet}
</SidePanel>
