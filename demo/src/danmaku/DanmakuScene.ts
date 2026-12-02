import * as Phaser from 'phaser';
import { Animation, type PointLight, type World } from 'phaser-diorama';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createDanmakuTextures, DTILE, SMALL } from './assets';
import type { Boss, BossDef } from './boss';
import { clearBullets } from './bullets';
import { explode, type Item, Spark } from './effects';
import { Foe } from './enemies';
import { Hud } from './hud';
import { HitDot, Player } from './player';
import {
	CAM_BACK, CAM_HEIGHT, CENTER_X, FIELD_H, FOV, PITCH, PLANE, PLANE_Y, Routine, setGame
} from './shared';
import { stage } from './stage';
import { createTerrain, LOOP_AT, LOOP_ROWS, MAP_ROWS } from './terrain';

/** Speed at which the field travels up the map, in pixels per second. */
const SCROLL = 64;
/** Seconds the shock wave of a bomb takes to reach its full radius. */
const BOMB_TIME = 0.9;
/** The seed of the stage when the URL has no `?seed=`. */
const DEFAULT_SEED = 20261;
/** localStorage key of the hi-score. */
const HISCORE_KEY = 'danmaku-hiscore';

/** The keys of the game, by the names passed to `addKeys()`. */
type Keys = Record<
	'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'Z' | 'X' | 'SPACE' | 'SHIFT' | 'R' | 'ENTER',
	Phaser.Input.Keyboard.Key
>;

/**
 * @classdesc
 * "Wisp Storm" - a vertical bullet hell shooter over a scrolling 3D canyon.
 *
 * The game itself is flat: player, enemies and bullets live on a playfield of 400 x
 * 500 pixels and move with their own arithmetic (see FieldEntity in shared.ts). The
 * plugin provides everything around it:
 *
 *  - A long generated level (terrain.ts: `heights` layer, colored `light` layer,
 *    animated water) far below the field, seen by a pitched camera that flies up the
 *    map. The field is a rectangle in that world, at a fixed place in front of the
 *    camera; since the landscape is real geometry it shows true parallax. The top of
 *    the map loops for the boss fight.
 *  - Fog with a matching `world.cullDistance`, and dynamic point lights on the
 *    landscape: the player's searchlight, explosions, bombs (`world.lights`) and the
 *    boss (`entity.light`); `world.flash()` for bombs and hits.
 *  - Entity pooling (`enableEntityPool()`) for bullets, shots, sparks, explosions
 *    and items, and `zIndex` to draw the bullets on top. Billboards are tilted to face
 *    the camera through `tile.quad.rotation[0]`.
 *  - Two ways to detect hits: the player's shots use the entity checks of the plugin
 *    (`checkAgainst` / `check()`), the hundreds of enemy bullets a hand-written
 *    circle test (see Bullet in bullets.ts for why).
 *  - `worldToScreen()` to draw the field edges with Phaser Graphics (hud.ts).
 *
 * Patterns are scripted with generator functions (Routine in shared.ts, emitters in
 * bullets.ts, enemies.ts, boss.ts, stage.ts). All random numbers of the stage come
 * from a seeded generator, so every run is the same.
 *
 * URL parameters: `?easy` (fewer and slower bullets) and `?seed=N`.
 */
export class DanmakuScene extends DioramaScene {
	// --- Per frame state, read by the entities through `game` (shared.ts)

	/**
	 * Frame time in seconds (`diorama.tick`).
	 *
	 * @default 0
	 */
	dt = 0;
	/**
	 * Seconds of play so far, the clock of the stage; it stands still on the title screen.
	 *
	 * @default 0
	 */
	clock = 0;
	/**
	 * Map y of the top edge of the playfield, in pixels. Decreases as the field scrolls.
	 *
	 * @default 0
	 */
	fieldTop = 0;
	/** Map x of the camera, in pixels. */
	camX = CENTER_X;
	/**
	 * Map y of the camera, in pixels.
	 *
	 * @default 0
	 */
	camY = 0;
	/** GL y of the camera (its height above the base floor minus half a tile). */
	camHeight = PLANE_Y + CAM_HEIGHT;
	/** GL y of the playfield. */
	readonly planeY = PLANE_Y;
	/**
	 * Horizontal field position of the player's hitbox, in pixels.
	 *
	 * @default 0
	 */
	px = 0;
	/**
	 * Vertical field position of the player's hitbox, in pixels.
	 *
	 * @default 0
	 */
	py = 0;
	/**
	 * True while the player can be hit and can graze: alive and not invulnerable.
	 *
	 * @default false
	 */
	vulnerable = false;

	// --- State of the run

	/**
	 * `title` = waiting for the start key, `play`, `over` = no lives left, `win`.
	 *
	 * @default 'title'
	 */
	state: 'title' | 'play' | 'over' | 'win' = 'title';
	/**
	 * The score.
	 *
	 * @default 0
	 */
	score = 0;
	/**
	 * The best score so far, from localStorage.
	 *
	 * @default 0
	 */
	hiScore = 0;
	/**
	 * Gliders left, including the one flying.
	 *
	 * @default 3
	 */
	lives = 3;
	/**
	 * Bombs in stock.
	 *
	 * @default 3
	 */
	bombs = 3;
	/**
	 * Power items collected, 0 to 12; every 4 raise the shot level.
	 *
	 * @default 0
	 */
	power = 0;
	/**
	 * Number of bullets grazed.
	 *
	 * @default 0
	 */
	grazes = 0;
	/**
	 * Number of hits the player took.
	 *
	 * @default 0
	 */
	hits = 0;
	/**
	 * Number of items collected.
	 *
	 * @default 0
	 */
	items = 0;
	/**
	 * Number of enemy bullets currently flying; kept up to date by Bullet.
	 *
	 * @default 0
	 */
	bullets = 0;
	/**
	 * The highest value `bullets` had in this run.
	 *
	 * @default 0
	 */
	peak = 0;
	/**
	 * Number of enemy bullets fired in this run.
	 *
	 * @default 0
	 */
	fired = 0;
	/**
	 * True while all items fly to the player (set by the stage timeline).
	 *
	 * @default false
	 */
	magnet = false;
	/** The boss or midboss, while there is one. Set and cleared by Boss. */
	boss: Boss | null = null;
	/** The player's glider. */
	player!: Player;
	/** The keys. */
	keys!: Keys;

	// --- Settings from the URL

	/**
	 * True with `?easy`.
	 *
	 * @default false
	 */
	easy = false;
	/**
	 * Factor for bullet counts: 1, or 0.6 on easy. See `thin()` in bullets.ts.
	 *
	 * @default 1
	 */
	density = 1;
	/**
	 * Factor for bullet speeds: 1, or 0.85 on easy.
	 *
	 * @default 1
	 */
	speedScale = 1;

	/** Plays a sound of the shared demo sounds by name. */
	sfx: (name: string) => void = () => {};
	/** The seed of this run. */
	private seed = DEFAULT_SEED;
	/**
	 * Number of seeds handed out by `nextSeed()`.
	 *
	 * @default 0
	 */
	seedCount = 0;
	/** Runs the stage timeline. */
	private timeline!: Routine;
	/** The HUD. */
	private hud!: Hud;
	/**
	 * Seconds left of the bomb's shock wave; 0 or less = no bomb active.
	 *
	 * @default 0
	 */
	private bombTime = 0;
	/** The light of the bomb; in `world.lights` while the shock wave runs. */
	private readonly bombLight: PointLight = { x: 0, y: 0, z: PLANE, radius: 620, r: 0, g: 0, b: 0 };
	/**
	 * True if the scene was restarted with R: skip the title screen.
	 *
	 * @default false
	 */
	private autoStart = false;

	/** Registers the scene under the key `danmaku`. */
	constructor() {
		super('danmaku');
	}

	/** The World of the plugin: level and entities. */
	get world(): World {
		return this.diorama.world;
	}

	/** The shot level, 1 to 4: one more for every 4 power items. */
	get shotLevel(): number {
		return 1 + Math.floor(this.power / 4);
	}

	/**
	 * Remembers whether to skip the title screen. Called by Phaser before `create()`.
	 *
	 * @param data - The data passed to `scene.restart()`; `{ play: true }` after R.
	 */
	init(data: { play?: boolean }): void {
		this.autoStart = !!data?.play;
	}

	/**
	 * Sets up the plugin, the landscape, the player and the HUD, and resets all state:
	 * the scene object is reused when the scene restarts.
	 */
	create(): void {
		// Let the entities reach this scene
		setGame(this);
		createDanmakuTextures(this);
		this.sfx = createSfx(this);

		const params = new URLSearchParams(window.location.search);
		this.easy = params.has('easy');
		this.density = this.easy ? 0.6 : 1;
		this.speedScale = this.easy ? 0.85 : 1;
		this.seed = Number(params.get('seed')) || DEFAULT_SEED;

		// `bufferSize` is the capacity of the batch for sprites, in quads. The renderer
		// is shared by all scenes of the game and created by the first setup() call -
		// here that of the BootScene - so this value only counts if this scene is the
		// first. 2048 is plenty: the game peaks at a few hundred sprites, and a full batch
		// is simply drawn and started anew.
		const diorama = setupDiorama(this.diorama, { fov: FOV, bufferSize: 2048 });
		const world = diorama.world;
		world.sectorSize = 4;
		world.clearColor = [0.05, 0.05, 0.1];
		// The three water frames of the tileset, 0.3 seconds each (0 based tile numbers)
		world.backgroundAnims = {
			'danmaku-tiles': { [DTILE.WATER - 1]: new Animation(null, 0.3, [DTILE.WATER - 1, DTILE.WATER2 - 1, DTILE.WATER3 - 1]) }
		};
		// The fog starts behind the far edge of the playfield and swallows the canyon
		// in the distance; nothing beyond it is traversed or drawn
		diorama.renderer.setFog(0x0d0d1a, 760, 1250);
		world.cullDistance = 1150;
		world.loadLevel(createTerrain(this.seed));

		// Reset the run
		this.state = 'title';
		this.clock = 0;
		this.score = this.power = this.grazes = this.hits = this.items = 0;
		this.bullets = this.peak = this.fired = this.seedCount = 0;
		this.lives = 3;
		this.bombs = 3;
		this.magnet = false;
		this.boss = null;
		this.bombTime = 0;
		this.camX = CENTER_X;
		// Start with the camera 3 tiles above the bottom end of the map
		this.fieldTop = (MAP_ROWS - 3) * TILESIZE - CAM_BACK - FIELD_H;
		this.timeline = new Routine(stage());
		this.hiScore = this.loadHiScore();
		// Place the camera once before the first entity is spawned
		this.step();

		this.player = world.spawnEntity(Player, 0, FIELD_H - 70);
		world.spawnEntity(HitDot, 0, 0);
		this.hud = new Hud(this);

		const keyboard = this.input.keyboard!;
		this.keys = keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,Z,X,SPACE,SHIFT,R,ENTER') as Keys;
		for (const key of ['Z', 'SPACE', 'ENTER']) {
			keyboard.on(`keydown-${key}`, () => { if (this.state === 'title') { this.startPlay(); } });
		}
		keyboard.on('keydown-X', () => this.bomb());
		keyboard.on('keydown-R', () => { if (this.state !== 'title') { this.scene.restart({ play: true }); } });

		// Scroll and place the camera before the world (and with it all entities) is
		// updated: the plugin updates the world on the scene's UPDATE event, which comes
		// after PRE_UPDATE and before this scene's update()
		this.events.on(Phaser.Scenes.Events.PRE_UPDATE, this.step, this);
		this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
			this.events.off(Phaser.Scenes.Events.PRE_UPDATE, this.step, this);
		});

		if (this.autoStart) { this.startPlay(); }
	}

	/** Leaves the title screen and starts the stage. */
	private startPlay(): void {
		this.state = 'play';
		this.hud.announce(this.easy ? 'Stage start (easy)' : 'Stage start', 2);
		this.sfx('pickup');
	}

	/**
	 * Advances the game clock and the stage timeline, scrolls the field up the map and
	 * places the camera. Runs on PRE_UPDATE, before the entities are updated.
	 */
	private step(): void {
		const diorama = this.diorama, dt = (this.dt = diorama.tick);
		if (this.state === 'play') {
			this.clock += dt;
			this.timeline.step(dt);
			this.fieldTop -= SCROLL * dt;
		}
		this.camY = this.fieldTop + FIELD_H + CAM_BACK;
		// The endless canyon: near the top of the map, set the field back by the
		// length of the looped section. The landscape there is identical, and the
		// entities only know their field positions, so nothing else has to move.
		while (this.camY < LOOP_AT * TILESIZE) {
			this.fieldTop += LOOP_ROWS * TILESIZE;
			this.camY += LOOP_ROWS * TILESIZE;
		}
		// The camera leans a little towards the player: more parallax
		this.camX += (CENTER_X + this.px * 0.12 - this.camX) * Math.min(1, dt * 4);
		// Map position and GL y; the rotation is pitch, roll, yaw: a negative pitch
		// looks down, a yaw of 0 up the map
		diorama.camera.setPosition(this.camX, this.camY, this.camHeight);
		diorama.camera.setRotation(-PITCH, 0, 0);

		this.updateBomb(dt);
	}

	/**
	 * Updates the HUD and the hi-score. Called by Phaser after the plugin has updated
	 * the world.
	 */
	override update(): void {
		this.peak = Math.max(this.peak, this.bullets);
		this.hud.update(this.dt);
	}

	// --- Called by the entities

	/**
	 * Hands out the seeds for the random number generators of the enemies, one after
	 * the other. The order of the spawns is fixed by the stage timeline, so every
	 * enemy gets the same seed in every run.
	 *
	 * @returns A new seed.
	 */
	nextSeed(): number {
		return this.seed + ++this.seedCount * 7919;
	}

	/**
	 * Adds to the score.
	 *
	 * @param points - The points to add.
	 */
	addScore(points: number): void {
		if (this.state === 'play') { this.score += points; }
	}

	/**
	 * Shows a text in the middle of the screen.
	 *
	 * @param text - The text.
	 * @param seconds - Time until it disappears.
	 */
	announce(text: string, seconds: number): void {
		this.hud.announce(text, seconds);
	}

	/**
	 * A bullet passed close to the player: counts it and leaves a small spark.
	 *
	 * @param x - Horizontal field position of the bullet, in pixels.
	 * @param y - Vertical field position of the bullet, in pixels.
	 */
	graze(x: number, y: number): void {
		this.grazes++;
		this.addScore(20);
		// The spark flies off, away from the player
		this.world.spawnEntity(Spark, x, y).launch(SMALL.GRAZE, (x - this.px) * 6, (y - this.py) * 6, 0.25, 7);
	}

	/**
	 * The player touched an item.
	 *
	 * @param item - The item; the caller removes it.
	 */
	collect(item: Item): void {
		this.items++;
		if (item.kind === 0 && this.power < 12) {
			// Every fourth power item raises the shot level
			if (++this.power % 4 === 0) {
				this.announce(this.power === 12 ? 'MAX POWER' : 'POWER UP', 1.2);
			}
			this.addScore(50);
		}
		// Point items (and power items at full power) are worth more the higher up
		// they are collected: 100 at the bottom edge, 1000 at the top
		else { this.addScore(100 + Math.round(90 * (1 - this.py / FIELD_H)) * 10); }
		this.sfx('pickup');
	}

	/**
	 * The player was hit by a bullet or an enemy: costs a life, a shot level and
	 * clears the bullets nearby. The glider respawns by itself if a life is left;
	 * otherwise the game is over.
	 */
	playerHit(): void {
		if (!this.vulnerable) { return; }
		this.hits++;
		this.vulnerable = false;
		this.lives--;
		this.power = Math.max(0, this.power - 4);
		// A fresh glider comes with at least 2 bombs
		if (this.lives > 0) { this.bombs = Math.max(this.bombs, 2); }
		explode(this.px, this.py, 70);
		clearBullets(this.px, this.py, 130);
		this.world.flash(0xff7060, 0.5, 1);
		this.sfx('boom');
		this.player.destroy();
		if (this.lives <= 0) { this.finish(false); }
	}

	/**
	 * A boss has exploded. The boss of the stage ends the game two seconds later.
	 *
	 * @param def - The boss that is down.
	 */
	bossDown(def: BossDef): void {
		if (!def.final) { return; }
		// Pull in the items of the last phase before the score is added up
		this.magnet = true;
		this.time.delayedCall(2500, () => { if (this.state === 'play') { this.finish(true); } });
	}

	// --- Bomb, end of the game, hi-score

	/**
	 * Throws a bomb, if there is one: a shock wave grows around the player for
	 * `BOMB_TIME` seconds, see `updateBomb()`. The player is invulnerable meanwhile
	 * and a while longer, and the whole world flashes.
	 */
	private bomb(): void {
		if (this.state !== 'play' || !this.player.alive || this.bombs <= 0 || this.bombTime > 0) { return; }
		this.bombs--;
		this.bombTime = BOMB_TIME;
		this.player.invuln = Math.max(this.player.invuln, 2.5);
		this.world.flash(0x9fd8ff, 0.6, 1.3);
		// A dynamic light that is not tied to an entity: an entry in `world.lights`
		this.world.lights.push(this.bombLight);
		// The visible ring: a spark that does not move but grows from 30 to 560 pixels
		this.world.spawnEntity(Spark, this.px, this.py).launch(SMALL.RING, 0, 0, BOMB_TIME, 30, 560);
		this.sfx('thunder');
	}

	/**
	 * While a bomb is active: clears the bullets inside the growing shock wave (10
	 * points each), damages the enemies inside it and fades its light.
	 *
	 * @param dt - Frame time in seconds.
	 */
	private updateBomb(dt: number): void {
		if (this.bombTime <= 0) { return; }
		this.bombTime -= dt;
		const world = this.world, light = this.bombLight;
		// k runs from 0 to 1
		const k = 1 - Math.max(this.bombTime, 0) / BOMB_TIME, radius = 40 + k * 240;
		this.addScore(clearBullets(this.px, this.py, radius) * 10);
		for (const ent of world.entities) {
			if (ent instanceof Foe && !ent._killed && (ent.fx - this.px) ** 2 + (ent.fy - this.py) ** 2 < radius * radius) {
				ent.receiveDamage(45 * dt);
			}
		}
		// World lights are positioned on the map, with a height above the base floor
		light.x = CENTER_X + this.px;
		light.y = this.fieldTop + this.py;
		light.r = 0.6 * (1 - k); light.g = 1.1 * (1 - k); light.b = 1.6 * (1 - k);
		if (this.bombTime <= 0) { world.lights.length = 0; }
	}

	/**
	 * Ends the game: adds up the bonus after a victory, stores the hi-score and shows
	 * the result.
	 *
	 * @param won - True if the boss is down, false if no life is left.
	 */
	private finish(won: boolean): void {
		let text = 'GAME OVER';
		if (won) {
			// The bonus has to be added while the state is still `play`
			const bonus = this.lives * 10000 + this.bombs * 2000 + this.grazes * 10;
			this.addScore(bonus);
			text = `STAGE CLEAR!\nLives ${this.lives} x 10000   Bombs ${this.bombs} x 2000\nGraze ${this.grazes} x 10   Bonus +${bonus}`;
		}
		this.state = won ? 'win' : 'over';
		const best = this.score > this.hiScore;
		if (best) { this.saveHiScore(this.score); }
		this.hud.announce(`${text}\n\nSCORE ${this.score}${best ? '   NEW HI-SCORE' : ''}\nR to restart`);
	}

	/**
	 * Reads the hi-score. Storage may be unavailable (private mode, sandboxed page).
	 *
	 * @returns The stored hi-score, or 0.
	 */
	private loadHiScore(): number {
		try { return Number(window.localStorage.getItem(HISCORE_KEY)) || 0; }
		catch { return 0; }
	}

	/**
	 * Stores a new hi-score, if storage is available.
	 *
	 * @param score - The score to store.
	 */
	private saveHiScore(score: number): void {
		this.hiScore = score;
		try { window.localStorage.setItem(HISCORE_KEY, String(score)); }
		catch { /* Not stored; the score is still shown for this session */ }
	}
}
