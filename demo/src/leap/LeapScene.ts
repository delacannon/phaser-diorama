import type * as Phaser from 'phaser';
import { Animation, AnimationSheet, Entity, type EntitySettings, type LevelData, limit, Sky, Timer } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { BUILDING_TILES, createLeapTextures, DECOR, FALL_FRAME, JUMP_FRAME, LTILE, RUN_FRAMES } from './assets';

/**
 * "Wisp Leap" - a one button rooftop runner: the courier runs by itself, faster and
 * faster; the only thing to do is jump - across the gaps between buildings, onto higher
 * roofs, off buildings that come down under your feet. Crates on the roofs slow you down.
 *
 * Seen from the side like the platformer and Wisp Flutter: the buildings are the floor
 * heights of one row of tiles (PLAY_ROW), the camera looks at that row from the south.
 * Unlike Flutter, the courier is moved by the plugin's own Entity physics: gravity,
 * landing on roofs (`standing`), and being stopped by a facade that is higher than its
 * `stepHeight` - run into a taller building without jumping and you slide down its face.
 *
 * The run never ends, on a map LENGTH tiles long: the treadmill of the endless runner.
 * Columns are generated a few tiles ahead of the courier (gaps sized for the speed it
 * will have there); every PERIOD columns everything jumps back by PERIOD columns onto a
 * copy. The skyline behind repeats every PERIOD columns, so the jump can not be seen.
 *
 * Collapsing buildings are runtime level editing: once the courier lands on one, the
 * floor heights of all its columns are lowered frame by frame; the physics keeps the
 * courier on the sinking roof, and the crates on it sink as well.
 */

/** Edge length of a tile: pixels on the map and world units of height. */
const TS = TILESIZE;
/** Length of the strip, in tiles. Long enough for the far skyline the camera sees. */
const LENGTH = 80;
/** Everything is set back by this many columns at every wrap. */
const PERIOD = 48;
/** Columns are written this many columns ahead of the courier. */
const AHEAD = 9;
/** Columns behind the courier; also where it starts. */
const BEHIND = 10;
/**
 * Rows of the map, far to near: 0 far towers, 1 middle distance, 2-3 empty, 4 the block
 * behind, 5-6 alley, PLAY_ROW, then the street in front with the lamps in LAMP_ROW. The
 * empty rows keep the layers apart, so they move at clearly different speeds and the fog
 * gives each its own shade.
 */
const ROWS = 14;
/** Map row (tile y) of the roofs the courier runs on. */
const PLAY_ROW = 7;
/** Map row (tile y) of the street lamps, between the roofs and the camera. */
const LAMP_ROW = 8;
/** Map row (tile y) the camera hangs in; it looks north from here. */
const CAMERA_ROW = 11;
/** The skyline layers: map row, block width in tiles, base and range of the height in steps of 16. */
const SKYLINE = [
	{ row: 0, width: 4, base: 5, range: 11, gaps: 0 },
	{ row: 1, width: 3, base: 4, range: 8, gaps: 4 },
	{ row: 4, width: 2, base: 3, range: 6, gaps: 3 }
] as const;
/** Map y of the center of the play row and of the camera, in pixels. */
const PLAY_Y = (PLAY_ROW + 0.5) * TS;
const CAMERA_Y = (CAMERA_ROW + 0.5) * TS;

/** Height of the camera above the (smoothed) height of the courier, in world units. */
const EYE = 50;
/** How far the camera looks down, in radians. */
const PITCH = 0.1;
/** Vertical field of view, in degrees. */
const FOV = 55;

/** Running speed at the start and at most, in pixels per second. */
const SPEED_START = 230;
const SPEED_MAX = 600;
/** How fast the speed returns to the target after a crate, in pixels per second squared. */
const ACCEL = 90;
/** `world.gravity`, subtracted from `vel.z` per second: 684 units/s². */
const GRAVITY = 11.4;
/** Take-off `vel.z` of a full jump (units per 1/60 s), and what a released key cuts it to. */
const JUMP = 4.7;
const JUMP_CUT = 1.8;
/** Below this height the courier is down in the street: the run is over. */
const STREET_Z = 14;
/** How far a collapsing building sinks while the courier is still on it, in world units. */
const SAG = 40;
/** Logical column of the start; the distance is counted from here. */
const START = BEHIND;

const courierSheet = new AnimationSheet('leap-courier', 32, 32);
const crateSheet = new AnimationSheet('leap-crate', 24, 24);
const decorSheet = new AnimationSheet('leap-decor', 64, 96);

/** The running scene, for the entities. Set in `create()`, so it survives scene restarts. */
let S: LeapScene;

/**
 * The target speed at a logical column: it only depends on the distance, so the
 * generator knows how fast the courier will (at most) be when it gets there.
 *
 * @param col - Logical column.
 *
 * @returns The speed in pixels per second.
 */
function speedAt(col: number): number {
	const metres = Math.max(0, col - START) * 2;
	return Math.min(SPEED_MAX, SPEED_START + metres * 0.4);
}

/**
 * How far a full jump carries at a speed, from one roof height to another.
 *
 * @param speed - Running speed, in pixels per second.
 * @param rise - Height of the landing roof minus the take-off roof, in world units.
 *
 * @returns The distance in pixels, or 0 if the landing roof is too high to reach.
 */
function jumpReach(speed: number, rise: number): number {
	const v = JUMP * 60, g = GRAVITY * 60;
	const d = v * v - 2 * g * (rise + 4);
	return d < 0 ? 0 : speed * (v + Math.sqrt(d)) / g;
}

/**
 * Height of a skyline layer behind the play row. It repeats every PERIOD columns (the
 * block widths divide PERIOD), so the treadmill's wrap is invisible.
 *
 * @param x - Tile column.
 * @param layer - Index into SKYLINE.
 *
 * @returns Floor height, in world units; 0 is a gap between buildings.
 */
function skyline(x: number, layer: number): number {
	const l = SKYLINE[layer], b = Math.floor((x % PERIOD) / l.width);
	const h = hashInt(b, layer);
	if (l.gaps && h % l.gaps === 0) { return 0; }
	return 16 * (l.base + (h % l.range));
}

/**
 * A small integer hash.
 *
 * @param a - First input.
 * @param b - Second input.
 *
 * @returns A non-negative pseudo random integer.
 */
function hashInt(a: number, b: number): number {
	let n = Math.imul(a + 17, 2654435761) ^ Math.imul(b + 3, 40503);
	n = Math.imul(n ^ (n >>> 15), 2246822519);
	return (n ^ (n >>> 13)) >>> 0;
}

/** A building of the play row. */
interface Building {
	/** Strip column of its first tile; drops by PERIOD at every wrap. NaN until written. */
	s0: number;
	/** Width, in tiles. */
	width: number;
	/** Height of the roof, in world units. */
	top: number;
	/** Tile number: facade and roof. */
	tile: number;
	/** Whether it comes down once the courier lands on it. */
	collapses: boolean;
	/** Seconds since the collapse started; -1 while it still stands, -2 once it is down. */
	fall: number;
	/** Seconds the courier needs to cross it, from where it landed: the slow first phase. */
	cross: number;
}

/** What one column of the play row shows. */
interface Column {
	/** The building, or null for a gap down to the street. */
	building: Building | null;
	/** Whether a crate stands on this column. */
	crate: boolean;
	/** A `DECOR` cell standing on the roof, or -1. */
	decor: number;
}

/**
 * Builds the map as it is at the start: the skyline, the alley and the street; the play
 * row is street too until the columns are written.
 *
 * @returns Level data for `world.loadLevel()`.
 */
function blankLevel(): LevelData {
	const grid = (fn: (x: number, y: number) => number): number[][] =>
		Array.from({ length: ROWS }, (_, y) => Array.from({ length: LENGTH }, (_, x) => fn(x, y)));
	const tiles = { tilesize: TS, tilesetName: 'leap-tiles' };
	const layer = (y: number): number => SKYLINE.findIndex(l => l.row === y);
	const tile = (x: number, y: number): number => {
		if (y === 0) { return LTILE.FAR; }
		if (y === 1) { return hashInt(Math.floor((x % PERIOD) / 3), 9) % 2 ? LTILE.MID_GLASS : LTILE.MID; }
		if (y === 4) { return hashInt(Math.floor((x % PERIOD) / 2), 11) % 3 ? LTILE.MID : LTILE.MID_GLASS; }
		return y < PLAY_ROW ? LTILE.ALLEY : LTILE.STREET;
	};
	return {
		entities: [],
		layer: [
			{ ...tiles, name: 'floor', data: grid(tile) },
			{ ...tiles, name: 'walls', data: grid(() => 0) },
			{ name: 'collision', tilesize: TS, data: grid(() => 0) },
			{ name: 'heights', tilesize: TS, data: grid((x, y) => (layer(y) >= 0 ? skyline(x, layer(y)) : 0)) },
			// No ceiling is drawn, but the height map has one: put it far above the roofs
			{ name: 'ceilingHeights', tilesize: TS, data: grid(() => 3000) }
		]
	};
}

// ---------------------------------------------------------------------------
// Entities

/**
 * @classdesc
 * The player. The plugin's Entity physics moves it: `vel.x` is set to the running speed
 * every frame, `vel.z` by a jump, and the plugin adds gravity, lands it on roofs and
 * stops it at facades it can not step up. The jump is the platformer's: variable height,
 * jump buffering and coyote time.
 */
class Courier extends Entity {
	/** @override Crates check against type A. */
	override type = Entity.TYPE.A;
	/** @override */
	override size = { x: 12, y: 12 };
	/** @override */
	override height = 26;
	/** @override Small ledges are stepped up, a taller facade is a wall. */
	override stepHeight = 8;
	/** @override One world unit per sprite pixel: 32 units tall. */
	override scale = 1;
	/** @override */
	override animSheet = courierSheet;
	/** @override Limits the horizontal speed and the falling speed. */
	override maxVel = { x: SPEED_MAX, y: 0, z: 10 };
	/** @override A soft glow, so the courier stays visible against dark facades. */
	override light = { r: 0.4, g: 0.8, b: 0.8, radius: 70 };
	/** @override */
	override dynamicLight = false;

	/** Runs for a moment after jump was pressed, so a press just before landing counts. */
	private readonly jumpBuffer = new Timer();
	/** Runs for a moment after leaving a roof, so a slightly late jump still works. */
	private readonly coyote = new Timer();
	/** Whether the jump key was held in the last update. */
	private wasHeld = false;
	/** Whether it was standing in the last update, to notice landings. */
	private wasStanding = true;

	/**
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param _y - Ignored; the courier always runs in the play row.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		this.addAnim('run', 0.07, Array.from({ length: RUN_FRAMES }, (_, i) => i));
		this.addAnim('idle', 1, [1]);
		this.addAnim('jump', 1, [JUMP_FRAME]);
		this.addAnim('fall', 1, [FALL_FRAME]);
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
	}

	/** Map x of the center of the body, in pixels. */
	get cx(): number { return this.pos.x + this.size.x / 2; }

	/**
	 * Runs, jumps, then lets the plugin move it.
	 *
	 * @override
	 */
	override update(): void {
		const running = S.state === 'play';
		// The plugin's collision trace stops vel.x at a facade; set it again every frame
		this.vel.x = running ? S.speed : 0;

		const held = running && S.jumpHeld();
		if (held && !this.wasHeld) { this.jumpBuffer.set(0.14); }
		this.wasHeld = held;
		if (this.standing) { this.coyote.set(0.09); }
		if (running && this.jumpBuffer.delta() < 0 && this.coyote.delta() < 0) {
			this.vel.z = JUMP;
			this.standing = false;
			this.jumpBuffer.set(0);
			this.coyote.set(0);
			S.sfx('jump');
		}
		else if (!held && this.vel.z > JUMP_CUT) {
			this.vel.z = JUMP_CUT; // Released early: a lower jump
		}

		this.currentAnim = this.anims[!this.standing ? (this.vel.z > 0 ? 'jump' : 'fall') : running ? 'run' : 'idle'];
		this.currentAnim!.frameTime = 0.07 * SPEED_START / Math.max(S.speed, SPEED_START);

		const fallSpeed = this.vel.z;
		const wasStanding = this.standing;
		super.update();

		// The floor only pushes entities up: on a collapsing building it would hop from
		// frame to frame, so keep it on the sinking roof
		if (wasStanding && !this.standing && this.vel.z <= 0) {
			const ground = this.world.getFloorHeight(this.cx, PLAY_Y);
			if (this.pos.z - ground < 12) {
				this.pos.z = ground;
				this.vel.z = 0;
				this.standing = true;
				this.updateQuad();
			}
		}
		if (this.standing && !this.wasStanding) { S.landed(fallSpeed); }
		this.wasStanding = this.standing;
		if (this.pos.z < STREET_Z) { S.fellDown(); }
	}
}

/**
 * @classdesc
 * A crate on a roof. Running into it costs speed and kicks it away; from then on it is
 * an ordinary physics entity of the plugin that tumbles, bounces and falls off the roof.
 */
class Crate extends Entity {
	/** @override It wants to know when the courier touches it. */
	override checkAgainst = Entity.TYPE.A;
	/** @override */
	override size = { x: 20, y: 12 };
	/** @override */
	override height = 22;
	/** @override */
	override scale = 1;
	/** @override */
	override animSheet = crateSheet;
	/** @override Bounces a little off roofs and facades once kicked. */
	override bounciness = 0.3;
	/** @override */
	override minBounceVelocity = 0;
	/** @override Stops sliding on a roof. */
	override friction = { x: 200, y: 0 };
	/** @override Facades stop it. */
	override stepHeight = 4;
	/** Whether the courier ran into it already. */
	hit = false;

	/**
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param _y - Ignored.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		this.addAnim('idle', 1, [0]);
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
	}

	/**
	 * Plugin physics, plus going once it is far behind or down in the street.
	 *
	 * @override
	 */
	override update(): void {
		if (this.pos.x < S.camX - 700 || this.pos.z < -40) { this.kill(); return; }
		// Stay on a sinking roof, like the courier
		const ground = this.world.getFloorHeight(this.pos.x + this.size.x / 2, PLAY_Y);
		if (this.standing && this.pos.z > ground && this.pos.z - ground < 12) { this.pos.z = ground; }
		super.update();
	}

	/**
	 * @override
	 * @param other - The courier.
	 */
	override check(other: Entity): void {
		if (this.hit || S.state !== 'play') { return; }
		this.hit = true;
		this.vel.x = other.vel.x * 0.9;
		this.vel.z = 3;
		this.standing = false;
		S.hitCrate(this);
	}
}

/**
 * @classdesc
 * Scenery that is an entity: street lamps (with a dynamic point light) and rooftop
 * clutter - water towers, antennas, AC units, billboards, dishes. Clutter on a roof finds
 * its height in the height map every frame, so it sinks with a collapsing building.
 */
class Decor extends Entity {
	/** @override */
	override size = { x: 4, y: 4 };
	/** @override 64 x 96 pixel cells: a 77 unit tall sprite. */
	override scale = 0.8;
	/** @override */
	override animSheet = decorSheet;
	/** @override */
	override gravityFactor = 0;
	/** The `DECOR` cell. */
	kind: number = DECOR.AC;
	/** True for clutter that stands on a roof of the play row, false for a street lamp. */
	roof = true;

	/**
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. `kind`, `roof`, `scale`, `light`.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, y - this.size.y / 2, settings);
		const k = this.kind;
		// Blinking antenna lights and flickering billboards
		const frames = k === DECOR.ANTENNA ? [k, k + 1] : k === DECOR.BOARD ? [...Array(30).fill(k), k + 1, k, k + 1] : [k];
		this.addAnim('idle', k === DECOR.ANTENNA ? 0.6 : 0.08, frames);
		this.follow();
	}

	/** Stands on the roof below it (or on the street). */
	private follow(): void {
		this.pos.z = this.roof ? this.world.getFloorHeight(this.pos.x + this.size.x / 2, PLAY_Y) : 0;
	}

	/**
	 * No physics: follows the roof, and goes once it is far behind the camera.
	 *
	 * @override
	 */
	override update(): void {
		if (this.pos.x < S.camX - 800) { this.kill(); return; }
		if (this.roof) { this.follow(); }
		this.currentAnim!.update();
		this.updateQuad();
	}
}

/** The keys of the game. */
type Keys = Record<'SPACE' | 'W' | 'UP' | 'X', Phaser.Input.Keyboard.Key>;

// ---------------------------------------------------------------------------
// The scene

/**
 * @classdesc
 * "Wisp Leap": the scene, see the comment at the top of the file.
 */
export class LeapScene extends DioramaScene {
	/** 'title' until the first jump, 'play' while running, 'over' after a fall. */
	state: 'title' | 'play' | 'over' = 'title';
	/** Current running speed, in pixels per second. */
	speed = 0;
	/** Map x the camera looks at, in pixels. */
	camX = 0;
	/** Plays a synthesized sound effect by name, see `createSfx()`. */
	sfx!: (name: string) => void;

	/** The player's entity. */
	private courier!: Courier;
	private keys!: Keys;
	/** Whether a pointer (mouse or touch) is held down: counts as holding jump. */
	private pointerDown = false;
	/** Buildings that were written and are not yet far behind, oldest first. */
	private buildings: Building[] = [];
	/** Columns planned but not written yet. */
	private plan: Column[] = [];
	/** The last planned building. */
	private lastBuilding: Building | null = null;
	/** Number of wraps so far: strip column `s` shows logical column `s + wraps * PERIOD`. */
	private wraps = 0;
	/** The next logical column to write. */
	private head = 0;
	/** Distance run, in metres (a tile is 2 metres). */
	private metres = 0;
	/** The best distance, kept in localStorage. */
	private best = 0;
	/** Time of the fall, to ignore the jump that would restart at once. */
	private readonly overTimer = new Timer();
	/** What the camera follows: map x and height, both smoothed. */
	private readonly cam = { x: 0, z: 0 };
	private hud!: Phaser.GameObjects.Text;
	private banner!: Phaser.GameObjects.Text;
	/** Rain in front of everything: a plain Phaser Graphics redrawn every frame. */
	private rain!: Phaser.GameObjects.Graphics;
	/** The rain drops, in screen pixels; `d` is the depth, 0.4 (far) to 1 (near). */
	private drops: { x: number; y: number; d: number }[] = [];

	constructor() {
		super('leap');
	}

	/**
	 * Sets up the plugin, the input and the HUD, then builds the city. Runs again on every
	 * restart of the scene (the plugin tears itself down on shutdown).
	 */
	create(): void {
		S = this;
		createLeapTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: FOV });
		const world = diorama.world;
		this.sfx = createSfx(this);

		world.registerEntities({ Courier, Crate, Decor, Spark });
		// The neon facades flicker now and then (tile numbers are zero based here)
		world.backgroundAnims = {
			'leap-tiles': { [LTILE.NEON - 1]: new Animation(null, 0.09, [...Array(40).fill(LTILE.NEON - 1), LTILE.NEON_DIM - 1, LTILE.NEON - 1, LTILE.NEON_DIM - 1]) }
		};
		world.gravity = GRAVITY;
		world.sky = new Sky(diorama.image('leap-sky'));
		world.clearColor = [0.06, 0.05, 0.16];
		// Atmospheric depth: the play row (256 units away) is clear, the block behind it
		// (448) hazy, the middle distance (640) and the far towers (704) almost only
		// silhouettes in the color of the sky's horizon
		diorama.renderer.setFog(0x50286a, 290, 760);
		// A dim night, so the street lamps, the neon and the courier's glow light the scene
		world.ambient = { r: 0.7, g: 0.66, b: 0.84 };

		this.keys = this.input.keyboard!.addKeys('SPACE,W,UP,X') as Keys;
		const press = (): void => this.press();
		for (const key of ['SPACE', 'W', 'UP', 'X']) { this.input.keyboard!.on(`keydown-${key}`, press); }
		this.input.on('pointerdown', () => { this.pointerDown = true; press(); });
		this.input.on('pointerup', () => { this.pointerDown = false; });
		this.input.keyboard!.on('keydown-R', () => this.scene.restart());

		this.rain = this.add.graphics();
		this.drops = Array.from({ length: 140 }, () => ({
			x: Math.random() * this.scale.width, y: Math.random() * this.scale.height, d: 0.4 + Math.random() * 0.6
		}));

		const style = { fontFamily: 'monospace', fontSize: '20px', color: '#f4f0ff', stroke: '#180c30', strokeThickness: 5 };
		this.hud = this.add.text(14, 44, '', style);
		this.banner = this.add.text(this.scale.width / 2, this.scale.height / 2 - 60, '', { ...style, align: 'center' })
			.setOrigin(0.5);
		try { this.best = Number(localStorage.getItem('leap-best')) || 0; }
		catch { this.best = 0; }

		// A scene instance is reused when it restarts: reset all state here
		this.state = 'title';
		this.speed = 0;
		this.buildings = [];
		this.plan = [];
		this.lastBuilding = null;
		this.wraps = this.head = this.metres = 0;
		this.pointerDown = false;

		world.loadLevel(blankLevel());
		// A first, wide building to start on; the columns before it are part of it too
		this.planBuilding({ s0: NaN, width: BEHIND + 12, top: 96, tile: LTILE.BRICK, collapses: false, fall: -1, cross: 0 }, 0);
		this.writeAhead((BEHIND + 0.5) * TS);
		this.courier = world.spawnEntity(Courier, (BEHIND + 0.5) * TS, 0);
		this.cam.x = this.courier.cx + 120;
		this.cam.z = this.courier.pos.z;

		this.banner.setText([
			'WISP LEAP', '', 'Space / click / tap: jump (hold = higher)',
			'Run the rooftops. Crates slow you down. Some roofs give way.', '', 'Jump to start',
			this.best ? `\nBEST ${this.best} m` : ''
		]);
	}

	/** Whether jump is held: a key or a pointer. */
	jumpHeld(): boolean {
		const k = this.keys;
		return this.pointerDown || k.SPACE.isDown || k.W.isDown || k.UP.isDown || k.X.isDown;
	}

	/** A jump key or a tap: starts the run, or restarts after a fall. */
	private press(): void {
		if (this.state === 'title') {
			this.state = 'play';
			this.speed = SPEED_START;
			this.banner.setText('');
		}
		else if (this.state === 'over' && this.overTimer.delta() > 0) {
			this.scene.restart();
		}
	}

	/**
	 * Called by the courier when it lands.
	 *
	 * @param fallSpeed - Its `vel.z` just before landing (negative), in units per 1/60 s.
	 */
	landed(fallSpeed: number): void {
		const c = this.courier;
		if (fallSpeed < -5) {
			this.sfx('door');
			for (let i = 0; i < 6; i++) { this.diorama.world.spawnEntity(Spark, c.cx, PLAY_Y, { z0: c.pos.z + 2 }); }
		}
		// A building that gives way starts to come down
		const b = this.buildingAt(Math.floor(c.cx / TS));
		if (b && b.collapses && b.fall === -1 && this.state === 'play') {
			b.fall = 0;
			b.cross = ((b.s0 + b.width) * TS - c.cx) / Math.max(this.speed, 1) + 0.25;
			this.sfx('thunder');
			this.cameras.main.shake(1600, 0.004);
		}
	}

	/**
	 * Called by a crate the courier ran into.
	 *
	 * @param crate - The crate.
	 */
	hitCrate(crate: Crate): void {
		this.speed *= 0.7;
		this.sfx('hit');
		for (let i = 0; i < 5; i++) { this.diorama.world.spawnEntity(Spark, crate.pos.x + 10, PLAY_Y, { z0: crate.pos.z + 12 }); }
	}

	/** Called by the courier once it is down in the street: the run is over. */
	fellDown(): void {
		if (this.state !== 'play') { return; }
		this.state = 'over';
		this.speed = 0;
		this.overTimer.set(0.8);
		this.sfx('hurt');
		this.diorama.world.flash(0xff4080, 0.5, 0.8);
		const m = Math.floor(this.metres);
		const record = m > this.best;
		this.best = Math.max(this.best, m);
		try { localStorage.setItem('leap-best', String(this.best)); }
		catch { /* Private mode: the best distance lasts until the page is closed */ }
		this.banner.setText([record ? 'NEW BEST!' : 'DOWN IN THE STREET', '', `${m} m     BEST ${this.best} m`, '', 'Jump to run again']);
	}

	// -----------------------------------------------------------------------
	// The generator and the treadmill

	/**
	 * The building that covers a strip column.
	 *
	 * @param s - Strip column.
	 *
	 * @returns The building, or undefined for a gap.
	 */
	private buildingAt(s: number): Building | undefined {
		return this.buildings.find(b => s >= b.s0 && s < b.s0 + b.width);
	}

	/**
	 * Adds a building to the plan: first the gap before it, then its columns.
	 *
	 * @param b - The building.
	 * @param gap - Width of the gap before it, in tiles.
	 */
	private planBuilding(b: Building, gap: number): void {
		for (let i = 0; i < gap; i++) { this.plan.push({ building: null, crate: false, decor: -1 }); }
		// Crates, never right at the edge where the courier lands
		const col = this.head + this.plan.length;
		const crates = speedAt(col) > SPEED_START + 10 && b.width > 4 && Math.random() < 0.5;
		const at = crates ? 2 + Math.floor(Math.random() * (b.width - 4)) : -1;
		const clutter = [DECOR.TOWER, DECOR.ANTENNA, DECOR.AC, DECOR.AC, DECOR.BOARD, DECOR.DISH];
		for (let i = 0; i < b.width; i++) {
			// Rooftop clutter, behind the path of the courier, never next to a crate
			const free = i > 0 && i < b.width - 1 && Math.abs(i - at) > 1 && Math.random() < 0.3;
			const decor = free ? clutter[Math.floor(Math.random() * clutter.length)] : -1;
			this.plan.push({ building: b, crate: i === at, decor });
		}
		this.lastBuilding = b;
	}

	/**
	 * Plans the next building after the last one: its height, and a gap that a full
	 * jump at the (slightly reduced) speed of that place can still clear.
	 */
	private planNext(): void {
		const prev = this.lastBuilding!;
		const col = this.head + this.plan.length;
		const speed = speedAt(col) * 0.8;
		const metres = (col - START) * 2;

		// A random height, but up by at most 2 steps and down by at most 6. A collapsing
		// building is left from a roof that has already sunk by SAG
		const from = prev.collapses ? prev.top - SAG : prev.top;
		const want = 48 + 16 * Math.floor(Math.random() * 11);
		const top = limit(want, Math.max(48, from - 96), Math.min(208, Math.floor((from + 32) / 16) * 16));
		const reach = jumpReach(speed, top - from);
		const maxGap = Math.max(1, Math.floor((reach - 40) / TS));
		const gap = 1 + Math.floor(Math.random() * maxGap);
		const width = Math.round(4 + Math.random() * 5 + speedAt(col) / 90);
		const collapses = metres > 240 && width >= 6 && top >= 48 + SAG && Math.random() < 0.2;
		this.planBuilding({
			s0: NaN, width, top, collapses, fall: -1, cross: 0,
			tile: collapses ? LTILE.CRACKED : BUILDING_TILES[Math.floor(Math.random() * BUILDING_TILES.length)]
		}, gap);
	}

	/**
	 * Writes a strip column of the play row, and the same into its copy PERIOD columns
	 * earlier where the courier lands after the next wrap. Only what changed is written:
	 * every edit makes the plugin rebuild the geometry around the tile.
	 *
	 * @param s - Strip column.
	 * @param floor - Floor height, in world units.
	 * @param tile - Tile number.
	 */
	private writeColumn(s: number, floor: number, tile: number): void {
		const world = this.diorama.world, hm = world.heightMap!;
		const data = world.getMapByName('floor')!.data[PLAY_ROW];
		for (const tx of s >= PERIOD ? [s, s - PERIOD] : [s]) {
			if (hm.floorAt(tx, PLAY_ROW) !== floor) { world.setFloorHeight(tx, PLAY_ROW, floor); }
			if (data[tx] !== tile) { world.setTile('floor', tx, PLAY_ROW, tile); }
		}
	}

	/**
	 * Writes the columns that come into range ahead of the courier.
	 *
	 * @param x - Map x of the courier, in pixels.
	 */
	private writeAhead(x: number): void {
		const reach = Math.floor(x / TS) + AHEAD;
		while (this.head - this.wraps * PERIOD <= reach) {
			if (!this.plan.length) { this.planNext(); }
			const col = this.plan.shift()!, s = this.head++ - this.wraps * PERIOD;
			const b = col.building;
			if (b) {
				if (isNaN(b.s0)) { b.s0 = s; this.buildings.push(b); }
				this.writeColumn(s, b.top, b.tile);
			}
			else { this.writeColumn(s, 0, LTILE.STREET); }
			const world = this.diorama.world, x = (s + 0.5) * TS;
			if (col.crate) { world.spawnEntity(Crate, x, 0); }
			if (col.decor >= 0) { world.spawnEntity(Decor, x + (Math.random() - 0.5) * 24, PLAY_Y - 22, { kind: col.decor, roof: true }); }
			// A street lamp every 6 columns, warm, magenta and cyan in turn
			const c = this.head - 1;
			if (c % 6 === 0) {
				const light = [
					{ r: 0.9, g: 0.6, b: 0.32 }, { r: 0.85, g: 0.25, b: 0.65 }, { r: 0.25, g: 0.65, b: 0.85 }
				][(c / 6) % 3];
				world.spawnEntity(Decor, x, (LAMP_ROW + 0.5) * TS, {
					kind: DECOR.LAMP, roof: false, scale: 1.7, light: { ...light, radius: 190, z: 150 }
				});
			}
		}
	}

	/**
	 * Wraps once the courier has run PERIOD columns: everything moves back by PERIOD
	 * columns onto the copy of the strip that `writeColumn()` kept up to date.
	 */
	private wrap(): void {
		if (this.courier.cx < (PERIOD + BEHIND) * TS) { return; }
		const shift = PERIOD * TS;
		this.wraps++;
		this.cam.x -= shift;
		this.camX -= shift;
		for (const ent of this.diorama.world.entities) {
			ent.pos.x -= shift;
			// Moved outside of the physics: updateQuad() puts the sprite and the entity
			// into the sector of the new position (it compares `pos` with `last`)
			ent.updateQuad();
			ent.last.x -= shift;
		}
		for (const b of this.buildings) { b.s0 -= PERIOD; }
		this.buildings = this.buildings.filter(b => b.s0 + b.width > 0);
	}

	/**
	 * Lowers the roofs of collapsing buildings: runtime level editing, every frame.
	 *
	 * @param tick - Seconds since the last frame.
	 */
	private collapse(tick: number): void {
		for (const b of this.buildings) {
			if (b.fall < 0) { continue; }
			b.fall += tick;
			// While the courier crosses it, it sags by SAG; then it goes down faster and faster
			const sag = Math.min(b.fall / b.cross, 1), t = Math.max(0, b.fall - b.cross);
			const h = Math.max(0, b.top - SAG * sag * (2 - sag) - 0.5 * 300 * t * t);
			// Whole steps of 2 units: each change rebuilds the geometry around the tiles
			const floor = Math.round(h / 2) * 2;
			for (let i = 0; i < b.width; i++) {
				if (b.s0 + i >= 0) { this.writeColumn(b.s0 + i, floor, b.tile); }
			}
			if (floor === 0) { b.fall = -2; }
		}
	}

	/**
	 * Runs after the plugin has updated the world (and moved the courier): wraps, writes
	 * new columns, collapses buildings, and updates speed, camera and HUD.
	 */
	override update(): void {
		const diorama = this.diorama, c = this.courier, tick = diorama.tick;

		this.wrap();
		this.writeAhead(c.cx);
		this.collapse(tick);

		const col = c.cx / TS + this.wraps * PERIOD;
		if (this.state === 'play') {
			this.speed = Math.min(speedAt(col), this.speed + ACCEL * tick);
			this.metres = Math.max(0, (col - START - 0.5) * 2);
		}

		// The side view: the camera hangs over the street and looks north at the roofs.
		// It looks further ahead the faster the run, and follows heights lazily
		const cam = this.cam;
		cam.x += (c.cx + 100 + this.speed * 0.12 - cam.x) * Math.min(1, tick * 5);
		if (this.state !== 'over') { cam.z += (Math.max(c.pos.z, 40) - cam.z) * Math.min(1, tick * 2.2); }
		this.drawRain(tick, cam.x - this.camX);
		this.camX = cam.x;
		diorama.camera.setPosition(cam.x, CAMERA_Y, cam.z + EYE - TS / 2);
		diorama.camera.setRotation(-PITCH, 0, 0);

		if (this.state !== 'title') {
			this.hud.setText(`${Math.floor(this.metres)} m   ${Math.round(this.speed / 32 * 3.6)} km/h   BEST ${this.best} m`);
		}
	}

	/**
	 * Moves and draws the rain. Near drops are longer, brighter and slide further with
	 * the camera: one more layer of parallax, in front of the 3D view.
	 *
	 * @param tick - Seconds since the last frame.
	 * @param dx - How far the camera moved this frame, in map pixels.
	 */
	private drawRain(tick: number, dx: number): void {
		const g = this.rain, w = this.scale.width, h = this.scale.height;
		g.clear();
		for (const p of this.drops) {
			p.y += 700 * p.d * tick;
			p.x -= (120 * tick + dx * 2.2) * p.d;
			if (p.y > h) { p.y -= h + 20; p.x = Math.random() * w; }
			p.x = ((p.x % w) + w) % w;
			const len = 10 + 14 * p.d, slant = 0.18 + Math.min(this.speed, SPEED_MAX) / SPEED_MAX * 0.25;
			g.lineStyle(p.d > 0.8 ? 2 : 1, 0xc8b8ff, 0.18 + p.d * 0.25);
			g.lineBetween(p.x, p.y, p.x + len * slant, p.y - len);
		}
	}

	/**
	 * A snapshot of the game for tests and autopilots (in the browser console:
	 * `demo.game.scene.getScene('leap').peek()`).
	 *
	 * @returns State, courier and the roof heights of the next 12 columns.
	 */
	peek(): object {
		const c = this.courier, hm = this.diorama.world.heightMap!, tx = Math.floor(c.cx / TS);
		return {
			state: this.state, metres: this.metres, speed: this.speed, wraps: this.wraps, x: c.cx, z: c.pos.z,
			standing: c.standing, into: c.cx - tx * TS,
			roofs: Array.from({ length: 12 }, (_, i) => hm.floorAt(tx + i, PLAY_ROW))
		};
	}
}
