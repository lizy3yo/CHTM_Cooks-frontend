import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { SvelteKitPWA } from '@vite-pwa/sveltekit';

export default defineConfig(({ mode }) => ({
	plugins: [
		tailwindcss(),
		sveltekit(),
		SvelteKitPWA({
			srcDir: './src',
			mode: mode === 'production' ? 'production' : 'development',
			strategies: 'generateSW',
			scope: '/',
			base: '/',
			selfDestroying: false,
			registerType: 'autoUpdate',
			injectRegister: 'script',
			manifest: {
				short_name: 'CHTM Cooks',
				name: 'CHTM Cooks - Laboratory Equipment Management',
				description:
					'Professional laboratory equipment management system for CHTM students, instructors, and custodians.',
				start_url: '/',
				scope: '/',
				display: 'standalone',
				theme_color: '#e91e63',
				background_color: '#ffffff',
				orientation: 'any',
				categories: ['education', 'productivity', 'utilities'],
				icons: [
					{
						src: '/pwa-64x64.png',
						sizes: '64x64',
						type: 'image/png'
					},
					{
						src: '/pwa-192x192.png',
						sizes: '192x192',
						type: 'image/png'
					},
					{
						src: '/pwa-512x512.png',
						sizes: '512x512',
						type: 'image/png',
						purpose: 'any'
					},
					{
						src: '/maskable-icon-512x512.png',
						sizes: '512x512',
						type: 'image/png',
						purpose: 'maskable'
					}
				]
			},
			workbox: {
				globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff,woff2}'],
				// No page is prerendered, so there is no app shell to fall back to:
				// the default ('/') was never precached and offline loads failed.
				// Pages are handled by the 'pages' route below instead.
				navigateFallback: null,
				cleanupOutdatedCaches: true,
				clientsClaim: true,
				skipWaiting: true,
				runtimeCaching: [
					{
						// Page loads: always the network while there is one (no timeout,
						// so a slow connection still gets the live page); offline, the
						// copy saved when the page was last opened. A page never saved
						// shows the offline page. Signed-in pages carry the user's data:
						// the server marks a page savable (x-offline-cache) only for
						// "Keep me signed in" sessions and never for pages listing other
						// people's data (routes/+layout.server.ts); sign-in, sign-out and
						// a lapsed session delete this cache (utils/cacheManager.ts,
						// routes/+layout.svelte).
						urlPattern: ({ request }) => request.mode === 'navigate',
						handler: 'NetworkFirst',
						options: {
							cacheName: 'pages',
							expiration: {
								maxEntries: 40,
								maxAgeSeconds: 60 * 60 * 24
							},
							// Only real pages the server allows: never a redirect, an
							// error page, or a page it did not mark.
							cacheableResponse: {
								statuses: [200],
								headers: { 'x-offline-cache': 'allow' }
							},
							precacheFallback: {
								fallbackURL: '/offline'
							}
						}
					},
					{
						urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
						handler: 'CacheFirst',
						options: {
							cacheName: 'google-fonts-cache',
							expiration: {
								maxEntries: 10,
								maxAgeSeconds: 60 * 60 * 24 * 365
							},
							cacheableResponse: {
								statuses: [0, 200]
							}
						}
					},
					{
						urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
						handler: 'CacheFirst',
						options: {
							cacheName: 'gstatic-fonts-cache',
							expiration: {
								maxEntries: 10,
								maxAgeSeconds: 60 * 60 * 24 * 365
							},
							cacheableResponse: {
								statuses: [0, 200]
							}
						}
					}
				]
			},
			devOptions: {
				enabled: true,
				suppressWarnings: true,
				type: 'module',
				navigateFallback: '/'
			}
		})
	],
	server: {
		port: 5412,
		warmup: {
			clientFiles: [
				'./src/routes/+layout.svelte',
				'./src/routes/+page.svelte',
				'./src/routes/layout.css',
				'./src/lib/components/ui/AIChatbot.svelte'
			],
			ssrFiles: [
				'./src/routes/+layout.svelte',
				'./src/routes/+layout.ts',
				'./src/routes/+page.svelte',
				'./src/hooks.server.ts'
			]
		}
	}
}));
