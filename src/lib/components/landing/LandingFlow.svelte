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
	import '$lib/styles/redesign.css';
	import '$lib/components/student/request/request.css';
	import TrackerStatus from '$lib/components/student/request/TrackerStatus.svelte';
	import { sampleStageView } from './appSample';
	import { reveal } from './reveal';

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
			stage: 'pending_instructor' as const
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
			stage: 'approved_instructor' as const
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
			stage: 'ready_for_pickup' as const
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
			stage: 'borrowed' as const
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
			stage: 'pending_return' as const
		}
	];

	let current = $state(0);
	const step = $derived(steps[current]);
	const last = steps.length - 1;
	// The same sample request at each stage, through the student's real tracker.
	const views = steps.map((s) => sampleStageView(s.stage));
	const noop = () => {};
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
					<div class="rd rqp flow-shot fade" inert>
						<TrackerStatus view={views[current]} onCancel={noop} onShowQr={noop} />
					</div>
				</div>
			{/key}
		</div>
	</div>
</section>
