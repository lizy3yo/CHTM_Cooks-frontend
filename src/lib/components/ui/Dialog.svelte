<script lang="ts">
	/**
	 * Centred dialog in the redesign style (preview `.modal`): a coloured icon
	 * that says what kind of action it is, an optional card naming the record
	 * being acted on, optional numbered steps, the body as a two-column form
	 * grid, and a footer whose main button names the result.
	 */
	import type { Snippet } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { X } from 'lucide-svelte';
	import '$lib/styles/redesign.css';

	const TONES: Record<string, string> = {
		pink: '#db2777',
		red: '#dc2626',
		amber: '#d97706',
		green: '#059669',
		blue: '#2563eb',
		teal: '#0d9488',
		indigo: '#4f46e5',
		violet: '#7c3aed',
		gray: '#6b7280'
	};

	interface Props {
		open: boolean;
		title: string;
		subtitle?: string;
		tone?: keyof typeof TONES;
		size?: '' | 'sm' | 'wide';
		danger?: boolean;
		/** The coloured icon in the header. */
		icon: Snippet;
		/** The record card under the header (`.mctx`). */
		context?: Snippet;
		steps?: string[];
		step?: number;
		children: Snippet;
		footer: Snippet;
		/** Left side of the footer. */
		note?: Snippet;
		onclose: () => void;
		/** Blocks closing while saving. */
		busy?: boolean;
	}

	let {
		open,
		title,
		subtitle,
		tone = 'pink',
		size = '',
		danger = false,
		icon,
		context,
		steps,
		step = 0,
		children,
		footer,
		note,
		onclose,
		busy = false
	}: Props = $props();

	let box = $state<HTMLDivElement | null>(null);

	function close() {
		if (!busy) onclose();
	}

	$effect(() => {
		if (!open) return;
		const before = document.activeElement as HTMLElement | null;
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			// only the topmost dialog closes
			const all = document.querySelectorAll('[data-rd-dialog]');
			if (all[all.length - 1] !== box) return;
			e.stopPropagation();
			close();
		};
		window.addEventListener('keydown', onKey, true);
		queueMicrotask(() => box?.querySelector<HTMLElement>('input:not([type=hidden]),select,textarea')?.focus({ preventScroll: true }) ?? box?.querySelector<HTMLElement>('.x')?.focus());
		return () => {
			window.removeEventListener('keydown', onKey, true);
			document.body.style.overflow = prev;
			before?.focus?.({ preventScroll: true });
		};
	});
</script>

{#if open}
	<button type="button" class="rd-mscrim" aria-label="Close" tabindex="-1" onclick={close} transition:fade={{ duration: 150 }}></button>
	<div
		bind:this={box}
		class="rd modal {size} {danger ? 'is-danger' : ''}"
		style="--tc:{TONES[tone] ?? TONES.pink}"
		role="dialog"
		aria-modal="true"
		aria-label={title}
		data-rd-dialog
		transition:scale={{ duration: 150, start: 0.97 }}
	>
		<div class="mh3">
			<span class="micon">{@render icon()}</span>
			<div class="mht">
				<h2>{title}</h2>
				{#if subtitle}<p class="psub">{subtitle}</p>{/if}
			</div>
			<button type="button" class="x" aria-label="Close" onclick={close} disabled={busy}><X size={18} /></button>
		</div>
		{#if context}<div class="mctxw"><div class="mctx">{@render context()}</div></div>{/if}
		{#if steps?.length}
			<ol class="stepper2">
				{#each steps as s, i (s)}
					<li class={i === step ? 'on' : i < step ? 'done' : ''}><span>{i + 1}</span><b>{s}</b></li>
				{/each}
			</ol>
		{/if}
		<div class="mb">{@render children()}</div>
		<div class="mf">
			{#if note}<span class="fn">{@render note()}</span>{/if}
			<div>{@render footer()}</div>
		</div>
	</div>
{/if}
