import { CollisionMap, type TraceResult } from './CollisionMap.js';
import { DIAGONAL_CORNERS } from './const.js';
import type { HeightGeometry } from './HeightGeometry.js';
import { HeightMap } from './HeightMap.js';
import type { GeometryMap, Map as FloorMap } from './Map.js';
import type { MapData } from './TileMap.js';
import type { WallMap } from './WallMap.js';

/**
 * The maximum number of storeys a level can stack (see `LevelData.storeys`).
 *
 * @since 1.1.0
 */
export const MAX_STOREYS = 8;

/**
 * One storey of a level with several storeys: the complete set of maps of one floor
 * level of a building, built from one entry of `LevelData.storeys`. Every storey has its
 * own height map; the heights in it are absolute (world units above the base floor of
 * the whole level), so a storey stacked above another one has floor heights at about
 * the ceiling of the one below.
 *
 * @since 1.1.0
 */
export interface Storey {
	/** Index of the storey in `World.storeys`, 0 for the lowest one. */
	readonly index: number;
	/** The floor map of the storey. Its tiles mark where the storey has a floor. */
	readonly floorMap: FloorMap;
	/** The ceiling map, or null if the storey has no `ceiling` layer. */
	readonly ceilingMap: FloorMap | null;
	/** The wall map, or null if the storey has no `walls` layer. */
	readonly wallMap: WallMap | null;
	/** The collision map; solid tiles count as part of the storey (they block). */
	readonly collisionMap: CollisionMap;
	/** The floor and ceiling heights and the stairs of the storey. */
	readonly heightMap: HeightMap;
	/** The upright faces of the storey: walls, risers, steps, drops. */
	readonly heightGeometry: HeightGeometry;
	/** All geometry maps of the storey that are drawn. */
	readonly maps: GeometryMap[];
}

/**
 * @classdesc
 * Chooses, for every tile, which storey of a stacked level a box at a given height
 * is in. Shared by the `StackedHeightMap` and the `StackedCollisionMap`, which hand
 * every query on to the height map and collision map of that storey.
 *
 * A storey "exists" at a tile when it has a floor tile or a solid collision tile
 * there. Of the storeys that exist at a tile, the box is in the highest one whose
 * floor is at most `refZ + refStep` and whose lower neighbour's ceiling (the next
 * lower storey that exists at that tile) is not above the box. Walking up a staircase
 * that leads to the floor of the storey above therefore moves the box into that
 * storey, a box under a slab stays in the room below it, and a box that falls
 * through a hole lands in the storey below.
 *
 * @since 1.1.0
 */
export class StoreyStack {
	/**
	 * The height of the box the next queries are for, in world units: the `z` of the
	 * current trace, set by `StackedCollisionMap.trace()`.
	 *
	 * @since 1.1.0
	 */
	refZ = 0;
	/**
	 * How far above `refZ` a floor may be and still be stepped on, in world units.
	 *
	 * @since 1.1.0
	 */
	refStep = 0;
	/**
	 * The storey that the height changing calls (`setFloor()`, `setCeiling()`,
	 * `setStairs()`) and `World.setTile()` / `setSolid()` act on.
	 *
	 * @since 1.1.0
	 */
	editStorey = 0;

	/**
	 * @param storeys - The storeys, lowest first.
	 */
	constructor(readonly storeys: Storey[]) {}

	/**
	 * True if a storey has a floor tile or a solid collision tile at a tile position.
	 *
	 * @since 1.1.0
	 *
	 * @param s - The storey.
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 *
	 * @returns True if the storey exists there.
	 */
	exists(s: Storey, tx: number, ty: number): boolean {
		return s.floorMap.hasTile(tx, ty) || !!s.collisionMap.data[ty]?.[tx];
	}

	/**
	 * Returns the storey a box at `refZ` is in at a tile position, see the class
	 * description. If no storey matches, the lowest storey that exists there is
	 * returned (its floor is then too high to step on, so it blocks); if no storey
	 * exists at all, null.
	 *
	 * @since 1.1.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 *
	 * @returns The storey, or null.
	 */
	pick(tx: number, ty: number): Storey | null {
		const storeys = this.storeys;
		const top = this.refZ + this.refStep + 0.001;
		let best: Storey | null = null, lowest: Storey | null = null;
		let lowerCeiling = -Infinity;
		for (let i = 0; i < storeys.length; i++) {
			const s = storeys[i];
			if (!this.exists(s, tx, ty)) { continue; }
			if (!lowest) { lowest = s; }
			if (s.heightMap.floorAt(tx, ty) <= top && this.refZ >= lowerCeiling - 0.5) { best = s; }
			// Only an open tile has a ceiling that a box has to be above; a solid block
			// of a lower storey does not keep boxes out of the storeys above it
			if (s.floorMap.hasTile(tx, ty) && !s.collisionMap.data[ty]?.[tx]) {
				lowerCeiling = s.heightMap.ceilingAt(tx, ty);
			}
		}
		return best ?? lowest;
	}

	/**
	 * The storey the edit calls act on (`editStorey`, clamped to the stack).
	 *
	 * @since 1.1.0
	 *
	 * @returns The storey.
	 */
	edited(): Storey {
		const i = Math.min(Math.max(this.editStorey | 0, 0), this.storeys.length - 1);
		return this.storeys[i];
	}
}

/**
 * @classdesc
 * The height map of a level with several storeys. Every query is answered by the
 * height map of the storey that `StoreyStack.pick()` selects for the tile, for a box at
 * the stack's `refZ`. Set as `World.heightMap` and as the height map of the
 * `StackedCollisionMap`; entity physics use it unchanged.
 *
 * @since 1.1.0
 */
export class StackedHeightMap extends HeightMap {
	/**
	 * @param stack - The storeys and the reference height of the queries.
	 * @param tilesize - Size of a tile, in pixels.
	 * @param width - Width of the level, in tiles.
	 * @param height - Height of the level, in tiles.
	 */
	constructor(readonly stack: StoreyStack, tilesize: number, width: number, height: number) {
		super(tilesize, width, height);
	}

	/**
	 * The height map of the storey picked at a tile, or null if no storey exists there.
	 *
	 * @internal
	 */
	private at(tx: number, ty: number): HeightMap | null {
		return this.stack.pick(tx, ty)?.heightMap ?? null;
	}

	/**
	 * Returns the base floor height of a tile in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override floorAt(tx: number, ty: number): number {
		return this.at(tx, ty)?.floorAt(tx, ty) ?? 0;
	}

	/**
	 * Returns the ceiling height of a tile in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override ceilingAt(tx: number, ty: number): number {
		return this.at(tx, ty)?.ceilingAt(tx, ty) ?? this.tilesize;
	}

	/**
	 * True if the tile is stairs or a ramp in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override isStairs(tx: number, ty: number): boolean {
		return this.at(tx, ty)?.isStairs(tx, ty) ?? false;
	}

	/**
	 * True if the tile is a ramp in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override isRamp(tx: number, ty: number): boolean {
		return this.at(tx, ty)?.isRamp(tx, ty) ?? false;
	}

	/**
	 * Returns the slope at a pixel position in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override slopeAt(px: number, py: number): number {
		const ts = this.tilesize;
		return this.at(Math.floor(px / ts), Math.floor(py / ts))?.slopeAt(px, py) ?? 0;
	}

	/**
	 * Returns the floor height at a pixel position in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override getFloorHeight(px: number, py: number): number {
		const ts = this.tilesize;
		return this.at(Math.floor(px / ts), Math.floor(py / ts))?.getFloorHeight(px, py) ?? 0;
	}

	/**
	 * Returns the drawn (stepped) floor height at a pixel position in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override getSteppedHeight(px: number, py: number): number {
		const ts = this.tilesize;
		return this.at(Math.floor(px / ts), Math.floor(py / ts))?.getSteppedHeight(px, py) ?? 0;
	}

	/**
	 * Returns the floor height of a tile near a pixel position in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override heightNear(tx: number, ty: number, px: number, py: number): number {
		return this.at(tx, ty)?.heightNear(tx, ty, px, py) ?? 0;
	}

	/**
	 * Returns the ceiling height at a pixel position in the storey picked there. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override getCeilingHeight(px: number, py: number): number {
		const ts = this.tilesize;
		return this.at(Math.floor(px / ts), Math.floor(py / ts))?.getCeilingHeight(px, py) ?? this.tilesize;
	}

	/**
	 * Changes the floor height of a tile of the edited storey (`StoreyStack.editStorey`). See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override setFloor(tx: number, ty: number, height: number): void {
		this.stack.edited().heightMap.setFloor(tx, ty, height);
	}

	/**
	 * Changes the ceiling height of a tile of the edited storey (`StoreyStack.editStorey`). See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override setCeiling(tx: number, ty: number, height: number): void {
		this.stack.edited().heightMap.setCeiling(tx, ty, height);
	}

	/**
	 * Changes the stairs of a tile of the edited storey (`StoreyStack.editStorey`). See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override setStairs(tx: number, ty: number, dir: number, ramp: boolean): void {
		this.stack.edited().heightMap.setStairs(tx, ty, dir, ramp);
	}
}

/**
 * @classdesc
 * The collision map of a level with several storeys. Before each trace it fills its
 * own `data`, around the area the box moves through, with the collision tiles of the
 * storey that the box is in at each tile (see `StoreyStack.pick()`); a tile where no
 * storey exists is solid. Heights come from the `StackedHeightMap`. Set as
 * `World.collisionMap`; entity physics and `canSee()` use it unchanged.
 *
 * @since 1.1.0
 */
export class StackedCollisionMap extends CollisionMap {
	/**
	 * @param stack - The storeys.
	 * @param tilesize - Size of a tile, in pixels.
	 * @param width - Width of the level, in tiles.
	 * @param height - Height of the level, in tiles.
	 */
	constructor(readonly stack: StoreyStack, tilesize: number, width: number, height: number) {
		super(tilesize, Array.from({ length: height }, () => new Array<number>(width).fill(0)));
		// Trace in small steps if any storey has diagonal walls
		const diagonals = stack.storeys.some(s => s.collisionMap.data.some(r => r.some(t => !!DIAGONAL_CORNERS[t])));
		(this as { hasDiagonals: boolean }).hasDiagonals = diagonals;
	}

	/**
	 * Writes the collision tiles of the picked storeys into `data` for a rectangle of
	 * tiles.
	 *
	 * @internal
	 */
	private compose(x0: number, y0: number, x1: number, y1: number): void {
		const stack = this.stack, data = this.data;
		x0 = Math.max(x0, 0); y0 = Math.max(y0, 0);
		x1 = Math.min(x1, this.width - 1); y1 = Math.min(y1, this.height - 1);
		for (let ty = y0; ty <= y1; ty++) {
			const row = data[ty];
			for (let tx = x0; tx <= x1; tx++) {
				const s = stack.pick(tx, ty);
				row[tx] = s ? s.collisionMap.data[ty][tx] : 1;
			}
		}
	}

	/**
	 * Composes the collision tiles of the storeys a box at `z` is in around the move, then traces as `CollisionMap.trace()` does. See the overridden method for the parameters.
	 *
	 * @since 1.1.0
	 */
	override trace(
		x: number, y: number, vx: number, vy: number, objectWidth: number, objectHeight: number,
		z = 0, stepHeight = 0, bodyHeight = 0
	): TraceResult {
		const stack = this.stack, ts = this.tilesize;
		stack.refZ = z;
		stack.refStep = stepHeight;
		this.compose(
			Math.floor((Math.min(x, x + vx) - 1) / ts) - 1, Math.floor((Math.min(y, y + vy) - 1) / ts) - 1,
			Math.floor((Math.max(x, x + vx) + objectWidth + 1) / ts) + 1,
			Math.floor((Math.max(y, y + vy) + objectHeight + 1) / ts) + 1
		);
		return super.trace(x, y, vx, vy, objectWidth, objectHeight, z, stepHeight, bodyHeight);
	}
}

/**
 * Builds the map data of the area that is open in any storey: a tile is 1 where at
 * least one storey has a floor tile. Used as the fill map of the culled sectors.
 *
 * @since 1.1.0
 * @internal
 *
 * @param floors - The floor layer data of all storeys.
 * @param width - Width of the level, in tiles.
 * @param height - Height of the level, in tiles.
 *
 * @returns The union map data.
 */
export function unionFloor(floors: MapData[], width: number, height: number): MapData {
	const out: MapData = [];
	for (let y = 0; y < height; y++) {
		const row = new Array<number>(width).fill(0);
		for (const f of floors) {
			const r = f[y];
			if (!r) { continue; }
			for (let x = 0; x < width; x++) { if (r[x]) { row[x] = 1; } }
		}
		out.push(row);
	}
	return out;
}
