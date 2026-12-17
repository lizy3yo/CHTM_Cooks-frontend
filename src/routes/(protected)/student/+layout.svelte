<script lang="ts">
	import { onMount } from 'svelte';
	import { requestCartStore } from '$lib/stores/requestCart';
	import AppShell from '$lib/components/shell/AppShell.svelte';
	import ToastContainer from '$lib/components/ui/ToastContainer.svelte';
	import ConfirmDialogContainer from '$lib/components/ui/ConfirmDialogContainer.svelte';
	import OnboardingController from '$lib/components/onboarding/OnboardingController.svelte';
	import { authStore } from '$lib/stores/auth';
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	onMount(() => {
		// Initialize the request list eagerly so its count shows in the menu on
		// every student page, not just the catalog and request pages.
		void requestCartStore.init();

		// Refresh user data (including profilePhotoUrl) so the avatar in the
		// top bar is always up-to-date without requiring a profile page visit.
		void authStore.verifySession();
	});
</script>

<AppShell role="student">
	{@render children()}
</AppShell>

<ToastContainer />
<ConfirmDialogContainer />
<OnboardingController role="student" />
