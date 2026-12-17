<!--
  Dashboard card (the preview's `ecard`): title and a one-line subtitle, an
  optional link, an optional filter row, the rows, and a one-line footer.
  Cards side by side have the same parts in the same order, so they line up.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		sub?: string;
		/** Link in the top right corner. */
		link?: { text: string; href: string } | null;
		/** Footer: a short note on the left and an optional link on the right. */
		foot?: string | null;
		footLink?: { text: string; href: string } | null;
		/** Plain text on the right of the footer when there is no link. */
		footRight?: string;
		/** Filter chips or anything that sits between the title and the rows. */
		filters?: Snippet;
		children: Snippet;
		class?: string;
		[key: `data-${string}`]: unknown;
	}
	let { title, sub = '', link = null, foot = null, footLink = null, footRight = '', filters, children, class: extra = '', ...rest }: Props = $props();
</script>

<section class="card ecard {extra}" {...rest}>
	<div class="ch">
		<div class="cht">
			<h3>{title}</h3>
			{#if sub}<p class="csub">{sub}</p>{/if}
		</div>
		{#if link}<a class="link" href={link.href}>{link.text}</a>{/if}
	</div>
	{@render filters?.()}
	{@render children()}
	{#if foot !== null || footLink || footRight}
		<div class="cfoot">
			<span>{foot ?? ''}</span>
			{#if footLink}<a class="link" href={footLink.href}>{footLink.text}</a>{:else}<span>{footRight}</span>{/if}
		</div>
	{/if}
</section>
