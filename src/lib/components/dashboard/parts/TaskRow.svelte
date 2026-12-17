<!--
  One row of a "needs you" list (the preview's `task`): who or what, the thing
  to do with a short line under it, and the button for the next step. The row
  opens `href`; a red edge marks the late ones. On phones the middle column
  and the arrow are hidden.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ChevronRight } from 'lucide-svelte';

	interface Props {
		href: string;
		lead: Snippet;
		name: string;
		sub?: string;
		subline?: Snippet;
		what: string;
		whatSub?: string;
		late?: boolean;
		action?: { label: string; href: string; primary?: boolean } | null;
		label: string;
		/** Opens the record's panel instead of following href. */
		onopen?: (() => void) | null;
	}
	let { href, lead, name, sub = '', subline, what, whatSub = '', late = false, action = null, label, onopen = null }: Props = $props();
</script>

<div class="task" class:late>
	{#if onopen}<button type="button" class="cover" aria-label={label} onclick={onopen}></button>{:else}<a class="cover" {href} aria-label={label}></a>{/if}
	{@render lead()}
	<div class="tw1"><b>{name}</b><small>{#if subline}{@render subline()}{:else}{sub}{/if}</small></div>
	<div class="tw2"><b class:c-red={late}>{what}</b><small>{whatSub}</small></div>
	{#if action}<a class="btn sm" class:primary={action.primary} href={action.href}>{action.label}</a>{:else}<span></span>{/if}
	<ChevronRight size={16} class="chev" aria-hidden="true" />
</div>
