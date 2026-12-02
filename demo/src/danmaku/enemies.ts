import { Entity, type EntitySettings } from 'phaser-diorama';
import { CRAFT } from './assets';
import { aim, COLOR, fan, fire, ring, SHAPE, spiral } from './bullets';
import { dropItems, explode } from './effects';
import { craftSheet } from './player';
import { createRng, FIELD_H, FieldEntity, game, HALF_W, Routine, type Script } from './shared';

/** The normal tint of a sprite: none. */
const WHITE = { r: 1, g: 1, b: 1 };
/** The tint of an enemy that has just been hit. */
const HURT = { r: 1, g: 0.35, b: 0.3 };

/**
 * @classdesc
 * Base of all enemies. An enemy is described by three things a subclass overrides:
 * `move()` (where it flies), `script()` (a timeline of what it fires, see Routine)
 * and a few numbers (health, score, drops).
 *
 * Enemies are of group B, the group the player's shots check against: the plugin
 * finds the hits and the shot calls `receiveDamage()`. Touching the player is tested
 * by hand with a circle test, like the bullets do.
 */
export class Foe extends FieldEntity {
	/** Group B: what the player's shots check against. */
	override type = Entity.TYPE.B;
	/** The craft sprites. */
	override animSheet = craftSheet;
	/** World units per sprite pixel. */
	override scale = 1;
	/**
	 * Points for shooting the enemy down.
	 *
	 * @default 100
	 */
	score = 100;
	/** Items dropped when shot down: [power items, point items]. */
	drops: [number, number] = [0, 1];
	/**
	 * First of the two frames of the enemy on its sheet.
	 *
	 * @default 0
	 */
	frame = 0;
	/**
	 * Seconds since the enemy was spawned.
	 *
	 * @default 0
	 */
	age = 0;
	/**
	 * The point the enemy glides to in `glide()`: horizontal field position.
	 *
	 * @default 0
	 */
	tx = 0;
	/**
	 * The point the enemy glides to in `glide()`: vertical field position.
	 *
	 * @default 0
	 */
	ty = 0;
	/**
	 * Seconds left of the red blink after a hit.
	 *
	 * @default 0
	 */
	private flash = 0;
	/**
	 * True once the enemy has been inside the field; from then on it may leave it.
	 *
	 * @default false
	 */
	private entered = false;
	/** The running scripts of the enemy. */
	private routines: Routine[] = [];
	/**
	 * The enemy's own random numbers. Seeded from a counter of the scene, so every
	 * enemy behaves the same in every run, no matter what the others do.
	 */
	rnd: () => number = Math.random;

	/**
	 * Seeds the random numbers and starts the script of the enemy.
	 *
	 * @override
	 *
	 * @param x - Horizontal field position, in pixels.
	 * @param y - Vertical field position, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// Without a destination in the settings the enemy stays where it was spawned
		if (!settings || !('tx' in settings)) {
			this.tx = x;
			this.ty = y;
		}
		this.rnd = createRng(game.nextSeed());
		this.run(this.script());
	}

	/**
	 * The timeline of the enemy: fire bullets, `yield` the seconds to wait. Does
	 * nothing by default.
	 *
	 * @returns The script.
	 */
	*script(): Script {}

	/**
	 * Starts a script that runs alongside the others of this enemy.
	 *
	 * @param script - A running generator.
	 */
	run(script: Script): void {
		this.routines.push(new Routine(script));
	}

	/** Stops all scripts of the enemy. */
	stop(): void {
		this.routines.length = 0;
	}

	/**
	 * Moves the enemy for this frame. Does nothing by default.
	 *
	 * @param _dt - Frame time in seconds.
	 */
	move(_dt: number): void {}

	/**
	 * Eases the enemy towards (`tx`, `ty`): fast when far away, slower on arrival.
	 *
	 * @param dt - Frame time in seconds.
	 * @param rate - Optional. Fraction of the distance covered per second. Default 2.
	 */
	glide(dt: number, rate = 2): void {
		const k = Math.min(1, dt * rate);
		this.fx += (this.tx - this.fx) * k;
		this.fy += (this.ty - this.fy) * k;
	}

	/**
	 * Moves the enemy, runs its scripts, animates it and tests it against the player.
	 * An enemy that has left the field again is removed without a score.
	 *
	 * @override
	 */
	override update(): void {
		const g = game, dt = g.dt;
		this.age += dt;
		this.move(dt);
		// Scripts spawn bullets at the new position. The list may change while it runs
		for (let i = 0; i < this.routines.length; i++) { this.routines[i].step(dt); }
		if (this._killed) { return; }

		const inside = Math.abs(this.fx) < HALF_W + 30 && this.fy > -30 && this.fy < FIELD_H + 30;
		if (inside) { this.entered = true; }
		else if (this.entered) {
			this.kill();
			return;
		}

		// Two frames, 0.15 seconds each
		this.setFrame(this.frame + (Math.floor(this.age / 0.15) & 1));
		if (this.flash > 0 && (this.flash -= dt) <= 0) { this.tile!.quad.setColor(WHITE); }

		// Ramming: a circle test against the player's hitbox
		const reach = this.radius + g.player.radius;
		if (g.vulnerable && (this.fx - g.px) ** 2 + (this.fy - g.py) ** 2 < reach * reach) { g.playerHit(); }
		this.place();
	}

	/**
	 * Takes damage from a shot or a bomb: blinks red for a moment (a tint of the quad;
	 * tints can only darken, their components are clamped to 1) and is shot down when
	 * no health is left. Enemies above the top edge of the field can not be hit yet.
	 *
	 * @override
	 *
	 * @param amount - The damage, in health points.
	 */
	override receiveDamage(amount: number): void {
		if (this.fy < 0 || this._killed) { return; }
		this.flash = 0.05;
		this.tile!.quad.setColor(HURT);
		this.health -= amount;
		game.addScore(10);
		if (this.health <= 0) { this.shotDown(); }
	}

	/** Explodes, drops the items, scores and removes the enemy. */
	shotDown(): void {
		explode(this.fx, this.fy, this.radius * 3.5);
		dropItems(this.fx, this.fy, this.drops[0], this.drops[1]);
		game.addScore(this.score);
		game.sfx('pop');
		this.kill();
	}
}

/**
 * @classdesc
 * Wave type 1: small, weak, comes down the screen in a gentle weave and fires single
 * aimed orbs now and then.
 */
export class Mote extends Foe {
	/** The collision box for the player's shots. */
	override size = { x: 22, y: 22 };
	/** Radius for ramming the player. */
	override radius = 9;
	/** Two shots. */
	override health = 2;
	/** The mote frames. */
	override frame = CRAFT.MOTE;
	/**
	 * Phase of the weave in radians; set by the stage so a line of motes snakes.
	 *
	 * @default 0
	 */
	phase = 0;

	/**
	 * Sinks at 62 pixels per second and swings 36 pixels to either side.
	 *
	 * @override
	 *
	 * @param dt - Frame time in seconds.
	 */
	override move(dt: number): void {
		this.fy += 62 * dt;
		this.fx = this.tx + Math.sin(this.age * 1.8 + this.phase) * 36;
	}

	/**
	 * One aimed orb every 2.6 seconds, as long as the mote is in the upper 60% of the
	 * field: nothing is fired point-blank from below.
	 *
	 * @override
	 *
	 * @returns The script.
	 */
	override *script(): Script {
		yield 0.9 + this.rnd() * 1.2;
		for (;;) {
			if (this.fy < FIELD_H * 0.6) { fire(this.fx, this.fy, aim(this.fx, this.fy), 105, SHAPE.ORB, COLOR.RED); }
			yield 2.6;
		}
	}
}

/**
 * @classdesc
 * Wave type 2: glides to a place in the upper field, fires three aimed fans of
 * shards and leaves again. Drops power items.
 */
export class Lantern extends Foe {
	/** The collision box for the player's shots. */
	override size = { x: 28, y: 28 };
	/** Radius for ramming the player. */
	override radius = 12;
	/** Ten shots. */
	override health = 10;
	/** Points for shooting it down. */
	override score = 300;
	/** Two power items, one point item. */
	override drops: [number, number] = [2, 1];
	/** The lantern frames. */
	override frame = CRAFT.LANTERN;

	/**
	 * Glides to (`tx`, `ty`), which the script changes.
	 *
	 * @override
	 *
	 * @param dt - Frame time in seconds.
	 */
	override move(dt: number): void {
		this.glide(dt);
	}

	/**
	 * Arrive, three fans of 3 shards with the middle one aimed at the player, leave
	 * through the top.
	 *
	 * @override
	 *
	 * @returns The script.
	 */
	override *script(): Script {
		yield 1.4;
		for (let i = 0; i < 3; i++) {
			fan(this.fx, this.fy, 3, 0.3, aim(this.fx, this.fy), 120, SHAPE.SHARD, COLOR.BLUE);
			game.sfx('shoot');
			yield 1.3;
		}
		this.ty = -80;
	}
}

/**
 * @classdesc
 * Wave type 3: crosses the top of the field sideways and drops pellets that fall
 * straight down: a moving rain with gaps between the drops.
 */
export class Skimmer extends Foe {
	/** The collision box for the player's shots. */
	override size = { x: 30, y: 18 };
	/** Radius for ramming the player. */
	override radius = 9;
	/** Four shots. */
	override health = 4;
	/** Points for shooting it down. */
	override score = 150;
	/** The skimmer frames. */
	override frame = CRAFT.SKIMMER;
	/**
	 * Flight direction: 1 = to the right, -1 = to the left. Set by the stage.
	 *
	 * @default 1
	 */
	dir = 1;

	/**
	 * Flies sideways at 95 pixels per second, bobbing a little.
	 *
	 * @override
	 *
	 * @param dt - Frame time in seconds.
	 */
	override move(dt: number): void {
		this.fx += this.dir * 95 * dt;
		this.fy = this.ty + Math.sin(this.age * 3) * 10;
	}

	/**
	 * A pellet every 0.55 seconds. It starts slowly and speeds up, which stretches
	 * the rain apart on its way down.
	 *
	 * @override
	 *
	 * @returns The script.
	 */
	override *script(): Script {
		yield this.rnd() * 0.5;
		for (;;) {
			if (Math.abs(this.fx) < HALF_W) {
				fire(this.fx, this.fy, Math.PI / 2, 40, SHAPE.PELLET, COLOR.YELLOW, { accel: 60, cap: 110 });
			}
			yield 0.55;
		}
	}
}

/**
 * @classdesc
 * Wave type 4: lobs slow bubbles that burst into a ring of pellets after a moment.
 * Shows the delayed callback of a bullet (`Mods.then`).
 */
export class Seeder extends Foe {
	/** The collision box for the player's shots. */
	override size = { x: 30, y: 30 };
	/** Radius for ramming the player. */
	override radius = 13;
	/** Fourteen shots. */
	override health = 14;
	/** Points for shooting it down. */
	override score = 400;
	/** Two power items, two point items. */
	override drops: [number, number] = [2, 2];
	/** The seeder frames. */
	override frame = CRAFT.SEEDER;

	/**
	 * Glides to (`tx`, `ty`), which the script changes.
	 *
	 * @override
	 *
	 * @param dt - Frame time in seconds.
	 */
	override move(dt: number): void {
		this.glide(dt);
	}

	/**
	 * Three bubbles, thrown roughly towards the player. Each one slows down and, 1.3
	 * seconds later, is replaced by a ring of 8 pellets.
	 *
	 * @override
	 *
	 * @returns The script.
	 */
	override *script(): Script {
		yield 1.5;
		for (let i = 0; i < 3; i++) {
			const angle = aim(this.fx, this.fy) + (this.rnd() - 0.5) * 0.7;
			// The ring is turned by a random angle that is drawn now, not at burst time
			const turn = this.rnd() * Math.PI;
			fire(this.fx, this.fy, angle, 130, SHAPE.BUBBLE, COLOR.YELLOW, {
				accel: -70, cap: 40, after: 1.3,
				then: b => {
					ring(b.fx, b.fy, 8, 80, SHAPE.PELLET, COLOR.YELLOW, turn);
					b.kill();
				}
			});
			game.sfx('shoot');
			yield 2;
		}
		this.ty = -80;
	}
}

/**
 * @classdesc
 * Wave type 5: sinks slowly down the screen and turns out a two-armed spiral of
 * shards all the while.
 */
export class Coil extends Foe {
	/** The collision box for the player's shots. */
	override size = { x: 28, y: 28 };
	/** Radius for ramming the player. */
	override radius = 12;
	/** Eighteen shots. */
	override health = 18;
	/** Points for shooting it down. */
	override score = 500;
	/** Three power items, three point items. */
	override drops: [number, number] = [3, 3];
	/** The coil frames. */
	override frame = CRAFT.COIL;
	/**
	 * Direction the spiral turns in: 1 or -1. Set by the stage.
	 *
	 * @default 1
	 */
	dir = 1;

	/**
	 * Sinks at 30 pixels per second.
	 *
	 * @override
	 *
	 * @param dt - Frame time in seconds.
	 */
	override move(dt: number): void {
		this.fy += 30 * dt;
	}

	/**
	 * Two arms, one volley every 0.2 seconds, turned by 0.37 radians each time.
	 *
	 * @override
	 *
	 * @returns The script.
	 */
	override *script(): Script {
		yield 1;
		yield* spiral(this, 2, 70, 0.2, 0.37 * this.dir, 95, SHAPE.SHARD, COLOR.VIOLET, this.rnd() * 6);
	}
}
