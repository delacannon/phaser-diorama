// Checks the guide (public/docs/guide/*.md) against the plugin:
//
//   pnpm --filter demo docs:check
//
// 1. Every ```ts block is type-checked against the sources of phaser-diorama, with the
//    same strictness as the demo (plus noImplicitOverride). Blocks are checked in one of
//    three ways:
//      - a block with `import` lines is a complete module and is checked as it is;
//      - a block that starts with a scene method (`create(): void {`) is placed in the
//        body of a Phaser scene class;
//      - any other block is a fragment and runs inside an async method of a scene
//        class (`this.diorama`, `this.add`... work), after a prelude that imports
//        everything the plugin exports and declares the free variables the guide uses
//        (`diorama`, `world`, `camera`, `player`, ... see PRELUDE below).
// 2. Every inline code span that names something of the API (`world.setTile()`,
//    `Entity.COLLIDES`) has to exist: the same resolver as the page (src/docs/refs.ts).
// 3. Every relative link has to point at something that exists: another chapter and
//    one of its headings, a page of the demo, or the Markdown edition of the API.
//
// Needs public/docs/index.json, which `pnpm --filter demo docs:api` writes.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiRefs, slugify } from '../src/docs/refs.ts';

const demoDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const guideDir = join(demoDir, 'public/docs/guide');
const apiDir = join(demoDir, 'public/docs/api');
const outDir = join(demoDir, 'node_modules/.cache/docs-samples');

const index = JSON.parse(readFileSync(join(demoDir, 'public/docs/index.json'), 'utf8'));
const refs = new ApiRefs(index);
const problems = [];

// ---------------------------------------------------------------------------------
// The chapters and their code blocks

/** Splits Markdown into fenced code blocks and the prose between them. */
function parse(text) {
	const blocks = [];
	const prose = [];
	const lines = text.split('\n');
	let fence = null;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const m = line.match(/^```(\w*)\s*$/);
		if (m && !fence) { fence = { lang: m[1], line: i + 2, code: [] }; continue; }
		if (m && fence && !m[1]) { blocks.push({ ...fence, code: fence.code.join('\n') }); fence = null; continue; }
		if (fence) { fence.code.push(line); }
		else { prose.push({ line: i + 1, text: line }); }
	}
	return { blocks, prose };
}

/** The headings (level 2 and 3) of a chapter as anchors, like the page and GitHub make them. */
function anchors(text) {
	const used = new Map();
	const out = new Set();
	for (const { text: line } of parse(text).prose) {
		const h = line.match(/^#{2,3}\s+(.+?)\s*$/);
		if (!h) { continue; }
		let slug = slugify(h[1]);
		const n = used.get(slug) ?? 0;
		used.set(slug, n + 1);
		if (n) { slug = `${slug}-${n}`; }
		out.add(slug);
	}
	return out;
}

const chapters = index.guide.map(c => {
	const text = readFileSync(join(guideDir, `${c.id}.md`), 'utf8');
	return { id: c.id, text, ...parse(text), anchors: anchors(text) };
});

// ---------------------------------------------------------------------------------
// 1. Type check the TypeScript samples

const values = [], types = [];
for (const group of index.api) {
	for (const s of group.symbols) {
		(s.kind === 'interface' || s.kind === 'type' ? types : values).push(s.name);
	}
}

const PRELUDE = `import * as Phaser from 'phaser';
import { ${values.join(', ')}, ${types.map(t => `type ${t}`).join(', ')} } from 'phaser-diorama';
declare const diorama: DioramaPlugin, world: World, camera: PerspectiveCamera, renderer: Renderer, hud: Hud;
declare const player: Entity, enemy: Entity, level: LevelData, lightData: number[][];
declare const mapX: number, mapY: number, height: number, pitch: number, roll: number, yaw: number;
declare const focusX: number, focusY: number, h: number, tilesize: number;
declare const FLOOR: number, CEILING: number, WALL: number, LAVA: number;
declare const blob: Entity;
declare class Player extends Entity {}
declare class Blob extends Entity {}
declare class Door extends Entity {}
declare function fire(): void;
`;
const SCENE_OPEN = `export class __Sample extends Phaser.Scene {
	declare diorama: DioramaPlugin;
	declare player: Entity;
	declare marker: Phaser.GameObjects.Image;
`;

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const samples = [];
const skipped = {};
for (const ch of chapters) {
	ch.blocks.forEach((block, n) => {
		if (block.lang !== 'ts') {
			skipped[block.lang || 'plain'] = (skipped[block.lang || 'plain'] ?? 0) + 1;
			return;
		}
		const code = block.code;
		let head = '', tail = '', mode;
		if (/^import\s/m.test(code)) { mode = 'module'; }
		else if (/^(override\s+)?(preload|create|update|init)\s*\(/m.test(code.replace(/^\s*\/\/.*\n/gm, ''))) {
			mode = 'scene method';
			head = PRELUDE + SCENE_OPEN;
			tail = '\n}\n';
		}
		else {
			mode = 'fragment';
			head = PRELUDE + SCENE_OPEN + 'async __run(): Promise<void> {\n';
			tail = '\n}\n}\n';
		}
		const file = `${ch.id}-${String(n + 1).padStart(2, '0')}.ts`;
		writeFileSync(join(outDir, file), head + code + tail + (mode === 'module' ? '\nexport {};\n' : ''));
		samples.push({ file, chapter: ch.id, line: block.line, offset: head.split('\n').length - 1, mode });
	});
}
writeFileSync(join(outDir, 'tsconfig.json'), JSON.stringify({
	compilerOptions: {
		target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', lib: ['ES2022', 'DOM'],
		strict: true, noImplicitOverride: true, skipLibCheck: true, noEmit: true, types: [],
		paths: { 'phaser-diorama': ['../../../../packages/diorama/src/index.ts'] }
	},
	include: ['*.ts']
}, null, '\t'));

let tscOutput = '';
try {
	execFileSync('pnpm', ['exec', 'tsc', '-p', join(outDir, 'tsconfig.json'), '--pretty', 'false'], { cwd: demoDir, encoding: 'utf8' });
}
catch (error) {
	tscOutput = `${error.stdout ?? ''}${error.stderr ?? ''}`;
}
for (const line of tscOutput.split('\n')) {
	const m = line.match(/([\w-]+\.ts)\((\d+),(\d+)\): (.*)$/);
	if (!m) { if (line.trim()) { problems.push(`tsc: ${line.trim()}`); } continue; }
	const sample = samples.find(s => s.file === m[1]);
	if (!sample) { problems.push(`tsc: ${line.trim()}`); continue; }
	const at = sample.line + Number(m[2]) - 1 - sample.offset;
	problems.push(`${sample.chapter}.md:${at}: ${m[4]} (${sample.mode})`);
}

// ---------------------------------------------------------------------------------
// 2. Names of the API in code spans, 3. relative links

let spans = 0, apiSpans = 0, links = 0;
for (const ch of chapters) {
	for (const { line, text } of ch.prose) {
		for (const m of text.matchAll(/`([^`]+)`/g)) {
			spans++;
			const ref = refs.resolve(m[1]);
			if (ref === 'unknown') { problems.push(`${ch.id}.md:${line}: \`${m[1]}\` names a member that does not exist`); }
			else if (ref) { apiSpans++; }
		}
		for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
			const href = m[1];
			if (/^(https?:|mailto:)/.test(href)) { continue; }
			links++;
			const [path, hash] = href.split('#');
			let ok = true;
			const chapter = path.match(/^\.\/([\w-]+)\.md$/);
			const api = path.match(/^\.\.\/api\/([\w-]+)\.md$/);
			if (!path && hash) { ok = ch.anchors.has(hash); }
			else if (chapter) {
				const target = chapters.find(c => c.id === chapter[1]);
				ok = chapter[1] === 'README' ? existsSync(join(guideDir, 'README.md')) : !!target && (!hash || target.anchors.has(hash));
			}
			else if (api) { ok = existsSync(join(apiDir, `${api[1]}.md`)) && (!hash || !!refs.fromSlug(hash)); }
			else if (/^(\.\.\/){3}[\w-]+\.html$/.test(path)) { ok = existsSync(join(guideDir, path)); }
			else { ok = false; }
			if (!ok) { problems.push(`${ch.id}.md:${line}: broken link ${href}`); }
		}
	}
}

const words = chapters.reduce((n, c) => n + c.text.split(/\s+/).filter(Boolean).length, 0);
console.log(`docs-check: ${chapters.length} chapters, ${words} words`);
console.log(`docs-check: ${samples.length} TypeScript samples type-checked (${samples.filter(s => s.mode === 'module').length} modules, ` +
	`${samples.filter(s => s.mode === 'scene method').length} scene methods, ${samples.filter(s => s.mode === 'fragment').length} fragments); ` +
	`not checked: ${Object.entries(skipped).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}`);
console.log(`docs-check: ${spans} code spans (${apiSpans} link to the API), ${links} relative links`);
console.log(`docs-check: ${problems.length} problems`);
for (const p of problems) { console.log(`  - ${p}`); }
if (problems.length) { process.exit(1); }
