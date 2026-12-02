import { AnimationSheet, enableEntityPool, Entity, type EntitySettings, Timer } from 'phaser-diorama';
import { G } from '../state';
import { Bolt } from './Bolt';
import { Explosion, Spark } from './Particles';
import { Wisp } from './Wisp';

/** Sprite sheet of the Missile: the 'missile' texture, frames of 16 x 16 pixels. */
const sheet = new AnimationSheet('missile', 16, 16);

/**
 * @classdesc
 * A homing missile: steers towards the nearest wisp it can see - around
 * corners and up to other floors - and damages everything close to where
 * it explodes.
 *
 * It reuses the flight and impact handling of `Bolt` and adds steering on top, using the
 * plugin's entity queries: `distanceTo()`, `angleTo()` and the line of sight test
 * `canSee()`. Like all projectiles it is pooled.
 */
export class Missile extends Bolt {
	/** Collision box on the map, in pixels. */
	override size = { x: 10, y: 10 };
	/** The sprite sheet of the missile. */
	override animSheet = sheet;
	/** The dynamic point light of the exhaust: a strong orange, radius 120 world units. */
	override light: Entity['light'] = { r: 1.3, g: 0.6, b: 0.2, radius: 120 };
	/**
	 * Flight speed, in pixels per second; about half as fast as a Bolt.
	 *
	 * @default 330
	 */
	override speed = 330;
	/**
	 * Damage at the center of the blast, in health points.
	 *
	 * @default 30
	 */
	override damage = 30;

	/**
	 * Max. turn rate in radians per second.
	 *
	 * @default 3.6
	 */
	turnRate = 3.6;
	/**
	 * Radius of the blast, in pixels on the map. Entities of type B whose center is
	 * closer than this to the explosion are damaged.
	 *
	 * @default 96
	 */
	blastRadius = 96;
	/**
	 * The wisp the missile steers towards, or null while it has none.
	 *
	 * @default null
	 */
	private target: Entity | null = null;
	/** Runs until the next search for a target. */
	private readonly retarget = new Timer();
	/** Runs until the next particle of the trail is spawned. */
	private readonly smoke = new Timer();
	/** Runs until the missile explodes by itself, 6 seconds after the launch. */
	private readonly fuse = new Timer();

	/**
	 * Called once for a new instance. Replaces the animation that `Bolt.init()` added with
	 * the two frames of the missile (a flickering exhaust).
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.anims = {};
		this.currentAnim = null;
		this.addAnim('fly', 0.06, [0, 1]);
	}

	/**
	 * Launches the missile like a Bolt and resets the homing state. Runs for new and for
	 * reused (pooled) instances, so a reused missile does not keep its old target.
	 *
	 * @override
	 */
	protected override launch(): void {
		super.launch();
		this.target = null;
		// Search for a target right away; explode after 6 seconds at the latest
		this.retarget.set(0);
		this.fuse.set(6);
	}

	/**
	 * Picks a target, steers towards it, leaves a trail of sparks and then moves like a
	 * Bolt. Explodes when the fuse has run out.
	 *
	 * @override
	 */
	override update(): void {
		const tick = this.world.system.tick;

		// Look for the nearest visible wisp a few times per second. `canSee()` traces a
		// line on the collision map (and, with heights, against raised floors), so walls
		// and ledges between the missile and a wisp hide it.
		if (this.retarget.delta() >= 0) {
			this.retarget.set(0.15);
			this.target = null;
			// Only wisps within 700 pixels are considered
			let best = 700;
			for (const ent of this.world.entities) {
				if (ent instanceof Wisp && !ent._killed) {
					const d = this.distanceTo(ent);
					if (d < best && this.canSee(ent)) { best = d; this.target = ent; }
				}
			}
		}

		const target = this.target;
		if (target && !target._killed) {
			// Our angles: 0 = north, counter clockwise; convert from atan2
			// (`angleTo()`: 0 = east, PI / 2 = south). The second line wraps the
			// difference into -PI..PI, so the missile turns the short way round.
			let diff = -this.angleTo(target) - Math.PI / 2 - this.angle;
			diff = Math.atan2(Math.sin(diff), Math.cos(diff));
			// Turn towards the target, but not more than the turn rate allows per frame
			const turn = this.turnRate * tick;
			this.angle += Math.max(-turn, Math.min(turn, diff));

			// Climb or dive towards the target's height (+12: aim at the body of the
			// wisp, not at its bottom edge)
			const wantPitch = Math.atan2(target.pos.z + 12 - this.pos.z, Math.max(this.distanceTo(target), 1));
			this.pitch += Math.max(-turn, Math.min(turn, wantPitch - this.pitch));

			// The same velocity math as in Bolt.launch(), with the new direction
			const h = Math.cos(this.pitch) * this.speed;
			this.vel.x = -Math.sin(this.angle) * h;
			this.vel.y = -Math.cos(this.angle) * h;
			this.vel.z = (Math.sin(this.pitch) * this.speed) / 60;
		}

		// Leave a trail: one Spark every 0.04 seconds
		if (this.smoke.delta() >= 0) {
			this.smoke.set(0.04);
			this.world.spawnEntity(Spark, this.pos.x + 5, this.pos.y + 5, { z0: this.pos.z + 4 });
		}

		if (this.fuse.delta() >= 0) {
			this.explode();
			return;
		}
		// Bolt.update(): move, and explode on walls, steps, the floor or the ceiling
		super.update();
	}

	/**
	 * Explodes on touching an entity of type B. Unlike the Bolt it does not damage that
	 * entity directly.
	 *
	 * @override
	 */
	override check(): void {
		this.explode(); // The blast does the damage
	}

	/**
	 * Removes the missile with a blast: damages all entities of type B within
	 * `blastRadius`, spawns three Explosions and twelve Sparks, flashes the world light
	 * and calls the `G.onImpact` hook.
	 *
	 * @override
	 */
	protected override explode(): void {
		if (this._killed) { return; }
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;

		G.onImpact?.(cx, cy, this.damage);

		// Splash damage, falling off with distance: the full damage at the center, 40% of
		// it at the edge of the blast. The distance is measured on the map only; heights
		// and walls in between are ignored.
		for (const ent of this.world.entities) {
			if ((ent.type & Entity.TYPE.B) && !ent._killed) {
				const d = Math.hypot(ent.pos.x + ent.size.x / 2 - cx, ent.pos.y + ent.size.y / 2 - cy);
				if (d < this.blastRadius) {
					ent.receiveDamage(this.damage * (1 - (d / this.blastRadius) * 0.6), this);
				}
			}
		}

		// Three explosions scattered around the impact, each with its own light
		for (let i = 0; i < 3; i++) {
			this.world.spawnEntity(Explosion, cx + (Math.random() - 0.5) * 30, cy + (Math.random() - 0.5) * 30, {
				z0: this.pos.z - 8 + (Math.random() - 0.5) * 20
			});
		}
		for (let i = 0; i < 12; i++) {
			this.world.spawnEntity(Spark, cx, cy, { z0: this.pos.z });
		}
		// world.flash() briefly brightens the whole world
		this.world.flash(0xffc080, 0.25, 0.5);
		G.sfx('boom');
		this.kill();
	}
}
enableEntityPool(Missile);
