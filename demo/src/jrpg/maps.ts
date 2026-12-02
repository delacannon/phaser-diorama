import { type LevelData, STAIRS } from 'phaser-diorama';
import { TILESIZE } from '../level';
import { JT } from './assets';
import type { Flag, MapId } from './data';

/**
 * The two maps of "Wisp Tale" as ASCII art, and the builder that turns them into level
 * data for `diorama.loadLevel()`. One character is one tile, north is at the top:
 *
 *   . ground        , path          p s paved stone   f flowers     ~ water (lower, blocked)
 *   = bridge planks h hedge         X # thicket / rock (raised blocks around the map)
 *   H W D house wall, with window, with door (wall blocks; the roof is an entity)
 *   ^ ramp that ascends to the north (see `ramps`)    l floor of the lair
 *   G R gates: raised floor that sinks when the story opens them
 *   F fountain   T P trees   L m lanterns (with a light)   c chest   S save crystal
 *   1 2 the pedestals of the ember shards   > < the way to the other map
 *   E M I K A B Z Q people: elder, shop, inn, kid, fisher, Tobb, Sel and the boss
 */
const VILLAGE = [
	'XXXXXXXXXXXXXXXXXXXXXXXXXX',
	'XssHWHssssssc.T..f.~~XXXXX',
	'XssHDHssssLss..f...~~XXXXX',
	'XsssssssEssss.....T~~XXXXX',
	'Xssssssssssss...f..~~XXXXX',
	'X.T...f^..T.....T..~~XXXXX',
	'X......^...HWH.....~~XXXXX',
	'X..,,,,,,,,HDH.T...~~XXXXX',
	'XHWH,pppppLpM......~~XXXXX',
	'XHDH,ppppppp,.....B~~XXXXX',
	'X.I.,pppFpSp,,,,,,,==G,,>X',
	'Xhh.,ppppppp,..T...~~XXXXX',
	'X..T,Lpppppp.......~~XXXXX',
	'X....,..K...f...T..~~XXXXX',
	'X.~~~,......T......~~XXXXX',
	'X~~~~.A.f.......f..~~XXXXX',
	'X.~~~~....T...T....~~XXXXX',
	'X..~~..f......c....~~XXXXX',
	'XXXXXXXXXXXXXXXXXXXXXXXXXX'
];

/** The wilds: the Gloamwood, with the lair of the boss behind the rune gate in the north. */
const WILDS = [
	'############################',
	'#########lllllll############',
	'#########lllQlll############',
	'#########lllllll############',
	'#########lllllll############',
	'#########lllllll############',
	'############R###############',
	'#c..1..##..m,S.m..###......#',
	'#......##...,.....###...2..#',
	'#..P........,......#.......#',
	'#...........,,,,,..........#',
	'#####.##........,.....P....#',
	'#####,##..P.....,,,,,...c..#',
	'#m...,..........,....#######',
	'<,,,,,........Z.,...m#~~~~~#',
	'#....,,,,,,,,,,,,....#~~~~~#',
	'#c.P.............P...~~~~~~#',
	'#.......P......P.....#~~~~~#',
	'############################'
];

/** Height of the upper terrace of the village above the plaza, in world units: one tile. */
const TERRACE = 64;
/** Height of a closed gate (both kinds), in world units. */
export const GATE_HEIGHT = 44;

/** What a map character stands for: a floor tile, an extra height and whether it blocks. */
interface Glyph { tile: number; h?: number; block?: boolean }

/** The characters that are terrain. All others are markers on the floor of their left neighbour. */
const GLYPHS: Record<string, Glyph> = {
	'.': { tile: JT.GRASS }, f: { tile: JT.FLOWERS }, ',': { tile: JT.PATH }, p: { tile: JT.STONE }, s: { tile: JT.STONE },
	'=': { tile: JT.PLANKS }, '^': { tile: JT.STONE }, l: { tile: JT.LAIR },
	'~': { tile: JT.WATER, h: -14, block: true }, h: { tile: JT.HEDGE, h: 24, block: true },
	X: { tile: JT.THICKET, h: 46, block: true }, '#': { tile: JT.ROCK, h: 50, block: true },
	G: { tile: JT.GATE, h: GATE_HEIGHT }, R: { tile: JT.RUNE, h: GATE_HEIGHT }, F: { tile: JT.BASIN_DARK, h: 12, block: true }
};
/** The house characters with the wall tile each one is drawn with. */
const WALLS: Record<string, number> = { H: JT.WALL, W: JT.WINDOW, D: JT.DOOR };
/** The people characters with the id of the person (see story.ts and sprites.ts). */
const PEOPLE: Record<string, string> = { E: 'elder', M: 'shop', I: 'inn', K: 'kid', A: 'fisher', B: 'tobb', Z: 'sel', Q: 'hush' };
/** The prop characters with the kind of thing they become. */
const PROPS: Record<string, Thing['kind']> = {
	T: 'tree', P: 'pine', L: 'lantern', m: 'mushroom', c: 'chest', S: 'crystal', F: 'fountain', 1: 'pedestal', 2: 'pedestal'
};

/** Something that stands on the map: the stage spawns an entity (and maybe a light) for it. */
export interface Thing {
	/** What it is. `house` is the roof over a block of wall tiles; `exit` leads to the other map. */
	kind: 'tree' | 'pine' | 'lantern' | 'mushroom' | 'chest' | 'crystal' | 'fountain' | 'pedestal' | 'npc' | 'house' | 'exit' | 'gate';
	/** Tile column (of the top left tile for a house). */
	x: number;
	/** Tile row. */
	y: number;
	/** Person id, chest id (`<map>-<n>`), pedestal number, or the map character for the rest. */
	id: string;
	/** Width in tiles; houses only. */
	w?: number;
	/** Depth in tiles; houses only. */
	d?: number;
}

/** A map that is ready to load. */
export interface GameMap {
	/** Which map. */
	id: MapId;
	/** Name shown on the HUD. */
	name: string;
	/** The map characters as `cells[y][x]`. */
	cells: string[];
	/** The level data for `diorama.loadLevel()`. */
	level: LevelData;
	/** Everything the scene has to spawn. */
	things: Thing[];
	/** [item id or `gold`, count] of each chest, in the order of the `c` characters. */
	chests: [string, number][];
	/** Where the hero appears when he comes from the other map: tile and facing. */
	entry: { x: number; y: number; facing: number };
}

/** The parts of a map that are not in its ASCII art. */
const DEFS: Record<MapId, Pick<GameMap, 'name' | 'chests' | 'entry'> & { rows: string[]; ground: number; path: number; water: number; light: number }> = {
	village: {
		name: 'Emberlee', rows: VILLAGE, ground: JT.GRASS, path: JT.PATH, water: JT.WATER, light: 0xffffff,
		chests: [['tonic', 2], ['gold', 25]], entry: { x: 23, y: 10, facing: 1 }
	},
	wilds: {
		name: 'The Gloamwood', rows: WILDS, ground: JT.MOSS, path: JT.TRAIL, water: JT.MURK, light: 0x7484b4,
		chests: [['feather', 1], ['pendant', 1], ['nectar', 2]], entry: { x: 1, y: 14, facing: 3 }
	}
};

/**
 * Tells whether a map character can never be walked on, whatever stands there: walls,
 * water, hedges, the blocks around the map, and the tiles of props. People and the
 * heights of gates and terraces are checked by the scene.
 *
 * @param ch - The map character.
 *
 * @returns True if the tile is blocked for good.
 */
export function isBlocked(ch: string): boolean {
	return !!GLYPHS[ch]?.block || ch in WALLS || ch in PROPS;
}

/**
 * Builds a map: the level data with its layers and the list of things on it.
 *
 * The level shows these plugin features:
 *  - `heights`: the terrace, the sunken water, hedges, the blocks around the map, gates
 *  - `ramps`: two chained ramp tiles lead up to the terrace of the village
 *  - `walls` + `collision`: the houses are wall blocks (door and window are wall tiles)
 *  - `ceilingHeights` without a `ceiling` layer: nothing is drawn, but walls are built
 *    from the floor up to the ceiling height of the tile they face, so this sets how
 *    tall the houses are (one tile above the plaza or the terrace they stand on)
 *  - a `light` layer made of colors, brighter around the lamps of the wilds
 *
 * @param id - Which map.
 * @param flags - The story flags: gates that were opened are built open, and the
 * fountain glows once the light is back.
 *
 * @returns The map.
 */
export function buildMap(id: MapId, flags: Partial<Record<Flag, boolean>>): GameMap {
	const def = DEFS[id];
	const rows = def.rows, width = rows[0].length;
	const things: Thing[] = [];
	const floor: number[][] = [], heights: number[][] = [], walls: number[][] = [], ramps: number[][] = [];
	const ceilings: number[][] = [];
	let chest = 0;

	rows.forEach((row, y) => {
		if (row.length !== width) { throw new Error(`jrpg: row ${y} of map ${id} has the wrong length`); }
		floor.push([]); heights.push([]); walls.push([]); ramps.push([]); ceilings.push([]);
		for (let x = 0; x < width; x++) {
			const ch = row[x];
			const glyph = GLYPHS[ch];
			// The terrace is the paved area in the north west of the village; the two ramp
			// tiles below it rise from 0 to 32 and from 32 to 64
			const base = id !== 'village' ? 0 : ch === '^' ? (y === 5 ? TERRACE / 2 : 0) : y <= 4 && x <= 12 ? TERRACE : 0;
			let tile: number = glyph?.tile ?? floor[y][x - 1] ?? def.ground;
			if (ch === '.' || ch === 'T' || ch === 'P' || ch === 'm') { tile = def.ground; }
			if (ch === ',') { tile = def.path; }
			if (ch === '~') { tile = def.water; }
			if (ch === 'F' && flags.lit) { tile = JT.BASIN; }
			const open = (ch === 'G' && flags.tobb) || (ch === 'R' && flags.lair);

			walls[y][x] = WALLS[ch] ?? 0;
			floor[y][x] = walls[y][x] ? 0 : tile;
			heights[y][x] = base + (open ? 0 : glyph?.h ?? 0);
			ceilings[y][x] = base;
			ramps[y][x] = ch === '^' ? STAIRS.NORTH : 0;

			if (ch === 'G' || ch === 'R') { things.push({ kind: 'gate', x, y, id: ch }); }
			else if (ch === '>' || ch === '<') { things.push({ kind: 'exit', x, y, id: ch }); }
			else if (PEOPLE[ch]) { things.push({ kind: 'npc', x, y, id: PEOPLE[ch] }); }
			else if (ch === 'c') { things.push({ kind: 'chest', x, y, id: `${id}-${chest++}` }); }
			else if (PROPS[ch]) { things.push({ kind: PROPS[ch], x, y, id: ch }); }
			// The top left tile of a block of wall tiles: one house, one roof
			else if (WALLS[ch] && !WALLS[row[x - 1]] && !WALLS[rows[y - 1][x]]) {
				let w = 1, d = 1;
				while (WALLS[row[x + w]]) { w++; }
				while (WALLS[rows[y + d][x]]) { d++; }
				things.push({ kind: 'house', x, y, id: ch, w, d });
			}
		}
	});

	// Bake the glow of the lamps into the light layer: the color of a tile goes from the
	// dim color of the map to a bright one next to a lamp (walls do not block it)
	const lamps = things.filter(t => t.kind === 'mushroom' || t.kind === 'crystal' || t.kind === 'lantern');
	const colors = rows.map((row, y) => [...row].map((_, x) => {
		let glow = 0;
		for (const lamp of lamps) { glow = Math.max(glow, 1 - Math.hypot(lamp.x - x, lamp.y - y) / 4.5); }
		const mix = (shift: number): number => {
			const from = (def.light >> shift) & 255;
			return Math.round(from + (255 - from) * glow * 0.8);
		};
		return (mix(16) << 16) | (mix(8) << 8) | mix(0);
	}));

	const base = { tilesize: TILESIZE, tilesetName: 'jrpg-tiles' };
	const level: LevelData = {
		entities: [],
		layer: [
			{ ...base, name: 'floor', data: floor },
			{ ...base, name: 'walls', data: walls },
			{ name: 'collision', tilesize: TILESIZE, data: walls.map(row => row.map(t => (t ? 1 : 0))) },
			{ name: 'light', tilesize: TILESIZE, data: [], colors },
			// Heights are given in world units (scale 1)
			{ name: 'heights', tilesize: TILESIZE, scale: 1, data: heights },
			// Offsets from the default ceiling (one tile above the base floor): the height
			// of the ground keeps the ceiling, and so the house walls, one tile above it
			{ name: 'ceilingHeights', tilesize: TILESIZE, scale: 1, data: ceilings },
			{ name: 'ramps', tilesize: TILESIZE, data: ramps }
		]
	};
	return { id, name: def.name, cells: rows, level, things, chests: def.chests, entry: def.entry };
}
