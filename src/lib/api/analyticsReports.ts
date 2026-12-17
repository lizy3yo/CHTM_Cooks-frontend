/**
 * Analytics Reports API Client
 * Client-side cache + SSE subscription for the custodian reports page.
 */

import { browser } from '$app/environment';
import { getApiErrorMessage } from './session';
import { subscribeToTopics, type RealtimeTopic } from './realtime';
import { QueryCache } from './queryCache';
import { seeded } from '$lib/ssr/pageSeed';

// ── Types ─────────────────────────────────────────────────────────────────────

export type AnalyticsPeriod = 'week' | 'month' | 'semester';

export interface RequestsOverTimePoint {
	date: string;
	count: number;
}

export interface StatusBreakdownItem {
	status: string;
	count: number;
}

export interface TurnaroundStats {
	avgApprovalHours: number;
	avgReleaseHours: number;
	avgReturnHours: number;
}

export interface OverdueRequest {
	_id: string;
	studentName: string;
	returnDate: string;
	daysOverdue: number;
	itemCount: number;
}

export interface PeakHeatmapPoint {
	dayOfWeek: number; // 1=Sun … 7=Sat
	hour: number;
	count: number;
}

export interface BorrowingAverages {
	avgItemsPerRequest: number;
	avgQuantityPerRequest: number;
	totalRequests: number;
}

export interface ItemBorrowed {
	id: string;
	name: string;
	category: string;
	picture?: string | null;
	totalQuantity: number;
	borrowCount: number;
}

export interface BorrowedItemEntry {
	id: string;
	requestId: string;
	requestDate: string;
	requestStatus: string;
	borrowDate?: string | null;
	returnDate?: string | null;
	returnedAt?: string | null;
	purpose?: string | null;
	itemId?: string | null;
	picture?: string | null;
	name: string;
	category: string;
	quantity: number;
	studentName: string;
	studentEmail: string;
}

export interface BorrowerEntry {
	_id: string;
	studentName: string;
	studentEmail: string;
	requestCount: number;
	totalItems: number;
}

export interface LossAndDamageSummary {
	todayTotal: number;
	todayMissing: number;
	todayDamaged: number;
	last7DaysTotal: number;
	last7DaysMissing: number;
	last7DaysDamaged: number;
	mtdTotal: number;
	mtdMissing: number;
	mtdDamaged: number;
	periodTotal: number;
	periodMissing: number;
	periodDamaged: number;
	/** Units the period's cases ask to replace, and how many were replaced. */
	periodUnits?: number;
	periodUnitsReplaced?: number;
	/** Units to replace × unit price (items without a price count as 0). */
	periodValue?: number;
	periodReplaced?: number;
	periodPending?: number;
	/** Units written off (disposed) in the period, and their value. */
	writtenOffUnits?: number;
	writtenOffValue?: number;
}

/** Requests in the period grouped by class or by instructor. */
export interface GroupBreakdownRow {
	id: string;
	label: string;
	requests: number;
	units: number;
	late: number;
	damaged: number;
	missing: number;
}

export interface ValuationCategory {
	category: string;
	items: number;
	/** Items with a unit price entered */
	priced: number;
	units: number;
	value: number;
}

export interface InventoryValuation {
	totals: { items: number; priced: number; units: number; value: number };
	categories: ValuationCategory[];
}

export interface UnusedItem {
	itemId: string;
	name: string;
	specification?: string | null;
	category: string;
	location?: string | null;
	owned: number;
	lastBorrowedAt: string | null;
}

export interface MovementSummaryRow {
	type: string;
	label: string;
	entries: number;
	unitsIn: number;
	unitsOut: number;
}

export interface LossAndDamageTrackingItem {
	_id: string;
	type: 'missing' | 'damaged';
	status: string;
	itemName: string;
	itemCategory: string;
	amount: number;
	amountPaid: number;
	incidentDate: string;
	resolutionDate?: string;
	resolutionType?: string;
	studentName: string;
	requestId: string;
	requestStatus?: string;
	requestCreatedAt?: string;
	requestReturnedAt?: string;
	daysToResolve?: number | null;
}

export interface MostBorrowedItem {
	id: string;
	name: string;
	category: string;
	totalBorrows: number;
	totalQuantity: number;
	/** What the server actually sends: times the item appeared on a request. */
	borrowCount?: number;
}

export interface ItemCurrentlyOut {
	_id: string;
	name: string;
	category: string;
	quantityOut: number;
	totalStock: number;
}

export interface DamageRateItem {
	id: string;
	name: string;
	category: string;
	totalInspected: number;
	damaged: number;
	missing: number;
	incidentRate: number;
}

export interface EomVarianceItem {
	_id: string;
	name: string;
	category: string;
	picture?: string | null;
	quantity: number;
	eomCount: number;
	variance: number;
}

export interface InventoryVarianceDriver {
	id: string;
	name: string;
	category: string;
	requestCount: number;
	totalBorrowedQuantity: number;
	latestRequestId: string;
	latestRequestDate: string;
	latestRequestStatus: string;
	studentName: string;
	studentEmail: string;
	studentProfilePhotoUrl: string | null;
}

export interface InventorySummary {
	currentCount: number;
	eomCount: number;
	variance: number;
	donations: number;
	requiredCount: number;
	lowStockCount: number;
	outOfStockCount?: number;
	/** Pieces at the repair shop right now. */
	underRepairUnits?: number;
	stockAdjustmentsAdded?: number;
	stockAdjustmentsDeducted?: number;
	stockAdjustmentsCount?: number;
}

export interface requiredInventoryItem {
	id: string;
	name: string;
	category: string;
	quantity: number;
	eomCount: number;
	variance: number;
	donations: number;
	status: string;
}

export interface StockAlert {
	_id: string;
	name: string;
	category: string;
	picture?: string;
	/** On the shelf now */
	quantity: number;
	/** low: at or below the reorder level · out: none on the shelf */
	status: string;
	itemId?: string;
	itemName?: string;
	specification?: string | null;
	location?: string | null;
	unit?: string | null;
	onShelf?: number;
	onLoan?: number;
	owned?: number;
	underRepair?: number;
	reorderLevel?: number | null;
	/** Units to buy to get back above the reorder level */
	suggestedOrder?: number | null;
}

export interface StockAdjustmentEntry {
	id: string;
	itemName: string;
	quantity: number;
	purpose: string;
	notes: string;
	createdAt: string;
	date: string;
	/** For the details window. */
	itemId?: string | null;
	picture?: string | null;
	adjustedBy?: string | null;
	adjustedByRole?: string | null;
	countBefore?: number | null;
	countAfter?: number | null;
}

export interface DonationRecord {
	id: string;
	receiptNumber: string;
	donorName: string;
	itemName: string;
	quantity: number;
	unit?: string | null;
	purpose?: string | null;
	notes?: string | null;
	inventoryAction: 'new_item' | 'add_to_existing';
	date?: string | null;
	createdAt: string;
	/** Declared cost of one unit, and of the whole donation; null when not declared. */
	unitCost?: number | null;
	totalValue?: number | null;
	deedStatus?: 'pending' | 'signed';
	/** For the details window: the item's photo and the deed it was given under. */
	inventoryItemId?: string | null;
	picture?: string | null;
	recordedBy?: string | null;
	deed?: {
		id: string;
		reference: string;
		representativeName: string;
		submitterEmail?: string | null;
		program?: string | null;
		dateDonated?: string | null;
		orNumber?: string | null;
		declaredTotal?: number | null;
		notes?: string | null;
		files: string[];
	} | null;
}

export interface ReplacementSummary {
	totalItemsPending: number; // Total items awaiting replacement
	totalItemsReplaced: number; // Total items already replaced
	totalObligations: number;
	pendingCount: number;
}

export interface ResolutionBreakdownItem {
	type: string;
	count: number;
	total: number;
	totalAmount?: number;
}

export interface ObligationByCategory {
	category: string;
	count: number;
	totalAmount: number;
	pendingAmount: number;
}

export interface MonthlyReplacementActivity {
	year: number;
	month: number;
	totalAmount: number; // Total items replaced this month
	collected?: number;
	count: number; // Number of obligations resolved
}

export interface DonationTotalPoint {
	year: number;
	month: number;
	itemName: string;
	count: number;
	totalQuantity: number;
}

export interface StudentRiskEntry {
	_id: string;
	studentName: string;
	studentEmail: string;
	profilePhotoUrl: string | null;
	trustTier?: 'excellent' | 'good' | 'fair' | 'poor' | 'critical';
	trustTierLabel?: string;
	duplicateCount?: number;
	totalPenalties?: number;
	totalBonuses?: number;
	requestsTotal?: number;
	requestsReturned?: number;
	activeObligations?: number;
	dataQuality?: {
		inspectionCoverage: number;
		returnTimestampCoverage: number;
		inspectedReturnCount: number;
		returnedCount: number;
	};
	totalBalance?: number;
	incidents?: number;
	missingCount?: number;
	damagedCount?: number;
	overdueCount?: number;
	daysOverdue?: number;
	totalItems?: number;
	cleanItems?: number;
	trustScore?: number;
}

export interface WalkInSummary {
	total: number;
	out: number;
	returned: number;
	issues: number;
	itemsOut: number;
	uniquePeople: number;
}

export interface WalkInReportTransaction {
	id: string;
	studentName: string;
	studentId: string;
	email: string;
	classCode: string;
	purpose: string;
	usageLocation: string;
	borrowDate: string;
	returnDate: string;
	status: 'borrowed' | 'returned' | 'missing';
	returnedAt?: string | null;
	notes?: string | null;
	items: { name: string; quantity: number; category: string; picture?: string | null; inspectionStatus?: string | null }[];
}

export interface AnalyticsReport {
	meta: {
		period: AnalyticsPeriod;
		from: string;
		to: string;
		generatedAt: string;
		filtersLabel?: string;
	};
	borrowRequests: {
		requestsOverTime: RequestsOverTimePoint[];
		statusBreakdown: StatusBreakdownItem[];
		turnaround: TurnaroundStats;
		overdueCount: number;
		overdueRequests: OverdueRequest[];
		peakHeatmap: PeakHeatmapPoint[];
		borrowingAverages: BorrowingAverages;
		itemsBorrowed: ItemBorrowed[];
		itemEntries: BorrowedItemEntry[];
		borrowers: BorrowerEntry[];
		byClass?: GroupBreakdownRow[];
		byInstructor?: GroupBreakdownRow[];
	};
	lossAndDamage: {
		summary: LossAndDamageSummary;
		tracking: LossAndDamageTrackingItem[];
	};
	inventory: {
		summary: InventorySummary;
		requiredItems: requiredInventoryItem[];
		mostBorrowedItems: MostBorrowedItem[];
		itemsCurrentlyOut: ItemCurrentlyOut[];
		damageRateItems: DamageRateItem[];
		eomVariance: EomVarianceItem[];
		varianceDrivers: InventoryVarianceDriver[];
		stockAlerts: StockAlert[];
		stockAdjustments: StockAdjustmentEntry[];
		donationRecords: DonationRecord[];
		valuation?: InventoryValuation;
		unusedItems?: UnusedItem[];
		movementSummary?: MovementSummaryRow[];
	};
	replacement: {
		summary: ReplacementSummary;
		resolutionBreakdown: ResolutionBreakdownItem[];
		avgResolutionDays: number;
		obligationsByCategory: ObligationByCategory[];
		monthlyActivity: MonthlyReplacementActivity[];
		donationTotals: DonationTotalPoint[];
	};
	studentRisk: {
		repeatOffenders: StudentRiskEntry[];
		highIncidentStudents: StudentRiskEntry[];
		overdueStudents: StudentRiskEntry[];
		trustScores: StudentRiskEntry[];
	};
	walkIns: {
		summary: WalkInSummary;
		transactions: WalkInReportTransaction[];
	};
}

/**
 * Everything a report is computed from. When any of these move, the realtime
 * hub marks the cached reports stale; they stay on screen and are recomputed
 * the next time one is asked for.
 */
const ANALYTICS_TOPICS: RealtimeTopic[] = [
	'borrow_request_change',
	'inventory_change',
	'replacement_obligation_change',
	'walk_in_change',
	'donation_change'
];

const CLIENT_CACHE_VERSION = 'v14';
const cache = new QueryCache<AnalyticsReport>({ topics: ANALYTICS_TOPICS, maxEntries: 60 });

function buildAnalyticsCacheKey(period: AnalyticsPeriod, from?: string, to?: string, classCodeId?: string, instructorId?: string, studentId?: string, custodianId?: string): string {
	return `analytics:${CLIENT_CACHE_VERSION}:${period}:${from ?? ''}:${to ?? ''}:${classCodeId ?? ''}:${instructorId ?? ''}:${studentId ?? ''}:${custodianId ?? ''}`;
}

/** Flag every cached report as out of date; the next read recomputes it. */
export function clearAnalyticsCache(): void {
	cache.markStale();
	summaryCache.markStale();
}

function analyticsQuery(opts: FetchAnalyticsOptions): URLSearchParams {
	const { period = 'month', from, to, classCodeId, instructorId, studentId, custodianId } = opts;
	const params = new URLSearchParams({ period });
	if (from) params.set('from', from);
	if (to) params.set('to', to);
	if (classCodeId) params.set('class_code_id', classCodeId);
	if (instructorId) params.set('instructor_id', instructorId);
	if (studentId) params.set('student_id', studentId);
	if (custodianId) params.set('custodian_id', custodianId);
	return params;
}

/** URL of the full analytics report read (no `_t` cache-buster). */
export function analyticsReportUrl(opts: FetchAnalyticsOptions = {}): string {
	return `/api/reports/analytics?${analyticsQuery(opts)}`;
}

/** URL of the lightweight analytics summary read (no `_t` cache-buster). */
export function analyticsSummaryUrl(opts: FetchAnalyticsOptions = {}): string {
	return `/api/reports/analytics/summary?${analyticsQuery(opts)}`;
}

export function peekCachedAnalytics(opts: FetchAnalyticsOptions = {}): AnalyticsReport | null {
	const { period = 'month', from, to, classCodeId, instructorId, studentId, custodianId } = opts;
	const cacheKey = buildAnalyticsCacheKey(period, from, to, classCodeId, instructorId, studentId, custodianId);
	const cached = cache.peek(cacheKey);
	if (cached) return cached;
	const seed = seeded<AnalyticsReport>(analyticsReportUrl(opts));
	return seed ? normalizeAnalyticsReport(seed) : null;
}

// Lightweight summary cache (stale-while-revalidate friendly)
const SUMMARY_CACHE_VERSION = 'sv1';
const summaryCache = new QueryCache<Partial<AnalyticsReport>>({
	topics: ANALYTICS_TOPICS,
	maxEntries: 60
});

function buildAnalyticsSummaryCacheKey(period: AnalyticsPeriod, from?: string, to?: string, classCodeId?: string, instructorId?: string, studentId?: string, custodianId?: string): string {
	return `analytics:summary:${SUMMARY_CACHE_VERSION}:${period}:${from ?? ''}:${to ?? ''}:${classCodeId ?? ''}:${instructorId ?? ''}:${studentId ?? ''}:${custodianId ?? ''}`;
}

export function peekCachedAnalyticsSummary(opts: FetchAnalyticsOptions = {}): Partial<AnalyticsReport> | null {
	const { period = 'month', from, to, classCodeId, instructorId, studentId, custodianId } = opts;
	const cacheKey = buildAnalyticsSummaryCacheKey(period, from, to, classCodeId, instructorId, studentId, custodianId);
	return summaryCache.peek(cacheKey) ?? seeded<Partial<AnalyticsReport>>(analyticsSummaryUrl(opts));
}

export async function fetchAnalyticsSummary(opts: FetchAnalyticsOptions = {}): Promise<Partial<AnalyticsReport>> {
	const { period = 'month', from, to, classCodeId, instructorId, studentId, custodianId, forceRefresh = false } = opts;
	const cacheKey = buildAnalyticsSummaryCacheKey(period, from, to, classCodeId, instructorId, studentId, custodianId);

	let url = analyticsSummaryUrl(opts);
	if (forceRefresh) url += `&_t=${Date.now()}`;

	return summaryCache.fetch(
		cacheKey,
		async () => {
			const res = await fetch(url, {
				credentials: 'include',
				signal: AbortSignal.timeout(15000)
			});

			if (!res.ok) {
				const body = await res.json().catch(() => ({})) as { error?: string };
				throw new Error(await getApiErrorMessage(res, body.error ?? `Summary request failed: ${res.status}`));
			}

			return (await res.json()) as Partial<AnalyticsReport>;
		},
		{ force: forceRefresh }
	);
}

// ── API ───────────────────────────────────────────────────────────────────────

export interface FetchAnalyticsOptions {
	period?: AnalyticsPeriod;
	from?: string;
	to?: string;
	classCodeId?: string;
	instructorId?: string;
	studentId?: string;
	custodianId?: string;
	forceRefresh?: boolean;
}

function normalizeAnalyticsReport(raw: AnalyticsReport): AnalyticsReport {
	const inventory = raw.inventory ?? ({} as AnalyticsReport['inventory']);
	const replacement = raw.replacement ?? ({} as AnalyticsReport['replacement']);
	const borrowRequests = raw.borrowRequests ?? ({} as AnalyticsReport['borrowRequests']);
	const lossAndDamage = raw.lossAndDamage ?? ({} as AnalyticsReport['lossAndDamage']);

	return {
		...raw,
		borrowRequests: {
			...borrowRequests,
			requestsOverTime: borrowRequests.requestsOverTime ?? [],
			statusBreakdown: borrowRequests.statusBreakdown ?? [],
			turnaround: borrowRequests.turnaround ?? { avgApprovalHours: 0, avgReleaseHours: 0, avgReturnHours: 0 },
			overdueCount: borrowRequests.overdueCount ?? 0,
			overdueRequests: borrowRequests.overdueRequests ?? [],
			peakHeatmap: borrowRequests.peakHeatmap ?? [],
			borrowingAverages: borrowRequests.borrowingAverages ?? { avgItemsPerRequest: 0, avgQuantityPerRequest: 0, totalRequests: 0 },
			itemsBorrowed: borrowRequests.itemsBorrowed ?? [],
			itemEntries: borrowRequests.itemEntries ?? [],
			borrowers: borrowRequests.borrowers ?? [],
			byClass: borrowRequests.byClass ?? [],
			byInstructor: borrowRequests.byInstructor ?? []
		},
		lossAndDamage: {
			summary: lossAndDamage.summary ?? {
				todayTotal: 0,
				todayMissing: 0,
				todayDamaged: 0,
				last7DaysTotal: 0,
				last7DaysMissing: 0,
				last7DaysDamaged: 0,
				mtdTotal: 0,
				mtdMissing: 0,
				mtdDamaged: 0,
				periodTotal: 0,
				periodMissing: 0,
				periodDamaged: 0
			},
			tracking: lossAndDamage.tracking ?? []
		},
		inventory: {
			...inventory,
			summary: inventory.summary ?? {
				currentCount: 0,
				eomCount: 0,
				variance: 0,
				donations: 0,
				requiredCount: 0,
				lowStockCount: 0,
				outOfStockCount: 0,
				stockAdjustmentsAdded: 0,
				stockAdjustmentsDeducted: 0,
				stockAdjustmentsCount: 0
			},
			requiredItems: inventory.requiredItems ?? [],
			mostBorrowedItems: inventory.mostBorrowedItems ?? [],
			itemsCurrentlyOut: inventory.itemsCurrentlyOut ?? [],
			damageRateItems: inventory.damageRateItems ?? [],
			eomVariance: inventory.eomVariance ?? [],
			varianceDrivers: inventory.varianceDrivers ?? [],
			stockAlerts: inventory.stockAlerts ?? [],
			stockAdjustments: inventory.stockAdjustments ?? [],
			donationRecords: inventory.donationRecords ?? [],
			valuation: inventory.valuation ?? { totals: { items: 0, priced: 0, units: 0, value: 0 }, categories: [] },
			unusedItems: inventory.unusedItems ?? [],
			movementSummary: inventory.movementSummary ?? []
		},
		replacement: {
			...replacement,
			summary: replacement.summary ?? {
				totalItemsPending: 0,
				totalItemsReplaced: 0,
				totalObligations: 0,
				pendingCount: 0
			},
			resolutionBreakdown: (replacement.resolutionBreakdown ?? []).map((row) => ({
				...row,
				totalAmount: row.totalAmount ?? row.total ?? 0
			})),
			monthlyActivity: (replacement.monthlyActivity ?? []).map((row) => ({
				...row,
				totalAmount: row.totalAmount ?? row.collected ?? 0
			})),
			donationTotals: replacement.donationTotals ?? [],
			obligationsByCategory: replacement.obligationsByCategory ?? [],
			avgResolutionDays: replacement.avgResolutionDays ?? 0
		},
		walkIns: {
			summary: raw.walkIns?.summary ?? {
				total: 0,
				out: 0,
				returned: 0,
				issues: 0,
				itemsOut: 0,
				uniquePeople: 0
			},
			transactions: raw.walkIns?.transactions ?? []
		}
	};
}

export async function fetchAnalytics(opts: FetchAnalyticsOptions = {}): Promise<AnalyticsReport> {
	const { period = 'month', from, to, classCodeId, instructorId, studentId, custodianId, forceRefresh = false } = opts;
	const cacheKey = buildAnalyticsCacheKey(period, from, to, classCodeId, instructorId, studentId, custodianId);

	console.log('[Analytics API] Fetching analytics...', { period, from, to, classCodeId, instructorId, studentId, custodianId, forceRefresh });

	let url = analyticsReportUrl(opts);
	if (forceRefresh) url += `&_t=${Date.now()}`;

	const load = async (): Promise<AnalyticsReport> => {
		// Retry logic for transient failures
		let lastError: Error | null = null;
		const maxRetries = 1; // Reduced from 2

		for (let attempt = 0; attempt <= maxRetries; attempt++) {
			try {
				console.log('[Analytics API] Fetching from server, attempt', attempt + 1);
				const fetchStart = Date.now();
				const res = await fetch(url, {
					credentials: 'include',
					signal: AbortSignal.timeout(60000) // Increased to 60 seconds
				});

				console.log('[Analytics API] Fetch completed in', Date.now() - fetchStart, 'ms, status:', res.status);

				if (!res.ok) {
					const body = await res.json().catch(() => ({})) as { error?: string };
					throw new Error(
						await getApiErrorMessage(res, body.error ?? `Analytics request failed: ${res.status}`)
					);
				}

				const data = normalizeAnalyticsReport((await res.json()) as AnalyticsReport);
				console.log('[Analytics API] Data normalized successfully');
				return data;
			} catch (error) {
				console.error('[Analytics API] Fetch error:', error);
				lastError = error instanceof Error ? error : new Error(String(error));

				// Don't retry on client errors (4xx) or last attempt
				if (attempt === maxRetries || (error instanceof Error && error.message.includes('4'))) {
					break;
				}

				// Wait before retry (exponential backoff)
				await new Promise((resolve) => setTimeout(resolve, Math.pow(2, attempt) * 1000));
			}
		}

		throw lastError ?? new Error('Analytics request failed');
	};

	return cache.fetch(cacheKey, load, { force: forceRefresh });
}

// ── Live updates ──────────────────────────────────────────────────────────────

/**
 * Run `onRefresh` when anything a report is built from changes.
 *
 * Rides the shared realtime hub — no stream or poll of its own. Only a real
 * change triggers it: the report is the heaviest read in the app, so it is
 * never refetched merely because the connection was re-established. Changes
 * made while no report page was open are not lost either: the hub marks the
 * cached reports stale as they happen, so the next read is fresh.
 */
export function subscribeToAnalyticsChanges(onRefresh: () => void): () => void {
	if (!browser) return () => {};

	let refreshTimer: ReturnType<typeof setTimeout> | null = null;

	const unsubscribe = subscribeToTopics(ANALYTICS_TOPICS, (reason) => {
		if (reason !== 'change' || refreshTimer) return;

		// One refetch for a burst of related changes.
		refreshTimer = setTimeout(() => {
			refreshTimer = null;
			onRefresh();
		}, 300);
	});

	return () => {
		unsubscribe();
		if (refreshTimer) clearTimeout(refreshTimer);
	};
}
