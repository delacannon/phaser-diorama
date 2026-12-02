# Diagonal walls

Besides walls that fill a whole tile, a level can have walls that cut a tile diagonally from corner to corner. They make octagonal rooms, angled corridors, bevelled corners and diamond shaped pillars possible, and entities slide along them smoothly.

## Making a diagonal wall

A diagonal wall is a floor tile of which one triangular half is solid. It needs three things in the level:

1. a tile in the `floor` layer (and, if the room has one, in the `ceiling` layer), like any open tile;
2. a tile in the `walls` layer, whose texture is used for the diagonal face;
3. a `DIAGONAL` value in the `collision` layer, which says which half is solid.

The four values are named after the corner of the tile that is solid:

| Value | Number | Solid corner |
| --- | --- | --- |
| `DIAGONAL.NW` | 35 | north west (top left on the map) |
| `DIAGONAL.NE` | 13 | north east (top right) |
| `DIAGONAL.SW` | 24 | south west (bottom left) |
| `DIAGONAL.SE` | 2 | south east (bottom right) |

The numbers are those of the 45 degree slope tiles of Impact's collision tileset, so collision layers drawn in Weltmeister work unchanged. For example, the top left corner of an octagonal room gets `DIAGONAL.NW`: its north west half is solid and the wall runs from the tile's south west corner to its north east corner.

```ts
const C = DIAGONAL;
// A room with bevelled corners. Plan: '#' wall, '.' floor, the corners are diagonal walls.
const collision = [
	[1, 1, 1, 1, 1, 1],
	[1, C.NW, 0, 0, C.NE, 1],
	[1, 0, 0, 0, 0, 1],
	[1, C.SW, 0, 0, C.SE, 1],
	[1, 1, 1, 1, 1, 1]
];
const solid = (v: number): boolean => v === 1;
const level: LevelData = {
	entities: [],
	layer: [
		{ name: 'floor', tilesize: 64, tilesetName: 'tiles', data: collision.map(r => r.map(v => (solid(v) ? 0 : 1))) },
		{ name: 'ceiling', tilesize: 64, tilesetName: 'tiles', data: collision.map(r => r.map(v => (solid(v) ? 0 : 2))) },
		// Wall blocks and the diagonal tiles both need a wall tile
		{ name: 'walls', tilesize: 64, tilesetName: 'tiles', data: collision.map(r => r.map(v => (v ? 3 : 0))) },
		{ name: 'collision', tilesize: 64, data: collision }
	]
};
```

The floor and ceiling of a diagonal tile stay full squares. They are hidden behind the diagonal face from inside the room, and only visible from outside the room or from above.

A level that contains diagonal collision tiles is built through the same geometry path as a level with heights, so it also gets a height map (flat, unless the level has height layers). That means `world.setFloorHeight()` and the other height changes of the [Runtime level editing](./runtime-editing.md) chapter work in such a level, too.

## Movement and line of sight

The collision map treats the solid half as solid and the other half as open. A box that moves into the solid half is pushed out of it along the wall's normal, so entities slide along diagonal walls instead of stopping. The trace result reports this in `res.collision.slope`, which holds the unit normal of the wall, pointing away from its solid side:

```ts
class Ricochet extends Entity {
	override bounciness = 1;
	override minBounceVelocity = 0;
	override gravityFactor = 0;

	override handleMovementTrace(res: TraceResult): void {
		if (res.collision.slope) {
			// The default implementation already reflects bouncy entities off the wall;
			// react to the hit here, e.g. play a sound
		}
		super.handleMovementTrace(res);
	}
}
```

`Entity.handleMovementTrace()` removes the part of the velocity that runs into the wall, so the entity slides on. A bouncy entity whose speed into the wall is above `minBounceVelocity` is reflected instead, keeping `bounciness` of that part of its speed.

`entity.canSee()` is blocked by diagonal walls as well. Because the solid half of a diagonal tile gets arbitrarily thin towards its corners, a collision map with diagonal tiles traces in steps of an eighth of a tile instead of a whole tile, so fast entities and lines of sight can not slip through the thin ends.

## Where diagonal tiles can come from

- Level data written in code or by Weltmeister can contain the `DIAGONAL` values directly.
- `levelFromTilemap()` turns every tile of a Tiled `collision` layer into 1, so diagonal walls do not survive the conversion. Write the `DIAGONAL` values into the converted collision layer data before calling `loadLevel()`.
- Diagonal walls can not be created at runtime: `world.setSolid()` writes only 0 and 1, and whether the collision map traces in small steps is decided when the level is loaded.

## Example

[Wisp Bastion](../../../octo.html) is built around diagonal walls: octagonal halls, a diamond shaped hall, a zig-zag corridor and an octagonal pillar, a ricochet weapon whose bolts reflect off the walls, and enemies that only fire with a line of sight. Its level is written as strings, where `/` and `\` characters become the matching `DIAGONAL` values.
