import { Boss, STORM_HEART, WARDEN } from './boss';
import { Coil, type Foe, Lantern, Mote, Seeder, Skimmer } from './enemies';
import { game, HALF_W, type Script } from './shared';

// The stage as a timeline: a script (see Routine in shared.ts) that spawns enemies
// and yields the seconds to wait before the next event. Reading it from top to
// bottom tells the whole stage: a gentle first minute, the midboss, a denser second
// half and the boss.

/**
 * Spawns an enemy.
 *
 * @param type - The enemy class.
 * @param x - Horizontal field position, in pixels.
 * @param y - Vertical field position, in pixels; negative is above the field.
 * @param settings - Optional. Properties to copy onto the enemy.
 */
function spawn(type: new (...args: never[]) => Foe, x: number, y: number, settings?: Record<string, unknown>): void {
	game.world.spawnEntity(type as never, x, y, settings);
}

/**
 * A line of motes that come down one after the other and weave like a snake.
 *
 * @param x - Horizontal field position of the line, in pixels.
 * @param count - Number of motes.
 *
 * @returns The script; it takes `count * 0.5` seconds.
 */
function* moteLine(x: number, count: number): Script {
	for (let i = 0; i < count; i++) {
		spawn(Mote, x, -20, { phase: i * 0.6 });
		yield 0.5;
	}
}

/**
 * A V formation of motes, all at once.
 *
 * @param count - Number of motes; odd, so one leads.
 */
function moteWedge(count: number): void {
	for (let i = 0; i < count; i++) {
		const k = i - (count - 1) / 2;
		spawn(Mote, k * 48, -20 - Math.abs(k) * 22, { phase: 0 });
	}
}

/**
 * Lanterns that glide in from above to a row in the upper field.
 *
 * @param xs - Their horizontal field positions, in pixels.
 * @param y - Optional. Vertical field position of the row. Default 110.
 */
function lanterns(xs: number[], y = 110): void {
	for (const x of xs) { spawn(Lantern, x, -40, { tx: x, ty: y }); }
}

/**
 * Seeders that glide in from above to a row in the upper field.
 *
 * @param xs - Their horizontal field positions, in pixels.
 */
function seeders(xs: number[]): void {
	for (const x of xs) { spawn(Seeder, x, -40, { tx: x, ty: 90 }); }
}

/**
 * Skimmers that cross the field one behind the other.
 *
 * @param dir - 1 = from the left edge to the right, -1 = the other way.
 * @param y - Vertical field position of their path, in pixels.
 * @param count - Number of skimmers.
 */
function skimmers(dir: number, y: number, count: number): void {
	for (let i = 0; i < count; i++) {
		spawn(Skimmer, -dir * (HALF_W + 25 + i * 75), y, { dir });
	}
}

/**
 * Spawns a boss and waits until it is gone (shot down, or flown away).
 *
 * @param def - The boss to spawn.
 *
 * @returns The script.
 */
function* bossFight(def: typeof WARDEN): Script {
	game.announce('WARNING', 2.5);
	game.sfx('thunder');
	yield 3;
	game.world.spawnEntity(Boss, 0, -80, { def });
	while (game.boss) { yield 0.25; }
	yield 2;
}

/**
 * The timeline of the stage. The scene steps it once per frame.
 *
 * @returns The script. It ends when the boss is gone.
 */
export function* stage(): Script {
	yield 3;

	// --- The first minute: one new enemy type at a time, lots of room
	yield* moteLine(-110, 5);
	yield 3;
	yield* moteLine(110, 5);
	yield 3.5;
	yield* moteLine(-150, 4);
	yield* moteLine(150, 4);
	yield 3;
	lanterns([0]);
	yield 6;
	lanterns([-110, 110]);
	yield* moteLine(0, 5);
	yield 5;
	skimmers(1, 60, 3);
	yield 5;
	skimmers(-1, 95, 3);
	yield 6;
	lanterns([-140, 140], 130);
	skimmers(1, 55, 2);
	yield 7;
	moteWedge(7);
	yield 6;
	lanterns([-130, 0, 130]);
	yield 8;
	skimmers(1, 60, 3);
	skimmers(-1, 100, 3);
	yield* moteLine(0, 4);
	yield 6;

	// --- Midboss
	yield* bossFight(WARDEN);

	// --- The second half: bullets that split, spirals, mixed waves
	seeders([0]);
	yield 7;
	seeders([-120, 120]);
	yield* moteLine(0, 5);
	yield 6;
	spawn(Coil, -100, -20, { dir: 1 });
	yield 5;
	spawn(Coil, 100, -20, { dir: -1 });
	skimmers(1, 60, 3);
	yield 9;
	lanterns([-130, 130]);
	seeders([0]);
	yield 8;
	spawn(Coil, -140, -20, { dir: 1 });
	spawn(Coil, 140, -20, { dir: -1 });
	moteWedge(5);
	yield 10;
	seeders([-110, 110]);
	skimmers(1, 55, 3);
	skimmers(-1, 100, 3);
	yield 8;
	yield* moteLine(-140, 5);
	yield* moteLine(140, 5);
	lanterns([0]);
	yield 7;

	// --- Boss
	game.magnet = true; // Collect whatever is still floating around
	yield 1;
	game.magnet = false;
	yield* bossFight(STORM_HEART);
}
