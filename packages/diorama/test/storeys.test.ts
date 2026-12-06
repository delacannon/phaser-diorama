import { describe, expect, it } from 'vitest';
import { Entity } from '../src/entities/Entity.js';
import { type LevelLayer, type LevelStorey, World } from '../src/world/World.js';
import { StackedHeightMap } from '../src/world/Storeys.js';
import { createSystem } from './helpers.js';

class Mover extends Entity {
	override size = { x: 16, y: 16 };
}

const W = 7, H = 3, TS = 64;
const grid = (fn: (x: number, y: number) => number): number[][] =>
	Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => fn(x, y)));
const layer = (name: string, data: number[][], tileset = true): LevelLayer =>
	({ name, tilesize: TS, data, ...(tileset ? { tilesetName: 'tiles' } : {}) });

/**
 * A corridor along row 1. Storey 0 has floor at x 1..3, with two ramp tiles (x 2, 3)
 * rising east to 128. Storey 1 has floor at x 4..5 at height 128, and a hole above
 * the ramps.
 */
function level(): { storeys: LevelStorey[] } {
	const lower = (x: number, y: number): boolean => y === 1 && x >= 1 && x <= 3;
	const upper = (x: number, y: number): boolean => y === 1 && x >= 4 && x <= 5;
	const s0: LevelStorey = {
		layer: [
			layer('floor', grid((x, y) => (lower(x, y) ? 1 : 0))),
			layer('collision', grid((x, y) => (lower(x, y) || (y === 1 && x === 4) ? 0 : 1)), false),
			layer('heights', grid((x, y) => (y === 1 && x === 3 ? 64 : y === 1 && x >= 4 ? 128 : 0)), false),
			layer('ceilingHeights', grid((x, y) => (y === 1 && x === 1 ? 64 : 192)), false),
			layer('ramps', grid((x, y) => (y === 1 && (x === 2 || x === 3) ? 2 : 0)), false)
		]
	};
	const s1: LevelStorey = {
		layer: [
			layer('floor', grid((x, y) => (upper(x, y) ? 1 : 0))),
			layer('collision', grid((x, y) => (upper(x, y) || (y === 1 && x <= 3 && x >= 1) ? 0 : 1)), false),
			layer('heights', grid(() => 128), false),
			layer('ceilingHeights', grid(() => 192), false)
		]
	};
	return { storeys: [s0, s1] };
}

function load(): { world: World; step(): void } {
	const sys = createSystem();
	const world = new World(sys.system);
	world.loadLevel({ entities: [], layer: [], ...level() });
	world.gravity = 4;
	return { world, step: () => { sys.step(0.05); world.update(); } };
}

describe('Storeys', () => {
	it('builds one storey per entry with a stacked height map', () => {
		const { world } = load();
		expect(world.storeys).toHaveLength(2);
		expect(world.heightMap).toBeInstanceOf(StackedHeightMap);
		expect(world.culledSectors).not.toBeNull();
		// Highest storey by default, the lower one for a box at its height
		expect(world.getFloorHeight(5 * TS + 32, TS + 32)).toBe(128);
		expect(world.storeyAt(5 * TS + 32, TS + 32, 128)).toBe(1);
		expect(world.storeyAt(1 * TS + 32, TS + 32, 0)).toBe(0);
	});

	it('walks up a ramp into the storey above and back down', () => {
		const { world, step } = load();
		const e = world.spawnEntity(Mover, TS + 8, TS + 24);
		e.maxVel.x = 400;
		e.vel.x = 300;
		for (let i = 0; i < 40; i++) { step(); }
		expect(e.pos.x).toBe(6 * TS - 16);
		expect(e.pos.z).toBe(128);
		expect(world.storeyAt(e.pos.x + 8, e.pos.y + 8, e.pos.z)).toBe(1);

		e.vel.x = -300;
		for (let i = 0; i < 40; i++) { step(); }
		expect(e.pos.x).toBe(TS);
		expect(e.pos.z).toBe(0);
	});

	it('blocks at the edge of a storey that is too high to step on', () => {
		const { world, step } = load();
		// Remove the ramps: the upper floor is now a ledge 128 high
		world.storeyStack!.editStorey = 0;
		world.setStairs(2, 1, 0);
		world.setStairs(3, 1, 0);
		world.setFloorHeight(3, 1, 0);
		const e = world.spawnEntity(Mover, TS + 8, TS + 24);
		e.maxVel.x = 400;
		e.vel.x = 300;
		for (let i = 0; i < 40; i++) { step(); }
		expect(e.pos.x).toBe(4 * TS - 16);
		expect(e.pos.z).toBe(0);
	});
});
