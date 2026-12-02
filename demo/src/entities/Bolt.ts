import { AnimationSheet, enableEntityPool, Entity, type EntitySettings, type TraceResult } from 'phaser-diorama';
import { G } from '../state';
import { Explosion, Spark } from './Particles';

/** Sprite sheet of the Bolt: the 'bolt' texture, frames of 16 x 16 pixels. */
const sheet = new AnimationSheet('bolt', 16, 16);

/**
 * @classdesc
 * The player's projectile. Flies straight - also up and down - and explodes
 * on walls, steps, floors, ceilings and enemies. It carries a dynamic light.
 *
 * It shows how a projectile uses the plugin's entity physics in all three dimensions: the
 * velocity on the map (`vel.x/y`) moves it against the collision map, `vel.z` moves it
 * vertically, and `checkAgainst` + `check()` report hits on other entities. Bolts are
 * pooled (see `enableEntityPool()` below), so instances are reused: everything that has
 * to start fresh for each shot is set in `launch()`, which runs from both `init()` (new
 * instance) and `reset()` (reused instance).
 */
export class Bolt extends Entity {
	/** Collision box on the map, in pixels. */
	override size = { x: 8, y: 8 };
	/**
	 * World units per sprite pixel: a 16 pixel frame is 16 units tall.
	 *
	 * @default 1
	 */
	override scale = 1;
	/**
	 * No gravity: the bolt keeps its vertical speed and flies in a straight line.
	 *
	 * @default 0
	 */
	override gravityFactor = 0;
	/**
	 * Not tinted by the light map: the bolt glows, so it keeps its full colors in the dark.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	/**
	 * A projectile cannot climb: every floor that is higher than the bolt blocks it like a
	 * wall, so it explodes on steps and ledges.
	 *
	 * @default 0
	 */
	override stepHeight = 0;
	/** `check()` is called while the bolt overlaps an entity of type B (the enemies). */
	override checkAgainst = Entity.TYPE.B;
	/** The sprite sheet; `Entity.init()` creates the sprite from it. */
	override animSheet = sheet;
	/**
	 * The dynamic point light the bolt carries: a warm orange with a radius of 130 world
	 * units. The World adds the lights of entities to its point lights automatically.
	 */
	override light: Entity['light'] = { r: 1.1, g: 0.75, b: 0.3, radius: 130 };

	/**
	 * Flight speed, in pixels (= world units) per second.
	 *
	 * @default 620
	 */
	speed = 620;
	/**
	 * Damage dealt to the entity that is hit, in health points.
	 *
	 * @default 10
	 */
	damage = 10;
	/**
	 * Flight direction on the map, in radians: 0 = north (towards smaller map y), positive
	 * angles turn left. Set through the spawn settings.
	 *
	 * @default 0
	 */
	angle = 0;
	/**
	 * Climb angle in radians: positive = upwards. Set through the spawn settings.
	 *
	 * @default 0
	 */
	pitch = 0;
	/**
	 * Height to start at, in world units above the base floor. Set through the spawn
	 * settings.
	 *
	 * @default 20
	 */
	z0 = 20;
	/**
	 * How many more times the bolt survives being blocked on the map (by a wall, a
	 * diagonal wall or a step) before it explodes there. Only useful together with
	 * `bounciness`, which makes the entity physics reflect the velocity off the wall
	 * instead of stopping it: a ricochet. Bolts are pooled, so set it through the spawn
	 * settings of every shot.
	 *
	 * @default 0
	 */
	bounces = 0;

	/**
	 * Called once for a new instance: adds the animation and launches the bolt. The
	 * settings (`angle`, `pitch`, `z0`, ...) have been copied onto the entity by
	 * `super.init()`.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('spin', 0.05, [0, 1, 2, 3]);
		this.launch();
	}

	/**
	 * Called instead of `init()` when a pooled instance is reused: launches the bolt again
	 * with the new settings. The animation is still there from the first use.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.launch();
	}

	/**
	 * Sets the velocity from `angle`, `pitch` and `speed` and puts the bolt at its start
	 * height `z0`.
	 */
	protected launch(): void {
		// Split the speed into its part along the map (h) and its vertical part
		const h = Math.cos(this.pitch) * this.speed;
		// Angle 0 points north (-y), counter clockwise: the same convention as the Player
		// and the camera yaw
		this.vel.x = -Math.sin(this.angle) * h;
		this.vel.y = -Math.cos(this.angle) * h;
		// The z axis moves in units per frame at 60 fps
		this.vel.z = (Math.sin(this.pitch) * this.speed) / 60;
		this.pos.z = this.z0;
	}

	/**
	 * Moves the bolt (the physics of `Entity.update()`) and lets it explode when it has
	 * reached the floor or the ceiling.
	 *
	 * @override
	 */
	override update(): void {
		const rising = this.vel.z > 0;
		super.update();
		// The movement may have hit a wall or an entity already
		if (this._killed) { return; }

		// Hit the floor or the ceiling? The entity physics stop it on the floor and set
		// `standing`. The ceiling is not checked by the physics for entities without a
		// body `height`, so compare with the ceiling height of the level here (+12: about
		// the top of the sprite).
		const cx = this.pos.x + 4, cy = this.pos.y + 4;
		if (this.standing || (rising && this.pos.z + 12 >= this.world.getCeilingHeight(cx, cy))) {
			this.explode();
		}
	}

	/**
	 * Lets the bolt explode when its movement was blocked on the map: by a wall, a diagonal
	 * wall (`collision.slope`), or by a floor higher than the bolt (a step, a ledge) -
	 * unless it has `bounces` left: then it only uses one up and flies on with the velocity
	 * that `Entity.handleMovementTrace()` left it. Called by `Entity.update()` with the
	 * result of the trace against the collision map.
	 *
	 * @override
	 *
	 * @param res - The result of the movement trace.
	 */
	override handleMovementTrace(res: TraceResult): void {
		super.handleMovementTrace(res);
		if (res.collision.x || res.collision.y || res.collision.slope) {
			if (this.bounces > 0) { this.bounces--; }
			else { this.explode(); }
		}
	}

	/**
	 * Damages the entity that was hit and explodes. Called by the World while the bolt
	 * overlaps an entity whose `type` matches `checkAgainst`.
	 *
	 * @override
	 *
	 * @param other - The entity that was hit.
	 */
	override check(other: Entity): void {
		other.receiveDamage(this.damage, this);
		this.explode();
	}

	/**
	 * Removes the bolt and leaves an Explosion and four Sparks where it was. Also calls
	 * the `G.onImpact` hook and plays the hit sound. Does nothing if the bolt was killed
	 * already, so it cannot explode twice in one frame.
	 */
	protected explode(): void {
		if (this._killed) { return; }
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;
		G.onImpact?.(cx, cy, this.damage);
		// `z0` is the height the particles start at
		this.world.spawnEntity(Explosion, cx, cy, { z0: this.pos.z - 8 });
		for (let i = 0; i < 4; i++) {
			this.world.spawnEntity(Spark, cx, cy, { z0: this.pos.z });
		}
		G.sfx('hit');
		// With a pool, kill() also makes the instance available for the next spawn
		this.kill();
	}
}
// Killed bolts are kept and reused by world.spawnEntity(), which then calls reset()
// instead of init(). The pool belongs to exactly this class: subclasses enable their own.
enableEntityPool(Bolt);

/** Sprite sheet of the Bullet: the 'bullet' texture, frames of 8 x 8 pixels. */
const bulletSheet = new AnimationSheet('bullet', 8, 8);

/**
 * @classdesc
 * A small, fast tracer as fired by the machine gun and the shotgun. Works
 * like a Bolt, but without a light and with a much smaller impact.
 */
export class Bullet extends Bolt {
	/** Collision box on the map, in pixels. */
	override size = { x: 4, y: 4 };
	/** The sprite sheet of the tracer. */
	override animSheet = bulletSheet;
	/**
	 * Bullets emit no light (the shotgun alone spawns 8 per shot, and the renderer only
	 * uses a few point lights at a time).
	 *
	 * @default null
	 */
	override light: Entity['light'] = null;
	/**
	 * Flight speed, in pixels per second.
	 *
	 * @default 950
	 */
	override speed = 950;
	/**
	 * Damage in health points; the weapons override it through the spawn settings.
	 *
	 * @default 4
	 */
	override damage = 4;

	/**
	 * Called once for a new instance. Replaces the animation that `Bolt.init()` added with
	 * the two frames of the tracer.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// Drop the Bolt's 'spin' animation. `currentAnim` has to be cleared as well: only
		// the first animation added to an entity becomes the current one automatically.
		this.anims = {};
		this.currentAnim = null;
		this.addAnim('fly', 0.05, [0, 1]);
	}

	/**
	 * Removes the bullet and leaves a single Spark; no explosion and no sound. Also calls
	 * the `G.onImpact` hook.
	 *
	 * @override
	 */
	protected override explode(): void {
		if (this._killed) { return; }
		G.onImpact?.(this.pos.x + 2, this.pos.y + 2, this.damage);
		this.world.spawnEntity(Spark, this.pos.x + 2, this.pos.y + 2, { z0: this.pos.z });
		this.kill();
	}
}
enableEntityPool(Bullet);
