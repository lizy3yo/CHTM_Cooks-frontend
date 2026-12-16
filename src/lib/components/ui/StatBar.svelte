<script lang="ts">
	/**
	 * Metrics bar: a row of StatCards in one white strip with thin dividers
	 * (the Shopify "metrics bar" pattern), used on every page that shows numbers.
	 * Cards inside switch to the strip style through context. On narrow screens
	 * the strip wraps into rows; the dividers come from each cell's hairline,
	 * so an empty last cell stays plain white.
	 */
	import { setContext, type Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	interface Props extends HTMLAttributes<HTMLDivElement> {
		children?: Snippet;
	}
	let { class: extra = '', children, ...rest }: Props = $props();
	setContext('stat-bar', true);
</script>

<div class="stat-bar grid overflow-hidden rounded-xl border border-gray-200 bg-white {extra}" {...rest}>
	{@render children?.()}
</div>
