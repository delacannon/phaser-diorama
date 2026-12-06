import * as Phaser from 'phaser';
import { AnimationSheet, Entity, type EntitySettings, type PointLight, Timer } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { G } from '../state';
import { createKanaTextures, ITEM, MONSTER_FRAME, MONSTER_TEX, monsterColor, monsterFrame, type MonsterKind, TEX, THEME_GUARDIAN, THEME_PREFIX, THEMES } from './assets';
import { createKanaAudio, type KanaAudio } from './audio';
import { DIRS, type Dungeon, flood, generateDungeon } from './dungeon';
import { KANA_FONT, type Script } from './kana';
import { type Card, KanaDeck, LEARNED_BOX, MASTERY_STREAK, type Question } from './srs';

/**
 * "Dungeons & Kanas" - a dungeon crawler that teaches hiragana and katakana.
 *
 * Portrait, played with one finger: tap (or swipe) to walk and turn through generated
 * mazes. Every yokai you meet shows a kana; tap its romaji before time runs out to
 * strike. "Ura" yokai (mirrored) ask the other way round: they show the romaji and you
 * pick the kana. Wrong answers hurt and send the kana back into a spaced repetition
 * queue (srs.ts), so the ones you miss come back until they stick. Kana are taught row by
 * row in study order (kana.ts); a new row unlocks when every unlocked kana is learned,
 * and 25 right answers in a row master a kana for good (see the grimoire).
 */

/** Size of the game (portrait) and of the 3D view at the top of it. */
const W = 540;
/** Height of the control panel below the view. */
const PANEL_H = 296;
/**
 * The game's height follows the phone's shape (see `startGame({ portrait })`), so these
 * are set in `create()`: the full height, the height of the 3D view, the safe areas
 * (notch, home bar) in game pixels, and the offset that centers the 960 pixel tall
 * menus and cards on taller screens.
 */
let H = 960;
let VIEW_H = 664;
let TOP = 0;
let BOTTOM = 0;
let OY = 0;

/** Tween times, in ms. */
const STEP_TIME = 230;
const TURN_TIME = 190;

/** Most hearts the player can have. */
const MAX_HP = 3;

/** The UI fonts. */
const PIXEL_FONT = '"Pixelify Sans", ui-monospace, monospace';

/** The palette: black lacquer, gold, washi paper, vermilion, jade and indigo. */
const PAL = {
	ink: 0x1b1420, lacquer: 0x2a1f33, panel: 0x17111d, wave: 0x261d2f, gold: 0xe2b15a, washi: 0xf3e7cb,
	vermilion: 0xd8432c, jade: 0x2f9e7a, indigo: 0x2f4f8f, plum: 0x6e2c58, dim: 0x2a2230
} as const;

/** How a button looks: fill, border and text color. */
interface Skin {
	fill: number;
	line: number;
	ink: string;
}

/** The button skins. */
const SKIN = {
	washi: { fill: PAL.washi, line: PAL.gold, ink: '#1b1420' },
	hint: { fill: 0xcfeccd, line: PAL.jade, ink: '#1b1420' },
	lacquer: { fill: PAL.lacquer, line: PAL.gold, ink: '#f3e7cb' },
	jade: { fill: PAL.jade, line: 0xbff0d8, ink: '#ffffff' },
	vermilion: { fill: PAL.vermilion, line: 0xffc8b0, ink: '#ffffff' },
	indigo: { fill: PAL.indigo, line: 0xb8ccff, ink: '#ffffff' },
	plum: { fill: PAL.plum, line: PAL.gold, ink: '#ffffff' },
	dim: { fill: PAL.dim, line: 0x4a3e52, ink: '#6a5e72' },
	potion: { fill: 0x2a1820, line: 0xe8604a, ink: '#ffd9cc' },
	lens: { fill: 0x18203a, line: 0x7aa0ff, ink: '#d6e2ff' }
} satisfies Record<string, Skin>;

/** Stats of a kind of monster. */
interface KindInfo {
	/** Name shown in combat. */
	name: string;
	/** Hits it takes. */
	hp: number;
	/** Seconds to answer each question. */
	time: number;
	/** Hearts lost on a wrong answer. */
	damage: number;
	/** Seconds per step while it hunts; 0 = it never moves. */
	step: number;
	/** Gold it drops. */
	gold: number;
	/** Its glow, if any. */
	light: { r: number; g: number; b: number; radius: number } | null;
	/** World units per sprite pixel. */
	scale: number;
	/** Height above the floor it floats at (0 = it stands). */
	fly: number;
}

/** The monsters. Faster ones give less time to answer. */
const KINDS: Record<MonsterKind, KindInfo> = {
	mochi: { name: 'Mochi Slime', hp: 1, time: 9, damage: 1, step: 1.5, gold: 1, light: null, scale: 0.42, fly: 0 },
	komori: { name: 'Komori Bat', hp: 1, time: 6, damage: 1, step: 0.55, gold: 2, light: null, scale: 0.45, fly: 16 },
	kasa: { name: 'Kasa-obake', hp: 1, time: 7, damage: 1, step: 0.8, gold: 2, light: null, scale: 0.5, fly: 0 },
	yurei: { name: 'Yūrei', hp: 2, time: 7.5, damage: 1, step: 1.1, gold: 3, light: { r: 0.3, g: 0.45, b: 0.7, radius: 80 }, scale: 0.52, fly: 10 },
	kappa: { name: 'Kappa', hp: 2, time: 6.5, damage: 1, step: 0.9, gold: 3, light: null, scale: 0.5, fly: 0 },
	kitsune: { name: 'Kitsune', hp: 2, time: 6, damage: 1, step: 0.7, gold: 4, light: { r: 0.25, g: 0.5, b: 0.9, radius: 90 }, scale: 0.52, fly: 0 },
	gaikotsu: { name: 'Gaikotsu Samurai', hp: 3, time: 5.5, damage: 1, step: 1.2, gold: 5, light: null, scale: 0.56, fly: 0 },
	oni: { name: 'Oni Guardian', hp: 4, time: 6.5, damage: 1, step: 0, gold: 8, light: { r: 0.7, g: 0.2, b: 0.15, radius: 110 }, scale: 0.66, fly: 0 }
};

const monsterSheet = new AnimationSheet(MONSTER_TEX, MONSTER_FRAME, MONSTER_FRAME);
const itemSheet = new AnimationSheet(TEX.ITEMS, 32, 32);
const doorSheet = new AnimationSheet(TEX.DOOR, 64, 64);
const sparkSheet = new AnimationSheet(TEX.SPARK, 8, 8);

/** Base for everything that sits on a tile (no physics; moved by tweens). */
class GridEntity extends Entity {
	gx = 0;
	gy = 0;
	hover = 0;
	override gravityFactor = 0;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.gx = Math.floor(x / TILESIZE);
		this.gy = Math.floor(y / TILESIZE);
		this.place(this.gx, this.gy);
	}

	/** Centers the entity on a (fractional) tile position. */
	place(gx: number, gy: number): void {
		this.pos.x = (gx + 0.5) * TILESIZE - this.size.x / 2;
		this.pos.y = (gy + 0.5) * TILESIZE - this.size.y / 2;
	}

	override update(): void {
		this.last.x = NaN;
		this.pos.z = this.hover;
		this.currentAnim?.update();
		this.updateQuad();
	}
}

/** A yokai. The scene runs its behaviour; this is the bobbing sprite. */
class Monster extends GridEntity {
	override size = { x: 20, y: 20 };
	override animSheet = monsterSheet;
	kind: MonsterKind = 'mochi';
	guardian = false;
	/** The dungeon theme: picks the color variant of the sprite. */
	theme = 0;
	/** An "ura" (mirrored) yokai: it asks the romaji, the player picks the kana. */
	reverse = false;
	hp = 1;
	maxHp = 1;
	awake = false;
	/** True while fighting the player: flying yokai come down to eye level, below the kana card. */
	engaged = false;
	/** True while its step towards the player is being animated. */
	moving = false;
	/** Seconds per question against this yokai (for its speed bolts). */
	time = 6;
	/** Seconds until its next step. */
	wait = 0;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		const info = KINDS[this.kind];
		this.scale = info.scale;
		this.light = this.reverse ? { r: 0.6, g: 0.3, b: 0.9, radius: 90 } : info.light;
		this.hp = this.maxHp = info.hp;
		this.flipX = this.reverse;
		this.addAnim('idle', this.kind === 'komori' ? 0.12 : 0.45, [0, 1].map(f => monsterFrame(this.theme, this.kind, f))).gotoRandomFrame();
		this.wait = info.step;
	}

	override update(): void {
		// Every yokai stands on the floor: no floating or flying
		this.hover = 0;
		super.update();
	}
}

/** A treasure chest; opens when stepped on. */
class Chest extends GridEntity {
	override size = { x: 16, y: 16 };
	override animSheet = itemSheet;
	override scale = 0.9;
	override hover = 1;
	opened = false;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('shut', 1, [ITEM.CHEST]);
		this.addAnim('open', 1, [ITEM.CHEST_OPEN]);
		this.currentAnim = this.anims.shut;
	}
}

/** The exit gate: an upright quad across the dead end that slides up. */
class Gate extends GridEntity {
	override size = { x: 64, y: 12 };
	override animSheet = doorSheet;
	override scale = 1;
	override rotateToView = false;
	override dynamicLight = false;
	override light = { r: 0.35, g: 0.8, b: 1, radius: 150 };
	lift = 0;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
	}

	/** Turns the quad so it faces a player coming from `dir` (index into DIRS). */
	face(dir: number): void {
		const alongX = dir % 2 === 0;
		this.size = alongX ? { x: 64, y: 12 } : { x: 12, y: 64 };
		this.tile!.quad.rotation[1] = alongX ? 0 : Math.PI / 2;
		this.place(this.gx, this.gy);
	}

	override update(): void {
		this.hover = this.lift;
		super.update();
	}
}

/**
 * @classdesc
 * A particle in the color of a yokai: the demo's Spark (physics, bounce, fade) with a
 * white sprite that is tinted by `color` (0xRRGGBB).
 */
class YokaiSpark extends Spark {
	override animSheet = sparkSheet;
	color = 0xffffff;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.tint();
	}

	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.tint();
	}

	/** Applies the color, a little lighter or darker per particle for some sparkle. */
	private tint(): void {
		const k = 0.75 + Math.random() * 0.5;
		const r = Math.min(1, ((this.color >> 16) & 255) / 255 * k), g = Math.min(1, ((this.color >> 8) & 255) / 255 * k), b = Math.min(1, (this.color & 255) / 255 * k);
		this.tile?.quad.setColor({ r, g, b });
	}
}

/** What the game is doing. */
type Mode = 'title' | 'explore' | 'combat' | 'clear' | 'dead' | 'grimoire';

/** A tappable button made of a Graphics background, a label and a Zone for input. */
interface Button {
	bg: Phaser.GameObjects.Graphics;
	label: Phaser.GameObjects.Text;
	zone: Phaser.GameObjects.Zone;
	x: number;
	y: number;
	w: number;
	h: number;
	/** Redraws the button with a skin. */
	paint(skin: Skin): void;
	/** Shows or hides the button. */
	show(on: boolean): void;
	/** Puts the button's parts at a display depth. */
	depth(d: number): void;
	enabled: boolean;
}

/** The current run (lost on a game over; the kana progress is kept separately). */
interface Run {
	floor: number;
	hp: number;
	gold: number;
	potions: number;
	lenses: number;
	shields: number;
	/** Hits the shield in hand can still take (it breaks at 0). */
	shieldHp: number;
	/** Floors the hourglass still lasts, this one included (+40% time); 0 = none. */
	hourglass: number;
	combo: number;
	bestCombo: number;
	/** Answers on this floor. */
	right: number;
	wrong: number;
}

/** A treasure that can be chosen at the end of a floor. */
interface Reward {
	name: string;
	text: string;
	icon: number;
	take(run: Run): void;
}

/** The treasures offered at the gate; three are drawn, one can be taken. */
const REWARDS: Reward[] = [
	{ name: 'Potion', text: 'Drink for +1 heart', icon: ITEM.POTION, take: r => { r.potions++; } },
	{ name: 'Lens of Truth', text: 'Removes 2 wrong answers', icon: ITEM.LENS, take: r => { r.lenses++; } },
	{ name: 'Shield', text: 'Blocks 3 hits, or repairs yours +1', icon: ITEM.SHIELD, take: r => { gainShield(r); } },
	{ name: 'Hourglass', text: 'More time for a floor, or +1 floor', icon: ITEM.HOURGLASS, take: r => { gainHourglass(r); } },
	{ name: 'Spirit Herb', text: 'Heals all hearts now', icon: ITEM.HEART, take: r => { r.hp = MAX_HP; } },
	{ name: 'Gold Pouch', text: '+12 gold', icon: ITEM.COIN, take: r => { r.gold += 12; } }
];

/** An item of the item bar. */
interface SlotItem {
	key: string;
	icon: number;
	skin: Skin;
	/** How many the player has (shield: shields, hourglass: 1 while active). */
	count(run: Run): number;
	/** The text next to the picture. */
	label(run: Run): string;
}

/** Hits a shield takes before it breaks. */
const SHIELD_HITS = 3;

/**
 * Gives the player a shield. There is only ever one: another one repairs the shield in
 * hand by one hit instead.
 *
 * @returns True if it was a repair.
 */
function gainShield(run: Run): boolean {
	if (run.shields > 0) {
		run.shieldHp = Math.min(SHIELD_HITS, run.shieldHp + 1);
		return true;
	}
	run.shields = 1;
	run.shieldHp = SHIELD_HITS;
	return false;
}

/**
 * Gives the player an hourglass: more time to answer for one floor. There is only ever
 * one: another one makes it last one floor longer.
 *
 * @returns True if it extended the hourglass in hand.
 */
function gainHourglass(run: Run): boolean {
	run.hourglass++;
	return run.hourglass > 1;
}

/** The four slots of the item bar, always in this order. */
const SLOT_ITEMS: SlotItem[] = [
	{ key: 'potion', icon: ITEM.POTION, skin: { fill: 0x2a1820, line: 0xe8604a, ink: '#ffd9cc' }, count: r => r.potions, label: r => `×${r.potions}` },
	{ key: 'lens', icon: ITEM.LENS, skin: { fill: 0x18203a, line: 0x7aa0ff, ink: '#d6e2ff' }, count: r => r.lenses, label: r => `×${r.lenses}` },
	{ key: 'shield', icon: ITEM.SHIELD, skin: { fill: 0x1c2430, line: 0xa8b4c8, ink: '#e0e8f4' }, count: r => r.shields, label: r => r.shields ? `${r.shieldHp}/${SHIELD_HITS}` : '—' },
	{ key: 'hourglass', icon: ITEM.HOURGLASS, skin: { fill: 0x2a2418, line: 0xe2b15a, ink: '#ffe9b0' }, count: r => r.hourglass > 0 ? 1 : 0, label: r => r.hourglass > 0 ? `${r.hourglass}F` : '—' }
];

/** Price of resting at the shrine (between floors). */
const SHRINE_PRICE = 10;

/**
 * @classdesc
 * The scene of "Dungeons & Kanas" (see the top of this file).
 */
export class KanaScene extends DioramaScene {
	/** The decks of both scripts (created when first used). */
	private readonly decks: Partial<Record<Script, KanaDeck>> = {};
	private script: Script = 'hiragana';
	private mode: Mode = 'title';
	/** The mode to go back to when the grimoire is closed. */
	private returnMode: Mode = 'title';
	private run!: Run;
	private dungeon!: Dungeon;
	private audio!: KanaAudio;

	// Player on the grid and the tweened view
	private gx = 0;
	private gy = 0;
	private facing = 0;
	private readonly view = { x: 0, y: 0, angle: 0, bob: 0, z: 0 };
	private busy = false;
	private walking = false;
	private torch!: PointLight;
	private explored: boolean[][] = [];
	/** Steps from every tile to the player, refreshed when the player moves. */
	private toPlayer: number[][] = [];

	private monsters: Monster[] = [];
	/** Seconds after a fight before another yokai may engage (one fight at a time). */
	private engageCooldown = 0;
	private chests: Chest[] = [];
	private gate!: Gate;

	// Combat
	private foe: Monster | null = null;
	private question: Question | null = null;
	/** Seconds left to answer, and the total. */
	private timeLeft = 0;
	private timeTotal = 1;
	/** True while the answer is being shown (the timer is stopped). */
	private resolving = false;
	/** True from the start of a fight until the player faces the yokai up close. */
	private awaitingFace = false;
	/** Options removed by a lens. */
	private hidden = new Set<number>();

	// Intro of new kana
	/** Set while a new kana's card is shown in a fight (the timer waits): closes it. */
	private introDone: (() => void) | null = null;

	// UI
	private panel!: Phaser.GameObjects.Graphics;
	private hud!: Phaser.GameObjects.Text;
	private hearts!: Phaser.GameObjects.Graphics;
	private minimap!: Phaser.GameObjects.Graphics;
	private moveButtons: Button[] = [];
	/** The item bar: a fixed slot per item, dimmed while the player has none. */
	private slots: { item: SlotItem; button: Button; icon: Phaser.GameObjects.Image }[] = [];
	/** The arrows on the move buttons. */
	private moveIcons!: Phaser.GameObjects.Graphics;
	private answerButtons: Button[] = [];
	/** The combo badge next to the kana card, and the speed bolts under the yokai's name. */
	private comboText!: Phaser.GameObjects.Text;
	private foeIcons!: Phaser.GameObjects.Graphics;
	private bubble!: Phaser.GameObjects.Graphics;
	private kanaText!: Phaser.GameObjects.Text;
	private hintText!: Phaser.GameObjects.Text;
	private foeText!: Phaser.GameObjects.Text;
	private timerBar!: Phaser.GameObjects.Graphics;
	private overlay!: Phaser.GameObjects.Graphics;
	private overlayObjects: (Phaser.GameObjects.GameObject | Phaser.Time.TimerEvent)[] = [];
	private overlayButtons: Button[] = [];
	private soundButton!: Button;
	private fullButton!: Button;
	private bookButton!: Button;
	private voiceOn = true;
	private toast!: Phaser.GameObjects.Text;
	/** The first person katana, and how far it is swung (0..1). */
	private sword!: Phaser.GameObjects.Image;
	private readonly swing = { t: 0 };
	/** The first person shield, and how far it is raised to block (0..1). */
	private shield!: Phaser.GameObjects.Image;
	private readonly guard = { t: 0 };
	private swipeStart: { x: number; y: number } | null = null;
	/** Taps on the view are ignored until this time (scene clock, ms). */
	private inputGuard = 0;
	private bestFloor = 0;
	/** True once speech was unlocked by a user gesture. */
	private speechReady = false;
	/** Spawns the drifting kana of the title screen. */
	private titleTimer: Phaser.Time.TimerEvent | null = null;

	constructor() {
		super('kana');
	}

	/**
	 * Reads the game size and the safe area insets of the device (CSS
	 * `env(safe-area-inset-*)`), and lays out the view, the panel and the menus.
	 */
	private measureScreen(): void {
		H = this.scale.height;
		const probe = document.createElement('div');
		probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
		document.body.appendChild(probe);
		const css = getComputedStyle(probe);
		const visible = document.getElementById('game')?.getBoundingClientRect().height || window.innerHeight;
		const toGame = H / Math.max(1, visible);
		TOP = Math.round(parseFloat(css.paddingTop || '0') * toGame);
		BOTTOM = Math.round(parseFloat(css.paddingBottom || '0') * toGame);
		probe.remove();
		// A small margin at the bottom even without a home bar inset
		BOTTOM = Math.max(BOTTOM, 10);
		VIEW_H = H - PANEL_H - BOTTOM;
		OY = Math.max(TOP, Math.round((H - 960) / 2));
	}

	/** The deck of the script being learned. */
	private get deck(): KanaDeck {
		return this.deckOf(this.script);
	}

	private deckOf(script: Script): KanaDeck {
		return (this.decks[script] ??= new KanaDeck(script));
	}

	create(): void {
		this.measureScreen();
		createKanaTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: 72, width: W, height: VIEW_H });
		G.sfx = createSfx(this);
		this.audio = createKanaAudio(this);
		// The scene restarts when the phone's screen changes size: stop this audio then
		this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.audio.dispose());
		this.overlayObjects = [];
		this.overlayButtons = [];
		const world = diorama.world;
		world.registerEntities({ Monster, Chest, Gate, Spark, YokaiSpark });
		world.gravity = 6;
		world.clearColor = [0, 0, 0];

		try {
			this.voiceOn = localStorage.getItem('dungeons-and-kanas-sound') !== 'off';
			this.bestFloor = Number(localStorage.getItem('dungeons-and-kanas-best') ?? 0);
			this.script = localStorage.getItem('dungeons-and-kanas-script') === 'katakana' ? 'katakana' : 'hiragana';
		}
		catch { /* no storage */ }
		this.audio.setEnabled(this.voiceOn);

		this.createUi();
		this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => this.pointerDown(p));
		this.input.on(Phaser.Input.Events.POINTER_UP, (p: Phaser.Input.Pointer) => this.pointerUp(p));
		// Keyboard for desktop: arrows walk and turn, 1-4 answer
		const kb = this.input.keyboard!;
		kb.on('keydown-UP', () => this.walk());
		kb.on('keydown-W', () => this.walk());
		kb.on('keydown-LEFT', () => this.turn(-1));
		kb.on('keydown-A', () => this.turn(-1));
		kb.on('keydown-RIGHT', () => this.turn(1));
		kb.on('keydown-D', () => this.turn(1));
		['ONE', 'TWO', 'THREE', 'FOUR'].forEach((k, i) => kb.on(`keydown-${k}`, () => this.choose(i)));
		kb.on('keydown-SPACE', () => this.advance());
		kb.on('keydown-ENTER', () => this.advance());
		kb.on('keydown-G', () => this.toggleGrimoire());

		this.newRun();
		this.showTitle();
	}

	// ------------------------------------------------------------------
	// UI building

	/** A text style; `stroke: false` for dark text on light buttons. */
	private style(size: number, color = '#f3e7cb', font = PIXEL_FONT, stroke = true): Phaser.Types.GameObjects.Text.TextStyle {
		return {
			fontFamily: font, fontSize: `${size}px`, color, align: 'center',
			stroke: '#0c080e', strokeThickness: stroke ? Math.max(3, Math.round(size / 9)) : 0
		};
	}

	/**
	 * Creates a button; `onTap` runs when it is tapped while enabled and visible. With
	 * `up` it fires on pointer up (needed for fullscreen, which browsers only allow then).
	 */
	private button(x: number, y: number, w: number, h: number, text: string, size: number, onTap: () => void, opts: { skin?: Skin; font?: string; up?: boolean } = {}): Button {
		const bg = this.add.graphics();
		const label = this.add.text(x + w / 2, y + h / 2, text, this.style(size, '#f3e7cb', opts.font)).setOrigin(0.5);
		const zone = this.add.zone(x, y, w, h).setOrigin(0).setInteractive();
		const r = Math.min(16, h / 3);
		const b: Button = {
			bg, label, zone, x, y, w, h, enabled: true,
			paint: skin => {
				const x = b.x;
				bg.clear();
				bg.fillStyle(0x000000, 0.4).fillRoundedRect(x + 2, y + 5, w, h, r);
				bg.fillStyle(skin.fill, 1).fillRoundedRect(x, y, w, h, r);
				bg.fillStyle(0xffffff, 0.12).fillRoundedRect(x + 4, y + 3, w - 8, h * 0.38, r * 0.7);
				bg.fillStyle(0x000000, 0.12).fillRoundedRect(x + 4, y + h * 0.72, w - 8, h * 0.24, r * 0.7);
				bg.lineStyle(3, skin.line, 1).strokeRoundedRect(x, y, w, h, r);
				bg.lineStyle(1, skin.line, 0.35).strokeRoundedRect(x + 5, y + 5, w - 10, h - 10, Math.max(2, r - 4));
				const light = skin.ink !== '#1b1420';
				label.setColor(skin.ink).setStroke('#0c080e', light ? Math.max(3, Math.round(size / 9)) : 0);
			},
			show: on => { bg.setVisible(on); label.setVisible(on); zone.setVisible(on); if (on) { zone.setInteractive(); } else { zone.disableInteractive(); } },
			depth: d => { bg.setDepth(d); label.setDepth(d + 1); zone.setDepth(d + 2); }
		};
		zone.on(opts.up ? 'pointerup' : 'pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => {
			e.stopPropagation();
			if (b.enabled && zone.visible) {
				this.tweens.add({ targets: label, scale: 0.88, duration: 60, yoyo: true });
				onTap();
			}
		});
		b.paint(opts.skin ?? SKIN.lacquer);
		return b;
	}

	private createUi(): void {
		const top = VIEW_H;
		this.panel = this.add.graphics();
		this.hearts = this.add.graphics();
		this.hud = this.add.text(12, 40 + TOP, '', { ...this.style(20), align: 'left' });
		this.minimap = this.add.graphics();

		// Explore: turn left, walk, turn right (big, for one thumb), potion
		const by = top + 44, bh = 136;
		this.moveButtons = [
			this.button(40, by, 132, bh, '', 20, () => this.turn(-1)),
			this.button(192, by, 156, bh, '', 20, () => this.walk(), { skin: SKIN.plum }),
			this.button(368, by, 132, bh, '', 20, () => this.turn(1))
		];
		// The icons are drawn as shapes, so they sit exactly in the middle of the buttons
		this.moveIcons = this.add.graphics();
		const [left, walk, right] = this.moveButtons.map(b => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }));
		this.drawTurnIcon(left.x, left.y, -1);
		this.drawTurnIcon(right.x, right.y, 1);
		const tri = (g: Phaser.GameObjects.Graphics, grow: number): void => {
			g.fillTriangle(walk.x, walk.y - 26 - grow * 1.6, walk.x - 30 - grow * 1.4, walk.y + 24 + grow * 0.8, walk.x + 30 + grow * 1.4, walk.y + 24 + grow * 0.8);
		};
		this.moveIcons.fillStyle(0x0c080e, 1);
		tri(this.moveIcons, 4);
		this.moveIcons.fillStyle(0xf3e7cb, 1);
		tri(this.moveIcons, 0);
		// The item bar: four fixed slots (potion, lens, shield, hourglass)
		this.textures.get(TEX.ITEMS).setFilter(Phaser.Textures.FilterMode.NEAREST);
		const sw = 120, gap = 10, sx = (W - (sw * 4 + gap * 3)) / 2;
		this.slots = SLOT_ITEMS.map((item, i) => {
			const button = this.button(sx + i * (sw + gap), top + 232, sw, 46, '', 22, () => this.useItem(item));
			const icon = this.add.image(button.x + 32, button.y + 23, TEX.ITEMS, `item${item.icon}`).setScale(1.3).setDepth(1);
			button.label.setPosition(button.x + 82, button.y + 23);
			return { item, button, icon };
		});

		// Combat: 4 big answers, 2 x 2
		this.answerButtons = [0, 1, 2, 3].map(i => this.button(
			18 + (i % 2) * 262, top + 16 + Math.floor(i / 2) * 102, 242, 94, '', 64, () => this.choose(i), { skin: SKIN.washi }
		));

		// The kana bubble over the monster
		this.bubble = this.add.graphics();
		this.kanaText = this.add.text(W / 2, 100 + TOP, '', this.style(124, '#1b1420', KANA_FONT, false)).setOrigin(0.5);
		this.hintText = this.add.text(W / 2, 168 + TOP, '', this.style(21, '#ffe070')).setOrigin(0.5);
		this.foeText = this.add.text(W / 2, VIEW_H - 42, '', this.style(21)).setOrigin(0.5);
		this.timerBar = this.add.graphics();
		this.foeIcons = this.add.graphics();
		this.comboText = this.add.text(W / 2 + 128, 58 + TOP, '', this.style(34, '#ffd040')).setOrigin(0.5).setAngle(8);

		// The player's katana, bottom right of the view
		this.textures.get(TEX.SWORD).setFilter(Phaser.Textures.FilterMode.NEAREST);
		this.sword = this.add.image(W + 6, VIEW_H + 20, TEX.SWORD, 'f0').setOrigin(1, 1).setScale(1.12).setDepth(-500);
		// The shield, bottom left, while the player has one
		this.textures.get(TEX.SHIELD).setFilter(Phaser.Textures.FilterMode.NEAREST);
		this.shield = this.add.image(-40, VIEW_H + 40, TEX.SHIELD, 's0').setOrigin(0, 1).setDepth(-500);

		this.toast = this.add.text(W / 2, VIEW_H / 2 + 60, '', this.style(30, '#ffe070')).setOrigin(0.5).setDepth(50);

		this.overlay = this.add.graphics().setDepth(100);
		// Top right: grimoire, fullscreen, sound
		this.bookButton = this.button(W - 186, 8 + TOP, 56, 46, '書', 26, () => this.toggleGrimoire(), { font: KANA_FONT });
		this.fullButton = this.button(W - 124, 8 + TOP, 56, 46, '⛶', 28, () => this.toggleFullscreen(), { up: true });
		this.soundButton = this.button(W - 62, 8 + TOP, 56, 46, '♪', 28, () => this.toggleSound());
		for (const b of [this.bookButton, this.fullButton, this.soundButton]) { b.depth(130); }
		if (!this.scale.fullscreen.available) { this.fullButton.show(false); }
		this.scale.on(Phaser.Scale.Events.ENTER_FULLSCREEN, () => this.fullButton.label.setText('⤡'));
		this.scale.on(Phaser.Scale.Events.LEAVE_FULLSCREEN, () => this.fullButton.label.setText('⛶'));
		this.paintSound();
	}

	/**
	 * Draws a curved "turn" arrow centered on (cx, cy): an arc over the top with the
	 * arrow head pointing down on the side it turns to.
	 *
	 * @param dir - -1 turns left, 1 turns right.
	 */
	private drawTurnIcon(cx: number, cy: number, dir: number): void {
		const g = this.moveIcons, r = 24, y = cy + 6;
		for (const [color, width, grow] of [[0x0c080e, 16, 3], [0xf3e7cb, 9, 0]] as const) {
			g.lineStyle(width, color, 1);
			g.beginPath();
			g.arc(cx, y, r, -Math.PI, 0, false);
			g.strokePath();
			const hx = cx + dir * r;
			g.fillStyle(color, 1).fillTriangle(hx - 13 - grow, y - 4 - grow * 0.5, hx + 13 + grow, y - 4 - grow * 0.5, hx, y + 12 + grow);
		}
	}

	/** Removes the texts, images and buttons of the overlay. */
	private clearOverlay(): void {
		this.overlay.clear().setY(OY);
		this.titleTimer?.remove();
		this.titleTimer = null;
		this.overlayObjects.forEach(o => {
			if (o instanceof Phaser.Time.TimerEvent) { o.remove(); return; }
			this.tweens.killTweensOf(o);
			o.destroy();
		});
		this.overlayButtons.forEach(b => { b.bg.destroy(); b.label.destroy(); b.zone.destroy(); });
		this.overlayObjects = [];
		this.overlayButtons = [];
	}

	/** Adds a text to the overlay. */
	private overlayText(x: number, y: number, text: string, size: number, color?: string, font?: string): Phaser.GameObjects.Text {
		const t = this.add.text(x, y + OY, text, this.style(size, color, font)).setOrigin(0.5).setDepth(110);
		this.overlayObjects.push(t);
		return t;
	}

	/** Adds an item icon to the overlay. */
	private overlayIcon(x: number, y: number, icon: number, scale = 2): Phaser.GameObjects.Image {
		const img = this.add.image(x, y + OY, TEX.ITEMS, `item${icon}`).setScale(scale).setDepth(111);
		this.overlayObjects.push(img);
		return img;
	}

	/** Adds a button to the overlay. */
	private overlayButton(x: number, y: number, w: number, h: number, text: string, size: number, onTap: () => void, skin: Skin = SKIN.lacquer, font?: string): Button {
		const b = this.button(x, y + OY, w, h, text, size, onTap, { skin, font });
		b.depth(110);
		this.overlayButtons.push(b);
		return b;
	}

	/** Draws a lacquer card with a gold frame over the dimmed screen. */
	private overlayCard(y: number, h: number, alpha = 0.95): void {
		const g = this.overlay, x = 22, w = W - 44;
		g.fillStyle(0x000000, 0.6).fillRect(0, -OY, W, H);
		g.fillStyle(PAL.panel, alpha).fillRoundedRect(x, y, w, h, 20);
		this.drawWaves(g, x + 6, y + 6, w - 12, h - 12, 0x1e1726);
		g.lineStyle(4, PAL.gold, 1).strokeRoundedRect(x, y, w, h, 20);
		g.lineStyle(1, PAL.gold, 0.45).strokeRoundedRect(x + 8, y + 8, w - 16, h - 16, 14);
		// Little diamonds on the corners
		for (const [cx, cy] of [[x + 8, y + 8], [x + w - 8, y + 8], [x + 8, y + h - 8], [x + w - 8, y + h - 8]]) {
			g.fillStyle(PAL.gold, 1).fillTriangle(cx - 6, cy, cx, cy - 6, cx + 6, cy).fillTriangle(cx - 6, cy, cx, cy + 6, cx + 6, cy);
		}
	}

	/** A faint seigaiha (wave) pattern, the classic Japanese texture. */
	private drawWaves(g: Phaser.GameObjects.Graphics, x0: number, y0: number, w: number, h: number, color: number): void {
		g.lineStyle(2, color, 1);
		for (let row = 0, y = y0 + 16; y < y0 + h; y += 14, row++) {
			for (let x = x0 + (row % 2 ? 0 : 16); x < x0 + w + 16; x += 32) {
				for (const r of [15, 10, 5]) {
					const left = Math.max(x - r, x0), right = Math.min(x + r, x0 + w);
					if (right <= left) { continue; }
					g.beginPath();
					g.arc(x, y, r, Math.PI, 0, false);
					g.strokePath();
				}
			}
		}
	}

	/** Shows the UI of a mode. */
	private layout(): void {
		const explore = this.mode === 'explore', combat = this.mode === 'combat';
		this.moveButtons.forEach(b => b.show(explore));
		this.moveIcons.setVisible(explore);
		const asking = combat && !!this.question;
		this.answerButtons.forEach(b => b.show(asking));
		for (const { item, button, icon } of this.slots) {
			const count = item.count(this.run);
			button.show(explore || combat);
			icon.setVisible(explore || combat).setAlpha(count > 0 ? 1 : 0.3);
			button.label.setText(item.label(this.run));
			// Always tappable: items that can't be used now explain why
			button.enabled = true;
			button.paint(count > 0 ? item.skin : SKIN.dim);
		}
		this.bubble.setVisible(asking);
		this.comboText.setVisible(combat && this.run.combo >= 2);
		this.foeIcons.setVisible(combat);
		this.kanaText.setVisible(asking);
		this.hintText.setVisible(asking);
		this.foeText.setVisible(combat);
		this.timerBar.setVisible(combat);
		this.bookButton.show(['title', 'explore', 'clear', 'grimoire'].includes(this.mode));
		this.drawPanel();
		// The adventure is saved whenever something changes while playing
		if (this.mode === 'explore' || this.mode === 'combat' || this.mode === 'clear') { this.saveRun(); }
	}

	/** The lacquer panel below the view, with a gold rule and waves. */
	private drawPanel(): void {
		const g = this.panel, top = VIEW_H;
		g.clear();
		g.fillStyle(PAL.panel, 1).fillRect(0, top, W, H - top);
		this.drawWaves(g, 0, top + 8, W, H - top, PAL.wave);
		g.fillStyle(PAL.gold, 1).fillRect(0, top, W, 5);
		g.fillStyle(0x5a3a1e, 1).fillRect(0, top + 5, W, 2);
		g.fillStyle(PAL.gold, 0.6).fillRect(0, top + 9, W, 1);
	}

	// ------------------------------------------------------------------
	// Run and floors

	/** localStorage key of the saved adventure of a script. */
	private runKey(script: Script): string {
		return `dungeons-and-kanas-run-${script}`;
	}

	/** The saved adventure of a script, if there is one. */
	private loadRun(script: Script): Run | null {
		try {
			const saved = JSON.parse(localStorage.getItem(this.runKey(script)) ?? 'null') as Partial<Run> | null;
			return saved && saved.floor && saved.hp
				? { ...this.newRunState(), ...saved, shields: Math.min(1, saved.shields ?? 0), hourglass: Math.max(0, Number(saved.hourglass) || 0), combo: 0 }
				: null;
		}
		catch { return null; }
	}

	/** Saves the adventure (called whenever the HUD changes while playing). */
	private saveRun(): void {
		try { localStorage.setItem(this.runKey(this.script), JSON.stringify(this.run)); }
		catch { /* no storage */ }
	}

	/** Forgets the saved adventure of the current script (after a game over). */
	private clearRun(): void {
		try { localStorage.removeItem(this.runKey(this.script)); }
		catch { /* no storage */ }
	}

	private newRun(): void {
		this.run = this.newRunState();
	}


	private newRunState(): Run {
		return { floor: 1, hp: MAX_HP, gold: 0, potions: 1, lenses: 1, shields: 0, shieldHp: SHIELD_HITS, hourglass: 0, combo: 0, bestCombo: 0, right: 0, wrong: 0 };
	}

	/** Generates and loads a floor. */
	private startFloor(): void {
		const world = this.diorama.world;
		this.tweens.killAll();
		const d = this.dungeon = generateDungeon(this.run.floor, (Date.now() ^ (this.run.floor * 7919)) >>> 0);
		world.loadLevel(d.level);
		const theme = THEMES[d.theme];
		world.ambient = theme.ambient;
		this.diorama.renderer.setFog(theme.fog, 70, 400);

		// Some yokai are "ura" (mirrored) and ask the other way round
		const reverseChance = this.run.floor === 1 ? 0.15 : 0.3;
		this.monsters = d.monsters.map(m => world.spawnEntity(Monster, m.x * TILESIZE, m.y * TILESIZE, {
			kind: m.kind, guardian: m.guardian, theme: d.theme, reverse: !m.guardian && Math.random() < reverseChance
		}));
		for (const m of this.monsters) {
			if (m.guardian) { m.hp = m.maxHp = KINDS.oni.hp + Math.floor((this.run.floor - 1) / 2); }
		}
		this.chests = d.chests.map(c => world.spawnEntity(Chest, c.x * TILESIZE, c.y * TILESIZE));
		this.gate = world.spawnEntity(Gate, d.exit.x * TILESIZE, d.exit.y * TILESIZE);
		this.gate.face(d.exitDir);

		this.torch = { x: 0, y: 0, z: 36, radius: 240, ...theme.torch };
		world.lights.push(this.torch);

		this.gx = d.start.x;
		this.gy = d.start.y;
		this.facing = d.facing;
		Object.assign(this.view, { x: this.gx, y: this.gy, angle: -this.facing * Math.PI / 2, bob: 0, z: 0 });
		this.explored = d.solid.map(r => r.map(() => false));
		this.busy = false;
		this.walking = false;
		this.foe = null;
		this.engageCooldown = 0;
		this.run.right = this.run.wrong = 0;
		this.explore();
		this.refreshFlood();
	}

	/** The title screen: the logo over the dungeon, and a seal to tap for each script. */
	private showTitle(): void {
		this.mode = 'title';
		this.audio.title(true);
		this.startFloor();
		this.layout();
		this.clearOverlay();
		const g = this.overlay;
		// Vignette: dark at the top and bottom, the dungeon turning in between
		g.fillStyle(0x0c080e, 0.95).fillRect(0, -OY, W, OY);
		g.fillGradientStyle(0x0c080e, 0x0c080e, 0x0c080e, 0x0c080e, 0.95, 0.95, 0, 0).fillRect(0, 0, W, 330);
		g.fillGradientStyle(0x0c080e, 0x0c080e, 0x0c080e, 0x0c080e, 0, 0, 0.98, 0.98).fillRect(0, 420, W, 200);
		g.fillStyle(0x0c080e, 0.98).fillRect(0, 620, W, H);

		// Kana drifting up like embers
		const pool = [...this.deckOf('hiragana').cards, ...this.deckOf('katakana').cards].filter(c => c.kana.kana.length === 1);
		this.titleTimer = this.time.addEvent({
			delay: 260, loop: true, callback: () => {
				const c = pool[Math.floor(Math.random() * pool.length)];
				const t = this.add.text(20 + Math.random() * (W - 40), 640 + OY, c.kana.kana, this.style(18 + Math.random() * 26, '#ffd9a0', KANA_FONT, false))
					.setOrigin(0.5).setAlpha(0).setDepth(105);
				this.overlayObjects.push(t);
				this.tweens.add({ targets: t, y: 120 + OY + Math.random() * 200, duration: 5000 + Math.random() * 3000, ease: 'Sine.easeOut' });
				this.tweens.add({
					targets: t, alpha: { from: 0, to: 0.12 + Math.random() * 0.3 }, duration: 1600, yoyo: true, hold: 1800,
					onComplete: () => { const k = this.overlayObjects.indexOf(t); if (k >= 0) { this.overlayObjects.splice(k, 1); } t.destroy(); }
				});
			}
		});

		// The logo
		const logo = (y: number, text: string, size: number, color: string, font = PIXEL_FONT): Phaser.GameObjects.Text =>
			this.overlayText(W / 2, y, text, size, color, font).setShadow(0, 6, '#000000', 8, true, true).setDepth(112);
		logo(92, 'ダ ン ジ ョ ン', 26, '#e2b15a', KANA_FONT).setStroke('#0c080e', 5);
		const shines = [this.waveWord(150 + OY, 'DUNGEONS', 76, '#ffe6b0', '#3a1410', 0), this.waveWord(222 + OY, '& KANAS', 76, '#ff6a45', '#2a0a08', 4)];
		// Prismatic shine: a band of rainbow light sweeps across the words, lighting up
		// each letter's additive copy as it passes
		let t = 0;
		this.overlayObjects.push(this.time.addEvent({
			delay: 30, loop: true, callback: () => {
				t += 0.03;
				const cycle = 2.6, p = (t % cycle) / 1.6 * 1.6 - 0.3;
				shines.forEach((word, k) => word.forEach(({ glint, u }) => {
					const band = Math.max(0, 1 - Math.abs(u - (p - k * 0.15)) / 0.16);
					const c = Phaser.Display.Color.HSVToRGB((t * 0.25 + u * 0.6 + k * 0.3) % 1, 0.7, 1) as Phaser.Types.Display.ColorObject;
					glint.setAlpha(band * 0.95).setTint(Phaser.Display.Color.GetColor(c.r, c.g, c.b));
				}));
			}
		}));
		const kana = logo(288, 'か な', 30, '#f3e7cb', KANA_FONT).setStroke('#0c080e', 5);
		this.tweens.add({ targets: kana, alpha: 0.5, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

		// Three yokai of the current floor's theme, bobbing
		this.textures.get(MONSTER_TEX).setFilter(Phaser.Textures.FilterMode.NEAREST);
		const theme = this.dungeon.theme;
		// Standing on one ground line, with shadows; they breathe instead of floating
		const ground = 560;
		const shadows = this.add.graphics().setDepth(107).setY(OY);
		this.overlayObjects.push(shadows);
		([['kitsune', 118, 2.1], ['mochi', 424, 1.9], ['oni', 270, 2.8]] as const).forEach(([kind, x, scale], i) => {
			shadows.fillStyle(0x000000, 0.45).fillEllipse(x, ground - 2, 30 * scale, 7 * scale);
			const img = this.add.image(x, ground + OY + 2 * scale, MONSTER_TEX, `m${monsterFrame(theme, kind, 0)}`).setOrigin(0.5, 1).setScale(scale).setDepth(108);
			this.overlayObjects.push(img);
			this.tweens.add({ targets: img, scaleY: scale * 0.95, scaleX: scale * 1.03, duration: 700 + i * 150, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
			let f = 0;
			this.overlayObjects.push(this.time.addEvent({ delay: 450, loop: true, callback: () => img.setFrame(`m${monsterFrame(theme, kind, f = 1 - f)}`) }));
		});

		// The two seals: tap one to play that script; the ring shows how much is mastered
		([['hiragana', 'あ', 'HIRAGANA', PAL.vermilion], ['katakana', 'ア', 'KATAKANA', PAL.indigo]] as const).forEach(([script, glyph, name, color], i) => {
			const deck = this.deckOf(script);
			const cx = 140 + i * 260, cy = 735, r = 92;
			const ring = deck.mastered / deck.cards.length;
			const last = script === this.script;
			if (last) {
				const glow = this.add.graphics().setDepth(109).setY(OY);
				glow.fillStyle(PAL.gold, 0.25).fillCircle(cx, cy, r + 16);
				this.overlayObjects.push(glow);
				this.tweens.add({ targets: glow, alpha: 0.3, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
			}
			g.fillStyle(0x000000, 0.5).fillCircle(cx + 3, cy + 7, r);
			g.fillStyle(color, 1).fillCircle(cx, cy, r);
			g.fillStyle(0xffffff, 0.1).fillCircle(cx - 22, cy - 26, r * 0.55);
			g.lineStyle(10, 0x0c080e, 0.6).strokeCircle(cx, cy, r - 6);
			if (ring > 0) {
				g.lineStyle(10, 0xffe9a0, 1).beginPath();
				g.arc(cx, cy, r - 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ring, false);
				g.strokePath();
			}
			g.lineStyle(4, PAL.gold, 1).strokeCircle(cx, cy, r);
			g.lineStyle(1.5, PAL.gold, 0.6).strokeCircle(cx, cy, r - 14);
			this.overlayText(cx, cy - 4, glyph, 104, '#ffffff', KANA_FONT).setStroke('#0c080e', 8).setDepth(111);
			const saved = this.loadRun(script);
			this.overlayText(cx, cy + r + 30, saved ? `${name} · B${saved.floor}F` : name, 24, last ? '#ffe6b0' : '#c8b8a8');
			this.overlayText(cx, cy + r + 58, deck.cards.some(c => c.seen) ? `★ ${deck.mastered}/${deck.cards.length}` : 'NEW', 17, '#e2b15a');
			const zone = this.add.zone(cx - r, cy - r + OY, r * 2, r * 2).setOrigin(0).setInteractive().setDepth(115);
			zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => { e.stopPropagation(); this.begin(script); });
			this.overlayObjects.push(zone);
		});
	}

	/**
	 * A word of the logo: every letter bobs in a wave, and has an additive white copy
	 * (its "glint") that the title's prismatic shine lights up.
	 *
	 * @returns Each letter's glint and its position across the word (0..1).
	 */
	private waveWord(y: number, text: string, size: number, color: string, stroke: string, offset: number): { glint: Phaser.GameObjects.Text; u: number }[] {
		const make = (ch: string, fill: string, line: string): Phaser.GameObjects.Text =>
			this.add.text(0, y, ch, this.style(size, fill)).setOrigin(0.5).setStroke(line, 12).setDepth(112);
		const letters = [...text].map(ch => make(ch, color, stroke));
		const width = letters.reduce((sum, l) => sum + l.width - 10, 0);
		let x = W / 2 - width / 2;
		return letters.map((l, i) => {
			l.setX(x + (l.width - 10) / 2);
			const u = (l.x - (W / 2 - width / 2)) / width;
			x += l.width - 10;
			const glint = make(l.text, '#ffffff', '#000000').setPosition(l.x, y).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setDepth(113);
			this.overlayObjects.push(l, glint);
			this.tweens.add({ targets: [l, glint], y: y - 7, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: (i + offset) * 110 });
			return { glint, u };
		});
	}

	/** Starts playing a script from the title: introduces new kana first if needed. */
	private begin(script: Script): void {
		this.script = script;
		try { localStorage.setItem('dungeons-and-kanas-script', script); }
		catch { /* no storage */ }
		this.unlockSpeech();
		this.audio.title(false);
		// The title's dungeon is only scenery: the adventure continues from the saved
		// floor (or starts on floor 1), on the start tile of a fresh layout
		this.run = this.loadRun(script) ?? this.newRunState();
		this.startFloor();
		this.enterExplore();
		this.tryUnlock();
	}

	/**
	 * Unlocks the next row of kana if the player is ready (`KanaDeck.canUnlock()`).
	 * Checked whenever a floor starts and after a game over. The new kana are introduced
	 * one by one, right before their first question in a fight.
	 *
	 * @returns True if a row was unlocked.
	 */
	private tryUnlock(): boolean {
		if (!this.deck.canUnlock()) { return false; }
		const added = this.deck.unlock();
		const row = this.deck.rowOf(added[0]);
		this.time.delayedCall(600, () => {
			this.showToast(`New kana unlocked!\n${row.name}`);
			this.audio.treasure();
			this.tweens.add({ targets: this.hud, scale: 1.25, duration: 140, yoyo: true, repeat: 1 });
		});
		return true;
	}

	private enterExplore(): void {
		// The tap that started or resumed the game must not also count as a step
		this.inputGuard = this.time.now + 400;
		this.swipeStart = null;
		this.clearOverlay();
		this.mode = 'explore';
		this.layout();
		this.showToast(`Floor ${this.run.floor} · ${THEMES[this.dungeon.theme].name}`);
	}

	// ------------------------------------------------------------------
	// The card of a new kana, shown in a fight right before its first question

	private showKanaIntro(card: Card, onDone: () => void): void {
		this.introDone = () => {
			this.introDone = null;
			this.clearOverlay();
			onDone();
		};
		this.clearOverlay();
		this.overlayCard(100, 740);
		this.overlayText(W / 2, 150, `NEW KANA · ${this.deck.rowOf(card).name}`, 21, '#ffb070', `${PIXEL_FONT.split(',')[0]}, ${KANA_FONT}`);
		// The kana on a washi card
		this.overlay.fillStyle(PAL.washi, 1).fillRoundedRect(W / 2 - 140, 185, 280, 260, 18);
		this.overlay.lineStyle(4, PAL.gold, 1).strokeRoundedRect(W / 2 - 140, 185, 280, 260, 18);
		this.overlay.fillStyle(PAL.vermilion, 1).fillRoundedRect(W / 2 + 92, 395, 34, 34, 4);
		this.overlayText(W / 2, 315, card.kana.kana, card.kana.kana.length > 1 ? 150 : 200, '#1b1420', KANA_FONT).setStroke('#000', 0);
		this.overlayText(W / 2, 505, card.kana.romaji, 80, '#ffe070');
		const hint = this.overlayText(W / 2, 600, card.kana.hint, 22, '#d8ccb8', `${PIXEL_FONT.split(',')[0]}, ${KANA_FONT}`);
		hint.setWordWrapWidth(W - 110);
		this.overlayButton(100, 700, W - 200, 84, 'GOT IT ▶', 30, () => this.introDone?.(), SKIN.jade);
		this.speak(card.kana.kana);
		G.sfx('pickup');
	}

	/** Space/Enter or the overlay's main button. */
	private advance(): void {
		if (this.introDone) { this.introDone(); }
		else if (this.mode === 'title') { this.begin(this.script); }
		else if (this.mode === 'explore') { this.walk(); }
	}

	// ------------------------------------------------------------------
	// Grimoire: every kana of the script with its mastery

	private toggleGrimoire(): void {
		if (this.mode === 'grimoire') { this.closeGrimoire(); return; }
		if (!['title', 'explore', 'clear'].includes(this.mode)) { return; }
		this.returnMode = this.mode;
		this.walking = false;
		this.mode = 'grimoire';
		this.layout();
		this.showGrimoire(this.script, null);
	}

	private closeGrimoire(): void {
		this.mode = this.returnMode;
		this.clearOverlay();
		if (this.mode === 'title') { this.showTitle(); }
		else if (this.mode === 'clear') { this.showClear(); }
		else { this.layout(); }
	}

	/**
	 * Draws the grimoire page of a script: a cell per kana with its streak towards
	 * mastery; locked rows are hidden. Tapping a kana shows its details.
	 */
	private showGrimoire(script: Script, selected: Card | null): void {
		const deck = this.deckOf(script);
		this.clearOverlay();
		this.overlayCard(64, 880, 0.97);
		this.overlayText(W / 2, 100, `書  GRIMOIRE`, 30, '#ffd9a0', `${PIXEL_FONT.split(',')[0]}, ${KANA_FONT}`);
		// Tabs for the two scripts
		([['hiragana', 'ひらがな'], ['katakana', 'カタカナ']] as const).forEach(([s, jp], i) => {
			this.overlayButton(56 + i * 218, 124, 210, 44, `${jp} ${this.deckOf(s).mastered}/${this.deckOf(s).cards.length}`, 20,
				() => this.showGrimoire(s, null), s === script ? SKIN.plum : SKIN.dim, `${PIXEL_FONT.split(',')[0]}, ${KANA_FONT}`);
		});
		this.overlayText(W / 2, 184, `A kana is mastered after ${MASTERY_STREAK} right answers in a row`, 15, '#a8988a');

		const cols = 8, cw = 60, ch = 46, ox = (W - cols * cw) / 2, oy = 198;
		const unlocked = deck.unlocked.length;
		deck.cards.forEach((c, i) => {
			const x = ox + (i % cols) * cw, y = oy + Math.floor(i / cols) * ch;
			const g = this.overlay;
			const open = i < unlocked;
			const fill = !open ? 0x1a141e : c.mastered ? 0xb98a2e : c.streak > 0 ? 0x30243a : 0x261d2d;
			g.fillStyle(fill, 1).fillRoundedRect(x + 2, y + 2, cw - 4, ch - 4, 6);
			if (c === selected) { g.lineStyle(2, 0xffffff, 1).strokeRoundedRect(x + 2, y + 2, cw - 4, ch - 4, 6); }
			else if (c.mastered) { g.lineStyle(2, 0xffe9a0, 1).strokeRoundedRect(x + 2, y + 2, cw - 4, ch - 4, 6); }
			if (!open) {
				this.overlayText(x + cw / 2, y + ch / 2 - 1, '?', 18, '#4a3e52');
				return;
			}
			this.overlayText(x + cw / 2, y + 16, c.kana.kana, c.kana.kana.length > 1 ? 17 : 23, c.mastered ? '#2a1a08' : '#ffffff', KANA_FONT).setStroke('#000', c.mastered ? 0 : 3);
			// Streak bar towards mastery
			const f = c.mastered ? 1 : Math.min(1, c.streak / MASTERY_STREAK);
			g.fillStyle(0x000000, 0.5).fillRect(x + 8, y + ch - 10, cw - 16, 4);
			g.fillStyle(c.mastered ? 0xfff2c0 : c.box >= LEARNED_BOX ? PAL.jade : 0xe2b15a, 1).fillRect(x + 8, y + ch - 10, (cw - 16) * f, 4);
			const z = this.add.zone(x, y + OY, cw, ch).setOrigin(0).setInteractive().setDepth(115);
			z.on('pointerdown', () => { this.speak(c.kana.kana); this.showGrimoire(script, c); });
			this.overlayObjects.push(z);
		});

		// Details of the selected kana, or a summary
		const dy = oy + Math.ceil(deck.cards.length / cols) * ch + 6;
		if (selected) {
			const c = selected;
			this.overlayText(80, dy + 40, c.kana.kana, c.kana.kana.length > 1 ? 44 : 60, '#ffffff', KANA_FONT);
			const info = this.overlayText(150, dy + 14, `${c.kana.romaji.toUpperCase()}   ${c.mastered ? '★ MASTERED' : `streak ${c.streak}/${MASTERY_STREAK}`}\nbest ${c.best} · right ${c.right} · missed ${c.wrong}\n${c.kana.hint}`, 15, '#e8dcc8', `${PIXEL_FONT.split(',')[0]}, ${KANA_FONT}`);
			info.setOrigin(0, 0).setAlign('left').setWordWrapWidth(W - 190);
		}
		else {
			this.overlayText(W / 2, dy + 34, `Mastered ${deck.mastered} · learned ${deck.learned}/${unlocked} · rows ${deck.rows}/${deck.rowList.length}\nTap a kana to hear it and see its stats`, 16, '#d8ccb8');
		}
		this.overlayButton(140, 872, W - 280, 52, 'CLOSE', 24, () => this.closeGrimoire(), SKIN.jade);
		// Forgetting the progress of a script takes two taps
		let armed = false;
		const reset = this.overlayButton(W - 128, 880, 82, 38, 'reset', 14, () => {
			if (!armed) { armed = true; reset.label.setText('sure?'); reset.paint(SKIN.vermilion); return; }
			deck.reset();
			this.showGrimoire(script, null);
		}, SKIN.dim);
		reset.label.setColor('#a898a8');
	}

	// ------------------------------------------------------------------
	// Movement

	private isOpen(x: number, y: number): boolean {
		return this.dungeon.solid[y]?.[x] === false;
	}

	private monsterAt(x: number, y: number): Monster | undefined {
		return this.monsters.find(m => m.gx === x && m.gy === y);
	}

	private turn(by: number): void {
		if (this.mode !== 'explore' || this.busy) { return; }
		this.walking = false;
		this.busy = true;
		this.facing = (this.facing + by + 4) % 4;
		this.tweens.add({
			targets: this.view, angle: this.view.angle - by * Math.PI / 2, duration: TURN_TIME, ease: 'Sine.easeInOut',
			onComplete: () => { this.busy = false; }
		});
	}

	/** Walks forward until something interesting happens (a junction, a monster, loot). */
	private walk(): void {
		if (this.mode !== 'explore' || this.busy) { return; }
		this.walking = true;
		this.step();
	}

	private step(): void {
		const d = DIRS[this.facing];
		const tx = this.gx + d.x, ty = this.gy + d.y;
		const foe = this.monsterAt(tx, ty);
		if (foe) { this.walking = false; this.startCombat(foe); return; }
		if (!this.isOpen(tx, ty)) {
			this.walking = false;
			this.bump(d);
			return;
		}
		if (tx === this.dungeon.exit.x && ty === this.dungeon.exit.y) {
			this.walking = false;
			this.openGate();
			return;
		}
		this.busy = true;
		this.gx = tx;
		this.gy = ty;
		this.refreshFlood();
		this.tweens.add({ targets: this.view, x: tx, y: ty, duration: STEP_TIME, ease: this.walking ? 'Linear' : 'Sine.easeInOut', onComplete: () => this.arrive() });
		this.tweens.add({ targets: this.view, bob: -3, duration: STEP_TIME / 2, yoyo: true, ease: 'Sine.easeOut' });
		G.sfx('empty');
	}

	private bump(d: { x: number; y: number }): void {
		this.busy = true;
		this.tweens.add({
			targets: this.view, x: this.gx + d.x * 0.12, y: this.gy + d.y * 0.12, duration: 70, yoyo: true,
			onComplete: () => { this.busy = false; }
		});
	}

	/** On a new tile: loot, nearby monsters, and whether to keep walking. */
	private arrive(): void {
		this.busy = false;
		this.explore();
		const chest = this.chests.find(c => c.gx === this.gx && c.gy === this.gy && !c.opened);
		if (chest) { this.openChest(chest); this.walking = false; }

		// A monster next to the player starts a fight
		const near = this.monsters.find(m => this.toPlayer[m.gy]?.[m.gx] === 1);
		if (near && this.engageCooldown <= 0) { this.walking = false; this.startCombat(near); return; }
		if (this.mode !== 'explore' || !this.walking) { return; }

		// Keep walking along corridors; stop at junctions and in front of walls
		const f = DIRS[this.facing], l = DIRS[(this.facing + 3) % 4], r = DIRS[(this.facing + 1) % 4];
		const ahead = this.isOpen(this.gx + f.x, this.gy + f.y);
		const side = this.isOpen(this.gx + l.x, this.gy + l.y) || this.isOpen(this.gx + r.x, this.gy + r.y);
		if (ahead && !side) { this.step(); }
		else { this.walking = false; }
	}

	/** Marks the tiles around the player as seen (minimap). */
	private explore(): void {
		for (let y = this.gy - 2; y <= this.gy + 2; y++) {
			for (let x = this.gx - 2; x <= this.gx + 2; x++) {
				if (this.explored[y]?.[x] !== undefined) { this.explored[y][x] = true; }
			}
		}
	}

	private refreshFlood(): void {
		this.toPlayer = flood(this.dungeon.solid, this.gx, this.gy);
	}

	// ------------------------------------------------------------------
	// Loot

	private openChest(chest: Chest): void {
		chest.opened = true;
		chest.currentAnim = chest.anims.open;
		const roll = Math.random();
		const gold = 2 + Math.floor(Math.random() * 4) + this.run.floor;
		this.run.gold += gold;
		let extra = '';
		if (roll < 0.3) { this.run.potions++; extra = 'Potion!'; }
		else if (roll < 0.45) { this.run.lenses++; extra = 'Lens of Truth!'; }
		else if (roll < 0.6) { extra = gainShield(this.run) ? 'Shield repaired +1' : 'Shield! (blocks 3 hits)'; }
		else if (roll < 0.72) { extra = gainHourglass(this.run) ? 'Hourglass: +1 floor of extra time' : 'Hourglass: more time this floor!'; }
		else if (roll < 0.85) { this.run.hp = Math.min(MAX_HP, this.run.hp + 1); extra = 'Spirit herb! +1 ♥'; }
		this.showToast(`Chest: +${gold} gold${extra ? `\n${extra}` : ''}`);
		this.diorama.world.flash(0xffe080, 0.3, 0.6);
		this.audio.treasure();
		this.layout();
	}

	/** Taps on the item bar. */
	private useItem(item: SlotItem): void {
		if (this.mode !== 'explore' && this.mode !== 'combat') { return; }
		const r = this.run;
		if (item.key === 'potion') {
			if (r.potions <= 0) { this.showToast('No potions left'); }
			else { this.drinkPotion(); }
		}
		else if (item.key === 'lens') {
			if (r.lenses <= 0) { this.showToast('No Lens of Truth left'); }
			else if (this.mode !== 'combat') { this.showToast("Can't use this item\noutside a battle"); }
			else if (this.hidden.size) { this.showToast('Already used on this question'); }
			else { this.useLens(); }
		}
		else if (item.key === 'shield') {
			this.showToast(r.shields ? `Shield: blocks hits on its own\n${r.shieldHp} hit${r.shieldHp > 1 ? 's' : ''} left` : 'No shield\nfind one in chests or treasures');
		}
		else if (item.key === 'hourglass') {
			this.showToast(r.hourglass > 0 ? `Hourglass: more time to answer\nfor ${r.hourglass} floor${r.hourglass > 1 ? 's' : ''}` : 'No hourglass\nfind one in chests or treasures');
		}
	}

	private drinkPotion(): void {
		if (this.run.potions <= 0 || this.run.hp >= MAX_HP) {
			if (this.run.hp >= MAX_HP) { this.showToast('Already at full health'); }
			return;
		}
		this.run.potions--;
		this.run.hp = Math.min(MAX_HP, this.run.hp + 1);
		this.diorama.world.flash(0xff8090, 0.3, 0.5);
		G.sfx('pickup');
		this.showToast('+1 ♥');
		this.layout();
		if (this.mode === 'combat') { this.layoutAnswers(); }
	}

	private useLens(): void {
		const q = this.question;
		if (this.mode !== 'combat' || !q || this.resolving || this.run.lenses <= 0 || this.hidden.size) { return; }
		this.run.lenses--;
		const wrong = [0, 1, 2, 3].filter(i => i !== q.answer).sort(() => Math.random() - 0.5).slice(0, 2);
		wrong.forEach(i => this.hidden.add(i));
		G.sfx('jump');
		this.layout();
		this.layoutAnswers();
	}

	// ------------------------------------------------------------------
	// Combat

	/** The name of a monster, with "Ura-" for mirrored ones. */
	private nameOf(m: Monster): string {
		const base = m.guardian ? THEME_GUARDIAN[m.theme] : `${THEME_PREFIX[m.theme]}${KINDS[m.kind].name}`;
		return `${m.reverse ? 'Ura-' : ''}${base}`;
	}

	private startCombat(foe: Monster): void {
		if (this.mode !== 'explore') { return; }
		this.mode = 'combat';
		this.foe = foe;
		foe.awake = true;
		foe.engaged = true;
		// Only one yokai fights at a time: others next to the player step back
		for (const m of this.monsters) {
			if (m === foe || this.toPlayer[m.gy]?.[m.gx] !== 1) { continue; }
			const back = DIRS.map(d => ({ x: m.gx + d.x, y: m.gy + d.y }))
				.find(c => (this.toPlayer[c.y]?.[c.x] ?? -1) >= 2 && !this.monsterAt(c.x, c.y) && !(c.x === this.dungeon.exit.x && c.y === this.dungeon.exit.y));
			if (back) { this.tweens.killTweensOf(m); m.gx = back.x; m.gy = back.y; m.place(back.x, back.y); }
			m.wait = KINDS[m.kind].step + 1;
		}
		this.walking = false;
		// Face the monster, wherever it attacks from (also from behind). A turn or step
		// that is still running is cut short first, so it cannot leave the view on a wall.
		this.tweens.killTweensOf(this.view);
		Object.assign(this.view, { x: this.gx, y: this.gy, bob: 0 });
		this.busy = false;
		const dir = DIRS.findIndex(d => this.gx + d.x === foe.gx && this.gy + d.y === foe.gy);
		if (dir >= 0) {
			this.facing = dir;
			// The yaw that looks at the monster, taken the short way round from the current one
			const goal = -dir * Math.PI / 2;
			const turn = Phaser.Math.Angle.Wrap(goal - this.view.angle);
			if (Math.abs(turn) > 0.01) {
				this.busy = true;
				this.tweens.add({
					targets: this.view, angle: this.view.angle + turn, duration: 180 + Math.abs(turn) * 140, ease: 'Sine.easeInOut',
					onComplete: () => { this.busy = false; }
				});
			}
		}
		this.layout();
		this.cameras.main.shake(120, 0.006);
		G.sfx('door');
		this.showToast(foe.reverse ? `${this.nameOf(foe)}!\nromaji → pick the kana` : `${this.nameOf(foe)}!`);
		// The first question waits until the player faces the yokai and it stands right
		// in front (see update())
		this.question = null;
		this.awaitingFace = true;
	}

	private nextQuestion(): void {
		if (this.mode !== 'combat' || !this.foe) { return; }
		const q = this.question = this.deck.next(this.foe.reverse);
		this.hidden.clear();
		this.resolving = false;
		if (q.brandNew) {
			// A kana never seen before: show its card first; the timer waits meanwhile
			this.resolving = true;
			this.showKanaIntro(q.card, () => { this.resolving = false; this.layoutAnswers(); });
		}
		const factor = Math.max(0.6, 1 - 0.035 * (this.run.floor - 1)) * (this.run.hourglass > 0 ? 1.4 : 1) * (q.first ? 2 : 1) * (q.reverse ? 1.15 : 1);
		this.timeTotal = this.timeLeft = KINDS[this.foe.kind].time * factor;
		this.foe.time = this.timeTotal / (q.first ? 2 : 1) / (q.reverse ? 1.15 : 1) / (this.run.hourglass > 0 ? 1.4 : 1);
		if (q.reverse) {
			this.kanaText.setFontFamily(PIXEL_FONT).setFontSize(q.card.kana.romaji.length > 2 ? 70 : 88);
		}
		else {
			this.kanaText.setFontFamily(KANA_FONT).setFontSize(q.card.kana.kana.length > 1 ? 80 : 104);
		}
		this.kanaText.setText(q.reverse ? q.card.kana.romaji : q.card.kana.kana).setScale(0.3).setAlpha(1);
		this.tweens.add({ targets: this.kanaText, scale: 1, duration: 220, ease: 'Back.easeOut' });
		this.hintText.setText(q.first ? `new! → ${q.card.kana.romaji}` : q.reverse ? 'which kana?' : '').setColor('#ffe070');
		this.layoutAnswers();
		this.drawBubble(q.reverse ? 0xe8dcff : PAL.washi);
	}

	/** Labels and colors of the answer buttons for the current question. */
	private layoutAnswers(): void {
		const q = this.question;
		if (!q) { return; }
		this.answerButtons.forEach((b, i) => {
			const gone = this.hidden.has(i);
			const text = q.options[i];
			b.label.setText(gone ? '' : text).setAlpha(1);
			if (q.reverse) { b.label.setFontFamily(KANA_FONT).setFontSize(text.length > 1 ? 50 : 64); }
			else { b.label.setFontFamily(PIXEL_FONT).setFontSize(text.length > 2 ? 52 : 64); }
			b.enabled = !gone && !this.resolving;
			b.paint(gone ? SKIN.dim : q.first && i === q.answer ? SKIN.hint : SKIN.washi);
		});
	}

	private drawBubble(fill: number): void {
		const g = this.bubble, x = W / 2 - 104, y = 22 + TOP, w = 208, h = 168;
		g.clear();
		g.fillStyle(0x000000, 0.4).fillRoundedRect(x + 4, y + 7, w, h, 26);
		g.fillStyle(fill, 0.97).fillRoundedRect(x, y, w, h, 26);
		g.lineStyle(5, PAL.gold, 1).strokeRoundedRect(x, y, w, h, 26);
		g.lineStyle(1.5, PAL.gold, 0.5).strokeRoundedRect(x + 8, y + 8, w - 16, h - 16, 20);
		// A vermilion seal in the corner
		g.fillStyle(PAL.vermilion, 1).fillRoundedRect(x + w - 34, y + h - 34, 22, 22, 3);
	}

	/** The player tapped answer `i` (or the time ran out: i = -1). */
	private choose(i: number): void {
		const q = this.question, foe = this.foe;
		if (this.mode !== 'combat' || !q || !foe || this.resolving || (i >= 0 && this.hidden.has(i))) { return; }
		this.resolving = true;
		const ok = i === q.answer;
		const chain = q.card.streak;
		const mastered = this.deck.answer(q.card, ok, 1 - Math.max(0, this.timeLeft) / this.timeTotal);
		this.layoutAnswers();
		const good = this.answerButtons[q.answer];
		good.paint(SKIN.jade);
		this.speak(q.card.kana.kana);
		if (ok) {
			// Bounce the right answer, and a hit-stop: the world freezes for a moment
			this.tweens.add({ targets: good.label, scale: 1.35, duration: 60, yoyo: true, ease: 'Quad.easeOut' });
			this.hitStop(45);
		}
		this.audio.answer(ok);

		if (ok) {
			this.run.right++;
			this.run.combo++;
			this.run.bestCombo = Math.max(this.run.bestCombo, this.run.combo);
			const crit = this.run.combo > 0 && this.run.combo % 5 === 0;
			this.strike(foe, crit ? 2 : 1, crit);
			// The kana's chain towards mastery in the grimoire
			this.hintText.setText(q.card.mastered ? '★ mastered' : `chain ${q.card.streak}/${MASTERY_STREAK}`).setColor('#9ff0b8');
			if (mastered) {
				this.time.delayedCall(250, () => {
					this.showToast(`★ ${q.card.kana.kana} MASTERED! ★\n${MASTERY_STREAK} in a row`);
					this.audio.treasure();
				});
			}
		}
		else {
			this.run.wrong++;
			if (this.run.combo >= 2) { this.showToast(`combo ×${this.run.combo} lost`); }
			this.run.combo = 0;
			this.comboText.setVisible(false);
			if (i >= 0) {
				// Shake the wrong answer; it stays dimmed until the next question
				const bad = this.answerButtons[i];
				bad.paint(SKIN.vermilion);
				bad.label.setAlpha(0.55);
				this.tweens.add({ targets: [bad.bg, bad.label], x: '+=9', duration: 35, yoyo: true, repeat: 3, ease: 'Sine.easeInOut',
					onComplete: () => { bad.bg.x = 0; bad.label.setX(bad.x + bad.w / 2); } });
			}
			this.drawBubble(0xffd6cc);
			this.hintText.setText(`${q.card.kana.kana} = ${q.card.kana.romaji}${chain > 0 ? `  chain ${chain}→0` : ''}${i < 0 ? '  too slow!' : ''}`).setColor('#ff8a70');
			this.time.delayedCall(220, () => this.foeAttack(foe));
		}
	}

	/** A red vignette over the 3D view that fades out: the player was hit. */
	private hurtFlash(): void {
		const g = this.add.graphics().setDepth(40);
		g.fillGradientStyle(0xc01010, 0xc01010, 0xc01010, 0xc01010, 0.55, 0.55, 0.1, 0.1).fillRect(0, 0, W, VIEW_H / 2);
		g.fillGradientStyle(0xc01010, 0xc01010, 0xc01010, 0xc01010, 0.1, 0.1, 0.55, 0.55).fillRect(0, VIEW_H / 2, W, VIEW_H / 2);
		this.tweens.add({ targets: g, alpha: 0, duration: 420, ease: 'Quad.easeIn', onComplete: () => g.destroy() });
	}

	/** Freezes the scene's tweens and timers for a few milliseconds (hit-stop, "juice"). */
	private hitStop(ms: number): void {
		this.tweens.pauseAll();
		this.time.paused = true;
		window.setTimeout(() => { this.tweens.resumeAll(); this.time.paused = false; }, ms);
	}

	/** The player hits the monster. */
	private strike(foe: Monster, damage: number, crit: boolean): void {
		const world = this.diorama.world;
		this.tweens.add({ targets: this.swing, t: 1, duration: 70, yoyo: true, hold: 30, ease: 'Back.easeOut' });
		const d = DIRS[this.facing];
		this.tweens.add({ targets: this.view, x: this.gx + d.x * 0.25, y: this.gy + d.y * 0.25, duration: 60, yoyo: true, ease: 'Quad.easeOut' });
		foe.hp -= damage;
		const cx = foe.pos.x + foe.size.x / 2, cy = foe.pos.y + foe.size.y / 2;
		const color = monsterColor(foe.theme, foe.kind);
		for (let n = 0; n < (crit ? 16 : 7); n++) { world.spawnEntity(YokaiSpark, cx, cy, { z0: foe.pos.z + 20, color }); }
		world.flash(crit ? 0xffe070 : 0xfff0d0, 0.15, crit ? 0.6 : 0.3);
		this.drawBubble(0xd6f5dc);
		G.sfx('hit');
		if (crit) { this.showToast('CRITICAL!'); }
		this.popCombo();
		this.tweens.add({ targets: this.kanaText, scale: 1.3, alpha: 0, duration: 220, ease: 'Quad.easeOut' });

		if (foe.hp <= 0) { this.time.delayedCall(200, () => this.killFoe(foe)); }
		else { this.time.delayedCall(420, () => this.nextQuestion()); }
	}

	/** Updates the combo badge: bigger and hotter the longer the streak; pops on each hit. */
	private popCombo(): void {
		const c = this.run.combo;
		this.comboText.setVisible(c >= 2).setText(`×${c}`)
			.setColor(c >= 10 ? '#ff4a30' : c >= 5 ? '#ff9a30' : '#ffd040')
			.setFontSize(c >= 10 ? 44 : c >= 5 ? 38 : 32);
		this.tweens.killTweensOf(this.comboText);
		this.comboText.setScale(1.7);
		this.tweens.add({ targets: this.comboText, scale: 1, duration: 260, ease: 'Back.easeOut' });
	}

	private killFoe(foe: Monster): void {
		const world = this.diorama.world;
		const cx = foe.pos.x + foe.size.x / 2, cy = foe.pos.y + foe.size.y / 2;
		// A burst in the yokai's own color
		const color = monsterColor(foe.theme, foe.kind);
		for (let n = 0; n < 26; n++) { world.spawnEntity(YokaiSpark, cx, cy, { z0: foe.pos.z + 16, color }); }
		this.monsters.splice(this.monsters.indexOf(foe), 1);
		foe.kill();
		this.audio.defeat(foe.kind);
		const gold = KINDS[foe.kind].gold + (foe.reverse ? 1 : 0);
		this.run.gold += gold;
		let drop = '';
		if (Math.random() < (foe.guardian ? 0.5 : 0.08)) { this.run.potions++; drop = '\n+ Potion'; }
		this.showToast(`${this.nameOf(foe)} defeated!\n+${gold} gold${drop}`);
		this.foe = null;
		this.question = null;
		this.mode = 'explore';
		this.layout();
		// A short breather before the next yokai may engage
		this.engageCooldown = 1.2;
	}

	/** The monster hits the player after a wrong answer. */
	private foeAttack(foe: Monster): void {
		if (this.mode !== 'combat') { return; }
		const from = { x: foe.gx, y: foe.gy };
		this.tweens.add({
			targets: from, x: foe.gx + (this.gx - foe.gx) * 0.45, y: foe.gy + (this.gy - foe.gy) * 0.45, duration: 65, yoyo: true,
			onUpdate: () => foe.place(from.x, from.y), onComplete: () => foe.place(foe.gx, foe.gy)
		});
		if (this.run.shields > 0) {
			// The shield takes the hit: it cracks, and breaks on the third
			this.run.shieldHp--;
			this.tweens.add({ targets: this.guard, t: 1, duration: 60, yoyo: true, hold: 90, ease: 'Quad.easeOut' });
			this.cameras.main.shake(90, 0.006);
			G.sfx('sawhit');
			if (this.run.shieldHp <= 0) {
				this.run.shields = 0;
				this.run.shieldHp = SHIELD_HITS;
				this.showToast('Your shield broke!');
				G.sfx('boom');
			}
			else { this.showToast(`Shield blocked! (${this.run.shieldHp} left)`); }
		}
		else {
			this.run.hp -= KINDS[foe.kind].damage;
			this.cameras.main.shake(160, 0.014);
			this.hurtFlash();
			G.sfx('hurt');
		}
		if (this.run.hp <= 0) {
			this.time.delayedCall(700, () => this.die());
			return;
		}
		this.layout();
		// Give time to read the right answer
		this.time.delayedCall(1050, () => this.nextQuestion());
	}

	// ------------------------------------------------------------------
	// Exit, rewards, death

	private openGate(): void {
		this.busy = true;
		G.sfx('door');
		this.diorama.world.flash(0x80e0ff, 1, 1.5);
		this.tweens.add({ targets: this.gate, lift: 62, duration: 700, ease: 'Sine.easeInOut' });
		const d = DIRS[this.facing];
		this.tweens.add({
			targets: this.view, x: this.gx + d.x, y: this.gy + d.y, delay: 500, duration: 600, ease: 'Sine.easeIn',
			onComplete: () => { this.busy = false; this.floorCleared(); }
		});
	}

	/** The treasures offered at this gate, and which one was taken. */
	private offer: Reward[] = [];
	private taken: Reward | null = null;

	private floorCleared(): void {
		this.mode = 'clear';
		this.layout();
		this.bestFloor = Math.max(this.bestFloor, this.run.floor);
		try { localStorage.setItem('dungeons-and-kanas-best', String(this.bestFloor)); }
		catch { /* no storage */ }
		// A small gold bonus for the floor, and three treasures to choose one from
		this.run.gold += 2 + this.run.floor;
		this.offer = [...REWARDS].sort(() => Math.random() - 0.5).slice(0, 3);
		this.taken = null;
		this.audio.treasure();
		this.showClear();
	}

	private showClear(): void {
		const r = this.run;
		this.clearOverlay();
		this.overlayCard(68, 790);
		this.overlayText(W / 2, 112, `Floor ${r.floor} cleared!`, 40, '#ffe070');
		const total = r.right + r.wrong;
		const acc = total ? Math.round(r.right / total * 100) : 100;
		const deck = this.deck, canUnlock = deck.canUnlock();
		this.overlayText(W / 2, 168, `Answers ${r.right}/${total} (${acc}%) · best combo ${r.bestCombo}\nLearned ${deck.learned}/${deck.unlocked.length} · mastered ${deck.mastered} · ◎ ${r.gold}`, 19, '#e8dcc8');
		const pr = deck.progress;
		this.overlayText(W / 2, 212, canUnlock ? 'Ready! New kana on the next floor.' : `Next row: ${Math.min(pr.have, pr.need)}/${pr.need} kana learned (3 right in a row)`, 15, canUnlock ? '#a0ff90' : '#b8a898').setWordWrapWidth(W - 90);

		// Choose one treasure
		this.overlayText(W / 2, 262, this.taken ? `You took: ${this.taken.name}` : 'CHOOSE ONE TREASURE', 24, '#e2b15a');
		this.offer.forEach((reward, i) => {
			const x = 40 + i * 158, y = 290, w = 146, h = 210;
			const picked = this.taken === reward, other = this.taken && !picked;
			const b = this.overlayButton(x, y, w, h, '', 16, () => {
				if (this.taken) { return; }
				this.taken = reward;
				reward.take(r);
				this.audio.treasure();
				this.showClear();
			}, picked ? SKIN.jade : other ? SKIN.dim : SKIN.lacquer);
			b.label.setVisible(false);
			b.enabled = !this.taken;
			this.overlayIcon(x + w / 2, y + 62, reward.icon, 2.4).setAlpha(other ? 0.35 : 1);
			this.overlayText(x + w / 2, y + 128, reward.name, 18, other ? '#6a5e72' : '#ffffff').setWordWrapWidth(w - 16).setDepth(113);
			this.overlayText(x + w / 2, y + 172, reward.text, 13, other ? '#5a4e62' : '#d8ccb8').setWordWrapWidth(w - 18).setDepth(113);
		});

		// The shrine: gold heals
		const can = r.gold >= SHRINE_PRICE && r.hp < MAX_HP;
		const shrine = this.overlayButton(60, 528, W - 120, 60, `⛩ Rest at the shrine: +1 ♥ · ${SHRINE_PRICE} gold`, 19, () => {
			if (r.gold < SHRINE_PRICE || r.hp >= MAX_HP) { return; }
			r.gold -= SHRINE_PRICE;
			r.hp = Math.min(MAX_HP, r.hp + 1);
			G.sfx('pickup');
			this.showClear();
		}, can ? SKIN.indigo : SKIN.dim);
		shrine.enabled = can;
		this.overlayText(W / 2, 612, `♥ ${r.hp}/${MAX_HP}   potions ${r.potions} · lenses ${r.lenses} · shields ${r.shields}`, 17, '#d8ccb8');

		const descend = this.overlayButton(90, 650, W - 180, 90, this.taken ? 'DESCEND ▼' : 'pick a treasure first', this.taken ? 34 : 22, () => this.descend(), this.taken ? SKIN.jade : SKIN.dim);
		descend.enabled = !!this.taken;
		this.overlayText(W / 2, 790, 'Tip: 書 opens the grimoire', 16, '#8a7e8a', `${PIXEL_FONT.split(',')[0]}, ${KANA_FONT}`);
	}

	private descend(): void {
		this.run.floor++;
		this.run.hourglass = Math.max(0, this.run.hourglass - 1);
		this.run.hp = Math.min(MAX_HP, this.run.hp + 1);
		this.startFloor();
		this.enterExplore();
		this.tryUnlock();
	}

	private die(): void {
		this.mode = 'dead';
		this.clearRun();
		// Progress in learning counts even when the run ends
		const unlocked = this.deck.canUnlock() && this.deck.unlock().length > 0;
		this.layout();
		this.tweens.add({ targets: this.view, z: -24, duration: 900, ease: 'Quad.easeIn' });
		this.audio.gameOver();
		this.tweens.killTweensOf(this.toast);
		this.toast.setAlpha(0);
		this.clearOverlay();
		// Laid out for a 960 pixel screen; the overlay is shifted by OY to center it
		const g = this.overlay, cy = 480;
		// The world fades to a dark red vignette
		g.fillStyle(0x0c0608, 0.72).fillRect(0, -OY, W, H);
		g.fillGradientStyle(0x5a0a0a, 0x5a0a0a, 0x0c0608, 0x0c0608, 0.55, 0.55, 0, 0).fillRect(0, -OY, W, H * 0.4);
		g.fillGradientStyle(0x0c0608, 0x0c0608, 0x5a0a0a, 0x5a0a0a, 0, 0, 0.55, 0.55).fillRect(0, H * 0.6 - OY, W, H * 0.4);

		const title = this.overlayText(W / 2, cy - 190, 'GAME OVER', 74, '#ff5a45').setStroke('#2a0606', 12).setShadow(0, 8, '#000', 10, true, true);
		title.setScale(2.2).setAlpha(0);
		this.tweens.add({ targets: title, scale: 1, alpha: 1, duration: 600, ease: 'Back.easeOut' });
		this.overlayText(W / 2, cy - 112, `B${this.run.floor}F   ◎ ${this.run.gold}`, 26, '#e2b15a');
		if (unlocked) { this.overlayText(W / 2, cy - 72, '✦ new kana unlocked ✦', 20, '#a0ff90'); }

		// One big round seal to try again, a small one for the title
		const seal = (x: number, y: number, r: number, color: number, icon: (g: Phaser.GameObjects.Graphics) => void, onTap: () => void): void => {
			const s = this.add.graphics().setDepth(109).setPosition(x, y + OY);
			s.fillStyle(0x000000, 0.5).fillCircle(3, 7, r);
			s.fillStyle(color, 1).fillCircle(0, 0, r);
			s.fillStyle(0xffffff, 0.12).fillCircle(-r * 0.25, -r * 0.3, r * 0.55);
			s.lineStyle(4, PAL.gold, 1).strokeCircle(0, 0, r);
			s.lineStyle(1.5, PAL.gold, 0.6).strokeCircle(0, 0, r - 12);
			// The icon is drawn as shapes around (0, 0), so it sits exactly in the middle
			const label = this.add.graphics().setDepth(111).setPosition(x, y + OY);
			icon(label);
			this.overlayObjects.push(label);
			const zone = this.add.zone(x - r, y - r + OY, r * 2, r * 2).setOrigin(0).setInteractive().setDepth(115);
			zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => { e.stopPropagation(); onTap(); });
			this.overlayObjects.push(s, zone);
			s.setScale(0);
			label.setScale(0);
			this.tweens.add({ targets: [s, label], scale: 1, duration: 450, delay: 500, ease: 'Back.easeOut' });
		};
		const replay = (g: Phaser.GameObjects.Graphics): void => {
			for (const [color, width, grow] of [[0x0c080e, 20, 4], [0xffffff, 12, 0]] as const) {
				g.lineStyle(width, color, 1);
				g.beginPath();
				g.arc(0, 4, 32, -Math.PI * 0.35, Math.PI * 1.25, false);
				g.strokePath();
				// The arrow head at the start of the arc, pointing along it
				const hx = Math.cos(-Math.PI * 0.35) * 32, hy = 4 + Math.sin(-Math.PI * 0.35) * 32;
				g.fillStyle(color, 1).fillTriangle(hx - 16 - grow, hy - 10 - grow, hx + 10 + grow, hy - 14 - grow, hx - 2, hy + 14 + grow);
			}
		};
		const home = (g: Phaser.GameObjects.Graphics): void => {
			for (const [color, grow] of [[0x0c080e, 3], [0xffffff, 0]] as const) {
				g.fillStyle(color, 1);
				g.fillTriangle(-18 - grow, -1, 18 + grow, -1, 0, -19 - grow);
				g.fillRect(-12 - grow, -2, 24 + grow * 2, 18 + grow);
			}
			g.fillStyle(PAL.lacquer, 1).fillRect(-4, 5, 8, 11);
		};
		seal(W / 2, cy + 40, 92, PAL.jade, replay, () => {
			this.newRun();
			this.clearOverlay();
			this.startFloor();
			this.enterExplore();
		});
		seal(W / 2, cy + 210, 40, PAL.lacquer, home, () => { this.newRun(); this.showTitle(); });
	}

	// ------------------------------------------------------------------
	// Input

	private pointerDown(p: Phaser.Input.Pointer): void {
		if (p.y < VIEW_H && p.y > 60 + TOP && this.mode === 'explore' && this.time.now > this.inputGuard) { this.swipeStart = { x: p.x, y: p.y }; }
		this.unlockSpeech();
	}

	/** Swipes on the view: left/right turn, down turns around, up or a tap walks. */
	private pointerUp(p: Phaser.Input.Pointer): void {
		const s = this.swipeStart;
		this.swipeStart = null;
		if (!s || this.mode !== 'explore') { return; }
		const dx = p.x - s.x, dy = p.y - s.y;
		if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { this.turn(dx < 0 ? 1 : -1); }
		else if (dy > 60) { this.turn(2); }
		else { this.walk(); }
	}

	// ------------------------------------------------------------------
	// Speech, sound and fullscreen

	private toggleSound(): void {
		this.voiceOn = !this.voiceOn;
		try { localStorage.setItem('dungeons-and-kanas-sound', this.voiceOn ? 'on' : 'off'); }
		catch { /* no storage */ }
		this.audio.setEnabled(this.voiceOn);
		this.paintSound();
	}

	private paintSound(): void {
		this.soundButton.label.setText(this.voiceOn ? '♪' : '×');
		this.soundButton.paint(this.voiceOn ? SKIN.jade : SKIN.dim);
		this.soundButton.label.setColor('#ffffff');
	}

	private toggleFullscreen(): void {
		if (this.scale.isFullscreen) { this.scale.stopFullscreen(); }
		else { this.scale.startFullscreen(); }
	}

	/** Browsers only speak after a user gesture; an empty utterance unlocks it. */
	private unlockSpeech(): void {
		const ctx = (this.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
		if (ctx?.state === 'suspended') { void ctx.resume(); }
		if (!('speechSynthesis' in window) || this.speechReady) { return; }
		this.speechReady = true;
		speechSynthesis.speak(new SpeechSynthesisUtterance(''));
	}

	/** Says a kana aloud in Japanese, if the browser has a voice for it; the music ducks. */
	private speak(text: string): void {
		if (!this.voiceOn || !('speechSynthesis' in window)) { return; }
		const u = new SpeechSynthesisUtterance(text);
		u.lang = 'ja-JP';
		const voice = speechSynthesis.getVoices().find(v => v.lang.startsWith('ja'));
		if (voice) { u.voice = voice; }
		u.rate = 0.8;
		this.audio.duck(1.4);
		speechSynthesis.cancel();
		speechSynthesis.speak(u);
	}

	private showToast(text: string): void {
		this.tweens.killTweensOf(this.toast);
		this.toast.setText(text).setAlpha(1).setY(VIEW_H / 2 + 60).setScale(0.8);
		this.tweens.add({ targets: this.toast, scale: 1, duration: 160, ease: 'Back.easeOut' });
		this.tweens.add({ targets: this.toast, alpha: 0, y: VIEW_H / 2 + 20, delay: 1400, duration: 500 });
	}

	// ------------------------------------------------------------------
	// Per frame

	override update(_time: number, delta: number): void {
		const dt = delta / 1000;
		const v = this.view, camera = this.diorama.camera;
		const px = (v.x + 0.5) * TILESIZE, py = (v.y + 0.5) * TILESIZE;
		camera.setPosition(px, py, v.z + v.bob);
		camera.setRotation(0, 0, v.angle);

		const t = Timer.time;
		const flicker = 0.88 + 0.08 * Math.sin(t * 11) + 0.05 * Math.sin(t * 27);
		const tc = THEMES[this.dungeon.theme].torch;
		Object.assign(this.torch, { x: px, y: py, z: v.z + 36, r: tc.r * flicker, g: tc.g * flicker, b: tc.b * flicker });

		// The katana bobs with each step, sways gently and slashes on a hit
		const playing = this.mode === 'explore' || this.mode === 'combat';
		this.sword.setVisible(playing);
		if (playing) {
			const s = this.swing.t;
			// A slash: the blade sweeps up into the middle of the view and cuts across
			this.sword.setFrame(Math.floor(t * 2.5) % 2 ? 'f1' : 'f0');
			this.sword.setPosition(W + 10 - s * 150 + Math.sin(t * 1.3) * 3, VIEW_H + 6 - v.bob * 4 + Math.sin(t * 2.1) * 2 - s * 150)
				.setRotation(s * 0.75 + (this.mode === 'combat' ? -0.08 : 0));
		}
		this.shield.setVisible(playing && this.run.shields > 0);
		if (playing && this.run.shields > 0) {
			const gt = this.guard.t;
			this.shield.setFrame(`s${SHIELD_HITS - this.run.shieldHp}`)
				.setPosition(-30 + gt * 120 + Math.sin(t * 1.1) * 2, VIEW_H + 14 - v.bob * 3 + Math.sin(t * 1.9) * 2 - gt * 120)
				.setRotation(0.12 - gt * 0.12);
		}

		if (this.mode === 'explore') { this.moveMonsters(dt); }
		if (this.mode === 'combat' && this.awaitingFace && this.foe && !this.busy && !this.foe.moving) {
			this.awaitingFace = false;
			this.nextQuestion();
			this.layout();
		}
		if (this.mode === 'combat' && this.question && !this.resolving && !this.busy) {
			this.timeLeft -= dt;
			if (this.timeLeft <= 0) { this.choose(-1); }
		}
		this.drawHud();
	}

	/** Awake monsters hunt the player, one step at a time, at the speed of their kind. */
	private moveMonsters(dt: number): void {
		this.engageCooldown = Math.max(0, this.engageCooldown - dt);
		const adjacent = (): boolean => this.monsters.some(o => this.toPlayer[o.gy]?.[o.gx] === 1);
		for (const m of this.monsters) {
			const dist = this.toPlayer[m.gy]?.[m.gx] ?? -1;
			if (!m.awake && dist > 0 && dist <= 4) {
				m.awake = true;
				m.wait = KINDS[m.kind].step;
			}
			const step = KINDS[m.kind].step;
			if (!m.awake || !step || dist <= 1) { continue; }
			m.wait -= dt;
			if (m.wait > 0) { continue; }
			m.wait = step;
			// Step downhill on the flood map, onto a tile without a monster
			const next = DIRS.map(d => ({ x: m.gx + d.x, y: m.gy + d.y }))
				.filter(c => (this.toPlayer[c.y]?.[c.x] ?? -1) >= 1 && this.toPlayer[c.y][c.x] < dist && !this.monsterAt(c.x, c.y)
					// Never a second yokai next to the player, and none during the breather
					&& (this.toPlayer[c.y][c.x] > 1 || (!adjacent() && this.engageCooldown <= 0))
					&& !(c.x === this.dungeon.exit.x && c.y === this.dungeon.exit.y))[0];
			if (!next) { continue; }
			const from = { x: m.gx, y: m.gy };
			m.gx = next.x;
			m.gy = next.y;
			m.moving = true;
			this.tweens.add({
				targets: from, x: next.x, y: next.y, duration: Math.min(300, step * 700), ease: 'Sine.easeInOut',
				onUpdate: () => m.place(from.x, from.y), onComplete: () => { m.place(next.x, next.y); m.moving = false; }
			});
			if (this.toPlayer[next.y][next.x] === 1 && !this.busy && this.engageCooldown <= 0) {
				this.walking = false;
				this.startCombat(m);
				return;
			}
		}
		// A monster that arrived while the player was mid-step
		if (!this.busy && this.mode === 'explore' && this.engageCooldown <= 0) {
			const near = this.monsters.find(m => this.toPlayer[m.gy]?.[m.gx] === 1);
			if (near) { this.startCombat(near); }
		}
	}

	private drawHud(): void {
		const r = this.run;
		const playing = this.mode === 'explore' || this.mode === 'combat';
		this.hud.setVisible(playing);
		this.hearts.setVisible(playing);
		this.minimap.setVisible(playing);
		if (!playing) { return; }
		const pr = this.deck.progress, dots = 5;
		const filled = this.deck.rows >= this.deck.rowList.length ? dots : Math.min(dots, Math.floor(dots * pr.have / Math.max(1, pr.need)));
		this.hud.setText(`B${r.floor}F  ◎${r.gold}\n${this.deck.rows >= this.deck.rowList.length ? 'all kana ✓' : `next ${'●'.repeat(filled)}${'○'.repeat(dots - filled)}`}`);

		const g = this.hearts;
		g.clear();
		for (let i = 0; i < MAX_HP; i++) { this.heart(g, 18 + i * 28, 20 + TOP, i < r.hp ? 0xe8304a : 0x40303a); }

		if (this.mode === 'combat' && this.foe && this.question) {
			const tb = this.timerBar;
			tb.clear();
			const f = Math.max(0, this.timeLeft / this.timeTotal);
			const x = W / 2 - 150, y = 204 + TOP;
			tb.fillStyle(0x000000, 0.65).fillRoundedRect(x - 4, y - 4, 308, 22, 9);
			tb.lineStyle(2, PAL.gold, 1).strokeRoundedRect(x - 4, y - 4, 308, 22, 9);
			tb.fillStyle(f > 0.5 ? PAL.jade : f > 0.25 ? PAL.gold : PAL.vermilion, 1).fillRoundedRect(x, y, Math.max(6, 300 * f), 14, 6);
			const foe = this.foe;
			this.foeText.setText(`${this.nameOf(foe)}  ${'●'.repeat(Math.max(0, foe.hp))}${'○'.repeat(Math.max(0, foe.maxHp - foe.hp))}`);
			// Speed as lightning bolts under the name: less time to answer = more bolts
			const speed = Math.max(1, Math.min(5, Math.round((10 - foe.time) * 1.1)));
			const ig = this.foeIcons;
			ig.clear();
			const bx = W / 2 - (speed * 18) / 2 + 9, by = VIEW_H - 18;
			for (let k = 0; k < speed; k++) {
				const x = bx + k * 18;
				// A bolt: two triangles, with a dark outline drawn larger behind
				const bolt = (grow: number): void => {
					ig.fillTriangle(x + 3 + grow, by - 10 - grow, x - 6 - grow, by + 2 + grow * 0.5, x + 1, by + 1);
					ig.fillTriangle(x - 1, by - 1, x + 7 + grow, by - 3 - grow * 0.5, x - 4 - grow, by + 11 + grow);
				};
				ig.fillStyle(0x0c080e, 1);
				bolt(1.5);
				ig.fillStyle(speed >= 4 ? 0xff7a40 : 0xffd040, 1);
				bolt(0);
			}
		}
		this.drawMinimap();
	}

	private heart(g: Phaser.GameObjects.Graphics, x: number, y: number, color: number): void {
		g.fillStyle(0x000000, 0.6).fillCircle(x - 5, y - 2, 8).fillCircle(x + 5, y - 2, 8).fillTriangle(x - 13, y, x + 13, y, x, y + 15);
		g.fillStyle(color, 1).fillCircle(x - 5, y - 3, 6).fillCircle(x + 5, y - 3, 6).fillTriangle(x - 11, y - 1, x + 11, y - 1, x, y + 12);
		g.fillStyle(0xffffff, 0.45).fillCircle(x - 6, y - 5, 2);
	}

	private drawMinimap(): void {
		const g = this.minimap, d = this.dungeon, s = 6;
		const ox = W - d.width * s - 10, oy = 64 + TOP;
		g.clear();
		g.fillStyle(0x000000, 0.5).fillRoundedRect(ox - 4, oy - 4, d.width * s + 8, d.height * s + 8, 4);
		g.lineStyle(1, PAL.gold, 0.7).strokeRoundedRect(ox - 4, oy - 4, d.width * s + 8, d.height * s + 8, 4);
		for (let y = 0; y < d.height; y++) {
			for (let x = 0; x < d.width; x++) {
				if (!this.explored[y][x]) { continue; }
				g.fillStyle(d.solid[y][x] ? 0x3a3440 : 0x9a8f80, 0.85).fillRect(ox + x * s, oy + y * s, s, s);
			}
		}
		for (const c of this.chests) {
			if (!c.opened && this.explored[c.gy][c.gx]) { g.fillStyle(0xffd040).fillRect(ox + c.gx * s + 1, oy + c.gy * s + 1, s - 2, s - 2); }
		}
		// Yokai pulse; the ones close by glow red
		const pulse = 0.55 + 0.45 * Math.sin(Timer.time * 6);
		for (const m of this.monsters) {
			if (!this.explored[m.gy]?.[m.gx]) { continue; }
			const near = (this.toPlayer[m.gy]?.[m.gx] ?? 99) <= 4;
			g.fillStyle(m.guardian || near ? 0xff3a30 : m.reverse ? 0xa070ff : 0xe060ff, near ? pulse : 0.9)
				.fillCircle(ox + m.gx * s + s / 2, oy + m.gy * s + s / 2, near ? s * 0.55 : s * 0.4);
		}
		if (this.explored[d.exit.y][d.exit.x]) { g.fillStyle(0x50e0ff).fillRect(ox + d.exit.x * s, oy + d.exit.y * s, s, s); }
		// The player: an arrow pointing where they look
		const cx = ox + (this.view.x + 0.5) * s, cy = oy + (this.view.y + 0.5) * s, a = -this.view.angle - Math.PI / 2;
		const arrow = (r: number, color: number, alpha: number): void => {
			const p = (rr: number, da: number): [number, number] => [cx + Math.cos(a + da) * rr, cy + Math.sin(a + da) * rr];
			g.fillStyle(color, alpha).fillTriangle(...p(r, 0), ...p(r * 0.85, 2.5), ...p(r * 0.85, -2.5));
		};
		arrow(7, 0x000000, 0.8);
		arrow(5.5, 0xffe070, 1);
	}
}
