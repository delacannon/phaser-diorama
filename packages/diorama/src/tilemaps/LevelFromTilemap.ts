import type * as Phaser from 'phaser';
import type { EntitySettings } from '../entities/Entity.js';
import type { LevelData, LevelLayer } from '../world/World.js';

/**
 * Options for `levelFromTilemap()`.
 *
 * @since 1.0.0
 */
export interface TilemapLevelOptions {
	/** Maps Tiled tileset names to Phaser texture keys. Default: the tileset name is the key. */
	tilesets?: Record<string, string>;
}

/**
 * Converts a Phaser Tilemap (e.g. made with Tiled) into Diorama level
 * data. Like with Weltmeister levels, the tile layers have to be named
 * `floor`, `ceiling`, `walls`, `light` and `collision` (plus the optional
 * `heights`, `ceilingHeights`, `stairs` and `ramps` layers, whose values are the tile
 * numbers of their tileset; custom layer properties such as `scale` and
 * `steps` are passed through). Each layer may use one tileset. Objects of
 * all object layers become entities; the object's type (class) or name is
 * used as the entity type.
 *
 * Every tile layer of the map becomes one level layer with the same name.
 * The tile numbers are 1-based within the tileset of the layer (the first
 * tileset that one of its tiles belongs to) and 0 for empty cells. In the
 * `collision` layer every tile becomes 1, whatever its tileset. The
 * tilesize of a layer is its tile width, or the tile width of the map.
 *
 * An entity is placed at the x/y of its object, in pixels on the map. Its
 * settings are the custom properties of the object plus `name`, if the
 * object has one.
 *
 * ```ts
 * const map = this.make.tilemap({ key: 'level1' });
 * this.diorama.loadLevel(levelFromTilemap(map, { tilesets: { 'Basic Tiles': 'tiles' } }));
 * ```
 *
 * @since 1.0.0
 *
 * @param map - The Phaser Tilemap. Its `layers`, `tilesets` and `objects` are read; the
 * map is not modified.
 * @param options - Optional. See TilemapLevelOptions. Default `{}`.
 *
 * @returns New level data for `World.loadLevel()`.
 */
export function levelFromTilemap(map: Phaser.Tilemaps.Tilemap, options: TilemapLevelOptions = {}): LevelData {
	const level: LevelData = { entities: [], layer: [] };

	for (const layer of map.layers) {
		let tileset: Phaser.Tilemaps.Tileset | undefined;
		const isCollision = layer.name === 'collision';

		const data = layer.data.map(row => row.map(tile => {
			const index = tile ? tile.index : -1;
			if (index < 0) { return 0; }
			if (isCollision) { return 1; }
			tileset ??= map.tilesets.find(ts => index >= ts.firstgid && index < ts.firstgid + ts.total);
			return tileset ? index - tileset.firstgid + 1 : 0;
		}));

		// Custom layer properties first (e.g. `scale` and `steps` of the height layers),
		// so that they can not replace the layer's own fields
		const out = {} as LevelLayer;
		copyProperties(layer.properties as unknown, out);
		out.name = layer.name;
		out.tilesize = layer.tileWidth || map.tileWidth;
		out.data = data;
		delete out.tilesetName;
		if (tileset) {
			out.tilesetName = options.tilesets?.[tileset.name] ?? tileset.name;
		}
		level.layer.push(out);
	}

	for (const objectLayer of map.objects || []) {
		for (const obj of objectLayer.objects) {
			const settings: EntitySettings = {};
			copyProperties(obj.properties as unknown, settings);
			if (obj.name) { settings.name = obj.name; }
			level.entities.push({ type: obj.type || obj.name, x: obj.x ?? 0, y: obj.y ?? 0, settings });
		}
	}

	return level;
}

/**
 * Copies custom properties onto an object. Tiled stores custom properties as a
 * list of { name, value }; older exports as a plain object. Both forms are
 * supported; anything else is ignored. Existing members of the target with the
 * same name are overwritten.
 *
 * @since 1.0.0
 * @internal
 *
 * @param props - The custom properties of a layer or an object, in either form.
 * @param target - The object the properties are assigned to.
 */
function copyProperties(props: unknown, target: Record<string, unknown>): void {
	if (Array.isArray(props)) {
		for (const p of props as { name: string; value: unknown }[]) { target[p.name] = p.value; }
	}
	else if (props && typeof props === 'object') {
		Object.assign(target, props);
	}
}
