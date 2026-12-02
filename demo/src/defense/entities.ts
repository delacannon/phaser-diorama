import { AnimationSheet, type Color, Entity, type EntitySettings, Timer } from 'phaser-diorama';
import { Explosion, Spark } from '../entities/Particles';
import { G } from '../state';
import { TOWER_TEXTURE } from './assets';

/** The wisp sprites of the shared demo assets: 6 frames of 32 x 32 pixels. */
const wispSheet = new AnimationSheet('wisp', 32, 32);
/** The sprites of the towers: 3 frames of 32 x 40 pixels, one per tower type. */
const towerSheet = new AnimationSheet(TOWER_TEXTURE, 32, 40);
/** The projectile sprite of the shared demo assets: 4 frames of 16 x 16 pixels. */
const shotSheet = new AnimationSheet('bolt', 16, 16);

/** Tint of a wisp that was just hit. */
const WHITE: Color = { r: 1.6, g: 1.6, b: 1.6 };
/** Tint of a wisp that is slowed down by a frost tower. */
const FROZEN: Color = { r: 0.45, g: 0.8, b: 1.5 };

/**
 * How far the sprites lean back, in radians. Billboards stand upright and only turn
 * around the vertical axis; seen from high above they would look squashed.
 */
const TILT = 0.6;

/** The properties of one type of tower. */
export interface TowerSpec {
	/** Name shown in the shop. */
	name: string;
	/** Price in gold. */
	cost: number;
	/** How far the tower shoots, in map pixels from its center. */
	range: number;
	/** Seconds between two shots. */
	cooldown: number;
	/** Health points a hit takes. */
	damage: number;
	/** Seconds a hit wisp stays slowed down; 0 = not at all. */
	slow: number;
	/** Radius around the impact in which all wisps are hit, in map pixels; 0 = only the target. */
	splash: number;
	/** Frame of the tower on its sprite sheet. */
	frame: number;
	/** Color of the tower's point light and tint of its shots. */
	color: Color;
	/** Name of the sound of a shot, see `createSfx()`. */
	sound: 'shoot' | 'mg' | 'missile';
}

/** The towers of the shop, selected with the keys 1-3. */
export const TOWERS: TowerSpec[] = [
	{ name: 'BOLT', cost: 50, range: 150, cooldown: 0.5, damage: 10, slow: 0, splash: 0, frame: 0, color: { r: 1.6, g: 1.2, b: 0.4 }, sound: 'shoot' },
	{ name: 'FROST', cost: 70, range: 130, cooldown: 0.8, damage: 5, slow: 2, splash: 0, frame: 1, color: { r: 0.4, g: 1.1, b: 1.8 }, sound: 'mg' },
	{ name: 'BLAST', cost: 100, range: 180, cooldown: 1.6, damage: 16, slow: 0, splash: 70, frame: 2, color: { r: 1.8, g: 0.55, b: 0.3 }, sound: 'missile' }
];

/**
 * @classdesc
 * The way of the wisps: a line through the given points. Positions on it are addressed
 * by the distance from its start, so a wisp only has to count how far it has come.
 */
export class Route {
	/** Distance from the start of the route to each of its points, in map pixels. */
	private readonly distances: number[] = [0];

	/** Total length of the route, in map pixels. */
	readonly length: number;

	/**
	 * @param points - The corners of the route as map positions (pixels), from start to end.
	 */
	constructor(private readonly points: { x: number; y: number }[]) {
		for (let i = 1; i < points.length; i++) {
			this.distances.push(this.distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
		}
		this.length = this.distances[points.length - 1];
	}

	/**
	 * Finds the map position at a distance from the start of the route.
	 *
	 * @param distance - Distance along the route in map pixels; clamped to the route.
	 * @param out - The object the position is written to.
	 */
	pointAt(distance: number, out: { x: number; y: number }): void {
		const d = Math.min(Math.max(distance, 0), this.length);
		let i = 1;
		while (i < this.points.length - 1 && this.distances[i] < d) { i++; }
		const a = this.points[i - 1], b = this.points[i];
		const k = (d - this.distances[i - 1]) / (this.distances[i] - this.distances[i - 1]);
		out.x = a.x + (b.x - a.x) * k;
		out.y = a.y + (b.y - a.y) * k;
	}
}

/**
 * @classdesc
 * The enemy: a wisp that hovers along the Route. It does not use the physics of the
 * plugin - `update()` places it on the route and only syncs the sprite - and tells the
 * scene through `onGone` when it was shot or has reached the end of the route.
 */
export class Creep extends Entity {
	override size = { x: 20, y: 20 };
	override scale = 1.6;
	override health = 20;
	override animSheet = wispSheet;
	// Wisps glow by themselves instead of being tinted by the light map
	override dynamicLight = false;

	/** The route to follow; set through the spawn settings. */
	route!: Route;
	/** Speed along the route, in map pixels per second. */
	speed = 50;
	/** Gold the player gets for shooting this wisp. */
	bounty = 5;
	/** Regular tint of the sprite; later waves have other colors. */
	tint: Color = { r: 1, g: 1, b: 1 };
	/** Called once when the wisp is removed. `leaked` = it reached the end of the route. */
	onGone: ((creep: Creep, leaked: boolean) => void) | null = null;
	/** Distance the wisp has covered on the route, in map pixels. */
	travelled = 0;
	/** Runs while the wisp is slowed down by a frost tower. */
	readonly slowTimer = new Timer();
	/** Runs while the wisp flashes after a hit. */
	private readonly flashTimer = new Timer();
	/** True if the wisp was removed because it reached the end of the route. */
	private leaked = false;
	/** The tint the sprite currently has, to only change it when needed. */
	private shown: Color | null = null;
	/** Scratch object for the position on the route. */
	private readonly point = { x: 0, y: 0 };

	/**
	 * Sets up the hover animation.
	 *
	 * @override
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - `route`, `health`, `speed`, `bounty`, `tint` and `onGone`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.09, [0, 1, 2, 3, 4, 5]).gotoRandomFrame();
		this.tile!.quad.rotation[0] = -TILT;
	}

	/**
	 * Moves the wisp along the route - half as fast while it is frozen - and removes it
	 * at the end of the route. The physics of `Entity.update()` are skipped on purpose.
	 *
	 * @override
	 */
	override update(): void {
		const frozen = this.slowTimer.delta() < 0;
		this.travelled += this.speed * (frozen ? 0.5 : 1) * this.world.system.tick;
		if (this.travelled >= this.route.length) {
			this.leaked = true;
			this.kill();
			return;
		}

		// `last` lets updateQuad() notice the move, which keeps the entity in the right sector
		this.last.x = this.pos.x;
		this.last.y = this.pos.y;
		this.route.pointAt(this.travelled, this.point);
		this.pos.x = this.point.x - this.size.x / 2;
		this.pos.y = this.point.y - this.size.y / 2;
		this.pos.z = 8 + Math.sin(Timer.time * 3 + this.id) * 3;

		const tint = this.flashTimer.delta() < 0 ? WHITE : frozen ? FROZEN : this.tint;
		if (tint !== this.shown) {
			this.shown = tint;
			this.tile!.quad.setColor(tint);
		}
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * Takes the damage and lets the wisp flash for a moment.
	 *
	 * @override
	 * @param amount - The damage, in health points.
	 * @param from - Optional. The entity that caused the damage.
	 */
	override receiveDamage(amount: number, from?: Entity): void {
		this.flashTimer.set(0.08);
		super.receiveDamage(amount, from);
	}

	/**
	 * Removes the wisp in a burst of sparks and reports it to the scene.
	 *
	 * @override
	 */
	override kill(): void {
		if (this._killed) { return; }
		for (let i = 0; i < 8; i++) {
			this.world.spawnEntity(Spark, this.pos.x + 10, this.pos.y + 10, { z0: this.pos.z + 14 });
		}
		super.kill();
		this.onGone?.(this, this.leaked);
	}
}

/**
 * @classdesc
 * A tower on a plot. It carries a dynamic point light (`entity.light`) in the color of
 * its type and shoots a Shot at the nearest wisp within its range.
 */
export class Tower extends Entity {
	override scale = 1.8;
	override animSheet = towerSheet;
	override dynamicLight = false;

	/** The type of the tower; set through the spawn settings. */
	spec!: TowerSpec;
	/** Runs until the tower may shoot again. */
	private readonly cooldown = new Timer();

	/**
	 * Shows the frame of the tower type and switches on its light.
	 *
	 * @override
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - `spec`, the type of the tower.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [this.spec.frame]);
		this.tile!.quad.rotation[0] = -TILT;
		// `z` lifts the light to the glowing top of the tower
		this.light = { ...this.spec.color, radius: 150, z: 56 };
	}

	/**
	 * Keeps the tower on its plot (which is raised while the pointer is over it), lets
	 * the light settle after a shot and shoots when a wisp is in range.
	 *
	 * @override
	 */
	override update(): void {
		const world = this.world;
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;
		this.pos.z = world.getFloorHeight(cx, cy);
		this.light!.radius += (150 - this.light!.radius) * Math.min(1, world.system.tick * 6);

		if (this.cooldown.delta() >= 0) {
			let target: Creep | null = null, nearest = this.spec.range;
			for (const creep of world.getEntitiesByType(Creep)) {
				const distance = this.distanceTo(creep);
				if (distance <= nearest) { nearest = distance; target = creep; }
			}
			if (target) {
				this.cooldown.set(this.spec.cooldown);
				this.light!.radius = 260; // Muzzle flash
				world.spawnEntity(Shot, cx - 4, cy - 4, { target, spec: this.spec, z0: this.pos.z + 56 });
				G.sfx(this.spec.sound);
			}
		}
		this.updateQuad();
	}
}

/**
 * @classdesc
 * The projectile of a tower. It homes in on its target and never misses; if the target
 * is gone before the shot arrives, it flies on to where the target was last.
 */
export class Shot extends Entity {
	override size = { x: 8, y: 8 };
	override scale = 1;
	override dynamicLight = false;
	override animSheet = shotSheet;

	/** The wisp to hit; set through the spawn settings. */
	target!: Creep;
	/** The type of the tower that fired; set through the spawn settings. */
	spec!: TowerSpec;
	/** Height the shot starts at, in world units; set through the spawn settings. */
	z0 = 40;
	/** Flight speed in pixels (and world units) per second. */
	speed = 420;
	/** The point the shot flies to: the center of the target as long as it exists. */
	private readonly aim = { x: 0, y: 0, z: 0 };

	/**
	 * Tints the sprite in the color of the tower.
	 *
	 * @override
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - `target`, `spec` and `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('spin', 0.05, [0, 1, 2, 3]);
		this.tile!.quad.setColor(this.spec.color);
		this.pos.z = this.z0;
		this.track();
	}

	/** Copies the center of the target to `aim`, unless the target is gone. */
	private track(): void {
		const target = this.target, aim = this.aim;
		if (target._killed) { return; }
		aim.x = target.pos.x + target.size.x / 2;
		aim.y = target.pos.y + target.size.y / 2;
		aim.z = target.pos.z + 12;
	}

	/**
	 * Flies towards the target and hits when it gets there.
	 *
	 * @override
	 */
	override update(): void {
		const aim = this.aim;
		this.track();
		const dx = aim.x - (this.pos.x + 4), dy = aim.y - (this.pos.y + 4), dz = aim.z - this.pos.z;
		const distance = Math.hypot(dx, dy, dz), step = this.speed * this.world.system.tick;
		if (distance <= step) {
			this.impact();
			return;
		}
		this.last.x = this.pos.x;
		this.last.y = this.pos.y;
		this.pos.x += (dx / distance) * step;
		this.pos.y += (dy / distance) * step;
		this.pos.z += (dz / distance) * step;
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * Damages the target - or, for a splash tower, all wisps around the point of impact -
	 * and removes the shot.
	 */
	private impact(): void {
		const spec = this.spec, aim = this.aim;
		const victims = spec.splash
			? this.world.getEntitiesByType(Creep).filter(c => Math.hypot(c.pos.x + 10 - aim.x, c.pos.y + 10 - aim.y) <= spec.splash)
			: this.target._killed ? [] : [this.target];
		for (const creep of victims) {
			if (spec.slow) { creep.slowTimer.set(spec.slow); }
			creep.receiveDamage(spec.damage, this);
		}
		if (spec.splash) {
			// The shared Explosion particle brings its own light
			this.world.spawnEntity(Explosion, aim.x, aim.y, { z0: aim.z });
			G.sfx('boom');
		}
		this.kill();
	}
}

/**
 * @classdesc
 * A glowing piece of scenery that bobs up and down: the portal and the crystal. The
 * sprite sheet, the frames, the scale and the light are passed as spawn settings.
 */
export class Beacon extends Entity {
	override dynamicLight = false;

	/** Frames of the animation on the sprite sheet; set through the spawn settings. */
	frames: number[] = [0];
	/** Height the beacon hovers around, in world units. */
	z0 = 10;

	/**
	 * Starts the animation.
	 *
	 * @override
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param settings - `animSheet`, `frames`, `scale`, `light` and `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 0.1, this.frames);
		this.tile!.quad.rotation[0] = -TILT;
	}

	/**
	 * Lets the beacon bob.
	 *
	 * @override
	 */
	override update(): void {
		this.pos.z = this.z0 + Math.sin(Timer.time * 2) * 3;
		this.currentAnim!.update();
		this.updateQuad();
	}
}
