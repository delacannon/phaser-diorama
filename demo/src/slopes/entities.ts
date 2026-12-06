import { AnimationSheet, Entity, type EntitySettings, STAIRS, Timer, type TraceResult, type World } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { TILESIZE } from '../level';
import { HERO } from './assets';
import { PLAY_ROW, PLAY_Y } from './terrain';

/** `world.gravity`: subtracted from `vel.z` (units per 1/60 s) per second - 684 units/s². */
export const GRAVITY = 11.4;
/** Take-off `vel.z` of a full jump, in units per 1/60 s: about 60 units high. */
const JUMP = 4.78;
/** `vel.z` is cut down to this when the jump key is released early. */
const JUMP_CUT = 1.6;
/** Running: acceleration in pixels/s². With the drag it levels out at `Hero.topSpeed`. */
const RUN_ACCEL = 900;
/** How hard a slope pulls a runner along the map x axis, in pixels/s² (times sin * cos). */
const RUN_PULL = 600;
/** The same for the rolling hero and for the boulder: a ball has no feet to brake with. */
const ROLL_PULL = 1000;
/** Rolling resistance, in pixels/s², and air drag per pixel/s of speed. */
const ROLL_FRICTION = 30;
const ROLL_DRAG = 0.1;
/** The boulder is slowed down more, so that it can be dodged. */
const BOULDER_DRAG = 0.3;
/** Braking of a hero who neither runs nor rolls, in pixels/s²: on gentle and on steep ground. */
const GRIP = 900;
const GRIP_STEEP = 140;
/** Slopes steeper than this (rise per pixel) are too slippery to stand on. */
const SLIPPERY = 0.6;
/** Height differences per pixel above this are cliffs and walls, not slopes. */
const CLIFF = 1.5;
/**
 * A crest launches the hero when the speed at which the ground falls away from the
 * straight line of travel exceeds this, in world units per second.
 */
const LAUNCH = 150;
/** A rolling hero breaks crates and bowls over mossbacks at this speed, in pixels/s. */
export const SMASH = 220;
/** The hero is lost below this height: only the bottom of a pit is that low. */
const PIT_Z = 20;

/** What the entities need from the scene. SlopesScene implements it. */
export interface SlopesGame {
	/** 'title' until the game starts, then 'play' until it is 'won' or 'lost'. */
	state: 'title' | 'play' | 'won' | 'lost';
	/** The input of this frame: -1/0/1 for left/right, jump and roll held. */
	pad: { dx: number; jump: boolean; roll: boolean };
	/** The player's entity. */
	hero: Hero;
	/** Plays a sound effect by name. */
	sfx: (name: string) => void;
	/** Takes a life and respawns the hero or ends the game. */
	loseLife(): void;
}

/**
 * Returns the scene an entity lives in. The plugin is a Phaser scene plugin, so its
 * `scene` is reachable from every entity through `world.system`.
 *
 * @param e - Any entity of the game.
 *
 * @returns The scene, as the entities see it.
 */
const game = (e: Entity): SlopesGame => e.world.system.scene as unknown as SlopesGame;

/**
 * Measures the slope of the play row at a map position: `world.getFloorHeight()` follows
 * ramps (and treats stairs as ramps), so two samples a few pixels apart give the rise.
 * Both sides are sampled; a side that turns out to be a cliff or a wall is ignored.
 *
 * @param world - The world.
 * @param x - Map x, in pixels.
 *
 * @returns The rise in world units per pixel towards the east: 0.25 on a ramp that
 * climbs one step (16 units) per tile, -1 on one that drops a whole tile.
 */
export function slopeAt(world: World, x: number): number {
	const h = world.getFloorHeight(x, PLAY_Y);
	const west = (h - world.getFloorHeight(x - 4, PLAY_Y)) / 4;
	const east = (world.getFloorHeight(x + 4, PLAY_Y) - h) / 4;
	const w = Math.abs(west) < CLIFF, e = Math.abs(east) < CLIFF;
	return w && e ? (west + east) / 2 : w ? west : e ? east : 0;
}

/**
 * The acceleration of a slope along the map x axis: gravity along the slope
 * (sin), projected back onto the map (cos).
 *
 * @param slope - Rise per pixel, see `slopeAt()`.
 * @param pull - Strength, in pixels/s².
 *
 * @returns The acceleration in pixels/s²; negative (westwards) on ground that rises east.
 */
function slopePull(slope: number, pull: number): number {
	return (-pull * slope) / (1 + slope * slope);
}

/**
 * Moves a speed towards 0.
 *
 * @param v - The speed.
 * @param amount - By how much to reduce it; not negative.
 *
 * @returns The new speed; it does not change sign.
 */
function brake(v: number, amount: number): number {
	return v > 0 ? Math.max(v - amount, 0) : Math.min(v + amount, 0);
}

/**
 * The plugin's collision trace treats a floor more than `stepHeight` above the entity
 * as a wall, and compares the height at the NEW position with the height of the entity
 * before the move. On a ramp that difference is the climb of one frame: a fast entity on
 * a steep ramp (or any entity at a low frame rate) would be stopped in the middle of
 * the slope. So while an entity runs up a ramp, allow the climb of this frame.
 *
 * @param e - The entity, on the play row; it has to be called before `super.update()`.
 * @param base - The regular `stepHeight` of the entity.
 *
 * @returns The `stepHeight` to use for this frame.
 */
function climbStep(e: Entity, base: number): number {
	const hm = e.world.heightMap!;
	const half = e.size.x / 2, dir = Math.sign(e.vel.x);
	const move = Math.abs(e.vel.x) * e.world.system.tick;
	// The ramp the leading edge will be on after the move counts as well as the one
	// under the center: the trace tests the tile of the leading edge
	for (const x of [e.pos.x + half, e.pos.x + half + dir * (half + move)]) {
		const tx = Math.floor(x / TILESIZE), i = PLAY_ROW * hm.width + tx;
		const up = hm.stairs[i] === STAIRS.EAST ? 1 : hm.stairs[i] === STAIRS.WEST ? -1 : 0;
		if (up && up === dir) { return Math.max(base, (move + half) * (hm.rise[i] / TILESIZE) + 1); }
	}
	return base;
}

/**
 * WORKAROUND for a plugin bug (World.checkEntities): the mark that keeps a pair of
 * entities from being checked twice per frame is never cleared, so `check()` is only
 * called on the first frame two entities touch - thorns would hurt once and never
 * again, crates would stop the hero for one frame only. Clearing the mark in every
 * `update()` gives the documented behaviour: one `check()` per frame while they overlap.
 *
 * @param e - The entity that is being updated.
 */
function recheck(e: Entity): void {
	e.__checkedBy = 0;
}

/**
 * Spawns a burst of sparks.
 *
 * @param world - The world.
 * @param x - Map x of the burst, in pixels.
 * @param z - Height of the burst, in world units.
 * @param count - Number of sparks.
 */
function burst(world: World, x: number, z: number, count: number): void {
	for (let i = 0; i < count; i++) { world.spawnEntity(Spark, x, PLAY_Y, { z0: z }); }
}

/**
 * @classdesc
 * The player: Pip, who runs, jumps and rolls. The plugin's Entity physics move it (the
 * collision trace along the strip, gravity, landing on the floor height, `standing`),
 * and since `world.getFloorHeight()` follows ramps, walking up and down slopes needs no
 * code at all. What this class adds is MOMENTUM: it sets `vel.x` itself, from the input
 * and from the slope under its feet (`slopeAt()`), and decides when a crest is taken
 * fast enough to leave the ground.
 */
export class Hero extends Entity {
	/** @override Type A is what gems, hazards and the goal check against. */
	override type = Entity.TYPE.A;
	/** @override A narrow box: the floor height is sampled below its center. */
	override size = { x: 12, y: 12 };
	/** @override The body height, for entity checks: a jump clears thorns and mossbacks. */
	override height = 26;
	/** @override One world unit per sprite pixel: the hero is 32 units tall. */
	override scale = 1;
	/** @override */
	override animSheet = new AnimationSheet('slopes-hero', 32, 32);
	/** @override Far above anything the hero reaches; `vel.z` is limited to the fall speed. */
	override maxVel = { x: 560, y: 0, z: 12 };
	/** @override A dynamic point light: Pip glows a little. */
	override light = { r: 0.7, g: 0.5, b: 0.25, radius: 70 };

	/** Direction the hero looks in: 1 = east (right), -1 = west. */
	facing = 1;
	/** True while curled up: no input, hardly any friction, and the slope pulls harder. */
	rolling = false;
	/** The speed running levels out at on flat ground, in pixels per second. */
	topSpeed = 230;
	/** Set to false to see the plugin's raw behaviour on steep ramps, see `climbStep()`. */
	steepFix = true;
	/** Number of crest launches so far (not jumps), for the tests. */
	launches = 0;
	/** Runs (delta < 0) while the hero can not be hurt, after losing a life. */
	readonly safe = new Timer();
	/** Runs for a moment after jump was pressed, so a press just before landing counts. */
	private readonly jumpBuffer = new Timer();
	/** Runs for a moment after leaving the ground, so a slightly late jump still works. */
	private readonly coyote = new Timer();
	/** Seconds since the hero landed; 0 in the air. */
	private groundTime = 0;
	/** Whether jump was held in the last update, to detect new presses. */
	private wasJump = false;
	/** True from a jump until the next landing: only jumps can be cut short. */
	private jumping = false;

	/**
	 * Sets up the animations and puts the hero on the ground.
	 *
	 * @override
	 * @param x - Map x of the center of the hero, in pixels.
	 * @param _y - Ignored; the hero always is in the play row.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		this.addAnim('idle', 0.45, HERO.IDLE);
		this.addAnim('run', 0.07, HERO.RUN);
		this.addAnim('jump', 1, HERO.JUMP);
		this.addAnim('fall', 1, HERO.FALL);
		this.addAnim('ball', 1, HERO.BALL);
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
	}

	/**
	 * Puts the hero back on the ground at a checkpoint, unhurtable for a moment.
	 *
	 * @param x - Map x of the checkpoint, in pixels.
	 */
	respawn(x: number): void {
		this.pos.x = x - this.size.x / 2;
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
		this.vel.x = this.vel.z = 0;
		this.rolling = false;
		this.safe.set(1.5);
		// Moved outside of the physics: tell the plugin, so it is drawn in its new sector
		this.updateQuad();
	}

	/**
	 * Throws the hero into the air (springs, stomping).
	 *
	 * @param vz - The new `vel.z`, in units per 1/60 s.
	 */
	bounce(vz: number): void {
		this.vel.z = vz;
		this.standing = this.jumping = false;
	}

	/**
	 * One frame: speed from input and slope, crest launch, jump - then the plugin's
	 * physics - then keeping the hero on ground that falls away slowly.
	 *
	 * @override
	 */
	override update(): void {
		const g = game(this), world = this.world, tick = world.system.tick;
		const playing = g.state === 'play';
		recheck(this);
		const dx = playing ? g.pad.dx : 0;
		const floor = (x: number): number => world.getFloorHeight(x, PLAY_Y);
		const cx = this.pos.x + this.size.x / 2;
		const slope = slopeAt(world, cx);
		const grounded = this.standing;
		let v = this.vel.x, airborne = false;
		if (dx) { this.facing = dx; }

		if (grounded) {
			this.rolling = playing && g.pad.roll;
			this.jumping = false;
			const pull = slopePull(slope, this.rolling ? ROLL_PULL : RUN_PULL);
			if (this.rolling) {
				// A ball: only the slope and a little friction act on it
				v = brake(v + pull * tick, (ROLL_FRICTION + Math.abs(v) * ROLL_DRAG) * tick);
			}
			else if (dx) {
				// Running: the drag grows with the speed, so it levels out at topSpeed on
				// the flat, below it uphill and above it downhill
				v += (RUN_ACCEL * (dx - v / this.topSpeed) + pull) * tick;
			}
			else {
				const grip = Math.abs(slope) > SLIPPERY ? GRIP_STEEP : GRIP;
				// Static friction: at rest on a gentle slope nothing moves at all
				v = Math.abs(v) < 8 && Math.abs(pull) < grip ? 0 : brake(v + pull * tick, grip * tick);
			}

			// A crest? Compare the rise of the ground behind and ahead of the hero: where
			// it bends away faster than gravity can follow, the hero leaves it on a
			// ballistic arc that starts in the direction of the ground behind
			const d = Math.sign(v), speed = Math.abs(v);
			const behind = (floor(cx - d * 4) - floor(cx - d * 12)) / 8, ahead = (floor(cx + d * 8) - floor(cx)) / 8;
			this.groundTime += tick;
			if (
				// Not right after landing: then "behind" is not where the hero came from
				this.groundTime > 0.1 && Math.abs(behind) < CLIFF && ahead < CLIFF &&
				(behind - Math.max(ahead, -CLIFF)) * speed > LAUNCH
			) {
				this.vel.z = (behind * speed) / 60; // vel.z is in units per 1/60 s
				this.standing = false;
				airborne = true;
				this.launches++;
			}
		}
		else {
			this.groundTime = 0;
			if (dx && !this.rolling && v * dx < this.topSpeed) { v += dx * 500 * tick; } // A little air control
		}
		this.vel.x = v;

		// Jump: nothing but an upward velocity; world.gravity does the rest
		const held = playing && g.pad.jump;
		if (held && !this.wasJump) { this.jumpBuffer.set(0.12); }
		this.wasJump = held;
		if (grounded) { this.coyote.set(0.1); }
		if (this.jumpBuffer.delta() < 0 && this.coyote.delta() < 0) {
			// Jumping off a rising slope adds some of its upward speed
			this.vel.z = JUMP + Math.max(0, (slope * v) / 60) * 0.5;
			this.standing = false;
			airborne = this.jumping = true;
			this.jumpBuffer.set(0);
			this.coyote.set(0);
			g.sfx('jump');
		}
		else if (this.jumping && !held && this.vel.z > JUMP_CUT) {
			this.vel.z = JUMP_CUT; // Key released on the way up: a lower jump
		}

		// The sprite: `flipX` mirrors it; `tile.quad.rotation[2]` turns the billboard
		// around the view axis - to lean into the slope, or to spin as a ball
		const quad = this.tile!.quad;
		this.flipX = this.facing < 0;
		this.height = this.rolling ? 16 : 26;
		if (this.rolling) {
			this.currentAnim = this.anims.ball;
			quad.rotation[2] -= (v * tick) / 14;
		}
		else {
			this.currentAnim = this.anims[!this.standing ? (this.vel.z > 0 ? 'jump' : 'fall') : Math.abs(v) > 12 ? 'run' : 'idle'];
			quad.rotation[2] += ((this.standing ? Math.atan(slope) * 0.8 : 0) - quad.rotation[2]) * Math.min(1, tick * 14);
		}

		this.stepHeight = this.steepFix ? climbStep(this, 8) : 8;
		// The plugin's physics: gravity, the move along the strip (blocked by floors more
		// than `stepHeight` above `pos.z`), landing on the floor height and `standing`
		super.update();

		// The plugin keeps a standing entity on ground that drops by up to `stepHeight`
		// per frame. Running down a steep ramp at speed drops faster: stick to the ground
		// as long as it is a slope and no launch or jump took the hero off it
		if (grounded && !airborne && !this.standing && this.vel.z <= 0) {
			const ground = floor(this.pos.x + this.size.x / 2);
			if (this.pos.z - ground < Math.abs(this.vel.x) * tick * CLIFF + 2) {
				this.pos.z = ground;
				this.vel.z = 0;
				this.standing = true;
				this.updateQuad();
			}
		}

		quad.setAlpha(this.safe.delta() < 0 && Math.sin(Timer.time * 40) > 0 ? 0.3 : 1);
		if (this.pos.z < PIT_Z) { g.loseLife(); }
	}
}

/**
 * @classdesc
 * Everything on the strip that does not move by itself: gems, thorns, lanterns, springs
 * and the goal are instances of this class, told apart only by their spawn settings
 * (`Entity.init()` copies them onto the entity). No physics, but the plugin's entity
 * checks: with a body `height` on both sides, `check()` is only called when the boxes
 * also overlap vertically.
 */
export class Prop extends Entity {
	/** @override Props are told when the hero (type A) touches them. */
	override checkAgainst = Entity.TYPE.A;
	/** @override One world unit per sprite pixel. */
	override scale = 1;
	/** Height of the bottom of the entity, in world units. */
	z0 = 0;
	/** The frames of the animation, and the time each one is shown, in seconds. */
	frames: number[] = [0];
	frameTime = 0.12;
	/** True to play the animation once and stop on its last frame (rewind it to replay). */
	playOnce = false;
	/** How far the entity bobs up and down around `z0`, in world units. */
	bob = 0;
	/** Called while the hero touches the entity. */
	touch: (prop: Prop, hero: Hero) => void = () => {};

	/**
	 * Applies the settings, then centers the entity on a map x in the play row.
	 *
	 * @override
	 * @param x - Map x of the center of the entity, in pixels.
	 * @param _y - Ignored.
	 * @param settings - Optional. `z0` and whatever else differs from the class defaults.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x, PLAY_Y, settings);
		// Only now `size` is the one from the settings
		this.pos.x -= this.size.x / 2;
		this.pos.y -= this.size.y / 2;
		this.pos.z = this.z0;
		this.addAnim('idle', this.frameTime, this.frames, this.playOnce);
	}

	/**
	 * Bobs, advances the animation and syncs the sprite; no physics.
	 *
	 * @override
	 */
	override update(): void {
		recheck(this);
		if (this.bob) { this.pos.z = this.z0 + Math.sin(Timer.time * 4 + this.pos.x) * this.bob; }
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * @override
	 * @param other - The hero.
	 */
	override check(other: Entity): void {
		this.touch(this, other as Hero);
	}
}

/**
 * @classdesc
 * A crate. It stops a running hero like a wall (it can be jumped), but a hero who
 * rolls into it at SMASH speed or faster breaks it, and the crates on top of it.
 */
export class Crate extends Prop {
	/** @override */
	override size = { x: 24, y: 12 };
	/** @override */
	override height = 24;
	/** @override */
	override animSheet = new AnimationSheet('slopes-crate', 24, 24);

	/**
	 * @override
	 * @param other - The hero.
	 */
	override check(other: Entity): void {
		const hero = other as Hero;
		if (hero.rolling && Math.abs(hero.vel.x) >= SMASH) {
			for (const e of this.world.entities) {
				if (e instanceof Crate && e.pos.x === this.pos.x && e.pos.z >= this.pos.z) {
					burst(this.world, e.pos.x + 12, e.pos.z + 12, 8);
					e.kill();
				}
			}
			hero.vel.x *= 0.95;
			game(this).sfx('boom');
			return;
		}
		// Too slow: push the hero back out on the side it came from
		const left = hero.pos.x + hero.size.x / 2 < this.pos.x + this.size.x / 2;
		hero.pos.x = left ? this.pos.x - hero.size.x : this.pos.x + this.size.x;
		if ((hero.vel.x > 0) === left) { hero.vel.x = 0; }
	}
}

/**
 * @classdesc
 * A mossy beetle that patrols a stretch of the strip. It is moved by the plugin's
 * physics with a constant `vel.x`, so it walks up and down ramps by itself. Touching it
 * costs a life, unless the hero lands on it or rolls into it at speed.
 */
export class Mossback extends Entity {
	/** @override */
	override checkAgainst = Entity.TYPE.A;
	/** @override */
	override size = { x: 22, y: 12 };
	/** @override */
	override height = 16;
	/** @override */
	override scale = 1;
	/** @override */
	override animSheet = new AnimationSheet('slopes-mossback', 32, 20);
	/** How far it strays from where it was spawned, in pixels. */
	range = 150;
	/** Current direction on the map x axis: 1 or -1. */
	dir = -1;
	/** Map x (a `pos.x`) of the middle of the patrol, in pixels. */
	private home = 0;

	/**
	 * @override
	 * @param x - Map x of the center of the patrol, in pixels.
	 * @param _y - Ignored.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		this.addAnim('walk', 0.15, [0, 1]);
		this.home = this.pos.x;
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
	}

	/**
	 * Walks; turns around at the ends of the patrol.
	 *
	 * @override
	 */
	override update(): void {
		recheck(this);
		if (Math.abs(this.pos.x - this.home) > this.range) { this.dir = this.pos.x > this.home ? -1 : 1; }
		this.vel.x = this.dir * 40;
		this.flipX = this.dir < 0;
		// Lean into the slope, like the hero
		this.tile!.quad.rotation[2] = Math.atan(slopeAt(this.world, this.pos.x + this.size.x / 2));
		super.update();
	}

	/**
	 * Turns around at walls and steps.
	 *
	 * @override
	 * @param res - The result of the plugin's collision trace.
	 */
	override handleMovementTrace(res: TraceResult): void {
		if (res.collision.x) { this.dir = -this.dir; }
		super.handleMovementTrace(res);
	}

	/**
	 * @override
	 * @param other - The hero.
	 */
	override check(other: Entity): void {
		const hero = other as Hero, g = game(this);
		const stomped = hero.vel.z < 0 && hero.pos.z > this.pos.z + 5;
		if (!stomped && !(hero.rolling && Math.abs(hero.vel.x) >= SMASH)) {
			g.loseLife();
			return;
		}
		if (stomped) { hero.bounce(3.6); }
		burst(this.world, this.pos.x + 11, this.pos.z + 8, 10);
		g.sfx('pop');
		this.kill();
	}
}

/**
 * @classdesc
 * A boulder that waits on a hill top until the hero climbs towards it, then rolls down:
 * the same slope logic as the rolling hero (`slopeAt()`), on top of the plugin's physics.
 * It breaks up once it has run out on flat ground, and a new one appears on the hill.
 */
export class Boulder extends Entity {
	/** @override */
	override checkAgainst = Entity.TYPE.A;
	/** @override */
	override size = { x: 22, y: 12 };
	/** @override */
	override height = 26;
	/** @override */
	override scale = 1;
	/** @override */
	override animSheet = new AnimationSheet('slopes-boulder', 28, 28);
	/** True while it rolls; false while it waits at its home. */
	rolls = false;
	/** How close the hero has to come from the west to set it off, in pixels. */
	trigger = 5.5 * TILESIZE;
	/** Map x (a `pos.x`) it waits at, in pixels. */
	private home = 0;
	/** True once it has been on a slope: only then flat ground ends its run. */
	private wasOnSlope = false;
	/** Seconds it has been on flat ground or stuck since it left the slope. */
	private idle = 0;
	/** Runs (delta < 0) while a new boulder may not start yet. */
	private readonly rest = new Timer();

	/**
	 * @override
	 * @param x - Map x of the center of the boulder, in pixels.
	 * @param _y - Ignored.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		this.addAnim('idle', 1, [0]);
		this.home = this.pos.x;
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
	}

	/**
	 * Waits for the hero, or rolls.
	 *
	 * @override
	 */
	override update(): void {
		const world = this.world, tick = world.system.tick, g = game(this);
		recheck(this);
		if (!this.rolls) {
			const gap = this.pos.x - g.hero.pos.x;
			if (g.state === 'play' && gap > 0 && gap < this.trigger && this.rest.delta() >= 0) {
				this.rolls = true;
				this.vel.x = -90; // A push towards the slope
				g.sfx('thunder');
			}
		}
		else {
			const slope = slopeAt(world, this.pos.x + this.size.x / 2);
			this.vel.x = brake(this.vel.x + slopePull(slope, ROLL_PULL) * tick, (15 + Math.abs(this.vel.x) * BOULDER_DRAG) * tick);
			this.wasOnSlope ||= slope !== 0;
			this.idle = this.wasOnSlope && (slope === 0 || Math.abs(this.vel.x) < 10) ? this.idle + tick : 0;
			this.tile!.quad.rotation[2] -= (this.vel.x * tick) / 14;
			if (this.idle > 0.45 || this.pos.z < PIT_Z) { this.crumble(); }
		}
		this.stepHeight = climbStep(this, 8);
		super.update();
	}

	/** Breaks the boulder up and puts a new one on the hill top, to wait again. */
	private crumble(): void {
		burst(this.world, this.pos.x + 11, this.pos.z + 12, 12);
		game(this).sfx('hit');
		this.pos.x = this.home;
		this.pos.z = this.world.getFloorHeight(this.home + this.size.x / 2, PLAY_Y);
		this.vel.x = this.vel.z = this.idle = 0;
		this.rolls = this.wasOnSlope = false;
		this.rest.set(1.2);
	}

	/**
	 * Stops at walls.
	 *
	 * @override
	 * @param res - The result of the plugin's collision trace.
	 */
	override handleMovementTrace(res: TraceResult): void {
		super.handleMovementTrace(res);
		if (res.collision.x && this.rolls) { this.idle = 1; }
	}

	/**
	 * @override
	 */
	override check(): void {
		if (this.rolls) { game(this).loseLife(); }
	}
}
