<!--
  EquipmentPhoto
  A small photo shown beside every equipment name, so people can see what the
  equipment looks like (Sortly, Shopify). With `itemId`, clicking it opens the
  equipment's details panel (the same one everywhere); without, a larger view
  of the photo. Equipment without a photo shows a neutral placeholder.
-->
<script lang="ts">
	import { X, ArrowRight } from 'lucide-svelte';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import ItemImagePlaceholder from './ItemImagePlaceholder.svelte';
	import { openEquipment } from '$lib/stores/details.svelte';

	interface Props {
		name: string;
		picture?: string | null;
		/** Shown size in pixels. */
		size?: number;
		/** Where "Open equipment details" in the larger view leads. */
		href?: string | null;
		/** Opens this equipment's details panel on click. */
		itemId?: string | number | null;
		class?: string;
	}

	let { name, picture = null, size = 40, href = null, itemId = null, class: extra = '' }: Props = $props();

	let open = $state(false);
	let failed = $state(false);
	const hasPhoto = $derived(!!picture && !failed);

	function close() {
		open = false;
	}
</script>

<svelte:window onkeydown={(e) => open && e.key === 'Escape' && close()} />

{#if hasPhoto}
	<button
		type="button"
		class="eq-photo group relative shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-white {extra}"
		style="width:{size}px;height:{size}px"
		title={itemId != null ? `See the details of ${name}` : `See a larger photo of ${name}`}
		aria-label={itemId != null ? `See the details of ${name}` : `See a larger photo of ${name}`}
		onclick={(e) => {
			e.preventDefault();
			e.stopPropagation();
			if (itemId != null) openEquipment(itemId);
			else open = true;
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

{#if open}
	<div class="fixed inset-0 z-[80] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Photo of {name}">
		<button type="button" class="absolute inset-0 bg-black/70 backdrop-blur-sm" aria-label="Close photo" onclick={close}></button>
		<figure class="relative w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
			<button
				type="button"
				class="absolute top-3 right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow hover:bg-white"
				aria-label="Close photo"
				onclick={close}
			>
				<X size={18} />
			</button>
			<img src={sizedItemImage(picture, 520)} alt={name} class="aspect-square w-full bg-gray-50 object-contain" />
			<figcaption class="flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-3.5">
				<span class="truncate text-base font-semibold text-gray-900">{name}</span>
				{#if href}
					<a {href} onclick={close} class="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-pink-600 px-3 py-2 text-sm font-semibold text-white hover:bg-pink-700">
						Open equipment details <ArrowRight size={15} />
					</a>
				{/if}
			</figcaption>
		</figure>
	</div>
{/if}
