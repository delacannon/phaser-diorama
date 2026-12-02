import type { DioramaPlugin } from '../src/plugin/DioramaPlugin.js';
import { PerspectiveCamera } from '../src/renderer/PerspectiveCamera.js';
import { DioramaImage } from '../src/renderer/DioramaImage.js';
import { Timer } from '../src/time/Timer.js';
import { type LevelData, World } from '../src/world/World.js';

export interface TestSystem {
	system: DioramaPlugin;
	/** Advances the shared clock by one frame. */
	step(seconds?: number): void;
}

/** A stand-in for the plugin: no Phaser, no GL. Enough for all game logic. */
export function createSystem(): TestSystem {
	const images = new Map<string, DioramaImage>();
	const state = {
		tick: 0,
		camera: new PerspectiveCamera(75, 16 / 9, 1, 10000),
		renderer: { deleteMesh: (): void => {} },
		image(key: string): DioramaImage {
			let img = images.get(key);
			if (!img) { images.set(key, (img = new DioramaImage(key, null, 256, 256))); }
			return img;
		}
	};
	return {
		system: state as unknown as DioramaPlugin,
		step(seconds = 1 / 60): void { state.tick = Timer.step(seconds); }
	};
}

/** `#` = wall, anything else = floor. */
export function levelFromRows(rows: string[], extra: Partial<LevelData> = {}): LevelData {
	const grid = (fn: (c: string) => number): number[][] => rows.map(r => Array.from(r, fn));
	return {
		entities: [],
		layer: [
			{ name: 'floor', tilesize: 64, tilesetName: 'tiles', data: grid(c => (c === '#' ? 0 : 1)) },
			{ name: 'ceiling', tilesize: 64, tilesetName: 'tiles', data: grid(c => (c === '#' ? 0 : 2)) },
			{ name: 'walls', tilesize: 64, tilesetName: 'tiles', data: grid(c => (c === '#' ? 3 : 0)) },
			{ name: 'collision', tilesize: 64, data: grid(c => (c === '#' ? 1 : 0)) }
		],
		...extra
	};
}

/** Loads a level into a fresh world; `step()` advances clock and world by one frame. */
export function createWorld(rows: string[], extra?: Partial<LevelData>): { world: World; step(seconds?: number): void } {
	const sys = createSystem();
	const world = new World(sys.system);
	world.loadLevel(levelFromRows(rows, extra));
	return { world, step: (s?: number) => { sys.step(s); world.update(); } };
}
