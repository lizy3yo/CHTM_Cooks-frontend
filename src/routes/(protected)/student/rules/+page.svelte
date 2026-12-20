<script lang="ts">
	/**
	 * Student rules and guidelines (preview c_student.js PAGES.st_rules + RULES).
	 * The student's own trust score on top, then the rules folded by topic.
	 */
	import '$lib/styles/redesign.css';
	import { onMount } from 'svelte';
	import { statisticsAPI, type StudentStatisticsData } from '$lib/api/statistics';
	import { recallView, rememberView } from '$lib/stores/viewMemory.svelte';
	import { Check, ChartColumn, TriangleAlert, ChevronDown } from 'lucide-svelte';

	type Tab = 'borrow' | 'care';
	// The tab and the open rule the student was reading last time (the open
	// rule sets the page height, so the restored scroll lands on it).
	const saved = recallView<{ tab: Tab; open: number | null }>();
	let tab = $state<Tab>(saved.tab ?? 'borrow');
	let open = $state<number | null>(saved.open === undefined ? 0 : saved.open);
	rememberView(() => ({ tab, open }));

	function pickTab(t: Tab) {
		if (t === tab) return;
		tab = t;
		open = 0;
	}

	const RULES: Record<Tab, [string, string][]> = {
		borrow: [
			['Who can borrow', 'You must be enrolled in a lab class. Your trust score must be 60 or higher, and you must have no missing or damaged equipment waiting to be replaced.'],
			['Sending a request', 'Pick the equipment, your class, the day and the purpose (lab exercise, project, demonstration or other). The purpose and notes together can be up to 300 characters.'],
			['Choosing the day and time', 'Book at least two days ahead: the earliest day is the day after tomorrow. Same-day and next-day requests are not allowed. Pickup and return are between 8:00 AM and 5:00 PM on the same day.'],
			['Approval and pickup', 'Your instructor approves the request, the custodian prepares it, and you pick it up at the lab desk by showing your QR code.'],
			['One request at a time', 'You can have one open request. Request equipment shows where it is: waiting, being prepared, ready for pickup or borrowed. You can send the next one once it is returned. You can cancel while it is still under review.'],
			['Terms', 'Equipment is for school use only. You are responsible for it from pickup until the custodian checks it back in.']
		],
		care: [
			['Check it at pickup', 'Look over every piece before you leave the lab desk. Tell the custodian right away if something is already damaged.'],
			['Keep it in good condition', 'Use each piece only for what it is made for. Do not try to fix broken equipment yourself; tell the custodian.'],
			['Report damage or loss', 'Tell the custodian the same day. Reporting early is always better than hiding it.'],
			['Returning', 'Bring every piece back to the lab desk by the return time. The custodian checks each one: good, damaged or missing.'],
			['Your trust score', 'Starts at 100. On-time, clean returns keep it high. Late, damaged or missing equipment lowers it. Below 60 you cannot borrow until it recovers.'],
			['Late, missing or damaged equipment', 'Overdue equipment puts borrowing on hold. Missing or damaged equipment must be replaced with a matching piece, and you may face disciplinary action.']
		]
	};

	// The same score the request page checks before a new request (last 180 days).
	const PERIOD = '180d' as const;
	let stats = $state<StudentStatisticsData | null>(statisticsAPI.peek(PERIOD));
	onMount(() => {
		statisticsAPI
			.get({ period: PERIOD })
			.then((s) => (stats = s))
			.catch((err) => console.error('[RULES] Failed to load trust score:', err));
	});

	const score = $derived(stats ? Math.round(stats.trustScore.score) : null);
	const tier = $derived(score === null ? '' : score >= 90 ? 'Excellent' : score >= 75 ? 'Good' : score >= 60 ? 'Fair' : score >= 40 ? 'Poor' : 'Critical');
	const tone = $derived(score === null ? '#6b7280' : score >= 75 ? '#059669' : score >= 60 ? '#d97706' : '#dc2626');
	const C = 2 * Math.PI * 30;
	const arc = $derived((Math.max(0, Math.min(100, score ?? 0)) / 100) * C);
</script>

<svelte:head>
	<title>Rules and guidelines - Student Portal</title>
	<meta name="description" content="How borrowing works, and how to keep your trust score high." />
</svelte:head>

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Rules and guidelines</h1>
			<p class="sub">How borrowing works, and how to keep your trust score high.</p>
		</div>
	</div>

	<div class="card">
		<div class="hero" style="--tc:{tone}">
			<div class="gauge">
				<svg viewBox="0 0 72 72" aria-hidden="true">
					<circle cx="36" cy="36" r="30" class="gt" />
					<circle cx="36" cy="36" r="30" class="gv" stroke-dasharray="{arc} {C}" />
				</svg>
				<div><b>{score ?? '–'}</b><small>of 100</small></div>
			</div>
			<div class="htext">
				<b>{score === null ? 'Your trust score' : `Your trust score is ${tier}`}</b>
				{#if score === null}
					<span><ChartColumn size={14} />Loading your score…</span>
				{:else if score >= 60}
					<span><Check size={14} />You can borrow equipment</span>
				{:else}
					<span class="c-red"><TriangleAlert size={14} />You cannot borrow until it recovers to 60</span>
				{/if}
				<span><ChartColumn size={14} />Excellent is 90 and up · Good 75 to 89 · Fair 60 to 74</span>
				{#if score === null || score >= 60}
					<span class="c-amber"><TriangleAlert size={14} />Below 60 you cannot borrow until it recovers</span>
				{/if}
			</div>
		</div>
	</div>

	<div class="tabs" role="tablist" aria-label="Rules">
		<button type="button" role="tab" aria-selected={tab === 'borrow'} class:on={tab === 'borrow'} onclick={() => pickTab('borrow')}>Borrowing</button>
		<button type="button" role="tab" aria-selected={tab === 'care'} class:on={tab === 'care'} onclick={() => pickTab('care')}>Care and returns</button>
	</div>

	<div class="card rules">
		{#each RULES[tab] as [q, a], i (tab + i)}
			<details
				class="faq"
				open={open === i}
				ontoggle={(e) => {
					const el = e.currentTarget as HTMLDetailsElement;
					if (el.open) open = i;
					else if (open === i) open = null;
				}}
			>
				<summary><span><span class="rnum">{i + 1}</span>{q}</span><ChevronDown size={16} /></summary>
				<p>{a}</p>
			</details>
		{/each}
	</div>
</div>

<style>
	.hero {
		display: flex;
		gap: 16px;
		align-items: center;
		margin-top: 16px;
		padding: 14px 16px;
		border-radius: 14px;
		background: linear-gradient(135deg, color-mix(in srgb, var(--tc) 10%, var(--card)), var(--card) 70%);
		border: 1px solid color-mix(in srgb, var(--tc) 22%, var(--line));
	}
	.gauge {
		position: relative;
		width: 82px;
		height: 82px;
		flex-shrink: 0;
	}
	.gauge svg {
		width: 100%;
		height: 100%;
		transform: rotate(-90deg);
	}
	.gauge .gt {
		fill: none;
		stroke: color-mix(in srgb, var(--tc) 16%, transparent);
		stroke-width: 7;
	}
	.gauge .gv {
		fill: none;
		stroke: var(--tc);
		stroke-width: 7;
		stroke-linecap: round;
		transition: stroke-dasharray 0.6s;
	}
	.gauge > div {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		line-height: 1.05;
	}
	.gauge b {
		font-size: 20px;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--text);
	}
	.gauge small {
		font-size: 12px;
		color: var(--muted);
	}
	.htext {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}
	.htext > b {
		font-size: 15px;
		color: var(--text);
	}
	.htext span {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 12.5px;
		color: var(--text2);
	}
	.htext span :global(svg) {
		color: var(--tc);
		flex-shrink: 0;
	}
	.htext span.c-amber,
	.htext span.c-amber :global(svg) {
		color: #b45309;
	}
	.htext span.c-red,
	.htext span.c-red :global(svg) {
		color: #b91c1c;
	}
	:global(html.dark) .htext span.c-amber,
	:global(html.dark) .htext span.c-amber :global(svg) {
		color: #fcd34d;
	}
	:global(html.dark) .htext span.c-red,
	:global(html.dark) .htext span.c-red :global(svg) {
		color: #fca5a5;
	}
	.tabs {
		margin-top: 18px;
	}
	.rnum {
		display: inline-grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--sel);
		color: var(--pink);
		font-size: 11.5px;
		margin-right: 10px;
		flex-shrink: 0;
	}
	.faq summary > span {
		display: flex;
		align-items: center;
	}
	.faq summary :global(svg) {
		flex-shrink: 0;
		transition: transform 0.15s;
	}
	@media (max-width: 599px) {
		.hero {
			align-items: flex-start;
			gap: 12px;
			padding: 12px;
		}
		.gauge {
			width: 70px;
			height: 70px;
		}
		.gauge b {
			font-size: 18px;
		}
	}
	/* Small phones: the score sits above the text so the text gets the full width. */
	@media (max-width: 379px) {
		.hero {
			flex-direction: column;
		}
	}
	@media print {
		.tabs {
			display: none;
		}
	}
</style>
