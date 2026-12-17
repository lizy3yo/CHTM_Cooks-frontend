/**
 * Reads for the superadmin, instructor and student dashboards
 * (`/api/dashboard/{role}`, RoleDashboardController). Each figure is scoped on
 * the server: the whole system for the superadmin, the instructor's own classes
 * and students, the student's own requests.
 *
 * Same pattern as the operations snapshot: a QueryCache marked stale by the
 * realtime topics that can change it, plus the server-rendered seed for the
 * first paint (see `/ssr/seeds`).
 */
import { getApiErrorMessage } from '$lib/api/session';
import { QueryCache } from '$lib/api/queryCache';
import { seeded } from '$lib/ssr/pageSeed';

/** One number card of the dashboard strip (KpiStrip). */
export interface Kpi {
	key: string;
	label: string;
	value: number | string;
	hint: string;
	tone?: 'neutral' | 'attention' | 'critical' | 'good';
	href?: string | null;
	/** Small line, oldest first. */
	spark?: number[] | null;
	color?: string;
	/** Whether a rise is good news (colours the change); `null` keeps it grey. */
	goodUp?: boolean | null;
	/** Ready-made change text, instead of the last two points of `spark`. */
	delta?: { text: string; cls?: string; title?: string } | null;
	title?: string;
}

export interface SeriesPoint {
	date: string;
	value: number;
}
export interface Series {
	current: SeriesPoint[];
	previous: SeriesPoint[];
}

export interface ClassRow {
	id: string;
	code: string;
	label: string;
	courseCode: string;
	courseName: string;
	section: string;
	semester: string;
	academicYear: string;
	enrolled: number;
	max: number;
	out?: number;
	piecesOut?: number;
}

// ── Superadmin ──────────────────────────────────────────────────────────

export interface SaUserRow {
	id: string;
	name: string;
	email: string;
	role: string;
	photoUrl: string | null;
	createdAt: string | null;
}
export interface SaTaskRow {
	kind: 'sec' | 'help' | 'ppl';
	type: 'address' | 'locked' | 'ticket' | 'no_class' | 'full_class' | 'dormant';
	id: string;
	name: string;
	photoUrl?: string | null;
	sub: string;
	detail: string;
	unread?: number;
	at?: string;
}
export interface SuperadminDashboard {
	users: {
		total: number;
		byRole: Record<'student' | 'instructor' | 'custodian' | 'admin' | 'superadmin', number>;
		inactive: number;
		joinedThisMonth: number;
		history: number[];
		newest: Record<'all' | 'student' | 'instructor' | 'custodian', SaUserRow[]>;
	} | null;
	sessions: { active: number; history: number[]; idleTimeoutMinutes: number | null } | null;
	classes: { active: number; studentsEnrolled: number; avgPerClass: number | null; history: number[]; filling: ClassRow[] } | null;
	requests: { thisMonth: number; today: number; history: number[] } | null;
	signIns: Series | null;
	tasks: {
		counts: Record<'sec' | 'help' | 'ppl', number>;
		rows: Record<'sec' | 'help' | 'ppl', SaTaskRow[]>;
		studentsWithoutClass: number;
	} | null;
	security: {
		ranAt: string | null;
		riskLevel: 'low' | 'medium' | 'high' | null;
		passed: number | null;
		total: number | null;
		findings: { title: string; severity: string | null; detail: string }[];
		blockedIps: number;
		failedSignIns24h: number;
	} | null;
	generatedAt: string;
}

// ── Instructor ──────────────────────────────────────────────────────────

export interface InTaskRow {
	id: string;
	kind: 'approve' | 'appeal' | 'overdue';
	status: string;
	studentId: string | null;
	studentName: string | null;
	studentPhotoUrl: string | null;
	classLabel: string | null;
	pieces: number;
	borrowDate: string | null;
	returnDate: string | null;
	createdAt: string | null;
	appealReason: string | null;
	daysOverdue: number;
}
export interface InWatchRow {
	studentId: string;
	studentName: string;
	studentPhotoUrl: string | null;
	classLabel: string | null;
	overdueDays: number;
	overduePieces: number;
	owes: number;
	owesItem: string | null;
	lateTimes: number;
}
export interface InstructorDashboard {
	pipeline: {
		waiting: number;
		appeals: number;
		approved: number;
		ready: number;
		borrowed: number;
		pendingReturn: number;
		missing: number;
		overdue: number;
		piecesOut: number;
		studentsOut: number;
	};
	students: { total: number; classes: number };
	kpiHistory: Record<'waiting' | 'preparing' | 'out' | 'overdue' | 'students', number[]> | null;
	trend: Series | null;
	tasks: { counts: Record<InTaskRow['kind'], number>; rows: Record<InTaskRow['kind'], InTaskRow[]> } | null;
	watch: { counts: { all: number; overdue: number; replace: number; late: number }; rows: InWatchRow[] } | null;
	mostBorrowed: { id: string | null; name: string; category: string | null; picture: string | null; pieces: number; change: number }[] | null;
	classes: ClassRow[] | null;
	equipmentOut: {
		pieces: number;
		students: number;
		rows: { id: string | null; name: string; category: string | null; picture: string | null; out: number; owned: number; overdue: number }[];
	} | null;
	semester: { startDate: string; label: string };
	generatedAt: string;
}

// ── Student ─────────────────────────────────────────────────────────────

export interface StudentDashboard {
	trust: { weekly: { week: string; score: number }[]; daily: number[] };
	replacements: {
		pending: { id: string; requestId: string; itemName: string; quantity: number; type: 'missing' | 'damaged'; dueDate: string | null }[];
		history: number[];
	};
	booking: { earliest: string; latest: string };
	semester: { startDate: string; label: string };
	generatedAt: string;
}

// ── Reads ───────────────────────────────────────────────────────────────

type Role = 'superadmin' | 'instructor' | 'student';

const caches = {
	superadmin: new QueryCache<SuperadminDashboard>({
		topics: ['user_change', 'class_code_change', 'borrow_request_change', 'support_change'],
		staleAfterMs: 60_000
	}),
	instructor: new QueryCache<InstructorDashboard>({
		topics: ['borrow_request_change', 'class_code_change', 'replacement_obligation_change'],
		staleAfterMs: 60_000
	}),
	student: new QueryCache<StudentDashboard>({
		topics: ['borrow_request_change', 'replacement_obligation_change'],
		staleAfterMs: 120_000
	})
};

type DashboardOf<R extends Role> = R extends 'superadmin' ? SuperadminDashboard : R extends 'instructor' ? InstructorDashboard : StudentDashboard;

/** URL of a role's dashboard read (also the SSR seed key). */
export function roleDashboardUrl(role: Role): string {
	return `/api/dashboard/${role}`;
}

export function peekRoleDashboard<R extends Role>(role: R): DashboardOf<R> | null {
	const cache = caches[role] as unknown as QueryCache<DashboardOf<R>>;
	return cache.peek('d') ?? seeded<DashboardOf<R>>(roleDashboardUrl(role));
}

export async function fetchRoleDashboard<R extends Role>(role: R, options: { forceRefresh?: boolean } = {}): Promise<DashboardOf<R>> {
	const cache = caches[role] as unknown as QueryCache<DashboardOf<R>>;
	return cache.fetch(
		'd',
		async () => {
			const res = await fetch(roleDashboardUrl(role), { credentials: 'include', cache: 'no-store' });
			const body = (await res.json().catch(() => ({}))) as DashboardOf<R> & { error?: string };
			if (!res.ok) throw new Error(await getApiErrorMessage(res, body.error ?? `Request failed: ${res.status}`));
			return body;
		},
		{ force: options.forceRefresh }
	);
}

// ── Small shared helpers ────────────────────────────────────────────────

/** "Good morning" / "Good afternoon" / "Good evening". */
export function greetingFor(d: Date): string {
	const h = d.getHours();
	return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** "Dec 7" or, with `weekday`, "Mon, Dec 7" for a yyyy-mm-dd day. */
export function shortDay(ymd: string, weekday = false): string {
	const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
	return new Date(y, m - 1, d).toLocaleDateString('en-US', weekday ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });
}

/** Percent change of `cur` against `prev`, or null when there is nothing to compare. */
export function pctChange(cur: number, prev: number): number | null {
	return prev ? Math.round(((cur - prev) / prev) * 100) : null;
}

/** Request code shown everywhere, e.g. REQ-000123. */
export function reqCode(id: string): string {
	return `REQ-${id.slice(-6).toUpperCase()}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
