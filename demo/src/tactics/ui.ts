import type * as Phaser from 'phaser';
import { TEX } from './assets';
import type { Unit } from './rules';

/**
 * The 2D interface of "Wisp Tactics": plain Phaser Game Objects drawn over the 3D view
 * (which is an Image at the bottom of the display list): the unit panels, the turn
 * order, the command menu and the hint line.
 */

/** The font of all texts. */
export const FONT = 'Georgia, "Times New Roman", serif';
/** Colors of the two sides. */
export const TEAM_COLOR = { ally: 0x4aa8ff, foe: 0xff5a4a } as const;

/**
 * Adds a text with the outline used everywhere.
 *
 * @param scene - The scene.
 * @param x - Position.
 * @param y - Position.
 * @param text - The text.
 * @param size - Font size in pixels.
 * @param color - CSS color.
 *
 * @returns The text.
 */
export function label(scene: Phaser.Scene, x: number, y: number, text: string, size = 16, color = '#f4ecd8'): Phaser.GameObjects.Text {
	return scene.add.text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: '#14101e', strokeThickness: 4 });
}

/**
 * Draws a parchment colored panel with a dark rim, the frame of menus and panels.
 */
export function frame(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, alpha = 0.92): void {
	g.fillStyle(0x14101e, alpha * 0.9).fillRoundedRect(x - 2, y - 2, w + 4, h + 4, 8);
	g.fillStyle(0x2c2640, alpha).fillRoundedRect(x, y, w, h, 6);
	g.lineStyle(1, 0xc8b88a, 0.8).strokeRoundedRect(x + 3, y + 3, w - 6, h - 6, 4);
}

/**
 * Draws a bar with a label and the numbers.
 */
function bar(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, v: number, max: number, color: number): void {
	g.fillStyle(0x0a0810, 1).fillRect(x, y, w, 7);
	g.fillStyle(color, 1).fillRect(x + 1, y + 1, Math.max(0, (w - 2) * Math.min(1, v / max)), 5);
	g.fillStyle(0xffffff, 0.25).fillRect(x + 1, y + 1, Math.max(0, (w - 2) * Math.min(1, v / max)), 2);
}

/**
 * @classdesc
 * The panel with the details of one unit: portrait, name, job, HP, MP and CT bars and
 * the main stats.
 */
export class UnitPanel {
	/** Background and bars. */
	private readonly g: Phaser.GameObjects.Graphics;
	/** Portrait. */
	private readonly face: Phaser.GameObjects.Image;
	private readonly name: Phaser.GameObjects.Text;
	private readonly job: Phaser.GameObjects.Text;
	private readonly numbers: Phaser.GameObjects.Text[];
	private readonly stats: Phaser.GameObjects.Text;
	/** Everything, to show and hide at once. */
	private readonly all: Phaser.GameObjects.GameObject[];

	/**
	 * @param scene - The scene.
	 * @param x - Left edge.
	 * @param y - Top edge.
	 */
	constructor(scene: Phaser.Scene, private readonly x: number, private readonly y: number) {
		this.g = scene.add.graphics();
		this.face = scene.add.image(x + 38, y + 40, TEX.UNITS, 'face-knight').setScale(2.6);
		this.name = label(scene, x + 78, y + 8, '', 19);
		this.job = label(scene, x + 78, y + 32, '', 13, '#c8b88a');
		this.numbers = [0, 1, 2].map(i => label(scene, x + 172, y + 45 + i * 13, '', 11));
		this.stats = label(scene, x + 12, y + 98, '', 11, '#c8c0d8');
		this.all = [this.g, this.face, this.name, this.job, ...this.numbers, this.stats];
	}

	/**
	 * Shows a unit, or hides the panel.
	 *
	 * @param unit - The unit, or null to hide.
	 */
	show(unit: Unit | null): void {
		for (const o of this.all) { (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(!!unit); }
		if (!unit) { return; }
		const { x, y } = this, s = unit.spec;
		const g = this.g.clear();
		frame(g, x, y, 260, 120);
		g.fillStyle(unit.team === 'ally' ? 0x1c3a64 : 0x5a1e24, 1).fillRoundedRect(x + 8, y + 8, 60, 64, 4);
		g.lineStyle(2, unit.team === 'ally' ? 0x4aa8ff : 0xff5a4a, 1).strokeRoundedRect(x + 8, y + 8, 60, 64, 4);
		bar(g, x + 78, y + 50, 88, unit.hp, s.hp, 0x5ad05a);
		bar(g, x + 78, y + 63, 88, unit.mp, Math.max(1, s.mp), 0xd05a8a);
		bar(g, x + 78, y + 76, 88, Math.min(unit.ct, 100), 100, 0xe0b040);
		this.face.setFrame(`face-${unit.kind}`);
		this.name.setText(`${unit.id}  ${s.name}`);
		this.job.setText(`${s.job}  ·  ${unit.team === 'ally' ? 'Ally' : 'Enemy'}`);
		this.numbers[0].setText(`HP ${unit.hp}/${s.hp}`);
		this.numbers[1].setText(`MP ${unit.mp}/${s.mp}`);
		this.numbers[2].setText(`CT ${Math.min(100, Math.floor(unit.ct))}`);
		this.stats.setText(`ATK ${s.atk}  MAG ${s.mag}  DEF ${s.def}  SPD ${s.spd}  MOVE ${s.move}  JUMP ${s.jump / 16}`);
	}
}

/**
 * @classdesc
 * The turn order along the left edge: a portrait per coming turn, the next one at the
 * bottom (as the turn order of the genre usually reads), with the unit's number.
 */
export class Timeline {
	private readonly g: Phaser.GameObjects.Graphics;
	private readonly faces: Phaser.GameObjects.Image[] = [];
	private readonly numbers: Phaser.GameObjects.Text[] = [];

	/**
	 * @param scene - The scene.
	 * @param count - Number of entries.
	 */
	constructor(scene: Phaser.Scene, private readonly count: number) {
		this.g = scene.add.graphics();
		for (let i = 0; i < count; i++) {
			this.faces.push(scene.add.image(0, 0, TEX.UNITS, 'face-knight').setScale(1.3));
			this.numbers.push(label(scene, 0, 0, '', 14).setOrigin(1, 0.5));
		}
		label(scene, 12, 8, 'TURN ORDER', 11, '#c8b88a');
	}

	/**
	 * Shows the coming turns.
	 *
	 * @param order - Units in turn order; the first one acts now.
	 */
	show(order: Unit[]): void {
		const g = this.g.clear();
		for (let i = 0; i < this.count; i++) {
			const unit = order[i];
			const y = 360 - i * 36; // The current turn at the bottom
			this.faces[i].setVisible(!!unit);
			this.numbers[i].setVisible(!!unit);
			if (!unit) { continue; }
			const color = unit.team === 'ally' ? 0x1c3a64 : 0x5a1e24;
			g.fillStyle(0x14101e, 0.85).fillRoundedRect(28, y - 16, 40, 32, 4);
			g.fillStyle(color, 1).fillRoundedRect(30, y - 14, 36, 28, 3);
			if (i === 0) { g.lineStyle(2, 0xffd040, 1).strokeRoundedRect(28, y - 16, 40, 32, 4); }
			this.faces[i].setPosition(48, y).setFrame(`face-${unit.kind}`);
			this.numbers[i].setPosition(24, y).setText(String(unit.id))
				.setColor(unit.team === 'ally' ? '#9ad0ff' : '#ff9a8a');
		}
	}
}

/** An entry of the command menu. */
export interface MenuItem {
	text: string;
	/** Right aligned extra, e.g. the MP cost. */
	note?: string;
	disabled?: boolean;
	action: () => void;
}

/**
 * @classdesc
 * The command menu: a list with a highlighted entry, navigated by keys or clicked.
 */
export class Menu {
	private readonly g: Phaser.GameObjects.Graphics;
	private readonly title: Phaser.GameObjects.Text;
	private readonly rows: Phaser.GameObjects.Text[] = [];
	private readonly notes: Phaser.GameObjects.Text[] = [];
	private items: MenuItem[] = [];
	/** Index of the highlighted entry. */
	index = 0;
	/** True while shown. */
	open = false;

	/**
	 * @param scene - The scene.
	 * @param x - Left edge.
	 * @param y - Bottom edge.
	 */
	constructor(scene: Phaser.Scene, private readonly x: number, private readonly y: number) {
		this.g = scene.add.graphics();
		this.title = label(scene, 0, 0, '', 13, '#c8b88a');
		for (let i = 0; i < 6; i++) {
			const row = label(scene, 0, 0, '', 17).setInteractive({ useHandCursor: true });
			row.on('pointerover', () => { if (this.open && !this.items[i]?.disabled) { this.index = i; this.draw(); } });
			row.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => {
				e.stopPropagation();
				if (this.open) { this.index = i; this.confirm(); }
			});
			this.rows.push(row);
			this.notes.push(label(scene, 0, 0, '', 13, '#d8a0c0').setOrigin(1, 0));
		}
		this.hide();
	}

	/**
	 * Opens the menu.
	 *
	 * @param title - Shown above the entries.
	 * @param items - The entries.
	 * @param index - Optional. The entry highlighted first. Default: the first one that is enabled.
	 */
	show(title: string, items: MenuItem[], index = -1): void {
		this.items = items;
		this.open = true;
		this.title.setText(title);
		this.index = index >= 0 ? index : Math.max(0, items.findIndex(i => !i.disabled));
		this.draw();
	}

	/** Closes the menu. */
	hide(): void {
		this.open = false;
		this.g.clear();
		this.title.setVisible(false);
		this.rows.forEach(r => r.setVisible(false));
		this.notes.forEach(r => r.setVisible(false));
	}

	/** Moves the highlight, skipping disabled entries. */
	move(delta: number): void {
		if (!this.open || !this.items.length) { return; }
		for (let n = 0; n < this.items.length; n++) {
			this.index = (this.index + delta + this.items.length) % this.items.length;
			if (!this.items[this.index].disabled) { break; }
		}
		this.draw();
	}

	/** Runs the highlighted entry. */
	confirm(): void {
		const item = this.items[this.index];
		if (this.open && item && !item.disabled) { item.action(); }
	}

	/** Redraws the menu. */
	private draw(): void {
		const w = 210, rowH = 28, h = this.items.length * rowH + 36;
		const x = this.x, top = this.y - h;
		const g = this.g.clear();
		frame(g, x, top, w, h, 0.95);
		this.title.setVisible(true).setPosition(x + 14, top + 8);
		this.rows.forEach((row, i) => {
			const item = this.items[i];
			row.setVisible(!!item);
			this.notes[i].setVisible(!!item?.note);
			if (!item) { return; }
			const y = top + 30 + i * rowH;
			if (i === this.index) {
				g.fillStyle(0xf4ecd8, 0.16).fillRoundedRect(x + 8, y - 2, w - 16, rowH - 2, 4);
				g.fillStyle(0xffd040, 1).fillTriangle(x + 12, y + 5, x + 12, y + 17, x + 20, y + 11);
			}
			row.setPosition(x + 26, y).setText(item.text).setColor(item.disabled ? '#6a6478' : '#f4ecd8');
			this.notes[i].setPosition(x + w - 14, y + 3).setText(item.note ?? '');
		});
	}
}
