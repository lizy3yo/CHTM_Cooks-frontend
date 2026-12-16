<script lang="ts">
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import { statusLabel, statusBadge } from '$lib/utils/statusDisplay';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { user, authStore, justLoggedIn } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import {
		fetchAnalytics,
		peekCachedAnalytics,
		type AnalyticsReport
	} from '$lib/api/analyticsReports';
	import { usersAPI, type UserResponse } from '$lib/api/users';
	import { classCodesAPI, type ClassCodeStats } from '$lib/api/classCodes';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { inventoryItemsAPI, type InventoryItem } from '$lib/api/inventory';
	import {
		fetchOperationsOverview,
		peekCachedOperationsOverview,
		type OperationsOverview
	} from '$lib/api/operationsDashboard';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import OperationsDashboard from '$lib/components/dashboard/OperationsDashboard.svelte';
	import DashboardSkeletonLoader from '$lib/components/ui/DashboardSkeletonLoader.svelte';
	import {
		Users,
		GraduationCap,
		ClipboardList,
		Package,
		TrendingUp,
		TrendingDown,
		Activity,
		AlertTriangle,
		CheckCircle2,
		Clock,
		ArrowRight,
		BarChart3,
		ShieldAlert,
		PackageOpen,
		Database,
		Eye,
		Wifi,
		WifiOff
	} from 'lucide-svelte';

	// ── State ─────────────────────────────────────────────────────────────────
	// First render (server and hydration): start from the cache or the server
	// seed, so the dashboard renders with data instead of skeletons.
	/** This month so far (local dates): the same range as the embedded operations panels, so the report is shared. */
	function monthRange() {
		const now = new Date();
		const pad = (n: number) => String(n).padStart(2, '0');
		const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
		return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(now) };
	}
	const initialReport = peekCachedAnalytics({ period: 'month', ...monthRange() });
	const cachedUsers = usersAPI.peekCachedUsers({ limit: 5 });
	const cachedClassStats = classCodesAPI.peekCachedStats();
	const cachedRequests = borrowRequestsAPI.peekCachedList({ limit: 10, sortBy: 'createdAt' });
	const cachedInventory = inventoryItemsAPI.peekCachedList();
	const cachedOverview = peekCachedOperationsOverview();

	let loading = $state(
		!initialReport || !cachedUsers || !cachedClassStats || !cachedRequests || !cachedInventory
	);
	let cardsLoading = $state(
		!cachedUsers || !cachedClassStats || !cachedRequests || !cachedInventory
	);
	let recentUsersRequestsLoading = $state(!cachedUsers || !cachedRequests);
	let classInventoryLoading = $state(!cachedClassStats || !cachedInventory);
	let systemPerformanceLoading = $state(!initialReport);
	let sseConnected = $state(false);
	let report = $state<AnalyticsReport | null>(initialReport);
	let currentTime = $state(new Date());

	let _pollInterval: ReturnType<typeof setInterval> | null = null;
	let _unsubscribeUsers: (() => void) | null = null;
	let _unsubscribeClass: (() => void) | null = null;
	let _unsubscribeBorrow: (() => void) | null = null;
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	let inFlightLoadId = 0;

	function scheduleRefresh(forceRefresh = false): void {
		if (refreshTimer !== null) clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			refreshTimer = null;
			void loadDashboardData(false, forceRefresh);
		}, 250);
	}

	// Dashboard data
	let totalUsers = $state(0);
	let usersByRole = $state<Record<string, number>>({});
	let recentUsers = $state<UserResponse[]>([]);

	let classStats = $state<ClassCodeStats | null>(null);
	let activeClasses = $state(0);

	let totalRequests = $state(0);
	let pendingRequests = $state(0);
	let currentlyBorrowedCount = $state(0);
	let overdueRequests = $state(0);
	let recentRequests = $state<BorrowRequestRecord[]>([]);

	let totalInventory = $state(0);
	let lowStockItems = $state(0);
	let outOfStockItems = $state(0);
	let totalCategories = $state(0);

	function syncInventoryAlertCounts(summary: AnalyticsReport['inventory']['summary'] | null | undefined): void {
		const outOfStockCount = summary?.outOfStockCount ?? 0;
		const lowStockCount = summary?.lowStockCount ?? 0;

		// The server counts "low" without the out-of-stock items already.
		lowStockItems = lowStockCount;
		outOfStockItems = outOfStockCount;
	}

	// Synchronously populate from cache if they are available
	if (cachedUsers) {
		totalUsers = cachedUsers.pagination.total;
		recentUsers = cachedUsers.users;
		usersByRole = cachedUsers.roleCounts ?? {};
	}

	if (cachedClassStats) {
		classStats = cachedClassStats;
		activeClasses = cachedClassStats.activeClasses;
	}

	if (cachedRequests) {
		totalRequests = cachedRequests.total;
		recentRequests = cachedRequests.requests;
	}

	/**
	 * Stage counts come from the live operations snapshot. Counting them from
	 * the "recent requests" list would only ever see the newest 10.
	 */
	function syncPipelineCounts(overview: OperationsOverview | null): void {
		if (!overview) return;
		pendingRequests = overview.pipeline.underReview;
		currentlyBorrowedCount = overview.pipeline.borrowed + overview.pipeline.pendingReturn;
		overdueRequests = overview.pipeline.overdue;
	}

	syncPipelineCounts(cachedOverview);

	if (cachedInventory) {
		totalInventory = cachedInventory.total;
		totalCategories = new Set(cachedInventory.items.map((i: InventoryItem) => i.categoryId)).size;
	}

	if (initialReport) {
		syncInventoryAlertCounts(initialReport.inventory.summary);
	}

	// ── Greeting ──────────────────────────────────────────────────────────────
	const greeting = $derived.by(() => {
		const h = currentTime.getHours();
		if (h < 12) return 'Good morning';
		if (h < 18) return 'Good afternoon';
		return 'Good evening';
	});

	// ── Helpers ───────────────────────────────────────────────────────────────
	function getInitials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (!parts.length) return '??';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function formatDate(d: string | Date): string {
		return new Date(d).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function formatTime(d: string | Date): string {
		return new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	}

	function getRoleBadgeColor(role: string): string {
		switch (role) {
			case 'superadmin':
				return 'bg-purple-100 text-purple-700 border-purple-200';
			case 'custodian':
				return 'bg-blue-100 text-blue-700 border-blue-200';
			case 'instructor':
				return 'bg-pink-100 text-pink-700 border-pink-200';
			case 'student':
				return 'bg-gray-100 text-gray-700 border-gray-200';
			default:
				return 'bg-gray-100 text-gray-600 border-gray-200';
		}
	}

	function getStatusBadgeColor(status: string): string {
		return statusBadge(status);
	}

	function formatStatus(status: string): string {
		return statusLabel(status);
	}

	// ── Data Loading ──────────────────────────────────────────────────────────
	async function loadDashboardData(showLoader = true, forceRefresh = true) {
		const hasCache =
			!!report &&
			!!recentUsers.length &&
			!!classStats &&
			!!recentRequests.length &&
			totalInventory > 0;

		if (showLoader && !hasCache) {
			cardsLoading = true;
			recentUsersRequestsLoading = true;
			classInventoryLoading = true;
			systemPerformanceLoading = true;
		}

		const loadId = ++inFlightLoadId;

		try {
			const usersPromise = usersAPI.getAll({ limit: 5, forceRefresh });
			const classStatsPromise = classCodesAPI.getStats(forceRefresh);
			const requestsPromise = borrowRequestsAPI.list(
				{ limit: 10, sortBy: 'createdAt' },
				{ forceRefresh }
			);
			const inventoryPromise = inventoryItemsAPI.getAll({ forceRefresh });
			const analyticsPromise = fetchAnalytics({ period: 'month', ...monthRange(), forceRefresh });
			const overviewPromise = fetchOperationsOverview();

			const results = await Promise.allSettled([
				usersPromise,
				classStatsPromise,
				requestsPromise,
				inventoryPromise,
				analyticsPromise,
				overviewPromise
			]);

			if (loadId !== inFlightLoadId) return;

			const usersRes = results[0];
			const classRes = results[1];
			const reqsRes = results[2];
			const invRes = results[3];
			const analyticsRes = results[4];
			const overviewRes = results[5];

			// 1. Cards (KPI Strip & Health counts)
			if (usersRes.status === 'fulfilled') {
				const usersResVal = usersRes.value;
				totalUsers = usersResVal.pagination.total;
				recentUsers = usersResVal.users;
				usersByRole = usersResVal.roleCounts ?? {};
			}
			if (classRes.status === 'fulfilled') {
				classStats = classRes.value;
				activeClasses = classRes.value.activeClasses;
			}
			if (reqsRes.status === 'fulfilled') {
				const requestsResVal = reqsRes.value;
				totalRequests = requestsResVal.total;
				recentRequests = requestsResVal.requests;
			}
			if (overviewRes.status === 'fulfilled') {
				syncPipelineCounts(overviewRes.value);
			}
			if (invRes.status === 'fulfilled') {
				const inventoryResVal = invRes.value;
				totalInventory = inventoryResVal.total;
				totalCategories = new Set(inventoryResVal.items.map((i: InventoryItem) => i.categoryId))
					.size;
			}

			if (analyticsRes.status === 'fulfilled') {
				report = analyticsRes.value;
				syncInventoryAlertCounts(analyticsRes.value.inventory.summary);
			}
			cardsLoading = false;

			// 2. Recent Users and Recent Requests
			await new Promise((r) => setTimeout(r, 120));
			if (loadId !== inFlightLoadId) return;
			recentUsersRequestsLoading = false;

			// 3. Class Overview and Inventory Health
			await new Promise((r) => setTimeout(r, 120));
			if (loadId !== inFlightLoadId) return;
			classInventoryLoading = false;

			// 4. System Performance (Last 30 Days)
			await new Promise((r) => setTimeout(r, 120));
			if (loadId !== inFlightLoadId) return;
			systemPerformanceLoading = false;
		} catch (error: any) {
			toastStore.error(error.message || 'Failed to load dashboard data', 'Error');
		} finally {
			loading = false;
			cardsLoading = false;
			recentUsersRequestsLoading = false;
			classInventoryLoading = false;
			systemPerformanceLoading = false;
		}
	}

	// ── Lifecycle ─────────────────────────────────────────────────────────────
	onMount(() => {
		if ($justLoggedIn) {
			toastStore.success(
				'Welcome back! You have successfully logged in.',
				'Login Successful',
				5000
			);
			authStore.clearJustLoggedIn();
		}

		void loadDashboardData(loading, false);

		_unsubscribeUsers = usersAPI.subscribeToChanges(() => {
			sseConnected = true;
			scheduleRefresh(true);
		});
		_unsubscribeClass = classCodesAPI.subscribeToChanges(() => {
			sseConnected = true;
			scheduleRefresh(true);
		});
		_unsubscribeBorrow = borrowRequestsAPI.subscribeToChanges(() => {
			sseConnected = true;
			scheduleRefresh(true);
		});

		setTimeout(() => {
			sseConnected = true;
		}, 1500);

		const clockId = setInterval(() => {
			currentTime = new Date();
		}, 60_000);

		_pollInterval = setInterval(() => {
			void loadDashboardData(false, true);
		}, 30_000);

		const onFocus = () => {
			void loadDashboardData(false, true);
		};
		const onVisible = () => {
			if (document.visibilityState === 'visible') void loadDashboardData(false, true);
		};
		window.addEventListener('focus', onFocus);
		document.addEventListener('visibilitychange', onVisible);

		return () => {
			clearInterval(clockId);
			_unsubscribeUsers?.();
			_unsubscribeClass?.();
			_unsubscribeBorrow?.();
			if (_pollInterval !== null) clearInterval(_pollInterval);
			if (refreshTimer !== null) clearTimeout(refreshTimer);
			window.removeEventListener('focus', onFocus);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});
</script>

<svelte:head><title>Dashboard - Superadmin</title></svelte:head>

<div class="space-y-6">
	<!-- ── Header ─────────────────────────────────────────────────────────── -->
	<div class="flex items-start justify-between gap-3">
		<div class="min-w-0">
			<h1 class="text-2xl font-bold text-gray-900 sm:text-3xl">{greeting}, {$user?.firstName}</h1>
			<p class="mt-0.5 text-sm text-gray-500">Superadmin Control Center — System-Wide Overview</p>
		</div>
	</div>

		<!-- ── KPI Strip ───────────────────────────────────────────────────── -->
		<StatBar class="grid-cols-2 lg:grid-cols-4">
			<StatCard label="Total Users" value={totalUsers.toLocaleString()} hint="Manage users" loading={cardsLoading} href="/superadmin/users" />

			<StatCard label="Active Classes" value={activeClasses} hint="View classes" loading={cardsLoading} href="/superadmin/class-codes" />

			<StatCard label="Total Requests" value={totalRequests.toLocaleString()} hint="View requests" loading={cardsLoading} href="/superadmin/requests" />

			<StatCard label="Inventory Items" value={totalInventory.toLocaleString()} hint="View inventory" loading={cardsLoading} href="/superadmin/inventory" />
		</StatBar>

		<!-- ── System Health & Alerts ────────────────────────────────────────── -->
		<StatBar class="grid-cols-3">
			<StatCard label="Under Review" value={pendingRequests} hint="Awaiting approval" tone="attention" loading={cardsLoading} href="/superadmin/requests?filter=pending_approval" />

			<StatCard label="Currently Borrowed" value={currentlyBorrowedCount} hint="Requests out right now" loading={cardsLoading} href="/superadmin/requests?filter=active_borrowings" />

			<StatCard label="Overdue Returns" value={overdueRequests} hint="Past return date" tone="critical" loading={cardsLoading} href="/superadmin/requests?filter=overdue" />


		</StatBar>
	
	<!-- ── Main Content Grid ──────────────────────────────────────────────── -->
	{#if recentUsersRequestsLoading}
		<div class="grid animate-pulse grid-cols-1 gap-6 lg:grid-cols-2">
			{#each Array(2) as _}
				<div class="space-y-4 rounded-xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
					<div class="flex justify-between">
						<Skeleton class="h-5 w-40" />
						<Skeleton class="h-4 w-16" />
					</div>
					<div class="space-y-3">
						{#each Array(5) as _}
							<div class="flex items-center gap-3">
								<Skeleton variant="circle" class="h-10 w-10" />
								<div class="flex-1 space-y-2">
									<Skeleton class="h-4 w-3/4" />
									<Skeleton class="h-3 w-1/2" />
								</div>
								<Skeleton class="h-5 w-16" />
							</div>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
			<!-- Recent Users -->
			<div class="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-gray-100">
				<div class="flex items-center justify-between border-b border-gray-100 px-5 py-4">
					<div class="flex items-center gap-2">
						<Users size={16} class="text-purple-500" />
						<h2 class="text-sm font-semibold text-gray-900">Recent Users</h2>
					</div>
					<a
						href="/superadmin/users"
						class="flex items-center gap-1 text-xs font-medium text-purple-600 hover:text-purple-700"
					>
						View all <ArrowRight size={13} />
					</a>
				</div>
				<!-- Everyone, by role -->
				{#if Object.keys(usersByRole).length}
					<div class="flex flex-wrap gap-2 border-b border-gray-100 px-5 py-3">
						{#each [['student', 'Students'], ['instructor', 'Instructors'], ['custodian', 'Custodians'], ['admin', 'Admins'], ['superadmin', 'Superadmins']] as [key, label] (key)}
							<a href="/superadmin/users?role={key}" class="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-gray-100 px-3 text-xs font-medium text-gray-700 hover:bg-purple-50 hover:text-purple-700">
								{label}<span class="font-bold text-gray-900">{(usersByRole[key] ?? 0).toLocaleString()}</span>
							</a>
						{/each}
					</div>
				{/if}
				{#if recentUsers.length === 0}
					<div class="flex h-64 items-center justify-center">
						<div class="text-center">
							<Users size={28} class="mx-auto text-purple-600" />
							<p class="mt-3 text-sm text-gray-500">No users found</p>
						</div>
					</div>
				{:else}
					<div class="divide-y divide-gray-50">
						{#each recentUsers as user}
							<div class="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-gray-50">
								<div
									class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-linear-to-br from-pink-500 to-rose-600 text-sm font-semibold text-white"
								>
									{#if user.profilePhotoUrl}
										<img
											src={user.profilePhotoUrl}
											alt="{user.firstName} {user.lastName}"
											class="h-full w-full object-cover"
										/>
									{:else}
										{getInitials(`${user.firstName} ${user.lastName}`)}
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-semibold text-gray-900">
										{user.firstName}
										{user.lastName}
									</p>
									<p class="truncate text-xs text-gray-500">{user.email}</p>
								</div>
								<span
									class="shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold {getRoleBadgeColor(
										user.role
									)}"
								>
									{user.role}
								</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<!-- Recent Requests -->
			<div class="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-gray-100">
				<div class="flex items-center justify-between border-b border-gray-100 px-5 py-4">
					<div class="flex items-center gap-2">
						<ClipboardList size={16} class="text-blue-500" />
						<h2 class="text-sm font-semibold text-gray-900">Recent Requests</h2>
					</div>
					<a
						href="/superadmin/requests"
						class="flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
					>
						View all <ArrowRight size={13} />
					</a>
				</div>
				{#if recentRequests.length === 0}
					<div class="flex h-64 items-center justify-center">
						<div class="text-center">
							<ClipboardList size={28} class="mx-auto text-blue-600" />
							<p class="mt-3 text-sm text-gray-500">No requests found</p>
						</div>
					</div>
				{:else}
					<div class="divide-y divide-gray-50">
						{#each recentRequests.slice(0, 5) as request}
							<div class="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-gray-50">
								<div
									class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-linear-to-br from-pink-500 to-rose-600 text-sm font-semibold text-white"
								>
									{#if request.student?.profilePhotoUrl}
										<img
											src={request.student.profilePhotoUrl}
											alt={request.student.fullName}
											class="h-full w-full object-cover"
										/>
									{:else}
										{getInitials(request.student?.fullName || 'Student')}
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-semibold text-gray-900">
										{request.student?.fullName || 'Unknown Student'}
									</p>
									<p class="text-xs text-gray-500">
										{request.items.length} item{request.items.length !== 1 ? 's' : ''} · {formatDate(
											request.createdAt
										)}
									</p>
								</div>
								<span
									class="shrink-0 rounded-full px-2.5 ring-1 py-0.5 text-xs font-semibold {getStatusBadgeColor(
										request.status
									)}"
								>
									{formatStatus(request.status)}
								</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	{/if}

	{#if classInventoryLoading}
		<div class="grid animate-pulse grid-cols-1 gap-6 lg:grid-cols-2">
			{#each Array(2) as _}
				<div class="space-y-4 rounded-xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
					<div class="flex justify-between">
						<Skeleton class="h-5 w-40" />
						<Skeleton class="h-4 w-16" />
					</div>
					<div class="grid grid-cols-2 gap-4">
						{#each Array(4) as _}
							<div class="space-y-2 rounded-lg border border-gray-100 bg-gray-50 p-4">
								<Skeleton class="mx-auto h-7 w-12" />
								<Skeleton class="mx-auto h-3 w-20" />
							</div>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
			<!-- Class Statistics -->
			{#if classStats}
				<div class="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-gray-100">
					<div class="flex items-center justify-between border-b border-gray-100 px-5 py-4">
						<div class="flex items-center gap-2">
							<GraduationCap size={16} class="text-pink-500" />
							<h2 class="text-sm font-semibold text-gray-900">Class Overview</h2>
						</div>
						<a
							href="/superadmin/class-codes"
							class="flex items-center gap-1 text-xs font-medium text-pink-600 hover:text-pink-700"
						>
							Manage <ArrowRight size={13} />
						</a>
					</div>
					<div class="p-5">
						<div class="grid grid-cols-2 gap-4">
							<div class="rounded-lg border border-gray-100 bg-gray-50 p-4 text-center">
								<p class="text-2xl font-bold text-gray-900">{classStats.activeClasses}</p>
								<p class="mt-1 text-xs text-gray-500">Active Classes</p>
							</div>
							<div class="rounded-lg border border-gray-100 bg-gray-50 p-4 text-center">
								<p class="text-2xl font-bold text-pink-600">{classStats.totalStudents}</p>
								<p class="mt-1 text-xs text-gray-500">Total Students</p>
							</div>
							<div class="rounded-lg border border-gray-100 bg-gray-50 p-4 text-center">
								<p class="text-2xl font-bold text-blue-600">{classStats.avgClassSize.toFixed(1)}</p>
								<p class="mt-1 text-xs text-gray-500">Average Class Size</p>
							</div>
							<div class="rounded-lg border border-gray-100 bg-gray-50 p-4 text-center">
								<p class="text-2xl font-bold text-purple-600">{classStats.totalInstructors}</p>
								<p class="mt-1 text-xs text-gray-500">Assigned Instructors</p>
							</div>
						</div>
					</div>
				</div>
			{/if}

			<!-- Inventory Health -->
			<div class="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-gray-100">
				<div class="flex items-center justify-between border-b border-gray-100 px-5 py-4">
					<div class="flex items-center gap-2">
						<Package size={16} class="text-emerald-500" />
						<h2 class="text-sm font-semibold text-gray-900">Inventory</h2>
					</div>
					<a
						href="/superadmin/inventory"
						class="flex items-center gap-1 text-xs font-medium text-emerald-600 hover:text-emerald-700"
					>
						View all <ArrowRight size={13} />
					</a>
				</div>
				<div class="p-5">
					<div class="grid grid-cols-2 gap-4">
						<div class="rounded-lg border border-gray-100 bg-gray-50 p-4 text-center">
							<p class="text-2xl font-bold text-gray-900">{totalInventory}</p>
							<p class="mt-1 text-xs text-gray-500">Total Items</p>
						</div>
						<div class="rounded-lg border border-gray-100 bg-gray-50 p-4 text-center">
							<p class="text-2xl font-bold text-blue-600">{totalCategories}</p>
							<p class="mt-1 text-xs text-gray-500">Item Categories</p>
						</div>
					</div>
				</div>
			</div>
		</div>
	{/if}

	<!-- ── Live operations (same panels as admin and custodian) ───────────── -->
	<OperationsDashboard
		embedded
		basePath="/superadmin"
		tourPrefix="superadmin"
		analyticsHref="/superadmin/analytics"
		reviewHref="/superadmin/requests?tab=pending"
		replacementHref="/superadmin/requests?tab=obligations"
	/>
</div>
