<!--
  The custodian's return check as the app draws it (custodian/ItemInspectionModal.svelte):
  the tally tiles and one equipment line with good, damaged and missing
  pieces, and the note asked for when a piece is damaged. Shared styles (redesign.css); the input look is the dialog's own.
-->
<script lang="ts">
	import bowl from '$lib/assets/Equipment/v2/007-bowl.png';

	const tiles = [
		{ label: 'Borrowed', n: 7, color: '#6b7280' },
		{ label: 'Good', n: 6, color: '#059669' },
		{ label: 'Damaged', n: 1, color: '#d97706' },
		{ label: 'Missing', n: 0, color: '#dc2626' }
	];
	const counts = [
		['Good', 3],
		['Damaged', 1],
		['Missing', 0]
	] as const;
</script>

<div class="rd shot-ret">
	<div class="mtiles">
		{#each tiles as t (t.label)}
			<div class="mtile" style="--tc:{t.color}"><span><i></i>{t.label}</span><b>{t.n}</b></div>
		{/each}
	</div>
	<div class="insp issue">
		<div class="pickrow">
			<span class="eph" style="--s:40px"><img src={bowl} alt="" width="40" height="40" loading="lazy" decoding="async" /></span>
			<div><b>Mixing bowl</b><small>4 borrowed · Prep ware</small></div>
		</div>
		<div class="qty">
			{#each counts as [label, n] (label)}
				<label class="fld"><span>{label}</span><input value={n} readonly={label === 'Good'} tabindex="-1" aria-label={label} /></label>
			{/each}
		</div>
		<div class="insp-more">
			<label class="fld full"><span>What happened <em>*</em></span><textarea rows="1" tabindex="-1" readonly>Rim dented, cannot be used</textarea></label>
		</div>
	</div>
</div>

<style>
	.mtiles { grid-template-columns: repeat(2, minmax(0, 1fr)); margin-bottom: 10px; gap: 6px; }
	.mtile { padding: 8px 10px; }
	.mtile b { font-size: 19px; }
	.mtile span { font-size: 11.5px; }
	.eph img { object-fit: contain; padding: 5px; }
	.insp .qty { margin: 8px 0 0; display: flex; gap: 8px; }
	/* The dialog's field look (.rd.modal inputs in redesign.css). */
	.qty input { font: inherit; font-size: 13px; border: 1px solid var(--line2); border-radius: 10px; padding: 7px 6px; background: var(--card); color: var(--text); width: 60px; text-align: center; }
	.qty input[readonly] { background: var(--hover); color: var(--muted); }
	.insp-more textarea { font: inherit; font-size: 13px; border: 1px solid var(--line2); border-radius: 10px; padding: 8px 12px; background: var(--card); color: var(--text); resize: none; }
	.insp { margin-bottom: 0; }
</style>
