/**
 * Table reports on the Reports page: the borrowing register, out and overdue,
 * damage and replacements, people, and donations.
 *
 * Same period and filters as the analytics report. Cached per URL and marked
 * stale by the shared realtime hub when anything they are built from changes.
 */

import { getApiErrorMessage } from './session';
import type { RealtimeTopic } from './realtime';
import { QueryCache } from './queryCache';
import type { AnalyticsPeriod } from './analyticsReports';

// ── Shared ────────────────────────────────────────────────────────────────────

/** Period and filters shared by every report on the page. */
export interface ReportScope {
	period: AnalyticsPeriod;
	from?: string;
	to?: string;
	classCodeId?: string;
	instructorId?: string;
	studentId?: string;
	custodianId?: string;
}

export interface Step {
	name: string | null;
	at: string | null;
	/** The person who did it, and their photo. */
	id?: string | null;
	photo?: string | null;
}

export interface RegisterItem {
	itemId?: string | null;
	picture?: string | null;
	name: string;
	quantity: number;
	damaged: number;
	missing: number;
}

export interface Borrower {
	id: string | null;
	name: string;
	number: string | null;
	class: string | null;
	photo?: string | null;
}

/** One request or desk walk-in, with who did each step. */
export interface RegisterRow {
	kind: 'request' | 'walk_in';
	id: string;
	reference: string;
	requestedAt: string | null;
	/** Stored status, or "overdue" when out past the return date. */
	status: string;
	borrower: Borrower;
	items: RegisterItem[];
	purpose: string | null;
	steps: {
		approved: Step | null;
		declined: Step | null;
		prepared: Step | null;
		handedOver: Step | null;
		checked: Step | null;
		cancelled: Step | null;
	};
	dueAt: string | null;
	returnedAt: string | null;
	daysLate: number | null;
	rejectReason: string | null;
	/** Out and overdue only: replacement status of the request. */
	replacement?: 'pending' | 'replaced' | null;
}

export interface Paged<T> {
	rows: T[];
	total: number;
	page: number;
	perPage: number;
	pages: number;
}

export interface RegisterReport extends Paged<RegisterRow> {
	summary: {
		requests: number;
		walkIns: number;
		unitsBorrowed: number;
		returned: number;
		returnedOnTime: number;
		onTimeRate: number | null;
		overdueNow: number;
		missingUnits: number;
	};
	statusCounts: Record<string, number>;
}

export interface OutstandingReport {
	summary: {
		out: number;
		unitsOut: number;
		overdue: number;
		dueToday: number;
		lateReturns: number;
		notReturned: number;
		missingUnits: number;
		openReplacements: number;
	};
	out: RegisterRow[];
	late: RegisterRow[];
	/** Any date: requests whose replacement pieces are still owed. */
	openCases?: RegisterRow[];
}

export interface DamageCase {
	id: string;
	source: 'request' | 'walk_in';
	reference: string;
	requestId: string | null;
	student: Borrower;
	instructor?: string | null;
	type: 'damaged' | 'missing';
	itemId?: string | null;
	itemName: string;
	picture?: string | null;
	/** Pieces to bring back (lost × ratio). */
	quantity: number;
	/** Pieces lost or broken. */
	lost?: number;
	/** Pieces back for each one lost (3 = 1:3). */
	ratio?: number;
	received?: number;
	unitPrice?: number | null;
	receivedValue?: number | null;
	/** The replacement case, for request cases. */
	obligationId?: string | null;
	/** Units still to replace; null for walk-ins (not tracked). */
	outstanding: number | null;
	status: 'pending' | 'replaced' | 'recorded';
	incidentAt: string | null;
	dueAt: string | null;
	resolvedAt: string | null;
	notes: string | null;
}

export interface DamageChange {
	id: string;
	at: string | null;
	type: 'ratio' | 'price';
	actorName: string | null;
	actorRole: string | null;
	oldValue: string | null;
	newValue: string | null;
	note: string | null;
	caseId: string | null;
	reference: string | null;
	studentName: string | null;
	itemName: string | null;
}

export interface DamageReport {
	summary: {
		damaged: number;
		missing: number;
		open: number;
		replaced: number;
		unitsOwed: number;
		borrowedUnits: number;
		damagedUnits: number;
		missingUnits: number;
		damageRate: number;
		receivedUnits?: number;
		receivedValue?: number;
		changes?: number;
	};
	/** Every ratio or price change, naming who made it. */
	changes?: DamageChange[];
	cases: DamageCase[];
	topItems: { name: string; cases: number; units: number }[];
}

export type PeopleView = 'students' | 'classes' | 'instructors' | 'staff';

export interface StudentRow {
	id: string;
	name: string;
	photo?: string | null;
	number: string | null;
	class: string | null;
	timesBorrowed: number;
	units: number;
	lateReturns: number;
	notReturned: number;
	damagedOrLost: number;
	owed: number;
	lastBorrowedAt: string | null;
	trustScore: number | null;
	trustLabel: string | null;
	trustTier: string | null;
}

export interface ClassRow {
	id: string;
	label: string;
	instructors: string | null;
	students: number;
	requests: number;
	units: number;
	late: number;
	damaged: number;
	missing: number;
}

export interface InstructorRow {
	id: string;
	name: string;
	photo?: string | null;
	received: number;
	approved: number;
	declined: number;
	waiting: number;
	avgHoursToDecide: number | null;
}

export interface StaffRow {
	id: string;
	name: string;
	photo?: string | null;
	role: string;
	prepared: number;
	handedOver: number;
	returnsChecked: number;
	walkIns: number;
	equipmentChanges: number;
}

export interface PeopleReport<T = StudentRow | ClassRow | InstructorRow | StaffRow> {
	view: PeopleView;
	summary: Record<string, number>;
	/** Shown above every People view. staffActive is null for instructors. */
	overview?: { students: number; classes: number; instructorsApproved: number; staffActive: number | null };
	rows: T[];
	total: number;
	page?: number;
	perPage?: number;
	pages?: number;
}

export interface DonationRow {
	id: string;
	receipt: string | null;
	date: string | null;
	donor: string | null;
	itemName: string;
	itemId: string | null;
	picture?: string | null;
	quantity: number;
	unit: string | null;
	unitValue: number | null;
	total: number | null;
	addedTo: 'new' | 'existing';
	deedStatus: string | null;
	deed: string | null;
	encodedBy: string | null;
}

export interface DeedRow {
	id: string;
	reference: string;
	date: string | null;
	representative: string | null;
	program: string | null;
	orNumber: string | null;
	items: number;
	units: number;
	declaredTotal: number | null;
	files: number;
	signed: boolean;
	encodedBy: string | null;
}

export interface DonationsReport {
	summary: { donations: number; units: number; value: number; donors: number; deeds: number; unsigned: number };
	items: DonationRow[];
	deeds: DeedRow[];
}

// ── Fetching ──────────────────────────────────────────────────────────────────

const TOPICS: RealtimeTopic[] = [
	'borrow_request_change',
	'inventory_change',
	'replacement_obligation_change',
	'walk_in_change',
	'donation_change'
];

const cache = new QueryCache<unknown>({ topics: TOPICS, maxEntries: 80 });

/** What a clicked Borrowing summary card narrows the register to ('' = everything). */
export type RegisterFocus = '' | 'borrowed' | 'returned' | 'missing';
/**
 * A clicked Overview chart row or cell: the requests behind it. `label` says
 * what the list shows ("requests on Dec 4", "Declined requests").
 */
export interface RegisterDrill {
	label: string;
	status?: string;
	/** Days the requests were made (YYYY-MM-DD, inclusive). */
	dayFrom?: string;
	dayTo?: string;
	/** Weekday (1 = Sunday … 7 = Saturday) and hour, as in the heatmap. */
	dow?: number;
	hour?: number;
}

/** What a clicked Out and overdue card narrows the list to ('' = the whole list). */
export type OutFocus = '' | 'overdue' | 'returned_late' | 'missing' | 'replacement';

export function reportTableUrl(
	path: 'register' | 'outstanding' | 'damage' | 'people' | 'donations',
	scope: ReportScope,
	extra: Record<string, string | number | undefined> = {}
): string {
	const p = new URLSearchParams({ period: scope.period });
	if (scope.from) p.set('from', scope.from);
	if (scope.to) p.set('to', scope.to);
	if (scope.classCodeId) p.set('class_code_id', scope.classCodeId);
	if (scope.instructorId) p.set('instructor_id', scope.instructorId);
	if (scope.studentId) p.set('student_id', scope.studentId);
	if (scope.custodianId) p.set('custodian_id', scope.custodianId);
	for (const [k, v] of Object.entries(extra)) {
		if (v !== undefined && v !== '' && v !== null) p.set(k, String(v));
	}
	return `/api/reports/${path}?${p}`;
}

/** The cached copy of a report, if any, for an instant first paint. */
export function peekReportTable<T>(url: string): T | null {
	return cache.peek(url) as T | null;
}

export async function fetchReportTable<T>(url: string, force = false): Promise<T> {
	const data = await cache.fetch(
		url,
		async () => {
			const res = await fetch(force ? `${url}&_t=${Date.now()}` : url, {
				credentials: 'include',
				signal: AbortSignal.timeout(30000)
			});
			if (!res.ok) {
				const body = (await res.json().catch(() => ({}))) as { error?: string };
				throw new Error(await getApiErrorMessage(res, body.error ?? `Report request failed: ${res.status}`));
			}
			return (await res.json()) as unknown;
		},
		{ force }
	);
	return data as T;
}
