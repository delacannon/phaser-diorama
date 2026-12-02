import { type LevelData, STAIRS } from 'phaser-diorama';
import { LIGHT_LEVELS, TILE } from './assets';

/**
 * The level is drawn as ASCII art and converted into the same layered level
 * format that Impact's Weltmeister writes (and that `diorama.loadLevel()` reads):
 *
 *   # brick wall   M mossy wall   R rune panel (animated)
 *   . floor        , floor grate  * floor below an open skylight
 *   o c v          floor with a warm / cyan / violet lamp
 *   D              door           P player start
 *
 * Heights, stairs and ceiling heights are added on top as rectangles.
 *
 * This is the map of the first person shooter: 28 x 18 tiles, one string per tile row
 * (north at the top), one character per tile.
 */
const MAP = [
	'############################',
	'#P...#......#......M.......#',
	'#.o..#......#.c....M...**..#',
	'#....#..##..#......M...**..#',
	'#....R..##.........#.......#',
	'#....#......#......#####D###',
	'###D####R####..............#',
	'#......#....#####.####.....#',
	'#......#....#........#..v..#',
	'#..**..#.c..R........#.....#',
	'#..**.......#...##...#.....#',
	'#......#....#...##...R.....#',
	'#......#....#........#.....#',
	'####D###....####D#####M.MMM#',
	'#......#....#..............#',
	'#..o.......,,,.....o.......#',
	'#......#....#..............#',
	'############################'
];

/**
 * Edge length of a level tile, in pixels on the 2D map (which equals world units in the 3D
 * view). Used as the `tilesize` of every layer; the tiles of the tileset textures have the
 * same size.
 */
export const TILESIZE = 64;
/** World units per height step. */
const STEP = 16;

/**
 * [x1, y1, x2, y2, value] - later entries override earlier ones.
 *
 * A rectangle of tiles that is filled with one value: `x1`/`y1` is the top left and
 * `x2`/`y2` the bottom right tile (both inclusive, in tile coordinates). For the height
 * layers the value is a number of height steps (see `STEP`).
 */
export type Rect = [number, number, number, number, number];

/**
 * Raised floors of the shooter level, in height steps above the base floor. They become
 * the `heights` layer: the plugin builds the risers between the floor levels itself, and
 * entities can only walk up differences of at most their `stepHeight`.
 */
const FLOOR_HEIGHTS: Rect[] = [
	[17, 1, 18, 4, 3],                      // The stage, reached by stairs
	[2, 8, 5, 11, 1], [3, 9, 4, 10, 2],     // Stepped pyramid below the skylight
	[23, 2, 24, 3, 1],                      // Pedestal below the other skylight
	[22, 10, 26, 12, 2], [23, 13, 23, 13, 2], // Upper level: stairs or a jump
	[20, 14, 26, 16, 1], [22, 14, 26, 16, 2]  // Terraces
];

/**
 * Ceiling offsets of the shooter level, in height steps relative to the default ceiling
 * (one tile above the base floor): positive raises the ceiling, negative lowers it. They
 * become the `ceilingHeights` layer.
 */
const CEILING_HEIGHTS: Rect[] = [
	[6, 1, 11, 5, 2],     // High room
	[13, 1, 18, 4, 3],    // Stage room
	[13, 8, 20, 12, 3],   // The great hall
	[22, 7, 26, 12, 2],
	[1, 7, 6, 12, 1],
	[13, 14, 26, 16, 2],
	[13, 6, 26, 6, -1],   // Low, dim corridor
	[8, 7, 11, 16, -1]
];

/**
 * Stair tiles of the shooter level as [tile x, tile y, direction]. The direction is a
 * `STAIRS` value of the plugin and names the side towards which the stairs ascend; the
 * stairs rise to the floor height of the neighbouring tile on that side.
 */
const STAIR_TILES: [number, number, number][] = [
	[16, 2, STAIRS.EAST], [16, 3, STAIRS.EAST],
	[26, 9, STAIRS.SOUTH]
];

/** Map characters that are walls, with the tile number (1-based) each one is drawn with. */
const WALLS: Record<string, number> = { '#': TILE.BRICK, M: TILE.MOSSY, R: TILE.RUNE };
/** Map characters that are a floor tile with a lamp, with the lamp's color as 0xRRGGBB. */
const LAMPS: Record<string, number> = { o: 0xffb86b, c: 0x73d9ff, v: 0xcc80ff };

/**
 * A light source found in an ASCII map: one of the lamp characters or an open skylight
 * (`*`). `buildLevel()` bakes the lamps into the light layers and also returns them, so a
 * scene can add a dynamic point light for each.
 */
export interface Lamp {
	/** Tile column of the lamp. */
	x: number;
	/** Tile row of the lamp. */
	y: number;
	/** Color of the light as 0xRRGGBB. */
	color: number;
	/** How far the light reaches in the baked light layers, in tiles. */
	radius: number;
}

/**
 * Creates a grid of numbers (the `data` of a level layer) and fills rectangles of it.
 *
 * @param width - Width of the grid, in tiles.
 * @param height - Height of the grid, in tiles.
 * @param rects - The rectangles to fill, applied in order, so later ones override earlier
 * ones. They have to lie inside the grid.
 *
 * @returns The grid as `g[tileY][tileX]`; tiles outside of all rectangles are 0.
 */
function grid(width: number, height: number, rects: Rect[]): number[][] {
	const g = Array.from({ length: height }, () => new Array<number>(width).fill(0));
	for (const [x1, y1, x2, y2, v] of rects) {
		for (let y = y1; y <= y2; y++) {
			for (let x = x1; x <= x2; x++) { g[y][x] = v; }
		}
	}
	return g;
}

/**
 * The description of a level that `buildLevel()` turns into Diorama level data.
 */
export interface LevelSource {
	/**
	 * The ASCII map: one string per tile row, all of the same length, one character per
	 * tile. See `buildLevel()` for the characters.
	 */
	map: string[];
	/** Raised floors, in height steps of 16 world units. Default: a flat floor. */
	floorHeights?: Rect[];
	/**
	 * Ceiling offsets, in height steps of 16 world units; negative values lower the
	 * ceiling. Default: the ceiling is one tile above the base floor everywhere.
	 */
	ceilingHeights?: Rect[];
	/** Stair tiles as [tile x, tile y, `STAIRS` direction of the ascent]. Default: none. */
	stairs?: [number, number, number][];
	/** Texture key of the tileset (same tile layout as 'tiles'). Default: 'tiles' */
	tileset?: string;
	/** Leave out all ceilings, e.g. for a level that is seen from above. */
	noCeiling?: boolean;
}

/**
 * The result of `buildLevel()`.
 */
export interface BuiltLevel {
	/**
	 * The level in the plugin's format, ready for `world.loadLevel()`. Its `entities` list
	 * is empty; the caller adds entities to it or spawns them after loading.
	 */
	level: LevelData;
	/** All lamps and skylights of the map, in tile coordinates. */
	lamps: Lamp[];
	/** Position of every character that is not part of the structure (P, D, ...). */
	markers: { ch: string; x: number; y: number }[];
}

/**
 * Builds Diorama level data from an ASCII map plus height rectangles.
 *
 * The map characters: `#`, `M` and `R` are walls (see `WALLS`), `.` is floor, `,` a floor
 * grate, `o`, `c` and `v` floor with a lamp (see `LAMPS`), `*` floor without a ceiling
 * that is lit by the sky, and `_` floor without a ceiling and without light. Any other
 * character is a floor tile that is reported in `markers`, so the caller can decide what
 * it stands for (player start, door, monster, ...).
 *
 * The result has all layers the plugin knows: `floor`, `ceiling`, `walls` (tile numbers of
 * the tileset), `collision` (walls are solid), `light` and `light-colors` (baked from the
 * lamps), and the optional `heights`, `ceilingHeights` and `stairs` layers.
 *
 * @param source - The map and its heights, stairs and options.
 *
 * @returns The level data, the lamps and the marker characters that were found.
 *
 * @throws Error if the rows of the map do not all have the same length.
 */
export function buildLevel(source: LevelSource): BuiltLevel {
	const map = source.map;
	const width = map[0].length, height = map.length;
	const floor: number[][] = [], ceiling: number[][] = [], walls: number[][] = [];
	const collision: number[][] = [], light: number[][] = [], colors: number[][] = [];
	const lamps: Lamp[] = [];
	const markers: BuiltLevel['markers'] = [];
	const level: LevelData = { entities: [], layer: [] };

	// First pass: one row of each tile layer per row of the map. Layer data is indexed
	// [tileY][tileX]; tile numbers are 1-based and 0 means "no tile".
	map.forEach((row, y) => {
		if (row.length !== width) { throw new Error(`Level row ${y} has the wrong length`); }
		floor.push([]); ceiling.push([]); walls.push([]); collision.push([]);

		for (let x = 0; x < width; x++) {
			const ch = row[x];
			const wall = WALLS[ch] || 0;
			// A tile is either a wall (solid, no floor and no ceiling) or open floor
			walls[y][x] = wall;
			collision[y][x] = wall ? 1 : 0;
			floor[y][x] = wall ? 0 : ch === ',' ? TILE.GRATE : TILE.FLOOR;
			// '*' = open to the (bright) sky, '_' = no ceiling but no light either
			ceiling[y][x] = wall || source.noCeiling || ch === '*' || ch === '_' ? 0 : TILE.CEILING;

			// Lamps reach 6 tiles; a skylight is a pale, short-ranged light. Everything
			// else that is not plain structure is handed back as a marker.
			if (LAMPS[ch]) { lamps.push({ x, y, color: LAMPS[ch], radius: 6 }); }
			else if (ch === '*') { lamps.push({ x, y, color: 0xdde8ff, radius: 2.5 }); }
			else if (!wall && ch !== '.' && ch !== ',' && ch !== '_') { markers.push({ ch, x, y }); }
		}
	});

	// Two light layers that the engine multiplies:
	//  - 'light': a brightness level per tile, as a tile number into the
	//    'lights' palette texture (the classic Diorama way)
	//  - 'light-colors': the color of the strongest lamp, as 0xRRGGBB
	// Tiles far from any lamp stay dark - the dimmed corridors.
	for (let y = 0; y < height; y++) {
		light.push([]);
		colors.push([]);
		for (let x = 0; x < width; x++) {
			// The strongest lamp wins: its light falls off linearly from 1 at the lamp to
			// 0 at `radius` tiles (walls do not block it). Without any lamp in reach the
			// tile keeps the pale blue default color at the lowest brightness.
			let best = 0, color = 0xc4d6ff;
			for (const lamp of lamps) {
				const v = 1 - Math.hypot(lamp.x - x, lamp.y - y) / lamp.radius;
				if (v > best) { best = v; color = lamp.color; }
			}
			// Boost by 1.3 so the tiles around a lamp are fully lit, then quantize to the
			// tile numbers 1..LIGHT_LEVELS of the 'lights' texture (1 = darkest)
			light[y][x] = Math.round(Math.min(1, best * 1.3) * (LIGHT_LEVELS - 1)) + 1;
			colors[y][x] = color;
		}
	}

	// The stairs layer holds a STAIRS direction per tile, 0 (STAIRS.NONE) = no stairs
	const stairs = grid(width, height, []);
	for (const [x, y, dir] of source.stairs ?? []) { stairs[y][x] = dir; }

	// The plugin finds the layers by name. `tilesetName` is the key of a Phaser texture;
	// floor, ceiling and walls share one tileset here, but they do not have to.
	const base = { tilesize: TILESIZE, tilesetName: source.tileset ?? 'tiles' };
	level.layer.push(
		{ ...base, name: 'floor', data: floor },
		{ ...base, name: 'ceiling', data: ceiling },
		{ ...base, name: 'walls', data: walls },
		{ name: 'light', tilesize: TILESIZE, tilesetName: 'lights', data: light },
		{ name: 'light-colors', tilesize: TILESIZE, data: [], colors },
		{ name: 'collision', tilesize: TILESIZE, data: collision },
		// The height layers: values are multiplied by `scale`
		{ name: 'heights', tilesize: TILESIZE, scale: STEP, data: grid(width, height, source.floorHeights ?? []) },
		{ name: 'ceilingHeights', tilesize: TILESIZE, scale: STEP, data: grid(width, height, source.ceilingHeights ?? []) },
		// `steps` is the number of steps the plugin builds per stair tile
		{ name: 'stairs', tilesize: TILESIZE, steps: 4, data: stairs }
	);
	return { level, lamps, markers };
}

/**
 * The level of the first person shooter demo. Builds it from `MAP` and the height
 * constants above and turns the markers into level entities: `D` becomes a `Door` at the
 * top left corner of its tile, `P` the `Player`, centered on its tile. The entity types
 * are the names the classes are registered under with `world.registerEntities()`.
 *
 * @returns The level data for `world.loadLevel()` and the lamps of the map, in tile
 * coordinates.
 */
export function createLevel(): { level: LevelData; lamps: Lamp[] } {
	const { level, lamps, markers } = buildLevel({
		map: MAP, floorHeights: FLOOR_HEIGHTS, ceilingHeights: CEILING_HEIGHTS, stairs: STAIR_TILES
	});
	for (const { ch, x, y } of markers) {
		if (ch === 'D') { level.entities.push({ type: 'Door', x: x * TILESIZE, y: y * TILESIZE }); }
		if (ch === 'P') {
			// Entity positions are the top left corner of the collision box: +20 centers
			// the 24 pixel wide player on the 64 pixel tile. The settings are copied onto
			// the entity, so this sets `player.angle`: looking south-east, into the room.
			level.entities.push({ type: 'Player', x: x * TILESIZE + 20, y: y * TILESIZE + 20, settings: { angle: -2.4 } });
		}
	}
	return { level, lamps };
}
