import * as Phaser from 'phaser';
import type { PointLight } from 'phaser-diorama';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createCardTextures, FACE_SLOTS, paintFace, PROP } from './assets';
import { KEYWORDS, LINES, MOOD, REWARDS, STARTER_DECK } from './data';
import { Card, CARD_H, CARD_W, Keeper, type Pose, Prop, Spark } from './entities';
import {
	attackOf, canPlay, type CardState, drawCard, type Duel, type DuelEvent, GUTTER_ROUND, HAND_LIMIT, LANES, makeCard,
	makeRng, MAX_GLOW, newDuel, playCard, resolveRound, type Rng, shuffle, type SideName, snuff, startTurn, WARDS
} from './rules';
import {
	buildRoom, CENTER_X, EDGE_Y, LANE_X, pilePose, type Row, ROW_Y, slotAt, slotPose, SPOT, type SpotName, spotAt, TABLE_H
} from './table';

/** Vertical field of view of the camera, in degrees. */
const FOV = 55;

/** A seat of the camera plus where the hand is held in front of it. Tweened as a whole. */
interface Rig {
	/** Map x of the camera, in pixels. */
	x: number;
	/** Map y of the camera, in pixels. */
	y: number;
	/** Height of the camera above the base floor, in world units. */
	h: number;
	/** Pitch of the camera in radians; negative looks down. */
	pitch: number;
	/** How far below the view axis the hand is held, in world units. */
	drop: number;
	/** Distance of the hand from the camera, in world units. */
	dist: number;
	/** Size factor of the cards in the hand. */
	size: number;
}

/** The three camera poses: sitting back, leaning over the board, looking down at the hand. */
const VIEWS = {
	keeper: { x: CENTER_X, y: 404, h: 122, pitch: -0.1, drop: 37, dist: 64, size: 0.42 },
	board: { x: CENTER_X, y: 380, h: 176, pitch: -0.84, drop: 30, dist: 64, size: 0.42 },
	hand: { x: CENTER_X, y: 392, h: 150, pitch: -1.05, drop: 8, dist: 60, size: 0.5 }
} satisfies Record<string, Rig>;
/** Name of a camera pose. */
type View = keyof typeof VIEWS;
/** The poses from back to front; W and S step through them. */
const VIEW_ORDER: View[] = ['keeper', 'board', 'hand'];

/** What the game is waiting for. Animations in between set `busy` instead. */
type Phase = 'title' | 'draw' | 'play' | 'reward' | 'over';

/** The thing under the pointer. */
type Pick =
	| { kind: 'hand'; card: CardState }
	| { kind: 'reward'; index: number }
	| { kind: 'slot'; row: Row; lane: number }
	| { kind: 'spot'; name: SpotName };

/** A board for `CardsScene.debugBoard()`: card ids (or null) per lane, and values to override. */
interface BoardSpec {
	/** The player's slots, by card id. */
	you?: (string | null)[];
	/** The Keeper's slots, by card id. */
	keeper?: (string | null)[];
	/** The Keeper's queue, by card id. */
	queue?: (string | null)[];
	/** Wardlights of the player. */
	youWards?: number;
	/** Wardlights of the Keeper. */
	keeperWards?: number;
	/** Glow of the player for this turn. */
	glow?: number;
	/** Number of the current round. */
	round?: number;
}

/** Text style shared by the HUD. */
const STYLE = { fontFamily: 'monospace', fontSize: '14px', color: '#f0e8d8', stroke: '#000', strokeThickness: 3 };

/**
 * @classdesc
 * "Wisp Gambit" - a lane based card duel against the Keeper, at a table in a dark room,
 * seen from your seat. Play wisps and constructs into four lanes, pay with Glow, put out
 * the Keeper's eight Wardlights before he puts out yours; best of three duels. The rules
 * live in `rules.ts` (pure functions that return a list of events), this scene shows them.
 *
 * Plugin features shown:
 *  - the room is level geometry: the table is a block of raised floor (`heights` layer,
 *    see `buildRoom()`), dark walls, a low `world.ambient`, short fog, no sky
 *  - light budget: the plugin renders the 6 point lights nearest to the camera, and this
 *    scene uses exactly 6: two candles, the lantern of the Keeper (`entity.light`), one
 *    light per row of Wardlights (they dim as the lights go out) and one highlight light
 *    that follows the pointer
 *  - cards are entities that do not face the camera (`rotateToView = false`, see `Card`):
 *    flat on the table, stacked in piles with real height offsets, held in a fan in front
 *    of the camera, turned over in the air. Every move is a Phaser tween
 *  - ONE canvas texture atlas holds all card faces, a frame per card
 *    (`texture.add()` + `AnimationSheet.atlas()`). When attack or health of a card change,
 *    its frame is repainted and the canvas uploaded again with
 *    `diorama.image(key).refresh()` - see `paint()` for what that costs
 *  - picking with the mouse through the 3D view: `diorama.screenToWorld(x, y, height)`
 *    gives the point of the table under the pointer (slots, piles, bell), and
 *    `diorama.worldToScreen()` gives screen rectangles for the cards in the hand
 *  - Phaser Texts anchored to world points with `worldToScreen()` (pile counts, damage
 *    numbers), a card inspector made of a Phaser Image that shows a frame of the same atlas
 *  - a camera that is tweened between three poses, with a little idle sway, and
 *    `world.flash()` when a big hit lands
 *
 * Controls: mouse (hover, click a card then a lane, click piles, bell and snuffer), or
 * keys: 1-9 hand card, LEFT/RIGHT lane, ENTER play, X snuff, E end turn, D / M draw from
 * deck / Motes, W / S camera, I inspector, R restart. `?seed=N` fixes the shuffles.
 */
export class CardsScene extends DioramaScene {
	/** Plays a synthesized sound effect by name. */
	private sfx!: (name: string) => void;
	/** The random numbers of the run: shuffles, rewards and the Keeper's tie-breaks. */
	private rng!: Rng;
	/** What the game is waiting for. Public so the test script can read it. */
	phase: Phase = 'title';
	/** True while an animation runs; input is ignored meanwhile. */
	busy = false;
	/** The running duel, or null on the title and between duels. */
	duel: Duel | null = null;
	/** Duels won in this run; two win the run. */
	wins = 0;
	/** Duels lost in this run; two lose the run. */
	losses = 0;
	/** The deck of the player by card id; grows by one reward per duel. */
	deckIds: string[] = [];
	/** The three cards offered after a duel. */
	rewards: CardState[] = [];
	/** The last line of the Keeper, for the test script. */
	spoken = '';

	/** The entity of every card that is on the table or in a hand, by `CardState.uid`. */
	private ents = new Map<number, Card>();
	/** The atlas frames (= card uids) that are in use. */
	private used = new Set<number>();
	/** What is painted on each atlas frame, as "attack/health", to repaint only on changes. */
	private shown = new Map<number, string>();
	/** True when the atlas canvas was painted on and has to be uploaded this frame. */
	private atlasDirty = false;
	/** Tutorial lines that have been spoken in this run. */
	private told = new Set<string>();

	/** The thing under the pointer; null in keyboard mode or over nothing. */
	private hover: Pick | null = null;
	/** The hand card that was chosen to be played. */
	private selected: CardState | null = null;
	/** The lane of the player's card that was chosen to be snuffed. */
	private picked: number | null = null;
	/** The lane (or reward) the keyboard cursor is on. */
	private cursor = 0;
	/** True after a key press until the mouse moves: shows the cursor instead of the hover. */
	private keyMode = false;
	/** Whether the inspector panel may show. */
	private inspect = true;
	/** `timeStamp` of the last key event that was handled, to skip events Phaser reports twice. */
	private lastKey = 0;

	/** The camera pose that is tweened; `update()` adds the sway and applies it. */
	private rig: Rig = { ...VIEWS.keeper };
	/** Name of the pose the camera is in or moving to. */
	private view: View = 'keeper';
	/** Strength of the camera shake, in world units; tweened back to 0. */
	private shake = { amount: 0 };

	/** The opponent. */
	private keeper!: Keeper;
	/** The Wardlights of both sides, left to right. */
	private wardProps: Record<SideName, Prop[]> = { you: [], keeper: [] };
	/** The point light of each row of Wardlights. */
	private wardLights!: Record<SideName, PointLight>;
	/** The six Glow gems, left to right. */
	private gems: Prop[] = [];
	/** The outlines of the slots: the player's four, then the Keeper's four. */
	private marks: Prop[] = [];
	/** The lights of the two candles. */
	private candleLights: PointLight[] = [];
	/** The highlight light that sits on whatever the pointer or the cursor is on. */
	private spot!: PointLight;

	/** Top left: duel, score and round. */
	private status!: Phaser.GameObjects.Text;
	/** Top right: what just happened or what to do. */
	private log!: Phaser.GameObjects.Text;
	/** Centered: title, duel results, reward prompt. */
	private banner!: Phaser.GameObjects.Text;
	/** The speech box of the Keeper: background and text. */
	private speech!: { box: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text; timer?: Phaser.Time.TimerEvent };
	/** The inspector: panel, the enlarged card and its rules text. */
	private panel!: { box: Phaser.GameObjects.Graphics; card: Phaser.GameObjects.Image; text: Phaser.GameObjects.Text; key: string };
	/** Texts that are anchored to points of the table with `worldToScreen()`. */
	private labels!: Record<'deck' | 'motes' | 'keeperDeck' | 'glow' | 'tip', Phaser.GameObjects.Text>;

	constructor() {
		super('cards');
	}

	/**
	 * Sets up the plugin, builds the room and everything on the table, the HUD and the
	 * input, and shows the title. Resets all state: the same instance is reused on restart.
	 */
	create(): void {
		createCardTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: FOV });
		const world = diorama.world;
		this.sfx = createSfx(this);
		const seed = Number(new URLSearchParams(window.location.search).get('seed')) || (Date.now() & 0xffff);
		this.rng = makeRng(seed);

		world.clearColor = [0.01, 0.01, 0.02];
		// A dark room: the light map and the vertex colors are multiplied with this, the
		// point lights are added on top
		world.ambient = { r: 0.3, g: 0.27, b: 0.34 };
		diorama.renderer.setFog(0x07050b, 240, 620, 0.9); // The renderer is shared by all scenes: always set it
		world.loadLevel(buildRoom());

		// --- Things on the table. Billboards stand on the table top, flat props lie on it.
		const prop = (x: number, y: number, frame: number, scale: number, more: object = {}): Prop =>
			world.spawnEntity(Prop, x, y, { frame, scale, h: TABLE_H, ...more });
		this.candleLights = SPOT.candles.map(c => {
			prop(c.x, c.y, PROP.CANDLE, 0.9, { flicker: true });
			const light = { x: c.x, y: c.y, z: TABLE_H + 34, radius: 250, r: 1, g: 0.7, b: 0.35 };
			world.lights.push(light);
			return light;
		});
		const row = (count: number, pitch: number, make: (x: number) => Prop): Prop[] =>
			Array.from({ length: count }, (_, i) => make(CENTER_X + (i - (count - 1) / 2) * pitch));
		this.wardProps = {
			you: row(WARDS, 15, x => prop(x, EDGE_Y.you, PROP.WARD, 0.5, { flicker: true })),
			keeper: row(WARDS, 15, x => prop(x, EDGE_Y.keeper, PROP.KEEPER_WARD, 0.5, { flicker: true }))
		};
		this.gems = row(MAX_GLOW, 13, x => prop(x, EDGE_Y.gems, PROP.GEM_LOCKED, 1, { flat: true, h: TABLE_H + 0.3, extent: [11, 11] }));
		prop(SPOT.bell.x, SPOT.bell.y, PROP.BELL, 0.8);
		prop(SPOT.snuffer.x, SPOT.snuffer.y, PROP.SNUFFER, 0.8);
		this.marks = (['you', 'keeper'] as const).flatMap(side => LANE_X.map(x => prop(x, ROW_Y[side], PROP.SLOT, 1, {
			flat: true, h: TABLE_H + 0.2, extent: [CARD_W + 3, CARD_H + 3]
		})));
		this.keeper = world.spawnEntity(Keeper, SPOT.keeper.x - 8, SPOT.keeper.y - 8);

		// --- The remaining lights of the budget of 6: one per row of Wardlights, one highlight
		this.wardLights = {
			you: { x: CENTER_X, y: EDGE_Y.you, z: TABLE_H + 14, radius: 110, r: 0, g: 0, b: 0 },
			keeper: { x: CENTER_X, y: EDGE_Y.keeper, z: TABLE_H + 14, radius: 110, r: 0, g: 0, b: 0 }
		};
		this.spot = { x: CENTER_X, y: ROW_Y.you, z: TABLE_H + 16, radius: 1, r: 0, g: 0, b: 0 };
		world.lights.push(this.wardLights.you, this.wardLights.keeper, this.spot);

		this.createHud();
		const keyboard = this.input.keyboard!;
		keyboard.addCapture('UP,DOWN,LEFT,RIGHT,SPACE,ENTER'); // Keep the page from scrolling
		keyboard.on('keydown', (event: KeyboardEvent) => {
			// Phaser dispatches its whole key queue again when several key events arrive within
			// one frame; a card must not be played twice, so every event counts only once
			if (event.timeStamp <= this.lastKey) { return; }
			this.lastKey = event.timeStamp;
			this.keyMode = true;
			this.onKey(event.code);
		});
		this.input.mouse?.disableContextMenu();
		this.input.on('pointermove', () => { this.keyMode = false; });
		this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
			this.keyMode = false;
			if (pointer.rightButtonDown()) { this.inspect = !this.inspect; }
			else if (this.phase === 'title') { this.startRun(); }
			else { this.act(this.pick(pointer.x, pointer.y)); }
		});

		this.phase = 'title';
		this.busy = false;
		this.duel = null;
		this.rewards = [];
		this.ents.clear();
		this.hover = this.selected = this.picked = null;
		this.rig = { ...VIEWS.keeper };
		this.view = 'keeper';
		this.shake.amount = 0;
		this.banner.setY(455).setText('W I S P   G A M B I T\na card duel by candlelight\n\nclick or press any key');
		this.say(LINES.title, MOOD.calm, 0);
		this.setLog(`seed ${seed}`);
	}

	/** Creates the Phaser Game Objects over the 3D view: texts, speech box and inspector. */
	private createHud(): void {
		const { width } = this.scale;
		this.status = this.add.text(12, 8, '', STYLE);
		// The top center stays free for the demo switcher of the page
		this.log = this.add.text(width - 12, 8, '', { ...STYLE, align: 'right' }).setOrigin(1, 0);
		this.add.text(width - 12, 28, '1-9 card  ←→ lane  ENTER play  X snuff  E end turn\nD deck  M mote  W/S camera  I inspect  R restart', {
			...STYLE, fontSize: '11px', color: '#a89c90', align: 'right'
		}).setOrigin(1, 0);
		this.banner = this.add.text(width / 2, 0, '', { ...STYLE, fontSize: '22px', align: 'center' }).setOrigin(0.5).setDepth(5);
		this.speech = {
			box: this.add.graphics(),
			text: this.add.text(24, 42, '', { ...STYLE, fontSize: '15px', color: '#ffe9b8', wordWrap: { width: 300 } })
		};
		this.panel = {
			box: this.add.graphics().setDepth(3),
			card: this.add.image(width - 106, 70, 'cards-atlas', 'c0').setOrigin(0.5, 0).setScale(1.4).setDepth(4).setVisible(false),
			text: this.add.text(width - 194, 312, '', { ...STYLE, fontSize: '12px', strokeThickness: 0, wordWrap: { width: 176 } }).setDepth(4),
			key: ''
		};
		const small = { ...STYLE, fontSize: '13px' };
		this.labels = {
			deck: this.add.text(0, 0, '', small).setOrigin(0.5), motes: this.add.text(0, 0, '', small).setOrigin(0.5),
			keeperDeck: this.add.text(0, 0, '', small).setOrigin(0.5), glow: this.add.text(0, 0, '', small).setOrigin(1, 0.5),
			tip: this.add.text(0, 0, '', { ...small, color: '#ffe36e' }).setOrigin(0.5, 1)
		};
	}

	// ----------------------------------------------------------------------------------
	// Small helpers: tweens as promises, poses, card entities, the atlas

	/**
	 * Runs a Phaser tween and resolves when it is complete. After a scene restart the tween
	 * is gone and the promise simply never resolves, which ends whatever was waiting for it.
	 *
	 * @param targets - The object whose properties are tweened.
	 * @param props - The properties with their end values, plus tween options (`ease`, ...).
	 * @param duration - Duration in milliseconds.
	 *
	 * @returns A promise for the end of the tween.
	 */
	private tween(targets: object, props: Record<string, unknown>, duration: number): Promise<void> {
		return new Promise(resolve => { this.tweens.add({ targets, duration, ...props, onComplete: () => resolve() }); });
	}

	/**
	 * Waits on the clock of the scene.
	 *
	 * @param ms - Milliseconds to wait.
	 *
	 * @returns A promise for the end of the pause.
	 */
	private wait(ms: number): Promise<void> {
		return new Promise(resolve => { this.time.delayedCall(ms, resolve); });
	}

	/**
	 * Runs an animation with the input locked.
	 *
	 * @param job - The animation.
	 */
	private async locked(job: () => Promise<void>): Promise<void> {
		this.busy = true;
		await job();
		this.busy = false;
	}

	/**
	 * A pose in front of the camera, facing it: the quad gets the pitch of the camera, so it
	 * is parallel to the screen. Positions are given in camera space and converted with the
	 * forward and up vectors of the (tweened) camera pose.
	 *
	 * @param right - Offset to the right of the view axis, in world units.
	 * @param down - Offset below the view axis.
	 * @param dist - Distance from the camera.
	 * @param roll - Rotation in the plane of the card, in radians.
	 * @param s - Size factor of the card.
	 *
	 * @returns The pose in the world.
	 */
	private facing(right: number, down: number, dist: number, roll: number, s: number): Pose {
		const rig = this.rig, sin = Math.sin(rig.pitch), cos = Math.cos(rig.pitch);
		// Forward is (0, sin, -cos) and up is (0, cos, sin) as (x, height, map y)
		return { x: rig.x + right, y: rig.y - cos * dist - sin * down, h: rig.h + sin * dist - cos * down, pitch: rig.pitch, roll, s };
	}

	/**
	 * The pose of a card in the fan of the hand. Called every frame (see `Card.to`), as the
	 * hand follows the camera and makes room when cards come and go.
	 *
	 * @param state - A card of the hand.
	 *
	 * @returns Its pose.
	 */
	private handPose(state: CardState): Pose {
		const hand = this.duel?.hand ?? [], rig = this.rig;
		const index = hand.indexOf(state), mid = index - (hand.length - 1) / 2;
		const raise = this.ents.get(state.uid)?.raise ?? 0;
		const gap = Math.min(16.5, 84 / Math.max(1, hand.length - 1)) * (rig.size / 0.42);
		// A raised card comes up until it is fully visible, grows and moves in front of the
		// others. The small step in distance per card keeps the overlapping fan from z-fighting.
		const drop = rig.drop + mid * mid * 0.25 - raise * Math.max(3, rig.drop - 17);
		return this.facing(mid * gap, drop, rig.dist - index * 0.3 - raise * 4, -mid * 0.045, rig.size * (1 + raise * 0.3));
	}

	/**
	 * The pose of one of the three reward cards, presented in front of the camera.
	 *
	 * @param index - 0, 1 or 2.
	 *
	 * @returns Its pose.
	 */
	private rewardPose(index: number): Pose {
		const raise = this.ents.get(this.rewards[index]?.uid)?.raise ?? 0;
		// A little left of the middle: the inspector takes the right edge of the view
		return this.facing((index - 1) * 25 - 9, 3 - raise * 2, 62 - raise * 3, 0, 0.58);
	}

	/**
	 * Reserves a free frame of the card atlas.
	 *
	 * @returns The frame number, used as the `uid` of a new card.
	 */
	private allocUid(): number {
		for (let uid = 0; uid < FACE_SLOTS; uid++) {
			if (!this.used.has(uid)) { this.used.add(uid); return uid; }
		}
		throw new Error('The card atlas is full');
	}

	/**
	 * Spawns the entity of a card and paints its face.
	 *
	 * @param state - The card.
	 * @param to - Returns the pose of the card.
	 * @param flip - 0 for face up, PI for face down.
	 *
	 * @returns The entity.
	 */
	private spawnCard(state: CardState, to: () => Pose, flip = 0): Card {
		this.paint(state);
		const ent = this.diorama.world.spawnEntity(Card, 0, 0, { state, to, flip });
		this.ents.set(state.uid, ent);
		return ent;
	}

	/**
	 * Removes the entity of a card.
	 *
	 * @param state - The card.
	 */
	private removeCard(state: CardState): void {
		this.ents.get(state.uid)?.kill();
		this.ents.delete(state.uid);
	}

	/**
	 * Moves a card to another pose, optionally turning it over on the way.
	 *
	 * @param state - The card.
	 * @param to - Returns the target pose.
	 * @param duration - Duration in milliseconds.
	 * @param flip - Optional. The `flip` to end with; the card hops while it turns.
	 *
	 * @returns A promise for the end of the move.
	 */
	private move(state: CardState, to: () => Pose, duration: number, flip?: number): Promise<void> {
		const ent = this.ents.get(state.uid)!;
		ent.aim(to);
		if (flip !== undefined) {
			this.tweens.add({ targets: ent, flip, duration });
			this.tweens.add({ targets: ent, lift: 12, duration: duration / 2, yoyo: true, ease: 'Sine.easeOut' });
		}
		return this.tween(ent, { k: 1, ease: 'Cubic.easeOut' }, duration);
	}

	/**
	 * Repaints the atlas frame of a card with its current values. This is how changed
	 * attack and health get onto the cards: no extra sprites, the texture itself changes.
	 *
	 * The cost: the plugin can only upload a whole texture, so one changed number re-uploads
	 * the entire 1024 x 1024 atlas (4 MB), once for Phaser (the inspector Image) and once
	 * for the plugin. That is fine for a card game, where it happens a few times per turn,
	 * and all repaints of a frame share one upload (`atlasDirty`, see `update()`). For
	 * numbers that change every frame, Phaser Texts anchored with `worldToScreen()` (like
	 * the pile counts here) are the better tool.
	 *
	 * @param state - The card to repaint.
	 * @param atk - The attack to print; default is its base attack.
	 */
	private paint(state: CardState, atk = state.atk): void {
		paintFace(this, state.uid, { def: state.def, atk, hp: state.hp });
		this.shown.set(state.uid, `${atk}/${state.hp}`);
		this.atlasDirty = true;
	}

	/** Repaints every card on the board whose attack (with Kindle) or health is not what its face shows. */
	private syncFaces(): void {
		const duel = this.duel;
		if (!duel) { return; }
		for (const side of ['you', 'keeper'] as const) {
			(side === 'you' ? duel.you : duel.keeper).slots.forEach((card, lane) => {
				const atk = attackOf(duel, side, lane);
				if (card && this.shown.get(card.uid) !== `${atk}/${card.hp}`) { this.paint(card, atk); }
			});
		}
	}

	/**
	 * Lets a few sparks fly up from a point of the table.
	 *
	 * @param x - Map x, in pixels.
	 * @param y - Map y, in pixels.
	 */
	private sparks(x: number, y: number): void {
		for (let i = 0; i < 7; i++) {
			const angle = Math.random() * Math.PI * 2, speed = 20 + Math.random() * 40;
			this.diorama.world.spawnEntity(Spark, x, y, {
				h: TABLE_H + 2, scale: 0.15, life: 0.4 + Math.random() * 0.3,
				speed: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed, z: 60 + Math.random() * 50 }
			});
		}
	}

	/**
	 * Shows a short text that floats up from a point of the world and fades.
	 *
	 * @param x - Map x, in pixels.
	 * @param y - Map y, in pixels.
	 * @param text - The text.
	 * @param color - CSS color.
	 */
	private float(x: number, y: number, text: string, color: string): void {
		// worldToScreen() gives the place in the view of a point of the world
		const at = this.diorama.worldToScreen(x, y, TABLE_H + 10);
		if (!at) { return; }
		const label = this.add.text(at.x, at.y, text, { ...STYLE, fontSize: '20px', color }).setOrigin(0.5);
		this.tweens.add({ targets: label, y: at.y - 40, alpha: 0, duration: 900, onComplete: () => label.destroy() });
	}

	/**
	 * Lets the Keeper say something.
	 *
	 * @param text - The line.
	 * @param mood - His expression, a `MOOD` value.
	 * @param hold - Milliseconds until the box closes; 0 keeps it open.
	 */
	private say(text: string, mood: number = this.keeper.mood, hold = 6000): void {
		const { box, text: label } = this.speech;
		this.spoken = text;
		this.keeper.mood = mood;
		label.setText(text);
		box.clear();
		if (text) {
			box.fillStyle(0x140e1c, 0.86).fillRoundedRect(12, 34, 324, label.height + 16, 8);
			box.lineStyle(2, 0xb88a30).strokeRoundedRect(12, 34, 324, label.height + 16, 8);
		}
		this.speech.timer?.remove();
		this.speech.timer = hold && text ? this.time.delayedCall(hold, () => this.say('')) : undefined;
	}

	/**
	 * Speaks a tutorial line once per run, during the first duel only.
	 *
	 * @param key - Which line of `LINES`.
	 */
	private tutor(key: 'draw' | 'play' | 'combat' | 'queue'): void {
		if (this.wins + this.losses === 0 && !this.told.has(key)) {
			this.told.add(key);
			this.say(LINES[key], MOOD.calm, 9000);
		}
	}

	/**
	 * Sets the line at the top right.
	 *
	 * @param text - What happened or what to do.
	 */
	private setLog(text: string): void {
		this.log.setText(text);
	}

	/**
	 * Tweens the camera (and the hand with it) to another pose.
	 *
	 * @param view - The pose.
	 */
	private setView(view: View): void {
		if (view === this.view) { return; }
		this.view = view;
		this.tweens.add({ targets: this.rig, ...VIEWS[view], duration: 550, ease: 'Sine.easeInOut' });
	}

	// ----------------------------------------------------------------------------------
	// The flow of a run

	/** Starts a new run: a fresh deck and the first duel. */
	private startRun(): void {
		this.wins = this.losses = 0;
		this.deckIds = [...STARTER_DECK];
		this.told.clear();
		this.banner.setText('');
		this.sfx('pickup');
		void this.startDuel();
	}

	/** Sets up the next duel: builds the piles, deals the hand and lets the Keeper show his first card(s). */
	private async startDuel(): Promise<void> {
		for (const ent of this.ents.values()) { ent.kill(); }
		this.ents.clear();
		this.used.clear();
		this.shown.clear();
		const level = this.wins + this.losses;
		const duel = this.duel = newDuel(level, this.deckIds, this.rng, id => makeCard(id, this.allocUid()));
		this.selected = this.picked = null;
		this.cursor = 0;
		this.phase = 'draw';
		this.refresh();
		this.setWards('you', WARDS);
		this.setWards('keeper', WARDS);
		this.setView('keeper');
		this.say(LINES.intro[level], MOOD.calm, 7000);

		await this.locked(async () => {
			// Piles: every card is an entity, lying face down a little higher than the one below
			const pile = (cards: CardState[], spot: { x: number; y: number }): void => cards.forEach((card, i) => {
				const pose = pilePose(spot, i, card.uid);
				this.spawnCard(card, () => pose, Math.PI);
			});
			pile(duel.deck, SPOT.deck);
			pile(duel.motes, SPOT.motes);
			pile(duel.keeperDeck, SPOT.keeperDeck);
			// newDuel() has dealt the hand and queued the Keeper's first cards already: put
			// those on top of their piles and animate them from there
			const queued = duel.queue.flatMap((card, lane) => (card ? [{ card, lane }] : []));
			queued.forEach(({ card }, i) => {
				const pose = pilePose(SPOT.keeperDeck, duel.keeperDeck.length + i, card.uid);
				this.spawnCard(card, () => pose, Math.PI);
			});
			duel.hand.forEach((card, i) => {
				const from = card.def.id === 'mote' ? pilePose(SPOT.motes, duel.motes.length, card.uid) : pilePose(SPOT.deck, duel.deck.length + i, card.uid);
				this.spawnCard(card, () => from, Math.PI);
			});
			await this.wait(700);
			for (const { card, lane } of queued) { await this.showQueued(card, lane); }
			for (const card of duel.hand) {
				this.sfx('jump');
				void this.move(card, () => this.handPose(card), 420, 0);
				await this.wait(140);
			}
			await this.wait(500);
		});
		this.beginTurn();
	}

	/** Starts the turn of the player: new Glow, then the draw (or straight to playing). */
	private beginTurn(): void {
		const duel = this.duel!;
		startTurn(duel);
		this.selected = this.picked = null;
		this.keeper.mood = MOOD.calm;
		this.phase = duel.drawn ? 'play' : 'draw';
		this.setView(this.phase === 'draw' ? 'hand' : 'board');
		this.setLog(this.phase === 'draw' ? 'Draw: click your deck or the Motes' : duel.hand.length >= HAND_LIMIT ? 'Hand full: no draw' : 'No cards left to draw');
		if (duel.round === 1) { this.tutor('draw'); }
		else if (duel.round === 2) { this.tutor('queue'); }
		this.refresh();
	}

	/**
	 * Draws the top card of a pile into the hand, turning it over on the way.
	 *
	 * @param from - The pile.
	 */
	private draw(from: 'deck' | 'motes'): void {
		const duel = this.duel!;
		if (this.phase !== 'draw') { this.setLog('You have drawn already'); return; }
		const card = drawCard(duel, from);
		if (!card) { this.setLog('That pile is empty'); this.sfx('empty'); return; }
		this.sfx('jump');
		this.phase = 'play';
		this.refresh();
		this.setLog(`Drew ${card.def.name}`);
		this.tutor('play');
		void this.locked(async () => {
			await this.move(card, () => this.handPose(card), 450, 0);
			this.setView('board');
		});
	}

	/**
	 * Plays the selected hand card into a lane, if the rules allow it.
	 *
	 * @param lane - The lane.
	 */
	private play(lane: number): void {
		const duel = this.duel!, card = this.selected;
		if (!card || this.phase !== 'play') {
			if (card) { this.setLog('Draw a card first'); }
			return;
		}
		if (!canPlay(duel, card, lane)) {
			this.setLog(duel.you.slots[lane] ? 'That slot is taken' : `Not enough Glow: ${card.def.name} costs ${card.def.cost}`);
			this.sfx('empty');
			return;
		}
		playCard(duel, card, lane);
		this.selected = null;
		this.sfx('door');
		this.setLog(`Played ${card.def.name}`);
		const pose = slotPose('you', lane);
		void this.move(card, () => pose, 300);
		this.ents.get(card.uid)!.raise = 0;
		this.refresh();
	}

	/**
	 * Snuffs the player's card in a lane for its Ember.
	 *
	 * @param lane - The lane, or null if no card was chosen.
	 */
	private snuffLane(lane: number | null): void {
		const duel = this.duel!;
		if (this.phase !== 'play') { return; }
		const card = lane === null ? null : snuff(duel, lane);
		if (!card) {
			this.setLog(duel.snuffed ? 'Only one snuff per turn' : 'Pick one of your cards on the table first');
			this.sfx('empty');
			return;
		}
		this.picked = null;
		this.sfx('saw');
		this.setLog(`Snuffed ${card.def.name}: +${card.def.ember} Glow`);
		this.float(LANE_X[lane!], ROW_Y.you, `+${card.def.ember} Glow`, '#ffb020');
		void this.vanish(card, LANE_X[lane!], ROW_Y.you);
		this.refresh();
	}

	/**
	 * Lets a card on the table shrink away in a burst of sparks and removes its entity.
	 *
	 * @param card - The card.
	 * @param x - Map x of the card.
	 * @param y - Map y of the card.
	 *
	 * @returns A promise for the end of the animation.
	 */
	private async vanish(card: CardState, x: number, y: number): Promise<void> {
		const ent = this.ents.get(card.uid);
		if (!ent) { return; }
		this.sparks(x, y);
		await this.tween(ent, { grow: 0, lift: 8, ease: 'Quad.easeIn' }, 240);
		this.removeCard(card);
	}

	/** Ends the turn of the player: resolves the round and plays back what happened. */
	private endTurn(): void {
		const duel = this.duel!;
		if (this.phase === 'draw') { this.setLog('Draw a card first'); this.sfx('empty'); return; }
		if (this.phase !== 'play') { return; }
		this.selected = this.picked = null;
		this.sfx('pickup');
		this.setLog('The bell rings');
		this.setView('board');
		// The rules are resolved at once; the events are the script for the animation
		const events = resolveRound(duel, this.rng);
		void this.locked(async () => {
			if (duel.round === 1) { this.tutor('combat'); }
			await this.animate(events);
			this.refresh();
		}).then(() => {
			if (duel.winner) { void this.finishDuel(duel.winner); }
			else { this.beginTurn(); }
		});
	}

	/**
	 * Turns over the top card of the Keeper's pile and slides it into his queue.
	 *
	 * @param card - The card; its entity lies on the pile.
	 * @param lane - The lane it is queued in.
	 *
	 * @returns A promise for the end of the animation.
	 */
	private async showQueued(card: CardState, lane: number): Promise<void> {
		const pose = slotPose('queue', lane);
		this.sfx('jump');
		await this.move(card, () => pose, 420, 0);
	}

	/**
	 * Plays back the events of a round, one after the other.
	 *
	 * @param events - The events returned by `resolveRound()`.
	 */
	private async animate(events: DuelEvent[]): Promise<void> {
		const rowY = (side: SideName): number => ROW_Y[side];
		for (const ev of events) {
			if (ev.type === 'advance') {
				const pose = slotPose('keeper', ev.lane);
				await this.move(ev.card, () => pose, 260);
				this.syncFaces();
			}
			else if (ev.type === 'strike') {
				// A lunge towards the other side and back; the hit lands at the far point
				const ent = this.ents.get(ev.card.uid)!;
				const reach = (ev.side === 'you' ? -1 : 1) * (ev.target ? 16 : 26);
				this.tweens.add({ targets: ent, dy: reach, lift: 6, duration: 120, yoyo: true, ease: 'Quad.easeIn' });
				await this.wait(120);
				this.sfx('hit');
			}
			else if (ev.type === 'damage') {
				const ent = this.ents.get(ev.card.uid)!, x = LANE_X[ev.lane], y = rowY(ev.side);
				this.tweens.add({ targets: ent, dx: 3, duration: 40, yoyo: true, repeat: 2 });
				if (ev.blocked) {
					this.sfx('sawhit');
					this.float(x, y, 'Shell', KEYWORDS.shell.color);
				}
				else {
					this.float(x, y, `-${ev.amount}`, '#ff7a6a');
					this.paint(ev.card, ev.dead ? ev.card.atk : attackOf(this.duel!, ev.side, ev.lane));
				}
				await this.wait(200);
				if (ev.dead) {
					this.sfx('pop');
					await this.vanish(ev.card, x, y);
					this.syncFaces(); // Kindle of the neighbours
				}
			}
			else if (ev.type === 'wards') {
				await this.loseWards(ev.side, ev.amount, ev.left);
			}
			else if (ev.type === 'haunt') {
				this.float(LANE_X[ev.lane], rowY(ev.side), '-1 attack', KEYWORDS.haunt.color);
				this.syncFaces();
				await this.wait(250);
			}
			else if (ev.type === 'drift') {
				const pose = slotPose(ev.side, ev.to);
				await this.move(ev.card, () => pose, 240);
				this.syncFaces();
			}
			else if (ev.type === 'gutter') {
				if (this.duel!.round === GUTTER_ROUND) { this.say(LINES.gutter, MOOD.calm); }
				this.setLog('The candles gutter');
				await this.wait(300);
			}
			else if (ev.type === 'recycle') {
				// The dead cards of the Keeper come back as a new face down pile
				ev.cards.forEach((card, i) => {
					const pose = pilePose(SPOT.keeperDeck, i, card.uid);
					this.spawnCard(card, () => pose, Math.PI);
				});
				this.setLog('The Keeper gathers his fallen cards');
				await this.wait(300);
			}
			else if (ev.type === 'queue') {
				const round = this.duel!.round;
				if (ev.reason !== 'wait' && round > 2 && round % 3 === 0) {
					this.say(LINES[ev.reason][round % 2], MOOD.calm, 4000);
				}
				await this.showQueued(ev.card, ev.lane);
			}
		}
	}

	/**
	 * Shows a row of Wardlights with only the first `left` still burning; its point light
	 * dims accordingly.
	 *
	 * @param side - Whose lights.
	 * @param left - How many still burn.
	 */
	private setWards(side: SideName, left: number): void {
		this.wardProps[side].forEach((ward, i) => {
			ward.flicker = i < left;
			ward.frame = i >= left ? PROP.WARD_OUT : side === 'you' ? PROP.WARD : PROP.KEEPER_WARD;
		});
		const k = 0.25 + 0.75 * (left / WARDS);
		Object.assign(this.wardLights[side], side === 'you' ? { r: 0.9 * k, g: 0.7 * k, b: 0.3 * k } : { r: 0.55 * k, g: 0.35 * k, b: 0.9 * k });
	}

	/**
	 * Puts out Wardlights one by one. A big hit shakes the camera or makes the lantern of
	 * the Keeper flare (`world.flash()` lights up the whole room for a moment).
	 *
	 * @param side - Who loses the lights.
	 * @param amount - How many go out.
	 * @param left - How many are left afterwards.
	 */
	private async loseWards(side: SideName, amount: number, left: number): Promise<void> {
		const world = this.diorama.world, keeper = this.keeper;
		const big = amount >= 3;
		if (amount > 0) {
			const x = CENTER_X + (left + amount / 2 - WARDS / 2) * 15;
			this.float(x, EDGE_Y[side], `-${amount}`, side === 'you' ? '#ff7a6a' : '#ffe36e');
		}
		if (side === 'you') {
			this.shake.amount = 1.5 + amount;
			this.tweens.add({ targets: this.shake, amount: 0, duration: 350 });
			if (big) {
				world.flash(0x6040c0, 0.5, 0.7);
				this.say(LINES.gloat[left % 2], MOOD.pleased, 3500);
				// He leans in to watch your lights go out
				this.tweens.add({ targets: keeper, lean: 1, duration: 350, yoyo: true, hold: 900, ease: 'Sine.easeInOut' });
			}
		}
		else if (big) {
			world.flash(0xffc070, 0.6, 1);
			keeper.flare = 1.2;
			this.tweens.add({ targets: keeper, flare: 0, duration: 700 });
			this.say(LINES.hurt[left % 2], MOOD.angry, 3500);
		}
		// Sit back to watch him react, and lean over the board again afterwards
		if (big) { this.setView('keeper'); }
		for (let i = 1; i <= amount; i++) {
			this.setWards(side, left + amount - i);
			this.sfx(side === 'you' ? 'hurt' : 'pop');
			await this.wait(110);
		}
		if (big && left > 0) {
			await this.wait(1300);
			this.setView('board');
			await this.wait(400);
		}
	}

	/**
	 * Ends a duel: counts it, lets the Keeper comment, then either ends the run or offers
	 * three cards for the deck.
	 *
	 * @param winner - Who won the duel.
	 */
	private async finishDuel(winner: SideName): Promise<void> {
		const won = winner === 'you';
		if (won) { this.wins++; }
		else { this.losses++; }
		const over = this.wins === 2 || this.losses === 2;
		this.busy = true;
		this.setView('keeper');
		this.sfx(won ? 'pickup' : 'thunder');
		this.say(over ? (won ? LINES.runWon : LINES.runLost) : won ? LINES.concede : LINES.victory, won ? MOOD.dim : MOOD.pleased, 0);
		this.diorama.world.flash(won ? 0xffd080 : 0x4030a0, 1, 0.8);
		this.refresh();
		await this.wait(1600);
		this.busy = false;
		if (over) {
			this.phase = 'over';
			this.banner.setY(440).setText(won ? 'THE KEEPER YIELDS\nYou won the run.\n\nR to play again' : 'YOUR LIGHTS ARE OUT\nThe Keeper won the run.\n\nR to try again');
			return;
		}
		// The table is cleared; three different reward cards are held up to choose from
		for (const ent of this.ents.values()) { ent.kill(); }
		this.ents.clear();
		this.used.clear();
		this.duel = null;
		this.rewards = shuffle([...new Set(REWARDS)], this.rng).slice(0, 3).map(id => makeCard(id, this.allocUid()));
		this.rewards.forEach((card, i) => this.spawnCard(card, () => this.rewardPose(i)));
		this.cursor = 1;
		this.phase = 'reward';
		this.banner.setY(100).setText(`${won ? 'DUEL WON' : 'DUEL LOST'} - pick a card for your deck\n(click it, or press 1-3)`);
		this.setLog('Pick a reward');
	}

	/**
	 * Adds one of the offered cards to the deck and starts the next duel.
	 *
	 * @param index - 0, 1 or 2.
	 */
	private takeReward(index: number): void {
		const card = this.rewards[index];
		if (!card || this.phase !== 'reward') { return; }
		this.deckIds.push(card.def.id);
		this.rewards = [];
		this.banner.setText('');
		this.sfx('pickup');
		void this.startDuel();
	}

	// ----------------------------------------------------------------------------------
	// Input

	/**
	 * Finds what is shown at a position of the view.
	 *
	 * Cards held in front of the camera are tested as rectangles on the screen, which
	 * `worldToScreen()` gives for the center, right edge and top edge of a card. Everything
	 * on the table is found the other way around: `screenToWorld()` intersects the view ray
	 * with a horizontal plane, and the map position that comes back is compared with the
	 * layout of the table (`slotAt()`, `spotAt()`).
	 *
	 * @param px - Horizontal position in the view, in pixels.
	 * @param py - Vertical position in the view, in pixels.
	 *
	 * @returns What is there, or null.
	 */
	private pick(px: number, py: number): Pick | null {
		const diorama = this.diorama;
		const held = this.phase === 'reward' ? this.rewards : this.duel?.hand ?? [];
		const on = (state: CardState): boolean => {
			const p = this.ents.get(state.uid)?.pose;
			if (!p) { return false; }
			const hw = CARD_W * p.s / 2, hh = CARD_H * p.s / 2;
			const center = diorama.worldToScreen(p.x, p.y, p.h);
			const right = diorama.worldToScreen(p.x + hw, p.y, p.h);
			const top = diorama.worldToScreen(p.x, p.y + Math.sin(p.pitch) * hh, p.h + Math.cos(p.pitch) * hh);
			// The hand reaches down to the edge of the view, even when its cards are raised
			const bottom = this.phase === 'reward' && center && top ? center.y * 2 - top.y : Infinity;
			return !!center && !!right && !!top && Math.abs(px - center.x) <= right.x - center.x && py >= top.y && py <= bottom;
		};
		// The raised card keeps the pointer; otherwise the last (= nearest) card wins
		const raised = this.hover?.kind === 'hand' ? this.hover.card : null;
		const card = raised && held.includes(raised) && on(raised) ? raised : [...held].reverse().find(on);
		if (card) { return this.phase === 'reward' ? { kind: 'reward', index: held.indexOf(card) } : { kind: 'hand', card }; }
		if (!this.duel) { return null; }

		// Props stand upright: pick them on a plane through their middle, and at their foot
		const flat = diorama.screenToWorld(px, py, TABLE_H), high = diorama.screenToWorld(px, py, TABLE_H + 10);
		const name = (high && spotAt(high.x, high.y)) ?? (flat && spotAt(flat.x, flat.y));
		if (name) { return { kind: 'spot', name }; }
		const slot = flat && slotAt(flat.x, flat.y);
		return slot ? { kind: 'slot', ...slot } : null;
	}

	/** The name of what the pointer is on, e.g. `slot:you:2`, `spot:bell`, `hand:7`; for the test script. */
	get hoverId(): string {
		const h = this.hover;
		return !h ? '' : h.kind === 'slot' ? `slot:${h.row}:${h.lane}` : h.kind === 'spot' ? `spot:${h.name}` : h.kind === 'hand' ? `hand:${h.card.uid}` : `reward:${h.index}`;
	}

	/**
	 * Handles a click on something.
	 *
	 * @param pick - What was clicked, or null.
	 */
	private act(pick: Pick | null): void {
		const duel = this.duel;
		if (this.busy || !pick) { return; }
		if (pick.kind === 'reward') { this.takeReward(pick.index); }
		else if (!duel || this.phase === 'over') { return; }
		else if (pick.kind === 'spot') {
			if (pick.name === 'bell') { this.endTurn(); }
			else if (pick.name === 'snuffer') { this.snuffLane(this.picked); }
			else { this.draw(pick.name); }
		}
		else if (pick.kind === 'hand') { this.select(pick.card); }
		else if (pick.row === 'you') {
			if (this.selected) { this.play(pick.lane); }
			else { this.pickLane(pick.lane); }
		}
	}

	/**
	 * Selects a hand card to be played (or puts it back).
	 *
	 * @param card - The card; undefined is ignored.
	 */
	private select(card: CardState | undefined): void {
		if (!card) { return; }
		this.selected = this.selected === card ? null : card;
		this.picked = null;
		this.sfx('mg');
	}

	/**
	 * Marks the player's card in a lane as the one to snuff (or unmarks it).
	 *
	 * @param lane - The lane.
	 */
	private pickLane(lane: number): void {
		if (!this.duel?.you.slots[lane]) { return; }
		this.picked = this.picked === lane ? null : lane;
		this.setLog(this.picked === null ? '' : 'Click the snuffer (or X) to snuff this card');
		this.sfx('mg');
	}

	/**
	 * Handles a key press: the keyboard can do everything the mouse can.
	 *
	 * @param code - `KeyboardEvent.code` of the key.
	 */
	private onKey(code: string): void {
		const digit = /^Digit[1-9]$/.test(code) ? Number(code[5]) - 1 : -1;
		const step = code === 'ArrowLeft' ? -1 : code === 'ArrowRight' ? 1 : 0;
		const confirm = code === 'Enter' || code === 'Space';
		if (code === 'KeyR') { this.scene.restart(); }
		else if (this.phase === 'title') { this.startRun(); }
		else if (code === 'KeyW' || code === 'KeyS') {
			const next = VIEW_ORDER.indexOf(this.view) + (code === 'KeyW' ? 1 : -1);
			this.setView(VIEW_ORDER[Phaser.Math.Clamp(next, 0, VIEW_ORDER.length - 1)]);
		}
		else if (code === 'KeyI') { this.inspect = !this.inspect; }
		else if (this.busy || this.phase === 'over') { return; }
		else if (this.phase === 'reward') {
			this.cursor = Phaser.Math.Clamp(this.cursor + step, 0, 2);
			if (digit >= 0 || confirm) { this.takeReward(digit >= 0 ? digit : this.cursor); }
		}
		else if (step) { this.cursor = Phaser.Math.Clamp(this.cursor + step, 0, LANES - 1); }
		else if (digit >= 0) { this.select(this.duel!.hand[digit]); }
		else if (confirm) {
			if (this.selected) { this.play(this.cursor); }
			else { this.pickLane(this.cursor); }
		}
		else if (code === 'KeyX') { this.snuffLane(this.picked ?? this.cursor); }
		else if (code === 'KeyE') { this.endTurn(); }
		else if (code === 'KeyD') { this.draw('deck'); }
		else if (code === 'KeyM') { this.draw('motes'); }
	}

	// ----------------------------------------------------------------------------------
	// Per frame

	/** Brings gems, card faces and the status line up to date after the state changed. */
	private refresh(): void {
		const duel = this.duel;
		this.syncFaces();
		this.status.setText(
			`DUEL ${Math.min(3, this.wins + this.losses + (duel && !duel.winner ? 1 : 0))}/3   YOU ${this.wins} : ${this.losses} KEEPER` +
			(duel ? `   ROUND ${duel.round}` : '')
		);
		this.gems.forEach((gem, i) => {
			gem.frame = !duel || i >= Math.max(duel.maxGlow, duel.glow) ? PROP.GEM_LOCKED : i < duel.glow ? PROP.GEM : PROP.GEM_SPENT;
		});
	}

	/**
	 * Fills the inspector with a card, or hides it.
	 *
	 * @param card - The card to show, or null.
	 */
	private showCard(card: CardState | null): void {
		const panel = this.panel;
		const key = card && this.inspect ? `${card.uid}:${this.shown.get(card.uid)}` : '';
		if (key === panel.key) { return; }
		panel.key = key;
		panel.box.clear();
		panel.card.setVisible(!!key);
		panel.text.setVisible(!!key);
		if (!card || !key) { return; }
		const def = card.def;
		// The Phaser Image shows the same atlas frame the entity in the 3D view uses
		panel.card.setFrame(`c${card.uid}`);
		panel.text.setText([
			def.ember ? `Cost ${def.cost} Glow. Snuff: +${def.ember} Glow.` : 'A card of the Keeper.',
			...def.keys.map(k => `${KEYWORDS[k].name}: ${KEYWORDS[k].text}`),
			def.keys.length ? '' : 'No keyword: it just strikes straight across.'
		].join('\n').trim());
		const { width } = this.scale;
		panel.box.fillStyle(0x140e1c, 0.9).fillRoundedRect(width - 202, 62, 192, 258 + panel.text.height, 8);
		panel.box.lineStyle(2, 0x6a5a8a).strokeRoundedRect(width - 202, 62, 192, 258 + panel.text.height, 8);
	}

	/**
	 * Places a label over a point of the table.
	 *
	 * @param label - The text object.
	 * @param spot - Map position of the point.
	 * @param height - Height above the table, in world units.
	 * @param text - The text; empty hides the label.
	 */
	private anchor(label: Phaser.GameObjects.Text, spot: { x: number; y: number }, height: number, text: string): void {
		const at = text ? this.diorama.worldToScreen(spot.x, spot.y, TABLE_H + height) : null;
		label.setVisible(!!at).setText(text);
		if (at) { label.setPosition(at.x, at.y); }
	}

	/**
	 * Every frame: applies the camera pose with its sway, flickers the lights, finds what
	 * the pointer is on, raises hovered cards, highlights slots and updates the labels.
	 *
	 * @override
	 */
	override update(): void {
		const diorama = this.diorama, duel = this.duel, rig = this.rig;
		const t = this.time.now / 1000, tick = diorama.tick;

		// Camera: the tweened pose plus a slow idle sway and the shake of a hit. The third
		// parameter of setPosition() is the GL height: the base floor is at -tilesize / 2.
		const jolt = this.shake.amount * Math.sin(t * 70);
		diorama.camera.setPosition(rig.x + Math.sin(t * 0.6) * 1.2 + jolt, rig.y, rig.h - TILESIZE / 2 + Math.sin(t * 0.83) * 0.7);
		diorama.camera.setRotation(rig.pitch + Math.sin(t * 0.47) * 0.004, Math.sin(t * 0.39) * 0.004, 0);

		// Point lights are plain objects: change them at any time
		this.candleLights.forEach((light, i) => {
			const f = 0.9 + Math.sin(t * 11 + i * 2) * 0.05 + Math.sin(t * 27 + i) * 0.04;
			light.r = f; light.g = 0.68 * f; light.b = 0.34 * f;
		});

		if (this.atlasDirty) {
			// One upload for all card faces painted since the last frame, see paint()
			(this.textures.get('cards-atlas') as Phaser.Textures.CanvasTexture).refresh();
			diorama.image('cards-atlas').refresh();
			this.atlasDirty = false;
		}

		const pointer = this.input.activePointer;
		this.hover = this.keyMode || this.phase === 'title' ? null : this.pick(pointer.x, pointer.y);
		const hover = this.hover;

		// Cards in front of the camera come up when hovered, selected or under the cursor
		const held = this.phase === 'reward' ? this.rewards : duel?.hand ?? [];
		held.forEach((card, i) => {
			const ent = this.ents.get(card.uid);
			const up = card === this.selected || (hover?.kind === 'hand' && hover.card === card) ||
				(this.phase === 'reward' && (hover?.kind === 'reward' ? hover.index === i : this.keyMode && this.cursor === i));
			if (ent) { ent.raise += ((up ? 1 : 0) - ent.raise) * Math.min(1, tick * 14); }
		});

		// Slot outlines: green where the selected card can be played, orange for the card
		// chosen to be snuffed; the one under the pointer (or the cursor) grows and gets
		// the highlight light
		const focus = hover?.kind === 'slot' && hover.row !== 'queue' ? hover
			: this.keyMode && duel && this.phase !== 'reward' ? { row: 'you' as Row, lane: this.cursor } : null;
		this.marks.forEach((mark, i) => {
			const mine = i < LANES, lane = i % LANES;
			const lit = !!focus && focus.lane === lane && (focus.row === 'you') === mine;
			mark.frame = mine && this.picked === lane ? PROP.SLOT_PICKED
				: mine && duel && this.selected && canPlay(duel, this.selected, lane) ? PROP.SLOT_OK : PROP.SLOT;
			const size = lit ? 7 + Math.sin(t * 8) : 3;
			mark.extent = [CARD_W + size, CARD_H + size];
		});
		const lamp = this.spot;
		const target = focus ? { x: LANE_X[focus.lane], y: ROW_Y[focus.row] } : hover?.kind === 'spot' ? SPOT[hover.name] : null;
		if (target) { Object.assign(lamp, { x: target.x, y: target.y, z: TABLE_H + 16, radius: 48, r: 0.8, g: 0.75, b: 0.5 }); }
		// Between the duels the same light is held over the reward cards, which are far from the candles
		else if (this.phase === 'reward') { Object.assign(lamp, { x: rig.x, y: rig.y - 30, z: rig.h, radius: 120, r: 0.7, g: 0.65, b: 0.55 }); }
		else { lamp.r = lamp.g = lamp.b = 0; }

		// Labels on the table
		const labels = this.labels;
		const glow = duel ? `Glow ${duel.glow}` : '';
		this.anchor(labels.deck, SPOT.deck, 12, duel ? `${duel.deck.length}` : '');
		this.anchor(labels.motes, SPOT.motes, 10, duel ? `${duel.motes.length}` : '');
		this.anchor(labels.keeperDeck, SPOT.keeperDeck, 12, duel ? `${duel.keeperDeck.length}` : '');
		this.anchor(labels.glow, { x: CENTER_X - 46, y: EDGE_Y.gems }, 6, this.view === 'keeper' ? '' : glow); // The hand covers the gems from back there
		const tips: Record<SpotName, string> = { bell: 'End turn [E]', snuffer: 'Snuff [X]', deck: 'Draw [D]', motes: 'Draw a Mote [M]' };
		this.anchor(labels.tip, hover?.kind === 'spot' ? SPOT[hover.name] : SPOT.bell, 30, hover?.kind === 'spot' ? tips[hover.name] : '');

		// Inspector: the hovered card; with the keyboard, the selected or the cursor's card
		let shown: CardState | null = null;
		if (hover?.kind === 'hand') { shown = hover.card; }
		else if (hover?.kind === 'reward') { shown = this.rewards[hover.index]; }
		else if (hover?.kind === 'slot' && duel) { shown = (hover.row === 'queue' ? duel.queue : duel[hover.row].slots)[hover.lane]; }
		else if (this.keyMode) { shown = this.phase === 'reward' ? this.rewards[this.cursor] : this.selected ?? duel?.you.slots[this.cursor] ?? null; }
		this.showCard(this.phase === 'over' ? null : shown ?? null);
	}

	// ----------------------------------------------------------------------------------
	// For the test script

	/**
	 * Test hook: replaces rows of the board and values of the running duel, so the Playwright
	 * script can check every keyword through the real end of turn. Not used by the game.
	 *
	 * @param spec - The rows (card ids per lane, null = empty) and values to set.
	 */
	debugBoard(spec: BoardSpec): void {
		const duel = this.duel;
		if (!duel) { return; }
		const rows: [Row, (CardState | null)[], (string | null)[] | undefined][] = [
			['you', duel.you.slots, spec.you], ['keeper', duel.keeper.slots, spec.keeper], ['queue', duel.queue, spec.queue]
		];
		for (const [row, slots, ids] of rows) {
			ids?.forEach((id, lane) => {
				const old = slots[lane];
				if (old) { this.removeCard(old); this.used.delete(old.uid); }
				const card = slots[lane] = id ? makeCard(id, this.allocUid()) : null;
				const pose = slotPose(row, lane);
				if (card) { this.spawnCard(card, () => pose); }
			});
		}
		duel.you.wards = spec.youWards ?? duel.you.wards;
		duel.keeper.wards = spec.keeperWards ?? duel.keeper.wards;
		duel.glow = spec.glow ?? duel.glow;
		duel.round = spec.round ?? duel.round;
		this.setWards('you', duel.you.wards);
		this.setWards('keeper', duel.keeper.wards);
		this.refresh();
	}
}
