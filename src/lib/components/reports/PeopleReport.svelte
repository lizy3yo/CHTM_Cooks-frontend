<script lang="ts">
	/**
	 * People: students, classes, instructors and custodians in the period.
	 * Students: how often they borrowed, late returns, what they never returned,
	 * damage, trust score. Instructors: what they approved and how fast.
	 * Custodians: who prepared, handed over and checked equipment back in.
	 */
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import ReportWho from './ReportWho.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import Pagination from '$lib/components/ui/Pagination.svelte';
	import ReportSwitch from './ReportSwitch.svelte';
	import ReportSearch from './ReportSearch.svelte';
	import ReportPanel, { type PanelDetail } from './ReportPanel.svelte';
	import { formatDate } from '$lib/utils/dates';
	import { downloadCsv } from '$lib/utils/csv';
	import {
		reportTableUrl,
		type ClassRow,
		type InstructorRow,
		type PeopleReport,
		type PeopleView,
		type ReportScope,
		type StaffRow,
		type StudentRow
	} from '$lib/api/reportTables';
	import { reportTable } from './reportTable.svelte';
	import { Download, ChevronRight } from 'lucide-svelte';

	interface Props {
		scope: ReportScope;
		refreshKey?: unknown;
		rangeSlug: string;
		isInstructor?: boolean;
		view: PeopleView;
		onViewChange: (v: PeopleView) => void;
		/** Show one student's borrowing history (filters the page to them). */
		onStudent?: (id: string) => void;
	}
	let { scope, refreshKey = null, rangeSlug, isInstructor = false, view, onViewChange, onStudent }: Props = $props();

	const VIEWS = $derived(
		[
			{ id: 'students', label: 'Students' },
			{ id: 'classes', label: 'Classes' },
			...(isInstructor ? [] : [{ id: 'instructors', label: 'Instructors' }, { id: 'staff', label: 'Custodians' }])
		] as { id: PeopleView; label: string }[]
	);

	/** The switch and the summary cards open the same lists. */
	function go(v: PeopleView) {
		page = 1;
		search = '';
		onViewChange(v);
	}

	/** Students search on the server; the shorter lists search here. */
	let search = $state('');
	let page = $state(1);
	const PER = 10;
	const PLACEHOLDER: Record<PeopleView, string> = {
		students: 'Search by student name, student number or class',
		classes: 'Search by class or instructor',
		instructors: 'Search by instructor name',
		staff: 'Search by custodian name'
	};
	let openId = $state<string | null>(null);
	let detail = $state.raw<PanelDetail | null>(null);

	const report = reportTable<PeopleReport>(
		() => reportTableUrl('people', scope, view === 'students' ? { view, search, page, per_page: PER } : { view }),
		() => refreshKey
	);
	const data = $derived(report.data && report.data.view === view ? report.data : null);
	/** Same four numbers above every view. */
	let ov = $state.raw<PeopleReport['overview'] | null>(null);
	$effect(() => {
		if (report.data?.overview) ov = report.data.overview;
	});
	const NOTE: Record<PeopleView, string> = {
		students: 'click a student for their full record',
		classes: 'click a class for its late returns and damage',
		instructors: 'click an instructor for what they approved and declined',
		staff: 'click a name for everything they handled'
	};

	const students = $derived((data?.rows ?? []) as StudentRow[]);
	const has = (...parts: (string | null | undefined)[]) => !search || parts.join(' ').toLowerCase().includes(search.toLowerCase());
	const classesAll = $derived(((data?.rows ?? []) as ClassRow[]).filter((r) => has(r.label, r.instructors)));
	const instructorsAll = $derived(((data?.rows ?? []) as InstructorRow[]).filter((r) => has(r.name)));
	const staffAll = $derived(((data?.rows ?? []) as StaffRow[]).filter((r) => has(r.name, r.role)));
	/** Rows and pages for the list on screen (students come paged from the server). */
	const localTotal = $derived(view === 'classes' ? classesAll.length : view === 'instructors' ? instructorsAll.length : staffAll.length);
	const total = $derived(view === 'students' ? (data?.total ?? 0) : localTotal);
	const pages = $derived(view === 'students' ? (data?.pages ?? 1) : Math.max(1, Math.ceil(localTotal / PER)));
	const cur = $derived(view === 'students' ? (data?.page ?? 1) : Math.min(page, pages));
	const slice = <T,>(rows: T[]) => rows.slice((cur - 1) * PER, cur * PER);
	const classes = $derived(slice(classesAll));
	const instructors = $derived(slice(instructorsAll));
	const staff = $derived(slice(staffAll));
	const shownCount = $derived(view === 'students' ? students.length : view === 'classes' ? classes.length : view === 'instructors' ? instructors.length : staff.length);

	const ROLE: Record<string, string> = { custodian: 'Custodian', admin: 'Admin', superadmin: 'Super Admin' };
	const hours = (h: number | null) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h} hours` : `${(h / 24).toFixed(1)} days`);

	function trustTone(tier: string | null): string {
		if (tier === 'excellent' || tier === 'good') return 'text-emerald-700';
		if (tier === 'fair') return 'text-amber-700';
		if (tier === 'poor' || tier === 'critical') return 'text-red-700';
		return 'text-gray-600';
	}

	const num = (label: string, value: number, tone?: 'red' | 'amber') => ({ label, value: String(value), tone: value ? tone : undefined });
	function showStudent(r: StudentRow) {
		openId = r.id;
		detail = {
			title: r.name,
			subtitle: [r.number, r.class].filter(Boolean).join(' · '),
			media: { kind: 'person', id: r.id, name: r.name, photo: r.photo ?? null },
			sections: [
				{
					title: 'In this period',
					rows: [
						num('Times borrowed', r.timesBorrowed),
						num('Items borrowed', r.units),
						num('Late returns', r.lateReturns, 'amber'),
						num('Not returned', r.notReturned, 'red'),
						{ label: 'Damaged or lost', value: r.damagedOrLost ? `${r.damagedOrLost} · ${r.owed ? `${r.owed} still owed` : 'replaced'}` : '0', tone: r.damagedOrLost ? 'amber' : undefined },
						{ label: 'Last borrowed', value: formatDate(r.lastBorrowedAt) }
					]
				},
				{
					title: 'Trust score',
					rows: [{ label: 'Score', value: r.trustScore != null ? `${r.trustScore} · ${r.trustLabel}` : 'Not scored yet', tone: trustPanelTone(r.trustTier) }]
				}
			],
			action: onStudent ? { label: 'Show their borrowing history', onclick: () => onStudent?.(r.id) } : undefined
		};
	}
	function showClass(r: ClassRow) {
		openId = r.id;
		detail = {
			title: r.label,
			subtitle: r.instructors ? `Instructor: ${r.instructors}` : undefined,
			sections: [{ title: 'In this period', rows: [num('Students who borrowed', r.students), num('Requests', r.requests), num('Items borrowed', r.units), num('Late returns', r.late, 'amber'), num('Damaged', r.damaged, 'amber'), num('Missing', r.missing, 'red')] }]
		};
	}
	function showInstructor(r: InstructorRow) {
		openId = r.id;
		detail = {
			title: r.name,
			subtitle: 'Instructor',
			media: { kind: 'person', id: r.id, name: r.name, photo: r.photo ?? null },
			sections: [{ title: 'Requests in this period', rows: [num('Received', r.received), num('Approved', r.approved), num('Declined', r.declined), num('Still waiting', r.waiting, 'amber'), { label: 'Average time to decide', value: hours(r.avgHoursToDecide) }] }]
		};
	}
	function showStaff(r: StaffRow) {
		openId = r.id;
		detail = {
			title: r.name,
			subtitle: ROLE[r.role] ?? r.role,
			media: { kind: 'person', id: r.id, name: r.name, photo: r.photo ?? null },
			sections: [{ title: 'At the lab desk in this period', rows: [num('Requests prepared', r.prepared), num('Handed over', r.handedOver), num('Returns checked', r.returnsChecked), num('Walk-ins handled', r.walkIns), num('Equipment changes made', r.equipmentChanges)] }]
		};
	}
	function trustPanelTone(tier: string | null): 'green' | 'amber' | 'red' | undefined {
		if (tier === 'excellent' || tier === 'good') return 'green';
		if (tier === 'fair') return 'amber';
		if (tier === 'poor' || tier === 'critical') return 'red';
		return undefined;
	}
	const onKey = (e: KeyboardEvent, open: () => void) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			open();
		}
	};

	function download() {
		if (!data) return;
		if (view === 'students')
			downloadCsv(`students-${rangeSlug}.csv`, ['Student', 'Student no.', 'Class', 'Times borrowed', 'Pieces borrowed', 'Late returns', 'Not returned', 'Damaged or lost', 'Pieces owed', 'Trust score', 'Last borrowed'],
				students.map((r) => [r.name, r.number ?? '', r.class ?? '', r.timesBorrowed, r.units, r.lateReturns, r.notReturned, r.damagedOrLost, r.owed, r.trustScore != null ? `${r.trustScore} · ${r.trustLabel}` : '', formatDate(r.lastBorrowedAt)]));
		else if (view === 'classes')
			downloadCsv(`classes-${rangeSlug}.csv`, ['Class', 'Instructor', 'Students', 'Requests', 'Pieces borrowed', 'Late returns', 'Damaged', 'Missing'],
				classesAll.map((r) => [r.label, r.instructors ?? '', r.students, r.requests, r.units, r.late, r.damaged, r.missing]));
		else if (view === 'instructors')
			downloadCsv(`instructors-${rangeSlug}.csv`, ['Instructor', 'Requests received', 'Approved', 'Declined', 'Still waiting', 'Average time to decide'],
				instructorsAll.map((r) => [r.name, r.received, r.approved, r.declined, r.waiting, hours(r.avgHoursToDecide)]));
		else
			downloadCsv(`custodians-${rangeSlug}.csv`, ['Custodian', 'Role', 'Requests prepared', 'Handed over', 'Returns checked', 'Walk-ins recorded', 'Equipment changes'],
				staffAll.map((r) => [r.name, ROLE[r.role] ?? r.role, r.prepared, r.handedOver, r.returnsChecked, r.walkIns, r.equipmentChanges]));
	}
</script>

<div class="space-y-4">
	<ReportSwitch label="People" options={VIEWS} value={view} onchange={(v) => go(v as PeopleView)} />

	<StatBar class="grid-cols-2 {isInstructor ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}">
		<StatCard label="Students who borrowed" value={ov?.students ?? 0} loading={!ov} active={view === 'students'} onclick={() => go('students')} title="Show the students" />
		<StatCard label="Classes that borrowed" value={ov?.classes ?? 0} loading={!ov} active={view === 'classes'} onclick={() => go('classes')} title="Show the classes" />
		<StatCard label="Instructors who approved" value={ov?.instructorsApproved ?? 0} loading={!ov} active={view === 'instructors'} onclick={isInstructor ? undefined : () => go('instructors')} title={isInstructor ? undefined : 'Show the instructors'} />
		{#if !isInstructor}<StatCard label="Custodians active" value={ov?.staffActive ?? 0} loading={!ov} active={view === 'staff'} onclick={() => go('staff')} title="Show the custodians" />{/if}
	</StatBar>

	<div class="flex flex-col gap-2 sm:flex-row">
		{#key view}
			<ReportSearch class="flex-1" placeholder={PLACEHOLDER[view]} delay={view === 'students' ? 300 : 0} onsearch={(v) => { search = v; page = 1; }} />
		{/key}
		<button type="button" onclick={download} disabled={!data?.rows.length} class="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"><Download size={15} />Download</button>
	</div>

	<div class="overflow-hidden rounded-xl border border-gray-200 bg-white">
		{#if report.error && !data}
			<p class="p-6 text-sm text-rose-700">{report.error}</p>
		{:else if !data}
			<div class="space-y-3 p-5">{#each Array(5) as _}<div class="h-12 animate-pulse rounded-lg bg-gray-100"></div>{/each}</div>
		{:else if total === 0}
			<p class="p-8 text-center text-sm text-gray-600">{search ? `Nothing matches “${search}”. Try another name or number.` : 'Nothing in this period.'}</p>
		{:else}
			{#if view === 'students'}
				<table class="rtable" class:opacity-60={report.loading}>
					<colgroup><col style="width:40%" /><col style="width:18%" /><col style="width:18%" /><col style="width:24%" /><col style="width:2.25rem" /></colgroup>
					<thead><tr><th>Student</th><th>Times borrowed</th><th>Not returned</th><th>Trust score</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
					<tbody>
						{#each students as r (r.id)}
							<tr class="rrow" class:ropen={openId === r.id} tabindex="0" onclick={() => showStudent(r)} onkeydown={(e) => onKey(e, () => showStudent(r))}>
								<td data-label="Student"><ReportWho id={r.id} name={r.name} photo={r.photo} sub={[r.number, r.class].filter(Boolean).join(' · ') || '—'} /></td>
								<td data-label="Times borrowed" class="tabular-nums">{r.timesBorrowed}</td>
								<td data-label="Not returned" class="tabular-nums {r.notReturned ? 'font-semibold text-red-700' : ''}">{r.notReturned}</td>
								<td data-label="Trust score" class="font-semibold {trustTone(r.trustTier)}">{r.trustScore != null ? `${r.trustScore} · ${r.trustLabel}` : '—'}</td>
								<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{:else if view === 'classes'}
				<table class="rtable">
					<colgroup><col style="width:46%" /><col style="width:27%" /><col style="width:27%" /><col style="width:2.25rem" /></colgroup>
					<thead><tr><th>Class</th><th>Requests</th><th>Late returns</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
					<tbody>
						{#each classes as r (r.id)}
							<tr class="rrow" class:ropen={openId === r.id} tabindex="0" onclick={() => showClass(r)} onkeydown={(e) => onKey(e, () => showClass(r))}>
								<td data-label="Class"><span class="font-semibold">{r.label}</span><span class="rsub">{r.instructors || 'No instructor listed'}</span></td>
								<td data-label="Requests" class="tabular-nums">{r.requests}</td>
								<td data-label="Late returns" class="tabular-nums {r.late ? 'font-semibold text-amber-700' : ''}">{r.late}</td>
								<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{:else if view === 'instructors'}
				<table class="rtable">
					<colgroup><col style="width:46%" /><col style="width:24%" /><col style="width:30%" /><col style="width:2.25rem" /></colgroup>
					<thead><tr><th>Instructor</th><th>Approved</th><th>Average time to decide</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
					<tbody>
						{#each instructors as r (r.id)}
							<tr class="rrow" class:ropen={openId === r.id} tabindex="0" onclick={() => showInstructor(r)} onkeydown={(e) => onKey(e, () => showInstructor(r))}>
								<td data-label="Instructor"><ReportWho id={r.id} name={r.name} photo={r.photo} sub={r.waiting ? `${r.waiting} still waiting` : ''} /></td>
								<td data-label="Approved" class="tabular-nums">{r.approved} <span class="text-gray-600">of {r.received}</span></td>
								<td data-label="Average time to decide">{hours(r.avgHoursToDecide)}</td>
								<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{:else}
				<table class="rtable">
					<colgroup><col style="width:46%" /><col style="width:27%" /><col style="width:27%" /><col style="width:2.25rem" /></colgroup>
					<thead><tr><th>Custodian</th><th>Handed over</th><th>Returns checked</th><th class="rchev"><span class="sr-only">Details</span></th></tr></thead>
					<tbody>
						{#each staff as r (r.id)}
							<tr class="rrow" class:ropen={openId === r.id} tabindex="0" onclick={() => showStaff(r)} onkeydown={(e) => onKey(e, () => showStaff(r))}>
								<td data-label="Custodian"><ReportWho id={r.id} name={r.name} photo={r.photo} sub={ROLE[r.role] ?? r.role} /></td>
								<td data-label="Handed over" class="tabular-nums">{r.handedOver}</td>
								<td data-label="Returns checked" class="tabular-nums">{r.returnsChecked}</td>
								<td class="rchev" aria-hidden="true"><ChevronRight size={16} class="inline" /></td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
			<div class="rfoot">
				<span>Showing {(cur - 1) * PER + 1}–{(cur - 1) * PER + shownCount} of {total} · {NOTE[view]}</span>
				{#if pages > 1}<Pagination class="rpager" currentPage={cur} totalPages={pages} totalItems={total} itemsPerPage={PER} onPageChange={(p) => (page = p)} />{/if}
			</div>
		{/if}
	</div>
</div>

<ReportPanel {detail} onclose={() => { detail = null; openId = null; }} />
