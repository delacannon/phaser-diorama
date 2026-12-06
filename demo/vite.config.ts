import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
	base: './',
	resolve: {
		// Use the plugin sources directly, so changes to the plugin hot reload
		alias: {
			'phaser-diorama': fileURLToPath(new URL('../packages/diorama/src/index.ts', import.meta.url))
		}
	},
	build: {
		chunkSizeWarningLimit: 2500,
		// A static multi page site: the start page plus one page per example game.
		// `base: './'` keeps all links relative, so `dist/` can be hosted in any
		// folder (GitHub Pages project sites included).
		rollupOptions: {
			input: {
				main: fileURLToPath(new URL('./index.html', import.meta.url)),
				docs: fileURLToPath(new URL('./docs.html', import.meta.url)),
				fps: fileURLToPath(new URL('./fps.html', import.meta.url)),
				crawler: fileURLToPath(new URL('./crawler.html', import.meta.url)),
				shmup: fileURLToPath(new URL('./shmup.html', import.meta.url)),
				rail: fileURLToPath(new URL('./rail.html', import.meta.url)),
				arena: fileURLToPath(new URL('./arena.html', import.meta.url)),
				race: fileURLToPath(new URL('./race.html', import.meta.url)),
				platform: fileURLToPath(new URL('./platform.html', import.meta.url)),
				puzzle: fileURLToPath(new URL('./puzzle.html', import.meta.url)),
				defense: fileURLToPath(new URL('./defense.html', import.meta.url)),
				maze: fileURLToPath(new URL('./maze.html', import.meta.url)),
				danmaku: fileURLToPath(new URL('./danmaku.html', import.meta.url)),
				runner: fileURLToPath(new URL('./runner.html', import.meta.url)),
				slopes: fileURLToPath(new URL('./slopes.html', import.meta.url)),
				octo: fileURLToPath(new URL('./octo.html', import.meta.url)),
				jrpg: fileURLToPath(new URL('./jrpg.html', import.meta.url)),
				cards: fileURLToPath(new URL('./cards.html', import.meta.url)),
				lancer: fileURLToPath(new URL('./lancer.html', import.meta.url)),
				somna: fileURLToPath(new URL('./somna.html', import.meta.url)),
				derelict: fileURLToPath(new URL('./derelict.html', import.meta.url)),
				kana: fileURLToPath(new URL('./kana.html', import.meta.url)),
				flutter: fileURLToPath(new URL('./flutter.html', import.meta.url)),
				leap: fileURLToPath(new URL('./leap.html', import.meta.url)),
				tactics: fileURLToPath(new URL('./tactics.html', import.meta.url)),
				editor: fileURLToPath(new URL('./editor.html', import.meta.url))
			}
		}
	}
});
