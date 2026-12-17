<!--
  Security (preview PAGES.sa_security in more-preview/a_superadmin.js):
  four numbers, then one tab per job: who is signed in now, failed sign-ins,
  and the sign-in rules with blocked addresses. The risk number opens the
  last security check. Signing someone out and clearing the failed sign-ins
  ask first in a dialog (preview sa_kick, sa_clearfail).
-->
<script lang="ts">
	import '$lib/styles/redesign.css';
	import { onMount } from 'svelte';
	import { Shield, Search, Download, ChevronLeft, ChevronRight, Trash2, Plus, LogOut, TriangleAlert, FileText, Check } from 'lucide-svelte';
	import { usersAPI, type UserResponse } from '$lib/api/users';
	import { seeded } from '$lib/ssr/pageSeed';
	import { toastStore } from '$lib/stores/toast';
	import { recallView, rememberView } from '$lib/stores/viewMemory.svelte';
	import { describeUserAgent } from '$lib/utils/userAgent';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { downloadCsv } from '$lib/utils/csv';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';

	type Tab = 'sessions' | 'failed-logins' | 'access-control';
	const saved = recallView<{ activeTab: Tab; searchQuery: string; sessPage: number; failPage: number }>();

	// ─── Tab state ────────────────────────────────────────────────────────────────
	let activeTab = $state<Tab>(saved.activeTab ?? 'sessions');

	// First render (server and hydration): start from the cache or the server
	// seed for the reads onMount makes, so the page renders with data.
	const initialUsers = usersAPI.peekCachedUsers({ limit: 500 });
	const initialFailedLogins = seeded<any>('/api/security/failed-logins');
	const initialSettings = seeded<any>('/api/security/settings');
	const initialSessions = seeded<{ sessions: SessionInfo[] }>('/api/security/sessions');
	const initialAudit = seeded<{ report: AuditReport | null }>('/api/security/audit');

	// ─── UI state ─────────────────────────────────────────────────────────────────
	let searchQuery = $state(saved.searchQuery ?? '');
	let sessPage = $state(saved.sessPage ?? 1);
	let failPage = $state(saved.failPage ?? 1);
	let loading = $state(!initialUsers);
	const PER = 10;

	rememberView(() => ({ activeTab, searchQuery, sessPage, failPage }));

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

	// ─── Security check ("Run security check") ───────────────────────────────────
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

	const RISK = {
		high: { label: 'High', dot: 'd-red', color: '#dc2626' },
		medium: { label: 'Medium', dot: 'd-amber', color: '#d97706' },
		low: { label: 'Low', dot: 'd-green', color: '#059669' }
	} as const;
	const SEVERITY_TONE = { high: 't-red', medium: 't-amber', low: 't-gray' } as const;

	/** The last saved security check (read only; running one is runAudit). */
	async function loadLastAudit() {
		try {
			const res = await fetch('/api/security/audit', { credentials: 'include' });
			if (!res.ok) return;
			const data = await res.json().catch(() => null);
			if (data?.report && !auditReport) auditReport = data.report;
		} catch {
			// Keep "Not checked"; the button still runs a check.
		}
	}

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
				toastStore.error(data.error || 'The security check could not run.');
				return;
			}
			auditReport = data.report;
			showPassed = false;
			showAudit = true;
			const issues = auditFindings.length;
			toastStore.success(issues ? `Security check done: ${issues} ${issues === 1 ? 'tip' : 'tips'} to look at.` : 'Security check done: nothing to fix.');
		} catch (err: any) {
			toastStore.error(err.message || 'The security check could not run.');
		} finally {
			runningAudit = false;
		}
	}

	// ─── Failed sign-ins ──────────────────────────────────────────────────────────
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

	// ─── Sign-in rules / blocked addresses ────────────────────────────────────────
	let blockedIPs = $state<string[]>(initialSettings?.blockedIPs ?? []);
	let require2FA = $state<boolean>(initialSettings?.require2FA ?? false);
	let sessionTimeout = $state(String(initialSettings?.sessionTimeoutMinutes ?? 30));
	let newIPInput = $state('');
	let addIPError = $state('');
	let savingSettings = $state(false);
	let loadingSettings = $state(false);

	// ─── Derived ──────────────────────────────────────────────────────────────────
	// Users with a live session (signed in, not ended, not timed out).
	let activeUsers = $derived(
		allUsers
			.filter((u) => sessionsByUser.has(u.id))
			.sort((a, b) => (sessionsByUser.get(b.id)?.lastActivityAt ?? '').localeCompare(sessionsByUser.get(a.id)?.lastActivityAt ?? ''))
	);

	let filteredSessions = $derived(
		activeUsers.filter((u) => {
			if (!searchQuery) return true;
			const q = searchQuery.toLowerCase();
			return (
				u.firstName?.toLowerCase().includes(q) ||
				u.lastName?.toLowerCase().includes(q) ||
				`${u.firstName ?? ''} ${u.lastName ?? ''}`.toLowerCase().includes(q) ||
				u.email?.toLowerCase().includes(q) ||
				u.role?.toLowerCase().includes(q)
			);
		})
	);

	const sessPages = $derived(Math.max(1, Math.ceil(filteredSessions.length / PER)));
	const sessShown = $derived(filteredSessions.slice((sessPage - 1) * PER, sessPage * PER));
	const failPages = $derived(Math.max(1, Math.ceil(failedLogins.length / PER)));
	const failShown = $derived(failedLogins.slice((failPage - 1) * PER, failPage * PER));
	$effect(() => {
		if (sessPage > sessPages) sessPage = sessPages;
		if (failPage > failPages) failPage = failPages;
	});
	/** How many failed sign-ins came from each address. */
	const triesByIp = $derived(
		failedLogins.reduce((m, f) => m.set(f.ip, (m.get(f.ip) ?? 0) + 1), new Map<string, number>())
	);

	// ─── Lifecycle ────────────────────────────────────────────────────────────────
	let _pollInterval: ReturnType<typeof setInterval> | null = null;

	onMount(() => {
		// Already showing server/cached users: refresh without the placeholder.
		void loadUsers(!!initialUsers);
		void loadFailedLogins();
		void loadSettings();
		void loadSessions();
		// No server-rendered report (e.g. the seed timed out): read the last one.
		if (!auditReport) void loadLastAudit();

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
	/** `background` keeps the list on screen while it is re-read. */
	async function loadUsers(background = false) {
		if (!background) loading = true;
		try {
			const res = await usersAPI.getAll({ limit: 500, forceRefresh: true });
			allUsers = res.users;
		} catch (err: any) {
			toastStore.error(err.message || 'Could not load the people list.');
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
				toastStore.success('Sign-in rules saved.');
			} else {
				toastStore.error('Could not save the sign-in rules.');
			}
		} catch (err: any) {
			toastStore.error(err.message || 'Could not save the sign-in rules.');
		} finally {
			savingSettings = false;
		}
	}

	function addIP() {
		addIPError = '';
		const ipRegex = /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/;
		if (!ipRegex.test(newIPInput.trim())) {
			addIPError = 'Type an address like 192.168.1.1, or a range like 10.0.0.0/24.';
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
			toastStore.success(`${ip} is blocked.`);
		} else {
			toastStore.info(`${ip} is already blocked.`);
		}
	}

	// ─── Sign someone out (preview sa_kick) ──────────────────────────────────────
	let kickFor = $state<UserResponse | null>(null);
	let kicking = $state(false);

	/** Ends every session of the user on every device (they must sign in again). */
	async function forceLogout() {
		const u = kickFor;
		if (!u) return;
		const name = fullName(u);
		kicking = true;
		try {
			const res = await fetch(`/api/security/sessions/${encodeURIComponent(u.id)}/revoke`, {
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: '{}'
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				toastStore.error(data.error || 'Could not sign this person out.');
				return;
			}
			const next = new Map(sessionsByUser);
			next.delete(u.id);
			sessionsByUser = next;
			kickFor = null;
			if (openSession?.id === u.id) openSession = null;
			toastStore.success(`${name} is signed out on every device.`);
		} catch (err: any) {
			toastStore.error(err.message || 'Could not sign this person out.');
		} finally {
			kicking = false;
		}
	}

	// ─── Clear failed sign-ins (preview sa_clearfail) ────────────────────────────
	let clearOpen = $state(false);
	let clearing = $state(false);

	async function clearFailedLogins() {
		clearing = true;
		try {
			const res = await fetch('/api/security/failed-logins', {
				method: 'DELETE',
				credentials: 'include'
			});
			if (res.ok) {
				failedLogins = [];
				clearOpen = false;
				toastStore.success('Failed sign-ins cleared.');
			} else {
				toastStore.error('Could not clear the records.');
			}
		} catch (err: any) {
			toastStore.error(err.message || 'Could not clear the records.');
		} finally {
			clearing = false;
		}
	}

	// ─── Panels ───────────────────────────────────────────────────────────────────
	let openSession = $state<UserResponse | null>(null);
	let openFail = $state<FailedLogin | null>(null);

	// ─── Wording helpers ─────────────────────────────────────────────────────────
	const ROLE_TEXT: Record<string, string> = { superadmin: 'Superadmin', admin: 'Admin', custodian: 'Custodian', instructor: 'Instructor', student: 'Student' };
	const roleText = (r?: string) => (r ? (ROLE_TEXT[r] ?? r.charAt(0).toUpperCase() + r.slice(1)) : '—');
	const fullName = (u: UserResponse) => `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email;
	const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
	const deviceOf = (userId: string) => describeUserAgent(sessionsByUser.get(userId)?.userAgent)?.label ?? 'Unknown device';

	function timeAgo(dateString: string | undefined): string {
		if (!dateString) return '—';
		const diff = (Date.now() - new Date(dateString).getTime()) / 1000;
		if (diff < 60) return 'Just now';
		if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
		if (diff < 86400) {
			const h = Math.round(diff / 3600);
			return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
		}
		const d = Math.round(diff / 86400);
		return d === 1 ? 'Yesterday' : `${d} days ago`;
	}
	const timeOf = (iso: string) => formatDateTime(iso).split(' · ')[1] ?? '';

	const REASON: Record<string, [string, string]> = {
		invalid_password: ['Wrong password', 't-amber'],
		invalid_credentials: ['Wrong password', 't-amber'],
		user_not_found: ['Unknown user', 't-gray'],
		too_many_attempts: ['Too many tries', 't-red'],
		account_disabled: ['Account disabled', 't-red'],
		expired_token: ['Sign-in expired', 't-gray']
	};
	const reasonText = (r: string) => REASON[r]?.[0] ?? r.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
	const reasonTone = (r: string) => REASON[r]?.[1] ?? 't-gray';

	/** Page numbers to show; 0 stands for a gap. */
	function pageList(cur: number, total: number): number[] {
		if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
		const out: number[] = [1];
		if (cur > 3) out.push(0);
		for (let p = Math.max(2, cur - 1); p <= Math.min(total - 1, cur + 1); p++) out.push(p);
		if (cur < total - 2) out.push(0);
		out.push(total);
		return out;
	}

	function setTab(t: Tab) {
		activeTab = t;
	}

	/** Downloads the list this tab shows. */
	function downloadList() {
		const stamp = new Date().toISOString().slice(0, 10);
		if (activeTab === 'sessions') {
			if (!filteredSessions.length) return toastStore.info('Nobody to download with this search.', 'Download');
			downloadCsv(
				`chtm-signed-in-${stamp}.csv`,
				['Person', 'Email', 'Role', 'Device', 'IP address', 'Signed in', 'Last active'],
				filteredSessions.map((u) => {
					const s = sessionsByUser.get(u.id);
					return [fullName(u), u.email, roleText(u.role), deviceOf(u.id), s?.ipAddress ?? '', formatDateTime(s?.signedInAt), formatDateTime(s?.lastActivityAt)];
				})
			);
		} else {
			if (!failedLogins.length) return toastStore.info('There are no failed sign-ins to download.', 'Download');
			downloadCsv(
				`chtm-failed-sign-ins-${stamp}.csv`,
				['When', 'Email tried', 'IP address', 'Reason', 'Blocked'],
				failedLogins.map((f) => [formatDateTime(f.timestamp), f.attemptedUser, f.ip, reasonText(f.reason), blockedIPs.includes(f.ip) ? 'Yes' : 'No'])
			);
		}
	}

	const risk = $derived(auditReport ? RISK[auditReport.riskLevel] : null);
</script>

<svelte:head>
	<title>Security | CHTM Cooks Superadmin</title>
</svelte:head>

{#snippet pager(cur: number, total: number, go: (p: number) => void)}
	{#if total > 1}
		<span class="pages">
			<button type="button" disabled={cur < 2} aria-label="Previous page" onclick={() => go(cur - 1)}><ChevronLeft size={14} /></button>
			{#each pageList(cur, total) as p, i (i)}
				{#if p === 0}<span class="gap">…</span>{:else}<button type="button" class={p === cur ? 'on' : ''} onclick={() => go(p)}>{p}</button>{/if}
			{/each}
			<button type="button" disabled={cur >= total} aria-label="Next page" onclick={() => go(cur + 1)}><ChevronRight size={14} /></button>
		</span>
	{/if}
{/snippet}

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Security</h1>
			<p class="sub">Who is signed in, failed sign-ins and the rules for signing in.</p>
		</div>
		<div class="acts">
			<button type="button" class="btn primary" onclick={runAudit} disabled={runningAudit} title="Check accounts and settings for risks">
				<Shield size={16} />{runningAudit ? 'Checking…' : 'Run security check'}
			</button>
		</div>
	</div>

	<div class="mbar">
		<button type="button" class="stat" onclick={() => setTab('sessions')}>
			<p class="ml">{#if activeUsers.length}<span class="dot d-green"></span>{/if}Signed in now</p>
			<p class="mv">{loading && !activeUsers.length ? '—' : activeUsers.length}</p>
			<p class="mh">active sessions</p>
		</button>
		<button type="button" class="stat" onclick={() => setTab('failed-logins')}>
			<p class="ml">Failed sign-ins</p>
			<p class="mv">{failedLogins.length}</p>
			<p class="mh">recorded attempts</p>
		</button>
		<button type="button" class="stat" onclick={() => setTab('access-control')}>
			<p class="ml">Blocked addresses</p>
			<p class="mv">{blockedIPs.length}</p>
			<p class="mh">IPs refused</p>
		</button>
		{#if auditReport && risk}
			<button type="button" class="stat" onclick={() => ((showPassed = false), (showAudit = true))} title="Open the last security check">
				<p class="ml"><span class="dot {risk.dot}"></span>Risk level</p>
				<p class="mv"><span class="risk" style="--rc:{auditReport.riskLevel === 'low' ? 'var(--pink)' : risk.color}">{risk.label}</span></p>
				<p class="mh">{auditFindings.length === 0 ? 'no tips' : `${auditFindings.length} ${auditFindings.length === 1 ? 'tip' : 'tips'}`} · checked {timeAgo(auditReport.ranAt).toLowerCase()}</p>
			</button>
		{:else}
			<button type="button" class="stat" onclick={runAudit} disabled={runningAudit} title="Run the first security check">
				<p class="ml">Risk level</p>
				<p class="mv"><span class="risk" style="--rc:var(--muted)">Not checked</span></p>
				<p class="mh">run a security check</p>
			</button>
		{/if}
	</div>

	<div class="tabs" role="tablist" aria-label="Security tabs">
		<button type="button" role="tab" class={activeTab === 'sessions' ? 'on' : ''} aria-selected={activeTab === 'sessions'} onclick={() => setTab('sessions')}>Signed in now<span class="n">{activeUsers.length}</span></button>
		<button type="button" role="tab" class={activeTab === 'failed-logins' ? 'on' : ''} aria-selected={activeTab === 'failed-logins'} onclick={() => setTab('failed-logins')}>Failed sign-ins<span class="n">{failedLogins.length}</span></button>
		<button type="button" role="tab" class={activeTab === 'access-control' ? 'on' : ''} aria-selected={activeTab === 'access-control'} onclick={() => setTab('access-control')}>Sign-in rules</button>
	</div>

	{#if activeTab === 'sessions'}
		<div class="tools">
			<label class="search"><Search size={16} /><input type="search" bind:value={searchQuery} oninput={() => (sessPage = 1)} placeholder="Search by name, email or role" aria-label="Search signed-in people" /></label>
			<button type="button" class="btn" title="Download this list as a spreadsheet" onclick={downloadList}><Download size={16} />Download</button>
		</div>

		<div class="tw">
			{#if loading && activeUsers.length === 0}
				<p class="empty">Loading who is signed in…</p>
			{:else if filteredSessions.length === 0}
				<p class="empty">{searchQuery ? `Nobody matches “${searchQuery}”. Try another name, email or role.` : 'Nobody is signed in right now.'}</p>
			{:else}
				<table>
					<colgroup><col style="width:32%" /><col style="width:28%" /><col style="width:18%" /><col style="width:16%" /><col style="width:150px" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Person</th><th>Device</th><th>IP address</th><th>Last active</th><th></th><th></th></tr></thead>
					<tbody>
						{#each sessShown as user (user.id)}
							{@const s = sessionsByUser.get(user.id)}
							<tr class="r {openSession?.id === user.id ? 'sel' : ''}" tabindex="0" onclick={() => (openSession = user)} onkeydown={(e) => e.key === 'Enter' && (openSession = user)}>
								<td data-l="Person">
									<div class="who">
										<span class="av sm">{#if user.profilePhotoUrl}<img src={user.profilePhotoUrl} alt="" loading="lazy" />{:else}{initials(fullName(user))}{/if}</span>
										<div><span class="b">{fullName(user)}</span><span class="s">{roleText(user.role)}</span></div>
									</div>
								</td>
								<td data-l="Device">{deviceOf(user.id)}</td>
								<td data-l="IP address">{s?.ipAddress || 'Unknown'}</td>
								<td data-l="Last active">{timeAgo(s?.lastActivityAt)}</td>
								<td class="rowact"><button type="button" class="btn sm danger" onclick={(e) => { e.stopPropagation(); kickFor = user; }}>Sign out</button></td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				<div class="foot">
					<span>Showing {(sessPage - 1) * PER + 1}–{(sessPage - 1) * PER + sessShown.length} of {filteredSessions.length} · click a row for the full details</span>
					{@render pager(sessPage, sessPages, (p) => (sessPage = p))}
				</div>
			{/if}
		</div>
	{:else if activeTab === 'failed-logins'}
		<div class="tools failtools">
			<span class="s">Sign-ins that failed, newest first. Block an address that keeps trying.</span>
			<button type="button" class="btn danger" disabled={!failedLogins.length} onclick={() => (clearOpen = true)}><Trash2 size={16} />Clear all</button>
		</div>

		<div class="tw">
			{#if loadingFailedLogins && failedLogins.length === 0}
				<p class="empty">Loading failed sign-ins…</p>
			{:else if failedLogins.length === 0}
				<p class="empty">No failed sign-ins are recorded.</p>
			{:else}
				<table>
					<colgroup><col style="width:18%" /><col style="width:38%" /><col style="width:18%" /><col style="width:18%" /><col style="width:150px" /><col style="width:36px" /></colgroup>
					<thead><tr><th>When</th><th>Email tried</th><th>IP address</th><th>Reason</th><th></th><th></th></tr></thead>
					<tbody>
						{#each failShown as entry (entry.id)}
							{@const isBlocked = blockedIPs.includes(entry.ip)}
							<tr class="r {openFail?.id === entry.id ? 'sel' : ''}" tabindex="0" onclick={() => (openFail = entry)} onkeydown={(e) => e.key === 'Enter' && (openFail = entry)}>
								<td data-l="When"><span class="b">{formatDate(entry.timestamp)}</span><span class="s">{timeOf(entry.timestamp)}</span></td>
								<td data-l="Email tried">{entry.attemptedUser || '—'}</td>
								<td data-l="IP address">{entry.ip}</td>
								<td data-l="Reason"><span class="badge {reasonTone(entry.reason)}">{reasonText(entry.reason)}</span></td>
								<td class="rowact">
									{#if isBlocked}
										<span class="badge t-red">Blocked</span>
									{:else}
										<button type="button" class="btn sm" disabled={savingSettings || entry.ip === 'unknown'} onclick={(e) => { e.stopPropagation(); blockIPFromLog(entry.ip); }}>Block IP</button>
									{/if}
								</td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				<div class="foot">
					<span>Showing {(failPage - 1) * PER + 1}–{(failPage - 1) * PER + failShown.length} of {failedLogins.length} · click a row for the full details</span>
					{@render pager(failPage, failPages, (p) => (failPage = p))}
				</div>
			{/if}
		</div>
	{:else}
		<div class="grid2">
			<div class="card">
				<h3>Sign-in rules</h3>
				<div class="setrow">
					<div><b>Two-step sign-in for everyone</b><small>Ask for a code from an authenticator app after the password</small></div>
					<button type="button" class="tog {require2FA ? 'on' : ''}" role="switch" aria-checked={require2FA} aria-label="Two-step sign-in for everyone" onclick={() => (require2FA = !require2FA)}></button>
				</div>
				<div class="setrow">
					<div><b>Sign out when idle</b><small>How long before an inactive person is signed out</small></div>
					<select bind:value={sessionTimeout} aria-label="Sign out when idle">
						<option value="15">15 minutes</option>
						<option value="30">30 minutes</option>
						<option value="60">1 hour</option>
						<option value="120">2 hours</option>
						<option value="480">8 hours</option>
					</select>
				</div>
				<div class="saverow">
					<button type="button" class="btn primary" onclick={saveSettings} disabled={savingSettings || loadingSettings}>{savingSettings ? 'Saving…' : 'Save rules'}</button>
				</div>
			</div>

			<div class="card">
				<h3>Blocked IP addresses</h3>
				<p class="s">Sign-ins from these addresses are refused. Changes apply at once.</p>
				{#if loadingSettings && !blockedIPs.length}
					<p class="s">Loading…</p>
				{:else if blockedIPs.length === 0}
					<p class="noblock">No addresses are blocked.</p>
				{:else}
					{#each blockedIPs as ip (ip)}
						<div class="srow"><span class="b">{ip}</span><button type="button" class="link unblock" disabled={savingSettings} onclick={() => removeIP(ip)} aria-label="Unblock {ip}"><Trash2 size={14} />Unblock</button></div>
					{/each}
				{/if}
				<div class="compose blockrow">
					<input bind:value={newIPInput} placeholder="e.g. 192.168.1.1 or 10.0.0.0/24" aria-label="IP address to block" aria-invalid={!!addIPError} onkeydown={(e) => e.key === 'Enter' && addIP()} />
					<button type="button" class="btn" onclick={addIP} disabled={savingSettings}><Plus size={15} />Block</button>
				</div>
				{#if addIPError}<p class="iperr"><TriangleAlert size={13} />{addIPError}</p>{/if}
			</div>
		</div>
	{/if}
</div>

<!-- Session details -->
<SidePanel open={!!openSession} title={openSession ? fullName(openSession) : ''} label="Session details" onclose={() => (openSession = null)}>
	{#snippet media()}
		{#if openSession}<span class="av lg">{#if openSession.profilePhotoUrl}<img src={openSession.profilePhotoUrl} alt="" />{:else}{initials(fullName(openSession))}{/if}</span>{/if}
	{/snippet}
	{#snippet subtitle()}{openSession ? `${roleText(openSession.role)} · ${openSession.email}` : ''}{/snippet}
	{#if openSession}
		{@const s = sessionsByUser.get(openSession.id)}
		<section>
			<h4>Session</h4>
			<dl class="pfacts">
				<div><dt>Device</dt><dd>{deviceOf(openSession.id)}</dd></div>
				<div><dt>IP address</dt><dd>{s?.ipAddress || 'Unknown'}</dd></div>
				<div><dt>Signed in</dt><dd>{formatDateTime(s?.signedInAt)}</dd></div>
				<div><dt>Last active</dt><dd>{timeAgo(s?.lastActivityAt)}</dd></div>
				<div><dt>Stays signed in</dt><dd>{s?.keepSignedIn ? 'Yes, chose "Keep me signed in"' : 'No'}</dd></div>
			</dl>
		</section>
	{/if}
	{#snippet footer()}
		<button type="button" class="btn danger" onclick={() => (kickFor = openSession)}><LogOut size={16} />Sign out everywhere</button>
	{/snippet}
</SidePanel>

<!-- Failed sign-in details -->
<SidePanel open={!!openFail} title="Failed sign-in" label="Failed sign-in" onclose={() => (openFail = null)}>
	{#snippet media()}<span class="picon"><Shield size={24} /></span>{/snippet}
	{#snippet subtitle()}{openFail ? formatDateTime(openFail.timestamp) : ''}{/snippet}
	{#snippet badges()}{#if openFail && blockedIPs.includes(openFail.ip)}<span class="badge t-red">Address blocked</span>{/if}{/snippet}
	{#if openFail}
		<section>
			<h4>Attempt</h4>
			<dl class="pfacts">
				<div><dt>Email tried</dt><dd>{openFail.attemptedUser || '—'}</dd></div>
				<div><dt>IP address</dt><dd>{openFail.ip}</dd></div>
				<div><dt>Reason</dt><dd>{reasonText(openFail.reason)}</dd></div>
				<div><dt>Tries from this address</dt><dd>{triesByIp.get(openFail.ip) ?? 1}</dd></div>
			</dl>
		</section>
	{/if}
</SidePanel>

<!-- Sign this person out? (preview sa_kick) -->
<Dialog open={!!kickFor} size="sm" title="Sign this person out?" tone="red" danger busy={kicking} onclose={() => (kickFor = null)}>
	{#snippet icon()}<LogOut size={22} />{/snippet}
	{#snippet context()}
		{#if kickFor}
			<span class="av">{initials(fullName(kickFor))}</span>
			<div class="mctx-t"><b>{fullName(kickFor)}</b><small>{roleText(kickFor.role)} · {deviceOf(kickFor.id)}</small></div>
		{/if}
	{/snippet}
	<p class="pnote">They are signed out on every device and must sign in again.</p>
	{#snippet footer()}
		<button type="button" class="btn" disabled={kicking} onclick={() => (kickFor = null)}>Cancel</button>
		<button type="button" class="btn danger" disabled={kicking} onclick={forceLogout}><LogOut size={15} />{kicking ? 'Signing out…' : 'Sign out'}</button>
	{/snippet}
</Dialog>

<!-- Clear all failed sign-ins? (preview sa_clearfail) -->
<Dialog open={clearOpen} size="sm" title="Clear all failed sign-ins?" tone="red" danger busy={clearing} onclose={() => (clearOpen = false)}>
	{#snippet icon()}<Trash2 size={22} />{/snippet}
	<p class="pnote">The {failedLogins.length} {failedLogins.length === 1 ? 'record is' : 'records are'} deleted. Blocked addresses stay blocked. The security check loses this history.</p>
	{#snippet footer()}
		<button type="button" class="btn" disabled={clearing} onclick={() => (clearOpen = false)}>Cancel</button>
		<button type="button" class="btn danger" disabled={clearing} onclick={clearFailedLogins}><Trash2 size={15} />{clearing ? 'Deleting…' : 'Delete records'}</button>
	{/snippet}
</Dialog>

<!-- Security check (preview sa_audit) -->
{#if auditReport && risk}
	<Dialog
		open={showAudit}
		size="wide"
		title="Security check"
		subtitle="{formatDateTime(auditReport.ranAt)}{auditReport.ranBy ? ` · by ${auditReport.ranBy}` : ''}"
		tone="pink"
		busy={runningAudit}
		onclose={() => (showAudit = false)}
	>
		{#snippet icon()}<FileText size={22} />{/snippet}
		<div class="mtiles">
			<div class="mtile" style="--tc:{risk.color}"><span><i></i>Risk level</span><b>{risk.label}</b></div>
			<div class="mtile" style="--tc:#dc2626"><span><i></i>High</span><b>{auditReport.summary.high}</b></div>
			<div class="mtile" style="--tc:#d97706"><span><i></i>Medium or low</span><b>{auditReport.summary.medium + auditReport.summary.low}</b></div>
			<div class="mtile" style="--tc:#2563eb"><span><i></i>Checks passed</span><b>{auditReport.summary.passed} of {auditReport.checks.length}</b></div>
		</div>
		{#if auditFindings.length === 0}
			<ul class="mnext"><li><Check size={15} /><span><b>Every check passed.</b></span></li></ul>
		{:else}
			<ul class="mnext">
				{#each auditFindings as check (check.id)}
					<li>
						<TriangleAlert size={15} />
						<span class="finding">
							<span><b>{check.title}</b> <span class="badge {SEVERITY_TONE[check.severity ?? 'low']}">{check.severity ?? 'low'}</span></span>
							<small>{check.detail}</small>
							{#if check.items.length}
								<small class="items">{check.items.join(', ')}{check.more ? ` and ${check.more} more` : ''}</small>
							{/if}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if auditPassed.length}
			<div class="passed">
				<button type="button" class="link" onclick={() => (showPassed = !showPassed)}>{showPassed ? 'Hide' : 'Show'} {auditPassed.length} passed {auditPassed.length === 1 ? 'check' : 'checks'}</button>
				{#if showPassed}
					<ul class="plines">
						{#each auditPassed as check (check.id)}
							<li><span><b>{check.title}</b><small class="s">{check.detail}</small></span><Check size={15} class="c-green" /></li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
		{#snippet footer()}
			<button type="button" class="btn" disabled={runningAudit} onclick={() => (showAudit = false)}>Close</button>
			<button type="button" class="btn primary" disabled={runningAudit} onclick={runAudit}><Check size={15} />{runningAudit ? 'Checking…' : 'Run again'}</button>
		{/snippet}
	</Dialog>
{/if}

<style>
	.risk {
		color: var(--rc);
	}
	.stat:disabled {
		cursor: default;
	}
	.failtools {
		justify-content: space-between;
		align-items: center;
	}
	.failtools .s {
		margin: 0;
	}
	.grid2 {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
		gap: 16px;
		align-items: start;
	}
	.grid2 .card {
		min-width: 0;
	}
	.grid2 .card h3 {
		margin-bottom: 6px;
	}
	.setrow select {
		font: inherit;
		font-size: 13px;
		border: 1px solid var(--line2);
		border-radius: 10px;
		padding: 9px 28px 9px 12px;
		background-color: var(--card);
		color: var(--text);
		min-height: 38px;
		flex-shrink: 0;
	}
	.setrow select:focus {
		outline: 2px solid #f9a8d4;
		border-color: var(--pink);
	}
	.saverow {
		display: flex;
		justify-content: flex-end;
		margin-top: 12px;
	}
	.card > .s {
		margin: 0 0 4px;
	}
	.unblock {
		color: var(--red);
	}
	.noblock {
		margin: 8px 0 0;
		padding: 14px;
		border: 1px dashed var(--line2);
		border-radius: 10px;
		text-align: center;
		color: var(--muted);
		font-size: 13px;
	}
	.blockrow {
		margin-top: 10px;
	}
	.blockrow input {
		min-width: 0;
		min-height: 38px;
	}
	.blockrow input[aria-invalid='true'] {
		border-color: var(--red);
	}
	.iperr {
		display: flex;
		align-items: center;
		gap: 5px;
		margin: 6px 0 0;
		font-size: 12px;
		color: var(--red);
	}
	.finding {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}
	.finding small {
		font-size: 12.5px;
		color: var(--muted);
	}
	.finding .items {
		font-family: ui-monospace, Consolas, monospace;
		font-size: 12px;
		overflow-wrap: anywhere;
	}
	.passed {
		text-align: center;
	}
	.passed .plines {
		text-align: left;
		margin-top: 8px;
	}
	@media (max-width: 599px) {
		.mtiles {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.tools {
			gap: 8px;
		}
		.tools .search {
			flex: 1 1 100%;
		}
		.tools > .btn {
			flex: 1 1 100%;
		}
	}
	@media (max-width: 699px) {
		.btn.sm {
			min-height: 36px;
			padding-left: 12px;
			padding-right: 12px;
		}
		.tog {
			width: 48px;
			height: 28px;
			border-radius: 18px;
			/* a 36px tap area around the 28px switch */
			box-sizing: content-box;
			border: 4px solid transparent;
			background-clip: padding-box;
		}
		.pages button {
			min-width: 36px;
			height: 36px;
		}
		.link {
			min-height: 36px;
		}
		.tog::after {
			width: 22px;
			height: 22px;
		}
		.tog.on::after {
			left: 23px;
		}
	}
</style>
