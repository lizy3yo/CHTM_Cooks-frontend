<!--
  Hero, centered: the equipment background, the title and Sign In, then the
  real student screen (LandingAppScreen) rising from the bottom of the first
  view, and a scroll cue to the next section.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { LogIn, ArrowRight, UserCheck, QrCode } from 'lucide-svelte';
	import heroBg640 from '$lib/assets/Equipment/v1/equipment-on-white-640.webp';
	import heroBg1280 from '$lib/assets/Equipment/v1/equipment-on-white-1280.webp';
	import heroBg1920 from '$lib/assets/Equipment/v1/equipment-on-white-1920.webp';
	import gcLogo from '$lib/assets/GC_LOGO-64.webp';
	import LandingAppScreen from './LandingAppScreen.svelte';

	interface Props {
		/** The section the scroll cue goes to. */
		next?: string;
	}
	let { next = 'core-features' }: Props = $props();

	const heroBgSrcset = `${heroBg640} 640w, ${heroBg1280} 1280w, ${heroBg1920} 1920w`;
	const heroBgSizes = '(max-aspect-ratio: 16/9) 177.78vh, 100vw';

	let scrolled = $state(false);

	function go(id: string) {
		document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	onMount(() => {
		const onScroll = () => (scrolled = window.scrollY > 40);
		onScroll();
		window.addEventListener('scroll', onScroll, { passive: true });
		return () => window.removeEventListener('scroll', onScroll);
	});
</script>

<section id="home" class="hero">
	<div class="hero-bg" aria-hidden="true">
		<div class="grad"></div>
		<img
			src={heroBg1920}
			srcset={heroBgSrcset}
			sizes={heroBgSizes}
			width="1920"
			height="1080"
			alt=""
			draggable="false"
			loading="eager"
			decoding="async"
			fetchpriority="high"
		/>
	</div>

	<div class="hero-in">
		<span class="chip up"><img src={gcLogo} alt="" width="20" height="20" decoding="async" />Gordon College</span>
		<h1 class="h1 up d1">CHTM <span>Cooks</span></h1>
		<p class="tagline up d2">Culinary Operations and Organizational Kitchen System</p>
		<p class="desc up d3">
			Request lab equipment, get your instructor's approval and claim it at the lab desk with one QR
			scan.
		</p>
		<div class="ctas up d4">
			<a class="btn-p" href="/auth/login"><LogIn size={18} />Sign In</a>
			<a class="link-arrow" href="#request-flow" onclick={(e) => { e.preventDefault(); go('request-flow'); }}>
				How it works <ArrowRight size={16} />
			</a>
		</div>

		<div class="shot">
			<div class="float f1" aria-hidden="true">
				<span class="ico" style="background:#ecfdf5;color:#047857"><UserCheck size={17} /></span>
				<span><b>Request approved</b><small>Ana Reyes approved your request for HM 101.</small></span>
			</div>
			<div class="float f2" aria-hidden="true">
				<span class="ico" style="background:#eef2ff;color:#4f46e5"><QrCode size={17} /></span>
				<span><b>Ready for pickup</b><small>Show your QR code at the lab desk.</small></span>
			</div>
			<LandingAppScreen />
		</div>
	</div>

	<button type="button" class="cue" class:gone={scrolled} onclick={() => go(next)} aria-label="Scroll to the next section">
		<span class="mouse"></span>Scroll
	</button>
</section>

<style>
	.hero {
		position: relative;
		overflow: hidden;
		font-family: Inter, system-ui, sans-serif;
		color: #1a0a12;
	}
	.hero-bg {
		position: absolute;
		inset: 0;
		z-index: 0;
	}
	.grad {
		position: absolute;
		inset: 0;
		z-index: 1;
		background: linear-gradient(
			to bottom,
			rgba(255, 255, 255, 0) 0%,
			rgba(255, 255, 255, 0) 15%,
			rgba(253, 232, 240, 0.35) 55%,
			rgba(251, 182, 205, 0.65) 100%
		);
	}
	.hero-bg img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: center top;
		opacity: 0.55;
	}
	.hero-in {
		position: relative;
		z-index: 10;
		max-width: 1280px;
		margin: 0 auto;
		padding: 148px 24px 0;
		text-align: center;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #c2185b;
		background: rgba(255, 255, 255, 0.82);
		border: 1px solid rgba(194, 24, 91, 0.2);
		backdrop-filter: blur(10px);
		padding: 6px 16px;
		border-radius: 999px;
	}
	.h1 {
		margin: 24px 0 0;
		font-size: clamp(48px, 6.6vw, 86px);
		font-weight: 900;
		letter-spacing: -0.04em;
		line-height: 1;
		color: #1a0a12;
	}
	.h1 span {
		background: linear-gradient(135deg, #e91e63, #ad1457);
		-webkit-background-clip: text;
		background-clip: text;
		-webkit-text-fill-color: transparent;
	}
	.tagline {
		margin: 18px 0 0;
		font-size: clamp(16px, 1.7vw, 19px);
		font-weight: 500;
		color: #6b3a52;
	}
	.desc {
		max-width: 560px;
		margin: 14px auto 0;
		font-size: 16.5px;
		line-height: 1.7;
		color: #6b5560;
	}
	.ctas {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 14px;
		margin-top: 32px;
		flex-wrap: wrap;
	}
	.btn-p {
		display: inline-flex;
		align-items: center;
		gap: 9px;
		height: 54px;
		padding: 0 30px;
		background: linear-gradient(135deg, #e91e63, #c2185b);
		color: #fff;
		font-weight: 700;
		font-size: 15.5px;
		border-radius: 14px;
		box-shadow: 0 4px 20px rgba(233, 30, 99, 0.35);
		text-decoration: none;
		transition: transform 0.25s, box-shadow 0.25s;
		white-space: nowrap;
	}
	.btn-p:hover {
		transform: translateY(-2px);
		box-shadow: 0 8px 32px rgba(233, 30, 99, 0.45);
	}
	.link-arrow {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 54px;
		padding: 0 6px;
		font-weight: 600;
		font-size: 15px;
		color: #9d174d;
		text-decoration: none;
		white-space: nowrap;
	}
	.link-arrow :global(svg) {
		transition: transform 0.2s;
	}
	.link-arrow:hover :global(svg) {
		transform: translateX(3px);
	}

	/* the screen */
	.shot {
		position: relative;
		max-width: 1080px;
		margin: 60px auto 0;
		animation: shot-in 1s cubic-bezier(0.2, 0.7, 0.2, 1) 0.2s both;
	}
	.float {
		position: absolute;
		z-index: 3;
		display: flex;
		gap: 12px;
		align-items: flex-start;
		width: 268px;
		padding: 14px;
		background: #fff;
		border: 1px solid #e5e7eb;
		border-radius: 14px;
		box-shadow: 0 24px 48px -16px rgba(15, 23, 42, 0.28);
		text-align: left;
		animation: floaty 6s ease-in-out infinite;
	}
	.float .ico {
		width: 34px;
		height: 34px;
		border-radius: 10px;
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.float b {
		display: block;
		font-size: 13px;
	}
	.float small {
		display: block;
		color: #64748b;
		font-size: 12px;
		line-height: 1.4;
	}
	.f1 {
		left: -48px;
		top: 300px;
	}
	.f2 {
		right: -52px;
		top: 560px;
		animation-delay: -3s;
	}
	/* the screen fades into the page; the cards stay on top */
	.shot::after {
		content: '';
		position: absolute;
		left: calc(50% - 50vw);
		right: calc(50% - 50vw);
		bottom: 0;
		height: 180px;
		z-index: 2;
		background: linear-gradient(rgba(255, 255, 255, 0), #fff);
		pointer-events: none;
	}

	/* scroll cue, pinned to the bottom of the first view */
	.cue {
		position: absolute;
		left: 50%;
		top: calc(100svh - 76px);
		transform: translateX(-50%);
		z-index: 20;
		display: inline-flex;
		align-items: center;
		gap: 10px;
		padding: 8px 16px 8px 10px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.82);
		border: 1px solid rgba(194, 24, 91, 0.16);
		backdrop-filter: blur(12px);
		box-shadow: 0 10px 28px -12px rgba(157, 23, 77, 0.35);
		font: 600 12px/1 Inter, system-ui, sans-serif;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: #9d174d;
		cursor: pointer;
		transition: opacity 0.3s, transform 0.3s;
	}
	.cue:hover {
		transform: translateX(-50%) translateY(-2px);
	}
	.cue.gone {
		opacity: 0;
		pointer-events: none;
		transform: translateX(-50%) translateY(8px);
	}
	.mouse {
		position: relative;
		width: 20px;
		height: 30px;
		flex-shrink: 0;
		border: 2px solid rgba(157, 23, 77, 0.45);
		border-radius: 11px;
	}
	.mouse::after {
		content: '';
		position: absolute;
		left: 50%;
		top: 6px;
		width: 3px;
		height: 6px;
		margin-left: -1.5px;
		border-radius: 2px;
		background: #db2777;
		animation: wheel 1.8s ease-in-out infinite;
	}

	.up {
		animation: up 0.8s cubic-bezier(0.2, 0.7, 0.2, 1) both;
	}
	.d1 {
		animation-delay: 0.06s;
	}
	.d2 {
		animation-delay: 0.12s;
	}
	.d3 {
		animation-delay: 0.18s;
	}
	.d4 {
		animation-delay: 0.24s;
	}
	@keyframes up {
		from {
			opacity: 0;
			transform: translateY(16px);
		}
	}
	@keyframes shot-in {
		from {
			opacity: 0;
			transform: translateY(28px);
		}
	}
	@keyframes floaty {
		50% {
			transform: translateY(-8px);
		}
	}
	@keyframes wheel {
		0% {
			opacity: 0;
			transform: translateY(-2px);
		}
		30% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			transform: translateY(8px);
		}
	}

	@media (max-width: 1180px) {
		.float {
			display: none;
		}
	}
	@media (max-width: 560px) {
		.hero-in {
			padding-top: 104px;
		}
		.btn-p {
			width: 100%;
			justify-content: center;
		}
		.shot {
			margin-top: 44px;
		}
		.shot::after {
			height: 70px;
		}
	}
	@media (max-height: 640px) {
		.cue {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.up,
		.shot,
		.float,
		.mouse::after {
			animation: none;
		}
	}
</style>
