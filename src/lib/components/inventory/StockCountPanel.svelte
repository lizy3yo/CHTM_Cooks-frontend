<script lang="ts">
	/**
	 * Physical counts (count sheets) on the shared inventory page.
	 *
	 * 1. The custodian opens a sheet (optionally one storage location or
	 *    category), prints it or fills it in on the phone, and submits.
	 * 2. Nothing changes until someone approves it. Approval writes each
	 *    difference to the stock ledger; rejecting leaves stock as it is.
	 */
	import {
		stockCountsAPI,
		type InventoryItem,
		type StockCount,
		type StockCountSummary
	} from '$lib/api/inventory';
	import { toastStore } from '$lib/stores/toast';
	import { confirmStore } from '$lib/stores/confirm';

	interface Props {
		items: InventoryItem[];
		/** Custodian, superadmin: may submit counts. */
		canSubmit: boolean;
		/** Custodian, superadmin, admin: may approve or reject. */
		canApprove: boolean;
		/** Called after an approval changed stock, so the page reloads items. */
		onStockChanged?: () => void;
	}

	let { items, canSubmit, canApprove, onStockChanged }: Props = $props();

	type View = 'list' | 'sheet' | 'detail';
	let view = $state<View>('list');

	// ── List ───────────────────────────────────────────────────────────────
	let counts = $state<StockCountSummary[]>([]);
	let listLoading = $state(true);

	async function loadCounts() {
		listLoading = true;
		try {
			counts = (await stockCountsAPI.list()).counts;
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not load counts.');
		} finally {
			listLoading = false;
		}
	}
	$effect(() => {
		void loadCounts();
	});

	const STATUS: Record<string, { label: string; cls: string }> = {
		submitted: { label: 'Waiting for approval', cls: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
		approved: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
		rejected: { label: 'Rejected', cls: 'bg-gray-100 text-gray-700 ring-gray-500/20' }
	};

	function when(iso: string | null): string {
		return iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
	}

	// ── Sheet ──────────────────────────────────────────────────────────────
	let sheetLocation = $state('');
	let sheetCategory = $state('');
	let sheetSearch = $state('');
	let sheetNotes = $state('');
	/** itemId → what was counted ('' = not counted yet) */
	let counted = $state<Record<string, string>>({});
	let reasons = $state<Record<string, string>>({});
	let submitting = $state(false);

	const activeItems = $derived(items.filter((i) => !i.archived));
	const locations = $derived([...new Set(activeItems.map((i) => i.location).filter((l): l is string => !!l))].sort());
	const categories = $derived([...new Set(activeItems.map((i) => i.category).filter(Boolean))].sort());
	const shelfOf = (i: InventoryItem) => Math.max(0, i.quantity ?? 0) + Math.max(0, i.donations ?? 0);

	const sheetItems = $derived(
		activeItems
			.filter((i) => !sheetLocation || (sheetLocation === '__none' ? !i.location : i.location === sheetLocation))
			.filter((i) => !sheetCategory || i.category === sheetCategory)
			.filter((i) => !sheetSearch.trim() || `${i.name} ${i.specification ?? ''} ${i.itemCode ?? ''}`.toLowerCase().includes(sheetSearch.trim().toLowerCase()))
			.sort((a, b) => (a.location || '~').localeCompare(b.location || '~') || a.name.localeCompare(b.name))
	);
	const countedLines = $derived(
		activeItems
			.filter((i) => (counted[i.id] ?? '') !== '')
			.map((i) => ({ item: i, counted: Math.max(0, Math.floor(Number(counted[i.id]))), expected: shelfOf(i) }))
	);
	const differences = $derived(countedLines.filter((l) => l.counted !== l.expected));
	const missingReasons = $derived(differences.filter((l) => !(reasons[l.item.id] ?? '').trim()));

	function startSheet() {
		counted = {};
		reasons = {};
		sheetNotes = '';
		view = 'sheet';
	}

	function scopeLabel(): string {
		const parts = [];
		if (sheetLocation) parts.push(sheetLocation === '__none' ? 'No location set' : sheetLocation);
		if (sheetCategory) parts.push(sheetCategory);
		return parts.join(' · ') || 'All items';
	}

	async function submitSheet() {
		if (countedLines.length === 0) return toastStore.error('Enter the count for at least one item.');
		if (missingReasons.length > 0) return toastStore.error(`Say why the count is different for ${missingReasons[0].item.name}.`);
		const ok = await confirmStore.info(
			`Submit the count of ${countedLines.length} ${countedLines.length === 1 ? 'item' : 'items'}? ${differences.length} ${differences.length === 1 ? 'difference' : 'differences'} will wait for approval. The inventory does not change until then.`,
			'Submit count',
			'Submit'
		);
		if (!ok) return;
		submitting = true;
		try {
			const res = await stockCountsAPI.submit(
				countedLines.map((l) => ({ itemId: l.item.id, counted: l.counted, reason: (reasons[l.item.id] ?? '').trim() || undefined })),
				scopeLabel(),
				sheetNotes.trim() || undefined
			);
			toastStore.success(`Count ${res.reference} submitted for approval.`);
			await loadCounts();
			openDetail(res.id);
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not submit the count.');
		} finally {
			submitting = false;
		}
	}

	function printSheet() {
		const rows = sheetItems
			.map((i) => `<tr><td>${esc(i.location || '')}</td><td>${esc(i.name)}${i.specification ? ' · ' + esc(i.specification) : ''}</td><td>${esc(i.unit || 'pcs')}</td><td class="num">${shelfOf(i)}</td><td class="blank"></td><td class="blank"></td></tr>`)
			.join('');
		const frame = document.createElement('iframe');
		frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
		document.body.appendChild(frame);
		const doc = frame.contentDocument!;
		doc.open();
		doc.write(`<!doctype html><html><head><title>Count sheet</title><style>
			body{font-family:system-ui,Segoe UI,Roboto,sans-serif;margin:24px;color:#111} h1{font-size:18px;margin:0}
			p{font-size:12px;color:#444;margin:4px 0 0} table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}
			th,td{border:1px solid #bbb;padding:6px} th{background:#f3f4f6;text-align:left} .num{text-align:right} .blank{width:90px}
		</style></head><body><h1>Count sheet: ${esc(scopeLabel())}</h1>
		<p>Counted by: ____________________ &nbsp; Date: ______________</p>
		<p>Write what is actually on the shelf. Explain any difference in the last column.</p>
		<table><thead><tr><th>Location</th><th>Item</th><th>Unit</th><th class="num">System says</th><th>Counted</th><th>Why different</th></tr></thead><tbody>${rows}</tbody></table></body></html>`);
		doc.close();
		frame.contentWindow?.focus();
		frame.contentWindow?.print();
		setTimeout(() => frame.remove(), 1500);
	}

	function esc(v: unknown): string {
		return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
	}

	// ── Detail ─────────────────────────────────────────────────────────────
	let detail = $state<StockCount | null>(null);
	let detailLoading = $state(false);
	let reviewNote = $state('');
	let reviewing = $state(false);

	async function openDetail(id: string) {
		view = 'detail';
		detailLoading = true;
		reviewNote = '';
		try {
			detail = await stockCountsAPI.get(id);
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not open the count.');
			view = 'list';
		} finally {
			detailLoading = false;
		}
	}

	async function approve() {
		if (!detail) return;
		const diffs = detail.lines.filter((l) => l.difference !== 0).length;
		const ok = await confirmStore.info(
			`Approve ${detail.reference}? ${diffs} ${diffs === 1 ? 'difference' : 'differences'} will be written to the equipment history and the counts will change.`,
			'Approve count',
			'Approve'
		);
		if (!ok) return;
		reviewing = true;
		try {
			detail = await stockCountsAPI.approve(detail.id, reviewNote.trim() || undefined);
			toastStore.success('Count approved. Counts updated.');
			onStockChanged?.();
			void loadCounts();
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not approve the count.');
		} finally {
			reviewing = false;
		}
	}

	async function reject() {
		if (!detail) return;
		if (!reviewNote.trim()) return toastStore.error('Write why the count is rejected, so it can be redone.');
		reviewing = true;
		try {
			detail = await stockCountsAPI.reject(detail.id, reviewNote.trim());
			toastStore.success('Count rejected. Nothing changed.');
			void loadCounts();
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not reject the count.');
		} finally {
			reviewing = false;
		}
	}
</script>

<div class="p-4 sm:p-6">
	{#if view === 'list'}
		<div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div>
				<h2 class="text-base font-semibold text-gray-900">Physical counts</h2>
				<p class="text-sm text-gray-600">Count what is really on the shelves. Differences change the inventory only after approval.</p>
			</div>
			{#if canSubmit}
				<button type="button" onclick={startSheet} class="inline-flex min-h-11 items-center justify-center rounded-lg bg-pink-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-pink-700">
					Start a count
				</button>
			{/if}
		</div>

		{#if listLoading && counts.length === 0}
			<p class="rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500">Loading counts…</p>
		{:else if counts.length === 0}
			<div class="rounded-xl border border-dashed border-gray-300 p-8 text-center">
				<p class="text-sm font-semibold text-gray-900">No counts yet</p>
				<p class="mt-1 text-sm text-gray-600">
					{canSubmit ? 'Start a count to check the shelves against the system.' : 'Counts submitted by the custodian appear here for review.'}
				</p>
			</div>
		{:else}
			<ul class="divide-y divide-gray-100 rounded-xl border border-gray-200">
				{#each counts as c (c.id)}
					<li>
						<button type="button" onclick={() => openDetail(c.id)} class="flex w-full flex-col gap-1 p-4 text-left hover:bg-gray-50 sm:flex-row sm:items-center sm:justify-between">
							<div class="min-w-0">
								<p class="font-semibold text-gray-900">{c.reference} · {c.scopeLabel || 'All items'}</p>
								<p class="text-sm text-gray-600">
									{c.itemCount ?? 0} counted · {c.differenceCount ?? 0} {(c.differenceCount ?? 0) === 1 ? 'difference' : 'differences'}
									{#if (c.netDifference ?? 0) !== 0} ({(c.netDifference ?? 0) > 0 ? '+' : ''}{c.netDifference} units){/if}
								</p>
								<p class="text-xs text-gray-500">By {c.countedBy} · {when(c.submittedAt)}</p>
							</div>
							<span class="inline-flex w-fit shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 {STATUS[c.status]?.cls}">{STATUS[c.status]?.label ?? c.status}</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	{:else if view === 'sheet'}
		<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
			<button type="button" onclick={() => (view = 'list')} class="min-h-10 text-sm font-semibold text-pink-600 hover:text-pink-700">← Back to counts</button>
			<button type="button" onclick={printSheet} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50">Print blank sheet</button>
		</div>
		<h2 class="text-base font-semibold text-gray-900">New count</h2>
		<p class="text-sm text-gray-600">Choose what to count, then enter the number on the shelf. Leave an item empty to skip it.</p>

		<div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
			<select bind:value={sheetLocation} aria-label="Location" class="min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-sm">
				<option value="">All locations</option>
				{#each locations as l}<option value={l}>{l}</option>{/each}
				<option value="__none">No location set</option>
			</select>
			<select bind:value={sheetCategory} aria-label="Category" class="min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-sm">
				<option value="">All categories</option>
				{#each categories as c}<option value={c}>{c}</option>{/each}
			</select>
			<input type="search" bind:value={sheetSearch} placeholder="Find an item" aria-label="Find an item" class="min-h-11 rounded-lg border border-gray-300 px-3 text-sm" />
		</div>

		<ul class="mt-4 divide-y divide-gray-100 rounded-xl border border-gray-200">
			{#each sheetItems as i (i.id)}
				{@const value = counted[i.id] ?? ''}
				{@const diff = value === '' ? 0 : Math.floor(Number(value)) - shelfOf(i)}
				<li class="grid grid-cols-1 gap-2 p-3 sm:grid-cols-[1fr_120px_1fr] sm:items-center sm:gap-4">
					<div class="min-w-0">
						<p class="font-medium text-gray-900">
							{i.name}{#if i.specification}<span class="font-normal text-gray-500"> · {i.specification}</span>{/if}
						</p>
						<p class="text-xs text-gray-500">{i.location || 'No location'} · system says {shelfOf(i)} {i.unit || 'pcs'}</p>
					</div>
					<div class="flex items-center gap-2">
						<input
							type="number"
							min="0"
							inputmode="numeric"
							aria-label="Counted for {i.name}"
							value={value}
							oninput={(e) => (counted = { ...counted, [i.id]: e.currentTarget.value })}
							class="min-h-11 w-full rounded-lg border px-3 text-sm {diff !== 0 ? 'border-amber-400 bg-amber-50' : 'border-gray-300'}"
						/>
						{#if value !== '' && diff !== 0}
							<span class="shrink-0 text-sm font-bold {diff > 0 ? 'text-emerald-700' : 'text-red-700'}">{diff > 0 ? '+' : ''}{diff}</span>
						{/if}
					</div>
					{#if value !== '' && diff !== 0}
						<input
							type="text"
							maxlength="255"
							placeholder="Why different? (required)"
							aria-label="Reason for {i.name}"
							value={reasons[i.id] ?? ''}
							oninput={(e) => (reasons = { ...reasons, [i.id]: e.currentTarget.value })}
							class="min-h-11 rounded-lg border px-3 text-sm {(reasons[i.id] ?? '').trim() ? 'border-gray-300' : 'border-red-300'}"
						/>
					{:else}
						<span class="hidden sm:block"></span>
					{/if}
				</li>
			{:else}
				<li class="p-6 text-center text-sm text-gray-500">No items match.</li>
			{/each}
		</ul>

		<label for="countNotes" class="mt-4 block text-sm font-medium text-gray-700">Notes <span class="font-normal text-gray-400">(optional)</span></label>
		<textarea id="countNotes" rows="2" bind:value={sheetNotes} placeholder="e.g. counted with the lab assistant" class="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"></textarea>

		<!-- Stays in view on long sheets -->
		<div class="sticky bottom-0 mt-4 flex flex-col gap-2 rounded-xl border border-gray-200 bg-white/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
			<p class="text-sm text-gray-700">
				<span class="font-semibold">{countedLines.length}</span> counted ·
				<span class="font-semibold">{differences.length}</span> {differences.length === 1 ? 'difference' : 'differences'}
				{#if missingReasons.length > 0}<span class="text-red-700"> · {missingReasons.length} need a reason</span>{/if}
			</p>
			<button type="button" onclick={submitSheet} disabled={submitting || countedLines.length === 0} class="min-h-11 rounded-lg bg-pink-600 px-5 text-sm font-semibold text-white hover:bg-pink-700 disabled:opacity-50">
				{submitting ? 'Submitting…' : 'Submit for approval'}
			</button>
		</div>
	{:else}
		<button type="button" onclick={() => (view = 'list')} class="mb-4 min-h-10 text-sm font-semibold text-pink-600 hover:text-pink-700">← Back to counts</button>
		{#if detailLoading || !detail}
			<p class="rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500">Loading…</p>
		{:else}
			{@const diffs = detail.lines.filter((l) => l.difference !== 0)}
			<div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
				<div>
					<h2 class="text-base font-semibold text-gray-900">{detail.reference} · {detail.scopeLabel || 'All items'}</h2>
					<p class="text-sm text-gray-600">Counted by {detail.countedBy} · {when(detail.submittedAt)}</p>
					{#if detail.notes}<p class="mt-1 text-sm text-gray-700">“{detail.notes}”</p>{/if}
					{#if detail.reviewedAt}
						<p class="mt-1 text-sm text-gray-600">{detail.status === 'approved' ? 'Approved' : 'Rejected'} by {detail.reviewedBy} · {when(detail.reviewedAt)}{detail.reviewNote ? ` · “${detail.reviewNote}”` : ''}</p>
					{/if}
				</div>
				<span class="inline-flex w-fit rounded-full px-2.5 py-1 text-xs font-semibold ring-1 {STATUS[detail.status]?.cls}">{STATUS[detail.status]?.label}</span>
			</div>

			<p class="mt-4 text-sm font-semibold text-gray-900">{diffs.length} {diffs.length === 1 ? 'difference' : 'differences'} out of {detail.lines.length} counted</p>
			<ul class="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200">
				{#each [...diffs, ...detail.lines.filter((l) => l.difference === 0)] as l (l.id)}
					<li class="flex items-start justify-between gap-3 p-3 {l.difference !== 0 ? 'bg-amber-50/40' : ''}">
						<div class="min-w-0">
							<p class="font-medium text-gray-900">{l.itemName}</p>
							<p class="text-xs text-gray-500">{l.location || 'No location'} · system {l.expected} · counted {l.counted}</p>
							{#if l.reason}<p class="text-sm text-gray-700">{l.reason}</p>{/if}
							{#if l.applied !== null && l.applied !== l.difference}
								<p class="text-xs text-amber-800">Applied {l.applied > 0 ? '+' : ''}{l.applied} (not enough on the shelf to take the full amount).</p>
							{/if}
						</div>
						<span class="shrink-0 text-sm font-bold {l.difference > 0 ? 'text-emerald-700' : l.difference < 0 ? 'text-red-700' : 'text-gray-400'}">
							{l.difference === 0 ? 'Matches' : (l.difference > 0 ? '+' : '') + l.difference}
						</span>
					</li>
				{/each}
			</ul>

			{#if detail.status === 'submitted' && canApprove}
				<div class="mt-4 rounded-xl border border-gray-200 p-4">
					<label for="reviewNote" class="block text-sm font-medium text-gray-700">Note <span class="font-normal text-gray-400">(required to reject)</span></label>
					<input id="reviewNote" type="text" maxlength="500" bind:value={reviewNote} class="mt-1 min-h-11 w-full rounded-lg border border-gray-300 px-3 text-sm" />
					<div class="mt-3 flex flex-wrap justify-end gap-2">
						<button type="button" onclick={reject} disabled={reviewing} class="min-h-11 rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">Reject</button>
						<button type="button" onclick={approve} disabled={reviewing} class="min-h-11 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
							{reviewing ? 'Saving…' : 'Approve and update counts'}
						</button>
					</div>
				</div>
			{:else if detail.status === 'submitted'}
				<p class="mt-4 text-sm text-gray-600">Waiting for the custodian, superadmin or admin to approve.</p>
			{/if}
		{/if}
	{/if}
</div>
