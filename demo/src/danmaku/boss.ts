import { AnimationSheet, type EntitySettings } from 'phaser-diorama';
import { aim, clearBullets, COLOR, curtain, fan, fire, ring, SHAPE, spiral, stream } from './bullets';
import { dropItems, explode } from './effects';
import { Foe } from './enemies';
import { FIELD_H, game, HALF_W, type Script } from './shared';

/** The sheet with midboss (frames 0, 1) and boss (frames 2, 3), in cells of 64 pixels. */
const bossSheet = new AnimationSheet('danmaku-boss', 64, 64);

/** One phase of a boss fight. */
export interface Phase {
	/** Name of the pattern, shown in the HUD. */
	name: string;
	/** Health the boss has in this phase. */
	health: number;
	/** Time limit in seconds; when it runs out the phase ends without a bonus. */
	time: number;
	/** The pattern: one or more scripts that run side by side until the phase ends. */
	scripts: ((boss: Boss) => Script)[];
}

/** Describes a boss; passed to the Boss entity as the `def` setting. */
export interface BossDef {
	/** Name shown in the HUD. */
	name: string;
	/** First of its two frames on the boss sheet. */
	frame: number;
	/** Edge length of the sprite, in pixels on the map. */
	size: number;
	/** True for the boss of the stage: the game is won when it is down. */
	final: boolean;
	/** Color of its dynamic point light: r, g, b. */
	glow: [number, number, number];
	/** The phases, fought one after the other. */
	phases: Phase[];
}

// ---------------------------------------------------------------------------
// The patterns. Each is a script: fire, then `yield` the seconds to wait. They show
// every emitter of bullets.ts.

/**
 * Midboss: three rings of orbs, each turned a bit further so their gaps do not line
 * up, then four quick fans in one fixed direction - three streams to sidestep once.
 *
 * @param b - The boss.
 *
 * @returns The script.
 */
function* ironHalo(b: Boss): Script {
	let turn = 0;
	for (;;) {
		for (let i = 0; i < 3; i++) {
			ring(b.fx, b.fy, 14, 85, SHAPE.ORB, COLOR.RED, (turn += 0.22));
			yield 0.6;
		}
		b.tx = (b.rnd() - 0.5) * 240;
		b.ty = 80 + b.rnd() * 50;
		yield 0.9;
		const angle = aim(b.fx, b.fy);
		for (let i = 0; i < 4; i++) {
			fan(b.fx, b.fy, 3, 0.36, angle, 150, SHAPE.SHARD, COLOR.YELLOW);
			yield 0.16;
		}
		yield 0.9;
	}
}

/**
 * Boss, phase 1: rings of shards that turn step by step, a slow ring of orbs in
 * between, and after every third ring a fast aimed stream while the boss moves on.
 *
 * @param b - The boss.
 *
 * @returns The script.
 */
function* galeRings(b: Boss): Script {
	let turn = 0;
	for (let n = 0; ; n++) {
		ring(b.fx, b.fy, 22, 78, SHAPE.SHARD, COLOR.BLUE, (turn += 0.13));
		if (n % 2) { ring(b.fx, b.fy, 14, 50, SHAPE.ORB, COLOR.VIOLET, -turn); }
		if (n % 3 === 2) {
			yield* stream(b, 5, 0.09, aim(b.fx, b.fy), 175, SHAPE.ORB, COLOR.RED);
			b.tx = (b.rnd() - 0.5) * 260;
		}
		yield 0.7;
	}
}

/**
 * Boss, phase 2, first script: curtains of pellets fall from the top edge. Their
 * gap wanders by at most 60 pixels from one row to the next, so it can be followed.
 *
 * @param b - The boss.
 *
 * @returns The script.
 */
function* rain(b: Boss): Script {
	let gap = 0;
	for (;;) {
		gap = Math.max(-150, Math.min(150, gap + (b.rnd() - 0.5) * 120));
		curtain(20, gap, 90, 70, SHAPE.PELLET, COLOR.BLUE);
		yield 0.6;
	}
}

/**
 * Boss, phase 2, second script: slow orbs cross the field from alternating sides,
 * at right angles to the rain, and the boss lobs bubbles down both diagonals.
 *
 * @param b - The boss.
 *
 * @returns The script.
 */
function* lattice(b: Boss): Script {
	yield 2;
	for (let side = 1; ; side = -side) {
		const top = 120 + b.rnd() * 60;
		// From the left edge flying right (angle 0), or from the right edge flying left
		for (let i = 0; i < 4; i++) {
			fire(-side * (HALF_W + 10), top + i * 95, side > 0 ? 0 : Math.PI, 58, SHAPE.ORB, COLOR.YELLOW);
		}
		yield 1.3;
		fan(b.fx, b.fy, 2, 0.3, Math.PI / 2 + side * 0.8, 66, SHAPE.BUBBLE, COLOR.RED);
		yield 1.3;
	}
}

/**
 * Boss, phase 3, third script (the two spirals are started directly with
 * `spiral()`): bubbles that burst into rings, and rings of orbs that stop, wait and
 * then fly at the player - bullets that change after a delay.
 *
 * @param b - The boss.
 *
 * @returns The script.
 */
function* stormSeeds(b: Boss): Script {
	yield 2;
	for (;;) {
		for (const side of [-0.5, 0.5]) {
			const turn = b.rnd() * Math.PI;
			fire(b.fx, b.fy, aim(b.fx, b.fy) + side, 120, SHAPE.BUBBLE, COLOR.YELLOW, {
				accel: -60, cap: 40, after: 1.4,
				then: seed => {
					ring(seed.fx, seed.fy, 10, 72, SHAPE.PELLET, COLOR.YELLOW, turn);
					seed.kill();
				}
			});
		}
		yield 2.2;
		// Brake to a halt within a second; 1.5 seconds after the shot each orb picks
		// its own way to the player
		ring(b.fx, b.fy, 10, 130, SHAPE.ORB, COLOR.BLUE, b.rnd() * 6, {
			accel: -130, cap: 0, after: 1.5,
			then: orb => orb.setVelocity(aim(orb.fx, orb.fy), 105 * game.speedScale)
		});
		yield 2.2;
	}
}

/** The midboss: one phase. If its time runs out, it flies away. */
export const WARDEN: BossDef = {
	name: 'WARDEN', frame: 0, size: 76, final: false, glow: [0.9, 0.4, 0.2],
	phases: [{ name: 'Iron Halo', health: 260, time: 30, scripts: [ironHalo] }]
};

/** The boss of the stage: three phases, each with its own pattern set. */
export const STORM_HEART: BossDef = {
	name: 'STORM HEART', frame: 2, size: 104, final: true, glow: [0.4, 0.5, 1],
	phases: [
		{ name: 'Gale Rings', health: 500, time: 40, scripts: [galeRings] },
		{ name: 'Rain Lattice', health: 560, time: 45, scripts: [rain, lattice] },
		{
			name: 'Eye of the Storm', health: 640, time: 50, scripts: [
				b => spiral(b, 5, 9999, 0.12, 0.17, 84, SHAPE.SHARD, COLOR.VIOLET),
				b => spiral(b, 4, 9999, 0.2, -0.23, 54, SHAPE.ORB, COLOR.RED),
				stormSeeds
			]
		}
	]
};

/**
 * @classdesc
 * A boss or midboss: an enemy whose fight is split into phases (see BossDef). Each
 * phase has its own health, time limit and scripts. When a phase ends, all bullets
 * are cleared; if the boss was shot down in time, there is a bonus and a shower of
 * items as well.
 *
 * The HUD reads `def`, `phase`, `health`, `maxHealth` and `timeLeft` for the boss
 * bar. The boss carries a large dynamic point light in the color of its `def.glow`.
 */
export class Boss extends Foe {
	/** The boss sprites. */
	override animSheet = bossSheet;
	/** Points for every hit are enough; phases pay bonuses instead. */
	override score = 0;
	/** The description of this boss; passed in the spawn settings. */
	def!: BossDef;
	/** A dynamic point light at the height of the playfield, see `init()`. */
	override light = { r: 0, g: 0, b: 0, radius: 420, z: 0 };
	/**
	 * Index of the current phase in `def.phases`.
	 *
	 * @default 0
	 */
	phase = 0;
	/**
	 * Health at the start of the current phase.
	 *
	 * @default 1
	 */
	maxHealth = 1;
	/**
	 * Seconds left of the current phase.
	 *
	 * @default 0
	 */
	timeLeft = 0;
	/**
	 * What the boss is doing: `arrive` (flying in), `fight`, `pause` (between phases)
	 * or `leave` (flying off or exploding). It can only be damaged in `fight`.
	 *
	 * @default 'arrive'
	 */
	mode: 'arrive' | 'fight' | 'pause' | 'leave' = 'arrive';
	/**
	 * Seconds left of the current `arrive` or `pause`.
	 *
	 * @default 2.2
	 */
	private pause = 2.2;

	/**
	 * Sizes the sprite and the collision box from `def` and sends the boss to its
	 * place in the upper field.
	 *
	 * @override
	 *
	 * @param x - Horizontal field position, in pixels.
	 * @param y - Vertical field position, in pixels.
	 * @param settings - Must contain `def`, a BossDef.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		const size = this.def.size;
		this.tile!.quad.setSize(size, size);
		this.size = { x: size * 0.7, y: size * 0.6 };
		this.radius = size * 0.3;
		this.frame = this.def.frame;
		this.tx = 0;
		this.ty = 96;
		game.boss = this;
	}

	/**
	 * Glides towards (`tx`, `ty`), counts down the phase timer and lets the light
	 * flicker.
	 *
	 * @override
	 *
	 * @param dt - Frame time in seconds.
	 */
	override move(dt: number): void {
		this.glide(dt, 1.4);
		const [r, g, b] = this.def.glow, k = this.mode === 'leave' ? 0 : 0.85 + Math.sin(this.age * 9) * 0.15;
		this.light.r = r * k; this.light.g = g * k; this.light.b = b * k;

		if (this.mode === 'fight') {
			if ((this.timeLeft -= dt) <= 0) { this.endPhase(false); }
		}
		else if (this.mode !== 'leave' && (this.pause -= dt) <= 0) {
			this.startPhase();
		}
	}

	/** Starts the phase `phase`: full health, full time, its scripts. */
	private startPhase(): void {
		const phase = this.def.phases[this.phase];
		this.mode = 'fight';
		this.health = this.maxHealth = phase.health;
		this.timeLeft = phase.time;
		for (const script of phase.scripts) { this.run(script(this)); }
		game.announce(phase.name, 1.6);
	}

	/**
	 * Ends the current phase: stops its scripts and clears every bullet on the field.
	 * A phase that was beaten in time pays a bonus and drops items. Then comes the
	 * next phase or the end of the boss: a midboss whose time ran out flies away,
	 * every other boss explodes.
	 *
	 * @param beaten - True if the health ran out, false if the time did.
	 */
	private endPhase(beaten: boolean): void {
		this.stop();
		// Every cleared bullet is worth a few points
		game.addScore(clearBullets(0, FIELD_H / 2, 2000) * 20);
		if (beaten) {
			// More for later phases and for every second left on the clock
			const bonus = (this.phase + 1) * 3000 + Math.ceil(this.timeLeft) * 100;
			game.addScore(bonus);
			game.announce(`${this.def.phases[this.phase].name} cleared!  +${bonus}`, 2);
			dropItems(this.fx, this.fy, 2, 6);
			explode(this.fx, this.fy, this.def.size * 0.8);
			game.world.flash(0xffffff, 0.4, 0.8);
			game.sfx('boom');
		}

		if (++this.phase < this.def.phases.length) {
			this.mode = 'pause';
			this.pause = 1.8;
			this.tx = 0;
			this.ty = 96;
		}
		else if (beaten || this.def.final) {
			// Down: a cluster of explosions and a long flash of the whole world
			this.mode = 'leave';
			for (let i = 0; i < 6; i++) {
				explode(this.fx + (Math.random() - 0.5) * 90, this.fy + (Math.random() - 0.5) * 70, 50 + Math.random() * 60);
			}
			game.world.flash(0xcfe0ff, 1.2, 2);
			game.sfx('boom');
			game.bossDown(this.def);
			this.kill();
		}
		else {
			// Out of time: the Foe update removes the boss once it has left the field
			this.mode = 'leave';
			this.ty = -160;
		}
	}

	/**
	 * Takes damage only while fighting.
	 *
	 * @override
	 *
	 * @param amount - The damage, in health points.
	 */
	override receiveDamage(amount: number): void {
		if (this.mode === 'fight') { super.receiveDamage(amount); }
	}

	/**
	 * Out of health: instead of being removed like other enemies, the boss ends its
	 * phase.
	 *
	 * @override
	 */
	override shotDown(): void {
		this.endPhase(true);
	}

	/**
	 * Removes the boss and tells the scene that there is none any more.
	 *
	 * @override
	 */
	override kill(): void {
		if (game.boss === this) { game.boss = null; }
		super.kill();
	}
}
