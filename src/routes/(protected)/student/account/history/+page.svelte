<script lang="ts">
	/**
	 * Student history (preview c_student.js PAGES.st_history + myRows/myPanel).
	 * Every finished request, newest first: returned, replaced, missing,
	 * declined, cancelled or not picked up. "By equipment" lists every piece.
	 * Clicking a row opens the request with where it ended up.
	 */
	import '$lib/styles/redesign.css';
	import { onMount } from 'svelte';
	import { page as navState } from '$app/state';
	import { goto } from '$app/navigation';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { toastStore } from '$lib/stores/toast';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import { openEquipment } from '$lib/stores/details.svelte';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import { shownStatus, statusTone, statusText, panelTone, reqCode, pieces } from '$lib/components/requests/requestModel';
	import { buildRequestTimeline, inspectionUnits } from '$lib/utils/requestTimeline';
	import { sizeLabel } from '$lib/utils/equipmentDisplay';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { statusLabel } from '$lib/utils/statusDisplay';
	import { Search, ClipboardList, ChevronRight, ChevronLeft } from 'lucide-svelte';

	type ViewMode = 'by-request' | 'by-item';

	// Where the student was on this page last time (status, search, layout, page);
	// empty on a fresh load and on the server, so those use the defaults.
	const saved = recallView<{ page: number; search: string; statusFilter: string; viewMode: ViewMode }>();

	/** Every finished status. 'missing' is last so the read without it (the page seed) is a prefix. */
	const FINISHED = ['returned', 'resolved', 'cancelled', 'rejected', 'expired', 'missing'] as BorrowRequestRecord['status'][];

	function statusesFor(filter: string): BorrowRequestRecord['status'][] {
		if (!filter) return FINISHED;
		// Older records stored a student's cancellation as a decline.
		if (filter === 'cancelled') return ['cancelled', 'rejected'];
		return [filter as BorrowRequestRecord['status']];
	}

	const LIMIT = 10;
	function query(filter: string, q: string, p: number, statuses = statusesFor(filter)) {
		return { statuses, search: q || undefined, sortBy: 'createdAt' as const, page: p, limit: LIMIT };
	}

	// First screen from the client cache or the data the server rendered this
	// page with, instead of an empty table.
	const initialFilter = saved.statusFilter ?? '';
	const initialQuery = query(initialFilter, saved.search ?? '', saved.page ?? 1);
	const initialHistory = borrowRequestsAPI.peekCachedList(initialQuery);

	let history = $state<BorrowRequestRecord[]>(initialHistory?.requests ?? []);
	let total = $state(initialHistory?.total ?? 0);
	let page = $state(saved.page ?? 1);
	let search = $state(saved.search ?? '');
	let statusFilter = $state(initialFilter);
	let viewMode = $state<ViewMode>(saved.viewMode ?? 'by-request');
	let loading = $state(!initialHistory);
	let selected = $state<BorrowRequestRecord | null>(null);
	let classLabels = $state<Map<string, string>>(new Map());
	let inFlight = 0;

	rememberView(() => ({ page, search, statusFilter, viewMode }));

	const statusOptions = [
		{ value: '', label: 'Any status' },
		{ value: 'returned', label: statusLabel('returned') },
		{ value: 'resolved', label: statusLabel('resolved') },
		{ value: 'missing', label: statusLabel('missing') },
		{ value: 'rejected', label: statusLabel('rejected') },
		{ value: 'cancelled', label: statusLabel('cancelled') },
		{ value: 'expired', label: statusLabel('expired') }
	];

	async function loadHistory(opts: { forceRefresh?: boolean; silent?: boolean } = {}) {
		const id = ++inFlight;
		if (!opts.silent && history.length === 0) loading = true;
		try {
			const res = await borrowRequestsAPI.list(query(statusFilter, search, page), { forceRefresh: opts.forceRefresh });
			if (id !== inFlight) return;
			history = res.requests;
			total = res.total;
			// A page past the end (after a filter shrank the list) goes back to the last page.
			if (res.requests.length === 0 && page > 1 && res.total > 0) {
				page = Math.max(1, Math.ceil(res.total / LIMIT));
				loadHistory(opts);
			}
		} catch (err) {
			if (id !== inFlight) return;
			console.error('Failed to load history:', err);
			if (!opts.silent) toastStore.error(err instanceof Error ? err.message : 'Could not load your history.', 'History');
		} finally {
			if (id === inFlight) loading = false;
		}
	}

	/** "HME 116 · 2B" for each class the student is in (requests carry only the id). */
	async function loadClassLabels() {
		try {
			const res = await fetch('/api/class-codes/my-classes', { credentials: 'include' });
			if (!res.ok) return;
			const data = await res.json();
			const map = new Map<string, string>();
			for (const c of data.classCodes ?? []) {
				map.set(String(c.id), [c.courseCode, c.section].filter(Boolean).join(' · ') || c.code || '');
			}
			classLabels = map;
		} catch {
			/* the class row is left out */
		}
	}

	// A link to one request (?id=…, from a request number anywhere) opens it.
	let openedFor = '';
	$effect(() => {
		const id = navState.url.searchParams.get('id')?.trim() ?? '';
		if (!id || id === openedFor) return;
		openedFor = id;
		const listed = history.find((r) => String(r.id) === id);
		if (listed) selected = listed;
		else
			borrowRequestsAPI
				.getById(id)
				.then((r) => (selected = r))
				.catch(() => {});
	});

	function closeSelected() {
		selected = null;
		if (!navState.url.searchParams.has('id')) return;
		const url = new URL(navState.url);
		url.searchParams.delete('id');
		openedFor = '';
		void goto(url.pathname + url.search, { replaceState: true, noScroll: true, keepFocus: true });
	}

	onMount(() => {
		loadHistory();
		loadClassLabels();
		const unsub = borrowRequestsAPI.subscribeToChanges(() => loadHistory({ silent: true }));
		return () => {
			unsub();
			clearTimeout(searchTimer);
		};
	});

	let searchTimer: ReturnType<typeof setTimeout>;
	function onSearchInput(value: string) {
		search = value;
		page = 1;
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => loadHistory(), 300);
	}

	// Back to page 1 when the status filter changes (not on open: that would
	// undo a remembered page number).
	onViewChange(
		() => [statusFilter],
		() => {
			page = 1;
			history = [];
			loadHistory();
		}
	);

	const totalPages = $derived(Math.max(1, Math.ceil(total / LIMIT)));
	function goToPage(p: number) {
		if (p < 1 || p > totalPages || p === page) return;
		page = p;
		loadHistory();
	}
	function pageList(cur: number, n: number): (number | '…')[] {
		if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1);
		const out: (number | '…')[] = [1];
		if (cur > 3) out.push('…');
		for (let p = Math.max(2, cur - 1); p <= Math.min(n - 1, cur + 1); p++) out.push(p);
		if (cur < n - 2) out.push('…');
		out.push(n);
		return out;
	}

	/** Every piece of every request on this page, for "By equipment". */
	const itemRows = $derived(history.flatMap((r) => r.items.map((line, k) => ({ r, line, key: `${r.id}-${line.itemId}-${k}` }))));

	// ── Words ──────────────────────────────────────────────────────────────
	const filtersOn = $derived(!!search || !!statusFilter);

	/** "replace by Dec 23" when the request still owes equipment. */
	function owedBy(r: BorrowRequestRecord): string | null {
		if (r.status !== 'missing') return null;
		const due = r.items.map((i) => i.inspection?.dueDate).filter(Boolean).sort()[0];
		return due ? `replace by ${formatDate(due).replace(/, \d{4}$/, '')}` : 'replace it';
	}

	function lineText(r: BorrowRequestRecord, line: BorrowRequestRecord['items'][number]): { text: string; red: boolean } {
		const st = shownStatus(r);
		if (!line.inspection) {
			if (st === 'returned' || st === 'resolved') return { text: 'Returned', red: false };
			return { text: 'Not borrowed', red: false };
		}
		const u = inspectionUnits(line);
		const bad = [u.missing ? `${u.missing} missing` : '', u.damaged ? `${u.damaged} damaged` : ''].filter(Boolean).join(', ');
		if (!bad) return { text: 'Returned in good condition', red: false };
		if (st === 'missing') {
			const due = line.inspection.dueDate ? ` · replace by ${formatDate(line.inspection.dueDate)}` : ' · replace it';
			return { text: bad + due, red: true };
		}
		return { text: `${bad} · you replaced it`, red: false };
	}

	function noteFor(r: BorrowRequestRecord): string {
		const st = shownStatus(r);
		if (st === 'returned') {
			const issue = r.items.some((i) => i.inspection && i.inspection.status !== 'good');
			return issue ? 'Returned. The custodian noted a problem with some pieces.' : 'Returned in good condition. Thank you!';
		}
		if (st === 'resolved') return 'You replaced the missing or damaged equipment. This request is closed.';
		if (st === 'missing') {
			const due = owedBy(r);
			return `Replace the missing equipment${due && due !== 'replace it' ? ` ${due.replace('replace ', '')}` : ''} to borrow again. Missing or damaged equipment can lead to disciplinary action.`;
		}
		if (st === 'rejected') {
			return canAppeal(r)
				? 'Your instructor declined this request. You can appeal once, before the borrow date, from Request equipment.'
				: 'Your instructor declined this request.';
		}
		if (st === 'cancelled') return 'You cancelled this request.';
		if (st === 'expired') return 'Nobody picked this up on the booked day, so it was closed.';
		return '';
	}

	function canAppeal(r: BorrowRequestRecord): boolean {
		return shownStatus(r) === 'rejected' && (r.appealCount ?? 0) === 0 && new Date(r.borrowDate).getTime() > Date.now();
	}

	function when(r: BorrowRequestRecord): string {
		const a = formatDate(r.borrowDate);
		const b = formatDate(r.returnDate);
		return !r.returnDate || a === b ? `${a} · 8:00 AM – 5:00 PM` : `${a} to ${b}`;
	}

	const stepClass = (s: string) => (s === 'complete' ? 'done' : s === 'current' ? 'now' : s === 'upcoming' ? 'todo' : 'bad');

	const selSt = $derived(selected ? shownStatus(selected) : '');
	const selSteps = $derived(selected ? buildRequestTimeline(selected, { viewer: 'student' }) : []);
	const selClass = $derived(selected ? classLabels.get(String(selected.classCodeId)) : undefined);
</script>

<svelte:head>
	<title>History - Student Portal</title>
	<meta name="description" content="Every request you finished: returned, replaced, declined, cancelled or not picked up." />
</svelte:head>

{#snippet badge(r: BorrowRequestRecord)}
	{@const st = shownStatus(r)}
	<span class="badge {statusTone(st)}">{statusText(st)}</span>
{/snippet}

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>History</h1>
			<p class="sub">Every finished request: returned, replaced, declined, cancelled or not picked up.</p>
		</div>
	</div>

	<div class="tools">
		<label class="search">
			<Search size={16} />
			<input
				type="search"
				placeholder="Search by purpose or equipment"
				aria-label="Search your history"
				value={search}
				oninput={(e) => onSearchInput(e.currentTarget.value)}
			/>
		</label>
		<select bind:value={statusFilter} aria-label="Status">
			{#each statusOptions as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
		</select>
		<div class="seg tight" role="group" aria-label="Show">
			<button type="button" class:on={viewMode === 'by-request'} aria-pressed={viewMode === 'by-request'} onclick={() => (viewMode = 'by-request')}>By request</button>
			<button type="button" class:on={viewMode === 'by-item'} aria-pressed={viewMode === 'by-item'} onclick={() => (viewMode = 'by-item')}>By equipment</button>
		</div>
	</div>

	<div class="stlist">
		<div class="tw">
			{#if loading && history.length === 0}
				<p class="empty">Loading your history…</p>
			{:else if history.length === 0}
				<p class="empty">
					{filtersOn ? 'Nothing matches. Try another search or status.' : 'No finished requests yet. They show up here once they are returned, declined or cancelled.'}
					{#if filtersOn}<br /><button type="button" class="link" onclick={() => { statusFilter = ''; onSearchInput(''); }}>Clear filters</button>{/if}
				</p>
			{:else if viewMode === 'by-request'}
				<table>
					<colgroup><col style="width:14%" /><col style="width:38%" /><col style="width:26%" /><col style="width:14%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Request</th><th>Equipment</th><th>Purpose</th><th>Status</th><th></th></tr></thead>
					<tbody>
						{#each history as r (r.id)}
							<tr class="r" class:tone-red={r.status === 'missing'} tabindex="0" onclick={() => (selected = r)} onkeydown={(e) => e.key === 'Enter' && (selected = r)}>
								<td data-l="Request"><span class="b mono">{reqCode(r.id)}</span><span class="s">{formatDate(r.borrowDate)}</span></td>
								<td data-l="Equipment">
									<span class="thumbs">
										{#each r.items.slice(0, 3) as line, k (k)}<EquipmentPhoto name={line.name} picture={line.picture} size={30} itemId={line.itemId} />{/each}
									</span>
									<span class="s eqnames">{r.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</span>
								</td>
								<td data-l="Purpose">{r.purpose || '—'}</td>
								<td data-l="Status">
									{@render badge(r)}
									{#if owedBy(r)}<span class="s owed">{owedBy(r)}</span>{/if}
								</td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{:else}
				<table>
					<colgroup><col style="width:32%" /><col style="width:16%" /><col style="width:34%" /><col style="width:14%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Equipment</th><th>Request</th><th>Purpose</th><th>Status</th><th></th></tr></thead>
					<tbody>
						{#each itemRows as row (row.key)}
							<tr class="r" class:tone-red={row.r.status === 'missing'} tabindex="0" onclick={() => (selected = row.r)} onkeydown={(e) => e.key === 'Enter' && (selected = row.r)}>
								<td data-l="Equipment">
									<div class="who">
										<EquipmentPhoto name={row.line.name} picture={row.line.picture} size={40} itemId={row.line.itemId} />
										<div><span class="b">{row.line.name}</span><span class="s">× {row.line.quantity}</span></div>
									</div>
								</td>
								<td data-l="Request"><span class="b mono">{reqCode(row.r.id)}</span><span class="s">{formatDate(row.r.borrowDate)}</span></td>
								<td data-l="Purpose">{row.r.purpose || '—'}</td>
								<td data-l="Status">{@render badge(row.r)}</td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
			{#if history.length}
				<div class="foot">
					<span>Showing {(page - 1) * LIMIT + 1}–{(page - 1) * LIMIT + history.length} of {total} {total === 1 ? 'request' : 'requests'} · click a row for the full details</span>
					{#if totalPages > 1}
						<span class="pages">
							<button type="button" disabled={page < 2} aria-label="Previous page" onclick={() => goToPage(page - 1)}><ChevronLeft size={14} /></button>
							{#each pageList(page, totalPages) as p, i (i)}
								{#if p === '…'}<span class="gap">…</span>{:else}<button type="button" class={p === page ? 'on' : ''} onclick={() => goToPage(p)}>{p}</button>{/if}
							{/each}
							<button type="button" disabled={page >= totalPages} aria-label="Next page" onclick={() => goToPage(page + 1)}><ChevronRight size={14} /></button>
						</span>
					{/if}
				</div>
			{/if}
		</div>
	</div>
</div>

<SidePanel open={!!selected} title={selected ? reqCode(selected.id) : ''} tone={panelTone(selSt)} onclose={closeSelected} label="Request details">
	{#snippet media()}<span class="picon"><ClipboardList size={22} /></span>{/snippet}
	{#snippet subtitle()}{selected ? when(selected) : ''}{/snippet}
	{#snippet badges()}{#if selected}{@render badge(selected)}{/if}{/snippet}

	{#if selected}
		<section>
			<h4>Where it is now</h4>
			<ol class="steps">
				{#each selSteps as s, k (k)}
					<li class={stepClass(s.state)}>
						<span class="sd"></span>
						<div>
							<b>{s.label}</b>
							<span>{s.actor ?? (s.state === 'upcoming' ? 'Not yet' : '')}{s.note ? `${s.actor ? ' · ' : ''}${s.note}` : ''}</span>
							{#if s.at}<small>{formatDateTime(s.at)}</small>{/if}
						</div>
					</li>
				{/each}
			</ol>
			{#if noteFor(selected)}<p class="pnote">{noteFor(selected)}</p>{/if}
		</section>

		<section>
			<h4>Equipment · {pieces(selected)} {pieces(selected) === 1 ? 'piece' : 'pieces'}</h4>
			{#each selected.items as line, k (k)}
				{@const lt = lineText(selected, line)}
				<button type="button" class="pickrow still eqlink" onclick={() => openEquipment(line.itemId)} aria-label="See the details of {line.name}">
					<EquipmentPhoto name={line.name} picture={line.picture} size={36} itemId={line.itemId} />
					<div class="pkt"><b>{line.name}</b><small class:c-red={lt.red}>{[sizeLabel(line.specification), lt.text].filter(Boolean).join(' · ')}</small></div>
					<b class="pkq">× {line.quantity}</b>
					<ChevronRight size={16} class="text-gray-400" />
				</button>
			{/each}
		</section>

		<section>
			<h4>Request</h4>
			<dl class="pfacts">
				{#if selClass}<div><dt>Class</dt><dd>{selClass}</dd></div>{/if}
				<div><dt>Instructor</dt><dd>{selected.instructor?.fullName ?? '—'}</dd></div>
				<div><dt>Purpose</dt><dd>{selected.purpose || '—'}</dd></div>
				<div><dt>Used</dt><dd>{selected.usageLocation === 'outdoor' ? 'Outside school' : 'In school'}</dd></div>
				<div><dt>Sent on</dt><dd>{formatDateTime(selected.createdAt)}</dd></div>
			</dl>
		</section>
	{/if}

	{#snippet footer()}
		{#if selected && canAppeal(selected)}
			<a class="btn primary" href="/student/request">Appeal from Request equipment</a>
		{/if}
	{/snippet}
</SidePanel>

<style>
	/* the segmented switch (preview .seg / .seg.tight) */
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
	.thumbs {
		display: inline-flex;
		vertical-align: middle;
		margin-right: 8px;
	}
	.thumbs > :global(*) {
		margin-left: -8px;
		border: 2px solid var(--card) !important;
		border-radius: 8px !important;
	}
	.thumbs > :global(*:first-child) {
		margin-left: 0;
	}
	.eqnames {
		display: inline;
	}
	.owed {
		display: block;
		color: #dc2626;
		margin-top: 4px;
	}
	:global(html.dark) .owed {
		color: #fca5a5;
	}
	.pickrow.still {
		cursor: default;
	}
	.pkt {
		min-width: 0;
	}
	.pkq {
		margin-left: auto;
		flex-shrink: 0;
	}
	.c-red {
		color: #dc2626 !important;
	}
	:global(html.dark) .c-red {
		color: #fca5a5 !important;
	}

	/* phone cards: code and status on top, equipment and purpose below */
	@media (max-width: 900px) {
		.stlist :global(tr.r) {
			grid-template-columns: 1fr auto;
			padding: 12px 34px 12px 0;
		}
		.stlist :global(td[data-l='Request']) {
			grid-column: 1;
			order: 1;
		}
		.stlist :global(td[data-l='Status']) {
			grid-column: 2;
			order: 2;
			align-self: start;
			padding-top: 6px;
			text-align: right;
		}
		.stlist :global(td[data-l='Equipment']) {
			grid-column: 1 / -1;
			order: 3;
		}
		.stlist :global(td[data-l='Purpose']) {
			grid-column: 1 / -1;
			order: 4;
		}
		.stlist :global(td[data-l='Equipment'] .who) {
			margin: 0;
		}
		.stlist :global(td[data-l='Status']::before),
		.stlist :global(td[data-l='Equipment']::before) {
			display: none !important;
		}
		.eqnames {
			display: block;
			margin-top: 4px;
		}
	}
	@media (max-width: 599px) {
		.tools .search {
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
			padding: 8px 4px;
			white-space: nowrap;
			font-size: 12.5px;
		}
	}
</style>
