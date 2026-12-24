<script lang="ts">
	/**
	 * Declared value and deed of donation for one donation record.
	 *
	 * The deed is printed from the record, signed on paper, and the signed copy
	 * (PDF or photo, up to 5 files) is uploaded here, which marks the deed as
	 * signed for every item given under it.
	 */
	import { Printer, Upload, FileCheck, LoaderCircle } from 'lucide-svelte';
	import { donationsAPI, type DonationResponse } from '$lib/api/donations';
	import { uploadInventoryImage } from '$lib/api/inventory';
	import { peso, printDeedOfDonation } from '$lib/utils/deedOfDonation';
	import { toastStore } from '$lib/stores/toast';
	import { MAX_PHOTO_BYTES, MAX_PLAIN_FILE_BYTES } from '$lib/utils/shrinkPhoto';

	interface Props {
		donation: DonationResponse;
		/** Admins view the deed but do not print or upload. */
		readOnly?: boolean;
		onUpdated?: (donation: DonationResponse) => void;
	}

	let { donation, readOnly = false, onUpdated }: Props = $props();

	const MAX_FILES = 5;

	let uploading = $state(false);
	const signed = $derived(donation.deedStatus === 'signed');
	/** Every signed file on the deed; older records hold a single URL. */
	const signedFiles = $derived(
		donation.deed?.files?.length ? donation.deed.files : donation.deedFileUrl ? [donation.deedFileUrl] : []
	);

	function print(): void {
		if (!printDeedOfDonation(donation)) {
			toastStore.error('Allow pop-ups for this site to print the deed.', 'Could not open the deed');
		}
	}

	async function uploadSigned(input: HTMLInputElement): Promise<void> {
		const picked = Array.from(input.files ?? []);
		input.value = '';
		if (picked.length === 0) return;

		if (signedFiles.length + picked.length > MAX_FILES) {
			toastStore.error(`A deed holds up to ${MAX_FILES} files.`, 'Too many files');
			return;
		}
		const tooBig = picked.find((f) => f.size > (f.type.startsWith('image/') ? MAX_PHOTO_BYTES : MAX_PLAIN_FILE_BYTES));
		if (tooBig) {
			toastStore.error(`${tooBig.name} is too large. A PDF can be up to 4 MB and a photo up to 25 MB.`, 'File too large');
			return;
		}

		uploading = true;
		try {
			const urls: string[] = [];
			for (const file of picked) {
				urls.push((await uploadInventoryImage(file, 'deed')).url);
			}
			const updated = await donationsAPI.attachDeed(donation.id, urls);
			onUpdated?.(updated);
			toastStore.success('The signed deed is on file.', 'Deed signed');
		} catch (err) {
			toastStore.error(err instanceof Error ? err.message : 'Try again.', 'Could not upload the signed deed');
		} finally {
			uploading = false;
		}
	}

	function fmtDate(iso: string | null | undefined): string {
		if (!iso) return '';
		return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}
</script>

<!-- Shown inside the donation's side panel (redesign styles). -->
<section>
	<h4>Declared value</h4>
	<dl class="pfacts">
		<div><dt>Value each</dt><dd>{peso(donation.unitCost)}</dd></div>
		<div><dt>Total value</dt><dd>{peso(donation.totalValue)}</dd></div>
	</dl>
	{#if donation.unitCost === null || donation.unitCost === undefined}<p class="pnote">No value was declared for this donation.</p>{/if}
</section>

<section>
	<h4 style="display:flex;justify-content:space-between;align-items:center">Deed of donation <span class="badge {signed ? 't-green' : 't-amber'}">{signed ? `Signed${donation.deedSignedAt ? ` · ${fmtDate(donation.deedSignedAt)}` : ''}` : 'Waiting for signature'}</span></h4>
	<div style="display:flex;flex-wrap:wrap;gap:8px">
		{#if !readOnly}
			<button type="button" class="btn sm" onclick={print}><Printer size={14} />Print deed</button>
			<label class="btn sm {signed ? '' : 'primary'}" style={uploading ? 'pointer-events:none;opacity:.6' : ''}>
				{#if uploading}<LoaderCircle size={14} class="animate-spin" />Uploading…{:else}<Upload size={14} />{signed ? 'Add signed copy' : 'Upload signed copy'}{/if}
				<input type="file" accept="application/pdf,image/*" multiple hidden disabled={uploading} onchange={(e) => uploadSigned(e.currentTarget)} />
			</label>
		{/if}
		{#each signedFiles as url, i (url)}
			<a class="btn sm" href={url} target="_blank" rel="noopener noreferrer"><FileCheck size={14} />View signed deed{signedFiles.length > 1 ? ` ${i + 1}` : ''}</a>
		{/each}
	</div>
	{#if donation.deed?.declaredTotal !== null && donation.deed?.declaredTotal !== undefined}<p class="pnote">Total written on the deed: {peso(donation.deed.declaredTotal)}</p>{/if}
	{#if !readOnly && !signed}<p class="pnote">Print the deed, have it signed, then upload a PDF or photo of the signed page.</p>{/if}
</section>
