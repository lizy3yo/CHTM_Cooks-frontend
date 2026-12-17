<!--
  StudentCaseCard
  The student's dashboard card for each open replacement case
  (replacement-cases-preview.html, Student view): what to bring back and by
  when, its worth, where to bring it, reminders from the lab and every change
  to the case with who made it.
-->
<script lang="ts">
	import '$lib/styles/redesign.css';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import '$lib/styles/replacement.css';
	import { onMount } from 'svelte';
	import { replacementObligationsAPI } from '$lib/api/replacementObligations';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import { TriangleAlert, ArrowLeftRight, Tag, Check } from 'lucide-svelte';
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
		reqCode,
		caseState,
		typeWord,
		plural,
		initials,
		roleWord,
		eventTitle,
		pings,
		EVENT_LOOK
	} from './caseModel';

	interface Props {
		/** Open cases, so the page can drop its own hold banner. */
		count?: number;
	}
	let { count = $bindable(0) }: Props = $props();

	const PARAMS = { status: 'pending' as const, limit: 20 };
	const seed = replacementObligationsAPI.peekCachedObligations(PARAMS)?.obligations ?? [];
	let cases = $state<Case[]>(seed);

	async function load(force = false) {
		try {
			cases = (await replacementObligationsAPI.getObligations(PARAMS, { forceRefresh: force })).obligations;
		} catch {
			/* keep what we have */
		}
	}
	onMount(() => {
		void load(seed.length > 0);
		return replacementObligationsAPI.subscribeToChanges(() => void load(true));
	});

	const open = $derived(cases.filter((c) => !settled(c)));
	$effect(() => {
		count = open.length;
	});

	const sender = (role: string | null) => (role === 'instructor' ? 'your instructor' : roleWord(role).toLowerCase());
</script>

{#each open as c (c.id)}
	{@const s = caseState(c)}
	{@const p = pings(c)}
	{@const changes = (c.events ?? []).filter((e) => e.type === 'ratio' || e.type === 'price' || e.type === 'received')}
	<section class="rc-sc" aria-label="Equipment to replace">
		<div class="rc-sch">
			<span class="rc-di r"><TriangleAlert size={20} /></span>
			<div><h2>You have equipment to replace</h2><p>Borrowing is on hold until you bring it to the lab desk.</p></div>
		</div>
		<div class="rc-scb">
			<div class="rc-sp">{#if c.itemPicture}<img src={sizedItemImage(c.itemPicture, 260)} alt={eqName(c)} />{:else}<ItemImagePlaceholder size="lg" />{/if}</div>
			<div class="rc-sm">
				<div class="rc-st"><span class="badge {c.type === 'missing' ? 't-red' : 't-amber'}">{typeWord(c)}</span><span class="badge {s.badge}">{s.text}</span><span class="rc-m"><RecordLink kind="request" id={c.borrowRequestId} label="Open {reqCode(c)}">{reqCode(c)}</RecordLink></span></div>
				<h3><RecordLink kind="equipment" id={c.itemId} label="See the details of {eqName(c)}">{eqName(c)}</RecordLink>{#if eqSize(c)}{' '}<span class="rc-sz">{eqSize(c)}</span>{/if}</h3>
				<p class="rc-what">You returned {plural(lost(c), 'piece')} {c.type}.{#if c.incidentNotes}{' '}{c.incidentNotes}{/if}</p>
				<div class="rc-deal sm">
					<div class="rc-dc"><small>{typeWord(c)}</small><b>{lost(c)}</b></div>
					<div class="rc-dx"><small>Ratio</small><span class="rc-ratio big"><b>1</b><i>:</i><b>{ratioOf(c)}</b></span></div>
					<div class="rc-dc hi"><small>Bring back</small><b>{owe(c)}</b></div>
				</div>
				<div class="rc-pl"><span><b>{got(c)} of {owe(c)}</b> handed in</span><span class:c-red={late(c)}>{left(c)} more {late(c) ? `· was due ${dDay(c.dueDate)}` : `by ${dDay(c.dueDate)}`}</span></div>
				<div class="rc-prog" role="img" aria-label="{got(c)} of {owe(c)} handed in"><span style="width:{Math.round((got(c) / Math.max(1, owe(c))) * 100)}%"></span></div>
				<dl class="rc-spec">
					<dt>Must match</dt><dd>Same kind and size, new or like new</dd>
					<dt>Worth</dt><dd>{price(c) !== null ? `${peso(price(c))} a piece · ${peso((price(c) as number) * owe(c))} in all` : 'Ask the custodian'}</dd>
					<dt>Where</dt><dd>Lab desk, 8:00 AM to 5:00 PM</dd>
				</dl>
			</div>
		</div>
		<div class="rc-scf">
			<div>
				<h4>Reminders from the lab</h4>
				{#each p as e (e.id)}
					<div class="rc-msg">
						<span class="av rc-avi">{initials(e.actorName)}</span>
						<div><b>{e.actorName ?? 'The lab'} <small>{sender(e.actorRole)} · {dTime(e.createdAt)}</small></b><p>{e.note || 'Please settle your replacement.'}</p></div>
					</div>
				{:else}
					<p class="rc-none">No reminders yet.</p>
				{/each}
			</div>
			<div>
				<h4>Changes to your case</h4>
				{#if changes.length}
					<ol class="rc-log sm">
						{#each changes as e (e.id)}
							<li>
								<span class="rc-li {EVENT_LOOK[e.type] ?? ''}">{#if e.type === 'ratio'}<ArrowLeftRight size={13} />{:else if e.type === 'price'}<Tag size={13} />{:else}<Check size={13} />{/if}</span>
								<div><b>{eventTitle(e, c)}</b><small>{e.actorName ?? 'The lab'} · {dTime(e.createdAt)}</small></div>
							</li>
						{/each}
					</ol>
				{:else}
					<p class="rc-none">Nothing has changed since the case opened.</p>
				{/if}
			</div>
		</div>
		<p class="rc-disc"><TriangleAlert size={14} />Missing or damaged equipment can also lead to disciplinary action under the lab rules.</p>
	</section>
{/each}
