import * as Phaser from 'phaser';
import {
	Animation, AnimationSheet, enableEntityPool, Entity, type EntitySettings, limit, Quad, type Renderer, Sky, Timer
} from 'phaser-diorama';
import { TILE } from '../assets';
import { Explosion, Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { buildLevel, type Rect, TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { G } from '../state';

/**
 * "Wisp Run" - a horizontal shoot 'em up.
 *
 * The same engine, used sideways: the level is a long canyon along the map's x axis and the camera
 * watches it from the side. All the action happens in one vertical plane - an entity's `pos.x` is
 * its horizontal position on screen and `pos.z` (the height) its vertical one. The level's height
 * map is the terrain to dodge: hills rise from the floor and stalactites hang from the ceiling,
 * with real perspective in the background.
 *
 * Movement is plain arithmetic in each entity's update() (no plugin physics), while hits use the
 * plugin's regular entity checks: since every entity has a body `height`, overlaps are tested on x
 * and z.
 */
/** Length of the canyon (the width of the level along the map's x axis), in tiles. */
const WIDTH = 120;
/**
 * Tile row (map y) of the play plane: the only row whose heights form the terrain to dodge. Rows
 * with a smaller y are the scenery behind it.
 */
const PLAY_ROW = 3;
/**
 * Tile row (map y) the camera travels along: three tiles in front (south) of the play row.
 */
const CAMERA_ROW = 6;
/** Map y of the plane the game is played in, in pixels: the middle of the play row. */
const PLAY_Y = (PLAY_ROW + 0.5) * TILESIZE;
/** Map y of the camera, in pixels: the middle of the camera row. */
const CAMERA_Y = (CAMERA_ROW + 0.5) * TILESIZE;
/**
 * Height of the canyon, in world units above the base floor: the upper limit of the play area. The
 * highest cave ceilings are at this height (64 + 6 steps of 16).
 */
const TOP = 160;
/**
 * Height of the camera's eye, in world units: half way up the canyon. With the scene's vertical
 * field of view of 45 degrees and the camera 3 tiles (192 pixels) away from the play plane, the
 * view covers about 80 units above and below the eye - the canyon from height 0 to `TOP`.
 */
const EYE = TOP / 2;
/**
 * Half the width of what the camera sees of the play plane, in pixels on the map's x axis (for the
 * 16:9 view of the demo). Entities use it to find the edges of the screen: the visible range is
 * `camX - VIEW_X` to `camX + VIEW_X`.
 */
const VIEW_X = 141;
/** Speed of the camera along the map's x axis, in pixels per second. */
const SCROLL_SPEED = 70;
/**
 * Map x, in pixels, at which the camera stops scrolling: the boss arena at the end of the canyon.
 */
const END_X = 111 * TILESIZE;

/**
 * The running scene, for the entities: they read the scroll position, the keys and the power-up
 * state from it and report back to it. Set in `ShmupScene.create()`.
 */
let S: ShmupScene;

/**
 * The profile of the canyon along the play row. Each array has one entry per tile column (index =
 * tile x, `WIDTH` entries).
 */
interface Terrain {
	/** Floor height of the play row, in steps of 16 units. */
	floor: number[];
	/**
	 * Ceiling offset in steps of 16 units above a regular ceiling (which is one tile, 64 units,
	 * high); only matters where the canyon is not open.
	 */
	ceiling: number[];
	/** True where the canyon has no ceiling and is open to the sky. */
	open: boolean[];
}

/**
 * Generates the canyon: open stretches, caves with stalactites and a boss arena. It uses its own
 * random number generator with a fixed seed, so the canyon is the same on every run.
 *
 * @returns The profile of the canyon, one entry per tile column.
 */
function createTerrain(): Terrain {
	// A small linear congruential generator; rnd() returns a number from 0 to 1
	let seed = 12345;
	const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
	const t: Terrain = { floor: [], ceiling: [], open: [] };

	for (let x = 0; x < WIDTH; x++) {
		// The defaults - flat and open - are kept for the boss arena (x >= 104)
		let floor = 0, ceiling = 6, open = true;
		if (x < 22) {
			// Open start: flat at first, then a few low bumps
			floor = x > 8 && rnd() > 0.6 ? 1 : 0;
		}
		else if (x < 52) {
			// First cave: rolling hills (a sine wave plus noise, 0 to 3 steps high) below a ragged
			// ceiling (4 to 6 steps)
			open = false;
			floor = Math.round(limit(1.4 + 1.4 * Math.sin(x * 0.55) + rnd() - 0.5, 0, 3));
			ceiling = 6 - Math.floor(rnd() * 2.6);
		}
		else if (x < 78) {
			// Towers to fly around
			// Two tiles wide, every 6 tiles, alternately 7 and 5 steps high; low rubble in between
			floor = x % 6 < 2 && x > 54 ? 5 + (x % 12 < 6 ? 2 : 0) : Math.floor(rnd() * 2);
		}
		else if (x < 104) {
			// Second cave: hills closer together, and the stalactites hang lower (ceiling 3 to 6
			// steps)
			open = false;
			floor = Math.round(limit(1.5 + 1.5 * Math.cos(x * 0.8) + rnd() - 0.5, 0, 3));
			ceiling = 6 - Math.floor(rnd() * 3.4);
		}
		// Always leave a gap to fly through
		// The ceiling is an offset to the regular ceiling at 64 units (4 steps), so this keeps at
		// least 5 steps (80 units) between the floor and the ceiling
		if (!open) { ceiling = Math.max(ceiling, floor + 1); }
		t.floor.push(floor);
		t.ceiling.push(ceiling);
		t.open.push(open);
	}
	return t;
}

// ---------------------------------------------------------------------------
// Entities

/**
 * @classdesc
 * Base of everything in the play plane. x is the horizontal center, z the bottom of the body; the
 * sprite is centered on the body.
 *
 * It replaces the physics of the plugin's Entity (velocity, collision map, gravity) with its own
 * two speeds, `vx` and `vz`, but keeps everything else: sprites and animations, lights, pooling and
 * the `type` / `checkAgainst` overlap checks of the World.
 */
class PlaneEntity extends Entity {
	/**
	 * No gravity for anything in the play plane. (`world.gravity` is only set for the spark
	 * particles.)
	 *
	 * @default 0
	 */
	override gravityFactor = 0;
	/**
	 * Do not tint the sprite with the light map of the level: everything in the play plane is drawn
	 * at full brightness.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	/**
	 * Horizontal speed along the map's x axis, in pixels per second. Applied by `move()`.
	 *
	 * @default 0
	 */
	vx = 0;
	/**
	 * Vertical speed, in world units per second; positive is up. Applied by `move()`.
	 *
	 * @default 0
	 */
	vz = 0;
	/**
	 * Height (`pos.z`, the bottom of the body) to start at, in world units. Set through the spawn
	 * settings.
	 *
	 * @default 0
	 */
	z0 = 0;
	/**
	 * How far beyond the left edge of the screen the entity survives, in pixels.
	 *
	 * @default 60
	 */
	offscreen = 60;

	/**
	 * Places the new entity in the play plane. The Entity class expects the top left corner of the
	 * collision box, so the box is centered on `x` and on the play row here; the height comes from
	 * `z0`, which the settings have set by then.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param _y - Ignored: the entity is always placed on the play plane.
	 * @param settings - Optional. Properties to copy onto the entity, e.g. `z0`, `vx`, `vz`.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		this.pos.z = this.z0;
	}

	/**
	 * The same as `init()`, for a pooled entity that is reused (see `enableEntityPool()`).
	 * `Entity.reset()` clears `pos.z`, so the height is set from `z0` again.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param _y - Ignored: the entity is always placed on the play plane.
	 * @param settings - Optional. Properties to copy onto the entity, e.g. `z0`, `vx`, `vz`.
	 */
	override reset(x: number, _y: number, settings?: EntitySettings): void {
		super.reset(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		this.pos.z = this.z0;
	}

	/** Map x of the horizontal center of the body, in pixels. */
	get cx(): number { return this.pos.x + this.size.x / 2; }
	/** Height of the vertical center of the body, in world units. */
	get cz(): number { return this.pos.z + this.height / 2; }

	/**
	 * Tests the body against the height map of the level, at the column of its center: the floor
	 * everywhere, the ceiling only in the caves.
	 *
	 * @returns True if the body touches the canyon's floor or ceiling.
	 */
	hitsTerrain(): boolean {
		const world = this.world;
		// world.getFloorHeight() reads the level's height map at a map position
		if (this.pos.z < world.getFloorHeight(this.cx, PLAY_Y)) { return true; }
		// There is only a ceiling in the caves. The open stretches have ceiling heights in the
		// level data as well, but no ceiling tiles; they must not block anything.
		const tx = Math.floor(this.cx / TILESIZE);
		return !S.terrain.open[tx] && this.pos.z + this.height > world.getCeilingHeight(this.cx, PLAY_Y);
	}

	/**
	 * Moves the entity by its speed for this frame. Subclasses override it for their own flight
	 * pattern. `world.system` is the DioramaPlugin; its `tick` is the time since the last frame, in
	 * seconds.
	 */
	move(): void {
		const tick = this.world.system.tick;
		this.pos.x += this.vx * tick;
		this.pos.z += this.vz * tick;
	}

	/**
	 * Called by the World once per frame. Replaces the update of the plugin's Entity, and with it
	 * its physics: the entity is moved by `move()`, killed when it is far off screen, then the
	 * animation is advanced and the sprite synced.
	 *
	 * @override
	 */
	override update(): void {
		this.move();
		// Gone off screen?
		// The slack on the right is larger (300 pixels), because enemies are spawned ahead of the
		// view
		if (this.cx < S.camX - VIEW_X - this.offscreen || this.cx > S.camX + VIEW_X + 300) {
			this.kill();
			return;
		}
		this.currentAnim?.update();
		this.updateQuad();
	}

	/**
	 * Syncs the sprite with the entity, then lifts or lowers it so that it is centered on the body.
	 * (The plugin stands a sprite with its bottom edge at `pos.z`.)
	 *
	 * @override
	 */
	override updateQuad(): void {
		this.last.x = NaN; // We move without the plugin's physics; always refresh the sector
		// The plugin only re-registers an entity with its culling sectors when pos differs from
		// `last`, which is otherwise maintained by Entity.update(). NaN never equals anything.
		super.updateQuad();
		const tile = this.tile;
		if (tile) {
			// Center the sprite on the body instead of standing it on pos.z
			// position[1] is the up axis of the quad (GL space)
			tile.quad.position[1] -= (tile.tileHeight * this.scale - this.height) / 2;
		}
	}

	/**
	 * Spawns an Explosion and a number of Sparks at the center of the body. These are the particle
	 * entities shared by all examples of the demo; they take their height from `z0` and use the
	 * plugin's regular physics.
	 *
	 * @param count - Number of sparks. Default 8.
	 */
	explode(count = 8): void {
		// The explosion sprite is 32 units high and stands on its z0: - 16 centers it
		this.world.spawnEntity(Explosion, this.cx, PLAY_Y, { z0: this.cz - 16 });
		for (let i = 0; i < count; i++) {
			this.world.spawnEntity(Spark, this.cx, PLAY_Y, { z0: this.cz });
		}
	}
}

/** Sprite sheet of the Ship: texture `ship`, frames of 32 x 32 pixels. */
const shipSheet = new AnimationSheet('ship', 32, 32);
/** Sprite sheet of the player's Shot: texture `bolt`, frames of 16 x 16 pixels. */
const boltSheet = new AnimationSheet('bolt', 16, 16);
/**
 * Sprite sheet of the Drifter, the Diver and the Boss: texture `wisp`, frames of 32 x 32 pixels.
 */
const wispSheet = new AnimationSheet('wisp', 32, 32);
/** Sprite sheet of the Turret: texture `turret`, frames of 32 x 32 pixels. */
const turretSheet = new AnimationSheet('turret', 32, 32);
/** Sprite sheet of the Orb, the enemy shot: texture `orb`, frames of 12 x 12 pixels. */
const orbSheet = new AnimationSheet('orb', 12, 12);
/**
 * Sprite sheet of the PowerUp capsules: texture `capsule`, frames of 16 x 16 pixels. The frame
 * number is the kind of the capsule (see `CAPSULE`).
 */
const capsuleSheet = new AnimationSheet('capsule', 16, 16);
/**
 * Sprite sheet of the Worm: texture `worm`, frames of 32 x 32 pixels. Frame 0 is the head, frame 1
 * a body segment.
 */
const wormSheet = new AnimationSheet('worm', 32, 32);
/** Sprite sheet of the OptionPod: texture `pod`, frames of 16 x 16 pixels. */
const podSheet = new AnimationSheet('pod', 16, 16);
/**
 * Sprite sheet of the Ray: texture `ray`, frames of 32 x 32 pixels. The Ray never draws it, see
 * `Ray.animSheet`.
 */
const raySheet = new AnimationSheet('ray', 32, 32);

/**
 * How many trail samples each option lags behind the one before it (the first option behind the
 * ship).
 */
const OPTION_SPACING = 9;

/**
 * @classdesc
 * The player's ship. It is steered inside the window the scrolling camera shows, fires the main gun
 * and - once collected - the reflecting laser, and records the trail its options follow. A hit by
 * an enemy, an enemy shot or the terrain destroys it, except while its shield is up.
 */
class Ship extends PlaneEntity {
	/**
	 * The ship is the only entity of type A: everything that can hurt it or be collected by it
	 * checks against A.
	 */
	override type = Entity.TYPE.A;
	/**
	 * A small ship with an even smaller hit box: 11 pixels wide. `y` is the depth of the box on the
	 * map; all entities are centered on the play row, so they always overlap on y.
	 */
	override size = { x: 11, y: 8 };
	/**
	 * Height of the hit box, in world units.
	 *
	 * @default 6
	 */
	override height = 6;
	/**
	 * World units per sprite pixel: the 32 pixel sprite is 19.2 units in size.
	 *
	 * @default 0.6
	 */
	override scale = 0.6;
	/** The sprite sheet of the ship. */
	override animSheet = shipSheet;
	/**
	 * A dynamic point light carried by the ship (radius in world units); it lights the canyon
	 * around it.
	 */
	override light = { r: 0.5, g: 0.6, b: 0.8, radius: 70 };

	/**
	 * Speed of the ship relative to the scrolling camera, in pixels (horizontally) or world units
	 * (vertically) per second.
	 *
	 * @default 150
	 */
	speed = 150;
	/**
	 * Horizontal position of the center of the ship relative to the scrolling camera
	 * (`ShmupScene.camX`), in pixels; negative is left of the center of the screen.
	 *
	 * @default -80
	 */
	localX = -80;
	/**
	 * Where the ship has been (`x` relative to the camera, `z` the height), newest first. The
	 * options follow this trail - like in Gradius it only grows while the ship moves, so the
	 * options hold their formation when it stops. Limited to 4 * `OPTION_SPACING` samples.
	 */
	readonly trail: { x: number; z: number }[] = [];
	/**
	 * Cool-down of the main gun. A Timer of the plugin: `delta()` is negative until the time given
	 * to `set()` has passed.
	 */
	private readonly shootTimer = new Timer();
	/** Cool-down of the reflecting laser. */
	private readonly rayTimer = new Timer();
	/**
	 * While this timer runs (`delta()` < 0) the ship blinks and cannot be hurt. Set to 2 seconds
	 * when the ship is spawned.
	 */
	readonly shield = new Timer();

	/**
	 * Adds the animation and raises the shield for the first 2 seconds.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('fly', 0.06, [0, 1]);
		this.shield.set(2);
	}

	/**
	 * Steers the ship with the keys of the scene, records the trail, fires and tests for a crash
	 * into the terrain. Replaces `PlaneEntity.update()` completely: the ship does not use `vx` /
	 * `vz` and is never removed for being off screen.
	 *
	 * @override
	 */
	override update(): void {
		const tick = this.world.system.tick;
		const k = S.keys;
		// Digital input per axis: -1, 0 or 1. dz is positive upwards.
		const dx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
		const dz = (k.W.isDown || k.UP.isDown ? 1 : 0) - (k.S.isDown || k.DOWN.isDown ? 1 : 0);

		// The ship moves inside the window the camera shows
		this.localX = limit(this.localX + dx * this.speed * tick, -VIEW_X + 10, VIEW_X - 10);
		// localX is the center of the ship, pos.x the left edge of its body
		this.pos.x = S.camX + this.localX - this.size.x / 2;
		// Vertically the whole height of the canyon is available
		this.pos.z = limit(this.pos.z + dz * this.speed * tick, 2, TOP - this.height - 2);

		// Record the trail, but only once the ship has moved more than 1.5 units
		const head = this.trail[0];
		if (!head || Math.abs(head.x - this.localX) + Math.abs(head.z - this.pos.z) > 1.5) {
			this.trail.unshift({ x: this.localX, z: this.pos.z });
			if (this.trail.length > OPTION_SPACING * 4) { this.trail.pop(); }
		}

		// Space, Ctrl or a held pointer fire; the Timers hold the rate of fire
		const firing = k.SPACE.isDown || k.CTRL.isDown || this.world.system.scene.input.activePointer.isDown;
		if (firing && this.shootTimer.delta() >= 0) {
			this.shootTimer.set(0.14);
			this.fire();
		}
		// The laser has its own, slower rhythm: every 0.55 seconds at level 1, 0.3 at level 2
		if (firing && S.laser > 0 && this.rayTimer.delta() >= 0) {
			this.rayTimer.set(S.laser > 1 ? 0.3 : 0.55);
			this.fireRays();
		}

		// Blink while the shield is up
		const shielded = this.shield.delta() < 0;
		// tile.quad is the Quad the plugin draws the sprite with; Timer.time is the game clock
		this.tile!.quad.setAlpha(shielded && Math.sin(Timer.time * 40) > 0 ? 0.25 : 1);

		// The shield also protects from the terrain
		if (!shielded && this.hitsTerrain()) {
			this.hit();
			return;
		}
		// Not done for us by PlaneEntity.update(): advance the animation, sync the sprite
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * Fires the main gun: 1 shot at power level 1, 2 parallel shots at level 2 and 2 more diagonal
	 * ones at level 3. Every option adds a shot of its own.
	 */
	private fire(): void {
		const x = this.cx + 8, z = this.pos.z;
		// The map y passed to spawnEntity() is ignored by PlaneEntity; the settings give the start
		// height and the vertical speed
		const shot = (dz: number, vz: number): void => {
			this.world.spawnEntity(Shot, x, 0, { z0: z + dz, vz });
		};
		if (S.power === 1) { shot(0, 0); }
		else { shot(3, 0); shot(-3, 0); }
		if (S.power >= 3) { shot(5, 130); shot(-5, -130); }

		// The options fire along
		for (const pod of S.pods) {
			this.world.spawnEntity(Shot, pod.cx + 6, 0, { z0: pod.pos.z, vz: 0 });
		}
		G.sfx('mg');
	}

	/**
	 * Fires the reflecting laser: two rays, up and down at 45°, that bounce off the canyon. The
	 * ship and every option fire a pair.
	 */
	private fireRays(): void {
		for (const from of [this, ...S.pods]) {
			for (const dir of [1, -1]) {
				this.world.spawnEntity(Ray, from.cx + 8, 0, { z0: from.cz - 3, vx: 300, vz: 300 * dir });
			}
		}
		G.sfx('shoot');
	}

	/**
	 * Destroys the ship, unless it is already destroyed or its shield is up: explosion, a flash of
	 * the whole world, and the scene is told that a ship was lost. Called by whatever hits us: an
	 * Enemy or an Orb in their `check()`, and `update()` for the terrain.
	 */
	hit(): void {
		if (this._killed || this.shield.delta() < 0) { return; }
		this.explode(16);
		// world.flash() lights up the whole 3D world: color, duration in seconds, strength
		this.world.flash(0xffb080, 0.4, 0.8);
		G.sfx('boom');
		this.kill();
		S.shipLost();
	}
}

/**
 * @classdesc
 * The player's shot. Flies to the right, damages the first enemy it touches and ends in a spark at
 * the terrain. Pooled (see `enableEntityPool()` below), as many are fired.
 */
class Shot extends PlaneEntity {
	/** Hit box on the map, in pixels. */
	override size = { x: 8, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 5;
	/** World units per sprite pixel. */
	override scale = 0.55;
	/**
	 * The World calls `check()` while the shot overlaps an entity of type B, an enemy.
	 */
	override checkAgainst = Entity.TYPE.B;
	/** The sprite sheet of the shot. */
	override animSheet = boltSheet;
	/** A dynamic point light: every shot lights the canyon it flies through. */
	override light = { r: 0.9, g: 0.6, b: 0.25, radius: 60 };
	/**
	 * Horizontal speed, in pixels per second. The vertical speed `vz` comes from the spawn
	 * settings.
	 *
	 * @default 520
	 */
	override vx = 520;

	/**
	 * Adds the animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0` and `vz`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('spin', 0.05, [0, 1, 2, 3]);
	}

	/**
	 * Moves the shot and removes it where it hits the terrain or just beyond the right edge of the
	 * screen.
	 *
	 * @override
	 */
	override update(): void {
		super.update();
		// super.update() may have killed the shot already. A spark only where it can be seen.
		if (!this._killed && (this.hitsTerrain() || this.cx > S.camX + VIEW_X + 20)) {
			if (this.cx < S.camX + VIEW_X) { this.world.spawnEntity(Spark, this.cx, PLAY_Y, { z0: this.cz }); }
			this.kill();
		}
	}

	/**
	 * Called by the World while the shot overlaps an enemy: deals 1 damage and ends the shot in a
	 * spark.
	 *
	 * @override
	 *
	 * @param other - The enemy that was hit.
	 */
	override check(other: Entity): void {
		other.receiveDamage(1, this);
		this.world.spawnEntity(Spark, this.cx, PLAY_Y, { z0: this.cz });
		this.kill();
	}
}
// Killed shots are kept and reused by `world.spawnEntity()`, which then calls `reset()` instead of
// `init()`.
enableEntityPool(Shot);

/** Maximum length of one laser beam, in pixels / world units. */
const RAY_LENGTH = 120;
/** Color of the glow around the white core of a laser beam. */
const RAY_GLOW = { r: 0.25, g: 0.75, b: 1 };

/**
 * @classdesc
 * A beam of the reflecting laser: a thin, continuous line that bounces off the floor, the ceiling
 * and the sides of towers, bending at every bounce, and passes through the enemies it hits.
 *
 * The entity itself is the head of the beam. It remembers the corners it went around and draws the
 * line from plain colored Quads - an example of an entity with a completely custom draw(). Pooled,
 * like the Shot.
 */
class Ray extends PlaneEntity {
	/** Hit box of the head on the map, in pixels. */
	override size = { x: 6, y: 8 };
	/** Height of the hit box of the head, in world units. */
	override height = 6;
	/** The World calls `check()` while the head overlaps an enemy (type B). */
	override checkAgainst = Entity.TYPE.B;
	/**
	 * The sprite of this sheet is never drawn, as `draw()` is replaced. The sheet is only needed so
	 * the entity lives in a sector: without one the entity has no `tile`, and the plugin only
	 * enters entities with a tile into its culling sectors, which call `draw()`.
	 */
	override animSheet = raySheet; // Not drawn; only needed so the entity lives in a sector
	/** A dynamic point light at the head of the beam. */
	override light = { r: 0.2, g: 0.6, b: 0.9, radius: 55 };
	/**
	 * How often the beam was reflected so far. It ends at the 6th bounce.
	 *
	 * @default 0
	 */
	bounces = 0;
	/**
	 * The `id` of the entity hit last, so that an enemy is only damaged once while the head passes
	 * through it; 0 = none yet.
	 *
	 * @default 0
	 */
	private lastHit = 0;
	/**
	 * The tail end and all corners of the beam as x, z pairs (map x in pixels, height in world
	 * units), the tail end first; the head is the entity.
	 */
	private readonly points: number[] = [];
	/**
	 * The Quads the beam is drawn with: two per straight piece, created when first needed and then
	 * reused.
	 */
	private readonly quads: Quad[] = [];

	/**
	 * Adds the (invisible) animation and starts the beam: the tail end is where the head is.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0`, `vx` and `vz`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.points.push(this.cx, this.cz);
	}

	/**
	 * Restarts a pooled beam. `Entity.reset()` only restores the position and the settings, so the
	 * state of the previous flight has to be cleared here.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0`, `vx` and `vz`.
	 */
	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.bounces = 0;
		this.lastHit = 0;
		this.points.length = 0;
		this.points.push(this.cx, this.cz);
	}

	/**
	 * Moves the head, reflects it off the terrain and shortens the tail. Replaces
	 * `PlaneEntity.update()`: the beam has its own rules for leaving the screen.
	 *
	 * @override
	 */
	override update(): void {
		// The position before the move, to be able to undo the move on one axis
		const ox = this.pos.x, oz = this.pos.z;
		this.move();

		if (this.hitsTerrain()) {
			// Which way to reflect? Undo the vertical part of the move: if we
			// are still inside, we ran into the side of something.
			const nz = this.pos.z;
			this.pos.z = oz;
			if (this.hitsTerrain()) {
				this.vx = -this.vx;
				this.pos.x = ox;
				this.pos.z = nz;
				if (this.hitsTerrain()) {
					// A corner: turn around completely
					this.vz = -this.vz;
					this.pos.z = oz;
				}
			}
			else {
				this.vz = -this.vz;
			}
			// The beam bends here
			this.points.push(this.cx, this.cz);
			if (++this.bounces > 5) {
				this.kill();
				return;
			}
		}

		// Left the canyon, or so far off screen that not even the tail can be seen
		if (this.pos.z > TOP + 12 || this.pos.z < -12 || Math.abs(this.cx - S.camX) > VIEW_X + RAY_LENGTH) {
			this.kill();
			return;
		}
		this.trimTail();
		this.updateQuad();
	}

	/**
	 * Shortens the beam from its tail end, so it never gets longer than RAY_LENGTH.
	 */
	private trimTail(): void {
		const p = this.points;
		// The length of the beam: from the head to the last corner, then from corner to corner back
		// to the tail end
		let length = Math.hypot(this.cx - p[p.length - 2], this.cz - p[p.length - 1]);
		for (let i = p.length - 2; i >= 2; i -= 2) {
			length += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
		}

		let excess = length - RAY_LENGTH;
		while (excess > 0) {
			// Next point after the tail: a corner, or the head
			const nx = p.length > 2 ? p[2] : this.cx, nz = p.length > 2 ? p[3] : this.cz;
			const d = Math.hypot(nx - p[0], nz - p[1]);
			if (d <= excess && p.length > 2) {
				p.splice(0, 2); // The tail passed this corner
				excess -= d;
			}
			else {
				// Move the tail end towards that point by what is still too much
				const k = d > 0 ? Math.min(excess / d, 1) : 0;
				p[0] += (nx - p[0]) * k;
				p[1] += (nz - p[1]) * k;
				break;
			}
		}
	}

	/**
	 * Draws the beam: a quad for the glow and one for the core, per straight piece. The plugin
	 * calls this instead of drawing the sprite; `renderer.pushQuad()` copies the Quad into the
	 * current batch, so plain Quads can be drawn from here every frame.
	 *
	 * @override
	 *
	 * @param renderer - The Renderer of the plugin to draw with.
	 */
	override draw(renderer: Renderer): void {
		const p = this.points;
		// The yaw of the camera: the quads face it, like the billboard sprites do
		const yaw = this.world.system.camera.rotation[1];
		let q = 0;
		// One piece per stored point: from that point to the next one, or to the head
		for (let i = 0; i < p.length; i += 2) {
			const x1 = p[i], z1 = p[i + 1];
			const last = i + 2 >= p.length;
			const x2 = last ? this.cx : p[i + 2], z2 = last ? this.cz : p[i + 3];
			const length = Math.hypot(x2 - x1, z2 - z1);
			if (length < 0.5) { continue; }

			// Layer 0 is the wide glow, layer 1 the thin core
			for (let layer = 0; layer < 2; layer++) {
				// A Quad without a texture is drawn plain white
				const quad = this.quads[q] || (this.quads[q] = new Quad());
				q++;
				// A little overlap hides the gaps at the corners
				quad.setSize(length + (layer ? 0.8 : 2.4), layer ? 0.9 : 2.6);
				// Quads are positioned in GL space: x = map x, y = up, z = map y. Heights are
				// measured from the base floor, which is half a tile below y = 0. The core is 0.5
				// further north on the map than the glow.
				quad.setPosition((x1 + x2) / 2, (z1 + z2) / 2 - TILESIZE / 2, PLAY_Y - layer * 0.5);
				// Turned around z into the direction of the piece first, then around y to the
				// camera
				quad.setRotation(0, yaw, Math.atan2(z2 - z1, x2 - x1));
				// The core keeps the white of a new Quad
				if (layer === 0) { quad.setColor(RAY_GLOW); }
				renderer.pushQuad(quad);
			}
		}
	}

	/**
	 * Called by the World while the head overlaps an enemy: deals 1 damage. The beam is not stopped
	 * by it.
	 *
	 * @override
	 *
	 * @param other - The enemy the head is passing through.
	 */
	override check(other: Entity): void {
		// Passes through, but hits each enemy only once in a row
		if (other.id !== this.lastHit) {
			this.lastHit = other.id;
			other.receiveDamage(1, this);
		}
	}
}
// Rays are pooled as well. Their Quads and the `points` array are reused with them.
enableEntityPool(Ray);

/**
 * @classdesc
 * An option: follows the ship's trail and fires whenever the ship does. Indestructible: it has no
 * `type`, so nothing checks against it. The scene keeps the options in `ShmupScene.pods`; losing a
 * ship costs one of them.
 */
class OptionPod extends PlaneEntity {
	/** Size on the map, in pixels. */
	override size = { x: 8, y: 8 };
	/** Height of the body, in world units. */
	override height = 7;
	/** World units per sprite pixel. */
	override scale = 0.6;
	/** The sprite sheet of the option. */
	override animSheet = podSheet;
	/** A dynamic point light, a little weaker than the ship's. */
	override light = { r: 0.7, g: 0.4, b: 0.1, radius: 50 };
	/**
	 * Position in the formation: 0 = directly behind the ship, 1 = behind the first option, ... Set
	 * through the spawn settings.
	 *
	 * @default 0
	 */
	index = 0;

	/**
	 * Adds the animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0` and `index`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('glow', 0.1, [0, 1]);
	}

	/**
	 * Moves the option towards its place on the trail of the ship, or lets it scroll along with the
	 * camera while there is no ship. Replaces `PlaneEntity.update()`.
	 *
	 * @override
	 */
	override update(): void {
		const ship = S.ship;
		if (ship && !ship._killed && ship.trail.length) {
			// Our sample on the trail: OPTION_SPACING samples behind the ship per place in the
			// formation, or the oldest one while the trail is still short
			const p = ship.trail[Math.min((this.index + 1) * OPTION_SPACING, ship.trail.length - 1)];
			// Ease towards the trail position, so new options glide into place
			const k = Math.min(1, this.world.system.tick * 18);
			// The trail is stored relative to the camera, so add the scroll position
			const tx = S.camX + p.x - this.size.x / 2;
			this.pos.x += (tx - this.pos.x) * k;
			this.pos.z += (p.z - this.pos.z) * k;
		}
		else {
			this.pos.x += SCROLL_SPEED * this.world.system.tick; // Wait for the next ship
		}
		this.currentAnim!.update();
		this.updateQuad();
	}
}

/**
 * @classdesc
 * Base of all enemies: they hurt the ship on touch and score when shot down. Enemies are of type B,
 * which is what the player's Shot and Ray check against. Subclasses set size, health, score and
 * sprite and override `move()` for their flight pattern.
 */
class Enemy extends PlaneEntity {
	/** The group the player's Shot and Ray check against. */
	override type = Entity.TYPE.B;
	/** The World calls `check()` while the enemy overlaps the ship (type A). */
	override checkAgainst = Entity.TYPE.A;
	/**
	 * Points the player gets for shooting the enemy down.
	 *
	 * @default 100
	 */
	score = 100;
	/**
	 * The normal tint of the sprite, restored after the flash of a hit. Components from 0 to 1.
	 */
	protected color = { r: 1, g: 1, b: 1 };
	/**
	 * Time left of the flash after a hit, in seconds; 0 = not flashing.
	 *
	 * @default 0
	 */
	private flash = 0;

	/**
	 * Ends the flash of a hit when its time is up, then moves the enemy as every PlaneEntity.
	 *
	 * @override
	 */
	override update(): void {
		if (this.flash > 0 && (this.flash -= this.world.system.tick) <= 0) {
			this.tile!.quad.setColor(this.color);
		}
		super.update();
	}

	/**
	 * Lets the sprite flash for 0.07 seconds and plays a sound, then takes the damage:
	 * `Entity.receiveDamage()` subtracts it from `health` and kills the entity at 0.
	 *
	 * @override
	 *
	 * @param amount - The damage, in health points.
	 * @param from - Optional. The entity that caused the damage.
	 */
	override receiveDamage(amount: number, from?: Entity): void {
		this.flash = 0.07;
		// Quad colors are clamped to 0..1: this is plain white, i.e. no tint
		this.tile!.quad.setColor({ r: 3, g: 3, b: 3 });
		G.sfx('hit');
		super.receiveDamage(amount, from);
	}

	/**
	 * Removes the enemy. If it was shot down - not just removed for leaving the screen - it
	 * explodes and the scene counts it.
	 *
	 * @override
	 */
	override kill(): void {
		if (this._killed) { return; }
		// Only count enemies that were shot, not those that left the screen
		if (this.health <= 0) {
			this.explode();
			S.enemyDown(this);
			G.sfx('pop');
		}
		super.kill();
	}

	/**
	 * Called by the World while the enemy overlaps the ship: the ship is hit, the enemy lives on.
	 *
	 * @override
	 *
	 * @param other - The entity of type A that was touched; only the Ship has this type.
	 */
	override check(other: Entity): void {
		(other as Ship).hit();
	}
}

/**
 * @classdesc
 * Drifts in from the right on a sine wave. The scene spawns them in groups of four, each with a
 * different `phase`.
 */
class Drifter extends Enemy {
	/** Hit box on the map, in pixels. */
	override size = { x: 18, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 18;
	/** World units per sprite pixel. */
	override scale = 0.9;
	/** Takes two hits of the main gun. */
	override health = 2;
	/** The sprite sheet shared by Drifter, Diver and Boss. */
	override animSheet = wispSheet;
	/**
	 * Horizontal speed in pixels per second: slowly to the left.
	 *
	 * @default -45
	 */
	override vx = -45;
	/**
	 * Phase offset of the sine wave, in radians. Set through the spawn settings.
	 *
	 * @default 0
	 */
	phase = 0;
	/**
	 * The height the sine wave swings around: the `z0` the drifter was spawned with.
	 *
	 * @default 0
	 */
	private baseZ = 0;

	/**
	 * Adds the animation and remembers the start height.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0` and `phase`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.08, [0, 1, 2, 3, 4, 5]);
		this.baseZ = this.z0;
	}

	/**
	 * Moves to the left and sets the height from the sine wave: 18 units up and down, about one
	 * swing every 2 seconds.
	 *
	 * @override
	 */
	override move(): void {
		super.move();
		this.pos.z = this.baseZ + Math.sin(Timer.time * 3 + this.phase) * 18;
	}
}

/**
 * @classdesc
 * Homes in on the ship's height. A small, fast, red-tinted wisp.
 */
class Diver extends Enemy {
	/** Hit box on the map, in pixels. */
	override size = { x: 16, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 16;
	/** World units per sprite pixel. */
	override scale = 0.75;
	/** One hit is enough. */
	override health = 1;
	/** Points for shooting it down. */
	override score = 150;
	/** The sprite sheet shared by Drifter, Diver and Boss. */
	override animSheet = wispSheet;
	/**
	 * Horizontal speed in pixels per second: quickly to the left.
	 *
	 * @default -95
	 */
	override vx = -95;
	/** A red tint tells the Diver apart from the Drifter, which uses the same sprite. */
	protected override color = { r: 1, g: 0.45, b: 0.4 };

	/**
	 * Adds the animation and tints the sprite.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.05, [0, 1, 2, 3, 4, 5]);
		this.tile!.quad.setColor(this.color);
	}

	/**
	 * Steers towards the height of the ship while the ship is still ahead (to the left), then
	 * moves.
	 *
	 * @override
	 */
	override move(): void {
		const ship = S.ship;
		if (ship && !ship._killed && this.cx > ship.cx) {
			// The further off, the faster: 3 units per second per unit of distance, at most 60
			this.vz = limit((ship.cz - this.cz) * 3, -60, 60);
		}
		super.move();
	}
}

/**
 * @classdesc
 * Sits on the ground and fires aimed shots.
 */
class Turret extends Enemy {
	/** Hit box on the map, in pixels. */
	override size = { x: 22, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 18;
	/** World units per sprite pixel. */
	override scale = 1;
	/** Takes three hits of the main gun. */
	override health = 3;
	/** Points for shooting it down. */
	override score = 250;
	/**
	 * Unlike everything else in the play plane the turret is tinted by the light map, like the
	 * ground it is a part of.
	 *
	 * @default true
	 */
	override dynamicLight = true;
	/** The sprite sheet of the turret. */
	override animSheet = turretSheet;
	/**
	 * Time until the next shot. The first one is fired 1 to 2 seconds after the turret was spawned,
	 * so that turrets do not fire in sync.
	 */
	private readonly fireTimer = new Timer(1 + Math.random());

	/**
	 * Adds the animation and puts the turret on the floor, whatever its `z0`.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.pos.z = this.world.getFloorHeight(this.cx, PLAY_Y);
	}

	/**
	 * The turret stays where it is (no `super.move()`); this per frame hook is used to fire
	 * instead: an orb every 1.9 seconds, aimed at the ship, while the turret is on screen.
	 *
	 * @override
	 */
	override move(): void {
		const ship = S.ship;
		if (ship && !ship._killed && this.fireTimer.delta() >= 0 && Math.abs(this.cx - S.camX) < VIEW_X) {
			this.fireTimer.set(1.9);
			// From the top of the turret (18 units up) towards the center of the ship
			S.fireOrb(this.cx - 6, this.pos.z + 18, Math.atan2(ship.cz - this.pos.z - 18, ship.cx - this.cx), 105);
		}
	}
}

/** How many path samples lie between two segments of a worm. */
const WORM_SPACING = 7;

/**
 * @classdesc
 * The head of a worm. It weaves through the canyon - and right through the terrain - dragging a
 * chain of armoured segments behind it that follow the exact path the head took. Only the head can
 * be hurt; when it dies, the whole worm goes up segment by segment.
 */
class Worm extends Enemy {
	/** Hit box on the map, in pixels. */
	override size = { x: 20, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 20;
	/** World units per sprite pixel. */
	override scale = 0.8;
	/** Takes eight hits of the main gun. */
	override health = 8;
	/** Points for shooting it down. */
	override score = 800;
	/** The sprite sheet shared by the head and the segments. */
	override animSheet = wormSheet;
	/** A dynamic point light: a green glow around the head. */
	override light = { r: 0.3, g: 0.7, b: 0.2, radius: 80 };
	/**
	 * Horizontal speed in pixels per second, to the left.
	 *
	 * @default -55
	 */
	override vx = -55;
	/**
	 * Stay alive until the tail has left the screen, too.
	 *
	 * @default 220
	 */
	override offscreen = 220;
	/**
	 * Number of body segments.
	 *
	 * @default 9
	 */
	length = 9;
	/**
	 * The path of the head as x, z pairs (map x of its center in pixels, its `pos.z`), newest
	 * first. One sample is added per frame; only as many as the last segment needs are kept.
	 */
	readonly path: number[] = [];
	/** The body segments, from the one behind the head to the tail. */
	private readonly segments: WormSegment[] = [];
	/**
	 * The height the worm weaves around: the `z0` it was spawned with.
	 *
	 * @default 0
	 */
	private baseZ = 0;
	/**
	 * The time on the game clock (`Timer.time`, in seconds) at which the worm was created; its wave
	 * starts from there.
	 */
	private readonly born = Timer.time;

	/**
	 * Adds the animation and spawns the segments, all at the position of the head; they fall into
	 * line as the head moves on.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('head', 1, [0]);
		this.baseZ = this.z0;
		for (let i = 0; i < this.length; i++) {
			// Each segment is an entity of its own, with its own hit box; the settings tell it its
			// head and its place in the chain
			this.segments.push(this.world.spawnEntity(WormSegment, x, 0, { z0: this.z0, head: this, index: i }));
		}
	}

	/**
	 * Moves to the left on a wave and records the path for the segments. The terrain is ignored.
	 *
	 * @override
	 */
	override move(): void {
		super.move();
		// A big, slow wave with a faster wiggle on top
		const t = Timer.time - this.born;
		// pos.z is replaced, not added to; kept inside the canyon
		this.pos.z = limit(this.baseZ + Math.sin(t * 1.7) * 52 + Math.sin(t * 4.1) * 8, 4, TOP - 24);

		// Two numbers per sample; drop what even the last segment no longer needs
		this.path.unshift(this.cx, this.pos.z);
		this.path.length = Math.min(this.path.length, (this.length + 1) * WORM_SPACING * 2);
	}

	/**
	 * Removes the head and, with it, the body: if the head was shot down the segments burst one
	 * after the other, otherwise (the worm left the screen) they are simply removed.
	 *
	 * @override
	 */
	override kill(): void {
		if (this._killed) { return; }
		// Enemy.kill() below does the scoring; health tells why we are being removed
		const shot = this.health <= 0;
		super.kill();
		// The body follows: one segment after the other if the head was shot
		this.segments.forEach((segment, i) => {
			// A timer event of the Phaser scene: 70 milliseconds from segment to segment
			if (shot) { S.time.delayedCall(70 * (i + 1), () => segment.burst()); }
			else { segment.kill(); }
		});
	}
}

/**
 * @classdesc
 * A segment of a worm's body: deadly to touch, immune to shots. It has no movement of its own, but
 * follows the path of its head.
 */
class WormSegment extends Enemy {
	/** Hit box on the map, in pixels. */
	override size = { x: 16, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 16;
	/** World units per sprite pixel, before the taper. */
	override scale = 0.7;
	/** The sprite sheet shared with the head. */
	override animSheet = wormSheet;
	/** The head this segment belongs to. Set through the spawn settings. */
	head!: Worm;
	/**
	 * Place in the chain: 0 = directly behind the head. Set through the spawn settings.
	 *
	 * @default 0
	 */
	index = 0;

	/**
	 * Adds the animation and shrinks the sprite towards the tail.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0`, `head`, `index`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('body', 1, [1]);
		// The tail tapers off
		// From the full size down to 65 %. Only the sprite (32 pixel frames) is resized, not the
		// hit box.
		const taper = 1 - (this.index / this.head.length) * 0.35;
		this.tile!.quad.setSize(32 * this.scale * taper, 32 * this.scale * taper);
	}

	/**
	 * Puts the segment on the path of the head. Replaces `Enemy.update()`: a segment never flashes
	 * and is never removed for being off screen; its head takes care of it.
	 *
	 * @override
	 */
	override update(): void {
		// Follow the head's path; no movement of our own
		const path = this.head.path;
		// WORM_SPACING samples (of 2 numbers each) per place in the chain; the oldest sample while
		// the path is still short
		const i = Math.min((this.index + 1) * WORM_SPACING * 2, path.length - 2);
		if (i >= 0) {
			this.pos.x = path[i] - this.size.x / 2;
			// The path holds the bottom of the head. A segment is 4 units less high: + 2 centers
			// it.
			this.pos.z = path[i + 1] + 2;
		}
		this.updateQuad();
	}

	/**
	 * Shots bounce off the armour: no damage, just a sound.
	 *
	 * @override
	 */
	override receiveDamage(): void {
		G.sfx('empty');
	}

	/**
	 * Lets the segment go up in a small explosion. Called by the head, with a delay, when the head
	 * was shot down. Uses the `kill()` of the base class, like any enemy that is removed without
	 * being shot: no score.
	 */
	burst(): void {
		if (this._killed) { return; }
		this.explode(3);
		G.sfx('hit');
		super.kill();
	}
}

/**
 * @classdesc
 * The big one at the end of the canyon: a giant wisp that sways up and down on the right side of
 * the screen, fires volleys of orbs and sends out Divers. Shooting it down ends the game.
 */
class Boss extends Enemy {
	/** Hit box on the map, in pixels. */
	override size = { x: 56, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 64;
	/** World units per sprite pixel: the 32 pixel wisp becomes 83 units high. */
	override scale = 2.6;
	/**
	 * Health points. The health bar of the scene assumes this value as the maximum.
	 *
	 * @default 70
	 */
	override health = 70;
	/** Points for shooting it down. */
	override score = 5000;
	/** The sprite sheet shared by Drifter, Diver and Boss. */
	override animSheet = wispSheet;
	/** A strong, violet dynamic point light. */
	override light = { r: 0.8, g: 0.3, b: 1, radius: 200 };
	/** Time until the next volley of orbs; the first one comes 2 seconds after the spawn. */
	private readonly fireTimer = new Timer(2);
	/** Time until the next pair of Divers; the first one comes 5 seconds after the spawn. */
	private readonly spawnTimer = new Timer(5);
	/**
	 * Number of volleys fired so far; odd and even ones differ.
	 *
	 * @default 0
	 */
	private volley = 0;

	/**
	 * Adds the animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.1, [0, 1, 2, 3, 4, 5]);
	}

	/**
	 * Slides the boss to its place, lets it sway and - while there is a ship and the boss is on
	 * screen - fires and spawns Divers.
	 *
	 * @override
	 */
	override move(): void {
		// Slide in, then hover on the right side of the screen
		const targetX = S.camX + 88;
		// At most 90 pixels per second towards the target
		this.pos.x += limit(targetX - this.cx, -90 * this.world.system.tick, 90 * this.world.system.tick);
		// The bottom of the body sways between 8 and 88 units
		this.pos.z = 48 + Math.sin(Timer.time * 1.1) * 40;

		const ship = S.ship;
		// Hold fire while there is no ship and until the boss is on screen
		if (!ship || ship._killed || this.cx > S.camX + VIEW_X) { return; }

		if (this.fireTimer.delta() >= 0) {
			// Alternate between a fan and an aimed burst
			this.volley++;
			// Faster once the health is below 30
			this.fireTimer.set(this.health < 30 ? 0.9 : 1.3);
			const aim = Math.atan2(ship.cz - this.cz, ship.cx - this.cx);
			// Odd volleys: 5 slow orbs in a wide fan. Even ones: 3 fast orbs close together. Both
			// are centered on the direction to the ship.
			const n = this.volley % 2 ? 5 : 3;
			for (let i = 0; i < n; i++) {
				const spread = this.volley % 2 ? 0.28 : 0.1;
				S.fireOrb(this.cx - 26, this.cz, aim + (i - (n - 1) / 2) * spread, this.volley % 2 ? 95 : 140);
			}
		}
		if (this.spawnTimer.delta() >= 0) {
			// Escorts: one Diver above, one below
			this.spawnTimer.set(4.5);
			this.world.spawnEntity(Diver, this.cx, 0, { z0: this.cz + 20 });
			this.world.spawnEntity(Diver, this.cx, 0, { z0: this.cz - 20 });
		}
	}

	/**
	 * A much bigger bang than that of the other enemies: 6 explosions scattered over the body, 40
	 * sparks and a long flash of the whole world. Called by `Enemy.kill()`; the count parameter of
	 * the base class is not used.
	 *
	 * @override
	 */
	override explode(): void {
		for (let i = 0; i < 6; i++) {
			this.world.spawnEntity(Explosion, this.cx + (Math.random() - 0.5) * 60, PLAY_Y, {
				z0: this.cz - 16 + (Math.random() - 0.5) * 60
			});
		}
		for (let i = 0; i < 40; i++) { this.world.spawnEntity(Spark, this.cx, PLAY_Y, { z0: this.cz }); }
		this.world.flash(0xe0b0ff, 1.2, 2);
		G.sfx('boom');
	}
}

/**
 * @classdesc
 * An enemy shot. Hurts the ship, cannot be shot down: it has no `type`, so the player's shots do
 * not check against it. Fired through `ShmupScene.fireOrb()`; pooled.
 */
class Orb extends PlaneEntity {
	/** Hit box on the map, in pixels. */
	override size = { x: 8, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 8;
	/** World units per sprite pixel: the orb is drawn at 12 x 12 units. */
	override scale = 1;
	/** The World calls `check()` while the orb overlaps the ship (type A). */
	override checkAgainst = Entity.TYPE.A;
	/** The sprite sheet of the orb. */
	override animSheet = orbSheet;

	/**
	 * Adds the animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0`, `vx` and `vz`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('pulse', 0.08, [0, 1]);
	}

	/**
	 * Moves the orb and removes it where it hits the terrain.
	 *
	 * @override
	 */
	override update(): void {
		super.update();
		if (!this._killed && this.hitsTerrain()) { this.kill(); }
	}

	/**
	 * Called by the World while the orb overlaps the ship: hits the ship and disappears.
	 *
	 * @override
	 *
	 * @param other - The entity of type A that was hit; only the Ship has this type.
	 */
	override check(other: Entity): void {
		(other as Ship).hit();
		this.kill();
	}
}
// Killed orbs are kept and reused by `world.spawnEntity()`.
enableEntityPool(Orb);

/**
 * What a capsule gives: the values of `PowerUp.kind`. The value is also the frame of the capsule on
 * its sprite sheet.
 */
const CAPSULE = { POWER: 0, OPTION: 1, LASER: 2 } as const;

/**
 * @classdesc
 * A capsule left behind by enemies: more firepower, an option or the reflecting laser. It drifts
 * slowly to the left and is collected by touching it.
 */
class PowerUp extends PlaneEntity {
	/** Hit box on the map, in pixels. */
	override size = { x: 16, y: 8 };
	/** Height of the hit box, in world units. */
	override height = 16;
	/** World units per sprite pixel. */
	override scale = 1;
	/** The World calls `check()` while the capsule overlaps the ship (type A). */
	override checkAgainst = Entity.TYPE.A;
	/** The sprite sheet of the capsules, one frame per kind. */
	override animSheet = capsuleSheet;
	/**
	 * Horizontal speed in pixels per second: slowly to the left.
	 *
	 * @default -25
	 */
	override vx = -25;
	/**
	 * What the capsule gives, a `CAPSULE` value. Set through the spawn settings.
	 */
	kind: number = CAPSULE.POWER;

	/**
	 * Sets up sprite and light for the kind of the capsule.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0` and `kind`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.setKind();
	}

	/**
	 * The same as `init()`, for a reused instance. Only called if pooling is enabled for the class,
	 * which this file does not do.
	 *
	 * @override
	 *
	 * @param x - Map x of the horizontal center, in pixels.
	 * @param y - Ignored, see `PlaneEntity.init()`.
	 * @param settings - Optional. Properties to copy onto the entity: `z0` and `kind`.
	 */
	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.setKind();
	}

	/**
	 * Shows the frame of the capsule's kind and gives the capsule a light in a matching color.
	 */
	private setKind(): void {
		// Start over without animations, so that addAnim() makes the new one the current one
		this.anims = {};
		this.currentAnim = null;
		this.addAnim('idle', 1, [this.kind]);
		// Yellow for power, orange for an option, blue for the laser
		const c = [[0.8, 0.7, 0.2], [0.8, 0.4, 0.15], [0.2, 0.6, 0.8]][this.kind];
		this.light = { r: c[0], g: c[1], b: c[2], radius: 70 };
	}

	/**
	 * Drifts to the left and keeps the capsule at least 6 units above the floor.
	 *
	 * @override
	 */
	override move(): void {
		super.move();
		// Bob a little, but stay clear of the terrain
		const floor = this.world.getFloorHeight(this.cx, PLAY_Y) + 6;
		if (this.pos.z < floor) { this.pos.z = floor; }
	}

	/**
	 * Called by the World while the capsule overlaps the ship: the scene applies the power-up and
	 * the capsule disappears.
	 *
	 * @override
	 */
	override check(): void {
		S.collect(this.kind);
		this.kill();
	}
}

// ---------------------------------------------------------------------------

/**
 * The keys of the game, as created by Phaser's `addKeys()`: WASD or the cursor keys steer, Space or
 * Ctrl fire.
 */
type Keys = Record<
	'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SPACE' | 'CTRL', Phaser.Input.Keyboard.Key
>;
/**
 * A group of enemies waiting for the camera: `spawn()` is called once the view comes close to the
 * map x (in pixels) `x`.
 */
type Wave = { x: number; spawn: () => void };

/**
 * @classdesc
 * The scene of the shoot 'em up. It sets up the plugin, builds the canyon as a level with a height
 * map, scrolls the side view camera along it and spawns the waves of enemies. It also holds the
 * state of the game (score, ships, power-ups), which the entities reach through the module variable
 * `S`, and shows it with ordinary Phaser texts.
 */
export class ShmupScene extends DioramaScene {
	/**
	 * Map x the camera is centered on, in pixels; scrolls to the right.
	 *
	 * @default 0
	 */
	camX = 0;
	/** The profile of the canyon the current level was built from. */
	terrain!: Terrain;
	/** The keys the Ship reads. */
	keys!: Keys;
	/**
	 * The player's ship; a destroyed ship stays here (with `_killed` set) until the next one is
	 * spawned.
	 *
	 * @default null
	 */
	ship: Ship | null = null;
	/**
	 * Level of the main gun, 1 to 3.
	 *
	 * @default 1
	 */
	power = 1;
	/** The options that follow the ship, at most 2; in the order of their `index`. */
	pods: OptionPod[] = [];
	/**
	 * Level of the reflecting laser, 0 (none) to 2.
	 *
	 * @default 0
	 */
	laser = 0;

	/**
	 * The points scored in the current game.
	 *
	 * @default 0
	 */
	private score = 0;
	/**
	 * Number of capsules dropped so far; decides the kind of the next one.
	 *
	 * @default 0
	 */
	private drops = 0;
	/**
	 * The floating text of the capsule collected last, while it is shown.
	 *
	 * @default null
	 */
	private notice: Phaser.GameObjects.Text | null = null;
	/**
	 * Ships left, including the one in play.
	 *
	 * @default 3
	 */
	private lives = 3;
	/**
	 * Number of enemies shot down; every fifth one leaves a capsule.
	 *
	 * @default 0
	 */
	private kills = 0;
	/**
	 * True once the game is lost or won; Space then starts a new one.
	 *
	 * @default false
	 */
	private over = false;
	/** The waves that were not spawned yet, sorted by their map x. */
	private waves: Wave[] = [];
	/**
	 * The boss, from the moment it is spawned until it is shot down.
	 *
	 * @default null
	 */
	private boss: Boss | null = null;
	/**
	 * Runs while the game waits to spawn the next ship after one was lost.
	 *
	 * @default null
	 */
	private respawn: Timer | null = null;

	/** Phaser text with the score, ships and power-ups at the top of the screen. */
	private hud!: Phaser.GameObjects.Text;
	/** Large Phaser text in the middle of the screen: warning, game over, cleared. */
	private banner!: Phaser.GameObjects.Text;
	/** Phaser Graphics the health bar of the boss is drawn with. */
	private bossBar!: Phaser.GameObjects.Graphics;

	/**
	 * Creates the scene with the key `shmup`.
	 */
	constructor() {
		super('shmup');
	}

	/**
	 * Called by Phaser when the scene starts: sets up the 3D view and the world of the plugin, the
	 * keys, the HUD and the scrolling, then starts the first game.
	 */
	create(): void {
		S = this;
		// Sets up the plugin for this scene. The narrow field of view (45 degrees, vertical)
		// flattens the perspective; VIEW_X and EYE are made for it.
		const diorama = setupDiorama(this.diorama, { fov: 45 });
		const world = diorama.world;
		// The sound effects of the demo, played by the entities through G.sfx()
		G.sfx = createSfx(this);

		// Makes the classes known to the world under these names
		world.registerEntities({
			Ship, Shot, Ray, OptionPod, Drifter, Diver, Turret, Worm, WormSegment, Boss, Orb, PowerUp, Spark, Explosion
		});
		world.gravity = 6; // For the debris (spark particles) only
		// The warning lights in the industrial tileset blink (tile numbers are zero based)
		world.backgroundAnims = {
			'tiles-industrial': { [TILE.RUNE - 1]: new Animation(null, 0.18, [3, 4, 5, 4]) }
		};
		// A panorama behind the world, seen wherever there is no ceiling: the open stretches
		world.sky = new Sky(diorama.image('sky'));
		// Background color (r, g, b from 0 to 1) and a fog in a similar color, which fades the
		// scenery between a depth of 240 and 620 world units
		world.clearColor = [0.03, 0.05, 0.1];
		diorama.renderer.setFog(0x0a1424, 240, 620);

		// Space also restarts the game when it is over
		this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,CTRL') as Keys;
		this.input.keyboard!.on('keydown-SPACE', () => { if (this.over) { this.startLevel(); } });

		// The 3D view is a normal Phaser Image; other game objects go on top of it as the HUD
		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f0f4ff', stroke: '#000', strokeThickness: 4 };
		this.hud = this.add.text(12, 10, '', style);
		this.banner = this.add.text(this.scale.width / 2, this.scale.height / 2 - 30, '', {
			...style, fontSize: '34px', align: 'center'
		}).setOrigin(0.5);
		this.bossBar = this.add.graphics();

		// Scroll before the world (and with it all entities) is updated
		this.events.on(Phaser.Scenes.Events.PRE_UPDATE, this.scroll, this);
		this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
			this.events.off(Phaser.Scenes.Events.PRE_UPDATE, this.scroll, this);
		});

		this.startLevel();
	}

	/**
	 * Starts a new game: builds and loads the canyon, resets the state, prepares the waves and
	 * spawns the ship. Loading a level removes all entities of the previous one.
	 */
	private startLevel(): void {
		const world = this.diorama.world;
		const t = (this.terrain = createTerrain());

		// Build the canyon as an ASCII map plus height rectangles, one per tile:
		// row 0 is the back wall, rows 1-2 scenery, row 3 the play plane and
		// rows 4-6 the flat foreground the camera flies over.
		const lamps = 'ocv';
		const rows: string[] = [];
		const floorHeights: Rect[] = [], ceilingHeights: Rect[] = [];
		for (let y = 0; y < 8; y++) {
			let row = '';
			for (let x = 0; x < WIDTH; x++) {
				// The outer ring of tiles is solid wall
				const edge = y === 0 || y === 7 || x === 0 || x === WIDTH - 1;
				const cave = !t.open[x];
				// Walls: pipes, with hazard panels ('M') and blinking warning lights ('R') in between
				if (edge) { row += x % 9 === 4 ? 'M' : x % 9 === 8 ? 'R' : '#'; }
				// Caves: floor, with a grate in every 5th column, and in row 2 a lamp every 7th
				// column (warm, cyan and violet in turn). Cave tiles get a ceiling.
				else if (cave) { row += y === 2 && x % 7 === 3 ? lamps[Math.floor(x / 7) % 3] : x % 5 === 2 ? ',' : '.'; }
				// Open stretches: '*' = no ceiling and lit by the sky, '_' = no ceiling and dark
				// (the foreground)
				else { row += y > PLAY_ROW ? '_' : '*'; }

				if (!edge) {
					// Only the play row carries the terrain. The scenery behind it
					// is lower and its ceiling higher, so that hills and
					// stalactites stand out clearly against the background.
					const behind = PLAY_ROW - y;
					const f = y > PLAY_ROW ? 0 : Math.max(t.floor[x] - behind, 0);
					const c = y === PLAY_ROW ? t.ceiling[x] : 7;
					// One rectangle of a single tile each: [x1, y1, x2, y2, value], in steps of 16
					// units
					floorHeights.push([x, y, x, y, f]);
					ceilingHeights.push([x, y, x, y, cave ? c : 1]);
				}
			}
			rows.push(row);
		}
		// buildLevel() of the demo turns the map into level data with 'heights' and
		// 'ceilingHeights' layers, from which the plugin builds its height map and geometry
		world.loadLevel(buildLevel({ map: rows, floorHeights, ceilingHeights, tileset: 'tiles-industrial' }).level);

		// Reset the camera and the state of the game
		this.camX = 2.5 * TILESIZE;
		this.score = 0;
		this.lives = 3;
		this.kills = 0;
		this.power = 1;
		this.pods = [];
		this.laser = 0;
		this.drops = 0;
		this.over = false;
		this.boss = null;
		this.respawn = null;
		this.banner.setText('');
		this.createWaves();
		this.spawnShip();
	}

	/**
	 * Creates the waves of enemies for the whole canyon, sorted by the map x at which they appear,
	 * and the boss at its end.
	 */
	private createWaves(): void {
		const world = this.diorama.world, t = this.terrain;
		this.waves = [];
		/**
		 * Adds a wave that is spawned when the given tile column comes into view. `spawn` gets the
		 * map x of the left edge of that column, in pixels.
		 */
		const add = (tile: number, spawn: (x: number) => void): void => {
			const x = tile * TILESIZE;
			this.waves.push({ x, spawn: () => spawn(x) });
		};
		/** A free height to fly at, between floor and ceiling. */
		const gap = (tile: number, f: number): number => {
			const lo = t.floor[tile] * 16 + 8;
			const hi = (t.open[tile] ? TOP : 64 + t.ceiling[tile] * 16) - 26;
			return lo + (hi - lo) * f;
		};

		// A wave every 3 tiles: every 5th is a worm, the others are in turn four drifters, two
		// divers and a turret
		for (let tile = 8, n = 0; tile < 102; tile += 3, n++) {
			if (n % 5 === 3) {
				add(tile, x => world.spawnEntity(Worm, x + 40, 0, { z0: EYE - 10 }));
			}
			else if (n % 3 === 0) {
				add(tile, x => {
					for (let i = 0; i < 4; i++) {
						// In the middle of the gap, but not too close to the limits of the screen:
						// the drifters swing 18 units up and down
						world.spawnEntity(Drifter, x + i * 30, 0, { z0: limit(gap(tile, 0.5), 30, 110), phase: i * 0.7 });
					}
				});
			}
			else if (n % 3 === 1) {
				add(tile, x => {
					world.spawnEntity(Diver, x, 0, { z0: gap(tile, 0.8) });
					world.spawnEntity(Diver, x + 40, 0, { z0: gap(tile, 0.2) });
				});
			}
			// Turrets stand on the ground; not on top of the towers, though
			else if (t.floor[tile] <= 3) {
				add(tile, x => world.spawnEntity(Turret, x + TILESIZE / 2, 0));
			}
		}
		add(108, x => {
			// Enters from far beyond the right edge of the screen
			this.boss = world.spawnEntity(Boss, x + 240, 0, { z0: 48 });
			this.banner.setText('WARNING');
			this.time.delayedCall(1500, () => { if (!this.over) { this.banner.setText(''); } });
			G.sfx('thunder');
		});
	}

	/**
	 * Spawns a new ship on the left side of the screen, half way up.
	 */
	private spawnShip(): void {
		this.ship = this.diorama.world.spawnEntity(Ship, this.camX - 80, 0, { z0: EYE });
		this.ship.localX = -80;
	}

	// ------------------------------------------------------------------
	// Called by the entities

	/**
	 * Fires an enemy shot. Called by the Turret and the Boss.
	 *
	 * @param x - Map x of the center of the orb, in pixels.
	 * @param z - Height of the center of the orb, in world units.
	 * @param angle - Direction in the play plane, in radians: 0 = right, PI / 2 = up.
	 * @param speed - Speed in pixels per second.
	 */
	fireOrb(x: number, z: number, angle: number, speed: number): void {
		this.diorama.world.spawnEntity(Orb, x, 0, { z0: z - 4, vx: Math.cos(angle) * speed, vz: Math.sin(angle) * speed });
	}

	/**
	 * Counts an enemy that was shot down: adds its score and lets every fifth one leave a capsule.
	 * The boss ends the game instead. Called by `Enemy.kill()`.
	 *
	 * @param enemy - The enemy that was shot down.
	 */
	enemyDown(enemy: Enemy): void {
		this.score += enemy.score;
		this.kills++;
		if (enemy === this.boss) {
			this.boss = null;
			this.over = true;
			this.banner.setText(`CANYON CLEARED!\nScore ${this.score}\nSpace to play again`);
		}
		else if (this.kills % 5 === 0) {
			// Capsules come in a fixed rotation: power, option, laser
			this.diorama.world.spawnEntity(PowerUp, enemy.cx, 0, { z0: enemy.cz - 8, kind: this.drops++ % 3 });
		}
	}

	/**
	 * The ship picked up a capsule: raises the level of the main gun (up to 3) or of the laser (up
	 * to 2) or adds an option (up to 2). A capsule that has nothing left to give is worth 500
	 * points. Called by `PowerUp.check()`.
	 *
	 * @param kind - What the capsule gives, a `CAPSULE` value.
	 */
	collect(kind: number): void {
		let text = 'BONUS 500';
		if (kind === CAPSULE.POWER && this.power < 3) {
			this.power++;
			text = 'POWER UP';
		}
		else if (kind === CAPSULE.OPTION && this.pods.length < 2) {
			const ship = this.ship!;
			// The new option starts at the ship and glides to its place in the formation
			this.pods.push(this.diorama.world.spawnEntity(OptionPod, ship.cx, 0, { z0: ship.pos.z, index: this.pods.length }));
			text = 'OPTION';
		}
		else if (kind === CAPSULE.LASER && this.laser < 2) {
			this.laser++;
			text = 'REFLECT LASER';
		}
		else {
			this.score += 500;
		}

		// A Phaser text that floats up and fades, tweened
		this.notice?.destroy();
		const notice = (this.notice = this.add.text(this.scale.width / 2, this.scale.height * 0.3, text, {
			fontFamily: 'monospace', fontSize: '26px', color: '#fff6c0', stroke: '#000', strokeThickness: 5
		}).setOrigin(0.5));
		this.tweens.add({ targets: notice, y: notice.y - 40, alpha: 0, duration: 1100, onComplete: () => notice.destroy() });

		// A flash of the 3D world in the color of the capsule
		this.diorama.world.flash([0xffe080, 0xffa050, 0x60e0ff][kind], 0.3, 0.5);
		G.sfx('pickup');
	}

	/**
	 * The ship was destroyed: takes a life and one level of each power-up, shakes the screen and
	 * either starts the timer for the next ship or ends the game. Called by `Ship.hit()`.
	 */
	shipLost(): void {
		this.lives--;
		// Losing a ship costs one level of everything
		this.power = Math.max(1, this.power - 1);
		this.laser = Math.max(0, this.laser - 1);
		this.pods.pop()?.kill();
		// The 3D view is drawn by a Phaser Image, so the effects of the Phaser camera work
		this.cameras.main.shake(250, 0.012);
		if (this.lives > 0) {
			this.respawn = new Timer(1.2);
		}
		else {
			this.over = true;
			this.banner.setText(`GAME OVER\nScore ${this.score}\nSpace to try again`);
		}
	}

	// ------------------------------------------------------------------

	/**
	 * Advances the scroll position and places the camera of the plugin. Runs on the PRE_UPDATE
	 * event of the scene, every frame.
	 */
	private scroll(): void {
		// Scroll on up to END_X - except when the game is over while the boss is there
		if (!this.over || this.boss === null) {
			this.camX = Math.min(this.camX + SCROLL_SPEED * this.diorama.tick, END_X);
		}

		// The side view: the camera sits in the foreground and looks north at the play plane
		const camera = this.diorama.camera;
		// setPosition(mapX, mapY, height). The camera's height is in GL space, where the base floor
		// lies half a tile below 0.
		camera.setPosition(this.camX, CAMERA_Y, EYE - TILESIZE / 2);
		// No pitch, roll or yaw
		camera.setRotation(0, 0, 0);
	}

	/**
	 * Called by Phaser every frame: spawns the waves that come into view and the next ship, and
	 * refreshes the HUD.
	 *
	 * @override
	 */
	override update(): void {
		// Spawn the waves that scroll into view
		while (this.waves.length && this.waves[0].x < this.camX + VIEW_X + 30) {
			this.waves.shift()!.spawn();
		}

		if (this.respawn && this.respawn.delta() >= 0) {
			this.respawn = null;
			this.spawnShip();
		}

		this.hud.setText(`SCORE ${String(this.score).padStart(6, '0')}   SHIPS ${'▶'.repeat(Math.max(this.lives, 0))}` +
			`   POWER ${this.power}   OPTIONS ${this.pods.length}   LASER ${this.laser}`);

		// The health bar of the boss, redrawn every frame; 70 is its full health
		const g = this.bossBar;
		g.clear();
		if (this.boss && !this.boss._killed) {
			const w = 300, x = (this.scale.width - w) / 2;
			g.fillStyle(0x000000, 0.6).fillRect(x - 2, 40, w + 4, 12);
			g.fillStyle(0xd060ff).fillRect(x, 42, (w * Math.max(this.boss.health, 0)) / 70, 8);
		}
	}
}
