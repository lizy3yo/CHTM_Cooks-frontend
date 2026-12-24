<script lang="ts">
	/**
	 * Student dashboard (approved preview `st_dash`): the open request on top
	 * (one at a time), then the student's own numbers in the custodian
	 * dashboard's parts. Only the student's own requests and figures appear:
	 * never other students' names or lab-wide counts.
	 *
	 * Reads: the student's requests, statistics and notifications (as before),
	 * plus `/api/dashboard/student` (trust score history, replacements owed,
	 * booking window). All render on the server first (SSR seed).
	 */
	import '$lib/styles/redesign.css';
	import { openRequest } from '$lib/stores/details.svelte';
	import '$lib/components/dashboard/parts/dash.css';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { user, authStore, justLoggedIn } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { subscribeToTopics } from '$lib/api/realtime';
	import { statisticsAPI, type StudentStatisticsData } from '$lib/api/statistics';
	import { notificationsAPI, type NotificationRecord } from '$lib/api/notifications';
	import type { ReplacementObligation } from '$lib/api/replacementObligations';
	import { formatDate } from '$lib/utils/dates';
	import { shownStatus, statusTone, statusText } from '$lib/components/requests/requestModel';
	import {
		OPEN_STATUSES,
		buildOpenView,
		buildHoldView,
		isActionableDecline,
		statusTone as trackerTone,
		statusLabel as trackerLabel,
		type TrackerView
	} from '$lib/components/student/request/requestTracker';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import StudentCaseCard from '$lib/components/replacement/StudentCaseCard.svelte';
	import KpiStrip from '$lib/components/dashboard/parts/KpiStrip.svelte';
	import TrendChart from '$lib/components/dashboard/parts/TrendChart.svelte';
	import DonutChart from '$lib/components/dashboard/parts/DonutChart.svelte';
	import DashCard from '$lib/components/dashboard/parts/DashCard.svelte';
	import EntityRow from '$lib/components/dashboard/parts/EntityRow.svelte';
	import { fetchRoleDashboard, peekRoleDashboard, greetingFor, shortDay, reqCode, plural, type Kpi, type StudentDashboard } from '$lib/components/dashboard/parts/roleDashboards';
	import { Package, Plus, Clock, Check, X, TriangleAlert, CircleCheck, ChevronRight, RefreshCw, Bell, ClipboardList, CalendarDays, ShieldCheck } from 'lucide-svelte';

	// ── State: from the cache or the server seed (first paint has data) ──
	const LIST = { limit: 100 } as const;
	const seedRequests = borrowRequestsAPI.peekCachedList(LIST);
	const seedStats = statisticsAPI.peek('all');
	const seedNotes = notificationsAPI.peekCachedList(10, 0);
	const seedDash = peekRoleDashboard('student');

	let records = $state<BorrowRequestRecord[]>(seedRequests?.requests ?? []);
	let stats = $state<StudentStatisticsData | null>(seedStats);
	let dash = $state<StudentDashboard | null>(seedDash);
	let notes = $state<NotificationRecord[]>(seedNotes?.notifications ?? []);
	let unread = $state(seedNotes?.unreadCount ?? 0);
	let loading = $state(!seedRequests || !seedStats);
	let now = $state(new Date());
	/** A declined request the student chose to move past on the request page. */
	let dismissedId = $state<string | null>(null);

	/** Each read fills its own cards as soon as it arrives (the server can be slow). */
	async function load(force = false) {
		const s = statisticsAPI
			.get({ forceRefresh: force, period: 'all' })
			.then((v) => (stats = v))
			.catch((e) => console.error('[Dashboard] Failed to load statistics:', e));
		const r = borrowRequestsAPI
			.list(LIST, { forceRefresh: force })
			.then((v) => (records = v.requests))
			.catch((e) => console.error('[Dashboard] Failed to load requests:', e));
		const n = notificationsAPI
			.list(10, 0)
			.then((v) => {
				notes = v.notifications;
				unread = v.unreadCount;
			})
			.catch((e) => console.error('[Dashboard] Failed to load notifications:', e));
		const d = fetchRoleDashboard('student', { forceRefresh: force })
			.then((v) => (dash = v))
			.catch((e) => console.error('[Dashboard] Failed to load trust history:', e));
		await Promise.all([s, r]);
		if (loading && !stats && !records.length) toastStore.error('Failed to load dashboard data', 'Error');
		loading = false;
		await Promise.all([n, d]);
	}

	async function openNotification(n: NotificationRecord) {
		if (!n.isRead) await notificationsAPI.markAsRead(n.id);
		if (n.link) await goto(n.link);
	}

	onMount(() => {
		if ($justLoggedIn) {
			toastStore.success('Welcome back! You have successfully logged in.', 'Login Successful', 5000);
			authStore.clearJustLoggedIn();
		}
		try {
			dismissedId = localStorage.getItem('chtm.request.declinedSeen');
		} catch {
			/* private mode */
		}
		void load();
		const clock = setInterval(() => (now = new Date()), 60_000);
		// Live: the hub reports changes to this student's requests, replacement
		// cases and notifications; the timer is only a slow safety net.
		const unsubscribe = subscribeToTopics(['borrow_request_change', 'replacement_obligation_change', 'notification_change'], () => void load());
		const poll = setInterval(() => void load(), 120_000);
		return () => {
			unsubscribe();
			clearInterval(clock);
			clearInterval(poll);
		};
	});

	// ── The open request (same rules as the request page) ──
	const owed = $derived(
		(dash?.replacements.pending ?? []).map(
			(o) => ({ id: o.id, borrowRequestId: o.requestId, itemName: o.itemName, quantity: o.quantity, balance: o.quantity, amount: o.quantity, type: o.type, dueDate: o.dueDate ?? '' }) as unknown as ReplacementObligation
		)
	);
	/** Open replacement cases: their own card says borrowing is on hold. */
	let caseCount = $state(0);
	const view = $derived.by((): TrackerView | null => {
		void now;
		const open = records.find((r) => OPEN_STATUSES.includes(r.status));
		if (open) return buildOpenView(open);
		if (caseCount) return null;
		const missing = records.find((r) => r.status === 'missing') ?? null;
		if (owed.length || missing) return buildHoldView(missing ?? records.find((r) => r.id === owed[0]?.borrowRequestId) ?? null, owed);
		const latest = records[0];
		if (latest && latest.id !== dismissedId && isActionableDecline(latest)) return buildOpenView(latest);
		return null;
	});
	// Same rule and clock as the request page's day strip (the day after
	// tomorrow, on this device's calendar), so both pages name the same day.
	const earliest = $derived.by(() => {
		const d = new Date(now);
		d.setDate(d.getDate() + 2);
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	});

	// ── Numbers ──
	const semStart = $derived(dash?.semester.startDate ?? null);
	const inSemester = $derived(semStart ? records.filter((r) => r.createdAt.slice(0, 10) >= semStart) : records);
	const finished = (r: BorrowRequestRecord) => r.status === 'returned' || r.status === 'resolved';
	const holding = $derived(records.filter((r) => r.status === 'borrowed' || r.status === 'pending_return'));
	const piecesNow = $derived(holding.reduce((a, r) => a + r.items.reduce((b, i) => b + i.quantity, 0), 0));
	const dueBack = $derived(holding.map((r) => r.returnDate).filter(Boolean).sort()[0] ?? null);
	const late = $derived(!!dueBack && new Date(dueBack).getTime() < now.getTime());
	const trust = $derived(stats?.trustScore ?? null);
	const perf = $derived(stats?.returnPerformance ?? null);
	const health = $derived(stats?.itemHealth ?? null);
	const expired = $derived(records.filter((r) => r.status === 'expired').length);
	const pending = $derived(dash?.replacements.pending ?? []);
	const owedPieces = $derived(pending.reduce((a, o) => a + o.quantity, 0));
	const nextDue = $derived(pending.map((o) => o.dueDate).filter(Boolean).sort()[0] ?? null);
	const replHistory = $derived(dash?.replacements.history ?? null);

	/** A piece to replace, or equipment kept over 3 days past its return date, stops new requests. */
	const onHold = $derived(
		pending.length > 0 ||
			records.some((r) => r.status === 'missing') ||
			holding.some((r) => !!r.returnDate && Date.now() - new Date(r.returnDate).getTime() > 3 * 86_400_000)
	);

	const kpis = $derived.by<Kpi[]>(() => {
		const returnedSem = inSemester.filter(finished).length;
		const eligible = (perf?.onTime ?? 0) + (perf?.late ?? 0);
		return [
			{
				key: 'trust', label: 'Trust score', value: trust?.score ?? '—', hint: trust ? `${trust.tierLabel} · ${trust.score < 60 ? 'borrowing limited' : onHold ? 'borrowing on hold' : 'you can borrow'}` : 'not scored yet',
				tone: trust && trust.score < 60 ? 'critical' : 'good', spark: dash?.trust.daily, color: '#059669', goodUp: true, href: '/student/rules', title: 'Your borrowing record out of 100. Below 60 you cannot send new requests.'
			},
			{
				key: 'now', label: 'Pieces you have now', value: piecesNow, hint: !dueBack ? 'nothing to return' : late ? `was due ${shortDay(dueBack)}` : `due back ${shortDay(dueBack)}`,
				tone: late ? 'critical' : 'neutral', href: '/student/request', title: late ? 'Past the return date: return it as soon as you can' : 'Equipment you are holding right now'
			},
			{
				key: 'ontime', label: 'Returned on time', value: perf?.onTimeRate != null ? `${perf.onTimeRate}%` : '—', hint: eligible ? `${perf?.onTime} of ${plural(eligible, 'return')}` : 'no returns yet',
				tone: perf?.onTimeRate != null && perf.onTimeRate < 80 ? 'attention' : 'neutral', href: '/student/account/history', title: 'Returns handed in by the due date'
			},
			{ key: 'sem', label: 'Requests this semester', value: inSemester.length, hint: `${returnedSem} returned${expired ? `, ${expired} not picked up` : ''}`, href: '/student/account/history', title: dash?.semester.label ?? 'This semester' },
			{
				key: 'repl', label: 'Replacement due', value: owedPieces, hint: pending.length ? `${pending[0].itemName.toLowerCase()}${nextDue ? ` · by ${shortDay(nextDue)}` : ''}` : 'nothing owed',
				tone: owedPieces > 0 ? 'critical' : 'good', spark: replHistory, color: owedPieces > 0 ? '#dc2626' : '#059669', goodUp: false,
				delta: owedPieces === 0 && (replHistory ?? []).some((v) => v > 0) ? { text: 'settled', cls: 'bg-emerald-50 text-emerald-700', title: 'Everything you owed has been replaced' } : null,
				href: '/student/request', title: 'Missing or damaged equipment you still need to replace'
			}
		];
	});

	// ── Trust score card ──
	const trustPoints = $derived((dash?.trust.weekly ?? []).map((w) => ({ tick: shortDay(w.week), label: `Week of ${shortDay(w.week)}`, value: w.score })));
	const trustChange = $derived.by(() => {
		const w = dash?.trust.weekly ?? [];
		if (w.length < 2 || !trust) return null;
		const d = trust.score - w[0].score;
		const from = dash?.semester.startDate ?? w[0].week;
		const month = new Date(`${from.slice(0, 10)}T00:00:00`).toLocaleDateString('en-US', { month: 'long' });
		return { d, month };
	});
	const facts = $derived.by(() => {
		const b = trust?.breakdown;
		if (!b) return [];
		const list: [number, string][] = [
			[Math.abs(b.cleanReturnBonus), 'Clean returns'],
			[Math.abs(b.resolvedObligationBonus), 'Replacement settled'],
			[-Math.abs(b.missingItemPenalty), 'Missing equipment'],
			[-Math.abs(b.damagedItemPenalty), 'Damaged equipment'],
			[-Math.abs(b.lateReturnPenalty), 'Late return'],
			[-Math.abs(b.cancelledAfterApprovalPenalty), 'Cancelled after approval'],
			[-Math.abs(b.pendingObligationPenalty), 'Replacement still owed']
		];
		return list.filter(([v]) => v !== 0);
	});

	// ── Your requests ──
	const counts = $derived({
		open: records.filter((r) => OPEN_STATUSES.includes(r.status)).length,
		returned: records.filter(finished).length,
		declined: records.filter((r) => shownStatus(r) === 'rejected').length,
		cancelled: records.filter((r) => shownStatus(r) === 'cancelled').length,
		expired
	});
	const segments = $derived(
		[
			{ label: 'Open now', value: counts.open, href: '/student/request' },
			{ label: 'Returned', value: counts.returned, href: '/student/account/history' },
			{ label: 'Declined', value: counts.declined, href: '/student/account/history' },
			{ label: 'Cancelled', value: counts.cancelled, href: '/student/account/history' },
			{ label: 'Not picked up', value: counts.expired, href: '/student/account/history' }
		].filter((s) => s.label !== 'Open now' || s.value > 0)
	);
	const badReturns = $derived(records.filter((r) => r.items.some((i) => i.inspection?.status === 'missing' || i.inspection?.status === 'damaged')).length);

	// ── Lists ──
	const recent = $derived(records.filter((r) => !OPEN_STATUSES.includes(r.status) && r.status !== 'missing').slice(0, 4));
	function noteWhen(iso: string): string {
		const d = new Date(iso);
		const sameDay = d.toDateString() === now.toDateString();
		return sameDay ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	}
	function noteIcon(n: NotificationRecord): typeof Bell {
		const t = `${n.type}`;
		if (/declin|reject|cancel/.test(t)) return X;
		if (/overdue|missing|damage|warn/.test(t)) return TriangleAlert;
		if (/replace|obligation/.test(t)) return RefreshCw;
		if (/ready|pickup/.test(t)) return Package;
		if (/approv|return/.test(t)) return Check;
		return Bell;
	}

	const returnsTotal = $derived((perf?.onTime ?? 0) + (perf?.late ?? 0) + expired);
	const share = (v: number, of: number) => (of ? Math.round((v / of) * 100) : 0);
	const yearBlock = $derived([$user?.yearLevel, $user?.block ? `Block ${$user.block}` : '', $user?.program ?? ''].filter(Boolean).join(' · '));
</script>

<svelte:head><title>Dashboard - Student Portal</title></svelte:head>

{#snippet ic(Icon: typeof Bell)}
	<span class="picon sm"><Icon size={15} /></span>
{/snippet}

<div class="rd dash w-full min-w-0">
	<div class="top" data-tour="student-dash-header">
		<div class="min-w-0">
			<h1>{greetingFor(now)}, {$user?.firstName ?? 'there'}</h1>
			<p class="sub">
				{yearBlock || 'Student'} · <span class="live"><i aria-hidden="true"></i>Live</span>
			</p>
		</div>
		<div class="acts">
			<a class="btn" href="/student/catalog"><Package size={16} />Browse equipment</a>
		</div>
	</div>

	<StudentCaseCard bind:count={caseCount} />

	{#if view}
		<div class="rqhero t-{view.tone}">
			<span class="rqic">
				{#if view.icon === 'check'}<Check size={24} />{:else if view.icon === 'x'}<X size={24} />{:else if view.icon === 'alert'}<TriangleAlert size={24} />{:else if view.icon === 'refresh'}<RefreshCw size={24} />{:else if view.icon === 'clock'}<Clock size={24} />{:else}<Package size={24} />{/if}
			</span>
			<div class="rqh">
				<div class="rqk">
					<span class="mono">{view.code}</span>
					<span class="badge t-{trackerTone(view.status)}">{trackerLabel(view.status)}</span>
				</div>
				<h2>{view.head}</h2>
				<p class="rqeta"><Clock size={14} />{view.eta}</p>
			</div>
			<div class="rqacts">
				<a class="btn primary" href="/student/request">Open my request<ChevronRight size={16} /></a>
			</div>
		</div>
		{#if view.track.length}
			<div class="card rqtrackcard">
				<ol class="rqtrack" aria-label="Where your request is">
					{#each view.track as step, i (i)}
						<li class={step.state} aria-current={step.state === 'now' ? 'step' : undefined}>
							<span class="td">
								{#if step.state === 'done'}<Check size={14} strokeWidth={3} />{:else if step.state === 'bad'}<X size={14} strokeWidth={3} />{:else if step.state === 'now'}<i></i>{/if}
							</span>
							<b>{step.label}</b>
							<small>{step.when}</small>
						</li>
					{/each}
				</ol>
			</div>
		{/if}
	{:else if !loading && !caseCount}
		<div class="rqhero t-green">
			<span class="rqic"><Plus size={24} /></span>
			<div class="rqh">
				<div class="rqk">No open request</div>
				<h2>Need equipment for a lab?</h2>
				<p class="rqeta"><Clock size={14} />The earliest day you can book is {shortDay(earliest, true)}</p>
			</div>
			<div class="rqacts">
				<a class="btn primary" href="/student/request"><Plus size={16} />New request</a>
			</div>
		</div>
	{/if}

	<KpiStrip items={kpis} {loading} data-tour="student-dash-stats" />

	<div class="dgrid dg-a">
		<section class="card" data-tour="student-dash-trust">
			<div class="ch">
				<div>
					<h3>Your trust score</h3>
					<p class="s" style="margin:2px 0 0">Week by week this semester</p>
				</div>
				<a class="link" href="/student/rules">How it works</a>
			</div>
			<div class="headline">
				<b>{trust?.score ?? '—'}</b><span>of 100{trust ? ` · ${trust.tierLabel}` : ''}</span>
				{#if trustChange && trustChange.d !== 0}
					<span class="delta {trustChange.d > 0 ? 'good' : 'bad'}">{trustChange.d > 0 ? '▲' : '▼'} {Math.abs(trustChange.d)} since {trustChange.month}</span>
				{/if}
			</div>
			{#if trustPoints.length > 1}
				<TrendChart points={trustPoints} names={['Trust score']} max={100} firstColumn="Week" aria="Your trust score week by week this semester, now {trust?.score ?? 'not scored'} of 100" />
			{:else}
				<p class="qempty">{loading ? 'Loading…' : 'Your score history starts with your first request.'}</p>
			{/if}
			{#if facts.length}
				<div class="tsfacts">
					{#each facts as [v, label] (label)}
						<span><b class={v > 0 ? 'up' : 'down'}>{v > 0 ? `+${v}` : `−${Math.abs(v)}`}</b>{label}</span>
					{/each}
				</div>
			{/if}
		</section>

		<section class="card">
			<div class="ch"><h3>Your requests</h3><a class="link" href="/student/account/history">History</a></div>
			<DonutChart {segments} center="requests">
				{#snippet note()}
					{#if badReturns}
						<p class="dnote"><TriangleAlert size={15} />{plural(badReturns, 'return')} with missing or damaged equipment{owedPieces ? ', still to replace' : ', since replaced'}</p>
					{:else if counts.returned}
						<p class="dnote ok"><CircleCheck size={15} />Everything you returned was in good condition</p>
					{/if}
				{/snippet}
			</DonutChart>
		</section>
	</div>

	<div class="dgrid dg-b">
		<DashCard title="Recent requests" sub="Finished, newest first" link={{ text: 'History', href: '/student/account/history' }} foot={`${plural(inSemester.length, 'request')} this semester`} footLink={{ text: 'See all', href: '/student/account/history' }}>
			<div class="erows">
				{#each recent as r (r.id)}
					{@const st = shownStatus(r)}
					<EntityRow onclick={() => openRequest(r.id)} code name={reqCode(r.id)} sub="{plural(r.items.length, 'equipment', 'equipment')} · {formatDate(r.borrowDate || r.createdAt)}" label="Open {reqCode(r.id)}">
						{#snippet lead()}<EquipmentPhoto name={r.items[0]?.name ?? 'Equipment'} picture={r.items[0]?.picture ?? null} size={40} />{/snippet}
						{#snippet val()}<span class="badge {statusTone(st)}">{statusText(st)}</span>{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty">{loading ? 'Loading…' : 'No finished requests yet.'}</p>
				{/each}
			</div>
		</DashCard>

		<DashCard title="Notifications" sub="Latest first" link={{ text: 'See all', href: '/student/account/notifications' }} foot={`${unread} unread`}>
			<div class="erows">
				{#each notes.slice(0, 4) as n (n.id)}
					<EntityRow onclick={() => openNotification(n)} unread={!n.isRead} name={n.title} sub={n.message} label="Open notification: {n.title}">
						{#snippet lead()}{@render ic(noteIcon(n))}{/snippet}
						{#snippet val()}<span class="ntime">{noteWhen(n.createdAt)}</span>{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty"><Bell size={18} />{loading ? 'Loading…' : 'No notifications yet.'}</p>
				{/each}
			</div>
		</DashCard>
	</div>

	<div class="dgrid dg-c">
		<DashCard title="Returns" sub="On time or late" link={{ text: 'History', href: '/student/account/history' }} foot="All your returns" footRight={perf?.onTimeRate != null ? `${perf.onTimeRate}% on time` : ''}>
			<div class="erows">
				<EntityRow name="On time" sub="{share(perf?.onTime ?? 0, returnsTotal)}% of returns" bar={{ pct: share(perf?.onTime ?? 0, returnsTotal) }} valueSub="times">
					{#snippet lead()}{@render ic(Check)}{/snippet}
					{#snippet val()}<b>{perf?.onTime ?? 0}</b>{/snippet}
				</EntityRow>
				<EntityRow name="Late" sub="{share(perf?.late ?? 0, returnsTotal)}% of returns" bar={{ pct: share(perf?.late ?? 0, returnsTotal), tone: 'amber' }} valueSub="times">
					{#snippet lead()}{@render ic(TriangleAlert)}{/snippet}
					{#snippet val()}<b>{perf?.late ?? 0}</b>{/snippet}
				</EntityRow>
				<EntityRow name="Not picked up" sub="{share(expired, returnsTotal)}% of returns" bar={{ pct: share(expired, returnsTotal), tone: 'red' }} valueSub="times">
					{#snippet lead()}{@render ic(TriangleAlert)}{/snippet}
					{#snippet val()}<b>{expired}</b>{/snippet}
				</EntityRow>
			</div>
		</DashCard>

		<DashCard title="Equipment you returned" sub="As checked by the custodian" foot={health ? `${plural(health.totalInspected, 'equipment', 'equipment')} checked` : ''}>
			<div class="erows">
				<EntityRow name="Good" sub="{share(health?.goodCondition ?? 0, health?.totalInspected ?? 0)}% of equipment" bar={{ pct: share(health?.goodCondition ?? 0, health?.totalInspected ?? 0) }} valueSub="equipment">
					{#snippet lead()}{@render ic(Check)}{/snippet}
					{#snippet val()}<b>{health?.goodCondition ?? 0}</b>{/snippet}
				</EntityRow>
				<EntityRow name="Damaged" sub="{share(health?.damaged ?? 0, health?.totalInspected ?? 0)}% of equipment" bar={{ pct: share(health?.damaged ?? 0, health?.totalInspected ?? 0), tone: 'amber' }} valueSub="equipment">
					{#snippet lead()}{@render ic(TriangleAlert)}{/snippet}
					{#snippet val()}<b>{health?.damaged ?? 0}</b>{/snippet}
				</EntityRow>
				<EntityRow name="Missing" sub="{share(health?.missing ?? 0, health?.totalInspected ?? 0)}% of equipment" bar={{ pct: share(health?.missing ?? 0, health?.totalInspected ?? 0), tone: 'red' }} valueSub="equipment">
					{#snippet lead()}{@render ic(TriangleAlert)}{/snippet}
					{#snippet val()}<b>{health?.missing ?? 0}</b>{/snippet}
				</EntityRow>
			</div>
		</DashCard>

		<DashCard title="Good to know" sub="From the rules" link={{ text: 'Rules', href: '/student/rules' }}>
			<div class="erows">
				<EntityRow href="/student/rules" name="One request at a time" sub="the next one after this is returned">
					{#snippet lead()}{@render ic(ClipboardList)}{/snippet}
				</EntityRow>
				<EntityRow href="/student/rules" name="Book two days ahead" sub="earliest day: {shortDay(earliest, true)}">
					{#snippet lead()}{@render ic(CalendarDays)}{/snippet}
				</EntityRow>
				<EntityRow href="/student/rules" name="Check at pickup" sub="report damage before you leave the desk">
					{#snippet lead()}{@render ic(ShieldCheck)}{/snippet}
				</EntityRow>
			</div>
		</DashCard>
	</div>
</div>
