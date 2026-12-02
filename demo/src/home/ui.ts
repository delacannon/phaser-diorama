import { COPY } from './assets';
import type { Stop } from './museum';

/** What the DOM overlay can ask the 3D scene to do. */
export interface SceneApi {
	/** Flies the camera to a tour stop and keeps it there. */
	focus(stop: number): void;
	/** Goes to the previous (-1) or next (1) stop. */
	step(direction: number): void;
	/** Starts or pauses the guided tour. */
	setTour(on: boolean): void;
	/** Starts free walking with the mouse locked to the view (desktop). */
	lockMouse(): void;
	/** Index of the stop that shows the game `DEMOS[demo]`. */
	stopOfDemo(demo: number): number;
}

/** Space the overlay covers at each edge of the window, in CSS pixels. */
export interface Insets {
	/** Covered at the top (the title). */
	top: number;
	/** Covered at the bottom (the caption, when it lies along the bottom edge). */
	bottom: number;
	/** Covered at the left (the caption, when it is a side column). */
	left: number;
	/** Covered at the right (the open list of all demos, when it is a side panel). */
	right: number;
}

/** sessionStorage key: the id of the stop the visitor opened a page from. */
const STORE_KEY = 'diorama-home-stop';

/**
 * Remembers the stop the visitor leaves the page from, so that the browser's back
 * button brings them back to the same exhibit. Storage may be unavailable (private
 * mode, blocked): then nothing is remembered.
 *
 * @param id - The id of the stop.
 */
export function rememberStop(id: string): void {
	try { sessionStorage.setItem(STORE_KEY, id); }
	catch { /* no storage, no restore */ }
}

/**
 * Reads the stop stored by `rememberStop()`.
 *
 * @returns The id, or null if there is none or storage is unavailable.
 */
export function recallStop(): string | null {
	try { return sessionStorage.getItem(STORE_KEY); }
	catch { return null; }
}

/**
 * Looks up an element of the page by id.
 *
 * @param id - The id.
 *
 * @returns The element.
 */
function el<E extends HTMLElement>(id: string): E {
	return document.getElementById(id) as E;
}

/**
 * @classdesc
 * The DOM part of the start page: the caption of the current exhibit with its buttons,
 * the tour and walk buttons and the "All demos" panel. It is plain HTML over the
 * canvas, so it is readable by screen readers and works with keyboard and touch. The
 * 3D scene tells it what to show (`showStop()`, `setMode()`); it calls the scene through
 * `SceneApi` when a button is used.
 */
export class HomeUi {
	/** The scene, once it is running; null before that and in the fallback page. */
	scene: SceneApi | null = null;
	/** The stop the caption shows. */
	private stop: Stop | null = null;
	/** True for devices whose main pointer is a finger. */
	readonly touch = matchMedia('(pointer: coarse)').matches;
	/** The caption box at the bottom (or at the side on low, wide screens). */
	private readonly dock = el('dock');
	/** The collapsible list of all demos. */
	private readonly panel = el('panel');
	/** Timer of the delayed camera flight when the pointer rests on a list entry. */
	private hoverTimer = 0;

	/**
	 * Wires the buttons of the page. The elements themselves are in index.html.
	 */
	constructor() {
		el('btn-prev').addEventListener('click', () => this.scene?.step(-1));
		el('btn-next').addEventListener('click', () => this.scene?.step(1));
		el('btn-tour').addEventListener('click', () => {
			this.scene?.setTour(el('btn-tour').getAttribute('aria-pressed') !== 'true');
		});
		el('btn-walk').addEventListener('click', () => this.scene?.lockMouse());
		el('btn-list').addEventListener('click', () => this.togglePanel());
		el('btn-close').addEventListener('click', () => this.togglePanel(false));
		el('btn-open').addEventListener('click', () => { if (this.stop) { rememberStop(this.stop.id); } });
		el('hint').textContent = this.touch
			? 'Drag to look around. Tap the floor to walk there. Tap a picture, then Play.'
			: 'Drag to look, WASD to walk, click the floor to walk there. Click a picture to play. Tab or Left / Right: exhibits, Enter: open, Esc: tour.';

		// A list entry under the pointer or with keyboard focus: the camera flies there.
		// (On touch screens there is no hover; a tap simply follows the link.)
		const list = el('demos');
		const entryStop = (target: EventTarget | null): number => {
			const link = (target as HTMLElement | null)?.closest?.('a[data-demo]') as HTMLElement | null;
			return link && this.scene ? this.scene.stopOfDemo(Number(link.dataset.demo)) : -1;
		};
		list.addEventListener('pointerover', e => {
			if (e.pointerType !== 'mouse') { return; }
			const stop = entryStop(e.target);
			clearTimeout(this.hoverTimer);
			if (stop >= 0) { this.hoverTimer = window.setTimeout(() => this.scene?.focus(stop), 180); }
		});
		list.addEventListener('pointerleave', () => clearTimeout(this.hoverTimer));
		list.addEventListener('focusin', e => {
			const stop = entryStop(e.target);
			if (stop >= 0) { this.scene?.focus(stop); }
		});
		list.addEventListener('click', e => {
			const link = (e.target as HTMLElement).closest('a[data-demo]') as HTMLElement | null;
			if (link) { rememberStop(link.dataset.key!); }
		});
	}

	/**
	 * Opens or closes the "All demos" panel.
	 *
	 * @param open - Optional. The new state; default: the opposite of the current one.
	 */
	togglePanel(open = !this.panel.classList.contains('open')): void {
		this.panel.classList.toggle('open', open);
		el('btn-list').setAttribute('aria-expanded', String(open));
		// The panel also stays open while it holds the focus (:focus-within): hand the
		// focus back to the button that opened it
		if (!open && this.panel.contains(document.activeElement)) { el('btn-list').focus(); }
	}

	/** True while the panel is open. */
	get panelOpen(): boolean {
		return this.panel.classList.contains('open');
	}

	/**
	 * Shows a tour stop in the caption.
	 *
	 * @param stop - The stop.
	 * @param selected - True if it was picked by the visitor (shown as a highlighted box).
	 */
	showStop(stop: Stop, selected: boolean): void {
		this.dock.classList.toggle('selected', selected);
		if (stop === this.stop) { return; }
		this.stop = stop;
		this.dock.dataset.stop = stop.id;
		el('cap-genre').textContent = stop.genre;
		el('cap-title').textContent = stop.title;
		el('cap-text').textContent = stop.text;
		el('cap-controls').textContent = stop.controls;
		el('cap-controls').hidden = !stop.controls;

		// The credits have two links of their own instead of one page to open
		const links = el('cap-links');
		links.hidden = stop.id !== 'credits';
		const open = el<HTMLAnchorElement>('btn-open');
		open.hidden = !stop.href;
		if (stop.href) {
			open.href = stop.href;
			open.textContent = stop.demo >= 0 ? 'Play >' : 'Docs >';
			open.setAttribute('aria-label', stop.demo >= 0 ? `Play ${stop.title}` : 'Read the documentation');
		}
	}

	/**
	 * Reflects the state of the scene in the buttons.
	 *
	 * @param touring - True while the guided tour runs.
	 * @param locked - True while the mouse is locked to the view.
	 */
	setMode(touring: boolean, locked: boolean): void {
		const tour = el('btn-tour');
		tour.setAttribute('aria-pressed', String(touring));
		tour.textContent = touring ? 'Tour: on' : 'Tour: off';
		document.body.classList.toggle('locked', locked);
	}

	/**
	 * Called by the scene when the first frame of the museum is on screen.
	 */
	ready(): void {
		document.body.classList.remove('boot');
		document.body.classList.add('is3d');
		window.dispatchEvent(new Event('home-ready'));
	}

	/**
	 * Measures how much of the window the overlay covers, so the camera can frame a
	 * picture in the free part.
	 *
	 * @returns The covered margins, in CSS pixels.
	 */
	insets(): Insets {
		const dock = this.dock.getBoundingClientRect(), brand = el('brand').getBoundingClientRect();
		const w = window.innerWidth, h = window.innerHeight;
		// On low, wide screens (a phone held sideways) the caption is a column on the left
		const side = dock.height > h * 0.6 && dock.width < w * 0.6;
		// The open list covers the right edge, unless it is a bottom sheet (portrait)
		const list = this.panelOpen ? this.panel.getBoundingClientRect() : null;
		const right = list && list.top < h * 0.3 && list.width < w * 0.6 ? Math.max(0, w - list.left) : 0;
		return side
			? { top: 0, bottom: 0, left: dock.right, right }
			: { top: brand.bottom, bottom: Math.max(0, h - dock.top), left: 0, right };
	}
}

/** The one overlay of the page; set by home.ts, read by the scene. */
export const bridge: { ui: HomeUi | null } = { ui: null };

/** The texts of the page, re-exported for the entry file. */
export { COPY };
