<!--
  RequestPanel
  The details of one borrow request, laid out like the approved preview
  (custodian-preview/pages.js reqPanel + panels.js reqHero):
   1. Where it is: a five-step progress bar and a card saying what is due.
   2. Next step, in plain words, when this role has one.
   3. Equipment with photos and how many of each.
   4. Purpose (and the decline or appeal reason, when there is one).
   5. Request information as a grid.
   6. Steps: who did what and when.
  The footer holds the next-step button. Shared by every staff role.
-->
<script lang="ts">
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import { openEquipment } from '$lib/stores/details.svelte';
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import type { BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { buildRequestTimeline, approverName, inspectionUnits } from '$lib/utils/requestTimeline';
	import { sizeAndCategory, sizeLabel } from '$lib/utils/equipmentDisplay';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import {
		type StaffRole,
		type ActionKey,
		shownStatus,
		statusTone,
		statusText,
		panelTone,
		nextStep,
		canDo,
		STAGES,
		stageOf,
		pieces,
		reqCode,
		studentName,
		studentNo,
		daysLate
	} from './requestModel';
	import { ChevronRight, Clock, CircleAlert, Package, Check, X, Bell, Ban } from 'lucide-svelte';

	interface Props {
		request: BorrowRequestRecord | null;
		role: StaffRole;
		/** "HME 102 - 2G" for the request's class, when known. */
		classLabel?: string;
		/** Photos for equipment whose request line has none. */
		pictures?: Map<string, string>;
		busy?: boolean;
		onclose: () => void;
		onAction: (action: ActionKey, request: BorrowRequestRecord) => void;
	}

	let { request, role, classLabel = '', pictures, busy = false, onclose, onAction }: Props = $props();

	const thisYear = new Date().getFullYear();
	const short = (d?: string | null) => (d ? formatDate(d).replace(`, ${thisYear}`, '') : '—');

	const st = $derived(request ? shownStatus(request) : '');
	const next = $derived(request ? nextStep(role, request) : null);
	const name = $derived(request ? studentName(request) : '');
	const sno = $derived(request ? studentNo(request.student?.email) : '');
	const pcs = $derived(request ? pieces(request) : 0);
	const late = $derived(request ? daysLate(request) : 0);
	const stage = $derived(stageOf(st));
	const approver = $derived(request ? approverName(request) : null);

	const DUE: Record<string, { tone: string; icon: typeof Clock; big: () => string; small: () => string }> = {
		overdue: { tone: '#dc2626', icon: CircleAlert, big: () => `${late} ${late === 1 ? 'day' : 'days'} overdue`, small: () => `Was due ${short(request?.returnDate)} · ${pcs} pieces not returned` },
		borrowed: { tone: '#7c3aed', icon: Clock, big: () => `Due ${short(request?.returnDate)}`, small: () => `${pcs} pieces out with the student` },
		ready_for_pickup: { tone: '#4f46e5', icon: Package, big: () => 'Waiting at the desk', small: () => `Pickup on ${short(request?.borrowDate)}` },
		approved_instructor: { tone: '#2563eb', icon: Package, big: () => `Pack ${pcs} pieces`, small: () => `Pickup on ${short(request?.borrowDate)}` },
		pending_instructor: { tone: '#d97706', icon: Clock, big: () => 'Waiting for the instructor', small: () => `Asked on ${short(request?.createdAt)}` },
		pending_appeal: { tone: '#7c3aed', icon: Clock, big: () => 'Appeal waiting for the instructor', small: () => `Appealed on ${short(request?.appealedAt ?? request?.updatedAt)}` },
		pending_return: { tone: '#d97706', icon: Check, big: () => 'Handed back, not checked yet', small: () => `${pcs} pieces to check` },
		missing: { tone: '#dc2626', icon: CircleAlert, big: () => `${missingPieces || 'Some'} ${missingPieces === 1 ? 'piece' : 'pieces'} missing or damaged`, small: () => 'The student has to replace them' },
		returned: { tone: '#059669', icon: Check, big: () => 'Returned and checked', small: () => `Closed on ${short(request?.returnedAt)}` },
		resolved: { tone: '#059669', icon: Check, big: () => 'Replacement received', small: () => `Closed on ${short(request?.resolvedAt)}` }
	};
	const missingPieces = $derived(request ? request.items.reduce((a, i) => { const u = inspectionUnits(i); return a + u.damaged + u.missing; }, 0) : 0);
	const due = $derived(DUE[st] ?? { tone: '#6b7280', icon: X, big: () => statusText(st), small: () => `On ${short(request?.rejectedAt ?? request?.cancelledAt ?? request?.expiredAt ?? request?.updatedAt)}` });

	const DueIcon = $derived(due.icon);
	const steps = $derived(request ? buildRequestTimeline(request, { viewer: 'staff' }) : []);
	const stepClass = (s: string) => (s === 'complete' ? 'done' : s === 'warning' || s === 'failed' || s === 'cancelled' ? 'bad' : 'todo');

	const picOf = (itemId: string, own?: string) => own || pictures?.get(itemId) || '';
</script>

<SidePanel open={!!request} title={name} tone={panelTone(st)} {onclose} label="Request details">
	{#snippet media()}
		{#if request}<PersonAvatar {name} photoUrl={request.student?.profilePhotoUrl} size={52} personId={request.studentId} />{/if}
	{/snippet}
	{#snippet subtitle()}{[sno, classLabel].filter(Boolean).join(' · ')}{sno || classLabel ? ' · ' : ''}<span class="mono">{request ? reqCode(request.id) : ''}</span>{/snippet}
	{#snippet badges()}<span class="badge {statusTone(st)}">{statusText(st)}</span>{/snippet}

	{#if request}
		<section>
			<ol class="pprog" aria-label="Where this request is">
				{#each STAGES as label, k (label)}
					<li class={k < stage.at ? 'done' : k === stage.at ? (k === stage.bad ? 'bad' : 'now') : ''}>
						<span>{#if k < stage.at}<Check size={12} />{:else if k === stage.bad}!{:else}{k + 1}{/if}</span>
						<small>{label}</small>
					</li>
				{/each}
			</ol>
			<div class="due" style="--tc:{due.tone}">
				<span class="dic"><DueIcon size={20} /></span>
				<div><b>{due.big()}</b><small>{due.small()}</small></div>
			</div>
			{#if next}
				<div class="nextstep">
					<ChevronRight size={16} />
					<div><b>Next step: {next.label === 'Approve' ? 'Approve or decline' : next.label}</b><span>{next.help}</span></div>
				</div>
			{/if}
		</section>

		<section>
			<h4>Equipment ({pcs} {pcs === 1 ? 'piece' : 'pieces'})</h4>
			<ul class="plines">
				{#each request.items as it (it.itemId)}
					{@const pic = picOf(it.itemId, it.picture)}
					{@const u = it.inspection ? inspectionUnits(it) : null}
					<li>
						<button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px" onclick={() => openEquipment(it.itemId)} aria-label="See the details of {it.name}">
							<span class="eph" style="--s:36px">{#if pic}<img src={sizedItemImage(pic, 80)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
							<span class="eqt"><span class="eqn">{it.name}</span>{#if u && (u.damaged || u.missing)}<small class="c-red">{[sizeLabel(it.specification), u.damaged ? `${u.damaged} damaged` : '', u.missing ? `${u.missing} missing` : ''].filter(Boolean).join(' · ')}</small>{:else if u}<small>{[sizeLabel(it.specification), 'Checked: good'].filter(Boolean).join(' · ')}</small>{:else if sizeAndCategory(it.specification, it.category)}<small>{sizeAndCategory(it.specification, it.category)}</small>{/if}</span>
						</button>
						<span class="b">×{it.quantity}</span>
					</li>
				{/each}
			</ul>
		</section>

		<section>
			<h4>Purpose</h4>
			<p class="pnote">{request.purpose || '—'}</p>
		</section>

		{#if request.status === 'rejected' && request.rejectReason && st !== 'cancelled'}
			<section>
				<h4>Why it was declined</h4>
				<p class="pnote"><b>{request.rejectReason}</b>{#if request.rejectionNotes}<br />{request.rejectionNotes}{/if}</p>
			</section>
		{/if}
		{#if request.appealReason}
			<section>
				<h4>The student's appeal</h4>
				<p class="pnote">{request.appealReason}</p>
			</section>
		{/if}

		<section>
			<h4>Request information</h4>
			<dl class="pfacts">
				<div><dt>Student</dt><dd><span class="pchip"><PersonAvatar {name} photoUrl={request.student?.profilePhotoUrl} size={22} personId={request.studentId} /><span class="pct"><b><RecordLink kind="person" id={request.studentId} label="Open {name}">{name}</RecordLink></b>{#if sno}<small>{sno}</small>{/if}</span></span></dd></div>
				<div><dt>Approved by</dt><dd>{#if approver}<span class="pchip"><PersonAvatar name={approver} photoUrl={request.instructor?.profilePhotoUrl} size={22} personId={request.instructorId} /><span class="pct"><b><RecordLink kind="person" id={request.instructorId} label="See {approver}'s details">{approver}</RecordLink></b><small>Instructor</small></span></span>{:else}Not yet{/if}</dd></div>
				<div><dt>Borrow period</dt><dd>{short(request.borrowDate)} to {short(request.returnDate)}</dd></div>
				<div><dt>Where it is used</dt><dd>{request.usageLocation === 'outdoor' ? 'Outside the school' : 'In-school use'}</dd></div>
				<div><dt>Class code</dt><dd>{classLabel || '—'}</dd></div>
				<div><dt>Requested</dt><dd>{formatDateTime(request.createdAt)}</dd></div>
				{#if request.reminderCount}
					<div><dt>Reminders sent</dt><dd>{request.reminderCount}{request.lastReminderAt ? ` · last ${short(request.lastReminderAt)}` : ''}</dd></div>
				{/if}
			</dl>
		</section>

		<section>
			<h4>Steps</h4>
			<ol class="steps">
				{#each steps as s, k (k)}
					<li class={stepClass(s.state)}>
						<span class="sd"></span>
						<div>
							<b>{s.label}</b>
							<span>{s.actor ?? (s.state === 'upcoming' ? 'Not yet' : '')}{s.note ? `${s.actor ? ' · ' : ''}${s.note}` : ''}</span>
							{#if s.at}<small>{formatDateTime(s.at)}</small>{/if}
						</div>
					</li>
				{/each}
			</ol>
		</section>
	{/if}

	{#snippet footer()}
		{#if request}
			{#if next}
				<button type="button" class="btn primary" disabled={busy} onclick={() => onAction(next.key, request)}>{#if next.key === 'approve'}<Check size={15} />{/if}{next.label}</button>
			{/if}
			{#if next?.key === 'approve' && canDo(role, 'decline')}
				<button type="button" class="btn" disabled={busy} onclick={() => onAction('decline', request)}><X size={15} />Decline</button>
			{/if}
			{#if st === 'overdue' && canDo(role, 'remind')}
				<button type="button" class="btn" disabled={busy} onclick={() => onAction('remind', request)}><Bell size={15} />Send reminder</button>
			{/if}
			{#if ['pending_instructor', 'pending_appeal', 'approved_instructor', 'ready_for_pickup'].includes(request.status) && canDo(role, 'cancel')}
				<button type="button" class="btn" disabled={busy} onclick={() => onAction('cancel', request)}><Ban size={15} />Cancel request</button>
			{/if}
			{#if !next && !(st === 'overdue' && canDo(role, 'remind'))}
				<button type="button" class="btn" onclick={onclose}>Close</button>
			{/if}
		{/if}
	{/snippet}
</SidePanel>
