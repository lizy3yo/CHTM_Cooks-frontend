<!--
  InventoryStatPanel
  What a number card at the top of the Inventory page opens: the records
  behind it, in the redesign's drill-down layout (preview drillPanel): the
  figure, a coloured bar and filter chips, then the list. Shared by every
  staff role; rows open the equipment or the request.
-->
<script lang="ts" module>
	export type StatKind = 'total' | 'available' | 'released' | 'share';
</script>

<script lang="ts">
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import { inventoryItemsAPI, type InventoryItem } from '$lib/api/inventory';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { formatDate } from '$lib/utils/dates';
	import { statusLabel } from '$lib/utils/statusDisplay';
	import { formatSpecification } from '$lib/utils/specification';
	import { Boxes, PackageCheck, ArrowUpRight, PieChart, ChevronRight } from 'lucide-svelte';

	type Level = 'in' | 'low' | 'out';

	interface Props {
		kind: StatKind | null;
		/** Active (not archived) equipment. */
		items: InventoryItem[];
		levelOf: (item: InventoryItem) => Level;
		basePath: string;
		onclose: () => void;
		onOpenItem: (item: InventoryItem) => void;
		/** "Open full list": show the list, filtered to the chosen level. */
		onShowList: (level: Level | null) => void;
	}

	let { kind, items, levelOf, basePath, onclose, onOpenItem, onShowList }: Props = $props();

	let filter = $state('all');
	$effect(() => {
		void kind;
		filter = 'all';
	});

	const thisYear = new Date().getFullYear();
	const short = (d: string | null | undefined) => (d ? formatDate(d).replace(`, ${thisYear}`, '') : '—');
	const pastDue = (d?: string | null) => !!d && new Date(d).getTime() < Date.now();
	const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
	const plural = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
	const reqCode = (id: string | number) => 'REQ-' + String(id).slice(-6).toUpperCase();

	const shelfOf = (i: InventoryItem) => i.available ?? (i.quantity ?? 0) + (i.donations ?? 0);
	const totalOf = (i: InventoryItem) => i.currentCount ?? (i.quantity ?? 0) + (i.donations ?? 0);
	const outOf = (i: InventoryItem) => i.released ?? 0;

	const TONE: Record<string, [string, string, string]> = {
		in: ['Available', 't-green', '#10b981'],
		low: ['Running low', 't-amber', '#f59e0b'],
		out: ['None available', 't-red', '#ef4444'],
		overdue: ['Overdue', 't-red', '#ef4444'],
		borrowed: ['Borrowed', 't-violet', '#8b5cf6'],
		pending_return: ['Return Pending Check', 't-orange', '#f97316']
	};
	const toneOf = (k: string) => TONE[k] ?? [statusLabel(k), 't-gray', '#9ca3af'];

	const sumShelf = $derived(items.reduce((a, i) => a + shelfOf(i), 0));
	const sumTotal = $derived(items.reduce((a, i) => a + totalOf(i), 0));
	const sumOut = $derived(items.reduce((a, i) => a + outOf(i), 0));
	const share = $derived(sumShelf + sumOut > 0 ? Math.round((sumShelf / (sumShelf + sumOut)) * 100) : 0);

	// ── who has equipment out (requests and walk-ins) ─────────────────────────
	type Out = { key: string; name: string; small: string; status: string; href: string };
	let outRecs = $state<Out[]>([]);
	let outLoading = $state(false);
	$effect(() => {
		if (kind !== 'released') return;
		outLoading = true;
		inventoryItemsAPI
			.getAllBorrowers()
			.then((res) => {
				// one row per request or walk-in; the list has one line per equipment
				const groups = new Map<string, typeof res.borrowers>();
				for (const r of res.borrowers) {
					const key = r.source === 'walk_in' || r.borrow_request_id == null ? 'w' + (r.reference ?? r.student?.id) : 'r' + r.borrow_request_id;
					groups.set(key, [...(groups.get(key) ?? []), r]);
				}
				const recs: Out[] = [];
				for (const [key, rows] of groups) {
					const first = rows[0];
					const walkIn = key.startsWith('w');
					const pieces = rows.reduce((a, r) => a + (r.quantity || 0), 0);
					const late = rows.some((r) => pastDue(r.due_date));
					const st = walkIn ? (late ? 'overdue' : 'borrowed') : first.status === 'borrowed' && late ? 'overdue' : first.status || 'borrowed';
					const what = rows.map((r) => r.item_name).filter((v, i, all) => all.indexOf(v) === i);
					const whatText = what.slice(0, 2).join(', ') + (what.length > 2 ? ` +${what.length - 2}` : '');
					recs.push({
						key,
						name: first.student?.name || (walkIn ? 'Walk-in' : 'Student'),
						small: `${walkIn ? `${first.reference ?? 'Walk-in'} · walk-in` : reqCode(first.borrow_request_id!)} · ${whatText} · ${plural(pieces, 'piece')}`,
						status: st,
						href: walkIn ? `${basePath}/transactions` : `${basePath}/requests?requestId=${first.borrow_request_id}`
					});
				}
				const order: Record<string, number> = { overdue: 0, pending_return: 1, borrowed: 2 };
				outRecs = recs.sort((a, z) => (order[a.status] ?? 3) - (order[z.status] ?? 3));
			})
			.catch(() => (outRecs = []))
			.finally(() => (outLoading = false));
	});

	// ── equipment rows for the other cards ────────────────────────────────────
	const eqRows = $derived.by(() => {
		if (kind === 'available') return items.filter((i) => shelfOf(i) > 0).sort((a, z) => shelfOf(z) - shelfOf(a));
		if (kind === 'share') return items.filter((i) => outOf(i) > 0).sort((a, z) => shelfOf(a) / Math.max(1, shelfOf(a) + outOf(a)) - shelfOf(z) / Math.max(1, shelfOf(z) + outOf(z)));
		return [...items].sort((a, z) => totalOf(z) - totalOf(a));
	});

	const groups = $derived.by(() => {
		const g = new Map<string, number>();
		if (kind === 'released') outRecs.forEach((r) => g.set(r.status, (g.get(r.status) ?? 0) + 1));
		else eqRows.forEach((i) => g.set(levelOf(i), (g.get(levelOf(i)) ?? 0) + 1));
		return [...g.entries()].sort((a, z) => z[1] - a[1]);
	});
	const allCount = $derived(kind === 'released' ? outRecs.length : eqRows.length);
	const shownEq = $derived(filter === 'all' ? eqRows : eqRows.filter((i) => levelOf(i) === filter));
	const shownOut = $derived(filter === 'all' ? outRecs : outRecs.filter((r) => r.status === filter));
	const LIM = 20;

	const META = $derived(
		kind === 'total'
			? { n: sumTotal.toLocaleString(), label: 'pieces in all', title: `${sumTotal.toLocaleString()} pieces in all`, sub: `${plural(items.length, 'kind')} of equipment · Right now`, icon: Boxes, list: 'Equipment' }
			: kind === 'available'
				? { n: sumShelf.toLocaleString(), label: 'available on the shelf', title: `${sumShelf.toLocaleString()} available on the shelf`, sub: 'Ready to lend · Right now', icon: PackageCheck, list: 'Equipment on the shelf' }
				: kind === 'released'
					? { n: sumOut.toLocaleString(), label: 'pieces released or out', title: `${sumOut.toLocaleString()} pieces released or out`, sub: 'With students · Right now', icon: ArrowUpRight, list: 'Who has them' }
					: { n: `${share}%`, label: 'on the shelf', title: `${share}% on the shelf`, sub: `${sumShelf.toLocaleString()} available · ${sumOut.toLocaleString()} out`, icon: PieChart, list: 'Equipment with pieces out' }
	);
</script>

<SidePanel open={!!kind} title={META.title} tone="pink" {onclose}>
	{#snippet media()}{@const Icon = META.icon}<span class="picon"><Icon size={24} /></span>{/snippet}
	{#snippet subtitle()}{META.sub}{/snippet}
	<div class="dsum">
		<div class="dhead"><b>{META.n}</b><span>{META.label}</span></div>
		{#if kind === 'share' && sumShelf + sumOut > 0}
			<div class="sbar" role="img" aria-label="{sumShelf} on the shelf, {sumOut} out">
				<i style="flex:{sumShelf};background:#10b981" title="On the shelf: {sumShelf}"></i>
				{#if sumOut}<i style="flex:{sumOut};background:#8b5cf6" title="Out: {sumOut}"></i>{/if}
			</div>
		{:else if groups.length}
			<div class="sbar" role="img" aria-label={groups.map(([k, c]) => `${toneOf(k)[0]} ${c}`).join(', ')}>
				{#each groups as [k, c] (k)}
					<i style="flex:{c};background:{toneOf(k)[2]}" title="{toneOf(k)[0]}: {c} · click to show only these" onclick={() => (filter = k)} role="presentation"></i>
				{/each}
			</div>
		{/if}
		<div class="dchips">
			<button type="button" class="dchip" class:on={filter === 'all'} onclick={() => (filter = 'all')}>All <b>{allCount}</b></button>
			{#each groups as [k, c] (k)}
				<button type="button" class="dchip" class:on={filter === k} onclick={() => (filter = k)}><i style="background:{toneOf(k)[2]}"></i>{toneOf(k)[0]} <b>{c}</b></button>
			{/each}
		</div>
	</div>

	<section>
		<h4>{filter === 'all' ? META.list : toneOf(filter)[0]} · {kind === 'released' ? shownOut.length : shownEq.length}</h4>
		{#if kind === 'released'}
			{#if outLoading && !outRecs.length}
				<p class="pnote">Loading…</p>
			{:else}
				<div class="drows">
					{#each shownOut.slice(0, LIM) as r (r.key)}
						<a class="drow click" href={r.href}>
							<span class="av sm">{initials(r.name)}</span>
							<span class="dt"><b>{r.name}</b><small>{r.small}</small></span>
							<span class="badge {toneOf(r.status)[1]}">{toneOf(r.status)[0]}</span>
							<ChevronRight size={16} class="chev" />
						</a>
					{:else}
						<p class="pnote">Nobody has equipment out right now.</p>
					{/each}
				</div>
				{#if shownOut.length > LIM}<p class="dmore">{shownOut.length - LIM} more on the Requests page</p>{/if}
			{/if}
		{:else}
			<div class="drows">
				{#each shownEq.slice(0, LIM) as i (i.id)}
					{@const lv = levelOf(i)}
					{@const pct = Math.round((shelfOf(i) / Math.max(1, shelfOf(i) + outOf(i))) * 100)}
					<button type="button" class="drow click" onclick={() => onOpenItem(i)}>
						<span class="eph" style="--s:36px">{#if i.picture}<img src={sizedItemImage(i.picture, 80)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
						<span class="dt">
							<b>{i.name}</b>
							<small>
								{#if kind === 'share'}{shelfOf(i)} on the shelf · {outOf(i)} out{:else if kind === 'available'}{shelfOf(i)} on the shelf · {[formatSpecification(i.specification), i.category].filter(Boolean).join(' · ')}{:else}{shelfOf(i)} of {totalOf(i)} on the shelf · {i.category}{/if}
							</small>
						</span>
						{#if kind === 'share'}
							<span class="badge {pct === 0 ? 't-red' : pct < 50 ? 't-amber' : 't-green'}">{pct}% on the shelf</span>
						{:else}
							<span class="badge {toneOf(lv)[1]}">{toneOf(lv)[0]}</span>
						{/if}
						<ChevronRight size={16} class="chev" />
					</button>
				{:else}
					<p class="pnote">Nothing here.</p>
				{/each}
			</div>
			{#if shownEq.length > LIM}<p class="dmore">{shownEq.length - LIM} more in the full list</p>{/if}
		{/if}
	</section>

	{#snippet footer()}
		{#if kind === 'released'}
			<a class="btn primary" href="{basePath}/requests">Open full list</a>
		{:else}
			<button type="button" class="btn primary" onclick={() => onShowList(filter === 'all' ? null : (filter as Level))}>Open full list</button>
		{/if}
	{/snippet}
</SidePanel>
