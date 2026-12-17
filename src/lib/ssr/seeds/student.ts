import type { RoleSeeds } from './index';
import { borrowRequestsListUrl } from '$lib/api/borrowRequests';
import { notificationsListUrl } from '$lib/api/notifications';
import { studentStatisticsUrl } from '$lib/api/statistics';
import { catalogUrl, CATALOG_MAX_PAGE_SIZE } from '$lib/api/catalog';
import { cartUrl } from '$lib/api/cart';
import { replacementObligationsListUrl } from '$lib/api/replacementObligations';
import { profileUrl } from '$lib/api/profile';
import { borrowSettingsUrl } from '$lib/api/borrowSettings';
import { roleDashboardUrl } from '$lib/components/dashboard/parts/roleDashboards';

/** Read by the catalog and request pages on every load (raw fetch). */
const MY_CLASSES = '/api/class-codes/my-classes';

/** "Is there a request still in progress?" — catalog and request pages. */
const OPEN_REQUEST_CHECK = borrowRequestsListUrl({
	statuses: [
		'pending_instructor',
		'approved_instructor',
		'ready_for_pickup',
		'borrowed',
		'pending_return',
		'pending_appeal',
		'missing'
	],
	limit: 1
});

/** Onboarding tour: is a request in progress? (OnboardingController) */
const ONBOARDING_OPEN_REQUEST_CHECK = borrowRequestsListUrl({
	statuses: [
		'pending_instructor',
		'approved_instructor',
		'ready_for_pickup',
		'borrowed',
		'pending_return',
		'pending_appeal'
	],
	limit: 1
});

/** "Anything still owed?" — catalog and request pages. */
const OBLIGATION_CHECKS = [
	replacementObligationsListUrl({ status: 'pending', limit: 1 }),
	borrowRequestsListUrl({ status: 'missing', limit: 1 })
];

/**
 * The bookable days on the request page's day strip with the default booking
 * window: the day after tomorrow up to a week ahead.
 */
function bookableDates(): string[] {
	const pad = (n: number) => String(n).padStart(2, '0');
	const day = (offset: number) => {
		const d = new Date();
		d.setDate(d.getDate() + offset);
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	};
	return [2, 3, 4, 5, 6, 7].map(day);
}

/** Support tickets (raw fetch on the help/support pages). */
const SUPPORT = '/api/support';

/** Server-rendered reads for student pages (see ./index.ts). */
export const studentSeeds: RoleSeeds = {
	// Every student page: unread count (sidebar, account menu), the saved request
	// list (layout), and the onboarding tour's enrollment / open-request checks.
	layout: () => [notificationsListUrl(5, 0), cartUrl(), MY_CLASSES, ONBOARDING_OPEN_REQUEST_CHECK],
	pages: {
		'/(protected)/student/dashboard': () => [
			studentStatisticsUrl('all'),
			borrowRequestsListUrl({ limit: 100 }),
			replacementObligationsListUrl({ status: 'pending', limit: 20 }),
			notificationsListUrl(10, 0),
			roleDashboardUrl('student')
		],
		'/(protected)/student/catalog': {
			render: () => [
				catalogUrl({ availability: 'all', required: 'all', sortBy: 'name', page: 1, limit: 20 })
			],
			later: () => [OPEN_REQUEST_CHECK, ...OBLIGATION_CHECKS]
		},
		'/(protected)/student/request': {
			// The tracker (latest requests, anything owed) or, with none open, the
			// form (booking window, trust score).
			render: () => [
				borrowRequestsListUrl({}),
				replacementObligationsListUrl({ status: 'pending', limit: 20 }),
				borrowRequestsListUrl({ status: 'missing', limit: 1 }),
				borrowSettingsUrl(),
				studentStatisticsUrl('180d')
			],
			// The equipment list is drawn once the saved list (browser-side) is in.
			// The page reads every 200-item page; the first two cover the current
			// inventory (any further page is read by the browser).
			later: () =>
				[1, 2].map((page) =>
					catalogUrl({
						availability: 'all',
						sortBy: 'name',
						page,
						limit: CATALOG_MAX_PAGE_SIZE,
						dates: bookableDates()
					})
				)
		},
		'/(protected)/student/account/history': () => [
			borrowRequestsListUrl({
				statuses: ['returned', 'resolved', 'cancelled', 'rejected', 'expired', 'missing'],
				sortBy: 'createdAt',
				page: 1,
				limit: 10
			})
		],
		'/(protected)/student/account/notifications': () => [notificationsListUrl(200, 0)],
		'/(protected)/student/account/profile': () => [profileUrl()],
		'/(protected)/student/account/help': () => [SUPPORT]
	}
};
