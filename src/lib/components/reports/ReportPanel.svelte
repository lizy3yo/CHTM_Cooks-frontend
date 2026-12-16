<script module lang="ts">
	/** What the side panel shows for one row: a title, then labelled sections. */
	export interface PanelRow {
		label: string;
		value: string;
		tone?: 'red' | 'amber' | 'green';
	}
	export interface PanelSection {
		title?: string;
		rows?: PanelRow[];
		/** Plain lines, one per entry (items borrowed, for example). */
		lines?: string[];
		note?: string;
	}
	export interface PanelDetail {
		title: string;
		subtitle?: string;
		badge?: { label: string; cls: string };
		sections: PanelSection[];
		action?: { label: string; href?: string; onclick?: () => void };
	}
</script>

<script lang="ts">
	/**
	 * Report row details: a panel that slides in from the right. The list stays
	 * where it is; Esc, the × button or a click outside closes it.
	 */
	import { fly, fade } from 'svelte/transition';
	import { X } from 'lucide-svelte';

	interface Props {
		detail: PanelDetail | null;
		onclose: () => void;
	}
	let { detail, onclose }: Props = $props();

	let panel = $state<HTMLElement | null>(null);
	const TONE = { red: 'text-red-700', amber: 'text-amber-700', green: 'text-emerald-700' };

	$effect(() => {
		if (!detail) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onclose();
		};
		document.addEventListener('keydown', onKey);
		queueMicrotask(() => panel?.focus());
		return () => document.removeEventListener('keydown', onKey);
	});
</script>

{#if detail}
	<div class="fixed inset-0 z-50" role="presentation">
		<button type="button" class="absolute inset-0 h-full w-full cursor-default bg-gray-900/30" aria-label="Close details" onclick={onclose} transition:fade={{ duration: 150 }}></button>
		<div
			bind:this={panel}
			role="dialog"
			aria-modal="true"
			aria-labelledby="report-panel-title"
			tabindex="-1"
			class="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-2xl focus:outline-none"
			transition:fly={{ x: 420, duration: 200 }}
		>
			<div class="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
				<div class="min-w-0">
					<h2 id="report-panel-title" class="text-lg font-semibold text-gray-900">{detail.title}</h2>
					{#if detail.subtitle}<p class="mt-0.5 text-sm text-gray-600">{detail.subtitle}</p>{/if}
					{#if detail.badge}<span class="mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ring-1 {detail.badge.cls}">{detail.badge.label}</span>{/if}
				</div>
				<button type="button" onclick={onclose} class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 hover:text-gray-900" aria-label="Close">
					<X size={18} />
				</button>
			</div>
			<div class="flex-1 space-y-5 overflow-y-auto px-5 py-4">
				{#each detail.sections as section, i (i)}
					<section>
						{#if section.title}<h3 class="text-xs font-semibold tracking-wide text-gray-600 uppercase">{section.title}</h3>{/if}
						{#if section.lines?.length}
							<ul class="mt-2 space-y-1 text-sm text-gray-900">
								{#each section.lines as line, j (j)}<li>{line}</li>{/each}
							</ul>
						{/if}
						{#if section.rows?.length}
							<dl class="mt-1 divide-y divide-gray-100">
								{#each section.rows as row, j (j)}
									<div class="flex items-start justify-between gap-4 py-2 text-sm">
										<dt class="shrink-0 text-gray-600">{row.label}</dt>
										<dd class="text-right font-medium {row.tone ? TONE[row.tone] : 'text-gray-900'}">{row.value}</dd>
									</div>
								{/each}
							</dl>
						{/if}
						{#if section.note}<p class="mt-2 text-sm text-gray-700">{section.note}</p>{/if}
					</section>
				{/each}
			</div>
			{#if detail.action}
				<div class="border-t border-gray-200 px-5 py-3">
					{#if detail.action.href}
						<a href={detail.action.href} class="flex min-h-10 w-full items-center justify-center rounded-lg bg-pink-600 px-4 text-sm font-semibold text-white hover:bg-pink-700">{detail.action.label}</a>
					{:else}
						<button type="button" onclick={() => { detail?.action?.onclick?.(); onclose(); }} class="flex min-h-10 w-full items-center justify-center rounded-lg bg-pink-600 px-4 text-sm font-semibold text-white hover:bg-pink-700">{detail.action.label}</button>
					{/if}
				</div>
			{/if}
		</div>
	</div>
{/if}
