<script lang="ts">
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	/**
	 * The item's stock card, shown inside the item window on the shared
	 * inventory page:
		 *  - condition: good, borrowed, under repair, written off, with the
	 *    custodian's repair / write-off actions;
	 *  - full equipment history from the stock ledger, printable and downloadable;
	 *  - a printable QR label the custodian's scan button opens.
	 */
	import QRCode from 'qrcode';
	import {
		inventoryItemsAPI,
		type InventoryItem,
		type StockMovement,
		type ConditionAction
	} from '$lib/api/inventory';
	import { toastStore } from '$lib/stores/toast';
	import { downloadCsv } from '$lib/utils/csv';

	interface Props {
		item: InventoryItem;
		/** Custodian and superadmin: may change condition. */
		canManage: boolean;
		onItemChange?: (item: InventoryItem) => void;
		onShowBorrowers?: () => void;
	}

	let { item, canManage, onItemChange, onShowBorrowers }: Props = $props();

	let movements = $state<StockMovement[]>([]);
	let historyLoading = $state(true);
	let historyError = $state<string | null>(null);
	let showAllHistory = $state(false);

	// Re-read the history whenever another item opens or this one changes.
	$effect(() => {
		const id = item.id;
		void item.updatedAt;
		historyLoading = true;
		historyError = null;
		inventoryItemsAPI
			.movements(id, 500)
			.then((r) => {
				if (id === item.id) movements = r.movements;
			})
			.catch((e) => (historyError = e?.message || 'Could not load the equipment history.'))
			.finally(() => (historyLoading = false));
	});

	const shownMovements = $derived(showAllHistory ? movements : movements.slice(0, 15));
	const unit = $derived(item.unit || 'units');
	const onShelf = $derived(item.available ?? (item.quantity ?? 0) + (item.donations ?? 0));

	function when(iso: string): string {
		return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
	}
	function signed(n: number): string {
		return n > 0 ? `+${n}` : String(n);
	}
	// ── Condition (repair / write-off) ─────────────────────────────────────
	let conditionAction = $state<ConditionAction | null>(null);
	let conditionUnits = $state(1);
	let conditionReason = $state('');
	let conditionSaving = $state(false);

	const CONDITION_COPY: Record<ConditionAction, { title: string; button: string; placeholder: string; max: () => number }> = {
		to_repair: { title: 'Send for repair', button: 'Send for repair', placeholder: 'e.g. loose handle, sent to maintenance', max: () => onShelf },
		from_repair: { title: 'Back from repair', button: 'Put back on the shelf', placeholder: 'e.g. handle fixed', max: () => item.underRepair ?? 0 },
		dispose_shelf: { title: 'Write off from the shelf', button: 'Write off', placeholder: 'e.g. cracked beyond repair', max: () => onShelf },
		dispose_repair: { title: 'Write off from repair', button: 'Write off', placeholder: 'e.g. not worth fixing', max: () => item.underRepair ?? 0 }
	};

	function startCondition(action: ConditionAction) {
		conditionAction = action;
		conditionUnits = 1;
		conditionReason = '';
	}

	async function saveCondition() {
		if (!conditionAction) return;
		const max = CONDITION_COPY[conditionAction].max();
		const units = Math.floor(Number(conditionUnits));
		if (!units || units < 1) return toastStore.error('Enter at least one unit.');
		if (units > max) return toastStore.error(`Only ${max} ${unit} available for this.`);
		if (conditionReason.trim().length < 3) return toastStore.error('Please say why.');
		conditionSaving = true;
		try {
			const updated = await inventoryItemsAPI.changeCondition(item.id, conditionAction, units, conditionReason.trim());
			toastStore.success(`${CONDITION_COPY[conditionAction].title}: ${units} ${unit}.`);
			conditionAction = null;
			onItemChange?.(updated);
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not save the change.');
		} finally {
			conditionSaving = false;
		}
	}

	// ── Print and download ─────────────────────────────────────────────────
	function printHtml(title: string, body: string) {
		const frame = document.createElement('iframe');
		frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
		document.body.appendChild(frame);
		const doc = frame.contentDocument!;
		doc.open();
		doc.write(`<!doctype html><html><head><title>${escapeHtml(title)}</title><style>
			body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;margin:24px}
			h1{font-size:18px;margin:0 0 4px} p{margin:0 0 4px;font-size:12px;color:#444}
			table{width:100%;border-collapse:collapse;margin-top:12px;font-size:11px}
			th,td{border:1px solid #ccc;padding:5px 6px;text-align:left;vertical-align:top} th{background:#f3f4f6}
			.num{text-align:right;white-space:nowrap}
			.label{display:inline-block;border:1px dashed #999;padding:12px 16px;text-align:center;width:220px;margin:6px}
			.label img{width:150px;height:150px} .label b{display:block;font-size:13px;margin-top:4px}
		</style></head><body>${body}</body></html>`);
		doc.close();
		const run = () => {
			frame.contentWindow?.focus();
			frame.contentWindow?.print();
			setTimeout(() => frame.remove(), 1500);
		};
		const imgs = Array.from(doc.images);
		if (imgs.length === 0) return run();
		Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : new Promise((r) => { im.onload = im.onerror = r; })))).then(run);
	}

	function escapeHtml(v: unknown): string {
		return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
	}

	function printHistory() {
		const rows = movements
			.map((m) => `<tr><td>${escapeHtml(when(m.createdAt))}</td><td>${escapeHtml(m.typeLabel)}${m.sourceLabel ? ' · ' + escapeHtml(m.sourceLabel) : ''}</td><td class="num">${signed(m.change)}</td><td class="num">${m.after}</td><td>${escapeHtml(m.reason || '')}</td><td>${escapeHtml(m.userName)}</td></tr>`)
			.join('');
		printHtml(`Equipment card - ${item.name}`, `
			<h1>Stock card: ${escapeHtml(item.name)}</h1>
			<p>${escapeHtml(item.category)}${item.location ? ' · Kept at ' + escapeHtml(item.location) : ''}${item.itemCode ? ' · Code ' + escapeHtml(item.itemCode) : ''}</p>
			<p>On the shelf: ${onShelf} · Borrowed: ${item.released ?? 0} · Under repair: ${item.underRepair ?? 0} · Written off: ${item.disposed ?? 0}</p>
			<p>Printed ${escapeHtml(new Date().toLocaleString('en-US'))}</p>
			<table><thead><tr><th>Date</th><th>What happened</th><th class="num">Change</th><th class="num">On shelf after</th><th>Reason</th><th>By</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No equipment changes recorded yet.</td></tr>'}</tbody></table>`);
	}

	function downloadHistory() {
		if (movements.length === 0) return toastStore.info('No equipment changes to download yet.');
		downloadCsv(
			`equipment-card-${item.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`,
			['Date', 'What happened', 'Reference', 'Change', 'On shelf before', 'On shelf after', 'Reason', 'By'],
			movements.map((m) => [when(m.createdAt), m.typeLabel, m.sourceLabel, m.change, m.before, m.after, m.reason, m.userName])
		);
	}

	async function printLabel() {
		try {
			const qr = await QRCode.toDataURL(`CHTM-ITEM:${item.id}`, { margin: 1, width: 300 });
			const label = `<div class="label"><img src="${qr}" alt="QR code" /><b>${escapeHtml(item.name)}</b><p>${escapeHtml(item.itemCode || item.category)}</p>${item.location ? `<p>${escapeHtml(item.location)}</p>` : ''}</div>`;
			printHtml(`Label - ${item.name}`, label);
		} catch {
			toastStore.error('Could not make the QR label.');
		}
	}
</script>

<div class="space-y-6">
	<!-- Condition -->
	<section>
		<h3 class="mb-3 flex items-center gap-2 text-xs font-bold tracking-wider text-gray-900 uppercase sm:text-sm">
			<span class="h-1 w-1 rounded-full bg-pink-500"></span> Condition
		</h3>
		<StatBar class="grid-cols-2 lg:grid-cols-4">
			<StatCard label="Good, on the shelf" value={onShelf} />
			<StatCard
				label="Borrowed"
				value={item.released ?? 0}
				hint={(item.released ?? 0) > 0 ? 'Tap to see who' : null}
				onclick={(item.released ?? 0) > 0 ? () => onShowBorrowers?.() : undefined}
			/>
			<StatCard label="Under repair" value={item.underRepair ?? 0} tone="attention" />
			<StatCard label="Written off (total)" value={item.disposed ?? 0} />
		</StatBar>

		{#if canManage}
			{#if conditionAction}
				{@const copy = CONDITION_COPY[conditionAction]}
				<div class="mt-3 rounded-xl border border-gray-200 bg-white p-4">
					<p class="text-sm font-semibold text-gray-900">{copy.title}</p>
					<div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[120px_1fr]">
						<div>
							<label for="conditionUnits" class="block text-xs font-medium text-gray-600">How many (max {copy.max()})</label>
							<input id="conditionUnits" type="number" min="1" max={copy.max()} bind:value={conditionUnits} class="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none" />
						</div>
						<div>
							<label for="conditionReason" class="block text-xs font-medium text-gray-600">Reason *</label>
							<input id="conditionReason" type="text" maxlength="500" bind:value={conditionReason} placeholder={copy.placeholder} class="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none" />
						</div>
					</div>
					{#if conditionAction === 'dispose_shelf' || conditionAction === 'dispose_repair'}
						<p class="mt-2 text-xs text-red-700">Written-off units leave the inventory for good. This is recorded in the equipment history and the monthly report.</p>
					{/if}
					<div class="mt-3 flex flex-wrap justify-end gap-2">
						<button type="button" onclick={() => (conditionAction = null)} class="min-h-10 rounded-lg px-4 text-sm font-semibold text-gray-600 hover:bg-gray-100">Cancel</button>
						<button type="button" onclick={saveCondition} disabled={conditionSaving} class="min-h-10 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-50 {conditionAction.startsWith('dispose') ? 'bg-red-600 hover:bg-red-700' : 'bg-pink-600 hover:bg-pink-700'}">
							{conditionSaving ? 'Saving…' : copy.button}
						</button>
					</div>
				</div>
			{:else}
				<div class="mt-3 flex flex-wrap gap-2">
					<button type="button" onclick={() => startCondition('to_repair')} disabled={onShelf < 1} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">Send for repair</button>
					{#if (item.underRepair ?? 0) > 0}
						<button type="button" onclick={() => startCondition('from_repair')} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50">Back from repair</button>
						<button type="button" onclick={() => startCondition('dispose_repair')} class="min-h-10 rounded-lg border border-red-200 bg-white px-3 text-sm font-semibold text-red-700 hover:bg-red-50">Write off from repair</button>
					{/if}
					<button type="button" onclick={() => startCondition('dispose_shelf')} disabled={onShelf < 1} class="min-h-10 rounded-lg border border-red-200 bg-white px-3 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40">Write off</button>
				</div>
			{/if}
		{/if}
	</section>

	<!-- Stock history -->
	<section>
		<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
			<h3 class="flex items-center gap-2 text-xs font-bold tracking-wider text-gray-900 uppercase sm:text-sm">
				<span class="h-1 w-1 rounded-full bg-pink-500"></span> Stock history
			</h3>
			<div class="flex flex-wrap gap-2">
				<button type="button" onclick={printLabel} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50">Print QR label</button>
				<button type="button" onclick={printHistory} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50">Print</button>
				<button type="button" onclick={downloadHistory} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50">Download</button>
			</div>
		</div>

		{#if historyLoading && movements.length === 0}
			<p class="rounded-xl border border-gray-200 p-4 text-sm text-gray-500">Loading the equipment history…</p>
		{:else if historyError}
			<p class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{historyError}</p>
		{:else if movements.length === 0}
			<p class="rounded-xl border border-gray-200 p-4 text-sm text-gray-500">No equipment changes recorded yet. Every change from now on (borrowing, returns, donations, adjustments, counts) appears here.</p>
		{:else}
			<ol class="divide-y divide-gray-100 rounded-xl border border-gray-200">
				{#each shownMovements as m (m.id)}
					<li class="flex items-start gap-3 p-3">
						<span class="mt-0.5 inline-flex min-w-12 justify-center rounded-lg px-2 py-1 text-sm font-bold {m.change > 0 ? 'bg-emerald-50 text-emerald-700' : m.change < 0 ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-600'}">
							{signed(m.change)}
						</span>
						<div class="min-w-0 flex-1">
							<p class="text-sm font-semibold text-gray-900">
								{m.typeLabel}{#if m.sourceLabel}<span class="font-normal text-gray-500"> · {m.sourceLabel}</span>{/if}
							</p>
							{#if m.reason}<p class="text-sm text-gray-700">{m.reason}</p>{/if}
							<p class="text-xs text-gray-500">{when(m.createdAt)} · {m.userName} · {m.after} on the shelf after</p>
						</div>
					</li>
				{/each}
			</ol>
			{#if movements.length > 15}
				<button type="button" onclick={() => (showAllHistory = !showAllHistory)} class="mt-2 min-h-10 text-sm font-semibold text-pink-600 hover:text-pink-700">
					{showAllHistory ? 'Show fewer' : `Show all ${movements.length} changes`}
				</button>
			{/if}
		{/if}
	</section>
</div>
