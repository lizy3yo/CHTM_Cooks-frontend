<!--
  Filter chips at the top of a dashboard card (the preview's `.dseg`): one row of
  equal buttons with a count each. On phones the row scrolls inside itself.
-->
<script lang="ts">
	interface Option {
		id: string;
		label: string;
		count?: number;
	}
	interface Props {
		options: Option[];
		current: string;
		label: string;
		onpick: (id: string) => void;
	}
	let { options, current, label, onpick }: Props = $props();
</script>

<div class="dseg" role="group" aria-label={label}>
	{#each options as o (o.id)}
		<button type="button" class:on={current === o.id} aria-pressed={current === o.id} onclick={() => onpick(o.id)}>
			{o.label}
			{#if o.count !== undefined}<span class="n">{o.count}</span>{/if}
		</button>
	{/each}
</div>
