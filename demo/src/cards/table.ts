import type { LevelData } from 'phaser-diorama';
import { TILESIZE } from '../level';
import { ROOM_TILE } from './assets';
import { CARD_H, CARD_W, type Pose } from './entities';
import { LANES, type SideName } from './rules';

/**
 * The room and the layout of the table: where the lanes, piles and props are on the 2D
 * map, the level data, and the functions that turn a map position (from
 * `diorama.screenToWorld()`) into the thing that lies there.
 */

/** Height of the table top above the base floor, in world units. */
export const TABLE_H = 44;
/** Map x of the middle of the table, in pixels. */
export const CENTER_X = 256;
/** Distance between the centers of two lanes, in pixels. */
const LANE_PITCH = 43;
/** Map x of the center of each lane, from left to right. */
export const LANE_X = Array.from({ length: LANES }, (_, i) => CENTER_X + (i - (LANES - 1) / 2) * LANE_PITCH);
/** Map y of the three rows of the board: the Keeper's queue, his slots and the player's. */
export const ROW_Y = { queue: 160, keeper: 210, you: 264 } as const;
/** The rows of the board: both sides and the queue behind the Keeper's slots. */
export type Row = SideName | 'queue';
/** Map y of the Wardlights of each side and of the Glow gems of the player. */
export const EDGE_Y = { keeper: 134, you: 312, gems: 298 } as const;
/** Map positions of the things beside the board, in pixels. */
export const SPOT = {
	bell: { x: 150, y: 270 }, snuffer: { x: 150, y: 220 }, deck: { x: 364, y: 237 }, motes: { x: 364, y: 291 },
	keeperDeck: { x: 364, y: 162 }, candles: [{ x: 150, y: 158 }, { x: 364, y: 199 }], keeper: { x: CENTER_X, y: 98 }
} as const;
/** Everything on the table that can be pointed at beside the slots. */
export type SpotName = 'bell' | 'snuffer' | 'deck' | 'motes';

/**
 * Builds the level: a small room of 8 x 8 tiles with walls all around, a raised ceiling and
 * the table as a block of raised floor tiles (the `heights` layer) - 4 x 3 tiles in the
 * middle. There is one light color for the whole room; the mood comes from a low
 * `world.ambient` and the point lights.
 *
 * @returns The level data for `world.loadLevel()`.
 */
export function buildRoom(): LevelData {
	const N = 8;
	const grid = (value: (x: number, y: number) => number): number[][] =>
		Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => value(x, y)));
	const wall = (x: number, y: number): boolean => x === 0 || y === 0 || x === N - 1 || y === N - 1;
	const table = (x: number, y: number): boolean => x >= 2 && x <= 5 && y >= 2 && y <= 4;
	const tiles = { tilesize: TILESIZE, tilesetName: 'cards-tiles' };
	return {
		entities: [],
		layer: [
			// The floor tile of a raised tile is also drawn on its sides
			{ ...tiles, name: 'floor', data: grid((x, y) => (wall(x, y) ? 0 : table(x, y) ? ROOM_TILE.TABLE : ROOM_TILE.FLOOR)) },
			{ ...tiles, name: 'ceiling', data: grid((x, y) => (wall(x, y) ? 0 : ROOM_TILE.CEILING)) },
			{ ...tiles, name: 'walls', data: grid((x, y) => (wall(x, y) ? ROOM_TILE.WALL : 0)) },
			{ name: 'collision', tilesize: TILESIZE, data: grid((x, y) => (wall(x, y) ? 1 : 0)) },
			// Heights in world units (scale 1): the table, and a ceiling 2.5 tiles above the default
			{ name: 'heights', tilesize: TILESIZE, scale: 1, data: grid((x, y) => (table(x, y) ? TABLE_H : 0)) },
			{ name: 'ceilingHeights', tilesize: TILESIZE, scale: 1, data: grid((x, y) => (wall(x, y) ? 0 : 160)) },
			{ name: 'light', tilesize: TILESIZE, data: [], colors: grid(() => 0xa89aa0) }
		]
	};
}

/**
 * The pose of a card that lies face up in a slot of the board.
 *
 * @param row - The row of the slot.
 * @param lane - The lane of the slot.
 *
 * @returns The pose; queued cards are a little smaller.
 */
export function slotPose(row: Row, lane: number): Pose {
	return { x: LANE_X[lane], y: ROW_Y[row], h: TABLE_H + 0.5, pitch: -Math.PI / 2, roll: 0, s: row === 'queue' ? 0.8 : 1 };
}

/**
 * The pose of a card in a pile. There is no depth bias per entity in the plugin, so the
 * cards of a stack need real height offsets to not z-fight: half a unit each.
 *
 * @param spot - Map position of the pile.
 * @param index - Position in the pile, 0 = bottom.
 * @param uid - Unique number of the card; turns each card a little differently.
 *
 * @returns The pose.
 */
export function pilePose(spot: { x: number; y: number }, index: number, uid: number): Pose {
	return { x: spot.x, y: spot.y, h: TABLE_H + 0.5 + index * 0.5, pitch: -Math.PI / 2, roll: ((uid * 7) % 5 - 2) * 0.02, s: 1 };
}

/**
 * Finds the slot at a position on the table top.
 *
 * @param x - Map x, in pixels (from `screenToWorld()` at the height of the table).
 * @param y - Map y, in pixels.
 *
 * @returns The row and lane, or null if there is no slot there.
 */
export function slotAt(x: number, y: number): { row: Row; lane: number } | null {
	const lane = Math.floor((x - LANE_X[0]) / LANE_PITCH + 0.5);
	if (lane < 0 || lane >= LANES || Math.abs(x - LANE_X[lane]) > CARD_W / 2 + 3) { return null; }
	for (const row of ['you', 'keeper', 'queue'] as const) {
		if (Math.abs(y - ROW_Y[row]) <= CARD_H / 2 + 2) { return { row, lane }; }
	}
	return null;
}

/**
 * Finds the pile or prop at a map position.
 *
 * @param x - Map x, in pixels (from `screenToWorld()` a little above the table, as the
 * props stand upright).
 * @param y - Map y, in pixels.
 *
 * @returns The name of the spot, or null.
 */
export function spotAt(x: number, y: number): SpotName | null {
	for (const name of ['bell', 'snuffer'] as const) {
		if (Math.hypot(x - SPOT[name].x, y - SPOT[name].y) < 15) { return name; }
	}
	for (const name of ['deck', 'motes'] as const) {
		if (Math.abs(x - SPOT[name].x) < CARD_W / 2 + 2 && Math.abs(y - SPOT[name].y) < CARD_H / 2 + 2) { return name; }
	}
	return null;
}
