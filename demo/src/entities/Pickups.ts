import { AnimationSheet, Entity, type EntitySettings, Timer } from 'phaser-diorama';
import { G } from '../state';
import { Player } from './Player';

/**
 * Sprite sheet of the pickups: the 'pickups' texture, frames of 16 x 16 pixels (0 = heart,
 * 1 = crystal). The HUD uses the same texture for its icons.
 */
const sheet = new AnimationSheet('pickups', 16, 16);

/**
 * @classdesc
 * Base class of the items the player collects by walking into them: a billboard sprite
 * that bobs above the floor and glows faintly. It shows the entity vs. entity checks of
 * the plugin: `checkAgainst = TYPE.A` makes the World call `check()` while the pickup
 * overlaps an entity of type A, which in this game is only the Player. Subclasses choose
 * the frame and implement `collect()`.
 */
abstract class Pickup extends Entity {
	/** Get `check()` calls for entities of type A (the Player). */
	override checkAgainst = Entity.TYPE.A;
	/** Collision box on the map, in pixels: the area the player has to touch. */
	override size = { x: 16, y: 16 };
	/**
	 * World units per sprite pixel: the 16 pixel frame is 16 units big.
	 *
	 * @default 1
	 */
	override scale = 1;
	/**
	 * No gravity; `update()` sets the height directly.
	 *
	 * @default 0
	 */
	override gravityFactor = 0;
	/** The sprite sheet shared by all pickups. */
	override animSheet = sheet;
	/** A dim cyan point light (radius 60 world units), so pickups can be spotted in the dark. */
	override light = { r: 0.25, g: 0.5, b: 0.6, radius: 60 };
	/** The frame of the sheet that this pickup shows. */
	protected abstract readonly frame: number;
	/** Random phase of the bobbing, in radians, so pickups do not all move in sync. */
	private readonly phase = Math.random() * 6;

	/**
	 * Called once after the pickup was spawned: adds its single-frame animation.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// The sprite of an entity is only positioned while it has a current animation,
		// so even a still image needs one
		this.addAnim('idle', 1, [this.frame]);
	}

	/**
	 * Lets the pickup bob: 3 to 9 world units above the floor at its position.
	 *
	 * @override
	 */
	override update(): void {
		// `Timer.time` is the plugin's game clock in seconds. The floor height is looked
		// up at the center of the box, so pickups also sit correctly on raised floors.
		this.pos.z = this.world.getFloorHeight(this.pos.x + 8, this.pos.y + 8) +
			6 + Math.sin(Timer.time * 4 + this.phase) * 3;
		super.update();
	}

	/**
	 * Called by the World while the pickup overlaps an entity of type A. If that is the
	 * Player and it can use the pickup, the pickup is removed.
	 *
	 * @override
	 *
	 * @param other - The entity that touches the pickup.
	 */
	override check(other: Entity): void {
		if (other instanceof Player && this.collect(other)) {
			G.sfx('pickup');
			this.kill();
		}
	}

	/**
	 * Gives the player what this pickup holds.
	 *
	 * @param player - The player who touched the pickup.
	 *
	 * @returns True if the pickup was used up; false leaves it in the world.
	 */
	protected abstract collect(player: Player): boolean;
}

/**
 * @classdesc
 * A heart that restores 25 health. It stays in the world while the player is at full
 * health.
 */
export class HealthPickup extends Pickup {
	/** Frame 0 of the sheet: the heart. */
	protected readonly frame = 0;

	/**
	 * Heals the player by 25 health points.
	 *
	 * @param player - The player who touched the pickup.
	 *
	 * @returns False if the player already had full health.
	 */
	protected collect(player: Player): boolean {
		return player.giveHealth(25);
	}
}

/**
 * @classdesc
 * A crystal that stocks up the ammo of all weapons. Always collected.
 */
export class AmmoPickup extends Pickup {
	/** Frame 1 of the sheet: the crystal. */
	protected readonly frame = 1;

	/**
	 * Gives every weapon of the player its pickup amount of ammo.
	 *
	 * @param player - The player who touched the pickup.
	 *
	 * @returns Always true.
	 */
	protected collect(player: Player): boolean {
		player.giveAmmo();
		return true;
	}
}
