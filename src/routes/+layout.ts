import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ data }) => {
	// Authentication is handled by specific layout guards in protected routes.
	// Pass through the server-resolved session (see +layout.server.ts).
	return { ...data };
};
