<script lang="ts">
	/**
	 * Equipment → Changes and monthly count.
	 * Every change to equipment counts in the period (who, what, why), and the
	 * month-end count: expected against counted, with what explains each gap.
	 */
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import FocusNote from './FocusNote.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import { inventoryItemsAPI, type StockMovement } from '$lib/api/inventory';
	import { inventoryReportsAPI, type InventoryVarianceReport } from '$lib/api/inventoryReports';
	import type { EomVarianceItem, StockAdjustmentEntry, DonationRecord, ItemCurrentlyOut } from '$lib/api/analyticsReports';
	import { formatDateTime, formatDate } from '$lib/utils/dates';
	import { downloadCsv } from '$lib/utils/csv';
	import { titleCase } from './reportTable.svelte';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import ReportPanel, { type PanelDetail } from './ReportPanel.svelte';
	import { Search, Download, ChevronRight } from 'lucide-svelte';

	interface Props {
		from: string;
		to: string;
		refreshKey?: unknown;
		rangeSlug: string;
		/** Month-end count rows from the analytics report. */
		eomVariance: EomVarianceItem[];
		/** Count corrections and donations from the analytics report: older ones are not in the ledger. */
		adjustments?: StockAdjustmentEntry[];
		donations?: DonationRecord[];
		/** Pieces borrowed right now, per item: they explain a lower count. */
		currentlyOut?: ItemCurrentlyOut[];
	}
	let { from, to, refreshKey = null, rangeSlug, eomVariance, adjustments = [], donations = [], currentlyOut = [] }: Props = $props();

	/** Filter groups → ledger types. Borrowing and returns are kept apart. */
	const GROUPS: { id: string; label: string; types: string[] }[] = [
		{ id: 'all', label: 'All changes', types: [] },
		{ id: 'donations', label: 'Donations', types: ['donation', 'donation_edit', 'donation_removed'] },
		{ id: 'borrowing', label: 'Borrowed and returned', types: ['pickup', 'return', 'walk_in_out', 'walk_in_return', 'confidential_out', 'confidential_return'] },
		{ id: 'corrections', label: 'Corrections', types: ['adjustment', 'edit', 'count_correction', 'reconcile', 'replacement_received'] },
		{ id: 'writeoff', label: 'Written off', types: ['disposal'] },
		{ id: 'items', label: 'Equipment added, edited or deleted', types: ['item_created', 'import'] }
	];
	const BORROW_TYPES = GROUPS[2].types;

	let ledger = $state.raw<StockMovement[] | null>(null);

	/** Ledger rows, plus report rows the ledger does not have (same item, kind and minute = same change). */
	const moves = $derived.by((): StockMovement[] | null => {
		if (!ledger) return null;
		const key = (type: string, name: string, at: string) => `${type}|${name.toLowerCase()}|${at.slice(0, 16)}`;
		const have = new Set(ledger.map((m) => key(m.type === 'count_correction' ? 'adjustment' : m.type, m.itemName, m.createdAt)));
		const blank = { quantityBefore: 0, quantityAfter: 0, donationsBefore: 0, donationsAfter: 0, shortfall: 0, sourceType: null, sourceId: null };
		const extra: StockMovement[] = [];
		for (const a of adjustments) {
			const at = a.createdAt || a.date;
			if (have.has(key('adjustment', a.itemName, at))) continue;
			extra.push({ ...blank, id: `adj-${a.id}`, itemId: a.itemId ?? null, itemName: a.itemName, type: 'adjustment', typeLabel: 'Count correction', change: a.quantity,
				before: a.countBefore ?? 0, after: a.countAfter ?? 0, reason: [a.purpose, a.notes].filter(Boolean).join(': ') || null, sourceLabel: null, userName: a.adjustedBy ?? null, createdAt: at });
		}
		for (const d of donations) {
			const at = d.createdAt || d.date || '';
			if (!at || have.has(key('donation', d.itemName, at))) continue;
			extra.push({ ...blank, id: `don-${d.id}`, itemId: d.inventoryItemId ?? null, itemName: d.itemName, type: 'donation', typeLabel: 'Donation received', change: d.quantity,
				before: 0, after: 0, reason: `Donation from ${d.donorName}`, sourceLabel: d.deed?.reference ?? d.receiptNumber ?? null, userName: d.recordedBy ?? null, createdAt: at });
		}
		return [...ledger, ...extra].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	});
	let variance = $state.raw<InventoryVarianceReport | null>(null);
	let error = $state<string | null>(null);

	$effect(() => {
		const f = from, t = to;
		void refreshKey;
		let cancelled = false;
		error = null;
		inventoryItemsAPI
			.allMovements({ from: f || undefined, to: t || undefined, limit: 5000 })
			.then((res) => { if (!cancelled) ledger = res.movements; })
			.catch((e) => { if (!cancelled) { error = e?.message || 'Could not load the equipment changes.'; ledger = []; } });
		inventoryReportsAPI
			.variance((t || f || '').slice(0, 7) || undefined)
			.then((res) => { if (!cancelled) variance = res; })
			.catch(() => {});
		return () => { cancelled = true; };
	});

	let query = $state('');
	let group = $state('all');
	/** Set by a clicked summary card: only the changes behind its number. */
	let focus = $state<'' | 'added' | 'removed' | 'disposal'>('');
	const FOCUS_LABEL = { added: 'changes that added pieces', removed: 'changes that removed pieces', disposal: 'pieces written off' } as const;
	/** Same rules as the card numbers below. */
	const inFocus = (m: StockMovement) =>
		!focus ||
		(!BORROW_TYPES.includes(m.type) &&
			(focus === 'added'
				? m.change > 0 && m.type !== 'repair_return'
				: focus === 'removed'
					? m.change < 0 && m.type !== 'repair_out' && m.type !== 'disposal'
					: m.type === 'disposal'));
	function pick(f: typeof focus) {
		focus = focus === f ? '' : f;
		if (focus) group = 'all';
		page = 1;
	}
	let countSection = $state<HTMLElement | null>(null);
	let page = $state(1);
	const PER_PAGE = 10;

	const filtered = $derived.by(() => {
		const list = moves ?? [];
		const g = GROUPS.find((x) => x.id === group)!;
		const q = query.trim().toLowerCase();
		return list.filter((m) => {
			if (!inFocus(m)) return false;
			if (g.types.length ? !g.types.includes(m.type) : false) return false;
			if (!q) return true;
			return `${m.itemName} ${m.userName ?? ''} ${m.reason ?? ''} ${m.sourceLabel ?? ''} ${m.typeLabel}`.toLowerCase().includes(q);
		});
	});
	const pages = $derived(Math.max(1, Math.ceil(filtered.length / PER_PAGE)));
	const shown = $derived(filtered.slice((Math.min(page, pages) - 1) * PER_PAGE, Math.min(page, pages) * PER_PAGE));
	$effect(() => {
		void query; void group;
		page = 1;
	});

	// Headline numbers: changes other than borrowing and returns.
	const counted = $derived((moves ?? []).filter((m) => !BORROW_TYPES.includes(m.type)));
	const added = $derived(counted.filter((m) => m.change > 0 && m.type !== 'repair_return').reduce((n, m) => n + m.change, 0));
	const removed = $derived(counted.filter((m) => m.change < 0 && m.type !== 'repair_out' && m.type !== 'disposal').reduce((n, m) => n - m.change, 0));
	const writtenOff = $derived(counted.filter((m) => m.type === 'disposal').reduce((n, m) => n + Math.abs(m.change), 0));

	// Monthly count: expected (month-end count) against what is counted now.
	const countRows = $derived(eomVariance.filter((v) => v.variance !== 0).sort((a, b) => Math.abs(b.variance) - Math.abs(a.variance)));
	let countPage = $state(1);
	const countPages = $derived(Math.max(1, Math.ceil(countRows.length / PER_PAGE)));
	const countShown = $derived(countRows.slice((Math.min(countPage, countPages) - 1) * PER_PAGE, Math.min(countPage, countPages) * PER_PAGE));
	const countDiff = $derived(countRows.reduce((n, v) => n + v.variance, 0));
	const KIND: Record<string, string> = { unreturned: 'Still borrowed', damaged: 'Returned damaged', missing: 'Missing', adjustment: 'Count correction' };
	const SOURCE: Record<string, string> = { donation: 'Donation', replacement_surplus: 'Extra replacement', over_return: 'Returned extra', adjustment: 'Count correction' };
	function explainedBy(v: EomVarianceItem): string {
		const same = (id: string | number | null, name: string) => (id != null && String(id) === String(v._id)) || name.toLowerCase() === v.name.toLowerCase();
		const under = variance?.under.find((u) => same(u.itemId, u.itemName));
		if (v.variance < 0 && under) return `${KIND[under.kind] ?? 'Under'}${under.reference ? ` (${under.reference})` : ''}, ${formatDate(under.date)}`;
		const over = variance?.over.find((o) => same(o.itemId, o.itemName));
		if (v.variance > 0 && over) return `${SOURCE[over.source] ?? 'Over'}${over.reference ? ` (${over.reference})` : ''}, ${formatDate(over.date)}`;
		const out = currentlyOut.find((o) => String(o._id) === String(v._id));
		if (v.variance < 0 && out?.quantityOut) return `Still borrowed (${out.quantityOut} out now)`;
		return 'Not explained by any record yet';
	}

	function changeText(m: StockMovement): { text: string; cls: string } {
		if (m.type === 'repair_out') return { text: `${Math.abs(m.change)} to repair`, cls: 'text-amber-700' };
		if (m.type === 'repair_return') return { text: `${m.change} back from repair`, cls: 'text-emerald-700' };
		if (m.change > 0) return { text: `+${m.change}`, cls: 'text-emerald-700' };
		if (m.change < 0) return { text: `−${Math.abs(m.change)}`, cls: 'text-red-700' };
		return { text: 'Edited', cls: 'text-gray-700' };
	}

	let openId = $state<string | null>(null);
	let detail = $state.raw<PanelDetail | null>(null);
	const beforeAfter = (m: StockMovement) => (m.change === 0 || (m.before === 0 && m.after === 0) ? '—' : `${m.before} → ${m.after}`);
	function showMove(m: StockMovement) {
		const c = changeText(m);
		openId = 'm' + m.id;
		detail = {
			title: titleCase(m.itemName),
			subtitle: formatDateTime(m.createdAt),
			media: { kind: 'equipment', id: m.itemId, name: titleCase(m.itemName), picture: m.picture ?? null },
			sections: [
				{
					title: 'Change',
					rows: [
						{ label: 'What happened', value: m.typeLabel },
						{ label: 'Change', value: c.text, tone: c.cls.includes('red') ? 'red' : c.cls.includes('amber') ? 'amber' : c.cls.includes('emerald') ? 'green' : undefined },
						{ label: 'Before → after', value: beforeAfter(m) },
						...(m.sourceLabel ? [{ label: 'Reference', value: m.sourceLabel }] : []),
						{ label: 'Done by', value: m.userName ?? '—' }
					]
				},
				...(m.reason ? [{ title: 'Reason', note: m.reason }] : [])
			]
		};
	}
	function showCount(v: EomVarianceItem) {
		openId = 'c' + v._id;
		detail = {
			title: titleCase(v.name),
			subtitle: v.category,
			media: { kind: 'equipment', id: v._id, name: titleCase(v.name), picture: v.picture ?? null },
			sections: [
				{
					title: 'Monthly count',
					rows: [
						{ label: 'Expected', value: String(v.eomCount) },
						{ label: 'Counted', value: String(v.quantity) },
						{ label: 'Difference', value: v.variance > 0 ? `+${v.variance}` : `−${Math.abs(v.variance)}`, tone: v.variance < 0 ? 'red' : 'green' }
					]
				},
				{ title: 'Explained by', note: explainedBy(v) }
			]
		};
	}
	const onKey = (e: KeyboardEvent, open: () => void) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			open();
		}
	};

	function downloadChanges() {
		downloadCsv(`equipment-changes-${rangeSlug}.csv`, ['When', 'Equipment', 'What happened', 'Change', 'Before', 'After', 'Reason', 'Reference', 'Done by'],
			filtered.map((m) => [formatDateTime(m.createdAt), m.itemName, m.typeLabel, m.change, m.before, m.after, m.reason ?? '', m.sourceLabel ?? '', m.userName ?? '']));
	}
	function downloadCount() {
		downloadCsv(`monthly-count-${rangeSlug}.csv`, ['Equipment', 'Category', 'Expected', 'Counted', 'Difference', 'Explained by'],
			countRows.map((v) => [v.name, v.category, v.eomCount, v.quantity, v.variance, explainedBy(v)]));
	}
	const dl = 'flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40';
</script>

<div class="space-y-4">
	<StatBar class="grid-cols-2 lg:grid-cols-4">
		<StatCard label="Pieces added" value={added} hint="pieces" loading={!moves} active={focus === 'added'} onclick={() => pick('added')} title="Show the changes that added pieces" />
		<StatCard label="Pieces removed" value={removed} loading={!moves} active={focus === 'removed'} onclick={() => pick('removed')} title="Show the changes that removed pieces" />
		<StatCard label="Written off" value={writtenOff} tone="critical" hint="pieces" loading={!moves} active={focus === 'disposal'} onclick={() => pick('disposal')} title="Show what was written off" />
		<StatCard
			onclick={() => countSection?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
			title="Go to the monthly count"
			label="Monthly count difference"
			value={countDiff > 0 ? `+${countDiff}` : countDiff < 0 ? `−${Math.abs(countDiff)}` : '0'}
			tone={countDiff ? 'attention' : 'neutral'}
			hint={countDiff < 0 ? 'under the expected count' : countDiff > 0 ? 'over the expected count' : 'matches the count'}
		/>
	</StatBar>

	{#if focus}<FocusNote label={FOCUS_LABEL[focus]} onclear={() => pick('')} />{/if}

	<div class="flex flex-col gap-2 sm:flex-row">
		<label class="relative flex-1">
			<span class="sr-only">Search equipment changes</span>
			<Search size={16} class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-600" />
			<input type="search" bind:value={query} placeholder="Search equipment, person or reason" class="min-h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none" />
		</label>
		<select bind:value={group} onchange={() => { focus = ''; page = 1; }} aria-label="Kind of change" class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none">
			{#each GROUPS as g (g.id)}<option value={g.id}>{g.label}</option>{/each}
		</select>
		<button type="button" class={dl} onclick={downloadChanges} disabled={!filtered.length}><Download size={15} />Download</button>
	</div>

	<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
		{#if error && !moves}
			<p class="p-6 text-sm text-rose-700">{error}</p>
		{:else if !moves}
			<div class="space-y-3 p-5">{#each Array(5) as _}<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>{/each}</div>
		{:else if filtered.length === 0}
			<p class="p-8 text-center text-sm text-gray-600">{focus && !query ? `No ${FOCUS_LABEL[focus]} in this period.` : query || group !== 'all' ? 'No changes match.' : 'No equipment changes in this period.'}</p>
		{:else}
			<table class="rtable">
				<colgroup><col style="width:44%" /><col style="width:24%" /><col style="width:32%" /><col style="width:2.25rem" /></colgroup>
				<thead><tr><th>Equipment</th><th>Change</th><th>When</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
				<tbody>
					{#each shown as m (m.id)}
						{@const c = changeText(m)}
						<tr class="rrow" class:ropen={openId === 'm' + m.id} tabindex="0" onclick={() => showMove(m)} onkeydown={(e) => onKey(e, () => showMove(m))}>
							<td data-label="Equipment"><span class="flex min-w-0 items-center gap-3"><EquipmentPhoto name={titleCase(m.itemName)} picture={m.picture ?? null} size={34} itemId={m.itemId} /><span class="min-w-0"><span class="block font-semibold">{#if m.itemId}<RecordLink kind="equipment" id={m.itemId} label="See the details of {titleCase(m.itemName)}">{titleCase(m.itemName)}</RecordLink>{:else}{titleCase(m.itemName)}{/if}</span><span class="rsub">{m.typeLabel}</span></span></span></td>
							<td data-label="Change" class="font-semibold tabular-nums {c.cls}">{c.text}</td>
							<td data-label="When">{formatDateTime(m.createdAt)}</td>
							<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<div class="rfoot">
				<span>{filtered.length} {filtered.length === 1 ? 'change' : 'changes'} · click a row for who did it and why</span>
				{#if pages > 1}<Pagination class="rpager" currentPage={Math.min(page, pages)} totalPages={pages} totalItems={filtered.length} itemsPerPage={PER_PAGE} onPageChange={(p) => (page = p)} />{/if}
			</div>
		{/if}
	</div>

	<section class="space-y-2 pt-2 scroll-mt-20" bind:this={countSection}>
		<div class="flex items-end justify-between gap-3">
			<div>
				<h3 class="text-base font-semibold text-gray-900">Monthly count</h3>
				<p class="text-sm text-gray-600">Expected count against the count taken at month end, with what explains each difference.</p>
			</div>
			<button type="button" class={dl} onclick={downloadCount} disabled={!countRows.length}><Download size={15} />Download</button>
		</div>
		<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
			{#if countRows.length === 0}
				<p class="p-8 text-center text-sm text-gray-600">All equipment matches its expected count.</p>
			{:else}
				<table class="rtable">
					<colgroup><col style="width:60%" /><col style="width:40%" /><col style="width:2.25rem" /></colgroup>
					<thead><tr><th>Equipment</th><th>Difference</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
					<tbody>
						{#each countShown as v (v._id)}
							<tr class="rrow" class:ropen={openId === 'c' + v._id} tabindex="0" onclick={() => showCount(v)} onkeydown={(e) => onKey(e, () => showCount(v))}>
								<td data-label="Equipment"><span class="flex min-w-0 items-center gap-3"><EquipmentPhoto name={titleCase(v.name)} picture={v.picture ?? null} size={34} itemId={v._id} /><span class="min-w-0"><span class="block font-semibold">{#if v._id}<RecordLink kind="equipment" id={v._id} label="See the details of {titleCase(v.name)}">{titleCase(v.name)}</RecordLink>{:else}{titleCase(v.name)}{/if}</span><span class="rsub">{v.category}</span></span></span></td>
								<td data-label="Difference" class="font-semibold tabular-nums {v.variance < 0 ? 'text-red-700' : 'text-emerald-700'}">{v.variance > 0 ? `+${v.variance}` : `−${Math.abs(v.variance)}`}<span class="rsub font-normal">expected {v.eomCount}, counted {v.quantity}</span></td>
								<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				<div class="rfoot">
					<span>{countRows.length} {countRows.length === 1 ? 'equipment differs' : 'equipment differ'} from the expected count · click a row for what explains it</span>
					{#if countPages > 1}<Pagination class="rpager" currentPage={Math.min(countPage, countPages)} totalPages={countPages} totalItems={countRows.length} itemsPerPage={PER_PAGE} onPageChange={(p) => (countPage = p)} />{/if}
				</div>
			{/if}
		</div>
	</section>
</div>

<ReportPanel {detail} onclose={() => { detail = null; openId = null; }} />
