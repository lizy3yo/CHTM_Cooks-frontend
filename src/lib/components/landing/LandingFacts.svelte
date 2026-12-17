<!-- The facts strip under the hero. -->
<script lang="ts">
	const facts = [
		['5 roles', 'Students, instructors, custodians and admins on one system'],
		['7 days', 'Book from the day after tomorrow up to a week ahead'],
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
