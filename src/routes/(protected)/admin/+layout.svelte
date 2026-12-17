<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import AppShell from '$lib/components/shell/AppShell.svelte';
	import ToastContainer from '$lib/components/ui/ToastContainer.svelte';
	import ConfirmDialogContainer from '$lib/components/ui/ConfirmDialogContainer.svelte';
	import OnboardingController from '$lib/components/onboarding/OnboardingController.svelte';
	import { authStore, user, isLoading } from '$lib/stores/auth';
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	onMount(() => {
		// Refresh user data (including profilePhotoUrl) so the avatar in the
		// top bar is always up-to-date without requiring a profile page visit.
		void authStore.verifySession();
	});

	// Redirect back if user is not an admin
	$effect(() => {
		if (!$isLoading && $user && $user.role !== 'admin') {
			goto('/');
		}
	});
</script>

{#if $user && $user.role === 'admin'}
<AppShell role="admin">
	{@render children()}
</AppShell>

<ToastContainer />
<ConfirmDialogContainer />
<OnboardingController role="admin" />
{/if}
