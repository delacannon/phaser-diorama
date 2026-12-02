import type * as Phaser from 'phaser';
import type { DanmakuScene } from './DanmakuScene';
import { COLLECT_Y } from './effects';
import { CENTER_X, FIELD_H, HALF_W, PLANE } from './shared';

/** The text style shared by all HUD texts. */
const STYLE = { fontFamily: 'monospace', fontSize: '16px', color: '#eef4ff', stroke: '#06080f', strokeThickness: 4 };

/** The controls, shown on the title screen. */
const HELP = [
	'Arrows / WASD   move',
	'Z or Space      shoot (hold)',
	'Shift           focus: slow, narrow shot, shows your hitbox',
	'X               bomb: clears bullets around you',
	'R               restart',
	'',
	'Only the small dot in the middle of your glider can be hit.',
	'Bullets that pass close score as graze. Fly to the top of the',
	'field to collect all items at once.',
	'',
	'Press Z, Space or Enter to start'
].join('\n');

/**
 * @classdesc
 * The HUD of "Wisp Storm": ordinary Phaser Text and Graphics objects, which Phaser
 * draws on top of the 3D view of the plugin (`diorama.view` has a depth of -1000).
 * Score on the left, stock on the right, boss bar below the top center - the very
 * top center stays free for the demo switcher of the page.
 *
 * It also draws the edges of the playfield: the field is a rectangle in the 3D
 * world, so its corners are projected to the screen with `diorama.worldToScreen()`.
 */
export class Hud {
	/** Score, hi-score and graze counter, top left. */
	private readonly left: Phaser.GameObjects.Text;
	/** Lives, bombs and power, top right. */
	private readonly right: Phaser.GameObjects.Text;
	/** Name, phase and timer of the boss, above its bar. */
	private readonly bossText: Phaser.GameObjects.Text;
	/** The large text in the middle: announcements, game over, victory. */
	private readonly banner: Phaser.GameObjects.Text;
	/** Title and controls; visible on the title screen only. */
	private readonly title: Phaser.GameObjects.Text;
	/** The boss bar and the edges of the playfield, redrawn every frame. */
	private readonly gfx: Phaser.GameObjects.Graphics;
	/**
	 * Seconds until the banner is cleared; 0 or less = it stays.
	 *
	 * @default 0
	 */
	private bannerTime = 0;
	/** Scratch point for `worldToScreen()`. */
	private readonly a = { x: 0, y: 0 };
	/** Scratch point for `worldToScreen()`. */
	private readonly b = { x: 0, y: 0 };

	/**
	 * Creates the game objects of the HUD.
	 *
	 * @param scene - The scene to add them to.
	 */
	constructor(private readonly scene: DanmakuScene) {
		const w = scene.scale.width, h = scene.scale.height;
		this.gfx = scene.add.graphics();
		this.left = scene.add.text(12, 10, '', STYLE);
		this.right = scene.add.text(w - 12, 10, '', { ...STYLE, align: 'right' }).setOrigin(1, 0);
		this.bossText = scene.add.text(w / 2, 44, '', { ...STYLE, fontSize: '14px' }).setOrigin(0.5, 0);
		this.banner = scene.add.text(w / 2, h * 0.36, '', { ...STYLE, fontSize: '28px', align: 'center' }).setOrigin(0.5);
		this.title = scene.add.text(w / 2, h / 2 + 10, '', { ...STYLE, fontSize: '15px', align: 'left' }).setOrigin(0.5);
		this.title.setText(`W I S P   S T O R M\n\n${HELP}`);
	}

	/**
	 * Shows a text in the middle of the screen.
	 *
	 * @param text - The text; may have several lines.
	 * @param seconds - Optional. Time until it disappears. Default 0: it stays.
	 */
	announce(text: string, seconds = 0): void {
		this.banner.setText(text);
		this.bannerTime = seconds;
	}

	/**
	 * Updates all texts and redraws the graphics. Called once per frame.
	 *
	 * @param dt - Frame time in seconds.
	 */
	update(dt: number): void {
		const s = this.scene, g = this.gfx;
		if (this.bannerTime > 0 && (this.bannerTime -= dt) <= 0) { this.banner.setText(''); }
		this.title.setVisible(s.state === 'title');

		const pad = (n: number): string => String(n).padStart(8, '0');
		this.left.setText(`SCORE ${pad(s.score)}\nHI    ${pad(Math.max(s.hiScore, s.score))}\nGRAZE ${s.grazes}`);
		// Power: the shot level and the items collected towards the next one
		const power = s.shotLevel < 4 ? `${s.shotLevel}  (${s.power % 4}/4)` : 'MAX';
		this.right.setText(
			`LIVES ${'♥'.repeat(Math.max(s.lives, 0)) || '-'}\nBOMBS ${'●'.repeat(s.bombs) || '-'}\nPOWER ${power}` +
			(s.easy ? '\nEASY' : '')
		);

		g.clear();
		// The side edges of the field and the line above which items are collected:
		// world points at the height of the playfield, projected to the screen
		g.lineStyle(2, 0x9fd8ff, 0.3);
		for (const side of [-1, 1]) { this.line(side * HALF_W, 0, side * HALF_W, FIELD_H); }
		g.lineStyle(1, 0x9fd8ff, 0.18);
		this.line(-HALF_W, COLLECT_Y, HALF_W, COLLECT_Y);

		// The boss bar: 320 pixels wide, with one notch per phase that is still to come
		const boss = s.boss;
		if (boss && boss.mode !== 'arrive' && boss.mode !== 'leave') {
			const w = 320, x = (s.scale.width - w) / 2, phases = boss.def.phases.length;
			const fighting = boss.mode === 'fight';
			g.fillStyle(0x06080f, 0.7).fillRect(x - 2, 64, w + 4, 10);
			g.fillStyle(0xff5a6e).fillRect(x, 66, fighting ? (w * Math.max(boss.health, 0)) / boss.maxHealth : 0, 6);
			for (let i = boss.phase + 1; i < phases; i++) { g.fillStyle(0xffe07a).fillRect(x + w - (i - boss.phase) * 10, 76, 7, 4); }
			const phase = boss.def.phases[Math.min(boss.phase, phases - 1)];
			this.bossText.setText(`${boss.def.name} - ${phase.name}   ${fighting ? Math.ceil(boss.timeLeft) : ''}`);
		}
		else { this.bossText.setText(''); }
	}

	/**
	 * Draws a line between two points of the playfield with the current line style.
	 *
	 * @param x1 - Horizontal field position of the start, in pixels.
	 * @param y1 - Vertical field position of the start, in pixels.
	 * @param x2 - Horizontal field position of the end, in pixels.
	 * @param y2 - Vertical field position of the end, in pixels.
	 */
	private line(x1: number, y1: number, x2: number, y2: number): void {
		const s = this.scene, d = s.diorama;
		// worldToScreen() takes a map position and a height above the base floor
		const a = d.worldToScreen(CENTER_X + x1, s.fieldTop + y1, PLANE, this.a);
		const b = d.worldToScreen(CENTER_X + x2, s.fieldTop + y2, PLANE, this.b);
		if (a && b) { this.gfx.lineBetween(a.x, a.y, b.x, b.y); }
	}
}
