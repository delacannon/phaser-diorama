import { LoadingScreen } from 'phaser-diorama';
import {
	createDoor, createHudGraphics, createIndustrialTiles, createLights, createShmupSprites, createSky, createSprites,
	createTiles
} from '../assets';
import { setupDiorama } from '../game';
import { G } from '../state';
import { DioramaScene } from './DioramaScene';

/**
 * @classdesc
 * Shows the Diorama loading screen (a spinning 3D block) while the
 * demo's textures are generated. In a regular game you would load your
 * assets in preload() and feed the Loader's progress into `loading.status`:
 *
 *   this.load.on('progress', (v: number) => { loading.status = v; });
 *
 * It is the first scene of every example page: once all textures exist it starts the
 * scene named by `G.firstScene`. Plugin features shown: `LoadingScreen` and
 * `diorama.drawCallback`.
 */
export class BootScene extends DioramaScene {
	/** The plugin's loading screen; its `draw` function replaces the world drawing. */
	private loading!: LoadingScreen;
	/**
	 * The texture generators that still have to run, in order. `update()` runs one per
	 * frame.
	 */
	private tasks: (() => void)[] = [];
	/**
	 * The number of tasks at the start, to compute the progress.
	 *
	 * @default 0
	 */
	private total = 0;
	/**
	 * Time since the scene was created, in milliseconds (Phaser's frame delta, not the
	 * plugin's `tick`).
	 *
	 * @default 0
	 */
	private elapsed = 0;

	/**
	 * Registers the scene under the key `boot`.
	 */
	constructor() {
		super('boot');
	}

	/**
	 * Sets up the plugin, puts the loading screen in place of the world and queues the
	 * texture generators. Called by Phaser when the scene starts.
	 */
	create(): void {
		// The loading screen needs a renderer and a camera, so the plugin has to be set
		// up in this scene as well; no level is loaded here
		setupDiorama(this.diorama);
		this.loading = new LoadingScreen(this.diorama);
		// While a drawCallback is set the plugin calls it instead of drawing the world
		// and the HUD. The plugin resets it to null when this scene shuts down.
		this.diorama.drawCallback = this.loading.draw;

		// Each generator (see assets.ts) registers one or more Phaser canvas textures
		this.tasks = [createTiles, createIndustrialTiles, createLights, createSky, createDoor, createSprites, createShmupSprites, createHudGraphics].map(fn => () => fn(this));
		this.total = this.tasks.length;
		this.elapsed = 0;
	}

	/**
	 * Runs the next texture generator, updates the progress of the loading screen and
	 * starts the first game scene when everything is done.
	 *
	 * @override
	 *
	 * @param _time - The current time, in milliseconds. Not used.
	 * @param delta - The time since the last frame, in milliseconds.
	 */
	override update(_time: number, delta: number): void {
		// One task per frame, so the loading screen keeps animating
		this.tasks.shift()?.();
		this.elapsed += delta;

		// Don't let the loading screen just flash by: the progress shown is the share of
		// finished tasks, but it takes at least 1.2 seconds to reach 1
		const done = (this.total - this.tasks.length) / this.total;
		this.loading.status = Math.min(done, this.elapsed / 1200);

		if (this.loading.status >= 1) {
			this.scene.start(G.firstScene);
		}
	}
}
