# Levels

A level is a `LevelData` object: a list of entities and a list of layers. Each layer is a grid of numbers with a name that says what the grid is for. The format is the one of Weltmeister, the level editor of the Impact engine, so Weltmeister levels load unchanged; Phaser tilemaps (for example from Tiled) are converted with `levelFromTilemap()`, and levels can just as well be built in code.

```ts
diorama.loadLevel(level);
// the same as
diorama.world.loadLevel(level);
```

Loading a level replaces the current one. The plugin builds the maps of all layers, removes wall faces nobody can see, applies the light map, divides the level into sectors for culling, spawns the entities in the order they are listed and finally calls `ready()` on every spawned entity.

## Layers

A layer is a `LevelLayer`: a `name`, a `tilesize` in pixels, the grid in `data` (rows first: `data[tileY][tileX]`) and, for layers with textures, the `tilesetName`. Layers are recognised by their name; layers with other names are ignored, so a level may carry extra layers for your own use.

| Layer | Needs a tileset | What it does |
| --- | --- | --- |
| `floor` | yes | The floor tiles. Required. It also defines where the player can be: the culling only looks into areas that have floor tiles, and the tilesize of the level is the tilesize of this layer. |
| `ceiling` | yes | The ceiling tiles. Where a tile has no ceiling, the sky (if any) shows through. |
| `walls` | yes | Wall blocks. Each block shows its tile on its four sides; faces that do not border a floor tile are removed. |
| `collision` | no | 0 is passable, every other value is solid for entities. The values of `DIAGONAL` make [diagonal walls](./diagonal-walls.md). |
| `light` | yes, or `colors` | A tint per tile, see [Lighting, sky and fog](./lighting.md#light-maps). |
| `light-*` | yes, or `colors` | More light layers, for example `light-colors`. All light layers are multiplied. |
| `heights` | no | Floor height per tile, multiplied by the layer property `scale`. See [Heights, stairs and ramps](./heights.md). |
| `ceilingHeights` | no | Ceiling offset per tile relative to the regular ceiling, multiplied by `scale`. Negative values lower the ceiling. |
| `stairs` | no | Stairs: a `STAIRS` direction per tile. The layer property `steps` sets the number of steps per tile (default 4). |
| `ramps` | no | Smooth ramps: the same values as `stairs`, drawn as one slope. |

Use the same `tilesize` for all layers of a level. A level without `ceiling`, `walls` or `collision` layers is valid; a level without a `floor` layer makes `loadLevel()` throw an error.

## Tile numbers

In the `floor`, `ceiling`, `walls` and `light` layers, a value is a **1-based** tile number of the layer's tileset and 0 means "no tile". Tile 1 is the top left tile of the tileset image, and the numbers continue row by row, left to right. This is the convention of Weltmeister; for Tiled it is the global tile id minus the first id of the tileset, plus one.

Other parts of the plugin count from 0: frame numbers of sprite sheets, the keys of `world.backgroundAnims` and the `tile` of a `Tile` or `HudTile` all start at 0 for the top left tile. Where both appear next to each other, as in tile animations, subtract 1 from the level's tile number.

## Tilesets

The `tilesetName` of a layer is the key of a Phaser texture, which has to be loaded before the level is:

```ts
this.load.image('dungeon', 'assets/dungeon-tiles.png');
// later
const floor = { name: 'floor', tilesize: 64, tilesetName: 'dungeon', data: [[1, 1], [1, 1]] };
```

The tiles have to be square, exactly `tilesize` pixels wide, and packed in a grid that starts at the top left corner without margin or spacing between the tiles. Each of the floor, ceiling and walls layers may use its own tileset; the world meshes are grouped by texture.

When the GPU samples a texture at the very edge of a tile it can pick up a sliver of the neighbouring tile, which shows as thin lines between tiles. To prevent this the plugin redraws every tileset once with a one pixel border around each tile, a copy of the tile's own edge pixels. The copy is a Phaser canvas texture named `__diorama_seams_<key>`. If your tilesets already account for this, or you want to keep the original texture untouched, set `Map.fixTileSeams = false` before loading the level.

### Animated tiles

Map tiles can be animated: every tile of a map that shows a certain tile number then plays an `Animation` through other tiles of the same tileset. Assign the animations per tileset key before loading the level. The keys and the frame numbers are 0-based tile numbers, and the animation needs no sprite sheet:

```ts
// Tile 7 of the 'dungeon' tileset (1-based, as in the level) cycles through tiles 7, 8 and 9
diorama.world.backgroundAnims = {
	dungeon: { [7 - 1]: new Animation(null, 0.2, [6, 7, 8]) }
};
diorama.loadLevel(level);
```

The animations are advanced by the world once per frame. Only the 96 bytes of each changed quad are uploaded when a frame changes, so animated tiles are cheap. The boost pads of [Wisp Circuit](../../../race.html) and the water of [Wisp Tale](../../../jrpg.html) are animated tiles.

## Entities in a level

The `entities` list holds `LevelEntity` objects, `{ type, x, y, settings }`. `type` is the name of an entity class registered with `world.registerEntities()`, `x` and `y` are the map position of the top left corner of the entity's collision box, and the optional `settings` are copied onto the new entity as properties (see [Entities](./entities.md)). Register the classes before loading the level; an unknown type makes `loadLevel()` throw.

```ts
diorama.world.registerEntities({ Player, Blob, Door });
diorama.loadLevel({
	entities: [
		{ type: 'Player', x: 96, y: 96 },
		{ type: 'Blob', x: 320, y: 200, settings: { name: 'boss', health: 40 } }
	],
	layer: [ /* ... */ ]
});
```

When every entity of the level exists, the world calls `ready()` on each of them. That is the place to look up other entities of the level, for example with `world.getEntityByName('boss')`. Entities spawned later do not get a `ready()` call.

## Weltmeister levels

Weltmeister saves a level as a JavaScript module for Impact. The level data is the JSON object between the comments `/*JSON[*/` and `/*]JSON*/` in that file, and it can be passed to `loadLevel()` as it is. One way to load it with Phaser is to load the file as text and cut the JSON out:

```ts
// In preload(): this.load.text('level1', 'lib/game/levels/level1.js');
const source = this.cache.text.get('level1') as string;
const start = source.indexOf('/*JSON[*/') + '/*JSON[*/'.length;
const end = source.indexOf('/*]JSON*/');
const level = JSON.parse(source.slice(start, end)) as LevelData;
this.diorama.loadLevel(level);
```

Weltmeister stores the tileset of a layer as the path of the image, for example `media/tiles.png`. Because `tilesetName` is used as a Phaser texture key, load the image under exactly that key: `this.load.image('media/tiles.png', 'media/tiles.png')`. The other properties Weltmeister writes, such as `distance`, `repeat` or `foreground`, are ignored.

The collision tiles of Weltmeister's collision tileset work as follows: 1 and every other non-zero value is solid, the four 45 degree slope tiles (2, 13, 24 and 35) become diagonal walls, and the other slope tiles and the one-way tiles count as solid.

## Tiled maps and Phaser tilemaps

`levelFromTilemap()` converts a Phaser `Tilemap`, for example one loaded from a Tiled JSON file, into level data:

```ts
// In preload():
//   this.load.tilemapTiledJSON('level1', 'assets/level1.json');
//   this.load.image('tiles', 'assets/tiles.png');
const map = this.make.tilemap({ key: 'level1' });
this.diorama.loadLevel(levelFromTilemap(map, { tilesets: { 'Dungeon Tiles': 'tiles' } }));
```

The rules of the conversion:

- Every tile layer becomes a level layer with the same name, so name the layers of the map like the layers above (`floor`, `ceiling`, `walls`, `collision` and so on).
- Each layer may use one tileset. Its tile numbers become 1-based numbers within that tileset, and its `tilesetName` is the name of the Tiled tileset, or the texture key given for that name in the `tilesets` option.
- In the `collision` layer every tile becomes 1, whatever its tileset. Diagonal walls therefore can not come from a Tiled collision layer; write `DIAGONAL` values into the converted layer data before loading it if you need them.
- In the height layers (`heights`, `ceilingHeights`, `stairs`, `ramps`) the value of a cell is the 1-based tile number in the layer's tileset. A small tileset of numbered tiles makes such layers easy to paint.
- Custom properties of a tile layer, such as `scale` and `steps`, are copied onto the level layer.
- Every object of every object layer becomes an entity. Its type is the object's type, or its name if it has no type; its position is the object's `x` and `y`; its settings are its custom properties plus its `name`. Note that Tiled stores the bottom left corner as the position of a tile object, while rectangles and points are stored by their top left corner.
- The tilesize of a layer is its tile width, or the tile width of the map.

The `levelFromTilemap` call only reads the tilemap; it does not need the tilemap layers to be created with Phaser, and it does not change the map.

## Levels built in code

Since a level is plain data, it can be generated. A common pattern is to draw the level as an array of strings and turn every character into tile numbers per layer:

```ts
const plan = [
	'#####',
	'#..E#',
	'#.###',
	'#...#',
	'#####'
];
const TS = 64;
const layer = (name: string, value: (c: string) => number, tilesetName?: string): LevelLayer => ({
	name, tilesize: TS, tilesetName, data: plan.map(row => [...row].map(value))
});
const entities: LevelEntity[] = [];
plan.forEach((row, ty) => [...row].forEach((c, tx) => {
	if (c === 'E') { entities.push({ type: 'Blob', x: tx * TS + 24, y: ty * TS + 24 }); }
}));
const level: LevelData = {
	entities,
	layer: [
		layer('floor', c => (c === '#' ? 0 : 1), 'tiles'),
		layer('ceiling', c => (c === '#' ? 0 : 2), 'tiles'),
		layer('walls', c => (c === '#' ? 3 : 0), 'tiles'),
		layer('collision', c => (c === '#' ? 1 : 0))
	]
};
```

[Wisp Hollow](../../../maze.html) generates a new maze this way on every run, and [Wisp Bastion](../../../octo.html) writes its octagonal halls, including diagonal walls, as strings.

Keep in mind that the world uses the layer data of a level as it is, without copying it. Runtime changes such as `world.setTile()` and `world.setSolid()` write into those arrays. If you load the same `LevelData` object again (for example after a restart) and want the original level back, load a fresh copy, such as `structuredClone(level)`.

## Before loading

A few settings are read when a level is loaded and have to be set before `loadLevel()`:

- the entity classes, with `world.registerEntities()`;
- the tile animations, `world.backgroundAnims`;
- the sector size used for culling, `world.sectorSize` (see [Performance](./performance.md));
- `Map.fixTileSeams`.

Everything else, such as fog, lights, the sky or gravity, can be changed at any time.
