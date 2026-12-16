/**
 * Users API Client
 * Professional, industry-standard API for user management with client-side caching and SSE
 */

import { subscribeToTopic, type RealtimeReason, type RealtimeTopic } from './realtime';
import { QueryCache } from './queryCache';
import { getApiErrorMessage } from './session';
import { seeded } from '$lib/ssr/pageSeed';

// ─── Types ────────────────────────────────────────────────────────────────────

export type UserRole = 'student' | 'custodian' | 'instructor' | 'superadmin' | 'admin';
export type UserStatus = 'active' | 'inactive';

export interface UserResponse {
	id: string;
	email: string;
	role: UserRole;
	firstName: string;
	lastName: string;
	profilePhotoUrl?: string;
	isActive: boolean;
	emailVerified: boolean;
	createdAt: string;
	lastLogin?: string;
	yearLevel?: string;
	block?: string;
	/** Registrar's roster fields, for students loaded from the enrollment list. */
	studentNumber?: string | null;
	middleName?: string | null;
	nameSuffix?: string | null;
	program?: string | null;
	enrollmentStatus?: string | null;
	/** True while the account is still on its starting password. */
	mustChangePassword?: boolean;
	/**
	 * When the user finished (or skipped) the guided tour. Null/absent means they
	 * have never been through it — newly created and imported users included — so
	 * the first-run tour greets them on their next login, on any device.
	 */
	onboardingCompletedAt?: string | null;
}

export interface UsersListResponse {
	users: UserResponse[];
	pagination: {
		page: number;
		limit: number;
		total: number;
		totalPages: number;
	};
	/** Every user, counted by role (not just this page). */
	roleCounts?: Partial<Record<UserRole, number>>;
}

export interface CreateUserRequest {
	email: string;
	password: string;
	role: UserRole;
	firstName: string;
	lastName: string;
	yearLevel?: string;
	block?: string;
}

export interface UpdateUserRequest {
	firstName?: string;
	lastName?: string;
	isActive?: boolean;
	role?: UserRole;
	yearLevel?: string;
	block?: string;
}

export interface UserRealtimeEvent {
	/**
	 * Why this fired: 'change' means the server reported a real change,
	 * 'connect' means we re-read state after (re)connecting. Never notify the
	 * user on 'connect' — connections recycle constantly.
	 */
	reason?: RealtimeReason;
	action: 'user_created' | 'user_updated' | 'user_deleted';
	userId: string;
	occurredAt: string;
}

export interface ProfilePhotoUpdatedEvent {
	action: 'photo_updated';
	userId: string;
	occurredAt: string;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

interface ApiError {
	error?: string;
	message?: string;
}

const inFlight = new Map<string, Promise<unknown>>();

// Entries are kept until the realtime hub reports a change, then revalidated
// on next use; requests already in flight when it changes are not reused.
const CACHE_OPTIONS = {
	topics: ['user_change'] as RealtimeTopic[],
	onStale: () => inFlight.clear()
};
const listCache = new QueryCache<UsersListResponse>(CACHE_OPTIONS);
const detailCache = new QueryCache<UserResponse>(CACHE_OPTIONS);

function getFetchOptions(method: string, body?: unknown): RequestInit {
	const options: RequestInit = {
		method,
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' }
	};
	if (body !== undefined) options.body = JSON.stringify(body);
	return options;
}

async function handleResponse<T>(response: Response): Promise<T> {
	const payload = (await response.json().catch(() => ({}))) as T & ApiError;
	if (!response.ok) {
		const message = await getApiErrorMessage(
			response,
			payload.message || payload.error || `Request failed: ${response.status}`
		);
		throw new Error(message);
	}
	return payload;
}

function getFreshCache<T>(cache: QueryCache<T>, key: string): T | null {
	return cache.getFresh(key);
}

function setCache<T>(cache: QueryCache<T>, key: string, data: T): void {
	cache.set(key, data);
}

function buildListCacheKey(params: {
	role?: UserRole;
	search?: string;
	page?: number;
	limit?: number;
}): string {
	return [
		params.role || 'all',
		params.search || 'none',
		String(params.page || 1),
		String(params.limit || 50)
	].join(':');
}

/** URL of the users list read (no `_t` cache-buster). */
export function usersListUrl(
	params: { role?: UserRole; search?: string; page?: number; limit?: number } = {}
): string {
	const searchParams = new URLSearchParams();
	if (params.role) searchParams.set('role', params.role);
	if (params.search) searchParams.set('search', params.search);
	if (params.page) searchParams.set('page', String(params.page));
	if (params.limit) searchParams.set('limit', String(params.limit));
	const query = searchParams.toString();
	return `/api/users${query ? `?${query}` : ''}`;
}

/** URL of the single user read (no `_t` cache-buster). */
export function userDetailUrl(userId: string): string {
	return `/api/users/${userId}`;
}

function invalidateAllCaches(): void {
	listCache.markStale();
	detailCache.markStale();
}

// ─── Public API ───────────────────────────────────────────────────────────────

export const usersAPI = {
	/**
	 * Fetch paginated users list with optional filters
	 */
	async getAll(
		params: {
			role?: UserRole;
			search?: string;
			page?: number;
			limit?: number;
			forceRefresh?: boolean;
		} = {}
	): Promise<UsersListResponse> {
		let url = usersListUrl(params);
		if (params.forceRefresh) url += `${url.includes('?') ? '&' : '?'}_t=${Date.now()}`;
		const cacheKey = buildListCacheKey(params);
		const inFlightKey = `list:${cacheKey}`;

		if (!params.forceRefresh) {
			const cached = getFreshCache(listCache, cacheKey);
			if (cached) return cached;

			const existing = inFlight.get(inFlightKey) as Promise<UsersListResponse> | undefined;
			if (existing) return existing;
		}

		const req = (async () => {
			const res = await fetch(url, getFetchOptions('GET'));
			const data = await handleResponse<UsersListResponse>(res);
			setCache(listCache, cacheKey, data);
			return data;
		})();

		inFlight.set(inFlightKey, req);
		try {
			return await req;
		} finally {
			inFlight.delete(inFlightKey);
		}
	},

	/**
	 * Fetch a single user by ID
	 */
	async getById(userId: string, forceRefresh = false): Promise<UserResponse> {
		const inFlightKey = `detail:${userId}`;

		if (!forceRefresh) {
			const cached = getFreshCache(detailCache, userId);
			if (cached) return cached;

			const existing = inFlight.get(inFlightKey) as Promise<UserResponse> | undefined;
			if (existing) return existing;
		}

		const url = forceRefresh ? `${userDetailUrl(userId)}?_t=${Date.now()}` : userDetailUrl(userId);
		const req = (async () => {
			const res = await fetch(url, getFetchOptions('GET'));
			const data = await handleResponse<{ user: UserResponse }>(res);
			setCache(detailCache, userId, data.user);
			return data.user;
		})();

		inFlight.set(inFlightKey, req);
		try {
			return await req;
		} finally {
			inFlight.delete(inFlightKey);
		}
	},

	/**
	 * Create a new user
	 */
	async create(payload: CreateUserRequest): Promise<UserResponse> {
		const res = await fetch('/api/users', getFetchOptions('POST', payload));
		const data = await handleResponse<{ user: UserResponse }>(res);
		invalidateAllCaches();
		return data.user;
	},

	/**
	 * Update an existing user
	 */
	async update(userId: string, payload: UpdateUserRequest): Promise<UserResponse> {
		const res = await fetch(`/api/users?userId=${userId}`, getFetchOptions('PATCH', payload));
		const data = await handleResponse<{ user: UserResponse }>(res);
		invalidateAllCaches();
		setCache(detailCache, userId, data.user);
		return data.user;
	},

	/**
	 * Delete a user
	 */
	async delete(userId: string): Promise<{ success: boolean; message: string }> {
		const res = await fetch(`/api/users?userId=${userId}`, getFetchOptions('DELETE'));
		const data = await handleResponse<{ success: boolean; message: string }>(res);
		invalidateAllCaches();
		return data;
	},

	/**
	 * Subscribe to real-time user changes via SSE
	 * Returns an unsubscribe function
	 */
	subscribeToChanges(
		callback: (event: UserRealtimeEvent) => void,
		onPhotoUpdate?: (event: ProfilePhotoUpdatedEvent) => void
	): () => void {
		// 'refresh' means we merely reconnected; only 'change' is real news.
		return subscribeToTopic('user_change', (reason) =>
			callback({
				action: reason === 'change' ? 'user_updated' : 'refresh',
				reason
			} as unknown as UserRealtimeEvent)
		);
	},

	// ─── Cache utilities ────────────────────────────────────────────────────

	peekCachedUsers(params: {
		role?: UserRole;
		search?: string;
		page?: number;
		limit?: number;
	} = {}): UsersListResponse | null {
		return listCache.peek(buildListCacheKey(params)) ?? seeded<UsersListResponse>(usersListUrl(params));
	},

	peekCachedUser(userId: string): UserResponse | null {
		return detailCache.peek(userId) ?? seeded<{ user: UserResponse }>(userDetailUrl(userId))?.user ?? null;
	},

	listUrl: usersListUrl,
	detailUrl: userDetailUrl,

	invalidateCache(): void {
		invalidateAllCaches();
	}
};
