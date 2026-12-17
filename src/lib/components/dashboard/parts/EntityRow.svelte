<!--
  One row of a dashboard card (the preview's `erow`): a picture or icon, a name
  with a short line under it, a number or badge on the right, and an optional
  thin bar. The whole row is a link when `href` is set.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		href?: string | null;
		/** Rank number in front (most-borrowed lists). */
		rank?: number | null;
		lead?: Snippet;
		name: string;
		sub?: string;
		/** Rich line under the name (replaces `sub`). */
		subline?: Snippet;
		value?: string | null;
		/** Rich value on the right (badge, coloured text); replaces `value`. */
		val?: Snippet;
		valueSub?: string;
		/** Rich small line under the value (replaces `valueSub`). */
		valSub?: Snippet;
		bar?: { pct: number; tone?: '' | 'red' | 'amber' | 'green' } | null;
		label?: string;
		/** Show the name as a request code (pink, monospace). */
		code?: boolean;
		/** Row is a button (e.g. a notification that is marked read on open). */
		onclick?: (() => void) | null;
		unread?: boolean;
	}
	let { href = null, rank = null, lead, name, sub = '', subline, value = null, val, valueSub = '', valSub, bar = null, label, code = false, onclick = null, unread = false }: Props = $props();
</script>

{#snippet inner()}
	{#if rank !== null}<span class="rkn">{rank}</span>{/if}
	{@render lead?.()}
	<div class="et">
		<b class:reqname={code}>{name}</b>
		<small>{#if subline}{@render subline()}{:else}<span>{sub}</span>{/if}</small>
		{#if bar}<span class="ebar {bar.tone ?? ''}"><i style="width:{Math.max(3, Math.min(100, bar.pct))}%"></i></span>{/if}
	</div>
	<div class="em">
		{#if val}{@render val()}{:else if value !== null}<b>{value}</b>{/if}
		{#if valSub}<small>{@render valSub()}</small>{:else if valueSub}<small>{valueSub}</small>{/if}
	</div>
{/snippet}

{#if onclick}
	<button type="button" class="erow" class:unread class:rank={rank !== null} class:nolead={!lead && rank === null} {onclick} aria-label={label}>{@render inner()}</button>
{:else if href}
	<a class="erow" class:rank={rank !== null} class:nolead={!lead && rank === null} {href} aria-label={label}>{@render inner()}</a>
{:else}
	<div class="erow" class:rank={rank !== null} class:nolead={!lead && rank === null}>{@render inner()}</div>
{/if}
