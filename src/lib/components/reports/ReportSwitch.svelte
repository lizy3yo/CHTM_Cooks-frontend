<script lang="ts">
	/** The small switch inside a report tab ("All borrowing · Out and overdue · …"). */
	interface Option {
		id: string;
		label: string;
	}
	interface Props {
		options: Option[];
		value: string;
		onchange: (id: string) => void;
		label: string;
	}
	let { options, value, onchange, label }: Props = $props();
</script>

<div role="tablist" aria-label={label} class="report-switch inline-flex max-w-full flex-wrap overflow-hidden rounded-lg border border-gray-200 bg-white">
	{#each options as o, i (o.id)}
		<button
			type="button"
			role="tab"
			aria-selected={value === o.id}
			onclick={() => onchange(o.id)}
			class="min-h-10 px-4 text-sm transition-colors {i > 0 ? 'border-l border-gray-200' : ''} {value === o.id
				? 'bg-pink-50 font-semibold text-pink-700'
				: 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}"
		>
			{o.label}
		</button>
	{/each}
</div>
