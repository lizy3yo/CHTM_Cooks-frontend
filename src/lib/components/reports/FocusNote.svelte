<script lang="ts">
	/**
	 * Shown above a report list after a summary card was clicked: says what the
	 * list is narrowed to, with one button to see everything again.
	 */
	interface Props {
		label: string;
		/** "Showing only" for a filter; e.g. "Sorted by" for a reorder. */
		prefix?: string;
		/** The button's words. */
		clearLabel?: string;
		onclear: () => void;
	}
	let { label, prefix = 'Showing only', clearLabel = 'Show all', onclear }: Props = $props();
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-pink-200 bg-pink-50/60 px-3 py-2 text-sm text-gray-800" role="status">
	<span>{prefix} <b class="font-semibold">{label}</b></span>
	<button type="button" class="ml-auto min-h-8 rounded-md px-2 font-semibold text-pink-700 hover:bg-pink-100 focus-visible:ring-2 focus-visible:ring-pink-500/40 focus-visible:outline-none" onclick={onclear}>{clearLabel}</button>
</div>
