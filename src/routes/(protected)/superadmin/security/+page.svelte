<script lang="ts">
	import { onMount } from 'svelte';
	import {
		Shield,
		Users,
		TriangleAlert,
		Lock,
		Search,
		Laptop,
		Smartphone,
		Globe,
		LogOut,
		ShieldAlert,
		CircleCheck,
		CircleX,
		ShieldCheck,
		ToggleLeft,
		ToggleRight,
		Trash2,
		Plus,
		Clock
	} from 'lucide-svelte';
	import { usersAPI, type UserResponse } from '$lib/api/users';
	import { seeded } from '$lib/ssr/pageSeed';
	import { toastStore } from '$lib/stores/toast';
	import { confirmStore } from '$lib/stores/confirm';
	import { recallView, rememberView } from '$lib/stores/viewMemory.svelte';
	import { describeUserAgent } from '$lib/utils/userAgent';

	type Tab = 'sessions' | 'failed-logins' | 'access-control';
	const saved = recallView<{ activeTab: Tab; searchQuery: string }>();

	// ─── Tab state ────────────────────────────────────────────────────────────────
	let activeTab = $state<Tab>(saved.activeTab ?? 'sessions');

	// First render (server and hydration): start from the cache or the server
	// seed for the three reads onMount makes, so the page renders with data.
	const initialUsers = usersAPI.peekCachedUsers({ limit: 500 });
	const initialFailedLogins = seeded<any>('/api/security/failed-logins');
	const initialSettings = seeded<any>('/api/security/settings');
	const initialSessions = seeded<{ sessions: SessionInfo[] }>('/api/security/sessions');
	const initialAudit = seeded<{ report: AuditReport | null }>('/api/security/audit');

	// ─── UI state ─────────────────────────────────────────────────────────────────
	let searchQuery = $state(saved.searchQuery ?? '');
	let loading = $state(!initialUsers);

	rememberView(() => ({ activeTab, searchQuery }));

	// ─── Users / sessions ─────────────────────────────────────────────────────────
	let allUsers = $state<UserResponse[]>(initialUsers?.users ?? []);

	// ─── Last sign-in per user (address and browser) ─────────────────────────────
	interface SessionInfo {
		userId: string;
		ipAddress: string | null;
		userAgent: string | null;
		signedInAt: string;
		lastActivityAt: string;
		keepSignedIn: boolean;
	}
	let sessionsByUser = $state<Map<string, SessionInfo>>(
		new Map((initialSessions?.sessions ?? []).map((s) => [s.userId, s]))
	);

	// ─── Security audit ("Run Security Audit") ───────────────────────────────────
	interface AuditCheck {
		id: string;
		title: string;
		status: 'pass' | 'fail';
		severity: 'high' | 'medium' | 'low' | null;
		detail: string;
		items: string[];
		more: number;
	}
	interface AuditReport {
		ranAt: string;
		ranBy: string | null;
		riskLevel: 'high' | 'medium' | 'low';
		summary: { passed: number; high: number; medium: number; low: number };
		checks: AuditCheck[];
	}
	let auditReport = $state<AuditReport | null>(initialAudit?.report ?? null);
	let runningAudit = $state(false);
	let showAudit = $state(false);
	let showPassed = $state(false);

	const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;
	const auditFindings = $derived(
		(auditReport?.checks ?? [])
			.filter((c) => c.status === 'fail')
			.sort((a, b) => SEVERITY_ORDER[a.severity ?? 'low'] - SEVERITY_ORDER[b.severity ?? 'low'])
	);
	const auditPassed = $derived((auditReport?.checks ?? []).filter((c) => c.status === 'pass'));

	const RISK_STYLE = {
		high: { label: 'High', text: 'text-red-600', bg: 'bg-red-50', icon: 'text-red-600' },
		medium: { label: 'Medium', text: 'text-amber-600', bg: 'bg-amber-50', icon: 'text-amber-600' },
		low: { label: 'Low', text: 'text-emerald-600', bg: 'bg-emerald-50', icon: 'text-emerald-600' }
	} as const;
	const SEVERITY_BADGE = {
		high: 'bg-red-50 text-red-700 border-red-200',
		medium: 'bg-amber-50 text-amber-700 border-amber-200',
		low: 'bg-sky-50 text-sky-700 border-sky-200'
	} as const;

	async function runAudit() {
		if (runningAudit) return;
		runningAudit = true;
		try {
			const res = await fetch('/api/security/audit', {
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: '{}'
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok || !data.report) {
				toastStore.error(data.error || 'The security audit could not run.');
				return;
			}
			auditReport = data.report;
			showPassed = false;
			showAudit = true;
			const issues = auditFindings.length;
			toastStore.success(issues ? `Audit complete: ${issues} issue${issues === 1 ? '' : 's'} found.` : 'Audit complete: no issues found.');
		} catch (err: any) {
			toastStore.error(err.message || 'The security audit could not run.');
		} finally {
			runningAudit = false;
		}
	}

	// ─── Failed logins ────────────────────────────────────────────────────────────
	interface FailedLogin {
		id: string;
		timestamp: string;
		ip: string;
		attemptedUser: string;
		reason: string;
	}
	let failedLogins = $state<FailedLogin[]>(
		initialFailedLogins ? (initialFailedLogins.failedLogins ?? initialFailedLogins ?? []) : []
	);
	let loadingFailedLogins = $state(false);

	// ─── Access control / settings ────────────────────────────────────────────────
	let blockedIPs = $state<string[]>(initialSettings?.blockedIPs ?? []);
	let require2FA = $state<boolean>(initialSettings?.require2FA ?? false);
	let sessionTimeout = $state(String(initialSettings?.sessionTimeoutMinutes ?? 30));
	let newIPInput = $state('');
	let addIPError = $state('');
	let savingSettings = $state(false);
	let loadingSettings = $state(false);

	// ─── Derived ──────────────────────────────────────────────────────────────────
	// Users with a live session (signed in, not ended, not timed out).
	let activeUsers = $derived(allUsers.filter((u) => sessionsByUser.has(u.id)));

	let stats = $derived({
		activeSessions: activeUsers.length,
		failedLogins: failedLogins.length,
		blockedIPs: blockedIPs.length
	});

	let filteredSessions = $derived(
		activeUsers.filter((u) => {
			if (!searchQuery) return true;
			const q = searchQuery.toLowerCase();
			return (
				u.firstName?.toLowerCase().includes(q) ||
				u.lastName?.toLowerCase().includes(q) ||
				u.email?.toLowerCase().includes(q) ||
				u.role?.toLowerCase().includes(q)
			);
		})
	);

	// ─── Lifecycle ────────────────────────────────────────────────────────────────
	let _pollInterval: ReturnType<typeof setInterval> | null = null;

	onMount(() => {
		// Already showing server/cached users: refresh without the skeleton.
		void loadUsers(!!initialUsers);
		void loadFailedLogins();
		void loadSettings();
		void loadSessions();

		_pollInterval = setInterval(() => {
			void loadFailedLogins();
			void loadSessions();
		}, 30_000);

		// Live: accounts created, edited or deactivated elsewhere show at once.
		const unsubscribeUsers = usersAPI.subscribeToChanges((event) => {
			if (event.reason !== 'connect') void loadUsers(true);
		});

		return () => {
			unsubscribeUsers();
			if (_pollInterval !== null) clearInterval(_pollInterval);
		};
	});

	// ─── Data loaders ─────────────────────────────────────────────────────────────
	/** `background` keeps the table on screen while it is re-read. */
	async function loadUsers(background = false) {
		if (!background) loading = true;
		try {
			const res = await usersAPI.getAll({ limit: 500, forceRefresh: true });
			allUsers = res.users;
		} catch (err: any) {
			toastStore.error(err.message || 'Failed to load users');
		} finally {
			loading = false;
		}
	}

	async function loadSessions() {
		try {
			const res = await fetch('/api/security/sessions', { credentials: 'include' });
			if (res.ok) {
				const data = (await res.json()) as { sessions?: SessionInfo[] };
				sessionsByUser = new Map((data.sessions ?? []).map((s) => [s.userId, s]));
			}
		} catch {
			// keep what is shown
		}
	}

	async function loadFailedLogins() {
		loadingFailedLogins = true;
		try {
			const res = await fetch('/api/security/failed-logins', {
				credentials: 'include'
			});
			if (res.ok) {
				const data = await res.json();
				failedLogins = data.failedLogins ?? data ?? [];
			}
		} catch {
			// silently ignore poll errors
		} finally {
			loadingFailedLogins = false;
		}
	}

	async function loadSettings() {
		loadingSettings = true;
		try {
			const res = await fetch('/api/security/settings', { credentials: 'include' });
			if (res.ok) {
				const data = await res.json();
				blockedIPs = data.blockedIPs ?? [];
				require2FA = data.require2FA ?? false;
				sessionTimeout = String(data.sessionTimeoutMinutes ?? 30);
			}
		} catch {
			// silently ignore
		} finally {
			loadingSettings = false;
		}
	}

	async function saveSettings() {
		savingSettings = true;
		try {
			const res = await fetch('/api/security/settings', {
				method: 'PUT',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					blockedIPs,
					require2FA,
					sessionTimeoutMinutes: Number(sessionTimeout)
				})
			});
			if (res.ok) {
				toastStore.success('Security settings saved successfully.');
			} else {
				toastStore.error('Failed to save settings.');
			}
		} catch (err: any) {
			toastStore.error(err.message || 'Failed to save settings.');
		} finally {
			savingSettings = false;
		}
	}

	function addIP() {
		addIPError = '';
		const ipRegex = /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/;
		if (!ipRegex.test(newIPInput.trim())) {
			addIPError = 'Invalid IP address or CIDR range (e.g. 192.168.1.1 or 10.0.0.0/24)';
			return;
		}
		const ip = newIPInput.trim();
		if (!blockedIPs.includes(ip)) {
			blockedIPs = [...blockedIPs, ip];
			void saveSettings();
		}
		newIPInput = '';
	}

	function removeIP(ip: string) {
		blockedIPs = blockedIPs.filter((b) => b !== ip);
		void saveSettings();
	}

	function blockIPFromLog(ip: string) {
		if (!blockedIPs.includes(ip)) {
			blockedIPs = [...blockedIPs, ip];
			void saveSettings();
			toastStore.success(`IP ${ip} has been blocked.`);
		} else {
			toastStore.info(`IP ${ip} is already blocked.`);
		}
	}

	/** Ends every session of the user on every device (they must sign in again). */
	async function forceLogout(userId: string, name: string) {
		const confirmed = await confirmStore.danger(
			`${name} will be signed out on every device and must sign in again.`,
			'Force logout?',
			'Force Logout'
		);
		if (!confirmed) return;
		try {
			const res = await fetch(`/api/security/sessions/${encodeURIComponent(userId)}/revoke`, {
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: '{}'
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				toastStore.error(data.error || 'Could not sign this user out.');
				return;
			}
			const next = new Map(sessionsByUser);
			next.delete(userId);
			sessionsByUser = next;
			toastStore.success(`${name} has been signed out on every device.`);
		} catch (err: any) {
			toastStore.error(err.message || 'Could not sign this user out.');
		}
	}

	/** Device of the user's last recorded sign-in, or null when none is recorded. */
	function getDevice(userId: string): { icon: typeof Laptop; label: string } | null {
		const info = describeUserAgent(sessionsByUser.get(userId)?.userAgent);
		return info ? { icon: info.mobile ? Smartphone : Laptop, label: info.label } : null;
	}

	function formatTimeAgo(dateString: string | undefined): string {
		if (!dateString) return '—';
		const date = new Date(dateString);
		const diff = (Date.now() - date.getTime()) / 1000;
		const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
		if (diff < 60) return rtf.format(-Math.round(diff), 'second');
		if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
		if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
		return rtf.format(-Math.round(diff / 86400), 'day');
	}

	function formatReason(reason: string): string {
		const map: Record<string, string> = {
			invalid_password: 'Wrong Password',
			user_not_found: 'Unknown User',
			account_disabled: 'Account Disabled',
			too_many_attempts: 'Rate Limited',
			invalid_credentials: 'Invalid Credentials',
			expired_token: 'Expired Token'
		};
		return map[reason] ?? reason.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
	}

	function getRiskBadge(reason: string): string {
		const high = ['too_many_attempts', 'account_disabled'];
		const medium = ['invalid_password', 'invalid_credentials'];
		if (high.includes(reason)) return 'bg-red-50 text-red-700 border-red-200';
		if (medium.includes(reason)) return 'bg-amber-50 text-amber-700 border-amber-200';
		return 'bg-gray-50 text-gray-600 border-gray-200';
	}

	async function clearFailedLogins() {
		const ok = await confirmStore.danger(
			`Delete all ${failedLogins.length} failed sign-in records? This can't be undone, and the security audit loses this history.`,
			'Clear failed sign-ins',
			'Delete records'
		);
		if (!ok) return;
		try {
			const res = await fetch('/api/security/failed-logins', {
				method: 'DELETE',
				credentials: 'include'
			});
			if (res.ok) {
				failedLogins = [];
				toastStore.success('Failed login records cleared.');
			} else {
				toastStore.error('Failed to clear records.');
			}
		} catch (err: any) {
			toastStore.error(err.message || 'Failed to clear records.');
		}
	}
</script>

<svelte:head>
	<title>Security Management | CHTM Cooks Superadmin</title>
</svelte:head>

<div class="space-y-6">
	<!-- Header -->
	<div class="flex items-start justify-between gap-3">
		<div class="min-w-0">
			<h1 class="text-2xl font-bold text-gray-900 sm:text-3xl">Security Management</h1>
			<p class="mt-0.5 text-sm text-gray-500">
				Monitor active sessions, failed logins, and manage access control policies.
			</p>
		</div>
		<button
			onclick={runAudit}
			disabled={runningAudit}
			class="inline-flex shrink-0 items-center gap-2 rounded-lg bg-pink-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-pink-700 focus:outline-none focus:ring-2 focus:ring-pink-500/40 disabled:cursor-not-allowed disabled:opacity-60"
		>
			{#if runningAudit}
				<span class="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></span>
				Running audit...
			{:else}
				<ShieldCheck size={16} />
				Run Security Audit
			{/if}
		</button>
	</div>

	<!-- Stat Cards -->
	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
		<!-- Active Sessions -->
		<div class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
			<div class="flex items-center justify-between">
				<p class="text-sm font-medium text-gray-500">Active Sessions</p>
				<span class="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50">
					<Users size={18} class="text-emerald-600" />
				</span>
			</div>
			<p class="mt-2 text-3xl font-bold text-gray-900">{stats.activeSessions}</p>
			<p class="mt-1 text-xs text-gray-400">Signed in right now</p>
		</div>

		<!-- Failed Logins -->
		<div class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
			<div class="flex items-center justify-between">
				<p class="text-sm font-medium text-gray-500">Failed Logins</p>
				<span class="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50">
					<TriangleAlert size={18} class="text-amber-600" />
				</span>
			</div>
			<p class="mt-2 text-3xl font-bold text-gray-900">{stats.failedLogins}</p>
			<p class="mt-1 text-xs text-gray-400">Recorded failed attempts</p>
		</div>

		<!-- Blacklisted IPs -->
		<div class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
			<div class="flex items-center justify-between">
				<p class="text-sm font-medium text-gray-500">Blacklisted IPs</p>
				<span class="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50">
					<ShieldAlert size={18} class="text-red-600" />
				</span>
			</div>
			<p class="mt-2 text-3xl font-bold text-gray-900">{stats.blockedIPs}</p>
			<p class="mt-1 text-xs text-gray-400">IPs currently blocked</p>
		</div>

		<!-- System Risk Level (latest security audit) -->
		{#if auditReport}
			{@const risk = RISK_STYLE[auditReport.riskLevel]}
			<button
				type="button"
				onclick={() => { showPassed = false; showAudit = true; }}
				class="rounded-xl border border-gray-200 bg-white p-5 text-left shadow-sm transition hover:border-pink-200 hover:shadow-md"
			>
				<div class="flex items-center justify-between">
					<p class="text-sm font-medium text-gray-500">System Risk Level</p>
					<span class="flex h-9 w-9 items-center justify-center rounded-lg {risk.bg}">
						<Shield size={18} class={risk.icon} />
					</span>
				</div>
				<p class="mt-2 text-3xl font-bold {risk.text}">{risk.label}</p>
				<p class="mt-1 text-xs text-gray-400">
					{auditFindings.length === 0 ? 'No issues found' : `${auditFindings.length} issue${auditFindings.length === 1 ? '' : 's'} found`}
					· audited {formatTimeAgo(auditReport.ranAt)}
				</p>
			</button>
		{:else}
			<div class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
				<div class="flex items-center justify-between">
					<p class="text-sm font-medium text-gray-500">System Risk Level</p>
					<span class="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-100">
						<Shield size={18} class="text-gray-400" />
					</span>
				</div>
				<p class="mt-2 text-3xl font-bold text-gray-400">Not checked</p>
				<p class="mt-1 text-xs text-gray-400">Run a security audit to check</p>
			</div>
		{/if}
	</div>

	<!-- Tab Navigation -->
	<div class="border-b border-gray-200">
		<nav class="-mb-px flex space-x-6 overflow-x-auto">
			<button
				onclick={() => (activeTab = 'sessions')}
				class="flex items-center gap-2 whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition-colors {activeTab === 'sessions'
					? 'border-pink-600 text-pink-600'
					: 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'}"
			>
				<Users size={16} />
				Active Sessions
			</button>
			<button
				onclick={() => (activeTab = 'failed-logins')}
				class="flex items-center gap-2 whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition-colors {activeTab === 'failed-logins'
					? 'border-pink-600 text-pink-600'
					: 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'}"
			>
				<TriangleAlert size={16} />
				Failed Logins
			</button>
			<button
				onclick={() => (activeTab = 'access-control')}
				class="flex items-center gap-2 whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition-colors {activeTab === 'access-control'
					? 'border-pink-600 text-pink-600'
					: 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'}"
			>
				<Lock size={16} />
				Access Control
			</button>
		</nav>
	</div>

	<!-- ── Active Sessions Tab ──────────────────────────────────────────────── -->
	{#if activeTab === 'sessions'}
		<!-- Search bar -->
		<div class="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
			<div class="relative">
				<Search size={18} class="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
				<input
					type="text"
					bind:value={searchQuery}
					placeholder="Search sessions by name, email, or role..."
					class="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-4 text-sm focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
				/>
			</div>
		</div>

		<!-- Sessions table -->
		<div class="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
			{#if loading && activeUsers.length === 0}
				<!-- Skeleton loader -->
				<div class="animate-pulse space-y-0 p-0">
					{#each Array(6) as _}
						<div class="flex items-center gap-4 border-b border-gray-100 px-6 py-4">
							<div class="h-9 w-9 shrink-0 rounded-full bg-gray-200"></div>
							<div class="flex-1 space-y-2">
								<div class="h-4 w-36 rounded bg-gray-200"></div>
								<div class="h-3 w-24 rounded bg-gray-200"></div>
							</div>
							<div class="h-4 w-28 rounded bg-gray-200"></div>
							<div class="h-4 w-20 rounded bg-gray-200"></div>
							<div class="h-4 w-24 rounded bg-gray-200"></div>
							<div class="h-8 w-28 rounded bg-gray-200"></div>
						</div>
					{/each}
				</div>
			{:else if filteredSessions.length === 0}
				<div class="flex flex-col items-center justify-center p-20 text-center">
					<Users class="mb-4 h-12 w-12 text-gray-300" />
					<p class="text-lg font-medium text-gray-900">No active sessions</p>
					<p class="text-sm text-gray-500">No users have been active in the last 24 hours.</p>
				</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="min-w-full divide-y divide-gray-200">
						<thead class="bg-gray-50">
							<tr>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>User</th
								>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>Device</th
								>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>IP Address</th
								>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>Last Activity</th
								>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>Actions</th
								>
							</tr>
						</thead>
						<tbody class="divide-y divide-gray-100 bg-white">
							{#each filteredSessions as user}
								{@const device = getDevice(user.id)}
								<tr class="transition-colors hover:bg-gray-50">
									<td class="whitespace-nowrap px-6 py-4">
										<div class="flex items-center gap-3">
											<div
												class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-linear-to-br from-pink-500 to-rose-600 text-xs font-bold text-white"
											>
												{#if user.profilePhotoUrl}
													<img
														src={user.profilePhotoUrl}
														alt="{user.firstName} {user.lastName}"
														class="h-full w-full object-cover"
														loading="lazy"
													/>
												{:else}
													{user.firstName?.[0] ?? ''}{user.lastName?.[0] ?? ''}
												{/if}
											</div>
											<div>
												<p class="text-sm font-semibold text-gray-900">
													{user.firstName}
													{user.lastName}
												</p>
												<p class="text-xs text-gray-500">{user.email}</p>
											</div>
										</div>
									</td>
									<td class="whitespace-nowrap px-6 py-4">
										{#if device}
											{@const DeviceIcon = device.icon}
											<div class="flex items-center gap-2 text-sm text-gray-700">
												<DeviceIcon size={15} class="text-gray-400" />
												{device.label}
											</div>
										{:else}
											<span class="text-sm text-gray-400">Unknown device</span>
										{/if}
									</td>
									<td class="whitespace-nowrap px-6 py-4">
										<div class="flex items-center gap-2 text-sm text-gray-700">
											<Globe size={14} class="text-gray-400" />
											{#if sessionsByUser.get(user.id)?.ipAddress}
												<span class="font-mono text-xs">{sessionsByUser.get(user.id)?.ipAddress}</span>
											{:else}
												<span class="text-gray-400">Unknown</span>
											{/if}
										</div>
									</td>
									<td class="whitespace-nowrap px-6 py-4">
										<div class="flex items-center gap-1.5 text-sm text-gray-600">
											<Clock size={13} class="text-gray-400" />
											{formatTimeAgo(sessionsByUser.get(user.id)?.lastActivityAt)}
										</div>
									</td>
									<td class="whitespace-nowrap px-6 py-4">
										<button
											onclick={() => forceLogout(user.id, `${user.firstName} ${user.lastName}`)}
											class="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
										>
											<LogOut size={13} />
											Force Logout
										</button>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
	{/if}

	<!-- ── Failed Logins Tab ────────────────────────────────────────────────── -->
	{#if activeTab === 'failed-logins'}
		<div class="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
			<!-- Table header row with Clear All -->
			<div class="flex items-center justify-between border-b border-gray-100 px-6 py-4">
				<div class="flex items-center gap-2">
					<TriangleAlert size={16} class="text-amber-500" />
					<span class="text-sm font-semibold text-gray-700">Failed Login Attempts</span>
					{#if failedLogins.length > 0}
						<span
							class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700"
						>
							{failedLogins.length}
						</span>
					{/if}
				</div>
				{#if failedLogins.length > 0}
					<button
						onclick={clearFailedLogins}
						class="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-600 transition hover:bg-gray-50"
					>
						<Trash2 size={13} />
						Clear All
					</button>
				{/if}
			</div>

			{#if loadingFailedLogins && failedLogins.length === 0}
				<!-- Loading state -->
				<div class="animate-pulse space-y-0">
					{#each Array(5) as _}
						<div class="flex items-center gap-4 border-b border-gray-100 px-6 py-4">
							<div class="h-4 w-32 rounded bg-gray-200"></div>
							<div class="h-4 w-28 rounded bg-gray-200"></div>
							<div class="flex-1 h-4 w-36 rounded bg-gray-200"></div>
							<div class="h-6 w-24 rounded bg-gray-200"></div>
							<div class="h-8 w-24 rounded bg-gray-200"></div>
						</div>
					{/each}
				</div>
			{:else if failedLogins.length === 0}
				<div class="flex flex-col items-center justify-center p-20 text-center">
					<CircleCheck class="mb-4 h-12 w-12 text-emerald-300" />
					<p class="text-lg font-medium text-gray-900">No failed login attempts</p>
					<p class="text-sm text-gray-500">The system has not recorded any failed logins.</p>
				</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="min-w-full divide-y divide-gray-200">
						<thead class="bg-gray-50">
							<tr>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>Timestamp</th
								>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>IP Address</th
								>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>Attempted User</th
								>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>Reason</th
								>
								<th
									scope="col"
									class="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
									>Action</th
								>
							</tr>
						</thead>
						<tbody class="divide-y divide-gray-100 bg-white">
							{#each failedLogins as entry}
								{@const isBlocked = blockedIPs.includes(entry.ip)}
								<tr class="transition-colors hover:bg-gray-50">
									<td class="whitespace-nowrap px-6 py-4">
										<div class="text-sm font-medium text-gray-900">
											{new Date(entry.timestamp).toLocaleDateString('en-US', {
												month: 'short',
												day: 'numeric',
												year: 'numeric'
											})}
										</div>
										<div class="text-xs text-gray-500">
											{new Date(entry.timestamp).toLocaleTimeString('en-US', {
												hour: '2-digit',
												minute: '2-digit',
												second: '2-digit'
											})}
										</div>
									</td>
									<td class="whitespace-nowrap px-6 py-4">
										<span class="font-mono text-sm text-gray-800">{entry.ip}</span>
									</td>
									<td class="whitespace-nowrap px-6 py-4 text-sm text-gray-700">
										{entry.attemptedUser || '—'}
									</td>
									<td class="whitespace-nowrap px-6 py-4">
										<span
											class="inline-flex items-center rounded border px-2.5 py-1 text-xs font-semibold {getRiskBadge(
												entry.reason
											)}"
										>
											{formatReason(entry.reason)}
										</span>
									</td>
									<td class="whitespace-nowrap px-6 py-4">
										{#if isBlocked}
											<span
												class="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-500"
											>
												<CircleX size={13} />
												Blocked
											</span>
										{:else}
											<button
												onclick={() => blockIPFromLog(entry.ip)}
												class="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
											>
												<ShieldAlert size={13} />
												Block IP
											</button>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
	{/if}

	<!-- ── Access Control Tab ───────────────────────────────────────────────── -->
	{#if activeTab === 'access-control'}
		<div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
			<!-- Security Policies -->
			<div class="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
				<div class="mb-5 flex items-center gap-2">
					<Shield size={18} class="text-pink-600" />
					<h2 class="text-base font-semibold text-gray-900">Security Policies</h2>
				</div>

				<div class="space-y-5">
					<!-- 2FA Toggle -->
					<div class="flex items-center justify-between rounded-lg border border-gray-100 bg-gray-50 px-4 py-3">
						<div>
							<p class="text-sm font-semibold text-gray-800">Require Two-Factor Authentication</p>
							<p class="text-xs text-gray-500">Enforce 2FA for all user accounts</p>
						</div>
						<button
							onclick={() => (require2FA = !require2FA)}
							class="flex items-center transition"
							aria-label="Toggle 2FA requirement"
						>
							{#if require2FA}
								<ToggleRight size={32} class="text-pink-600" />
							{:else}
								<ToggleLeft size={32} class="text-gray-400" />
							{/if}
						</button>
					</div>

					<!-- Session Timeout -->
					<div class="rounded-lg border border-gray-100 bg-gray-50 px-4 py-3">
						<label for="session-timeout" class="block text-sm font-semibold text-gray-800"
							>Session Timeout</label
						>
						<p class="mb-2 text-xs text-gray-500">Automatically log out inactive users</p>
						<select
							id="session-timeout"
							bind:value={sessionTimeout}
							class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-500/20"
						>
							<option value="15">15 minutes</option>
							<option value="30">30 minutes</option>
							<option value="60">1 hour</option>
							<option value="120">2 hours</option>
							<option value="480">8 hours</option>
						</select>
					</div>

					<!-- Save button -->
					<button
						onclick={saveSettings}
						disabled={savingSettings || loadingSettings}
						class="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-pink-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-pink-500/40"
					>
						{#if savingSettings}
							<span
								class="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
							></span>
							Saving...
						{:else}
							<CircleCheck size={16} />
							Save Settings
						{/if}
					</button>
				</div>
			</div>

			<!-- IP Blacklist -->
			<div class="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
				<div class="mb-5 flex items-center gap-2">
					<ShieldAlert size={18} class="text-red-500" />
					<h2 class="text-base font-semibold text-gray-900">IP Blacklist</h2>
				</div>

				<!-- Blocked IPs list -->
				<div class="mb-4 max-h-64 space-y-2 overflow-y-auto">
					{#if loadingSettings}
						<div class="animate-pulse space-y-2">
							{#each Array(3) as _}
								<div class="h-10 rounded-lg bg-gray-100"></div>
							{/each}
						</div>
					{:else if blockedIPs.length === 0}
						<div class="flex flex-col items-center justify-center rounded-lg border border-dashed border-gray-200 py-8 text-center">
							<CircleCheck class="mb-2 h-8 w-8 text-gray-300" />
							<p class="text-sm text-gray-500">No IPs are currently blocked</p>
						</div>
					{:else}
						{#each blockedIPs as ip}
							<div
								class="flex items-center justify-between rounded-lg border border-red-100 bg-red-50 px-3 py-2"
							>
								<span class="font-mono text-sm font-medium text-red-800">{ip}</span>
								<button
									onclick={() => removeIP(ip)}
									class="ml-2 rounded p-1 text-red-400 transition hover:bg-red-100 hover:text-red-600"
									aria-label="Remove {ip} from blacklist"
								>
									<Trash2 size={14} />
								</button>
							</div>
						{/each}
					{/if}
				</div>

				<!-- Add IP input -->
				<div class="space-y-2">
					<label for="new-ip" class="block text-xs font-semibold text-gray-700"
						>Add IP Address or CIDR Range</label
					>
					<div class="flex gap-2">
						<input
							id="new-ip"
							type="text"
							bind:value={newIPInput}
							placeholder="e.g. 192.168.1.1 or 10.0.0.0/24"
							onkeydown={(e) => e.key === 'Enter' && addIP()}
							class="flex-1 rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500/20 {addIPError
								? 'border-red-400 focus:border-red-400'
								: 'border-gray-300 focus:border-pink-500'}"
						/>
						<button
							onclick={addIP}
							class="inline-flex items-center gap-1.5 rounded-lg bg-pink-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-pink-700 focus:outline-none focus:ring-2 focus:ring-pink-500/40"
						>
							<Plus size={15} />
							Add
						</button>
					</div>
					{#if addIPError}
						<p class="flex items-center gap-1 text-xs text-red-600">
							<TriangleAlert size={12} />
							{addIPError}
						</p>
					{/if}
				</div>
			</div>
		</div>
	{/if}
</div>

{#if showAudit && auditReport}
	{@const risk = RISK_STYLE[auditReport.riskLevel]}
	<div class="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) showAudit = false; }}>
		<div class="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl" role="dialog" aria-modal="true" aria-labelledby="audit-title">
			<div class="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
				<div class="min-w-0">
					<h2 id="audit-title" class="text-lg font-bold text-gray-900">Security Audit</h2>
					<p class="mt-0.5 text-xs text-gray-500">
						{new Date(auditReport.ranAt).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}{auditReport.ranBy ? ` · by ${auditReport.ranBy}` : ''}
					</p>
				</div>
				<button type="button" onclick={() => (showAudit = false)} class="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600" aria-label="Close">
					<CircleX size={20} />
				</button>
			</div>

			<div class="overflow-y-auto px-5 py-4">
				<div class="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
					<div class="rounded-lg {risk.bg} px-3 py-2">
						<p class="text-[11px] font-medium text-gray-500">Risk level</p>
						<p class="text-lg font-bold {risk.text}">{risk.label}</p>
					</div>
					<div class="rounded-lg bg-red-50 px-3 py-2">
						<p class="text-[11px] font-medium text-gray-500">High</p>
						<p class="text-lg font-bold text-red-600">{auditReport.summary.high}</p>
					</div>
					<div class="rounded-lg bg-amber-50 px-3 py-2">
						<p class="text-[11px] font-medium text-gray-500">Medium / Low</p>
						<p class="text-lg font-bold text-amber-600">{auditReport.summary.medium} / {auditReport.summary.low}</p>
					</div>
					<div class="rounded-lg bg-emerald-50 px-3 py-2">
						<p class="text-[11px] font-medium text-gray-500">Checks passed</p>
						<p class="text-lg font-bold text-emerald-600">{auditReport.summary.passed} of {auditReport.checks.length}</p>
					</div>
				</div>

				{#if auditFindings.length === 0}
					<div class="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
						<CircleCheck size={18} />
						Every check passed.
					</div>
				{:else}
					<ul class="space-y-3">
						{#each auditFindings as check (check.id)}
							<li class="rounded-lg border border-gray-200 px-4 py-3">
								<div class="flex items-start justify-between gap-3">
									<p class="text-sm font-semibold text-gray-900">{check.title}</p>
									<span class="shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize {SEVERITY_BADGE[check.severity ?? 'low']}">{check.severity}</span>
								</div>
								<p class="mt-1 text-sm text-gray-600">{check.detail}</p>
								{#if check.items.length}
									<ul class="mt-2 space-y-0.5 rounded-md bg-gray-50 px-3 py-2 font-mono text-xs text-gray-700">
										{#each check.items as item}
											<li class="break-all">{item}</li>
										{/each}
										{#if check.more}
											<li class="text-gray-400">…and {check.more} more</li>
										{/if}
									</ul>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}

				{#if auditPassed.length}
					<button type="button" onclick={() => (showPassed = !showPassed)} class="mt-4 text-sm font-semibold text-pink-600 hover:text-pink-700">
						{showPassed ? 'Hide' : 'Show'} {auditPassed.length} passed check{auditPassed.length === 1 ? '' : 's'}
					</button>
					{#if showPassed}
						<ul class="mt-2 space-y-2">
							{#each auditPassed as check (check.id)}
								<li class="flex items-start gap-2 text-sm">
									<CircleCheck size={16} class="mt-0.5 shrink-0 text-emerald-600" />
									<span><span class="font-medium text-gray-800">{check.title}:</span> <span class="text-gray-600">{check.detail}</span></span>
								</li>
							{/each}
						</ul>
					{/if}
				{/if}
			</div>

			<div class="flex justify-end gap-2 border-t border-gray-100 px-5 py-3">
				<button type="button" onclick={() => (showAudit = false)} class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50">Close</button>
				<button type="button" onclick={runAudit} disabled={runningAudit} class="rounded-lg bg-pink-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-pink-700 disabled:opacity-60">{runningAudit ? 'Running...' : 'Run again'}</button>
			</div>
		</div>
	</div>
{/if}

