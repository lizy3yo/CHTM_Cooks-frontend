<!--
  EquipmentPanel
  The body of the equipment details panel, laid out exactly like the approved
  preview (custodian-preview/panels.js, invPanel):
   1. Where every piece is: one bar (on the shelf, borrowed, not usable) with
      a legend.
   2. This month: four number tiles with a trend line and the change since last
      month (On the shelf, Borrowed now, Times borrowed, Missing or damaged:
      pieces students lost or broke and still have to replace).
   3. Pieces borrowed per month: six bars, this month in full colour.
   4. Who has it now.
   5. Equipment details as a grid.
   6. More actions (custodian, superadmin).
   7. Recent changes as a timeline.
  Every figure comes from the item and its equipment history (stock ledger).
  Numbers open the records behind them (a "drill-down", preview drillPanel):
  Borrowed now, Times borrowed, the bar parts, the monthly bars and every
  equipment detail (category, size, type, last month's count, donated pieces).
-->
<script lang="ts" module>
	/** The records behind a number, shown in place of the panel body. */
	export type Drill = {
		kind: 'times' | 'out' | 'piece' | 'owed' | 'category' | 'type' | 'size' | 'count' | 'donated';
		label: string;
		/** '…' until the list behind it has loaded. */
		n: number | '…';
		scope: string;
		month?: string;
		piece?: 'shelf' | 'off';
		filter: string;
	};
	/** A list the panel can open on: a drill kind, or a part of the bar. */
	export type DrillStart = Exclude<Drill['kind'], 'piece'> | 'shelf';
</script>

<script lang="ts">
	import QRCode from 'qrcode';
	import { donationsAPI, type DonationResponse } from '$lib/api/donations';
	import FactTile from '$lib/components/ui/FactTile.svelte';
	import { openDetails, type DetailKind } from '$lib/stores/details.svelte';
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import { inventoryItemsAPI, type InventoryItem, type StockMovement, type ConditionAction } from '$lib/api/inventory';
	import { toastStore } from '$lib/stores/toast';
	import { downloadCsv } from '$lib/utils/csv';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { walkInTransactionsAPI, type WalkInTransactionRecord } from '$lib/api/walkInTransactions';
	import { replacementObligationsAPI, type ReplacementObligation } from '$lib/api/replacementObligations';
	import { peso, roleWord } from '$lib/components/replacement/caseModel';
	import '$lib/styles/replacement.css';
	import { statusLabel } from '$lib/utils/statusDisplay';
	import { untrack } from 'svelte';
	import {
		Wrench,
		Pencil,
		ShieldCheck,
		ScanLine,
		Archive,
		Trash2,
		TriangleAlert,
		ChevronRight,
		Gift,
		ArrowUpRight,
		Undo2,
		Plus,
		Ban,
		Check,
		ChevronLeft
	} from 'lucide-svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import { sizedItemImage } from '$lib/utils/itemImage';

	interface Props {
		item: InventoryItem;
		/** Custodian and superadmin: may change the equipment. */
		canManage: boolean;
		/** Route prefix for links, e.g. `/custodian`. */
		basePath: string;
		onItemChange?: (item: InventoryItem) => void;
		onToggleRequired?: () => void;
		onArchive?: () => void;
		onDelete?: () => void;
		onFixCount?: () => void;
		/** The open drill-down; the page shows its title and footer. */
		drill?: Drill | null;
		/** Open on this list instead of the details. */
		start?: DrillStart | null;
	}

	let { item, canManage, basePath, onItemChange, onToggleRequired, onArchive, onDelete, onFixCount, drill = $bindable(null), start = null }: Props = $props();

	const TONEC = { pink: '#db2777', blue: '#2563eb', green: '#059669', amber: '#d97706', red: '#dc2626', violet: '#7c3aed', teal: '#0d9488', gray: '#6b7280' } as const;
	const SEGC = { shelf: '#10b981', out: '#8b5cf6', off: '#9ca3af' } as const;

	// ── Figures ───────────────────────────────────────────────────────────────
	const shelf = $derived(item.available ?? (item.quantity ?? 0) + (item.donations ?? 0));
	const out = $derived(item.released ?? 0);
	const counted = $derived(item.currentCount ?? (item.quantity ?? 0) + (item.donations ?? 0));
	const total = $derived(Math.max(counted, shelf + out));
	const off = $derived(Math.max(0, total - shelf - out));
	const reorder = $derived(item.reorderLevel ?? null);
	const isLow = $derived(item.stockStatus === 'low' || (reorder != null && shelf <= reorder));
	const segs = $derived(
		(
			[
				['On the shelf', shelf, 'shelf'],
				['Borrowed now', out, 'out'],
				['Not usable', off, 'off']
			] as const
		).filter(([, v]) => v > 0)
	);

	// ── History (stock ledger) ────────────────────────────────────────────────
	let movements = $state<StockMovement[]>([]);
	let historyLoading = $state(true);
	let historyError = $state<string | null>(null);
	let showAll = $state(false);
	let monthFilter = $state<string | null>(null);
	let changesEl = $state<HTMLElement | null>(null);
	let whoEl = $state<HTMLElement | null>(null);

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

	const OUT_T = ['pickup', 'walk_in_out', 'confidential_out'];
	const BACK_T = ['return', 'walk_in_return', 'confidential_return'];
	const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

	/** The last 8 months, oldest first; the last one is this month. */
	const months8 = $derived.by(() => {
		const now = new Date();
		return Array.from({ length: 8 }, (_, k) => {
			const start = new Date(now.getFullYear(), now.getMonth() - 7 + k, 1);
			const end = new Date(now.getFullYear(), now.getMonth() - 6 + k, 1);
			return { key: keyOf(start), start, end, label: start.toLocaleDateString('en-US', { month: 'short' }), long: start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) };
		});
	});

	/** Value at the end of each month, worked back from today's figure. */
	function levels(now: number, delta: (m: StockMovement) => number): number[] {
		return months8.map((mo, k) => {
			if (k === months8.length - 1) return now;
			const after = movements.filter((m) => new Date(m.createdAt) >= mo.end).reduce((a, m) => a + delta(m), 0);
			return Math.max(0, now - after);
		});
	}
	const shelfSeries = $derived(levels(shelf, (m) => m.change));
	const outSeries = $derived(levels(out, (m) => (OUT_T.includes(m.type) ? Math.abs(m.change) : BACK_T.includes(m.type) ? -Math.abs(m.change) : 0)));
	// ── Missing or damaged: pieces students still have to replace ──────────
	let obligations = $state<ReplacementObligation[]>([]);
	$effect(() => {
		const id = String(item.id);
		replacementObligationsAPI
			.getObligations({ limit: 1000 })
			.then((r) => {
				if (id === String(item.id)) obligations = (r.obligations || []).filter((o) => String(o.itemId) === id);
			})
			.catch(() => (obligations = []));
	});
	// Replacement cases on this equipment: pieces taken away when a case opens,
	// pieces added back as replacements come in, each with its price.
	type CaseLine = { id: string; at: string; n: number; label: string; detail: string; who: string };
	const caseLines = $derived.by((): CaseLine[] => {
		const out: CaseLine[] = [];
		for (const o of obligations) {
			const code = o.requestCode || reqCode(o.borrowRequestId ?? '');
			const owe = o.amount ?? o.quantity;
			for (const e of o.events ?? []) {
				const who = e.actorName ? `${e.actorName}${e.actorRole ? ` · ${roleWord(e.actorRole)}` : ''}` : 'System';
				if (e.type === 'opened') {
					out.push({ id: e.id, at: e.createdAt, n: -(e.quantity ?? o.quantity), label: o.type === 'missing' ? 'Missing at return' : 'Damaged at return', detail: [code, o.studentName, o.className].filter(Boolean).join(' · '), who });
				} else if (e.type === 'received') {
					const worth = e.totalValue === null ? '' : (e.quantity ?? 0) > 1 && e.unitPrice !== null ? ` · ${peso(e.totalValue)} (${peso(e.unitPrice)} a piece)` : ` · ${peso(e.totalValue)}`;
					out.push({ id: e.id, at: e.createdAt, n: e.quantity ?? 0, label: 'Replacement received', detail: `${[e.reference, code].filter(Boolean).join(' · ')} · from ${o.studentName} (${e.newValue ?? '?'} of ${owe})${worth}`, who });
				}
			}
		}
		return out.sort((a, b) => +new Date(b.at) - +new Date(a.at));
	});
	const monthStart = $derived(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
	const addedThisMonth = $derived(caseLines.filter((l) => l.n > 0 && new Date(l.at) >= monthStart).reduce((a, l) => a + l.n, 0));
	const takenThisMonth = $derived(caseLines.filter((l) => l.n < 0 && new Date(l.at) >= monthStart).reduce((a, l) => a - l.n, 0));
	let allCaseLines = $state(false);
	const stillOwed = (o: ReplacementObligation) => Math.max(0, o.balance ?? (o.amount ?? o.quantity) - (o.amountPaid ?? 0));
	const owedOpen = $derived(obligations.filter((o) => o.status === 'pending' && stillOwed(o) > 0));
	const owed = $derived(owedOpen.reduce((a, o) => a + stillOwed(o), 0));
	/** Pieces owed at the end of each month: reported by then and not yet replaced by then. */
	const owedSeries = $derived(
		months8.map((mo, k) => {
			if (k === months8.length - 1) return owed;
			return obligations
				.filter((o) => new Date(o.incidentDate || o.createdAt) < mo.end && (o.status === 'pending' || !o.resolutionDate || new Date(o.resolutionDate) >= mo.end))
				.reduce((a, o) => a + (o.amount ?? o.quantity ?? 0), 0);
		})
	);
	const srcKey = (m: StockMovement) => `${m.sourceType ?? 'x'}:${m.sourceId ?? m.id}`;
	const timesSeries = $derived(months8.map((mo) => new Set(movements.filter((m) => OUT_T.includes(m.type) && keyOf(new Date(m.createdAt)) === mo.key).map(srcKey)).size));
	const piecesSeries = $derived(months8.map((mo) => movements.filter((m) => OUT_T.includes(m.type) && keyOf(new Date(m.createdAt)) === mo.key).reduce((a, m) => a + Math.abs(m.change), 0)));
	const months6 = $derived(months8.slice(2).map((mo, k) => ({ ...mo, value: piecesSeries[k + 2] })));
	const monthMax = $derived(Math.max(1, ...months6.map((m) => m.value)));

	type Tile = { label: string; value: number; series: number[]; goodUp: boolean; tone: keyof typeof TONEC; onclick?: () => void; tip?: string };
	const tilesList = $derived<Tile[]>([
		{ label: 'On the shelf', value: shelf, series: shelfSeries, goodUp: true, tone: shelf ? 'green' : 'red' },
		{ label: 'Borrowed now', value: out, series: outSeries, goodUp: false, tone: 'violet', onclick: () => openDrill('out'), tip: 'See the records behind this' },
		{ label: 'Times borrowed', value: timesSeries[7], series: timesSeries, goodUp: true, tone: 'blue', onclick: () => openDrill('times', months8[7].key), tip: 'See the records behind this' },
		{ label: 'Missing or damaged', value: owed, series: owedSeries, goodUp: false, tone: owed ? 'red' : 'amber', onclick: () => openOwed(), tip: 'Students who still have to replace pieces' }
	]);

	function spark(vals: number[]) {
		const max = Math.max(...vals), min = Math.min(...vals), r = max - min || 1;
		const pts = vals.map((v, k) => [(k / (vals.length - 1)) * 100, 25 - ((v - min) / r) * 20]);
		const line = pts.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
		return { line, area: `${line}L100 30L0 30Z`, end: pts[pts.length - 1] };
	}

	const filtered = $derived(monthFilter ? movements.filter((m) => keyOf(new Date(m.createdAt)) === monthFilter) : movements);
	const shown = $derived(showAll ? filtered : filtered.slice(0, 5));

	function moveLook(m: StockMovement): { icon: typeof Wrench; tone: keyof typeof TONEC } {
		if (OUT_T.includes(m.type)) return { icon: ArrowUpRight, tone: 'violet' };
		if (BACK_T.includes(m.type)) return { icon: Undo2, tone: 'green' };
		if (m.type.startsWith('donation')) return { icon: Gift, tone: 'green' };
		if (m.type.startsWith('repair')) return { icon: Wrench, tone: 'amber' };
		if (m.type === 'disposal') return { icon: Ban, tone: 'red' };
		if (['item_created', 'import', 'replacement_received'].includes(m.type)) return { icon: Plus, tone: 'blue' };
		return { icon: Pencil, tone: m.change < 0 ? 'red' : 'gray' };
	}
	const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '');
	const thisYear = new Date().getFullYear();
	const short = (d: string | null) => formatDate(d).replace(`, ${thisYear}`, '');

	// ── Who has it now ────────────────────────────────────────────────────────
	type Borrower = { borrow_request_id: number | null; source?: 'walk_in'; reference?: string; quantity: number; due_date: string | null; borrow_date: string | null; status: string; student: { id: number; name: string; email: string } | null };
	let borrowers = $state<Borrower[]>([]);
	let borrowersLoading = $state(false);
	$effect(() => {
		const id = String(item.id);
		if (!out) {
			borrowers = [];
			return;
		}
		borrowersLoading = true;
		inventoryItemsAPI
			.getAllBorrowers()
			.then((r) => {
				if (id === String(item.id)) borrowers = (r.borrowers || []).filter((b) => String(b.item_id) === id) as Borrower[];
			})
			.catch(() => (borrowers = []))
			.finally(() => (borrowersLoading = false));
	});
	const daysLate = (due: string | null) => (due && new Date(due) < new Date() ? Math.max(1, Math.ceil((Date.now() - new Date(due).getTime()) / 86_400_000)) : 0);
	const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
	const studentNo = (email?: string) => (email && /^\d{6,}@/.test(email) ? email.split('@')[0] : email ?? '');
	const listedOut = $derived(borrowers.reduce((a, b) => a + (b.quantity || 0), 0));

	// ── Write-off (broken pieces that leave the inventory) ─────────────────
	let conditionAction = $state<ConditionAction | null>(null);
	let conditionUnits = $state(1);
	let conditionReason = $state('');
	let conditionSaving = $state(false);
	const CONDITION = {
		dispose_shelf: { title: 'Write off', button: 'Write off', placeholder: 'e.g. cracked, cannot be used', max: () => shelf }
	} as Record<ConditionAction, { title: string; button: string; placeholder: string; max: () => number }>;
	function startCondition(a: ConditionAction) {
		conditionAction = a;
		conditionUnits = 1;
		conditionReason = '';
	}
	async function saveCondition() {
		if (!conditionAction) return;
		const max = CONDITION[conditionAction].max();
		const units = Math.floor(Number(conditionUnits));
		if (!units || units < 1) return toastStore.error('Enter at least one piece.');
		if (units > max) return toastStore.error(`Only ${max} pieces available for this.`);
		if (conditionReason.trim().length < 3) return toastStore.error('Please say why.');
		conditionSaving = true;
		try {
			const updated = await inventoryItemsAPI.changeCondition(item.id, conditionAction, units, conditionReason.trim());
			toastStore.success(`${CONDITION[conditionAction].title}: ${units} pieces.`);
			conditionAction = null;
			onItemChange?.(updated);
		} catch (e: any) {
			toastStore.error(e?.message || 'Could not save the change.');
		} finally {
			conditionSaving = false;
		}
	}

	// ── Print and download ────────────────────────────────────────────────────
	const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
	function printHtml(title: string, body: string) {
		const frame = document.createElement('iframe');
		frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
		document.body.appendChild(frame);
		const doc = frame.contentDocument!;
		doc.open();
		doc.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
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
		if (!imgs.length) return run();
		Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : new Promise((r) => (im.onload = im.onerror = r))))).then(run);
	}
	function printHistory() {
		const rows = movements
			.map((m) => `<tr><td>${esc(formatDateTime(m.createdAt))}</td><td>${esc(m.typeLabel)}${m.sourceLabel ? ' · ' + esc(m.sourceLabel) : ''}</td><td class="num">${m.change > 0 ? '+' : ''}${m.change}</td><td class="num">${m.after}</td><td>${esc(m.reason || '')}</td><td>${esc(m.userName)}</td></tr>`)
			.join('');
		printHtml(`Equipment card - ${item.name}`, `
			<h1>Equipment card: ${esc(item.name)}</h1>
			<p>${esc(item.category)}${item.location ? ' · Kept at ' + esc(item.location) : ''}${item.itemCode ? ' · Code ' + esc(item.itemCode) : ''}</p>
			<p>On the shelf: ${shelf} · Borrowed: ${out} · Missing or damaged (owed by students): ${owed} · Written off: ${item.disposed ?? 0}</p>
			<p>Printed ${esc(formatDateTime(new Date()))}</p>
			<table><thead><tr><th>Date</th><th>What happened</th><th class="num">Change</th><th class="num">On shelf after</th><th>Reason</th><th>By</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No equipment changes recorded yet.</td></tr>'}</tbody></table>`);
	}
	function downloadHistory() {
		if (!movements.length) return toastStore.info('No equipment changes to download yet.');
		downloadCsv(
			`equipment-card-${item.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`,
			['Date', 'What happened', 'Reference', 'Change', 'On shelf before', 'On shelf after', 'Reason', 'By'],
			movements.map((m) => [formatDateTime(m.createdAt), m.typeLabel, m.sourceLabel, m.change, m.before, m.after, m.reason, m.userName])
		);
	}
	async function printLabel() {
		try {
			const qr = await QRCode.toDataURL(`CHTM-ITEM:${item.id}`, { margin: 1, width: 300 });
			printHtml(`Label - ${item.name}`, `<div class="label"><img src="${qr}" alt="QR code" /><b>${esc(item.name)}</b><p>${esc(item.itemCode || item.category)}</p>${item.location ? `<p>${esc(item.location)}</p>` : ''}</div>`);
		} catch {
			toastStore.error('Could not make the QR label.');
		}
	}

	// ── Drill-down: the records behind a number ───────────────────────────────
	const DLIM = 10;
	let limit = $state(DLIM);
	let topEl = $state<HTMLElement | null>(null);
	let reqMap = $state(new Map<string, BorrowRequestRecord>());
	let walkMap = $state(new Map<string, WalkInTransactionRecord>());
	let lookupsLoading = $state(false);
	let lookupsLoaded = false;
	async function loadLookups() {
		if (lookupsLoaded) return;
		lookupsLoaded = true;
		lookupsLoading = true;
		const [r, w] = await Promise.allSettled([borrowRequestsAPI.list({ limit: 1000 }), walkInTransactionsAPI.list({ limit: 1000 })]);
		if (r.status === 'fulfilled') reqMap = new Map(r.value.requests.map((x) => [String(x.id), x]));
		if (w.status === 'fulfilled') walkMap = new Map(w.value.walkIns.map((x) => [x.id, x]));
		lookupsLoading = false;
	}
	let started = false;
	// a different piece of equipment starts on its own details
	$effect(() => {
		void item.id;
		untrack(() => {
			drill = null;
			if (start && !started) openStart(start);
			started = true;
		});
	});
	$effect(() => {
		void drill?.kind;
		void drill?.month;
		void drill?.piece;
		void drill?.filter;
		untrack(() => (limit = DLIM));
	});
	$effect(() => {
		void drill?.kind;
		void drill?.month;
		void drill?.piece;
		topEl?.closest('.pb')?.scrollTo({ top: 0 });
	});

	const SEG_LABEL = { shelf: 'On the shelf', out: 'Borrowed now', off: 'Not usable' } as const;
	function openOwed() {
		drill = { kind: 'owed', label: 'Missing or damaged', n: owed, scope: 'Still to be replaced', filter: 'all' };
	}
	function openDrill(kind: 'times' | 'out', month?: string) {
		void loadLookups();
		if (kind === 'out') drill = { kind, label: 'Borrowed now', n: out, scope: 'Right now', filter: 'all' };
		else {
			const mo = months8.find((m) => m.key === month) ?? months8[7];
			const k = months8.indexOf(mo);
			drill = { kind, label: 'Times borrowed', n: timesSeries[k], scope: k === 7 ? 'This month' : mo.long, month: mo.key, filter: 'all' };
		}
	}
	// Equipment details: what is behind each fact.
	let allItems = $state<InventoryItem[] | null>(null);
	let donationsGiven = $state<DonationResponse[] | null>(null);
	let factsFailed = $state(false);
	const same = (a?: string | null, b?: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
	async function loadAllItems() {
		if (allItems) return;
		const first = await inventoryItemsAPI.getAll({ limit: 200 });
		const rest = await Promise.all(Array.from({ length: Math.max(0, (first.pages || 1) - 1) }, (_, k) => inventoryItemsAPI.getAll({ page: k + 2, limit: 200 })));
		allItems = [first, ...rest].flatMap((r) => r.items ?? []);
	}
	async function loadDonations(id: string) {
		const r = await donationsAPI.getAll({ limit: 1000 });
		if (id === item.id) donationsGiven = r.donations.filter((d) => String(d.inventoryItemId) === String(id) && !d.receiptOnly);
	}
	type Fact = 'category' | 'type' | 'size' | 'count' | 'donated';
	function openFact(kind: Fact) {
		const FACTS: Record<Fact, [string, string]> = {
			category: ['Equipment in this category', item.category],
			type: ['Equipment of this type', item.toolsOrEquipment],
			size: [item.specification ? 'With the same name or size' : 'With the same name', item.specification || 'No size set'],
			count: ["Last month's count", 'Since the month began'],
			donated: ['Donated pieces', 'Who gave them']
		};
		const [label, scope] = FACTS[kind];
		factsFailed = false;
		drill = { kind, label, scope, n: kind === 'count' ? (item.eomCount ?? 0) : kind === 'donated' ? (item.donations ?? 0) : allItems ? alike(kind).length : '…', filter: 'all' };
		if (kind === 'count') return;
		(kind === 'donated' ? loadDonations(item.id) : loadAllItems())
			.then(() => {
				if (drill?.kind === kind && kind !== 'donated') drill = { ...drill, n: alike(kind).length };
			})
			.catch(() => (factsFailed = true));
	}
	/** The equipment sharing a detail with this one; for sizes, the same name first. */
	function alike(kind: 'category' | 'type' | 'size'): InventoryItem[] {
		const list = allItems ?? [];
		if (kind === 'category') return list.filter((i) => same(i.category, item.category));
		if (kind === 'type') return list.filter((i) => same(i.toolsOrEquipment, item.toolsOrEquipment));
		return [...list.filter((i) => same(i.name, item.name)), ...list.filter((i) => !same(i.name, item.name) && !!item.specification && same(i.specification, item.specification))];
	}
	function openStart(s: DrillStart) {
		if (s === 'shelf') openSeg('shelf');
		else if (s === 'owed') openOwed();
		else if (s === 'out' || s === 'times') openDrill(s);
		else openFact(s);
	}
	// The pieces owed load after the panel opens; keep an open list's number true.
	$effect(() => {
		if (drill?.kind === 'owed' && drill.n !== owed) drill = { ...drill, n: owed };
	});
	/** Everything the school owns now, counted the way the monthly count is. */
	const countNow = $derived(shelf + out + owed);
	const countDiff = $derived(countNow - (item.eomCount ?? 0));
	/** Pieces added or taken out this month; borrowing and returning do not change the count. */
	const countChanges = $derived(movements.filter((m) => m.change && !OUT_T.includes(m.type) && !BACK_T.includes(m.type) && new Date(m.createdAt) >= monthStart));
	const noDonor = $derived(donationsGiven ? Math.max(0, (item.donations ?? 0) - donationsGiven.reduce((a, d) => a + d.quantity, 0)) : 0);

	function openSeg(k: 'shelf' | 'out' | 'off') {
		if (k === 'out') return openDrill('out');
		const n = k === 'shelf' ? shelf : off;
		drill = { kind: 'piece', label: SEG_LABEL[k], n, scope: 'Right now', piece: k, filter: 'all' };
	}

	type Rec = { key: string; name: string; small: string; status: string; href: string | null; photo?: boolean; open?: { kind: DetailKind; id: string } | null; personId?: string | null; face?: string | null; equip?: { picture?: string } };
	const TONE: Record<string, [string, string]> = {
		overdue: ['t-red', '#ef4444'],
		borrowed: ['t-violet', '#8b5cf6'],
		pending_return: ['t-orange', '#f97316'],
		returned: ['t-green', '#10b981'],
		resolved: ['t-green', '#10b981'],
		missing: ['t-rose', '#f43f5e'],
		ready_for_pickup: ['t-cyan', '#06b6d4'],
		approved_instructor: ['t-blue', '#3b82f6'],
		shelf: ['t-green', '#10b981'],
		available: ['t-green', '#10b981'],
		none: ['t-red', '#ef4444'],
		signed: ['t-green', '#10b981'],
		pending: ['t-amber', '#f59e0b'],
		damaged: ['t-amber', '#f59e0b'],
		off: ['t-gray', '#9ca3af']
	};
	const toneOf = (st: string) => TONE[st] ?? ['t-gray', '#9ca3af'];
	const LABELS: Record<string, string> = { shelf: 'On the shelf', off: 'Not usable', available: 'Available', none: 'None on the shelf', signed: 'Deed signed', pending: 'Deed not signed', missing: 'Missing', damaged: 'Damaged', confidential: 'Confidential', unknown: 'Not found' };
	const labelOf = (st: string) => LABELS[st] ?? statusLabel(st);
	const reqCode = (id: string | number) => 'REQ-' + String(id).slice(-6).toUpperCase();
	const pastDue = (d?: string | null) => !!d && new Date(d).getTime() < Date.now();
	const reqStatus = (r: BorrowRequestRecord) => (r.status === 'borrowed' && pastDue(r.returnDate) ? 'overdue' : r.status);
	const walkStatus = (w: WalkInTransactionRecord) => (w.status === 'borrowed' && (pastDue(w.returnDate) || w.items.some((i) => pastDue(i.dueDate))) ? 'overdue' : w.status);
	const reqName = (r?: BorrowRequestRecord) => r?.student?.fullName || [r?.student?.firstName, r?.student?.lastName].filter(Boolean).join(' ') || 'Student';
	const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

	const drillRecs = $derived.by<Rec[]>(() => {
		if (!drill) return [];
		if (drill.kind === 'piece') {
			const note = drill.piece === 'off' ? 'Counted, but not usable' : 'Ready to lend';
			return Array.from({ length: Math.min(Number(drill.n) || 0, 40) }, (_, k) => ({ key: 'p' + k, name: `${item.name} · piece ${k + 1}`, small: note, status: drill!.piece!, href: null, photo: true }));
		}
		if (drill.kind === 'category' || drill.kind === 'type' || drill.kind === 'size') {
			return alike(drill.kind).map((i) => {
				const n = i.available ?? (i.quantity ?? 0) + (i.donations ?? 0);
				const me = i.id === item.id;
				return {
					key: 'e' + i.id,
					name: i.name,
					small: [me ? 'This one' : '', i.specification, `${n} on the shelf`].filter(Boolean).join(' · '),
					status: n > 0 ? 'available' : 'none',
					href: null,
					equip: { picture: i.picture },
					open: me ? null : { kind: 'equipment' as const, id: i.id }
				};
			});
		}
		if (drill.kind === 'donated') {
			return (donationsGiven ?? []).map((d) => ({ key: 'd' + d.id, name: d.donorName, small: `${d.deed?.reference ?? d.receiptNumber} · ${short(d.date)} · ${plural(d.quantity, 'piece')}`, status: d.deedStatus ?? 'pending', href: null }));
		}
		if (drill.kind === 'owed') {
			return owedOpen.map((o) => ({
				key: 'o' + o.id,
				name: o.studentName || 'Student',
				small: `${o.requestCode || reqCode(o.borrowRequestId ?? '')} · reported ${short(o.incidentDate || o.createdAt)} · ${plural(stillOwed(o), 'piece')} to replace${o.amountPaid ? ` (${o.amountPaid} replaced)` : ''}`,
				status: o.type,
				// A walk-in case has no request: it links to the walk-ins.
				href: o.borrowRequestId ? `${basePath}/requests?requestId=${o.borrowRequestId}` : `${basePath}/transactions`,
				open: { kind: 'case' as const, id: String(o.id) },
				personId: o.studentId ? String(o.studentId) : null,
				face: o.studentProfilePhotoUrl ?? null
			}));
		}
		if (drill.kind === 'out') {
			return borrowers.map((b, idx) => {
				if (b.source === 'walk_in' || b.borrow_request_id == null) {
					return { key: `w${b.reference ?? ''}-${idx}`, name: b.student?.name || 'Walk-in', small: `${b.reference ?? 'Walk-in'} · walk-in · ${short(b.borrow_date)} · ${plural(b.quantity || 0, 'piece')}`, status: pastDue(b.due_date) ? 'overdue' : 'borrowed', href: `${basePath}/transactions` };
				}
				const r = reqMap.get(String(b.borrow_request_id));
				const st = b.status === 'borrowed' && pastDue(b.due_date) ? 'overdue' : b.status || (r ? reqStatus(r) : 'borrowed');
				return { key: `r${b.borrow_request_id}-${idx}`, name: b.student?.name ?? reqName(r), small: `${reqCode(b.borrow_request_id)} · ${short(b.borrow_date ?? r?.borrowDate ?? null)} · ${plural(b.quantity || 0, 'piece')}`, status: st, href: `${basePath}/requests?requestId=${b.borrow_request_id}`, open: { kind: 'request' as const, id: String(b.borrow_request_id) }, personId: b.student?.id != null ? String(b.student.id) : (r?.studentId ?? null), face: r?.student?.profilePhotoUrl ?? null };
			});
		}
		// times borrowed in a month: one record per request or walk-in
		const groups = new Map<string, { m: StockMovement; pieces: number }>();
		for (const m of movements) {
			if (!OUT_T.includes(m.type) || keyOf(new Date(m.createdAt)) !== drill.month) continue;
			const g = groups.get(srcKey(m));
			if (g) g.pieces += Math.abs(m.change);
			else groups.set(srcKey(m), { m, pieces: Math.abs(m.change) });
		}
		return [...groups.values()].map(({ m, pieces }) => {
			const base = `${short(m.createdAt)} · ${plural(pieces, 'piece')}`;
			if (m.sourceType === 'borrow_request' && m.sourceId) {
				const r = reqMap.get(String(m.sourceId));
				return { key: m.id, name: reqName(r), small: `${m.sourceLabel || reqCode(m.sourceId)} · ${base}`, status: r ? reqStatus(r) : 'unknown', href: `${basePath}/requests?requestId=${m.sourceId}`, open: { kind: 'request' as const, id: String(m.sourceId) }, personId: r?.studentId ?? null, face: r?.student?.profilePhotoUrl ?? null };
			}
			if (m.sourceType === 'walk_in') {
				const w = (m.sourceLabel && walkMap.get(m.sourceLabel)) || [...walkMap.values()].find((x) => x.dbId === String(m.sourceId));
				return { key: m.id, name: w?.studentName || 'Walk-in', small: `${m.sourceLabel || 'Walk-in'} · ${base}`, status: w ? walkStatus(w) : 'unknown', href: `${basePath}/transactions` };
			}
			return { key: m.id, name: 'Confidential borrowing', small: `${m.sourceLabel ? m.sourceLabel + ' · ' : ''}${base}`, status: 'confidential', href: null };
		});
	});
	const drillGroups = $derived.by(() => {
		const g = new Map<string, number>();
		drillRecs.forEach((r) => g.set(r.status, (g.get(r.status) ?? 0) + 1));
		return [...g.entries()].sort((a, b) => b[1] - a[1]);
	});
	const drillShown = $derived(drill && drill.filter !== 'all' ? drillRecs.filter((r) => r.status === drill!.filter) : drillRecs);
	/** Change since last month and whether up is good. */
	const drillDelta = $derived.by<{ d: number; goodUp: boolean } | null>(() => {
		if (!drill || historyLoading) return null;
		if (drill.kind === 'times') {
			const k = months8.findIndex((m) => m.key === drill!.month);
			return k > 0 ? { d: timesSeries[k] - timesSeries[k - 1], goodUp: true } : null;
		}
		if (drill.kind === 'out') return { d: outSeries[7] - outSeries[6], goodUp: false };
		if (drill.piece === 'shelf') return { d: shelfSeries[7] - shelfSeries[6], goodUp: true };
		if (drill.kind === 'owed') return { d: owedSeries[7] - owedSeries[6], goodUp: false };
		return null;
	});
</script>

<span bind:this={topEl} hidden></span>
{#if drill}
	<button type="button" class="link back" onclick={() => (drill = null)}><ChevronLeft size={14} />Back to {item.name}</button>
	<div class="dsum">
		<div class="dhead">
			<b>{drill.n}</b><span>{drill.label.toLowerCase()}</span>
			{#if drillDelta}
				<span class="kd {drillDelta.d === 0 ? '' : drillDelta.d > 0 === drillDelta.goodUp ? 'good' : 'bad'}">{drillDelta.d === 0 ? 'no change' : `${drillDelta.d > 0 ? '▲' : '▼'} ${Math.abs(drillDelta.d)}`} vs last month</span>
			{/if}
		</div>
		{#if drillGroups.length}
			<div class="sbar" role="img" aria-label={drillGroups.map(([k, c]) => `${labelOf(k)} ${c}`).join(', ')}>
				{#each drillGroups as [k, c] (k)}
					<i style="flex:{c};background:{toneOf(k)[1]}" title="{labelOf(k)}: {c} · click to show only these" onclick={() => drill && (drill = { ...drill, filter: k })} role="presentation"></i>
				{/each}
			</div>
		{/if}
		{#if drill.kind !== 'count'}<div class="dchips">
			<button type="button" class="dchip" class:on={drill.filter === 'all'} onclick={() => drill && (drill = { ...drill, filter: 'all' })}>All <b>{drillRecs.length}</b></button>
			{#each drillGroups as [k, c] (k)}
				<button type="button" class="dchip" class:on={drill.filter === k} onclick={() => drill && (drill = { ...drill, filter: k })}><i style="background:{toneOf(k)[1]}"></i>{labelOf(k)} <b>{c}</b></button>
			{/each}
		</div>{/if}
	</div>
	{#if drill.kind === 'count'}
		<section>
			<h4>The count now</h4>
			<dl class="pfacts">
				<FactTile label="On the shelf" value={shelf} onclick={() => openSeg('shelf')} />
				<FactTile label="Borrowed now" value={out} onclick={() => openDrill('out')} />
				<FactTile label="Still owed by students" value={owed} onclick={openOwed} />
				<FactTile label="Count now" value={countDiff === 0 ? `${countNow} · same as last month` : `${countNow} · ${Math.abs(countDiff)} ${countDiff > 0 ? 'more' : 'fewer'}`} tone={countDiff < 0 ? 'c-red' : ''} />
			</dl>
		</section>
		<section>
			<h4>Added or taken out this month · {countChanges.length}</h4>
			{#if historyLoading}
				<p class="pnote">Loading…</p>
			{:else if countChanges.length}
				<ol class="rc-ledger">
					{#each countChanges.slice(0, limit) as m (m.id)}
						<li>
							<span class="rc-n {m.change > 0 ? 'up' : 'dn'}">{signed(m.change)}</span>
							<div><b>{m.typeLabel}</b><small>{[...new Set([m.sourceLabel, m.reason])].filter(Boolean).join(' · ') || 'No reason written'}</small></div>
							<span class="rc-lt">{formatDateTime(m.createdAt)}<small>{m.userName ?? 'System'}</small></span>
						</li>
					{/each}
				</ol>
				{#if countChanges.some((m) => m.type === 'replacement_received')}<p class="pnote">A replacement puts back a piece a student owed, so the count stays the same.</p>{/if}
				{#if countChanges.length > limit}<p class="dmore"><button type="button" class="link" onclick={() => (limit += 20)}>Show more</button></p>{/if}
			{:else}
				<p class="pnote">No pieces were added or taken out this month. Borrowing and returning do not change the count.</p>
			{/if}
		</section>
	{:else}
	<section>
		<h4>{drill.filter === 'all' ? 'All' : labelOf(drill.filter)} · {drillShown.length}</h4>
		{#if (lookupsLoading && ['times', 'out'].includes(drill.kind)) || (historyLoading && drill.kind === 'times') || (borrowersLoading && drill.kind === 'out') || (!factsFailed && ((drill.kind === 'donated' && !donationsGiven) || (['category', 'type', 'size'].includes(drill.kind) && !allItems)))}
			<p class="pnote">Loading…</p>
		{:else if factsFailed}
			<p class="pnote">Could not load the list. Go back and try again.</p>
		{:else}
			<div class="drows">
				{#each drillShown.slice(0, limit) as r (r.key)}
					{#if r.open}
						{@const to = r.open}
						<div class="drow click">
							{#if r.equip}
								<span class="eph" style="--s:36px">{#if r.equip.picture}<img src={sizedItemImage(r.equip.picture, 80)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
							{:else}
								<PersonAvatar name={r.name} photoUrl={r.face} size={32} personId={r.personId} />
							{/if}
							<button type="button" class="dopen" onclick={() => openDetails(to.kind, to.id)} aria-label={r.equip ? `See the details of ${r.name}` : `Open ${r.small.split(' · ')[0]} for ${r.name}`}>
								<span class="dt"><b>{r.name}</b><small>{r.small}</small></span>
								<span class="badge {toneOf(r.status)[0]}">{labelOf(r.status)}</span>
								<ChevronRight size={16} class="chev" />
							</button>
						</div>
					{:else if r.href}
						<a class="drow click" href={r.href}>
							<span class="av sm">{initials(r.name)}</span>
							<span class="dt"><b>{r.name}</b><small>{r.small}</small></span>
							<span class="badge {toneOf(r.status)[0]}">{labelOf(r.status)}</span>
							<ChevronRight size={16} class="chev" />
						</a>
					{:else}
						<div class="drow">
							{#if r.photo || r.equip}
								<span class="eph" style="--s:36px">{#if item.picture}<img src={sizedItemImage(item.picture, 80)} alt="" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
							{:else}
								<span class="av sm">{initials(r.name)}</span>
							{/if}
							<span class="dt"><b>{r.name}</b><small>{r.small}</small></span>
							<span class="badge {toneOf(r.status)[0]}">{labelOf(r.status)}</span>
						</div>
					{/if}
				{:else}
					<p class="pnote">{drill.kind === 'donated' ? (item.donations ? 'There is no record of who gave these pieces.' : 'No pieces of this equipment were donated.') : 'Nothing here.'}</p>
				{/each}
			</div>
			{#if drillShown.length > limit}<p class="dmore"><button type="button" class="link" onclick={() => (limit += 20)}>Show more ({drillShown.length - limit} left)</button></p>{/if}
			{#if drill.kind === 'donated' && noDonor && drillRecs.length}<p class="pnote">There is no record of who gave the other {plural(noDonor, 'piece')}.</p>{/if}
		{/if}
	</section>
	{/if}
{:else}
<!-- 1. Where every piece is -->
<div class="stock">
	<div class="dhead">
		<b>{total}</b><span>pieces in all</span>
		{#if shelf === 0}
			<span class="kd bad">none on the shelf</span>
		{:else if isLow}
			<span class="kd bad">running low</span>
		{:else}
			<span class="kd good">enough on the shelf</span>
		{/if}
	</div>
	<div class="sbar">
		{#each segs as [l, v, k] (k)}
			<i class="click" style="flex:{v};background:{SEGC[k]}" title="{l}: {v} · click for the list" onclick={() => openSeg(k)} role="presentation"></i>
		{/each}
	</div>
	<div class="slegend">
		{#each segs as [l, v, k] (k)}
			<button type="button" class="sleg click" onclick={() => openSeg(k)}><i style="background:{SEGC[k]}"></i>{l} <b>{v}</b></button>
		{/each}
	</div>
	{#if shelf === 0 || isLow}
		<p class="salert"><TriangleAlert size={14} />{shelf === 0 ? 'Students cannot borrow it until pieces come back' : 'Running low'}</p>
	{/if}
	{#if (item.stockDiscrepancy ?? 0) > 0}
		<p class="salert"><TriangleAlert size={14} />{item.stockDiscrepancy} handed over that the count did not show</p>
	{/if}
</div>

<!-- 2. This month -->
<section>
	<h4>This month</h4>
	<div class="ktiles">
		{#each tilesList as t (t.label)}
			{@const prev = t.series[6]}
			{@const d = t.value - prev}
			{@const sp = spark(t.series)}
			{#if t.onclick}
				<button type="button" class="ktile click" style="--tc:{TONEC[t.tone]}" title={t.tip} onclick={t.onclick}>
					<span class="ktop"><span class="klab"><i></i>{t.label}</span><ChevronRight size={14} class="kchev" /></span>
					<span class="kmid">
						<b>{historyLoading && t.label === 'Times borrowed' ? '…' : t.value}</b>
						{#if !historyLoading}<span class="kd {d === 0 ? '' : d > 0 === t.goodUp ? 'good' : 'bad'}">{d === 0 ? 'no change' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}`}</span>{/if}
					</span>
					<svg class="kspark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path class="ka" d={sp.area} /><path class="kl2" d={sp.line} /><circle cx={sp.end[0]} cy={sp.end[1]} r="2.4" /></svg>
					<span class="kfoot">vs {prev} last month</span>
				</button>
			{:else}
				<div class="ktile" style="--tc:{TONEC[t.tone]}">
					<span class="ktop"><span class="klab"><i></i>{t.label}</span></span>
					<span class="kmid">
						<b>{t.value}</b>
						{#if !historyLoading}<span class="kd {d === 0 ? '' : d > 0 === t.goodUp ? 'good' : 'bad'}">{d === 0 ? 'no change' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}`}</span>{/if}
					</span>
					<svg class="kspark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path class="ka" d={sp.area} /><path class="kl2" d={sp.line} /><circle cx={sp.end[0]} cy={sp.end[1]} r="2.4" /></svg>
					<span class="kfoot">vs {prev} last month</span>
				</div>
			{/if}
		{/each}
	</div>
</section>

<!-- 3. Pieces borrowed per month -->
<section>
	<h4>Pieces borrowed per month</h4>
	<div class="mchart" role="group" aria-label="Pieces borrowed per month">
		{#each months6 as m, k (m.key)}
			<button type="button" class="mc click {k === 5 ? 'now' : ''}" title="{m.long}: {m.value} pieces · click for the list" onclick={() => openDrill('times', m.key)}>
				<span class="mv2">{m.value}</span>
				<i style="height:{Math.max(4, (m.value / monthMax) * 100)}%"></i>
				<small>{m.label}</small>
			</button>
		{/each}
	</div>
</section>

<!-- 4. Who has it now -->
<section bind:this={whoEl}>
	<h4>Who has it now</h4>
	{#if !out}
		<p class="pnote">Nobody has it right now.</p>
	{:else if borrowersLoading && !borrowers.length}
		<p class="pnote">Loading who has it…</p>
	{:else}
		<ul class="plines">
			{#each borrowers as b ((b.borrow_request_id ?? b.reference) + '-' + (b.student?.id ?? ''))}
				{@const late = daysLate(b.due_date)}
				{@const walkIn = b.source === 'walk_in' || b.borrow_request_id == null}
				<li>
					<a class="pchip" href={walkIn ? `${basePath}/transactions` : `${basePath}/requests?tab=active&requestId=${b.borrow_request_id}`} title={walkIn ? 'Open walk-ins' : 'Open the request'}>
						<span class="av xs">{initials(b.student?.name ?? '?')}</span>
						<span class="pct"><b>{b.student?.name ?? 'Student'}</b><small>{walkIn ? `Walk-in ${b.reference ?? ''}` : studentNo(b.student?.email)}{b.quantity > 1 ? ` · ${b.quantity} pieces` : ''}</small></span>
					</a>
					<span>{#if late}<b class="c-red">{late} days overdue</b>{:else}Due {short(b.due_date)}{/if}</span>
				</li>
			{/each}
			{#if out > listedOut}
				<li><span>{out - listedOut} {out - listedOut === 1 ? 'piece' : 'pieces'} out at the desk</span><a class="link" href="{basePath}/transactions">Walk-ins</a></li>
			{/if}
		</ul>
	{/if}
</section>

<!-- 5. Equipment details -->
<section>
	<h4>Equipment details</h4>
	<dl class="pfacts">
		<FactTile label="Category" value={item.category || '—'} onclick={item.category ? () => openFact('category') : undefined} />
		<FactTile label="Size or specification" value={item.specification || '—'} onclick={() => openFact('size')} />
		<FactTile label="Type" value={item.toolsOrEquipment || '—'} onclick={item.toolsOrEquipment ? () => openFact('type') : undefined} />
		<FactTile label="Last month's count" value={item.eomCount ?? '—'} onclick={() => openFact('count')} />
		<FactTile label="Donated pieces" value={item.donations ?? 0} onclick={() => openFact('donated')} />
	</dl>
</section>

<!-- 6. More actions -->
{#if canManage}
	<section>
		<h4>More actions</h4>
		<div class="acts2">
			<button type="button" class="act2" onclick={() => startCondition('dispose_shelf')} disabled={shelf < 1}><Ban size={18} /><span>Write off</span></button>
			<button type="button" class="act2" onclick={() => onFixCount?.()}><Pencil size={18} /><span>Fix the count</span></button>
			<button type="button" class="act2" onclick={() => onToggleRequired?.()}><ShieldCheck size={18} /><span>{item.isrequired ? 'Remove required' : 'Mark as required'}</span></button>
			<button type="button" class="act2" onclick={printLabel}><ScanLine size={18} /><span>Print QR label</span></button>
			<button type="button" class="act2" onclick={() => onArchive?.()}><Archive size={18} /><span>Archive</span></button>
			<button type="button" class="act2 danger" onclick={() => onDelete?.()}><Trash2 size={18} /><span>Delete</span></button>
		</div>
		{#if conditionAction}
			{@const copy = CONDITION[conditionAction]}
			{@const danger = true}
			<Dialog
				open={!!conditionAction}
				size="sm"
				title={copy.title}
				subtitle="{item.name} · {shelf} on the shelf"
				tone={danger ? 'red' : 'amber'}
				{danger}
				busy={conditionSaving}
				onclose={() => (conditionAction = null)}
			>
				{#snippet icon()}<Ban size={22} />{/snippet}
				{#snippet context()}
					<span class="eph" style="--s:44px">{#if item.picture}<img src={sizedItemImage(item.picture, 96)} alt="" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
					<div class="mctx-t"><b>{item.name}</b><small>{item.category || '—'}</small></div>
					<dl class="mfacts"><div><dt>On the shelf</dt><dd>{shelf}</dd></div><div><dt>Written off</dt><dd>{item.disposed ?? 0}</dd></div></dl>
				{/snippet}
				<label class="fld full"><span>How many</span><input type="number" min="1" max={copy.max()} bind:value={conditionUnits} /><small>Up to {copy.max()}</small></label>
				<label class="fld full"><span>Reason</span><textarea rows="3" maxlength="500" bind:value={conditionReason} placeholder={copy.placeholder}></textarea></label>
				{#if danger}<ul class="mnext"><li><TriangleAlert size={15} />Written-off pieces leave the inventory for good. Pieces a student lost or broke are not written off here: the student replaces them.</li></ul>{/if}
				{#snippet footer()}
					<button type="button" class="btn" onclick={() => (conditionAction = null)} disabled={conditionSaving}>Cancel</button>
					<button type="button" class="btn {danger ? 'danger' : 'primary'}" onclick={saveCondition} disabled={conditionSaving}>{#if danger}<Trash2 size={15} />{:else}<Check size={15} />{/if}{conditionSaving ? 'Saving…' : copy.button}</button>
				{/snippet}
			</Dialog>
		{/if}
	</section>
{/if}

<!-- 6b. Replacements: taken away when a case opens, added back as they come in -->
{#if obligations.length}
	<section>
		<h4>Replacements</h4>
		<div class="rc-itiles">
			<div><small>Added from replacements</small><b class="c-green">{addedThisMonth ? `+${addedThisMonth}` : 0}</b><span>this month</span></div>
			<div><small>Taken away, missing or damaged</small><b class="c-red">{takenThisMonth ? `−${takenThisMonth}` : 0}</b><span>this month</span></div>
			<div><small>Still owed by students</small><b>{owed}</b><span>{owedOpen.length === 1 ? '1 open case' : `${owedOpen.length} open cases`}</span></div>
		</div>
		{#if caseLines.length}
			<ol class="rc-ledger">
				{#each allCaseLines ? caseLines : caseLines.slice(0, 5) as l (l.id)}
					<li>
						<span class="rc-n {l.n > 0 ? 'up' : l.n < 0 ? 'dn' : ''}">{l.n > 0 ? `+${l.n}` : l.n < 0 ? `−${Math.abs(l.n)}` : '·'}</span>
						<div><b>{l.label}</b><small>{l.detail}</small></div>
						<span class="rc-lt">{formatDateTime(l.at)}<small>{l.who}</small></span>
					</li>
				{/each}
			</ol>
			{#if caseLines.length > 5}<p class="pnote"><button type="button" class="link" onclick={() => (allCaseLines = !allCaseLines)}>{allCaseLines ? 'Show fewer' : `Show all ${caseLines.length}`}</button></p>{/if}
		{/if}
	</section>
{/if}

<!-- 7. Recent changes -->
<section bind:this={changesEl}>
	<h4>Recent changes</h4>
	{#if monthFilter}
		<p class="pnote" style="margin:0 0 8px">Showing {months8.find((m) => m.key === monthFilter)?.long} · <button type="button" class="link" onclick={() => ((monthFilter = null), (showAll = false))}>Show all months</button></p>
	{/if}
	{#if historyLoading && !movements.length}
		<p class="pnote">Loading the equipment history…</p>
	{:else if historyError}
		<p class="pnote c-red">{historyError}</p>
	{:else if !filtered.length}
		<p class="pnote">{monthFilter ? 'No changes that month.' : 'No changes recorded yet.'}</p>
	{:else}
		<ol class="tl">
			{#each shown as m (m.id)}
				{@const look = moveLook(m)}
				<li style="--tc:{TONEC[look.tone]}">
					<span class="tld"><look.icon size={13} /></span>
					<div>
						<b>{m.typeLabel}{m.userName ? ` by ${m.userName}` : ''}{m.sourceLabel ? ` · ${m.sourceLabel}` : ''}</b>
						<small>{formatDateTime(m.createdAt)}{m.reason ? ` · ${m.reason}` : ''}</small>
					</div>
					{#if m.change}<span class="b {m.change < 0 ? 'c-red' : 'c-green'}">{signed(m.change)}</span>{/if}
				</li>
			{/each}
		</ol>
	{/if}
	<p class="pnote" style="display:flex;gap:14px;flex-wrap:wrap">
		{#if filtered.length > 5}<button type="button" class="link" onclick={() => (showAll = !showAll)}>{showAll ? 'Show fewer' : `Show all ${filtered.length} changes`}</button>{/if}
		<button type="button" class="link" onclick={printHistory}>Print</button>
		<button type="button" class="link" onclick={downloadHistory}>Download</button>
		{#if !canManage}<button type="button" class="link" onclick={printLabel}>Print QR label</button>{/if}
	</p>
</section>
{/if}
