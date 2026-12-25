<!--
  An equipment's "Recent changes" as the app draws it (inventory/EquipmentPanel.svelte):
  the stock ledger timeline with who made each change, when, and by how much.
  Same icons, colours and labels (StockLedger type labels); sample entries.
-->
<script lang="ts">
	import { ArrowUpRight, Undo2, Gift, Ban } from 'lucide-svelte';
	import bowl from '$lib/assets/Equipment/v2/007-bowl.png';
	import { dayTime } from '../appSample';

	const TONEC = { green: '#059669', red: '#dc2626', violet: '#7c3aed' } as const;
	const rows = [
		{ icon: ArrowUpRight, tone: TONEC.violet, label: 'Picked up (request) by Mark Santos · REQ-224', when: dayTime(0, 13, 5), change: -2 },
		{ icon: Undo2, tone: TONEC.green, label: 'Returned (request) by Mark Santos · REQ-219', when: dayTime(-1, 16, 40), change: 4 },
		{ icon: Gift, tone: TONEC.green, label: 'Donation received by Mark Santos', when: dayTime(-3, 10, 15), change: 6 },
		{ icon: Ban, tone: TONEC.red, label: 'Written off by Mark Santos', when: `${dayTime(-6, 15, 30)} · Cracked rim`, change: -1 }
	];
	const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);
</script>

<div class="rd shot-led">
	<div class="head">
		<span class="eph" style="--s:36px"><img src={bowl} alt="" width="36" height="36" loading="lazy" decoding="async" /></span>
		<div><b>Mixing Bowl</b><small>Recent changes</small></div>
	</div>
	<ol class="tl">
		{#each rows as m (m.label)}
			<li style="--tc:{m.tone}">
				<span class="tld"><m.icon size={13} /></span>
				<div><b>{m.label}</b><small>{m.when}</small></div>
				<span class="b {m.change < 0 ? 'c-red' : 'c-green'}">{signed(m.change)}</span>
			</li>
		{/each}
	</ol>
</div>

<style>
	.shot-led { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px 2px; box-shadow: var(--shadow); }
	.head { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
	.head b { display: block; font-size: 14px; }
	.head small { display: block; font-size: 12px; color: var(--muted); }
	.eph img { object-fit: contain; padding: 4px; }
</style>
