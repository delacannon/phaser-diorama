import type { Color } from '../renderer/Quad.js';

/**
 * Values of the `stairs` layer (and of `HeightMapOptions.stairs`): the direction in
 * which the stairs of a tile ascend. `NONE` (0) marks a tile without stairs. NORTH is
 * towards smaller map y, EAST towards larger map x, SOUTH towards larger map y and
 * WEST towards smaller map x.
 *
 * @since 1.0.0
 */
export const STAIRS = { NONE: 0, NORTH: 1, EAST: 2, SOUTH: 3, WEST: 4 } as const;

/**
 * Tile offsets per STAIRS direction, indexed by the STAIRS value: the step, in tiles,
 * from a tile to its neighbour in that direction. Index 0 (`STAIRS.NONE`) is the zero
 * offset, indices 1 to 4 are the four neighbours (north, east, south, west).
 *
 * @since 1.0.0
 * @internal
 */
export const DIRS = [
	{ x: 0, y: 0 },
	{ x: 0, y: -1 },
	{ x: 1, y: 0 },
	{ x: 0, y: 1 },
	{ x: -1, y: 0 }
] as const;

/**
 * Height differences, in world units, below this are ignored when the height map and
 * the height geometry compare floor and ceiling heights.
 *
 * @since 1.0.0
 * @internal
 */
export const EPS = 0.01;
/**
 * Opaque white (r, g, b = 1): the tint used for height geometry when the level has no
 * light map, which leaves the texture colors unchanged.
 *
 * @since 1.0.0
 * @internal
 */
export const WHITE: Color = { r: 1, g: 1, b: 1 };

/**
 * Collision tile numbers of the diagonal (45 degree) walls, named after the corner of
 * the tile that is solid. The numbers match the 45 degree slope tiles of the collision
 * tileset of the Weltmeister level editor, so such collision layers work unchanged.
 *
 * A diagonal tile is a floor tile (it needs a tile in the `floor` layer) of which one
 * triangular half is solid. Its tile in the `walls` layer is the texture of the wall
 * that runs across it from corner to corner.
 *
 * @since 1.0.0
 */
export const DIAGONAL = { SE: 2, NE: 13, SW: 24, NW: 35 } as const;

/**
 * The solid corner of a diagonal collision tile.
 *
 * @since 1.0.0
 */
export interface DiagonalCorner {
	/** 1 if the solid corner is on the east (+x) side of the tile, -1 for the west. */
	sx: 1 | -1;
	/** 1 if the solid corner is on the south (+y) side of the tile, -1 for the north. */
	sy: 1 | -1;
}

/**
 * The solid corner per diagonal collision tile number.
 *
 * @since 1.0.0
 * @internal
 */
export const DIAGONAL_CORNERS: Readonly<Record<number, DiagonalCorner | undefined>> = {
	[DIAGONAL.SE]: { sx: 1, sy: 1 },
	[DIAGONAL.NE]: { sx: 1, sy: -1 },
	[DIAGONAL.SW]: { sx: -1, sy: 1 },
	[DIAGONAL.NW]: { sx: -1, sy: -1 }
};
