# Runtime level editing

The level is not fixed once it is loaded. The world can change tiles, collision, floor and ceiling heights, stairs and whole wall blocks while the game runs, for destructible walls, secret doors, digging, lifts, rising barriers, crumbling bridges or a track that is generated ahead of the player. Only the parts of the level around a changed tile are rebuilt.

## The methods

All methods take tile positions (`tx`, `ty`), not pixels. Positions outside of the map are ignored.

| Method | What it changes | Needs heights |
| --- | --- | --- |
| `world.setTile(layer, tx, ty, tile)` | The tile number of the `floor`, `ceiling` or `walls` map; 0 removes the tile. The collision map is not changed. | no |
| `world.setSolid(tx, ty, solid)` | Whether a tile blocks entities. Nothing visible changes. | no |
| `world.carve(tx, ty, floor, ceiling, floorHeight, ceilingHeight)` | Turns a wall block into open floor: makes it passable, removes its wall tile and sets the floor and ceiling tiles. The heights are optional and only used in levels with heights. | no |
| `world.fill(tx, ty, wall)` | Turns a tile into a solid wall block: makes it solid, removes its floor and ceiling tiles and sets the wall tile. Heights are not changed. | no |
| `world.setFloorHeight(tx, ty, height)` | The floor height of a tile, in world units above the base floor. | yes |
| `world.setCeilingHeight(tx, ty, height)` | The ceiling height of a tile, in world units above the base floor. This is the absolute height, unlike the offsets of the `ceilingHeights` layer; a regular ceiling is at `tilesize`. | yes |
| `world.setStairs(tx, ty, dir, ramp)` | Turns a tile into stairs (`ramp` false) or a ramp (`ramp` true) that ascends in the `STAIRS` direction `dir`, or back into a flat tile with `STAIRS.NONE`. | yes |

The methods that change heights throw an error in a level without a height map. A level has one if it has a `heights`, `ceilingHeights`, `stairs` or `ramps` layer, or diagonal walls. To edit heights in a level that starts out flat, give it a `heights` layer full of zeros.

```ts
const world = this.diorama.world;
// A destructible wall: open the block at tile (12, 4)
world.carve(12, 4, FLOOR, CEILING);
// A wall that appears behind the player
world.fill(7, 9, WALL);
// Lava instead of floor, without changing collision
world.setTile('floor', 3, 3, LAVA);
// An invisible barrier
world.setSolid(5, 5, true);
```

Mind the headroom when you change heights: a raised floor needs a raised ceiling as well, otherwise the floor ends up above the ceiling. `carve()` sets both at once when you pass both heights.

## What a change costs

Each change marks the changed tile and rebuilds its quads immediately: the tile itself in the floor and ceiling maps and, because the faces of the neighbouring blocks depend on it, the tile and its four neighbours in the wall map and in the height geometry. The meshes of the sectors that contain the tile or one of its eight neighbouring tiles (one sector, or up to four at a sector corner) are rebuilt once, before the next frame is drawn. Several changes in the same frame that fall into the same sectors therefore cost about as much as one.

Adding or removing a floor tile changes where the player can go and what can be seen from where. In that case all portals between the sectors are rebuilt as well, before the next frame. `setTile()`, and therefore `carve()` and `fill()`, do this whenever a floor tile appears or disappears, which is the usual purpose of `carve()` and `fill()`.

`setFloorHeight()` and `setCeilingHeight()` do nothing when the height does not actually change, so it is fine to call them every frame with the current value of a tween. `setSolid()` only writes one number into the collision data and costs nothing. A level without a `collision` layer gets an empty collision map, sized like the floor layer, the first time a tile is made solid.

## Lifts and moving floors

A lift is a tile whose floor height follows a tween. Entities are not moved by `setFloorHeight()` itself, but the entity physics keep them on the floor: a rising floor lifts every entity standing on it in its next update, and a standing entity stays on a sinking floor as long as it does not drop by more than its `stepHeight` in one frame.

```ts
const lift = { height: 0 };
this.tweens.add({
	targets: lift,
	height: 96,
	duration: 2500,
	ease: 'Sine.easeInOut',
	yoyo: true,
	repeat: -1,
	onUpdate: () => this.diorama.world.setFloorHeight(10, 6, lift.height)
});
```

[Wisp Climb](../../../platform.html) has lifts and a bridge that crumbles under the player, [Wisp Arena](../../../arena.html) sinks blocks that are shot and raises barriers between waves, and [Wisp Hills](../../../slopes.html) remakes the ramp of a lift with `setStairs()` as it moves.

## Stairs at runtime

A stairs or ramp tile rises to the floor height of the neighbouring tile it ascends to. `setStairs()` measures that rise when it is called; if the neighbour is not higher at that moment, the tile becomes flat. Set the heights first and the stairs last. When the floor height of a stairs tile or of its upper neighbour changes later, the rise of the existing stairs is updated.

## Generated levels and endless tracks

Because every change only rebuilds what is around it, a level can be rewritten continuously. [Wisp Dash](../../../runner.html) runs on a fixed tile map that loops: the rows ahead of the player are rewritten with `setTile()`, `setFloorHeight()`, `setCeilingHeight()`, `fill()` and `carve()` while the player runs, and the player and camera jump back by one loop length unnoticed. [Wisp Hollow](../../../maze.html) opens the exit of its maze with `carve()`.

## The level data is changed

The world works on the arrays of the `LevelData` it loaded, and `setTile()`, `setSolid()`, `carve()` and `fill()` write into them. Height changes are kept in the height map and do not change the height layers. If the same level object is loaded again later, it contains the tile changes, so load a copy (for example `structuredClone(level)`) when you need the original state.
