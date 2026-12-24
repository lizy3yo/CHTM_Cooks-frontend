<!--
  UnderReviewPanel
  What the dashboard's Under review number is made of, for roles whose Requests
  page starts after the instructor's approval (custodian). View-only: every
  request still waiting for an instructor, oldest first. A row opens that
  request's details on top.
-->
<script lang="ts">
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { openRequest } from '$lib/stores/details.svelte';
	import { initials, pieces, reqCode, shownStatus, statusText, statusTone } from '$lib/components/requests/requestModel';
	import { formatDate } from '$lib/utils/dates';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';

	interface Props {
		open: boolean;
		/** Changes when the dashboard refreshes, so an open panel stays current. */
		version?: string;
		onclose: () => void;
	}
	let { open, version = '', onclose }: Props = $props();

	const PARAMS = { statuses: ['pending_instructor', 'pending_appeal'], limit: 1000 } satisfies Parameters<typeof borrowRequestsAPI.list>[0];

	let rows = $state<BorrowRequestRecord[] | null>(null);
	let failed = $state(false);
	let tries = $state(0);
	$effect(() => {
		if (!open) return;
		void version;
		void tries;
		let current = true;
		failed = false;
		borrowRequestsAPI
			.list(PARAMS)
			.then((r) => {
				if (current) rows = [...r.requests].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
			})
			.catch(() => {
				if (current) failed = true;
			});
		return () => (current = false);
	});
</script>

<SidePanel {open} title="Under review" tone="amber" label="Requests under review" {onclose}>
	{#snippet subtitle()}Waiting for the instructor to approve. They reach you once approved.{/snippet}

	<section>
		{#if rows?.length}
			<h4>Oldest first · {rows.length}</h4>
			<ul class="plines">
				{#each rows as r (r.id)}
					<li>
						<button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px;gap:10px" onclick={() => openRequest(r.id)} aria-label="Open {reqCode(r.id)} for {r.student?.fullName || 'the student'}">
							<span class="av sm">{#if r.student?.profilePhotoUrl}<img src={r.student.profilePhotoUrl} alt="" />{:else}{initials(r.student?.fullName || 'Student')}{/if}</span>
							<span class="eqt">
								<span class="eqn">{r.student?.fullName || 'Student'}</span>
								<small><span class="mono">{reqCode(r.id)}</span> · sent {formatDate(r.createdAt)} · {pieces(r)} {pieces(r) === 1 ? 'piece' : 'pieces'}</small>
							</span>
						</button>
						<span class="badge {statusTone(shownStatus(r))}">{statusText(shownStatus(r))}</span>
					</li>
				{/each}
			</ul>
		{:else if failed}
			<p class="pnote">Could not load the requests. <button type="button" class="btn sm" onclick={() => (tries += 1)}>Try again</button></p>
		{:else if rows}
			<p class="pnote">No requests are waiting for an instructor.</p>
		{:else}
			<p class="pnote">Loading the requests…</p>
		{/if}
	</section>

	{#snippet footer()}
		<button type="button" class="btn" onclick={onclose}>Close</button>
	{/snippet}
</SidePanel>
