import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// NOTE (SvelteKit 3): svelte.config.js is unsupported — all Kit config lives
// in the sveltekit() plugin options below (adapter-node emits a standalone
// Node server in ./build; the /api/* routes use node: builtins, so a static
// adapter would break them).
// ADR-0002 Phase 1: opt-in dev proxy to globe-server. Default OFF — the
// SvelteKit TS routes stay the default until the Phase 3 cutover. Enable
// with GLOBE_USE_GO=1 (same shell that runs `go run ./server/...`); the
// target port follows GLOBE_API_PORT (default 8787).
const useGoBackend = process.env.GLOBE_USE_GO === '1';
const goApiTarget = `http://127.0.0.1:${process.env.GLOBE_API_PORT ?? '8787'}`;

export default defineConfig({
	plugins: [
		sveltekit({
			preprocess: vitePreprocess(),
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
			// Kit 3 removed the built-in $lib module and deprecated the
			// config.alias workaround; imports use the `#lib/*` subpath mapping
			// in package.json ("imports") instead — resolved by Vite, Node,
			// TypeScript and Vitest alike, with no deprecated Kit option.
		})
	],

	// The Electron shell ships `build/` alone in Resources/server (no
	// node_modules next to it), so the server bundle must not leave bare
	// imports behind — adapter-node externalizes these three by default,
	// which 500s every SSR route once the .app leaves a directory that
	// happens to contain a node_modules ancestor. Bundle them instead.
	ssr: { noExternal: ['three', 'marked', 'dompurify'] },

	// P0-4: bind dev and preview to loopback only — /api/* must never be
	// reachable from the LAN. The shared-secret/Origin guard in #lib/config is
	// the second line of defence (DNS rebinding, hostile local pages).
	server: {
		host: '127.0.0.1',
		...(useGoBackend ? { proxy: { '/api': goApiTarget } } : {})
	},
	preview: { host: '127.0.0.1' }
});
