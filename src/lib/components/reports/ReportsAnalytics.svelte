<script lang="ts">
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	/**
	 * Reports & Analytics, shared by every role that has it (admin, custodian,
	 * superadmin, instructor). The route pages only pass their wording and the
	 * onboarding-tour anchor prefix; behaviour is identical everywhere.
	 */
	import { formatDate } from '$lib/utils/dates';
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { get } from 'svelte/store';
	import { authStore } from '$lib/stores/auth';
	import { browser } from '$app/environment';
	import {
		fetchAnalytics,
		fetchAnalyticsSummary,
		peekCachedAnalytics,
		subscribeToAnalyticsChanges,
		type AnalyticsReport,
		type AnalyticsPeriod
	} from '$lib/api/analyticsReports';
	import { hasSeed } from '$lib/ssr/pageSeed';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';
	import { classCodesAPI, type ClassCodeResponse } from '$lib/api/classCodes';
	import { usersAPI, type UserResponse } from '$lib/api/users';
	import AnalyticsExportModal, {
		type AnalyticsExportConfig,
		type ExportSection
	} from '$lib/components/reports/AnalyticsExportModal.svelte';
	import { toastStore } from '$lib/stores/toast';
	import { downloadAnalyticsExcel, printAnalyticsPdf, EXPORT_SECTION_LIST } from '$lib/utils/analyticsExcel';
	import { user } from '$lib/stores/auth';
	import ReportsSkeletonLoader from '$lib/components/ui/ReportsSkeletonLoader.svelte';
	import { Download, ChevronDown, Check, ChevronRight } from 'lucide-svelte';
	import ReportPanel, { type PanelDetail } from '$lib/components/reports/ReportPanel.svelte';

	import ReportDetailModal from '$lib/components/reports/ReportDetailModal.svelte';
	import { openReportDetail, statusBadge as detailStatusBadge, type ReportDetail } from '$lib/components/reports/reportDetail.svelte';
	import { statusBadge } from '$lib/utils/statusDisplay';
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import FocusNote from '$lib/components/reports/FocusNote.svelte';
	import ReportSwitch from '$lib/components/reports/ReportSwitch.svelte';
	import BorrowingRegister from '$lib/components/reports/BorrowingRegister.svelte';
	import OutAndOverdue from '$lib/components/reports/OutAndOverdue.svelte';
	import DamageReplacements from '$lib/components/reports/DamageReplacements.svelte';
	import PeopleReport from '$lib/components/reports/PeopleReport.svelte';
	import DonationsReport from '$lib/components/reports/DonationsReport.svelte';
	import EquipmentChanges from '$lib/components/reports/EquipmentChanges.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import { downloadCsv } from '$lib/utils/csv';
	import { titleCase, reportTable } from '$lib/components/reports/reportTable.svelte';
	import { reportTableUrl, type ReportScope, type PeopleView, type RegisterReport, type RegisterFocus, type OutFocus, type RegisterDrill } from '$lib/api/reportTables';
	import { statusLabel } from '$lib/utils/statusDisplay';
	import { borrowedItemDetail } from '$lib/components/reports/reportDetailBuilders';
	import OverviewCards from '$lib/components/reports/OverviewCards.svelte';

	interface Props {
		title?: string;
		subtitle?: string;
		/** Browser tab title; omitted when the route sets its own. */
		documentTitle?: string | null;
		/** Onboarding-tour anchor prefix, e.g. `admin-analytics` → `admin-analytics-header`. */
		tourId?: string | null;
	}

	let {
		title = 'Reports',
		subtitle = 'Professional borrowing and inventory analytics',
		documentTitle = null,
		tourId = null
	}: Props = $props();

	function tour(part: string): string | undefined {
		return tourId ? `${tourId}-${part}` : undefined;
	}

	type Tab = 'overview' | 'borrowing' | 'people' | 'equipment';
	type BorrowView = 'register' | 'out' | 'damage';
	type EquipView = 'list' | 'changes' | 'donations';

	/** Tab ids from before the redesign (links, remembered views) → the tab that holds them now. */
	function toTab(id: string | null | undefined): Tab {
		if (id === 'borrowing' || id === 'returns' || id === 'processed' || id === 'walk-in') return 'borrowing';
		if (id === 'students' || id === 'people') return 'people';
		if (id === 'inventory' || id === 'equipment') return 'equipment';
		return 'overview';
	}

	const TAB_LIST = [
		{ id: 'overview', label: 'Overview' },
		{ id: 'borrowing', label: 'Borrowing' },
		{ id: 'people', label: 'People' },
		{ id: 'equipment', label: 'Equipment' }
	] as const satisfies readonly { id: Tab; label: string }[];
	type DatePreset = 'today' | 'last7' | 'mtd' | 'month' | 'custom';

	const saved = recallView<{
		activeTab: string;
		borrowView: BorrowView;
		equipView: EquipView;
		peopleView: PeopleView;
		period: AnalyticsPeriod;
		datePreset: DatePreset;
		customFrom: string;
		customTo: string;
		selectedMonth: string;
		selectedClassCodeId: string;
		selectedInstructorId: string;
		selectedStudentId: string;
		selectedCustodianId: string;
	}>();

	const initialTo = todayISO();
	const initialFrom = monthStartISO();
	// The range the page opens on: the default month-to-date, or the remembered
	// one. Presets relative to today are re-anchored, in case the day changed.
	const startPeriod: AnalyticsPeriod = saved.period ?? 'month';
	const startPreset: DatePreset = saved.datePreset ?? 'mtd';
	const startMonth = saved.selectedMonth ?? initialTo.slice(0, 7);
	const startFrom =
		startPreset === 'today' ? initialTo : startPreset === 'mtd' ? initialFrom : (saved.customFrom ?? initialFrom);
	const startTo =
		startPreset === 'today' || startPreset === 'mtd' || (startPreset === 'month' && startMonth === initialTo.slice(0, 7))
			? initialTo
			: (saved.customTo ?? initialTo);
	// No `browser` guard: on a full page load the peek returns the server-rendered
	// report for the default view (month-to-date), so the server and the hydrating
	// client render the same first screen. The dates match on both sides because
	// the server runs in the app's timezone (hooks.server.ts sets TZ). The view
	// memory is empty on the server and on a full load, so only an in-app return
	// peeks a remembered range (same params as loadReport).
	const initialReport = peekCachedAnalytics({
		period: startPeriod,
		from: startFrom || undefined,
		to: startTo || undefined,
		classCodeId: saved.selectedClassCodeId || undefined,
		instructorId: saved.selectedInstructorId || undefined,
		studentId: saved.selectedStudentId || undefined,
		custodianId: saved.selectedCustodianId || undefined
	});
	// Server data (not a client cache hit): the mount load still runs, in the
	// background, so it lands in the client cache (answered from the seed).
	const initialFromServer = !!initialReport && hasSeed();

	// Raw, not deep-reactive: the report is only ever replaced whole, and deep
	// proxies made every read of its (large) lists ~100x slower, e.g. when a
	// detail modal scans itemEntries on open.
	let report = $state.raw<AnalyticsReport | null>(initialReport);
	let summaryReport = $state.raw<Partial<AnalyticsReport> | null>(null);
	// Walk-in transactions come from the shared analytics payload (all staff roles see them).
	const walkInSource = $derived(report?.walkIns ?? summaryReport?.walkIns ?? null);
	let loading = $state(!initialReport);
	let overviewLoading = $state(!initialReport);
	let error = $state<string | null>(null);
	let unsubscribeSSE: (() => void) | null = null;
	let hasMounted = false;
	let pendingLoadTimer: ReturnType<typeof setTimeout> | null = null;

	let activeTab = $state<Tab>(toTab(saved.activeTab));
	let borrowView = $state<BorrowView>(saved.borrowView ?? 'register');
	let equipView = $state<EquipView>(saved.equipView ?? 'list');
	let peopleView = $state<PeopleView>(saved.peopleView ?? 'students');
	let showFilters = $state(false);

	let period = $state<AnalyticsPeriod>(startPeriod);
	let datePreset = $state<DatePreset>(startPreset);
	let customFrom = $state(startFrom);
	let customTo = $state(startTo);
	/** The calendar month shown by the "By Month" preset, as yyyy-mm. */
	let selectedMonth = $state(startMonth);

	// Dropdown filter options
	let classCodes = $state<ClassCodeResponse[]>([]);
	// Instructors report on their own classes only (the server enforces it).
	const isInstructor = get(authStore).user?.role === 'instructor';
	/** /custodian, /admin, …: links report rows to that role's inventory page. */
	const roleBase = `/${get(authStore).user?.role ?? 'custodian'}`;
	/** The loaded report's range as local yyyy-mm-dd dates. */
	const reportFrom = $derived(report?.meta?.from ? localISO(new Date(report.meta.from)) : '');
	const reportTo = $derived(report?.meta?.to ? localISO(new Date(report.meta.to)) : '');
	let instructors = $state<UserResponse[]>([]);
	let students = $state<UserResponse[]>([]);
	let custodians = $state<UserResponse[]>([]);

	// Selections
	let selectedClassCodeId = $state<string>(saved.selectedClassCodeId ?? '');
	let selectedInstructorId = $state<string>(saved.selectedInstructorId ?? '');
	let selectedStudentId = $state<string>(saved.selectedStudentId ?? '');
	let selectedCustodianId = $state<string>(saved.selectedCustodianId ?? '');

	// Export scope — defaults to the page filters when the modal opens, but can
	// be changed to a single class / student (or "All") just for the export.
	let exportClassCodeId = $state<string>('');
	let exportStudentId = $state<string>('');
	let exportInstructorId = $state<string>('');
	let exportCustodianId = $state<string>('');

	function openExportModal() {
		exportClassCodeId = selectedClassCodeId;
		exportStudentId = selectedStudentId;
		exportInstructorId = selectedInstructorId;
		exportCustodianId = selectedCustodianId;
		showExportModal = true;
	}

	const numberFmt = new Intl.NumberFormat();

	// ── Details behind the figures ──────────────────────────────────────────
	/** Every request line in the period; the full report carries it. */
	const detailEntries = $derived(report?.borrowRequests?.itemEntries ?? []);




	/** yyyy-mm-dd in the user's own timezone; toISOString() is UTC and can shift the day. */
	function localISO(d: Date): string {
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	}

	function todayISO(): string {
		return localISO(new Date());
	}

	function monthStartISO(): string {
		const d = new Date();
		return localISO(new Date(d.getFullYear(), d.getMonth(), 1));
	}

	function daysAgoISO(days: number): string {
		const d = new Date();
		d.setDate(d.getDate() - days);
		return localISO(d);
	}

	function monthLabel(ym: string): string {
		const [y, m] = ym.split('-').map(Number);
		return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
	}

	/** Show one whole calendar month; the current month stops at today. */
	function applyMonth(ym: string): void {
		if (!/^\d{4}-\d{2}$/.test(ym) || ym > todayISO().slice(0, 7)) return;
		const [y, m] = ym.split('-').map(Number);
		const lastDay = localISO(new Date(y, m, 0));
		selectedMonth = ym;
		datePreset = 'month';
		period = 'month';
		customFrom = `${ym}-01`;
		customTo = lastDay > todayISO() ? todayISO() : lastDay;
		scheduleLoad();
	}

	/** ‹ and ›: step a month back or forward from the month on screen. */
	function shiftMonth(delta: number): void {
		const base = datePreset === 'month' ? selectedMonth : (customTo || todayISO()).slice(0, 7);
		const [y, m] = base.split('-').map(Number);
		applyMonth(localISO(new Date(y, m - 1 + delta, 1)).slice(0, 7));
	}

	const canGoForward = $derived(
		datePreset === 'month' ? selectedMonth < todayISO().slice(0, 7) : (customTo || todayISO()).slice(0, 7) < todayISO().slice(0, 7)
	);

	// Period menu: closes on a click outside it or Escape.
	let showPeriodMenu = $state(false);
	let periodMenuEl = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!showPeriodMenu) return;
		const onDown = (e: PointerEvent) => {
			if (periodMenuEl && !periodMenuEl.contains(e.target as Node)) showPeriodMenu = false;
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') showPeriodMenu = false;
		};
		document.addEventListener('pointerdown', onDown);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('pointerdown', onDown);
			document.removeEventListener('keydown', onKey);
		};
	});

	function formatRangeLabel(): string {
		if (datePreset === 'today') return 'Today';
		if (datePreset === 'month') return monthLabel(selectedMonth);
		if (datePreset === 'last7') return 'Last 7 days';
		if (datePreset === 'mtd') return `${monthLabel(todayISO().slice(0, 7))} so far`;
		if (customFrom && customTo) {
			const fromLabel = formatDate(customFrom + 'T00:00:00');
			const toLabel = formatDate(customTo + 'T00:00:00');
			return `${fromLabel} to ${toLabel}`;
		}
		return 'Custom Range';
	}


	/** Period and filters shared by the table reports. */
	const scope = $derived<ReportScope>({
		period,
		from: customFrom || undefined,
		to: customTo || undefined,
		classCodeId: selectedClassCodeId || undefined,
		instructorId: selectedInstructorId || undefined,
		studentId: selectedStudentId || undefined,
		custodianId: selectedCustodianId || undefined
	});
	/** Changes when the page reloads after a live change, so the tables reload too. */
	const refreshKey = $derived(report?.meta?.generatedAt ?? null);
	const rangeSlug = $derived(`${customFrom || daysAgoISO(7)}-to-${customTo || todayISO()}`);
	const activeFilterCount = $derived(
		[selectedClassCodeId, selectedInstructorId, selectedStudentId, selectedCustodianId].filter(Boolean).length
	);
	function clearFilters(): void {
		selectedClassCodeId = '';
		selectedInstructorId = '';
		selectedStudentId = '';
		selectedCustodianId = '';
	}
	/** "all classes" or what the filters narrow the page to. */
	const scopeLabel = $derived.by(() => {
		const parts: string[] = [];
		const cls = classCodes.find((c) => String(c.id) === selectedClassCodeId);
		if (cls) parts.push(`${cls.courseCode} - ${cls.section}`);
		const inst = instructors.find((u) => String(u.id) === selectedInstructorId);
		if (inst) parts.push(`${inst.firstName} ${inst.lastName}`);
		const stud = students.find((u) => String(u.id) === selectedStudentId);
		if (stud) parts.push(`${stud.firstName} ${stud.lastName}`);
		const cust = custodians.find((u) => String(u.id) === selectedCustodianId);
		if (cust) parts.push(`handled by ${cust.firstName} ${cust.lastName}`);
		if (parts.length) return parts.join(' · ');
		return isInstructor ? 'all my classes' : 'all classes';
	});
	/** Equipment list: none available first, then running low. */
	const reorderRows = $derived(
		[...(report?.inventory?.stockAlerts ?? [])].sort((a, b) => (a.status === b.status ? 0 : a.status === 'out' ? -1 : 1))
	);
	/** "None available" / "Running low" cards narrow the list to that status. */
	let reorderFocus = $state<'' | 'out' | 'low'>('');
	const reorderList = $derived(reorderFocus ? reorderRows.filter((a) => (reorderFocus === 'out' ? a.status === 'out' : a.status !== 'out')) : reorderRows);
	function pickReorder(f: 'out' | 'low') {
		reorderFocus = reorderFocus === f ? '' : f;
		reorderPage = 1;
	}
	/** "Equipment value": what each category is worth. */
	function valueDetail() {
		const v = report?.inventory?.valuation;
		openReportDetail({
			title: 'Equipment value',
			subtitle: 'Pieces on the shelf and out, at their unit price',
			stat: { label: 'Total value', value: pesoFmt.format(v?.totals?.value ?? 0) },
			fields: [
				{ label: 'Equipment with a price', value: `${v?.totals?.priced ?? 0} of ${v?.totals?.items ?? 0}` },
				{ label: 'Pieces counted', value: numberFmt.format(v?.totals?.units ?? 0) }
			],
			note: (v?.totals?.priced ?? 0) < (v?.totals?.items ?? 0) ? { label: 'Missing prices', text: 'Equipment without a unit price counts as zero. Add prices in the inventory for a fuller total.' } : undefined,
			sections: [
				{
					title: 'By category',
					empty: 'No equipment has a price yet.',
					rows: (v?.categories ?? []).map((c) => ({
						title: c.category,
						subtitle: `${c.priced} of ${c.items} priced · ${numberFmt.format(c.units)} pieces`,
						right: pesoFmt.format(c.value)
					}))
				}
			]
		});
	}

	// Summary cards that open a Borrowing list already narrowed to their rows.
	let registerFocus = $state<RegisterFocus>('');
	let registerRequestsOnly = $state(false);
	let outFocus = $state<OutFocus>('');
	let registerDrill = $state<RegisterDrill | null>(null);
	function openBorrowing(view: 'register' | 'out', focus: RegisterFocus | OutFocus = '', requestsOnly = false, drill: RegisterDrill | null = null) {
		registerDrill = view === 'register' ? drill : null;
		registerFocus = view === 'register' ? (focus as RegisterFocus) : '';
		outFocus = view === 'out' ? (focus as OutFocus) : '';
		registerRequestsOnly = requestsOnly;
		borrowView = view;
		activeTab = 'borrowing';
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}
	let reorderPage = $state(1);
	let reorderOpen = $state<string | null>(null);
	let reorderDetail = $state.raw<PanelDetail | null>(null);
	function showReorder(a: (typeof reorderRows)[number]): void {
		reorderOpen = String(a._id);
		reorderDetail = {
			title: titleCase(a.itemName ?? a.name),
			subtitle: [a.specification, a.category].filter(Boolean).join(' · '),
			media: { kind: 'equipment', id: String(a._id), name: titleCase(a.itemName ?? a.name), picture: a.picture ?? null },
			badge: { label: a.status === 'out' ? 'None available' : 'Running low', cls: a.status === 'out' ? statusBadge('overdue') : statusBadge('pending_instructor') },
			sections: [
				{
					title: 'Right now',
					rows: [
						{ label: 'On the shelf', value: String(a.onShelf ?? a.quantity), tone: (a.onShelf ?? a.quantity) ? undefined : 'red' },
						{ label: 'Borrowed', value: String(a.onLoan ?? 0) }
					]
				}
			],
			action: { label: 'Open this equipment in the inventory', href: `${roleBase}/inventory?item=${a.itemId ?? a._id}` }
		};
	}
	const topCategory = $derived(
		[...(report?.inventory?.valuation?.categories ?? [])].sort((a, b) => b.value - a.value)[0] ?? null
	);
	function downloadReorder(): void {
		downloadCsv(`running-out-${rangeSlug}.csv`, ['Equipment', 'Category', 'On the shelf', 'Borrowed', 'Status'],
			reorderRows.map((a) => [(a.itemName ?? a.name) + (a.specification ? ` · ${a.specification}` : ''), a.category, a.onShelf ?? a.quantity, a.onLoan ?? 0, a.status === 'out' ? 'None available' : 'Running low']));
	}
	const pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });

	const exportUserName = $derived.by(() => {
		const u = $user;
		return u ? `${u.firstName} ${u.lastName}`.trim().toUpperCase() : '';
	});

	function applyPreset(preset: DatePreset): void {
		datePreset = preset;
		if (preset === 'today') {
			period = 'week';
			customFrom = todayISO();
			customTo = todayISO();
		} else if (preset === 'last7') {
			period = 'week';
			customFrom = '';
			customTo = '';
		} else if (preset === 'mtd') {
			period = 'month';
			customFrom = monthStartISO();
			customTo = todayISO();
		} else if (preset === 'month') {
			applyMonth(selectedMonth);
			return;
		} else {
			customFrom = customFrom || monthStartISO();
			customTo = customTo || todayISO();
		}
		scheduleLoad();
	}

	function scheduleLoad(forceRefresh = false): void {
		if (!hasMounted) return;
		if (pendingLoadTimer) clearTimeout(pendingLoadTimer);

		// fetch a lightweight summary immediately for faster UI feedback
		void (async () => {
			try {
				const s = await fetchAnalyticsSummary({
					period,
					from: customFrom || undefined,
					to: customTo || undefined,
					classCodeId: selectedClassCodeId || undefined,
					instructorId: selectedInstructorId || undefined,
					studentId: selectedStudentId || undefined,
					custodianId: selectedCustodianId || undefined,
					forceRefresh
				});
				summaryReport = s as Partial<AnalyticsReport>;
			} catch (err) {
				console.error('[Reports] Failed to load summary', err);
			}
		})();

		pendingLoadTimer = setTimeout(() => {
			pendingLoadTimer = null;
			void loadReport(forceRefresh);
		}, 150);
	}

	/** `background`: the report is already on screen; refresh without skeletons. */
	async function loadReport(forceRefresh = false, background = false): Promise<void> {
		if (!browser) return;
		error = null;

		const hasCache = !!report;

		try {
			// 1. Overview
			if (!background && (forceRefresh || !summaryReport)) {
				overviewLoading = true;
			}
			const overviewResult = await Promise.allSettled([
				fetchAnalyticsSummary({
					period,
					from: customFrom || undefined,
					to: customTo || undefined,
					classCodeId: selectedClassCodeId || undefined,
					instructorId: selectedInstructorId || undefined,
					studentId: selectedStudentId || undefined,
					custodianId: selectedCustodianId || undefined,
					forceRefresh
				})
			]);
			if (overviewResult[0].status === 'fulfilled') {
				summaryReport = overviewResult[0].value as Partial<AnalyticsReport>;
			}
			overviewLoading = false;

			// 2. Full report. Every tab reads the same payload, so fetch it once.
			if (forceRefresh || !hasCache) {
			}
			const [fullResult] = await Promise.allSettled([
				fetchAnalytics({
					period,
					from: customFrom || undefined,
					to: customTo || undefined,
					classCodeId: selectedClassCodeId || undefined,
					instructorId: selectedInstructorId || undefined,
					studentId: selectedStudentId || undefined,
					custodianId: selectedCustodianId || undefined,
					forceRefresh
				})
			]);
			if (fullResult.status === 'fulfilled') {
				report = fullResult.value;
			} else if (!report) {
				throw fullResult.reason;
			}
		} catch (err) {
			console.error('[Reports] Sequential load failed:', err);
			error = err instanceof Error ? err.message : 'Failed to load analytics';
			toastStore.error(error, 'Analytics');
		} finally {
			overviewLoading = false;
			loading = false;
		}
	}

	const totalRequests = $derived(
		(report?.borrowRequests ?? summaryReport?.borrowRequests)?.statusBreakdown?.reduce(
			(s, i) => s + i.count,
			0
		) ?? 0
	);
	const overdueCount = $derived(
		report?.borrowRequests?.overdueCount ?? summaryReport?.borrowRequests?.overdueCount ?? 0
	);
	const inventorySummary = $derived(
		(report?.inventory ?? summaryReport?.inventory)?.summary ?? {
			currentCount: 0,
			eomCount: 0,
			variance: 0,
			donations: 0,
			requiredCount: 0,
			lowStockCount: 0
		}
	);
	const topBorrowedOverview = $derived(
		((report?.borrowRequests ?? summaryReport?.borrowRequests)?.itemsBorrowed ?? []).slice(0, 6)
	);







	/** Headline numbers: the register summary (same figures as Borrowing → All borrowing). */
	const kpiReport = reportTable<RegisterReport>(() => reportTableUrl('register', scope, { per_page: 5 }), () => refreshKey);
	const kpi = $derived(kpiReport.data?.summary ?? null);

	/** Pieces borrowed in the period (all items, all requests). */
	const unitsBorrowed = $derived(
		((report?.borrowRequests ?? summaryReport?.borrowRequests)?.itemsBorrowed ?? []).reduce((n, i) => n + (i.totalQuantity ?? 0), 0)
	);
	const topBorrowedMax = $derived(
		topBorrowedOverview.length > 0
			? Math.max(...topBorrowedOverview.map((item) => item.totalQuantity), 1)
			: 1
	);

	function getBorrowStatusColor(status: string): string {
		const key = status.toLowerCase();
		if (key === 'returned') return '#10b981';
		if (key === 'borrowed' || key === 'active') return '#ec4899';
		if (key === 'approved' || key === 'ready') return '#3b82f6';
		if (key === 'cancelled' || key === 'rejected') return '#94a3b8';
		if (key === 'missing') return '#f43f5e';
		return '#a855f7';
	}

	const statusChartSeries = $derived.by(() => {
		const rows = (report?.borrowRequests ?? summaryReport?.borrowRequests)?.statusBreakdown ?? [];
		const total = rows.reduce((sum, row) => sum + row.count, 0);
		if (total === 0)
			return [] as Array<{ status: string; count: number; pct: number; color: string }>;
		return rows
			.map((row) => ({
				status: row.status,
				count: row.count,
				pct: (row.count / total) * 100,
				color: getBorrowStatusColor(row.status)
			}))
			.sort((a, b) => b.count - a.count);
	});





	onMount(() => {
		hasMounted = true;
		// Load dropdown options asynchronously
		void (async () => {
			try {
				if (isInstructor) {
					// Their classes, and the students enrolled in them.
					const res = await fetch('/api/class-codes/my-classes', { credentials: 'include' });
					const mine = res.ok ? ((await res.json()).classCodes ?? []) : [];
					classCodes = mine;
					const enrolled = new Set<string>(mine.flatMap((c: { studentIds?: string[] }) => c.studentIds ?? []));
					const studRes = await usersAPI.getAll({ role: 'student', limit: 1000 });
					students = studRes.users.filter((u) => enrolled.has(String(u.id)));
					return;
				}

				const classRes = await classCodesAPI.getAll({ limit: 1000 });
				classCodes = classRes.classCodes;

				const instRes = await usersAPI.getAll({ role: 'instructor', limit: 1000 });
				instructors = instRes.users;

				const studRes = await usersAPI.getAll({ role: 'student', limit: 1000 });
				students = studRes.users;

				const custRes = await usersAPI.getAll({ role: 'custodian', limit: 1000 });
				custodians = custRes.users;
			} catch (e) {
				console.error('Failed to load filter options', e);
			}
		})();

		// Deep link: ?tab=<id> opens that tab (e.g. dashboard "Details" links).
		const tabParam = get(page).url.searchParams.get('tab');
		if (tabParam) {
			activeTab = toTab(tabParam);
			if (tabParam === 'returns' || tabParam === 'processed' || tabParam === 'walk-in') borrowView = 'register';
		}

		// Inventory figures are compared against the shelf, so a deep link to it
		// always revalidates; otherwise the cached report is fine until a change.
		if (!initialReport || tabParam === 'inventory') {
			void loadReport(tabParam === 'inventory');
		} else if (initialFromServer) {
			void loadReport(false, true);
		}
		unsubscribeSSE = subscribeToAnalyticsChanges(() => scheduleLoad(true));
		return () => {
			if (pendingLoadTimer) clearTimeout(pendingLoadTimer);
			unsubscribeSSE?.();
		};
	});

	$effect(() => {
		selectedClassCodeId;
		selectedInstructorId;
		selectedStudentId;
		selectedCustodianId;
		if (hasMounted) {
			scheduleLoad();
		}
	});

	rememberView(() => ({
		activeTab,
		borrowView,
		equipView,
		peopleView,
		period,
		datePreset,
		customFrom,
		customTo,
		selectedMonth,
		selectedClassCodeId,
		selectedInstructorId,
		selectedStudentId,
		selectedCustodianId
	}));

	// ─── Export ───────────────────────────────────────────────────────────

	let exporting = $state(false);

	// What each section contains; the Excel and PDF files are built from the same list.
	const EXPORT_SECTIONS: ExportSection[] = EXPORT_SECTION_LIST;

	const classOptions = $derived(
		classCodes.map((c) => ({ id: c.id, label: `${c.courseCode} - ${c.section} (${c.code})` }))
	);
	const studentOptions = $derived(students.map((s) => ({ id: s.id, label: `${s.firstName} ${s.lastName}` })));
	const instructorOptions = $derived(instructors.map((i) => ({ id: i.id, label: `${i.firstName} ${i.lastName}` })));
	const custodianOptions = $derived(custodians.map((c) => ({ id: c.id, label: `${c.firstName} ${c.lastName}` })));
	// Walk-in borrowers (registered students or guests) seen in the loaded data.
	const walkInPeopleOptions = $derived(
		Array.from(
			new Map(
				(walkInSource?.transactions ?? []).map((w) => [
					w.studentName,
					{ id: w.studentName, label: w.studentId ? `${w.studentName} · ${w.studentId}` : w.studentName }
				])
			).values()
		)
	);

	async function handleGenerate(cfg: AnalyticsExportConfig) {
		if (!report || exporting) return;
		exporting = true;
		try {
			const params = new URLSearchParams();
			if (cfg.timeframeMode === 'current') {
				params.set('period', period);
				if (customFrom) params.set('from', customFrom);
				if (customTo) params.set('to', customTo);
			} else {
				params.set('period', 'month');
				if (cfg.customFrom) params.set('from', cfg.customFrom);
				if (cfg.customTo) params.set('to', cfg.customTo);
			}
			for (const id of cfg.classIds) params.append('class_code_id[]', id);
			for (const id of cfg.instructorIds) params.append('instructor_id[]', id);
			for (const id of cfg.studentIds) params.append('student_id[]', id);
			for (const id of cfg.custodianIds) params.append('custodian_id[]', id);
			for (const p of cfg.walkInPersons) params.append('walk_in_person[]', p);
			for (const key of cfg.sections) params.append('sections[]', key);

			const res = await fetch(`/api/reports/analytics?${params.toString()}`, { credentials: 'include' });
			if (!res.ok) throw new Error('Export failed');
			const data = (await res.json()) as AnalyticsReport;

			const rangeLabel =
				cfg.timeframeMode === 'custom' && cfg.customFrom && cfg.customTo
					? `${cfg.customFrom} – ${cfg.customTo}`
					: formatRangeLabel();
			const u = get(user);
			if (cfg.format === 'pdf') {
				printAnalyticsPdf({
					report: data,
					rangeLabel,
					filtersLabel: data?.meta?.filtersLabel ?? 'All',
					userName: u ? `${u.firstName} ${u.lastName}`.trim() : '',
					sections: cfg.sections
				});
				toastStore.success('Report ready. Choose "Save as PDF" in the print window.');
				showExportModal = false;
				return;
			}
			await downloadAnalyticsExcel({
				report: data,
				rangeLabel,
				filtersLabel: data?.meta?.filtersLabel ?? 'All',
				userName: u ? `${u.firstName} ${u.lastName}`.trim().toUpperCase() : '',
				sections: cfg.sections,
				fileName: `chtm-cooks-analytics-${todayISO()}.xlsx`
			});
			toastStore.success('Report exported as Excel file');
			showExportModal = false;
		} catch {
			toastStore.error('Failed to export report. Please try again.');
		} finally {
			exporting = false;
		}
	}
	let showExportModal = $state(false);
</script>

<svelte:head>
	{#if documentTitle}<title>{documentTitle}</title>{/if}
</svelte:head>

<div class="space-y-5">
	<!-- Header: title, then period, filters and export in one row -->
	<div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between" data-tour={tour('header')}>
		<div class="min-w-0">
			<h1 class="text-2xl font-bold text-gray-900 sm:text-3xl">{title}</h1>
			<p class="mt-1 text-sm text-gray-600">{formatRangeLabel()} · {scopeLabel}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2" data-tour={tour('filters')}>
			<div class="relative flex items-center gap-1.5" bind:this={periodMenuEl}>
				<button type="button" onclick={() => shiftMonth(-1)} class="flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50" aria-label="Previous month">‹</button>
				<button
					type="button"
					onclick={() => (showPeriodMenu = !showPeriodMenu)}
					aria-expanded={showPeriodMenu}
					aria-haspopup="true"
					class="flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-semibold text-gray-800 hover:bg-gray-50"
				>
					{formatRangeLabel()}
					<ChevronDown size={14} class="text-gray-600" />
				</button>
				<button type="button" onclick={() => shiftMonth(1)} disabled={!canGoForward} class="flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40" aria-label="Next month">›</button>

				{#if showPeriodMenu}
					<div class="absolute top-full left-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white p-2 shadow-lg" role="menu">
						{#each [{ id: 'today', label: 'Today' }, { id: 'last7', label: 'Last 7 days' }, { id: 'mtd', label: 'This month so far' }, { id: 'month', label: 'A whole month' }, { id: 'custom', label: 'Custom dates' }] as option}
							<button
								type="button"
								role="menuitemradio"
								aria-checked={datePreset === option.id}
								onclick={() => {
									applyPreset(option.id as DatePreset);
									if (option.id !== 'month' && option.id !== 'custom') showPeriodMenu = false;
								}}
								class="flex min-h-10 w-full items-center justify-between rounded-lg px-3 text-left text-sm {datePreset === option.id ? 'bg-pink-50 font-semibold text-pink-700' : 'text-gray-700 hover:bg-gray-50'}"
							>
								{option.label}
								{#if datePreset === option.id}<Check size={15} />{/if}
							</button>
						{/each}
						{#if datePreset === 'month'}
							<div class="mt-1 border-t border-gray-100 px-3 pt-3 pb-1">
								<input type="month" value={selectedMonth} max={todayISO().slice(0, 7)} onchange={(e) => { applyMonth(e.currentTarget.value); showPeriodMenu = false; }} aria-label="Month" class="min-h-10 w-full rounded-lg border border-gray-300 px-3 text-sm" />
							</div>
						{:else if datePreset === 'custom'}
							<div class="mt-1 grid grid-cols-2 gap-2 border-t border-gray-100 px-3 pt-3 pb-1">
								<label class="text-xs font-semibold text-gray-600">From
									<input type="date" bind:value={customFrom} onchange={() => scheduleLoad()} class="mt-1 min-h-10 w-full rounded-lg border border-gray-300 px-2 text-sm font-normal" />
								</label>
								<label class="text-xs font-semibold text-gray-600">To
									<input type="date" bind:value={customTo} onchange={() => scheduleLoad()} class="mt-1 min-h-10 w-full rounded-lg border border-gray-300 px-2 text-sm font-normal" />
								</label>
							</div>
						{/if}
					</div>
				{/if}
			</div>
			<button
				type="button"
				onclick={() => (showFilters = !showFilters)}
				aria-expanded={showFilters}
				class="flex min-h-10 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition-colors {showFilters || activeFilterCount > 0
					? 'border-pink-300 bg-pink-50 text-pink-700'
					: 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}"
			>
				Filters{#if activeFilterCount > 0}<span class="rounded-full bg-pink-600 px-1.5 text-xs text-white">{activeFilterCount}</span>{/if}
			</button>
			<button
				onclick={() => {
					if (report) openExportModal();
				}}
				disabled={!report || exporting}
				class="flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-pink-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50"
			>
				Export
			</button>
		</div>
	</div>

	{#if showFilters}
		<div class="rounded-xl border border-gray-200 bg-white p-4">
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 {isInstructor ? 'lg:grid-cols-2' : 'lg:grid-cols-4'}">
				<label class="block">
					<span class="text-xs font-semibold text-gray-600">Class</span>
					<select bind:value={selectedClassCodeId} class="mt-1 min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none">
						<option value="">{isInstructor ? 'All my classes' : 'All classes'}</option>
						{#each classCodes as classCode}
							<option value={classCode.id}>{classCode.courseCode} - {classCode.section} ({classCode.code})</option>
						{/each}
					</select>
				</label>
				{#if !isInstructor}
					<label class="block">
						<span class="text-xs font-semibold text-gray-600">Instructor</span>
						<select bind:value={selectedInstructorId} class="mt-1 min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none">
							<option value="">All instructors</option>
							{#each instructors as instructor}
								<option value={instructor.id}>{instructor.firstName} {instructor.lastName}</option>
							{/each}
						</select>
					</label>
				{/if}
				<label class="block">
					<span class="text-xs font-semibold text-gray-600">Student</span>
					<select bind:value={selectedStudentId} class="mt-1 min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none">
						<option value="">All students</option>
						{#each students as student}
							<option value={student.id}>{student.firstName} {student.lastName}</option>
						{/each}
					</select>
				</label>
				{#if !isInstructor}
					<label class="block">
						<span class="text-xs font-semibold text-gray-600">Custodian</span>
						<select bind:value={selectedCustodianId} class="mt-1 min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none">
							<option value="">All custodians</option>
							{#each custodians as custodian}
								<option value={custodian.id}>{custodian.firstName} {custodian.lastName}</option>
							{/each}
						</select>
					</label>
				{/if}
			</div>
			{#if activeFilterCount > 0}
				<button type="button" onclick={clearFilters} class="mt-3 text-sm font-semibold text-pink-700 hover:underline">Clear filters</button>
			{/if}
		</div>
	{/if}

	<!-- Tabs -->
	<div data-tour={tour('tabs')}>
		<nav class="flex gap-1 overflow-x-auto border-b border-gray-200 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Report tabs">
			{#each TAB_LIST as tab (tab.id)}
				<button
					type="button"
					onclick={() => (activeTab = tab.id)}
					aria-current={activeTab === tab.id ? 'page' : undefined}
					class="-mb-px flex min-h-11 shrink-0 items-center rounded-t-lg border-b-2 px-2.5 text-sm whitespace-nowrap transition sm:px-4 {activeTab === tab.id
						? 'border-pink-600 font-semibold text-gray-900'
						: 'border-transparent text-gray-600 hover:bg-gray-100 hover:text-gray-900'}"
				>
					{tab.label}
				</button>
			{/each}
		</nav>
	</div>

	{#if error && !report}
		<div class="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>
	{/if}

	{#if activeTab === 'overview'}
		<div data-tab-panel="overview" class="space-y-4">
			<div data-tour={tour('stats')}>
				<StatBar class="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
					<StatCard
						label="Requests in this period"
						value={numberFmt.format(kpi?.requests ?? 0)}
						hint={kpi?.walkIns ? `+ ${kpi.walkIns} desk walk-ins` : kpi?.requests ? 'Tap to see them' : 'none in this period'}
						loading={!kpi}
						onclick={() => openBorrowing('register', '', true)}
						title="See these requests"
					/>
					<StatCard label="Pieces borrowed" value={numberFmt.format(kpi?.unitsBorrowed ?? 0)} hint="pieces" loading={!kpi} onclick={() => openBorrowing('register', 'borrowed')} title="See the borrowings that were handed over" />
					<StatCard
						label="Returned on time"
						value={kpi?.onTimeRate == null ? '—' : `${kpi.onTimeRate}%`}
						hint={kpi ? `${kpi.returnedOnTime} of ${kpi.returned} returns` : undefined}
						tone={kpi?.onTimeRate != null && kpi.onTimeRate < 85 ? 'attention' : 'neutral'}
						loading={!kpi}
						onclick={() => openBorrowing('register', 'returned')}
						title="See the requests that came back"
					/>
					<StatCard
						label="Overdue right now"
						value={numberFmt.format(kpi?.overdueNow ?? 0)}
						tone="critical"
						hint="past the return date"
						loading={!kpi}
						onclick={() => openBorrowing('out', 'overdue')}
						title="See what is overdue"
					/>
					<StatCard label="Missing pieces" value={numberFmt.format(kpi?.missingUnits ?? 0)} tone="critical" hint={kpi?.missingUnits ? 'not returned' : 'none reported'} loading={!kpi} onclick={() => openBorrowing('register', 'missing')} title="See the borrowings with missing pieces" />
				</StatBar>
			</div>

			<div class="grid gap-4 lg:grid-cols-2">
				<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
					<div class="flex items-baseline justify-between gap-3">
						<h3 class="text-base font-semibold text-gray-900">Most borrowed equipment</h3>
						<span class="text-xs text-gray-600">units</span>
					</div>
					{#if topBorrowedOverview.length === 0}
						<p class="mt-4 text-sm text-gray-600">No borrowing in this period.</p>
					{:else}
						<ul class="mt-4 space-y-2">
							{#each topBorrowedOverview as item}
								<li>
									<button
										type="button"
										class="grid min-h-8 w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_2rem] sm:grid-cols-[minmax(0,10rem)_1fr_2rem] items-center gap-3 rounded-md px-1 text-left text-sm hover:bg-gray-50"
										title="{titleCase(item.name)}: {item.totalQuantity} pieces. Click for who borrowed it."
										onclick={() => openReportDetail(borrowedItemDetail(item, detailEntries))}
									>
										<span class="truncate">{titleCase(item.name)}</span>
										<span class="h-2.5 overflow-hidden rounded-full bg-gray-100"><span class="block h-full rounded-full bg-pink-500" style="width:{(item.totalQuantity / topBorrowedMax) * 100}%"></span></span>
										<span class="text-right font-semibold tabular-nums">{item.totalQuantity}</span>
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</section>
				{#if report}
					<OverviewCards data={report.borrowRequests} part="steps" rangeLabel={formatRangeLabel()} />
				{:else}
					<div class="h-56 animate-pulse rounded-xl bg-gray-100"></div>
				{/if}
			</div>

			<div class="grid gap-4 lg:grid-cols-2">
				{#if report}
					<OverviewCards data={report.borrowRequests} part="days" rangeLabel={formatRangeLabel()} onDrill={(d) => openBorrowing('register', '', false, d)} />
					<OverviewCards data={report.borrowRequests} part="heat" rangeLabel={formatRangeLabel()} onDrill={(d) => openBorrowing('register', '', false, d)} />
				{:else}
					<div class="h-56 animate-pulse rounded-xl bg-gray-100"></div>
					<div class="h-56 animate-pulse rounded-xl bg-gray-100"></div>
				{/if}
			</div>

			<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm lg:w-[calc(50%-0.5rem)]">
				<div class="flex items-baseline justify-between gap-3">
					<h3 class="text-base font-semibold text-gray-900">Requests by status</h3>
					<span class="text-xs text-gray-600">{numberFmt.format(totalRequests)} requests</span>
				</div>
				{#if statusChartSeries.length === 0}
					<p class="mt-4 text-sm text-gray-600">No requests in this period.</p>
				{:else}
					<ul class="mt-4 space-y-2">
						{#each statusChartSeries as row}
							<li>
								<button
									type="button"
									class="grid min-h-8 w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_2rem] sm:grid-cols-[minmax(0,10rem)_1fr_2rem] items-center gap-3 rounded-md px-1 text-left text-sm hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-pink-500/40 focus-visible:outline-none"
									title="{statusLabel(row.status)}: {row.count}. Click to see them."
									onclick={() => openBorrowing('register', '', false, { label: `${statusLabel(row.status).toLowerCase()} requests`, status: row.status })}
								>
									<span class="truncate">{statusLabel(row.status)}</span>
									<span class="h-2.5 overflow-hidden rounded-full bg-gray-100"><span class="block h-full rounded-full bg-pink-500" style="width:{row.pct}%"></span></span>
									<span class="text-right font-semibold tabular-nums">{row.count}</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</div>
	{:else if activeTab === 'borrowing'}
		<div data-tab-panel="borrowing" class="space-y-4">
			<ReportSwitch
				label="Borrowing reports"
				options={[{ id: 'register', label: 'All borrowing' }, { id: 'out', label: 'Out and overdue' }, { id: 'damage', label: 'Damage and replacements' }]}
				value={borrowView}
				onchange={(v) => { borrowView = v as BorrowView; registerFocus = ''; outFocus = ''; registerDrill = null; registerRequestsOnly = false; }}
			/>
			{#if borrowView === 'register'}
				<BorrowingRegister {scope} {refreshKey} {rangeSlug} bind:focus={registerFocus} bind:drill={registerDrill} requestsOnly={registerRequestsOnly} onOverdue={() => openBorrowing('out', 'overdue')} />
			{:else if borrowView === 'out'}
				<OutAndOverdue {scope} {refreshKey} {rangeSlug} bind:focus={outFocus} />
			{:else}
				<DamageReplacements {scope} {refreshKey} {rangeSlug} />
			{/if}
		</div>
	{:else if activeTab === 'people'}
		<div data-tab-panel="people">
			<PeopleReport
				{scope}
				{refreshKey}
				{rangeSlug}
				{isInstructor}
				view={peopleView}
				onViewChange={(v) => (peopleView = v)}
				onStudent={(id) => {
					selectedStudentId = id;
					borrowView = 'register';
					activeTab = 'borrowing';
					window.scrollTo({ top: 0, behavior: 'smooth' });
				}}
			/>
		</div>
	{:else if activeTab === 'equipment'}
		<div data-tab-panel="equipment" class="space-y-4">
			<ReportSwitch
				label="Equipment reports"
				options={[{ id: 'list', label: 'Equipment list' }, { id: 'changes', label: 'Changes and monthly count' }, { id: 'donations', label: 'Donations' }]}
				value={equipView}
				onchange={(v) => (equipView = v as EquipView)}
			/>
			{#if equipView === 'donations'}
				<DonationsReport {scope} {refreshKey} {rangeSlug} basePath={roleBase} />
			{:else if !report}
				<ReportsSkeletonLoader view="inventory" />
			{:else if equipView === 'list'}
				<StatBar class="grid-cols-2 lg:grid-cols-4">
					<StatCard label="Equipment in the catalog" value={numberFmt.format(report.inventory.valuation?.totals?.items ?? 0)} hint="kinds of equipment" href="{roleBase}/inventory" title="Open the inventory" />
					<StatCard label="None available" value={numberFmt.format(inventorySummary.outOfStockCount ?? 0)} tone="critical" hint="nothing on the shelf" active={reorderFocus === 'out'} onclick={() => pickReorder('out')} title="Show only equipment with none available" />
					<StatCard label="Running low" value={numberFmt.format(inventorySummary.lowStockCount ?? 0)} tone="attention" hint="few pieces left" active={reorderFocus === 'low'} onclick={() => pickReorder('low')} title="Show only equipment running low" />
					<StatCard label="Equipment value" value={pesoFmt.format(report.inventory.valuation?.totals?.value ?? 0)} hint="{report.inventory.valuation?.totals?.priced ?? 0} of {report.inventory.valuation?.totals?.items ?? 0} priced" onclick={valueDetail} title="See the value by category" />
				</StatBar>

				<section class="space-y-2 pt-2">
					<div class="flex items-end justify-between gap-3">
						<div>
							<h3 class="text-base font-semibold text-gray-900">Equipment running out</h3>
							<p class="text-sm text-gray-600">Right now, not limited to the period.</p>
						</div>
						<button type="button" onclick={downloadReorder} disabled={!reorderRows.length} class="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"><Download size={15} />Download</button>
					</div>
					{#if reorderFocus}<FocusNote label={reorderFocus === 'out' ? 'equipment with none available' : 'equipment running low'} onclear={() => { reorderFocus = ''; reorderPage = 1; }} />{/if}
					<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
						{#if reorderList.length === 0 && reorderFocus}
							<p class="p-8 text-center text-sm text-gray-600">{reorderFocus === 'out' ? 'Every piece of equipment has at least one on the shelf.' : 'Nothing is running low right now.'}</p>
						{:else if reorderRows.length === 0}
							<p class="p-8 text-center text-sm text-gray-600">Nothing is running out. Equipment is listed here when none is left on the shelf or only a few pieces are.</p>
						{:else}
							<table class="rtable">
								<colgroup><col style="width:46%" /><col style="width:22%" /><col style="width:32%" /><col style="width:2.25rem" /></colgroup>
								<thead><tr><th>Equipment</th><th>On the shelf</th><th>Status</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
								<tbody>
									{#each reorderList.slice((reorderPage - 1) * 10, reorderPage * 10) as a (a._id)}
										<tr class="rrow" class:ropen={reorderOpen === String(a._id)} tabindex="0" onclick={() => showReorder(a)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showReorder(a); } }}>
											<td data-label="Equipment"><span class="flex min-w-0 items-center gap-3"><EquipmentPhoto name={titleCase(a.itemName ?? a.name)} picture={a.picture ?? null} size={34} itemId={a.itemId ?? a._id} /><span class="min-w-0"><span class="block font-semibold">{#if a.itemId ?? a._id}<RecordLink kind="equipment" id={a.itemId ?? a._id} label="See the details of {titleCase(a.itemName ?? a.name)}">{titleCase(a.itemName ?? a.name)}</RecordLink>{:else}{titleCase(a.itemName ?? a.name)}{/if}</span><span class="rsub">{[a.specification, a.category].filter(Boolean).join(' · ')}</span></span></span></td>
											<td data-label="On the shelf" class="tabular-nums">{a.onShelf ?? a.quantity}</td>
											<td data-label="Status" class="font-semibold {a.status === 'out' ? 'text-red-700' : 'text-amber-700'}">{a.status === 'out' ? 'None available' : 'Running low'}</td>
											<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
										</tr>
									{/each}
								</tbody>
							</table>
							<div class="rfoot">
								<span>None available first, then running low · click a row for the details</span>
								{#if reorderList.length > 10}<Pagination class="rpager" currentPage={reorderPage} totalPages={Math.ceil(reorderList.length / 10)} totalItems={reorderList.length} itemsPerPage={10} onPageChange={(p) => (reorderPage = p)} />{/if}
							</div>
						{/if}
					</div>
				</section>

				<div class="grid gap-4 lg:grid-cols-2">
					<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
						<h3 class="text-lg font-semibold text-gray-900">What the equipment is worth</h3>
						<dl class="mt-3 divide-y divide-gray-100 text-sm">
							<div class="flex justify-between py-2.5"><dt class="text-gray-700">Total value</dt><dd class="font-semibold tabular-nums">{pesoFmt.format(report.inventory.valuation?.totals?.value ?? 0)}</dd></div>
							<div class="flex justify-between py-2.5"><dt class="text-gray-700">Equipment with a price</dt><dd class="font-semibold tabular-nums">{report.inventory.valuation?.totals?.priced ?? 0} of {report.inventory.valuation?.totals?.items ?? 0}</dd></div>
							<div class="flex justify-between gap-3 py-2.5"><dt class="text-gray-700">Highest value category</dt><dd class="text-right font-semibold">{topCategory ? `${topCategory.category} · ${pesoFmt.format(topCategory.value)}` : '—'}</dd></div>
						</dl>
					</section>
					<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
						<h3 class="text-lg font-semibold text-gray-900">Equipment nobody borrowed</h3>
						<dl class="mt-3 divide-y divide-gray-100 text-sm">
							<div class="flex justify-between py-2.5"><dt class="text-gray-700">In this period</dt><dd class="font-semibold tabular-nums">{numberFmt.format(report.inventory.unusedItems?.length ?? 0)} equipment</dd></div>
						</dl>
						<p class="mt-2 text-xs text-gray-600">Full list in the export. Helps decide what to stop keeping.</p>
					</section>
				</div>
			{:else}
				<EquipmentChanges from={reportFrom} to={reportTo} {refreshKey} {rangeSlug} eomVariance={report.inventory.eomVariance ?? []} adjustments={report.inventory.stockAdjustments ?? []} donations={report.inventory.donationRecords ?? []} currentlyOut={report.inventory.itemsCurrentlyOut ?? []} />
			{/if}
		</div>
	{/if}

	<ReportDetailModal />
	<ReportPanel detail={reorderDetail} onclose={() => { reorderDetail = null; reorderOpen = null; }} />
	<AnalyticsExportModal
		open={showExportModal}
		onClose={() => (showExportModal = false)}
		{exporting}
		currentRangeLabel={formatRangeLabel()}
		classes={classOptions}
		students={studentOptions}
		instructors={instructorOptions}
		custodians={custodianOptions}
		walkInPeople={walkInPeopleOptions}
		defaultClassId={selectedClassCodeId}
		defaultStudentId={selectedStudentId}
		defaultInstructorId={selectedInstructorId}
		defaultCustodianId={selectedCustodianId}
		sections={EXPORT_SECTIONS}
		onGenerate={handleGenerate}
	/>
</div>
