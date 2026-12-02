import type { LevelData, World } from 'phaser-diorama';
import { TILESIZE } from '../level';
import { T, THEMES, tileOf, TILES } from './assets';

/** Edge length of a tile: pixels on the map and world units of height. */
export const TS = TILESIZE;
/** Width of the strip, in tiles: wall, bank, channel, three lanes, channel, bank, wall. */
export const WIDTH = 9;
/** Tile columns of the three lanes, left to right. */
export const LANE_COLS = [3, 4, 5];
/** Length of the strip (the height of the map), in tiles. */
export const LENGTH = 64;
/** The runner is set back by this many rows at every wrap. */
export const PERIOD = 40;
/** Rows are written this many rows ahead of the runner: beyond fog and cull distance. */
export const AHEAD = 19;
/** Rows kept intact behind the runner (the camera hangs there); also the start row. */
export const BEHIND = 4;
/** Floor height of the lanes, in world units. Pits go down to 0. */
export const BASE = 64;
/** Ceiling height of open tiles: nothing is drawn there, but wall blocks are this tall. */
export const CEIL = BASE + 112;
/** Height of a barrier above the lanes: more than the runner's `stepHeight`. */
export const BARRIER_H = 20;
/** Underside of a beam, above the lanes: room for a sliding runner only. */
export const BEAM_Z = 20;
/** Underside of the canopy before and after a beam: room for a standing runner. */
export const CANOPY_Z = 46;
/** The theme changes every this many rows (a row is 2 metres). */
export const THEME_ROWS = 120;
/** Seconds a jump lasts on level ground; the generator sizes pits and gaps with it. */
export const JUMP_TIME = 0.56;
/** At most this many logical rows are written per frame, to bound the rebuild cost. */
const ROWS_PER_FRAME = 2;
/** Rows without obstacles at the start of a run. */
const RUNWAY = 16;

/** What a lane tile of a row is. */
export const CELL = { FLAT: 0, BARRIER: 1, PIT: 2, BLOCK: 3, BEAM: 4, CANOPY: 5 } as const;

/** An entity the generator places on a row. */
export interface ItemSpec {
	/** `mote` is the hazard that crosses the lanes; the others are pickups. */
	kind: 'coin' | 'magnet' | 'shield' | 'dash' | 'mote';
	/** Lane 0..2. */
	lane: number;
	/** Height of its bottom above the lanes, in world units. */
	z: number;
}

/** One generated row of the endless track. */
export interface RowSpec {
	/** Logical row number, counted from the start of the run; never wraps. */
	row: number;
	/** Index into `THEMES`. */
	theme: number;
	/** A `CELL` value per lane. */
	cells: number[];
	/** Pickups and hazards to spawn on the row. */
	items: ItemSpec[];
}

/**
 * Map x of the center of a lane.
 *
 * @param lane - Lane 0..2.
 *
 * @returns The map x, in pixels.
 */
export function laneX(lane: number): number {
	return (LANE_COLS[lane] + 0.5) * TS;
}

/**
 * The running speed at a distance. It only depends on the distance, so the generator
 * knows how fast the runner will be when it reaches a row.
 *
 * @param row - Logical row number.
 *
 * @returns The speed in pixels per second.
 */
export function speedAt(row: number): number {
	return Math.min(620, 300 + row * 0.4);
}

/**
 * @classdesc
 * Generates the rows of the track from a seed, in sections: one obstacle pattern, then a
 * stretch of open rows that is long enough to react at the speed the runner has there.
 * Every pattern can be passed: blocks never fill all lanes, everything else can be
 * jumped or slid under. Knows nothing about the plugin; `Track` writes its rows.
 */
export class Generator {
	/** Rows that are generated but not yet handed out. */
	private readonly queue: RowSpec[] = [];
	/** Number of rows generated so far = the next logical row number. */
	private count = 0;
	/** State of the random number generator. */
	private state: number;
	/** Number of power-ups placed so far; the first one is always a shield. */
	private bonuses = 0;

	/**
	 * @param seed - Any integer; the same seed gives the same track.
	 */
	constructor(seed: number) {
		this.state = seed >>> 0;
	}

	/**
	 * Returns the next row of the track, generating a new section when needed.
	 *
	 * @returns The row.
	 */
	next(): RowSpec {
		while (!this.queue.length) { this.section(); }
		return this.queue.shift()!;
	}

	/**
	 * The seeded random number generator (mulberry32).
	 *
	 * @returns A number from 0 (inclusive) to 1 (exclusive).
	 */
	private rnd(): number {
		let t = (this.state += 0x6d2b79f5);
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	/**
	 * Appends a row.
	 *
	 * @param cells - A `CELL` value per lane. Default: all flat.
	 * @param items - What to spawn on the row. Default: nothing.
	 */
	private push(cells: number[] = [0, 0, 0], items: ItemSpec[] = []): void {
		const row = this.count++;
		this.queue.push({ row, theme: Math.floor(row / THEME_ROWS) % THEMES.length, cells, items });
	}

	/**
	 * Appends open rows, optionally with a line of coins.
	 *
	 * @param n - Number of rows.
	 * @param coinLane - Lane of the coins, or -1 for none.
	 */
	private flat(n: number, coinLane = -1): void {
		for (let i = 0; i < n; i++) {
			const coin = coinLane >= 0 && i > 0 && i < Math.min(n - 1, 7);
			this.push(undefined, coin ? [{ kind: 'coin', lane: coinLane, z: 6 }] : []);
		}
	}

	/**
	 * Appends rows that have the same kind of cell on some lanes, with a coin above (or
	 * below) one of those lanes - and on the open row before and after, lower, so the
	 * coins form the arc of a jump.
	 *
	 * @param kind - The `CELL` value.
	 * @param lanes - The lanes that get it.
	 * @param length - Number of rows.
	 * @param coinZ - Height of the coins above the lanes at the obstacle; -1 = no coins.
	 */
	private across(kind: number, lanes: number[], length: number, coinZ: number): void {
		const cells = [0, 1, 2].map(l => (lanes.includes(l) ? kind : CELL.FLAT));
		const coin = (z: number): ItemSpec[] => (coinZ < 0 ? [] : [{ kind: 'coin', lane: lanes[0], z }]);
		const edge = kind === CELL.BEAM ? CELL.CANOPY : CELL.FLAT;
		// A beam hangs between two rows of canopy, which is what gives it a front face
		this.push(cells.map(c => (c ? edge : 0)), coin(Math.min(coinZ, 22)));
		for (let i = 0; i < length; i++) { this.push(cells.slice(), coin(coinZ)); }
		this.push(cells.map(c => (c ? edge : 0)), coin(Math.min(coinZ, 22)));
	}

	/** Generates one section: a pattern followed by open rows to recover. */
	private section(): void {
		if (this.count < RUNWAY) { this.flat(RUNWAY - this.count); return; }
		const speed = speedAt(this.count);
		// Lanes in random order: lanes[0] is "the" lane of a pattern
		const lanes = [0, 1, 2].sort(() => this.rnd() - 0.5);
		const some = lanes.slice(0, 1 + Math.floor(this.rnd() * 3));
		// The very first section is a shield to pick up; the harder patterns come later
		const roll = this.bonuses === 0 ? 0.99 : this.rnd() * (this.count < 70 ? 0.6 : 1);

		if (roll < 0.18) { this.across(CELL.BARRIER, some, 1, 38); }
		else if (roll < 0.33) { this.across(CELL.BEAM, some, 1, 2); }
		else if (roll < 0.48) {
			// Blocks leave at least one lane open, where the coins are
			const n = 1 + Math.floor(this.rnd() * 2);
			for (let i = 0, len = 1 + Math.floor(this.rnd() * 3); i < len; i++) {
				this.push([0, 1, 2].map(l => (lanes.indexOf(l) < n ? CELL.BLOCK : 0)), [{ kind: 'coin', lane: lanes[2], z: 6 }]);
			}
		}
		else if (roll < 0.6) { this.push(undefined, [{ kind: 'mote', lane: lanes[0], z: 2 }]); }
		else if (roll < 0.74) {
			// A pit across two or three lanes; two rows long once a jump carries that far
			const long = speed * JUMP_TIME > 3.4 * TS && this.rnd() < 0.5;
			this.across(CELL.PIT, this.rnd() < 0.7 ? lanes : lanes.slice(0, 2), long ? 2 : 1, 38);
		}
		else if (roll < 0.84) {
			// Slalom: one open lane, then another one, with time to switch in between
			for (const open of [lanes[0], lanes[1]]) {
				for (let i = 0; i < 2; i++) { this.push([0, 1, 2].map(l => (l === open ? 0 : CELL.BLOCK))); }
				if (open === lanes[0]) { this.flat(Math.ceil((speed * 0.5) / TS) + 1, lanes[1]); }
			}
		}
		else if (roll < 0.92) {
			// One of each: dodge the block, or jump the barrier, or slide under the beam
			const mix = (beam: number): number[] => [0, 1, 2].map(l =>
				(l === lanes[0] ? beam : beam === CELL.BEAM ? (l === lanes[1] ? CELL.BLOCK : CELL.BARRIER) : 0));
			this.push(mix(CELL.CANOPY));
			this.push(mix(CELL.BEAM));
			this.push(mix(CELL.CANOPY));
		}
		else {
			const kind = this.bonuses++ === 0 ? 'shield' : (['magnet', 'shield', 'dash'] as const)[Math.floor(this.rnd() * 3)];
			this.flat(5, lanes[0]);
			this.push(undefined, [{ kind, lane: lanes[0], z: 8 }]);
		}
		// Reaction time, relative to the speed at this point of the track
		this.flat(Math.ceil((speed * 0.8) / TS) + 2, this.rnd() < 0.5 ? lanes[1] : -1);
	}
}

/** What one tile of a row should be; `wall` set means a solid block. */
interface TileDesign { wall: number; floor: number; floorH: number; ceiling: number; ceilingH: number }

/**
 * Says what one tile of a row is made of: the scenery columns only depend on the row
 * number and the theme, the lane columns on the row's cells.
 *
 * @param spec - The row.
 * @param tx - Tile column.
 *
 * @returns Tile numbers (0 = none) and heights for the tile.
 */
function design(spec: RowSpec, tx: number): TileDesign {
	const t = (tile: number): number => tileOf(spec.theme, tile);
	const open = { wall: 0, floor: t(T.LANE), floorH: BASE, ceiling: 0, ceilingH: CEIL };
	const side = tx < 4 ? tx : WIDTH - 1 - tx;
	// Outer walls, with an animated rune panel every fourth row
	if (side === 0) { return { ...open, wall: t(spec.row % 4 === 2 ? T.PANEL : T.WALL) }; }
	// Banks with pillars, alternating left and right: raised floor tiles
	if (side === 1) {
		const pillar = spec.row % 8 === (tx === 1 ? 0 : 4);
		return { ...open, floor: t(pillar ? T.PILLAR : T.BANK), floorH: BASE + (pillar ? 150 : 10) };
	}
	// Channels of animated glowing liquid beside the lanes
	if (side === 2) { return { ...open, floor: t(T.CHANNEL), floorH: BASE - 16 }; }

	if (tx === 4) { open.floor = t(T.MID); }
	switch (spec.cells[tx - LANE_COLS[0]]) {
		case CELL.BARRIER: return { ...open, floor: t(T.BARRIER), floorH: BASE + BARRIER_H };
		case CELL.PIT: return { ...open, floor: t(T.PIT), floorH: 0 };
		case CELL.BLOCK: return { ...open, wall: t(T.BLOCK) };
		case CELL.BEAM: return { ...open, ceiling: t(T.BEAM), ceilingH: BASE + BEAM_Z };
		case CELL.CANOPY: return { ...open, ceiling: t(T.CANOPY), ceilingH: BASE + CANOPY_Z };
		default: return open;
	}
}

/**
 * Builds the level the run starts with: the strip in the first theme, without obstacles.
 * It has the height layers, so floor and ceiling heights can be changed at runtime.
 *
 * @returns Level data for `world.loadLevel()`.
 */
export function blankLevel(): LevelData {
	const grid = (fn: (d: TileDesign) => number): number[][] => Array.from({ length: LENGTH }, (_, ty) =>
		Array.from({ length: WIDTH }, (_, tx) => fn(design({ row: LENGTH - 1 - ty, theme: 0, cells: [0, 0, 0], items: [] }, tx))));
	const tiles = { tilesize: TS, tilesetName: TILES };
	return {
		entities: [],
		layer: [
			{ ...tiles, name: 'floor', data: grid(d => (d.wall ? 0 : d.floor)) },
			{ ...tiles, name: 'ceiling', data: grid(() => 0) },
			{ ...tiles, name: 'walls', data: grid(d => d.wall) },
			{ name: 'collision', tilesize: TS, data: grid(d => (d.wall ? 1 : 0)) },
			{ name: 'heights', tilesize: TS, data: grid(d => d.floorH) },
			// Ceiling heights are offsets to the regular ceiling, one tile above the base floor
			{ name: 'ceilingHeights', tilesize: TS, data: grid(d => d.ceilingH - TS) }
		]
	};
}

/**
 * @classdesc
 * The looping strip. It maps the endless rows of the `Generator` onto the fixed tile map
 * of the plugin and rewrites the map with the plugin's runtime level editing, see the
 * diagram at `RunnerScene`.
 *
 * Positions along the strip are measured forwards: strip row `s` is tile row
 * `LENGTH - 1 - s` of the map, because the runner runs north (towards smaller map y).
 */
export class Track {
	/** The row each strip row currently shows; the autopilot and the HUD read it. */
	readonly rows: (RowSpec | undefined)[] = [];
	/** Number of wraps so far. Strip row `s` shows logical row `s + wraps * PERIOD`. */
	wraps = 0;
	/**
	 * What the rewriting costs. `edits` counts calls of the plugin's editing methods and
	 * `sectors` the sector meshes they make the plugin rebuild; `frame...` are those of
	 * the last frame, `max...` the worst frame, the others totals since the start.
	 */
	readonly stats = { rows: 0, edits: 0, sectors: 0, frameEdits: 0, frameSectors: 0, maxEdits: 0, maxSectors: 0 };
	/** The next logical row to write. */
	private head = 0;
	/** The sectors made dirty in the current frame, as `sectorY * 16 + sectorX`. */
	private readonly dirty = new Set<number>();

	/**
	 * @param world - The world whose level is the strip (from `blankLevel()`).
	 * @param generator - Where the rows come from.
	 * @param spawn - Called for every item of a newly written row, with the map position
	 * of its lane and row and its height in world units.
	 */
	constructor(
		private readonly world: World, private readonly generator: Generator,
		private readonly spawn: (item: ItemSpec, x: number, y: number, z: number) => void
	) {
		// Everything the runner can see from the start row
		while (this.head <= BEHIND + AHEAD) { this.emit(); }
		this.stats.rows = this.stats.edits = this.stats.sectors = 0;
	}

	/**
	 * Call once per frame with the runner's position: wraps when the runner has passed
	 * the wrap point and writes the rows that come into range.
	 *
	 * @param forward - How far the runner is along the strip: `LENGTH * TS - pos.y`.
	 *
	 * @returns 0, or the distance in pixels by which the caller now has to move the
	 * runner, the camera and all entities back (towards larger map y).
	 */
	update(forward: number): number {
		const stats = this.stats;
		this.dirty.clear();
		stats.frameEdits = 0;

		let shift = 0;
		if (forward >= (PERIOD + BEHIND) * TS) {
			// Rows 0.. already show what rows PERIOD.. show: only the numbering changes
			this.wraps++;
			shift = PERIOD * TS;
			forward -= shift;
		}
		for (let n = 0; n < ROWS_PER_FRAME && this.head - this.wraps * PERIOD <= Math.floor(forward / TS) + AHEAD; n++) {
			this.emit();
		}
		stats.frameSectors = this.dirty.size;
		stats.sectors += this.dirty.size;
		stats.maxEdits = Math.max(stats.maxEdits, stats.frameEdits);
		stats.maxSectors = Math.max(stats.maxSectors, this.dirty.size);
		return shift;
	}

	/** Takes the next row from the generator and writes it to the strip. */
	private emit(): void {
		const spec = this.generator.next();
		const s = spec.row - this.wraps * PERIOD;
		this.head = spec.row + 1;
		this.stats.rows++;
		this.write(spec, s);
		// The end of the strip is repeated at its start, where the runner lands after the
		// next wrap. That copy is written far behind the runner; entities are not copied,
		// they move back with the runner
		if (s >= PERIOD) { this.write(spec, s - PERIOD); }
		const ty = LENGTH - 1 - s;
		for (const item of spec.items) { this.spawn(item, laneX(item.lane), (ty + 0.5) * TS, BASE + item.z); }
	}

	/**
	 * Makes one strip row show a generated row. Only tiles that differ from what the map
	 * holds are changed, so an open row over an open row of the same theme costs nothing.
	 *
	 * @param spec - The row to show.
	 * @param s - The strip row to write.
	 */
	private write(spec: RowSpec, s: number): void {
		const world = this.world, hm = world.heightMap!;
		const ty = LENGTH - 1 - s;
		const floor = world.getMapByName('floor')!.data[ty], ceiling = world.getMapByName('ceiling')!.data[ty];
		const walls = world.getMapByName('walls')!.data[ty];
		this.rows[s] = spec;

		for (let tx = 0; tx < WIDTH; tx++) {
			const d = design(spec, tx);
			const before = this.stats.frameEdits;
			// Heights first: `fill()` keeps them, and a ghost runner crosses blocks on them
			if (hm.floorAt(tx, ty) !== d.floorH) { world.setFloorHeight(tx, ty, d.floorH); this.stats.frameEdits++; }
			if (hm.ceilingAt(tx, ty) !== d.ceilingH) { world.setCeilingHeight(tx, ty, d.ceilingH); this.stats.frameEdits++; }
			if (d.wall) {
				// A solid block: fill() removes floor and ceiling and makes the tile solid
				if (!walls[tx]) { world.fill(tx, ty, d.wall); this.stats.frameEdits++; }
				else if (walls[tx] !== d.wall) { world.setTile('walls', tx, ty, d.wall); this.stats.frameEdits++; }
			}
			else if (walls[tx]) {
				// A block becomes open floor again
				world.carve(tx, ty, d.floor, d.ceiling);
				this.stats.frameEdits++;
			}
			else {
				if (floor[tx] !== d.floor) { world.setTile('floor', tx, ty, d.floor); this.stats.frameEdits++; }
				if (ceiling[tx] !== d.ceiling) { world.setTile('ceiling', tx, ty, d.ceiling); this.stats.frameEdits++; }
			}
			if (this.stats.frameEdits > before) { this.touched(tx, ty); }
			this.stats.edits += this.stats.frameEdits - before;
		}
	}

	/**
	 * Records which sector meshes the plugin rebuilds for a changed tile: the sectors of
	 * the tile and of its 8 neighbours (see `CulledSectors.invalidateTile()`).
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 */
	private touched(tx: number, ty: number): void {
		const size = this.world.sectorSize;
		for (let y = Math.max(ty - 1, 0); y <= Math.min(ty + 1, LENGTH - 1); y++) {
			for (let x = Math.max(tx - 1, 0); x <= Math.min(tx + 1, WIDTH - 1); x++) {
				this.dirty.add(Math.floor(y / size) * 16 + Math.floor(x / size));
			}
		}
	}
}
