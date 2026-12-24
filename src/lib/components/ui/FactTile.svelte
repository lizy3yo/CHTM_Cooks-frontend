<!--
  FactTile
  One fact in a details panel's grid (.pfacts): a small label over its value.
  With `onclick` the whole tile opens the records behind it; the button covers
  the tile so the label and value stay plain, readable text.
-->
<script lang="ts">
	import { ChevronRight } from 'lucide-svelte';

	interface Props {
		label: string;
		value: string | number;
		/** Extra class on the value, e.g. `c-red`. */
		tone?: string;
		onclick?: () => void;
	}
	let { label, value, tone = '', onclick }: Props = $props();
</script>

<div class:click={!!onclick}>
	<dt>{label}{#if onclick}<ChevronRight size={14} class="kchev" />{/if}</dt>
	<dd class={tone}>{value}{#if onclick}<button type="button" class="pfgo" aria-label="{label}: {value}. See the list" {onclick}></button>{/if}</dd>
</div>
