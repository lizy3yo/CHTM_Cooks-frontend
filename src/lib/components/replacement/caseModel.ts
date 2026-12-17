/**
 * Replacement cases: the words and numbers every case screen shares
 * (replacement-cases-preview.html). A student brings back `ratio` pieces for
 * each piece missing or damaged; the case keeps the price a piece from when
 * it opened.
 */
import type { ReplacementObligation, ReplacementCaseEvent } from '$lib/api/replacementObligations';
import { equipmentName, sizeLabel } from '$lib/utils/equipmentDisplay';

export type Case = ReplacementObligation;

export const DEFAULT_RATIO = 3;
export const MAX_RATIO = 10;

export const lost = (c: Case) => Math.max(1, c.quantity || 0);
export const ratioOf = (c: Case) => Math.max(1, c.ratio ?? 1);
/** Pieces the student must bring in all. */
export const owe = (c: Case) => c.amount ?? lost(c) * ratioOf(c);
export const got = (c: Case) => c.amountPaid ?? 0;
export const left = (c: Case) => Math.max(0, owe(c) - got(c));
export const settled = (c: Case) => c.status === 'replaced' || left(c) === 0;

function dayStart(d: Date) {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
export function lateDays(c: Case, now = new Date()): number {
	if (settled(c) || !c.dueDate) return 0;
	const due = new Date(c.dueDate);
	if (due >= now) return 0;
	return Math.max(1, Math.round((dayStart(now).getTime() - dayStart(due).getTime()) / 864e5));
}
export const late = (c: Case) => lateDays(c) > 0;

export const plural = (n: number, w: string, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;

export function peso(n: number | null | undefined): string {
	if (n === null || n === undefined || Number.isNaN(n)) return '—';
	const whole = Math.round(n * 100) % 100 === 0;
	return '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}
export const price = (c: Case) => (c.unitPrice ?? null);
export const valueOf = (c: Case, pieces = owe(c)) => (price(c) === null ? null : (price(c) as number) * pieces);

export const dDay = (iso: string | Date | null | undefined) =>
	iso ? new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '—';
export const dTime = (iso: string | null | undefined) => {
	if (!iso) return '—';
	const d = new Date(iso);
	return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
};

export const eqName = (c: Case) => equipmentName(c.itemName || 'Equipment');
export const eqSize = (c: Case) => sizeLabel(c.itemSpecification ?? '');
export const firstName = (c: Case) => (c.studentName || 'Student').trim().split(/\s+/)[0];
export const reqCode = (c: Case) => c.requestCode || `REQ-${String(c.borrowRequestId).slice(-6).toUpperCase()}`;
export const pings = (c: Case) => (c.events ?? []).filter((e) => e.type === 'ping');
export const pingCount = (c: Case) => c.pingCount ?? pings(c).length;

export function caseState(c: Case): { text: string; badge: string } {
	if (settled(c)) return { text: 'Settled', badge: 't-green' };
	const n = lateDays(c);
	if (n) return { text: `Overdue ${plural(n, 'day')}`, badge: 't-red' };
	return { text: c.dueDate ? `Due ${dDay(c.dueDate)}` : 'Open', badge: 't-amber' };
}

export const typeWord = (c: Case) => (c.type === 'missing' ? 'Missing' : 'Damaged');
export const lostWord = (c: Case) => (c.type === 'missing' ? 'lost' : 'broken');

export function initials(name?: string | null): string {
	const parts = (name || '').trim().split(/\s+/).filter(Boolean);
	if (!parts.length) return '?';
	if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
	return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ROLE_WORD: Record<string, string> = {
	custodian: 'Custodian',
	instructor: 'Instructor',
	admin: 'Admin',
	superadmin: 'Superadmin',
	student: 'Student'
};
export const roleWord = (r: string | null | undefined) => (r ? (ROLE_WORD[r] ?? r) : 'System');

/** The headline of one history step. */
export function eventTitle(e: ReplacementCaseEvent, c: Case): string {
	switch (e.type) {
		case 'opened':
			return 'Case opened at the return check';
		case 'ratio':
			return e.oldValue ? `Ratio changed from 1 : ${e.oldValue} to 1 : ${e.newValue}` : `Ratio set to 1 : ${e.newValue}`;
		case 'price':
			return e.oldValue ? `Price changed from ${peso(Number(e.oldValue))} to ${peso(Number(e.newValue))}` : `Price set to ${peso(Number(e.newValue))}`;
		case 'ping':
			return 'Pinged the student';
		case 'received': {
			const q = e.quantity ?? 0;
			const done = Number(e.newValue ?? 0) >= owe(c);
			return `${plural(q, 'piece')} received${done ? ' · case settled' : ''}`;
		}
		default:
			return 'Case updated';
	}
}

/** The line under the headline: value of what was received, or the note. */
export function eventNote(e: ReplacementCaseEvent, c: Case): string | null {
	if (e.type === 'opened') return `${plural(e.quantity ?? lost(c), 'piece')} ${c.type} · 1 : ${e.newValue ?? ratioOf(c)} · ${e.unitPrice !== null ? `${peso(e.unitPrice)} a piece` : 'no price on file'}${e.note ? ` · ${e.note}` : ''}`;
	if (e.type === 'received') {
		const parts = [e.reference, e.unitPrice !== null ? `${peso(e.unitPrice)} a piece` : null, e.totalValue !== null ? `${peso(e.totalValue)} in all` : null].filter(Boolean);
		return [parts.join(' · '), e.note].filter(Boolean).join(' — ') || null;
	}
	return e.note || null;
}

export const EVENT_LOOK: Record<string, string> = { opened: 'g', ratio: 'v', price: 'v', ping: 'b', received: 'ok', due_date: 'g' };

/** The ping message the dialog starts with. */
export function pingTemplate(c: Case): string {
	const n = left(c);
	const what = `${n} matching ${eqName(c).toLowerCase()}${n === 1 ? '' : 's'}${eqSize(c) ? ` (${eqSize(c).toLowerCase()})` : ''}`;
	const when = late(c) ? `as soon as you can. It was due ${dDay(c.dueDate)}` : `by ${dDay(c.dueDate)}`;
	return `Hi ${firstName(c)}, please bring ${what} to the lab desk ${when}. You cannot borrow again until it is settled.`;
}
