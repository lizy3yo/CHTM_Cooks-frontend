<!--
  The student's open request as an order-status page (preview f_onereq.js:
  rqHero, rqTrack and the tracker layout): the stage, when it moves, the one
  thing to do now, the progress steps, the equipment, the pickup and return
  facts, the QR code when it is time, what happens next, the updates log and
  the "one request at a time" note.
-->
<script lang="ts">
	import { Clock, Check, Package, X, TriangleAlert, RefreshCw, ScanLine, Plus, CircleHelp, ChevronRight } from 'lucide-svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { statusLabel, statusTone, type TrackerView, type TrackerIcon } from './requestTracker';
	import { openEquipment } from '$lib/stores/details.svelte';
	import ListFoot from '$lib/components/superadmin/ListFoot.svelte';

	interface Props {
		view: TrackerView;
		busy?: boolean;
		onCancel: () => void;
		onAppeal: () => void;
		onStartNew: () => void;
		onShowQr: () => void;
		onReplaceHelp: () => void;
	}

	let { view, busy = false, onCancel, onAppeal, onStartNew, onShowQr, onReplaceHelp }: Props = $props();

	const ICONS: Record<TrackerIcon, typeof Clock> = {
		clock: Clock,
		check: Check,
		box: Package,
		x: X,
		alert: TriangleAlert,
		refresh: RefreshCw
	};
	const HeroIcon = $derived(ICONS[view.icon]);
	const pieces = $derived(view.items.reduce((a, i) => a + i.quantity, 0));

	// A long request shows its equipment 10 at a time.
	const PER_PAGE = 10;
	let itemsPage = $state(1);
	const lastPage = $derived(Math.max(1, Math.ceil(view.items.length / PER_PAGE)));
	const shownItems = $derived(view.items.slice((Math.min(itemsPage, lastPage) - 1) * PER_PAGE, Math.min(itemsPage, lastPage) * PER_PAGE));
</script>

<div class="top rqtop">
	<div>
		<h1 data-tour="student-request-header">{view.title}</h1>
		<p class="sub">
			{#if view.record}<span class="mono">{view.code}</span>{" · "}{/if}{view.sub}
		</p>
	</div>
	<div class="acts">
		<a class="btn" href="/student/account/history"><Clock size={16} />History</a>
	</div>
</div>

<div class="rqhero t-{view.tone}">
	<span class="rqic">{#key view.icon}<HeroIcon size={24} />{/key}</span>
	<div class="rqh">
		<div class="rqk">
			<span class="mono">{view.code}</span>
			<span class="badge t-{statusTone(view.status)}">{statusLabel(view.status)}</span>
		</div>
		<h2>{view.head}</h2>
		<p class="rqeta"><Clock size={14} />{view.eta}</p>
		<p class="rqtxt">{view.text}</p>
	</div>
	<div class="rqacts">
		{#if view.showQr}
			<button type="button" class="btn primary" onclick={onShowQr}><ScanLine size={16} />Show my QR code</button>
		{/if}
		{#if view.canCancel}
			<button type="button" class="btn" onclick={onCancel} disabled={busy}>Cancel request</button>
		{/if}
		{#if view.kind === 'declined'}
			{#if view.canAppeal}
				<button type="button" class="btn" onclick={onAppeal} disabled={busy}>Appeal</button>
			{/if}
			<button type="button" class="btn primary" onclick={onStartNew}><Plus size={16} />Start a new request</button>
		{/if}
		{#if view.kind === 'hold'}
			<button type="button" class="btn primary" onclick={onReplaceHelp}>How to replace it</button>
		{/if}
	</div>
</div>

<div class="card rqtrackcard">
	<ol class="rqtrack n{view.track.length}" aria-label="Where your request is">
		{#each view.track as step, i (i)}
			<li class={step.state} aria-current={step.state === 'now' ? 'step' : undefined}>
				<span class="td">
					{#if step.state === 'done'}<Check size={14} strokeWidth={3} />{:else if step.state === 'bad'}<X size={14} strokeWidth={3} />{:else if step.state === 'now'}<i></i>{/if}
				</span>
				<b>{step.label}</b>
				<small>{step.when}</small>
			</li>
		{/each}
	</ol>
</div>

<div class="rqgrid">
	<div class="rqmain">
		<div class="card">
			<div class="ch">
				<div class="cht">
					<h3>Equipment</h3>
					<p class="csub">{pieces} {pieces === 1 ? 'piece' : 'pieces'} of {view.items.length} equipment</p>
				</div>
			</div>
			{#each shownItems as item (item.itemId)}
				<button type="button" class="rqitem" aria-label="See the details of {item.name}" onclick={() => openEquipment(item.itemId)}>
					<span class="eph" style="--s:48px">{#if item.picture}<img src={sizedItemImage(item.picture, 48)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
					<div>
						<b>{item.name}</b>
						<small class={item.bad ? 'c-red' : ''}>{item.note}</small>
					</div>
					<b class="rqq">× {item.quantity}</b>
					<ChevronRight size={16} class="rqgo" />
				</button>
			{/each}
			{#if view.items.length > PER_PAGE}
				<div class="eqfoot"><ListFoot page={itemsPage} total={view.items.length} per={PER_PAGE} note="" onpage={(n) => (itemsPage = n)} /></div>
			{/if}
		</div>
		<div class="card">
			<h3>{view.factsTitle}</h3>
			<dl class="rqfacts">
				{#each view.facts as [k, v] (k)}
					<div><dt>{k}</dt><dd>{v}</dd></div>
				{/each}
			</dl>
		</div>
	</div>

	<div class="rqside">
		<div class="card">
			<h3>What happens next</h3>
			<ol class="rqnext">
				{#each view.next as line (line)}<li>{line}</li>{/each}
			</ol>
		</div>
		{#if view.log.length}
			<div class="card">
				<h3>Updates</h3>
				<ol class="rqlog">
					{#each view.log as entry, i (i)}
						{@const Ic = ICONS[entry.icon]}
						<li>
							<span class="picon sm"><Ic size={14} /></span>
							<div><b>{entry.title}</b><small>{entry.by} · {entry.when}</small></div>
						</li>
					{/each}
				</ol>
			</div>
		{/if}
		<div class="card rqhelp">
			<CircleHelp size={18} />
			<div>
				<b>{view.helpTitle}</b>
				<small>{view.helpText} <a class="link" href="/student/rules">Read the rules</a></small>
			</div>
		</div>
	</div>
</div>
