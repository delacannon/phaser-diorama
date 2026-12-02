import { AnimationSheet, Entity, type EntitySettings, Timer } from 'phaser-diorama';
import { G } from '../state';
import { Spark } from './Particles';

/** Sprite sheet of the Wisp: the 'wisp' texture, frames of 32 x 32 pixels. */
const wispSheet = new AnimationSheet('wisp', 32, 32);
/** Sprite sheet of the WispPortal: the 'portal' texture, frames of 32 x 32 pixels. */
const portalSheet = new AnimationSheet('portal', 32, 32);
/** The normal tint of a wisp: slightly dimmed, so the white hit flash stands out. */
const GLOW = { r: 0.92, g: 0.92, b: 0.92 };

/**
 * @classdesc
 * The enemy: hovers towards the player and burns on touch.
 *
 * A typical Impact style enemy on the plugin's entity system: `type` / `checkAgainst`
 * make the World call `check()` when it touches the player, `collides` keeps wisps from
 * overlapping each other, and `update()` only sets a velocity and leaves moving and wall
 * collisions to `Entity.update()`. There is no path finding: a wisp heads straight for
 * the player and slides along the walls in its way.
 */
export class Wisp extends Entity {
	/** Wisps are group B, the enemies: the player's projectiles check against it. */
	override type = Entity.TYPE.B;
	/** Get `check()` calls while touching an entity of type A, the Player. */
	override checkAgainst = Entity.TYPE.A;
	/**
	 * ACTIVE entities are pushed apart from each other and from the (PASSIVE) player, so
	 * wisps neither stack up nor walk through the player.
	 */
	override collides = Entity.COLLIDES.ACTIVE;
	/** Collision box on the map, in pixels. */
	override size = { x: 20, y: 20 };
	/** Deceleration on the map, in pixels per second squared, while no velocity is set. */
	override friction = { x: 100, y: 100 };
	/**
	 * World units per sprite pixel: the 32 pixel frame is 40 units big.
	 *
	 * @default 1.25
	 */
	override scale = 1.25;
	/**
	 * No gravity: wisps hover, `update()` sets their height.
	 *
	 * @default 0
	 */
	override gravityFactor = 0;
	/**
	 * Hit points: two caster bolts (10 damage each) kill a wisp.
	 *
	 * @default 20
	 */
	override health = 20;
	/** The sprite sheet with the six frames of the hover animation. */
	override animSheet = wispSheet;
	// Wisps glow by themselves; they are only tinted slightly
	/**
	 * Off: the sprite does not take on the light map color of the tile it is on, but
	 * keeps the constant, slight `GLOW` tint that `init()` sets.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	// Wisps float over steps and ledges and cast their own light
	/**
	 * The highest floor difference a wisp can move up, in world units: three height steps
	 * of the level (16 each), so wisps follow the player onto every platform.
	 *
	 * @default 48
	 */
	override stepHeight = 48;
	/** The dynamic point light of the wisp: violet, radius 100 world units. */
	override light = { r: 0.55, g: 0.25, b: 0.8, radius: 100 };

	/** Speed on the map, in pixels per second; random per wisp, 70 to 100. */
	speed = 70 + Math.random() * 30;
	/**
	 * Damage dealt to the player per touch, in health points.
	 *
	 * @default 10
	 */
	damage = 10;
	/**
	 * Set to 1 second on every attack: until it has run out the wisp cannot hurt again,
	 * and during its first 0.4 seconds the wisp backs off.
	 */
	private readonly hurtTimer = new Timer();
	/** Random phase of the hovering, in radians, so wisps do not bob in sync. */
	private readonly hoverOffset = Math.random() * 6;
	/**
	 * Seconds left of the white flash after a hit; 0 or less when there is none.
	 *
	 * @default 0
	 */
	private flash = 0;

	/**
	 * Called once after the wisp was spawned: adds the hover animation and sets the tint.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// Slightly different speeds and start frames keep a swarm from looking cloned
		this.addAnim('hover', 0.08 + Math.random() * 0.03, [0, 1, 2, 3, 4, 5]);
		this.currentAnim!.gotoRandomFrame();
		// `tile.quad` is the quad the sprite is drawn with; setColor() tints it
		this.tile!.quad.setColor(GLOW);
	}

	/**
	 * Heads for the player (or away from it), hovers above the floor and ends the hit
	 * flash.
	 *
	 * @override
	 */
	override update(): void {
		const player = G.player;
		if (player) {
			// `angleTo()` returns the atan2 angle towards the other entity, so
			// (cos, sin) is the direction on the map
			const angle = this.angleTo(player);
			// Back off for a moment after an attack, and flee if the player is dead
			// (hurtTimer was set to 1 second: its delta() runs from -1 up to 0)
			const dir = G.mode === 'dead' || this.hurtTimer.delta() < -0.6 ? -1 : 1;
			this.vel.x = Math.cos(angle) * this.speed * dir;
			this.vel.y = Math.sin(angle) * this.speed * dir;
		}

		// Hover 4 to 12 world units above the floor at the center of the box. Stairs
		// count as a ramp, so wisps glide up and down them.
		this.pos.z = this.world.getFloorHeight(this.pos.x + 10, this.pos.y + 10) +
			8 + Math.sin(Timer.time * 3 + this.hoverOffset) * 4;
		// Entity.update() moves the wisp by its velocity and resolves wall collisions
		super.update();

		// Flash white for a moment when hit
		if (this.flash > 0) {
			this.flash -= this.world.system.tick;
			if (this.flash <= 0) {
				this.tile!.quad.setColor(GLOW);
			}
		}
	}

	/**
	 * Shows the sprite at full brightness for 0.1 seconds, then applies the damage (which
	 * kills the wisp when its health is used up).
	 *
	 * @override
	 *
	 * @param amount - The damage, in health points.
	 * @param from - Optional. The entity that caused the damage.
	 */
	override receiveDamage(amount: number, from?: Entity): void {
		this.flash = 0.1;
		this.tile!.quad.setColor({ r: 1, g: 1, b: 1 });
		super.receiveDamage(amount, from);
	}

	/**
	 * Removes the wisp in a burst of 16 sparks and counts the kill.
	 *
	 * @override
	 */
	override kill(): void {
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;
		for (let i = 0; i < 16; i++) {
			this.world.spawnEntity(Spark, cx, cy, { z0: this.pos.z + 16 });
		}
		G.kills++;
		G.sfx('pop');
		super.kill();
	}

	/**
	 * Burns the player. Called by the World every frame while the wisp overlaps an entity
	 * of type A, so a timer limits the damage to once per second.
	 *
	 * @override
	 *
	 * @param other - The entity that is touched: the Player.
	 */
	override check(other: Entity): void {
		// Only hurt the player once a second
		if (this.hurtTimer.delta() < 0) { return; }
		this.hurtTimer.set(1);
		other.receiveDamage(this.damage, this);
	}
}

/**
 * @classdesc
 * A portal that opens when the player comes near and releases a Wisp. The scene spawns
 * portals instead of wisps, so the player gets a warning before an enemy appears. It
 * shows an entity with two animations that switches between them (`anims`,
 * `currentAnim`) and spawns another entity when the animation has played.
 */
export class WispPortal extends Entity {
	/** Collision box on the map, in pixels; the same as the Wisp it releases. */
	override size = { x: 20, y: 20 };
	/**
	 * World units per sprite pixel: the 32 pixel frame is 48 units big.
	 *
	 * @default 1.5
	 */
	override scale = 1.5;
	/**
	 * No gravity: the portal floats at the height set in `init()`.
	 *
	 * @default 0
	 */
	override gravityFactor = 0;
	/**
	 * Not tinted by the light map: the portal glows.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	/**
	 * The same step height as the Wisp.
	 *
	 * @default 48
	 */
	override stepHeight = 48;
	/** The sprite sheet with the eight frames of the growing ring. */
	override animSheet = portalSheet;

	/**
	 * Called once after the portal was spawned: adds the two animations and puts the
	 * portal 6 world units above the floor.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// The first animation added becomes the current one: the portal starts idle
		this.addAnim('idle', 1, [0]);
		this.addAnim('open', 0.07, [0, 1, 2, 3, 4, 5, 6, 7, 6, 7, 6, 7]);
		this.pos.z = this.world.getFloorHeight(this.pos.x + 10, this.pos.y + 10) + 6;
	}

	/**
	 * Waits for the player to come close, then plays the opening animation, spawns a
	 * Wisp at the portal's position and removes itself.
	 *
	 * @override
	 */
	override update(): void {
		if (this.currentAnim === this.anims.idle) {
			const p = G.player;
			// Manhattan distance: cheap, and exactness does not matter here
			if (!p || Math.abs(p.pos.x - this.pos.x) + Math.abs(p.pos.y - this.pos.y) > 512) {
				return; // Wait until the player is close
			}
			// rewind() restarts the animation and returns it, ready to be assigned
			this.currentAnim = this.anims.open.rewind();
		}

		super.update();

		// `loopCount` becomes 1 once the whole 'open' sequence has been played
		if (this.currentAnim!.loopCount) {
			this.world.spawnEntity(Wisp, this.pos.x, this.pos.y);
			this.kill();
		}
	}
}
