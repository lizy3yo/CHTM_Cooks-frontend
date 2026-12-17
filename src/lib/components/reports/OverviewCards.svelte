<script lang="ts">
	/**
	 * Overview cards: how long each step takes, requests per day, and the
	 * busiest days and hours. Laid out as in the approved Reports preview.
	 */
	import type { AnalyticsReport } from '$lib/api/analyticsReports';

	interface Props {
		data: AnalyticsReport['borrowRequests'];
		part: 'steps' | 'days' | 'heat';
		/** "October 2026", "Last 7 days"… for the notes under each card. */
		rangeLabel: string;
	}
	let { data, part, rangeLabel }: Props = $props();

	const card = 'h-full rounded-xl border border-gray-200 bg-white p-5 shadow-sm';

	// ── Steps ──
	function duration(hours: number): string {
		if (!hours) return '—';
		if (hours < 1) return 'Under an hour';
		if (hours < 48) return `${Math.round(hours)} ${Math.round(hours) === 1 ? 'hour' : 'hours'}`;
		return `${Math.round((hours / 24) * 10) / 10} days`;
	}
	const steps = $derived([
		{ label: 'Waiting for approval', hours: data.turnaround?.avgApprovalHours ?? 0 },
		{ label: 'Approval to pickup', hours: data.turnaround?.avgReleaseHours ?? 0 },
		{ label: 'Kept by the student', hours: data.turnaround?.avgReturnHours ?? 0 }
	]);

	// ── Requests per day (only days with requests; by week when there are many) ──
	const perDay = $derived.by(() => {
		const days = data.requestsOverTime.filter((p) => p.count > 0).sort((a, b) => a.date.localeCompare(b.date));
		const label = (iso: string) => new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
		if (days.length <= 14) return { unit: 'day', rows: days.map((d) => ({ label: label(d.date), count: d.count })) };
		const weeks = new Map<string, number>();
		for (const d of days) {
			const dt = new Date(d.date.slice(0, 10) + 'T00:00:00');
			dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
			const key = dt.toISOString().slice(0, 10);
			weeks.set(key, (weeks.get(key) ?? 0) + d.count);
		}
		return { unit: 'week', rows: [...weeks].map(([k, count]) => ({ label: `Week of ${label(k)}`, count })) };
	});
	const dayMax = $derived(Math.max(1, ...perDay.rows.map((r) => r.count)));

	// ── Busiest days and hours (Monday first) ──
	// dayOfWeek from the server: 1 = Sunday … 7 = Saturday.
	const ROWS = [
		{ dow: 2, short: 'Mon', long: 'Monday' },
		{ dow: 3, short: 'Tue', long: 'Tuesday' },
		{ dow: 4, short: 'Wed', long: 'Wednesday' },
		{ dow: 5, short: 'Thu', long: 'Thursday' },
		{ dow: 6, short: 'Fri', long: 'Friday' },
		{ dow: 7, short: 'Sat', long: 'Saturday' },
		{ dow: 1, short: 'Sun', long: 'Sunday' }
	];
	const heat = $derived.by(() => {
		const grid = new Map<string, number>();
		let minH = 8, maxH = 17;
		for (const p of data.peakHeatmap) {
			grid.set(`${p.dayOfWeek}-${p.hour}`, p.count);
			minH = Math.min(minH, p.hour);
			maxH = Math.max(maxH, p.hour);
		}
		const hours = Array.from({ length: maxH - minH + 1 }, (_, i) => minH + i);
		const max = Math.max(1, ...data.peakHeatmap.map((p) => p.count));
		const top = [...data.peakHeatmap].sort((a, b) => b.count - a.count)[0];
		return { grid, hours, max, top };
	});
	const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
	const RAMP = ['bg-pink-100', 'bg-pink-200', 'bg-pink-300', 'bg-pink-400', 'bg-pink-600'];
	const cellClass = (n: number) => (n === 0 ? 'bg-gray-100' : RAMP[Math.min(RAMP.length - 1, Math.floor((n / heat.max) * (RAMP.length - 0.01)))]);
	const topDay = $derived(heat.top ? ROWS.find((r) => r.dow === heat.top!.dayOfWeek)?.long : null);
</script>

{#if part === 'steps'}
	<section class={card}>
		<h3 class="text-base font-semibold text-gray-900">How long each step takes</h3>
		<dl class="mt-3">
			{#each steps as s (s.label)}
				<div class="flex items-center justify-between gap-3 border-b border-gray-200 py-2.5 text-sm">
					<dt class="text-gray-800">{s.label}</dt>
					<dd class="font-semibold tabular-nums text-gray-900">{duration(s.hours)}</dd>
				</div>
			{/each}
		</dl>
		<p class="mt-3 text-xs text-gray-600">Average for requests returned in {rangeLabel}.</p>
	</section>
{:else if part === 'days'}
	<section class={card}>
		<h3 class="text-base font-semibold text-gray-900">Requests per {perDay.unit}</h3>
		{#if perDay.rows.length === 0}
			<p class="mt-4 text-sm text-gray-600">No requests in this period.</p>
		{:else}
			<ul class="mt-3 space-y-1">
				{#each perDay.rows as r (r.label)}
					<li class="grid min-h-8 grid-cols-[minmax(0,10rem)_1fr_2rem] items-center gap-3 text-sm" title="{r.label}: {r.count} {r.count === 1 ? 'request' : 'requests'}">
						<span class="truncate text-gray-800">{r.label}</span>
						<span class="h-2.5 overflow-hidden rounded-full bg-gray-100"><span class="block h-full rounded-full bg-pink-500" style="width:{(r.count / dayMax) * 100}%"></span></span>
						<span class="text-right font-semibold tabular-nums">{r.count}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{:else}
	<section class={card}>
		<h3 class="text-base font-semibold text-gray-900">Busiest days and hours</h3>
		{#if data.peakHeatmap.length === 0}
			<p class="mt-4 text-sm text-gray-600">No requests in this period.</p>
		{:else}
			<div class="mt-3 grid items-center gap-[3px] text-[11px] text-gray-600" style="grid-template-columns: 2.25rem repeat({heat.hours.length}, minmax(0, 1fr));">
				<span></span>
				{#each heat.hours as h, i (h)}<span class="overflow-visible whitespace-nowrap"><span class="hidden sm:inline">{i % 2 === 0 ? hourLabel(h) : ''}</span><span class="sm:hidden">{i % 3 === 0 ? hourLabel(h) : ''}</span></span>{/each}
				{#each ROWS as d (d.dow)}
					<span>{d.short}</span>
					{#each heat.hours as h (h)}
						{@const n = heat.grid.get(`${d.dow}-${h}`) ?? 0}
						<span class="block h-[18px] rounded-[3px] {cellClass(n)}" title="{d.long} {hourLabel(h)}: {n} {n === 1 ? 'request' : 'requests'}"></span>
					{/each}
				{/each}
			</div>
			{#if heat.top && topDay}<p class="mt-3 text-xs text-gray-600">Busiest: {topDay} around {hourLabel(heat.top.hour)}.</p>{/if}
		{/if}
	</section>
{/if}
