import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/**
 * "My requests" is gone: a student has one request at a time, tracked on
 * Request equipment, and finished requests live in History. Old links and
 * notifications still land in the right place.
 */
export const load: PageLoad = ({ url }) => {
	const id = url.searchParams.get('id') ?? url.searchParams.get('requestId');
	if (id) redirect(307, `/student/request?id=${encodeURIComponent(id)}`);

	const tab = url.searchParams.get('tab');
	// Finished requests: History. Active, pending and overdue: the tracker.
	if (tab === 'history' || tab === 'completed' || tab === 'past') redirect(307, '/student/account/history');

	redirect(307, '/student/request');
};
