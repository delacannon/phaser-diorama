import type { HeightMap } from './HeightMap.js';
import { type MapData, TileMap } from './TileMap.js';
import { DIAGONAL_CORNERS, type DiagonalCorner } from './const.js';

/**
 * The result of `CollisionMap.trace()`: where a moved box ends up and what it hit.
 * The shape matches the trace result of Impact's `ig.CollisionMap`.
 *
 * @since 1.0.0
 */
export interface TraceResult {
	/**
	 * Whether the box was stopped on the x and/or y axis of the map. `slope` is set when
	 * the box was pushed out of a diagonal wall (see DIAGONAL) instead: it holds the unit
	 * normal of that wall, pointing away from its solid side, and the box may slide on.
	 */
	collision: { x: boolean; y: boolean; slope: false | { nx: number; ny: number } };
	/** Map position (top left corner of the box, in pixels) after the move. */
	pos: { x: number; y: number };
	/**
	 * The value of the tile that stopped the box on each axis, 0 if there was no collision
	 * on that axis. Tiles that only block because of their height report 1.
	 */
	tile: { x: number; y: number };
}

/**
 * @classdesc
 * Tile based collision map, a port of Impact's `ig.CollisionMap` trace
 * algorithm. Every non-zero tile is solid, except the diagonal tiles of DIAGONAL,
 * of which only one triangular half is solid.
 *
 * With a `heightMap` assigned, tiles also block when their floor is more than
 * `stepHeight` above the traced box (`z`) or when there is not enough room
 * below their ceiling for a box of `bodyHeight`.
 *
 * The World creates one from the `collision` layer of a level and keeps it in
 * `World.collisionMap`; entities move through it with `trace()`.
 *
 * NOTE: for speed, `trace()` returns the same result object on every call.
 * Copy the values if you need to keep them around.
 *
 * @since 1.0.0
 */
export class CollisionMap extends TileMap {
	/**
	 * A map without any collisions: its `trace()` always moves the box by the full
	 * distance. It is what `World.collisionMap` holds while no level with a collision
	 * layer is loaded. It has no tiles (width and height 0).
	 *
	 * @since 1.0.0
	 */
	static readonly staticNoCollision: CollisionMap = new (class extends CollisionMap {
		/**
		 * Moves the box by the full (vx, vy) without testing anything.
		 *
		 * @since 1.0.0
		 * @override
		 *
		 * @param x - Horizontal map position of the box, in pixels.
		 * @param y - Vertical map position of the box, in pixels.
		 * @param vx - Distance to move on the x axis, in pixels.
		 * @param vy - Distance to move on the y axis, in pixels.
		 *
		 * @returns The shared result object with `pos` = (x + vx, y + vy) and no collision.
		 */
		override trace(x: number, y: number, vx: number, vy: number): TraceResult {
			const res = this.res;
			res.collision.x = res.collision.y = false;
			res.pos.x = x + vx;
			res.pos.y = y + vy;
			res.tile.x = res.tile.y = 0;
			return res;
		}
	})(1, []);

	/**
	 * Optional floor/ceiling heights that take part in the trace. Null for a flat level:
	 * then only the tiles of `data` block. The World assigns it when the level has
	 * height layers.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	heightMap: HeightMap | null = null;

	/**
	 * The `z` (height of the box above the base floor) of the trace in progress.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private traceZ = 0;

	/**
	 * The `stepHeight` of the trace in progress.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private traceStepHeight = 0;

	/**
	 * The `bodyHeight` of the trace in progress.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private traceBody = 0;

	/**
	 * The one result object that every `trace()` call fills in and returns.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	protected readonly res: TraceResult = {
		collision: { x: false, y: false, slope: false },
		pos: { x: 0, y: 0 },
		tile: { x: 0, y: 0 }
	};

	/**
	 * @param tilesize - Edge length of a tile in pixels.
	 * @param data - The collision tiles as `data[tileY][tileX]`: 0 = passable, anything
	 * else = solid. The array is used as is, not copied.
	 */
	constructor(tilesize: number, data: MapData) {
		super(tilesize, data);
		this.hasDiagonals = data.some(row => row.some(t => !!DIAGONAL_CORNERS[t]));
	}

	/**
	 * True if the map had diagonal tiles (see DIAGONAL) when it was created. Traces
	 * then advance in steps of an eighth of a tile instead of a whole one, so that fast
	 * boxes and lines of sight can not skip the thin ends of a diagonal wall.
	 *
	 * @since 1.0.0
	 */
	readonly hasDiagonals: boolean;

	/**
	 * Tile position of the block that stopped the box on the x axis in the current step.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly blockX = { x: -1, y: -1 };
	/**
	 * Tile position of the block that stopped the box on the y axis in the current step.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly blockY = { x: -1, y: -1 };

	/**
	 * Moves a box of the given size from (x, y) by (vx, vy) and reports where it ends up.
	 * The box stops at the edge of the first blocking tile, separately for each axis (the
	 * x axis is resolved first), so it slides along walls. Movements longer than a tile
	 * are split into steps of at most one tile, so fast boxes do not tunnel through walls.
	 * Outside of the map nothing blocks.
	 *
	 * The three height parameters only matter when a `heightMap` is assigned.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal map position of the box (its left edge), in pixels.
	 * @param y - Vertical map position of the box (its top edge), in pixels.
	 * @param vx - Distance to move on the x axis, in pixels (not a velocity per second).
	 * @param vy - Distance to move on the y axis, in pixels.
	 * @param objectWidth - Size of the box on the x axis, in pixels.
	 * @param objectHeight - Size of the box on the y axis of the map, in pixels.
	 * @param z - Height of the bottom of the box above the base floor, in world units.
	 * Default 0.
	 * @param stepHeight - A tile blocks when its floor is more than this above `z`, in
	 * world units. Default 0.
	 * @param bodyHeight - Vertical extent of the box, in world units. A tile blocks when
	 * there is less room than this between its ceiling and the higher of its floor and
	 * `z`. 0 = no headroom test. Default 0.
	 *
	 * @returns The result, which is the same object on every call; copy what you need
	 * to keep.
	 */
	trace(
		x: number, y: number, vx: number, vy: number, objectWidth: number, objectHeight: number,
		z = 0, stepHeight = 0, bodyHeight = 0
	): TraceResult {
		const res = this.res;
		this.traceZ = z;
		this.traceStepHeight = stepHeight;
		this.traceBody = bodyHeight;
		res.collision.x = res.collision.y = false;
		res.collision.slope = false;
		res.pos.x = x;
		res.pos.y = y;
		res.tile.x = res.tile.y = 0;

		// Break the movement down into steps no larger than one tile (an eighth of a
		// tile with diagonal walls, whose solid half gets arbitrarily thin)
		const maxStep = this.hasDiagonals ? this.tilesize / 8 : this.tilesize;
		const steps = Math.ceil((Math.max(Math.abs(vx), Math.abs(vy)) + 0.1) / maxStep);
		if (steps > 1) {
			let sx = vx / steps, sy = vy / steps;
			for (let i = 0; i < steps && (sx || sy); i++) {
				this.traceStep(x, y, sx, sy, objectWidth, objectHeight);
				x = res.pos.x;
				y = res.pos.y;
				if (res.collision.x) { sx = 0; }
				if (res.collision.y) { sy = 0; }
			}
		}
		else {
			this.traceStep(x, y, vx, vy, objectWidth, objectHeight);
		}
		return res;
	}

	/**
	 * Returns the blocking tile value at a tile position (0 = passable) for the current
	 * trace. A solid tile returns its value from `data`. With a height map, a passable
	 * tile returns 1 if its floor is too high to step on or its headroom is too low
	 * (see `trace()`). The tile position has to be inside the map.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param tileX - Tile column.
	 * @param tileY - Tile row.
	 * @param cx - Horizontal map position of the center of the box, in pixels. On a
	 * stairs tile the floor height is taken at the point of the tile nearest to it.
	 * @param cy - Vertical map position of the center of the box, in pixels.
	 * @param ox - Horizontal map position of the center of the box before the move.
	 * @param oy - Vertical map position of the center of the box before the move.
	 *
	 * @returns 0 if the box can enter the tile, otherwise a non-zero tile value.
	 */
	private blocked(tileX: number, tileY: number, cx: number, cy: number, ox: number, oy: number): number {
		const t = this.data[tileY][tileX];
		// Diagonal tiles are half open; their solid half is handled by resolveDiagonals()
		if (t && !DIAGONAL_CORNERS[t]) { return t; }
		const hm = this.heightMap;
		if (hm) {
			// A step too high to climb?
			let h = hm.heightNear(tileX, tileY, cx, cy);
			let z = this.traceZ;
			// On stairs and ramps the step to climb is the one at the edge that is
			// crossed, not the height gained within this move: a fast box must not be
			// stopped by the slope itself. So compare the target tile at the side the
			// box comes from...
			if (hm.isStairs(tileX, tileY)) {
				h = Math.min(h, hm.heightNear(tileX, tileY, ox, oy));
			}
			// ...with the tile it comes from at the side it leaves it
			const ts = this.tilesize;
			const fromX = Math.floor(ox / ts), fromY = Math.floor(oy / ts);
			if (hm.isStairs(fromX, fromY)) {
				z = Math.max(z, hm.heightNear(fromX, fromY, cx, cy));
			}
			if (h - z > this.traceStepHeight + 0.001) { return 1; }
			// Not enough headroom?
			if (this.traceBody > 0 && hm.ceilingAt(tileX, tileY) - Math.max(h, z) < this.traceBody) { return 1; }
		}
		return 0;
	}

	/**
	 * Performs one step of a trace, of at most one tile in length. Adds (vx, vy) to
	 * `res.pos`, then tests the column of tiles at the leading edge on the x axis and the
	 * row of tiles at the leading edge on the y axis; on a hit it sets the collision flag
	 * and tile of that axis and moves `res.pos` back to the edge of the blocking tile.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param x - Horizontal map position of the box before the step, in pixels.
	 * @param y - Vertical map position of the box before the step, in pixels.
	 * @param vx - Distance to move on the x axis, in pixels.
	 * @param vy - Distance to move on the y axis, in pixels.
	 * @param width - Size of the box on the x axis, in pixels.
	 * @param height - Size of the box on the y axis of the map, in pixels.
	 * @param retry - Internal: true for the second attempt along a diagonal wall.
	 */
	private traceStep(
		x: number, y: number, vx: number, vy: number, width: number, height: number, retry = false
	): void {
		const res = this.res, ts = this.tilesize;
		res.pos.x += vx;
		res.pos.y += vy;
		let hitX = false, hitY = false;

		// Horizontal collision (walls)
		if (vx) {
			const pxOffsetX = vx > 0 ? width : 0;
			const tileOffsetX = vx < 0 ? ts : 0;
			const firstTileY = Math.max(Math.floor(y / ts), 0);
			const lastTileY = Math.min(Math.ceil((y + height) / ts), this.height);
			const tileX = Math.floor((res.pos.x + pxOffsetX) / ts);

			if (tileX >= 0 && tileX < this.width) {
				for (let tileY = firstTileY; tileY < lastTileY; tileY++) {
					const t = this.blocked(tileX, tileY, res.pos.x + width / 2, y + height / 2, x + width / 2, y + height / 2);
					if (t) {
						res.collision.x = hitX = true;
						this.blockX.x = tileX; this.blockX.y = tileY;
						res.tile.x = t;
						res.pos.x = tileX * ts - pxOffsetX + tileOffsetX;
						break;
					}
				}
			}
		}

		// Vertical collision (on the 2D map)
		if (vy) {
			const pxOffsetY = vy > 0 ? height : 0;
			const tileOffsetY = vy < 0 ? ts : 0;
			const firstTileX = Math.max(Math.floor(res.pos.x / ts), 0);
			const lastTileX = Math.min(Math.ceil((res.pos.x + width) / ts), this.width);
			const tileY = Math.floor((res.pos.y + pxOffsetY) / ts);

			if (tileY >= 0 && tileY < this.height) {
				for (let tileX = firstTileX; tileX < lastTileX; tileX++) {
					const t = this.blocked(tileX, tileY, res.pos.x + width / 2, res.pos.y + height / 2, x + width / 2, y + height / 2);
					if (t) {
						res.collision.y = hitY = true;
						this.blockY.x = tileX; this.blockY.y = tileY;
						res.tile.y = t;
						res.pos.y = tileY * ts - pxOffsetY + tileOffsetY;
						break;
					}
				}
			}
		}

		this.resolveDiagonals(width, height);

		// A box that slides along a diagonal wall passes the corners of the wall blocks
		// behind it exactly. The axis by axis test above sees that as running into
		// such a block and stops the box. If that happened, move along the wall instead.
		if (!retry && this.hasDiagonals && (hitX || hitY)) {
			const d = this.touchedDiagonal(x, y, width, height, hitX, hitY);
			if (d) {
				// Unit vector along the wall, and the part of the move in that direction
				const tx = d.sy * Math.SQRT1_2, ty = -d.sx * Math.SQRT1_2;
				const along = vx * tx + vy * ty;
				if (Math.abs(along) > 0.0001) {
					res.pos.x = x;
					res.pos.y = y;
					if (hitX) { res.collision.x = false; }
					if (hitY) { res.collision.y = false; }
					this.traceStep(x, y, tx * along, ty * along, width, height, true);
					const n = this.slopeNormal;
					n.nx = -d.sx * Math.SQRT1_2;
					n.ny = -d.sy * Math.SQRT1_2;
					res.collision.slope = n;
				}
			}
		}
	}

	/**
	 * Finds a diagonal tile the box touches (lies against the wall of) whose wall block
	 * on the solid side is the one that just stopped the box.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param x - Left edge of the box before the step, in pixels.
	 * @param y - Top edge of the box before the step, in pixels.
	 * @param width - Width of the box, in pixels.
	 * @param height - Height (depth on the map) of the box, in pixels.
	 * @param hitX - True if the box was stopped on the x axis (by `blockX`).
	 * @param hitY - True if the box was stopped on the y axis (by `blockY`).
	 *
	 * @returns The solid corner of that diagonal tile, or null.
	 */
	private touchedDiagonal(
		x: number, y: number, width: number, height: number, hitX: boolean, hitY: boolean
	): DiagonalCorner | null {
		const ts = this.tilesize, data = this.data;
		const x0 = Math.max(Math.floor((x - 1) / ts), 0), y0 = Math.max(Math.floor((y - 1) / ts), 0);
		const x1 = Math.min(Math.floor((x + width + 1) / ts), this.width - 1);
		const y1 = Math.min(Math.floor((y + height + 1) / ts), this.height - 1);

		for (let ty = y0; ty <= y1; ty++) {
			for (let tx = x0; tx <= x1; tx++) {
				const d = DIAGONAL_CORNERS[data[ty][tx]];
				if (!d) { continue; }
				// Was the box stopped by one of the two blocks behind this wall?
				const behind = (b: { x: number; y: number }): boolean =>
					(b.x === tx + d.sx && b.y === ty) || (b.x === tx && b.y === ty + d.sy);
				if (!((hitX && behind(this.blockX)) || (hitY && behind(this.blockY)))) { continue; }

				// Distance of the box's deepest corner from the wall line (see resolveDiagonals)
				const left = tx * ts, top = ty * ts;
				const cx = Math.min(Math.max(d.sx > 0 ? x + width : x, left), left + ts);
				const cy = Math.min(Math.max(d.sy > 0 ? y + height : y, top), top + ts);
				const fx = d.sx > 0 ? (cx - left) / ts : (left + ts - cx) / ts;
				const fy = d.sy > 0 ? (cy - top) / ts : (top + ts - cy) / ts;
				if ((fx + fy - 1) * ts > -3) { return d; }
			}
		}
		return null;
	}

	/**
	 * Tells if a tile is a diagonal wall.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 *
	 * @returns The solid corner of the tile, or null if it is not a diagonal tile.
	 */
	diagonalAt(tx: number, ty: number): DiagonalCorner | null {
		if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) { return null; }
		return DIAGONAL_CORNERS[this.data[ty][tx]] ?? null;
	}

	/**
	 * Scratch object for the normal reported in `collision.slope`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly slopeNormal = { nx: 0, ny: 0 };

	/**
	 * Pushes the traced box out of the solid half of every diagonal tile it overlaps,
	 * straight away from the wall, so that it slides along it.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param width - Width of the box, in pixels.
	 * @param height - Height (depth on the map) of the box, in pixels.
	 */
	private resolveDiagonals(width: number, height: number): void {
		const res = this.res, ts = this.tilesize, data = this.data;
		const x0 = Math.max(Math.floor(res.pos.x / ts), 0), y0 = Math.max(Math.floor(res.pos.y / ts), 0);
		const x1 = Math.min(Math.floor((res.pos.x + width) / ts), this.width - 1);
		const y1 = Math.min(Math.floor((res.pos.y + height) / ts), this.height - 1);

		for (let ty = y0; ty <= y1; ty++) {
			for (let tx = x0; tx <= x1; tx++) {
				const d = DIAGONAL_CORNERS[data[ty][tx]];
				if (!d) { continue; }

				// The corner of the box that reaches deepest towards the solid corner,
				// limited to the tile
				const left = tx * ts, top = ty * ts;
				const cx = Math.min(Math.max(d.sx > 0 ? res.pos.x + width : res.pos.x, left), left + ts);
				const cy = Math.min(Math.max(d.sy > 0 ? res.pos.y + height : res.pos.y, top), top + ts);
				// How far it is from the open corner towards the solid one, per axis (0..1);
				// the wall is where both add up to 1
				const fx = d.sx > 0 ? (cx - left) / ts : (left + ts - cx) / ts;
				const fy = d.sy > 0 ? (cy - top) / ts : (top + ts - cy) / ts;
				const depth = fx + fy - 1;
				if (depth > 0.0001) {
					const push = (depth * ts) / 2;
					res.pos.x -= d.sx * push;
					res.pos.y -= d.sy * push;
					const n = this.slopeNormal;
					n.nx = -d.sx * Math.SQRT1_2;
					n.ny = -d.sy * Math.SQRT1_2;
					res.collision.slope = n;
				}
			}
		}
	}
}
