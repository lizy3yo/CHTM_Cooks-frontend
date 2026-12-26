<!--
  The instructor's Requests page, "Under review" tab, as the app draws it
  (requests/RequestsManager.svelte): the tabs and the request rows with the
  Approve button. Same classes and shared styles (redesign.css); sample people.
-->
<script lang="ts">
	import { ChevronRight } from 'lucide-svelte';
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import { shortDay } from '../appSample';

	const rows = [
		{ code: 'REQ-224', sent: shortDay(0), name: 'Juan Dela Cruz', no: '202400118 · HM 101 - BSHM 1-A', due: shortDay(2), what: '2 equipment · 3 pieces' },
		{ code: 'REQ-223', sent: shortDay(0), name: 'Ana Villanueva', no: '202400342 · HM 101 - BSHM 1-A', due: shortDay(3), what: '4 equipment · 6 pieces' },
		{ code: 'REQ-221', sent: shortDay(-1), name: 'Mark Santos', no: '202400507 · HM 102 - BSHM 1-B', due: shortDay(3), what: '3 equipment · 5 pieces' }
	];
</script>

<div class="rd shot-req">
	<div class="tabs">
		<button type="button" class="on" tabindex="-1">Under review<span class="n">3</span></button>
		<button type="button" tabindex="-1">Being prepared<span class="n">1</span></button>
		<button type="button" tabindex="-1">Ready for pickup<span class="n">2</span></button>
	</div>
	<div class="tw">
		<table>
			<colgroup><col /><col style="width:34%" /><col style="width:88px" /><col style="width:28px" /></colgroup>
			<thead>
				<tr><th>Student</th><th>Due back</th><th></th><th></th></tr>
			</thead>
			<tbody>
				{#each rows as r (r.code)}
					<tr class="r">
						<td data-l="Student">
							<div class="who">
								<PersonAvatar name={r.name} size={32} />
								<div><span class="b">{r.name}</span><span class="s">{r.no}</span></div>
							</div>
						</td>
						<td data-l="Due back">{r.due}<span class="s">{r.what}</span></td>
						<td class="rowact"><span class="btn sm primary">Approve</span></td>
						<td class="chev"><ChevronRight size={16} /></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	.shot-req .tabs { margin: 0 0 12px; }
	.shot-req .tw td { padding: 10px 12px; }
	.shot-req .tw th { padding: 9px 12px; }
	.shot-req .s { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
