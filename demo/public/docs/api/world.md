# API reference: world

The World, its tile/wall/light/collision/height maps, tiles, meshes and sector culling

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## CollisionMap

*class* - `src/world/CollisionMap.ts`

```ts
class CollisionMap extends TileMap
```

Tile based collision map: moves boxes over a grid of tiles and stops them at solid
tiles (a swept, tile by tile trace). Every non-zero tile is solid, except the diagonal tiles of DIAGONAL,
of which only one triangular half is solid.

With a `heightMap` assigned, tiles also block when their floor is more than
`stepHeight` above the traced box (`z`) or when there is not enough room
below their ceiling for a box of `bodyHeight`.

The World creates one from the `collision` layer of a level and keeps it in
`World.collisionMap`; entities move through it with `trace()`.

NOTE: for speed, `trace()` returns the same result object on every call.
Copy the values if you need to keep them around.

### CollisionMap.staticNoCollision

```ts
static readonly staticNoCollision: CollisionMap
```

A map without any collisions: its `trace()` always moves the box by the full
distance. It is what `World.collisionMap` holds while no level with a collision
layer is loaded. It has no tiles (width and height 0).

### CollisionMap.heightMap

```ts
heightMap: HeightMap | null
```

Optional floor/ceiling heights that take part in the trace. Null for a flat level:
then only the tiles of `data` block. The World assigns it when the level has
height layers.

**Default:** `null`

### CollisionMap.res

*internal*

```ts
protected readonly res: TraceResult
```

The one result object that every `trace()` call fills in and returns.

### CollisionMap.constructor

```ts
new CollisionMap(tilesize: number, data: MapData)
```

#### Parameters

- `tilesize` - Edge length of a tile in pixels.
- `data` - The collision tiles as `data[tileY][tileX]`: 0 = passable, anything else = solid. The array is used as is, not copied.

### CollisionMap.hasDiagonals

```ts
readonly hasDiagonals: boolean
```

True if the map had diagonal tiles (see DIAGONAL) when it was created. Traces
then advance in steps of an eighth of a tile instead of a whole one, so that fast
boxes and lines of sight can not skip the thin ends of a diagonal wall.

### CollisionMap.trace

```ts
trace(x: number, y: number, vx: number, vy: number, objectWidth: number, objectHeight: number, z?: number, stepHeight?: number, bodyHeight?: number): TraceResult
```

Moves a box of the given size from (x, y) by (vx, vy) and reports where it ends up.
The box stops at the edge of the first blocking tile, separately for each axis (the
x axis is resolved first), so it slides along walls. Movements longer than a tile
are split into steps of at most one tile, so fast boxes do not tunnel through walls.
Outside of the map nothing blocks.

The three height parameters only matter when a `heightMap` is assigned.

#### Parameters

- `x` - Horizontal map position of the box (its left edge), in pixels.
- `y` - Vertical map position of the box (its top edge), in pixels.
- `vx` - Distance to move on the x axis, in pixels (not a velocity per second).
- `vy` - Distance to move on the y axis, in pixels.
- `objectWidth` - Size of the box on the x axis, in pixels.
- `objectHeight` - Size of the box on the y axis of the map, in pixels.
- `z` - Height of the bottom of the box above the base floor, in world units. Default 0.
- `stepHeight` - A tile blocks when its floor is more than this above `z`, in world units. Default 0.
- `bodyHeight` - Vertical extent of the box, in world units. A tile blocks when there is less room than this between its ceiling and the higher of its floor and `z`. 0 = no headroom test. Default 0.

**Returns:** The result, which is the same object on every call; copy what you need to keep.

### CollisionMap.diagonalAt

```ts
diagonalAt(tx: number, ty: number): DiagonalCorner | null
```

Tells if a tile is a diagonal wall.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.

**Returns:** The solid corner of the tile, or null if it is not a diagonal tile.

## CulledSectors

*class* - `src/world/CulledSectors.ts`

```ts
class CulledSectors
```

CulledSectors divides a world into square sectors of `sectorSize` tiles.

The `fillMap` is used as a guide of walkable space - this is usually the
floor map. The `geometryMaps` contain all maps of which the geometry
should be combined into one mesh per sector.

Once created, the visible parts of the map can be drawn given an (x, y)
position, a view angle and a fov. CulledSectors recursively traverses
through all visible portals between sectors and draws the world meshes and
entities of every sector it reaches.

Entities carry `__sectorX/Y` properties that denote the sector they live
in. When an entity moves it has to call `moveEntity()`.

The traversal is allocation free: frustums are passed as plain numbers and
the list of visible sectors is reused between frames.

The World creates one in `World.loadLevel()` and keeps it in
`World.culledSectors`.

### CulledSectors.sectorSize

```ts
readonly sectorSize: number
```

Edge length of a sector, in tiles.

### CulledSectors.tilesize

```ts
readonly tilesize: number
```

Edge length of a tile in pixels, taken from the fill map.

### CulledSectors.sectors

```ts
readonly sectors: (Sector | undefined)[][]
```

The sectors as `sectors[sectorY][sectorX]`. The grid is sparse: rows and sectors
only exist where the fill map has tiles (or where a tile was invalidated).

### CulledSectors.numSectors

```ts
numSectors: number
```

The number of sectors created so far.

**Default:** `0`

### CulledSectors.sectorsTraversed

```ts
sectorsTraversed: number
```

Number of sector visits during the last traversal. A sector that is seen through
several portals is counted once for each.

**Default:** `0`

### CulledSectors.maxDistance

```ts
maxDistance: number
```

Portals farther away than this are not looked through. Set it to the
distance at which everything has faded into the fog anyway; in long,
open levels this saves a lot of traversal and draw calls. In pixels on the
map, measured from the view position to the nearest point of the portal.
`World.drawWorld()` overwrites it with `World.cullDistance` every frame.

**Default:** `Infinity`

### CulledSectors.drawEntitiesEnabled

```ts
drawEntitiesEnabled: boolean
```

Set to false to skip drawing entities (debugging).

**Default:** `true`

### CulledSectors.constructor

```ts
new CulledSectors(fillMap: TileMap, geometryMaps: GeometryMap[], sectorSize?: number)
```

#### Parameters

- `fillMap` - The map that marks walkable space, usually the floor map: sectors and portals are created where it has tiles. Its tilesize is used for all maps.
- `geometryMaps` - All maps whose tiles are merged into the sector meshes.
- `sectorSize` - Edge length of a sector, in tiles. Default 4.

### CulledSectors.invalidateTile

```ts
invalidateTile(tx: number, ty: number): void
```

Call after the geometry of a tile changed at runtime (its tile number,
its height, ...). The meshes of the sectors around it are rebuilt
before the next frame is drawn. That is the sector of the tile and, as
faces of neighbouring tiles may have changed too, the sectors of its 8
neighbours; sectors that do not exist yet are created. Positions outside
of the fill map are skipped.

#### Parameters

- `tx` - Tile column of the changed tile.
- `ty` - Tile row of the changed tile.

### CulledSectors.invalidatePortals

```ts
invalidatePortals(): void
```

Call after the walkable area (the fill map) changed: the portals between sectors
are rebuilt, all of them, before the next frame is drawn.

### CulledSectors.draw

```ts
draw(renderer: Renderer, cx: number, cy: number, angle: number, fov: number): void
```

Draws everything that is visible from a position on the map: first applies pending
runtime changes, then collects the visible sectors and draws their world meshes
and, unless `drawEntitiesEnabled` is false, their entities. The camera has to be
set on the renderer already.

#### Parameters

- `renderer` - The renderer to draw with.
- `cx` - Map x of the view position, in pixels.
- `cy` - Map y of the view position, in pixels.
- `angle` - View direction on the map in radians: 0 looks along +x, PI / 2 along +y.
- `fov` - Horizontal field of view in radians. Values of 180 degrees and more are limited to just below 180 degrees.

### CulledSectors.drawWorld

```ts
drawWorld(renderer: Renderer, visibleSectors: Sector[]): void
```

Draws the world meshes of the given sectors, after bringing their animated tiles
up to date.

#### Parameters

- `renderer` - The renderer to draw with.
- `visibleSectors` - The sectors to draw, e.g. from `collectVisibleSectors()`.

### CulledSectors.drawEntities

```ts
drawEntities(renderer: Renderer, visibleSectors: Sector[]): void
```

Draws the entities of the given sectors. Entities with a `zIndex` of 0 are drawn
right away, sector by sector; the others are drawn afterwards, sorted by ascending
`zIndex`.

#### Parameters

- `renderer` - The renderer to draw with.
- `visibleSectors` - The sectors to draw, e.g. from `collectVisibleSectors()`.

### CulledSectors.collectVisibleSectors

```ts
collectVisibleSectors(cx: number, cy: number, angle: number, fov: number): Sector[]
```

Returns all sectors visible from (cx, cy). The returned array is reused
by the next call. Starting at the sector that contains the position, the
view frustum is followed through every portal it can see, narrowing at
each one. Also updates `sectorsTraversed`.

If the position is not inside an existing sector (outside of the map or of
the walkable area), all sectors within `maxDistance` are returned instead, so
a camera above or beside the level still shows it.

#### Parameters

- `cx` - Map x of the view position, in pixels.
- `cy` - Map y of the view position, in pixels.
- `angle` - View direction on the map in radians: 0 looks along +x, PI / 2 along +y.
- `fov` - Horizontal field of view in radians; limited to 0.98 * PI.

**Returns:** The visible sectors, the one containing the position first.

### CulledSectors.moveEntity

```ts
moveEntity(ent: SectorEntity): void
```

Registers an entity with the sector that contains its center, removing it from its
previous sector. Has to be called when an entity is created and whenever it moved;
it returns early if the sector did not change. If there is no sector at the new
position, the entity is in no sector's list and is not drawn.

#### Parameters

- `ent` - The entity that moved.

### CulledSectors.removeEntity

```ts
removeEntity(ent: SectorEntity): void
```

Removes an entity from its sector, so that it is no longer drawn, and resets its
`__sectorX`, `__sectorY` (null) and `__sectorIndex` (-1). Safe to call for an
entity that is in no sector.

#### Parameters

- `ent` - The entity to remove.

### CulledSectors.destroy

```ts
destroy(renderer: Renderer): void
```

Frees the GPU buffers of all sector meshes and empties the list of visible sectors.
The instance must not be drawn afterwards. Called by `World.clearLevel()`.

#### Parameters

- `renderer` - The renderer that owns the GPU buffers of the meshes.

## HeightGeometry

*class* - `src/world/HeightGeometry.ts`

```ts
class HeightGeometry extends TileMap implements GeometryMap
```

Generates all vertical geometry of a level with a HeightMap: the walls
(from the floor up to the ceiling of the tile they face), the risers
between floors of different heights, the drops between ceilings of
different heights and the steps of stairs tiles.

Faces taller than one tile are built from stacked tiles, aligned to a
common grid so that textures line up across neighbours.

The World creates it when a level has a HeightMap and hands it to CulledSectors in
place of the WallMap; it is not meant to be created by games. The geometry is
stored per cell: each tile position that has a floor tile owns the faces on its
four edges and, for a stairs tile, its steps. The map data is shared with the
floor map.

### HeightGeometry.tiles

```ts
readonly tiles: DioramaImage
```

The tileset image of the floor map. It only satisfies the GeometryMap interface:
the faces use the tilesets of the wall, floor and ceiling maps they are made of.

### HeightGeometry.constructor

```ts
new HeightGeometry(heightMap: HeightMap, floorMap: FloorMap, ceilingMap: FloorMap | null, wallMap: WallMap | null, lightMap: LightMap | null, collisionMap?: CollisionMap | null, slab?: ((x: number, y: number) => boolean) | null, wallTop?: ((x: number, y: number) => number) | null)
```

#### Parameters

- `heightMap` - The floor and ceiling heights and the stairs of the level.
- `floorMap` - The floor map. Its tiles mark the open cells and texture the risers and the stairs; its tilesize and data are used for this map as well.
- `ceilingMap` - The ceiling map, which textures the drops between ceilings of different heights, or null to create no such drops.
- `wallMap` - The wall map, which textures the walls, or null to create no walls.
- `lightMap` - The light map the faces are tinted with, or null for no tint.
- `collisionMap` - Optional. The collision map; its diagonal tiles (see DIAGONAL) get a wall face from corner to corner.
- `slab` - Optional. In a level with storeys: true for a tile whose ceiling is the underside of a floor of a storey above. No drop is built down to such a ceiling, since the space above it belongs to the storey above. Default null.
- `wallTop` - Optional. In a level with storeys: the height at which a wall block ends because a storey above begins there (Infinity if none). Wall faces stop at that height instead of reaching up to the ceiling of the open cell in front of them. Default null.

### HeightGeometry.refreshCell

```ts
refreshCell(x: number, y: number): void
```

Rebuilds the faces that belong to a tile; for changes at runtime. The faces are
built from the current state of the maps, the height map and the light map; if
the tile has no floor tile (any more) its faces are removed. The faces on the
edges of neighbouring tiles belong to those tiles and have to be refreshed
separately, and the sector meshes have to be rebuilt afterwards; the World does
both. Does nothing for a position outside of the map.

#### Parameters

- `x` - Tile x position.
- `y` - Tile y position.

### HeightGeometry.applyLightMap

```ts
applyLightMap(): void
```

Does nothing. Lights are baked in when the geometry is built, from the light map
passed to the constructor: every face gets the light of the cell it belongs to.

### HeightGeometry.getTilesInRect

```ts
getTilesInRect(xs: number, ys: number, w: number, h: number): Tile[]
```

Collects the faces of all cells in a rectangle of tiles, for building a sector
mesh. The rectangle is clipped to the map.

#### Parameters

- `xs` - Tile x position of the left edge of the rectangle.
- `ys` - Tile y position of the top edge of the rectangle.
- `w` - Width of the rectangle, in tiles.
- `h` - Height of the rectangle, in tiles.

**Returns:** A new array with the tiles (faces) of the cells in the rectangle.

## HeightMap

*class* - `src/world/HeightMap.ts`

```ts
class HeightMap
```

Per tile floor and ceiling heights - the "different heights" extension of
Diorama. All heights are in world units; 0 is the level of a regular
floor, `tilesize` the level of a regular ceiling.

Stairs tiles rise from their own floor height to the floor height of the
tile they ascend to. They are drawn as real steps, while game logic
(`getFloorHeight()`) treats them as a ramp so movement stays smooth.

The World creates a HeightMap when a level has a `floor` layer and a `heights`,
`ceilingHeights`, `stairs` or `ramps` layer or diagonal collision tiles, and exposes it as `world.heightMap`. Methods with `tx`/`ty`
parameters take tile positions, methods with `px`/`py` map positions in pixels.
To change heights at runtime use `World.setFloorHeight()` and
`World.setCeilingHeight()`, which also rebuild the affected geometry.

### HeightMap.tilesize

```ts
readonly tilesize: number
```

Size of a tile in pixels; also the height of a regular ceiling,
in world units.

### HeightMap.width

```ts
readonly width: number
```

Width of the map, in tiles.

### HeightMap.height

```ts
readonly height: number
```

Height of the map, in tiles.

### HeightMap.floor

```ts
readonly floor: Float32Array
```

Base floor height of every tile, in world units, indexed `ty * width + tx`. For a
stairs tile this is the height at the low end of the stairs.

### HeightMap.ceiling

```ts
readonly ceiling: Float32Array
```

Ceiling height of every tile, in world units above the base floor, indexed
`ty * width + tx`. A regular ceiling is at `tilesize`.

### HeightMap.stairs

```ts
readonly stairs: Uint8Array
```

Stairs direction of every tile (a STAIRS value, 0 = no stairs), indexed
`ty * width + tx`. Stairs that would not rise, because the tile they ascend to is
not higher, are removed (set to 0) when the HeightMap is created.

### HeightMap.ramp

```ts
readonly ramp: Uint8Array
```

1 for every stairs tile that is a smooth ramp instead of steps, 0 otherwise; one
entry per tile, row by row.

### HeightMap.rise

```ts
readonly rise: Float32Array
```

Total rise of each stairs tile, in world units: the difference between its own
floor height and the floor height of the tile it ascends to. Indexed
`ty * width + tx`; 0 for tiles without stairs.

### HeightMap.steps

```ts
readonly steps: number
```

Number of steps each stairs tile is drawn with; at least 1.

### HeightMap.constructor

```ts
new HeightMap(tilesize: number, width: number, height: number, options?: HeightMapOptions)
```

#### Parameters

- `tilesize` - Size of a tile in pixels; also the height of a regular ceiling, in world units.
- `width` - Width of the map, in tiles.
- `height` - Height of the map, in tiles.
- `options` - Optional. The height data and its scale. Default `{}`, which gives a flat map without stairs.

### HeightMap.setFloor

```ts
setFloor(tx: number, ty: number, height: number): void
```

Changes the floor height of a tile at runtime and recomputes the rise of stairs
on that tile and on its four neighbours. This only changes the data: call
`World.setFloorHeight()` instead to have the world rebuild the geometry as well.
Does nothing for a position outside of the map.

#### Parameters

- `tx` - Tile x position.
- `ty` - Tile y position.
- `height` - The new floor height in world units (not multiplied by the `scale` option).

### HeightMap.setCeiling

```ts
setCeiling(tx: number, ty: number, height: number): void
```

Changes the ceiling height of a tile at runtime. This only changes the data: call
`World.setCeilingHeight()` instead to have the world rebuild the geometry as well.
Does nothing for a position outside of the map.

#### Parameters

- `tx` - Tile x position.
- `ty` - Tile y position.
- `height` - The new ceiling height in world units above the base floor. This is the absolute height, not an offset to the regular ceiling as in the options.

### HeightMap.floorAt

```ts
floorAt(tx: number, ty: number): number
```

Returns the base floor height of a tile. For a stairs tile this is the height at
the low end of the stairs.

#### Parameters

- `tx` - Tile x position.
- `ty` - Tile y position.

**Returns:** The floor height in world units; 0 outside of the map.

### HeightMap.ceilingAt

```ts
ceilingAt(tx: number, ty: number): number
```

Returns the ceiling height of a tile.

#### Parameters

- `tx` - Tile x position.
- `ty` - Tile y position.

**Returns:** The ceiling height in world units above the base floor; `tilesize` outside of the map.

### HeightMap.isStairs

```ts
isStairs(tx: number, ty: number): boolean
```

Checks whether a tile is a stairs tile.

#### Parameters

- `tx` - Tile x position.
- `ty` - Tile y position.

**Returns:** True if the tile has stairs; false if not or if it is outside of the map.

### HeightMap.slopeAt

```ts
slopeAt(px: number, py: number): number
```

The steepness of the stairs or ramp at a map position.

#### Parameters

- `px` - Map x, in pixels.
- `py` - Map y, in pixels.

**Returns:** Rise per pixel travelled along the direction of ascent; 0 on flat tiles and outside of the map.

### HeightMap.isRamp

```ts
isRamp(tx: number, ty: number): boolean
```

Tells if a tile is a ramp: a stairs tile drawn as one smooth slope.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.

**Returns:** True for a ramp tile inside the map.

### HeightMap.setStairs

```ts
setStairs(tx: number, ty: number, dir: number, ramp: boolean): void
```

Turns a tile into stairs or a ramp, or back into a flat tile. Call
`World.setStairs()` instead to have the geometry rebuilt, too.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.
- `dir` - Direction of ascent, a value of STAIRS; `STAIRS.NONE` for a flat tile.
- `ramp` - True for a smooth ramp, false for steps.

### HeightMap.getFloorHeight

```ts
getFloorHeight(px: number, py: number): number
```

Returns the floor height at a pixel position. Stairs are a smooth ramp here, from
the floor height of the stairs tile up to that of the tile they ascend to. This
is what entities stand on.

#### Parameters

- `px` - Horizontal position on the map, in pixels.
- `py` - Vertical position on the map, in pixels.

**Returns:** The floor height in world units; 0 outside of the map.

### HeightMap.getSteppedHeight

```ts
getSteppedHeight(px: number, py: number): number
```

Returns the floor height at a pixel position with stairs as discrete steps (as
they are drawn). The first step is already one step height above the floor of the
stairs tile, the last one is level with the tile the stairs ascend to.

#### Parameters

- `px` - Horizontal position on the map, in pixels.
- `py` - Vertical position on the map, in pixels.

**Returns:** The height of the tread in world units; 0 outside of the map.

### HeightMap.heightNear

```ts
heightNear(tx: number, ty: number, px: number, py: number): number
```

Returns the floor height of tile (tx, ty) at the point of that tile that is
nearest to (px, py), with stairs as a smooth ramp. The position may lie outside of
the tile. The CollisionMap uses this to decide whether a tile next to a moving box
is low enough to step onto.

#### Parameters

- `tx` - Tile x position.
- `ty` - Tile y position.
- `px` - Horizontal position on the map, in pixels.
- `py` - Vertical position on the map, in pixels.

**Returns:** The floor height in world units; 0 if the tile is outside of the map.

### HeightMap.getCeilingHeight

```ts
getCeilingHeight(px: number, py: number): number
```

Returns the ceiling height at a pixel position.

#### Parameters

- `px` - Horizontal position on the map, in pixels.
- `py` - Vertical position on the map, in pixels.

**Returns:** The ceiling height in world units above the base floor; `tilesize` outside of the map.

## LightMap

*class* - `src/world/LightMap.ts`

```ts
class LightMap
```

The LightMap provides a tint for each tile of the level.

Like in the original, the colors are picked from a tileset image: the top
left pixel of each tile of that image defines the color for that tile
number. Alternatively use `LightMap.fromColors()` to pass colors directly.

The World creates one from the `light` layer of a level (multiplying in any
`light-*` layers) and applies it to the floor, ceiling and wall maps, which
tint their quads with it.

### LightMap.tilesize

```ts
readonly tilesize: number
```

Edge length of a tile in pixels. Also the size of one tile in the
`tileset` image.

### LightMap.white

```ts
static readonly white: Color
```

The color returned for positions outside of the map and used for tiles without a
light: `{ r: 1, g: 1, b: 1 }`. A shared object; do not modify it.

### LightMap.width

```ts
readonly width: number
```

Width of the map in tiles, taken from the length of the first row (0 if there are
no rows).

### LightMap.height

```ts
readonly height: number
```

Height of the map in tiles.

### LightMap.data

```ts
readonly data: Color[][]
```

The light color of every tile as `data[tileY][tileX]`, components 0..1 and no alpha.
Tiles without a light all refer to the shared `LightMap.white` object.

### LightMap.constructor

```ts
new LightMap(tilesize: number, data: MapData, tileset: DioramaImage)
```

#### Parameters

- `tilesize` - Edge length of a tile in pixels. Also the size of one tile in the `tileset` image.
- `data` - 1-based tile numbers into `tileset` as `data[tileY][tileX]`. 0, and numbers beyond the last tile of the tileset, give white.
- `tileset` - The image the colors are read from: the top left pixel of each tile (rows of tiles, left to right, top to bottom) is the color of that tile number. The alpha of the pixel is ignored.

### LightMap.fromColors

```ts
static fromColors(tilesize: number, colors: number[][]): LightMap
```

Creates a LightMap from a grid of 0xRRGGBB colors, without a tileset image. Unlike
the constructor, a value of 0 is not "no light" here but black.

#### Parameters

- `tilesize` - Edge length of a tile in pixels.
- `colors` - One 0xRRGGBB color per tile as `colors[tileY][tileX]`.

**Returns:** The new LightMap.

### LightMap.multiply

```ts
multiply(other: LightMap): this
```

Multiplies this light map with another one, e.g. to combine a
brightness layer with a color layer. The result is stored in this map,
component by component; `other` is not changed. Tiles of this map that
lie outside of `other` are multiplied with white, so they keep their color.

Maps that already had this light map applied are not updated; call their
`applyLightMap()` again afterwards.

#### Parameters

- `other` - The light map to multiply with, tile by tile.

**Returns:** This LightMap.

### LightMap.getLight

```ts
getLight(x: number, y: number): Color
```

Returns the light color at the given tile position.

#### Parameters

- `x` - Tile column.
- `y` - Tile row.

**Returns:** The color stored for the tile (the object of `data`, not a copy), or `LightMap.white` if the position is outside of the map.

## Map

*class* - `src/world/Map.ts`

```ts
class Map extends TileMap implements GeometryMap
```

A horizontal map: the floor or the ceiling. It holds one flat, tile sized quad
for every non-empty tile, placed half a tile below (floor) or above (ceiling) the
GL space origin height and moved by the heights of an optional `HeightMap`.

The World creates one for each `floor` and `ceiling` layer of a level. Note that
the class shadows the global `Map` inside modules that import it under this name.

### Map.tiles

```ts
readonly tiles: DioramaImage
```

The tileset image. Its seams are expanded here if
`Map.fixTileSeams` is set.

### Map.heightMap

```ts
readonly heightMap: HeightMap | null
```

Optional per tile heights; stairs tiles of the floor are drawn by the
HeightGeometry instead.

### Map.fixTileSeams

```ts
static fixTileSeams: boolean
```

If true, tilesets are redrawn with a 1px border around each tile to
avoid seams between tiles. Set before loading a level. Also applies to
the tilesets of `WallMap`s.

**Default:** `true`

### Map.tileData

```ts
readonly tileData: (Tile | undefined)[][]
```

The Tile (quad) of every tile as `tileData[tileY][tileX]`; undefined where the
map is empty or, for a floor, where the height map has stairs.

### Map.yOffset

```ts
readonly yOffset: number
```

GL space y (up) of the tiles of a level without heights: `-tilesize / 2` for a
floor, `+tilesize / 2` for any other orientation.

### Map.anims

```ts
readonly anims: TileAnims
```

The tile animations of this map, keyed by zero based tile number. The World
updates them once per frame.

### Map.constructor

```ts
new Map(tilesize: number, data: MapData, tiles: DioramaImage, orientation?: MapOrientation, anims?: TileAnims, heightMap?: HeightMap | null)
```

#### Parameters

- `tilesize` - Edge length of a tile in pixels (= world units).
- `data` - 1-based tile numbers into the tileset as `data[tileY][tileX]`, 0 = no tile. Used as is, not copied.
- `tiles` - The tileset image. Its seams are expanded here if `Map.fixTileSeams` is set.
- `orientation` - `floor` or `ceiling`. Default `'floor'`.
- `anims` - Optional. Animations by zero based tile number. Default `{}`.
- `heightMap` - Optional per tile heights; stairs tiles of the floor are drawn by the HeightGeometry instead. Default null (flat level).

### Map.createTileAtPosition

*internal*

```ts
protected createTileAtPosition(tile: number, x: number, y: number, anim: Animation | null): Tile
```

Creates the Tile for one tile of the map: a quad of `tilesize` x `tilesize`, laid
flat (pitched by -90 degrees) and centered on the tile. In GL space it sits at
`yOffset`, raised by the floor height of the tile (floor) or by the distance of its
ceiling from the regular ceiling height (ceiling) if there is a height map.

#### Parameters

- `tile` - Zero based tile number in the tileset.
- `x` - Tile column.
- `y` - Tile row.
- `anim` - The animation of this tile number, or null for a static tile.

**Returns:** The new Tile. It is not stored in `tileData` here.

### Map.refreshTile

```ts
refreshTile(x: number, y: number): void
```

Rebuilds the tile at a tile position from the map data, the height
map and the light map. Used for changes at runtime; the world takes
care of updating the sector meshes afterwards. Does nothing if the
position is outside of the map.

#### Parameters

- `x` - Tile column.
- `y` - Tile row.

### Map.applyLightMap

```ts
applyLightMap(lightMap: LightMap): void
```

Tints every tile with the light color of its own tile position and remembers the
light map for tiles rebuilt later by `refreshTile()`. Call it before the sector
meshes are built; meshes that already exist are not updated.

#### Parameters

- `lightMap` - The light map to take the colors from.

### Map.getTilesInRect

```ts
getTilesInRect(xs: number, ys: number, w: number, h: number): Tile[]
```

Returns the tiles inside a rectangle of the map, row by row. The rectangle is
clipped to the map.

#### Parameters

- `xs` - Left tile column of the rectangle.
- `ys` - Top tile row of the rectangle.
- `w` - Width of the rectangle, in tiles.
- `h` - Height of the rectangle, in tiles.

**Returns:** A new array with the existing Tiles of the rectangle.

## StackedCollisionMap

*class* - `src/world/Storeys.ts`

```ts
class StackedCollisionMap extends CollisionMap
```

The collision map of a level with several storeys. Before each trace it fills its
own `data`, around the area the box moves through, with the collision tiles of the
storey that the box is in at each tile (see `StoreyStack.pick()`); a tile where no
storey exists is solid. Heights come from the `StackedHeightMap`. Set as
`World.collisionMap`; entity physics and `canSee()` use it unchanged.

### StackedCollisionMap.stack

```ts
readonly stack: StoreyStack
```

The storeys.

### StackedCollisionMap.constructor

```ts
new StackedCollisionMap(stack: StoreyStack, tilesize: number, width: number, height: number)
```

#### Parameters

- `stack` - The storeys.
- `tilesize` - Size of a tile, in pixels.
- `width` - Width of the level, in tiles.
- `height` - Height of the level, in tiles.

### StackedCollisionMap.trace

```ts
trace(x: number, y: number, vx: number, vy: number, objectWidth: number, objectHeight: number, z?: number, stepHeight?: number, bodyHeight?: number): TraceResult
```

Composes the collision tiles of the storeys a box at `z` is in around the move, then traces as `CollisionMap.trace()` does. See the overridden method for the parameters.

## StackedHeightMap

*class* - `src/world/Storeys.ts`

```ts
class StackedHeightMap extends HeightMap
```

The height map of a level with several storeys. Every query is answered by the
height map of the storey that `StoreyStack.pick()` selects for the tile, for a box at
the stack's `refZ`. Set as `World.heightMap` and as the height map of the
`StackedCollisionMap`; entity physics use it unchanged.

### StackedHeightMap.stack

```ts
readonly stack: StoreyStack
```

The storeys and the reference height of the queries.

### StackedHeightMap.constructor

```ts
new StackedHeightMap(stack: StoreyStack, tilesize: number, width: number, height: number)
```

#### Parameters

- `stack` - The storeys and the reference height of the queries.
- `tilesize` - Size of a tile, in pixels.
- `width` - Width of the level, in tiles.
- `height` - Height of the level, in tiles.

### StackedHeightMap.floorAt

```ts
floorAt(tx: number, ty: number): number
```

Returns the base floor height of a tile in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.ceilingAt

```ts
ceilingAt(tx: number, ty: number): number
```

Returns the ceiling height of a tile in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.isStairs

```ts
isStairs(tx: number, ty: number): boolean
```

True if the tile is stairs or a ramp in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.isRamp

```ts
isRamp(tx: number, ty: number): boolean
```

True if the tile is a ramp in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.slopeAt

```ts
slopeAt(px: number, py: number): number
```

Returns the slope at a pixel position in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.getFloorHeight

```ts
getFloorHeight(px: number, py: number): number
```

Returns the floor height at a pixel position in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.getSteppedHeight

```ts
getSteppedHeight(px: number, py: number): number
```

Returns the drawn (stepped) floor height at a pixel position in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.heightNear

```ts
heightNear(tx: number, ty: number, px: number, py: number): number
```

Returns the floor height of a tile near a pixel position in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.getCeilingHeight

```ts
getCeilingHeight(px: number, py: number): number
```

Returns the ceiling height at a pixel position in the storey picked there. See the overridden method for the parameters.

### StackedHeightMap.setFloor

```ts
setFloor(tx: number, ty: number, height: number): void
```

Changes the floor height of a tile of the edited storey (`StoreyStack.editStorey`). See the overridden method for the parameters.

### StackedHeightMap.setCeiling

```ts
setCeiling(tx: number, ty: number, height: number): void
```

Changes the ceiling height of a tile of the edited storey (`StoreyStack.editStorey`). See the overridden method for the parameters.

### StackedHeightMap.setStairs

```ts
setStairs(tx: number, ty: number, dir: number, ramp: boolean): void
```

Changes the stairs of a tile of the edited storey (`StoreyStack.editStorey`). See the overridden method for the parameters.

## StoreyStack

*class* - `src/world/Storeys.ts`

```ts
class StoreyStack
```

Chooses, for every tile, which storey of a stacked level a box at a given height
is in. Shared by the `StackedHeightMap` and the `StackedCollisionMap`, which hand
every query on to the height map and collision map of that storey.

A storey "exists" at a tile when it has a floor tile or a solid collision tile
there. Of the storeys that exist at a tile, the box is in the highest one whose
floor is at most `refZ + refStep` and whose lower neighbour's ceiling (the next
lower storey that exists at that tile) is not above the box. Walking up a staircase
that leads to the floor of the storey above therefore moves the box into that
storey, a box under a slab stays in the room below it, and a box that falls
through a hole lands in the storey below.

### StoreyStack.storeys

```ts
readonly storeys: Storey[]
```

The storeys, lowest first.

### StoreyStack.refZ

```ts
refZ: number
```

The height of the box the next queries are for, in world units: the `z` of the
current trace, set by `StackedCollisionMap.trace()`.

### StoreyStack.refStep

```ts
refStep: number
```

How far above `refZ` a floor may be and still be stepped on, in world units.

### StoreyStack.editStorey

```ts
editStorey: number
```

The storey that the height changing calls (`setFloor()`, `setCeiling()`,
`setStairs()`) and `World.setTile()` / `setSolid()` act on.

### StoreyStack.constructor

```ts
new StoreyStack(storeys: Storey[])
```

#### Parameters

- `storeys` - The storeys, lowest first.

### StoreyStack.exists

```ts
exists(s: Storey, tx: number, ty: number): boolean
```

True if a storey has a floor tile or a solid collision tile at a tile position.

#### Parameters

- `s` - The storey.
- `tx` - Tile column.
- `ty` - Tile row.

**Returns:** True if the storey exists there.

### StoreyStack.pick

```ts
pick(tx: number, ty: number): Storey | null
```

Returns the storey a box at `refZ` is in at a tile position, see the class
description. If no storey matches, the lowest storey that exists there is
returned (its floor is then too high to step on, so it blocks); if no storey
exists at all, null.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.

**Returns:** The storey, or null.

### StoreyStack.edited

```ts
edited(): Storey
```

The storey the edit calls act on (`editStorey`, clamped to the stack).

**Returns:** The storey.

## Tile

*class* - `src/world/Tile.ts`

```ts
class Tile
```

A Tile encapsulates a Quad and provides a method to set a tile number
directly, instead of specifying raw UV coords. The tile number selects one frame of
a tileset or sprite sheet image, counted from 0, row by row from the top left.

Tiles are the building blocks of everything textured: the maps create one per map
tile (collected into TileMeshes), and each Entity with an `animSheet` owns one for
its sprite. Position, rotation, size and color are set through `tile.quad`.

### Tile.image

```ts
readonly image: DioramaImage
```

The tileset or sprite sheet image the tile is cut from.

### Tile.tile

```ts
tile: number
```

The tile number currently shown (0 based), as last passed to `setTile()`. Use
`setTile()` to change it; -1 only occurs before the first tile has been set.

**Default:** `-1`

### Tile.scale

```ts
readonly scale: number
```

Factor from pixels of the image to units of the quad: the quad is created with a
size of `tileWidth * scale` by `tileHeight * scale`.

### Tile.tileWidth

```ts
readonly tileWidth: number
```

Width of one tile on the image, in pixels.

### Tile.tileHeight

```ts
readonly tileHeight: number
```

Height of one tile on the image, in pixels.

### Tile.quad

```ts
readonly quad: Quad
```

The Quad this tile is drawn with. It uses the tile's image as its texture; its UV
coords are managed by `setTile()` and `setCrop()`.

### Tile.anim

```ts
anim: Animation | null
```

Animation that drives the tile number of this tile when it is part of a TileMesh,
or null for a static tile. The Tile does not read it itself: `TileMesh` picks up
`anim.tile` in `updateAnimations()`.

**Default:** `null`

### Tile.crop

```ts
protected crop: [number, number, number, number] | null
```

The part of the tile that is shown, as [u0, v0, u1, v1] fractions (0..1) of the
tile with v0 being the top, or null to show the whole tile. Set by `setCrop()`.

**Default:** `null`

### Tile.frames

```ts
frames: readonly SheetFrame[] | null
```

Atlas frames to pick tiles from instead of a regular grid, by tile number; see
`setFrames()`. Null for grid tiles.

**Default:** `null`

### Tile.flipX

```ts
flipX: boolean
```

True if the tile is drawn mirrored horizontally. Change it with `setFlipX()`.

**Default:** `false`

### Tile.frameHeight

```ts
frameHeight: number
```

Height of the current frame in pixels, before trimming and scaling. Equal to
`tileHeight` for grid tiles; atlas frames can each have their own.

### Tile.offsetX

```ts
offsetX: number
```

Horizontal offset of the quad's center from the center of the untrimmed frame,
in world units along the quad's local x axis. Only non-zero for trimmed atlas
frames; whoever positions the quad (e.g. `Entity.updateQuad()`) has to apply it.

**Default:** `0`

### Tile.offsetY

```ts
offsetY: number
```

Vertical offset of the quad's center from the center of the untrimmed frame, in
world units (positive = up). Only non-zero for trimmed atlas frames.

**Default:** `0`

### Tile.constructor

```ts
new Tile(image: DioramaImage, tile: number | undefined, tileWidth: number, tileHeight?: number, scale?: number)
```

#### Parameters

- `image` - The tileset or sprite sheet image the tile is cut from.
- `tile` - The tile number to show initially (0 based). Default 0.
- `tileWidth` - Width of one tile on the image, in pixels.
- `tileHeight` - Height of one tile on the image, in pixels. Default: `tileWidth`.
- `scale` - Size of the quad per pixel of the tile. Default 1.

### Tile.setCrop

```ts
setCrop(u0: number, v0: number, u1: number, v1: number): void
```

Shows only a part of the tile; all values are fractions (0..1) of the
tile, v0 being the top. Used for partial faces such as stair steps. The UV coords
of the quad are updated immediately; the size of the quad is not changed.

#### Parameters

- `u0` - Left edge of the visible part.
- `v0` - Top edge of the visible part.
- `u1` - Right edge of the visible part.
- `v1` - Bottom edge of the visible part.

### Tile.uvForTile

```ts
protected uvForTile(t: number): readonly [number, number, number, number]
```

Computes the UV rect [x1, y1, x2, y2] for tile `t` (y1 = bottom edge of the quad),
in texture coordinates 0..1. Takes the crop into account, and the 2 pixels of
spacing between tiles of an image whose seams were expanded.

#### Parameters

- `t` - The tile number (0 based).

**Returns:** The UV rect. It is the same array on every call; copy the values if you need to keep them.

### Tile.setTile

```ts
setTile(t: number): void
```

Shows another tile of the image by updating the UV coords of the quad. Does
nothing if `t` is the tile already shown.

#### Parameters

- `t` - The tile number (0 based), e.g. `Animation.tile`. Note that tile numbers in level data are 1 based; subtract 1 from those.

### Tile.setFlipX

```ts
setFlipX(flip: boolean): void
```

Mirrors the tile horizontally (or not). Not applied to tiles that are part of a
`TileMesh`.

#### Parameters

- `flip` - True to draw the tile mirrored.

### Tile.setFrames

```ts
setFrames(frames: readonly SheetFrame[] | null): void
```

Switches the tile from a regular grid to the frames of a texture atlas (or back,
with null). Tile numbers then index into `frames`; the quad takes the size of the
current frame, and `offsetX`/`offsetY` its trim offset.

#### Parameters

- `frames` - The atlas frames by tile number, or null for a grid.

### Tile.setTileInBuffer

```ts
setTileInBuffer(buffer: Float32Array, offset: number, t: number): void
```

Writes the UVs for tile `t` into quad number `offset` of a mesh buffer. Used by
the TileMesh to animate tiles in place; neither the tile's own quad nor its `tile`
property are changed.

#### Parameters

- `buffer` - The vertex buffer of the mesh (`TileMesh.buffer`).
- `offset` - Index of the quad within the buffer, counted in quads.
- `t` - The tile number (0 based).

### Tile.draw

```ts
draw(renderer: Renderer): void
```

Queues the quad of this tile for drawing in the renderer's current batch.

#### Parameters

- `renderer` - The Renderer to draw with.

## TileMap

*class* - `src/world/TileMap.ts`

```ts
class TileMap
```

Base tile map: a 2D grid of tile numbers (0 = empty) with a fixed tile size.
It has no geometry of its own; it is the base class of the floor/ceiling `Map`,
the `WallMap` and the `CollisionMap`, and is used by `CulledSectors` as the
guide for walkable space.

### TileMap.tilesize

```ts
readonly tilesize: number
```

Edge length of a tile in pixels (= world units).

### TileMap.data

```ts
readonly data: MapData
```

The tile numbers as `data[tileY][tileX]`. The array is used as is,
not copied, so later changes to it are seen by the map.

### TileMap.width

```ts
readonly width: number
```

Width of the map in tiles, taken from the length of the first row of `data`
(0 if `data` has no rows).

### TileMap.height

```ts
readonly height: number
```

Height of the map in tiles: the number of rows of `data`.

### TileMap.name

```ts
name: string
```

Name of the map. The World sets it to the name of the level layer the map
was created from (`floor`, `ceiling` or `walls`) and looks maps up by it in
`World.getMapByName()`.

**Default:** `''`

### TileMap.constructor

```ts
new TileMap(tilesize: number, data: MapData)
```

#### Parameters

- `tilesize` - Edge length of a tile in pixels (= world units).
- `data` - The tile numbers as `data[tileY][tileX]`. The array is used as is, not copied, so later changes to it are seen by the map.

### TileMap.getTile

```ts
getTile(x: number, y: number): number
```

Returns the tile at the given pixel position.

#### Parameters

- `x` - Horizontal map position, in pixels.
- `y` - Vertical map position, in pixels.

**Returns:** The value stored in `data` for the tile that contains the position, or 0 if the position is outside of the map.

### TileMap.setTile

```ts
setTile(x: number, y: number, tile: number): void
```

Sets the tile at the given pixel position. Only the `data` grid is written; maps
with geometry do not rebuild it here (use `World.setTile()` for changes at runtime).
Does nothing if the position is outside of the map.

#### Parameters

- `x` - Horizontal map position, in pixels.
- `y` - Vertical map position, in pixels.
- `tile` - The value to store; 0 clears the tile.

### TileMap.hasTile

```ts
hasTile(x: number, y: number): boolean
```

Tests if there is a tile at the given tile position. Unlike `getTile()` and
`setTile()` this takes tile coordinates, not pixels.

#### Parameters

- `x` - Tile column.
- `y` - Tile row.

**Returns:** True if the position is inside the map and its value is not 0.

## TileMesh

*class* - `src/world/TileMesh.ts`

```ts
class TileMesh
```

The TileMesh collects a number of Tiles into a single large buffer that is
uploaded to the GPU once and then drawn directly. Tiles are grouped by
texture, so maps may freely use different tilesets.

The vertex data of the tiles is copied when the mesh is created; later changes to
the position, size or color of a tile do not reach the mesh. Only the tile numbers
of animated tiles are kept up to date, see `updateAnimations()`. CulledSectors
builds one mesh per sector and draws it with `Renderer.pushMesh()`.

### TileMesh.length

```ts
readonly length: number
```

Number of quads in the mesh.

### TileMesh.buffer

```ts
readonly buffer: Float32Array
```

The vertex data of all quads, `Quad.SIZE` floats per quad, in the vertex layout of
the Quad class (the packed colors are stored in the same memory as 32 bit words).

### TileMesh.groups

```ts
readonly groups: MeshGroup[]
```

The quads of the mesh grouped by texture, in the order in which each texture first
occurred in the list of tiles. Together the groups cover the whole buffer.

### TileMesh.animatedTiles

```ts
readonly animatedTiles: AnimatedTile[]
```

The tiles of the mesh that have an animation (`Tile.anim`).

### TileMesh.dirtyQuads

```ts
readonly dirtyQuads: number[]
```

Quads that changed since the last upload, as indices counted in quads. Filled by
`updateAnimations()`; the Renderer re-uploads these quads and empties the list.

### TileMesh.gpu

```ts
gpu: MeshGpu | null
```

The GL resources of the mesh (vertex buffer and vertex array objects), or null as
long as it has not been drawn. Created and managed by the Renderer.

**Default:** `null`

### TileMesh.constructor

```ts
new TileMesh(tiles: Tile[])
```

#### Parameters

- `tiles` - The tiles to build the mesh from. Their quads must already have their final position, rotation, size, color and tile number. May be empty.

### TileMesh.updateAnimations

```ts
updateAnimations(): void
```

Writes the current frame of every animated tile into the buffer, for the tiles
whose animation moved on to another frame, and marks their quads as dirty so the
Renderer uploads them again. CulledSectors calls this right before it draws the
mesh; the animations themselves are advanced by the World.

## WallMap

*class* - `src/world/WallMap.ts`

```ts
class WallMap extends TileMap implements GeometryMap
```

A map of wall blocks. Each block has up to 4 upright faces: tile sized quads on
the edges of the tile, vertically centered on GL space y = 0 (so they span from
the regular floor to the regular ceiling).

The World creates one for the `walls` layer of a level and erases the faces that
do not border a floor tile. In levels with height layers the wall faces are
generated by the `HeightGeometry` instead, which is handed this map.

### WallMap.tiles

```ts
readonly tiles: DioramaImage
```

The tileset image. Its seams are expanded here if
`Map.fixTileSeams` is set.

### WallMap.offsets

```ts
static readonly offsets: readonly {
	name: Side;
	x: number;
	y: number;
	rot: number;
}[]
```

The four sides of a wall block. For each: `name`, the offset `x`/`y` (in tiles) to
the neighbouring tile the side faces, and `rot`, the yaw of its quad in radians.

### WallMap.tileData

```ts
readonly tileData: (WallTiles | undefined)[][]
```

The faces of every wall block as `tileData[tileY][tileX]`, by side; undefined
where the map has no block.

### WallMap.anims

```ts
readonly anims: TileAnims
```

The tile animations of this map, keyed by zero based tile number. The World
updates them once per frame.

### WallMap.constructor

```ts
new WallMap(tilesize: number, data: MapData, tiles: DioramaImage, anims?: TileAnims)
```

#### Parameters

- `tilesize` - Edge length of a tile in pixels (= world units).
- `data` - 1-based tile numbers into the tileset as `data[tileY][tileX]`, 0 = no wall block. Used as is, not copied.
- `tiles` - The tileset image. Its seams are expanded here if `Map.fixTileSeams` is set.
- `anims` - Optional. Animations by zero based tile number. Default `{}`.

### WallMap.createTileAtPosition

*internal*

```ts
protected createTileAtPosition(tile: number, x: number, y: number, anim: Animation | null): WallTiles
```

Creates the four faces of a wall block. Each is a quad of `tilesize` x `tilesize`
on the middle of one edge of the tile, at GL space y = 0, all showing the same
tile number.

#### Parameters

- `tile` - Zero based tile number in the tileset.
- `x` - Tile column of the block.
- `y` - Tile row of the block.
- `anim` - The animation of this tile number, or null for static faces.

**Returns:** The faces of all four sides. They are not stored in `tileData` here.

### WallMap.refreshTile

```ts
refreshTile(x: number, y: number): void
```

Rebuilds the faces of the block at a tile position from the map data; for changes
at runtime. Faces that do not border a floor tile are left out (once
`eraseDisconnectedWalls()` was called) and the others are tinted with the light map,
if one was applied. As the faces depend on the neighbouring floor tiles, the World
also refreshes the four neighbours of a changed tile and then updates the sector
meshes. Does nothing if the position is outside of the map.

#### Parameters

- `x` - Tile column.
- `y` - Tile row.

### WallMap.applyLightMap

```ts
applyLightMap(lightMap: LightMap): void
```

Tints every wall face with the light color of the tile it faces (the neighbour of
the block on that side, not the block's own tile) and remembers the light map for
blocks rebuilt later by `refreshTile()`. Call it before the sector meshes are
built; meshes that already exist are not updated.

#### Parameters

- `lightMap` - The light map to take the colors from.

### WallMap.getTilesInRect

```ts
getTilesInRect(xs: number, ys: number, w: number, h: number): Tile[]
```

Returns the wall faces that face the tiles of a rectangle: for every tile of the
rectangle, the faces of its four neighbouring blocks that point towards it. A face
therefore belongs to the sector of the tile it is seen from, and blocks just
outside of the rectangle contribute, too.

#### Parameters

- `xs` - Left tile column of the rectangle.
- `ys` - Top tile row of the rectangle.
- `w` - Width of the rectangle, in tiles.
- `h` - Height of the rectangle, in tiles.

**Returns:** A new array with the existing faces.

### WallMap.eraseDisconnectedWalls

```ts
eraseDisconnectedWalls(floorMap: TileMap): void
```

Typically, all walls that are visible are connected to floor tiles,
so we can safely remove those that are not. This deletes every face
whose neighbouring tile on that side has no tile in `floorMap` (or is
outside of it) and remembers the floor map for `refreshTile()`.
The World calls it once after a level was loaded.

#### Parameters

- `floorMap` - The map that marks where there is floor, usually the `floor` map.

## World

*class* - `src/world/World.ts`

```ts
class World extends EventEmitter
```

The game world: the loaded level, its entities and the logic to update and
draw them. This is the equivalent of `tpf.Game` (and the parts of
`ig.Game` it relied on).

The plugin owns the World and calls its `update()` and `draw()`.

```ts
const world = this.diorama.world;
world.registerEntities({ Player, Enemy });
world.loadLevel(levelData);
```

The World is an event emitter like Phaser's; see `WorldEvents` for what it emits.

### World.system

```ts
readonly system: DioramaPlugin
```

The plugin this world belongs to. It provides the renderer, the
camera, the images and the frame time.

### World.entities

```ts
entities: Entity[]
```

All entities of the world, in the order they were spawned. Entities that were
killed during an update stay in here (with `_killed` set) until the end of it.

### World.namedEntities

```ts
namedEntities: Record<string, Entity>
```

The entities that have a `name`, by that name. See `getEntityByName()`.

### World.entityClasses

```ts
readonly entityClasses: Record<string, EntityClass>
```

Entity classes by name, used to spawn the entities of a level. Filled by
`registerEntities()`.

### World.collisionMap

```ts
collisionMap: CollisionMap
```

The collision map of the loaded level. While there is none it is
`CollisionMap.staticNoCollision`, which never blocks.

### World.backgroundMaps

```ts
backgroundMaps: GeometryMap[]
```

The `floor`, `ceiling` and `walls` maps of the loaded level, in the order of its
layers.

### World.lightMap

```ts
lightMap: LightMap | null
```

The light map of the loaded level: the product of its `light` and `light-*` layers.
Null if it has none.

**Default:** `null`

### World.culledSectors

```ts
culledSectors: CulledSectors | null
```

The sectors of the loaded level, which hold the world meshes and decide what is
drawn. Null while no level is loaded.

**Default:** `null`

### World.heightMap

```ts
heightMap: HeightMap | null
```

Floor/ceiling heights and stairs of the level; null for a flat level.

**Default:** `null`

### World.storeys

```ts
storeys: Storey[]
```

The storeys of a level loaded with `LevelData.storeys`, lowest first; empty for
a level with one storey. `heightMap` and `collisionMap` then answer every query
from the storey a box is in, see `StoreyStack`.

### World.storeyStack

```ts
storeyStack: StoreyStack | null
```

Picks the storey per tile in a level with storeys; null otherwise. Its
`editStorey` selects the storey that the runtime editing methods change.

**Default:** `null`

### World.lights

```ts
lights: PointLight[]
```

Dynamic point lights. The `light` of every living entity is used as well, without
being added to this list.
Per frame only the `MAX_LIGHTS` lights closest to the camera are used. The list is
emptied when a level is cleared or loaded.

### World.ambient

```ts
ambient: {
	r: number;
	g: number;
	b: number;
}
```

Global tint of the world: below 1 dims everything, e.g. { r: 0.5, g: 0.5, b: 0.6 }.
Change the components in place or assign a new object.

### World.sky

```ts
sky: Sky | null
```

A panorama drawn behind the world; visible where there is no ceiling. Null for
none. It is not reset when a level is cleared.

**Default:** `null`

### World.backgroundAnims

```ts
backgroundAnims: Record<string, TileAnims>
```

Tile animations per tileset key: `backgroundAnims[tilesetKey][tileNumber] = animation`.
The tile number is zero based. Set before loading a level.

### World.sectorSize

```ts
sectorSize: number
```

Edge length, in tiles, of the sectors the level is divided into for culling. Read
when a level is loaded.

**Default:** `4`

### World.cullDistance

```ts
cullDistance: number
```

Nothing farther away than this is drawn; see CulledSectors.maxDistance. In pixels
on the map.

**Default:** `Infinity`

### World.seeThrough

```ts
seeThrough: {
	x: number;
	y: number;
	z: number;
	radius: number;
} | null
```

Keeps a point visible: world geometry in front of it is cut open by a
dithered hole of the given radius. x/y = map position, z = height.
Null switches the hole off.

**Default:** `null`

### World.tilesize

```ts
tilesize: number
```

Tilesize of the loaded level: the tilesize of its `floor` layer, in pixels.

**Default:** `64`

### World.gravity

```ts
gravity: number
```

Downward acceleration applied to the height velocity (`vel.z`) of entities, scaled
by each entity's `gravityFactor`. Note that `vel.z` is in world
units per 1/60 second (not per second, unlike `vel.x`/`vel.y`), so a gravity of 4
changes the fall speed by 240 units/s every second.

**Default:** `0`

### World.clearColor

```ts
clearColor: [number, number, number] | null
```

Background color as [r, g, b] (0..1); null = black.

**Default:** `null`

### World.cellSize

```ts
cellSize: number
```

Cell size of the spatial hash used for entity vs. entity checks, in pixels.

**Default:** `64`

### World.hud

```ts
hud: Hud | null
```

The HUD that `drawHud()` draws on top of the world. Null for none.

**Default:** `null`

### World.constructor

```ts
new World(system: DioramaPlugin)
```

#### Parameters

- `system` - The plugin this world belongs to. It provides the renderer, the camera, the images and the frame time.

### World.registerEntities

```ts
registerEntities(classes: Record<string, EntityClass>): this
```

Registers entity classes, so that levels can refer to them by name. Classes
registered earlier under the same name are replaced.

#### Parameters

- `classes` - The entity classes, keyed by the name used as `type` in levels.

**Returns:** This World.

### World.clearLevel

```ts
clearLevel(): void
```

Unloads the current level: removes all entities from the visible world (without
calling `kill()` and without returning them to their pools), frees the GPU buffers
of the sector meshes and drops all maps and lights. Settings such as `ambient`,
`sky`, `gravity` or the registered entity classes are kept.

### World.loadLevel

```ts
loadLevel(data: LevelData): void
```

Loads a level, replacing the current one (see `clearLevel()`). Builds the height
map (if the level has `heights`, `ceilingHeights` or `stairs` layers), the
collision, light, floor, ceiling and wall maps, erases the wall faces that do not
border a floor tile, applies the light map and creates the culled sectors with the
meshes of all geometry. Then all entities of the level are spawned and, after all
of them exist, their `ready()` is called.

The tilesets of the layers have to be loaded as Phaser textures, the entity classes
registered with `registerEntities()`, and `backgroundAnims`, `sectorSize` and
`Map.fixTileSeams` set before the call. In a level with heights but without a
`collision` layer an empty collision map is created, so that heights still block.

#### Parameters

- `data` - The level to load. Its layer data is used as is, not copied; runtime changes such as `setTile()` write into it.

**Throws:** Error if the level has no layer named `floor` or names an entity type that is not registered.

### World.storeyAt

```ts
storeyAt(x: number, y: number, z: number, stepHeight?: number): number
```

Returns the storey that a box with its bottom at height `z` is in at a map
position, in a level with storeys; see `StoreyStack.pick()`.

#### Parameters

- `x` - Horizontal map position, in pixels.
- `y` - Vertical map position, in pixels.
- `z` - Height above the base floor, in world units.
- `stepHeight` - Optional. How far above `z` a floor still counts as reached. Default 8.

**Returns:** The index of the storey; 0 in a level without storeys or where no storey exists.

### World.getMapByName

```ts
getMapByName(name: string): GeometryMap | null
```

Returns one of the geometry maps of the loaded level by the name of its layer.

#### Parameters

- `name` - `floor`, `ceiling` or `walls`.

**Returns:** The first map with that name, or null if the level has none. Always null for `collision`; use `collisionMap` for that.

### World.spawnEntity

```ts
spawnEntity<T extends Entity>(type: EntityClass<T> | string, x: number, y: number, settings?: EntitySettings): T
```

Creates an entity and adds it to the world. If the class has an instance pool with
a free instance, that one is reused and its `reset()` is called; otherwise a new
instance is created and its `init()` is called. An entity with a `name` is also
entered in `namedEntities`, replacing an entity of the same name there.

Entities spawned during `update()` are updated in the same frame.

#### Parameters

- `type` - The entity class, or the name it was registered under.
- `x` - Horizontal map position, in pixels.
- `y` - Vertical map position, in pixels.
- `settings` - Optional. Settings passed on to `init()` or `reset()`.

**Returns:** The spawned entity.

**Throws:** Error if `type` is a name that no class is registered under.

### World.getEntityByName

```ts
getEntityByName(name: string): Entity | undefined
```

Returns the entity with the given name.

#### Parameters

- `name` - The `name` of the entity.

**Returns:** The entity, or undefined if no living entity has that name.

### World.getEntitiesByType

```ts
getEntitiesByType<T extends Entity>(type: EntityClass<T> | string): T[]
```

Returns all living entities of a class, including those of its subclasses.

#### Parameters

- `type` - The entity class, or the name it was registered under. The name has to be registered.

**Returns:** A new array with the matching entities, in spawn order.

### World.removeEntity

```ts
removeEntity(ent: Entity): void
```

Marks an entity for removal at the end of the current update: sets its `_killed`
flag and drops it from `namedEntities`. It stays in `entities` until `update()`
has finished, where it is also returned to the pool of its class, if that has one.
Does nothing for an entity that is already marked. Usually called through
`Entity.kill()`, which also removes the entity from the visible world.

#### Parameters

- `ent` - The entity to remove.

### World.getFloorHeight

```ts
getFloorHeight(x: number, y: number, z?: number): number
```

Floor height at a map position; 0 for flat levels. Stairs count as a smooth ramp.

#### Parameters

- `x` - Horizontal map position, in pixels.
- `y` - Vertical map position, in pixels.
- `z` - Optional. In a level with storeys: the height the storey is picked for (see `storeyAt()`). Default Infinity, the highest storey that exists there.

**Returns:** The height of the floor above the base floor, in world units.

### World.getCeilingHeight

```ts
getCeilingHeight(x: number, y: number, z?: number): number
```

Ceiling height at a map position.

#### Parameters

- `x` - Horizontal map position, in pixels.
- `y` - Vertical map position, in pixels.
- `z` - Optional. In a level with storeys: the height the storey is picked for (see `storeyAt()`). Default Infinity, the highest storey that exists there.

**Returns:** The height of the ceiling above the base floor, in world units; `tilesize` for flat levels.

### World.setTile

```ts
setTile(layer: 'floor' | 'ceiling' | 'walls', tx: number, ty: number, tile: number): void
```

Sets the tile number of a tile in the `floor`, `ceiling` or `walls`
map (0 removes it). For walls, also see `setSolid()`. The geometry around
the tile is rebuilt before the next draw; if a floor tile was added or
removed, the portals between the sectors are rebuilt as well. The collision
map is not changed. Does nothing if the level has no such map or the
position is outside of it.

#### Parameters

- `layer` - The map to change.
- `tx` - Tile column.
- `ty` - Tile row.
- `tile` - The new 1-based tile number of the map's tileset; 0 = no tile.

### World.setSolid

```ts
setSolid(tx: number, ty: number, solid: boolean): void
```

Makes a tile solid or passable for the collision map, by writing 1 or 0 into its
data. Nothing visible changes. Does nothing if the position is outside of the
collision map. A level without a `collision` layer gets an empty collision map
(sized like the floor map) the first time a tile is made solid.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.
- `solid` - True to block entities, false to let them pass.

### World.setFloorHeight

```ts
setFloorHeight(tx: number, ty: number, height: number): void
```

Sets the floor height of a tile (in world units). The level needs height layers.
The geometry around the tile is rebuilt if the height actually changed. Entities
are not moved by this call.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.
- `height` - The new height of the floor above the base floor, in world units.

**Throws:** Error if the loaded level has no height layers.

### World.setStairs

```ts
setStairs(tx: number, ty: number, dir: number, ramp?: boolean): void
```

Turns a floor tile into stairs or a smooth ramp that rises to the floor of the
neighbouring tile in the given direction, or back into a flat tile. The level
needs height layers.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.
- `dir` - Direction of ascent, a value of `STAIRS`; `STAIRS.NONE` makes it flat.
- `ramp` - Optional. True for a smooth ramp, false for steps. Default false.

**Throws:** If the level has no height layers.

### World.setCeilingHeight

```ts
setCeilingHeight(tx: number, ty: number, height: number): void
```

Sets the ceiling height of a tile (in world units). The level needs height layers.
The geometry around the tile is rebuilt if the height actually changed.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.
- `height` - The new height of the ceiling above the base floor, in world units (not an offset; a regular ceiling is at `tilesize`).

**Throws:** Error if the loaded level has no height layers.

### World.carve

```ts
carve(tx: number, ty: number, floor: number, ceiling?: number, floorHeight?: number, ceilingHeight?: number): void
```

Turns a wall block into open floor - for destructible walls, secret
doors, digging. `floor` and `ceiling` are the tile numbers to use
(0 = none); the heights only apply to levels with height layers.
Mind the headroom: a raised floor needs a raised ceiling, too.
The tile becomes passable in the collision map and its wall tile is removed.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.
- `floor` - 1-based tile number for the floor; 0 = no floor.
- `ceiling` - 1-based tile number for the ceiling; 0 = none. Default 0.
- `floorHeight` - Optional. New floor height in world units; unchanged if omitted. Ignored in flat levels.
- `ceilingHeight` - Optional. New ceiling height in world units above the base floor; unchanged if omitted. Ignored in flat levels.

### World.fill

```ts
fill(tx: number, ty: number, wall: number): void
```

Turns a tile into a solid wall block with the given wall tile number: the opposite
of `carve()`. The tile becomes solid in the collision map and its floor and ceiling
tiles are removed. Heights are not changed.

#### Parameters

- `tx` - Tile column.
- `ty` - Tile row.
- `wall` - 1-based tile number for the faces of the wall block.

### World.flash

```ts
flash(color?: number, duration?: number, strength?: number): void
```

Briefly lights up the whole world (lightning, explosions, muzzle
flashes): the color (0xRRGGBB) is added to `ambient` and fades out
over `duration` seconds. The fade is linear. A new flash replaces one
that is still fading. The sky, if there is one, is brightened as well.

#### Parameters

- `color` - Color of the flash as 0xRRGGBB. Default 0xffffff.
- `duration` - Time until the flash has faded out, in seconds. Default 0.25.
- `strength` - Factor for the color; above 1 for a stronger flash. Default 1.

### World.update

```ts
update(): void
```

Advances the world by one frame (by the plugin's `tick`): fades the flash, updates
all living entities (including those spawned during this update), runs the entity
vs. entity checks, removes the entities killed in this frame from `entities`
(returning them to the pool of their class, if it has one) and updates the tile
animations. Called by the plugin once per frame.

### World.checkEntities

```ts
checkEntities(): void
```

Entity vs. entity checks through a spatial hash (broad phase). Every entity is
entered into the cells of `cellSize` pixels that its box on the map overlaps; pairs
that share a cell and touch are passed on once per frame to have their `check()`
called and their collision solved. Entities that neither check, get checked nor
collide are skipped. Called by `update()`.

### World.draw

```ts
draw(renderer: Renderer): void
```

Draws the complete frame: world first, then the HUD (without fog). In order: clears
color and depth with `clearColor`, draws the sky (without effects, brightened by
the current flash), sets the see-through hole, the ambient tint (plus flash) and
the dynamic lights, draws the visible sectors with their entities and finally the
HUD. Called by the plugin when it renders the scene.

#### Parameters

- `renderer` - The renderer to draw with.

### World.drawWorld

```ts
drawWorld(renderer: Renderer): void
```

Draws the level geometry and the entities that are visible from the plugin's
camera: sets the camera on the renderer, copies `cullDistance` to the culled
sectors and lets them draw, with the view direction taken from the yaw of the
camera and the fov from the plugin's `cullFov()`. Does nothing while no level is
loaded.

#### Parameters

- `renderer` - The renderer to draw with.

### World.drawHud

```ts
drawHud(_renderer: Renderer): void
```

Draws the HUD. Override or replace to draw your own. This implementation draws
`hud`, if one is set. Called by `draw()` after the world, with fog and the other
effects switched off.

#### Parameters

- `_renderer` - The renderer of the frame. Not used by this implementation.

## DiagonalCorner

*interface* - `src/world/const.ts`

```ts
interface DiagonalCorner
```

The solid corner of a diagonal collision tile.

### DiagonalCorner.sx

```ts
sx: 1 | -1
```

1 if the solid corner is on the east (+x) side of the tile, -1 for the west.

### DiagonalCorner.sy

```ts
sy: 1 | -1
```

1 if the solid corner is on the south (+y) side of the tile, -1 for the north.

## GeometryMap

*interface* - `src/world/Map.ts`

```ts
interface GeometryMap extends TileMap
```

Common interface of all maps that contribute geometry to the world. `CulledSectors`
collects the tiles of all geometry maps into one mesh per sector.

### GeometryMap.tiles

```ts
readonly tiles: DioramaImage
```

The tileset image the tiles of this map are drawn with.

### GeometryMap.applyLightMap

```ts
applyLightMap(lightMap: LightMap): void
```

Tints all tiles of the map with the colors of a light map.

#### Parameters

- `lightMap` - The light map to take the color of each tile from.

### GeometryMap.getTilesInRect

```ts
getTilesInRect(xs: number, ys: number, w: number, h: number): Tile[]
```

Returns the tiles (quads) that belong to a rectangle of the map, to be merged
into the mesh of a sector.

#### Parameters

- `xs` - Left tile column of the rectangle.
- `ys` - Top tile row of the rectangle.
- `w` - Width of the rectangle, in tiles.
- `h` - Height of the rectangle, in tiles.

**Returns:** The tiles of the rectangle; an empty array if there are none.

## HeightMapOptions

*interface* - `src/world/HeightMap.ts`

```ts
interface HeightMapOptions
```

The data a HeightMap is created from. All grids are indexed `[y][x]` in tiles;
missing grids, rows or cells count as 0.

### HeightMapOptions.floor

```ts
floor?: MapData
```

Floor height per tile (multiplied by `scale`).

### HeightMapOptions.ceiling

```ts
ceiling?: MapData
```

Ceiling offset per tile, relative to the default ceiling at `tilesize`
(multiplied by `ceilingScale`).

### HeightMapOptions.stairs

```ts
stairs?: MapData
```

Stairs direction per tile, see STAIRS. A stairs tile rises to the floor height
of the tile it ascends to.

### HeightMapOptions.ramps

```ts
ramps?: MapData
```

Ramp direction per tile, with the values of STAIRS. A ramp tile rises to the floor
height of the tile it ascends to, exactly like stairs, but is drawn as one smooth
slope instead of steps. Where both are set the ramp wins.

### HeightMapOptions.scale

```ts
scale?: number
```

World units per floor height value. Default: 1

### HeightMapOptions.ceilingScale

```ts
ceilingScale?: number
```

World units per ceiling value. Default: `scale`

### HeightMapOptions.steps

```ts
steps?: number
```

Number of steps per stairs tile; values below 1 count as 1. Default: 4

## LevelData

*interface* - `src/world/World.ts`

```ts
interface LevelData
```

Level data: the entities to spawn and the layers of the map. The JSON level files of
the Weltmeister editor have this shape, and `levelFromTilemap()` builds it from a
Phaser tilemap.

### LevelData.entities

```ts
entities: LevelEntity[]
```

The entities to spawn, in this order.

### LevelData.layer

```ts
layer: LevelLayer[]
```

The map layers. A layer named `floor` is required, unless the level has
`storeys`; then this list may be empty, and only its `light` layers are used.

### LevelData.storeys

```ts
storeys?: LevelStorey[]
```

Optional. Up to `MAX_STOREYS` (8) storeys stacked on top of each other, lowest
first, for levels with rooms above rooms. Each storey has its own `floor`,
`ceiling`, `walls`, `collision`, `heights`, `ceilingHeights`, `stairs` and `ramps`
layers, of the same size. The heights of every storey are absolute: a storey
that is stacked 128 units above the base floor has floor heights of about 128.
Entities move between storeys over stairs and ramps that rise to the floor of the
storey above, and fall through holes into the storey below. See the
[Storeys](../guide/storeys.md) chapter.

## LevelEntity

*interface* - `src/world/World.ts`

```ts
interface LevelEntity
```

An entity of a level, to be spawned by `World.loadLevel()`.

### LevelEntity.type

```ts
type: string
```

Name of the entity class, as registered with `World.registerEntities()`.

### LevelEntity.x

```ts
x: number
```

Horizontal map position, in pixels.

### LevelEntity.y

```ts
y: number
```

Vertical map position, in pixels.

### LevelEntity.settings

```ts
settings?: EntitySettings
```

Optional settings that are handed to the entity's `init()`.

## LevelLayer

*interface* - `src/world/World.ts`

```ts
interface LevelLayer
```

One layer of a level: a grid of tile numbers plus the properties that tell what it
is used for. Besides the members listed here a layer may carry any other properties;
`World.loadLevel()` reads `scale` (height, stairs and ramps layers) and `steps` (the
`stairs` layer: number of steps per stairs tile).

### LevelLayer.name

```ts
name: string
```

`floor`, `ceiling`, `walls`, `light` or `collision` (additional light
layers named `light-*` are multiplied with it), plus the optional
height layers `heights` (floor height per tile), `ceilingHeights`
(ceiling offset per tile), `stairs` and `ramps` (see STAIRS). Floor heights
are multiplied by the `scale` property of the `heights` layer (or of the
`stairs` or `ramps` layer; default 1), ceiling offsets by the `scale` of the
`ceilingHeights` layer, which defaults to the floor scale. Other layers
are ignored.

### LevelLayer.tilesize

```ts
tilesize: number
```

Edge length of a tile of this layer, in pixels.

### LevelLayer.data

```ts
data: MapData
```

The tiles as `data[tileY][tileX]`. For `floor`, `ceiling`, `walls` and `light`:
1-based tile numbers of the tileset, 0 = empty. For `collision`: 0 = passable,
anything else = solid.

### LevelLayer.tilesetName

```ts
tilesetName?: string
```

Phaser texture key of the tileset.

### LevelLayer.colors

```ts
colors?: number[][]
```

For the `light` layer: a grid of 0xRRGGBB colors, as an alternative to data +
tileset.

### LevelLayer.[index]

```ts
[key: string]: unknown
```

Any further properties of the layer, e.g. `scale` and `steps`.

## LevelStorey

*interface* - `src/world/World.ts`

```ts
interface LevelStorey
```

One storey of a level with several storeys, see `LevelData.storeys`.

### LevelStorey.layer

```ts
layer: LevelLayer[]
```

The map layers of the storey. A layer named `floor` is required.

## MeshGroup

*interface* - `src/world/TileMesh.ts`

```ts
interface MeshGroup
```

A run of consecutive quads in a TileMesh that share one texture. The Renderer draws
each group with its texture bound.

### MeshGroup.texture

```ts
texture: DioramaImage | null
```

The texture of all quads of the group; null for quads without a texture.

### MeshGroup.first

```ts
first: number
```

Index of the first quad of the group in the mesh, counted in quads.

### MeshGroup.count

```ts
count: number
```

Number of quads using this texture.

## PointLight

*interface* - `src/world/World.ts`

```ts
interface PointLight
```

A dynamic point light that is not attached to an entity. Add it to `World.lights`.

### PointLight.x

```ts
x: number
```

Position on the map and height above the base floor. Map x, in pixels.

### PointLight.y

```ts
y: number
```

Map y, in pixels.

### PointLight.z

```ts
z: number
```

Height above the base floor, in world units.

### PointLight.radius

```ts
radius: number
```

Radius of the light, in world units.

### PointLight.r

```ts
r: number
```

Color components; may exceed 1 for strong lights. Red.

### PointLight.g

```ts
g: number
```

Green; may exceed 1.

### PointLight.b

```ts
b: number
```

Blue; may exceed 1.

## Portal

*interface* - `src/world/CulledSectors.ts`

```ts
interface Portal
```

An opening between two neighbouring sectors: an axis aligned line segment on a
sector edge, along which both sides have tiles in the fill map. Each portal is
stored once in both sectors, each copy pointing to the other sector.

### Portal.x1

```ts
x1: number
```

Map x of the start of the segment, in pixels.

### Portal.y1

```ts
y1: number
```

Map y of the start of the segment, in pixels.

### Portal.x2

```ts
x2: number
```

Map x of the end of the segment, in pixels; never smaller than `x1`.

### Portal.y2

```ts
y2: number
```

Map y of the end of the segment, in pixels; never smaller than `y1`.

### Portal.to

```ts
to: Sector
```

The sector that is seen through this portal.

## Sector

*interface* - `src/world/CulledSectors.ts`

```ts
interface Sector
```

One square cell of `sectorSize` x `sectorSize` tiles of a CulledSectors map, with
the mesh of its world geometry and the entities currently in it.

### Sector.id

```ts
id: number
```

Running number of the sector, in order of creation, starting at 0.

### Sector.x

```ts
x: number
```

Column of the sector, in sectors (tile column / sectorSize).

### Sector.y

```ts
y: number
```

Row of the sector, in sectors (tile row / sectorSize).

### Sector.portals

```ts
portals: Portal[]
```

The portals leading to neighbouring sectors.

### Sector.world

```ts
world: TileMesh
```

The combined geometry of all geometry maps inside this sector.

### Sector.entities

```ts
entities: SectorEntity[]
```

The entities whose center is in this sector, in no particular order.

### Sector.visibleStamp

```ts
visibleStamp: number
```

Frame stamp of the last traversal that reached this sector; -1 if none did yet.

## SectorEntity

*interface* - `src/world/CulledSectors.ts`

```ts
interface SectorEntity
```

What CulledSectors needs to know about an entity. `Entity` satisfies this interface.

### SectorEntity.pos

```ts
pos: {
	x: number;
	y: number;
}
```

Map position of the top left corner of the entity, in pixels.

### SectorEntity.size

```ts
size: {
	x: number;
	y: number;
}
```

Size of the entity on the map, in pixels. Its center decides the sector it is in.

### SectorEntity.zIndex

```ts
zIndex: number
```

Draw order. Entities with 0 are drawn first, sector by sector; all others are drawn
afterwards, sorted from the lowest to the highest value.

### SectorEntity.draw

```ts
draw(renderer: Renderer): void
```

Draws the entity. Called once per frame while the sector of the entity is visible.

#### Parameters

- `renderer` - The renderer to draw with.

### SectorEntity.__sectorX

*internal*

```ts
__sectorX: number | null
```

Column of the sector the entity is registered in, in sectors; null if in none.

### SectorEntity.__sectorY

*internal*

```ts
__sectorY: number | null
```

Row of the sector the entity is registered in, in sectors; null if in none.

### SectorEntity.__sectorIndex

*internal*

```ts
__sectorIndex: number
```

Index of the entity in the `entities` array of its sector; -1 if it is in none.

## Storey

*interface* - `src/world/Storeys.ts`

```ts
interface Storey
```

One storey of a level with several storeys: the complete set of maps of one floor
level of a building, built from one entry of `LevelData.storeys`. Every storey has its
own height map; the heights in it are absolute (world units above the base floor of
the whole level), so a storey stacked above another one has floor heights at about
the ceiling of the one below.

### Storey.index

```ts
readonly index: number
```

Index of the storey in `World.storeys`, 0 for the lowest one.

### Storey.floorMap

```ts
readonly floorMap: FloorMap
```

The floor map of the storey. Its tiles mark where the storey has a floor.

### Storey.ceilingMap

```ts
readonly ceilingMap: FloorMap | null
```

The ceiling map, or null if the storey has no `ceiling` layer.

### Storey.wallMap

```ts
readonly wallMap: WallMap | null
```

The wall map, or null if the storey has no `walls` layer.

### Storey.collisionMap

```ts
readonly collisionMap: CollisionMap
```

The collision map; solid tiles count as part of the storey (they block).

### Storey.heightMap

```ts
readonly heightMap: HeightMap
```

The floor and ceiling heights and the stairs of the storey.

### Storey.heightGeometry

```ts
readonly heightGeometry: HeightGeometry
```

The upright faces of the storey: walls, risers, steps, drops.

### Storey.maps

```ts
readonly maps: GeometryMap[]
```

All geometry maps of the storey that are drawn.

## TraceResult

*interface* - `src/world/CollisionMap.ts`

```ts
interface TraceResult
```

The result of `CollisionMap.trace()`: where a moved box ends up and what it hit.

### TraceResult.collision

```ts
collision: {
	x: boolean;
	y: boolean;
	slope: false | {
		nx: number;
		ny: number;
	};
}
```

Whether the box was stopped on the x and/or y axis of the map. `slope` is set when
the box was pushed out of a diagonal wall (see DIAGONAL) instead: it holds the unit
normal of that wall, pointing away from its solid side, and the box may slide on.

### TraceResult.pos

```ts
pos: {
	x: number;
	y: number;
}
```

Map position (top left corner of the box, in pixels) after the move.

### TraceResult.tile

```ts
tile: {
	x: number;
	y: number;
}
```

The value of the tile that stopped the box on each axis, 0 if there was no collision
on that axis. Tiles that only block because of their height report 1.

## MapData

*type* - `src/world/TileMap.ts`

```ts
type MapData = number[][]
```

The data of a map layer: rows of tile numbers, indexed as `data[tileY][tileX]`.
A value of 0 means "no tile"; what the other values mean depends on the layer
(1-based tile numbers of a tileset, solid flags, height values, stairs directions).

## MapOrientation

*type* - `src/world/Map.ts`

```ts
type MapOrientation = 'floor' | 'ceiling' | 'walls'
```

The kind of surface a map layer describes. A `Map` is created as `floor` or
`ceiling`; `walls` layers are handled by the `WallMap`.

## TileAnims

*type* - `src/world/Map.ts`

```ts
type TileAnims = Record<number, Animation>
```

Animations for map tiles, keyed by (zero based) tile number. Every tile of a map
that shows this tile number is animated with the given Animation.

## DIAGONAL

*constant* - `src/world/const.ts`

```ts
const DIAGONAL: {
	readonly SE: 2;
	readonly NE: 13;
	readonly SW: 24;
	readonly NW: 35;
}
```

Collision tile numbers of the diagonal (45 degree) walls, named after the corner of
the tile that is solid. The numbers match the 45 degree slope tiles of the collision
tileset of the Weltmeister level editor, so such collision layers work unchanged.

A diagonal tile is a floor tile (it needs a tile in the `floor` layer) of which one
triangular half is solid. Its tile in the `walls` layer is the texture of the wall
that runs across it from corner to corner.

## MAX_STOREYS

*constant* - `src/world/Storeys.ts`

```ts
const MAX_STOREYS = 8
```

The maximum number of storeys a level can stack (see `LevelData.storeys`).

## STAIRS

*constant* - `src/world/const.ts`

```ts
const STAIRS: {
	readonly NONE: 0;
	readonly NORTH: 1;
	readonly EAST: 2;
	readonly SOUTH: 3;
	readonly WEST: 4;
}
```

Values of the `stairs` layer (and of `HeightMapOptions.stairs`): the direction in
which the stairs of a tile ascend. `NONE` (0) marks a tile without stairs. NORTH is
towards smaller map y, EAST towards larger map x, SOUTH towards larger map y and
WEST towards smaller map x.
