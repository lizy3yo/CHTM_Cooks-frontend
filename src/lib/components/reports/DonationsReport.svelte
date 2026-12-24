<script lang="ts">
	/**
	 * Equipment → Donations: every donated piece received in the period, who
	 * gave it and where it went in the inventory, then the deeds of donation.
	 */
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import ListSwitch from './ListSwitch.svelte';
	import FocusNote from './FocusNote.svelte';
	import ReportPanel, { type PanelDetail } from './ReportPanel.svelte';
	import { formatDate } from '$lib/utils/dates';
	import { statusBadge } from '$lib/utils/statusDisplay';
	import { downloadCsv } from '$lib/utils/csv';
	import { reportTableUrl, type DeedRow, type DonationRow, type DonationsReport, type ReportScope } from '$lib/api/reportTables';
	import { reportTable, titleCase, plural } from './reportTable.svelte';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import { Download, ChevronRight } from 'lucide-svelte';

	interface Props {
		scope: ReportScope;
		refreshKey?: unknown;
		rangeSlug: string;
		/** e.g. /custodian — links equipment to the inventory page */
		basePath?: string;
	}
	let { scope, refreshKey = null, rangeSlug, basePath = '' }: Props = $props();

	const report = reportTable<DonationsReport>(() => reportTableUrl('donations', scope), () => refreshKey);
	const data = $derived(report.data);
	const s = $derived(data?.summary);
	const unsignedDeeds = $derived((data?.deeds ?? []).filter((d) => !d.signed).length);
	const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });
	const money = (v: number | null) => (v == null ? '—' : peso.format(v));

	function downloadItems() {
		if (!data) return;
		downloadCsv(`donated-equipment-${rangeSlug}.csv`, ['Receipt no.', 'Date', 'Donor', 'Equipment', 'Quantity', 'Unit value (PHP)', 'Total (PHP)', 'Added to', 'Deed', 'Deed status', 'Encoded by'],
			data.items.map((d) => [d.receipt ?? '', formatDate(d.date), d.donor ?? '', titleCase(d.itemName), `${d.quantity} ${d.unit ?? ''}`.trim(), d.unitValue ?? '', d.total ?? '', d.addedTo === 'new' ? 'New equipment' : 'Existing equipment', d.deed ?? '', d.deedStatus === 'signed' ? 'Signed' : 'Not yet signed', d.encodedBy ?? '']));
	}
	function downloadDeeds() {
		if (!data) return;
		downloadCsv(`deeds-of-donation-${rangeSlug}.csv`, ['Deed', 'Donated on', 'Representative', 'Program', 'OR number', 'Items', 'Pieces', 'Declared total (PHP)', 'Files', 'Signed', 'Encoded by'],
			data.deeds.map((d) => [d.reference, formatDate(d.date), d.representative ?? '', d.program ?? '', d.orNumber ?? '', d.items, d.units, d.declaredTotal ?? '', d.files, d.signed ? 'Yes' : 'No', d.encodedBy ?? '']));
	}
	const PER = 10;
	let list = $state<'items' | 'deeds'>('items');
	let page = $state(1);
	let openId = $state<string | null>(null);
	let detail = $state.raw<PanelDetail | null>(null);
	/** Set by a clicked summary card: a reorder of the items, or only unsigned deeds. */
	let focus = $state<'' | 'pieces' | 'value' | 'unsigned'>('');
	const itemRows = $derived.by(() => {
		const all = data?.items ?? [];
		if (focus === 'pieces') return [...all].sort((a, b) => b.quantity - a.quantity);
		if (focus === 'value') return [...all].sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
		return all;
	});
	const deedRows = $derived(focus === 'unsigned' ? (data?.deeds ?? []).filter((d) => !d.signed) : (data?.deeds ?? []));
	const rows = $derived<(DonationRow | DeedRow)[]>(list === 'items' ? itemRows : deedRows);
	function pick(f: typeof focus, inList: 'items' | 'deeds') {
		const again = focus === f && list === inList;
		list = inList;
		focus = again ? '' : f;
		page = 1;
	}
	const pages = $derived(Math.max(1, Math.ceil(rows.length / PER)));
	const cur = $derived(Math.min(page, pages));
	const items = $derived(itemRows.slice((cur - 1) * PER, cur * PER));
	const deeds = $derived(deedRows.slice((cur - 1) * PER, cur * PER));
	const shownCount = $derived(list === 'items' ? items.length : deeds.length);
	const signedBadge = (ok: boolean, yes: string, no: string) => ({ label: ok ? yes : no, cls: ok ? statusBadge('returned') : statusBadge('pending_instructor') });

	function showItem(d: DonationRow) {
		openId = d.id;
		detail = {
			title: titleCase(d.itemName),
			subtitle: [d.donor, formatDate(d.date)].filter(Boolean).join(' · '),
			media: { kind: 'equipment', id: d.itemId, name: titleCase(d.itemName), picture: d.picture ?? null },
			badge: signedBadge(d.deedStatus === 'signed', 'Deed signed', 'Deed waiting for signature'),
			sections: [
				{
					title: 'Donation',
					rows: [
						{ label: 'Receipt no.', value: d.receipt ?? '—' },
						{ label: 'Donor', value: d.donor ?? '—' },
						{ label: 'Quantity', value: `${d.quantity} ${d.unit ?? ''}`.trim() },
						{ label: 'Unit value', value: money(d.unitValue) },
						{ label: 'Total', value: money(d.total) }
					]
				},
				{
					title: 'Where it went',
					rows: [
						{ label: 'Added to', value: d.addedTo === 'new' ? 'New item in the inventory' : 'Existing item in the inventory' },
						{ label: 'Deed', value: d.deed ?? '—' },
						{ label: 'Encoded by', value: d.encodedBy ?? '—' }
					]
				}
			],
			action: d.itemId && basePath ? { label: 'Open this item in the inventory', href: `${basePath}/inventory?item=${d.itemId}` } : undefined
		};
	}
	function showDeed(d: DeedRow) {
		openId = d.id;
		detail = {
			title: d.reference,
			subtitle: [d.representative, formatDate(d.date)].filter(Boolean).join(' · '),
			badge: signedBadge(d.signed, 'Signed', 'Waiting for signature'),
			sections: [
				{
					title: 'Deed of donation',
					rows: [
						{ label: 'Representative', value: d.representative ?? '—' },
						{ label: 'Program', value: d.program ?? '—' },
						{ label: 'OR number', value: d.orNumber ?? '—' },
						{ label: 'Items', value: `${plural(d.items, 'item')} · ${plural(d.units, 'piece')}` },
						{ label: 'Declared total', value: money(d.declaredTotal) },
						{ label: 'Files attached', value: String(d.files) },
						{ label: 'Encoded by', value: d.encodedBy ?? '—' }
					]
				}
			]
		};
	}
	const onKey = (e: KeyboardEvent, open: () => void) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			open();
		}
	};
	const dl = 'flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40';
</script>

<div class="space-y-4">
	<StatBar class="grid-cols-2 lg:grid-cols-4">
		<StatCard label="Donations received" value={s?.donations ?? 0} hint="in this period" loading={!s} active={list === 'items' && !focus} onclick={() => pick('', 'items')} title="Show every donated item" />
		<StatCard label="Items donated" value={s?.units ?? 0} hint="pieces" loading={!s} active={focus === 'pieces'} onclick={() => pick('pieces', 'items')} title="Show the biggest donations first" />
		<StatCard label="Declared value" value={s ? peso.format(s.value) : '—'} loading={!s} active={focus === 'value'} onclick={() => pick('value', 'items')} title="Show the most valuable donations first" />
		<StatCard label="Deeds waiting for signature" value={unsignedDeeds} tone="attention" loading={!s} active={focus === 'unsigned'} onclick={() => pick('unsigned', 'deeds')} title="Show the deeds still waiting for a signature" />
	</StatBar>

	{#if report.error && !data}
		<p class="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{report.error}</p>
	{/if}

	<ListSwitch
		label="Which list"
		value={list}
		onchange={(v) => { list = v as 'items' | 'deeds'; focus = ''; page = 1; }}
		options={[
			{ id: 'items', label: 'Donated items', count: data ? data.items.length : null },
			{ id: 'deeds', label: 'Deeds of donation', count: data ? data.deeds.length : null }
		]}
	/>

	{#if focus === 'unsigned'}<FocusNote label="deeds waiting for a signature" onclear={() => pick('', 'deeds')} />{:else if focus}<FocusNote prefix="Sorted by" label={focus === 'pieces' ? 'most pieces first' : 'highest value first'} clearLabel="Newest first" onclear={() => pick('', 'items')} />{/if}

	<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
		<p class="text-sm text-gray-600">{list === 'items' ? 'Every item received, who gave it, and where it went in the inventory.' : 'One deed groups the items from one donor.'}</p>
		<button type="button" class="{dl} justify-center" onclick={list === 'items' ? downloadItems : downloadDeeds} disabled={!rows.length}><Download size={15} />Download this list</button>
	</div>

	<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
		{#if !data}
			<div class="space-y-3 p-5">{#each Array(3) as _}<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>{/each}</div>
		{:else if rows.length === 0}
			<p class="p-8 text-center text-sm text-gray-600">{list === 'items' ? 'No donations in this period.' : focus === 'unsigned' ? 'Every deed in this period is signed.' : 'No deeds of donation in this period.'}</p>
		{:else if list === 'items'}
			<table class="rtable">
				<colgroup><col style="width:40%" /><col style="width:36%" /><col style="width:24%" /><col style="width:2.25rem" /></colgroup>
				<thead><tr><th>Equipment</th><th>Donor</th><th>Total</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
				<tbody>
					{#each items as d (d.id)}
						<tr class="rrow" class:ropen={openId === d.id} tabindex="0" onclick={() => showItem(d)} onkeydown={(e) => onKey(e, () => showItem(d))}>
							<td data-label="Equipment"><span class="flex min-w-0 items-center gap-3"><EquipmentPhoto name={titleCase(d.itemName)} picture={d.picture ?? null} size={34} itemId={d.itemId} /><span class="min-w-0"><span class="block font-semibold">{#if d.itemId}<RecordLink kind="equipment" id={d.itemId} label="See the details of {titleCase(d.itemName)}">{titleCase(d.itemName)}</RecordLink>{:else}{titleCase(d.itemName)}{/if}</span><span class="rsub">{d.quantity} {d.unit ?? 'pcs'} · {formatDate(d.date)}</span></span></span></td>
							<td data-label="Donor">{d.donor ?? '—'}</td>
							<td data-label="Total" class="font-semibold tabular-nums">{money(d.total)}</td>
							<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<table class="rtable">
				<colgroup><col style="width:30%" /><col style="width:44%" /><col style="width:26%" /><col style="width:2.25rem" /></colgroup>
				<thead><tr><th>Deed</th><th>Representative</th><th>Declared total</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
				<tbody>
					{#each deeds as d (d.id)}
						<tr class="rrow" class:ropen={openId === d.id} tabindex="0" onclick={() => showDeed(d)} onkeydown={(e) => onKey(e, () => showDeed(d))}>
							<td data-label="Deed"><span class="font-mono text-[13px] font-semibold">{d.reference}</span><span class="rsub">{formatDate(d.date)}{d.signed ? '' : ' · waiting for signature'}</span></td>
							<td data-label="Representative" class="font-semibold">{d.representative ?? '—'}</td>
							<td data-label="Declared total" class="font-semibold tabular-nums">{money(d.declaredTotal)}</td>
							<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
		{#if data && rows.length}
			<div class="rfoot">
				<span>Showing {(cur - 1) * PER + 1}–{(cur - 1) * PER + shownCount} of {rows.length} · click a row for the full details</span>
				{#if pages > 1}<Pagination class="rpager" currentPage={cur} totalPages={pages} totalItems={rows.length} itemsPerPage={PER} onPageChange={(p) => (page = p)} />{/if}
			</div>
		{/if}
	</div>
</div>

<ReportPanel {detail} onclose={() => { detail = null; openId = null; }} />
