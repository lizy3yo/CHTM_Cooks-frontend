<!--
  Where a request is: the stage card (code, status, what happens and when, the
  one thing to do now) and the progress steps. Part of RequestTracker, and also
  drawn on the landing page's "How it works" with sample requests, so both
  always look the same. The buttons only show when their handler is given.
-->
<script lang="ts">
	import { Clock, Check, Package, X, TriangleAlert, RefreshCw, ScanLine, Plus } from 'lucide-svelte';
	import { statusLabel, statusTone, type TrackerView, type TrackerIcon } from './requestTracker';

	interface Props {
		view: TrackerView;
		busy?: boolean;
		onCancel?: () => void;
		onAppeal?: () => void;
		onStartNew?: () => void;
		onShowQr?: () => void;
		onReplaceHelp?: () => void;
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
</script>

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
		{#if view.showQr && onShowQr}
			<button type="button" class="btn primary" onclick={onShowQr}><ScanLine size={16} />Show my QR code</button>
		{/if}
		{#if view.canCancel && onCancel}
			<button type="button" class="btn" onclick={onCancel} disabled={busy}>Cancel request</button>
		{/if}
		{#if view.kind === 'declined'}
			{#if view.canAppeal && onAppeal}
				<button type="button" class="btn" onclick={onAppeal} disabled={busy}>Appeal</button>
			{/if}
			{#if onStartNew}
				<button type="button" class="btn primary" onclick={onStartNew}><Plus size={16} />Start a new request</button>
			{/if}
		{/if}
		{#if view.kind === 'hold' && onReplaceHelp}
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
