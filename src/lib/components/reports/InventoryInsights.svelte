<script lang="ts">
	/**
	 * Inventory tab, top part: what to reorder, what the equipment is worth,
	 * loss and damage, damage rate per item, items nobody borrows, and every
	 * stock movement in the period. Each section can be downloaded.
	 */
	import type { AnalyticsReport } from '$lib/api/analyticsReports';
	import { inventoryItemsAPI } from '$lib/api/inventory';
	import { downloadCsv } from '$lib/utils/csv';
	import { toastStore } from '$lib/stores/toast';

	interface Props {
		inventory: AnalyticsReport['inventory'];
		lossAndDamage: AnalyticsReport['lossAndDamage'];
		from: string;
		to: string;
		/** e.g. /custodian — links items to the inventory page */
		basePath?: string;
		/** Which sections to show (default: all). */
		sections?: Section[];
	}
	type Section = 'reorder' | 'worth' | 'loss' | 'damage' | 'unused' | 'movements';
	let { inventory, lossAndDamage, from, to, basePath = '', sections }: Props = $props();
	const show = (s: Section) => !sections || sections.includes(s);

	const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });
	const num = new Intl.NumberFormat('en-US');
	const range = $derived(`${from || 'start'}-to-${to || 'today'}`);
	const itemHref = (id: string) => (basePath ? `${basePath}/inventory?item=${id}` : null);

	// ── Reorder list ──
	const alerts = $derived(inventory.stockAlerts ?? []);
	function downloadReorder() {
		downloadCsv(`reorder-list-${range}.csv`,
			['Item', 'Category', 'Where it is kept', 'Status', 'On the shelf', 'Borrowed', 'Under repair', 'Reorder level', 'Suggested order'],
			alerts.map((a) => [(a.itemName ?? a.name) + (a.specification ? ` · ${a.specification}` : ''), a.category, a.location ?? '', a.status === 'out' ? 'None available' : 'Low', a.onShelf ?? a.quantity, a.onLoan ?? 0, a.underRepair ?? 0, a.reorderLevel ?? '', a.suggestedOrder ?? '']));
	}

	// ── Valuation ──
	const valuation = $derived(inventory.valuation ?? { totals: { items: 0, priced: 0, units: 0, value: 0 }, categories: [] });
	const maxCatValue = $derived(Math.max(1, ...valuation.categories.map((c) => c.value)));
	function downloadValuation() {
		downloadCsv(`equipment-value-${range}.csv`, ['Category', 'Items', 'Items with a price', 'Units owned', 'Value (PHP)'],
			[...valuation.categories.map((c) => [c.category, c.items, c.priced, c.units, c.value]), ['Total', valuation.totals.items, valuation.totals.priced, valuation.totals.units, valuation.totals.value]]);
	}

	// ── Loss and damage ──
	const loss = $derived(lossAndDamage.summary);

	// ── Damage rate ──
	const damage = $derived(inventory.damageRateItems ?? []);

	// ── Unused ──
	const unused = $derived(inventory.unusedItems ?? []);
	let showAllUnused = $state(false);
	const shownUnused = $derived(showAllUnused ? unused : unused.slice(0, 10));
	const since = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never borrowed');
	function downloadUnused() {
		downloadCsv(`items-not-borrowed-${range}.csv`, ['Item', 'Size / specification', 'Category', 'Where it is kept', 'Units owned', 'Last borrowed'],
			unused.map((u) => [u.name, u.specification ?? '', u.category, u.location ?? '', u.owned, since(u.lastBorrowedAt)]));
	}

	// ── Movements ──
	const moves = $derived(inventory.movementSummary ?? []);
	const movesIn = $derived(moves.reduce((s, m) => s + m.unitsIn, 0));
	const movesOut = $derived(moves.reduce((s, m) => s + m.unitsOut, 0));
	let downloadingMoves = $state(false);
	async function downloadMovements() {
		downloadingMoves = true;
		try {
			const res = await inventoryItemsAPI.allMovements({ from: from || undefined, to: to || undefined, limit: 5000 });
			if (res.movements.length === 0) return toastStore.info('No equipment changes in this period.');
			downloadCsv(`equipment-changes-${range}.csv`,
				['Date', 'Item', 'What happened', 'Reference', 'Change', 'On shelf before', 'On shelf after', 'Reason', 'By'],
				res.movements.map((m) => [new Date(m.createdAt).toLocaleString('en-US'), m.itemName, m.typeLabel, m.sourceLabel, m.change, m.before, m.after, m.reason, m.userName]));
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not download the movements.');
		} finally {
			downloadingMoves = false;
		}
	}

	const card = 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm';
	const dlBtn = 'min-h-10 shrink-0 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40';
</script>

<div class="space-y-6">
	<!-- Reorder list -->
	{#if show('reorder')}
	<section class={card}>
		<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
			<div>
				<h3 class="text-lg font-semibold text-gray-900">What to reorder</h3>
				<p class="text-sm text-gray-600">Items with none available or at their reorder level, with how many to buy. Right now, not limited to the period.</p>
			</div>
			<button type="button" class={dlBtn} onclick={downloadReorder} disabled={alerts.length === 0}>Download</button>
		</div>
		{#if alerts.length === 0}
			<p class="mt-4 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">Nothing to reorder. Items get listed here when they run out, or drop to the reorder level set on the item.</p>
		{:else}
			<ul class="mt-4 divide-y divide-gray-100 rounded-lg border border-gray-200">
				{#each alerts as a (a._id)}
					<li class="flex flex-col gap-1 p-3 sm:flex-row sm:items-center sm:justify-between">
						<div class="min-w-0">
							{#if itemHref(a._id)}
								<a href={itemHref(a._id)} class="font-semibold text-gray-900 hover:text-pink-700 hover:underline">{a.itemName ?? a.name}{#if a.specification}<span class="font-normal text-gray-600"> · {a.specification}</span>{/if}</a>
							{:else}
								<p class="font-semibold text-gray-900">{a.itemName ?? a.name}{#if a.specification}<span class="font-normal text-gray-600"> · {a.specification}</span>{/if}</p>
							{/if}
							<p class="text-xs text-gray-600">
								{a.category}{a.location ? ` · ${a.location}` : ''} · {a.onShelf ?? a.quantity} on the shelf · {a.onLoan ?? 0} borrowed{(a.underRepair ?? 0) > 0 ? ` · ${a.underRepair} in repair` : ''}{a.reorderLevel != null ? ` · reorder at ${a.reorderLevel}` : ''}
							</p>
						</div>
						<div class="flex shrink-0 items-center gap-2">
							<span class="rounded-full px-2 py-0.5 text-xs font-semibold ring-1 {a.status === 'out' ? 'bg-red-50 text-red-700 ring-red-600/20' : 'bg-amber-50 text-amber-800 ring-amber-600/20'}">{a.status === 'out' ? 'None available' : 'Low'}</span>
							{#if a.suggestedOrder}<span class="text-sm font-semibold text-gray-900">Buy {a.suggestedOrder}</span>{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
	{/if}

	{#if show('worth') || show('loss')}
	<div class="grid grid-cols-1 gap-6 {show('worth') && show('loss') ? 'xl:grid-cols-2' : ''}">
		<!-- Equipment value -->
		{#if show('worth')}
		<section class={card}>
			<div class="flex items-start justify-between gap-3">
				<div>
					<h3 class="text-lg font-semibold text-gray-900">What the equipment is worth</h3>
					<p class="text-sm text-gray-600">Units owned × the unit price on each item.</p>
				</div>
				<button type="button" class={dlBtn} onclick={downloadValuation} disabled={valuation.categories.length === 0}>Download</button>
			</div>
			<p class="mt-4 text-3xl font-bold text-gray-900">{peso.format(valuation.totals.value)}</p>
			<p class="text-sm text-gray-600">{num.format(valuation.totals.units)} units across {num.format(valuation.totals.items)} items</p>
			{#if valuation.totals.priced < valuation.totals.items}
				<p class="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
					Only {valuation.totals.priced} of {valuation.totals.items} items have a unit price, so the real value is higher. Add prices when editing items to complete this.
				</p>
			{/if}
			<ul class="mt-4 space-y-3">
				{#each valuation.categories as c (c.category)}
					<li>
						<div class="flex items-baseline justify-between gap-3 text-sm">
							<span class="font-medium text-gray-900">{c.category}</span>
							<span class="font-semibold text-gray-900 tabular-nums">{peso.format(c.value)}</span>
						</div>
						<div class="mt-1 h-2 rounded-full bg-gray-100"><div class="h-2 rounded-full bg-pink-400" style="width:{(c.value / maxCatValue) * 100}%"></div></div>
						<p class="mt-0.5 text-xs text-gray-600">{num.format(c.units)} units · {c.priced} of {c.items} items priced</p>
					</li>
				{/each}
			</ul>
		</section>
		{/if}

		<!-- Loss and damage -->
		{#if show('loss')}
		<section class={card}>
			<h3 class="text-lg font-semibold text-gray-900">Loss and damage</h3>
			<p class="text-sm text-gray-600">Cases opened in this period, and units written off.</p>
			<div class="mt-4 grid grid-cols-2 gap-3">
				<div class="rounded-lg border border-gray-200 p-3">
					<p class="text-xs font-medium text-gray-600">Cases opened</p>
					<p class="text-2xl font-bold text-gray-900">{loss.periodTotal ?? 0}</p>
					<p class="text-xs text-gray-600">{loss.periodMissing ?? 0} missing · {loss.periodDamaged ?? 0} damaged</p>
				</div>
				<div class="rounded-lg border border-gray-200 p-3">
					<p class="text-xs font-medium text-gray-600">Units replaced so far</p>
					<p class="text-2xl font-bold text-gray-900">{loss.periodUnitsReplaced ?? 0}<span class="text-base font-medium text-gray-600"> of {loss.periodUnits ?? 0}</span></p>
					<p class="text-xs text-gray-600">{loss.periodPending ?? 0} {(loss.periodPending ?? 0) === 1 ? 'case' : 'cases'} still open</p>
				</div>
				<div class="rounded-lg border border-gray-200 p-3">
					<p class="text-xs font-medium text-gray-600">Value of the cases</p>
					<p class="text-2xl font-bold text-gray-900">{peso.format(loss.periodValue ?? 0)}</p>
					<p class="text-xs text-gray-600">At the item's unit price</p>
				</div>
				<div class="rounded-lg border border-gray-200 p-3">
					<p class="text-xs font-medium text-gray-600">Written off</p>
					<p class="text-2xl font-bold text-gray-900">{loss.writtenOffUnits ?? 0}<span class="text-base font-medium text-gray-600"> units</span></p>
					<p class="text-xs text-gray-600">{peso.format(loss.writtenOffValue ?? 0)}</p>
				</div>
			</div>
		</section>
		{/if}
	</div>
	{/if}

	<!-- Damage rate per item -->
	{#if show('damage')}
	<section class={card}>
		<h3 class="text-lg font-semibold text-gray-900">Items most often returned damaged or missing</h3>
		<p class="text-sm text-gray-600">Share of checked returns with a problem (items checked at least twice in the period).</p>
		{#if damage.length === 0}
			<p class="mt-4 rounded-lg bg-gray-50 p-4 text-sm text-gray-600">No problems found in returns checked this period.</p>
		{:else}
			<ul class="mt-4 space-y-3">
				{#each damage as d (d.id)}
					<li>
						<div class="flex items-baseline justify-between gap-3 text-sm">
							<span class="min-w-0 truncate font-medium text-gray-900">{d.name}</span>
							<span class="shrink-0 font-semibold text-gray-900 tabular-nums">{d.incidentRate}%</span>
						</div>
						<div class="mt-1 h-2 rounded-full bg-gray-100"><div class="h-2 rounded-full bg-red-400" style="width:{Math.min(100, d.incidentRate)}%"></div></div>
						<p class="mt-0.5 text-xs text-gray-600">{d.damaged} damaged · {d.missing} missing · {d.totalInspected} checked</p>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
	{/if}

	{#if show('unused') || show('movements')}
	<div class="grid grid-cols-1 gap-6 {show('unused') && show('movements') ? 'xl:grid-cols-2' : ''}">
		<!-- Items nobody borrows -->
		{#if show('unused')}
		<section class={card}>
			<div class="flex items-start justify-between gap-3">
				<div>
					<h3 class="text-lg font-semibold text-gray-900">Items nobody borrowed</h3>
					<p class="text-sm text-gray-600">{unused.length} {unused.length === 1 ? 'item was' : 'items were'} not borrowed in this period. Candidates to store away or dispose of.</p>
				</div>
				<button type="button" class={dlBtn} onclick={downloadUnused} disabled={unused.length === 0}>Download</button>
			</div>
			{#if unused.length > 0}
				<ul class="mt-4 divide-y divide-gray-100 rounded-lg border border-gray-200">
					{#each shownUnused as u (u.itemId)}
						<li class="flex items-center justify-between gap-3 p-3 text-sm">
							<div class="min-w-0">
								{#if itemHref(u.itemId)}
									<a href={itemHref(u.itemId)} class="font-medium text-gray-900 hover:text-pink-700 hover:underline">{u.name}{u.specification ? ` · ${u.specification}` : ''}</a>
								{:else}
									<p class="font-medium text-gray-900">{u.name}{u.specification ? ` · ${u.specification}` : ''}</p>
								{/if}
								<p class="text-xs text-gray-600">{u.category} · {u.owned} owned</p>
							</div>
							<span class="shrink-0 text-xs text-gray-600">{u.lastBorrowedAt ? `Last ${since(u.lastBorrowedAt)}` : 'Never borrowed'}</span>
						</li>
					{/each}
				</ul>
				{#if unused.length > 10}
					<button type="button" onclick={() => (showAllUnused = !showAllUnused)} class="mt-2 min-h-10 text-sm font-semibold text-pink-600 hover:text-pink-700">
						{showAllUnused ? 'Show fewer' : `Show all ${unused.length}`}
					</button>
				{/if}
			{/if}
		</section>
		{/if}

		<!-- Equipment changes -->
		{#if show('movements')}
		<section class={card}>
			<div class="flex items-start justify-between gap-3">
				<div>
					<h3 class="text-lg font-semibold text-gray-900">Equipment changes</h3>
					<p class="text-sm text-gray-600">Every unit in and out in this period, by kind.</p>
				</div>
				<button type="button" class={dlBtn} onclick={downloadMovements} disabled={downloadingMoves || moves.length === 0}>{downloadingMoves ? 'Preparing…' : 'Download all'}</button>
			</div>
			{#if moves.length === 0}
				<p class="mt-4 rounded-lg bg-gray-50 p-4 text-sm text-gray-600">No equipment changes recorded in this period.</p>
			{:else}
				<p class="mt-4 text-sm text-gray-700"><span class="font-semibold text-emerald-700">+{num.format(movesIn)}</span> in · <span class="font-semibold text-red-700">−{num.format(movesOut)}</span> out</p>
				<table class="mt-3 min-w-full text-sm">
					<thead class="border-b border-gray-200 text-left text-xs font-semibold tracking-wide text-gray-600 uppercase">
						<tr><th class="py-2 pr-3">What happened</th><th class="py-2 pr-3 text-right">Times</th><th class="py-2 pr-3 text-right">In</th><th class="py-2 text-right">Out</th></tr>
					</thead>
					<tbody class="divide-y divide-gray-100">
						{#each moves as m (m.type)}
							<tr>
								<td class="py-2 pr-3 text-gray-900">{m.label}</td>
								<td class="py-2 pr-3 text-right tabular-nums text-gray-600">{m.entries}</td>
								<td class="py-2 pr-3 text-right tabular-nums {m.unitsIn ? 'text-emerald-700' : 'text-gray-600'}">{m.unitsIn ? `+${m.unitsIn}` : '0'}</td>
								<td class="py-2 text-right tabular-nums {m.unitsOut ? 'text-red-700' : 'text-gray-600'}">{m.unitsOut ? `−${m.unitsOut}` : '0'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</section>
		{/if}
	</div>
	{/if}
</div>
