import {
	AnimationSheet, Entity, type EntitySettings, Quad, type Renderer, Timer, type TraceResult
} from 'phaser-diorama';
import { TILESIZE } from '../level';
import type { RaceScene } from './RaceScene';
import { HEADING, trackPoint, WIDTH } from './track';

/** Top speed of the kart without a boost, in pixels per second. */
export const MAX_SPEED = 400;
/** Top speed of the kart while a boost lasts, in pixels per second. */
const BOOST_SPEED = 580;
/** Duration of the boost of one pad, in seconds. */
const BOOST_TIME = 1.1;
/** Turn rate of the kart at low speed, in radians per second. */
const TURN_RATE = 2.9;
/** Speed of the wisps that roam the track, in pixels per second. */
const WISP_SPEED = 170;

/** Sprite sheet of the kart: 48 x 48 pixel frames, see `createRaceTextures()`. */
const kartSheet = new AnimationSheet('race-kart', 48, 48);
/** Sprite sheet of the checkpoint arch: one 192 x 96 pixel frame. */
const gateSheet = new AnimationSheet('race-gate', 192, 96);
/** Sprite sheet of the wisps: 32 x 32 pixel frames, a shared demo texture. */
const wispSheet = new AnimationSheet('wisp', 32, 32);

/**
 * @classdesc
 * The player's hover kart. Steering is arcade style: the kart has a heading and a
 * scalar speed, from which the velocity is set each frame. Moving and colliding is
 * left to the plugin's entity physics (`super.update()`): the collision trace stops the
 * kart at everything that is higher than its `stepHeight`, gravity lets it drop off the
 * hill, and `handleMovementTrace()` reports wall hits.
 */
export class Kart extends Entity {
	/** Group A: what the checkpoints look for. */
	override type = Entity.TYPE.A;
	/** Gets pushed out of FIXED entities (the wisps), see `collideWith()`. */
	override collides = Entity.COLLIDES.PASSIVE;
	/** The collision box on the map, in pixels. */
	override size = { x: 18, y: 18 };
	/** Body height in world units, so entity collisions also compare heights. */
	override height = 14;
	/** Enough to follow the ramps at full speed, but far below the kerbs (32 units). */
	override stepHeight = 14;
	/** World units per sprite pixel: the kart is 24 units wide. */
	override scale = 0.5;
	/** The rear view sprite with its lean frames. */
	override animSheet = kartSheet;
	/** The glow of the thrusters: a dynamic point light that travels with the kart. */
	override light = { r: 0.2, g: 0.4, b: 0.5, radius: 120 };

	/** Heading in radians, a `HEADING` angle; it is not wrapped, so the camera can follow. */
	angle: number = HEADING.EAST;
	/** Speed along the heading, in pixels per second; negative when reversing. */
	speed = 0;
	/** Smoothed steering input, -1 (full left) to 1 (full right). */
	steer = 0;
	/** Remaining time of the current boost, in seconds. */
	boost = 0;
	/** True while the kart touches a barrier; used to detect the first frame of a hit. */
	private scraping = false;
	/** Time until the next bump by a wisp counts, in seconds. */
	private bumpCooldown = 0;
	/** The shadow on the track below the kart, drawn by `draw()`. */
	private readonly shadow = new Quad(22, 12);

	/**
	 * Sets up the lean animations (one frame each) and the shadow quad.
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('left', 1, [0]);
		this.addAnim('level', 1, [1]);
		this.addAnim('right', 1, [2]);
		this.currentAnim = this.anims.level;
		// An untextured, translucent black quad lying flat on the ground
		this.shadow.setColor({ r: 0, g: 0, b: 0 });
		this.shadow.setAlpha(0.4);
		this.shadow.setRotation(-Math.PI / 2, 0, 0);
	}

	/**
	 * Reads the controls, turns them into heading and speed and lets the plugin's
	 * physics move the kart. Called by the World once per frame.
	 *
	 * @override
	 */
	override update(): void {
		const scene = this.world.system.scene as RaceScene;
		const tick = this.world.system.tick;
		const k = scene.keys;
		const racing = scene.state === 'racing';
		const gas = racing ? +(k.W.isDown || k.UP.isDown) - +(k.S.isDown || k.DOWN.isDown) : 0;
		const turn = racing ? +(k.D.isDown || k.RIGHT.isDown) - +(k.A.isDown || k.LEFT.isDown) : 0;

		// Boost pads are floor tiles; the scene knows where they are
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;
		if (racing && this.standing && scene.track.pads.has(Math.floor(cy / TILESIZE) * WIDTH + Math.floor(cx / TILESIZE))) {
			if (this.boost <= 0) {
				scene.sfx('missile');
				this.world.flash(0xffb060, 0.25, 0.4);
			}
			this.boost = BOOST_TIME;
		}
		this.boost = Math.max(0, this.boost - tick);
		this.bumpCooldown -= tick;

		// Throttle, brake / reverse, or roll out
		if (this.boost > 0) { this.speed = Math.max(this.speed, Math.min(BOOST_SPEED, this.speed + 900 * tick)); }
		else if (gas > 0) { this.speed += 260 * tick; }
		else if (gas < 0) { this.speed -= (this.speed > 0 ? 520 : 160) * tick; }
		else { this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 110 * tick); }
		// Above top speed (after a boost) the kart slows down gradually
		const top = this.boost > 0 ? BOOST_SPEED : MAX_SPEED;
		if (this.speed > top) { this.speed = Math.max(top, this.speed - 300 * tick); }
		this.speed = Math.max(this.speed, -120);

		// Speed dependent steering: none at standstill, most at low speed, less the
		// faster the kart goes. Turning right decreases the angle (counter clockwise).
		const fast = Math.min(1, Math.abs(this.speed) / MAX_SPEED);
		this.steer += (turn - this.steer) * Math.min(1, tick * 9);
		this.angle -= this.steer * TURN_RATE * Math.min(1, fast * 4) * (1 - 0.45 * fast) * Math.sign(this.speed) * tick;
		this.currentAnim = this.steer < -0.3 ? this.anims.left : this.steer > 0.3 ? this.anims.right : this.anims.level;

		this.vel.x = -Math.sin(this.angle) * this.speed;
		this.vel.y = -Math.cos(this.angle) * this.speed;
		// The plugin's physics: movement, collision with the barriers, ramps, falling
		super.update();
	}

	/**
	 * Called by `update()` with the result of the collision trace. Hitting a barrier
	 * costs a good part of the speed, scraping along it slows the kart down steadily.
	 *
	 * @param res - The result of the collision trace.
	 * @override
	 */
	override handleMovementTrace(res: TraceResult): void {
		const hit = res.collision.x || res.collision.y;
		if (hit && !this.scraping && Math.abs(this.speed) > 140) {
			const scene = this.world.system.scene as RaceScene;
			this.speed *= 0.5;
			this.boost = 0;
			scene.cameras.main.shake(120, 0.006);
			scene.sfx('hit');
		}
		else if (hit) {
			this.speed -= this.speed * Math.min(1, 1.8 * this.world.system.tick);
		}
		this.scraping = hit;
		// Moves the kart to the traced position: it slides along the barrier
		super.handleMovementTrace(res);
	}

	/**
	 * Called by the World after it pushed the kart out of a wisp (the kart is PASSIVE,
	 * the wisps are FIXED, so only the kart is moved). Running into one costs speed.
	 *
	 * @override
	 */
	override collideWith(): void {
		if (this.bumpCooldown > 0) { return; }
		const scene = this.world.system.scene as RaceScene;
		this.bumpCooldown = 0.6;
		this.speed *= 0.4;
		this.boost = 0;
		this.world.flash(0xd080ff, 0.3, 0.6);
		scene.cameras.main.shake(160, 0.008);
		scene.sfx('hurt');
	}

	/**
	 * Positions the sprite, then lifts it a little: the kart hovers and bobs above the
	 * position the physics work with.
	 *
	 * @override
	 */
	override updateQuad(): void {
		super.updateQuad();
		if (this.tile) { this.tile.quad.position[1] += 3 + Math.sin(Timer.time * 7); }
	}

	/**
	 * Draws the shadow on the floor below the kart, then the kart itself. The shadow
	 * stays on the ground while the kart is in the air, which makes jumps readable.
	 *
	 * @param renderer - The Renderer to draw with.
	 * @override
	 */
	override draw(renderer: Renderer): void {
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;
		// Quads are positioned in GL space: (map x, up, map y), with the base floor at -tilesize / 2
		this.shadow.setPosition(cx, this.world.getFloorHeight(cx, cy) - TILESIZE / 2 + 0.6, cy);
		renderer.pushQuad(this.shadow);
		super.draw(renderer);
	}
}

/**
 * @classdesc
 * A checkpoint: an arch across the track. Its collision box spans the road; the
 * plugin's entity checks (`checkAgainst` / `check()`) tell when the kart drives through.
 * The sprite is not a billboard (`rotateToView = false`) but stands across the track.
 */
export class Gate extends Entity {
	/** Notified about the kart (group A). */
	override checkAgainst = Entity.TYPE.A;
	/** Gates do not move. */
	override gravityFactor = 0;
	/** The arch sprite; at scale 1 it is 192 x 96 world units, three tiles wide. */
	override animSheet = gateSheet;
	/** World units per sprite pixel. */
	override scale = 1;
	/** The gate has a fixed orientation instead of facing the camera. */
	override rotateToView = false;
	/** Do not tint with the light map; `highlight()` sets the color. */
	override dynamicLight = false;
	/** Position of the gate in `GATES`; set through the settings. */
	index = 0;
	/** Driving direction at the gate, a `HEADING` value; set through the settings. */
	angle = 0;

	/**
	 * Stands the arch on the track surface and turns it to face oncoming karts.
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Sets `index`, `angle` and the `size` of the box.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.pos.z = this.world.getFloorHeight(x + this.size.x / 2, y + this.size.y / 2);
		// The same rotation a billboard gets from a camera that looks along the track
		this.tile!.quad.rotation[1] = this.angle;
		this.updateQuad();
	}

	/** Gates are static: there is nothing to update. @override */
	override update(): void {}

	/**
	 * Tints the arch: bright green for the next checkpoint, dim for all others.
	 *
	 * @param next - True if this is the gate the kart has to pass next.
	 */
	highlight(next: boolean): void {
		this.tile!.quad.setColor(next ? { r: 0.5, g: 1.6, b: 0.7 } : { r: 0.35, g: 0.38, b: 0.5 });
	}

	/**
	 * Called by the World while the kart overlaps the gate.
	 *
	 * @override
	 */
	override check(): void {
		(this.world.system.scene as RaceScene).passGate(this.index);
	}
}

/**
 * @classdesc
 * A wisp that drifts around the circuit along the center line: a moving obstacle. It
 * does not use the physics (it sets its position itself), but takes part in the
 * plugin's entity collisions as a FIXED body, which pushes the kart out of the way.
 */
export class TrackWisp extends Entity {
	/** FIXED: in a collision only the other entity (the kart) is moved. */
	override collides = Entity.COLLIDES.FIXED;
	/** The collision box on the map, in pixels. */
	override size = { x: 20, y: 20 };
	/** Body height in world units. */
	override height = 24;
	/** World units per sprite pixel. */
	override scale = 0.9;
	/** The shared wisp sprite of the demo. */
	override animSheet = wispSheet;
	/** Wisps glow violet. */
	override light = { r: 0.6, g: 0.25, b: 0.8, radius: 90 };
	/** Distance along the center line, in pixels; set through the settings. */
	distance = 0;
	/** Offset to the right of the center line, in pixels; set through the settings. */
	side = 0;
	/** Scratch object for the point on the track. */
	private readonly target = { x: 0, y: 0 };

	/**
	 * Adds the hover animation and puts the wisp on its spot on the track.
	 *
	 * @param x - Ignored; the position follows from `distance` and `side`.
	 * @param y - Ignored.
	 * @param settings - Optional. Sets `distance` and `side`.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.08, [0, 1, 2, 3, 4, 5]);
		this.follow(1);
	}

	/**
	 * Moves the wisp towards its point on the track and keeps it floating above the
	 * floor, also on the ramps.
	 *
	 * @param k - How much of the way to the point to move, 0 to 1. Below 1 this smooths
	 * the corners, where the offset point jumps.
	 */
	private follow(k: number): void {
		const scene = this.world.system.scene as RaceScene;
		const p = trackPoint(scene.track, this.distance, this.side, this.target);
		// `last` tells updateQuad() (sector of the sprite) and the World (collision axis) how we moved
		this.last.x = this.pos.x;
		this.last.y = this.pos.y;
		this.pos.x += (p.x - this.size.x / 2 - this.pos.x) * k;
		this.pos.y += (p.y - this.size.y / 2 - this.pos.y) * k;
		this.pos.z = this.world.getFloorHeight(this.pos.x + this.size.x / 2, this.pos.y + this.size.y / 2) + 5;
		this.updateQuad();
	}

	/**
	 * Drifts on along the track while the race is running. Replaces the physics update.
	 *
	 * @override
	 */
	override update(): void {
		const tick = this.world.system.tick;
		if ((this.world.system.scene as RaceScene).state === 'racing') { this.distance += WISP_SPEED * tick; }
		this.currentAnim!.update();
		this.follow(Math.min(1, tick * 5));
	}
}
