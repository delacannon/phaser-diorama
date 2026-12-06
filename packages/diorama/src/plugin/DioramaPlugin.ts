import * as Phaser from 'phaser';
import { VERSION } from '../const.js';
import { AnimationSheet, type SheetFrame } from '../animations/AnimationSheet.js';
import { View3D } from '../display/View3D.js';
import { type CanvasFontOptions, Font, type FontData } from '../hud/Font.js';
import { mat4Create, mat4Multiply } from '../math/Mat4.js';
import { toDeg, toRad } from '../math/Utils.js';
import { PerspectiveCamera } from '../renderer/PerspectiveCamera.js';
import { Renderer } from '../renderer/Renderer.js';
import { StereoSettings } from '../renderer/StereoSettings.js';
import { DioramaImage, type ImageSource } from '../renderer/DioramaImage.js';
import { Timer } from '../time/Timer.js';
import { type LevelData, World } from '../world/World.js';

/**
 * Shorthand for Phaser's WebGL renderer.
 *
 * @since 1.0.0
 * @internal
 */
type WebGLRenderer = Phaser.Renderer.WebGL.WebGLRenderer;

/**
 * The configuration of a 3D view, passed to `DioramaPlugin.setup()`. All
 * members are optional.
 *
 * @since 1.0.0
 */
export interface DioramaConfig {
	/** Logical width of the 3D view, in pixels of the Phaser game. Default: the game width. */
	width?: number;
	/** Logical height of the 3D view, in pixels of the Phaser game. Default: the game height. */
	height?: number;
	/**
	 * Render target pixels per logical pixel. Use values below 1 for a
	 * chunky retro look (and less fill rate), or window.devicePixelRatio for
	 * crisp rendering on high-dpi screens. Default: 1
	 */
	resolution?: number;
	/** Vertical field of view in degrees. Default: 75 */
	fov?: number;
	/** Distance of the near clipping plane from the camera, in world units. Default: 1 */
	near?: number;
	/** Distance of the far clipping plane from the camera, in world units. Default: 10000 */
	far?: number;
	/** Smooth (linear) instead of pixelated scaling of the view. Default: false */
	smooth?: boolean;
	/**
	 * Follow the game size when the Scale Manager resizes. Default: true, unless a
	 * `width` or `height` is given.
	 */
	autoResize?: boolean;
	/** Display list depth of the view. Default: -1000 */
	depth?: number;
	/**
	 * Capacity of the dynamic quad batch, in quads. The renderer is shared by all
	 * scenes of a game, so only the value of the first `setup()` call of the game
	 * is used. Default: 2048
	 */
	bufferSize?: number;
}

/**
 * State shared by all scenes of one game.
 *
 * @since 1.0.0
 * @internal
 */
interface Shared {
	/** The Diorama renderer, which draws with the WebGL context of the Phaser game. */
	renderer: Renderer;
	/** The images created by `DioramaPlugin.image()`, by Phaser texture key. */
	images: Map<string, DioramaImage>;
	/** The fonts created by `font()` and `createCanvasFont()`, by font key. */
	fonts: Map<string, Font>;
	/** Atlas sheets with all frames of a texture, by texture key; used for Phaser animations. */
	sheets: Map<string, AnimationSheet>;
	/** The plugins of all scenes that are currently set up. */
	plugins: Set<DioramaPlugin>;
	/** `game.loop.frame` of the last frame the clock was advanced in. */
	clockFrame: number;
	/**
	 * Seconds the clock advanced by in the current frame: the frame time, capped at
	 * `Timer.maxStep` and scaled by `Timer.timeScale` and the scene's `time.timeScale`.
	 */
	tick: number;
}

/**
 * A Phaser animation in the form entities use, as returned by `DioramaPlugin.animation()`.
 *
 * @since 1.0.0
 */
export interface PhaserAnimationData {
	/** An atlas sheet with all frames of the animation's texture. */
	sheet: AnimationSheet;
	/** Phaser frame name of each step of the animation. */
	frameNames: (string | number)[];
	/** Frame number on `sheet` of each step of the animation. */
	sequence: number[];
	/** Seconds per frame. */
	frameTime: number;
	/** True if the animation plays once and stops on its last frame (`repeat` is not -1). */
	stop: boolean;
}

/**
 * Advances the shared clock (`Timer.time`) once per frame and stores the tick.
 *
 * The clock is driven by the scenes that use the plugin (on their PRE_UPDATE event, so
 * that the whole frame of the scene sees the new tick), not by the game loop: it
 * stands still while such a scene is paused or asleep, and follows the scene's
 * `time.timeScale`. With several scenes (or games) only the first one to update in
 * a frame advances it.
 *
 * @since 1.0.0
 * @internal
 *
 * @param game - The Phaser game.
 * @param s - The shared state of the game.
 * @param delta - Frame time in milliseconds.
 * @param scale - Time scale of the scene.
 */
function advanceClock(game: Phaser.Game, s: Shared, delta: number, scale: number): void {
	const frame = game.loop.frame;
	if (s.clockFrame === frame) { return; }
	s.clockFrame = frame;
	clockOwner ??= game;
	s.tick = clockOwner === game
		? Timer.step(delta / 1000, scale)
		: Math.min(delta / 1000, Timer.maxStep) * Timer.timeScale * scale;
}

/**
 * The shared state of every Phaser game that has set up a 3D view. An entry is
 * created by the first `setup()` call of a game and removed when the game is
 * destroyed.
 *
 * @since 1.0.0
 * @internal
 */
const sharedByGame = new WeakMap<Phaser.Game, Shared>();

/**
 * Timers and animations use one global clock (`Timer.time`). With several
 * Phaser games on one page only the first one advances it, so that time
 * does not run twice as fast. This is the game that advances the clock, or
 * null if there is none; when it is destroyed the next game that steps takes
 * over.
 *
 * @since 1.0.0
 * @internal
 */
let clockOwner: Phaser.Game | null = null;

/**
 * Returns the shared state of a game and creates it on the first call: the
 * Diorama renderer on the WebGL context of the game and the empty image
 * and font caches. On creation it also subscribes to the game events that
 * advance the clock every step, restore the renderer after a lost WebGL
 * context, drop the cached image (and the fonts using it) of a removed Phaser
 * texture and discard the shared state when the game is destroyed.
 *
 * @since 1.0.0
 * @internal
 *
 * @listens Phaser.Core.Events#STEP
 * @listens Phaser.Renderer.Events#RESTORE_WEBGL
 * @listens Phaser.Textures.Events#REMOVE
 * @listens Phaser.Core.Events#DESTROY
 *
 * @param game - The Phaser game.
 * @param bufferSize - Optional. Capacity of the quad batch of the renderer, in quads.
 * Only used when the shared state is created. Default is the default of the Renderer
 * (2048).
 *
 * @returns The shared state of the game.
 *
 * @throws Error if the game does not use the WebGL renderer.
 */
function getShared(game: Phaser.Game, bufferSize?: number): Shared {
	let shared = sharedByGame.get(game);
	if (!shared) {
		const phaserRenderer = game.renderer as WebGLRenderer;
		if (!phaserRenderer || !phaserRenderer.gl) {
			throw new Error('Diorama needs the WebGL renderer (use type: Phaser.WEBGL)');
		}

		const s: Shared = {
			renderer: new Renderer(phaserRenderer, bufferSize),
			images: new Map(),
			fonts: new Map(),
			sheets: new Map(),
			plugins: new Set(),
			clockFrame: -1,
			tick: 0
		};
		shared = s;
		sharedByGame.set(game, s);

		// One clock for all timers and animations, advanced once per frame
		clockOwner ??= game;
		// The clock is advanced by the scenes (see onUpdate). Until one does, no time passes
		game.events.on(Phaser.Core.Events.STEP, () => {
			s.tick = 0;
		});
		// A scene that is still loading gets no update events, but may show a LoadingScreen
		game.events.on(Phaser.Core.Events.POST_STEP, (_time: number, delta: number) => {
			if (s.clockFrame === game.loop.frame) { return; }
			for (const plugin of s.plugins) {
				if (plugin.scene.sys.settings.status < Phaser.Scenes.RUNNING) {
					advanceClock(game, s, delta, plugin.scene.time.timeScale);
					break;
				}
			}
		});
		phaserRenderer.on(Phaser.Renderer.Events.RESTORE_WEBGL, () => {
			s.renderer.restore(phaserRenderer.gl);
		});

		// Removing (or replacing) a Phaser texture drops our copy of it, too
		game.textures.on(Phaser.Textures.Events.REMOVE, (key: string) => {
			s.sheets.delete(key);
			const image = s.images.get(key);
			if (!image) { return; }
			s.renderer.deleteTexture(image);
			image.destroy();
			s.images.delete(key);
			s.fonts.forEach((font, fontKey) => {
				if (font.image === image) { s.fonts.delete(fontKey); }
			});
		});

		game.events.once(Phaser.Core.Events.DESTROY, () => {
			sharedByGame.delete(game);
			if (clockOwner === game) { clockOwner = null; }
		});
	}
	return shared;
}

/**
 * @classdesc
 * Diorama for Phaser 4 (a port of the TwoPointFive engine) - a 3D viewport for tile based 2D game worlds.
 *
 * Install it as a Scene Plugin:
 *
 * ```ts
 * new Phaser.Game({
 *     type: Phaser.WEBGL,
 *     plugins: { scene: [DioramaPlugin.config()] }
 * });
 * ```
 *
 * which is short for
 * `{ key: 'Diorama', plugin: DioramaPlugin, mapping: 'diorama' }`,
 * and call `this.diorama.setup()` in every scene that wants a 3D view. This
 * plugin is the equivalent of the original's `ig.system` additions: it owns
 * the renderer, the camera, the view and the world.
 *
 * ```ts
 * class Level extends Phaser.Scene {
 *     declare diorama: DioramaPlugin;
 *
 *     preload(): void {
 *         this.load.image('tiles', 'tiles.png');
 *         this.load.tilemapTiledJSON('level1', 'level1.json');
 *     }
 *
 *     create(): void {
 *         this.diorama.setup({ fov: 75 });
 *         this.diorama.loadLevel(levelFromTilemap(this.make.tilemap({ key: 'level1' })));
 *         this.diorama.camera.setPosition(96, 96, 0);
 *     }
 * }
 * ```
 *
 * Every scene has its own plugin instance with its own camera, world and
 * view. The renderer, the images, the fonts and the clock are shared by all
 * scenes of a game. The Phaser game has to use the WebGL renderer.
 *
 * @since 1.0.0
 */
export class DioramaPlugin extends Phaser.Plugins.ScenePlugin {
	/**
	 * Version of the phaser-diorama package, as a semver string.
	 *
	 * @since 1.0.0
	 */
	static readonly VERSION = VERSION;

	/**
	 * The entry for the game config that installs the plugin:
	 *
	 * ```ts
	 * plugins: { scene: [DioramaPlugin.config()] }
	 * ```
	 *
	 * @since 1.0.0
	 *
	 * @param mapping - Optional. Name of the scene property the plugin is available as.
	 * Default `diorama`.
	 * @param key - Optional. The key the plugin is registered with in Phaser's Plugin
	 * Manager. Default `Diorama`.
	 *
	 * @returns The scene plugin entry: `{ key, plugin: DioramaPlugin, mapping }`.
	 */
	static config(mapping = 'diorama', key = 'Diorama'): {
		key: string; plugin: typeof DioramaPlugin; mapping: string;
	} {
		return { key, plugin: DioramaPlugin, mapping };
	}

	/**
	 * Tests for WebGL support without creating a game, by requesting a
	 * `webgl` (or `experimental-webgl`) context from a temporary canvas.
	 *
	 * @since 1.0.0
	 *
	 * @returns True if a WebGL context could be created; false if not, or if creating
	 * it threw an error (e.g. without a DOM).
	 */
	static hasWebGL(): boolean {
		try {
			const canvas = document.createElement('canvas');
			return !!(canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
		}
		catch {
			return false;
		}
	}

	/**
	 * The Scene this plugin instance belongs to. Redeclared as non-null; it
	 * is only unset once the plugin was destroyed.
	 *
	 * @since 1.0.0
	 */
	declare scene: Phaser.Scene;

	/**
	 * The Diorama renderer. It is shared by all scenes of the game and
	 * draws with the WebGL context of Phaser. Undefined before the first
	 * `setup()`.
	 *
	 * @since 1.0.0
	 */
	renderer!: Renderer;

	/**
	 * The 3D camera the world is drawn with. Created by `setup()`; undefined
	 * before the first `setup()`.
	 *
	 * @since 1.0.0
	 */
	camera!: PerspectiveCamera;

	/**
	 * The World of this scene: the level, its entities, the sky and the HUD.
	 * A new, empty World is created by every `setup()`; undefined before the
	 * first `setup()`.
	 *
	 * @since 1.0.0
	 */
	world!: World;

	/**
	 * The Game Object that displays the 3D view. It is created and added to
	 * the scene by `setup()`, with a scroll factor of 0, and destroyed when
	 * the scene shuts down. Undefined before the first `setup()`.
	 *
	 * @since 1.0.0
	 */
	view!: View3D;

	/**
	 * Vertical field of view in degrees. Call `resize()` after changing it.
	 * In stereo mode the field of view of the StereoSettings is used instead.
	 *
	 * @default 75
	 * @since 1.0.0
	 */
	fov = 75;

	/**
	 * Logical width of the view, in pixels of the Phaser game. Read only;
	 * change it with `resize()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	width = 0;

	/**
	 * Logical height of the view, in pixels of the Phaser game. Read only;
	 * change it with `resize()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	height = 0;

	/**
	 * Render target pixels per logical pixel of the view. Read only; change
	 * it with `resize()`.
	 *
	 * @default 1
	 * @since 1.0.0
	 */
	resolution = 1;

	/**
	 * Mouse movement since the last frame while the pointer is locked, in
	 * pixels: positive x is to the right, positive y is down. It is reset to
	 * 0 after every update of the scene, so read it in the scene's `update()`
	 * or in the update of an entity.
	 *
	 * @since 1.0.0
	 */
	readonly mouseDelta = { x: 0, y: 0 };

	/**
	 * If true the world is updated automatically before the scene's update().
	 * Set it to false to call `world.update()` yourself.
	 *
	 * @default true
	 * @since 1.0.0
	 */
	autoUpdate = true;

	/**
	 * Skips the automatic world update while true. The world is still drawn,
	 * and the clock (`tick`, timers and animations) keeps running. It is
	 * reset to false when the scene shuts down.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	paused = false;

	/**
	 * Replaces the default frame drawing (world + HUD), e.g. to show a
	 * LoadingScreen or a title screen. Set to null to draw the world again.
	 * The callback is called once per rendered frame (once per eye in stereo
	 * mode) and has to clear the view itself. It is reset to null when the
	 * scene shuts down.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	drawCallback: ((renderer: Renderer) => void) | null = null;

	/**
	 * The state shared by all scenes of the game, or null before the first
	 * `setup()`.
	 *
	 * @default null
	 * @since 1.0.0
	 * @internal
	 */
	private shared: Shared | null = null;

	/**
	 * Scratch matrix (projection * view) for `worldToScreen()`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly pickMatrix = mat4Create();

	/**
	 * True between `setup()` and the shutdown of the scene.
	 *
	 * @default false
	 * @since 1.0.0
	 * @internal
	 */
	private isSetup = false;

	/**
	 * Whether the view follows the game size when the Scale Manager resizes.
	 *
	 * @default false
	 * @since 1.0.0
	 * @internal
	 */
	private autoResize = false;

	/**
	 * The number of the game loop frame the 3D frame was last rendered in, or
	 * -1. It prevents rendering the frame more than once per game frame.
	 *
	 * @default -1
	 * @since 1.0.0
	 * @internal
	 */
	private lastRenderFrame = -1;

	/**
	 * The default draw callback: draws the world, including its sky and HUD.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param renderer - The renderer to draw with.
	 */
	private readonly drawWorld = (renderer: Renderer): void => this.world.draw(renderer);

	/**
	 * Seconds elapsed since the last frame, capped at `Timer.maxStep` and
	 * scaled by `Timer.timeScale` and the scene's `time.timeScale`. It is the same for all scenes of the game
	 * and 0 before the first `setup()`.
	 *
	 * @since 1.0.0
	 */
	get tick(): number {
		return this.shared ? this.shared.tick : 0;
	}

	/**
	 * Whether the game is currently in fullscreen mode, according to
	 * Phaser's Scale Manager.
	 *
	 * @since 1.0.0
	 */
	get isFullscreen(): boolean {
		return this.scene.scale.isFullscreen;
	}

	/**
	 * Whether the mouse pointer is currently locked to the game. False if
	 * the mouse input of the scene is not available.
	 *
	 * @since 1.0.0
	 */
	get hasMouseLock(): boolean {
		return !!this.scene.input.mouse?.locked;
	}

	/**
	 * Whether side by side stereo rendering is active, see `setStereoMode()`.
	 * The stereo mode belongs to the renderer and is therefore shared by all
	 * scenes of the game. False before the first `setup()`.
	 *
	 * @since 1.0.0
	 */
	get stereoMode(): boolean {
		return !!this.renderer?.stereo;
	}

	/**
	 * True between `setup()` and the shutdown of the scene.
	 *
	 * @since 1.0.0
	 */
	get isReady(): boolean {
		return this.isSetup;
	}

	/**
	 * Called by Phaser once, when the scene boots. Makes sure the plugin is
	 * destroyed together with its scene.
	 *
	 * @since 1.0.0
	 * @override
	 * @internal
	 *
	 * @listens Phaser.Scenes.Events#DESTROY
	 */
	override boot(): void {
		this.systems!.events.once(Phaser.Scenes.Events.DESTROY, this.destroy, this);
	}

	/**
	 * Called when the scene is destroyed. Tears down the view like a shutdown
	 * of the scene does and releases the references of the plugin to its
	 * scene. Does nothing if the plugin was destroyed already.
	 *
	 * @since 1.0.0
	 * @override
	 */
	override destroy(): void {
		if (!this.scene) { return; }
		this.shutdown();
		super.destroy();
	}

	/**
	 * Creates the renderer, camera, world and view for this scene. Call it
	 * in the scene's `create()` (or `preload()`); everything is torn down
	 * again when the scene shuts down. Safe to call more than once: later
	 * calls (and their config) are ignored until the scene has restarted.
	 *
	 * The view is added to the display list of the scene at the top left
	 * corner, with a scroll factor of 0. While the scene runs, the world is
	 * updated before every scene update (see `autoUpdate` and `paused`), the
	 * mouse movement is collected in `mouseDelta`, the view follows the game
	 * size (if `autoResize` is on) and the pointer lock is requested whenever
	 * the game enters fullscreen mode.
	 *
	 * @since 1.0.0
	 *
	 * @listens Phaser.Scenes.Events#UPDATE
	 * @listens Phaser.Scenes.Events#POST_UPDATE
	 * @listens Phaser.Scenes.Events#SHUTDOWN
	 * @listens Phaser.Input.Events#POINTER_MOVE
	 * @listens Phaser.Scale.Events#RESIZE
	 * @listens Phaser.Scale.Events#ENTER_FULLSCREEN
	 *
	 * @param config - Optional. Size, resolution, field of view and other settings of
	 * the view. Default `{}`.
	 *
	 * @returns This plugin instance.
	 *
	 * @throws Error if the game does not use the WebGL renderer.
	 */
	setup(config: DioramaConfig = {}): this {
		if (this.isSetup) { return this; }
		this.isSetup = true;
		this.lastRenderFrame = -1;

		const scene = this.scene;
		const shared = (this.shared = getShared(scene.game, config.bufferSize));
		this.renderer = shared.renderer;

		shared.plugins.add(this);

		this.fov = config.fov ?? 75;
		this.resolution = config.resolution ?? 1;
		this.autoResize = config.autoResize ?? (config.width === undefined && config.height === undefined);

		const width = config.width ?? scene.scale.width;
		const height = config.height ?? scene.scale.height;

		this.camera = new PerspectiveCamera(this.fov, width / height, config.near ?? 1, config.far ?? 10000);
		this.world = new World(this);
		this.view = new View3D(scene, this, config.smooth ?? false);
		this.view.setDepth(config.depth ?? -1000).setScrollFactor(0);
		scene.add.existing(this.view);
		this.resize(width, height);

		const events = scene.sys.events;
		events.on(Phaser.Scenes.Events.PRE_UPDATE, this.onPreUpdate, this);
		events.on(Phaser.Scenes.Events.UPDATE, this.onUpdate, this);
		events.on(Phaser.Scenes.Events.POST_UPDATE, this.onPostUpdate, this);
		events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this);
		scene.input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
		scene.scale.on(Phaser.Scale.Events.RESIZE, this.onScaleResize, this);
		scene.scale.on(Phaser.Scale.Events.ENTER_FULLSCREEN, this.requestMouseLock, this);
		return this;
	}

	/**
	 * Tears down what `setup()` created, when the scene shuts down or is
	 * destroyed: removes all event listeners, clears the level of the world,
	 * destroys the view and resets `drawCallback`, `paused` and `mouseDelta`.
	 * The shared renderer, images and fonts are kept. Does nothing if the
	 * plugin is not set up.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private shutdown(): void {
		if (!this.isSetup) { return; }
		this.isSetup = false;

		const scene = this.scene;
		const events = scene.sys.events;
		events.off(Phaser.Scenes.Events.PRE_UPDATE, this.onPreUpdate, this);
		events.off(Phaser.Scenes.Events.UPDATE, this.onUpdate, this);
		events.off(Phaser.Scenes.Events.POST_UPDATE, this.onPostUpdate, this);
		scene.input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
		scene.scale.off(Phaser.Scale.Events.RESIZE, this.onScaleResize, this);
		scene.scale.off(Phaser.Scale.Events.ENTER_FULLSCREEN, this.requestMouseLock, this);

		this.world.clearLevel();
		this.world.removeAllListeners();
		this.view.destroy();
		this.shared?.plugins.delete(this);
		this.drawCallback = null;
		this.paused = false;
		this.mouseDelta.x = this.mouseDelta.y = 0;
	}

	/**
	 * Resolves an atlas sheet (`AnimationSheet.atlas()`): looks up its frames in the
	 * Phaser texture and stores their rectangles and trim offsets on the sheet. Entities
	 * call this for their `animSheet` on first use.
	 *
	 * @since 1.0.0
	 *
	 * @param sheet - The atlas sheet to resolve.
	 *
	 * @returns The sheet.
	 *
	 * @throws If the texture or one of the frames does not exist, or a frame is rotated.
	 */
	resolveSheet(sheet: AnimationSheet): AnimationSheet {
		sheet.image ??= this.image(sheet.key);
		const texture = this.scene.textures.get(sheet.key);
		const names = sheet.frameNames ?? texture.getFrameNames();
		if (!names.length) {
			throw new Error(`Diorama: texture "${sheet.key}" has no frames for an atlas sheet`);
		}

		const frames: SheetFrame[] = [];
		let width = 0, height = 0;
		for (const name of names) {
			if (!texture.has(String(name))) {
				throw new Error(`Diorama: texture "${sheet.key}" has no frame "${name}"`);
			}
			const f = texture.get(name);
			if (f.rotated) {
				throw new Error(`Diorama: frame "${name}" of "${sheet.key}" is rotated; export the atlas without rotation`);
			}
			if (f.sourceIndex !== 0) {
				throw new Error(`Diorama: frame "${name}" of "${sheet.key}" is not on the first image of the atlas`);
			}
			if (!frames.length) { width = f.realWidth; height = f.realHeight; }
			frames.push({
				x: f.cutX, y: f.cutY, width: f.cutWidth, height: f.cutHeight, realHeight: f.realHeight,
				offsetX: f.x + f.cutWidth / 2 - f.realWidth / 2,
				offsetY: f.y + f.cutHeight / 2 - f.realHeight / 2
			});
		}
		sheet.setFrames(names, frames, width, height);
		return sheet;
	}

	/**
	 * Returns an atlas sheet with all frames of a Phaser texture. The sheet is cached per
	 * game and dropped when the texture is removed.
	 *
	 * @since 1.0.0
	 *
	 * @param key - Phaser texture key.
	 *
	 * @returns The resolved sheet.
	 */
	sheet(key: string): AnimationSheet {
		const sheets = this.requireShared().sheets;
		let sheet = sheets.get(key);
		if (!sheet) {
			sheet = this.resolveSheet(AnimationSheet.atlas(key));
			sheets.set(key, sheet);
		}
		return sheet;
	}

	/**
	 * Converts an animation of Phaser's Animation Manager into the form entities use.
	 * `Entity.addAnimFromPhaser()` is the usual way to call this.
	 *
	 * @since 1.0.0
	 *
	 * @param key - Key of the Phaser animation (`this.anims.create({ key, ... })`).
	 *
	 * @returns The sheet, frame sequence and timing of the animation.
	 *
	 * @throws If the animation does not exist, has no frames or uses several textures.
	 */
	animation(key: string): PhaserAnimationData {
		const anim = this.scene.anims.get(key) as Phaser.Animations.Animation | undefined;
		if (!anim || !anim.frames.length) {
			throw new Error(`Diorama: Phaser animation "${key}" does not exist (create it with this.anims.create())`);
		}
		const textureKey = anim.frames[0].textureKey;
		const sheet = this.sheet(textureKey);

		const frameNames: (string | number)[] = [];
		for (const frame of anim.frames) {
			if (frame.textureKey !== textureKey) {
				throw new Error(`Diorama: Phaser animation "${key}" uses more than one texture`);
			}
			frameNames.push(frame.textureFrame);
		}
		if (anim.yoyo && frameNames.length > 2) {
			// Forth and back, without repeating the first and the last frame
			frameNames.push(...frameNames.slice(1, -1).reverse());
		}
		return {
			sheet,
			frameNames,
			sequence: frameNames.map(n => sheet.frameIndex(n)),
			frameTime: anim.msPerFrame / 1000,
			stop: anim.repeat !== -1
		};
	}

	/**
	 * Returns the shared state of the game for methods that need `setup()`
	 * to have been called.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @returns The shared state of the game.
	 *
	 * @throws Error if the plugin is not set up in this scene.
	 */
	private requireShared(): Shared {
		if (!this.shared || !this.isSetup) {
			throw new Error('Diorama: call this.diorama.setup() in the scene first');
		}
		return this.shared;
	}

	/**
	 * Handles the PRE_UPDATE event of the scene: advances the shared clock, so that
	 * `tick` is current for everything the scene does in this frame.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param _time - Unused.
	 * @param delta - Frame time in milliseconds.
	 */
	private onPreUpdate(_time: number, delta: number): void {
		const scene = this.scene;
		advanceClock(scene.game, this.shared!, delta, scene.time.timeScale);
	}

	/**
	 * Updates the world, unless `autoUpdate` is off or the plugin is `paused`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private onUpdate(): void {
		if (this.autoUpdate && !this.paused) {
			this.world.update();
		}
	}

	/**
	 * Handles the POST_UPDATE event of the scene: resets `mouseDelta` to 0.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private onPostUpdate(): void {
		this.mouseDelta.x = 0;
		this.mouseDelta.y = 0;
	}

	/**
	 * Handles the POINTER_MOVE event of the scene's input: adds the movement
	 * of the pointer to `mouseDelta` while the pointer is locked.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param pointer - The pointer that moved.
	 */
	private onPointerMove(pointer: Phaser.Input.Pointer): void {
		if (this.hasMouseLock) {
			this.mouseDelta.x += pointer.movementX;
			this.mouseDelta.y += pointer.movementY;
		}
	}

	/**
	 * Handles the RESIZE event of the Scale Manager: resizes the view to the
	 * new game size if `autoResize` is on.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param gameSize - The new size of the game.
	 */
	private onScaleResize(gameSize: Phaser.Structs.Size): void {
		if (this.autoResize) {
			this.resize(gameSize.width, gameSize.height);
		}
	}

	/**
	 * Resizes the view (logical size) and its render target, and updates the
	 * projection of the camera with the current `fov` and the new aspect
	 * ratio. The render target gets `width * resolution` by
	 * `height * resolution` pixels and is only recreated if that size has
	 * changed. Only available after `setup()`.
	 *
	 * @since 1.0.0
	 *
	 * @param width - Logical width of the view, in pixels of the Phaser game.
	 * @param height - Logical height of the view, in pixels of the Phaser game.
	 * @param resolution - Optional. Render target pixels per logical pixel. Default is
	 * the current `resolution`.
	 */
	resize(width: number, height: number, resolution = this.resolution): void {
		this.width = width;
		this.height = height;
		this.resolution = resolution;
		this.view.setTargetSize(width * resolution, height * resolution);
		this.view.setDisplaySize(width, height);
		this.camera.setProjection(this.fov, width / height);
	}

	/**
	 * Calculates the horizontal field of view from the vertical `fov` and the
	 * aspect ratio of the camera. In stereo mode it is the `viewportFov` of
	 * the StereoSettings (the field of view of one eye) instead.
	 *
	 * @since 1.0.0
	 *
	 * @returns The horizontal field of view in degrees.
	 */
	horizontalFov(): number {
		// The renderer overrides the fov for stereo rendering
		const stereo = this.renderer.stereo;
		if (stereo) {
			return toDeg(stereo.viewportFov);
		}
		return toDeg(2 * Math.atan(Math.tan(toRad(this.fov) / 2) * this.camera.aspect));
	}

	/**
	 * Calculates the field of view that is used for sector culling. It is the
	 * horizontal field of view, widened by twice the sum of the absolute
	 * pitch and roll of the camera, because a tilted view sees more of the
	 * map to its sides.
	 *
	 * @since 1.0.0
	 *
	 * @returns The field of view for culling, in radians.
	 */
	cullFov(): number {
		const rot = this.camera.rotation;
		const tilt = Math.abs(rot[0]) + Math.abs(rot[2]);
		return toRad(this.horizontalFov()) + tilt * 2;
	}

	/**
	 * The inverse of `screenToWorld()`: finds where a point of the world is shown in the
	 * view, e.g. to place a Phaser Game Object (a label, a health bar, floating text)
	 * over an entity. Stereo rendering is not taken into account.
	 *
	 * ```ts
	 * const p = this.diorama.worldToScreen(enemy.pos.x + 8, enemy.pos.y + 8, enemy.pos.z + 40);
	 * label.setVisible(!!p);
	 * if (p) { label.setPosition(p.x, p.y); }
	 * ```
	 *
	 * @since 1.0.0
	 *
	 * @param x - Map x of the point, in pixels.
	 * @param y - Map y of the point, in pixels.
	 * @param height - Height of the point above the base floor, in world units. Default 0.
	 * @param out - Optional. Object to store the result in.
	 *
	 * @returns The position inside the view, in logical pixels from its top left corner
	 * (it may lie outside of the view), or null if the point is behind the camera.
	 */
	worldToScreen(x: number, y: number, height = 0, out = { x: 0, y: 0 }): { x: number; y: number } | null {
		const camera = this.camera;
		const m = mat4Multiply(this.pickMatrix, camera.projection(), camera.view());
		const gy = height - this.world.tilesize / 2;
		const w = m[3] * x + m[7] * gy + m[11] * y + m[15];
		if (w <= 0.0001) { return null; }
		out.x = ((m[0] * x + m[4] * gy + m[8] * y + m[12]) / w * 0.5 + 0.5) * this.width;
		out.y = (0.5 - (m[1] * x + m[5] * gy + m[9] * y + m[13]) / w * 0.5) * this.height;
		return out;
	}

	/**
	 * Picking: finds the point on the map that is shown at a position of the
	 * view (e.g. the mouse pointer), at the given height above the base
	 * floor. Returns null if the view ray never gets there.
	 *
	 * The ray is calculated from the position, rotation, field of view and
	 * aspect ratio of the camera and the logical size of the view. Walls and
	 * the height map of the level are not taken into account, and neither is
	 * stereo mode.
	 *
	 * ```ts
	 * const pointer = this.input.activePointer;
	 * const hit = this.diorama.screenToWorld(pointer.x, pointer.y);
	 * ```
	 *
	 * @since 1.0.0
	 *
	 * @param viewX - Horizontal position inside the view, in logical pixels from its top
	 * left corner.
	 * @param viewY - Vertical position inside the view, in logical pixels from its top
	 * left corner.
	 * @param height - Optional. Height of the horizontal plane to hit, in world units
	 * above the base floor. Default 0.
	 * @param out - Optional. The object the result is written to. Default is a new
	 * object.
	 *
	 * @returns `out` with the map position (x/y in pixels on the 2D map) of the hit, or
	 * null if the ray is parallel to the plane or points away from it. `out` is not
	 * modified in that case.
	 */
	screenToWorld(viewX: number, viewY: number, height = 0, out = { x: 0, y: 0 }): { x: number; y: number } | null {
		const camera = this.camera;
		const tan = Math.tan(toRad(camera.fov) / 2);

		// The ray in camera space (looking down -z)...
		let dx = ((viewX / this.width) * 2 - 1) * tan * camera.aspect;
		let dy = (1 - (viewY / this.height) * 2) * tan;
		let dz = -1;

		// ...rotated into the world: roll, then pitch, then yaw
		const [pitch, yaw, roll] = camera.rotation;
		let s = Math.sin(roll), c = Math.cos(roll);
		[dx, dy] = [dx * c - dy * s, dx * s + dy * c];
		s = Math.sin(pitch); c = Math.cos(pitch);
		[dy, dz] = [dy * c - dz * s, dy * s + dz * c];
		s = Math.sin(yaw); c = Math.cos(yaw);
		[dx, dz] = [dx * c + dz * s, -dx * s + dz * c];

		// Intersect with the horizontal plane at `height` (GL y = height - tilesize / 2)
		const planeY = height - this.world.tilesize / 2;
		const t = (planeY - camera.position[1]) / dy;
		if (!isFinite(t) || t <= 0) { return null; }
		out.x = camera.position[0] + dx * t;
		out.y = camera.position[2] + dz * t;
		return out;
	}

	/**
	 * Switches side by side stereo rendering on or off. Pass your own
	 * StereoSettings to configure eye separation, fov and head tracking.
	 * The stereo mode is a setting of the renderer and therefore applies to
	 * all scenes of the game. Only available after `setup()`.
	 *
	 * @since 1.0.0
	 *
	 * @param on - True to switch stereo rendering on, false to switch it off.
	 * @param settings - Optional. The settings to use when switching on. Default is the
	 * settings that are already active, or else new StereoSettings.
	 *
	 * @returns The active StereoSettings, or null if stereo rendering was switched off.
	 */
	setStereoMode(on: boolean, settings?: StereoSettings): StereoSettings | null {
		const stereo = on ? settings ?? this.renderer.stereo ?? new StereoSettings() : null;
		this.renderer.setStereo(stereo);
		return stereo;
	}

	/**
	 * Asks Phaser's Scale Manager to enter fullscreen mode, unless the game
	 * is in fullscreen mode already. Browsers only allow this in response to
	 * a user gesture, such as a click or a key press. Once fullscreen mode is
	 * entered the pointer lock is requested, too.
	 *
	 * @since 1.0.0
	 *
	 * @fires Phaser.Scale.Events#ENTER_FULLSCREEN
	 */
	requestFullscreen(): void {
		if (!this.scene.scale.isFullscreen) {
			this.scene.scale.startFullscreen();
		}
	}

	/**
	 * Asks the browser to lock the mouse pointer to the game, so that mouse
	 * movement is reported in `mouseDelta`. Browsers only allow this in
	 * response to a user gesture. Does nothing if the mouse input of the
	 * scene is not available. It is also called automatically when the game
	 * enters fullscreen mode.
	 *
	 * @since 1.0.0
	 */
	requestMouseLock(): void {
		this.scene.input.mouse?.requestPointerLock();
	}

	/**
	 * Returns the diorama image for a Phaser texture key. Images are cached per
	 * game and dropped when the Phaser texture is removed. After drawing
	 * into a canvas texture call `diorama.image(key).refresh()`.
	 *
	 * The image is created from the source image of the whole texture; the
	 * frames of the Phaser texture are not used.
	 *
	 * @since 1.0.0
	 *
	 * @param key - The key of a loaded Phaser texture.
	 *
	 * @returns The image for the texture; the same object for every call with this key.
	 *
	 * @throws Error if `setup()` was not called in this scene, or if there is no texture
	 * with this key.
	 */
	image(key: string): DioramaImage {
		const images = this.requireShared().images;
		let image = images.get(key);
		if (!image) {
			const textures = this.scene.textures;
			if (!textures.exists(key)) {
				throw new Error(`Diorama: texture "${key}" is not loaded`);
			}
			const texture = textures.get(key);
			const source = texture.getSourceImage() as Partial<ImageSource> | null;
			if (!source || typeof source.width !== 'number' || !('nodeName' in source || 'close' in source)) {
				throw new Error(`Diorama: texture "${key}" has no image or canvas to read (compressed and GL-only textures are not supported)`);
			}
			image = new DioramaImage(key, texture);
			images.set(key, image);
		}
		return image;
	}

	/**
	 * Drops a cached image and frees its GL texture, e.g. after removing the
	 * Phaser texture. The font that is cached under the same key, if any, is
	 * dropped as well. Objects that still use the image keep working: its
	 * texture is uploaded again when it is drawn the next time. Does nothing
	 * for unknown keys.
	 *
	 * @since 1.0.0
	 *
	 * @param key - The Phaser texture key the image was requested with.
	 */
	releaseImage(key: string): void {
		const shared = this.shared;
		if (!shared) { return; }
		const image = shared.images.get(key);
		if (image) {
			this.renderer.deleteTexture(image);
			image.destroy();
			shared.images.delete(key);
		}
		// Fonts drawn from that image, and a canvas font created under this key
		shared.fonts.forEach((font, fontKey) => {
			if (font.image === image || fontKey === key) {
				this.renderer.deleteTexture(font.image);
				font.image.destroy();
				shared.fonts.delete(fontKey);
			}
		});
	}

	/**
	 * Returns a HUD font for a bitmap font loaded with Phaser
	 * (`this.load.bitmapFont()`), or a font that was created with
	 * `createCanvasFont()` under this key. Fonts are cached per game.
	 *
	 * @since 1.0.0
	 *
	 * @param key - The key of the bitmap font in Phaser's cache, or of a canvas font.
	 *
	 * @returns The font; the same object for every call with this key.
	 *
	 * @throws Error if `setup()` was not called in this scene, or if there is neither a
	 * cached font nor a loaded bitmap font with this key.
	 */
	font(key: string): Font {
		const fonts = this.requireShared().fonts;
		let font = fonts.get(key);
		if (!font) {
			const entry = this.scene.cache.bitmapFont.get(key) as { data: FontData; texture: string } | undefined;
			if (!entry) {
				throw new Error(`Diorama: bitmap font "${key}" is not loaded`);
			}
			font = new Font(this.renderer, this.image(entry.texture), entry.data);
			fonts.set(key, font);
		}
		return font;
	}

	/**
	 * Creates a HUD font from a web/system font; later available through
	 * `font(key)`. The glyphs are rendered into a canvas with
	 * `Font.fromCanvas()`. A font that is already cached under this key is
	 * replaced.
	 *
	 * ```ts
	 * const font = this.diorama.createCanvasFont('hud', { fontFamily: 'Arial', fontSize: 16 });
	 * ```
	 *
	 * @since 1.0.0
	 *
	 * @param key - The key of the font, also used as the key of its image.
	 * @param options - Optional. Font family, size, colors and characters. See
	 * CanvasFontOptions for the defaults.
	 *
	 * @returns The new font.
	 *
	 * @throws Error if `setup()` was not called in this scene.
	 */
	createCanvasFont(key: string, options?: CanvasFontOptions): Font {
		const fonts = this.requireShared().fonts;
		// The glyph atlas becomes a canvas texture of the game, under the same key
		const old = fonts.get(key);
		if (old) { this.releaseImage(key); }
		const font = Font.fromCanvas(this.renderer, this.scene.textures, key, options);
		this.requireShared().images.set(key, font.image);
		fonts.set(key, font);
		return font;
	}

	/**
	 * Loads a level into the world, replacing the current one. Shortcut for
	 * `world.loadLevel()`. Only available after `setup()`.
	 *
	 * @since 1.0.0
	 *
	 * @param data - The level data, e.g. from `levelFromTilemap()` or a Weltmeister level.
	 */
	loadLevel(data: LevelData): void {
		this.world.loadLevel(data);
	}

	/**
	 * Renders the 3D frame into the view's framebuffer. Called by the View3D
	 * while Phaser renders the display list.
	 *
	 * The frame is rendered at most once per game frame, even if the view is
	 * drawn by several Phaser cameras. Phaser's batch is flushed and its GL
	 * state is handed over before the frame is drawn through `drawCallback`
	 * (or the world, if there is none), and restored afterwards. Does nothing
	 * if the view has no framebuffer.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param phaserRenderer - The Phaser WebGL renderer.
	 * @param drawingContext - The drawing context Phaser is currently rendering with.
	 */
	renderFrame(phaserRenderer: WebGLRenderer, drawingContext: Phaser.Renderer.WebGL.DrawingContext): void {
		const framebuffer = this.view.framebuffer;
		const frame = this.scene.game.loop.frame;
		if (!framebuffer || frame === this.lastRenderFrame) {
			return; // Already rendered this frame (e.g. for another camera)
		}
		this.lastRenderFrame = frame;

		// Phaser flushes its batch and hands over a clean GL state...
		const nodes = phaserRenderer.renderNodes;
		nodes.getNode('YieldContext')!.run(drawingContext);

		const renderer = this.renderer;
		renderer.begin(framebuffer.webGLFramebuffer, this.view.targetWidth, this.view.targetHeight);
		renderer.render(this.drawCallback ?? this.drawWorld);
		renderer.end();

		// ...and restores all of its own state afterwards.
		nodes.getNode('RebindContext')!.run(drawingContext);
	}
}
