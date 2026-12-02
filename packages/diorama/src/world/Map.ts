import type { Animation } from '../animations/Animation.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';
import type { HeightMap } from './HeightMap.js';
import type { LightMap } from './LightMap.js';
import { Tile } from './Tile.js';
import { type MapData, TileMap } from './TileMap.js';

/**
 * The kind of surface a map layer describes. A `Map` is created as `floor` or
 * `ceiling`; `walls` layers are handled by the `WallMap`.
 *
 * @since 1.0.0
 */
export type MapOrientation = 'floor' | 'ceiling' | 'walls';

/**
 * Animations for map tiles, keyed by (zero based) tile number. Every tile of a map
 * that shows this tile number is animated with the given Animation.
 *
 * @since 1.0.0
 */
export type TileAnims = Record<number, Animation>;

/**
 * Common interface of all maps that contribute geometry to the world. `CulledSectors`
 * collects the tiles of all geometry maps into one mesh per sector.
 *
 * @since 1.0.0
 */
export interface GeometryMap extends TileMap {
	/** The tileset image the tiles of this map are drawn with. */
	readonly tiles: DioramaImage;

	/**
	 * Tints all tiles of the map with the colors of a light map.
	 *
	 * @since 1.0.0
	 *
	 * @param lightMap - The light map to take the color of each tile from.
	 */
	applyLightMap(lightMap: LightMap): void;

	/**
	 * Returns the tiles (quads) that belong to a rectangle of the map, to be merged
	 * into the mesh of a sector.
	 *
	 * @since 1.0.0
	 *
	 * @param xs - Left tile column of the rectangle.
	 * @param ys - Top tile row of the rectangle.
	 * @param w - Width of the rectangle, in tiles.
	 * @param h - Height of the rectangle, in tiles.
	 *
	 * @returns The tiles of the rectangle; an empty array if there are none.
	 */
	getTilesInRect(xs: number, ys: number, w: number, h: number): Tile[];
}

/**
 * @classdesc
 * A horizontal map: the floor or the ceiling. It holds one flat, tile sized quad
 * for every non-empty tile, placed half a tile below (floor) or above (ceiling) the
 * GL space origin height and moved by the heights of an optional `HeightMap`.
 *
 * The World creates one for each `floor` and `ceiling` layer of a level. Note that
 * the class shadows the global `Map` inside modules that import it under this name.
 *
 * @since 1.0.0
 */
export class Map extends TileMap implements GeometryMap {
	/**
	 * If true, tilesets are redrawn with a 1px border around each tile to
	 * avoid seams between tiles. Set before loading a level. Also applies to
	 * the tilesets of `WallMap`s.
	 *
	 * @default true
	 * @since 1.0.0
	 */
	static fixTileSeams = true;

	/**
	 * The Tile (quad) of every tile as `tileData[tileY][tileX]`; undefined where the
	 * map is empty or, for a floor, where the height map has stairs.
	 *
	 * @since 1.0.0
	 */
	readonly tileData: (Tile | undefined)[][] = [];

	/**
	 * GL space y (up) of the tiles of a level without heights: `-tilesize / 2` for a
	 * floor, `+tilesize / 2` for any other orientation.
	 *
	 * @since 1.0.0
	 */
	readonly yOffset: number;

	/**
	 * The tile animations of this map, keyed by zero based tile number. The World
	 * updates them once per frame.
	 *
	 * @since 1.0.0
	 */
	readonly anims: TileAnims;

	/**
	 * Whether this map is a floor or a ceiling.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly orientation: MapOrientation;

	/**
	 * The light map last passed to `applyLightMap()`, kept to tint tiles that are rebuilt
	 * by `refreshTile()`. Null if none was applied.
	 *
	 * @default null
	 * @since 1.0.0
	 * @internal
	 */
	private lightMap: LightMap | null = null;

	/**
	 * @param tilesize - Edge length of a tile in pixels (= world units).
	 * @param data - 1-based tile numbers into the tileset as `data[tileY][tileX]`,
	 * 0 = no tile. Used as is, not copied.
	 * @param tiles - The tileset image. Its seams are expanded here if
	 * `Map.fixTileSeams` is set.
	 * @param orientation - `floor` or `ceiling`. Default `'floor'`.
	 * @param anims - Optional. Animations by zero based tile number. Default `{}`.
	 * @param heightMap - Optional per tile heights; stairs tiles of the floor are drawn
	 * by the HeightGeometry instead. Default null (flat level).
	 */
	constructor(
		tilesize: number,
		data: MapData,
		public readonly tiles: DioramaImage,
		orientation: MapOrientation = 'floor',
		anims: TileAnims = {},
		/**
		 * Optional per tile heights; stairs tiles of the floor are drawn by the
		 * HeightGeometry instead.
		 */
		public readonly heightMap: HeightMap | null = null
	) {
		super(tilesize, data);
		if (Map.fixTileSeams) {
			tiles.expandSeams(tilesize);
		}

		this.orientation = orientation;
		this.yOffset = (tilesize / 2) * (orientation === 'floor' ? -1 : 1);
		this.anims = anims;

		for (let y = 0; y < this.height; y++) {
			const row: (Tile | undefined)[] = (this.tileData[y] = []);
			for (let x = 0; x < this.width; x++) {
				const tile = data[y][x];
				if (tile !== 0 && !(orientation === 'floor' && heightMap?.isStairs(x, y))) {
					row[x] = this.createTileAtPosition(tile - 1, x, y, anims[tile - 1] || null);
				}
			}
		}
	}

	/**
	 * Creates the Tile for one tile of the map: a quad of `tilesize` x `tilesize`, laid
	 * flat (pitched by -90 degrees) and centered on the tile. In GL space it sits at
	 * `yOffset`, raised by the floor height of the tile (floor) or by the distance of its
	 * ceiling from the regular ceiling height (ceiling) if there is a height map.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param tile - Zero based tile number in the tileset.
	 * @param x - Tile column.
	 * @param y - Tile row.
	 * @param anim - The animation of this tile number, or null for a static tile.
	 *
	 * @returns The new Tile. It is not stored in `tileData` here.
	 */
	protected createTileAtPosition(tile: number, x: number, y: number, anim: Animation | null): Tile {
		const ts = this.tilesize;
		const hm = this.heightMap;
		// Floors move up by the floor height, ceilings by the ceiling offset
		const lift = !hm ? 0 : this.yOffset < 0 ? hm.floorAt(x, y) : hm.ceilingAt(x, y) - ts;
		const t = new Tile(this.tiles, tile, ts);
		t.quad.setPosition(x * ts + ts / 2, this.yOffset + lift, y * ts + ts / 2);
		t.quad.setRotation(-Math.PI / 2, 0, 0);
		t.anim = anim;
		return t;
	}

	/**
	 * Rebuilds the tile at a tile position from the map data, the height
	 * map and the light map. Used for changes at runtime; the world takes
	 * care of updating the sector meshes afterwards. Does nothing if the
	 * position is outside of the map.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 */
	refreshTile(x: number, y: number): void {
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) { return; }
		const tile = this.data[y][x];
		if (tile === 0 || (this.orientation === 'floor' && this.heightMap?.isStairs(x, y))) {
			this.tileData[y][x] = undefined;
			return;
		}
		const t = this.createTileAtPosition(tile - 1, x, y, this.anims[tile - 1] || null);
		if (this.lightMap) { t.quad.setColor(this.lightMap.getLight(x, y)); }
		this.tileData[y][x] = t;
	}

	/**
	 * Tints every tile with the light color of its own tile position and remembers the
	 * light map for tiles rebuilt later by `refreshTile()`. Call it before the sector
	 * meshes are built; meshes that already exist are not updated.
	 *
	 * @since 1.0.0
	 *
	 * @param lightMap - The light map to take the colors from.
	 */
	applyLightMap(lightMap: LightMap): void {
		this.lightMap = lightMap;
		for (let y = 0; y < this.height; y++) {
			const row = this.tileData[y];
			for (let x = 0; x < this.width; x++) {
				row[x]?.quad.setColor(lightMap.getLight(x, y));
			}
		}
	}

	/**
	 * Returns the tiles inside a rectangle of the map, row by row. The rectangle is
	 * clipped to the map.
	 *
	 * @since 1.0.0
	 *
	 * @param xs - Left tile column of the rectangle.
	 * @param ys - Top tile row of the rectangle.
	 * @param w - Width of the rectangle, in tiles.
	 * @param h - Height of the rectangle, in tiles.
	 *
	 * @returns A new array with the existing Tiles of the rectangle.
	 */
	getTilesInRect(xs: number, ys: number, w: number, h: number): Tile[] {
		const tiles: Tile[] = [];
		const ye = Math.min(ys + h, this.height), xe = Math.min(xs + w, this.width);
		for (let y = Math.max(ys, 0); y < ye; y++) {
			const row = this.tileData[y];
			for (let x = Math.max(xs, 0); x < xe; x++) {
				const t = row[x];
				if (t) { tiles.push(t); }
			}
		}
		return tiles;
	}
}
