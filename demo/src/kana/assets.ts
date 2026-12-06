import type * as Phaser from 'phaser';
import { KANA_FONT } from './kana';
import { createMonsters } from './monsters';
import { canvas, hash, inEllipse, mix, paint, type PixelFn, type RGB, shade, sphere } from './pixels';

export { MONSTER_FRAME, MONSTER_KINDS, MONSTER_TEX, monsterColor, monsterFrame, type MonsterKind, THEME_GUARDIAN, THEME_MONSTERS, THEME_PREFIX } from './monsters';

/**
 * All art of "Dungeons & Kanas" is generated at runtime on canvases, like the rest of
 * the demo: five dungeon themes (tiles), the yokai (monsters.ts), the loot and the gate.
 */

/** Texture keys. */
export const TEX = {
	TILES: 'dk-tiles',
	ITEMS: 'dk-items',
	DOOR: 'dk-door',
	SWORD: 'dk-sword',
	SHIELD: 'dk-shield',
	SPARK: 'dk-spark'
} as const;

// ---------------------------------------------------------------------------
// Tiles: 5 themes, 8 tiles each (one row of the tileset per theme), 64 x 64 pixels

/** Tile size in pixels (one logical pixel per pixel: detailed tiles). */
const T = 64;
/** Number of tiles per theme. */
export const THEME_TILES = 8;

/** Tile slots within a theme. The level uses `tileOf(theme, slot)`. */
export const SLOT = { FLOOR: 0, FLOOR2: 1, CEILING: 2, WALL: 3, WALL2: 4, WALL_DECO: 5, WALL_SPECIAL: 6, FLOOR_DECO: 7 } as const;

/**
 * The tile number (1-based) of a slot in a theme.
 *
 * @param theme - Theme index.
 * @param slot - A value of `SLOT`.
 *
 * @returns The tile number for the level layers.
 */
export function tileOf(theme: number, slot: number): number {
	return theme * THEME_TILES + slot + 1;
}

/** The look of one dungeon theme. */
export interface Theme {
	/** Shown when the floor starts. */
	name: string;
	/** A kanji painted on the hanging scrolls of the theme. */
	kanji: string;
	/** Main wall color. */
	wall: RGB;
	/** Mortar / dark lines. */
	mortar: RGB;
	/** Floor color. */
	floor: RGB;
	/** Ceiling color. */
	ceiling: RGB;
	/** Accent (lantern glow, crystals...). */
	accent: RGB;
	/** Fog color (0xRRGGBB). */
	fog: number;
	/** Ambient light. */
	ambient: { r: number; g: number; b: number };
	/** The colors of the lanterns placed in the level. */
	lamps: number[];
	/** Torch color of the player. */
	torch: { r: number; g: number; b: number };
	/** Wall pattern. */
	style: 'stone' | 'wood' | 'ice' | 'bamboo' | 'void';
}

/** The five themes; floor n uses theme (n - 1) % 5. */
export const THEMES: Theme[] = [
	{
		name: 'Mossy Crypt', kanji: '苔', wall: [104, 108, 96], mortar: [36, 40, 34], floor: [92, 86, 76], ceiling: [52, 50, 46], accent: [120, 175, 70],
		fog: 0x0a0c08, ambient: { r: 0.55, g: 0.58, b: 0.5 }, lamps: [0xffa040, 0xffc060], torch: { r: 1, g: 0.72, b: 0.42 }, style: 'stone'
	},
	{
		name: 'Vermilion Shrine', kanji: '社', wall: [176, 50, 36], mortar: [44, 18, 14], floor: [190, 168, 110], ceiling: [62, 34, 26], accent: [255, 196, 110],
		fog: 0x140806, ambient: { r: 0.62, g: 0.52, b: 0.46 }, lamps: [0xff7030, 0xffb040, 0xff5050], torch: { r: 1, g: 0.76, b: 0.52 }, style: 'wood'
	},
	{
		name: 'Frost Caverns', kanji: '氷', wall: [126, 168, 210], mortar: [36, 58, 92], floor: [160, 186, 210], ceiling: [64, 86, 118], accent: [170, 245, 255],
		fog: 0x08101c, ambient: { r: 0.52, g: 0.62, b: 0.78 }, lamps: [0x60e0ff, 0x80a0ff, 0xc0f0ff], torch: { r: 0.82, g: 0.88, b: 1 }, style: 'ice'
	},
	{
		name: 'Bamboo Hollow', kanji: '竹', wall: [104, 160, 70], mortar: [26, 46, 20], floor: [116, 94, 62], ceiling: [38, 56, 28], accent: [210, 255, 130],
		fog: 0x061006, ambient: { r: 0.52, g: 0.64, b: 0.46 }, lamps: [0xb0ff60, 0xfff080, 0x60ffa0], torch: { r: 1, g: 0.9, b: 0.62 }, style: 'bamboo'
	},
	{
		name: 'Abyss of Echoes', kanji: '闇', wall: [84, 60, 116], mortar: [24, 14, 38], floor: [64, 52, 86], ceiling: [30, 20, 44], accent: [235, 130, 255],
		fog: 0x0a0414, ambient: { r: 0.46, g: 0.4, b: 0.62 }, lamps: [0xd060ff, 0xff60c0, 0x6080ff], torch: { r: 0.92, g: 0.72, b: 1 }, style: 'void'
	}
];

/**
 * Beveled blocks (stone, bricks, flagstones): light top-left edges, dark bottom-right
 * edges, a tone per block, speckles and the odd crack.
 *
 * @returns A brightness factor, or -1 for mortar; `block` gets the block's id.
 */
function bevel(x: number, y: number, bw: number, bh: number, seed: number, offset = true): { f: number; id: number } {
	const row = Math.floor(y / bh);
	const off = offset && row % 2 ? bw / 2 : 0;
	const col = Math.floor((x + off) / bw);
	const bx = (x + off) % bw, by = y % bh;
	const id = col * 31 + row * 17;
	if (bx === 0 || by === 0) { return { f: -1, id }; }
	let f = 0.82 + hash(col, row, seed) * 0.22 + (hash(x, y, seed + 1) - 0.5) * 0.14;
	if (by < 3 || bx < 3) { f += 0.18; }
	else if (by > bh - 4 || bx > bw - 4) { f -= 0.24; }
	// A crack across some blocks
	if (hash(col, row, seed + 2) > 0.8 && Math.abs((bx - bw * 0.3) - (by - bh * 0.2) * 1.6 + Math.sin(by) * 1.2) < 0.7) { f -= 0.4; }
	return { f, id };
}

/** Jittered-cell (Worley) facets: distance to the nearest and second nearest point. */
function facets(x: number, y: number, cell: number, seed: number): { d1: number; d2: number; id: number } {
	const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
	let d1 = 1e9, d2 = 1e9, id = 0;
	for (let j = -1; j <= 1; j++) {
		for (let i = -1; i <= 1; i++) {
			// Wrap the cells so the tile repeats seamlessly
			const n = T / cell, wx = (cx + i + n) % n, wy = (cy + j + n) % n;
			const px = (cx + i + hash(wx, wy, seed)) * cell, py = (cy + j + hash(wx, wy, seed + 9)) * cell;
			const d = Math.hypot(x - px, y - py);
			if (d < d1) { d2 = d1; d1 = d; id = wx * 7 + wy * 13; }
			else if (d < d2) { d2 = d; }
		}
	}
	return { d1, d2, id };
}

/** The pattern of a wall. */
function wallFn(t: Theme, variant: number): PixelFn {
	const seed = THEMES.indexOf(t) * 10 + variant;
	return (x, y) => {
		const n = (hash(x, y, seed) - 0.5) * 0.12;
		switch (t.style) {
			case 'stone': {
				const b = bevel(x, y, 32, 16, seed);
				if (b.f < 0) { return variant === 1 && hash(x >> 2, y >> 2, seed) > 0.6 ? shade(t.accent, 0.45) : t.mortar; }
				// Moss creeping down from the top on variant 1
				const drip = hash(x >> 1, 0, seed + 4) * 34 + 6 * Math.sin(x * 0.3);
				if (variant === 1 && y < drip) { return shade(mix(t.accent, [60, 90, 40], hash(x, y, seed + 5)), 0.65 + b.f * 0.4); }
				return shade(t.wall, b.f + n);
			}
			case 'wood': {
				if (variant === 1) {
					// A shoji screen glowing from behind
					if (x < 4 || x > 59 || y < 4 || y > 59) { return shade([70, 34, 22], 0.85 + n + (x < 2 || y < 2 ? 0.3 : 0)); }
					if ((x - 4) % 14 < 2 || (y - 4) % 14 < 2) { return [82, 48, 30]; }
					return shade(mix([250, 238, 208], [255, 210, 150], y / 80), 0.9 + n * 0.5);
				}
				// A beam, a white plaster band and red lacquered planks below
				if (y < 7) { return shade([38, 24, 20], 0.9 + n + (y === 1 ? 0.5 : 0)); }
				if (y < 30) { return shade([226, 214, 192], 0.92 + n * 0.7 - (y < 9 ? 0.2 : 0)); }
				if (y < 34) { return shade([60, 24, 18], 1 + (y === 30 ? 0.6 : 0)); }
				const plank = Math.floor(x / 11);
				if (x % 11 === 0) { return shade(t.mortar, 1.2); }
				const grain = Math.sin(y * 0.4 + plank * 2 + Math.sin(x * 0.7) * 1.5) * 0.06;
				return shade(t.wall, 0.82 + grain + n + (x % 11 === 1 ? 0.2 : 0));
			}
			case 'ice': {
				const fc = facets(x, y, 16, seed);
				if (fc.d2 - fc.d1 < 1.1) { return mix(t.wall, [235, 250, 255], 0.55); }
				let c = shade(t.wall, 0.72 + hash(fc.id, 0, seed) * 0.4 - fc.d1 / 60);
				if (variant === 1) {
					// Glowing crystals growing from the floor
					for (const [cx, w, h] of [[18, 6, 30], [32, 8, 44], [45, 5, 26]] as const) {
						const top = T - h, half = w * (y - top) / h;
						if (y > top && Math.abs(x - cx) < half) { return mix(t.accent, [255, 255, 255], x < cx ? 0.5 : 0.1); }
					}
				}
				if (hash(x, y, seed + 3) > 0.993) { c = [250, 255, 255]; }
				return c;
			}
			case 'bamboo': {
				const w = variant === 1 ? 8 : 11;
				const k = Math.floor(x / w), sx = x % w;
				if (sx === 0) { return shade(t.mortar, 0.8); }
				const round = Math.cos((sx / w - 0.5) * Math.PI);
				const node = (y + k * 13) % 22;
				if (node < 2) { return shade(t.wall, 0.55 + round * 0.3 + (node === 0 ? 0.4 : 0)); }
				// A leaf here and there
				const lx = (k * 23) % T;
				if (variant === 0 && Math.abs((x - lx) - (y - 30 - k * 4) * 0.8) < 2 - Math.abs(y - 36 - k * 4) * 0.25) { return shade(t.accent, 0.7); }
				const base = variant === 1 ? shade(t.wall, 0.7) : t.wall;
				return shade(base, 0.5 + round * 0.55 + n + (sx === 2 ? 0.25 : 0));
			}
			case 'void': {
				const b = bevel(x, y, 24, 12, seed);
				if (b.f < 0) { return hash(b.id, 0, seed) > (variant === 1 ? 0.45 : 0.82) ? t.accent : t.mortar; }
				if (variant === 1) {
					// A glowing sigil
					const r = Math.hypot(x - 32, y - 32);
					if (Math.abs(r - 16) < 1.2 || Math.abs(r - 10) < 0.8 || (r < 16 && (Math.abs(x - 32) < 0.8 || Math.abs(y - 32) < 0.8))) { return mix(t.accent, [255, 255, 255], 0.3); }
				}
				return shade(t.wall, b.f * 0.9 + n);
			}
		}
	};
}

/** A wall with a glowing paper lantern (chōchin) hanging on it. */
function lanternFn(t: Theme): PixelFn {
	const base = wallFn(t, 0);
	return (x, y) => {
		if (Math.abs(x - 31.5) < 0.8 && y < 14) { return [30, 20, 16]; }
		if (y >= 14 && y < 18 && Math.abs(x - 31.5) < 9) { return [36, 24, 20]; }
		if (y >= 50 && y < 54 && Math.abs(x - 31.5) < 9) { return [36, 24, 20]; }
		if (inEllipse(x + 0.5, y + 0.5, 32, 34, 14, 17) && y >= 18 && y < 50) {
			const dx = Math.abs(x + 0.5 - 32) / 14;
			if (y % 4 === 0) { return shade(t.accent, 0.55); }
			// A red mark painted on the paper
			if (Math.abs(x + 0.5 - 32) < 4 && y > 28 && y < 40 && (Math.abs(y - 34) < 1 || Math.abs(x + 0.5 - 32) < 1)) { return [200, 40, 30]; }
			return mix([255, 252, 235], t.accent, 0.25 + dx * 0.6);
		}
		return base(x, y);
	};
}

/** A wall with a hanging scroll (the theme's kanji is painted on after). */
function scrollFn(t: Theme): PixelFn {
	const base = wallFn(t, 0);
	return (x, y) => {
		if (x >= 18 && x < 46 && y >= 6 && y < 58) {
			if (y < 9 || y >= 55) { return Math.abs(x - 31.5) > 13 ? [60, 40, 24] : [90, 60, 36]; }
			if (x < 20 || x >= 44) { return [150, 120, 70]; }
			if (x > 36 && y > 44 && y < 50 && x < 41) { return [200, 40, 30]; }
			return shade([238, 228, 200], 0.92 + hash(x, y, 9) * 0.08);
		}
		return base(x, y);
	};
}

/** A floor pattern; variant 2 draws a magic circle (start and exit tiles). */
function floorFn(t: Theme, variant: number): PixelFn {
	const seed = THEMES.indexOf(t) * 10 + 100 + variant;
	return (x, y) => {
		const n = (hash(x, y, seed) - 0.5) * 0.12;
		if (variant === 2) {
			const r = Math.hypot(x - 31.5, y - 31.5), a = Math.atan2(y - 31.5, x - 31.5);
			if (Math.abs(r - 26) < 1 || Math.abs(r - 20) < 0.7 || (r < 20 && Math.abs(Math.sin(a * 2.5 + r * 0.05)) < 0.06 * (20 - r) / 4)) {
				return mix(t.accent, [255, 255, 255], 0.4);
			}
			if (r > 20 && r < 26 && Math.abs(Math.sin(a * 12)) > 0.85) { return shade(t.accent, 0.7); }
		}
		switch (t.style) {
			case 'wood': {
				// Tatami mats: woven rush with dark cloth borders
				const horizontal = variant === 1;
				const u = horizontal ? y : x, v = horizontal ? x : y;
				if (u % 32 < 3) { return shade([40, 36, 30], 1 + (u % 32 === 1 ? 0.4 : 0)); }
				const weave = (v % 2) ? 0.95 : 1.05;
				return shade(t.floor, (0.85 + n) * weave + Math.sin(u * 0.9) * 0.03);
			}
			case 'bamboo': {
				// Earth with pebbles and tufts of grass
				if (hash(x >> 2, y >> 2, seed) > 0.93 && inEllipse((x % 4) + 0.5, (y % 4) + 0.5, 2, 2, 1.8, 1.4)) { return shade([150, 140, 120], 0.9 + n); }
				if (hash(x, y >> 1, seed + 1) > 0.965) { return shade(t.accent, 0.6 + n); }
				return shade(t.floor, 0.8 + n + hash(x >> 3, y >> 3, seed) * 0.12);
			}
			case 'ice': {
				const b = bevel(x, y, 32, 32, seed, false);
				if (b.f < 0) { return shade(t.mortar, 1.4); }
				const streak = Math.abs(((x + y) % 40) - 12) < 2 ? 0.15 : 0;
				return shade(t.floor, b.f * 0.95 + streak + n * 0.5);
			}
			default: {
				const big = variant === 1 ? 16 : 32;
				const b = bevel(x, y, big, big, seed, variant === 1);
				if (b.f < 0) { return t.style === 'void' && hash(b.id, 1, seed) > 0.7 ? shade(t.accent, 0.8) : t.mortar; }
				return shade(t.floor, b.f * 0.92 + n);
			}
		}
	};
}

/** Ceiling: wooden beams over dark planks. */
function ceilingFn(t: Theme): PixelFn {
	return (x, y) => {
		const by = y % 32;
		if (by < 8) { return shade(t.mortar, 1.6 + (by === 1 ? 0.5 : 0) - (by === 7 ? 0.5 : 0)); }
		if (x % 16 === 0) { return shade(t.ceiling, 0.6); }
		return shade(t.ceiling, 0.8 + hash(x, y, 77) * 0.15 + Math.sin(y * 0.5 + x) * 0.03);
	};
}

/**
 * Creates the tileset: one row of 8 tiles (64 x 64 pixels) per theme.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
function createTiles(scene: Phaser.Scene): void {
	const c = canvas(scene, TEX.TILES, THEME_TILES * T, THEMES.length * T);
	if (!c) { return; }
	THEMES.forEach((t, row) => {
		const fns: PixelFn[] = [floorFn(t, 0), floorFn(t, 1), ceilingFn(t), wallFn(t, 0), wallFn(t, 1), lanternFn(t), scrollFn(t), floorFn(t, 2)];
		fns.forEach((fn, i) => paint(c.ctx, i * T, row * T, T, T, 1, fn));
		// The kanji on the scroll, written with the system's Japanese font
		const ctx = c.ctx;
		ctx.save();
		ctx.fillStyle = '#1c1418';
		ctx.font = `bold 22px ${KANA_FONT}`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(t.kanji, SLOT.WALL_SPECIAL * T + 31, row * T + 28);
		ctx.restore();
	});
	c.tex.refresh();
}

// ---------------------------------------------------------------------------
// Items: 16 x 16 logical pixels, 32 x 32 real

/** Frames of the item sheet. */
export const ITEM = { CHEST: 0, CHEST_OPEN: 1, COIN: 2, POTION: 3, HOURGLASS: 4, SHIELD: 5, LENS: 6, HEART: 7 } as const;

/** The pixel function of an item frame. */
function itemFn(frame: number): PixelFn {
	switch (frame) {
		case ITEM.CHEST: case ITEM.CHEST_OPEN: return (x, y) => {
			const open = frame === ITEM.CHEST_OPEN;
			if (x < 1 || x > 14 || y > 14 || y < (open ? 2 : 5)) { return null; }
			if (open && y < 7) { return y < 4 ? [110, 60, 30] : [255, 230, 120]; }
			if (y === 8 || x === 1 || x === 14) { return [230, 180, 60]; }
			if (x >= 7 && x <= 8 && y >= 7 && y <= 10) { return [250, 220, 100]; }
			return shade([150, 80, 40], 0.85 + hash(x, y, 4) * 0.2);
		};
		case ITEM.COIN: return (x, y) => {
			if (!inEllipse(x, y, 7.5, 7.5, 6, 6)) { return null; }
			if (x === 7 && y > 4 && y < 11) { return [180, 120, 20]; }
			return inEllipse(x, y, 7.5, 7.5, 4.5, 4.5) ? [255, 210, 60] : [220, 160, 30];
		};
		case ITEM.POTION: return (x, y) => {
			if (y < 2 || y > 14) { return null; }
			if (y < 4) { return x > 5 && x < 10 ? [140, 90, 50] : null; }
			if (y < 7) { return x > 6 && x < 9 ? [220, 240, 250] : null; }
			if (!inEllipse(x, y, 7.5, 10.5, 5.5, 4.5)) { return null; }
			return x < 6 && y < 10 ? [255, 180, 190] : [230, 40, 70];
		};
		case ITEM.HOURGLASS: return (x, y) => {
			if (y < 1 || y > 14 || x < 2 || x > 13) { return null; }
			if (y < 3 || y > 12) { return [140, 90, 50]; }
			const w = Math.abs(y - 7.5) * 0.9 + 0.5;
			if (Math.abs(x - 7.5) > w) { return null; }
			return (y > 9 || (y < 6 && y > 4)) ? [255, 220, 120] : [200, 230, 250];
		};
		case ITEM.SHIELD: return (x, y) => {
			if (y < 1 || y > 14) { return null; }
			const w = y < 8 ? 6 : 6 - (y - 8) * 0.9;
			if (Math.abs(x - 7.5) > w) { return null; }
			if (Math.abs(x - 7.5) < 1 || (y === 6)) { return [250, 220, 90]; }
			return Math.abs(x - 7.5) > w - 1.2 ? [160, 170, 190] : [70, 110, 200];
		};
		case ITEM.LENS: return (x, y) => {
			const ring = inEllipse(x, y, 6.5, 6.5, 5, 5) && !inEllipse(x, y, 6.5, 6.5, 3.5, 3.5);
			const glass = inEllipse(x, y, 6.5, 6.5, 3.5, 3.5);
			const handle = x > 9 && y > 9 && x < 14 && y < 14 && Math.abs(x - y) < 1.5;
			if (ring || handle) { return handle ? [130, 80, 40] : [230, 190, 80]; }
			if (glass) { return x + y < 11 ? [240, 250, 255] : [150, 210, 240]; }
			return null;
		};
		default: return (x, y) => {
			// A heart
			const h = inEllipse(x, y, 5, 5.5, 3.5, 3.5) || inEllipse(x, y, 10, 5.5, 3.5, 3.5) || (y > 5 && Math.abs(x - 7.5) < 13.5 - y);
			if (!h || y > 13 || y < 2) { return null; }
			return x < 6 && y < 6 ? [255, 180, 190] : [230, 40, 70];
		};
	}
}

/**
 * Creates the item sheet: 8 frames of 32 x 32 pixels, see `ITEM`.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
function createItems(scene: Phaser.Scene): void {
	const c = canvas(scene, TEX.ITEMS, 8 * 32, 32);
	if (!c) { return; }
	for (let i = 0; i < 8; i++) {
		paint(c.ctx, i * 32, 0, 16, 16, 2, itemFn(i), true);
		// Named frames, so Phaser Images can show the items in the UI
		c.tex.add(`item${i}`, 0, i * 32, 0, 32, 32);
	}
	c.tex.refresh();
}

/**
 * Creates the gate texture (64 x 64): a torii-like gate with a glowing portal inside.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
function createDoor(scene: Phaser.Scene): void {
	const c = canvas(scene, TEX.DOOR, 64, 64);
	if (!c) { return; }
	paint(c.ctx, 0, 0, 32, 32, 2, (x, y) => {
		const red: RGB = [200, 40, 30];
		if (y < 3) { return y === 0 ? [30, 20, 20] : shade(red, 0.9); }
		if (y === 6 || y === 7) { return shade(red, 0.75); }
		if (x < 4 || x > 27) { return shade(red, 0.8 + (x % 3 === 0 ? 0.15 : 0)); }
		if (y < 6) { return [30, 20, 20]; }
		// The portal: concentric glowing rings
		const r = Math.hypot(x - 15.5, (y - 19) * 0.8);
		const v = 0.5 + 0.5 * Math.sin(r * 1.3);
		return mix([40, 120, 200], [200, 250, 255], v * Math.max(0, 1 - r / 18));
	});
	c.tex.refresh();
}

/** Logical size of the first person sword (drawn 3 pixels per logical pixel). */
export const SWORD_SIZE = 90;

/** A gloved fist: shaded leather with knuckle lines. */
function fist(x: number, y: number, cx: number, cy: number, rx: number, ry: number): RGB | null {
	const c = sphere(x, y, cx, cy, rx, ry, [138, 84, 48], 0.35);
	if (!c) { return null; }
	const k = (x + 0.5 - cx + rx) / (rx * 2);
	if (y + 0.5 < cy && Math.abs((k * 4) % 1 - 0.5) > 0.44) { return shade(c, 0.7); }
	return c;
}

/** A small four pointed sparkle. */
function sparkle(x: number, y: number, cx: number, cy: number, r: number): RGB | null {
	const dx = Math.abs(x + 0.5 - cx), dy = Math.abs(y + 0.5 - cy);
	if (dx < 0.6 && dy < r || dy < 0.6 && dx < r) { return dx + dy < 1.2 ? [255, 255, 255] : [150, 225, 255]; }
	return null;
}

/**
 * Creates the first person sword: a gloved fist on a leather grip, an ornate gold
 * crossguard and pommel with blue gems, and a bright double-edged blade with a fuller,
 * from the bottom right towards the top left. Two frames (`f0`, `f1`) with sparkles that
 * twinkle along the blade.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
function createSword(scene: Phaser.Scene): void {
	const size = SWORD_SIZE * 3;
	const c = canvas(scene, TEX.SWORD, size * 2, size);
	if (!c) { return; }
	const ax = 80, ay = 88, bx = 26, by = 4;
	const len = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / len, dy = (by - ay) / len;
	const gold: RGB = [236, 186, 72], gem: RGB = [60, 150, 255];
	const sparkles = [[[30, 26, 3], [52, 44, 2], [20, 46, 2]], [[38, 14, 2], [46, 34, 3], [24, 32, 2]]];
	for (let frame = 0; frame < 2; frame++) {
		paint(c.ctx, frame * size, 0, SWORD_SIZE, SWORD_SIZE, 3, (x, y) => {
			for (const [sx, sy, r] of sparkles[frame]) { const sp = sparkle(x, y, sx, sy, r); if (sp) { return sp; } }
			const px = x + 0.5 - ax, py = y + 0.5 - ay;
			const t = (px * dx + py * dy) / len, v = -px * dy + py * dx;
			if (t < -0.05 || t > 1) { return null; }
			// Pommel with a gem
			const pmx = ax + dx * len * 0.02, pmy = ay + dy * len * 0.02;
			const pd = Math.hypot(x + 0.5 - pmx, y + 0.5 - pmy);
			if (pd < 4.2) { return pd < 2 ? sphere(x, y, pmx, pmy, 2, 2, gem, 1) ?? gem : sphere(x, y, pmx, pmy, 4.2, 4.2, gold, 0.8) ?? gold; }
			// The gloved fist around the grip
			const fx = ax + dx * len * 0.13, fy = ay + dy * len * 0.13;
			const f = fist(x, y, fx + 1.5, fy + 1, 8, 7.5);
			if (f) { return f; }
			if (t < 0.21) {
				if (Math.abs(v) > 2.6) { return null; }
				return ((t * len) % 3 < 1) ? [70, 40, 24] : shade([120, 72, 40], 1.1 - Math.abs(v) * 0.12);
			}
			// Crossguard: gold arms that curl towards the blade, a gem in the middle
			if (t < 0.265) {
				const arm = Math.abs(v), curl = arm > 10 ? (arm - 10) * 0.012 : 0;
				if (arm < 13.5 && Math.abs(t - 0.235 - curl) < 0.022 - arm * 0.0006) {
					const gx = ax + dx * len * 0.237, gy = ay + dy * len * 0.237;
					if (Math.hypot(x + 0.5 - gx, y + 0.5 - gy) < 2.6) { return sphere(x, y, gx, gy, 2.6, 2.6, gem, 1) ?? gem; }
					return shade(gold, 1.15 - Math.abs(t - 0.235) * 12 + (arm % 4 < 1 ? -0.2 : 0));
				}
				return null;
			}
			// Blade: wide, tapering, with a fuller and bright edges, a point at the end
			const w = (4.6 - (t - 0.265) * 1.8) * (t > 0.9 ? (1 - t) / 0.1 : 1);
			if (Math.abs(v) > w) { return null; }
			if (t < 0.3 && Math.abs(v) < w - 1) { return (x + y) % 3 ? shade(gold, 0.9) : [180, 120, 40]; }
			if (Math.abs(v) > w - 1) { return v > 0 ? [250, 254, 255] : [205, 220, 238]; }
			if (Math.abs(v) < 0.8 && t < 0.78) { return [120, 140, 175]; }
			return v > 0 ? mix([225, 236, 248], [255, 255, 255], (t - 0.3) * 0.6) : shade([175, 192, 215], 0.95 + t * 0.15);
		}, true);
		c.tex.add(`f${frame}`, 0, frame * size, 0, size, size);
	}
	c.tex.refresh();
}

/** Logical size of a frame of the first person shield (3 pixels per logical pixel). */
export const SHIELD_SIZE = 66;

/**
 * Creates the first person shield: a wooden heater shield with an iron rim and rivets,
 * an iron boss with a blue gem and a gloved hand gripping its edge. Three frames
 * (`s0`..`s2`): intact, cracked, badly cracked - a shield breaks on its third hit.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
function createShield(scene: Phaser.Scene): void {
	const size = SHIELD_SIZE * 3;
	const c = canvas(scene, TEX.SHIELD, size * 3, size);
	if (!c) { return; }
	const cx = 30;
	/** Half width of the shield at a row: straight sides, then curving to a point. */
	const half = (y: number): number => y < 6 ? 26 - (6 - y) * 0.8 : y < 36 ? 27 : 27 * Math.pow(Math.max(0, 1 - (y - 36) / 28), 0.75);
	const cracks = [[[8, 20], [16, 24], [20, 19], [27, 25]], [[50, 12], [42, 19], [45, 27], [37, 31]], [[30, 58], [26, 48], [33, 42], [28, 35]], [[12, 40], [19, 37], [23, 42]]];
	const onCrack = (x: number, y: number, n: number): boolean => cracks.slice(0, n).some(pts => pts.slice(1).some(([x1, y1], i) => {
		const [x0, y0] = pts[i], vx = x1 - x0, vy = y1 - y0, l2 = vx * vx + vy * vy;
		const u = Math.max(0, Math.min(1, ((x + 0.5 - x0) * vx + (y + 0.5 - y0) * vy) / l2));
		return Math.hypot(x + 0.5 - x0 - vx * u, y + 0.5 - y0 - vy * u) < 0.8;
	}));
	for (let frame = 0; frame < 3; frame++) {
		paint(c.ctx, frame * size, 0, SHIELD_SIZE, SHIELD_SIZE, 3, (x, y) => {
			// The hand and forearm holding it on the right
			const f = fist(x, y, 55, 40, 7, 6.5);
			if (f) { return f; }
			const h = half(y);
			if (y < 1 || y > 64 || Math.abs(x + 0.5 - cx) > h) { return null; }
			const edge = Math.min(h - Math.abs(x + 0.5 - cx), y < 6 ? y - 1 : 99);
			if (onCrack(x, y, frame * 2)) { return [24, 14, 10]; }
			// Iron rim with rivets
			if (edge < 3.6) {
				if (edge > 1 && edge < 2.8 && (Math.round(y + x * 0.3) % 7 === 0)) { return [235, 235, 245]; }
				return shade([150, 156, 170], 0.7 + edge * 0.12 + (x < cx ? 0.15 : -0.05));
			}
			// Iron boss with a blue gem
			const bd = Math.hypot(x + 0.5 - cx, y + 0.5 - 28);
			if (bd < 3.2) { return sphere(x, y, cx, 28, 3.2, 3.2, [70, 160, 255], 1) ?? [70, 160, 255]; }
			if (bd < 7) { return sphere(x, y, cx, 28, 7, 7, [150, 156, 172], 0.8) ?? [150, 156, 172]; }
			// Wooden planks with grain and scratches
			if ((x + 3) % 10 === 0) { return [52, 34, 22]; }
			if (Math.abs(((x * 1.3 + y * 0.6) % 23) - 11) < 0.5 && (x * 7 + y) % 5 > 1) { return [70, 46, 30]; }
			const grain = Math.sin(y * 0.9 + Math.floor((x + 3) / 10) * 2 + Math.sin(x * 0.8)) * 0.05;
			return shade([140, 96, 60], 0.75 + grain + (x < cx ? 0.12 : 0) + hash(x, y, 31) * 0.08);
		}, true);
		c.tex.add(`s${frame}`, 0, frame * size, 0, size, size);
	}
	c.tex.refresh();
}

/**
 * Creates the white particle sheet (4 frames of 8 x 8, from white to grey): the yokai's
 * particles tint it with their own color.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
function createSpark(scene: Phaser.Scene): void {
	const c = canvas(scene, TEX.SPARK, 32, 8);
	if (!c) { return; }
	for (let f = 0; f < 4; f++) {
		const v = 255 - f * 40;
		paint(c.ctx, f * 8, 0, 4, 4, 2, (x, y) => (x === 0 || x === 3) && (y === 0 || y === 3) ? null : [v, v, v]);
	}
	c.tex.refresh();
}

/**
 * Generates every texture of the game (skips the ones that exist already).
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
export function createKanaTextures(scene: Phaser.Scene): void {
	createTiles(scene);
	createMonsters(scene);
	createItems(scene);
	createDoor(scene);
	createSword(scene);
	createShield(scene);
	createSpark(scene);
}
