import * as Phaser from 'phaser';
import { Animation, Sky } from 'phaser-diorama';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { Actor } from './actors';
import { JT, createWorldTextures } from './assets';
import { Battle, type Outcome } from './battle';
import { ENCOUNTERS, type GameState, type MapId, Rng, newGame } from './data';
import { pauseMenu } from './menus';
import { endingScreen, gameOverScreen, titleScreen } from './screens';
import { createSprites } from './sprites';
import { DIRS, Stage } from './stage';
import { interact, restoreParty } from './story';
import { type Action, Ui } from './ui';

/** Duration of one tile step of the hero, in milliseconds. */
const STEP_TIME = 170;
/** The camera while exploring: how far it looks down (radians) and its distance from the hero. */
export const EXPLORE_CAMERA = { pitch: 0.98, dist: 470 };
/** The actions by `KeyboardEvent.code`. */
const KEYS: Record<string, Action> = {
	ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right',
	KeyD: 'right', KeyZ: 'ok', Enter: 'ok', Space: 'ok', KeyX: 'cancel', Escape: 'cancel'
};
/** What the game is doing; decides who gets the keys and what the HUD shows. */
export type Mode = 'title' | 'explore' | 'dialog' | 'menu' | 'shop' | 'battle' | 'ending' | 'gameover';

/**
 * @classdesc
 * "Wisp Tale" - a small, complete role playing game in a diorama look: 2D sprites in a
 * 3D world. Explore a village and the wilds on a tile grid, talk, shop, open chests,
 * fight turn based battles on the very map you walk on, and bring the light back.
 *
 * This example is the showcase for sprite animation through Phaser's Animation Manager:
 * the character sheets are painted into canvas textures, their frames are added with
 * `texture.add()`, the walk cycles are created with `this.anims.create()` (sprites.ts)
 * and played on entities with `entity.addAnimFromPhaser()`; `entity.flipX` mirrors the
 * side view for walking left (actors.ts).
 *
 * Other plugin features shown (the files of this folder each explain their part):
 *  - maps.ts: two maps from ASCII + heights: raised blocks, a terrace reached over
 *    chained `ramps`, sunken water, houses made of wall tiles
 *  - stage.ts: switching maps with `diorama.loadLevel()` (here behind a Phaser camera
 *    fade), lanterns with `entity.light`, gates opened with `world.setFloorHeight()`,
 *    `world.ambient` + `sky.color` + fog that turn from dusk to day when the boss
 *    falls, speech markers placed with `diorama.worldToScreen()`
 *  - actors.ts: billboards that lean towards the tilted camera
 *    (`tile.quad.rotation[0]`), roofs built from Quads
 *  - battle.ts: the loaded world reused as the battlefield, with a HUD anchored to
 *    world points
 *  - here: the tilted follow camera, grid movement with Phaser tweens, animated tiles
 *    (`world.backgroundAnims`), a sky
 *
 * The scene is a state machine (`mode`). Story (story.ts), menus (menus.ts) and battles
 * are async functions that await dialogs, menus and tweens (ui.ts). The URL parameter
 * `?seed=N` makes encounters and damage repeatable.
 *
 * Controls: arrows / WASD walk (hold to keep walking), Z / Enter / Space talk and
 * confirm, X / Esc cancel and open the pause menu, R restarts on the title and the end
 * screens.
 */
export class JrpgScene extends DioramaScene {
	/** Plays a synthesized sound effect by name. */
	sfx!: (name: string) => void;
	/** The windows: dialog box, menus, floating texts. */
	ui!: Ui;
	/** The random numbers of encounters and battles. */
	rng!: Rng;
	/** Party, bag, story flags and position: everything that is saved. */
	state!: GameState;
	/** The loaded map and everything on it: props, people, the hero. */
	stage!: Stage;
	/** What the game is doing. */
	mode: Mode = 'title';
	/** The battle that is being fought, or null. */
	battle: Battle | null = null;
	/** The point the camera looks at (map position and height), its pitch and its distance. */
	readonly cam = { x: 0, y: 0, z: 0, ...EXPLORE_CAMERA };
	/** True while the camera follows the hero; off during battles, the title and the ending. */
	follow = true;
	/** True while the hero is tweened from one tile to the next. */
	private stepping = false;
	/** True while a story script, a menu or a battle runs; the hero does not react to keys. */
	private scripting = false;
	/** Steps left until the next random encounter. */
	private stepsToFight = 0;
	/** The keys that move the hero, polled every frame so that holding one keeps walking. */
	private moveKeys!: Record<string, Phaser.Input.Keyboard.Key>;
	/** `timeStamp` of the last key event that was handled, to skip events Phaser reports twice. */
	private lastKey = 0;
	/** Top left: the name of the map and the gold. */
	private hud!: Phaser.GameObjects.Text;
	/** Top right: the keys, shown while exploring. */
	private help!: Phaser.GameObjects.Text;

	/**
	 * Registers the scene under the key `jrpg`.
	 */
	constructor() {
		super('jrpg');
	}

	/**
	 * Sets up the plugin, the textures, the input and the UI, then shows the title in
	 * front of the village. Resets all state: the same scene instance is reused on a
	 * restart.
	 */
	create(): void {
		createWorldTextures(this);
		createSprites(this);
		const diorama = setupDiorama(this.diorama, { fov: 50 });
		const world = diorama.world;
		world.sky = new Sky(diorama.image('jrpg-sky'));
		// Tile animations: per tileset, by 0-based tile, with 0-based frames
		const loop = (tile: number, frames: number, time: number): [number, Animation] =>
			[tile - 1, new Animation(null, time, Array.from({ length: frames }, (_, i) => tile - 1 + i))];
		world.backgroundAnims = { 'jrpg-tiles': Object.fromEntries([loop(JT.WATER, 3, 0.35), loop(JT.BASIN, 3, 0.18), loop(JT.RUNE, 2, 0.5)]) };

		this.sfx = createSfx(this);
		this.ui = new Ui(this, this.sfx);
		const seed = Number(new URLSearchParams(window.location.search).get('seed'));
		this.rng = new Rng(Number.isFinite(seed) && seed ? seed : Date.now());
		this.stage = new Stage(this);
		this.battle = null;
		this.stepping = this.scripting = false;
		this.cameras.main.setZoom(1);

		const keyboard = this.input.keyboard!;
		keyboard.addCapture('UP,DOWN,LEFT,RIGHT,SPACE'); // Keep the page from scrolling
		this.moveKeys = keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as Record<string, Phaser.Input.Keyboard.Key>;
		keyboard.on('keydown', (event: KeyboardEvent) => {
			// Phaser dispatches its key queue again when several key events arrive within one
			// frame; a menu must not move twice, so every event counts only once
			if (event.timeStamp <= this.lastKey) { return; }
			this.lastKey = event.timeStamp;
			this.onKey(event.code, event.repeat);
		});

		this.hud = this.ui.label(null, 14, 10, '', 16);
		this.help = this.ui.label(null, 946, 10, 'ARROWS / WASD walk     Z talk     X menu', 13).setOrigin(1, 0);
		this.state = newGame();
		this.mode = 'title';
		this.loadMap('village', 8, 12, 0);
		void titleScreen(this);
	}

	/**
	 * Handles a key press: R restarts on the title and the end screens, everything else
	 * goes to the open window, or talks / opens the pause menu while exploring.
	 *
	 * @param code - `KeyboardEvent.code` of the key.
	 * @param repeat - True for the automatic repeats of a key that is held down.
	 */
	private onKey(code: string, repeat: boolean): void {
		const action = KEYS[code];
		if (code === 'KeyR' && ['title', 'ending', 'gameover'].includes(this.mode)) { this.scene.restart(); }
		else if (!action || (repeat && (action === 'ok' || action === 'cancel'))) { return; }
		else if (this.ui.busy) { this.ui.key(action); }
		else if (this.mode === 'explore' && !this.stepping && !this.scripting) {
			if (action === 'ok') { this.talk(); }
			if (action === 'cancel') { void this.script(() => pauseMenu(this), 'menu'); }
		}
	}

	/**
	 * Runs a story script, a menu or anything else that takes over from exploring, and
	 * returns to exploring when it is done (unless it ended the game).
	 *
	 * @param run - The async function to run.
	 * @param mode - The mode while it runs. Default `dialog`.
	 */
	async script(run: () => Promise<unknown>, mode: Mode = 'dialog'): Promise<void> {
		if (this.scripting) { return; }
		this.scripting = true;
		this.mode = mode;
		this.stage.hero.pose(this.stage.hero.facing, false);
		this.state.facing = this.stage.hero.facing; // A save made by the script remembers it
		await run();
		this.scripting = false;
		if (this.mode === mode || this.mode === 'shop') { this.mode = 'explore'; }
	}

	/**
	 * Loads a map (see `Stage.load()`), puts the camera on the hero and resets the walk.
	 *
	 * @param id - Which map.
	 * @param x - Tile column of the hero. Default: where one arrives from the other map.
	 * @param y - Tile row of the hero.
	 * @param facing - Direction the hero looks in.
	 */
	loadMap(id: MapId, x?: number, y?: number, facing?: number): void {
		this.tweens.killAll(); // Steps and pacing people of the old map
		this.stage.load(id, x, y, facing);
		const hero = this.stage.hero;
		hero.hidden = this.mode === 'title';
		this.stepping = false;
		this.stepsToFight = this.rng.int(7, 12);
		Object.assign(this.cam, { x: hero.cx, y: hero.cy, z: this.diorama.world.getFloorHeight(hero.cx, hero.cy), ...EXPLORE_CAMERA });
		this.follow = true;
	}

	/**
	 * Turns the hero and, if the way is free, walks one tile: the logical position
	 * changes at once, the sprite is tweened after it.
	 *
	 * @param dir - Facing to move in, an index into `DIRS`.
	 */
	private step(dir: number): void {
		const hero = this.stage.hero;
		if (!this.stage.canWalk(hero.gx, hero.gy, dir)) {
			hero.pose(dir, false);
			return;
		}
		this.stepping = true;
		hero.gx += DIRS[dir][0];
		hero.gy += DIRS[dir][1];
		hero.pose(dir, true); // The walk cycle is a Phaser animation; left is the mirrored side view
		this.tweens.add({ targets: hero, tx: hero.gx, ty: hero.gy, duration: STEP_TIME, onComplete: () => this.arrive() });
	}

	/** The hero reached a tile: leave the map on an exit, count down to the next encounter. */
	private arrive(): void {
		const state = this.state, { hero, map } = this.stage;
		this.stepping = false;
		state.x = hero.gx;
		state.y = hero.gy;
		state.steps++;
		const ch = map.cells[hero.gy][hero.gx];
		if (ch === '>' || ch === '<') {
			void this.script(() => this.fade(() => this.loadMap(map.id === 'village' ? 'wilds' : 'village')));
		}
		// Monsters roam the wilds until the boss is gone, but not the lair and not the way in
		else if (map.id === 'wilds' && !state.flags.boss && ch !== 'l' && hero.gx > 3 && --this.stepsToFight <= 0) {
			this.stepsToFight = this.rng.int(8, 13);
			void this.script(() => this.fight(this.rng.pick(ENCOUNTERS[hero.gy <= 12 ? 'deep' : 'near'])));
		}
	}

	/** Talks to the person or uses the thing on the tile in front of the hero. */
	private talk(): void {
		const stage = this.stage, hero = stage.hero;
		const x = hero.gx + DIRS[hero.facing][0], y = hero.gy + DIRS[hero.facing][1];
		const person = stage.personAt(x, y);
		const target = person ?? stage.things.get(`${x},${y}`);
		if (!target || target.thing.kind === 'exit') { return; }
		// An open gate is just floor
		if (target.thing.kind === 'gate' && stage.floorAt(x, y) < 8) { return; }
		// People turn to face the hero
		if (person?.sprite instanceof Actor) { person.sprite.pose((hero.facing + 2) % 4, false); }
		void this.script(() => interact(this, target.thing));
	}

	/**
	 * Fights a battle on the map: a flash and a zoom, then the camera swings to a flat
	 * spot near the hero where the `Battle` lines up both sides.
	 *
	 * @param group - Monster ids, one to four.
	 * @param boss - True for a fixed fight that cannot be fled. Default false.
	 *
	 * @returns A promise of the outcome. After a defeat the game over screen has already
	 * run when it resolves.
	 */
	async fight(group: string[], boss = false): Promise<Outcome> {
		const before = this.mode;
		this.mode = 'battle';
		this.sfx('shotgun');
		// Phaser camera effects work on the view like on any other Game Object
		this.cameras.main.flash(350, 255, 255, 255);
		await this.tween({ targets: this.cameras.main, zoom: 1.6, duration: 380, ease: 'Quad.easeIn' });
		this.cameras.main.setZoom(1);

		// Clear the stage: the party and the monsters are spawned by the battle itself
		const stage = this.stage, spot = stage.findSpot();
		stage.setBattle(spot, true);
		this.follow = false;
		this.battle = new Battle(this, group, boss, spot);
		const outcome = await this.battle.run();
		this.battle = null;
		if (outcome === 'lose') {
			await gameOverScreen(this);
			return outcome;
		}
		stage.setBattle(spot, false);
		await this.swingCamera({ x: stage.hero.cx, y: stage.hero.cy, ...EXPLORE_CAMERA }, 600);
		this.follow = true;
		this.mode = before;
		return outcome;
	}

	/** Restores HP and MP of the whole party. */
	healParty(): void {
		restoreParty(this.state);
		this.sfx('pickup');
	}

	/** Kindles the Glowwell: the last story flag and the ending screen. */
	async showEnding(): Promise<void> {
		this.state.flags.lit = true;
		await endingScreen(this);
	}

	/**
	 * Fades the view to black, runs a function and fades back in.
	 *
	 * @param run - Called while the screen is black, e.g. to load another map.
	 *
	 * @returns A promise that resolves when the view is visible again.
	 */
	fade(run: () => void): Promise<void> {
		const camera = this.cameras.main;
		return new Promise(resolve => {
			camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
				run();
				camera.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => resolve());
				camera.fadeIn(300, 0, 0, 0);
			});
			camera.fadeOut(300, 0, 0, 0);
		});
	}

	/**
	 * Waits.
	 *
	 * @param ms - Milliseconds of game time.
	 *
	 * @returns A promise that resolves after that time.
	 */
	wait(ms: number): Promise<void> {
		return new Promise(resolve => { this.time.delayedCall(ms, resolve); });
	}

	/**
	 * Runs a Phaser tween.
	 *
	 * @param config - The tween configuration; its `onComplete` is replaced.
	 *
	 * @returns A promise that resolves when the tween completes.
	 */
	tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
		return new Promise(resolve => { this.tweens.add({ ...config, onComplete: () => resolve() }); });
	}

	/**
	 * Moves the camera to a new look-at point, pitch and distance.
	 *
	 * @param to - The new values of `cam`; the height follows the floor at the point.
	 * @param ms - Duration in milliseconds.
	 *
	 * @returns A promise that resolves when the camera has arrived.
	 */
	swingCamera(to: { x: number; y: number; pitch: number; dist: number }, ms: number): Promise<void> {
		const z = this.diorama.world.getFloorHeight(to.x, to.y);
		return this.tween({ targets: this.cam, ...to, z, duration: ms, ease: 'Sine.easeInOut' });
	}

	/**
	 * Walks the hero while a direction key is held, moves the camera and places the
	 * speech markers and the battle HUD over their world points.
	 *
	 * @override
	 */
	override update(): void {
		const diorama = this.diorama, hero = this.stage.hero, cam = this.cam;
		this.ui.update();
		const exploring = this.mode === 'explore' && !this.scripting && !this.ui.busy;
		if (exploring && !this.stepping) {
			const k = this.moveKeys;
			const dir = k.DOWN.isDown || k.S.isDown ? 0 : k.LEFT.isDown || k.A.isDown ? 1 : k.UP.isDown || k.W.isDown ? 2 : k.RIGHT.isDown || k.D.isDown ? 3 : -1;
			if (dir >= 0) { this.step(dir); }
			else if (hero.walking) { hero.pose(hero.facing, false); }
		}

		if (this.follow) {
			// Ease the look-at point towards the hero
			const k = Math.min(1, diorama.tick * 7);
			cam.x += (hero.cx - cam.x) * k;
			cam.y += (hero.cy - cam.y) * k;
			cam.z += (hero.pos.z - cam.z) * k;
		}
		// The camera sits south of the point it looks at, `dist` away along its view
		// direction. Its height is in GL space: half a tile below the height above the floor.
		diorama.camera.setPosition(cam.x, cam.y + Math.cos(cam.pitch) * cam.dist, cam.z + Math.sin(cam.pitch) * cam.dist - TILESIZE / 2);
		diorama.camera.setRotation(-cam.pitch, 0, 0);

		this.stage.updateMarkers();
		this.battle?.update();
		const walking = this.mode === 'explore' || this.mode === 'dialog';
		this.hud.setText(walking ? `${this.stage.map.name}     Gold ${this.state.gold}` : '');
		this.help.setVisible(walking);
	}

	/**
	 * A summary of the game for the browser console and for automated play-throughs:
	 * `window.demo.game.scene.getScene('jrpg').snapshot()`.
	 *
	 * @returns Mode, position, story and what the open windows show.
	 */
	snapshot(): Record<string, unknown> {
		const { state, ui, battle } = this, hero = this.stage.hero;
		const brief = (f: { name: string; hp: number; mp: number; stats: { hp: number }; status: object; phase: number }): object =>
			({ name: f.name, hp: f.hp, mp: f.mp, max: f.stats.hp, status: Object.keys(f.status), phase: f.phase });
		return {
			mode: this.mode, map: this.stage.map.id, x: hero.gx, y: hero.gy, facing: hero.facing, flipX: hero.flipX,
			anim: Object.keys(hero.anims).find(name => hero.anims[name] === hero.currentAnim),
			stepping: this.stepping, scripting: this.scripting, state,
			dialog: { ...ui.dialog }, menu: ui.activeMenu && { index: ui.activeMenu.index, items: ui.activeMenu.items },
			battle: battle && {
				active: battle.active?.name ?? null, targets: battle.targets?.map(f => f.name) ?? null, targetIndex: battle.targetIndex,
				party: battle.party.map(brief), foes: battle.foes.map(brief)
			}
		};
	}
}
