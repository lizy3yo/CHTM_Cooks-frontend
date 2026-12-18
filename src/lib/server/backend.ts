/**
 * Calls from this server (the BFF) to the Laravel API.
 *
 * Every call carries:
 * - X-Client-IP: the browser's address, for the API's audit trail and
 *   blocked-address list. Laravel honours it only together with
 * - X-BFF-Secret: BFF_SHARED_SECRET, which proves the call comes from this
 *   server and not from someone calling the API directly with a made-up IP.
 */
import { env } from '$env/dynamic/private';
import { decrypt } from '$lib/server/utils/crypto';

type ClientEvent = { getClientAddress(): string };

export function laravelBaseUrl(): string {
	return env.LARAVEL_API_URL || 'http://127.0.0.1:8000';
}

/** The browser's IP address, or null where the platform cannot tell. */
export function clientAddress(event: ClientEvent): string | null {
	try {
		return event.getClientAddress() || null;
	} catch {
		return null;
	}
}

/** Headers that identify this server and the browser it acts for. */
export function backendHeaders(event: ClientEvent): Record<string, string> {
	const headers: Record<string, string> = {};
	const ip = clientAddress(event);
	if (ip) headers['X-Client-IP'] = ip;
	if (env.BFF_SHARED_SECRET) headers['X-BFF-Secret'] = env.BFF_SHARED_SECRET;
	return headers;
}

/** Laravel encrypts most responses; this reads either form. */
export async function readBackendJson(response: Response): Promise<any> {
	const text = await response.text();
	if (!text) return null;
	const encrypted =
		response.headers.get('X-Response-Encrypted') === 'true' ||
		response.headers.get('x-response-encrypted') === 'true';
	const parsed = JSON.parse(text);
	return encrypted ? decrypt(parsed.payload, parsed.iv, parsed.tag, parsed.timestamp) : parsed;
}

export interface BackendSessionUser {
	id: string;
	role: string;
	email?: string;
	[key: string]: unknown;
}

export type SessionCheck =
	| { status: 'ok'; user: BackendSessionUser }
	| { status: 'unauthorized' }
	| { status: 'error' };

/**
 * Asks Laravel who the access token belongs to. Only Laravel can tell a real,
 * live session from a cookie that merely has the right name.
 */
export async function fetchSessionUser(
	event: ClientEvent,
	accessToken: string | undefined,
	options: { active?: boolean } = {}
): Promise<SessionCheck> {
	if (!accessToken) return { status: 'unauthorized' };
	try {
		const response = await fetch(`${laravelBaseUrl()}/api/auth/me`, {
			headers: {
				Authorization: `Bearer ${accessToken}`,
				Accept: 'application/json',
				...(options.active ? { 'X-User-Active': '1' } : {}),
				...backendHeaders(event)
			}
		});
		if (response.status === 401) return { status: 'unauthorized' };
		if (!response.ok) return { status: 'error' };
		const data = await readBackendJson(response);
		return data?.user ? { status: 'ok', user: data.user } : { status: 'unauthorized' };
	} catch (error) {
		console.error('[backend] Could not check the session with Laravel:', error);
		return { status: 'error' };
	}
}
