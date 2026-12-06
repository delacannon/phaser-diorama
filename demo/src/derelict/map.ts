import type { LevelData } from 'phaser-diorama';
import { LIGHT_LEVELS, T, TEX } from './assets';

/** Edge length of a tile, in pixels / world units. */
export const TS = 64;
/** World units per height step of the height layers. */
const STEP = 16;

/** A tile position. */
export interface Cell { x: number; y: number }

/** Everything that is spawned into the level, by kind. */
export type SpawnKind =
	| 'skitter' | 'spitter' | 'door' | 'slate' | 'lever' | 'ammo' | 'med' | 'flamer' | 'keypad'
	| 'relic' | 'torpedo' | 'deadWarden' | 'deadPilgrim' | 'candle' | 'husk' | 'leaper';

/** One thing to spawn, centered on a tile. `id` selects the log of a slate or the index of a lever. */
export interface Spawn { kind: SpawnKind; x: number; y: number; id?: number }

/** The first level, built in code: grid, level data, spawns and puzzle positions. */
export interface DerelictMap {
	width: number;
	height: number;
	/** `solid[y][x]` mirrors the collision layer; the scene keeps it in sync when it carves. */
	solid: boolean[][];
	level: LevelData;
	spawns: Spawn[];
	/** Floor tiles where the brood crawls out of the ducts. */
	vents: Cell[];
	start: Cell;
	/** 0 = north, counter clockwise. */
	startAngle: number;
	/** The blast door that opens when the power is restored. */
	powerDoor: Cell;
	/** The reliquary vault door, opened with the keypad. */
	vaultDoor: Cell;
	/** The biomass growth that blocks the nave; burned with the flamer. */
	biomass: Cell[];
	/** Where the Brood Matriarch breaks through when the relic is taken. */
	motherAt: Cell;
	/** The torpedo room: reaching this area with the relic ends the level. */
	extraction: { x1: number; y1: number; x2: number; y2: number };
	/** Scripted scares: fire once when the player enters the rectangle. */
	scares: { id: string; x1: number; y1: number; x2: number; y2: number }[];
}

/** Wall characters and their tiles. */
const WALLS: Record<string, number> = {
	'#': T.WALL, W: T.WARN, B: T.WALL_BLOOD, S: T.SCRAWL, K: T.CLAW, C: T.COCOON, J: T.GOTHIC_BLOOD, H: T.HIVE, X: T.BIOMASS, '1': T.BLAST, '2': T.BLAST, T: T.TERMINAL, G: T.GOTHIC
};
/** Floor characters and their tiles; lamp characters are deck floor. */
const FLOORS: Record<string, number> = {
	'.': T.FLOOR, ',': T.GRATE, '~': T.BLOOD, '=': T.GORE, ';': T.RESIN, '%': T.REMAINS, '&': T.GIBS, '$': T.FLESH,
	r: T.FLOOR, c: T.FLOOR, g: T.FLOOR, b: T.GRATE, p: T.RESIN
};
/** Light sources: color and reach in tiles. */
const LAMPS: Record<string, [number, number]> = {
	r: [0xff3020, 4.5], c: [0xffb060, 4.5], g: [0x60ff90, 3.5], b: [0x60a0ff, 3.5], p: [0xc060ff, 4], W: [0xff2810, 3.5]
};

/** Deterministic hash -> 0..1, so the wreck looks the same on every run. */
function hash(x: number, y: number, seed: number): number {
	let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Picks one of `options` ([tile, chance] pairs, tried in order) or keeps `base`. */
function pick(base: number, r: number, options: [number, number][]): number {
	let acc = 0;
	for (const [tile, chance] of options) {
		acc += chance;
		if (r < acc) { return tile; }
	}
	return base;
}

/** Swaps plain tiles for variants: vents, pipes, stained glass, eggs, blood. */
function vary(layer: 'wall' | 'floor' | 'ceiling', tile: number, x: number, y: number): number {
	const r = hash(x, y, layer === 'wall' ? 1 : layer === 'floor' ? 2 : 3);
	if (layer === 'wall') {
		if (tile === T.WALL) {
			return pick(tile, r, [
				[T.WALL_BLOOD, 0.04], [T.WALL_BLOOD2, 0.04], [T.CLAW, 0.03], [T.WALL_GUTS, 0.03],
				[T.WALL_VENT, 0.1], [T.WALL_PIPES, 0.12], [T.WALL_STENCIL, 0.05], [T.WALL_CABLES, 0.08]
			]);
		}
		if (tile === T.GOTHIC) { return pick(tile, r, [[T.GOTHIC_BLOOD, 0.1], [T.GOTHIC_GLASS, 0.16], [T.GOTHIC_SAINT, 0.12]]); }
		if (tile === T.HIVE) { return pick(tile, r, [[T.HIVE_EGGS, 0.3], [T.COCOON, 0.06]]); }
		return tile;
	}
	if (layer === 'floor') {
		if (tile !== T.FLOOR) { return tile; }
		// Whole patches of a different plating, then single odd tiles
		if (hash(x >> 2, y >> 2, 4) < 0.25) { return r < 0.08 ? T.TRAIL : T.FLOOR_DIAMOND; }
		return pick(tile, r, [[T.TRAIL, 0.07], [T.FLOOR_CRACKED, 0.08], [T.FLOOR_HATCH, 0.05], [T.FLOOR_HAZARD, 0.04], [T.BLOOD, 0.03]]);
	}
	return pick(tile, r, [[T.CEIL_BLOOD, 0.07], [T.CEIL_VENT, 0.1], [T.CEIL_PIPES, 0.14]]);
}

/** Builds the first level: "The Vigil of Saint Ashra", deck 9. */
export function buildDerelictMap(): DerelictMap {
	const W = 49, H = 29;
	const g: string[][] = Array.from({ length: H }, () => new Array<string>(W).fill('#'));
	const spawns: Spawn[] = [];
	const room = (x1: number, y1: number, x2: number, y2: number, ch = '.'): void => {
		for (let y = y1; y <= y2; y++) { for (let x = x1; x <= x2; x++) { g[y][x] = ch; } }
	};
	const put = (x: number, y: number, ch: string): void => { g[y][x] = ch; };
	const style = (x1: number, y1: number, x2: number, y2: number, ch: string): void => {
		for (let y = y1; y <= y2; y++) { for (let x = x1; x <= x2; x++) { if (g[y][x] === '#') { g[y][x] = ch; } } }
	};
	const at = (kind: SpawnKind, x: number, y: number, id?: number): void => { spawns.push({ kind, x, y, id }); };

	// --- The breach: where our boarding torpedo bit into the hull
	room(1, 12, 4, 16, ',');
	put(2, 11, 'W'); put(2, 17, 'W');
	put(1, 14, 'r');
	at('torpedo', 1, 14);
	// Corridor to the hub
	room(5, 14, 8, 14);
	put(7, 13, 'W'); put(7, 15, 'S'); put(5, 13, 'B');
	at('door', 6, 14);

	// --- The pilgrim hub
	room(9, 10, 17, 18);
	put(11, 12, '#'); put(15, 12, '#'); put(11, 16, '#'); put(15, 16, '#');
	put(13, 11, 'c'); at('candle', 13, 11);
	put(11, 14, '~'); put(12, 15, '~'); put(12, 14, '='); put(14, 17, '~'); put(16, 11, '~');
	at('husk', 10, 11); at('deadPilgrim', 16, 17); at('husk', 12, 14); at('husk', 15, 17);
	put(14, 13, '&');
	at('slate', 10, 17, 0);
	at('skitter', 16, 13); at('skitter', 16, 15);

	// --- Crew dormitory to the north
	room(13, 8, 13, 9); at('door', 13, 9);
	room(5, 1, 18, 7);
	for (const x of [8, 11, 15]) { put(x, 3, '#'); put(x, 5, '#'); }
	put(12, 4, 'r'); put(5, 1, ',');
	put(4, 3, 'B'); put(19, 6, 'K'); put(10, 0, 'K'); put(16, 3, '&');
	put(16, 2, '='); put(17, 3, '~'); put(15, 2, '~');
	at('deadWarden', 16, 2); at('flamer', 17, 2);
	put(6, 2, '~'); at('slate', 6, 2, 1);
	at('ammo', 17, 6);
	at('deadPilgrim', 9, 6);
	at('spitter', 10, 6); at('skitter', 6, 6); at('skitter', 13, 2);

	// --- Engineering to the south: the breaker puzzle
	room(13, 19, 13, 20); at('door', 13, 19);
	room(7, 21, 19, 26, ',');
	put(13, 23, 'W');
	put(8, 25, 'r'); put(18, 24, 'r'); put(13, 25, 'g');
	for (let i = 0; i < 4; i++) {
		put(10 + i * 2, 27, 'T');
		at('lever', 10 + i * 2, 26, i);
	}
	at('slate', 18, 22, 2);
	at('med', 8, 22);
	at('skitter', 17, 25); at('skitter', 9, 24); at('spitter', 18, 21);
	at('leaper', 15, 22);
	put(6, 24, 'B'); put(20, 23, 'K'); put(11, 24, '&');

	// --- The sealed bulkhead east of the hub, and the pilgrim nave behind it
	room(18, 14, 20, 14);
	put(19, 14, '1');
	put(18, 13, 'W');
	room(21, 13, 32, 15);
	style(20, 12, 33, 16, 'G');
	put(24, 13, 'c'); put(30, 15, 'c');
	at('candle', 24, 13); at('candle', 30, 15);
	put(22, 14, '~'); put(23, 14, '~'); put(25, 14, '='); put(26, 15, '~'); put(28, 13, '~');
	at('deadWarden', 25, 14); at('deadPilgrim', 31, 13); at('husk', 22, 15); at('leaper', 28, 14);
	put(23, 12, 'J'); put(30, 16, 'J'); put(26, 16, 'J'); put(27, 14, '&');
	at('ammo', 21, 13);
	at('skitter', 29, 14); at('skitter', 31, 15); at('spitter', 32, 13);

	// --- The nest north of the nave
	room(27, 12, 27, 12); at('door', 27, 12);
	room(23, 3, 31, 11, ';');
	style(22, 2, 32, 11, 'H');
	put(26, 6, 'C'); put(28, 7, 'C'); put(24, 7, 'C');
	for (const [x, y] of [[22, 5], [22, 9], [32, 4], [32, 8], [26, 2], [30, 2]]) { put(x, y, 'C'); }
	for (const [x, y] of [[27, 8], [28, 8], [27, 9], [26, 8], [29, 6]]) { put(x, y, '$'); }
	at('leaper', 27, 5);
	put(25, 9, 'p'); put(30, 5, 'p');
	put(30, 4, '%'); at('slate', 30, 4, 3); at('deadWarden', 29, 4);
	put(23, 3, '%'); put(31, 11, '%'); put(27, 4, '=');
	at('ammo', 24, 4); at('med', 23, 10);
	at('spitter', 25, 5); at('spitter', 29, 9);
	at('skitter', 24, 9); at('skitter', 28, 3); at('skitter', 30, 10); at('skitter', 26, 10); at('skitter', 31, 7);

	// --- The biomass blocking the nave, and the chapel-bridge behind it
	const biomass = [{ x: 33, y: 13 }, { x: 33, y: 14 }, { x: 33, y: 15 }];
	for (const b of biomass) { put(b.x, b.y, 'X'); }
	room(34, 8, 42, 20);
	style(33, 7, 43, 21, 'G');
	for (const [x, y] of [[36, 10], [40, 10], [36, 18], [40, 18]]) { put(x, y, 'G'); }
	put(38, 9, 'c'); put(38, 19, 'c'); put(35, 14, 'c'); put(41, 14, 'c');
	at('candle', 38, 9); at('candle', 38, 19); at('candle', 35, 14);
	put(37, 12, '~'); put(38, 13, '='); put(39, 15, '~'); put(37, 16, '~'); put(41, 11, '~');
	at('husk', 37, 12); at('husk', 41, 16); at('deadPilgrim', 39, 17); at('deadPilgrim', 35, 11);
	at('leaper', 38, 11); at('leaper', 39, 16);
	put(38, 13, '&');
	at('slate', 35, 19, 4);
	at('keypad', 42, 13);
	at('med', 42, 20); at('ammo', 34, 20);
	at('skitter', 39, 12); at('skitter', 41, 17); at('skitter', 37, 15); at('skitter', 41, 9);
	at('spitter', 35, 16);

	for (const [x, y] of [[33, 10], [43, 18], [37, 7], [40, 21]]) { put(x, y, 'J'); }

	// --- The reliquary vault
	put(43, 14, '2');
	room(44, 13, 47, 15, ',');
	put(47, 14, 'b');
	at('relic', 46, 14);

	// ------------------------------------------------------------------
	// Layers
	const floor: number[][] = [], ceiling: number[][] = [], walls: number[][] = [];
	const collision: number[][] = [], light: number[][] = [], colors: number[][] = [];
	const solid: boolean[][] = [];
	const lamps: { x: number; y: number; color: number; radius: number }[] = [];
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const l = LAMPS[g[y][x]];
			if (l) { lamps.push({ x, y, color: l[0], radius: l[1] }); }
		}
	}
	for (let y = 0; y < H; y++) {
		floor.push([]); ceiling.push([]); walls.push([]); collision.push([]); light.push([]); colors.push([]); solid.push([]);
		for (let x = 0; x < W; x++) {
			const ch = g[y][x];
			const wall = WALLS[ch] ?? 0;
			walls[y][x] = wall ? vary('wall', wall, x, y) : 0;
			floor[y][x] = wall ? 0 : vary('floor', FLOORS[ch] ?? T.FLOOR, x, y);
			ceiling[y][x] = wall ? 0 : vary('ceiling', T.CEILING, x, y);
			collision[y][x] = wall ? 1 : 0;
			solid[y][x] = !!wall;
			let best = 0, color = 0x7088a0;
			for (const lamp of lamps) {
				const v = 1 - Math.hypot(lamp.x - x, lamp.y - y) / lamp.radius;
				if (v > best) { best = v; color = lamp.color; }
			}
			light[y][x] = Math.round(Math.min(1, best * 1.25) * (LIGHT_LEVELS - 1)) + 1;
			colors[y][x] = color;
		}
	}

	// Ceilings: the chapel soars, the hub and nave are a little higher than the corridors
	const ceil = Array.from({ length: H }, () => new Array<number>(W).fill(0));
	const raise = (x1: number, y1: number, x2: number, y2: number, steps: number): void => {
		for (let y = y1; y <= y2; y++) { for (let x = x1; x <= x2; x++) { ceil[y][x] = steps; } }
	};
	raise(9, 10, 17, 18, 1);
	raise(21, 13, 32, 15, 2);
	raise(34, 8, 42, 20, 4);
	raise(7, 21, 19, 26, 1);
	raise(23, 3, 31, 11, 1);
	const zeros = Array.from({ length: H }, () => new Array<number>(W).fill(0));

	const base = { tilesize: TS, tilesetName: TEX.TILES };
	const level: LevelData = {
		entities: [],
		layer: [
			{ ...base, name: 'floor', data: floor },
			{ ...base, name: 'ceiling', data: ceiling },
			{ ...base, name: 'walls', data: walls },
			{ name: 'light', tilesize: TS, tilesetName: TEX.LIGHTS, data: light },
			{ name: 'light-colors', tilesize: TS, data: [], colors },
			{ name: 'collision', tilesize: TS, data: collision },
			{ name: 'heights', tilesize: TS, scale: STEP, data: zeros },
			{ name: 'ceilingHeights', tilesize: TS, scale: STEP, data: ceil }
		]
	};

	return {
		width: W, height: H, solid, level, spawns,
		vents: [{ x: 5, y: 1 }, { x: 9, y: 18 }, { x: 19, y: 26 }, { x: 7, y: 21 }, { x: 32, y: 15 }, { x: 27, y: 3 }, { x: 34, y: 8 }, { x: 42, y: 20 }, { x: 21, y: 15 }],
		start: { x: 3, y: 14 },
		startAngle: -Math.PI / 2,
		powerDoor: { x: 19, y: 14 },
		vaultDoor: { x: 43, y: 14 },
		biomass,
		motherAt: { x: 38, y: 14 },
		extraction: { x1: 1, y1: 12, x2: 4, y2: 16 },
		scares: [
			{ id: 'lightsOut', x1: 9, y1: 13, x2: 10, y2: 15 },
			{ id: 'scratch', x1: 13, y1: 19, x2: 13, y2: 21 },
			{ id: 'scream', x1: 21, y1: 13, x2: 22, y2: 15 },
			{ id: 'nest', x1: 27, y1: 10, x2: 27, y2: 11 },
			{ id: 'chapel', x1: 34, y1: 13, x2: 35, y2: 15 },
			{ id: 'quarters', x1: 13, y1: 6, x2: 13, y2: 7 }
		]
	};
}
