import adapter from '@sveltejs/adapter-auto';

/**
 * Content Security Policy for the pages SvelteKit renders.
 *
 * SvelteKit adds a fresh nonce to its own scripts (and to the inline scripts
 * in app.html that carry nonce="%sveltekit.nonce%"), so no 'unsafe-inline'
 * or 'unsafe-eval' is needed for scripts: injected code cannot run. The app
 * loads no script from another site. In dev, the security middleware
 * (src/lib/server/middleware/security/config.ts) replaces this header with a
 * looser one for Vite's hot reload.
 */
const csp = {
	mode: 'auto',
	directives: {
		'default-src': ['self'],
		// wasm-unsafe-eval: the Lottie player runs WebAssembly.
		// The hashes allow exactly two inline handlers and nothing else:
		// onload="this.media='all'" (app.html and the landing page load fonts
		// without blocking) and Svelte's own onload/onerror="this.__e=event",
		// which replays image events that fire before the page hydrates.
		'script-src': [
			'self',
			'wasm-unsafe-eval',
			'unsafe-hashes',
			'sha256-MhtPZXr7+LpJUY5qtMutB+qWfQtMaPccfe7QXtCcEYc=',
			'sha256-7dQwUgLau1NFCCGjfn9FsYptB6ZtWxJin6VohGIu20I='
		],
		// Svelte's scoped styles and transitions set inline styles.
		'style-src': ['self', 'unsafe-inline', 'https://fonts.googleapis.com'],
		'img-src': ['self', 'data:', 'https:', 'blob:'],
		'font-src': ['self', 'data:', 'https://fonts.gstatic.com'],
		'connect-src': [
			'self',
			'https://res.cloudinary.com',
			'https://api.cloudinary.com',
			// The Lottie player fetches its WebAssembly from these CDNs.
			'https://cdn.jsdelivr.net',
			'https://unpkg.com',
			'https://lottie.host'
		],
		'media-src': ['self'],
		'object-src': ['none'],
		'frame-src': ['self'],
		'frame-ancestors': ['none'],
		'base-uri': ['self'],
		'form-action': ['self'],
		'worker-src': ['self', 'blob:'],
		'manifest-src': ['self'],
		'upgrade-insecure-requests': true
	}
};

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
		// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
		// See https://svelte.dev/docs/kit/adapters for more information about adapters.
		adapter: adapter(),
		csp
	}
};

export default config;
