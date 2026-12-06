import type { CollisionMap } from './CollisionMap.js';
import type { HeightMap } from './HeightMap.js';
import type { Animation } from '../animations/Animation.js';
import type { Color } from '../renderer/Quad.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';
import type { LightMap } from './LightMap.js';
import type { GeometryMap, Map as FloorMap } from './Map.js';
import { Tile } from './Tile.js';
import { TileMap } from './TileMap.js';
import type { WallMap } from './WallMap.js';
import { DIRS, EPS, STAIRS, WHITE } from './const.js';

/**
 * @classdesc
 * Generates all vertical geometry of a level with a HeightMap: the walls
 * (from the floor up to the ceiling of the tile they face), the risers
 * between floors of different heights, the drops between ceilings of
 * different heights and the steps of stairs tiles.
 *
 * Faces taller than one tile are built from stacked tiles, aligned to a
 * common grid so that textures line up across neighbours.
 *
 * The World creates it when a level has a HeightMap and hands it to CulledSectors in
 * place of the WallMap; it is not meant to be created by games. The geometry is
 * stored per cell: each tile position that has a floor tile owns the faces on its
 * four edges and, for a stairs tile, its steps. The map data is shared with the
 * floor map.
 *
 * @since 1.0.0
 */
export class HeightGeometry extends TileMap implements GeometryMap {
	/**
	 * The tileset image of the floor map. It only satisfies the GeometryMap interface:
	 * the faces use the tilesets of the wall, floor and ceiling maps they are made of.
	 *
	 * @since 1.0.0
	 */
	readonly tiles: DioramaImage;
	/**
	 * The faces of every cell, indexed `y * width + x` in tiles. Tile positions without
	 * a floor tile have no entry.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly cells: Tile[][] = [];

	/**
	 * @param heightMap - The floor and ceiling heights and the stairs of the level.
	 * @param floorMap - The floor map. Its tiles mark the open cells and texture the
	 * risers and the stairs; its tilesize and data are used for this map as well.
	 * @param ceilingMap - The ceiling map, which textures the drops between ceilings of
	 * different heights, or null to create no such drops.
	 * @param wallMap - The wall map, which textures the walls, or null to create no walls.
	 * @param lightMap - The light map the faces are tinted with, or null for no tint.
	 * @param collisionMap - Optional. The collision map; its diagonal tiles (see DIAGONAL)
	 * get a wall face from corner to corner.
	 * @param slab - Optional. In a level with storeys: true for a tile whose ceiling is
	 * the underside of a floor of a storey above. No drop is built down to such a
	 * ceiling, since the space above it belongs to the storey above. Default null.
	 * @param wallTop - Optional. In a level with storeys: the height at which a wall
	 * block ends because a storey above begins there (Infinity if none). Wall faces stop
	 * at that height instead of reaching up to the ceiling of the open cell in front of
	 * them. Default null.
	 */
	constructor(
		private readonly heightMap: HeightMap,
		private readonly floorMap: FloorMap,
		private readonly ceilingMap: FloorMap | null,
		private readonly wallMap: WallMap | null,
		private readonly lightMap: LightMap | null,
		private readonly collisionMap: CollisionMap | null = null,
		private readonly slab: ((x: number, y: number) => boolean) | null = null,
		private readonly wallTop: ((x: number, y: number) => number) | null = null
	) {
		super(floorMap.tilesize, floorMap.data);
		this.name = 'heights';
		this.tiles = floorMap.tiles;

		for (let y = 0; y < this.height; y++) {
			for (let x = 0; x < this.width; x++) {
				if (floorMap.hasTile(x, y)) {
					this.cells[y * this.width + x] = this.buildCell(x, y);
				}
			}
		}
	}

	/**
	 * Rebuilds the faces that belong to a tile; for changes at runtime. The faces are
	 * built from the current state of the maps, the height map and the light map; if
	 * the tile has no floor tile (any more) its faces are removed. The faces on the
	 * edges of neighbouring tiles belong to those tiles and have to be refreshed
	 * separately, and the sector meshes have to be rebuilt afterwards; the World does
	 * both. Does nothing for a position outside of the map.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Tile x position.
	 * @param y - Tile y position.
	 */
	refreshCell(x: number, y: number): void {
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) { return; }
		const i = y * this.width + x;
		if (this.floorMap.hasTile(x, y)) { this.cells[i] = this.buildCell(x, y); }
		else { delete this.cells[i]; }
	}

	/**
	 * Does nothing. Lights are baked in when the geometry is built, from the light map
	 * passed to the constructor: every face gets the light of the cell it belongs to.
	 *
	 * @since 1.0.0
	 */
	applyLightMap(): void {}

	/**
	 * Collects the faces of all cells in a rectangle of tiles, for building a sector
	 * mesh. The rectangle is clipped to the map.
	 *
	 * @since 1.0.0
	 *
	 * @param xs - Tile x position of the left edge of the rectangle.
	 * @param ys - Tile y position of the top edge of the rectangle.
	 * @param w - Width of the rectangle, in tiles.
	 * @param h - Height of the rectangle, in tiles.
	 *
	 * @returns A new array with the tiles (faces) of the cells in the rectangle.
	 */
	getTilesInRect(xs: number, ys: number, w: number, h: number): Tile[] {
		let tiles: Tile[] = [];
		const ye = Math.min(ys + h, this.height), xe = Math.min(xs + w, this.width);
		for (let y = Math.max(ys, 0); y < ye; y++) {
			for (let x = Math.max(xs, 0); x < xe; x++) {
				const cell = this.cells[y * this.width + x];
				if (cell) { tiles = tiles.concat(cell); }
			}
		}
		return tiles;
	}

	/**
	 * Builds the faces of one open cell (a tile position with a floor tile). For a
	 * stairs tile these are the treads of the steps and the risers between them. For
	 * every cell they are the faces on its four edges, each seen from inside the cell:
	 * a wall where the neighbour has no floor tile but a wall tile, a riser where the
	 * neighbour's floor is higher and a drop where the neighbour's ceiling is lower.
	 * Edges next to stairs are split into one segment per step. All faces are tinted
	 * with the light of the cell.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param x - Tile x position of the cell.
	 * @param y - Tile y position of the cell.
	 *
	 * @returns The faces of the cell, positioned in GL space.
	 */
	private buildCell(x: number, y: number): Tile[] {
		const out: Tile[] = [];
		const hm = this.heightMap, ts = this.tilesize;
		const floorMap = this.floorMap, ceilingMap = this.ceilingMap, wallMap = this.wallMap;
		const light = this.lightMap ? this.lightMap.getLight(x, y) : WHITE;
		const i = y * this.width + x;
		const dir = hm.stairs[i];
		const steps = hm.steps;
		const floorTile = floorMap.data[y][x] - 1;
		const floorAnim = floorMap.anims[floorTile] || null;

		// The steps of a stairs tile: treads and the risers between them.
		// (The riser of the first step is on the tile edge and created below.)
		const isRamp = hm.ramp[i] === 1;
		if (dir && isRamp) {
			// A ramp: the whole floor tile as one tilted quad, from the tile's own floor
			// height at the low edge up to the neighbour's at the high edge
			const base = hm.floor[i], rise = hm.rise[i];
			const length = Math.hypot(ts, rise), angle = Math.atan2(rise, ts);
			const surface = new Tile(floorMap.tiles, floorTile, ts);
			if (dir === STAIRS.NORTH || dir === STAIRS.SOUTH) {
				surface.quad.setSize(ts, length);
				surface.quad.setRotation(-Math.PI / 2 + (dir === STAIRS.NORTH ? angle : -angle), 0, 0);
			}
			else {
				surface.quad.setSize(length, ts);
				surface.quad.setRotation(-Math.PI / 2, dir === STAIRS.EAST ? -angle : angle, 0);
			}
			surface.quad.setPosition((x + 0.5) * ts, base + rise / 2 - ts / 2, (y + 0.5) * ts);
			surface.quad.setColor(light);
			surface.anim = floorAnim;
			out.push(surface);
		}
		else if (dir) {
			const d = DIRS[dir];
			const base = hm.floor[i], rise = hm.rise[i];
			for (let s = 0; s < steps; s++) {
				const t0 = s / steps, t1 = (s + 1) / steps;
				const h = base + (rise * (s + 1)) / steps;

				// Map fractions covered by this step
				let fx0 = 0, fx1 = 1, fy0 = 0, fy1 = 1;
				if (dir === STAIRS.NORTH) { fy0 = 1 - t1; fy1 = 1 - t0; }
				else if (dir === STAIRS.SOUTH) { fy0 = t0; fy1 = t1; }
				else if (dir === STAIRS.EAST) { fx0 = t0; fx1 = t1; }
				else { fx0 = 1 - t1; fx1 = 1 - t0; }

				const tread = new Tile(floorMap.tiles, floorTile, ts);
				tread.quad.setSize((fx1 - fx0) * ts, (fy1 - fy0) * ts);
				tread.quad.setPosition((x + (fx0 + fx1) / 2) * ts, h - ts / 2, (y + (fy0 + fy1) / 2) * ts);
				tread.quad.setRotation(-Math.PI / 2, 0, 0);
				tread.setCrop(fx0, fy0, fx1, fy1);
				tread.quad.setColor(light);
				tread.anim = floorAnim;
				out.push(tread);

				if (s > 0) {
					// Riser at the low edge of this step, facing down the stairs
					const ex = (x + 0.5 + d.x * (t0 - 0.5)) * ts, ey = (y + 0.5 + d.y * (t0 - 0.5)) * ts;
					this.vertical(
						out, ex, ey, ts, { x: d.x, y: d.y }, h - rise / steps, h,
						floorMap.tiles, floorTile, floorAnim, light, 0, 1
					);
				}
			}
		}

		// The four edges of the cell
		const ceil = hm.ceiling[i];
		// A diagonal wall: one face across the tile, from corner to corner
		const diagonal = this.collisionMap ? this.collisionMap.diagonalAt(x, y) : null;
		if (diagonal && wallMap && wallMap.hasTile(x, y)) {
			const tile = wallMap.data[y][x] - 1;
			const base = hm.floor[i];
			this.vertical(
				out, (x + 0.5) * ts, (y + 0.5) * ts, ts * Math.SQRT2, DIRS[1], base, Math.max(hm.ceiling[i], base),
				wallMap.tiles, tile, wallMap.anims[tile] || null, light, 0, 1, Math.atan2(diagonal.sy, diagonal.sx)
			);
		}

		for (let k = 1; k <= 4; k++) {
			const d = DIRS[k];
			// The two edges on the solid side of a diagonal wall are hidden behind it
			if (diagonal && (d.x === diagonal.sx || d.y === diagonal.sy)) { continue; }
			const nx = x + d.x, ny = y + d.y;
			const open = floorMap.hasTile(nx, ny);

			// Next to a ramp the faces follow its slope: their lower and upper edges are
			// straight lines between the heights at both ends of the tile edge
			const nRamp = hm.isRamp(nx, ny);
			if ((isRamp || nRamp) && !(dir && !isRamp) && !(hm.isStairs(nx, ny) && !nRamp)) {
				this.slopedEdge(out, x, y, d, open, ceil, light);
				continue;
			}

			const segments = dir || hm.isStairs(nx, ny) ? steps : 1;

			for (let s = 0; s < segments; s++) {
				const f0 = s / segments, f1 = (s + 1) / segments, fm = (f0 + f1) / 2;

				// Center of this edge segment and sample points just inside both cells
				let ex: number, ey: number, sx: number, sy: number;
				if (d.x) {
					ex = (x + 0.5 + d.x * 0.5) * ts; ey = (y + fm) * ts;
					sx = d.x * 0.001 * ts; sy = 0;
				}
				else {
					ex = (x + fm) * ts; ey = (y + 0.5 + d.y * 0.5) * ts;
					sx = 0; sy = d.y * 0.001 * ts;
				}
				const hc = hm.getSteppedHeight(ex - sx, ey - sy);

				if (!open) {
					// A wall block: one face from our floor up to our ceiling
					if (wallMap && wallMap.hasTile(nx, ny)) {
						const tile = wallMap.data[ny][nx] - 1;
						const top = Math.min(ceil, this.wallTop?.(nx, ny) ?? Infinity);
						if (top <= hc + EPS && top < ceil) { continue; }
						this.vertical(
							out, ex, ey, ts / segments, d, hc, Math.max(top, hc),
							wallMap.tiles, tile, wallMap.anims[tile] || null, light, f0, f1
						);
					}
					continue;
				}

				// Riser up to a higher neighbouring floor
				const hn = hm.getSteppedHeight(ex + sx, ey + sy);
				if (hn > hc + EPS) {
					const tile = floorMap.data[ny][nx] - 1;
					this.vertical(
						out, ex, ey, ts / segments, d, hc, hn,
						floorMap.tiles, tile, floorMap.anims[tile] || null, light, f0, f1
					);
				}

				// Drop down to a lower neighbouring ceiling
				if (s === 0 && ceilingMap && ceilingMap.hasTile(nx, ny) && ceilingMap.hasTile(x, y) && !this.slab?.(nx, ny)) {
					const cn = hm.ceilingAt(nx, ny);
					const top = ceil;
					if (cn < top - EPS) {
						const tile = ceilingMap.data[ny][nx] - 1;
						this.vertical(
							out, (x + 0.5 + d.x * 0.5) * ts, (y + 0.5 + d.y * 0.5) * ts, ts, d, cn, top,
							ceilingMap.tiles, tile, ceilingMap.anims[tile] || null, light, 0, 1
						);
					}
				}
			}
		}

		return out;
	}

	/**
	 * Builds the faces on one edge of a cell where the cell or its neighbour is a ramp:
	 * the wall above a sloped floor, the wedge shaped riser beside a ramp and the drop
	 * to a lower ceiling.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param out - The list the new tiles are added to.
	 * @param x - Tile column of the cell.
	 * @param y - Tile row of the cell.
	 * @param d - Direction of the edge, a unit step on the map.
	 * @param open - True if the neighbouring tile has a floor (is not a wall block).
	 * @param ceil - Ceiling height of the cell, in world units.
	 * @param light - Light color of the cell.
	 */
	private slopedEdge(
		out: Tile[], x: number, y: number, d: { x: number; y: number }, open: boolean, ceil: number, light: Color
	): void {
		const hm = this.heightMap, ts = this.tilesize;
		const floorMap = this.floorMap, ceilingMap = this.ceilingMap, wallMap = this.wallMap;
		const nx = x + d.x, ny = y + d.y;

		// Both ends of the edge (A = at the lower map coordinate), sampled just inside
		// the cell (c) and just inside the neighbour (n)
		const e = 0.001 * ts;
		let ax: number, ay: number, bx: number, by: number;
		if (d.x) { ax = bx = (x + 0.5 + d.x * 0.5) * ts; ay = y * ts + e; by = (y + 1) * ts - e; }
		else { ay = by = (y + 0.5 + d.y * 0.5) * ts; ax = x * ts + e; bx = (x + 1) * ts - e; }
		const ix = d.x * e, iy = d.y * e;
		const hcA = hm.heightNear(x, y, ax - ix, ay - iy), hcB = hm.heightNear(x, y, bx - ix, by - iy);

		if (!open) {
			// A wall block: from our (sloped) floor up to our ceiling
			if (wallMap && wallMap.hasTile(nx, ny)) {
				const tile = wallMap.data[ny][nx] - 1;
				const top = Math.max(Math.min(ceil, this.wallTop?.(nx, ny) ?? Infinity), hcA, hcB);
				this.band(out, x, y, d, 0, 1, hcA, hcB, top, top, wallMap.tiles, tile, wallMap.anims[tile] || null, light);
			}
			return;
		}

		// Riser up to the neighbouring floor, wherever that is higher than ours
		const hnA = hm.heightNear(nx, ny, ax + ix, ay + iy), hnB = hm.heightNear(nx, ny, bx + ix, by + iy);
		const dA = hnA - hcA, dB = hnB - hcB;
		if (dA > EPS || dB > EPS) {
			const tile = floorMap.data[ny][nx] - 1;
			const anim = floorMap.anims[tile] || null;
			if (dA > -EPS && dB > -EPS) {
				this.band(out, x, y, d, 0, 1, hcA, hcB, hnA, hnB, floorMap.tiles, tile, anim, light);
			}
			else {
				// The two floors cross along the edge: only the part where the
				// neighbour is higher gets a face
				const t = dA / (dA - dB), h = hcA + (hcB - hcA) * t;
				if (dA > 0) { this.band(out, x, y, d, 0, t, hcA, h, hnA, h, floorMap.tiles, tile, anim, light); }
				else { this.band(out, x, y, d, t, 1, h, hcB, h, hnB, floorMap.tiles, tile, anim, light); }
			}
		}

		// Drop down to a lower neighbouring ceiling
		if (ceilingMap && ceilingMap.hasTile(nx, ny) && ceilingMap.hasTile(x, y) && !this.slab?.(nx, ny)) {
			const cn = hm.ceilingAt(nx, ny);
			if (cn < ceil - EPS) {
				const tile = ceilingMap.data[ny][nx] - 1;
				this.vertical(
					out, (x + 0.5 + d.x * 0.5) * ts, (y + 0.5 + d.y * 0.5) * ts, ts, d, cn, ceil,
					ceilingMap.tiles, tile, ceilingMap.anims[tile] || null, light, 0, 1
				);
			}
		}
	}

	/**
	 * Adds an upright face on a tile edge whose lower and upper edges may be sloped:
	 * a wedge below, a regular (tile aligned) rectangle in the middle and a wedge on
	 * top.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param out - The list the new tiles are added to.
	 * @param x - Tile column of the cell.
	 * @param y - Tile row of the cell.
	 * @param d - Direction of the edge, a unit step on the map.
	 * @param f0 - Start of the face along the edge, as a fraction (0 = lower map coordinate).
	 * @param f1 - End of the face along the edge, as a fraction.
	 * @param loA - Height of the lower edge at `f0`, in world units.
	 * @param loB - Height of the lower edge at `f1`.
	 * @param hiA - Height of the upper edge at `f0`.
	 * @param hiB - Height of the upper edge at `f1`.
	 * @param image - The tileset to draw the face with.
	 * @param tileNumber - Tile number in that tileset, zero based.
	 * @param anim - Tile animation, or null.
	 * @param light - Light color of the face.
	 */
	private band(
		out: Tile[], x: number, y: number, d: { x: number; y: number }, f0: number, f1: number,
		loA: number, loB: number, hiA: number, hiB: number,
		image: DioramaImage, tileNumber: number, anim: Animation | null, light: Color
	): void {
		if (f1 - f0 < 0.001 || (hiA - loA <= EPS && hiB - loB <= EPS)) { return; }
		const ts = this.tilesize;
		const fm = (f0 + f1) / 2, length = (f1 - f0) * ts;
		const ex = d.x ? (x + 0.5 + d.x * 0.5) * ts : (x + fm) * ts;
		const ey = d.x ? (y + fm) * ts : (y + 0.5 + d.y * 0.5) * ts;
		const rot = d.y < 0 ? 0 : d.y > 0 ? Math.PI : d.x < 0 ? Math.PI / 2 : -Math.PI / 2;
		// Is end A on the left of the quad (its local -x)?
		const aLeft = d.y < 0 || d.x > 0;

		const wedge = (bA: number, bB: number, tA: number, tB: number): void => {
			const lo = Math.min(bA, bB), hi = Math.max(tA, tB);
			if (hi - lo <= EPS) { return; }
			const grid = Math.floor(lo / ts + EPS / ts) * ts;
			const tile = new Tile(image, tileNumber, ts);
			tile.quad.setSize(length, hi - lo);
			tile.quad.setPosition(ex, (lo + hi) / 2 - ts / 2, ey);
			tile.quad.setRotation(0, rot, 0);
			tile.setCrop(f0, Math.max(1 - (hi - grid) / ts, 0), f1, 1 - (lo - grid) / ts);
			if (aLeft) { tile.quad.setCornerLift(bA - lo, bB - lo, tA - hi, tB - hi); }
			else { tile.quad.setCornerLift(bB - lo, bA - lo, tB - hi, tA - hi); }
			tile.quad.setColor(light);
			tile.anim = anim;
			out.push(tile);
		};

		const loMax = Math.max(loA, loB), hiMin = Math.min(hiA, hiB);
		if (loMax <= hiMin + EPS) {
			if (Math.abs(loA - loB) > EPS) { wedge(loA, loB, loMax, loMax); }
			if (hiMin - loMax > EPS) {
				this.vertical(out, ex, ey, length, d, loMax, hiMin, image, tileNumber, anim, light, f0, f1);
			}
			if (Math.abs(hiA - hiB) > EPS) { wedge(hiMin, hiMin, hiA, hiB); }
		}
		else {
			wedge(loA, loB, hiA, hiB);
		}
	}

	/**
	 * Adds an upright face on a cell edge, visible from the cell. `d` points
	 * from the cell towards the edge; (ex, ey) is the center of the face on
	 * the map, `lo`..`hi` its vertical extent. The face is split at every multiple of
	 * the tilesize in height, so each piece shows (part of) one tile; nothing is added
	 * if `hi` is not above `lo`.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param out - The array the created tiles are appended to.
	 * @param ex - Horizontal map position of the center of the face, in pixels.
	 * @param ey - Vertical map position of the center of the face, in pixels.
	 * @param length - Length of the face along the edge, in pixels.
	 * @param d - Unit step, in tiles, from the cell towards the edge; sets the facing.
	 * @param lo - Height of the lower edge of the face, in world units.
	 * @param hi - Height of the upper edge of the face, in world units.
	 * @param image - The tileset image to texture the face with.
	 * @param tileNumber - The tile number on the image (0 based).
	 * @param anim - Animation for the tiles of the face, or null.
	 * @param light - The color the face is tinted with.
	 * @param u0 - Left edge of the part of the tile to show, as a fraction 0..1.
	 * @param u1 - Right edge of the part of the tile to show, as a fraction 0..1.
	 * @param rotation - Optional. Rotation of the face around the vertical axis, in radians;
	 * overrides the one derived from `d` (used for diagonal walls).
	 */
	private vertical(
		out: Tile[], ex: number, ey: number, length: number, d: { x: number; y: number },
		lo: number, hi: number, image: DioramaImage, tileNumber: number, anim: Animation | null,
		light: Color, u0: number, u1: number, rotation?: number
	): void {
		const ts = this.tilesize;
		const rot = rotation ?? (d.y < 0 ? 0 : d.y > 0 ? Math.PI : d.x < 0 ? Math.PI / 2 : -Math.PI / 2);

		// Split at the grid lines, so each piece shows (part of) one tile
		for (let z = lo; z < hi - EPS;) {
			const grid = Math.floor(z / ts + EPS / ts) * ts;
			const top = Math.min(hi, grid + ts);
			const tile = new Tile(image, tileNumber, ts);
			tile.quad.setSize(length, top - z);
			tile.quad.setPosition(ex, (z + top) / 2 - ts / 2, ey);
			tile.quad.setRotation(0, rot, 0);
			tile.setCrop(u0, 1 - (top - grid) / ts, u1, 1 - (z - grid) / ts);
			tile.quad.setColor(light);
			tile.anim = anim;
			out.push(tile);
			z = top;
		}
	}
}
