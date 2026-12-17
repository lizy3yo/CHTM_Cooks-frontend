<script lang="ts">
	/**
	 * Phone navigation (under 600px): the role's four main pages, plus More,
	 * which opens the full menu as a drawer. The raised centre button is the
	 * student's Request or the custodian's QR scan.
	 */
	import { page } from '$app/stores';
	import { shellMenuOpen } from '$lib/stores/shell';
	import { MoreHorizontal } from 'lucide-svelte';
	import { NAV, isActivePath, type ShellRole, type BadgeKey } from './navConfig';

	interface Props {
		role: ShellRole;
		badges: Partial<Record<BadgeKey, number>>;
		moreBadge: number;
		onscan: () => void;
	}
	let { role, badges, moreBadge, onscan }: Props = $props();

	const bar = $derived(NAV[role].bar);
	const inBar = $derived(bar.some((b) => b.href && isActivePath($page.url.pathname, b.href)));
</script>

<nav class="rd bn" aria-label="Main">
	{#each bar as item (item.name)}
		{@const active = !!item.href && isActivePath($page.url.pathname, item.href)}
		{@const n = item.badge ? (badges[item.badge] ?? 0) : 0}
		{@const Icon = item.icon}
		{#if item.action === 'scan'}
			<button type="button" class="it mid" onclick={onscan} aria-label="Scan a QR code">
				<span class="bi"><Icon size={23} strokeWidth={2.25} /></span><span class="t">{item.name}</span>
			</button>
		{:else}
			<a href={item.href} class="it" class:mid={item.mid} class:on={active} aria-current={active ? 'page' : undefined} onclick={() => shellMenuOpen.set(false)}>
				<span class="bi"><Icon size={item.mid ? 23 : 21} strokeWidth={active || item.mid ? 2.25 : 1.9} />{#if n > 0}<i>{n > 99 ? '99+' : n}</i>{/if}</span>
				<span class="t">{item.name}</span>
			</a>
		{/if}
	{/each}
	<button
		type="button"
		class="it"
		class:on={!inBar || $shellMenuOpen}
		onclick={() => shellMenuOpen.update((v) => !v)}
		aria-label="More pages"
		aria-expanded={$shellMenuOpen}
	>
		<span class="bi"><MoreHorizontal size={21} strokeWidth={1.9} />{#if moreBadge > 0}<i>{moreBadge > 99 ? '99+' : moreBadge}</i>{/if}</span>
		<span class="t">More</span>
	</button>
</nav>

<style>
	.bn {
		display: none;
	}
	@media (max-width: 599px) {
		.bn {
			position: fixed;
			left: 0;
			right: 0;
			bottom: 0;
			z-index: 45;
			display: grid;
			grid-template-columns: repeat(5, 1fr);
			height: calc(62px + env(safe-area-inset-bottom));
			padding-bottom: env(safe-area-inset-bottom);
			background: color-mix(in srgb, var(--card) 96%, transparent);
			backdrop-filter: blur(10px);
			border-top: 1px solid var(--line);
		}
		.it {
			display: flex;
			flex-direction: column;
			align-items: center;
			justify-content: center;
			gap: 3px;
			min-height: 48px;
			border: 0;
			background: none;
			color: var(--muted);
			font: inherit;
			font-size: 11px;
			font-weight: 600;
			text-decoration: none;
			cursor: pointer;
		}
		.it.on {
			color: var(--pink);
		}
		.bi {
			position: relative;
			width: 46px;
			height: 28px;
			border-radius: 14px;
			display: grid;
			place-items: center;
		}
		.it.on .bi {
			background: var(--sel);
		}
		.it.mid .bi {
			width: 52px;
			height: 52px;
			border-radius: 50%;
			margin-top: -26px;
			background: var(--pink);
			color: #fff;
			border: 4px solid var(--card);
			box-shadow: 0 8px 18px color-mix(in srgb, var(--pink) 40%, transparent);
		}
		.it.mid.on .t {
			color: var(--pink);
		}
		.bi i {
			position: absolute;
			top: -5px;
			right: 0;
			min-width: 18px;
			height: 18px;
			padding: 0 4px;
			border-radius: 9px;
			background: var(--pink);
			color: #fff;
			font-size: 10.5px;
			font-style: normal;
			font-weight: 700;
			display: grid;
			place-items: center;
			border: 2px solid var(--card);
		}
		.it.mid .bi i {
			background: #111827;
			top: -4px;
			right: -6px;
		}
	}
</style>
