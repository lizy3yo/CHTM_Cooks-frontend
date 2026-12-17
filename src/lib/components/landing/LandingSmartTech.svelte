<script lang="ts">
	import { QrCode, Bot, Sparkles, Zap, Mail, History } from 'lucide-svelte';
	import { reveal } from './reveal';

	// Decorative 11×11 QR-style pattern: three finder squares plus a fixed
	// pseudo-random fill, so the server and client render the same cells.
	const QR_SIZE = 11;
	const inFinder = (r: number, c: number) =>
		[
			[0, 0],
			[0, 8],
			[8, 0]
		].some(([r0, c0]) => r >= r0 && r < r0 + 3 && c >= c0 && c < c0 + 3);
	const qrCells = Array.from({ length: QR_SIZE * QR_SIZE }, (_, n) => {
		const r = Math.floor(n / QR_SIZE);
		const c = n % QR_SIZE;
		return inFinder(r, c) || (r * 7 + c * 13 + r * c) % 5 < 2;
	});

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
					<div class="scan">
						<span class="corner tl"></span><span class="corner tr"></span>
						<span class="corner bl"></span><span class="corner br"></span>
						<div class="qr">
							{#each qrCells as on, n (n)}<i class:o={!on}></i>{/each}
						</div>
						<div class="laser"></div>
					</div>
					<div class="scan-result">
						<div class="res"><small>Request</small><b>Juan Dela Cruz · 3 items</b></div>
						<div class="res"><small>Class</small><b>Culinary Lab 2</b></div>
						<div class="res ok"><small>Scan result</small><b>Verified · released</b></div>
					</div>
				</div>
			</article>

			<article class="st-card" use:reveal>
				<div class="t-ico"><Bot class="i" /></div>
				<h3>AI help assistant</h3>
				<p>Ask how to request, when items are due or what a status means, and get an answer straight away.</p>
				<div class="st-vis" aria-hidden="true">
					<div class="chat">
						<div class="bot-head">
							<span class="b"><Sparkles class="i" /></span><b>CHTM Cooks Assistant</b> · online
						</div>
						<div class="msg me">How far ahead can I book equipment?</div>
						<div class="msg bot">
							You can book from the day after tomorrow up to 7 days ahead. You can have one open request
							at a time.
						</div>
						<div class="msg me">What happens if a bowl breaks?</div>
						<div class="typing"><i></i><i></i><i></i></div>
					</div>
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
