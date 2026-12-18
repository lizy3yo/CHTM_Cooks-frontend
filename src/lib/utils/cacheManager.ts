import { browser } from '$app/environment';
import { borrowRequestsAPI } from '$lib/api/borrowRequests';
import { donationsAPI } from '$lib/api/donations';
import { replacementObligationsAPI } from '$lib/api/replacementObligations';
import { usersAPI } from '$lib/api/users';
import { classCodesAPI } from '$lib/api/classCodes';
import { statisticsAPI } from '$lib/api/statistics';
import { notificationsAPI } from '$lib/api/notifications';
import { inventoryActivityLogsAPI } from '$lib/api/inventoryActivityLogs';
import { catalogAPI } from '$lib/api/catalog';
import { clearAnalyticsCache } from '$lib/api/analyticsReports';
import { profileApi } from '$lib/api/profile';
import { profileStore } from '$lib/stores/profile';
import { inventoryStore } from '$lib/stores/inventory';
import { clearAllQueryCaches } from '$lib/api/queryCache';
import { requestCartStore } from '$lib/stores/requestCart';
import { clearViewMemory } from '$lib/stores/viewMemory.svelte';
import { clearAllCaches as clearOfflineDBCaches } from '$lib/api/offline/offlineFirst';

/**
 * Completely clear all client-side in-memory API caches, session stores, and offline databases.
 * Must be invoked whenever a user signs out or signs in as a new user to prevent data leaking
 * from the previous user's session.
 */
export function clearAllApplicationCaches(): void {
	if (!browser) return;

	console.log('[CacheManager] Session transition: Purging all client-side caches and stores...');

	// 1. API Caches
	try { borrowRequestsAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] borrowRequestsAPI clear error', e); }
	try { donationsAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] donationsAPI clear error', e); }
	try { replacementObligationsAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] replacementObligationsAPI clear error', e); }
	try { usersAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] usersAPI clear error', e); }
	try { classCodesAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] classCodesAPI clear error', e); }
	try { statisticsAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] statisticsAPI clear error', e); }
	try { notificationsAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] notificationsAPI clear error', e); }
	try { inventoryActivityLogsAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] inventoryActivityLogsAPI clear error', e); }
	try { catalogAPI.invalidateCache(); } catch (e) { console.error('[CacheManager] catalogAPI clear error', e); }
	try { clearAnalyticsCache(); } catch (e) { console.error('[CacheManager] clearAnalyticsCache error', e); }

	// Every cache built on QueryCache, including any the list above misses.
	// The calls above only mark entries stale; this drops the data itself so
	// nothing fetched for one account can be painted for the next.
	try { clearAllQueryCaches(); } catch (e) { console.error('[CacheManager] query cache clear error', e); }
	try { inventoryStore.reset(); } catch (e) { console.error('[CacheManager] inventoryStore reset error', e); }

	// 2. Client Stores & Profile Caches
	try { profileApi.clearCache(); } catch (e) { console.error('[CacheManager] profileApi clear error', e); }
	try { profileStore.clearCache(); } catch (e) { console.error('[CacheManager] profileStore clear error', e); }
	try { requestCartStore.reset(); } catch (e) { console.error('[CacheManager] requestCartStore reset error', e); }
	try { clearViewMemory(); } catch (e) { console.error('[CacheManager] view memory clear error', e); }

	// 3. Pages the service worker saved for offline use (vite.config.ts 'pages').
	// They were rendered for this account, so they must not outlive it.
	if ('caches' in window) {
		caches.delete('pages').catch((err) => {
			console.error('[CacheManager] Saved pages clear error:', err);
		});
	}

	// 3b. Personal data kept in localStorage: the Aria chat history (it quotes
	// the person's own requests) and a token key older versions wrote.
	try {
		for (let i = localStorage.length - 1; i >= 0; i--) {
			const key = localStorage.key(i);
			if (key && (key.startsWith('chtm:aria:chat-history') || key === 'auth_token')) {
				localStorage.removeItem(key);
			}
		}
	} catch (e) { console.error('[CacheManager] local storage clear error', e); }

	// 4. Offline IndexedDB Cache
	try {
		clearOfflineDBCaches().catch((err) => {
			console.error('[CacheManager] Offline DB cache clear error:', err);
		});
	} catch (e) {
		console.error('[CacheManager] Offline cache clear error', e);
	}
}
