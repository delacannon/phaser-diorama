import type { Font } from './Font.js';
import { HudTile } from './HudTile.js';
import { limit } from '../math/Utils.js';
import type { DioramaPlugin } from '../plugin/DioramaPlugin.js';
import { OrthoCamera } from '../renderer/OrthoCamera.js';
import { Quad } from '../renderer/Quad.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';
import { Timer } from '../time/Timer.js';

/**
 * @classdesc
 * A 2D overlay that is drawn on top of the 3D world, through the same
 * renderer. Subclass it, add your own HudTiles and text and override
 * `draw()`; call `prepare()` first and `drawDefault()` for the message,
 * the damage indicator and the screen fade.
 *
 * (In Phaser you can of course also put regular Game Objects on top of the
 * 3D view. Use this Hud if you want everything in one pass, or for stereo
 * rendering where the HUD has to float in 3D space.)
 *
 * Assign an instance to `world.hud`; the World then calls its `draw()` at
 * the end of every frame, after the world was drawn. HUD coordinates are
 * pixels of the HUD's own size, with the origin in the top left corner and
 * y pointing down; the HUD is stretched over the whole view.
 *
 * ```ts
 * class MyHud extends Hud {
 *     override draw(): void {
 *         this.prepare();
 *         this.font?.draw('Health: 100', 8, 8);
 *         this.drawDefault();
 *     }
 * }
 *
 * this.diorama.world.hud = new MyHud(this.diorama, 640, 480, { font: this.diorama.font('hud-font') });
 * ```
 *
 * @since 1.0.0
 */
export class Hud {
	/**
	 * Display times for `showMessage()`, in seconds: `DEFAULT` (2 seconds)
	 * and `PERMANENT` (-1), which keeps the message until it is replaced or
	 * hidden.
	 *
	 * @since 1.0.0
	 */
	static readonly TIME = { DEFAULT: 2, PERMANENT: -1 } as const;

	/**
	 * The 2D camera of the HUD. It spans `width` x `height` HUD pixels with
	 * the origin in the top left corner and is set by `prepare()`.
	 *
	 * @since 1.0.0
	 */
	readonly camera: OrthoCamera;

	/**
	 * The font the message is drawn with. No message is drawn while it is null.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	font: Font | null = null;

	/**
	 * The image of the damage indicator, or null if none was given to the
	 * constructor.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	damageIndicatorImage: DioramaImage | null = null;

	/**
	 * The tile that shows the whole damage indicator image, or null if no
	 * image was given to the constructor. It is drawn by `drawDefault()`
	 * while `damageTimer` is running.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	damageIndicator: HudTile | null = null;

	/**
	 * The timer of the damage indicator, started by `showDamageIndicator()`.
	 * The seconds it has left are used as the opacity of the indicator. It is
	 * null while the indicator is not shown.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	damageTimer: Timer | null = null;

	/**
	 * A quad that covers the whole HUD. It is drawn by `drawDefault()` for
	 * `flash()` and `fadeToWhite`, which both set its color and alpha.
	 *
	 * @since 1.0.0
	 */
	readonly fadeScreen: Quad;

	/**
	 * Fades the whole screen to white: 0 is no fade, 1 is completely white.
	 * Values above 1 are treated as 1. The fade is drawn by `drawDefault()`
	 * on top of everything else it draws, and stays until this is set back
	 * to 0.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	fadeToWhite = 0;

	/**
	 * The timer of the current `flash()`, or null if there is none.
	 *
	 * @default null
	 * @since 1.0.0
	 * @internal
	 */
	private flashTimer: Timer | null = null;

	/**
	 * The opacity (0..1) the current flash started with.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private flashAlpha = 0;

	/**
	 * The message that is currently shown, or null if there is none. Set it
	 * with `showMessage()`.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	message: string | null = null;

	/**
	 * The timer after which the message is hidden. It is null if there is no
	 * message or if the message is permanent.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	messageTimer: Timer | null = null;

	/**
	 * @param system - The DioramaPlugin whose renderer the HUD draws with.
	 * @param width - Width of the HUD coordinate space, in HUD pixels.
	 * @param height - Height of the HUD coordinate space, in HUD pixels.
	 * @param options - Optional. `font` is the font for the message; `damageIndicatorImage`
	 * is an image that is shown as a whole by `showDamageIndicator()`. Default `{}`.
	 */
	constructor(
		public readonly system: DioramaPlugin,
		public readonly width: number,
		public readonly height: number,
		options: { font?: Font; damageIndicatorImage?: DioramaImage } = {}
	) {
		this.camera = new OrthoCamera(width, height);
		this.font = options.font ?? null;

		this.fadeScreen = new Quad(width, height);
		this.fadeScreen.setPosition(width / 2, height / 2, 0);

		if (options.damageIndicatorImage) {
			const img = (this.damageIndicatorImage = options.damageIndicatorImage);
			this.damageIndicator = new HudTile(img, 0, img.width, img.height);
			this.damageIndicator.setPosition(0, 0);
		}
	}

	/**
	 * Shows a message, replacing the current one. It is drawn by
	 * `drawDefault()` with `font`, centered horizontally at a third of the
	 * height of the HUD, and hidden again after `time` seconds.
	 *
	 * @since 1.0.0
	 *
	 * @param text - The message. Pass null (or an empty string) to hide the current one.
	 * @param time - Optional. How long the message is shown, in seconds of the game clock;
	 * `Hud.TIME.PERMANENT` to keep it. Default `Hud.TIME.DEFAULT` (2).
	 */
	showMessage(text: string | null, time: number = Hud.TIME.DEFAULT): void {
		if (text) {
			this.messageTimer = time !== Hud.TIME.PERMANENT ? new Timer(time) : null;
			this.message = text;
		}
		else {
			this.messageTimer = null;
			this.message = null;
		}
	}

	/**
	 * Shows the damage indicator image at the given position and lets it
	 * fade out. The opacity decreases by 1 per second, so `initialAlpha` is
	 * both the opacity it starts with and the number of seconds until it is
	 * gone. Does nothing if the HUD has no damage indicator image.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Left edge of the indicator, in HUD pixels.
	 * @param y - Top edge of the indicator, in HUD pixels.
	 * @param initialAlpha - Optional. Starting opacity and duration in seconds; the opacity
	 * is clamped to 1 while more than a second is left. Default 1.
	 */
	showDamageIndicator(x: number, y: number, initialAlpha = 1): void {
		if (this.damageIndicator) {
			this.damageIndicator.setPosition(x, y);
			this.damageTimer = new Timer(initialAlpha);
		}
	}

	/**
	 * Flashes the whole screen in a color that fades out linearly over
	 * `duration` seconds. A new flash replaces the current one. The flash is
	 * drawn by `drawDefault()`.
	 *
	 * @since 1.0.0
	 *
	 * @param color - Optional. The color as 0xRRGGBB. Default 0xffffff.
	 * @param duration - Optional. Duration of the flash in seconds. Default 0.3.
	 * @param alpha - Optional. Opacity at the start of the flash, 0..1. Default 0.6.
	 */
	flash(color = 0xffffff, duration = 0.3, alpha = 0.6): void {
		this.fadeScreen.setColor({
			r: ((color >> 16) & 0xff) / 255, g: ((color >> 8) & 0xff) / 255, b: (color & 0xff) / 255
		});
		this.flashAlpha = alpha;
		this.flashTimer = new Timer(duration);
	}

	/**
	 * Sets the 2D camera of the HUD as the camera of the renderer, so that
	 * everything that is drawn afterwards uses HUD coordinates. Call it first
	 * in `draw()`.
	 *
	 * @since 1.0.0
	 */
	prepare(): void {
		this.system.renderer.setCamera(this.camera);
	}

	/**
	 * Draws the built-in elements of the HUD, in this order: the message, the
	 * damage indicator, the flash and the fade to white. It also hides the
	 * message once its time is up and ends the damage indicator and the flash
	 * when their timers have run out. Call it in `draw()` after `prepare()`,
	 * usually last so that the flash and the fade cover your own elements.
	 *
	 * @since 1.0.0
	 */
	drawDefault(): void {
		if (this.messageTimer && this.messageTimer.delta() > 0) {
			this.showMessage(null);
		}

		if (this.message && this.font) {
			this.font.draw(this.message, this.width / 2, this.height / 3, 2 /* CENTER */);
		}

		if (this.damageTimer && this.damageIndicator) {
			const delta = this.damageTimer.delta();
			if (delta < 0) {
				this.damageIndicator.setAlpha(-delta);
				this.damageIndicator.draw(this.system.renderer);
			}
			else {
				this.damageTimer = null;
			}
		}

		if (this.flashTimer) {
			const delta = this.flashTimer.delta();
			if (delta < 0) {
				this.fadeScreen.setAlpha(limit((-delta / this.flashTimer.target) * this.flashAlpha, 0, 1));
				this.system.renderer.pushQuad(this.fadeScreen);
			}
			else {
				this.flashTimer = null;
				this.fadeScreen.setColor({ r: 1, g: 1, b: 1 });
			}
		}

		if (this.fadeToWhite > 0) {
			this.fadeScreen.setColor({ r: 1, g: 1, b: 1 });
			this.fadeScreen.setAlpha(limit(this.fadeToWhite, 0, 1));
			this.system.renderer.pushQuad(this.fadeScreen);
		}
	}

	/**
	 * Draws the HUD. It is called by `World.draw()` once per frame (once per
	 * eye in stereo mode) after the world was drawn. The default
	 * implementation calls `prepare()` and `drawDefault()`; override it to
	 * draw your own elements.
	 *
	 * @since 1.0.0
	 */
	draw(): void {
		this.prepare();
		this.drawDefault();
	}
}
