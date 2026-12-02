import { AnimationSheet, enableEntityPool, type EntitySettings } from 'phaser-diorama';
import { SMALL } from './assets';
import { FIELD_H, FieldEntity, game, LAYER } from './shared';

/** The sheet with the bullets and all other small sprites, in cells of 16 pixels. */
export const smallSheet = new AnimationSheet('danmaku-small', 16, 16);
/** The explosion of the shared demo assets: 6 frames of 32 pixels. */
const explosionSheet = new AnimationSheet('explosion', 32, 32);

/** Field y above which all items fly to the player by themselves. */
export const COLLECT_Y = FIELD_H * 0.25;

/**
 * @classdesc
 * A short-lived particle: flies in a straight line and fades out. Used for hits,
 * grazed and cancelled bullets and the shock wave of a bomb (a spark that grows).
 * Pooled; purely cosmetic.
 */
export class Spark extends FieldEntity {
	/** A point: takes no part in the entity checks. */
	override size = { x: 0, y: 0 };
	/** Drawn in front of everything else. */
	override layer = LAYER.FX;
	/** Drawn last. */
	override zIndex = 4;
	/** The sheet of small sprites. */
	override animSheet = smallSheet;
	/**
	 * Horizontal speed, in pixels per second.
	 *
	 * @default 0
	 */
	private vx = 0;
	/**
	 * Vertical speed, in pixels per second.
	 *
	 * @default 0
	 */
	private vy = 0;
	/**
	 * Seconds the spark has left.
	 *
	 * @default 0
	 */
	private life = 0;
	/**
	 * Seconds the spark lives in total.
	 *
	 * @default 1
	 */
	private span = 1;
	/**
	 * Edge length of the sprite at the start, in pixels on the map.
	 *
	 * @default 10
	 */
	private from = 10;
	/**
	 * Edge length of the sprite at the end, in pixels on the map.
	 *
	 * @default 10
	 */
	private to = 10;

	/**
	 * Sets up a new or reused spark. Call it right after `spawnEntity()`.
	 *
	 * @param frame - Frame on the small sheet, one of `SMALL`.
	 * @param vx - Horizontal speed, in pixels per second.
	 * @param vy - Vertical speed, in pixels per second.
	 * @param span - Lifetime in seconds.
	 * @param from - Optional. Size at the start, in pixels on the map. Default 10.
	 * @param to - Optional. Size at the end. Default: the same as `from`.
	 */
	launch(frame: number, vx: number, vy: number, span: number, from = 10, to = from): void {
		this.setFrame(frame);
		this.vx = vx;
		this.vy = vy;
		this.life = this.span = span;
		this.from = from;
		this.to = to;
		this.tile!.quad.setSize(from, from);
	}

	/**
	 * Moves, grows and fades the spark and removes it when its time is up.
	 *
	 * @override
	 */
	override update(): void {
		const dt = game.dt;
		if ((this.life -= dt) <= 0) {
			this.kill();
			return;
		}
		this.fx += this.vx * dt;
		this.fy += this.vy * dt;
		// k runs from 1 down to 0
		const k = this.life / this.span, quad = this.tile!.quad;
		quad.setAlpha(k);
		if (this.to !== this.from) {
			const size = this.to + (this.from - this.to) * k;
			quad.setSize(size, size);
		}
		this.place();
	}
}
enableEntityPool(Spark);

/**
 * @classdesc
 * An explosion: plays the 6 frames of the shared `explosion` sheet once and lights
 * up the landscape below with a dynamic point light (`entity.light`) that fades with
 * it. Pooled.
 */
export class Burst extends FieldEntity {
	/** A point: takes no part in the entity checks. */
	override size = { x: 0, y: 0 };
	/** Drawn in front of everything else. */
	override layer = LAYER.FX;
	/** Drawn last. */
	override zIndex = 4;
	/** The shared explosion sprites. */
	override animSheet = explosionSheet;
	/**
	 * The light of the explosion. `z: 0` puts it at the height of the entity, the
	 * playfield; the radius must reach the ground far below.
	 */
	override light = { r: 0, g: 0, b: 0, radius: 300, z: 0 };
	/**
	 * Seconds since the explosion started.
	 *
	 * @default 0
	 */
	private age = 0;
	/**
	 * Brightness of the light at the start.
	 *
	 * @default 1
	 */
	private power = 1;

	/**
	 * Sets up a new or reused explosion. Call it right after `spawnEntity()`.
	 *
	 * @param size - Edge length of the sprite, in pixels on the map.
	 */
	launch(size: number): void {
		this.age = 0;
		this.power = size / 50;
		this.light.radius = 220 + size * 2;
		this.tile!.quad.setSize(size, size);
		this.setFrame(0);
	}

	/**
	 * Advances the frames (0.07 seconds each) and fades the light.
	 *
	 * @override
	 */
	override update(): void {
		this.age += game.dt;
		const frame = Math.floor(this.age / 0.07);
		if (frame > 5) {
			this.kill();
			return;
		}
		this.setFrame(frame);
		const k = this.power * (1 - this.age / 0.42);
		this.light.r = 1.5 * k; this.light.g = 0.9 * k; this.light.b = 0.4 * k;
		this.place();
	}
}
enableEntityPool(Burst);

/**
 * @classdesc
 * An item dropped by an enemy: power (raises the shot level) or points. It pops up,
 * then sinks down the screen. Once the player is in the top quarter of the field
 * (`COLLECT_Y`) or the scene's `magnet` is on, items fly to the player. Pooled.
 */
export class Item extends FieldEntity {
	/** A point: picked up with a circle test in `update()`. */
	override size = { x: 0, y: 0 };
	/** Drawn above the enemies and below everything else. */
	override layer = LAYER.ITEM;
	/** Drawn after the enemies. */
	override zIndex = 1;
	/** The sheet of small sprites. */
	override animSheet = smallSheet;
	/**
	 * What the item gives: 0 = power, 1 = points.
	 *
	 * @default 0
	 */
	kind = 0;
	/**
	 * Horizontal speed, in pixels per second.
	 *
	 * @default 0
	 */
	private vx = 0;
	/**
	 * Vertical speed, in pixels per second.
	 *
	 * @default 0
	 */
	private vy = 0;
	/**
	 * True once the item is flying to the player; it then never stops.
	 *
	 * @default false
	 */
	private homing = false;

	/**
	 * Sets up a new item.
	 *
	 * @override
	 *
	 * @param x - Horizontal field position, in pixels.
	 * @param y - Vertical field position, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.tile!.quad.setSize(22, 22);
	}

	/**
	 * Sets up a new or reused item. Call it right after `spawnEntity()`.
	 *
	 * @param kind - 0 = power, 1 = points.
	 * @param vx - Horizontal speed of the pop, in pixels per second.
	 */
	launch(kind: number, vx: number): void {
		this.kind = kind;
		this.vx = vx;
		this.vy = -120;
		this.homing = false;
		this.setFrame(kind ? SMALL.POINT : SMALL.POWER);
	}

	/**
	 * Lets the item fall, or fly to the player, and hands it to the scene when the
	 * player touches it.
	 *
	 * @override
	 */
	override update(): void {
		const g = game, dt = g.dt;
		const dx = g.px - this.fx, dy = g.py - this.fy, d = Math.hypot(dx, dy);
		if (g.player.alive) {
			if (d < 24) {
				g.collect(this);
				this.kill();
				return;
			}
			if (g.magnet || g.py < COLLECT_Y) { this.homing = true; }
		}
		if (this.homing && g.player.alive) {
			// Straight to the player, much faster than the player can fly
			this.fx += (dx / d) * 520 * dt;
			this.fy += (dy / d) * 520 * dt;
		}
		else {
			// The sideways pop dies down; the fall speeds up to 80 pixels per second
			this.vx *= 1 - Math.min(1, dt * 3);
			this.vy = Math.min(this.vy + 200 * dt, 80);
			this.fx += this.vx * dt;
			this.fy += this.vy * dt;
			if (this.fy > FIELD_H + 20) {
				this.kill();
				return;
			}
		}
		this.place();
	}
}
enableEntityPool(Item);

/**
 * Spawns an explosion with a few sparks flying off.
 *
 * @param x - Horizontal field position, in pixels.
 * @param y - Vertical field position, in pixels.
 * @param size - Edge length of the explosion, in pixels on the map.
 */
export function explode(x: number, y: number, size: number): void {
	const world = game.world;
	world.spawnEntity(Burst, x, y).launch(size);
	// Effects use Math.random(): they must not disturb the seeded numbers of the stage
	for (let i = 0; i < size / 8; i++) {
		const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 140;
		world.spawnEntity(Spark, x, y).launch(SMALL.SPARK, Math.cos(a) * v, Math.sin(a) * v, 0.3 + Math.random() * 0.3, 9);
	}
}

/**
 * Drops items at a point.
 *
 * @param x - Horizontal field position, in pixels.
 * @param y - Vertical field position, in pixels.
 * @param power - Number of power items.
 * @param points - Number of point items.
 */
export function dropItems(x: number, y: number, power: number, points: number): void {
	const n = power + points;
	for (let i = 0; i < n; i++) {
		// Spread them out sideways so they can be told apart
		const vx = n > 1 ? (i / (n - 1) - 0.5) * Math.min(260, n * 40) : 0;
		game.world.spawnEntity(Item, x, y).launch(i < power ? 0 : 1, vx);
	}
}
