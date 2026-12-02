import { AnimationSheet, enableEntityPool, Entity, type EntitySettings, limit, type Renderer } from 'phaser-diorama';
import { CRAFT, SMALL } from './assets';
import { clearBullets } from './bullets';
import { smallSheet, Spark } from './effects';
import type { Foe } from './enemies';
import { FIELD_H, FieldEntity, game, HALF_W, LAYER } from './shared';

/** The sheet with the player and the enemies, in cells of 32 pixels. */
export const craftSheet = new AnimationSheet('danmaku-craft', 32, 32);

/** Where the player starts and reappears: [field x, field y]. */
const START = [0, FIELD_H - 70] as const;
/** Flying speed in pixels per second: [normal, focused]. */
const SPEED = [240, 100] as const;
/** Seconds between two volleys while the fire key is held. */
const FIRE_RATE = 0.085;

/**
 * @classdesc
 * The player's glider. The sprite is 32 pixels wide, but only a circle with a radius
 * of 2.5 pixels in its middle can be hit - the tiny hitbox is what makes weaving
 * through dense patterns possible. Holding Shift (focus mode) slows the glider down,
 * narrows its shots and shows the hitbox, see HitDot.
 *
 * The entity is never killed: after a hit it hides until it respawns.
 */
export class Player extends FieldEntity {
	/** Radius of the hitbox, in pixels; bullets add their own radius to it. */
	override radius = 2.5;
	/** Drawn above enemies, items and shots; only bullets and effects are in front. */
	override layer = LAYER.PLAYER;
	/** Drawn after the shots. */
	override zIndex = 2;
	/** The craft sprites; frames 0 to 2 are the glider banking left, level, right. */
	override animSheet = craftSheet;
	/** World units per sprite pixel: the glider is 32 pixels wide on the map. */
	override scale = 1;
	/**
	 * A dynamic point light that travels over the landscape like a searchlight.
	 * `z: 0` puts it at the height of the playfield.
	 */
	override light = { r: 0.3, g: 0.45, b: 0.6, radius: 300, z: 0 };

	/**
	 * Seconds of invulnerability left (after a respawn or a bomb); the glider blinks.
	 *
	 * @default 0
	 */
	invuln = 0;
	/**
	 * Seconds until the glider reappears after a hit; 0 while it is flying.
	 *
	 * @default 0
	 */
	respawn = 0;
	/**
	 * True while Shift is held: focus mode.
	 *
	 * @default false
	 */
	focus = false;
	/**
	 * Seconds until the next volley may be fired.
	 *
	 * @default 0
	 */
	private cooldown = 0;
	/**
	 * Smoothed horizontal steering from -1 to 1; picks the banking frame.
	 *
	 * @default 0
	 */
	private lean = 0;

	/** True while the glider is on the field (not waiting for a respawn). */
	get alive(): boolean {
		return this.respawn <= 0;
	}

	/**
	 * Starts with 2 seconds of invulnerability.
	 *
	 * @override
	 *
	 * @param x - Horizontal field position, in pixels.
	 * @param y - Vertical field position, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.invuln = 2;
	}

	/**
	 * Steers with the keys, fires, counts down the timers and publishes the position
	 * of the hitbox for the bullets (`game.px`, `game.py`, `game.vulnerable`).
	 *
	 * @override
	 */
	override update(): void {
		const g = game, dt = g.dt, k = g.keys, quad = this.tile!.quad;
		if (this.respawn > 0) {
			// Destroyed: come back after the pause, if there is a life left
			if ((this.respawn -= dt) <= 0 && g.lives > 0) { this.revive(); }
			else { this.respawn = Math.max(this.respawn, 0.01); }
		}
		const playing = this.alive && g.state === 'play';
		if (playing) {
			const dx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
			const dy = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
			this.focus = k.SHIFT.isDown;
			// Diagonals are not faster: scale the step by 1 / sqrt(2)
			const step = SPEED[this.focus ? 1 : 0] * dt * (dx && dy ? Math.SQRT1_2 : 1);
			this.fx = limit(this.fx + dx * step, -HALF_W + 12, HALF_W - 12);
			this.fy = limit(this.fy + dy * step, 16, FIELD_H - 14);
			this.lean += (dx - this.lean) * Math.min(1, dt * 12);
			this.setFrame(CRAFT.PLAYER + (this.lean < -0.4 ? 0 : this.lean > 0.4 ? 2 : 1));

			this.cooldown -= dt;
			if ((k.Z.isDown || k.SPACE.isDown) && this.cooldown <= 0) {
				this.cooldown = FIRE_RATE;
				this.shoot();
			}
		}
		this.invuln = Math.max(0, this.invuln - dt);
		// Blink while invulnerable; hidden while destroyed
		quad.setAlpha(!this.alive ? 0 : this.invuln > 0 && Math.sin(this.invuln * 40) > 0 ? 0.3 : 1);

		g.px = this.fx;
		g.py = this.fy;
		g.vulnerable = playing && this.invuln <= 0;
		this.place();
	}

	/**
	 * Fires one volley according to the shot level of the scene (1 to 4): one bolt,
	 * two bolts, two bolts plus two side shots, three bolts plus two side shots. The
	 * side shots spread wide, in focus mode they fly almost straight ahead.
	 */
	private shoot(): void {
		const level = game.shotLevel, world = game.world;
		// The offsets of the main bolts from the middle of the glider, in pixels
		const bolts = level === 1 ? [0] : level < 4 ? [-7, 7] : [-10, 0, 10];
		for (const dx of bolts) {
			world.spawnEntity(Shot, this.fx + dx, this.fy - 14).launch(-Math.PI / 2, SMALL.SHOT);
		}
		if (level >= 3) {
			const spread = this.focus ? 0.05 : 0.24;
			world.spawnEntity(Shot, this.fx - 13, this.fy - 6).launch(-Math.PI / 2 - spread, SMALL.SIDE_SHOT);
			world.spawnEntity(Shot, this.fx + 13, this.fy - 6).launch(-Math.PI / 2 + spread, SMALL.SIDE_SHOT);
		}
		game.sfx('mg');
	}

	/** Takes the glider off the field for a second; called by the scene after a hit. */
	destroy(): void {
		this.respawn = 1;
	}

	/**
	 * Puts the glider back at the start position with 3 seconds of invulnerability and
	 * removes the bullets around it.
	 */
	private revive(): void {
		this.respawn = 0;
		this.invuln = 3;
		this.fx = START[0];
		this.fy = START[1];
		clearBullets(this.fx, this.fy, 150);
	}
}

/**
 * @classdesc
 * The dot that marks the player's hitbox in focus mode. A separate entity on the
 * frontmost layer, so that no bullet ever hides it.
 */
export class HitDot extends FieldEntity {
	/** A point: takes no part in the entity checks. */
	override size = { x: 0, y: 0 };
	/** In front of the bullets. */
	override layer = LAYER.FX;
	/** Drawn last. */
	override zIndex = 5;
	/** The sheet of small sprites. */
	override animSheet = smallSheet;

	/**
	 * Picks the dot sprite and makes it 9 pixels wide on the map: its white middle is
	 * as large as the real hitbox.
	 *
	 * @override
	 *
	 * @param x - Horizontal field position, in pixels.
	 * @param y - Vertical field position, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.setFrame(SMALL.DOT);
		this.tile!.quad.setSize(9, 9);
	}

	/**
	 * Follows the player.
	 *
	 * @override
	 */
	override update(): void {
		this.fx = game.player.fx;
		this.fy = game.player.fy;
		this.place();
	}

	/**
	 * Draws the dot only in focus mode.
	 *
	 * @override
	 *
	 * @param renderer - The Renderer of the plugin.
	 */
	override draw(renderer: Renderer): void {
		if (game.player.focus && game.player.alive) { super.draw(renderer); }
	}
}

/**
 * @classdesc
 * A shot of the player. Unlike the enemy bullets it uses the entity checks of the
 * plugin: it has a collision box and `checkAgainst` group B, the enemies, so the
 * plugin calls `check()` when the boxes overlap. That is the comfortable way, and
 * with a few dozen shots against a few enemies its spatial hash costs nothing.
 * Pooled.
 */
export class Shot extends FieldEntity {
	/** The collision box; long, so a fast shot can not skip a small enemy. */
	override size = { x: 10, y: 26 };
	/** Drawn above the enemies. */
	override layer = LAYER.SHOT;
	/** Drawn after the enemies. */
	override zIndex = 1;
	/** The sheet of small sprites. */
	override animSheet = smallSheet;
	/** `check()` is called while the shot overlaps an entity of group B (an enemy). */
	override checkAgainst = Entity.TYPE.B;
	/**
	 * Horizontal speed, in pixels per second.
	 *
	 * @default 0
	 */
	private vx = 0;
	/**
	 * Vertical speed, in pixels per second; negative flies up the screen.
	 *
	 * @default 0
	 */
	private vy = 0;

	/**
	 * Sets up a new or reused shot. Call it right after `spawnEntity()`.
	 *
	 * @param angle - Flight direction in radians; -PI / 2 is straight up the screen.
	 * @param frame - `SMALL.SHOT` or `SMALL.SIDE_SHOT`.
	 */
	launch(angle: number, frame: number): void {
		this.vx = Math.cos(angle) * 640;
		this.vy = Math.sin(angle) * 640;
		this.setFrame(frame);
		const quad = this.tile!.quad;
		quad.setSize(14, 24);
		quad.setAlpha(0.85);
		// The sprite points up; turn it in its plane to the flight direction
		quad.rotation[2] = -angle - Math.PI / 2;
	}

	/**
	 * Flies straight on and is removed beyond the top edge of the field.
	 *
	 * @override
	 */
	override update(): void {
		this.fx += this.vx * game.dt;
		this.fy += this.vy * game.dt;
		if (this.fy < -20) {
			this.kill();
			return;
		}
		this.place();
	}

	/**
	 * Called by the plugin while the shot overlaps an enemy: deals 1 damage, leaves a
	 * spark and removes the shot.
	 *
	 * @override
	 *
	 * @param other - The enemy that was hit.
	 */
	override check(other: Entity): void {
		(other as Foe).receiveDamage(1);
		this.world.spawnEntity(Spark, this.fx, this.fy - 8).launch(SMALL.SPARK, 0, -80, 0.15, 10);
		this.kill();
	}
}
enableEntityPool(Shot);
