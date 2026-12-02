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
 * "Wisp Rail" - an into-the-screen rail shooter.
 *
 * The camera chases the ship down a long corridor along the map's x axis.
 * The ship moves across the corridor (map y) and up and down (height z);
 * everything else comes out of the fog ahead. The level's height map forms
 * the obstacles: pillars to steer around, walls to climb over, beams to
 * duck under and windows to thread.
 *
 * Here all three axes matter for hits. The plugin's entity checks already
 * do that: boxes are tested on the map (x = depth, y = sideways) and, since
 * every entity has a body `height`, on z as well.
 */
/**
 * Number of lanes: the corridor is this many tiles wide (map rows 1 to 5). The
 * map has one more row of side wall above and below them.
 */
const LANES = 5;
/** Length of the corridor (the width of the map), in tiles. */
const LENGTH = 320;
/**
 * Tile column at which the boss stretch begins. From here on the corridor is open
 * and featureless; this last stretch repeats forever during the boss fight.
 */
const BOSS_START = 200;
/**
 * Tile column at which the camera is set back during the boss fight, see
 * `RailScene.fly()`. It is 45 tiles before the end of the map, much more than the
 * viewing distance, so the end of the corridor never comes into view.
 */
const LOOP_AT = LENGTH - 45;
/**
 * How far the camera is set back at `LOOP_AT`, in tiles. A multiple of 9, the period
 * of the side wall pattern built in `RailScene.startLevel()`, so the walls look
 * exactly the same after the jump.
 */
const LOOP_TILES = 63;

/**
 * Height of the top of the corridor, in world units: the default tunnel ceiling
 * (one tile of 64 plus 6 steps of 16) and the limit for the ship under the open sky.
 */
const TOP = 160;
/**
 * Smallest map y inside the corridor, in pixels: the inner face of the side wall in
 * row 0, plus a margin of 10.
 */
const MIN_Y = TILESIZE + 10;
/**
 * Largest map y inside the corridor, in pixels: the inner face of the side wall in
 * the last row, minus a margin of 10.
 */
const MAX_Y = (LANES + 1) * TILESIZE - 10;
/** Map y of the middle of the corridor, in pixels. */
const CENTER_Y = ((LANES + 2) * TILESIZE) / 2;
/**
 * Speed of the camera, and with it of the ship, along the corridor (map x), in
 * pixels per second.
 */
const SPEED = 240;
/** How far the ship flies ahead of the camera, in pixels on the map. */
const SHIP_AHEAD = 120;
/**
 * Viewing distance, in pixels on the map: the fog is densest here, shots that get
 * this far ahead of the camera are removed and enemy waves appear at this distance.
 */
const FAR = 1100;

/**
 * The running RailScene; set in `RailScene.create()`. The entities use it to reach the
 * state of the scene (camera position, terrain, keys, the ship).
 */
let S: RailScene;

/**
 * The obstacle course of the corridor, as made by `createTerrain()`. All arrays have
 * one entry per tile column (map x). `RailScene.startLevel()` turns it into the height
 * layers of the level.
 */
interface Terrain {
	/** Floor height per column and lane, as `floor[x][lane]`, in steps of 16 world units. */
	floor: number[][];
	/**
	 * Ceiling offset per column, in steps of 16 world units above the regular ceiling
	 * (which is one tile, 64, high); only used in tunnels.
	 */
	ceiling: number[];
	/** Per column: true under the open sky, false inside a tunnel. */
	open: boolean[];
}

/**
 * Generates the obstacle course: a flat corridor with open and tunnel sections and,
 * every 7 columns up to the boss stretch, one obstacle made of raised floor or
 * lowered ceiling. The random numbers come from a fixed seed, so the course is the
 * same in every run.
 *
 * @returns The new terrain.
 */
function createTerrain(): Terrain {
	// A tiny seeded random number generator (LCG) with results from 0 to 1
	let seed = 4711;
	const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
	const t: Terrain = { floor: [], ceiling: [], open: [] };
	// Start flat, with the default ceiling. Open sky at the start, in the middle and
	// for the boss; tunnels in between
	for (let x = 0; x < LENGTH; x++) {
		t.floor.push(new Array<number>(LANES).fill(0));
		t.ceiling.push(6);
		t.open.push(x < 30 || (x >= 90 && x < 140) || x >= BOSS_START);
	}

	const FULL = 10; // A floor as high as the corridor: a solid block
	// One obstacle every 7 columns; each takes up at most 4 columns (x to x + 3)
	for (let x = 16, n = 0; x < BOSS_START - 8; x += 7, n++) {
		const tunnel = !t.open[x];
		// Beams and windows need a ceiling: under the open sky these kinds (like
		// kind 0) become pillars
		const kind = Math.floor(rnd() * 5);
		const a = Math.floor(rnd() * LANES);

		if (kind === 1) {
			// A low wall to fly over
			for (let l = 0; l < LANES; l++) { t.floor[x][l] = t.floor[x + 1][l] = 4; }
		}
		else if (kind === 2) {
			// Slalom: one side closed, then the other
			for (let l = 0; l < 3; l++) { t.floor[x][l] = FULL; t.floor[x + 3][LANES - 1 - l] = FULL; }
		}
		else if (kind === 3 && tunnel) {
			// A beam to duck under
			t.ceiling[x] = t.ceiling[x + 1] = 1;
		}
		else if (kind === 4 && tunnel) {
			// A window: neither too low nor too high
			for (let l = 0; l < LANES; l++) { t.floor[x][l] = 3; }
			t.ceiling[x] = 2;
		}
		else {
			// Pillars
			// Two full height blocks, two or three lanes apart (wrapping around)
			t.floor[x][a] = FULL;
			t.floor[x][(a + 2 + (n % 2)) % LANES] = FULL;
		}
	}
	return t;
}

// ---------------------------------------------------------------------------
// Entities
//
// None of them uses the physics of the plugin (`Entity.update()` is never called):
// they fly on their own and test the terrain themselves. The plugin still draws
// them, culls them by sector and does the entity vs. entity checks (`check()`).

/**
 * @classdesc
 * Base of everything that flies in the rail shooter. Unlike a plain plugin Entity it
 * is spawned by its center: x/y passed to `world.spawnEntity()` are the center of
 * the collision box on the map and the `z0` setting is the height of the bottom of
 * the body. It moves with its own velocity (`vx`, `vy`, `vz`) instead of the
 * plugin's physics and removes itself once it is behind the camera or far ahead.
 */
class RailEntity extends Entity {
	/** Not affected by `world.gravity`, which this game sets for the debris only. */
	override gravityFactor = 0;
	/**
	 * Not tinted by the light map of the level: flying things keep their own colors,
	 * and tints set with `tile.quad.setColor()` are not overwritten.
	 */
	override dynamicLight = false;
	/**
	 * Speed along the corridor (map x), in pixels per second.
	 *
	 * @default 0
	 */
	vx = 0;
	/**
	 * Speed across the corridor (map y), in pixels per second.
	 *
	 * @default 0
	 */
	vy = 0;
	/**
	 * Vertical speed in world units per second; positive is up. (The plugin's own
	 * `vel.z`, which is not used here, counts per 1/60 second instead.)
	 *
	 * @default 0
	 */
	vz = 0;
	/**
	 * Height of the bottom of the body when it is spawned, in world units above the
	 * base floor. Usually passed in the spawn settings.
	 *
	 * @default 0
	 */
	z0 = 0;

	/**
	 * Places the new entity so that (x, y) is the center of its collision box, at the
	 * height `z0`.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity, e.g. `z0`, `vy`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, y - this.size.y / 2, settings);
		this.pos.z = this.z0;
	}

	/**
	 * The same as `init()`, for a pooled instance that is reused (see
	 * `enableEntityPool()`): the plugin's `reset()` clears `pos.z`, so it is set from
	 * `z0` again.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x - this.size.x / 2, y - this.size.y / 2, settings);
		this.pos.z = this.z0;
	}

	/** Map x of the center of the collision box, in pixels (the depth axis). */
	get cx(): number { return this.pos.x + this.size.x / 2; }
	/** Map y of the center of the collision box, in pixels (the sideways axis). */
	get cy(): number { return this.pos.y + this.size.y / 2; }
	/** Height of the middle of the body, in world units above the base floor. */
	get cz(): number { return this.pos.z + this.height / 2; }

	/**
	 * Tests the terrain at the center of the body: a wall tile of the collision map,
	 * the floor of the height map (`world.getFloorHeight()`) and, inside tunnels, the
	 * ceiling (`world.getCeilingHeight()`). Under the open sky the ceiling height only
	 * shapes the side walls and is ignored.
	 *
	 * @returns True if the body is inside a wall, the floor or the ceiling.
	 */
	hitsTerrain(): boolean {
		const world = this.world, x = this.cx, y = this.cy;
		if (world.collisionMap.getTile(x, y)) { return true; }
		if (this.pos.z < world.getFloorHeight(x, y)) { return true; }
		// No ceiling test in the open: `terrain.open` knows which columns have a roof
		return !S.terrain.open[Math.floor(x / TILESIZE)] && this.pos.z + this.height > world.getCeilingHeight(x, y);
	}

	/**
	 * Moves the entity by its velocity for this frame (`world.system.tick` is the frame
	 * time in seconds). Subclasses override it to steer.
	 */
	move(): void {
		const tick = this.world.system.tick;
		this.pos.x += this.vx * tick;
		this.pos.y += this.vy * tick;
		this.pos.z += this.vz * tick;
	}

	/**
	 * Replaces the physics of the plugin: moves the entity, removes it when it is out
	 * of range, advances the animation and syncs the sprite.
	 *
	 * @override
	 */
	override update(): void {
		this.move();
		// Behind the camera, or too far ahead?
		if (this.pos.x + this.size.x < S.camX - 20 || this.cx > S.camX + FAR + 500) {
			this.kill();
			return;
		}
		this.currentAnim?.update();
		this.updateQuad();
	}

	/**
	 * Syncs the sprite with the entity and centers it vertically on the body. Also
	 * makes the plugin put the entity into the right sector for drawing and culling.
	 *
	 * @override
	 */
	override updateQuad(): void {
		this.last.x = NaN; // We move without the plugin's physics; always refresh the sector
		super.updateQuad();
		const tile = this.tile;
		if (tile) {
			// Center the sprite on the body instead of standing it on pos.z
			tile.quad.position[1] -= (tile.tileHeight * this.scale - this.height) / 2;
		}
	}

	/**
	 * Spawns an explosion and a burst of sparks at the center of the body.
	 *
	 * @param count - Number of sparks. Default 8.
	 */
	explode(count = 8): void {
		this.world.spawnEntity(Explosion, this.cx, this.cy, { z0: this.cz - 16 });
		for (let i = 0; i < count; i++) {
			this.world.spawnEntity(Spark, this.cx, this.cy, { z0: this.cz });
		}
	}
}

/** Sprite sheet of the ship seen from behind: banking left, level, banking right. */
const shipSheet = new AnimationSheet('ship-rear', 32, 32);
/** Sprite sheet of the player's shot (4 frames). */
const boltSheet = new AnimationSheet('bolt', 16, 16);
/** Sprite sheet of the wisps (6 frames); used by Drifter, Diver and Boss. */
const wispSheet = new AnimationSheet('wisp', 32, 32);
/** Sprite sheet of the turret. */
const turretSheet = new AnimationSheet('turret', 32, 32);
/** Sprite sheet of the enemy shots (2 frames). */
const orbSheet = new AnimationSheet('orb', 12, 12);
/** Sprite sheet of the power-up capsule. */
const capsuleSheet = new AnimationSheet('capsule', 16, 16);
/** Sprite sheet of the worm; frame 1, the body segment, is used for the head as well. */
const wormSheet = new AnimationSheet('worm', 32, 32);
/** Sprite sheet with the crosshair; `Guides` uses its texture for the reticles. */
const crosshairSheet = new AnimationSheet('crosshair', 16, 16);

/**
 * @classdesc
 * The player's ship. The scene carries it along the corridor; the player steers it
 * across the corridor and up and down, and fires. It is of type A, the group the
 * enemies, their shots and the capsules check against.
 */
class Ship extends RailEntity {
	/** Group A: the player. */
	override type = Entity.TYPE.A;
	/** Collision box on the map: 14 pixels deep (x), 16 wide (y). */
	override size = { x: 14, y: 16 };
	/** Height of the body in world units. With it, entity checks also test the z axis. */
	override height = 8;
	/** World units per sprite pixel: the 32 pixel sprite is 28.8 units wide. */
	override scale = 0.9;
	/** The rear view of the ship. */
	override animSheet = shipSheet;
	/** A dynamic point light that travels with the ship and lights up the corridor. */
	override light = { r: 0.5, g: 0.6, b: 0.8, radius: 90 };

	/**
	 * Steering speed, sideways in pixels per second and vertically in world units per
	 * second.
	 *
	 * @default 200
	 */
	speed = 200;
	/**
	 * While this timer is still running (`delta() < 0`) the ship blinks and can not be
	 * destroyed. Set to 2.5 seconds when the ship is spawned.
	 */
	readonly shield = new Timer();
	/** Runs until the next shot may be fired. */
	private readonly shootTimer = new Timer();
	/**
	 * Smoothed sideways steering, from -1 (left) to 1 (right). Picks the banking frame
	 * of the sprite and rolls the camera.
	 *
	 * @default 0
	 */
	lean = 0;
	/**
	 * Smoothed vertical steering, from -1 (down) to 1 (up). Pitches the camera.
	 *
	 * @default 0
	 */
	climb = 0;

	/**
	 * Sets up the three single frame animations and starts the spawn shield.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('left', 1, [0]);
		this.addAnim('level', 1, [1]);
		this.addAnim('right', 1, [2]);
		this.currentAnim = this.anims.level;
		this.shield.set(2.5);
	}

	/**
	 * Steers the ship with the keys, fires, and destroys it when it flies into the
	 * terrain. Does not call the base `update()`: the ship is never removed for being
	 * out of range.
	 *
	 * @override
	 */
	override update(): void {
		const tick = this.world.system.tick;
		const k = S.keys;
		// Steering input: -1, 0 or 1 across the corridor (dy) and vertically (dz)
		const dy = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
		const dz = (k.W.isDown || k.UP.isDown ? 1 : 0) - (k.S.isDown || k.DOWN.isDown ? 1 : 0);

		// The ship is carried along by the camera and moves across the corridor
		this.pos.x = S.camX + SHIP_AHEAD - this.size.x / 2;
		this.pos.y = limit(this.pos.y + dy * this.speed * tick, MIN_Y, MAX_Y - this.size.y);
		this.pos.z = limit(this.pos.z + dz * this.speed * tick, 3, TOP - this.height - 3);

		// Ease lean and climb towards the input, independent of the frame rate
		const smooth = Math.min(1, tick * 8);
		this.lean += (dy - this.lean) * smooth;
		this.climb += (dz - this.climb) * smooth;
		this.currentAnim = this.lean < -0.35 ? this.anims.left : this.lean > 0.35 ? this.anims.right : this.anims.level;

		// Fire while a key or the pointer is held down, as fast as the cooldown allows
		const firing = k.SPACE.isDown || k.CTRL.isDown || this.world.system.scene.input.activePointer.isDown;
		if (firing && this.shootTimer.delta() >= 0) {
			this.shootTimer.set(0.13);
			this.fire();
		}

		// Blink while the spawn shield is up
		const shielded = this.shield.delta() < 0;
		this.tile!.quad.setAlpha(shielded && Math.sin(Timer.time * 40) > 0 ? 0.25 : 1);

		// Enemies fly through the terrain; the ship crashes into it
		if (!shielded && this.hitsTerrain()) {
			this.hit();
			return;
		}
		this.updateQuad();
	}

	/**
	 * Fires the gun according to `RailScene.power`: one shot at level 1, two side by
	 * side at level 2, and at level 3 additionally two shots that spread sideways and
	 * two that spread up and down.
	 */
	private fire(): void {
		// dy: sideways offset of the muzzle in pixels; vy / vz: sideways / vertical speed
		const shot = (dy: number, vy: number, vz = 0): void => {
			this.world.spawnEntity(Shot, this.cx + 14, this.cy + dy, { z0: this.pos.z + 1, vy, vz });
		};
		if (S.power === 1) { shot(0, 0); }
		else { shot(-7, 0); shot(7, 0); }
		if (S.power >= 3) { shot(-9, -110); shot(9, 110); shot(0, 0, 90); shot(0, 0, -90); }
		G.sfx('mg');
	}

	/**
	 * Destroys the ship, unless it is shielded or already gone: explosion, a flash
	 * of the whole world (`world.flash()`), and the scene takes a life. Called by
	 * enemies and orbs that touch the ship and by the ship itself on a terrain hit.
	 */
	hit(): void {
		if (this._killed || this.shield.delta() < 0) { return; }
		this.explode(16);
		this.world.flash(0xffb080, 0.4, 0.8);
		G.sfx('boom');
		this.kill();
		S.shipLost();
	}
}

/**
 * @classdesc
 * The player's shot: flies straight ahead, much faster than the ship. It damages
 * whatever of group B (the enemies) it touches and ends in a spark on the terrain.
 * Pooled, see `enableEntityPool()` below.
 */
class Shot extends RailEntity {
	/**
	 * Collision box on the map. Long on the depth axis (x), so fast shots can't skip
	 * an enemy between two frames.
	 */
	override size = { x: 26, y: 8 };
	/** Height of the body in world units, for the z axis of the entity checks. */
	override height = 6;
	/** World units per sprite pixel. */
	override scale = 0.55;
	/** `check()` is called while the shot overlaps an entity of group B (an enemy). */
	override checkAgainst = Entity.TYPE.B;
	/** The spinning bolt. */
	override animSheet = boltSheet;
	/** Every shot is a small dynamic point light. */
	override light = { r: 0.9, g: 0.6, b: 0.25, radius: 70 };
	/** 1000 pixels per second along the corridor: 760 faster than the ship. */
	override vx = SPEED + 760;

	/**
	 * Adds the spin animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity (`z0`, `vy`, `vz`).
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('spin', 0.05, [0, 1, 2, 3]);
	}

	/**
	 * Moves the shot and removes it when it hits the terrain (with a spark) or leaves
	 * the viewing distance.
	 *
	 * @override
	 */
	override update(): void {
		super.update();
		// The base update may already have removed the shot
		if (this._killed) { return; }
		if (this.hitsTerrain()) {
			this.world.spawnEntity(Spark, this.cx - 10, this.cy, { z0: this.cz });
			this.kill();
		}
		else if (this.cx > S.camX + FAR) {
			this.kill();
		}
	}

	/**
	 * Called by the plugin while the shot overlaps an enemy: deals 1 damage, leaves a
	 * spark in front of the enemy and removes the shot.
	 *
	 * @override
	 *
	 * @param other - The enemy that was hit.
	 */
	override check(other: Entity): void {
		other.receiveDamage(1, this);
		this.world.spawnEntity(Spark, other.pos.x - 4, this.cy, { z0: this.cz });
		this.kill();
	}
}
// Shots are spawned all the time: keep killed instances and reuse them
enableEntityPool(Shot);

/**
 * @classdesc
 * Base of all enemies. They are of group B (what the shots check against) and
 * check against group A: touching the ship destroys it. An enemy flashes white
 * when it is hit; one that is shot down explodes and scores.
 */
class Enemy extends RailEntity {
	/** Group B: the enemies. */
	override type = Entity.TYPE.B;
	/** `check()` is called while the enemy overlaps the ship (group A). */
	override checkAgainst = Entity.TYPE.A;
	/**
	 * Points for shooting this enemy down.
	 *
	 * @default 100
	 */
	score = 100;
	/** The normal tint of the sprite; restored after the white flash of a hit. */
	protected color = { r: 1, g: 1, b: 1 };
	/**
	 * Seconds left of the white flash after a hit; 0 or less while not flashing.
	 *
	 * @default 0
	 */
	private flash = 0;

	/**
	 * Ends the flash of a hit when its time is up, then does the regular update.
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
	 * Flashes the sprite white (color components above 1 overdrive the texture) for
	 * 0.07 seconds, then lets the plugin subtract the health and kill the enemy at 0.
	 *
	 * @override
	 *
	 * @param amount - The damage, in health points.
	 * @param from - Optional. The entity that caused the damage.
	 */
	override receiveDamage(amount: number, from?: Entity): void {
		this.flash = 0.07;
		this.tile!.quad.setColor({ r: 3, g: 3, b: 3 });
		G.sfx('hit');
		super.receiveDamage(amount, from);
	}

	/**
	 * Removes the enemy. If it was shot down (no health left), it explodes and the
	 * scene counts the kill; an enemy that just falls behind disappears silently.
	 *
	 * @override
	 */
	override kill(): void {
		if (this._killed) { return; }
		if (this.health <= 0) {
			this.explode();
			S.enemyDown(this);
			G.sfx('pop');
		}
		super.kill();
	}

	/**
	 * Called by the plugin while the enemy overlaps the ship: the ship is destroyed
	 * (unless it is shielded).
	 *
	 * @override
	 *
	 * @param other - The entity of group A that was touched; only the Ship has that type.
	 */
	override check(other: Entity): void {
		(other as Ship).hit();
	}
}

/**
 * @classdesc
 * Flies ahead of the ship, slower, weaving from side to side. As the ship is
 * faster, a drifter comes closer and closer.
 */
class Drifter extends Enemy {
	/** Collision box on the map: 28 pixels deep (x), 22 wide (y). */
	override size = { x: 28, y: 22 };
	/** Height of the body in world units. */
	override height = 22;
	/** World units per sprite pixel. */
	override scale = 1;
	/** Takes two shots. */
	override health = 2;
	/** The wisp sprites. */
	override animSheet = wispSheet;
	/** 90 pixels per second along the corridor: the ship gains 150 on it. */
	override vx = SPEED - 150;
	/**
	 * Phase of the weaving, in radians. Set in the spawn settings, so that the
	 * drifters of a group move like a snake.
	 *
	 * @default 0
	 */
	phase = 0;
	/**
	 * Map y (of the top edge of the collision box) the weaving is centered on.
	 *
	 * @default 0
	 */
	private baseY = 0;

	/**
	 * Adds the hover animation and remembers the lane the drifter was spawned in.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity (`z0`, `phase`).
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.08, [0, 1, 2, 3, 4, 5]);
		this.baseY = this.pos.y;
	}

	/**
	 * Flies ahead and swings 40 pixels to either side of its lane, kept inside the
	 * corridor.
	 *
	 * @override
	 */
	override move(): void {
		super.move();
		this.pos.y = limit(this.baseY + Math.sin(Timer.time * 2.4 + this.phase) * 40, MIN_Y, MAX_Y - this.size.y);
	}
}

/**
 * @classdesc
 * Comes straight at the ship and corrects its course on the way.
 */
class Diver extends Enemy {
	/** Collision box on the map: 28 pixels deep (x), 18 wide (y). */
	override size = { x: 28, y: 18 };
	/** Height of the body in world units. */
	override height = 18;
	/** World units per sprite pixel. */
	override scale = 0.85;
	/** One shot is enough. */
	override health = 1;
	/** Points for shooting it down. */
	override score = 150;
	/** The wisp sprites, tinted red (see `color`). */
	override animSheet = wispSheet;
	/** Flies against the direction of the corridor, towards the camera. */
	override vx = -60;
	/** A red tint, to tell divers from drifters. */
	protected override color = { r: 1, g: 0.45, b: 0.4 };

	/**
	 * Adds the hover animation and tints the sprite.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity (`z0`).
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.05, [0, 1, 2, 3, 4, 5]);
		this.tile!.quad.setColor(this.color);
	}

	/**
	 * Steers towards the ship, sideways and vertically at up to 70 units per second,
	 * while it is more than 60 pixels ahead of it. After that it keeps its course, so
	 * a last moment dodge works.
	 *
	 * @override
	 */
	override move(): void {
		const ship = S.ship;
		if (ship && !ship._killed && this.cx > ship.cx + 60) {
			this.vy = limit((ship.cy - this.cy) * 2, -70, 70);
			this.vz = limit((ship.cz - this.cz) * 2, -70, 70);
		}
		super.move();
	}
}

/**
 * @classdesc
 * Stands on the ground and fires at the approaching ship.
 */
class Turret extends Enemy {
	/** Collision box on the map: 28 pixels deep (x), 24 wide (y). */
	override size = { x: 28, y: 24 };
	/** Height of the body in world units. */
	override height = 20;
	/** World units per sprite pixel. */
	override scale = 1.1;
	/** Takes three shots. */
	override health = 3;
	/** Points for shooting it down. */
	override score = 250;
	/** A turret stands in the level, so it is tinted by the light map like the scenery. */
	override dynamicLight = true;
	/** The turret sprite. */
	override animSheet = turretSheet;
	/** Runs until the next shot; the first one comes 0.4 to 1.4 seconds after spawning. */
	private readonly fireTimer = new Timer(0.4 + Math.random());

	/**
	 * Adds the animation and puts the turret on the floor below it.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.pos.z = this.world.getFloorHeight(this.cx, this.cy);
	}

	/**
	 * A turret does not move. Every 1.5 seconds it fires an orb at the ship, while
	 * the ship is between 200 and 800 pixels away and still approaching.
	 *
	 * @override
	 */
	override move(): void {
		const ship = S.ship;
		// Positive while the turret is still ahead of the ship
		const ahead = ship ? this.cx - ship.cx : 0;
		if (ship && !ship._killed && this.fireTimer.delta() >= 0 && ahead > 200 && ahead < 800) {
			this.fireTimer.set(1.5);
			S.fireOrb(this.cx - 10, this.cy, this.pos.z + 20, ship, 150);
		}
	}
}

/**
 * Distance between two segments of a worm, in recorded positions of the head. One
 * position is recorded per frame.
 */
const WORM_SPACING = 6;

/**
 * @classdesc
 * A worm: the head leads, the armoured segments follow its exact path through the
 * air. Only the head can be damaged. This entity is the head; it spawns its
 * WormSegment entities itself.
 */
class Worm extends Enemy {
	/** Collision box on the map: 28 pixels deep (x), 22 wide (y). */
	override size = { x: 28, y: 22 };
	/** Height of the body in world units. */
	override height = 22;
	/** World units per sprite pixel. */
	override scale = 1;
	/** Takes eight shots - to the head. */
	override health = 8;
	/** Points for shooting it down. */
	override score = 800;
	/** The worm sprites. */
	override animSheet = wormSheet;
	/** A green dynamic point light around the head. */
	override light = { r: 0.3, g: 0.7, b: 0.2, radius: 110 };
	/** 130 pixels per second along the corridor: the ship gains 110 on it. */
	override vx = SPEED - 110;
	/**
	 * Number of segments behind the head.
	 *
	 * @default 8
	 */
	length = 8;
	/**
	 * The recorded path of the head: x, y, z triplets (map position of the center in
	 * pixels, height of the bottom of the body), newest first. One triplet is added
	 * per frame.
	 */
	readonly path: number[] = [];
	/** The segments, from the one behind the head to the tail. */
	private readonly segments: WormSegment[] = [];
	/** The game time (`Timer.time`, in seconds) at which the worm was created. */
	private readonly born = Timer.time;

	/**
	 * Adds the animation, tints the head and spawns the segments.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity (`z0`, `length`).
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// Seen from the front, the body segment sprite makes a fine head, too
		this.addAnim('head', 1, [1]);
		this.tile!.quad.setColor({ r: 1.4, g: 1.1, b: 0.7 });
		this.color = { r: 1.4, g: 1.1, b: 0.7 };
		// Each segment gets its place in the row and a reference to this head
		for (let i = 0; i < this.length; i++) {
			this.segments.push(this.world.spawnEntity(WormSegment, x, y, { z0: this.z0, head: this, index: i }));
		}
	}

	/**
	 * Flies ahead in a corkscrew around the middle of the corridor and records the
	 * path for the segments.
	 *
	 * @override
	 */
	override move(): void {
		super.move();
		// A corkscrew through the corridor
		const t = Timer.time - this.born;
		this.pos.y = CENTER_Y - this.size.y / 2 + Math.cos(t * 1.6) * 110;
		this.pos.z = 64 + Math.sin(t * 1.6) * 52;
		// Record the position; keep only as much of the path as the last segment needs
		this.path.unshift(this.cx, this.cy, this.pos.z);
		this.path.length = Math.min(this.path.length, (this.length + 1) * WORM_SPACING * 3);
	}

	/**
	 * Removes the worm with all its segments. If it was shot down, the segments burst
	 * one after the other, 70 ms apart (a Phaser timer event); if it merely fell
	 * behind, they are removed silently.
	 *
	 * @override
	 */
	override kill(): void {
		if (this._killed) { return; }
		// Enemy.kill() explodes and scores only if there is no health left
		const shot = this.health <= 0;
		super.kill();
		this.segments.forEach((segment, i) => {
			if (shot) { S.time.delayedCall(70 * (i + 1), () => segment.burst()); }
			else { segment.kill(); }
		});
	}
}

/**
 * @classdesc
 * An armoured segment of a worm. It follows the path of the head with a delay. As
 * an Enemy it is of group B, so it swallows the player's shots, but it takes no
 * damage: it shields the head and is deadly to touch.
 */
class WormSegment extends Enemy {
	/** Collision box on the map: 24 pixels deep (x), 18 wide (y). */
	override size = { x: 24, y: 18 };
	/** Height of the body in world units. */
	override height = 18;
	/** World units per sprite pixel. */
	override scale = 0.85;
	/** The worm sprites. */
	override animSheet = wormSheet;
	/** The head of the worm this segment belongs to; passed in the spawn settings. */
	head!: Worm;
	/**
	 * Position in the row, 0 = right behind the head; passed in the spawn settings.
	 *
	 * @default 0
	 */
	index = 0;

	/**
	 * Adds the animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity (`z0`, `head`, `index`).
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('body', 1, [1]);
	}

	/**
	 * Moves the segment to the position the head had `(index + 1) * WORM_SPACING`
	 * frames ago (or the oldest one recorded so far). The base `update()` is not
	 * called: a segment is only removed together with its head.
	 *
	 * @override
	 */
	override update(): void {
		const path = this.head.path;
		// 3 numbers per recorded position
		const i = Math.min((this.index + 1) * WORM_SPACING * 3, path.length - 3);
		if (i >= 0) {
			this.pos.x = path[i] - this.size.x / 2;
			this.pos.y = path[i + 1] - this.size.y / 2;
			this.pos.z = path[i + 2] + 2;
		}
		this.updateQuad();
	}

	/**
	 * Armoured: a hit only makes a sound.
	 *
	 * @override
	 */
	override receiveDamage(): void {
		G.sfx('empty');
	}

	/**
	 * Blows the segment up; used by the head when the worm was shot down. It calls
	 * `super.kill()`, which removes it without scoring, as its health is untouched.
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
 * The boss: a huge wisp. It keeps its distance ahead of the ship and has to be worn
 * down while it fires volleys of orbs and sends out divers.
 */
class Boss extends Enemy {
	/** Collision box on the map: 40 pixels deep (x), 70 wide (y). */
	override size = { x: 40, y: 70 };
	/** Height of the body in world units. */
	override height = 70;
	/** World units per sprite pixel: the 32 pixel wisp becomes 96 units large. */
	override scale = 3;
	/** Takes 90 shots. The boss bar in `RailScene.update()` relies on this number. */
	override health = 90;
	/** Points for shooting it down. */
	override score = 5000;
	/** The wisp sprites. */
	override animSheet = wispSheet;
	/** A large violet dynamic point light. */
	override light = { r: 0.8, g: 0.3, b: 1, radius: 260 };
	/** Runs until the next volley; the first one comes 2 seconds after spawning. */
	private readonly fireTimer = new Timer(2);
	/** Runs until the next pair of divers; the first one comes after 6 seconds. */
	private readonly spawnTimer = new Timer(6);
	/**
	 * Number of volleys fired so far; odd ones are rings, even ones fans.
	 *
	 * @default 0
	 */
	private volley = 0;
	/**
	 * Distance ahead of the ship, in pixels on the map. Shrinks to 380 and stays there.
	 *
	 * @default 900
	 */
	private distance = 900;

	/**
	 * Adds the hover animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity (`z0`).
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.1, [0, 1, 2, 3, 4, 5]);
	}

	/**
	 * Places the boss relative to the ship instead of moving it by a velocity, and
	 * attacks once it is close: alternating volleys of orbs, faster when its health
	 * is below 40, and two divers every 5 seconds.
	 *
	 * @override
	 */
	override move(): void {
		const tick = this.world.system.tick;
		// Approach, then hold the distance and sweep around
		this.distance = Math.max(380, this.distance - 160 * tick);
		const t = Timer.time;
		// Relative to the camera, so the boss also takes part in the corridor loop
		this.pos.x = S.camX + SHIP_AHEAD + this.distance;
		this.pos.y = CENTER_Y - this.size.y / 2 + Math.sin(t * 0.9) * 95;
		this.pos.z = 44 + Math.sin(t * 1.4) * 34;

		const ship = S.ship;
		// Hold fire while still approaching (or while there is no ship)
		if (!ship || ship._killed || this.distance > 400) { return; }

		if (this.fireTimer.delta() >= 0) {
			this.volley++;
			this.fireTimer.set(this.health < 40 ? 0.8 : 1.2);
			if (this.volley % 2) {
				// A ring that closes in on the ship
				for (let i = 0; i < 6; i++) {
					const a = (i / 6) * Math.PI * 2;
					S.fireOrb(this.cx - 20, this.cy, this.cz, ship, 150, Math.cos(a) * 46, Math.sin(a) * 30);
				}
			}
			else {
				// A faster fan of three: left of, at and right of the ship
				for (let i = -1; i <= 1; i++) { S.fireOrb(this.cx - 20, this.cy, this.cz, ship, 210, i * 26, 0); }
			}
		}
		if (this.spawnTimer.delta() >= 0) {
			// Escorts: one diver on each side
			this.spawnTimer.set(5);
			this.world.spawnEntity(Diver, this.cx - 30, this.cy - 40, { z0: this.cz });
			this.world.spawnEntity(Diver, this.cx - 30, this.cy + 40, { z0: this.cz });
		}
	}

	/**
	 * The end of the boss: explosions all over its body, 40 sparks, a long flash of
	 * the whole world and the big boom. Takes no spark count.
	 *
	 * @override
	 */
	override explode(): void {
		for (let i = 0; i < 7; i++) {
			this.world.spawnEntity(Explosion, this.cx, this.cy + (Math.random() - 0.5) * 80, {
				z0: this.cz - 16 + (Math.random() - 0.5) * 70
			});
		}
		for (let i = 0; i < 40; i++) { this.world.spawnEntity(Spark, this.cx, this.cy, { z0: this.cz }); }
		this.world.flash(0xe0b0ff, 1.2, 2);
		G.sfx('boom');
	}
}

/**
 * @classdesc
 * An enemy shot. It flies in a straight line with the velocity it was given by
 * `RailScene.fireOrb()` and destroys the ship on contact. Pooled.
 */
class Orb extends RailEntity {
	/** Collision box on the map: 16 pixels deep (x), 12 wide (y). */
	override size = { x: 16, y: 12 };
	/** Height of the body in world units. */
	override height = 12;
	/** World units per sprite pixel. */
	override scale = 1.3;
	/** `check()` is called while the orb overlaps the ship (group A). */
	override checkAgainst = Entity.TYPE.A;
	/** The pulsing orb. */
	override animSheet = orbSheet;
	/** A small red dynamic point light. */
	override light = { r: 0.7, g: 0.15, b: 0.2, radius: 60 };

	/**
	 * Adds the pulse animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity (`z0`, `vx`, `vy`, `vz`).
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('pulse', 0.08, [0, 1]);
	}

	/**
	 * Moves the orb and removes it when it hits the terrain.
	 *
	 * @override
	 */
	override update(): void {
		super.update();
		if (!this._killed && this.hitsTerrain()) { this.kill(); }
	}

	/**
	 * Called by the plugin while the orb overlaps the ship: destroys the ship (unless
	 * it is shielded) and removes the orb.
	 *
	 * @override
	 *
	 * @param other - The entity of group A that was touched; only the Ship has that type.
	 */
	override check(other: Entity): void {
		(other as Ship).hit();
		this.kill();
	}
}
// The boss fires many orbs: reuse killed instances
enableEntityPool(Orb);

/**
 * @classdesc
 * A power-up: upgrades the gun. Dropped by every sixth enemy shot down, see
 * `RailScene.enemyDown()`.
 */
class Capsule extends RailEntity {
	/** Collision box on the map: generous, so the capsule is easy to pick up. */
	override size = { x: 30, y: 22 };
	/** Height of the body in world units. */
	override height = 22;
	/** World units per sprite pixel. */
	override scale = 1.3;
	/** `check()` is called while the capsule overlaps the ship (group A). */
	override checkAgainst = Entity.TYPE.A;
	/** The capsule sprite. */
	override animSheet = capsuleSheet;
	/** A yellow dynamic point light. */
	override light = { r: 0.8, g: 0.7, b: 0.2, radius: 90 };
	/** Slower than the ship (110 against 240 pixels per second), so the ship catches up. */
	override vx = SPEED - 130;

	/**
	 * Adds the animation.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity (`z0`).
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
	}

	/**
	 * Called by the plugin while the capsule overlaps the ship: the scene applies the
	 * upgrade and the capsule is removed.
	 *
	 * @override
	 */
	override check(): void {
		S.collect();
		this.kill();
	}
}

/**
 * @classdesc
 * Aiming aids, drawn with a custom `draw()`: two reticles floating ahead of the
 * ship on its line of fire, and the ship's shadow on the ground below. Without
 * them it is hard to judge depth with flat sprites.
 *
 * It shows how an entity can draw quads of its own: the plugin calls `draw()` for
 * every entity in a visible sector, and there any Quad can be passed to
 * `renderer.pushQuad()`.
 */
class Guides extends RailEntity {
	/**
	 * Gives the entity a sprite, which is what makes the plugin keep it in a sector and
	 * call its `draw()`. The sprite itself is never drawn.
	 */
	override animSheet = crosshairSheet; // Not drawn; keeps the entity in a sector
	/** The near reticle: a quad of 18 x 18 world units, 170 pixels ahead of the ship. */
	private readonly near = new Quad(18, 18);
	/** The far reticle: 12 x 12 world units, 420 pixels ahead of the ship. */
	private readonly far = new Quad(12, 12);
	/** The shadow: a black, half transparent quad of 20 x 14 world units on the floor. */
	private readonly shadow = new Quad(20, 14);

	/**
	 * Sets up the three quads: crosshair texture and a green tint for the reticles,
	 * black for the shadow.
	 *
	 * @override
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		// The image for a Phaser texture key, usable as the texture of any Quad
		const image = this.world.system.image('crosshair');
		this.near.texture = this.far.texture = image;
		this.near.setColor({ r: 0.5, g: 1, b: 0.6 });
		this.far.setColor({ r: 0.5, g: 1, b: 0.6 });
		this.shadow.setColor({ r: 0, g: 0, b: 0 });
		this.shadow.setAlpha(0.45);
		// An unrotated quad stands upright; turned by -90 degrees around x it lies flat
		this.shadow.setRotation(-Math.PI / 2, 0, 0);
	}

	/**
	 * Keeps the entity at the position of the ship, so that it is in the same sector
	 * and drawn whenever the ship is.
	 *
	 * @override
	 */
	override update(): void {
		const ship = S.ship;
		if (ship && !ship._killed) {
			this.pos.x = ship.pos.x;
			this.pos.y = ship.pos.y;
			this.pos.z = ship.pos.z;
		}
		this.updateQuad();
	}

	/**
	 * Draws the shadow and the two reticles instead of the sprite. Quads are positioned
	 * in GL space: (map x, height - TILESIZE / 2, map y), as the base floor lies half a
	 * tile below the origin.
	 *
	 * @override
	 *
	 * @param renderer - The Renderer of the plugin.
	 */
	override draw(renderer: Renderer): void {
		const ship = S.ship;
		if (!ship || ship._killed) { return; }
		// [pitch, yaw, roll]: with the yaw of the camera a quad faces it, like a billboard
		const yaw = this.world.system.camera.rotation[1];
		// GL y of the center of the ship's body
		const y = ship.cz - TILESIZE / 2;

		// The shadow lies on whatever floor is below the ship, raised a little so it
		// does not flicker in the floor
		const floor = this.world.getFloorHeight(ship.cx, ship.cy);
		this.shadow.setPosition(ship.cx, floor - TILESIZE / 2 + 0.6, ship.cy);
		renderer.pushQuad(this.shadow);

		// The reticles: same height and lane as the ship, further down the corridor
		this.near.setPosition(ship.cx + 170, y, ship.cy);
		this.near.setRotation(0, yaw, 0);
		renderer.pushQuad(this.near);
		this.far.setPosition(ship.cx + 420, y, ship.cy);
		this.far.setRotation(0, yaw, 0);
		renderer.pushQuad(this.far);
	}
}

// ---------------------------------------------------------------------------

/** The keys of the game, by the names passed to `addKeys()`. */
type Keys = Record<
	'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SPACE' | 'CTRL', Phaser.Input.Keyboard.Key
>;
/**
 * A group of enemies that waits further down the corridor: `x` is its map x in
 * pixels, `spawn` creates it once it comes into viewing distance.
 */
type Wave = { x: number; spawn: () => void };

/**
 * @classdesc
 * "Wisp Rail" - an into-the-screen rail shooter: the scene builds the corridor,
 * flies the camera through it and keeps score.
 *
 * Plugin features shown here: a level with floor and ceiling heights built in code,
 * a free chase camera with roll and pitch, fog with a matching `world.cullDistance`,
 * a sky, `world.seeThrough`, `world.flash()`, entity pooling, 3D entity checks
 * through the body `height`, and entities that draw their own quads.
 */
export class RailScene extends DioramaScene {
	/**
	 * Map x of the camera, in pixels; it flies in +x direction.
	 *
	 * @default 0
	 */
	camX = 0;
	/** The obstacle course of the current run. */
	terrain!: Terrain;
	/** The keys the ship is steered with. */
	keys!: Keys;
	/**
	 * The player's ship. After it was destroyed this still refers to the killed entity
	 * (test `_killed`) until the next one is spawned.
	 *
	 * @default null
	 */
	ship: Ship | null = null;
	/**
	 * Level of the gun, 1 to 3; see `Ship.fire()`.
	 *
	 * @default 1
	 */
	power = 1;

	/**
	 * The score.
	 *
	 * @default 0
	 */
	private score = 0;
	/**
	 * Ships left, including the one flying.
	 *
	 * @default 3
	 */
	private lives = 3;
	/**
	 * Number of enemies shot down; every sixth drops a capsule.
	 *
	 * @default 0
	 */
	private kills = 0;
	/**
	 * True once the game is lost or won; Space then starts a new run.
	 *
	 * @default false
	 */
	private over = false;
	/** The waves that have not appeared yet, sorted by their position. */
	private waves: Wave[] = [];
	/**
	 * The boss, while it is alive.
	 *
	 * @default null
	 */
	private boss: Boss | null = null;
	/**
	 * True once the boss has appeared in this run.
	 *
	 * @default false
	 */
	private bossSpawned = false;
	/**
	 * Runs until the next ship is spawned after one was lost; otherwise null.
	 *
	 * @default null
	 */
	private respawn: Timer | null = null;
	/**
	 * The smoothed state of the chase camera, which lags behind the ship a little: map
	 * y in pixels, height `z` in world units, roll and pitch in radians.
	 */
	private readonly cam = { y: CENTER_Y, z: 80, roll: 0, pitch: 0 };

	/** Score, ships and gun level: a Phaser text on top of the 3D view. */
	private hud!: Phaser.GameObjects.Text;
	/** The large centered text for warnings, game over and victory. */
	private banner!: Phaser.GameObjects.Text;
	/** The health bar of the boss, drawn with Phaser graphics. */
	private bossBar!: Phaser.GameObjects.Graphics;

	/** Creates the scene with the key 'rail'. */
	constructor() {
		super('rail');
	}

	/**
	 * Called by Phaser when the scene starts: sets up the plugin and the world (sky,
	 * fog, culling, animated tiles), the input and the Phaser HUD objects, hooks the
	 * camera flight into the scene's pre-update and starts the first run.
	 */
	create(): void {
		// Let the entities reach this scene
		S = this;
		// Initialize the plugin for this scene; a field of view of 70 degrees
		const diorama = setupDiorama(this.diorama, { fov: 70 });
		const world = diorama.world;
		G.sfx = createSfx(this);

		// Make the classes known to the world by name. (Needed for entities named in level
		// data; this game spawns everything in code and passes the classes themselves.)
		world.registerEntities({
			Ship, Shot, Drifter, Diver, Turret, Worm, WormSegment, Boss, Orb, Capsule, Guides, Spark, Explosion
		});
		world.gravity = 6; // For the debris only
		// The level is split into sectors of 4 x 4 tiles for culling
		world.sectorSize = 4;
		// A panorama behind the world, visible where there is no ceiling
		world.sky = new Sky(diorama.image('sky'));
		world.clearColor = [0.03, 0.05, 0.1];
		// Animate the rune panels of the walls: frames 3, 4, 5, 4 of the tileset, 0.18
		// seconds each. Tile numbers are zero based here, hence the - 1
		world.backgroundAnims = {
			'tiles-industrial': { [TILE.RUNE - 1]: new Animation(null, 0.18, [3, 4, 5, 4]) }
		};
		// Fog from 260 units on, densest at the viewing distance
		diorama.renderer.setFog(0x0a1424, 260, FAR);
		// Everything beyond the fog is skipped entirely
		world.cullDistance = FAR + 150;

		this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,CTRL') as Keys;
		// After the game is over, Space starts a new run
		this.input.keyboard!.on('keydown-SPACE', () => { if (this.over) { this.startLevel(); } });

		// The HUD is made of ordinary Phaser objects; they are displayed above the 3D view
		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f0f4ff', stroke: '#000', strokeThickness: 4 };
		this.hud = this.add.text(12, 10, '', style);
		this.banner = this.add.text(this.scale.width / 2, this.scale.height / 2 - 60, '', {
			...style, fontSize: '34px', align: 'center'
		}).setOrigin(0.5);
		this.bossBar = this.add.graphics();

		// Fly before the world (and with it all entities) is updated: the plugin updates
		// the world on the scene's UPDATE event, which comes after PRE_UPDATE and before
		// this scene's update()
		this.events.on(Phaser.Scenes.Events.PRE_UPDATE, this.fly, this);
		this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
			this.events.off(Phaser.Scenes.Events.PRE_UPDATE, this.fly, this);
		});

		this.startLevel();
	}

	/**
	 * Starts a run: builds the corridor from a new terrain, loads it as the level of
	 * the world, resets the game state and spawns the guides and the ship. Loading a
	 * level replaces the previous one with all its entities.
	 */
	private startLevel(): void {
		const world = this.diorama.world;
		const t = (this.terrain = createTerrain());

		// The map is drawn row by row as text for buildLevel() (see ../level.ts):
		// '#', 'M', 'R' are wall tiles, '.' and ',' floor below a ceiling, '*' floor under
		// the open sky, 'o', 'c', 'v' floor with a lamp.
		// Rows 0 and 6 are the side walls, rows 1-5 the lanes
		const lamps = 'ocv';
		const rows: string[] = [];
		const floorHeights: Rect[] = [], ceilingHeights: Rect[] = [];
		for (let y = 0; y < LANES + 2; y++) {
			let row = '';
			for (let x = 0; x < LENGTH; x++) {
				// A frame of wall around the map, with a mossy tile and a rune panel every 9 tiles
				const edge = y === 0 || y === LANES + 1 || x === 0 || x === LENGTH - 1;
				const tunnel = !t.open[x];
				if (edge) { row += x % 9 === 4 ? 'M' : x % 9 === 8 ? 'R' : '#'; }
				// Tunnel: a lamp in the middle lane every 7 tiles, in three colors
				else if (tunnel) { row += y === 3 && x % 7 === 3 ? lamps[Math.floor(x / 7) % 3] : x % 3 === 1 ? ',' : '.'; }
				else { row += '*'; }

				if (!edge) {
					// Heights are rectangles of [x1, y1, x2, y2, steps of 16]; here one per tile
					floorHeights.push([x, y, x, y, t.floor[x][y - 1]]);
					// In the open, the "ceiling" only sets how high the side walls are
					ceilingHeights.push([x, y, x, y, tunnel ? t.ceiling[x] : 4]);
				}
			}
			rows.push(row);
		}
		// buildLevel() makes level data with `heights` and `ceilingHeights` layers; from
		// these the world builds the raised floors and lowered ceilings and their sides
		world.loadLevel(buildLevel({ map: rows, floorHeights, ceilingHeights, tileset: 'tiles-industrial' }).level);

		// Start two tiles into the corridor
		this.camX = 2 * TILESIZE;
		this.score = 0;
		this.lives = 3;
		this.kills = 0;
		this.power = 1;
		this.over = false;
		this.boss = null;
		this.bossSpawned = false;
		this.respawn = null;
		this.banner.setText('');
		this.createWaves();
		world.spawnEntity(Guides, this.camX, CENTER_Y);
		this.spawnShip();
	}

	/**
	 * Finds a free spot for an enemy in a tile column: tries the given lane first, then
	 * the following ones (wrapping around), and takes the first one with enough room
	 * between floor and ceiling.
	 *
	 * @param tile - The tile column (map x in tiles).
	 * @param lane - The lane to try first, 0 based; values past the last lane wrap around.
	 * @param f - Where to place the enemy in the free height: 0 = bottom, 1 = top.
	 *
	 * @returns The spot as [map y in pixels, height in world units], or null if the
	 * column is blocked in every lane.
	 */
	private freeSpot(tile: number, lane: number, f: number): [number, number] | null {
		const t = this.terrain;
		for (let i = 0; i < LANES; i++) {
			const l = (lane + i) % LANES;
			// The free height, with a margin above the floor and room for the body below the top
			const lo = t.floor[tile][l] * 16 + 6;
			const hi = (t.open[tile] ? TOP : 64 + t.ceiling[tile] * 16) - 30;
			// Lane 0 is map row 1: its center is at 1.5 tiles
			if (hi - lo > 10) { return [(l + 1.5) * TILESIZE, lo + (hi - lo) * f]; }
		}
		return null;
	}

	/**
	 * Plans the enemies of the run: one wave every 5 tiles from tile 20 up to the boss
	 * stretch, in a fixed rotation of drifters, divers and turrets, with a worm in every
	 * sixth place. Nothing is spawned yet; `update()` does that when a wave comes into
	 * view.
	 */
	private createWaves(): void {
		const world = this.diorama.world;
		this.waves = [];
		// Stores a wave at a tile column; its spawn function gets the map x in pixels
		const add = (tile: number, spawn: (x: number) => void): void => {
			const x = tile * TILESIZE;
			this.waves.push({ x, spawn: () => spawn(x) });
		};

		for (let tile = 20, n = 0; tile < BOSS_START - 12; tile += 5, n++) {
			const lane = (n * 3) % LANES;
			if (n % 6 === 4) {
				// A worm, corkscrewing around the middle of the corridor
				add(tile, x => world.spawnEntity(Worm, x, CENTER_Y, { z0: 64 }));
			}
			else if (n % 3 === 0) {
				// Three drifters in a row, each a bit further along in the weaving
				add(tile, x => {
					const spot = this.freeSpot(tile, lane, 0.5);
					if (!spot) { return; }
					for (let i = 0; i < 3; i++) {
						world.spawnEntity(Drifter, x + i * 70, spot[0], { z0: limit(spot[1], 20, 110), phase: i * 0.9 });
					}
				});
			}
			else if (n % 3 === 1) {
				// Two divers, a low and a high one, two lanes apart
				add(tile, x => {
					const a = this.freeSpot(tile, lane, 0.3), b = this.freeSpot(tile, lane + 2, 0.7);
					if (a) { world.spawnEntity(Diver, x, a[0], { z0: a[1] }); }
					if (b) { world.spawnEntity(Diver, x + 90, b[0], { z0: b[1] }); }
				});
			}
			else {
				// A turret
				add(tile, x => {
					// On the ground, but not on top of a block
					if (this.terrain.floor[tile][lane] <= 4) {
						world.spawnEntity(Turret, x + TILESIZE / 2, (lane + 1.5) * TILESIZE);
					}
				});
			}
		}
		this.waves.sort((a, b) => a.x - b.x);
	}

	/** Spawns a ship in the middle of the corridor, `SHIP_AHEAD` of the camera. */
	private spawnShip(): void {
		this.ship = this.diorama.world.spawnEntity(Ship, this.camX + SHIP_AHEAD, CENTER_Y, { z0: 70 });
	}

	// ------------------------------------------------------------------
	// Called by the entities

	/**
	 * Fires an enemy shot at the ship; (offY, offZ) aim beside it.
	 *
	 * @param x - Map x of the muzzle, in pixels.
	 * @param y - Map y of the muzzle, in pixels.
	 * @param z - Height of the muzzle, in world units.
	 * @param ship - The ship to aim at.
	 * @param speed - Speed of the shot relative to the ship, in pixels per second.
	 * @param offY - Optional. Sideways offset of the target point, in pixels. Default 0.
	 * @param offZ - Optional. Vertical offset of the target point, in world units. Default 0.
	 */
	fireOrb(x: number, y: number, z: number, ship: Ship, speed: number, offY = 0, offZ = 0): void {
		// The normalized direction from the muzzle to the target point
		const dx = ship.cx - x, dy = ship.cy + offY - y, dz = ship.cz + offZ - z;
		const d = Math.hypot(dx, dy, dz) || 1;
		// The ship itself flies at SPEED, so the shot's speed is relative to that
		this.diorama.world.spawnEntity(Orb, x, y, {
			z0: z - 6, vx: SPEED + (dx / d) * speed, vy: (dy / d) * speed, vz: (dz / d) * speed
		});
	}

	/**
	 * Called by an enemy that was shot down: scores, ends the game if it was the boss
	 * and drops a capsule for every sixth kill.
	 *
	 * @param enemy - The enemy that was shot down.
	 */
	enemyDown(enemy: Enemy): void {
		this.score += enemy.score;
		this.kills++;
		if (enemy === this.boss) {
			this.boss = null;
			this.over = true;
			this.banner.setText(`CORRIDOR CLEARED!\nScore ${this.score}\nSpace to play again`);
		}
		else if (this.kills % 6 === 0) {
			this.diorama.world.spawnEntity(Capsule, enemy.cx, enemy.cy, { z0: enemy.pos.z });
		}
	}

	/**
	 * Called by a capsule the ship picked up: the gun gains a level; at the highest
	 * level there are 500 points instead.
	 */
	collect(): void {
		if (this.power < 3) { this.power++; }
		else { this.score += 500; }
		this.diorama.world.flash(0xffe080, 0.3, 0.5);
		G.sfx('pickup');
	}

	/**
	 * Called by the ship when it was destroyed: takes a life and a gun level, shakes
	 * the Phaser camera (and with it the 3D view), and either schedules the next ship
	 * or ends the game.
	 */
	shipLost(): void {
		// After the boss is down (or the last ship is gone) nothing more can be lost
		if (this.over) { return; }
		this.lives--;
		this.power = Math.max(1, this.power - 1);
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
	 * Advances the flight; runs on the scene's PRE_UPDATE event, before the world
	 * updates the entities. Moves the camera down the corridor, loops the corridor
	 * during the boss fight, lets the chase camera follow the ship and sets the see
	 * through hole.
	 */
	private fly(): void {
		const diorama = this.diorama, tick = diorama.tick;
		this.camX += SPEED * tick;

		// The boss fight happens in an endless corridor: near its end, jump
		// back by a whole number of pattern repeats. Nobody will notice.
		if (this.camX > LOOP_AT * TILESIZE) {
			const shift = LOOP_TILES * TILESIZE;
			this.camX -= shift;
			// Everything that lives in the world moves back with the camera
			for (const ent of diorama.world.entities) {
				ent.pos.x -= shift;
				if (ent instanceof Worm) {
					// The recorded path of a worm holds map positions, too
					for (let i = 0; i < ent.path.length; i += 3) { ent.path[i] -= shift; }
				}
			}
		}

		// The chase camera follows the ship only part of the way, and leans into turns
		const ship = this.ship, cam = this.cam;
		if (ship && !ship._killed) {
			const k = Math.min(1, tick * 5);
			// 60% of the ship's sideways offset, 55% of its height offset from 80 units
			cam.y += (CENTER_Y + (ship.cy - CENTER_Y) * 0.6 - cam.y) * k;
			cam.z += (80 + (ship.cz - 80) * 0.55 - cam.z) * k;
			cam.roll += (ship.lean * 0.1 - cam.roll) * k;
			cam.pitch += (ship.climb * 0.05 - cam.pitch) * k;
		}
		// Pillars between the camera and the ship are cut open, so the ship is never hidden
		diorama.world.seeThrough = ship && !ship._killed
			? { x: ship.cx, y: ship.cy, z: ship.cz, radius: 46 }
			: null;

		// Map position and height (GL y: half a tile below the height above the base
		// floor). The rotation is pitch, roll, yaw; a yaw of -90 degrees looks along +x
		const camera = diorama.camera;
		camera.setPosition(this.camX, cam.y, cam.z - TILESIZE / 2);
		camera.setRotation(cam.pitch, cam.roll, -Math.PI / 2);
	}

	/**
	 * Called by Phaser every frame, after the plugin has updated the world: spawns the
	 * waves that come into view and the boss, respawns the ship and refreshes the HUD.
	 *
	 * @override
	 */
	override update(): void {
		// Waves are sorted by position: spawn those within viewing distance
		while (this.waves.length && this.waves[0].x < this.camX + FAR) {
			this.waves.shift()!.spawn();
		}

		// The boss appears 6 tiles into the boss stretch, 1000 pixels ahead of the camera
		if (!this.bossSpawned && this.camX > (BOSS_START + 6) * TILESIZE) {
			this.bossSpawned = true;
			this.boss = this.diorama.world.spawnEntity(Boss, this.camX + 1000, CENTER_Y, { z0: 44 });
			this.banner.setText('WARNING');
			this.time.delayedCall(1500, () => { if (!this.over) { this.banner.setText(''); } });
			G.sfx('thunder');
		}

		if (this.respawn && this.respawn.delta() >= 0) {
			this.respawn = null;
			this.spawnShip();
		}

		this.hud.setText(
			`SCORE ${String(this.score).padStart(6, '0')}   SHIPS ${'▶'.repeat(Math.max(this.lives, 0))}   POWER ${this.power}`
		);

		// The health of the boss as a bar of at most 300 pixels (90 is its full health)
		const g = this.bossBar;
		g.clear();
		if (this.boss && !this.boss._killed) {
			const w = 300, x = (this.scale.width - w) / 2;
			g.fillStyle(0x000000, 0.6).fillRect(x - 2, 40, w + 4, 12);
			g.fillStyle(0xd060ff).fillRect(x, 42, (w * Math.max(this.boss.health, 0)) / 90, 8);
		}
	}
}
