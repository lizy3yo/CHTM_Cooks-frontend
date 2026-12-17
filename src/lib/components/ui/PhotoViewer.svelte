<!--
  PhotoViewer
  The full photo, over everything: fit to screen or zoomed in, arrows (and the
  arrow keys) between photos, a strip of thumbnails, Escape or Close to leave.
  Used for equipment photos, where each size of a piece has its own photo.
-->
<script module lang="ts">
	export interface ViewerPhoto {
		src: string;
		/** What the photo shows (alt text and the caption). */
		alt: string;
		/** A short label beside the title, e.g. the size. */
		label?: string;
	}
</script>

<script lang="ts">
	import { X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-svelte';
	import { fade } from 'svelte/transition';
	import { sizedItemImage } from '$lib/utils/itemImage';

	interface Props {
		open: boolean;
		title: string;
		photos: ViewerPhoto[];
		index: number;
		onindex: (index: number) => void;
		onclose: () => void;
	}

	let { open, title, photos, index, onindex, onclose }: Props = $props();

	let zoom = $state(false);
	let root = $state<HTMLElement | null>(null);
	const n = $derived(photos.length);
	const photo = $derived(photos[Math.min(Math.max(index, 0), Math.max(n - 1, 0))]);

	function step(by: number) {
		if (n < 2) return;
		zoom = false;
		onindex((index + by + n) % n);
	}

	$effect(() => {
		if (!open) return;
		zoom = false;
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		const last = document.activeElement as HTMLElement | null;
		setTimeout(() => root?.querySelector<HTMLElement>('[data-viewer-close]')?.focus({ preventScroll: true }), 30);
		return () => {
			document.body.style.overflow = prev;
			last?.focus?.({ preventScroll: true });
		};
	});

	function onKey(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopImmediatePropagation();
			onclose();
		} else if (e.key === 'ArrowRight') step(1);
		else if (e.key === 'ArrowLeft') step(-1);
	}
</script>

<svelte:window onkeydowncapture={onKey} />

{#if open && photo}
	<div class="pv" bind:this={root} role="dialog" aria-modal="true" aria-label="Full photo of {title}" transition:fade={{ duration: 140 }}>
		<div class="pv-top">
			<div class="pv-cap"><b>{title}</b>{#if photo.label}<span>{photo.label}{#if n > 1}{' · '}{index + 1} of {n}{/if}</span>{/if}</div>
			<button type="button" class="pvb hide-s" onclick={() => (zoom = !zoom)}>
				{#if zoom}<ZoomOut size={16} />Fit to screen{:else}<ZoomIn size={16} />Zoom in{/if}
			</button>
			<button type="button" class="pvb" data-viewer-close onclick={onclose} aria-label="Close"><X size={17} /><span class="hide-s">Close</span></button>
		</div>
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="pv-stage" class:zoom onclick={(e) => { if (e.target === e.currentTarget && !zoom) onclose(); }}>
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
			<img src={sizedItemImage(photo.src, zoom ? 800 : 700)} alt={photo.alt} onclick={() => (zoom = !zoom)} />
			{#if n > 1}
				<button type="button" class="pv-nav l" onclick={() => step(-1)} aria-label="Previous photo"><ChevronLeft size={22} /></button>
				<button type="button" class="pv-nav r" onclick={() => step(1)} aria-label="Next photo"><ChevronRight size={22} /></button>
			{/if}
		</div>
		{#if n > 1}
			<div class="pv-strip">
				{#each photos as p, i (i)}
					<button type="button" class:on={i === index} onclick={() => ((zoom = false), onindex(i))} aria-label={p.label || p.alt} aria-current={i === index ? 'true' : undefined}>
						<img src={sizedItemImage(p.src, 60)} alt="" loading="lazy" />
					</button>
				{/each}
			</div>
		{:else}
			<div class="pv-pad"></div>
		{/if}
	</div>
{/if}

<style>
	.pv { position: fixed; inset: 0; z-index: 90; background: rgba(8, 10, 14, 0.95); display: flex; flex-direction: column; color: #fff; }
	.pv-top { display: flex; align-items: center; gap: 10px; padding: 14px 18px; }
	.pv-cap { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
	.pv-cap b { font-size: 15px; }
	.pv-cap span { color: #9ca3af; font-size: 13px; }
	.pvb { border: 1px solid rgba(255, 255, 255, 0.18); background: rgba(255, 255, 255, 0.06); color: #fff; border-radius: 10px; height: 38px; padding: 0 12px; display: inline-flex; align-items: center; gap: 7px; cursor: pointer; font-size: 13px; font-weight: 600; }
	.pvb:hover { background: rgba(255, 255, 255, 0.14); }
	.pvb:focus-visible, .pv-nav:focus-visible, .pv-strip button:focus-visible { outline: 2px solid #f472b6; outline-offset: 2px; }
	.pv-stage { flex: 1; position: relative; display: grid; place-items: center; overflow: hidden; padding: 0 64px; min-height: 0; }
	.pv-stage img { max-width: 100%; max-height: calc(100vh - 190px); object-fit: contain; cursor: zoom-in; border-radius: 6px; }
	.pv-stage.zoom { overflow: auto; place-items: start center; padding: 0; }
	.pv-stage.zoom img { max-width: none; max-height: none; width: min(1400px, 220vw); cursor: zoom-out; }
	.pv-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 46px; height: 46px; border-radius: 50%; border: 0; background: rgba(255, 255, 255, 0.12); color: #fff; display: grid; place-items: center; cursor: pointer; }
	.pv-nav:hover { background: rgba(255, 255, 255, 0.24); }
	.pv-nav.l { left: 12px; }
	.pv-nav.r { right: 12px; }
	.pv-stage.zoom .pv-nav { position: fixed; top: 50%; }
	.pv-strip { display: flex; gap: 8px; justify-content: safe center; padding: 12px 18px 18px; overflow-x: auto; scrollbar-width: none; }
	.pv-strip button { flex: none; border: 2px solid transparent; border-radius: 9px; padding: 0; width: 52px; height: 64px; overflow: hidden; background: #222; cursor: pointer; opacity: 0.6; }
	.pv-strip button.on { border-color: #f472b6; opacity: 1; }
	.pv-strip img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.pv-pad { height: 18px; }
	@media (max-width: 599px) {
		.pv-stage { padding: 0 8px; }
		.pv-nav { width: 38px; height: 38px; }
		.hide-s { display: none; }
	}
</style>
