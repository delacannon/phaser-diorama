import { describe, expect, it } from 'vitest';
import { enableEntityPool, Entity } from '../src/entities/Entity.js';
import { levelFromTilemap } from '../src/tilemaps/LevelFromTilemap.js';
import { World } from '../src/world/World.js';
import { createSystem, createWorld, levelFromRows } from './helpers.js';

const ROOM = [
	'#######',
	'#.....#',
	'#.....#',
	'#.....#',
	'#######'
];

class Mover extends Entity {
	override size = { x: 16, y: 16 };
}

class Hunter extends Entity {
	override size = { x: 16, y: 16 };
	override type = Entity.TYPE.A;
	override checkAgainst = Entity.TYPE.B;
	hits = 0;
	override check(other: Entity): void { this.hits++; other.kill(); }
}

class Prey extends Entity {
	override size = { x: 16, y: 16 };
	override type = Entity.TYPE.B;
}

describe('World', () => {
	it('loads a level and builds sectors', () => {
		const { world } = createWorld(ROOM);
		expect(world.tilesize).toBe(64);
		expect(world.culledSectors).not.toBeNull();
		expect(world.getMapByName('walls')).not.toBeNull();
		expect(world.getFloorHeight(100, 100)).toBe(0);
		expect(world.getCeilingHeight(100, 100)).toBe(64);
	});

	it('needs a floor layer', () => {
		const world = new World(createSystem().system);
		expect(() => world.loadLevel({ entities: [], layer: [] })).toThrow(/floor/);
	});

	it('spawns level entities by registered name and applies settings', () => {
		const world = new World(createSystem().system);
		world.registerEntities({ Mover });
		world.loadLevel(levelFromRows(ROOM, {
			entities: [{ type: 'Mover', x: 100, y: 100, settings: { name: 'bob', health: 3 } }]
		}));
		const bob = world.getEntityByName('bob')!;
		expect(bob).toBeInstanceOf(Mover);
		expect(bob.health).toBe(3);
		expect(world.getEntitiesByType('Mover')).toHaveLength(1);
		expect(() => world.spawnEntity('Nope', 0, 0)).toThrow(/registerEntities/);
		expect(world.getEntitiesByType('Nope')).toEqual([]);
	});

	it('moves entities and stops them at walls', () => {
		const { world, step } = createWorld(ROOM);
		const e = world.spawnEntity(Mover, 100, 100);
		e.vel.x = 400;
		for (let i = 0; i < 120; i++) { step(); }
		expect(e.pos.x).toBe(6 * 64 - 16);
		expect(e.vel.x).toBe(0);
		expect(e.pos.y).toBe(100);
	});

	it('applies gravity and lands on the floor', () => {
		const { world, step } = createWorld(ROOM);
		world.gravity = 4;
		const e = world.spawnEntity(Mover, 100, 100);
		e.pos.z = 30;
		for (let i = 0; i < 120; i++) { step(); }
		expect(e.pos.z).toBe(0);
		expect(e.standing).toBe(true);
	});

	it('runs entity checks and removes killed entities', () => {
		const { world, step } = createWorld(ROOM);
		const hunter = world.spawnEntity(Hunter, 100, 100);
		world.spawnEntity(Prey, 108, 100);
		world.spawnEntity(Prey, 300, 200);
		step();
		expect(hunter.hits).toBe(1);
		expect(world.getEntitiesByType(Prey)).toHaveLength(1);
		expect(world.entities).toHaveLength(2);
	});

	it('checks an overlapping pair again in every frame', () => {
		class Toucher extends Entity {
			override size = { x: 16, y: 16 };
			override type = Entity.TYPE.A;
			override checkAgainst = Entity.TYPE.B;
			touches_ = 0;
			override check(): void { this.touches_++; }
		}
		const { world, step } = createWorld(ROOM);
		world.spawnEntity(Prey, 104, 100);
		const t = world.spawnEntity(Toucher, 100, 100);
		for (let i = 0; i < 5; i++) { step(); }
		expect(t.touches_).toBe(5);
	});

	it('does not stop a fast entity at the foot of a steep ramp', () => {
		const heights = ROOM.map(r => Array.from(r, () => 0));
		const ramps = ROOM.map(r => Array.from(r, () => 0));
		heights[2][4] = 4; heights[2][5] = 4;
		ramps[2][3] = 2; // EAST, rise 64 over one tile
		const sys = createSystem();
		const w = new World(sys.system);
		const level = levelFromRows(ROOM);
		level.layer.push({ name: 'heights', tilesize: 64, data: heights, scale: 16 }, { name: 'ramps', tilesize: 64, data: ramps });
		w.loadLevel(level);
		w.gravity = 4;
		const e = w.spawnEntity(Mover, 64 + 8, 2 * 64 + 24);
		e.vel.x = 520;
		for (let i = 0; i < 40; i++) { sys.step(0.05); w.update(); }
		expect(e.pos.x).toBe(6 * 64 - 16);
		expect(e.pos.z).toBe(64);
		// And fast down again, without leaving the ground
		e.vel.x = -520;
		let airborne = 0;
		for (let i = 0; i < 40; i++) { sys.step(0.05); w.update(); if (!e.standing) { airborne++; } }
		expect(e.pos.z).toBe(0);
		expect(airborne).toBe(0);
	});

	it('reuses pooled entities', () => {
		class Shot extends Entity {}
		enableEntityPool(Shot);
		const { world, step } = createWorld(ROOM);
		const a = world.spawnEntity(Shot, 100, 100);
		a.kill();
		step();
		const b = world.spawnEntity(Shot, 200, 150);
		expect(b).toBe(a);
		expect(b._killed).toBe(false);
		expect(b.pos).toMatchObject({ x: 200, y: 150, z: 0 });
	});

	it('edits the level at runtime', () => {
		const { world, step } = createWorld(ROOM);
		const e = world.spawnEntity(Mover, 5 * 64, 100);
		e.vel.x = 400;
		world.carve(6, 1, 1, 2);
		for (let i = 0; i < 30; i++) { step(); }
		expect(e.pos.x).toBeGreaterThan(6 * 64);
		world.fill(3, 2, 3);
		expect(world.collisionMap.data[2][3]).toBe(1);
		expect(world.getMapByName('floor')!.data[2][3]).toBe(0);
		expect(() => world.setFloorHeight(1, 1, 16)).toThrow(/heights/);
	});

	it('supports heights: steps block, lifts carry', () => {
		const heights = ROOM.map(r => Array.from(r, () => 0));
		heights[1][3] = 2;
		const sys = createSystem();
		const w = new World(sys.system);
		const level = levelFromRows(ROOM);
		level.layer.push({ name: 'heights', tilesize: 64, data: heights, scale: 16 });
		w.loadLevel(level);
		expect(w.getFloorHeight(3 * 64 + 32, 64 + 32)).toBe(32);

		const e = w.spawnEntity(Mover, 64 + 8, 64 + 8);
		e.vel.x = 200;
		for (let i = 0; i < 120; i++) { sys.step(); w.update(); }
		expect(e.pos.x).toBe(3 * 64 - 16);

		w.setFloorHeight(1, 1, 24);
		e.pos.x = 64 + 8; e.vel.x = 0;
		sys.step(); w.update();
		expect(e.pos.z).toBe(24);
	});

	it('creates a collision map on demand and reports missing tilesets', () => {
		const level = levelFromRows(ROOM);
		level.layer = level.layer.filter(l => l.name !== 'collision');
		const sys = createSystem();
		const world = new World(sys.system);
		world.loadLevel(level);
		world.fill(3, 2, 3);
		const e = world.spawnEntity(Mover, 64 + 8, 2 * 64 + 8);
		e.vel.x = 300;
		for (let i = 0; i < 60; i++) { sys.step(); world.update(); }
		expect(e.pos.x).toBe(3 * 64 - 16);

		const broken = levelFromRows(ROOM);
		delete broken.layer[0].tilesetName;
		expect(() => new World(createSystem().system).loadLevel(broken)).toThrow(/tilesetName/);
	});

	it('supports ramps: smooth floor, walkable both ways, editable', () => {
		const heights = ROOM.map(r => Array.from(r, () => 0));
		const ramps = ROOM.map(r => Array.from(r, () => 0));
		heights[2][4] = 3; heights[2][5] = 3;
		ramps[2][3] = 2; // STAIRS.EAST: rises from 0 to the 48 of tile (4, 2)
		const sys = createSystem();
		const w = new World(sys.system);
		const level = levelFromRows(ROOM);
		level.layer.push(
			{ name: 'heights', tilesize: 64, data: heights, scale: 16 },
			{ name: 'ramps', tilesize: 64, data: ramps }
		);
		w.loadLevel(level);
		const hm = w.heightMap!;
		expect(hm.isRamp(3, 2)).toBe(true);
		expect(w.getFloorHeight(3 * 64 + 32, 2 * 64 + 32)).toBeCloseTo(24);
		// No steps: the drawn height equals the logical one
		expect(hm.getSteppedHeight(3 * 64 + 16, 2 * 64 + 32)).toBeCloseTo(12);

		// Walk up...
		w.gravity = 4;
		const e = w.spawnEntity(Mover, 64 + 8, 2 * 64 + 24);
		e.vel.x = 120;
		for (let i = 0; i < 150; i++) { sys.step(); w.update(); }
		expect(e.pos.x).toBe(6 * 64 - 16);
		expect(e.pos.z).toBe(48);
		// ...and back down, staying on the ground
		e.vel.x = -120;
		let airborne = 0;
		for (let i = 0; i < 150; i++) { sys.step(); w.update(); if (!e.standing) { airborne++; } }
		expect(e.pos.z).toBe(0);
		expect(airborne).toBe(0);

		w.setStairs(3, 2, 0);
		expect(hm.isRamp(3, 2)).toBe(false);
		expect(w.getFloorHeight(3 * 64 + 32, 2 * 64 + 32)).toBe(0);
	});

	it('sees through portals from a camera exactly on a sector edge', () => {
		const rows = ['##########', '#........#', '#........#', '#........#', '#........#', '#........#', '##########'];
		const { world } = createWorld(rows);
		const sectors = world.culledSectors!;
		const edge = sectors.sectorSize * 64;
		// Looking along +x from the sector edge at x = 256: the next sector must be visible
		const visible = sectors.collectVisibleSectors(edge, 3 * 64 + 10, 0, Math.PI / 2);
		expect(visible.length).toBeGreaterThan(1);
		const visible2 = sectors.collectVisibleSectors(3 * 64 + 10, edge, Math.PI / 2, Math.PI / 2);
		expect(visible2.length).toBeGreaterThan(1);
	});

	it('clearLevel frees everything', () => {
		const { world } = createWorld(ROOM);
		world.spawnEntity(Mover, 100, 100);
		world.clearLevel();
		expect(world.entities).toHaveLength(0);
		expect(world.culledSectors).toBeNull();
	});
});

describe('levelFromTilemap', () => {
	it('converts layers, tilesets, properties and objects', () => {
		const tile = (index: number): { index: number } => ({ index });
		const map = {
			tileWidth: 32,
			tilesets: [{ name: 'dungeon', firstgid: 1, total: 100 }, { name: 'numbers', firstgid: 101, total: 16 }],
			layers: [
				{ name: 'floor', tileWidth: 32, properties: [], data: [[tile(1), tile(5)], [tile(-1), null]] },
				{ name: 'collision', tileWidth: 32, properties: [], data: [[tile(7), tile(-1)], [tile(-1), tile(-1)]] },
				{ name: 'heights', tileWidth: 32, properties: [{ name: 'scale', value: 8 }], data: [[tile(103), tile(-1)], [tile(-1), tile(-1)]] }
			],
			objects: [{ objects: [
				{ name: 'boss', type: 'Blob', x: 10, y: 20, properties: [{ name: 'health', value: 50 }] },
				{ name: 'Player', type: '', x: 1, y: 2 }
			] }]
		};
		const level = levelFromTilemap(map as never, { tilesets: { dungeon: 'tiles' } });
		expect(level.layer[0]).toMatchObject({ name: 'floor', tilesize: 32, tilesetName: 'tiles', data: [[1, 5], [0, 0]] });
		expect(level.layer[1].data).toEqual([[1, 0], [0, 0]]);
		expect(level.layer[2]).toMatchObject({ scale: 8, data: [[3, 0], [0, 0]] });
		expect(level.entities).toEqual([
			{ type: 'Blob', x: 10, y: 20, settings: { health: 50, name: 'boss' } },
			{ type: 'Player', x: 1, y: 2, settings: { name: 'Player' } }
		]);
	});
});
