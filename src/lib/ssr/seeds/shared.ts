import type { PageSeedSpec } from './index';
import { operationsOverviewUrl } from '$lib/api/operationsDashboard';
import { analyticsReportUrl, analyticsSummaryUrl } from '$lib/api/analyticsReports';
import { walkInsListUrl } from '$lib/api/walkInTransactions';
import { donationsListUrl } from '$lib/api/donations';
import { usersListUrl } from '$lib/api/users';
import { inventoryActivityLogsUrl } from '$lib/api/inventoryActivityLogs';
import { borrowRequestsListUrl } from '$lib/api/borrowRequests';
import { inventoryItemsListUrl, inventoryCategoriesUrl } from '$lib/api/inventory';

/**
 * Seed lists for the components several roles share. Dates are computed
 * exactly as each component computes them (the server runs in the school's
 * time zone, see hooks.server.ts), so the URLs match the browser's.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const localISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** OperationsDashboard (admin, custodian dashboards). Mirrors its getMonthRange(). */
export const OPERATIONS_DASHBOARD = () => {
	const now = new Date();
	return [
		operationsOverviewUrl(),
		analyticsReportUrl({
			period: 'month',
			from: localISO(new Date(now.getFullYear(), now.getMonth(), 1)),
			to: localISO(now)
		})
	];
};

/** ReportsAnalytics default view: this month to date, overview tab. */
export const REPORTS = () => {
	const now = new Date();
	const range = {
		period: 'month' as const,
		from: localISO(new Date(now.getFullYear(), now.getMonth(), 1)),
		to: localISO(now)
	};
	return [analyticsReportUrl(range), analyticsSummaryUrl(range)];
};

/** AlternativeTransactions: walk-ins and donations. */
export const TRANSACTIONS = () => [
	walkInsListUrl({ limit: 500 }),
	donationsListUrl({ limit: 500 })
];

/**
 * RequestHistoryDashboard: requests, student directory, adjustments. About
 * 1 MB of JSON, so it is streamed rather than rendered: the page shell arrives
 * at once and the data lands without a second round trip.
 */
export const HISTORY: PageSeedSpec = {
	render: () => [],
	later: () => [
		borrowRequestsListUrl({ limit: 1000 }),
		usersListUrl({ role: 'student', limit: 1000 }),
		donationsListUrl({ limit: 500 }),
		inventoryActivityLogsUrl({ limit: 500 })
	]
};

/** Inventory pages' default view: first page of items (archived included) + categories. */
export const INVENTORY = () => [
	inventoryItemsListUrl({ includeArchived: true, page: 1, limit: 500 }),
	inventoryCategoriesUrl({ includeArchived: true })
];
