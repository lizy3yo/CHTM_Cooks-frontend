<script lang="ts">
	/**
	 * Log a deed of donation.
	 *
	 * Follows the college's Deed of Donation form: the representative, their
	 * program, the date donated, every item with its quantity and value, and
	 * the signed deed. A deed may instead carry only an official receipt
	 * number and an amount, which is recorded without changing stock.
	 */
	import { onDestroy } from 'svelte';
	import { FileSignature, X, Plus, Trash2, Upload, LoaderCircle, FileText, Check, Camera } from 'lucide-svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import CameraDialog from '$lib/components/ui/CameraDialog.svelte';
	import EquipmentPhoto from '$lib/components/ui/EquipmentPhoto.svelte';
	import { donationsAPI, type DonationProgram, type DonationResponse } from '$lib/api/donations';
	import { uploadInventoryImage } from '$lib/api/inventory';
	import { sizeLabel } from '$lib/utils/equipmentDisplay';
	import { peso } from '$lib/utils/deedOfDonation';
	import { toastStore } from '$lib/stores/toast';
	import { MAX_PHOTO_BYTES, MAX_PLAIN_FILE_BYTES } from '$lib/utils/shrinkPhoto';

	interface KnownEquipment {
		id: string | number;
		name: string;
		specification?: string | null;
		picture?: string | null;
	}

	interface Props {
		/** Equipment already in the inventory: suggested by name, shown with its photo. */
		equipment?: KnownEquipment[];
		onClose: () => void;
		onSaved?: (donations: DonationResponse[]) => void;
	}

	let { equipment = [], onClose, onSaved }: Props = $props();

	const MAX_FILES = 5;
	const PROGRAMS: { value: DonationProgram; label: string }[] = [
		{ value: 'BSHM', label: 'BSHM - Bachelor of Science in Hospitality Management' },
		{ value: 'BSTM', label: 'BSTM - Bachelor of Science in Tourism Management' }
	];

	interface ItemRow {
		key: number;
		itemName: string;
		quantity: number | null;
		unitCost: number | null;
		/** A new item is filed under this category. */
		type: 'Tools' | 'Equipment';
		/** Photo picked or taken for equipment that has none, sent when the deed is saved. */
		photo: File | null;
		photoUrl: string;
		/** Where the photo was stored, so a second try does not send it again. */
		sentUrl: string;
	}

	let nextKey = 1;
	const blankRow = (): ItemRow => ({ key: nextKey++, itemName: '', quantity: 1, unitCost: null, type: 'Tools', photo: null, photoUrl: '', sentUrl: '' });

	let representativeName = $state('');
	let email = $state('');
	let program = $state<DonationProgram | ''>('');
	let dateDonated = $state(new Date().toLocaleDateString('en-CA'));
	let receiptOnly = $state(false);
	let rows = $state<ItemRow[]>([blankRow()]);
	let orNumber = $state('');
	let receiptAmount = $state<number | null>(null);
	let notes = $state('');
	let files = $state<File[]>([]);
	let saving = $state(false);
	/** The row the camera is open for. */
	let cameraFor = $state<number | null>(null);

	const today = new Date().toLocaleDateString('en-CA');
	// The inventory can hold two items with the same name; suggest each once.
	const suggestions = $derived([...new Set(equipment.map((e) => e.name))].sort((a, b) => a.localeCompare(b)));
	// The server adds the pieces to the first equipment with the name; show that one.
	const byName = $derived.by(() => {
		const map = new Map<string, KnownEquipment>();
		for (const e of [...equipment].sort((a, b) => Number(a.id) - Number(b.id))) {
			const key = e.name.trim().toLowerCase();
			if (!map.has(key)) map.set(key, e);
		}
		return map;
	});
	const known = (row: ItemRow) => byName.get(row.itemName.trim().toLowerCase());
	/** A photo already in the inventory is kept; one is only added where there is none. */
	const needsPhoto = (row: ItemRow) => !known(row)?.picture;
	const itemsTotal = $derived(rows.reduce((sum, r) => sum + (r.quantity || 0) * (r.unitCost || 0), 0));

	function addRow(): void {
		rows = [...rows, blankRow()];
	}

	function setPhoto(key: number, file: File | undefined | null): void {
		const row = rows.find((r) => r.key === key);
		if (!row) return;
		if (file && !file.type.startsWith('image/')) {
			toastStore.error('Choose a photo (PNG, JPG or WEBP).');
			return;
		}
		if (file && file.size > MAX_PHOTO_BYTES) {
			toastStore.error('This photo is too large. Choose one up to 25 MB.');
			return;
		}
		if (row.photoUrl) URL.revokeObjectURL(row.photoUrl);
		row.photo = file ?? null;
		row.photoUrl = file ? URL.createObjectURL(file) : '';
		row.sentUrl = '';
	}

	onDestroy(() => rows.forEach((r) => r.photoUrl && URL.revokeObjectURL(r.photoUrl)));

	function removeRow(key: number): void {
		setPhoto(key, null);
		rows = rows.length === 1 ? [blankRow()] : rows.filter((r) => r.key !== key);
	}

	function addFiles(input: HTMLInputElement): void {
		const picked = Array.from(input.files ?? []);
		input.value = '';

		const tooBig = picked.find((f) => f.size > (f.type.startsWith('image/') ? MAX_PHOTO_BYTES : MAX_PLAIN_FILE_BYTES));
		if (tooBig) {
			toastStore.error(`${tooBig.name} is too large. A PDF can be up to 4 MB and a photo up to 25 MB.`, 'File too large');
			return;
		}
		if (files.length + picked.length > MAX_FILES) {
			toastStore.error(`Attach up to ${MAX_FILES} files.`, 'Too many files');
			return;
		}
		files = [...files, ...picked];
	}

	function validate(): string | null {
		if (!representativeName.trim()) return 'Enter the name of the representative.';
		if (!program) return 'Choose the program.';
		if (!dateDonated) return 'Enter the date donated.';
		if (receiptOnly) {
			if (!orNumber.trim()) return 'Enter the OR number.';
			if (!receiptAmount || receiptAmount <= 0) return 'Enter the amount on the receipt.';
			return null;
		}
		const filled = rows.filter((r) => r.itemName.trim());
		if (filled.length === 0) return 'Add at least one donated item.';
		if (filled.some((r) => !r.quantity || r.quantity < 1)) return 'Every item needs a quantity of at least 1.';
		const noPhoto = filled.find((r) => !known(r) && !r.photo);
		if (noPhoto) return `Add a photo of ${noPhoto.itemName.trim()}. It is new equipment.`;
		return null;
	}

	async function save(): Promise<void> {
		const problem = validate();
		if (problem) {
			toastStore.error(problem);
			return;
		}

		saving = true;
		try {
			const uploaded: string[] = [];
			for (const file of files) {
				uploaded.push((await uploadInventoryImage(file, 'deed')).url);
			}

			if (!receiptOnly) {
				for (const row of rows) {
					if (row.itemName.trim() && row.photo && needsPhoto(row) && !row.sentUrl) {
						row.sentUrl = (await uploadInventoryImage(row.photo)).url;
					}
				}
			}

			const result = await donationsAPI.createDeed({
				representativeName: representativeName.trim(),
				email: email.trim() || undefined,
				program: program as DonationProgram,
				dateDonated,
				orNumber: orNumber.trim() || undefined,
				declaredTotal: receiptOnly ? (receiptAmount ?? undefined) : itemsTotal || undefined,
				notes: notes.trim() || undefined,
				files: uploaded,
				items: receiptOnly
					? []
					: rows
							.filter((r) => r.itemName.trim())
							.map((r) => ({
								itemName: r.itemName.trim(),
								quantity: r.quantity ?? 1,
								unitCost: r.unitCost ?? undefined,
								toolsOrEquipment: r.type,
								picture: (needsPhoto(r) && r.sentUrl) || undefined
							}))
			});

			toastStore.success(
				`${result.deed.reference} recorded for ${result.deed.representativeName}.`,
				'Deed of donation saved'
			);
			onSaved?.(result.donations);
			onClose();
		} catch (err) {
			toastStore.error(err instanceof Error ? err.message : 'Try again.', 'Could not save the deed');
		} finally {
			saving = false;
		}
	}

	const inputClass =
		'mt-1 block w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm text-gray-900 shadow-xs focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20';
</script>

<!-- Deed of donation in the redesign's dialog (preview MODALS.deed):
     one deed groups everything one donor gave. -->
<Dialog open size="wide" title="Log deed of donation" subtitle="One deed groups everything one donor gave." tone="green" busy={saving} onclose={onClose}>
	{#snippet icon()}<FileSignature size={22} />{/snippet}
	<label class="fld"><span>Representative <em>*</em></span><input type="text" bind:value={representativeName} placeholder="First, middle and last name (e.g. Juan P. Santos)" /></label>
	<label class="fld"><span>Email</span><input type="email" bind:value={email} placeholder="Optional" /></label>
	<label class="fld"><span>Date donated <em>*</em></span><input type="date" max={today} bind:value={dateDonated} /></label>
	<label class="fld"><span>Program <em>*</em></span>
		<select bind:value={program}>
			<option value="" disabled>Choose the program</option>
			{#each PROGRAMS as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
		</select>
	</label>
	<div class="fld full">
		<span style="display:flex;justify-content:space-between;align-items:center;gap:10px">
			<span>Equipment {receiptOnly ? '' : '*'}</span>
			<label style="display:inline-flex;gap:6px;align-items:center;font-weight:500;color:var(--text2)"><input type="checkbox" bind:checked={receiptOnly} />Official receipt only, no equipment</label>
		</span>
		{#if receiptOnly}
			<div class="insp-more" style="margin-top:4px">
				<label class="fld"><span>OR number <em>*</em></span><input type="text" bind:value={orNumber} placeholder="22892" /></label>
				<label class="fld"><span>Amount (₱) <em>*</em></span><input type="number" min="0" step="0.01" bind:value={receiptAmount} placeholder="0.00" /></label>
			</div>
			<small>The amount is recorded. Nothing is added to the inventory.</small>
		{:else}
			<datalist id="deedItemNames">{#each suggestions as name (name)}<option value={name}></option>{/each}</datalist>
			<div class="tw" style="margin-top:4px;overflow-x:auto">
				<table class="deedt">
					<thead><tr><th>Equipment</th><th style="width:118px">Type</th><th style="width:76px">Qty</th><th style="width:112px">Value each</th><th style="width:100px">Line total</th><th style="width:40px"></th></tr></thead>
					<tbody>
						{#each rows as row, i (row.key)}
							{@const match = known(row)}
							{@const name = row.itemName.trim()}
							<tr>
								<td>
									<div class="deedeq">
										<EquipmentPhoto name={name || 'this equipment'} picture={match?.picture || row.photoUrl || null} size={44} />
										<div>
											<input type="text" list="deedItemNames" bind:value={row.itemName} placeholder="Frying pan" aria-label="Equipment {i + 1} name" />
											{#if match?.picture}
												<small>{['Already in the inventory', sizeLabel(match.specification)].filter(Boolean).join(' · ')}</small>
											{:else if name}
												<span class="deedph">
													<small>{row.photo ? 'Photo added' : match ? 'No photo yet' : 'Needs a photo'}</small>
													<label class="link"><Upload size={13} />{row.photo ? 'Change' : 'Upload'}<input type="file" accept="image/*" class="sr-only" aria-label="Upload a photo of {name}" onchange={(e) => { setPhoto(row.key, e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>
													<button type="button" class="link" onclick={() => (cameraFor = row.key)} aria-label="Take a photo of {name}"><Camera size={13} />Take photo</button>
												</span>
											{/if}
										</div>
									</div>
								</td>
								<td data-l="Type"><select bind:value={row.type} aria-label="Equipment {i + 1} type"><option>Tools</option><option>Equipment</option></select></td>
								<td data-l="Qty"><input type="number" min="1" step="1" bind:value={row.quantity} aria-label="Equipment {i + 1} quantity" /></td>
								<td data-l="Value each"><input type="number" min="0" step="0.01" bind:value={row.unitCost} placeholder="₱0" aria-label="Equipment {i + 1} value each" /></td>
								<td class="b" data-l="Line total">{peso((row.quantity || 0) * (row.unitCost || 0))}</td>
								<td class="rm"><button type="button" class="ib" onclick={() => removeRow(row.key)} aria-label="Remove equipment {i + 1}"><Trash2 size={14} /></button></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<span style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">
				<button type="button" class="link" onclick={addRow}><Plus size={14} />Add more equipment</button>
				<small>Total value: <b>{peso(itemsTotal)}</b></small>
			</span>
			<small>Equipment already in the inventory shows its photo and gets the pieces added. A new name creates new equipment and needs a photo.</small>
		{/if}
	</div>
	{#if !receiptOnly}
		<label class="fld"><span>OR number, if any</span><input type="text" bind:value={orNumber} /></label>
	{/if}
	<div class="fld full"><span>Signed deed</span>
		{#each files as file, i (file.name + i)}
			<div class="pickrow" style="cursor:default"><FileText size={16} /><div style="flex:1;min-width:0"><b>{file.name}</b></div><button type="button" class="ib" aria-label="Remove {file.name}" onclick={() => (files = files.filter((_, index) => index !== i))}><X size={14} /></button></div>
		{/each}
		{#if files.length < MAX_FILES}
			<label class="drop"><Upload size={18} /><b>Signed deed (PDF or photo), optional for now</b><small>Up to {MAX_FILES} files. A PDF can be up to 4 MB, a photo up to 25 MB. You can also add it later from the donation's details.</small><input type="file" accept="application/pdf,image/*" multiple hidden onchange={(e) => addFiles(e.currentTarget)} /></label>
		{/if}
	</div>
	<label class="fld full"><span>Notes</span><textarea rows="2" bind:value={notes}></textarea></label>
	{#snippet footer()}
		<button type="button" class="btn" onclick={onClose} disabled={saving}>Cancel</button>
		<button type="button" class="btn primary" onclick={save} disabled={saving}>{#if saving}<LoaderCircle size={15} class="animate-spin" />Saving…{:else}<Check size={15} />Save deed{/if}</button>
	{/snippet}
</Dialog>

{#if cameraFor !== null}
	{@const row = rows.find((r) => r.key === cameraFor)}
	<CameraDialog title="Take a photo" subtitle={row?.itemName.trim()} onphoto={(file) => cameraFor !== null && setPhoto(cameraFor, file)} onclose={() => (cameraFor = null)} />
{/if}
