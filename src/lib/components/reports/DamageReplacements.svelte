<script lang="ts">
	/**
	 * Borrowing → Damage and replacements (replacement-cases-preview.html):
	 * every piece returned damaged or lost in the period, who had it, the
	 * ratio, what came back and its worth; plus every ratio or price change
	 * with who made it. A request case opens its case panel, read-only.
	 */
	import '$lib/styles/redesign.css';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import ReportWho from './ReportWho.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import '$lib/styles/replacement.css';
	import { user } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { replacementObligationsAPI } from '$lib/api/replacementObligations';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import ReplacementCasePanel from '$lib/components/replacement/ReplacementCasePanel.svelte';
	import { type Case, peso, dTime, roleWord } from '$lib/components/replacement/caseModel';
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import FocusNote from './FocusNote.svelte';
	import { openReportDetail } from './reportDetail.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import ReportSearch from './ReportSearch.svelte';
	import ReportPanel, { type PanelDetail } from './ReportPanel.svelte';
	import { formatDate } from '$lib/utils/dates';
	import { statusBadge } from '$lib/utils/statusDisplay';
	import { downloadCsv } from '$lib/utils/csv';
	import { reportTableUrl, type DamageCase, type DamageChange, type DamageReport, type ReportScope } from '$lib/api/reportTables';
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

	function caseState(c: DamageCase): { label: string; badge: string; rd: string } {
		if (c.status === 'replaced') return { label: 'Settled', badge: statusBadge('returned'), rd: 't-green' };
		if (c.status === 'pending') {
			const late = c.dueAt && new Date(c.dueAt) < new Date();
			return { label: late ? 'Overdue' : c.outstanding ? `${c.outstanding} still to bring` : 'Open', badge: statusBadge('overdue'), rd: late ? 't-red' : 't-amber' };
		}
		return { label: 'Recorded at the desk', badge: statusBadge('expired'), rd: 't-gray' };
	}
	const lostOf = (c: DamageCase) => c.lost ?? c.quantity;
	const ratioOf = (c: DamageCase) => c.ratio ?? 1;
	const receivedOf = (c: DamageCase) => c.received ?? (c.status === 'replaced' ? c.quantity : 0);
	const short = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—');

	const PER = 10;
	let seg = $state<'cases' | 'changes'>('cases');
	let query = $state('');
	let cls = $state('');
	let ins = $state('');
	let st = $state<'' | 'open' | 'settled'>('');
	/** "Replacements received" card: only cases where something came back. */
	let received = $state(false);
	function allCases() {
		seg = 'cases';
		received = false;
		st = '';
		page = 1;
	}
	function receivedCard() {
		const again = seg === 'cases' && received;
		seg = 'cases';
		received = !again;
		page = 1;
	}
	/** "Pieces lost or broken": every piece of equipment behind the number. */
	function lostDetail() {
		const by = new Map<string, { name: string; picture: string | null; damaged: number; missing: number }>();
		for (const c of data?.cases ?? []) {
			const k = String(c.itemId ?? c.itemName);
			const e = by.get(k) ?? { name: titleCase(c.itemName), picture: c.picture ?? null, damaged: 0, missing: 0 };
			if (c.type === 'missing') e.missing += lostOf(c);
			else e.damaged += lostOf(c);
			by.set(k, e);
		}
		const list = [...by.values()].sort((a, b) => b.damaged + b.missing - (a.damaged + a.missing));
		const total = list.reduce((n, e) => n + e.damaged + e.missing, 0);
		openReportDetail({
			title: 'Pieces lost or broken',
			subtitle: 'In this period, by equipment',
			stat: { label: 'Pieces', value: String(total), tone: total ? 'bad' : 'good' },
			fields: [
				{ label: 'Damaged', value: list.reduce((n, e) => n + e.damaged, 0) },
				{ label: 'Missing', value: list.reduce((n, e) => n + e.missing, 0) }
			],
			sections: [
				{
					title: 'Equipment',
					empty: 'No equipment was returned damaged or missing in this period.',
					rows: list.map((e) => ({
						picture: e.picture,
						title: e.name,
						subtitle: [e.damaged ? `${e.damaged} damaged` : '', e.missing ? `${e.missing} missing` : ''].filter(Boolean).join(' · '),
						right: plural(e.damaged + e.missing, 'piece')
					}))
				}
			]
		});
	}
	let page = $state(1);
	let openId = $state<string | null>(null);
	let detail = $state.raw<PanelDetail | null>(null);
	const classes = $derived([...new Set((data?.cases ?? []).map((c) => c.student.class).filter(Boolean) as string[])].sort());
	const instructors = $derived([...new Set((data?.cases ?? []).map((c) => c.instructor).filter(Boolean) as string[])].sort());
	const rows = $derived(
		(data?.cases ?? []).filter(
			(c) =>
				(!query || [c.student.name, c.student.number, c.student.class, c.instructor, c.itemName, c.reference, c.notes].join(' ').toLowerCase().includes(query.toLowerCase())) &&
				(!cls || c.student.class === cls) &&
				(!ins || c.instructor === ins) &&
				(!st || (st === 'open' ? c.status === 'pending' : c.status !== 'pending')) &&
				(!received || receivedOf(c) > 0)
		)
	);
	const changes = $derived(data?.changes ?? []);
	const changeText = (e: DamageChange) =>
		e.type === 'ratio' ? `1 : ${e.oldValue ?? '?'} → 1 : ${e.newValue}` : `${peso(Number(e.oldValue))} → ${peso(Number(e.newValue))} a piece`;

	// A request case opens the same case panel staff use, read-only.
	let kase = $state<Case | null>(null);
	const role = $derived($user?.role ?? 'admin');
	async function openCase(c: DamageCase) {
		if (!c.obligationId) return show(c);
		openId = String(c.id);
		try {
			kase = (await replacementObligationsAPI.getObligation(String(c.obligationId))).obligation;
		} catch {
			openId = null;
			toastStore.error('Could not open this case.');
		}
	}
	function openChange(e: DamageChange) {
		const c = (data?.cases ?? []).find((x) => String(x.id) === String(e.caseId));
		if (c) void openCase(c);
	}
	const pages = $derived(Math.max(1, Math.ceil(rows.length / PER)));
	const cur = $derived(Math.min(page, pages));
	const shown = $derived(rows.slice((cur - 1) * PER, cur * PER));

	function show(c: DamageCase) {
		openId = String(c.id);
		const st = caseState(c);
		detail = {
			title: c.student.name,
			subtitle: [c.student.number, c.student.class].filter(Boolean).join(' · '),
			media: { kind: 'person', id: c.student.id, name: c.student.name, photo: c.student.photo ?? null },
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
		downloadCsv(`damage-and-replacements-${rangeSlug}.csv`, ['Reported', 'Student', 'Student no.', 'Class', 'Instructor', 'Equipment', 'Lost or broken', 'Problem', 'Ratio', 'To bring back', 'Received', 'Price a piece', 'Value received', 'From', 'Replace by', 'Settled on', 'Status', 'Notes'],
			data.cases.map((c) => [formatDate(c.incidentAt), c.student.name, c.student.number ?? '', c.student.class ?? '', c.instructor ?? '', titleCase(c.itemName), lostOf(c), c.type === 'missing' ? 'Lost or missing' : 'Damaged', `1:${ratioOf(c)}`, c.quantity, receivedOf(c), c.unitPrice ?? '', c.receivedValue ?? '', c.reference, formatDate(c.dueAt), c.resolvedAt ? formatDate(c.resolvedAt) : '', caseState(c).label, c.notes ?? '']));
	}
</script>

<div class="space-y-4">
	<StatBar class="grid-cols-2 lg:grid-cols-4">
		<StatCard label="Cases in this period" value={(s?.damaged ?? 0) + (s?.missing ?? 0)} hint="{s?.missing ?? 0} missing · {s?.damaged ?? 0} damaged" loading={!s} active={seg === 'cases' && !received && !st} onclick={allCases} title="Show every case" />
		<StatCard label="Pieces lost or broken" value={(s?.damagedUnits ?? 0) + (s?.missingUnits ?? 0)} tone="critical" hint="taken out of the inventory" loading={!s} onclick={lostDetail} title="See which equipment" />
		<StatCard label="Replacements received" value={s?.receivedUnits ?? 0} tone="good" hint="added back · {peso(s?.receivedValue ?? 0)}" loading={!s} active={seg === 'cases' && received} onclick={receivedCard} title="Show the cases where pieces came back" />
		<StatCard label="Ratio or price changes" value={s?.changes ?? 0} hint="each one names who" loading={!s} active={seg === 'changes'} onclick={() => (seg = 'changes')} title="Show the ratio and price changes" />
	</StatBar>

	<section class="rd space-y-3" style="background:transparent">
		<div class="flex flex-wrap items-end justify-between gap-3">
			<div>
				<h3 class="text-base font-semibold text-gray-900">Replacement cases</h3>
				<p class="text-sm text-gray-600">Every piece returned damaged or lost, the ratio, what came back and its worth. Open cases first.</p>
			</div>
			<div class="rc-seg" role="tablist" aria-label="Cases or changes">
				<button type="button" role="tab" aria-selected={seg === 'cases'} class:on={seg === 'cases'} onclick={() => (seg = 'cases')}>Cases <b>{data?.cases.length ?? 0}</b></button>
				<button type="button" role="tab" aria-selected={seg === 'changes'} class:on={seg === 'changes'} onclick={() => (seg = 'changes')}>Ratio and price changes <b>{changes.length}</b></button>
			</div>
		</div>
		{#if seg === 'cases'}
			{#if received}<FocusNote label="cases where replacement pieces came back" onclear={() => { received = false; page = 1; }} />{/if}
			<div class="flex flex-col gap-2 lg:flex-row">
				<ReportSearch class="flex-1" placeholder="Search by student, request or equipment" onsearch={(v) => { query = v; page = 1; }} />
				<div class="grid grid-cols-2 gap-2 sm:flex">
					<select bind:value={cls} onchange={() => (page = 1)} aria-label="Class" class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700"><option value="">All classes</option>{#each classes as c (c)}<option value={c}>{c}</option>{/each}</select>
					<select bind:value={ins} onchange={() => (page = 1)} aria-label="Instructor" class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700"><option value="">All instructors</option>{#each instructors as i (i)}<option value={i}>{i}</option>{/each}</select>
					<select bind:value={st} onchange={() => (page = 1)} aria-label="Status" class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700"><option value="">Open and settled</option><option value="open">Open</option><option value="settled">Settled</option></select>
					<button type="button" onclick={download} disabled={!data?.cases.length} class="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"><Download size={15} />Download</button>
				</div>
			</div>
			<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
				{#if report.error && !data}
					<p class="p-6 text-sm text-rose-700">{report.error}</p>
				{:else if !data}
					<div class="space-y-3 p-5">{#each Array(4) as _}<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>{/each}</div>
				{:else if rows.length === 0}
					<p class="p-8 text-center text-sm text-gray-600">{received && !query && !cls && !ins && !st ? 'No replacement pieces came back in this period.' : query || cls || ins || st ? 'Nothing matches. Try another name, class or status.' : 'No damaged or lost equipment in this period.'}</p>
				{:else}
					<table class="rtable">
						<colgroup><col style="width:13%" /><col style="width:20%" /><col style="width:13%" /><col style="width:22%" /><col style="width:8%" /><col style="width:11%" /><col style="width:13%" /></colgroup>
						<thead><tr><th>Request</th><th>Student and class</th><th>Instructor</th><th>Equipment</th><th>Ratio</th><th>Received</th><th>Status</th></tr></thead>
						<tbody>
							{#each shown as c (c.id)}
								{@const cs = caseState(c)}
								<tr class="rrow" class:ropen={openId === String(c.id)} tabindex="0" onclick={() => openCase(c)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void openCase(c); } }}>
									<td data-label="Request"><span class="font-mono text-[13px] font-semibold"><RecordLink kind="request" id={c.requestId} label="Open {c.reference}">{c.reference}</RecordLink></span><span class="rsub">{short(c.incidentAt)}{c.source === 'walk_in' ? ' · desk walk-in' : ''}</span></td>
									<td data-label="Student and class"><ReportWho id={c.student.id} name={c.student.name} photo={c.student.photo} sub={c.student.class || c.student.number || '—'} /></td>
									<td data-label="Instructor">{c.instructor || '—'}</td>
									<td data-label="Equipment">
										<span class="rc-eq">
											<EquipmentPhoto name={titleCase(c.itemName)} picture={c.picture} size={34} itemId={c.itemId} />
											<span><b><RecordLink kind="equipment" id={c.itemId} label="See the details of {titleCase(c.itemName)}">{titleCase(c.itemName)}</RecordLink></b><small><span class="badge {c.type === 'missing' ? 't-red' : 't-amber'}">{c.type === 'missing' ? 'Missing' : 'Damaged'}</span> {lostOf(c)}</small></span>
										</span>
									</td>
									<td data-label="Ratio"><span class="rc-ratio"><b>1</b><i>:</i><b>{ratioOf(c)}</b></span></td>
									<td data-label="Received"><b>{receivedOf(c)} / {c.quantity}</b><span class="rsub">{c.receivedValue !== null && c.receivedValue !== undefined ? peso(c.receivedValue) : '—'}</span></td>
									<td data-label="Status"><span class="badge {cs.rd}">{cs.label}</span></td>
								</tr>
							{/each}
						</tbody>
					</table>
					<div class="rfoot">
						<span>Showing {(cur - 1) * PER + 1}–{(cur - 1) * PER + shown.length} of {plural(rows.length, 'case')} · click a row for the full case</span>
						{#if pages > 1}<Pagination class="rpager" currentPage={cur} totalPages={pages} totalItems={rows.length} itemsPerPage={PER} onPageChange={(p) => (page = p)} />{/if}
					</div>
				{/if}
			</div>
		{:else}
			<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
				{#if !data}
					<div class="space-y-3 p-5">{#each Array(3) as _}<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>{/each}</div>
				{:else if changes.length === 0}
					<p class="p-8 text-center text-sm text-gray-600">No ratio or price changes in this period. Every case kept the lab default.</p>
				{:else}
					<table class="rtable">
						<colgroup><col style="width:16%" /><col style="width:18%" /><col style="width:24%" /><col style="width:17%" /><col style="width:25%" /></colgroup>
						<thead><tr><th>When</th><th>Who changed it</th><th>Case</th><th>Change</th><th>Why</th></tr></thead>
						<tbody>
							{#each changes as e (e.id)}
								<tr class="rrow" tabindex="0" onclick={() => openChange(e)} onkeydown={(k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); openChange(e); } }}>
									<td data-label="When">{dTime(e.at)}</td>
									<td data-label="Who changed it"><span class="font-semibold">{e.actorName ?? 'Staff'}</span><span class="rsub">{roleWord(e.actorRole)}</span></td>
									<td data-label="Case"><span class="font-semibold">{e.studentName ?? '—'}</span><span class="rsub">{titleCase(e.itemName ?? '')} · {e.reference}</span></td>
									<td data-label="Change"><span class="font-semibold">{changeText(e)}</span></td>
									<td data-label="Why">{e.note || '—'}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
		{/if}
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
							<li class="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm" title="{titleCase(t.name)}: {plural(t.units, 'piece')} in {plural(t.cases, 'case')}">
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
<ReplacementCasePanel kase={kase} {role} readOnly requestsHref={kase ? `/${role}/requests?case=${kase.id}` : undefined} onclose={() => { kase = null; openId = null; }} />
