<script lang="ts">
	/**
	 * Borrowing → All borrowing: every request and desk walk-in in the period,
	 * one row each, with who approved it, who handed it over, when it was due
	 * and who checked it back in. Click a row for its full timeline.
	 */
	import { untrack } from 'svelte';
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import ReportWho from './ReportWho.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { statusBadge, statusLabel } from '$lib/utils/statusDisplay';
	import { downloadCsv } from '$lib/utils/csv';
	import { toastStore } from '$lib/stores/toast';
	import { fetchReportTable, reportTableUrl, type RegisterDrill, type RegisterFocus, type RegisterReport, type RegisterRow, type ReportScope } from '$lib/api/reportTables';
	import { reportTable, itemLine, plural } from './reportTable.svelte';
	import ReportPanel, { type PanelDetail } from './ReportPanel.svelte';
	import { registerDetail } from './registerDetail';
	import FocusNote from './FocusNote.svelte';
	import { Search, Download, ChevronRight } from 'lucide-svelte';

	interface Props {
		scope: ReportScope;
		refreshKey?: unknown;
		/** For download file names, e.g. "2026-10-01-to-2026-10-31". */
		rangeSlug: string;
		/** Set by a clicked summary card (here or on Overview): the rows behind it. */
		focus?: RegisterFocus;
		/** A card on this page asked for only requests (Overview's "Requests" card). */
		requestsOnly?: boolean;
		/** "Overdue right now" counts every borrowing, so it opens Out and overdue. */
		onOverdue?: () => void;
		/** A clicked Overview chart row or cell: only the requests behind it. */
		drill?: RegisterDrill | null;
	}
	let { scope, refreshKey = null, rangeSlug, focus = $bindable(''), requestsOnly = false, onOverdue, drill = $bindable(null) }: Props = $props();

	let searchInput = $state('');
	let search = $state('');
	let status = $state(untrack(() => drill?.status) ?? 'all');
	// Read once: a card elsewhere opened this list with only requests showing.
	let kind = $state(untrack(() => requestsOnly || !!drill) ? 'request' : 'all');
	let sort = $state('newest');
	let page = $state(1);
	let open = $state<string | null>(null);
	let detail = $state.raw<PanelDetail | null>(null);
	function show(r: RegisterRow) {
		open = rowKey(r);
		detail = registerDetail(r);
	}
	function closePanel() {
		detail = null;
		open = null;
	}

	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	function onSearch(v: string) {
		searchInput = v;
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			search = v.trim();
			page = 1;
		}, 300);
	}

	const params = $derived({
		search, status, kind, sort, page, per_page: 10,
		...(focus ? { focus } : {}),
		...(drill?.dayFrom ? { day_from: drill.dayFrom, day_to: drill.dayTo ?? drill.dayFrom } : {}),
		...(drill?.dow ? { dow: drill.dow, hour: drill.hour } : {})
	});
	function clearDrill() {
		drill = null;
		status = 'all';
		kind = 'all';
		page = 1;
	}

	const FOCUS_LABEL: Record<Exclude<RegisterFocus, ''>, string> = {
		borrowed: 'borrowings that were handed over',
		returned: 'requests that came back',
		missing: 'borrowings with missing pieces'
	};
	/** A card click shows its rows; clicking the same card again shows everything. */
	function pick(f: RegisterFocus) {
		focus = focus === f ? '' : f;
		// The rows must add up to the card, so other filters step aside.
		if (focus) {
			drill = null;
			kind = 'all';
			status = 'all';
		}
		page = 1;
	}
	function requestsCard() {
		kind = kind === 'request' && !focus && !drill ? 'all' : 'request';
		focus = '';
		drill = null;
		status = 'all';
		page = 1;
	}
	const report = reportTable<RegisterReport>(() => reportTableUrl('register', scope, params), () => refreshKey);
	const data = $derived(report.data);
	const s = $derived(data?.summary);

	const STATUS_FILTERS = [
		['all', 'All statuses'],
		['pending_instructor', 'Under Review'],
		['approved_instructor', 'Being Prepared'],
		['ready_for_pickup', 'Ready for Pickup'],
		['borrowed', 'Borrowed'],
		['overdue', 'Overdue'],
		['pending_return', 'Return Pending Check'],
		['returned', 'Returned'],
		['missing', 'Missing'],
		['resolved', 'Resolved'],
		['rejected', 'Declined'],
		['cancelled', 'Cancelled'],
		['expired', 'Expired']
	];

	const rowKey = (r: RegisterRow) => `${r.kind}-${r.id}`;
	const lost = (r: RegisterRow) => r.items.reduce((n, i) => n + i.damaged + i.missing, 0);

	let downloading = $state(false);
	async function download() {
		downloading = true;
		try {
			const all = await fetchReportTable<RegisterReport>(reportTableUrl('register', scope, { ...params, page: 1, per_page: 200 }));
			let rows = all.rows;
			for (let p = 2; p <= all.pages; p++) {
				rows = rows.concat((await fetchReportTable<RegisterReport>(reportTableUrl('register', scope, { ...params, page: p, per_page: 200 }))).rows);
			}
			if (rows.length === 0) return toastStore.info('Nothing to download for this period.');
			downloadCsv(
				`borrowing-register-${rangeSlug}.csv`,
				['Reference', 'Type', 'Requested', 'Borrower', 'Student no.', 'Class', 'Equipment', 'Purpose', 'Approved by', 'Approved on', 'Handed over by', 'Handed over on', 'Due', 'Returned', 'Checked by', 'Days late', 'Damaged or missing', 'Status'],
				rows.map((r) => [
					r.reference,
					r.kind === 'walk_in' ? 'Walk-in' : 'Request',
					formatDateTime(r.requestedAt),
					r.borrower.name,
					r.borrower.number ?? '',
					r.borrower.class ?? '',
					r.items.map(itemLine).join('; '),
					r.purpose ?? '',
					r.steps.approved?.name ?? (r.steps.declined ? `Declined: ${r.steps.declined.name ?? ''}` : ''),
					r.steps.approved ? formatDateTime(r.steps.approved.at) : '',
					r.steps.handedOver?.name ?? '',
					r.steps.handedOver ? formatDateTime(r.steps.handedOver.at) : '',
					formatDateTime(r.dueAt),
					r.returnedAt ? formatDateTime(r.returnedAt) : '',
					r.returnedAt ? (r.steps.checked?.name ?? '') : '',
					r.daysLate ?? '',
					lost(r) || '',
					statusLabel(r.status)
				])
			);
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'Could not download the register.');
		} finally {
			downloading = false;
		}
	}
</script>

<div class="space-y-4">
	<StatBar class="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
		<StatCard label="Requests in this period" value={s?.requests ?? 0} hint={s?.walkIns ? `+ ${plural(s.walkIns, 'desk walk-in')}` : undefined} loading={!s} active={kind === 'request' && !focus && !drill} onclick={requestsCard} title="Show only requests" />
		<StatCard label="Items borrowed" value={s?.unitsBorrowed ?? 0} hint="units" loading={!s} active={focus === 'borrowed'} onclick={() => pick('borrowed')} title="Show the borrowings that were handed over" />
		<StatCard label="Returned on time" value={s?.onTimeRate == null ? '—' : `${s.onTimeRate}%`} hint={s ? `${s.returnedOnTime} of ${s.returned} returns` : undefined} loading={!s} active={focus === 'returned'} onclick={() => pick('returned')} title="Show the requests that came back" />
		<StatCard label="Overdue right now" value={s?.overdueNow ?? 0} tone="critical" hint="past the return date" loading={!s} onclick={onOverdue} title="Open Out and overdue" />
		<StatCard label="Missing items" value={s?.missingUnits ?? 0} tone="critical" hint={s?.missingUnits ? 'not returned' : 'none reported'} loading={!s} active={focus === 'missing'} onclick={() => pick('missing')} title="Show the borrowings with missing pieces" />
	</StatBar>

	{#if focus}<FocusNote label={FOCUS_LABEL[focus]} onclear={() => pick('')} />{:else if drill}<FocusNote label={drill.label} onclear={clearDrill} />{/if}

	<div class="flex flex-col gap-2 lg:flex-row">
		<label class="relative flex-1">
			<span class="sr-only">Search the register</span>
			<Search size={16} class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-600" />
			<input
				type="search"
				value={searchInput}
				oninput={(e) => onSearch(e.currentTarget.value)}
				placeholder="Search by borrower, student no., equipment, staff or REQ number"
				class="min-h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none"
			/>
		</label>
		<div class="grid grid-cols-2 gap-2 sm:flex">
			<select aria-label="Status" bind:value={status} onchange={() => (page = 1)} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm">
				{#each STATUS_FILTERS as [v, l]}<option value={v}>{l}{data?.statusCounts?.[v] && v !== 'all' ? ` (${data.statusCounts[v]})` : ''}</option>{/each}
			</select>
			<select aria-label="Requests or walk-ins" bind:value={kind} onchange={() => (page = 1)} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm">
				<option value="all">Requests and walk-ins</option>
				<option value="request">Requests only</option>
				<option value="walk_in">Walk-ins only</option>
			</select>
			<select aria-label="Sort" bind:value={sort} onchange={() => (page = 1)} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm">
				<option value="newest">Newest first</option>
				<option value="oldest">Oldest first</option>
				<option value="due">By return date</option>
				<option value="borrower">By borrower</option>
			</select>
			<button type="button" onclick={download} disabled={downloading || !data?.total} class="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">
				<Download size={15} />{downloading ? 'Preparing…' : 'Download'}
			</button>
		</div>
	</div>

	<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
		{#if report.error && !data}
			<p class="p-6 text-sm text-rose-700">{report.error}</p>
		{:else if !data}
			<div class="space-y-3 p-5" aria-label="Loading">
				{#each Array(6) as _}<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>{/each}
			</div>
		{:else if data.rows.length === 0}
			<p class="p-8 text-center text-sm text-gray-600">
				{search || status !== 'all' || kind !== 'all' || focus || drill ? 'No borrowing matches. Try another name, number or status.' : 'No borrowing in this period.'}
			</p>
		{:else}
			<table class="rtable" class:opacity-60={report.loading}>
				<colgroup><col style="width:21%" /><col style="width:37%" /><col style="width:22%" /><col style="width:16%" /><col style="width:2.25rem" /></colgroup>
				<thead>
					<tr><th>Request</th><th>Borrower</th><th>Due</th><th>Status</th><th class="rchev"><span class="sr-only">Details</span></th></tr>
				</thead>
				<tbody>
					{#each data.rows as r (rowKey(r))}
						<tr
							class="rrow"
							class:ropen={open === rowKey(r)}
							tabindex="0"
							onclick={() => show(r)}
							onkeydown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									show(r);
								}
							}}
						>
							<td data-label="Request">
								<span class="font-mono text-[13px] font-semibold">{#if r.kind === 'request'}<RecordLink kind="request" id={r.id} label="Open {r.reference}">{r.reference}</RecordLink>{:else}{r.reference}{/if}</span>
								<span class="rsub">{r.kind === 'walk_in' ? 'Walk-in · ' : ''}{formatDate(r.requestedAt)}</span>
							</td>
							<td data-label="Borrower">
								<ReportWho id={r.borrower.id} name={r.borrower.name} photo={r.borrower.photo} sub={[r.borrower.number, r.borrower.class].filter(Boolean).join(' · ') || '—'} equipment={r.items} />
							</td>
							<td data-label="Due">
								{formatDate(r.dueAt)}
								{#if r.status === 'overdue'}<span class="rsub font-semibold text-red-700!">{plural(r.daysLate ?? 0, 'day')} overdue</span>{:else if r.returnedAt && r.daysLate}<span class="rsub text-amber-700!">returned {plural(r.daysLate, 'day')} late</span>{/if}
							</td>
							<td data-label="Status"><span class="inline-block rounded-full px-2 py-0.5 text-xs font-semibold ring-1 {statusBadge(r.status)}">{statusLabel(r.status)}</span></td>
							<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<div class="rfoot">
				<span>Showing {data.rows.length} of {data.total} records{#if s}{" "}({plural(s.requests, 'request')}, {plural(s.walkIns, 'walk-in')}){/if} · click a row for its items and every step</span>
				{#if data.pages > 1}<Pagination class="rpager" currentPage={data.page} totalPages={data.pages} totalItems={data.total} itemsPerPage={data.perPage} onPageChange={(p) => (page = p)} />{/if}
			</div>
		{/if}
	</div>
</div>

<ReportPanel {detail} onclose={closePanel} />
