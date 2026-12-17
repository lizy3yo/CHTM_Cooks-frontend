<script lang="ts">
	/**
	 * Superadmin dashboard (approved preview `sa_dash`): the custodian
	 * dashboard's parts with numbers about the whole system, then the live lab
	 * cards shared with the admin and custodian dashboards.
	 *
	 * Reads: `/api/dashboard/superadmin` (users, sessions, classes, sign-ins,
	 * the superadmin's to-do list, security), the live operations snapshot
	 * (overdue returns; also feeds the embedded lab cards) and the newest
	 * requests. All three render on the server first (SSR seed).
	 */
	import '$lib/styles/redesign.css';
	import { openRequest } from '$lib/stores/details.svelte';
	import '$lib/components/dashboard/parts/dash.css';
	import { onMount } from 'svelte';
	import { user, authStore, justLoggedIn } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { subscribeToTopics } from '$lib/api/realtime';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { fetchOperationsOverview, peekCachedOperationsOverview, type OperationsOverview } from '$lib/api/operationsDashboard';
	import { shownStatus, statusTone, statusText } from '$lib/components/requests/requestModel';
	import { formatDate } from '$lib/utils/dates';
	import OperationsDashboard from '$lib/components/dashboard/OperationsDashboard.svelte';
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import KpiStrip from '$lib/components/dashboard/parts/KpiStrip.svelte';
	import TrendChart from '$lib/components/dashboard/parts/TrendChart.svelte';
	import DonutChart from '$lib/components/dashboard/parts/DonutChart.svelte';
	import DashCard from '$lib/components/dashboard/parts/DashCard.svelte';
	import FilterChips from '$lib/components/dashboard/parts/FilterChips.svelte';
	import TaskRow from '$lib/components/dashboard/parts/TaskRow.svelte';
	import EntityRow from '$lib/components/dashboard/parts/EntityRow.svelte';
	import {
		fetchRoleDashboard,
		peekRoleDashboard,
		greetingFor,
		shortDay,
		pctChange,
		reqCode,
		plural,
		type Kpi,
		type SuperadminDashboard,
		type SaTaskRow
	} from '$lib/components/dashboard/parts/roleDashboards';
	import { RefreshCw, Plus, TriangleAlert, Shield, ShieldCheck, User as UserIcon, List, CircleCheck, CircleAlert } from 'lucide-svelte';

	// ── State: start from the cache or the server seed (no skeleton flash) ──
	const NEWEST = { limit: 10, sortBy: 'createdAt' } as const;
	const initial = peekRoleDashboard('superadmin');
	let data = $state<SuperadminDashboard | null>(initial);
	let overview = $state<OperationsOverview | null>(peekCachedOperationsOverview());
	let newest = $state<BorrowRequestRecord[]>(borrowRequestsAPI.peekCachedList(NEWEST)?.requests ?? []);
	let loading = $state(!initial);
	let refreshing = $state(false);
	let failed = $state(false);
	let now = $state(new Date());

	type TaskKind = 'all' | SaTaskRow['kind'];
	let taskFilter = $state<TaskKind>('all');
	let userFilter = $state<'all' | 'student' | 'instructor' | 'custodian'>('all');

	/** Each read fills its own cards as soon as it arrives. */
	async function load(force = false) {
		const o = fetchOperationsOverview({ forceRefresh: force })
			.then((v) => (overview = v))
			.catch((e) => console.error('[Superadmin Dashboard] Failed to load overview:', e));
		const r = borrowRequestsAPI
			.list(NEWEST, { forceRefresh: force })
			.then((v) => (newest = v.requests))
			.catch((e) => console.error('[Superadmin Dashboard] Failed to load requests:', e));
		try {
			data = await fetchRoleDashboard('superadmin', { forceRefresh: force });
			failed = false;
		} catch (err) {
			console.error('[Superadmin Dashboard] Failed to load:', err);
			if (!data) failed = true;
		}
		loading = false;
		await Promise.all([o, r]);
	}
	async function refresh() {
		if (refreshing) return;
		refreshing = true;
		await load(true);
		refreshing = false;
		if (failed) toastStore.error('Failed to refresh dashboard data.', 'Error');
	}
	// A burst of changes (a bulk import) costs one refetch.
	let timer: ReturnType<typeof setTimeout> | null = null;
	function scheduleRefresh() {
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			void load();
		}, 400);
	}

	onMount(() => {
		if ($justLoggedIn) {
			toastStore.success('Welcome back! You have successfully logged in.', 'Login Successful', 5000);
			authStore.clearJustLoggedIn();
		}
		void load();
		// Users, classes, requests and support tickets change these numbers.
		const unsubscribe = subscribeToTopics(['user_change', 'class_code_change', 'borrow_request_change', 'support_change'], scheduleRefresh);
		const onVisible = () => {
			if (!document.hidden) void load();
		};
		document.addEventListener('visibilitychange', onVisible);
		const clock = setInterval(() => (now = new Date()), 60_000);
		return () => {
			unsubscribe();
			document.removeEventListener('visibilitychange', onVisible);
			clearInterval(clock);
			if (timer) clearTimeout(timer);
		};
	});

	// ── Header ──
	const updated = $derived(data ? new Date(data.generatedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null);

	// ── Number strip ──
	const kpis = $derived.by<Kpi[]>(() => {
		const u = data?.users, s = data?.sessions, c = data?.classes, r = data?.requests;
		return [
			{ key: 'users', label: 'Total users', value: (u?.total ?? 0).toLocaleString(), hint: 'all roles together', spark: u?.history, goodUp: true, href: '/superadmin/users', title: 'Everyone who can sign in' },
			{ key: 'sessions', label: 'Signed in now', value: s?.active ?? 0, hint: 'active sessions', tone: 'good', spark: s?.history, color: '#059669', href: '/superadmin/security', title: 'People using the system right now. The line shows how many signed in each day.' },
			{ key: 'classes', label: 'Active classes', value: c?.active ?? 0, hint: `${(c?.studentsEnrolled ?? 0).toLocaleString()} students enrolled`, spark: c?.history, href: '/superadmin/class-codes', title: 'Classes open this semester' },
			{
				key: 'requests', label: 'Requests this month', value: r?.thisMonth ?? 0, hint: 'across every class', spark: r?.history, href: '/superadmin/requests?tab=all',
				delta: r ? { text: r.today ? `▲ ${r.today}` : 'none today', title: `${plural(r.today, 'request')} sent today` } : null,
				title: 'Borrow requests sent this month. The line shows requests sent each day.'
			},
			{ key: 'overdue', label: 'Overdue returns', value: overview?.pipeline.overdue ?? 0, hint: 'past the return date', tone: 'critical', spark: overview?.kpiHistory?.overdue, color: '#dc2626', goodUp: false, href: '/superadmin/requests?tab=active&filter=overdue', title: 'Borrowings still out after their due date' }
		];
	});

	// ── Sign-in activity ──
	const signPoints = $derived(
		(data?.signIns?.current ?? []).map((p, i) => ({ tick: shortDay(p.date), label: shortDay(p.date, true), value: p.value, prev: data?.signIns?.previous[i]?.value ?? 0 }))
	);
	const signTotal = $derived(signPoints.reduce((a, p) => a + p.value, 0));
	const signPrev = $derived(signPoints.reduce((a, p) => a + (p.prev ?? 0), 0));
	const signPct = $derived(pctChange(signTotal, signPrev));

	// ── Accounts by role ──
	const ROLES = [['student', 'Students'], ['instructor', 'Instructors'], ['custodian', 'Custodians'], ['admin', 'Admins'], ['superadmin', 'Superadmins']] as const;
	const roleSegments = $derived(ROLES.map(([k, label]) => ({ label, value: data?.users?.byRole[k] ?? 0, href: `/superadmin/users?role=${k}` })));

	// ── Needs you now ──
	const taskCounts = $derived(data?.tasks?.counts ?? { sec: 0, help: 0, ppl: 0 });
	const taskTotal = $derived(taskCounts.sec + taskCounts.help + taskCounts.ppl);
	const taskRows = $derived.by(() => {
		const rows = data?.tasks?.rows;
		if (!rows) return [];
		const all = taskFilter === 'all' ? [...rows.sec, ...rows.help, ...rows.ppl] : rows[taskFilter];
		return all.slice(0, 6);
	});
	const taskOf = $derived(taskFilter === 'all' ? taskTotal : taskCounts[taskFilter]);
	function taskView(t: SaTaskRow): { what: string; whatSub: string; href: string; action: { label: string; href: string; primary?: boolean }; late: boolean } {
		switch (t.type) {
			case 'address':
				return { what: 'Too many tries', whatSub: 'from one address', href: '/superadmin/security', action: { label: 'Block IP', href: '/superadmin/security', primary: true }, late: true };
			case 'locked':
				return { what: 'Account locked', whatSub: t.detail, href: '/superadmin/security', action: { label: 'Review', href: '/superadmin/security' }, late: true };
			case 'ticket':
				return { what: t.detail, whatSub: t.at ? ago(t.at) : '', href: '/superadmin/support', action: { label: 'Reply', href: '/superadmin/support' }, late: false };
			case 'no_class':
				return { what: 'Not in a class', whatSub: t.detail, href: '/superadmin/class-codes', action: { label: 'Add to class', href: '/superadmin/class-codes' }, late: false };
			case 'full_class':
				return { what: 'Class is full', whatSub: t.detail, href: '/superadmin/class-codes', action: { label: 'Edit class', href: '/superadmin/class-codes' }, late: false };
			default:
				return { what: 'No sign-in for 90 days', whatSub: t.detail, href: '/superadmin/users?status=active', action: { label: 'Deactivate', href: '/superadmin/users?status=active' }, late: false };
		}
	}
	function ago(iso: string): string {
		const m = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
		if (m < 1) return 'just now';
		if (m < 60) return `${plural(m, 'minute')} ago`;
		const h = Math.round(m / 60);
		if (h < 24) return `${plural(h, 'hour')} ago`;
		const d = Math.round(h / 24);
		return d < 7 ? `${plural(d, 'day')} ago` : formatDate(iso);
	}

	// ── Newest users, classes, security ──
	const newestUsers = $derived(data?.users?.newest[userFilter] ?? []);
	const ROLE_TONE: Record<string, string> = { student: 't-gray', instructor: 't-pink', custodian: 't-blue', admin: 't-amber', superadmin: 't-violet' };
	const roleName = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);
	const capTone = (p: number): '' | 'red' | 'amber' => (p >= 100 ? 'red' : p >= 80 ? 'amber' : '');
	const sec = $derived(data?.security ?? null);
	const secTone = $derived(!sec?.riskLevel ? 'gray' : sec.riskLevel === 'low' ? '' : sec.riskLevel === 'medium' ? 'amber' : 'red');
	const secPct = $derived(sec?.passed != null && sec.total ? Math.round((sec.passed / sec.total) * 100) : 0);
	const GC = 2 * Math.PI * 34;
	const studentName = (r: BorrowRequestRecord) => r.student?.fullName ?? 'Student';
</script>

<svelte:head><title>Dashboard - Superadmin</title></svelte:head>

{#snippet person(name: string | null | undefined, photo: string | null | undefined)}
	<PersonAvatar {name} photoUrl={photo ?? null} size={30} />
{/snippet}
{#snippet icon(kind: 'shield' | 'list' | 'user')}
	<span class="picon sm">
		{#if kind === 'shield'}<Shield size={15} />{:else if kind === 'list'}<List size={15} />{:else}<UserIcon size={15} />{/if}
	</span>
{/snippet}

<div class="rd dash w-full min-w-0">
	<div class="top" data-tour="superadmin-dash-header">
		<div class="min-w-0">
			<h1>{greetingFor(now)}, {$user?.firstName ?? 'Superadmin'}</h1>
			<p class="sub">
				The whole system
				{#if updated}· <span class="live" aria-live="polite"><i aria-hidden="true"></i>Live, updated {updated}</span>{/if}
			</p>
		</div>
		<div class="acts">
			<button type="button" class="btn" onclick={refresh} disabled={refreshing}><RefreshCw size={16} class={refreshing ? 'animate-spin' : ''} />Refresh</button>
			<a class="btn primary" href="/superadmin/users"><Plus size={16} />Add user</a>
		</div>
	</div>

	{#if failed}
		<div class="callout" role="alert">
			<TriangleAlert size={18} /><span>The dashboard figures could not be loaded. They will appear as soon as the server responds.</span>
			<button type="button" class="btn sm" onclick={refresh}>Retry</button>
		</div>
	{/if}

	<KpiStrip items={kpis} {loading} data-tour="superadmin-dash-kpis" />

	<div class="dgrid dg-a">
		<section class="card">
			<div class="ch">
				<div>
					<h3>Sign-in activity</h3>
					<p class="s" style="margin:2px 0 0">Sign-ins per school day</p>
				</div>
				<div class="legend"><span><i class="sw sw-this"></i>Last 30 school days</span><span><i class="sw sw-prev"></i>The 30 before</span></div>
			</div>
			<div class="headline">
				<b>{signTotal.toLocaleString()}</b><span>sign-ins</span>
				{#if signPct !== null}<span class="delta {signPct >= 0 ? 'good' : 'bad'}">{signPct >= 0 ? '▲' : '▼'} {Math.abs(signPct)}% vs the 30 school days before</span>{/if}
			</div>
			{#if signPoints.length}
				<TrendChart points={signPoints} names={['Last 30 school days', 'The 30 before']} aria="Sign-ins per school day: {signTotal} in the last 30 school days, {signPrev} in the 30 before" />
			{:else}
				<p class="qempty">{loading ? 'Loading…' : 'No sign-ins recorded yet.'}</p>
			{/if}
		</section>

		<section class="card">
			<div class="ch"><h3>Accounts by role</h3><a class="link" href="/superadmin/users">Manage</a></div>
			<DonutChart segments={roleSegments} center="accounts">
				{#snippet note()}
					{#if data?.users?.inactive}
						<a class="dnote" href="/superadmin/users?status=inactive"><TriangleAlert size={15} />{plural(data.users.inactive, 'account is', 'accounts are')} inactive</a>
					{:else}
						<p class="dnote ok"><CircleCheck size={15} />Every account is active</p>
					{/if}
				{/snippet}
			</DonutChart>
		</section>
	</div>

	<div class="dgrid dg-b">
		<DashCard
			title="Needs you now"
			sub="Only a superadmin can settle these"
			link={{ text: 'Security', href: '/superadmin/security' }}
			foot={loading ? '' : `${taskRows.length} of ${taskOf} shown`}
			footLink={{ text: 'Audit log', href: '/superadmin/audit' }}
		>
			{#snippet filters()}
				<FilterChips
					label="Show"
					current={taskFilter}
					onpick={(id) => (taskFilter = id as TaskKind)}
					options={[
						{ id: 'all', label: 'All', count: taskTotal },
						{ id: 'sec', label: 'Security', count: taskCounts.sec },
						{ id: 'help', label: 'Support', count: taskCounts.help },
						{ id: 'ppl', label: 'People and classes', count: taskCounts.ppl }
					]}
				/>
			{/snippet}
			<div class="tasks">
				{#each taskRows as t (t.type + t.id)}
					{@const v = taskView(t)}
					<TaskRow href={v.href} name={t.name} sub={t.type === 'ticket' ? `Support · ${t.sub}` : t.sub} what={v.what} whatSub={v.whatSub} late={v.late} action={v.action} label="Open {t.name}">
						{#snippet lead()}
							{#if t.type === 'address' || t.type === 'locked'}{@render icon('shield')}{:else if t.type === 'full_class'}{@render icon('list')}{:else}{@render person(t.name, t.photoUrl)}{/if}
						{/snippet}
					</TaskRow>
				{:else}
					<p class="qempty"><CircleCheck size={18} />{loading ? 'Loading…' : 'Nothing here. You are all caught up.'}</p>
				{/each}
			</div>
		</DashCard>

		<DashCard
			title="Newest users"
			sub="Who joined most recently"
			link={{ text: 'All users', href: '/superadmin/users' }}
			foot={data?.users ? `${plural(data.users.joinedThisMonth, 'person', 'people')} joined this month` : ''}
			footLink={{ text: 'Inactive accounts', href: '/superadmin/users?status=inactive' }}
		>
			{#snippet filters()}
				<FilterChips
					label="Show"
					current={userFilter}
					onpick={(id) => (userFilter = id as typeof userFilter)}
					options={[{ id: 'all', label: 'All' }, { id: 'student', label: 'Students' }, { id: 'instructor', label: 'Instructors' }, { id: 'custodian', label: 'Custodians' }]}
				/>
			{/snippet}
			<div class="erows">
				{#each newestUsers as u (u.id)}
					<EntityRow href="/superadmin/users?role={u.role}" name={u.name} sub={u.email} valueSub={u.createdAt ? formatDate(u.createdAt) : ''} label="Open {u.name}">
						{#snippet lead()}{@render person(u.name, u.photoUrl)}{/snippet}
						{#snippet val()}<span class="badge {ROLE_TONE[u.role] ?? 't-gray'}">{roleName(u.role)}</span>{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty">{loading ? 'Loading…' : 'No one yet.'}</p>
				{/each}
			</div>
		</DashCard>
	</div>

	<div class="dgrid dg-c">
		<DashCard
			title="Classes filling up"
			sub="Students against seats"
			link={{ text: 'Classes', href: '/superadmin/class-codes' }}
			foot={data?.classes?.avgPerClass != null ? `Average ${data.classes.avgPerClass} students per class` : ''}
			footLink={{ text: 'All classes', href: '/superadmin/class-codes' }}
		>
			<div class="erows">
				{#each data?.classes?.filling ?? [] as c (c.id)}
					{@const p = c.max ? Math.round((c.enrolled / c.max) * 100) : 0}
					<EntityRow href="/superadmin/class-codes" name="{c.courseCode} · {c.section}" sub={c.courseName} valueSub="{p}% full" bar={{ pct: p, tone: capTone(p) }} label="Open {c.label}">
						{#snippet lead()}{@render icon('list')}{/snippet}
						{#snippet val()}<b>{c.enrolled} of {c.max}</b>{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty">{loading ? 'Loading…' : 'No open classes.'}</p>
				{/each}
			</div>
		</DashCard>

		<DashCard
			title="Security at a glance"
			sub={sec?.ranAt ? `From the last check, ${ago(sec.ranAt)}` : loading ? 'Loading…' : 'No security check has run yet'}
			link={{ text: 'Security', href: '/superadmin/security' }}
			foot={sec?.ranAt ? `Last check ${formatDate(sec.ranAt)}` : loading ? '' : 'Run one on the Security page'}
			footLink={{ text: 'See the report', href: '/superadmin/security' }}
		>
			<div class="hero {secTone}">
				<div class="gauge">
					<svg viewBox="0 0 82 82" aria-hidden="true"><circle class="gt" r="34" cx="41" cy="41" /><circle class="gv" r="34" cx="41" cy="41" stroke-dasharray="{((secPct / 100) * GC).toFixed(1)} {GC.toFixed(1)}" /></svg>
					<div><b class:long={(sec?.riskLevel ?? '').length > 4}>{sec?.riskLevel ? roleName(sec.riskLevel) : '—'}</b><small>risk</small></div>
				</div>
				<div class="htext">
					<b>{sec?.total ? `${sec.passed} of ${sec.total} checks passed` : 'Not checked yet'}</b>
					{#each sec?.findings ?? [] as f (f.title)}
						<span class={f.severity === 'high' ? 'c-red' : 'c-amber'}><CircleAlert size={15} />{f.title}</span>
					{/each}
					<span><ShieldCheck size={15} />{plural(sec?.blockedIps ?? 0, 'IP address', 'IP addresses')} blocked</span>
					<span><UserIcon size={15} />{plural(sec?.failedSignIns24h ?? 0, 'failed sign-in')} in the last day</span>
				</div>
			</div>
		</DashCard>

		<DashCard
			title="Newest requests"
			sub="Across every class"
			link={{ text: 'All requests', href: '/superadmin/requests?tab=all' }}
			foot={data?.requests ? `${data.requests.thisMonth} this month` : ''}
			footLink={{ text: 'Request trail', href: '/superadmin/audit' }}
		>
			<div class="erows">
				{#each newest.slice(0, 5) as r (r.id)}
					{@const st = shownStatus(r)}
					<EntityRow onclick={() => openRequest(r.id)} name={studentName(r)} sub="{plural(r.items.length, 'equipment', 'equipment')} · {formatDate(r.createdAt)}" label="Open {reqCode(r.id)}">
						{#snippet lead()}{@render person(studentName(r), r.student?.profilePhotoUrl)}{/snippet}
						{#snippet val()}<span class="badge {statusTone(st)}">{statusText(st)}</span>{/snippet}
						{#snippet valSub()}<span class="mono">{reqCode(r.id)}</span>{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty">{loading ? 'Loading…' : 'No requests yet.'}</p>
				{/each}
			</div>
		</DashCard>
	</div>

	<!-- The lab right now: the same live cards as the admin and custodian dashboards. -->
	<h2 class="labhead">The lab right now</h2>
	<OperationsDashboard
		embedded
		basePath="/superadmin"
		tourPrefix="superadmin"
		analyticsHref="/superadmin/analytics"
		reviewHref="/superadmin/requests?tab=pending"
		replacementHref="/superadmin/requests?tab=obligations"
	/>
</div>

<style>
	.long {
		font-size: 15px !important;
	}
	.labhead {
		margin: 28px 0 14px;
		font-size: 17px;
		font-weight: 700;
		color: var(--text);
	}
</style>
