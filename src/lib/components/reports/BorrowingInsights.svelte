<script lang="ts">
	/**
	 * Borrowing tab, top part: requests over time, busiest days and hours,
	 * how long each step takes, and a breakdown by class or instructor.
	 * All numbers come from the analytics report already loaded by the page.
	 */
	import type { AnalyticsReport } from '$lib/api/analyticsReports';
	import { downloadCsv } from '$lib/utils/csv';

	interface Props {
		data: AnalyticsReport['borrowRequests'];
		from: string;
		to: string;
		/** Instructors only see their own classes, so no instructor breakdown. */
		isInstructor?: boolean;
		/** The by class / by instructor table (shown under People instead). */
		showGroups?: boolean;
		/** Render just one section (the Overview lays them out itself). */
		only?: 'time' | 'heat' | 'steps';
	}
	let { data, from, to, isInstructor = false, showGroups = true, only }: Props = $props();

	const pad = (n: number) => String(n).padStart(2, '0');
	const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	const dayLabel = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

	// ── Requests over time: one bar per day, or per week for long ranges ──
	const series = $derived.by(() => {
		const counts = new Map(data.requestsOverTime.map((p) => [p.date, p.count]));
		const start = new Date((from || data.requestsOverTime[0]?.date || ymd(new Date())).slice(0, 10) + 'T00:00:00');
		const end = new Date((to || ymd(new Date())).slice(0, 10) + 'T00:00:00');
		const days: { date: Date; count: number }[] = [];
		for (let d = new Date(start); d <= end && days.length < 400; d.setDate(d.getDate() + 1)) {
			days.push({ date: new Date(d), count: counts.get(ymd(d)) ?? 0 });
		}
		if (days.length <= 62) return { unit: 'day' as const, bars: days.map((d) => ({ label: dayLabel(d.date), count: d.count })) };
		const weeks: { label: string; count: number }[] = [];
		for (let i = 0; i < days.length; i += 7) {
			const chunk = days.slice(i, i + 7);
			weeks.push({ label: `Week of ${dayLabel(chunk[0].date)}`, count: chunk.reduce((s, d) => s + d.count, 0) });
		}
		return { unit: 'week' as const, bars: weeks };
	});
	const maxBar = $derived(Math.max(1, ...series.bars.map((b) => b.count)));
	const totalRequests = $derived(series.bars.reduce((s, b) => s + b.count, 0));
	const busiestBar = $derived(series.bars.reduce((a, b) => (b.count > a.count ? b : a), { label: '', count: 0 }));
	let hoverBar = $state<number | null>(null);

	// ── Busiest days and hours ──
	const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	const heat = $derived.by(() => {
		const grid = new Map<string, number>();
		let minH = 7, maxH = 18;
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
	// One hue, light to dark (pink ramp); empty cells stay neutral.
	const RAMP = ['bg-pink-100', 'bg-pink-200', 'bg-pink-300', 'bg-pink-400', 'bg-pink-600'];
	const cellClass = (n: number) => (n === 0 ? 'bg-gray-100' : RAMP[Math.min(RAMP.length - 1, Math.floor((n / heat.max) * (RAMP.length - 0.01)))]);

	// ── Turnaround ──
	function duration(hours: number): string {
		if (!hours) return 'No data yet';
		if (hours < 1) return 'Under an hour';
		if (hours < 48) return `${Math.round(hours * 10) / 10} hours`;
		return `${Math.round((hours / 24) * 10) / 10} days`;
	}
	const steps = $derived([
		{ label: 'Waiting for approval', hint: 'From request to instructor approval', hours: data.turnaround?.avgApprovalHours ?? 0 },
		{ label: 'Approval to pickup', hint: 'From approval to the student picking up', hours: data.turnaround?.avgReleaseHours ?? 0 },
		{ label: 'Kept by the student', hint: 'From pickup to return', hours: data.turnaround?.avgReturnHours ?? 0 }
	]);

	// ── By class / instructor ──
	let groupBy = $state<'class' | 'instructor'>('class');
	const groups = $derived((groupBy === 'class' ? data.byClass : data.byInstructor) ?? []);

	function downloadGroups() {
		downloadCsv(
			`requests-by-${groupBy}-${from || 'all'}-to-${to || 'today'}.csv`,
			[groupBy === 'class' ? 'Class' : 'Instructor', 'Requests', 'Units borrowed', 'Late returns', 'Damaged', 'Missing'],
			groups.map((g) => [g.label, g.requests, g.units, g.late, g.damaged, g.missing])
		);
	}
</script>

<div class={only ? 'h-full' : 'space-y-6'}>
	<!-- Requests over time -->
	{#if !only || only === 'time'}
	<section class="h-full rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
		<div class="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
			<div>
				<h3 class="text-lg font-semibold text-gray-900">Requests over time</h3>
				<p class="text-sm text-gray-600">
					{totalRequests} {totalRequests === 1 ? 'request' : 'requests'}, counted per {series.unit}.
					{#if busiestBar.count > 0}Busiest: {busiestBar.label} ({busiestBar.count}).{/if}
				</p>
			</div>
		</div>
		{#if totalRequests === 0}
			<p class="mt-4 rounded-lg bg-gray-50 p-6 text-center text-sm text-gray-600">No requests in this period.</p>
		{:else}
			<div class="relative mt-4">
				<!-- recessive guide lines -->
				<div class="pointer-events-none absolute inset-x-0 top-0 h-40 border-t border-dashed border-gray-200"></div>
				<span class="absolute -top-2 right-0 bg-white pl-1 text-xs text-gray-600">{maxBar}</span>
				<div class="flex h-40 items-end gap-[2px] border-b border-gray-300" role="img" aria-label="Requests per {series.unit}">
					{#each series.bars as b, i (i)}
						<button
							type="button"
							class="group relative flex h-full min-w-0 flex-1 items-end focus:outline-none"
							onmouseenter={() => (hoverBar = i)}
							onmouseleave={() => (hoverBar = null)}
							onfocus={() => (hoverBar = i)}
							onblur={() => (hoverBar = null)}
							aria-label="{b.label}: {b.count} {b.count === 1 ? 'request' : 'requests'}"
						>
							<span
								class="block w-full rounded-t-[4px] {hoverBar === i ? 'bg-pink-600' : 'bg-pink-400'}"
								style="height:{b.count ? Math.max(3, (b.count / maxBar) * 100) : 0}%"
							></span>
						</button>
					{/each}
				</div>
				{#if hoverBar !== null}
					{@const b = series.bars[hoverBar]}
					<div
						class="pointer-events-none absolute -top-10 z-10 -translate-x-1/2 rounded-lg bg-gray-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-lg"
						style="left:{((hoverBar + 0.5) / series.bars.length) * 100}%"
					>
						<span class="font-semibold">{b.count}</span> · {b.label}
					</div>
				{/if}
				<div class="mt-1 flex justify-between text-xs text-gray-600">
					<span>{series.bars[0]?.label}</span>
					<span>{series.bars[series.bars.length - 1]?.label}</span>
				</div>
			</div>
		{/if}
	</section>
	{/if}

	<div class={only ? 'contents' : 'grid grid-cols-1 gap-6 xl:grid-cols-2'}>
		<!-- Busiest days and hours -->
		{#if !only || only === 'heat'}
		<section class="h-full rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
			<h3 class="text-lg font-semibold text-gray-900">Busiest days and hours</h3>
			<p class="text-sm text-gray-600">
				When requests are sent.
				{#if heat.top}Busiest: {DAYS[heat.top.dayOfWeek - 1]} around {hourLabel(heat.top.hour)}.{/if}
			</p>
			{#if data.peakHeatmap.length === 0}
				<p class="mt-4 rounded-lg bg-gray-50 p-6 text-center text-sm text-gray-600">No requests in this period.</p>
			{:else}
				<div class="mt-4 overflow-x-auto">
					<table class="border-separate border-spacing-[2px] text-xs">
						<thead>
							<tr>
								<th class="w-10"></th>
								{#each heat.hours as h (h)}
									<th class="w-7 font-normal text-gray-600">{h % 3 === 0 ? hourLabel(h) : ''}</th>
								{/each}
							</tr>
						</thead>
						<tbody>
							{#each DAYS as d, di (d)}
								<tr>
									<th class="pr-1 text-left font-medium text-gray-600">{d}</th>
									{#each heat.hours as h (h)}
										{@const n = heat.grid.get(`${di + 1}-${h}`) ?? 0}
										<td class="h-7 w-7 rounded {cellClass(n)}" title="{d} {hourLabel(h)}: {n} {n === 1 ? 'request' : 'requests'}"></td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="mt-3 flex items-center gap-2 text-xs text-gray-600">
					<span>Fewer</span>
					<span class="h-3 w-4 rounded bg-gray-100"></span>
					{#each RAMP as c (c)}<span class="h-3 w-4 rounded {c}"></span>{/each}
					<span>More</span>
				</div>
			{/if}
		</section>
		{/if}

		<!-- Turnaround -->
		{#if !only || only === 'steps'}
		<section class="h-full rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
			<h3 class="text-lg font-semibold text-gray-900">How long each step takes</h3>
			<p class="text-sm text-gray-600">Average for requests returned in this period.</p>
			<ol class="mt-4 space-y-3">
				{#each steps as s, i (s.label)}
					<li class="flex items-center gap-3 rounded-lg border border-gray-100 bg-gray-50 p-3">
						<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-pink-100 text-sm font-bold text-pink-700">{i + 1}</span>
						<div class="min-w-0 flex-1">
							<p class="text-sm font-semibold text-gray-900">{s.label}</p>
							<p class="text-xs text-gray-600">{s.hint}</p>
						</div>
						<p class="shrink-0 text-right text-base font-bold {s.hours ? 'text-gray-900' : 'text-gray-600'}">{duration(s.hours)}</p>
					</li>
				{/each}
			</ol>
		</section>
		{/if}
	</div>

	<!-- By class / by instructor -->
	{#if showGroups && !only}
	<section class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
			<div>
				<h3 class="text-lg font-semibold text-gray-900">By {groupBy === 'class' ? 'class' : 'instructor'}</h3>
				<p class="text-sm text-gray-600">Requests, units, late returns and damage in this period.</p>
			</div>
			<div class="flex flex-wrap gap-2">
				{#if !isInstructor}
					<div class="inline-flex rounded-lg border border-gray-300 p-0.5" role="group" aria-label="Group by">
						{#each [{ id: 'class', label: 'By class' }, { id: 'instructor', label: 'By instructor' }] as opt (opt.id)}
							<button type="button" onclick={() => (groupBy = opt.id as 'class' | 'instructor')} aria-pressed={groupBy === opt.id} class="min-h-9 rounded-md px-3 text-sm font-medium {groupBy === opt.id ? 'bg-pink-600 text-white' : 'text-gray-700 hover:bg-gray-100'}">{opt.label}</button>
						{/each}
					</div>
				{/if}
				<button type="button" onclick={downloadGroups} disabled={groups.length === 0} class="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">Download</button>
			</div>
		</div>
		{#if groups.length === 0}
			<p class="mt-4 rounded-lg bg-gray-50 p-6 text-center text-sm text-gray-600">No requests in this period.</p>
		{:else}
			<!-- Phone: cards -->
			<ul class="mt-4 space-y-2 md:hidden">
				{#each groups as g (g.id)}
					<li class="rounded-lg border border-gray-200 p-3">
						<p class="font-semibold text-gray-900">{g.label}</p>
						<p class="mt-1 text-sm text-gray-600">{g.requests} requests · {g.units} units</p>
						<p class="text-sm {g.late || g.damaged || g.missing ? 'text-amber-800' : 'text-gray-600'}">{g.late} late · {g.damaged} damaged · {g.missing} missing</p>
					</li>
				{/each}
			</ul>
			<!-- Laptop: table -->
			<div class="mt-4 hidden overflow-x-auto md:block">
				<table class="min-w-full text-sm">
					<thead class="border-b border-gray-200 text-left text-xs font-semibold tracking-wide text-gray-600 uppercase">
						<tr>
							<th class="py-2 pr-4">{groupBy === 'class' ? 'Class' : 'Instructor'}</th>
							<th class="py-2 pr-4 text-right">Requests</th>
							<th class="py-2 pr-4 text-right">Units borrowed</th>
							<th class="py-2 pr-4 text-right">Late returns</th>
							<th class="py-2 pr-4 text-right">Damaged</th>
							<th class="py-2 text-right">Missing</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-gray-100">
						{#each groups as g (g.id)}
							<tr>
								<td class="py-2 pr-4 font-medium text-gray-900">{g.label}</td>
								<td class="py-2 pr-4 text-right tabular-nums">{g.requests}</td>
								<td class="py-2 pr-4 text-right tabular-nums">{g.units}</td>
								<td class="py-2 pr-4 text-right tabular-nums {g.late ? 'font-semibold text-amber-800' : 'text-gray-600'}">{g.late}</td>
								<td class="py-2 pr-4 text-right tabular-nums {g.damaged ? 'font-semibold text-red-700' : 'text-gray-600'}">{g.damaged}</td>
								<td class="py-2 text-right tabular-nums {g.missing ? 'font-semibold text-red-700' : 'text-gray-600'}">{g.missing}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
	{/if}
</div>
