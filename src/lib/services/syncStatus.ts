/**
 * Sync status store and types.
 *
 * Kept separate from syncService (which pulls in the IndexedDB/Dexie layer) so
 * UI that only reads sync status, such as the global offline banner, does not
 * add the database code to every page's initial bundle. syncService re-exports
 * everything here, so existing imports keep working.
 */

import { writable, derived } from 'svelte/store';
import { browser } from '$app/environment';

export interface SyncStatus {
	online: boolean;
	syncing: boolean;
	lastSync: number | null;
	pendingActions: number;
	error: string | null;
}

export interface SyncResult {
	success: boolean;
	syncedActions: number;
	failedActions: number;
	errors: string[];
}

/**
 * Sync status store
 * Industry Standard: Reactive state management for sync operations
 */
export const syncStatus = writable<SyncStatus>({
	online: browser ? navigator.onLine : true,
	syncing: false,
	lastSync: null,
	pendingActions: 0,
	error: null
});

/**
 * Derived store: Is app ready for offline use?
 */
export const isOfflineReady = derived(syncStatus, ($status) => {
	return $status.lastSync !== null;
});
