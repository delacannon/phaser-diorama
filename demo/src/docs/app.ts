// The documentation page: routing (`docs.html#/levels/tilesets`, `docs.html#/api/World.setTile`),
// the table of contents, the "on this page" outline, previous / next links and search.
// Content comes from three places, all static files next to the page:
//   docs/index.json      chapters, headings and API names (small, loaded first)
//   docs/guide/<id>.md   one Markdown file per chapter (loaded when opened)
//   docs/api.json        the API reference (loaded when an API page is opened)

import { type ApiData, type OutlineItem, renderApiIndex, renderSymbol, symbolOrder } from './api';
import { escapeHtml } from './highlight';
import { renderMarkdown } from './markdown';
import { ApiRefs, type DocsIndex } from './refs';

const SITE = 'PHASER-DIORAMA Docs';

const main = document.getElementById('content') as HTMLElement;
const sidebar = document.getElementById('sidebar') as HTMLElement;
const outlineBox = document.getElementById('outline') as HTMLElement;
const layout = document.querySelector('.layout') as HTMLElement;
const menuButton = document.getElementById('menu-button') as HTMLButtonElement;
const scrim = document.getElementById('scrim') as HTMLElement;
const searchInput = document.getElementById('search-input') as HTMLInputElement;
const searchList = document.getElementById('search-results') as HTMLUListElement;
const toast = document.getElementById('toast') as HTMLElement;

let index: DocsIndex;
let refs: ApiRefs;
let apiData: Promise<ApiData> | null = null;
const chapterCache = new Map<string, Promise<string>>();
/** What is shown right now: `guide:levels`, `api:World`, `home`... */
let currentPage = '';
/** Elements the outline follows while scrolling, in document order. */
let spyTargets: { id: string; link: HTMLAnchorElement }[] = [];

async function fetchText(url: string): Promise<string> {
	const res = await fetch(url);
	if (!res.ok) { throw new Error(`${url}: ${res.status}`); }
	return res.text();
}

function loadApi(): Promise<ApiData> {
	return (apiData ??= fetchText('./docs/api.json').then(text => JSON.parse(text) as ApiData));
}

function loadChapter(id: string): Promise<string> {
	let text = chapterCache.get(id);
	if (!text) { chapterCache.set(id, (text = fetchText(`./docs/guide/${id}.md`))); }
	return text;
}

// -----------------------------------------------------------------------------------
// Routes

interface Route {
	kind: 'home' | 'guide' | 'api-index' | 'api' | 'missing';
	/** Chapter id or exported name. */
	name: string;
	/** Heading slug, member name or `@group`. */
	anchor: string;
}

function parseRoute(hash: string): Route {
	const path = decodeURIComponent(hash.replace(/^#\/?/, '')).replace(/\/$/, '');
	if (!path) { return { kind: 'home', name: '', anchor: '' }; }
	const [first, ...rest] = path.split('/');
	if (first === 'api') {
		const target = rest.join('/');
		if (!target || target.startsWith('@')) { return { kind: 'api-index', name: '', anchor: target }; }
		const dot = target.indexOf('.');
		const name = dot < 0 ? target : target.slice(0, dot);
		if (!refs.get(name)) { return { kind: 'missing', name: target, anchor: '' }; }
		return { kind: 'api', name, anchor: dot < 0 ? '' : target.slice(dot + 1) };
	}
	if (index.guide.some(c => c.id === first)) { return { kind: 'guide', name: first, anchor: rest.join('/') }; }
	return { kind: 'missing', name: path, anchor: '' };
}

/** The element a route's anchor points at, if it exists on the rendered page. */
function anchorElement(route: Route): HTMLElement | null {
	if (!route.anchor) { return null; }
	const id = route.kind === 'api' ? `${route.name}.${route.anchor}` : route.anchor;
	return document.getElementById(id);
}

// -----------------------------------------------------------------------------------
// Pages

interface Rendered {
	page: HTMLElement;
	title: string;
	outline: OutlineItem[];
	/** Route prefix of the outline links: `#/levels/` or `#/api/`. */
	outlineBase: string;
	prev?: { href: string; title: string };
	next?: { href: string; title: string };
}

function element(html: string): HTMLElement {
	const t = document.createElement('template');
	t.innerHTML = html.trim();
	return t.content.firstElementChild as HTMLElement;
}

function renderHome(): Rendered {
	const page = element(`<article class="page prose">
		<h1>phaser-diorama</h1>
		<p class="lead"><strong>2D game logic, 3D view.</strong> A Phaser 4 scene plugin that shows tile based worlds in real 3D:
			textured floors, walls and ceilings, billboard sprites, heights, ramps, lights and fog, while your game keeps
			working with a flat tile map.</p>
		<p>This is the documentation of version ${escapeHtml(index.version)}: a guide to read from top to bottom, and an API
			reference generated from the sources. Every feature links to one of the <a href="./index.html">example games</a>
			that uses it.</p>
		<h2 id="guide">Guide</h2>
		<ul class="cards">${index.guide.map((c, i) => `<li><a href="#/${c.id}"><b>${i + 1}. ${escapeHtml(c.title)}</b><span>${escapeHtml(c.summary)}</span></a></li>`).join('')}</ul>
		<h2 id="api">API reference</h2>
		<ul class="cards">${index.api.map(g => `<li><a href="#/api/@${g.name}"><b>${g.name}</b><span>${escapeHtml(g.text)}</span></a></li>`).join('')}</ul>
	</article>`);
	const first = index.guide[0];
	return { page, title: '', outline: [], outlineBase: '', next: first && { href: `#/${first.id}`, title: first.title } };
}

async function renderGuide(id: string): Promise<Rendered> {
	const n = index.guide.findIndex(c => c.id === id);
	const chapter = index.guide[n];
	const page = element('<article class="page prose"></article>');
	renderMarkdown(await loadChapter(id), page, {
		refs, chapter: id, chapters: new Set(index.guide.map(c => c.id)), anchors: true
	});
	page.querySelector('h1 + p')?.classList.add('lead');

	const prev = index.guide[n - 1], next = index.guide[n + 1];
	return {
		page, title: chapter.title,
		outline: chapter.headings.map(h => ({ id: h.slug, text: h.text, sub: h.level === 3 })),
		outlineBase: `#/${id}/`,
		prev: prev ? { href: `#/${prev.id}`, title: prev.title } : { href: '#/', title: 'Overview' },
		next: next ? { href: `#/${next.id}`, title: next.title } : { href: '#/api', title: 'API reference' }
	};
}

async function renderApi(route: Route): Promise<Rendered | null> {
	const data = await loadApi();
	if (route.kind === 'api-index') {
		const last = index.guide[index.guide.length - 1];
		const order = symbolOrder(data);
		return {
			...renderApiIndex(data), outlineBase: '#/api/',
			prev: last && { href: `#/${last.id}`, title: last.title },
			next: { href: `#/api/${order[0]}`, title: order[0] }
		};
	}
	const out = renderSymbol(data, route.name, route.anchor || undefined, refs, () => { void navigate({ force: true, keepScroll: true }); });
	if (!out) { return null; }
	const order = symbolOrder(data);
	const n = order.indexOf(route.name);
	return {
		...out, outlineBase: '#/api/',
		prev: n > 0 ? { href: `#/api/${order[n - 1]}`, title: order[n - 1] } : { href: '#/api', title: 'API reference' },
		next: n < order.length - 1 ? { href: `#/api/${order[n + 1]}`, title: order[n + 1] } : undefined
	};
}

function renderMissing(name: string): Rendered {
	const page = element(`<article class="page prose"><h1>Not found</h1>
		<p>There is no page <code>${escapeHtml(name)}</code> in this documentation. It may have been renamed.</p>
		<p><a href="#/">To the overview</a></p></article>`);
	page.dataset.missing = 'true';
	return { page, title: 'Not found', outline: [], outlineBase: '' };
}

function pager(r: Rendered): HTMLElement | null {
	if (!r.prev && !r.next) { return null; }
	const nav = element('<nav class="pager" aria-label="Previous and next page"></nav>');
	if (r.prev) { nav.append(element(`<a class="prev" href="${r.prev.href}"><small>Previous</small>${escapeHtml(r.prev.title)}</a>`)); }
	if (r.next) { nav.append(element(`<a class="next" href="${r.next.href}"><small>Next</small>${escapeHtml(r.next.title)}</a>`)); }
	return nav;
}

// -----------------------------------------------------------------------------------
// Navigation

let navigation = 0;

/**
 * Shows the page of the current location.
 *
 * @param opts - `scrollY`: restore this scroll position (back / forward, reload);
 * `force`: render again even if the page is the one already shown; `keepScroll`: do not
 * scroll at all; `focus`: move the keyboard focus to the content (after following a link).
 */
async function navigate(opts: { scrollY?: number; force?: boolean; keepScroll?: boolean; focus?: boolean } = {}): Promise<void> {
	// A plain fragment such as `#content` is not a route: stay on the current page
	if (currentPage && location.hash && !location.hash.startsWith('#/')) { return; }
	const route = parseRoute(location.hash);
	const pageKey = `${route.kind}:${route.name}`;
	const turn = ++navigation;

	if (pageKey !== currentPage || opts.force) {
		let rendered: Rendered | null;
		try {
			if (route.kind === 'home') { rendered = renderHome(); }
			else if (route.kind === 'guide') { rendered = await renderGuide(route.name); }
			else if (route.kind === 'api' || route.kind === 'api-index') { rendered = await renderApi(route); }
			else { rendered = null; }
		}
		catch (error) {
			rendered = renderMissing(route.name);
			rendered.page.append(element(`<p class="error">Loading failed: ${escapeHtml(String((error as Error).message ?? error))}</p>`));
		}
		// A newer navigation has started while this one was loading
		if (turn !== navigation) { return; }
		rendered ??= renderMissing(route.name);

		const nav = pager(rendered);
		if (nav) { rendered.page.append(nav); }
		main.replaceChildren(rendered.page);
		currentPage = pageKey;
		document.title = rendered.title ? `${rendered.title} - ${SITE}` : `Documentation - ${SITE}`;
		buildOutline(rendered);
		markCurrent(route);
	}

	closeDrawer(false);
	for (const old of main.querySelectorAll('.is-target')) { old.classList.remove('is-target'); }
	const target = anchorElement(route);
	if (target?.classList.contains('member')) { target.classList.add('is-target'); }

	if (!opts.keepScroll) {
		if (opts.scrollY !== undefined) { window.scrollTo(0, opts.scrollY); }
		else if (target) { target.scrollIntoView(); }
		else { window.scrollTo(0, 0); }
	}
	if (opts.focus) { (target ?? main).setAttribute('tabindex', '-1'); (target ?? main).focus({ preventScroll: true }); }
	updateSpy();
}

function buildOutline(r: Rendered): void {
	spyTargets = [];
	outlineBox.replaceChildren();
	layout.classList.toggle('has-outline', r.outline.length > 1);
	if (r.outline.length < 2) { return; }
	const list = document.createElement('ul');
	for (const item of r.outline) {
		const a = document.createElement('a');
		a.textContent = item.text;
		a.className = [item.sub ? 'sub' : '', item.mono ? 'mono' : ''].join(' ').trim();
		if (item.id.startsWith('section-')) {
			// A section of an API page has no address of its own: just scroll there
			a.href = location.hash || '#/';
			a.addEventListener('click', event => {
				event.preventDefault();
				document.getElementById(item.id)?.scrollIntoView();
			});
		}
		else { a.href = r.outlineBase + item.id; }
		const li = document.createElement('li');
		li.append(a);
		list.append(li);
		spyTargets.push({ id: item.id, link: a });
	}
	const title = document.createElement('h2');
	title.textContent = 'On this page';
	outlineBox.append(title, list);
}

/** Marks the outline entry of the section that is being read. */
function updateSpy(): void {
	let active: HTMLAnchorElement | null = null;
	for (const t of spyTargets) {
		const node = document.getElementById(t.id);
		if (node && node.getBoundingClientRect().top <= 96) { active = t.link; }
		t.link.classList.remove('is-active');
	}
	(active ?? spyTargets[0]?.link)?.classList.add('is-active');
}

// -----------------------------------------------------------------------------------
// Table of contents

function buildSidebar(): void {
	const guide = index.guide.map(c => `<li><a href="#/${c.id}" data-page="guide:${c.id}">${escapeHtml(c.title)}</a></li>`).join('');
	const api = index.api.map(g => `<details data-group="${g.name}">
		<summary>${g.name}<span class="count">${g.symbols.length}</span></summary>
		<ul>${g.symbols.map(s => `<li><a href="#/api/${s.name}" data-page="api:${s.name}">${escapeHtml(s.name)}<span class="kind">${s.kind.slice(0, 5)}</span></a></li>`).join('')}</ul>
	</details>`).join('');
	sidebar.innerHTML = `<h2>Guide</h2><ul><li><a href="#/" data-page="home:">Overview</a></li>${guide}</ul>
		<h2>API reference</h2><ul><li><a href="#/api" data-page="api-index:">All exports</a></li></ul>${api}
		<h2>More</h2><ul><li><a href="./index.html">Example games</a></li></ul>`;
}

function markCurrent(route: Route): void {
	const key = `${route.kind}:${route.name}`;
	for (const a of sidebar.querySelectorAll<HTMLAnchorElement>('a[data-page]')) {
		const on = a.dataset.page === key;
		if (on) {
			a.setAttribute('aria-current', 'page');
			const group = a.closest('details');
			if (group) { group.open = true; }
			// Keep the entry in view without moving the page
			const top = a.offsetTop - sidebar.clientHeight / 2;
			if (a.offsetTop < sidebar.scrollTop || a.offsetTop > sidebar.scrollTop + sidebar.clientHeight - 48) { sidebar.scrollTop = Math.max(0, top); }
		}
		else { a.removeAttribute('aria-current'); }
	}
}

// The drawer of narrow screens
function drawerOpen(): boolean {
	return sidebar.classList.contains('is-open');
}

function openDrawer(): void {
	sidebar.classList.add('is-open');
	scrim.hidden = false;
	menuButton.setAttribute('aria-expanded', 'true');
	menuButton.setAttribute('aria-label', 'Close the table of contents');
	main.inert = true;
	(sidebar.querySelector<HTMLElement>('a[aria-current]') ?? sidebar.querySelector<HTMLElement>('a'))?.focus();
}

function closeDrawer(restoreFocus: boolean): void {
	if (!drawerOpen()) { return; }
	sidebar.classList.remove('is-open');
	scrim.hidden = true;
	menuButton.setAttribute('aria-expanded', 'false');
	menuButton.setAttribute('aria-label', 'Open the table of contents');
	main.inert = false;
	if (restoreFocus) { menuButton.focus(); }
}

// -----------------------------------------------------------------------------------
// Search: chapter titles, headings and the names of the API

interface SearchEntry {
	/** What is matched and shown. */
	text: string;
	/** A second text to match: the member name alone. */
	short: string;
	where: string;
	href: string;
	bonus: number;
}

let searchEntries: SearchEntry[] = [];
let searchHits: SearchEntry[] = [];
let searchSelected = -1;

function buildSearch(): void {
	searchEntries = [];
	for (const c of index.guide) {
		searchEntries.push({ text: c.title, short: '', where: 'Guide', href: `#/${c.id}`, bonus: 12 });
		for (const h of c.headings) {
			searchEntries.push({ text: h.text, short: '', where: `Guide / ${c.title}`, href: `#/${c.id}/${h.slug}`, bonus: 8 });
		}
	}
	for (const g of index.api) {
		for (const s of g.symbols) {
			searchEntries.push({ text: s.name, short: '', where: `API / ${g.name} / ${s.kind}`, href: `#/api/${s.name}`, bonus: s.internal ? -30 : 10 });
			for (const m of s.members) {
				searchEntries.push({ text: `${s.name}.${m}`, short: m, where: `API / ${g.name}`, href: `#/api/${s.name}.${m}`, bonus: m.startsWith('_') ? -30 : 0 });
			}
		}
	}
}

function score(entry: SearchEntry, q: string, words: string[]): number {
	const text = entry.text.toLowerCase(), short = entry.short.toLowerCase();
	let s = 0;
	if (text === q) { s = 100; }
	else if (short === q) { s = 95; }
	else if (text.startsWith(q)) { s = 80; }
	else if (short.startsWith(q)) { s = 75; }
	else {
		const at = text.indexOf(q);
		if (at > 0) {
			// The start of a word, also inside camelCase: "height" in setFloorHeight
			const boundary = /[\s./,-]/.test(text[at - 1]) || entry.text[at] !== text[at];
			s = boundary ? 60 : 40;
		}
		else if (words.length > 1 && words.every(w => text.includes(w))) { s = 30; }
	}
	return s ? s + entry.bonus - Math.min(entry.text.length, 40) / 10 : 0;
}

function mark(text: string, q: string): string {
	const at = text.toLowerCase().indexOf(q);
	if (at < 0) { return escapeHtml(text); }
	return `${escapeHtml(text.slice(0, at))}<mark>${escapeHtml(text.slice(at, at + q.length))}</mark>${escapeHtml(text.slice(at + q.length))}`;
}

function runSearch(): void {
	const q = searchInput.value.trim().toLowerCase();
	if (!q) { closeSearch(); return; }
	const words = q.split(/\s+/);
	searchHits = searchEntries
		.map(entry => ({ entry, s: score(entry, q, words) }))
		.filter(x => x.s > 0)
		.sort((a, b) => b.s - a.s)
		.slice(0, 12)
		.map(x => x.entry);
	searchSelected = searchHits.length ? 0 : -1;
	searchList.innerHTML = searchHits.length
		? searchHits.map((h, i) => `<li role="option" id="hit-${i}" data-i="${i}" aria-selected="${i === 0}"><span class="hit">${mark(h.text, q)}</span><span class="where">${escapeHtml(h.where)}</span></li>`).join('')
		: '<li class="none" role="option" aria-disabled="true">Nothing found. Search looks at chapter headings and API names.</li>';
	searchList.hidden = false;
	searchInput.setAttribute('aria-expanded', 'true');
	updateSelected();
}

function updateSelected(): void {
	for (const li of searchList.querySelectorAll<HTMLElement>('li[data-i]')) {
		const on = Number(li.dataset.i) === searchSelected;
		li.setAttribute('aria-selected', String(on));
		if (on) { li.scrollIntoView({ block: 'nearest' }); }
	}
	if (searchSelected >= 0) { searchInput.setAttribute('aria-activedescendant', `hit-${searchSelected}`); }
	else { searchInput.removeAttribute('aria-activedescendant'); }
}

function closeSearch(): void {
	searchList.hidden = true;
	searchInput.setAttribute('aria-expanded', 'false');
	searchInput.removeAttribute('aria-activedescendant');
	searchHits = [];
	searchSelected = -1;
}

function openHit(i: number): void {
	const hit = searchHits[i];
	if (!hit) { return; }
	searchInput.value = '';
	closeSearch();
	searchInput.blur();
	go(hit.href);
}

/** Follows a link of the page from code: like a click, the content gets the focus. */
function go(href: string): void {
	pendingFocus = true;
	if (location.hash === href) { void navigate({ focus: true }); pendingFocus = false; }
	else { location.hash = href; }
}

// -----------------------------------------------------------------------------------
// Events

/** True between a click on a link of the page and the navigation it causes. */
let pendingFocus = false;

function showToast(text: string): void {
	toast.textContent = text;
	toast.classList.add('is-on');
	window.setTimeout(() => toast.classList.remove('is-on'), 1400);
}

async function copy(text: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
	}
	catch {
		// No clipboard permission (or an insecure origin): the old way
		const area = document.createElement('textarea');
		area.value = text;
		area.style.position = 'fixed';
		area.style.opacity = '0';
		document.body.append(area);
		area.select();
		document.execCommand('copy');
		area.remove();
	}
	showToast('Copied');
}

function bindEvents(): void {
	// Back, forward and links: the scroll position of every history entry is kept in its state
	history.scrollRestoration = 'manual';
	window.addEventListener('popstate', event => {
		const y = (event.state as { y?: number } | null)?.y;
		void navigate({ scrollY: y, focus: pendingFocus && y === undefined });
		pendingFocus = false;
	});
	let ticking = false;
	window.addEventListener('scroll', () => {
		if (ticking) { return; }
		ticking = true;
		requestAnimationFrame(() => {
			ticking = false;
			history.replaceState({ y: window.scrollY }, '');
			updateSpy();
		});
	}, { passive: true });

	document.addEventListener('click', event => {
		const target = event.target as HTMLElement;
		const button = target.closest<HTMLElement>('.copy');
		if (button) { void copy(button.dataset.code ?? ''); return; }
		// The skip link moves the focus to the content without changing the address
		if (target.closest('a.skip')) {
			event.preventDefault();
			main.focus();
			return;
		}
		const link = target.closest<HTMLAnchorElement>('a[href^="#/"]');
		if (link && !event.defaultPrevented) {
			pendingFocus = true;
			// A link to where we are already (e.g. the same heading again) causes no navigation
			if (link.getAttribute('href') === location.hash) {
				event.preventDefault();
				void navigate({ focus: true });
				pendingFocus = false;
			}
		}
	});

	menuButton.addEventListener('click', () => { if (drawerOpen()) { closeDrawer(true); } else { openDrawer(); } });
	scrim.addEventListener('click', () => closeDrawer(true));

	searchInput.addEventListener('input', runSearch);
	searchInput.addEventListener('focus', () => { if (searchInput.value.trim()) { runSearch(); } });
	searchInput.addEventListener('blur', () => window.setTimeout(closeSearch, 120));
	searchInput.addEventListener('keydown', event => {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			if (!searchHits.length) { return; }
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			searchSelected = (searchSelected + step + searchHits.length) % searchHits.length;
			updateSelected();
		}
		else if (event.key === 'Enter') { event.preventDefault(); openHit(searchSelected); }
		else if (event.key === 'Escape') {
			if (searchInput.value) { searchInput.value = ''; closeSearch(); }
			else { searchInput.blur(); }
		}
	});
	// Keep the focus in the field while a result is clicked
	searchList.addEventListener('mousedown', event => event.preventDefault());
	searchList.addEventListener('click', event => {
		const li = (event.target as HTMLElement).closest<HTMLElement>('li[data-i]');
		if (li) { openHit(Number(li.dataset.i)); }
	});

	document.addEventListener('keydown', event => {
		const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as HTMLElement).tagName);
		if ((event.key === '/' && !typing) || (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey))) {
			event.preventDefault();
			closeDrawer(false);
			searchInput.focus();
			searchInput.select();
		}
		else if (event.key === 'Escape' && drawerOpen()) { closeDrawer(true); }
	});
	// Leaving the drawer with Tab closes it, so the focus never ends up behind it
	sidebar.addEventListener('focusout', event => {
		const to = event.relatedTarget as Node | null;
		if (drawerOpen() && to && !sidebar.contains(to) && to !== menuButton) { closeDrawer(false); }
	});
}

/** Starts the page. */
export async function start(): Promise<void> {
	try {
		index = JSON.parse(await fetchText('./docs/index.json')) as DocsIndex;
	}
	catch (error) {
		main.innerHTML = `<article class="page prose"><h1>Documentation</h1><p class="error">The documentation index could not be loaded
			(${escapeHtml(String((error as Error).message ?? error))}). The texts are also available as Markdown:
			<a href="./docs/guide/README.md">guide</a>, <a href="./docs/api/README.md">API reference</a>.</p></article>`;
		return;
	}
	refs = new ApiRefs(index);
	buildSidebar();
	buildSearch();
	bindEvents();
	// On a reload the scroll position of the entry is still in its state
	await navigate({ scrollY: (history.state as { y?: number } | null)?.y });
}
