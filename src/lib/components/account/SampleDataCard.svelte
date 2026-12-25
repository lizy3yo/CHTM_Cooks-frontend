<!--
  SampleDataCard
  The superadmin's "Sample data and reset" section on the Settings page: a
  switch that adds or removes demo activity, and a reset that clears all
  activity while keeping the catalog, users, classes and settings.
-->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { Database, DatabaseZap, Download, RotateCcw, TriangleAlert, LoaderCircle } from 'lucide-svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import PasswordInput from '$lib/components/ui/PasswordInput.svelte';
	import { toastStore } from '$lib/stores/toast';
	import { formatDateTime } from '$lib/utils/dates';
	import { CONFIDENTIAL_KEY } from '$lib/utils/confidentialStore';
	import {
		getSystemDataStatus,
		turnSampleDataOn,
		turnSampleDataOff,
		getResetPreview,
		resetActivity,
		type ClearedGroup,
		type ResetPreview,
		type SystemDataStatus
	} from '$lib/api/systemData';

	const GROUPS: [ClearedGroup, string][] = [
		['requests', 'Borrow requests and their history'],
		['walkIns', 'Walk-ins'],
		['replacementCases', 'Replacement cases'],
		['donations', 'Donations, except the college’s own deeds'],
		['stockHistory', 'Stock history entries'],
		['stockCounts', 'Physical counts'],
		['monthlyClosings', 'Monthly closings'],
		['supportTickets', 'Support tickets'],
		['notifications', 'Notifications'],
		['carts', 'Saved carts']
	];

	let status = $state<SystemDataStatus | null>(null);
	let loadError = $state('');
	let asking = $state<'on' | 'off' | null>(null);
	let working = $state(false);

	let resetOpen = $state(false);
	let preview = $state<ResetPreview | null>(null);
	let previewError = $state('');
	let word = $state('');
	let password = $state('');
	let resetError = $state('');
	let backup = $state<{ done: number; of: number } | null>(null);

	const canReset = $derived(!!preview && word.trim() === 'RESET' && password !== '' && !working && !backup);
	const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
	const n = (value: number, one: string, many: string) => `${value.toLocaleString()} ${value === 1 ? one : many}`;

	onMount(load);

	async function load() {
		loadError = '';
		try {
			status = await getSystemDataStatus();
		} catch (e) {
			loadError = message(e, 'Could not check the sample data.');
		}
	}

	async function confirmSwitch() {
		const turnOn = asking === 'on';
		working = true;
		try {
			if (turnOn) {
				status = await turnSampleDataOn();
				toastStore.success(`${n(status.counts.requests, 'request', 'requests')} and other records were added.`, 'Sample data is on');
			} else {
				const { itemsToCheck, ...rest } = await turnSampleDataOff();
				status = rest;
				toastStore.success('Only the samples were removed. Real records are still here.', 'Sample data is off');
				if (itemsToCheck.length) {
					toastStore.warning(`Some units were lent out for real from sample stock. Count these: ${itemsToCheck.join(', ')}.`, 'Check the stock');
				}
			}
			asking = null;
		} catch (e) {
			toastStore.error(message(e, 'Nothing was changed.'), turnOn ? 'Sample data was not added' : 'Sample data was not removed');
			await load();
		} finally {
			working = false;
		}
	}

	async function openReset() {
		preview = null;
		previewError = word = password = resetError = '';
		resetOpen = true;
		try {
			preview = await getResetPreview();
		} catch (e) {
			previewError = message(e, 'Could not check what a reset would clear.');
		}
	}

	function closeReset() {
		resetOpen = false;
		password = '';
	}

	async function downloadBackup() {
		if (!preview) return;
		backup = { done: 0, of: preview.backupTables.length };
		try {
			const { downloadSystemBackup } = await import('$lib/utils/systemBackupExcel');
			await downloadSystemBackup(preview.backupTables, (done, of) => (backup = { done, of }));
			toastStore.success('Keep the file somewhere safe. It is a copy to read, not one to load back.', 'Backup downloaded');
		} catch (e) {
			toastStore.error(message(e, 'Try again before you reset.'), 'Backup not downloaded');
		} finally {
			backup = null;
		}
	}

	async function confirmReset() {
		if (!canReset) return;
		working = true;
		resetError = '';
		try {
			status = await resetActivity(password);
			localStorage.removeItem(CONFIDENTIAL_KEY);
			closeReset();
			toastStore.success('The catalog, users, classes and settings are still here.', 'Activity was reset');
		} catch (e) {
			resetError = message(e, 'The reset did not finish. Nothing was changed.');
			password = '';
			await tick();
			document.getElementById('reset-password-error')?.scrollIntoView({ block: 'nearest' });
		} finally {
			working = false;
		}
	}
</script>

<section class="scard" id="settings-data">
	<header>
		<span class="si"><Database size={20} /></span>
		<div><h3>Sample data and reset</h3><p>Fill the app with sample activity for a presentation, or clear all activity to start fresh.</p></div>
	</header>
	<div class="sbody">
		{#if loadError}
			<div class="setr"><small class="err" role="alert">{loadError}</small><button type="button" class="btn sm" onclick={load}>Try again</button></div>
		{:else}
			<div class="setr">
				<div>
					<b>Sample data</b>
					<small>
						{#if !status}
							Checking…
						{:else if status.on}
							On since {formatDateTime(status.loadedAt)}{status.loadedBy ? ` by ${status.loadedBy}` : ''}. Turn it off to remove only the samples.
						{:else}
							Adds six months of requests, walk-ins, replacement cases and donations, with work waiting today for each role
						{/if}
					</small>
				</div>
				<button
					type="button"
					class="tog {status?.on ? 'on' : ''}"
					role="switch"
					aria-checked={status?.on ?? false}
					aria-label="Sample data"
					disabled={!status || working}
					onclick={() => (asking = status?.on ? 'off' : 'on')}
				></button>
			</div>
			{#if status?.on}
				<p class="count">
					{n(status.counts.requests, 'request', 'requests')} · {n(status.counts.walkIns, 'walk-in', 'walk-ins')} · {n(status.counts.cases, 'replacement case', 'replacement cases')} · {n(status.counts.deeds, 'deed of donation', 'deeds of donation')}
				</p>
			{/if}
			{#if status?.hasOlderSamples}
				<p class="count">The app also has older samples that this switch does not control. A reset clears them.</p>
			{/if}
			<div class="setr sep wrap">
				<div>
					<b>Reset activity</b>
					<small>
						Clears all requests, walk-ins, cases and stock history. Keeps the catalog, users, classes and settings.
						{#if status?.resetAt}Last reset {formatDateTime(status.resetAt)}{status.resetBy ? ` by ${status.resetBy}` : ''}.{/if}
					</small>
				</div>
				<button type="button" class="btn sm danger" disabled={!status || working} onclick={openReset}><RotateCcw size={14} />Reset activity</button>
			</div>
		{/if}
	</div>
</section>

<Dialog
	open={asking !== null}
	title={asking === 'off' ? 'Turn off sample data?' : 'Turn on sample data?'}
	size="sm"
	tone={asking === 'off' ? 'amber' : 'pink'}
	busy={working}
	onclose={() => (asking = null)}
>
	{#snippet icon()}<DatabaseZap size={20} />{/snippet}
	{#if asking === 'off'}
		<p class="txt">This removes the samples and anything people did to them, and puts the stock counts back.</p>
		<p class="txt">Real requests stay, including ones placed during the presentation.</p>
	{:else}
		<p class="txt">This adds several hundred requests from the past six months, plus work for the instructor, custodian and student to try today.</p>
		<p class="txt warn"><TriangleAlert size={16} /><span>Samples use the names of real students who have never signed in. One who signs in while this is on would see a sample request as their own. Nobody is emailed when you turn this on.</span></p>
	{/if}
	{#snippet footer()}
		<button type="button" class="btn" disabled={working} onclick={() => (asking = null)}>Cancel</button>
		<button type="button" class="btn primary" disabled={working} onclick={confirmSwitch}>
			{#if working}<LoaderCircle size={15} class="animate-spin" />{asking === 'off' ? 'Removing…' : 'Adding…'}{:else}{asking === 'off' ? 'Turn off' : 'Turn on'}{/if}
		</button>
	{/snippet}
</Dialog>

<Dialog open={resetOpen} title="Reset activity" subtitle="This cannot be undone" tone="red" danger busy={working || !!backup} onclose={closeReset}>
	{#snippet icon()}<TriangleAlert size={20} />{/snippet}
	{#if previewError}
		<p class="txt err" role="alert">{previewError}</p>
		<button type="button" class="btn sm" onclick={openReset}>Try again</button>
	{:else if !preview}
		<p class="txt" role="status">Checking what will be cleared…</p>
	{:else}
		<div>
			<h4>What will be cleared</h4>
			<ul class="list">
				{#each GROUPS as [key, label] (key)}<li><span>{label}</span><b>{preview.cleared[key].toLocaleString()}</b></li>{/each}
				<li><span>Confidential requests</span><small>Saved in each browser</small></li>
			</ul>
		</div>
		<div>
			<h4>Stock counts</h4>
			{#if preview.stock.length}
				<p class="txt">{n(preview.stock.length, 'item goes', 'items go')} back to the count without any borrowing or samples. Your own corrections stay.</p>
				<ul class="list changes">
					{#each preview.stock as s (s.itemId)}<li><span>{s.name}{s.specification ? ` · ${s.specification}` : ''}</span><b>{s.from} → {s.to}</b></li>{/each}
				</ul>
			{:else}
				<p class="txt">No item count changes.</p>
			{/if}
		</div>
		<div>
			<h4>Keep a copy first</h4>
			<p class="txt">An Excel file of the records above, except confidential requests. It is for reading and cannot be loaded back.</p>
			<button type="button" class="btn sm" disabled={!!backup || working} onclick={downloadBackup}>
				<Download size={14} />{backup ? `Preparing ${backup.done} of ${backup.of}…` : 'Download a copy'}
			</button>
		</div>
		<label class="fld full"><span>Type RESET to confirm</span><input type="text" bind:value={word} autocomplete="off" autocapitalize="characters" spellcheck="false" disabled={working} /></label>
		<div class="pw">
			<PasswordInput
				id="reset-password"
				label="Your password"
				bind:value={password}
				error={resetError}
				autocomplete="current-password"
				disabled={working}
			/>
		</div>
	{/if}
	{#snippet footer()}
		<button type="button" class="btn" disabled={working || !!backup} onclick={closeReset}>Cancel</button>
		<button type="button" class="btn danger" disabled={!canReset} onclick={confirmReset}>
			{#if working}<LoaderCircle size={15} class="animate-spin" />Resetting…{:else}Reset activity{/if}
		</button>
	{/snippet}
</Dialog>

<style>
	/* The card matches its neighbours in SettingsPage. */
	.scard { background: var(--card); border: 1px solid var(--line); border-radius: 16px; overflow: hidden; scroll-margin-top: 84px; }
	.scard > header { display: flex; gap: 14px; align-items: flex-start; padding: 18px 22px; border-bottom: 1px solid var(--line); }
	.si { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; flex: none; background: #f3f4f6; color: #4b5563; }
	:global(html.dark) .si { filter: saturate(.9) brightness(.85); }
	h3 { margin: 0; font-size: 16px; font-weight: 700; color: var(--text); }
	.scard header p { margin: 3px 0 0; font-size: 13px; color: var(--muted); }
	.sbody { padding: 18px 22px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 18px; }
	.setr { display: flex; align-items: center; justify-content: space-between; gap: 18px; }
	.setr b { display: block; font-size: 14px; color: var(--text); }
	.setr small { display: block; font-size: 13px; color: var(--muted); margin-top: 2px; }
	.setr.sep { border-top: 1px solid var(--line); padding-top: 18px; }
	.setr .btn, .setr .tog { flex: none; }
	.count { margin: -8px 0 0; font-size: 13px; color: var(--text2); }
	.err, .setr small.err { color: var(--red); }
	h4 { margin: 0 0 6px; font-size: 13px; font-weight: 700; color: var(--text); }
	.txt { margin: 0; font-size: 13.5px; line-height: 1.55; color: var(--text2); }
	.txt + .btn { margin-top: 10px; }
	.warn { display: flex; gap: 10px; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--hover); }
	.warn :global(svg) { flex: none; margin-top: 2px; color: #d97706; }
	.list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 12px; font-size: 13px; }
	.list li { display: flex; justify-content: space-between; gap: 14px; padding: 7px 12px; color: var(--text2); }
	.list li + li { border-top: 1px solid var(--line); }
	.list b { color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
	.list small { color: var(--muted); font-size: 12px; }
	.list.changes { margin-top: 8px; max-height: 190px; overflow-y: auto; }
	@media (max-width: 599px) {
		.setr.wrap { flex-direction: column; align-items: stretch; }
		.scard > header, .sbody { padding-left: 16px; padding-right: 16px; }
	}
</style>
