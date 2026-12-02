import {
	AnimationSheet, type Color, enableEntityPool, Entity, type EntitySettings, Timer, type TraceResult, type World
} from 'phaser-diorama';
import { Bolt } from '../entities/Bolt';
import { Door } from '../entities/Door';
import { Spark } from '../entities/Particles';
import { Wisp } from '../entities/Wisp';
import { G } from '../state';
import { type Aim, Weapon } from '../Weapon';

/**
 * @classdesc
 * A door that stays shut while it is `locked`: the exit of a hall, which the scene unlocks
 * once the hall is cleared. Unlocked it is the Door of the first person shooter, which
 * opens when the player comes near. A locked door is tinted red.
 */
export class LockDoor extends Door {
	/**
	 * While true the door does not react to the player. Set through the spawn settings;
	 * the scene clears it.
	 *
	 * @default false
	 */
	locked = false;
	/** The light map color of the door's tile, as last reported to `setLight()`. */
	private lightColor: Color = { r: 1, g: 1, b: 1 };

	/**
	 * Skips the door logic while locked; the door then simply stays where it is.
	 *
	 * @override
	 */
	override update(): void {
		if (this.locked) {
			this.setLight(this.lightColor);
			return;
		}
		super.update();
	}

	/**
	 * Unlocks the door and gives it back its normal color.
	 */
	unlock(): void {
		this.locked = false;
		this.setLight(this.lightColor);
	}

	/**
	 * Tints the door with the light of its tile, and red on top while it is locked.
	 *
	 * @override
	 *
	 * @param color - The light color of the tile the door is on.
	 */
	override setLight(color: Color): void {
		this.lightColor = color;
		// Add some red instead of only removing green and blue, so that a locked door can
		// be told from an open one in a dark corridor, too
		super.setLight(this.locked ? { r: color.r * 0.9 + 0.35, g: color.g * 0.3, b: color.b * 0.3 } : color);
	}
}

/**
 * @classdesc
 * The projectile of the Prism: a bolt that ricochets. `bounciness` 1 makes the entity
 * physics of the plugin reflect the velocity off whatever blocks the movement: an axis
 * aligned wall flips one component, a diagonal wall mirrors the velocity at the 45 degree
 * wall line (`Entity.handleMovementTrace()` does both, the latter with the wall normal
 * that the collision trace reports in `collision.slope`). So a shard that hits a diagonal
 * wall head-on from the north leaves it flying west or east: a 90 degree turn.
 *
 * `bounces` (see Bolt) counts the reflections down; the next wall after that, or the first
 * wisp, makes it explode.
 */
export class Shard extends Bolt {
	/**
	 * The share of the speed that is kept in a reflection: all of it.
	 *
	 * @default 1
	 */
	override bounciness = 1;
	/** A cold light, to tell the shards from the warm caster bolts. */
	override light: Entity['light'] = { r: 0.3, g: 0.9, b: 1.2, radius: 120 };
	/**
	 * Flight speed, in pixels per second: slow enough to follow the ricochets by eye.
	 *
	 * @default 420
	 */
	override speed = 420;
	/**
	 * Damage in health points.
	 *
	 * @default 12
	 */
	override damage = 12;

	/**
	 * Called once for a new instance: tints the sprite of the bolt cyan.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity: `angle`, `pitch`,
	 * `z0` and `bounces`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// `dynamicLight` is off for bolts, so this tint is never replaced by the light map
		this.tile!.quad.setColor({ r: 0.35, g: 0.9, b: 1 });
	}

	/**
	 * Lets the Bolt handle the collision and adds a spark and a sound for every ricochet.
	 *
	 * @override
	 *
	 * @param res - The result of the movement trace.
	 */
	override handleMovementTrace(res: TraceResult): void {
		const before = this.bounces;
		super.handleMovementTrace(res);
		if (this.bounces < before && !this._killed) {
			this.world.spawnEntity(Spark, this.pos.x + 4, this.pos.y + 4, { z0: this.pos.z });
			G.sfx('pickup');
		}
	}
}
// Pools belong to exactly one class: the Shard needs its own
enableEntityPool(Shard);

/**
 * @classdesc
 * The sixth weapon: fires Shards that bounce off the walls up to four times. It reuses
 * the sprite of the caster with a cyan tint. Made to be fired at the 45 degree walls:
 * aim along a corridor at a corner and the shot goes round it.
 */
export class Prism extends Weapon {
	/** The name shown by the HUD. */
	readonly name = 'PRISM';

	/**
	 * @param world - The world to spawn the shards in.
	 */
	constructor(world: World) {
		// The sprite sheet, 30 shots, and the HUD position of the caster
		super(world, 'caster', 30, 54, 0.06, 78);
		this.cooldown = 0.35;
		this.pickupAmmo = 10;
	}

	/**
	 * Spawns a Shard at the muzzle.
	 *
	 * @override
	 *
	 * @param aim - The muzzle position and the view angles of the player.
	 */
	protected shoot(aim: Aim): void {
		// -4 centers the 8 pixel shard on the muzzle. `bounces` has to be passed with every
		// shot: shards are pooled, a reused one would keep what it had left.
		this.world.spawnEntity(Shard, aim.x - 4, aim.y - 4, {
			angle: aim.angle, pitch: aim.pitch, z0: aim.z, bounces: 4
		});
		this.muzzleFlash(0xa0f0ff);
		G.sfx('shoot');
	}

	/**
	 * Tints the weapon sprite with the light of the surroundings, shifted towards cyan.
	 *
	 * @override
	 *
	 * @param color - The light color of the tile the player is on.
	 */
	override setLight(color: Color): void {
		super.setLight({ r: color.r * 0.45, g: color.g * 0.95, b: color.b * 1.15 });
	}
}

/** Sprite sheet of the Ember: the 'bolt' texture of the shooter, frames of 16 x 16 pixels. */
const emberSheet = new AnimationSheet('bolt', 16, 16);

/**
 * @classdesc
 * The shot of a Warden: a slow fireball that hurts the player and bounces off the walls
 * twice, diagonal ones included. Unlike the Shard it is a plain Entity, to show all that
 * a bouncing projectile needs: `bounciness`, and a `handleMovementTrace()` that looks at
 * `collision.x`, `collision.y` and `collision.slope`.
 */
export class Ember extends Entity {
	/** Collision box on the map, in pixels. */
	override size = { x: 8, y: 8 };
	/**
	 * No gravity: the ember keeps its height.
	 *
	 * @default 0
	 */
	override gravityFactor = 0;
	/**
	 * Not tinted by the light map: it glows.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	/**
	 * Reflections keep the whole speed.
	 *
	 * @default 1
	 */
	override bounciness = 1;
	/** `check()` is called while the ember overlaps an entity of type A: the player. */
	override checkAgainst = Entity.TYPE.A;
	/** The sprite sheet of the bolt, tinted red in `init()`. */
	override animSheet = emberSheet;
	/** A red point light. */
	override light = { r: 1.2, g: 0.3, b: 0.2, radius: 90 };

	/**
	 * Flight direction as an atan2 angle on the map, in radians (0 = east, PI / 2 =
	 * south): what `angleTo()` returns. Set through the spawn settings.
	 *
	 * @default 0
	 */
	angle = 0;
	/**
	 * Height to fly at, in world units above the base floor. Set through the spawn settings.
	 *
	 * @default 20
	 */
	z0 = 20;
	/**
	 * Reflections left before the ember burns out at a wall.
	 *
	 * @default 2
	 */
	bounces = 2;
	/** The ember burns out when this timer has run down (4 seconds after the launch). */
	private readonly fuse = new Timer(4);

	/**
	 * Called once after the ember was spawned: sets the sprite and the velocity.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity: `angle` and `z0`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('spin', 0.05, [0, 1, 2, 3]);
		this.tile!.quad.setColor({ r: 1, g: 0.35, b: 0.3 });
		// 230 pixels per second: slower than the player, so it can be dodged
		this.vel.x = Math.cos(this.angle) * 230;
		this.vel.y = Math.sin(this.angle) * 230;
		this.pos.z = this.z0;
	}

	/**
	 * Moves the ember and lets it burn out when its time is up.
	 *
	 * @override
	 */
	override update(): void {
		super.update();
		if (this.fuse.delta() >= 0) { this.burnOut(); }
	}

	/**
	 * Called by `Entity.update()` with the result of the trace against the collision map.
	 * `super` has already reflected the velocity (because of `bounciness`); this only
	 * counts the reflections.
	 *
	 * @override
	 *
	 * @param res - The result of the movement trace.
	 */
	override handleMovementTrace(res: TraceResult): void {
		super.handleMovementTrace(res);
		// `slope` is set (to the wall normal) when a diagonal wall was hit; `x` and `y`
		// stay false then
		if (res.collision.x || res.collision.y || res.collision.slope) {
			if (this.bounces-- <= 0) { this.burnOut(); }
		}
	}

	/**
	 * Burns the player and goes out.
	 *
	 * @override
	 *
	 * @param other - The entity that is touched: the Player.
	 */
	override check(other: Entity): void {
		other.receiveDamage(8, this);
		this.burnOut();
	}

	/** Removes the ember and leaves three sparks. */
	private burnOut(): void {
		if (this._killed) { return; }
		for (let i = 0; i < 3; i++) {
			this.world.spawnEntity(Spark, this.pos.x + 4, this.pos.y + 4, { z0: this.pos.z });
		}
		this.kill();
	}
}

/** The tint of a Warden: a hot orange. */
const WARDEN_TINT = { r: 1, g: 0.55, b: 0.3 };

/**
 * @classdesc
 * A big, tough wisp that also shoots: every 2.2 seconds it throws an Ember at the player,
 * but only while it can see it. `entity.canSee()` traces the line between the two
 * entities on the collision map, and diagonal walls block that line just like wall
 * blocks: stepping behind the cut corner of a pillar breaks the line of sight.
 */
export class Warden extends Wisp {
	/**
	 * World units per sprite pixel: half as big again as a wisp.
	 *
	 * @default 1.9
	 */
	override scale = 1.9;
	/**
	 * Hit points: three times those of a wisp.
	 *
	 * @default 60
	 */
	override health = 60;
	/** An orange light instead of the violet one of the wisps. */
	override light = { r: 0.9, g: 0.4, b: 0.15, radius: 120 };
	/** Wardens are slow: 45 to 60 pixels per second. */
	override speed = 45 + Math.random() * 15;
	/** Runs until the next shot. */
	private readonly shotTimer = new Timer(1.5 + Math.random());
	/** Runs while the white hit flash of the Wisp is shown. */
	private readonly flashTimer = new Timer();

	/**
	 * Moves like a wisp, keeps the orange tint and shoots.
	 *
	 * @override
	 */
	override update(): void {
		super.update();
		// The Wisp goes back to its own tint after a hit flash: replace it with ours
		if (this.flashTimer.delta() >= 0) { this.tile!.quad.setColor(WARDEN_TINT); }

		const player = G.player;
		if (G.mode === 'playing' && player && this.shotTimer.delta() >= 0) {
			this.shotTimer.set(2.2);
			if (this.distanceTo(player) < 520 && this.canSee(player)) {
				// From the center of our 20 pixel box (-4 centers the 8 pixel ember), at
				// the height of the player's chest
				this.world.spawnEntity(Ember, this.pos.x + 6, this.pos.y + 6, {
					angle: this.angleTo(player), z0: player.pos.z + 16
				});
				G.sfx('missile');
			}
		}
	}

	/**
	 * Starts the time of the hit flash, then lets the Wisp take the damage.
	 *
	 * @override
	 *
	 * @param amount - The damage, in health points.
	 * @param from - Optional. The entity that caused the damage.
	 */
	override receiveDamage(amount: number, from?: Entity): void {
		this.flashTimer.set(0.12);
		super.receiveDamage(amount, from);
	}
}
