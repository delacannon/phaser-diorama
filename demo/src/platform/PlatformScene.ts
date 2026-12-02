import * as Phaser from 'phaser';
import { AnimationSheet, Entity, type EntitySettings, limit, Sky, STAIRS, Timer } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { buildLevel, type Rect, TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createPlatformTextures, HERO_FRAMES, PTILE } from './assets';

/**
 * The level, piece by piece: the first string of each pair is the height of the ground
 * per column (a base 36 digit, in steps of 16 world units; 0 = a pit), the second one
 * says what is in that column:
 *
 *   P start / checkpoint   g gem   G gem high in the air   w patrolling wisp   ^ spikes
 *   > stairs up to the next column   L lift (rises to the height of the next column)
 *   C crumbling block   F goal flag
 */
const PIECES: [string, string][] = [
	['k33333333', '..P...gg.'], // Start
	['4555555', '.g..w..'],     // A step to hop on, the first wisp
	['0555055', '..G..P.'],     // Two pits around an island
	['55777', '.>.g.'],         // Stairs: too high to step on, but a ramp for the physics
	['76767', '.^G^.'],         // Spikes in two troughs
	['77bbbbbbb', 'PL.g.w.g.'], // The first lift, up to a plateau
	['97777', '..CCC'],         // Down again, and over the crumbling bridge
	['7090bbbb', 'P.g..Gw.'],   // A pillar between two pits
	['bbggggggk', '.L..gg.F.']  // The second lift, up to the summit
];
/** Ground height of every column of the play row, in steps. */
const GROUND = [...PIECES.map(p => p[0]).join('')].map(c => parseInt(c, 36));
/** The object character of every column, see PIECES. */
const OBJECTS = PIECES.map(p => p[1]).join('');
/** Width of the level, in tiles. */
const WIDTH = GROUND.length;
/** World units per height step (the `scale` of the height layers that `buildLevel` writes). */
const STEP = 16;

/**
 * Rows of the map, north to south: rows 0-2 are scenery, PLAY_ROW is the strip the game
 * is played on, the rows south of it are flat water, and the camera hangs over CAMERA_ROW.
 */
const ROWS = 10;
/** Map row (tile y) of the strip the hero runs on. */
const PLAY_ROW = 3;
/** Map row (tile y) the camera is in; it looks north from here. */
const CAMERA_ROW = 9;
/** Map y of the center of the play row, in pixels. */
const PLAY_Y = (PLAY_ROW + 0.5) * TILESIZE;
/** Map y of the camera, in pixels. */
const CAMERA_Y = (CAMERA_ROW + 0.5) * TILESIZE;
/** Height of the camera's eye above the (smoothed) height of the hero, in world units. */
const EYE = 64;
/** How far the camera looks down, in radians: just enough to see the top of the platforms. */
const PITCH = 0.1;
/** Half of the width the camera sees of the play row at its distance, in pixels. */
const VIEW_X = 318;

/** Top running speed of the hero, in pixels per second. */
const SPEED = 170;
/** `world.gravity`. It is subtracted from `vel.z` per second, so 11.4 is 684 units/s². */
const GRAVITY = 11.4;
/** Take-off `vel.z` of a full jump (units per 1/60 s): 60 units high after 0.42 s. */
const JUMP = 4.78;
/** `vel.z` is cut down to this when the jump key is released early: a lower jump. */
const JUMP_CUT = 1.6;
/** The hero is lost below this height: only the bottom of a pit is that low. */
const PIT_Z = 20;

const heroSheet = new AnimationSheet('platform-hero', 32, 32);
const gemSheet = new AnimationSheet('platform-gem', 16, 16);
const spikesSheet = new AnimationSheet('platform-spikes', 64, 16);
const flagSheet = new AnimationSheet('platform-flag', 32, 48);
const wispSheet = new AnimationSheet('wisp', 32, 32);

/** The running scene, for the entities. Set in `create()`, so it survives scene restarts. */
let S: PlatformScene;

/**
 * @classdesc
 * The player. It is moved entirely by the plugin's Entity physics, see PlatformScene.
 * All this class adds is the input (which sets `accel.x` and `vel.z`) and a little
 * platformer comfort: a variable jump height, jump buffering and "coyote time".
 */
class Hero extends Entity {
	/** @override Type A is what gems, hazards and the flag check against. */
	override type = Entity.TYPE.A;
	/** @override A narrow box: the floor height is only sampled below its center. */
	override size = { x: 12, y: 12 };
	/** @override The body height makes entity checks compare heights as well. */
	override height = 26;
	/** @override Steps of the level are 16 units: too high to walk up, they need a jump. */
	override stepHeight = 8;
	/** @override One world unit per sprite pixel: the hero is 32 units tall. */
	override scale = 1;
	/** @override */
	override animSheet = heroSheet;
	/** @override Stops the hero quickly when no direction is held (pixels/s²). */
	override friction = { x: 1400, y: 0 };
	/** @override Limits the running speed; the z limit is the falling speed. */
	override maxVel = { x: SPEED, y: 0, z: 9 };

	/** Direction the hero looks in: 1 = right (east), -1 = left. */
	facing = 1;
	/** Runs (delta < 0) while the hero can not be hurt, after losing a life. */
	readonly safe = new Timer();
	/** Runs for a moment after jump was pressed, so a press just before landing counts. */
	private readonly jumpBuffer = new Timer();
	/** Runs for a moment after leaving the ground, so a slightly late jump still works. */
	private readonly coyote = new Timer();
	/** Whether a jump key was down in the last update, to detect new presses. */
	private wasHeld = false;

	/**
	 * Sets up the animations: every one exists for both directions ('runR', 'runL', ...),
	 * the left facing frames follow the right facing ones on the sheet.
	 *
	 * @override
	 * @param x - Map x of the center of the hero, in pixels.
	 * @param _y - Ignored; the hero always stands in the play row.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x - this.size.x / 2, PLAY_Y - this.size.y / 2, settings);
		for (const [side, first] of [['R', 0], ['L', HERO_FRAMES]] as const) {
			this.addAnim(`idle${side}`, 0.45, [first, first + 1]);
			this.addAnim(`run${side}`, 0.07, [first + 2, first + 3, first + 4, first + 5]);
			this.addAnim(`jump${side}`, 1, [first + 6]);
			this.addAnim(`fall${side}`, 1, [first + 7]);
		}
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
	}

	/**
	 * Puts the hero back on the ground at a checkpoint, unhurtable for a moment.
	 *
	 * @param x - Map x of the checkpoint, in pixels.
	 */
	respawn(x: number): void {
		this.pos.x = x - this.size.x / 2;
		this.pos.z = this.world.getFloorHeight(x, PLAY_Y);
		this.vel.x = this.vel.z = 0;
		this.safe.set(1.5);
		// Moved outside of the physics: tell the plugin, so the hero is drawn in its new sector
		this.updateQuad();
	}

	/**
	 * Turns the keys into acceleration and jumps, then lets the plugin move the hero.
	 *
	 * @override
	 */
	override update(): void {
		const k = S.keys, playing = S.state === 'play';
		const dx = playing ? (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0) : 0;
		// Entity physics: accelerate while a direction is held; `friction` brakes otherwise
		this.accel.x = dx * 1400;
		if (dx) { this.facing = dx; }

		const held = playing && (k.SPACE.isDown || k.W.isDown || k.UP.isDown);
		if (held && !this.wasHeld) { this.jumpBuffer.set(0.12); }
		this.wasHeld = held;
		if (this.standing) { this.coyote.set(0.1); }
		if (this.jumpBuffer.delta() < 0 && this.coyote.delta() < 0) {
			// A jump is nothing but an upward velocity; world.gravity does the rest
			this.vel.z = JUMP;
			this.standing = false;
			this.jumpBuffer.set(0);
			this.coyote.set(0);
			S.sfx('jump');
		}
		else if (!held && this.vel.z > JUMP_CUT) {
			this.vel.z = JUMP_CUT; // Key released on the way up: variable jump height
		}

		const pose = !this.standing ? (this.vel.z > 0 ? 'jump' : 'fall') : dx ? 'run' : 'idle';
		this.currentAnim = this.anims[pose + (this.facing > 0 ? 'R' : 'L')];

		// The plugin's physics: gravity, the move along the strip (blocked by floors more
		// than `stepHeight` above `pos.z`), landing on the floor height and `standing`
		const wasStanding = this.standing;
		super.update();

		// The floor only ever pushes entities up. On a lift going down (or stairs
		// leading down) the hero would hop from frame to frame, so keep it on the ground
		if (wasStanding && !this.standing && this.vel.z <= 0) {
			const ground = this.world.getFloorHeight(this.pos.x + this.size.x / 2, PLAY_Y);
			if (this.pos.z - ground < 10) {
				this.pos.z = ground;
				this.vel.z = 0;
				this.standing = true;
				this.updateQuad();
			}
		}

		// Blink while unhurtable
		this.tile!.quad.setAlpha(this.safe.delta() < 0 && Math.sin(Timer.time * 40) > 0 ? 0.3 : 1);
		if (this.pos.z < PIT_Z) { S.loseLife(); }
	}
}

/**
 * @classdesc
 * Everything else on the strip: gems, spikes and the flag are instances of this class,
 * told apart only by their spawn settings (which `Entity.init()` copies onto the
 * entity). Props do not use the plugin's physics, but its entity checks: with a body
 * `height` on both sides, `check()` is only called when the boxes also overlap
 * vertically - a jump over the spikes is safe.
 */
class Prop extends Entity {
	/** @override Props want to know when the hero (type A) touches them. */
	override checkAgainst = Entity.TYPE.A;
	/** @override One world unit per sprite pixel. */
	override scale = 1;
	/** Height of the bottom of the entity, in world units. */
	z0 = 0;
	/** The frames of the animation and the time each one is shown, in seconds. */
	frames: number[] = [0];
	frameTime = 0.12;
	/** How far the entity bobs up and down around `z0`, in world units. */
	bob = 0;
	/** Called while the hero touches the entity. */
	touch: (prop: Prop, hero: Entity) => void = () => {};

	/**
	 * Applies the settings, then centers the entity on a column of the play row.
	 *
	 * @override
	 * @param x - Map x of the center of the entity, in pixels.
	 * @param _y - Ignored.
	 * @param settings - Optional. `z0`, and whatever else differs from the class defaults.
	 */
	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x, PLAY_Y, settings);
		// Only now `size` is the one from the settings
		this.pos.x -= this.size.x / 2;
		this.pos.y -= this.size.y / 2;
		this.pos.z = this.z0;
		this.addAnim('idle', this.frameTime, this.frames);
	}

	/**
	 * Bobs, advances the animation and syncs the sprite; no physics.
	 *
	 * @override
	 */
	override update(): void {
		if (this.bob) { this.pos.z = this.z0 + Math.sin(Timer.time * 4 + this.pos.x) * this.bob; }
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
 * A wisp that hovers back and forth over the ground. Touching it costs a life, unless
 * the hero comes down on it from above - then it pops.
 */
class Wisp extends Prop {
	/** @override */
	override size = { x: 18, y: 12 };
	/** @override */
	override height = 18;
	/** @override */
	override scale = 0.9;
	/** @override The wisp sprite of the other examples. */
	override animSheet = wispSheet;
	/** @override */
	override frames = [0, 1, 2, 3, 4, 5];
	/** @override A dynamic point light: the wisp lights up the ground it hovers over. */
	override light = { r: 0.9, g: 0.4, b: 1.1, radius: 90 };
	/** How far it strays from where it was spawned, in pixels. */
	range = 80;
	/** Current direction on the map x axis: 1 or -1. */
	private dir = 1;
	/** Map x of the middle of its patrol (a `pos.x`), in pixels; set on the first update. */
	private home = NaN;

	/**
	 * Patrols with plain arithmetic instead of the plugin's physics.
	 *
	 * @override
	 */
	override update(): void {
		this.home = isNaN(this.home) ? this.pos.x : this.home;
		// updateQuad() compares with `last` to notice that the entity moved
		this.last.x = this.pos.x;
		this.pos.x += this.dir * 42 * this.world.system.tick;
		if (Math.abs(this.pos.x - this.home) > this.range) { this.dir = this.pos.x > this.home ? -1 : 1; }
		this.pos.z = this.z0 + 5 + Math.sin(Timer.time * 5 + this.home) * 3;
		super.update();
	}

	/**
	 * @override
	 * @param other - The hero.
	 */
	override check(other: Entity): void {
		if (other.vel.z >= 0 || other.pos.z < this.pos.z + 6) {
			S.loseLife();
			return;
		}
		// Stomped from above: the hero bounces off (higher while jump is held)
		other.vel.z = 3.6;
		for (let i = 0; i < 10; i++) {
			this.world.spawnEntity(Spark, this.pos.x + 9, PLAY_Y, { z0: this.pos.z + 9 });
		}
		S.sfx('pop');
		this.kill();
	}
}

/** The keys of the game, as created by `addKeys()`. */
type Keys = Record<'W' | 'A' | 'D' | 'UP' | 'LEFT' | 'RIGHT' | 'SPACE', Phaser.Input.Keyboard.Key>;

/**
 * @classdesc
 * "Wisp Climb" - a side view platformer.
 *
 * The level is a long strip of floor tiles and its HEIGHT MAP is the terrain: ground,
 * steps, pits, pillars and stairs are nothing but floor heights of one row of tiles.
 * As in the shmup example the camera looks at that row from the side, so map x is
 * screen x and the height z is screen y - but it is a perspective camera in a real 3D
 * world, so the hills behind the row and the water in front of it move in parallax.
 *
 * Unlike the shmup, the hero is moved by the plugin's own Entity physics, because it is
 * exactly what a platformer needs: `world.gravity` and `vel.z` for jumping and falling,
 * landing on the floor height (`standing`), and a collision trace that treats floors
 * more than `stepHeight` above the entity as walls (so a jump clears them). All of it
 * follows the height map as it changes: lifts and crumbling blocks are tweens that call
 * `world.setFloorHeight()`, and the hero rides or falls without extra code. Only two
 * things are added on top, see Hero: staying on a floor that moves down, and jump feel.
 * The wisps, which just hover on a fixed path, use plain arithmetic instead.
 *
 * Also shown: stairs (a ramp for the physics), entity checks with body heights (stomping
 * a wisp, jumping over spikes), entities configured through spawn settings, dynamic
 * lights, a sky panorama, fog and a Phaser Text HUD over the 3D view.
 */
export class PlatformScene extends DioramaScene {
	/** The keys the hero reads. */
	keys!: Keys;
	/** Plays a synthesized sound effect by name, see `createSfx()`. */
	sfx!: (name: string) => void;
	/** 'title' until Space is pressed, then 'play' until the game is 'won' or 'lost'. */
	state: 'title' | 'play' | 'won' | 'lost' = 'title';

	/** The player's entity. */
	private hero!: Hero;
	/** Number of gems collected and number of gems in the level. */
	private gems = 0;
	private totalGems = 0;
	/** Lives left; the game is lost at 0. */
	private lives = 3;
	/** Seconds played. */
	private clock = 0;
	/** Map x of the last checkpoint the hero stood on, in pixels. */
	private respawnX = 0;
	/** Columns of the crumbling blocks that are currently moving. */
	private readonly crumbling = new Set<number>();
	/** What the camera follows: map x and height, both smoothed. */
	private readonly cam = { x: 0, z: 0 };
	/** The line at the top of the screen. */
	private hud!: Phaser.GameObjects.Text;
	/** Title, win and game over text in the middle of the screen. */
	private banner!: Phaser.GameObjects.Text;

	constructor() {
		super('platform');
	}

	/**
	 * Sets up the plugin, the input and the HUD, then builds the level. Runs again on
	 * every restart of the scene (the plugin tears itself down on shutdown).
	 */
	create(): void {
		S = this;
		createPlatformTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: 50 });
		const world = diorama.world;
		this.sfx = createSfx(this);

		world.registerEntities({ Hero, Prop, Wisp, Spark });
		world.gravity = GRAVITY;
		// The panorama shows wherever there is no geometry: this level has no ceiling
		world.sky = new Sky(diorama.image('sky'));
		// The play row is 384 units from the camera: fog only dims what lies behind it
		diorama.renderer.setFog(0x0a1424, 400, 760);

		this.keys = this.input.keyboard!.addKeys('W,A,D,UP,LEFT,RIGHT,SPACE') as Keys;
		this.input.keyboard!.on('keydown-R', () => this.scene.restart());
		this.input.keyboard!.on('keydown-SPACE', () => {
			if (this.state === 'title') {
				this.state = 'play';
				this.banner.setText('');
			}
		});

		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f0f4ff', stroke: '#000', strokeThickness: 4 };
		// Below the demo page's navigation bar
		this.hud = this.add.text(12, 44, '', style);
		this.banner = this.add.text(this.scale.width / 2, 170, [
			'WISP CLIMB', '', 'A/D or arrows: run     Space/W/Up: jump (hold = higher)',
			'Stomp the wisps, mind spikes and pits, reach the flag', '', 'Press SPACE to start     R restarts'
		], { ...style, align: 'center' }).setOrigin(0.5);

		// A scene instance is reused when it restarts: reset all state here
		this.state = 'title';
		this.gems = this.totalGems = this.clock = 0;
		this.lives = 3;
		this.crumbling.clear();
		this.loadLevel();
	}

	/**
	 * Builds the level data from PIECES, loads it and spawns everything that is in it.
	 */
	private loadLevel(): void {
		const world = this.diorama.world;
		// Every tile is floor, lit ('*') along the play row and getting darker away from it
		const rows = Array.from({ length: ROWS }, (_, y) => (y === PLAY_ROW ? '*' : '.').repeat(WIDTH));
		const heights: Rect[] = [];
		const stairs: [number, number, number][] = [];
		GROUND.forEach((h, x) => {
			heights.push(
				// Scenery: far mountains, hills, and a ledge right behind the terrain
				[x, 0, x, 0, Math.round(9 + x * 0.15 + 3 * Math.sin(x * 0.23 + 2))],
				[x, 1, x, 1, Math.round(4 + x * 0.13 + 2.5 * Math.sin(x * 0.45))],
				[x, 2, x, 2, Math.max(h - 2, 0)],
				[x, PLAY_ROW, x, PLAY_ROW, h]
			);
			if (OBJECTS[x] === '>') { stairs.push([x, PLAY_ROW, STAIRS.EAST]); }
		});
		const { level } = buildLevel({
			map: rows, floorHeights: heights, stairs, tileset: 'platform-tiles', noCeiling: true,
			// No ceiling is drawn, but the height map still has one, 64 units above the
			// base floor by default: raise it far above the summit, out of the hero's way
			ceilingHeights: [[0, 0, WIDTH - 1, ROWS - 1, 60]]
		});

		// The floor tile of a raised tile also covers its sides: one material per row,
		// and special ones for the tiles that move
		const floor = level.layer.find(l => l.name === 'floor')!.data;
		floor.forEach((row, y) => row.fill(y < PLAY_ROW ? PTILE.STONE : y === PLAY_ROW ? PTILE.TURF : PTILE.DEEP));
		[...OBJECTS].forEach((ch, x) => {
			if (ch === 'L') { floor[PLAY_ROW][x] = PTILE.LIFT; }
			if (ch === 'C') { floor[PLAY_ROW][x] = PTILE.CRUMBLE; }
		});
		world.loadLevel(level);

		// Gems, spikes and the flag are all Props; the settings make the difference
		const gem = { animSheet: gemSheet, size: { x: 14, y: 12 }, height: 14, frames: [0, 1, 2, 1], bob: 2 };
		[...OBJECTS].forEach((ch, x) => {
			const cx = (x + 0.5) * TILESIZE, top = GROUND[x] * STEP;
			if (ch === 'g' || ch === 'G') {
				this.totalGems++;
				world.spawnEntity(Prop, cx, 0, {
					...gem, z0: top + (ch === 'g' ? 10 : 56), touch: (prop: Prop) => this.collect(prop)
				});
			}
			else if (ch === 'w') { world.spawnEntity(Wisp, cx, 0, { z0: top }); }
			else if (ch === '^') {
				world.spawnEntity(Prop, cx, 0, {
					animSheet: spikesSheet, size: { x: 52, y: 12 }, height: 10, z0: top, touch: () => this.loseLife()
				});
			}
			else if (ch === 'F') {
				world.spawnEntity(Prop, cx, 0, {
					animSheet: flagSheet, size: { x: 16, y: 12 }, height: 48, frames: [0, 1], frameTime: 0.25,
					light: { r: 1.2, g: 0.8, b: 0.5, radius: 110 }, z0: top, touch: () => this.win()
				});
			}
			else if (ch === 'L') {
				// A lift: the floor height of one tile, tweened up and down forever
				this.tweenTile(x, GROUND[x + 1] * STEP, {
					duration: 2400, ease: 'Sine.easeInOut', yoyo: true, repeat: -1, hold: 900, repeatDelay: 900
				});
			}
		});

		this.respawnX = (OBJECTS.indexOf('P') + 0.5) * TILESIZE;
		this.hero = world.spawnEntity(Hero, this.respawnX, 0);
		this.cam.x = limit(this.respawnX, VIEW_X, WIDTH * TILESIZE - VIEW_X);
		this.cam.z = this.hero.pos.z;
	}

	/**
	 * Runtime level editing: tweens the floor height of a tile of the play row. The
	 * plugin rebuilds the geometry around the tile on every change, and entities
	 * standing on it follow through their physics.
	 *
	 * @param tx - Tile column.
	 * @param to - The height to move the floor to, in world units.
	 * @param config - More properties for the Phaser tween (duration, ease, onComplete...).
	 */
	private tweenTile(tx: number, to: number, config: object): void {
		const world = this.diorama.world;
		const state = { h: world.heightMap!.floorAt(tx, PLAY_ROW) };
		this.tweens.add({
			targets: state, h: to, ...config,
			// Whole units are plenty; every change rebuilds the meshes around the tile
			onUpdate: () => world.setFloorHeight(tx, PLAY_ROW, Math.round(state.h))
		});
	}

	/**
	 * The hero stepped on a crumbling block: it sags, sinks into the pit below, and
	 * comes back after a while.
	 *
	 * @param tx - Tile column of the block.
	 */
	private crumble(tx: number): void {
		const top = GROUND[tx] * STEP;
		this.crumbling.add(tx);
		this.sfx('door');
		this.tweenTile(tx, top - 6, {
			duration: 380, ease: 'Bounce.easeOut',
			onComplete: () => this.tweenTile(tx, 0, {
				duration: 500, ease: 'Quad.easeIn',
				onComplete: () => this.tweenTile(tx, top, {
					delay: 2500, duration: 700, onComplete: () => this.crumbling.delete(tx)
				})
			})
		});
	}

	/**
	 * The hero touched a gem.
	 *
	 * @param gem - The gem to remove.
	 */
	private collect(gem: Prop): void {
		gem.kill();
		this.gems++;
		this.sfx('pickup');
	}

	/**
	 * Called by the hazards (and by the hero in a pit): takes a life and puts the hero
	 * back at the last checkpoint, or ends the game. Ignored while the hero blinks.
	 */
	loseLife(): void {
		const hero = this.hero;
		if (this.state !== 'play' || hero.safe.delta() < 0) { return; }
		this.lives--;
		this.sfx('hurt');
		this.cameras.main.shake(200, 0.01);
		this.diorama.world.flash(0xff5050, 0.4, 0.8); // Lights the whole 3D world up for a moment
		if (this.lives > 0) {
			hero.respawn(this.respawnX);
			return;
		}
		this.state = 'lost';
		hero.kill();
		this.sfx('boom');
		this.banner.setText(['GAME OVER', '', `Gems ${this.gems}/${this.totalGems}`, '', 'Press R to try again']);
	}

	/** The hero reached the flag. */
	private win(): void {
		if (this.state !== 'play') { return; }
		this.state = 'won';
		this.sfx('pickup');
		this.diorama.world.flash(0xfff0a0, 0.8, 1);
		this.banner.setText([
			'SUMMIT REACHED!', '', `Gems ${this.gems}/${this.totalGems}     Time ${this.clock.toFixed(1)} s`, '',
			'Press R to play again'
		]);
	}

	/**
	 * Runs after the plugin has updated the world: game rules that depend on where the
	 * hero stands, the camera and the HUD.
	 */
	override update(): void {
		const diorama = this.diorama, hero = this.hero;
		const tick = diorama.tick;
		const x = hero.pos.x + hero.size.x / 2, tx = Math.floor(x / TILESIZE);

		if (this.state === 'play') {
			this.clock += tick;
			if (hero.standing && OBJECTS[tx] === 'P') { this.respawnX = (tx + 0.5) * TILESIZE; }
			if (hero.standing && OBJECTS[tx] === 'C' && !this.crumbling.has(tx)) { this.crumble(tx); }
		}

		// The side view: the camera hangs over the water south of the strip and looks
		// north at it. It runs a little ahead of the hero and follows heights lazily
		const cam = this.cam;
		cam.x += (limit(x + hero.facing * 40, VIEW_X, WIDTH * TILESIZE - VIEW_X) - cam.x) * Math.min(1, tick * 4);
		cam.z += (hero.pos.z - cam.z) * Math.min(1, tick * 2.5);
		diorama.camera.setPosition(cam.x, CAMERA_Y, cam.z + EYE - TILESIZE / 2);
		diorama.camera.setRotation(-PITCH, 0, 0);

		const time = `${Math.floor(this.clock / 60)}:${String(Math.floor(this.clock % 60)).padStart(2, '0')}`;
		this.hud.setText(`GEMS ${this.gems}/${this.totalGems}   LIVES ${'♥'.repeat(this.lives)}   TIME ${time}`);
	}
}
