<!--
  Line chart with the period before as a dashed line (the custodian's borrowing
  chart, preview `lineChart`). Pointing at it shows a crosshair and both numbers;
  "Show as a table" lists every point for anyone who prefers numbers.
-->
<script lang="ts">
	interface Point {
		/** Short axis label, e.g. "Dec 7". */
		tick: string;
		/** Tooltip and table label, e.g. "Mon, Dec 7". */
		label: string;
		value: number;
		prev?: number;
	}
	interface Props {
		points: Point[];
		/** Series names: this period, and the period before when there is one. */
		names: [string, string?];
		aria: string;
		/** Fixed top of the scale (e.g. 100 for a score); otherwise rounded up from the data. */
		max?: number | null;
		/** Header of the table's first column. */
		firstColumn?: string;
	}
	let { points, names, aria, max = null, firstColumn = 'Day' }: Props = $props();

	const W = 640, H = 220, L = 34, R = 12, T = 14, B = 26;
	const hasPrev = $derived(points.some((p) => p.prev !== undefined));
	const top = $derived(max ?? (Math.ceil(Math.max(5, ...points.map((p) => p.value), ...points.map((p) => p.prev ?? 0)) / 5) * 5));
	const n = $derived(Math.max(1, points.length - 1));
	const x = (i: number) => L + (i * (W - L - R)) / n;
	const y = (v: number) => T + (H - T - B) * (1 - v / top);
	const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
	const cur = $derived(path(points.map((p) => p.value)));
	const prevPath = $derived(hasPrev ? path(points.map((p) => p.prev ?? 0)) : '');
	const area = $derived(points.length ? `${cur}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : '');
	const grid = $derived([0, top / 2, top]);
	const ticks = $derived([...new Set([0, Math.round(n / 4), Math.round(n / 2), Math.round((3 * n) / 4), n])].filter((i) => i < points.length));
	const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

	let hover = $state<number | null>(null);
	let wrapW = $state(0);
	function move(e: PointerEvent) {
		const svg = (e.currentTarget as SVGElement).closest('svg')!;
		const r = svg.getBoundingClientRect();
		const px = ((e.clientX - r.left) / r.width) * W;
		hover = Math.max(0, Math.min(points.length - 1, Math.round(((px - L) / (W - L - R)) * n)));
	}
	const tipLeft = $derived(hover === null ? 0 : Math.min(wrapW - 190, Math.max(0, (x(hover) / W) * wrapW + 12)));
</script>

<div class="trend" bind:clientWidth={wrapW}>
	<svg viewBox="0 0 {W} {H}" role="img" aria-label={aria}>
		{#each grid as g (g)}
			<line class="grid" x1={L} x2={W - R} y1={y(g)} y2={y(g)} />
			<text class="axis" x={L - 8} y={y(g) + 4} text-anchor="end">{fmt(g)}</text>
		{/each}
		{#each ticks as i (i)}
			<text class="axis" x={x(i)} y={H - 6} text-anchor={i === 0 ? 'start' : i === n ? 'end' : 'middle'}>{points[i].tick}</text>
		{/each}
		{#if points.length}
			<path class="tarea" d={area} />
			{#if hasPrev}<path class="tprev" d={prevPath} />{/if}
			<path class="tline" d={cur} />
		{/if}
		{#if hover !== null && points[hover]}
			<g>
				<line class="cross" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} />
				{#if hasPrev}<circle class="hp" r="4" cx={x(hover)} cy={y(points[hover].prev ?? 0)} />{/if}
				<circle class="hc" r="4" cx={x(hover)} cy={y(points[hover].value)} />
			</g>
		{/if}
		<rect class="hit" x={L} y="0" width={W - L - R} height={H} role="presentation" onpointermove={move} onpointerdown={move} onpointerleave={() => (hover = null)} />
	</svg>
	{#if hover !== null && points[hover]}
		<div class="ttip" style="left:{tipLeft}px">
			<b>{points[hover].label}</b>
			<span><i class="sw sw-this"></i>{names[0]}<b>{fmt(points[hover].value)}</b></span>
			{#if hasPrev}<span><i class="sw sw-prev"></i>{names[1]}<b>{fmt(points[hover].prev ?? 0)}</b></span>{/if}
		</div>
	{/if}
</div>
<details class="tview">
	<summary>Show as a table</summary>
	<div class="tw">
		<table>
			<thead><tr><th>{firstColumn}</th><th>{names[0]}</th>{#if hasPrev}<th>{names[1]}</th>{/if}</tr></thead>
			<tbody>
				{#each points as p, i (i)}
					<tr><td>{p.label}</td><td>{fmt(p.value)}</td>{#if hasPrev}<td>{fmt(p.prev ?? 0)}</td>{/if}</tr>
				{/each}
			</tbody>
		</table>
	</div>
</details>
