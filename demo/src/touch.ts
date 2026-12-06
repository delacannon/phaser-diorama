/**
 * On-screen controls for phones and tablets.
 *
 * Every example game is played with the keyboard (and some with the mouse). On a
 * touch device this module puts a virtual stick and a few buttons over the page and
 * turns them into the very key events the games already listen for, so no game
 * needs touch code of its own. Taps and drags on the game view itself keep working
 * as the mouse: Phaser reports touches as pointers.
 *
 * The layout of each game is one entry of `LAYOUTS`, keyed by the name of its page.
 */

/** What a synthetic key event needs to look like the real key to Phaser. */
interface KeyInfo {
	/** `KeyboardEvent.key`. */
	key: string;
	/** `KeyboardEvent.code`. */
	code: string;
	/** The legacy `keyCode`, which is what Phaser's keyboard plugin reads. */
	keyCode: number;
}

/** The keys the layouts use, by a short name. */
const KEYS: Record<string, KeyInfo> = {
	UP: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
	DOWN: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
	LEFT: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
	RIGHT: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
	SPACE: { key: ' ', code: 'Space', keyCode: 32 },
	ENTER: { key: 'Enter', code: 'Enter', keyCode: 13 },
	ESC: { key: 'Escape', code: 'Escape', keyCode: 27 },
	SHIFT: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 }
};
// Letters and digits follow one pattern
for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
	KEYS[ch] = { key: ch.toLowerCase(), code: `Key${ch}`, keyCode: ch.charCodeAt(0) };
}
for (const ch of '0123456789') {
	KEYS[ch] = { key: ch, code: `Digit${ch}`, keyCode: ch.charCodeAt(0) };
}

/** A virtual stick: which key each direction holds down. */
interface StickDef {
	up?: string;
	down?: string;
	left?: string;
	right?: string;
	/**
	 * True for grid based games: only the stronger axis counts, so the stick never
	 * presses two directions at once.
	 */
	fourWay?: boolean;
}

/** A button: its label and the key it stands for. */
interface ButtonDef {
	label: string;
	key: string;
	/** True for a button that stays down until it is tapped again (auto fire). */
	toggle?: boolean;
}

/** The touch controls of one game. */
interface Layout {
	/** The stick at the bottom left, if the game needs one. */
	stick?: StickDef;
	/** The big buttons at the bottom right, the first one nearest to the thumb. */
	buttons?: ButtonDef[];
	/** Small buttons along the top right: restart, weapon slots and the like. */
	top?: ButtonDef[];
}

const ARROWS: StickDef = { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT' };
const WASD: StickDef = { up: 'W', down: 'S', left: 'A', right: 'D' };
const RESTART: ButtonDef = { label: 'R', key: 'R' };

/**
 * The controls of every game, by page name. Games that are played with the mouse
 * (tower defense, cards) only get buttons for their keyboard shortcuts.
 */
const LAYOUTS: Record<string, Layout> = {
	// The shooters handle looking and moving themselves: drag on the left half to
	// move, on the right half to turn and shoot (see Controls.ts)
	fps: { buttons: [{ label: 'JUMP', key: 'SPACE' }, { label: 'WPN', key: 'E' }] },
	octo: { buttons: [{ label: 'JUMP', key: 'SPACE' }, { label: 'WPN', key: 'E' }], top: [RESTART, { label: 'GO', key: 'ENTER' }] },
	crawler: {
		stick: { up: 'W', down: 'S', left: 'Q', right: 'E', fourWay: true },
		buttons: [{ label: 'HIT', key: 'SPACE' }, { label: '▸', key: 'D' }, { label: '◂', key: 'A' }]
	},
	maze: {
		stick: { up: 'W', down: 'S', left: 'LEFT', right: 'RIGHT' },
		buttons: [{ label: 'RUN', key: 'SHIFT', toggle: true }, { label: 'MAP', key: 'M' }],
		top: [RESTART]
	},
	shmup: { stick: ARROWS, buttons: [{ label: 'FIRE', key: 'SPACE', toggle: true }] },
	derelict: {
		stick: ARROWS,
		buttons: [{ label: 'FIRE', key: 'SPACE' }, { label: 'USE', key: 'E' }, { label: 'RELOAD', key: 'R' }],
		top: [{ label: 'START', key: 'ENTER' }, { label: 'WEAPON', key: 'Q' }, { label: 'MAP', key: 'M' }]
	},
	lancer: {
		stick: ARROWS,
		buttons: [{ label: 'FIRE', key: 'Z', toggle: true }, { label: 'BEAM', key: 'X' }, { label: 'HALO', key: 'C' }],
		top: [{ label: 'START', key: 'ENTER' }]
	},
	danmaku: {
		stick: ARROWS,
		buttons: [{ label: 'SHOT', key: 'Z', toggle: true }, { label: 'FOCUS', key: 'SHIFT' }, { label: 'BOMB', key: 'X' }],
		top: [RESTART]
	},
	platform: { stick: { left: 'A', right: 'D' }, buttons: [{ label: 'JUMP', key: 'SPACE' }], top: [RESTART] },
	flutter: { buttons: [{ label: 'FLAP', key: 'SPACE' }], top: [RESTART] },
	leap: { buttons: [{ label: 'JUMP', key: 'SPACE' }], top: [RESTART] },
	somna: { stick: { left: 'A', right: 'D' }, buttons: [{ label: 'JUMP', key: 'SPACE' }], top: [RESTART] },
	slopes: {
		stick: { left: 'A', right: 'D' },
		buttons: [{ label: 'JUMP', key: 'SPACE' }, { label: 'ROLL', key: 'S' }],
		top: [RESTART]
	},
	rail: { stick: ARROWS, buttons: [{ label: 'FIRE', key: 'SPACE', toggle: true }] },
	runner: {
		stick: { left: 'A', right: 'D', up: 'SPACE', down: 'S', fourWay: true },
		buttons: [{ label: 'JUMP', key: 'SPACE' }, { label: 'SLIDE', key: 'S' }],
		top: [RESTART]
	},
	race: {
		stick: { left: 'A', right: 'D' },
		buttons: [{ label: 'GAS', key: 'W' }, { label: 'BRAKE', key: 'S' }],
		top: [RESTART, { label: 'GO', key: 'SPACE' }]
	},
	// Touch the view to aim and shoot; the stick walks
	arena: { stick: WASD, top: ['1', '2', '3', '4'].map(n => ({ label: n, key: n })) },
	jrpg: {
		stick: { ...ARROWS, fourWay: true },
		buttons: [{ label: 'OK', key: 'Z' }, { label: 'BACK', key: 'X' }],
		top: [RESTART]
	},
	tactics: {
		stick: { ...ARROWS, fourWay: true },
		buttons: [{ label: 'OK', key: 'ENTER' }, { label: 'BACK', key: 'ESC' }],
		top: [RESTART, { label: '⟲', key: 'Q' }, { label: '⟳', key: 'E' }]
	},
	defense: { buttons: [{ label: 'NEXT', key: 'N' }], top: [RESTART, ...['1', '2', '3'].map(n => ({ label: n, key: n }))] },
	puzzle: { stick: { ...ARROWS, fourWay: true }, buttons: [{ label: 'UNDO', key: 'Z' }], top: [RESTART] },
	// Tap cards, slots, the bell and the piles on the table; the buttons are shortcuts
	cards: {
		buttons: [{ label: 'END', key: 'E' }, { label: 'SNUFF', key: 'X' }],
		top: [RESTART, { label: 'DECK', key: 'D' }, { label: 'MOTE', key: 'M' }, { label: 'INFO', key: 'I' }, { label: 'VIEW', key: 'W' }]
	}
};

/** How often each key is currently held by the overlay; several controls may share one. */
const held = new Map<string, number>();

/**
 * Sends a key event to the page, as if the key had been pressed on a keyboard.
 *
 * @param name - Name of the key in `KEYS`.
 * @param down - True for keydown, false for keyup.
 */
function send(name: string, down: boolean): void {
	const info = KEYS[name];
	if (!info) { return; }
	const event = new KeyboardEvent(down ? 'keydown' : 'keyup', {
		key: info.key, code: info.code, bubbles: true, cancelable: true
	});
	// Phaser reads the legacy keyCode, which the constructor does not let us set
	Object.defineProperty(event, 'keyCode', { get: () => info.keyCode });
	Object.defineProperty(event, 'which', { get: () => info.keyCode });
	window.dispatchEvent(event);
}

/**
 * Holds a key down or lets it go. A key that is held by two controls (the stick and a
 * button for the same key) stays down until both have let go.
 *
 * @param name - Name of the key in `KEYS`.
 * @param down - True to press, false to release.
 */
function hold(name: string | undefined, down: boolean): void {
	if (!name) { return; }
	const count = (held.get(name) ?? 0) + (down ? 1 : -1);
	held.set(name, Math.max(count, 0));
	if (down && count === 1) { send(name, true); }
	if (!down && count === 0) { send(name, false); }
}

/**
 * Creates a button that holds its key while a finger is on it (or toggles it).
 *
 * @param def - Label and key.
 * @param className - CSS class for its size and place.
 *
 * @returns The button element.
 */
function createButton(def: ButtonDef, className: string): HTMLElement {
	const el = document.createElement('button');
	el.type = 'button';
	el.className = className;
	el.textContent = def.label;
	el.setAttribute('aria-label', def.label);
	let on = false;
	const set = (down: boolean): void => {
		if (down === on) { return; }
		on = down;
		el.classList.toggle('on', on);
		hold(def.key, on);
	};
	el.addEventListener('pointerdown', event => {
		event.preventDefault();
		if (def.toggle) { set(!on); return; }
		el.setPointerCapture(event.pointerId);
		set(true);
	});
	if (!def.toggle) {
		for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
			el.addEventListener(type, () => set(false));
		}
	}
	el.addEventListener('contextmenu', event => event.preventDefault());
	return el;
}

/**
 * Creates the virtual stick: a pad whose knob follows the finger and holds the keys of
 * the directions it is pushed in.
 *
 * @param def - The key per direction.
 *
 * @returns The stick element.
 */
function createStick(def: StickDef): HTMLElement {
	const pad = document.createElement('div');
	pad.className = 'touch-stick';
	const knob = document.createElement('div');
	knob.className = 'touch-knob';
	pad.appendChild(knob);

	/** The directions currently held. */
	const state = { up: false, down: false, left: false, right: false };
	const apply = (next: typeof state): void => {
		for (const dir of ['up', 'down', 'left', 'right'] as const) {
			if (next[dir] !== state[dir]) {
				state[dir] = next[dir];
				hold(def[dir], next[dir]);
			}
		}
	};

	const move = (event: PointerEvent): void => {
		const rect = pad.getBoundingClientRect();
		const radius = rect.width / 2;
		let dx = (event.clientX - rect.left - radius) / radius, dy = (event.clientY - rect.top - radius) / radius;
		const length = Math.hypot(dx, dy);
		if (length > 1) { dx /= length; dy /= length; }
		knob.style.transform = `translate(${dx * radius * 0.6}px, ${dy * radius * 0.6}px)`;

		// A dead zone in the middle; beyond it each axis counts on its own...
		const dead = 0.28;
		const next = { up: dy < -dead, down: dy > dead, left: dx < -dead, right: dx > dead };
		if (def.fourWay) {
			// ...or only the stronger one, for games that move on a grid
			const horizontal = Math.abs(dx) > Math.abs(dy);
			next.up &&= !horizontal; next.down &&= !horizontal;
			next.left &&= horizontal; next.right &&= horizontal;
		}
		apply(next);
	};
	const release = (): void => {
		knob.style.transform = '';
		apply({ up: false, down: false, left: false, right: false });
	};

	pad.addEventListener('pointerdown', event => {
		event.preventDefault();
		pad.setPointerCapture(event.pointerId);
		move(event);
	});
	pad.addEventListener('pointermove', event => {
		if (pad.hasPointerCapture(event.pointerId)) { move(event); }
	});
	for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
		pad.addEventListener(type, release);
	}
	pad.addEventListener('contextmenu', event => event.preventDefault());
	return pad;
}

/** The style of the overlay. Everything but the controls lets touches through to the game. */
const STYLE = `
	.touch { position: fixed; inset: 0; z-index: 9; pointer-events: none; user-select: none; -webkit-user-select: none;
		font: 700 13px/1 ui-monospace, Menlo, Consolas, monospace; }
	.touch > * { position: absolute; pointer-events: auto; touch-action: none; }
	.touch-stick { left: calc(18px + env(safe-area-inset-left)); bottom: calc(22px + env(safe-area-inset-bottom));
		width: 132px; height: 132px; border-radius: 50%; background: rgba(120, 150, 210, 0.16);
		border: 2px solid rgba(190, 215, 255, 0.4); }
	.touch-knob { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; margin: -27px 0 0 -27px;
		border-radius: 50%; background: rgba(200, 225, 255, 0.5); pointer-events: none; }
	.touch-buttons { right: calc(16px + env(safe-area-inset-right)); bottom: calc(22px + env(safe-area-inset-bottom));
		display: flex; flex-direction: row-reverse; align-items: flex-end; gap: 12px; }
	.touch-buttons .touch-button:nth-child(2) { margin-bottom: 46px; }
	.touch-buttons .touch-button:nth-child(3) { margin-bottom: 92px; margin-right: -60px; }
	.touch-button { width: 74px; height: 74px; border-radius: 50%; color: #eaf2ff; background: rgba(120, 150, 210, 0.2);
		border: 2px solid rgba(190, 215, 255, 0.45); font: inherit; letter-spacing: 0.04em; padding: 0;
		-webkit-tap-highlight-color: transparent; }
	.touch-top { right: calc(10px + env(safe-area-inset-right)); top: calc(8px + env(safe-area-inset-top));
		display: flex; gap: 8px; }
	.touch-small { min-width: 44px; height: 44px; padding: 0 10px; border-radius: 10px; color: #eaf2ff;
		background: rgba(8, 12, 18, 0.55); border: 1px solid rgba(190, 215, 255, 0.4); font: inherit;
		-webkit-tap-highlight-color: transparent; }
	.touch-button.on, .touch-small.on { background: rgba(224, 96, 255, 0.5); border-color: #fff; }
	/* Portrait: the game sits at the top of the screen, the controls get the space below */
	@media (orientation: portrait) {
		.touch-stick { bottom: calc(12vh + env(safe-area-inset-bottom)); }
		.touch-buttons { bottom: calc(12vh + env(safe-area-inset-bottom)); }
		.touch-top { top: auto; bottom: calc(4px + env(safe-area-inset-bottom)); right: 50%; transform: translateX(50%); }
	}
`;

/**
 * Builds the overlay for the current page, once.
 */
function createOverlay(): void {
	const page = location.pathname.split('/').pop()?.replace('.html', '') || 'index';
	const layout = LAYOUTS[page];
	if (!layout || document.querySelector('.touch')) { return; }

	const style = document.createElement('style');
	style.textContent = STYLE;
	document.head.appendChild(style);

	const root = document.createElement('div');
	root.className = 'touch';
	if (layout.stick) { root.appendChild(createStick(layout.stick)); }
	if (layout.buttons) {
		const group = document.createElement('div');
		group.className = 'touch-buttons';
		for (const def of layout.buttons) { group.appendChild(createButton(def, 'touch-button')); }
		root.appendChild(group);
	}
	if (layout.top) {
		const group = document.createElement('div');
		group.className = 'touch-top';
		for (const def of layout.top) { group.appendChild(createButton(def, 'touch-small')); }
		root.appendChild(group);
	}
	document.body.appendChild(root);

	// In portrait the game is letterboxed in the middle of a tall page: move it to the
	// top, so that the controls below do not cover it
	const align = document.createElement('style');
	align.textContent = '@media (orientation: portrait) { #game canvas { margin-top: 0 !important; } }';
	document.head.appendChild(align);
}

/**
 * Shows the controls on devices whose main pointer is a finger, or as soon as the
 * page is touched for the first time; `?touch` in the URL forces them (for testing
 * on a desktop).
 */
function init(): void {
	const forced = new URLSearchParams(location.search).has('touch');
	if (forced || window.matchMedia('(pointer: coarse)').matches) {
		createOverlay();
		return;
	}
	window.addEventListener('touchstart', createOverlay, { once: true, passive: true });
}

init();
