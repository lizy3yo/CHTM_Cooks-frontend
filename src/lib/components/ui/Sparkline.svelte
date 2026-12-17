<!--
  Sparkline
  A small trend line for a number card (Stripe, Linear). Decorative: the card's
  number and its change say the same thing in words.
-->
<script lang="ts">
	interface Props {
		values: number[];
		/** CSS colour of the line. */
		color?: string;
		width?: number;
		height?: number;
		title?: string;
	}

	let { values, color = '#db2777', width = 72, height = 26, title = '' }: Props = $props();

	const points = $derived.by(() => {
		if (values.length < 2) return '';
		const max = Math.max(...values);
		const min = Math.min(...values);
		const span = max - min || 1;
		return values
			.map((v, i) => {
				const x = (i / (values.length - 1)) * (width - 4) + 2;
				const y = height - 3 - ((v - min) / span) * (height - 6);
				return `${x.toFixed(1)},${y.toFixed(1)}`;
			})
			.join(' ');
	});
	const last = $derived(points.split(' ').pop()?.split(',') ?? ['0', '0']);
</script>

{#if points}
	<svg {width} {height} viewBox="0 0 {width} {height}" class="shrink-0 overflow-visible" role={title ? 'img' : undefined} aria-label={title || undefined} aria-hidden={title ? undefined : 'true'}>
		<polyline points={points} fill="none" stroke={color} stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" />
		<circle cx={last[0]} cy={last[1]} r="2.5" fill={color} />
	</svg>
{/if}
