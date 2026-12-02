import { Font, Hud, HudTile, Quad, type DioramaPlugin } from 'phaser-diorama';
import { G } from './state';

/** The text alignments of `Font.draw()`, as short local names. */
const { LEFT, RIGHT, CENTER } = Font.ALIGN;

/**
 * @classdesc
 * The in-game HUD, drawn through the Diorama renderer on top of the 3D
 * world: weapon, crosshair, health, ammo, kills and the title screen text.
 *
 * It extends the plugin's `Hud` and is assigned to `world.hud`; the World then calls
 * `draw()` every frame after the world was drawn. This is the "engine HUD" way of the
 * plugin (everything in one render pass, which is what stereo rendering needs); the
 * minimap of the same game shows the other way, plain Phaser Game Objects on top of the
 * view. Plugin features shown: `Hud`, `HudTile`, `Quad`, `Font` and canvas fonts
 * (`diorama.createCanvasFont()`).
 *
 * All positions are in HUD pixels: the HUD has its own fixed size (`width` x `height`,
 * origin top left, y down) that is stretched over the view.
 */
export class GameHud extends Hud {
	/** The heart icon in front of the health number (frame 0 of the 'pickups' texture). */
	private readonly healthIcon: HudTile;
	/** The crystal icon in front of the ammo number (frame 1 of the 'pickups' texture). */
	private readonly ammoIcon: HudTile;
	/** The crosshair in the center of the HUD: a plain textured quad, 70% opaque. */
	private readonly crosshair: Quad;
	/** The large font of the title. */
	private readonly bigFont: Font;
	/**
	 * The name of the game on the title screen.
	 *
	 * @default 'WISP HUNT'
	 */
	title = 'WISP HUNT';
	/** The pieces of the help text at the bottom of the title screen. */
	help = ['WASD move', 'Mouse look', 'Click shoot', 'Space jump', '1-5 weapons'];
	/**
	 * An optional status line, drawn in the top left corner while the game is not on the
	 * title screen (e.g. the current objective). Nothing is drawn while it is empty.
	 *
	 * @default ''
	 */
	status = '';

	/**
	 * @param system - The Diorama plugin of the scene, after `setup()`.
	 * @param width - Width of the HUD coordinate space, in HUD pixels.
	 * @param height - Height of the HUD coordinate space, in HUD pixels.
	 */
	constructor(system: DioramaPlugin, width: number, height: number) {
		// The base class takes the font of the message (`showMessage()`) and the image of
		// the damage indicator. `createCanvasFont()` renders the glyphs of a CSS font into
		// a texture, so the HUD text can be drawn by the plugin's renderer.
		super(system, width, height, {
			font: system.createCanvasFont('hud', {
				fontFamily: 'monospace', fontStyle: 'bold', fontSize: 16, stroke: '#101018', strokeWidth: 2
			}),
			damageIndicatorImage: system.image('damage')
		});
		this.bigFont = system.createCanvasFont('hud-big', {
			fontFamily: 'monospace', fontStyle: 'bold', fontSize: 44, color: '#f0a0ff', stroke: '#200830', strokeWidth: 3
		});

		// Stretch the damage indicator over the whole HUD
		this.damageIndicator!.quad.setSize(width, height);

		// A HudTile shows one frame of an image, positioned by its top left corner.
		// `system.image(key)` wraps a Phaser texture for the plugin's renderer.
		const icons = system.image('pickups');
		this.healthIcon = new HudTile(icons, 0, 16, 16);
		this.healthIcon.setPosition(8, height - 24);
		this.ammoIcon = new HudTile(icons, 1, 16, 16);
		this.ammoIcon.setPosition(84, height - 24);

		// A bare Quad works as well; unlike a HudTile it is positioned by its center
		this.crosshair = new Quad(16, 16, system.image('crosshair'));
		this.crosshair.setPosition(width / 2, height / 2, 0);
		this.crosshair.setAlpha(0.7);
	}

	/**
	 * Joins `parts` into as few lines as fit into the HUD width.
	 *
	 * @param font - The font the text will be drawn with, to measure it.
	 * @param parts - The pieces of text; a line is only broken between two of them.
	 * @param separator - The text put between two parts on the same line.
	 *
	 * @returns The lines. Each is at most the HUD width minus 16 pixels wide, unless a
	 * single part is wider than that.
	 */
	private wrap(font: Font, parts: string[], separator: string): string[] {
		const lines: string[] = [];
		for (const part of parts) {
			// Append to the last line if it still fits, else start a new line
			const last = lines.length - 1;
			const joined = last >= 0 ? lines[last] + separator + part : part;
			if (last >= 0 && font.widthForString(joined) <= this.width - 16) { lines[last] = joined; }
			else { lines.push(part); }
		}
		return lines;
	}

	/**
	 * Shows the damage indicator and lets it fade out. The position is ignored: the
	 * indicator (red towards the edges of the screen) always covers the whole HUD.
	 *
	 * @override
	 *
	 * @param _x - Not used.
	 * @param _y - Not used.
	 * @param initialAlpha - Starting opacity and, as it decreases by 1 per second, also
	 * the duration in seconds. Default 1.
	 */
	override showDamageIndicator(_x: number, _y: number, initialAlpha = 1): void {
		// The indicator covers the whole screen in this game, so it is not moved
		super.showDamageIndicator(0, 0, initialAlpha);
		// The base class positions the tile by its original image size; put the
		// stretched quad back to the center of the HUD
		this.damageIndicator!.quad.setPosition(this.width / 2, this.height / 2, 0);
	}

	/**
	 * Draws the HUD: the title screen while `G.mode` is `title`, else the weapon and the
	 * crosshair (only while playing), health, ammo, the weapon name, the kill counter and
	 * the built-in elements of the base class. Called by the World once per frame (once
	 * per eye in stereo mode) after the world was drawn.
	 *
	 * @override
	 */
	override draw(): void {
		const renderer = this.system.renderer;
		const font = this.font!;
		// Switch the renderer to the 2D camera of the HUD; everything below is in HUD pixels
		this.prepare();

		if (G.mode === 'title') {
			this.bigFont.draw(this.title, this.width / 2, this.height / 4, CENTER);
			font.draw('Diorama for Phaser 4', this.width / 2, this.height / 4 + 56, CENTER);
			// Fonts differ in width between devices, so wrap the help text to whatever fits
			const lines = this.wrap(font, this.help, ' - ');
			// Bottom aligned: `font.height` is the line height
			const helpTop = this.height - 8 - lines.length * font.height;
			font.draw(lines.join('\n'), this.width / 2, helpTop, CENTER, 0.8);
			// Blink. This uses the real time, not the plugin's game clock.
			if (Math.sin(performance.now() / 250) > -0.3) {
				font.draw('Click to start', this.width / 2, Math.min(this.height * 0.62, helpTop - font.height - 8), CENTER);
			}
			return;
		}

		const player = G.player;
		if (player) {
			if (G.mode === 'playing') {
				// The weapon is a HudTile owned by the Weapon class; a bare Quad is
				// handed to the renderer directly
				player.weapon?.draw(renderer);
				renderer.pushQuad(this.crosshair);
			}

			this.healthIcon.draw(renderer);
			font.draw(Math.max(player.health, 0), 28, this.height - 27, LEFT);
			this.ammoIcon.draw(renderer);
			const weapon = player.weapon;
			if (weapon) {
				font.draw(weapon.usesAmmo ? weapon.ammo : '--', 104, this.height - 27, LEFT);
				font.draw(`${player.weaponIndex + 1} ${weapon.name}`, this.width - 8, this.height - 27, RIGHT, 0.85);
			}
		}
		font.draw('Wisps: ' + G.kills, this.width - 8, 6, RIGHT);
		if (this.status) { font.draw(this.status, 8, 6, LEFT, 0.85); }

		// The current message (showMessage()) and the damage indicator
		// (and the screen flash that the Player triggers with hud.flash())
		this.drawDefault();
	}
}
