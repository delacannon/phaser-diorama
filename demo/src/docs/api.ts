// Renders the pages of the API reference from docs/api.json, which is generated from the
// sources of the plugin by demo/scripts/docs-api.mjs.

import { escapeHtml, type IdentLinker } from './highlight';
import { codeBlock, renderMarkdown } from './markdown';
import { ApiRefs } from './refs';

/** A parsed JSDoc comment. */
interface ApiDoc {
	text: string;
	params?: { name: string; text: string }[];
	returns?: string;
	throws?: string[];
	listens?: string[];
	fires?: string[];
	default?: string;
	since?: string;
	override?: boolean;
	deprecated?: string | boolean;
}

/** A member of a class or interface. */
interface ApiMember {
	name: string;
	kind: 'property' | 'method' | 'accessor' | 'constructor' | 'index';
	signature: string;
	doc: ApiDoc;
	static?: boolean;
	readonly?: boolean;
	optional?: boolean;
	access?: string;
	internal?: boolean;
}

/** An exported name with everything known about it. */
export interface ApiSymbol {
	name: string;
	kind: string;
	signature: string;
	doc: ApiDoc;
	file: string;
	internal?: boolean;
	extends?: string;
	implements?: string;
	members?: ApiMember[];
}

/** docs/api.json. */
export interface ApiData {
	version: string;
	groups: { name: string; text: string; symbols: ApiSymbol[] }[];
}

/** An entry of the "on this page" outline. */
export interface OutlineItem {
	id: string;
	text: string;
	sub?: boolean;
	mono?: boolean;
}

/** Whether members marked `@internal` are listed. Kept while the page is open. */
let showInternal = false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (cls) { node.className = cls; }
	if (html !== undefined) { node.innerHTML = html; }
	return node;
}

/** Renders the text, parameters, return value etc. of a JSDoc comment. */
function renderDoc(doc: ApiDoc, refs: ApiRefs, self: string): HTMLElement {
	const box = el('div', 'doc');
	const md = (text: string): HTMLElement => {
		const part = el('div');
		renderMarkdown(text, part, { refs, self });
		return part;
	};
	if (doc.deprecated) { box.append(md(`**Deprecated.** ${doc.deprecated === true ? '' : doc.deprecated}`)); }
	if (doc.text) { box.append(...md(doc.text).childNodes); }
	if (doc.params?.length) {
		box.append(el('h4', '', 'Parameters'));
		const list = el('dl', 'params');
		for (const p of doc.params) {
			list.append(el('dt', '', escapeHtml(p.name)));
			const dd = el('dd');
			dd.append(...md(p.text).childNodes);
			list.append(dd);
		}
		box.append(list);
	}
	if (doc.returns) { box.append(el('h4', '', 'Returns'), ...md(doc.returns).childNodes); }
	if (doc.throws?.length) {
		box.append(el('h4', '', 'Throws'));
		for (const t of doc.throws) { box.append(...md(t).childNodes); }
	}
	if (doc.default !== undefined) { box.append(el('h4', '', 'Default'), ...md(`\`${doc.default}\``).childNodes); }
	const events = [...(doc.listens ?? []).map(e => `Listens to \`${e}\``), ...(doc.fires ?? []).map(e => `Fires \`${e}\``)];
	if (events.length) { box.append(el('h4', '', 'Events'), ...md(events.map(e => `- ${e}`).join('\n')).childNodes); }
	return box;
}

/** Links the names of exported types inside a signature. */
function typeLinker(refs: ApiRefs, self: string): IdentLinker {
	return (name, previous) => (previous !== '.' && name !== self && refs.get(name) ? `#/api/${name}` : null);
}

const SECTIONS: { title: string; test: (m: ApiMember) => boolean }[] = [
	{ title: 'Constructor', test: m => m.kind === 'constructor' },
	{ title: 'Static members', test: m => !!m.static },
	{ title: 'Properties', test: m => !m.static && (m.kind === 'property' || m.kind === 'accessor' || m.kind === 'index') },
	{ title: 'Methods', test: m => !m.static && m.kind === 'method' }
];

/**
 * Renders the page of one exported name.
 *
 * @param data - The reference.
 * @param name - The exported name.
 * @param member - A member to show; internal members are switched on if it is one.
 * @param refs - Resolver for links.
 * @param rerender - Called when the "internal members" switch changes.
 *
 * @returns The page and its outline, or null if there is no such name.
 */
export function renderSymbol(
	data: ApiData, name: string, member: string | undefined, refs: ApiRefs, rerender: () => void
): { page: HTMLElement; outline: OutlineItem[]; title: string } | null {
	const group = data.groups.find(g => g.symbols.some(s => s.name === name));
	const symbol = group?.symbols.find(s => s.name === name);
	if (!group || !symbol) { return null; }

	const members = symbol.members ?? [];
	if (member && members.some(m => m.name === member && m.internal)) { showInternal = true; }

	const page = el('article', 'page prose api');
	const outline: OutlineItem[] = [];
	page.append(el('p', 'crumbs', `<a href="#/api">API reference</a> / <a href="#/api/@${group.name}">${group.name}</a>`));
	const h1 = el('h1', '', escapeHtml(symbol.name));
	h1.append(el('span', 'badge', symbol.kind));
	if (symbol.internal) { h1.append(el('span', 'badge internal', 'internal')); }
	page.append(h1);

	const meta = [`Defined in <code>${escapeHtml(symbol.file)}</code>`];
	if (symbol.doc.since) { meta.push(`since ${escapeHtml(symbol.doc.since)}`); }
	page.append(el('p', 'api-meta', meta.join(' &middot; ')));
	page.append(codeBlock(symbol.signature, 'ts', typeLinker(refs, symbol.name)));
	page.append(renderDoc(symbol.doc, refs, `#/api/${symbol.name}`));

	const internalCount = members.filter(m => m.internal).length;
	if (internalCount) {
		const label = el('label', 'toggle');
		const box = el('input');
		box.type = 'checkbox';
		box.checked = showInternal;
		box.addEventListener('change', () => { showInternal = box.checked; rerender(); });
		label.append(box, `Show the ${internalCount} internal member${internalCount > 1 ? 's' : ''} (used by the plugin itself)`);
		page.append(label);
	}

	const visible = members.filter(m => showInternal || !m.internal);
	for (const section of SECTIONS) {
		const list = visible.filter(section.test);
		if (!list.length) { continue; }
		const id = `section-${section.title.toLowerCase().replace(/\s/g, '-')}`;
		const h2 = el('h2', '', section.title);
		h2.id = id;
		page.append(h2);
		outline.push({ id, text: section.title });
		for (const m of list) {
			const id = `${symbol.name}.${m.name}`;
			const card = el('section', `member${m.internal ? ' is-internal' : ''}`);
			card.id = id;
			const h3 = el('h3', '', escapeHtml(m.kind === 'constructor' ? 'constructor' : m.name) + (m.kind === 'method' ? '()' : ''));
			for (const [on, text] of [[m.static, 'static'], [m.readonly, 'readonly'], [m.optional, 'optional'], [m.access === 'protected', 'protected']] as const) {
				if (on) { h3.append(el('span', 'badge', text)); }
			}
			if (m.internal) { h3.append(el('span', 'badge internal', 'internal')); }
			const a = el('a', 'anchor', '#');
			a.href = `#/api/${id}`;
			a.setAttribute('aria-label', `Link to ${id}`);
			h3.append(a);
			card.append(h3, codeBlock(m.signature, 'ts', typeLinker(refs, symbol.name)), renderDoc(m.doc, refs, `#/api/${id}`));
			page.append(card);
			outline.push({ id, text: m.name, sub: true, mono: true });
		}
	}
	return { page, outline, title: symbol.name };
}

/**
 * Renders the overview of the reference: every group with its exported names.
 *
 * @param data - The reference.
 *
 * @returns The page and its outline.
 */
export function renderApiIndex(data: ApiData): { page: HTMLElement; outline: OutlineItem[]; title: string } {
	const page = el('article', 'page prose api');
	const outline: OutlineItem[] = [];
	page.append(el('h1', '', 'API reference'));
	page.append(el('p', 'lead', `Everything <code>phaser-diorama</code> ${escapeHtml(data.version)} exports, grouped like the folders of its sources. ` +
		'This reference is generated from the JSDoc comments of the sources.'));
	for (const group of data.groups) {
		const h2 = el('h2', '', escapeHtml(group.name));
		h2.id = `@${group.name}`;
		page.append(h2, el('p', '', escapeHtml(group.text) + '.'));
		outline.push({ id: h2.id, text: group.name });
		const list = el('ul', 'symbol-list');
		for (const s of group.symbols) {
			list.append(el('li', '', `<a href="#/api/${s.name}">${escapeHtml(s.name)} <small>${s.kind}</small></a>`));
		}
		page.append(list);
	}
	return { page, outline, title: 'API reference' };
}

/** The exported names in reading order, for the previous / next links. */
export function symbolOrder(data: ApiData): string[] {
	return data.groups.flatMap(g => g.symbols.map(s => s.name));
}
