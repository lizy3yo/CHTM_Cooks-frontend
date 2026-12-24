import { browser } from '$app/environment';
import { shrinkPhoto } from '$lib/utils/shrinkPhoto';
import { subscribeToTopic } from './realtime';
import type { UserResponse } from '$lib/types/auth';
import { getApiErrorMessage } from './session';
import { seeded } from '$lib/ssr/pageSeed';

interface ApiError {
	error?: string;
	message?: string;
}

interface ProfileResponse {
	user: UserResponse;
}

interface CacheEntry {
	user: UserResponse;
	userId: string;
	expiresAt: number;
}

const PROFILE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
let profileCache: CacheEntry | null = null;
let inFlight: Promise<UserResponse> | null = null;

function getCachedProfile(userId?: string): UserResponse | null {
	if (!browser || !profileCache) return null;
	
	// Invalidate cache if user ID doesn't match (user switched accounts)
	if (userId && profileCache.userId !== userId) {
		profileCache = null;
		return null;
	}
	
	if (Date.now() > profileCache.expiresAt) {
		profileCache = null;
		return null;
	}
	return profileCache.user;
}

function setCachedProfile(user: UserResponse): void {
	if (!browser) return;
	profileCache = {
		user,
		userId: user.id,
		expiresAt: Date.now() + PROFILE_CACHE_TTL_MS
	};
}

/** URL of the profile read (no `_t` cache-buster). */
export function profileUrl(): string {
	return '/api/auth/profile';
}

async function parseError(response: Response): Promise<string> {
	const payload = (await response.json().catch(() => ({}))) as ApiError;
	return await getApiErrorMessage(response, payload.error || payload.message || `Request failed with status ${response.status}`);
}

export const profileApi = {
	async get(forceRefresh = false): Promise<UserResponse> {
		const url = forceRefresh ? `${profileUrl()}?_t=${Date.now()}` : profileUrl();
		
		// Always fetch first to get the current user ID
		if (inFlight) return inFlight;

		inFlight = fetch(url, { credentials: 'include' })
			.then(async (response) => {
				if (!response.ok) {
					throw new Error(await parseError(response));
				}
				const payload = (await response.json()) as ProfileResponse;
				
				// Check if cached profile matches current user
				if (!forceRefresh) {
					const cached = getCachedProfile(payload.user.id);
					if (cached) {
						inFlight = null;
						return cached;
					}
				}
				
				setCachedProfile(payload.user);
				inFlight = null;
				return payload.user;
			})
			.catch((error) => {
				inFlight = null;
				throw error;
			});

		return inFlight;
	},

	/** Cached profile, or the server-rendered seed of `get()`. Never hits the network. */
	peek(): UserResponse | null {
		return getCachedProfile() ?? seeded<ProfileResponse>(profileUrl())?.user ?? null;
	},

	profileUrl,

	async update(input: {
		firstName: string;
		lastName: string;
		yearLevel: string;
		block: string;
	}): Promise<UserResponse> {
		const response = await fetch('/api/auth/profile', {
			method: 'PATCH',
			credentials: 'include',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(input)
		});

		if (!response.ok) {
			throw new Error(await parseError(response));
		}

		const payload = (await response.json()) as ProfileResponse;
		setCachedProfile(payload.user);
		return payload.user;
	},

	async uploadPhoto(file: File): Promise<UserResponse> {
		const formData = new FormData();
		formData.append('file', await shrinkPhoto(file));

		const response = await fetch('/api/auth/profile/photo', {
			method: 'POST',
			credentials: 'include',
			body: formData
		});

		if (!response.ok) {
			throw new Error(await parseError(response));
		}

		const payload = (await response.json()) as ProfileResponse;
		setCachedProfile(payload.user);
		return payload.user;
	},

	async removePhoto(): Promise<UserResponse> {
		const response = await fetch('/api/auth/profile/photo', {
			method: 'DELETE',
			credentials: 'include'
		});

		if (!response.ok) {
			throw new Error(await parseError(response));
		}

		const payload = (await response.json()) as ProfileResponse;
		setCachedProfile(payload.user);
		return payload.user;
	},

	async changePassword(input: { currentPassword: string; newPassword: string }): Promise<void> {
		const response = await fetch('/api/auth/profile/password', {
			method: 'PATCH',
			credentials: 'include',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(input)
		});

		if (!response.ok) {
			throw new Error(await parseError(response));
		}

		this.clearCache();
	},

	clearCache(): void {
		profileCache = null;
		inFlight = null;
	},

	subscribeToProfileChanges(onChange: () => void): () => void {
		return subscribeToTopic('user_change', onChange);
	}
};
