<!--
  PersonAvatar
  A person's photo, or their initials on a soft tint when there is no photo.
  The tint is picked from the name, so the same person always has the same colour.
  With `personId`, clicking it opens that person's details panel.
-->
<script lang="ts">
	import { openPerson } from '$lib/stores/details.svelte';
	interface Props {
		name: string | null | undefined;
		photoUrl?: string | null;
		size?: number;
		/** A white ring, for avatars that overlap in a stack. */
		ring?: boolean;
		class?: string;
		/** Opens this person's details panel on click. */
		personId?: string | number | null;
	}

	let { name, photoUrl = null, size = 32, ring = false, class: extra = '', personId = null }: Props = $props();

	const TINTS = [
		'bg-pink-100 text-pink-700',
		'bg-violet-100 text-violet-700',
		'bg-sky-100 text-sky-700',
		'bg-emerald-100 text-emerald-700',
		'bg-amber-100 text-amber-800',
		'bg-rose-100 text-rose-700',
		'bg-teal-100 text-teal-700',
		'bg-indigo-100 text-indigo-700'
	];

	const label = $derived((name ?? '').trim() || 'Unknown');
	const initials = $derived.by(() => {
		const parts = label.split(/\s+/).filter(Boolean);
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	});
	const tint = $derived(TINTS[[...label].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % TINTS.length]);
	let failed = $state(false);
</script>

{#snippet face()}
	{#if photoUrl && !failed}
		<img src={photoUrl} alt={label} class="h-full w-full object-cover" loading="lazy" onerror={() => (failed = true)} />
	{:else}
		{initials}
	{/if}
{/snippet}

{#if personId !== null && personId !== undefined && personId !== ''}
	<button
		type="button"
		class="pa-btn inline-flex shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border-0 p-0 font-semibold {tint} {ring ? 'pa-ring' : ''} {extra}"
		style="width:{size}px;height:{size}px;font-size:{Math.max(9, Math.round(size * 0.36))}px"
		title="See {label}'s details"
		aria-label="See {label}'s details"
		onclick={(e) => {
			e.preventDefault();
			e.stopPropagation();
			openPerson(personId);
		}}>{@render face()}</button
	>
{:else}
	<span
		class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold {tint} {ring ? 'pa-ring' : ''} {extra}"
		style="width:{size}px;height:{size}px;font-size:{Math.max(9, Math.round(size * 0.36))}px"
		title={label}
	>
		{@render face()}
	</span>
{/if}

<style>
	.pa-btn:hover {
		box-shadow: 0 0 0 2px #f472b6;
	}
	.pa-btn:focus-visible {
		outline: 2px solid #f472b6;
		outline-offset: 2px;
	}
	/* Separates overlapping avatars; matches the card behind it in both themes. */
	.pa-ring {
		box-shadow: 0 0 0 2px #fff;
	}
	:global(html.dark) .pa-ring {
		box-shadow: 0 0 0 2px #111827;
	}
</style>
