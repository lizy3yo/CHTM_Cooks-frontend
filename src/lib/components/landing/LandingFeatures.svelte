<script lang="ts">
	import {
		Search,
		UserCheck,
		Bell,
		CircleCheck,
		Clock,
		ClipboardCheck,
		TriangleAlert,
		ChartColumn,
		Package,
		ShieldCheck
	} from 'lucide-svelte';
	import knives from '$lib/assets/Equipment/v2/006-knives.png';
	import spatula from '$lib/assets/Equipment/v2/003-spatula.png';
	import chefHat from '$lib/assets/Equipment/v2/004-chef-hat.png';
	import { reveal } from './reveal';

	const catalog = [
		{ name: 'Chef knife set', img: knives, label: '8 available', tone: 'ok' },
		{ name: 'Spatula', img: spatula, label: '2 left', tone: 'low' },
		{ name: 'Chef hat', img: chefHat, label: 'All borrowed', tone: 'out' }
	];

	const approvals = [
		{ initials: 'JD', name: 'Juan Dela Cruz', meta: '3 items · Culinary Lab 2', tone: '', done: false },
		{ initials: 'AR', name: 'Ana Reyes', meta: '2 items · Baking Lab', tone: 'b', done: false },
		{ initials: 'MS', name: 'Mark Santos', meta: '5 items · Culinary Lab 1', tone: 'c', done: true }
	];

	const bars = [45, 62, 38, 80, 66, 92];
	const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

	const ledger = [
		['Returned · Chef knife set', '+2', 'up'],
		['Released · Mixing bowl', '−4', 'down'],
		['Donation · Rolling pin', '+6', 'up'],
		['Damaged · Mixing bowl', '−1', 'down']
	];
</script>

<section class="sec" id="core-features">
	<div class="wrap">
		<div class="sec-head" use:reveal>
			<div class="eyebrow">Core features</div>
			<h2 class="h2">Everything the lab runs on, in one place.</h2>
			<p class="lead">
				From the catalog to the final return check, every step lives in one system that students and
				staff share.
			</p>
		</div>

		<div class="bento">
			<article class="tile w3" use:reveal>
				<div class="t-ico"><Search class="i" /></div>
				<h3>Equipment catalog</h3>
				<p>Browse every tool in the lab with live availability, so you know what is free before you ask for it.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						<div class="search"><Search class="i" /> Search equipment…</div>
						<div class="cat-grid">
							{#each catalog as c (c.name)}
								<div class="cat">
									<img src={c.img} alt="" width="34" height="34" loading="lazy" decoding="async" />
									<b>{c.name}</b><span class="avail {c.tone}">{c.label}</span>
								</div>
							{/each}
						</div>
					</div>
				</div>
			</article>

			<article class="tile w3" use:reveal>
				<div class="t-ico"><UserCheck class="i" /></div>
				<h3>Instructor approval</h3>
				<p>Requests go straight to the class instructor, who approves or declines them online, with a reason.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						{#each approvals as a (a.name)}
							<div class="approve-row">
								<span class="av {a.tone}">{a.initials}</span>
								<div><b>{a.name}</b><small>{a.meta}</small></div>
								<div class="mini-btns">
									{#if a.done}
										<span class="status s-prep" style="box-shadow:none">Approved</span>
									{:else}
										<span>Decline</span><span class="yes">Approve</span>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				</div>
			</article>

			<article class="tile w2" use:reveal>
				<div class="t-ico"><Bell class="i" /></div>
				<h3>Live notifications</h3>
				<p>In-app and email updates the moment a request moves.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						<div class="notif">
							<span class="ico" style="background:#ecfdf5;color:#047857"><CircleCheck class="i" /></span>
							<div><b>Approved</b><small>Culinary Lab 2</small></div>
							<time>now</time>
						</div>
						<div class="notif">
							<span class="ico" style="background:#fffbeb;color:#b45309"><Clock class="i" /></span>
							<div><b>Return due today</b><small>By 4:00 PM</small></div>
							<time>2h</time>
						</div>
					</div>
				</div>
			</article>

			<article class="tile w2" use:reveal>
				<div class="t-ico"><ClipboardCheck class="i" /></div>
				<h3>Return checks</h3>
				<p>Each piece is checked at return. Missing or damaged items open a replacement case.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						<div class="case">
							<span class="ico"><TriangleAlert class="i" /></span>
							<div>
								<b style="font-size:12.5px;display:block">Replacement case</b>
								<small style="color:var(--muted);font-size:11.5px">1 mixing bowl · damaged</small>
							</div>
						</div>
						<div class="ledger-row" style="margin-top:10px"><span>Pieces checked</span><b>6 of 7</b></div>
						<div class="ledger-row"><span>Status</span><span class="status s-returned">Returned</span></div>
					</div>
				</div>
			</article>

			<article class="tile w2" use:reveal>
				<div class="t-ico"><ChartColumn class="i" /></div>
				<h3>Reports &amp; analytics</h3>
				<p>Monthly borrowing, inventory and variance reports, ready to export.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						<div class="bars">
							{#each bars as h, i (i)}<i style="height:{h}%"></i>{/each}
						</div>
						<div class="bar-legend">
							{#each months as m (m)}<span>{m}</span>{/each}
						</div>
					</div>
				</div>
			</article>

			<article class="tile w4 tile-row" use:reveal>
				<div class="tile-row-text">
					<div class="t-ico"><Package class="i" /></div>
					<h3>Inventory with a full stock ledger</h3>
					<p>
						Every stock change, from releases and returns to donations and counts, is recorded with who
						made it and when. The numbers always add up.
					</p>
				</div>
				<div class="vis-box tile-row-vis" aria-hidden="true">
					{#each ledger as [label, delta, dir] (label)}
						<div class="ledger-row"><span>{label}</span><span class="delta {dir}">{delta}</span></div>
					{/each}
				</div>
			</article>

			<article class="tile w2" use:reveal>
				<div class="t-ico"><ShieldCheck class="i" /></div>
				<h3>Secure by default</h3>
				<p>Role-based access, an activity log of every action, and protection against repeated failed sign-ins.</p>
			</article>
		</div>
	</div>
</section>
