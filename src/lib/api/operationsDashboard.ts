import { getApiErrorMessage } from './session';
import { QueryCache } from './queryCache';
import { seeded } from '$lib/ssr/pageSeed';

/**
 * Live operational snapshot for staff dashboards — `GET /api/dashboard/operations`.
 *
 * Every figure is the state of the storeroom right now (not scoped to a
 * reporting period), so it always agrees with the requests pages.
 */

export interface OperationsQueueItem {
	id: string;
	status: string;
	studentId: string;
	studentName: string | null;
	studentPhotoUrl: string | null;
	instructorName: string | null;
	itemCount: number;
	borrowDate: string | null;
	returnDate: string | null;
	createdAt: string | null;
	isOverdue: boolean;
}

/** One request in the "Needs you now" list. */
export interface DashboardTask {
	id: string;
	kind: 'overdue' | 'check' | 'prepare' | 'pickup';
	status: string;
	studentId: string | null;
	studentName: string | null;
	studentPhotoUrl: string | null;
	classLabel: string | null;
	pieces: number;
	borrowDate: string | null;
	returnDate: string | null;
	daysOverdue: number;
}

export interface WatchedStudent {
	studentId: string;
	studentName: string;
	studentPhotoUrl: string | null;
	studentNumber: string | null;
	overdueDays: number;
	overduePieces: number;
	owes: number;
	owesItem: string | null;
	lateTimes: number;
}

export interface StockRow {
	id: string;
	name: string;
	category: string | null;
	specification: string | null;
	picture: string | null;
	onShelf: number;
	owned: number;
	reorderLevel: number;
	level: 'out' | 'low';
}

export interface EquipmentOutRow {
	id: string | null;
	name: string;
	category: string | null;
	picture: string | null;
	out: number;
	owned: number;
	overdue: number;
	studentCount: number;
	students: { name: string | null; photoUrl: string | null }[];
}

export interface MostBorrowedRow {
	id: string | null;
	name: string;
	category: string | null;
	picture: string | null;
	pieces: number;
	/** Pieces compared with the month before. */
	change: number;
}

export interface OperationsOverview {
	pipeline: {
		underReview: number;
		appeals: number;
		approved: number;
		readyForPickup: number;
		borrowed: number;
		pendingReturn: number;
		unresolved: number;
		overdue: number;
	};
	itemsOut: number;
	replacementsPending: number;
	/** Stock needing attention; absent from older servers. */
	stock?: {
		low: number;
		out: number;
		underRepair: number;
		countsAwaitingApproval: number;
	};
	queues: {
		underReview: OperationsQueueItem[];
		approved: OperationsQueueItem[];
		readyForPickup: OperationsQueueItem[];
		borrowed: OperationsQueueItem[];
	};
	/** The redesigned cards. Each is null when its read failed (or on an older server). */
	kpiHistory?: Record<'underReview' | 'approved' | 'out' | 'overdue' | 'replacements', number[]> | null;
	tasks?: { counts: Record<DashboardTask['kind'], number>; rows: Record<DashboardTask['kind'], DashboardTask[]> } | null;
	watch?: { counts: { all: number; overdue: number; replace: number; late: number }; rows: WatchedStudent[]; avgDaysToSettle: number | null } | null;
	stockRows?: StockRow[] | null;
	equipmentOut?: { pieces: number; students: number; overdueItems: number; rows: EquipmentOutRow[] } | null;
	mostBorrowed?: { thisMonth: MostBorrowedRow[]; lastMonth: MostBorrowedRow[] } | null;
	trend?: { current: { date: string; pieces: number }[]; previous: { date: string; pieces: number }[] } | null;
	walkInsOut?: number | null;
	generatedAt: string;
}

const SNAPSHOT_KEY = 'overview';

/**
 * A revisit paints from this instantly. The realtime hub marks it stale the
 * moment a request or replacement case changes; "overdue" also moves with the
 * clock alone, so it is never trusted for more than a minute regardless.
 */
const snapshotCache = new QueryCache<OperationsOverview>({
	topics: ['borrow_request_change', 'replacement_obligation_change', 'inventory_change'],
	staleAfterMs: 60_000
});

/** URL of the operations snapshot read. */
export function operationsOverviewUrl(): string {
	return '/api/dashboard/operations';
}

export function peekCachedOperationsOverview(): OperationsOverview | null {
	return snapshotCache.peek(SNAPSHOT_KEY) ?? seeded<OperationsOverview>(operationsOverviewUrl());
}

export async function fetchOperationsOverview(
	options: { forceRefresh?: boolean } = {}
): Promise<OperationsOverview> {
	// Concurrent callers (e.g. several realtime events at once) share one request.
	return snapshotCache.fetch(
		SNAPSHOT_KEY,
		async () => {
			const res = await fetch(operationsOverviewUrl(), {
				credentials: 'include',
				cache: 'no-store'
			});
			const body = (await res.json().catch(() => ({}))) as OperationsOverview & { error?: string };
			if (!res.ok) {
				throw new Error(await getApiErrorMessage(res, body.error ?? `Request failed: ${res.status}`));
			}
			return body;
		},
		{ force: options.forceRefresh }
	);
}
