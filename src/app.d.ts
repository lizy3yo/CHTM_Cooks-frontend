// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { JWTPayload } from '$lib/server/utils/jwt';
import type { UserResponse } from '$lib/types/auth';

declare global {
	namespace App {
		interface Error {
			message: string;
			code?: string;
			requestId?: string;
		}
		interface Locals {
			requestId: string;
			startTime: number;
			userId?: string;
			userRole?: string;
			user?: JWTPayload; // Cookie-based authenticated user
			/** Full profile from Laravel's /api/auth/me, used to server-render signed-in pages. */
			sessionUser?: UserResponse;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
