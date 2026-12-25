<!--
  The student's equipment catalog as the app draws it (student/catalog/+page.svelte):
  the search row and the equipment cards with what is free on the first two
  bookable days. The card styles are the page's own (copied, since they are
  scoped to that page). Sample items, drawn pictures.
-->
<script lang="ts">
	import { Search, Plus } from 'lucide-svelte';
	import knives from '$lib/assets/Equipment/v2/006-knives.png';
	import bowl from '$lib/assets/Equipment/v2/007-bowl.png';
	import rollingPin from '$lib/assets/Equipment/v2/008-rolling-pin.png';
	import { bookableDay } from '../appSample';

	const days = [bookableDay(2), bookableDay(3)];
	const level = (n: number) => (n >= 3 ? 'ok' : n > 0 ? 'lo' : 'no');

	const items = [
		{ name: 'Chef Knife', type: 'Knives', img: knives, size: '8 in', required: true, sizes: 0, free: [8, 6] },
		{ name: 'Mixing Bowl', type: 'Prep ware', img: bowl, size: '', required: false, sizes: 3, free: [2, 4] },
		{ name: 'Rolling Pin', type: 'Baking tools', img: rollingPin, size: 'Wooden', required: false, sizes: 0, free: [0, 1] }
	];
</script>

<div class="rd shot-cat">
	<div class="tools">
		<label class="search">
			<Search size={16} />
			<input placeholder="Search by name or size, e.g. baking pan 10" tabindex="-1" readonly />
		</label>
	</div>
	<div class="pgrid">
		{#each items as item (item.name)}
			<article class="pc">
				<span class="pc-media">
					<span class="noimg"><img src={item.img} alt="" width="64" height="64" loading="lazy" decoding="async" /></span>
					{#if item.required}<span class="pcb req">Required</span>{/if}
					{#if item.sizes > 1}<span class="pcb nsz">{item.sizes} sizes</span>{/if}
				</span>
				<div class="pc-body">
					<span class="pc-type">{item.type}</span>
					<span class="pc-name">{item.name}</span>
					{#if item.size}<span class="sz1">Size <b>{item.size}</b></span>{/if}
					<span class="frees">
						{#each item.free as n, i (i)}
							<span class="frc {level(n)}"><i></i>{days[i]}<b>{n ? `${n} free` : 'None'}</b></span>
						{/each}
					</span>
				</div>
				<div class="pc-foot">
					<span class="btn sm primary"><Plus size={14} />Add to request</span>
				</div>
			</article>
		{/each}
	</div>
</div>

<style>
	/* From student/catalog/+page.svelte (page-scoped there). */
	.pgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
	.pc { position: relative; display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--line); border-radius: 16px; overflow: hidden; min-width: 0; }
	.pc-media { position: relative; display: block; width: 100%; aspect-ratio: 4 / 3; background: #f3efe8; overflow: hidden; }
	.noimg { position: absolute; inset: 0; display: grid; place-items: center; }
	.noimg img { width: 46%; height: auto; max-width: 64px; }
	.pcb { position: absolute; font-size: 11px; font-weight: 700; padding: 4px 9px; border-radius: 999px; }
	.pcb.req { top: 10px; left: 10px; background: rgba(255, 255, 255, 0.94); color: #6d28d9; border: 1px solid #ddd6fe; }
	.pcb.nsz { bottom: 10px; left: 10px; background: rgba(17, 24, 39, 0.8); color: #fff; }
	.pc-body { padding: 11px 12px 4px; display: flex; flex-direction: column; gap: 7px; flex: 1; min-width: 0; }
	.pc-type { font-size: 10.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
	.pc-name { margin-top: -4px; font-size: 14.5px; line-height: 1.3; font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
	.sz1 { font-size: 12.5px; color: var(--muted); }
	.sz1 b { color: var(--text); font-weight: 700; }
	.frees { display: flex; flex-direction: column; gap: 5px; margin-top: auto; }
	.frc { display: flex; align-items: center; gap: 7px; padding: 6px 9px; border-radius: 9px; font-size: 12px; color: var(--text2); background: var(--soft); white-space: nowrap; }
	.frc i { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; }
	.frc b { margin-left: auto; font-size: 12.5px; }
	.frc.ok i { background: #10b981; }
	.frc.ok b { color: #047857; }
	.frc.lo i { background: #f59e0b; }
	.frc.lo b { color: #b45309; }
	.frc.no i { background: #9ca3af; }
	.frc.no b { color: #6b7280; }
	.pc-foot { padding: 10px 12px 12px; }
	.pc-foot .btn { width: 100%; }
	.tools { margin-bottom: 12px; }
	/* Columns follow the tile's own width, like the catalog's auto-fill grid. */
	.shot-cat { container-type: inline-size; }
	@container (max-width: 440px) {
		.pgrid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.pc:nth-child(3) { display: none; }
	}
</style>
