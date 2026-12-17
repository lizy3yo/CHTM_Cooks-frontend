<!--
  PersonDetails
  A person's panel, opened from any name or face staff see. A student: who
  they are, their record, recent requests and the equipment they borrow. An
  instructor or custodian: the requests they handled. Built from the requests
  this role may see (instructors: their own classes only), so it never shows
  more than the person could already look up.
-->
<script lang="ts">
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { openRequest, openEquipment } from '$lib/stores/details.svelte';
	import { formatDate } from '$lib/utils/dates';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { shownStatus, statusTone, statusText, reqCode, studentNo, initials, pieces } from '$lib/components/requests/requestModel';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import { ChevronRight } from 'lucide-svelte';

	interface Props {
		personId: string;
		role: string;
		onclose: () => void;
		onback?: (() => void) | null;
	}
	let { personId, role, onclose, onback = null }: Props = $props();

	// The same list History reads, so it is usually cached already.
	const PARAMS = { limit: 1000 };
	let all = $state<BorrowRequestRecord[] | null>(borrowRequestsAPI.peekCachedList(PARAMS)?.requests ?? null);
	$effect(() => {
		void borrowRequestsAPI
			.list(PARAMS)
			.then((r) => (all = r.requests))
			.catch(() => (all = all ?? []));
	});

	const mine = $derived(
		(all ?? []).filter((r) => String(r.studentId) === personId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
	);
	// Not a borrower: the requests they approved, prepared or handed over.
	const handled = $derived(
		mine.length
			? []
			: (all ?? [])
					.filter((r) => String(r.instructorId) === personId || String(r.custodianId) === personId)
					.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
	);
	const staffRole = $derived(handled.some((r) => String(r.instructorId) === personId) ? 'Instructor' : handled.length ? 'Lab staff' : '');
	const staff = $derived(
		handled.map((r) => (String(r.instructorId) === personId ? r.instructor : r.custodian)).find((u) => u?.fullName || u?.firstName) ?? null
	);
	const who = $derived(mine.find((r) => r.student)?.student ?? staff);
	const name = $derived(who?.fullName || [who?.firstName, who?.lastName].filter(Boolean).join(' ') || (staffRole ? staffRole : 'Student'));
	const yearBlock = $derived(
		[who?.yearLevel && who.yearLevel !== 'N/A' ? who.yearLevel : '', who?.block && who.block !== 'N/A' ? `Block ${who.block}` : ''].filter(Boolean).join(' · ') || '—'
	);
	const count = (statuses: string[]) => mine.filter((r) => statuses.includes(r.status)).length;
	const open = $derived(mine.filter((r) => ['pending_instructor', 'pending_appeal', 'approved_instructor', 'ready_for_pickup', 'borrowed', 'pending_return'].includes(r.status)));
	const equipment = $derived.by(() => {
		const by = new Map<string, { itemId: string; name: string; picture?: string; total: number; last: string }>();
		for (const r of mine)
			for (const i of r.items) {
				const e = by.get(i.itemId) ?? { itemId: i.itemId, name: i.name, picture: i.picture, total: 0, last: r.createdAt };
				e.total += i.quantity;
				if (!e.picture && i.picture) e.picture = i.picture;
				if (r.createdAt > e.last) e.last = r.createdAt;
				by.set(i.itemId, e);
			}
		return [...by.values()].sort((a, b) => b.total - a.total);
	});
	const short = (d?: string | null) => (d ? formatDate(d).replace(`, ${new Date().getFullYear()}`, '') : '—');
</script>

<SidePanel open={all !== null} title={name} tone={count(['missing']) ? 'red' : staffRole ? 'blue' : 'pink'} {onclose} label="Person details">
	{#snippet media()}
		<span class="av lg">{#if who?.profilePhotoUrl}<img src={who.profilePhotoUrl} alt="" />{:else}{initials(name)}{/if}</span>
	{/snippet}
	{#snippet subtitle()}{#if staffRole}{[staffRole, who?.email].filter(Boolean).join(' · ')}{:else}{[studentNo(who?.email) || 'Student', yearBlock !== '—' ? yearBlock : ''].filter(Boolean).join(' · ')}{/if}{/snippet}
	{#snippet badges()}
		{#if staffRole}<span class="badge t-blue">{staffRole}</span>{:else if count(['missing'])}<span class="badge t-red">Owes equipment</span>{:else if open.length}<span class="badge t-violet">Has a request open</span>{:else}<span class="badge t-green">Good standing</span>{/if}
	{/snippet}

	{#if staffRole}
		<section>
			<h4>Requests handled</h4>
			<dl class="pfacts">
				<div><dt>Approved</dt><dd>{handled.filter((r) => String(r.instructorId) === personId && r.approvedAt).length}</dd></div>
				<div><dt>Handed over</dt><dd>{handled.filter((r) => String(r.custodianId) === personId && r.pickedUpAt).length}</dd></div>
				<div><dt>All requests</dt><dd>{handled.length}</dd></div>
			</dl>
		</section>
		<section>
			<h4>Recent requests</h4>
			<ul class="plines">
				{#each handled.slice(0, 8) as r (r.id)}
					<li>
						<button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px;gap:10px" onclick={() => openRequest(r.id)} aria-label="Open {reqCode(r.id)}">
							<span class="av sm">{#if r.student?.profilePhotoUrl}<img src={r.student.profilePhotoUrl} alt="" />{:else}{initials(r.student?.fullName || 'Student')}{/if}</span>
							<span class="eqt"><span class="eqn">{r.student?.fullName || 'Student'}</span><small><span class="mono">{reqCode(r.id)}</span> · {short(r.borrowDate || r.createdAt)}</small></span>
						</button>
						<span class="badge {statusTone(shownStatus(r))}">{statusText(shownStatus(r))}</span>
					</li>
				{/each}
			</ul>
		</section>
	{:else if !mine.length}
		<section><p class="pnote">No requests from this person that you can see yet.</p></section>
	{:else}
		<section>
			<h4>All time</h4>
			<dl class="pfacts">
				<div><dt>Total requests</dt><dd>{mine.length}</dd></div>
				<div><dt>Pieces borrowed</dt><dd>{mine.reduce((a, r) => a + pieces(r), 0)}</dd></div>
				<div><dt>Returned</dt><dd>{count(['returned', 'resolved'])}</dd></div>
				<div><dt>Missing or damaged</dt><dd class={count(['missing']) ? 'c-red' : ''}>{count(['missing'])}</dd></div>
				<div><dt>Not picked up</dt><dd>{count(['expired'])}</dd></div>
				<div><dt>Year and block</dt><dd>{yearBlock}</dd></div>
			</dl>
		</section>

		<section>
			<h4>Recent requests</h4>
			<ul class="plines">
				{#each mine.slice(0, 8) as r (r.id)}
					<li>
						<button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px;gap:10px" onclick={() => openRequest(r.id)} aria-label="Open {reqCode(r.id)}">
							<span class="eph" style="--s:32px">{#if r.items[0]?.picture}<img src={sizedItemImage(r.items[0].picture, 64)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
							<span class="eqt"><span class="eqn mono">{reqCode(r.id)}</span><small>{short(r.borrowDate || r.createdAt)} · {pieces(r)} {pieces(r) === 1 ? 'piece' : 'pieces'}</small></span>
						</button>
						<span class="badge {statusTone(shownStatus(r))}">{statusText(shownStatus(r))}</span>
					</li>
				{/each}
			</ul>
		</section>

		<section>
			<h4>Equipment borrowed · {equipment.length}</h4>
			<ul class="plines">
				{#each equipment.slice(0, 10) as e (e.itemId)}
					<li>
						<button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px" onclick={() => openEquipment(e.itemId)} aria-label="See the details of {e.name}">
							<span class="eph" style="--s:32px">{#if e.picture}<img src={sizedItemImage(e.picture, 64)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
							<span class="eqt"><span class="eqn">{e.name}</span><small>Last {short(e.last)}</small></span>
						</button>
						<b>×{e.total}</b>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#snippet footer()}
		<button type="button" class="btn" onclick={onback ?? onclose}>{onback ? 'Back' : 'Close'}</button>
		<a class="btn primary" href="/{role}/history" onclick={onclose}>Open History<ChevronRight size={15} /></a>
	{/snippet}
</SidePanel>
