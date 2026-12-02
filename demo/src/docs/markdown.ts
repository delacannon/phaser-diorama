// Markdown to DOM, for guide chapters and for the JSDoc texts of the API reference. The
// Markdown is plain (it has to read well on GitHub, too); everything the page adds -
// anchors, links to the API, copy buttons, highlighting - is done here on the parsed DOM.

import { Marked } from 'marked';
import { escapeHtml, highlight, type IdentLinker } from './highlight';
import { ApiRefs, slugify } from './refs';

const marked = new Marked({ gfm: true });

/** Options of `renderMarkdown()`. */
export interface RenderOptions {
	/** Resolves names in code spans to the API reference. */
	refs: ApiRefs;
	/** The chapter the text belongs to; links and heading anchors are relative to it. */
	chapter?: string;
	/** Names of chapters that exist, to recognize links between them. */
	chapters?: ReadonlySet<string>;
	/** A reference that should not be linked: the entry that is being described. */
	self?: string;
	/** Give headings an id and a link to themselves. Default false. */
	anchors?: boolean;
}

/**
 * Wraps a block of code: highlighted, with its language as a label and a copy button.
 *
 * @param code - The source.
 * @param lang - Language of the code fence.
 * @param link - Optional. Links identifiers (type names in signatures).
 *
 * @returns The element.
 */
export function codeBlock(code: string, lang: string, link?: IdentLinker): HTMLElement {
	const box = document.createElement('div');
	box.className = 'codeblock';
	const label = lang && lang !== 'text' ? `<span class="lang">${escapeHtml(lang)}</span>` : '';
	box.innerHTML = `${label}<pre tabindex="0"><code>${highlight(code, lang, link)}</code></pre>` +
		'<button class="copy" type="button">Copy</button>';
	box.querySelector('pre')!.setAttribute('aria-label', `${lang || 'Code'} sample`);
	box.querySelector('button')!.dataset.code = code;
	return box;
}

/**
 * Rewrites the target of a link written for GitHub into one that works on the page.
 *
 * @param href - The link as written in the Markdown file.
 * @param opts - The chapter the link is in.
 *
 * @returns What to do with the link: a new `href`, plus `external` or `demo` to style it;
 * or `text: true` if the target does not exist on the site (a source file).
 */
export function rewriteLink(href: string, opts: RenderOptions): { href?: string; external?: boolean; demo?: boolean; text?: boolean } {
	if (/^(https?:)?\/\//.test(href) || href.startsWith('mailto:')) { return { href, external: true }; }
	if (href.startsWith('#/')) { return { href }; }
	if (href.startsWith('#')) { return { href: `#/${opts.chapter ?? ''}/${href.slice(1)}` }; }
	const [path, hash] = href.split('#');
	// Another chapter: ./levels.md#tilesets
	let m = path.match(/^(?:\.\/)?([\w-]+)\.md$/);
	if (m) {
		if (m[1] === 'README') { return { href: '#/' }; }
		return { href: `#/${m[1]}${hash ? `/${hash}` : ''}` };
	}
	// The Markdown edition of the reference: ../api/README.md, ../api/world.md,
	// ../api/world.md#worldsetfloorheight (GitHub's anchor of "World.setFloorHeight")
	m = path.match(/^(?:\.\.\/)+api\/([\w-]+)\.md$/);
	if (m) {
		const ref = hash ? opts.refs.fromSlug(hash) : null;
		if (ref) { return { href: ApiRefs.href(ref) }; }
		return { href: m[1] === 'README' ? '#/api' : `#/api/@${m[1]}` };
	}
	// An example game: ../../../slopes.html
	m = path.match(/^(?:\.\.\/)+([\w-]+\.html)$/);
	if (m) { return { href: `./${m[1]}`, demo: true }; }
	// Sources are not part of the site
	return { text: true };
}

/**
 * Renders Markdown into a container.
 *
 * @param source - The Markdown text.
 * @param into - The element to fill. Its content is replaced.
 * @param opts - Link context.
 */
export function renderMarkdown(source: string, into: HTMLElement, opts: RenderOptions): void {
	into.innerHTML = marked.parse(source, { async: false });

	// Headings: anchors
	if (opts.anchors) {
		const used = new Map<string, number>();
		for (const h of into.querySelectorAll<HTMLElement>('h2, h3')) {
			let slug = slugify(h.textContent ?? '');
			const n = used.get(slug) ?? 0;
			used.set(slug, n + 1);
			if (n) { slug = `${slug}-${n}`; }
			h.id = slug;
			h.dataset.outline = h.textContent ?? '';
			const a = document.createElement('a');
			a.className = 'anchor';
			a.href = `#/${opts.chapter ?? ''}/${slug}`;
			a.textContent = '#';
			a.setAttribute('aria-label', `Link to the section "${h.textContent}"`);
			h.append(a);
		}
	}

	// Code blocks
	for (const code of into.querySelectorAll<HTMLElement>('pre > code')) {
		const lang = /language-(\S+)/.exec(code.className)?.[1] ?? '';
		code.parentElement!.replaceWith(codeBlock((code.textContent ?? '').replace(/\n$/, ''), lang));
	}

	// Links
	for (const a of into.querySelectorAll<HTMLAnchorElement>('a[href]:not(.anchor)')) {
		const to = rewriteLink(a.getAttribute('href') ?? '', opts);
		if (to.text) {
			const span = document.createElement('span');
			span.className = 'src-path';
			span.append(...a.childNodes);
			a.replaceWith(span);
			continue;
		}
		a.setAttribute('href', to.href!);
		if (to.external) { a.target = '_blank'; a.rel = 'noopener'; }
		if (to.demo) { a.classList.add('demo-link'); }
	}

	// Names of the API in code spans become links to the reference
	for (const code of into.querySelectorAll<HTMLElement>('code')) {
		if (code.closest('pre, a')) { continue; }
		const ref = opts.refs.resolve(code.textContent ?? '');
		if (!ref || ref === 'unknown') { continue; }
		const href = ApiRefs.href(ref);
		if (href === opts.self) { continue; }
		const a = document.createElement('a');
		a.href = href;
		code.replaceWith(a);
		a.append(code);
	}

	// Tables scroll on their own when they are wider than the column
	for (const table of into.querySelectorAll('table')) {
		// Labels for the stacked layout of narrow screens, where every row becomes a card
		const labels = [...table.querySelectorAll('thead th')].map(th => th.textContent?.trim() ?? '');
		for (const row of table.querySelectorAll('tbody tr')) {
			[...row.children].forEach((cell, i) => { if (labels[i]) { cell.setAttribute('data-label', labels[i]); } });
		}
		const wrap = document.createElement('div');
		wrap.className = 'table-wrap';
		wrap.tabIndex = 0;
		wrap.setAttribute('role', 'region');
		wrap.setAttribute('aria-label', 'Table');
		table.replaceWith(wrap);
		wrap.append(table);
	}
}
