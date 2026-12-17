<!--
  The dashboard number strip, the same one the custodian dashboard uses: each
  number with a small 14-day line and how it changed since yesterday. Five
  across on laptops, three and two on tablets, two per row on phones.
-->
<script lang="ts">
	import type { HTMLAttributes } from 'svelte/elements';
	import StatBar from '$lib/components/ui/StatBar.svelte';
	import StatCard from '$lib/components/ui/StatCard.svelte';
	import Sparkline from '$lib/components/ui/Sparkline.svelte';
	import type { Kpi } from './roleDashboards';

	interface Props extends HTMLAttributes<HTMLDivElement> {
		items: Kpi[];
		loading?: boolean;
	}
	let { items, loading = false, class: extra = '', ...rest }: Props = $props();

	const GREY = 'bg-gray-100 text-gray-700';
	function change(k: Kpi): { text: string; cls: string; title: string } {
		if (k.delta) return { text: k.delta.text, cls: k.delta.cls ?? GREY, title: k.delta.title ?? '' };
		const h = k.spark;
		if (!h || h.length < 2) return { text: '', cls: '', title: '' };
		const d = Math.round((h[h.length - 1] - h[h.length - 2]) * 10) / 10;
		if (d === 0) return { text: 'no change', cls: 'bg-gray-100 text-gray-600', title: 'Same as yesterday' };
		const good = k.goodUp == null ? null : d > 0 === k.goodUp;
		const cls = good === null ? GREY : good ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700';
		return { text: `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}`, cls, title: `${d > 0 ? 'Up' : 'Down'} ${Math.abs(d)} since yesterday` };
	}
</script>

<StatBar class="kpis {extra}" {...rest}>
	{#each items as k (k.key)}
		{@const ch = change(k)}
		<StatCard label={k.label} value={k.value} tone={k.tone ?? 'neutral'} {loading} href={k.href ?? null} title={k.title}>
			{#if loading}
				<span class="mt-3 block h-7 w-14 animate-pulse rounded-md bg-gray-200 sm:h-8" aria-hidden="true"></span>
			{:else}
				<span class="mt-2 flex items-center justify-between gap-2">
					<span class="text-2xl font-semibold tracking-tight text-gray-900 tabular-nums sm:text-3xl {k.tone === 'critical' && Number(k.value) > 0 ? 'kv-red' : ''}">{k.value}</span>
					{#if k.spark && k.spark.length > 1}
						<Sparkline values={k.spark} color={k.color ?? '#db2777'} title="{k.label}, last 14 days" />
					{/if}
				</span>
				<span class="mt-1 block text-xs leading-5 text-gray-600">
					{#if ch.text}<span class="mr-1 rounded px-1.5 py-px text-[11px] font-semibold whitespace-nowrap {ch.cls}" title={ch.title}>{ch.text}</span>{/if}
					<span>{k.hint}</span>
				</span>
			{/if}
		</StatCard>
	{/each}
</StatBar>

<style>
	.kv-red {
		color: #b91c1c !important;
	}
	:global(html.dark) .kv-red {
		color: #f87171 !important;
	}
</style>
