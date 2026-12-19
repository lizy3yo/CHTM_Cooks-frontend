/**
 * Requests page: the shared vocabulary for one borrow request, used by the
 * list, the details panel and the dialogs for every staff role
 * (custodian, admin, superadmin, instructor). Labels come from
 * statusDisplay.ts; colours and wording follow the approved preview
 * (custodian-preview/pages.js reqPanel, panels.js reqHero).
 */
import type { BorrowRequestRecord } from '$lib/api/borrowRequests';
import { statusLabel } from '$lib/utils/statusDisplay';

export type StaffRole = 'custodian' | 'admin' | 'superadmin' | 'instructor';

/** The status shown on screen: the stored one, with "overdue" for a late borrow. */
export function shownStatus(r: BorrowRequestRecord, now = Date.now()): string {
	if (r.status === 'rejected' && r.rejectReason === 'Request cancelled by student') return 'cancelled';
	if (r.status === 'borrowed' && r.returnDate && new Date(r.returnDate).getTime() < now) return 'overdue';
	return r.status;
}

/** Badge colour class per shown status (preview STATUS map). */
const TONE: Record<string, string> = {
	pending_instructor: 't-amber',
	pending_appeal: 't-violet',
	approved_instructor: 't-blue',
	ready_for_pickup: 't-indigo',
	borrowed: 't-violet',
	overdue: 't-red',
	pending_return: 't-orange',
	missing: 't-rose',
	returned: 't-green',
	resolved: 't-green',
	rejected: 't-gray',
	cancelled: 't-gray',
	expired: 't-gray'
};
export const statusTone = (st: string) => TONE[st] ?? 't-gray';
export const statusText = (st: string) => statusLabel(st);

/** Panel colour (SidePanel tone) per shown status. */
export function panelTone(st: string): 'pink' | 'red' | 'amber' | 'green' | 'blue' | 'violet' | 'gray' {
	if (st === 'overdue' || st === 'missing') return 'red';
	if (st === 'pending_instructor' || st === 'pending_return') return 'amber';
	if (st === 'returned' || st === 'resolved') return 'green';
	if (st === 'approved_instructor' || st === 'ready_for_pickup') return 'blue';
	if (st === 'borrowed' || st === 'pending_appeal') return 'violet';
	return 'gray';
}

export type ActionKey = 'approve' | 'decline' | 'prepare' | 'handover' | 'return' | 'inspect' | 'resolve' | 'remind' | 'cancel' | 'missing';

/** Who may do what. The server checks again; this only decides what to show. */
export function canDo(role: StaffRole, action: ActionKey): boolean {
	switch (action) {
		case 'approve':
		case 'decline':
			return role === 'instructor' || role === 'admin' || role === 'superadmin';
		case 'cancel':
			return role === 'admin' || role === 'superadmin';
		default:
			// Storeroom work: prepare, hand over, check returns, mark missing,
			// record replacements, remind.
			return role === 'custodian' || role === 'admin' || role === 'superadmin';
	}
}

/** The one next step for a request, for this role, or null when it waits on someone else. */
export function nextStep(role: StaffRole, r: BorrowRequestRecord): { key: ActionKey; label: string; help: string } | null {
	const st = shownStatus(r);
	const pick = (key: ActionKey, label: string, help: string) => (canDo(role, key) ? { key, label, help } : null);
	switch (st) {
		case 'pending_instructor':
		case 'pending_appeal':
			return pick('approve', 'Approve', st === 'pending_appeal' ? 'The student appealed a declined request. Read the appeal, then approve or decline.' : 'Check the equipment and the purpose, then approve or decline.');
		case 'approved_instructor':
			return pick('prepare', 'Ready for pickup', 'Pack the equipment below, then mark the request ready so the student is told.');
		case 'ready_for_pickup':
			return pick('handover', 'Confirm pickup', 'Give the student the equipment and check their ID.');
		case 'borrowed':
		case 'overdue':
			return pick('return', 'Confirm return', 'Check every piece of equipment when it comes back.');
		case 'pending_return':
			return pick('inspect', 'Inspect and confirm return', 'The student handed the equipment back. Check each one.');
		case 'missing':
			return pick('resolve', 'Resolve replacement', 'Record the replacement when the student brings it.');
		default:
			return null;
	}
}

/** Where the request is on its way: Requested → Approved → Prepared → Picked up → Returned. */
export const STAGES = ['Requested', 'Approved', 'Prepared', 'Picked up', 'Returned'];
export function stageOf(st: string): { at: number; bad: number } {
	const at =
		({ pending_instructor: 0, pending_appeal: 0, approved_instructor: 1, ready_for_pickup: 2, borrowed: 3, overdue: 3, pending_return: 4, returned: 5, resolved: 5, missing: 4, rejected: 1, cancelled: 1, expired: 3 } as Record<string, number>)[st] ?? 0;
	const bad = ['overdue', 'missing', 'rejected', 'cancelled', 'expired'].includes(st) ? at : -1;
	return { at, bad };
}

export const pieces = (r: BorrowRequestRecord) => r.items.reduce((a, i) => a + (i.quantity || 0), 0);
export const reqCode = (id: string) => `REQ-${String(id).slice(-6).toUpperCase()}`;
export const studentName = (r: BorrowRequestRecord) =>
	r.student?.fullName || [r.student?.firstName, r.student?.lastName].filter(Boolean).join(' ') || `Student ${r.studentId.slice(-6).toUpperCase()}`;
/** Student number from a school email (202311564@…), else the email. */
export const studentNo = (email?: string) => (email && /^\d{6,}@/.test(email) ? email.split('@')[0] : (email ?? ''));
export const initials = (n: string) =>
	n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
export function daysLate(r: BorrowRequestRecord, now = Date.now()): number {
	if (!r.returnDate) return 0;
	const due = new Date(r.returnDate).getTime();
	if (!['borrowed', 'pending_return'].includes(r.status) || due >= now) return 0;
	return Math.max(1, Math.ceil((now - due) / 86_400_000));
}

/** Decline reasons, each with the message the student sees (from the instructor page). */
export const DECLINE_REASONS: { label: string; template: string }[] = [
	{ label: 'Equipment not suitable for the purpose', template: 'After reviewing your request, the requested equipment is not suitable for the stated purpose. Please consult your instructor to identify equipment better matched to your activity before resubmitting.' },
	{ label: 'Student not yet trained on the equipment', template: 'This equipment requires prior training or supervised experience to operate safely. Please complete the required orientation or arrange supervised use, then resubmit your request.' },
	{ label: 'Borrowing period too long', template: 'The requested borrowing period exceeds the allowable duration for this equipment. Please resubmit your request with a shorter timeframe so the equipment remains available to other students.' },
	{ label: 'Equipment reserved for a lab session', template: 'This equipment is reserved for a scheduled laboratory session during your requested period. Please choose an alternative date or equipment and resubmit your request.' },
	{ label: 'Better alternative available', template: 'More appropriate equipment is available for your intended use. Please review the available alternatives and submit a new request for the recommended equipment.' },
	{ label: 'Other (write the reason)', template: '' }
];
