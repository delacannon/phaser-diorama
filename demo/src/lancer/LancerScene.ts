import * as Phaser from 'phaser';
import { Animation, type PointLight, Sky } from 'phaser-diorama';
import { setupDiorama } from '../game';
import { DioramaScene } from '../scenes/DioramaScene';
import { createLancerAssets } from './assets';
import { BOSS_TRACK, Chip, ENDING_TRACK, FINAL_BOSS_TRACK, TITLE_TRACK } from './audio';
import { type Boss, BOSSES } from './bosses';
import {
	Actor, CAM_Y, clamp, explode, EYE, FOV, LAYER, PLAY_ROW, PLAY_Y, RESOLUTION, setScene, TOP, TS, VIEW_X
} from './core';
import { type Bullet, type Foe, Item, ITEM, ITEM_NAMES, Medal, rank } from './foes';
import { updateDecor } from './decor';
import type { Block } from './enemies';
import { createLancerFont, HUD_KEY, PixelText, WaveText } from './font';
import { Burst, Halo, OptionPod, type PShot, Ship, WEAPON } from './player';
import { buildStage, type Col, STAGES, type Wave } from './stages';

/** Timing of the stage intro, seconds: out of hyperspace, title shown, play begins. */
const INTRO = { out: 1.3, title: 1.6, end: 4.4 };

type State = 'title' | 'intro' | 'play' | 'warning' | 'boss' | 'clear' | 'continue' | 'gameover' | 'name' | 'ending';

interface Input {
	x: number;
	y: number;
	fire: boolean;
	beam: boolean;
	haloPressed: boolean;
}

interface Score { name: string; score: number; stage: number }

const SCORES_KEY = 'lancer-scores';
const EXTENDS = [50000, 150000];
/** Difficulties: how many continues the player is allowed (3 lives per credit, always). */
const DIFFICULTIES = [{ name: 'HARD', continues: 0 }, { name: 'MEDIUM', continues: 3 }, { name: 'EASY', continues: 6 }];
const BOSS_TIME = 100;
const CHAIN_TIME = 2.5;
const WEAPON_NAMES = ['VULCAN', 'LANCE', 'RIPPLE'];
const WEAPON_COLORS = ['#ff6a50', '#60b8ff', '#70e050'];

/**
 * @classdesc
 * "Nova Lancer" - a horizontal arcade shoot 'em up in five stages.
 *
 * The plugin draws each stage as a real 3D strip seen from the side: the terrain of the
 * play row is its height map (with ramps for organic slopes), the rows behind it are
 * scenery with true parallax, the sky is a flat backdrop where there is no ceiling, and
 * crushers move by changing ceiling heights at runtime. Everything that plays is an
 * Actor in the vertical plane through the play row (core.ts); collisions are tested
 * here, in `collide()`.
 */
export class LancerScene extends DioramaScene {
	// --- Read by the actors
	dt = 0;
	camX = 0;
	scrollSpeed = 0;
	playing = false;
	ctrl: Input = { x: 0, y: 0, fire: false, beam: false, haloPressed: false };
	foes: Foe[] = [];
	/** Breakable blocks: terrain for the ship and enemy bullets. */
	blocks: Block[] = [];
	bullets: Bullet[] = [];
	shots: PShot[] = [];
	items: Item[] = [];
	medals: Medal[] = [];
	options: OptionPod[] = [];
	halo: Halo | null = null;
	ship: Ship | null = null;
	charge = 0;
	weapon: number = WEAPON.VULCAN;
	weaponLv = 0;
	missileLv = 0;
	speedLv = 1;
	rankLevel = 0;
	/** `?god` in the URL: the ship cannot be destroyed (for testing). */
	god = false;

	// --- Game state
	private state: State = 'title';
	stage = 0;
	private cols: Col[] = [];
	private waves: Wave[] = [];
	private endX = 0;
	private score = 0;
	private hiScore = 0;
	private lives = 3;
	private nextExtend = 0;
	private chain = 0;
	private chainTime = 0;
	private bestChain = 0;
	/** Capsules collected towards weapon level 3. */
	private weaponXp = 0;
	private deaths = 0;
	private credits = 0;
	private difficulty = 1;
	private continuesLeft = 0;
	private boss: Boss | null = null;
	private bossClock = 0;
	private respawn = -1;
	private stateTime = 0;
	private paused = false;
	private slowmo = 0;
	private shakeTime = 0;
	private shakeAmp = 0;
	private flares: { l: PointLight; ttl: number; max: number }[] = [];
	private scores: Score[] = [];
	private chip!: Chip;

	// --- Input
	private keys!: Record<string, Phaser.Input.Keyboard.Key>;
	private pressed = new Set<string>();

	// --- HUD
	private hud!: Phaser.GameObjects.Graphics;
	/** `?hitbox`: draws every hit box (debug). */
	private showHits = false;
	/** Lives the HUD last showed, to flash on a change. */
	private shownLives = -1;
	private livesFlash: { t: number; gain: boolean } | null = null;
	private overlay!: Phaser.GameObjects.Graphics;
	private texts: Record<string, PixelText | WaveText> = {};
	private nameEntry = { letters: [0, 0, 0], pos: 0 };

	constructor() {
		super('lancer');
	}

	create(): void {
		setScene(this);
		createLancerAssets(this);
		const diorama = setupDiorama(this.diorama, { fov: FOV, resolution: RESOLUTION });
		diorama.world.registerEntities({});
		this.chip = new Chip((this.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined);
		this.chip.loadSoundtrack();

		this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,Z,X,C,J,K,L,SPACE,ENTER,SHIFT') as Record<string, Phaser.Input.Keyboard.Key>;
		this.input.keyboard!.on('keydown', (e: KeyboardEvent) => {
			this.pressed.add(e.code);
			if (e.code === 'KeyM') { this.chip.toggleMute(); }
			if (e.code === 'KeyP' || e.code === 'Escape') { this.togglePause(); }
			// Debug: 1-5 jump straight to that stage at any time (on the title they start a game)
			const n = /^Digit([1-5])$/.exec(e.code);
			if (n && this.state !== 'title' && this.state !== 'name') { this.debugStage(Number(n[1]) - 1); }
		});
		this.input.on('pointerdown', () => this.pressed.add('Pointer'));

		this.scores = this.loadScores();
		this.hiScore = this.scores[0]?.score ?? 50000;
		this.createHud();

		this.events.on(Phaser.Scenes.Events.PRE_UPDATE, this.preUpdate, this);
		this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
			this.events.off(Phaser.Scenes.Events.PRE_UPDATE, this.preUpdate, this);
			this.chip.stop();
		});

		const q = new URLSearchParams(location.search);
		this.god = q.has('god');
		this.showHits = q.has('hitbox');
		const s = Number(q.get('stage'));
		if (s >= 1 && s <= 5) {
			this.startGame(s - 1);
			// `?boss`: skip to the boss of the stage (for testing)
			if (q.has('boss')) { this.camX = this.endX - 40; this.waves = []; this.stateTime = 3; }
			// `?at=N`: start at tile column N (for testing)
			const at = Number(q.get('at'));
			if (at > 0) { this.camX = at * TS; this.waves = this.waves.filter(w => w.at > this.camX + VIEW_X); this.stateTime = 3; }
		}
		else { this.toTitle(); }
	}

	// -------------------------------------------------------------------------
	// Flow

	private toTitle(): void {
		this.state = 'title';
		this.stateTime = 0;
		this.loadStage(0, true);
		this.chip.play(TITLE_TRACK);
	}

	private startGame(stage: number): void {
		this.score = 0;
		this.lives = 3;
		this.nextExtend = 0;
		this.credits = 1;
		this.continuesLeft = DIFFICULTIES[this.difficulty].continues;
		this.weapon = WEAPON.VULCAN;
		// Stage select gives a fair loadout
		this.weaponLv = Math.min(stage, 2);
		this.weaponXp = 0;
		this.missileLv = stage >= 2 ? 1 : 0;
		this.speedLv = stage >= 1 ? 2 : 1;
		this.bestChain = 0;
		this.startStage(stage, stage > 0 ? Math.min(stage, 2) : 0, stage >= 3);
		this.chip.sfx('start');
	}

	/** Debug jump to a stage: keeps score and power, resets lives to 3. */
	private debugStage(stage: number): void {
		if (this.paused) { this.togglePause(); }
		this.time.timeScale = 1;
		this.slowmo = 0;
		this.lives = Math.max(this.lives, 3);
		this.boss = null;
		this.startStage(stage);
		this.banner(`DEBUG  STAGE ${stage + 1}`, '#80ffff', 900);
	}

	private startStage(stage: number, options = -1, halo = false): void {
		const keepOptions = options < 0 ? this.options.length : options;
		const keepHalo = halo || !!this.halo;
		this.loadStage(stage, false);
		this.state = 'intro';
		this.stateTime = 0;
		this.deaths = 0;
		this.chain = 0;
		this.spawnShip(true);
		for (let i = 0; i < keepOptions; i++) { this.addOption(); }
		if (keepHalo) { this.addHalo(); }
		this.chip.play(STAGES[stage].music);
	}

	/** Loads the level of a stage and resets the world. */
	private loadStage(stage: number, demo: boolean): void {
		const def = STAGES[stage];
		this.stage = stage;
		this.rankLevel = Math.min(3, stage);
		rank.speed = 1 + stage * 0.07;
		const built = buildStage(def, stage);
		const world = this.diorama.world;
		world.backgroundAnims = { [def.tiles]: { 3: new Animation(null, def.anim, [3, 4, 5, 4]) } };
		world.loadLevel(built.level);
		const sky = new Sky(this.diorama.image(def.sky));
		sky.repeat = 360 / this.diorama.horizontalFov();
		sky.visibleHeight = 1;
		world.sky = sky;
		world.clearColor = def.clear;
		this.diorama.renderer.setFog(def.fog[0], 430, 1100, 0.85);
		world.lights = [];
		this.flares = [];
		this.cols = built.cols;
		this.waves = demo ? [] : built.waves;
		this.endX = (def.length - 8) * TS;
		this.camX = VIEW_X + 10;
		this.foes = []; this.blocks = []; this.bullets = []; this.shots = []; this.items = []; this.medals = [];
		this.options = []; this.halo = null; this.ship = null;
		this.boss = null;
		this.respawn = -1;
		this.charge = 0;
	}

	private spawnShip(flyIn: boolean): void {
		const ship = this.diorama.world.spawnEntity(Ship, this.camX - 90, 0, { z: EYE });
		ship.lx = flyIn ? -VIEW_X - 30 : -90;
		this.ship = ship;
		for (const o of this.options) { o.x = ship.x; o.z = ship.z; }
		if (this.halo) { this.halo.state = 'return'; }
	}

	private addOption(): void {
		if (this.options.length >= 2) { return; }
		const ship = this.ship;
		this.options.push(this.diorama.world.spawnEntity(OptionPod, ship?.x ?? this.camX, 0, { z: ship?.z ?? EYE, index: this.options.length }));
	}

	private addHalo(): void {
		if (this.halo) { return; }
		const ship = this.ship;
		this.halo = this.diorama.world.spawnEntity(Halo, (ship?.x ?? this.camX) + 40, 0, { z: ship?.z ?? EYE });
		this.halo.state = 'return';
	}

	// -------------------------------------------------------------------------
	// Called by the actors

	sfx(name: string): void {
		this.chip.sfx(name);
	}

	floorAt(x: number): number {
		const xx = clamp(x, 0, this.cols.length * TS - 1);
		return this.diorama.world.getFloorHeight(xx, PLAY_Y);
	}

	ceilAt(x: number): number {
		const c = this.cols[Math.floor(clamp(x, 0, this.cols.length * TS - 1) / TS)];
		if (!c || c.open) { return TOP + 60; }
		return this.diorama.world.getCeilingHeight(clamp(x, 0, this.cols.length * TS - 1), PLAY_Y);
	}

	/** True over a lava column of the magma stage. */
	lavaAt(x: number): boolean {
		const c = this.cols[Math.floor(clamp(x, 0, this.cols.length * TS - 1) / TS)];
		return this.stage === 2 && !!c && c.ftile === 4;
	}

	/** A warning banner from the stage script. */
	notice(text: string, color: string): void {
		this.banner(text, color, 1400);
		this.chip.sfx('warning');
	}

	/** The dive of the crystal stage begins. */
	dive(): void {
		this.banner('DIVE!', '#80ffff', 1200);
		this.chip.sfx('dive');
		this.flash(0x80ffff, 0.4, 0.8);
	}

	solidAt(x: number, z: number): boolean {
		return this.groundAt(x, z) || this.blocks.some(b => !b._killed && b.contains(x, z));
	}

	/** True inside the level's terrain (without the breakable blocks). */
	groundAt(x: number, z: number): boolean {
		return z < this.floorAt(x) || z > this.ceilAt(x);
	}

	angleToShip(x: number, z: number): number {
		const s = this.ship;
		return s ? Math.atan2(s.z - z, s.x - x) : Math.PI;
	}

	nearestFoe(x: number, z: number): Foe | null {
		let best: Foe | null = null, bd = Infinity;
		for (const f of this.foes) {
			if (f._killed || !f.shootable || f.armored || !f.onScreen(-6)) { continue; }
			const d = Math.hypot(f.x - x, f.z - z);
			if (d < bd) { bd = d; best = f; }
		}
		return best;
	}

	/** How far through the current stage the scroll is, 0..1. */
	private progress(): number {
		return clamp((this.camX - VIEW_X) / Math.max(1, this.endX - VIEW_X), 0, 1);
	}

	/**
	 * The most power the player may hold at this point of the game: it grows with the
	 * stage and with the progress through it, so a strong ship has to be earned.
	 */
	private caps(): { weapon: number; missile: number; speed: number; options: number; halo: boolean } {
		const s = this.stage, p = this.progress();
		return {
			weapon: s === 0 ? (p < 0.45 ? 1 : 2) : s === 1 ? (p < 0.5 ? 2 : 3) : 3,
			missile: s === 0 ? (p < 0.3 ? 0 : 1) : 2,
			speed: s === 0 ? 3 : 4,
			options: s === 0 ? (p < 0.35 ? 0 : 1) : s === 1 ? (p < 0.5 ? 1 : 2) : 2,
			halo: s >= 2 || (s === 1 && p >= 0.6)
		};
	}

	/**
	 * The kind of a capsule about to drop: a weighted random pick among the upgrades
	 * the player lacks and may have now (see `caps()`), favoring `hint` (the stage
	 * script's suggestion, or -1). With nothing left to earn, a weapon capsule (points).
	 */
	pickDrop(hint = -1): number {
		const c = this.caps();
		const w: [number, number][] = [];
		if (this.weaponLv < c.weapon) { w.push([this.weapon, this.weaponLv === 0 ? 6 : 3]); }
		if (this.weaponLv > 0) { w.push([(this.weapon + 1 + Math.floor(Math.random() * 2)) % 3, 0.6]); }
		if (this.speedLv < c.speed) { w.push([ITEM.SPEED, this.speedLv < 2 ? 2.5 : 1]); }
		if (this.missileLv < c.missile) { w.push([ITEM.MISSILE, 1.8]); }
		if (this.options.length < c.options) { w.push([ITEM.OPTION, 1.4]); }
		if (!this.halo && c.halo) { w.push([ITEM.HALO, 0.8]); }
		const h = w.find(([k]) => k === hint || (hint <= ITEM.RIPPLE && hint >= 0 && k <= ITEM.RIPPLE));
		if (h) { h[1] += 2; }
		const total = w.reduce((t, [, x]) => t + x, 0);
		if (total <= 0) { return this.weapon; }
		let r = Math.random() * total;
		for (const [k, x] of w) { if ((r -= x) < 0) { return k; } }
		return w[w.length - 1][0];
	}

	/** The kind of the capsule a carrier drops. */
	nextDrop(): number {
		return this.pickDrop();
	}

	spawnItem(x: number, z: number, kind: number): void {
		this.diorama.world.spawnEntity(Item, x, 0, { z, kind });
	}

	foeDestroyed(f: Foe): void {
		// Chain: kills within 1.5 seconds of each other raise the multiplier
		this.chain = this.chainTime > 0 ? this.chain + 1 : 1;
		this.chainTime = CHAIN_TIME;
		this.bestChain = Math.max(this.bestChain, this.chain);
		const mult = this.multiplier();
		// Point blank: kills close to the ship are worth double
		const ship = this.ship;
		const close = !!ship && Math.hypot(ship.x - f.x, ship.z - f.z) < 44;
		const pts = f.score * mult * (close ? 2 : 1);
		this.addScore(pts);
		if (close && f.score >= 100) { this.popup(f.x, f.z + 8, `CLOSE x2  ${pts}`, '#ff80ff'); }
		else if (f.score >= 1000 || (mult > 1 && f.score >= 300)) { this.popup(f.x, f.z, `${pts}`, mult > 4 ? '#ffe040' : '#ffffff'); }
		// Big kills turn the bullets around them into gold medals, and the game stops for a beat
		if (f.boomSize >= 2 || f.boss) {
			this.cancelBullets(f.x, f.z, f.boss ? 120 : 80);
			this.hitstop(f.boss ? 0.12 : 0.05);
			this.shake(0.15, 0.004);
		}
	}

	formationBonus(x: number, z: number): void {
		const pts = 1000 * this.multiplier();
		this.addScore(pts);
		this.popup(x, z + 10, `BONUS ${pts}`, '#60ffd0');
		this.chip.sfx('bonus');
	}

	setBoss(b: Boss): void {
		this.boss = b;
		this.bossClock = b.mid ? 24 : BOSS_TIME;
		if (b.mid) { this.banner(b.title, '#ff9060', 1600); this.chip.sfx('warning'); }
	}

	/** A mid-boss is gone: the scroll goes on. */
	midDone(won: boolean): void {
		this.boss = null;
		if (won) {
			this.clearBullets();
			this.chip.jingle('clear');
			this.banner('DESTROYED', '#80ffd0', 1200);
		}
	}

	bossPhase(text: string): void {
		this.banner(text, '#80ffb0', 2000);
	}

	/** Removes every enemy bullet, turning them into medals. */
	clearBullets(): void {
		this.cancelBullets(this.camX, EYE, 9999);
	}

	/** Turns the enemy bullets within a radius into gold medals. */
	cancelBullets(x: number, z: number, radius: number): void {
		let n = 0;
		for (const b of this.bullets) {
			if (b._killed || Math.hypot(b.x - x, b.z - z) > radius) { continue; }
			if (n++ < 60 && b.onScreen()) { this.diorama.world.spawnEntity(Medal, b.x, 0, { z: b.z }); }
			b.kill();
		}
	}

	/** Collects a medal: each one is worth more than the last, until the ship is lost. */
	private takeMedal(m: Medal): void {
		this.medalValue = Math.min(2000, this.medalValue + 20);
		this.addScore(this.medalValue);
		m.kill();
		this.chip.sfx('medal');
	}
	private medalValue = 100;

	/** Freezes the action for a moment (real time), for weight on big hits. */
	hitstop(seconds: number): void {
		this.stop = Math.max(this.stop, seconds);
	}
	private stop = 0;

	shake(seconds: number, amount: number): void {
		this.shakeTime = Math.max(this.shakeTime, seconds);
		this.shakeAmp = Math.max(this.shakeAmp, amount * 300);
	}

	flash(color: number, duration: number, strength: number): void {
		this.diorama.world.flash(color, duration, strength);
	}

	addLight(x: number, z: number, color: number, radius: number, ttl: number): void {
		if (this.flares.length > 2) { return; }
		const l: PointLight = { x, y: PLAY_Y + 30, z, radius, r: ((color >> 16) & 255) / 255, g: ((color >> 8) & 255) / 255, b: (color & 255) / 255 };
		this.flares.push({ l, ttl, max: ttl });
	}

	/** Where the ship was destroyed, set by Ship.die(). */
	lastShipPos: { x: number; z: number } | null = null;

	shipLost(): void {
		this.chip.sfx('die');
		this.shake(0.5, 0.01);
		this.flash(0xffd0a0, 0.5, 1);
		this.slowmo = 0.6;
		this.ship = null;
		this.lives--;
		this.deaths++;
		this.charge = 0;
		this.chain = 0;
		// Losing a ship costs a level of everything - but the lost weapon level drops as a
		// capsule that can be won back. The medal value starts over; the rank eases off.
		if (this.weaponLv > 0 && this.lastShipPos) { this.spawnItem(this.lastShipPos.x + 30, this.lastShipPos.z, this.weapon); }
		this.medalValue = 100;
		// Death is expensive: two weapon levels, the missiles, the speed, every option and
		// the Halo are lost. One capsule of the weapon drops (above) to start rebuilding.
		this.weaponLv = Math.max(0, this.weaponLv - 2);
		this.weaponXp = 0;
		this.missileLv = 0;
		this.speedLv = 1;
		for (const o of this.options) { o.kill(); }
		this.options = [];
		if (this.halo) { explode(this.halo.x, this.halo.z, 1, 0, 8); this.halo.kill(); this.halo = null; }
		this.rankEase = Math.max(0.85, this.rankEase - 0.07);
		if (this.lives > 0) { this.respawn = 1.8; }
		else {
			this.time.delayedCall(1500, () => {
				this.state = this.continuesLeft > 0 ? 'continue' : 'gameover';
				this.stateTime = 0;
				this.chip.play(-1);
				if (this.state === 'gameover') { this.chip.jingle('over'); }
			});
		}
	}

	bossDone(won: boolean): void {
		this.boss = null;
		this.bossWon = won;
		this.clearBullets();
		this.state = 'clear';
		this.stateTime = 0;
		this.chip.play(-1);
		this.chip.jingle(won ? 'clear' : 'over');
		const stageBonus = 10000 * (this.stage + 1);
		const timeBonus = won ? Math.floor(this.bossClock) * 300 : 0;
		const noMiss = this.deaths === 0 ? 30000 : 0;
		this.tally = [
			['STAGE CLEAR', stageBonus],
			['BOSS TIME', timeBonus],
			['NO MISS', noMiss],
			['MAX CHAIN ' + this.bestChain, this.bestChain * 200]
		];
		if (!won) { this.banner('TIME OUT', '#ff6060', 1500); }
	}
	private tally: [string, number][] = [];
	private bossWon = true;

	// -------------------------------------------------------------------------

	private multiplier(): number {
		return 1 + Math.min(15, Math.floor(this.chain / 3));
	}

	private addScore(pts: number): void {
		this.score += pts;
		if (this.score > this.hiScore) { this.hiScore = this.score; }
		const next = this.nextExtend < EXTENDS.length ? EXTENDS[this.nextExtend] : EXTENDS[EXTENDS.length - 1] + 200000 * (this.nextExtend - EXTENDS.length + 1);
		if (this.score >= next) {
			this.nextExtend++;
			this.lives = Math.min(9, this.lives + 1);
			this.chip.sfx('extend');
			this.banner('EXTEND!', '#ffe040', 1400);
		}
	}

	private collect(kind: number): void {
		let text = ITEM_NAMES[kind];
		const c = this.caps();
		if (kind <= ITEM.RIPPLE) {
			if (kind === this.weapon && this.weaponLv > 0) {
				// Level 3 takes two capsules
				if (this.weaponLv >= c.weapon) { this.addScore(5000); text = this.weaponLv >= 3 ? 'MAX POWER 5000' : 'POWER LIMIT 5000'; }
				else if (this.weaponLv === 2 && ++this.weaponXp < 2) { text = `${WEAPON_NAMES[kind]} LV3 1/2`; }
				else { this.weaponLv++; this.weaponXp = 0; text = `${WEAPON_NAMES[kind]} LV${this.weaponLv}`; }
			}
			else {
				this.weapon = kind;
				this.weaponLv = Math.max(1, this.weaponLv);
				text = `${WEAPON_NAMES[kind]} LV${this.weaponLv}`;
			}
		}
		else if (kind === ITEM.MISSILE) {
			if (this.missileLv < Math.max(1, c.missile)) { this.missileLv++; text = this.missileLv === 2 ? 'HOMING MISSILE' : 'MISSILE'; }
			else { this.addScore(3000); text = '3000'; }
		}
		else if (kind === ITEM.SPEED) {
			if (this.speedLv < c.speed) { this.speedLv++; } else { this.addScore(2000); text = '2000'; }
		}
		else if (kind === ITEM.OPTION) {
			if (this.options.length < Math.max(1, c.options)) { this.addOption(); } else { this.addScore(5000); text = '5000'; }
		}
		else if (kind === ITEM.HALO) {
			if (!this.halo) { this.addHalo(); text = 'HALO FORCE'; } else { this.addScore(10000); text = '10000'; }
		}
		this.chip.sfx('pickup');
		this.flash([0xff6050, 0x60b0ff, 0x70ff60, 0xc060ff, 0xffff60, 0xffa040, 0xffe080][kind], 0.25, 0.5);
		if (this.ship) { this.popup(this.ship.x, this.ship.z + 14, text, '#fff6c0'); }
	}

	private togglePause(): void {
		if (this.state === 'title' || this.state === 'name') { return; }
		this.paused = !this.paused;
		this.time.timeScale = this.paused ? 0 : 1;
		this.texts.pause.setVisible(this.paused);
	}

	// -------------------------------------------------------------------------
	// Per frame

	/** Scroll and camera, before the world moves the actors. */
	private preUpdate(_time: number, delta: number): void {
		// Slow motion after a death or a boss kill (real time based)
		if (!this.paused && (this.slowmo > 0 || this.stop > 0)) {
			this.slowmo -= delta / 1000;
			this.stop -= delta / 1000;
			this.time.timeScale = this.stop > 0 ? 0.04 : this.slowmo > 0 ? 0.35 : 1;
		}
		this.dt = this.diorama.tick;
		this.readInput();
		this.updateRank();
		const def = STAGES[this.stage];
		const scrolling = this.state === 'title' || this.state === 'play' ||
			((this.state === 'continue' || this.state === 'name') && this.camX < this.endX);
		const holding = !!this.boss && this.boss.mid && !this.boss.defeated;
		this.scrollSpeed = scrolling && !holding ? def.speed(Math.floor(this.camX / TS)) : 0;
		if (this.state === 'title') { this.scrollSpeed = 40; }
		this.camX = Math.min(this.camX + this.scrollSpeed * this.dt, this.endX);
		if (this.state === 'title' && this.camX >= this.endX - 1) { this.camX = VIEW_X + 10; }

		let sx = 0, sz = 0;
		if (this.shakeTime > 0) {
			this.shakeTime -= this.dt;
			sx = (Math.random() - 0.5) * this.shakeAmp;
			sz = (Math.random() - 0.5) * this.shakeAmp;
			if (this.shakeTime <= 0) { this.shakeAmp = 0; }
		}
		const cam = this.diorama.camera;
		cam.setPosition(this.camX + sx, CAM_Y, EYE - TS / 2 + sz);
		cam.setRotation(0, 0, 0);
		this.playing = !!this.ship && (this.state === 'play' || this.state === 'boss' || this.state === 'intro');
		this.updateCrushers();
	}

	/**
	 * Rank follows the player's power: a fully powered ship faces faster, denser fire,
	 * big bullets the Halo cannot stop and tougher enemies.
	 */
	private updateRank(): void {
		const power = this.weaponLv / 3 * 0.35 + this.options.length * 0.12 + this.missileLv * 0.06 +
			(this.speedLv - 1) * 0.03 + (this.halo ? 0.15 : 0);
		const pr = Math.min(1, power);
		this.rankEase = Math.min(1, this.rankEase + this.dt * 0.004);
		rank.speed = (1 + this.stage * 0.07) * (1 + pr * 0.3) * this.rankEase;
		rank.extra = pr * 0.45;
		rank.big = pr * 0.3;
		rank.hp = 1 + pr * 0.6;
	}
	/** Eases the rank after deaths; recovers slowly. */
	private rankEase = 1;

	private readInput(): void {
		const k = this.keys, inp = this.ctrl;
		const pad = this.input.gamepad?.pad1;
		const axisX = pad ? (Math.abs(pad.leftStick.x) > 0.3 ? pad.leftStick.x : 0) : 0;
		const axisY = pad ? (Math.abs(pad.leftStick.y) > 0.3 ? -pad.leftStick.y : 0) : 0;
		const btn = (i: number): boolean => !!pad && !!pad.buttons[i]?.pressed;
		inp.x = clamp((k.RIGHT.isDown || k.D.isDown || btn(15) ? 1 : 0) - (k.LEFT.isDown || k.A.isDown || btn(14) ? 1 : 0) + axisX, -1, 1);
		inp.y = clamp((k.UP.isDown || k.W.isDown || btn(12) ? 1 : 0) - (k.DOWN.isDown || k.S.isDown || btn(13) ? 1 : 0) + axisY, -1, 1);
		inp.fire = k.Z.isDown || k.J.isDown || k.SPACE.isDown || btn(0) || btn(7);
		const beam = k.X.isDown || k.K.isDown || k.SHIFT.isDown || btn(2) || btn(6);
		inp.beam = beam && this.playing;
		const haloPad = btn(1) || btn(3);
		inp.haloPressed = this.pressed.has('KeyC') || this.pressed.has('KeyL') || (haloPad && !this.padHalo);
		this.padHalo = haloPad;
		if (btn(9) && !this.padStart) { this.pressed.add('Enter'); }
		this.padStart = btn(9);
		if (btn(0) && !this.padA) { this.pressed.add('PadA'); }
		this.padA = btn(0);
	}
	private padHalo = false;
	private padStart = false;
	private padA = false;

	private hasPressed(...codes: string[]): boolean {
		return codes.some(c => this.pressed.has(c));
	}

	/** Crushers and breathing walls: ceilings that move at runtime. */
	private updateCrushers(): void {
		const world = this.diorama.world;
		const from = Math.max(0, Math.floor((this.camX - VIEW_X - 64) / TS));
		const to = Math.min(this.cols.length - 1, Math.floor((this.camX + VIEW_X + 128) / TS));
		if (this.dt <= 0) { return; }
		for (let x = from; x <= to; x++) {
			const c = this.cols[x];
			if (c.rise) {
				// A lava pillar: rises, holds, sinks
				const s = Math.max(0, Math.sin(this.crushClock * 1.2 + c.phase));
				const h = Math.round(c.rise * Math.min(1, s * 1.6) * 16 / 4) * 4;
				if (world.getFloorHeight(x * TS + TS / 2, PLAY_Y) !== h) { world.setFloorHeight(x, PLAY_ROW, h); }
				continue;
			}
			if (!c.crush) { continue; }
			// A slam: fast down, slow up
			const s = 0.5 + 0.5 * Math.sin(this.crushClock * 1.6 + c.phase);
			const k = c.crush > 3 ? Math.pow(s, 3) : s;
			const h = Math.round((c.ceil - c.crush * k) * 16 / 4) * 4;
			if (world.getCeilingHeight(x * TS + TS / 2, PLAY_Y) !== h) { world.setCeilingHeight(x, PLAY_ROW, h); }
		}
	}
	private crushClock = 0;

	override update(_time: number, delta: number): void {
		const dt = this.dt;
		this.crushClock += dt;
		this.stateTime += delta / 1000;
		if (!this.paused) { this.collide(); }
		this.prune();

		// Temporary lights fade out
		for (let i = this.flares.length - 1; i >= 0; i--) {
			const L = this.flares[i];
			L.ttl -= dt;
			if (L.ttl <= 0) { this.flares.splice(i, 1); }
			else { L.l.radius *= 0.97; }
		}
		this.directLights();

		if (!this.paused) { updateDecor(this.stage, dt, this.scrollSpeed); }
		if (this.chainTime > 0) { this.chainTime -= dt; if (this.chainTime <= 0) { this.chain = 0; } }

		switch (this.state) {
			case 'title': this.updateTitle(); break;
			case 'intro': this.updateIntro(); break;
			case 'play': this.updatePlay(); break;
			case 'warning': this.updateWarning(); break;
			case 'boss': this.updateBoss(); break;
			case 'clear': this.updateClear(); break;
			case 'continue': this.updateContinue(); break;
			case 'name': this.updateName(); break;
			case 'ending': this.updateEnding(); break;
			case 'gameover': if (this.stateTime > 4 || (this.stateTime > 1.5 && this.hasPressed('Enter', 'KeyZ', 'Space', 'PadA'))) { this.gameOver(); } break;
		}
		this.ctrl.haloPressed = false;
		this.pressed.clear();
		this.drawHud();
	}

	private updateTitle(): void {
		if (this.hasPressed('Enter', 'Space', 'KeyZ', 'PadA', 'Pointer')) { this.startGame(0); return; }
		for (let i = 1; i <= 5; i++) {
			if (this.hasPressed(`Digit${i}`)) { this.startGame(i - 1); return; }
		}
		if (this.hasPressed('ArrowLeft', 'KeyA') && this.difficulty > 0) { this.difficulty--; this.chip.sfx('select'); }
		if (this.hasPressed('ArrowRight', 'KeyD') && this.difficulty < DIFFICULTIES.length - 1) { this.difficulty++; this.chip.sfx('select'); }
	}

	/**
	 * The ship drops out of hyperspace: streaks over black, a flash, the level fades in
	 * and the ship shoots in from the left. The level holds still and no enemy comes
	 * until the title has gone.
	 */
	private updateIntro(): void {
		const ship = this.ship, t = this.stateTime;
		if (ship && t < INTRO.out + 1.2) {
			// Controls are locked while the ship arrives
			this.ctrl.x = 0; this.ctrl.y = 0; this.ctrl.fire = false;
			// In the warp the ship is drawn over the black (drawWarpShip()); out of it, it
			// brakes from where the warp left it back to its place
			if (t < INTRO.out) { ship.lx = -60; }
			else {
				const k = Math.min(1, (t - INTRO.out) / 0.9);
				ship.lx = -60 - 30 * (1 - Math.pow(1 - k, 3));
			}
		}
		if (t >= INTRO.out && t - this.dt < INTRO.out) {
			this.flash(0xffffff, 0.35, 0.9);
			this.shake(0.25, 0.006);
			this.chip.sfx('burst');
		}
		if (t > INTRO.end) { this.state = 'play'; this.stateTime = 0; }
	}

	private updatePlay(): void {
		const b = this.boss;
		if (b && b.mid && !b.defeated && b.phase > 0) { this.bossClock = Math.max(0, this.bossClock - this.dt); }
		// Waves wait while a mid-boss holds the scroll
		if (!b || !b.mid) { this.spawnWaves(); }
		this.checkRespawn();
		if (this.camX >= this.endX - 1) {
			this.state = 'warning';
			this.stateTime = 0;
			this.chip.play(-1);
		}
	}

	private updateWarning(): void {
		this.checkRespawn();
		if (Math.floor(this.stateTime * 2) !== Math.floor((this.stateTime - this.dt) * 2) && this.stateTime < 3) { this.chip.sfx('warning'); }
		if (this.stateTime > 3.2) {
			this.state = 'boss';
			this.stateTime = 0;
			this.diorama.world.spawnEntity(BOSSES[this.stage] as never, this.camX + VIEW_X + 90, 0, { z: EYE });
			this.chip.play(this.bossTrack());
		}
	}

	/** The boss theme; the Overmind has its own. */
	private bossTrack(): number {
		return this.stage === 4 ? FINAL_BOSS_TRACK : BOSS_TRACK;
	}

	private updateBoss(): void {
		this.checkRespawn();
		const b = this.boss;
		if (b && !b.defeated && b.phase > 0) {
			this.bossClock -= this.dt;
			if (this.bossClock <= 0) { this.bossClock = 0; b.defeat(false); }
		}
	}

	private tallyShown = 0;
	private updateClear(): void {
		// The ship leaves the screen at full burn
		const ship = this.ship;
		if (ship && this.stateTime > 1.5 && !ship.leaving) {
			ship.leaving = 0.01;
			ship.shield = 99;
			this.chip.sfx('launch');
		}
		// Bonus lines count up one after the other
		const line = Math.floor((this.stateTime - 1) / 0.8);
		if (line >= 0 && line < this.tally.length && line >= this.tallyShown) {
			this.tallyShown = line + 1;
			this.addScore(this.tally[line][1]);
			this.chip.sfx('bonus');
		}
		if (this.stateTime > 6.5 || (this.stateTime > 4.5 && this.hasPressed('Enter', 'KeyZ', 'Space'))) {
			while (this.tallyShown < this.tally.length) { this.addScore(this.tally[this.tallyShown++][1]); }
			this.tallyShown = 0;
			if (this.stage === 4) {
				this.state = 'ending';
				this.stateTime = 0;
				this.chip.play(ENDING_TRACK);
			}
			else { this.startStage(this.stage + 1); }
		}
	}

	private updateContinue(): void {
		const left = 10 - Math.floor(this.stateTime);
		if (Math.floor(this.stateTime) !== Math.floor(this.stateTime - this.dt - 0.0001)) { this.chip.sfx('tick'); }
		if (this.hasPressed('Enter', 'KeyZ', 'Space', 'PadA')) {
			// Continue right here; the score starts over
			this.credits++;
			this.continuesLeft--;
			this.score = 0;
			this.lives = 3;
			this.nextExtend = 0;
			this.state = this.boss ? 'boss' : this.camX >= this.endX - 1 ? 'warning' : 'play';
			this.stateTime = 0;
			this.spawnShip(false);
			this.chip.play(this.boss ? this.bossTrack() : STAGES[this.stage].music);
			this.chip.sfx('start');
			return;
		}
		if (left < 0) {
			this.state = 'gameover';
			this.stateTime = 0;
			this.chip.jingle('over');
		}
	}

	private gameOver(): void {
		this.chip.play(-1);
		if (this.qualifies()) {
			this.state = 'name';
			this.stateTime = 0;
			this.nameEntry = { letters: [0, 0, 0], pos: 0 };
		}
		else { this.toTitle(); }
	}

	private updateEnding(): void {
		if (this.stateTime > 4 && this.hasPressed('Enter', 'KeyZ', 'Space', 'PadA')) { this.gameOver(); }
	}

	private updateName(): void {
		const n = this.nameEntry;
		const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ.!?';
		if (this.hasPressed('ArrowUp', 'KeyW')) { n.letters[n.pos] = (n.letters[n.pos] + 1) % ABC.length; this.chip.sfx('select'); }
		if (this.hasPressed('ArrowDown', 'KeyS')) { n.letters[n.pos] = (n.letters[n.pos] + ABC.length - 1) % ABC.length; this.chip.sfx('select'); }
		if (this.hasPressed('ArrowLeft', 'KeyA') && n.pos > 0) { n.pos--; }
		if (this.hasPressed('KeyZ', 'Enter', 'Space', 'ArrowRight', 'KeyD', 'PadA')) {
			this.chip.sfx('pickup');
			if (++n.pos >= 3) {
				const name = n.letters.map(i => ABC[i]).join('');
				this.scores.push({ name, score: this.score, stage: this.stage + 1 });
				this.scores.sort((a, b) => b.score - a.score);
				this.scores.length = Math.min(this.scores.length, 5);
				try { localStorage.setItem(SCORES_KEY, JSON.stringify(this.scores)); } catch { /* private mode */ }
				this.toTitle();
			}
		}
	}

	private spawnWaves(): void {
		while (this.waves.length && this.waves[0].at < this.camX + VIEW_X + 40) { this.waves.shift()!.fn(); }
	}

	private checkRespawn(): void {
		if (this.respawn > 0) {
			this.respawn -= this.dt;
			if (this.respawn <= 0) { this.respawn = -1; this.spawnShip(true); }
		}
		// Steer the respawned ship in
		const ship = this.ship;
		if (ship && ship.shield > 2.2) { ship.lx += (-90 - ship.lx) * Math.min(1, this.dt * 3); }
	}

	// -------------------------------------------------------------------------
	// Light director. The renderer takes at most 6 dynamic lights, so the scene picks
	// them: the player's fire lights the world in the color of the weapon (two lights
	// that ride along the stream of shots), the charge glows at the nose and the Nova
	// Burst carries a big flare; explosions get what is left.

	private shotLights: PointLight[] = [0, 1].map(() => ({ x: 0, y: PLAY_Y + 24, z: 0, radius: 0, r: 0, g: 0, b: 0 }));
	private beamLight: PointLight = { x: 0, y: PLAY_Y + 24, z: 0, radius: 0, r: 0, g: 0, b: 0 };

	private directLights(): void {
		const lights: PointLight[] = [];
		const ship = this.ship;
		// Weapon color: vulcan warm, lance blue, ripple green, the basic shot pale cyan
		const col = this.weaponLv === 0 ? [0.45, 0.75, 1] : [[1, 0.55, 0.22], [0.3, 0.55, 1], [0.35, 1, 0.45]][this.weapon];
		const power = 0.55 + this.weaponLv * 0.15;
		if (ship) {
			// The two lights sit on the shots nearest to 50 and 160 units ahead of the ship
			const targets = [50, 160];
			targets.forEach((ahead, i) => {
				let best: PShot | null = null, bd = 60;
				for (const s of this.shots) {
					if (s._killed || s instanceof Burst) { continue; }
					const d = Math.abs(s.x - ship.x - ahead);
					if (d < bd) { bd = d; best = s; }
				}
				if (best) {
					const L = this.shotLights[i];
					L.x = best.x; L.z = best.z;
					L.radius = (45 + this.weaponLv * 14) * (i ? 0.85 : 1);
					L.r = col[0] * power; L.g = col[1] * power; L.b = col[2] * power;
					lights.push(L);
				}
			});
		}
		// The Nova Burst, or the charge at the nose
		const burst = this.shots.find(s => s instanceof Burst && !s._killed) as Burst | undefined;
		const B = this.beamLight;
		if (burst) {
			B.x = burst.x; B.z = burst.z;
			B.radius = 90 + burst.power * 140;
			const k = 0.9 + burst.power * 0.8;
			B.r = 0.45 * k; B.g = 0.65 * k; B.b = 1 * k;
			lights.push(B);
		}
		else if (ship && this.charge > 0.25) {
			const flick = this.charge >= 1 ? 0.8 + Math.random() * 0.4 : 1;
			B.x = ship.x + 20; B.z = ship.z;
			B.radius = (25 + this.charge * 90) * flick;
			B.r = 0.35 * this.charge * flick; B.g = 0.6 * this.charge * flick; B.b = 1.1 * this.charge * flick;
			lights.push(B);
		}
		for (const f of this.flares) { lights.push(f.l); }
		this.diorama.world.lights = lights;
	}

	// -------------------------------------------------------------------------
	// Collisions

	private collide(): void {
		const ship = this.ship;
		const halo = this.halo;
		const now = this.time.now;
		// The player's shots against the foes. Vulnerable foes are hit before armour: a
		// boss's weak point sits inside its armoured body, and the body must not shield it.
		for (const s of this.shots) {
			if (s._killed) { continue; }
			let armor: Foe | null = null;
			for (const f of this.foes) {
				if (f._killed || !f.shootable || !s.overlaps(f)) { continue; }
				if (s.pierce && s.hits.has(f.id)) { continue; }
				if (f.armored || !f.onScreen(-4)) { armor ??= f; continue; }
				s.hits.add(f.id);
				if (f.hit(s.dmg)) { s.onHit(f); }
				if (s._killed) { break; }
			}
			if (!s._killed && armor && !s.hits.has(armor.id)) {
				// Nothing vulnerable under the shot: it bounces off the armour
				s.hits.add(armor.id);
				armor.hit(s.dmg);
				if (!(s instanceof Burst)) {
					explode(s.x, s.z, 0, 4, 1);
					s.kill();
				}
			}
		}
		// The Halo burns foes and swallows bullets
		if (halo && ship) {
			for (const f of this.foes) {
				if (f._killed || !f.shootable || f.armored || !halo.overlaps(f)) { continue; }
				const last = halo.touched.get(f.id) ?? 0;
				if (now - last > 90) { halo.touched.set(f.id, now); f.hit(1.5); }
			}
			for (const b of this.bullets) {
				if (!b._killed && b.blockable && halo.overlaps(b)) { explode(b.x, b.z, 0, 4, 1); b.kill(); }
			}
		}
		if (!ship || ship._killed) { return; }
		for (const m of this.medals) {
			if (!m._killed && m.overlaps({ x: ship.x, z: ship.z, hw: 12, hh: 12 })) { this.takeMedal(m); }
		}
		for (const it of this.items) {
			if (!it._killed && it.overlaps({ x: ship.x, z: ship.z, hw: 9, hh: 7 })) { this.collect(it.kind); it.kill(); }
		}
		if (ship.shield > 0) { return; }
		for (const b of this.bullets) {
			if (!b._killed && ship.overlaps(b)) { b.kill(); ship.die(); return; }
		}
		for (const f of this.foes) {
			if (f._killed || !f.deadly) { continue; }
			const k = f.boss ? 1 : f.contact;
			if (ship.overlaps({ x: f.x, z: f.z, hx: f.hx, hz: f.hz, hw: f.hw * k, hh: f.hh * k })) { ship.die(); return; }
		}
	}

	private prune(): void {
		const alive = <T extends Actor>(a: T[]): T[] => (a.some(e => e._killed) ? a.filter(e => !e._killed) : a);
		this.foes = alive(this.foes);
		this.blocks = alive(this.blocks);
		this.bullets = alive(this.bullets);
		this.shots = alive(this.shots);
		this.items = alive(this.items);
		this.medals = alive(this.medals);
		this.options = alive(this.options);
		this.options.forEach((o, i) => { o.index = i; });
	}

	// -------------------------------------------------------------------------
	// HUD

	private loadScores(): Score[] {
		try {
			const s = JSON.parse(localStorage.getItem(SCORES_KEY) ?? '[]') as Score[];
			if (Array.isArray(s) && s.length) { return s; }
		} catch { /* ignore */ }
		return [
			{ name: 'NOV', score: 500000, stage: 5 }, { name: 'ACE', score: 300000, stage: 4 },
			{ name: 'R.9', score: 200000, stage: 3 }, { name: 'SLM', score: 100000, stage: 2 }, { name: 'MD.', score: 50000, stage: 1 }
		];
	}

	private qualifies(): boolean {
		return this.score > 0 && (this.scores.length < 5 || this.score > this.scores[this.scores.length - 1].score);
	}

	/** A HUD text in the bitmap pixel font, `scale` texels per screen pixel. */
	private text(key: string, x: number, y: number, scale: number, color = '#ffffff', origin = 0, font?: string): PixelText {
		const t = new PixelText(this, x, y, scale, font).setOrigin(origin, 0).setDepth(10).setColor(color);
		this.texts[key] = t;
		return t;
	}

	private createHud(): void {
		const W = this.scale.width;
		// Scanlines over the whole screen
		const scan = this.textures.createCanvas('lancer-scan', 4, 4)!;
		const sctx = scan.getContext();
		sctx.fillStyle = 'rgba(0,0,0,0.28)';
		sctx.fillRect(0, 2, 4, 2);
		scan.refresh();
		this.add.tileSprite(0, 0, W, this.scale.height, 'lancer-scan').setOrigin(0).setDepth(20).setAlpha(0.6);

		this.overlay = this.add.graphics().setDepth(5);
		this.hud = this.add.graphics().setDepth(9);
		createLancerFont(this);
		const H = this.scale.height;
		// Arcade layout: small coloured labels over big chrome digits, no panels
		const hud = (key: string, x: number, y: number, scale: number, color: string, origin = 0): PixelText => this.text(key, x, y, scale, color, origin, HUD_KEY);
		hud('scoreL', 14, 8, 1, '#ff5a5a').setText('1P');
		hud('score', 14, 20, 2, '#ffffff');
		hud('hiL', W / 2, 8, 1, '#ff9a30', 0.5).setText('HI-SCORE');
		hud('hi', W / 2, 20, 2, '#ffd040', 0.5);
		hud('stage', W - 14, 8, 1, '#60d8ff', 1);
		hud('chain', W - 14, 40, 1, '#ffe040', 1);
		// Ships left, under the score: a row of flat ship markers and the count
		hud('lives', 0, 44, 2, '#ffffff');
		// Bottom: the weapon in big letters, then labelled meters and the beam
		const cy = H - 16;
		hud('power', 14, cy, 2, '#ffffff').setOrigin(0, 0.5);
		hud('mslL', 0, cy, 1, '#8fb0e8').setOrigin(0, 0.5).setText('MSL');
		hud('spdL', 0, cy, 1, '#8fb0e8').setOrigin(0, 0.5).setText('SPD');
		hud('optL', 0, cy, 1, '#8fb0e8').setOrigin(0, 0.5).setText('OPT');
		hud('haloL', 0, cy, 1, '#8fb0e8').setOrigin(0, 0.5).setText('HALO');
		hud('beam', W - 196, cy, 1, '#60d8ff').setOrigin(1, 0.5);
		this.text('boss', W / 2, 64, 1, '#ff8080', 0.5, HUD_KEY);
		// Big banners and the logo: demoscene letters on a sine wave
		this.texts.banner = new WaveText(this, W / 2, 198, 4).setOrigin(0.5, 0).setDepth(10);
		this.text('sub', W / 2, 266, 2, '#ffd040', 0.5);
		this.text('info', W / 2, 320, 1, '#ffffff', 0.5);
		this.text('pause', W / 2, 240, 4, '#ffffff', 0.5).setText('PAUSE').setVisible(false);
		// The logo: big pixel letters with a gold-to-fire gradient
		const logo = new WaveText(this, W / 2, 88, 6).setOrigin(0.5, 0).setDepth(10).setColor('#ffb030');
		logo.amp = 0.6;
		this.texts.logo = logo;
		this.text('logo2', W / 2, 184, 1, '#ffb080', 0.5);
	}

	private banner(text: string, color: string, ms: number): void {
		const t = this.texts.banner;
		t.setText(text).setColor(color).setAlpha(1).setScale(1.4);
		this.tweens.killTweensOf(t);
		this.tweens.add({ targets: t, scale: t.base, duration: 200, ease: 'Back.Out' });
		this.tweens.add({ targets: t, alpha: 0, delay: ms, duration: 300 });
	}

	private popup(x: number, z: number, text: string, color: string): void {
		const p = this.diorama.worldToScreen(x, PLAY_Y + LAYER.FX, z);
		if (!p) { return; }
		const t = new PixelText(this, p.x, p.y, 1).setOrigin(0.5).setDepth(8).setColor(color);
		t.setText(text);
		this.tweens.add({ targets: t, y: p.y - 30, alpha: 0, duration: 900, delay: 300, onComplete: () => t.destroy() });
	}

	/** The ship in hyperspace: a sprite over the black, shaking, with a long flame. */
	private warpShip: Phaser.GameObjects.Image | null = null;
	private drawWarpShip(t: number, black: number): void {
		const show = black > 0.05 && t < INTRO.out + 0.05;
		if (!this.warpShip) {
			const tex = this.textures.get('ship');
			if (!tex.has('warp')) { tex.add('warp', 0, 0, 0, 36, 18); }
			// Crisp pixels: no smoothing
			tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
			this.warpShip = this.add.image(0, 0, 'ship', 'warp').setScale(2).setDepth(6);
		}
		const ws = this.warpShip.setVisible(show);
		if (!show) { return; }
		const W = this.scale.width, H = this.scale.height;
		// Where the real ship will be when the warp ends (lx = -60 on the play plane)
		// Whole texels (2 screen pixels) only, so the pixel art stays sharp while it shakes
		const x = Math.round((W / 2 - 60 * (W / 2) / VIEW_X) / 2 + (Math.random() < 0.5 ? 0 : 1)) * 2;
		const y = Math.round((H / 2 + Math.sin(t * 9) * 2) / 2 + (Math.random() < 0.3 ? 1 : 0)) * 2;
		ws.setPosition(x, y);
		// The thruster: a long flickering flame of layered streaks
		const o = this.overlay, f = 0.8 + Math.random() * 0.4;
		const layers: [number, number, number][] = [[0xff4080, 10, 260], [0xffa040, 6, 180], [0xfff0c0, 4, 110], [0xffffff, 2, 70]];
		for (const [c, h, len] of layers) {
			const l = Math.round(len * f / 2) * 2;
			o.fillStyle(c, 0.85).fillRect(x - 34 - l, y - h / 2, l, h);
			o.fillStyle(c, 0.4).fillRect(x - 34 - Math.round(l * 0.7) * 2, y - Math.round(h / 4), Math.round(l * 0.2) * 2, Math.round(h / 2));
		}
		o.fillStyle(0xffffff, 1).fillRect(x - 38, y - 4, 8, 8).fillRect(x - 40, y - 2, 12, 4);
	}

	/** Debug: outlines the hit boxes of foes (red), bullets (yellow) and the ship (green). */
	private drawHitBoxes(): void {
		const o = this.overlay;
		const box = (a: Actor, color: number): void => {
			const p0 = this.diorama.worldToScreen(a.x + a.hx - a.hw, PLAY_Y + a.layer, a.z + a.hz + a.hh);
			const p1 = this.diorama.worldToScreen(a.x + a.hx + a.hw, PLAY_Y + a.layer, a.z + a.hz - a.hh);
			if (p0 && p1) { o.lineStyle(1, color, 1).strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y); }
		};
		for (const f of this.foes) { if (!f._killed) { box(f, f.deadly ? 0xff3030 : 0xff30ff); } }
		for (const b of this.bullets) { if (!b._killed) { box(b, 0xffff00); } }
		if (this.ship) { box(this.ship, 0x30ff30); }
	}

	/** A flat arrow-ship marker for the lives (2 px texels); `color` -1 draws an empty slot. */
	private drawLifeMarker(x: number, y: number, color: number): void {
		const g = this.hud, P = 2;
		const run = (r: number, c0: number, c1: number, c: number, a = 1): void => { g.fillStyle(c, a).fillRect(x + c0 * P, y + r * P, (c1 - c0) * P, P); };
		// Rows of [from, to) texels: a dart pointing right, swept tail fins
		const rows: [number, number][] = [[0, 2], [1, 4], [0, 9], [1, 11], [0, 9], [1, 4], [0, 2]];
		if (color < 0) {
			rows.forEach(([a, b], r) => { run(r, a, b, 0x1c2442, 0.9); });
			return;
		}
		// Dark outline, the fill, a bright top edge
		rows.forEach(([a, b], r) => { g.fillStyle(0x080a18, 1).fillRect(x + a * P - 2, y + r * P - 2, (b - a) * P + 4, P + 4); });
		rows.forEach(([a, b], r) => { run(r, a, b, color); });
		run(2, 0, 9, 0xffffff, 0.55);
		run(3, 7, 10, 0xffffff, 0.8);
	}

	/** Ships left: lit ship icons, dark slots for lost ones, and the count; flashes on a change. */
	private drawLives(inGame: boolean, blink: boolean): void {
		const T = this.texts;
		if (this.lives !== this.shownLives) {
			if (inGame && this.shownLives >= 0) { this.livesFlash = { t: this.time.now, gain: this.lives > this.shownLives }; }
			this.shownLives = this.lives;
		}
		T.lives.setVisible(inGame);
		if (!inGame) { return; }
		const flash = this.livesFlash && this.time.now - this.livesFlash.t < 1200 ? this.livesFlash : null;
		const fb = !!flash && Math.floor((this.time.now - flash.t) / 100) % 2 === 0;
		// One ship marker and the count; it flashes on a loss or a gain
		this.drawLifeMarker(14, 47, fb ? (flash!.gain ? 0xffe040 : 0xff4040) : 0x60e0ff);
		const last = this.lives <= 1;
		T.lives.setX(14 + 28)
			.setText(`x${this.lives}`)
			.setColor(fb ? (flash!.gain ? '#ffe040' : '#ff4040') : last ? (blink ? '#ff4040' : '#ffffff') : '#ffffff');
	}

	private drawHud(): void {
		const W = this.scale.width, H = this.scale.height;
		const g = this.hud, o = this.overlay, T = this.texts;
		g.clear(); o.clear();
		const st = this.state;
		const inGame = st !== 'title' && st !== 'name' && st !== 'gameover';
		const blink = Math.floor(this.time.now / 300) % 2 === 0;
		if (this.showHits) { this.drawHitBoxes(); }

		// Soft shade behind the top and bottom lines, so the HUD reads without a panel
		for (let i = 0; i < 8; i++) {
			const a = 0.42 * (1 - i / 8);
			g.fillStyle(0x000000, a).fillRect(0, i * 9, W, 9);
			if (inGame) { g.fillStyle(0x000000, a).fillRect(0, H - (i + 1) * 5, W, 5); }
		}
		T.scoreL.setVisible(inGame);
		T.score.setText(inGame ? String(this.score).padStart(8, '0') : '').setVisible(inGame);
		T.hi.setText(String(this.hiScore).padStart(8, '0'));
		this.drawLives(inGame, blink);
		// Stage and its progress, top right
		T.stage.setText(inGame ? `STAGE ${this.stage + 1}` : blink ? 'FREE PLAY' : '');
		if (inGame && this.cols.length) {
			const pw = 140, px = W - 14 - pw, py = 24, p = this.progress();
			g.fillStyle(0x0a0e20, 0.9).fillRect(px - 2, py - 2, pw + 4, 10);
			g.fillStyle(0x1a2448, 1).fillRect(px, py, pw, 6);
			g.fillStyle(0x3070d0, 1).fillRect(px, py, pw * p, 6);
			g.fillStyle(0x80c0ff, 1).fillRect(px, py, pw * p, 2);
			// Ticks every quarter and the boss at the end
			for (let k = 1; k < 4; k++) { g.fillStyle(0x0a0e20, 1).fillRect(px + (pw * k) / 4, py, 1, 6); }
			g.fillStyle(blink && p > 0.9 ? 0xffffff : 0xff4050, 1).fillRect(px + pw - 4, py - 3, 5, 12);
			// The ship's place on the way
			const sx = Math.round(px + pw * p);
			g.fillStyle(0xffffff, 1).fillTriangle(sx - 3, py - 6, sx + 3, py - 6, sx, py - 1);
		}
		// Chain, under the stage
		T.chain.setText(inGame && this.chain > 1 ? `CHAIN ${this.chain} x${this.multiplier()}` : '');
		T.chain.setAlpha(this.chainTime > 0 ? 1 : 0);
		if (inGame && this.chain > 1 && this.chainTime > 0) {
			const cw = 104, cx = W - 14 - cw;
			g.fillStyle(0x0a0e20, 0.9).fillRect(cx - 1, 53, cw + 2, 5);
			g.fillStyle(this.multiplier() >= 8 ? 0xff60ff : 0xffe040, 1).fillRect(cx + cw * (1 - this.chainTime / CHAIN_TIME), 54, cw * (this.chainTime / CHAIN_TIME), 3);
		}

		// Bottom line: weapon, labelled meters and the beam
		const meters = [T.power, T.mslL, T.spdL, T.optL, T.haloL];
		meters.forEach(t => t.setVisible(inGame));
		if (inGame) {
			const cy = H - 16;
			/** A row of `max` bevelled chips, `n` lit (`half` lights one more by half); returns the x after it. */
			const pips = (x: number, n: number, max: number, color: number, w = 8, h = 12, half = false): number => {
				for (let i = 0; i < max; i++) {
					const px = x + i * (w + 3), py = Math.round(cy - h / 2), on = i < n;
					g.fillStyle(0x080a18, 1).fillRect(px - 1, py - 1, w + 2, h + 2);
					g.fillStyle(on ? color : 0x1c2442, 1).fillRect(px, py, w, h);
					if (on) {
						g.fillStyle(0xffffff, 0.55).fillRect(px, py, w, 2);
						g.fillStyle(0x000000, 0.3).fillRect(px, py + h - 3, w, 3);
					}
					else if (half && i === n) { g.fillStyle(color, 0.8).fillRect(px, py + h / 2, w, h / 2); }
				}
				return x + max * (w + 3) - 3;
			};
			const sep = (x: number): number => {
				g.fillStyle(0x3a4a7a, 1).fillRect(x + 9, cy - 7, 2, 2).fillRect(x + 9, cy - 1, 2, 2).fillRect(x + 9, cy + 5, 2, 2);
				return x + 20;
			};
			const wc = this.weaponLv ? WEAPON_COLORS[this.weapon] : '#ffffff';
			T.power.setText(this.weaponLv === 0 ? 'SHOT' : WEAPON_NAMES[this.weapon]).setColor(wc);
			let x = pips(T.power.x + T.power.width + 14, this.weaponLv, 3, parseInt(wc.slice(1), 16), 10, 16, this.weaponXp > 0);
			const meter = (label: PixelText | WaveText, n: number, max: number, color: number): void => {
				x = sep(x);
				label.setX(x);
				x = pips(x + label.width + 6, n, max, color);
			};
			meter(T.mslL, this.missileLv, 2, 0xffa040);
			meter(T.spdL, this.speedLv, 4, 0x60e0a0);
			meter(T.optL, this.options.length, 2, 0x70e050);
			x = sep(x);
			T.haloL.setX(x).setColor(this.halo ? (blink ? '#ffe080' : '#ffffff') : '#2a3a64');
			// Beam: a segmented meter, flashing MAX when full
			const full = this.charge >= 1;
			T.beam.setText(full && blink ? 'MAX!' : 'BEAM').setColor(full ? '#ffffff' : '#60d8ff');
			const bx = W - 188, by = cy - 7, segs = 17, sw = 8;
			g.fillStyle(0x080a18, 1).fillRect(bx - 2, by - 2, segs * (sw + 2) + 2, 18);
			for (let i = 0; i < segs; i++) {
				const on = this.charge * segs > i + 0.5;
				const c = full ? (blink ? 0xffffff : 0x80e0ff) : i < segs * 0.5 ? 0x2060d0 : i < segs * 0.85 ? 0x30a0f0 : 0x80e0ff;
				g.fillStyle(on ? c : 0x1a2240, 1).fillRect(bx + i * (sw + 2), by, sw, 14);
				if (on) { g.fillStyle(0xffffff, 0.45).fillRect(bx + i * (sw + 2), by, sw, 2); }
			}
		}
		else { T.beam.setText(''); }

		// Boss health and clock
		const b = this.boss;
		if (b && !b.defeated && (st === 'boss' || st === 'continue' || (st === 'play' && b.mid))) {
			const w = 360, x = (W - w) / 2, y = 50;
			g.fillStyle(0x000000, 0.7).fillRect(x - 3, y - 3, w + 6, 14);
			const hp = Math.max(0, b.weak.hp) / b.maxHp;
			g.fillStyle(0x501020, 1).fillRect(x, y, w, 8);
			g.fillStyle(hp < 0.3 && blink ? 0xffffff : 0xff3050, 1).fillRect(x, y, w * hp, 8);
			T.boss.setText(`${b.title}   ${String(Math.ceil(this.bossClock)).padStart(3, '0')}`);
		}
		else { T.boss.setText(''); }

		// State screens
		const def = STAGES[this.stage];
		T.logo.setVisible(st === 'title');
		T.logo2.setVisible(st === 'title');
		let sub = '', info = '';
		if (st === 'title') {
			T.logo.setText('NOVA LANCER');
			T.logo2.setText('- A DIORAMA SHOOTING ODYSSEY -');
			o.fillStyle(0x000000, 0.45).fillRect(0, 0, W, H);
			const page = Math.floor(this.stateTime / 7) % 2;
			if (page === 0) {
				sub = blink ? 'PRESS START' : '';
				const diff = DIFFICULTIES[this.difficulty];
				info = `ARROWS MOVE  Z FIRE  X HOLD BEAM  C HALO\n\nM MUSIC  P PAUSE  1-5 STAGE SELECT\n\n(${diff.name})  ${diff.continues ? `${diff.continues} CONTINUES` : 'NO CONTINUES'}\n\n1 CREDIT`;
			}
			else {
				sub = 'BEST LANCERS';
				info = this.scores.map((s, i) => `${i + 1}. ${s.name}  ${String(s.score).padStart(8, '0')}  ST${s.stage}`).join('\n');
			}
			T.sub.setY(270);
		}
		else if (st === 'intro') {
			const t = this.stateTime;
			// Hyperspace: black, with streaks of light rushing past, then a fade into the level
			const black = t < INTRO.out ? 1 : Math.max(0, 1 - (t - INTRO.out) / 0.8);
			if (black > 0) {
				o.fillStyle(0x000000, black).fillRect(0, 0, W, H);
				const speed = t < INTRO.out ? 1 : 1 + (t - INTRO.out) * 6;
				for (let i = 0; i < 90; i++) {
					const y = (Math.sin(i * 91.7) * 0.5 + 0.5) * H;
					const len = 30 + (i % 7) * 26 * speed;
					const x = W - (((t * (900 + (i % 5) * 400) * speed) + i * 137) % (W + len * 2));
					const c = i % 4 === 0 ? def.glow : i % 3 === 0 ? 0x80e0ff : 0xffffff;
					o.fillStyle(c, black * (0.35 + (i % 3) * 0.25)).fillRect(x, y, len, i % 5 === 0 ? 2 : 1);
				}
			}
			// The ship itself, thrusting through the warp, drawn over the black
			this.drawWarpShip(t, black);
			const bar = Math.min(1, t * 2) * (t > INTRO.end - 0.6 ? Math.max(0, 1 - (t - INTRO.end + 0.6) * 3) : 1) * 70;
			o.fillStyle(0x000000, 1).fillRect(0, 0, W, bar).fillRect(0, H - bar, W, bar);
			const tt = t - INTRO.title;
			if (tt > 0 && t < INTRO.end - 0.4) {
				T.banner.setText(def.name).setColor('#ffffff').setAlpha(1).setScale(1);
				sub = def.title.slice(0, Math.floor(tt * 18));
			}
			else { T.banner.setAlpha(0); }
			T.sub.setY(266);
		}
		else if (st === 'warning') {
			const a = 0.25 + 0.2 * Math.sin(this.stateTime * 12);
			o.fillStyle(0xff0000, a).fillRect(0, 170, W, 120);
			o.fillStyle(0xffe000, 1);
			for (let x = -40 + ((this.stateTime * 120) % 40); x < W; x += 40) {
				o.fillTriangle(x, 170, x + 20, 170, x + 10, 160).fillTriangle(x, 290, x + 20, 290, x + 10, 300);
			}
			T.banner.setText('WARNING').setColor(blink ? '#ffffff' : '#ff4040').setAlpha(1).setScale(1);
			sub = 'A HUGE ENEMY IS APPROACHING';
			T.sub.setY(266);
		}
		else if (st === 'clear') {
			o.fillStyle(0x000010, 0.55).fillRect(0, 120, W, 300);
			T.banner.setText(`${def.name} CLEAR`).setColor('#80ffd0').setAlpha(1).setScale(1);
			T.sub.setY(266);
			sub = def.title;
			info = this.tally.slice(0, Math.max(0, Math.floor((this.stateTime - 1) / 0.8) + 1))
				.map(([n, v]) => `${n.padEnd(16, ' ')} ${String(v).padStart(7, ' ')}`).join('\n');
		}
		else if (st === 'continue') {
			o.fillStyle(0x000000, 0.6).fillRect(0, 0, W, H);
			T.banner.setText('CONTINUE?').setColor('#ffffff').setAlpha(1).setScale(1);
			sub = String(Math.max(0, 9 - Math.floor(this.stateTime)));
			info = (blink ? 'PRESS FIRE\n\n' : '\n\n') + `${this.continuesLeft} LEFT`;
			T.sub.setY(266);
		}
		else if (st === 'gameover') {
			o.fillStyle(0x000000, Math.min(0.8, this.stateTime)).fillRect(0, 0, W, H);
			T.banner.setText('GAME OVER').setColor('#ff5050').setAlpha(1).setScale(1);
			sub = `SCORE ${this.score}`;
			T.sub.setY(266);
		}
		else if (st === 'name') {
			o.fillStyle(0x000000, 0.7).fillRect(0, 0, W, H);
			T.banner.setText('NEW RECORD').setColor('#ffd040').setAlpha(1).setScale(1);
			const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ.!?';
			const n = this.nameEntry;
			sub = n.letters.map((l, i) => (i === n.pos && blink ? '_' : ABC[l])).join(' ');
			info = `SCORE ${this.score}\n\nUP/DOWN LETTER   FIRE NEXT`;
			T.sub.setY(270);
		}
		else if (st === 'ending') {
			o.fillStyle(0x000000, Math.min(0.75, this.stateTime * 0.2)).fillRect(0, 0, W, H);
			T.banner.setText(this.bossWon ? 'THE OVERMIND IS NO MORE' : 'THE OVERMIND ESCAPED...').setColor(this.bossWon ? '#ffffff' : '#ff7070').setAlpha(Math.min(1, this.stateTime)).setScale(0.7);
			sub = this.stateTime > 1.5 ? (this.bossWon ? 'THE NOVA LANCER RETURNS HOME' : 'TRY AGAIN, LANCER - DESTROY IT IN TIME') : '';
			info = this.stateTime > 3 ? `FINAL SCORE ${this.score}\nCREDITS USED ${this.credits}\nMAX CHAIN ${this.bestChain}\n\nTHANK YOU FOR PLAYING` : '';
			T.sub.setY(266);
		}
		else if (st === 'play' || st === 'boss') {
			if (T.banner.alpha > 0 && !this.tweens.isTweening(T.banner)) { T.banner.setAlpha(0); }
		}
		// Copper bars sweeping behind the big banner, demoscene style
		const ba = T.banner.alpha;
		if (ba > 0 && st !== 'title' && st !== 'ending') {
			const t = this.time.now / 1000, cy = T.banner.y + 34;
			const COPPER = [[0xff3060, 0xffe0a0], [0x30a0ff, 0xe0ffff], [0xa040ff, 0xffc0ff]];
			COPPER.forEach(([dark, light], j) => {
				const y = cy + Math.sin(t * 2.3 + j * 2.1) * 30;
				for (let r = -6; r <= 6; r++) {
					const k = 1 - Math.abs(r) / 7;
					const c = Phaser.Display.Color.Interpolate.ColorWithColor(
						Phaser.Display.Color.ValueToColor(dark), Phaser.Display.Color.ValueToColor(light), 100, Math.round(k * 100));
					o.fillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b), 0.32 * ba * (0.4 + k * 0.6)).fillRect(0, y + r * 2, W, 2);
				}
			});
		}
		T.sub.setText(sub);
		T.info.setText(info).setY(st === 'title' ? 320 : 300);
		if (st === 'title') { T.banner.setAlpha(0); }
	}
}
