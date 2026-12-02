import type { LevelData } from 'phaser-diorama';
import { LIGHT_LEVELS, TILE } from '../assets';
import { TILESIZE } from '../level';

/** Number of maze cells from west to east. A cell is one floor tile; walls sit between cells. */
const CELLS_X = 9;
/** Number of maze cells from north to south. */
const CELLS_Y = 7;
/** How many extra walls are knocked out of the perfect maze, so that it has loops to flee through. */
const LOOPS = 7;
/** How many rooms of 3x3 tiles are cut into the maze. */
const ROOMS = 2;
/** How many oil flasks are placed. */
const FLASKS = 6;
/** The 4 directions on the tile grid: north, east, south, west. */
export const DIRS = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }] as const;

/** A tile position: column and row on the tile grid. */
export interface Cell {
	/** Tile column. */
	x: number;
	/** Tile row. */
	y: number;
}

/** A generated maze: the grid for the game logic and the level data for the plugin. */
export interface Maze {
	/** The seed the maze was generated from. */
	seed: number;
	/** Width of the tile grid, in tiles. */
	width: number;
	/** Height of the tile grid, in tiles. */
	height: number;
	/** `solid[y][x]` is true for wall tiles. The scene opens the gate tile in it at runtime. */
	solid: boolean[][];
	/** The tile the player starts on, in the west column of the maze. */
	start: Cell;
	/** View angle at the start (0 = north, counter clockwise), facing the first open passage. */
	startAngle: number;
	/** The tiles of the 3 keys. */
	keys: Cell[];
	/** The tiles of the oil flasks. */
	flasks: Cell[];
	/** The tile the stalker starts on, far away from the player. */
	stalker: Cell;
	/** The sealed wall tile in the east wall that `world.carve()` opens. */
	gate: Cell;
	/** The tile of the exit chamber behind the gate; reaching it wins the game. */
	exit: Cell;
	/** The level in the layer format of `diorama.loadLevel()`. Has no entities; the scene spawns them. */
	level: LevelData;
}

/**
 * Creates a seeded pseudo random number generator (mulberry32), so that the same seed
 * always gives the same maze.
 *
 * @param seed - Any integer.
 *
 * @returns A function that returns the next random number, 0 <= n < 1.
 */
export function createRandom(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), a | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Breadth first search over the open tiles: the number of steps from every tile to a
 * target tile. Walking "downhill" on the result is the shortest path to the target -
 * the stalker follows it like a trail of breadcrumbs.
 *
 * @param solid - The wall grid, see `Maze.solid`.
 * @param tx - Tile column of the target.
 * @param ty - Tile row of the target.
 *
 * @returns `steps[y][x]`: steps to the target, 0 on the target itself, -1 for walls and
 * for tiles the target can not be reached from.
 */
export function flood(solid: boolean[][], tx: number, ty: number): number[][] {
	const steps = solid.map(row => row.map(() => -1));
	if (solid[ty]?.[tx] !== false) { return steps; }
	steps[ty][tx] = 0;
	const queue: Cell[] = [{ x: tx, y: ty }];
	for (let i = 0; i < queue.length; i++) {
		const c = queue[i];
		for (const d of DIRS) {
			const x = c.x + d.x, y = c.y + d.y;
			if (solid[y]?.[x] === false && steps[y][x] < 0) {
				steps[y][x] = steps[c.y][c.x] + 1;
				queue.push({ x, y });
			}
		}
	}
	return steps;
}

/**
 * Generates a maze and builds the level data for it in code - no ASCII map, no editor.
 *
 * The maze is a grid of cells (the tiles with odd coordinates) that a recursive
 * backtracker connects into a perfect maze. A few walls are knocked out afterwards to
 * get loops, and two small rooms are cut into it. The exit chamber lies outside of the
 * maze, behind a sealed gate tile in the east wall.
 *
 * @param seed - Seed of the random number generator; the same seed gives the same maze.
 *
 * @returns The maze grid, the positions of everything in it and the level data.
 */
export function generateMaze(seed: number): Maze {
	const random = createRandom(seed);
	const pick = (n: number): number => Math.floor(random() * n);
	// Cells are at odd tile coordinates; two more columns in the east for the gate's
	// wall (already there) and the exit chamber with its own outer wall
	const width = CELLS_X * 2 + 3, height = CELLS_Y * 2 + 1;
	const solid = Array.from({ length: height }, () => new Array<boolean>(width).fill(true));

	// Recursive backtracker with an explicit stack: walk to a random cell that was not
	// visited yet and open the wall tile in between; step back at dead ends
	const stack: Cell[] = [{ x: 1 + 2 * pick(CELLS_X), y: 1 + 2 * pick(CELLS_Y) }];
	solid[stack[0].y][stack[0].x] = false;
	while (stack.length) {
		const c = stack[stack.length - 1];
		const next = DIRS.filter(d => {
			const x = c.x + d.x * 2, y = c.y + d.y * 2;
			return x > 0 && y > 0 && x < CELLS_X * 2 && y < height - 1 && solid[y][x];
		});
		if (!next.length) { stack.pop(); continue; }
		const d = next[pick(next.length)];
		solid[c.y + d.y][c.x + d.x] = false;
		solid[c.y + d.y * 2][c.x + d.x * 2] = false;
		stack.push({ x: c.x + d.x * 2, y: c.y + d.y * 2 });
	}

	// Loops: open walls between two cells (one coordinate odd, the other even)
	for (let n = 0, tries = 0; n < LOOPS && tries < 200; tries++) {
		const x = 1 + pick(CELLS_X * 2 - 1), y = 1 + pick(height - 2);
		if ((x + y) % 2 === 1 && solid[y][x]) { solid[y][x] = false; n++; }
	}
	// Rooms: 2x2 cells with everything between them opened
	for (let n = 0; n < ROOMS; n++) {
		const rx = 1 + 2 * pick(CELLS_X - 1), ry = 1 + 2 * pick(CELLS_Y - 1);
		for (let y = ry; y <= ry + 2; y++) {
			for (let x = rx; x <= rx + 2; x++) { solid[y][x] = false; }
		}
	}

	const start = { x: 1, y: 1 + 2 * pick(CELLS_Y) };
	const gate = { x: CELLS_X * 2, y: 1 + 2 * pick(CELLS_Y) };
	const exit = { x: gate.x + 1, y: gate.y };
	const open = DIRS.findIndex(d => !solid[start.y + d.y][start.x + d.x]);

	// Spread the keys: each one goes to the cell that is farthest (in steps through the
	// maze) from the start and from the keys placed before it
	const cells: Cell[] = [];
	for (let y = 1; y < height; y += 2) {
		for (let x = 1; x < CELLS_X * 2; x += 2) { cells.push({ x, y }); }
	}
	const nearest = flood(solid, start.x, start.y);
	const keys: Cell[] = [];
	const take = (): Cell => {
		let best = 0;
		cells.forEach((c, i) => { if (nearest[c.y][c.x] > nearest[cells[best].y][cells[best].x]) { best = i; } });
		const cell = cells.splice(best, 1)[0];
		const steps = flood(solid, cell.x, cell.y);
		for (const c of cells) { nearest[c.y][c.x] = Math.min(nearest[c.y][c.x], steps[c.y][c.x]); }
		return cell;
	};
	for (let i = 0; i < 3; i++) { keys.push(take()); }
	// The stalker also starts as far from the player and the keys as possible
	const stalker = take();
	cells.splice(cells.findIndex(c => c.x === start.x && c.y === start.y), 1);
	const flasks = Array.from({ length: FLASKS }, () => cells.splice(pick(cells.length), 1)[0]);

	// The exit chamber is open but walled in until the gate is carved
	solid[exit.y][exit.x] = false;

	// The few lit places: faint glows that help to find the way in the dark
	const glows = [
		{ x: start.x, y: start.y, color: 0xffb070, radius: 2.5, strength: 0.5 },
		{ x: gate.x - 1, y: gate.y, color: 0x60e0ff, radius: 3, strength: 0.8 },
		{ x: exit.x, y: exit.y, color: 0x9ff0ff, radius: 1.5, strength: 1 }
	];

	// Build the layers, one row of tile numbers per map row (1-based, 0 = no tile)
	const floor: number[][] = [], ceiling: number[][] = [], walls: number[][] = [];
	const collision: number[][] = [], light: number[][] = [], colors: number[][] = [];
	for (let y = 0; y < height; y++) {
		floor.push([]); ceiling.push([]); walls.push([]); collision.push([]); light.push([]); colors.push([]);
		for (let x = 0; x < width; x++) {
			const wall = solid[y][x];
			const isExit = x === exit.x && y === exit.y, isGate = x === gate.x && y === gate.y;
			floor[y][x] = wall ? 0 : isExit ? TILE.GRATE : TILE.FLOOR;
			ceiling[y][x] = wall ? 0 : TILE.CEILING;
			// The gate is the animated rune panel, some of the brick is overgrown
			walls[y][x] = isGate ? TILE.RUNE : !wall ? 0 : random() < 0.18 ? TILE.MOSSY : TILE.BRICK;
			collision[y][x] = wall ? 1 : 0;

			// 'light' holds a brightness level (a tile of the 'lights' palette texture),
			// 'light-colors' a tint; the plugin multiplies the two. Level 1 is the darkest.
			let best = 0, color = 0x8090c0;
			for (const g of glows) {
				const v = g.strength * (1 - Math.hypot(g.x - x, g.y - y) / g.radius);
				if (v > best) { best = v; color = g.color; }
			}
			light[y][x] = Math.round(best * (LIGHT_LEVELS - 1)) + 1;
			colors[y][x] = color;
		}
	}

	const base = { tilesize: TILESIZE, tilesetName: 'tiles' };
	const level: LevelData = {
		entities: [],
		layer: [
			{ ...base, name: 'floor', data: floor },
			{ ...base, name: 'ceiling', data: ceiling },
			{ ...base, name: 'walls', data: walls },
			{ name: 'light', tilesize: TILESIZE, tilesetName: 'lights', data: light },
			{ name: 'light-colors', tilesize: TILESIZE, data: [], colors },
			{ name: 'collision', tilesize: TILESIZE, data: collision }
		]
	};
	// Angle 0 looks north and angles turn counter clockwise, DIRS turns clockwise
	return { seed, width, height, solid, start, startAngle: -open * Math.PI / 2, keys, flasks, stalker, gate, exit, level };
}
