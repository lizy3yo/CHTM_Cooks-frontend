<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { authStore, isAuthenticated, isLoading } from '$lib/stores/auth';
	import { loadingStore } from '$lib/stores/loading';
	import { startRealtime, stopRealtime } from '$lib/api/realtime';
	import { startSessionGuard } from '$lib/session/sessionGuard';
	import ToastContainer from '$lib/components/ui/ToastContainer.svelte';
	import ConfirmDialogContainer from '$lib/components/ui/ConfirmDialogContainer.svelte';
	import ForcePasswordChange from '$lib/components/auth/ForcePasswordChange.svelte';
	import DetailsHost from '$lib/components/details/DetailsHost.svelte';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { rememberScroll, restoreScroll } from '$lib/stores/viewMemory.svelte';
	import { installSeed, dropSeed, type PageSeed, type PageSeedLater } from '$lib/ssr/pageSeed';
	import { untrack, type Snippet } from 'svelte';

	interface Props {
		children: Snippet;
		data: { seed?: PageSeed | null; seedLater?: PageSeedLater | null };
	}

	let { children, data }: Props = $props();

	// Data the server rendered this page with: pages draw their first screen
	// from it and their first API reads are answered from it. It describes only
	// this page at load time, so it is dropped on the first in-app navigation.
	installSeed(untrack(() => data.seed), untrack(() => data.seedLater));
	beforeNavigate(({ from }) => {
		dropSeed();
		// Where the page being left was scrolled to, for when the user comes back.
		if (from) rememberScroll(from.url.pathname);
	});
	// Back on a page through a plain link (the sidebar, a breadcrumb): put it
	// back where it was scrolled. Back/forward is restored by SvelteKit itself.
	afterNavigate(({ from, to, type }) => {
		if ((type === 'link' || type === 'goto') && to && from?.url.pathname !== to.url.pathname) {
			restoreScroll(to.url);
		}
	});
	
	// Show loading bar during auth check
	$effect(() => {
		if ($isLoading) {
			loadingStore.start();
		} else {
			loadingStore.stop();
		}
	});
	
	// Keep one realtime connection up for the whole signed-in session. Cached
	// data is marked stale the moment it changes on the server — even for pages
	// that are not open — so going back to a page shows it instantly and current.
	// An account still on its starting password cannot reach the API yet.
	$effect(() => {
		if (!$isAuthenticated || $authStore.user?.mustChangePassword) return;

		startRealtime();
		return () => stopRealtime();
	});

	// Activity signal for the server and the idle sign-out (Security page timeout).
	// Kept from the last response that carried it: profile updates return the
	// user without it.
	let idleMinutes = $state<number | null>(null);
	$effect(() => {
		const value = $authStore.user?.sessionIdleTimeoutMinutes;
		if (value !== undefined) idleMinutes = value;
	});
	$effect(() => {
		if (!$isAuthenticated) return;
		return startSessionGuard(idleMinutes);
	});

	// Simple redirect to login if not authenticated
	$effect(() => {
		if (!$isLoading && !$isAuthenticated) {
			goto(`/auth/login?redirect=${encodeURIComponent($page.url.pathname)}`);
		}
	});

	/** Staff pages use the redesign's font (see redesign.css); student pages keep the app font. */
	const staffUi = $derived(!$page.url.pathname.startsWith('/student'));
</script>

<div class="contents" class:staff-ui={staffUi}>
{#if $isAuthenticated && $authStore.user?.mustChangePassword}
	<!-- An account on its starting password chooses its own before the app loads. -->
	<ForcePasswordChange user={$authStore.user} />
{:else if $isAuthenticated}
	{@render children()}
	<!-- The details panel of whatever is clicked anywhere in the app. -->
	<DetailsHost />
{/if}

<!-- Toast Container - Always rendered for protected routes -->
<ToastContainer />

<!-- Confirmation Dialog Container - Always rendered for protected routes -->
<ConfirmDialogContainer />
</div>
