import { type LevelData, STAIRS, type World } from 'phaser-diorama';
import { T, TEX } from './assets';

/**
 * The battlefield of "Wisp Tactics": a river valley below a ruined watchtower, drawn as
 * three ASCII grids - terrain, floor height and ramps - plus the starting positions.
 *
 * The terrain is nothing but floor tiles at different heights. Steep height changes
 * become cliffs (the plugin builds the faces between floors); `ramps` turn tiles into
 * smooth slopes that rise to the neighbour in one direction, so a road can climb a hill
 * without steps and units walk up it without having to jump.
 */

/** Edge length of a tile, in pixels on the map (= world units). */
export const TILESIZE = 64;
/** World units per height step of `HEIGHTS`. */
export const STEP = 16;

/**
 * Terrain per tile: `g` grass, `G` meadow, `*` flowers, `d` earth, `s` road, `r` rock,
 * `b` tower wall (impassable), `F` tower floor, `p` bridge planks, `w` deep water
 * (impassable).
 */
const TERRAIN = [
	'rrrrGGGGGGGbbbGG',
	'rrrrGGGGGGGbFbGG',
	'rrrrGGssssGGsGGG',
	'rrggggssssgggggg',
	'ggggggssssgggggg',
	'g*ggggssssgggggg',
	'ddddddssssdddddd',
	'wwwwwwppwwwwdwww',
	'ddddddssdddddddd',
	'ggggggssgggggggg',
	'g*GGggssggGGGGgg',
	'ggGGg*ssggGGGGgg',
	'ggggggss*gGGGGgg',
	'g*ggggssgggg*ggg'
];

/**
 * Floor height per tile in steps of `STEP` world units, as base 36 digits: `0`-`9`,
 * then `a` = 10 ... `k` = 20.
 */
const HEIGHTS = [
	'gggeaaaaaaakkkaa',
	'gggeaaaaaaakekaa',
	'ggecaaaaaaaaaaaa',
	'ca88888888888888',
	'6666666666668888',
	'4444444444444666',
	'2222222222222333',
	'0000002200001000',
	'2222222222222222',
	'4444444444444444',
	'4466444444488884',
	'4466444444488884',
	'4444444444488884',
	'4444444444444444'
];

/**
 * Ramps: `^` `>` `v` `<` rise towards north, east, south and west. A ramp starts at the
 * tile's own height and ends at the height of the neighbour it rises to.
 */
const RAMPS = [
	'................',
	'................',
	'............^...',
	'..^...^^^^......',
	'.^....^^^^......',
	'......^^^^...^..',
	'......^^^^...^..',
	'................',
	'......vv........',
	'..vv............',
	'.>..<.....>.....',
	'.>..<.....>.....',
	'..^^......>.....',
	'...........^^^^.'
];

/** Terrain characters and their tiles. */
const TILE_OF: Record<string, number> = {
	g: T.GRASS, G: T.MEADOW, '*': T.FLOWERS, d: T.DIRT, s: T.ROAD, r: T.ROCK, b: T.BRICK, F: T.FLAGS, p: T.PLANKS, w: T.WATER
};
/** Ramp characters and their `STAIRS` direction. */
const RAMP_OF: Record<string, number> = { '^': STAIRS.NORTH, '>': STAIRS.EAST, v: STAIRS.SOUTH, '<': STAIRS.WEST };

/** Width of the map, in tiles. */
export const MAP_W = TERRAIN[0].length;
/** Height of the map, in tiles. */
export const MAP_H = TERRAIN.length;

/** A unit on the starting grid: its kind and tile. */
export interface Deployment {
	kind: string;
	x: number;
	y: number;
}

/** The party, in the meadow south of the river. */
export const ALLIES: Deployment[] = [
	{ kind: 'knight', x: 7, y: 11 },
	{ kind: 'archer', x: 3, y: 10 },
	{ kind: 'mage', x: 5, y: 12 },
	{ kind: 'cleric', x: 7, y: 13 }
];
/** The raiders, holding the slope and the ruin. */
export const FOES: Deployment[] = [
	{ kind: 'goblin', x: 8, y: 4 },
	{ kind: 'goblin', x: 4, y: 3 },
	{ kind: 'ogre', x: 8, y: 2 },
	{ kind: 'gobarcher', x: 12, y: 1 },
	{ kind: 'gobarcher', x: 1, y: 1 },
	{ kind: 'hexer', x: 10, y: 3 }
];

/**
 * Builds the level: a floor layer, the `heights` layer (scaled by `STEP`) and the
 * `ramps` layer. No walls and no ceiling: everything is floor seen from above.
 *
 * @returns Level data for `world.loadLevel()`.
 */
export function buildBattlefield(): LevelData {
	const floor = TERRAIN.map(row => [...row].map(ch => TILE_OF[ch]));
	const heights = HEIGHTS.map(row => [...row].map(ch => parseInt(ch, 36)));
	const ramps = RAMPS.map(row => [...row].map(ch => RAMP_OF[ch] ?? STAIRS.NONE));
	return {
		entities: [],
		layer: [
			{ name: 'floor', tilesize: TILESIZE, tilesetName: TEX.TILES, data: floor },
			{ name: 'heights', tilesize: TILESIZE, scale: STEP, data: heights },
			{ name: 'ramps', tilesize: TILESIZE, data: ramps }
		]
	};
}

/**
 * The rules' view of the terrain: which tiles can be stood on and how high they are.
 * Heights come straight from the world (`world.getFloorHeight()`), so ramps are
 * included and the map could even be edited at runtime.
 */
export class Battlefield {
	/** @param world - The world the level was loaded into. */
	constructor(private readonly world: World) {}

	/** True if the tile lies on the map. */
	inside(x: number, y: number): boolean {
		return x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
	}

	/** True if units can stand on the tile (not deep water, not a tower wall). */
	walkable(x: number, y: number): boolean {
		if (!this.inside(x, y)) { return false; }
		const ch = TERRAIN[y][x];
		return ch !== 'w' && ch !== 'b';
	}

	/** Height of the middle of a tile, in world units (halfway up a ramp). */
	height(x: number, y: number): number {
		return this.world.getFloorHeight((x + 0.5) * TILESIZE, (y + 0.5) * TILESIZE);
	}

	/**
	 * Height of a tile right at its edge towards a neighbour. Where a ramp meets the tile
	 * it rises to, both edges have the same height, which is what makes ramps walkable.
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 * @param dx - Direction of the neighbour, -1, 0 or 1.
	 * @param dy - Direction of the neighbour, -1, 0 or 1.
	 *
	 * @returns The floor height 2 pixels inside the edge, in world units.
	 */
	edgeHeight(x: number, y: number, dx: number, dy: number): number {
		const half = TILESIZE / 2 - 2;
		return this.world.getFloorHeight((x + 0.5) * TILESIZE + dx * half, (y + 0.5) * TILESIZE + dy * half);
	}

	/**
	 * How far a unit has to climb (positive) or drop (negative) to step from a tile onto
	 * its neighbour.
	 */
	climb(x: number, y: number, dx: number, dy: number): number {
		return this.edgeHeight(x + dx, y + dy, -dx, -dy) - this.edgeHeight(x, y, dx, dy);
	}

	/** Height of the four corners of a tile, for markers that lie on ramps: NW, NE, SW, SE. */
	corners(x: number, y: number): [number, number, number, number] {
		const w = this.world, i = 1, o = TILESIZE - 1;
		const px = x * TILESIZE, py = y * TILESIZE;
		return [w.getFloorHeight(px + i, py + i), w.getFloorHeight(px + o, py + i), w.getFloorHeight(px + i, py + o), w.getFloorHeight(px + o, py + o)];
	}

	/** Highest floor of the map, in world units. */
	maxHeight(): number {
		let max = 0;
		for (let y = 0; y < MAP_H; y++) {
			for (let x = 0; x < MAP_W; x++) { max = Math.max(max, this.height(x, y)); }
		}
		return max;
	}
}
