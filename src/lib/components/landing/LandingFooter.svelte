<script lang="ts">
	import { ArrowRight } from 'lucide-svelte';
	import logo from '$lib/assets/CHTM_LOGO-96.webp';
	import gcLogo from '$lib/assets/GC_LOGO-64.webp';
	import { reveal } from './reveal';

	const productLinks = [
		{ href: '#core-features', label: 'Features' },
		{ href: '#request-flow', label: 'How it works' },
		{ href: '#smart-features', label: 'Smart tech' },
		{ href: '#roles', label: 'Roles' }
	];

	function scrollTo(event: MouseEvent, href: string) {
		const el = document.querySelector(href);
		if (!el) return;
		event.preventDefault();
		window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'smooth' });
	}
</script>

<section class="cta">
	<div class="wrap">
		<div class="cta-box" use:reveal>
			<h2>Ready for your next lab class?</h2>
			<p>Sign in to request equipment, check your request status, or manage the lab.</p>
			<div class="ctas">
				<a href="/auth/login" class="btn btn-primary">Sign in <ArrowRight class="i" /></a>
			</div>
		</div>
	</div>
</section>

<footer>
	<div class="wrap">
		<div class="foot">
			<div>
				<a href="/" class="brand">
					<img src={logo} alt="" width="34" height="34" loading="lazy" decoding="async" />
					<span>CHTM Cooks<small>Culinary Operations &amp; Organizational Kitchen System</small></span>
				</a>
				<p>The laboratory equipment system of the College of Hospitality and Tourism Management, Gordon College.</p>
			</div>
			<div>
				<h5>Product</h5>
				<ul>
					{#each productLinks as link (link.href)}
						<li><a href={link.href} onclick={(e) => scrollTo(e, link.href)}>{link.label}</a></li>
					{/each}
				</ul>
			</div>
			<div>
				<h5>Legal</h5>
				<ul>
					<li><a href="/privacy">Privacy Policy</a></li>
					<li><a href="/terms">Terms &amp; Conditions</a></li>
					<li><a href="/legal-guide">Legal guide</a></li>
				</ul>
			</div>
			<div>
				<h5>Account</h5>
				<ul>
					<li><a href="/auth/login">Sign in</a></li>
					<li><a href="/auth/forgot-password">Forgot password</a></li>
				</ul>
			</div>
		</div>
		<div class="foot-bottom">
			<span>© {new Date().getFullYear()} CHTM Cooks · College of Hospitality &amp; Tourism Management</span>
			<span class="gc">
				<img src={gcLogo} alt="" width="28" height="28" loading="lazy" decoding="async" />Gordon College, Olongapo City
			</span>
		</div>
	</div>
</footer>
