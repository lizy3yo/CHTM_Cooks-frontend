<!--
  Superadmin · Class codes (approved preview `PAGES.sa_classes`).
  Lab classes as one list: the class (course · section), its semester, how
  full it is and who teaches it. Click a class for the details panel; Roster
  opens the two-column roster dialog; Create, Edit, Archive, Restore and Remove
  each open a dialog.
-->
<script lang="ts">
	import { neutralizeFormula } from '$lib/utils/csv';
	import '$lib/styles/redesign.css';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { Search, Plus, Upload, Download, ChevronRight, List, Check, Trash2, Archive, ArchiveRestore, Users as UsersIcon, GraduationCap } from 'lucide-svelte';
	import SpreadsheetImportModal, { type ImportColumn } from '$lib/components/ui/SpreadsheetImportModal.svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import ListFoot from '$lib/components/superadmin/ListFoot.svelte';
	import { importsAPI, type ClassCodeImportRow } from '$lib/api/imports';
	import {
		classCodesAPI,
		type ClassCodeResponse,
		type ClassCodeStats,
		type ClassCodeRealtimeEvent,
		type Semester,
		type CreateClassCodeRequest
	} from '$lib/api/classCodes';
	import { usersAPI, type UserResponse } from '$lib/api/users';
	import { toastStore } from '$lib/stores/toast';
	import { formatDate } from '$lib/utils/dates';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';

	type Tab = 'all' | 'archived';
	const PER = 10;
	const SEMESTERS: Semester[] = ['First', 'Second', 'Summer'];
	const SEM_TONE: Record<string, string> = { First: 't-blue', Second: 't-violet', Summer: 't-amber' };

	const saved = recallView<{
		activeTab: Tab;
		searchQuery: string;
		selectedSemester: string;
		selectedYear: string;
		page: number;
		archivedPage: number;
	}>();

	let activeTab = $state<Tab>(saved.activeTab ?? 'all');
	let searchQuery = $state(saved.searchQuery ?? '');
	let selectedSemester = $state(saved.selectedSemester ?? '');
	let selectedYear = $state(saved.selectedYear ?? '');
	let page = $state(saved.page ?? 1);
	let archivedPage = $state(saved.archivedPage ?? 1);

	rememberView(() => ({ activeTab, searchQuery, selectedSemester, selectedYear, page, archivedPage }));
	onViewChange(
		() => [searchQuery, selectedSemester, selectedYear],
		() => {
			page = 1;
			archivedPage = 1;
		}
	);

	// ── Classes ─────────────────────────────────────────────────────────────
	// Every class is read at once (there are a few dozen), so search, filters
	// and pages work on this page. The first render uses the server seed
	// (first page of active classes and the stats) so it never starts empty.
	const ALL_LIMIT = 500;
	const seedList =
		classCodesAPI.peekCachedList({ archived: false, page: 1, limit: ALL_LIMIT }) ??
		classCodesAPI.peekCachedList({ archived: false, page: 1, limit: 24 });
	const seedArchived = classCodesAPI.peekCachedList({ archived: true, page: 1, limit: ALL_LIMIT });

	let classCodes = $state<ClassCodeResponse[]>(seedList?.classCodes ?? []);
	let archivedCodes = $state<ClassCodeResponse[]>(seedArchived?.classCodes ?? []);
	let activeComplete = $state(!!seedList && seedList.classCodes.length >= seedList.pagination.total);
	let loading = $state(!seedList);
	let archivedLoading = $state(!seedArchived);
	// Until the totals arrive the cards show a dash, never a misleading 0.
	let statsReady = $state(!!classCodesAPI.peekCachedStats());
	let stats = $state<ClassCodeStats>(
		classCodesAPI.peekCachedStats() ?? { totalClasses: 0, activeClasses: 0, archivedClasses: 0, totalStudents: 0, avgClassSize: 0, totalInstructors: 0 }
	);

	let allInstructors = $state<UserResponse[]>([]);
	const availableInstructors = $derived(allInstructors.filter((u) => u.isActive));
	let availableStudents = $state<UserResponse[]>([]);

	// One read at a time; calls made meanwhile fold into one follow-up read.
	let loadingClasses: Promise<void> | null = null;
	let reloadAfter: boolean | null = null;
	function loadClasses(forceRefresh = true): Promise<void> {
		if (loadingClasses) {
			reloadAfter = (reloadAfter ?? false) || forceRefresh;
			return loadingClasses;
		}
		loadingClasses = readClasses(forceRefresh).finally(() => {
			loadingClasses = null;
			if (reloadAfter !== null) {
				const next = reloadAfter;
				reloadAfter = null;
				void loadClasses(next);
			}
		});
		return loadingClasses;
	}

	async function readClasses(forceRefresh: boolean): Promise<void> {
		try {
			const res = await classCodesAPI.getAll({ archived: false, page: 1, limit: ALL_LIMIT, forceRefresh });
			classCodes = res.classCodes;
			activeComplete = true;
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'The classes could not be loaded.');
		} finally {
			loading = false;
		}
	}

	async function loadArchived(forceRefresh = true): Promise<void> {
		try {
			const res = await classCodesAPI.getAll({ archived: true, page: 1, limit: ALL_LIMIT, forceRefresh });
			archivedCodes = res.classCodes;
		} catch (e) {
			if (activeTab === 'archived') toastStore.error(e instanceof Error ? e.message : 'The archived classes could not be loaded.');
		} finally {
			archivedLoading = false;
		}
	}

	async function loadStats(forceRefresh = true): Promise<void> {
		try {
			stats = await classCodesAPI.getStats(forceRefresh);
			statsReady = true;
		} catch {
			/* keep the last numbers */
		}
	}

	async function loadInstructors(): Promise<void> {
		try {
			allInstructors = (await usersAPI.getAll({ role: 'instructor', limit: 200 })).users;
		} catch {
			/* names fall back to a count */
		}
	}

	async function loadStudents(): Promise<void> {
		try {
			// Every student (there are more than 500), so the roster can offer all of them.
			const res = await usersAPI.getAll({ role: 'student', limit: 1000 });
			availableStudents = res.users.filter((u) => u.isActive);
		} catch {
			/* the roster then offers nobody to add */
		}
	}

	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	function scheduleRefresh(): void {
		if (refreshTimer !== null) clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			refreshTimer = null;
			void loadClasses(true);
			void loadArchived(true);
			void loadStats(true);
			if (detail) void refreshDetail();
		}, 250);
	}

	onMount(() => {
		void loadClasses(false);
		void loadArchived(false);
		void loadStats(false);
		void loadInstructors();
		void loadStudents();

		const unsubscribe = classCodesAPI.subscribeToChanges((event: ClassCodeRealtimeEvent) => {
			// A (re)connect is not news: a cache-aware read is enough.
			if (event?.reason !== 'change') return void loadClasses(false);
			scheduleRefresh();
			const msgs: Record<string, string> = {
				class_created: 'A new class was created',
				class_updated: 'A class was updated',
				class_archived: 'A class was archived',
				class_deleted: 'A class was removed',
				enrollment_updated: 'Class enrollment changed'
			};
			// Reconnects wake every subscriber: only announce a real change.
			if (event?.reason === 'change') toastStore.info(msgs[event.action] || 'The class list was updated', 'Live update');
		});

		// 30-second polling fallback, and a fresh read when the tab comes back.
		const poll = setInterval(() => {
			void loadClasses(true);
			void loadStats(true);
			if (activeTab === 'archived') void loadArchived(true);
			if (detail) void refreshDetail();
		}, 30_000);
		const onFocus = () => {
			void loadClasses(true);
			void loadStats(true);
		};
		const onVisible = () => document.visibilityState === 'visible' && onFocus();
		window.addEventListener('focus', onFocus);
		document.addEventListener('visibilitychange', onVisible);

		return () => {
			unsubscribe();
			clearInterval(poll);
			if (refreshTimer !== null) clearTimeout(refreshTimer);
			window.removeEventListener('focus', onFocus);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	// ── Filters and pages ───────────────────────────────────────────────────
	const currentYear = new Date().getFullYear();
	const academicYearOptions = [`${currentYear - 1}-${currentYear}`, `${currentYear}-${currentYear + 1}`, `${currentYear + 1}-${currentYear + 2}`];
	const yearFilterOptions = $derived(
		[...new Set([...academicYearOptions, ...classCodes.map((c) => c.academicYear), ...archivedCodes.map((c) => c.academicYear)])].filter(Boolean).sort().reverse()
	);

	const label = (c: { courseCode: string; section: string }) => `${c.courseCode} · ${c.section}`;
	const source = $derived(activeTab === 'all' ? classCodes : archivedCodes);
	const rows = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return source
			.filter((c) => {
				if (selectedSemester && c.semester !== selectedSemester) return false;
				if (selectedYear && c.academicYear !== selectedYear) return false;
				if (q && !`${c.code} ${c.courseCode} ${c.courseCode.replace(/\s+/g, '')} ${c.section} ${c.courseName}`.toLowerCase().includes(q)) return false;
				return true;
			})
			.sort((a, b) => a.courseCode.localeCompare(b.courseCode, undefined, { numeric: true }) || a.section.localeCompare(b.section, undefined, { numeric: true }));
	});
	const curPage = $derived(Math.min(activeTab === 'all' ? page : archivedPage, Math.max(1, Math.ceil(rows.length / PER))));
	const shown = $derived(rows.slice((curPage - 1) * PER, curPage * PER));
	function setPage(p: number): void {
		if (activeTab === 'all') page = p;
		else archivedPage = p;
	}

	const pct = (c: ClassCodeResponse) => (c.maxEnrollment > 0 ? Math.round((c.studentCount / c.maxEnrollment) * 100) : 0);
	const capTone = (p: number) => (p >= 100 ? 'red' : p >= 80 ? 'amber' : '');
	const instructorById = $derived(new Map(allInstructors.map((u) => [String(u.id), u])));
	const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
	const initialsOf = (u: { firstName: string; lastName: string }) => `${u.firstName?.[0] ?? ''}${u.lastName?.[0] ?? ''}`.toUpperCase();
	const teachersOf = (c: ClassCodeResponse) => (c.instructorIds ?? []).map((id) => instructorById.get(String(id))).filter((u): u is UserResponse => !!u);

	function downloadList(): void {
		const esc = (v: unknown) => `"${neutralizeFormula(String(v ?? '')).replace(/"/g, '""')}"`;
		const head = ['Class', 'Course name', 'Join code', 'Semester', 'Academic year', 'Students', 'Most students allowed', 'Instructors'];
		const lines = rows.map((c) =>
			[label(c), c.courseName, c.code, c.semester, c.academicYear, c.studentCount, c.maxEnrollment, teachersOf(c).map(fullName).join('; ') || c.instructorCount].map(esc).join(',')
		);
		const blob = new Blob(['﻿' + [head.map(esc).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `classes-${activeTab === 'all' ? 'active' : 'archived'}-${new Date().toLocaleDateString('en-CA')}.csv`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	}

	// ── Details panel (populated class) ────────────────────────────────────
	let panelId = $state<string | null>(null);
	let panelOpen = $state(false);
	let detail = $state<ClassCodeResponse | null>(null);
	const panelClass = $derived(panelId ? ([...classCodes, ...archivedCodes].find((c) => c.id === panelId) ?? null) : null);

	async function openPanel(c: ClassCodeResponse): Promise<void> {
		panelId = c.id;
		panelOpen = true;
		detail = classCodesAPI.peekCachedById(c.id, true);
		try {
			const d = await classCodesAPI.getById(c.id, true);
			if (panelId === c.id) detail = d;
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'The class details could not be loaded.');
		}
	}

	async function refreshDetail(): Promise<void> {
		if (!detail) return;
		try {
			detail = await classCodesAPI.getById(detail.id, true);
		} catch {
			/* keep what is shown */
		}
	}

	// ── Roster dialog ───────────────────────────────────────────────────────
	let rosterOpen = $state(false);
	let rosterSearch = $state('');
	let assignLoading = $state<string | null>(null);

	async function openRoster(c: ClassCodeResponse): Promise<void> {
		rosterSearch = '';
		if (!detail || detail.id !== c.id) {
			panelId = c.id;
			detail = classCodesAPI.peekCachedById(c.id, true);
			try {
				detail = await classCodesAPI.getById(c.id, true);
			} catch (e) {
				toastStore.error(e instanceof Error ? e.message : 'The class details could not be loaded.');
				return;
			}
		}
		rosterOpen = true;
	}

	const enrolledIds = $derived(new Set((detail?.students ?? []).map((s) => String(s.id))));
	/** Students in any active class (the list carries every class's student ids). */
	const inAnyClass = $derived(new Set(classCodes.flatMap((c) => (c.studentIds ?? []).map(String))));
	const studentById = $derived(new Map(availableStudents.map((s) => [String(s.id), s])));
	// Without a search: students in no class yet. With a search: anyone not in this class.
	const addable = $derived.by(() => {
		const q = rosterSearch.trim().toLowerCase();
		const pool = availableStudents.filter((s) => !enrolledIds.has(String(s.id)));
		if (!q) return pool.filter((s) => !inAnyClass.has(String(s.id)));
		return pool.filter((s) => `${s.firstName} ${s.lastName} ${s.email} ${s.studentNumber ?? ''}`.toLowerCase().includes(q));
	});
	const notInClassCount = $derived(availableStudents.filter((s) => !inAnyClass.has(String(s.id)) && !enrolledIds.has(String(s.id))).length);

	async function handleEnroll(studentId: string): Promise<void> {
		if (!detail) return;
		assignLoading = studentId;
		try {
			await classCodesAPI.enrollStudents(detail.id, [studentId]);
			await refreshDetail();
			toastStore.success('The student was added to the class.');
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'The student could not be added.');
		} finally {
			assignLoading = null;
		}
	}

	async function handleUnenroll(studentId: string): Promise<void> {
		if (!detail) return;
		assignLoading = studentId;
		try {
			await classCodesAPI.unenrollStudents(detail.id, [studentId]);
			await refreshDetail();
			toastStore.success('The student was removed from the class.');
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'The student could not be removed.');
		} finally {
			assignLoading = null;
		}
	}

	// ── Student details (small dialog) ──────────────────────────────────────
	let selectedStudentDetail = $state<UserResponse | null>(null);
	function viewStudentDetail(id: string): void {
		const s = studentById.get(String(id));
		if (s) selectedStudentDetail = s;
	}

	// ── Create / edit class ─────────────────────────────────────────────────
	type ClassForm = { courseCode: string; courseName: string; section: string; academicYear: string; semester: Semester | ''; maxEnrollment: number; instructorIds: string[] };
	const EMPTY: ClassForm = { courseCode: '', courseName: '', section: '', academicYear: '', semester: '', maxEnrollment: 40, instructorIds: [] };
	let formOpen = $state(false);
	let editingClass = $state<ClassCodeResponse | null>(null);
	let form = $state<ClassForm>({ ...EMPTY });
	let formErrors = $state<Record<string, string>>({});
	let formLoading = $state(false);
	let instructorSearchQuery = $state('');
	const filteredInstructors = $derived.by(() => {
		const q = instructorSearchQuery.trim().toLowerCase();
		return availableInstructors.filter((i) => !q || `${i.firstName} ${i.lastName} ${i.email}`.toLowerCase().includes(q));
	});

	function openCreate(): void {
		editingClass = null;
		form = { ...EMPTY, instructorIds: [] };
		formErrors = {};
		instructorSearchQuery = '';
		formOpen = true;
	}

	function openEdit(c: ClassCodeResponse): void {
		editingClass = c;
		form = {
			courseCode: c.courseCode,
			courseName: c.courseName,
			section: c.section,
			academicYear: c.academicYear,
			semester: c.semester,
			maxEnrollment: c.maxEnrollment,
			instructorIds: [...(c.instructorIds ?? detail?.instructors?.map((i) => i.id) ?? [])].map(String)
		};
		formErrors = {};
		instructorSearchQuery = '';
		formOpen = true;
	}

	function toggleInstructor(id: string): void {
		form.instructorIds = form.instructorIds.includes(id) ? form.instructorIds.filter((i) => i !== id) : [...form.instructorIds, id];
	}

	function validate(): boolean {
		const errs: Record<string, string> = {};
		if (!editingClass) {
			if (!form.courseCode.trim()) errs.courseCode = 'Enter the course code.';
			if (!form.section.trim()) errs.section = 'Enter the section.';
		}
		if (!form.courseName.trim()) errs.courseName = 'Enter the course name.';
		if (!form.academicYear) errs.academicYear = 'Choose the academic year.';
		if (!form.semester) errs.semester = 'Choose the semester.';
		if (!form.maxEnrollment || form.maxEnrollment < 1) errs.maxEnrollment = 'Allow at least 1 student.';
		formErrors = errs;
		return Object.keys(errs).length === 0;
	}

	async function saveClass(): Promise<void> {
		if (!validate()) return;
		formLoading = true;
		try {
			if (editingClass) {
				await classCodesAPI.update(editingClass.id, {
					courseName: form.courseName.trim(),
					maxEnrollment: Number(form.maxEnrollment),
					semester: form.semester as Semester,
					academicYear: form.academicYear,
					instructorIds: form.instructorIds
				});
				toastStore.success('The class was saved.', 'Saved');
			} else {
				const payload: CreateClassCodeRequest = {
					courseCode: form.courseCode.trim().toUpperCase(),
					courseName: form.courseName.trim(),
					section: form.section.trim().toUpperCase(),
					academicYear: form.academicYear,
					semester: form.semester as Semester,
					maxEnrollment: Number(form.maxEnrollment),
					instructorIds: form.instructorIds
				};
				const created = await classCodesAPI.create(payload);
				toastStore.success(`${label(created)} was created.`, 'Class created');
			}
			formOpen = false;
			await Promise.all([loadClasses(true), loadStats(true)]);
			if (detail) await refreshDetail();
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'The class could not be saved.', 'Not saved');
		} finally {
			formLoading = false;
		}
	}

	// ── Archive / restore / remove (confirmed in a small dialog) ───────────
	type Confirm = { kind: 'archive' | 'restore' | 'remove'; cls: ClassCodeResponse };
	let confirm = $state<Confirm | null>(null);
	let confirmBusy = $state(false);
	const CONFIRM_COPY = {
		archive: (c: ClassCodeResponse) => ({ title: `Archive ${label(c)}?`, text: 'The class leaves the active list. Its students and history are kept for reports, and you can restore it later.', ok: 'Archive class' }),
		restore: () => ({ title: 'Restore this class?', text: 'It comes back to the active list with its students and instructors.', ok: 'Restore' }),
		remove: (c: ClassCodeResponse) => ({
			title: `Remove ${label(c)} for good?`,
			text: 'The class and its enrollments are deleted. This cannot be undone. A class with borrow requests cannot be removed; archive it instead.',
			ok: 'Remove permanently'
		})
	};

	async function runConfirm(): Promise<void> {
		if (!confirm) return;
		const { kind, cls } = confirm;
		confirmBusy = true;
		try {
			if (kind === 'archive') await classCodesAPI.archive(cls.id);
			else if (kind === 'restore') await classCodesAPI.unarchive(cls.id);
			else await classCodesAPI.delete(cls.id);
			toastStore.success(`${label(cls)} was ${kind === 'archive' ? 'archived' : kind === 'restore' ? 'restored' : 'removed'}.`);
			confirm = null;
			if (kind !== 'restore' || panelId === cls.id) panelOpen = false;
			await Promise.all([loadClasses(true), loadArchived(true), loadStats(true)]);
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'That did not work. Try again.');
		} finally {
			confirmBusy = false;
		}
	}

	// ── Import classes ──────────────────────────────────────────────────────
	let showImportModal = $state(false);
	const CLASS_IMPORT_COLUMNS: ImportColumn[] = [
		{ key: 'courseCode', label: 'Course Code', required: true, example: 'HM-201' },
		{ key: 'courseName', label: 'Course Name', required: true, example: 'Food Production', aliases: ['Course Title', 'Description'] },
		{ key: 'section', label: 'Section', required: true, example: 'BSHM 2A', aliases: ['Block'] },
		{ key: 'academicYear', label: 'Academic Year', required: true, example: '2026-2027', aliases: ['School Year', 'AY'] },
		{ key: 'semester', label: 'Semester', required: true, example: 'First', aliases: ['Sem'] },
		{ key: 'maxEnrollment', label: 'Max Enrollment', type: 'integer', example: '40', aliases: ['Capacity', 'Max Students'] },
		{ key: 'instructorEmail', label: 'Instructor Email', type: 'email', example: 'instructor@gordoncollege.edu.ph', aliases: ['Instructor'] }
	];

	async function importClassRows(rowsIn: Record<string, string | number | undefined>[]): Promise<string> {
		const r = await importsAPI.classCodes(rowsIn as unknown as ClassCodeImportRow[]);
		return `${r.created} class${r.created === 1 ? '' : 'es'} created, ${r.updated} updated, ${r.instructorsAssigned} instructor assignment${r.instructorsAssigned === 1 ? '' : 's'} made.`;
	}
</script>

<svelte:head>
	<title>Class codes - Superadmin</title>
</svelte:head>

{#snippet face(u: { firstName: string; lastName: string; profilePhotoUrl?: string | null }, cls: string)}
	<span class="av {cls}">{#if u.profilePhotoUrl}<img src={u.profilePhotoUrl} alt="" />{:else}{initialsOf(u)}{/if}</span>
{/snippet}

{#snippet bar(p: number)}
	<span class="ebar {capTone(p)}"><i style="width:{Math.max(3, Math.min(100, p))}%"></i></span>
{/snippet}

<div class="rd w-full min-w-0 sac">
	<div class="top">
		<div>
			<h1>Class codes</h1>
			<p class="sub">Lab classes, the students in them and who teaches them.</p>
		</div>
		<div class="acts">
			<button type="button" class="btn" title="Create many classes from a spreadsheet" onclick={() => (showImportModal = true)}><Upload size={16} />Import classes</button>
			<button type="button" class="btn primary" onclick={openCreate}><Plus size={16} />Create class</button>
		</div>
	</div>

	<div class="mbar">
		<button type="button" class="stat" onclick={() => (activeTab = 'all')}>
			<p class="ml">Active classes</p>
			<p class="mv">{loading && !classCodes.length ? '—' : stats.activeClasses || classCodes.length}</p>
			<p class="mh">{stats.archivedClasses} archived</p>
		</button>
		<button type="button" class="stat" onclick={() => (activeTab = 'all')}>
			<p class="ml">Students enrolled</p>
			<p class="mv">{statsReady ? stats.totalStudents.toLocaleString() : '—'}</p>
			<p class="mh">across all classes</p>
		</button>
		<button type="button" class="stat" onclick={() => (activeTab = 'all')}>
			<p class="ml">Average class size</p>
			<p class="mv">{statsReady ? Number(stats.avgClassSize || 0).toFixed(1) : '—'}</p>
			<p class="mh">students per class</p>
		</button>
		<button type="button" class="stat" onclick={() => goto('/superadmin/users?role=instructor')} title="Open the instructors in Users">
			<p class="ml">Instructors teaching</p>
			<p class="mv">{statsReady ? stats.totalInstructors : '—'}</p>
			<p class="mh">this semester</p>
		</button>
	</div>

	<div class="tabs" role="tablist" aria-label="Classes">
		<button type="button" role="tab" class={activeTab === 'all' ? 'on' : ''} aria-selected={activeTab === 'all'} onclick={() => (activeTab = 'all')}>Active classes<span class="n">{activeComplete ? classCodes.length : stats.activeClasses}</span></button>
		<button type="button" role="tab" class={activeTab === 'archived' ? 'on' : ''} aria-selected={activeTab === 'archived'} onclick={() => (activeTab = 'archived')}>Archived<span class="n">{archivedLoading ? stats.archivedClasses : archivedCodes.length}</span></button>
	</div>

	<div class="tools">
		<label class="search">
			<Search size={16} />
			<input type="search" placeholder="Search by class code, section or course" bind:value={searchQuery} aria-label="Search classes" />
		</label>
		<select aria-label="Semester" bind:value={selectedSemester}>
			<option value="">All semesters</option>
			{#each SEMESTERS as s (s)}<option value={s}>{s}</option>{/each}
		</select>
		<select aria-label="Academic year" bind:value={selectedYear}>
			<option value="">All academic years</option>
			{#each yearFilterOptions as y (y)}<option value={y}>{y}</option>{/each}
		</select>
		<button type="button" class="btn" title="Download this list as a spreadsheet" onclick={downloadList} disabled={!rows.length}><Download size={16} />Download</button>
	</div>

	{#if (activeTab === 'all' ? loading : archivedLoading) && !source.length}
		<div class="tw"><p class="empty">Loading the classes…</p></div>
	{:else if !rows.length}
		<div class="tw">
			<p class="empty">
				{#if searchQuery || selectedSemester || selectedYear}No class matches. Try another code, section or course.
				{:else if activeTab === 'archived'}No archived classes.
				{:else}No classes yet. Press Create class to add the first one.{/if}
			</p>
		</div>
	{:else}
		<div class="tw">
			<table>
				<colgroup><col style="width:32%" /><col style="width:16%" /><col style="width:20%" /><col style="width:22%" /><col style="width:96px" /><col style="width:36px" /></colgroup>
				<thead><tr><th>Class</th><th>Semester</th><th>Students</th><th>Instructors</th><th></th><th></th></tr></thead>
				<tbody>
					{#each shown as c (c.id)}
						{@const p = pct(c)}
						{@const teachers = teachersOf(c)}
						<tr class="r {panelOpen && panelId === c.id ? 'sel' : ''}" tabindex="0" onclick={() => openPanel(c)} onkeydown={(e) => e.key === 'Enter' && openPanel(c)}>
							<td data-l="Class"><span class="b">{label(c)}</span><span class="s">{c.courseName}</span></td>
							<td data-l="Semester"><span class="b">{c.semester}</span><span class="s">{c.academicYear}</span></td>
							<td data-l="Students"><span class="b">{c.studentCount} of {c.maxEnrollment}</span>{@render bar(p)}</td>
							<td data-l="Instructors">
								{#if c.instructorCount === 0}
									<span class="s">No instructor yet</span>
								{:else}
									<span class="avs">{#each teachers.slice(0, 3) as t (t.id)}<span class="av xs" title={fullName(t)}>{initialsOf(t)}</span>{/each}</span>
									<span class="s" style="display:inline">{c.instructorCount === 1 && teachers[0] ? fullName(teachers[0]) : `${c.instructorCount} instructor${c.instructorCount === 1 ? '' : 's'}`}</span>
								{/if}
							</td>
							<td class="rowact">
								{#if activeTab === 'all'}
									<button type="button" class="btn sm" onclick={(e) => (e.stopPropagation(), openRoster(c))}>Roster</button>
								{:else}
									<button type="button" class="btn sm" onclick={(e) => (e.stopPropagation(), (confirm = { kind: 'restore', cls: c }))}>Restore</button>
								{/if}
							</td>
							<td class="chev"><ChevronRight size={16} /></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<ListFoot page={curPage} total={rows.length} per={PER} onpage={setPage} />
		</div>
	{/if}

	<!-- ── Class details ────────────────────────────────────────────────── -->
	{#if panelClass}
		{@const c = panelClass}
		{@const d = detail && detail.id === c.id ? detail : null}
		<SidePanel open={panelOpen} title={label(c)} tone="blue" onclose={() => (panelOpen = false)}>
			{#snippet media()}<span class="picon" style="--tc:#2563eb"><List size={22} /></span>{/snippet}
			{#snippet subtitle()}{c.courseName} · Join code <span class="mono">{c.code}</span>{/snippet}
			{#snippet badges()}
				<span class="badge {SEM_TONE[c.semester] ?? 't-gray'}">{c.semester} semester</span>
				{#if c.isArchived}<span class="badge t-gray">Archived</span>{/if}
			{/snippet}
			<section>
				<h4>Class</h4>
				<dl class="pfacts">
					<div><dt>Academic year</dt><dd>{c.academicYear}</dd></div>
					<div><dt>Semester</dt><dd>{c.semester}</dd></div>
					<div><dt>Students</dt><dd>{c.studentCount} of {c.maxEnrollment}</dd></div>
					<div><dt>Seats left</dt><dd class={c.maxEnrollment - c.studentCount <= 0 ? 'c-red' : ''}>{Math.max(0, c.maxEnrollment - c.studentCount)}</dd></div>
				</dl>
			</section>
			<section>
				<h4>Instructors · {d?.instructors?.length ?? c.instructorCount}</h4>
				{#if !d}
					<p class="pnote">Loading…</p>
				{:else if !d.instructors?.length}
					<p class="pnote">No instructor yet. Press Edit class to add one.</p>
				{:else}
					{#each d.instructors as t (t.id)}
						<button type="button" class="pchip" title="Open the instructors in Users" onclick={() => goto('/superadmin/users?role=instructor')}>
							{@render face(t, 'xs')}<span class="pct"><b>{fullName(t)}</b><small>Teaching this class</small></span>
						</button>
					{/each}
				{/if}
			</section>
			<section>
				<h4>Students</h4>
				{#if !d}
					<p class="pnote">Loading…</p>
				{:else if !d.students?.length}
					<p class="pnote">No students yet. Press Manage roster to add them.</p>
				{:else}
					<ul class="plines">
						{#each d.students.slice(0, 4) as s (s.id)}
							<li><span>{fullName(s)}</span><span class="s">{s.yearLevel ?? '—'}{s.block ? ` · Block ${s.block}` : ''}</span></li>
						{/each}
					</ul>
					{#if d.students.length > 4}<p class="pnote">{d.students.length - 4} more in the roster</p>{/if}
				{/if}
			</section>
			<section>
				<h4>More actions</h4>
				<div class="actgrid">
					<button type="button" class="btn sm" onclick={() => openEdit(c)}>Edit class</button>
					{#if c.isArchived}
						<button type="button" class="btn sm" onclick={() => (confirm = { kind: 'restore', cls: c })}>Restore class</button>
					{:else}
						<button type="button" class="btn sm" onclick={() => (confirm = { kind: 'archive', cls: c })}>Archive class</button>
					{/if}
					<button type="button" class="btn sm danger" onclick={() => (confirm = { kind: 'remove', cls: c })}>Remove class</button>
				</div>
			</section>
			{#snippet footer()}
				<button type="button" class="btn primary" onclick={() => openRoster(c)}>Manage roster</button>
			{/snippet}
		</SidePanel>
	{/if}

	<!-- ── Roster ──────────────────────────────────────────────────────── -->
	{#if rosterOpen && detail}
		{@const d = detail}
		{@const enrolled = d.students ?? []}
		<Dialog
			open={rosterOpen}
			size="wide"
			title="Roster · {label(d)}"
			subtitle="{d.courseName} · {enrolled.length} of {d.maxEnrollment} students · {Math.max(0, d.maxEnrollment - enrolled.length)} seats left"
			onclose={() => (rosterOpen = false)}
		>
			{#snippet icon()}<UsersIcon size={22} />{/snippet}
			<div class="roster">
				<div>
					<h4 class="sec">In this class · {enrolled.length}</h4>
					{#if !enrolled.length}
						<p class="pnote">No students yet. Add them from the list.</p>
					{/if}
					<div class="rlist">
						{#each enrolled as s (s.id)}
							<div class="pickrow">
								{@render face(s, 'sm')}
								<button type="button" class="rwho" onclick={() => viewStudentDetail(s.id)} title="See the student's details">
									<b>{fullName(s)}</b><small>{s.yearLevel ?? '—'}{s.block ? ` · Block ${s.block}` : ''}</small>
								</button>
								<button type="button" class="btn sm danger" disabled={!!assignLoading} onclick={() => handleUnenroll(s.id)}>{assignLoading === s.id ? 'Removing…' : 'Remove'}</button>
							</div>
						{/each}
					</div>
				</div>
				<div>
					<h4 class="sec">{rosterSearch.trim() ? `Matching students · ${addable.length}` : `Not in a class yet · ${notInClassCount}`}</h4>
					<label class="search rsearch">
						<Search size={16} />
						<input type="search" placeholder="Search students" bind:value={rosterSearch} aria-label="Search students to add" />
					</label>
					{#if !addable.length}
						<p class="pnote">{rosterSearch.trim() ? 'No student matches. Try another name or email.' : 'Every student is in a class. Search to find anyone else.'}</p>
					{/if}
					<div class="rlist">
						{#each addable.slice(0, 60) as s (s.id)}
							<div class="pickrow">
								{@render face(s, 'sm')}
								<button type="button" class="rwho" onclick={() => (selectedStudentDetail = s)} title="See the student's details">
									<b>{fullName(s)}</b><small>{s.yearLevel ?? '—'}{s.block ? ` · Block ${s.block}` : ''}</small>
								</button>
								<button type="button" class="btn sm" disabled={!!assignLoading || enrolled.length >= d.maxEnrollment} onclick={() => handleEnroll(s.id)}>
									<Plus size={14} />{assignLoading === s.id ? 'Adding…' : 'Add'}
								</button>
							</div>
						{/each}
					</div>
					{#if addable.length > 60}<p class="pnote">Showing 60 of {addable.length}. Search to narrow the list.</p>{/if}
				</div>
			</div>
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (rosterOpen = false)}>Close</button>
			{/snippet}
		</Dialog>
	{/if}

	<!-- ── Student details ─────────────────────────────────────────────── -->
	{#if selectedStudentDetail}
		{@const s = selectedStudentDetail}
		<Dialog open={!!selectedStudentDetail} size="sm" title={fullName(s)} subtitle={s.email} onclose={() => (selectedStudentDetail = null)}>
			{#snippet icon()}<GraduationCap size={22} />{/snippet}
			<dl class="pfacts" style="grid-column:1/-1">
				<div><dt>Year level</dt><dd>{s.yearLevel || '—'}</dd></div>
				<div><dt>Block</dt><dd>{s.block || '—'}</dd></div>
				<div><dt>Status</dt><dd><span class="badge {s.isActive ? 't-green' : 't-gray'}">{s.isActive ? 'Active' : 'Inactive'}</span></dd></div>
				<div><dt>Joined</dt><dd>{formatDate(s.createdAt)}</dd></div>
			</dl>
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => goto('/superadmin/users?role=student')}>Open Users</button>
				<button type="button" class="btn primary" onclick={() => (selectedStudentDetail = null)}>Close</button>
			{/snippet}
		</Dialog>
	{/if}

	<!-- ── Create / edit a class ───────────────────────────────────────── -->
	<Dialog
		open={formOpen}
		title={editingClass ? `Edit ${label(editingClass)}` : 'Create a class'}
		subtitle={editingClass ? 'The course code and section cannot change. Create a new class for another section.' : 'One class is one course section. Students and instructors are linked to it.'}
		busy={formLoading}
		onclose={() => (formOpen = false)}
	>
		{#snippet icon()}{#if editingClass}<List size={22} />{:else}<Plus size={22} />{/if}{/snippet}
		<div class="callout" style="grid-column:1/-1;margin:0">
			<List size={18} />
			<span>The class will show as <b>{(form.courseCode.trim() || 'Course code').toUpperCase()} · {(form.section.trim() || 'Section').toUpperCase()}</b></span>
		</div>
		<label class="fld">
			<span>Course code</span><input type="text" bind:value={form.courseCode} placeholder="e.g. HPC 101" disabled={!!editingClass} />
			{#if formErrors.courseCode}<small class="err">{formErrors.courseCode}</small>{/if}
		</label>
		<label class="fld">
			<span>Section</span><input type="text" bind:value={form.section} placeholder="e.g. BSHM 1A" disabled={!!editingClass} />
			{#if formErrors.section}<small class="err">{formErrors.section}</small>{/if}
		</label>
		<label class="fld full">
			<span>Course name</span><input type="text" bind:value={form.courseName} placeholder="e.g. Food Production" />
			{#if formErrors.courseName}<small class="err">{formErrors.courseName}</small>{/if}
		</label>
		<label class="fld">
			<span>Academic year</span>
			<select bind:value={form.academicYear}>
				<option value="">Choose a year</option>
				{#each [...new Set([...academicYearOptions, form.academicYear].filter(Boolean))] as y (y)}<option value={y}>{y}</option>{/each}
			</select>
			{#if formErrors.academicYear}<small class="err">{formErrors.academicYear}</small>{/if}
		</label>
		<label class="fld">
			<span>Semester</span>
			<select bind:value={form.semester}>
				<option value="">Choose a semester</option>
				{#each SEMESTERS as s (s)}<option value={s}>{s}</option>{/each}
			</select>
			{#if formErrors.semester}<small class="err">{formErrors.semester}</small>{/if}
		</label>
		<label class="fld">
			<span>Most students allowed</span><input type="number" min="1" bind:value={form.maxEnrollment} />
			{#if formErrors.maxEnrollment}<small class="err">{formErrors.maxEnrollment}</small>{/if}
		</label>
		<div class="fld full">
			<span>Instructors (optional)</span>
			<label class="search">
				<Search size={16} />
				<input type="search" placeholder="Search instructors" bind:value={instructorSearchQuery} aria-label="Search instructors" />
			</label>
			<div class="inslist">
				{#each filteredInstructors as i (i.id)}
					<label class="pickrow {form.instructorIds.includes(String(i.id)) ? 'on' : ''}" style="margin:0">
						<input type="checkbox" checked={form.instructorIds.includes(String(i.id))} onchange={() => toggleInstructor(String(i.id))} />
						{@render face(i, 'sm')}
						<div><b>{fullName(i)}</b><small>{i.email}</small></div>
					</label>
				{:else}
					<p class="pnote">{availableInstructors.length ? 'No instructor matches.' : 'No active instructors yet. Add them in Users.'}</p>
				{/each}
			</div>
			<small>{form.instructorIds.length} instructor{form.instructorIds.length === 1 ? '' : 's'} selected</small>
		</div>
		{#snippet footer()}
			<button type="button" class="btn" onclick={() => (formOpen = false)} disabled={formLoading}>Cancel</button>
			<button type="button" class="btn primary" onclick={saveClass} disabled={formLoading}>
				<Check size={15} />{formLoading ? 'Saving…' : editingClass ? 'Save changes' : 'Create class'}
			</button>
		{/snippet}
	</Dialog>

	<!-- ── Confirm archive / restore / remove ──────────────────────────── -->
	{#if confirm}
		{@const k = confirm.kind}
		{@const copy = CONFIRM_COPY[k](confirm.cls)}
		<Dialog open={!!confirm} size="sm" title={copy.title} tone="pink" busy={confirmBusy} onclose={() => (confirm = null)}>
			{#snippet icon()}{#if k === 'archive'}<Archive size={22} />{:else if k === 'restore'}<ArchiveRestore size={22} />{:else}<Trash2 size={22} />{/if}{/snippet}
			<p class="pnote" style="margin:0;grid-column:1/-1">{copy.text}</p>
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (confirm = null)} disabled={confirmBusy}>Cancel</button>
				<button type="button" class="btn {k === 'remove' ? 'danger' : 'primary'}" onclick={runConfirm} disabled={confirmBusy}>
					{#if k === 'remove'}<Trash2 size={15} />{:else}<Check size={15} />{/if}{confirmBusy ? 'Working…' : copy.ok}
				</button>
			{/snippet}
		</Dialog>
	{/if}

	{#if showImportModal}
		<SpreadsheetImportModal
			title="Import classes"
			description="Create many classes at once from a spreadsheet. A row that matches an existing course code and section updates that class. Import the instructors first so the instructor email can be linked."
			columns={CLASS_IMPORT_COLUMNS}
			templateName="classes_import_template"
			onImport={importClassRows}
			onImported={() => void Promise.all([loadClasses(true), loadStats(true)])}
			onClose={() => (showImportModal = false)}
		/>
	{/if}
</div>

<style>
	.sac .actgrid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}
	.sac .actgrid .btn {
		gap: 6px;
	}
	.sac .avs {
		display: inline-flex;
		vertical-align: middle;
		margin-right: 4px;
	}
	.sac .avs .av {
		margin-left: -6px;
		box-shadow: 0 0 0 2px var(--card);
		font-size: 11px;
	}
	.sac .avs .av:first-child {
		margin-left: 0;
	}
	.sac .ebar {
		display: block;
		height: 3px;
		border-radius: 2px;
		background: var(--soft);
		margin-top: 6px;
		overflow: hidden;
		max-width: 160px;
	}
	.sac .ebar i {
		display: block;
		height: 100%;
		border-radius: 2px;
		background: var(--pink);
	}
	.sac .ebar.red i {
		background: #dc2626;
	}
	.sac .ebar.amber i {
		background: #d97706;
	}
	.sac .pchip + .pchip {
		margin-top: 6px;
	}
	.sac .rowact .btn {
		min-width: 64px;
	}
	/* Roster dialog: two columns, one on narrow screens. */
	.roster {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px;
		min-width: 0;
	}
	.roster > div {
		min-width: 0;
	}
	.roster .sec {
		margin: 0 0 8px;
		font-size: 16px;
		font-weight: 700;
		color: var(--text);
	}
	.rsearch {
		margin-bottom: 8px;
		width: 100%;
	}
	.rlist {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-height: 46vh;
		overflow-y: auto;
		padding-right: 2px;
	}
	.rlist .pickrow {
		margin: 0;
	}
	.rwho {
		flex: 1;
		min-width: 0;
		text-align: left;
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
		color: inherit;
		display: flex;
		flex-direction: column;
	}
	.rwho b {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.rwho:hover b {
		color: var(--pink);
	}
	.inslist {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-height: 220px;
		overflow-y: auto;
		margin-top: 8px;
	}
	.inslist input[type='checkbox'] {
		width: 16px;
		height: 16px;
		accent-color: var(--pink);
		flex-shrink: 0;
	}
	@media (max-width: 900px) {
		.roster {
			grid-template-columns: 1fr;
		}
		.rlist {
			max-height: none;
		}
	}
	@media (max-width: 599px) {
		.sac .tools {
			gap: 8px;
		}
		.sac .tools .search {
			flex: 1 1 100%;
		}
		.sac .tools select {
			flex: 1 1 calc(50% - 4px);
			min-width: 0;
		}
		.sac .tools > .btn {
			flex: 1 1 100%;
		}
	}
	@media (max-width: 699px) {
		.sac .btn.sm {
			min-height: 36px;
			padding-left: 12px;
			padding-right: 12px;
		}
	}
</style>
