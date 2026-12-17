<!--
  Donut with a legend (the custodian's "Open requests by stage", preview
  `donutOf`). Each slice's number and share are written next to its colour, so
  it reads without telling colours apart. Pointing at a slice or a label
  highlights it and shows its number in the middle.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Segment {
		label: string;
		value: number;
		href?: string | null;
	}
	interface Props {
		segments: Segment[];
		/** Words under the total, e.g. "open requests". */
		center: string;
		/** Line under the legend (a warning or a note). */
		note?: Snippet;
	}
	let { segments, center, note }: Props = $props();

	const R = 62, C = 2 * Math.PI * R;
	const total = $derived(segments.reduce((a, s) => a + s.value, 0));
	const arcs = $derived.by(() => {
		let at = 0;
		return segments.map((s, k) => {
			const len = total ? (s.value / total) * C : 0;
			const gap = segments.filter((x) => x.value > 0).length > 1 ? 2 : 0;
			const arc = { k, len, dash: `${Math.max(0, len - gap).toFixed(2)} ${(C - len + gap).toFixed(2)}`, offset: (-at).toFixed(2) };
			at += len;
			return arc;
		});
	});
	let on = $state<number | null>(null);
	const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0);
	/** A share that rounds to 0 but is not empty reads "<1%", never "0%". */
	const pctLabel = (v: number) => (v > 0 && pct(v) === 0 ? '<1%' : `${pct(v)}%`);
</script>

<div class="donutwrap" class:hov={on !== null} role="group" aria-label="{total} {center}">
	<div class="donut">
		<svg viewBox="0 0 160 160" aria-hidden="true">
			<circle class="track" r={R} cx="80" cy="80" />
			<g transform="rotate(-90 80 80)">
				{#each arcs as a (a.k)}
					{#if a.len > 0}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<circle class="seg s{a.k + 1}" class:on={on === a.k} r={R} cx="80" cy="80" stroke-dasharray={a.dash} stroke-dashoffset={a.offset} onpointerenter={() => (on = a.k)} onpointerleave={() => (on = null)} />
					{/if}
				{/each}
			</g>
		</svg>
		<div class="dc">
			<b>{on === null ? total : segments[on].value}</b>
			<span>{on === null ? center : segments[on].label.toLowerCase()}</span>
		</div>
	</div>
	<div class="dlegend">
		{#each segments as s, k (s.label)}
			<svelte:element
				this={s.href ? 'a' : 'div'}
				href={s.href ?? undefined}
				class="dl s{k + 1}"
				class:on={on === k}
				role={s.href ? undefined : 'listitem'}
				onpointerenter={() => (on = k)}
				onpointerleave={() => (on = null)}
				onfocus={() => (on = k)}
				onblur={() => (on = null)}
			>
				<i class="sw"></i><span>{s.label}</span><b>{s.value}</b><small>{pctLabel(s.value)}</small>
			</svelte:element>
		{/each}
	</div>
</div>
{@render note?.()}
