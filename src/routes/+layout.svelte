<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { navigating } from '$app/stores';
	import { authStore, isAuthenticated, user } from '$lib/stores/auth';
	import { loadingStore } from '$lib/stores/loading';
	import { userSettingsStore } from '$lib/stores/userSettings';
	import ShortcutKeyModal from '$lib/components/auth/ShortcutKeyModal.svelte';
	import ToastContainer from '$lib/components/ui/ToastContainer.svelte';
	import ConfirmDialogContainer from '$lib/components/ui/ConfirmDialogContainer.svelte';
	import LoadingBar from '$lib/components/ui/LoadingBar.svelte';
	import OfflineStatusBanner from '$lib/components/offline/OfflineStatusBanner.svelte';
	import { initScrollCollapse } from '$lib/stores/scrollCollapse';
	import './layout.css';
	import favicon from '$lib/assets/CHTM_LOGO-64.png';

	let { children, data } = $props();

	// Apply the server-resolved session before anything renders: signed-in pages
	// are rendered on the server, and the browser hydrates the same markup without
	// waiting for /api/auth/me. Runs once per render (deliberately not reactive).
	authStore.syncFromServer(untrack(() => data.sessionUser));

	// Subscribe to user settings to apply them globally
	let settings = $state($userSettingsStore);
	
	// Track current user for settings initialization
	let currentUser = $derived($user);

	// Initialize settings for current user
	$effect(() => {
		if (currentUser?.id) {
			userSettingsStore.initializeForUser(currentUser.id);
		} else {
			userSettingsStore.initializeForUser(null);
		}
	});

	let isLoading = $state(false);
	let AIChatbotComponent = $state<null | typeof import('$lib/components/ui/AIChatbot.svelte').default>(null);
	
	// Subscribe to loading store
	$effect(() => {
		const unsubscribe = loadingStore.subscribe(value => {
			isLoading = value;
		});
		return unsubscribe;
	});
	
	// Automatically show loading bar during page navigation
	$effect(() => {
		if ($navigating) {
			isLoading = true;
		} else {
			// Small delay to ensure smooth transition
			const timer = setTimeout(() => {
				isLoading = false;
			}, 100);
			return () => clearTimeout(timer);
		}
	});
	
	// Modal state
	let showStaffModal = $state(false);
	let showSuperadminModal = $state(false);
	let pressedKeys = $state<Set<string>>(new Set());
	
	const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
	
	// Keyboard shortcut definitions
	const SHORTCUTS = {
		STAFF: isMac ? ['Meta', 'Shift', 'K'] : ['Control', 'Shift', 'K'],
		SUPERADMIN: isMac ? ['Meta', 'Shift', 'Alt', 'K'] : ['Control', 'Shift', 'Alt', 'K']
	};
	
	// Check if shortcut matches
	function checkShortcut(keys: Set<string>): 'STAFF' | 'SUPERADMIN' | null {
		const keysArray = Array.from(keys);
		
		// Check superadmin (4 keys)
		if (keysArray.length === SHORTCUTS.SUPERADMIN.length &&
			SHORTCUTS.SUPERADMIN.every(key => keysArray.includes(key))) {
			return 'SUPERADMIN';
		}
		
		// Check staff (3 keys)
		if (keysArray.length === SHORTCUTS.STAFF.length &&
			SHORTCUTS.STAFF.every(key => keysArray.includes(key))) {
			return 'STAFF';
		}
		
		return null;
	}
	
	// Keyboard event handlers
	function handleKeyDown(event: KeyboardEvent) {
		// Don't trigger if user is already authenticated
		if ($isAuthenticated) return;
		
		// Don't trigger if user is typing in an input
		if (event.target instanceof HTMLInputElement || 
		    event.target instanceof HTMLTextAreaElement) {
			return;
		}
		
		// Add key to pressed set
		pressedKeys.add(event.key);
		
		// Check for shortcut match
		const matchedShortcut = checkShortcut(pressedKeys);
		if (matchedShortcut) {
			event.preventDefault();
			
			if (matchedShortcut === 'STAFF') {
				showStaffModal = true;
			} else if (matchedShortcut === 'SUPERADMIN') {
				showSuperadminModal = true;
			}
			
			pressedKeys.clear();
		}
		
		// Clear if too many keys pressed
		if (pressedKeys.size > 4) {
			pressedKeys.clear();
		}
	}
	
	function handleKeyUp(event: KeyboardEvent) {
		pressedKeys.delete(event.key);
	}
	
	// Initialize on mount
	onMount(() => {
		// Load AI Chatbot component
		void import('$lib/components/ui/AIChatbot.svelte').then((module) => {
			AIChatbotComponent = module.default;
		});

		// Initialize auth
		authStore.init();

		// Rendered without a session (signed out, or the session lapsed while
		// the browser was closed): no saved signed-in page may outlive it.
		if (!untrack(() => data.sessionUser) && navigator.onLine && 'caches' in window) {
			void caches.delete('pages').catch(() => {});
		}
		
		// Initialize offline-first infrastructure (async, non-blocking)
		void (async () => {
			try {
				// Loaded on demand so IndexedDB/Dexie stays out of every page's initial bundle.
				const [{ initializeDatabase }, { initializeSyncService }] = await Promise.all([
					import('$lib/db/schema'),
					import('$lib/services/syncService')
				]);
				await initializeDatabase();
				await initializeSyncService();
				console.log('[App] Offline-first system initialized');
			} catch (error) {
				console.error('[App] Failed to initialize offline system:', error);
			}
		})();
		
		// Add keyboard listeners
		window.addEventListener('keydown', handleKeyDown);
		window.addEventListener('keyup', handleKeyUp);

		// Collapse floating widgets (chatbot / PWA prompt) while scrolling down.
		const cleanupScrollCollapse = initScrollCollapse();

		// Cleanup function
		return () => {
			window.removeEventListener('keydown', handleKeyDown);
			window.removeEventListener('keyup', handleKeyUp);
			cleanupScrollCollapse();
		};
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta name="viewport" content="width=device-width, initial-scale=1.0" />
	<meta name="description" content="CHTM Cooks - Student and Staff Portal" />
</svelte:head>

<!-- Global Loading Bar -->
<LoadingBar bind:show={isLoading} />

<!-- Offline Status Banner -->
<OfflineStatusBanner />

{@render children()}

<!-- Global Toast Notifications -->
<ToastContainer />

<!-- Global Confirm/Alert Dialogs -->
<ConfirmDialogContainer />

<!-- Global AI Chatbot -->
{#if AIChatbotComponent}
	<AIChatbotComponent />
{/if}

<!-- Shortcut Key Modals -->
<ShortcutKeyModal 
	bind:isOpen={showStaffModal} 
	shortcutType="STAFF"
	onClose={() => showStaffModal = false}
/>

<ShortcutKeyModal 
	bind:isOpen={showSuperadminModal} 
	shortcutType="SUPERADMIN"
	onClose={() => showSuperadminModal = false}
/>
