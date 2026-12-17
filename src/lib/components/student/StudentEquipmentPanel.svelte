<!--
  StudentEquipmentPanel
  The student's view of one kind of equipment, like a product page
  (catalog-settings-preview.html): a large photo with "View full photo", a
  photo per size, the size buttons, what is free on every day they can book,
  the details, their own history with it, and a description when the lab has
  written one. Never lab-wide counts (borrowed, damaged, total) and never who
  else has it.

  Same shell as SidePanel (slides in from the right, Escape or the dimmed page
  closes it), with the ids the onboarding tour looks for: the title is
  #catalog-item-modal-title and the close button is data-tour="catalog-modal-close".
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fly, fade } from 'svelte/transition';
	import { X, Clock, Check, RefreshCw, TriangleAlert, Package, Box, Expand, Lock } from 'lucide-svelte';
	import '$lib/styles/redesign.css';
	import type { CatalogItem } from '$lib/api/catalog';
	import type { BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { sizeLabel } from '$lib/utils/equipmentDisplay';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { inspectionUnits } from '$lib/utils/requestTimeline';
	import { shownStatus, reqCode } from '$lib/components/requests/requestModel';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import PhotoViewer, { type ViewerPhoto } from '$lib/components/ui/PhotoViewer.svelte';

	interface Day {
		key: string;
		/** "Sat, Dec 19" */
		long: string;
	}

	interface Props {
		/** The size being shown (null = closed). */
		item: CatalogItem | null;
		/** Every size of this kind of equipment, the shown one included. */
		sizes: CatalogItem[];
		/** Which of `sizes` is shown. */
		sizeIndex: number;
		onsize: (index: number) => void;
		/** Free pieces of each size on the earliest bookable day. */
		sizeFree: number[];
		/** "Baking Pan Round" */
		displayName: string;
		categoryName: string;
		/** Every day the student can book. */
		days: Day[];
		/** Free pieces of the shown size on each of `days`. */
		free: number[];
		/** Every request of this student (the server only returns their own). */
		requests: BorrowRequestRecord[];
		/** How many are in the student's request right now (0 = none). */
		inCart: number;
		/** Most pieces one request may hold. */
		maxPieces: number;
		/** Why adding is closed right now (a request in progress, on hold...). */
		lockNote?: string;
		onclose: () => void;
		/** The add / quantity / go-to-request controls. */
		footer?: Snippet;
	}

	let { item, sizes, sizeIndex, onsize, sizeFree, displayName, categoryName, days, free, requests, inCart, maxPieces, lockNote = '', onclose, footer }: Props = $props();

	const open = $derived(!!item);
	const canBorrow = $derived(free.some((n) => n > 0));
	const tone = $derived(canBorrow || inCart ? '#db2777' : '#dc2626');
	const many = $derived(sizes.length > 1);
	const size = $derived(item ? sizeLabel(item.specification) : '');
	const level = (n: number) => (n >= 3 ? 'ok' : n > 0 ? 'lo' : 'no');
	const dayParts = (long: string) => {
		const [wd, md] = long.split(', ');
		return { wd, md: md ?? '' };
	};

	// The photo viewer walks through the sizes that have a photo.
	const photoSizes = $derived(sizes.map((s, i) => ({ s, i })).filter((x) => !!x.s.picture));
	const photos = $derived<ViewerPhoto[]>(
		photoSizes.map(({ s }) => ({ src: s.picture as string, alt: `${displayName} ${sizeLabel(s.specification)}`.trim(), label: sizeLabel(s.specification) || undefined }))
	);
	let viewerOpen = $state(false);
	const viewerIndex = $derived(Math.max(0, photoSizes.findIndex((x) => x.i === sizeIndex)));
	$effect(() => {
		if (!item) viewerOpen = false;
	});

	type Tone = 'green' | 'amber' | 'red' | 'violet' | 'blue' | 'gray';
	type IconKind = 'check' | 'refresh' | 'alert' | 'clock' | 'box' | 'x';
	interface Entry {
		r: BorrowRequestRecord;
		qty: number;
		text: string;
		tone: Tone;
		icon: IconKind;
		warn: string | null;
		took: boolean;
		good: boolean;
		damaged: boolean;
		missing: boolean;
	}

	function entryFor(r: BorrowRequestRecord, line: BorrowRequestRecord['items'][number]): Entry {
		const st = shownStatus(r);
		const u = inspectionUnits(line);
		const base = { r, qty: line.quantity, warn: null as string | null, took: false, good: false, damaged: u.damaged > 0, missing: u.missing > 0 };
		const due = line.inspection?.dueDate ? ` by ${formatDate(line.inspection.dueDate)}` : '';
		switch (st) {
			case 'missing': {
				const bad = u.missing || u.damaged;
				return {
					...base,
					took: true,
					good: !bad,
					text: u.missing ? `Returned with ${u.missing} missing` : u.damaged ? `Returned with ${u.damaged} damaged` : 'Returned in good condition',
					tone: bad ? 'red' : 'green',
					icon: bad ? 'alert' : 'check',
					warn: bad
						? `Replace it with a matching piece${due} to borrow again. Missing or damaged equipment can lead to disciplinary action.`
						: null
				};
			}
			case 'resolved':
			case 'returned': {
				const bad = u.missing || u.damaged;
				if (!bad) return { ...base, took: true, good: true, text: 'Returned in good condition', tone: 'green', icon: 'check' };
				return {
					...base,
					took: true,
					text: u.missing ? `${u.missing} went missing · you replaced it` : `${u.damaged} damaged · you replaced it`,
					tone: 'amber',
					icon: 'refresh'
				};
			}
			case 'borrowed':
			case 'overdue':
				return { ...base, took: true, text: st === 'overdue' ? `Overdue · was due ${formatDateTime(r.returnDate)}` : `You have it now · due ${formatDateTime(r.returnDate)}`, warn: st === 'overdue' ? 'Bring it back to the lab desk now. Overdue equipment puts borrowing on hold.' : null, tone: st === 'overdue' ? 'red' : 'violet', icon: 'clock' };
			case 'pending_return':
				return { ...base, took: true, text: 'Handed back · being checked', tone: 'violet', icon: 'clock' };
			case 'approved_instructor':
				return { ...base, text: 'Approved · being prepared', tone: 'blue', icon: 'check' };
			case 'ready_for_pickup':
				return { ...base, text: 'Ready for you to pick up', tone: 'blue', icon: 'box' };
			case 'pending_instructor':
				return { ...base, text: 'Waiting for your instructor', tone: 'amber', icon: 'clock' };
			case 'pending_appeal':
				return { ...base, text: 'Appeal sent · waiting for your instructor', tone: 'amber', icon: 'clock' };
			case 'cancelled':
				return { ...base, text: 'You cancelled it', tone: 'gray', icon: 'x' };
			case 'expired':
				return { ...base, text: 'Not picked up', tone: 'gray', icon: 'x' };
			default:
				return { ...base, text: 'Declined', tone: 'gray', icon: 'x' };
		}
	}

	/** This student's own requests that held this equipment, newest first. */
	const mine = $derived.by<Entry[]>(() => {
		if (!item) return [];
		const id = String(item.id);
		return requests
			.flatMap((r) => r.items.filter((l) => String(l.itemId) === id).map((l) => entryFor(r, l)))
			.sort((a, b) => new Date(b.r.borrowDate || b.r.createdAt).getTime() - new Date(a.r.borrowDate || a.r.createdAt).getTime());
	});

	const ystats = $derived([
		{ label: 'Borrowed', value: mine.filter((e) => e.took).length, c: '#db2777', hot: false },
		{ label: 'Returned good', value: mine.filter((e) => e.good).length, c: '#059669', hot: false },
		{ label: 'Damaged', value: mine.filter((e) => e.damaged).length, c: '#d97706', hot: true },
		{ label: 'Missing', value: mine.filter((e) => e.missing).length, c: '#dc2626', hot: true }
	]);

	let panel = $state<HTMLElement | null>(null);
	let lastFocus: HTMLElement | null = null;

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
		if (!open || e.key !== 'Escape' || viewerOpen) return;
		if (document.querySelector('[role="dialog"][aria-modal="true"]:not([data-side-panel])')) return;
		e.preventDefault();
		onclose();
	}
</script>

<svelte:window onkeydown={onKey} />

{#if item}
	<button type="button" class="rd-scrim" aria-label="Close details" tabindex="-1" onclick={onclose} transition:fade={{ duration: 150 }}></button>
	<div
		bind:this={panel}
		class="rd panel eqpanel"
		style="--tc:{tone}"
		role="dialog"
		aria-modal="true"
		aria-labelledby="catalog-item-modal-title"
		data-side-panel
		transition:fly={{ x: 460, duration: 200, opacity: 1 }}
	>
		<button type="button" class="px" data-panel-close data-tour="catalog-modal-close" onclick={onclose} aria-label="Close"><X size={18} /></button>

		<div class="pb">
			<div class="hero">
				{#if item.picture}
					<button type="button" class="hero-img" onclick={() => (viewerOpen = true)} aria-label="View the full photo of {displayName}">
						<img src={sizedItemImage(item.picture, 540)} alt="{displayName} {size}" />
					</button>
					<button type="button" class="vfull" onclick={() => (viewerOpen = true)}><Expand size={15} />View full photo</button>
				{:else}
					<span class="noimg"><ItemImagePlaceholder size="lg" /><small>No photo yet</small></span>
				{/if}
				{#if many}<span class="ofn">Size {sizeIndex + 1} of {sizes.length}</span>{/if}
			</div>

			{#if many}
				<div class="sthumbs" role="radiogroup" aria-label="Sizes">
					{#each sizes as s, i (s.id)}
						<button type="button" class:on={i === sizeIndex} role="radio" aria-checked={i === sizeIndex} aria-label={sizeLabel(s.specification) || `Size ${i + 1}`} onclick={() => onsize(i)}>
							{#if s.picture}<img src={sizedItemImage(s.picture, 60)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="xs" />{/if}
						</button>
					{/each}
				</div>
			{/if}

			<div class="phead">
				<div class="ptype">{categoryName}{#if item.isrequired}{' · '}Required for your class{/if}</div>
				<h2 id="catalog-item-modal-title">{displayName}</h2>
				{#if !many && size}<p class="psize">Size <b>{size}</b></p>{/if}
				{#if inCart}
					<span class="pst in"><Check size={14} />In your request · {inCart}</span>
				{:else if lockNote}
					<span class="pst wait"><Lock size={13} />{lockNote}</span>
				{:else if canBorrow}
					<span class="pst ok"><Check size={14} />You can borrow this</span>
				{:else}
					<span class="pst no">None free on the days you can book</span>
				{/if}
			</div>

			{#if many}
				<section>
					<h4>Choose a size</h4>
					<div class="szs">
						{#each sizes as s, i (s.id)}
							{@const n = sizeFree[i] ?? 0}
							<button type="button" class="sz" class:on={i === sizeIndex} aria-pressed={i === sizeIndex} onclick={() => onsize(i)}>
								{sizeLabel(s.specification) || `Size ${i + 1}`}
								<small class={level(n)}>{n ? `${n} free` : 'None free'}</small>
							</button>
						{/each}
					</div>
				</section>
			{/if}

			<section>
				<h4>Free to borrow</h4>
				<div class="dstrip">
					{#each days as d, i (d.key)}
						{@const n = free[i] ?? 0}
						{@const p = dayParts(d.long)}
						<div class="dcell {level(n)}" title="{d.long}: {n ? `${n} free` : 'none free'}">
							<small>{p.wd}</small><b>{n}</b><span>{p.md}</span>
						</div>
					{/each}
				</div>
				<p class="pnote"><Clock size={13} class="inline-block align-[-2px]" /> Book from {days[0]?.long ?? ''} up to {days[days.length - 1]?.long ?? ''}, up to {maxPieces} {maxPieces === 1 ? 'piece' : 'pieces'}. Pick up between 8:00 AM and 5:00 PM.</p>
			</section>

			<section>
				<h4>Details</h4>
				<dl class="spec">
					<dt>Size</dt><dd>{size || 'One size'}</dd>
					<dt>Category</dt><dd>{categoryName}</dd>
					<dt>Per request</dt><dd>Up to {maxPieces} {maxPieces === 1 ? 'piece' : 'pieces'}</dd>
					<dt>Required for class</dt><dd>{item.isrequired ? 'Yes, it is added to your request for you' : 'No'}</dd>
					{#if many}<dt>Other sizes</dt><dd>{sizes.length - 1} more, shown above</dd>{/if}
				</dl>
			</section>

			{#if item.description?.trim()}
				<section>
					<h4>About it</h4>
					<p class="ytxt">{item.description.trim()}</p>
				</section>
			{/if}

			<section>
				<h4>Your history with it</h4>
				{#if mine.length}
					<div class="ystats">
						{#each ystats as s (s.label)}
							<div class:hot={s.hot && s.value > 0} style="--tc:{s.c}"><b>{s.value}</b><small>{s.label}</small></div>
						{/each}
					</div>
					<ol class="yhist">
						{#each mine as e, k (e.r.id + ':' + k)}
							<li class="t-{e.tone}">
								<span class="yi">
									{#if e.icon === 'check'}<Check size={14} />{:else if e.icon === 'refresh'}<RefreshCw size={14} />{:else if e.icon === 'alert'}<TriangleAlert size={14} />{:else if e.icon === 'clock'}<Clock size={14} />{:else if e.icon === 'box'}<Box size={14} />{:else}<X size={14} />{/if}
								</span>
								<div>
									<b>{e.text}</b>
									<small><span class="mono">{reqCode(e.r.id)}</span> · {formatDate(e.r.borrowDate || e.r.createdAt)} · {e.qty} {e.qty === 1 ? 'piece' : 'pieces'}</small>
									{#if e.warn}<p class="yw">{e.warn}</p>{/if}
								</div>
							</li>
						{/each}
					</ol>
				{:else}
					<div class="yempty">
						<Package size={22} />
						<b>You have not borrowed this yet</b>
						<small>Your borrows, returns and any damage will show up here.</small>
					</div>
				{/if}
			</section>

			<section>
				<div class="ytip">
					<TriangleAlert size={15} class="shrink-0" />
					<span>Check it at the lab desk when you pick it up. If something is already wrong, tell the custodian before you leave, so it is not counted against you.</span>
				</div>
			</section>
		</div>

		{#if footer}
			<div class="pf">{@render footer()}</div>
		{/if}
	</div>

	<PhotoViewer
		open={viewerOpen}
		title={displayName}
		{photos}
		index={viewerIndex}
		onindex={(i) => photoSizes[i] && onsize(photoSizes[i].i)}
		onclose={() => (viewerOpen = false)}
	/>
{/if}

<style>
	.eqpanel { width: min(540px, 100%); }
	.eqpanel .pb { padding-top: 0; }
	.px { position: absolute; top: 12px; right: 12px; z-index: 3; width: 38px; height: 38px; border-radius: 11px; border: 1px solid var(--line); background: color-mix(in srgb, var(--card) 94%, transparent); color: var(--text); display: grid; place-items: center; cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08); }
	.hero { position: relative; margin: 0 -20px; height: min(44vh, 380px); background: #f3efe8; overflow: hidden; }
	:global(html.dark) .hero { background: #241f1a; }
	.hero-img { position: absolute; inset: 0; border: 0; padding: 0; background: none; cursor: zoom-in; }
	.hero-img img { width: 100%; height: 100%; object-fit: contain; display: block; }
	.noimg { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--muted); font-size: 12.5px; }
	.vfull { position: absolute; bottom: 12px; right: 12px; background: rgba(17, 24, 39, 0.82); color: #fff; border: 0; border-radius: 10px; padding: 8px 12px; font-size: 12.5px; font-weight: 600; display: inline-flex; gap: 7px; align-items: center; cursor: pointer; }
	.vfull:hover { background: rgba(17, 24, 39, 0.95); }
	.ofn { position: absolute; bottom: 12px; left: 12px; background: rgba(255, 255, 255, 0.92); color: #111827; border-radius: 999px; padding: 5px 10px; font-size: 12px; font-weight: 600; }
	.sthumbs { display: flex; gap: 8px; padding: 10px 0 2px; overflow-x: auto; scrollbar-width: none; }
	.sthumbs button { flex: none; width: 54px; height: 66px; border-radius: 9px; overflow: hidden; border: 2px solid transparent; padding: 0; background: #f3efe8; cursor: pointer; display: grid; place-items: center; }
	:global(html.dark) .sthumbs button { background: #241f1a; }
	.sthumbs button.on { border-color: var(--pink); }
	.sthumbs img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.phead { padding: 14px 0 2px; }
	.ptype { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin-bottom: 4px; }
	.phead h2 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.01em; color: var(--text); padding-right: 8px; }
	.psize { margin: 4px 0 0; font-size: 14px; color: var(--muted); }
	.psize b { color: var(--text); }
	.pst { display: inline-flex; align-items: center; gap: 6px; margin-top: 9px; font-size: 12.5px; font-weight: 600; padding: 4px 10px; border-radius: 999px; }
	.pst.ok { background: #ecfdf5; color: #047857; }
	.pst.in { background: #f5f3ff; color: #6d28d9; }
	.pst.wait { background: #fffbeb; color: #b45309; }
	.pst.no { background: #fef2f2; color: #b91c1c; }
	:global(html.dark) .pst.ok { background: rgba(16, 185, 129, 0.12); color: #34d399; }
	:global(html.dark) .pst.in { background: rgba(139, 92, 246, 0.14); color: #c4b5fd; }
	:global(html.dark) .pst.wait { background: rgba(245, 158, 11, 0.12); color: #fbbf24; }
	:global(html.dark) .pst.no { background: rgba(248, 113, 113, 0.12); color: #fca5a5; }
	.szs { display: flex; flex-wrap: wrap; gap: 7px; }
	.sz { border: 1px solid var(--line2); background: var(--card); color: var(--text2); border-radius: 9px; padding: 8px 12px; font-size: 13.5px; font-weight: 600; cursor: pointer; text-align: left; line-height: 1.25; }
	.sz:hover { border-color: var(--text2); }
	.sz.on { border-color: var(--pink); background: var(--sel); color: var(--pink); box-shadow: 0 0 0 1px var(--pink) inset; }
	.sz small { display: block; font-size: 11px; font-weight: 600; margin-top: 2px; }
	small.ok { color: #047857; }
	small.lo { color: #b45309; }
	small.no { color: #6b7280; }
	:global(html.dark) small.ok { color: #34d399; }
	:global(html.dark) small.lo { color: #fbbf24; }
	:global(html.dark) small.no { color: #9ca3af; }
	.dstrip { display: grid; grid-template-columns: repeat(auto-fit, minmax(62px, 1fr)); gap: 6px; }
	.dcell { border: 1px solid var(--line); border-radius: 11px; padding: 8px 4px; text-align: center; }
	.dcell small { display: block; font-size: 11px; color: var(--muted); font-weight: 600; }
	.dcell b { display: block; font-size: 19px; margin-top: 2px; font-variant-numeric: tabular-nums; }
	.dcell span { font-size: 10.5px; color: var(--muted); }
	.dcell.ok { background: #ecfdf5; border-color: transparent; }
	.dcell.ok b { color: #047857; }
	.dcell.lo { background: #fffbeb; border-color: transparent; }
	.dcell.lo b { color: #b45309; }
	.dcell.no b { color: #6b7280; }
	:global(html.dark) .dcell.ok { background: rgba(16, 185, 129, 0.12); }
	:global(html.dark) .dcell.ok b { color: #34d399; }
	:global(html.dark) .dcell.lo { background: rgba(245, 158, 11, 0.12); }
	:global(html.dark) .dcell.lo b { color: #fbbf24; }
	.spec { display: grid; grid-template-columns: 150px 1fr; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; font-size: 13.5px; margin: 0; }
	.spec dt, .spec dd { margin: 0; padding: 10px 14px; border-top: 1px solid var(--line); }
	.spec dt { color: var(--muted); background: var(--soft); }
	.spec dd { color: var(--text); font-weight: 600; }
	.spec dt:first-of-type, .spec dd:first-of-type { border-top: 0; }
	@media (max-width: 599px) {
		.spec { grid-template-columns: 118px 1fr; }
		.dstrip { grid-template-columns: repeat(3, minmax(0, 1fr)); }
	}
	.pnote {
		margin-top: 8px;
	}
	.ystats {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 8px;
		margin-bottom: 12px;
	}
	.ystats > div {
		border-radius: 12px;
		background: var(--soft);
		padding: 10px 8px;
		text-align: center;
		border: 1px solid transparent;
	}
	.ystats > div.hot {
		background: color-mix(in srgb, var(--tc) 10%, var(--card));
		border-color: color-mix(in srgb, var(--tc) 30%, transparent);
	}
	.ystats b {
		display: block;
		font-size: 20px;
		color: var(--tc);
		font-variant-numeric: tabular-nums;
	}
	.ystats small {
		font-size: 11px;
		color: var(--text2);
	}
	.yhist {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.yhist li {
		display: flex;
		gap: 10px;
		padding: 10px;
		border-radius: 10px;
		border: 0;
		--c: #6b7280;
	}
	.yhist li + li {
		margin-top: 6px;
	}
	.yhist li.t-green {
		--c: #059669;
	}
	.yhist li.t-red {
		--c: #dc2626;
	}
	.yhist li.t-violet {
		--c: #7c3aed;
	}
	.yhist li.t-blue {
		--c: #2563eb;
	}
	.yhist li.t-amber {
		--c: #d97706;
	}
	.yi {
		width: 28px;
		height: 28px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		color: var(--c);
		background: color-mix(in srgb, var(--c) 13%, transparent);
	}
	.yhist b {
		display: block;
		font-size: 13px;
		color: var(--c);
	}
	.yhist small {
		font-size: 12px;
		color: var(--muted);
	}
	.yw {
		margin: 6px 0 0;
		font-size: 12.5px;
		color: #991b1b;
		background: #fef2f2;
		border-radius: 8px;
		padding: 7px 10px;
	}
	.yempty {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		text-align: center;
		padding: 18px;
		border: 1px dashed var(--line2);
		border-radius: 14px;
		color: var(--muted);
	}
	.yempty b {
		color: var(--text);
		font-size: 13.5px;
	}
	.yempty small {
		font-size: 12px;
	}
	.ytxt {
		margin: 0 0 10px;
		color: var(--text2);
		font-size: 13.5px;
		white-space: pre-line;
	}
	.ytip {
		display: flex;
		gap: 8px;
		align-items: flex-start;
		font-size: 12.5px;
		color: #92400e;
		background: #fffbeb;
		border: 1px solid #fde68a;
		border-radius: 10px;
		padding: 9px 11px;
	}
	:global(html.dark) .yw {
		background: #2a1215;
		color: #fecaca;
	}
	:global(html.dark) .ytip {
		background: #2a1d05;
		border-color: #78350f;
		color: #fde68a;
	}
	:global(html.dark) .yhist li {
		background: color-mix(in srgb, var(--c) 12%, transparent);
	}
	:global(html.dark) .yhist b {
		color: color-mix(in srgb, var(--c) 70%, #fff);
	}
	@media (max-width: 599px) {
		.ystats {
			grid-template-columns: repeat(2, 1fr);
		}
	}
</style>
