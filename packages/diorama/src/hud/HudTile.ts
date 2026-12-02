import { Tile } from '../world/Tile.js';
import { limit } from '../math/Utils.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';

/**
 * @classdesc
 * A Tile for the HUD: positioned by its top left corner in HUD pixels. It
 * shows one tile of an image (or the whole image, if the tile size is the
 * image size) at a scale of 1, i.e. one pixel of the image per HUD pixel.
 *
 * Create the tiles in your Hud subclass and draw them in its `draw()`, after
 * `prepare()`:
 *
 * ```ts
 * const icon = new HudTile(this.diorama.image('icons'), 0, 16);
 * icon.setPosition(8, 8);
 * // in Hud.draw():
 * icon.draw(this.system.renderer);
 * ```
 *
 * @since 1.0.0
 */
export class HudTile extends Tile {
	/**
	 * @param image - The image (tileset) that contains the tile.
	 * @param tile - The 0-based number of the tile to show, counted row by row from the
	 * top left of the image. Default 0.
	 * @param tileWidth - Width of one tile, in pixels.
	 * @param tileHeight - Optional. Height of one tile, in pixels. Default `tileWidth`.
	 */
	constructor(image: DioramaImage, tile = 0, tileWidth: number, tileHeight = tileWidth) {
		super(image, tile, tileWidth, tileHeight, 1);
	}

	/**
	 * Sets the tile that is shown. Unlike `Tile.setTile()` the UVs are not
	 * flipped vertically, because y points down in HUD space, and neither a
	 * crop nor the spacing of images with expanded seams is taken into
	 * account. Does nothing if `t` is the current tile.
	 *
	 * @since 1.0.0
	 * @override
	 *
	 * @param t - The 0-based tile number, counted row by row from the top left of the image.
	 */
	override setTile(t: number): void {
		if (t === this.tile) { return; }
		this.tile = t;
		const img = this.image;
		const cols = Math.max(Math.floor(img.width / this.tileWidth), 1);
		const tx = ((t % cols) * this.tileWidth) / img.textureWidth;
		const ty = (Math.floor(t / cols) * this.tileHeight) / img.textureHeight;
		this.quad.setUV(tx, ty, tx + this.tileWidth / img.textureWidth, ty + this.tileHeight / img.textureHeight);
	}

	/**
	 * Moves the tile.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Left edge of the tile, in HUD pixels from the left edge of the HUD.
	 * @param y - Top edge of the tile, in HUD pixels from the top edge of the HUD.
	 */
	setPosition(x: number, y: number): void {
		this.quad.setPosition(x + this.tileWidth / 2, y + this.tileHeight / 2, 0);
	}

	/**
	 * Sets the opacity of the tile.
	 *
	 * @since 1.0.0
	 *
	 * @param a - The opacity, from 0 (invisible) to 1 (opaque). Values outside of this
	 * range are clamped.
	 */
	setAlpha(a: number): void {
		this.quad.setAlpha(limit(a, 0, 1));
	}
}
