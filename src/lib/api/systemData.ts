import { getApiErrorMessage } from './session';
import { markAllQueryCachesStale } from './queryCache';

/** Superadmin settings: the sample data switch and the activity reset. */

export interface SystemDataStatus {
	on: boolean;
	loadedAt: string | null;
	loadedBy: string | null;
	counts: { requests: number; walkIns: number; cases: number; deeds: number };
	/** Samples from before the switch existed; only a reset clears them. */
	hasOlderSamples: boolean;
	resetAt: string | null;
	resetBy: string | null;
}

export interface StockChange {
	itemId: string;
	name: string;
	specification: string | null;
	from: number;
	to: number;
}

export type ClearedGroup =
	| 'requests'
	| 'walkIns'
	| 'replacementCases'
	| 'donations'
	| 'stockHistory'
	| 'stockCounts'
	| 'monthlyClosings'
	| 'supportTickets'
	| 'notifications'
	| 'carts';

export interface ResetPreview {
	cleared: Record<ClearedGroup, number>;
	stock: StockChange[];
	backupTables: string[];
}

export type BackupRow = Record<string, string | number | boolean | null>;

async function call<T>(path: string, failed: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`/api/system-data${path}`, { credentials: 'include', cache: 'no-store', ...init });
	if (!res.ok) throw new Error(await getApiErrorMessage(res, failed));
	return await res.json();
}

/** Nearly every list and count changes, so nothing kept in this tab is current. */
async function change<T>(path: string, failed: string, init: RequestInit): Promise<T> {
	const result = await call<T>(path, failed, init);
	markAllQueryCachesStale();
	return result;
}

export function getSystemDataStatus(): Promise<SystemDataStatus> {
	return call('', 'Could not check the sample data');
}

export function turnSampleDataOn(): Promise<SystemDataStatus> {
	return change('/sample', 'Sample data could not be added', { method: 'POST' });
}

export function turnSampleDataOff(): Promise<SystemDataStatus & { itemsToCheck: string[] }> {
	return change('/sample', 'Sample data could not be removed', { method: 'DELETE' });
}

export function getResetPreview(): Promise<ResetPreview> {
	return call('/reset-preview', 'Could not check what a reset would clear');
}

export async function resetActivity(password: string): Promise<SystemDataStatus> {
	const done = await change<{ status: SystemDataStatus }>('/reset', 'The reset did not finish', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ confirm: 'RESET', password })
	});
	return done.status;
}

/** Every row of one table, read in pages. */
export async function getBackupTable(table: string): Promise<BackupRow[]> {
	const rows: BackupRow[] = [];
	let after: number | null = 0;
	while (after !== null) {
		const page: { rows: BackupRow[]; next: number | null } = await call(
			`/backup/${table}?after=${after}`,
			'The backup could not be downloaded'
		);
		rows.push(...page.rows);
		after = page.next;
	}
	return rows;
}
