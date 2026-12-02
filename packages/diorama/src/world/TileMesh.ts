import type { Tile } from './Tile.js';
import { Quad } from '../renderer/Quad.js';
import type { MeshGpu } from '../renderer/Renderer.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';

/**
 * A run of consecutive quads in a TileMesh that share one texture. The Renderer draws
 * each group with its texture bound.
 *
 * @since 1.0.0
 */
export interface MeshGroup {
	/** The texture of all quads of the group; null for quads without a texture. */
	texture: DioramaImage | null;
	/** Index of the first quad of the group in the mesh, counted in quads. */
	first: number;
	/** Number of quads using this texture. */
	count: number;
}

/**
 * Bookkeeping for a tile of a TileMesh that has an animation.
 *
 * @since 1.0.0
 * @internal
 */
interface AnimatedTile {
	/** The animated tile; its `anim` is never null. */
	tile: Tile;
	/** Index of the tile's quad in the mesh buffer, counted in quads. */
	offset: number;
	/** The tile number (0 based) that was last written to the buffer for this quad. */
	last: number;
}

/**
 * @classdesc
 * The TileMesh collects a number of Tiles into a single large buffer that is
 * uploaded to the GPU once and then drawn directly. Tiles are grouped by
 * texture, so maps may freely use different tilesets.
 *
 * The vertex data of the tiles is copied when the mesh is created; later changes to
 * the position, size or color of a tile do not reach the mesh. Only the tile numbers
 * of animated tiles are kept up to date, see `updateAnimations()`. CulledSectors
 * builds one mesh per sector and draws it with `Renderer.pushMesh()`.
 *
 * @since 1.0.0
 */
export class TileMesh {
	/**
	 * Number of quads in the mesh.
	 *
	 * @since 1.0.0
	 */
	readonly length: number;
	/**
	 * The vertex data of all quads, `Quad.SIZE` floats per quad, in the vertex layout of
	 * the Quad class (the packed colors are stored in the same memory as 32 bit words).
	 *
	 * @since 1.0.0
	 */
	readonly buffer: Float32Array;
	/**
	 * The quads of the mesh grouped by texture, in the order in which each texture first
	 * occurred in the list of tiles. Together the groups cover the whole buffer.
	 *
	 * @since 1.0.0
	 */
	readonly groups: MeshGroup[] = [];
	/**
	 * The tiles of the mesh that have an animation (`Tile.anim`).
	 *
	 * @since 1.0.0
	 */
	readonly animatedTiles: AnimatedTile[] = [];
	/**
	 * Quads that changed since the last upload, as indices counted in quads. Filled by
	 * `updateAnimations()`; the Renderer re-uploads these quads and empties the list.
	 *
	 * @since 1.0.0
	 */
	readonly dirtyQuads: number[] = [];
	/**
	 * The GL resources of the mesh (vertex buffer and vertex array objects), or null as
	 * long as it has not been drawn. Created and managed by the Renderer.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	gpu: MeshGpu | null = null;

	/**
	 * @param tiles - The tiles to build the mesh from. Their quads must already have
	 * their final position, rotation, size, color and tile number. May be empty.
	 */
	constructor(tiles: Tile[]) {
		this.length = tiles.length;
		this.buffer = new Float32Array(Quad.SIZE * this.length);
		if (!this.length) { return; }

		// Group by texture, keeping the original order within a group
		const byTexture = new Map<DioramaImage | null, Tile[]>();
		for (const tile of tiles) {
			const list = byTexture.get(tile.quad.texture);
			if (list) { list.push(tile); }
			else { byTexture.set(tile.quad.texture, [tile]); }
		}

		const words = new Uint32Array(this.buffer.buffer);
		let i = 0;
		for (const [texture, list] of byTexture) {
			this.groups.push({ texture, first: i, count: list.length });
			for (const tile of list) {
				tile.quad.copyToBuffer(words, i * Quad.SIZE);
				if (tile.anim) {
					this.animatedTiles.push({ tile, offset: i, last: tile.tile });
				}
				i++;
			}
		}
	}

	/**
	 * Writes the current frame of every animated tile into the buffer, for the tiles
	 * whose animation moved on to another frame, and marks their quads as dirty so the
	 * Renderer uploads them again. CulledSectors calls this right before it draws the
	 * mesh; the animations themselves are advanced by the World.
	 *
	 * @since 1.0.0
	 */
	updateAnimations(): void {
		const anims = this.animatedTiles;
		for (let i = 0; i < anims.length; i++) {
			const at = anims[i];
			const t = at.tile.anim!.tile;
			if (t !== at.last) {
				at.last = t;
				at.tile.setTileInBuffer(this.buffer, at.offset, t);
				this.dirtyQuads.push(at.offset);
			}
		}
	}
}
