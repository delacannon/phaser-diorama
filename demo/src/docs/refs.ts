// The data model of the documentation index and the rules that turn names written in the
// guide (`world.setFloorHeight()`, `Entity.COLLIDES`, `LevelData`) into links to the API
// reference. This file is used by the page and, unchanged, by the Node scripts in
// demo/scripts (Node runs erasable TypeScript directly), so both agree on every link.

/** A heading of a guide chapter. */
export interface GuideHeading {
	/** 2 or 3. */
	level: number;
	/** The heading without Markdown code marks. */
	text: string;
	/** Anchor of the heading within its chapter. */
	slug: string;
}

/** A chapter of the guide. */
export interface GuideChapter {
	/** File name without `.md`; also the route (`#/<id>`). */
	id: string;
	/** Title, as listed in guide/README.md. */
	title: string;
	/** One line about the chapter, from guide/README.md. */
	summary: string;
	/** The second and third level headings of the chapter. */
	headings: GuideHeading[];
}

/** An exported name of the plugin, as listed in the index. */
export interface IndexSymbol {
	/** The exported name. */
	name: string;
	/** `class`, `interface`, `type`, `function` or `constant`. */
	kind: string;
	/** True for names marked `@internal`. */
	internal?: boolean;
	/** Names of the public members of a class or interface. */
	members: string[];
}

/** A group of the API reference: one folder of the plugin's sources. */
export interface IndexGroup {
	/** Folder name. */
	name: string;
	/** What the folder contains. */
	text: string;
	/** The exported names of the folder. */
	symbols: IndexSymbol[];
}

/** The index the page loads first (docs/index.json). */
export interface DocsIndex {
	/** Version of phaser-diorama the reference was generated from. */
	version: string;
	/** The chapters of the guide, in reading order. */
	guide: GuideChapter[];
	/** The groups of the API reference. */
	api: IndexGroup[];
}

/** The result of resolving a name. */
export interface ApiRef {
	/** The exported name. */
	symbol: string;
	/** A member of it, if the name pointed at one. */
	member?: string;
}

/**
 * The names instances usually have in the guide and in the JSDoc comments, and the class
 * they are an instance of. `world.gravity` is read as `World.gravity`, and members that
 * are themselves in this list continue the chain: `diorama.world.gravity`.
 */
export const RECEIVERS: Readonly<Record<string, string>> = {
	diorama: 'DioramaPlugin', system: 'DioramaPlugin', plugin: 'DioramaPlugin',
	world: 'World', camera: 'PerspectiveCamera', renderer: 'Renderer', view: 'View3D',
	entity: 'Entity', ent: 'Entity', hud: 'Hud', sky: 'Sky', quad: 'Quad', tile: 'Tile', font: 'Font',
	timer: 'Timer', anim: 'Animation', currentAnim: 'Animation', sheet: 'AnimationSheet', animSheet: 'AnimationSheet',
	heightMap: 'HeightMap', collisionMap: 'CollisionMap', lightMap: 'LightMap', culledSectors: 'CulledSectors',
	image: 'DioramaImage', stereo: 'StereoSettings', mesh: 'TileMesh', level: 'LevelData', layer: 'LevelLayer'
};

/** GitHub style anchor of a heading. */
export function slugify(text: string): string {
	return text.toLowerCase().replace(/`/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
}

/** Resolves names to entries of the API reference. */
export class ApiRefs {
	private readonly symbols = new Map<string, IndexSymbol>();

	constructor(index: DocsIndex) {
		for (const group of index.api) {
			for (const symbol of group.symbols) { this.symbols.set(symbol.name, symbol); }
		}
	}

	/** Returns the index entry of an exported name. */
	get(name: string): IndexSymbol | undefined {
		return this.symbols.get(name);
	}

	/**
	 * Resolves the text of a code span.
	 *
	 * @param code - The text, e.g. `world.setTile('floor', 3, 4, 0)` or `new Sky(image)`.
	 *
	 * @returns The entry it names; null if the text is not a reference to the API; the
	 * string `unknown` if it names a member that does not exist (`world.nothing`), which
	 * is a mistake in the text.
	 */
	resolve(code: string): ApiRef | null | 'unknown' {
		let text = code.trim().replace(/^new\s+/, '').replace(/^this\./, '');
		// A call: cut the arguments off
		if (text.endsWith(')')) {
			const open = text.indexOf('(');
			if (open < 0) { return null; }
			text = text.slice(0, open);
		}
		if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(text)) { return null; }
		const path = text.split('.');

		let symbol = this.symbols.get(path[0]);
		let viaReceiver = false;
		if (!symbol && RECEIVERS[path[0]]) {
			symbol = this.symbols.get(RECEIVERS[path[0]]);
			viaReceiver = true;
			// A lone `world` or `camera` is a word, not a reference
			if (path.length === 1) { return null; }
		}
		if (!symbol) { return null; }

		let ref: ApiRef = { symbol: symbol.name };
		for (let i = 1; i < path.length; i++) {
			const name = path[i];
			if (!symbol.members.includes(name)) {
				// `STAIRS.EAST`, `Entity.TYPE.A`, `entity.vel.z`: a value inside what was found
				if (ref.member || !symbol.members.length || !viaReceiver && symbol.kind !== 'class' && symbol.kind !== 'interface') { return ref; }
				return 'unknown';
			}
			ref = { symbol: symbol.name, member: name };
			const next: IndexSymbol | undefined = RECEIVERS[name] ? this.symbols.get(RECEIVERS[name]) : undefined;
			if (next && i < path.length - 1) {
				symbol = next;
				ref = { symbol: next.name };
			}
			else if (i < path.length - 1) { return ref; }
		}
		return ref;
	}

	/**
	 * Finds the entry a GitHub style heading anchor of the Markdown edition of the
	 * reference points at: `world` for the heading "World", `worldsettile` for
	 * "World.setTile".
	 *
	 * @param slug - The anchor, without `#`.
	 *
	 * @returns The entry, or null if no exported name or member matches.
	 */
	fromSlug(slug: string): ApiRef | null {
		const s = slug.toLowerCase();
		for (const symbol of this.symbols.values()) {
			const name = symbol.name.toLowerCase();
			if (name === s) { return { symbol: symbol.name }; }
			if (!s.startsWith(name)) { continue; }
			const member = symbol.members.find(m => name + m.toLowerCase() === s);
			if (member) { return { symbol: symbol.name, member }; }
		}
		return null;
	}

	/** The route of a reference: `#/api/World.setTile`. */
	static href(ref: ApiRef): string {
		return `#/api/${ref.symbol}${ref.member ? `.${ref.member}` : ''}`;
	}
}
