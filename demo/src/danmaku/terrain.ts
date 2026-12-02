import type { LevelData } from 'phaser-diorama';
import { TILESIZE } from '../level';
import { DTILE } from './assets';
import { createRng, MAP_W } from './shared';

// The landscape below the playfield: a long canyon that runs up the map (towards
// smaller y), generated from a seed. It is pure backdrop - nothing collides with it -
// but it is real level geometry, so it shows true parallax under the flat playfield.

/** Length of the map, in tiles. The camera starts at the bottom and flies up. */
export const MAP_ROWS = 236;
/**
 * Length of the section at the top of the map that repeats, in tiles. Rows above
 * `LOOP_FROM` are copies of the rows `LOOP_ROWS` further down, so the camera can be
 * set back by this many tiles without any visible change: an endless canyon for the
 * boss fight.
 */
export const LOOP_ROWS = 40;
/** Rows with a smaller number than this are copies, see `LOOP_ROWS`. */
const LOOP_FROM = 28;
/**
 * The row at which the camera is set back by `LOOP_ROWS`. Far enough from row 0 that
 * the end of the map stays out of sight, and far enough from `LOOP_FROM` that all rows
 * in view are copies.
 */
export const LOOP_AT = 21;
/** World units per height step of the `heights` layer. */
const STEP = 16;

/**
 * Generates the level: a `floor` layer with the `danmaku-tiles` tileset, a `heights`
 * layer that forms the canyon walls, river bed, pits, towers and bridges, and a
 * `light` layer of colors that makes high ground brighter than low ground. There are
 * no wall tiles and no ceiling; the plugin builds the cliff faces between different
 * floor heights itself and textures them with the tile of the higher floor.
 *
 * The same seed always gives the same landscape.
 *
 * @param seed - Seed for the random number generator.
 *
 * @returns Level data for `world.loadLevel()`.
 */
export function createTerrain(seed: number): LevelData {
	const rnd = createRng(seed);
	const floor: number[][] = [], heights: number[][] = [], colors: number[][] = [];
	// The phase of a wave that has a whole number of periods per LOOP_ROWS: everything
	// built from it repeats seamlessly in the looped section
	const wave = (row: number, periods: number, shift = 0): number =>
		Math.sin((row / LOOP_ROWS) * Math.PI * 2 * periods + shift);

	for (let y = 0; y < MAP_ROWS; y++) {
		const tiles = new Array<number>(MAP_W).fill(DTILE.MOSS);
		const h = new Array<number>(MAP_W).fill(2);
		// The canyon walls come in from both sides; the river meanders between them
		const left = Math.round(7 + wave(y, 1) * 1.6 + wave(y, 3, 1) * 0.8);
		const right = Math.round(MAP_W - 8 + wave(y, 2, 2) * 1.6 + wave(y, 5) * 0.7);
		const river = Math.round(MAP_W / 2 + wave(y, 1, 4) * 3 + wave(y, 2, 1) * 1.2);

		for (let x = 0; x < MAP_W; x++) {
			// Tiles outside the canyon rise in terraces: the further out, the higher
			const out = Math.max(left - x, x - right);
			if (out > 0) {
				tiles[x] = DTILE.ROCK;
				h[x] = Math.min(4 + out * 2, 9);
			}
			// The river: 3 tiles of water, one step below its sandy banks
			else if (Math.abs(x - river) <= 1) { tiles[x] = DTILE.WATER; h[x] = 0; }
			else if (Math.abs(x - river) === 2) { tiles[x] = DTILE.SAND; h[x] = 1; }
		}
		floor.push(tiles);
		heights.push(h);
	}

	// Landmarks, from the bottom of the map up: one every 5 rows. The looped section
	// (and the rows right behind the start) get none here
	for (let y = MAP_ROWS - 8; y >= LOOP_FROM; y -= 5) {
		const kind = rnd();
		// A random column inside the canyon, at least 2 tiles from the map edge walls
		const x = 9 + Math.floor(rnd() * (MAP_W - 19));
		if (kind < 0.2) {
			// A bridge: two rows of planks from wall to wall, with a parapet tower at
			// each end. (There are no rooms over rooms, so it is a solid dam.)
			for (let bx = 0; bx < MAP_W; bx++) {
				for (const by of [y, y + 1]) {
					if (floor[by][bx] !== DTILE.ROCK) { floor[by][bx] = DTILE.PLANK; heights[by][bx] = 4; }
					else if (bx > 0 && bx < MAP_W - 1 && (floor[by][bx - 1] !== DTILE.ROCK || floor[by][bx + 1] !== DTILE.ROCK)) {
						floor[by][bx] = DTILE.TOWER; heights[by][bx] = 8;
					}
				}
			}
		}
		else if (kind < 0.45) {
			// A pit of 2 x 2 tiles, where there is no water
			for (const [px, py] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) {
				if (floor[py][px] === DTILE.MOSS) { floor[py][px] = DTILE.PIT; heights[py][px] = 0; }
			}
		}
		else {
			// A tower: 6 to 9 steps high, sometimes 2 tiles wide. The highest ones end
			// just below the playfield
			const top = 6 + Math.floor(rnd() * 4);
			for (let tx = x; tx <= x + (rnd() < 0.4 ? 1 : 0); tx++) {
				if (floor[y][tx] !== DTILE.ROCK) { floor[y][tx] = DTILE.TOWER; heights[y][tx] = top; }
			}
		}
	}

	// The looped section: every row above LOOP_FROM is the row LOOP_ROWS below it
	for (let y = LOOP_FROM - 1; y >= 0; y--) {
		floor[y] = floor[y + LOOP_ROWS].slice();
		heights[y] = heights[y + LOOP_ROWS].slice();
	}

	// Light: a color per tile. Higher ground is brighter, which makes the relief
	// readable from above; water and tower tops keep their full color. The blue cast
	// of dusk keeps the landscape apart from the bright bullets above it
	for (let y = 0; y < MAP_ROWS; y++) {
		colors.push(floor[y].map((tile, x) => {
			const v = tile === DTILE.WATER || tile === DTILE.TOWER ? 0.9 : 0.5 + heights[y][x] * 0.05;
			const c = (f: number): number => Math.min(255, Math.round(v * f * 255));
			return (c(0.8) << 16) | (c(0.85) << 8) | c(1);
		}));
	}

	return {
		entities: [],
		layer: [
			{ name: 'floor', tilesize: TILESIZE, tilesetName: 'danmaku-tiles', data: floor },
			// A light layer given as colors (0xRRGGBB per tile) needs no tileset
			{ name: 'light', tilesize: TILESIZE, data: [], colors },
			// Floor heights in steps; the plugin multiplies them by `scale`
			{ name: 'heights', tilesize: TILESIZE, scale: STEP, data: heights }
		]
	};
}
