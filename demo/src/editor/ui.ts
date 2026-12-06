import { DIAGONAL, MAX_STOREYS, STAIRS } from 'phaser-diorama';
import {
	addCeiling, addHeight, bake, cellIndex, cloneStoreys, deserialize, DIR_STEP, emptyProject, KIND, type LightDef,
	type Project, resize, sampleProject, serialize, setCeiling, setDiagonal, setFloor, setHeight, setSlope, setVoid,
	setWall, type SpawnDef, stairwell, type StoreyGrid, usedStoreys
} from './model';
import { isTyping, type PreviewScene } from './PreviewScene';
import { ATLAS_COLS, DEFAULT_PICK, DEFAULT_TILES, loadImage, packAtlas, paintDefaultTiles, sliceTiles, TILE_PX } from './tiles';

type ToolId =
	| 'floor' | 'wall' | 'ceiling' | 'erase' | 'height' | 'ceilh' | 'stairs' | 'ramp' | 'diag' | 'stairwell'
	| 'spawn' | 'light' | 'pick';
type Slot = 'floor' | 'wall' | 'ceiling';

interface ToolDef { id: ToolId; label: string; key: string; tip: string; slot?: Slot }

const TOOLS: ToolDef[] = [
	{ id: 'floor', label: 'Floor', key: 'F', tip: 'Paint open floor. Right click: hole / nothing', slot: 'floor' },
	{ id: 'wall', label: 'Wall', key: 'W', tip: 'Paint solid wall blocks. Right click: hole', slot: 'wall' },
	{ id: 'ceiling', label: 'Ceiling', key: 'C', tip: 'Paint ceiling tiles. Right click: open to the sky', slot: 'ceiling' },
	{ id: 'erase', label: 'Erase', key: 'E', tip: 'Make cells empty (a hole into the storey below)' },
	{ id: 'height', label: 'Height', key: 'H', tip: 'Floor height. Click +1 step, right click -1 (or set a value)' },
	{ id: 'ceilh', label: 'Ceil h', key: 'J', tip: 'Ceiling height. Click +1 step, right click -1 (or set a value)' },
	{ id: 'stairs', label: 'Stairs', key: 'S', tip: 'Stepped stairs rising in the direction. Right click: flat' },
	{ id: 'ramp', label: 'Ramp', key: 'R', tip: 'Smooth ramp rising in the direction. Right click: flat' },
	{ id: 'diag', label: 'Diagonal', key: 'D', tip: '45° wall across a floor cell; the corner is solid. Right click: remove', slot: 'wall' },
	{ id: 'stairwell', label: 'Up ↑', key: 'U', tip: 'Two tile stairs/ramp up to the next storey, with landing and stairwell hole' },
	{ id: 'spawn', label: 'Spawn', key: 'P', tip: 'Start point of the walk mode, facing the direction' },
	{ id: 'light', label: 'Light', key: 'L', tip: 'Add a point light. Right click: remove lights in the cell' },
	{ id: 'pick', label: 'Pick', key: 'I', tip: 'Eyedropper: copy floor, wall, ceiling tiles and height of a cell' }
];

const DIRS = [
	{ v: STAIRS.NORTH, label: '↑ N' }, { v: STAIRS.EAST, label: '→ E' },
	{ v: STAIRS.SOUTH, label: '↓ S' }, { v: STAIRS.WEST, label: '← W' }
];
const CORNERS = [
	{ v: DIAGONAL.NW, label: '◤ NW' }, { v: DIAGONAL.NE, label: '◥ NE' },
	{ v: DIAGONAL.SW, label: '◣ SW' }, { v: DIAGONAL.SE, label: '◢ SE' }
];
/** Solid corner of each DIAGONAL value, as signs. */
const CORNER_SIGN: Record<number, { sx: number; sy: number }> = {
	[DIAGONAL.NW]: { sx: -1, sy: -1 }, [DIAGONAL.NE]: { sx: 1, sy: -1 },
	[DIAGONAL.SW]: { sx: -1, sy: 1 }, [DIAGONAL.SE]: { sx: 1, sy: 1 }
};
const DIR_ANGLE: Record<number, number> = {
	[STAIRS.NORTH]: -Math.PI / 2, [STAIRS.EAST]: 0, [STAIRS.SOUTH]: Math.PI / 2, [STAIRS.WEST]: Math.PI
};

const STORAGE_KEY = 'diorama-level-editor';
const UNDO_LIMIT = 80;

interface Snapshot { storeys: StoreyGrid[]; spawn: SpawnDef; lights: LightDef[] }

/** Tiny DOM helper. */
function h<K extends keyof HTMLElementTagNameMap>(
	tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(props)) {
		if (k === 'class') { el.className = String(v); }
		else if (k.startsWith('on') && typeof v === 'function') { el.addEventListener(k.slice(2), v as EventListener); }
		else if (k === 'style') { el.style.cssText = String(v); }
		else { (el as unknown as Record<string, unknown>)[k] = v; }
	}
	el.append(...children);
	return el;
}

function download(name: string, data: string | Blob, type = 'application/json'): void {
	const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
	const a = h('a', { href: URL.createObjectURL(blob), download: name });
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * @classdesc
 * The left half of the editor: the 2D grid of the edited storey, tools, tile palette,
 * storey selector and file operations. Every change is baked and sent to the 3D preview
 * (debounced), and the project is kept in localStorage.
 */
export class EditorUI {
	p: Project;
	private storey = 0;
	private tool: ToolId = 'floor';
	private slot: Slot = 'floor';
	private pick: Record<Slot, number> = { ...DEFAULT_PICK };
	private dir: number = STAIRS.NORTH;
	private corner: number = DIAGONAL.NW;
	private heightMode: 'step' | 'set' = 'step';
	private heightValue = 2;
	private lightColor = 0xffc070;
	private lightRadius = 320;
	private lightZ = 96;
	private autoCeiling = true;
	private slopeRamp = false;
	private ghost = true;
	private cutaway = false;
	private zoom = 26;

	/** Tile canvases: the default tiles, then the custom ones. */
	private tiles: HTMLCanvasElement[] = paintDefaultTiles();
	private customTiles: HTMLCanvasElement[] = [];
	private atlas: HTMLCanvasElement = packAtlas(this.tiles);
	private textureKey = '';
	private textureVersion = 0;

	private undoStack: Snapshot[] = [];
	private redoStack: Snapshot[] = [];

	private hover: { x: number; y: number } | null = null;
	private stroke: { visited: Set<number>; alt: boolean; rect: { x0: number; y0: number } | null } | null = null;
	private previewTimer = 0;
	private saveTimer = 0;

	// DOM
	private gridCanvas!: HTMLCanvasElement;
	private gridCtx!: CanvasRenderingContext2D;
	private status!: HTMLElement;
	private optionsBar!: HTMLElement;
	private paletteEl!: HTMLElement;
	private slotEls: Record<Slot, { btn: HTMLButtonElement; canvas: HTMLCanvasElement }> = {} as never;
	private storeyBtns: HTMLButtonElement[] = [];
	private toolBtns = new Map<ToolId, HTMLButtonElement>();
	private settingsEls: Record<string, HTMLInputElement> = {};

	constructor(private readonly root: HTMLElement, private readonly preview: PreviewScene) {
		this.p = this.restore() ?? sampleProject();
		this.build();
		this.bindPreview();
		void this.loadCustomTiles().then(() => { this.refreshAll(); this.centerPreview(); });
	}

	// -----------------------------------------------------------------
	// Project lifecycle

	private restore(): Project | null {
		try {
			const text = localStorage.getItem(STORAGE_KEY);
			return text ? deserialize(text) : null;
		}
		catch { return null; }
	}

	private persist(): void {
		clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => {
			try { localStorage.setItem(STORAGE_KEY, serialize(this.p)); }
			catch { /* quota: ignore */ }
		}, 600);
	}

	private setProject(p: Project): void {
		this.p = p;
		this.undoStack = []; this.redoStack = [];
		this.storey = 0;
		void this.loadCustomTiles().then(() => { this.refreshAll(); this.centerPreview(); });
	}

	private async loadCustomTiles(): Promise<void> {
		this.customTiles = [];
		if (this.p.customTiles) {
			try {
				const img = await loadImage(this.p.customTiles);
				this.customTiles = sliceTiles(img, TILE_PX).slice(0, this.p.customCount);
			}
			catch { this.p.customTiles = null; this.p.customCount = 0; }
		}
		this.rebuildAtlas();
	}

	private rebuildAtlas(): void {
		this.tiles = [...paintDefaultTiles(), ...this.customTiles];
		this.atlas = packAtlas(this.tiles);
		// A fresh texture key per tileset version: the plugin caches images per key
		const textures = this.preview.game.textures;
		const old = this.textureKey;
		this.textureKey = `editor-tiles-${++this.textureVersion}`;
		textures.addCanvas(this.textureKey, this.atlas);
		if (old) { setTimeout(() => { if (textures.exists(old)) { textures.remove(old); } }, 500); }
		this.buildPalette();
	}

	private async importTiles(file: File, srcSize: number): Promise<void> {
		const url = URL.createObjectURL(file);
		try {
			const img = await loadImage(url);
			const tiles = sliceTiles(img, srcSize);
			if (!tiles.length) { this.flash('No tiles found in that image'); return; }
			this.customTiles.push(...tiles);
			const custom = packAtlas(this.customTiles);
			this.p.customTiles = custom.toDataURL('image/png');
			this.p.customCount = this.customTiles.length;
			this.rebuildAtlas();
			this.changed();
			this.flash(`Imported ${tiles.length} tiles as #${DEFAULT_TILES.length + this.customTiles.length - tiles.length + 1}..#${this.tiles.length}`);
		}
		catch (e) { this.flash(String(e)); }
		finally { URL.revokeObjectURL(url); }
	}

	// -----------------------------------------------------------------
	// Undo

	private snapshot(): Snapshot {
		return { storeys: cloneStoreys(this.p.storeys), spawn: { ...this.p.spawn }, lights: this.p.lights.map(l => ({ ...l })) };
	}

	private pushUndo(): void {
		this.undoStack.push(this.snapshot());
		if (this.undoStack.length > UNDO_LIMIT) { this.undoStack.shift(); }
		this.redoStack = [];
	}

	private restoreSnapshot(s: Snapshot): void {
		this.p.storeys = s.storeys; this.p.spawn = s.spawn; this.p.lights = s.lights;
		this.changed();
	}

	undo(): void {
		const s = this.undoStack.pop();
		if (!s) { return; }
		this.redoStack.push(this.snapshot());
		this.restoreSnapshot(s);
	}

	redo(): void {
		const s = this.redoStack.pop();
		if (!s) { return; }
		this.undoStack.push(this.snapshot());
		this.restoreSnapshot(s);
	}

	// -----------------------------------------------------------------
	// Building the panel

	private build(): void {
		const root = this.root;
		root.innerHTML = '';

		// Title + file operations
		const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'hidden' });
		fileInput.addEventListener('change', async () => {
			const f = fileInput.files?.[0];
			if (!f) { return; }
			try { this.setProject(deserialize(await f.text())); this.flash(`Opened ${f.name}`); }
			catch (e) { this.flash(`Could not open: ${String(e)}`); }
			fileInput.value = '';
		});
		root.append(h('div', { class: 'bar title' },
			h('h1', {}, 'DIORAMA ', h('span', {}, 'level editor')),
			h('div', { class: 'group' },
				h('button', { title: 'New empty level', onclick: () => { if (confirm('Start a new empty level? Unsaved changes are lost.')) { this.setProject(emptyProject()); } } }, 'New'),
				h('button', { title: 'Load the sample building', onclick: () => { if (confirm('Load the sample level? Unsaved changes are lost.')) { this.setProject(sampleProject()); } } }, 'Sample'),
				h('button', { title: 'Open a saved project (.json)', onclick: () => fileInput.click() }, 'Open'),
				h('button', { title: 'Save the project (.json)', onclick: () => download(`${this.p.name}.editor.json`, serialize(this.p)) }, 'Save'),
				h('button', { title: 'Export LevelData JSON for diorama.loadLevel() (tileset key "tiles")', onclick: () => this.exportLevel() }, 'Export level'),
				h('button', { title: 'Export the tileset PNG (64 px tiles)', onclick: () => this.atlas.toBlob(b => b && download('tiles.png', b)) }, 'Tiles PNG'),
				h('span', { class: 'sep' }),
				h('button', { title: 'Undo (Ctrl+Z)', onclick: () => this.undo() }, '↶'),
				h('button', { title: 'Redo (Ctrl+Y)', onclick: () => this.redo() }, '↷'),
				fileInput
			)
		));

		// Storeys
		const storeyGroup = h('div', { class: 'group' }, h('span', { class: 'label' }, 'Storey'));
		for (let s = 0; s < MAX_STOREYS; s++) {
			const b = h('button', { class: 'storey', title: `Edit storey ${s + 1} (key ${s + 1})`, onclick: () => this.setStorey(s) }, String(s + 1));
			this.storeyBtns.push(b);
			storeyGroup.append(b);
		}
		const check = (label: string, value: boolean, set: (v: boolean) => void, title = ''): HTMLLabelElement => {
			const input = h('input', { type: 'checkbox', checked: value });
			input.addEventListener('change', () => set(input.checked));
			return h('label', { class: 'check', title }, input, label);
		};
		root.append(h('div', { class: 'bar' }, storeyGroup, h('span', { class: 'sep' }),
			check('ghost below', this.ghost, v => { this.ghost = v; this.drawGrid(); }, 'Show the storey below through holes'),
			check('cut away above', this.cutaway, v => { this.cutaway = v; this.schedulePreview(); }, 'Hide the storeys above the edited one in the 3D view')
		));

		// Tools
		const tools = h('div', { class: 'bar', id: 'tools' });
		for (const t of TOOLS) {
			const b = h('button', { title: `${t.tip} (${t.key})`, onclick: () => this.setTool(t.id) }, t.label, h('kbd', {}, t.key));
			this.toolBtns.set(t.id, b);
			tools.append(b);
		}
		root.append(tools);
		this.optionsBar = h('div', { class: 'bar', id: 'options' });
		root.append(this.optionsBar);

		// Grid
		this.gridCanvas = h('canvas', { id: 'grid' });
		this.gridCtx = this.gridCanvas.getContext('2d')!;
		const wrap = h('div', { id: 'gridwrap' }, this.gridCanvas);
		root.append(wrap);
		this.bindGrid(wrap);

		// Palette
		const slots = h('div', { id: 'slots' });
		for (const s of ['floor', 'wall', 'ceiling'] as Slot[]) {
			const c = h('canvas', { width: TILE_PX, height: TILE_PX });
			const btn = h('button', { class: 'slot', title: `Tiles picked in the palette go to the ${s} slot`, onclick: () => { this.slot = s; this.updateSlots(); } }, c, s);
			this.slotEls[s] = { btn, canvas: c };
			slots.append(btn);
		}
		this.paletteEl = h('div', { id: 'palette' });
		const tileFile = h('input', { type: 'file', accept: 'image/*', class: 'hidden' });
		const srcSize = h('input', { type: 'number', value: '32', min: '4', max: '512', title: 'Tile size in the source image, in pixels' });
		tileFile.addEventListener('change', () => {
			const f = tileFile.files?.[0];
			if (f) { void this.importTiles(f, Math.max(4, Number(srcSize.value) || 32)); }
			tileFile.value = '';
		});
		root.append(h('div', { id: 'bottom' },
			h('div', { id: 'palette-wrap' }, slots, this.paletteEl),
			h('div', { class: 'bar', style: 'border:0;padding-top:0' },
				h('span', { class: 'label' }, 'Custom tiles:'),
				h('button', { title: 'Import a tileset image; it is cut into square tiles and scaled to 64 px', onclick: () => tileFile.click() }, 'Import image…'),
				h('span', { class: 'label' }, 'tile px'), srcSize,
				h('button', { title: 'Remove all custom tiles (cells using them fall back to tile 1)', onclick: () => this.clearCustomTiles() }, 'Clear custom'),
				tileFile
			)
		));

		// Settings
		root.append(this.buildSettings());

		this.status = h('div', { id: 'status' });
		root.append(this.status);

		this.bindKeys();
		this.refreshAll();
	}

	private buildSettings(): HTMLElement {
		const num = (key: string, label: string, value: number, min: number, max: number, onchange: (v: number) => void): HTMLElement[] => {
			const el = h('input', { type: 'number', value: String(value), min: String(min), max: String(max) });
			el.addEventListener('change', () => onchange(Math.max(min, Math.min(max, Math.round(Number(el.value) || min)))));
			this.settingsEls[key] = el;
			return [h('span', { class: 'label' }, label), el];
		};
		const color = (key: string, label: string, value: number, onchange: (v: number) => void): HTMLElement[] => {
			const el = h('input', { type: 'color', value: `#${value.toString(16).padStart(6, '0')}` });
			el.addEventListener('input', () => onchange(parseInt(el.value.slice(1), 16)));
			this.settingsEls[key] = el;
			return [h('span', { class: 'label' }, label), el];
		};
		const name = h('input', { type: 'text', value: this.p.name, style: 'width:110px;padding:3px 4px' });
		name.addEventListener('change', () => { this.p.name = name.value.replace(/[^\w-]+/g, '_') || 'untitled'; this.persist(); });
		this.settingsEls.name = name;
		const ambient = h('input', { type: 'range', min: '0', max: '1.5', step: '0.05', value: String(this.p.env.ambient) });
		ambient.addEventListener('input', () => { this.p.env.ambient = Number(ambient.value); this.preview.applyEnv(this.p.env); this.persist(); });
		this.settingsEls.ambient = ambient;
		const env = (): void => { this.preview.applyEnv(this.p.env); this.persist(); };
		return h('details', {},
			h('summary', {}, 'Level settings'),
			h('div', { class: 'bar' },
				h('span', { class: 'label' }, 'Name'), name,
				...num('w', 'Width', this.p.width, 4, 128, v => this.resize(v, this.p.height)),
				...num('h', 'Height', this.p.height, 4, 128, v => this.resize(this.p.width, v)),
				...num('ss', 'Storey height (steps)', this.p.storeySteps, 2, 32, v => { this.pushUndo(); this.p.storeySteps = v; this.changed(); }),
				...num('step', 'Step (units)', this.p.step, 1, 64, v => { this.pushUndo(); this.p.step = v; this.changed(); })
			),
			h('div', { class: 'bar' },
				...color('fog', 'Fog', this.p.env.fog, v => { this.p.env.fog = v; env(); }),
				...num('fn', 'near', this.p.env.fogNear, 0, 20000, v => { this.p.env.fogNear = v; env(); }),
				...num('ff', 'far', this.p.env.fogFar, 1, 40000, v => { this.p.env.fogFar = v; env(); }),
				...color('clear', 'Sky', this.p.env.clear, v => { this.p.env.clear = v; env(); }),
				h('span', { class: 'label' }, 'Ambient'), ambient
			)
		);
	}

	private syncSettings(): void {
		const s = this.settingsEls, p = this.p;
		if (!s.w) { return; }
		s.name.value = p.name; s.w.value = String(p.width); s.h.value = String(p.height);
		s.ss.value = String(p.storeySteps); s.step.value = String(p.step);
		s.fn.value = String(p.env.fogNear); s.ff.value = String(p.env.fogFar); s.ambient.value = String(p.env.ambient);
		s.fog.value = `#${p.env.fog.toString(16).padStart(6, '0')}`;
		s.clear.value = `#${p.env.clear.toString(16).padStart(6, '0')}`;
	}

	private resize(w: number, hgt: number): void {
		if (w === this.p.width && hgt === this.p.height) { return; }
		this.pushUndo();
		resize(this.p, w, hgt);
		this.undoStack = []; // Snapshots of another size can not be restored
		this.changed();
	}

	private clearCustomTiles(): void {
		if (!this.customTiles.length) { return; }
		this.pushUndo();
		const max = DEFAULT_TILES.length;
		for (const g of this.p.storeys) {
			for (const arr of [g.f, g.c, g.w]) { for (let i = 0; i < arr.length; i++) { if (arr[i] > max) { arr[i] = 1; } } }
		}
		for (const s of ['floor', 'wall', 'ceiling'] as Slot[]) { if (this.pick[s] > max) { this.pick[s] = DEFAULT_PICK[s]; } }
		this.customTiles = [];
		this.p.customTiles = null; this.p.customCount = 0;
		this.rebuildAtlas();
		this.changed();
	}

	// -----------------------------------------------------------------
	// Palette, tools, options

	private tileCanvas(n: number, size = TILE_PX): HTMLCanvasElement {
		const c = h('canvas', { width: size, height: size });
		this.drawTile(c.getContext('2d')!, n, 0, 0, size);
		return c;
	}

	private drawTile(ctx: CanvasRenderingContext2D, n: number, x: number, y: number, size: number): void {
		if (n < 1 || n > this.tiles.length) { return; }
		const i = n - 1;
		ctx.drawImage(this.atlas, (i % ATLAS_COLS) * TILE_PX, Math.floor(i / ATLAS_COLS) * TILE_PX, TILE_PX, TILE_PX, x, y, size, size);
	}

	private buildPalette(): void {
		const el = this.paletteEl;
		if (!el) { return; }
		el.innerHTML = '';
		this.tiles.forEach((_, i) => {
			const n = i + 1;
			const c = this.tileCanvas(n, 34);
			c.dataset.tile = String(n);
			if (i >= DEFAULT_TILES.length) { c.classList.add('custom'); }
			c.title = `#${n} ${DEFAULT_TILES[i]?.name ?? 'custom'} — click: ${this.slot} slot · right click: wall · shift click: ceiling`;
			c.addEventListener('click', e => { this.setPick(e.shiftKey ? 'ceiling' : this.slot, n); });
			c.addEventListener('contextmenu', e => { e.preventDefault(); this.setPick('wall', n); });
			el.append(c);
		});
		this.updateSlots();
	}

	private setPick(slot: Slot, n: number): void {
		this.pick[slot] = n;
		this.updateSlots();
	}

	private updateSlots(): void {
		for (const s of ['floor', 'wall', 'ceiling'] as Slot[]) {
			const { btn, canvas } = this.slotEls[s];
			const ctx = canvas.getContext('2d')!;
			ctx.clearRect(0, 0, TILE_PX, TILE_PX);
			this.drawTile(ctx, this.pick[s], 0, 0, TILE_PX);
			btn.classList.toggle('on', this.slot === s);
			btn.lastChild!.textContent = ` ${s} #${this.pick[s]}`;
		}
		for (const c of Array.from(this.paletteEl.children) as HTMLCanvasElement[]) {
			const n = Number(c.dataset.tile);
			c.classList.toggle('sel-floor', n === this.pick.floor);
			c.classList.toggle('sel-wall', n === this.pick.wall);
			c.classList.toggle('sel-ceiling', n === this.pick.ceiling);
		}
	}

	setTool(t: ToolId): void {
		this.tool = t;
		const def = TOOLS.find(d => d.id === t)!;
		if (def.slot) { this.slot = def.slot; this.updateSlots(); }
		for (const [id, b] of this.toolBtns) { b.classList.toggle('on', id === t); }
		this.buildOptions();
		this.drawGrid();
	}

	private buildOptions(): void {
		const bar = this.optionsBar;
		bar.innerHTML = '';
		const t = this.tool;
		const choice = <T extends number>(items: { v: T; label: string }[], current: T, set: (v: T) => void): HTMLElement => {
			const g = h('div', { class: 'group' });
			for (const it of items) {
				g.append(h('button', { class: it.v === current ? 'on' : '', onclick: () => { set(it.v); this.buildOptions(); this.drawGrid(); } }, it.label));
			}
			return g;
		};
		const check = (label: string, value: boolean, set: (v: boolean) => void): HTMLElement => {
			const input = h('input', { type: 'checkbox', checked: value });
			input.addEventListener('change', () => set(input.checked));
			return h('label', { class: 'check' }, input, label);
		};
		const tip = TOOLS.find(d => d.id === t)!.tip;
		bar.append(h('span', { class: 'label' }, tip), h('span', { class: 'sep' }));

		if (t === 'floor') { bar.append(check('auto ceiling', this.autoCeiling, v => { this.autoCeiling = v; })); }
		if (t === 'stairs' || t === 'ramp' || t === 'stairwell' || t === 'spawn') {
			bar.append(h('span', { class: 'label' }, t === 'spawn' ? 'Facing' : 'Rises to'), choice(DIRS, this.dir, v => { this.dir = v; }), h('kbd', { style: 'color:var(--dim)' }, '. rotates'));
		}
		if (t === 'stairwell') {
			bar.append(check('smooth ramp', this.slopeRamp, v => { this.slopeRamp = v; }));
		}
		if (t === 'diag') { bar.append(h('span', { class: 'label' }, 'Solid corner'), choice(CORNERS, this.corner, v => { this.corner = v; })); }
		if (t === 'height' || t === 'ceilh') {
			const mode = h('select', {}, h('option', { value: 'step' }, '±1 step per click'), h('option', { value: 'set' }, 'set to'));
			mode.value = this.heightMode;
			mode.addEventListener('change', () => { this.heightMode = mode.value as 'step' | 'set'; });
			const val = h('input', { type: 'number', value: String(this.heightValue), min: String(-this.p.storeySteps), max: String(this.p.storeySteps * MAX_STOREYS) });
			val.addEventListener('change', () => { this.heightValue = Math.round(Number(val.value) || 0); this.heightMode = 'set'; mode.value = 'set'; });
			bar.append(mode, val, h('span', { class: 'label' }, `steps × ${this.p.step} units · storey = ${this.p.storeySteps} steps`));
		}
		if (t === 'light') {
			const col = h('input', { type: 'color', value: `#${this.lightColor.toString(16).padStart(6, '0')}` });
			col.addEventListener('input', () => { this.lightColor = parseInt(col.value.slice(1), 16); });
			const rad = h('input', { type: 'number', value: String(this.lightRadius), min: '32', max: '4000' });
			rad.addEventListener('change', () => { this.lightRadius = Number(rad.value) || 320; });
			const z = h('input', { type: 'number', value: String(this.lightZ), min: '0', max: '1024' });
			z.addEventListener('change', () => { this.lightZ = Number(z.value) || 0; });
			bar.append(h('span', { class: 'label' }, 'Color'), col, h('span', { class: 'label' }, 'Radius'), rad, h('span', { class: 'label' }, 'Height'), z);
		}
	}

	setStorey(s: number): void {
		this.storey = Math.max(0, Math.min(MAX_STOREYS - 1, s));
		this.preview.editHeight = this.storey * this.p.storeySteps * this.p.step;
		this.updateStoreyButtons();
		this.drawGrid();
		this.updateStatus();
		if (this.cutaway) { this.schedulePreview(); }
	}

	private updateStoreyButtons(): void {
		this.storeyBtns.forEach((b, s) => {
			b.classList.toggle('on', s === this.storey);
			b.classList.toggle('used', this.p.storeys[s].k.some(v => v !== KIND.VOID));
		});
	}

	// -----------------------------------------------------------------
	// Applying tools

	private apply(x: number, y: number, alt: boolean, first: boolean): void {
		const p = this.p, s = this.storey, pick = this.pick;
		if (cellIndex(p, x, y) < 0) { return; }
		switch (this.tool) {
			case 'floor':
				if (alt) { setVoid(p, s, x, y); }
				else { setFloor(p, s, x, y, pick.floor, this.autoCeiling ? pick.ceiling : null); }
				break;
			case 'wall':
				if (alt) { setVoid(p, s, x, y); } else { setWall(p, s, x, y, pick.wall); }
				break;
			case 'ceiling': setCeiling(p, s, x, y, alt ? 0 : pick.ceiling); break;
			case 'erase': setVoid(p, s, x, y); break;
			case 'height':
				if (this.heightMode === 'set') { setHeight(p, s, x, y, alt ? 0 : this.heightValue); }
				else { addHeight(p, s, x, y, alt ? -1 : 1); }
				break;
			case 'ceilh': {
				const i = cellIndex(p, x, y), g = p.storeys[s];
				if (this.heightMode === 'set') { addCeiling(p, s, x, y, (alt ? p.storeySteps : this.heightValue) - g.ch[i]); }
				else { addCeiling(p, s, x, y, alt ? -1 : 1); }
				break;
			}
			case 'stairs': setSlope(p, s, x, y, alt ? 0 : this.dir, false); break;
			case 'ramp': setSlope(p, s, x, y, alt ? 0 : this.dir, true); break;
			case 'diag': setDiagonal(p, s, x, y, alt ? 0 : this.corner, pick.wall); break;
			case 'stairwell':
				if (!first) { return; }
				if (!stairwell(p, s, x, y, this.dir, this.slopeRamp, pick.floor, pick.floor)) {
					this.flash(s + 1 >= MAX_STOREYS ? 'No storey above the top one' : 'The stairs need 3 cells in that direction');
				}
				break;
			case 'spawn':
				if (!first) { return; }
				p.spawn = { x: (x + 0.5) * TILE_PX, y: (y + 0.5) * TILE_PX, storey: s, angle: DIR_ANGLE[this.dir] };
				break;
			case 'light': {
				if (!first) { return; }
				const inCell = (l: LightDef): boolean => l.storey === s && Math.floor(l.x / TILE_PX) === x && Math.floor(l.y / TILE_PX) === y;
				if (alt) { p.lights = p.lights.filter(l => !inCell(l)); }
				else { p.lights.push({ x: (x + 0.5) * TILE_PX, y: (y + 0.5) * TILE_PX, storey: s, z: this.lightZ, radius: this.lightRadius, color: this.lightColor }); }
				break;
			}
			case 'pick': {
				const i = cellIndex(p, x, y), g = p.storeys[s];
				if (g.k[i] === KIND.FLOOR) { this.pick.floor = g.f[i]; if (g.c[i]) { this.pick.ceiling = g.c[i]; } }
				if (g.k[i] === KIND.WALL || g.dg[i]) { this.pick.wall = g.w[i]; }
				this.heightValue = g.h[i];
				this.updateSlots();
				return;
			}
		}
	}

	/** Whether a tool paints on every cell of a drag (else once per click). */
	private paintsOnDrag(): boolean {
		return !['stairwell', 'spawn', 'light', 'pick'].includes(this.tool) && !(this.tool === 'height' && this.heightMode === 'step') && !(this.tool === 'ceilh' && this.heightMode === 'step');
	}

	/** Paint from the 3D view (Ctrl + click). */
	paintAt(cell: { x: number; y: number }, button: number): void {
		this.pushUndo();
		this.apply(cell.x, cell.y, button === 2, true);
		this.changed();
	}

	// -----------------------------------------------------------------
	// Grid interaction

	private cellAt(e: PointerEvent | MouseEvent): { x: number; y: number } {
		const r = this.gridCanvas.getBoundingClientRect();
		return { x: Math.floor((e.clientX - r.left) / this.zoom), y: Math.floor((e.clientY - r.top) / this.zoom) };
	}

	private bindGrid(wrap: HTMLElement): void {
		const c = this.gridCanvas;
		c.addEventListener('contextmenu', e => e.preventDefault());
		c.addEventListener('pointerdown', e => {
			if (e.button === 1) { return; }
			const cell = this.cellAt(e);
			const alt = e.button === 2;
			c.setPointerCapture(e.pointerId);
			this.pushUndo();
			const rect = e.shiftKey && this.paintsOnDrag() ? { x0: cell.x, y0: cell.y } : null;
			this.stroke = { visited: new Set(), alt, rect };
			if (!rect) {
				this.stroke.visited.add(cell.y * 100000 + cell.x);
				this.apply(cell.x, cell.y, alt, true);
				this.changed();
			}
			this.drawGrid();
		});
		c.addEventListener('pointermove', e => {
			const cell = this.cellAt(e);
			if (cell.x !== this.hover?.x || cell.y !== this.hover?.y) {
				this.hover = cell;
				this.preview.setCursor(cellIndex(this.p, cell.x, cell.y) >= 0 ? cell : null);
				this.updateStatus();
				const st = this.stroke;
				if (st && !st.rect && this.paintsOnDrag()) {
					const key = cell.y * 100000 + cell.x;
					if (!st.visited.has(key)) { st.visited.add(key); this.apply(cell.x, cell.y, st.alt, false); this.changed(); }
				}
				this.drawGrid();
			}
		});
		const end = (): void => {
			const st = this.stroke;
			if (st?.rect && this.hover) {
				const x0 = Math.min(st.rect.x0, this.hover.x), x1 = Math.max(st.rect.x0, this.hover.x);
				const y0 = Math.min(st.rect.y0, this.hover.y), y1 = Math.max(st.rect.y0, this.hover.y);
				for (let y = y0; y <= y1; y++) { for (let x = x0; x <= x1; x++) { this.apply(x, y, st.alt, false); } }
				this.changed();
			}
			this.stroke = null;
			this.drawGrid();
		};
		c.addEventListener('pointerup', end);
		c.addEventListener('pointercancel', end);
		c.addEventListener('pointerleave', () => { if (!this.stroke) { this.hover = null; this.preview.setCursor(null); this.drawGrid(); this.updateStatus(); } });
		wrap.addEventListener('wheel', e => {
			if (!e.ctrlKey && !e.metaKey) { return; }
			e.preventDefault();
			this.zoom = Math.max(8, Math.min(64, Math.round(this.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
			this.drawGrid();
		}, { passive: false });
	}

	private bindKeys(): void {
		window.addEventListener('keydown', e => {
			if (isTyping() || this.preview.walking) { return; }
			const mod = e.ctrlKey || e.metaKey;
			if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) { this.redo(); } else { this.undo(); } return; }
			if (mod && e.code === 'KeyY') { e.preventDefault(); this.redo(); return; }
			if (mod && e.code === 'KeyS') { e.preventDefault(); download(`${this.p.name}.editor.json`, serialize(this.p)); return; }
			if (mod) { return; }
			// The 3D view takes WASD / QE while the mouse is over it
			if (this.preview.game.canvas.matches(':hover')) {
				if (e.code === 'KeyG') { this.preview.toggleWalk(); }
				return;
			}
			if (/^Digit[1-8]$/.test(e.code)) { this.setStorey(Number(e.code.slice(5)) - 1); return; }
			if (e.code === 'Period') {
				const i = DIRS.findIndex(d => d.v === this.dir);
				this.dir = DIRS[(i + 1) % 4].v;
				const ci = CORNERS.findIndex(d => d.v === this.corner);
				if (this.tool === 'diag') { this.corner = CORNERS[(ci + 1) % 4].v; }
				this.buildOptions(); this.drawGrid();
				return;
			}
			if (e.code === 'KeyG') { this.preview.toggleWalk(); return; }
			const t = TOOLS.find(d => `Key${d.key}` === e.code);
			if (t) { this.setTool(t.id); }
		});
	}

	private bindPreview(): void {
		this.preview.events_ = {
			hover: cell => {
				this.hover = cell && cellIndex(this.p, cell.x, cell.y) >= 0 ? cell : null;
				this.preview.setCursor(this.hover);
				this.drawGrid(); this.updateStatus();
			},
			paint: (cell, button) => { if (cellIndex(this.p, cell.x, cell.y) >= 0) { this.paintAt(cell, button); } },
			walk: on => {
				const btn = document.getElementById('walk');
				if (btn) { btn.textContent = on ? '■ Stop (Esc)' : '▶ Walk'; }
				const tip = document.getElementById('tip');
				if (tip) {
					tip.textContent = on
						? 'Mouse: look · WASD: move · Shift: run · Space: jump · Esc: back to the editor'
						: 'Drag: turn · Right drag: pan · Wheel: zoom · WASD/QE: move · Ctrl+click: paint';
				}
			}
		};
		document.getElementById('walk')?.addEventListener('click', () => this.preview.toggleWalk());
		const help = document.getElementById('help')!;
		help.innerHTML = HELP;
		document.getElementById('helpbtn')?.addEventListener('click', () => help.classList.toggle('show'));
	}

	// -----------------------------------------------------------------
	// Changes, preview, status

	/** Call after the project changed: redraw, re-bake the preview, autosave. */
	private changed(): void {
		this.drawGrid();
		this.updateStoreyButtons();
		this.updateStatus();
		this.schedulePreview();
		this.persist();
	}

	private refreshAll(): void {
		this.setTool(this.tool);
		this.setStorey(this.storey);
		this.syncSettings();
		this.buildOptions();
		this.changed();
	}

	private schedulePreview(): void {
		clearTimeout(this.previewTimer);
		this.previewTimer = window.setTimeout(() => this.updatePreview(), 90);
	}

	private updatePreview(): void {
		if (!this.textureKey) { return; }
		try {
			const level = bake(this.p, { tileset: this.textureKey, topStorey: this.cutaway ? this.storey : undefined });
			this.preview.applyLevel(level, level.lights, level.spawn, this.p.env);
		}
		catch (e) {
			console.error(e);
			this.flash(`Preview failed: ${String(e)}`);
		}
	}

	private centerPreview(): void {
		const p = this.p;
		this.preview.focus((p.width / 2) * TILE_PX, (p.height / 2) * TILE_PX, 0);
	}

	private exportLevel(): void {
		const level = bake(this.p, { tileset: 'tiles' });
		const text = JSON.stringify(level);
		download(`${this.p.name}.level.json`, text);
		this.flash('Exported. Load the tileset PNG as "tiles" and call diorama.loadLevel(level).');
	}

	private flashTimer = 0;
	private flashText = '';
	private flash(text: string): void {
		this.flashText = text;
		this.updateStatus();
		clearTimeout(this.flashTimer);
		this.flashTimer = window.setTimeout(() => { this.flashText = ''; this.updateStatus(); }, 4000);
	}

	private updateStatus(): void {
		if (!this.status) { return; }
		if (this.flashText) { this.status.textContent = this.flashText; this.status.style.color = 'var(--warn)'; return; }
		this.status.style.color = '';
		const p = this.p, c = this.hover, s = this.storey;
		const used = usedStoreys(p);
		let text = `storey ${s + 1}/${MAX_STOREYS} (${used} used) · ${p.width}×${p.height} · storey height ${p.storeySteps * p.step}u`;
		const i = c ? cellIndex(p, c.x, c.y) : -1;
		if (c && i >= 0) {
			const g = p.storeys[s];
			const kind = ['empty', 'floor', 'wall'][g.k[i]];
			const base = s * p.storeySteps * p.step;
			text = `cell ${c.x},${c.y} · ${kind}`;
			if (g.k[i] !== KIND.VOID) { text += ` · floor h ${g.h[i]} (${base + g.h[i] * p.step}u)`; }
			if (g.k[i] === KIND.FLOOR) {
				text += ` · ceiling ${g.ch[i]}${g.c[i] ? ` tile #${g.c[i]}` : ' open'} · tile #${g.f[i]}`;
				if (g.st[i]) { text += ` · ${g.rp[i] ? 'ramp' : 'stairs'} ${'·NESW'[g.st[i]]}`; }
				if (g.dg[i]) { text += ' · diagonal'; }
			}
			text += ` · storey ${s + 1}`;
		}
		this.status.textContent = text;
	}

	// -----------------------------------------------------------------
	// Drawing the grid

	drawGrid(): void {
		const p = this.p, z = this.zoom, ctx = this.gridCtx, s = this.storey;
		const W = p.width * z, H = p.height * z;
		if (this.gridCanvas.width !== W || this.gridCanvas.height !== H) {
			this.gridCanvas.width = W; this.gridCanvas.height = H;
		}
		ctx.imageSmoothingEnabled = false;
		ctx.fillStyle = '#07090d';
		ctx.fillRect(0, 0, W, H);
		const g = p.storeys[s];
		const below = s > 0 ? p.storeys[s - 1] : null;
		const above = s + 1 < MAX_STOREYS ? p.storeys[s + 1] : null;
		const showHeights = this.tool === 'height' || this.tool === 'ceilh' || z >= 22;

		for (let y = 0; y < p.height; y++) {
			for (let x = 0; x < p.width; x++) {
				const i = y * p.width + x, px = x * z, py = y * z;
				const k = g.k[i];
				if (k === KIND.VOID) {
					if (this.ghost && below && below.k[i] !== KIND.VOID) {
						ctx.globalAlpha = 0.28;
						this.drawTile(ctx, below.k[i] === KIND.FLOOR ? below.f[i] : below.w[i], px, py, z);
						ctx.globalAlpha = 1;
						if (below.k[i] === KIND.WALL) { ctx.fillStyle = '#0008'; ctx.fillRect(px, py, z, z); }
					}
					else {
						ctx.fillStyle = (x + y) % 2 ? '#0c1016' : '#0e131a';
						ctx.fillRect(px, py, z, z);
					}
					continue;
				}
				if (k === KIND.WALL) {
					this.drawTile(ctx, g.w[i], px, py, z);
					ctx.fillStyle = 'rgba(0,0,0,0.45)';
					ctx.fillRect(px, py, z, z);
					ctx.strokeStyle = 'rgba(255,200,120,0.35)';
					ctx.beginPath(); ctx.moveTo(px, py + z); ctx.lineTo(px + z, py); ctx.stroke();
					continue;
				}
				// Floor: darker when low, lighter when high
				this.drawTile(ctx, g.f[i], px, py, z);
				const hgt = g.h[i];
				if (hgt > 0) { ctx.fillStyle = `rgba(255,255,255,${Math.min(0.45, hgt * 0.06)})`; ctx.fillRect(px, py, z, z); }
				if (hgt < 0) { ctx.fillStyle = `rgba(0,0,40,${Math.min(0.6, -hgt * 0.12)})`; ctx.fillRect(px, py, z, z); }
				if (g.dg[i]) { this.drawDiagonal(ctx, px, py, z, g.dg[i], g.w[i]); }
				if (g.st[i]) { this.drawSlope(ctx, px, py, z, g.st[i], !!g.rp[i]); }
				// Open sky: a small notch in the top right corner
				if (!g.c[i]) {
					ctx.fillStyle = '#5ae1ff';
					ctx.beginPath(); ctx.moveTo(px + z, py); ctx.lineTo(px + z - z * 0.3, py); ctx.lineTo(px + z, py + z * 0.3); ctx.fill();
				}
				// Covered by the storey above: a dotted edge
				if (above && above.k[i] !== KIND.VOID && z >= 14) {
					ctx.fillStyle = 'rgba(224,96,255,0.55)';
					ctx.fillRect(px + 1, py + 1, 2, 2);
				}
				if (showHeights && (hgt !== 0 || (this.tool === 'ceilh' && g.ch[i] !== p.storeySteps))) {
					ctx.font = `bold ${Math.max(8, Math.floor(z * 0.38))}px ui-monospace, monospace`;
					ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
					const label = this.tool === 'ceilh' ? `^${g.ch[i]}` : String(hgt);
					ctx.fillStyle = '#000c'; ctx.fillText(label, px + 3, py + z - 1);
					ctx.fillStyle = hgt < 0 ? '#9cc8ff' : '#fff'; ctx.fillText(label, px + 2, py + z - 2);
				}
			}
		}

		// Grid lines
		ctx.strokeStyle = 'rgba(140,170,220,0.12)';
		ctx.lineWidth = 1;
		ctx.beginPath();
		for (let x = 0; x <= p.width; x++) { ctx.moveTo(x * z + 0.5, 0); ctx.lineTo(x * z + 0.5, H); }
		for (let y = 0; y <= p.height; y++) { ctx.moveTo(0, y * z + 0.5); ctx.lineTo(W, y * z + 0.5); }
		ctx.stroke();

		// Lights of this storey
		for (const l of p.lights) {
			if (l.storey !== s) { continue; }
			const lx = (l.x / TILE_PX) * z, ly = (l.y / TILE_PX) * z;
			const col = `#${l.color.toString(16).padStart(6, '0')}`;
			ctx.strokeStyle = col + '55';
			ctx.beginPath(); ctx.arc(lx, ly, (l.radius / TILE_PX) * z, 0, Math.PI * 2); ctx.stroke();
			ctx.fillStyle = col; ctx.strokeStyle = '#000';
			ctx.beginPath(); ctx.arc(lx, ly, Math.max(3, z * 0.2), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
		}

		// Spawn
		const sp = p.spawn;
		if (sp.storey === s) {
			const sx = (sp.x / TILE_PX) * z, sy = (sp.y / TILE_PX) * z, r = Math.max(4, z * 0.32);
			ctx.fillStyle = '#e060ff'; ctx.strokeStyle = '#fff';
			ctx.beginPath();
			ctx.moveTo(sx + Math.cos(sp.angle) * r * 1.4, sy + Math.sin(sp.angle) * r * 1.4);
			ctx.lineTo(sx + Math.cos(sp.angle + 2.4) * r, sy + Math.sin(sp.angle + 2.4) * r);
			ctx.lineTo(sx + Math.cos(sp.angle - 2.4) * r, sy + Math.sin(sp.angle - 2.4) * r);
			ctx.closePath(); ctx.fill(); ctx.stroke();
		}

		// Hover, rectangle and stairwell preview
		const hv = this.hover;
		if (hv && cellIndex(p, hv.x, hv.y) >= 0) {
			ctx.lineWidth = 2;
			const st = this.stroke;
			if (st?.rect) {
				const x0 = Math.min(st.rect.x0, hv.x), x1 = Math.max(st.rect.x0, hv.x);
				const y0 = Math.min(st.rect.y0, hv.y), y1 = Math.max(st.rect.y0, hv.y);
				ctx.strokeStyle = st.alt ? '#ff6b6b' : '#5ae1ff';
				ctx.strokeRect(x0 * z + 1, y0 * z + 1, (x1 - x0 + 1) * z - 2, (y1 - y0 + 1) * z - 2);
			}
			else if (this.tool === 'stairwell') {
				const d = DIR_STEP[this.dir];
				for (let k = 0; k < 3; k++) {
					ctx.strokeStyle = k < 2 ? '#ffb347' : '#e060ff';
					ctx.strokeRect((hv.x + d.x * k) * z + 1, (hv.y + d.y * k) * z + 1, z - 2, z - 2);
				}
			}
			else {
				ctx.strokeStyle = '#fff';
				ctx.strokeRect(hv.x * z + 1, hv.y * z + 1, z - 2, z - 2);
			}
			ctx.lineWidth = 1;
		}
	}

	private drawSlope(ctx: CanvasRenderingContext2D, px: number, py: number, z: number, dir: number, ramp: boolean): void {
		const a = DIR_ANGLE[dir];
		const cx = px + z / 2, cy = py + z / 2;
		ctx.save();
		ctx.translate(cx, cy);
		ctx.rotate(a);
		if (ramp) {
			const grad = ctx.createLinearGradient(-z / 2, 0, z / 2, 0);
			grad.addColorStop(0, 'rgba(0,0,0,0.35)'); grad.addColorStop(1, 'rgba(255,255,255,0.3)');
			ctx.fillStyle = grad; ctx.fillRect(-z / 2, -z / 2, z, z);
		}
		else {
			for (let k = 0; k < 4; k++) {
				ctx.fillStyle = `rgba(${k % 2 ? '0,0,0' : '255,255,255'},${0.1 + k * 0.06})`;
				ctx.fillRect(-z / 2 + (k * z) / 4, -z / 2, z / 4, z);
			}
		}
		ctx.strokeStyle = '#ffb347'; ctx.fillStyle = '#ffb347'; ctx.lineWidth = Math.max(1.5, z / 14);
		ctx.beginPath(); ctx.moveTo(-z * 0.3, 0); ctx.lineTo(z * 0.22, 0); ctx.stroke();
		ctx.beginPath(); ctx.moveTo(z * 0.36, 0); ctx.lineTo(z * 0.14, -z * 0.16); ctx.lineTo(z * 0.14, z * 0.16); ctx.closePath(); ctx.fill();
		ctx.restore();
	}

	private drawDiagonal(ctx: CanvasRenderingContext2D, px: number, py: number, z: number, diag: number, wall: number): void {
		const c = CORNER_SIGN[diag];
		if (!c) { return; }
		const cx = c.sx > 0 ? px + z : px, cy = c.sy > 0 ? py + z : py;
		const ox = c.sx > 0 ? px : px + z, oy = c.sy > 0 ? py : py + z;
		ctx.save();
		ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ox, cy); ctx.lineTo(cx, oy); ctx.closePath();
		ctx.clip();
		this.drawTile(ctx, wall, px, py, z);
		ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(px, py, z, z);
		ctx.restore();
		ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2;
		ctx.beginPath(); ctx.moveTo(ox, cy); ctx.lineTo(cx, oy); ctx.stroke();
		ctx.lineWidth = 1;
	}
}

const HELP = `
<h2>Level editor</h2>
<p>Paint on the grid at the left; the 3D view on the right updates as you go. Everything is saved in your browser automatically. <b>Save</b> keeps a project file, <b>Export level</b> writes <code>LevelData</code> JSON for <code>diorama.loadLevel()</code> (with <b>Tiles PNG</b> loaded as texture <code>"tiles"</code>).</p>
<ul>
<li><kbd>F</kbd> floor, <kbd>W</kbd> wall, <kbd>C</kbd> ceiling, <kbd>E</kbd> erase, <kbd>H</kbd> / <kbd>J</kbd> floor / ceiling height, <kbd>S</kbd> stairs, <kbd>R</kbd> ramp, <kbd>D</kbd> diagonal wall, <kbd>U</kbd> stairs up a storey, <kbd>P</kbd> spawn, <kbd>L</kbd> light, <kbd>I</kbd> pick.</li>
<li>Left click paints, right click is the opposite (hole, lower, remove). <kbd>Shift</kbd>+drag paints a rectangle. <kbd>.</kbd> rotates the direction. <kbd>Ctrl</kbd>+wheel zooms the grid.</li>
<li><kbd>1</kbd>…<kbd>8</kbd> select the storey. <kbd>Ctrl+Z</kbd> / <kbd>Ctrl+Y</kbd> undo / redo.</li>
<li>3D view: drag to turn, right drag to pan, wheel to zoom, <kbd>WASD</kbd> / <kbd>QE</kbd> to move, <kbd>Ctrl</kbd>+click to paint, <kbd>G</kbd> to walk.</li>
</ul>
<h2>Storeys</h2>
<p>Up to 8 storeys are stacked, each <i>storey height</i> above the one below. Empty cells of a storey are holes: you see and fall into the storey below. A floor of a storey is the ceiling of the room under it. Use <b>Up ↑</b> to build stairs between storeys: two slope cells open to the sky and a landing on the storey above. Ramps and stairs that rise to the floor of the storey above take you up; walking off an edge drops you down.</p>
`;
