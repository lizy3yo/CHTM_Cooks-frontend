<script lang="ts">
	import { QrCode, Bot, Zap, Mail, History } from 'lucide-svelte';
	import ScanShot from './shots/ScanShot.svelte';
	import AriaShot from './shots/AriaShot.svelte';
	import { reveal } from './reveal';

	const extras = [
		{ icon: Zap, title: 'Real-time updates', desc: 'Pages refresh themselves when something changes. No reloading.' },
		{ icon: Mail, title: 'Email alerts', desc: 'Approvals, pickups and due dates reach your inbox too.' },
		{ icon: History, title: 'Full audit trail', desc: 'Every action is logged with who did it and when.' }
	];
</script>

<section class="sec dark" id="smart-features">
	<div class="wrap">
		<div class="sec-head" use:reveal>
			<div class="eyebrow">Smart tech</div>
			<h2 class="h2">Built to move fast at the lab desk.</h2>
			<p class="lead">
				QR claiming and a built-in help assistant cut the wait at pickup and answer questions any time
				of day.
			</p>
		</div>

		<div class="st-grid">
			<article class="st-card" use:reveal>
				<div class="t-ico"><QrCode class="i" /></div>
				<h3>Smart QR claiming</h3>
				<p>
					Every approved request gets a QR code. The custodian scans it to release the items, and scans
					again at return.
				</p>
				<div class="st-vis" aria-hidden="true">
					<ScanShot />
				</div>
			</article>

			<article class="st-card" use:reveal>
				<div class="t-ico"><Bot class="i" /></div>
				<h3>Aria, the help assistant</h3>
				<p>Ask Aria how to request, when items are due or what a status means, and get an answer straight away.</p>
				<div class="st-vis" aria-hidden="true">
					<AriaShot />
				</div>
			</article>
		</div>

		<div class="st-row">
			{#each extras as x (x.title)}
				{@const Icon = x.icon}
				<div class="st-small" use:reveal>
					<span class="t-ico"><Icon class="i" /></span>
					<div><h4>{x.title}</h4><p>{x.desc}</p></div>
				</div>
			{/each}
		</div>
	</div>
</section>
