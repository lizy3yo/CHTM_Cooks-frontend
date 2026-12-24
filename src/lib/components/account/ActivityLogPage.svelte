<!--
  ActivityLogPage
  One Activity log for every staff role (preview PAGES.activity): who changed
  what in the inventory and when, plus archived equipment and recently deleted
  records. Everyone can look; only the custodian and superadmin may restore or
  delete forever (the server enforces the same).
-->
<script lang="ts">
	import '$lib/styles/redesign.css';
	import { untrack } from 'svelte';
	import { toastStore } from '$lib/stores/toast';
	import { confirmStore } from '$lib/stores/confirm';
	import { recallView, rememberView } from '$lib/stores/viewMemory.svelte';
	import {
		inventoryActivityLogsAPI,
		archivedItemsAPI,
		deletedItemsAPI,
		type InventoryActivityLogEntry,
		type DeletedItem
	} from '$lib/api/inventoryActivityLogs';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { Search, ChevronLeft, ChevronRight, ChevronRight as Chev, RotateCcw, Trash2 } from 'lucide-svelte';
	import type { AccountRole } from './accountRoles';

	let { role: roleProp }: { role: Exclude<AccountRole, 'student'> } = $props();
	const role = untrack(() => roleProp);
	// Whoever may archive or delete equipment may also bring it back.
	const canChange = role !== 'instructor';

	type Tab = 'log' | 'arch' | 'del';
	const PAGE = 10;
	const LOG_LIMIT = 500;
	const LIST_LIMIT = 200;

	const saved = recallView<{ tab: Tab; q: string; action: string; kind: string; from: string; to: string; cond: string; cat: string; dtype: string; days: string; page: number }>();
	let tab = $state<Tab>(saved.tab ?? 'log');
	let q = $state(saved.q ?? '');
	let action = $state(saved.action ?? '');
	let kind = $state(saved.kind ?? '');
	let from = $state(saved.from ?? '');
	let to = $state(saved.to ?? '');
	let cond = $state(saved.cond ?? '');
	let cat = $state(saved.cat ?? '');
	let dtype = $state(saved.dtype ?? '');
	let days = $state(saved.days ?? '');
	let page = $state(saved.page ?? 1);
	rememberView(() => ({ tab, q, action, kind, from, to, cond, cat, dtype, days, page }));

	const logParams = () => ({
		entityType: (kind || undefined) as 'item' | 'category' | undefined,
		startDate: from || undefined,
		endDate: to ? `${to}T23:59:59` : undefined,
		page: 1,
		limit: LOG_LIMIT
	});
	const seededLogs = inventoryActivityLogsAPI.peekCachedLogs(untrack(logParams));
	const seededArch = archivedItemsAPI.peekArchived({ page: 1, limit: LIST_LIMIT });
	const seededDel = deletedItemsAPI.peekDeleted({ page: 1, limit: LIST_LIMIT });

	let logs = $state<InventoryActivityLogEntry[]>(seededLogs?.activityLogs ?? []);
	let logTotal = $state(seededLogs?.total ?? 0);
	let archived = $state<any[]>(seededArch?.items ?? []);
	let archTotal = $state(seededArch?.total ?? 0);
	let deleted = $state<DeletedItem[]>(seededDel?.items ?? []);
	let delTotal = $state(seededDel?.total ?? 0);
	let loading = $state(!seededLogs);
	let busy = $state(false);

	async function loadLogs(force = false) {
		try {
			const r = await inventoryActivityLogsAPI.getActivityLogs({ ...logParams(), forceRefresh: force });
			logs = r.activityLogs;
			logTotal = r.total;
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not load the activity log.');
		} finally {
			loading = false;
		}
	}
	async function loadArchived(force = false) {
		try {
			const r = await archivedItemsAPI.getArchived({ page: 1, limit: LIST_LIMIT, forceRefresh: force });
			archived = r.items;
			archTotal = r.total;
		} catch {
			/* the tab keeps what it has */
		}
	}
	async function loadDeleted(force = false) {
		try {
			const r = await deletedItemsAPI.getDeleted({ page: 1, limit: LIST_LIMIT, forceRefresh: force });
			deleted = r.items;
			delTotal = r.total;
		} catch {
			/* the tab keeps what it has */
		}
	}
	function refreshAll(force = true) {
		inventoryActivityLogsAPI.invalidateCache();
		void loadLogs(force);
		void loadArchived(force);
		void loadDeleted(force);
	}

	// Filters the server applies: re-read when they change.
	let firstFilterRun = true;
	$effect(() => {
		void [kind, from, to];
		if (firstFilterRun) {
			firstFilterRun = false;
			return;
		}
		page = 1;
		void loadLogs();
	});

	$effect(() => {
		untrack(() => refreshAll(false));
		let timer: ReturnType<typeof setTimeout> | null = null;
		const off = inventoryActivityLogsAPI.subscribeToChanges(() => {
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => refreshAll(true), 250);
		});
		const onVisible = () => document.visibilityState === 'visible' && refreshAll(true);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			off();
			if (timer) clearTimeout(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	// ── wording ──
	// The log stores item_created, category_archived, stock_reconciled and so on.
	const verb = (a: string) => a.replace(/^(item|category|stock)_/, '');
	const ACTION_TEXT: Record<string, string> = {
		created: 'Created',
		updated: 'Updated',
		deleted: 'Deleted',
		archived: 'Archived',
		restored: 'Restored',
		reconciled: 'Count fixed',
		discrepancy: 'Count mismatch'
	};
	const ACTION_TONE: Record<string, string> = { created: 't-green', deleted: 't-red', archived: 't-gray', restored: 't-blue', discrepancy: 't-amber' };
	const actionText = (a: string) => ACTION_TEXT[verb(a)] ?? verb(a).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
	const actionTone = (a: string) => ACTION_TONE[verb(a)] ?? 't-violet';
	const ROLE_TEXT: Record<string, string> = { superadmin: 'Superadmin', admin: 'Admin', custodian: 'Custodian', instructor: 'Instructor', student: 'Student' };
	const roleText = (r?: string) => (r ? (ROLE_TEXT[r] ?? r) : '—');
	const kindText = (t: string) => (t === 'category' ? 'Category' : 'Equipment');
	const FIELD_TEXT: Record<string, string> = { quantity: 'Count', eomCount: 'Count', name: 'Name', category: 'Category', condition: 'Condition', description: 'Description', isRequired: 'Required for classes', is_required: 'Required for classes', location: 'Location', picture: 'Picture', status: 'Status', price: 'Price' };
	const fieldText = (f: string) => FIELD_TEXT[f] ?? f.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
	const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : v === true ? 'Yes' : v === false ? 'No' : typeof v === 'object' ? JSON.stringify(v) : String(v));
	type Change = { field: string; oldValue: any; newValue: any };
	/** Most entries list field changes; a count fix stores { quantityBefore, quantityAfter, … } instead. */
	function changesOf(l: InventoryActivityLogEntry): Change[] {
		const raw = l.changes as unknown;
		if (Array.isArray(raw)) return raw;
		if (!raw || typeof raw !== 'object') return [];
		const o = raw as Record<string, any>;
		const out: Change[] = [];
		if ('quantityBefore' in o || 'quantityAfter' in o) out.push({ field: 'quantity', oldValue: o.quantityBefore, newValue: o.quantityAfter });
		if (o.clearedShortfall) out.push({ field: 'Missing pieces cleared', oldValue: undefined, newValue: o.clearedShortfall });
		return out;
	}
	function changeLine(l: InventoryActivityLogEntry): string {
		const c = changesOf(l);
		if (!c.length) return (l.metadata?.notes as string) || '';
		const first = c[0];
		const line = changeText(first, true);
		return c.length > 1 ? `${line} · ${c.length - 1} more change${c.length > 2 ? 's' : ''}` : line;
	}
	function changeText(c: Change, withField = false): string {
		if (c.field === 'picture') return 'Picture changed';
		const v = c.oldValue === undefined ? show(c.newValue) : `${show(c.oldValue)} → ${show(c.newValue)}`;
		return withField ? `${fieldText(c.field)} ${v}` : v;
	}
	const initials = (n?: string) => (n ?? '').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
	const COND_TONE: Record<string, string> = { good: 't-green', fair: 't-amber', poor: 't-orange', damaged: 't-red' };
	const condText = (c?: string) => (c ? c.charAt(0).toUpperCase() + c.slice(1).toLowerCase() : '—');
	const delName = (d: DeletedItem) => (d.type === 'category' ? d.categoryData?.name : d.itemData?.name) ?? 'Unnamed';
	const daysTone = (n: number) => (n <= 7 ? 't-red' : n <= 15 ? 't-amber' : 't-gray');

	// ── lists ──
	const needle = $derived(q.trim().toLowerCase());
	const shownLogs = $derived(
		logs.filter(
			(l) =>
				(!action || verb(l.action) === action) &&
				(!needle || [l.entityName, l.userName, l.userRole, l.ipAddress].some((v) => (v ?? '').toLowerCase().includes(needle)))
		)
	);
	const categories = $derived([...new Set(archived.map((a) => a.category).filter(Boolean))].sort() as string[]);
	const shownArch = $derived(
		archived.filter(
			(a) =>
				(!cond || (a.condition ?? '').toLowerCase() === cond) &&
				(!cat || a.category === cat) &&
				(!needle || `${a.name ?? ''} ${a.category ?? ''}`.toLowerCase().includes(needle))
		)
	);
	const shownDel = $derived(
		deleted.filter((d) => {
			const left = d.daysRemaining ?? 0;
			if (dtype && d.type !== dtype) return false;
			if (days === 'urgent' && left > 7) return false;
			if (days === 'moderate' && (left <= 7 || left > 15)) return false;
			if (days === 'safe' && left <= 15) return false;
			if (!needle) return true;
			return `${delName(d)} ${d.itemData?.category ?? ''} ${d.deletedByName ?? ''}`.toLowerCase().includes(needle);
		})
	);
	const rows = $derived<any[]>(tab === 'log' ? shownLogs : tab === 'arch' ? shownArch : shownDel);
	const pages = $derived(Math.max(1, Math.ceil(rows.length / PAGE)));
	const paged = $derived(rows.slice((page - 1) * PAGE, page * PAGE));
	$effect(() => {
		if (page > pages) page = pages;
	});
	function pageList(cur: number, total: number): (number | '…')[] {
		if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
		const out: (number | '…')[] = [1];
		if (cur > 3) out.push('…');
		for (let p = Math.max(2, cur - 1); p <= Math.min(total - 1, cur + 1); p++) out.push(p);
		if (cur < total - 2) out.push('…');
		out.push(total);
		return out;
	}
	function setTab(t: Tab) {
		tab = t;
		q = '';
		page = 1;
	}
	const filtersOn = $derived(tab === 'log' ? !!(action || kind || from || to || q) : tab === 'arch' ? !!(cond || cat || q) : !!(dtype || days || q));
	function clearFilters() {
		q = '';
		if (tab === 'log') (action = ''), (kind = ''), (from = ''), (to = '');
		else if (tab === 'arch') (cond = ''), (cat = '');
		else (dtype = ''), (days = '');
	}

	// ── panel + actions ──
	let openLog = $state<InventoryActivityLogEntry | null>(null);
	let openArch = $state<any | null>(null);
	let openDel = $state<DeletedItem | null>(null);

	async function restoreArchived(item: any) {
		if (!(await confirmStore.info(`Put "${item.name}" back in the inventory so it can be borrowed again?`, 'Restore equipment', 'Restore', 'Cancel'))) return;
		busy = true;
		try {
			await archivedItemsAPI.restore(item.id);
			toastStore.success(`"${item.name}" is back in the inventory.`);
			openArch = null;
			refreshAll(true);
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not restore it.');
		} finally {
			busy = false;
		}
	}
	async function restoreDeleted(d: DeletedItem) {
		const name = delName(d);
		if (!(await confirmStore.info(`Bring "${name}" back from recently deleted?`, d.type === 'category' ? 'Restore category' : 'Restore equipment', 'Restore', 'Cancel'))) return;
		busy = true;
		try {
			await deletedItemsAPI.restore(d.id, d.type);
			toastStore.success(`"${name}" is restored.`);
			openDel = null;
			refreshAll(true);
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not restore it.');
		} finally {
			busy = false;
		}
	}
	async function deleteForever(d: DeletedItem) {
		const name = delName(d);
		if (!(await confirmStore.danger(`Delete "${name}" forever? It cannot be brought back.`, 'Delete forever', 'Delete forever', 'Cancel'))) return;
		busy = true;
		try {
			await deletedItemsAPI.permanentlyDelete(d.id, d.type);
			toastStore.success(`"${name}" is deleted for good.`);
			openDel = null;
			refreshAll(true);
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not delete it.');
		} finally {
			busy = false;
		}
	}
</script>

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Activity log</h1>
			<p class="sub">Activity, archived equipment and recently deleted records.</p>
		</div>
	</div>

	<div class="tabs" role="tablist" aria-label="Activity log tabs">
		<button type="button" role="tab" class={tab === 'log' ? 'on' : ''} aria-selected={tab === 'log'} onclick={() => setTab('log')}>Activity<span class="n">{logTotal}</span></button>
		<button type="button" role="tab" class={tab === 'arch' ? 'on' : ''} aria-selected={tab === 'arch'} onclick={() => setTab('arch')}>Archived<span class="n">{archTotal}</span></button>
		<button type="button" role="tab" class={tab === 'del' ? 'on' : ''} aria-selected={tab === 'del'} onclick={() => setTab('del')}>Recently deleted<span class="n">{delTotal}</span></button>
	</div>

	{#if tab === 'del'}<p class="note">Deleted equipment is removed for good after 30 days.</p>{/if}

	<div class="tools">
		<label class="search"><Search size={16} /><input type="search" bind:value={q} oninput={() => (page = 1)} placeholder={tab === 'log' ? 'Search by name or person' : tab === 'arch' ? 'Search archived equipment' : 'Search deleted equipment'} aria-label="Search" /></label>
		{#if tab === 'log'}
			<select bind:value={action} onchange={() => (page = 1)} aria-label="Action">
				<option value="">All actions</option>
				{#each Object.entries(ACTION_TEXT) as [v, t] (v)}<option value={v}>{t}</option>{/each}
			</select>
			<select bind:value={kind} aria-label="Type">
				<option value="">All types</option>
				<option value="item">Equipment</option>
				<option value="category">Categories</option>
			</select>
			<input type="date" bind:value={from} aria-label="From" max={to || undefined} />
			<input type="date" bind:value={to} aria-label="To" min={from || undefined} />
		{:else if tab === 'arch'}
			<select bind:value={cond} onchange={() => (page = 1)} aria-label="Condition">
				<option value="">Any condition</option>
				<option value="good">Good</option>
				<option value="fair">Fair</option>
				<option value="poor">Poor</option>
				<option value="damaged">Damaged</option>
			</select>
			<select bind:value={cat} onchange={() => (page = 1)} aria-label="Category">
				<option value="">All categories</option>
				{#each categories as c (c)}<option value={c}>{c}</option>{/each}
			</select>
		{:else}
			<select bind:value={dtype} onchange={() => (page = 1)} aria-label="Type">
				<option value="">All types</option>
				<option value="item">Equipment</option>
				<option value="category">Categories</option>
			</select>
			<select bind:value={days} onchange={() => (page = 1)} aria-label="Days left">
				<option value="">Any</option>
				<option value="urgent">7 days or less</option>
				<option value="moderate">8 to 15 days</option>
				<option value="safe">More than 15 days</option>
			</select>
		{/if}
		{#if filtersOn}<button type="button" class="link" onclick={clearFilters}>Clear</button>{/if}
	</div>

	<div class="tw">
		<table>
			{#if tab === 'log'}
				<colgroup><col style="width:16%" /><col style="width:40%" /><col style="width:20%" /><col style="width:22%" /><col style="width:2%" /></colgroup>
				<thead><tr><th>Action</th><th>What</th><th>Who</th><th>When</th><th></th></tr></thead>
				<tbody>
					{#each paged as l (l.id)}
						<tr class="r" tabindex="0" onclick={() => (openLog = l)} onkeydown={(e) => e.key === 'Enter' && (openLog = l)}>
							<td><span class="badge {actionTone(l.action)}">{actionText(l.action)}</span></td>
							<td class="what"><span class="b">{l.entityName || 'Unnamed'}</span><span class="s">{kindText(l.entityType)}{changeLine(l) ? ` · ${changeLine(l)}` : ''}</span></td>
							<td><span class="who">{#if l.userProfilePhotoUrl}<span class="av sm"><img src={l.userProfilePhotoUrl} alt="" /></span>{:else}<span class="av sm">{initials(l.userName)}</span>{/if}<span><span class="b">{l.userName || 'System'}</span><span class="s">{roleText(l.userRole)}</span></span></span></td>
							<td>{formatDateTime(l.timestamp)}</td>
							<td class="chev"><Chev size={16} class="chev" /></td>
						</tr>
					{:else}
						<tr><td colspan="5" class="empty">{loading ? 'Loading the activity log…' : filtersOn ? 'Nothing matches these filters.' : 'No activity yet.'}</td></tr>
					{/each}
				</tbody>
			{:else if tab === 'arch'}
				<colgroup><col style="width:36%" /><col style="width:16%" /><col style="width:18%" /><col style="width:18%" /><col style="width:12%" /></colgroup>
				<thead><tr><th>Equipment</th><th>Last count</th><th>Condition</th><th>Archived</th><th></th></tr></thead>
				<tbody>
					{#each paged as a (a.id)}
						<tr class="r" tabindex="0" onclick={() => (openArch = a)} onkeydown={(e) => e.key === 'Enter' && (openArch = a)}>
							<td><span class="b">{a.name}</span><span class="s">{a.category || '—'}</span></td>
							<td>{a.quantity ?? '—'}</td>
							<td><span class="badge {COND_TONE[(a.condition ?? '').toLowerCase()] ?? 't-gray'}">{condText(a.condition)}</span></td>
							<td>{a.updatedAt ? formatDate(a.updatedAt) : '—'}</td>
							<td class="rowact">{#if canChange}<button type="button" class="btn sm" disabled={busy} onclick={(e) => (e.stopPropagation(), restoreArchived(a))}>Restore</button>{/if}</td>
						</tr>
					{:else}
						<tr><td colspan="5" class="empty">{filtersOn ? 'Nothing matches these filters.' : 'No archived equipment.'}</td></tr>
					{/each}
				</tbody>
			{:else}
				<colgroup><col style="width:34%" /><col style="width:20%" /><col style="width:16%" /><col style="width:12%" /><col style="width:18%" /></colgroup>
				<thead><tr><th>Equipment</th><th>Deleted by</th><th>Deleted</th><th>Days left</th><th></th></tr></thead>
				<tbody>
					{#each paged as d (d.id)}
						<tr class="r" tabindex="0" onclick={() => (openDel = d)} onkeydown={(e) => e.key === 'Enter' && (openDel = d)}>
							<td><span class="b">{delName(d)}</span><span class="s">{d.type === 'category' ? 'Category' : d.itemData?.category || 'Equipment'}</span></td>
							<td><span class="b">{d.deletedByName || '—'}</span><span class="s">{roleText(d.deletedByRole)}</span></td>
							<td>{formatDate(d.deletedAt)}</td>
							<td><span class="badge {daysTone(d.daysRemaining ?? 0)}">{d.daysRemaining ?? 0} day{d.daysRemaining === 1 ? '' : 's'}</span></td>
							<td class="rowact">{#if canChange}<button type="button" class="btn sm" disabled={busy} onclick={(e) => (e.stopPropagation(), restoreDeleted(d))}>Restore</button>{/if}</td>
						</tr>
					{:else}
						<tr><td colspan="5" class="empty">{filtersOn ? 'Nothing matches these filters.' : 'Nothing was deleted in the last 30 days.'}</td></tr>
					{/each}
				</tbody>
			{/if}
		</table>
		{#if rows.length}
			<div class="foot">
				<span>Showing {(page - 1) * PAGE + 1}–{(page - 1) * PAGE + paged.length} of {rows.length}{#if tab === 'log' && logTotal > logs.length}{' '}(latest {logs.length} of {logTotal}; narrow the dates to see older ones){/if}</span>
				{#if pages > 1}
					<span class="pages">
						<button type="button" disabled={page < 2} aria-label="Previous page" onclick={() => (page -= 1)}><ChevronLeft size={14} /></button>
						{#each pageList(page, pages) as p, i (i)}
							{#if p === '…'}<span class="gap">…</span>{:else}<button type="button" class={p === page ? 'on' : ''} onclick={() => (page = p)}>{p}</button>{/if}
						{/each}
						<button type="button" disabled={page >= pages} aria-label="Next page" onclick={() => (page += 1)}><ChevronRight size={14} /></button>
					</span>
				{/if}
			</div>
		{/if}
	</div>
</div>

<SidePanel open={!!openLog} title={openLog?.entityName || 'Activity'} tone="violet" label="Activity details" onclose={() => (openLog = null)}>
	{#snippet subtitle()}{openLog ? `${actionText(openLog.action)} · ${kindText(openLog.entityType)}` : ''}{/snippet}
	{#if openLog}
		<section>
			<h4>Details</h4>
			<dl class="pfacts">
				<div><dt>Who</dt><dd>{openLog.userName || 'System'}</dd></div>
				<div><dt>Role</dt><dd>{roleText(openLog.userRole)}</dd></div>
				<div><dt>When</dt><dd>{formatDateTime(openLog.timestamp)}</dd></div>
				{#if openLog.metadata?.notes}<div><dt>Notes</dt><dd>{openLog.metadata.notes}</dd></div>{/if}
				{#if openLog.ipAddress}<div><dt>IP address</dt><dd>{openLog.ipAddress}</dd></div>{/if}
			</dl>
		</section>
		{#if changesOf(openLog).length}
			<section>
				<h4>What changed</h4>
				<dl class="pfacts">
					{#each changesOf(openLog) as c, i (i)}
						<div><dt>{fieldText(c.field)}</dt><dd>{changeText(c)}</dd></div>
					{/each}
				</dl>
			</section>
		{/if}
	{/if}
</SidePanel>

<SidePanel open={!!openArch} title={openArch?.name ?? ''} tone="gray" label="Archived equipment" onclose={() => (openArch = null)}>
	{#snippet subtitle()}{openArch?.updatedAt ? `Archived ${formatDate(openArch.updatedAt)}` : 'Archived'}{/snippet}
	{#if openArch}
		<section>
			<h4>Equipment</h4>
			<dl class="pfacts">
				<div><dt>Category</dt><dd>{openArch.category || '—'}</dd></div>
				<div><dt>Last count</dt><dd>{openArch.quantity ?? '—'}</dd></div>
				<div><dt>Condition</dt><dd>{condText(openArch.condition)}</dd></div>
			</dl>
		</section>
		{#if !canChange}<p class="pnote">Only the custodian and admins can put archived equipment back.</p>{/if}
	{/if}
	{#snippet footer()}
		{#if openArch && canChange}<button type="button" class="btn primary" disabled={busy} onclick={() => restoreArchived(openArch)}><RotateCcw size={16} />Restore</button>{/if}
	{/snippet}
</SidePanel>

<SidePanel open={!!openDel} title={openDel ? delName(openDel) : ''} tone="red" label="Deleted record" onclose={() => (openDel = null)}>
	{#snippet subtitle()}{openDel ? `Deleted ${formatDate(openDel.deletedAt)} · ${openDel.daysRemaining ?? 0} days left` : ''}{/snippet}
	{#if openDel}
		<section>
			<h4>{openDel.type === 'category' ? 'Category' : 'Equipment'}</h4>
			<dl class="pfacts">
				{#if openDel.type === 'item'}<div><dt>Category</dt><dd>{openDel.itemData?.category || '—'}</dd></div>{/if}
				<div><dt>Deleted by</dt><dd>{openDel.deletedByName || '—'} · {roleText(openDel.deletedByRole)}</dd></div>
				<div><dt>Removed for good</dt><dd>{formatDate(openDel.scheduledDeletion)}</dd></div>
				{#if openDel.reason}<div><dt>Reason</dt><dd>{openDel.reason}</dd></div>{/if}
			</dl>
		</section>
		{#if !canChange}<p class="pnote">Only the custodian and admins can restore or delete records for good.</p>{/if}
	{/if}
	{#snippet footer()}
		{#if openDel && canChange}
			<button type="button" class="btn danger" disabled={busy} onclick={() => deleteForever(openDel!)}><Trash2 size={16} />Delete forever</button>
			<button type="button" class="btn primary" disabled={busy} onclick={() => restoreDeleted(openDel!)}><RotateCcw size={16} />Restore</button>
		{/if}
	{/snippet}
</SidePanel>

<style>
	/* Phone cards: what changed gets the whole card width. */
	@media (max-width: 900px) {
		td.what {
			grid-column: 1 / -1;
		}
	}
</style>
