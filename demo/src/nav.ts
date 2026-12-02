import { DEMOS } from './demos';
// On-screen stick and buttons for phones and tablets, on every game page
import './touch';

/**
 * The demo switcher: a small tab at the top of every game page with a link back to
 * the start page; on hover or focus it opens a list to jump to another example. It is plain DOM on top of
 * the game canvas and uses relative links only, so the built site works from any
 * folder (e.g. GitHub Pages: `https://<user>.github.io/<repo>/`).
 */
function createSwitcher(): void {
	const current = location.pathname.split('/').pop()?.replace('.html', '') || 'index';

	const style = document.createElement('style');
	style.textContent = `
		.demo-nav { position: fixed; top: 0; left: 50%; transform: translateX(-50%); z-index: 10;
			display: flex; gap: 6px; padding: 5px 8px; font: 12px/1 ui-monospace, Menlo, Consolas, monospace;
			background: rgba(8, 12, 18, 0.72); border: 1px solid rgba(160, 190, 255, 0.25); border-top: 0;
			border-radius: 0 0 8px 8px; opacity: 0.45; transition: opacity 0.15s; }
		.demo-nav:hover, .demo-nav:focus-within { opacity: 1; }
		.demo-nav a, .demo-nav select { color: #cfe0ff; background: transparent; border: 0; font: inherit;
			text-decoration: none; cursor: pointer; padding: 3px 4px; }
		.demo-nav a:hover { color: #fff; }
		.demo-nav select option { color: #111; }
		/* Collapsed to a small tab, so it does not cover a game's HUD; opens on hover or focus */
		.demo-nav select { max-width: 0; padding: 0; opacity: 0; transition: max-width 0.15s, opacity 0.15s; }
		.demo-nav:hover select, .demo-nav:focus-within select { max-width: 260px; padding: 3px 4px; opacity: 1; }
	`;
	document.head.appendChild(style);

	const nav = document.createElement('nav');
	nav.className = 'demo-nav';

	const home = document.createElement('a');
	home.href = './index.html';
	home.textContent = '☰ Demos';
	nav.appendChild(home);

	const docs = document.createElement('a');
	docs.href = './docs.html';
	docs.textContent = 'Docs';
	nav.appendChild(docs);

	const select = document.createElement('select');
	select.setAttribute('aria-label', 'Switch demo');
	for (const demo of DEMOS) {
		const option = document.createElement('option');
		option.value = demo.key;
		option.textContent = `${demo.title} · ${demo.genre}`;
		option.selected = demo.key === current;
		select.appendChild(option);
	}
	select.addEventListener('change', () => { location.href = `./${select.value}.html`; });
	// Keys typed while the list has focus must not reach the game (and the other way round)
	select.addEventListener('keydown', e => e.stopPropagation());
	nav.appendChild(select);

	document.body.appendChild(nav);
}

createSwitcher();
