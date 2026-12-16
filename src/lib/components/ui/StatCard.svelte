<script lang="ts">
	/**
	 * The one stat card used on every page (Part 4.1, shared building blocks).
	 *
	 * Follows common design-system guidance for single-number tiles
	 * (Shopify metric card, Adobe Spectrum "big number", Maersk big-number chart):
	 * - a label, one number and an optional short context line, nothing else;
	 * - the same neutral style and number size on every card;
	 * - color only when something needs attention: a small dot next to the label,
	 *   always paired with the label's words, never color alone;
	 * - a card that filters the list shows a clear selected state (pink outline).
	 * While loading, the label stays visible and only the number is a placeholder,
	 * so every page loads the same way.
	 */
	import { getContext, type Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	type Tone = 'neutral' | 'attention' | 'critical' | 'good';

	interface Props extends Omit<HTMLButtonAttributes, 'value'> {
		label: string;
		value?: string | number | null;
		/** One short line under the number, e.g. "3 active · 1 archived". */
		hint?: string | null;
		/** Shows a colored dot when the number is above zero. */
		tone?: Tone;
		/** Filter cards: the card whose filter is on. */
		active?: boolean;
		loading?: boolean;
		/** Link cards: opens this page. */
		href?: string | null;
		onclick?: (e: MouseEvent) => void;
		/** Custom content in place of the number (e.g. a small bar). */
		children?: Snippet;
	}

	let { label, value = null, hint = null, tone = 'neutral', active = false, loading = false, href = null, onclick, children, class: extra = '', ...rest }: Props = $props();

	const DOT: Record<Tone, string> = {
		neutral: '',
		attention: 'bg-amber-500',
		critical: 'bg-red-500',
		good: 'bg-emerald-500'
	};
	const showDot = $derived(tone !== 'neutral' && !loading && Number(value ?? 0) > 0);
	/** Inside a StatBar the card becomes one cell of the strip (no own border). */
	const inBar = getContext<boolean>('stat-bar') === true;
	const base = inBar
		? 'stat-cell group flex min-h-[84px] w-full flex-col justify-start bg-white px-4 py-3.5 text-left sm:min-h-[96px] sm:px-5 sm:py-4'
		: 'group flex min-h-[88px] w-full flex-col justify-start rounded-xl border bg-white p-4 text-left sm:min-h-[104px] sm:p-5';
	const stateClass = $derived(
		inBar
			? active
				? 'stat-cell-active bg-pink-50/60'
				: onclick || href
					? 'transition-colors hover:bg-gray-50'
					: ''
			: active
			? 'border-pink-500 ring-1 ring-pink-500'
			: onclick || href
				? 'border-gray-200 transition-colors hover:border-gray-300 hover:bg-gray-50'
				: 'border-gray-200'
	);
</script>

{#snippet inner()}
	<span class="flex items-start gap-1.5">
		{#if showDot}<span class="mt-1.5 h-2 w-2 shrink-0 rounded-full {DOT[tone]}" aria-hidden="true"></span>{/if}
		<span class="line-clamp-2 text-xs leading-snug font-medium text-gray-700 sm:text-sm">{label}</span>
	</span>
	{#if children}
		{@render children()}
	{:else if loading}
		<span class="mt-3 block h-7 w-14 animate-pulse rounded-md bg-gray-200 sm:h-8" aria-hidden="true"></span>
		<span class="sr-only">Loading</span>
	{:else}
		<span class="mt-2 block">
			<span class="block text-2xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-3xl">{value ?? '—'}</span>
			{#if hint}<span class="mt-1 block truncate text-xs text-gray-600">{hint}</span>{/if}
		</span>
	{/if}
{/snippet}

{#if href}
	<a
		{href}
		class="{base} {stateClass} focus-visible:ring-2 focus-visible:ring-pink-500/40 focus-visible:outline-none {extra}"
		{...(rest as Record<string, unknown>)}
	>
		{@render inner()}
	</a>
{:else if onclick}
	<button
		type="button"
		{onclick}
		aria-pressed={active}
		class="{base} {stateClass} cursor-pointer focus-visible:ring-2 focus-visible:ring-pink-500/40 focus-visible:outline-none {extra}"
		{...rest}
	>
		{@render inner()}
	</button>
{:else}
	<div class="{base} {stateClass} {extra}" {...(rest as Record<string, unknown>)}>
		{@render inner()}
	</div>
{/if}
