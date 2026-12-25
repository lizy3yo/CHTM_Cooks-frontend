<!--
  The Reports page as the app draws it: the real metrics bar (StatBar +
  StatCard) and the real "Requests per day" card (reports/OverviewCards),
  fed with a sample month.
-->
<script lang="ts">
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import OverviewCards from '$lib/components/reports/OverviewCards.svelte';
	import type { AnalyticsReport } from '$lib/api/analyticsReports';

	/** Six school days of requests, ending yesterday (Asia/Manila). */
	const counts = [18, 26, 14, 31, 22, 17];
	const day = (offset: number) =>
		new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(Date.now() + offset * 86_400_000));
	const data = {
		requestsOverTime: counts.map((count, i) => ({ date: day(i - counts.length), count })),
		turnaround: null,
		peakHeatmap: []
	} as unknown as AnalyticsReport['borrowRequests'];
</script>

<div class="shot-rep">
	<StatBar class="grid-cols-2">
		<StatCard label="Requests in this period" value={128} hint="+ 14 desk walk-ins" />
		<StatCard label="Returned on time" value="94%" hint="118 of 126 returns" />
	</StatBar>
	<OverviewCards {data} part="days" rangeLabel="This month" />
</div>

<style>
	.shot-rep { display: flex; flex-direction: column; gap: 10px; }
	/* The card's day labels are short here ("Dec 11"), so the bar gets the room. */
	.shot-rep :global(li) { grid-template-columns: 3.75rem 1fr 2rem; }
</style>
