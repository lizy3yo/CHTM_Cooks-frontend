<script lang="ts">
	import { goto } from '$app/navigation';
	import { isAuthenticated, user, isLoading } from '$lib/stores/auth';
	import LandingNav from '$lib/components/landing/LandingNav.svelte';
	import LandingHero from '$lib/components/landing/LandingHero.svelte';
	import LandingFacts from '$lib/components/landing/LandingFacts.svelte';
	import LandingFeatures from '$lib/components/landing/LandingFeatures.svelte';
	import LandingFlow from '$lib/components/landing/LandingFlow.svelte';
	import LandingSmartTech from '$lib/components/landing/LandingSmartTech.svelte';
	import LandingRoles from '$lib/components/landing/LandingRoles.svelte';
	import LandingFaq from '$lib/components/landing/LandingFaq.svelte';
	import LandingFooter from '$lib/components/landing/LandingFooter.svelte';
	import '$lib/components/landing/landing.css';

	// Non-render-blocking stylesheet (print media until loaded). Constant markup, no user input.
	const INTER_STYLESHEET =
		'<link rel="stylesheet" media="print" onload="this.media=\'all\'" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" />' +
		'<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" /></noscript>';

	let authCheckComplete = $state(false);

	// The landing page is public, so it renders immediately and never waits on
	// the session check. Signed-in visitors are redirected once it resolves.
	$effect(() => {
		if (!$isLoading && !authCheckComplete) {
			authCheckComplete = true;
			if ($isAuthenticated && $user) {
				const routes: Record<string, string> = {
					student: '/student/dashboard',
					instructor: '/instructor/dashboard',
					custodian: '/custodian/dashboard',
					superadmin: '/superadmin/dashboard',
					admin: '/admin/dashboard'
				};
				goto(routes[$user.role] || '/auth/login', { replaceState: true });
			}
		}
	});
</script>

<svelte:head>
	<title>CHTM Cooks · Student Guide</title>
	<meta
		name="description"
		content="CHTM Cooks runs lab equipment borrowing for the Gordon College CHTM culinary labs: request online, instructor approval, QR pickup and checked returns."
	/>
	<!-- Google Fonts origins are already preconnected in app.html -->
	<!-- Inter: preloaded, then applied without blocking first paint (font-display: swap) -->
	<link
		rel="preload"
		href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap"
		as="style"
	/>
	<!-- Static markup so the onload swap also works before hydration -->
	{@html INTER_STYLESHEET}
</svelte:head>

<div class="page-root">
	<LandingNav />
	<LandingHero />

	<div class="lp-body">
		<LandingFacts />
		<LandingFeatures />
		<LandingFlow />
		<LandingSmartTech />
		<LandingRoles />
		<LandingFaq />
		<LandingFooter />
	</div>
</div>

<style>
	:global(body) {
		margin: 0;
		font-family: 'Inter', system-ui, sans-serif;
	}

	.page-root {
		background: #fff;
		min-height: 100vh;
	}
</style>
