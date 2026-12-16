<script lang="ts">
	/**
	 * Borrowing → Damage and replacements: every piece returned damaged or
	 * lost in the period, who had it, and how it was settled. Open cases first.
	 */
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import ReportSearch from './ReportSearch.svelte';
	import ReportPanel, { type PanelDetail } from './ReportPanel.svelte';
	import { formatDate } from '$lib/utils/dates';
	import { statusBadge } from '$lib/utils/statusDisplay';
	import { downloadCsv } from '$lib/utils/csv';
	import { reportTableUrl, type DamageCase, type DamageReport, type ReportScope } from '$lib/api/reportTables';
	import { reportTable, titleCase, plural } from './reportTable.svelte';
	import { Download, ChevronRight } from 'lucide-svelte';

	interface Props {
		scope: ReportScope;
		refreshKey?: unknown;
		rangeSlug: string;
	}
	let { scope, refreshKey = null, rangeSlug }: Props = $props();

	const report = reportTable<DamageReport>(() => reportTableUrl('damage', scope), () => refreshKey);
	const data = $derived(report.data);
	const s = $derived(data?.summary);
	const topMax = $derived(Math.max(1, ...(data?.topItems ?? []).map((t) => t.units)));

	function caseState(c: DamageCase): { label: string; badge: string } {
		if (c.status === 'replaced') return { label: 'Replaced', badge: statusBadge('returned') };
		if (c.status === 'pending') return { label: c.outstanding ? `${c.outstanding} still to replace` : 'Open', badge: statusBadge('overdue') };
		return { label: 'Recorded at the desk', badge: statusBadge('expired') };
	}

	const PER = 10;
	let query = $state('');
	let page = $state(1);
	let openId = $state<string | null>(null);
	let detail = $state.raw<PanelDetail | null>(null);
	const rows = $derived(
		(data?.cases ?? []).filter(
			(c) => !query || [c.student.name, c.student.number, c.student.class, c.itemName, c.reference, c.notes].join(' ').toLowerCase().includes(query.toLowerCase())
		)
	);
	const pages = $derived(Math.max(1, Math.ceil(rows.length / PER)));
	const cur = $derived(Math.min(page, pages));
	const shown = $derived(rows.slice((cur - 1) * PER, cur * PER));

	function show(c: DamageCase) {
		openId = String(c.id);
		const st = caseState(c);
		detail = {
			title: c.student.name,
			subtitle: [c.student.number, c.student.class].filter(Boolean).join(' · '),
			badge: { label: st.label, cls: st.badge },
			sections: [
				{
					title: 'What happened',
					rows: [
						{ label: 'Item', value: `${titleCase(c.itemName)} ×${c.quantity}` },
						{ label: 'Problem', value: c.type === 'missing' ? 'Lost or missing' : 'Damaged', tone: c.type === 'missing' ? 'red' : 'amber' },
						{ label: 'Reported', value: formatDate(c.incidentAt) },
						{ label: 'From', value: `${c.reference} · ${c.source === 'walk_in' ? 'Desk walk-in' : 'Request'}` }
					]
				},
				{
					title: 'How it was settled',
					rows: [
						{ label: 'Replace by', value: c.dueAt ? formatDate(c.dueAt) : '—' },
						{ label: 'Settled on', value: c.resolvedAt ? `${formatDate(c.resolvedAt)} · replaced the item` : 'Not yet', tone: c.resolvedAt ? 'green' : undefined },
						...(c.outstanding ? [{ label: 'Still to replace', value: plural(c.outstanding, 'piece'), tone: 'red' as const }] : [])
					]
				},
				...(c.notes ? [{ title: 'Notes', note: c.notes }] : [])
			]
		};
	}

	function download() {
		if (!data) return;
		downloadCsv(`damage-and-replacements-${rangeSlug}.csv`, ['Reported', 'Student', 'Student no.', 'Class', 'Equipment', 'Pieces', 'Problem', 'From', 'Replace by', 'Settled on', 'Status', 'Notes'],
			data.cases.map((c) => [formatDate(c.incidentAt), c.student.name, c.student.number ?? '', c.student.class ?? '', titleCase(c.itemName), c.quantity, c.type === 'missing' ? 'Lost or missing' : 'Damaged', c.reference, formatDate(c.dueAt), c.resolvedAt ? formatDate(c.resolvedAt) : '', caseState(c).label, c.notes ?? '']));
	}
</script>

<div class="space-y-4">
	<StatBar class="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
		<StatCard label="Damaged on return" value={s?.damaged ?? 0} tone="attention" hint="cases" loading={!s} />
		<StatCard label="Lost or missing" value={s?.missing ?? 0} tone="critical" hint="cases" loading={!s} />
		<StatCard label="Replacement cases open" value={s?.open ?? 0} tone="critical" loading={!s} />
		<StatCard label="Already replaced" value={s?.replaced ?? 0} tone="good" loading={!s} />
		<StatCard label="Pieces still owed" value={s?.unitsOwed ?? 0} tone="critical" hint="to be replaced" loading={!s} />
	</StatBar>

	<section class="space-y-3">
		<div>
			<h3 class="text-base font-semibold text-gray-900">Replacement cases</h3>
			<p class="text-sm text-gray-600">Every item a student returned damaged or lost, and how it was settled. Open cases first.</p>
		</div>
		<div class="flex flex-col gap-2 sm:flex-row">
			<ReportSearch class="flex-1" placeholder="Search by student, item or REQ number" onsearch={(v) => { query = v; page = 1; }} />
			<button type="button" onclick={download} disabled={!data?.cases.length} class="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"><Download size={15} />Download</button>
		</div>
		<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
			{#if report.error && !data}
				<p class="p-6 text-sm text-rose-700">{report.error}</p>
			{:else if !data}
				<div class="space-y-3 p-5">{#each Array(4) as _}<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>{/each}</div>
			{:else if rows.length === 0}
				<p class="p-8 text-center text-sm text-gray-600">{query ? `Nothing matches “${query}”. Try another name, item or REQ number.` : 'No damaged or lost equipment in this period.'}</p>
			{:else}
				<table class="rtable">
					<colgroup><col style="width:38%" /><col style="width:34%" /><col style="width:28%" /><col style="width:2.25rem" /></colgroup>
					<thead><tr><th>Student</th><th>Item</th><th>Status</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
					<tbody>
						{#each shown as c (c.id)}
							{@const st = caseState(c)}
							<tr class="rrow" class:ropen={openId === String(c.id)} tabindex="0" onclick={() => show(c)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(c); } }}>
								<td data-label="Student"><span class="font-semibold">{c.student.name}</span><span class="rsub">{[c.student.number, c.student.class].filter(Boolean).join(' · ') || '—'}</span></td>
								<td data-label="Item">{titleCase(c.itemName)} ×{c.quantity}<span class="rsub font-semibold {c.type === 'missing' ? 'text-rose-700!' : 'text-amber-700!'}">{c.type === 'missing' ? 'Lost or missing' : 'Damaged'}</span></td>
								<td data-label="Status"><span class="inline-block rounded-full px-2 py-0.5 text-xs font-semibold ring-1 {st.badge}">{st.label}</span></td>
								<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				<div class="rfoot">
					<span>Showing {(cur - 1) * PER + 1}–{(cur - 1) * PER + shown.length} of {plural(rows.length, 'case')} · click a row for the full details</span>
					{#if pages > 1}<Pagination class="rpager" currentPage={cur} totalPages={pages} totalItems={rows.length} itemsPerPage={PER} onPageChange={(p) => (page = p)} />{/if}
				</div>
			{/if}
		</div>
	</section>

	{#if data}
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<section class="rounded-xl border border-gray-200 bg-white p-5">
				<h3 class="text-base font-semibold text-gray-900">Items most often returned damaged or missing</h3>
				{#if data.topItems.length === 0}
					<p class="mt-3 text-sm text-gray-600">None in this period.</p>
				{:else}
					<ul class="mt-4 space-y-3">
						{#each data.topItems as t}
							<li class="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm" title="{titleCase(t.name)}: {plural(t.units, 'piece')} in {plural(t.cases, 'case')}">
								<span class="truncate">{titleCase(t.name)}</span>
								<span class="h-2.5 overflow-hidden rounded-full bg-gray-100"><span class="block h-full rounded-full bg-pink-500" style="width:{(t.units / topMax) * 100}%"></span></span>
								<span class="font-semibold tabular-nums">{t.units}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
			<section class="rounded-xl border border-gray-200 bg-white p-5">
				<h3 class="text-base font-semibold text-gray-900">Loss and damage rate</h3>
				<dl class="mt-3 divide-y divide-gray-100 text-sm">
					<div class="flex justify-between py-2.5"><dt class="text-gray-600">Pieces handed out in this period</dt><dd class="font-semibold tabular-nums">{data.summary.borrowedUnits}</dd></div>
					<div class="flex justify-between py-2.5"><dt class="text-gray-600">Returned damaged</dt><dd class="font-semibold tabular-nums">{data.summary.damagedUnits}</dd></div>
					<div class="flex justify-between py-2.5"><dt class="text-gray-600">Lost or missing</dt><dd class="font-semibold tabular-nums">{data.summary.missingUnits}</dd></div>
					<div class="flex justify-between py-2.5"><dt class="text-gray-600">Damage and loss rate</dt><dd class="font-semibold tabular-nums">{data.summary.damageRate}%</dd></div>
				</dl>
			</section>
		</div>
	{/if}
</div>

<ReportPanel {detail} onclose={() => { detail = null; openId = null; }} />
