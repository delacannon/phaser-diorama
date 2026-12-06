import { DIAGONAL, type LevelData, STAIRS } from 'phaser-diorama';
import { DEMOS } from '../demos';
import { COPY, HT } from './assets';

/** Edge length of a level tile, in pixels on the map (= world units). */
export const T = 64;

/**
 * The floor plan of the museum, one character per tile, north at the top: `#` is solid,
 * `.` open, `/` and `\` are diagonal walls (the octagon), `G` is the gate tile. What a
 * tile looks like (floor, wall and ceiling tile, room height) comes from `ROOMS`.
 *
 * The visitor walks a loop: entrance hall (centre) - octagon (west) - crypt and dark
 * bay (north west) - sky gallery - terrace - hills - the long corridor (east) - ramp
 * room - arena - tavern (south) - the vault behind the gate (south west) - hall.
 */
const MAP = [
	'#################################', //  0
	'#.....#......#......#.......#...#', //  1
	'#.....#......#......#.......#...#', //  2
	'#............#......#...........#', //  3
	'####..#......#......#.......#...#', //  4
	'####..#.....................#...#', //  5
	'####..#######################...#', //  6
	'##/...\\##...........#########...#', //  7
	'#/.....\\#...........#########...#', //  8
	'#.......#...........#########...#', //  9
	'#...................#########...#', // 10
	'#.......#...........#########...#', // 11
	'#\\...../#...........#########...#', // 12
	'##\\.../##...........#########...#', // 13
	'###########.#################...#', // 14
	'#.......#......#......#.....#...#', // 15
	'#.......#......#......#.....#...#', // 16
	'#.......G......#......#.....#...#', // 17
	'#.......#.......................#', // 18
	'#.......#......#......#.....#...#', // 19
	'#################################'  // 20
];

/** A room of the museum: a rectangle of tiles with one look. */
interface Room {
	/** [x1, y1, x2, y2] in tiles, inclusive. */
	rect: readonly [number, number, number, number];
	/** Floor tile number. */
	floor: number;
	/** Tile number of the walls around the room. */
	wall: number;
	/** Ceiling tile number, or 0 for the open sky. */
	ceiling: number;
	/** Height of the ceiling (or of the walls below the sky) above the base floor. */
	height: number;
}

/** The rooms. Earlier entries win where a wall block touches two rooms. */
const ROOMS: Room[] = [
	{ rect: [9, 7, 19, 13], floor: HT.FLOOR, wall: HT.WALL, ceiling: HT.CEIL, height: 176 },     // 0 entrance hall
	{ rect: [1, 7, 7, 13], floor: HT.STEEL, wall: HT.STONE, ceiling: HT.CEIL, height: 128 },     // 1 octagon
	{ rect: [1, 1, 3, 3], floor: HT.FLOOR, wall: HT.MOSS, ceiling: HT.CEIL, height: 96 },        // 2 dark bay
	{ rect: [4, 1, 5, 6], floor: HT.FLOOR, wall: HT.BRICK, ceiling: HT.CEIL, height: 96 },       // 3 crypt
	{ rect: [7, 1, 12, 5], floor: HT.FLOOR, wall: HT.PALE, ceiling: 0, height: 160 },            // 4 sky gallery
	{ rect: [14, 1, 19, 5], floor: HT.WOOD, wall: HT.WALL, ceiling: HT.CEIL, height: 176 },      // 5 terrace
	{ rect: [21, 1, 27, 5], floor: HT.GRASS, wall: HT.PALE, ceiling: 0, height: 176 },           // 6 hills
	{ rect: [29, 1, 31, 19], floor: HT.LANE, wall: HT.WALL, ceiling: HT.CEIL, height: 112 },     // 7 corridor
	{ rect: [23, 15, 27, 19], floor: HT.STEEL, wall: HT.STONE, ceiling: HT.CEIL, height: 176 },  // 8 ramp room
	{ rect: [16, 15, 21, 19], floor: HT.STEEL, wall: HT.STONE, ceiling: HT.CEIL, height: 128 },  // 9 arena
	{ rect: [9, 15, 14, 19], floor: HT.WOOD, wall: HT.BRICK, ceiling: HT.CEIL, height: 112 },    // 10 tavern
	{ rect: [1, 15, 7, 19], floor: HT.FLOOR, wall: HT.STONE, ceiling: HT.CEIL, height: 128 }     // 11 vault
];

/** Height of the doorways (tiles that belong to no room), in world units. */
const DOOR_HEIGHT = 96;

/** [x1, y1, x2, y2, value]: a rectangle of tiles (inclusive) and the value to fill in. */
type Rect = readonly [number, number, number, number, number];

/** Raised floors, in world units. Later entries override earlier ones. */
const FLOOR_HEIGHTS: Rect[] = [
	[14, 1, 19, 3, 48],                              // The terrace
	[23, 1, 23, 5, 24], [24, 1, 24, 5, 48], [25, 1, 25, 5, 24], // The hill: low edges of the ramps, crest
	[23, 15, 27, 15, 40], [24, 16, 26, 16, 20],      // Ramp room: the landing, low edge of the upper ramp
	[13, 15, 14, 15, 22],                            // The card table
	[1, 19, 1, 19, 44], [7, 19, 7, 19, 44], [7, 15, 7, 15, 44], [6, 15, 6, 15, 22] // Crates in the vault
];

/** Other floor tiles than the one of the room: [x1, y1, x2, y2, tile]. */
const FLOOR_TILES: Rect[] = [
	[14, 8, 14, 13, HT.CARPET],                       // The runner that leads to the sign
	[14, 4, 19, 5, HT.FLOOR],                         // Terrace room: only the terrace is wood
	[24, 16, 26, 17, HT.CHEVRON],                     // The boost pads of the ramp
	[29, 1, 31, 5, HT.STEEL],
	[13, 15, 14, 15, HT.FELT],
	[1, 19, 1, 19, HT.CRATE], [7, 19, 7, 19, HT.CRATE], [7, 15, 7, 15, HT.CRATE], [6, 15, 6, 15, HT.CRATE],
	[17, 16, 17, 16, HT.STONE], [20, 16, 20, 16, HT.STONE], [17, 19, 17, 19, HT.STONE], [20, 19, 20, 19, HT.STONE],
	[8, 17, 8, 17, HT.GATE]
];

/** Tiles without a ceiling besides the rooms below the sky: the skylight of the hall. */
const SKYLIGHT: Rect = [13, 9, 15, 11, 0];

/** Stairs as [x, y, direction of ascent]: up to the terrace. */
const STAIR_TILES: [number, number, number][] = [[16, 4, STAIRS.NORTH], [17, 4, STAIRS.NORTH]];

/** Ramps as [x, y, direction of ascent]: the hill (up from both sides) and the race ramp. */
const RAMP_TILES: [number, number, number][] = [
	...[1, 2, 3, 4, 5].flatMap(y => [
		[22, y, STAIRS.EAST], [23, y, STAIRS.EAST], [25, y, STAIRS.WEST], [26, y, STAIRS.WEST]
	] as [number, number, number][]),
	...[24, 25, 26].flatMap(x => [[x, 17, STAIRS.NORTH], [x, 16, STAIRS.NORTH]] as [number, number, number][])
];

/** Wall blocks that show the animated neon panel instead of the wall of their room. */
const NEON_WALLS: [number, number][] = [
	...[2, 5, 8, 11, 14].flatMap(y => [[28, y], [32, y]] as [number, number][]), [9, 6], [19, 6]
];

/** The tile of the gate between the tavern and the vault; it sinks when you come near. */
export const GATE = { x: 8, y: 17, height: DOOR_HEIGHT };

/** The four blocks of the arena that rise and sink all the time: [x, y, phase]. */
export const PILLARS: [number, number, number][] = [[17, 16, 0], [20, 16, 2], [17, 19, 3.4], [20, 19, 5]];

/** Tiles the guided tour and tap-to-walk never route through (furniture). */
const BLOCKED: [number, number][] = [
	[13, 15], [14, 15], [1, 19], [7, 19], [7, 15], [6, 15], ...PILLARS.map(([x, y]) => [x, y] as [number, number])
];

/** A baked lamp: tile position (may be fractional), color 0xRRGGBB, reach in tiles, strength. */
type Lamp = readonly [number, number, number, number, number];

/** The lamps of the baked light layer. The dark bay (room 2) has none on purpose. */
const LAMPS: Lamp[] = [
	[14, 8.2, 0xfff2dc, 6, 1.1], [10, 8.5, 0xff9ae6, 3.5, 0.9], [18, 8.5, 0x8ae6ff, 3.5, 0.9],  // Sign, plaques
	[14, 10, 0xc8d8ff, 4, 0.7], [18.5, 10.5, 0xffb86b, 4, 1],                                    // Skylight, fps
	[4, 10, 0x73d9ff, 5, 1], [4.5, 2.5, 0x80ff90, 3.2, 0.8],                                     // Octagon, crypt
	[8, 2.5, 0xdde8ff, 4.5, 1], [11, 2.5, 0xcc9aff, 4.5, 1],                                     // Sky gallery
	[16.5, 2, 0xffd27a, 4.5, 1.1], [16.5, 5, 0x8090c0, 3, 0.5],                                  // Terrace
	[24, 2.5, 0xd8ffb0, 5.5, 1.1],                                                               // Hills
	[30, 2.5, 0x5ae1ff, 4, 0.7], [30, 7, 0xff5ad0, 4, 0.7], [30, 11.5, 0x5ae1ff, 4, 0.7],        // Corridor
	[30, 15.5, 0x5ae1ff, 4, 0.9], [30, 18.6, 0xff5ad0, 3.5, 1],
	[25, 16, 0xffe14a, 4.5, 1], [18.5, 16.5, 0xff7060, 4.5, 1],                                  // Ramp, arena
	[11, 18, 0xffc890, 3.5, 0.9], [12, 16.5, 0xff9040, 2.5, 0.35],                               // Tavern
	[2.5, 17.5, 0x9ab4ff, 4, 1], [4.5, 18.5, 0xe8d070, 3.5, 0.9]                                 // Vault
];

/** Where a picture or sign hangs: its centre and the direction it faces. */
export interface Mount {
	/** Map x of the centre, in pixels (on the face of the wall). */
	x: number;
	/** Map y of the centre, in pixels. */
	y: number;
	/** Height of the centre above the base floor, in world units. */
	z: number;
	/** The compass direction the front looks at. */
	face: 'N' | 'E' | 'S' | 'W';
	/** Optional. Radians the top leans back (only for mounts that face south). */
	tilt?: number;
}

/** A stop of the guided tour: the sign, the credits or an example game. */
export interface Stop {
	/** `intro`, `credits` or the key of the game. */
	id: string;
	/** Heading of the caption. */
	title: string;
	/** Small line above the heading. */
	genre: string;
	/** Text of the caption. */
	text: string;
	/** Control hints of the game; empty for the two info stops. */
	controls: string;
	/** Page that opens for this stop, or null (the credits have two links instead). */
	href: string | null;
	/** Index in `DEMOS`, or -1 for the two info stops. */
	demo: number;
	/** Where its picture hangs. */
	mount: Mount;
	/**
	 * What the camera has to frame: width and height in world units, and the height of
	 * its centre relative to `mount.z` (the title plaque hangs below a picture).
	 */
	frame: { w: number; h: number; dz: number };
}

/** Size of a screenshot on the wall, in world units (16:9 like the files). */
export const PICTURE = { w: 112, h: 63 };

/** Where each game's picture hangs, by key. `z` is the centre of the picture. */
const MOUNTS: Record<string, Mount> = {
	fps: { x: 20 * T, y: 10.5 * T, z: 58, face: 'W' },          // Hall, opposite the door to the octagon
	octo: { x: T, y: 10.5 * T, z: 58, face: 'E' },              // The octagon made of diagonal walls
	crawler: { x: 5 * T, y: T, z: 55, face: 'S' },              // End of the low crypt corridor
	maze: { x: T, y: 2.5 * T, z: 55, face: 'E' },               // The unlit bay: only a lantern
	shmup: { x: 8.5 * T, y: T, z: 60, face: 'S' },              // Below the open sky
	danmaku: { x: 11.5 * T, y: T, z: 60, face: 'S' },
	platform: { x: 17 * T, y: T, z: 48 + 58, face: 'S' },       // Up the stairs, on the terrace
	slopes: { x: 24.5 * T, y: T, z: 48 + 58, face: 'S' },       // On the crest of the ramp hill
	rail: { x: 30.5 * T, y: 20 * T, z: 58, face: 'N' },         // The far end of the long corridor
	runner: { x: 32 * T, y: 15.5 * T, z: 58, face: 'W' },       // Beside the running lanes
	race: { x: 25.5 * T, y: 15 * T, z: 40 + 58, face: 'S' },    // At the top of the boost ramp
	arena: { x: 19 * T, y: 15 * T, z: 58, face: 'S' },          // Between the moving blocks
	jrpg: { x: 11 * T, y: 20 * T, z: 58, face: 'N' },           // The tavern wall
	cards: { x: 14 * T, y: 15.6 * T, z: 22 + 34, face: 'S', tilt: 0.3 }, // Leaning on the card table
	defense: { x: T, y: 17.5 * T, z: 58, face: 'E' },           // Seen through the gate as it opens
	puzzle: { x: 4.5 * T, y: 20 * T, z: 58, face: 'N' },        // Among the crates
	lancer: { x: 8.5 * T, y: 6 * T, z: 60, face: 'N' },         // Sky gallery, across from the shmup
	somna: { x: 11.5 * T, y: 6 * T, z: 60, face: 'N' },         // Sky gallery: a dream below the open sky
	leap: { x: 20 * T, y: 2 * T, z: 48 + 58, face: 'W' },       // Terrace, the rooftop of the museum
	flutter: { x: 21 * T, y: 2.5 * T, z: 58, face: 'E' },       // Foot of the hills, below the sky
	derelict: { x: 4.5 * T, y: 14 * T, z: 58, face: 'N' },      // The steel octagon
	kana: { x: 3.5 * T, y: 15 * T, z: 58, face: 'S' },          // The vault
	tactics: { x: 25.5 * T, y: 20 * T, z: 58, face: 'N' },      // Ramp room, below the boost ramp
	editor: { x: 15.5 * T, y: 14 * T, z: 58, face: 'N' }        // Hall, the last stop of the tour
};

/** The sign in the entrance hall. */
export const SIGN: Mount = { x: 14.5 * T, y: 7 * T, z: 122, face: 'S' };
/** The plaque with the introduction, left of the sign. */
export const INTRO: Mount = { x: 10.5 * T, y: 7 * T, z: 62, face: 'S' };
/** The plaque with the credit, right of the sign. */
export const CREDITS: Mount = { x: 18.5 * T, y: 7 * T, z: 62, face: 'S' };

/** All stops of the tour, in order: the sign, the credits, then the games as in `DEMOS`. */
export const STOPS: Stop[] = [
	{
		id: 'intro', title: `${COPY.title} ${COPY.subtitle}`, genre: COPY.lead, text: COPY.intro, controls: '',
		href: COPY.docsUrl, demo: -1, mount: SIGN, frame: { w: 264, h: 90, dz: 0 }
	},
	{
		id: 'credits', title: 'Credits', genre: 'A port of TwoPointFive', text: COPY.credit.join(''), controls: '',
		href: null, demo: -1, mount: { ...CREDITS, z: 54 }, frame: { w: 156, h: 108, dz: 0 }
	},
	...DEMOS.map((demo, i): Stop => ({
		id: demo.key, title: demo.title, genre: demo.genre, text: demo.text, controls: demo.controls,
		href: `./${demo.key}.html`, demo: i,
		// A game that is added to DEMOS later and has no place yet hangs in the hall
		mount: MOUNTS[demo.key] ?? { x: (11 + (i % 4) * 2) * T, y: 14 * T, z: 58, face: 'N' },
		// From the top of the frame (z + 36.5) to the bottom of the plaque (z - 57); the
		// card picture has its plaque on the table instead
		frame: MOUNTS[demo.key]?.tilt ? { w: PICTURE.w + 12, h: PICTURE.h + 14, dz: 0 } : { w: PICTURE.w + 12, h: 98, dz: -10 }
	}))
];

/** The built museum: the level for the plugin plus what the scene needs to navigate. */
export interface Museum {
	/** The level, ready for `diorama.loadLevel()`. */
	level: LevelData;
	/** The collision layer: 0 open, 1 solid, a `DIAGONAL` value for a diagonal wall. */
	collision: number[][];
	/** True for the tiles routes must avoid (furniture), as `blocked[y][x]`. */
	blocked: boolean[][];
	/** Width of the map, in tiles. */
	width: number;
	/** Height of the map, in tiles. */
	height: number;
}

/**
 * Tests if a point of a diagonal wall tile is on its solid side.
 *
 * @param diagonal - The `DIAGONAL` value of the tile (named after the solid corner).
 * @param fx - Position inside the tile along x, 0..1.
 * @param fy - Position inside the tile along y, 0..1.
 *
 * @returns True if the point is inside the wall.
 */
export function diagonalSolid(diagonal: number, fx: number, fy: number): boolean {
	return diagonal === DIAGONAL.SE ? fx + fy > 1 : diagonal === DIAGONAL.NW ? fx + fy < 1
		: diagonal === DIAGONAL.NE ? fx > fy : fy > fx;
}

/**
 * Builds the level data of the museum from `MAP`, `ROOMS` and the lists above. It uses
 * every optional layer the plugin knows: `heights`, `ceilingHeights`, `stairs`, `ramps`,
 * diagonal values in `collision`, and one `light` layer given as colors.
 *
 * @returns The level and the grids the scene uses for routes and picking.
 */
export function buildMuseum(): Museum {
	const width = MAP[0].length, height = MAP.length;
	const grid = (fill: number) => MAP.map(row => new Array<number>(row.length).fill(fill));
	const floor = grid(0), ceiling = grid(0), walls = grid(0), collision = grid(0);
	const heights = grid(0), ceilingHeights = grid(0), stairs = grid(0), ramps = grid(0);
	const inRect = (r: readonly number[], x: number, y: number, grow = 0) =>
		x >= r[0] - grow && x <= r[2] + grow && y >= r[1] - grow && y <= r[3] + grow;
	const isOpen = (x: number, y: number) => MAP[y]?.[x] === '.' || MAP[y]?.[x] === 'G';

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const ch = MAP[y][x];
			const room = ROOMS.find(r => inRect(r.rect, x, y));
			// A wall block takes the look of the first room it touches
			const near = room ?? ROOMS.find(r => inRect(r.rect, x, y, 1));
			const roomHeight = room?.height ?? DOOR_HEIGHT;
			ceilingHeights[y][x] = roomHeight - T;

			if (ch === '#') {
				walls[y][x] = near?.wall ?? HT.WALL;
				collision[y][x] = 1;
				continue;
			}
			floor[y][x] = room?.floor ?? HT.FLOOR;
			ceiling[y][x] = room ? room.ceiling : HT.CEIL;
			if (inRect(SKYLIGHT, x, y)) { ceiling[y][x] = 0; }

			if (ch === '/' || ch === '\\') {
				// A diagonal tile: floor and ceiling like the room, plus a wall tile (the
				// texture of the diagonal face) and the collision value that names the
				// solid corner. Which corner is solid follows from the open neighbours.
				const north = isOpen(x, y - 1), south = isOpen(x, y + 1), west = isOpen(x - 1, y), east = isOpen(x + 1, y);
				walls[y][x] = near?.wall ?? HT.WALL;
				collision[y][x] = ch === '/'
					? (Number(north) + Number(west) < Number(south) + Number(east) ? DIAGONAL.NW : DIAGONAL.SE)
					: (Number(north) + Number(east) < Number(south) + Number(west) ? DIAGONAL.NE : DIAGONAL.SW);
			}
		}
	}
	for (const [x, y] of NEON_WALLS) { walls[y][x] = HT.NEON; }
	for (const [x1, y1, x2, y2, v] of FLOOR_TILES) {
		for (let y = y1; y <= y2; y++) { for (let x = x1; x <= x2; x++) { floor[y][x] = v; } }
	}
	for (const [x1, y1, x2, y2, v] of FLOOR_HEIGHTS) {
		for (let y = y1; y <= y2; y++) { for (let x = x1; x <= x2; x++) { heights[y][x] = v; } }
	}
	for (const [x, y, dir] of STAIR_TILES) { stairs[y][x] = dir; }
	for (const [x, y, dir] of RAMP_TILES) { ramps[y][x] = dir; }

	// One baked light layer, given as colors: a dim blue ambient plus every lamp that
	// has a free line to the tile. Tiles below the sky get some daylight on top.
	const colors = grid(0);
	const sees = (ax: number, ay: number, bx: number, by: number): boolean => {
		const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 4);
		for (let i = 1; i < steps; i++) {
			const x = Math.floor(ax + (bx - ax) * (i / steps)), y = Math.floor(ay + (by - ay) * (i / steps));
			if (collision[y]?.[x] === 1 && !(x === Math.floor(bx) && y === Math.floor(by))) { return false; }
		}
		return true;
	};
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			let r = 0.13, g = 0.14, b = 0.2;
			if (floor[y][x] && !ceiling[y][x]) { r += 0.3; g += 0.33; b += 0.42; }
			for (const [lx, ly, color, reach, power] of LAMPS) {
				const d = Math.hypot(lx - (x + 0.5), ly - (y + 0.5));
				if (d >= reach || !sees(lx, ly, x + 0.5, y + 0.5)) { continue; }
				const v = power * (1 - d / reach) ** 1.3;
				r += v * ((color >> 16) & 255) / 255; g += v * ((color >> 8) & 255) / 255; b += v * (color & 255) / 255;
			}
			const byte = (v: number) => Math.round(Math.min(1, v) * 255);
			colors[y][x] = (byte(r) << 16) | (byte(g) << 8) | byte(b);
		}
	}

	const blocked = MAP.map(row => new Array<boolean>(row.length).fill(false));
	for (const [x, y] of BLOCKED) { blocked[y][x] = true; }

	const base = { tilesize: T, tilesetName: 'home-tiles' };
	const level: LevelData = {
		entities: [],
		layer: [
			{ ...base, name: 'floor', data: floor },
			{ ...base, name: 'ceiling', data: ceiling },
			{ ...base, name: 'walls', data: walls },
			// A light layer with `colors` needs no palette texture
			{ name: 'light', tilesize: T, data: [], colors },
			{ name: 'collision', tilesize: T, data: collision },
			// Heights in world units (scale 1); ceiling values are offsets from one tile
			{ name: 'heights', tilesize: T, scale: 1, data: heights },
			{ name: 'ceilingHeights', tilesize: T, scale: 1, data: ceilingHeights },
			{ name: 'stairs', tilesize: T, steps: 4, data: stairs },
			{ name: 'ramps', tilesize: T, data: ramps }
		]
	};
	return { level, collision, blocked, width, height };
}

/** A route on the map: points in pixels and the length up to each of them. */
export interface Route {
	/** The points, from start to end. */
	pts: { x: number; y: number }[];
	/** Distance from the start to each point, in pixels. */
	cum: number[];
	/** Total length, in pixels. */
	len: number;
}

/**
 * Finds a walkable route between two map positions: a breadth-first search over the
 * tiles, smoothed by cutting the corners (Chaikin) so the camera glides instead of
 * turning on the spot.
 *
 * @param museum - The museum.
 * @param canStep - Tells if one can walk from the tile (ax, ay) to its neighbour (bx, by);
 * the scene answers from the floor heights of the loaded level.
 * @param from - Start, in pixels.
 * @param to - End, in pixels.
 *
 * @returns The route, or null if `to` cannot be reached.
 */
export function findRoute(
	museum: Museum, canStep: (ax: number, ay: number, bx: number, by: number) => boolean,
	from: { x: number; y: number }, to: { x: number; y: number }
): Route | null {
	const { width, height } = museum;
	const sx = Math.floor(from.x / T), sy = Math.floor(from.y / T), ex = Math.floor(to.x / T), ey = Math.floor(to.y / T);
	const prev = new Int32Array(width * height).fill(-1);
	const queue = [sy * width + sx];
	prev[queue[0]] = queue[0];
	for (let head = 0; head < queue.length && prev[ey * width + ex] < 0; head++) {
		const i = queue[head], x = i % width, y = (i / width) | 0;
		for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
			const nx = x + dx, ny = y + dy, n = ny * width + nx;
			if (nx < 0 || ny < 0 || nx >= width || ny >= height || prev[n] >= 0) { continue; }
			if (museum.collision[ny][nx] || museum.blocked[ny][nx] || !canStep(x, y, nx, ny)) { continue; }
			prev[n] = i;
			queue.push(n);
		}
	}
	if (prev[ey * width + ex] < 0) { return null; }

	// Walk back from the end; tile centres in between, the exact positions at the ends
	let pts: { x: number; y: number }[] = [{ x: to.x, y: to.y }];
	for (let i = prev[ey * width + ex]; i !== sy * width + sx; i = prev[i]) {
		pts.push({ x: (i % width + 0.5) * T, y: (((i / width) | 0) + 0.5) * T });
	}
	if (sx !== ex || sy !== ey) { pts.push({ x: from.x, y: from.y }); }
	else { pts = [{ x: to.x, y: to.y }, { x: from.x, y: from.y }]; }
	pts.reverse();

	for (let pass = 0; pass < 2 && pts.length > 2; pass++) {
		const cut = [pts[0]];
		for (let i = 0; i < pts.length - 1; i++) {
			const a = pts[i], b = pts[i + 1];
			if (i > 0) { cut.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }); }
			if (i < pts.length - 2) { cut.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 }); }
		}
		cut.push(pts[pts.length - 1]);
		pts = cut;
	}

	const cum = [0];
	for (let i = 1; i < pts.length; i++) { cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)); }
	return { pts, cum, len: cum[cum.length - 1] };
}

/**
 * The point at a distance along a route.
 *
 * @param route - The route.
 * @param s - Distance from the start, in pixels; clamped to the route.
 * @param out - Optional. Receives the result.
 *
 * @returns `out`.
 */
export function routePoint(route: Route, s: number, out = { x: 0, y: 0 }): { x: number; y: number } {
	const { pts, cum } = route;
	s = Math.max(0, Math.min(route.len, s));
	let i = 1;
	while (i < pts.length - 1 && cum[i] < s) { i++; }
	const span = cum[i] - cum[i - 1] || 1, f = (s - cum[i - 1]) / span;
	out.x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f;
	out.y = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f;
	return out;
}
