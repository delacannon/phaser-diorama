# API reference: entities

The Entity base class, its helper types, events and entity pooling

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## Entity

*class* - `src/entities/Entity.ts`

```ts
class Entity extends EventEmitter implements SectorEntity
```

Base class for everything that lives in the 3D world.

Game logic is 2D: `pos.x/y` is the position on the
map and `size` the collision box. On top of that each entity has a `z`
property for `pos`, `vel` and `accel` that determines its vertical position
and speed in the world. An entity is drawn as a (billboard) quad.

Entities are created through `world.spawnEntity()`, which constructs the
entity and then calls `init(x, y, settings)`. Set up animations in `init()`.

```ts
class Blob extends Entity {
    override size = { x: 16, y: 16 };
    override animSheet = new AnimationSheet('blob', 64, 64);

    override init(x: number, y: number, settings?: EntitySettings): void {
        super.init(x, y, settings);
        this.addAnim('idle', 0.2, [0, 1, 2, 1]);
    }
}
```

Entities are event emitters with the same API as Phaser's (`on`, `once`, `off`,
`emit`), see `EntityEvents` for what they emit. The `set...()` methods are chainable
shorthands for the physics properties, in the style of Arcade Physics bodies.

### Entity.world

```ts
world: World
```

The World this entity lives in. Do not construct entities yourself;
use `world.spawnEntity()`, which also calls `init()`.

### Entity.TYPE

```ts
static readonly TYPE: {
	readonly NONE: 0;
	readonly A: 1;
	readonly B: 2;
	readonly BOTH: 3;
}
```

The groups an entity can belong to (`type`) and check against (`checkAgainst`).
The values are bit flags: `BOTH` is `A | B`. Which group means what (e.g. A =
friendly, B = enemy) is up to the game.

### Entity.COLLIDES

```ts
static readonly COLLIDES: {
	readonly NEVER: 0;
	readonly LITE: 1;
	readonly PASSIVE: 2;
	readonly ACTIVE: 4;
	readonly FIXED: 8;
}
```

The modes for the `collides` property, which decide how the World pushes two
overlapping entities apart. Two entities are separated only if neither is `NEVER`
and at least one is `ACTIVE` or `FIXED`; so `LITE` and `PASSIVE` entities do not
collide among each other. In a collision with a `FIXED` entity only the other entity
is moved, and a `LITE` entity is the one that is moved by whatever it collides
with; otherwise both are moved by half the overlap.

### Entity.id

```ts
readonly id: number
```

Unique number of this entity, assigned at construction (counting up from 1). A
pooled entity keeps its id when it is reused.

### Entity.name

```ts
name: string | null
```

Optional name, usually set through the settings. If it is set when the entity is
spawned, the entity can be looked up with `world.getEntityByName()`.

**Default:** `null`

### Entity.settings

```ts
settings: EntitySettings
```

The settings object last passed to `init()` or `reset()`; an empty object if none
was passed.

### Entity.size

```ts
size: {
	x: number;
	y: number;
}
```

Size of the collision box on the map, in pixels. Default 16 x 16.

### Entity.pos

```ts
pos: {
	x: number;
	y: number;
	z: number;
}
```

Position of the entity. `x`/`y` is the map position of the top left corner of the
collision box, in pixels; `z` is the height of the entity's bottom edge above the
base floor, in world units.

### Entity.last

```ts
last: {
	x: number;
	y: number;
}
```

The map position (`pos.x`/`pos.y`) at the start of the last `update()`. The World
uses it to find the axis on which two entities collided.

### Entity.vel

```ts
vel: {
	x: number;
	y: number;
	z: number;
}
```

Velocity. `x`/`y` are in pixels per second on the map. `z` is the vertical speed
in world units per 1/60 second (a per frame unit at 60 fps);
positive is up.

### Entity.accel

```ts
accel: {
	x: number;
	y: number;
	z: number;
}
```

Acceleration: the change of `vel` per second, per axis. On `x` and `y` friction is
only applied while the acceleration of that axis is 0.

### Entity.friction

```ts
friction: {
	x: number;
	y: number;
}
```

Deceleration on the map axes, in pixels per second squared: how fast `vel.x` and
`vel.y` go back to 0 while the entity does not accelerate on that axis.

### Entity.maxVel

```ts
maxVel: {
	x: number;
	y: number;
	z: number;
}
```

Maximum speed per axis, in the units of `vel`. The velocity is limited to the
range from `-maxVel` to `maxVel` on each axis. Default 10000 on all axes.

### Entity.zIndex

```ts
zIndex: number
```

Drawing order. Entities with a zIndex of 0 are drawn first, sector by sector. All
others are drawn after them, sorted by ascending zIndex. This is typically used
for semi-transparent objects, such as water or effects.

**Default:** `0`

### Entity.height

```ts
height: number
```

Height of the entity's body in world units, used for ceiling collisions and for
entity vs. entity overlap on the z axis. 0 = ignore.

**Default:** `0`

### Entity.stepHeight

```ts
stepHeight: number
```

How high a step (floor height difference), in world units, the entity can walk
up. Higher floors block its movement like walls. Only relevant in levels with a
height map.

**Default:** `8`

### Entity.standing

```ts
standing: boolean
```

True while the entity rests on the floor. Set by `update()`.

**Default:** `false`

### Entity.light

```ts
light: {
	r: number;
	g: number;
	b: number;
	radius: number;
	z?: number;
} | null
```

A dynamic point light carried by the entity: color components (may
exceed 1), radius in world units and an optional height offset above
`pos.z` (default: the sprite's center). The light is centered on the collision
box. null = the entity emits no light.

**Default:** `null`

### Entity.gravityFactor

```ts
gravityFactor: number
```

Factor for the gravity of the world (`world.gravity`) on this entity. 0 lets it
float; a negative value makes it rise.

**Default:** `1`

### Entity.bounciness

```ts
bounciness: number
```

The part of its speed the entity keeps when it bounces off a wall, the floor, the
ceiling or, as the moved entity, another entity: 0 = it stops, 1 = it bounces
back at full speed.

**Default:** `0`

### Entity.minBounceVelocity

```ts
minBounceVelocity: number
```

The entity only bounces off walls and the floor if its speed on that axis (in the
units of `vel`) is greater than this; otherwise the velocity is set to 0.

**Default:** `40`

### Entity.health

```ts
health: number
```

Health points. `receiveDamage()` subtracts from it and kills the entity when it
reaches 0 or less.

**Default:** `10`

### Entity.type

```ts
type: number
```

The group(s) this entity belongs to, an `Entity.TYPE` value. Other entities whose
`checkAgainst` includes this type get their `check()` called on overlap.
Default `Entity.TYPE.NONE`.

### Entity.checkAgainst

```ts
checkAgainst: number
```

The group(s) this entity wants to be notified about, an `Entity.TYPE` value:
`check()` is called while it overlaps an entity of such a type.
Default `Entity.TYPE.NONE`.

### Entity.collides

```ts
collides: number
```

How this entity collides with other entities, an `Entity.COLLIDES` value. This
does not affect collisions with the map. Default `Entity.COLLIDES.NEVER`.

### Entity.animSheet

```ts
animSheet: AnimationSheet | null
```

The sprite sheet of the entity. It has to be set before `init()` runs (as a class
field or through the settings), because `init()` creates `tile` from it. null =
the entity is invisible and cannot have animations.

**Default:** `null`

### Entity.anims

```ts
anims: Record<string, Animation>
```

All animations of the entity by name, as added with `addAnim()`.

### Entity.currentAnim

```ts
currentAnim: Animation | null
```

The animation that is playing: `update()` advances it and the entity shows its
current frame. The first animation added with `addAnim()` becomes the current
one; assign another one from `anims` to switch. While it is null the sprite is
not positioned.

**Default:** `null`

### Entity.tile

```ts
tile: Tile | null
```

The quad this entity is drawn with; created from `animSheet` by `init()`. null if
the entity has no `animSheet`.

**Default:** `null`

### Entity.scale

```ts
scale: number
```

World units per sprite pixel. Has to be set before `init()` runs, which sizes the
sprite with it.

**Default:** `0.25`

### Entity.dynamicLight

```ts
dynamicLight: boolean
```

Tint the entity with the color of the light map tile it stands on. The tint is
updated whenever the center of the entity enters another tile of the light map.

**Default:** `true`

### Entity.rotateToView

```ts
rotateToView: boolean
```

Always face the camera (billboard): the sprite is rotated around the vertical
axis to the yaw of the camera. Set to false to control `tile.quad.rotation`
yourself.

**Default:** `true`

### Entity.flipX

```ts
flipX: boolean
```

Mirrors the sprite horizontally, e.g. to let a character face left with frames
that are drawn facing right.

**Default:** `false`

### Entity._killed

*internal*

```ts
_killed: boolean
```

True once the entity has been removed from the world with `kill()`. The World
sets it; killed entities are no longer updated or checked and are dropped from
`world.entities` at the end of the update.

**Default:** `false`

### Entity.__tilePosX

*internal*

```ts
__tilePosX: number
```

Tile x position on the light map the current tint was taken from; -1 = none yet.

**Default:** `-1`

### Entity.__tilePosY

*internal*

```ts
__tilePosY: number
```

Tile y position on the light map the current tint was taken from; -1 = none yet.

**Default:** `-1`

### Entity.__sectorX

*internal*

```ts
__sectorX: number | null
```

X index of the sector the entity is registered in, or null if it is in none.
Managed by CulledSectors.

**Default:** `null`

### Entity.__sectorY

*internal*

```ts
__sectorY: number | null
```

Y index of the sector the entity is registered in, or null if it is in none.
Managed by CulledSectors.

**Default:** `null`

### Entity.__sectorIndex

*internal*

```ts
__sectorIndex: number
```

Index of the entity in the entity list of its sector; -1 if it is in none.
Managed by CulledSectors.

**Default:** `-1`

### Entity.__checkedBy

*internal*

```ts
__checkedBy: number
```

Used by the world's broad phase to check each pair only once: the `id` of the
entity that last checked this one.

**Default:** `0`

### Entity.__landReady

*internal*

```ts
__landReady: boolean
```

False until the first `update()` has run, so the entity settling on the floor
when it appears is not reported as a landing.

**Default:** `false`

### Entity.__tweened

*internal*

```ts
__tweened: boolean
```

True once `tween()` was used, so `kill()` knows it has tweens to stop.

**Default:** `false`

### Entity.constructor

```ts
new Entity(world: World)
```

#### Parameters

- `world` - The World this entity lives in. Do not construct entities yourself; use `world.spawnEntity()`, which also calls `init()`.

### Entity.init

```ts
init(x: number, y: number, settings?: EntitySettings): void
```

Called once after construction. Override to set up animations etc. and call
`super.init()` first: it sets the position, stores the settings and copies them
onto the entity, creates `tile` from `animSheet` (loading the image of the sheet
on first use) and registers the entity with the visible world.

#### Parameters

- `x` - Horizontal map position of the collision box, in pixels.
- `y` - Vertical map position of the collision box, in pixels.
- `settings` - Optional. Properties to copy onto the entity.

**Throws:** If the texture of `animSheet` is not loaded.

### Entity.reset

```ts
reset(x: number, y: number, settings?: EntitySettings): void
```

Called instead of `init()` when a pooled entity is reused, see
`enableEntityPool()`. Sets the new position, clears `pos.z`, velocity and
acceleration, applies the settings, makes the sprite opaque again and puts the
entity back into the visible world. Other state, such as `health` or
`currentAnim`, keeps the value it had when the entity was killed: override this
method to restore it (or pass it in the settings) and call `super.reset()`.

#### Parameters

- `x` - Horizontal map position of the collision box, in pixels.
- `y` - Vertical map position of the collision box, in pixels.
- `settings` - Optional. Properties to copy onto the entity.

### Entity.ready

```ts
ready(): void
```

Called for all entities once a level has been loaded completely, so other
entities of the level can be looked up here. Does nothing by default; override
it as needed. It is not called for entities that are spawned later.

### Entity.addAnim

```ts
addAnim(name: string, frameTime: number, sequence: readonly number[], stop?: boolean): Animation
```

Creates an animation on the entity's `animSheet` and stores it in `anims`. The
first animation added also becomes the `currentAnim`.

#### Parameters

- `name` - Key of the animation in `anims`; an existing one is replaced.
- `frameTime` - Duration of each frame, in seconds.
- `sequence` - The frame numbers on the sheet to play, in order (0 based).
- `stop` - If true the animation stops at its last frame instead of looping. Default false.

**Returns:** The new Animation.

**Throws:** If the entity has no `animSheet`.

### Entity.addAnimFromPhaser

```ts
addAnimFromPhaser(name: string, key?: string): Animation
```

Adds an animation that was created with Phaser's Animation Manager
(`this.anims.create()`, `this.anims.createFromAseprite()`, an animation JSON
file...), so that sprites and entities can share their animation data.

The frames, the frame rate, `yoyo` and whether it loops (`repeat: -1`) are taken
from the Phaser animation; an animation that does not loop forever plays once and
stops on its last frame. Per-frame durations, delays and finite repeat counts are
not supported. All frames have to come from one texture.

An entity without an `animSheet` gets one for the animation's texture. With an
`animSheet` set, it has to be an atlas sheet of the same texture.

```ts
// In the scene: this.anims.create({ key: 'knight-walk', frames: 'knight', frameRate: 10, repeat: -1 });
override init(x: number, y: number, settings?: EntitySettings): void {
    super.init(x, y, settings);
    this.addAnimFromPhaser('walk', 'knight-walk');
}
```

#### Parameters

- `name` - Name of the animation on this entity, the key in `anims`.
- `key` - Key of the Phaser animation. Default: `name`.

**Returns:** The new animation. It becomes `currentAnim` if the entity had none.

**Throws:** If the Phaser animation does not exist, uses several textures, or does not match the entity's `animSheet`.

### Entity.play

```ts
play(key: string, ignoreIfPlaying?: boolean): this
```

Plays an animation, like `Sprite.play()`: switches `currentAnim` to it and starts
it from its first frame. `key` is looked up in `anims` first; if there is no such
animation, it is taken from Phaser's Animation Manager with `addAnimFromPhaser()`
and stored in `anims` under the same key.

```ts
this.play(this.standing ? 'walk' : 'jump', true);
```

#### Parameters

- `key` - Key of the animation in `anims`, or of a Phaser animation.
- `ignoreIfPlaying` - If true and the animation is already the current one, it keeps playing instead of restarting. Default false.

**Returns:** This entity.

**Throws:** If there is neither an animation in `anims` nor a Phaser animation with that key (see `addAnimFromPhaser()` for more cases).

### Entity.tween

```ts
tween(config: Omit<Phaser.Types.Tweens.TweenBuilderConfig, 'targets'>): Phaser.Tweens.Tween
```

Tweens the position of the entity with Phaser's TweenManager: the tween targets
`pos`, so the properties to tween are `x`, `y` and `z`. The sprite follows on every
step. Tweens started here are stopped when the entity is killed.

The physics keep running during the tween: give an entity that is tweened on `z`
a `gravityFactor` of 0, and keep in mind that tweening `x`/`y` moves it through
walls.

```ts
door.tween({ z: 64, duration: 800, ease: 'Sine.easeInOut', yoyo: true });
```

#### Parameters

- `config` - A Phaser tween config without `targets`. Its own `onUpdate` is still called.

**Returns:** The Phaser tween.

### Entity.setPosition

```ts
setPosition(x: number, y: number, z?: number): this
```

Sets the position. Unlike changing `pos` directly, this also moves the sprite
right away.

#### Parameters

- `x` - Map x of the collision box, in pixels.
- `y` - Map y of the collision box, in pixels.
- `z` - Optional. Height, in world units. Default: unchanged.

**Returns:** This entity.

### Entity.setVelocity

```ts
setVelocity(x: number, y?: number, z?: number): this
```

Sets `vel`. As with Arcade Physics, `y` defaults to `x`.

#### Parameters

- `x` - Map x speed, in pixels per second.
- `y` - Optional. Map y speed, in pixels per second. Default: `x`.
- `z` - Optional. Vertical speed, in world units per 1/60 second. Default: unchanged.

**Returns:** This entity.

### Entity.setVelocityX

```ts
setVelocityX(x: number): this
```

Sets `vel.x`.

#### Parameters

- `x` - Map x speed, in pixels per second.

**Returns:** This entity.

### Entity.setVelocityY

```ts
setVelocityY(y: number): this
```

Sets `vel.y`.

#### Parameters

- `y` - Map y speed, in pixels per second.

**Returns:** This entity.

### Entity.setVelocityZ

```ts
setVelocityZ(z: number): this
```

Sets `vel.z`: positive is up, e.g. a jump.

#### Parameters

- `z` - Vertical speed, in world units per 1/60 second.

**Returns:** This entity.

### Entity.setAcceleration

```ts
setAcceleration(x: number, y?: number, z?: number): this
```

Sets `accel`. As with Arcade Physics, `y` defaults to `x`.

#### Parameters

- `x` - Map x acceleration, per second.
- `y` - Optional. Map y acceleration, per second. Default: `x`.
- `z` - Optional. Vertical acceleration, per second. Default: unchanged.

**Returns:** This entity.

### Entity.setAccelerationX

```ts
setAccelerationX(x: number): this
```

Sets `accel.x`.

#### Parameters

- `x` - Map x acceleration, per second.

**Returns:** This entity.

### Entity.setAccelerationY

```ts
setAccelerationY(y: number): this
```

Sets `accel.y`.

#### Parameters

- `y` - Map y acceleration, per second.

**Returns:** This entity.

### Entity.setAccelerationZ

```ts
setAccelerationZ(z: number): this
```

Sets `accel.z`.

#### Parameters

- `z` - Vertical acceleration, per second.

**Returns:** This entity.

### Entity.setMaxVelocity

```ts
setMaxVelocity(x: number, y?: number, z?: number): this
```

Sets `maxVel`. As with Arcade Physics, `y` defaults to `x`.

#### Parameters

- `x` - Top map x speed, in pixels per second.
- `y` - Optional. Top map y speed, in pixels per second. Default: `x`.
- `z` - Optional. Top vertical speed, in world units per 1/60 second. Default: unchanged.

**Returns:** This entity.

### Entity.setFriction

```ts
setFriction(x: number, y?: number): this
```

Sets `friction`, the deceleration while not accelerating. As with Arcade Physics,
`y` defaults to `x`.

#### Parameters

- `x` - Map x deceleration, in pixels per second squared.
- `y` - Optional. Map y deceleration. Default: `x`.

**Returns:** This entity.

### Entity.setDrag

```ts
setDrag(x: number, y?: number): this
```

The Arcade Physics name of `setFriction()`: Arcade's linear drag is what
`friction` is here.

#### Parameters

- `x` - Map x deceleration, in pixels per second squared.
- `y` - Optional. Map y deceleration. Default: `x`.

**Returns:** This entity.

### Entity.setBounce

```ts
setBounce(value: number): this
```

Sets `bounciness`, for all axes.

#### Parameters

- `value` - 0 = stops on impact, 1 = bounces back at full speed.

**Returns:** This entity.

### Entity.setGravityFactor

```ts
setGravityFactor(factor: number): this
```

Sets `gravityFactor`.

#### Parameters

- `factor` - Factor for `world.gravity`: 0 = floats, negative = rises.

**Returns:** This entity.

### Entity.setAlpha

```ts
setAlpha(alpha: number): this
```

Sets the opacity of the sprite. Does nothing for an entity without `tile`.

#### Parameters

- `alpha` - 0 = invisible, 1 = opaque.

**Returns:** This entity.

### Entity.setFlipX

```ts
setFlipX(flip: boolean): this
```

Sets `flipX`; the sprite is mirrored on its next `updateQuad()`.

#### Parameters

- `flip` - True to mirror the sprite horizontally.

**Returns:** This entity.

### Entity.kill

```ts
kill(): void
```

Removes the entity from the game. It stops being drawn, updated and checked
immediately and is taken out of the world's entity list at the end of the current
update. If pooling is enabled for its class the instance is then kept for reuse.
Tweens started with `tween()` are stopped.

### Entity.remove

```ts
remove(): void
```

Removes the entity from the visible world (but not from the game): it is no
longer drawn, but still updated. It becomes visible again the next time it
changes its map position.

### Entity.receiveDamage

```ts
receiveDamage(amount: number, _from?: Entity): void
```

Subtracts an amount from `health`, emits `EntityEvents.DAMAGE` and kills the
entity if no health is left. Override it to react to damage.

#### Parameters

- `amount` - The damage, in health points.
- `_from` - Optional. The entity that caused the damage; passed on to listeners.

### Entity.touches

```ts
touches(other: Entity): boolean
```

Checks whether the collision boxes of this entity and another one overlap on the
map. If both entities have a body `height`, they also have to overlap vertically.
Boxes that merely share an edge do not touch.

#### Parameters

- `other` - The entity to test against.

**Returns:** True if the two entities overlap.

### Entity.distanceTo

```ts
distanceTo(other: Entity): number
```

Returns the distance on the map between the centers of the collision boxes of
this entity and another one. Heights (`pos.z`) are not taken into account.

#### Parameters

- `other` - The entity to measure to.

**Returns:** The distance in pixels.

### Entity.angleTo

```ts
angleTo(other: Entity): number
```

Returns the direction on the map from the center of this entity to the center of
another one.

#### Parameters

- `other` - The entity to point at.

**Returns:** The angle in radians, from -PI to PI: 0 points towards positive map x, PI / 2 towards positive map y. A speed vector in that direction is `(cos(angle), sin(angle))`.

### Entity.canSee

```ts
canSee(other: Entity): boolean
```

Traces a line to `other` to check if there is a line of sight. The line runs on
the collision map between the centers of the two collision boxes. In levels with
a height map it is traced a quarter of a tile above the higher one of the two
entities, so floors that rise above that height block the view as well.

#### Parameters

- `other` - The entity to look for.

**Returns:** True if nothing on the collision map blocks the line.

### Entity.check

```ts
check(_other: Entity): void
```

Called when this entity overlaps one whose `type` matches `checkAgainst`, once
per update for as long as they overlap. Does nothing by default; override it to
deal damage, pick up items etc.

#### Parameters

- `_other` - The entity this one overlaps.

### Entity.collideWith

```ts
collideWith(_other: Entity, _axis: 'x' | 'y'): void
```

Called after this entity was separated from another colliding entity (see
`collides`). Does nothing by default; override it as needed.

#### Parameters

- `_other` - The entity this one collided with.
- `_axis` - The map axis on which the two entities were pushed apart.

### Entity.getNewVelocity

```ts
getNewVelocity(vel: number, accel: number, friction: number, max: number): number
```

Computes the velocity on one axis after the current tick: accelerates if there is
an acceleration, otherwise slows down by the friction (stopping at 0), and limits
the result to the maximum speed. Used by `update()` for each axis.

#### Parameters

- `vel` - The current velocity on the axis.
- `accel` - The acceleration on the axis, per second; 0 = apply friction.
- `friction` - The deceleration, per second, while there is no acceleration.
- `max` - The maximum speed; the result is limited to `-max`..`max`, except while friction is applied.

**Returns:** The new velocity on the axis.

### Entity.handleMovementTrace

```ts
handleMovementTrace(res: TraceResult): void
```

Applies the result of the movement trace against the collision map: moves the
entity to the traced map position and, on each axis it hit something, either
bounces (see `bounciness` and `minBounceVelocity`) or stops. Called by `update()`;
override it to react to wall hits, or to ignore the collision map altogether.

#### Parameters

- `res` - The result of `collisionMap.trace()`. The collision map reuses this object for every trace, so do not keep a reference to it.

### Entity.update

```ts
update(): void
```

Advances the entity by one frame; the World calls this once per update for every
entity that is not killed. Stores `last`, applies gravity, acceleration and
friction to the velocity, moves the entity on the map against the collision map
(`handleMovementTrace()`), moves it vertically and keeps it on the floor (the
floor height of the height map, or 0 without one) and below the ceiling, sets
`standing`, advances the `currentAnim` and syncs the sprite (`updateQuad()`).
Emits `EntityEvents.LAND` and `EntityEvents.ANIMATION_COMPLETE`.
Override it for game logic and call `super.update()`.

### Entity.updateQuad

```ts
updateQuad(): void
```

Syncs the quad (position, frame, light) with the entity's state. The sprite is
centered on the collision box and stands with its bottom edge at `pos.z`. Also
re-tints the entity when it entered another tile of the light map (see
`dynamicLight`) and tells the visible world when the map position changed since
`last`. Called by `init()`, `reset()` and `update()`; call it yourself after
moving an entity outside of `update()`.

### Entity.setLight

```ts
setLight(color: Color): void
```

Tints the sprite of the entity. Called with the color of the light map when
`dynamicLight` is on; override it to modify or ignore that color. Does nothing if
the entity has no `tile`. The alpha of the sprite is not changed.

#### Parameters

- `color` - The tint; the r, g and b components are multiplied with the texture.

### Entity.draw

```ts
draw(renderer: Renderer): void
```

Queues the sprite of the entity for drawing. Called by CulledSectors for every
entity in a visible sector. Billboards (`rotateToView`) are aligned with the yaw
of the camera first. Does nothing if the entity has no `tile`.

#### Parameters

- `renderer` - The Renderer to draw with.

## EntityClass

*interface* - `src/entities/Entity.ts`

```ts
interface EntityClass<T extends Entity = Entity>
```

The constructor of Entity or of a subclass of it, as accepted by
`world.spawnEntity()` and `enableEntityPool()`.

### EntityClass.constructor

```ts
new (world: World): T
```

Creates the entity for the given World; `init()` is called separately.

### EntityClass.pool

```ts
pool?: Entity[]
```

Present if pooling is enabled for this class, see `enableEntityPool()`. Holds the
killed instances that are waiting to be reused.

## EntitySettings

*type* - `src/entities/Entity.ts`

```ts
type EntitySettings = Record<string, unknown>
```

Settings passed to `world.spawnEntity()` or stored with an entity in level data.
Every key is copied onto the entity as a property by `Entity.init()` and
`Entity.reset()`, so settings can override any property (`name`, `health`, ...).

## enableEntityPool

*function* - `src/entities/Entity.ts`

```ts
function enableEntityPool(entityClass: EntityClass): void
```

Enables instance pooling for an entity class: killed instances are kept
and reused by `world.spawnEntity()` (which then calls `reset()` instead of
`init()`). Great for particles and projectiles. The pool belongs to exactly the
given class; subclasses are not pooled unless it is enabled for them as well.
Calling it again for the same class has no effect.

#### Parameters

- `entityClass` - The Entity subclass (the class itself, not an instance).

## EntityEvents

*constant* - `src/entities/events.ts`

```ts
const EntityEvents: {
	readonly SPAWN: 'spawn';
	readonly KILL: 'kill';
	readonly DAMAGE: 'damage';
	readonly CHECK: 'check';
	readonly COLLIDE: 'collide';
	readonly LAND: 'land';
	readonly ANIMATION_COMPLETE: 'animationcomplete';
}
```

The events an Entity emits, by constant name, in the style of Phaser's `Events`
namespaces. Listen with `entity.on(EntityEvents.KILL, ...)` or the plain string.

Listeners stay registered when a pooled entity is killed and reused (see
`enableEntityPool()`): add them once in `init()`, or remove them yourself.

## WorldEvents

*constant* - `src/entities/events.ts`

```ts
const WorldEvents: {
	readonly SPAWN: 'spawn';
	readonly KILL: 'kill';
	readonly CHECK: 'check';
	readonly COLLIDE: 'collide';
}
```

The events a World emits, by constant name. They mirror the entity events, with the
entities involved as the first arguments, so one listener can watch all entities.

```ts
world.on(WorldEvents.KILL, (ent: Entity) => { if (ent instanceof Enemy) score++; });
```
