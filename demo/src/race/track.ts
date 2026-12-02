import { type LevelData, STAIRS } from 'phaser-diorama';
import { TILE } from '../assets';
import { buildLevel, type Rect, TILESIZE } from '../level';

/** Width of the map, in tiles. */
export const WIDTH = 30;
/** Height of the map, in tiles. */
export const HEIGHT = 21;

/**
 * Headings on the map, in radians, in the convention of the plugin's camera yaw: 0 looks
 * north (towards smaller map y) and the angle grows counter clockwise. The direction
 * vector of a heading `a` on the map is `(-sin(a), -cos(a))`.
 */
export const HEADING = { NORTH: 0, WEST: Math.PI / 2, SOUTH: Math.PI, EAST: -Math.PI / 2 } as const;

/**
 * The corners of the circuit's center line as tile positions [x, y], in driving order.
 * The track is closed: the last corner connects back to the first one. All segments are
 * axis aligned and at least 4 tiles apart, so there is always a barrier between them.
 */
const CORNERS: [number, number][] = [
	[3, 2], [19, 2], [19, 7], [26, 7], [26, 17], [3, 17], [3, 12], [8, 12], [8, 7], [3, 7]
];

/** A checkpoint: the tile on the center line it stands on and the heading it is passed in. */
export interface GateSpot {
	/** Tile x position. */
	x: number;
	/** Tile y position. */
	y: number;
	/** Driving direction at the gate, a `HEADING` value. */
	angle: number;
}

/** The checkpoints in driving order. The first one is the start/finish line. */
export const GATES: GateSpot[] = [
	{ x: 6, y: 2, angle: HEADING.EAST },
	{ x: 22, y: 7, angle: HEADING.EAST },
	{ x: 26, y: 12, angle: HEADING.SOUTH },
	{ x: 16, y: 17, angle: HEADING.WEST },
	{ x: 3, y: 14, angle: HEADING.NORTH }
];

/** Tile positions [x, y] of the boost pads. */
const PADS: [number, number][] = [[12, 2], [13, 2], [26, 10], [26, 11], [23, 17], [8, 10]];

/** Tile the kart starts on [x, y]: just behind the start/finish line, heading east. */
export const START: [number, number] = [8, 2];

/** Floor heights in steps of 16 world units: kerbs, outer wall and the top of the hill. */
const KERB = 2, WALL = 5, HILL = 3;

/** One straight piece of the center line. */
interface Segment {
	/** Map position of the start of the segment, in pixels. */
	x: number;
	/** Map position of the start of the segment, in pixels. */
	y: number;
	/** Unit direction of the segment on the map. */
	dx: number;
	/** Unit direction of the segment on the map. */
	dy: number;
	/** Distance from the first corner to the start of the segment, in pixels. */
	start: number;
	/** Length of the segment, in pixels. */
	length: number;
}

/** Everything the scene needs to know about the circuit. */
export interface Track {
	/** The level data for `world.loadLevel()`. */
	level: LevelData;
	/** `road[tileY][tileX]` is true for tiles of the track surface. */
	road: boolean[][];
	/** The boost pad tiles, as `tileY * WIDTH + tileX`. */
	pads: Set<number>;
	/** The straight pieces of the center line, in driving order. */
	segments: Segment[];
	/** Length of one lap along the center line, in pixels. */
	length: number;
}

/**
 * Builds the circuit: a ribbon of floor, three tiles wide, around the center line.
 *
 * Nothing on this map is a wall tile. Like in the arena demo, everything solid is
 * raised floor (`heights` layer): the chase camera looks down from above, where wall
 * blocks would be hollow. The kerbs are too high for the kart's `stepHeight`, so the
 * plugin's collision trace blocks them like walls. On the long straight the track
 * climbs a hill over three `stairs` tiles - a smooth ramp for the physics.
 *
 * @returns The level data together with the lookup tables of the track.
 */
export function buildTrack(): Track {
	const road = Array.from({ length: HEIGHT }, () => new Array<boolean>(WIDTH).fill(false));
	const segments: Segment[] = [];
	let length = 0;

	CORNERS.forEach(([x1, y1], i) => {
		const [x2, y2] = CORNERS[(i + 1) % CORNERS.length];
		const tiles = Math.abs(x2 - x1) + Math.abs(y2 - y1);
		const dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1);
		segments.push({
			x: (x1 + 0.5) * TILESIZE, y: (y1 + 0.5) * TILESIZE, dx, dy, start: length, length: tiles * TILESIZE
		});
		length += tiles * TILESIZE;
		// The road is the center line plus one tile to each side
		for (let n = 0; n <= tiles; n++) {
			for (let oy = -1; oy <= 1; oy++) {
				for (let ox = -1; ox <= 1; ox++) { road[y1 + dy * n + oy][x1 + dx * n + ox] = true; }
			}
		}
	});

	// Heights, as rectangles [x1, y1, x2, y2, steps]; later ones override earlier ones.
	// Kerbs everywhere, a higher wall around the map and along the hill.
	const heights: Rect[] = [
		[0, 0, WIDTH - 1, HEIGHT - 1, KERB],
		[0, 0, WIDTH - 1, 0, WALL], [0, HEIGHT - 1, WIDTH - 1, HEIGHT - 1, WALL],
		[0, 0, 0, HEIGHT - 1, WALL], [WIDTH - 1, 0, WIDTH - 1, HEIGHT - 1, WALL],
		[10, 15, 22, 15, WALL], [10, 19, 22, 19, WALL]
	];
	// '*' = floor that is open to the sky and lit; '.' = unlit floor
	const map = road.map((row, y) => row.map((isRoad, x) => {
		if (isRoad) { heights.push([x, y, x, y, 0]); }
		return isRoad ? '*' : '.';
	}).join(''));

	// The hill on the bottom straight (driven westwards). A stairs tile rises from its
	// own floor height to that of the tile it ascends to, so three of them in a row,
	// each one step higher, form one long ramp. Up from the east ...
	const stairs: [number, number, number][] = [];
	for (let y = 16; y <= 18; y++) {
		for (let i = 0; i < HILL; i++) {
			stairs.push([21 - i, y, STAIRS.WEST], [11 + i, y, STAIRS.EAST]);
		}
	}
	for (let i = 1; i < HILL; i++) { heights.push([21 - i, 16, 21 - i, 18, i], [11 + i, 16, 11 + i, 18, i]); }
	// ... across the plateau and down again to the west
	heights.push([14, 16, 18, 18, HILL]);

	const { level } = buildLevel({ map, floorHeights: heights, stairs, tileset: 'tiles-industrial', noCeiling: true });

	// The floor tile of a raised tile also covers its sides: hazard stripes for the
	// kerbs, pipes for the high walls. On the road: vents for the start line and the
	// plateau, and the (animated) warning light tile for the boost pads.
	const floor = level.layer.find(l => l.name === 'floor')!.data;
	const height = level.layer.find(l => l.name === 'heights')!.data;
	for (let y = 0; y < HEIGHT; y++) {
		for (let x = 0; x < WIDTH; x++) {
			if (!road[y][x]) { floor[y][x] = height[y][x] === WALL ? TILE.BRICK : TILE.MOSSY; }
			else if (height[y][x] === HILL || (x === GATES[0].x && y <= 3)) { floor[y][x] = TILE.GRATE; }
		}
	}
	for (const [x, y] of PADS) { floor[y][x] = TILE.RUNE; }

	return { level, road, pads: new Set(PADS.map(([x, y]) => y * WIDTH + x)), segments, length };
}

/**
 * Finds the map position of a point on the center line of the track.
 *
 * @param track - The track.
 * @param distance - Distance driven from the first corner, in pixels; wraps around
 * after each lap.
 * @param side - Offset to the right of the driving direction, in pixels (negative = left).
 * @param out - Receives the map position, in pixels.
 *
 * @returns `out`.
 */
export function trackPoint(
	track: Track, distance: number, side: number, out: { x: number; y: number }
): { x: number; y: number } {
	const d = ((distance % track.length) + track.length) % track.length;
	const s = track.segments.find(seg => d < seg.start + seg.length)!;
	// On the map (y points down) the right hand side of (dx, dy) is (-dy, dx)
	out.x = s.x + s.dx * (d - s.start) - s.dy * side;
	out.y = s.y + s.dy * (d - s.start) + s.dx * side;
	return out;
}
