import type { Color } from '../renderer/Quad.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';
import type { MapData } from './TileMap.js';

/**
 * Full brightness, the color of every tile that has no light assigned. This one object
 * is shared by all such tiles, so it must not be modified.
 *
 * @since 1.0.0
 * @internal
 */
const WHITE: Color = { r: 1, g: 1, b: 1 };

/**
 * @classdesc
 * The LightMap provides a tint for each tile of the level.
 *
 * Like in the original, the colors are picked from a tileset image: the top
 * left pixel of each tile of that image defines the color for that tile
 * number. Alternatively use `LightMap.fromColors()` to pass colors directly.
 *
 * The World creates one from the `light` layer of a level (multiplying in any
 * `light-*` layers) and applies it to the floor, ceiling and wall maps, which
 * tint their quads with it.
 *
 * @since 1.0.0
 */
export class LightMap {
	/**
	 * The color returned for positions outside of the map and used for tiles without a
	 * light: `{ r: 1, g: 1, b: 1 }`. A shared object; do not modify it.
	 *
	 * @since 1.0.0
	 */
	static readonly white = WHITE;

	/**
	 * Width of the map in tiles, taken from the length of the first row (0 if there are
	 * no rows).
	 *
	 * @since 1.0.0
	 */
	readonly width: number;

	/**
	 * Height of the map in tiles.
	 *
	 * @since 1.0.0
	 */
	readonly height: number;

	/**
	 * The light color of every tile as `data[tileY][tileX]`, components 0..1 and no alpha.
	 * Tiles without a light all refer to the shared `LightMap.white` object.
	 *
	 * @since 1.0.0
	 */
	readonly data: Color[][];

	/**
	 * @param tilesize - Edge length of a tile in pixels. Also the size of one tile in the
	 * `tileset` image.
	 * @param data - 1-based tile numbers into `tileset` as `data[tileY][tileX]`. 0, and
	 * numbers beyond the last tile of the tileset, give white.
	 * @param tileset - The image the colors are read from: the top left pixel of each tile
	 * (rows of tiles, left to right, top to bottom) is the color of that tile number. The
	 * alpha of the pixel is ignored.
	 */
	constructor(public readonly tilesize: number, data: MapData, tileset: DioramaImage) {
		this.height = data.length;
		this.width = data.length ? data[0].length : 0;

		// Grab the colors from the tileset
		const colors: Color[] = [];
		for (let y = 0; y < tileset.height; y += tilesize) {
			for (let x = 0; x < tileset.width; x += tilesize) {
				const c = tileset.getPixel(x, y);
				colors.push({ r: c.r, g: c.g, b: c.b });
			}
		}

		// Replace the tile numbers with the actual color values; defaults to white
		this.data = data.map(row => row.map(tile => (tile ? colors[tile - 1] || WHITE : WHITE)));
	}

	/**
	 * Creates a LightMap from a grid of 0xRRGGBB colors, without a tileset image. Unlike
	 * the constructor, a value of 0 is not "no light" here but black.
	 *
	 * @since 1.0.0
	 *
	 * @param tilesize - Edge length of a tile in pixels.
	 * @param colors - One 0xRRGGBB color per tile as `colors[tileY][tileX]`.
	 *
	 * @returns The new LightMap.
	 */
	static fromColors(tilesize: number, colors: number[][]): LightMap {
		const lm: { -readonly [K in keyof LightMap]: LightMap[K] } = Object.create(LightMap.prototype);
		lm.tilesize = tilesize;
		lm.height = colors.length;
		lm.width = colors.length ? colors[0].length : 0;
		lm.data = colors.map(row => row.map(c => ({
			r: ((c >> 16) & 0xff) / 255, g: ((c >> 8) & 0xff) / 255, b: (c & 0xff) / 255
		})));
		return lm;
	}

	/**
	 * Multiplies this light map with another one, e.g. to combine a
	 * brightness layer with a color layer. The result is stored in this map,
	 * component by component; `other` is not changed. Tiles of this map that
	 * lie outside of `other` are multiplied with white, so they keep their color.
	 *
	 * Maps that already had this light map applied are not updated; call their
	 * `applyLightMap()` again afterwards.
	 *
	 * @since 1.0.0
	 *
	 * @param other - The light map to multiply with, tile by tile.
	 *
	 * @returns This LightMap.
	 */
	multiply(other: LightMap): this {
		for (let y = 0; y < this.height; y++) {
			for (let x = 0; x < this.width; x++) {
				const a = this.data[y][x], b = other.getLight(x, y);
				this.data[y][x] = { r: a.r * b.r, g: a.g * b.g, b: a.b * b.b };
			}
		}
		return this;
	}

	/**
	 * Returns the light color at the given tile position.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 *
	 * @returns The color stored for the tile (the object of `data`, not a copy), or
	 * `LightMap.white` if the position is outside of the map.
	 */
	getLight(x: number, y: number): Color {
		return x >= 0 && x < this.width && y >= 0 && y < this.height ? this.data[y][x] : WHITE;
	}
}
