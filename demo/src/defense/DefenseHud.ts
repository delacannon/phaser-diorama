import { type DioramaPlugin, Font, Hud, Timer } from 'phaser-diorama';
import { FONT_BIG, FONT_SMALL } from './assets';

/**
 * @classdesc
 * The engine HUD of the tower defense: the status line, the wave banner and the
 * messages. It is drawn by the plugin's own renderer in the same pass as the 3D world
 * (the World calls `draw()` at the end of every frame once it is assigned to
 * `world.hud`), with two Phaser bitmap fonts wrapped by `diorama.font(key)`.
 */
export class DefenseHud extends Hud {
	/** Text of the status line in the top left corner; set by the scene. */
	status = '';
	/** Text in the top right corner, e.g. the countdown to the next wave; set by the scene. */
	info = '';

	/** The big font of the banner. The small one is `font`, which also draws the messages. */
	private readonly bigFont: Font;
	/** Text of the banner, see `showBanner()`. */
	private banner = '';
	/** Runs while the banner is shown. */
	private readonly bannerTimer = new Timer();

	/**
	 * @param system - The plugin of the scene, `this.diorama`.
	 * @param width - Width of the HUD coordinate space; the view size gives 1:1 font pixels.
	 * @param height - Height of the HUD coordinate space.
	 */
	constructor(system: DioramaPlugin, width: number, height: number) {
		super(system, width, height);
		// diorama.font() looks the key up in Phaser's bitmap font cache. `font` is the
		// font of the Hud base class: showMessage() texts are drawn with it.
		this.font = system.font(FONT_SMALL);
		this.bigFont = system.font(FONT_BIG);
	}

	/**
	 * Shows a line of big text in the upper part of the view; it fades out by itself.
	 *
	 * @param text - The text.
	 * @param seconds - Optional. How long it stays, in seconds. Default 2.5.
	 */
	showBanner(text: string, seconds = 2.5): void {
		this.banner = text;
		this.bannerTimer.set(seconds);
	}

	/**
	 * Draws the status line, the info text, the banner and, through `drawDefault()`, the
	 * current message of `showMessage()`.
	 *
	 * @override
	 */
	override draw(): void {
		const font = this.font!;
		this.prepare(); // Switch the renderer to HUD coordinates
		font.draw(this.status, 12, 8);
		font.draw(this.info, this.width - 12, 8, Font.ALIGN.RIGHT);

		const left = -this.bannerTimer.delta(); // Seconds until the banner is gone
		if (left > 0) {
			this.bigFont.draw(this.banner, this.width / 2, this.height * 0.16, Font.ALIGN.CENTER, Math.min(1, left * 2));
		}
		this.drawDefault();
	}
}
