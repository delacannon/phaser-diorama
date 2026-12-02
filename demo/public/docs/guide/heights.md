# Heights, stairs and ramps

In a flat level every floor is at height 0 and every ceiling at `tilesize`. Four optional layers give each tile its own floor and ceiling height and turn tiles into stairs or ramps. The plugin then builds the extra geometry (walls of the right height, the faces between floors of different heights, steps) and the entity physics take the heights into account. A level without these layers is drawn by the simpler flat path of the original engine, unchanged.

## The height layers

All four layers are grids of the same size as the `floor` layer and need no tileset:

| Layer | Values | Meaning |
| --- | --- | --- |
| `heights` | numbers | Floor height of each tile, multiplied by the layer's `scale`. |
| `ceilingHeights` | numbers | Ceiling offset of each tile, relative to the regular ceiling at `tilesize`, multiplied by the layer's `scale` (or by the `scale` of the floor heights if it has none). Negative values lower the ceiling. |
| `stairs` | `STAIRS` values | The tile is stairs that ascend in the given direction. The layer property `steps` sets how many steps each stairs tile has (default 4). |
| `ramps` | `STAIRS` values | The tile is a smooth ramp that ascends in the given direction. Where a tile is both, the ramp wins. |

The `scale` property lets the grid hold small integers: with `scale: 16`, a value of 2 means a floor 32 world units above the base floor. The scale is taken from the `heights` layer, or from the `stairs` or `ramps` layer if there is no `heights` layer, and is 1 if none of them has one.

```ts
const heights = [
	[0, 0, 0, 0, 0],
	[0, 0, 0, 2, 2],
	[0, 0, 0, 2, 2],
	[0, 0, 0, 0, 0]
];
const stairs = [
	[0, 0, 0, 0, 0],
	[0, 0, STAIRS.EAST, 0, 0],
	[0, 0, 0, 0, 0],
	[0, 0, 0, 0, 0]
];
const level: LevelData = {
	entities: [],
	layer: [
		{ name: 'floor', tilesize: 64, tilesetName: 'tiles', data: heights.map(row => row.map(() => 1)) },
		{ name: 'heights', tilesize: 64, data: heights, scale: 16 },
		{ name: 'stairs', tilesize: 64, data: stairs, steps: 4 }
	]
};
```

In this level the two by two block in the east is a platform 32 units high, and the tile west of it is a flight of four steps that leads up to it.

## Stairs and ramps

`STAIRS` names the direction in which a tile ascends: `STAIRS.NORTH` (1) towards smaller map y, `STAIRS.EAST` (2) towards larger map x, `STAIRS.SOUTH` (3) towards larger map y and `STAIRS.WEST` (4) towards smaller map x. `STAIRS.NONE` (0) is a tile without stairs.

A stairs or ramp tile starts at its own floor height at its low edge and rises to the floor height of the neighbouring tile it ascends to. It does not have a height of its own at the top: if that neighbour is not higher, the stairs would not rise, and the tile is treated as a flat floor tile. Stairs are drawn as real steps with treads and risers; ramps are drawn as one tilted floor quad with wedge shaped side faces. Chain several ramp or stairs tiles with rising heights to build long slopes: every tile rises to the next one.

For game logic both are the same smooth slope. `world.getFloorHeight(x, y)` returns the height of that slope at a map position, and entities walk up and down it smoothly. `world.heightMap.getSteppedHeight(x, y)` returns the height of the step that is drawn at a position, if you need it.

[Wisp Hills](../../../slopes.html) is built from ramps and shows the slope geometry in a debug view (key `T`). [Wisp Circuit](../../../race.html) builds a hill from chained stairs, and [Wisp Hunt](../../../fps.html) and [Wisp Crypt](../../../crawler.html) use stairs between floors.

## What is generated

With height layers, the plugin generates all upright faces of the level from the height map:

- walls, from the floor of a tile up to its ceiling, using the tile of the `walls` layer;
- risers, where a neighbouring floor is higher, using the floor tile of that neighbour;
- drops, where a neighbouring ceiling is lower, using the ceiling tile of that neighbour;
- the steps of stairs, using the floor tile of the stairs tile.

Faces taller than a tile are built from stacked tiles aligned to a common grid, so textures line up across neighbours. All of this is static world geometry, light mapped and culled like the rest of the level.

## Entities and heights

The entity physics use the height map in several ways:

- **Climbing.** A tile whose floor is more than `entity.stepHeight` (default 8 world units) above the entity's feet blocks its horizontal movement like a wall. Steps lower than that are walked up. Set a larger `stepHeight` for entities that should climb higher steps.
- **Headroom.** An entity with a body `height` greater than 0 can not move into a tile whose ceiling leaves less room than that, and bumps its head when jumping into a ceiling.
- **Standing and falling.** `entity.standing` is true while the entity rests on the floor. An entity that walks off a ledge higher than its `stepHeight` falls (with `world.gravity` set) and lands on the floor below.
- **Following the floor.** While standing, an entity stays on a floor that drops by no more than `stepHeight` plus the slope it moves over. This keeps entities on stairs and ramps going down and lets them ride a lift whose floor is lowered with `world.setFloorHeight()`. A floor that rises under an entity lifts it.
- **Jumping.** A jump is an upward `vel.z` while `standing` is true, see [Entities](./entities.md#the-vertical-speed).

`world.getFloorHeight(x, y)` and `world.getCeilingHeight(x, y)` return the floor and ceiling height at a map position. In flat levels they return 0 and `tilesize`. An entity that is placed by hand, for example when it is spawned on a raised floor, should get its `pos.z` from `getFloorHeight()`:

```ts
const blob = world.spawnEntity(Blob, 300, 140);
blob.pos.z = world.getFloorHeight(blob.pos.x + blob.size.x / 2, blob.pos.y + blob.size.y / 2);
```

Projectiles meet heights too: the horizontal trace stops them at steps and walls, the floor stops them when they fall, and ceilings stop entities that have a `height`. [Wisp Climb](../../../platform.html) is a side view platformer that relies on exactly these rules, with lifts and a crumbling bridge made by changing floor heights at runtime.

## The collision map and heights

A level with height layers but without a `collision` layer gets an empty collision map of the size of the floor layer, so that the heights still block. With a `collision` layer, solid tiles block regardless of their height. `CollisionMap.trace()` takes the height of the moving box, its step height and its body height as extra parameters, which is how the entity physics apply the rules above.

## Changing heights at runtime

`world.setFloorHeight()`, `world.setCeilingHeight()` and `world.setStairs()` change a tile while the game runs and rebuild the geometry around it. They need a level with a height map. The [Runtime level editing](./runtime-editing.md) chapter describes them.

## Limits

Each tile has exactly one floor and one ceiling, so a tile can not be both a bridge and the passage under it. Keep the ceiling of a tile above its floor; the plugin does not check this.
