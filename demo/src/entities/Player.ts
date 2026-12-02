import { type Color, Entity, type EntitySettings, Hud, limit, mapRange } from 'phaser-diorama';
import { G } from '../state';
import { createWeapons, type Weapon } from '../Weapon';

/**
 * @classdesc
 * The player of the first person shooter: an invisible entity (it has no `animSheet`)
 * that carries the camera. It turns the input of `Controls` into a velocity, lets the
 * plugin's entity physics do the moving - wall collisions, walking up steps and stairs,
 * jumping, falling, bumping the head on low ceilings - and then puts the Diorama camera
 * at its own position and view angles.
 *
 * Angle convention, shared with the projectiles and the camera yaw: `angle` 0 looks north
 * (towards smaller map y), positive angles turn left (counter clockwise on the map).
 *
 * The Player is spawned from the level data (see `createLevel()`), registers itself as
 * `G.player` and owns the weapons, which are drawn by the HUD.
 */
export class Player extends Entity {
	/** Group A, the "friendly" group: wisps and pickups check against it. */
	override type = Entity.TYPE.A;
	/**
	 * PASSIVE: the player is pushed apart from ACTIVE entities (wisps) and blocked by
	 * FIXED ones (closed doors).
	 */
	override collides = Entity.COLLIDES.PASSIVE;
	/** Collision box on the map, in pixels. */
	override size = { x: 24, y: 24 };
	/**
	 * Body height (for ceilings), in world units: the player does not fit where the
	 * ceiling is lower than this above the floor, and bumps its head when jumping.
	 *
	 * @default 40
	 */
	override height = 40;
	/**
	 * The highest step we can walk up without jumping, in world units: one height step
	 * of the level (16), but not two.
	 *
	 * @default 20
	 */
	override stepHeight = 20;
	/**
	 * Health points; the player dies at 0.
	 *
	 * @default 100
	 */
	override health = 100;
	/**
	 * The most health that health pickups fill up to.
	 *
	 * @default 100
	 */
	maxHealth = 100;

	/** View direction on the 2D map, in radians. */
	angle = 0;
	/** Looking up (+) or down (-), in radians. */
	pitch = 0;
	/**
	 * Upward speed at the start of a jump, in the units of `vel.z`: world units per 1/60
	 * second.
	 *
	 * @default 2.9
	 */
	jumpSpeed = 2.9;
	/**
	 * Walking speed, in pixels per second on the map (3 tiles per second).
	 *
	 * @default 192
	 */
	moveSpeed = 192;
	/** The camera height follows pos.z smoothly, so steps and stairs don't jolt the view. */
	private eyeZ = 0;
	/**
	 * Phase of the view bobbing, in radians; advances with the distance walked.
	 *
	 * @default 0
	 */
	bob = 0;
	/**
	 * How fast the bobbing phase advances: radians per pixel walked.
	 *
	 * @default 0.1
	 */
	bobSpeed = 0.1;
	/**
	 * Amplitude of the camera bobbing, in world units. The weapon sprite bobs by four
	 * times this, in HUD pixels.
	 *
	 * @default 0.8
	 */
	bobHeight = 0.8;

	/** All weapons the player carries, in the order of the number keys. */
	weapons: Weapon[] = [];
	/**
	 * Index of the current weapon in `weapons`.
	 *
	 * @default 0
	 */
	weaponIndex = 0;
	/** The weapon in our hands. */
	weapon: Weapon | null = null;
	/** The light map color of the tile the player stands on; tints the weapon sprite. */
	private lightColor: Color = { r: 1, g: 1, b: 1 };

	/**
	 * Called once when the player is spawned by the level: registers it as `G.player`.
	 * The `angle` from the level's entity settings has been copied onto the entity by
	 * `super.init()`.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		G.player = this;
	}

	/**
	 * Called by the World once the whole level is loaded: creates the weapons, takes the
	 * first one in hand and places the camera, so the first frame already shows the view
	 * of the player.
	 *
	 * @override
	 */
	override ready(): void {
		this.weapons = createWeapons(this.world);
		this.switchWeapon(0, true);
		this.updateCamera(0);
	}

	/**
	 * Called by the World every frame: reads the input (while playing), sets the
	 * velocity, fires the weapon, runs the entity physics and updates the camera.
	 *
	 * @override
	 */
	override update(): void {
		const c = G.controls;
		let dx = 0, dy = 0;

		if (G.mode === 'playing') {
			c.poll();
			dx = c.moveX;
			dy = c.moveY;
			this.angle += c.turn;
			// Look up and down by at most 1.2 radians (about 69 degrees)
			this.pitch = limit(this.pitch + c.pitch, -1.2, 1.2);

			if (c.weaponSlot >= 0) { this.switchWeapon(c.weaponSlot); }
			else if (c.weaponCycle) { this.switchWeapon(this.weaponIndex + c.weaponCycle); }

			// `standing` is set by the entity physics while we rest on the floor. A jump
			// is just an upward velocity; `world.gravity` brings us back down.
			if (c.jump && this.standing) {
				this.vel.z = this.jumpSpeed;
				G.sfx('jump');
			}
		}
		else if (G.mode === 'title') {
			this.angle += this.world.system.tick * 0.25; // Look around slowly
		}

		// Normalize the movement vector
		// (roughly: moving diagonally must not be faster than moving straight)
		if (Math.abs(dx) + Math.abs(dy) > 1) {
			dx *= Math.SQRT1_2;
			dy *= Math.SQRT1_2;
		}

		// Set the desired velocity based on our angle and the input
		// Forward is (-sin a, -cos a) on the map: north for a = 0. The sidestep direction
		// is the same vector turned a quarter to the left (a + PI / 2). There is no
		// acceleration or friction: the velocity is set anew every frame.
		const a = this.angle;
		this.vel.x = (-Math.sin(a) * dy - Math.sin(a + Math.PI / 2) * dx) * this.moveSpeed;
		this.vel.y = (-Math.cos(a) * dy - Math.cos(a + Math.PI / 2) * dx) * this.moveSpeed;

		if (G.mode === 'playing' && c.shoot && this.weapon) {
			// Spawn projectiles a bit in front of us
			// (12 pixels from the center of the box, 18 world units above our feet)
			this.weapon.trigger({
				x: this.pos.x + this.size.x / 2 - Math.sin(a) * 12,
				y: this.pos.y + this.size.y / 2 - Math.cos(a) * 12,
				z: this.pos.z + 18,
				angle: a,
				pitch: this.pitch
			}, this);
		}

		// Calculate the new position based on velocity; update sector, light etc.
		// This is the whole physics step of the plugin: gravity, the trace against the
		// collision map (walls, floors higher than `stepHeight`, ceilings lower than
		// `height`), landing on the floor and setting `standing`.
		super.update();

		// View bobbing
		// The phase advances with the distance walked. The weapon sprite bobs a quarter
		// period out of phase with the camera, and four times as far (in HUD pixels).
		const moving = Math.min(Math.abs(dx) + Math.abs(dy), 1);
		this.bob += this.world.system.tick * this.bobSpeed * moving * this.moveSpeed;
		if (this.weapon) {
			this.weapon.bobOffset = Math.sin(this.bob + Math.PI / 2) * this.bobHeight * 4;
			this.weapon.update();
		}
		this.updateCamera(Math.sin(this.bob) * this.bobHeight);
	}

	/**
	 * Puts the Diorama camera where the player is and turns it to the view angles.
	 *
	 * @param bobOffset - Vertical offset of the camera for the view bobbing, in world
	 * units.
	 */
	private updateCamera(bobOffset: number): void {
		// `world.system` is the Diorama plugin
		const camera = this.world.system.camera;
		// Follow climbs smoothly, but jumps and falls directly
		// While standing, the eye height closes in on `pos.z` exponentially (walking up
		// stairs or onto a step would otherwise jolt the view); in the air it is `pos.z`.
		const k = this.standing ? Math.min(1, this.world.system.tick * 14) : 1;
		this.eyeZ += (this.pos.z - this.eyeZ) * k;
		// setRotation(pitch, roll, yaw); setPosition(map x, map y, height). A camera
		// height of 0 is half a tile above the base floor, so passing the height of our
		// feet puts the eyes half a tile (32 units) above the floor we stand on.
		camera.setRotation(this.pitch, 0, this.angle);
		camera.setPosition(this.pos.x + this.size.x / 2, this.pos.y + this.size.y / 2, this.eyeZ + bobOffset);
	}

	/**
	 * Shows the damage on the HUD (damage indicator and a red screen flash), then applies
	 * it; the player is killed when its health is used up.
	 *
	 * @override
	 *
	 * @param amount - The damage, in health points.
	 * @param from - Optional. The entity that caused the damage.
	 */
	override receiveDamage(amount: number, from?: Entity): void {
		if (this._killed) { return; }

		// Figure out where the damage came from and show the damage
		// indicator on that side of the HUD
		// (The GameHud of this demo shows its indicator over the whole screen and
		// ignores the position, see GameHud.showDamageIndicator().)
		if (from) {
			let a = (this.angle + this.angleTo(from)) % (Math.PI * 2);
			a += a < 0 ? Math.PI : -Math.PI;
			const hud = G.hud;
			const xpos = mapRange(Math.abs(a), 0, Math.PI, -hud.width / 2, hud.width / 2);
			hud.showDamageIndicator(xpos, 0, 1);
		}

		G.sfx('hurt');
		// hud.flash(color, duration in seconds, start opacity): a screen flash of the
		// plugin's Hud
		G.hud.flash(0xff2020, 0.35, 0.3);
		super.receiveDamage(amount, from);
	}

	/**
	 * Called when the health is used up: shows the game over message, switches the game
	 * to the `dead` mode and removes the player from the world. The entity is no longer
	 * updated after that; the scene takes over the camera for the death animation.
	 *
	 * @override
	 */
	override kill(): void {
		this.health = 0;
		// A permanent message stays until it is replaced or hidden
		G.hud.showMessage('You were snuffed out!\nClick to try again', Hud.TIME.PERMANENT);
		G.mode = 'dead';
		super.kill();
	}

	/**
	 * Switches to weapon `index` (wraps around).
	 *
	 * @param index - Index into `weapons`; any integer, values outside the list wrap around.
	 * @param silent - True to skip the HUD message and the sound. Default false.
	 */
	switchWeapon(index: number, silent = false): void {
		const n = this.weapons.length;
		// A modulo that also works for negative numbers (cycling back from weapon 0)
		index = ((index % n) + n) % n;
		if (index === this.weaponIndex && this.weapon) { return; }
		this.weaponIndex = index;
		this.weapon = this.weapons[index];
		// The new weapon has to take on the current light of the surroundings
		this.weapon.setLight(this.lightColor);
		// A short delay before the new weapon can fire
		this.weapon.shootTimer.set(0.25);
		if (!silent) {
			G.hud.showMessage(this.weapon.name, 0.8);
			G.sfx('empty');
		}
	}

	/** Ammo pickups stock up every weapon. Also flashes the screen cyan. */
	giveAmmo(): void {
		for (const w of this.weapons) { w.giveAmmo(); }
		G.hud.flash(0x60e0ff, 0.3, 0.2);
	}

	/**
	 * Heals the player, up to `maxHealth`, and flashes the screen pink.
	 *
	 * @param amount - The health points to add.
	 *
	 * @returns False if the player already had full health and nothing was added.
	 */
	giveHealth(amount: number): boolean {
		if (this.health >= this.maxHealth) { return false; }
		this.health = Math.min(this.health + amount, this.maxHealth);
		G.hud.flash(0xff8090, 0.3, 0.2);
		return true;
	}

	// The player has no sprite, but the weapon in our hands takes on the light
	/**
	 * Called by the entity (`updateQuad()`) with the light map color of the tile whenever
	 * the player enters another tile, because `dynamicLight` is on by default. Stores
	 * the color and passes it on to the current weapon.
	 *
	 * @override
	 *
	 * @param color - The light color of the tile the player is on.
	 */
	override setLight(color: Color): void {
		this.lightColor = color;
		this.weapon?.setLight(color);
	}
}
