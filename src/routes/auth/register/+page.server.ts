import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/**
 * Public self-registration is disabled (the backend no longer exposes
 * POST /api/auth/register). Accounts are created by staff or the roster import,
 * so old links and bookmarks to this page go to sign-in instead.
 */
export const load: PageServerLoad = () => {
	redirect(308, '/auth/login');
};
