/**
 * The data of a map layer: rows of tile numbers, indexed as `data[tileY][tileX]`.
 * A value of 0 means "no tile"; what the other values mean depends on the layer
 * (1-based tile numbers of a tileset, solid flags, height values, stairs directions).
 *
 * @since 1.0.0
 */
export type MapData = number[][];

/**
 * @classdesc
 * Base tile map: a 2D grid of tile numbers (0 = empty) with a fixed tile size.
 * It has no geometry of its own; it is the base class of the floor/ceiling `Map`,
 * the `WallMap` and the `CollisionMap`, and is used by `CulledSectors` as the
 * guide for walkable space.
 *
 * @since 1.0.0
 */
export class TileMap {
	/**
	 * Width of the map in tiles, taken from the length of the first row of `data`
	 * (0 if `data` has no rows).
	 *
	 * @since 1.0.0
	 */
	readonly width: number;

	/**
	 * Height of the map in tiles: the number of rows of `data`.
	 *
	 * @since 1.0.0
	 */
	readonly height: number;

	/**
	 * Name of the map. The World sets it to the name of the level layer the map
	 * was created from (`floor`, `ceiling` or `walls`) and looks maps up by it in
	 * `World.getMapByName()`.
	 *
	 * @default ''
	 * @since 1.0.0
	 */
	name = '';

	/**
	 * @param tilesize - Edge length of a tile in pixels (= world units).
	 * @param data - The tile numbers as `data[tileY][tileX]`. The array is used as is,
	 * not copied, so later changes to it are seen by the map.
	 */
	constructor(public readonly tilesize: number, public readonly data: MapData) {
		this.height = data.length;
		this.width = data.length ? data[0].length : 0;
	}

	/**
	 * Returns the tile at the given pixel position.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 *
	 * @returns The value stored in `data` for the tile that contains the position, or 0 if
	 * the position is outside of the map.
	 */
	getTile(x: number, y: number): number {
		const tx = Math.floor(x / this.tilesize), ty = Math.floor(y / this.tilesize);
		return tx >= 0 && tx < this.width && ty >= 0 && ty < this.height ? this.data[ty][tx] : 0;
	}

	/**
	 * Sets the tile at the given pixel position. Only the `data` grid is written; maps
	 * with geometry do not rebuild it here (use `World.setTile()` for changes at runtime).
	 * Does nothing if the position is outside of the map.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param tile - The value to store; 0 clears the tile.
	 */
	setTile(x: number, y: number, tile: number): void {
		const tx = Math.floor(x / this.tilesize), ty = Math.floor(y / this.tilesize);
		if (tx >= 0 && tx < this.width && ty >= 0 && ty < this.height) {
			this.data[ty][tx] = tile;
		}
	}

	/**
	 * Tests if there is a tile at the given tile position. Unlike `getTile()` and
	 * `setTile()` this takes tile coordinates, not pixels.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 *
	 * @returns True if the position is inside the map and its value is not 0.
	 */
	hasTile(x: number, y: number): boolean {
		return x >= 0 && y >= 0 && y < this.height && !!this.data[y][x];
	}
}
