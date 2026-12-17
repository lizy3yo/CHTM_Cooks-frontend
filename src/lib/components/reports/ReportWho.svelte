<!--
  ReportWho
  A person in a report table: their photo, their name (both open their
  details) and a small line under it. Optional equipment photos follow, each
  opening that equipment's details.
-->
<script lang="ts">
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';

	interface Props {
		id?: string | null;
		name: string;
		photo?: string | null;
		sub?: string;
		equipment?: { itemId?: string | null; name: string; picture?: string | null }[];
	}
	let { id = null, name, photo = null, sub = '', equipment = [] }: Props = $props();
	const shown = $derived(equipment.slice(0, 4));
</script>

<span class="rwho">
	<PersonAvatar {name} photoUrl={photo} size={36} personId={id} />
	<span class="rwho-t">
		<span class="font-semibold">{#if id}<RecordLink kind="person" {id} label="See {name}'s details">{name}</RecordLink>{:else}{name}{/if}</span>
		{#if sub}<span class="rsub">{sub}</span>{/if}
		{#if shown.length}
			<span class="rwho-eq">
				{#each shown as e, k (k)}<EquipmentPhoto name={e.name} picture={e.picture} size={24} itemId={e.itemId} />{/each}
				{#if equipment.length > shown.length}<small>+{equipment.length - shown.length}</small>{/if}
			</span>
		{/if}
	</span>
</span>

<style>
	.rwho {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.rwho-t {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.rwho-eq {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-top: 5px;
		flex-wrap: wrap;
	}
	.rwho-eq small {
		font-size: 11px;
		color: #6b7280;
	}
	:global(html.dark) .rwho-eq small {
		color: #9ca3af;
	}
</style>
