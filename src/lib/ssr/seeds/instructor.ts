import type { RoleSeeds } from './index';
import { HISTORY, INVENTORY, REPORTS, TRANSACTIONS } from './shared';
import { borrowRequestsListUrl } from '$lib/api/borrowRequests';
import { notificationsListUrl } from '$lib/api/notifications';
import { inventoryActivityLogsUrl } from '$lib/api/inventoryActivityLogs';
import { analyticsReportUrl } from '$lib/api/analyticsReports';
import { catalogUrl } from '$lib/api/catalog';
import { profileUrl } from '$lib/api/profile';

/** Support tickets (raw fetch on the help/support pages). */
const SUPPORT = '/api/support';

/** Server-rendered reads for instructor pages (see ./index.ts). */
export const instructorSeeds: RoleSeeds = {
	// Top bar: notification bell.
	layout: () => [notificationsListUrl(5, 0)],
	pages: {
		'/(protected)/instructor/reports': REPORTS,
		'/(protected)/instructor/transactions': TRANSACTIONS,
		'/(protected)/instructor/history': HISTORY,
		'/(protected)/instructor/inventory': INVENTORY,
		// The full request list (~700 KB) is streamed, not rendered.
		'/(protected)/instructor/requests': {
			render: () => [],
			later: () => [borrowRequestsListUrl({ limit: 1000 })]
		},
		'/(protected)/instructor/notifications': () => [notificationsListUrl(200, 0)],
		'/(protected)/instructor/account/activity-logs': {
			render: () => [inventoryActivityLogsUrl({ page: 1, limit: 10 })],
			later: () => [
				borrowRequestsListUrl({
					statuses: ['returned', 'resolved', 'cancelled', 'rejected'],
					page: 1,
					limit: 10
				})
			]
		},
		'/(protected)/instructor/dashboard': () => [
			analyticsReportUrl({ period: 'semester' }),
			borrowRequestsListUrl({
				statuses: [
					'pending_instructor',
					'approved_instructor',
					'ready_for_pickup',
					'borrowed',
					'pending_return'
				],
				limit: 50
			})
		],
		'/(protected)/instructor/catalog': () => [
			catalogUrl({ availability: 'all', sortBy: 'name', page: 1, limit: 20 })
		],
		'/(protected)/instructor/account/profile': () => [profileUrl()],
		'/(protected)/instructor/account/help': () => [SUPPORT]
	}
};
