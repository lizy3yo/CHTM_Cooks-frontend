<!--
  ReplacementCaseList
  Requests → Unresolved equipment (replacement-cases-preview.html): one row
  per case with the student and class, the equipment, the ratio and how much
  has come back, the value, the due date and a Ping button; Open / Settled;
  the case opens in a side panel. `part="stats"` draws only the number strip
  shown above the tabs. Instructors get only their own classes (the server
  filters).
-->
<script lang="ts">
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import '$lib/styles/redesign.css';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import '$lib/styles/replacement.css';
	import { onMount } from 'svelte';
	import { replacementObligationsAPI } from '$lib/api/replacementObligations';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import ReplacementCasePanel from './ReplacementCasePanel.svelte';
	import CaseDialog from './CaseDialog.svelte';
	import { Search, Send, ChevronRight } from 'lucide-svelte';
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
		eqName,
		reqCode,
		caseState,
		typeWord,
		lostWord,
		plural,
		initials,
		pingCount
	} from './caseModel';

	interface Props {
		role: string;
		part?: 'stats' | 'list';
		/** The case shown in the side panel (the page can open one). */
		openId?: string | null;
		/** Open cases, for the tab count. */
		openCount?: number | null;
	}
	let { role, part = 'list', openId = $bindable(null), openCount = $bindable(0) }: Props = $props();

	const PARAMS = { limit: 500 };
	const seed = replacementObligationsAPI.peekCachedObligations(PARAMS)?.obligations ?? [];
	let cases = $state<Case[]>(seed);
	let loaded = $state(seed.length > 0);

	async function load(force = false) {
		try {
			const r = await replacementObligationsAPI.getObligations(PARAMS, { forceRefresh: force });
			cases = r.obligations;
		} catch {
			/* keep what we have */
		} finally {
			loaded = true;
		}
	}
	onMount(() => {
		void load(cases.length > 0);
		return replacementObligationsAPI.subscribeToChanges(() => void load(true));
	});

	const open = $derived(cases.filter((c) => !settled(c)));
	const done = $derived(cases.filter(settled));
	const owedPieces = $derived(open.reduce((a, c) => a + left(c), 0));
	const owedValue = $derived(open.reduce((a, c) => a + (price(c) ?? 0) * left(c), 0));
	const overdue = $derived(open.filter(late).length);
	$effect(() => {
		openCount = open.length;
	});

	let view = $state<'open' | 'done'>('open');
	let q = $state('');
	const rows = $derived.by(() => {
		const list = view === 'open' ? [...open].sort((a, b) => Number(late(b)) - Number(late(a)) || +new Date(a.dueDate || 0) - +new Date(b.dueDate || 0)) : done;
		const needle = q.trim().toLowerCase();
		if (!needle) return list;
		return list.filter((c) => [c.studentName, c.studentNumber, reqCode(c), c.itemName, c.className, c.instructorName].filter(Boolean).join(' ').toLowerCase().includes(needle));
	});

	const openCase = $derived(openId ? (cases.find((c) => c.id === openId) ?? null) : null);
	let pingId = $state<string | null>(null);
	const pingCase = $derived(pingId ? (cases.find((c) => c.id === pingId) ?? null) : null);

	function changed(c: Case | null) {
		if (c) cases = cases.map((x) => (x.id === c.id ? c : x));
		void load(true);
	}
</script>

{#if part === 'stats'}
	<div class="mbar">
		<div class="stat"><p class="ml">Cases still open</p><p class="mv">{loaded ? open.length : '—'}</p><p class="mh">missing or damaged</p></div>
		<div class="stat"><p class="ml">Pieces still owed</p><p class="mv">{loaded ? owedPieces : '—'}</p><p class="mh">to bring to the lab desk</p></div>
		<div class="stat"><p class="ml"><span class="dot d-red"></span>Past the due date</p><p class="mv {overdue ? 'c-red' : ''}">{loaded ? overdue : '—'}</p><p class="mh">borrowing on hold</p></div>
		<div class="stat"><p class="ml">Value still owed</p><p class="mv">{loaded ? peso(owedValue) : '—'}</p><p class="mh">at the lab's price</p></div>
	</div>
{:else}
	<div class="tools rc-tools">
		<label class="search">
			<Search size={16} />
			<input type="search" placeholder="Search by student, request, class or equipment" bind:value={q} aria-label="Search cases" />
		</label>
		<div class="rc-seg" role="tablist" aria-label="Open or settled">
			<button type="button" role="tab" aria-selected={view === 'open'} class:on={view === 'open'} onclick={() => (view = 'open')}>Open <b>{open.length}</b></button>
			<button type="button" role="tab" aria-selected={view === 'done'} class:on={view === 'done'} onclick={() => (view = 'done')}>Settled <b>{done.length}</b></button>
		</div>
	</div>

	{#if !loaded}
		<div class="tw"><p class="empty">Loading the cases…</p></div>
	{:else if !rows.length}
		<div class="tw"><p class="empty">{q.trim() ? `Nothing matches “${q.trim()}”.` : view === 'open' ? 'No open cases. Everything lost or broken has been replaced.' : 'No settled cases yet.'}</p></div>
	{:else}
		<div class="rc-list">
			<div class="rc-row hd" aria-hidden="true"><span>Student</span><span>Equipment</span><span>To give back</span><span>Value</span><span>Due</span><span></span></div>
			{#each rows as c (c.id)}
				{@const s = caseState(c)}
				<div class="rc-row" class:late={late(c)} role="button" tabindex="0" onclick={() => (openId = c.id)} onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), (openId = c.id))}>
					<span class="rc-who">
						<PersonAvatar name={c.studentName} photoUrl={c.studentProfilePhotoUrl} size={36} personId={c.studentId} />
						<span><b><RecordLink kind="person" id={c.studentId} label="Open {c.studentName}">{c.studentName}</RecordLink></b><small>{c.className ? `${c.className}${c.classTitle ? ` · ${c.classTitle}` : ''}` : c.studentNumber || ''}</small></span>
					</span>
					<span class="rc-eq">
						<span class="rc-th" style="--w:44px">{#if c.itemPicture}<img src={sizedItemImage(c.itemPicture, 44)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="xs" />{/if}</span>
						<span><b><RecordLink kind="equipment" id={c.itemId} label="See the details of {eqName(c)}">{eqName(c)}</RecordLink></b><small><span class="badge {c.type === 'missing' ? 't-red' : 't-amber'}">{typeWord(c)}</span> {lost(c)} {lostWord(c)} · <RecordLink kind="request" id={c.borrowRequestId} label="Open {reqCode(c)}">{reqCode(c)}</RecordLink></small></span>
					</span>
					<span class="rc-give">
						<span class="rc-gl"><span class="rc-ratio"><b>1</b><i>:</i><b>{ratioOf(c)}</b></span><span><b>{got(c)} of {owe(c)}</b> received</span></span>
						<span class="rc-prog" class:done={settled(c)}><span style="width:{Math.round((got(c) / Math.max(1, owe(c))) * 100)}%"></span></span>
					</span>
					<span class="rc-val"><b>{price(c) !== null ? peso((price(c) as number) * owe(c)) : '—'}</b><small>{price(c) !== null ? `${peso(price(c))} a piece` : 'No price on file'}</small></span>
					<span class="rc-due"><span class="badge {s.badge}">{s.text}</span>{#if !settled(c) && pingCount(c)}<small>Pinged {plural(pingCount(c), 'time')}</small>{/if}</span>
					<span class="rc-go">
						{#if !settled(c) && c.studentId}<button type="button" class="btn sm" onclick={(e) => (e.stopPropagation(), (pingId = c.id))}><Send size={14} />Ping</button>{/if}
						<ChevronRight size={16} />
					</span>
				</div>
			{/each}
		</div>
	{/if}

	<ReplacementCasePanel kase={openCase} {role} onclose={() => (openId = null)} onchanged={changed} />
	{#if pingCase && !openCase}
		<CaseDialog kase={pingCase} kind="ping" {role} onclose={() => (pingId = null)} onsaved={(c) => ((pingId = null), changed(c))} />
	{/if}
{/if}
