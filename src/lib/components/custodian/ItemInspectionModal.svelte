<script lang="ts">
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import { sizeLabel } from '$lib/utils/equipmentDisplay';
	import type { BorrowRequestItem, ItemInspectionInput } from '$lib/api/borrowRequests';
	import { uploadInventoryImage } from '$lib/api/inventory';
	import { Package, Check, Camera, X, LoaderCircle, TriangleAlert, ClipboardCheck } from 'lucide-svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import { untrack } from 'svelte';

	interface Props {
		items: BorrowRequestItem[];
		requestId: string;
		onSubmit: (inspections: ItemInspectionInput[]) => Promise<void>;
		onCancel: () => void;
		studentName?: string;
		leaderName?: string;
		sessionDate?: string;
		/** Banner labels. Defaults describe a student lab session; walk-ins override them. */
		borrowerLabel?: string;
		leaderLabel?: string;
		dateLabel?: string;
	}

	let {
		items,
		requestId,
		onSubmit,
		onCancel,
		studentName = 'N/A',
		leaderName = 'N/A',
		sessionDate,
		borrowerLabel = 'Borrower Student',
		leaderLabel = 'Lab Leader/Instructor',
		dateLabel = 'Lab Session Date'
	}: Props = $props();

	interface ItemInspection {
		itemId: string;
		name: string;
		quantity: number;
		picture?: string | null;
		category: string;
		specification?: string | null;
		goodQty: number;
		damagedQty: number;
		missingQty: number;
		notes: string;
		additionalReturned: number;
		dueDate: string;
		/** Evidence photos of the damage, already uploaded. */
		photos: string[];
		uploading: boolean;
	}

	/** Enough to show the damage from a few angles without bloating the report. */
	const MAX_PHOTOS = 6;

	let inspections = $state<ItemInspection[]>([]);

	$effect(() => {
		const currentItems = items;

		untrack(() => {
			if (inspections.length === 0) {
				inspections = currentItems.map((item) => ({
					itemId: item.itemId,
					name: item.name,
					quantity: item.quantity,
					picture: item.picture ?? null,
					category: item.category ?? '', specification: item.specification ?? null,
					goodQty: item.quantity,
					damagedQty: 0,
					missingQty: 0,
					notes: '',
					additionalReturned: 0,
					dueDate: '',
					photos: [],
					uploading: false
				}));
			} else {
				const updatedInspections = [...inspections];
				for (const item of currentItems) {
					const existing = updatedInspections.find((i) => i.itemId === item.itemId);
					if (!existing) {
						updatedInspections.push({
							itemId: item.itemId,
							name: item.name,
							quantity: item.quantity,
							picture: item.picture ?? null,
							category: item.category ?? '', specification: item.specification ?? null,
							goodQty: item.quantity,
							damagedQty: 0,
							missingQty: 0,
							notes: '',
							additionalReturned: 0,
							dueDate: '',
							photos: [],
							uploading: false
						});
					} else {
						existing.name = item.name;
						if (item.picture) existing.picture = item.picture;
					}
				}
				inspections = updatedInspections;
			}
		});
	});

	let submitting = $state(false);
	let error = $state<string | null>(null);
	let errorEl = $state<HTMLElement | null>(null);
	// The message sits above a long list: bring it into view, or the button seems to do nothing.
	$effect(() => {
		if (error) errorEl?.scrollIntoView({ block: 'center' });
	});

	function handleQuantityChange(itemId: string, field: 'damaged' | 'missing', value: number) {
		const inspection = inspections.find((i) => i.itemId === itemId);
		if (!inspection) return;

		const val = Math.max(0, value);
		if (field === 'damaged') {
			const maxDamaged = inspection.quantity - inspection.missingQty;
			inspection.damagedQty = Math.min(val, maxDamaged);
		} else if (field === 'missing') {
			const maxMissing = inspection.quantity - inspection.damagedQty;
			inspection.missingQty = Math.min(val, maxMissing);
		}

		// Recalculate good quantity
		inspection.goodQty = inspection.quantity - inspection.damagedQty - inspection.missingQty;
	}

	function setAllGood() {
		for (const inspection of inspections) {
			inspection.goodQty = inspection.quantity;
			inspection.damagedQty = 0;
			inspection.missingQty = 0;
			inspection.additionalReturned = 0;
			inspection.notes = '';
			inspection.dueDate = '';
			inspection.photos = [];
		}
	}

	async function addPhotos(inspection: ItemInspection, input: HTMLInputElement) {
		const files = Array.from(input.files ?? []).slice(0, MAX_PHOTOS - inspection.photos.length);
		// Let the same file be picked again after a failed upload.
		input.value = '';
		if (files.length === 0) return;

		error = null;
		inspection.uploading = true;
		try {
			for (const file of files) {
				const uploaded = await uploadInventoryImage(file);
				inspection.photos = [...inspection.photos, uploaded.url];
			}
		} catch (err) {
			error = `Could not upload the photo for "${inspection.name}". ${err instanceof Error ? err.message : 'Try again.'}`;
		} finally {
			inspection.uploading = false;
		}
	}

	function removePhoto(inspection: ItemInspection, url: string) {
		inspection.photos = inspection.photos.filter((p) => p !== url);
	}

	const uploadingPhotos = $derived(inspections.some((i) => i.uploading));

	const hasIssues = $derived(
		inspections.some((i) => i.damagedQty > 0 || i.missingQty > 0)
	);

	const totalExpected = $derived(inspections.reduce((sum, i) => sum + i.quantity, 0));
	const totalGood = $derived(inspections.reduce((sum, i) => sum + i.goodQty, 0));
	const totalDamaged = $derived(inspections.reduce((sum, i) => sum + i.damagedQty, 0));
	const totalMissing = $derived(inspections.reduce((sum, i) => sum + i.missingQty, 0));
	const totalAdditional = $derived(inspections.reduce((sum, i) => sum + i.additionalReturned, 0));

	function getItemIcon(name: string) {
		const normalized = name.toLowerCase();
		if (normalized.includes('knife')) return Package;
		if (normalized.includes('bowl')) return Package;
		if (normalized.includes('scale')) return Package;
		if (normalized.includes('mixer')) return Package;
		if (normalized.includes('processor')) return Package;
		return Package;
	}

	async function handleSubmit() {
		submitting = true;
		error = null;

		try {
			// Validate that due dates are provided for all items that are damaged or missing
			for (const i of inspections) {
				if (i.damagedQty > 0 || i.missingQty > 0) {
					if (!i.dueDate) {
						throw new Error(`Please specify a due date for replacement of "${i.name}".`);
					}
					if (!i.notes.trim()) {
						throw new Error(`Please provide Remarks for damaged/missing "${i.name}".`);
					}
				}
			}

			const payload = inspections.map((i) => {
				const replacementQty = i.damagedQty + i.missingQty;
				let derivedStatus: 'good' | 'damaged' | 'missing' = 'good';
				if (i.missingQty > 0) {
					derivedStatus = 'missing';
				} else if (i.damagedQty > 0) {
					derivedStatus = 'damaged';
				}

				const breakdown = `[Quantities - Good: ${i.goodQty}, Damaged: ${i.damagedQty}, Missing: ${i.missingQty}]`;
				const overReturn = i.additionalReturned > 0 ? ` Over-return: +${i.additionalReturned}` : '';
				const finalNotes = `${breakdown}${overReturn}${i.notes ? ' | Remarks: ' + i.notes : ''}`;

				const baseInspection: ItemInspectionInput = {
					itemId: i.itemId,
					status: derivedStatus,
					notes: finalNotes,
					damagedQuantity: i.damagedQty,
					missingQuantity: i.missingQty,
					additionalReturned: i.additionalReturned || 0,
					...(i.notes.trim() ? { remarks: i.notes.trim() } : {}),
					...(derivedStatus !== 'good' && i.photos.length ? { photos: i.photos } : {}),
					...(derivedStatus !== 'good' && replacementQty > 0 ? { replacementQuantity: replacementQty } : {}),
					...(i.dueDate ? { dueDate: i.dueDate } : {})
				};

				return baseInspection;
			});

			console.log('[ItemInspectionModal] Submitting inspection payload:', payload);
			await onSubmit(payload);
			console.log('[ItemInspectionModal] Inspection submitted successfully');
		} catch (err) {
			console.error('[ItemInspectionModal] Inspection submission failed:', err);
			error = err instanceof Error ? err.message : 'Failed to submit inspection';
			submitting = false;
		}
	}

	// Format display dates
	function formatSessionDate(dateStr?: string) {
		if (!dateStr) return 'N/A';
		try {
			return new Date(dateStr).toLocaleDateString('en-US', {
				month: 'short',
				day: 'numeric',
				year: 'numeric'
			});
		} catch {
			return dateStr;
		}
	}
</script>

<!-- Return inspection, in the redesign's dialog (preview MODALS.return):
     totals as coloured tiles, one row per equipment with Good / Damaged /
     Missing / Extra, and the remarks, replace-by date and photos only for a
     line with a problem. Used by Requests and Walk-ins. -->
<Dialog open size="wide" title="Return inspection" subtitle="{requestId} · {studentName} · check every piece of equipment in one list" tone="green" busy={submitting} onclose={onCancel}>
	{#snippet icon()}<ClipboardCheck size={22} />{/snippet}
	{#snippet context()}
		<div class="mctx-t"><b>{studentName}</b><small>{borrowerLabel}</small></div>
		<dl class="mfacts">
			<div><dt>{leaderLabel}</dt><dd>{leaderName || '—'}</dd></div>
			<div><dt>{dateLabel}</dt><dd>{formatSessionDate(sessionDate)}</dd></div>
		</dl>
	{/snippet}
	<div class="mtiles">
		<div class="mtile" style="--tc:#6b7280"><span><i></i>Borrowed</span><b>{totalExpected}</b></div>
		<div class="mtile" style="--tc:#059669"><span><i></i>Good</span><b>{totalGood}</b></div>
		<div class="mtile" style="--tc:#d97706"><span><i></i>Damaged</span><b>{totalDamaged}</b></div>
		<div class="mtile" style="--tc:#dc2626"><span><i></i>Missing</span><b>{totalMissing}</b></div>
		<div class="mtile" style="--tc:#7c3aed"><span><i></i>Extra</span><b>{totalAdditional}</b></div>
	</div>
	<div style="grid-column:1/-1;display:flex;justify-content:space-between;align-items:center">
		<b>Equipment</b>
		<button type="button" class="btn sm" onclick={setAllGood}><Check size={14} />Mark all good</button>
	</div>
	{#if error}
		<p bind:this={errorEl} role="alert" class="callout" style="grid-column:1/-1;margin:0"><TriangleAlert size={16} /><span>{error}</span></p>
	{/if}
	<div style="grid-column:1/-1">
		{#each inspections as inspection (inspection.itemId)}
			{@const issue = inspection.damagedQty > 0 || inspection.missingQty > 0}
			<div class="insp" class:issue>
				<div class="pickrow">
					<EquipmentPhoto name={inspection.name} picture={inspection.picture} size={40} itemId={inspection.itemId} />
					<div><b>{inspection.name}</b><small>{[sizeLabel(inspection.specification), `${inspection.quantity} borrowed`, inspection.category && inspection.category !== 'All Items' ? inspection.category : ''].filter(Boolean).join(' · ')}</small></div>
					<div class="qty">
						<label class="fld"><span>Good</span><input value={inspection.goodQty} readonly tabindex="-1" aria-label="Good" /></label>
						<label class="fld"><span>Damaged</span><input type="number" min="0" max={inspection.quantity} value={inspection.damagedQty} oninput={(e) => handleQuantityChange(inspection.itemId, 'damaged', Number((e.target as HTMLInputElement).value) || 0)} aria-label="Damaged {inspection.name}" /></label>
						<label class="fld"><span>Missing</span><input type="number" min="0" max={inspection.quantity} value={inspection.missingQty} oninput={(e) => handleQuantityChange(inspection.itemId, 'missing', Number((e.target as HTMLInputElement).value) || 0)} aria-label="Missing {inspection.name}" /></label>
						<label class="fld"><span>Extra</span><input type="number" min="0" bind:value={inspection.additionalReturned} aria-label="Extra pieces of {inspection.name}" /></label>
					</div>
				</div>
				{#if issue}
					<div class="insp-more">
						<label class="fld full"><span>What happened <em>*</em></span><textarea rows="2" bind:value={inspection.notes} placeholder="e.g. Handle cracked, one piece not returned"></textarea></label>
						<label class="fld"><span>Replace by <em>*</em></span><input type="date" bind:value={inspection.dueDate} /><small>The student brings a replacement by this day.</small></label>
						<div class="fld"><span>Photos of the damage</span>
							<div class="shots">
								{#each inspection.photos as url (url)}
									<span class="shot"><img src={url} alt="" /><button type="button" aria-label="Remove photo" onclick={() => removePhoto(inspection, url)}><X size={11} /></button></span>
								{/each}
								{#if inspection.photos.length < MAX_PHOTOS}
									<label class="btn sm">{#if inspection.uploading}<LoaderCircle size={14} class="animate-spin" />Uploading…{:else}<Camera size={14} />Add photo{/if}<input type="file" accept="image/*" multiple hidden disabled={inspection.uploading} onchange={(e) => addPhotos(inspection, e.currentTarget)} /></label>
								{/if}
							</div>
						</div>
					</div>
				{/if}
			</div>
		{/each}
	</div>
	{#if hasIssues}
		<ul class="mnext" style="grid-column:1/-1"><li><TriangleAlert size={15} />A replacement case opens for the student for every damaged or missing piece.</li></ul>
	{/if}
	{#snippet footer()}
		<button type="button" class="btn" onclick={onCancel} disabled={submitting}>Cancel</button>
		<button type="button" class="btn primary" onclick={handleSubmit} disabled={submitting || uploadingPhotos}><Check size={15} />{submitting ? 'Saving…' : 'Complete return'}</button>
	{/snippet}
</Dialog>
