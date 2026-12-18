<!--
  EquipmentPhoto
  A small photo shown beside every equipment name, so people can see what the
  equipment looks like (Sortly, Shopify). Clicking the photo shows it full size
  (PhotoViewer); the equipment's name next to it opens its details. Equipment
  without a photo shows a placeholder, which opens the details when `itemId`
  is given.
-->
<script lang="ts">
	import { sizedItemImage } from '$lib/utils/itemImage';
	import ItemImagePlaceholder from './ItemImagePlaceholder.svelte';
	import PhotoViewer from './PhotoViewer.svelte';
	import { openEquipment } from '$lib/stores/details.svelte';

	interface Props {
		name: string;
		picture?: string | null;
		/** Shown size in pixels. */
		size?: number;
		/** Kept for older callers; the full-size view has no link. */
		href?: string | null;
		/** Opens this equipment's details panel when there is no photo to show. */
		itemId?: string | number | null;
		class?: string;
	}

	let { name, picture = null, size = 40, itemId = null, class: extra = '' }: Props = $props();

	let open = $state(false);
	let failed = $state(false);
	const hasPhoto = $derived(!!picture && !failed);

	/** Show the viewer at the end of the page: inside a table row a click would
	 *  also open the row, and inside a side panel it would be cut to the panel. */
	function toBody(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
</script>


{#if hasPhoto}
	<button
		type="button"
		class="eq-photo group relative shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-white {extra}"
		style="width:{size}px;height:{size}px"
		title="See the full photo of {name}"
		aria-label="See the full photo of {name}"
		onclick={(e) => {
			e.preventDefault();
			e.stopPropagation();
			open = true;
		}}
	>
		<img
			src={sizedItemImage(picture, size)}
			alt=""
			loading="lazy"
			decoding="async"
			class="h-full w-full object-cover transition-transform duration-200 group-hover:scale-110"
			onerror={() => (failed = true)}
		/>
	</button>
{:else if itemId != null}
	<button
		type="button"
		class="shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50 {extra}"
		style="width:{size}px;height:{size}px"
		title="See the details of {name}"
		aria-label="See the details of {name}"
		onclick={(e) => {
			e.preventDefault();
			e.stopPropagation();
			openEquipment(itemId);
		}}
	>
		<ItemImagePlaceholder size={size < 32 ? 'xs' : 'sm'} />
	</button>
{:else}
	<span
		class="shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50 {extra}"
		style="width:{size}px;height:{size}px"
		aria-hidden="true"
	>
		<ItemImagePlaceholder size={size < 32 ? 'xs' : 'sm'} />
	</span>
{/if}

{#if hasPhoto && open}
	<div use:toBody><PhotoViewer {open} title={name} photos={[{ src: picture ?? '', alt: name }]} index={0} onindex={() => {}} onclose={() => (open = false)} /></div>
{/if}
