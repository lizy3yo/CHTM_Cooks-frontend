<script lang="ts">
	/** Search box above a report list. Calls onsearch as the person types (debounced). */
	import { Search } from 'lucide-svelte';

	interface Props {
		placeholder: string;
		label?: string;
		onsearch: (value: string) => void;
		/** Wait this long after the last key before searching (0 = at once). */
		delay?: number;
		class?: string;
	}
	let { placeholder, label = 'Search this list', onsearch, delay = 250, class: cls = '' }: Props = $props();

	let value = $state('');
	let timer: ReturnType<typeof setTimeout> | null = null;
	function input(v: string) {
		value = v;
		if (timer) clearTimeout(timer);
		if (!delay) return onsearch(v.trim());
		timer = setTimeout(() => onsearch(v.trim()), delay);
	}
</script>

<label class="relative block {cls}">
	<span class="sr-only">{label}</span>
	<Search size={16} class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-600" />
	<input
		type="search"
		{value}
		oninput={(e) => input(e.currentTarget.value)}
		{placeholder}
		class="min-h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-pink-500 focus:ring-1 focus:ring-pink-500 focus:outline-none"
	/>
</label>
