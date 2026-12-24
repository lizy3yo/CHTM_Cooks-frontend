<script lang="ts">
	/**
	 * Physical counts (count sheets) on the shared inventory page.
	 *
	 * 1. The custodian opens a sheet (optionally one storage location or
	 *    category), prints it or fills it in on the phone, and submits.
	 * 2. Nothing changes until someone approves it. Approval writes each
	 *    difference to the stock ledger; rejecting leaves stock as it is.
	 */
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import {
		stockCountsAPI,
		type InventoryItem,
		type StockCount,
		type StockCountSummary
	} from '$lib/api/inventory';
	import { toastStore } from '$lib/stores/toast';
	import { confirmStore } from '$lib/stores/confirm';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import { Plus, Search, ChevronRight, ClipboardList, Clock, Check, X } from 'lucide-svelte';
	import '$lib/styles/redesign.css';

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

	const STATUS: Record<string, { label: string; tone: string }> = {
		submitted: { label: 'Waiting for approval', tone: 't-amber' },
		approved: { label: 'Approved', tone: 't-green' },
		rejected: { label: 'Rejected', tone: 't-gray' }
	};
	const thisYear = new Date().getFullYear();
	const short = (iso: string | null) => formatDate(iso).replace(`, ${thisYear}`, '');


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
		return parts.join(' · ') || 'All equipment';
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

<div>
	{#if view !== 'sheet'}
		<div class="tools" style="justify-content:space-between;align-items:center">
			<span class="s" style="margin:0">Count what is really on the shelves. Differences change the inventory only after approval.</span>
			{#if canSubmit}
				<button type="button" class="btn primary" onclick={startSheet}><Plus size={16} />Start a count</button>
			{/if}
		</div>
		{#if listLoading && counts.length === 0}
			<div class="tw"><p class="empty">Loading counts…</p></div>
		{:else if counts.length === 0}
			<div class="tw"><p class="empty">{canSubmit ? 'No counts yet. Start a count to check the shelves against the system.' : 'No counts yet. Counts submitted by the custodian appear here for review.'}</p></div>
		{:else}
			<div class="tw">
				<table>
					<colgroup><col style="width:40%" /><col style="width:18%" /><col style="width:22%" /><col style="width:18%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Count</th><th>Counted</th><th>Differences</th><th>Status</th><th></th></tr></thead>
					<tbody>
						{#each counts as c (c.id)}
							<tr class="r" tabindex="0" onclick={() => openDetail(c.id)} onkeydown={(e) => { if (e.key === 'Enter') openDetail(c.id); }}>
								<td data-l="Count"><span class="b">{c.reference} · {c.scopeLabel || 'All equipment'}</span><span class="s">{c.countedBy ?? '—'} · {short(c.submittedAt)}</span></td>
								<td data-l="Counted">{c.itemCount ?? 0} equipment</td>
								<td data-l="Differences">
									{#if c.differenceCount}
										<span class="b {(c.netDifference ?? 0) < 0 ? 'c-red' : 'c-green'}">{c.differenceCount}{#if c.netDifference}{' '}({c.netDifference > 0 ? '+' : '−'}{Math.abs(c.netDifference)} pieces){/if}</span>
									{:else}0{/if}
								</td>
								<td data-l="Status"><span class="badge {STATUS[c.status]?.tone}">{STATUS[c.status]?.label ?? c.status}</span></td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				<div class="foot"><span>{counts.length} {counts.length === 1 ? 'count' : 'counts'} · click a row for the full details</span></div>
			</div>
		{/if}
	{:else}
		<div class="top" style="margin-bottom:14px">
			<div>
				<button type="button" class="link" onclick={() => (view = 'list')}>← Back to counts</button>
				<h2 style="margin:6px 0 0;font-size:18px;font-weight:700">New count</h2>
				<p class="sub">Count what is really on the shelves. Differences change the inventory only after approval.</p>
			</div>
		</div>
		<div class="tools">
			<select bind:value={sheetLocation} aria-label="Location">
				<option value="">All locations</option>
				{#each locations as l (l)}<option value={l}>{l}</option>{/each}
				<option value="__none">No location set</option>
			</select>
			<select bind:value={sheetCategory} aria-label="Category">
				<option value="">All categories</option>
				{#each categories as c (c)}<option value={c}>{c}</option>{/each}
			</select>
			<label class="search"><Search size={16} /><input type="search" bind:value={sheetSearch} placeholder="Find equipment" aria-label="Find equipment" /></label>
			<button type="button" class="btn" onclick={printSheet}>Print blank sheet</button>
		</div>
		<div class="tw">
			<table>
				<colgroup><col style="width:42%" /><col style="width:14%" /><col style="width:16%" /><col style="width:28%" /></colgroup>
				<thead><tr><th>Equipment</th><th>Expected</th><th>Counted</th><th>Why different</th></tr></thead>
				<tbody>
					{#each sheetItems as i (i.id)}
						{@const value = counted[i.id] ?? ''}
						{@const diff = value === '' ? 0 : Math.floor(Number(value)) - shelfOf(i)}
						<tr>
							<td data-l="Equipment">
								<div class="who">
									<EquipmentPhoto name={i.name} picture={i.picture} size={32} itemId={i.id} />
									<div><span class="b">{i.name}</span><span class="s">{[i.specification, i.location].filter(Boolean).join(' · ') || '—'}</span></div>
								</div>
							</td>
							<td data-l="Expected">{shelfOf(i)}</td>
							<td data-l="Counted">
								<span class="sheet-in">
									<input type="number" min="0" inputmode="numeric" aria-label="Counted for {i.name}" value={value} oninput={(e) => (counted = { ...counted, [i.id]: e.currentTarget.value })} style="width:70px;{diff !== 0 ? 'border-color:#f59e0b' : ''}" />
									{#if value !== '' && diff !== 0}<span class="b {diff > 0 ? 'c-green' : 'c-red'}">{diff > 0 ? '+' : '−'}{Math.abs(diff)}</span>{/if}
								</span>
							</td>
							<td data-l="Why different">
								{#if value !== '' && diff !== 0}
									<input type="text" maxlength="255" placeholder="Required" aria-label="Reason for {i.name}" value={reasons[i.id] ?? ''} oninput={(e) => (reasons = { ...reasons, [i.id]: e.currentTarget.value })} style="width:100%;{(reasons[i.id] ?? '').trim() ? '' : 'border-color:#f59e0b'}" />
								{:else}<span class="s">—</span>{/if}
							</td>
						</tr>
					{:else}
						<tr><td colspan="4"><p class="empty">No equipment match.</p></td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<label class="sheet-note">Note <span class="s" style="display:inline">(optional)</span>
			<textarea rows="2" bind:value={sheetNotes} placeholder="e.g. counted with the lab assistant"></textarea>
		</label>
		<div class="sheet-bar">
			<span class="s" style="margin:0">{countedLines.length} counted · {differences.length} {differences.length === 1 ? 'difference' : 'differences'}{#if missingReasons.length > 0}<span class="c-red"> · {missingReasons.length} {missingReasons.length === 1 ? 'needs' : 'need'} a reason</span>{/if}</span>
			<button type="button" class="btn primary" onclick={submitSheet} disabled={submitting || countedLines.length === 0}>{submitting ? 'Submitting…' : 'Submit for approval'}</button>
		</div>
	{/if}

	<SidePanel
		open={view === 'detail'}
		title={detail ? `${detail.reference} · ${detail.scopeLabel || 'All equipment'}` : 'Count'}
		tone={detail?.status === 'submitted' ? 'amber' : detail?.status === 'approved' ? 'green' : 'gray'}
		onclose={() => (view = 'list')}
	>
		{#snippet media()}<span class="picon"><ClipboardList size={24} /></span>{/snippet}
		{#snippet subtitle()}{#if detail}Counted by {detail.countedBy ?? '—'} · {short(detail.submittedAt)}{/if}{/snippet}
		{#snippet badges()}{#if detail}<span class="badge {STATUS[detail.status]?.tone}">{STATUS[detail.status]?.label}</span>{/if}{/snippet}
		{#if detailLoading || !detail}
			<p class="pnote" style="margin-top:16px">Loading…</p>
		{:else}
			{@const diffs = detail.lines.filter((l) => l.difference !== 0)}
			{@const short_ = diffs.filter((l) => l.difference < 0).reduce((a, l) => a + l.difference, 0)}
			<div class="mtiles ptiles">
				<div class="mtile" style="--tc:#2563eb"><span><i></i>Equipment counted</span><b>{detail.lines.length}</b></div>
				<div class="mtile" style="--tc:{diffs.length ? '#dc2626' : '#059669'}"><span><i></i>Differences</span><b>{diffs.length}</b></div>
				<div class="mtile" style="--tc:{short_ ? '#dc2626' : '#059669'}"><span><i></i>Pieces short</span><b>{short_ ? `−${Math.abs(short_)}` : 0}</b></div>
			</div>
			<section>
				<h4>Differences</h4>
				{#if diffs.length}
					<ul class="plines">
						{#each diffs as l (l.id)}
							{@const it = items.find((x) => String(x.id) === String(l.itemId))}
							<li>
								<span class="eqi">
									<EquipmentPhoto name={l.itemName} picture={it?.picture} size={32} itemId={l.itemId} />
									<span class="eqt"><span class="eqn">{l.itemName}</span><small>{l.expected} expected · {l.counted} counted{l.applied !== null && l.applied !== l.difference ? ` · applied ${l.applied > 0 ? '+' : ''}${l.applied}` : ''}</small></span>
								</span>
								<span class="b {l.difference < 0 ? 'c-red' : 'c-green'}">{l.difference > 0 ? '+' : '−'}{Math.abs(l.difference)}</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="pnote">Every counted piece of equipment matched the records.</p>
				{/if}
			</section>
			{#if diffs.some((l) => l.reason) || detail.notes}
				<section>
					<h4>Reasons</h4>
					{#if detail.notes}<p class="pnote">“{detail.notes}”</p>{/if}
					{#each diffs.filter((l) => l.reason) as l (l.id)}<p class="pnote"><b>{l.itemName}:</b> {l.reason}</p>{/each}
				</section>
			{/if}
			<section>
				<h4>History</h4>
				<ol class="tl">
					<li style="--tc:#2563eb"><span class="tld"><ClipboardList size={13} /></span><div><b>Counted by {detail.countedBy ?? '—'}</b><small>{formatDateTime(detail.submittedAt)}</small></div></li>
					{#if detail.status === 'submitted'}
						<li style="--tc:#d97706"><span class="tld"><Clock size={13} /></span><div><b>Waiting for approval</b><small>Counts change only after approval</small></div></li>
					{:else}
						<li style="--tc:{detail.status === 'approved' ? '#059669' : '#6b7280'}"><span class="tld">{#if detail.status === 'approved'}<Check size={13} />{:else}<X size={13} />{/if}</span><div><b>{detail.status === 'approved' ? 'Approved and counts updated' : 'Rejected, nothing changed'}</b><small>By {detail.reviewedBy ?? '—'} · {formatDateTime(detail.reviewedAt)}{detail.reviewNote ? ` · “${detail.reviewNote}”` : ''}</small></div></li>
					{/if}
				</ol>
			</section>
			{#if detail.status === 'submitted' && canApprove}
				<section>
					<h4>Note</h4>
					<input type="text" maxlength="500" bind:value={reviewNote} placeholder="Required to reject" aria-label="Review note" style="width:100%" />
				</section>
			{:else if detail.status === 'submitted'}
				<p class="pnote" style="margin-top:12px">Waiting for the custodian, superadmin or admin to approve.</p>
			{/if}
		{/if}
		{#snippet footer()}
			{#if detail && detail.status === 'submitted' && canApprove}
				<button type="button" class="btn primary" onclick={approve} disabled={reviewing}>{reviewing ? 'Saving…' : 'Approve and update counts'}</button>
				<button type="button" class="btn danger" onclick={reject} disabled={reviewing}>Reject</button>
			{:else}
				<button type="button" class="btn" onclick={() => (view = 'list')}>Close</button>
			{/if}
		{/snippet}
	</SidePanel>
</div>

<style>
	.sheet-in { display: inline-flex; align-items: center; gap: 8px; }
	.sheet-note { display: flex; flex-direction: column; gap: 5px; margin-top: 14px; font-size: 13px; font-weight: 600; color: var(--text2); }
	.sheet-note textarea { font: inherit; font-size: 13px; font-weight: 400; border: 1px solid var(--line2); border-radius: 10px; padding: 9px 12px; background: var(--card); color: var(--text); resize: vertical; }
	.sheet-bar { position: sticky; bottom: 0; margin-top: 14px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 12px 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); box-shadow: 0 -6px 20px rgba(16, 24, 40, 0.08); }
	.sheet-in input, td input[type='text'] { font: inherit; font-size: 13px; border: 1px solid var(--line2); border-radius: 10px; padding: 7px 10px; background: var(--card); color: var(--text); min-height: 34px; }
</style>
