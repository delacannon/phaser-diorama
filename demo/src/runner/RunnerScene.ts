import * as Phaser from 'phaser';
import { Animation, type Entity, Sky, type TileAnims, Timer } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createRunnerTextures, T, THEMES, tileOf, TILES } from './assets';
import { Halo, Mote, Pickup, type RunnerGame } from './entities';
import { GRAVITY, Runner } from './Runner';
import {
	AHEAD, BASE, BEHIND, blankLevel, CEIL, CELL, Generator, type ItemSpec, laneX, LENGTH, PERIOD, speedAt, Track, TS
} from './track';

/** Vertical field of view at the starting speed, in degrees; it widens with the speed. */
const FOV = 68;
/** How far the camera hangs behind the runner, in pixels on the map. */
const CAM_BACK = 150;
/** Height of the camera above the lanes, in world units. */
const CAM_UP = 92;
/** How far the camera looks down, in radians. */
const CAM_PITCH = 0.3;
/** Fog: starts at `FOG_NEAR` and is densest at `FOG_FAR` (world units from the camera). */
const FOG_NEAR = 340;
const FOG_FAR = 880;
/** Seconds a magnet lasts. */
const MAGNET_TIME = 7;
/** Seconds a dash lasts, and its factor on the running speed. */
const DASH_TIME = 2.6;
const DASH_SPEED = 1.6;
/** Key of the best score in localStorage. */
const HISCORE_KEY = 'runner-hiscore';

/**
 * @classdesc
 * "Wisp Dash" - an endless runner, seen from behind.
 *
 * The point of the example: an INFINITE world on a plugin whose level is a fixed tile
 * map. The map is a strip of 9 x 64 tiles that is used like a treadmill:
 *
 * ```
 *  strip row   0    4                       40   44                 63
 *              |----|------------------------|----|------------------|
 *              [ copy of rows 40..63        ]     :
 *                   R ->  runs north ->           R'   <- wrap point (row 44)
 *                   ^_____________________________|
 *                     runner, camera, entities: 40 rows back
 *
 *   camera . . R . . . . . . . . . . . . . . . . . . . W        (side view)
 *              |<- drawn: fog, cull distance ->|       ^ write head, 19 rows ahead
 * ```
 *
 *  1. The `Generator` (track.ts) produces endless rows from a seed. While the runner
 *     advances, the `Track` writes each new row into the strip 19 rows AHEAD of it, with
 *     the plugin's runtime level editing: `world.setTile()`, `setFloorHeight()`,
 *     `setCeilingHeight()`, `fill()` and `carve()`. The plugin rebuilds only the sector
 *     meshes around a changed tile. Fog and `world.cullDistance` end the view before the
 *     write head, so nobody sees a row change.
 *  2. Rows written at strip rows 40..63 are written a second time, at rows 0..23 - far
 *     behind the runner at that time. So when the runner reaches row 44, the start of
 *     the strip looks exactly like the part it is in.
 *  3. At that point runner, camera and all entities are moved back by 40 rows. The
 *     picture does not change; the rows ahead are free to be rewritten again.
 *
 * Obstacles are real level geometry, and the runner is moved by the plugin's Entity
 * physics against it (see `Runner`): barriers are raised floors, pits lowered floors,
 * beams lowered ceilings, blocks solid wall tiles. Only what moves is an entity: coins,
 * power-ups and the mote that crosses the lanes, with `entity.light` point lights.
 * Each theme writes other tiles, which shows that the world really is regenerated.
 *
 * Also shown: animated tiles (`world.backgroundAnims`), `world.seeThrough` (keeps the
 * runner visible below beams), a sky that is swapped at
 * runtime, fog and ambient light that fade between themes, `world.flash()`, a chase
 * camera with a speed dependent field of view and a Phaser Text HUD over the 3D view.
 */
export class RunnerScene extends DioramaScene implements RunnerGame {
	/** `title` until Space is pressed, `play` while running, `dead` after the last hit. */
	state: RunnerGame['state'] = 'title';
	/** Current running speed, in pixels per second. */
	speed = 0;
	/** The runner's entity. */
	runner!: Runner;
	/** Plays a synthesized sound effect by name, see `createSfx()`. */
	sfx!: (name: string) => void;
	/** The looping strip and its statistics. */
	track!: Track;
	/** Coins collected in this run. */
	coins = 0;
	/** Distance run, in metres (a tile is 2 metres). */
	metres = 0;
	/** True while a shield is held: it absorbs one hit. */
	shield = false;
	/** The seed of the track: `?seed=` of the page address, or random. */
	seed = 0;

	/** Run while the power-ups are active (delta < 0). */
	private readonly magnetTimer = new Timer();
	private readonly dashTimer = new Timer();
	/** Runs after a shielded hit or a dash: the runner stays a ghost until it is over. */
	private readonly graceTimer = new Timer();
	/** The ring around the runner while the shield is held. */
	private halo: Halo | null = null;
	/** Index into `THEMES` of the theme the runner is in. */
	private theme = 0;
	/** Fog color and ambient light as they are now; they fade towards the theme's. */
	private readonly tint = { fog: [0, 0, 0], ambient: [0, 0, 0] };
	/** Smoothed camera values: map x, extra height and field of view. */
	private readonly cam = { x: 0, z: 0, fov: FOV };
	/** The best score so far. */
	private hiscore = 0;
	/** HUD: run values at the top left, records at the top right, messages in the middle. */
	private hudLeft!: Phaser.GameObjects.Text;
	private hudRight!: Phaser.GameObjects.Text;
	private banner!: Phaser.GameObjects.Text;

	constructor() {
		super('runner');
	}

	/** @returns True while nothing can hurt the runner and it passes through obstacles. */
	get ghost(): boolean {
		// Never turn solid again inside an obstacle
		return this.dashTimer.delta() < 0 || this.graceTimer.delta() < 0 || (this.state === 'play' && this.runner.cramped());
	}

	/** @returns True while coins fly towards the runner. */
	get magnet(): boolean {
		return this.magnetTimer.delta() < 0;
	}

	/**
	 * Sets up the plugin, loads the blank strip and lets the track write the first rows.
	 * Runs again on every restart of the scene.
	 *
	 * @param data - `go: true` skips the title screen (set by a restart with R).
	 */
	create(data: { go?: boolean }): void {
		createRunnerTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: FOV });
		const world = diorama.world;
		this.sfx = createSfx(this);

		world.gravity = GRAVITY;
		// Nothing farther away is traversed or drawn; rows are rewritten beyond it
		world.cullDistance = FOG_FAR;
		// Tile animations, by zero based tile number: runes, pits and channels of all themes
		const anims: TileAnims = {};
		THEMES.forEach((_, theme) => {
			const rune = tileOf(theme, T.PANEL) - 1, pit = tileOf(theme, T.PIT) - 1, flow = tileOf(theme, T.CHANNEL) - 1;
			anims[rune] = new Animation(null, 0.16, [rune, rune + 1, rune + 2, rune + 1]);
			anims[pit] = new Animation(null, 0.3, [pit, pit + 1]);
			anims[flow] = new Animation(null, 0.22, [flow, flow + 1]);
		});
		world.backgroundAnims = { [TILES]: anims };
		world.loadLevel(blankLevel());

		// A scene instance is reused when it restarts: reset all state here
		const seedParam = Number(new URLSearchParams(location.search).get('seed'));
		this.seed = seedParam || Math.floor(Math.random() * 1e6) + 1;
		this.state = 'title';
		this.coins = this.metres = this.theme = 0;
		this.shield = false;
		this.halo = null;
		for (const t of [this.magnetTimer, this.dashTimer, this.graceTimer]) { t.set(0); }
		this.hiscore = this.loadHiscore();

		// The runner first: the items the track spawns look for it
		this.runner = world.spawnEntity(Runner, laneX(1), (LENGTH - BEHIND - 0.5) * TS, { game: this });
		this.track = new Track(world, new Generator(this.seed), (item, x, y, z) => this.spawnItem(item, x, y, z));
		this.cam.x = laneX(1);
		this.cam.z = 0;
		this.speed = speedAt(BEHIND);
		this.applyTheme(0, true);

		const kb = this.input.keyboard!;
		// Key events, not polling: a short tap between two slow frames still counts
		const on = (keys: string, fn: () => void): void => {
			for (const k of keys.split(',')) { kb.on(`keydown-${k}`, () => { if (this.state === 'play') { fn(); } }); }
		};
		kb.addCapture('SPACE,UP,DOWN,LEFT,RIGHT');
		on('A,LEFT', () => this.runner.steer(-1));
		on('D,RIGHT', () => this.runner.steer(1));
		on('W,UP,SPACE', () => this.runner.jump());
		on('S,DOWN', () => this.runner.slide());
		kb.on('keydown-R', () => this.scene.restart({ go: true }));
		kb.on('keydown-SPACE', () => {
			if (this.state === 'title') { this.start(); }
			else if (this.state === 'dead' && this.graceTimer.delta() > 0.6) { this.scene.restart({ go: true }); }
		});

		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f0f4ff', stroke: '#000', strokeThickness: 4 };
		// The top center stays free for the demo page's navigation tab
		this.hudLeft = this.add.text(12, 10, '', style);
		this.hudRight = this.add.text(this.scale.width - 12, 10, '', { ...style, align: 'right' }).setOrigin(1, 0);
		this.banner = this.add.text(this.scale.width / 2, 170, [
			'WISP DASH', '', 'A/D or Left/Right: change lane', 'Space/W/Up: jump     S/Down: slide',
			'Jump barriers and pits, slide under beams, dodge blocks', '', 'Press SPACE to run     R restarts'
		], { ...style, align: 'center' }).setOrigin(0.5);
		if (data?.go) { this.start(); }
		this.updateCamera(1);
	}

	/** Starts the run. */
	private start(): void {
		this.state = 'play';
		this.banner.setText('');
	}

	/**
	 * Spawns a pickup or hazard of a row the track has just written.
	 *
	 * @param item - What to spawn.
	 * @param x - Map x of the center of its lane, in pixels.
	 * @param y - Map y of the center of its row, in pixels.
	 * @param z - Height of its bottom, in world units.
	 */
	private spawnItem(item: ItemSpec, x: number, y: number, z: number): void {
		const world = this.diorama.world;
		if (item.kind === 'mote') { world.spawnEntity(Mote, x, y, { game: this, z0: z }); }
		else { world.spawnEntity(Pickup, x, y, { game: this, kind: item.kind, z0: z }); }
	}

	/**
	 * The runner touched a coin or a power-up.
	 *
	 * @param pickup - The entity; it is removed.
	 */
	collect(pickup: Pickup): void {
		if (this.state !== 'play') { return; }
		const world = this.diorama.world;
		if (pickup.kind === 'coin') { this.coins++; }
		else if (pickup.kind === 'magnet') { this.magnetTimer.set(MAGNET_TIME); }
		else if (pickup.kind === 'dash') { this.dashTimer.set(DASH_TIME); }
		else if (!this.shield) {
			this.shield = true;
			this.halo = world.spawnEntity(Halo, this.runner.pos.x, this.runner.pos.y, { target: this.runner });
		}
		if (pickup.kind !== 'coin') { world.flash(0xffffff, 0.25, 0.4); }
		this.sfx(pickup.kind === 'coin' ? 'pickup' : 'missile');
		pickup.kill();
	}

	/**
	 * Called when the level stopped the runner, when it fell into a pit or touched a
	 * mote. A shield absorbs the hit; without one the run is over.
	 *
	 * @param cause - What it was; shown on the game over screen.
	 */
	hit(cause: string): void {
		if (this.state !== 'play' || this.ghost) { return; }
		const world = this.diorama.world, runner = this.runner;
		for (let i = 0; i < 14; i++) {
			world.spawnEntity(Spark, runner.pos.x + 10, runner.pos.y + 10, { z0: Math.max(runner.pos.z, BASE) + 16 });
		}
		this.cameras.main.shake(260, 0.012);
		if (this.shield) {
			// As a ghost the runner passes through whatever it ran into
			this.shield = false;
			this.halo?.kill();
			this.halo = null;
			this.graceTimer.set(1.3);
			world.flash(0x60c8ff, 0.4, 0.9);
			this.sfx('pop');
			return;
		}
		this.state = 'dead';
		this.graceTimer.set(0); // Now counts the time since the hit
		// A short tumble: thrown back and up, then the entity physics take over
		runner.vel.y = 140;
		runner.vel.z = 3;
		world.flash(0xff4030, 0.5, 0.9); // Lights the whole 3D world up for a moment
		this.sfx('boom');
		const score = this.score();
		const best = score > this.hiscore;
		if (best) { this.saveHiscore(score); }
		this.banner.setText([
			`RUN OVER - ${cause}`, '', `${Math.floor(this.metres)} m + ${this.coins} coins = ${score}`,
			best ? 'NEW BEST!' : `Best ${this.hiscore}`, '', 'Press R or SPACE to run again'
		]);
	}

	/** @returns The score: metres run plus coins. */
	private score(): number {
		return Math.floor(this.metres) + this.coins;
	}

	/** @returns The stored best score; 0 if there is none or storage is not available. */
	private loadHiscore(): number {
		try { return Number(localStorage.getItem(HISCORE_KEY)) || 0; }
		catch { return 0; }
	}

	/**
	 * Stores a new best score, if the browser allows it.
	 *
	 * @param score - The score.
	 */
	private saveHiscore(score: number): void {
		this.hiscore = score;
		try { localStorage.setItem(HISCORE_KEY, String(score)); }
		catch { /* Private mode: the score lasts until the page is closed */ }
	}

	/**
	 * Switches to a theme: swaps the sky (its horizon has the theme's fog color) and
	 * announces the name. Fog and ambient light fade over in `update()`.
	 *
	 * @param theme - Index into `THEMES`.
	 * @param instantly - True to set fog and ambient light without a fade and announcement.
	 */
	private applyTheme(theme: number, instantly = false): void {
		const world = this.diorama.world, t = THEMES[theme];
		this.theme = theme;
		// `Sky.image` may be replaced at any time; a flash covers the cut
		if (world.sky) { world.sky.image = this.diorama.image(`runner-sky-${theme}`); }
		else { world.sky = new Sky(this.diorama.image(`runner-sky-${theme}`)); }
		if (instantly) {
			this.tint.fog = [t.fog >> 16, (t.fog >> 8) & 255, t.fog & 255];
			this.tint.ambient = [t.ambient.r, t.ambient.g, t.ambient.b];
			this.fadeTint(1);
			return;
		}
		world.flash(0xffffff, 0.5, 0.6);
		this.sfx('door');
		this.banner.setText(t.name);
		this.time.delayedCall(1600, () => { if (this.state === 'play') { this.banner.setText(''); } });
	}

	/**
	 * Moves fog color and ambient light towards those of the current theme.
	 *
	 * @param k - Fraction of the remaining difference to cover: 0..1.
	 */
	private fadeTint(k: number): void {
		const t = THEMES[this.theme], tint = this.tint;
		const fog = [t.fog >> 16, (t.fog >> 8) & 255, t.fog & 255], ambient = [t.ambient.r, t.ambient.g, t.ambient.b];
		for (let i = 0; i < 3; i++) {
			tint.fog[i] += (fog[i] - tint.fog[i]) * k;
			tint.ambient[i] += (ambient[i] - tint.ambient[i]) * k;
		}
		const color = (Math.round(tint.fog[0]) << 16) | (Math.round(tint.fog[1]) << 8) | Math.round(tint.fog[2]);
		if (color !== this.diorama.renderer.fog?.color) { this.diorama.renderer.setFog(color, FOG_NEAR, FOG_FAR); }
		this.diorama.world.ambient = { r: tint.ambient[0], g: tint.ambient[1], b: tint.ambient[2] };
	}

	/**
	 * The chase camera: behind and above the runner, following lane changes and jumps
	 * lazily. Along the strip it is rigidly tied to the runner, so it wraps with it.
	 *
	 * @param k - Smoothing factor of this frame: 0..1.
	 */
	private updateCamera(k: number): void {
		const diorama = this.diorama, runner = this.runner, cam = this.cam;
		const x = runner.pos.x + 10;
		cam.x += (x * 0.8 + laneX(1) * 0.2 - cam.x) * k;
		cam.z += (Math.max(runner.pos.z - BASE, -20) * 0.35 - cam.z) * k * 0.6;
		// Camera heights are relative to the middle of a tile above the base floor
		diorama.camera.setPosition(cam.x, runner.pos.y + 10 + CAM_BACK, BASE + CAM_UP + cam.z - TS / 2);
		// Rolls a little into lane changes
		diorama.camera.setRotation(-CAM_PITCH, (x - cam.x) * 0.0012, 0);

		// Speed sensation: the field of view widens with the speed, most of all in a dash
		const fov = FOV + (this.speed - 300) * 0.02 + (this.dashTimer.delta() < 0 ? 10 : 0);
		cam.fov += (fov - cam.fov) * k * 0.5;
		if (Math.abs(cam.fov - diorama.fov) > 0.05) {
			diorama.fov = cam.fov;
			diorama.camera.setProjection(cam.fov, diorama.width / diorama.height);
		}
	}

	/**
	 * Runs after the plugin has updated the world (and moved the runner): lets the track
	 * write new rows, wraps, and updates game state, camera and HUD.
	 */
	override update(): void {
		const diorama = this.diorama, world = diorama.world, runner = this.runner;
		const tick = diorama.tick;

		// The treadmill. `shift` is not 0 in the frame the runner passed the wrap point
		const shift = this.track.update(LENGTH * TS - (runner.pos.y + 10));
		if (shift) {
			for (const ent of world.entities) {
				ent.pos.y += shift;
				// Moved outside of the physics: updateQuad() puts the sprite and the entity
				// into the sector of the new position (it compares `pos` with `last`)
				ent.updateQuad();
				ent.last.y += shift;
			}
		}

		const forward = LENGTH * TS - (runner.pos.y + 10);
		const stripRow = Math.floor(forward / TS);
		const row = stripRow + this.track.wraps * PERIOD;
		if (this.state === 'play') {
			this.metres = (forward / TS + this.track.wraps * PERIOD - BEHIND - 0.5) * 2;
			const dashing = this.dashTimer.delta() < 0;
			this.speed = speedAt(row) * (dashing ? DASH_SPEED : 1);
			// A dash ends with a moment of grace, to become solid again in a free spot
			if (dashing && this.dashTimer.delta() > -0.1) { this.graceTimer.set(0.6); }
			const theme = this.track.rows[stripRow]?.theme ?? this.theme;
			if (theme !== this.theme) { this.applyTheme(theme); }
		}
		this.fadeTint(Math.min(1, tick * 1.5));
		// The shield and the dash glow: a dynamic point light on the runner
		runner.light = this.dashTimer.delta() < 0 ? { r: 1.4, g: 0.8, b: 0.2, radius: 150 }
			: this.shield ? { r: 0.3, g: 0.75, b: 1.3, radius: 130 } : null;

		// Under a canopy or beam the camera looks at its top: `world.seeThrough` cuts a
		// dithered hole into the geometry in front of the runner
		const under = world.getCeilingHeight(runner.pos.x + 10, runner.pos.y + 10) < CEIL;
		world.seeThrough = under ? { x: runner.pos.x + 10, y: runner.pos.y + 10, z: runner.pos.z + 14, radius: 36 } : null;

		this.updateCamera(Math.min(1, tick * 9));

		const left = (t: Timer): string => Math.max(0, -t.delta()).toFixed(1);
		const powers = [
			this.shield ? 'SHIELD' : '', this.magnet ? `MAGNET ${left(this.magnetTimer)}` : '',
			this.dashTimer.delta() < 0 ? `DASH ${left(this.dashTimer)}` : ''
		].filter(Boolean).join('  ');
		this.hudLeft.setText([`${Math.floor(this.metres)} m   COINS ${this.coins}`, powers]);
		this.hudRight.setText([`${Math.round(this.speed / TS * 2)} m/s`, `BEST ${Math.max(this.hiscore, this.score())}`]);
	}

	/**
	 * A snapshot of the game for tests and autopilots (try it in the browser console:
	 * `demo.game.scene.getScene('runner').peek()`).
	 *
	 * @returns The state of the run, the lane cells of the next 16 rows (`CELL` values,
	 * `ahead[0]` is the row the runner is in), the motes and power-ups ahead, and the
	 * cost of the level rewriting.
	 */
	peek(): object {
		const runner = this.runner, track = this.track;
		const forward = LENGTH * TS - (runner.pos.y + 10);
		const stripRow = Math.floor(forward / TS);
		const rows = Array.from({ length: 16 }, (_, i) => track.rows[stripRow + i]);
		const ahead = (e: Entity): number => runner.pos.y + 10 - (e.pos.y + e.size.y / 2);
		return {
			state: this.state, seed: this.seed, lane: runner.lane, x: runner.pos.x + 10, y: runner.pos.y + 10, z: runner.pos.z - BASE,
			standing: runner.standing, sliding: runner.sliding, speed: this.speed, metres: this.metres, coins: this.coins,
			shield: this.shield, magnet: this.magnet, dash: this.dashTimer.delta() < 0, ghost: this.ghost,
			theme: this.theme, wraps: track.wraps, stripRow, into: forward - stripRow * TS,
			ahead: rows.map(r => r?.cells ?? [CELL.FLAT, CELL.FLAT, CELL.FLAT]),
			motes: this.diorama.world.getEntitiesByType(Mote).map(m => ({ x: m.pos.x + 9, dist: ahead(m) })),
			powerups: this.diorama.world.getEntitiesByType(Pickup).filter(p => p.kind !== 'coin')
				.map(p => ({ kind: p.kind, x: p.pos.x + 12, dist: ahead(p) })),
			stats: { ...track.stats, writeAhead: AHEAD }, entities: this.diorama.world.entities.length,
			fps: this.game.loop.actualFps, sectors: this.diorama.world.culledSectors?.sectorsTraversed ?? 0
		};
	}
}
