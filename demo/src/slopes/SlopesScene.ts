import * as Phaser from 'phaser';
import { AnimationSheet, limit, Sky, STAIRS } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createSlopesTextures } from './assets';
import { Boulder, Crate, GRAVITY, Hero, Mossback, Prop, type SlopesGame } from './entities';
import { buildTerrain, GROUND, OBJECTS, PLAY_ROW, PLAY_Y, STEP, WIDTH } from './terrain';

/** Map y of the camera of the side view, in pixels: 6 tiles south of the play row. */
const CAMERA_Y = PLAY_Y + 6 * TILESIZE;
/** Height of the camera's eye above the (smoothed) height of the hero, in world units. */
const EYE = 64;
/** How far the side view camera looks down, in radians. */
const PITCH = 0.1;
/** Half of the width the camera sees of the play row at its distance, in pixels. */
const VIEW_X = 318;
/** How far the camera runs ahead of a hero at full speed, in pixels. */
const LEAD = 130;
/** The debug camera: distance on the map and height above the hero, and its yaw. */
const DEBUG = { back: 250, up: 250, yaw: 0.55 };
/** localStorage key of the best time, in seconds. */
const BEST_KEY = 'slopes-best';

/** The keys of the game, as created by `addKeys()`. */
type Keys = Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SPACE', Phaser.Input.Keyboard.Key>;

/**
 * Formats a time for the HUD.
 *
 * @param seconds - The time in seconds.
 *
 * @returns The time as `m:ss.t`.
 */
function clockText(seconds: number): string {
	return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
}

/**
 * @classdesc
 * "Wisp Hills" - a side view momentum platformer on rolling hills.
 *
 * The example shows the plugin's RAMPS: a level layer named `ramps` (see terrain.ts)
 * turns floor tiles into smooth slopes between their own floor height and that of the
 * neighbour they point at. The plugin draws them as tilted quads with wedge shaped side
 * faces, `world.getFloorHeight()` follows them and the Entity physics walk on them. The
 * terrain uses them in every way: long gentle chains, steep single tiles, a crest, a V
 * valley, next to stairs, ending at a wall, and in all four directions in the scenery.
 *
 * On top of that the game adds momentum (see Hero in entities.ts): slopes speed the hero
 * up or slow it down, a crest taken at speed launches it, and curled up into a ball it
 * rolls like the boulder does. A lift shows runtime editing: `world.setFloorHeight()`
 * moves it, and the tile next to it is re-made with `world.setStairs(tx, ty, dir, true)`
 * on every step, as a ramp that always leads from the ground to the lift.
 *
 * As in the platformer example the camera looks at the strip from the side (map x =
 * screen x, height = screen y). T switches to a tilted view from above that shows how
 * the ramps are built. Also shown: `entity.flipX`, `quad.rotation` on a billboard,
 * `worldToScreen()` for a Phaser Text over an entity, dynamic lights, a tinted sky, fog.
 */
export class SlopesScene extends DioramaScene implements SlopesGame {
	/** 'title' until Space is pressed, then 'play' until the game is 'won' or 'lost'. */
	state: SlopesGame['state'] = 'title';
	/** The input the hero reads; filled from the keys in `update()`. */
	readonly pad = { dx: 0, jump: false, roll: false };
	/**
	 * Optional. Called after the keys were read and may change `pad`: lets a script play
	 * the game (the automated test of this example does).
	 */
	autopilot: ((pad: SlopesGame['pad']) => void) | null = null;
	/** The player's entity. */
	hero!: Hero;
	/** Plays a synthesized sound effect by name, see `createSfx()`. */
	sfx!: (name: string) => void;
	/** 0 = side view, 1 and 2 = the debug view from above, from the left and the right. */
	debug = 0;

	/** The keys of the game. */
	private keys!: Keys;
	/** Number of gems collected and number of gems in the level. */
	private gems = 0;
	private totalGems = 0;
	/** Lives left; the game is lost at 0. */
	private lives = 3;
	/** Seconds played. */
	private clock = 0;
	/** Best time so far in seconds, from localStorage; 0 = none. */
	private best = 0;
	/** Map x of the last checkpoint the hero touched, in pixels. */
	private respawnX = 0;
	/** The boulder, for the warning sign over it. */
	private boulder: Boulder | null = null;
	/** What the side view follows, smoothed: map x, height, and the look-ahead in pixels. */
	private readonly cam = { x: 0, z: 0, lead: 0 };
	/** HUD at the top left (gems, lives) and at the top right (time, speed). */
	private hudLeft!: Phaser.GameObjects.Text;
	private hudRight!: Phaser.GameObjects.Text;
	/** Title, win and game over text in the middle of the screen. */
	private banner!: Phaser.GameObjects.Text;
	/** A "!" that is kept over the rolling boulder with `worldToScreen()`. */
	private warning!: Phaser.GameObjects.Text;

	constructor() {
		super('slopes');
	}

	/**
	 * Sets up the plugin, the input and the HUD, then builds the level. Runs again on
	 * every restart of the scene (the plugin tears itself down on shutdown).
	 */
	create(): void {
		createSlopesTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: 50 });
		const world = diorama.world;
		this.sfx = createSfx(this);

		world.registerEntities({ Hero, Prop, Crate, Mossback, Boulder, Spark });
		world.gravity = GRAVITY;
		// The panorama shows wherever there is no geometry; `sky.color` tints it: dusk
		world.sky = new Sky(diorama.image('sky'));
		Object.assign(world.sky.color, { r: 1, g: 0.8, b: 0.9 });
		// The play row is 384 units from the camera: the fog only dims what lies behind
		// it. The 4th parameter is the strongest the fog gets (default 0.8)
		diorama.renderer.setFog(0x2a2444, 400, 800, 0.7);

		this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE') as Keys;
		this.input.keyboard!.on('keydown-R', () => this.scene.restart());
		this.input.keyboard!.on('keydown-T', () => { this.debug = (this.debug + 1) % 3; });
		this.input.keyboard!.on('keydown-SPACE', () => {
			if (this.state === 'title') {
				this.state = 'play';
				this.banner.setText('');
			}
		});

		// Phaser Game Objects are drawn over the 3D view. The top center stays free for
		// the demo switcher of the page
		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f4f0ff', stroke: '#000', strokeThickness: 4 };
		this.hudLeft = this.add.text(12, 10, '', style);
		this.hudRight = this.add.text(this.scale.width - 12, 10, '', { ...style, align: 'right' }).setOrigin(1, 0);
		this.warning = this.add.text(0, 0, '!', { ...style, fontSize: '30px', color: '#ff6060' }).setOrigin(0.5, 1);
		this.banner = this.add.text(this.scale.width / 2, 190, [
			'WISP HILLS', '', 'A/D or arrows: run     Space/W/Up: jump (hold = higher)',
			'S/Down: curl up and roll - downhill it gets FAST,', 'fast enough to break crates and to fly off a crest',
			'T: look at the ramps from above', '', 'Press SPACE to start     R restarts'
		], { ...style, align: 'center' }).setOrigin(0.5);

		// A scene instance is reused when it restarts: reset all state here
		this.state = 'title';
		this.gems = this.totalGems = this.clock = this.debug = 0;
		this.lives = 3;
		this.autopilot = null;
		try { this.best = Number(localStorage.getItem(BEST_KEY)) || 0; }
		catch { this.best = 0; } // Storage can be blocked; the game works without it
		this.loadLevel();
	}

	/**
	 * Loads the terrain and spawns everything that stands on it.
	 */
	private loadLevel(): void {
		const world = this.diorama.world;
		world.loadLevel(buildTerrain());

		const sheet = (name: string, w: number, h: number): AnimationSheet => new AnimationSheet(`slopes-${name}`, w, h);
		const gem = { animSheet: sheet('gem', 16, 16), size: { x: 14, y: 12 }, height: 14, frames: [0, 1, 2, 1], bob: 2 };
		const lantern = { animSheet: sheet('lantern', 16, 32), size: { x: 16, y: 12 }, height: 32 };
		let start = -1;
		[...OBJECTS].forEach((ch, tx) => {
			const x = (tx + 0.5) * TILESIZE;
			// The floor height follows ramps: things on a slope stand on its surface
			const top = world.getFloorHeight(x, PLAY_Y);
			if (ch === 'g' || ch === 'G') {
				this.totalGems++;
				world.spawnEntity(Prop, x, 0, {
					...gem, z0: top + (ch === 'g' ? 12 : 64),
					touch: (prop: Prop) => { prop.kill(); this.gems++; this.sfx('pickup'); }
				});
			}
			else if (ch === 'P') {
				start = start < 0 ? x : start;
				world.spawnEntity(Prop, x, 0, { ...lantern, z0: top, touch: (prop: Prop) => this.checkpoint(prop) });
			}
			else if (ch === '^') {
				world.spawnEntity(Prop, x, 0, {
					animSheet: sheet('spikes', 64, 16), size: { x: 50, y: 12 }, height: 10, z0: top, touch: () => this.loseLife()
				});
			}
			else if (ch === 's') {
				world.spawnEntity(Prop, x, 0, {
					animSheet: sheet('spring', 32, 16), size: { x: 28, y: 12 }, height: 10, z0: top,
					frames: [1, 1, 0], frameTime: 0.08, playOnce: true,
					touch: (prop: Prop, hero: Hero) => {
						if (hero.vel.z > 0) { return; }
						hero.bounce(7.4);
						prop.currentAnim!.rewind();
						this.sfx('missile');
					}
				});
			}
			else if (ch === 'F') {
				world.spawnEntity(Prop, x, 0, {
					animSheet: sheet('goal', 32, 48), size: { x: 16, y: 12 }, height: 48, z0: top, frames: [0, 1],
					light: { r: 0.5, g: 0.35, b: 0.3, radius: 90 }, touch: () => this.win()
				});
			}
			else if (ch === 'c' || ch === 'C') {
				for (let i = 0; i < (ch === 'c' ? 1 : 2); i++) { world.spawnEntity(Crate, x, 0, { z0: top + i * 24 }); }
			}
			else if (ch === 'm') { world.spawnEntity(Mossback, x, 0); }
			else if (ch === 'b') { this.boulder = world.spawnEntity(Boulder, x, 0); }
			else if (ch === 'L') {
				// The lift: a tween between two heights that moves the floor of its tile
				const lift = { h: (GROUND[tx] - 2) * STEP };
				this.moveLift(tx, lift.h);
				this.tweens.add({
					targets: lift, h: GROUND[tx + 1] * STEP, duration: 2600, ease: 'Sine.easeInOut',
					yoyo: true, repeat: -1, hold: 1300, repeatDelay: 1300,
					onUpdate: () => this.moveLift(tx, Math.round(lift.h))
				});
			}
		});

		this.respawnX = start;
		this.hero = world.spawnEntity(Hero, start, 0);
		this.cam.x = limit(start, VIEW_X, WIDTH * TILESIZE - VIEW_X);
		this.cam.z = this.hero.pos.z;
		this.cam.lead = 0;
	}

	/**
	 * Runtime level editing. Moves the floor of the lift tile, then re-makes the tile
	 * west of it as a ramp between the ground and the lift: while the lift is above the
	 * ground the ramp rises EAST from the ground level, below it the tile is lowered to
	 * the lift and rises WEST instead. The plugin rebuilds the meshes around both tiles
	 * (surface and wedge sides), and entities standing on them follow.
	 *
	 * @param tx - Tile column of the lift.
	 * @param h - New height of the lift, in world units.
	 */
	private moveLift(tx: number, h: number): void {
		const world = this.diorama.world;
		const ground = GROUND[tx - 2] * STEP;
		world.setFloorHeight(tx, PLAY_ROW, h);
		// A ramp tile's own floor height is the height of its LOW edge
		world.setFloorHeight(tx - 1, PLAY_ROW, Math.min(h, ground));
		// `true` = a smooth ramp instead of steps. A "ramp" that would not rise (lift
		// level with the ground) becomes a flat tile by itself
		world.setStairs(tx - 1, PLAY_ROW, h > ground ? STAIRS.EAST : STAIRS.WEST, true);
	}

	/**
	 * The hero touched a lantern: it becomes the place to respawn at.
	 *
	 * @param lantern - The lantern.
	 */
	private checkpoint(lantern: Prop): void {
		const x = lantern.pos.x + lantern.size.x / 2;
		if (lantern.anims.lit) { return; }
		// Frame 1 is the lit lantern; a `light` on an entity is a dynamic point light
		lantern.currentAnim = lantern.addAnim('lit', 1, [1]);
		lantern.light = { r: 1.1, g: 0.9, b: 0.4, radius: 100, z: 24 };
		if (x > this.respawnX) {
			this.respawnX = x;
			this.sfx('pickup');
		}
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

	/** The hero reached the goal: stores the best time. */
	private win(): void {
		if (this.state !== 'play') { return; }
		this.state = 'won';
		const record = !this.best || this.clock < this.best;
		if (record) {
			this.best = this.clock;
			try { localStorage.setItem(BEST_KEY, this.clock.toFixed(2)); }
			catch { /* No storage: the best time lasts until the page is closed */ }
		}
		this.sfx('pickup');
		this.diorama.world.flash(0xfff0a0, 0.8, 1);
		this.banner.setText([
			'HOME!', '', `Gems ${this.gems}/${this.totalGems}     Time ${clockText(this.clock)}`,
			record ? 'A new best time!' : `Best ${clockText(this.best)}`, '', 'Press R to play again'
		]);
	}

	/**
	 * Runs after the plugin has updated the world: reads the input for the next frame,
	 * moves the camera and updates the HUD.
	 */
	override update(): void {
		const diorama = this.diorama, hero = this.hero, k = this.keys, pad = this.pad;
		const tick = diorama.tick;

		pad.dx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
		pad.jump = k.SPACE.isDown || k.W.isDown || k.UP.isDown;
		pad.roll = k.S.isDown || k.DOWN.isDown;
		this.autopilot?.(pad);
		if (this.state === 'play') { this.clock += tick; }

		// The camera follows the hero's height lazily and runs ahead of it in the
		// direction it moves, the further the faster it is
		const cam = this.cam, x = hero.pos.x + hero.size.x / 2;
		cam.lead += (limit(hero.vel.x / hero.topSpeed, -1, 1) * LEAD - cam.lead) * Math.min(1, tick * 2.5);
		cam.x += (limit(x + cam.lead, VIEW_X, WIDTH * TILESIZE - VIEW_X) - cam.x) * Math.min(1, tick * 8);
		cam.z += (hero.pos.z - cam.z) * Math.min(1, tick * 3);
		if (!this.debug) {
			// The side view: from over the water, looking north at the strip
			diorama.camera.setPosition(cam.x, CAMERA_Y, cam.z + EYE - TILESIZE / 2);
			diorama.camera.setRotation(-PITCH, 0, 0);
		}
		else {
			// The debug view: from above and a little from the side, looking down at the
			// hero, so the surfaces and the wedge sides of the ramps can be inspected
			const yaw = this.debug === 1 ? DEBUG.yaw : -DEBUG.yaw;
			diorama.camera.setPosition(
				x + Math.sin(yaw) * DEBUG.back, PLAY_Y + Math.cos(yaw) * DEBUG.back, cam.z + DEBUG.up - TILESIZE / 2
			);
			diorama.camera.setRotation(-Math.atan2(DEBUG.up - 20, DEBUG.back), 0, yaw);
		}

		// A Phaser Text over a point of the 3D world: `worldToScreen()` gives the position
		// in the view (null if the point is behind the camera)
		const boulder = this.boulder;
		const p = boulder?.rolls ? diorama.worldToScreen(boulder.pos.x + 11, PLAY_Y, boulder.pos.z + 34) : null;
		this.warning.setVisible(!!p);
		if (p) { this.warning.setPosition(p.x, p.y); }

		this.hudLeft.setText(`GEMS ${this.gems}/${this.totalGems}   ${'♥'.repeat(this.lives)}`);
		this.hudRight.setText(
			`${this.best ? `BEST ${clockText(this.best)}   ` : ''}TIME ${clockText(this.clock)}\n` +
			`SPEED ${String(Math.round(Math.abs(hero.vel.x))).padStart(3)}${hero.rolling ? ' ●' : '  '}`
		);
	}
}
