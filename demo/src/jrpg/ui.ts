import type * as Phaser from 'phaser';

/** What a key press means to the UI; the scene translates key codes into these. */
export type Action = 'up' | 'down' | 'left' | 'right' | 'ok' | 'cancel';
/** The typeface of all text of the game. */
export const FONT = 'Georgia, "Times New Roman", serif';
/** The colors of the window style: night blue glass in a cream frame with an amber inlay. */
export const INK = { fill: 0x121c36, frame: 0xf2e6c0, inlay: 0xd99a3a, text: '#f6f0dc', dim: '#8e93ab', gold: '#ffd35a', hp: 0x6fd86a, mp: 0x5ab4ff };
/** Height of a row of a list menu, in pixels. */
const ROW = 27;
/** Letters the dialog box types per second. */
const TYPE_SPEED = 48;

/** One row of a list menu. */
export interface MenuItem {
	/** The text of the row. */
	label: string;
	/** Text at the right edge of the row: a price, a count, a cost. */
	value?: string;
	/** True for a row that is shown greyed out and cannot be picked. */
	disabled?: boolean;
}

/** Where a list menu is and what it shows. */
export interface MenuOptions {
	/** Left edge, in view pixels. */
	x: number;
	/** Top edge, in view pixels. */
	y: number;
	/** Width, in pixels. */
	w: number;
	/** The rows. */
	items: MenuItem[];
	/** Heading above the rows. */
	title?: string;
	/** Rows shown at once; longer lists scroll. Default: all of them. */
	rows?: number;
	/** Called with the index of the row the cursor is on, when it moves and when the menu opens. */
	onMove?: (index: number) => void;
}

/**
 * @classdesc
 * The windows of "Wisp Tale": Phaser Graphics panels and Phaser Text objects in one
 * Container above the 3D view (`diorama.view` is a Phaser Image far below in the display
 * list, so every ordinary Game Object is drawn over it). It provides the dialog box with
 * typewriter text, list menus, floating numbers and bars, and routes key presses to
 * whatever is open: the newest handler on a stack gets them.
 *
 * Dialogs and menus are awaited (`await ui.say(...)`, `await menu.pick()`), which lets
 * the story and the battles be written as plain sequential code.
 */
export class Ui {
	/** Everything the UI draws; above the view and the world markers. */
	readonly layer: Phaser.GameObjects.Container;
	/** The key handlers of everything that is open; the last one gets the keys. */
	private readonly stack: ((action: Action) => void)[] = [];
	/** The list menu that waits for a pick right now, for tests: its rows and cursor. */
	activeMenu: ListMenu | null = null;
	/** State of the dialog box, for tests: open, speaker, page and whether it still types. */
	readonly dialog = { open: false, name: '', text: '', typing: false };
	/** The dialog box: window, name plate, text and the "more" arrow. */
	private box: { root: Phaser.GameObjects.Container; name: Phaser.GameObjects.Text; text: Phaser.GameObjects.Text; more: Phaser.GameObjects.Text } | null = null;
	/** `time.now` at which the current page started to type; 0 = nothing is typing. */
	private typeStart = 0;

	/**
	 * @param scene - The scene the UI belongs to.
	 * @param sfx - Plays a sound of the shared demo sounds by name.
	 */
	constructor(readonly scene: Phaser.Scene, readonly sfx: (name: string) => void) {
		this.layer = scene.add.container(0, 0).setDepth(100);
	}

	/**
	 * Whether a dialog or menu is open and takes the keys.
	 *
	 * @returns True if at least one handler is on the stack.
	 */
	get busy(): boolean {
		return this.stack.length > 0;
	}

	/**
	 * Hands a key press to the newest open window.
	 *
	 * @param action - What the key means.
	 */
	key(action: Action): void {
		this.stack[this.stack.length - 1]?.(action);
	}

	/**
	 * Waits until a handler says it is done. While it waits, the handler gets all keys.
	 *
	 * @param handler - Called for every key press with the action and a `done` function
	 * that ends the wait with a result.
	 *
	 * @returns A promise of the result passed to `done`.
	 */
	listen<T>(handler: (action: Action, done: (result: T) => void) => void): Promise<T> {
		return new Promise(resolve => {
			const entry = (action: Action): void => handler(action, result => {
				this.stack.splice(this.stack.indexOf(entry), 1);
				resolve(result);
			});
			this.stack.push(entry);
		});
	}

	/**
	 * Creates a window in the style of the game: a panel with cut corners.
	 *
	 * @param x - Left edge, in view pixels.
	 * @param y - Top edge, in view pixels.
	 * @param w - Width, in pixels.
	 * @param h - Height, in pixels.
	 *
	 * @returns A container at (x, y) that holds the panel; add the content to it.
	 */
	window(x: number, y: number, w: number, h: number): Phaser.GameObjects.Container {
		const g = this.scene.add.graphics();
		// The outline with cut corners, shrunk by `inset` pixels
		const trace = (inset: number): void => {
			const c = 9, a = inset, r = w - inset, b = h - inset;
			g.beginPath();
			g.moveTo(a + c, a); g.lineTo(r - c, a); g.lineTo(r, a + c); g.lineTo(r, b - c);
			g.lineTo(r - c, b); g.lineTo(a + c, b); g.lineTo(a, b - c); g.lineTo(a, a + c);
			g.closePath();
		};
		g.fillStyle(INK.fill, 0.96); trace(0); g.fillPath();
		g.lineStyle(2, INK.frame, 1); trace(1); g.strokePath();
		g.lineStyle(1, INK.inlay, 0.9); trace(5); g.strokePath();
		const root = this.scene.add.container(x, y, [g]);
		this.layer.add(root);
		return root;
	}

	/**
	 * Creates a text in the style of the game.
	 *
	 * @param parent - The window to add it to, or null for the UI layer itself.
	 * @param x - Position inside the parent.
	 * @param y - Position inside the parent.
	 * @param text - The text.
	 * @param size - Font size in pixels. Default 18.
	 * @param color - CSS color. Default: the cream text color.
	 *
	 * @returns The text object.
	 */
	label(parent: Phaser.GameObjects.Container | null, x: number, y: number, text: string, size = 18, color = INK.text): Phaser.GameObjects.Text {
		const label = this.scene.add.text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: '#0a0f20', strokeThickness: 3 });
		(parent ?? this.layer).add(label);
		return label;
	}

	/**
	 * Shows pages of text in the dialog box, typed letter by letter. Confirm completes a
	 * page that is still typing, then turns to the next one.
	 *
	 * @param name - The speaker, shown on a plate above the box; '' for a narrator.
	 * @param pages - The pages; each has to fit the box (three lines).
	 * @param options - Optional. Choices offered after the last page.
	 *
	 * @returns A promise of the index of the picked option (0 without options), resolved
	 * when the box closes.
	 */
	async say(name: string, pages: string[], options?: string[]): Promise<number> {
		if (!this.box) {
			const root = this.window(40, 398, 880, 126);
			this.box = {
				root, name: this.label(root, 22, -14, '', 19, INK.gold),
				text: this.label(root, 24, 20, '', 20).setWordWrapWidth(830).setLineSpacing(5),
				more: this.label(root, 846, 92, '▼', 16, INK.gold)
			};
			this.box.name.setBackgroundColor('#121c36').setPadding(8, 2, 8, 2);
		}
		const box = this.box;
		box.root.setVisible(true);
		box.name.setText(name).setVisible(!!name);
		this.layer.bringToTop(box.root);
		Object.assign(this.dialog, { open: true, name });

		let pick = 0;
		for (let i = 0; i < pages.length; i++) {
			const last = i === pages.length - 1;
			this.dialog.text = pages[i];
			this.dialog.typing = true;
			this.typeStart = this.scene.time.now;
			box.more.setVisible(false);
			await this.listen<void>((action, done) => {
				if (action !== 'ok' && action !== 'cancel') { return; }
				if (this.dialog.typing) { this.typeStart = -1e9; this.update(); } // Show the whole page at once
				else { this.sfx('empty'); done(); }
				// With choices the last page does not wait for another key
				if (last && options && !this.dialog.typing) { done(); }
			});
			if (last && options) {
				pick = await this.choose({ x: 760, y: 398 - 22 - options.length * ROW, w: 160, items: options.map(label => ({ label })) });
				if (pick < 0) { pick = options.length - 1; } // Cancel = the last option ("No")
			}
		}
		box.root.setVisible(false);
		Object.assign(this.dialog, { open: false, typing: false });
		return pick;
	}

	/**
	 * Advances the typewriter of the dialog box. Called by the scene every frame.
	 */
	update(): void {
		const box = this.box;
		if (!box || !this.dialog.typing) { return; }
		const count = Math.floor(((this.scene.time.now - this.typeStart) / 1000) * TYPE_SPEED);
		const text = this.dialog.text;
		box.text.setText(text.slice(0, count));
		if (count >= text.length) {
			this.dialog.typing = false;
			box.more.setVisible(true);
		}
	}

	/**
	 * Opens a list menu, waits for a pick and closes it again.
	 *
	 * @param options - Position and rows of the menu.
	 *
	 * @returns A promise of the index of the picked row, or -1 if it was cancelled.
	 */
	async choose(options: MenuOptions): Promise<number> {
		const menu = new ListMenu(this, options);
		const pick = await menu.pick();
		menu.destroy();
		return pick;
	}

	/**
	 * Lets a text rise and fade: damage numbers, "WEAK!", gold found.
	 *
	 * @param x - View x of the center of the text.
	 * @param y - View y where it starts.
	 * @param text - The text.
	 * @param color - CSS color.
	 * @param size - Font size in pixels. Default 24.
	 */
	float(x: number, y: number, text: string, color: string, size = 24): void {
		const label = this.label(null, x, y, text, size, color).setOrigin(0.5).setFontStyle('bold').setStroke('#0a0f20', 5);
		this.scene.tweens.add({
			targets: label, y: y - 46, duration: 900, ease: 'Cubic.easeOut',
			onComplete: () => label.destroy()
		});
		this.scene.tweens.add({ targets: label, alpha: 0, delay: 600, duration: 300 });
	}

	/**
	 * Draws a bar: a dark track with a filled part.
	 *
	 * @param g - The graphics object to draw into.
	 * @param x - Left edge.
	 * @param y - Top edge.
	 * @param w - Full width in pixels.
	 * @param fraction - Filled share, 0..1.
	 * @param color - Fill color as 0xRRGGBB.
	 */
	bar(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, fraction: number, color: number): void {
		g.fillStyle(0x05070f, 1).fillRect(x - 1, y - 1, w + 2, 9);
		g.fillStyle(color, 1).fillRect(x, y, Math.round(w * Math.min(1, Math.max(0, fraction))), 7);
	}
}

/**
 * @classdesc
 * A window with a list of rows and a cursor. It stays on screen until it is destroyed,
 * so a menu can remain visible (dimmed) while a sub menu is open; `pick()` waits for the
 * player to choose a row.
 */
export class ListMenu {
	/** Index of the row the cursor is on. */
	index = 0;
	/** The rows. */
	items: MenuItem[] = [];
	/** The window. */
	private readonly root: Phaser.GameObjects.Container;
	/** One label per visible row. */
	private readonly labels: Phaser.GameObjects.Text[] = [];
	/** One right-aligned value per visible row. */
	private readonly values: Phaser.GameObjects.Text[] = [];
	/** The cursor arrow. */
	private readonly cursor: Phaser.GameObjects.Text;
	/** Number of rows shown at once. */
	private readonly rows: number;
	/** Y of the first row inside the window. */
	private readonly top: number;
	/** Index of the first visible row. */
	private scroll = 0;
	/** True while `pick()` waits; the cursor is dimmed otherwise. */
	private active = false;

	/**
	 * @param ui - The UI the menu belongs to.
	 * @param options - Position, rows and callbacks.
	 */
	constructor(private readonly ui: Ui, private readonly options: MenuOptions) {
		this.rows = Math.max(1, options.rows ?? options.items.length);
		this.top = options.title ? 40 : 12;
		this.root = ui.window(options.x, options.y, options.w, this.top + this.rows * ROW + 12);
		if (options.title) { ui.label(this.root, 18, 10, options.title, 17, INK.gold); }
		for (let i = 0; i < this.rows; i++) {
			this.labels.push(ui.label(this.root, 36, this.top + i * ROW, ''));
			this.values.push(ui.label(this.root, options.w - 16, this.top + i * ROW, '').setOrigin(1, 0));
		}
		this.cursor = ui.label(this.root, 14, 0, '▶', 15, INK.gold);
		this.setItems(options.items);
	}

	/**
	 * Replaces the rows, keeping the cursor where it was if that row still exists.
	 *
	 * @param items - The new rows.
	 */
	setItems(items: MenuItem[]): void {
		this.items = items;
		this.index = Math.max(0, Math.min(this.index, items.length - 1));
		this.render();
	}

	/** Brings the labels and the cursor up to date. */
	private render(): void {
		// Scroll so that the cursor row is visible
		this.scroll = Math.max(Math.min(this.scroll, this.index), this.index - this.rows + 1);
		for (let i = 0; i < this.rows; i++) {
			const item = this.items[this.scroll + i];
			this.labels[i].setText(item?.label ?? '').setColor(item?.disabled ? INK.dim : INK.text);
			this.values[i].setText(item?.value ?? '').setColor(item?.disabled ? INK.dim : INK.gold);
		}
		this.cursor.setY(this.top + (this.index - this.scroll) * ROW + 2).setAlpha(this.active ? 1 : 0.35).setVisible(this.items.length > 0);
	}

	/**
	 * Waits for the player to choose a row: up and down move the cursor (wrapping
	 * around), confirm picks a row that is not disabled, cancel leaves.
	 *
	 * @param cancel - False if the menu cannot be left with cancel. Default true.
	 *
	 * @returns A promise of the index of the picked row, or -1 for cancel.
	 */
	async pick(cancel = true): Promise<number> {
		const ui = this.ui, count = this.items.length;
		this.active = true;
		ui.activeMenu = this;
		ui.layer.bringToTop(this.root);
		this.render();
		this.options.onMove?.(this.index);
		const result = await ui.listen<number>((action, done) => {
			if (action === 'up' || action === 'down') {
				if (count) { this.index = (this.index + (action === 'up' ? count - 1 : 1)) % count; }
				ui.sfx('empty');
				this.render();
				this.options.onMove?.(this.index);
			}
			else if (action === 'ok') {
				if (!count || this.items[this.index].disabled) { ui.sfx('saw'); }
				else { ui.sfx('mg'); done(this.index); }
			}
			else if (action === 'cancel' && cancel) { ui.sfx('pop'); done(-1); }
		});
		this.active = false;
		if (ui.activeMenu === this) { ui.activeMenu = null; }
		this.render();
		return result;
	}

	/** Removes the window. */
	destroy(): void {
		this.root.destroy();
	}
}
