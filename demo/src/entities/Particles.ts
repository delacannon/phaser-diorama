import { AnimationSheet, enableEntityPool, Entity, type EntitySettings, limit, mapRange, Timer } from 'phaser-diorama';

/** Sprite sheet of the Spark: the 'spark' texture, frames of 8 x 8 pixels. */
const sparkSheet = new AnimationSheet('spark', 8, 8);
/** Sprite sheet of the Explosion: the 'explosion' texture, frames of 32 x 32 pixels. */
const explosionSheet = new AnimationSheet('explosion', 32, 32);

/**
 * @classdesc
 * A bouncing particle that fades out. Pooled, so spawning lots of them is cheap.
 *
 * Sparks are ordinary entities that leave everything to the plugin's physics: gravity
 * (`world.gravity`) pulls them down, `bounciness` lets them bounce off walls and the
 * floor, and `friction` slows them down on the map. They are used by all examples of the
 * demo for impacts, trails and bursts.
 */
export class Spark extends Entity {
	/** A minimal collision box, in pixels: particles should fit everywhere. */
	override size = { x: 1, y: 1 };
	/**
	 * World units per sprite pixel: the 8 pixel frame is 4.8 units big.
	 *
	 * @default 0.6
	 */
	override scale = 0.6;
	/**
	 * The spark keeps 60% of its speed when it bounces off a wall or the floor.
	 *
	 * @default 0.6
	 */
	override bounciness = 0.6;
	/**
	 * Bounce at any speed. The default threshold of 40 suits speeds on the map (pixels
	 * per second); the vertical speed (`vel.z`, in units per 1/60 second) is far smaller,
	 * so with it the spark would never bounce off the floor.
	 *
	 * @default 0
	 */
	override minBounceVelocity = 0;
	/** Slows the spark down on the map, in pixels per second squared. */
	override friction = { x: 10, y: 10 };
	/**
	 * Not tinted by the light map: sparks glow.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	/** The sprite sheet with the four shades of the spark. */
	override animSheet = sparkSheet;

	/**
	 * Sparks do not climb steps: higher floors block them like walls, and they bounce off.
	 *
	 * @default 0
	 */
	override stepHeight = 0;

	/**
	 * Seconds until the spark is removed.
	 *
	 * @default 1.6
	 */
	lifetime = 1.6;
	/**
	 * The spark fades out over this many seconds at the end of its lifetime.
	 *
	 * @default 0.8
	 */
	fadetime = 0.8;
	/**
	 * Height to start at; set through the spawn settings. In world units above the base
	 * floor. A negative value (the default) starts 14 units above the floor at the spawn
	 * position instead.
	 *
	 * @default -1
	 */
	z0 = -1;
	/** Measures the age of the spark; restarted by `launch()`. */
	private readonly idleTimer = new Timer();

	/**
	 * Called once for a new instance: adds the animation and launches the spark.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity, e.g. `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// With 5 seconds per frame the animation practically never advances: it only
		// serves to pick one of the four shades at random in launch()
		this.addAnim('idle', 5, [0, 1, 2, 3]);
		this.launch();
	}

	/**
	 * Called instead of `init()` when a pooled instance is reused: launches it again.
	 * `super.reset()` has cleared the velocity and made the sprite opaque again.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity, e.g. `z0`.
	 */
	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.launch();
	}

	/**
	 * Gives the spark a random shade and a random velocity, puts it at its start height
	 * and restarts its lifetime.
	 */
	private launch(): void {
		this.currentAnim!.gotoRandomFrame();
		// Up to 110 pixels per second in any direction on the map...
		this.vel.x = (Math.random() * 2 - 1) * 110;
		this.vel.y = (Math.random() * 2 - 1) * 110;
		// ...and upwards. `vel.z` is in world units per 1/60 second; gravity pulls the
		// spark back down.
		this.vel.z = Math.random() * 2.6;
		this.pos.z = this.z0 >= 0 ? this.z0 : this.world.getFloorHeight(this.pos.x, this.pos.y) + 14;
		this.idleTimer.reset();
	}

	/**
	 * Removes the spark at the end of its lifetime; until then fades it out and moves it
	 * with the entity physics.
	 *
	 * @override
	 */
	override update(): void {
		// The timer has a target of 0, so delta() is the time since launch()
		const delta = this.idleTimer.delta();
		if (delta > this.lifetime) {
			this.kill();
			return;
		}
		// Opaque until `fadetime` seconds before the end, then linearly down to 0.
		// `tile.quad` is the quad the sprite is drawn with.
		this.tile!.quad.setAlpha(limit(mapRange(delta, this.lifetime - this.fadetime, this.lifetime, 1, 0), 0, 1));
		super.update();
	}
}
enableEntityPool(Spark);

/**
 * @classdesc
 * A short one-shot animation, e.g. when a bolt hits something. It also carries a dynamic
 * point light that fades with the animation, so every impact lights up its surroundings
 * for a moment. Pooled.
 */
export class Explosion extends Entity {
	/** A minimal collision box, in pixels. */
	override size = { x: 1, y: 1 };
	/**
	 * World units per sprite pixel: the 32 pixel frame is 32 units big.
	 *
	 * @default 1
	 */
	override scale = 1;
	/**
	 * No gravity; `update()` keeps the height fixed anyway.
	 *
	 * @default 0
	 */
	override gravityFactor = 0;
	/**
	 * Not tinted by the light map: the explosion glows.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	/** The sprite sheet with the six frames of the explosion. */
	override animSheet = explosionSheet;
	/**
	 * The dynamic point light of the explosion, radius 170 world units. `update()` dims
	 * its color while the animation plays.
	 */
	override light = { r: 1.6, g: 1, b: 0.4, radius: 170 };
	/**
	 * Height of the explosion, in world units above the base floor: the bottom edge of
	 * the sprite. Set through the spawn settings.
	 *
	 * @default 14
	 */
	z0 = 14;

	/**
	 * Called once for a new instance: adds the animation and sets the height.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity, e.g. `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// The last argument stops the animation at its last frame instead of looping
		this.addAnim('boom', 0.05, [0, 1, 2, 3, 4, 5], true);
		this.pos.z = this.z0;
	}

	/**
	 * Called instead of `init()` when a pooled instance is reused: restarts the animation
	 * (which a reused instance keeps in its finished state) and sets the height.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity, e.g. `z0`.
	 */
	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.currentAnim!.rewind();
		this.pos.z = this.z0;
	}

	/**
	 * Advances the animation, fades the light and removes the explosion when the
	 * animation has played once.
	 *
	 * @override
	 */
	override update(): void {
		const z = this.pos.z;
		super.update();
		this.pos.z = z; // Stay where the impact was
		// (The physics of Entity.update() lift an entity that is below the floor onto it.)

		// The light fades with the animation: full at frame 0, 1/6 at the last frame
		const k = 1 - this.currentAnim!.frame / 6;
		this.light.r = 1.6 * k; this.light.g = k; this.light.b = 0.4 * k;
		// `loopCount` counts how often the whole sequence has been played
		if (this.currentAnim!.loopCount) { this.kill(); }
	}
}
enableEntityPool(Explosion);
