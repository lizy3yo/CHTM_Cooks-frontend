/**
 * Borrow request statuses whose on-screen name differs from their stored key.
 * `pending_instructor` is shown as "Under Review" on every page.
 */
const DISPLAY_KEYS: Record<string, string> = {
	pending_instructor: 'under_review'
};

/**
 * Stored status → the key to format for display. Screens keep their own
 * formatting (Title Case, UPPERCASE, etc.); only the renamed status changes.
 */
export function displayStatusKey(status: string): string {
	return DISPLAY_KEYS[status] ?? status;
}

/**
 * The one name for each borrow request status, on every page and for every
 * role (approved in the inventory review, Part 4.1). "overdue" is not stored:
 * it is a borrowed request past its return date.
 */
export const STATUS_LABELS: Record<string, string> = {
	pending_instructor: 'Under Review',
	pending_appeal: 'Appeal Under Review',
	approved_instructor: 'Being Prepared',
	ready_for_pickup: 'Ready for Pickup',
	borrowed: 'Borrowed',
	overdue: 'Overdue',
	pending_return: 'Return Pending Check',
	missing: 'Missing',
	resolved: 'Resolved',
	returned: 'Returned',
	cancelled: 'Cancelled',
	rejected: 'Declined',
	expired: 'Expired'
};

export function statusLabel(status: string): string {
	return STATUS_LABELS[status] ?? status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The one badge color per status. Dark mode tints come from theme.css. */
export const STATUS_BADGE: Record<string, string> = {
	pending_instructor: 'bg-amber-50 text-amber-800 ring-amber-600/20',
	pending_appeal: 'bg-purple-50 text-purple-700 ring-purple-600/20',
	approved_instructor: 'bg-blue-50 text-blue-700 ring-blue-600/20',
	ready_for_pickup: 'bg-cyan-50 text-cyan-800 ring-cyan-600/20',
	borrowed: 'bg-violet-50 text-violet-700 ring-violet-600/20',
	overdue: 'bg-red-50 text-red-700 ring-red-600/20',
	pending_return: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
	missing: 'bg-rose-50 text-rose-700 ring-rose-600/20',
	resolved: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
	returned: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
	cancelled: 'bg-gray-100 text-gray-700 ring-gray-500/20',
	rejected: 'bg-gray-100 text-gray-700 ring-gray-500/20',
	expired: 'bg-gray-100 text-gray-600 ring-gray-500/20'
};

/** Badge classes for a status; use with "rounded-full px-2 py-0.5 text-xs font-semibold ring-1". */
export function statusBadge(status: string): string {
	return STATUS_BADGE[status] ?? STATUS_BADGE.expired;
}
