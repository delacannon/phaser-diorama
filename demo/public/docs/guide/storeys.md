# Storeys and the level editor

A level with heights still has exactly one floor and one ceiling per tile. Storeys lift that limit: a level can stack up to 8 complete sets of layers on top of each other, so rooms can lie above rooms, a gallery can look down into a hall, and stairs can lead from one floor of a building to the next. The [level editor](../../../editor.html) builds such levels visually.

## A level with storeys

Instead of one list of layers, the level gets a `storeys` list. Each storey has the layers of a level with heights (`floor`, `ceiling`, `walls`, `collision`, `heights`, `ceilingHeights`, `stairs`, `ramps`), all of the same size. The `layer` list of the level may stay empty; only `light` layers are read from it, and they apply to every storey.

```ts
const rows = (fn: (x: number, y: number) => number): number[][] =>
	Array.from({ length: 3 }, (_, y) => Array.from({ length: 7 }, (_, x) => fn(x, y)));
const ground: LevelStorey = {
	layer: [
		{ name: 'floor', tilesize: 64, tilesetName: 'tiles', data: rows((x, y) => (y === 1 && x <= 3 ? 1 : 0)) },
		{ name: 'collision', tilesize: 64, data: rows((x, y) => (y === 1 && x <= 4 ? 0 : 1)) },
		// Absolute heights: the cell at x 4 is under the upper floor, the ramps rise to it
		{ name: 'heights', tilesize: 64, data: rows((x, y) => (y === 1 && x === 3 ? 64 : y === 1 && x >= 4 ? 128 : 0)) },
		{ name: 'ceilingHeights', tilesize: 64, data: rows(() => 192) },
		{ name: 'ramps', tilesize: 64, data: rows((x, y) => (y === 1 && (x === 2 || x === 3) ? STAIRS.EAST : 0)) }
	]
};
const upper: LevelStorey = {
	layer: [
		{ name: 'floor', tilesize: 64, tilesetName: 'tiles', data: rows((x, y) => (y === 1 && x >= 4 ? 1 : 0)) },
		{ name: 'collision', tilesize: 64, data: rows((x, y) => (y === 1 && x >= 1 ? 0 : 1)) },
		{ name: 'heights', tilesize: 64, data: rows(() => 128) },
		{ name: 'ceilingHeights', tilesize: 64, data: rows(() => 192) }
	]
};
this.diorama.loadLevel({ entities: [], layer: [], storeys: [ground, upper] });
```

The heights of every storey are **absolute**: a storey that is stacked 128 units above the base floor has floor heights of about 128, and its `ceilingHeights` are offsets from `tilesize` as usual. Storeys do not need to have the same height, and a single room may span several storeys (give it a high ceiling and leave the storey above empty there).

## How entities move between storeys

The world builds one height map and one collision map per storey and answers every query of the entity physics from the storey the entity is in at that tile. `world.heightMap` and `world.collisionMap` are a `StackedHeightMap` and a `StackedCollisionMap` that do this; entity code does not change.

A storey **exists** at a tile when it has a floor tile or a solid collision tile there. Of the storeys that exist at a tile, an entity is in the highest one whose floor it can reach (no more than its `stepHeight` above its feet) and that is not above the ceiling of a lower open storey at that tile. This gives the behaviour you would expect in a building:

- Walking up stairs or a ramp that rises to the floor of the storey above moves the entity into that storey.
- An entity under a floor of the storey above stays in the room below it; the floor above is its ceiling.
- A tile where a storey has no floor and nothing solid is a hole: the entity falls into the storey below.
- A tile where no storey exists at all is solid.

`world.storeyAt(x, y, z)` returns the storey a box at height `z` is in. `world.getFloorHeight(x, y, z)` and `world.getCeilingHeight(x, y, z)` take the same optional height; without it they answer for the highest storey at that position.

For a staircase between storeys, the tile at the top of the stairs has to have the upper storey's floor height **in the lower storey's height map** too, otherwise the stairs would not rise (stairs rise to the floor of the tile they lead to). That tile can be solid in the lower storey, a pillar under the landing. The stairs tiles need a ceiling high enough for an entity at their top, so leave them without a ceiling tile and give them a high ceiling.

## What is drawn

Each storey is built like a level with heights and all storeys share one set of culled sectors, over the area that is open in any storey. Two rules keep the storeys from showing through each other:

- A wall block of a storey ends where a storey above has a floor or a wall at that tile, even if the open tile in front of it has a higher ceiling.
- A ceiling that is the underside of a floor of a storey above gets no drop faces towards higher ceilings next to it, so the edge of a hole or a balcony stays open.

## Runtime editing

`world.setTile()`, `setSolid()`, `setFloorHeight()`, `setCeilingHeight()`, `setStairs()`, `carve()` and `fill()` work in a level with storeys too. They change the storey selected by `world.storeyStack.editStorey` (default 0):

```ts
const world = this.diorama.world;
world.storeyStack!.editStorey = 1;
world.setFloorHeight(5, 3, 160); // a raised floor on the upper storey
```

## The level editor

The demo site has a [level editor](../../../editor.html) for such levels, made with the plugin itself. The grid of the edited storey is on the left, the level in 3D on the right, and every change shows up in the 3D view right away.

- **Tiles**: 16 default tiles are generated at runtime; **Import image** cuts any tileset image into square tiles (of the size you give) and scales them to 64 pixels. Pick tiles for the floor, wall and ceiling slots in the palette.
- **Tools**: floor, wall, ceiling, erase, floor and ceiling height, stairs and ramps in four directions, diagonal walls, **Up** (two tiles of stairs or ramp to the storey above, with the stairwell hole and the landing), spawn point, lights and an eyedropper. Shift + drag paints rectangles, right click does the opposite.
- **Storeys**: keys 1 to 8 select the storey; empty cells show the storey below. **Cut away above** hides the storeys above and the ceilings of the edited one in the 3D view.
- **3D view**: drag to turn, right drag to pan, wheel to zoom, Ctrl + click paints. **Walk** (key G) explores the level first person, with gravity, stairs and storeys.
- **Files**: the project is kept in the browser. **Save** writes a project file; **Export level** writes `LevelData` JSON with `storeys`, the spawn point as a `PlayerStart` entity and the lights; **Tiles PNG** writes the tileset. Load the PNG under the key `tiles` and pass the JSON to `diorama.loadLevel()`.
