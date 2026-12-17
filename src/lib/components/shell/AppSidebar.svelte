<script lang="ts">
	/**
	 * The one sidebar every role uses (the custodian's look).
	 * 1024px and up: full width, or icons only when folded.
	 * 600–1023px: an icon rail.
	 * Under 600px: a drawer opened by More in the bottom bar, with the account links too.
	 */
	import { page } from '$app/stores';
	import logo from '$lib/assets/CHTM_LOGO-96.webp';
	import { shellCollapsed, shellMenuOpen } from '$lib/stores/shell';
	import { NAV, isActivePath, type ShellRole, type BadgeKey } from './navConfig';
	import { ChevronsLeft, Bell, User, LogOut } from 'lucide-svelte';

	interface Props {
		role: ShellRole;
		badges: Partial<Record<BadgeKey, number>>;
		unread: number;
		onsignout: () => void;
	}
	let { role, badges, unread, onsignout }: Props = $props();

	const nav = $derived(NAV[role]);
	const close = () => shellMenuOpen.set(false);
	const badgeTip: Record<BadgeKey, (n: number) => string> = {
		needsYou: (n) => `${n} request${n === 1 ? '' : 's'} need you`,
		walkInsOut: (n) => `${n} walk-in${n === 1 ? '' : 's'} still out`,
		cart: (n) => `${n} piece${n === 1 ? '' : 's'} in your request`
	};
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && close()} />

{#if $shellMenuOpen}
	<button type="button" class="scrim" onclick={close} aria-label="Close the menu"></button>
{/if}

<aside class="rd sb" class:folded={$shellCollapsed} class:open={$shellMenuOpen} aria-label="Main menu">
	<div class="brand">
		<span class="logo"><img src={logo} alt="" width="28" height="28" /></span>
		<div class="lbl">
			<b>{nav.title}</b>
			<small>{nav.subtitle}</small>
		</div>
		<button
			type="button"
			class="fold"
			onclick={() => shellCollapsed.update((v) => !v)}
			aria-label={$shellCollapsed ? 'Expand the menu' : 'Collapse the menu'}
			title={$shellCollapsed ? 'Expand the menu' : 'Collapse the menu'}
		>
			<ChevronsLeft size={18} strokeWidth={2.25} />
		</button>
	</div>

	<nav>
		{#each nav.groups as group (group.title)}
			<p class="grp lbl">{group.title}</p>
			{#each group.items as item (item.href)}
				{@const active = isActivePath($page.url.pathname, item.href)}
				{@const n = item.badge ? (badges[item.badge] ?? 0) : 0}
				{@const Icon = item.icon}
				<a
					href={item.href}
					class:on={active}
					aria-current={active ? 'page' : undefined}
					onclick={close}
					title={n && item.badge ? `${item.name} · ${badgeTip[item.badge](n)}` : item.name}
				>
					<Icon size={20} strokeWidth={active ? 2.25 : 1.9} />
					<span class="lbl">{item.name}</span>
					{#if n > 0}<span class="cnt">{n > 99 ? '99+' : n}</span>{/if}
				</a>
			{/each}
		{/each}

		<!-- Phones: the drawer is the only full menu, so the account links live here too. -->
		<div class="acct">
			<p class="grp">Account</p>
			<a href={nav.notifications} class:on={isActivePath($page.url.pathname, nav.notifications)} onclick={close}>
				<Bell size={20} strokeWidth={1.9} /><span>Notifications</span>{#if unread > 0}<span class="cnt">{unread > 99 ? '99+' : unread}</span>{/if}
			</a>
			{#each nav.account as link (link.href)}
				<a href={link.href} class:on={isActivePath($page.url.pathname, link.href)} onclick={close}>
					<User size={20} strokeWidth={1.9} /><span>{link.name}</span>
				</a>
			{/each}
			<button type="button" class="out" onclick={() => { close(); onsignout(); }}>
				<LogOut size={20} strokeWidth={1.9} /><span>Sign out</span>
			</button>
		</div>
	</nav>
</aside>

<style>
	.sb {
		position: fixed;
		inset: 0 auto 0 0;
		z-index: 50;
		width: 288px;
		display: flex;
		flex-direction: column;
		background: var(--card);
		border-right: 1px solid var(--line);
		transition: width 0.2s ease, transform 0.22s ease;
	}
	.brand {
		height: 64px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 0 14px 0 18px;
		border-bottom: 1px solid var(--line);
		position: relative;
	}
	.logo {
		width: 40px;
		height: 40px;
		flex-shrink: 0;
		border-radius: 10px;
		background: #fff;
		box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12);
		display: grid;
		place-items: center;
	}
	.brand .lbl {
		min-width: 0;
		flex: 1;
	}
	.brand b {
		display: block;
		font-size: 17px;
		line-height: 1.2;
		color: var(--text);
		white-space: nowrap;
	}
	.brand small {
		display: block;
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.fold {
		width: 34px;
		height: 34px;
		border-radius: 9px;
		border: 0;
		background: none;
		color: var(--muted);
		display: grid;
		place-items: center;
		cursor: pointer;
		flex-shrink: 0;
	}
	.fold:hover {
		background: var(--sel);
		color: var(--pink);
	}
	nav {
		flex: 1;
		overflow-y: auto;
		overflow-x: hidden;
		padding: 14px 12px;
	}
	.grp {
		margin: 12px 0 6px;
		padding: 0 12px;
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
		white-space: nowrap;
	}
	nav > .grp:first-child {
		margin-top: 0;
	}
	nav a,
	.out {
		position: relative;
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 42px;
		padding: 0 12px;
		margin-bottom: 2px;
		border-radius: 10px;
		color: var(--text2);
		font-size: 14px;
		font-weight: 500;
		text-decoration: none;
		transition: background 0.12s, color 0.12s;
		white-space: nowrap;
	}
	nav a :global(svg),
	.out :global(svg) {
		flex-shrink: 0;
		color: var(--muted);
	}
	nav a:hover {
		background: var(--soft);
		color: var(--text);
	}
	nav a.on {
		background: var(--sel);
		color: var(--pink);
		font-weight: 600;
	}
	nav a.on :global(svg) {
		color: var(--pink);
	}
	nav a.on::before {
		content: '';
		position: absolute;
		left: -12px;
		top: 9px;
		bottom: 9px;
		width: 3px;
		border-radius: 0 3px 3px 0;
		background: var(--pink);
	}
	.cnt {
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
	.acct {
		display: none;
	}
	.out {
		width: 100%;
		border: 0;
		background: none;
		cursor: pointer;
		color: var(--red);
	}
	.out :global(svg) {
		color: var(--red);
	}
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 49;
		border: 0;
		background: rgba(15, 23, 42, 0.45);
	}

	/* Laptop, folded to icons */
	@media (min-width: 1024px) {
		.sb.folded {
			width: 80px;
		}
		.sb.folded .lbl,
		.sb.folded .grp {
			display: none;
		}
		.sb.folded .brand {
			justify-content: center;
			padding: 0;
		}
		.sb.folded .fold {
			position: absolute;
			right: -16px;
			top: 15px;
			border: 1px solid var(--line2);
			background: var(--card);
			border-radius: 50%;
			transform: rotate(180deg);
			box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12);
		}
		.sb.folded nav a {
			justify-content: center;
			padding: 0;
		}
		.sb.folded .cnt {
			position: absolute;
			top: 3px;
			right: 6px;
			min-width: 17px;
			height: 17px;
			font-size: 10px;
			padding: 0 4px;
		}
	}
	/* Tablet: icon rail */
	@media (min-width: 600px) and (max-width: 1023px) {
		.sb {
			width: 76px;
		}
		.lbl,
		.grp,
		.fold {
			display: none;
		}
		.brand {
			justify-content: center;
			padding: 0;
		}
		nav {
			padding: 12px 10px;
		}
		nav a {
			justify-content: center;
			padding: 0;
			min-height: 46px;
		}
		nav a.on::before {
			left: -10px;
		}
		.cnt {
			position: absolute;
			top: 3px;
			right: 4px;
			min-width: 17px;
			height: 17px;
			font-size: 10px;
			padding: 0 4px;
		}
	}
	/* Phone: drawer */
	@media (max-width: 599px) {
		.sb {
			width: min(300px, 86vw);
			transform: translateX(-102%);
			box-shadow: 0 0 40px rgba(15, 23, 42, 0.25);
		}
		.sb.open {
			transform: none;
		}
		.fold {
			display: none;
		}
		.acct {
			display: block;
			margin-top: 10px;
			padding-top: 6px;
			border-top: 1px solid var(--line);
		}
		nav a,
		.out {
			min-height: 46px;
		}
	}
</style>
