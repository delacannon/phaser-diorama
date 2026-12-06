import * as Phaser from 'phaser';
import { AnimationSheet, Entity, type EntitySettings, type LevelData, limit, Sky, Timer } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createFlutterTextures, FTILE, TILTS, WING_FRAMES } from './assets';

/**
 * "Wisp Flutter" - a one button flyer: tap to flap, glide through the gaps between
 * carved pillars, do not touch anything.
 *
 * Seen from the side like the platformer: the level is a strip of tiles along the map's
 * x axis and the camera looks north at its PLAY_ROW, so map x is screen x and height is
 * screen y. The pillars are not sprites but level geometry:
 *
 *   - the lower half of a pillar is a raised FLOOR (`world.setFloorHeight()`);
 *   - the upper half is a lowered CEILING (`world.setCeilingHeight()`). Every other tile
 *     of the play row (and of the row in front of it) has a ceiling too, but so high up
 *     that it is never in view: the plugin only builds the drop between two ceilings
 *     when both tiles have one, and that drop is the pillar's face.
 *
 * The flight never ends, but the map is only LENGTH tiles long: it is a treadmill, the
 * same trick as in the endless runner. Columns are written a few tiles ahead of the
 * owlet; once it has flown PERIOD columns, owlet, camera and entities jump back by
 * PERIOD columns onto a copy of what they just saw (every column at PERIOD or beyond is
 * also written PERIOD columns earlier). The hills behind repeat every PERIOD columns,
 * so the jump can not be seen.
 *
 * Later pillars move: their heights are rewritten every frame, and the plugin rebuilds
 * the geometry around them. The caps on the pillars and the owlet's collision read the
 * height map, so they follow without extra code. Also shown: entities with a custom
 * flight model, a dynamic point light (the owlet's glow, which matters more as the dusk
 * turns into night), `world.ambient`, `Sky` tinting, fog and a Phaser Text HUD.
 */

/** Edge length of a tile: pixels on the map and world units of height. */
const TS = TILESIZE;
/** Length of the strip, in tiles. */
const LENGTH = 64;
/** The owlet, camera and entities are set back by this many columns at every wrap. */
const PERIOD = 48;
/** Columns are written this many columns ahead of the owlet. */
const AHEAD = 8;
/** Columns kept intact behind the owlet; also where it starts. */
const BEHIND = 6;
/** Rows of the map: 0-2 hills, 3-4 meadow behind, PLAY_ROW, then a ledge and the lake in front. */
const ROWS = 11;
/** Map row (tile y) of the strip the owlet flies along. */
const PLAY_ROW = 5;
/** Map row (tile y) the camera hangs in; it looks north from here. */
const CAMERA_ROW = 9;
/** Map y of the center of the play row, in pixels. */
const PLAY_Y = (PLAY_ROW + 0.5) * TS;
/** Map y of the camera, in pixels. */
const CAMERA_Y = (CAMERA_ROW + 0.5) * TS;

/** Floor height of the meadow under the flight path, in world units. */
const GROUND = 48;
/** Ceiling height of the tiles without a pillar: far above anything the camera shows. */
const HIGH = 480;
/** The owlet can not climb above this height, in world units. */
const TOP = 256;
/** Height of the camera's eye: the middle of the view, in world units. */
const EYE = 150;
/** Vertical field of view, in degrees. 4 tiles away, it shows about 120 units up and down. */
const FOV = 50;
/** How far right of the owlet the camera looks, in pixels: the owlet flies left of center. */
const LEAD = 70;

/** Flight speed along the strip, in pixels per second. */
const SPEED = 118;
/** Pull of gravity, in world units per second squared. */
const GRAVITY = 760;
/** Upward speed of a flap, in world units per second. */
const FLAP = 232;
/** Fastest fall, in world units per second. */
const MAX_FALL = 430;

/** Columns from one pillar to the next. */
const SPACING = 3;
/** Logical column of the first pillar: a short calm flight before it. */
const FIRST_PILLAR = BEHIND + 7;
/** Height of the gap of the first pillars, and the smallest gap, in world units. */
const GAP_START = 96;
const GAP_MIN = 76;
/** The gap's center stays inside these heights, so both halves keep some length. */
const LOW = GROUND + 18;
const HIGH_CENTER = TOP - 6;

const owletSheet = new AnimationSheet('flutter-owlet', 32, 32);
const capSheet = new AnimationSheet('flutter-cap', 80, 16);
const fireflySheet = new AnimationSheet('flutter-firefly', 16, 16);

/** The running scene, for the entities. Set in `create()`, so it survives scene restarts. */
let S: FlutterScene;

/** A pillar on the strip: a gap between a raised floor and a lowered ceiling. */
interface Pillar {
	/** Strip column (tile x) it stands in; drops by PERIOD at every wrap. */
	s: number;
	/** Height of the middle of the gap, in world units. */
	center: number;
	/** Height of the gap, in world units. */
	gap: number;
	/** How far the gap moves up and down, in world units; 0 for a pillar that stands still. */
	amp: number;
	/** Speed and phase of the motion, in radians per second and radians. */
	speed: number;
	phase: number;
	/** Whether the owlet has passed it (and scored for it). */
	scored: boolean;
}

/**
 * The heights of a strip column of the play row.
 *
 * @param p - The pillar in the column, or undefined for open meadow.
 * @param offset - How far the gap of a moving pillar is moved right now, in world units.
 *
 * @returns Floor and ceiling height, in whole world units.
 */
function columnHeights(p: Pillar | undefined, offset = 0): { floor: number; ceiling: number } {
	if (!p) { return { floor: GROUND, ceiling: HIGH }; }
	const c = p.center + offset;
	return { floor: Math.round(c - p.gap / 2), ceiling: Math.round(c + p.gap / 2) };
}

/**
 * Height of the hills behind the play row: a few sines whose periods divide PERIOD, so
 * the scenery repeats exactly when the treadmill wraps.
 *
 * @param x - Tile column.
 * @param row - Map row, 0..2 (0 is the farthest).
 *
 * @returns Floor height, in world units.
 */
function hill(x: number, row: number): number {
	const a = (x / PERIOD) * Math.PI * 2;
	if (row === 0) { return 16 * Math.round(9 + 3 * Math.sin(a * 2 + 1) + 2 * Math.sin(a * 5)); }
	if (row === 1) { return 16 * Math.round(5 + 2 * Math.sin(a * 3) + 1.4 * Math.sin(a * 8 + 2)); }
	return 16 * Math.round(Math.max(2, 3 + 1.5 * Math.sin(a * 4 + 0.5)));
}

/**
 * Builds the strip as it is at the start: meadow along the play row, no pillars yet.
 * It has the height layers, so floor and ceiling heights can be changed at runtime.
 *
 * @returns Level data for `world.loadLevel()`.
 */
function blankLevel(): LevelData {
	const grid = (fn: (x: number, y: number) => number): number[][] =>
		Array.from({ length: ROWS }, (_, y) => Array.from({ length: LENGTH }, (_, x) => fn(x, y)));
	const tiles = { tilesize: TS, tilesetName: 'flutter-tiles' };
	const floorH = (x: number, y: number): number =>
		y < 3 ? hill(x, y) : y < PLAY_ROW ? GROUND - 16 : y === PLAY_ROW ? GROUND : y === PLAY_ROW + 1 ? GROUND - 16 : 8;
	return {
		entities: [],
		layer: [
			{
				...tiles, name: 'floor',
				data: grid((_, y) => (y < 3 ? FTILE.ROCK : y <= PLAY_ROW ? FTILE.MEADOW : y === PLAY_ROW + 1 ? FTILE.CLIFF : FTILE.WATER))
			},
			// A ceiling only on the play row and the row in front of it: the faces of the
			// hanging pillars are the drops between these ceilings
			{ ...tiles, name: 'ceiling', data: grid((_, y) => (y === PLAY_ROW || y === PLAY_ROW + 1 ? FTILE.ROCK : 0)) },
			{ ...tiles, name: 'walls', data: grid(() => 0) },
			{ name: 'collision', tilesize: TS, data: grid(() => 0) },
			{ name: 'heights', tilesize: TS, data: grid(floorH) },
			// Ceiling heights are offsets to the regular ceiling, one tile above the base floor
			{ name: 'ceilingHeights', tilesize: TS, data: grid(() => HIGH - TS) }
		]
	};
}

// ---------------------------------------------------------------------------
// Entities

/**
 * @classdesc
 * The player. It does not use the plugin's physics: a flappy flight is nothing but a
 * vertical speed, gravity and a fixed forward speed, so `update()` does the arithmetic
 * itself and only uses the plugin for the sprite, the light and the entity checks.
 * Collisions with the pillars and the ground are read from the height map.
 */
class Owlet extends Entity {
	/** @override Fireflies check against type A. */
	override type = Entity.TYPE.A;
	/** @override A forgiving box, smaller than the 24 unit sprite. */
	override size = { x: 12, y: 12 };
	/** @override */
	override height = 12;
	/** @override 0.75 world units per sprite pixel: the 32 pixel frame is 24 units. */
	override scale = 0.75;
	/** @override */
	override animSheet = owletSheet;
	/** @override Not darkened by the night: it glows. */
	override dynamicLight = false;
	/** @override A dynamic point light: the glow lights up the pillars it passes. */
	override light = { r: 0.75, g: 0.6, b: 0.35, radius: 110 };
	/** @override No plugin gravity, see `update()`. */
	override gravityFactor = 0;

	/** Vertical speed, in world units per second; positive is up. */
	vz = 0;
	/** Forward speed, in pixels per second. */
	vx = 0;
	/** Whether it crashed. */
	dead = false;

	/**
	 * Sets up one wing animation per tilt.
	 *
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param _y - Ignored; the owlet always flies in the play row.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		TILTS.forEach((_, t) => {
			const f = t * WING_FRAMES;
			this.addAnim(`fly${t}`, 0.07, [f, f + 1, f + 2, f + 1]);
			this.addAnim(`glide${t}`, 1, [f + 1]);
		});
		this.pos.z = EYE - 20;
	}

	/** Map x of the center of the body, in pixels. */
	get cx(): number { return this.pos.x + this.size.x / 2; }

	/** A flap: straight up, whatever the speed was. */
	flap(): void {
		this.vz = FLAP;
		this.flapTimer.set(0.25);
	}

	/** Runs while the wings beat after a flap. */
	private readonly flapTimer = new Timer();

	/**
	 * Tests the body against the height map: the floor (meadow or a pillar's lower half)
	 * and the ceiling (a pillar's upper half) under its front and back edge.
	 *
	 * @returns True if it touches either.
	 */
	hitsTerrain(): boolean {
		const world = this.world;
		for (const x of [this.pos.x + 1, this.pos.x + this.size.x - 1]) {
			if (this.pos.z < world.getFloorHeight(x, PLAY_Y)) { return true; }
			if (this.pos.z + this.height > world.getCeilingHeight(x, PLAY_Y)) { return true; }
		}
		return false;
	}

	/**
	 * The flight model, by state of the game: hovering on the title, flying, or falling
	 * after a crash until it lies on the ground.
	 *
	 * @override
	 */
	override update(): void {
		const tick = this.world.system.tick;
		// updateQuad() compares with `last` to notice that the entity moved
		this.last.x = this.pos.x;

		if (S.state === 'title') {
			this.pos.z = EYE - 20 + Math.sin(Timer.time * 3) * 6;
			this.vz = 0;
		}
		else {
			this.vz = Math.max(this.vz - GRAVITY * tick, -MAX_FALL);
			this.pos.x += this.vx * tick;
			this.pos.z += this.vz * tick;
			if (!this.dead) {
				// Above the top it just stops climbing
				if (this.pos.z + this.height > TOP) { this.pos.z = TOP - this.height; this.vz = Math.min(this.vz, 0); }
				if (this.hitsTerrain()) { S.crash(); }
			}
			else {
				// Fall onto whatever is below: the meadow or a pillar
				const floor = Math.max(
					this.world.getFloorHeight(this.pos.x + 1, PLAY_Y), this.world.getFloorHeight(this.pos.x + this.size.x - 1, PLAY_Y)
				);
				if (this.pos.z <= floor) { this.pos.z = floor; this.vz = 0; S.landed(); }
			}
		}

		// Tilt with the vertical speed: nose up after a flap, diving when falling fast
		const angle = S.state === 'title' ? 0 : limit(-this.vz / 360, TILTS[0], TILTS[TILTS.length - 1]);
		let t = 0;
		TILTS.forEach((a, i) => { if (Math.abs(a - angle) < Math.abs(TILTS[t] - angle)) { t = i; } });
		const beating = !this.dead && (S.state === 'title' || this.flapTimer.delta() < 0 || this.vz > -120);
		this.currentAnim = this.anims[(beating ? 'fly' : 'glide') + t];
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * Syncs the sprite, centered on the body instead of standing on `pos.z`.
	 *
	 * @override
	 */
	override updateQuad(): void {
		super.updateQuad();
		const tile = this.tile;
		// position[1] is the up axis of the quad (GL space)
		if (tile) { tile.quad.position[1] -= (tile.tileHeight * this.scale - this.height) / 2; }
	}
}

/**
 * @classdesc
 * The cap of a pillar half: a ring a little wider than the pillar, drawn just in front
 * of it. It finds its height in the height map of its column every frame, so it follows
 * moving pillars by itself.
 */
class Cap extends Entity {
	/** @override */
	override size = { x: 4, y: 4 };
	/** @override */
	override scale = 0.9;
	/** @override */
	override animSheet = capSheet;
	/** @override */
	override gravityFactor = 0;
	/** True for the cap at the lower end of the hanging half, false for the top of the standing half. */
	top = false;

	/**
	 * @override
	 * @param x - Map x of the center of the column, in pixels.
	 * @param _y - Ignored: the cap stands just in front of the play row.
	 * @param settings - Optional. `top`.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y + TS / 2 + 1, settings);
		this.addAnim('idle', 1, [0]);
		this.follow();
	}

	/** Moves the cap to the end of its pillar half. */
	private follow(): void {
		const tx = Math.floor((this.pos.x + this.size.x / 2) / TS);
		const hm = this.world.heightMap!;
		// The sprite is 14.4 units high and stands on pos.z
		this.pos.z = this.top ? hm.ceilingAt(tx, PLAY_ROW) - 2 : hm.floorAt(tx, PLAY_ROW) - 12.4;
	}

	/**
	 * No physics: follows the pillar, and goes once it is far behind the camera.
	 *
	 * @override
	 */
	override update(): void {
		if (this.pos.x < S.camX - 600) { this.kill(); return; }
		this.follow();
		this.updateQuad();
	}
}

/**
 * @classdesc
 * A firefly hovering in a gap: a bonus point for flying through it. Its light is a
 * dynamic point light of the plugin.
 */
class Firefly extends Entity {
	/** @override It wants to know when the owlet (type A) touches it. */
	override checkAgainst = Entity.TYPE.A;
	/** @override */
	override size = { x: 14, y: 14 };
	/** @override */
	override height = 14;
	/** @override */
	override scale = 0.7;
	/** @override */
	override animSheet = fireflySheet;
	/** @override */
	override dynamicLight = false;
	/** @override */
	override gravityFactor = 0;
	/** @override */
	override light = { r: 0.6, g: 1.2, b: 0.4, radius: 60 };
	/** Height it hovers around, in world units. */
	z0 = 0;

	/**
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param _y - Ignored.
	 * @param settings - Optional. `z0`.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		this.addAnim('idle', 0.2, [0, 1]);
		this.pos.z = this.z0;
	}

	/**
	 * Hovers and drifts a little; goes once it is far behind the camera.
	 *
	 * @override
	 */
	override update(): void {
		if (this.pos.x < S.camX - 600) { this.kill(); return; }
		this.pos.z = this.z0 + Math.sin(Timer.time * 3 + this.pos.x) * 5;
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * @override
	 * @param _other - The owlet.
	 */
	override check(_other: Entity): void {
		S.collect(this);
	}
}

// ---------------------------------------------------------------------------
// The scene

/**
 * @classdesc
 * "Wisp Flutter": the scene, see the comment at the top of the file.
 */
export class FlutterScene extends DioramaScene {
	/** 'title' until the first flap, then 'play'; 'dead' while falling, 'over' on the ground. */
	state: 'title' | 'play' | 'dead' | 'over' = 'title';
	/** Map x the camera looks at, in pixels. */
	camX = 0;
	/** Plays a synthesized sound effect by name, see `createSfx()`. */
	sfx!: (name: string) => void;

	/** The player's entity. */
	private owlet!: Owlet;
	/** The pillars that were written and are not yet far behind, oldest first. */
	private pillars: Pillar[] = [];
	/** Number of wraps so far: strip column `s` shows logical column `s + wraps * PERIOD`. */
	private wraps = 0;
	/** The next logical column to write. */
	private head = 0;
	/** The pillar to come next, planned ahead so a firefly can sit between two gaps. */
	private nextPillar: Pillar | null = null;
	/** Number of pillars made so far: the difficulty. */
	private made = 0;
	/** Pillars passed plus fireflies caught. */
	private score = 0;
	/** The best score, kept in localStorage. */
	private best = 0;
	/** Time of the crash, to ignore the flap that would restart at once. */
	private readonly overTimer = new Timer();
	/** Night falls as the score grows: 0 = dusk, 1 = night. */
	private night = 0;
	/** The score at the top. */
	private scoreText!: Phaser.GameObjects.Text;
	/** Title and game over text in the middle of the screen. */
	private banner!: Phaser.GameObjects.Text;

	constructor() {
		super('flutter');
	}

	/**
	 * Sets up the plugin, the input and the HUD, then builds the strip. Runs again on
	 * every restart of the scene (the plugin tears itself down on shutdown).
	 */
	create(): void {
		S = this;
		createFlutterTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: FOV });
		const world = diorama.world;
		this.sfx = createSfx(this);

		world.registerEntities({ Owlet, Cap, Firefly, Spark });
		world.gravity = 8; // For the feathers (spark particles) only
		world.sky = new Sky(diorama.image('flutter-sky'));
		world.clearColor = [0.2, 0.15, 0.35];
		// The play row is 256 units from the camera: the fog only dims the hills behind it
		diorama.renderer.setFog(0x7a5a96, 300, 720);

		const flap = (): void => this.flap();
		this.input.keyboard!.on('keydown-SPACE', flap);
		this.input.keyboard!.on('keydown-W', flap);
		this.input.keyboard!.on('keydown-UP', flap);
		this.input.on('pointerdown', flap);
		this.input.keyboard!.on('keydown-R', () => this.scene.restart());

		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#fff6ee', stroke: '#2a1840', strokeThickness: 5 };
		this.scoreText = this.add.text(this.scale.width / 2, 40, '', { ...style, fontSize: '48px' }).setOrigin(0.5, 0);
		this.banner = this.add.text(this.scale.width / 2, this.scale.height / 2 + 70, '', { ...style, align: 'center' })
			.setOrigin(0.5);
		try { this.best = Number(localStorage.getItem('flutter-best')) || 0; }
		catch { this.best = 0; }

		// A scene instance is reused when it restarts: reset all state here
		this.state = 'title';
		this.pillars = [];
		this.wraps = this.head = this.made = this.score = this.night = 0;
		this.nextPillar = null;

		world.loadLevel(blankLevel());
		this.owlet = world.spawnEntity(Owlet, (BEHIND + 0.5) * TS, 0);
		this.camX = this.owlet.cx + LEAD;
		this.writeAhead();
		this.showTitle();
	}

	/** The title text, also shown after a restart. */
	private showTitle(): void {
		this.scoreText.setText('');
		this.banner.setText([
			'WISP FLUTTER', '', 'Space / click / tap: flap', 'Fly through the gaps, catch fireflies',
			'', this.best ? `BEST ${this.best}` : ''
		]);
	}

	/** Space, click or tap: starts the flight, flaps, or restarts after a crash. */
	private flap(): void {
		if (this.state === 'title') {
			this.state = 'play';
			this.owlet.vx = SPEED;
			this.banner.setText('');
		}
		if (this.state === 'play') {
			this.owlet.flap();
			this.sfx('jump');
		}
		else if (this.state === 'over' && this.overTimer.delta() > 0) {
			this.scene.restart();
		}
	}

	/** Called by the owlet when it touches a pillar or the ground. */
	crash(): void {
		if (this.state !== 'play') { return; }
		const owlet = this.owlet;
		this.state = 'dead';
		owlet.dead = true;
		owlet.vx = 0;
		owlet.vz = Math.min(owlet.vz, 60);
		this.sfx('hurt');
		this.cameras.main.shake(220, 0.012);
		this.diorama.world.flash(0xffffff, 0.35, 0.9);
		for (let i = 0; i < 12; i++) {
			this.diorama.world.spawnEntity(Spark, owlet.cx, PLAY_Y, { z0: owlet.pos.z + 6 });
		}
	}

	/** Called by the owlet once it lies on the ground after a crash. */
	landed(): void {
		if (this.state !== 'dead') { return; }
		this.state = 'over';
		this.overTimer.set(0.6);
		this.sfx('pop');
		const record = this.score > this.best;
		this.best = Math.max(this.best, this.score);
		try { localStorage.setItem('flutter-best', String(this.best)); }
		catch { /* Private mode: the best score lasts until the page is closed */ }
		this.banner.setText([record && this.score ? 'NEW BEST!' : 'GAME OVER', '', `SCORE ${this.score}   BEST ${this.best}`, '', 'Flap to fly again']);
	}

	/**
	 * The owlet caught a firefly.
	 *
	 * @param fly - The firefly.
	 */
	collect(fly: Firefly): void {
		if (this.state !== 'play') { return; }
		fly.kill();
		this.score++;
		this.sfx('pickup');
		for (let i = 0; i < 5; i++) { this.diorama.world.spawnEntity(Spark, fly.pos.x + 7, PLAY_Y, { z0: fly.pos.z + 7 }); }
	}

	// -----------------------------------------------------------------------
	// The treadmill

	/**
	 * Plans a pillar: the gap shrinks and wanders further with every pillar, and from the
	 * 12th on some of them move.
	 *
	 * @param prev - The pillar before it, or null for the first one.
	 *
	 * @returns The new pillar; its column is set when it is written.
	 */
	private planPillar(prev: Pillar | null): Pillar {
		const n = this.made++;
		const gap = Math.max(GAP_MIN, GAP_START - n);
		const moving = n >= 12 && Math.random() < 0.35;
		const amp = moving ? 14 + Math.random() * 14 : 0;
		const lo = LOW + gap / 2 + amp, hi = HIGH_CENTER - gap / 2 - amp;
		const reach = Math.min(40 + n * 3, 80);
		const from = prev ? prev.center : (lo + hi) / 2;
		const center = limit(from + (Math.random() * 2 - 1) * reach, lo, hi);
		return { s: 0, center, gap, amp, speed: 1.2 + Math.random() * 0.9, phase: Math.random() * 6.3, scored: false };
	}

	/**
	 * Writes the heights and tiles of a strip column of the play row, and the same into
	 * its copy PERIOD columns earlier, where the owlet lands after the next wrap. Only
	 * what changed is written: every edit makes the plugin rebuild the geometry around
	 * the tile.
	 *
	 * @param s - Strip column.
	 * @param p - The pillar in it, or undefined for open meadow.
	 * @param offset - Current offset of a moving pillar's gap, in world units.
	 */
	private writeColumn(s: number, p: Pillar | undefined, offset = 0): void {
		const world = this.diorama.world, hm = world.heightMap!;
		const { floor, ceiling } = columnHeights(p, offset);
		const tile = p ? FTILE.PILLAR : FTILE.MEADOW;
		for (const tx of s >= PERIOD ? [s, s - PERIOD] : [s]) {
			if (hm.floorAt(tx, PLAY_ROW) !== floor) { world.setFloorHeight(tx, PLAY_ROW, floor); }
			if (hm.ceilingAt(tx, PLAY_ROW) !== ceiling) { world.setCeilingHeight(tx, PLAY_ROW, ceiling); }
			if (world.getMapByName('floor')!.data[PLAY_ROW][tx] !== tile) { world.setTile('floor', tx, PLAY_ROW, tile); }
			const ceil = p ? FTILE.PILLAR : FTILE.ROCK;
			if (world.getMapByName('ceiling')!.data[PLAY_ROW][tx] !== ceil) { world.setTile('ceiling', tx, PLAY_ROW, ceil); }
		}
	}

	/** Writes the columns that come into range ahead of the owlet, one pillar every SPACING. */
	private writeAhead(): void {
		const world = this.diorama.world;
		const reach = Math.floor(this.owlet.cx / TS) + AHEAD;
		while (this.head - this.wraps * PERIOD <= reach) {
			const c = this.head++, s = c - this.wraps * PERIOD;
			const isPillar = c >= FIRST_PILLAR && (c - FIRST_PILLAR) % SPACING === 0;
			if (!isPillar) { this.writeColumn(s, undefined); continue; }

			const p = this.nextPillar ?? this.planPillar(this.pillars[this.pillars.length - 1] ?? null);
			p.s = s;
			this.nextPillar = this.planPillar(p);
			this.pillars.push(p);
			this.writeColumn(s, p, p.amp ? Math.sin(Timer.time * p.speed + p.phase) * p.amp : 0);

			const x = (s + 0.5) * TS;
			world.spawnEntity(Cap, x, 0, { top: false });
			world.spawnEntity(Cap, x, 0, { top: true });
			// Now and then a firefly half way to the next gap, at a height between both
			if (this.made > 2 && Math.random() < 0.4) {
				const next = this.nextPillar;
				world.spawnEntity(Firefly, x + (SPACING / 2) * TS, 0, { z0: (p.center + next.center) / 2 - 7 });
			}
		}
	}

	/**
	 * Wraps once the owlet has flown PERIOD columns: everything moves back by PERIOD
	 * columns onto the copy of the strip that `writeColumn()` kept up to date.
	 */
	private wrap(): void {
		if (this.owlet.cx < (PERIOD + BEHIND) * TS) { return; }
		const shift = PERIOD * TS;
		this.wraps++;
		this.camX -= shift;
		for (const ent of this.diorama.world.entities) {
			ent.pos.x -= shift;
			// Moved outside of the physics: updateQuad() puts the sprite and the entity
			// into the sector of the new position (it compares `pos` with `last`)
			ent.updateQuad();
			ent.last.x -= shift;
		}
		for (const p of this.pillars) { p.s -= PERIOD; }
		this.pillars = this.pillars.filter(p => p.s >= 0);
	}

	/**
	 * Runs after the plugin has updated the world: wraps, writes new columns, moves the
	 * moving pillars, scores, and places the camera.
	 */
	override update(): void {
		const diorama = this.diorama, owlet = this.owlet, tick = diorama.tick;

		this.wrap();
		this.writeAhead();

		for (const p of this.pillars) {
			// Runtime level editing: a moving pillar is rewritten every frame (only while it is
			// near, and only when its rounded heights change)
			if (p.amp && Math.abs((p.s + 0.5) * TS - this.camX) < 520) {
				this.writeColumn(p.s, p, Math.sin(Timer.time * p.speed + p.phase) * p.amp);
			}
			if (!p.scored && this.state === 'play' && owlet.cx > (p.s + 0.5) * TS) {
				p.scored = true;
				this.score++;
				this.sfx('pickup');
			}
		}

		// Dusk turns into night as the score grows: darker world, dimmer sky; the glow of the
		// owlet and the fireflies stands out more and more
		this.night += (Math.min(1, this.score / 40) - this.night) * Math.min(1, tick);
		const k = 1 - this.night * 0.55;
		diorama.world.ambient = { r: k, g: k * (0.95 - this.night * 0.1), b: k + this.night * 0.1 };
		const sky = diorama.world.sky!.color;
		sky.r = 1 - this.night * 0.65; sky.g = 1 - this.night * 0.6; sky.b = 1 - this.night * 0.35;

		// The side view: the camera hangs over the lake and looks north at the play row
		if (this.state === 'play' || this.state === 'title') { this.camX = owlet.cx + LEAD; }
		diorama.camera.setPosition(this.camX, CAMERA_Y, EYE - TS / 2);
		diorama.camera.setRotation(0, 0, 0);

		if (this.state !== 'title') { this.scoreText.setText(String(this.score)); }
	}

	/**
	 * A snapshot of the game for tests and autopilots (in the browser console:
	 * `demo.game.scene.getScene('flutter').peek()`).
	 *
	 * @returns State, owlet and the pillars ahead.
	 */
	peek(): object {
		const o = this.owlet;
		return {
			state: this.state, score: this.score, wraps: this.wraps, x: o.cx, z: o.pos.z, vz: o.vz,
			pillars: this.pillars.filter(p => (p.s + 0.5) * TS > o.cx - 40).map(p => {
				const hm = this.diorama.world.heightMap!;
				return { x: (p.s + 0.5) * TS, floor: hm.floorAt(p.s, PLAY_ROW), ceiling: hm.ceilingAt(p.s, PLAY_ROW) };
			})
		};
	}
}
