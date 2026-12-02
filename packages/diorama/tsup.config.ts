import { defineConfig, type Options } from 'tsup';

/** Resolves `phaser` to the global `Phaser` object, for the script tag build. */
const phaserGlobal: NonNullable<Options['esbuildPlugins']>[number] = {
	name: 'phaser-global',
	setup(build) {
		build.onResolve({ filter: /^phaser$/ }, () => ({ path: 'phaser', namespace: 'phaser-global' }));
		build.onLoad({ filter: /.*/, namespace: 'phaser-global' }, () => ({
			contents: 'module.exports = globalThis.Phaser;',
			loader: 'js'
		}));
	}
};

export default defineConfig([
	// ES module for bundlers; Phaser stays an external peer dependency
	{
		entry: ['src/index.ts'],
		format: 'esm',
		target: 'es2020',
		external: ['phaser'],
		sourcemap: true,
		clean: true
	},
	// Script tag build: load after Phaser, exposes the global `Diorama`
	{
		entry: { 'phaser-diorama': 'src/index.ts' },
		format: 'iife',
		globalName: 'Diorama',
		target: 'es2020',
		platform: 'browser',
		minify: true,
		sourcemap: true,
		noExternal: [/.*/],
		esbuildPlugins: [phaserGlobal],
		outExtension: () => ({ js: '.min.js' })
	}
]);
