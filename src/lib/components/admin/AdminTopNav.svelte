<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { authStore, user } from '$lib/stores/auth';
	import { themeStore } from '$lib/stores/theme';
	import { toastStore } from '$lib/stores/toast';
	import { sidebarCollapsed, mobileSidebarOpen } from '$lib/stores/superadmin';
	import { notificationsAPI, watchNotifications, type NotificationRecord } from '$lib/api/notifications';
	import { Moon, Sun, Bell, ChevronDown, LogOut, CalendarDays, User, Settings, History, HelpCircle } from 'lucide-svelte';
	import SignOutModal from '$lib/components/ui/SignOutModal.svelte';
	import logo from '$lib/assets/CHTM_LOGO-96.webp';

	// Only render on admin routes
	const isAdminRoute = $derived($page.url.pathname.startsWith('/admin'));

	let profileOpen = $state(false);
	let notifOpen   = $state(false);
	let signOutOpen = $state(false);
	let recentNotifications = $state<NotificationRecord[]>([]);
	let unreadCount = $state(0);
	let loadingNotifications = $state(false);

	// ── Live clock ────────────────────────────────────────────────────────────
	let now = $state(new Date());
	let ticker: ReturnType<typeof setInterval>;
	let notificationTicker: ReturnType<typeof setInterval>;
	let stopWatchingNotifications: (() => void) | undefined;

	onMount(() => {
		ticker = setInterval(() => { now = new Date(); }, 1000);
		void loadNotifications();
		// Refresh the moment a notification arrives; the timer is only a safety net.
		stopWatchingNotifications = watchNotifications(() => void loadNotifications());
		// Safety net only: this resolves from cache unless the hub flagged a change.
		notificationTicker = setInterval(() => {
			void loadNotifications();
		}, 60000);
	});
	
	onDestroy(() => {
		clearInterval(ticker);
		clearInterval(notificationTicker);
		stopWatchingNotifications?.();
	});

	const formattedDateTime = $derived(
		now.toLocaleString('en-US', {
			weekday: 'long',
			month:   'short',
			day:     'numeric',
			year:    'numeric',
			hour:    'numeric',
			minute:  '2-digit',
			hour12:  true
		})
	);

	function initials(first?: string, last?: string): string {
		return `${first?.charAt(0) ?? ''}${last?.charAt(0) ?? ''}`.toUpperCase() || '??';
	}

	async function logout() {
		profileOpen = false;
		await authStore.logout();
		toastStore.success('Logged out successfully.', 'Goodbye');
		goto('/auth/login');
	}

	function handleWindowClick(e: MouseEvent) {
		if (!(e.target as HTMLElement).closest('[data-topnav-dropdown]')) {
			profileOpen = false;
			notifOpen   = false;
		}
	}

	function formatRelativeTime(dateValue: string): string {
		const date = new Date(dateValue);
		const diffMs = Date.now() - date.getTime();
		const diffMinutes = Math.floor(diffMs / 60000);

		if (diffMinutes < 1) return 'Just now';
		if (diffMinutes < 60) return `${diffMinutes}m ago`;
		const diffHours = Math.floor(diffMinutes / 60);
		if (diffHours < 24) return `${diffHours}h ago`;
		const diffDays = Math.floor(diffHours / 24);
		return `${diffDays}d ago`;
	}

	async function loadNotifications(force = false) {
		loadingNotifications = true;
		try {
			const data = await notificationsAPI.list(5, 0, { forceRefresh: force });
			recentNotifications = data.notifications;
			unreadCount = data.unreadCount;
		} catch {
			recentNotifications = [];
			unreadCount = 0;
		} finally {
			loadingNotifications = false;
		}
	}

	async function toggleNotifications(event: MouseEvent) {
		event.stopPropagation();
		notifOpen = !notifOpen;
		profileOpen = false;
		if (notifOpen) {
			await loadNotifications();
		}
	}

	async function openNotification(notification: NotificationRecord) {
		if (!notification.isRead) {
			await notificationsAPI.markAsRead(notification.id);
		}
		notifOpen = false;
		await loadNotifications();
		if (notification.link) {
			goto(notification.link);
		}
	}
</script>

<!-- Offset for the fixed top bar. Server-rendered CSS (removed with this component), so the page does not jump when scripts load. -->
<svelte:head>
	<style>
		body { padding-top: 4rem; }
	</style>
</svelte:head>


<svelte:window onclick={handleWindowClick} onkeydown={(e) => e.key === 'Escape' && (profileOpen = false, notifOpen = false)} />

{#if isAdminRoute}
<header
	class="fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between border-b border-gray-200 bg-white px-4 shadow-sm transition-all duration-300 sm:px-6
		{$sidebarCollapsed ? 'lg:pl-24' : 'lg:pl-76'}"
>
	<!-- Left: Branding on Mobile / Clock on Desktop -->
	<div class="flex items-center gap-2">
		<!-- Mobile Toggle -->
		<button
			onclick={() => mobileSidebarOpen.set(true)}
			class="flex h-10 w-10 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-700 lg:hidden"
			aria-label="Open sidebar"
		>
			<svg class="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
			</svg>
		</button>

		<!-- Branding — mobile/tablet only -->
		<div class="flex items-center gap-2 lg:hidden">
			<div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white shadow-md">
				<img src={logo} alt="CHTM Logo" class="h-5 w-5 object-contain" />
			</div>
			<div class="leading-tight">
				<p class="text-xs font-bold text-gray-900">Admin</p>
				<p class="text-[10px] text-gray-400">Monitoring</p>
			</div>
		</div>

		<!-- Divider + date — tablet only (sm to lg) -->
		<div class="hidden items-center gap-1.5 text-gray-500 sm:flex lg:hidden">
			<div class="ml-1 mr-1.5 h-6 w-px bg-gray-200"></div>
			<CalendarDays size={15} strokeWidth={1.75} class="shrink-0" />
			<span class="text-sm">{formattedDateTime}</span>
		</div>

		<!-- Date — desktop only (lg+) -->
		<div class="hidden items-center gap-1.5 text-gray-500 lg:flex">
			<CalendarDays size={15} strokeWidth={1.75} class="shrink-0" />
			<span class="text-sm">{formattedDateTime}</span>
		</div>
	</div>

	<!-- Right: controls -->
	<div class="ml-auto flex items-center gap-0.5">

		<!-- Dark mode toggle -->
		<button
			onclick={() => themeStore.toggle()}
			class="flex h-9 w-9 items-center justify-center rounded-lg text-gray-600 transition-all duration-200 hover:bg-pink-50 hover:text-pink-600"
			aria-label={$themeStore === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
			title={$themeStore === 'dark' ? 'Light mode' : 'Dark mode'}
		>
			{#if $themeStore === 'dark'}
				<Sun size={18} strokeWidth={1.75} />
			{:else}
				<Moon size={18} strokeWidth={1.75} />
			{/if}
		</button>

		<!-- Notifications -->
		<div class="relative" data-topnav-dropdown>
			<button
				onclick={toggleNotifications}
				class="relative flex h-9 w-9 items-center justify-center rounded-lg text-gray-600 transition-all duration-200 hover:bg-pink-50 hover:text-pink-600"
				aria-label="Notifications"
				aria-expanded={notifOpen}
				title="Notifications"
			>
				<Bell size={18} strokeWidth={1.75} />
				{#if unreadCount > 0}
					<span class="absolute -right-1 -top-1 inline-flex min-h-4.5 min-w-4.5 items-center justify-center rounded-full bg-pink-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
						{Math.min(unreadCount, 99)}
					</span>
				{/if}
			</button>

			{#if notifOpen}
				<div
					class="fixed left-2 right-2 top-17 rounded-xl border border-gray-200 bg-white shadow-lg sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80"
					role="dialog"
					aria-label="Notifications"
				>
					<div class="flex items-center justify-between border-b border-gray-100 px-4 py-3">
						<p class="text-sm font-semibold text-gray-900">Notifications</p>
						<a href="/admin/notifications" onclick={() => notifOpen = false} class="text-xs font-medium text-pink-600 hover:text-pink-700">View all</a>
					</div>
					{#if loadingNotifications}
						<div class="py-8 text-center text-sm text-gray-500">Loading notifications...</div>
					{:else if recentNotifications.length === 0}
						<div class="py-8 text-center">
							<Bell size={28} class="mx-auto mb-2 text-pink-600" />
							<p class="text-sm text-gray-500">No new notifications</p>
						</div>
					{:else}
						<div class="max-h-80 overflow-y-auto py-2">
							{#each recentNotifications as notification (notification.id)}
								{@const photoUrl = notification.metadata?.actorPhotoUrl as string | undefined}
								{@const actorName = notification.metadata?.actorName as string | undefined}
								<button
									type="button"
									onclick={() => openNotification(notification)}
									class="flex w-full items-start gap-3 border-l-2 px-4 py-3 text-left transition-colors hover:bg-gray-55 hover:bg-slate-50 transition-colors {notification.isRead ? 'border-transparent' : 'border-pink-500 bg-pink-50/40'}"
								>
									<div class="mt-0.5 shrink-0">
										{#if photoUrl}
											<img src={photoUrl} alt={actorName ?? 'User'} class="h-8 w-8 rounded-full object-cover" />
										{:else}
											<div class="flex h-8 w-8 items-center justify-center rounded-full bg-pink-100 text-xs font-semibold text-pink-600">
												{(actorName ?? notification.title).charAt(0).toUpperCase()}
											</div>
										{/if}
									</div>
									<div class="min-w-0 flex-1">
										<p class="text-sm font-medium text-gray-900 leading-snug">{notification.title}</p>
										<p class="mt-0.5 line-clamp-2 text-xs text-gray-600">{notification.message}</p>
										<p class="mt-1 text-[11px] text-gray-400">{formatRelativeTime(notification.createdAt)}</p>
									</div>
									{#if !notification.isRead}
										<span class="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-pink-500"></span>
									{/if}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<!-- Divider before avatar -->
		<div class="mx-2 h-6 w-px bg-gray-200"></div>

		{#if $user}
			<div class="relative" data-topnav-dropdown>
				<button
					onclick={(e) => { e.stopPropagation(); profileOpen = !profileOpen; notifOpen = false; }}
					class="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-all duration-200 hover:bg-pink-50"
					aria-label="Account menu"
					aria-expanded={profileOpen}
				>
					<div class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-linear-to-br from-pink-100 to-pink-50 border-2 border-pink-200 text-pink-700 text-xs font-semibold shadow-sm">
						{#if $user.profilePhotoUrl}
							<img src={$user.profilePhotoUrl} alt="{$user.firstName} {$user.lastName}" class="h-full w-full object-cover" />
						{:else}
							{initials($user.firstName, $user.lastName)}
						{/if}
					</div>
					<span class="hidden max-w-30 truncate text-sm font-medium text-gray-900 sm:block">
						{$user.firstName} {$user.lastName}
					</span>
					<ChevronDown size={14} strokeWidth={2} class="hidden text-gray-400 transition-transform duration-200 sm:block {profileOpen ? 'rotate-180' : ''}" />
				</button>

				{#if profileOpen}
					<div
						class="absolute right-0 top-full mt-2 w-56 rounded-xl border border-gray-200 bg-white py-1 shadow-lg"
						role="menu"
					>
						<div class="border-b border-gray-100 px-4 py-3">
							<p class="truncate text-sm font-semibold text-gray-900">{$user.firstName} {$user.lastName}</p>
							<p class="truncate text-xs text-gray-500">{$user.email}</p>
						</div>
						<a href="/admin/account/profile" onclick={() => profileOpen = false} role="menuitem" class="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition-colors hover:bg-pink-50 hover:text-pink-600">
							<User size={15} class="text-gray-400" /> Profile
						</a>
						<a href="/admin/account/settings" onclick={() => profileOpen = false} role="menuitem" class="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition-colors hover:bg-pink-50 hover:text-pink-600">
							<Settings size={15} class="text-gray-400" /> Settings
						</a>
						<a href="/admin/activity-logs" onclick={() => profileOpen = false} role="menuitem" class="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition-colors hover:bg-pink-50 hover:text-pink-600">
							<History size={15} class="text-gray-400" /> Activity Logs
						</a>

						<div class="my-1 border-t border-gray-100"></div>
						<button onclick={() => { profileOpen = false; signOutOpen = true; }} role="menuitem" class="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-red-600 transition-colors hover:bg-red-50">
							<LogOut size={15} /> Sign out
						</button>
					</div>
				{/if}
			</div>
		{/if}
	</div>
</header>
{/if}

<SignOutModal
	open={signOutOpen}
	onconfirm={logout}
	oncancel={() => (signOutOpen = false)}
/>
