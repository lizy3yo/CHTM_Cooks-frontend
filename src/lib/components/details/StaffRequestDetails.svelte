<!--
  StaffRequestDetails
  The request panel (the same one the Requests page uses), opened from any
  request number. Its next-step buttons take the person to the request on the
  Requests page, where every action and dialog lives.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { classCodesAPI } from '$lib/api/classCodes';
	import { toastStore } from '$lib/stores/toast';
	import RequestPanel from '$lib/components/requests/RequestPanel.svelte';
	import type { StaffRole } from '$lib/components/requests/requestModel';

	interface Props {
		requestId: string;
		role: StaffRole;
		onclose: () => void;
		/** Closes every panel (before going to the Requests page). */
		oncloseall: () => void;
	}
	let { requestId, role, onclose, oncloseall }: Props = $props();

	let request = $state<BorrowRequestRecord | null>(null);
	let classLabel = $state('');
	$effect(() => {
		const want = requestId;
		borrowRequestsAPI
			.getById(want)
			.then(async (r) => {
				if (want !== requestId) return;
				request = r;
				if (!r.classCodeId) return;
				try {
					const c = classCodesAPI.peekCachedById(r.classCodeId) ?? (await classCodesAPI.getById(r.classCodeId));
					classLabel = [c.courseCode, c.section].filter(Boolean).join(' - ') || c.code;
				} catch {
					/* the class name is optional */
				}
			})
			.catch(() => {
				toastStore.error('Could not open that request.');
				onclose();
			});
	});
</script>

<RequestPanel
	{request}
	{role}
	{classLabel}
	{onclose}
	onAction={(_, r) => {
		oncloseall();
		void goto(`/${role}/requests?requestId=${r.id}`);
	}}
/>
