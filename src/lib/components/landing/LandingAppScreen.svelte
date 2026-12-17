<!--
  The landing page's product screen: the student's "Request equipment" page as
  the app really draws it. The menu comes from the shell's own NAV config, the
  page body is the real RequestTracker with the app's own CSS, and the request
  is sample data run through the real tracker builder (no real students).
  The screen is drawn at the app's true size and scaled down to fit, in the
  layout the app uses at this screen size: sidebar (1024px+), icon rail
  (600–1023px) or the phone bar (under 600px).
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { Moon, Bell, ChevronDown, ChevronsLeft, CalendarDays, Lock, MoreHorizontal } from 'lucide-svelte';
	import '$lib/styles/redesign.css';
	import '$lib/components/student/request/request.css';
	import RequestTracker from '$lib/components/student/request/RequestTracker.svelte';
	import { NAV } from '$lib/components/shell/navConfig';
	import logo from '$lib/assets/CHTM_LOGO-96.webp';
	import { sampleTrackerView, SAMPLE_STUDENT, SAMPLE_NOW } from './appSample';

	const nav = NAV.student;
	const view = sampleTrackerView();
	const here = '/student/request';
	const noop = () => {};

	const dateTime = SAMPLE_NOW().toLocaleString('en-US', {
		weekday: 'long',
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		hour12: true,
		timeZone: 'Asia/Manila'
	});

	/** The app's own width at each layout; the frame scales it to fit. */
	const STAGE = { desk: 1360, tab: 1000, phone: 390 } as const;
	const HEIGHT = { desk: 820, tab: 860, phone: 700 } as const;

	let mode = $state<keyof typeof STAGE>('desk');
	let frameWidth = $state(1080);
	const scale = $derived(frameWidth / STAGE[mode]);

	let frame: HTMLDivElement;

	onMount(() => {
		const tab = matchMedia('(min-width: 600px) and (max-width: 1023px)');
		const phone = matchMedia('(max-width: 599px)');
		const pick = () => (mode = phone.matches ? 'phone' : tab.matches ? 'tab' : 'desk');
		pick();
		tab.addEventListener('change', pick);
		phone.addEventListener('change', pick);
		const ro = new ResizeObserver(([e]) => (frameWidth = e.contentRect.width));
		ro.observe(frame);
		return () => {
			tab.removeEventListener('change', pick);
			phone.removeEventListener('change', pick);
			ro.disconnect();
		};
	});
</script>

<div class="device m-{mode}" aria-hidden="true">
	{#if mode !== 'phone'}
		<div class="bar">
			<div class="dots"><i></i><i></i><i></i></div>
			<div class="url"><Lock size={11} strokeWidth={2.25} />chtm-cooks.net{here}</div>
		</div>
	{/if}
	<div class="frame" bind:this={frame} style="height:{Math.round(HEIGHT[mode] * scale)}px">
		<div class="stage" inert style="width:{STAGE[mode]}px;height:{HEIGHT[mode]}px;transform:scale({scale})">
			{#if mode !== 'phone'}
				<aside class="rd sb" class:rail={mode === 'tab'}>
					<div class="brand">
						<span class="logo"><img src={logo} alt="" width="28" height="28" /></span>
						<div class="lbl"><b>{nav.title}</b><small>{nav.subtitle}</small></div>
						<span class="fold"><ChevronsLeft size={18} strokeWidth={2.25} /></span>
					</div>
					<nav>
						{#each nav.groups as group (group.title)}
							<p class="grp lbl">{group.title}</p>
							{#each group.items as item (item.href)}
								{@const Icon = item.icon}
								{@const on = item.href === here}
								<span class="lk" class:on>
									<Icon size={20} strokeWidth={on ? 2.25 : 1.9} />
									<span class="lbl">{item.name}</span>
								</span>
							{/each}
						{/each}
					</nav>
				</aside>
			{/if}

			<div class="main">
				<header class="rd tb">
					{#if mode === 'phone'}
						<span class="mlogo"><img src={logo} alt="" width="22" height="22" /></span>
						<b class="ptitle">Request equipment</b>
					{:else}
						<span class="when"><CalendarDays size={15} strokeWidth={1.75} />{dateTime}</span>
					{/if}
					<div class="right">
						<span class="ib"><Moon size={18} strokeWidth={1.75} /></span>
						<span class="ib"><Bell size={18} strokeWidth={1.75} /><span class="bd">1</span></span>
						{#if mode !== 'phone'}<span class="vsep"></span>{/if}
						<span class="me">
							<span class="av">{SAMPLE_STUDENT.first[0]}{SAMPLE_STUDENT.last[0]}</span>
							{#if mode !== 'phone'}
								<span class="nm">{SAMPLE_STUDENT.first} {SAMPLE_STUDENT.last}</span>
								<ChevronDown size={14} strokeWidth={2} />
							{/if}
						</span>
					</div>
				</header>

				<div class="page">
					<div class="rd rqp">
						<RequestTracker
							{view}
							onCancel={noop}
							onAppeal={noop}
							onStartNew={noop}
							onShowQr={noop}
							onReplaceHelp={noop}
						/>
					</div>
				</div>

				{#if mode === 'phone'}
					<nav class="rd bn">
						{#each nav.bar as item (item.name)}
							{@const Icon = item.icon}
							{@const on = item.href === here}
							<span class="it" class:mid={item.mid} class:on>
								<span class="bi"><Icon size={item.mid ? 23 : 21} strokeWidth={on || item.mid ? 2.25 : 1.9} /></span>
								<span class="t">{item.name}</span>
							</span>
						{/each}
						<span class="it">
							<span class="bi"><MoreHorizontal size={21} strokeWidth={1.9} /></span>
							<span class="t">More</span>
						</span>
					</nav>
				{/if}
			</div>
		</div>
	</div>
</div>

<style>
	/* ── the device around the screen ── */
	.device {
		background: #fff;
		border: 1px solid #e5e7eb;
		border-radius: 16px 16px 0 0;
		box-shadow:
			0 30px 80px -30px rgba(15, 23, 42, 0.35),
			0 12px 30px -18px rgba(157, 23, 77, 0.25);
		overflow: hidden;
		text-align: left;
	}
	.device.m-phone {
		max-width: 360px;
		margin: 0 auto;
		border: 8px solid #111827;
		border-bottom: 0;
		border-radius: 40px 40px 0 0;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 14px;
		height: 40px;
		padding: 0 14px;
		border-bottom: 1px solid #e5e7eb;
		background: #f8fafc;
	}
	.dots {
		display: flex;
		gap: 6px;
	}
	.dots i {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: #e2e8f0;
		display: block;
	}
	.url {
		flex: 1;
		max-width: 360px;
		margin: 0 auto;
		height: 24px;
		border-radius: 6px;
		background: #fff;
		border: 1px solid #e5e7eb;
		font-size: 12px;
		color: #64748b;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
	}
	.url :global(svg) {
		color: #059669;
	}
	.frame {
		position: relative;
		overflow: hidden;
	}
	.stage {
		position: absolute;
		top: 0;
		left: 0;
		transform-origin: 0 0;
		display: flex;
		background: #fff;
		pointer-events: none;
		user-select: none;
	}

	/* ── sidebar: AppSidebar's look, drawn in place ── */
	.sb {
		width: 288px;
		flex-shrink: 0;
		display: flex;
		flex-direction: column;
		background: var(--card);
		border-right: 1px solid var(--line);
	}
	.brand {
		height: 64px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 0 14px 0 18px;
		border-bottom: 1px solid var(--line);
	}
	.logo {
		width: 40px;
		height: 40px;
		flex-shrink: 0;
		border-radius: 10px;
		background: #fff;
		box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12);
		display: grid;
		place-items: center;
	}
	.brand .lbl {
		min-width: 0;
		flex: 1;
	}
	.brand b {
		display: block;
		font-size: 17px;
		line-height: 1.2;
		color: var(--text);
		white-space: nowrap;
	}
	.brand small {
		display: block;
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.fold {
		width: 34px;
		height: 34px;
		color: var(--muted);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	nav:not(.bn) {
		flex: 1;
		padding: 14px 12px;
	}
	.grp {
		margin: 0 0 6px;
		padding: 0 12px;
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.lk {
		position: relative;
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 42px;
		padding: 0 12px;
		margin-bottom: 2px;
		border-radius: 10px;
		color: var(--text2);
		font-size: 14px;
		font-weight: 500;
		white-space: nowrap;
	}
	.lk :global(svg) {
		flex-shrink: 0;
		color: var(--muted);
	}
	.lk.on {
		background: var(--sel);
		color: var(--pink);
		font-weight: 600;
	}
	.lk.on :global(svg) {
		color: var(--pink);
	}
	.lk.on::before {
		content: '';
		position: absolute;
		left: -12px;
		top: 9px;
		bottom: 9px;
		width: 3px;
		border-radius: 0 3px 3px 0;
		background: var(--pink);
	}
	/* tablet: icon rail */
	.sb.rail {
		width: 76px;
	}
	.rail .lbl,
	.rail .grp,
	.rail .fold {
		display: none;
	}
	.rail .brand {
		justify-content: center;
		padding: 0;
	}
	.rail nav {
		padding: 12px 10px;
	}
	.rail .lk {
		justify-content: center;
		padding: 0;
		min-height: 46px;
	}
	.rail .lk.on::before {
		left: -10px;
	}

	/* ── top bar: AppTopNav's look ── */
	.main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		position: relative;
	}
	.tb {
		height: 64px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 24px 0 28px;
		background: var(--card);
		border-bottom: 1px solid var(--line);
	}
	.when {
		display: flex;
		align-items: center;
		gap: 7px;
		color: var(--muted);
		font-size: 13.5px;
		white-space: nowrap;
	}
	.right {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 2px;
	}
	.ib {
		position: relative;
		width: 40px;
		height: 40px;
		border-radius: 10px;
		color: var(--text2);
		display: grid;
		place-items: center;
	}
	.bd {
		position: absolute;
		top: 3px;
		right: 3px;
		min-width: 18px;
		height: 18px;
		padding: 0 4px;
		border-radius: 9px;
		background: var(--pink);
		color: #fff;
		font-size: 10.5px;
		font-weight: 700;
		display: grid;
		place-items: center;
		box-shadow: 0 0 0 2px var(--card);
	}
	.vsep {
		width: 1px;
		height: 26px;
		background: var(--line);
		margin: 0 8px;
	}
	.me {
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 4px 8px 4px 4px;
		color: var(--text);
		font-size: 13.5px;
		font-weight: 500;
	}
	.av {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--sel);
		color: var(--pink);
		border: 2px solid color-mix(in srgb, var(--pink) 30%, transparent);
		font-size: 12px;
		font-weight: 700;
	}
	.mlogo {
		width: 32px;
		height: 32px;
		border-radius: 9px;
		background: #fff;
		box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.ptitle {
		font-size: 17px;
		color: var(--text);
		white-space: nowrap;
	}
	.m-phone .tb {
		padding: 0 8px 0 12px;
		gap: 8px;
	}

	/* ── page area: the shell's padding ── */
	.page {
		flex: 1;
		min-height: 0;
		overflow: hidden;
		padding: 24px 32px;
	}
	.m-tab .page {
		padding: 20px 24px;
	}
	.m-phone .page {
		padding: 20px 16px;
	}

	/* ── phone bottom bar: AppBottomNav's look ── */
	.bn {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		height: 62px;
		background: var(--card);
		border-top: 1px solid var(--line);
	}
	.it {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3px;
		color: var(--muted);
		font-size: 11px;
		font-weight: 600;
	}
	.it.on {
		color: var(--pink);
	}
	.bi {
		width: 46px;
		height: 28px;
		border-radius: 14px;
		display: grid;
		place-items: center;
	}
	.it.on .bi {
		background: var(--sel);
	}
	.it.mid .bi {
		width: 52px;
		height: 52px;
		border-radius: 50%;
		margin-top: -26px;
		background: var(--pink);
		color: #fff;
		border: 4px solid var(--card);
		box-shadow: 0 8px 18px color-mix(in srgb, var(--pink) 40%, transparent);
	}
</style>
