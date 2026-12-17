<!--
  CaseDialog
  The four replacement-case dialogs from replacement-cases-preview.html:
  change the ratio, change the price, ping the student, record pieces
  received. Each one says who it will be saved as; the server records it.
  A bottom sheet on phones.
-->
<script module lang="ts">
	export type CaseDialogKind = 'ratio' | 'price' | 'ping' | 'got';
</script>

<script lang="ts">
	import '$lib/styles/redesign.css';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import '$lib/styles/replacement.css';
	import { fade } from 'svelte/transition';
	import { user } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { replacementObligationsAPI } from '$lib/api/replacementObligations';
	import { uploadInventoryImage } from '$lib/api/inventory';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import { ArrowLeftRight, Tag, Send, Check, X, Minus, Plus, ChevronRight, TriangleAlert, User, Camera, ArrowUp, Clock } from 'lucide-svelte';
	import {
		type Case,
		DEFAULT_RATIO,
		MAX_RATIO,
		lost,
		ratioOf,
		owe,
		got,
		left,
		late,
		peso,
		price,
		dDay,
		dTime,
		eqName,
		eqSize,
		firstName,
		typeWord,
		pings,
		roleWord,
		plural,
		pingTemplate
	} from './caseModel';

	interface Props {
		kase: Case;
		kind: CaseDialogKind;
		/** The signed-in staff member's role, for the "saved as" line. */
		role: string;
		onclose: () => void;
		onsaved: (c: Case | null) => void;
	}
	let { kase, kind, role, onclose, onsaved }: Props = $props();

	const c = $derived(kase);
	const meName = $derived([$user?.firstName, $user?.lastName].filter(Boolean).join(' ') || 'you');

	let busy = $state(false);
	let error = $state<string | null>(null);

	// ratio
	let ratioNew = $state(DEFAULT_RATIO);
	let reason = $state('');
	// price
	let priceNew = $state<number | null>(null);
	// ping
	let message = $state('');
	// received
	let gotNew = $state(1);
	let matches = $state(true);
	let note = $state('');
	let photoUrl = $state<string | null>(null);
	let uploading = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);

	let seeded = '';
	$effect(() => {
		const key = `${kind}:${kase.id}`;
		if (key === seeded) return;
		seeded = key;
		ratioNew = ratioOf(kase);
		reason = '';
		priceNew = price(kase);
		message = pingTemplate(kase);
		gotNew = Math.max(1, left(kase));
		matches = true;
		note = '';
		photoUrl = null;
		error = null;
	});

	const ratioTotal = $derived(lost(c) * ratioNew);
	const ratioUnder = $derived(ratioTotal < got(c));
	const gotRest = $derived(left(c) - gotNew);
	const gotExtra = $derived(Math.max(0, -gotRest));

	async function pickPhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		uploading = true;
		try {
			photoUrl = (await uploadInventoryImage(file)).url;
		} catch (err) {
			toastStore.error(err instanceof Error ? err.message : 'Could not upload the photo.');
		} finally {
			uploading = false;
		}
	}

	async function save() {
		if (busy) return;
		error = null;
		busy = true;
		try {
			if (kind === 'ratio') {
				const r = await replacementObligationsAPI.changeRatio(c.id, ratioNew, reason.trim());
				toastStore.success(`Ratio changed to 1 : ${ratioNew}. ${firstName(c)} now brings ${plural(ratioTotal, 'piece')}.`);
				onsaved(r.obligation);
			} else if (kind === 'price') {
				const r = await replacementObligationsAPI.changePrice(c.id, Number(priceNew), reason.trim());
				toastStore.success(`Price changed to ${peso(Number(priceNew))} a piece.`);
				onsaved(r.obligation);
			} else if (kind === 'ping') {
				const r = await replacementObligationsAPI.ping(c.id, message.trim());
				toastStore.success(`${firstName(c)} was pinged in the app and by email.`);
				onsaved(r.obligation);
			} else {
				const r = await replacementObligationsAPI.resolveObligation(c.id, {
					resolutionType: 'replacement',
					amountPaid: gotNew,
					resolutionNotes: note.trim() || undefined,
					photoUrl: photoUrl ?? undefined
				});
				toastStore.success(gotRest > 0 ? `${plural(gotNew, 'piece')} recorded${r.reference ? ` (${r.reference})` : ''}. ${gotRest} still to bring.` : `Case settled${r.reference ? ` (${r.reference})` : ''}. ${firstName(c)} can borrow again.`);
				onsaved(null);
			}
		} catch (e) {
			error = e instanceof Error && e.message ? e.message : 'Could not save. Try again.';
		} finally {
			busy = false;
		}
	}

	const canSave = $derived.by(() => {
		if (busy || uploading) return false;
		if (kind === 'ratio') return ratioNew !== ratioOf(c) && !ratioUnder && reason.trim().length >= 3;
		if (kind === 'price') return priceNew !== null && Number(priceNew) >= 0 && Number(priceNew) !== price(c) && reason.trim().length >= 3;
		if (kind === 'ping') return message.trim().length >= 3;
		return gotNew >= 1 && matches;
	});

	function onKey(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		e.preventDefault();
		e.stopImmediatePropagation();
		if (!busy) onclose();
	}

	let box = $state<HTMLElement | null>(null);
	$effect(() => {
		setTimeout(() => box?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true }), 60);
	});
</script>

<svelte:window onkeydowncapture={onKey} />

<button type="button" class="rd-scrim rc-dscrim" aria-label="Close" tabindex="-1" onclick={() => !busy && onclose()} transition:fade={{ duration: 120 }}></button>
<div bind:this={box} class="rd rc-dlg" role="dialog" aria-modal="true" aria-labelledby="rc-dlg-title" transition:fade={{ duration: 120 }}>
	{#if kind === 'ratio'}
		<div class="rc-dh">
			<span class="rc-di v"><ArrowLeftRight size={20} /></span>
			<div><h3 id="rc-dlg-title">Change the ratio</h3><p>{c.studentName} · {eqName(c)} · {plural(lost(c), 'piece')} {c.type}</p></div>
			<button type="button" class="rc-dxx" onclick={onclose} aria-label="Close"><X size={18} /></button>
		</div>
		<div class="rc-db">
			<span class="rc-lbl">For each piece {c.type === 'missing' ? 'missing' : 'damaged'}, the student brings back</span>
			<div class="rc-step">
				<button type="button" aria-label="Fewer" disabled={ratioNew <= 1} onclick={() => (ratioNew = Math.max(1, ratioNew - 1))}><Minus size={18} /></button>
				<span><b>{ratioNew}</b>{ratioNew === 1 ? 'piece' : 'pieces'}</span>
				<button type="button" aria-label="More" disabled={ratioNew >= MAX_RATIO} onclick={() => (ratioNew = Math.min(MAX_RATIO, ratioNew + 1))}><Plus size={18} /></button>
			</div>
			<div class="rc-quick">
				{#each [1, 2, 3, 4, 5] as q (q)}
					<button type="button" class:on={q === ratioNew} onclick={() => (ratioNew = q)}>1 : {q}{#if q === DEFAULT_RATIO}{' '}<small>default</small>{/if}</button>
				{/each}
			</div>
			<div class="rc-cmp">
				<div><small>Now</small><b>1 : {ratioOf(c)}</b><span>{plural(owe(c), 'piece')}{price(c) !== null ? ` · ${peso((price(c) as number) * owe(c))}` : ''}</span></div>
				<ChevronRight size={18} />
				<div class:chg={ratioNew !== ratioOf(c)}><small>After</small><b>1 : {ratioNew}</b><span>{plural(ratioTotal, 'piece')}{price(c) !== null ? ` · ${peso((price(c) as number) * ratioTotal)}` : ''}</span></div>
			</div>
			{#if ratioUnder}
				<p class="rc-err"><TriangleAlert size={16} /><span>{got(c)} pieces are already received, more than {ratioTotal}. Pick {Math.ceil(got(c) / lost(c))} or more.</span></p>
			{/if}
			<label class="rc-fld"><span>Why are you changing it? <em>(required)</em></span><textarea rows="2" maxlength="500" bind:value={reason} data-autofocus placeholder="e.g. The knife costs more than most equipment; agreed with the custodian."></textarea></label>
			<p class="rc-audit"><User size={14} /><span>Saved as <b>{meName}</b> ({roleWord(role)}) with today's date. It shows in the case history and in Reports.</span></p>
			{#if error}<p class="rc-err"><TriangleAlert size={16} /><span>{error}</span></p>{/if}
		</div>
		<div class="rc-df"><button type="button" class="btn" onclick={onclose} disabled={busy}>Cancel</button><button type="button" class="btn primary" disabled={!canSave} onclick={save}><Check size={15} />{busy ? 'Saving…' : 'Save ratio'}</button></div>
	{:else if kind === 'price'}
		<div class="rc-dh">
			<span class="rc-di v"><Tag size={20} /></span>
			<div><h3 id="rc-dlg-title">Change the price</h3><p>{eqName(c)} · used to show what the replacement is worth</p></div>
			<button type="button" class="rc-dxx" onclick={onclose} aria-label="Close"><X size={18} /></button>
		</div>
		<div class="rc-db">
			<label class="rc-fld"><span>Price a piece</span><span class="rc-peso"><i>₱</i><input type="number" min="0" step="0.01" bind:value={priceNew} data-autofocus /></span><small>{price(c) !== null ? `The price on this case is ${peso(price(c))}.` : 'This equipment has no price on file yet.'} Changing it here affects this case only.</small></label>
			<label class="rc-fld"><span>Why are you changing it? <em>(required)</em></span><textarea rows="2" maxlength="500" bind:value={reason} placeholder="e.g. Current store price is higher."></textarea></label>
			<p class="rc-audit"><User size={14} /><span>Saved as <b>{meName}</b> ({roleWord(role)}) with today's date. It shows in the case history and in Reports.</span></p>
			{#if error}<p class="rc-err"><TriangleAlert size={16} /><span>{error}</span></p>{/if}
		</div>
		<div class="rc-df"><button type="button" class="btn" onclick={onclose} disabled={busy}>Cancel</button><button type="button" class="btn primary" disabled={!canSave} onclick={save}><Check size={15} />{busy ? 'Saving…' : 'Save price'}</button></div>
	{:else if kind === 'ping'}
		{@const p = pings(c)}
		<div class="rc-dh">
			<span class="rc-di b"><Send size={20} /></span>
			<div><h3 id="rc-dlg-title">Ping {c.studentName}</h3><p>{eqName(c)} · {left(c)} of {owe(c)} still to bring · {late(c) ? `was due ${dDay(c.dueDate)}` : `due ${dDay(c.dueDate)}`}</p></div>
			<button type="button" class="rc-dxx" onclick={onclose} aria-label="Close"><X size={18} /></button>
		</div>
		<div class="rc-db">
			<label class="rc-fld"><span>Message</span><textarea rows="4" maxlength="1000" bind:value={message} data-autofocus></textarea><small>Goes to {firstName(c)}'s notifications and school email.</small></label>
			<div class="rc-pings">
				<b>{p.length ? `Pinged ${plural(p.length, 'time')} before` : 'Not pinged yet'}</b>
				{#each p as e (e.id)}<span>{dTime(e.createdAt)} · {e.actorName ?? 'Staff'} ({roleWord(e.actorRole)})</span>{/each}
			</div>
			<p class="rc-audit"><User size={14} /><span>Saved as <b>{meName}</b> ({roleWord(role)}) with today's date. It shows in the case history and in Reports.</span></p>
			{#if error}<p class="rc-err"><TriangleAlert size={16} /><span>{error}</span></p>{/if}
		</div>
		<div class="rc-df"><button type="button" class="btn" onclick={onclose} disabled={busy}>Cancel</button><button type="button" class="btn primary" disabled={!canSave} onclick={save}><Send size={15} />{busy ? 'Sending…' : 'Send ping'}</button></div>
	{:else}
		<div class="rc-dh">
			<span class="rc-di ok"><Check size={20} /></span>
			<div><h3 id="rc-dlg-title">Record pieces received</h3><p>{c.studentName} · {eqName(c)} · {left(c)} of {owe(c)} still to bring</p></div>
			<button type="button" class="rc-dxx" onclick={onclose} aria-label="Close"><X size={18} /></button>
		</div>
		<div class="rc-db">
			<div class="rc-recv">
				<span class="rc-th" style="--w:64px">{#if c.itemPicture}<img src={sizedItemImage(c.itemPicture, 64)} alt="" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
				<div><b><RecordLink kind="equipment" id={c.itemId} label="See the details of {eqName(c)}">{eqName(c)}</RecordLink></b><small>{eqSize(c) ? `${eqSize(c)} · ` : ''}must be the same kind and size</small></div>
			</div>
			<span class="rc-lbl">Pieces handed in now</span>
			<div class="rc-step">
				<button type="button" aria-label="Fewer" disabled={gotNew <= 1} onclick={() => (gotNew = Math.max(1, gotNew - 1))} data-autofocus><Minus size={18} /></button>
				<span><b>{gotNew}</b>{gotNew === 1 ? 'piece' : 'pieces'}</span>
				<button type="button" aria-label="More" onclick={() => (gotNew += 1)}><Plus size={18} /></button>
			</div>
			<label class="rc-chk"><input type="checkbox" bind:checked={matches} /> They match: same kind, same size, in good condition</label>
			<input bind:this={fileInput} type="file" accept="image/*" hidden onchange={pickPhoto} />
			{#if photoUrl}
				<button type="button" class="rc-photo has" onclick={() => fileInput?.click()}><img src={sizedItemImage(photoUrl, 52)} alt="What was handed in" />Photo added · <small>tap to change</small></button>
			{:else}
				<button type="button" class="rc-photo" disabled={uploading} onclick={() => fileInput?.click()}><Camera size={16} />{uploading ? 'Uploading the photo…' : 'Add a photo of what was handed in'} <small>(optional)</small></button>
			{/if}
			<label class="rc-fld"><span>Note <em style="color:var(--muted)">(optional)</em></span><input type="text" maxlength="500" bind:value={note} placeholder="e.g. New, same green board" /></label>
			<ul class="rc-out">
				<li><ArrowUp size={14} />Adds {plural(gotNew, 'piece')} to {eqName(c)} in the inventory{price(c) !== null ? ` · ${peso((price(c) as number) * gotNew)} at ${peso(price(c))} a piece` : ''}</li>
				{#if gotRest > 0}
					<li><Clock size={14} />{gotRest} still to bring after this</li>
				{:else}
					<li><Check size={14} />Settles the case. {firstName(c)} can borrow again{gotExtra ? `. ${plural(gotExtra, 'extra piece')} added to the inventory too` : ''}</li>
				{/if}
			</ul>
			<p class="rc-audit"><User size={14} /><span>Saved as <b>{meName}</b> ({roleWord(role)}) with today's date, with a receipt number. It shows in the case history, in Reports and in the equipment's history.</span></p>
			{#if error}<p class="rc-err"><TriangleAlert size={16} /><span>{error}</span></p>{/if}
		</div>
		<div class="rc-df"><button type="button" class="btn" onclick={onclose} disabled={busy}>Cancel</button><button type="button" class="btn primary" disabled={!canSave} onclick={save}><Check size={15} />{busy ? 'Saving…' : gotRest > 0 ? `Record ${plural(gotNew, 'piece')}` : 'Settle case'}</button></div>
	{/if}
</div>
