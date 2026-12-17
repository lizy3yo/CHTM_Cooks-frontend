<script lang="ts">
	/**
	 * Instructor dashboard (approved preview `in_dash`): the custodian
	 * dashboard's parts with numbers only from the instructor's own classes.
	 * Students and requests from other classes never appear; the server scopes
	 * every figure (`/api/dashboard/instructor`, same rule as the request list).
	 */
	import '$lib/styles/redesign.css';
	import { openEquipment, openRequest, openPerson } from '$lib/stores/details.svelte';
	import '$lib/components/dashboard/parts/dash.css';
	import { onMount } from 'svelte';
	import { user, authStore, justLoggedIn } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { borrowRequestsAPI } from '$lib/api/borrowRequests';
	import { subscribeToTopics } from '$lib/api/realtime';
	import { formatDate } from '$lib/utils/dates';
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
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
		type InstructorDashboard,
		type InTaskRow,
		type InWatchRow
	} from '$lib/components/dashboard/parts/roleDashboards';
	import { RefreshCw, ClipboardList, TriangleAlert, CircleCheck, List } from 'lucide-svelte';

	// ── State: from the cache or the server seed, so the first screen has data ──
	const initial = peekRoleDashboard('instructor');
	let data = $state<InstructorDashboard | null>(initial);
	let loading = $state(!initial);
	let refreshing = $state(false);
	let failed = $state(false);
	let now = $state(new Date());
	let taskFilter = $state<'all' | InTaskRow['kind']>('all');

	async function load(force = false) {
		try {
			data = await fetchRoleDashboard('instructor', { forceRefresh: force });
			failed = false;
		} catch (err) {
			console.error('[Instructor Dashboard] Failed to load:', err);
			if (!data) failed = true;
		} finally {
			loading = false;
		}
	}
	async function refresh() {
		if (refreshing) return;
		refreshing = true;
		await load(true);
		refreshing = false;
		if (failed) toastStore.error('Failed to load dashboard data.', 'Error');
	}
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
		// Cache-first: the state above already holds cached or seeded data.
		void load();
		// Live: new requests and status changes update the dashboard as they happen.
		const offRequests = borrowRequestsAPI.subscribeToChanges(scheduleRefresh);
		const offOther = subscribeToTopics(['class_code_change', 'replacement_obligation_change'], scheduleRefresh);
		const onVisible = () => {
			if (!document.hidden) void load();
		};
		document.addEventListener('visibilitychange', onVisible);
		const clock = setInterval(() => (now = new Date()), 60_000);
		return () => {
			offRequests();
			offOther();
			document.removeEventListener('visibilitychange', onVisible);
			clearInterval(clock);
			if (timer) clearTimeout(timer);
		};
	});

	const R = '/instructor/requests';
	const updated = $derived(data ? new Date(data.generatedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null);
	const p = $derived(data?.pipeline);
	const outCount = $derived((p?.borrowed ?? 0) + (p?.pendingReturn ?? 0));

	// ── Number strip ──
	const kpis = $derived.by<Kpi[]>(() => [
		{ key: 'waiting', label: 'Waiting for you', value: p?.waiting ?? 0, hint: p?.appeals ? `incl. ${plural(p.appeals, 'appeal')}` : 'requests to approve', tone: 'attention', spark: data?.kpiHistory?.waiting, color: '#d97706', href: `${R}?tab=review`, title: 'Requests from your students that you have not decided yet' },
		{ key: 'preparing', label: 'Being prepared', value: (p?.approved ?? 0) + (p?.ready ?? 0), hint: p?.ready ? `${p.ready} ready for pickup` : 'custodian is packing', spark: data?.kpiHistory?.preparing, href: `${R}?tab=todo`, title: 'Approved requests the custodian is getting ready' },
		{ key: 'out', label: 'Currently borrowed', value: outCount, hint: `${plural(p?.piecesOut ?? 0, 'piece')} out`, spark: data?.kpiHistory?.out, href: `${R}?tab=out`, title: 'Equipment your students have right now' },
		{ key: 'overdue', label: 'Overdue returns', value: p?.overdue ?? 0, hint: 'past the return date', tone: 'critical', spark: data?.kpiHistory?.overdue, color: '#dc2626', goodUp: false, href: `${R}?filter=overdue`, title: 'Your students still holding equipment after the due date' },
		{ key: 'students', label: 'Students in your classes', value: data?.students.total ?? 0, hint: `in ${plural(data?.students.classes ?? 0, 'class', 'classes')}`, spark: data?.kpiHistory?.students, href: '/instructor/reports', title: 'Students enrolled in the classes you teach' }
	]);

	// ── Chart ──
	const points = $derived((data?.trend?.current ?? []).map((d, i) => ({ tick: shortDay(d.date), label: shortDay(d.date, true), value: d.value, prev: data?.trend?.previous[i]?.value ?? 0 })));
	const total = $derived(points.reduce((a, d) => a + d.value, 0));
	const prevTotal = $derived(points.reduce((a, d) => a + (d.prev ?? 0), 0));
	const pct = $derived(pctChange(total, prevTotal));

	// ── Requests by stage ──
	const stages = $derived([
		{ label: 'Waiting for you', value: p?.waiting ?? 0, href: `${R}?tab=review` },
		{ label: 'Being prepared', value: p?.approved ?? 0, href: `${R}?tab=todo` },
		{ label: 'Ready for pickup', value: p?.ready ?? 0, href: `${R}?tab=ready` },
		{ label: 'Borrowed', value: p?.borrowed ?? 0, href: `${R}?tab=out` },
		{ label: 'Return being checked', value: p?.pendingReturn ?? 0, href: `${R}?tab=out` }
	]);

	// ── Waiting for you ──
	const counts = $derived(data?.tasks?.counts ?? { approve: 0, appeal: 0, overdue: 0 });
	const taskTotal = $derived(counts.approve + counts.appeal + counts.overdue);
	const tasks = $derived.by(() => {
		const rows = data?.tasks?.rows;
		if (!rows) return [];
		return (taskFilter === 'all' ? [...rows.approve, ...rows.appeal, ...rows.overdue] : rows[taskFilter]).slice(0, 6);
	});
	const taskOf = $derived(taskFilter === 'all' ? taskTotal : counts[taskFilter]);
	function taskView(t: InTaskRow) {
		const href = `${R}?requestId=${t.id}`;
		if (t.kind === 'appeal') return { what: 'Appeal after decline', whatSub: t.appealReason ? `“${t.appealReason}”` : 'Reason in the request', action: { label: 'Review appeal', href }, late: false };
		if (t.kind === 'overdue') return { what: `${plural(t.daysOverdue, 'day')} overdue`, whatSub: `${plural(t.pieces, 'piece')} not returned`, action: { label: 'Remind', href }, late: true };
		return { what: plural(t.pieces, 'piece'), whatSub: t.borrowDate ? `for ${formatDate(t.borrowDate)}` : '', action: { label: 'Approve', href, primary: true }, late: false };
	}

	// ── Students to watch ──
	function watchBadge(s: InWatchRow): { text: string; sub: string; tone: string } {
		if (s.overdueDays > 0) return { text: `${plural(s.overdueDays, 'day')} overdue`, sub: `${plural(s.overduePieces, 'piece')} out`, tone: 't-red' };
		if (s.owes > 0) return { text: `Must replace ${s.owes}`, sub: s.owesItem ?? 'Equipment', tone: 't-amber' };
		return { text: `Late ${s.lateTimes} times`, sub: 'This semester', tone: 't-gray' };
	}

	// ── Equipment cards ──
	const top = $derived(data?.mostBorrowed ?? []);
	const topMax = $derived(Math.max(1, ...top.map((r) => r.pieces)));
	const classes = $derived([...(data?.classes ?? [])].sort((a, b) => (b.out ?? 0) - (a.out ?? 0) || b.enrolled - a.enrolled).slice(0, 5));
	const itemHref = (id: string | null) => (id ? `/instructor/catalog?item=${id}` : '/instructor/catalog');
</script>

<svelte:head><title>Dashboard - Instructor</title></svelte:head>

{#snippet person(name: string | null | undefined, photo: string | null | undefined)}
	<PersonAvatar {name} photoUrl={photo ?? null} size={30} />
{/snippet}

<div class="rd dash w-full min-w-0">
	<div class="top" data-tour="instructor-dash-header">
		<div class="min-w-0">
			<h1>{greetingFor(now)}, {$user?.firstName ?? 'Instructor'}</h1>
			<p class="sub">
				Your classes only
				{#if updated}· <span class="live" aria-live="polite"><i aria-hidden="true"></i>Live, updated {updated}</span>{/if}
			</p>
		</div>
		<div class="acts">
			<button type="button" class="btn" onclick={refresh} disabled={refreshing}><RefreshCw size={16} class={refreshing ? 'animate-spin' : ''} />Refresh</button>
			<a class="btn primary" href="{R}?tab=review"><ClipboardList size={16} />Review requests</a>
		</div>
	</div>

	{#if failed}
		<div class="callout" role="alert">
			<TriangleAlert size={18} /><span>Your dashboard figures could not be loaded. They will appear as soon as the server responds.</span>
			<button type="button" class="btn sm" onclick={refresh}>Retry</button>
		</div>
	{/if}

	<KpiStrip items={kpis} {loading} data-tour="instructor-dash-kpis" />

	<div class="dgrid dg-a">
		<section class="card">
			<div class="ch">
				<div>
					<h3>Borrowing by your classes</h3>
					<p class="s" style="margin:2px 0 0">Pieces your students borrowed per school day</p>
				</div>
				<div class="legend"><span><i class="sw sw-this"></i>Last 30 school days</span><span><i class="sw sw-prev"></i>The 30 before</span></div>
			</div>
			<div class="headline">
				<b>{total}</b><span>pieces borrowed</span>
				{#if pct !== null}<span class="delta">{pct >= 0 ? '▲' : '▼'} {Math.abs(pct)}% vs the 30 school days before</span>{/if}
			</div>
			{#if points.length}
				<TrendChart {points} names={['Last 30 school days', 'The 30 before']} aria="Pieces borrowed per school day by your classes: {total} in the last 30 school days, {prevTotal} in the 30 before" />
			{:else}
				<p class="qempty">{loading ? 'Loading…' : 'No borrowing yet.'}</p>
			{/if}
		</section>

		<section class="card">
			<div class="ch"><h3>Your requests by stage</h3><a class="link" href={R}>Manage</a></div>
			<DonutChart segments={stages} center="open requests">
				{#snippet note()}
					{#if (p?.overdue ?? 0) > 0}
						<a class="dnote" href="{R}?filter=overdue"><TriangleAlert size={15} />{p?.overdue} of the {outCount} borrowed {outCount === 1 ? 'is' : 'are'} overdue</a>
					{:else}
						<p class="dnote ok"><CircleCheck size={15} />Nothing your students have is overdue</p>
					{/if}
				{/snippet}
			</DonutChart>
		</section>
	</div>

	<div class="dgrid dg-b">
		<DashCard
			title="Waiting for you"
			sub="Oldest first"
			link={{ text: 'Open requests', href: R }}
			foot={loading ? '' : `${tasks.length} of ${taskOf} shown`}
			footLink={{ text: 'See all in Requests', href: R }}
			data-tour="instructor-dash-actions"
		>
			{#snippet filters()}
				<FilterChips
					label="Show"
					current={taskFilter}
					onpick={(id) => (taskFilter = id as typeof taskFilter)}
					options={[
						{ id: 'all', label: 'All', count: taskTotal },
						{ id: 'approve', label: 'To approve', count: counts.approve },
						{ id: 'appeal', label: 'Appeals', count: counts.appeal },
						{ id: 'overdue', label: 'Overdue', count: counts.overdue }
					]}
				/>
			{/snippet}
			<div class="tasks">
				{#each tasks as t (t.kind + t.id)}
					{@const v = taskView(t)}
					<TaskRow href="{R}?requestId={t.id}" onopen={() => openRequest(t.id)} name={t.studentName ?? 'Student'} what={v.what} whatSub={v.whatSub} late={v.late} action={v.action} label="Open {reqCode(t.id)} for {t.studentName ?? 'the student'}">
						{#snippet lead()}{@render person(t.studentName, t.studentPhotoUrl)}{/snippet}
						{#snippet subline()}{t.classLabel ? `${t.classLabel} · ` : ''}<b class="mono" style="display:inline;font-size:12px">{reqCode(t.id)}</b>{/snippet}
					</TaskRow>
				{:else}
					<p class="qempty"><CircleCheck size={18} />{loading ? 'Loading…' : 'Nothing here. You are all caught up.'}</p>
				{/each}
			</div>
		</DashCard>

		<DashCard
			title="Students to watch"
			sub="From your classes"
			link={{ text: 'Full report', href: '/instructor/reports' }}
			foot="Click a student to see why"
			footRight={data?.watch ? `${data.watch.counts.all} of ${data.students.total} students` : ''}
		>
			<div class="erows">
				{#each (data?.watch?.rows ?? []).slice(0, 6) as s (s.studentId)}
					{@const b = watchBadge(s)}
					<EntityRow onclick={() => openPerson(s.studentId)} name={s.studentName} sub={s.classLabel ?? 'Student'} valueSub={b.sub} label="Open {s.studentName}">
						{#snippet lead()}{@render person(s.studentName, s.studentPhotoUrl)}{/snippet}
						{#snippet val()}<span class="badge {b.tone}">{b.text}</span>{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty"><CircleCheck size={18} />{loading ? 'Loading…' : 'No students to watch right now.'}</p>
				{/each}
			</div>
		</DashCard>
	</div>

	<div class="dgrid dg-c">
		<DashCard title="Most borrowed" sub="By your classes this semester" link={{ text: 'Catalog', href: '/instructor/catalog' }} foot={data?.semester.label ?? ''} footLink={{ text: 'Reports', href: '/instructor/reports' }}>
			<div class="erows">
				{#each top as r, i (r.id ?? r.name)}
					<EntityRow href={itemHref(r.id)} onclick={r.id ? () => openEquipment(r.id) : null} rank={i + 1} name={r.name} sub={r.category ?? 'Equipment'} bar={{ pct: (r.pieces / topMax) * 100 }} label="Open {r.name}">
						{#snippet lead()}<EquipmentPhoto name={r.name} picture={r.picture} size={40} />{/snippet}
						{#snippet val()}<b>{r.pieces} pcs</b>{/snippet}
						{#snippet valSub()}<span class={r.change > 0 ? 'up' : r.change < 0 ? 'down' : ''} title="This month compared with last month">{r.change > 0 ? `▲ ${r.change}` : r.change < 0 ? `▼ ${-r.change}` : 'no change'}</span>{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty">{loading ? 'Loading…' : 'Nothing borrowed this semester yet.'}</p>
				{/each}
			</div>
		</DashCard>

		<DashCard
			title="Your classes"
			sub="Students and equipment out"
			foot={data ? `${plural(data.students.total, 'student')}${(data.classes?.length ?? 0) > 5 ? ` · 5 of ${data.classes?.length} classes` : ''}` : ''}
			footRight={data?.semester.label.replace(/ \d{4}-\d{4}$/, '') ?? ''}
		>
			<div class="erows">
				{#each classes as c (c.id)}
					<EntityRow href="{R}?tab=out" name="{c.courseCode} · {c.section}" sub="{c.courseName} · {plural(c.enrolled, 'student')}" valueSub={c.out ? 'requests' : 'nothing out'} bar={{ pct: c.max ? (c.enrolled / c.max) * 100 : 0 }} label="Open {c.label}">
						{#snippet lead()}<span class="picon sm"><List size={15} /></span>{/snippet}
						{#snippet val()}<b>{c.out ?? 0} out</b>{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty">{loading ? 'Loading…' : 'You are not assigned to a class yet.'}</p>
				{/each}
			</div>
		</DashCard>

		<DashCard
			title="Equipment your students have"
			sub="Right now"
			link={{ text: 'View all', href: `${R}?tab=out` }}
			foot={data?.equipmentOut ? `${plural(data.equipmentOut.pieces, 'piece')} out with ${plural(data.equipmentOut.students, 'student')}` : ''}
			footLink={{ text: 'Catalog', href: '/instructor/catalog' }}
		>
			<div class="erows">
				{#each (data?.equipmentOut?.rows ?? []).slice(0, 5) as r (r.id ?? r.name)}
					{@const share = r.owned ? Math.round((r.out / r.owned) * 100) : 100}
					<EntityRow href={itemHref(r.id)} onclick={r.id ? () => openEquipment(r.id) : null} name={r.name} sub={r.category ?? 'Equipment'} bar={{ pct: share, tone: r.overdue ? 'red' : '' }} label="Open {r.name}">
						{#snippet lead()}<EquipmentPhoto name={r.name} picture={r.picture} size={40} />{/snippet}
						{#snippet val()}<b>{r.out} of {r.owned}</b>{/snippet}
						{#snippet valSub()}{#if r.overdue}<span class="down">{r.overdue} overdue</span>{:else}{share}% out{/if}{/snippet}
					</EntityRow>
				{:else}
					<p class="qempty"><CircleCheck size={18} />{loading ? 'Loading…' : 'Your students have no equipment out.'}</p>
				{/each}
			</div>
		</DashCard>
	</div>
</div>
