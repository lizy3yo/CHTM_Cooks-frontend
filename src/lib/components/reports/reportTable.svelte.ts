/**
 * Loads one table report and keeps it current: shows the cached copy at once,
 * then the server's. Re-reads when the URL changes (period, filters, search,
 * page) or when `refreshKey` changes (the page reloaded after a live change;
 * the realtime hub has already marked the cache stale, so the read is fresh).
 */
import { fetchReportTable, peekReportTable } from '$lib/api/reportTables';

export function reportTable<T>(getUrl: () => string, getRefreshKey: () => unknown = () => null) {
	let data = $state.raw<T | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);

	$effect(() => {
		const url = getUrl();
		getRefreshKey();
		const cached = peekReportTable<T>(url);
		if (cached) data = cached;
		loading = !cached;
		error = null;
		let cancelled = false;
		fetchReportTable<T>(url)
			.then((d) => {
				if (!cancelled) data = d;
			})
			.catch((e: unknown) => {
				if (!cancelled) error = e instanceof Error ? e.message : 'Could not load this report.';
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	return {
		get data() {
			return data;
		},
		get loading() {
			return loading;
		},
		get error() {
			return error;
		}
	};
}

/** "Oval tray ×2" */
export const itemLine = (i: { name: string; quantity: number }) => `${titleCase(i.name)} ×${i.quantity}`;

/** Inventory names are stored in capitals ("OVAL TRAY"); show them as "Oval tray". */
export function titleCase(name: string): string {
	if (!name) return '';
	if (name !== name.toUpperCase()) return name;
	const lower = name.toLowerCase();
	return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function plural(n: number, one: string, many = `${one}s`): string {
	return `${n} ${n === 1 ? one : many}`;
}
