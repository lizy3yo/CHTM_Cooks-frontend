<!--
  RequestsManager
  The Requests page for every staff role, laid out like the approved preview
  (custodian-preview/pages.js PAGES.requests): number strip, tabs in the order
  of the work, one search line, a short list with one next-step button per
  row, and the details in a side panel. What each role may do comes from
  requestModel.canDo (the server checks again):
    custodian   prepares, hands over, checks returns, records replacements
    superadmin  everything, including approve, decline and cancel
    instructor  approves and declines (one at a time or several at once)
    admin       everything the superadmin does here: approve, decline,
                prepare, hand over, check returns and cancel
-->
<script lang="ts">
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import '$lib/styles/redesign.css';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import { openEquipment } from '$lib/stores/details.svelte';
	import { onMount, untrack } from 'svelte';
	import { goto, afterNavigate } from '$app/navigation';
	import { page } from '$app/stores';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';
	import { borrowRequestsAPI, type BorrowRequestItem, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { replacementObligationsAPI, type ReplacementObligation } from '$lib/api/replacementObligations';
	import { catalogAPI } from '$lib/api/catalog';
	import { DeltaSync } from '$lib/api/deltaSync';
	import { classCodesAPI, type ClassCodeResponse } from '$lib/api/classCodes';
	import { toastStore } from '$lib/stores/toast';
	import { formatDate } from '$lib/utils/dates';
	import { sizeLabel } from '$lib/utils/equipmentDisplay';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import ItemInspectionModal from '$lib/components/custodian/ItemInspectionModal.svelte';
	import ReplacementCaseList from '$lib/components/replacement/ReplacementCaseList.svelte';
	import QrScanner from '$lib/components/custodian/QrScanner.svelte';
	import RequestPanel from './RequestPanel.svelte';
	import {
		type StaffRole,
		type ActionKey,
		shownStatus,
		statusTone,
		statusText,
		nextStep,
		canDo,
		pieces,
		reqCode,
		studentName,
		studentNo,
		initials,
		daysLate,
		DECLINE_REASONS
	} from './requestModel';
	import { Search, ScanLine, ChevronLeft, ChevronRight, Info, Check, X, Bell, Ban, Package, Hand, ThumbsUp, TriangleAlert, User, Clock, Download, CheckCircle2 } from 'lucide-svelte';
	import { neutralizeFormula } from '$lib/utils/csv';

	interface Props {
		role: StaffRole;
	}
	let { role: roleProp }: Props = $props();
	/** Fixed for the page: each role has its own route. */
	const role = untrack(() => roleProp);

	type Tab = 'review' | 'todo' | 'ready' | 'out' | 'issues' | 'all';
	const hasReview = role !== 'custodian';
	const canScan = canDo(role, 'handover');

	const saved = recallView<{ tab: Tab; q: string; status: string; sort: string; currentPage: number }>();
	let tab = $state<Tab>(saved.tab ?? (role === 'instructor' ? 'review' : 'todo'));
	let query = $state(saved.q ?? '');
	let statusFilter = $state(saved.status ?? 'all');
	let sort = $state(saved.sort ?? 'urgent');
	let currentPage = $state(saved.currentPage ?? 1);
	const PAGE_SIZE = 10;

	// ── Data ──────────────────────────────────────────────────────────────────
	// Filtering and paging happen here, so every request is read at once
	// (the API returns only the newest 20 without a limit).
	const LIST_PARAMS = { limit: 1000 };
	/** Custodians start work once an instructor has approved. */
	const visible = (r: BorrowRequestRecord) => hasReview || !['pending_instructor', 'pending_appeal'].includes(r.status);

	const cached = borrowRequestsAPI.peekCachedList(LIST_PARAMS);
	let records = $state<BorrowRequestRecord[]>(cached ? cached.requests.filter(visible) : []);
	let loading = $state(!cached);
	let pictureCache = $state(new Map<string, string>());
	let classCache = $state(new Map<string, ClassCodeResponse>());

	const requestSync = new DeltaSync<BorrowRequestRecord>({
		idOf: (r) => r.id,
		fetchAll: async () => {
			borrowRequestsAPI.invalidateCache();
			const res = await borrowRequestsAPI.list(LIST_PARAMS, { forceRefresh: true });
			return { items: res.requests, total: res.total, syncedAt: res.syncedAt };
		},
		fetchSince: async (since) => {
			const res = await borrowRequestsAPI.list({ ...LIST_PARAMS, since });
			return { items: res.requests, total: res.total, syncedAt: res.syncedAt };
		}
	});
	let syncedRecords: BorrowRequestRecord[] = [];

	async function load(forceRefresh = false) {
		try {
			if (canDo(role, 'resolve')) void replacementObligationsAPI.reconcile();
			void replacementObligationsAPI
				.getObligations({ limit: 500 }, { forceRefresh })
				.then((r) => (openCases = r.obligations.filter((o) => o.status !== 'replaced').length))
				.catch(() => {});
			const res = await borrowRequestsAPI.list(LIST_PARAMS, { forceRefresh });
			records = res.requests.filter(visible);
			if (borrowRequestsAPI.isCachedListFresh(LIST_PARAMS)) {
				const c = borrowRequestsAPI.peekCachedList(LIST_PARAMS);
				if (c) {
					syncedRecords = c.requests;
					requestSync.prime(c);
				}
			}
			void backfillPictures();
			void backfillClasses();
			void openFromUrl();
		} catch (e) {
			console.error('Failed to load requests', e);
			if (!records.length) toastStore.error('Could not load the requests. Try again in a moment.');
		} finally {
			loading = false;
		}
	}

	let refreshing = false;
	let refreshAgain = false;
	async function refresh() {
		if (refreshing) {
			refreshAgain = true;
			return;
		}
		refreshing = true;
		try {
			if (!requestSync.primed) return await load(true);
			const result = await requestSync.sync(syncedRecords);
			if (result.mode === 'unchanged') return;
			syncedRecords = result.records;
			records = result.records.filter(visible);
			void backfillPictures();
		} finally {
			refreshing = false;
			if (refreshAgain) {
				refreshAgain = false;
				void refresh();
			}
		}
	}
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	const scheduleRefresh = () => {
		if (refreshTimer) clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			refreshTimer = null;
			void refresh();
		}, 250);
	};

	async function backfillPictures() {
		const next = new Map(pictureCache);
		const missing = new Set<string>();
		for (const r of records)
			for (const it of r.items) {
				if (it.picture) next.set(it.itemId, it.picture);
				else if (!next.has(it.itemId)) missing.add(it.itemId);
			}
		if (missing.size) {
			try {
				const res = await catalogAPI.getFullCatalog({ availability: 'all' });
				for (const c of res.items) if (missing.has(c.id) && c.picture) next.set(c.id, c.picture);
			} catch {
				/* photos are optional */
			}
		}
		pictureCache = next;
	}
	async function backfillClasses() {
		const next = new Map(classCache);
		const missing = new Set<string>();
		for (const r of records) {
			if (!r.classCodeId || next.has(r.classCodeId)) continue;
			const c = classCodesAPI.peekCachedById(r.classCodeId);
			if (c) next.set(r.classCodeId, c);
			else missing.add(r.classCodeId);
		}
		classCache = next;
		// A few at a time: one by one took many seconds for a full list of classes.
		const ids = [...missing];
		for (let i = 0; i < ids.length; i += 6) {
			const found = await Promise.allSettled(ids.slice(i, i + 6).map((id) => classCodesAPI.getById(id)));
			const merged = new Map(classCache);
			found.forEach((f, k) => f.status === 'fulfilled' && merged.set(ids[i + k], f.value)); // class names are optional
			classCache = merged;
		}
	}
	const classOf = (r: BorrowRequestRecord) => {
		const c = r.classCodeId ? classCache.get(r.classCodeId) : null;
		return c ? [c.courseCode, c.section].filter(Boolean).join(' - ') || c.code : '';
	};

	onMount(() => {
		applyLink($page.url);
		void load(!cached);
		const unsubscribe = borrowRequestsAPI.subscribeToChanges(() => scheduleRefresh());
		const poll = setInterval(() => void refresh(), 120_000);
		const onFocus = () => void refresh();
		const onVisible = () => document.visibilityState === 'visible' && void refresh();
		window.addEventListener('focus', onFocus);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			unsubscribe();
			if (refreshTimer) clearTimeout(refreshTimer);
			clearInterval(poll);
			window.removeEventListener('focus', onFocus);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	// ── Links: ?tab=…, ?filter=overdue, ?requestId=… (QR slips, notifications) ─
	const OLD_TABS: Record<string, Tab> = { review: 'review', pending: role === 'instructor' ? 'review' : 'todo', fulfillment: 'todo', ready: 'ready', active: 'out', borrowed: 'out', unresolved: 'issues', history: 'all', all: 'all', todo: 'todo', out: 'out', issues: 'issues' };
	function applyLink(url: URL) {
		const t = url.searchParams.get('tab');
		if (t && OLD_TABS[t] && (OLD_TABS[t] !== 'review' || hasReview)) {
			tab = OLD_TABS[t];
			currentPage = 1;
		}
		if (url.searchParams.get('filter') === 'overdue') {
			tab = 'all';
			statusFilter = 'overdue';
			currentPage = 1;
		}
		// ?case=… (Reports → Open in Requests): that replacement case, opened.
		const kase = url.searchParams.get('case')?.trim();
		if (kase) {
			tab = 'issues';
			caseId = kase;
		}
	}
	afterNavigate(({ to }) => {
		if (!to) return;
		applyLink(to.url);
		void openFromUrl();
	});
	let handledId = '';
	async function openFromUrl() {
		const id = $page.url.searchParams.get('requestId')?.trim() || $page.url.searchParams.get('scan')?.trim() || '';
		if (!id || id === handledId) return;
		handledId = id;
		let r = records.find((x) => x.id === id) ?? null;
		if (!r) {
			try {
				r = await borrowRequestsAPI.getById(id);
			} catch {
				toastStore.error('That request could not be found.');
			}
		}
		if (r) openId = r.id;
		const url = new URL($page.url.href);
		url.searchParams.delete('requestId');
		url.searchParams.delete('scan');
		void goto(`${url.pathname}${url.search}${url.hash}`, { replaceState: true, noScroll: true, keepFocus: true });
		handledId = '';
		if (r && !records.some((x) => x.id === r!.id)) extraRecord = r;
	}

	// ── Tabs, search, sort, paging ───────────────────────────────────────────
	const GROUPS: Record<Exclude<Tab, 'all'>, string[]> = {
		review: ['pending_instructor', 'pending_appeal'],
		todo: ['approved_instructor'],
		ready: ['ready_for_pickup'],
		out: ['borrowed', 'overdue', 'pending_return'],
		issues: ['missing']
	};
	const count = (t: Exclude<Tab, 'all'>) => records.filter((r) => GROUPS[t].includes(shownStatus(r))).length;
	const overdueCount = $derived(records.filter((r) => shownStatus(r) === 'overdue').length);

	const STATUS_OPTIONS = $derived<[string, string][]>([
		['all', 'All statuses'],
		...(hasReview ? ([['review', 'Under Review']] as [string, string][]) : []),
		['approved_instructor', 'Being Prepared'],
		['ready_for_pickup', 'Ready for Pickup'],
		['borrowed', 'Borrowed'],
		['pending_return', 'Return Pending Check'],
		['overdue', 'Overdue'],
		['missing', 'Missing'],
		['done', 'Returned or Resolved'],
		['closed', 'Cancelled, Declined or Expired']
	]);
	const matchesStatus = (st: string) =>
		statusFilter === 'all' ||
		(statusFilter === 'review' ? GROUPS.review.includes(st) : statusFilter === 'done' ? ['returned', 'resolved'].includes(st) : statusFilter === 'closed' ? ['cancelled', 'rejected', 'expired'].includes(st) : st === statusFilter);

	const URGENCY: Record<string, number> = { overdue: 0, pending_return: 1, pending_appeal: 2, pending_instructor: 3, approved_instructor: 4, ready_for_pickup: 5, borrowed: 6, missing: 7 };
	const rows = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const list = records.filter((r) => {
			const st = shownStatus(r);
			if (tab !== 'all' && !GROUPS[tab].includes(st)) return false;
			if (tab === 'all' && !matchesStatus(st)) return false;
			if (!q) return true;
			return (
				studentName(r).toLowerCase().includes(q) ||
				reqCode(r.id).toLowerCase().includes(q) ||
				(r.student?.email ?? '').toLowerCase().includes(q) ||
				r.items.some((i) => i.name.toLowerCase().includes(q))
			);
		});
		const newest = (a: BorrowRequestRecord, b: BorrowRequestRecord) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
		if (sort === 'newest') return list.sort(newest);
		if (sort === 'status') return list.sort((a, b) => statusText(shownStatus(a)).localeCompare(statusText(shownStatus(b))) || newest(a, b));
		return list.sort((a, b) => (URGENCY[shownStatus(a)] ?? 9) - (URGENCY[shownStatus(b)] ?? 9) || daysLate(b) - daysLate(a) || newest(a, b));
	});
	const totalPages = $derived(Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
	const shown = $derived(rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE));
	const pageButtons = $derived.by(() => {
		const n = totalPages, cur = currentPage, out: number[] = [];
		for (let p = 1; p <= n; p++) {
			if (n > 7 && p > 2 && p < n - 1 && Math.abs(p - cur) > 1) {
				if (p === 3 || p === n - 2) out.push(0);
				continue;
			}
			out.push(p);
		}
		return out;
	});
	onViewChange(() => [tab, query, statusFilter, sort], () => (currentPage = 1));
	rememberView(() => ({ tab, q: query, status: statusFilter, sort, currentPage }));
	$effect(() => {
		if (!loading && currentPage > totalPages) currentPage = totalPages;
	});
	function switchTab(t: Tab) {
		tab = t;
		selected = [];
		if (t !== 'all') statusFilter = 'all';
		sort = t === 'all' ? 'newest' : 'urgent';
	}

	const EMPTY: Record<Tab, string> = {
		review: 'No requests waiting for a decision.',
		todo: canDo(role, 'prepare') ? 'No requests to prepare. Requests approved by instructors appear here.' : 'No requests being prepared.',
		ready: 'No equipment ready for pickup.',
		out: 'No equipment currently borrowed.',
		issues: 'No unresolved equipment.',
		all: 'No requests yet.'
	};
	const HINT: Record<StaffRole, string> = {
		custodian: 'Start with <b>Being prepared</b>: pack the equipment, then press <b>Ready for pickup</b>. Click any row to see its equipment and every step.',
		superadmin: 'Each row with a button needs someone: approve, prepare, hand over or check the return. Click any row to see its equipment and every step.',
		instructor: 'Start with <b>Under review</b>: approve or decline each request. Click any row to see its equipment, purpose and every step.',
		admin: 'Each row with a button needs someone: approve, prepare, hand over or check the return. Click any row to see its equipment, purpose and every step.'
	};

	// ── Details panel ────────────────────────────────────────────────────────
	let openId = $state<string | null>(null);
	let extraRecord = $state<BorrowRequestRecord | null>(null);
	const openRecord = $derived(openId ? (records.find((r) => r.id === openId) ?? (extraRecord?.id === openId ? extraRecord : null)) : null);

	// ── Selecting several (instructor and superadmin, Under review) ──────────
	let selected = $state<string[]>([]);
	const canBulk = $derived(tab === 'review' && canDo(role, 'approve'));
	const allOnPage = $derived(shown.length > 0 && shown.every((r) => selected.includes(r.id)));
	const toggle = (id: string) => (selected = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
	const toggleAll = () => (selected = allOnPage ? selected.filter((id) => !shown.some((r) => r.id === id)) : [...new Set([...selected, ...shown.map((r) => r.id)])]);

	// ── Actions ──────────────────────────────────────────────────────────────
	type Confirm = { key: 'approve' | 'prepare' | 'handover' | 'remind' | 'cancel' | 'bulkApprove'; request: BorrowRequestRecord | null };
	let confirm = $state<Confirm | null>(null);
	let busy = $state(false);
	let declineFor = $state<BorrowRequestRecord[] | null>(null);
	let declineReason = $state('');
	let declineText = $state('');
	let inspecting = $state<BorrowRequestRecord | null>(null);
	let resolvingId = $state<string | null>(null);
	/** Replacement cases: the one open in its panel, and how many are open. */
	let caseId = $state<string | null>(null);
	let openCases = $state<number | null>(replacementObligationsAPI.peekCachedObligations({ limit: 500 })?.obligations.filter((o) => o.status !== 'replaced').length ?? null);

	const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

	function onAction(action: ActionKey, r: BorrowRequestRecord) {
		if (action === 'decline') return openDecline([r]);
		if (action === 'return' || action === 'inspect') {
			inspecting = r;
			return;
		}
		if (action === 'resolve') return void openResolve(r);
		if (action === 'missing') return;
		confirm = { key: action as Confirm['key'], request: r };
	}

	async function runConfirm() {
		if (!confirm) return;
		const { key, request: r } = confirm;
		busy = true;
		try {
			if (key === 'bulkApprove') {
				const ids = [...selected];
				const res = await Promise.allSettled(ids.map((id) => borrowRequestsAPI.approve(id)));
				const ok = res.filter((x) => x.status === 'fulfilled').length;
				if (ok) toastStore.success(`${ok} ${ok === 1 ? 'request' : 'requests'} approved.`);
				if (ok < ids.length) toastStore.error(`${ids.length - ok} could not be approved.`);
				selected = [];
			} else if (r) {
				if (key === 'approve') await borrowRequestsAPI.approve(r.id), toastStore.success('Request approved. The custodian can now prepare it.');
				if (key === 'prepare') await borrowRequestsAPI.release(r.id), toastStore.success(`${studentName(r)} is told the equipment is ready for pickup.`);
				if (key === 'handover') await borrowRequestsAPI.pickup(r.id), toastStore.success('Pickup confirmed. The due time has started.');
				if (key === 'remind') {
					const res = await borrowRequestsAPI.sendOverdueReminder(r.id);
					toastStore.info(`${res.message} (reminders sent: ${res.reminderCount})`);
				}
				if (key === 'cancel') await borrowRequestsAPI.cancel(r.id), toastStore.success('Request cancelled.');
			}
			confirm = null;
			await refreshNow();
		} catch (e) {
			toastStore.error(errMsg(e, 'Could not save. Try again.'));
		} finally {
			busy = false;
		}
	}
	async function refreshNow() {
		borrowRequestsAPI.invalidateCache();
		await load(true);
	}

	function openDecline(list: BorrowRequestRecord[]) {
		declineFor = list;
		declineReason = '';
		declineText = '';
	}
	function pickReason(label: string) {
		const wasTemplate = declineText.trim() === '' || DECLINE_REASONS.some((x) => x.template && x.template === declineText);
		declineReason = label;
		if (wasTemplate) declineText = DECLINE_REASONS.find((x) => x.label === label)?.template ?? '';
	}
	async function runDecline() {
		if (!declineFor) return;
		if (!declineReason) return toastStore.error('Choose a reason.');
		if (declineReason.startsWith('Other') && declineText.trim().length < 5) return toastStore.error('Write the reason for the student.');
		busy = true;
		try {
			const res = await Promise.allSettled(declineFor.map((r) => borrowRequestsAPI.reject(r.id, declineReason, declineText.trim() || undefined)));
			const ok = res.filter((x) => x.status === 'fulfilled').length;
			if (ok) toastStore.success(ok === 1 ? 'Request declined. The student is told why.' : `${ok} requests declined.`);
			if (ok < declineFor.length) toastStore.error(`${declineFor.length - ok} could not be declined.`);
			selected = selected.filter((id) => !declineFor!.some((r) => r.id === id));
			declineFor = null;
			await refreshNow();
		} finally {
			busy = false;
		}
	}

	const inspectionItems = $derived<BorrowRequestItem[]>(inspecting ? inspecting.items.map((i) => ({ ...i, picture: i.picture ?? pictureCache.get(i.itemId) })) : []);
	async function submitInspection(list: Parameters<typeof borrowRequestsAPI.inspectItems>[1]) {
		if (!inspecting) return;
		const res = await borrowRequestsAPI.inspectItems(inspecting.id, list);
		inspecting = null;
		toastStore.success(res.obligationsCreated > 0 ? `Return checked. ${res.obligationsCreated} replacement ${res.obligationsCreated === 1 ? 'case' : 'cases'} opened for missing or damaged equipment.` : 'Return checked. Everything is back on the shelf.');
		await refreshNow();
	}

	/** "Resolve replacement" on a request: open its case on the Unresolved equipment tab. */
	async function openResolve(r: BorrowRequestRecord) {
		resolvingId = r.id;
		try {
			const res = await replacementObligationsAPI.getObligations({ limit: 500 });
			const list: ReplacementObligation[] = res.obligations.filter((o) => o.borrowRequestId === r.id && o.status !== 'replaced');
			if (!list.length) return toastStore.info('Nothing left to replace for this request.');
			openId = null;
			switchTab('issues');
			caseId = list[0].id;
		} catch {
			toastStore.error('Could not load what the student has to replace.');
		} finally {
			resolvingId = null;
		}
	}

	// ── Scan a request slip ──────────────────────────────────────────────────
	let scanOpen = $state(false);
	let scanFound = $state<BorrowRequestRecord | null>(null);
	let scanLooking = $state(false);
	async function onScan(raw: string) {
		const item = /^CHTM-ITEM:(\d+)$/i.exec(raw.trim());
		if (item) {
			scanOpen = false;
			return void goto(`/${role}/inventory?item=${item[1]}`);
		}
		scanLooking = true;
		try {
			scanFound = await borrowRequestsAPI.getById(raw.trim());
		} catch {
			toastStore.error('That QR code is not a request slip.');
		} finally {
			scanLooking = false;
		}
	}
	function openScanned() {
		if (!scanFound) return;
		if (!records.some((r) => r.id === scanFound!.id)) extraRecord = scanFound;
		openId = scanFound.id;
		scanOpen = false;
		scanFound = null;
	}

	// ── Export (superadmin and admin keep the old download) ───────────────────
	function exportCsv() {
		const esc = (v: unknown) => `"${neutralizeFormula(String(v ?? '')).replace(/"/g, '""')}"`;
		const head = ['Request', 'Student', 'Student number', 'Class', 'Status', 'Requested', 'Pickup', 'Due back', 'Purpose', 'Equipment'];
		const lines = rows.map((r) => [reqCode(r.id), studentName(r), studentNo(r.student?.email), classOf(r), statusText(shownStatus(r)), formatDate(r.createdAt), formatDate(r.borrowDate), formatDate(r.returnDate), r.purpose, r.items.map((i) => `${i.quantity}× ${i.name}`).join('; ')].map(esc).join(','));
		const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `requests-${new Date().toLocaleDateString('en-CA')}.csv`;
		a.click();
		URL.revokeObjectURL(a.href);
	}

	const thisYear = new Date().getFullYear();
	const short = (d?: string | null) => (d ? formatDate(d).replace(`, ${thisYear}`, '') : '—');
	const picOf = (it: BorrowRequestItem) => it.picture || pictureCache.get(it.itemId) || '';

	/** What each confirmation says will happen (preview WHATNEXT). */
	function confirmCopy(c: Confirm): { title: string; tone: 'blue' | 'indigo' | 'green' | 'amber' | 'red' | 'violet'; ok: string; next: string[] } {
		const r = c.request;
		const n = r ? studentName(r) : '';
		switch (c.key) {
			case 'bulkApprove':
				return { title: `Approve ${selected.length} ${selected.length === 1 ? 'request' : 'requests'}?`, tone: 'green', ok: 'Approve all', next: ['Each student is told their request was approved', 'The custodian starts preparing the equipment'] };
			case 'approve':
				return { title: `Approve ${r ? reqCode(r.id) : ''}?`, tone: 'green', ok: 'Approve', next: [`${n} is told the request was approved`, 'The request moves to Being prepared for the custodian'] };
			case 'prepare':
				return { title: `Mark ${r ? reqCode(r.id) : ''} ready for pickup?`, tone: 'blue', ok: 'Ready for pickup', next: [`${n} gets a message that it is ready`, 'The request moves to Ready for pickup', 'You can still change it until the student picks it up'] };
			case 'handover':
				return { title: 'Confirm pickup', tone: 'violet', ok: 'Hand over', next: [] };
			case 'remind':
				return { title: 'Send an overdue reminder?', tone: 'amber', ok: 'Send reminder', next: [`${n} gets an email and a notification`, `It is ${r ? daysLate(r) : 0} days past the return date`] };
			case 'cancel':
				return { title: `Cancel ${r ? reqCode(r.id) : ''}?`, tone: 'red', ok: 'Cancel request', next: [`${n} is told the request was cancelled`, 'This cannot be undone'] };
		}
	}
	const early = (r: BorrowRequestRecord | null) => {
		if (!r?.borrowDate) return false;
		const d = new Date(r.borrowDate);
		d.setHours(0, 0, 0, 0);
		const t = new Date();
		t.setHours(0, 0, 0, 0);
		return d.getTime() > t.getTime();
	};
</script>

{#snippet reqCard(r: BorrowRequestRecord)}
	{@const n = studentName(r)}
	<div class="mctx-t">
		<span class="pchip big"><PersonAvatar name={n} photoUrl={r.student?.profilePhotoUrl} size={40} personId={r.studentId} /><span class="pct"><b><RecordLink kind="person" id={r.studentId} label="Open {n}">{n}</RecordLink></b><small>{[studentNo(r.student?.email), classOf(r)].filter(Boolean).join(' · ')}</small></span></span>
		<small class="mref"><RecordLink kind="request" id={r.id} label="Open {reqCode(r.id)}">{reqCode(r.id)}</RecordLink></small>
	</div>
	<div class="mstack">
		{#each r.items.slice(0, 4) as it (it.itemId)}
			<button type="button" class="eph" style="--s:30px;cursor:pointer" title={it.name} aria-label="See the details of {it.name}" onclick={() => openEquipment(it.itemId)}>{#if picOf(it)}<img src={sizedItemImage(picOf(it), 64)} alt="" />{:else}<ItemImagePlaceholder size="sm" />{/if}</button>
		{/each}
		{#if r.items.length > 4}<span>+{r.items.length - 4}</span>{/if}
	</div>
	<dl class="mfacts">
		<div><dt>Pieces</dt><dd>{pieces(r)}</dd></div>
		<div><dt>Due</dt><dd>{short(r.returnDate)}</dd></div>
		<div><dt>Status</dt><dd><span class="badge {statusTone(shownStatus(r))}">{statusText(shownStatus(r))}</span></dd></div>
	</dl>
{/snippet}

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1 data-tour="{role}-requests-header">Requests</h1>
			<p class="sub">{role === 'instructor' ? 'Approve or decline requests, and follow the equipment until it is back.' : role === 'admin' ? 'Approve or decline requests from any class, prepare and hand over the equipment, and check it when it comes back.' : 'Prepare, hand over and receive borrowed equipment.'}</p>
		</div>
		<div class="acts">
			{#if role === 'admin' || role === 'superadmin'}
				<button type="button" class="btn" title="Download the list as a spreadsheet" onclick={exportCsv} disabled={loading}><Download size={16} />Export</button>
			{/if}
			{#if canScan}
				<button type="button" class="btn primary" title="Open a request by scanning its QR code" onclick={() => ((scanOpen = true), (scanFound = null))}><ScanLine size={16} />Scan a request slip</button>
			{/if}
		</div>
	</div>

	<p class="hint"><Info size={16} /><span>{@html HINT[role]}</span></p>

	{#if tab === 'issues'}
		<ReplacementCaseList {role} part="stats" />
	{:else}
	<div class="mbar" data-tour="{role}-requests-stats">
		{#if hasReview}
			<button type="button" class="stat" onclick={() => switchTab('review')}><p class="ml"><span class="dot d-amber"></span>Under review</p><p class="mv">{loading ? '—' : count('review')}</p><p class="mh">waiting for the instructor</p></button>
		{:else}
			<button type="button" class="stat" onclick={() => switchTab('all')}><p class="ml">Total requests</p><p class="mv">{loading ? '—' : records.length}</p><p class="mh">all time</p></button>
		{/if}
		<button type="button" class="stat" onclick={() => switchTab('todo')}><p class="ml">Being prepared</p><p class="mv">{loading ? '—' : count('todo')}</p><p class="mh">approved, to pack</p></button>
		<button type="button" class="stat" onclick={() => switchTab('ready')}><p class="ml">Ready for pickup</p><p class="mv">{loading ? '—' : count('ready')}</p><p class="mh">packed, waiting</p></button>
		<button type="button" class="stat" onclick={() => switchTab('out')}><p class="ml">Currently borrowed</p><p class="mv">{loading ? '—' : count('out')}</p><p class="mh">with students</p></button>
		<button type="button" class="stat" onclick={() => { switchTab('all'); statusFilter = 'overdue'; }}><p class="ml"><span class="dot d-red"></span>Overdue returns</p><p class="mv {overdueCount ? 'c-red' : ''}">{loading ? '—' : overdueCount}</p><p class="mh">past the return date</p></button>
	</div>
	{/if}

	<div class="tabs" role="tablist" aria-label="Request tabs">
		{#if hasReview}
			<button type="button" role="tab" class={tab === 'review' ? 'on' : ''} aria-selected={tab === 'review'} onclick={() => switchTab('review')}>Under review<span class="n">{count('review')}</span></button>
		{/if}
		<button type="button" role="tab" class={tab === 'todo' ? 'on' : ''} aria-selected={tab === 'todo'} onclick={() => switchTab('todo')}>Being prepared<span class="n">{count('todo')}</span></button>
		<button type="button" role="tab" class={tab === 'ready' ? 'on' : ''} aria-selected={tab === 'ready'} onclick={() => switchTab('ready')}>Ready for pickup<span class="n">{count('ready')}</span></button>
		<button type="button" role="tab" class={tab === 'out' ? 'on' : ''} aria-selected={tab === 'out'} onclick={() => switchTab('out')}>Currently borrowed<span class="n">{count('out')}</span></button>
		<button type="button" role="tab" class={tab === 'issues' ? 'on' : ''} aria-selected={tab === 'issues'} onclick={() => switchTab('issues')}>Unresolved equipment<span class="n">{openCases ?? count('issues')}</span></button>
		<button type="button" role="tab" class={tab === 'all' ? 'on' : ''} aria-selected={tab === 'all'} onclick={() => switchTab('all')}>All requests<span class="n">{records.length}</span></button>
	</div>

	{#if tab === 'issues'}
		<ReplacementCaseList {role} bind:openId={caseId} bind:openCount={openCases} />
	{:else}
	<div class="tools">
		<label class="search" data-tour="{role}-requests-search">
			<Search size={16} />
			<input type="search" placeholder="Search by student, request number or equipment" bind:value={query} aria-label="Search requests" />
		</label>
		{#if tab === 'all'}
			<select aria-label="Status" bind:value={statusFilter}>
				{#each STATUS_OPTIONS as [v, l] (v)}<option value={v}>{l}</option>{/each}
			</select>
			<select aria-label="Sort" bind:value={sort}>
				<option value="newest">Newest first</option>
				<option value="status">By status</option>
				<option value="urgent">Overdue first</option>
			</select>
		{:else}
			<select aria-label="Sort" bind:value={sort}>
				<option value="urgent">Overdue first</option>
				<option value="newest">Newest first</option>
			</select>
		{/if}
	</div>

	{#if canBulk && selected.length}
		<div class="callout" style="border-color:var(--line);background:var(--hover);color:var(--text)">
			<CheckCircle2 size={18} />
			<span><b>{selected.length} selected</b></span>
			<button type="button" class="btn sm primary" onclick={() => (confirm = { key: 'bulkApprove', request: null })}><Check size={14} />Approve selected</button>
			<button type="button" class="btn sm" onclick={() => openDecline(records.filter((r) => selected.includes(r.id)))}><X size={14} />Decline selected</button>
			<button type="button" class="btn sm" onclick={() => (selected = [])}>Clear</button>
		</div>
	{/if}

	{#if loading && !records.length}
		<div class="tw"><p class="empty">Loading the requests…</p></div>
	{:else if !rows.length}
		<div class="tw"><p class="empty">{query ? `Nothing matches “${query}”. Try another name, number or equipment.` : statusFilter !== 'all' && tab === 'all' ? 'No requests with that status.' : EMPTY[tab]}</p></div>
	{:else}
		<div class="tw">
			<table>
				<colgroup><col style="width:16%" /><col style="width:34%" /><col style="width:20%" /><col style="width:16%" /><col style="width:170px" /><col style="width:36px" /></colgroup>
				<thead>
					<tr>
						<th>{#if canBulk}<span class="who"><input type="checkbox" checked={allOnPage} onchange={toggleAll} aria-label="Select all on this page" />Request</span>{:else}Request{/if}</th>
						<th>Student</th>
						<th>Due back</th>
						<th>Status</th>
						<th></th>
						<th></th>
					</tr>
				</thead>
				<tbody>
					{#each shown as r (r.id)}
						{@const st = shownStatus(r)}
						{@const nx = nextStep(role, r)}
						{@const late = daysLate(r)}
						{@const n = studentName(r)}
						<tr class="r {st === 'overdue' ? 'tone-red' : ''} {selected.includes(r.id) ? 'sel' : ''}" data-request-id={r.id} tabindex="0" onclick={() => (openId = r.id)} onkeydown={(e) => e.key === 'Enter' && (openId = r.id)}>
							<td data-l="Request">
								<div class="who">
									{#if canBulk}<input type="checkbox" checked={selected.includes(r.id)} onclick={(e) => e.stopPropagation()} onchange={() => toggle(r.id)} aria-label="Select {reqCode(r.id)}" />{/if}
									<div><span class="mono">{reqCode(r.id)}</span><span class="s">{short(r.createdAt)}</span></div>
								</div>
							</td>
							<td data-l="Student">
								<div class="who">
									<PersonAvatar name={n} photoUrl={r.student?.profilePhotoUrl} size={32} personId={r.studentId} />
									<div><span class="b"><RecordLink kind="person" id={r.studentId} label="Open {n}">{n}</RecordLink></span><span class="s">{[studentNo(r.student?.email), classOf(r)].filter(Boolean).join(' · ')}</span></div>
								</div>
							</td>
							<td data-l="Due back">
								{short(r.returnDate)}
								{#if late}<span class="s c-red b">{late} {late === 1 ? 'day' : 'days'} overdue</span>{:else}<span class="s">{r.items.length} equipment · {pieces(r)} {pieces(r) === 1 ? 'piece' : 'pieces'}</span>{/if}
							</td>
							<td data-l="Status"><span class="badge {statusTone(st)}">{statusText(st)}</span></td>
							<td class="rowact">
								{#if nx}
									<button type="button" class="btn sm {st === 'overdue' || nx.key === 'approve' ? 'primary' : ''}" disabled={busy || resolvingId === r.id} onclick={(e) => { e.stopPropagation(); onAction(nx.key, r); }}>{nx.label}</button>
								{/if}
							</td>
							<td class="chev"><ChevronRight size={16} /></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<div class="foot">
				<span>Showing {(currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + shown.length} of {rows.length}{sort === 'urgent' ? ' · overdue first' : ''} · click a row for the full details</span>
				{#if totalPages > 1}
					<span class="pages">
						<button type="button" disabled={currentPage < 2} aria-label="Previous page" onclick={() => (currentPage -= 1)}><ChevronLeft size={14} /></button>
						{#each pageButtons as p, k (k)}
							{#if p === 0}<span class="gap">…</span>{:else}<button type="button" class={p === currentPage ? 'on' : ''} onclick={() => (currentPage = p)}>{p}</button>{/if}
						{/each}
						<button type="button" disabled={currentPage >= totalPages} aria-label="Next page" onclick={() => (currentPage += 1)}><ChevronRight size={14} /></button>
					</span>
				{/if}
			</div>
		</div>
	{/if}
	{/if}

	<RequestPanel request={openRecord} {role} classLabel={openRecord ? classOf(openRecord) : ''} pictures={pictureCache} busy={busy || resolvingId === openId} onclose={() => (openId = null)} {onAction} />

	{#if confirm}
		{@const c = confirmCopy(confirm)}
		{@const r = confirm.request}
		<Dialog open={!!confirm} size="sm" title={c.title} subtitle={r && confirm.key === 'handover' ? reqCode(r.id) : undefined} tone={c.tone} danger={confirm.key === 'cancel'} {busy} onclose={() => (confirm = null)}>
			{#snippet icon()}
				{#if confirm?.key === 'prepare'}<Package size={22} />{:else if confirm?.key === 'handover'}<Hand size={22} />{:else if confirm?.key === 'remind'}<Bell size={22} />{:else if confirm?.key === 'cancel'}<Ban size={22} />{:else}<ThumbsUp size={22} />{/if}
			{/snippet}
			{#snippet context()}{#if r}{@render reqCard(r)}{/if}{/snippet}
			{#if confirm.key === 'handover' && r}
				<ul class="plines">
					{#each r.items as it (it.itemId)}
						<li><button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px" onclick={() => openEquipment(it.itemId)} aria-label="See the details of {it.name}"><span class="eph" style="--s:32px">{#if picOf(it)}<img src={sizedItemImage(picOf(it), 64)} alt="" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span><span class="eqt"><span class="eqn">{it.name}</span>{#if it.specification}<small>{sizeLabel(it.specification)}</small>{/if}</span></button><b>×{it.quantity}</b></li>
					{/each}
				</ul>
				<ul class="mnext">
					<li><User size={15} />Check the student's ID before handing over</li>
					<li><Clock size={15} />Due back {formatDate(r.returnDate)}</li>
					{#if early(r)}<li class="c-amber"><TriangleAlert size={15} />Booked for {formatDate(r.borrowDate)}, not today: you are handing it over early</li>{/if}
				</ul>
			{:else}
				<ul class="mnext">
					{#each c.next as line (line)}<li>{#if /cannot/.test(line)}<TriangleAlert size={15} />{:else}<Check size={15} />{/if}{line}</li>{/each}
				</ul>
			{/if}
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (confirm = null)} disabled={busy}>Cancel</button>
				<button type="button" class="btn {confirm?.key === 'cancel' ? 'danger' : 'primary'}" onclick={runConfirm} disabled={busy}>{#if confirm?.key === 'cancel'}<Ban size={15} />{:else}<Check size={15} />{/if}{busy ? 'Saving…' : c.ok}</button>
			{/snippet}
		</Dialog>
	{/if}

	{#if declineFor}
		{@const one = declineFor.length === 1 ? declineFor[0] : null}
		<Dialog open={!!declineFor} title={one ? `Decline ${reqCode(one.id)}?` : `Decline ${declineFor.length} requests?`} subtitle="The student sees the reason and the message." tone="red" danger {busy} onclose={() => (declineFor = null)}>
			{#snippet icon()}<X size={22} />{/snippet}
			{#snippet context()}{#if one}{@render reqCard(one)}{:else}<div class="mctx-t"><b>{declineFor?.length} requests</b><small>{declineFor?.map((r) => studentName(r)).slice(0, 3).join(', ')}{(declineFor?.length ?? 0) > 3 ? ' and others' : ''}</small></div>{/if}{/snippet}
			<label class="fld full"><span>Reason <em>*</em></span>
				<select value={declineReason} onchange={(e) => pickReason((e.target as HTMLSelectElement).value)}>
					<option value="" disabled>Choose a reason</option>
					{#each DECLINE_REASONS as x (x.label)}<option value={x.label}>{x.label}</option>{/each}
				</select>
			</label>
			<label class="fld full"><span>Message to the student</span><textarea rows="4" bind:value={declineText} placeholder="Choose a reason to fill this in, then edit it if you like"></textarea><small>Sent with the decline. The student can appeal once.</small></label>
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (declineFor = null)} disabled={busy}>Cancel</button>
				<button type="button" class="btn danger" onclick={runDecline} disabled={busy || !declineReason}><X size={15} />{busy ? 'Saving…' : declineFor && declineFor.length > 1 ? `Decline ${declineFor.length}` : 'Decline'}</button>
			{/snippet}
		</Dialog>
	{/if}

	{#if scanOpen}
		<Dialog open={scanOpen} size="sm" title="Scan QR code" subtitle="Point the camera at the student's request slip, or an equipment label." tone="pink" onclose={() => ((scanOpen = false), (scanFound = null))}>
			{#snippet icon()}<ScanLine size={22} />{/snippet}
			{#if scanLooking}
				<p class="pnote">Looking up the request…</p>
			{:else if scanFound}
				{@const sf = scanFound}
				<div class="pickrow"><span class="thumb c-green"><Check size={16} /></span><div><b>Request found · {reqCode(sf.id)}</b><small>{studentName(sf)} · {statusText(shownStatus(sf))} · due {short(sf.returnDate)}</small></div></div>
			{:else}
				<div style="grid-column:1/-1"><QrScanner onResult={onScan} /></div>
			{/if}
			{#snippet footer()}
				{#if scanFound}<button type="button" class="btn" onclick={() => (scanFound = null)}>Scan again</button>{/if}
				<button type="button" class="btn" onclick={() => ((scanOpen = false), (scanFound = null))}>Close</button>
				{#if scanFound}<button type="button" class="btn primary" onclick={openScanned}><Check size={15} />Open request</button>{/if}
			{/snippet}
		</Dialog>
	{/if}
</div>

{#if inspecting}
	<ItemInspectionModal
		items={inspectionItems}
		requestId={reqCode(inspecting.id)}
		studentName={studentName(inspecting)}
		leaderName={inspecting.instructor?.fullName ?? ''}
		sessionDate={inspecting.borrowDate}
		onSubmit={submitInspection}
		onCancel={() => (inspecting = null)}
	/>
{/if}

