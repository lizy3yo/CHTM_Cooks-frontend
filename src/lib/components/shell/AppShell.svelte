<script lang="ts">
	/**
	 * The signed-in frame every role shares: sidebar (rail on tablets, drawer
	 * on phones), top bar, phone bottom bar, QR scan and sign-out. Role
	 * layouts pass their role; the menus live in navConfig.ts.
	 */
	import { onMount, type Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { authStore } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { shellCollapsed, shellMenuOpen } from '$lib/stores/shell';
	import { requestCartCount } from '$lib/stores/requestCart';
	import { fetchOperationsOverview, peekCachedOperationsOverview, type OperationsOverview } from '$lib/api/operationsDashboard';
	import { subscribeToAnalyticsChanges } from '$lib/api/analyticsReports';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { subscribeToTopics } from '$lib/api/realtime';
	import '$lib/styles/redesign.css';
	import SignOutModal from '$lib/components/ui/SignOutModal.svelte';
	import AppSidebar from './AppSidebar.svelte';
	import AppTopNav from './AppTopNav.svelte';
	import AppBottomNav from './AppBottomNav.svelte';
	import ScanDialog from './ScanDialog.svelte';
	import { NAV, type ShellRole, type BadgeKey } from './navConfig';

	interface Props {
		role: ShellRole;
		children: Snippet;
	}
	let { role, children }: Props = $props();

	const staff = $derived(role === 'custodian' || role === 'admin' || role === 'superadmin');
	let snapshot = $state<OperationsOverview | null>(null);
	let unread = $state(0);
	let scanOpen = $state(false);
	let signOutOpen = $state(false);

	// Student: is a request in progress? Same read the layout seeds for the
	// onboarding tour (keep the query identical so it comes from that seed).
	const OPEN_REQUEST_CHECK = {
		statuses: [
			'pending_instructor',
			'approved_instructor',
			'ready_for_pickup',
			'borrowed',
			'pending_return',
			'pending_appeal'
		] as BorrowRequestRecord['status'][],
		limit: 1
	};
	let hasOpenRequest = $state((borrowRequestsAPI.peekCachedList(OPEN_REQUEST_CHECK)?.total ?? 0) > 0);

	// Counts beside menu entries, from the same cached live snapshot as the
	// staff dashboard, and the student's request list.
	const badges = $derived.by((): Partial<Record<BadgeKey, number>> => {
		const c = snapshot?.tasks?.counts;
		return {
			needsYou: c ? c.overdue + c.check + c.prepare + c.pickup : 0,
			walkInsOut: snapshot?.walkInsOut ?? 0,
			// The saved selection cannot be sent while a request is open, so
			// its count would only mislead.
			cart: role === 'student' && !hasOpenRequest ? $requestCartCount : 0
		};
	});
	// More shows the counts of the pages that are not in the bottom bar.
	const moreBadge = $derived.by(() => {
		const nav = NAV[role];
		const inBar = new Set(nav.bar.map((b) => b.href));
		return nav.groups
			.flatMap((g) => g.items)
			.filter((i) => i.badge && !inBar.has(i.href))
			.reduce((sum, i) => sum + (badges[i.badge!] ?? 0), 0);
	});

	onMount(() => {
		if (role !== 'student') return;
		const check = (force = false) =>
			borrowRequestsAPI
				.list(OPEN_REQUEST_CHECK, force ? { forceRefresh: true } : undefined)
				.then((r) => (hasOpenRequest = r.total > 0))
				.catch(() => {});
		void check();
		return subscribeToTopics(['borrow_request_change'], (reason) => {
			if (reason === 'change') void check(true);
		});
	});

	onMount(() => {
		if (!staff) return;
		snapshot = peekCachedOperationsOverview();
		const load = () => fetchOperationsOverview().then((o) => (snapshot = o)).catch(() => {});
		void load();
		let timer: ReturnType<typeof setTimeout> | null = null;
		const stop = subscribeToAnalyticsChanges(() => {
			if (timer) clearTimeout(timer);
			timer = setTimeout(load, 600);
		});
		return () => {
			stop();
			if (timer) clearTimeout(timer);
		};
	});

	async function signOut() {
		signOutOpen = false;
		await authStore.logout();
		toastStore.success('You have been signed out.', 'Signed out');
		goto('/auth/login');
	}
</script>

<div class="shell" class:shell-folded={$shellCollapsed} class:menu-open={$shellMenuOpen}>
	<AppSidebar {role} {badges} {unread} onsignout={() => (signOutOpen = true)} />
	<AppTopNav {role} onscan={() => (scanOpen = true)} onsignout={() => (signOutOpen = true)} onunread={(n) => (unread = n)} />
	<main class="shell-main">
		<div class="mx-auto max-w-[1600px] px-4 pt-5 pb-6 sm:px-6 lg:px-8 lg:pt-6">
			{@render children()}
		</div>
	</main>
	<AppBottomNav {role} {badges} {moreBadge} onscan={() => (scanOpen = true)} />
</div>

{#if NAV[role].canScan}
	<ScanDialog open={scanOpen} onclose={() => (scanOpen = false)} />
{/if}
<SignOutModal open={signOutOpen} onconfirm={signOut} oncancel={() => (signOutOpen = false)} />

<style>
	.shell {
		min-height: 100vh;
		background: #fff;
	}
	.shell-main {
		min-width: 0;
		margin-left: 288px;
		overflow-x: hidden;
		transition: margin-left 0.2s ease;
	}
	.shell-folded .shell-main {
		margin-left: 80px;
	}
	@media (min-width: 600px) and (max-width: 1023px) {
		.shell-main,
		.shell-folded .shell-main {
			margin-left: 76px;
		}
	}
	@media (max-width: 599px) {
		.shell-main,
		.shell-folded .shell-main {
			margin-left: 0;
			padding-bottom: calc(76px + env(safe-area-inset-bottom));
		}
	}
	:global(html.dark) .shell {
		background: transparent;
	}
</style>
