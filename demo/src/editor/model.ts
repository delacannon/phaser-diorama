import { DIAGONAL, type LevelData, type LevelLayer, type LevelStorey, MAX_STOREYS, STAIRS } from 'phaser-diorama';
import { DEFAULT_PICK, TILE_PX } from './tiles';

/**
 * The document of the level editor and its conversion ("bake") into `LevelData`.
 *
 * A project is a grid of `width` x `height` cells on each of MAX_STOREYS storeys. Every
 * storey sits `storeySteps * step` world units above the one below it. Within a storey,
 * floor and ceiling heights are given in steps above the storey's base, so moving a
 * room to another storey keeps its shape. The bake turns this into the absolute height
 * layers that the plugin's `LevelData.storeys` expects, and derives what the plugin
 * needs for storeys to connect: ceilings that stop at the floor of the storey above,
 * hidden landing heights at the top of stairs, solid ground under storey 0.
 */

/** What a cell of a storey is. */
export const KIND = { VOID: 0, FLOOR: 1, WALL: 2 } as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/**
 * The cells of one storey, as one flat array per property (index `y * width + x`).
 * Typed arrays keep undo snapshots cheap.
 */
export interface StoreyGrid {
	/** KIND per cell. */
	k: Uint8Array;
	/** Floor tile (1-based tileset number). */
	f: Uint16Array;
	/** Ceiling tile, 0 = open (no ceiling drawn). */
	c: Uint16Array;
	/** Wall tile: the block of a WALL cell, or the face of a diagonal wall. */
	w: Uint16Array;
	/** Floor height in steps above the storey base. */
	h: Int16Array;
	/** Ceiling height in steps above the storey base. */
	ch: Int16Array;
	/** STAIRS direction, 0 = flat. */
	st: Uint8Array;
	/** 1 if the slope of `st` is a smooth ramp, 0 for stairs. */
	rp: Uint8Array;
	/** DIAGONAL value of a diagonal wall on a FLOOR cell, 0 = none. */
	dg: Uint8Array;
}

/** A dynamic point light. */
export interface LightDef {
	/** Map position, in pixels. */
	x: number;
	y: number;
	/** The storey it belongs to; its height is relative to that storey's base. */
	storey: number;
	/** Height above the storey base, in world units. */
	z: number;
	radius: number;
	/** 0xRRGGBB */
	color: number;
}

/** Where the walk mode starts. */
export interface SpawnDef { x: number; y: number; storey: number; angle: number }

/** Fog, ambient light and background of the preview and the export. */
export interface EnvDef {
	fog: number;
	fogNear: number;
	fogFar: number;
	/** Ambient brightness, 0..1.5. */
	ambient: number;
	clear: number;
}

/** The whole editor document. */
export interface Project {
	version: 1;
	name: string;
	width: number;
	height: number;
	/** World units per height step. */
	step: number;
	/** Height of a storey, in steps. */
	storeySteps: number;
	storeys: StoreyGrid[];
	spawn: SpawnDef;
	lights: LightDef[];
	env: EnvDef;
	/** Custom tiles as a PNG data URL of an atlas (8 tiles of 64 px per row), or null. */
	customTiles: string | null;
	/** Number of custom tiles in `customTiles`. */
	customCount: number;
}

/** The fields of StoreyGrid, for generic copies. */
export const FIELDS = ['k', 'f', 'c', 'w', 'h', 'ch', 'st', 'rp', 'dg'] as const;
type Field = (typeof FIELDS)[number];
const CTORS: Record<Field, new (n: number) => StoreyGrid[Field]> = {
	k: Uint8Array, f: Uint16Array, c: Uint16Array, w: Uint16Array, h: Int16Array, ch: Int16Array,
	st: Uint8Array, rp: Uint8Array, dg: Uint8Array
};

/**
 * Creates an empty storey: all cells VOID, with default tiles and a full height ceiling.
 *
 * @param n - Number of cells.
 * @param storeySteps - Storey height in steps, the default ceiling height.
 */
export function emptyStorey(n: number, storeySteps: number): StoreyGrid {
	const g = {} as Record<Field, StoreyGrid[Field]>;
	for (const f of FIELDS) { g[f] = new CTORS[f](n); }
	const s = g as unknown as StoreyGrid;
	s.f.fill(DEFAULT_PICK.floor);
	s.c.fill(DEFAULT_PICK.ceiling);
	s.w.fill(DEFAULT_PICK.wall);
	s.ch.fill(storeySteps);
	return s;
}

/** Deep copy of the storeys, for undo. */
export function cloneStoreys(storeys: StoreyGrid[]): StoreyGrid[] {
	return storeys.map(s => {
		const g = {} as Record<Field, StoreyGrid[Field]>;
		for (const f of FIELDS) { g[f] = s[f].slice(); }
		return g as unknown as StoreyGrid;
	});
}

/**
 * Creates an empty project.
 *
 * @param width - Width in cells.
 * @param height - Height in cells.
 */
export function emptyProject(width = 24, height = 24): Project {
	const storeySteps = 8;
	return {
		version: 1,
		name: 'untitled',
		width,
		height,
		step: 16,
		storeySteps,
		storeys: Array.from({ length: MAX_STOREYS }, () => emptyStorey(width * height, storeySteps)),
		spawn: { x: 2.5 * TILE_PX, y: 2.5 * TILE_PX, storey: 0, angle: 0 },
		lights: [],
		env: { fog: 0x0b1018, fogNear: 900, fogFar: 4200, ambient: 0.95, clear: 0x0b1018 },
		customTiles: null,
		customCount: 0
	};
}

// ---------------------------------------------------------------------------
// Editing operations. All take storey index s and cell x, y; out of range is ignored.

/** Index of a cell, or -1 outside of the grid. */
export function cellIndex(p: Project, x: number, y: number): number {
	return x < 0 || y < 0 || x >= p.width || y >= p.height ? -1 : y * p.width + x;
}

/** Makes a cell an open FLOOR cell with the given floor (and ceiling) tile. */
export function setFloor(p: Project, s: number, x: number, y: number, floor: number, ceiling: number | null): void {
	const i = cellIndex(p, x, y);
	if (i < 0) { return; }
	const g = p.storeys[s];
	if (g.k[i] !== KIND.FLOOR && ceiling !== null) { g.c[i] = ceiling; }
	g.k[i] = KIND.FLOOR;
	g.f[i] = floor;
}

/** Makes a cell a solid WALL block. */
export function setWall(p: Project, s: number, x: number, y: number, wall: number): void {
	const i = cellIndex(p, x, y);
	if (i < 0) { return; }
	const g = p.storeys[s];
	g.k[i] = KIND.WALL;
	g.w[i] = wall;
	g.st[i] = 0; g.dg[i] = 0;
}

/** Empties a cell: nothing to stand on (a hole into the storey below). */
export function setVoid(p: Project, s: number, x: number, y: number): void {
	const i = cellIndex(p, x, y);
	if (i < 0) { return; }
	const g = p.storeys[s];
	g.k[i] = KIND.VOID;
	g.st[i] = 0; g.dg[i] = 0; g.h[i] = 0;
}

/** Sets the ceiling tile of a FLOOR cell, 0 = open. */
export function setCeiling(p: Project, s: number, x: number, y: number, tile: number): void {
	const i = cellIndex(p, x, y);
	if (i >= 0 && p.storeys[s].k[i] === KIND.FLOOR) { p.storeys[s].c[i] = tile; }
}

/** Changes the floor height of a FLOOR or WALL cell by `delta` steps (clamped). */
export function addHeight(p: Project, s: number, x: number, y: number, delta: number): void {
	const i = cellIndex(p, x, y);
	if (i < 0 || p.storeys[s].k[i] === KIND.VOID) { return; }
	const g = p.storeys[s];
	g.h[i] = Math.max(-p.storeySteps, Math.min(g.ch[i] - 1, g.h[i] + delta));
}

/** Changes the ceiling height of a cell by `delta` steps (clamped above its floor). */
export function addCeiling(p: Project, s: number, x: number, y: number, delta: number): void {
	const i = cellIndex(p, x, y);
	if (i < 0) { return; }
	const g = p.storeys[s];
	g.ch[i] = Math.max(g.h[i] + 1, Math.min(p.storeySteps * MAX_STOREYS, g.ch[i] + delta));
}

/** Sets the floor height of a cell, in steps. */
export function setHeight(p: Project, s: number, x: number, y: number, h: number): void {
	const i = cellIndex(p, x, y);
	if (i < 0 || p.storeys[s].k[i] === KIND.VOID) { return; }
	const g = p.storeys[s];
	g.h[i] = Math.max(-p.storeySteps, Math.min(g.ch[i] - 1, h));
}

/** Makes a FLOOR cell stairs or a ramp that ascends in `dir` (0 = flat). */
export function setSlope(p: Project, s: number, x: number, y: number, dir: number, ramp: boolean): void {
	const i = cellIndex(p, x, y);
	if (i < 0 || p.storeys[s].k[i] !== KIND.FLOOR) { return; }
	const g = p.storeys[s];
	g.st[i] = dir; g.rp[i] = ramp ? 1 : 0;
	if (dir) { g.dg[i] = 0; }
}

/** Puts a diagonal wall (a DIAGONAL value, 0 = none) on a FLOOR cell. */
export function setDiagonal(p: Project, s: number, x: number, y: number, diag: number, wall: number): void {
	const i = cellIndex(p, x, y);
	if (i < 0 || p.storeys[s].k[i] !== KIND.FLOOR) { return; }
	const g = p.storeys[s];
	g.dg[i] = diag;
	if (diag) { g.w[i] = wall; g.st[i] = 0; }
}

/** Map offsets per STAIRS direction. */
export const DIR_STEP: Record<number, { x: number; y: number }> = {
	[STAIRS.NORTH]: { x: 0, y: -1 },
	[STAIRS.EAST]: { x: 1, y: 0 },
	[STAIRS.SOUTH]: { x: 0, y: 1 },
	[STAIRS.WEST]: { x: -1, y: 0 }
};

/**
 * Builds a two tile flight of stairs (or a ramp) from storey `s` up to storey `s + 1`:
 * the cell (x, y) and the next one in `dir` become the slope, open to the sky, the cell
 * after them is the landing on the storey above (with a pillar below it). Above the slope the upper storey gets a
 * hole, so the stairwell is open.
 *
 * @returns False if there is no storey above or the stairs would leave the grid.
 */
export function stairwell(
	p: Project, s: number, x: number, y: number, dir: number, ramp: boolean, floor: number, upperFloor: number
): boolean {
	const d = DIR_STEP[dir];
	if (!d || s + 1 >= MAX_STOREYS) { return false; }
	const a = cellIndex(p, x, y), b = cellIndex(p, x + d.x, y + d.y), top = cellIndex(p, x + 2 * d.x, y + 2 * d.y);
	if (a < 0 || b < 0 || top < 0) { return false; }
	const lo = p.storeys[s], hi = p.storeys[s + 1];
	const half = Math.floor(p.storeySteps / 2);
	for (const [i, h] of [[a, 0], [b, half]] as const) {
		if (lo.k[i] !== KIND.FLOOR) { lo.f[i] = floor; }
		lo.k[i] = KIND.FLOOR; lo.h[i] = h; lo.st[i] = dir; lo.rp[i] = ramp ? 1 : 0; lo.dg[i] = 0;
		lo.c[i] = 0; lo.ch[i] = p.storeySteps;
		hi.k[i] = KIND.VOID; hi.st[i] = 0; hi.dg[i] = 0;
	}
	// The landing: a solid pillar in the lower storey, floor at the base of the upper one
	lo.k[top] = KIND.WALL; lo.st[top] = 0; lo.dg[top] = 0;
	if (hi.k[top] !== KIND.FLOOR) { hi.f[top] = upperFloor; hi.k[top] = KIND.FLOOR; }
	hi.h[top] = 0; hi.st[top] = 0;
	return true;
}

/** Number of storeys in use: up to the highest one with a non-void cell, at least 1. */
export function usedStoreys(p: Project): number {
	for (let s = MAX_STOREYS - 1; s > 0; s--) {
		if (p.storeys[s].k.some(v => v !== KIND.VOID)) { return s + 1; }
	}
	return 1;
}

/** Changes the grid size, keeping the cells that still fit. */
export function resize(p: Project, width: number, height: number): void {
	const n = width * height;
	p.storeys = p.storeys.map(old => {
		const s = emptyStorey(n, p.storeySteps);
		for (let y = 0; y < Math.min(height, p.height); y++) {
			for (let x = 0; x < Math.min(width, p.width); x++) {
				for (const f of FIELDS) { s[f][y * width + x] = old[f][y * p.width + x]; }
			}
		}
		return s;
	});
	p.width = width;
	p.height = height;
}

// ---------------------------------------------------------------------------
// Bake

/** Options of `bake()`. */
export interface BakeOptions {
	/** Phaser texture key of the tileset. */
	tileset: string;
	/**
	 * Only bake storeys up to this index, and leave out the ceilings of that storey: a
	 * cut-away view into its rooms. Default: all used storeys, with ceilings.
	 */
	topStorey?: number;
}

/**
 * Converts a project into level data with one entry in `storeys` per used storey.
 *
 * @param p - The project.
 * @param opts - The tileset key and an optional cut-away storey.
 *
 * @returns The level, plus the spawn point and lights in world units.
 */
export function bake(p: Project, opts: BakeOptions): LevelData & { lights: LightDef[]; spawn: SpawnDef & { z: number } } {
	const used = Math.min(usedStoreys(p), (opts.topStorey ?? MAX_STOREYS - 1) + 1);
	const { width: W, height: H, step } = p;
	const SH = p.storeySteps * step;
	const storeys: LevelStorey[] = [];

	const grid = (fn: (i: number) => number): number[][] =>
		Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => fn(y * W + x)));
	const layer = (name: string, data: number[][], tiles: boolean): LevelLayer =>
		({ name, tilesize: TILE_PX, data, ...(tiles ? { tilesetName: opts.tileset } : {}) });

	/** Absolute floor height of a non-void cell. */
	const floorAbs = (s: number, i: number): number => s * SH + p.storeys[s].h[i] * step;

	for (let s = 0; s < used; s++) {
		const g = p.storeys[s];
		const base = s * SH;
		const isFloor = (i: number): boolean => g.k[i] === KIND.FLOOR;
		const isWall = (i: number): boolean => g.k[i] === KIND.WALL;

		/** The next storey above with a non-void cell at i, or -1. */
		const above = (i: number): number => {
			for (let t = s + 1; t < used; t++) { if (p.storeys[t].k[i] !== KIND.VOID) { return t; } }
			return -1;
		};

		storeys.push({
			layer: [
				layer('floor', grid(i => (isFloor(i) ? g.f[i] || 1 : 0)), true),
				// The cut-away view leaves out the ceilings of the edited storey and those of
				// lower storeys that reach into it
				layer('ceiling', grid(i => {
					if (!isFloor(i)) { return 0; }
					const top = opts.topStorey;
					if (top !== undefined && (s === top || base + g.ch[i] * step > top * SH)) { return 0; }
					return g.c[i];
				}), true),
				layer('walls', grid(i => (isWall(i) || (isFloor(i) && g.dg[i]) ? g.w[i] || 1 : 0)), true),
				// Storey 0 stands on solid ground; holes in higher storeys are open
				layer('collision', grid(i => (isWall(i) ? 1 : isFloor(i) ? g.dg[i] : s === 0 ? 1 : 0)), false),
				layer('heights', grid(i => {
					if (g.k[i] === KIND.FLOOR) { return floorAbs(s, i); }
					// A wall or void cell under a floor of the next storey: stairs that lead
					// to it rise to that floor
					if (s + 1 < used && p.storeys[s + 1].k[i] === KIND.FLOOR) { return floorAbs(s + 1, i); }
					return g.k[i] === KIND.WALL ? floorAbs(s, i) : base;
				}), false),
				layer('ceilingHeights', grid(i => {
					let abs = base + (g.k[i] === KIND.VOID ? p.storeySteps : g.ch[i]) * step;
					// An open cell under a hole of the storey above (a stairwell): room up
					// to the top of that storey, so stairs can be climbed to its floor
					if (isFloor(i) && !g.c[i] && s + 1 < used && p.storeys[s + 1].k[i] === KIND.VOID) {
						abs = Math.max(abs, base + 2 * SH);
					}
					const a = above(i);
					if (a >= 0) { abs = Math.min(abs, floorAbs(a, i)); }
					return abs - TILE_PX;
				}), false),
				layer('stairs', grid(i => (isFloor(i) && !g.rp[i] ? g.st[i] : 0)), false),
				layer('ramps', grid(i => (isFloor(i) && g.rp[i] ? g.st[i] : 0)), false)
			]
		});
	}

	const sp = p.spawn;
	const si = cellIndex(p, Math.floor(sp.x / TILE_PX), Math.floor(sp.y / TILE_PX));
	const spawnStorey = Math.min(sp.storey, used - 1);
	const spawnZ = si >= 0 ? floorAbs(spawnStorey, si) : spawnStorey * SH;

	return {
		entities: [{ type: 'PlayerStart', x: sp.x, y: sp.y, settings: { storey: spawnStorey, z: spawnZ, angle: sp.angle } }],
		layer: [],
		storeys,
		lights: p.lights.filter(l => l.storey < used).map(l => ({ ...l, z: l.storey * SH + l.z })),
		spawn: { ...sp, storey: spawnStorey, z: spawnZ }
	};
}

// ---------------------------------------------------------------------------
// Save / load

/** Serializes a project to JSON text. */
export function serialize(p: Project): string {
	return JSON.stringify({
		...p,
		storeys: p.storeys.map(s => Object.fromEntries(FIELDS.map(f => [f, Array.from(s[f])])))
	});
}

/** Parses a project saved by `serialize()`. */
export function deserialize(text: string): Project {
	const raw = JSON.parse(text) as Omit<Project, 'storeys'> & { storeys: Record<Field, number[]>[] };
	if (raw.version !== 1 || !Array.isArray(raw.storeys)) { throw new Error('Not a level editor project'); }
	const n = raw.width * raw.height;
	const storeys = Array.from({ length: MAX_STOREYS }, (_, s) => {
		const g = emptyStorey(n, raw.storeySteps);
		const src = raw.storeys[s];
		if (src) { for (const f of FIELDS) { if (src[f]) { g[f].set(src[f].slice(0, n)); } } }
		return g;
	});
	const base = emptyProject(raw.width, raw.height);
	return { ...base, ...raw, env: { ...base.env, ...raw.env }, storeys };
}

// ---------------------------------------------------------------------------
// Sample level

/**
 * A small two storey building that shows what the editor can do: a hall with a raised
 * platform, a ramp and stairs, bevelled corners, a stairwell to an upper floor with a
 * gallery that looks down into the hall through a hole, and a tower with a third storey.
 */
export function sampleProject(): Project {
	const p = emptyProject(24, 20);
	p.name = 'sample';
	const room = (s: number, x0: number, y0: number, x1: number, y1: number, floor: number, ceil: number, wall: number): void => {
		for (let y = y0 - 1; y <= y1 + 1; y++) {
			for (let x = x0 - 1; x <= x1 + 1; x++) {
				const i = cellIndex(p, x, y);
				if (i < 0) { continue; }
				const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
				if (inside) { setFloor(p, s, x, y, floor, ceil); p.storeys[s].c[i] = ceil; }
				else if (p.storeys[s].k[i] !== KIND.FLOOR) { setWall(p, s, x, y, wall); }
			}
		}
	};

	// Storey 0: the hall, a high one (two storeys tall where the gallery has its hole)
	room(0, 2, 2, 15, 13, 1, 9, 6);
	// Bevelled corners
	setDiagonal(p, 0, 2, 2, DIAGONAL.NW, 6);
	setDiagonal(p, 0, 15, 2, DIAGONAL.NE, 6);
	setDiagonal(p, 0, 2, 13, DIAGONAL.SW, 6);
	// Raised platform with a ramp and stairs
	for (let y = 9; y <= 12; y++) { for (let x = 4; x <= 7; x++) { setHeight(p, 0, x, y, 3); setFloor(p, 0, x, y, 7, null); } }
	setSlope(p, 0, 5, 8, STAIRS.SOUTH, true);
	setSlope(p, 0, 8, 10, STAIRS.WEST, false);
	// A pool of water, sunk into the floor
	for (let y = 4; y <= 5; y++) { for (let x = 10; x <= 12; x++) { setHeight(p, 0, x, y, -1); setFloor(p, 0, x, y, 11, null); } }
	// Side room, through a door in the east wall
	room(0, 18, 3, 21, 8, 2, 10, 5);
	setFloor(p, 0, 16, 5, 2, 10);
	setFloor(p, 0, 17, 5, 2, 10);

	// Storey 1: a gallery over the north half of the hall. Its south edge is open (a
	// balcony over the hall) and it has a hole in the middle
	room(1, 2, 2, 15, 9, 2, 9, 5);
	for (let x = 1; x <= 16; x++) { setVoid(p, 1, x, 10); }
	for (let y = 4; y <= 6; y++) { for (let x = 6; x <= 11; x++) { setVoid(p, 1, x, y); } }
	// Under the hole and south of the gallery the hall is two storeys tall
	for (let y = 2; y <= 13; y++) {
		for (let x = 2; x <= 15; x++) {
			const i = cellIndex(p, x, y);
			if (y >= 10 || (y >= 4 && y <= 6 && x >= 6 && x <= 11)) { p.storeys[0].ch[i] = 16; p.storeys[0].c[i] = 10; }
		}
	}
	// Stairs from the hall up to the gallery
	stairwell(p, 0, 14, 11, STAIRS.NORTH, false, 7, 2);

	// Storey 2: a small tower room above the gallery's west end, reached by a ramp
	room(2, 2, 2, 5, 5, 16, 0, 15);
	stairwell(p, 1, 3, 7, STAIRS.NORTH, true, 2, 16);

	p.spawn = { x: 9 * TILE_PX, y: 11.5 * TILE_PX, storey: 0, angle: -Math.PI / 2 };
	p.lights = [
		{ x: 9 * TILE_PX, y: 10 * TILE_PX, storey: 0, z: 96, radius: 420, color: 0xffc070 },
		{ x: 4 * TILE_PX, y: 3.5 * TILE_PX, storey: 1, z: 80, radius: 300, color: 0x70b0ff },
		{ x: 19.5 * TILE_PX, y: 5.5 * TILE_PX, storey: 0, z: 80, radius: 280, color: 0x80ff90 },
		{ x: 3.5 * TILE_PX, y: 3.5 * TILE_PX, storey: 2, z: 80, radius: 260, color: 0xff70d0 }
	];
	return p;
}
