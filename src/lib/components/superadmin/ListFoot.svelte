<!--
  ListFoot
  The line under every list in the redesign (preview `list()` footer):
  "Showing 1–10 of 54 · click a row for the full details" and the page
  buttons (‹ 1 2 … 9 ›). Pages are 1-based; `onpage` gets the new page.
-->
<script lang="ts">
	import { ChevronLeft, ChevronRight } from 'lucide-svelte';

	interface Props {
		page: number;
		total: number;
		/** Rows per page. */
		per: number;
		/** Shown on this page (defaults to what fits). */
		shown?: number;
		/** Extra words after the count, e.g. "click a card for the details". */
		note?: string;
		onpage: (page: number) => void;
	}

	let { page, total, per, shown, note = 'click a row for the full details', onpage }: Props = $props();

	const pages = $derived(Math.max(1, Math.ceil(total / per)));
	const cur = $derived(Math.min(Math.max(1, page), pages));
	const count = $derived(shown ?? Math.max(0, Math.min(per, total - (cur - 1) * per)));
	const buttons = $derived.by(() => {
		const out: number[] = [];
		for (let p = 1; p <= pages; p++) {
			if (pages > 7 && p > 2 && p < pages - 1 && Math.abs(p - cur) > 1) {
				if (p === 3 || p === pages - 2) out.push(0);
				continue;
			}
			out.push(p);
		}
		return out;
	});
</script>

<div class="foot">
	<span>Showing {total ? (cur - 1) * per + 1 : 0}–{(cur - 1) * per + count} of {total}{note ? ` · ${note}` : ''}</span>
	{#if pages > 1}
		<span class="pages">
			<button type="button" disabled={cur < 2} aria-label="Previous page" onclick={() => onpage(cur - 1)}><ChevronLeft size={14} /></button>
			{#each buttons as p, k (k)}
				{#if p === 0}<span class="gap">…</span>{:else}<button type="button" class={p === cur ? 'on' : ''} aria-current={p === cur ? 'page' : undefined} onclick={() => onpage(p)}>{p}</button>{/if}
			{/each}
			<button type="button" disabled={cur >= pages} aria-label="Next page" onclick={() => onpage(cur + 1)}><ChevronRight size={14} /></button>
		</span>
	{/if}
</div>
