<!--
  RecordLink
  A request number, name or case shown inside other text or a row: clicking
  it opens that record's details panel (DetailsHost), without also clicking
  the row it sits in.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { openDetails, type DetailKind } from '$lib/stores/details.svelte';

	interface Props {
		kind: DetailKind;
		id: string | number | null | undefined;
		/** Read out to screen readers, e.g. "Open REQ-1A2B3C". */
		label?: string;
		class?: string;
		children: Snippet;
	}
	let { kind, id, label, class: extra = '', children }: Props = $props();
</script>

{#if id !== null && id !== undefined && id !== ''}
	<button
		type="button"
		class="reflink {extra}"
		aria-label={label}
		onclick={(e) => {
			e.preventDefault();
			e.stopPropagation();
			openDetails(kind, id);
		}}
		onkeydown={(e) => e.stopPropagation()}>{@render children()}</button
	>
{:else}
	<span class={extra}>{@render children()}</span>
{/if}

<style>
	.reflink {
		display: inline;
		padding: 0;
		margin: 0;
		border: 0;
		background: none;
		font: inherit;
		color: inherit;
		text-align: inherit;
		cursor: pointer;
		border-radius: 3px;
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, currentColor 30%, transparent);
		text-underline-offset: 3px;
		transition: text-decoration-color 0.12s, color 0.12s;
	}
	.reflink:hover {
		color: #db2777;
		text-decoration-color: currentColor;
	}
	:global(html.dark) .reflink:hover {
		color: #f472b6;
	}
	.reflink:focus-visible {
		outline: 2px solid #f472b6;
		outline-offset: 2px;
	}
</style>
