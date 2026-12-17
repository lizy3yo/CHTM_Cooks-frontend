import type { RoleSeeds } from './index';
import { ACTIVITY_LOG, HISTORY, INVENTORY, OPERATIONS_DASHBOARD, REPORTS, TRANSACTIONS } from './shared';
import { borrowRequestsListUrl } from '$lib/api/borrowRequests';
import { notificationsListUrl } from '$lib/api/notifications';
import { profileUrl } from '$lib/api/profile';
import { replacementObligationsListUrl } from '$lib/api/replacementObligations';
import { donationsListUrl } from '$lib/api/donations';

/** Support tickets (raw fetch on the help/support pages). */
const SUPPORT = '/api/support';

/** Server-rendered reads for custodian pages (see ./index.ts). */
export const custodianSeeds: RoleSeeds = {
	// Top bar: notification bell.
	layout: () => [notificationsListUrl(5, 0)],
	pages: {
		'/(protected)/custodian/dashboard': OPERATIONS_DASHBOARD,
		'/(protected)/custodian/reports': REPORTS,
		'/(protected)/custodian/transactions': TRANSACTIONS,
		'/(protected)/custodian/history': HISTORY,
		'/(protected)/custodian/inventory': INVENTORY,
		// The full request list (~700 KB) is streamed, not rendered.
		'/(protected)/custodian/requests': {
			render: () => [],
			later: () => [borrowRequestsListUrl({ limit: 1000 }), replacementObligationsListUrl({ limit: 500 })]
		},
		'/(protected)/custodian/notifications': () => [notificationsListUrl(200, 0)],
		'/(protected)/custodian/activity-logs': ACTIVITY_LOG,
		'/(protected)/custodian/replacement': () => [
			replacementObligationsListUrl({ limit: 500 }),
			donationsListUrl({ limit: 200 })
		],
		'/(protected)/custodian/account/profile': () => [profileUrl()],
		'/(protected)/custodian/account/help': () => [SUPPORT]
	}
};
