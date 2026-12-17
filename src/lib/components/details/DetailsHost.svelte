<!--
  DetailsHost
  Mounted once in the protected layout. Shows the panel of the record last
  clicked anywhere in the app (equipment, request, case, person) on top of any
  panel or dialog already open. Panels stack: Back returns to the one before.
  Students see only their own things: the catalog panel for equipment, their
  request (on its own page), and never other people.
-->
<script lang="ts">
	import { goto, afterNavigate } from '$app/navigation';
	import { user } from '$lib/stores/auth';
	import { details, closeDetails, closeAllDetails } from '$lib/stores/details.svelte';
	import { borrowRequestsAPI } from '$lib/api/borrowRequests';
	import { OPEN_STATUSES } from '$lib/components/student/request/requestTracker';
	import type { StaffRole } from '$lib/components/requests/requestModel';
	import StudentEquipmentDetails from './StudentEquipmentDetails.svelte';
	import StaffEquipmentDetails from './StaffEquipmentDetails.svelte';
	import StaffRequestDetails from './StaffRequestDetails.svelte';
	import StaffCaseDetails from './StaffCaseDetails.svelte';
	import PersonDetails from './PersonDetails.svelte';

	const top = $derived(details.top);
	const role = $derived($user?.role ?? '');
	const isStudent = $derived(role === 'student');
	const back = $derived(details.depth > 1 ? closeDetails : null);

	// A new page starts with no panel open.
	afterNavigate(({ from, to }) => {
		if (from?.url.pathname !== to?.url.pathname) closeAllDetails();
	});

	// Students: their request opens where they already follow it, finished
	// ones in History; cases are on their dashboard; people never open.
	$effect(() => {
		if (!top || !isStudent || top.kind === 'equipment') return;
		const entry = top;
		closeDetails();
		if (entry.kind === 'case') void goto('/student/dashboard');
		else if (entry.kind === 'request') {
			const cached = borrowRequestsAPI.peekCachedList({ sortBy: 'createdAt', limit: 1000 })?.requests.find((r) => String(r.id) === entry.id);
			const go = (open: boolean) => goto(open ? '/student/request' : `/student/account/history?id=${entry.id}`);
			if (cached) void go(OPEN_STATUSES.includes(cached.status));
			else
				borrowRequestsAPI
					.getById(entry.id)
					.then((r) => go(OPEN_STATUSES.includes(r.status)))
					.catch(() => goto('/student/account/history'));
		}
	});

	// Escape closes the panel on top only, not the one underneath.
	function onKey(e: KeyboardEvent) {
		if (!top || e.key !== 'Escape') return;
		if (document.querySelector('.pv')) return; // the full photo closes first
		e.preventDefault();
		e.stopPropagation();
		closeDetails();
	}
</script>

<svelte:window onkeydowncapture={onKey} />

{#if top && role}
	{#key `${top.kind}:${top.id}`}
		<div class="dhost">
			{#if top.kind === 'equipment'}
				{#if isStudent}
					<StudentEquipmentDetails itemId={top.id} onclose={closeDetails} />
				{:else}
					<StaffEquipmentDetails itemId={top.id} {role} onclose={closeAllDetails} onback={back} />
				{/if}
			{:else if !isStudent && top.kind === 'request'}
				<StaffRequestDetails requestId={top.id} role={role as StaffRole} onclose={closeDetails} oncloseall={closeAllDetails} />
			{:else if !isStudent && top.kind === 'case'}
				<StaffCaseDetails caseId={top.id} {role} onclose={closeDetails} />
			{:else if !isStudent && top.kind === 'person'}
				<PersonDetails personId={top.id} {role} onclose={closeAllDetails} onback={back} />
			{/if}
		</div>
	{/key}
{/if}

<style>
	/* Above any panel or dialog already open; below the full photo. */
	.dhost :global(.rd-scrim) {
		z-index: 85;
	}
	.dhost :global(.rd.panel) {
		z-index: 86;
	}
	/* Case dialogs opened from a case panel here sit above it. */
	.dhost :global(.rd-mscrim) {
		z-index: 87;
	}
	.dhost :global(.rd.modal) {
		z-index: 88;
	}
</style>
