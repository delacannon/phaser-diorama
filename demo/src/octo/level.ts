import { DIAGONAL, type LevelData, STAIRS } from 'phaser-diorama';
import { LIGHT_LEVELS, TILE } from '../assets';
import { type Lamp, type Rect, TILESIZE } from '../level';

/**
 * The bastion, drawn as ASCII art: 41 x 32 tiles, one string per tile row (north at the
 * top), one character per tile.
 *
 *   # brick wall   M mossy wall   R rune panel (animated)
 *   / \            a floor tile cut by a diagonal (45 degree) wall, see `diagonalOf()`
 *   .              floor          * floor below an open skylight
 *   o c v g r      floor with a warm / cyan / violet / green / red lamp
 *   D              door           P player start
 *   1-5            floor where the wisp portals of hall 1-5 may open
 *   + a            floor with a health / an ammo pickup
 *
 * Five octagonal halls: the gatehouse (5 x 5, top left), the diamond hall (9 x 9, with a
 * pillar made of four diagonal tiles only), the terrace hall (bottom left, its south end
 * is raised and reached by stairs and a ramp), the sky hall (bottom right, open to the
 * sky) and the great hall (13 x 13, around an octagonal pillar: wall blocks with the four
 * diagonal orientations at its corners). A corridor that runs diagonally leads from the
 * diamond hall down to the terrace hall.
 */
const MAP = [
	'##############R##########################', //  0
	'############/...\\########################', //  1
	'####R######/.2...\\#######################', //  2
	'##/..1\\###/.....2.\\######################', //  3
	'##..o..###.2c......######################', //  4
	'##.P....D...../\\.2.###########/.....\\####', //  5
	'##.....###....\\/...##########/...a...\\###', //  6
	'##\\..1/###\\.2....v/########M/.5..c..5.\\M#', //  7
	'###########\\.a.2./########M/.....5.....\\M', //  8
	'############\\.../#########M.5.........5.M', //  9
	'##############.###########M...../R\\.....M', // 10
	'##############D###########M.av..###..r+.M', // 11
	'##############.###########M.....\\#/.....M', // 12
	'##############.\\##########M..5.......5..M', // 13
	'##############\\.\\#########M\\.....5...../M', // 14
	'###############\\c\\#########M\\.5..o..5./M#', // 15
	'################\\.\\##########\\......./###', // 16
	'#################\\.\\##########\\...../####', // 17
	'##################\\.#############.#######', // 18
	'###################.#############D#######', // 19
	'###################D#############.#######', // 20
	'#################/...\\###########.#######', // 21
	'################/..3..\\########/...\\#####', // 22
	'###############/...g...\\######/..4.*\\####', // 23
	'###############..3...3..#####/4....**\\###', // 24
	'###############....+....#####...***...###', // 25
	'###############.......3..D......***...###', // 26
	'###############\\..3..../#####.v.***...###', // 27
	'################\\a.o3./######\\.4....4/###', // 28
	'#################\\.../########\\.+..4/####', // 29
	'###################R###########\\.../#####', // 30
	'#########################################'  // 31
];

/** World units per height step of the `heights` and `ceilingHeights` layers. */
const STEP = 16;

/**
 * Raised floors, in height steps above the base floor (see `Rect`). The diagonal walls of
 * a raised tile start at its floor, like the straight ones.
 */
const FLOOR_HEIGHTS: Rect[] = [
	[15, 26, 23, 29, 3],  // The terrace: the south end of the terrace hall, corners included
	[24, 26, 25, 26, 3],  // The corridor behind it starts at the same height ...
	[26, 26, 26, 26, 1.5], // ... and comes down over two ramp tiles (this is the upper one)
	[32, 25, 34, 27, 1]   // A low dais below the skylight
];

/**
 * Ceiling offsets, in height steps relative to the default ceiling (one tile above the
 * base floor). Diagonal walls reach up to the ceiling of their own tile.
 */
const CEILING_HEIGHTS: Rect[] = [
	[10, 1, 18, 9, 1],    // Diamond hall
	[15, 21, 23, 29, 4],  // Terrace hall: room above the raised floor
	[24, 26, 27, 26, 3],  // The raised corridor
	[29, 22, 37, 30, 4],  // Sky hall: two tiles high
	[27, 5, 39, 17, 2]    // Great hall
];

/** Stair tiles as [tile x, tile y, `STAIRS` direction of the ascent]: up to the terrace. */
const STAIR_TILES: [number, number, number][] = [[15, 25, STAIRS.SOUTH], [16, 25, STAIRS.SOUTH]];

/**
 * Ramp tiles, in the same format: a smooth slope up to the terrace, and the two tiles on
 * which the corridor behind the terrace comes down again (it ascends towards the west).
 */
const RAMP_TILES: [number, number, number][] = [
	[22, 25, STAIRS.SOUTH], [23, 25, STAIRS.SOUTH], [26, 26, STAIRS.WEST], [27, 26, STAIRS.WEST]
];

/** Map characters that are walls, with the tile number (1-based) each one is drawn with. */
const WALLS: Record<string, number> = { '#': TILE.BRICK, M: TILE.MOSSY, R: TILE.RUNE };
/** Map characters that are a floor tile with a lamp, with the lamp's color as 0xRRGGBB. */
const LAMPS: Record<string, number> = { o: 0xffb86b, c: 0x73d9ff, v: 0xcc80ff, g: 0x80ff90, r: 0xff6050 };

/**
 * One hall of the bastion: where it is, how many wisps attack in it and which door its
 * defeat unlocks.
 */
export interface HallDef {
	/** Short name, shown by the HUD. */
	name: string;
	/** The bounding box of the hall as [x1, y1, x2, y2], in tiles, both corners inclusive. */
	rect: [number, number, number, number];
	/** The number of wisp portals of each wave. */
	waves: number[];
	/** The number of wardens (the tough, shooting wisps) that join the last wave. */
	wardens: number;
	/** The tile of the locked door that opens when the hall is cleared; null for the last. */
	exit: { x: number; y: number } | null;
	/** The tiles on which portals of this hall may open (the digits of the map). */
	portals: { x: number; y: number }[];
}

/**
 * The halls in the order they are played; hall `n` (1-based) owns the map digit `n`.
 *
 * @returns Fresh hall definitions with empty `portals` lists.
 */
function hallDefs(): HallDef[] {
	return [
		{ name: 'Gatehouse', rect: [2, 3, 6, 7], waves: [2], wardens: 0, exit: { x: 8, y: 5 } },
		{ name: 'Diamond', rect: [10, 1, 18, 9], waves: [3, 3], wardens: 0, exit: { x: 14, y: 11 } },
		{ name: 'Terrace', rect: [15, 21, 23, 29], waves: [3, 4], wardens: 0, exit: { x: 25, y: 26 } },
		{ name: 'Sky hall', rect: [29, 22, 37, 30], waves: [4, 4], wardens: 1, exit: { x: 33, y: 19 } },
		{ name: 'Great hall', rect: [27, 5, 39, 17], waves: [5, 6], wardens: 3, exit: null }
	].map(hall => ({ ...hall, rect: hall.rect as HallDef['rect'], portals: [] }));
}

/** The result of `buildBastion()`. */
export interface Bastion {
	/** The level in the plugin's format, with the `Player` as its only entity. */
	level: LevelData;
	/** All lamps and skylights of the map, in tile coordinates. */
	lamps: Lamp[];
	/** The halls, in the order they are played. */
	halls: HallDef[];
	/** The tiles of all doors (`D`). */
	doors: { x: number; y: number }[];
	/** The tiles of all pickups; `health` tells a health (`+`) from an ammo (`a`) pickup. */
	pickups: { x: number; y: number; health: boolean }[];
}

/**
 * Tells if a map character is a tile that entities can stand on: everything but walls and
 * the tiles outside of the map. Diagonal tiles do not count either, which is what
 * `diagonalOf()` needs.
 *
 * @param ch - The map character, or undefined for a position outside of the map.
 *
 * @returns True for open floor (including lamps, markers and skylights).
 */
function isOpen(ch: string | undefined): boolean {
	return ch !== undefined && !WALLS[ch] && ch !== '/' && ch !== '\\';
}

/**
 * Works out which half of a `/` or `\` tile is solid. The map only says which way the
 * wall runs; the solid side is the one whose two neighbours are not open floor. So a `/`
 * in the top left corner of a room becomes `DIAGONAL.NW`, the `/` in the bottom right
 * corner `DIAGONAL.SE`, and the same characters work for pillars, where the solid corner
 * points inwards.
 *
 * @param x - Tile column.
 * @param y - Tile row.
 *
 * @returns The collision tile number (a `DIAGONAL` value, named after the solid corner).
 */
function diagonalOf(x: number, y: number): number {
	const north = isOpen(MAP[y - 1]?.[x]), south = isOpen(MAP[y + 1]?.[x]);
	const west = isOpen(MAP[y][x - 1]), east = isOpen(MAP[y][x + 1]);
	if (MAP[y][x] === '/') {
		// '/' runs from the bottom left to the top right corner: solid is NW or SE
		return Number(north) + Number(west) < Number(south) + Number(east) ? DIAGONAL.NW : DIAGONAL.SE;
	}
	return Number(north) + Number(east) < Number(south) + Number(west) ? DIAGONAL.NE : DIAGONAL.SW;
}

/**
 * Creates a grid of numbers (the `data` of a level layer) and fills rectangles of it.
 *
 * @param rects - The rectangles to fill, applied in order.
 *
 * @returns The grid as `g[tileY][tileX]`, of the size of the map; 0 outside the rectangles.
 */
function grid(rects: Rect[]): number[][] {
	const g = MAP.map(row => new Array<number>(row.length).fill(0));
	for (const [x1, y1, x2, y2, v] of rects) {
		for (let y = y1; y <= y2; y++) {
			for (let x = x1; x <= x2; x++) { g[y][x] = v; }
		}
	}
	return g;
}

/**
 * Builds the level data of the bastion from `MAP` and the height constants above. It
 * works like `buildLevel()` of the shared level.ts, plus the two things that one does not
 * know: diagonal walls and ramps.
 *
 * A diagonal wall needs three things on its tile: a `DIAGONAL` value in the `collision`
 * layer (which half is solid), a tile in `walls` (the texture of the diagonal face) and a
 * tile in `floor` (and in `ceiling`), because half of the tile is open.
 *
 * @returns The level, its lamps, halls, doors and pickups.
 */
export function buildBastion(): Bastion {
	const width = MAP[0].length, height = MAP.length;
	const floor: number[][] = [], ceiling: number[][] = [], walls: number[][] = [];
	const collision: number[][] = [], light: number[][] = [], colors: number[][] = [];
	const bastion: Bastion = {
		level: { entities: [], layer: [] }, lamps: [], halls: hallDefs(), doors: [], pickups: []
	};
	const lamps = bastion.lamps;

	MAP.forEach((row, y) => {
		if (row.length !== width) { throw new Error(`Level row ${y} has the wrong length`); }
		floor.push([]); ceiling.push([]); walls.push([]); collision.push([]);

		for (let x = 0; x < width; x++) {
			const ch = row[x];
			const diagonal = ch === '/' || ch === '\\' ? diagonalOf(x, y) : 0;
			let wall = WALLS[ch] || 0;
			let open = !wall;
			// Skylights: '*' tiles have no ceiling. A diagonal tile next to one is open to
			// the sky as well, so the sky hall shows a diagonal wall against the sky.
			let sky = ch === '*';

			if (diagonal) {
				// The diagonal face takes the texture of a wall block behind it; where there
				// is none (a pillar of diagonal tiles only) it shows the animated rune panel
				const sy = diagonal === DIAGONAL.NW || diagonal === DIAGONAL.NE ? -1 : 1;
				const sx = diagonal === DIAGONAL.NW || diagonal === DIAGONAL.SW ? -1 : 1;
				wall = WALLS[MAP[y + sy]?.[x]] || WALLS[row[x + sx]] || TILE.RUNE;
				open = true;
				sky = [MAP[y - 1]?.[x], MAP[y + 1]?.[x], row[x - 1], row[x + 1]].includes('*');
			}
			walls[y][x] = wall;
			// 1 = solid block, a DIAGONAL value = half solid, 0 = open
			collision[y][x] = diagonal || (open ? 0 : 1);
			floor[y][x] = open ? TILE.FLOOR : 0;
			ceiling[y][x] = open && !sky ? TILE.CEILING : 0;

			if (LAMPS[ch]) { lamps.push({ x, y, color: LAMPS[ch], radius: 6 }); }
			else if (ch === '*') { lamps.push({ x, y, color: 0xdde8ff, radius: 2.5 }); }
			else if (ch === 'D') { bastion.doors.push({ x, y }); }
			else if (ch === '+' || ch === 'a') { bastion.pickups.push({ x, y, health: ch === '+' }); }
			else if (ch >= '1' && ch <= '5') { bastion.halls[Number(ch) - 1].portals.push({ x, y }); }
			else if (ch === 'P') {
				// +20 centers the 24 pixel player on the tile; `angle` -PI / 2 looks east,
				// at the first door
				bastion.level.entities.push({
					type: 'Player', x: x * TILESIZE + 20, y: y * TILESIZE + 20, settings: { angle: -Math.PI / 2 }
				});
			}
		}
	});

	// The two light layers, as in the shared level.ts: brightness (a tile of the 'lights'
	// palette) times the color of the strongest lamp. A diagonal face is shaded with the
	// light of its own tile.
	for (let y = 0; y < height; y++) {
		light.push([]);
		colors.push([]);
		for (let x = 0; x < width; x++) {
			let best = 0, color = 0xc4d6ff;
			for (const lamp of lamps) {
				const v = 1 - Math.hypot(lamp.x - x, lamp.y - y) / lamp.radius;
				if (v > best) { best = v; color = lamp.color; }
			}
			light[y][x] = Math.round(Math.min(1, best * 1.3) * (LIGHT_LEVELS - 1)) + 1;
			colors[y][x] = color;
		}
	}

	const stairs = grid([]), ramps = grid([]);
	for (const [x, y, dir] of STAIR_TILES) { stairs[y][x] = dir; }
	for (const [x, y, dir] of RAMP_TILES) { ramps[y][x] = dir; }

	const base = { tilesize: TILESIZE, tilesetName: 'tiles' };
	bastion.level.layer.push(
		{ ...base, name: 'floor', data: floor },
		{ ...base, name: 'ceiling', data: ceiling },
		{ ...base, name: 'walls', data: walls },
		{ name: 'light', tilesize: TILESIZE, tilesetName: 'lights', data: light },
		{ name: 'light-colors', tilesize: TILESIZE, data: [], colors },
		{ name: 'collision', tilesize: TILESIZE, data: collision },
		{ name: 'heights', tilesize: TILESIZE, scale: STEP, data: grid(FLOOR_HEIGHTS) },
		{ name: 'ceilingHeights', tilesize: TILESIZE, scale: STEP, data: grid(CEILING_HEIGHTS) },
		{ name: 'stairs', tilesize: TILESIZE, steps: 4, data: stairs },
		// Same values as `stairs`, but drawn (and walked) as one smooth slope
		{ name: 'ramps', tilesize: TILESIZE, data: ramps }
	);
	return bastion;
}
