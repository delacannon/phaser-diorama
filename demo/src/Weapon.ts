import {
	Animation, AnimationSheet, type Color, Entity, HudTile, type Renderer, Timer, type World
} from 'phaser-diorama';
import { Bolt, Bullet } from './entities/Bolt';
import { Missile } from './entities/Missile';
import { Spark } from './entities/Particles';
import type { Player } from './entities/Player';
import { G } from './state';

/**
 * Where a shot starts and where it goes. Built by `Player.update()` and handed to
 * `Weapon.trigger()`.
 */
export interface Aim {
	/** Horizontal map position of the muzzle, in pixels. */
	x: number;
	/** Vertical map position of the muzzle, in pixels. */
	y: number;
	/** Height of the muzzle above the base floor, in world units. */
	z: number;
	/**
	 * View direction on the map, in radians, in the player's convention: 0 points north
	 * (towards smaller map y), positive angles turn left.
	 */
	angle: number;
	/** Looking up (+) or down (-), in radians. */
	pitch: number;
}

/**
 * @classdesc
 * Base class of the player's weapons: a HudTile at the bottom of the screen
 * with an idle and a fire animation, ammo and a cooldown. Subclasses
 * implement `shoot()`.
 *
 * A weapon is not an entity. It is a sprite of the engine HUD (a `HudTile`, positioned in
 * HUD pixels), animated with the plugin's `Animation` and timed with `Timer`; the Player
 * updates it and the GameHud draws it. Shooting spawns projectile entities into the World.
 */
export abstract class Weapon {
	/** The name shown in the HUD, in capitals. */
	abstract readonly name: string;
	/** The ammo left. Not used by melee weapons (`usesAmmo` is false). */
	ammo: number;
	/**
	 * The most ammo the weapon can hold.
	 *
	 * @default 99
	 */
	maxAmmo = 99;
	/**
	 * Ammo handed out per pickup.
	 *
	 * @default 10
	 */
	pickupAmmo = 10;
	/**
	 * Seconds between two shots.
	 *
	 * @default 0.3
	 */
	cooldown = 0.3;
	/**
	 * Melee weapons don't use ammo.
	 *
	 * @default true
	 */
	usesAmmo = true;
	/**
	 * Vertical offset of the sprite, in HUD pixels (positive = down). Set by the Player
	 * every frame to let the weapon bob with the steps.
	 *
	 * @default 0
	 */
	bobOffset = 0;
	/**
	 * Runs until the weapon can fire again: `delta()` is negative during the cooldown.
	 * Also set when the weapon is switched to, to delay its first shot.
	 */
	readonly shootTimer = new Timer();

	/** The sprite of the weapon on the HUD; it shows the current frame of `anim`. */
	protected readonly tile: HudTile;
	/** Animation that shows the idle frame (frame 0 of the sheet). */
	protected readonly idle: Animation;
	/**
	 * Animation of a shot: the two firing frames (1, 2), then it stops on frame 0, which
	 * looks like the idle frame.
	 */
	protected readonly fire: Animation;
	/** The animation that is playing: `idle`, or `fire` once the first shot was fired. */
	protected anim: Animation;
	/** Resting position of the sprite's top left corner, in HUD pixels. */
	protected readonly pos = { x: 0, y: 0 };
	/** Extra offset of the sprite, e.g. for recoil or shaking. */
	protected readonly kick = { x: 0, y: 0 };
	/**
	 * The tint of the weapon: the light color of the map tile the player stands on. See
	 * `setLight()`.
	 */
	private light: Color = { r: 1, g: 1, b: 1 };
	/**
	 * Runs while the weapon is shown unlit by a muzzle flash; null when there is no flash.
	 *
	 * @default null
	 */
	private flashTimer: Timer | null = null;

	/**
	 * @param world - The World the weapon spawns its projectiles into. Its `system` is the
	 * Diorama plugin, used here for the image of the sprite sheet.
	 * @param sheetKey - Phaser texture key of the sprite sheet: three frames of 96 x 96
	 * pixels (0 = idle, 1 and 2 = firing).
	 * @param ammo - The ammo the weapon starts with.
	 * @param offsetX - Horizontal offset of the sprite from the center of the HUD, in HUD
	 * pixels (positive = right). Default 40.
	 * @param fireFrameTime - Duration of each frame of the fire animation, in seconds.
	 * Default 0.06.
	 * @param offsetY - Distance of the sprite's top edge from the bottom of the HUD, in HUD
	 * pixels. Default 94.
	 */
	constructor(
		protected readonly world: World, sheetKey: string, ammo: number,
		offsetX = 40, fireFrameTime = 0.06, offsetY = 94
	) {
		this.ammo = ammo;
		// An AnimationSheet is only a texture key plus the frame size. Entities resolve
		// its image themselves; for a HudTile we ask the plugin (`world.system`) for it.
		const sheet = new AnimationSheet(sheetKey, 96, 96);
		this.tile = new HudTile(world.system.image(sheet.key), 0, sheet.width, sheet.height);
		// Animations are just frame sequences on the plugin's clock. The last argument of
		// `fire` makes it stop at the end of its sequence instead of looping.
		this.idle = new Animation(sheet, 1, [0]);
		this.fire = new Animation(sheet, fireFrameTime, [1, 2, 0], true);
		this.anim = this.idle;
		// The HUD has its own fixed size (G.hud.width x height); y points down
		this.pos.x = G.hud.width / 2 - sheet.width / 2 + offsetX;
		this.pos.y = G.hud.height - offsetY;
	}

	/**
	 * Called every frame while the fire button is held. Fires a shot if the cooldown has
	 * passed and there is ammo: uses up one round, restarts the fire animation and calls
	 * `shoot()`. Without ammo it only clicks, every 0.4 seconds.
	 *
	 * @param aim - Where the shot starts and where it goes.
	 * @param player - The player who fires.
	 */
	trigger(aim: Aim, player: Player): void {
		// Timer.delta() is negative while the timer is still running towards its target
		if (this.shootTimer.delta() < 0) { return; }
		if (this.usesAmmo && this.ammo <= 0) {
			this.shootTimer.set(0.4);
			G.sfx('empty');
			return;
		}
		this.shootTimer.set(this.cooldown);
		if (this.usesAmmo) { this.ammo--; }
		this.anim = this.fire.rewind();
		this.shoot(aim, player);
	}

	/**
	 * Fires one shot: spawns the projectiles or deals the damage. Called by `trigger()`
	 * after the cooldown and ammo checks.
	 *
	 * @param aim - Where the shot starts and where it goes.
	 * @param player - The player who fires.
	 */
	protected abstract shoot(aim: Aim, player: Player): void;

	/**
	 * Shows the weapon unlit for a moment and lights up the surroundings. "Unlit" means at
	 * its full texture colors (a white tint) instead of the tint of the light map, for
	 * 0.08 seconds; the surroundings are lit with `world.flash()`, which briefly adds a
	 * color to the ambient light of the whole world.
	 *
	 * @param color - Color of the flash on the world, as 0xRRGGBB. Default 0xffd9a0.
	 * @param strength - Factor for the color of the flash. Default 0.22.
	 */
	protected muzzleFlash(color = 0xffd9a0, strength = 0.22): void {
		this.tile.quad.setColor({ r: 1, g: 1, b: 1 });
		this.flashTimer = new Timer(0.08);
		this.world.flash(color, 0.09, strength);
	}

	/**
	 * Adds ammo, up to `maxAmmo`. Does nothing for weapons that use no ammo.
	 *
	 * @param ammo - The number of rounds to add. Default `pickupAmmo`.
	 */
	giveAmmo(ammo = this.pickupAmmo): void {
		if (this.usesAmmo) {
			this.ammo = Math.min(this.maxAmmo, this.ammo + ammo);
		}
	}

	/**
	 * Sets the tint of the weapon sprite. The Player passes on the light map color of the
	 * tile it stands on, so the weapon is as dark or as colored as its surroundings.
	 * While a muzzle flash is showing the color is only stored and applied afterwards.
	 *
	 * @param color - The tint; components from 0 to 1.
	 */
	setLight(color: Color): void {
		this.light = color;
		if (!this.flashTimer) { this.tile.quad.setColor(color); }
	}

	/**
	 * Advances the animation, positions the sprite (rest position + bobbing + recoil),
	 * lets the recoil settle and ends the muzzle flash. Called by the Player every frame
	 * for the weapon in its hands.
	 */
	update(): void {
		// An Animation that is not owned by an entity has to be updated by hand; its
		// `tile` is the current frame number on the sheet
		this.anim.update();
		this.tile.setTile(this.anim.tile);
		this.tile.setPosition(this.pos.x + this.kick.x, this.pos.y + this.bobOffset + this.kick.y);

		// Recoil settles: the offset decays towards 0 (`system.tick` = seconds since the
		// last frame)
		const k = Math.max(0, 1 - this.world.system.tick * 12);
		this.kick.x *= k;
		this.kick.y *= k;

		// The muzzle flash is over: back to the tint of the surroundings
		if (this.flashTimer && this.flashTimer.delta() > 0) {
			this.flashTimer = null;
			this.tile.quad.setColor(this.light);
		}
	}

	/**
	 * Draws the weapon sprite. Called by `GameHud.draw()` after the HUD camera was set.
	 *
	 * @param renderer - The plugin's renderer.
	 */
	draw(renderer: Renderer): void {
		this.tile.draw(renderer);
	}
}

/**
 * @classdesc
 * 1 - The caster staff: glowing bolts that light up the corridors. Each shot spawns one
 * `Bolt` entity, which carries a dynamic light.
 */
export class Caster extends Weapon {
	/** The name shown in the HUD. */
	readonly name = 'CASTER';

	/**
	 * @param world - The World the bolts are spawned into.
	 */
	constructor(world: World) {
		super(world, 'caster', 24, 54, 0.06, 78);
		this.cooldown = 0.28;
		this.pickupAmmo = 12;
	}

	/**
	 * Spawns a Bolt at the muzzle, flying in the view direction.
	 *
	 * @param aim - Where the shot starts and where it goes.
	 */
	protected shoot(aim: Aim): void {
		// Spawn positions are the top left corner of the collision box: -4 centers the
		// 8 pixel bolt on the muzzle. The settings are copied onto the entity.
		this.world.spawnEntity(Bolt, aim.x - 4, aim.y - 4, { angle: aim.angle, pitch: aim.pitch, z0: aim.z });
		this.muzzleFlash();
		G.sfx('shoot');
	}
}

/**
 * @classdesc
 * 2 - Machine gun: a fast stream of weak, slightly inaccurate bullets.
 */
export class MachineGun extends Weapon {
	/** The name shown in the HUD. */
	readonly name = 'MACHINEGUN';

	/**
	 * @param world - The World the bullets are spawned into.
	 */
	constructor(world: World) {
		super(world, 'machinegun', 120, 40, 0.025);
		this.cooldown = 0.075;
		this.maxAmmo = 300;
		this.pickupAmmo = 60;
	}

	/**
	 * Spawns one Bullet with a small random spread and kicks the sprite.
	 *
	 * @param aim - Where the shot starts and where it goes.
	 */
	protected shoot(aim: Aim): void {
		// Spread: up to +-0.03 radians sideways and +-0.02 radians up or down
		this.world.spawnEntity(Bullet, aim.x - 2, aim.y - 2, {
			angle: aim.angle + (Math.random() - 0.5) * 0.06,
			pitch: aim.pitch + (Math.random() - 0.5) * 0.04,
			z0: aim.z, damage: 4
		});
		// Recoil: the sprite jumps down and a bit sideways; Weapon.update() lets it settle
		this.kick.y = 4;
		this.kick.x = (Math.random() - 0.5) * 4;
		this.muzzleFlash(0xffe0a0, 0.12);
		G.sfx('mg');
	}
}

/**
 * @classdesc
 * 3 - Shotgun: a wide cone of pellets. Devastating up close.
 */
export class Shotgun extends Weapon {
	/** The name shown in the HUD. */
	readonly name = 'SHOTGUN';
	/**
	 * Number of Bullet entities spawned per shot.
	 *
	 * @default 8
	 */
	pellets = 8;

	/**
	 * @param world - The World the pellets are spawned into.
	 */
	constructor(world: World) {
		super(world, 'shotgun', 16, 40, 0.09);
		this.cooldown = 0.85;
		this.maxAmmo = 50;
		this.pickupAmmo = 8;
	}

	/**
	 * Spawns `pellets` Bullets in a random cone and kicks the sprite hard.
	 *
	 * @param aim - Where the shot starts and where it goes.
	 */
	protected shoot(aim: Aim): void {
		// Bullet is pooled (enableEntityPool), so spawning many per shot is cheap
		for (let i = 0; i < this.pellets; i++) {
			this.world.spawnEntity(Bullet, aim.x - 2, aim.y - 2, {
				angle: aim.angle + (Math.random() - 0.5) * 0.3,
				pitch: aim.pitch + (Math.random() - 0.5) * 0.14,
				z0: aim.z, damage: 6
			});
		}
		this.kick.y = 22;
		this.muzzleFlash(0xffe8c0, 0.5);
		G.sfx('shotgun');
	}
}

/**
 * @classdesc
 * 4 - Launcher: slow missiles that home in on the nearest wisp and explode.
 */
export class Launcher extends Weapon {
	/** The name shown in the HUD. */
	readonly name = 'HOMING';

	/**
	 * @param world - The World the missiles are spawned into.
	 */
	constructor(world: World) {
		super(world, 'launcher', 8, 40, 0.1);
		this.cooldown = 0.9;
		this.maxAmmo = 30;
		this.pickupAmmo = 4;
	}

	/**
	 * Spawns a Missile at the muzzle; it finds its target by itself.
	 *
	 * @param aim - Where the shot starts and where it goes.
	 */
	protected shoot(aim: Aim): void {
		this.world.spawnEntity(Missile, aim.x - 5, aim.y - 5, { angle: aim.angle, pitch: aim.pitch, z0: aim.z });
		this.kick.y = 14;
		this.muzzleFlash(0xffb060, 0.3);
		G.sfx('missile');
	}
}

/**
 * @classdesc
 * 5 - Chainsaw: no ammo, but you have to get close. It spawns no projectile: every "shot"
 * damages the entities in front of the player directly, found with the entity queries
 * `distanceTo()` and `angleTo()`.
 */
export class Chainsaw extends Weapon {
	/** The name shown in the HUD. */
	readonly name = 'CHAINSAW';
	/**
	 * Reach of the saw: the largest distance between the centers of the player and a
	 * target, in pixels on the map.
	 *
	 * @default 62
	 */
	range = 62;
	/**
	 * Damage per hit, in health points. The saw hits every 0.08 seconds.
	 *
	 * @default 5
	 */
	damage = 5;

	/**
	 * @param world - The World whose entities the saw can hit.
	 */
	constructor(world: World) {
		super(world, 'chainsaw', 0, 30, 0.04);
		this.cooldown = 0.08;
		this.usesAmmo = false;
	}

	/**
	 * Damages every entity of type B in range that is within about 40 degrees (0.7
	 * radians) to either side of the view direction, and shakes the sprite.
	 *
	 * @param aim - Where the player looks; only `angle` is used.
	 * @param player - The player, to measure distances and angles from.
	 */
	protected shoot(aim: Aim, player: Player): void {
		// Hit everything hostile in a short cone in front of us. In this game TYPE.B is
		// the group of the enemies (and of closed doors, which ignore the damage).
		let hit = false;
		for (const ent of this.world.entities) {
			if (!(ent.type & Entity.TYPE.B) || ent._killed || player.distanceTo(ent) > this.range) { continue; }

			// Player angles are measured differently than atan2 angles: `angleTo()`
			// returns 0 = east and PI / 2 = south, the player's angle is 0 = north and
			// PI / 2 = west. Convert, then wrap the difference into -PI..PI.
			let diff = -player.angleTo(ent) - Math.PI / 2 - aim.angle;
			diff = Math.atan2(Math.sin(diff), Math.cos(diff));
			if (Math.abs(diff) < 0.7) {
				ent.receiveDamage(this.damage, player);
				hit = true;
				this.world.spawnEntity(Spark, ent.pos.x + ent.size.x / 2, ent.pos.y + ent.size.y / 2, { z0: ent.pos.z + 14 });
			}
		}

		// The saw rattles, more so when it bites
		const shake = hit ? 9 : 4;
		this.kick.x = (Math.random() - 0.5) * shake;
		this.kick.y = (Math.random() - 0.5) * shake;
		G.sfx(hit ? 'sawhit' : 'saw');
	}
}

/**
 * All weapons, in the order of the number keys. `G.hud` has to exist already, because the
 * weapons position their sprites relative to its size.
 *
 * @param world - The World the weapons spawn their projectiles into.
 *
 * @returns One new instance of each weapon: Caster, MachineGun, Shotgun, Launcher, Chainsaw.
 */
export function createWeapons(world: World): Weapon[] {
	return [new Caster(world), new MachineGun(world), new Shotgun(world), new Launcher(world), new Chainsaw(world)];
}
