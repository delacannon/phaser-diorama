import type * as Phaser from 'phaser';
import { AnimationSheet, Entity, type EntitySettings, Timer } from 'phaser-diorama';
import { HALO_SHEET, ITEM, ITEM_SHEET, MOTE_SHEET } from './assets';
import { type ItemSpec, laneX } from './track';

/**
 * What the entities of the runner example need from the scene. The scene passes itself
 * as the `game` setting when it spawns them (`Entity.init()` copies settings onto the
 * entity), so no entity needs a global.
 */
export interface RunnerGame {
	/** `title` until the run starts, `play` while running, `dead` after the hit that ends it. */
	state: 'title' | 'play' | 'dead';
	/** Current running speed, in pixels per second. */
	speed: number;
	/** True while nothing can hurt the runner and it passes through obstacles. */
	readonly ghost: boolean;
	/** True while coins fly towards the runner. */
	readonly magnet: boolean;
	/** The runner. */
	runner: Entity;
	/** The scene's Tween Manager. */
	tweens: Phaser.Tweens.TweenManager;
	/** Plays a sound effect by name. */
	sfx: (name: string) => void;
	/**
	 * The runner touched a pickup.
	 *
	 * @param pickup - The coin or power-up.
	 */
	collect(pickup: Pickup): void;
	/**
	 * Something hurt the runner: uses up the shield or ends the run.
	 *
	 * @param cause - What it was, for the game over text.
	 */
	hit(cause: string): void;
}

const itemSheet = new AnimationSheet(ITEM_SHEET, 24, 24);
const moteSheet = new AnimationSheet(MOTE_SHEET, 32, 32);
const haloSheet = new AnimationSheet(HALO_SHEET, 48, 48);

/** Entities this far behind the runner (in pixels, out of the camera's view) are removed. */
const BEHIND_PX = 260;

/** The dynamic light of each power-up; coins have none, there are too many of them. */
const LIGHTS: Partial<Record<ItemSpec['kind'], { r: number; g: number; b: number; radius: number }>> = {
	magnet: { r: 1.3, g: 0.3, b: 0.35, radius: 120 },
	shield: { r: 0.3, g: 0.8, b: 1.4, radius: 120 },
	dash: { r: 1.4, g: 0.8, b: 0.2, radius: 120 }
};

/**
 * @classdesc
 * A coin or a power-up. It uses the plugin's entity checks, not its physics: `check()`
 * is called while it overlaps the runner (type A) - on the map and, since both have a
 * body `height`, in height as well: a coin above a barrier has to be jumped for.
 * Power-ups carry a dynamic point light (`entity.light`); the plugin draws the six
 * lights closest to the camera.
 */
export class Pickup extends Entity {
	/** @override Wants to know when the runner (type A) touches it. */
	override checkAgainst = Entity.TYPE.A;
	/** @override Deep enough on the map that a fast runner cannot skip it between frames. */
	override size = { x: 24, y: 24 };
	/** @override */
	override height = 16;
	/** @override 24 pixel frames, 18 world units big. */
	override scale = 0.75;
	/** @override */
	override animSheet = itemSheet;
	/** What it is; set through the spawn settings. */
	kind: ItemSpec['kind'] = 'coin';
	/** The scene; set through the spawn settings. */
	game!: RunnerGame;
	/** Height of the bottom of the sprite, in world units; set through the spawn settings. */
	z0 = 0;

	/**
	 * Centers the entity on the given position and sets it up for its kind.
	 *
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - `kind`, `game` and `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x - 12, y - 12, settings);
		this.pos.z = this.z0;
		if (this.kind === 'coin') { this.addAnim('spin', 0.09, [ITEM.COIN, ITEM.COIN + 1, ITEM.COIN + 2, ITEM.COIN + 3]); }
		else {
			this.addAnim('idle', 1, [this.kind === 'magnet' ? ITEM.MAGNET : this.kind === 'shield' ? ITEM.SHIELD : ITEM.DASH]);
			this.light = LIGHTS[this.kind] ?? null;
		}
	}

	/**
	 * Flies towards the runner while the magnet is active; no physics otherwise.
	 *
	 * @override
	 */
	override update(): void {
		const runner = this.game.runner;
		// updateQuad() compares with `last` to notice that the entity changed its sector
		this.last.x = this.pos.x;
		this.last.y = this.pos.y;
		if (this.pos.y > runner.pos.y + BEHIND_PX) { this.kill(); return; }
		if (this.kind === 'coin' && this.game.magnet && this.distanceTo(runner) < 230) {
			const pull = Math.min(1, this.world.system.tick * 9);
			this.pos.x += (runner.pos.x - this.pos.x) * pull;
			this.pos.y += (runner.pos.y - this.pos.y) * pull;
			this.pos.z += (runner.pos.z + 10 - this.pos.z) * pull;
		}
		else if (this.kind !== 'coin') { this.pos.z = this.z0 + Math.sin(Timer.time * 5) * 3; }
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * @override
	 * @param _other - The runner.
	 */
	override check(_other: Entity): void {
		this.game.collect(this);
	}
}

/**
 * @classdesc
 * The moving hazard: a mote of cold fire that drifts back and forth across the three
 * lanes, just above the ground. Change lane in time - or jump over it: the entity check
 * compares heights too.
 */
export class Mote extends Entity {
	/** @override */
	override checkAgainst = Entity.TYPE.A;
	/** @override */
	override size = { x: 18, y: 14 };
	/** @override Low enough to be cleared by a jump. */
	override height = 13;
	/** @override 32 pixel frames, 22 world units big (the body is the bright core). */
	override scale = 0.7;
	/** @override */
	override animSheet = moteSheet;
	/** @override It glows: lights up the lanes it crosses. */
	override light = { r: 1.1, g: 0.35, b: 1.5, radius: 130 };
	/** The scene; set through the spawn settings. */
	game!: RunnerGame;
	/** Height of the bottom of the sprite, in world units; set through the spawn settings. */
	z0 = 0;
	/** Current direction on the map x axis: 1 or -1. */
	private dir = 1;

	/**
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - `game` and `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x - 9, y - 7, settings);
		this.pos.z = this.z0;
		this.dir = x > laneX(1) ? -1 : 1;
		this.addAnim('burn', 0.08, [0, 1, 2, 1]);
	}

	/**
	 * Patrols between the outer lanes with plain arithmetic.
	 *
	 * @override
	 */
	override update(): void {
		this.last.x = this.pos.x;
		this.last.y = this.pos.y;
		if (this.pos.y > this.game.runner.pos.y + BEHIND_PX) { this.kill(); return; }
		this.pos.x += this.dir * 120 * this.world.system.tick;
		const cx = this.pos.x + 9;
		if (cx < laneX(0)) { this.dir = 1; }
		else if (cx > laneX(2)) { this.dir = -1; }
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * @override
	 * @param _other - The runner.
	 */
	override check(_other: Entity): void {
		this.game.hit('mote');
	}
}

/**
 * @classdesc
 * The visible part of the shield: a ring around the runner. It is drawn after everything
 * else (`zIndex`), follows its target and pulses; the scene removes it when the shield
 * is used up.
 */
export class Halo extends Entity {
	/** @override A zIndex other than 0 draws it after all other entities. */
	override zIndex = 1;
	/** @override */
	override size = { x: 20, y: 20 };
	/** @override 48 pixel ring, 43 world units big: just around the 40 unit sprite. */
	override scale = 0.9;
	/** @override */
	override animSheet = haloSheet;
	/** The entity to surround; set through the spawn settings. */
	target!: Entity;

	/**
	 * @override
	 * @param x - Map x of the top left corner, in pixels.
	 * @param y - Map y of the top left corner, in pixels.
	 * @param settings - `target`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
	}

	/**
	 * Follows the target.
	 *
	 * @override
	 */
	override update(): void {
		const t = this.target;
		this.last.x = this.pos.x;
		this.last.y = this.pos.y;
		this.pos.x = t.pos.x;
		// A hair in front of the target (towards the camera), so it is not hidden by it
		this.pos.y = t.pos.y + 1;
		this.pos.z = t.pos.z - 1;
		this.tile!.quad.setAlpha(0.65 + Math.sin(Timer.time * 8) * 0.25);
		this.updateQuad();
	}
}
