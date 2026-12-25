/**
 * Confidential requests are kept in this browser only. A reset runs on the
 * server, so each browser drops the ones logged before it by itself.
 */
export const CONFIDENTIAL_KEY = 'chtm_confidential_requests';

/** The requests logged after the last reset (all of them if there was none). */
export function sinceReset<T extends { borrowDate: string }>(requests: T[], resetAt: string | null | undefined): T[] {
	const reset = resetAt ? Date.parse(resetAt) : NaN;
	if (Number.isNaN(reset)) return requests;
	return requests.filter((r) => !(Date.parse(r.borrowDate) <= reset));
}
