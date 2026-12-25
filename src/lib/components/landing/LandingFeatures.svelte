<script lang="ts">
	import { Search, UserCheck, Bell, ClipboardCheck, ChartColumn, Package, ShieldCheck } from 'lucide-svelte';
	import '$lib/styles/redesign.css';
	import CatalogShot from './shots/CatalogShot.svelte';
	import ApprovalShot from './shots/ApprovalShot.svelte';
	import NotifShot from './shots/NotifShot.svelte';
	import ReturnShot from './shots/ReturnShot.svelte';
	import ReportShot from './shots/ReportShot.svelte';
	import LedgerShot from './shots/LedgerShot.svelte';
	import { reveal } from './reveal';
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
						<CatalogShot />
					</div>
				</div>
			</article>

			<article class="tile w3" use:reveal>
				<div class="t-ico"><UserCheck class="i" /></div>
				<h3>Instructor approval</h3>
				<p>Requests go straight to the class instructor, who approves or declines them online, with a reason.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						<ApprovalShot />
					</div>
				</div>
			</article>

			<article class="tile w2" use:reveal>
				<div class="t-ico"><Bell class="i" /></div>
				<h3>Live notifications</h3>
				<p>In-app and email updates the moment a request moves.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						<NotifShot />
					</div>
				</div>
			</article>

			<article class="tile w2" use:reveal>
				<div class="t-ico"><ClipboardCheck class="i" /></div>
				<h3>Return checks</h3>
				<p>Each piece is checked at return. Missing or damaged items open a replacement case.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						<ReturnShot />
					</div>
				</div>
			</article>

			<article class="tile w2" use:reveal>
				<div class="t-ico"><ChartColumn class="i" /></div>
				<h3>Reports &amp; analytics</h3>
				<p>Monthly borrowing, inventory and variance reports, ready to export.</p>
				<div class="tile-vis" aria-hidden="true">
					<div class="vis-box">
						<ReportShot />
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
				<div class="tile-row-vis" aria-hidden="true">
					<LedgerShot />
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
