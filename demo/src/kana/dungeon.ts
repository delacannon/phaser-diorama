import type { LevelData } from 'phaser-diorama';
import { LIGHT_LEVELS } from '../assets';
import { TILESIZE } from '../level';
import { type MonsterKind, SLOT, TEX, THEME_MONSTERS, THEMES, tileOf } from './assets';

/** The 4 directions on the tile grid: north, east, south, west (clockwise). */
export const DIRS = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }] as const;

/** A tile position. */
export interface Cell {
	x: number;
	y: number;
}

/** A monster to spawn. */
export interface MonsterSpawn extends Cell {
	kind: MonsterKind;
	/** True for the guardian in front of the exit. */
	guardian: boolean;
}

/** A generated floor of the dungeon. */
export interface Dungeon {
	/** Width and height of the grid, in tiles. */
	width: number;
	height: number;
	/** `solid[y][x]` is true for walls. */
	solid: boolean[][];
	/** Where the player starts, and which way they look (index into DIRS). */
	start: Cell;
	facing: number;
	/** The exit door's tile, and the direction it is entered from (index into DIRS). */
	exit: Cell;
	exitDir: number;
	/** Monsters, chests and the theme. */
	monsters: MonsterSpawn[];
	chests: Cell[];
	theme: number;
	/** The level data for `world.loadLevel()`; it has no entities. */
	level: LevelData;
}

/** Seeded random numbers (mulberry32). */
function createRandom(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), a | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Steps from every open tile to a target (breadth first search). -1 = wall or unreachable.
 *
 * @param solid - The wall grid.
 * @param tx - Target column.
 * @param ty - Target row.
 *
 * @returns `steps[y][x]`.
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

/** The monster kinds that can appear on a floor: the theme's yokai, more of them deeper down. */
function kindsFor(floor: number, theme: number): MonsterKind[] {
	const pool = THEME_MONSTERS[theme];
	return pool.slice(0, Math.min(pool.length, 2 + Math.floor(floor / 3)));
}

/**
 * Generates one floor: a maze of corridors (recursive backtracker) with a few loops and
 * rooms, the exit door at the dead end farthest from the start, a guardian in front of
 * it, monsters spread out along the way, chests in dead ends and lanterns that light the
 * level through the light map.
 *
 * @param floor - Floor number, from 1. Bigger floors are bigger mazes with more monsters.
 * @param seed - Random seed.
 *
 * @returns The floor.
 */
export function generateDungeon(floor: number, seed: number): Dungeon {
	const random = createRandom(seed);
	const pick = (n: number): number => Math.floor(random() * n);
	const theme = (floor - 1) % THEMES.length;
	const cellsX = Math.min(4 + Math.ceil(floor / 2), 9);
	const cellsY = Math.min(5 + Math.ceil(floor / 2), 10);
	const width = cellsX * 2 + 1, height = cellsY * 2 + 1;
	const solid = Array.from({ length: height }, () => new Array<boolean>(width).fill(true));

	// Perfect maze over the odd tiles
	const stack: Cell[] = [{ x: 1, y: 1 + 2 * pick(cellsY) }];
	solid[stack[0].y][stack[0].x] = false;
	while (stack.length) {
		const c = stack[stack.length - 1];
		const next = DIRS.filter(d => {
			const x = c.x + d.x * 2, y = c.y + d.y * 2;
			return x > 0 && y > 0 && x < width - 1 && y < height - 1 && solid[y][x];
		});
		if (!next.length) { stack.pop(); continue; }
		const d = next[pick(next.length)];
		solid[c.y + d.y][c.x + d.x] = false;
		solid[c.y + d.y * 2][c.x + d.x * 2] = false;
		stack.push({ x: c.x + d.x * 2, y: c.y + d.y * 2 });
	}
	// Loops and one room, so it is not just corridors
	const loops = 2 + Math.floor(floor / 2);
	for (let n = 0, tries = 0; n < loops && tries < 200; tries++) {
		const x = 1 + pick(width - 2), y = 1 + pick(height - 2);
		if ((x + y) % 2 === 1 && solid[y][x]) { solid[y][x] = false; n++; }
	}
	if (cellsX > 3 && cellsY > 3) {
		const rx = 1 + 2 * (1 + pick(cellsX - 3)), ry = 1 + 2 * (1 + pick(cellsY - 3));
		for (let y = ry; y <= ry + 2; y++) { for (let x = rx; x <= rx + 2; x++) { solid[y][x] = false; } }
	}

	// Every odd tile is a cell of the maze, so this is always open
	const start = { x: 1, y: 1 + 2 * Math.floor(cellsY / 2) };

	// Dead ends (cells with one open side), sorted by distance from the start
	const fromStart = flood(solid, start.x, start.y);
	const deadEnds: Cell[] = [];
	for (let y = 1; y < height; y += 2) {
		for (let x = 1; x < width; x += 2) {
			if (solid[y][x] || (x === start.x && y === start.y)) { continue; }
			const open = DIRS.filter(d => !solid[y + d.y][x + d.x]).length;
			if (open === 1 && fromStart[y][x] > 0) { deadEnds.push({ x, y }); }
		}
	}
	deadEnds.sort((a, b) => fromStart[b.y][b.x] - fromStart[a.y][a.x]);
	// The exit: the farthest dead end (or the farthest tile if there is none)
	let exit = deadEnds.shift();
	if (!exit) {
		exit = { x: start.x, y: start.y };
		for (let y = 0; y < height; y++) { for (let x = 0; x < width; x++) { if (fromStart[y][x] > fromStart[exit.y][exit.x]) { exit = { x, y }; } } }
	}
	// Direction into the exit: from its one open neighbour
	const fromExit = flood(solid, exit.x, exit.y);
	const before = DIRS.map((d, i) => ({ i, x: exit.x - d.x, y: exit.y - d.y }))
		.filter(c => !solid[c.y][c.x])
		.sort((a, b) => fromStart[a.y][a.x] - fromStart[b.y][b.x])[0];
	const exitDir = before.i;

	const taken = new Set<string>([`${start.x},${start.y}`, `${exit.x},${exit.y}`]);
	const take = (c: Cell): Cell => { taken.add(`${c.x},${c.y}`); return c; };
	const free = (c: Cell): boolean => !solid[c.y][c.x] && !taken.has(`${c.x},${c.y}`);

	// The guardian stands right in front of the door
	const monsters: MonsterSpawn[] = [{ ...take({ x: before.x, y: before.y }), kind: 'oni', guardian: true }];

	// Chests: in the remaining dead ends
	const chestCount = Math.min(deadEnds.length, 2 + Math.floor(floor / 2));
	const chests: Cell[] = [];
	for (let i = 0; i < chestCount; i++) { chests.push(take(deadEnds.splice(pick(deadEnds.length), 1)[0])); }

	// Monsters: on open tiles at least 4 steps from the start and not next to each other
	const kinds = kindsFor(floor, theme);
	const count = Math.min(5 + Math.round(floor * 1.5), 18);
	const open: Cell[] = [];
	for (let y = 1; y < height - 1; y++) {
		for (let x = 1; x < width - 1; x++) {
			if (free({ x, y }) && fromStart[y][x] >= 4 && fromExit[y][x] > 2) { open.push({ x, y }); }
		}
	}
	for (let i = 0; i < count && open.length; i++) {
		const c = open.splice(pick(open.length), 1)[0];
		if (monsters.some(m => Math.abs(m.x - c.x) + Math.abs(m.y - c.y) < 3)) { i--; continue; }
		// Later kinds are rarer: bias towards the start of the list
		const kind = kinds[Math.min(kinds.length - 1, Math.floor(Math.pow(random(), 0.8) * kinds.length))];
		monsters.push({ ...take(c), kind, guardian: false });
	}

	// The facing at the start: towards an open side
	const facing = Math.max(0, DIRS.findIndex(d => !solid[start.y + d.y][start.x + d.x]));

	// Walls: plain, a variant, decorated lanterns (these light the light map) and scrolls
	const wallTile: number[][] = solid.map(row => row.map(() => 0));
	const lamps: (Cell & { color: number })[] = [];
	const t = THEMES[theme];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!solid[y][x]) { continue; }
			const facesOpen = DIRS.some(d => solid[y + d.y]?.[x + d.x] === false);
			const r = random();
			let slot: number = r < 0.25 ? SLOT.WALL2 : SLOT.WALL;
			if (facesOpen && r > 0.9) {
				slot = SLOT.WALL_DECO;
				lamps.push({ x, y, color: t.lamps[pick(t.lamps.length)] });
			}
			else if (facesOpen && r > 0.85) { slot = SLOT.WALL_SPECIAL; }
			wallTile[y][x] = tileOf(theme, slot);
		}
	}
	// The exit and the start glow
	const glows = [
		...lamps.map(l => ({ x: l.x, y: l.y, color: l.color, radius: 2.6, strength: 0.75 })),
		{ x: start.x, y: start.y, color: 0xfff0d0, radius: 2.5, strength: 0.6 },
		{ x: exit.x, y: exit.y, color: 0x80e0ff, radius: 3.5, strength: 1 }
	];

	const floorL: number[][] = [], ceiling: number[][] = [], walls: number[][] = [];
	const collision: number[][] = [], light: number[][] = [], colors: number[][] = [];
	for (let y = 0; y < height; y++) {
		floorL.push([]); ceiling.push([]); walls.push([]); collision.push([]); light.push([]); colors.push([]);
		for (let x = 0; x < width; x++) {
			const wall = solid[y][x];
			const special = (x === exit.x && y === exit.y) || (x === start.x && y === start.y);
			floorL[y][x] = wall ? 0 : tileOf(theme, special ? SLOT.FLOOR_DECO : random() < 0.3 ? SLOT.FLOOR2 : SLOT.FLOOR);
			ceiling[y][x] = wall ? 0 : tileOf(theme, SLOT.CEILING);
			walls[y][x] = wall ? wallTile[y][x] : 0;
			collision[y][x] = wall ? 1 : 0;
			// Brightness level from the nearest glow, base level 1 (darkest)
			let best = 0, color = 0x9090a0;
			for (const g of glows) {
				const v = g.strength * (1 - Math.hypot(g.x - x, g.y - y) / g.radius);
				if (v > best) { best = v; color = g.color; }
			}
			light[y][x] = Math.round(Math.min(1, best) * (LIGHT_LEVELS - 1)) + 1;
			colors[y][x] = color;
		}
	}

	const base = { tilesize: TILESIZE, tilesetName: TEX.TILES };
	const level: LevelData = {
		entities: [],
		layer: [
			{ ...base, name: 'floor', data: floorL },
			{ ...base, name: 'ceiling', data: ceiling },
			{ ...base, name: 'walls', data: walls },
			{ name: 'light', tilesize: TILESIZE, tilesetName: 'lights', data: light },
			{ name: 'light-colors', tilesize: TILESIZE, data: [], colors },
			{ name: 'collision', tilesize: TILESIZE, data: collision }
		]
	};
	return { width, height, solid, start, facing, exit, exitDir, monsters, chests, theme, level };
}
