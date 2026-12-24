<script lang="ts">
	import {
		Send,
		UserCheck,
		Package,
		QrCode,
		RotateCcw,
		CircleCheck,
		Check,
		ChevronLeft,
		ChevronRight
	} from 'lucide-svelte';
	import knives from '$lib/assets/Equipment/v2/006-knives.png';
	import bowl from '$lib/assets/Equipment/v2/007-bowl.png';
	import { reveal } from './reveal';

	// Labels and tones follow statusDisplay.ts.
	const statuses = [
		{ cls: 's-review', label: 'Under Review' },
		{ cls: 's-prep', label: 'Being Prepared' },
		{ cls: 's-ready', label: 'Ready for Pickup' },
		{ cls: 's-borrowed', label: 'Borrowed' },
		{ cls: 's-returned', label: 'Returned' }
	];

	const steps = [
		{
			short: 'Request',
			who: 'Student',
			icon: Send,
			title: 'Pick your equipment and send the request',
			desc: 'Choose items from the catalog, set quantities and pick your lab schedule. The request goes to your class instructor.',
			points: [
				'Book for the day after tomorrow or the day after that',
				'Live availability on every item',
				'One open request at a time keeps things fair'
			],
			note: 'Waiting for your instructor'
		},
		{
			short: 'Approve',
			who: 'Instructor',
			icon: UserCheck,
			title: 'Your instructor reviews it online',
			desc: 'Instructors see requests from their own classes only, and approve or decline each one with a reason.',
			points: [
				'No paper forms or signatures to chase',
				'A declined request comes with the reason',
				'You are notified in the app and by email'
			],
			note: 'Approved by your instructor'
		},
		{
			short: 'Prepare',
			who: 'Custodian',
			icon: Package,
			title: 'The custodian gets your items ready',
			desc: "Approved requests land in the custodian's queue. They gather the items and mark the request ready for pickup.",
			points: [
				'Stock is reserved for your schedule',
				'You see the moment it is ready',
				'Pickup happens within lab hours'
			],
			note: 'Show your QR code at the lab desk'
		},
		{
			short: 'Claim',
			who: 'Student + Custodian',
			icon: QrCode,
			title: 'Scan your QR code and take the items',
			desc: "Show your request's QR code at the lab desk. One scan confirms who you are and releases every item on the request.",
			points: [
				'No ID check or logbook needed',
				'Each release is recorded in the stock ledger',
				'Your due time is shown right away'
			],
			note: 'Due back Thu, Dec 19 · 4:00 PM'
		},
		{
			short: 'Return',
			who: 'Custodian',
			icon: RotateCcw,
			title: 'Return on time, checked piece by piece',
			desc: 'Bring everything back by the due time. The custodian checks each piece; anything missing or damaged becomes a replacement case.',
			points: [
				'Every piece counted in front of you',
				'Missing or damaged items open a replacement case',
				'Clean returns keep your record in good standing'
			],
			note: 'All 7 pieces checked'
		}
	];

	const items = [
		{ name: 'Chef knife set', group: 'Knives & cutting', qty: 2, img: knives },
		{ name: 'Stainless mixing bowl', group: 'Prep ware', qty: 4, img: bowl }
	];

	let current = $state(0);
	const step = $derived(steps[current]);
	const last = steps.length - 1;
</script>

<section class="sec flow" id="request-flow">
	<div class="wrap">
		<div class="sec-head center" use:reveal>
			<div class="eyebrow">How it works</div>
			<h2 class="h2">From request to return in five steps.</h2>
			<p class="lead">
				Everyone sees the same status at every step, so nobody has to chase a form or ask where things
				stand.
			</p>
		</div>

		<div class="steps" use:reveal role="tablist" aria-label="Request steps">
			<div class="progress" style="width:{(current / last) * 80}%"></div>
			{#each steps as s, i (s.short)}
				<button
					class="step"
					class:done={i < current}
					class:on={i === current}
					role="tab"
					aria-selected={i === current}
					onclick={() => (current = i)}
				>
					<span class="num">
						{#if i < current}<Check class="i" />{:else}{i + 1}{/if}
					</span>
					<b>{s.short}</b><small>{s.who}</small>
				</button>
			{/each}
		</div>

		<div class="flow-panel" use:reveal>
			{#key current}
				{@const Icon = step.icon}
				<div class="flow-text fade" role="tabpanel">
					<span class="who"><Icon class="i" /> {step.who}</span>
					<h3>{step.title}</h3>
					<p>{step.desc}</p>
					<ul class="checks">
						{#each step.points as point (point)}
							<li><CircleCheck class="i" /><span>{point}</span></li>
						{/each}
					</ul>
					<div class="flow-nav">
						<button
							class="btn btn-ghost btn-sm"
							disabled={current === 0}
							style={current === 0 ? 'opacity:.4;cursor:default' : ''}
							onclick={() => (current = Math.max(0, current - 1))}
						>
							<ChevronLeft class="i" /> Back
						</button>
						<button class="btn btn-primary btn-sm" onclick={() => (current = (current + 1) % steps.length)}>
							{current === last ? 'Start over' : 'Next step'}
							<ChevronRight class="i" />
						</button>
					</div>
				</div>
				<div class="flow-vis" aria-hidden="true">
					<div class="card flow-card fade">
						<div class="card-h">
							<span>Request · Culinary Lab 2</span>
							<span class="status {statuses[current].cls}">{statuses[current].label}</span>
						</div>
						{#each items as item (item.name)}
							<div class="item-row">
								<div class="thumb">
									<img src={item.img} alt="" width="24" height="24" loading="lazy" decoding="async" />
								</div>
								<div><b>{item.name}</b><small>{item.group}</small></div>
								<span class="qty">× {item.qty}</span>
							</div>
						{/each}
						<div class="track" style="border-top:1px solid var(--line)">
							{#each statuses as st, i (st.label)}
								<div class="track-step" class:done={i < current} class:now={i === current}>
									<span class="dot">{i < current ? '✓' : ''}</span>
									<div>
										<b>{st.label}</b>
										{#if i === current}<small>{step.note}</small>{/if}
									</div>
								</div>
							{/each}
						</div>
					</div>
				</div>
			{/key}
		</div>
	</div>
</section>
