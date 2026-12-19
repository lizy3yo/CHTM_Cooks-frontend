import { replacementObligationsListUrl } from '$lib/api/replacementObligations';
import type { RoleSeeds } from './index';
import { ACTIVITY_LOG, HISTORY, INVENTORY, OPERATIONS_DASHBOARD, REPORTS, TRANSACTIONS } from './shared';
import { borrowRequestsListUrl } from '$lib/api/borrowRequests';
import { notificationsListUrl } from '$lib/api/notifications';
import { profileUrl } from '$lib/api/profile';

/** Server-rendered reads for admin pages (see ./index.ts). */
export const adminSeeds: RoleSeeds = {
	// Top bar: notification bell.
	layout: () => [notificationsListUrl(5, 0)],
	pages: {
		'/(protected)/admin/dashboard': OPERATIONS_DASHBOARD,
		'/(protected)/admin/analytics': REPORTS,
		'/(protected)/admin/transactions': TRANSACTIONS,
		'/(protected)/admin/history': HISTORY,
		'/(protected)/admin/inventory': INVENTORY,
		// The full request list (~700 KB) is streamed, not rendered.
		'/(protected)/admin/requests': {
			render: () => [],
			later: () => [borrowRequestsListUrl({ limit: 1000 }), replacementObligationsListUrl({ limit: 500 })]
		},
		'/(protected)/admin/notifications': () => [notificationsListUrl(200, 0)],
		'/(protected)/admin/activity-logs': ACTIVITY_LOG,
		// Support inbox: the desk's ticket list (raw fetch in SupportInbox).
		'/(protected)/admin/support': () => ['/api/support'],
		'/(protected)/admin/account/profile': () => [profileUrl()]
	}
};
