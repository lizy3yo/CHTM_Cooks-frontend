<!-- The facts strip under the hero. -->
<script lang="ts">
	const facts = [
		['5 roles', 'Students, instructors, custodians and admins on one system'],
		['2 days', 'Book for the day after tomorrow or the day after that'],
		['1 scan', 'A QR code releases and tracks every borrowed item'],
		['Real time', 'Approvals, pickups and returns update instantly']
	];
</script>

<section class="facts">
	<div class="wrap">
		{#each facts as [value, label] (value)}
			<div class="fact"><b>{value}</b><span>{label}</span></div>
		{/each}
	</div>
</section>
