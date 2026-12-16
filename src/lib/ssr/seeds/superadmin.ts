import type { RoleSeeds } from './index';
import { HISTORY, INVENTORY, OPERATIONS_DASHBOARD, REPORTS, TRANSACTIONS } from './shared';
import { borrowRequestsListUrl } from '$lib/api/borrowRequests';
import { notificationsListUrl } from '$lib/api/notifications';
import { inventoryActivityLogsUrl } from '$lib/api/inventoryActivityLogs';
import { replacementObligationsListUrl } from '$lib/api/replacementObligations';
import { authAuditEventsUrl } from '$lib/api/authAuditEvents';
import { requestAuditEventsUrl } from '$lib/api/requestAuditEvents';
import { analyticsReportUrl } from '$lib/api/analyticsReports';
import { profileUrl } from '$lib/api/profile';
import { usersListUrl } from '$lib/api/users';
import { classCodeStatsUrl, classCodesListUrl } from '$lib/api/classCodes';
import { inventoryItemsListUrl } from '$lib/api/inventory';
import { operationsOverviewUrl } from '$lib/api/operationsDashboard';

/** Support tickets (raw fetch on the help/support pages). */
const SUPPORT = '/api/support';
const USER_ROLES = ['student', 'instructor', 'custodian', 'superadmin', 'admin'] as const;

/** Server-rendered reads for superadmin pages (see ./index.ts). */
export const superadminSeeds: RoleSeeds = {
	// Top bar: notification bell.
	layout: () => [notificationsListUrl(5, 0)],
	pages: {
		'/(protected)/superadmin/analytics': REPORTS,
		'/(protected)/superadmin/transactions': TRANSACTIONS,
		'/(protected)/superadmin/history': HISTORY,
		'/(protected)/superadmin/inventory': INVENTORY,
		'/(protected)/superadmin/requests': {
			render: () => [borrowRequestsListUrl({ sortBy: 'createdAt', page: 1, limit: 10 })],
			later: () => [
				borrowRequestsListUrl({ limit: 1000 }),
				replacementObligationsListUrl({ limit: 200 })
			]
		},
		'/(protected)/superadmin/notifications': () => [notificationsListUrl(200, 0)],
		'/(protected)/superadmin/audit': {
			render: () => [inventoryActivityLogsUrl({ limit: 200 })],
			later: () => [
				borrowRequestsListUrl({ limit: 500, sortBy: 'createdAt' }),
				authAuditEventsUrl({ limit: 500 }),
				requestAuditEventsUrl({ limit: 1000 })
			]
		},
		'/(protected)/superadmin/dashboard': {
			// The month report and live overview are shared with the embedded
			// operations panels (same range), so they are read once.
			render: () => [
				...OPERATIONS_DASHBOARD(),
				usersListUrl({ limit: 5 }),
				classCodeStatsUrl(),
				borrowRequestsListUrl({ limit: 10, sortBy: 'createdAt' })
			],
			later: () => [inventoryItemsListUrl()]
		},
		'/(protected)/superadmin/users': {
			render: (url) => {
				const param = url.searchParams.get('role');
				const role = USER_ROLES.find((r) => r === param);
				return [
					usersListUrl({ role, page: 1, limit: 20 }),
					usersListUrl({ limit: 1 }),
					usersListUrl({ role: 'student', limit: 1 }),
					usersListUrl({ role: 'instructor', limit: 1 }),
					usersListUrl({ role: 'custodian', limit: 1 }),
					usersListUrl({ role: 'admin', limit: 1 })
				];
			},
			// Full directory (filters, exports).
			later: () => [usersListUrl({ limit: 1000 })]
		},
		'/(protected)/superadmin/class-codes': () => [
			classCodesListUrl({ archived: false, page: 1, limit: 24 }),
			classCodeStatsUrl()
		],
		'/(protected)/superadmin/security': {
			render: () => ['/api/security/failed-logins', '/api/security/settings', '/api/security/sessions', '/api/security/audit'],
			later: () => [usersListUrl({ limit: 500 })]
		},
		'/(protected)/superadmin/support': () => [SUPPORT],
		'/(protected)/superadmin/account/profile': () => [profileUrl()]
	}
};
