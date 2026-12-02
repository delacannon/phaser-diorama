import type * as Phaser from 'phaser';
import { DEMOS } from './demos';
import { bridge, HomeUi } from './home/ui';

/**
 * The start page. Its main content is a Phaser game whose only scene (`HomeScene`) is a
 * walkable museum drawn by phaser-diorama, filling the window. Around it there is plain
 * DOM: the title, the caption of the exhibit in view and the list of all demos.
 *
 * The list is always built first, so the page is useful before (and without) the 3D
 * view: without WebGL, or if the scene fails to start, it becomes the whole page (a grid
 * of cards with the screenshots). This page deliberately does not import `nav.ts`: the
 * museum and the list replace the demo switcher of the game pages.
 *
 * Phaser and the plugin are imported dynamically, only when WebGL exists: Phaser probes
 * canvas features while its module loads and would throw before the list is built.
 */

/**
 * Builds one entry of the list per example game: a link to its page with the
 * screenshot, genre, title, text and controls (the last two are only shown in the
 * full-page fallback grid).
 */
function createList(): void {
	const list = document.getElementById('demos')!;
	DEMOS.forEach((demo, index) => {
		const item = document.createElement('li');
		const card = document.createElement('a');
		card.className = 'card';
		card.href = `./${demo.key}.html`;
		// Read by the overlay: the list entry under the pointer flies the camera there
		card.dataset.demo = String(index);
		card.dataset.key = demo.key;

		const img = document.createElement('img');
		img.src = `./thumbs/${demo.key}.png`;
		img.alt = '';
		img.loading = 'lazy';
		img.width = 480;
		img.height = 270;
		// A missing file shows a labelled stand-in instead of a broken image
		img.addEventListener('error', () => {
			const ph = document.createElement('span');
			ph.className = 'ph';
			ph.textContent = demo.title;
			img.replaceWith(ph);
		}, { once: true });

		const body = document.createElement('span');
		body.className = 'body';
		const parts: [string, string][] = [
			['genre', demo.genre], ['name', demo.title], ['text', demo.text], ['controls', demo.controls]
		];
		for (const [cls, text] of parts) {
			const span = document.createElement('span');
			span.className = cls;
			span.textContent = text;
			body.appendChild(span);
		}
		card.append(img, body);
		item.appendChild(card);
		list.appendChild(item);
	});
}

/**
 * Tells if the browser can create a WebGL context, which the plugin needs.
 *
 * @returns True if WebGL 2 or WebGL 1 is available.
 */
function hasWebGL(): boolean {
	try {
		const canvas = document.createElement('canvas');
		return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
	}
	catch { return false; }
}

/** The game, while the 3D page runs. */
let game: Phaser.Game | null = null;

/**
 * Switches to the page without 3D: the list becomes a grid of cards. Called when there
 * is no WebGL, when the scene throws before it is on screen, or when it does not show
 * up in time.
 *
 * @param reason - Logged for developers.
 */
function fallback(reason: string): void {
	if (document.body.classList.contains('no3d')) { return; }
	console.info(`Start page without 3D: ${reason}`);
	document.body.classList.remove('boot', 'is3d');
	document.body.classList.add('no3d');
	if (bridge.ui) { bridge.ui.scene = null; }
	try { game?.destroy(true); }
	catch { /* already broken */ }
	game = null;
}

createList();
bridge.ui = new HomeUi();

if (!hasWebGL()) { fallback('no WebGL'); }
else {
	// An error before the first frame of the museum: show the list instead
	const onError = (event: ErrorEvent | PromiseRejectionEvent): void => {
		if (document.body.classList.contains('boot')) { fallback(String('message' in event ? event.message : event.reason)); }
	};
	window.addEventListener('error', onError);
	window.addEventListener('unhandledrejection', onError);
	// Software rendering can be slow to start, so the limit is generous
	const timer = window.setTimeout(() => fallback('the scene did not start'), 25000);
	window.addEventListener('home-ready', () => clearTimeout(timer), { once: true });
	import('./game')
		.then(({ startGame }) => {
			if (!document.body.classList.contains('no3d')) { game = startGame('home', { fill: true }); }
		})
		.catch((error: unknown) => fallback(String(error)));
}
