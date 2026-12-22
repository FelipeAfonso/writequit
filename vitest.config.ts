import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	// Provides the $lib, $env and $app imports
	plugins: [sveltekit()],
	test: {
		include: ['convex/**/*.test.ts', 'src/**/*.test.ts'],
		environment: 'edge-runtime',
		server: { deps: { inline: ['convex-test'] } }
	}
});
