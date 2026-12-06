import * as Phaser from 'phaser';
import { AnimationSheet, Entity, type EntitySettings, limit, Sky, STAIRS, Timer } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { buildLevel, type Rect, TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createSomnaTextures, HERO_FRAMES, STILE } from './assets';
import { DreamMusic } from './music';
import { LOOP_AT, LOOP_COLS, LOOP_LINES, type Room, ROOMS, WAKE_LINES } from './rooms';
import { createDreamFonts, DreamText, PrismText } from './text';

/** World units per height step. */
const STEP = 16;
/** Rows of the map, north to south: 0-2 scenery, 3 the play row, then the foreground. */
const ROWS = 10;
/** Map row (tile y) of the strip the hero walks on. */
const PLAY_ROW = 3;
/** Map row the camera hangs over; it looks north from there. */
const CAMERA_ROW = 9;
/** Map y of the center of the play row, in pixels. */
const PLAY_Y = (PLAY_ROW + 0.5) * TILESIZE;
/** Speed of the breathing gravity of the light room, in radians per second. */
const FLOAT_SPEED = 0.9;
/** How much of the gravity goes away at the lightest moment. */
const FLOAT_DEPTH = 0.72;
/** Map rows (fractional) of the three rows of thorns in a pit: back, middle, front. */
const PIT_THORN_ROWS = [PLAY_ROW - 0.55, PLAY_ROW - 0.05, PLAY_ROW + 0.4];
/** Sparks the hero bursts into when he wakes up ("dies"). */
const BURST_SPARKS = 36;
/** Seconds the sparks fly before the eyes close and the hero is back at the checkpoint. */
const BURST_TIME = 0.6;
/** How far things stand behind the hero's plane, in pixels, so their sprites never z-fight. */
const THING_BEHIND = 4;
/** Map y of the camera, in pixels. */
const CAMERA_Y = (CAMERA_ROW + 0.5) * TILESIZE;
/** Height of the camera's eye above the (smoothed) height of the hero. */
const EYE = 64;
/** How far the camera looks down, in radians. */
const PITCH = 0.1;
/** Half of the width the camera sees of the play row, in pixels. */
const VIEW_X = 318;

/** Top walking speed of the hero, in pixels per second. */
const SPEED = 160;
/** `world.gravity`, subtracted from `vel.z` per second. */
const GRAVITY = 11.4;
/** Take-off `vel.z` of a full jump. */
const JUMP = 4.78;
/** `vel.z` is cut down to this when the jump key is released early. */
const JUMP_CUT = 1.6;
/** The hero wakes up below this height: only pits (and ghost platforms) are that low. */
const PIT_Z = 20;

/** Seconds between two blinks of the giant eyes. */
const BLINK_PERIOD = 2.6;
/** Wave of the tide floor: amplitude in world units, speed and wave length. */
const TIDE = { amp: 40, speed: 1.7, k: 0.6 };

/** Total number of dream shards in all rooms. */
const TOTAL_SHARDS = ROOMS.reduce((n, r) => n + [...r.o].filter(c => c === 'o').length, 0);

/**
 * The state of the whole dream, kept across rooms: each room is a restart of the scene
 * with another `room` index.
 */
const run = {
	/** Index into ROOMS. */
	room: 0,
	/** Times the hero "woke up" (died). */
	wakes: 0,
	/** Shards collected, and the count at the start of the current room. */
	shards: 0,
	roomShards: 0,
	/** Seconds played. */
	time: 0,
	/** False until the title screen was left. */
	started: false
};

const heroSheet = new AnimationSheet('somna-hero', 32, 32);

/** The music, one instance for the whole page. */
let music: DreamMusic | null = null;
/** The running scene, for the entities. */
let S: SomnaScene;

/**
 * @classdesc
 * The sleepwalker. Moved by the plugin's Entity physics exactly like the hero of the
 * platformer example: input sets `accel.x` and `vel.z`, the plugin does the rest.
 */
class Hero extends Entity {
	/** @override */
	override type = Entity.TYPE.A;
	/** @override */
	override size = { x: 12, y: 12 };
	/** @override */
	override height = 26;
	/** @override */
	override stepHeight = 8;
	/** @override */
	override scale = 1;
	/** @override */
	override animSheet = heroSheet;
	/** @override */
	override friction = { x: 1400, y: 0 };
	/** @override */
	override maxVel = { x: SPEED, y: 0, z: 9 };
	/** @override A faint glow around the hero, so it stays visible in dark rooms. */
	override light = { r: 0.35, g: 0.4, b: 0.7, radius: 70 };

	/** Direction the hero looks in: 1 = right (east), -1 = left. */
	facing = 1;
	/** Runs while the hero can not be hurt, after waking up. */
	readonly safe = new Timer();
	/** Set while the hero is burst into sparks: hidden and frozen until `respawn()`. */
	burst = false;
	/** Jump buffering and coyote time. */
	private readonly jumpBuffer = new Timer();
	private readonly coyote = new Timer();
	private wasHeld = false;

	/**
	 * @override
	 * @param x - Map x of the center of the hero, in pixels.
	 * @param _y - Ignored; the hero always walks in the play row.
	 * @param settings - Optional.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		for (const [side, first] of [['R', 0], ['L', HERO_FRAMES]] as const) {
			this.addAnim(`idle${side}`, 0.6, [first, first + 1]);
			this.addAnim(`run${side}`, 0.09, [first + 2, first + 3, first + 4, first + 5]);
			this.addAnim(`jump${side}`, 1, [first + 6]);
			this.addAnim(`fall${side}`, 1, [first + 7]);
		}
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
	}

	/**
	 * Puts the hero back on the ground somewhere, unhurtable for a moment.
	 *
	 * @param x - Map x, in pixels.
	 */
	respawn(x: number): void {
		this.pos.x = x - this.size.x / 2;
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
		this.vel.x = this.vel.z = 0;
		this.accel.x = 0;
		this.burst = false;
		this.safe.set(1.2);
		this.updateQuad();
	}

	/** @override */
	override update(): void {
		if (this.burst) {
			this.tile!.quad.setAlpha(0);
			return;
		}
		const k = S.keys, playing = S.state === 'play';
		const dx = playing ? (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0) : 0;
		this.accel.x = dx * 1400;
		if (dx) { this.facing = dx; }

		const held = playing && (k.SPACE.isDown || k.W.isDown || k.UP.isDown);
		if (held && !this.wasHeld) { this.jumpBuffer.set(0.12); }
		this.wasHeld = held;
		if (this.standing) { this.coyote.set(0.1); }
		if (this.jumpBuffer.delta() < 0 && this.coyote.delta() < 0) {
			this.vel.z = JUMP;
			this.standing = false;
			this.jumpBuffer.set(0);
			this.coyote.set(0);
			S.sfx('jump');
		}
		else if (!held && this.vel.z > JUMP_CUT) {
			this.vel.z = JUMP_CUT;
		}

		const pose = !this.standing ? (this.vel.z > 0 ? 'jump' : 'fall') : dx ? 'run' : 'idle';
		this.currentAnim = this.anims[pose + (this.facing > 0 ? 'R' : 'L')];

		const wasStanding = this.standing;
		super.update();

		// Floors that move down (tide, shy floors) would make the hero hop: stick to them
		if (wasStanding && !this.standing && this.vel.z <= 0) {
			const ground = this.world.getFloorHeight(this.pos.x + this.size.x / 2, PLAY_Y);
			if (this.pos.z - ground < 12) {
				this.pos.z = ground;
				this.vel.z = 0;
				this.standing = true;
				this.updateQuad();
			}
		}

		this.tile!.quad.setAlpha(this.safe.delta() < 0 && Math.sin(Timer.time * 40) > 0 ? 0.3 : 1);
		if (this.pos.z < PIT_Z) { S.fell(); }
	}
}

/**
 * @classdesc
 * Anything that is not the hero: shards, thorns, doors, the bed, the giant eyes in the
 * sky and the talking things. They differ only in their spawn settings. They do not use
 * the plugin's physics, only its entity checks (with body heights, so jumping over
 * thorns is safe).
 */
class Thing extends Entity {
	/** @override */
	override checkAgainst: number = Entity.TYPE.A;
	/** @override */
	override scale = 1;
	/** Map row the thing stands in; scenery stands far behind the play row. */
	row = PLAY_ROW;
	/** Height of the bottom of the thing, in world units. */
	z0 = 0;
	/** Animation frames and the time each one is shown. */
	frames: number[] = [0];
	frameTime = 0.2;
	/** How far it bobs up and down, and how fast. */
	bob = 0;
	bobSpeed = 3;
	/** Called while the hero touches it. */
	touch: (thing: Thing, hero: Entity) => void = () => {};

	/**
	 * @override
	 * @param x - Map x of the center, in pixels.
	 * @param _y - Ignored; see `row`.
	 * @param settings - Optional.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x, PLAY_Y, settings);
		this.pos.x -= this.size.x / 2;
		// A little behind the hero (north, away from the camera): two billboards in the
		// same plane z-fight where they overlap. The bodies still overlap for the checks.
		this.pos.y = (this.row + 0.5) * TILESIZE - this.size.y / 2 - THING_BEHIND;
		this.pos.z = this.z0;
		this.addAnim('idle', this.frameTime, this.frames);
	}

	/** @override */
	override update(): void {
		if (this.bob) { this.pos.z = this.z0 + Math.sin(Timer.time * this.bobSpeed + this.pos.x * 0.01) * this.bob; }
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * @override
	 * @param other - The hero.
	 */
	override check(other: Entity): void {
		this.touch(this, other);
	}
}

/**
 * @classdesc
 * A thing that talks when the hero comes close. The scene picks the nearest talker and
 * types its lines into the dialog box, one after the other.
 */
class Talker extends Thing {
	/** @override Talkers do not need entity checks. */
	override checkAgainst = Entity.TYPE.NONE;
	/** Name shown in the dialog box. */
	who = '';
	/** Color of the name, as a CSS color. */
	color = '#9ff';
	/** What it says. */
	lines: string[] = [];
	/** The line it is on, and how many characters of it are shown. */
	line = 0;
	chars = 0;
	/** Seconds the current line has been fully shown. */
	hold = 0;
	/** The door man: map x it runs to once it has said everything, or NaN. */
	runTo = NaN;
	/** Set once the door man jumped into its pit. */
	gone = false;

	/** @override */
	override update(): void {
		if (!isNaN(this.runTo) && this.line === this.lines.length - 1 && this.hold > 0.6 && !this.gone) {
			const tick = this.world.system.tick;
			this.last.x = this.pos.x;
			if (this.pos.x + this.size.x / 2 < this.runTo) {
				this.pos.x += 120 * tick;
				this.currentAnim!.frameTime = 0.12;
			}
			else {
				// Hop and fall into the pit
				this.z0 -= 260 * tick;
				if (this.z0 < -80) {
					this.gone = true;
					S.sfx('door');
					this.kill();
					return;
				}
			}
		}
		super.update();
	}
}

/**
 * @classdesc
 * A jellyfish that drifts back and forth. Touching it from the side wakes the hero up;
 * landing on it bounces him high: it is a trampoline that stings.
 */
class Jelly extends Thing {
	/** @override */
	override size = { x: 22, y: 12 };
	/** @override */
	override height = 20;
	/** @override */
	override scale = 1.2;
	/** @override */
	override animSheet = new AnimationSheet('somna-jelly', 32, 32);
	/** @override */
	override frames = [0, 1];
	/** @override */
	override frameTime = 0.35;
	/** @override */
	override light = { r: 0.3, g: 0.9, b: 1.2, radius: 100 };
	/** How far it drifts from where it was spawned, in pixels. */
	range = 70;
	private dir = 1;
	private home = NaN;

	/** @override */
	override update(): void {
		this.home = isNaN(this.home) ? this.pos.x : this.home;
		this.last.x = this.pos.x;
		this.pos.x += this.dir * 30 * this.world.system.tick;
		if (Math.abs(this.pos.x - this.home) > this.range) { this.dir = this.pos.x > this.home ? -1 : 1; }
		this.pos.z = this.z0 + Math.sin(Timer.time * 2 + this.home) * 10;
		this.currentAnim!.update();
		this.updateQuad();
	}

	/**
	 * @override
	 * @param other - The hero.
	 */
	override check(other: Entity): void {
		if (other.vel.z < 0 && other.pos.z > this.pos.z + 8) {
			other.vel.z = 6.2;
			S.sfx('pickup');
			return;
		}
		S.wake();
	}
}

/**
 * @classdesc
 * A moth that dives up and down over a gap. Touching it wakes the hero up.
 */
class Diver extends Thing {
	/** @override */
	override size = { x: 18, y: 12 };
	/** @override */
	override height = 18;
	/** @override */
	override scale = 1.1;
	/** @override */
	override animSheet = new AnimationSheet('somna-moth', 32, 32);
	/** @override */
	override frames = [0, 1, 2, 1];
	/** @override */
	override frameTime = 0.08;
	/** @override */
	override light = { r: 1, g: 0.7, b: 1.2, radius: 80 };

	/** @override */
	override update(): void {
		this.pos.z = this.z0 + 50 + Math.sin(Timer.time * 1.8 + this.pos.x) * 55;
		this.currentAnim!.update();
		this.updateQuad();
	}

	/** @override */
	override check(): void {
		S.wake();
	}
}

/** The keys of the game. */
type Keys = Record<'W' | 'A' | 'D' | 'UP' | 'LEFT' | 'RIGHT' | 'SPACE', Phaser.Input.Keyboard.Key>;

/**
 * @classdesc
 * "Somnambula" - a short surreal dream platformer of eight rooms, in a few minutes.
 *
 * Built like the platformer example (a strip of floor heights seen from the side by a
 * perspective camera), but every room bends one rule of it, each with the plugin's
 * runtime tools:
 *  - the shy floor sinks when stood on, a door walks away and jumps into a pit that is
 *    the real exit (`world.setFloorHeight()` tweens),
 *  - two sets of platforms swap whenever the giant eyes blink (`setFloorHeight()` and
 *    `setTile()` at once),
 *  - the camera slowly rolls all the way around (`camera.setRotation()`, roll),
 *  - gravity breathes: every few seconds the hero weighs almost nothing (`world.gravity`),
 *  - the floor breathes like a tide (a travelling wave of floor heights),
 *  - stairs that never end: the hero and the camera are moved back down without the
 *    view changing, until a wall at the bottom opens,
 *  - every room has its own fog, ambient tint and sky tint.
 * Plus talking characters, a blink overlay, and generative music.
 */
export class SomnaScene extends DioramaScene {
	/** The keys the hero reads. */
	keys!: Keys;
	/** Plays a synthesized sound effect by name. */
	sfx!: (name: string) => void;
	/** 'title' at the start, 'play', then 'leave' between rooms and 'end' at the end. */
	state: 'title' | 'play' | 'leave' | 'end' = 'title';

	/** The current room and its columns. */
	private room!: Room;
	private ground: number[] = [];
	private objects = '';
	private width = 0;

	private hero!: Hero;
	/** The talking things of the room. */
	private talkers: Talker[] = [];
	/** The talker whose lines are in the dialog box, or null. */
	private speaker: Talker | null = null;
	/** The giant eyes of the blink room. */
	private eyes: Thing[] = [];
	/** Map x of the last checkpoint. */
	private respawnX = 0;
	/** Columns of shy floor that are moving right now. */
	private readonly shying = new Set<number>();
	/** Blink room: seconds since the last blink and which set ('a' or 'b') is solid. */
	private blinkT = 0;
	private solidSet = 'a';
	/** Roll of the camera, in radians (the room that turns around). */
	private roll = 0;
	/** How light the hero is in the light room: 0 heavy (normal) to 1 lightest. */
	private lightness = 0;
	/** Endless stairs: how often the hero was moved back down. */
	private loops = 0;
	/** What the camera follows: map x and height, both smoothed. */
	private readonly cam = { x: 0, z: 0 };
	/** 0 = eyes open, 1 = closed: the black lids over the screen. */
	private lids = 0;
	/** Extra closing of the lids in the blink room, on top of `lids`. */
	private lidBlink = 0;

	private hud!: DreamText;
	private banner!: DreamText;
	/** The big shimmering title of the title screen and the end. */
	private title!: PrismText;
	private note!: PrismText;
	private lidGfx!: Phaser.GameObjects.Graphics;
	private box!: Phaser.GameObjects.Graphics;
	private boxName!: DreamText;
	private boxText!: DreamText;

	constructor() {
		super('somna');
	}

	/**
	 * Sets up the plugin, input, HUD and the current room. Runs again for every room:
	 * moving on is a restart of the scene with the next `run.room`.
	 */
	create(): void {
		S = this;
		createSomnaTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: 50 });
		const world = diorama.world;
		this.sfx = createSfx(this);
		music ??= new DreamMusic(this);

		// Development only: `somna.html?room=3` starts in that room
		const skip = import.meta.env.DEV && !run.started ? Number(new URLSearchParams(location.search).get('room')) : 0;
		if (skip > 0 && skip < ROOMS.length) {
			run.room = skip;
			run.started = true;
		}
		this.room = ROOMS[run.room];
		const look = this.room.look;
		world.registerEntities({ Hero, Thing, Talker, Jelly, Diver, Spark });
		world.gravity = GRAVITY;
		world.sky = new Sky(diorama.image('somna-sky'));
		world.sky.color.r = look.sky[0];
		world.sky.color.g = look.sky[1];
		world.sky.color.b = look.sky[2];
		world.ambient = { r: look.ambient[0], g: look.ambient[1], b: look.ambient[2] };
		diorama.renderer.setFog(look.fog, 380, 820, 0.85);
		music.setRoot(this.room.root);

		this.keys = this.input.keyboard!.addKeys('W,A,D,UP,LEFT,RIGHT,SPACE') as Keys;
		this.input.keyboard!.on('keydown-R', () => this.restartKey());
		// F2: jump straight to the next room (after the last one, back to the first)
		this.input.keyboard!.on('keydown-F2', () => this.skipRoom());
		this.input.keyboard!.on('keydown-SPACE', () => this.startKey());
		this.input.keyboard!.on('keydown-ENTER', () => this.startKey());

		this.createHud();

		// A scene instance is reused when it restarts: reset all state here
		this.talkers = [];
		this.eyes = [];
		this.speaker = null;
		this.shying.clear();
		this.blinkT = 0;
		this.solidSet = 'a';
		this.roll = 0;
		this.lightness = 0;
		this.loops = 0;
		this.lidBlink = 0;
		run.roomShards = run.shards;
		this.loadRoom();

		if (run.started) {
			// Arriving in a room: the eyes open, the title of the room fades
			this.state = 'play';
			this.lids = 1;
			this.tweens.add({ targets: this, lids: 0, duration: 900, ease: 'Sine.easeOut' });
			this.showNote(this.room.title, 3);
		}
		else {
			this.state = 'title';
			this.lids = 0;
			this.title.setText('SOMNAMBULA');
			this.banner.setText('press space to fall asleep');
		}
	}

	/** Creates the HUD line, the banner, the dialog box and the eyelids. */
	private createHud(): void {
		const w = this.scale.width, h = this.scale.height;
		// Pixel bitmap fonts at whole-number scales; the big titles shimmer like a prism
		createDreamFonts(this);
		this.hud = new DreamText(this, 12, 10, 2).setColor('#dfe6ff').setDepth(5);
		this.hud.setLeftAlign();
		this.title = new PrismText(this, w / 2, h / 2 - 70, 5).setOrigin(0.5).setDepth(10);
		this.banner = new DreamText(this, w / 2, h / 2 + 40, 2).setColor('#dfe6ff').setOrigin(0.5).setDepth(10);
		this.note = new PrismText(this, w / 2, 92, 2).setOrigin(0.5).setDepth(10).setAlpha(0);

		this.box = this.add.graphics().setDepth(6);
		this.boxName = new DreamText(this, w / 2 - 296, h - 144, 2).setDepth(7);
		this.boxName.setLeftAlign();
		this.boxText = new DreamText(this, w / 2 - 296, h - 114, 2).setColor('#ffffff').setDepth(7);
		// The max width counts scaled pixels
		this.boxText.setLeftAlign().setMaxWidth(600);

		this.lidGfx = this.add.graphics().setDepth(8);
	}

	/** Space / Enter: leave the title screen. */
	private startKey(): void {
		if (this.state !== 'title') { return; }
		run.started = true;
		this.title.setText('');
		this.banner.setText('');
		this.state = 'play';
		this.showNote(this.room.title, 3);
	}

	/** F2: the next room, from any screen; the shards of the room left behind are dropped. */
	private skipRoom(): void {
		run.shards = run.roomShards;
		run.room = (run.room + 1) % ROOMS.length;
		run.started = true;
		this.scene.restart();
	}

	/** R: play the room again, or the whole dream once it is over. */
	private restartKey(): void {
		if (this.state === 'end') {
			Object.assign(run, { room: 0, wakes: 0, shards: 0, roomShards: 0, time: 0, started: false });
		}
		else if (this.state === 'play') {
			run.shards = run.roomShards;
		}
		else { return; }
		this.scene.restart();
	}

	/**
	 * Builds the level of the current room from its strings, loads it and spawns
	 * everything in it.
	 */
	private loadRoom(): void {
		const world = this.diorama.world, room = this.room, look = room.look;
		if (room.h.length !== room.o.length) { throw new Error(`Room "${room.title}": h and o differ in length`); }
		if (room.roof && room.roof.length !== room.o.length) { throw new Error(`Room "${room.title}": roof and o differ in length`); }
		this.ground = [...room.h].map(c => parseInt(c, 36));
		this.objects = room.o;
		this.width = this.ground.length;
		const W = this.width, G = this.ground, O = this.objects;

		const rows = Array.from({ length: ROWS }, (_, y) => (y === PLAY_ROW ? '*' : '.').repeat(W));
		const heights: Rect[] = [];
		const stairs: [number, number, number][] = [];
		G.forEach((h, x) => {
			const base = Math.max(h, 4);
			// Scenery: periodic over 12 columns, so the endless stairs can loop unseen
			heights.push(
				[x, 0, x, 0, base + 8 + Math.round(3 * Math.sin(x * Math.PI / 3 + 1))],
				[x, 1, x, 1, base + 3 + Math.round(2 * Math.sin(x * Math.PI / 6))],
				[x, 2, x, 2, Math.max(h - 2, 0)],
				// Blink set 'b' starts as a ghost: one step high, too low to stand on
				[x, PLAY_ROW, x, PLAY_ROW, O[x] === 'b' ? 1 : h]
			);
			if (O[x] === '/') { stairs.push([x, PLAY_ROW, STAIRS.EAST]); }
		});
		// No ceiling, except the thorny one of a room with a `roof`
		const ceilingHeights: Rect[] = [[0, 0, W - 1, ROWS - 1, 70]];
		const roof = room.ceiling && room.roof ? [...room.roof].flatMap((ch, x) => (ch === '=' ? [x] : [])) : [];
		// Ceiling heights count from one tile above the base floor
		for (const x of roof) { ceilingHeights.push([x, PLAY_ROW - 1, x, PLAY_ROW, room.ceiling! - TILESIZE / STEP]); }
		const { level } = buildLevel({
			map: rows, floorHeights: heights, stairs, tileset: 'somna-tiles', noCeiling: true, ceilingHeights
		});
		const ceiling = level.layer.find(l => l.name === 'ceiling')!.data;
		for (const x of roof) { ceiling[PLAY_ROW - 1][x] = ceiling[PLAY_ROW][x] = look.front; }

		const floor = level.layer.find(l => l.name === 'floor')!.data;
		floor.forEach((row, y) => row.fill(y < PLAY_ROW ? look.back : y === PLAY_ROW ? look.ground : look.front));
		[...O].forEach((ch, x) => {
			const special: Record<string, number> = { s: STILE.SHY, a: STILE.BLINK, b: STILE.GHOST, '~': STILE.SEA };
			if (special[ch]) { floor[PLAY_ROW][x] = special[ch]; }
		});
		world.loadLevel(level);

		// Spawn the things of the play row
		let talk = 0;
		const talker = (x: number, settings: EntitySettings) => {
			const t = world.spawnEntity(Talker, x, 0, { ...settings, lines: room.talk[talk++] ?? ['...'] });
			this.talkers.push(t);
			return t;
		};
		const thorns = (x: number, z: number, row = PLAY_ROW) => world.spawnEntity(Thing, x, 0, {
			animSheet: new AnimationSheet('somna-thorns', 64, 16), size: { x: 50, y: 12 }, height: 10,
			z0: z, row, touch: () => this.wake()
		});
		// The thorns hanging from the ceiling: they wake the hero like the ones below
		for (const x of roof) {
			world.spawnEntity(Thing, (x + 0.5) * TILESIZE, 0, {
				animSheet: new AnimationSheet('somna-thorns-down', 64, 16), size: { x: 60, y: 12 }, height: 16,
				z0: room.ceiling! * STEP - 16, touch: () => this.wake()
			});
		}
		[...O].forEach((ch, x) => {
			const cx = (x + 0.5) * TILESIZE, top = G[x] * STEP;
			// A pit wakes the hero anyway (or is the exit, 'X'): thorns show that it does
			// (decoration only: falling in wakes him). The pit floor spans the scenery row
			// behind the play row too: three rows of thorns fill both
			if (G[x] === 0 && ch !== 'X' && ch !== '^') {
				for (const row of PIT_THORN_ROWS) { thorns(cx, 0, row); }
			}
			switch (ch) {
			case 'o':
				world.spawnEntity(Thing, cx, 0, {
					animSheet: new AnimationSheet('somna-shard', 16, 16), size: { x: 14, y: 12 }, height: 16,
					frames: [0, 1, 2, 3], frameTime: 0.14, bob: 4, z0: top + 40, dynamicLight: false,
					light: { r: 0.6, g: 0.4, b: 1, radius: 60 }, touch: (t: Thing) => this.collect(t)
				});
				break;
			case '^':
				thorns(cx, top);
				break;
			case 'E':
				world.spawnEntity(Thing, cx, 0, {
					animSheet: new AnimationSheet('somna-exit', 32, 48), size: { x: 16, y: 12 }, height: 40,
					frames: [0, 1], frameTime: 0.4, z0: top, dynamicLight: false,
					light: { r: 0.4, g: 1, b: 1.3, radius: 120 }, touch: () => this.nextRoom()
				});
				break;
			case 'z':
				world.spawnEntity(Thing, cx, 0, {
					animSheet: new AnimationSheet('somna-bed', 64, 32), size: { x: 40, y: 12 }, height: 20, z0: top,
					light: { r: 0.6, g: 0.5, b: 1, radius: 90 },
					touch: () => { if (run.room === ROOMS.length - 1) { this.end(); } }
				});
				break;
			case 'j':
				world.spawnEntity(Jelly, cx, 0, { z0: top + 50 });
				break;
			case 'M':
				world.spawnEntity(Diver, cx, 0, { z0: Math.max(top, 64) });
				break;
			case 'f':
				talker(cx, {
					who: 'LAMPFISH', color: '#7ff', animSheet: new AnimationSheet('somna-lampfish', 48, 32),
					frames: [0, 1], frameTime: 0.4, bob: 6, bobSpeed: 2, z0: top + 22, dynamicLight: false,
					light: { r: 1.6, g: 1.45, b: 0.8, radius: 150 }
				});
				break;
			case 'd': {
				// The door man runs to the X pit once he has said everything
				const pit = O.indexOf('X');
				talker(cx, {
					who: 'DOOR', color: '#a9f', animSheet: new AnimationSheet('somna-doorman', 32, 48),
					frames: [0, 1, 0, 2], frameTime: 1e9, z0: top, runTo: (pit + 1) * TILESIZE
				});
				break;
			}
			case 'm':
				talker(cx, {
					who: 'MOTH CHOIR', color: '#fcf', animSheet: new AnimationSheet('somna-moth', 32, 32),
					frames: [0, 1, 2, 1], frameTime: 0.15, scale: 1.6, bob: 8, z0: top + 30,
					light: { r: 1, g: 0.6, b: 1, radius: 90 }
				});
				break;
			case 'c':
				talker(cx, {
					who: 'CLOUD', color: '#ddf', animSheet: new AnimationSheet('somna-cloud', 48, 32),
					frames: [0, 0, 0, 1], frameTime: 0.6, bob: 5, bobSpeed: 1.2, z0: top + 40, scale: 1.3
				});
				break;
			case '!':
				talker(cx, { who: 'SIGN', color: '#ffd', animSheet: new AnimationSheet('somna-sign', 32, 32), z0: top });
				break;
			}
		});

		// Scenery far behind: big billboards in the back rows, above the hills
		[...room.d].forEach((ch, x) => {
			const cx = (x + 0.5) * TILESIZE, back = (Math.max(G[x] ?? 4, 4) + 12) * STEP;
			const decor: Record<string, EntitySettings> = {
				e: { animSheet: new AnimationSheet('somna-eye', 64, 32), frames: [0, 1, 2], frameTime: 1e9, scale: 3, row: 0, z0: back + 60, bob: 6, bobSpeed: 0.7 },
				h: { animSheet: new AnimationSheet('somna-hand', 32, 64), scale: 2.2, row: 1, z0: (Math.max(G[x] ?? 4, 4) + 4) * STEP, bob: 4, bobSpeed: 0.5 },
				u: { animSheet: new AnimationSheet('somna-moon', 64, 64), scale: 2.6, row: 0, z0: back + 90, bob: 8, bobSpeed: 0.4 },
				k: { animSheet: new AnimationSheet('somna-clock', 32, 32), scale: 2, row: 1, z0: back + 10, bob: 10, bobSpeed: 0.9 }
			};
			if (!decor[ch]) { return; }
			const thing = world.spawnEntity(Thing, cx, 0, {
				...decor[ch], checkAgainst: Entity.TYPE.NONE, dynamicLight: false
			});
			if (ch === 'e') { this.eyes.push(thing); }
		});

		this.respawnX = (O.indexOf('P') + 0.5) * TILESIZE;
		this.hero = world.spawnEntity(Hero, this.respawnX, 0);
		this.cam.x = limit(this.respawnX, VIEW_X, W * TILESIZE - VIEW_X);
		this.cam.z = this.hero.pos.z;
	}

	/**
	 * Tweens the floor height of a tile of the play row.
	 *
	 * @param tx - Tile column.
	 * @param to - Target height, in world units.
	 * @param config - More properties for the Phaser tween.
	 */
	private tweenTile(tx: number, to: number, config: object): void {
		const world = this.diorama.world;
		const state = { h: world.heightMap!.floorAt(tx, PLAY_ROW) };
		this.tweens.add({
			targets: state, h: to, ...config,
			onUpdate: () => world.setFloorHeight(tx, PLAY_ROW, Math.round(state.h))
		});
	}

	/**
	 * Shy floor: the hero stands on it, it blushes (sags), then sinks away and comes back
	 * once nobody is looking.
	 *
	 * @param tx - Tile column.
	 */
	private shy(tx: number): void {
		const top = this.ground[tx] * STEP;
		this.shying.add(tx);
		this.sfx('door');
		this.tweenTile(tx, top - 8, {
			duration: 320, ease: 'Bounce.easeOut',
			onComplete: () => this.tweenTile(tx, 0, {
				duration: 380, ease: 'Quad.easeIn',
				onComplete: () => this.tweenTile(tx, top, {
					delay: 2200, duration: 600, onComplete: () => this.shying.delete(tx)
				})
			})
		});
	}

	/**
	 * The hero touched a shard.
	 *
	 * @param shard - The shard to remove.
	 */
	private collect(shard: Thing): void {
		shard.kill();
		run.shards++;
		this.sfx('pickup');
		for (let i = 0; i < 8; i++) {
			this.diorama.world.spawnEntity(Spark, shard.pos.x + 7, PLAY_Y, { z0: shard.pos.z + 8 });
		}
	}

	/** Bursts the hero into a cloud of sparks; he stays hidden until `respawn()`. */
	private burstHero(): void {
		const hero = this.hero, world = this.diorama.world;
		const x = hero.pos.x + hero.size.x / 2, z = Math.max(hero.pos.z, 0) + hero.height / 2;
		hero.burst = true;
		hero.vel.x = hero.vel.z = 0;
		for (let i = 0; i < BURST_SPARKS; i++) {
			const spark = world.spawnEntity(Spark, x, PLAY_Y, { z0: z });
			// Faster than a shard's sparkle, and mostly upwards: an explosion
			const angle = Math.random() * Math.PI * 2, speed = 120 + Math.random() * 160;
			spark.vel.x = Math.cos(angle) * speed;
			spark.vel.y = (Math.random() * 2 - 1) * 60;
			spark.vel.z = 1.5 + Math.random() * 3.5;
		}
	}

	/** The hero dropped below PIT_Z: the X pit is an exit, every other pit wakes him. */
	fell(): void {
		const tx = Math.floor((this.hero.pos.x + this.hero.size.x / 2) / TILESIZE);
		if (this.objects[tx] === 'X') { this.nextRoom(); }
		else { this.wake(); }
	}

	/**
	 * "Death": the eyes close for a moment, the hero is back at the checkpoint and a
	 * line tells him nothing happened. Ignored while he blinks.
	 */
	wake(): void {
		const hero = this.hero;
		if (this.state !== 'play' || hero.safe.delta() < 0) { return; }
		run.wakes++;
		hero.safe.set(10);
		this.sfx('hurt');
		this.burstHero();
		this.diorama.world.flash(0x8060ff, 0.5, 0.8);
		this.cameras.main.shake(160, 0.006);
		this.tweens.add({
			// The sparks fly for a moment before the eyes close
			targets: this, lids: 1, duration: 180, yoyo: true, hold: 220, delay: BURST_TIME * 1000,
			onYoyo: () => {
				hero.respawn(this.respawnX);
				this.cam.x = limit(this.respawnX, VIEW_X, this.width * TILESIZE - VIEW_X);
				this.showNote(WAKE_LINES[(run.wakes - 1) % WAKE_LINES.length], 2.2);
			}
		});
	}

	/** Through the exit: the eyes close and the next room is loaded. */
	nextRoom(): void {
		if (this.state !== 'play') { return; }
		this.state = 'leave';
		this.sfx('missile');
		this.hero.safe.set(10);
		this.tweens.add({
			targets: this, lids: 1, duration: 700, ease: 'Sine.easeIn',
			onComplete: () => {
				run.room = Math.min(run.room + 1, ROOMS.length - 1);
				this.scene.restart();
			}
		});
	}

	/** The hero reached the bed in the last room: he wakes up for real. */
	private end(): void {
		if (this.state !== 'play') { return; }
		this.state = 'end';
		this.sfx('pickup');
		this.diorama.world.flash(0xffffff, 3, 1.4);
		this.dialog(null);
		const time = `${Math.floor(run.time / 60)}:${String(Math.floor(run.time % 60)).padStart(2, '0')}`;
		this.tweens.add({
			targets: this, lids: 1, duration: 2200, ease: 'Sine.easeInOut',
			onComplete: () => {
				this.title.setText('you wake up');
				this.banner.setText([
					`the dream lasted ${time}`,
					`on the way you woke up ${run.wakes} time${run.wakes === 1 ? '' : 's'} without noticing`,
					`dream shards ${run.shards}/${TOTAL_SHARDS}`, '', 'press R to fall asleep again'
				]);
			}
		});
	}

	/**
	 * Shows a line in the middle of the screen that fades out.
	 *
	 * @param text - The text.
	 * @param seconds - How long it stays.
	 */
	private showNote(text: string, seconds: number): void {
		this.tweens.killTweensOf(this.note);
		this.note.setText(text).setAlpha(0);
		this.tweens.add({ targets: this.note, alpha: 1, duration: 400, yoyo: true, hold: seconds * 1000 });
	}

	/**
	 * Draws the dialog box for a talker, or hides it.
	 *
	 * @param t - The talker, or null for no box.
	 */
	private dialog(t: Talker | null): void {
		const w = this.scale.width, h = this.scale.height;
		this.box.clear();
		if (!t) {
			this.boxName.setText('');
			this.boxText.setText('');
			return;
		}
		// Room for the name and two lines of text
		this.box.fillStyle(0x0a0824, 0.78).fillRoundedRect(w / 2 - 316, h - 156, 632, 124, 10);
		this.box.lineStyle(2, 0x8a7cff, 0.7).strokeRoundedRect(w / 2 - 316, h - 156, 632, 124, 10);
		this.boxName.setText(t.who).setColor(t.color);
		this.boxText.setText(t.lines[t.line].slice(0, Math.floor(t.chars)));
	}

	/**
	 * Picks the nearest talker in reach and advances its lines: typed out letter by
	 * letter, held for a moment, then the next line.
	 *
	 * @param tick - Seconds since the last frame.
	 */
	private updateTalk(tick: number): void {
		const hx = this.hero.pos.x + this.hero.size.x / 2;
		let best: Talker | null = null, dist = 150;
		if (this.state === 'play') {
			for (const t of this.talkers) {
				const d = Math.abs(t.pos.x + t.size.x / 2 - hx);
				if (!t.gone && d < dist) { best = t; dist = d; }
			}
		}
		// A door that already ran off keeps talking until it is gone
		if (!best && this.speaker && !isNaN(this.speaker.runTo) && !this.speaker.gone && this.state === 'play') {
			best = this.speaker;
		}
		this.speaker = best;
		if (!best) {
			this.dialog(null);
			return;
		}
		const len = best.lines[best.line].length;
		if (best.chars < len) {
			const before = Math.floor(best.chars);
			best.chars = Math.min(len, best.chars + tick * 42);
			if (Math.floor(best.chars) !== before && before % 3 === 0) { this.blip(best.who); }
		}
		else {
			best.hold += tick;
			if (best.hold > 1.2 + len * 0.025 && best.line < best.lines.length - 1) {
				best.line++;
				best.chars = 0;
				best.hold = 0;
			}
		}
		this.dialog(best);
	}

	/**
	 * A tiny voice blip while text is typed, pitched per speaker.
	 *
	 * @param who - Name of the speaker.
	 */
	private blip(who: string): void {
		const ctx = (this.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
		if (!ctx || ctx.state !== 'running') { return; }
		const base = { LAMPFISH: 720, DOOR: 220, 'MOTH CHOIR': 980, CLOUD: 420, SIGN: 330 }[who] ?? 500;
		const t = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
		osc.type = 'square';
		osc.frequency.value = base * (0.9 + Math.random() * 0.25);
		gain.gain.setValueAtTime(0.025, t);
		gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.05);
		osc.connect(gain).connect(ctx.destination);
		osc.start(t);
		osc.stop(t + 0.06);
	}

	/**
	 * The rule of the blink room: the eyes close, and while they are closed the solid set
	 * of platforms changes.
	 *
	 * @param tick - Seconds since the last frame.
	 */
	private updateBlink(tick: number): void {
		const world = this.diorama.world;
		this.blinkT += tick;
		if (this.blinkT >= BLINK_PERIOD) {
			this.blinkT -= BLINK_PERIOD;
			this.solidSet = this.solidSet === 'a' ? 'b' : 'a';
			[...this.objects].forEach((ch, x) => {
				if (ch !== 'a' && ch !== 'b') { return; }
				const solid = ch === this.solidSet;
				world.setFloorHeight(x, PLAY_ROW, solid ? this.ground[x] * STEP : STEP);
				world.setTile('floor', x, PLAY_ROW, solid ? STILE.BLINK : STILE.GHOST);
			});
			this.sfx('door');
		}
		const t = this.blinkT;
		const frame = t > BLINK_PERIOD - 0.25 || t < 0.15 ? 2 : t > BLINK_PERIOD - 0.7 ? 1 : 0;
		for (const eye of this.eyes) { eye.currentAnim!.gotoFrame(frame); }
		this.lidBlink = frame === 2 ? 0.3 : frame === 1 ? 0.1 : 0;
	}

	/** The rule of the tide room: the '~' columns rise and fall in a travelling wave. */
	private updateTide(): void {
		const world = this.diorama.world, t = Timer.time;
		[...this.objects].forEach((ch, x) => {
			if (ch !== '~') { return; }
			const h = this.ground[x] * STEP + TIDE.amp * Math.sin(t * TIDE.speed - x * TIDE.k);
			// In steps of 4 units: fewer changes, fewer rebuilt meshes
			world.setFloorHeight(x, PLAY_ROW, Math.round(h / 4) * 4);
		});
	}

	/**
	 * The rule of the light room: gravity breathes. Every few seconds the hero weighs
	 * almost nothing (`world.gravity`) and a jump carries him over a whole field of
	 * thorns; the sky brightens while it lasts.
	 */
	private updateFloat(): void {
		const world = this.diorama.world, sky = this.room.look.sky;
		// 0 = heavy, 1 = light; the light part lasts a little longer than a third
		this.lightness = Math.max(0, Math.min(1, 0.5 + 0.75 * Math.sin(Timer.time * FLOAT_SPEED)));
		world.gravity = GRAVITY * (1 - FLOAT_DEPTH * this.lightness);
		const glow = 1 + 0.45 * this.lightness;
		world.sky!.color.r = sky[0] * glow;
		world.sky!.color.g = sky[1] * glow;
		world.sky!.color.b = sky[2] * glow;
	}

	/** The rule of the stair room: past LOOP_AT, hero and camera go back down unseen. */
	private updateLoop(): void {
		const hero = this.hero;
		if ((hero.pos.x + hero.size.x / 2) / TILESIZE < LOOP_AT) { return; }
		const dx = LOOP_COLS * TILESIZE, dz = LOOP_COLS * STEP;
		hero.pos.x -= dx;
		hero.pos.z -= dz;
		hero.last.x -= dx;
		this.cam.x -= dx;
		this.cam.z -= dz;
		hero.updateQuad();
		this.loops++;
		this.showNote(LOOP_LINES[Math.min(this.loops - 1, LOOP_LINES.length - 1)], 2.4);
		if (this.loops === 3) {
			// The wall at the bottom sinks: the way out was behind the hero all along
			const wall = this.objects.indexOf('W');
			this.tweenTile(wall, this.ground[wall + 1] * STEP, { duration: 2500, ease: 'Sine.easeInOut' });
			this.cameras.main.shake(2500, 0.003);
			this.sfx('thunder');
		}
	}

	/** Game rules, camera, overlays and HUD; runs after the plugin updated the world. */
	override update(): void {
		const diorama = this.diorama, hero = this.hero, tick = diorama.tick;
		const x = hero.pos.x + hero.size.x / 2, tx = Math.floor(x / TILESIZE);
		music?.update();

		if (this.state === 'play') {
			run.time += tick;
			if (hero.standing && this.objects[tx] === 'P') { this.respawnX = (tx + 0.5) * TILESIZE; }
			if (hero.standing && this.objects[tx] === 's' && !this.shying.has(tx)) { this.shy(tx); }
		}
		const rule = this.room.rule;
		if (rule === 'blink') { this.updateBlink(tick); }
		if (rule === 'tide') { this.updateTide(); }
		if (rule === 'loop' && this.state === 'play') { this.updateLoop(); }
		if (rule === 'roll') { this.roll += tick * (0.22 + 0.12 * Math.sin(Timer.time * 0.4)); }
		if (rule === 'float') { this.updateFloat(); }
		this.updateTalk(tick);

		// The side view of the platformer example, plus the roll of the turning room
		const cam = this.cam;
		cam.x += (limit(x + hero.facing * 40, VIEW_X, this.width * TILESIZE - VIEW_X) - cam.x) * Math.min(1, tick * 4);
		cam.z += (hero.pos.z - cam.z) * Math.min(1, tick * 2.5);
		diorama.camera.setPosition(cam.x, CAMERA_Y, cam.z + EYE - TILESIZE / 2);
		diorama.camera.setRotation(-PITCH, this.roll, 0);

		// The eyelids: two black bars that close from the top and the bottom
		const w = this.scale.width, h = this.scale.height;
		const lid = Math.min(1, this.lids + this.lidBlink) * (h / 2 + 2);
		this.lidGfx.clear();
		if (lid > 0.5) {
			this.lidGfx.fillStyle(0x020108, 1).fillRect(0, 0, w, lid).fillRect(0, h - lid, w, lid);
		}

		const time = `${Math.floor(run.time / 60)}:${String(Math.floor(run.time % 60)).padStart(2, '0')}`;
		this.hud.setText(this.state === 'title' ? '' :
			`${this.room.title.split('.')[0]}   ✦ ${run.shards}/${TOTAL_SHARDS}   woke ${run.wakes}   ${time}` +
			(this.room.rule === 'float' ? `   weight ${'▮'.repeat(Math.round(5 - 4 * this.lightness)).padEnd(5, '▯')}` : ''));
	}
}
