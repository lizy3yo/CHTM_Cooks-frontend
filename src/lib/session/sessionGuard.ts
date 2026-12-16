/**
 * Client side of the server-enforced sessions (backend UserSessions):
 *
 * - Activity: API calls made while the person is using the page carry
 *   `X-User-Active: 1`, so the server counts them as activity. Background
 *   polling and live updates do not, so an unattended screen still times out.
 * - Idle sign-out: after the Security page's timeout without input (shared by
 *   every tab of this browser), the app signs out on its own, with a warning a
 *   minute before. "Keep me signed in" sessions get no timeout from the server.
 * - Ended sessions (Force Logout, idle timeout found by the server): the app
 *   signs out and the sign-in page says why.
 */
import { browser } from '$app/environment';
import { authStore } from '$lib/stores/auth';
import { toastStore } from '$lib/stores/toast';

const ACTIVE_WINDOW_MS = 60_000;
const SHARED_KEY = 'chtm:last-activity';
const NOTICE_KEY = 'chtm:signout-notice';
const SHARE_EVERY_MS = 15_000;
const CHECK_EVERY_MS = 15_000;
const WARN_BEFORE_MS = 60_000;

let lastInteraction = Date.now();
let lastShared = 0;
let fetchPatched = false;
/** The open "Still there?" warning, closed on input or sign-out. */
let warningId: string | null = null;

function closeWarning(): void {
	if (warningId) toastStore.dismiss(warningId);
	warningId = null;
}

function markActive(): void {
	closeWarning();
	const now = Date.now();
	lastInteraction = now;
	if (now - lastShared > SHARE_EVERY_MS) {
		lastShared = now;
		try {
			localStorage.setItem(SHARED_KEY, String(now));
		} catch {
			// storage unavailable: this tab still tracks its own activity
		}
	}
}

/** Latest input in any tab of this browser. */
function lastActivity(): number {
	try {
		const shared = Number(localStorage.getItem(SHARED_KEY) ?? 0);
		return Math.max(lastInteraction, shared);
	} catch {
		return lastInteraction;
	}
}

function isApiRequest(input: RequestInfo | URL): boolean {
	const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
	if (url.startsWith('/api/')) return true;
	try {
		const parsed = new URL(url, location.href);
		return parsed.origin === location.origin && parsed.pathname.startsWith('/api/');
	} catch {
		return false;
	}
}

function patchFetch(): void {
	if (fetchPatched) return;
	fetchPatched = true;
	const original = window.fetch.bind(window);
	window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
		if (Date.now() - lastInteraction < ACTIVE_WINDOW_MS && isApiRequest(input)) {
			const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
			headers.set('X-User-Active', '1');
			init = { ...init, headers };
		}
		return original(input, init);
	};
}

/** Sign out because the server ended this session, and say why on the sign-in page. */
let ending = false;
export function endSession(message: string): void {
	// Several requests can come back refused at once: keep the first reason.
	if (!browser || ending) return;
	ending = true;
	closeWarning();
	setTimeout(() => (ending = false), 5_000);
	try {
		sessionStorage.setItem(NOTICE_KEY, message);
	} catch {
		// the sign-in page just shows no notice
	}
	authStore.logout();
}

/** True (and handles it) when a 401 body says the session was ended or timed out. */
export function handleEndedSession(status: number, payload: { code?: string; error?: string } | null): boolean {
	if (status !== 401 || !payload?.code?.startsWith('SESSION_')) return false;
	endSession(payload.error || 'Your session has ended. Please sign in again.');
	return true;
}

/** The reason for the last sign-out, once (for the sign-in page). */
export function takeSignOutNotice(): string | null {
	if (!browser) return null;
	try {
		const notice = sessionStorage.getItem(NOTICE_KEY);
		sessionStorage.removeItem(NOTICE_KEY);
		return notice;
	} catch {
		return null;
	}
}

/**
 * Starts activity tracking and, when `timeoutMinutes` is set, the idle
 * sign-out. Returns a function that stops both.
 */
export function startSessionGuard(timeoutMinutes: number | null | undefined): () => void {
	if (!browser) return () => {};

	patchFetch();
	markActive();
	// Input only: 'scroll' also fires for scrolling the page does by itself.
	const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
	for (const e of events) window.addEventListener(e, markActive, { passive: true, capture: true });

	let timer: ReturnType<typeof setInterval> | null = null;
	let warned = false;
	if (timeoutMinutes && timeoutMinutes > 0) {
		const limit = timeoutMinutes * 60_000;
		timer = setInterval(() => {
			const idle = Date.now() - lastActivity();
			if (idle >= limit) {
				endSession(`You were signed out after ${timeoutMinutes} minutes without activity. Please sign in again.`);
			} else if (idle >= limit - WARN_BEFORE_MS) {
				if (!warned) {
					warned = true;
					warningId = toastStore.warning(
						'You will be signed out in about a minute. Click or press a key to stay signed in.',
						'Still there?',
						WARN_BEFORE_MS
					) ?? null;
				}
			} else {
				warned = false;
				closeWarning();
			}
		}, CHECK_EVERY_MS);
	}

	return () => {
		closeWarning();
		for (const e of events) window.removeEventListener(e, markActive, { capture: true });
		if (timer) clearInterval(timer);
	};
}
