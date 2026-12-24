<!--
  PersonDetails
  A person's panel, opened from any name or face staff see. A student: who
  they are, their record, recent requests and the equipment they borrow. An
  instructor or custodian: the requests they handled. Every number opens the
  records behind it, in the same panel. Built from the requests
  this role may see (instructors: their own classes only), so it never shows
  more than the person could already look up.
-->
<script lang="ts">
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { details, openRequest, openEquipment, openPerson, rememberView } from '$lib/stores/details.svelte';
	import { formatDate } from '$lib/utils/dates';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { shownStatus, statusTone, statusText, reqCode, studentNo, initials, pieces } from '$lib/components/requests/requestModel';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import FactTile from '$lib/components/ui/FactTile.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import { ChevronLeft, ChevronRight } from 'lucide-svelte';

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
	const approved = $derived(handled.filter((r) => String(r.instructorId) === personId && r.approvedAt));
	const handedOver = $derived(handled.filter((r) => String(r.custodianId) === personId && r.pickedUpAt));
	const open = $derived(mine.filter((r) => ['pending_instructor', 'pending_appeal', 'approved_instructor', 'ready_for_pickup', 'borrowed', 'pending_return'].includes(r.status)));
	/** Requests whose equipment was really handed over: cancelled, declined and waiting ones were never borrowed. */
	const taken = $derived(mine.filter((r) => r.pickedUpAt || ['borrowed', 'pending_return', 'returned', 'missing', 'resolved'].includes(r.status)));
	const equipment = $derived.by(() => {
		const by = new Map<string, { itemId: string; name: string; picture?: string; total: number; last: string }>();
		for (const r of taken)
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

	// ── The records behind a number ───────────────────────────────────────────
	type List = 'approved' | 'handed' | 'all' | 'total' | 'pieces' | 'returned' | 'missing' | 'expired' | 'block';
	const LIST_LABEL: Record<List, string> = {
		approved: 'requests approved',
		handed: 'requests handed over',
		all: 'requests handled',
		total: 'requests in all',
		pieces: 'pieces borrowed',
		returned: 'requests returned',
		missing: 'requests with missing or damaged',
		expired: 'requests not picked up',
		block: 'people in this year and block'
	};
	const STEP = 10;
	let list = $state<List | null>((details.top?.view ?? null) as List | null);
	let filter = $state('all');
	let limit = $state(STEP);
	let topEl = $state<HTMLElement | null>(null);
	function show(l: List | null) {
		list = l;
		filter = 'all';
		limit = STEP;
		rememberView('person', personId, l);
		topEl?.closest('.pb')?.scrollTo({ top: 0 });
	}
	const listRequests = $derived.by((): BorrowRequestRecord[] => {
		if (list === 'approved') return approved;
		if (list === 'handed') return handedOver;
		if (list === 'all') return handled;
		if (list === 'total') return mine;
		if (list === 'returned') return mine.filter((r) => ['returned', 'resolved'].includes(r.status));
		if (list === 'missing' || list === 'expired') return mine.filter((r) => r.status === list);
		return [];
	});
	const groups = $derived.by(() => {
		const g = new Map<string, number>();
		for (const r of listRequests) g.set(shownStatus(r), (g.get(shownStatus(r)) ?? 0) + 1);
		return [...g.entries()].sort((a, b) => b[1] - a[1]);
	});
	const shownRequests = $derived(filter === 'all' ? listRequests : listRequests.filter((r) => shownStatus(r) === filter));
	/** Students of the same year and block, from the requests this role may see. */
	const blockmates = $derived.by(() => {
		if (list !== 'block' || !who) return [];
		const by = new Map<string, { id: string; name: string; email?: string; photo?: string | null; n: number }>();
		for (const r of all ?? []) {
			const s = r.student;
			if (!s || s.yearLevel !== who.yearLevel || s.block !== who.block) continue;
			const e = by.get(String(r.studentId)) ?? { id: String(r.studentId), name: s.fullName || 'Student', email: s.email, photo: s.profilePhotoUrl, n: 0 };
			e.n += 1;
			by.set(e.id, e);
		}
		return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
	});
	const totalPieces = $derived(taken.reduce((a, r) => a + pieces(r), 0));
	const listCount = $derived(list === 'pieces' ? totalPieces : list === 'block' ? blockmates.length : listRequests.length);
	const listLength = $derived(list === 'pieces' ? equipment.length : list === 'block' ? blockmates.length : shownRequests.length);
</script>

{#snippet requestRow(r: BorrowRequestRecord)}
	<li>
		<button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px;gap:10px" onclick={() => openRequest(r.id)} aria-label="Open {reqCode(r.id)}">
			{#if staffRole}
				<span class="av sm">{#if r.student?.profilePhotoUrl}<img src={r.student.profilePhotoUrl} alt="" loading="lazy" />{:else}{initials(r.student?.fullName || 'Student')}{/if}</span>
				<span class="eqt"><span class="eqn">{r.student?.fullName || 'Student'}</span><small><span class="mono">{reqCode(r.id)}</span> · {short(r.borrowDate || r.createdAt)}</small></span>
			{:else}
				<span class="eph" style="--s:32px">{#if r.items[0]?.picture}<img src={sizedItemImage(r.items[0].picture, 64)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
				<span class="eqt"><span class="eqn mono">{reqCode(r.id)}</span><small>{short(r.borrowDate || r.createdAt)} · {pieces(r)} {pieces(r) === 1 ? 'piece' : 'pieces'}</small></span>
			{/if}
		</button>
		<span class="badge {statusTone(shownStatus(r))}">{statusText(shownStatus(r))}</span>
	</li>
{/snippet}

{#snippet equipmentRow(e: (typeof equipment)[number])}
	<li>
		<button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px" onclick={() => openEquipment(e.itemId)} aria-label="See the details of {e.name}">
			<span class="eph" style="--s:32px">{#if e.picture}<img src={sizedItemImage(e.picture, 64)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
			<span class="eqt"><span class="eqn">{e.name}</span><small>Last {short(e.last)}</small></span>
		</button>
		<b>×{e.total}</b>
	</li>
{/snippet}

<SidePanel open={all !== null} title={name} tone={count(['missing']) ? 'red' : staffRole ? 'blue' : 'pink'} {onclose} label="Person details">
	{#snippet media()}
		<span class="av lg">{#if who?.profilePhotoUrl}<img src={who.profilePhotoUrl} alt="" />{:else}{initials(name)}{/if}</span>
	{/snippet}
	{#snippet subtitle()}{#if staffRole}{[staffRole, who?.email].filter(Boolean).join(' · ')}{:else}{[studentNo(who?.email) || 'Student', yearBlock !== '—' ? yearBlock : ''].filter(Boolean).join(' · ')}{/if}{/snippet}
	{#snippet badges()}
		{#if staffRole}<span class="badge t-blue">{staffRole}</span>{:else if count(['missing'])}<span class="badge t-red">Owes equipment</span>{:else if open.length}<span class="badge t-violet">Has a request open</span>{:else}<span class="badge t-green">Good standing</span>{/if}
	{/snippet}

	<span bind:this={topEl} hidden></span>
	{#if list}
		<button type="button" class="link back" onclick={() => show(null)}><ChevronLeft size={14} />Back to {name}</button>
		<div class="dsum">
			<div class="dhead"><b>{listCount}</b><span>{listCount === 1 ? LIST_LABEL[list].replace(/^requests/, 'request').replace(/^pieces/, 'piece').replace(/^people/, 'person') : LIST_LABEL[list]}</span></div>
			{#if groups.length > 1}
				<div class="dchips">
					<button type="button" class="dchip" class:on={filter === 'all'} onclick={() => ((filter = 'all'), (limit = STEP))}>All <b>{listRequests.length}</b></button>
					{#each groups as [k, n] (k)}
						<button type="button" class="dchip" class:on={filter === k} onclick={() => ((filter = k), (limit = STEP))}>{statusText(k)} <b>{n}</b></button>
					{/each}
				</div>
			{/if}
		</div>
		<section>
			<h4>{list === 'pieces' ? 'Equipment' : list === 'block' ? yearBlock : filter === 'all' ? 'All' : statusText(filter)} · {listLength}</h4>
			{#if listLength}
				<ul class="plines">
					{#if list === 'pieces'}
						{#each equipment.slice(0, limit) as e (e.itemId)}{@render equipmentRow(e)}{/each}
					{:else if list === 'block'}
						{#each blockmates.slice(0, limit) as p (p.id)}
							<li>
								<button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px;gap:10px" disabled={p.id === personId} onclick={() => openPerson(p.id)} aria-label="See the details of {p.name}">
									<span class="av sm">{#if p.photo}<img src={p.photo} alt="" loading="lazy" />{:else}{initials(p.name)}{/if}</span>
									<span class="eqt"><span class="eqn">{p.name}</span><small>{p.id === personId ? 'This student' : studentNo(p.email) || 'Student'}</small></span>
								</button>
								<span>{p.n} {p.n === 1 ? 'request' : 'requests'}</span>
							</li>
						{/each}
					{:else}
						{#each shownRequests.slice(0, limit) as r (r.id)}{@render requestRow(r)}{/each}
					{/if}
				</ul>
				{#if listLength > limit}<p class="dmore"><button type="button" class="link" onclick={() => (limit += 20)}>Show more ({listLength - limit} left)</button></p>{/if}
			{:else}
				<p class="pnote">No requests here.</p>
			{/if}
		</section>
	{:else if staffRole}
		<section>
			<h4>Requests handled</h4>
			<dl class="pfacts">
				<FactTile label="Approved" value={approved.length} onclick={() => show('approved')} />
				<FactTile label="Handed over" value={handedOver.length} onclick={() => show('handed')} />
				<FactTile label="All requests" value={handled.length} onclick={() => show('all')} />
			</dl>
		</section>
		<section>
			<h4>Recent requests</h4>
			<ul class="plines">
				{#each handled.slice(0, 8) as r (r.id)}{@render requestRow(r)}{/each}
			</ul>
		</section>
	{:else if !mine.length}
		<section><p class="pnote">No requests from this person that you can see yet.</p></section>
	{:else}
		<section>
			<h4>All time</h4>
			<dl class="pfacts">
				<FactTile label="Total requests" value={mine.length} onclick={() => show('total')} />
				<FactTile label="Pieces borrowed" value={totalPieces} onclick={() => show('pieces')} />
				<FactTile label="Returned" value={count(['returned', 'resolved'])} onclick={() => show('returned')} />
				<FactTile label="Missing or damaged" value={count(['missing'])} tone={count(['missing']) ? 'c-red' : ''} onclick={() => show('missing')} />
				<FactTile label="Not picked up" value={count(['expired'])} onclick={() => show('expired')} />
				<FactTile label="Year and block" value={yearBlock} onclick={yearBlock !== '—' ? () => show('block') : undefined} />
			</dl>
		</section>

		<section>
			<h4>Recent requests</h4>
			<ul class="plines">
				{#each mine.slice(0, 8) as r (r.id)}{@render requestRow(r)}{/each}
			</ul>
		</section>

		{#if equipment.length}
			<section>
				<h4>Equipment borrowed · {equipment.length}</h4>
				<ul class="plines">
					{#each equipment.slice(0, 10) as e (e.itemId)}{@render equipmentRow(e)}{/each}
				</ul>
			</section>
		{/if}
	{/if}

	{#snippet footer()}
		<button type="button" class="btn" onclick={list ? () => show(null) : (onback ?? onclose)}>{list || onback ? 'Back' : 'Close'}</button>
		<a class="btn primary" href="/{role}/history" onclick={onclose}>Open History<ChevronRight size={15} /></a>
	{/snippet}
</SidePanel>
