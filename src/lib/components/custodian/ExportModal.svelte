<script lang="ts">
	import { Sheet, Check, Loader2 } from 'lucide-svelte';
	import { untrack } from 'svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';

	interface Props {
		show?: boolean;
		items?: any[];
		isExporting?: boolean;
		onExport?: (selections: {
			sheets: string[];
			columns: string[];
			categories: string[];
			specifications: string[];
			tools: string[];
		}) => void;
		onCancel?: () => void;
	}

	let {
		show = $bindable(false),
		items = [],
		isExporting = false,
		onExport,
		onCancel
	}: Props = $props();

	// Local states for sheet checkboxes
	let sheets = $state({
		'all-items': true,
		'items-tab': false,
		'required-tab': false
	});

	// Local states for column checkboxes
	let columns = $state({
		category: false,
		specification: false,
		tools: false,
		image: false
	});

	// Filter items based on selected sheets to populate sub-selection lists dynamically
	const activeItemsForDrawers = $derived.by(() => {
		if (
			sheets['all-items'] ||
			sheets['items-tab'] ||
			(!sheets['all-items'] && !sheets['items-tab'] && !sheets['required-tab'])
		) {
			return items;
		}

		const matchingItems = new Set<any>();

		if (sheets['required-tab']) {
			items.forEach((item) => {
				if (item.isrequired) {
					matchingItems.add(item);
				}
			});
		}

		return Array.from(matchingItems);
	});

	// Derive unique lists of values from active items
	const uniqueCategories = $derived(
		Array.from(new Set(activeItemsForDrawers.map((item) => item.category?.trim()).filter(Boolean))).sort() as string[]
	);
	const uniqueSpecifications = $derived(
		Array.from(new Set(activeItemsForDrawers.map((item) => item.specification?.trim()).filter(Boolean))).sort() as string[]
	);
	const uniqueTools = $derived(
		Array.from(new Set(activeItemsForDrawers.map((item) => item.toolsOrEquipment?.trim()).filter(Boolean))).sort() as string[]
	);

	// Sub-selections dictionaries
	let selectedCategories = $state<Record<string, boolean>>({});
	let selectedSpecifications = $state<Record<string, boolean>>({});
	let selectedTools = $state<Record<string, boolean>>({});

	// Reset selections to defaults whenever the modal is opened
	$effect(() => {
		if (show) {
			untrack(() => {
				sheets['all-items'] = true;
				sheets['items-tab'] = false;
				sheets['required-tab'] = false;

				columns.category = false;
				columns.specification = false;
				columns.tools = false;
				columns.image = false;
			});
		}
	});

	// Initialize and sync sub-selections whenever unique collections change
	$effect(() => {
		const cats = uniqueCategories;
		untrack(() => {
			const newCat: Record<string, boolean> = {};
			cats.forEach((cat) => {
				newCat[cat] = selectedCategories[cat] ?? true;
			});
			selectedCategories = newCat;
		});
	});

	$effect(() => {
		const specs = uniqueSpecifications;
		untrack(() => {
			const newSpec: Record<string, boolean> = {};
			specs.forEach((spec) => {
				newSpec[spec] = selectedSpecifications[spec] ?? true;
			});
			selectedSpecifications = newSpec;
		});
	});

	$effect(() => {
		const ts = uniqueTools;
		untrack(() => {
			const newTools: Record<string, boolean> = {};
			ts.forEach((t) => {
				newTools[t] = selectedTools[t] ?? true;
			});
			selectedTools = newTools;
		});
	});

	// Derived selection checks to enable/disable generate button
	const hasAnySheet = $derived(
		sheets['all-items'] || sheets['items-tab'] || sheets['required-tab']
	);

	// Select / clear helper for sheets
	function toggleAllSheets(val: boolean) {
		sheets['all-items'] = val;
		sheets['items-tab'] = val;
		sheets['required-tab'] = val;
	}

	// Select / clear helper for columns
	function toggleAllColumns(val: boolean) {
		columns.category = val;
		columns.specification = val;
		columns.tools = val;
		columns.image = val;
	}

	// Select / clear helper for sub-items
	function toggleSubItems(type: 'category' | 'specification' | 'tools', val: boolean) {
		if (type === 'category') {
			uniqueCategories.forEach((cat) => (selectedCategories[cat] = val));
		} else if (type === 'specification') {
			uniqueSpecifications.forEach((spec) => (selectedSpecifications[spec] = val));
		} else if (type === 'tools') {
			uniqueTools.forEach((t) => (selectedTools[t] = val));
		}
	}

	const SHEETS = [
		['all-items', 'All equipment', 'Everything, archived equipment too'],
		['items-tab', 'Equipment in the list', 'Without archived equipment'],
		['required-tab', 'Required equipment', 'Equipment students must include']
	] as const;
	const COLUMNS = [
		['category', 'Category'],
		['specification', 'Specification'],
		['tools', 'Tools or equipment'],
		['image', 'Photo']
	] as const;
	const PICKERS = $derived([
		['category', 'categories', uniqueCategories, selectedCategories],
		['specification', 'specifications', uniqueSpecifications, selectedSpecifications],
		['tools', 'types', uniqueTools, selectedTools]
	] as const);

	function handleCancel() {
		if (onCancel) {
			onCancel();
		}
		show = false;
	}

	function handleExport() {
		const selectedSheets = Object.entries(sheets)
			.filter(([_, selected]) => selected)
			.map(([sheet, _]) => sheet);

		const selectedColumns = Object.entries(columns)
			.filter(([_, selected]) => selected)
			.map(([col, _]) => col);

		// If a column is excluded, don't filter by its values (which is equivalent to all allowed)
		const categories = columns.category
			? Object.entries(selectedCategories)
					.filter(([_, selected]) => selected)
					.map(([cat, _]) => cat)
			: [];

		const specifications = columns.specification
			? Object.entries(selectedSpecifications)
					.filter(([_, selected]) => selected)
					.map(([spec, _]) => spec)
			: [];

		const toolsList = columns.tools
			? Object.entries(selectedTools)
					.filter(([_, selected]) => selected)
					.map(([t, _]) => t)
			: [];

		if (onExport) {
			onExport({
				sheets: selectedSheets,
				columns: selectedColumns,
				categories,
				specifications,
				tools: toolsList
			});
		}
	}
</script>

<Dialog
	open={show}
	title="Export inventory"
	subtitle="Download a spreadsheet of the equipment."
	tone="teal"
	busy={isExporting}
	onclose={handleCancel}
>
	{#snippet icon()}<Sheet size={22} />{/snippet}
	<div class="fld full">
		<span>Sheets to include</span>
		<div>
			{#each SHEETS as [key, label, hint] (key)}
				<label class="pickrow"><input type="checkbox" bind:checked={sheets[key]} /><span><b>{label}</b><small>{hint}</small></span></label>
			{/each}
		</div>
	</div>
	<div class="fld full">
		<span>Extra columns</span>
		<div class="kv">
			{#each COLUMNS as [key, label] (key)}
				<label><input type="checkbox" bind:checked={columns[key]} /> {label}</label>
			{/each}
		</div>
	</div>
	{#each PICKERS as [key, label, values, picked] (key)}
		{#if columns[key] && values.length > 1}
			{@const on = values.filter((v) => picked[v]).length}
			<details class="mbox">
				<summary style="cursor:pointer;font-weight:600">Which {label}: {on === values.length ? 'all' : `${on} of ${values.length}`}</summary>
				<p style="margin:8px 0;display:flex;gap:12px"><button type="button" class="link" onclick={() => toggleSubItems(key, true)}>All</button><button type="button" class="link" onclick={() => toggleSubItems(key, false)}>None</button></p>
				<div class="kv" style="max-height:180px;overflow:auto">
					{#each values as v (v)}<label><input type="checkbox" bind:checked={picked[v]} /> {v}</label>{/each}
				</div>
			</details>
		{/if}
	{/each}
	{#snippet footer()}
		<button type="button" class="btn" onclick={handleCancel}>Cancel</button>
		<button type="button" class="btn primary" onclick={handleExport} disabled={isExporting || !hasAnySheet}>
			{#if isExporting}<Loader2 size={15} class="animate-spin" />Preparing…{:else}<Check size={15} />Download{/if}
		</button>
	{/snippet}
</Dialog>
