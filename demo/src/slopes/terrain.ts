import { type LevelData, STAIRS } from 'phaser-diorama';
import { buildLevel, type Rect, TILESIZE } from '../level';
import { STILE } from './assets';

/** Shortcut: the terrain strings below are full of backslashes. */
const R = String.raw;

/**
 * The level, piece by piece. Every piece is three strings with one character per column:
 *
 * 1. the height of the ground, a base 36 digit in steps of 16 world units (0 = a pit).
 *    For a ramp or stairs tile it is the height of its LOW edge;
 * 2. the shape of the tile: `.` flat, `/` a ramp that rises to the east, `\` a ramp that
 *    rises to the west (it runs down for a hero who walks east), `>` and `<` classic
 *    stairs in the same two directions;
 * 3. what is in the column: P checkpoint (the first one is the start), g gem, G gem high
 *    in the air, ^ thorns, c crate, C two crates on top of each other, b boulder,
 *    m mossback, s spring, L lift, F goal.
 *
 * A ramp always rises to the floor height of the tile it points at, which is that tile's
 * own LOW edge if it is a ramp as well. That is what makes chains (`4567` with `////` is
 * one long slope) and valleys (`\/`) work - and why a sharp crest `/\` is not possible:
 * the two ramps would each have to rise to the low edge of the other. A crest needs one
 * flat tile at the top.
 */
const PIECES: [string, string, string][] = [
	['k44444', '......', '..P...'],                        // Start
	['4567888', '////...', 'gggg.g.'],                     // A gentle slope: 4 ramps, 1 step each
	['7654444', R`\\\\...`, 'gggg.^.'],                    // ...and down again
	['42224', R`.\./.`, '..g..'],                          // A dip to gather speed in
	['48444', R`/.\..`, '.G..P'],                          // Steep: a whole tile up, a crest, down
	['462266', R`/.\/..`, '..gg..'],                       // A V shaped valley
	['68AA866766', R`>/..\<..\.`, '...c......'],           // Stairs next to ramps, and a plain step
	['6366', R`.\..`, '...P'],                             // A ramp that ends at a wall
	['6789ABCCC', '//////...', 'g.g.g..bP'],               // The long climb, with a boulder on top
	['A86444444880', R`\\\\..../...`, 'g.g...C.....'],     // Roll down, through crates, over a pit
	['6544456544', R`.\\.//.\\.`, '...P..m...'],           // A hill with a mossback on patrol
	['466699', '/.....', '...L.P'],                        // The lift and its drawbridge ramp
	['9DD95555k', R`...\\....`, 's.g..g.F.']                // Spring up, two steep ramps down, goal
];

/** Ground height of every column of the play row, in steps (the low edge of ramps). */
export const GROUND = [...PIECES.map(p => p[0]).join('')].map(c => parseInt(c, 36));
/** The shape character of every column of the play row, see PIECES. */
export const SHAPES = PIECES.map(p => p[1]).join('');
/** The object character of every column of the play row, see PIECES. */
export const OBJECTS = PIECES.map(p => p[2]).join('');
/** Width of the level, in tiles. */
export const WIDTH = GROUND.length;
/** World units per height step: the `scale` of the height layers that `buildLevel` writes. */
export const STEP = 16;

/**
 * The rows of the map, north (far from the camera) to south. Only PLAY_ROW is played on;
 * the others are scenery that shows ramps in the two other directions.
 */
export const ROWS = 11;
/** Map row (tile y) of the strip the hero runs on. */
export const PLAY_ROW = 4;
/** Map y of the center of the play row, in pixels. */
export const PLAY_Y = (PLAY_ROW + 0.5) * TILESIZE;

/**
 * Converts the pieces into level data: the `heights` layer, the `ramps` layer (new: one
 * STAIRS direction per tile, the tile becomes a smooth slope up to the neighbour in that
 * direction) and the `stairs` layer (same values, drawn as steps).
 *
 * @returns The level, ready for `world.loadLevel()`.
 */
export function buildTerrain(): LevelData {
	const heights: Rect[] = [];
	// The ramps layer is a grid like every other layer: [tileY][tileX], 0 = no ramp
	const ramps = Array.from({ length: ROWS }, () => new Array<number>(WIDTH).fill(0));
	const stairs: [number, number, number][] = [];
	const tiles = Array.from({ length: ROWS }, (_, y) => new Array<number>(WIDTH).fill(
		y < 2 ? STILE.ROCK : y < PLAY_ROW ? STILE.HILL : y === PLAY_ROW ? STILE.MEADOW : STILE.WATER
	));
	/** Height of the rolling hills in row 2, in steps. */
	const hill = (x: number): number => Math.round(5 + 2.5 * Math.sin(x * 0.35) + 1.5 * Math.sin(x * 0.13 + 1) + x * 0.04);

	for (let x = 0; x < WIDTH; x++) {
		const ground = GROUND[x], shape = SHAPES[x];
		const set = (y: number, h: number, ramp = 0, tile = 0): void => {
			heights.push([x, y, x, y, h]);
			ramps[y][x] = ramp;
			if (tile) { tiles[y][x] = tile; }
		};

		// Row 0: far mountains, flat blocks
		const peak = Math.round(13 + 3 * Math.sin(x * 0.21 + 2) + x * 0.04);
		set(0, peak);
		// Row 1: scree that rises NORTH to the mountains; every fifth tile is a flat buttress
		set(1, hill(x) + 1, x % 5 ? STAIRS.NORTH : 0);
		// Row 2: rolling hills, parallel to the play row. Wherever the next hill tile is
		// higher this one becomes a ramp up to it, so the hills have no steps at all
		set(2, hill(x), hill(x + 1) > hill(x) ? STAIRS.EAST : hill(x - 1) > hill(x) ? STAIRS.WEST : 0);
		// Row 3: a ledge behind the terrain; some tiles rise SOUTH to the play row
		set(3, Math.max(ground - 2, 0), x % 6 === 3 ? STAIRS.SOUTH : 0);

		// The play row
		set(
			PLAY_ROW, ground, shape === '/' ? STAIRS.EAST : shape === '\\' ? STAIRS.WEST : 0,
			ground === 0 ? STILE.WATER : shape === '>' || shape === '<' ? STILE.PLANK : 0
		);
		if (shape === '>' || shape === '<') { stairs.push([x, PLAY_ROW, shape === '>' ? STAIRS.EAST : STAIRS.WEST]); }
		if (OBJECTS[x] === 'L') {
			tiles[PLAY_ROW][x] = STILE.LIFT;
			tiles[PLAY_ROW][x - 1] = STILE.PLANK;
		}

		// Rows 5-7: water, with beaches that rise NORTH to the play row and small sand
		// islands: a flat top in row 6 with a ramp on its north (SOUTH) and south (NORTH)
		const island = x % 16 === 10 || x % 16 === 11;
		if (x % 16 > 2 && x % 16 < 6 && ground > 0 && x < 80) { set(5, 0, STAIRS.NORTH, STILE.SAND); }
		else if (island) { set(5, 0, STAIRS.SOUTH, STILE.SAND); }
		if (island) {
			set(6, 2, 0, STILE.SAND);
			set(7, 0, STAIRS.NORTH, STILE.SAND);
		}
	}

	// `buildLevel` (shared by all examples) makes the tile, light and collision layers
	// from an ASCII map: every tile is floor, '*' tiles are lit by the sky
	const { level } = buildLevel({
		map: Array.from({ length: ROWS }, (_, y) => (y === 1 || y === PLAY_ROW || y === 6 ? '*' : '.').repeat(WIDTH)),
		floorHeights: heights, stairs, tileset: 'slopes-tiles', noCeiling: true,
		// The height map has a ceiling even if none is drawn: lift it out of the way
		ceilingHeights: [[0, 0, WIDTH - 1, ROWS - 1, 80]]
	});
	level.layer.find(l => l.name === 'floor')!.data = tiles;
	level.layer.push({ name: 'ramps', tilesize: TILESIZE, data: ramps });
	return level;
}
