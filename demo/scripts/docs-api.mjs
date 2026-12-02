// Generates the API reference of phaser-diorama from its sources.
//
//   pnpm --filter demo docs:api          writes public/docs/api.json, public/docs/index.json
//                                        and public/docs/api/*.md
//   pnpm --filter demo docs:api --check  additionally fails if the reference does not
//                                        list every export of src/index.ts exactly once
//
// How: the TypeScript compiler emits the declaration files (.d.ts) of the plugin into a
// cache folder; they hold every signature with its inferred type and its JSDoc comment,
// without any code. A small, tolerant parser reads them (TypeDoc does not run on
// TypeScript 7). The list of what is public comes from the barrel files (index.d.ts).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const demoDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(demoDir, '../packages/diorama');
const dtsDir = join(demoDir, 'node_modules/.cache/diorama-dts');
const outDir = join(demoDir, 'public/docs');
const guideDir = join(outDir, 'guide');

/** Order and titles of the groups; the keys are the folders of `src`. */
const GROUPS = ['plugin', 'world', 'entities', 'renderer', 'hud', 'display', 'animations', 'time', 'math', 'tilemaps'];

// ---------------------------------------------------------------------------------
// 1. Declarations

function emitDeclarations() {
	rmSync(dtsDir, { recursive: true, force: true });
	mkdirSync(dtsDir, { recursive: true });
	execFileSync('pnpm', ['exec', 'tsc', '-p', join(pkgDir, 'tsconfig.build.json'), '--outDir', dtsDir], {
		cwd: demoDir, stdio: 'inherit'
	});
}

// ---------------------------------------------------------------------------------
// 2. A tolerant splitter for declaration files

/**
 * Splits declaration source into statements (or the body of a class into members). A
 * statement ends at a `;` outside of all brackets, or, for a class or interface, at
 * its closing brace. The JSDoc block right before a statement is returned with it.
 */
function splitStatements(src) {
	const items = [];
	let doc = null, start = -1, depth = 0;
	const flush = end => {
		const text = src.slice(start, end).trim();
		if (text) { items.push({ doc, text }); }
		doc = null; start = -1;
	};
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (c === '/' && src[i + 1] === '*') {
			const end = src.indexOf('*/', i + 2);
			if (depth === 0 && start < 0 && src[i + 2] === '*') { doc = src.slice(i, end + 2); }
			i = end + 1;
			continue;
		}
		if (c === '/' && src[i + 1] === '/') {
			i = src.indexOf('\n', i);
			if (i < 0) { break; }
			continue;
		}
		if (/\s/.test(c)) { continue; }
		if (start < 0) { start = i; }
		if (c === '\'' || c === '"' || c === '`') {
			i++;
			while (i < src.length && src[i] !== c) { if (src[i] === '\\') { i++; } i++; }
			continue;
		}
		if (c === '{' || c === '(' || c === '[') { depth++; }
		else if (c === '}' || c === ')' || c === ']') {
			depth--;
			if (depth === 0 && c === '}' && /^(export\s+)?(declare\s+)?(abstract\s+)?(class|interface)\s/.test(src.slice(start, start + 60))) {
				flush(i + 1);
			}
		}
		else if (c === ';' && depth === 0) { flush(i); }
	}
	return items;
}

/** Removes the common indentation of a multi line declaration and tidies it up. */
function tidy(text) {
	const lines = text.replace(/\r/g, '').split('\n');
	const rest = lines.slice(1).filter(l => l.trim());
	const indent = rest.length ? Math.min(...rest.map(l => l.match(/^\s*/)[0].length)) : 0;
	return [lines[0], ...lines.slice(1).map(l => l.slice(indent))].join('\n').replace(/ {4}/g, '\t').trim();
}

/** Removes the comments inside a declaration (e.g. the JSDoc of members of an object type). */
function stripComments(text) {
	return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\n/gm, '').replace(/\(\s*\n\s*/g, '(').replace(/,\s*\n(?=[^{}]*\))/g, ', ').replace(/,[ \t]{2,}/g, ', ');
}

/** Parses a JSDoc block into its description and tags. */
function parseDoc(raw) {
	const doc = { text: '', params: [], returns: '', throws: [], listens: [], fires: [] };
	if (!raw) { return { text: '' }; }
	const lines = raw.replace(/^\/\*\*/, '').replace(/\*\/$/, '').split('\n')
		.map(l => l.replace(/^\s*\* ?/, '').replace(/\s+$/, ''));
	let tag = null, buf = [];
	let fence = false;
	const flush = () => {
		const text = buf.join('\n').trim();
		buf = [];
		if (tag === null || tag === 'classdesc') { if (text) { doc.text = doc.text ? `${doc.text}\n\n${text}` : text; } }
		else if (tag === 'param') {
			const m = text.match(/^(?:\{[^}]*\}\s*)?(\[?[\w$.]+\]?)\s*(?:-\s*)?([\s\S]*)$/);
			if (m) { doc.params.push({ name: m[1], text: m[2].trim() }); }
		}
		else if (tag === 'returns' || tag === 'return') { doc.returns = text; }
		else if (tag === 'throws') { doc.throws.push(text); }
		else if (tag === 'listens') { doc.listens.push(text); }
		else if (tag === 'fires') { doc.fires.push(text); }
		else if (tag === 'default') { doc.default = text; }
		else if (tag === 'since') { doc.since = text; }
		else if (tag === 'internal') { doc.internal = true; }
		else if (tag === 'override') { doc.override = true; }
		else if (tag === 'deprecated') { doc.deprecated = text || true; }
		else { (doc.other ??= []).push({ tag, text }); }
	};
	for (const line of lines) {
		if (line.trimStart().startsWith('```')) { fence = !fence; }
		const m = !fence && line.match(/^@(\w+)\s?(.*)$/);
		if (m) { flush(); tag = m[1]; buf = [m[2]]; }
		else { buf.push(line); }
	}
	flush();
	for (const key of ['params', 'throws', 'listens', 'fires']) { if (!doc[key].length) { delete doc[key]; } }
	if (!doc.returns) { delete doc.returns; }
	return doc;
}

const MODIFIER = /^(public|private|protected|static|readonly|declare|abstract|override)\s+/;

/** Parses one member of a class or interface body. */
function parseMember(item, owner) {
	let text = stripComments(item.text);
	const mods = new Set();
	for (let m; (m = text.match(MODIFIER));) { mods.add(m[1]); text = text.slice(m[0].length); }
	const member = {
		name: '', kind: 'property', signature: '', doc: parseDoc(item.doc)
	};
	if (mods.has('static')) { member.static = true; }
	if (mods.has('readonly')) { member.readonly = true; }
	if (mods.has('protected')) { member.access = 'protected'; }
	if (mods.has('private')) { member.access = 'private'; }
	if (member.doc.internal) { member.internal = true; delete member.doc.internal; }

	let m;
	if ((m = text.match(/^(get|set)\s+([\w$]+)\s*\(/))) {
		member.kind = 'accessor';
		member.name = m[2];
		member.accessor = m[1];
	}
	else if (/^constructor\s*\(/.test(text)) {
		member.kind = 'constructor';
		member.name = 'constructor';
		text = text.replace(/^constructor/, `new ${owner}`);
	}
	else if (/^new\s*\(/.test(text)) {
		member.kind = 'constructor';
		member.name = 'constructor';
	}
	else if (/^\[/.test(text)) {
		member.kind = 'index';
		member.name = '[index]';
	}
	else if ((m = text.match(/^([\w$]+)\??\s*(<[^(]*>)?\s*\(/))) {
		member.kind = 'method';
		member.name = m[1];
	}
	else if ((m = text.match(/^([\w$]+)(\??)/))) {
		member.name = m[1];
		if (m[2]) { member.optional = true; }
	}
	const prefix = [...mods].filter(x => x === 'static' || x === 'readonly' || x === 'protected' || x === 'abstract');
	member.signature = tidy([...prefix, text].join(' '));
	return member;
}

/** Parses the members of a class or interface body; private ones are left out. */
function parseMembers(body, owner) {
	const members = [];
	for (const item of splitStatements(body)) {
		const member = parseMember(item, owner);
		if (member.access === 'private' || !member.name) { continue; }
		// A getter and its setter are one member
		const twin = member.kind === 'accessor' && members.find(x => x.kind === 'accessor' && x.name === member.name && !!x.static === !!member.static);
		if (twin) {
			twin.signature += `\n${member.signature}`;
			if (!twin.doc.text) { twin.doc = member.doc; }
			twin.accessor = 'get/set';
			continue;
		}
		members.push(member);
	}
	// A constructor parameter that is also a property (`constructor(readonly key: string)`)
	// has no comment of its own; its description is the one of the parameter
	const ctor = members.find(x => x.kind === 'constructor');
	for (const member of members) {
		const param = !member.doc.text && member.kind === 'property' && ctor?.doc.params?.find(p => p.name === member.name);
		if (param) { member.doc = { text: param.text }; }
	}
	return members;
}

/** Parses the exported declarations of one file, by name. */
function parseFile(file) {
	const symbols = new Map();
	for (const item of splitStatements(readFileSync(file, 'utf8'))) {
		let text = item.text;
		if (!/^export\s/.test(text) || /^export\s*\{/.test(text) || /^export\s*\*/.test(text)) { continue; }
		text = text.replace(/^export\s+/, '').replace(/^declare\s+/, '');
		const doc = parseDoc(item.doc);
		const symbol = { name: '', kind: '', signature: '', doc };
		let m;
		if ((m = text.match(/^(abstract\s+)?(class|interface)\s+([\w$]+)/))) {
			symbol.kind = m[2];
			symbol.name = m[3];
			const open = text.indexOf('{');
			const header = text.slice(0, open).trim();
			symbol.signature = header.replace(/\s+/g, ' ');
			const ext = header.match(/\sextends\s+(.+?)(?=\simplements\s|$)/);
			const impl = header.match(/\simplements\s+(.+)$/);
			if (ext) { symbol.extends = ext[1].trim(); }
			if (impl) { symbol.implements = impl[1].trim(); }
			symbol.members = parseMembers(text.slice(open + 1, text.lastIndexOf('}')), symbol.name);
		}
		else if ((m = text.match(/^type\s+([\w$]+)/))) {
			symbol.kind = 'type';
			symbol.name = m[1];
			symbol.signature = tidy(stripComments(text));
		}
		else if ((m = text.match(/^function\s+([\w$]+)/))) {
			symbol.kind = 'function';
			symbol.name = m[1];
			symbol.signature = tidy(stripComments(text));
		}
		else if ((m = text.match(/^(?:const|let|var)\s+([\w$]+)/))) {
			symbol.kind = 'constant';
			symbol.name = m[1];
			symbol.signature = tidy(stripComments(text));
		}
		else { continue; }
		if (doc.internal) { symbol.internal = true; delete doc.internal; }
		symbols.set(symbol.name, symbol);
	}
	return symbols;
}

// ---------------------------------------------------------------------------------
// 3. The public exports, followed through the barrel files

/** Returns `[{ name, file }]` for everything a declaration barrel exports. */
function resolveExports(file) {
	const out = [];
	const src = readFileSync(file, 'utf8');
	const dir = dirname(file);
	const target = spec => join(dir, spec.replace(/\.js$/, '.d.ts'));
	for (const m of src.matchAll(/export\s*\*\s*from\s*['"]([^'"]+)['"]/g)) {
		out.push(...resolveExports(target(m[1])));
	}
	for (const m of src.matchAll(/export\s*(type\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
		const from = target(m[3]);
		for (const part of m[2].split(',')) {
			const name = part.trim().replace(/^type\s+/, '');
			if (!name) { continue; }
			const [orig, alias] = name.split(/\s+as\s+/);
			if (/index\.d\.ts$/.test(from)) {
				const hit = resolveExports(from).find(e => e.name === orig);
				if (hit) { out.push({ ...hit, name: alias ?? orig }); }
			}
			else { out.push({ name: alias ?? orig, orig, file: from }); }
		}
	}
	return out;
}

/** The names exported by the SOURCE barrels: an independent list for the coverage check. */
function sourceExportNames(file) {
	const names = [];
	const src = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
	for (const m of src.matchAll(/export\s*\*\s*from\s*['"]([^'"]+)['"]/g)) {
		names.push(...sourceExportNames(join(dirname(file), m[1].replace(/\.js$/, '.ts'))));
	}
	for (const m of src.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)) {
		for (const part of m[1].split(',')) {
			const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop();
			if (name) { names.push(name); }
		}
	}
	return names;
}

// ---------------------------------------------------------------------------------
// 4. Build the reference

function buildApi() {
	const parsed = new Map();
	const groups = GROUPS.map(name => ({ name, text: '', symbols: [] }));
	for (const group of groups) {
		// The first comment line of the source barrel describes the folder
		const barrel = readFileSync(join(pkgDir, 'src', group.name, 'index.ts'), 'utf8');
		const m = barrel.match(/^\/\/\s*[\w ]+?:\s*(.+)$/m);
		group.text = m ? m[1].trim().replace(/^./, c => c.toUpperCase()) : '';
	}

	const missing = [];
	for (const exp of resolveExports(join(dtsDir, 'index.d.ts'))) {
		if (!parsed.has(exp.file)) { parsed.set(exp.file, parseFile(exp.file)); }
		const symbol = parsed.get(exp.file).get(exp.orig ?? exp.name);
		if (!symbol) { missing.push(exp.name); continue; }
		const rel = relative(dtsDir, exp.file).replace(/\\/g, '/');
		const folder = rel.includes('/') ? rel.split('/')[0] : 'plugin';
		const group = groups.find(g => g.name === folder);
		if (!group) { throw new Error(`docs-api: no group for ${rel}; add the folder to GROUPS`); }
		group.symbols.push({ ...symbol, name: exp.name, file: `src/${rel.replace(/\.d\.ts$/, '.ts')}` });
	}
	if (missing.length) { throw new Error(`docs-api: could not parse the declaration of: ${missing.join(', ')}`); }

	const order = { class: 0, interface: 1, type: 2, function: 3, constant: 4 };
	for (const group of groups) {
		group.symbols.sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
	}
	const version = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).version;
	return { version, groups };
}

// ---------------------------------------------------------------------------------
// 5. The index of the guide (chapters and their headings), for navigation and search

/** GitHub style anchor of a heading. */
export function slugify(text) {
	return text.toLowerCase().replace(/`/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
}

function buildGuideIndex() {
	const readme = readFileSync(join(guideDir, 'README.md'), 'utf8');
	const chapters = [];
	for (const m of readme.matchAll(/^\d+\.\s+\[([^\]]+)\]\(\.\/([\w-]+)\.md\)(?:\s+[-–—]\s+(.*))?$/gm)) {
		const file = join(guideDir, `${m[2]}.md`);
		if (!existsSync(file)) { throw new Error(`docs-api: guide/README.md lists ${m[2]}.md, which does not exist`); }
		const headings = [];
		const used = new Map();
		let fence = false;
		for (const line of readFileSync(file, 'utf8').split('\n')) {
			if (line.startsWith('```')) { fence = !fence; }
			const h = !fence && line.match(/^(#{2,3})\s+(.+?)\s*$/);
			if (!h) { continue; }
			const text = h[2].replace(/`/g, '');
			let slug = slugify(h[2]);
			const n = used.get(slug) ?? 0;
			used.set(slug, n + 1);
			if (n) { slug = `${slug}-${n}`; }
			headings.push({ level: h[1].length, text, slug });
		}
		chapters.push({ id: m[2], title: m[1], summary: m[3] ?? '', headings });
	}
	const listed = new Set(chapters.map(c => `${c.id}.md`));
	const unlisted = readdirSync(guideDir).filter(f => f.endsWith('.md') && f !== 'README.md' && !listed.has(f));
	if (unlisted.length) { throw new Error(`docs-api: not listed in guide/README.md: ${unlisted.join(', ')}`); }
	return chapters;
}

// ---------------------------------------------------------------------------------
// 6. Markdown edition of the reference (readable on GitHub)

function docMarkdown(doc, level) {
	const out = [];
	if (doc.text) { out.push(doc.text, ''); }
	if (doc.params) {
		out.push(`${level} Parameters`, '', ...doc.params.map(p => `- \`${p.name}\` - ${p.text.replace(/\n/g, ' ')}`), '');
	}
	if (doc.returns) { out.push(`**Returns:** ${doc.returns.replace(/\n/g, ' ')}`, ''); }
	for (const t of doc.throws ?? []) { out.push(`**Throws:** ${t.replace(/\n/g, ' ')}`, ''); }
	if (doc.default !== undefined) { out.push(`**Default:** \`${doc.default}\``, ''); }
	return out;
}

function groupMarkdown(group) {
	const out = [`# API reference: ${group.name}`, '', group.text, '',
		'Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.', ''];
	for (const s of group.symbols) {
		out.push(`## ${s.name}`, '', `*${s.kind}${s.internal ? ', internal' : ''}* - \`${s.file}\``, '',
			'```ts', s.signature, '```', '', ...docMarkdown(s.doc, '####'));
		for (const mem of s.members ?? []) {
			out.push(`### ${s.name}.${mem.name}`, '');
			if (mem.internal) { out.push('*internal*', ''); }
			out.push('```ts', mem.signature, '```', '', ...docMarkdown(mem.doc, '####'));
		}
	}
	return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// ---------------------------------------------------------------------------------
// 7. Coverage check

function checkCoverage(api) {
	const expected = sourceExportNames(join(pkgDir, 'src/index.ts'));
	const counts = new Map();
	for (const g of api.groups) { for (const s of g.symbols) { counts.set(s.name, (counts.get(s.name) ?? 0) + 1); } }
	const problems = [];
	for (const name of expected) {
		const n = counts.get(name) ?? 0;
		if (n !== 1) { problems.push(`${name}: listed ${n} times`); }
	}
	for (const name of counts.keys()) {
		if (!expected.includes(name)) { problems.push(`${name}: in the reference but not exported from src/index.ts`); }
	}
	if (new Set(expected).size !== expected.length) { problems.push('src/index.ts exports a name twice'); }

	// Anchors (Symbol and Symbol.member) have to be unique, and everything needs a doc text
	const anchors = new Set();
	let members = 0, undocumented = 0;
	for (const g of api.groups) {
		for (const s of g.symbols) {
			if (!s.doc.text) { undocumented++; problems.push(`${s.name}: no description`); }
			for (const m of s.members ?? []) {
				members++;
				const id = `${s.name}.${m.name}`;
				if (anchors.has(id)) { problems.push(`${id}: duplicate anchor`); }
				anchors.add(id);
				if (!m.doc.text && !(m.doc.params || m.doc.returns)) { undocumented++; problems.push(`${id}: no description`); }
			}
		}
	}
	return { expected: expected.length, listed: counts.size, members, undocumented, problems };
}

// ---------------------------------------------------------------------------------

function main() {
	const check = process.argv.includes('--check');
	emitDeclarations();
	const api = buildApi();
	const guide = buildGuideIndex();

	mkdirSync(join(outDir, 'api'), { recursive: true });
	writeFileSync(join(outDir, 'api.json'), JSON.stringify(api));
	// The small index the page loads first: chapters, headings and the names of the API
	const index = {
		version: api.version,
		guide,
		api: api.groups.map(g => ({
			name: g.name,
			text: g.text,
			symbols: g.symbols.map(s => ({
				name: s.name, kind: s.kind, ...(s.internal ? { internal: true } : {}),
				members: (s.members ?? []).filter(m => m.kind !== 'index' && m.kind !== 'constructor').map(m => m.name)
			}))
		}))
	};
	writeFileSync(join(outDir, 'index.json'), JSON.stringify(index));
	for (const old of readdirSync(join(outDir, 'api'))) { rmSync(join(outDir, 'api', old)); }
	for (const group of api.groups) {
		writeFileSync(join(outDir, 'api', `${group.name}.md`), groupMarkdown(group));
	}
	writeFileSync(join(outDir, 'api', 'README.md'), [
		'# API reference', '', `phaser-diorama ${api.version}. Generated from the sources by \`pnpm --filter demo docs:api\`. Do not edit.`, '',
		...api.groups.map(g => `- [${g.name}](./${g.name}.md) - ${g.text}: ${g.symbols.map(s => `\`${s.name}\``).join(', ')}`), ''
	].join('\n'));

	const result = checkCoverage(api);
	const symbols = api.groups.reduce((n, g) => n + g.symbols.length, 0);
	console.log(`docs-api: ${symbols} symbols and ${result.members} members in ${api.groups.length} groups; ${guide.length} guide chapters`);
	console.log(`docs-api: coverage - src/index.ts exports ${result.expected} names, the reference lists ${result.listed}; ${result.problems.length} problems`);
	for (const p of result.problems) { console.log(`  - ${p}`); }
	if (check && result.problems.length) { process.exit(1); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { main(); }
