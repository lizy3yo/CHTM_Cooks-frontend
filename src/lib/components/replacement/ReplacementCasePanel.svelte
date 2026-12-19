<!--
  ReplacementCasePanel
  One replacement case in a side panel (replacement-cases-preview.html):
  the equipment photo, what the student gives back (lost × ratio), progress,
  price and value, the student, class and instructor, and the full history
  naming who did each step. Staff on the class can change the ratio or price
  and ping the student; the custodian, admin and superadmin record pieces
  received. Reports opens it read-only.
-->
<script lang="ts">
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import '$lib/styles/redesign.css';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import '$lib/styles/replacement.css';
	import { fly, fade } from 'svelte/transition';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import CaseDialog, { type CaseDialogKind } from './CaseDialog.svelte';
	import { X, Pencil, Lock, Send, Check, ChevronRight, ClipboardList, ArrowLeftRight, Tag } from 'lucide-svelte';
	import {
		type Case,
		lost,
		ratioOf,
		owe,
		got,
		left,
		settled,
		late,
		peso,
		price,
		dDay,
		dTime,
		eqName,
		eqSize,
		firstName,
		reqCode,
		caseState,
		typeWord,
		plural,
		initials,
		roleWord,
		eventTitle,
		eventNote,
		EVENT_LOOK
	} from './caseModel';

	interface Props {
		kase: Case | null;
		/** The signed-in role. */
		role: string;
		/** Reports: look only. */
		readOnly?: boolean;
		/** Opens a dialog straight away (the list's Ping button). */
		dialog?: CaseDialogKind | null;
		onclose: () => void;
		/** After a change: the updated case, or null to reload. */
		onchanged?: (c: Case | null) => void;
		/** Reports: link to the case in Requests. */
		requestsHref?: string;
	}
	let { kase, role, readOnly = false, dialog = $bindable(null), onclose, onchanged, requestsHref }: Props = $props();

	const canReceive = $derived(['custodian', 'admin', 'superadmin'].includes(role));
	const canEdit = $derived(!readOnly && !!kase && !settled(kase));

	let panel = $state<HTMLElement | null>(null);
	let lastFocus: HTMLElement | null = null;
	const open = $derived(!!kase);
	$effect(() => {
		if (!open) return;
		lastFocus = document.activeElement as HTMLElement | null;
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		setTimeout(() => panel?.querySelector<HTMLElement>('[data-panel-close]')?.focus({ preventScroll: true }), 50);
		return () => {
			document.body.style.overflow = prev;
			lastFocus?.focus?.({ preventScroll: true });
		};
	});

	function onKey(e: KeyboardEvent) {
		if (!open || e.key !== 'Escape' || dialog) return;
		if (document.querySelector('[role="dialog"][aria-modal="true"]:not([data-side-panel])')) return;
		e.preventDefault();
		onclose();
	}

	function saved(c: Case | null) {
		dialog = null;
		onchanged?.(c);
	}
</script>

<svelte:window onkeydown={onKey} />

{#if kase}
	{@const c = kase}
	{@const s = caseState(c)}
	<button type="button" class="rd-scrim" aria-label="Close details" tabindex="-1" onclick={onclose} transition:fade={{ duration: 150 }}></button>
	<div bind:this={panel} class="rd panel rcpanel" role="dialog" aria-modal="true" aria-label="Replacement case" data-side-panel transition:fly={{ x: 460, duration: 200, opacity: 1 }}>
		<button type="button" class="rc-x" data-panel-close onclick={onclose} aria-label="Close"><X size={18} /></button>
		<div class="rc-pb">
			<div class="rc-hero">
				{#if c.itemPicture}<img src={sizedItemImage(c.itemPicture, 560)} alt={eqName(c)} />{:else}<span class="rc-noimg"><ItemImagePlaceholder size="lg" /></span>{/if}
				<span class="rc-hb"><span class="badge {c.type === 'missing' ? 't-red' : 't-amber'}">{typeWord(c)}</span><span class="badge {s.badge}">{s.text}</span></span>
			</div>
			<div class="rc-ph">
				<div class="rc-type">Replacement case{c.source === 'walk_in' ? ' · walk-in' : ''} · <RecordLink kind="request" id={c.borrowRequestId} label="Open {reqCode(c)}">{reqCode(c)}</RecordLink></div>
				<h2><RecordLink kind="equipment" id={c.itemId} label="See the details of {eqName(c)}">{eqName(c)}</RecordLink>{#if eqSize(c)}{' '}<span class="rc-sz">{eqSize(c)}</span>{/if}</h2>
				<p class="rc-what">{plural(lost(c), 'piece')} {c.type}.{#if c.incidentNotes}{' '}{c.incidentNotes}{/if}</p>
			</div>

			<section class="rc-sec">
				<h4>What the student gives back</h4>
				<div class="rc-deal">
					<div class="rc-dc"><small>{typeWord(c)}</small><b>{lost(c)}</b><span>{lost(c) === 1 ? 'piece' : 'pieces'}</span></div>
					<div class="rc-dx">
						<small>Ratio</small>
						<span class="rc-ratio big"><b>1</b><i>:</i><b>{ratioOf(c)}</b></span>
						{#if canEdit}<button type="button" class="rc-link" onclick={() => (dialog = 'ratio')}><Pencil size={13} />Change</button>{/if}
					</div>
					<div class="rc-dc hi"><small>To bring back</small><b>{owe(c)}</b><span>{owe(c) === 1 ? 'piece' : 'pieces'}</span></div>
				</div>
				<div class="rc-pl">
					<span><b>{got(c)} of {owe(c)}</b> received</span>
					<span>{settled(c) ? `Settled ${dDay(c.resolutionDate)}` : `${left(c)} still to bring · ${late(c) ? `was due ${dDay(c.dueDate)}` : `by ${dDay(c.dueDate)}`}`}</span>
				</div>
				<div class="rc-prog" class:done={settled(c)} role="img" aria-label="{got(c)} of {owe(c)} received"><span style="width:{Math.round((got(c) / Math.max(1, owe(c))) * 100)}%"></span></div>
				<dl class="rc-spec">
					<dt>Price a piece</dt>
					<dd>{price(c) !== null ? peso(price(c)) : 'No price on file'}{#if canEdit}{' '}<button type="button" class="rc-link" onclick={() => (dialog = 'price')}>{price(c) !== null ? 'Change' : 'Add a price'}</button>{/if}</dd>
					<dt>Value to bring</dt>
					<dd>{price(c) !== null ? peso((price(c) as number) * owe(c)) : '—'}{#if price(c) !== null && got(c) && !settled(c)}{' '}<span class="rc-m">· {peso((price(c) as number) * left(c))} still owed</span>{/if}</dd>
					<dt>Must match</dt>
					<dd>Same kind and size: {eqName(c)}{eqSize(c) ? `, ${eqSize(c)}` : ''}</dd>
				</dl>
			</section>

			<section class="rc-sec">
				<h4>Who it belongs to</h4>
				<div class="rc-ppl">
					<div>
						<PersonAvatar name={c.studentName} photoUrl={c.studentProfilePhotoUrl} size={40} personId={c.studentId} />
						<span><small>{c.studentId ? 'Student' : 'Walk-in borrower'}</small><b><RecordLink kind="person" id={c.studentId} label="Open {c.studentName}">{c.studentName}</RecordLink></b><em>{c.studentNumber || c.studentEmail || ''}</em></span>
					</div>
					<div>
						<span class="av rc-avi">{initials(c.instructorName || c.className)}</span>
						<span><small>Class and instructor</small><b>{c.className ? `${c.className}${c.classTitle ? ` · ${c.classTitle}` : ''}` : 'No class on the request'}</b><em>{c.instructorName || 'No instructor on the request'}</em></span>
					</div>
				</div>
				{#if !settled(c)}<p class="rc-hold"><Lock size={14} />{firstName(c)} cannot send a new request until this is settled.</p>{/if}
			</section>

			<section class="rc-sec">
				<h4>History of this case</h4>
				{#if c.events?.length}
					<ol class="rc-log">
						{#each c.events as e (e.id)}
							{@const n = eventNote(e, c)}
							<li>
								<span class="rc-li {EVENT_LOOK[e.type] ?? ''}">
									{#if e.type === 'ratio'}<ArrowLeftRight size={14} />{:else if e.type === 'price'}<Tag size={14} />{:else if e.type === 'ping'}<Send size={14} />{:else if e.type === 'received'}<Check size={14} />{:else}<ClipboardList size={14} />{/if}
								</span>
								<div>
									<b>{eventTitle(e, c)}</b>
									<small>{e.actorName ?? 'System'} · {roleWord(e.actorRole)} · {dTime(e.createdAt)}</small>
									{#if n}<p>{n}</p>{/if}
									{#if e.photoUrl}<a class="rc-lphoto" href={e.photoUrl} target="_blank" rel="noopener noreferrer" aria-label="Photo of what was handed in"><img src={sizedItemImage(e.photoUrl, 84)} alt="" loading="lazy" /></a>{/if}
								</div>
							</li>
						{/each}
					</ol>
				{:else}
					<p class="rc-none">Opened {dTime(c.incidentDate)}. Earlier steps were not recorded.</p>
				{/if}
			</section>
		</div>
		{#if readOnly}
			<div class="rc-pf">
				<button type="button" class="btn" onclick={onclose}>Close</button>
				{#if requestsHref && c.borrowRequestId}<a class="btn" href={requestsHref}>Open in Requests<ChevronRight size={15} /></a>{/if}
			</div>
		{:else if settled(c)}
			<div class="rc-pf"><button type="button" class="btn" onclick={onclose}>Close</button></div>
		{:else}
			<div class="rc-pf">
				{#if c.studentId}<button type="button" class="btn" onclick={() => (dialog = 'ping')}><Send size={15} />Ping {firstName(c)}</button>{/if}
				{#if canReceive}<button type="button" class="btn primary" onclick={() => (dialog = 'got')}><Check size={15} />Record pieces received</button>{/if}
			</div>
			{#if !canReceive}<p class="rc-fnote">The custodian records the pieces when they reach the lab desk.</p>{/if}
		{/if}
	</div>
{/if}

{#if kase && dialog}
	<CaseDialog kase={kase} kind={dialog} {role} onclose={() => (dialog = null)} onsaved={saved} />
{/if}
