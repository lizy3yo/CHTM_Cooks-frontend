<!--
  SidePanel
  The details panel that slides in from the right when a row is clicked
  (Linear, Stripe, Shopify): the list stays in view behind it. One for every
  page. Matches the approved preview: a header tinted with the record's status
  colour and a 3px bar on top, a photo/face/icon, the title, a line under it
  and a status badge; the body scrolls; buttons sit at the bottom.
  Escape, the close button or a click on the dimmed page closes it.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { X } from 'lucide-svelte';
	import { fly, fade } from 'svelte/transition';
	import '$lib/styles/redesign.css';

	type Tone = 'pink' | 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'gray';

	interface Props {
		open: boolean;
		title: string;
		/** The line under the title (may hold small badges). */
		subtitle?: Snippet;
		tone?: Tone;
		onclose: () => void;
		/** Photo, avatar or icon shown before the title. */
		media?: Snippet;
		/** Status badge under the line. */
		badges?: Snippet;
		children: Snippet;
		/** Buttons pinned to the bottom. */
		footer?: Snippet;
		label?: string;
	}

	let { open, title, subtitle, tone = 'pink', onclose, media, badges, children, footer, label }: Props = $props();

	const TONES: Record<Tone, string> = {
		pink: '#db2777',
		green: '#059669',
		amber: '#d97706',
		red: '#dc2626',
		blue: '#2563eb',
		violet: '#7c3aed',
		gray: '#6b7280'
	};

	let panel = $state<HTMLElement | null>(null);
	let lastFocus: HTMLElement | null = null;

	$effect(() => {
		if (!open) return;
		lastFocus = document.activeElement as HTMLElement | null;
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		setTimeout(() => panel?.querySelector<HTMLElement>('[data-panel-close]')?.focus({ preventScroll: true }), 50);
		return () => {
			document.body.style.overflow = prev;
			lastFocus?.focus?.({ preventScroll: true });
		};
	});

	function onKey(e: KeyboardEvent) {
		if (!open || e.key !== 'Escape') return;
		// A dialog opened from the panel closes first.
		if (document.querySelector('[role="dialog"][aria-modal="true"]:not([data-side-panel])')) return;
		e.preventDefault();
		onclose();
	}
</script>

<svelte:window onkeydown={onKey} />

{#if open}
	<button type="button" class="rd-scrim" aria-label="Close details" tabindex="-1" onclick={onclose} transition:fade={{ duration: 150 }}></button>
	<aside
		bind:this={panel}
		class="rd panel"
		style="--tc:{TONES[tone]}"
		role="dialog"
		aria-modal="true"
		aria-label={label ?? title}
		data-side-panel
		transition:fly={{ x: 460, duration: 200, opacity: 1 }}
	>
		<div class="ph">
			<div class="phl">
				{#if media}{@render media()}{/if}
				<div class="min-w-0">
					<h2>{title}</h2>
					{#if subtitle}<p class="psub">{@render subtitle()}</p>{/if}
					{#if badges}{@render badges()}{/if}
				</div>
			</div>
			<button type="button" class="x" data-panel-close onclick={onclose} aria-label="Close"><X size={18} /></button>
		</div>
		<div class="pb">
			{@render children()}
		</div>
		{#if footer}
			<div class="pf">{@render footer()}</div>
		{/if}
	</aside>
{/if}
