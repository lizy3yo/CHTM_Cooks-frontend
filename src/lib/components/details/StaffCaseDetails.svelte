<!--
  StaffCaseDetails
  The replacement case panel (the same one Requests > Missing or damaged
  uses), opened from any case. Ping, ratio, price and Record work here too.
-->
<script lang="ts">
	import { replacementObligationsAPI, type ReplacementObligation } from '$lib/api/replacementObligations';
	import { toastStore } from '$lib/stores/toast';
	import ReplacementCasePanel from '$lib/components/replacement/ReplacementCasePanel.svelte';

	interface Props {
		caseId: string;
		role: string;
		onclose: () => void;
	}
	let { caseId, role, onclose }: Props = $props();

	let kase = $state<ReplacementObligation | null>(null);
	function load(force = false) {
		const want = caseId;
		replacementObligationsAPI
			.getObligation(want, { forceRefresh: force })
			.then((r) => {
				if (want === caseId) kase = r.obligation;
			})
			.catch(() => {
				toastStore.error('Could not open that case.');
				onclose();
			});
	}
	$effect(() => load());
</script>

<ReplacementCasePanel
	{kase}
	{role}
	{onclose}
	requestsHref="/{role}/requests?case={caseId}"
	onchanged={(c) => (c ? (kase = c) : load(true))}
/>
