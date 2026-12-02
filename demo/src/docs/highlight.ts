// A tiny syntax highlighter for the languages used in the documentation: TypeScript /
// JavaScript, HTML (with inline scripts), shell and JSON. It works on tokens found by
// one regular expression per language; good enough for documentation samples and a few
// hundred bytes instead of a library.

/** Escapes text for use in HTML. */
export function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Turns an identifier into a link target, or returns null to leave it as it is. Used by
 * the API reference to link type names in signatures.
 */
export type IdentLinker = (name: string, previous: string) => string | null;

const TS_KEYWORDS = new Set((
	'abstract as async await break case catch class const constructor continue declare default delete do else enum export extends ' +
	'false finally for from function get if implements import in instanceof interface is keyof let new null of override private ' +
	'protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while yield'
).split(' '));

const TS_TYPES = new Set('any boolean never number object string symbol unknown bigint'.split(' '));

// 1 comment, 2 string, 3 number, 4 identifier
const TS_TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|(\b0x[\da-fA-F]+\b|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)|([A-Za-z_$][\w$]*)/g;

function span(cls: string, text: string): string {
	return `<span class="tok-${cls}">${escapeHtml(text)}</span>`;
}

function highlightTs(code: string, link?: IdentLinker): string {
	let out = '';
	let last = 0;
	for (const m of code.matchAll(TS_TOKEN)) {
		const index = m.index ?? 0;
		out += escapeHtml(code.slice(last, index));
		last = index + m[0].length;
		if (m[1]) { out += span('comment', m[1]); }
		else if (m[2]) { out += span('string', m[2]); }
		else if (m[3]) { out += span('number', m[3]); }
		else {
			const word = m[4];
			const previous = code.slice(0, index).trimEnd().slice(-1);
			const next = code.slice(last).trimStart()[0];
			let cls = '';
			if (previous !== '.' && TS_KEYWORDS.has(word) && next !== ':' ) { cls = 'keyword'; }
			else if (TS_TYPES.has(word) && previous !== '.') { cls = 'type'; }
			else if (/^[A-Z]/.test(word) && !/^[A-Z\d_]+$/.test(word)) { cls = 'type'; }
			else if (next === '(') { cls = 'fn'; }
			const html = cls ? span(cls, word) : escapeHtml(word);
			const href = link?.(word, previous);
			out += href ? `<a href="${escapeHtml(href)}">${html}</a>` : html;
		}
	}
	return out + escapeHtml(code.slice(last));
}

function highlightHtml(code: string): string {
	let out = '';
	let last = 0;
	// 1 comment, 2 script element (open tag, body, close tag), 3 any other tag
	const token = /(<!--[\s\S]*?-->)|(<script\b[^>]*>)([\s\S]*?)(<\/script>)|(<\/?[A-Za-z][^>]*>)/g;
	const tag = (text: string): string => text.replace(
		/^(<\/?)([\w-]+)([\s\S]*?)(\/?>)$/,
		(_all, open: string, name: string, attrs: string, close: string) => escapeHtml(open) + span('tag', name) +
			attrs.replace(/([\w:-]+)(=)("[^"]*"|'[^']*')?|[^\w]+/g, (part: string, attr?: string, eq?: string, value?: string) =>
				attr ? span('attr', attr) + (eq ?? '') + (value ? span('string', value) : '') : escapeHtml(part)) +
			escapeHtml(close)
	);
	for (const m of code.matchAll(token)) {
		const index = m.index ?? 0;
		out += escapeHtml(code.slice(last, index));
		last = index + m[0].length;
		if (m[1]) { out += span('comment', m[1]); }
		else if (m[2]) { out += tag(m[2]) + highlightTs(m[3]) + tag(m[4]); }
		else { out += tag(m[5]); }
	}
	return out + escapeHtml(code.slice(last));
}

function highlightShell(code: string): string {
	return code.split('\n').map(line => {
		const hash = line.search(/(^|\s)#/);
		const text = hash >= 0 ? line.slice(0, hash) : line;
		const comment = hash >= 0 ? line.slice(hash) : '';
		const html = escapeHtml(text)
			.replace(/^(\s*)([\w./-]+)/, (_all, lead: string, cmd: string) => `${lead}<span class="tok-fn">${cmd}</span>`)
			.replace(/(\s)(--?[\w-]+)/g, '$1<span class="tok-attr">$2</span>');
		return html + (comment ? span('comment', comment) : '');
	}).join('\n');
}

function highlightJson(code: string): string {
	return escapeHtml(code)
		.replace(/(&quot;(?:\\.|(?!&quot;).)*&quot;)(\s*:)?/g, (_all, str: string, colon?: string) =>
			colon ? `<span class="tok-attr">${str}</span>${colon}` : `<span class="tok-string">${str}</span>`)
		.replace(/\b(-?\d+(?:\.\d+)?|true|false|null)\b/g, '<span class="tok-number">$1</span>');
}

/**
 * Highlights source code.
 *
 * @param code - The source.
 * @param lang - The language as written after the code fence: `ts`, `js`, `html`, `sh`,
 * `json`; anything else is only escaped.
 * @param link - Optional. Links identifiers of TypeScript code.
 *
 * @returns HTML for the inside of a `<code>` element.
 */
export function highlight(code: string, lang: string, link?: IdentLinker): string {
	switch (lang) {
		case 'ts': case 'typescript': case 'js': case 'javascript': return highlightTs(code, link);
		case 'html': return highlightHtml(code);
		case 'sh': case 'bash': case 'shell': return highlightShell(code);
		case 'json': return highlightJson(code);
		default: return escapeHtml(code);
	}
}
