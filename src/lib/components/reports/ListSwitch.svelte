<script lang="ts">
	/**
	 * Picks which of two (or more) lists a report shows, one at a time,
	 * with each list's count beside its name ("Out right now 17").
	 */
	interface Option {
		id: string;
		label: string;
		count?: number | null;
	}
	interface Props {
		options: Option[];
		value: string;
		onchange: (id: string) => void;
		label: string;
	}
	let { options, value, onchange, label }: Props = $props();
</script>

<div role="tablist" aria-label={label} class="list-switch flex gap-0.5 overflow-x-auto border-b border-gray-200">
	{#each options as o (o.id)}
		<button
			type="button"
			role="tab"
			aria-selected={value === o.id}
			onclick={() => onchange(o.id)}
			class="flex min-h-10 shrink-0 items-center gap-2 rounded-t-lg px-3.5 text-sm whitespace-nowrap transition-colors {value === o.id
				? 'list-switch-on font-semibold text-gray-900'
				: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'}"
		>
			{o.label}
			{#if o.count != null}
				<span class="list-switch-count rounded-full px-2 py-px text-xs font-semibold {value === o.id ? 'bg-pink-50 text-pink-700' : 'bg-gray-100 text-gray-700'}">{o.count}</span>
			{/if}
		</button>
	{/each}
</div>
