<!--
  Superadmin · Users (approved preview `PAGES.sa_users`).
  One list of everyone who can sign in, split by role in tabs (the Inactive
  tab shows only inactive accounts). Click a person for their details and
  every account action: edit, password reset, deactivate or reactivate, remove.
-->
<script lang="ts">
	import { neutralizeFormula } from '$lib/utils/csv';
	import '$lib/styles/redesign.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { Search, Plus, Upload, Download, ChevronRight, UserPlus, Pencil, KeyRound, UserX, UserCheck, Trash2, Check } from 'lucide-svelte';
	import SpreadsheetImportModal, { type ImportColumn } from '$lib/components/ui/SpreadsheetImportModal.svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import ListFoot from '$lib/components/superadmin/ListFoot.svelte';
	import { importsAPI, type UserImportRow } from '$lib/api/imports';
	import { usersAPI, type UserResponse, type UserRole, type ProfilePhotoUpdatedEvent } from '$lib/api/users';
	import { authApi } from '$lib/api/auth';
	import { toastStore } from '$lib/stores/toast';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';

	type Tab = 'all' | 'student' | 'instructor' | 'custodian' | 'admin' | 'inactive';
	type StatusFilter = 'all' | 'active' | 'inactive' | 'new-this-month';
	type Sort = 'newest' | 'name' | 'last';
	type View = { tab: Tab; searchQuery: string; status: StatusFilter; sort: Sort; page: number };

	const PER = 10;
	const ROLE_LABEL: Record<UserRole, string> = { student: 'Student', instructor: 'Instructor', custodian: 'Custodian', admin: 'Admin', superadmin: 'Superadmin' };
	const ROLE_TONE: Record<UserRole, 'blue' | 'violet' | 'green' | 'amber' | 'pink'> = { student: 'blue', instructor: 'violet', custodian: 'green', admin: 'amber', superadmin: 'pink' };
	const ROLES: UserRole[] = ['student', 'instructor', 'custodian', 'admin', 'superadmin'];
	const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
	const BLOCKS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

	// A link that asks for a role/status view gets exactly that view, not the
	// remembered filters and search layered on top of it.
	const roleParam = page.url.searchParams.get('role');
	const statusParam = page.url.searchParams.get('status');
	const fromLink = !!(roleParam || statusParam);
	const saved: Partial<View> = fromLink ? {} : recallView<View>();

	function tabFromLink(): Tab | undefined {
		if (statusParam === 'inactive') return 'inactive';
		if (roleParam === 'superadmin' || roleParam === 'admin') return 'admin';
		if (roleParam === 'student' || roleParam === 'instructor' || roleParam === 'custodian') return roleParam;
		return undefined;
	}

	let tab = $state<Tab>(tabFromLink() ?? saved.tab ?? 'all');
	let searchQuery = $state(saved.searchQuery ?? '');
	let status = $state<StatusFilter>(statusParam === 'active' || statusParam === 'new-this-month' ? statusParam : (saved.status ?? 'all'));
	let sort = $state<Sort>(saved.sort ?? 'newest');
	let currentPage = $state(saved.page ?? 1);

	rememberView(() => ({ tab, searchQuery, status, sort, page: currentPage }));
	onViewChange(
		() => [tab, searchQuery, status, sort],
		() => (currentPage = 1)
	);

	// ── The directory ───────────────────────────────────────────────────────
	// The whole directory is read once (filters, tabs, counts and the download
	// all work on it). The first render uses the server seed: the first page
	// and the per-role totals, so the page never starts empty.
	const FULL = { limit: 1000 };
	const urlRole = ROLES.find((r) => r === roleParam);
	const seedFull = usersAPI.peekCachedUsers(FULL);
	const seedPage = usersAPI.peekCachedUsers({ role: urlRole, page: 1, limit: 20 });
	const seedTotal = usersAPI.peekCachedUsers({ limit: 1 });

	let all = $state<UserResponse[]>(seedFull?.users ?? []);
	let fullLoaded = $state(!!seedFull && seedFull.users.length >= seedFull.pagination.total);
	let roleCounts = $state<Partial<Record<UserRole, number>>>(seedFull?.roleCounts ?? seedPage?.roleCounts ?? seedTotal?.roleCounts ?? {});
	let loading = $state(!seedFull && !seedPage);
	// First page shown while the whole directory loads (server seed, or a quick read).
	let firstPage = $state(seedPage);

	// Avatars patched in place when someone changes their photo.
	let photoOverrides = $state<Map<string, string | null>>(new Map());

	const source = $derived(fullLoaded ? all : (firstPage?.users ?? all));
	const totalUsers = $derived(Object.values(roleCounts).reduce((a, n) => a + (n ?? 0), 0) || seedTotal?.pagination.total || all.length);

	// One full read at a time (it is large); calls made meanwhile fold into one follow-up read.
	let loadingAll: Promise<void> | null = null;
	let reloadAfter: boolean | null = null;
	function loadAll(forceRefresh = false): Promise<void> {
		if (loadingAll) {
			reloadAfter = (reloadAfter ?? false) || forceRefresh;
			return loadingAll;
		}
		loadingAll = readAll(forceRefresh).finally(() => {
			loadingAll = null;
			if (reloadAfter !== null) {
				const next = reloadAfter;
				reloadAfter = null;
				void loadAll(next);
			}
		});
		return loadingAll;
	}

	async function readAll(forceRefresh: boolean): Promise<void> {
		try {
			let res = await usersAPI.getAll({ ...FULL, forceRefresh });
			if (res.pagination.total > res.users.length) res = await usersAPI.getAll({ limit: res.pagination.total, forceRefresh });
			all = res.users;
			if (res.roleCounts) roleCounts = res.roleCounts;
			fullLoaded = true;
			const ids = new Set(all.map((u) => u.id));
			for (const id of photoOverrides.keys()) if (!ids.has(id)) photoOverrides.delete(id);
			photoOverrides = new Map(photoOverrides);
		} catch (e) {
			if (!fullLoaded) toastStore.error(e instanceof Error ? e.message : 'The users could not be loaded.');
		} finally {
			loading = false;
		}
	}

	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	function scheduleRefresh(): void {
		if (refreshTimer) clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			refreshTimer = null;
			void loadAll(true);
		}, 250);
	}

	async function patchUserPhoto(userId: string): Promise<void> {
		try {
			const fresh = await usersAPI.getById(userId, true);
			photoOverrides = new Map(photoOverrides.set(userId, fresh.profilePhotoUrl ?? null));
		} catch {
			/* the next full read catches up */
		}
	}
	const photoOf = (u: UserResponse) => (photoOverrides.has(u.id) ? (photoOverrides.get(u.id) ?? null) : (u.profilePhotoUrl ?? null));

	async function loadFirstPage(): Promise<void> {
		try {
			const res = await usersAPI.getAll({ role: urlRole, page: 1, limit: 20 });
			if (fullLoaded) return;
			firstPage = res;
			if (res.roleCounts && !Object.keys(roleCounts).length) roleCounts = res.roleCounts;
			loading = false;
		} catch {
			/* the full read reports errors */
		}
	}

	onMount(() => {
		void loadAll(false);
		// The full directory is a large read: show the first page as soon as it lands.
		if (!fullLoaded && !firstPage) void loadFirstPage();
		const unsub = usersAPI.subscribeToChanges(
			(event) => {
				// A (re)connect is not news: a cache-aware read is enough.
				if (event?.reason !== 'change') return void loadAll(false);
				scheduleRefresh();
				// Reconnects wake every subscriber: only announce a real change.
				const msgs: Record<string, string> = { user_created: 'A new user was added', user_updated: 'A user was updated', user_deleted: 'A user was removed' };
				if (event?.reason === 'change') toastStore.info(msgs[event.action] || 'The user list was updated', 'Live update');
			},
			async (event: ProfilePhotoUpdatedEvent) => patchUserPhoto(event.userId)
		);
		const poll = setInterval(() => void loadAll(true), 30_000);
		const onFocus = () => void loadAll(true);
		const onVisible = () => document.visibilityState === 'visible' && void loadAll(true);
		window.addEventListener('focus', onFocus);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			unsub();
			clearInterval(poll);
			if (refreshTimer) clearTimeout(refreshTimer);
			window.removeEventListener('focus', onFocus);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	// ── Counts, tabs, filters ───────────────────────────────────────────────
	const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
	const monthName = monthStart.toLocaleDateString('en-US', { month: 'long', timeZone: 'Asia/Manila' });
	const isNew = (u: UserResponse) => new Date(u.createdAt) >= monthStart;
	const inTab = (u: UserResponse, t: Tab) =>
		t === 'all' ? true : t === 'inactive' ? !u.isActive : t === 'admin' ? u.role === 'admin' || u.role === 'superadmin' : u.role === t;

	const stats = $derived({
		active: all.filter((u) => u.isActive).length,
		inactive: all.filter((u) => !u.isActive).length,
		fresh: all.filter(isNew).length
	});
	const tabCount = (t: Tab): number | string => {
		if (t === 'all') return totalUsers;
		if (t === 'inactive') return fullLoaded ? stats.inactive : '…';
		if (t === 'admin') return (roleCounts.admin ?? 0) + (roleCounts.superadmin ?? 0);
		return roleCounts[t] ?? 0;
	};
	const TABS: [Tab, string][] = [
		['all', 'All users'],
		['student', 'Students'],
		['instructor', 'Instructors'],
		['custodian', 'Custodians'],
		['admin', 'Admins'],
		['inactive', 'Inactive']
	];

	const rows = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const list = source.filter((u) => {
			if (!inTab(u, tab)) return false;
			if (status === 'active' && !u.isActive) return false;
			if (status === 'inactive' && u.isActive) return false;
			if (status === 'new-this-month' && !isNew(u)) return false;
			if (q && !`${u.firstName} ${u.lastName} ${u.email} ${u.studentNumber ?? ''}`.toLowerCase().includes(q)) return false;
			return true;
		});
		const name = (a: UserResponse, b: UserResponse) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
		if (sort === 'name') return list.sort(name);
		if (sort === 'last') return list.sort((a, b) => (b.lastLogin ? new Date(b.lastLogin).getTime() : 0) - (a.lastLogin ? new Date(a.lastLogin).getTime() : 0) || name(a, b));
		return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || name(a, b));
	});
	const pageCount = $derived(Math.max(1, Math.ceil(rows.length / PER)));
	const curPage = $derived(Math.min(currentPage, pageCount));
	const shown = $derived(rows.slice((curPage - 1) * PER, curPage * PER));

	// ── Wording helpers ─────────────────────────────────────────────────────
	const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
	const initialsOf = (u: { firstName: string; lastName: string }) => `${u.firstName?.[0] ?? ''}${u.lastName?.[0] ?? ''}`.toUpperCase();
	const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
	const enrolled = (u: UserResponse) => !u.enrollmentStatus || /^officially enrolled$/i.test(u.enrollmentStatus);
	const enrollText = (u: UserResponse) => (u.enrollmentStatus ? sentence(u.enrollmentStatus) : 'Officially enrolled');
	function lastSeen(d?: string | null): string {
		if (!d) return 'Never';
		const m = Math.floor((Date.now() - new Date(d).getTime()) / 60000);
		if (m < 1) return 'Just now';
		if (m < 60) return `${m}m ago`;
		const h = Math.floor(m / 60);
		if (h < 24) return `${h}h ago`;
		const days = Math.floor(h / 24);
		return days < 8 ? `${days}d ago` : formatDate(d);
	}

	function downloadList(): void {
		const esc = (v: unknown) => `"${neutralizeFormula(String(v ?? '')).replace(/"/g, '""')}"`;
		const head = ['Name', 'Email', 'Role', 'Year level', 'Block', 'Course', 'Enrollment', 'Status', 'Last signed in', 'Joined'];
		const lines = rows.map((u) =>
			[fullName(u), u.email, ROLE_LABEL[u.role], u.yearLevel, u.block, u.program, u.role === 'student' ? enrollText(u) : '', u.isActive ? 'Active' : 'Inactive', u.lastLogin ? formatDateTime(u.lastLogin) : 'Never', formatDate(u.createdAt)]
				.map(esc)
				.join(',')
		);
		const blob = new Blob(['﻿' + [head.map(esc).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `users-${tab}-${new Date().toLocaleDateString('en-CA')}.csv`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	}

	// ── Details panel ───────────────────────────────────────────────────────
	let panelId = $state<string | null>(null);
	let panelOpen = $state(false);
	const panelUser = $derived(panelId ? (all.find((u) => u.id === panelId) ?? source.find((u) => u.id === panelId) ?? null) : null);
	function openPanel(u: UserResponse): void {
		panelId = u.id;
		panelOpen = true;
	}

	// ── Add user ────────────────────────────────────────────────────────────
	let showCreate = $state(false);
	const EMPTY_CREATE = { firstName: '', lastName: '', email: '', password: '', role: 'student' as UserRole, yearLevel: '', block: '' };
	let createForm = $state({ ...EMPTY_CREATE });
	let createErrors = $state<Record<string, string>>({});
	let createLoading = $state(false);

	function validateCreate(): boolean {
		const errs: Record<string, string> = {};
		if (!createForm.firstName.trim()) errs.firstName = 'Enter the first name.';
		if (!createForm.lastName.trim()) errs.lastName = 'Enter the last name.';
		if (!createForm.email.trim()) errs.email = 'Enter the email address.';
		else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(createForm.email)) errs.email = 'This email address does not look right.';
		if (!createForm.password) errs.password = 'Choose a temporary password.';
		else if (createForm.password.length < 8) errs.password = 'Use at least 8 characters.';
		if (!createForm.role) errs.role = 'Choose a role.';
		if (createForm.role === 'student' && !createForm.yearLevel) errs.yearLevel = 'Students need a year level.';
		if (createForm.role === 'student' && !createForm.block) errs.block = 'Students need a block.';
		createErrors = errs;
		return Object.keys(errs).length === 0;
	}

	async function handleCreateUser(): Promise<void> {
		if (!validateCreate()) return;
		createLoading = true;
		try {
			await usersAPI.create({
				firstName: createForm.firstName.trim(),
				lastName: createForm.lastName.trim(),
				email: createForm.email.trim().toLowerCase(),
				password: createForm.password,
				role: createForm.role,
				yearLevel: createForm.role === 'student' ? createForm.yearLevel : undefined,
				block: createForm.role === 'student' ? createForm.block : undefined
			});
			toastStore.success(`${createForm.firstName} ${createForm.lastName} can sign in now.`, 'User added');
			createForm = { ...EMPTY_CREATE };
			createErrors = {};
			showCreate = false;
			await loadAll(true);
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'The user could not be added.', 'Not added');
		} finally {
			createLoading = false;
		}
	}

	// ── Edit user ───────────────────────────────────────────────────────────
	let editUser = $state<UserResponse | null>(null);
	let editForm = $state({ firstName: '', lastName: '', role: 'student' as UserRole, yearLevel: '', block: '', isActive: true });
	let editLoading = $state(false);

	function openEdit(u: UserResponse): void {
		editUser = u;
		editForm = { firstName: u.firstName, lastName: u.lastName, role: u.role, yearLevel: u.yearLevel || '', block: u.block || '', isActive: u.isActive };
	}

	async function handleEditUser(): Promise<void> {
		if (!editUser) return;
		editLoading = true;
		try {
			await usersAPI.update(editUser.id, {
				firstName: editForm.firstName.trim(),
				lastName: editForm.lastName.trim(),
				role: editForm.role,
				isActive: editForm.isActive,
				yearLevel: editForm.role === 'student' ? editForm.yearLevel : undefined,
				block: editForm.role === 'student' ? editForm.block : undefined
			});
			toastStore.success('The changes were saved.', 'Saved');
			editUser = null;
			await loadAll(true);
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'The changes could not be saved.', 'Not saved');
		} finally {
			editLoading = false;
		}
	}

	// ── Account actions (confirmed in a small dialog) ──────────────────────
	type Confirm = { kind: 'reset' | 'deactivate' | 'reactivate' | 'remove'; user: UserResponse };
	let confirm = $state<Confirm | null>(null);
	let confirmBusy = $state(false);

	const CONFIRM_COPY = {
		reset: (u: UserResponse) => ({ title: 'Send a password reset link?', text: `An email goes to ${u.email} with a link to choose a new password.`, ok: 'Send reset link' }),
		deactivate: (u: UserResponse) => ({ title: 'Deactivate this account?', text: `${fullName(u)} is signed out and cannot sign in until you reactivate the account. Nothing is deleted.`, ok: 'Deactivate' }),
		reactivate: (u: UserResponse) => ({ title: 'Reactivate this account?', text: `${fullName(u)} can sign in again.`, ok: 'Reactivate' }),
		remove: (u: UserResponse) => ({
			title: `Remove ${fullName(u)} for good?`,
			text: 'The account and its sign-in are deleted. This cannot be undone. An account with requests, equipment or history cannot be removed; deactivate it instead.',
			ok: 'Remove permanently'
		})
	};

	async function runConfirm(): Promise<void> {
		if (!confirm) return;
		const { kind, user } = confirm;
		confirmBusy = true;
		try {
			if (kind === 'reset') {
				await authApi.forgotPassword(user.email);
				toastStore.success(`A reset link was sent to ${user.email}.`, 'Reset link sent');
			} else if (kind === 'remove') {
				await usersAPI.delete(user.id);
				toastStore.success(`${fullName(user)} was removed.`, 'User removed');
				panelOpen = false;
			} else {
				await usersAPI.update(user.id, { isActive: kind === 'reactivate' });
				toastStore.success(`${fullName(user)} was ${kind === 'reactivate' ? 'reactivated' : 'deactivated'}.`);
			}
			confirm = null;
			if (kind !== 'reset') await loadAll(true);
		} catch (e) {
			toastStore.error(e instanceof Error ? e.message : 'That did not work. Try again.');
		} finally {
			confirmBusy = false;
		}
	}

	// ── Import students / instructors ───────────────────────────────────────
	let importRole = $state<'student' | 'instructor' | null>(null);
	let temporaryPassword = $state('');
	const NAME_COLUMNS: ImportColumn[] = [
		{ key: 'firstName', label: 'First Name', required: true, example: 'Juan', aliases: ['Given Name'] },
		{ key: 'lastName', label: 'Last Name', required: true, example: 'Dela Cruz', aliases: ['Surname', 'Family Name'] },
		{ key: 'email', label: 'Email', required: true, type: 'email', example: 'juan.delacruz@gordoncollege.edu.ph', aliases: ['Email Address'] }
	];
	const STUDENT_IMPORT_COLUMNS: ImportColumn[] = [
		...NAME_COLUMNS,
		{ key: 'yearLevel', label: 'Year Level', required: true, example: '2nd Year', aliases: ['Year'] },
		{ key: 'block', label: 'Block', required: true, example: 'A', aliases: ['Block Section'] },
		{ key: 'courseCode', label: 'Course Code', example: 'HM-201', aliases: ['Class'] },
		{ key: 'section', label: 'Section', example: 'BSHM 2A', aliases: ['Class Section'] }
	];

	async function importUserRows(rowsIn: Record<string, string | number | undefined>[]): Promise<string> {
		const role = importRole!;
		const r = await importsAPI.users(role, rowsIn as unknown as UserImportRow[], temporaryPassword);
		const noun = role === 'student' ? 'student' : 'instructor';
		return `${r.imported} ${noun} account${r.imported === 1 ? '' : 's'} created${r.enrolled ? `, ${r.enrolled} enrolled into a class` : ''}. They sign in with the temporary password you set.`;
	}
</script>

<svelte:head>
	<title>Users - Superadmin</title>
</svelte:head>

{#snippet avatar(u: UserResponse, cls: string)}
	<span class="av {cls}">{#if photoOf(u)}<img src={photoOf(u)} alt="" onerror={() => (photoOverrides = new Map(photoOverrides.set(u.id, null)))} />{:else}{initialsOf(u)}{/if}</span>
{/snippet}

{#snippet roleBadge(r: UserRole)}<span class="badge t-{ROLE_TONE[r]}">{ROLE_LABEL[r]}</span>{/snippet}

{#snippet statusBadge(active: boolean)}<span class="badge {active ? 't-green' : 't-gray'}">{active ? 'Active' : 'Inactive'}</span>{/snippet}

<div class="rd w-full min-w-0 sau">
	<div class="top">
		<div>
			<h1>Users</h1>
			<p class="sub">Everyone who can sign in, and what they are allowed to do.</p>
		</div>
		<div class="acts">
			<button type="button" class="btn" title="Create many student accounts from a spreadsheet" onclick={() => (importRole = 'student')}><Upload size={16} />Import students</button>
			<button type="button" class="btn" title="Create many instructor accounts from a spreadsheet" onclick={() => (importRole = 'instructor')}><Upload size={16} />Import instructors</button>
			<button type="button" class="btn primary" onclick={() => ((createErrors = {}), (showCreate = true))}><Plus size={16} />Add user</button>
		</div>
	</div>

	<div class="mbar">
		<button type="button" class="stat" onclick={() => ((tab = 'all'), (status = 'all'))}>
			<p class="ml">Total users</p>
			<p class="mv">{loading ? '—' : totalUsers.toLocaleString()}</p>
			<p class="mh">all roles together</p>
		</button>
		<button type="button" class="stat" onclick={() => ((tab = 'all'), (status = 'active'))}>
			<p class="ml"><span class="dot d-green"></span>Active accounts</p>
			<p class="mv">{fullLoaded ? stats.active.toLocaleString() : '—'}</p>
			<p class="mh">{fullLoaded && all.length ? `${Math.round((stats.active / all.length) * 100)}% of all accounts` : 'can sign in'}</p>
		</button>
		<button type="button" class="stat" onclick={() => ((tab = 'inactive'), (status = 'all'))}>
			<p class="ml"><span class="dot d-amber"></span>Inactive accounts</p>
			<p class="mv">{fullLoaded ? stats.inactive.toLocaleString() : '—'}</p>
			<p class="mh">cannot sign in</p>
		</button>
		<button type="button" class="stat" onclick={() => ((tab = 'all'), (status = 'new-this-month'))}>
			<p class="ml">New this month</p>
			<p class="mv">{fullLoaded ? stats.fresh.toLocaleString() : '—'}</p>
			<p class="mh">joined in {monthName}</p>
		</button>
	</div>

	<div class="tabs" role="tablist" aria-label="Users by role">
		{#each TABS as [id, label] (id)}
			<button type="button" role="tab" class={tab === id ? 'on' : ''} aria-selected={tab === id} onclick={() => (tab = id)}>{label}<span class="n">{tabCount(id)}</span></button>
		{/each}
	</div>

	<div class="tools">
		<label class="search">
			<Search size={16} />
			<input type="search" placeholder="Search by name or email" bind:value={searchQuery} aria-label="Search users by name or email" />
		</label>
		<select aria-label="Status" bind:value={status}>
			<option value="all">Any status</option>
			<option value="active">Active</option>
			<option value="inactive">Inactive</option>
			<option value="new-this-month">New this month</option>
		</select>
		<select aria-label="Sort" bind:value={sort}>
			<option value="newest">Newest first</option>
			<option value="name">Name (A–Z)</option>
			<option value="last">Last signed in</option>
		</select>
		<button type="button" class="btn" title="Download this list as a spreadsheet" onclick={downloadList} disabled={!rows.length}><Download size={16} />Download</button>
	</div>

	{#if loading && !source.length}
		<div class="tw"><p class="empty">Loading the users…</p></div>
	{:else if !rows.length}
		<div class="tw"><p class="empty">{searchQuery ? `No one matches “${searchQuery}”. Try another name or email.` : 'No one matches. Try another name or email.'}</p></div>
	{:else}
		<div class="tw">
			<table>
				<colgroup><col style="width:32%" /><col style="width:13%" /><col style="width:22%" /><col style="width:14%" /><col style="width:11%" /><col style="width:90px" /><col style="width:36px" /></colgroup>
				<thead><tr><th>Person</th><th>Role</th><th>Class</th><th>Last signed in</th><th>Status</th><th></th><th></th></tr></thead>
				<tbody>
					{#each shown as u (u.id)}
						<tr class="r {panelOpen && panelId === u.id ? 'sel' : ''}" tabindex="0" onclick={() => openPanel(u)} onkeydown={(e) => e.key === 'Enter' && openPanel(u)}>
							<td data-l="Person">
								<div class="who">
									{@render avatar(u, 'sm')}
									<div><span class="b">{fullName(u)}</span><span class="s">{u.email}</span></div>
								</div>
							</td>
							<td data-l="Role">{@render roleBadge(u.role)}</td>
							<td data-l="Class">
								{#if u.role === 'student' && (u.yearLevel || u.block)}
									<span class="b">{u.yearLevel ?? '—'}{u.block ? ` · Block ${u.block}` : ''}</span>
									<span class="s {enrolled(u) ? '' : 'c-amber'}">{u.program ?? 'BSHM'} · {enrollText(u)}</span>
								{:else}
									<span class="s">—</span>
								{/if}
							</td>
							<td data-l="Last signed in">{lastSeen(u.lastLogin)}</td>
							<td data-l="Status">{@render statusBadge(u.isActive)}</td>
							<td class="rowact"><button type="button" class="btn sm" onclick={(e) => (e.stopPropagation(), openEdit(u))}>Edit</button></td>
							<td class="chev"><ChevronRight size={16} /></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<ListFoot page={curPage} total={rows.length} per={PER} note={fullLoaded ? 'click a row for the full details' : 'loading everyone…'} onpage={(p) => (currentPage = p)} />
		</div>
	{/if}

	<!-- ── Person details ──────────────────────────────────────────────── -->
	{#if panelUser}
		{@const u = panelUser}
		<SidePanel open={panelOpen} title={fullName(u)} tone={ROLE_TONE[u.role]} onclose={() => (panelOpen = false)}>
			{#snippet media()}{@render avatar(u, 'lg')}{/snippet}
			{#snippet subtitle()}{u.email}{/snippet}
			{#snippet badges()}{@render roleBadge(u.role)}{/snippet}
			<section>
				<h4>Account</h4>
				<dl class="pfacts">
					<div><dt>Role</dt><dd>{ROLE_LABEL[u.role]}</dd></div>
					<div><dt>Status</dt><dd>{@render statusBadge(u.isActive)}</dd></div>
					<div><dt>Last signed in</dt><dd>{lastSeen(u.lastLogin)}</dd></div>
					<div><dt>Joined</dt><dd>{formatDate(u.createdAt)}</dd></div>
				</dl>
			</section>
			{#if u.role === 'student'}
				<section>
					<h4>Class</h4>
					<dl class="pfacts">
						<div><dt>Year level</dt><dd>{u.yearLevel || '—'}</dd></div>
						<div><dt>Block</dt><dd>{u.block || '—'}</dd></div>
						<div><dt>Course</dt><dd>{u.program || 'BSHM'}</dd></div>
						<div><dt>Enrollment</dt><dd class={enrolled(u) ? '' : 'c-amber'}>{enrollText(u)}</dd></div>
					</dl>
				</section>
			{/if}
			<section>
				<h4>More actions</h4>
				<div class="actgrid">
					<button type="button" class="btn sm" onclick={() => (confirm = { kind: 'reset', user: u })}>Send password reset</button>
					<button type="button" class="btn sm" onclick={() => (confirm = { kind: u.isActive ? 'deactivate' : 'reactivate', user: u })}>
						{u.isActive ? 'Deactivate account' : 'Reactivate account'}
					</button>
					<button type="button" class="btn sm danger" onclick={() => (confirm = { kind: 'remove', user: u })}>Remove user</button>
				</div>
			</section>
			{#snippet footer()}
				<button type="button" class="btn primary" onclick={() => openEdit(u)}>Edit user</button>
			{/snippet}
		</SidePanel>
	{/if}

	<!-- ── Add a user ──────────────────────────────────────────────────── -->
	<Dialog open={showCreate} title="Add a user" subtitle="They can sign in right away with the password you set, and must change it on first sign-in." busy={createLoading} onclose={() => (showCreate = false)}>
		{#snippet icon()}<UserPlus size={22} />{/snippet}
		<label class="fld"><span>First name</span><input type="text" bind:value={createForm.firstName} placeholder="Juan" />{#if createErrors.firstName}<small class="err">{createErrors.firstName}</small>{/if}</label>
		<label class="fld"><span>Last name</span><input type="text" bind:value={createForm.lastName} placeholder="dela Cruz" />{#if createErrors.lastName}<small class="err">{createErrors.lastName}</small>{/if}</label>
		<label class="fld full">
			<span>Email</span><input type="email" bind:value={createForm.email} placeholder="name@gordoncollege.edu.ph" />
			{#if createErrors.email}<small class="err">{createErrors.email}</small>{:else}<small>Students use their school email.</small>{/if}
		</label>
		<label class="fld"><span>Temporary password</span><input type="password" bind:value={createForm.password} placeholder="At least 8 characters" autocomplete="new-password" />{#if createErrors.password}<small class="err">{createErrors.password}</small>{/if}</label>
		<label class="fld">
			<span>Role</span>
			<select bind:value={createForm.role}>{#each ROLES as r (r)}<option value={r}>{ROLE_LABEL[r]}</option>{/each}</select>
			{#if createErrors.role}<small class="err">{createErrors.role}</small>{/if}
		</label>
		<label class="fld">
			<span>Year level</span>
			<select bind:value={createForm.yearLevel} disabled={createForm.role !== 'student'}><option value="">Choose a year</option>{#each YEARS as y (y)}<option>{y}</option>{/each}</select>
			{#if createErrors.yearLevel}<small class="err">{createErrors.yearLevel}</small>{:else}<small>Students only</small>{/if}
		</label>
		<label class="fld">
			<span>Block</span>
			<select bind:value={createForm.block} disabled={createForm.role !== 'student'}><option value="">Choose a block</option>{#each BLOCKS as b (b)}<option>{b}</option>{/each}</select>
			{#if createErrors.block}<small class="err">{createErrors.block}</small>{:else}<small>Students only</small>{/if}
		</label>
		{#snippet footer()}
			<button type="button" class="btn" onclick={() => (showCreate = false)} disabled={createLoading}>Cancel</button>
			<button type="button" class="btn primary" onclick={handleCreateUser} disabled={createLoading}><Check size={15} />{createLoading ? 'Adding…' : 'Add user'}</button>
		{/snippet}
	</Dialog>

	<!-- ── Edit a user ─────────────────────────────────────────────────── -->
	<Dialog open={!!editUser} title="Edit user" subtitle={editUser?.email} busy={editLoading} onclose={() => (editUser = null)}>
		{#snippet icon()}<Pencil size={22} />{/snippet}
		<label class="fld"><span>First name</span><input type="text" bind:value={editForm.firstName} /></label>
		<label class="fld"><span>Last name</span><input type="text" bind:value={editForm.lastName} /></label>
		<label class="fld"><span>Role</span><select bind:value={editForm.role}>{#each ROLES as r (r)}<option value={r}>{ROLE_LABEL[r]}</option>{/each}</select></label>
		{#if editForm.role === 'student'}
			<label class="fld"><span>Year level</span><select bind:value={editForm.yearLevel}><option value="">Choose a year</option>{#each YEARS as y (y)}<option>{y}</option>{/each}</select></label>
			<label class="fld"><span>Block</span><select bind:value={editForm.block}><option value="">Choose a block</option>{#each BLOCKS as b (b)}<option>{b}</option>{/each}</select></label>
		{/if}
		<div class="setrow" style="grid-column:1/-1">
			<div><b>Can sign in</b><small>Turn off to block this account without deleting it</small></div>
			<button type="button" class="tog {editForm.isActive ? 'on' : ''}" role="switch" aria-checked={editForm.isActive} aria-label="Can sign in" onclick={() => (editForm.isActive = !editForm.isActive)}></button>
		</div>
		{#snippet footer()}
			<button type="button" class="btn" onclick={() => (editUser = null)} disabled={editLoading}>Cancel</button>
			<button type="button" class="btn primary" onclick={handleEditUser} disabled={editLoading}><Check size={15} />{editLoading ? 'Saving…' : 'Save changes'}</button>
		{/snippet}
	</Dialog>

	<!-- ── Confirm an account action ───────────────────────────────────── -->
	{#if confirm}
		{@const c = CONFIRM_COPY[confirm.kind](confirm.user)}
		{@const bad = confirm.kind === 'remove' || confirm.kind === 'deactivate'}
		<Dialog open={!!confirm} size="sm" title={c.title} tone="pink" busy={confirmBusy} onclose={() => (confirm = null)}>
			{#snippet icon()}
				{#if confirm?.kind === 'reset'}<KeyRound size={22} />{:else if confirm?.kind === 'deactivate'}<UserX size={22} />{:else if confirm?.kind === 'reactivate'}<UserCheck size={22} />{:else}<Trash2 size={22} />{/if}
			{/snippet}
			<p class="pnote" style="margin:0">{c.text}</p>
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (confirm = null)} disabled={confirmBusy}>Cancel</button>
				<button type="button" class="btn {bad ? 'danger' : 'primary'}" onclick={runConfirm} disabled={confirmBusy}>
					{#if confirm?.kind === 'remove'}<Trash2 size={15} />{:else if confirm?.kind === 'deactivate'}<UserX size={15} />{:else}<Check size={15} />{/if}{confirmBusy ? 'Working…' : c.ok}
				</button>
			{/snippet}
		</Dialog>
	{/if}

	<!-- ── Import students / instructors ───────────────────────────────── -->
	{#if importRole}
		{#snippet passwordField()}
			<label class="fld">
				<span>Temporary password</span>
				<input type="text" bind:value={temporaryPassword} autocomplete="off" placeholder="At least 8 characters" />
				<small>Every imported account starts on this password.</small>
			</label>
		{/snippet}
		<SpreadsheetImportModal
			title={importRole === 'student' ? 'Import students' : 'Import instructors'}
			description={importRole === 'student'
				? 'Create many student accounts at once from a spreadsheet. Add a course code and section to put a student in that class.'
				: 'Create many instructor accounts at once from a spreadsheet. Import instructors before the classes that name them.'}
			columns={importRole === 'student' ? STUDENT_IMPORT_COLUMNS : NAME_COLUMNS}
			templateName={importRole === 'student' ? 'students_import_template' : 'instructors_import_template'}
			extra={passwordField}
			ready={temporaryPassword.trim().length >= 8}
			onImport={importUserRows}
			onImported={() => void loadAll(true)}
			onClose={() => (importRole = null)}
		/>
	{/if}
</div>

<style>
	.sau .actgrid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}
	.sau .actgrid .btn {
		gap: 6px;
	}
	.sau .rowact .btn {
		min-width: 56px;
	}
	@media (max-width: 599px) {
		.sau .tools {
			gap: 8px;
		}
		.sau .tools .search {
			flex: 1 1 100%;
		}
		.sau .tools select {
			flex: 1 1 calc(50% - 4px);
			min-width: 0;
		}
		.sau .tools > .btn {
			flex: 1 1 100%;
		}
		.sau .top .acts .btn {
			flex: 0 1 auto;
		}
	}
	@media (max-width: 699px) {
		.sau .btn.sm {
			min-height: 36px;
			padding-left: 12px;
			padding-right: 12px;
		}
	}
</style>
