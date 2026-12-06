import { EventEmitter } from 'eventemitter3';
import type { Animation } from '../animations/Animation.js';
import type { Sky } from '../display/Sky.js';
import { Entity, type EntityClass, type EntitySettings } from '../entities/Entity.js';
import { EntityEvents, WorldEvents } from '../entities/events.js';
import type { Hud } from '../hud/Hud.js';
import type { DioramaPlugin } from '../plugin/DioramaPlugin.js';
import { MAX_LIGHTS } from '../renderer/Program.js';
import type { Renderer } from '../renderer/Renderer.js';
import { CollisionMap } from './CollisionMap.js';
import { DIAGONAL_CORNERS } from './const.js';
import { CulledSectors } from './CulledSectors.js';
import { HeightGeometry } from './HeightGeometry.js';
import { HeightMap } from './HeightMap.js';
import { LightMap } from './LightMap.js';
import { type GeometryMap, Map as FloorMap, type TileAnims } from './Map.js';
import {
	MAX_STOREYS, StackedCollisionMap, StackedHeightMap, type Storey, StoreyStack, unionFloor
} from './Storeys.js';
import { type MapData, TileMap } from './TileMap.js';
import { WallMap } from './WallMap.js';

/**
 * One layer of a level: a grid of tile numbers plus the properties that tell what it
 * is used for. Besides the members listed here a layer may carry any other properties;
 * `World.loadLevel()` reads `scale` (height, stairs and ramps layers) and `steps` (the
 * `stairs` layer: number of steps per stairs tile).
 *
 * @since 1.0.0
 */
export interface LevelLayer {
	/**
	 * `floor`, `ceiling`, `walls`, `light` or `collision` (additional light
	 * layers named `light-*` are multiplied with it), plus the optional
	 * height layers `heights` (floor height per tile), `ceilingHeights`
	 * (ceiling offset per tile), `stairs` and `ramps` (see STAIRS). Floor heights
	 * are multiplied by the `scale` property of the `heights` layer (or of the
	 * `stairs` or `ramps` layer; default 1), ceiling offsets by the `scale` of the
	 * `ceilingHeights` layer, which defaults to the floor scale. Other layers
	 * are ignored.
	 */
	name: string;
	/** Edge length of a tile of this layer, in pixels. */
	tilesize: number;
	/**
	 * The tiles as `data[tileY][tileX]`. For `floor`, `ceiling`, `walls` and `light`:
	 * 1-based tile numbers of the tileset, 0 = empty. For `collision`: 0 = passable,
	 * anything else = solid.
	 */
	data: MapData;
	/** Phaser texture key of the tileset. */
	tilesetName?: string;
	/**
	 * For the `light` layer: a grid of 0xRRGGBB colors, as an alternative to data +
	 * tileset.
	 */
	colors?: number[][];
	/** Any further properties of the layer, e.g. `scale` and `steps`. */
	[key: string]: unknown;
}

/**
 * An entity of a level, to be spawned by `World.loadLevel()`.
 *
 * @since 1.0.0
 */
export interface LevelEntity {
	/** Name of the entity class, as registered with `World.registerEntities()`. */
	type: string;
	/** Horizontal map position, in pixels. */
	x: number;
	/** Vertical map position, in pixels. */
	y: number;
	/** Optional settings that are handed to the entity's `init()`. */
	settings?: EntitySettings;
}

/**
 * A dynamic point light that is not attached to an entity. Add it to `World.lights`.
 *
 * @since 1.0.0
 */
export interface PointLight {
	/** Position on the map and height above the base floor. Map x, in pixels. */
	x: number;
	/** Map y, in pixels. */
	y: number;
	/** Height above the base floor, in world units. */
	z: number;
	/** Radius of the light, in world units. */
	radius: number;
	/** Color components; may exceed 1 for strong lights. Red. */
	r: number;
	/** Green; may exceed 1. */
	g: number;
	/** Blue; may exceed 1. */
	b: number;
}

/**
 * Level data: the entities to spawn and the layers of the map. The JSON level files of
 * the Weltmeister editor have this shape, and `levelFromTilemap()` builds it from a
 * Phaser tilemap.
 *
 * @since 1.0.0
 */
export interface LevelData {
	/** The entities to spawn, in this order. */
	entities: LevelEntity[];
	/**
	 * The map layers. A layer named `floor` is required, unless the level has
	 * `storeys`; then this list may be empty, and only its `light` layers are used.
	 */
	layer: LevelLayer[];
	/**
	 * Optional. Up to `MAX_STOREYS` (8) storeys stacked on top of each other, lowest
	 * first, for levels with rooms above rooms. Each storey has its own `floor`,
	 * `ceiling`, `walls`, `collision`, `heights`, `ceilingHeights`, `stairs` and `ramps`
	 * layers, of the same size. The heights of every storey are absolute: a storey
	 * that is stacked 128 units above the base floor has floor heights of about 128.
	 * Entities move between storeys over stairs and ramps that rise to the floor of the
	 * storey above, and fall through holes into the storey below. See the
	 * [Storeys](../guide/storeys.md) chapter.
	 *
	 * @since 1.1.0
	 */
	storeys?: LevelStorey[];
}

/**
 * One storey of a level with several storeys, see `LevelData.storeys`.
 *
 * @since 1.1.0
 */
export interface LevelStorey {
	/** The map layers of the storey. A layer named `floor` is required. */
	layer: LevelLayer[];
}

/**
 * Shortcut for `Entity.COLLIDES`, the collision modes of entities.
 *
 * @since 1.0.0
 * @internal
 */
const COLLIDES = Entity.COLLIDES;

/**
 * @classdesc
 * The game world: the loaded level, its entities and the logic to update and
 * draw them. This is the equivalent of `tpf.Game` (and the parts of
 * `ig.Game` it relied on).
 *
 * The plugin owns the World and calls its `update()` and `draw()`.
 *
 * ```ts
 * const world = this.diorama.world;
 * world.registerEntities({ Player, Enemy });
 * world.loadLevel(levelData);
 * ```
 *
 * The World is an event emitter like Phaser's; see `WorldEvents` for what it emits.
 *
 * @since 1.0.0
 */
export class World extends EventEmitter {
	/**
	 * All entities of the world, in the order they were spawned. Entities that were
	 * killed during an update stay in here (with `_killed` set) until the end of it.
	 *
	 * @since 1.0.0
	 */
	entities: Entity[] = [];

	/**
	 * The entities that have a `name`, by that name. See `getEntityByName()`.
	 *
	 * @since 1.0.0
	 */
	namedEntities: Record<string, Entity> = {};

	/**
	 * Entity classes by name, used to spawn the entities of a level. Filled by
	 * `registerEntities()`.
	 *
	 * @since 1.0.0
	 */
	readonly entityClasses: Record<string, EntityClass> = {};

	/**
	 * The collision map of the loaded level. While there is none it is
	 * `CollisionMap.staticNoCollision`, which never blocks.
	 *
	 * @since 1.0.0
	 */
	collisionMap: CollisionMap = CollisionMap.staticNoCollision;

	/**
	 * The `floor`, `ceiling` and `walls` maps of the loaded level, in the order of its
	 * layers.
	 *
	 * @since 1.0.0
	 */
	backgroundMaps: GeometryMap[] = [];

	/**
	 * The light map of the loaded level: the product of its `light` and `light-*` layers.
	 * Null if it has none.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	lightMap: LightMap | null = null;

	/**
	 * The sectors of the loaded level, which hold the world meshes and decide what is
	 * drawn. Null while no level is loaded.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	culledSectors: CulledSectors | null = null;

	/**
	 * Floor/ceiling heights and stairs of the level; null for a flat level.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	heightMap: HeightMap | null = null;

	/**
	 * The storeys of a level loaded with `LevelData.storeys`, lowest first; empty for
	 * a level with one storey. `heightMap` and `collisionMap` then answer every query
	 * from the storey a box is in, see `StoreyStack`.
	 *
	 * @since 1.1.0
	 */
	storeys: Storey[] = [];

	/**
	 * Picks the storey per tile in a level with storeys; null otherwise. Its
	 * `editStorey` selects the storey that the runtime editing methods change.
	 *
	 * @default null
	 * @since 1.1.0
	 */
	storeyStack: StoreyStack | null = null;

	/**
	 * Dynamic point lights. The `light` of every living entity is used as well, without
	 * being added to this list.
	 * Per frame only the `MAX_LIGHTS` lights closest to the camera are used. The list is
	 * emptied when a level is cleared or loaded.
	 *
	 * @since 1.0.0
	 */
	lights: PointLight[] = [];

	/**
	 * Global tint of the world: below 1 dims everything, e.g. { r: 0.5, g: 0.5, b: 0.6 }.
	 * Change the components in place or assign a new object.
	 *
	 * @since 1.0.0
	 */
	ambient = { r: 1, g: 1, b: 1 };

	/**
	 * A panorama drawn behind the world; visible where there is no ceiling. Null for
	 * none. It is not reset when a level is cleared.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	sky: Sky | null = null;

	/**
	 * Color of the current `flash()` at full strength, already multiplied by its
	 * `strength`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly flashColor = { r: 0, g: 0, b: 0 };

	/**
	 * Remaining time of the current flash, in seconds; 0 if there is none.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private flashTime = 0;

	/**
	 * Total duration of the last flash, in seconds.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private flashDuration = 0;

	/**
	 * Scratch buffer for the lights of a frame, 4 floats per light: x, y (up), z in GL
	 * space and the radius.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly lightPos = new Float32Array(MAX_LIGHTS * 4);

	/**
	 * Scratch buffer for the lights of a frame, 3 floats per light: r, g, b.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly lightColor = new Float32Array(MAX_LIGHTS * 3);

	/**
	 * Scratch buffer with the squared distance (on the map) of each picked light to the
	 * camera.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly lightDist = new Float32Array(MAX_LIGHTS);

	/**
	 * Tile animations per tileset key: `backgroundAnims[tilesetKey][tileNumber] = animation`.
	 * The tile number is zero based. Set before loading a level.
	 *
	 * @since 1.0.0
	 */
	backgroundAnims: Record<string, TileAnims> = {};

	/**
	 * Edge length, in tiles, of the sectors the level is divided into for culling. Read
	 * when a level is loaded.
	 *
	 * @default 4
	 * @since 1.0.0
	 */
	sectorSize = 4;

	/**
	 * Nothing farther away than this is drawn; see CulledSectors.maxDistance. In pixels
	 * on the map.
	 *
	 * @default Infinity
	 * @since 1.0.0
	 */
	cullDistance = Infinity;

	/**
	 * Keeps a point visible: world geometry in front of it is cut open by a
	 * dithered hole of the given radius. x/y = map position, z = height.
	 * Null switches the hole off.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	seeThrough: { x: number; y: number; z: number; radius: number } | null = null;

	/**
	 * Tilesize of the loaded level: the tilesize of its `floor` layer, in pixels.
	 *
	 * @default 64
	 * @since 1.0.0
	 */
	tilesize = 64;

	/**
	 * Downward acceleration applied to the height velocity (`vel.z`) of entities, scaled
	 * by each entity's `gravityFactor`. Note that `vel.z` is in world
	 * units per 1/60 second (not per second, unlike `vel.x`/`vel.y`), so a gravity of 4
	 * changes the fall speed by 240 units/s every second.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	gravity = 0;

	/**
	 * Background color as [r, g, b] (0..1); null = black.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	clearColor: [number, number, number] | null = null;

	/**
	 * Cell size of the spatial hash used for entity vs. entity checks, in pixels.
	 *
	 * @default 64
	 * @since 1.0.0
	 */
	cellSize = 64;

	/**
	 * The HUD that `drawHud()` draws on top of the world. Null for none.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	hud: Hud | null = null;

	/**
	 * The upright faces (walls, risers, steps) of a level with heights; null for a flat
	 * level.
	 *
	 * @default null
	 * @since 1.0.0
	 * @internal
	 */
	private heightGeometry: HeightGeometry | null = null;

	/**
	 * The entities that were killed during the current update and are removed from
	 * `entities` at the end of it.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly deferredKill: Entity[] = [];

	/**
	 * The cells of the spatial hash used by `checkEntities()`, by hashed cell position.
	 * The arrays are emptied and reused each frame.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly cells = new Map<number, Entity[]>();

	/**
	 * The distinct tile animations of the loaded maps, which are updated each frame.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly activeAnims: Animation[] = [];

	/**
	 * @param system - The plugin this world belongs to. It provides the renderer, the
	 * camera, the images and the frame time.
	 */
	constructor(public readonly system: DioramaPlugin) {
		super();
	}

	/**
	 * Registers entity classes, so that levels can refer to them by name. Classes
	 * registered earlier under the same name are replaced.
	 *
	 * @since 1.0.0
	 *
	 * @param classes - The entity classes, keyed by the name used as `type` in levels.
	 *
	 * @returns This World.
	 */
	registerEntities(classes: Record<string, EntityClass>): this {
		Object.assign(this.entityClasses, classes);
		return this;
	}

	/**
	 * Unloads the current level: removes all entities from the visible world (without
	 * calling `kill()` and without returning them to their pools), frees the GPU buffers
	 * of the sector meshes and drops all maps and lights. Settings such as `ambient`,
	 * `sky`, `gravity` or the registered entity classes are kept.
	 *
	 * @since 1.0.0
	 */
	clearLevel(): void {
		for (const ent of this.entities) { ent.remove(); }
		this.entities = [];
		this.namedEntities = {};
		this.deferredKill.length = 0;

		this.culledSectors?.destroy(this.system.renderer);
		this.culledSectors = null;
		this.collisionMap = CollisionMap.staticNoCollision;
		this.backgroundMaps = [];
		this.lightMap = null;
		this.heightMap = null;
		this.heightGeometry = null;
		this.storeys = [];
		this.storeyStack = null;
		this.lights = [];
	}

	/**
	 * Loads a level, replacing the current one (see `clearLevel()`). Builds the height
	 * map (if the level has `heights`, `ceilingHeights` or `stairs` layers), the
	 * collision, light, floor, ceiling and wall maps, erases the wall faces that do not
	 * border a floor tile, applies the light map and creates the culled sectors with the
	 * meshes of all geometry. Then all entities of the level are spawned and, after all
	 * of them exist, their `ready()` is called.
	 *
	 * The tilesets of the layers have to be loaded as Phaser textures, the entity classes
	 * registered with `registerEntities()`, and `backgroundAnims`, `sectorSize` and
	 * `Map.fixTileSeams` set before the call. In a level with heights but without a
	 * `collision` layer an empty collision map is created, so that heights still block.
	 *
	 * @since 1.0.0
	 *
	 * @param data - The level to load. Its layer data is used as is, not copied; runtime
	 * changes such as `setTile()` write into it.
	 *
	 * @throws Error if the level has no layer named `floor` or names an entity type
	 * that is not registered.
	 */
	loadLevel(data: LevelData): void {
		this.clearLevel();
		if (data.storeys?.length) {
			this.loadStoreys(data);
			return;
		}
		const system = this.system;

		// Optional height layers; these have to be known before the maps are built
		const layers: Record<string, LevelLayer | undefined> = {};
		for (const ld of data.layer) { layers[ld.name] = ld; }
		const heights = layers.heights, ceilingHeights = layers.ceilingHeights, stairs = layers.stairs;
		const ramps = layers.ramps;
		// Diagonal walls are built by the height geometry, too
		const diagonals = !!layers.collision?.data.some(row => row.some(t => !!DIAGONAL_CORNERS[t]));
		if ((heights || ceilingHeights || stairs || ramps || diagonals) && layers.floor) {
			const floor = layers.floor;
			const scale = Number(heights?.scale ?? stairs?.scale ?? ramps?.scale ?? 1);
			this.heightMap = new HeightMap(floor.tilesize, floor.data[0].length, floor.data.length, {
				floor: heights?.data,
				ceiling: ceilingHeights?.data,
				stairs: stairs?.data,
				ramps: ramps?.data,
				scale,
				ceilingScale: Number(ceilingHeights?.scale ?? scale),
				steps: stairs?.steps === undefined ? undefined : Number(stairs.steps)
			});
		}
		const heightMap = this.heightMap;

		// Map layers
		for (const ld of data.layer) {
			if (ld.name === 'collision') {
				this.collisionMap = new CollisionMap(ld.tilesize, ld.data);
			}
			else if (ld.name === 'light' || ld.name.startsWith('light-')) {
				// Several light layers ('light', 'light-colors', ...) are multiplied
				const lm = ld.colors
					? LightMap.fromColors(ld.tilesize, ld.colors)
					: new LightMap(ld.tilesize, ld.data, system.image(requireTileset(ld)));
				this.lightMap = this.lightMap ? this.lightMap.multiply(lm) : lm;
			}
			else if (ld.name === 'walls' || ld.name === 'floor' || ld.name === 'ceiling') {
				const tilesetName = requireTileset(ld);
				const anims = this.backgroundAnims[tilesetName] || {};
				const tiles = system.image(tilesetName);
				const map = ld.name === 'walls'
					? new WallMap(ld.tilesize, ld.data, tiles, anims)
					: new FloorMap(ld.tilesize, ld.data, tiles, ld.name, anims, heightMap);
				map.name = ld.name;
				this.backgroundMaps.push(map);
			}
		}

		const floorMap = this.getMapByName('floor');
		const wallMap = this.getMapByName('walls');
		if (!floorMap) {
			throw new Error('Diorama: the level needs a layer named "floor"');
		}
		this.tilesize = floorMap.tilesize;

		// Erase all faces from the wall map that are not connected to a floor
		if (wallMap instanceof WallMap) {
			wallMap.eraseDisconnectedWalls(floorMap);
		}

		// Apply the light map to all background maps if we have one
		if (this.lightMap) {
			for (const map of this.backgroundMaps) {
				map.applyLightMap(this.lightMap);
			}
		}

		// With heights, all upright faces (walls, risers, steps) are generated
		// by the HeightGeometry instead of the plain WallMap.
		let geometry = this.backgroundMaps;
		if (heightMap) {
			if (this.collisionMap === CollisionMap.staticNoCollision) {
				this.collisionMap = new CollisionMap(floorMap.tilesize, floorMap.data.map(row => row.map(() => 0)));
			}
			this.collisionMap.heightMap = heightMap;

			const ceilingMap = this.getMapByName('ceiling');
			geometry = this.backgroundMaps.filter(m => m !== wallMap);
			this.heightGeometry = new HeightGeometry(
				heightMap, floorMap as FloorMap, ceilingMap as FloorMap | null,
				wallMap instanceof WallMap ? wallMap : null, this.lightMap, this.collisionMap
			);
			geometry.push(this.heightGeometry);
		}

		// Create the culled sector map, using the floor map as a guide to
		// where the player can travel. Add the geometry from all maps.
		this.culledSectors = new CulledSectors(floorMap, geometry, this.sectorSize);

		// Collect the tile animations that need to be updated each frame
		this.activeAnims.length = 0;
		for (const map of this.backgroundMaps) {
			const anims = (map as FloorMap | WallMap).anims;
			for (const key in anims) {
				if (!this.activeAnims.includes(anims[key])) {
					this.activeAnims.push(anims[key]);
				}
			}
		}

		for (const ent of data.entities) {
			this.spawnEntity(ent.type, ent.x, ent.y, ent.settings);
		}

		// Call the post-init ready function on all entities
		for (const ent of this.entities.slice()) {
			ent.ready();
		}
	}

	/**
	 * Loads a level with `storeys`: builds the maps, the height geometry and a height
	 * map of every storey, a `StackedHeightMap` and a `StackedCollisionMap` that pick
	 * the storey per tile, and one set of culled sectors over the area that is open in
	 * any storey. Then the entities are spawned as in `loadLevel()`.
	 *
	 * @since 1.1.0
	 * @internal
	 *
	 * @param data - The level, with at least one storey.
	 */
	private loadStoreys(data: LevelData): void {
		const system = this.system;
		const list = data.storeys!.slice(0, MAX_STOREYS);
		const first = list[0].layer.find(l => l.name === 'floor');
		if (!first) {
			throw new Error('Diorama: every storey needs a layer named "floor"');
		}
		const ts = first.tilesize, width = first.data[0].length, height = first.data.length;
		this.tilesize = ts;

		// Light layers of the level apply to all storeys
		for (const ld of data.layer) {
			if (ld.name === 'light' || ld.name.startsWith('light-')) {
				const lm = ld.colors
					? LightMap.fromColors(ld.tilesize, ld.colors)
					: new LightMap(ld.tilesize, ld.data, system.image(requireTileset(ld)));
				this.lightMap = this.lightMap ? this.lightMap.multiply(lm) : lm;
			}
		}

		const geometry: GeometryMap[] = [];
		const floors: MapData[] = [];
		// The floors of all storeys, for the slab test of the storeys below them
		const tops = list.map(storey => {
			const floor = storey.layer.find(l => l.name === 'floor');
			const heights = storey.layer.find(l => l.name === 'heights');
			const scale = Number(heights?.scale ?? 1);
			const collision = storey.layer.find(l => l.name === 'collision');
			return {
				floor: floor ?? { data: [] as MapData },
				solid: (x: number, y: number) => !!collision?.data[y]?.[x],
				heights: (x: number, y: number) => (heights?.data[y]?.[x] ?? 0) * scale
			};
		});
		list.forEach((storey, index) => {
			const upper = tops.slice(index + 1);
			const layers: Record<string, LevelLayer | undefined> = {};
			for (const ld of storey.layer) { layers[ld.name] = ld; }
			const floor = layers.floor;
			if (!floor) {
				throw new Error(`Diorama: storey ${index} needs a layer named "floor"`);
			}
			const heights = layers.heights, ceilingHeights = layers.ceilingHeights;
			const stairs = layers.stairs, ramps = layers.ramps;
			const scale = Number(heights?.scale ?? stairs?.scale ?? ramps?.scale ?? 1);
			const heightMap = new HeightMap(ts, width, height, {
				floor: heights?.data,
				ceiling: ceilingHeights?.data,
				stairs: stairs?.data,
				ramps: ramps?.data,
				scale,
				ceilingScale: Number(ceilingHeights?.scale ?? scale),
				steps: stairs?.steps === undefined ? undefined : Number(stairs.steps)
			});
			const collisionMap = new CollisionMap(ts, layers.collision?.data ?? floor.data.map(r => r.map(() => 0)));
			collisionMap.heightMap = heightMap;

			const build = (ld: LevelLayer | undefined): FloorMap | WallMap | null => {
				if (!ld) { return null; }
				const tilesetName = requireTileset(ld);
				const anims = this.backgroundAnims[tilesetName] || {};
				const tiles = system.image(tilesetName);
				const map = ld.name === 'walls'
					? new WallMap(ld.tilesize, ld.data, tiles, anims)
					: new FloorMap(ld.tilesize, ld.data, tiles, ld.name as 'floor' | 'ceiling', anims, heightMap);
				map.name = ld.name;
				if (this.lightMap) { map.applyLightMap(this.lightMap); }
				this.backgroundMaps.push(map);
				return map;
			};
			const floorMap = build(floor) as FloorMap;
			const ceilingMap = build(layers.ceiling) as FloorMap | null;
			const wallMap = build(layers.walls) as WallMap | null;
			// A ceiling that is the underside of a floor of a higher storey gets no drop
			// faces: they would stand in the rooms of that storey
			const slab = (x: number, y: number): boolean => {
				const top = heightMap.ceilingAt(x, y) + 0.5;
				return upper.some(u => u.floor.data[y]?.[x] && u.heights(x, y) <= top);
			};
			// A wall block ends where a storey above has a floor or a wall at that tile
			const wallTop = (x: number, y: number): number => {
				for (const u of upper) {
					if (u.floor.data[y]?.[x] || u.solid(x, y)) { return u.heights(x, y); }
				}
				return Infinity;
			};
			const heightGeometry = new HeightGeometry(
				heightMap, floorMap, ceilingMap, wallMap, this.lightMap, collisionMap, slab, wallTop
			);

			const maps: GeometryMap[] = [floorMap];
			if (ceilingMap) { maps.push(ceilingMap); }
			maps.push(heightGeometry);
			geometry.push(...maps);
			floors.push(floor.data);
			this.storeys.push({ index, floorMap, ceilingMap, wallMap, collisionMap, heightMap, heightGeometry, maps });
		});

		const stack = new StoreyStack(this.storeys);
		this.storeyStack = stack;
		this.heightMap = new StackedHeightMap(stack, ts, width, height);
		const collision = new StackedCollisionMap(stack, ts, width, height);
		collision.heightMap = this.heightMap;
		this.collisionMap = collision;
		this.heightGeometry = this.storeys[0].heightGeometry;

		// One set of sectors over the area that is open in any storey
		const fill = new TileMap(ts, unionFloor(floors, width, height));
		this.culledSectors = new CulledSectors(fill, geometry, this.sectorSize);
		this.storeyFill = fill;

		this.activeAnims.length = 0;
		for (const map of this.backgroundMaps) {
			const anims = (map as FloorMap | WallMap).anims;
			for (const key in anims) {
				if (!this.activeAnims.includes(anims[key])) { this.activeAnims.push(anims[key]); }
			}
		}

		for (const ent of data.entities) {
			this.spawnEntity(ent.type, ent.x, ent.y, ent.settings);
		}
		for (const ent of this.entities.slice()) {
			ent.ready();
		}
	}

	/**
	 * The fill map of the culled sectors in a level with storeys: 1 where any storey
	 * has a floor tile.
	 *
	 * @internal
	 */
	private storeyFill: TileMap | null = null;

	/**
	 * Returns the storey that a box with its bottom at height `z` is in at a map
	 * position, in a level with storeys; see `StoreyStack.pick()`.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param z - Height above the base floor, in world units.
	 * @param stepHeight - Optional. How far above `z` a floor still counts as reached.
	 * Default 8.
	 *
	 * @returns The index of the storey; 0 in a level without storeys or where no storey
	 * exists.
	 */
	storeyAt(x: number, y: number, z: number, stepHeight = 8): number {
		const stack = this.storeyStack;
		if (!stack) { return 0; }
		stack.refZ = z;
		stack.refStep = stepHeight;
		return stack.pick(Math.floor(x / this.tilesize), Math.floor(y / this.tilesize))?.index ?? 0;
	}

	/**
	 * Returns one of the geometry maps of the loaded level by the name of its layer.
	 *
	 * @since 1.0.0
	 *
	 * @param name - `floor`, `ceiling` or `walls`.
	 *
	 * @returns The first map with that name, or null if the level has none. Always null
	 * for `collision`; use `collisionMap` for that.
	 */
	getMapByName(name: string): GeometryMap | null {
		if (name === 'collision') { return null; }
		// In a level with storeys: the map of the storey that is edited
		const maps = this.storeyStack ? this.storeyStack.edited().maps : this.backgroundMaps;
		const found = maps.find(m => m.name === name);
		if (found || !this.storeyStack) { return found || null; }
		return name === 'walls' ? this.storeyStack.edited().wallMap : null;
	}

	/**
	 * Creates an entity and adds it to the world. If the class has an instance pool with
	 * a free instance, that one is reused and its `reset()` is called; otherwise a new
	 * instance is created and its `init()` is called. An entity with a `name` is also
	 * entered in `namedEntities`, replacing an entity of the same name there.
	 *
	 * Entities spawned during `update()` are updated in the same frame.
	 *
	 * @since 1.0.0
	 *
	 * @param type - The entity class, or the name it was registered under.
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - Optional. Settings passed on to `init()` or `reset()`.
	 *
	 * @returns The spawned entity.
	 *
	 * @throws Error if `type` is a name that no class is registered under.
	 */
	spawnEntity<T extends Entity>(type: EntityClass<T> | string, x: number, y: number, settings?: EntitySettings): T {
		const cls = (typeof type === 'string' ? this.entityClasses[type] : type) as EntityClass<T> | undefined;
		if (!cls) {
			throw new Error(`Diorama: can't spawn entity of type ${String(type)}; register it with world.registerEntities()`);
		}

		const pool = Object.prototype.hasOwnProperty.call(cls, 'pool') ? cls.pool : undefined;
		let ent = pool?.pop() as T | undefined;
		if (ent) {
			ent.world = this;
			ent.reset(x, y, settings);
		}
		else {
			ent = new cls(this);
			ent.init(x, y, settings);
		}

		this.entities.push(ent);
		if (ent.name) {
			this.namedEntities[ent.name] = ent;
		}
		ent.emit(EntityEvents.SPAWN, ent);
		this.emit(WorldEvents.SPAWN, ent);
		return ent;
	}

	/**
	 * Returns the entity with the given name.
	 *
	 * @since 1.0.0
	 *
	 * @param name - The `name` of the entity.
	 *
	 * @returns The entity, or undefined if no living entity has that name.
	 */
	getEntityByName(name: string): Entity | undefined {
		return this.namedEntities[name];
	}

	/**
	 * Returns all living entities of a class, including those of its subclasses.
	 *
	 * @since 1.0.0
	 *
	 * @param type - The entity class, or the name it was registered under. The name has
	 * to be registered.
	 *
	 * @returns A new array with the matching entities, in spawn order.
	 */
	getEntitiesByType<T extends Entity>(type: EntityClass<T> | string): T[] {
		const cls = typeof type === 'string' ? this.entityClasses[type] : type;
		if (!cls) { return []; }
		return this.entities.filter(e => e instanceof cls && !e._killed) as T[];
	}

	/**
	 * Marks an entity for removal at the end of the current update: sets its `_killed`
	 * flag and drops it from `namedEntities`. It stays in `entities` until `update()`
	 * has finished, where it is also returned to the pool of its class, if that has one.
	 * Does nothing for an entity that is already marked. Usually called through
	 * `Entity.kill()`, which also removes the entity from the visible world.
	 *
	 * @since 1.0.0
	 *
	 * @param ent - The entity to remove.
	 */
	removeEntity(ent: Entity): void {
		if (ent._killed) { return; }
		if (ent.name) {
			delete this.namedEntities[ent.name];
		}
		// We can not remove the entity from the entities[] array in the middle
		// of an update cycle, so remember it and remove it afterwards.
		ent._killed = true;
		this.deferredKill.push(ent);
		ent.emit(EntityEvents.KILL, ent);
		this.emit(WorldEvents.KILL, ent);
	}

	/**
	 * Floor height at a map position; 0 for flat levels. Stairs count as a smooth ramp.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param z - Optional. In a level with storeys: the height the storey is picked for
	 * (see `storeyAt()`). Default Infinity, the highest storey that exists there.
	 *
	 * @returns The height of the floor above the base floor, in world units.
	 */
	getFloorHeight(x: number, y: number, z = Infinity): number {
		this.setStoreyReference(z);
		return this.heightMap ? this.heightMap.getFloorHeight(x, y) : 0;
	}

	/**
	 * Ceiling height at a map position.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param z - Optional. In a level with storeys: the height the storey is picked for
	 * (see `storeyAt()`). Default Infinity, the highest storey that exists there.
	 *
	 * @returns The height of the ceiling above the base floor, in world units; `tilesize`
	 * for flat levels.
	 */
	getCeilingHeight(x: number, y: number, z = Infinity): number {
		this.setStoreyReference(z);
		return this.heightMap ? this.heightMap.getCeilingHeight(x, y) : this.tilesize;
	}

	/**
	 * Sets the height that the storey of the next height queries is picked for, in a
	 * level with storeys.
	 *
	 * @internal
	 */
	private setStoreyReference(z: number): void {
		const stack = this.storeyStack;
		if (stack) { stack.refZ = z; stack.refStep = 0; }
	}

	// ------------------------------------------------------------------
	// Changing the level at runtime: lifts, destructible walls, digging...
	// Only the sectors around a changed tile are rebuilt.

	/**
	 * Rebuilds everything that depends on a tile after it changed: the tile itself in the
	 * floor and ceiling maps, the tile and its four neighbours in the wall map and the
	 * height geometry, and (before the next draw) the meshes of the sectors around it.
	 * Does nothing while no level is loaded.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 */
	private touch(tx: number, ty: number): void {
		const sectors = this.culledSectors;
		if (!sectors) { return; }
		for (const map of this.backgroundMaps) {
			if (map instanceof WallMap) {
				// The faces of the neighbouring blocks depend on this tile, too
				map.refreshTile(tx, ty);
				map.refreshTile(tx - 1, ty); map.refreshTile(tx + 1, ty);
				map.refreshTile(tx, ty - 1); map.refreshTile(tx, ty + 1);
			}
			else if (map instanceof FloorMap) {
				map.refreshTile(tx, ty);
			}
		}
		const geometries = this.storeys.length
			? this.storeys.map(s => s.heightGeometry)
			: this.heightGeometry ? [this.heightGeometry] : [];
		for (const hg of geometries) {
			hg.refreshCell(tx, ty);
			hg.refreshCell(tx - 1, ty); hg.refreshCell(tx + 1, ty);
			hg.refreshCell(tx, ty - 1); hg.refreshCell(tx, ty + 1);
		}
		sectors.invalidateTile(tx, ty);
	}

	/**
	 * Sets the tile number of a tile in the `floor`, `ceiling` or `walls`
	 * map (0 removes it). For walls, also see `setSolid()`. The geometry around
	 * the tile is rebuilt before the next draw; if a floor tile was added or
	 * removed, the portals between the sectors are rebuilt as well. The collision
	 * map is not changed. Does nothing if the level has no such map or the
	 * position is outside of it.
	 *
	 * @since 1.0.0
	 *
	 * @param layer - The map to change.
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 * @param tile - The new 1-based tile number of the map's tileset; 0 = no tile.
	 */
	setTile(layer: 'floor' | 'ceiling' | 'walls', tx: number, ty: number, tile: number): void {
		const map = this.getMapByName(layer);
		if (!map || tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) { return; }
		const had = map.data[ty][tx] !== 0;
		map.data[ty][tx] = tile;
		if (layer === 'floor' && had !== (tile !== 0)) {
			// The walkable area changed, and with it what can be seen from where
			const fill = this.storeyFill;
			if (fill) { fill.data[ty][tx] = this.storeys.some(s => s.floorMap.hasTile(tx, ty)) ? 1 : 0; }
			this.culledSectors?.invalidatePortals();
		}
		this.touch(tx, ty);
	}

	/**
	 * Makes a tile solid or passable for the collision map, by writing 1 or 0 into its
	 * data. Nothing visible changes. Does nothing if the position is outside of the
	 * collision map. A level without a `collision` layer gets an empty collision map
	 * (sized like the floor map) the first time a tile is made solid.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 * @param solid - True to block entities, false to let them pass.
	 */
	setSolid(tx: number, ty: number, solid: boolean): void {
		if (this.storeyStack) {
			const row = this.storeyStack.edited().collisionMap.data[ty];
			if (row && tx >= 0 && tx < row.length) { row[tx] = solid ? 1 : 0; }
			return;
		}
		if (this.collisionMap === CollisionMap.staticNoCollision) {
			// A level without a `collision` layer gets an empty one on demand
			const floor = this.getMapByName('floor');
			if (!floor || !solid) { return; }
			this.collisionMap = new CollisionMap(floor.tilesize, floor.data.map(r => r.map(() => 0)));
		}
		const row = this.collisionMap.data[ty];
		if (row && tx >= 0 && tx < row.length) { row[tx] = solid ? 1 : 0; }
	}

	/**
	 * Sets the floor height of a tile (in world units). The level needs height layers.
	 * The geometry around the tile is rebuilt if the height actually changed. Entities
	 * are not moved by this call.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 * @param height - The new height of the floor above the base floor, in world units.
	 *
	 * @throws Error if the loaded level has no height layers.
	 */
	setFloorHeight(tx: number, ty: number, height: number): void {
		const hm = this.requireHeightMap();
		if ((this.storeyStack?.edited().heightMap ?? hm).floorAt(tx, ty) !== height) {
			hm.setFloor(tx, ty, height);
			this.touch(tx, ty);
		}
	}

	/**
	 * Turns a floor tile into stairs or a smooth ramp that rises to the floor of the
	 * neighbouring tile in the given direction, or back into a flat tile. The level
	 * needs height layers.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 * @param dir - Direction of ascent, a value of `STAIRS`; `STAIRS.NONE` makes it flat.
	 * @param ramp - Optional. True for a smooth ramp, false for steps. Default false.
	 *
	 * @throws If the level has no height layers.
	 */
	setStairs(tx: number, ty: number, dir: number, ramp = false): void {
		this.requireHeightMap().setStairs(tx, ty, dir, ramp);
		this.touch(tx, ty);
	}

	/**
	 * Sets the ceiling height of a tile (in world units). The level needs height layers.
	 * The geometry around the tile is rebuilt if the height actually changed.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 * @param height - The new height of the ceiling above the base floor, in world units
	 * (not an offset; a regular ceiling is at `tilesize`).
	 *
	 * @throws Error if the loaded level has no height layers.
	 */
	setCeilingHeight(tx: number, ty: number, height: number): void {
		const hm = this.requireHeightMap();
		if ((this.storeyStack?.edited().heightMap ?? hm).ceilingAt(tx, ty) !== height) {
			hm.setCeiling(tx, ty, height);
			this.touch(tx, ty);
		}
	}

	/**
	 * Turns a wall block into open floor - for destructible walls, secret
	 * doors, digging. `floor` and `ceiling` are the tile numbers to use
	 * (0 = none); the heights only apply to levels with height layers.
	 * Mind the headroom: a raised floor needs a raised ceiling, too.
	 * The tile becomes passable in the collision map and its wall tile is removed.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 * @param floor - 1-based tile number for the floor; 0 = no floor.
	 * @param ceiling - 1-based tile number for the ceiling; 0 = none. Default 0.
	 * @param floorHeight - Optional. New floor height in world units; unchanged if
	 * omitted. Ignored in flat levels.
	 * @param ceilingHeight - Optional. New ceiling height in world units above the base
	 * floor; unchanged if omitted. Ignored in flat levels.
	 */
	carve(
		tx: number, ty: number, floor: number, ceiling = 0, floorHeight?: number, ceilingHeight?: number
	): void {
		this.setSolid(tx, ty, false);
		if (this.heightMap) {
			if (floorHeight !== undefined) { this.heightMap.setFloor(tx, ty, floorHeight); }
			if (ceilingHeight !== undefined) { this.heightMap.setCeiling(tx, ty, ceilingHeight); }
		}
		this.setTile('walls', tx, ty, 0);
		this.setTile('ceiling', tx, ty, ceiling);
		this.setTile('floor', tx, ty, floor);
	}

	/**
	 * Turns a tile into a solid wall block with the given wall tile number: the opposite
	 * of `carve()`. The tile becomes solid in the collision map and its floor and ceiling
	 * tiles are removed. Heights are not changed.
	 *
	 * @since 1.0.0
	 *
	 * @param tx - Tile column.
	 * @param ty - Tile row.
	 * @param wall - 1-based tile number for the faces of the wall block.
	 */
	fill(tx: number, ty: number, wall: number): void {
		this.setSolid(tx, ty, true);
		this.setTile('floor', tx, ty, 0);
		this.setTile('ceiling', tx, ty, 0);
		this.setTile('walls', tx, ty, wall);
	}

	/**
	 * Returns the height map of the loaded level, for the methods that change heights.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @returns The height map.
	 *
	 * @throws Error if the loaded level has no height layers.
	 */
	private requireHeightMap(): HeightMap {
		if (!this.heightMap) {
			throw new Error('Diorama: changing heights needs a level with a "heights", "ceilingHeights", "stairs" or "ramps" layer');
		}
		return this.heightMap;
	}

	/**
	 * Briefly lights up the whole world (lightning, explosions, muzzle
	 * flashes): the color (0xRRGGBB) is added to `ambient` and fades out
	 * over `duration` seconds. The fade is linear. A new flash replaces one
	 * that is still fading. The sky, if there is one, is brightened as well.
	 *
	 * @since 1.0.0
	 *
	 * @param color - Color of the flash as 0xRRGGBB. Default 0xffffff.
	 * @param duration - Time until the flash has faded out, in seconds. Default 0.25.
	 * @param strength - Factor for the color; above 1 for a stronger flash. Default 1.
	 */
	flash(color = 0xffffff, duration = 0.25, strength = 1): void {
		const c = this.flashColor;
		c.r = (((color >> 16) & 0xff) / 255) * strength;
		c.g = (((color >> 8) & 0xff) / 255) * strength;
		c.b = ((color & 0xff) / 255) * strength;
		this.flashTime = this.flashDuration = duration;
	}

	/**
	 * Advances the world by one frame (by the plugin's `tick`): fades the flash, updates
	 * all living entities (including those spawned during this update), runs the entity
	 * vs. entity checks, removes the entities killed in this frame from `entities`
	 * (returning them to the pool of their class, if it has one) and updates the tile
	 * animations. Called by the plugin once per frame.
	 *
	 * @since 1.0.0
	 */
	update(): void {
		if (this.flashTime > 0) {
			this.flashTime = Math.max(0, this.flashTime - this.system.tick);
		}

		// Entities spawned during the update are updated in the same frame
		const entities = this.entities;
		for (let i = 0; i < entities.length; i++) {
			const ent = entities[i];
			if (!ent._killed) { ent.update(); }
		}

		this.checkEntities();

		// Remove all killed entities
		const kills = this.deferredKill;
		if (kills.length) {
			let n = 0;
			for (let i = 0; i < entities.length; i++) {
				const ent = entities[i];
				if (!ent._killed) { entities[n++] = ent; }
			}
			entities.length = n;

			for (let i = 0; i < kills.length; i++) {
				const ent = kills[i];
				const cls = ent.constructor as EntityClass;
				if (Object.prototype.hasOwnProperty.call(cls, 'pool')) {
					cls.pool!.push(ent);
				}
			}
			kills.length = 0;
		}

		// Update the animations of world tiles
		const anims = this.activeAnims;
		for (let i = 0; i < anims.length; i++) {
			anims[i].update();
		}
	}

	/**
	 * Entity vs. entity checks through a spatial hash (broad phase). Every entity is
	 * entered into the cells of `cellSize` pixels that its box on the map overlaps; pairs
	 * that share a cell and touch are passed on once per frame to have their `check()`
	 * called and their collision solved. Entities that neither check, get checked nor
	 * collide are skipped. Called by `update()`.
	 *
	 * @since 1.0.0
	 */
	checkEntities(): void {
		const cells = this.cells;
		const cellSize = this.cellSize;
		cells.forEach(clearCell);

		const entities = this.entities;
		// The "pair already checked" marks only hold for one pass
		for (let i = 0; i < entities.length; i++) { entities[i].__checkedBy = 0; }

		for (let i = 0; i < entities.length; i++) {
			const e = entities[i];

			// Skip entities that don't check, don't get checked and don't collide
			if (e._killed || (e.type === 0 && e.checkAgainst === 0 && e.collides === COLLIDES.NEVER)) {
				continue;
			}

			const xmin = Math.floor(e.pos.x / cellSize), ymin = Math.floor(e.pos.y / cellSize);
			const xmax = Math.floor((e.pos.x + e.size.x) / cellSize), ymax = Math.floor((e.pos.y + e.size.y) / cellSize);

			for (let x = xmin; x <= xmax; x++) {
				for (let y = ymin; y <= ymax; y++) {
					const key = (x * 73856093) ^ (y * 19349663);
					let cell = cells.get(key);
					if (!cell) {
						cells.set(key, (cell = []));
					}
					for (let c = 0; c < cell.length; c++) {
						const other = cell[c];
						// Check each pair only once, even if both span multiple cells
						if (other.__checkedBy !== e.id && e.touches(other)) {
							other.__checkedBy = e.id;
							this.checkPair(e, other);
						}
					}
					cell.push(e);
				}
			}
		}
	}

	/**
	 * Handles a pair of touching entities: calls `check()` on each one whose
	 * `checkAgainst` matches the `type` of the other, and solves the collision if their
	 * `collides` modes ask for it. Pairs with an entity killed earlier in this pass are
	 * skipped.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param a - The first entity.
	 * @param b - The second entity.
	 */
	private checkPair(a: Entity, b: Entity): void {
		// Entities killed earlier in this pass no longer take part
		if (a._killed || b._killed) { return; }

		// Do these entities want checks?
		if (a.checkAgainst & b.type) { this.checkOne(a, b); }
		if (b.checkAgainst & a.type) { this.checkOne(b, a); }

		// If this pair allows collision, solve it! At least one entity must
		// collide ACTIVE or FIXED, while the other one must not collide NEVER.
		if (a.collides && b.collides && a.collides + b.collides > COLLIDES.ACTIVE) {
			this.solveCollision(a, b);
		}
	}

	/**
	 * Calls `a.check(b)` and emits the check events.
	 *
	 * @since 1.1.0
	 * @internal
	 *
	 * @param a - The entity whose `checkAgainst` matched.
	 * @param b - The entity it overlaps.
	 */
	private checkOne(a: Entity, b: Entity): void {
		a.check(b);
		a.emit(EntityEvents.CHECK, b);
		this.emit(WorldEvents.CHECK, a, b);
	}

	/**
	 * Calls `collideWith()` on both entities of a separated pair and emits the collide
	 * events.
	 *
	 * @since 1.1.0
	 * @internal
	 *
	 * @param a - The first entity.
	 * @param b - The second entity.
	 * @param axis - The map axis on which they were pushed apart.
	 */
	private collided(a: Entity, b: Entity, axis: 'x' | 'y'): void {
		a.collideWith(b, axis);
		b.collideWith(a, axis);
		a.emit(EntityEvents.COLLIDE, b, axis);
		b.emit(EntityEvents.COLLIDE, a, axis);
		this.emit(WorldEvents.COLLIDE, a, b, axis);
	}

	/**
	 * Separates two colliding entities on the map. The axis is the one on which they did
	 * not overlap in the last frame (judged by their `last` positions); if they overlapped
	 * on neither axis nothing happens. Afterwards `collideWith()` is called on both with
	 * that axis. An entity that collides LITE, or whose partner collides FIXED, is the
	 * "weak" one and is the only one that is moved.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param a - The first entity.
	 * @param b - The second entity.
	 */
	private solveCollision(a: Entity, b: Entity): void {
		// If one entity is FIXED, or the other entity is LITE, the weak
		// (FIXED/NON-LITE) entity won't move in collision response
		let weak: Entity | null = null;
		if (a.collides === COLLIDES.LITE || b.collides === COLLIDES.FIXED) { weak = a; }
		else if (b.collides === COLLIDES.LITE || a.collides === COLLIDES.FIXED) { weak = b; }

		// Did they already overlap on the X-axis in the last frame? If so,
		// this must be a collision on the Y-axis
		if (a.last.x + a.size.x > b.last.x && a.last.x < b.last.x + b.size.x) {
			if (a.last.y < b.last.y) { this.separate(a, b, weak, 'y'); }
			else { this.separate(b, a, weak, 'y'); }
			this.collided(a, b, 'y');
		}
		else if (a.last.y + a.size.y > b.last.y && a.last.y < b.last.y + b.size.y) {
			if (a.last.x < b.last.x) { this.separate(a, b, weak, 'x'); }
			else { this.separate(b, a, weak, 'x'); }
			this.collided(a, b, 'x');
		}
	}

	/**
	 * Pushes two overlapping entities apart on one axis; `first` is the left/top one.
	 * With a weak entity only that one is moved, by the full overlap, and its velocity on
	 * the axis is reflected (scaled by its `bounciness`) plus the velocity of the other.
	 * Otherwise both move by half the overlap and take on half of their relative
	 * velocity, in opposite directions. All moves are traced through the collision map,
	 * so nobody is pushed into a wall.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param first - The entity with the smaller position on the axis.
	 * @param second - The entity with the larger position on the axis.
	 * @param weak - The only entity that may be moved, or null if both move.
	 * @param axis - The map axis to separate on.
	 */
	private separate(first: Entity, second: Entity, weak: Entity | null, axis: 'x' | 'y'): void {
		const map = this.collisionMap;
		const nudge = first.pos[axis] + first.size[axis] - second.pos[axis];
		const isX = axis === 'x';

		if (weak) {
			// We have a weak entity, so just move this one
			const strong = first === weak ? second : first;
			weak.vel[axis] = -weak.vel[axis] * weak.bounciness + strong.vel[axis];
			const d = weak === first ? -nudge : nudge;
			weak.pos[axis] = map.trace(
				weak.pos.x, weak.pos.y, isX ? d : 0, isX ? 0 : d, weak.size.x, weak.size.y,
				weak.pos.z, weak.stepHeight, weak.height
			).pos[axis];
		}
		else {
			// Normal collision - both move
			const v2 = (first.vel[axis] - second.vel[axis]) / 2;
			first.vel[axis] = -v2;
			second.vel[axis] = v2;

			const h = nudge / 2;
			first.pos[axis] = Math.floor(map.trace(
				first.pos.x, first.pos.y, isX ? -h : 0, isX ? 0 : -h, first.size.x, first.size.y,
				first.pos.z, first.stepHeight, first.height
			).pos[axis]);
			second.pos[axis] = Math.ceil(map.trace(
				second.pos.x, second.pos.y, isX ? h : 0, isX ? 0 : h, second.size.x, second.size.y,
				second.pos.z, second.stepHeight, second.height
			).pos[axis]);
		}
	}

	/**
	 * Draws the complete frame: world first, then the HUD (without fog). In order: clears
	 * color and depth with `clearColor`, draws the sky (without effects, brightened by
	 * the current flash), sets the see-through hole, the ambient tint (plus flash) and
	 * the dynamic lights, draws the visible sectors with their entities and finally the
	 * HUD. Called by the plugin when it renders the scene.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer to draw with.
	 */
	draw(renderer: Renderer): void {
		const c = this.clearColor;
		if (c) { renderer.setClearColor(c[0], c[1], c[2]); }
		else { renderer.setClearColor(0, 0, 0); }
		renderer.clear(true, true);

		// Ambient tint plus the current flash
		const a = this.ambient;
		const f = this.flashDuration > 0 ? this.flashTime / this.flashDuration : 0;
		const fc = this.flashColor;
		const fr = fc.r * f, fg = fc.g * f, fb = fc.b * f;

		if (this.sky) {
			renderer.setEffectsEnabled(false);
			const sf = this.sky.flash;
			sf.r = fr; sf.g = fg; sf.b = fb;
			this.sky.draw(renderer, this.system.camera, this.system.horizontalFov() * (Math.PI / 180));
			renderer.setEffectsEnabled(true);
		}

		const hole = this.seeThrough;
		if (hole) { renderer.setSeeThrough(hole.x, hole.z - this.tilesize / 2, hole.y, hole.radius); }
		else { renderer.setSeeThrough(null); }

		renderer.setAmbient(a.r + fr, a.g + fg, a.b + fb);
		this.submitLights(renderer);
		this.drawWorld(renderer);

		renderer.setFogEnabled(false);
		this.drawHud(renderer);
		renderer.setFogEnabled(true);
	}

	/**
	 * Picks the lights closest to the camera and hands them to the renderer: at most
	 * `MAX_LIGHTS` out of `lights` and the `light` of all living entities, by their
	 * distance to the camera on the map (height is ignored). Positions are converted to
	 * GL space. The light of an entity sits above the center of its box, at its `light.z`
	 * above the entity's `pos.z`; without a `z`, at half the height of its scaled tile,
	 * or at half a tilesize if it has no tile.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param renderer - The renderer to set the lights on.
	 */
	private submitLights(renderer: Renderer): void {
		const cam = this.system.camera.position;
		const pos = this.lightPos, col = this.lightColor, dist = this.lightDist;
		const half = this.tilesize / 2;
		let count = 0;

		const add = (x: number, y: number, z: number, radius: number, r: number, g: number, b: number): void => {
			const dx = x - cam[0], dy = y - cam[2];
			const d = dx * dx + dy * dy;
			let slot = count;
			if (count < MAX_LIGHTS) { count++; }
			else {
				// Replace the farthest light, if this one is closer
				slot = 0;
				for (let i = 1; i < MAX_LIGHTS; i++) { if (dist[i] > dist[slot]) { slot = i; } }
				if (dist[slot] <= d) { return; }
			}
			dist[slot] = d;
			pos[slot * 4] = x; pos[slot * 4 + 1] = z - half; pos[slot * 4 + 2] = y; pos[slot * 4 + 3] = radius;
			col[slot * 3] = r; col[slot * 3 + 1] = g; col[slot * 3 + 2] = b;
		};

		const lights = this.lights;
		for (let i = 0; i < lights.length; i++) {
			const l = lights[i];
			add(l.x, l.y, l.z, l.radius, l.r, l.g, l.b);
		}
		const entities = this.entities;
		for (let i = 0; i < entities.length; i++) {
			const e = entities[i], l = e.light;
			if (l && !e._killed) {
				const lz = l.z ?? (e.tile ? (e.tile.tileHeight * e.scale) / 2 : half);
				add(e.pos.x + e.size.x / 2, e.pos.y + e.size.y / 2, e.pos.z + lz, l.radius, l.r, l.g, l.b);
			}
		}
		renderer.setLights(count, pos, col);
	}

	/**
	 * Draws the level geometry and the entities that are visible from the plugin's
	 * camera: sets the camera on the renderer, copies `cullDistance` to the culled
	 * sectors and lets them draw, with the view direction taken from the yaw of the
	 * camera and the fov from the plugin's `cullFov()`. Does nothing while no level is
	 * loaded.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer to draw with.
	 */
	drawWorld(renderer: Renderer): void {
		const sectors = this.culledSectors;
		if (!sectors) { return; }

		const system = this.system;
		const camera = system.camera;
		renderer.setCamera(camera);

		sectors.maxDistance = this.cullDistance;
		sectors.draw(
			renderer,
			camera.position[0], camera.position[2],
			-camera.rotation[1] - Math.PI / 2,
			system.cullFov()
		);
	}

	/**
	 * Draws the HUD. Override or replace to draw your own. This implementation draws
	 * `hud`, if one is set. Called by `draw()` after the world, with fog and the other
	 * effects switched off.
	 *
	 * @since 1.0.0
	 *
	 * @param _renderer - The renderer of the frame. Not used by this implementation.
	 */
	drawHud(_renderer: Renderer): void {
		this.hud?.draw();
	}
}

/**
 * Empties one cell of the spatial hash, keeping the array for reuse. Used as the
 * callback when all cells are reset at the start of `World.checkEntities()`.
 *
 * @since 1.0.0
 * @internal
 *
 * @param cell - The entities of the cell.
 */
function clearCell(cell: Entity[]): void {
	cell.length = 0;
}

/**
 * Returns the tileset texture key of a level layer.
 *
 * @since 1.0.0
 * @internal
 *
 * @param layer - The layer of the level data.
 *
 * @returns The Phaser texture key of the layer's tileset.
 *
 * @throws If the layer has no `tilesetName`.
 */
function requireTileset(layer: LevelLayer): string {
	if (!layer.tilesetName) {
		throw new Error(`Diorama: the level layer "${layer.name}" needs a tilesetName (a Phaser texture key)`);
	}
	return layer.tilesetName;
}
