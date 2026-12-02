# Entities

Everything that moves or can be interacted with is an entity: the player, enemies, projectiles, pickups, doors, particles. An entity is an instance of a subclass of `Entity`. It has a 2D collision box on the map, a height, physics in the style of the Impact engine, and usually a sprite that is drawn as a quad in the 3D world.

## Defining an entity

Subclass `Entity`, override properties as class fields, and set up animations in `init()`:

```ts
class Blob extends Entity {
	override size = { x: 16, y: 16 };
	override health = 3;
	override scale = 0.5;
	override animSheet = new AnimationSheet('blob', 64, 64);

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('crawl', 0.1, [0, 1, 2, 3]);
		this.addAnim('hurt', 0.1, [4]);
	}

	override update(): void {
		// Game logic before the physics step...
		super.update();
		// ...and after it
	}
}
```

Always call `super.init()` first in `init()` and `super.update()` in `update()`. `super.init()` sets the position, copies the settings onto the entity, creates the sprite from `animSheet` and adds the entity to the visible world; `super.update()` runs the physics, advances the current animation and moves the sprite.

`animSheet` and `scale` are read by `super.init()` when it creates the sprite, so they have to be set before: as class fields, as in the example, or through the settings.

Entities are never constructed directly. `world.spawnEntity()` constructs them (with the world as the only constructor argument) and then calls `init()`:

```ts
const blob = diorama.world.spawnEntity(Blob, 200, 120, { health: 5 });
// or by the name it was registered under
diorama.world.registerEntities({ Blob });
diorama.world.spawnEntity('Blob', 200, 120);
```

`x` and `y` are the map position of the top left corner of the collision box. The returned entity has the type of the class that was passed. Inside an entity, `this.world` is the world it lives in and `this.world.system` is the plugin, which gives access to the scene (`this.world.system.scene`), the camera and the frame time (`this.world.system.tick`).

## Settings

The settings object is copied onto the entity property by property, both by `init()` and, for pooled entities, by `reset()`. Any property can therefore be set per instance, in code or in level data: `{ name: 'boss', health: 40, scale: 1 }`. The object itself is kept as `entity.settings`. Settings are typed as `Record<string, unknown>`, so read your own custom settings with a type check or a cast.

An entity with a `name` is entered into `world.namedEntities` when it is spawned and can be found with `world.getEntityByName()`. `world.getEntitiesByType(Blob)` returns all living entities of a class and its subclasses.

## Lifecycle

1. **Construction and `init(x, y, settings)`** when the entity is spawned.
2. **`ready()`**, only for the entities of a level, once all of them have been spawned.
3. **`update()`**, once per frame, called by the world while the entity is alive.
4. **`check(other)`** and **`collideWith(other, axis)`** after all updates of a frame, while the entity overlaps others (see below).
5. **`kill()`** removes the entity. It stops being drawn, updated and checked at once and is taken out of `world.entities` at the end of the current world update. `receiveDamage(amount, from)` subtracts from `health` and calls `kill()` when nothing is left.

`remove()` is different from `kill()`: it only takes the sprite out of the visible world. The entity is still updated, and it becomes visible again as soon as it moves to another map position. When a level is cleared or the scene shuts down, all entities are removed without a call to `kill()`.

## Pooling

Games with many short-lived entities, such as bullets, sparks or debris, can reuse instances instead of creating new ones. `enableEntityPool(Spark)` keeps killed `Spark` instances in a pool; the next `spawnEntity(Spark, ...)` takes one from there and calls `reset(x, y, settings)` instead of `init()`.

`reset()` sets the new position, clears `pos.z`, the velocity and the acceleration, copies the settings, makes the sprite opaque again and puts the entity back into the visible world. All other state keeps the value it had when the entity was killed, so override `reset()` to restore what your entity needs:

```ts
class Spark extends Entity {
	override size = { x: 4, y: 4 };
	override gravityFactor = 0;
	override animSheet = new AnimationSheet('spark', 8, 8);
	private readonly life = new Timer();

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('glow', 0.05, [0, 1, 2, 3]);
		this.life.set(0.4);
	}

	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.currentAnim = this.anims.glow.rewind();
		this.life.set(0.4);
	}

	override update(): void {
		if (this.life.delta() >= 0) { this.kill(); return; }
		super.update();
	}
}
enableEntityPool(Spark);
```

The pool belongs to exactly the class it was enabled for; subclasses need their own call. A pooled entity keeps its `id`. The bullets of [Wisp Storm](../../../danmaku.html) are pooled; it spawns hundreds per second.

## Physics

`super.update()` moves the entity in four steps: it applies gravity, acceleration and friction to the velocity, moves the box on the map through the collision map, moves it vertically and keeps it between floor and ceiling. The properties involved, with their units:

| Property | Default | Meaning |
| --- | --- | --- |
| `vel.x`, `vel.y` | 0 | Speed on the map, in pixels per second. |
| `vel.z` | 0 | Vertical speed in world units **per 1/60 second**; positive is up. See below. |
| `accel` | 0, 0, 0 | Change of `vel` per second, per axis. |
| `friction.x`, `friction.y` | 0, 0 | Deceleration in pixels per second squared, applied to an axis only while its acceleration is 0. |
| `maxVel` | 10000 each | Speed limit per axis, in the units of `vel`. |
| `gravityFactor` | 1 | Factor for `world.gravity`. 0 lets the entity float, negative values make it rise. |
| `bounciness` | 0 | Part of the speed kept when bouncing off walls, floor, ceiling or other entities. |
| `minBounceVelocity` | 40 | Below this speed (in the units of `vel`) the entity stops instead of bouncing. |
| `stepHeight` | 8 | The highest step, in world units, the entity can walk up. |
| `height` | 0 | Height of the body in world units; used for ceilings and for overlaps with other entities. 0 ignores it. |
| `standing` | | Set by `update()`: true while the entity rests on the floor. |

### The vertical speed

The vertical speed keeps the unit of the original engine, which moved entities by `vel.z` every frame at 60 frames per second. The plugin scales the movement by the frame time, so it is frame rate independent, but the unit stayed: `vel.z = 5` means 5 world units per 1/60 second, which is 300 units per second. `world.gravity` is in the same unit per second: a gravity of 4 changes the fall speed by 4 units per 1/60 second every second, that is 240 units per second squared. To move up at S units per second, set `vel.z = S / 60`.

A jump is an upward speed while the entity stands on the floor:

```ts
class Hopper extends Entity {
	override update(): void {
		if (this.standing && this.wantsToJump()) {
			this.vel.z = 5; // 300 world units per second
		}
		super.update();
	}

	private wantsToJump(): boolean {
		return Math.random() < 0.01;
	}
}
```

With `world.gravity = 4` that jump reaches a height of about 190 world units, almost three times the height of a regular room with 64 pixel tiles, so real games use smaller jump speeds or a stronger gravity. The [Wisp Climb](../../../platform.html) example shows a complete set of tuned platformer values.

### Moving over the map

The horizontal movement is traced through the world's collision map. The box stops at solid tiles separately on each axis, so it slides along walls, and long movements are split into steps of at most one tile, so fast entities do not tunnel through walls. In levels with heights, tiles whose floor is more than `stepHeight` above the entity block it like walls, and so do tiles whose ceiling leaves less room than the entity's `height`. After the trace, `handleMovementTrace(res)` applies the result: it moves the entity and, on each axis that hit something, either bounces or stops. Override it to react to walls, for example to destroy a projectile:

```ts
class Bolt extends Entity {
	override gravityFactor = 0;

	override handleMovementTrace(res: TraceResult): void {
		super.handleMovementTrace(res);
		if (res.collision.x || res.collision.y || res.collision.slope) {
			this.kill();
		}
	}
}
```

The trace result object is reused for every trace, so copy values out of it instead of keeping a reference.

After the horizontal move the entity moves by its vertical speed and is kept on the floor below its centre: the floor height of the height map, or 0 in a flat level. An entity that stands on the floor stays on it when the floor drops by no more than `stepHeight` (plus the slope of stairs or a ramp it moves over), so entities walk down stairs and ride lowered floors instead of falling. Ceilings stop entities with a `height` greater than 0.

### Collisions with other entities

Entities interact through three properties. `type` is the group an entity belongs to and `checkAgainst` the groups it wants to know about; both take `Entity.TYPE` values (`NONE`, `A`, `B`, `BOTH`), whose meaning is up to the game (for example A for the player's side and B for enemies). While two entities overlap, `check(other)` is called on every entity whose `checkAgainst` includes the `type` of the other, once per frame:

```ts
class Coin extends Entity {
	override checkAgainst: number = Entity.TYPE.A;

	override check(other: Entity): void {
		other.receiveDamage(-1, this); // heal the player by one point
		this.kill();
	}
}
```

`collides` decides whether two overlapping entities are pushed apart, with an `Entity.COLLIDES` value:

- `NEVER` (the default): never pushed apart.
- `LITE`: collides only with `ACTIVE` and `FIXED` entities, and is always the one that is moved.
- `PASSIVE`: collides only with `ACTIVE` and `FIXED` entities; passive and lite entities may overlap each other.
- `ACTIVE`: collides with every entity that is not `NEVER`. When it meets a passive or another active entity, both move by half the overlap.
- `FIXED`: is not moved when it collides with a non-fixed entity; only the other one is pushed. Use it for doors and moving platforms.

After two entities were pushed apart, both get `collideWith(other, axis)`, with the map axis of the collision. All pushes are traced through the collision map, so nobody is pushed into a wall. Boxes that only share an edge do not overlap. If both entities have a `height`, they also have to overlap vertically, which lets a jumping player pass over a low enemy.

The world finds overlapping pairs with a spatial hash of `world.cellSize` pixels (64 by default). Entities with `type` and `checkAgainst` of `NONE` and `collides` of `NEVER` are left out of it entirely, so decoration is free.

### Queries

`entity.distanceTo(other)` and `entity.angleTo(other)` measure between the centres of the two boxes on the map. `entity.canSee(other)` traces a line through the collision map between the two centres and returns false if a wall or a diagonal wall is in the way; in levels with heights the line runs a quarter tile above the higher of the two entities, so high floors block the view as well. `entity.touches(other)` tests for an overlap. The stalker of [Wisp Hollow](../../../maze.html) hunts by line of sight with `canSee()`.

## Sprites

The sprite of an entity is a `Tile`, a quad showing one frame of `animSheet`, available as `entity.tile` after `init()`. It is centred on the collision box and stands with its lower edge at `pos.z`. Its size in world units is the frame size in pixels times `scale` (0.25 by default), so a 64 pixel frame with a scale of 0.5 is 32 units tall. An entity without `animSheet` is invisible.

### Grid sheets

`new AnimationSheet(key, width, height)` cuts a Phaser texture into frames of `width` by `height` pixels, numbered from 0, row by row from the top left. `addAnim(name, frameTime, sequence, stop)` creates an `Animation` that shows the frames of `sequence` for `frameTime` seconds each and loops, or stops on its last frame if `stop` is true. The first animation added becomes `currentAnim`; switch by assigning another one:

```ts
class Walker extends Entity {
	override animSheet = new AnimationSheet('walker', 32, 48);

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.addAnim('walk', 0.12, [1, 2, 3, 4]);
		this.addAnim('die', 0.1, [5, 6, 7], true);
	}

	override update(): void {
		const moving = this.vel.x !== 0 || this.vel.y !== 0;
		this.currentAnim = moving ? this.anims.walk : this.anims.idle;
		super.update();
	}
}
```

Every animation runs on its own timer from the moment it is created, whether it is the current one or not. When you switch to an animation that has to start at its first frame, such as the play-once `die` above, assign `this.anims.die.rewind()`; otherwise it may already be at its end. The [Time](./time.md#animations) chapter has an example.

All instances that share an `AnimationSheet` object share its image lookup, so you can also create the sheet once at module level and assign it in the class: `override animSheet = blobSheet;`.

### Atlas frames

`AnimationSheet.atlas(key, frameNames)` uses the frames of a Phaser texture atlas or sprite sheet instead of a grid: a texture loaded with `this.load.atlas()`, `this.load.spritesheet()`, `this.load.multiatlas()` (only frames on its first image can be used) or frames added by hand. `frameNames` lists the frames to use, and their order defines the frame numbers for `addAnim()`; without it all frames of the texture are used in the order Phaser lists them. Frames may have different sizes and may be trimmed; the sprite size is taken from the untrimmed size of the first frame, and trimmed frames keep their position within it. Rotated frames are not supported, so export atlases without rotation.

```ts
class Knight extends Entity {
	override animSheet = AnimationSheet.atlas('knight', ['idle', 'walk-1', 'walk-2', 'walk-3']);

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('walk', 0.15, [1, 2, 3, 2]);
	}
}
```

### Phaser animations

Animations made with Phaser's Animation Manager can be used directly, so sprites and entities share their animation data. Create the animation in the scene as usual, then add it to the entity with `addAnimFromPhaser(name, key)`; an entity without an `animSheet` gets one for the animation's texture:

```ts
// In the scene's create():
this.anims.create({
	key: 'knight-walk',
	frames: this.anims.generateFrameNames('knight', { prefix: 'walk-', start: 1, end: 3 }),
	frameRate: 8,
	repeat: -1
});

class AnimatedKnight extends Entity {
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnimFromPhaser('walk', 'knight-walk');
	}
}
```

The frames, the frame rate, `yoyo` and looping are taken over: an animation with `repeat: -1` loops, any other plays once and stops on its last frame. Per-frame durations, delays and finite repeat counts are not supported, and all frames have to come from one texture. [Wisp Tale](../../../jrpg.html) animates its characters this way.

### Facing and mirroring

`entity.flipX = true` mirrors the sprite horizontally, for characters whose frames face one way. By default every sprite is a billboard that turns to face the camera (`rotateToView`). For an object that has a fixed orientation in the world, such as a door, a sign, a playing card or a track arch, set `rotateToView = false` and rotate the quad yourself. The rotation is `[around x, around y (vertical), around z]` in GL space; an unrotated upright quad spans the map's x axis, and a quarter turn around the vertical axis makes it span the map's y axis:

```ts
class Gate extends Entity {
	override rotateToView = false;
	override collides: number = Entity.COLLIDES.FIXED;
	override animSheet = new AnimationSheet('gate', 64, 64);

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('closed', 1, [0]);
		// Span the map's y axis
		this.tile!.quad.setRotation(0, Math.PI / 2, 0);
		this.updateQuad();
	}
}
```

The doors of [Wisp Hunt](../../../fps.html) and [Wisp Crypt](../../../crawler.html) and the cards of [Wisp Gambit](../../../cards.html), which lie flat on the table, are non-billboard entities.

### Light on sprites

With a light map in the level, `dynamicLight` (on by default) tints the sprite with the light of the map tile its centre is on, so sprites darken in dark corridors. Override `setLight(color)` to change or ignore that tint. An entity can also carry a dynamic point light through its `light` property, see [Lighting, sky and fog](./lighting.md#dynamic-point-lights).

### Drawing order

Entities with a `zIndex` of 0 are drawn sector by sector along with the world. Entities with any other `zIndex` are drawn afterwards, sorted by ascending `zIndex`, which is what translucent effects such as smoke, water or glows need.

## Custom drawing with quads

Override `draw(renderer)` to draw more than one sprite: a shadow, a beam, a health bar in the world or a small object made of several quads. Push any number of `Quad` objects with `renderer.pushQuad()` and call `super.draw(renderer)` if the entity's own sprite should be drawn too. Create the quads once and reuse them, since `draw()` runs every frame.

Two details differ from entity sprites. First, a quad is positioned in GL space, `[map x, up, map y]`, where the base floor is half a tile below 0, so a height above the base floor `h` is `h - world.tilesize / 2`. Second, a new quad maps its texture with the top row of the image at its lower edge, the layout the HUD needs; for a quad standing in the world call `quad.setUV(0, 1, 1, 0)` to show the image upright. A quad without a texture is drawn in its color only.

```ts
class Hovercraft extends Entity {
	override animSheet = new AnimationSheet('craft', 64, 64);
	private readonly shadow = new Quad(24, 12);

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		// An untextured, translucent black quad, lying flat
		this.shadow.setColor({ r: 0, g: 0, b: 0 });
		this.shadow.setAlpha(0.4);
		this.shadow.setRotation(-Math.PI / 2, 0, 0);
	}

	override draw(renderer: Renderer): void {
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;
		const floor = this.world.getFloorHeight(cx, cy);
		// GL space: the base floor is half a tile below 0; lift it a little above the floor
		this.shadow.setPosition(cx, floor - this.world.tilesize / 2 + 0.5, cy);
		renderer.pushQuad(this.shadow);
		super.draw(renderer);
	}
}
```

`draw()` is only called while the sector the entity is registered in is visible. Entities are moved between sectors when their sprite is synced after a move, which needs a `tile`, so an entity without `animSheet` that draws only custom quads should call `this.world.culledSectors?.moveEntity(this)` after it moved. The race shadow in [Wisp Circuit](../../../race.html), the reflecting lasers of [Wisp Run](../../../shmup.html) and the crates of [Wisp Crates](../../../puzzle.html) are custom `draw()` implementations.

Ramp-like shapes can be drawn with `quad.setCornerLift()`, which moves the four corners of a quad up or down individually.
