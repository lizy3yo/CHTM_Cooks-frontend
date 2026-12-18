<!--
  DetailsHost
  Mounted once in the protected layout. Shows the panel of the record last
  clicked anywhere in the app (equipment, request, case, person) on top of any
  panel or dialog already open. Panels stack: Back returns to the one before.
  Students see only their own things: the catalog panel for equipment, their
  request (on its own page), and never other people.
  It also shows any small equipment photo full size when the photo itself is
  clicked; the rest of its row still opens the details.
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
	import PhotoViewer from '$lib/components/ui/PhotoViewer.svelte';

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

	// Small equipment photos (in rows, lists and panels) open full size.
	const THUMBS = '.eph, .rc-th, .lth';
	let photo = $state<{ src: string; title: string } | null>(null);

	/** The original photo: drop the Cloudinary resize a thumbnail asked for. */
	function fullSize(src: string): string {
		return src.replace(/(\/upload\/)[a-z]{1,3}_[^/]*\//, '$1');
	}

	function onPhotoClick(e: MouseEvent) {
		const img = e.target instanceof HTMLImageElement ? e.target : null;
		const thumb = img?.closest<HTMLElement>(THUMBS);
		if (!img || !thumb || img.closest('.pv')) return;
		e.preventDefault();
		e.stopPropagation();
		const row = thumb.closest('li, tr, .lrow, .rqitem, button, .drow, .rc-row');
		const label = thumb.getAttribute('aria-label')?.replace(/^See (the (equipment )?details of|the full photo of)\s*/i, '');
		const title = img.alt || label || row?.querySelector('.eqn, .pt b, b, strong, .font-semibold')?.textContent?.trim() || 'Equipment photo';
		photo = { src: fullSize(img.currentSrc || img.src), title };
	}

	// Escape closes the panel on top only, not the one underneath.
	function onKey(e: KeyboardEvent) {
		if (!top || e.key !== 'Escape') return;
		if (document.querySelector('.pv')) return; // the full photo closes first
		e.preventDefault();
		e.stopPropagation();
		closeDetails();
	}
</script>

<svelte:window onkeydowncapture={onKey} onclickcapture={onPhotoClick} />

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

{#if photo}
	<PhotoViewer open title={photo.title} photos={[{ src: photo.src, alt: photo.title }]} index={0} onindex={() => {}} onclose={() => (photo = null)} />
{/if}
