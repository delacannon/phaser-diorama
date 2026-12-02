import { AnimationSheet, Entity, type EntitySettings, Timer, type TraceResult } from 'phaser-diorama';
import { HERO, HERO_SHEET } from './assets';
import type { RunnerGame } from './entities';
import { BASE, JUMP_TIME, LANE_COLS, laneX, TS } from './track';

/**
 * `world.gravity` of the example. It is subtracted from `vel.z` (world units per 1/60 s)
 * every second, so 15.3 is 918 units/s².
 */
export const GRAVITY = 15.3;
/** Take-off `vel.z` of a jump: with `GRAVITY` it lasts `JUMP_TIME` and peaks 36 units up. */
const JUMP_VZ = (GRAVITY * JUMP_TIME) / 2;
/** Body height while running, in world units: does not fit under a beam. */
const STAND = 34;
/** Body height while sliding: fits under a beam. */
const CROUCH = 14;
/** Seconds a slide lasts (longer if there is no room to get up yet). */
const SLIDE_TIME = 0.65;
/** Below this height the runner is lost in a pit. */
const PIT_Z = BASE - 10;

const heroSheet = new AnimationSheet(HERO_SHEET, 32, 40);

/**
 * @classdesc
 * The runner. It is moved by the plugin's Entity physics against the REAL level
 * geometry that the track writes: `vel.y` runs it along the strip, `vel.z` and
 * `world.gravity` make the jump, and the collision trace of `Entity.update()` decides
 * what is an obstacle - a barrier is a floor more than `stepHeight` above the runner, a
 * beam a ceiling with less headroom than the body `height` (which a slide lowers), a
 * block a solid tile, the far side of a pit a floor that is too high once the runner has
 * dropped into it. Any of them stopping the runner is a hit.
 */
export class Runner extends Entity {
	/** @override Type A is what pickups and motes check against. */
	override type = Entity.TYPE.A;
	/** @override */
	override size = { x: 20, y: 20 };
	/** @override The body height: used for the headroom test and for entity checks. */
	override height = STAND;
	/** @override Barriers are 20 units high: they block, unless the runner is in the air. */
	override stepHeight = 8;
	/** @override One world unit per sprite pixel: 40 units tall. */
	override scale = 1;
	/** @override */
	override animSheet = heroSheet;
	/** @override Only used for the tumble at the end of a run (pixels/s²). */
	override friction = { x: 0, y: 260 };

	/** The scene; set through the spawn settings. */
	game!: RunnerGame;
	/** The lane the runner is in or moving to: 0..2. */
	lane = 1;
	/** Map x the runner steers to, in pixels: tweened from lane to lane. */
	steerX = laneX(1);
	/** True while sliding. */
	sliding = false;
	/** Runs (delta < 0) for a moment after jump was pressed: a press just before landing counts. */
	private readonly jumpBuffer = new Timer();
	/** Runs while the slide lasts. */
	private readonly slideTimer = new Timer();

	/**
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - `game`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x - 10, y - 10, settings);
		this.pos.z = BASE;
		this.addAnim('run', 0.075, HERO.RUN);
		this.addAnim('jump', 1, [HERO.JUMP]);
		this.addAnim('fall', 1, [HERO.FALL]);
		this.addAnim('slide', 1, [HERO.SLIDE]);
		this.addAnim('lean', 1, [HERO.LEAN]);
		this.addAnim('tumble', 0.11, HERO.TUMBLE);
	}

	/**
	 * Moves one lane to the left or right, with a short tween of `steerX`.
	 *
	 * @param dir - -1 = left, 1 = right.
	 */
	steer(dir: number): void {
		const lane = Math.min(2, Math.max(0, this.lane + dir));
		if (lane === this.lane) { return; }
		this.lane = lane;
		this.game.tweens.add({ targets: this, steerX: laneX(lane), duration: 120, ease: 'Sine.easeOut' });
	}

	/** Jump was pressed: takes off on the next update in which the runner stands. */
	jump(): void {
		this.jumpBuffer.set(0.14);
	}

	/** Slide was pressed: ducks for a moment; in the air it also drops like a stone. */
	slide(): void {
		this.sliding = true;
		this.slideTimer.set(SLIDE_TIME);
		if (!this.standing) { this.vel.z = Math.min(this.vel.z, -7); }
		this.game.sfx('saw');
	}

	/**
	 * Tests whether the runner could not stand upright where it is: inside a solid tile,
	 * or below a ceiling that is too low. Checked at the front, middle and back of its box.
	 *
	 * @returns True if a standing, solid runner would be stuck here.
	 */
	cramped(): boolean {
		const world = this.world, cx = this.pos.x + 10;
		for (const y of [this.pos.y - 1, this.pos.y + 10, this.pos.y + 21]) {
			if (world.collisionMap.data[Math.floor(y / TS)]?.[Math.floor(cx / TS)]) { return true; }
			if (world.getCeilingHeight(cx, y) - Math.max(world.getFloorHeight(cx, y), this.pos.z) < STAND) { return true; }
		}
		return false;
	}

	/**
	 * Sets the velocities from the state of the game, picks the pose, then lets the
	 * plugin's physics move the runner.
	 *
	 * @override
	 */
	override update(): void {
		const game = this.game, tick = this.world.system.tick;
		const playing = game.state === 'play';
		if (playing) {
			// Running north along the strip; sideways just fast enough to follow the lane
			// tween. Both go through the collision trace of the plugin
			this.vel.y = -game.speed;
			this.vel.x = tick > 0 ? (this.steerX - (this.pos.x + 10)) / tick : 0;
			if (this.jumpBuffer.delta() < 0 && this.standing && !(this.sliding && this.cramped())) {
				// A jump is nothing but an upward velocity; world.gravity does the rest
				this.vel.z = JUMP_VZ;
				this.standing = this.sliding = false;
				this.jumpBuffer.set(0);
				game.sfx('jump');
			}
			// Get up when the slide is over - unless still under a beam
			if (this.sliding && this.slideTimer.delta() >= 0 && !this.cramped()) { this.sliding = false; }
		}
		else { this.vel.x = 0; }
		// A lower body `height` is all it takes to fit under a beam
		this.height = this.sliding ? CROUCH : STAND;

		const steering = Math.abs(this.steerX - (this.pos.x + 10)) > 3;
		this.flipX = steering && this.steerX < this.pos.x + 10; // The lean frame leans right
		const pose = game.state === 'dead' ? 'tumble' : this.sliding ? 'slide'
			: !this.standing ? (this.vel.z > 0 ? 'jump' : 'fall') : steering ? 'lean' : 'run';
		this.currentAnim = this.anims[pose];
		// On the title screen the runner waits in its first run frame
		if (game.state === 'title') { this.currentAnim.rewind(); }

		// Gravity, the traced move on the map, landing on the floor height, `standing`
		super.update();

		if (game.ghost && this.pos.z < BASE) {
			// A ghost floats across pits at lane level
			this.pos.z = BASE;
			this.vel.z = Math.max(this.vel.z, 0);
			this.standing = true;
			this.updateQuad();
		}
		else if (playing && this.pos.z < PIT_Z) { game.hit('pit'); }
		// Ghosts flicker
		this.tile!.quad.setAlpha(game.ghost && Math.sin(Timer.time * 45) > 0 ? 0.35 : 1);
	}

	/**
	 * The result of the plugin's collision trace for this frame's move. Normally the
	 * level stops the runner, and being stopped is a hit; a ghost ignores the result and
	 * passes through everything.
	 *
	 * @override
	 * @param res - The trace result (shared by all traces, do not keep it).
	 */
	override handleMovementTrace(res: TraceResult): void {
		const game = this.game, tick = this.world.system.tick;
		if (game.state === 'play' && game.ghost) {
			this.pos.x += this.vel.x * tick;
			this.pos.y += this.vel.y * tick;
			return;
		}
		const blocked = res.collision.x || res.collision.y, sideways = res.collision.x;
		super.handleMovementTrace(res);
		if (blocked && game.state === 'play') {
			if (sideways) {
				// Steered into a block: back to the lane the runner is still in
				this.lane = Math.min(2, Math.max(0, Math.floor((this.pos.x + 10) / TS) - LANE_COLS[0]));
				game.tweens.killTweensOf(this);
				game.tweens.add({ targets: this, steerX: laneX(this.lane), duration: 120 });
			}
			game.hit(sideways ? 'block' : 'obstacle');
		}
	}
}
