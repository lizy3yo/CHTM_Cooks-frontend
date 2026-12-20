<script lang="ts">
	/**
	 * Staff operations dashboard, shared by the admin, custodian and superadmin roles.
	 *
	 * Every card reads the live snapshot (`/api/dashboard/operations`): the
	 * storeroom right now, plus short recent windows (the last 30 school days,
	 * this month and last month). It is not tied to a reporting period, so it
	 * always agrees with the requests and inventory pages.
	 *
	 * Layout (the approved redesign):
	 *  1. Number strip with a 14-day line and the change since yesterday.
	 *  2. Borrowing activity (30 school days vs the 30 before) and open requests by stage.
	 *  3. Needs you now (most urgent first) and students to watch.
	 *  4. Equipment alerts, most borrowed, equipment currently out.
	 * Card rows have one fixed height so cards side by side line up.
	 */
	import { onMount } from 'svelte';
	import { openEquipment, openRequest, openPerson } from '$lib/stores/details.svelte';
	import { user, authStore, justLoggedIn } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { subscribeToAnalyticsChanges } from '$lib/api/analyticsReports';
	import {
		fetchOperationsOverview,
		peekCachedOperationsOverview,
		type OperationsOverview,
		type DashboardTask,
		type WatchedStudent
	} from '$lib/api/operationsDashboard';
	import { STATUS_LABELS } from '$lib/utils/statusDisplay';
	import { formatDate } from '$lib/utils/dates';
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import Sparkline from '$lib/components/ui/Sparkline.svelte';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import UnderReviewPanel from './parts/UnderReviewPanel.svelte';
	import { AlertCircle, RefreshCw, Plus, ChevronRight, TriangleAlert, CheckCircle2 } from 'lucide-svelte';

	interface Props {
		/** Route prefix for the role, e.g. `/admin` or `/custodian`. */
		basePath: string;
		/** Prefix for onboarding-tour anchors, e.g. `admin` → `admin-dash-kpis`. */
		tourPrefix: string;
		/** The role's reports page, e.g. `/admin/analytics`. */
		analyticsHref: string;
		/** Where the Replacement cases card leads. */
		replacementHref: string;
		/**
		 * Where Under Review requests can be viewed. Omit when the role's
		 * requests page has no Under Review tab; the card then opens a
		 * view-only list here.
		 */
		reviewHref?: string | null;
		/** The "Process walk-in" button. Omit for roles that cannot lend at the desk. */
		walkInHref?: string | null;
		/** Where the borrowing history lives, e.g. `/custodian/history`. */
		historyHref?: string | null;
		/**
		 * Inside another dashboard (superadmin): skip the greeting and number
		 * strip, which that page already has, and show only the live cards.
		 */
		embedded?: boolean;
	}

	let {
		basePath,
		tourPrefix,
		analyticsHref,
		replacementHref,
		reviewHref = null,
		walkInHref = null,
		historyHref = null,
		embedded = false
	}: Props = $props();

	// ── State ─────────────────────────────────────────────────────────────────
	// No `browser` guard: on a full page load this peek returns the server-rendered
	// snapshot, so the server and the hydrating client render the same first screen.
	const initialOverview = peekCachedOperationsOverview();
	let overview = $state<OperationsOverview | null>(initialOverview);
	let loading = $state(!initialOverview);
	let refreshing = $state(false);
	let failed = $state(false);
	let currentTime = $state(new Date());

	type TaskFilter = 'all' | DashboardTask['kind'];
	type WatchFilter = 'all' | 'overdue' | 'replace' | 'late';
	let taskFilter = $state<TaskFilter>('all');
	let watchFilter = $state<WatchFilter>('all');
	let stockFilter = $state<'out' | 'low'>('out');
	let borrowedMonth = $state<'thisMonth' | 'lastMonth'>('thisMonth');
	let outFilter = $state<'all' | 'overdue'>('all');
	let chartAsTable = $state(false);
	let hoverDay = $state<number | null>(null);
	let reviewOpen = $state(false);

	const ROWS = 6;
	const SIDE_ROWS = 5;

	// ── Header ────────────────────────────────────────────────────────────────
	const greeting = $derived.by(() => {
		const h = currentTime.getHours();
		if (h < 12) return 'Good morning';
		if (h < 18) return 'Good afternoon';
		return 'Good evening';
	});
	const lastUpdated = $derived(
		overview ? new Date(overview.generatedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null
	);

	// ── Links ─────────────────────────────────────────────────────────────────
	const requestsHref = $derived(`${basePath}/requests`);
	const inventoryHref = $derived(`${basePath}/inventory`);
	const history = $derived(historyHref ?? `${basePath}/history`);
	const itemHref = (id: string | null | undefined) => (id ? `${inventoryHref}?item=${id}` : inventoryHref);
	const reqCode = (id: string) => `REQ-${id.slice(-6).toUpperCase()}`;

	function taskHref(t: DashboardTask): string {
		const tab = t.kind === 'prepare' ? 'pending' : t.kind === 'pickup' ? 'ready' : 'active';
		const p = new URLSearchParams({ tab, requestId: t.id });
		if (t.kind === 'overdue') p.set('filter', 'overdue');
		return `${requestsHref}?${p}`;
	}

	// ── Number strip ──────────────────────────────────────────────────────────
	const pipeline = $derived(overview?.pipeline);
	const outCount = $derived((pipeline?.borrowed ?? 0) + (pipeline?.pendingReturn ?? 0));

	type Kpi = {
		key: 'underReview' | 'approved' | 'out' | 'overdue' | 'replacements';
		label: string;
		value: number;
		hint: string;
		tone: 'neutral' | 'attention' | 'critical';
		/** Whether a rise is good news (drives the colour of the change). */
		goodUp: boolean | null;
		href: string | null;
		color: string;
	};
	const kpis = $derived<Kpi[]>([
		{ key: 'underReview', label: 'Under review', value: pipeline?.underReview ?? 0, hint: pipeline?.appeals ? `incl. ${pipeline.appeals} appeal${pipeline.appeals === 1 ? '' : 's'}` : 'waiting for the instructor', tone: 'attention', goodUp: null, href: reviewHref, color: '#d97706' },
		{ key: 'approved', label: 'Being prepared', value: pipeline?.approved ?? 0, hint: 'to pack', tone: 'neutral', goodUp: null, href: `${requestsHref}?tab=pending`, color: '#db2777' },
		{ key: 'out', label: 'Currently borrowed', value: outCount, hint: `${overview?.itemsOut ?? 0} pieces out`, tone: 'neutral', goodUp: null, href: `${requestsHref}?tab=active`, color: '#db2777' },
		{ key: 'overdue', label: 'Overdue returns', value: pipeline?.overdue ?? 0, hint: 'past the return date', tone: 'critical', goodUp: false, href: `${requestsHref}?tab=active&filter=overdue`, color: '#dc2626' },
		{ key: 'replacements', label: 'Replacement cases', value: overview?.replacementsPending ?? 0, hint: 'waiting to be replaced', tone: 'attention', goodUp: false, href: replacementHref, color: '#db2777' }
	]);
	function change(k: Kpi): { text: string; cls: string; title: string } {
		const h = overview?.kpiHistory?.[k.key];
		if (!h || h.length < 2) return { text: '', cls: '', title: '' };
		const d = h[h.length - 1] - h[h.length - 2];
		if (d === 0) return { text: 'no change', cls: 'bg-gray-100 text-gray-600', title: 'Same as yesterday' };
		const good = k.goodUp === null ? null : (d > 0) === k.goodUp;
		const cls = good === null ? 'bg-gray-100 text-gray-700' : good ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700';
		return { text: `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}`, cls, title: `${d > 0 ? 'Up' : 'Down'} ${Math.abs(d)} since yesterday` };
	}

	// ── Borrowing activity chart ──────────────────────────────────────────────
	const TW = 640, TH = 220, TL = 34, TR = 12, TT = 14, TB = 26;
	const cur = $derived(overview?.trend?.current ?? []);
	const prev = $derived(overview?.trend?.previous ?? []);
	const curTotal = $derived(cur.reduce((a, d) => a + d.pieces, 0));
	const prevTotal = $derived(prev.reduce((a, d) => a + d.pieces, 0));
	const trendPct = $derived(prevTotal ? Math.round(((curTotal - prevTotal) / prevTotal) * 100) : null);
	const yMax = $derived(Math.max(4, ...cur.map((d) => d.pieces), ...prev.map((d) => d.pieces)));
	const yTop = $derived(Math.ceil(yMax / 4) * 4);
	const tx = (i: number) => TL + (i / Math.max(1, cur.length - 1)) * (TW - TL - TR);
	const ty = (v: number) => TT + (1 - v / yTop) * (TH - TT - TB);
	const line = (s: { pieces: number }[]) => s.map((d, i) => `${tx(i).toFixed(1)},${ty(d.pieces).toFixed(1)}`).join(' ');
	const area = $derived(cur.length ? `${TL},${ty(0)} ${line(cur)} ${tx(cur.length - 1)},${ty(0)}` : '');
	function shortDay(ymd: string, weekday = false): string {
		const [y, m, d] = ymd.split('-').map(Number);
		return new Date(y, m - 1, d).toLocaleDateString('en-US', weekday ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });
	}
	function onChartMove(e: PointerEvent) {
		const svg = (e.currentTarget as SVGElement).closest('svg')!;
		const r = svg.getBoundingClientRect();
		const px = ((e.clientX - r.left) / r.width) * TW;
		hoverDay = Math.max(0, Math.min(cur.length - 1, Math.round(((px - TL) / (TW - TL - TR)) * (cur.length - 1))));
	}

	// ── Open requests by stage ────────────────────────────────────────────────
	const STAGES = [
		{ key: 'underReview', status: 'pending_instructor', color: '#257de0' },
		{ key: 'approved', status: 'approved_instructor', color: '#f47230' },
		{ key: 'readyForPickup', status: 'ready_for_pickup', color: '#00b894' },
		{ key: 'borrowed', status: 'borrowed', color: '#f2a600' },
		{ key: 'pendingReturn', status: 'pending_return', color: '#ee7fac' },
		{ key: 'unresolved', status: 'missing', color: '#9f1239' }
	] as const;
	const stages = $derived(
		STAGES.map((s) => ({ ...s, label: STATUS_LABELS[s.status], count: pipeline?.[s.key] ?? 0 })).filter(
			(s) => s.key !== 'unresolved' || s.count > 0
		)
	);
	const stageTotal = $derived(stages.reduce((a, s) => a + s.count, 0));
	function stageHref(key: string): string | null {
		return key === 'underReview'
			? reviewHref
			: key === 'approved'
				? `${requestsHref}?tab=pending`
				: key === 'readyForPickup'
					? `${requestsHref}?tab=ready`
					: key === 'unresolved'
						? `${requestsHref}?tab=unresolved`
						: `${requestsHref}?tab=active`;
	}
	const R = 58, C = 2 * Math.PI * R;
	const arcs = $derived.by(() => {
		let at = 0;
		return stages
			.filter((s) => s.count > 0)
			.map((s) => {
				const len = (s.count / Math.max(1, stageTotal)) * C;
				const arc = { ...s, dash: `${Math.max(0, len - 2).toFixed(2)} ${(C - len + 2).toFixed(2)}`, offset: (-at).toFixed(2) };
				at += len;
				return arc;
			});
	});

	// ── Needs you now ─────────────────────────────────────────────────────────
	const taskCounts = $derived(overview?.tasks?.counts ?? { overdue: 0, check: 0, prepare: 0, pickup: 0 });
	const taskTotal = $derived(taskCounts.overdue + taskCounts.check + taskCounts.prepare + taskCounts.pickup);
	const tasks = $derived.by(() => {
		const rows = overview?.tasks?.rows;
		if (!rows) return [];
		const all = taskFilter === 'all' ? [...rows.overdue, ...rows.check, ...rows.prepare, ...rows.pickup] : rows[taskFilter];
		return all.slice(0, ROWS);
	});
	const taskShownOf = $derived(taskFilter === 'all' ? taskTotal : taskCounts[taskFilter]);
	const TASK = {
		overdue: { action: 'Confirm return', line: (t: DashboardTask) => `${t.daysOverdue} day${t.daysOverdue === 1 ? '' : 's'} overdue`, sub: (t: DashboardTask) => `${t.pieces} piece${t.pieces === 1 ? '' : 's'} not returned`, cls: 'text-red-700', primary: true },
		check: { action: 'Check equipment', line: () => 'Check the return', sub: (t: DashboardTask) => `${t.pieces} piece${t.pieces === 1 ? '' : 's'} handed back`, cls: 'text-gray-900', primary: false },
		prepare: { action: 'Ready for pickup', line: (t: DashboardTask) => `Pack ${t.pieces} piece${t.pieces === 1 ? '' : 's'}`, sub: (t: DashboardTask) => `Pickup ${formatDate(t.borrowDate)}`, cls: 'text-gray-900', primary: false },
		pickup: { action: 'Confirm pickup', line: () => 'Waiting at the desk', sub: (t: DashboardTask) => `Pickup ${formatDate(t.borrowDate)}`, cls: 'text-gray-900', primary: false }
	} as const;

	// ── Students to watch ─────────────────────────────────────────────────────
	const watchCounts = $derived(overview?.watch?.counts ?? { all: 0, overdue: 0, replace: 0, late: 0 });
	const watched = $derived(
		(overview?.watch?.rows ?? [])
			.filter((s) => watchFilter === 'all' || (watchFilter === 'overdue' ? s.overdueDays > 0 : watchFilter === 'replace' ? s.owes > 0 : s.lateTimes > 0))
			.slice(0, ROWS)
	);
	function watchBadge(s: WatchedStudent): { text: string; sub: string; cls: string } {
		if ((watchFilter === 'all' || watchFilter === 'overdue') && s.overdueDays > 0)
			return { text: `${s.overdueDays} day${s.overdueDays === 1 ? '' : 's'} overdue`, sub: `${s.overduePieces} piece${s.overduePieces === 1 ? '' : 's'} out`, cls: 'bg-red-50 text-red-700 ring-red-200' };
		if ((watchFilter === 'all' || watchFilter === 'replace') && s.owes > 0)
			return { text: `Must replace ${s.owes}`, sub: s.owesItem ?? 'Equipment', cls: 'bg-amber-50 text-amber-800 ring-amber-200' };
		return { text: `Late ${s.lateTimes} times`, sub: 'Last 120 days', cls: 'bg-gray-100 text-gray-700 ring-gray-200' };
	}

	// ── Equipment cards ───────────────────────────────────────────────────────
	const stockRows = $derived(overview?.stockRows ?? []);
	const stockCounts = $derived({ out: stockRows.filter((r) => r.level === 'out').length, low: stockRows.filter((r) => r.level === 'low').length });
	const stockShown = $derived(stockRows.filter((r) => r.level === stockFilter).slice(0, SIDE_ROWS));

	const borrowedRows = $derived(overview?.mostBorrowed?.[borrowedMonth] ?? []);
	const borrowedMax = $derived(Math.max(1, ...borrowedRows.map((r) => r.pieces)));
	const monthName = $derived.by(() => {
		const d = new Date(currentTime.getFullYear(), currentTime.getMonth() - (borrowedMonth === 'lastMonth' ? 1 : 0), 1);
		return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
	});

	const out = $derived(overview?.equipmentOut);
	const outRows = $derived((out?.rows ?? []).filter((r) => outFilter === 'all' || r.overdue > 0).slice(0, SIDE_ROWS));

	// ── Data loading ──────────────────────────────────────────────────────────
	async function load(force = false): Promise<void> {
		try {
			overview = await fetchOperationsOverview({ forceRefresh: force });
			failed = false;
		} catch (err) {
			console.error('[Operations Dashboard] Live snapshot failed:', err);
			// Keep showing the last good snapshot; only flag when there is none.
			if (!overview) failed = true;
		} finally {
			loading = false;
		}
	}

	async function manualRefresh(): Promise<void> {
		if (refreshing) return;
		refreshing = true;
		await load(true);
		refreshing = false;
		if (failed) toastStore.error('Failed to refresh dashboard data.', 'Error');
	}

	// A burst of changes (e.g. a bulk approval) should cost one refetch.
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	function scheduleRefresh(): void {
		if (refreshTimer) clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			refreshTimer = null;
			void load(true);
		}, 400);
	}

	onMount(() => {
		if ($justLoggedIn) {
			toastStore.success('Welcome back! You have successfully logged in.', 'Login Successful', 5000);
			authStore.clearJustLoggedIn();
		}
		// Stale-while-revalidate: cached data is already on screen; this hits the
		// network only if the realtime hub reported a change or the copy aged out.
		void load();
		// The change signature, not the raw stream: the stream also fires on every reconnect.
		const unsubscribe = subscribeToAnalyticsChanges(scheduleRefresh);
		const onVisible = () => {
			if (!document.hidden) void load();
		};
		document.addEventListener('visibilitychange', onVisible);
		const clock = setInterval(() => (currentTime = new Date()), 60_000);
		return () => {
			unsubscribe();
			document.removeEventListener('visibilitychange', onVisible);
			clearInterval(clock);
			if (refreshTimer) clearTimeout(refreshTimer);
		};
	});
</script>

<!-- ── Shared card parts ─────────────────────────────────────────────────── -->
{#snippet cardHead(title: string, sub: string, linkText: string, href: string | null)}
	<div class="flex items-start justify-between gap-3 px-5 pt-4">
		<div class="min-w-0">
			<h2 class="truncate text-[15px] font-semibold text-gray-900">{title}</h2>
			<p class="mt-0.5 truncate text-xs text-gray-500">{sub}</p>
		</div>
		{#if href}
			<a {href} class="shrink-0 text-xs font-semibold text-pink-600 underline-offset-2 hover:underline">{linkText}</a>
		{/if}
	</div>
{/snippet}

{#snippet seg(options: { id: string; label: string; count?: number }[], current: string, pick: (id: string) => void)}
	<div class="mx-5 mt-3 flex overflow-x-auto rounded-lg border border-gray-200" role="tablist">
		{#each options as o (o.id)}
			<button
				type="button"
				role="tab"
				aria-selected={current === o.id}
				onclick={() => pick(o.id)}
				class="flex flex-1 items-center justify-center gap-1.5 border-l border-gray-200 px-2 py-1.5 text-xs whitespace-nowrap transition-colors first:border-l-0 {current === o.id ? 'bg-pink-50 font-semibold text-pink-700' : 'text-gray-600 hover:bg-gray-50'}"
			>
				{o.label}
				{#if o.count !== undefined}
					<span class="rounded-md px-1.5 text-[11px] font-semibold {current === o.id ? 'bg-white text-pink-700' : 'bg-gray-100 text-gray-600'}">{o.count}</span>
				{/if}
			</button>
		{/each}
	</div>
{/snippet}

{#snippet cardFoot(left: string, linkText: string, href: string | null)}
	<div class="mt-auto flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-3 text-xs">
		<span class="truncate text-gray-500">{left}</span>
		{#if href}<a {href} class="shrink-0 font-semibold text-pink-600 underline-offset-2 hover:underline">{linkText}</a>{/if}
	</div>
{/snippet}

{#snippet empty(text: string, good = true)}
	<div class="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-8 text-center">
		{#if good}<CheckCircle2 size={22} class="text-emerald-500" />{:else}<AlertCircle size={22} class="text-gray-400" />{/if}
		<p class="text-sm text-gray-500">{text}</p>
	</div>
{/snippet}

{#snippet rowsSkeleton(n: number)}
	<div class="space-y-3 px-5 py-4">
		{#each Array(n) as _}
			<div class="flex items-center gap-3"><Skeleton variant="circle" class="h-9 w-9" /><div class="flex-1 space-y-1.5"><Skeleton class="h-3.5 w-32" /><Skeleton class="h-3 w-20" /></div></div>
		{/each}
	</div>
{/snippet}

<div class="space-y-6">
	<!-- ── Header ─────────────────────────────────────────────────────────── -->
	{#if !embedded}
		<div class="flex flex-wrap items-start justify-between gap-3" data-tour="{tourPrefix}-dash-header">
			<div class="min-w-0">
				<h1 class="text-2xl font-bold text-gray-900 sm:text-3xl">{greeting}, {$user?.firstName}</h1>
				<p class="mt-1 flex items-center gap-1.5 text-sm text-gray-500">
					Kitchen laboratory
					{#if lastUpdated}
						<span aria-hidden="true">·</span>
						<span class="relative flex h-2 w-2" aria-hidden="true">
							<span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60"></span>
							<span class="relative inline-flex h-2 w-2 rounded-full bg-emerald-500"></span>
						</span>
						<span aria-live="polite">Live, updated {lastUpdated}</span>
					{/if}
				</p>
			</div>
			<div class="flex shrink-0 items-center gap-2">
				<button
					type="button"
					onclick={manualRefresh}
					disabled={refreshing}
					class="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 focus:ring-2 focus:ring-pink-500/20 focus:outline-none disabled:opacity-60"
				>
					<RefreshCw size={15} class={refreshing ? 'animate-spin' : ''} />
					Refresh
				</button>
				{#if walkInHref}
					<a href={walkInHref} class="inline-flex items-center gap-1.5 rounded-lg bg-pink-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-pink-700">
						<Plus size={16} /> Process walk-in
					</a>
				{/if}
			</div>
		</div>
	{/if}

	{#if failed}
		<div class="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
			<AlertCircle size={16} class="shrink-0" />
			<span class="flex-1">Live figures could not be loaded. They will appear as soon as the server responds.</span>
			<button type="button" onclick={manualRefresh} class="font-semibold underline hover:no-underline">Retry</button>
		</div>
	{/if}

	<!-- ── Number strip ───────────────────────────────────────────────────── -->
	{#if !embedded}
		<StatBar class="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" data-tour="{tourPrefix}-dash-kpis">
			{#each kpis as k, i (k.key)}
				{@const ch = change(k)}
				<StatCard label={k.label} value={k.value} tone={k.tone} {loading} href={k.href} onclick={k.key === 'underReview' && !k.href ? () => (reviewOpen = true) : undefined} class={i === 4 ? 'col-span-2 sm:col-span-1' : ''}>
					{#if loading}
						<span class="mt-3 block h-7 w-14 animate-pulse rounded-md bg-gray-200 sm:h-8" aria-hidden="true"></span>
					{:else}
						<span class="mt-2 flex items-center justify-between gap-2">
							<span class="text-2xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-3xl">{k.value}</span>
							{#if overview?.kpiHistory?.[k.key]}
								<Sparkline values={overview.kpiHistory[k.key]} color={k.color} title="{k.label}, last 14 days" />
							{/if}
						</span>
						<span class="mt-1 block text-xs leading-5 text-gray-600">
							{#if ch.text}<span class="mr-1 rounded px-1.5 py-px text-[11px] font-semibold whitespace-nowrap {ch.cls}" title={ch.title}>{ch.text}</span>{/if}
							<span>{k.hint}</span>
						</span>
					{/if}
				</StatCard>
			{/each}
		</StatBar>
	{/if}

	<!-- ── Borrowing activity + open requests by stage ────────────────────── -->
	<div class="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]" data-tour="{tourPrefix}-dash-analytics">
		<section class="dash-card flex flex-col rounded-xl border border-gray-200 bg-white">
			<div class="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
				<div>
					<h2 class="text-[15px] font-semibold text-gray-900">Borrowing activity</h2>
					<p class="mt-0.5 text-xs text-gray-500">Pieces borrowed per school day</p>
				</div>
				<div class="flex items-center gap-4 text-xs text-gray-600">
					<span class="flex items-center gap-1.5"><i class="inline-block h-0.5 w-4 rounded bg-pink-600"></i>Last 30 school days</span>
					<span class="flex items-center gap-1.5"><i class="inline-block w-4 border-t-2 border-dashed border-gray-400"></i>The 30 before</span>
				</div>
			</div>
			{#if loading}
				<div class="px-5 py-4"><Skeleton class="h-56 w-full" /></div>
			{:else if !cur.length}
				{@render empty('No borrowing data yet.', false)}
			{:else}
				<div class="flex flex-wrap items-baseline gap-2 px-5 pt-3">
					<b class="text-3xl font-bold tracking-tight text-gray-900 tabular-nums">{curTotal}</b>
					<span class="text-sm text-gray-600">pieces borrowed</span>
					{#if trendPct !== null}
						<span class="rounded-md bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-700">{trendPct >= 0 ? '▲' : '▼'} {Math.abs(trendPct)}% vs the 30 school days before</span>
					{/if}
				</div>
				{#if chartAsTable}
					<div class="mx-5 my-3 max-h-64 overflow-auto rounded-lg border border-gray-200">
						<table class="w-full text-sm">
							<thead class="sticky top-0 bg-gray-50 text-left text-xs text-gray-500"><tr><th class="px-3 py-2 font-medium">School day</th><th class="px-3 py-2 text-right font-medium">Pieces borrowed</th><th class="px-3 py-2 text-right font-medium">Same day before</th></tr></thead>
							<tbody>
								{#each cur as d, i (d.date)}
									<tr class="border-t border-gray-100"><td class="px-3 py-1.5 text-gray-700">{shortDay(d.date, true)}</td><td class="px-3 py-1.5 text-right font-semibold text-gray-900 tabular-nums">{d.pieces}</td><td class="px-3 py-1.5 text-right text-gray-500 tabular-nums">{prev[i]?.pieces ?? 0}</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				{:else}
					<div class="relative px-3 pt-2">
						<svg viewBox="0 0 {TW} {TH}" class="trend h-auto w-full" role="img" aria-label="Pieces borrowed per school day: {curTotal} in the last 30 school days, {prevTotal} in the 30 before">
							{#each [0, yTop / 2, yTop] as g (g)}
								<line x1={TL} x2={TW - TR} y1={ty(g)} y2={ty(g)} class="grid" />
								<text x={TL - 8} y={ty(g) + 4} text-anchor="end" class="tick">{g}</text>
							{/each}
							{#each cur as d, i (d.date)}
								{#if (i % 7 === 0 && cur.length - 1 - i >= 4) || i === cur.length - 1}
									<text x={tx(i)} y={TH - 6} text-anchor={i === cur.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'} class="tick">{shortDay(d.date)}</text>
								{/if}
							{/each}
							<polygon points={area} class="area" />
							<polyline points={line(prev)} class="prev" />
							<polyline points={line(cur)} class="cur" />
							{#if hoverDay !== null}
								<line x1={tx(hoverDay)} x2={tx(hoverDay)} y1={TT} y2={ty(0)} class="cross" />
								<circle cx={tx(hoverDay)} cy={ty(prev[hoverDay]?.pieces ?? 0)} r="4" class="dot-prev" />
								<circle cx={tx(hoverDay)} cy={ty(cur[hoverDay].pieces)} r="5" class="dot-cur" />
							{/if}
							<rect x={TL} y={TT} width={TW - TL - TR} height={TH - TT - TB} fill="transparent" role="presentation" onpointermove={onChartMove} onpointerleave={() => (hoverDay = null)} />
						</svg>
						{#if hoverDay !== null}
							<div class="pointer-events-none absolute top-2 z-10 w-48 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg" style="left:clamp(8px, calc({(tx(hoverDay) / TW) * 100}% - 96px), calc(100% - 200px))">
								<b class="block text-gray-900">{shortDay(cur[hoverDay].date, true)}</b>
								<span class="mt-1 flex items-center justify-between gap-2 text-gray-600"><span class="flex items-center gap-1.5"><i class="inline-block h-0.5 w-3 bg-pink-600"></i>Borrowed</span><b class="text-gray-900">{cur[hoverDay].pieces}</b></span>
								<span class="flex items-center justify-between gap-2 text-gray-600"><span class="flex items-center gap-1.5"><i class="inline-block w-3 border-t-2 border-dashed border-gray-400"></i>The 30 before</span><b class="text-gray-900">{prev[hoverDay]?.pieces ?? 0}</b></span>
							</div>
						{/if}
					</div>
				{/if}
				<div class="px-5 pt-1 pb-4">
					<button type="button" class="text-xs font-semibold text-pink-600 hover:underline" onclick={() => (chartAsTable = !chartAsTable)} aria-expanded={chartAsTable}>
						{chartAsTable ? '▾ Show as a chart' : '▸ Show as a table'}
					</button>
				</div>
			{/if}
		</section>

		<section class="dash-card flex flex-col rounded-xl border border-gray-200 bg-white">
			{@render cardHead('Open requests by stage', 'Every request still in progress', 'Manage', requestsHref)}
			{#if loading}
				<div class="px-5 py-4"><Skeleton class="mx-auto h-40 w-40 rounded-full" /></div>
			{:else}
				<div class="relative mx-auto mt-3 h-40 w-40">
					<svg viewBox="0 0 160 160" class="h-full w-full -rotate-90" role="img" aria-label="{stageTotal} open requests">
						<circle r={R} cx="80" cy="80" fill="none" stroke-width="20" class="donut-track" />
						{#each arcs as a (a.key)}
							<circle r={R} cx="80" cy="80" fill="none" stroke={a.color} stroke-width="20" stroke-dasharray={a.dash} stroke-dashoffset={a.offset}><title>{a.label}: {a.count}</title></circle>
						{/each}
					</svg>
					<div class="absolute inset-0 flex flex-col items-center justify-center">
						<b class="text-3xl font-bold text-gray-900 tabular-nums">{stageTotal}</b>
						<span class="text-xs text-gray-500">open requests</span>
					</div>
				</div>
				<ul class="mt-4 space-y-0.5 px-3">
					{#each stages as s (s.key)}
						{@const href = stageHref(s.key)}
						<li>
							{#snippet stage()}
								<i class="h-2.5 w-2.5 shrink-0 rounded-sm" style="background:{s.color}"></i>
								<span class="flex-1 truncate text-gray-700">{s.label}</span>
								<b class="text-gray-900 tabular-nums">{s.count}</b>
								<small class="w-9 text-right text-xs text-gray-400 tabular-nums">{stageTotal ? Math.round((s.count / stageTotal) * 100) : 0}%</small>
							{/snippet}
							{#if href}
								<a {href} class="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-gray-50">{@render stage()}</a>
							{:else}
								<button type="button" class="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-gray-50" onclick={() => (reviewOpen = true)}>{@render stage()}</button>
							{/if}
						</li>
					{/each}
				</ul>
				{#if (pipeline?.overdue ?? 0) > 0}
					<a href="{requestsHref}?tab=active&filter=overdue" class="mx-5 mt-auto mb-4 flex items-center gap-1.5 pt-3 text-xs font-semibold text-red-700 hover:underline">
						<TriangleAlert size={14} />{pipeline?.overdue} of the {outCount} borrowed {outCount === 1 ? 'is' : 'are'} overdue
					</a>
				{:else}
					<div class="pb-4"></div>
				{/if}
			{/if}
		</section>
	</div>

	<!-- ── Needs you now + students to watch ──────────────────────────────── -->
	<div class="grid grid-cols-1 gap-6 xl:grid-cols-[3fr_2fr]" data-tour="{tourPrefix}-dash-actions">
		<section class="dash-card flex flex-col rounded-xl border border-gray-200 bg-white">
			{@render cardHead('Needs you now', 'Most urgent first', 'Open requests', requestsHref)}
			{@render seg(
				[
					{ id: 'all', label: 'All', count: taskTotal },
					{ id: 'overdue', label: 'Overdue', count: taskCounts.overdue },
					{ id: 'check', label: 'Check', count: taskCounts.check },
					{ id: 'prepare', label: 'Prepare', count: taskCounts.prepare },
					{ id: 'pickup', label: 'Pickup', count: taskCounts.pickup }
				],
				taskFilter,
				(id) => (taskFilter = id as TaskFilter)
			)}
			{#if loading}
				{@render rowsSkeleton(4)}
			{:else if !tasks.length}
				{@render empty(taskFilter === 'all' ? 'Nothing needs you right now.' : 'Nothing here right now.')}
			{:else}
				<ul class="mt-2 flex-1">
					{#each tasks as t (t.kind + t.id)}
						{@const T = TASK[t.kind]}
						{@const href = taskHref(t)}
						<li class="dash-row relative flex items-center gap-3 border-b border-gray-100 px-5 last:border-b-0 hover:bg-gray-50 {t.kind === 'overdue' ? 'before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r before:bg-red-600' : ''}">
							<button type="button" class="absolute inset-0 cursor-pointer" aria-label="Open {reqCode(t.id)} for {t.studentName ?? 'the student'}" onclick={() => openRequest(t.id)}></button>
							<PersonAvatar name={t.studentName} photoUrl={t.studentPhotoUrl} size={34} personId={t.studentId} class="relative z-[1]" />
							<div class="min-w-0 flex-[1.3]">
								<p class="truncate text-sm font-semibold text-gray-900">{t.studentName ?? 'Student'}</p>
								<p class="truncate text-xs text-gray-500">{t.classLabel ? `${t.classLabel} · ` : ''}<b class="font-semibold text-gray-700">{reqCode(t.id)}</b></p>
							</div>
							<div class="hidden min-w-0 flex-1 sm:block">
								<p class="truncate text-sm font-semibold {T.cls}">{T.line(t)}</p>
								<p class="truncate text-xs text-gray-500">{T.sub(t)}</p>
							</div>
							<a {href} class="relative z-[1] shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition {T.primary ? 'bg-pink-600 text-white hover:bg-pink-700' : 'border border-gray-300 bg-white text-gray-800 hover:border-gray-400 hover:bg-gray-50'}">{T.action}</a>
							<ChevronRight size={16} class="shrink-0 text-gray-300" />
						</li>
					{/each}
				</ul>
			{/if}
			{@render cardFoot(loading ? '' : `${tasks.length} of ${taskShownOf} shown`, 'See all in Requests', requestsHref)}
		</section>

		<section class="dash-card flex flex-col rounded-xl border border-gray-200 bg-white">
			{@render cardHead('Students to watch', 'Overdue, owing or often late', 'Full report', `${analyticsHref}?tab=students`)}
			{@render seg(
				[
					{ id: 'all', label: 'All', count: watchCounts.all },
					{ id: 'overdue', label: 'Overdue', count: watchCounts.overdue },
					{ id: 'replace', label: 'Replace', count: watchCounts.replace },
					{ id: 'late', label: 'Often late', count: watchCounts.late }
				],
				watchFilter,
				(id) => (watchFilter = id as WatchFilter)
			)}
			{#if loading}
				{@render rowsSkeleton(4)}
			{:else if !watched.length}
				{@render empty('No students to watch right now.')}
			{:else}
				<ul class="mt-2 flex-1">
					{#each watched as s (s.studentId)}
						{@const b = watchBadge(s)}
						<li class="dash-row border-b border-gray-100 last:border-b-0">
							<button type="button" class="flex h-full w-full cursor-pointer items-center gap-3 px-5 text-left hover:bg-gray-50" aria-label="Open {s.studentName}" onclick={() => openPerson(s.studentId)}>
								<PersonAvatar name={s.studentName} photoUrl={s.studentPhotoUrl} size={34} />
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-semibold text-gray-900">{s.studentName}</p>
									<p class="truncate text-xs text-gray-500">{s.studentNumber ?? 'Student'}</p>
								</div>
								<div class="flex min-w-0 shrink-0 flex-col items-end gap-0.5">
									<span class="watch-pill rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 {b.cls}">{b.text}</span>
									<span class="max-w-36 truncate text-[11px] text-gray-500">{b.sub}</span>
								</div>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			{@render cardFoot('Click a student to see what they owe', overview?.watch?.avgDaysToSettle != null ? `Avg. ${overview.watch.avgDaysToSettle} days to settle` : '', null)}
		</section>
	</div>

	<!-- ── Equipment: alerts, most borrowed, currently out ────────────────── -->
	<div class="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
		<section class="dash-card flex flex-col rounded-xl border border-gray-200 bg-white">
			{@render cardHead('Equipment alerts', 'Low or empty shelves', 'Inventory', inventoryHref)}
			{@render seg(
				[
					{ id: 'out', label: 'None left', count: stockCounts.out },
					{ id: 'low', label: 'Running low', count: stockCounts.low }
				],
				stockFilter,
				(id) => (stockFilter = id as 'out' | 'low')
			)}
			{#if loading}
				{@render rowsSkeleton(3)}
			{:else if !stockShown.length}
				{@render empty(stockFilter === 'out' ? 'Every piece of equipment has some on the shelf.' : 'Nothing is running low.')}
			{:else}
				<ul class="mt-2 flex-1">
					{#each stockShown as r (r.id)}
						<li class="dash-row relative flex items-center gap-3 border-b border-gray-100 px-5 last:border-b-0 hover:bg-gray-50">
							{#if r.id}<button type="button" class="absolute inset-0 cursor-pointer" aria-label="See the details of {r.name}" onclick={() => openEquipment(r.id)}></button>{:else}<a href={itemHref(r.id)} class="absolute inset-0" aria-label="Open {r.name}"></a>{/if}
							<EquipmentPhoto name={r.name} picture={r.picture} size={36} href={itemHref(r.id)} itemId={r.id} class="relative z-[1]" />
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-semibold text-gray-900">{r.name}</p>
								<p class="truncate text-xs text-gray-500">{r.category ?? 'Equipment'} · reorder at {r.reorderLevel}</p>
								<div class="mt-1 h-1 w-full overflow-hidden rounded-full bg-gray-100"><div class="h-full rounded-full {r.level === 'out' ? 'bg-red-500' : 'bg-amber-500'}" style="width:{r.owned ? Math.max(3, (r.onShelf / r.owned) * 100) : 3}%"></div></div>
							</div>
							<div class="shrink-0 text-right">
								<p class="text-sm font-bold {r.level === 'out' ? 'text-red-700' : 'text-amber-700'}">{r.onShelf} left</p>
								<p class="text-[11px] text-gray-500">on the shelf</p>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
			{@render cardFoot(loading ? '' : stockCounts[stockFilter] > SIDE_ROWS ? `${SIDE_ROWS} of ${stockCounts[stockFilter]} shown` : 'All shown', 'See all', inventoryHref)}
		</section>

		<section class="dash-card flex flex-col rounded-xl border border-gray-200 bg-white">
			{@render cardHead('Most borrowed', 'Pieces borrowed per month', 'Full report', analyticsHref)}
			{@render seg(
				[
					{ id: 'thisMonth', label: 'This month' },
					{ id: 'lastMonth', label: 'Last month' }
				],
				borrowedMonth,
				(id) => (borrowedMonth = id as 'thisMonth' | 'lastMonth')
			)}
			{#if loading}
				{@render rowsSkeleton(3)}
			{:else if !borrowedRows.length}
				{@render empty(`No equipment borrowed in ${monthName}.`, false)}
			{:else}
				<ul class="mt-2 flex-1">
					{#each borrowedRows as r, i (r.id ?? r.name)}
						<li class="dash-row relative flex items-center gap-3 border-b border-gray-100 px-5 last:border-b-0 hover:bg-gray-50">
							{#if r.id}<button type="button" class="absolute inset-0 cursor-pointer" aria-label="See the details of {r.name}" onclick={() => openEquipment(r.id)}></button>{:else}<a href={itemHref(r.id)} class="absolute inset-0" aria-label="Open {r.name}"></a>{/if}
							<span class="w-4 shrink-0 text-center text-xs font-semibold text-gray-400">{i + 1}</span>
							<EquipmentPhoto name={r.name} picture={r.picture} size={36} href={itemHref(r.id)} itemId={r.id} class="relative z-[1]" />
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-semibold text-gray-900">{r.name}</p>
								<p class="truncate text-xs text-gray-500">{r.category ?? 'Equipment'}</p>
								<div class="mt-1 h-1 w-full overflow-hidden rounded-full bg-gray-100"><div class="h-full rounded-full bg-pink-500" style="width:{(r.pieces / borrowedMax) * 100}%"></div></div>
							</div>
							<div class="shrink-0 text-right">
								<p class="text-sm font-bold text-gray-900">{r.pieces} pcs</p>
								<p class="text-[11px] font-semibold {r.change > 0 ? 'text-emerald-700' : r.change < 0 ? 'text-red-700' : 'text-gray-500'}" title="Compared with the month before">
									{r.change > 0 ? `▲ ${r.change}` : r.change < 0 ? `▼ ${-r.change}` : 'no change'}
								</p>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
			{@render cardFoot(monthName, 'Borrowing history', history)}
		</section>

		<section class="dash-card flex flex-col rounded-xl border border-gray-200 bg-white md:col-span-2 xl:col-span-1">
			{@render cardHead('Equipment currently out', 'Most of the shelf out first', 'View all', `${requestsHref}?tab=active`)}
			{@render seg(
				[
					{ id: 'all', label: 'All', count: out?.rows.length ?? 0 },
					{ id: 'overdue', label: 'Overdue', count: out?.overdueItems ?? 0 }
				],
				outFilter,
				(id) => (outFilter = id as 'all' | 'overdue')
			)}
			{#if loading}
				{@render rowsSkeleton(3)}
			{:else if !outRows.length}
				{@render empty(outFilter === 'all' ? 'No equipment is out right now.' : 'Nothing out is overdue.')}
			{:else}
				<ul class="mt-2 flex-1">
					{#each outRows as r (r.id ?? r.name)}
						{@const pct = r.owned ? Math.round((r.out / r.owned) * 100) : 100}
						<li class="dash-row relative flex items-center gap-3 border-b border-gray-100 px-5 last:border-b-0 hover:bg-gray-50">
							{#if r.id}<button type="button" class="absolute inset-0 cursor-pointer" aria-label="See the details of {r.name}" onclick={() => openEquipment(r.id)}></button>{:else}<a href={itemHref(r.id)} class="absolute inset-0" aria-label="Open {r.name}"></a>{/if}
							<EquipmentPhoto name={r.name} picture={r.picture} size={36} href={itemHref(r.id)} itemId={r.id} class="relative z-[1]" />
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-semibold text-gray-900">{r.name}</p>
								<p class="flex items-center gap-1.5 text-xs text-gray-500">
									<span class="flex -space-x-1.5">{#each r.students as p, j (j)}<PersonAvatar name={p.name} photoUrl={p.photoUrl} size={18} ring />{/each}</span>
									<span class="truncate">{r.studentCount} student{r.studentCount === 1 ? '' : 's'}</span>
								</p>
								<div class="mt-1 h-1 w-full overflow-hidden rounded-full bg-gray-100"><div class="h-full rounded-full {r.overdue ? 'bg-red-500' : 'bg-violet-500'}" style="width:{pct}%"></div></div>
							</div>
							<div class="shrink-0 text-right">
								<p class="text-sm font-bold text-gray-900">{r.out} of {r.owned}</p>
								<p class="text-[11px] {r.overdue ? 'font-semibold text-red-700' : 'text-gray-500'}">{r.overdue ? `${r.overdue} overdue` : `${pct}% out`}</p>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
			{@render cardFoot(out ? `${out.pieces} pieces out with ${out.students} student${out.students === 1 ? '' : 's'}` : '', 'Who has what', `${requestsHref}?tab=active`)}
		</section>
	</div>
</div>

{#if !reviewHref}
	<UnderReviewPanel open={reviewOpen} version={overview?.generatedAt} onclose={() => (reviewOpen = false)} />
{/if}

<style>
	/* One row height everywhere, so cards side by side line up row for row. */
	.dash-row {
		height: 62px;
	}
	.dash-card {
		box-shadow: 0 1px 2px rgb(16 24 40 / 0.04);
	}
	.trend .grid {
		stroke: #eef0f3;
		stroke-width: 1;
	}
	.trend .tick {
		font-size: 11px;
		fill: #9ca3af;
	}
	.trend .area {
		fill: rgb(219 39 119 / 0.08);
	}
	.trend .cur {
		fill: none;
		stroke: #db2777;
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.trend .prev {
		fill: none;
		stroke: #9ca3af;
		stroke-width: 1.75;
		stroke-dasharray: 4 4;
	}
	.trend .cross {
		stroke: #d1d5db;
		stroke-width: 1;
	}
	.trend .dot-cur {
		fill: #db2777;
		stroke: #fff;
		stroke-width: 2;
	}
	.trend .dot-prev {
		fill: #9ca3af;
		stroke: #fff;
		stroke-width: 2;
	}
	.donut-track {
		stroke: #f3f4f6;
	}
	:global(html.dark) .trend .grid {
		stroke: rgb(255 255 255 / 0.08);
	}
	:global(html.dark) .trend .area {
		fill: rgb(244 114 182 / 0.12);
	}
	:global(html.dark) .trend .dot-cur,
	:global(html.dark) .trend .dot-prev {
		stroke: #111827;
	}
	:global(html.dark) .watch-pill {
		--tw-ring-color: rgb(255 255 255 / 0.14);
	}
	:global(html.dark) .donut-track {
		stroke: rgb(255 255 255 / 0.06);
	}
</style>
