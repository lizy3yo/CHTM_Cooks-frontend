<script lang="ts">
	/**
	 * Borrowing → Out and overdue: who has equipment right now (overdue first),
	 * then every borrowing due in the period that came back late or never came
	 * back. Past late returns stay listed after the equipment is back.
	 * One list at a time, one line per borrowing; a row opens its details panel.
	 */
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import ReportWho from './ReportWho.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import ListSwitch from './ListSwitch.svelte';
	import ReportSearch from './ReportSearch.svelte';
	import ReportPanel, { type PanelDetail } from './ReportPanel.svelte';
	import { registerDetail, borrowerLine } from './registerDetail';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { statusLabel } from '$lib/utils/statusDisplay';
	import { downloadCsv } from '$lib/utils/csv';
	import { reportTableUrl, type OutFocus, type OutstandingReport, type RegisterRow, type ReportScope } from '$lib/api/reportTables';
	import FocusNote from './FocusNote.svelte';
	import { reportTable, itemLine, plural } from './reportTable.svelte';
	import { Download, ChevronRight } from 'lucide-svelte';

	interface Props {
		scope: ReportScope;
		refreshKey?: unknown;
		rangeSlug: string;
		/** Set by a clicked summary card (here or on Overview): the rows behind it. */
		focus?: OutFocus;
	}
	let { scope, refreshKey = null, rangeSlug, focus = $bindable('') }: Props = $props();

	const report = reportTable<OutstandingReport>(() => reportTableUrl('outstanding', scope), () => refreshKey);
	const data = $derived(report.data);
	const s = $derived(data?.summary);

	const PER = 10;
	let list = $state<'out' | 'late'>(focus === 'overdue' || focus === '' ? 'out' : 'late');
	let query = $state('');
	let page = $state(1);
	let openKey = $state<string | null>(null);
	let detail = $state.raw<PanelDetail | null>(null);

	const key = (r: RegisterRow) => r.kind + r.id;
	const text = (r: RegisterRow) =>
		[r.borrower.name, r.borrower.number, r.borrower.class, r.reference, ...r.items.map((i) => i.name)].join(' ').toLowerCase();
	const match = (rows: RegisterRow[]) => (query ? rows.filter((r) => text(r).includes(query.toLowerCase())) : rows);
	const outRows = $derived(match(data?.out ?? []));
	const lateRows = $derived(match(data?.late ?? []));
	const FOCUS_LABEL: Record<Exclude<OutFocus, ''>, string> = {
		overdue: 'borrowings past the return date',
		returned_late: 'borrowings that came back late',
		missing: 'borrowings with missing pieces',
		replacement: 'requests with replacement pieces still owed, any date'
	};
	const missingOf = (r: RegisterRow) => r.items.reduce((n, i) => n + i.missing, 0);
	const rows = $derived.by(() => {
		if (focus === 'replacement') return match(data?.openCases ?? []);
		if (focus === 'overdue') return outRows.filter((r) => r.status === 'overdue');
		if (focus === 'returned_late') return lateRows.filter((r) => r.returnedAt);
		if (focus === 'missing') return lateRows.filter((r) => missingOf(r) > 0);
		return list === 'out' ? outRows : lateRows;
	});
	/** A card click shows its rows in the right list; clicking it again shows the whole list. */
	function pick(f: OutFocus, inList: 'out' | 'late') {
		const again = focus === f && list === inList;
		list = inList;
		focus = again ? '' : f;
		page = 1;
	}
	const pages = $derived(Math.max(1, Math.ceil(rows.length / PER)));
	const shown = $derived(rows.slice((Math.min(page, pages) - 1) * PER, Math.min(page, pages) * PER));

	function show(r: RegisterRow) {
		openKey = key(r);
		detail =
			list === 'out'
				? registerDetail(r, [{ label: 'Time left', value: timeLeft(r).text, tone: r.status === 'overdue' ? 'red' : undefined }])
				: registerDetail(r, [
						{ label: 'What happened', value: result(r).text, tone: r.returnedAt ? 'amber' : 'red' },
						{ label: 'Replacement', value: r.replacement ? REPLACEMENT[r.replacement] : statusLabel(r.status) }
					]);
	}
	const borrowerSub = (r: RegisterRow) => borrowerLine(r) || '—';

	function timeLeft(r: RegisterRow): { text: string; tone: string } {
		if (r.status === 'overdue') return { text: `${plural(r.daysLate ?? 0, 'day')} overdue`, tone: 'text-red-700 font-semibold' };
		if (r.status === 'pending_return') return { text: 'Handed back, waiting for the check', tone: 'text-indigo-700' };
		if (!r.dueAt) return { text: '—', tone: '' };
		const hours = (new Date(r.dueAt).getTime() - Date.now()) / 36e5;
		if (hours < 24) return { text: 'Due today', tone: 'text-amber-700 font-semibold' };
		return { text: `${plural(Math.ceil(hours / 24), 'day')} left`, tone: 'text-gray-700' };
	}

	function result(r: RegisterRow): { text: string; tone: string } {
		const missing = r.items.reduce((n, i) => n + i.missing, 0);
		if (r.status === 'missing' || missing) return { text: missing ? `${plural(missing, 'piece')} missing` : 'Reported missing', tone: 'text-rose-700' };
		if (!r.returnedAt) return { text: `Not returned · ${plural(r.daysLate ?? 0, 'day')}`, tone: 'text-red-700' };
		return { text: `${plural(r.daysLate ?? 0, 'day')} late`, tone: 'text-amber-700' };
	}

	const REPLACEMENT: Record<string, string> = { pending: 'Waiting for replacement', replaced: 'Replaced' };

	function downloadOut() {
		if (!data) return;
		downloadCsv(`out-right-now-${rangeSlug}.csv`, ['Reference', 'Borrower', 'Student no.', 'Class', 'Equipment', 'Handed over by', 'Handed over on', 'Due', 'Status'],
			data.out.map((r) => [r.reference, r.borrower.name, r.borrower.number ?? '', r.borrower.class ?? '', r.items.map(itemLine).join('; '), r.steps.handedOver?.name ?? '', formatDateTime(r.steps.handedOver?.at), formatDateTime(r.dueAt), timeLeft(r).text]));
	}
	function downloadLate() {
		if (!data) return;
		downloadCsv(`late-and-not-returned-${rangeSlug}.csv`, ['Reference', 'Borrower', 'Student no.', 'Class', 'Equipment', 'Due', 'Returned', 'Result', 'Replacement'],
			data.late.map((r) => [r.reference, r.borrower.name, r.borrower.number ?? '', r.borrower.class ?? '', r.items.map(itemLine).join('; '), formatDateTime(r.dueAt), r.returnedAt ? formatDateTime(r.returnedAt) : 'Not returned', result(r).text, r.replacement ? REPLACEMENT[r.replacement] : '']));
	}

	const dl = 'flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40';
</script>

<div class="space-y-4">
	<StatBar class="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
		<StatCard label="Out right now" value={s?.out ?? 0} hint={s ? plural(s.unitsOut, 'piece') : undefined} loading={!s} active={list === 'out' && !focus} onclick={() => pick('', 'out')} title="Show everything out right now" />
		<StatCard label="Overdue right now" value={s?.overdue ?? 0} tone="critical" hint="past the return date" loading={!s} active={focus === 'overdue'} onclick={() => pick('overdue', 'out')} title="Show only what is overdue" />
		<StatCard label="Returned late" value={s?.lateReturns ?? 0} tone="attention" hint="in this period" loading={!s} active={focus === 'returned_late'} onclick={() => pick('returned_late', 'late')} title="Show the late returns" />
		<StatCard label="Pieces missing" value={s?.missingUnits ?? 0} tone="critical" hint={s?.notReturned ? plural(s.notReturned, 'borrowing') + ' never returned' : 'none reported'} loading={!s} active={focus === 'missing'} onclick={() => pick('missing', 'late')} title="Show the borrowings with missing pieces" />
		<StatCard label="Open replacement cases" value={s?.openReplacements ?? 0} tone="attention" hint="any date" loading={!s} active={focus === 'replacement'} onclick={() => pick('replacement', 'late')} title="Show the requests with pieces still owed" />
	</StatBar>

	{#if report.error && !data}
		<p class="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{report.error}</p>
	{/if}

	<ListSwitch
		label="Which list"
		value={list}
		onchange={(v) => { list = v as 'out' | 'late'; focus = ''; page = 1; }}
		options={[
			{ id: 'out', label: 'Out right now', count: data ? outRows.length : null },
			{ id: 'late', label: 'Late and not returned', count: data ? lateRows.length : null }
		]}
	/>

	{#if focus}<FocusNote label={FOCUS_LABEL[focus]} onclear={() => pick('', list)} />{/if}

	<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
		<p class="flex-1 text-sm text-gray-600">
			{list === 'out' ? 'Who has items at this moment, overdue first. Requests and desk walk-ins together.' : 'Every return that came back late, and everything never returned, with what happened next.'}
		</p>
	</div>
	<div class="flex flex-col gap-2 sm:flex-row">
		<ReportSearch class="flex-1" placeholder="Search by borrower, student number, class or item" onsearch={(v) => { query = v; page = 1; }} />
		<button type="button" class={dl} onclick={list === 'out' ? downloadOut : downloadLate} disabled={!rows.length}><Download size={15} />Download this list</button>
	</div>

	<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
		{#if !data}
			<div class="space-y-3 p-5">{#each Array(4) as _}<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>{/each}</div>
		{:else if rows.length === 0}
			<p class="p-8 text-center text-sm text-gray-600">
				{query ? `Nothing matches “${query}”. Try another name, number or item.` : focus ? `No ${FOCUS_LABEL[focus]}.` : list === 'out' ? 'Nothing is out right now. All equipment is back.' : 'No late or unreturned borrowing in this period.'}
			</p>
		{:else}
			<table class="rtable">
				<colgroup><col style="width:42%" /><col style="width:26%" /><col style="width:32%" /><col style="width:2.25rem" /></colgroup>
				<thead><tr><th>Borrower</th><th>Due</th><th>{list === 'out' ? 'Time left' : 'Result'}</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
				<tbody>
					{#each shown as r (key(r))}
						{@const t = list === 'out' ? timeLeft(r) : result(r)}
						<tr class="rrow" class:ropen={openKey === key(r)} tabindex="0" onclick={() => show(r)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(r); } }}>
							<td data-label="Borrower"><ReportWho id={r.borrower.id} name={r.borrower.name} photo={r.borrower.photo} sub={borrowerSub(r)} equipment={r.items} /></td>
							<td data-label="Due">{formatDate(r.dueAt)}</td>
							<td data-label={list === 'out' ? 'Time left' : 'Result'} class="font-semibold {t.tone}">{t.text}</td>
							<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<div class="rfoot">
				<span>Showing {(Math.min(page, pages) - 1) * PER + 1}–{(Math.min(page, pages) - 1) * PER + shown.length} of {rows.length} · {list === 'out' ? 'overdue first' : 'past incidents stay here after the items come back'} · click a row for the full details</span>
				{#if pages > 1}<Pagination class="rpager" currentPage={Math.min(page, pages)} totalPages={pages} totalItems={rows.length} itemsPerPage={PER} onPageChange={(p) => (page = p)} />{/if}
			</div>
		{/if}
	</div>
</div>

<ReportPanel {detail} onclose={() => { detail = null; openKey = null; }} />
