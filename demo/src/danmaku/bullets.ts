import { enableEntityPool, type EntitySettings } from 'phaser-diorama';
import { SMALL } from './assets';
import { smallSheet, Spark } from './effects';
import { FIELD_H, FieldEntity, game, HALF_W, LAYER, type Script } from './shared';

/** Bullet shapes; a row of the sprite sheet each. */
export const SHAPE = { ORB: 0, SHARD: 1, BUBBLE: 2, PELLET: 3 } as const;
/** Bullet colors; a column of the sprite sheet each. */
export const COLOR = { RED: 0, BLUE: 1, YELLOW: 2, VIOLET: 3 } as const;
/** Per shape: [size of the sprite in pixels on the map, radius of the hitbox]. */
const SHAPES = [[16, 4.5], [18, 3.5], [30, 9], [13, 3.5]];

/** Bullets are removed when they are this far outside of the field, in pixels. */
const MARGIN = 28;
/** Upper limit for the number of bullets; `fire()` does nothing beyond it. */
const MAX_BULLETS = 1200;
/** Radius around the player's hitbox in which a passing bullet counts as grazed. */
const GRAZE = 20;

/** Optional behaviour of a bullet after it was fired; see `fire()`. */
export interface Mods {
	/** Change of speed, in pixels per second per second. Negative slows the bullet down. */
	accel?: number;
	/** The speed at which `accel` stops, in pixels per second. Default 0. */
	cap?: number;
	/** Turn rate in radians per second: the bullet flies a curve. */
	spin?: number;
	/** Delay in seconds after which `then` is called, once. `accel` and `spin` end then. */
	after?: number;
	/**
	 * Called `after` seconds after the shot with the bullet: turn it (`b.setVelocity()`),
	 * re-aim it, or let it burst into more bullets and `b.kill()` it.
	 */
	then?: (b: Bullet) => void;
}

/**
 * @classdesc
 * An enemy bullet. There are hundreds of them, so everything here is as cheap as
 * possible:
 *
 *  - Pooled with `enableEntityPool()`: a bullet that is removed is reused by the next
 *    `spawnEntity()`, so the game creates no garbage while it runs.
 *  - `update()` is plain arithmetic: no `super.update()` (the physics of the plugin),
 *    no animation, no light map lookup (`dynamicLight` is off in FieldEntity).
 *  - The hit test against the player is a hand-written circle test inside that same
 *    `update()`. Bullets have no `type` and no `checkAgainst`, so the plugin skips
 *    them in its entity checks: with a single target, one squared distance per bullet
 *    is far cheaper than entering every bullet into the spatial hash of the plugin.
 *  - All bullets share one texture and one `zIndex`, so the renderer draws them in a
 *    single batch, after (and with `LAYER.BULLET` in front of) everything else.
 */
export class Bullet extends FieldEntity {
	/** A point: bullets take no part in the entity checks of the plugin. */
	override size = { x: 0, y: 0 };
	/** Drawn in front of enemies, items, shots and the player. */
	override layer = LAYER.BULLET;
	/** Entities with a zIndex are drawn after all others, sorted by it. */
	override zIndex = 3;
	/** The sheet of small sprites; frame = shape * 4 + color. */
	override animSheet = smallSheet;

	/**
	 * Horizontal speed, in pixels per second.
	 *
	 * @default 0
	 */
	vx = 0;
	/**
	 * Vertical speed, in pixels per second; positive flies down the screen.
	 *
	 * @default 0
	 */
	vy = 0;
	/**
	 * Flight direction in radians: 0 = right, PI / 2 = down the screen.
	 *
	 * @default 0
	 */
	angle = 0;
	/**
	 * Speed along `angle`, in pixels per second.
	 *
	 * @default 0
	 */
	speed = 0;
	/**
	 * The shape, one of `SHAPE`.
	 *
	 * @default 0
	 */
	private shape = 0;
	/**
	 * Squared distance to the player's center at which the bullet hits.
	 *
	 * @default 0
	 */
	private hit2 = 0;
	/**
	 * True once the bullet has been counted as grazed.
	 *
	 * @default false
	 */
	private grazed = false;
	/** The modifiers the bullet was fired with, or null for a plain bullet. */
	private mods: Mods | null = null;
	/**
	 * Seconds left until `mods.then` is called; 0 or less when there is nothing to call.
	 *
	 * @default 0
	 */
	private timer = 0;

	/**
	 * Counts the new bullet.
	 *
	 * @override
	 *
	 * @param x - Horizontal field position, in pixels.
	 * @param y - Vertical field position, in pixels.
	 * @param settings - Optional. Not used by `fire()`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		game.bullets++;
	}

	/**
	 * Counts the reused bullet.
	 *
	 * @override
	 *
	 * @param x - Horizontal field position, in pixels.
	 * @param y - Vertical field position, in pixels.
	 * @param settings - Optional. Not used by `fire()`.
	 */
	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		game.bullets++;
	}

	/**
	 * Sets up a new or reused bullet: sprite, size, hitbox, velocity and modifiers.
	 * Called by `fire()` right after the bullet was spawned.
	 *
	 * @param shape - One of `SHAPE`.
	 * @param color - One of `COLOR`.
	 * @param angle - Flight direction in radians: 0 = right, PI / 2 = down the screen.
	 * @param speed - Speed in pixels per second.
	 * @param mods - Optional. What the bullet does after it was fired.
	 */
	launch(shape: number, color: number, angle: number, speed: number, mods?: Mods): void {
		const [size, radius] = SHAPES[shape];
		this.shape = shape;
		this.setFrame(shape * 4 + color);
		this.tile!.quad.setSize(size, size);
		const reach = radius + game.player.radius;
		this.hit2 = reach * reach;
		this.grazed = false;
		this.mods = mods ?? null;
		this.timer = mods?.then ? (mods.after ?? 0) : 0;
		this.setVelocity(angle, speed);
	}

	/**
	 * Changes direction and speed of the bullet. Shards are turned to point where
	 * they fly.
	 *
	 * @param angle - Flight direction in radians: 0 = right, PI / 2 = down the screen.
	 * @param speed - Optional. Speed in pixels per second. Default: the current speed.
	 */
	setVelocity(angle: number, speed = this.speed): void {
		this.angle = angle;
		this.speed = speed;
		this.vx = Math.cos(angle) * speed;
		this.vy = Math.sin(angle) * speed;
		// rotation[2] turns the quad in its own plane. It counts counterclockwise on
		// screen, our angles clockwise (y points down), hence the minus
		if (this.shape === SHAPE.SHARD) { this.tile!.quad.rotation[2] = -angle; }
	}

	/**
	 * Moves the bullet, removes it outside of the field and tests it against the
	 * player. This replaces `Entity.update()` completely.
	 *
	 * @override
	 */
	override update(): void {
		const g = game, dt = g.dt;
		if (this.mods) {
			this.steer(this.mods, dt);
			// The delayed callback may have removed the bullet (a bullet that bursts)
			if (this._killed) { return; }
		}
		const x = (this.fx += this.vx * dt), y = (this.fy += this.vy * dt);
		if (x < -HALF_W - MARGIN || x > HALF_W + MARGIN || y < -MARGIN || y > FIELD_H + MARGIN) {
			this.kill();
			return;
		}

		// The circle test: (px, py) is the center of the player's hitbox
		const dx = x - g.px, dy = y - g.py, d2 = dx * dx + dy * dy;
		if (d2 < GRAZE * GRAZE && g.vulnerable) {
			if (d2 < this.hit2) {
				g.playerHit();
				this.kill();
				return;
			}
			if (!this.grazed) {
				this.grazed = true;
				g.graze(x, y);
			}
		}
		this.place();
	}

	/**
	 * Applies the modifiers of a bullet that has some: acceleration, curve and the
	 * delayed callback.
	 *
	 * @param mods - The modifiers of this bullet.
	 * @param dt - Frame time in seconds.
	 */
	private steer(mods: Mods, dt: number): void {
		if (mods.accel || mods.spin) {
			let speed = this.speed;
			if (mods.accel) {
				const cap = mods.cap ?? 0;
				speed += mods.accel * dt;
				// Stop at the cap, whether speeding up or slowing down
				if ((mods.accel > 0) === (speed > cap)) { speed = cap; }
			}
			this.setVelocity(this.angle + (mods.spin ?? 0) * dt, speed);
		}
		if (this.timer > 0 && (this.timer -= dt) <= 0) {
			// The modifiers end here: what the bullet does from now on is up to `then`
			this.mods = null;
			mods.then!(this);
		}
	}

	/**
	 * Removes the bullet and keeps the bullet count of the scene up to date.
	 *
	 * @override
	 */
	override kill(): void {
		if (this._killed) { return; }
		game.bullets--;
		super.kill();
	}
}
// The heart of the example: killed bullets are kept and reused
enableEntityPool(Bullet);

// ---------------------------------------------------------------------------
// Emitters: the vocabulary all patterns are written in. Positions are field
// positions, angles radians (0 = right, PI / 2 = down the screen, towards the player),
// speeds pixels per second.

/**
 * Fires one bullet.
 *
 * @param x - Horizontal field position, in pixels.
 * @param y - Vertical field position, in pixels.
 * @param angle - Flight direction in radians.
 * @param speed - Speed in pixels per second (scaled by the difficulty).
 * @param shape - One of `SHAPE`.
 * @param color - One of `COLOR`.
 * @param mods - Optional. Acceleration, curve or a delayed callback.
 */
export function fire(x: number, y: number, angle: number, speed: number, shape: number, color: number, mods?: Mods): void {
	if (game.bullets >= MAX_BULLETS) { return; }
	game.fired++;
	game.world.spawnEntity(Bullet, x, y).launch(shape, color, angle, speed * game.speedScale, mods);
}

/**
 * The direction from a point to the player.
 *
 * @param x - Horizontal field position, in pixels.
 * @param y - Vertical field position, in pixels.
 *
 * @returns The angle in radians.
 */
export function aim(x: number, y: number): number {
	return Math.atan2(game.py - y, game.px - x);
}

/**
 * Thins out a bullet count for the easy difficulty.
 *
 * @param count - The count on normal difficulty.
 *
 * @returns The count to use, at least 1.
 */
export function thin(count: number): number {
	return Math.max(1, Math.round(count * game.density));
}

/**
 * Fires a full circle of evenly spaced bullets.
 *
 * @param x - Horizontal field position of the center, in pixels.
 * @param y - Vertical field position of the center, in pixels.
 * @param count - Number of bullets (thinned out on easy).
 * @param speed - Speed in pixels per second.
 * @param shape - One of `SHAPE`.
 * @param color - One of `COLOR`.
 * @param offset - Optional. Angle of the first bullet in radians. Default 0.
 * @param mods - Optional. Modifiers for every bullet.
 */
export function ring(
	x: number, y: number, count: number, speed: number, shape: number, color: number, offset = 0, mods?: Mods
): void {
	const n = thin(count);
	for (let i = 0; i < n; i++) { fire(x, y, offset + (i / n) * Math.PI * 2, speed, shape, color, mods); }
}

/**
 * Fires a fan: bullets spread evenly around a direction. With `aim()` as the
 * direction and an odd count the middle bullet flies at the player; an even count
 * leaves the player in a gap.
 *
 * @param x - Horizontal field position, in pixels.
 * @param y - Vertical field position, in pixels.
 * @param count - Number of bullets (not thinned out: the gaps would close).
 * @param spread - Angle between two neighbours, in radians.
 * @param angle - Direction of the middle of the fan, in radians.
 * @param speed - Speed in pixels per second.
 * @param shape - One of `SHAPE`.
 * @param color - One of `COLOR`.
 * @param mods - Optional. Modifiers for every bullet.
 */
export function fan(
	x: number, y: number, count: number, spread: number, angle: number, speed: number, shape: number, color: number,
	mods?: Mods
): void {
	for (let i = 0; i < count; i++) { fire(x, y, angle + (i - (count - 1) / 2) * spread, speed, shape, color, mods); }
}

/**
 * Fires a curtain: a row of bullets along the top edge of the field that falls
 * straight down, with one gap to slip through.
 *
 * @param spacing - Distance between two bullets, in pixels (wider on easy).
 * @param gapX - Horizontal field position of the middle of the gap, in pixels.
 * @param gapWidth - Width of the gap, in pixels.
 * @param speed - Speed in pixels per second.
 * @param shape - One of `SHAPE`.
 * @param color - One of `COLOR`.
 */
export function curtain(spacing: number, gapX: number, gapWidth: number, speed: number, shape: number, color: number): void {
	const step = spacing / game.density;
	for (let x = -HALF_W + step / 2; x < HALF_W; x += step) {
		if (Math.abs(x - gapX) > gapWidth / 2) { fire(x, -10, Math.PI / 2, speed, shape, color); }
	}
}

/**
 * A script that fires a stream: single bullets in quick succession from a source
 * that may move meanwhile. Run it inside another script with `yield* stream(...)`.
 *
 * @param from - The source: anything with a field position, usually the enemy.
 * @param count - Number of bullets.
 * @param interval - Seconds between two bullets.
 * @param angle - Direction in radians; it is the same for the whole stream.
 * @param speed - Speed in pixels per second.
 * @param shape - One of `SHAPE`.
 * @param color - One of `COLOR`.
 */
export function* stream(
	from: { fx: number; fy: number }, count: number, interval: number, angle: number, speed: number, shape: number,
	color: number
): Script {
	for (let i = 0; i < count; i++) {
		fire(from.fx, from.fy, angle, speed, shape, color);
		yield interval;
	}
}

/**
 * A script that fires a spiral: every `interval` seconds one bullet per arm, with
 * the arms turned a little further each time. Run it with `yield* spiral(...)`.
 *
 * @param from - The source: anything with a field position, usually the enemy.
 * @param arms - Number of arms, evenly spaced around the circle.
 * @param shots - Number of volleys.
 * @param interval - Seconds between two volleys.
 * @param turn - How far the arms turn per volley, in radians; negative turns the other way.
 * @param speed - Speed in pixels per second.
 * @param shape - One of `SHAPE`.
 * @param color - One of `COLOR`.
 * @param start - Optional. Angle of the first arm at the start, in radians. Default 0.
 * @param mods - Optional. Modifiers for every bullet.
 */
export function* spiral(
	from: { fx: number; fy: number }, arms: number, shots: number, interval: number, turn: number, speed: number,
	shape: number, color: number, start = 0, mods?: Mods
): Script {
	for (let i = 0; i < shots; i++) {
		for (let a = 0; a < arms; a++) {
			fire(from.fx, from.fy, start + i * turn + (a / arms) * Math.PI * 2, speed, shape, color, mods);
		}
		yield interval;
	}
}

/**
 * Removes the bullets around a point, each with a spark. Used by bombs, by the
 * player's respawn and when a boss phase ends.
 *
 * @param x - Horizontal field position of the center, in pixels.
 * @param y - Vertical field position of the center, in pixels.
 * @param radius - Bullets closer than this are removed, in pixels.
 *
 * @returns The number of bullets removed.
 */
export function clearBullets(x: number, y: number, radius: number): number {
	let count = 0;
	// Killed entities stay in the list until the end of the world update: skip them
	for (const ent of game.world.entities) {
		if (ent instanceof Bullet && !ent._killed && (ent.fx - x) ** 2 + (ent.fy - y) ** 2 < radius * radius) {
			game.world.spawnEntity(Spark, ent.fx, ent.fy).launch(SMALL.GRAZE, 0, -30, 0.35);
			ent.kill();
			count++;
		}
	}
	return count;
}
