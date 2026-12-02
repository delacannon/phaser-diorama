import type * as Phaser from 'phaser';

/**
 * A browser image that can be drawn to a canvas and uploaded as a texture: what
 * `Phaser.Textures.Texture.getSourceImage()` returns for image and canvas textures.
 *
 * @since 1.0.0
 */
export type ImageSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/**
 * The Phaser class that owns a WebGL texture: it creates, updates and deletes the GL
 * object and restores it after a WebGL context loss.
 *
 * @since 1.0.0
 */
export type GLTexture = Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper;

/**
 * @classdesc
 * A Phaser texture, prepared for the Diorama renderer (the equivalent of Impact's
 * `ig.Image` with the tpf additions).
 *
 * It is a thin layer over Phaser's own classes:
 *  - the pixels come from a `Phaser.Textures.Texture` of the game's Texture Manager
 *    (`diorama.image(key)` looks it up by key);
 *  - the GPU side is a Phaser `WebGLTextureWrapper`, created through Phaser's renderer,
 *    so Phaser manages its lifetime and restores it after a context loss;
 *  - a tileset with expanded seams is drawn into a Phaser `CanvasTexture`.
 *
 * The wrapper is the image's own (it does not share the one of the Phaser texture),
 * because a 3D world needs texture settings that must not depend on the game config:
 * no vertical flip, nearest magnification with linear minification, clamped edges.
 *
 * Besides Phaser textures an image can be made from a plain image source or from raw
 * pixels (`fromPixels()`); the renderer's white texture is one of those.
 *
 * @since 1.0.0
 */
export class DioramaImage {
	/**
	 * The Phaser texture this image shows, or null for an image made from a plain image
	 * source or from raw pixels.
	 *
	 * @since 1.0.0
	 */
	readonly texture: Phaser.Textures.Texture | null;

	/**
	 * The image the pixels are read from: the source image of the Phaser texture, the
	 * plain image source given to the constructor, or null for raw pixels.
	 *
	 * @since 1.0.0
	 */
	readonly source: ImageSource | null;

	/**
	 * Logical width of the image in pixels. Tile and frame positions refer to this size.
	 *
	 * @since 1.0.0
	 */
	readonly width: number;

	/**
	 * Logical height of the image in pixels.
	 *
	 * @since 1.0.0
	 */
	readonly height: number;

	/**
	 * Width of the uploaded texture in pixels; larger than `width` once seams are
	 * expanded. UV coordinates are fractions of this.
	 *
	 * @since 1.0.0
	 */
	textureWidth: number;

	/**
	 * Height of the uploaded texture in pixels; larger than `height` once seams are
	 * expanded.
	 *
	 * @since 1.0.0
	 */
	textureHeight: number;

	/**
	 * True once `expandSeams()` has redrawn the image with a border around each tile.
	 * Tiles are then `tilesize + 2` pixels apart in the texture.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	seamsExpanded = false;

	/**
	 * The texture on the GPU, or null until the renderer uploads the image on first use
	 * (and after `Renderer.deleteTexture()`). Owned by Phaser's renderer.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	glTexture: GLTexture | null = null;

	/**
	 * True if the pixels have changed and have to be uploaded again before the next
	 * draw. Set by `refresh()` and `expandSeams()`, cleared by the renderer.
	 *
	 * @default true
	 * @since 1.0.0
	 */
	dirty = true;

	/**
	 * What gets uploaded: `source`, or the canvas of the seam expanded copy.
	 *
	 * @since 1.0.0
	 */
	uploadSource: ImageSource | null;

	/**
	 * Raw RGBA bytes (4 per pixel, not premultiplied) of an image made with
	 * `fromPixels()`; null otherwise.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	pixels: Uint8Array | null = null;

	/**
	 * The Phaser canvas texture holding the seam expanded copy, once `expandSeams()` ran.
	 *
	 * @default null
	 * @since 1.0.0
	 * @internal
	 */
	private seamTexture: Phaser.Textures.CanvasTexture | null = null;

	/**
	 * @param key - Key of the image; for images of Phaser textures the texture key.
	 * @param source - The Phaser texture to show, a plain image source, or null for an
	 * image whose pixels are set otherwise (`fromPixels()`).
	 * @param width - Optional. Logical width in pixels. Default: the width of the source
	 * image, or 1 without one.
	 * @param height - Optional. Logical height in pixels. Default: the height of the
	 * source image, or 1 without one.
	 */
	constructor(
		public readonly key: string,
		source: Phaser.Textures.Texture | ImageSource | null,
		width?: number,
		height?: number
	) {
		if (source && 'getSourceImage' in source) {
			this.texture = source;
			this.source = source.getSourceImage() as ImageSource;
		}
		else {
			this.texture = null;
			this.source = source;
		}
		this.width = width ?? (this.source ? this.source.width : 1);
		this.height = height ?? (this.source ? this.source.height : 1);
		this.textureWidth = this.width;
		this.textureHeight = this.height;
		this.uploadSource = this.source;
	}

	/**
	 * Creates an image from raw RGBA bytes instead of a Phaser texture.
	 *
	 * @since 1.0.0
	 *
	 * @param key - Key of the image.
	 * @param pixels - RGBA bytes, 4 per pixel, row by row from the top, not premultiplied.
	 * @param width - Width in pixels.
	 * @param height - Height in pixels.
	 *
	 * @returns The new image.
	 */
	static fromPixels(key: string, pixels: Uint8Array, width: number, height: number): DioramaImage {
		const img = new DioramaImage(key, null, width, height);
		img.pixels = pixels;
		return img;
	}

	/**
	 * Marks the image for another upload. Call it after the pixels of the Phaser texture
	 * have changed, e.g. after drawing into a `CanvasTexture`:
	 * `diorama.image(key).refresh()`. An image with expanded seams is expanded again.
	 *
	 * @since 1.0.0
	 */
	refresh(): void {
		this.dirty = true;
		if (this.seamsExpanded) {
			this.seamsExpanded = false;
			this.expandSeams(this.seamTilesize);
		}
	}

	/**
	 * Tile size the seams were expanded for.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private seamTilesize = 0;

	/**
	 * Reads the color of one pixel of the (not seam expanded) image, through Phaser's
	 * Texture Manager for Phaser textures.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal position in pixels, from the left.
	 * @param y - Vertical position in pixels, from the top.
	 * @param out - Optional. Object to store the result in.
	 *
	 * @returns The color with components from 0 to 1. Opaque white if the pixel can not
	 * be read (outside of the image, or an image without readable pixels).
	 */
	getPixel(
		x: number, y: number, out: { r: number; g: number; b: number; a: number } = { r: 1, g: 1, b: 1, a: 1 }
	): { r: number; g: number; b: number; a: number } {
		out.r = out.g = out.b = out.a = 1;
		const px = this.pixels;
		if (px) {
			if (x >= 0 && y >= 0 && x < this.width && y < this.height) {
				const i = (y * this.width + x) * 4;
				out.r = px[i] / 255; out.g = px[i + 1] / 255; out.b = px[i + 2] / 255; out.a = px[i + 3] / 255;
			}
		}
		else if (this.texture) {
			const c = this.texture.manager.getPixel(x, y, this.texture.key);
			if (c) {
				out.r = c.red / 255; out.g = c.green / 255; out.b = c.blue / 255; out.a = c.alpha / 255;
			}
		}
		return out;
	}

	/**
	 * Redraws the tileset into a slightly larger texture with a 1px border
	 * (a copy of the neighbouring pixels) around each tile. This avoids
	 * visible seams when the GPU samples slightly outside of a tile.
	 *
	 * The copy is a Phaser `CanvasTexture` with the key `__diorama_seams_<key>`. Only
	 * images of Phaser textures can be expanded; for others this does nothing.
	 *
	 * @since 1.0.0
	 *
	 * @param tilesize - Size of one (square) tile of the tileset, in pixels.
	 */
	expandSeams(tilesize: number): void {
		const texture = this.texture;
		if (this.seamsExpanded || !texture || !this.source) { return; }
		this.seamsExpanded = true;
		this.seamTilesize = tilesize;

		const src = this.source as CanvasImageSource;
		const tw = (this.width / tilesize) | 0;
		const th = (this.height / tilesize) | 0;

		this.textureWidth = this.width + tw * 2 - 2;
		this.textureHeight = this.height + th * 2 - 2;

		// A hidden canvas texture in the game's Texture Manager holds the expanded copy
		const seamKey = `__diorama_seams_${this.key}`;
		let seams = this.seamTexture;
		if (!seams) {
			if (texture.manager.exists(seamKey)) { texture.manager.remove(seamKey); }
			seams = this.seamTexture = texture.manager.createCanvas(seamKey, this.textureWidth, this.textureHeight)!;
		}
		const ctx = seams.getContext();
		ctx.imageSmoothingEnabled = false;
		ctx.clearRect(0, 0, this.textureWidth, this.textureHeight);

		for (let y = 0, dy = -1; y < th; y++, dy += tilesize + 2) {
			for (let x = 0, dx = -1; x < tw; x++, dx += tilesize + 2) {
				const sx = x * tilesize, sy = y * tilesize;

				// Left edge
				if (dx > 0) {
					ctx.drawImage(src, sx, sy, 1, tilesize, dx, dy + 1, 1, tilesize);
				}
				// Right edge
				if (x < tw - 1) {
					ctx.drawImage(src, sx + tilesize - 1, sy, 1, tilesize, dx + tilesize + 1, dy + 1, 1, tilesize);
				}
				// Top edge, draw expanded first to cover the corners
				if (dy > 0) {
					ctx.drawImage(src, sx, sy, tilesize, 1, dx, dy, tilesize + 2, 1);
					ctx.drawImage(src, sx, sy, tilesize, 1, dx + 1, dy, tilesize, 1);
				}
				// Bottom edge, draw expanded first to cover the corners
				if (y < th - 1) {
					ctx.drawImage(src, sx, sy + tilesize - 1, tilesize, 1, dx, dy + tilesize + 1, tilesize + 2, 1);
					ctx.drawImage(src, sx, sy + tilesize - 1, tilesize, 1, dx + 1, dy + tilesize + 1, tilesize, 1);
				}
				// Tile
				ctx.drawImage(src, sx, sy, tilesize, tilesize, dx + 1, dy + 1, tilesize, tilesize);
			}
		}

		this.uploadSource = seams.getSourceImage() as HTMLCanvasElement;
		this.dirty = true;
	}

	/**
	 * Frees what the image created in the Texture Manager (the seam expanded copy). The
	 * GL texture is freed by `Renderer.deleteTexture()`. The Phaser texture itself is
	 * not touched.
	 *
	 * @since 1.0.0
	 */
	destroy(): void {
		const seams = this.seamTexture;
		if (seams) {
			this.seamTexture = null;
			if (seams.manager?.exists(seams.key)) { seams.manager.remove(seams.key); }
		}
		this.seamsExpanded = false;
		this.uploadSource = this.source;
		this.textureWidth = this.width;
		this.textureHeight = this.height;
	}
}
