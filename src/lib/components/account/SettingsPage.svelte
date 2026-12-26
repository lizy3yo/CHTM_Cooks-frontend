<!--
  SettingsPage
  One Settings page for every role (catalog-settings-preview.html): a section
  menu (a row of buttons on phones), theme cards with small app previews,
  text size with a live sample, the AI assistant, and the policies in a side
  panel. Changes apply at once, so there is no save button. Roles without a
  Help page get the guided tour here. The superadmin also gets sample data and
  reset (SampleDataCard).
-->
<script lang="ts">
	import '$lib/styles/redesign.css';
	import { userSettingsStore } from '$lib/stores/userSettings';
	import { toastStore } from '$lib/stores/toast';
	import { confirmStore } from '$lib/stores/confirm';
	import { user } from '$lib/stores/auth';
	import { requestTour, resetOnboarding, type OnboardingRole } from '$lib/stores/onboarding';
	import { RotateCcw, PlayCircle, Palette, Type, Bot, ShieldCheck, FileText, Check, Compass, Database } from 'lucide-svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import PolicyText from './PolicyText.svelte';
	import SampleDataCard from './SampleDataCard.svelte';
	import type { AccountRole } from './accountRoles';

	let { role }: { role: AccountRole } = $props();

	let settings = $state($userSettingsStore);
	userSettingsStore.subscribe((value) => {
		settings = value;
	});

	/** Help pages carry the tour for custodians, instructors and students. */
	const tourHere = $derived(role === 'admin');
	/** Superadmins share the admin pages, so this goes by the account itself. */
	const dataHere = $derived($user?.role === 'superadmin');
	const policyDate = $derived(role === 'student' ? 'May 2026' : 'February 2026');
	const termsTitle = $derived(role === 'student' ? 'Terms and conditions' : 'Student terms and conditions');

	type Section = 'appearance' | 'text' | 'assistant' | 'tour' | 'policies' | 'data';
	const sections = $derived(
		[
			{ id: 'appearance' as Section, label: 'Appearance', icon: Palette },
			{ id: 'text' as Section, label: 'Text size', icon: Type },
			{ id: 'assistant' as Section, label: 'AI assistant', icon: Bot },
			...(tourHere ? [{ id: 'tour' as Section, label: 'Guided tour', icon: Compass }] : []),
			{ id: 'policies' as Section, label: 'Policies', icon: ShieldCheck },
			...(dataHere ? [{ id: 'data' as Section, label: 'Sample data and reset', icon: Database }] : [])
		]
	);
	let current = $state<Section>('appearance');
	let policy = $state<'privacy' | 'terms' | null>(null);

	function goTo(id: Section) {
		current = id;
		document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function setTheme(dark: boolean) {
		if (settings.darkMode === dark) return;
		userSettingsStore.updateSetting('darkMode', dark);
		toastStore.success(dark ? 'Dark mode is on.' : 'Light mode is on.', 'Setting updated');
	}
	function toggleSetting(key: 'highContrast' | 'aiChatbotEnabled') {
		userSettingsStore.updateSetting(key, !settings[key]);
		toastStore.success('Setting updated');
	}
	function updateFontSize(size: 'small' | 'medium' | 'large' | 'extra-large') {
		if (settings.fontSize === size) return;
		userSettingsStore.updateSetting('fontSize', size);
		toastStore.success('Text size updated');
	}
	async function resetSettings() {
		const confirmed = await confirmStore.warning(
			'Put every setting on this page back to how it started?',
			'Reset to default',
			'Reset to default',
			'Keep my settings'
		);
		if (!confirmed) return;
		userSettingsStore.reset();
		toastStore.success('Settings are back to default.', 'Settings reset');
	}
	function resetTour() {
		if (!$user?.id) return;
		resetOnboarding(role as OnboardingRole, $user.id);
		toastStore.success('The welcome tour will show again next time you open your dashboard.', 'Tour reset');
	}
	const SIZES: [typeof settings.fontSize, string, number][] = [
		['small', 'Small', 12],
		['medium', 'Medium', 13.5],
		['large', 'Large', 15.5],
		['extra-large', 'Extra large', 17.5]
	];
	/** The sample shows each size relative to Medium. */
	const SAMPLE_PX: Record<string, number> = { small: 13, medium: 14.5, large: 16.5, 'extra-large': 18.5 };
</script>

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Settings</h1>
			<p class="sub">How the app looks and works for you. Changes save on their own.</p>
		</div>
		<div class="acts"><button type="button" class="btn" onclick={resetSettings}><RotateCcw size={16} />Reset to default</button></div>
	</div>

	<div class="sw">
		<nav class="snav" aria-label="Settings sections">
			{#each sections as s (s.id)}
				{@const Icon = s.icon}
				<button type="button" class:on={current === s.id} aria-current={current === s.id ? 'true' : undefined} onclick={() => goTo(s.id)}><Icon size={17} />{s.label}</button>
			{/each}
		</nav>

		<div class="scol">
			<section class="scard" id="settings-appearance">
				<header>
					<span class="si" style="background:#fdf2f8;color:#db2777"><Palette size={20} /></span>
					<div><h3>Appearance</h3><p>Choose light or dark. Your choice is used on every page.</p></div>
				</header>
				<div class="sbody">
					<div class="themes" role="radiogroup" aria-label="Theme">
						{#each [false, true] as dark (dark)}
							<button type="button" class="theme" class:on={settings.darkMode === dark} role="radio" aria-checked={settings.darkMode === dark} onclick={() => setTheme(dark)}>
								<span class="mock" class:dk={dark} aria-hidden="true">
									<span class="mside"><i class="p"></i><i></i><i></i><i></i></span>
									<span class="mmain"><i class="t"></i><span class="mrow"><i></i><i></i><i></i></span><i></i></span>
								</span>
								<span class="tl">
									<span class="radio"></span>
									<span><b>{dark ? 'Dark' : 'Light'}</b><small>{dark ? 'Easier on the eyes at night' : 'Bright and clear in the lab'}</small></span>
								</span>
							</button>
						{/each}
					</div>
					<div class="setr sep">
						<div>
							<b>High contrast</b><small>Darker text and stronger borders, so everything stands out</small>
							<span class="hcdemo" aria-hidden="true"><span>Border</span><span>Hint text</span></span>
						</div>
						<button type="button" class="tog {settings.highContrast ? 'on' : ''}" role="switch" aria-checked={settings.highContrast} aria-label="High contrast" onclick={() => toggleSetting('highContrast')}></button>
					</div>
				</div>
			</section>

			<section class="scard" id="settings-text">
				<header>
					<span class="si" style="background:#eff6ff;color:#2563eb"><Type size={20} /></span>
					<div><h3>Text size</h3><p>Make all text in the app larger or smaller. The sample shows how it will look.</p></div>
				</header>
				<div class="sbody">
					<div class="seg3" style="--tc:var(--pink)" role="radiogroup" aria-label="Text size">
						{#each SIZES as [value, label, px] (value)}
							<button type="button" role="radio" aria-checked={settings.fontSize === value} class={settings.fontSize === value ? 'on' : ''} onclick={() => updateFontSize(value)}><span style="font-size:{px}px">Aa</span>{label}</button>
						{/each}
					</div>
					<div class="sample" style="font-size:{SAMPLE_PX[settings.fontSize] ?? 14.5}px">
						<div class="sl">Sample</div>
						<div class="sc">
							<span class="sic"><Check size={20} /></span>
							<div><b>REQ-12 is ready for pickup</b><small>Pick it up at the lab desk by 4:00 PM · 3 pieces of equipment</small></div>
							<span class="btn sm primary" aria-hidden="true">Show my QR code</span>
						</div>
					</div>
				</div>
			</section>

			<section class="scard" id="settings-assistant">
				<header>
					<span class="si" style="background:#f5f3ff;color:#7c3aed"><Bot size={20} /></span>
					<div><h3>AI assistant</h3><p>A helper that answers questions about using the app.</p></div>
				</header>
				<div class="sbody">
					<div class="setr">
						<div><b>Show the AI assistant</b><small>The chat button in the bottom-right corner of every page</small></div>
						<button type="button" class="tog {settings.aiChatbotEnabled ? 'on' : ''}" role="switch" aria-checked={settings.aiChatbotEnabled} aria-label="AI assistant" onclick={() => toggleSetting('aiChatbotEnabled')}></button>
					</div>
					<div class="aiprev" class:off={!settings.aiChatbotEnabled}>
						<span class="bub"><Bot size={22} /></span>
						<p>
							{#if settings.aiChatbotEnabled}
								<b>On.</b> Ask things like {role === 'student' ? '“How do I send a request?” or “When is my equipment due?”' : '“How do I check a return?” or “Where are the walk-ins?”'}. It does not change anything for you.
							{:else}
								<b>Off.</b> The chat button is hidden. You can turn it back on here any time.
							{/if}
						</p>
					</div>
				</div>
			</section>

			{#if tourHere}
				<section class="scard" id="settings-tour">
					<header>
						<span class="si" style="background:#fffbeb;color:#b45309"><Compass size={20} /></span>
						<div><h3>Guided tour</h3><p>A page-by-page walk through the app.</p></div>
					</header>
					<div class="sbody">
						<div class="setr wrap">
							<div><b>Welcome tour</b><small>Take the tour again now, or have it show the next time you open your dashboard</small></div>
							<span class="tacts">
								<button type="button" class="btn sm primary" onclick={() => requestTour(role as OnboardingRole)}><PlayCircle size={14} />Take the tour</button>
								<button type="button" class="btn sm" onclick={resetTour}><RotateCcw size={14} />Reset tour</button>
							</span>
						</div>
					</div>
				</section>
			{/if}

			<section class="scard" id="settings-policies">
				<header>
					<span class="si" style="background:#ecfdf5;color:#047857"><ShieldCheck size={20} /></span>
					<div><h3>Policies</h3><p>The rules everyone agrees to when using the lab system.</p></div>
				</header>
				<div class="sbody docs">
					<div class="doc">
						<span class="di"><FileText size={20} /></span>
						<div><b>Privacy policy</b><small>What the app keeps about you and why · Updated {policyDate}</small></div>
						<button type="button" class="btn sm" onclick={() => (policy = 'privacy')}>Read</button>
					</div>
					<div class="doc">
						<span class="di"><FileText size={20} /></span>
						<div><b>{termsTitle}</b><small>Borrowing, returns, late returns and damage · Updated {policyDate}</small></div>
						<button type="button" class="btn sm" onclick={() => (policy = 'terms')}>Read</button>
					</div>
				</div>
			</section>

			{#if dataHere}<SampleDataCard />{/if}
		</div>
	</div>
</div>

<SidePanel open={policy !== null} title={policy === 'terms' ? termsTitle : 'Privacy policy'} tone="green" onclose={() => (policy = null)} label="Policy">
	{#snippet subtitle()}Updated {policyDate}{/snippet}
	{#if policy}
		<div class="polp"><PolicyText kind={policy} updated={policyDate} /></div>
	{/if}
	{#snippet footer()}<button type="button" class="btn" onclick={() => (policy = null)}>Close</button>{/snippet}
</SidePanel>

<style>
	.sw { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 28px; align-items: start; max-width: 1080px; }
	.snav { position: sticky; top: 84px; display: grid; gap: 2px; }
	.snav button { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; border: 0; background: none; color: var(--text2); font-size: 14px; font-weight: 500; cursor: pointer; text-align: left; }
	.snav button:hover { background: var(--soft); }
	.snav button.on { background: var(--sel); color: var(--pink); font-weight: 600; }
	.scol { display: grid; gap: 18px; min-width: 0; }
	.scard { background: var(--card); border: 1px solid var(--line); border-radius: 16px; overflow: hidden; scroll-margin-top: 84px; }
	.scard > header { display: flex; gap: 14px; align-items: flex-start; padding: 18px 22px; border-bottom: 1px solid var(--line); }
	.si { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; flex: none; }
	:global(html.dark) .si { filter: saturate(.9) brightness(.85); }
	.scard h3 { margin: 0; font-size: 16px; font-weight: 700; color: var(--text); }
	.scard header p { margin: 3px 0 0; font-size: 13px; color: var(--muted); }
	.sbody { padding: 18px 22px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 18px; }
	.setr { display: flex; align-items: center; justify-content: space-between; gap: 18px; }
	.setr b { display: block; font-size: 14px; color: var(--text); }
	.setr small { display: block; font-size: 13px; color: var(--muted); margin-top: 2px; }
	.setr.sep { border-top: 1px solid var(--line); padding-top: 18px; }
	.tacts { display: flex; gap: 8px; flex-wrap: wrap; }
	.themes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
	.theme { border: 1px solid var(--line2); border-radius: 14px; padding: 10px; background: var(--card); cursor: pointer; text-align: left; transition: border-color .15s, box-shadow .15s; display: block; }
	.theme:hover { border-color: var(--text2); }
	.theme.on { border-color: var(--pink); box-shadow: 0 0 0 1px var(--pink) inset, 0 6px 18px rgba(219, 39, 119, .12); }
	.mock { height: 118px; border-radius: 10px; overflow: hidden; display: grid; grid-template-columns: 30% 1fr; border: 1px solid rgba(0, 0, 0, .06); background: #f9fafb; }
	.mside { padding: 10px 8px; display: grid; gap: 6px; align-content: start; background: #fff; border-right: 1px solid #e5e7eb; }
	.mmain { padding: 10px; display: grid; gap: 7px; align-content: start; }
	.mrow { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
	.mock i { display: block; border-radius: 4px; }
	.mside i { height: 7px; background: #e5e7eb; }
	.mside i.p { background: #fbcfe8; }
	.mmain > i, .mrow i { height: 30px; border-radius: 6px; background: #fff; border: 1px solid #e5e7eb; }
	.mmain > i.t { height: 9px; width: 55%; background: #d1d5db; border: 0; }
	.mock.dk { background: #0b0f17; border-color: #1f2937; }
	.mock.dk .mside { background: #111827; border-color: #1f2937; }
	.mock.dk .mside i { background: #374151; }
	.mock.dk .mside i.p { background: #9d174d; }
	.mock.dk .mmain > i, .mock.dk .mrow i { background: #111827; border-color: #1f2937; }
	.mock.dk .mmain > i.t { background: #4b5563; }
	.tl { display: flex; align-items: center; gap: 9px; margin-top: 10px; padding: 0 2px; }
	.tl b { display: block; font-size: 14px; color: var(--text); }
	.tl small { display: block; color: var(--muted); font-size: 12.5px; }
	.radio { width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--line2); flex: none; display: grid; place-items: center; }
	.theme.on .radio { border-color: var(--pink); }
	.theme.on .radio::after { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--pink); }
	.hcdemo { display: flex; gap: 8px; margin-top: 10px; }
	.hcdemo span { font-size: 12px; padding: 4px 9px; border-radius: 7px; border: 1px solid var(--line); color: var(--muted); }
	.sample { border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; background: var(--bg); }
	.sl { font-size: 11px; font-weight: 700; letter-spacing: .07em; color: var(--muted); text-transform: uppercase; margin-bottom: 8px; }
	.sc { display: flex; gap: 12px; align-items: center; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; }
	.sic { width: 2.6em; height: 2.6em; border-radius: 10px; background: #ecfdf5; color: #047857; display: grid; place-items: center; flex: none; }
	:global(html.dark) .sic { background: rgba(16, 185, 129, .12); color: #34d399; }
	.sc > div { flex: 1 1 12rem; min-width: 0; }
	.sc b { display: block; color: var(--text); font-size: 1em; }
	.sc small { display: block; color: var(--muted); font-size: .9em; margin-top: 2px; }
	.sc .btn { margin-left: auto; font-size: .9em; pointer-events: none; }
	.aiprev { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-radius: 14px; background: var(--bg); border: 1px solid var(--line); }
	.bub { width: 48px; height: 48px; border-radius: 50%; background: var(--pink); color: #fff; display: grid; place-items: center; box-shadow: 0 6px 16px rgba(219, 39, 119, .35); flex: none; }
	.aiprev.off .bub { background: var(--line2); box-shadow: none; }
	.aiprev p { margin: 0; font-size: 13px; color: var(--muted); line-height: 1.5; }
	.aiprev p b { color: var(--text); }
	.docs { gap: 0; padding-top: 6px; padding-bottom: 6px; }
	.doc { display: flex; align-items: center; gap: 14px; padding: 14px 0; }
	.doc + .doc { border-top: 1px solid var(--line); }
	.di { width: 42px; height: 50px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); display: grid; place-items: center; color: var(--pink); flex: none; }
	.doc b { display: block; font-size: 14px; color: var(--text); }
	.doc small { display: block; font-size: 12.5px; color: var(--muted); margin-top: 2px; }
	.doc .btn { margin-left: auto; }
	.polp { font-size: 14px; line-height: 1.65; color: var(--text2); }
	@media (max-width: 1023px) {
		.sw { grid-template-columns: minmax(0, 1fr); gap: 14px; }
		.snav { top: 64px; z-index: 5; display: flex; overflow-x: auto; gap: 6px; padding: 6px 0; background: var(--bg); scrollbar-width: none; }
		.snav button { flex: none; border: 1px solid var(--line); background: var(--card); padding: 8px 12px; }
		.snav button.on { border-color: var(--pink); }
	}
	@media (max-width: 599px) {
		.themes { gap: 10px; }
		.mock { height: 88px; }
		.setr.wrap { flex-direction: column; align-items: stretch; }
		.scard > header, .sbody { padding-left: 16px; padding-right: 16px; }
		.sc { flex-wrap: wrap; }
		/* Text size: the "Aa" sits above its name so all three fit on a phone. */
		.seg3 { grid-auto-columns: minmax(0, 1fr); }
		.seg3 button { flex-direction: column; gap: 2px; padding: 8px 4px; line-height: 1.2; }
		.seg3 button span { line-height: 1; }
		.sc .btn { margin-left: 0; width: 100%; }
		.doc { flex-wrap: wrap; }
	}
</style>
