import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * Build of "Dungeons & Kanas" on its own, for itch.io: only the game page (no demo
 * site navigation), no public folder (the font is copied by `build:itch`), relative
 * paths so it runs inside itch's iframe. Output: `dist-itch/`, zipped by `build:itch`.
 */
export default defineConfig({
	base: './',
	publicDir: false,
	resolve: {
		alias: {
			'phaser-diorama': fileURLToPath(new URL('../packages/diorama/src/index.ts', import.meta.url))
		}
	},
	build: {
		outDir: 'dist-itch',
		emptyOutDir: true,
		chunkSizeWarningLimit: 2500,
		rollupOptions: { input: { index: fileURLToPath(new URL('./itch.html', import.meta.url)) } }
	}
});
