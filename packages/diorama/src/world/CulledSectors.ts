import type { Renderer } from '../renderer/Renderer.js';
import type { GeometryMap } from './Map.js';
import type { Tile } from './Tile.js';
import type { TileMap } from './TileMap.js';
import { TileMesh } from './TileMesh.js';

/**
 * What CulledSectors needs to know about an entity. `Entity` satisfies this interface.
 *
 * @since 1.0.0
 */
export interface SectorEntity {
	/** Map position of the top left corner of the entity, in pixels. */
	pos: { x: number; y: number };
	/** Size of the entity on the map, in pixels. Its center decides the sector it is in. */
	size: { x: number; y: number };
	/**
	 * Draw order. Entities with 0 are drawn first, sector by sector; all others are drawn
	 * afterwards, sorted from the lowest to the highest value.
	 */
	zIndex: number;

	/**
	 * Draws the entity. Called once per frame while the sector of the entity is visible.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer to draw with.
	 */
	draw(renderer: Renderer): void;

	/**
	 * Column of the sector the entity is registered in, in sectors; null if in none.
	 *
	 * @internal
	 */
	__sectorX: number | null;
	/**
	 * Row of the sector the entity is registered in, in sectors; null if in none.
	 *
	 * @internal
	 */
	__sectorY: number | null;
	/**
	 * Index of the entity in the `entities` array of its sector; -1 if it is in none.
	 *
	 * @internal
	 */
	__sectorIndex: number;
}

/**
 * An opening between two neighbouring sectors: an axis aligned line segment on a
 * sector edge, along which both sides have tiles in the fill map. Each portal is
 * stored once in both sectors, each copy pointing to the other sector.
 *
 * @since 1.0.0
 */
export interface Portal {
	/** Map x of the start of the segment, in pixels. */
	x1: number;
	/** Map y of the start of the segment, in pixels. */
	y1: number;
	/** Map x of the end of the segment, in pixels; never smaller than `x1`. */
	x2: number;
	/** Map y of the end of the segment, in pixels; never smaller than `y1`. */
	y2: number;
	/** The sector that is seen through this portal. */
	to: Sector;
}

/**
 * One square cell of `sectorSize` x `sectorSize` tiles of a CulledSectors map, with
 * the mesh of its world geometry and the entities currently in it.
 *
 * @since 1.0.0
 */
export interface Sector {
	/** Running number of the sector, in order of creation, starting at 0. */
	id: number;
	/** Column of the sector, in sectors (tile column / sectorSize). */
	x: number;
	/** Row of the sector, in sectors (tile row / sectorSize). */
	y: number;
	/** The portals leading to neighbouring sectors. */
	portals: Portal[];
	/** The combined geometry of all geometry maps inside this sector. */
	world: TileMesh;
	/** The entities whose center is in this sector, in no particular order. */
	entities: SectorEntity[];
	/** Frame stamp of the last traversal that reached this sector; -1 if none did yet. */
	visibleStamp: number;
}

/**
 * The maximum number of portals the traversal looks through in a row, as a guard
 * against endless recursion.
 *
 * @since 1.0.0
 * @internal
 */
const MAX_DEPTH = 64;

/**
 * Tells on which side of the line from (rsx, rsy) through (rex, rey) the point (x, y)
 * lies, as the 2D cross product of the two.
 *
 * @since 1.0.0
 * @internal
 *
 * @param x - Map x of the point.
 * @param y - Map y of the point.
 * @param rsx - Map x of the start of the line.
 * @param rsy - Map y of the start of the line.
 * @param rex - Map x of a second point on the line.
 * @param rey - Map y of a second point on the line.
 *
 * @returns A positive value on one side of the line, a negative value on the other and
 * 0 for a point on the line.
 */
function side(x: number, y: number, rsx: number, rsy: number, rex: number, rey: number): number {
	return (y - rsy) * (rex - rsx) - (x - rsx) * (rey - rsy);
}

/**
 * Sort comparator that orders entities by ascending `zIndex`.
 *
 * @since 1.0.0
 * @internal
 *
 * @param a - The first entity.
 * @param b - The second entity.
 *
 * @returns Negative if `a` is drawn before `b`, positive if after, 0 if they are equal.
 */
function byZIndex(a: SectorEntity, b: SectorEntity): number {
	return a.zIndex - b.zIndex;
}

/**
 * @classdesc
 * CulledSectors divides a world into square sectors of `sectorSize` tiles.
 *
 * The `fillMap` is used as a guide of walkable space - this is usually the
 * floor map. The `geometryMaps` contain all maps of which the geometry
 * should be combined into one mesh per sector.
 *
 * Once created, the visible parts of the map can be drawn given an (x, y)
 * position, a view angle and a fov. CulledSectors recursively traverses
 * through all visible portals between sectors and draws the world meshes and
 * entities of every sector it reaches.
 *
 * Entities carry `__sectorX/Y` properties that denote the sector they live
 * in. When an entity moves it has to call `moveEntity()`.
 *
 * The traversal is allocation free: frustums are passed as plain numbers and
 * the list of visible sectors is reused between frames.
 *
 * The World creates one in `World.loadLevel()` and keeps it in
 * `World.culledSectors`.
 *
 * @since 1.0.0
 */
export class CulledSectors {
	/**
	 * Edge length of a sector, in tiles.
	 *
	 * @since 1.0.0
	 */
	readonly sectorSize: number;

	/**
	 * Edge length of a tile in pixels, taken from the fill map.
	 *
	 * @since 1.0.0
	 */
	readonly tilesize: number;

	/**
	 * The sectors as `sectors[sectorY][sectorX]`. The grid is sparse: rows and sectors
	 * only exist where the fill map has tiles (or where a tile was invalidated).
	 *
	 * @since 1.0.0
	 */
	readonly sectors: (Sector | undefined)[][] = [];

	/**
	 * The number of sectors created so far.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	numSectors = 0;

	/**
	 * Number of sector visits during the last traversal. A sector that is seen through
	 * several portals is counted once for each.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	sectorsTraversed = 0;

	/**
	 * Portals farther away than this are not looked through. Set it to the
	 * distance at which everything has faded into the fog anyway; in long,
	 * open levels this saves a lot of traversal and draw calls. In pixels on the
	 * map, measured from the view position to the nearest point of the portal.
	 * `World.drawWorld()` overwrites it with `World.cullDistance` every frame.
	 *
	 * @default Infinity
	 * @since 1.0.0
	 */
	maxDistance = Infinity;

	/**
	 * Set to false to skip drawing entities (debugging).
	 *
	 * @default true
	 * @since 1.0.0
	 */
	drawEntitiesEnabled = true;

	/**
	 * The sectors found by the last traversal, in the order they were reached. Reused by
	 * every traversal.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly visible: Sector[] = [];

	/**
	 * Scratch list of the visible entities with a `zIndex`, which are drawn after all
	 * others. Reused every frame.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly deferred: SectorEntity[] = [];

	/**
	 * Number of the current traversal. Sectors store it in `visibleStamp`, so that each
	 * is added to the visible list only once per traversal.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private stamp = 0;

	// Output of frustumThroughPortal()
	/**
	 * Map x of a point on the left edge of the frustum narrowed by the last successful
	 * `frustumThroughPortal()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private nx1 = 0;

	/**
	 * Map y of a point on the left edge of the narrowed frustum.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private ny1 = 0;

	/**
	 * Map x of a point on the right edge of the narrowed frustum.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private nx2 = 0;

	/**
	 * Map y of a point on the right edge of the narrowed frustum.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private ny2 = 0;

	/**
	 * The sectors whose mesh has to be rebuilt before the next draw.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly dirty = new Set<Sector>();

	/**
	 * True if the portals have to be rebuilt before the next draw.
	 *
	 * @default false
	 * @since 1.0.0
	 * @internal
	 */
	private portalsDirty = false;

	/**
	 * @param fillMap - The map that marks walkable space, usually the floor map: sectors
	 * and portals are created where it has tiles. Its tilesize is used for all maps.
	 * @param geometryMaps - All maps whose tiles are merged into the sector meshes.
	 * @param sectorSize - Edge length of a sector, in tiles. Default 4.
	 */
	constructor(
		private readonly fillMap: TileMap, private readonly geometryMaps: GeometryMap[], sectorSize = 4
	) {
		this.sectorSize = sectorSize;
		this.tilesize = fillMap.tilesize;
		this.generateSectors(fillMap, geometryMaps);
	}

	/**
	 * Call after the geometry of a tile changed at runtime (its tile number,
	 * its height, ...). The meshes of the sectors around it are rebuilt
	 * before the next frame is drawn. That is the sector of the tile and, as
	 * faces of neighbouring tiles may have changed too, the sectors of its 8
	 * neighbours; sectors that do not exist yet are created. Positions outside
	 * of the fill map are skipped.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column of the changed tile.
	 * @param ty - Tile row of the changed tile.
	 */
	invalidateTile(tx: number, ty: number): void {
		const size = this.sectorSize;
		// Faces of the neighbouring tiles may have changed as well
		for (let y = ty - 1; y <= ty + 1; y++) {
			for (let x = tx - 1; x <= tx + 1; x++) {
				if (x >= 0 && y >= 0 && x < this.fillMap.width && y < this.fillMap.height) {
					this.dirty.add(this.createSectorIfNeeded((x / size) | 0, (y / size) | 0, this.geometryMaps));
				}
			}
		}
	}

	/**
	 * Call after the walkable area (the fill map) changed: the portals between sectors
	 * are rebuilt, all of them, before the next frame is drawn.
	 *
	 * @since 1.0.0
	 */
	invalidatePortals(): void {
		this.portalsDirty = true;
	}

	/**
	 * Applies pending runtime changes: regenerates all portals (creating sectors for new
	 * walkable areas) if they were invalidated, then replaces the mesh of every dirty
	 * sector, freeing the GPU buffers of the old one.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param renderer - The renderer that owns the GPU buffers of the meshes.
	 */
	private refresh(renderer: Renderer): void {
		if (this.portalsDirty) {
			this.portalsDirty = false;
			for (const row of this.sectors) {
				if (!row) { continue; }
				for (const sector of row) {
					if (sector) { sector.portals.length = 0; }
				}
			}
			this.generateSectors(this.fillMap, this.geometryMaps);
		}
		if (this.dirty.size) {
			for (const sector of this.dirty) {
				renderer.deleteMesh(sector.world);
				sector.world = this.createMesh(sector.x, sector.y, this.geometryMaps);
			}
			this.dirty.clear();
		}
	}

	/**
	 * Draws everything that is visible from a position on the map: first applies pending
	 * runtime changes, then collects the visible sectors and draws their world meshes
	 * and, unless `drawEntitiesEnabled` is false, their entities. The camera has to be
	 * set on the renderer already.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer to draw with.
	 * @param cx - Map x of the view position, in pixels.
	 * @param cy - Map y of the view position, in pixels.
	 * @param angle - View direction on the map in radians: 0 looks along +x, PI / 2
	 * along +y.
	 * @param fov - Horizontal field of view in radians. Values of 180 degrees and more
	 * are limited to just below 180 degrees.
	 */
	draw(renderer: Renderer, cx: number, cy: number, angle: number, fov: number): void {
		if (this.dirty.size || this.portalsDirty) { this.refresh(renderer); }
		const visible = this.collectVisibleSectors(cx, cy, angle, fov);
		this.drawWorld(renderer, visible);
		if (this.drawEntitiesEnabled) {
			this.drawEntities(renderer, visible);
		}
	}

	/**
	 * Draws the world meshes of the given sectors, after bringing their animated tiles
	 * up to date.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer to draw with.
	 * @param visibleSectors - The sectors to draw, e.g. from `collectVisibleSectors()`.
	 */
	drawWorld(renderer: Renderer, visibleSectors: Sector[]): void {
		for (let i = 0; i < visibleSectors.length; i++) {
			const mesh = visibleSectors[i].world;
			mesh.updateAnimations();
			renderer.pushMesh(mesh);
		}
	}

	/**
	 * Draws the entities of the given sectors. Entities with a `zIndex` of 0 are drawn
	 * right away, sector by sector; the others are drawn afterwards, sorted by ascending
	 * `zIndex`.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer to draw with.
	 * @param visibleSectors - The sectors to draw, e.g. from `collectVisibleSectors()`.
	 */
	drawEntities(renderer: Renderer, visibleSectors: Sector[]): void {
		const deferred = this.deferred;
		deferred.length = 0;

		for (let s = 0; s < visibleSectors.length; s++) {
			const ents = visibleSectors[s].entities;
			for (let e = 0; e < ents.length; e++) {
				// Entities with a zIndex are drawn later. This is typically
				// used for semi-transparent objects, such as water or effects
				const ent = ents[e];
				if (ent.zIndex) { deferred.push(ent); }
				else { ent.draw(renderer); }
			}
		}

		if (deferred.length) {
			deferred.sort(byZIndex);
			for (let i = 0; i < deferred.length; i++) {
				deferred[i].draw(renderer);
			}
		}
	}

	/**
	 * Returns all sectors visible from (cx, cy). The returned array is reused
	 * by the next call. Starting at the sector that contains the position, the
	 * view frustum is followed through every portal it can see, narrowing at
	 * each one. Also updates `sectorsTraversed`.
	 *
	 * If the position is not inside an existing sector (outside of the map or of
	 * the walkable area), all sectors within `maxDistance` are returned instead, so
	 * a camera above or beside the level still shows it.
	 *
	 * @since 1.0.0
	 *
	 * @param cx - Map x of the view position, in pixels.
	 * @param cy - Map y of the view position, in pixels.
	 * @param angle - View direction on the map in radians: 0 looks along +x, PI / 2
	 * along +y.
	 * @param fov - Horizontal field of view in radians; limited to 0.98 * PI.
	 *
	 * @returns The visible sectors, the one containing the position first.
	 */
	collectVisibleSectors(cx: number, cy: number, angle: number, fov: number): Sector[] {
		const tt = this.sectorSize * this.tilesize;
		// A view position exactly on a sector edge lies on the line of every portal of
		// that edge, which then counts as neither in front nor behind: move it off the line
		if (Math.abs(cx - Math.round(cx / tt) * tt) < 0.001) { cx += 0.01; }
		if (Math.abs(cy - Math.round(cy / tt) * tt) < 0.001) { cy += 0.01; }
		const sector = this.sectors[Math.floor(cy / tt)]?.[Math.floor(cx / tt)];
		// A view position above a tile without floor (inside or behind a wall) has no
		// portals around it either
		const onFloor = this.fillMap.hasTile(Math.floor(cx / this.tilesize), Math.floor(cy / this.tilesize));

		if (!sector || !onFloor) {
			// The view position is outside of the map or of the walkable area (a camera
			// high above or beside the level): there are no portals to look through, so
			// show every sector within the cull distance
			this.sectorsTraversed = 0;
			this.visible.length = 0;
			const reach = this.maxDistance + tt;
			for (const row of this.sectors) {
				if (!row) { continue; }
				for (const s of row) {
					if (!s) { continue; }
					this.sectorsTraversed++;
					if (reach === Infinity || Math.hypot((s.x + 0.5) * tt - cx, (s.y + 0.5) * tt - cy) <= reach) {
						this.visible.push(s);
					}
				}
			}
			return this.visible;
		}

		this.sectorsTraversed = 0;
		this.visible.length = 0;
		this.stamp++;

		// The 2D traversal needs a frustum of less than 180°
		const fov2 = Math.min(fov, Math.PI * 0.98) / 2;
		this.traverseSector(
			sector, cx, cy,
			cx + Math.cos(angle - fov2), cy + Math.sin(angle - fov2), // Left edge
			cx + Math.cos(angle + fov2), cy + Math.sin(angle + fov2), // Right edge
			null, 0
		);
		return this.visible;
	}

	/**
	 * Registers an entity with the sector that contains its center, removing it from its
	 * previous sector. Has to be called when an entity is created and whenever it moved;
	 * it returns early if the sector did not change. If there is no sector at the new
	 * position, the entity is in no sector's list and is not drawn.
	 *
	 * @since 1.0.0
	 *
	 * @param ent - The entity that moved.
	 */
	moveEntity(ent: SectorEntity): void {
		const tt = this.sectorSize * this.tilesize;
		const newsx = Math.floor((ent.pos.x + ent.size.x / 2) / tt);
		const newsy = Math.floor((ent.pos.y + ent.size.y / 2) / tt);

		if (ent.__sectorX === newsx && ent.__sectorY === newsy) {
			return; // Same sector; nothing to do
		}

		this.removeEntity(ent);
		ent.__sectorX = newsx;
		ent.__sectorY = newsy;

		const sector = this.sectors[newsy]?.[newsx];
		if (sector) {
			ent.__sectorIndex = sector.entities.length;
			sector.entities.push(ent);
		}
	}

	/**
	 * Removes an entity from its sector, so that it is no longer drawn, and resets its
	 * `__sectorX`, `__sectorY` (null) and `__sectorIndex` (-1). Safe to call for an
	 * entity that is in no sector.
	 *
	 * @since 1.0.0
	 *
	 * @param ent - The entity to remove.
	 */
	removeEntity(ent: SectorEntity): void {
		if (ent.__sectorX !== null && ent.__sectorY !== null && ent.__sectorIndex >= 0) {
			const ents = this.sectors[ent.__sectorY]?.[ent.__sectorX]?.entities;
			if (ents && ents[ent.__sectorIndex] === ent) {
				// Swap with the last entity for O(1) removal
				const last = ents.pop()!;
				if (last !== ent) {
					ents[ent.__sectorIndex] = last;
					last.__sectorIndex = ent.__sectorIndex;
				}
			}
		}
		ent.__sectorX = null;
		ent.__sectorY = null;
		ent.__sectorIndex = -1;
	}

	/**
	 * Frees the GPU buffers of all sector meshes and empties the list of visible sectors.
	 * The instance must not be drawn afterwards. Called by `World.clearLevel()`.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer that owns the GPU buffers of the meshes.
	 */
	destroy(renderer: Renderer): void {
		for (const row of this.sectors) {
			if (!row) { continue; }
			for (const sector of row) {
				if (sector) { renderer.deleteMesh(sector.world); }
			}
		}
		this.visible.length = 0;
	}

	/**
	 * Marks a sector as visible and recurses into the sectors behind all of its portals
	 * that can be seen through the given frustum, except the one leading back to where
	 * the traversal came from. The frustum is given by the view position and one point
	 * on each of its edges, all in pixels on the map.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param sector - The sector that was reached.
	 * @param cx - Map x of the view position.
	 * @param cy - Map y of the view position.
	 * @param fx1 - Map x of a point on the left frustum edge.
	 * @param fy1 - Map y of a point on the left frustum edge.
	 * @param fx2 - Map x of a point on the right frustum edge.
	 * @param fy2 - Map y of a point on the right frustum edge.
	 * @param from - The sector the traversal came from; null for the first sector.
	 * @param depth - Number of portals passed so far; the recursion stops at MAX_DEPTH.
	 */
	private traverseSector(
		sector: Sector, cx: number, cy: number,
		fx1: number, fy1: number, fx2: number, fy2: number,
		from: Sector | null, depth: number
	): void {
		if (sector.visibleStamp !== this.stamp) {
			sector.visibleStamp = this.stamp;
			this.visible.push(sector);
		}
		this.sectorsTraversed++;

		if (depth >= MAX_DEPTH) { return; }

		// Loop through all portals of this sector and check if we can see them
		const portals = sector.portals;
		for (let i = 0; i < portals.length; i++) {
			const portal = portals[i];

			// Skip if the portal's target is the sector we were coming from
			if (portal.to !== from && this.frustumThroughPortal(portal, cx, cy, fx1, fy1, fx2, fy2)) {
				this.traverseSector(portal.to, cx, cy, this.nx1, this.ny1, this.nx2, this.ny2, sector, depth + 1);
			}
		}
	}

	/**
	 * Tests if a portal is visible through the given frustum. If it is, the
	 * (potentially narrowed) frustum is stored in nx1/ny1/nx2/ny2. Portals
	 * whose nearest point is farther away than `maxDistance` are never visible.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param portal - The portal to test.
	 * @param cx - Map x of the view position, in pixels.
	 * @param cy - Map y of the view position, in pixels.
	 * @param fx1 - Map x of a point on the left frustum edge.
	 * @param fy1 - Map y of a point on the left frustum edge.
	 * @param fx2 - Map x of a point on the right frustum edge.
	 * @param fy2 - Map y of a point on the right frustum edge.
	 *
	 * @returns True if the portal can be seen; only then nx1/ny1/nx2/ny2 are valid.
	 */
	private frustumThroughPortal(
		portal: Portal, cx: number, cy: number, fx1: number, fy1: number, fx2: number, fy2: number
	): boolean {
		const px1 = portal.x1, py1 = portal.y1, px2 = portal.x2, py2 = portal.y2;

		// Too far away? Portals are axis aligned, so the nearest point is easy to find
		if (this.maxDistance !== Infinity) {
			const nx = cx < px1 ? px1 : cx > px2 ? px2 : cx, ny = cy < py1 ? py1 : cy > py2 ? py2 : cy;
			const dx = nx - cx, dy = ny - cy;
			if (dx * dx + dy * dy > this.maxDistance * this.maxDistance) { return false; }
		}

		// Are the points of the portal between the frustum edges?
		const p1f1 = side(px1, py1, cx, cy, fx1, fy1) > 0;
		const p1f2 = side(px1, py1, cx, cy, fx2, fy2) < 0;
		const p2f1 = side(px2, py2, cx, cy, fx1, fy1) > 0;
		const p2f2 = side(px2, py2, cx, cy, fx2, fy2) < 0;

		// The line parallel to the portal, starting at the frustum's center
		const ppx2 = cx + (px1 - px2), ppy2 = cy + (py1 - py2);

		// Is the portal on the right side of the line parallel to the portal?
		const perpp = side(px1, py1, cx, cy, ppx2, ppy2) > 0;

		// Is the frustum on the right side of that line? If so, we have to
		// invert the perpp result to see if the portal is in front of the frustum.
		const perpf = side(fx1, fy1, cx, cy, ppx2, ppy2) > 0;
		const front = perpf ? perpp : !perpp;

		if (
			!(
				((p1f1 && p1f2) || (p2f1 && p2f2)) || // At least one point inside the frustum?
				(front && (p1f1 || p2f1) && (p1f2 || p2f2)) // Outside the frustum but in front?
			)
		) {
			return false; // Can't see the portal with the given frustum
		}

		// Can we use the original frustum edges, or was the frustum narrowed
		// on either side by the portal?
		let nfx1: number, nfy1: number, nfx2: number, nfy2: number;

		// Decide which point to use for the left edge
		if (p1f1 && p1f2) { nfx1 = px1; nfy1 = py1; }
		else if (!p1f1 && (p1f2 || front)) { nfx1 = fx1; nfy1 = fy1; }
		else { nfx1 = fx2; nfy1 = fy2; }

		// Decide which point to use for the right edge
		if (p2f1 && p2f2) { nfx2 = px2; nfy2 = py2; }
		else if (!p2f1 && (p2f2 || front)) { nfx2 = fx1; nfy2 = fy1; }
		else { nfx2 = fx2; nfy2 = fy2; }

		// Build the new frustum. We may have to flip the left and right edges,
		// so they are still in clockwise fashion.
		if (perpp) {
			this.nx1 = nfx1; this.ny1 = nfy1; this.nx2 = nfx2; this.ny2 = nfy2;
		}
		else {
			this.nx1 = nfx2; this.ny1 = nfy2; this.nx2 = nfx1; this.ny2 = nfy1;
		}
		return true;
	}

	/**
	 * Divides the map into sectors of `sectorSize` tiles. At each sector
	 * edge, a portal is inserted wherever there are floor tiles on both
	 * sides of the edge. A portal never spans more than one sector edge.
	 * Sectors are created as needed, also for walkable areas without portals;
	 * existing sectors are kept. Also used to rebuild the portals at runtime,
	 * after the portal lists of all sectors were emptied.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param fillMap - The map that marks walkable space.
	 * @param geometryMaps - The maps to build the meshes of new sectors from.
	 */
	private generateSectors(fillMap: TileMap, geometryMaps: GeometryMap[]): void {
		const sectorSize = this.sectorSize;
		const tilesize = fillMap.tilesize;
		const data = fillMap.data;

		// Vertical portals each 'sectorSize'
		for (let x = sectorSize; x < fillMap.width; x += sectorSize) {
			let currentLength = 0;
			let currentStart = 0;
			for (let y = 0; y <= fillMap.height; y++) {
				const inMap = y < fillMap.height;
				const left = inMap && data[y][x - 1];
				const right = inMap && data[y][x];
				if ((y % sectorSize === 0 || !left || !right) && currentLength) {
					const sx = (x / sectorSize) | 0, sy = ((y - 1) / sectorSize) | 0;
					this.addPortal(
						x * tilesize, currentStart * tilesize,
						x * tilesize, y * tilesize,
						this.createSectorIfNeeded(sx - 1, sy, geometryMaps),
						this.createSectorIfNeeded(sx, sy, geometryMaps)
					);
					currentStart = y;
					currentLength = 0;
				}
				if (left && right) { currentLength++; }
				else { currentStart = y + 1; }
			}
		}

		// Horizontal portals each 'sectorSize'
		for (let y = sectorSize; y < fillMap.height; y += sectorSize) {
			let currentLength = 0;
			let currentStart = 0;
			for (let x = 0; x <= fillMap.width; x++) {
				const inMap = x < fillMap.width;
				const top = inMap && data[y - 1][x];
				const bottom = inMap && data[y][x];
				if ((x % sectorSize === 0 || !top || !bottom) && currentLength) {
					const sx = ((x - 1) / sectorSize) | 0, sy = (y / sectorSize) | 0;
					this.addPortal(
						currentStart * tilesize, y * tilesize,
						x * tilesize, y * tilesize,
						this.createSectorIfNeeded(sx, sy - 1, geometryMaps),
						this.createSectorIfNeeded(sx, sy, geometryMaps)
					);
					currentStart = x;
					currentLength = 0;
				}
				if (top && bottom) { currentLength++; }
				else { currentStart = x + 1; }
			}
		}

		// Make sure isolated areas without any portals get a sector, too
		for (let y = 0; y < fillMap.height; y++) {
			for (let x = 0; x < fillMap.width; x++) {
				if (data[y][x]) {
					this.createSectorIfNeeded((x / sectorSize) | 0, (y / sectorSize) | 0, geometryMaps);
				}
			}
		}
	}

	/**
	 * Returns the sector at a sector position, creating it (and its mesh) if it does not
	 * exist yet.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param x - Column of the sector, in sectors.
	 * @param y - Row of the sector, in sectors.
	 * @param maps - The maps to build the mesh of a new sector from.
	 *
	 * @returns The existing or new sector.
	 */
	private createSectorIfNeeded(x: number, y: number, maps: GeometryMap[]): Sector {
		const row = this.sectors[y] || (this.sectors[y] = []);
		return row[x] || (row[x] = this.createSector(x, y, maps));
	}

	/**
	 * Builds the world mesh of a sector from the tiles that all given maps return for
	 * the tile rectangle of the sector.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param x - Column of the sector, in sectors.
	 * @param y - Row of the sector, in sectors.
	 * @param maps - The maps to gather the tiles from.
	 *
	 * @returns The new mesh; it is empty if the maps have no tiles there.
	 */
	private createMesh(x: number, y: number, maps: GeometryMap[]): TileMesh {
		// Gather geometry from all maps
		const size = this.sectorSize;
		let tiles: Tile[] = [];
		for (const map of maps) {
			tiles = tiles.concat(map.getTilesInRect(x * size, y * size, size, size));
		}
		return new TileMesh(tiles);
	}

	/**
	 * Creates a sector with its mesh, without portals and entities, and counts it in
	 * `numSectors`. It is not stored in `sectors` here.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param x - Column of the sector, in sectors.
	 * @param y - Row of the sector, in sectors.
	 * @param maps - The maps to build the mesh from.
	 *
	 * @returns The new sector.
	 */
	private createSector(x: number, y: number, maps: GeometryMap[]): Sector {
		return {
			id: this.numSectors++,
			x, y,
			portals: [],
			world: this.createMesh(x, y, maps),
			entities: [],
			visibleStamp: -1
		};
	}

	/**
	 * Connects two sectors with a portal: each gets its own Portal object for the same
	 * line segment, pointing to the other sector.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param px1 - Map x of the start of the segment, in pixels.
	 * @param py1 - Map y of the start of the segment, in pixels.
	 * @param px2 - Map x of the end of the segment, in pixels.
	 * @param py2 - Map y of the end of the segment, in pixels.
	 * @param s1 - The sector on one side of the segment.
	 * @param s2 - The sector on the other side.
	 */
	private addPortal(px1: number, py1: number, px2: number, py2: number, s1: Sector, s2: Sector): void {
		s1.portals.push({ x1: px1, y1: py1, x2: px2, y2: py2, to: s2 });
		s2.portals.push({ x1: px1, y1: py1, x2: px2, y2: py2, to: s1 });
	}
}
