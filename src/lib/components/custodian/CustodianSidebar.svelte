<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { authStore, user } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { sidebarCollapsed } from '$lib/stores/custodian';
	import { mobileSidebarOpen } from '$lib/stores/custodian';
	import logo from '$lib/assets/CHTM_LOGO-96.webp';
	import SignOutModal from '$lib/components/ui/SignOutModal.svelte';
	import { onMount } from 'svelte';
	import {
		fetchOperationsOverview,
		peekCachedOperationsOverview,
		type OperationsOverview
	} from '$lib/api/operationsDashboard';
	import { subscribeToAnalyticsChanges } from '$lib/api/analyticsReports';

	interface NavItem {
		name: string;
		href: string;
		icon: string;
		children?: { name: string; href: string }[];
	}

	let isMobileMenuOpen = $derived($mobileSidebarOpen);
	let signOutOpen = $state(false);
	let expandedSections = $state<Record<string, boolean>>({
		inventory: false,
		requests: false,
		reports: false
	});

	// Counts beside Requests and Walk-ins, from the same live snapshot as the
	// dashboard (one shared cached read): requests that need the custodian now,
	// and walk-ins not returned yet.
	let snapshot = $state<OperationsOverview | null>(peekCachedOperationsOverview());
	const needsYou = $derived.by(() => {
		const c = snapshot?.tasks?.counts;
		return c ? c.overdue + c.check + c.prepare + c.pickup : 0;
	});
	const walkInsOut = $derived(snapshot?.walkInsOut ?? 0);
	function badgeFor(name: string): { n: number; tip: string } | null {
		if (name === 'Requests' && needsYou > 0)
			return { n: needsYou, tip: `${needsYou} request${needsYou === 1 ? '' : 's'} need you` };
		if (name === 'Walk-ins' && walkInsOut > 0)
			return { n: walkInsOut, tip: `${walkInsOut} walk-in${walkInsOut === 1 ? '' : 's'} still out` };
		return null;
	}
	onMount(() => {
		const load = () =>
			fetchOperationsOverview()
				.then((o) => (snapshot = o))
				.catch(() => {});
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

	function toggleCollapse() {
		sidebarCollapsed.update((val) => !val);
	}

	const navItems: NavItem[] = [
		{
			name: 'Dashboard',
			href: '/custodian/dashboard',
			icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6'
		},
		{
			name: 'Inventory',
			href: '/custodian/inventory',
			icon: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4'
		},
		{
			name: 'Requests',
			href: '/custodian/requests',
			icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2'
		},
		{
			name: 'History',
			href: '/custodian/history',
			icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z'
		},
		{
			name: 'Walk-ins',
			href: '/custodian/transactions',
			icon: 'M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4'
		},
		{
			name: 'Reports',
			href: '/custodian/reports',
			icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z'
		}
	];

	function toggleSection(section: string) {
		expandedSections[section] = !expandedSections[section];
	}

	function isActive(href: string): boolean {
		return $page.url.pathname === href || $page.url.pathname.startsWith(href + '/');
	}

	function getSectionKey(itemName: string): string {
		return itemName
			.toLowerCase()
			.replace(/\s+&\s+/g, '-')
			.replace(/\s+/g, '-');
	}

	async function handleLogout() {
		await authStore.logout();
		toastStore.success('You have been logged out successfully.', 'Logged Out');
		goto('/auth/login');
	}

	function closeMobileMenu() {
		mobileSidebarOpen.set(false);
	}
</script>

<!-- Overlay for mobile -->
{#if $mobileSidebarOpen}
	<button
		type="button"
		class="bg-opacity-50 fixed inset-0 z-40 bg-black lg:hidden"
		onclick={closeMobileMenu}
		onkeydown={(e) => e.key === 'Escape' && closeMobileMenu()}
		aria-label="Close sidebar"
	></button>
{/if}

<!-- Sidebar -->
<aside
	class="fixed inset-y-0 left-0 z-50 transform border-r border-gray-200 shadow-lg transition-all duration-300 ease-in-out {$mobileSidebarOpen
		? 'translate-x-0'
		: '-translate-x-full'} lg:translate-x-0 {$sidebarCollapsed ? 'lg:w-20' : 'w-56 md:w-72'}"
	style="background-color: #ffffff;"
>
	<div class="flex h-full flex-col overflow-hidden">
		<!-- Logo -->
		<div
			class="flex h-16 items-center justify-between overflow-hidden border-b border-gray-200 px-4 {$sidebarCollapsed
				? 'lg:justify-center lg:px-3'
				: 'px-6'}"
		>
			<div class="flex items-center overflow-hidden">
				<div
					class="flex h-10 w-10 items-center justify-center rounded-lg bg-white shadow-md transition-all hover:shadow-lg {$sidebarCollapsed
						? 'lg:h-9 lg:w-9'
						: ''}"
				>
					<img
						src={logo}
						alt="CHTM Logo"
						class="h-8 w-8 object-contain {$sidebarCollapsed ? 'lg:h-7 lg:w-7' : ''}"
					/>
				</div>
				{#if !$sidebarCollapsed}
					<div class="ml-3">
						<h1 class="text-lg font-bold text-gray-900">Custodian</h1>
						<p class="text-xs text-gray-500">Lab Management</p>
					</div>
				{/if}
			</div>

			<!-- Desktop Collapse Toggle - In Header when expanded -->
			{#if !$sidebarCollapsed}
				<button
					onclick={toggleCollapse}
					class="hidden h-8 w-8 items-center justify-center rounded-lg text-gray-600 transition-all duration-200 hover:bg-pink-50 hover:text-pink-600 lg:flex"
					aria-label="Collapse sidebar"
					title="Collapse sidebar"
				>
					<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2.5"
							d="M11 19l-7-7 7-7m8 14l-7-7 7-7"
						/>
					</svg>
				</button>
			{/if}
		</div>

		<!-- Desktop Collapse Toggle - Floating on Side when collapsed -->
		{#if $sidebarCollapsed}
			<button
				onclick={toggleCollapse}
				class="absolute top-4 -right-4 z-50 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-gray-200 bg-white text-gray-600 shadow-md transition-all duration-200 hover:border-pink-500 hover:bg-pink-50 hover:text-pink-600 hover:shadow-lg lg:flex"
				aria-label="Expand sidebar"
				title="Expand sidebar"
			>
				<svg class="h-4 w-4 rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2.5"
						d="M11 19l-7-7 7-7m8 14l-7-7 7-7"
					/>
				</svg>
			</button>
		{/if}

		<!-- Navigation -->
		<nav
			class="flex-1 overflow-x-hidden overflow-y-auto px-3 py-4 {$sidebarCollapsed
				? 'lg:px-2 lg:py-3'
				: ''}"
		>
			{#if !$sidebarCollapsed}
				<p class="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-gray-400 uppercase">Menu</p>
			{/if}
			<div class="space-y-1 {$sidebarCollapsed ? 'lg:space-y-2' : ''}">
				{#each navItems as item}
					{@const sectionKey = getSectionKey(item.name)}
					{@const hasChildren = item.children && item.children.length > 0}
					{@const isItemActive = isActive(item.href)}

					<div class="group">
						{#if hasChildren}
							<!-- Parent item with children -->
							<button
								onclick={() => toggleSection(sectionKey)}
								class="relative flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-200 {isItemActive
									? 'bg-pink-50 text-pink-700 shadow-sm'
									: 'text-gray-700 hover:bg-pink-50 hover:text-pink-600 hover:shadow-sm'} {$sidebarCollapsed
									? 'lg:justify-center lg:px-2 lg:py-3'
									: ''}"
								title={$sidebarCollapsed ? item.name : ''}
							>
								{#if isItemActive && $sidebarCollapsed}
									<div
										class="absolute top-1/2 left-0 hidden h-8 w-1 -translate-y-1/2 rounded-r-full bg-pink-600 lg:block"
									></div>
								{/if}
								<div class="flex items-center {$sidebarCollapsed ? 'lg:justify-center' : ''}">
									<svg
										class="h-5 w-5 transition-all {isItemActive
											? 'scale-110 text-pink-600'
											: 'text-gray-400 group-hover:text-pink-500'} {$sidebarCollapsed
											? 'lg:h-6 lg:w-6'
											: ''}"
										fill="none"
										stroke="currentColor"
										viewBox="0 0 24 24"
									>
										<path
											stroke-linecap="round"
											stroke-linejoin="round"
											stroke-width="2"
											d={item.icon}
										/>
									</svg>
									{#if !$sidebarCollapsed}
										<span class="ml-3">{item.name}</span>
									{/if}
								</div>
								{#if !$sidebarCollapsed}
									<svg
										class="h-4 w-4 transition-transform duration-200 {expandedSections[sectionKey]
											? 'rotate-180'
											: ''}"
										fill="none"
										stroke="currentColor"
										viewBox="0 0 24 24"
									>
										<path
											stroke-linecap="round"
											stroke-linejoin="round"
											stroke-width="2"
											d="M19 9l-7 7-7-7"
										/>
									</svg>
								{/if}
							</button>

							<!-- Children items -->
							{#if expandedSections[sectionKey] && !$sidebarCollapsed}
								<div class="mt-1 ml-8 space-y-1 border-l-2 border-gray-200 pl-3">
									{#each item.children as child}
										<a
											href={child.href}
											onclick={closeMobileMenu}
											class="block rounded-md px-3 py-2 text-sm transition-colors {isActive(
												child.href
											)
												? 'bg-pink-50 font-medium text-pink-700'
												: 'text-gray-600 hover:bg-pink-50 hover:text-pink-600'}"
										>
											{child.name}
										</a>
									{/each}
								</div>
							{/if}
						{:else}
							<!-- Single item without children -->
							{@const badge = badgeFor(item.name)}
							<a
								href={item.href}
								onclick={closeMobileMenu}
								aria-current={isItemActive ? 'page' : undefined}
								class="relative flex items-center rounded-lg px-3 py-2.5 text-sm transition-colors duration-150 {isItemActive
									? 'bg-pink-50 font-semibold text-pink-700'
									: 'font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900'} {$sidebarCollapsed
									? 'lg:justify-center lg:px-2 lg:py-3'
									: ''}"
								title={$sidebarCollapsed ? (badge ? `${item.name} · ${badge.tip}` : item.name) : ''}
							>
								{#if isItemActive}
									<div
										class="absolute top-2 bottom-2 w-[3px] rounded-r-full bg-pink-600 {$sidebarCollapsed ? '-left-3 lg:-left-2' : '-left-3'}"
									></div>
								{/if}
								<svg
									class="h-5 w-5 transition-colors {isItemActive
										? 'text-pink-600'
										: 'text-gray-400 group-hover:text-gray-600'} {$sidebarCollapsed
										? 'lg:h-6 lg:w-6'
										: ''}"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d={item.icon}
									/>
								</svg>
								{#if !$sidebarCollapsed}
									<span class="ml-3">{item.name}</span>
								{/if}
								{#if badge}
									<span
										class="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-pink-600 px-1.5 text-[11px] leading-5 font-bold text-white {$sidebarCollapsed
											? 'lg:absolute lg:top-1 lg:right-1 lg:ml-0 lg:min-w-4 lg:px-1 lg:text-[10px] lg:leading-4'
											: ''}"
										title={badge.tip}>{badge.n > 99 ? '99+' : badge.n}</span
									>
								{/if}
							</a>
						{/if}
					</div>
				{/each}
			</div>
		</nav>
	</div>
</aside>

<SignOutModal open={signOutOpen} onconfirm={handleLogout} oncancel={() => (signOutOpen = false)} />
