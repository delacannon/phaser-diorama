import type { MapData } from './TileMap.js';
import { DIRS, EPS, STAIRS } from './const.js';

/**
 * The data a HeightMap is created from. All grids are indexed `[y][x]` in tiles;
 * missing grids, rows or cells count as 0.
 *
 * @since 1.0.0
 */
export interface HeightMapOptions {
	/** Floor height per tile (multiplied by `scale`). */
	floor?: MapData;
	/**
	 * Ceiling offset per tile, relative to the default ceiling at `tilesize`
	 * (multiplied by `ceilingScale`).
	 */
	ceiling?: MapData;
	/**
	 * Stairs direction per tile, see STAIRS. A stairs tile rises to the floor height
	 * of the tile it ascends to.
	 */
	stairs?: MapData;
	/**
	 * Ramp direction per tile, with the values of STAIRS. A ramp tile rises to the floor
	 * height of the tile it ascends to, exactly like stairs, but is drawn as one smooth
	 * slope instead of steps. Where both are set the ramp wins.
	 */
	ramps?: MapData;
	/** World units per floor height value. Default: 1 */
	scale?: number;
	/** World units per ceiling value. Default: `scale` */
	ceilingScale?: number;
	/** Number of steps per stairs tile; values below 1 count as 1. Default: 4 */
	steps?: number;
}

/**
 * @classdesc
 * Per tile floor and ceiling heights - the "different heights" extension of
 * Diorama. All heights are in world units; 0 is the level of a regular
 * floor, `tilesize` the level of a regular ceiling.
 *
 * Stairs tiles rise from their own floor height to the floor height of the
 * tile they ascend to. They are drawn as real steps, while game logic
 * (`getFloorHeight()`) treats them as a ramp so movement stays smooth.
 *
 * The World creates a HeightMap when a level has a `floor` layer and a `heights`,
 * `ceilingHeights`, `stairs` or `ramps` layer or diagonal collision tiles, and exposes it as `world.heightMap`. Methods with `tx`/`ty`
 * parameters take tile positions, methods with `px`/`py` map positions in pixels.
 * To change heights at runtime use `World.setFloorHeight()` and
 * `World.setCeilingHeight()`, which also rebuild the affected geometry.
 *
 * @since 1.0.0
 */
export class HeightMap {
	/**
	 * Base floor height of every tile, in world units, indexed `ty * width + tx`. For a
	 * stairs tile this is the height at the low end of the stairs.
	 *
	 * @since 1.0.0
	 */
	readonly floor: Float32Array;
	/**
	 * Ceiling height of every tile, in world units above the base floor, indexed
	 * `ty * width + tx`. A regular ceiling is at `tilesize`.
	 *
	 * @since 1.0.0
	 */
	readonly ceiling: Float32Array;
	/**
	 * Stairs direction of every tile (a STAIRS value, 0 = no stairs), indexed
	 * `ty * width + tx`. Stairs that would not rise, because the tile they ascend to is
	 * not higher, are removed (set to 0) when the HeightMap is created.
	 *
	 * @since 1.0.0
	 */
	readonly stairs: Uint8Array;
	/**
	 * 1 for every stairs tile that is a smooth ramp instead of steps, 0 otherwise; one
	 * entry per tile, row by row.
	 *
	 * @since 1.0.0
	 */
	readonly ramp: Uint8Array;
	/**
	 * Total rise of each stairs tile, in world units: the difference between its own
	 * floor height and the floor height of the tile it ascends to. Indexed
	 * `ty * width + tx`; 0 for tiles without stairs.
	 *
	 * @since 1.0.0
	 */
	readonly rise: Float32Array;
	/**
	 * Number of steps each stairs tile is drawn with; at least 1.
	 *
	 * @since 1.0.0
	 */
	readonly steps: number;

	/**
	 * @param tilesize - Size of a tile in pixels; also the height of a regular ceiling,
	 * in world units.
	 * @param width - Width of the map, in tiles.
	 * @param height - Height of the map, in tiles.
	 * @param options - Optional. The height data and its scale. Default `{}`, which gives
	 * a flat map without stairs.
	 */
	constructor(
		public readonly tilesize: number,
		public readonly width: number,
		public readonly height: number,
		options: HeightMapOptions = {}
	) {
		const n = width * height;
		const scale = options.scale ?? 1;
		const ceilingScale = options.ceilingScale ?? scale;
		this.floor = new Float32Array(n);
		this.ceiling = new Float32Array(n).fill(tilesize);
		this.stairs = new Uint8Array(n);
		this.ramp = new Uint8Array(n);
		this.rise = new Float32Array(n);
		this.steps = Math.max(1, options.steps ?? 4);

		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				const i = y * width + x;
				this.floor[i] = (options.floor?.[y]?.[x] ?? 0) * scale;
				this.ceiling[i] = tilesize + (options.ceiling?.[y]?.[x] ?? 0) * ceilingScale;
				const ramp = options.ramps?.[y]?.[x] ?? 0;
				this.stairs[i] = ramp || (options.stairs?.[y]?.[x] ?? 0);
				this.ramp[i] = ramp ? 1 : 0;
			}
		}

		// Stairs rise to the floor of the tile they lead to
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				const i = y * width + x;
				const d = DIRS[this.stairs[i]];
				const rise = d && this.stairs[i] ? this.floorAt(x + d.x, y + d.y) - this.floor[i] : 0;
				if (rise > EPS) { this.rise[i] = rise; }
				else { this.stairs[i] = 0; this.ramp[i] = 0; }
			}
		}
	}

	/**
	 * Changes the floor height of a tile at runtime and recomputes the rise of stairs
	 * on that tile and on its four neighbours. This only changes the data: call
	 * `World.setFloorHeight()` instead to have the world rebuild the geometry as well.
	 * Does nothing for a position outside of the map.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile x position.
	 * @param ty - Tile y position.
	 * @param height - The new floor height in world units (not multiplied by the `scale`
	 * option).
	 */
	setFloor(tx: number, ty: number, height: number): void {
		if (!this.inMap(tx, ty)) { return; }
		this.floor[ty * this.width + tx] = height;
		// Stairs on or next to the tile rise to a different height now
		for (let k = 0; k <= 4; k++) {
			const x = tx + DIRS[k].x, y = ty + DIRS[k].y;
			if (this.isStairs(x, y)) {
				const i = y * this.width + x, d = DIRS[this.stairs[i]];
				this.rise[i] = Math.max(this.floorAt(x + d.x, y + d.y) - this.floor[i], 0);
			}
		}
	}

	/**
	 * Changes the ceiling height of a tile at runtime. This only changes the data: call
	 * `World.setCeilingHeight()` instead to have the world rebuild the geometry as well.
	 * Does nothing for a position outside of the map.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile x position.
	 * @param ty - Tile y position.
	 * @param height - The new ceiling height in world units above the base floor. This
	 * is the absolute height, not an offset to the regular ceiling as in the options.
	 */
	setCeiling(tx: number, ty: number, height: number): void {
		if (this.inMap(tx, ty)) { this.ceiling[ty * this.width + tx] = height; }
	}

	/**
	 * Checks whether a tile position is inside of the map.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param tx - Tile x position.
	 * @param ty - Tile y position.
	 *
	 * @returns True if the position is inside of the map.
	 */
	private inMap(tx: number, ty: number): boolean {
		return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
	}

	/**
	 * Returns the base floor height of a tile. For a stairs tile this is the height at
	 * the low end of the stairs.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile x position.
	 * @param ty - Tile y position.
	 *
	 * @returns The floor height in world units; 0 outside of the map.
	 */
	floorAt(tx: number, ty: number): number {
		return this.inMap(tx, ty) ? this.floor[ty * this.width + tx] : 0;
	}

	/**
	 * Returns the ceiling height of a tile.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile x position.
	 * @param ty - Tile y position.
	 *
	 * @returns The ceiling height in world units above the base floor; `tilesize`
	 * outside of the map.
	 */
	ceilingAt(tx: number, ty: number): number {
		return this.inMap(tx, ty) ? this.ceiling[ty * this.width + tx] : this.tilesize;
	}

	/**
	 * Checks whether a tile is a stairs tile.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile x position.
	 * @param ty - Tile y position.
	 *
	 * @returns True if the tile has stairs; false if not or if it is outside of the map.
	 */
	isStairs(tx: number, ty: number): boolean {
		return this.inMap(tx, ty) && this.stairs[ty * this.width + tx] !== 0;
	}

	/**
	 * The steepness of the stairs or ramp at a map position.
	 *
	 * @since 1.0.0
	 *
	 * @param px - Map x, in pixels.
	 * @param py - Map y, in pixels.
	 *
	 * @returns Rise per pixel travelled along the direction of ascent; 0 on flat tiles
	 * and outside of the map.
	 */
	slopeAt(px: number, py: number): number {
		const ts = this.tilesize;
		const tx = Math.floor(px / ts), ty = Math.floor(py / ts);
		if (!this.inMap(tx, ty)) { return 0; }
		const i = ty * this.width + tx;
		return this.stairs[i] ? this.rise[i] / ts : 0;
	}

	/**
	 * Tells if a tile is a ramp: a stairs tile drawn as one smooth slope.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 *
	 * @returns True for a ramp tile inside the map.
	 */
	isRamp(tx: number, ty: number): boolean {
		return this.inMap(tx, ty) && this.ramp[ty * this.width + tx] !== 0;
	}

	/**
	 * Turns a tile into stairs or a ramp, or back into a flat tile. Call
	 * `World.setStairs()` instead to have the geometry rebuilt, too.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 * @param dir - Direction of ascent, a value of STAIRS; `STAIRS.NONE` for a flat tile.
	 * @param ramp - True for a smooth ramp, false for steps.
	 */
	setStairs(tx: number, ty: number, dir: number, ramp: boolean): void {
		if (!this.inMap(tx, ty)) { return; }
		const i = ty * this.width + tx;
		const d = DIRS[dir];
		const rise = dir && d ? this.floorAt(tx + d.x, ty + d.y) - this.floor[i] : 0;
		this.stairs[i] = rise > EPS ? dir : 0;
		this.rise[i] = rise > EPS ? rise : 0;
		this.ramp[i] = rise > EPS && ramp ? 1 : 0;
	}

	/**
	 * Computes the progress (0..1) along the ascending direction of a stairs tile at a
	 * pixel position: 0 at the low edge of the tile, 1 at the high edge. Positions
	 * outside of the tile are clamped to that range.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param dir - The direction in which the stairs ascend, a STAIRS value other than NONE.
	 * @param tx - Tile x position of the stairs tile.
	 * @param ty - Tile y position of the stairs tile.
	 * @param px - Horizontal position on the map, in pixels.
	 * @param py - Vertical position on the map, in pixels.
	 *
	 * @returns The progress, from 0 to 1.
	 */
	private progress(dir: number, tx: number, ty: number, px: number, py: number): number {
		const ts = this.tilesize;
		const fx = px / ts - tx, fy = py / ts - ty;
		const t = dir === STAIRS.NORTH ? 1 - fy : dir === STAIRS.EAST ? fx : dir === STAIRS.SOUTH ? fy : 1 - fx;
		return t < 0 ? 0 : t > 1 ? 1 : t;
	}

	/**
	 * Returns the floor height at a pixel position. Stairs are a smooth ramp here, from
	 * the floor height of the stairs tile up to that of the tile they ascend to. This
	 * is what entities stand on.
	 *
	 * @since 1.0.0
	 *
	 * @param px - Horizontal position on the map, in pixels.
	 * @param py - Vertical position on the map, in pixels.
	 *
	 * @returns The floor height in world units; 0 outside of the map.
	 */
	getFloorHeight(px: number, py: number): number {
		const ts = this.tilesize;
		return this.heightNear(Math.floor(px / ts), Math.floor(py / ts), px, py);
	}

	/**
	 * Returns the floor height at a pixel position with stairs as discrete steps (as
	 * they are drawn). The first step is already one step height above the floor of the
	 * stairs tile, the last one is level with the tile the stairs ascend to.
	 *
	 * @since 1.0.0
	 *
	 * @param px - Horizontal position on the map, in pixels.
	 * @param py - Vertical position on the map, in pixels.
	 *
	 * @returns The height of the tread in world units; 0 outside of the map.
	 */
	getSteppedHeight(px: number, py: number): number {
		const ts = this.tilesize;
		const tx = Math.floor(px / ts), ty = Math.floor(py / ts);
		if (!this.inMap(tx, ty)) { return 0; }
		const i = ty * this.width + tx;
		const dir = this.stairs[i];
		if (!dir) { return this.floor[i]; }
		// A ramp has no steps: its drawn surface is the smooth one
		if (this.ramp[i]) { return this.floor[i] + this.rise[i] * this.progress(dir, tx, ty, px, py); }
		const step = Math.min(Math.floor(this.progress(dir, tx, ty, px, py) * this.steps), this.steps - 1);
		return this.floor[i] + (this.rise[i] * (step + 1)) / this.steps;
	}

	/**
	 * Returns the floor height of tile (tx, ty) at the point of that tile that is
	 * nearest to (px, py), with stairs as a smooth ramp. The position may lie outside of
	 * the tile. The CollisionMap uses this to decide whether a tile next to a moving box
	 * is low enough to step onto.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile x position.
	 * @param ty - Tile y position.
	 * @param px - Horizontal position on the map, in pixels.
	 * @param py - Vertical position on the map, in pixels.
	 *
	 * @returns The floor height in world units; 0 if the tile is outside of the map.
	 */
	heightNear(tx: number, ty: number, px: number, py: number): number {
		if (!this.inMap(tx, ty)) { return 0; }
		const i = ty * this.width + tx;
		const dir = this.stairs[i];
		return dir ? this.floor[i] + this.rise[i] * this.progress(dir, tx, ty, px, py) : this.floor[i];
	}

	/**
	 * Returns the ceiling height at a pixel position.
	 *
	 * @since 1.0.0
	 *
	 * @param px - Horizontal position on the map, in pixels.
	 * @param py - Vertical position on the map, in pixels.
	 *
	 * @returns The ceiling height in world units above the base floor; `tilesize`
	 * outside of the map.
	 */
	getCeilingHeight(px: number, py: number): number {
		const ts = this.tilesize;
		return this.ceilingAt(Math.floor(px / ts), Math.floor(py / ts));
	}
}
