# API reference: tilemaps

Conversion of Phaser Tilemaps (e.g. from Tiled) into Diorama level data

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## TilemapLevelOptions

*interface* - `src/tilemaps/LevelFromTilemap.ts`

```ts
interface TilemapLevelOptions
```

Options for `levelFromTilemap()`.

### TilemapLevelOptions.tilesets

```ts
tilesets?: Record<string, string>
```

Maps Tiled tileset names to Phaser texture keys. Default: the tileset name is the key.

## levelFromTilemap

*function* - `src/tilemaps/LevelFromTilemap.ts`

```ts
function levelFromTilemap(map: Phaser.Tilemaps.Tilemap, options?: TilemapLevelOptions): LevelData
```

Converts a Phaser Tilemap (e.g. made with Tiled) into Diorama level
data. Like with Weltmeister levels, the tile layers have to be named
`floor`, `ceiling`, `walls`, `light` and `collision` (plus the optional
`heights`, `ceilingHeights`, `stairs` and `ramps` layers, whose values are the tile
numbers of their tileset; custom layer properties such as `scale` and
`steps` are passed through). Each layer may use one tileset. Objects of
all object layers become entities; the object's type (class) or name is
used as the entity type.

Every tile layer of the map becomes one level layer with the same name.
The tile numbers are 1-based within the tileset of the layer (the first
tileset that one of its tiles belongs to) and 0 for empty cells. In the
`collision` layer every tile becomes 1, whatever its tileset. The
tilesize of a layer is its tile width, or the tile width of the map.

An entity is placed at the x/y of its object, in pixels on the map. Its
settings are the custom properties of the object plus `name`, if the
object has one.

```ts
const map = this.make.tilemap({ key: 'level1' });
this.diorama.loadLevel(levelFromTilemap(map, { tilesets: { 'Basic Tiles': 'tiles' } }));
```

#### Parameters

- `map` - The Phaser Tilemap. Its `layers`, `tilesets` and `objects` are read; the map is not modified.
- `options` - Optional. See TilemapLevelOptions. Default `{}`.

**Returns:** New level data for `World.loadLevel()`.
