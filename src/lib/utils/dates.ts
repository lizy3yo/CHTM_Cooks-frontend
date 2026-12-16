/**
 * The one date style for every page: "Oct 16, 2026" and "Oct 16, 2026 · 3:15 PM".
 * Times are shown in the school's time zone (UTC+8).
 */
const TZ = 'Asia/Manila';

function toDate(value: string | number | Date | null | undefined): Date | null {
	if (value === null || value === undefined || value === '') return null;
	const d = value instanceof Date ? value : new Date(value);
	return isNaN(d.getTime()) ? null : d;
}

/** "Oct 16, 2026" (or "—" when there is no date). */
export function formatDate(value: string | number | Date | null | undefined): string {
	const d = toDate(value);
	return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ }) : '—';
}

/** "Oct 16, 2026 · 3:15 PM" (or "—" when there is no date). */
export function formatDateTime(value: string | number | Date | null | undefined): string {
	const d = toDate(value);
	if (!d) return '—';
	const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
	return `${formatDate(d)} · ${time}`;
}
