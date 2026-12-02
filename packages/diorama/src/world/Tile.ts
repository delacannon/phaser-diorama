import type { Animation } from '../animations/Animation.js';
import type { SheetFrame } from '../animations/AnimationSheet.js';
import { Quad } from '../renderer/Quad.js';
import type { Renderer } from '../renderer/Renderer.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';

/**
 * @classdesc
 * A Tile encapsulates a Quad and provides a method to set a tile number
 * directly, instead of specifying raw UV coords. The tile number selects one frame of
 * a tileset or sprite sheet image, counted from 0, row by row from the top left.
 *
 * Tiles are the building blocks of everything textured: the maps create one per map
 * tile (collected into TileMeshes), and each Entity with an `animSheet` owns one for
 * its sprite. Position, rotation, size and color are set through `tile.quad`.
 *
 * @since 1.0.0
 */
export class Tile {
	/**
	 * The tile number currently shown (0 based), as last passed to `setTile()`. Use
	 * `setTile()` to change it; -1 only occurs before the first tile has been set.
	 *
	 * @default -1
	 * @since 1.0.0
	 */
	tile = -1;
	/**
	 * Factor from pixels of the image to units of the quad: the quad is created with a
	 * size of `tileWidth * scale` by `tileHeight * scale`.
	 *
	 * @since 1.0.0
	 */
	readonly scale: number;
	/**
	 * Width of one tile on the image, in pixels.
	 *
	 * @since 1.0.0
	 */
	readonly tileWidth: number;
	/**
	 * Height of one tile on the image, in pixels.
	 *
	 * @since 1.0.0
	 */
	readonly tileHeight: number;
	/**
	 * The Quad this tile is drawn with. It uses the tile's image as its texture; its UV
	 * coords are managed by `setTile()` and `setCrop()`.
	 *
	 * @since 1.0.0
	 */
	readonly quad: Quad;
	/**
	 * Animation that drives the tile number of this tile when it is part of a TileMesh,
	 * or null for a static tile. The Tile does not read it itself: `TileMesh` picks up
	 * `anim.tile` in `updateAnimations()`.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	anim: Animation | null = null;
	/**
	 * The part of the tile that is shown, as [u0, v0, u1, v1] fractions (0..1) of the
	 * tile with v0 being the top, or null to show the whole tile. Set by `setCrop()`.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	protected crop: [number, number, number, number] | null = null;
	/**
	 * Scratch array that `uvForTile()` writes its result into and returns, to avoid
	 * allocations.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly uv: [number, number, number, number] = [0, 0, 0, 0];

	/**
	 * Atlas frames to pick tiles from instead of a regular grid, by tile number; see
	 * `setFrames()`. Null for grid tiles.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	frames: readonly SheetFrame[] | null = null;
	/**
	 * True if the tile is drawn mirrored horizontally. Change it with `setFlipX()`.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	flipX = false;
	/**
	 * Height of the current frame in pixels, before trimming and scaling. Equal to
	 * `tileHeight` for grid tiles; atlas frames can each have their own.
	 *
	 * @since 1.0.0
	 */
	frameHeight: number;
	/**
	 * Horizontal offset of the quad's center from the center of the untrimmed frame,
	 * in world units along the quad's local x axis. Only non-zero for trimmed atlas
	 * frames; whoever positions the quad (e.g. `Entity.updateQuad()`) has to apply it.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	offsetX = 0;
	/**
	 * Vertical offset of the quad's center from the center of the untrimmed frame, in
	 * world units (positive = up). Only non-zero for trimmed atlas frames.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	offsetY = 0;

	/**
	 * @param image - The tileset or sprite sheet image the tile is cut from.
	 * @param tile - The tile number to show initially (0 based). Default 0.
	 * @param tileWidth - Width of one tile on the image, in pixels.
	 * @param tileHeight - Height of one tile on the image, in pixels. Default: `tileWidth`.
	 * @param scale - Size of the quad per pixel of the tile. Default 1.
	 */
	constructor(public readonly image: DioramaImage, tile = 0, tileWidth: number, tileHeight = tileWidth, scale = 1) {
		this.scale = scale;
		this.tileWidth = tileWidth;
		this.tileHeight = tileHeight;
		this.frameHeight = tileHeight;
		this.quad = new Quad(tileWidth * scale, tileHeight * scale, image);
		this.setTile(tile);
	}

	/**
	 * Shows only a part of the tile; all values are fractions (0..1) of the
	 * tile, v0 being the top. Used for partial faces such as stair steps. The UV coords
	 * of the quad are updated immediately; the size of the quad is not changed.
	 *
	 * @since 1.0.0
	 *
	 * @param u0 - Left edge of the visible part.
	 * @param v0 - Top edge of the visible part.
	 * @param u1 - Right edge of the visible part.
	 * @param v1 - Bottom edge of the visible part.
	 */
	setCrop(u0: number, v0: number, u1: number, v1: number): void {
		this.crop = [u0, v0, u1, v1];
		const t = this.tile;
		this.tile = -1;
		this.setTile(t < 0 ? 0 : t);
	}

	/**
	 * Computes the UV rect [x1, y1, x2, y2] for tile `t` (y1 = bottom edge of the quad),
	 * in texture coordinates 0..1. Takes the crop into account, and the 2 pixels of
	 * spacing between tiles of an image whose seams were expanded.
	 *
	 * @since 1.0.0
	 *
	 * @param t - The tile number (0 based).
	 *
	 * @returns The UV rect. It is the same array on every call; copy the values if you
	 * need to keep them.
	 */
	protected uvForTile(t: number): readonly [number, number, number, number] {
		const img = this.image;
		const frames = this.frames;
		if (frames) {
			// An atlas frame: its rectangle in the texture, v flipped like below
			const f = frames[t] ?? frames[0];
			const uv = this.uv;
			uv[0] = f.x / img.textureWidth; uv[1] = (f.y + f.height) / img.textureHeight;
			uv[2] = (f.x + f.width) / img.textureWidth; uv[3] = f.y / img.textureHeight;
			return uv;
		}
		const cols = Math.max(Math.floor(img.width / this.tileWidth), 1);
		const spacing = img.seamsExpanded ? 2 : 0;
		const tx = t % cols, ty = Math.floor(t / cols);
		const px = (tx * (this.tileWidth + spacing)) / img.textureWidth;
		const py = (ty * (this.tileHeight + spacing)) / img.textureHeight;
		const w = this.tileWidth / img.textureWidth, h = this.tileHeight / img.textureHeight;
		const c = this.crop;
		const uv = this.uv;
		if (c) {
			uv[0] = px + c[0] * w; uv[1] = py + c[3] * h; uv[2] = px + c[2] * w; uv[3] = py + c[1] * h;
		}
		else {
			uv[0] = px; uv[1] = py + h; uv[2] = px + w; uv[3] = py;
		}
		return uv;
	}

	/**
	 * Shows another tile of the image by updating the UV coords of the quad. Does
	 * nothing if `t` is the tile already shown.
	 *
	 * @since 1.0.0
	 *
	 * @param t - The tile number (0 based), e.g. `Animation.tile`. Note that tile numbers
	 * in level data are 1 based; subtract 1 from those.
	 */
	setTile(t: number): void {
		if (t === this.tile) { return; }
		this.tile = t;
		const uv = this.uvForTile(t);
		const flip = this.flipX;
		this.quad.setUV(flip ? uv[2] : uv[0], uv[1], flip ? uv[0] : uv[2], uv[3]);

		const frames = this.frames;
		if (frames) {
			// Atlas frames can differ in size and may be trimmed
			const f = frames[t] ?? frames[0];
			this.quad.setSize(f.width * this.scale, f.height * this.scale);
			this.offsetX = (flip ? -f.offsetX : f.offsetX) * this.scale;
			this.offsetY = -f.offsetY * this.scale;
			this.frameHeight = f.realHeight;
		}
	}

	/**
	 * Mirrors the tile horizontally (or not). Not applied to tiles that are part of a
	 * `TileMesh`.
	 *
	 * @since 1.0.0
	 *
	 * @param flip - True to draw the tile mirrored.
	 */
	setFlipX(flip: boolean): void {
		if (flip === this.flipX) { return; }
		this.flipX = flip;
		const t = this.tile;
		this.tile = -1;
		this.setTile(t < 0 ? 0 : t);
	}

	/**
	 * Switches the tile from a regular grid to the frames of a texture atlas (or back,
	 * with null). Tile numbers then index into `frames`; the quad takes the size of the
	 * current frame, and `offsetX`/`offsetY` its trim offset.
	 *
	 * @since 1.0.0
	 *
	 * @param frames - The atlas frames by tile number, or null for a grid.
	 */
	setFrames(frames: readonly SheetFrame[] | null): void {
		this.frames = frames;
		this.frameHeight = this.tileHeight;
		const t = this.tile;
		this.tile = -1;
		this.setTile(t < 0 ? 0 : t);
	}

	/**
	 * Writes the UVs for tile `t` into quad number `offset` of a mesh buffer. Used by
	 * the TileMesh to animate tiles in place; neither the tile's own quad nor its `tile`
	 * property are changed.
	 *
	 * @since 1.0.0
	 *
	 * @param buffer - The vertex buffer of the mesh (`TileMesh.buffer`).
	 * @param offset - Index of the quad within the buffer, counted in quads.
	 * @param t - The tile number (0 based).
	 */
	setTileInBuffer(buffer: Float32Array, offset: number, t: number): void {
		const uv = this.uvForTile(t);
		Quad.setUVInBuffer(buffer, offset, uv[0], uv[1], uv[2], uv[3]);
	}

	/**
	 * Queues the quad of this tile for drawing in the renderer's current batch.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The Renderer to draw with.
	 */
	draw(renderer: Renderer): void {
		renderer.pushQuad(this.quad);
	}
}
