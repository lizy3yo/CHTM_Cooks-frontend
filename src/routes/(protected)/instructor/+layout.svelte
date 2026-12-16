<script lang="ts">
	import { onMount } from 'svelte';
	import InstructorSidebar from '$lib/components/instructor/InstructorSidebar.svelte';
	import InstructorTopNav from '$lib/components/instructor/InstructorTopNav.svelte';
	import InstructorBottomNav from '$lib/components/instructor/InstructorBottomNav.svelte';
	import ToastContainer from '$lib/components/ui/ToastContainer.svelte';
	import ConfirmDialogContainer from '$lib/components/ui/ConfirmDialogContainer.svelte';
	import OnboardingController from '$lib/components/onboarding/OnboardingController.svelte';
	import { sidebarCollapsed } from '$lib/stores/instructor';
	import { authStore } from '$lib/stores/auth';
	import type { Snippet } from 'svelte';
	
	interface Props {
		children: Snippet;
	}
	
	let { children }: Props = $props();

	onMount(() => {
		// Refresh user data (including profilePhotoUrl) so the avatar in the
		// top nav is always up-to-date without requiring a profile page visit.
		void authStore.verifySession();
	});
</script>

<div class="flex min-h-screen overflow-x-hidden bg-white">
	<InstructorSidebar />

	<!-- Main Content -->
	<main class="min-w-0 flex-1 bg-white transition-all duration-300 {$sidebarCollapsed ? 'lg:ml-20' : 'lg:ml-72'}">
		<div class="mx-auto max-w-[1600px] px-4 pt-5 lg:pt-6 pb-24 sm:px-6 lg:pb-6 lg:px-8">
			{@render children()}
		</div>
	</main>
</div>

<InstructorTopNav />
<InstructorBottomNav />
<ToastContainer />
<ConfirmDialogContainer />
<OnboardingController role="instructor" />
