<script lang="ts">
	/**
	 * The one top bar every role uses.
	 * Phones: logo and page name. Tablets: page name. Laptops: today's date and time.
	 * Right side: dark mode, QR scan (staff who hand out equipment), notifications, account menu.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { user } from '$lib/stores/auth';
	import { themeStore } from '$lib/stores/theme';
	import { notificationsAPI, watchNotifications, type NotificationRecord } from '$lib/api/notifications';
	import logo from '$lib/assets/CHTM_LOGO-96.webp';
	import { Moon, Sun, Bell, ChevronDown, LogOut, ScanLine, CalendarDays } from 'lucide-svelte';
	import { NAV, pageTitle, type ShellRole } from './navConfig';

	interface Props {
		role: ShellRole;
		onscan: () => void;
		onsignout: () => void;
		onunread: (n: number) => void;
	}
	let { role, onscan, onsignout, onunread }: Props = $props();

	const nav = $derived(NAV[role]);
	const title = $derived(pageTitle(role, $page.url.pathname));

	let profileOpen = $state(false);
	let notifOpen = $state(false);
	let recent = $state<NotificationRecord[]>(notificationsAPI.peekCachedList(5, 0)?.notifications ?? []);
	let unread = $state(notificationsAPI.peekCachedList(5, 0)?.unreadCount ?? 0);
	let loading = $state(false);
	let now = $state(new Date());

	$effect(() => onunread(unread));

	async function load(force = false) {
		loading = recent.length === 0;
		try {
			const data = await notificationsAPI.list(5, 0, { forceRefresh: force });
			recent = data.notifications;
			unread = data.unreadCount;
		} catch {
			// Keep what is shown.
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		const tick = setInterval(() => (now = new Date()), 30000);
		void load();
		const stop = watchNotifications(() => void load());
		const safety = setInterval(() => void load(), 60000);
		return () => {
			clearInterval(tick);
			clearInterval(safety);
			stop();
		};
	});

	const dateTime = $derived(
		now.toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
	);

	function initials(first?: string, last?: string): string {
		return `${first?.charAt(0) ?? ''}${last?.charAt(0) ?? ''}`.toUpperCase() || '?';
	}
	function ago(value: string): string {
		const m = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
		if (m < 1) return 'Just now';
		if (m < 60) return `${m} min ago`;
		const h = Math.floor(m / 60);
		if (h < 24) return `${h} h ago`;
		return `${Math.floor(h / 24)} d ago`;
	}
	async function openNotification(n: NotificationRecord) {
		if (!n.isRead) await notificationsAPI.markAsRead(n.id);
		notifOpen = false;
		void load(true);
		if (n.link) goto(n.link);
	}
	function onWindowClick(e: MouseEvent) {
		if (!(e.target as HTMLElement).closest('[data-topnav-dropdown]')) {
			profileOpen = false;
			notifOpen = false;
		}
	}
</script>

<!-- Room for the fixed top bar, in server-rendered CSS so the page does not jump. -->
<svelte:head>
	<style>
		body { padding-top: 4rem; }
	</style>
</svelte:head>
<svelte:window onclick={onWindowClick} onkeydown={(e) => e.key === 'Escape' && ((profileOpen = false), (notifOpen = false))} />

<header class="rd tb">
	<a class="mbrand" href={nav.home} aria-label="{nav.title} home">
		<span class="logo"><img src={logo} alt="" width="22" height="22" /></span>
	</a>
	<b class="ptitle">{title}</b>
	<span class="when"><CalendarDays size={15} strokeWidth={1.75} />{dateTime}</span>

	<div class="right">
		<button type="button" class="ib" onclick={() => themeStore.toggle()} aria-label={$themeStore === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={$themeStore === 'dark' ? 'Light mode' : 'Dark mode'}>
			{#if $themeStore === 'dark'}<Sun size={18} strokeWidth={1.75} />{:else}<Moon size={18} strokeWidth={1.75} />{/if}
		</button>
		{#if nav.canScan}
			<button type="button" class="ib scan" onclick={onscan} aria-label="Scan a QR code" title="Scan a QR code"><ScanLine size={18} strokeWidth={1.75} /></button>
		{/if}

		<div class="dd" data-topnav-dropdown>
			<button
				type="button"
				class="ib"
				onclick={(e) => { e.stopPropagation(); notifOpen = !notifOpen; profileOpen = false; if (notifOpen) void load(); }}
				aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
				aria-expanded={notifOpen}
				title="Notifications"
			>
				<Bell size={18} strokeWidth={1.75} />
				{#if unread > 0}<span class="bd">{Math.min(unread, 99)}</span>{/if}
			</button>
			{#if notifOpen}
				<div class="pop notif" role="dialog" aria-label="Notifications">
					<div class="ph"><b>Notifications</b><a href={nav.notifications} onclick={() => (notifOpen = false)}>See all</a></div>
					{#if loading}
						<p class="none">Loading notifications…</p>
					{:else if recent.length === 0}
						<p class="none"><Bell size={26} />No notifications yet</p>
					{:else}
						<div class="list">
							{#each recent as n (n.id)}
								{@const photo = n.metadata?.actorPhotoUrl as string | undefined}
								{@const actor = n.metadata?.actorName as string | undefined}
								<button type="button" class="nrow" class:unread={!n.isRead} onclick={() => openNotification(n)}>
									{#if photo}<img src={photo} alt="" class="nav" />{:else}<span class="nav">{(actor ?? n.title).charAt(0).toUpperCase()}</span>{/if}
									<span class="nt"><b>{n.title}</b><small>{n.message}</small><em>{ago(n.createdAt)}</em></span>
									{#if !n.isRead}<i class="dot"></i>{/if}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<span class="vsep"></span>

		{#if $user}
			<div class="dd" data-topnav-dropdown>
				<button type="button" class="me" onclick={(e) => { e.stopPropagation(); profileOpen = !profileOpen; notifOpen = false; }} aria-label="Account menu" aria-expanded={profileOpen}>
					<span class="av">
						{#if $user.profilePhotoUrl}<img src={$user.profilePhotoUrl} alt="" />{:else}{initials($user.firstName, $user.lastName)}{/if}
					</span>
					<span class="nm">{$user.firstName} {$user.lastName}</span>
					<ChevronDown size={14} strokeWidth={2} class="chev" />
				</button>
				{#if profileOpen}
					<div class="pop menu" role="menu">
						<div class="who"><b>{$user.firstName} {$user.lastName}</b><small>{$user.email}</small></div>
						<a href={nav.notifications} role="menuitem" onclick={() => (profileOpen = false)}>Notifications{#if unread > 0}<span class="cnt">{unread}</span>{/if}</a>
						{#each nav.account as link (link.href)}
							<a href={link.href} role="menuitem" onclick={() => (profileOpen = false)}>{link.name}</a>
						{/each}
						<button type="button" role="menuitem" class="out" onclick={() => { profileOpen = false; onsignout(); }}><LogOut size={15} />Sign out</button>
					</div>
				{/if}
			</div>
		{/if}
	</div>
</header>

<style>
	.tb {
		position: fixed;
		top: 0;
		right: 0;
		left: 288px;
		z-index: 30;
		height: 64px;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 24px 0 28px;
		background: color-mix(in srgb, var(--card) 92%, transparent);
		backdrop-filter: blur(8px);
		border-bottom: 1px solid var(--line);
		transition: left 0.2s ease;
	}
	:global(.shell-folded) .tb {
		left: 80px;
	}
	.mbrand,
	.ptitle {
		display: none;
	}
	.when {
		display: flex;
		align-items: center;
		gap: 7px;
		color: var(--muted);
		font-size: 13.5px;
		white-space: nowrap;
	}
	.right {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 2px;
	}
	.ib {
		position: relative;
		width: 40px;
		height: 40px;
		border-radius: 10px;
		border: 0;
		background: none;
		color: var(--text2);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.ib:hover {
		background: var(--sel);
		color: var(--pink);
	}
	.bd {
		position: absolute;
		top: 3px;
		right: 3px;
		min-width: 18px;
		height: 18px;
		padding: 0 4px;
		border-radius: 9px;
		background: var(--pink);
		color: #fff;
		font-size: 10.5px;
		font-weight: 700;
		display: grid;
		place-items: center;
		box-shadow: 0 0 0 2px var(--card);
	}
	.vsep {
		width: 1px;
		height: 26px;
		background: var(--line);
		margin: 0 8px;
	}
	.dd {
		position: relative;
	}
	.me {
		display: flex;
		align-items: center;
		gap: 9px;
		border: 0;
		background: none;
		padding: 4px 8px 4px 4px;
		border-radius: 10px;
		cursor: pointer;
		color: var(--text);
		font-size: 13.5px;
		font-weight: 500;
	}
	.me:hover {
		background: var(--sel);
	}
	.me :global(.chev) {
		color: var(--muted);
	}
	.av {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		overflow: hidden;
		flex-shrink: 0;
		display: grid;
		place-items: center;
		background: var(--sel);
		color: var(--pink);
		border: 2px solid color-mix(in srgb, var(--pink) 30%, transparent);
		font-size: 12px;
		font-weight: 700;
	}
	.av img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.nm {
		max-width: 160px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.pop {
		position: absolute;
		right: 0;
		top: calc(100% + 8px);
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 14px;
		box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
		z-index: 60;
	}
	.notif {
		width: 340px;
	}
	.ph {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 12px 16px;
		border-bottom: 1px solid var(--line);
	}
	.ph a {
		color: var(--pink);
		font-size: 13px;
		font-weight: 600;
		text-decoration: none;
	}
	.none {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		padding: 28px 16px;
		margin: 0;
		color: var(--muted);
		font-size: 13.5px;
	}
	.list {
		max-height: 340px;
		overflow-y: auto;
		padding: 6px 0;
	}
	.nrow {
		width: 100%;
		display: flex;
		gap: 11px;
		align-items: flex-start;
		text-align: left;
		padding: 10px 16px;
		border: 0;
		border-left: 3px solid transparent;
		background: none;
		cursor: pointer;
		color: var(--text);
	}
	.nrow:hover {
		background: var(--hover);
	}
	.nrow.unread {
		border-left-color: var(--pink);
		background: color-mix(in srgb, var(--sel) 60%, transparent);
	}
	.nav {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		flex-shrink: 0;
		object-fit: cover;
		display: grid;
		place-items: center;
		background: var(--sel);
		color: var(--pink);
		font-size: 12px;
		font-weight: 700;
	}
	.nt {
		min-width: 0;
		flex: 1;
	}
	.nt b {
		display: block;
		font-size: 13.5px;
		line-height: 1.35;
	}
	.nt small {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		color: var(--text2);
		font-size: 12.5px;
		margin-top: 2px;
	}
	.nt em {
		display: block;
		font-style: normal;
		color: var(--muted);
		font-size: 11.5px;
		margin-top: 3px;
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--pink);
		margin-top: 6px;
		flex-shrink: 0;
	}
	.menu {
		width: 240px;
		padding: 6px 0;
	}
	.who {
		padding: 10px 16px 12px;
		border-bottom: 1px solid var(--line);
		margin-bottom: 6px;
	}
	.who b,
	.who small {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.who small {
		color: var(--muted);
		font-size: 12.5px;
	}
	.menu a,
	.menu .out {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 40px;
		padding: 0 16px;
		color: var(--text2);
		font-size: 14px;
		text-decoration: none;
		border: 0;
		background: none;
		cursor: pointer;
	}
	.menu a:hover,
	.menu .out:hover {
		background: var(--hover);
		color: var(--text);
	}
	.menu .cnt {
		margin-left: auto;
		min-width: 20px;
		height: 20px;
		padding: 0 6px;
		border-radius: 10px;
		background: var(--pink);
		color: #fff;
		font-size: 11px;
		font-weight: 700;
		display: grid;
		place-items: center;
	}
	.menu .out {
		color: var(--red);
		border-top: 1px solid var(--line);
		margin-top: 6px;
	}

	@media (min-width: 600px) and (max-width: 1023px) {
		.tb,
		:global(.shell-folded) .tb {
			left: 76px;
			padding: 0 16px 0 22px;
		}
		.when {
			display: none;
		}
		.ptitle {
			display: block;
			font-size: 17px;
			color: var(--text);
		}
	}
	@media (max-width: 599px) {
		.tb,
		:global(.shell-folded) .tb {
			left: 0;
			padding: 0 8px 0 12px;
			gap: 8px;
		}
		.when,
		.scan,
		.vsep,
		.nm,
		.me :global(.chev) {
			display: none;
		}
		.mbrand {
			display: grid;
			place-items: center;
			flex-shrink: 0;
		}
		.mbrand .logo {
			width: 32px;
			height: 32px;
			border-radius: 9px;
			background: #fff;
			box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12);
			display: grid;
			place-items: center;
		}
		.ptitle {
			display: block;
			min-width: 0;
			font-size: 16px;
			color: var(--text);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		.me {
			padding: 4px;
		}
		.notif {
			position: fixed;
			left: 8px;
			right: 8px;
			top: 68px;
			width: auto;
		}
	}
</style>
