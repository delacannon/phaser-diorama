import * as Phaser from 'phaser';
import { Animation, AnimationSheet, type Color, Timer, toRad } from 'phaser-diorama';
import { TILE } from '../assets';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { buildLevel, type Rect, TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { G } from '../state';
import { createDefenseFonts, createDefenseTextures, FONT_BIG, FONT_SMALL } from './assets';
import { DefenseHud } from './DefenseHud';
import { Beacon, Creep, Route, Tower, TOWERS } from './entities';

/**
 * The map: `=` is the path of the wisps, `B` a plot a tower can be built on, `#` rock.
 * Everything is floor - plots and rock are simply raised, so they have a top and sides.
 */
const MAP = [
	'################',
	'##B#####B#######',
	'=====#B=====B###',
	'###B=##=B##=####',
	'####=B#=##B=B###',
	'###B=##=B##=####',
	'####=B#=##B=B###',
	'####====###====#',
	'#####BB####B#B##',
	'################',
	// The camera hangs above these rows, which lie below the lower edge of the view. It has
	// to be above the map: the world is drawn starting from the map sector the camera is in.
	'################', '################', '################', '################', '################'
];
/** Number of rows of `MAP` that are in view (the rest is the margin below the camera). */
const VISIBLE_ROWS = 10;
/** The corners of the path as tile positions, from the portal to the crystal. */
const WAYPOINTS: [number, number][] = [[0, 2], [4, 2], [4, 7], [7, 7], [7, 2], [11, 2], [11, 7], [14, 7]];
/** Lamps of the static light map by "x,y"; `c` is a cyan lamp of `buildLevel()`. */
const LAMPS: Record<string, string> = { '1,3': 'c', '6,5': 'c', '9,1': 'c', '13,5': 'c', '9,8': 'c', '2,8': 'c', '14,8': 'c' };

/** Floor height of the rock, in world units. */
const ROCK_HEIGHT = 16;
/** Floor height of a plot, in world units. */
const PLOT_HEIGHT = 32;
/** How far the plot below the pointer is raised, in world units. */
const HOVER_LIFT = 14;

/** Vertical field of view of the camera, in degrees: narrow, for a nearly parallel view. */
const CAMERA_FOV = 30;
/** Height of the camera above the path, in world units. */
const CAMERA_HEIGHT = 1150;
/** How far the camera looks down, in radians below the horizon. */
const CAMERA_PITCH = 1.1;

/** Number of waves to survive. */
const WAVES = 7;
/** Seconds between the last wisp of a wave and the start of the next wave. */
const WAVE_PAUSE = 12;
/** Tint of the wisps of each wave. */
const WAVE_TINTS: Color[] = [
	{ r: 1, g: 1, b: 1 }, { r: 1.2, g: 0.7, b: 0.7 }, { r: 0.7, g: 1.2, b: 0.8 }, { r: 1.3, g: 1.1, b: 0.5 },
	{ r: 0.6, g: 0.9, b: 1.4 }, { r: 1.4, g: 0.6, b: 0.4 }, { r: 1.5, g: 1.5, b: 1.5 }
];

/** The portal animation of the shared demo assets: 8 frames of 32 x 32 pixels. */
const portalSheet = new AnimationSheet('portal', 32, 32);
/** The pickup icons of the shared demo assets; frame 1 is a crystal. */
const crystalSheet = new AnimationSheet('pickups', 16, 16);

/** The states of the game. */
type Mode = 'title' | 'play' | 'won' | 'lost';

/**
 * @classdesc
 * "Wisp Siege" - a top-down tower defense, and the example for Phaser bitmap fonts.
 *
 * Every text of this game is drawn with a bitmap font, in the two ways the plugin
 * offers:
 *  - the engine HUD (`DefenseHud`, assigned to `world.hud`) draws the status line, the
 *    wave banner and the messages with `diorama.font(key)`, in the render pass of the 3D
 *    world;
 *  - regular Phaser `BitmapText` Game Objects lie over the 3D view (`diorama.view` is an
 *    ordinary Image at the bottom of the display list): the shop, the key hints, the
 *    title and end screens, the label of the plot below the pointer and the numbers
 *    that float up from the world. The latter are placed with `worldToScreen()`.
 *
 * The demo has no asset files, so its two fonts are painted at runtime and registered
 * with `RetroFont.Parse()`, see `createDefenseFonts()`. With a font file it is just:
 *
 * ```ts
 * preload() { this.load.bitmapFont('pixel', 'pixel.png', 'pixel.xml'); }
 * create() {
 *     this.diorama.setup();
 *     hud.font = this.diorama.font('pixel');                 // engine HUD
 *     this.add.bitmapText(8, 8, 'pixel', 'Hello');           // Game Object over the view
 * }
 * ```
 *
 * Other plugin features shown: a level built from raised floor only (`heights` layer),
 * picking the plot below the mouse with `diorama.screenToWorld()`, changing floor
 * heights at runtime (`world.setFloorHeight()`), entities that move without the plugin's
 * physics, and dynamic point lights (`entity.light`) on the towers.
 */
export class DefenseScene extends DioramaScene {
	/** The state of the game. */
	private mode: Mode = 'title';
	/** Gold to buy towers with. */
	private gold = 0;
	/** Wisps that may still reach the crystal. */
	private lives = 0;
	/** Number of the current wave, 1 based; 0 before the first one. */
	private wave = 0;
	/** Wisps of the current wave that are still to come. */
	private toSpawn = 0;
	/** Index of the tower type in `TOWERS` that a click builds. */
	private selected = 0;
	/** Runs until the next wisp of the wave appears. */
	private readonly spawnTimer = new Timer();
	/** Runs until the next wave starts, once the current one has appeared completely. */
	private readonly waveTimer = new Timer();
	/** The path of the wisps. */
	private route!: Route;
	/** The tower on every plot, or null for a free one; by tile index `y * width + x`. */
	private readonly plots = new Map<number, Tower | null>();
	/** Tile index of the plot below the pointer, -1 if there is none. */
	private hovered = -1;
	/** Scratch object for picking and projecting. */
	private readonly point = { x: 0, y: 0 };

	/** The engine HUD: status line, banner and messages. */
	private hud!: DefenseHud;
	/** The shop entries, one BitmapText per tower type. */
	private shop: Phaser.GameObjects.BitmapText[] = [];
	/** Label above the plot below the pointer. */
	private tip!: Phaser.GameObjects.BitmapText;
	/** Headline of the title and end screens. */
	private title!: Phaser.GameObjects.BitmapText;
	/** The lines below the headline. */
	private subtitle!: Phaser.GameObjects.BitmapText;

	/** Registers the scene under the key `defense`. */
	constructor() {
		super('defense');
	}

	/**
	 * Creates the fonts, sets up the 3D view and the level, the HUD, the BitmapTexts
	 * and the input, and shows the title screen. Also runs after every restart.
	 */
	create(): void {
		// Both have to exist before diorama.font() / add.bitmapText() are used
		createDefenseFonts(this);
		createDefenseTextures(this);

		const diorama = setupDiorama(this.diorama, { fov: CAMERA_FOV });
		const world = diorama.world;
		G.sfx = createSfx(this);

		world.gravity = 6; // Only the Spark particles fall
		world.clearColor = [0.02, 0.03, 0.05];
		world.ambient = { r: 0.8, g: 0.85, b: 1 };
		// The plots glow: their floor tile is animated
		world.backgroundAnims = { 'tiles-industrial': { [TILE.RUNE - 1]: new Animation(null, 0.18, [3, 4, 5, 4]) } };
		diorama.renderer.setFog(0x04060a, 1600, 3000);
		this.loadMap();

		// The camera never moves: south of the map, looking north and down
		const back = CAMERA_HEIGHT / Math.tan(CAMERA_PITCH + toRad(CAMERA_FOV) / 2);
		diorama.camera.setPosition(MAP[0].length * TILESIZE / 2, VISIBLE_ROWS * TILESIZE + back + 8, CAMERA_HEIGHT - TILESIZE / 2);
		diorama.camera.setRotation(-CAMERA_PITCH, 0, 0);

		// (a) The engine HUD, in view pixels so that the font is drawn 1:1
		const width = this.scale.width, height = this.scale.height;
		this.hud = new DefenseHud(diorama, width, height);
		world.hud = this.hud;

		// (b) Phaser BitmapText objects; the view has a depth of -1000, so they are on top
		this.shop = TOWERS.map((spec, i) =>
			this.add.bitmapText(12 + i * 180, height - 26, FONT_SMALL, `[${i + 1}] ${spec.name} ^${spec.cost}`));
		this.add.bitmapText(width - 12, height - 26, FONT_SMALL, 'N NEXT WAVE  R RESTART').setOrigin(1, 0).setAlpha(0.7);
		this.tip = this.add.bitmapText(0, 0, FONT_SMALL, '').setOrigin(0.5, 1);
		// A font size of twice the size of the font scales the big font by 2
		this.title = this.add.bitmapText(width / 2, 120, FONT_BIG, 'WISP SIEGE', 48).setOrigin(0.5);
		this.subtitle = this.add.bitmapText(width / 2, 180, FONT_SMALL, [
			'WISPS MARCH FROM THE PORTAL TO YOUR CRYSTAL.', 'BUILD TOWERS ON THE GLOWING PLOTS TO STOP THEM!', '',
			'1-3 PICK A TOWER   MOUSE BUILD   N NEXT WAVE', '', 'CLICK TO START'
		]).setOrigin(0.5, 0).setCenterAlign();

		const keyboard = this.input.keyboard!;
		['ONE', 'TWO', 'THREE'].forEach((name, i) => keyboard.on(`keydown-${name}`, () => { this.selected = i; }));
		keyboard.on('keydown-N', () => this.callWave());
		keyboard.on('keydown-R', () => this.scene.restart());
		this.input.on(Phaser.Input.Events.POINTER_DOWN, () => this.click());

		// The scene object survives a restart, so all state is reset here
		this.mode = 'title';
		this.gold = 120;
		this.lives = 10;
		this.wave = this.toSpawn = this.selected = 0;
		this.hovered = -1;
		// The view is a Phaser Image: fade it (world and engine HUD) behind the title;
		// the BitmapText objects on top of it stay bright
		diorama.view.setAlpha(0.5);
	}

	/**
	 * Builds the level from `MAP` and loads it, collects the plots and the route and
	 * puts up the portal and the crystal.
	 */
	private loadMap(): void {
		const world = this.diorama.world;
		const cells = MAP.map(row => [...row]);

		// buildLevel() wants a map of floor ('.') and lamps, plus heights in steps of 16
		const rows = cells.map((row, y) => row.map((_, x) => LAMPS[`${x},${y}`] ?? '.').join(''));
		const heights: Rect[] = [];
		cells.forEach((row, y) => row.forEach((ch, x) => {
			if (ch !== '=') { heights.push([x, y, x, y, (ch === 'B' ? PLOT_HEIGHT : ROCK_HEIGHT) / 16]); }
		}));
		const { level } = buildLevel({ map: rows, floorHeights: heights, tileset: 'tiles-industrial', noCeiling: true });

		// The floor tile of a raised tile also covers its sides
		const floor = level.layer.find(layer => layer.name === 'floor')!.data;
		this.plots.clear();
		cells.forEach((row, y) => row.forEach((ch, x) => {
			floor[y][x] = ch === '=' ? TILE.GRATE : ch === 'B' ? TILE.RUNE : TILE.FLOOR;
			if (ch === 'B') { this.plots.set(y * row.length + x, null); }
		}));
		world.loadLevel(level);

		const points = WAYPOINTS.map(([x, y]) => ({ x: (x + 0.5) * TILESIZE, y: (y + 0.5) * TILESIZE }));
		this.route = new Route(points);
		const start = points[0], end = points[points.length - 1];
		world.spawnEntity(Beacon, start.x - 8, start.y - 8, {
			animSheet: portalSheet, frames: [5, 6, 7, 6], scale: 2, light: { r: 0.5, g: 0.9, b: 1.1, radius: 150 }
		});
		world.spawnEntity(Beacon, end.x - 8, end.y - 8, {
			animSheet: crystalSheet, frames: [1], scale: 3.5, z0: 14, light: { r: 0.4, g: 1, b: 1.3, radius: 170 }
		});
	}

	/**
	 * Projects a point of the world onto the view - the opposite of
	 * `diorama.screenToWorld()` - to place a BitmapText where something happens in 3D.
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param z - Height above the base floor, in world units.
	 *
	 * @returns The position in the view, in logical pixels. Always the same object.
	 */
	private worldToScreen(x: number, y: number, z: number): { x: number; y: number } {
		const diorama = this.diorama, camera = diorama.camera;
		// The camera position is stored in GL space: [map x, height - tilesize / 2, map y]
		let dx = x - camera.position[0], dy = z - TILESIZE / 2 - camera.position[1], dz = y - camera.position[2];
		// Into camera space: undo the yaw, then the pitch
		const [pitch, yaw] = camera.rotation;
		let s = Math.sin(yaw), c = Math.cos(yaw);
		[dx, dz] = [dx * c - dz * s, dx * s + dz * c];
		s = Math.sin(pitch); c = Math.cos(pitch);
		[dy, dz] = [dy * c + dz * s, -dy * s + dz * c];
		// Perspective divide; the camera looks down -z
		const tan = Math.tan(toRad(camera.fov) / 2);
		this.point.x = (dx / (-dz * tan * camera.aspect) + 1) / 2 * diorama.width;
		this.point.y = (1 - dy / (-dz * tan)) / 2 * diorama.height;
		return this.point;
	}

	/**
	 * Lets a BitmapText float up from a point of the world and fade out.
	 *
	 * @param x - Horizontal map position, in pixels.
	 * @param y - Vertical map position, in pixels.
	 * @param text - The text, e.g. "+5".
	 * @param tint - Color of the text as 0xRRGGBB.
	 */
	private floatText(x: number, y: number, text: string, tint: number): void {
		const at = this.worldToScreen(x, y, 50);
		const label = this.add.bitmapText(at.x, at.y, FONT_SMALL, text).setOrigin(0.5).setTint(tint);
		this.tweens.add({ targets: label, y: at.y - 40, alpha: 0, duration: 1000, ease: 'Quad.easeIn', onComplete: () => label.destroy() });
	}

	/**
	 * Handles a click: starts the game, builds a tower on the plot below the pointer or
	 * restarts after the game has ended.
	 */
	private click(): void {
		if (this.mode === 'title') {
			this.mode = 'play';
			this.diorama.view.setAlpha(1);
			this.title.setVisible(false);
			this.subtitle.setVisible(false);
			this.waveTimer.set(5);
			this.hud.showMessage('BUILD YOUR DEFENSE!', 3);
			return;
		}
		if (this.mode !== 'play') {
			this.scene.restart();
			return;
		}
		if (this.hovered < 0 || this.plots.get(this.hovered)) { return; }

		const spec = TOWERS[this.selected];
		if (this.gold < spec.cost) {
			this.hud.showMessage('NOT ENOUGH GOLD', 1.2);
			G.sfx('empty');
			return;
		}
		const width = MAP[0].length;
		const x = (this.hovered % width + 0.5) * TILESIZE, y = (Math.floor(this.hovered / width) + 0.5) * TILESIZE;
		this.gold -= spec.cost;
		this.plots.set(this.hovered, this.diorama.world.spawnEntity(Tower, x - 8, y - 8, { spec }));
		this.floatText(x, y, `-${spec.cost}`, 0xff8060);
		G.sfx('pickup');
	}

	/** Starts the next wave right away (key N), unless the current one is still appearing. */
	private callWave(): void {
		if (this.mode === 'play' && this.toSpawn === 0 && this.wave < WAVES) { this.waveTimer.set(0); }
	}

	/**
	 * Called by a wisp that is gone: pays the bounty, or takes a life if it got through.
	 *
	 * @param creep - The wisp.
	 * @param leaked - True if it reached the crystal.
	 */
	private creepGone(creep: Creep, leaked: boolean): void {
		if (this.mode !== 'play') { return; }
		const x = creep.pos.x + 10, y = creep.pos.y + 10;
		if (!leaked) {
			this.gold += creep.bounty;
			this.floatText(x, y, `+${creep.bounty}`, 0xffe060);
			G.sfx('pop');
			return;
		}
		this.lives--;
		this.floatText(x, y, '-1 ~', 0xff5060);
		this.hud.flash(0xff2020, 0.3, 0.35); // Screen flash of the engine HUD
		G.sfx('hurt');
		if (this.lives <= 0) { this.endGame(false); }
	}

	/**
	 * Ends the game and shows the end screen.
	 *
	 * @param won - True if all waves were beaten, false if the crystal is lost.
	 */
	private endGame(won: boolean): void {
		this.mode = won ? 'won' : 'lost';
		this.title.setText(won ? 'VICTORY!' : 'CRYSTAL LOST').setVisible(true);
		this.subtitle.setText(`${won ? 'THE CRYSTAL IS SAFE.' : `THE WISPS BROKE THROUGH IN WAVE ${this.wave}.`}\n\nCLICK OR PRESS R TO PLAY AGAIN`).setVisible(true);
		this.hud.showMessage(null);
		this.diorama.view.setAlpha(0.5);
		if (won) { this.diorama.world.flash(0x80ffff, 1, 1); }
		else {
			// The crystal bursts
			const end = WAYPOINTS[WAYPOINTS.length - 1];
			for (let i = 0; i < 30; i++) {
				this.diorama.world.spawnEntity(Spark, (end[0] + 0.5) * TILESIZE, (end[1] + 0.5) * TILESIZE, { z0: 30 });
			}
		}
		G.sfx(won ? 'pickup' : 'boom');
	}

	/**
	 * Finds the plot below the pointer, raises it a little and labels it.
	 */
	private updateHover(): void {
		const diorama = this.diorama, world = diorama.world;
		const width = MAP[0].length;
		const pointer = this.input.activePointer;

		// Picking: where does the ray through the pointer hit the plane of the plot tops?
		let plot = -1;
		if (this.mode === 'play' && diorama.screenToWorld(pointer.x, pointer.y, PLOT_HEIGHT, this.point)) {
			const tx = Math.floor(this.point.x / TILESIZE), ty = Math.floor(this.point.y / TILESIZE);
			if (tx >= 0 && tx < width && this.plots.has(ty * width + tx)) { plot = ty * width + tx; }
		}
		if (plot !== this.hovered) {
			// Runtime level editing: only the meshes around the changed tiles are rebuilt
			if (this.hovered >= 0) { world.setFloorHeight(this.hovered % width, Math.floor(this.hovered / width), PLOT_HEIGHT); }
			if (plot >= 0) { world.setFloorHeight(plot % width, Math.floor(plot / width), PLOT_HEIGHT + HOVER_LIFT); }
			this.hovered = plot;
		}

		this.tip.setVisible(plot >= 0);
		if (plot >= 0) {
			const tower = this.plots.get(plot);
			const spec = tower ? tower.spec : TOWERS[this.selected];
			const at = this.worldToScreen((plot % width + 0.5) * TILESIZE, (Math.floor(plot / width) + 0.5) * TILESIZE, 110);
			this.tip.setText(tower ? spec.name : `BUILD ${spec.name} ^${spec.cost}`).setPosition(at.x, at.y)
				.setTint(tower || this.gold >= spec.cost ? 0xffffff : 0xff6050);
		}
	}

	/**
	 * Runs the waves and updates the texts. The world and its entities were already
	 * updated by the plugin when this is called.
	 *
	 * @override
	 */
	override update(): void {
		const world = this.diorama.world, hud = this.hud;
		this.updateHover();

		hud.info = '';
		if (this.mode === 'play') {
			const alive = world.getEntitiesByType(Creep).length;
			if (this.toSpawn > 0) {
				if (this.spawnTimer.delta() >= 0) {
					const wave = this.wave;
					const start = WAYPOINTS[0];
					world.spawnEntity(Creep, start[0] * TILESIZE + 22, start[1] * TILESIZE + 22, {
						route: this.route, health: Math.round(20 * 1.44 ** (wave - 1)), speed: 48 + wave * 3,
						bounty: 4 + wave, tint: WAVE_TINTS[wave - 1], onGone: (creep: Creep, leaked: boolean) => this.creepGone(creep, leaked)
					});
					this.toSpawn--;
					this.spawnTimer.set(0.9);
					this.waveTimer.set(WAVE_PAUSE);
				}
				hud.info = `WISPS ${alive + this.toSpawn}`;
			}
			else if (this.wave < WAVES) {
				const left = -this.waveTimer.delta();
				if (left <= 0) {
					this.wave++;
					this.toSpawn = 5 + this.wave * 2;
					this.spawnTimer.set(0);
					hud.showBanner(`WAVE ${this.wave}`);
					G.sfx('door');
				}
				else { hud.info = `NEXT WAVE IN ${Math.ceil(left)}`; }
			}
			else if (alive === 0) { this.endGame(true); }
			else { hud.info = `WISPS ${alive}`; }
		}

		// The engine HUD draws these strings with its Font; ^ and ~ are the crystal and the heart
		hud.status = `^${this.gold}  ~${Math.max(this.lives, 0)}  WAVE ${this.wave}/${WAVES}`;
		this.shop.forEach((entry, i) => {
			entry.setTint(i === this.selected ? 0xffe060 : 0xffffff).setAlpha(this.gold >= TOWERS[i].cost ? 1 : 0.45);
		});
	}
}
