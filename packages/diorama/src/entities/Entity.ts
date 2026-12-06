import { EventEmitter } from 'eventemitter3';
import type * as Phaser from 'phaser';
import { Animation } from '../animations/Animation.js';
import type { AnimationSheet } from '../animations/AnimationSheet.js';
import { limit } from '../math/Utils.js';
import type { Color } from '../renderer/Quad.js';
import type { Renderer } from '../renderer/Renderer.js';
import type { TraceResult } from '../world/CollisionMap.js';
import type { SectorEntity } from '../world/CulledSectors.js';
import { Tile } from '../world/Tile.js';
import type { World } from '../world/World.js';
import { EntityEvents } from './events.js';

/**
 * Settings passed to `world.spawnEntity()` or stored with an entity in level data.
 * Every key is copied onto the entity as a property by `Entity.init()` and
 * `Entity.reset()`, so settings can override any property (`name`, `health`, ...).
 *
 * @since 1.0.0
 */
export type EntitySettings = Record<string, unknown>;

/**
 * The constructor of Entity or of a subclass of it, as accepted by
 * `world.spawnEntity()` and `enableEntityPool()`.
 *
 * @since 1.0.0
 */
export interface EntityClass<T extends Entity = Entity> {
	/** Creates the entity for the given World; `init()` is called separately. */
	new (world: World): T;
	/**
	 * Present if pooling is enabled for this class, see `enableEntityPool()`. Holds the
	 * killed instances that are waiting to be reused.
	 */
	pool?: Entity[];
}

/**
 * The id the next constructed entity gets. Counts up from 1 and is shared by all
 * worlds.
 *
 * @since 1.0.0
 * @internal
 */
let nextEntityId = 1;

/**
 * @classdesc
 * Base class for everything that lives in the 3D world.
 *
 * Game logic is 2D: `pos.x/y` is the position on the
 * map and `size` the collision box. On top of that each entity has a `z`
 * property for `pos`, `vel` and `accel` that determines its vertical position
 * and speed in the world. An entity is drawn as a (billboard) quad.
 *
 * Entities are created through `world.spawnEntity()`, which constructs the
 * entity and then calls `init(x, y, settings)`. Set up animations in `init()`.
 *
 * ```ts
 * class Blob extends Entity {
 *     override size = { x: 16, y: 16 };
 *     override animSheet = new AnimationSheet('blob', 64, 64);
 *
 *     override init(x: number, y: number, settings?: EntitySettings): void {
 *         super.init(x, y, settings);
 *         this.addAnim('idle', 0.2, [0, 1, 2, 1]);
 *     }
 * }
 * ```
 *
 * Entities are event emitters with the same API as Phaser's (`on`, `once`, `off`,
 * `emit`), see `EntityEvents` for what they emit. The `set...()` methods are chainable
 * shorthands for the physics properties, in the style of Arcade Physics bodies.
 *
 * @since 1.0.0
 */
export class Entity extends EventEmitter implements SectorEntity {
	/**
	 * The groups an entity can belong to (`type`) and check against (`checkAgainst`).
	 * The values are bit flags: `BOTH` is `A | B`. Which group means what (e.g. A =
	 * friendly, B = enemy) is up to the game.
	 *
	 * @since 1.0.0
	 */
	static readonly TYPE = { NONE: 0, A: 1, B: 2, BOTH: 3 } as const;
	/**
	 * The modes for the `collides` property, which decide how the World pushes two
	 * overlapping entities apart. Two entities are separated only if neither is `NEVER`
	 * and at least one is `ACTIVE` or `FIXED`; so `LITE` and `PASSIVE` entities do not
	 * collide among each other. In a collision with a `FIXED` entity only the other entity
	 * is moved, and a `LITE` entity is the one that is moved by whatever it collides
	 * with; otherwise both are moved by half the overlap.
	 *
	 * @since 1.0.0
	 */
	static readonly COLLIDES = { NEVER: 0, LITE: 1, PASSIVE: 2, ACTIVE: 4, FIXED: 8 } as const;

	/**
	 * Unique number of this entity, assigned at construction (counting up from 1). A
	 * pooled entity keeps its id when it is reused.
	 *
	 * @since 1.0.0
	 */
	readonly id = nextEntityId++;
	/**
	 * Optional name, usually set through the settings. If it is set when the entity is
	 * spawned, the entity can be looked up with `world.getEntityByName()`.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	name: string | null = null;
	/**
	 * The settings object last passed to `init()` or `reset()`; an empty object if none
	 * was passed.
	 *
	 * @since 1.0.0
	 */
	settings: EntitySettings = {};

	/**
	 * Size of the collision box on the map, in pixels. Default 16 x 16.
	 *
	 * @since 1.0.0
	 */
	size = { x: 16, y: 16 };
	/**
	 * Position of the entity. `x`/`y` is the map position of the top left corner of the
	 * collision box, in pixels; `z` is the height of the entity's bottom edge above the
	 * base floor, in world units.
	 *
	 * @since 1.0.0
	 */
	pos = { x: 0, y: 0, z: 0 };
	/**
	 * The map position (`pos.x`/`pos.y`) at the start of the last `update()`. The World
	 * uses it to find the axis on which two entities collided.
	 *
	 * @since 1.0.0
	 */
	last = { x: 0, y: 0 };
	/**
	 * Velocity. `x`/`y` are in pixels per second on the map. `z` is the vertical speed
	 * in world units per 1/60 second (a per frame unit at 60 fps);
	 * positive is up.
	 *
	 * @since 1.0.0
	 */
	vel = { x: 0, y: 0, z: 0 };
	/**
	 * Acceleration: the change of `vel` per second, per axis. On `x` and `y` friction is
	 * only applied while the acceleration of that axis is 0.
	 *
	 * @since 1.0.0
	 */
	accel = { x: 0, y: 0, z: 0 };
	/**
	 * Deceleration on the map axes, in pixels per second squared: how fast `vel.x` and
	 * `vel.y` go back to 0 while the entity does not accelerate on that axis.
	 *
	 * @since 1.0.0
	 */
	friction = { x: 0, y: 0 };
	/**
	 * Maximum speed per axis, in the units of `vel`. The velocity is limited to the
	 * range from `-maxVel` to `maxVel` on each axis. Default 10000 on all axes.
	 *
	 * @since 1.0.0
	 */
	maxVel = { x: 10000, y: 10000, z: 10000 };

	/**
	 * Drawing order. Entities with a zIndex of 0 are drawn first, sector by sector. All
	 * others are drawn after them, sorted by ascending zIndex. This is typically used
	 * for semi-transparent objects, such as water or effects.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	zIndex = 0;
	/**
	 * Height of the entity's body in world units, used for ceiling collisions and for
	 * entity vs. entity overlap on the z axis. 0 = ignore.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	height = 0;
	/**
	 * How high a step (floor height difference), in world units, the entity can walk
	 * up. Higher floors block its movement like walls. Only relevant in levels with a
	 * height map.
	 *
	 * @default 8
	 * @since 1.0.0
	 */
	stepHeight = 8;
	/**
	 * True while the entity rests on the floor. Set by `update()`.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	standing = false;
	/**
	 * A dynamic point light carried by the entity: color components (may
	 * exceed 1), radius in world units and an optional height offset above
	 * `pos.z` (default: the sprite's center). The light is centered on the collision
	 * box. null = the entity emits no light.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	light: { r: number; g: number; b: number; radius: number; z?: number } | null = null;
	/**
	 * Factor for the gravity of the world (`world.gravity`) on this entity. 0 lets it
	 * float; a negative value makes it rise.
	 *
	 * @default 1
	 * @since 1.0.0
	 */
	gravityFactor = 1;
	/**
	 * The part of its speed the entity keeps when it bounces off a wall, the floor, the
	 * ceiling or, as the moved entity, another entity: 0 = it stops, 1 = it bounces
	 * back at full speed.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	bounciness = 0;
	/**
	 * The entity only bounces off walls and the floor if its speed on that axis (in the
	 * units of `vel`) is greater than this; otherwise the velocity is set to 0.
	 *
	 * @default 40
	 * @since 1.0.0
	 */
	minBounceVelocity = 40;
	/**
	 * Health points. `receiveDamage()` subtracts from it and kills the entity when it
	 * reaches 0 or less.
	 *
	 * @default 10
	 * @since 1.0.0
	 */
	health = 10;

	/**
	 * The group(s) this entity belongs to, an `Entity.TYPE` value. Other entities whose
	 * `checkAgainst` includes this type get their `check()` called on overlap.
	 * Default `Entity.TYPE.NONE`.
	 *
	 * @since 1.0.0
	 */
	type: number = Entity.TYPE.NONE;
	/**
	 * The group(s) this entity wants to be notified about, an `Entity.TYPE` value:
	 * `check()` is called while it overlaps an entity of such a type.
	 * Default `Entity.TYPE.NONE`.
	 *
	 * @since 1.0.0
	 */
	checkAgainst: number = Entity.TYPE.NONE;
	/**
	 * How this entity collides with other entities, an `Entity.COLLIDES` value. This
	 * does not affect collisions with the map. Default `Entity.COLLIDES.NEVER`.
	 *
	 * @since 1.0.0
	 */
	collides: number = Entity.COLLIDES.NEVER;

	/**
	 * The sprite sheet of the entity. It has to be set before `init()` runs (as a class
	 * field or through the settings), because `init()` creates `tile` from it. null =
	 * the entity is invisible and cannot have animations.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	animSheet: AnimationSheet | null = null;
	/**
	 * All animations of the entity by name, as added with `addAnim()`.
	 *
	 * @since 1.0.0
	 */
	anims: Record<string, Animation> = {};
	/**
	 * The animation that is playing: `update()` advances it and the entity shows its
	 * current frame. The first animation added with `addAnim()` becomes the current
	 * one; assign another one from `anims` to switch. While it is null the sprite is
	 * not positioned.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	currentAnim: Animation | null = null;

	/**
	 * The quad this entity is drawn with; created from `animSheet` by `init()`. null if
	 * the entity has no `animSheet`.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	tile: Tile | null = null;
	/**
	 * World units per sprite pixel. Has to be set before `init()` runs, which sizes the
	 * sprite with it.
	 *
	 * @default 0.25
	 * @since 1.0.0
	 */
	scale = 0.25;
	/**
	 * Tint the entity with the color of the light map tile it stands on. The tint is
	 * updated whenever the center of the entity enters another tile of the light map.
	 *
	 * @default true
	 * @since 1.0.0
	 */
	dynamicLight = true;
	/**
	 * Always face the camera (billboard): the sprite is rotated around the vertical
	 * axis to the yaw of the camera. Set to false to control `tile.quad.rotation`
	 * yourself.
	 *
	 * @default true
	 * @since 1.0.0
	 */
	rotateToView = true;
	/**
	 * Mirrors the sprite horizontally, e.g. to let a character face left with frames
	 * that are drawn facing right.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	flipX = false;

	/**
	 * True once the entity has been removed from the world with `kill()`. The World
	 * sets it; killed entities are no longer updated or checked and are dropped from
	 * `world.entities` at the end of the update.
	 *
	 * @default false
	 * @since 1.0.0
	 * @internal
	 */
	_killed = false;

	/**
	 * Tile x position on the light map the current tint was taken from; -1 = none yet.
	 *
	 * @default -1
	 * @since 1.0.0
	 * @internal
	 */
	__tilePosX = -1;
	/**
	 * Tile y position on the light map the current tint was taken from; -1 = none yet.
	 *
	 * @default -1
	 * @since 1.0.0
	 * @internal
	 */
	__tilePosY = -1;
	/**
	 * X index of the sector the entity is registered in, or null if it is in none.
	 * Managed by CulledSectors.
	 *
	 * @default null
	 * @since 1.0.0
	 * @internal
	 */
	__sectorX: number | null = null;
	/**
	 * Y index of the sector the entity is registered in, or null if it is in none.
	 * Managed by CulledSectors.
	 *
	 * @default null
	 * @since 1.0.0
	 * @internal
	 */
	__sectorY: number | null = null;
	/**
	 * Index of the entity in the entity list of its sector; -1 if it is in none.
	 * Managed by CulledSectors.
	 *
	 * @default -1
	 * @since 1.0.0
	 * @internal
	 */
	__sectorIndex = -1;
	/**
	 * Used by the world's broad phase to check each pair only once: the `id` of the
	 * entity that last checked this one.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	__checkedBy = 0;
	/**
	 * False until the first `update()` has run, so the entity settling on the floor
	 * when it appears is not reported as a landing.
	 *
	 * @default false
	 * @since 1.1.0
	 * @internal
	 */
	__landReady = false;
	/**
	 * True once `tween()` was used, so `kill()` knows it has tweens to stop.
	 *
	 * @default false
	 * @since 1.1.0
	 * @internal
	 */
	__tweened = false;

	/**
	 * @param world - The World this entity lives in. Do not construct entities yourself;
	 * use `world.spawnEntity()`, which also calls `init()`.
	 */
	constructor(public world: World) {
		super();
	}

	/**
	 * Called once after construction. Override to set up animations etc. and call
	 * `super.init()` first: it sets the position, stores the settings and copies them
	 * onto the entity, creates `tile` from `animSheet` (loading the image of the sheet
	 * on first use) and registers the entity with the visible world.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 *
	 * @throws If the texture of `animSheet` is not loaded.
	 */
	init(x: number, y: number, settings?: EntitySettings): void {
		this.pos.x = x;
		this.pos.y = y;
		if (settings) {
			this.settings = settings;
			Object.assign(this, settings);
		}

		if (this.animSheet) {
			this.createTile(this.animSheet);
			this.updateQuad();
		}

		this.world.culledSectors?.moveEntity(this);
	}

	/**
	 * Creates `tile`, the quad the entity is drawn with, from a sheet. The sheet's image
	 * (and, for an atlas sheet, its frames) are resolved through the plugin on first use.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param sheet - The sheet to take the image and the frame size from.
	 */
	private createTile(sheet: AnimationSheet): void {
		const system = this.world.system;
		sheet.image ??= system.image(sheet.key);
		if (sheet.isAtlas && !sheet.frames) { system.resolveSheet(sheet); }
		this.tile = new Tile(sheet.image, 0, sheet.width, sheet.height, this.scale);
		if (sheet.frames) { this.tile.setFrames(sheet.frames); }
	}

	/**
	 * Called instead of `init()` when a pooled entity is reused, see
	 * `enableEntityPool()`. Sets the new position, clears `pos.z`, velocity and
	 * acceleration, applies the settings, makes the sprite opaque again and puts the
	 * entity back into the visible world. Other state, such as `health` or
	 * `currentAnim`, keeps the value it had when the entity was killed: override this
	 * method to restore it (or pass it in the settings) and call `super.reset()`.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	reset(x: number, y: number, settings?: EntitySettings): void {
		this.pos.x = x;
		this.pos.y = y;
		this.pos.z = 0;
		this.last.x = x;
		this.last.y = y;
		this.vel.x = this.vel.y = this.vel.z = 0;
		this.accel.x = this.accel.y = this.accel.z = 0;
		this._killed = false;
		this.__landReady = false;
		this.standing = false;
		this.__tilePosX = this.__tilePosY = -1;
		if (settings) {
			this.settings = settings;
			Object.assign(this, settings);
		}
		this.tile?.quad.setAlpha(1);
		this.world.culledSectors?.moveEntity(this);
		this.updateQuad();
	}

	/**
	 * Called for all entities once a level has been loaded completely, so other
	 * entities of the level can be looked up here. Does nothing by default; override
	 * it as needed. It is not called for entities that are spawned later.
	 *
	 * @since 1.0.0
	 */
	ready(): void {}

	/**
	 * Creates an animation on the entity's `animSheet` and stores it in `anims`. The
	 * first animation added also becomes the `currentAnim`.
	 *
	 * @since 1.0.0
	 *
	 * @param name - Key of the animation in `anims`; an existing one is replaced.
	 * @param frameTime - Duration of each frame, in seconds.
	 * @param sequence - The frame numbers on the sheet to play, in order (0 based).
	 * @param stop - If true the animation stops at its last frame instead of looping.
	 * Default false.
	 *
	 * @returns The new Animation.
	 *
	 * @throws If the entity has no `animSheet`.
	 */
	addAnim(name: string, frameTime: number, sequence: readonly number[], stop = false): Animation {
		if (!this.animSheet) {
			throw new Error(`No animSheet to add the animation ${name} to.`);
		}
		const a = new Animation(this.animSheet, frameTime, sequence, stop);
		this.anims[name] = a;
		this.currentAnim ??= a;
		return a;
	}

	/**
	 * Adds an animation that was created with Phaser's Animation Manager
	 * (`this.anims.create()`, `this.anims.createFromAseprite()`, an animation JSON
	 * file...), so that sprites and entities can share their animation data.
	 *
	 * The frames, the frame rate, `yoyo` and whether it loops (`repeat: -1`) are taken
	 * from the Phaser animation; an animation that does not loop forever plays once and
	 * stops on its last frame. Per-frame durations, delays and finite repeat counts are
	 * not supported. All frames have to come from one texture.
	 *
	 * An entity without an `animSheet` gets one for the animation's texture. With an
	 * `animSheet` set, it has to be an atlas sheet of the same texture.
	 *
	 * ```ts
	 * // In the scene: this.anims.create({ key: 'knight-walk', frames: 'knight', frameRate: 10, repeat: -1 });
	 * override init(x: number, y: number, settings?: EntitySettings): void {
	 *     super.init(x, y, settings);
	 *     this.addAnimFromPhaser('walk', 'knight-walk');
	 * }
	 * ```
	 *
	 * @since 1.0.0
	 *
	 * @param name - Name of the animation on this entity, the key in `anims`.
	 * @param key - Key of the Phaser animation. Default: `name`.
	 *
	 * @returns The new animation. It becomes `currentAnim` if the entity had none.
	 *
	 * @throws If the Phaser animation does not exist, uses several textures, or does not
	 * match the entity's `animSheet`.
	 */
	addAnimFromPhaser(name: string, key: string = name): Animation {
		const def = this.world.system.animation(key);
		let sheet = this.animSheet;
		if (!sheet) {
			sheet = this.animSheet = def.sheet;
		}
		else if (sheet.key !== def.sheet.key || !sheet.isAtlas) {
			throw new Error(
				`Diorama: the Phaser animation "${key}" (texture "${def.sheet.key}") does not match the entity's ` +
				`animSheet; use AnimationSheet.atlas("${def.sheet.key}") or no animSheet`
			);
		}
		if (!this.tile) {
			this.createTile(sheet);
		}

		// Frame numbers are those of the entity's own sheet, which may list fewer frames
		const sequence = sheet === def.sheet ? def.sequence : def.frameNames.map(n => {
			const i = sheet.frameIndex(n);
			if (i < 0) { throw new Error(`Diorama: frame "${n}" of the Phaser animation "${key}" is not on the animSheet`); }
			return i;
		});
		const a = new Animation(sheet, def.frameTime, sequence, def.stop);
		this.anims[name] = a;
		this.currentAnim ??= a;
		this.updateQuad();
		return a;
	}

	/**
	 * Plays an animation, like `Sprite.play()`: switches `currentAnim` to it and starts
	 * it from its first frame. `key` is looked up in `anims` first; if there is no such
	 * animation, it is taken from Phaser's Animation Manager with `addAnimFromPhaser()`
	 * and stored in `anims` under the same key.
	 *
	 * ```ts
	 * this.play(this.standing ? 'walk' : 'jump', true);
	 * ```
	 *
	 * @since 1.1.0
	 *
	 * @param key - Key of the animation in `anims`, or of a Phaser animation.
	 * @param ignoreIfPlaying - If true and the animation is already the current one, it
	 * keeps playing instead of restarting. Default false.
	 *
	 * @returns This entity.
	 *
	 * @throws If there is neither an animation in `anims` nor a Phaser animation with
	 * that key (see `addAnimFromPhaser()` for more cases).
	 */
	play(key: string, ignoreIfPlaying = false): this {
		const anim = this.anims[key] ?? this.addAnimFromPhaser(key);
		if (ignoreIfPlaying && this.currentAnim === anim) { return this; }
		this.currentAnim = anim.rewind();
		this.updateQuad();
		return this;
	}

	/**
	 * Tweens the position of the entity with Phaser's TweenManager: the tween targets
	 * `pos`, so the properties to tween are `x`, `y` and `z`. The sprite follows on every
	 * step. Tweens started here are stopped when the entity is killed.
	 *
	 * The physics keep running during the tween: give an entity that is tweened on `z`
	 * a `gravityFactor` of 0, and keep in mind that tweening `x`/`y` moves it through
	 * walls.
	 *
	 * ```ts
	 * door.tween({ z: 64, duration: 800, ease: 'Sine.easeInOut', yoyo: true });
	 * ```
	 *
	 * @since 1.1.0
	 *
	 * @param config - A Phaser tween config without `targets`. Its own `onUpdate` is
	 * still called.
	 *
	 * @returns The Phaser tween.
	 */
	tween(config: Omit<Phaser.Types.Tweens.TweenBuilderConfig, 'targets'>): Phaser.Tweens.Tween {
		const onUpdate = config.onUpdate;
		this.__tweened = true;
		return this.world.system.scene.tweens.add({
			...config,
			targets: this.pos,
			onUpdate: (...args: Parameters<Phaser.Types.Tweens.TweenOnUpdateCallback>) => {
				this.updateQuad();
				onUpdate?.apply(config.callbackScope ?? args[0], args);
			}
		});
	}

	/**
	 * Sets the position. Unlike changing `pos` directly, this also moves the sprite
	 * right away.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Map x of the collision box, in pixels.
	 * @param y - Map y of the collision box, in pixels.
	 * @param z - Optional. Height, in world units. Default: unchanged.
	 *
	 * @returns This entity.
	 */
	setPosition(x: number, y: number, z = this.pos.z): this {
		this.pos.x = x;
		this.pos.y = y;
		this.pos.z = z;
		this.updateQuad();
		return this;
	}

	/**
	 * Sets `vel`. As with Arcade Physics, `y` defaults to `x`.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Map x speed, in pixels per second.
	 * @param y - Optional. Map y speed, in pixels per second. Default: `x`.
	 * @param z - Optional. Vertical speed, in world units per 1/60 second. Default: unchanged.
	 *
	 * @returns This entity.
	 */
	setVelocity(x: number, y = x, z = this.vel.z): this {
		this.vel.x = x;
		this.vel.y = y;
		this.vel.z = z;
		return this;
	}

	/**
	 * Sets `vel.x`.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Map x speed, in pixels per second.
	 *
	 * @returns This entity.
	 */
	setVelocityX(x: number): this {
		this.vel.x = x;
		return this;
	}

	/**
	 * Sets `vel.y`.
	 *
	 * @since 1.1.0
	 *
	 * @param y - Map y speed, in pixels per second.
	 *
	 * @returns This entity.
	 */
	setVelocityY(y: number): this {
		this.vel.y = y;
		return this;
	}

	/**
	 * Sets `vel.z`: positive is up, e.g. a jump.
	 *
	 * @since 1.1.0
	 *
	 * @param z - Vertical speed, in world units per 1/60 second.
	 *
	 * @returns This entity.
	 */
	setVelocityZ(z: number): this {
		this.vel.z = z;
		return this;
	}

	/**
	 * Sets `accel`. As with Arcade Physics, `y` defaults to `x`.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Map x acceleration, per second.
	 * @param y - Optional. Map y acceleration, per second. Default: `x`.
	 * @param z - Optional. Vertical acceleration, per second. Default: unchanged.
	 *
	 * @returns This entity.
	 */
	setAcceleration(x: number, y = x, z = this.accel.z): this {
		this.accel.x = x;
		this.accel.y = y;
		this.accel.z = z;
		return this;
	}

	/**
	 * Sets `accel.x`.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Map x acceleration, per second.
	 *
	 * @returns This entity.
	 */
	setAccelerationX(x: number): this {
		this.accel.x = x;
		return this;
	}

	/**
	 * Sets `accel.y`.
	 *
	 * @since 1.1.0
	 *
	 * @param y - Map y acceleration, per second.
	 *
	 * @returns This entity.
	 */
	setAccelerationY(y: number): this {
		this.accel.y = y;
		return this;
	}

	/**
	 * Sets `accel.z`.
	 *
	 * @since 1.1.0
	 *
	 * @param z - Vertical acceleration, per second.
	 *
	 * @returns This entity.
	 */
	setAccelerationZ(z: number): this {
		this.accel.z = z;
		return this;
	}

	/**
	 * Sets `maxVel`. As with Arcade Physics, `y` defaults to `x`.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Top map x speed, in pixels per second.
	 * @param y - Optional. Top map y speed, in pixels per second. Default: `x`.
	 * @param z - Optional. Top vertical speed, in world units per 1/60 second. Default: unchanged.
	 *
	 * @returns This entity.
	 */
	setMaxVelocity(x: number, y = x, z = this.maxVel.z): this {
		this.maxVel.x = x;
		this.maxVel.y = y;
		this.maxVel.z = z;
		return this;
	}

	/**
	 * Sets `friction`, the deceleration while not accelerating. As with Arcade Physics,
	 * `y` defaults to `x`.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Map x deceleration, in pixels per second squared.
	 * @param y - Optional. Map y deceleration. Default: `x`.
	 *
	 * @returns This entity.
	 */
	setFriction(x: number, y = x): this {
		this.friction.x = x;
		this.friction.y = y;
		return this;
	}

	/**
	 * The Arcade Physics name of `setFriction()`: Arcade's linear drag is what
	 * `friction` is here.
	 *
	 * @since 1.1.0
	 *
	 * @param x - Map x deceleration, in pixels per second squared.
	 * @param y - Optional. Map y deceleration. Default: `x`.
	 *
	 * @returns This entity.
	 */
	setDrag(x: number, y = x): this {
		return this.setFriction(x, y);
	}

	/**
	 * Sets `bounciness`, for all axes.
	 *
	 * @since 1.1.0
	 *
	 * @param value - 0 = stops on impact, 1 = bounces back at full speed.
	 *
	 * @returns This entity.
	 */
	setBounce(value: number): this {
		this.bounciness = value;
		return this;
	}

	/**
	 * Sets `gravityFactor`.
	 *
	 * @since 1.1.0
	 *
	 * @param factor - Factor for `world.gravity`: 0 = floats, negative = rises.
	 *
	 * @returns This entity.
	 */
	setGravityFactor(factor: number): this {
		this.gravityFactor = factor;
		return this;
	}

	/**
	 * Sets the opacity of the sprite. Does nothing for an entity without `tile`.
	 *
	 * @since 1.1.0
	 *
	 * @param alpha - 0 = invisible, 1 = opaque.
	 *
	 * @returns This entity.
	 */
	setAlpha(alpha: number): this {
		this.tile?.quad.setAlpha(alpha);
		return this;
	}

	/**
	 * Sets `flipX`; the sprite is mirrored on its next `updateQuad()`.
	 *
	 * @since 1.1.0
	 *
	 * @param flip - True to mirror the sprite horizontally.
	 *
	 * @returns This entity.
	 */
	setFlipX(flip: boolean): this {
		this.flipX = flip;
		return this;
	}

	/**
	 * Removes the entity from the game. It stops being drawn, updated and checked
	 * immediately and is taken out of the world's entity list at the end of the current
	 * update. If pooling is enabled for its class the instance is then kept for reuse.
	 * Tweens started with `tween()` are stopped.
	 *
	 * @since 1.0.0
	 */
	kill(): void {
		this.world.removeEntity(this);
		this.remove();
		if (this.__tweened) {
			this.__tweened = false;
			this.world.system.scene?.tweens.killTweensOf(this.pos);
		}
	}

	/**
	 * Removes the entity from the visible world (but not from the game): it is no
	 * longer drawn, but still updated. It becomes visible again the next time it
	 * changes its map position.
	 *
	 * @since 1.0.0
	 */
	remove(): void {
		this.world.culledSectors?.removeEntity(this);
	}

	/**
	 * Subtracts an amount from `health`, emits `EntityEvents.DAMAGE` and kills the
	 * entity if no health is left. Override it to react to damage.
	 *
	 * @since 1.0.0
	 *
	 * @param amount - The damage, in health points.
	 * @param _from - Optional. The entity that caused the damage; passed on to listeners.
	 */
	receiveDamage(amount: number, _from?: Entity): void {
		this.health -= amount;
		this.emit(EntityEvents.DAMAGE, amount, _from);
		if (this.health <= 0) {
			this.kill();
		}
	}

	/**
	 * Checks whether the collision boxes of this entity and another one overlap on the
	 * map. If both entities have a body `height`, they also have to overlap vertically.
	 * Boxes that merely share an edge do not touch.
	 *
	 * @since 1.0.0
	 *
	 * @param other - The entity to test against.
	 *
	 * @returns True if the two entities overlap.
	 */
	touches(other: Entity): boolean {
		// Entities with a body height also have to overlap on the z axis
		if (this.height && other.height && (
			this.pos.z >= other.pos.z + other.height || this.pos.z + this.height <= other.pos.z
		)) {
			return false;
		}
		return !(
			this.pos.x >= other.pos.x + other.size.x ||
			this.pos.x + this.size.x <= other.pos.x ||
			this.pos.y >= other.pos.y + other.size.y ||
			this.pos.y + this.size.y <= other.pos.y
		);
	}

	/**
	 * Returns the distance on the map between the centers of the collision boxes of
	 * this entity and another one. Heights (`pos.z`) are not taken into account.
	 *
	 * @since 1.0.0
	 *
	 * @param other - The entity to measure to.
	 *
	 * @returns The distance in pixels.
	 */
	distanceTo(other: Entity): number {
		const xd = this.pos.x + this.size.x / 2 - (other.pos.x + other.size.x / 2);
		const yd = this.pos.y + this.size.y / 2 - (other.pos.y + other.size.y / 2);
		return Math.sqrt(xd * xd + yd * yd);
	}

	/**
	 * Returns the direction on the map from the center of this entity to the center of
	 * another one.
	 *
	 * @since 1.0.0
	 *
	 * @param other - The entity to point at.
	 *
	 * @returns The angle in radians, from -PI to PI: 0 points towards positive map x,
	 * PI / 2 towards positive map y. A speed vector in that direction is
	 * `(cos(angle), sin(angle))`.
	 */
	angleTo(other: Entity): number {
		return Math.atan2(
			other.pos.y + other.size.y / 2 - (this.pos.y + this.size.y / 2),
			other.pos.x + other.size.x / 2 - (this.pos.x + this.size.x / 2)
		);
	}

	/**
	 * Traces a line to `other` to check if there is a line of sight. The line runs on
	 * the collision map between the centers of the two collision boxes. In levels with
	 * a height map it is traced a quarter of a tile above the higher one of the two
	 * entities, so floors that rise above that height block the view as well.
	 *
	 * @since 1.0.0
	 *
	 * @param other - The entity to look for.
	 *
	 * @returns True if nothing on the collision map blocks the line.
	 */
	canSee(other: Entity): boolean {
		const sx = this.pos.x + this.size.x / 2, sy = this.pos.y + this.size.y / 2;
		const res = this.world.collisionMap.trace(
			sx, sy,
			other.pos.x + other.size.x / 2 - sx, other.pos.y + other.size.y / 2 - sy,
			1, 1, Math.max(this.pos.z, other.pos.z) + this.world.tilesize / 4
		);
		return !res.collision.x && !res.collision.y && !res.collision.slope;
	}

	/**
	 * Called when this entity overlaps one whose `type` matches `checkAgainst`, once
	 * per update for as long as they overlap. Does nothing by default; override it to
	 * deal damage, pick up items etc.
	 *
	 * @since 1.0.0
	 *
	 * @param _other - The entity this one overlaps.
	 */
	check(_other: Entity): void {}

	/**
	 * Called after this entity was separated from another colliding entity (see
	 * `collides`). Does nothing by default; override it as needed.
	 *
	 * @since 1.0.0
	 *
	 * @param _other - The entity this one collided with.
	 * @param _axis - The map axis on which the two entities were pushed apart.
	 */
	collideWith(_other: Entity, _axis: 'x' | 'y'): void {}

	/**
	 * Computes the velocity on one axis after the current tick: accelerates if there is
	 * an acceleration, otherwise slows down by the friction (stopping at 0), and limits
	 * the result to the maximum speed. Used by `update()` for each axis.
	 *
	 * @since 1.0.0
	 *
	 * @param vel - The current velocity on the axis.
	 * @param accel - The acceleration on the axis, per second; 0 = apply friction.
	 * @param friction - The deceleration, per second, while there is no acceleration.
	 * @param max - The maximum speed; the result is limited to `-max`..`max`, except
	 * while friction is applied.
	 *
	 * @returns The new velocity on the axis.
	 */
	getNewVelocity(vel: number, accel: number, friction: number, max: number): number {
		const tick = this.world.system.tick;
		if (accel) {
			return limit(vel + accel * tick, -max, max);
		}
		else if (friction) {
			const delta = friction * tick;
			if (vel - delta > 0) { return vel - delta; }
			else if (vel + delta < 0) { return vel + delta; }
			return 0;
		}
		return limit(vel, -max, max);
	}

	/**
	 * Applies the result of the movement trace against the collision map: moves the
	 * entity to the traced map position and, on each axis it hit something, either
	 * bounces (see `bounciness` and `minBounceVelocity`) or stops. Called by `update()`;
	 * override it to react to wall hits, or to ignore the collision map altogether.
	 *
	 * @since 1.0.0
	 *
	 * @param res - The result of `collisionMap.trace()`. The collision map reuses this
	 * object for every trace, so do not keep a reference to it.
	 */
	handleMovementTrace(res: TraceResult): void {
		const slope = res.collision.slope;
		if (slope) {
			// A diagonal wall: take away the part of the velocity that runs into it, so
			// the entity slides along the wall (or bounces off it)
			const into = this.vel.x * slope.nx + this.vel.y * slope.ny;
			if (into < 0) {
				const k = this.bounciness > 0 && -into > this.minBounceVelocity ? 1 + this.bounciness : 1;
				this.vel.x -= slope.nx * into * k;
				this.vel.y -= slope.ny * into * k;
			}
		}
		if (res.collision.y) {
			if (this.bounciness > 0 && Math.abs(this.vel.y) > this.minBounceVelocity) {
				this.vel.y *= -this.bounciness;
			}
			else {
				this.vel.y = 0;
			}
		}
		if (res.collision.x) {
			if (this.bounciness > 0 && Math.abs(this.vel.x) > this.minBounceVelocity) {
				this.vel.x *= -this.bounciness;
			}
			else {
				this.vel.x = 0;
			}
		}
		this.pos.x = res.pos.x;
		this.pos.y = res.pos.y;
	}

	/**
	 * Advances the entity by one frame; the World calls this once per update for every
	 * entity that is not killed. Stores `last`, applies gravity, acceleration and
	 * friction to the velocity, moves the entity on the map against the collision map
	 * (`handleMovementTrace()`), moves it vertically and keeps it on the floor (the
	 * floor height of the height map, or 0 without one) and below the ceiling, sets
	 * `standing`, advances the `currentAnim` and syncs the sprite (`updateQuad()`).
	 * Emits `EntityEvents.LAND` and `EntityEvents.ANIMATION_COMPLETE`.
	 * Override it for game logic and call `super.update()`.
	 *
	 * @since 1.0.0
	 */
	update(): void {
		const world = this.world;
		const wasStanding = this.standing;
		const tick = world.system.tick;
		const vel = this.vel;

		this.last.x = this.pos.x;
		this.last.y = this.pos.y;

		vel.z -= world.gravity * tick * this.gravityFactor;

		vel.x = this.getNewVelocity(vel.x, this.accel.x, this.friction.x, this.maxVel.x);
		vel.y = this.getNewVelocity(vel.y, this.accel.y, this.friction.y, this.maxVel.y);
		vel.z = this.getNewVelocity(vel.z, this.accel.z, 0, this.maxVel.z);

		// Movement & collision
		const res = world.collisionMap.trace(
			this.pos.x, this.pos.y, vel.x * tick, vel.y * tick, this.size.x, this.size.y,
			this.pos.z, this.stepHeight, this.height
		);
		this.handleMovementTrace(res);

		// Handle the z-axis collision with the floor. The original moved by
		// vel.z per frame; scaled by tick * 60 this is frame rate independent
		// while keeping the same units.
		this.pos.z += vel.z * tick * 60;
		/** Vertical speed before the floor stops the entity, for `EntityEvents.LAND`. */
		const impact = vel.z;

		// The floor below us; 0 without a height map. Walking up stairs or
		// low steps simply lifts the entity.
		const hm = world.heightMap;
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;
		const ground = hm ? hm.getFloorHeight(cx, cy) : 0;
		// How far the ground may drop in this frame without the entity leaving it: a
		// step, plus what the slope of stairs or a ramp takes away over the distance moved
		let follow = this.stepHeight;
		if (hm && wasStanding) {
			const moved = Math.hypot(this.pos.x - this.last.x, this.pos.y - this.last.y);
			follow += moved * Math.max(
				hm.slopeAt(cx, cy), hm.slopeAt(this.last.x + this.size.x / 2, this.last.y + this.size.y / 2)
			);
		}
		if (wasStanding && vel.z <= 0 && this.pos.z > ground && this.pos.z - ground <= follow) {
			// Stay on the ground when it drops by no more than that: walking down
			// stairs, ramps and low steps, riding a floor that is lowered (a lift)
			this.pos.z = ground;
			this.standing = true;
		}
		else if (this.pos.z < ground) {
			if (this.bounciness > 0 && vel.z < 0 && Math.abs(vel.z) > this.minBounceVelocity) {
				vel.z *= -this.bounciness;
			}
			else if (vel.z < 0) {
				vel.z = 0;
			}
			this.pos.z = ground;
			this.standing = true;
		}
		else {
			this.standing = this.pos.z - ground < 0.01 && vel.z <= 0;
		}

		// Bump the head on the ceiling
		if (hm && this.height > 0) {
			const ceiling = hm.getCeilingHeight(cx, cy);
			if (this.pos.z + this.height > ceiling && ceiling - this.height >= ground) {
				this.pos.z = ceiling - this.height;
				if (vel.z > 0) { vel.z = this.bounciness > 0 ? -vel.z * this.bounciness : 0; }
			}
		}

		if (this.standing && !wasStanding && this.__landReady) {
			this.emit(EntityEvents.LAND, impact);
		}
		this.__landReady = true;

		const anim = this.currentAnim;
		if (anim) {
			const done = anim.loopCount > 0;
			anim.update();
			if (anim.stop && !done && anim.loopCount > 0 && this.listenerCount(EntityEvents.ANIMATION_COMPLETE)) {
				const name = Object.keys(this.anims).find(k => this.anims[k] === anim) ?? '';
				this.emit(EntityEvents.ANIMATION_COMPLETE, name, anim);
			}
		}
		this.updateQuad();
	}

	/**
	 * Syncs the quad (position, frame, light) with the entity's state. The sprite is
	 * centered on the collision box and stands with its bottom edge at `pos.z`. Also
	 * re-tints the entity when it entered another tile of the light map (see
	 * `dynamicLight`) and tells the visible world when the map position changed since
	 * `last`. Called by `init()`, `reset()` and `update()`; call it yourself after
	 * moving an entity outside of `update()`.
	 *
	 * @since 1.0.0
	 */
	updateQuad(): void {
		const world = this.world;
		const tile = this.tile;
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;

		if (tile && this.currentAnim) {
			if (tile.flipX !== this.flipX) { tile.setFlipX(this.flipX); }
			tile.setTile(this.currentAnim.tile);

			const quad = tile.quad;
			if (this.rotateToView) {
				quad.rotation[1] = world.system.camera.rotation[1];
			}
			quad.position[0] = cx;
			quad.position[2] = cy;
			quad.position[1] = this.pos.z - world.tilesize / 2 + (tile.frameHeight * this.scale) / 2 + tile.offsetY;
			if (tile.offsetX) {
				// A trimmed atlas frame: shift the quad along its own x axis
				const yaw = quad.rotation[1];
				quad.position[0] += Math.cos(yaw) * tile.offsetX;
				quad.position[2] -= Math.sin(yaw) * tile.offsetX;
			}
			quad._dirty = true;
		}

		const lm = world.lightMap;
		if (this.dynamicLight && lm) {
			const ntx = Math.floor(cx / lm.tilesize), nty = Math.floor(cy / lm.tilesize);
			if (ntx !== this.__tilePosX || nty !== this.__tilePosY) {
				this.__tilePosX = ntx;
				this.__tilePosY = nty;
				this.setLight(lm.getLight(ntx, nty));
			}
		}

		if (tile && !this._killed && (this.pos.x !== this.last.x || this.pos.y !== this.last.y)) {
			world.culledSectors?.moveEntity(this);
		}
	}

	/**
	 * Tints the sprite of the entity. Called with the color of the light map when
	 * `dynamicLight` is on; override it to modify or ignore that color. Does nothing if
	 * the entity has no `tile`. The alpha of the sprite is not changed.
	 *
	 * @since 1.0.0
	 *
	 * @param color - The tint; the r, g and b components are multiplied with the texture.
	 */
	setLight(color: Color): void {
		this.tile?.quad.setColor(color);
	}

	/**
	 * Queues the sprite of the entity for drawing. Called by CulledSectors for every
	 * entity in a visible sector. Billboards (`rotateToView`) are aligned with the yaw
	 * of the camera first. Does nothing if the entity has no `tile`.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The Renderer to draw with.
	 */
	draw(renderer: Renderer): void {
		const tile = this.tile;
		if (!tile) { return; }
		if (this.rotateToView) {
			// Re-align with the camera at draw time, so billboards never lag a frame behind
			const yaw = this.world.system.camera.rotation[1];
			const quad = tile.quad;
			if (quad.rotation[1] !== yaw) {
				quad.rotation[1] = yaw;
				quad._dirty = true;
			}
		}
		renderer.pushQuad(tile.quad);
	}
}

/**
 * Enables instance pooling for an entity class: killed instances are kept
 * and reused by `world.spawnEntity()` (which then calls `reset()` instead of
 * `init()`). Great for particles and projectiles. The pool belongs to exactly the
 * given class; subclasses are not pooled unless it is enabled for them as well.
 * Calling it again for the same class has no effect.
 *
 * @since 1.0.0
 *
 * @param entityClass - The Entity subclass (the class itself, not an instance).
 */
export function enableEntityPool(entityClass: EntityClass): void {
	if (!Object.prototype.hasOwnProperty.call(entityClass, 'pool')) {
		entityClass.pool = [];
	}
}
