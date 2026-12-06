import type * as Phaser from 'phaser';
import { frames, hash, mix, Pix, pick, ramp, type Ramp, rgb, type RGB, scaleRGB, sheet, dither } from './pixel';

/**
 * All art of "Nova Lancer", painted at runtime with the pixel painter (pixel.ts):
 * sprites of the ship, weapons, monsters and bosses, one tileset and one sky per stage.
 *
 * `SIZES` lists every sprite sheet with its frame size in texels; core.ts makes the
 * AnimationSheets from it, so keys and sizes are defined in one place.
 */
export const SIZES = {
	ship: [36, 18], option: [12, 12], halo: [24, 24], pshot: [16, 8], lance: [40, 6], ripple: [12, 28], missile: [12, 6],
	burst: [48, 32], charge: [20, 20], bullet: [12, 12], bigbullet: [20, 20], medal: [10, 10], item: [22, 22], spark: [4, 4],
	boomS: [16, 16], boomM: [32, 32], boomL: [48, 48],
	dart: [24, 16], carrier: [26, 20], turret: [22, 16], hatch: [32, 16], spinner: [18, 18], gunship: [44, 26],
	spore: [20, 20], polypSeg: [10, 10], polypHead: [16, 16], leechHead: [20, 16], leechSeg: [14, 14], eye: [26, 26],
	flareHead: [16, 16], flareSeg: [12, 12], phoenix: [28, 20], magmite: [18, 18], volcano: [36, 22],
	shard: [20, 20], prism: [20, 22], icicle: [12, 26], mirror: [20, 20], gate: [12, 16],
	warden: [136, 84], wardenCore: [24, 24], wardenGun: [22, 12],
	matriarch: [120, 120], mEye: [30, 30], tentSeg: [14, 14], tentTip: [18, 18],
	wyrmHead: [42, 32], wyrmSeg: [26, 26],
	colossus: [100, 116], colShard: [18, 30],
	fortress: [100, 272], omPod: [26, 22], omCore: [40, 40], omBrain: [60, 52], white: [2, 2],
	decor: [40, 40], volcbg: [112, 64], vine: [24, 96], skyline: [160, 80], vineLoop: [72, 40], block: [28, 28], spikes: [112, 14],
	mid0: [112, 72], mid1: [88, 88], mid2: [84, 92], mid3: [88, 88], mid4: [80, 104], golemArm: [26, 32]
} as const satisfies Record<string, readonly [number, number]>;

// ---------------------------------------------------------------------------
// Palettes

const INK: RGB = [10, 8, 20];
const WHITE = ramp(0x6070a0, 0x9aa8cc, 0xd0d8ee, 0xffffff);
const STEEL = ramp(0x1a2030, 0x2e3a52, 0x4a5c7e, 0x7088aa, 0xa6bcd8);
const DARKSTEEL = ramp(0x101018, 0x1e2030, 0x30344a, 0x4a5068, 0x6e7690);
const RED = ramp(0x400810, 0x801020, 0xc02838, 0xf05050, 0xff9a8a);
const ORANGE = ramp(0x502000, 0x904000, 0xd07010, 0xffa030, 0xffe080);
const FIRE = ramp(0x701000, 0xc03000, 0xff6a00, 0xffb030, 0xfff0a0, 0xffffff);
const BLUE = ramp(0x081850, 0x1840a0, 0x2878e0, 0x60b8ff, 0xc0ecff);
const CYAN = ramp(0x003840, 0x00707a, 0x10b0b0, 0x60f0e0, 0xd0fff8);
const GREEN = ramp(0x0a2a10, 0x1a5a20, 0x30a030, 0x70e050, 0xd0ffa0);
const PURPLE = ramp(0x200830, 0x481070, 0x7a28b0, 0xb060f0, 0xe8b8ff);
const FLESH = ramp(0x200814, 0x4a1028, 0x7a2040, 0xb04060, 0xe07a8a, 0xffc0c0);
const BONE = ramp(0x403020, 0x7a6448, 0xb8a078, 0xe8dcb8, 0xfffff0);
const BASALT = ramp(0x120a0a, 0x2a1814, 0x45261c, 0x6a3a28, 0x8a5236);
const ICE = ramp(0x101830, 0x203868, 0x3868a8, 0x60a8e0, 0xb0e8ff, 0xffffff);
const CRYSTAL = ramp(0x301040, 0x6030a0, 0xa060e0, 0xe0b0ff, 0xffffff);
const GOLD = ramp(0x402800, 0x806010, 0xc0a020, 0xf0e040, 0xfffff0);
const YELLOW = ramp(0x604000, 0xb08000, 0xf0d020, 0xffff80, 0xffffff);

// ---------------------------------------------------------------------------
// Noise

/** Smooth value noise, periodic with `period` cells (for seamless tiles). */
function vnoise(x: number, y: number, seed: number, period = 1 << 20): number {
	const xi = Math.floor(x), yi = Math.floor(y);
	const fx = x - xi, fy = y - yi;
	const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
	const h = (i: number, j: number): number => hash(((i % period) + period) % period, ((j % period) + period) % period, seed);
	const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
	return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fractal noise, 0..1. `period` is the size of the repeat in pixels at `scale`. */
function fbm(x: number, y: number, scale: number, seed: number, octaves = 3, tile = 0): number {
	let v = 0, amp = 0.5, f = 1 / scale, norm = 0;
	for (let o = 0; o < octaves; o++) {
		const period = tile ? Math.max(1, Math.round(tile * f)) : 1 << 20;
		v += vnoise(x * f, y * f, seed + o * 17, period) * amp;
		norm += amp;
		amp *= 0.5;
		f *= 2;
	}
	return v / norm;
}

/**
 * Cellular (Voronoi) noise, tileable over `size` pixels. Returns the distance to the
 * nearest and second nearest feature point and the id of the nearest cell.
 */
function cells(x: number, y: number, cell: number, seed: number, size = 64): { d1: number; d2: number; id: number } {
	const n = Math.round(size / cell);
	const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
	let d1 = 1e9, d2 = 1e9, id = 0;
	for (let j = -1; j <= 1; j++) {
		for (let i = -1; i <= 1; i++) {
			const gx = cx + i, gy = cy + j;
			const wx = ((gx % n) + n) % n, wy = ((gy % n) + n) % n;
			const px = (gx + 0.15 + hash(wx, wy, seed) * 0.7) * cell, py = (gy + 0.15 + hash(wx, wy, seed + 1) * 0.7) * cell;
			const d = Math.hypot(x - px, y - py);
			if (d < d1) { d2 = d1; d1 = d; id = wx * 131 + wy; }
			else if (d < d2) { d2 = d; }
		}
	}
	return { d1, d2, id };
}

// ---------------------------------------------------------------------------
// Tilesets: 8 tiles of 64 x 64 texels in a 256 x 128 texture, in the layout the
// stages use: 1 terrain, 2 back wall, 3 ceiling, 4-6 animated, 7 alt wall, 8 alt terrain.

/** A pixel function of a 64 x 64 tile. */
type TileFn = (x: number, y: number) => RGB;

/** Paints a tileset texture. */
function tileset(scene: Phaser.Scene, key: string, tiles: TileFn[]): void {
	if (scene.textures.exists(key)) { scene.textures.remove(key); }
	const tex = scene.textures.createCanvas(key, 256, 128)!;
	const ctx = tex.getContext();
	tiles.forEach((fn, i) => {
		const img = ctx.createImageData(64, 64);
		for (let y = 0; y < 64; y++) {
			for (let x = 0; x < 64; x++) {
				const c = fn(x, y);
				img.data.set([c[0], c[1], c[2], 255], (y * 64 + x) * 4);
			}
		}
		ctx.putImageData(img, (i % 4) * 64, (i >> 2) * 64);
	});
	tex.refresh();
}

/** Stage 1: the hull of a derelict battleship in orbit. */
function tilesOrbit(): TileFn[] {
	const panel: TileFn = (x, y) => {
		// Plates of 32 x 16 with seams, rivets and scorch marks
		const px = x % 32, py = y % 16;
		if (px === 0 || py === 0) { return STEEL[0]; }
		if (px === 31 || py === 15) { return STEEL[1]; }
		if ((px === 3 || px === 28) && (py === 3 || py === 12)) { return STEEL[4]; }
		const scorch = fbm(x, y, 16, 3, 3, 64);
		const lum = 0.55 + (0.5 - py / 16) * 0.35 + (hash(x >> 5, y >> 4, 4) - 0.5) * 0.25 - Math.max(0, scorch - 0.6) * 1.6;
		return pick(STEEL, lum, x, y);
	};
	const tower: TileFn = (x, y) => {
		// Superstructure: columns with lit windows
		const col = x % 16;
		if (col < 2) { return DARKSTEEL[1]; }
		if (col === 2) { return DARKSTEEL[3]; }
		const wy = y % 8, wx = (col - 4) % 6;
		if (wy > 2 && wy < 6 && col > 3 && wx < 3) {
			const on = hash(x >> 2, y >> 3, 11) > 0.45;
			return on ? (hash(x >> 4, y >> 3, 12) > 0.7 ? [120, 230, 255] : [255, 200, 110]) : DARKSTEEL[0];
		}
		return pick(DARKSTEEL, 0.5 + (hash(x >> 4, y >> 4, 13) - 0.5) * 0.3, x, y);
	};
	const truss: TileFn = (x, y) => {
		// Girders seen from below: a lattice of diagonals
		const a = (x + y) % 32, b = (x - y + 64) % 32;
		if (a < 3 || b < 3) { return pick(STEEL, a < 1 || b < 1 ? 0.9 : 0.55, x, y); }
		if (y % 32 < 3) { return STEEL[2]; }
		return DARKSTEEL[0];
	};
	const lights = (f: number): TileFn => (x, y) => {
		const base = panel(x, y);
		const ly = y % 32, lx = x % 16;
		if (ly >= 22 && ly <= 25 && lx >= 6 && lx <= 9) {
			const on = ((x >> 4) + f) % 3 === 0;
			return on ? (lx === 7 && ly === 23 ? [255, 255, 220] : [255, 150, 40]) : [90, 40, 20];
		}
		return base;
	};
	const hazard: TileFn = (x, y) => {
		if (y > 20 && y < 44) { return ((x + y) >> 3) % 2 ? [30, 26, 20] : [230, 170, 30]; }
		return panel(x, y);
	};
	const armor: TileFn = (x, y) => {
		// Heavy armour with a pipe running along
		const py = y % 32;
		if (py >= 10 && py <= 17) { return pick(STEEL, 0.95 - Math.abs(py - 12) * 0.13, x, y); }
		if (py === 9 || py === 18) { return INK; }
		if (x % 16 === 5 && (py === 8 || py === 19)) { return ORANGE[3]; }
		return pick(DARKSTEEL, 0.45 + fbm(x, y, 8, 5, 2, 64) * 0.4, x, y);
	};
	return [panel, tower, truss, lights(0), lights(1), lights(2), hazard, armor];
}

/** Stage 2: living tissue of the hive. */
function tilesBio(): TileFn[] {
	const flesh: TileFn = (x, y) => {
		const c = cells(x, y, 12, 21);
		const edge = c.d2 - c.d1;
		if (edge < 1.6) { return FLESH[0]; }
		const lum = 0.75 - c.d1 / 14 + hash(c.id, 0, 22) * 0.25;
		const vein = Math.abs(fbm(x, y, 10, 23, 3, 64) - 0.5) < 0.025;
		return vein ? [255, 110, 140] : pick(FLESH, lum, x, y);
	};
	const ribs: TileFn = (x, y) => {
		// Bone ribs on a dark membrane
		const r = y % 16;
		if (r >= 3 && r <= 9) { return pick(BONE, 0.95 - Math.abs(r - 5) * 0.16 + (hash(x >> 2, y >> 4, 24) - 0.5) * 0.1, x, y); }
		if (r === 2 || r === 10) { return INK; }
		return pick(FLESH, 0.25 + fbm(x, y, 6, 25, 2, 64) * 0.35, x, y);
	};
	const drip: TileFn = (x, y) => {
		const n = fbm(x, y, 12, 26, 3, 64);
		const hole = cells(x, y, 16, 27);
		if (hole.d1 < 4) { return hole.d1 < 2.5 ? [10, 0, 6] : FLESH[1]; }
		return pick(FLESH, 0.2 + n * 0.55, x, y);
	};
	const pustule = (f: number): TileFn => (x, y) => {
		const c = cells(x, y, 21, 28);
		const r = 5 + hash(c.id, 1, 29) * 3;
		if (c.d1 < r) {
			const glow = [0.55, 0.8, 1][f];
			return pick(GREEN, (1 - c.d1 / r) * glow + 0.25, x, y);
		}
		if (c.d1 < r + 1.5) { return FLESH[0]; }
		return flesh(x, y);
	};
	const teeth: TileFn = (x, y) => {
		// A maw of teeth along the middle of the tile
		const t = x % 8;
		const toothTop = y > 16 && y < 30 && y - 16 < 14 - Math.abs(t - 3.5) * 3.5;
		const toothBot = y > 34 && y < 48 && 48 - y < 14 - Math.abs(((x + 4) % 8) - 3.5) * 3.5;
		if (toothTop || toothBot) { return pick(BONE, 0.85 - (t / 8) * 0.4, x, y); }
		if (y >= 28 && y <= 36) { return [20, 0, 8]; }
		return ribs(x, y);
	};
	const membrane: TileFn = (x, y) => {
		const n = fbm(x, y, 16, 30, 3, 64);
		const vein = Math.abs(fbm(x, y, 8, 31, 2, 64) - 0.5) < 0.04;
		return vein ? [150, 40, 80] : pick(PURPLE, 0.05 + n * 0.32, x, y);
	};
	return [flesh, ribs, drip, pustule(0), pustule(1), pustule(2), teeth, membrane];
}

/** Stage 3: basalt and lava. */
function tilesMagma(): TileFn[] {
	const LAVA = ramp(0x801000, 0xd03000, 0xff7000, 0xffc040, 0xfff0a0);
	const rock: TileFn = (x, y) => {
		const c = cells(x, y, 14, 41);
		const edge = c.d2 - c.d1;
		if (edge < 1.2) { return pick(LAVA, 0.3 + (1.2 - edge) * 0.5, x, y); }
		if (edge < 2.2) { return BASALT[0]; }
		return pick(BASALT, 0.35 + (1 - c.d1 / 16) * 0.5 + hash(c.id, 0, 42) * 0.15, x, y);
	};
	const columns: TileFn = (x, y) => {
		// Hexagonal basalt columns
		const col = x % 16;
		if (col === 0) { return INK; }
		const lum = 0.8 - (col / 16) * 0.55 + (hash(x >> 4, y >> 3, 43) - 0.5) * 0.2;
		if (y % 24 === ((x >> 4) * 7) % 24) { return BASALT[0]; }
		return pick(BASALT, lum, x, y);
	};
	const ceil: TileFn = (x, y) => {
		const n = fbm(x, y, 10, 44, 3, 64);
		if (n > 0.68) { return pick(LAVA, (n - 0.68) * 4, x, y); }
		return pick(BASALT, 0.15 + n * 0.5, x, y);
	};
	const lava = (f: number): TileFn => (x, y) => {
		// Cracked crust: dark basalt plates, pulsing glowing seams between them, with the
		// odd bubbling hotspot. The 3 frames drift and pulse to animate the flow.
		const plate = cells(x + f * 2, y - f * 1.5, 11, 45);
		const seam = plate.d2 - plate.d1;
		const pulse = 0.55 + 0.45 * Math.sin(plate.id * 0.9 + f * 2.1);
		if (seam < 1.1) { return pick(LAVA, Math.min(1, (1.1 - seam) * 0.9 * pulse + 0.15), x, y); }
		const n = fbm(x, y, 9, 46, 2, 64);
		const bubble = hash(plate.id, 2, 47) > 0.82 ? Math.max(0, 3.2 - plate.d1) * 0.22 * pulse : 0;
		if (bubble > 0.15) { return pick(LAVA, Math.min(1, bubble), x, y); }
		return pick(BASALT, 0.08 + n * 0.18 + Math.max(0, 1.8 - seam) * 0.18, x, y);
	};
	const obsidian: TileFn = (x, y) => {
		const c = cells(x, y, 16, 47);
		const lum = 0.2 + (c.d2 - c.d1) * 0.05 + (hash(c.id, 3, 48) > 0.8 ? 0.4 : 0);
		return pick(PURPLE, Math.min(lum, 0.5), x, y);
	};
	const crust: TileFn = (x, y) => {
		const n = fbm(x, y, 9, 49, 3, 64);
		if (Math.abs(n - 0.5) < 0.03) { return LAVA[2]; }
		return pick(BASALT, 0.25 + n * 0.5, x, y);
	};
	return [rock, columns, ceil, lava(0), lava(1), lava(2), obsidian, crust];
}

/** Stage 4: crystal caverns. */
function tilesCrystal(): TileFn[] {
	const facets: TileFn = (x, y) => {
		const c = cells(x, y, 13, 61);
		if (c.d2 - c.d1 < 1.1) { return ICE[4]; }
		const lum = 0.25 + hash(c.id, 0, 62) * 0.55 + (y / 64) * -0.1;
		return pick(ICE, lum, x, y);
	};
	const spires: TileFn = (x, y) => {
		const col = x % 21, w = 10;
		const lx = col - w;
		if (Math.abs(lx) < 8) {
			const lum = lx < 0 ? 0.85 + lx * 0.03 : 0.45 - lx * 0.04;
			return pick(CRYSTAL, lum + (y % 16 === 0 ? -0.3 : 0), x, y);
		}
		return pick(ICE, 0.12 + fbm(x, y, 8, 63, 2, 64) * 0.2, x, y);
	};
	const icicles: TileFn = (x, y) => {
		const len = 20 + hash(x >> 2, 0, 64) * 40;
		const inside = y < len - (x % 4 === 0 ? 0 : 0) && Math.abs((x % 4) - 1.5) < 2 * (1 - y / len);
		if (inside) { return pick(ICE, 0.9 - y / len * 0.5, x, y); }
		return pick(ICE, 0.1 + fbm(x, y, 10, 65, 2, 64) * 0.15, x, y);
	};
	const glow = (f: number): TileFn => (x, y) => {
		const c = cells(x, y, 16, 66);
		if (c.d1 < 6) { return pick(CYAN, 1 - c.d1 / 6 * (1.1 - f * 0.25), x, y); }
		return facets(x, y);
	};
	const fossil: TileFn = (x, y) => {
		const d = Math.hypot(x - 32, y - 32), a = Math.atan2(y - 32, x - 32);
		const spiral = Math.abs(((d - a * 4 + 100) % 8) - 4) < 1.2 && d < 26;
		if (spiral) { return BONE[2]; }
		return pick(ICE, 0.3 + fbm(x, y, 12, 67, 3, 64) * 0.3, x, y);
	};
	const snow: TileFn = (x, y) => pick(ICE, 0.45 + fbm(x, y, 6, 68, 3, 64) * 0.35 - (y / 64) * 0.15, x, y);
	return [facets, spires, icicles, glow(0), glow(1), glow(2), fossil, snow];
}

/** Stage 5: the citadel of the Overmind. */
function tilesCitadel(): TileFn[] {
	const plate: TileFn = (x, y) => {
		const px = x % 32, py = y % 32;
		if (px === 0 || py === 0) { return INK; }
		if (py === 16 && px > 4 && px < 28) { return [200, 30, 50]; }
		if (px === 1 || py === 1) { return DARKSTEEL[4]; }
		const greeble = hash(x >> 2, y >> 2, 81) > 0.86 ? 0.25 : 0;
		return pick(DARKSTEEL, 0.4 + greeble + (hash(x >> 5, y >> 5, 82) - 0.5) * 0.2, x, y);
	};
	const machine: TileFn = (x, y) => {
		const px = x % 16;
		if (px >= 3 && px <= 8) { return pick(DARKSTEEL, 0.95 - Math.abs(px - 5) * 0.18, x, y); }
		if (y % 32 > 20 && y % 32 < 28 && px > 9 && px < 15) { return hash(x >> 1, y, 83) > 0.5 ? [40, 255, 140] : [10, 60, 40]; }
		return pick(DARKSTEEL, 0.2 + (y % 4 === 0 ? 0.15 : 0), x, y);
	};
	const grille: TileFn = (x, y) => (x % 6 < 2 || y % 6 < 2 ? DARKSTEEL[2] : [6, 4, 10]);
	const conduit = (f: number): TileFn => (x, y) => {
		const py = y % 32;
		if (py >= 12 && py <= 19) {
			const wave = (x + f * 8) % 24 < 12;
			return pick(RED, (wave ? 0.85 : 0.5) - Math.abs(py - 15.5) * 0.08, x, y);
		}
		return plate(x, y);
	};
	const warn: TileFn = (x, y) => {
		// A skull-like emblem of the Overmind
		const dx = x - 32, dy = y - 30;
		const head = (dx * dx) / 400 + (dy * dy) / 300 < 1;
		const eye = (Math.abs(dx) - 8) ** 2 + (dy + 2) ** 2 < 20;
		if (head && !eye) { return pick(RED, 0.4 + (dy < 0 ? 0.2 : 0), x, y); }
		if (eye) { return [255, 240, 120]; }
		return plate(x, y);
	};
	const circuit: TileFn = (x, y) => {
		const t = (x % 16 === 7 && hash(x >> 4, y >> 3, 84) > 0.4) || (y % 16 === 7 && hash(x >> 3, y >> 4, 85) > 0.4);
		if (t) { return [60, 255, 150]; }
		return pick(DARKSTEEL, 0.25 + fbm(x, y, 8, 86, 2, 64) * 0.2, x, y);
	};
	return [plate, machine, grille, conduit(0), conduit(1), conduit(2), warn, circuit];
}

// ---------------------------------------------------------------------------
// Skies. With `sky.repeat` set so that the whole image spans the view, the image is
// a flat backdrop; its horizontal middle is at the seam of the panorama, so it is
// painted rolled by half its width.

const SKY_W = 480, SKY_H = 270;

function sky(scene: Phaser.Scene, key: string, fn: (x: number, y: number) => RGB): void {
	const p = new Pix(SKY_W, SKY_H);
	p.each((x, y) => fn((x + SKY_W / 2) % SKY_W, y));
	sheet(scene, key, [p]);
}

/** A ringed planet, returns a color or null. */
function planet(x: number, y: number, cx: number, cy: number, r: number, body: Ramp, ring: RGB): RGB | null {
	const dx = x - cx, dy = y - cy;
	// Ring: a thin tilted ellipse, in front of the planet below the equator
	const rx = dx * 0.95 + dy * 0.31, ry = -dx * 0.31 + dy * 0.95;
	const re = (rx * rx) / (r * 1.9) ** 2 + (ry * ry) / (r * 0.38) ** 2;
	const inRing = re < 1 && re > 0.62 && Math.abs((re * 18) % 3 - 1.5) < 1.1;
	const d = Math.hypot(dx, dy) / r;
	if (inRing && (ry > 0 || d > 1)) { return scaleRGB(ring, 0.6 + (1 - re) * 0.8); }
	if (d < 1) {
		const nz = Math.sqrt(1 - d * d);
		const band = Math.sin((dy / r) * 9 + fbm(x, y, 10, 5) * 3) * 0.12;
		return pick(body, (dx / r) * -0.4 + (dy / r) * -0.35 + nz * 0.55 + band + 0.15, x, y);
	}
	return null;
}

function stars(x: number, y: number, seed: number): RGB | null {
	const h = hash(x, y, seed);
	if (h > 0.997) { return [255, 255, 255]; }
	if (h > 0.992) { return [140, 160, 220]; }
	return null;
}

function skies(scene: Phaser.Scene): void {
	sky(scene, 'lsky1', (x, y) => {
		const p = planet(x, y, 330, 95, 62, ramp(0x301848, 0x683060, 0xb85a5a, 0xf0a060, 0xffe0a0), [180, 200, 230]);
		if (p) { return p; }
		const moon = Math.hypot(x - 120, y - 55);
		if (moon < 13) { return pick(WHITE, 0.9 - (x - 120 + y - 55) / 30, x, y); }
		const s = stars(x, y, 1);
		if (s) { return s; }
		const neb = fbm(x, y, 70, 2, 4);
		const t = y / SKY_H;
		const base = mix([4, 4, 16], [10, 18, 44], t);
		if (neb > 0.55) { return mix(base, [70, 30, 110], Math.min(1, (neb - 0.55) * 3) > dither(x, y) ? 0.6 : 0.25); }
		return base;
	});
	sky(scene, 'lsky2', (x, y) => {
		const t = y / SKY_H;
		const n = fbm(x, y * 2, 40, 7, 4);
		const tent = Math.abs(x - 300 - Math.sin(y * 0.04) * 30) < 10 + (SKY_H - y) * 0.06 || Math.abs(x - 90 - Math.sin(y * 0.05 + 1) * 24) < 6 + (SKY_H - y) * 0.04;
		if (tent && y > 60) { return pick(FLESH, 0.12 + n * 0.2, x, y); }
		if (hash(x, y, 8) > 0.995) { return [140, 255, 120]; }
		return mix(mix([30, 4, 20], [90, 20, 50], t), [140, 40, 80], n > 0.6 ? 0.4 : 0);
	});
	sky(scene, 'lsky3', (x, y) => {
		const t = y / SKY_H;
		const sun = Math.hypot(x - 360, y - 120);
		if (sun < 40) { return pick(ramp(0xa01000, 0xff4010, 0xff9030, 0xffe080), 1 - sun / 40 + 0.2, x, y); }
		const ash = fbm(x * 0.5, y * 2.2, 26, 9, 4);
		// A low, jagged horizon of distant ranges, lit from below by the lava
		const ridge = SKY_H - 34 - Math.abs(Math.sin(x * 0.021)) * 22 - Math.abs(Math.sin(x * 0.057 + 1)) * 9;
		if (y > ridge) { return pick(ramp(0x140606, 0x2a0c08, 0x4a1a10), 0.2 + (y - ridge) / 60, x, y); }
		const base = mix([40, 6, 10], [200, 70, 30], t);
		// Glow of the lava over the horizon
		if (y > ridge - 14) { return mix(base, [255, 110, 40], (1 - (ridge - y) / 14) * 0.5); }
		return ash > 0.6 ? mix(base, [30, 10, 10], 0.6) : base;
	});
	sky(scene, 'lsky4', (x, y) => {
		const s = stars(x, y, 4);
		const a1 = Math.sin(x * 0.02 + Math.sin(x * 0.007) * 3) * 25 + 70;
		const d = y - a1;
		if (d > 0 && d < 60) {
			const curtain = fbm(x * 3, y * 0.2, 10, 11, 2);
			const v = (1 - d / 60) * curtain * 1.6;
			if (v > dither(x, y) * 0.9 + 0.2) { return mix([40, 255, 170], [140, 80, 255], d / 60); }
		}
		if (s) { return s; }
		const spire = y > SKY_H - 30 - Math.max(0, 80 - Math.abs((x % 90) - 45) * 4) * hash(Math.floor(x / 90), 0, 12);
		if (spire) { return pick(CRYSTAL, 0.15, x, y); }
		return mix([4, 6, 20], [20, 30, 70], y / SKY_H);
	});
	sky(scene, 'lsky5', (x, y) => {
		const p = planet(x, y, 90, 70, 34, ramp(0x200000, 0x600808, 0xb02010, 0xff6040), [255, 120, 80]);
		if (p) { return p; }
		// The mothership: a huge wedge with rows of lights
		const top = 120 - (x - 140) * 0.18, bottom = 190 + (x - 140) * 0.05;
		if (x > 140 && y > top && y < bottom) {
			if ((y - Math.floor(top)) % 9 === 4 && hash(x >> 1, y, 13) > 0.6) { return [255, 60, 70]; }
			if (hash(x >> 3, y >> 2, 14) > 0.93) { return [80, 255, 160]; }
			return pick(DARKSTEEL, 0.15 + fbm(x, y, 8, 15, 2) * 0.25, x, y);
		}
		const s = stars(x, y, 5);
		if (s) { return s; }
		return mix([6, 2, 10], [30, 8, 24], y / SKY_H);
	});
}

// ---------------------------------------------------------------------------
// Player

/** Pearl carapace of the Lancer, a living ship. */
const PEARL = ramp(0x0c1826, 0x183a52, 0x266a80, 0x48a8b0, 0x98e8d8, 0xf0fff8);
const MEMBRANE = ramp(0x280830, 0x581060, 0x9020a0, 0xd050d8, 0xffa0f0);
const BIOGLOW = ramp(0x003040, 0x00a0b0, 0x40f0e0, 0xc0fff8, 0xffffff);

/**
 * One frame of the Lancer: a bio-ship grown, not built. A ribbed pearl carapace, a
 * swept membrane fin, forked bone mandibles with a spark of energy between them, a
 * glowing engine sac and two tendrils that trail and wave.
 */
function shipFrame(skew: number, f: number): Pix {
	const p = new Pix(36, 18);
	const k = (x: number): number => (x - 18) * skew * 0.08;
	const P = (x: number, y: number): [number, number] => [x, y + k(x)];
	// Tendrils, waving with the frame
	for (const side of [-1, 1]) {
		for (let x = 0; x < 11; x++) {
			const y = 9 + side * (2 + x * 0.12) + Math.sin(x * 0.7 + f * 1.6 + (side > 0 ? 1 : 0)) * (1.6 - x * 0.08) * (11 - x) / 11;
			p.px(x, y + k(x), x < 3 ? MEMBRANE[3] : MEMBRANE[2]);
		}
	}
	// Engine sac: pulses
	p.glow(9, 9 + k(9), 5, BIOGLOW[2], f % 2 ? 0.9 : 0.6);
	p.ellipse(9.5, 9 + k(9), 3.6, 3, BIOGLOW, 'sphere', f % 2 ? 0.25 : 0.05);
	// Ventral and dorsal membrane fins, swept back
	p.poly([P(11, 11), P(23, 11), P(15, 17), P(7, 17.5), P(9, 15)], MEMBRANE, 'vgrad', -0.05);
	p.poly([P(10, 7), P(25, 6), P(18, 1), P(11, 0), P(6, 0.5), P(9, 3)], MEMBRANE, 'vgrad', 0.1);
	// Veins in the membranes
	p.line(P(10, 2)[0], P(10, 2)[1], P(20, 6)[0], P(20, 6)[1], MEMBRANE[4]);
	p.line(P(9, 16)[0], P(9, 16)[1], P(18, 11)[0], P(18, 11)[1], MEMBRANE[3]);
	// The carapace with its ribs
	p.ellipse(20, 9 + k(20), 11.5, 4.6, PEARL, 'sphere', -0.08);
	for (let x = 13; x < 30; x += 4) {
		for (let y = -3; y <= 3; y++) { if (p.solid(x, Math.round(9 + y + k(x)))) { p.px(x, 9 + y + k(x), PEARL[1]); } }
	}
	// Bone mandibles with the energy between them
	p.poly([P(27, 6), P(35, 5.5), P(30, 8)], BONE, 'hgrad', 0.2);
	p.poly([P(27, 12), P(35, 12.5), P(30, 10)], BONE, 'hgrad', 0);
	p.px(33, 9 + k(33), BIOGLOW[f % 2 ? 4 : 3]).px(34, 9 + k(34), BIOGLOW[2]).px(32, 9 + k(32), BIOGLOW[3]);
	// The eye and glowing veins
	p.ellipse(24.5, 7.5 + k(24), 2.2, 1.5, ramp(0x304000, 0xa0e000, 0xf0ff80, 0xffffff), 'sphere', 0.2);
	// A glowing spine along the back and veins on the flank
	for (let x = 12; x < 28; x++) { p.px(x, 5 + Math.abs(x - 20) * 0.08 + k(x), BIOGLOW[(x + f) % 3 === 0 ? 4 : 2]); }
	for (const [x, y] of [[15, 10], [17, 11], [19, 10], [21, 11], [23, 10]] as const) { p.px(x, y + k(x), BIOGLOW[f % 2 ? 3 : 2]); }
	p.outline(INK);
	return p;
}

function player(scene: Phaser.Scene): void {
	sheet(scene, 'ship', [shipFrame(0, 0), shipFrame(0, 1), shipFrame(-1, 0), shipFrame(-1, 1), shipFrame(1, 0), shipFrame(1, 1)]);
	sheet(scene, 'option', frames(4, 12, 12, (p, f) => {
		// A seed pod spawned by the Lancer, pulsing with its light
		p.glow(6, 6, 6, BIOGLOW[2], 0.55 + (f % 2) * 0.25);
		p.ellipse(6, 6, 3.8, 3.2, MEMBRANE, 'sphere', 0.1);
		p.ellipse(6.5, 6, 1.8, 1.6, BIOGLOW, 'sphere', 0.2 + f * 0.05);
		p.px(2 - (f % 2), 6, MEMBRANE[3]);
	}));
	sheet(scene, 'halo', frames(4, 24, 24, (p, f) => {
		// A golden orb in a cage of rotating spikes
		for (let i = 0; i < 6; i++) {
			const a = (i / 6) * Math.PI * 2 + f * (Math.PI / 12);
			p.line(12 + Math.cos(a) * 6, 12 + Math.sin(a) * 6, 12 + Math.cos(a) * 11, 12 + Math.sin(a) * 11, GOLD[3], 2);
		}
		p.ellipse(12, 12, 8, 8, GOLD);
		p.ellipse(12, 12, 4, 4, ramp(0xff4000, 0xff9000, 0xffff80, 0xffffff), 'sphere', 0.2 + (f % 2) * 0.2);
		p.outline(INK);
	}));
	sheet(scene, 'pshot', [
		// 0 pea, 1 vulcan, 2 option shot, 3 halo shot
		...frames(1, 16, 8, p => { p.ellipse(9, 4, 6.5, 2, ramp(0x3878b0, 0x90d0ff, 0xe8f8ff), 'cylH', 0.1); p.outline([10, 30, 60]); }),
		...frames(1, 16, 8, p => { p.ellipse(9, 4, 5.5, 2, ramp(0x805010, 0xd0a040, 0xfff0a0), 'cylH', 0.1); p.outline([50, 24, 0]); }),
		...frames(1, 16, 8, p => { p.ellipse(9, 4, 5, 1.3, ramp(0x204a50, 0x50a0a0, 0xa0e0e0), 'cylH', -0.05); }),
		...frames(1, 16, 8, p => { p.ellipse(8, 4, 4.5, 2, ramp(0x504020, 0x907040, 0xd0b070), 'sphere', -0.05); })
	]);
	sheet(scene, 'lance', frames(2, 40, 6, (p, f) => {
		p.rect(0, 1, 40, 4, BLUE, 'cylH', 0.25 + f * 0.1);
		p.rect(4, 2, 34, 2, WHITE, 'flat', 0.4);
		for (let x = 0; x < 40; x += 6) { p.px(x + f * 3, f ? 0 : 5, BLUE[4]); }
	}));
	sheet(scene, 'ripple', frames(2, 12, 28, (p, f) => {
		for (let y = 0; y < 28; y++) {
			const ny = (y - 13.5) / 13.5;
			const x = 3 + ny * ny * 7;
			const c = pick(GREEN, 1 - Math.abs(ny) * 0.5 + f * 0.1, 0, y);
			p.px(x, y, c).px(x + 1, y, c).px(x + 2, y, GREEN[1]);
		}
	}));
	sheet(scene, 'missile', frames(2, 12, 6, (p, f) => {
		p.px(0, 3, f ? [255, 255, 200] : [255, 160, 40]).px(1, 2, [255, 120, 20]).px(1, 3, [255, 220, 120]).px(1, 4, [255, 120, 20]);
		p.ellipse(7, 3, 4.5, 1.8, PURPLE, 'cylH', 0.2);
		p.px(11, 3, RED[3]);
		p.outline(INK);
	}));
	sheet(scene, 'burst', frames(4, 48, 32, (p, f) => {
		// The charged shot: a crescent of plasma with a trail
		for (let y = 0; y < 32; y++) {
			for (let x = 0; x < 48; x++) {
				const dx = (x - 30) / 18, dy = (y - 16) / 15;
				const d1 = dx * dx + dy * dy;
				const dx2 = (x - 22) / 18;
				const d2 = dx2 * dx2 + dy * dy;
				if (d1 < 1 && d2 > 0.85) {
					const t = (d2 - 0.85) / 0.6;
					p.px(x, y, pick(ramp(0x3010a0, 0x6040ff, 0x60c0ff, 0xc0f0ff, 0xffffff), t + 0.2 + (f % 2) * 0.1, x, y));
				}
				else if (d1 < 1 && x < 26 && (hash(x, y, f) > 0.75 - (x / 26) * 0.5)) {
					p.px(x, y, BLUE[2 + ((x + f) & 1)]);
				}
			}
		}
	}));
	sheet(scene, 'charge', frames(4, 20, 20, (p, f) => {
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2 + f * 0.4, r = 9 - f * 2;
			p.px(10 + Math.cos(a) * r, 10 + Math.sin(a) * r, BLUE[4]);
		}
		p.ellipse(10, 10, 3 + f * 0.6, 3 + f * 0.6, ramp(0x2050ff, 0x80d0ff, 0xffffff), 'sphere', 0.3);
	}));
}

// ---------------------------------------------------------------------------
// Shots, items, effects

function common(scene: Phaser.Scene): void {
	// Enemy bullets: every kind has a white hot core, a colored body, a magenta rim and a
	// dark outline, so they read on any background; frame 1 flashes the rim.
	const danger = (body: RGB, size: number, r: number) => (p: Pix, f: number): void => {
		const c = size / 2;
		p.ellipse(c, c, r + 1, r + 1, f ? ramp(0xff60ff, 0xffb0ff) : ramp(0xc01890, 0xff40c0), 'flat');
		p.ellipse(c, c, r - 0.3, r - 0.3, [scaleRGB(body, 0.8), body, mix(body, [255, 255, 255], 0.5)], 'sphere', 0.1);
		p.ellipse(c - 0.4, c - 0.4, Math.max(1, r * 0.42), Math.max(1, r * 0.42), [[255, 255, 255], [255, 255, 255]], 'flat');
		p.outline(INK);
	};
	sheet(scene, 'bullet', [
		...frames(2, 12, 12, danger([255, 70, 90], 12, 3.6)),
		...frames(2, 12, 12, danger([110, 140, 255], 12, 3.6)),
		...frames(2, 12, 12, danger([255, 200, 60], 12, 3.8)),
		...frames(2, 12, 12, (p, f) => {
			p.poly([[1, 6], [6, 3], [11, 6], [6, 9]], f ? ramp(0xff60ff, 0xffb0ff) : ramp(0xc01890, 0xff40c0), 'flat');
			p.poly([[3, 6], [6, 4.5], [9, 6], [6, 7.5]], [[255, 255, 255], [255, 255, 255]], 'flat');
			p.outline(INK);
		}),
		...frames(2, 12, 12, danger([120, 255, 120], 12, 3.6)),
		...frames(2, 12, 12, danger([200, 110, 255], 12, 3.6))
	]);
	sheet(scene, 'bigbullet', [
		...frames(2, 20, 20, danger([255, 70, 90], 20, 7)),
		...frames(2, 20, 20, danger([200, 110, 255], 20, 7)),
		...frames(2, 20, 20, (p, f) => {
			p.ellipse(10, 10, 8, 8, f ? ramp(0xff60ff, 0xffb0ff) : ramp(0xc01890, 0xff40c0), 'flat');
			p.ellipse(10, 10, 6.5, 6.5, BASALT, 'sphere', 0.2);
			for (let i = 0; i < 6; i++) { p.px(6 + hash(i, f, 3) * 8, 6 + hash(i, f, 4) * 8, [255, 240, 120]); }
			p.outline(INK);
		})
	]);
	// Gold medals from cancelled bullets
	sheet(scene, 'medal', frames(4, 10, 10, (p, f) => {
		const w = [4, 3, 1.2, 3][f];
		p.ellipse(5, 5, w, 4, GOLD, 'cylV', 0.2);
		if (f !== 2) { p.px(5, 4, [255, 255, 255]); }
		p.outline([60, 30, 0]);
	}));
	// Power-up capsules: chrome orbs with a gold equator band, a window onto a glowing
	// core with the letter, and light beaming out in the capsule's color
	const CHROME = ramp(0x202838, 0x4a5468, 0x8a96b0, 0xc8d4ea, 0xffffff);
	const caps: [string, Ramp][] = [['V', RED], ['L', BLUE], ['R', GREEN], ['M', PURPLE], ['S', YELLOW], ['O', ORANGE], ['H', GOLD]];
	sheet(scene, 'item', caps.flatMap(([ch, r]) => frames(2, 22, 22, (p, f) => {
		const c = 11;
		// Beams: a cross of light, longer on the bright frame
		const len = f ? 11 : 8;
		for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
			for (let k = 8; k <= len; k++) { p.px(c + dx * k, c + dy * k, r[Math.max(0, r.length - 1 - (k - 8))]); }
		}
		for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
			for (let k = 6; k <= (f ? 8 : 6); k++) { p.px(c + dx * k, c + dy * k, r[r.length - 2]); }
		}
		p.glow(c, c, 10, r[3], f ? 0.55 : 0.35);
		p.ellipse(c, c, 7.5, 7.5, CHROME, 'sphere', 0.05);
		// Gold band around the equator, with bolts
		p.rect(c - 7, c - 1, 15, 3, GOLD, 'cylH', 0.1);
		for (const x of [c - 5, c + 5]) { p.px(x, c, [255, 255, 220]); }
		// The window and the core
		p.ellipse(c, c, 4.6, 4.6, ramp(0x000000, 0x101018), 'flat');
		p.ellipse(c, c, 4, 4, r, 'sphere', f ? 0.35 : 0.15);
		p.text(ch, c - 1, c - 2, [255, 255, 255]);
		p.px(c - 4, c - 5, [255, 255, 255]).px(c - 3, c - 6, [255, 255, 255]);
		p.outline(INK);
	})));
	const sparkCols: Ramp[] = [FIRE, BLUE, GREEN, FLESH, WHITE, CRYSTAL];
	sheet(scene, 'spark', sparkCols.flatMap(r => frames(4, 4, 4, (p, f) => {
		const c = r[Math.max(0, r.length - 1 - f)];
		if (f < 2) { p.rect(1 - (f ? 0 : 1), 1 - (f ? 0 : 1), f ? 2 : 3, f ? 2 : 3, [c, c], 'flat'); }
		else { p.px(1, 1, c).px(2, 2, f === 3 ? [0, 0, 0] : c); if (f === 3) { p.clear(2, 2); } }
	})));
	const boom = (size: number) => (p: Pix, f: number): void => {
		const R = size / 2 - 1;
		const t = (f + 1) / 8;
		const r = R * Math.min(1, t * 1.6);
		for (let y = 0; y < size; y++) {
			for (let x = 0; x < size; x++) {
				const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / r;
				const n = fbm(x, y, size / 6, f + size, 2);
				if (d > 1 + (n - 0.5) * 0.6) { continue; }
				// Burns out from the inside: late frames have a hole of smoke
				const heat = 1 - t * 0.9 - d * 0.45 + n * 0.3;
				if (t > 0.6 && d < (t - 0.6) * 2.2 && n > 0.45) { continue; }
				const c = heat > 0.25 ? pick(FIRE, heat, x, y) : pick(ramp(0x181010, 0x302420, 0x4a3a34), heat + 0.6, x, y);
				p.px(x, y, c);
			}
		}
	};
	sheet(scene, 'boomS', frames(8, 16, 16, boom(16)));
	sheet(scene, 'boomM', frames(8, 32, 32, boom(32)));
	sheet(scene, 'boomL', frames(8, 48, 48, boom(48)));
}

// ---------------------------------------------------------------------------
// Monsters. Everything that flies faces left (towards the ship).

function enemies(scene: Phaser.Scene): void {
	// Wasp: an insectoid fighter with buzzing wings
	sheet(scene, 'dart', frames(4, 24, 16, (p, f) => {
		const wing = [0, 3, 5, 3][f];
		p.poly([[9, 7], [15, 7 - wing], [22, 2 - wing * 0.5], [16, 8]], MEMBRANE, 'hgrad', 0.15);
		p.poly([[13, 6], [19, 7], [22, 12], [17, 13], [11, 12]], ramp(0x300818, 0x601030, 0xa02848, 0xe05070), 'cylH', 0.05);
		p.ellipse(9, 9, 6.5, 3.6, ramp(0x200a10, 0x501828, 0x8a3040, 0xd06070, 0xffa0a0), 'sphere', 0.1);
		for (let x = 15; x < 22; x += 2) { p.px(x, 9 + ((x >> 1) % 2), [40, 6, 20]); }
		p.ellipse(4.5, 8, 2, 1.6, ramp(0x406000, 0xc0ff20, 0xffffff), 'sphere', 0.3);
		p.line(2, 10, 0, 13, BONE[2]).line(4, 11, 3, 14, BONE[2]);
		p.poly([[9, 10], [15, 11 + wing * 0.4], [20, 14 + wing * 0.3], [13, 12]], MEMBRANE, 'hgrad', -0.1);
		p.outline(INK);
	}));
	// Carrier: a glowing egg sac on a crawling body, heavy with a capsule
	sheet(scene, 'carrier', frames(2, 26, 20, (p, f) => {
		for (let i = 0; i < 4; i++) { p.line(6 + i * 4, 14, 3 + i * 5 + f, 19, BONE[2]); }
		p.ellipse(13, 12, 11, 5, ramp(0x200810, 0x501020, 0x902838, 0xd05060), 'sphere');
		p.ellipse(14, 8, 8.5 + f * 0.5, 6.5 + f * 0.5, ramp(0x500010, 0xa01020, 0xff4040, 0xff9070, 0xffe0c0), 'sphere', 0.1 + f * 0.1);
		p.ellipse(14, 8, 3, 2.5, ramp(0x806000, 0xffd040, 0xffffff), 'sphere', 0.2 + f * 0.2);
		p.ellipse(4, 12, 2, 1.6, ramp(0x406000, 0xc0ff20, 0xffffff), 'sphere', 0.3);
		p.outline(INK);
	}));
	// Turret: barrel angle per frame, from pointing left to pointing up-right
	sheet(scene, 'turret', frames(5, 22, 16, (p, f) => {
		const a = Math.PI - (f / 4) * (Math.PI * 0.75);
		p.line(11, 8, 11 + Math.cos(a) * 10, 8 - Math.sin(a) * 9, DARKSTEEL[3], 3);
		p.line(11, 8, 11 + Math.cos(a) * 10, 8 - Math.sin(a) * 9, DARKSTEEL[4], 1);
		p.ellipse(11, 10, 7, 6, STEEL);
		p.rect(2, 12, 18, 4, DARKSTEEL, 'box');
		p.px(11, 9, [255, 60, 60]);
		p.outline(INK);
	}));
	sheet(scene, 'hatch', frames(3, 32, 16, (p, f) => {
		p.rect(0, 8, 32, 8, STEEL, 'box');
		p.rect(2, 10, 28, 2, [[200, 160, 30], [40, 30, 0]], 'flat');
		const open = f * 5;
		p.poly([[3, 8], [16 - open, 8], [14 - open, 2 + f], [5, 2 + f]], DARKSTEEL, 'vgrad');
		p.poly([[16 + open, 8], [29, 8], [27, 2 + f], [18 + open, 2 + f]], DARKSTEEL, 'vgrad');
		if (f) { p.rect(16 - open, 4, open * 2, 4, [[255, 60, 20], [255, 200, 60]], 'vgrad'); }
		p.outline(INK);
	}));
	sheet(scene, 'spinner', frames(4, 18, 18, (p, f) => {
		for (let i = 0; i < 3; i++) {
			const a = (i / 3) * Math.PI * 2 + (f / 4) * (Math.PI * 2 / 3);
			p.poly([[9, 9], [9 + Math.cos(a) * 8.5, 9 + Math.sin(a) * 8.5], [9 + Math.cos(a + 0.7) * 6, 9 + Math.sin(a + 0.7) * 6]], STEEL, 'hgrad', 0.15);
		}
		p.ellipse(9, 9, 3.5, 3.5, CYAN);
		p.outline(INK);
	}));
	// Gunship: an armoured beetle hulk with a row of eye-cannons
	sheet(scene, 'gunship', frames(2, 44, 26, (p, f) => {
		for (let i = 0; i < 3; i++) { p.line(14 + i * 8, 20, 10 + i * 9 + f * 2, 25, BONE[1]); }
		p.ellipse(24, 14, 19, 8, ramp(0x0a1a14, 0x183828, 0x2a6048, 0x4a9070, 0x90d0a8), 'sphere');
		p.ellipse(26, 9, 16, 7, ramp(0x101828, 0x203050, 0x384c80, 0x6070b8, 0xa8b8f0), 'sphere', 0.05);
		p.line(26, 3, 26, 16, [16, 20, 40]);
		for (let i = 0; i < 4; i++) {
			p.ellipse(7 + i * 2, 11 + i * 2.2, 2.2, 1.6, f ? ramp(0x600000, 0xff3030, 0xffffff) : ramp(0x400000, 0xc02020, 0xff8080), 'sphere', 0.2);
		}
		p.poly([[2, 13], [8, 10], [8, 16]], BONE, 'hgrad', 0.2);
		p.outline(INK);
	}));
	sheet(scene, 'spore', frames(4, 20, 20, (p, f) => {
		const s = [0, 0.6, 1, 0.6][f];
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2 + f * 0.1;
			p.line(10, 10, 10 + Math.cos(a) * (8 + s), 10 + Math.sin(a) * (8 + s), FLESH[3], 1);
		}
		p.ellipse(10, 10, 6 + s, 6 + s, ramp(0x305010, 0x60a020, 0xa0e040, 0xe0ff90), 'sphere');
		p.ellipse(10, 10, 2.5, 2.5, FLESH, 'sphere', 0.2);
		p.outline(INK);
	}));
	sheet(scene, 'polypSeg', frames(1, 10, 10, p => { p.ellipse(5, 5, 4, 4, FLESH, 'sphere', 0.1); p.outline(INK); }));
	sheet(scene, 'polypHead', frames(2, 16, 16, (p, f) => {
		p.ellipse(8, 8, 7, 6, FLESH, 'sphere', 0.15);
		if (f) { p.ellipse(4, 8, 3, 3.5, ramp(0x200000, 0x500010), 'flat'); p.glow(4, 8, 2.5, GREEN[4], 0.8); }
		else { p.line(2, 8, 6, 8, FLESH[0]); }
		p.outline(INK);
	}));
	sheet(scene, 'leechHead', frames(2, 20, 16, (p, f) => {
		p.ellipse(11, 8, 8, 7, PURPLE, 'sphere', 0.1);
		const jaw = f * 2;
		p.poly([[1, 6 - jaw], [8, 5], [8, 8]], BONE, 'flat', 0.3);
		p.poly([[1, 10 + jaw], [8, 11], [8, 8]], BONE, 'flat', 0.1);
		p.ellipse(10, 5, 1.6, 1.6, ramp(0xffff00, 0xffffff), 'flat');
		p.outline(INK);
	}));
	sheet(scene, 'leechSeg', frames(2, 14, 14, (p, f) => {
		p.ellipse(7, 7, 6, 6, PURPLE, 'sphere', f ? 0.1 : -0.05);
		p.line(4, 2, 4, 12, PURPLE[0]);
		p.px(7, 1, BONE[3]).px(7, 12, BONE[3]);
		p.outline(INK);
	}));
	sheet(scene, 'eye', frames(4, 26, 26, (p, f) => {
		p.ellipse(13, 13, 12, 12, FLESH, 'sphere');
		const open = [0, 0.45, 1, 1][f];
		if (open > 0) {
			p.ellipse(13, 13, 9, 9 * open, BONE, 'sphere', 0.15);
			const lx = f === 3 ? 10 : 12;
			p.ellipse(lx, 13, 4.2, 4.2 * Math.min(1, open * 1.3), ramp(0x300000, 0xa00010, 0xff3030, 0xffa060));
			p.ellipse(lx, 13, 1.6, 2.6 * open, [[0, 0, 0], [0, 0, 0]], 'flat');
		}
		else { p.line(4, 13, 22, 13, FLESH[0], 2); }
		p.outline(INK);
	}));
	sheet(scene, 'flareHead', frames(2, 16, 16, (p, f) => {
		p.glow(8, 8, 8, FIRE[2], 0.6);
		p.ellipse(8, 8, 6, 5.5, FIRE, 'sphere', 0.15 + f * 0.15);
		p.px(5, 6, [40, 0, 0]).px(5, 10, [40, 0, 0]);
		p.outline([90, 10, 0]);
	}));
	sheet(scene, 'flareSeg', frames(2, 12, 12, (p, f) => {
		p.ellipse(6, 6, 4.5, 4.5, FIRE, 'sphere', 0.05 + f * 0.2);
		p.outline([90, 10, 0]);
	}));
	sheet(scene, 'phoenix', frames(4, 28, 20, (p, f) => {
		const w = [-7, -2, 5, -2][f];
		p.poly([[12, 9], [22, 9 + w * 0.4], [27, 10 + w], [18, 12]], FIRE, 'hgrad', 0.1);
		p.poly([[3, 10], [9, 7], [18, 9], [22, 12], [14, 14], [26, 17], [10, 14]], ORANGE, 'cylH', 0.05);
		p.poly([[10, 10], [17, 9 - w], [24, 3 + w], [15, 7]], FIRE, 'vgrad', 0.2);
		p.px(6, 9, [255, 255, 255]);
		p.poly([[0, 10], [3, 9], [3, 11]], GOLD, 'flat', 0.2);
		p.outline([80, 0, 0]);
	}));
	sheet(scene, 'magmite', frames(2, 18, 18, (p, f) => {
		p.ellipse(9, 9, 7.5, 7, BASALT, 'sphere', 0.15);
		for (let i = 0; i < 9; i++) {
			const a = i * 2.4, r = 2 + (i % 4) * 1.3;
			p.px(9 + Math.cos(a) * r, 9 + Math.sin(a) * r, FIRE[3 + ((i + f) % 2)]);
		}
		p.ellipse(6, 7, 1.5, 1.5, YELLOW, 'flat', f * 0.3);
		p.outline(INK);
	}));
	sheet(scene, 'volcano', frames(2, 36, 22, (p, f) => {
		p.poly([[0, 22], [13, 4], [23, 4], [36, 22]], BASALT, 'hgrad', 0.1);
		p.poly([[13, 4], [23, 4], [21, 8], [15, 8]], FIRE, 'vgrad', f * 0.2);
		for (let i = 0; i < 4; i++) { p.line(16 + i, 8, 10 + i * 5, 20, FIRE[2 + f]); }
		p.outline(INK);
	}));
	sheet(scene, 'shard', frames(4, 20, 20, (p, f) => {
		const a = (f / 4) * (Math.PI / 2);
		const pts: [number, number][] = [0, 1, 2, 3].map(i => {
			const r = i % 2 ? 6 : 9.5, b = a + (i * Math.PI) / 2;
			return [10 + Math.cos(b) * r, 10 + Math.sin(b) * r];
		});
		p.poly(pts, CRYSTAL, 'hgrad', 0.15);
		p.line(pts[0][0], pts[0][1], pts[2][0], pts[2][1], CRYSTAL[4]);
		p.outline(INK);
	}));
	sheet(scene, 'prism', frames(3, 20, 22, (p, f) => {
		p.rect(3, 16, 14, 6, DARKSTEEL, 'box');
		p.poly([[10, 0], [17, 15], [3, 15]], CRYSTAL, 'hgrad', 0.1);
		p.glow(10, 10, 3 + f * 2, CYAN[4], 0.5 + f * 0.25);
		p.outline(INK);
	}));
	sheet(scene, 'icicle', frames(1, 12, 26, p => {
		p.poly([[1, 0], [11, 0], [6, 25]], ICE, 'hgrad', 0.15);
		p.line(4, 1, 6, 20, ICE[5]);
		p.outline(INK);
	}));
	sheet(scene, 'mirror', frames(4, 20, 20, (p, f) => {
		const sq = Math.abs(Math.cos((f / 4) * Math.PI)) * 8 + 1.5;
		p.ellipse(10, 10, sq, 9, ICE, 'cylV', 0.1);
		p.ellipse(10, 10, Math.max(1, sq - 3), 6, WHITE, 'cylV', 0.2);
		p.rect(9, 0, 2, 20, DARKSTEEL, 'flat');
		p.outline(INK);
	}));
	sheet(scene, 'gate', frames(2, 12, 16, (p, f) => {
		p.rect(0, 0, 12, 16, DARKSTEEL, 'box');
		p.ellipse(6, 8, 4, 4, f ? ramp(0x800010, 0xff2040, 0xffc0c0) : RED);
		p.outline(INK);
	}));
}

// ---------------------------------------------------------------------------
// Bosses

function bosses(scene: Phaser.Scene): void {
	// 1 - IRON WARDEN: its hull is drawn with the mech kit (see mechs())
	// The Warden's core: a red eye with a slit pupil behind two armoured lids
	sheet(scene, 'wardenCore', frames(3, 24, 24, (p, f) => {
		p.glow(12, 12, 11, HOT[2], f === 2 ? 0.7 : 0.3);
		p.ellipse(12, 12, 10, 10, CORE_R, 'sphere', f === 2 ? 0.25 : 0);
		p.ellipse(12, 12, 1.5, 7, ramp(0x100000, 0x300004), 'flat');
		p.px(8, 8, [255, 255, 255]).px(9, 8, [255, 220, 220]);
		const shut = [12, 6, 0][f];
		if (shut) {
			p.poly([[1, 12 - shut], [23, 12 - shut], [23, 12], [12, 13], [1, 12]], GUN, 'vgrad', 0.15);
			p.poly([[1, 12], [12, 13], [23, 12], [23, 12 + shut], [1, 12 + shut]], GUN, 'vgrad', -0.1);
			// The lids leak red light along their seam
			p.line(2, 12, 22, 12, HOT[f ? 3 : 2]);
		}
		p.outline(INK);
	}));
	// Its guns: black turrets with a red eye and a spiked muzzle
	sheet(scene, 'wardenGun', frames(1, 22, 12, p => {
		p.rect(1, 4, 11, 4, GUN, 'cylH', 0.15);
		p.poly([[0, 3], [3, 4], [3, 8], [0, 9]], GUN, 'hgrad', 0.2);
		p.ellipse(15, 6, 6, 5.5, GUN, 'sphere', 0.15);
		p.poly([[13, 1], [17, 1], [19, 0]], GUN, 'flat', 0.3);
		p.glow(14, 6, 3, HOT[2], 0.6);
		p.px(14, 6, HOT[4]).px(13, 6, HOT[2]);
		p.outline(INK);
	}));

	// 2 - MATRIARCH: the brood mother of the hive
	sheet(scene, 'matriarch', frames(2, 120, 120, (p, f) => {
		const s = f * 2;
		p.ellipse(72, 60, 46 + s, 56 + s, FLESH, 'sphere', -0.05);
		for (let i = 0; i < 7; i++) {
			const a = -1.3 + i * 0.43;
			p.ellipse(72 + Math.cos(a) * 34, 60 + Math.sin(a) * 44, 9, 9, ramp(0x305010, 0x60a020, 0xa0e040, 0xe0ff90), 'sphere', f * 0.15);
		}
		for (let i = 0; i < 5; i++) { p.ellipse(100 + (i % 2) * 8, 14 + i * 23, 12, 10, BONE, 'sphere', -0.1); }
		// Maw around the eye socket
		p.ellipse(40, 60, 22, 26, ramp(0x100008, 0x300010, 0x500020), 'sphere');
		for (let i = 0; i < 9; i++) {
			const a = (i / 9) * Math.PI * 2;
			p.poly([[40 + Math.cos(a) * 24, 60 + Math.sin(a) * 28], [40 + Math.cos(a + 0.18) * 24, 60 + Math.sin(a + 0.18) * 28], [40 + Math.cos(a + 0.09) * 15, 60 + Math.sin(a + 0.09) * 18]], BONE, 'flat', 0.2);
		}
		p.outline(INK);
	}));
	sheet(scene, 'mEye', frames(3, 30, 30, (p, f) => {
		const open = [0.15, 0.6, 1][f];
		p.ellipse(15, 15, 13, 13 * open + 1, BONE, 'sphere', 0.1);
		if (f) {
			p.ellipse(13, 15, 7, 7 * open, ramp(0x300040, 0x8010a0, 0xe040ff, 0xffa0ff));
			p.ellipse(12, 15, 2.5, 5 * open, [[0, 0, 0], [0, 0, 0]], 'flat');
		}
		p.outline(INK);
	}));
	sheet(scene, 'tentSeg', frames(1, 14, 14, p => { p.ellipse(7, 7, 6, 6, FLESH, 'sphere'); p.px(5, 4, FLESH[5]); p.outline(INK); }));
	sheet(scene, 'tentTip', frames(2, 18, 18, (p, f) => {
		p.ellipse(9, 9, 7, 7, PURPLE, 'sphere', f * 0.2);
		for (let i = 0; i < 4; i++) {
			const a = Math.PI * 0.75 + i * 0.5;
			p.line(9, 9, 9 + Math.cos(a) * 9, 9 + Math.sin(a) * 9, BONE[3]);
		}
		p.ellipse(9, 9, 2.5, 2.5, GREEN, 'sphere', 0.3);
		p.outline(INK);
	}));

	// 3 - PYRE WYRM: a serpent of living flame
	sheet(scene, 'wyrmHead', frames(2, 42, 32, (p, f) => {
		const jaw = f * 5;
		p.glow(22, 16, 18, FIRE[2], 0.4);
		p.poly([[2, 14 + jaw], [18, 18], [34, 24], [26, 28 + jaw * 0.3], [10, 24 + jaw]], BASALT, 'vgrad', 0.15);
		p.poly([[1, 12], [14, 4], [32, 4], [40, 14], [34, 22], [16, 18]], BASALT, 'cylH', 0.15);
		for (let i = 0; i < 5; i++) { p.poly([[30 - i * 5, 5], [34 - i * 5, 0], [33 - i * 5, 6]], FIRE, 'flat', 0.2); }
		for (let x = 4; x < 16; x += 3) { p.poly([[x, 16], [x + 2, 16], [x + 1, 19]], BONE, 'flat', 0.3); }
		if (f) { p.poly([[3, 16], [16, 18], [10, 22]], FIRE, 'flat', 0.4); }
		p.ellipse(19, 10, 3, 2, YELLOW, 'sphere', 0.3);
		for (let i = 0; i < 6; i++) { p.px(20 + i * 3, 12 + (i % 2) * 4, FIRE[3]); }
		p.outline(INK);
	}));
	sheet(scene, 'wyrmSeg', frames(2, 26, 26, (p, f) => {
		p.glow(13, 13, 13, FIRE[2], 0.35);
		p.ellipse(13, 13, 10, 10, BASALT, 'sphere', 0.2);
		for (let i = 0; i < 12; i++) {
			const a = i * 2.1 + f, r = (i % 5) * 1.8;
			p.px(13 + Math.cos(a) * r, 13 + Math.sin(a) * r, FIRE[3 + (i % 2)]);
		}
		p.poly([[9, 3], [13, -3], [17, 3]], FIRE, 'flat', 0.2 + f * 0.2);
		p.outline(INK);
	}));

	// 4 - PRISM COLOSSUS: a crystal giant
	sheet(scene, 'colossus', frames(2, 100, 116, (p, f) => {
		p.poly([[20, 116], [30, 50], [50, 30], [80, 34], [96, 60], [92, 116]], ICE, 'hgrad', 0.05);
		p.poly([[30, 50], [10, 30], [16, 10], [46, 2], [50, 30]], CRYSTAL, 'hgrad', 0.1);
		p.poly([[50, 30], [46, 2], [76, 8], [80, 34]], CRYSTAL, 'hgrad', -0.1);
		p.poly([[60, 60], [94, 56], [100, 90], [70, 96]], CRYSTAL, 'hgrad', -0.05);
		// The face: two eye slits and a mouth that glows
		p.poly([[22, 26], [36, 22], [38, 28], [24, 31]], [[10, 10, 30], [10, 10, 30]], 'flat');
		p.poly([[24, 27], [34, 24], [35, 27], [26, 29]], f ? CYAN : BLUE, 'flat', 0.3);
		p.ellipse(34, 60, 13, 13, ramp(0x101020, 0x202040, 0x303060), 'sphere');
		for (let i = 0; i < 6; i++) { p.line(40 + i * 8, 70 + (i % 2) * 10, 48 + i * 6, 110, ICE[4]); }
		p.outline(INK);
	}));
	sheet(scene, 'colShard', frames(2, 18, 30, (p, f) => {
		p.poly([[9, 0], [17, 12], [12, 29], [6, 29], [1, 12]], CRYSTAL, 'hgrad', 0.1 + f * 0.15);
		p.line(9, 2, 9, 26, CRYSTAL[4]);
		p.outline(INK);
	}));

	// 5 - OVERMIND: a fortress wall with gun pods and a living core
	sheet(scene, 'fortress', frames(1, 100, 272, p => {
		p.poly([[30, 0], [100, 0], [100, 272], [30, 272], [12, 220], [20, 136], [12, 52]], DARKSTEEL, 'hgrad', 0.05);
		for (let y = 8; y < 272; y += 24) { p.rect(40, y, 54, 18, DARKSTEEL, 'box', 0.08); p.rect(46, y + 7, 42, 3, RED, 'flat', (y % 48) ? 0.1 : 0.4); }
		p.ellipse(38, 136, 30, 40, ramp(0x000000, 0x100008, 0x200810), 'sphere');
		for (let i = 0; i < 8; i++) { p.rect(18, 40 + i * 28, 10, 6, STEEL, 'box'); }
		p.outline(INK);
	}));
	sheet(scene, 'omPod', frames(2, 26, 22, (p, f) => {
		p.rect(8, 2, 18, 18, DARKSTEEL, 'box');
		p.ellipse(10, 11, 8, 8, STEEL);
		p.rect(0, 9, 8, 4, DARKSTEEL, 'cylH', 0.2);
		p.ellipse(10, 11, 3, 3, f ? ramp(0x800000, 0xff4040, 0xffffff) : RED, 'sphere', 0.2);
		p.outline(INK);
	}));
	sheet(scene, 'omCore', frames(4, 40, 40, (p, f) => {
		p.ellipse(20, 20, 17, 17, ramp(0x002010, 0x00602a, 0x20c060, 0x80ffb0, 0xffffff), 'sphere', f === 3 ? 0.3 : 0);
		const shut = [17, 10, 0, 0][f];
		for (let i = 0; i < 4; i++) {
			const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
			const r = 17 - shut;
			const cx = 20 + Math.cos(a) * (r * 0.6 + 6), cy = 20 + Math.sin(a) * (r * 0.6 + 6);
			if (shut) { p.ellipse(cx, cy, 9, 9, DARKSTEEL, 'sphere', 0.1); }
		}
		p.outline(INK);
	}));
	sheet(scene, 'omBrain', frames(4, 60, 52, (p, f) => {
		const s = [0, 1, 2, 1][f];
		p.glow(30, 26, 26 + s, GREEN[3], 0.35);
		p.ellipse(30, 24, 24 + s, 20 + s, ramp(0x300818, 0x701838, 0xb03860, 0xf07090, 0xffc0d0), 'sphere');
		for (let i = 0; i < 9; i++) {
			const y = 10 + i * 3.5;
			for (let x = 10; x < 52; x++) {
				const yy = y + Math.sin(x * 0.45 + i) * 1.6;
				const dx = (x - 30) / (24 + s), dy = (yy - 24) / (20 + s);
				if (dx * dx + dy * dy < 0.85) { p.px(x, yy, [80, 10, 40]); }
			}
		}
		p.ellipse(30, 42, 10, 6, DARKSTEEL, 'cylH');
		p.ellipse(22, 26, 3, 3, ramp(0x206020, 0x40ff80, 0xffffff), 'sphere', f * 0.1);
		p.outline(INK);
	}));
}


// ---------------------------------------------------------------------------
// Decor: things that drift in the background and pass in the foreground

function decor(scene: Phaser.Scene): void {
	const rock = (seed: number, r: Ramp) => (p: Pix): void => {
		for (let y = 0; y < 40; y++) {
			for (let x = 0; x < 40; x++) {
				const a = Math.atan2(y - 20, x - 20), d = Math.hypot(x - 20, y - 20);
				const rad = 14 + Math.sin(a * 3 + seed) * 3 + Math.sin(a * 7 + seed * 2) * 1.5;
				if (d < rad) {
					const crater = cells(x, y, 9, seed).d1 < 2.4;
					const lum = 0.75 - ((x - 20) + (y - 20)) / 40 - d / rad * 0.3 + (crater ? -0.3 : 0);
					p.px(x, y, pick(r, lum, x, y));
				}
			}
		}
		p.outline(INK);
	};
	const list: Pix[] = [
		...frames(1, 40, 40, rock(3, BASALT)),
		...frames(1, 40, 40, rock(8, DARKSTEEL)),
		// 2 hull debris: a bent girder panel
		...frames(1, 40, 40, p => { p.poly([[4, 14], [30, 6], [36, 12], [10, 24]], STEEL, 'vgrad'); p.poly([[10, 24], [36, 12], [34, 20], [12, 32]], DARKSTEEL, 'vgrad'); p.line(8, 18, 32, 9, ORANGE[3]); p.outline(INK); }),
		// 3 spore cluster, 4 drifting jelly
		...frames(1, 40, 40, p => { for (let i = 0; i < 5; i++) { p.ellipse(12 + hash(i, 1, 9) * 16, 12 + hash(i, 2, 9) * 16, 5 + hash(i, 3, 9) * 4, 5 + hash(i, 3, 9) * 4, GREEN, 'sphere', -0.1); } p.outline(INK); }),
		...frames(1, 40, 40, p => { p.ellipse(20, 14, 13, 10, FLESH, 'sphere', 0.1); for (let i = 0; i < 5; i++) { p.line(10 + i * 5, 20, 8 + i * 5 + (i % 2) * 4, 38, FLESH[2]); } p.outline(INK); }),
		// 5 ember, 6 ash rock
		...frames(1, 40, 40, p => { p.glow(20, 20, 10, FIRE[2], 0.8); p.ellipse(20, 20, 4, 4, FIRE, 'sphere', 0.4); }),
		...frames(1, 40, 40, rock(5, ramp(0x1a1010, 0x302020, 0x4a3028, 0x804020))),
		// 7 snow crystal, 8 floating crystal
		...frames(1, 40, 40, p => { for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI; p.line(20 - Math.cos(a) * 9, 20 - Math.sin(a) * 9, 20 + Math.cos(a) * 9, 20 + Math.sin(a) * 9, WHITE[3], 2); } p.ellipse(20, 20, 2.5, 2.5, ICE, 'sphere', 0.5); }),
		...frames(1, 40, 40, p => { p.poly([[20, 2], [30, 16], [24, 38], [16, 38], [10, 16]], CRYSTAL, 'hgrad', 0.05); p.line(20, 4, 20, 34, CRYSTAL[4]); p.outline(INK); }),
		// 9 distant fighter, 10 distant cruiser (lights in the dark)
		...frames(1, 40, 40, p => { p.poly([[4, 20], [24, 15], [36, 18], [36, 22], [24, 25]], DARKSTEEL, 'cylH'); p.px(36, 20, [255, 60, 70]).px(37, 20, [255, 160, 120]); p.outline(INK); }),
		...frames(1, 40, 40, p => { p.poly([[0, 22], [10, 14], [38, 12], [40, 26], [8, 28]], DARKSTEEL, 'cylH', -0.1); for (let x = 12; x < 36; x += 4) { p.px(x, 19, [255, 50, 60]); } p.px(39, 18, [80, 255, 150]); p.outline(INK); }),
		// 11 foreground girder/pillar silhouette, 12 foreground stalagmite
		...frames(1, 40, 40, p => { p.rect(14, 0, 12, 40, DARKSTEEL, 'cylV'); for (let y = 2; y < 40; y += 9) { p.line(14, y, 25, y + 7, DARKSTEEL[3], 2); } p.outline(INK); }),
		...frames(1, 40, 40, p => { p.poly([[4, 40], [18, 2], [22, 2], [36, 40]], BASALT, 'hgrad'); p.outline(INK); }),
		// 13 speed line
		...frames(1, 40, 40, p => { p.line(0, 20, 39, 20, [200, 240, 255]); p.line(10, 21, 39, 21, [120, 180, 220]); }),
		// 14 hanging cables with a broken lamp
		...frames(1, 40, 40, p => {
			for (const [x0, sag] of [[8, 6], [20, 10], [30, 4]] as const) {
				for (let y = 0; y < 34; y++) { p.px(x0 + Math.sin((y / 34) * Math.PI) * sag * 0.3, y, DARKSTEEL[2]); }
			}
			p.rect(16, 30, 9, 6, DARKSTEEL, 'box'); p.px(20, 36, [255, 200, 120]);
			p.outline(INK);
		}),
		// 15 crystal cluster
		...frames(1, 40, 40, p => {
			for (const [x, h, w] of [[10, 26, 5], [19, 36, 7], [29, 22, 5], [24, 16, 4]] as const) {
				p.poly([[x - w, 40], [x, 40 - h], [x + w, 40]], CRYSTAL, 'hgrad', 0.05);
			}
			p.outline(INK);
		}),
		// 16 tentacle
		...frames(1, 40, 40, p => {
			for (let y = 0; y < 40; y++) {
				const w = 2 + (40 - y) * 0.16, x = 20 + Math.sin(y * 0.18) * 6;
				for (let dx = -w; dx <= w; dx++) { p.px(x + dx, y, pick(FLESH, 0.7 - dx / w * 0.35, x + dx, y)); }
				if (y % 6 === 3) { p.px(x - w + 1, y, BONE[3]); }
			}
			p.outline(INK);
		}),
		// 17 pipe junction
		...frames(1, 40, 40, p => {
			p.rect(14, 0, 12, 40, DARKSTEEL, 'cylV');
			p.rect(0, 22, 40, 9, DARKSTEEL, 'cylH');
			p.rect(11, 18, 18, 16, STEEL, 'box', -0.1);
			p.px(20, 26, [255, 60, 60]);
			p.outline(INK);
		}),
		// 18 beacon (off), 19 beacon (on)
		...frames(1, 40, 40, p => { p.rect(16, 22, 8, 10, DARKSTEEL, 'box'); p.ellipse(20, 20, 3, 3, ramp(0x301008, 0x602010), 'sphere'); p.outline(INK); }),
		...frames(1, 40, 40, p => {
			p.glow(20, 20, 16, [255, 160, 60], 0.9);
			p.rect(16, 22, 8, 10, DARKSTEEL, 'box');
			p.ellipse(20, 20, 4, 4, ramp(0xff8020, 0xffe0a0, 0xffffff), 'sphere', 0.3);
			for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; p.line(20 + Math.cos(a) * 6, 20 + Math.sin(a) * 6, 20 + Math.cos(a) * 14, 20 + Math.sin(a) * 14, [255, 230, 170]); }
		}),
		// 20 spark (a hot speck)
		...frames(1, 40, 40, p => { p.rect(18, 18, 4, 4, [[255, 255, 220], [255, 255, 255]], 'flat'); p.px(17, 19, [255, 200, 80]).px(22, 20, [255, 160, 40]); }),
		// 21 falling hull plate
		...frames(1, 40, 40, p => { p.poly([[6, 10], [34, 6], [30, 30], [8, 26]], STEEL, 'hgrad', -0.05); p.line(9, 14, 30, 11, DARKSTEEL[0]); p.line(10, 20, 30, 18, DARKSTEEL[0]); p.px(12, 12, ORANGE[3]); p.outline(INK); }),
		// 22 smoke puff
		...frames(1, 40, 40, p => {
			for (let y = 0; y < 40; y++) {
				for (let x = 0; x < 40; x++) {
					const d = Math.hypot(x - 20, y - 20) / 18 + (fbm(x, y, 7, 91, 3) - 0.5) * 0.7;
					if (d < 1 && (1 - d) * 1.6 > dither(x, y) * 0.8) { p.px(x, y, pick(ramp(0x1a1414, 0x302626, 0x4a3c38, 0x6a5650), 1 - d * 0.7 - (y - 20) / 60, x, y)); }
				}
			}
		}),
		// 23 lava bomb with a trail
		...frames(1, 40, 40, p => { p.glow(20, 20, 9, FIRE[2], 0.7); p.ellipse(20, 20, 4.5, 4.5, FIRE, 'sphere', 0.3); p.px(16, 18, [60, 20, 10]).px(22, 23, [60, 20, 10]); }),
		// 24 snowflake (a soft dot), 25 glowing mote, 26 goo drop
		...frames(1, 40, 40, p => { p.ellipse(20, 20, 3, 3, ramp(0xa0c0e0, 0xe0f0ff, 0xffffff), 'sphere', 0.3); }),
		...frames(1, 40, 40, p => { p.glow(20, 20, 7, [140, 255, 120], 0.8); p.ellipse(20, 20, 2, 2, ramp(0x60ff60, 0xffffff), 'flat'); }),
		...frames(1, 40, 40, p => { p.poly([[20, 12], [24, 22], [20, 27], [16, 22]], ramp(0x305010, 0x80c030, 0xd0ff80), 'hgrad', 0.2); p.outline(INK); }),
		// 27, 28 smoke thinning out (dissolving dither)
		...[0.55, 0.3].map(density => frames(1, 40, 40, p => {
			for (let y = 0; y < 40; y++) {
				for (let x = 0; x < 40; x++) {
					const d = Math.hypot(x - 20, y - 20) / 19 + (fbm(x, y, 7, 92, 3) - 0.5) * 0.8;
					if (d < 1 && (1 - d) * density * 2 > dither(x, y)) { p.px(x, y, pick(ramp(0x1a1414, 0x302626, 0x4a3c38, 0x6a5650), 1 - d * 0.6 - (y - 20) / 60, x, y)); }
				}
			}
		})[0]),
	];
	sheet(scene, 'decor', list);
	// A distant volcano: a basalt cone with lava running down from the crater
	const LAVA = ramp(0x701000, 0xd03000, 0xff7000, 0xffc040, 0xfff0a0);
	sheet(scene, 'volcbg', frames(2, 112, 64, (p, f) => {
		p.poly([[0, 64], [44, 8], [68, 8], [112, 64]], BASALT, 'hgrad', 0.08);
		// Ridges on the flanks
		for (let i = 0; i < 6; i++) { p.line(46 - i * 2, 12, 10 + i * 6, 64, BASALT[0]); p.line(66 + i * 2, 12, 102 - i * 6, 64, BASALT[1]); }
		// Lava streams, wavy, from the crater down
		for (const [x0, dir, len] of [[52, -1, 40], [60, 1, 48], [56, -1, 26]] as const) {
			for (let y = 10; y < 10 + len; y++) {
				const x = x0 + dir * (y - 10) * 0.55 + Math.sin(y * 0.35 + x0) * 1.5;
				const c = LAVA[Math.max(0, 4 - Math.floor((y - 10) / len * 4) - (f ? 0 : 1))];
				p.px(x, y, c).px(x + 1, y, LAVA[1]);
			}
		}
		// The crater and its glow
		p.ellipse(56, 9, 12, 3, LAVA, 'flat', f ? 0.3 : 0.1);
		p.glow(56, 6, 14, LAVA[3], f ? 0.55 : 0.35);
		p.outline(INK);
	}));
	// Slimy vines hanging from the hive's ceiling, anchored at the top edge: 4 lengths
	// (frames 0-3), then a thin slime strand (4) and a strand with a drop about to fall (5)
	const VINE = ramp(0x1c2a08, 0x3a5a12, 0x5e8a1c, 0x8cc03a, 0xc8f070);
	const VFLESH = ramp(0x3a0818, 0x781838, 0xb83860, 0xf07890);
	const VSLIME = ramp(0x2c5010, 0x60a020, 0xa0e050, 0xe8ffb0);
	const vine = (p: Pix, len: number, seed: number): void => {
		let st = seed * 9301 + 49297;
		const rnd = (): number => { st = (st * 9301 + 49297) % 233280; return st / 233280; };
		// Two strands that twist around each other
		for (const [ph, w, r] of [[0, 2, VINE], [Math.PI, 1.6, VFLESH]] as const) {
			for (let y = 0; y < len; y++) {
				const sway = Math.sin(y * 0.16 + ph) * (2.2 + y / len * 1.5) + Math.sin(y * 0.05 + seed) * 1.5;
				const thin = w * (1 - y / len * 0.55);
				p.ellipse(12 + sway, y + 1, thin, 1.2, r, 'sphere', 0.15 - y / len * 0.25);
			}
		}
		// Bulbs and leaf pods along it
		for (let y = 10 + Math.floor(rnd() * 8); y < len - 6; y += 11 + Math.floor(rnd() * 8)) {
			const sx = 12 + Math.sin(y * 0.16) * 3 + Math.sin(y * 0.05 + seed) * 1.5;
			const side = rnd() < 0.5 ? -1 : 1;
			if (rnd() < 0.5) { p.ellipse(sx + side * 3, y, 2.4, 3, VSLIME, 'sphere', 0.2); }
			else { p.poly([[sx, y - 2], [sx + side * 7, y + 1], [sx + side * 2, y + 4]], VINE, 'hgrad', 0.1); }
		}
		// A glistening slime drop at the tip
		const tx = 12 + Math.sin(len * 0.16) * 3 + Math.sin(len * 0.05 + seed) * 1.5;
		p.ellipse(tx, len + 1, 2.4, 3, VSLIME, 'sphere', 0.3);
		p.px(Math.round(tx) - 1, len, VSLIME[3]);
		p.outline(INK);
	};
	const strand = (p: Pix, len: number, drop: boolean): void => {
		for (let y = 0; y < len; y++) { p.px(12 + Math.round(Math.sin(y * 0.1) * 0.6), y, VSLIME[y < len * 0.4 ? 1 : 2]); }
		p.ellipse(12, 2, 3, 2, VSLIME, 'sphere', 0.1);
		if (drop) { p.ellipse(12, len + 2, 2.2, 3, VSLIME, 'sphere', 0.35); p.px(11, len + 1, VSLIME[3]); }
		p.outline(INK);
	};
	sheet(scene, 'vine', [
		...[40, 56, 72, 88].map((len, i) => frames(1, 24, 96, p => vine(p, len, 3 + i * 7))[0]),
		...frames(1, 24, 96, p => strand(p, 30, false)),
		...frames(1, 24, 96, p => strand(p, 44, true))
	]);
	// Distant skylines of the dead shipyards: towers, cranes, chimneys and broken hull
	// ribs, with a few lit windows and a rim of light from the planet; 4 variants
	const SIL = ramp(0x06080e, 0x0c1020, 0x141c30, 0x1e2a44);
	sheet(scene, 'skyline', [11, 23, 37, 53].map(seed => frames(1, 160, 80, p => {
		let st = seed;
		const rnd = (): number => { st = (st * 9301 + 49297) % 233280; return st / 233280; };
		for (let x = 0; x < 160;) {
			const w = 6 + Math.floor(rnd() * 18), h = 14 + Math.floor(rnd() * 52);
			const kind = rnd();
			if (kind < 0.55) {
				// A tower, stepped at the top
				p.rect(x, 80 - h, w, h, SIL, 'hgrad', -0.1);
				if (rnd() < 0.6) { p.rect(x + 2, 80 - h - 6, w - 4, 6, SIL, 'hgrad', -0.15); }
				if (rnd() < 0.5) { p.line(x + w / 2, 80 - h - 6, x + w / 2, 80 - h - 16, SIL[2]); p.px(x + w / 2, 80 - h - 17, [255, 60, 60]); }
				for (let yy = 80 - h + 4; yy < 78; yy += 4) {
					for (let xx = x + 2; xx < x + w - 2; xx += 3) { if (rnd() < 0.12) { p.px(xx, yy, rnd() < 0.6 ? [255, 190, 90] : [120, 200, 255]); } }
				}
				p.line(x + w - 1, 80 - h, x + w - 1, 79, [70, 50, 60]);
			}
			else if (kind < 0.75) {
				// A crane: mast, jib, a hanging hook
				p.rect(x + 2, 80 - h, 3, h, SIL, 'flat', 0.1);
				const jib = 16 + rnd() * 20;
				p.line(x + 3, 80 - h, x + 3 + jib, 80 - h + 2, SIL[2], 2);
				p.line(x + 3, 80 - h - 6, x + 3 + jib, 80 - h + 2, SIL[1]);
				p.line(x + 1 + jib, 80 - h + 2, x + 1 + jib, 80 - h + 14, SIL[1]);
				p.px(x + 3, 80 - h - 7, [255, 60, 60]);
			}
			else if (kind < 0.88) {
				// Chimneys
				p.rect(x, 80 - h * 0.7, 4, h * 0.7, SIL, 'hgrad'); p.rect(x + 6, 80 - h * 0.5, 4, h * 0.5, SIL, 'hgrad');
				p.rect(x - 1, 80 - h * 0.7, 6, 2, SIL, 'flat', 0.2);
			}
			else {
				// Broken ribs of a hull
				for (let r = 0; r < 3; r++) {
					for (let a = 0; a < 1.3; a += 0.04) { p.px(x + r * 6 + Math.sin(a) * 10, 80 - Math.cos(a) * h * 0.8 - 2, SIL[2]); p.px(x + r * 6 + Math.sin(a) * 10 + 1, 80 - Math.cos(a) * h * 0.8 - 2, SIL[1]); }
				}
			}
			x += w + Math.floor(rnd() * 6);
		}
		// Rim light from the planet on the upper edges
		for (let x = 0; x < 160; x++) {
			for (let y = 0; y < 80; y++) {
				const i = (y * 160 + x) * 4;
				if (p.data[i + 3] && (y === 0 || !p.data[((y - 1) * 160 + x) * 4 + 3])) { p.px(x, y, [90, 60, 70]); break; }
			}
		}
	})[0]));
	// Vines that leave the ceiling in a curve and grow back into it: 3 arcs
	sheet(scene, 'vineLoop', [[0.9, 28, 5], [0.7, 20, 9], [1, 34, 13]].map(([w, depth, seed]) => frames(1, 72, 40, p => {
		const half = 32 * w;
		for (const [ph, th, r] of [[0, 2, VINE], [Math.PI, 1.5, VFLESH]] as const) {
			for (let i = 0; i <= 120; i++) {
				const t = i / 120, a = t * Math.PI;
				const x = 36 - Math.cos(a) * half, y = 1 + Math.sin(a) * depth;
				const tw = Math.sin(t * 22 + ph + seed) * 1.6;
				p.ellipse(x, y + tw, th, 1.2, r, 'sphere', 0.15 - Math.sin(a) * 0.15);
			}
		}
		// Pods and a drop at the bottom of the curve
		for (let k = 1; k < 5; k++) {
			const a = k / 5 * Math.PI;
			if ((k + seed) % 2) { p.ellipse(36 - Math.cos(a) * half, 3 + Math.sin(a) * depth, 2.2, 2.8, VSLIME, 'sphere', 0.2); }
		}
		p.ellipse(36, depth + 4, 2, 2.6, VSLIME, 'sphere', 0.35);
		p.outline(INK);
	})[0]));
	// Breakable blocks for the narrow passages: 0 rock, 1 rock cracked, 2 ice, 3 ice cracked
	const ROCK = ramp(0x141018, 0x2a2430, 0x463c48, 0x6a5c66, 0x94848a);
	sheet(scene, 'block', [ROCK, ICE].flatMap((r, ice) => [0, 1].map(cracked => frames(1, 28, 28, p => {
		for (let y = 1; y < 27; y++) {
			for (let x = 1; x < 27; x++) {
				const edge = Math.min(x - 1, y - 1, 26 - x, 26 - y);
				const lum = (ice ? 0.5 : 0.42) + fbm(x, y, 6, 40 + ice, 2) * 0.35 + (edge < 2 ? (x + y < 28 ? 0.25 : -0.25) : 0) - y * 0.006;
				p.px(x, y, pick(r, lum, x, y));
			}
		}
		if (ice) { p.line(6, 6, 12, 4, r[5]); p.line(5, 8, 8, 14, r[4]); p.px(20, 18, r[5]); }
		else { p.px(7, 7, r[4]).px(18, 20, r[0]).px(19, 21, r[0]); }
		if (cracked) {
			const c = r[0];
			p.line(14, 1, 12, 9, c); p.line(12, 9, 16, 15, c); p.line(16, 15, 9, 24, c); p.line(16, 15, 24, 19, c); p.line(12, 9, 4, 12, c);
		}
		p.outline(INK);
	})[0])));
	// Spikes under the moving ceilings: 0 metal, 1 ice, 2 teeth
	sheet(scene, 'spikes', [STEEL, ICE, BONE].map((r, kind) => frames(1, 112, 14, p => {
		p.rect(0, 0, 112, 3, kind === 1 ? ICE : kind === 2 ? ramp(0x3a0818, 0x781838, 0xb83860) : DARKSTEEL, 'box');
		for (let i = 0; i < 14; i++) {
			const x = i * 8 + 4, len = kind === 1 ? 7 + ((i * 5) % 6) : 10 + (i % 2) * 2;
			p.poly([[x - 3.5, 2], [x + 3.5, 2], [x + (kind === 2 ? 1 : 0), 2 + len]], r, 'hgrad', 0.1);
		}
		p.outline(INK);
	})[0]));
}


// ---------------------------------------------------------------------------
// Mechs: a kit for big, symmetrical enemies in the 16-bit style - armour plates with
// gold trims and rivets, round cannon pods, gold barrels, glowing cores. Designs are
// drawn as their top half and mirrored; the lower half is then darkened a little, so
// the light still falls from above.

const ARMOR = ramp(0x2a060c, 0x5a1018, 0x962228, 0xd04a40, 0xff8a70, 0xffd0b8);
const TRIM = ramp(0x3a2400, 0x7a5410, 0xc09028, 0xf0d060, 0xfff8c0);
const CORE_R = ramp(0x400000, 0xa00010, 0xff3030, 0xffa080, 0xffffff);
/** Black gunmetal and red-hot seams: the menacing warships of the first stage. */
const GUN = ramp(0x06070b, 0x10141c, 0x1c2230, 0x2e3648, 0x4a566c, 0x8090a8);
const HOT = ramp(0x3a0006, 0x8a0014, 0xff1e30, 0xff7a60, 0xffe0d0);

/** A row of rivets. */
function rivets(p: Pix, x0: number, y0: number, x1: number, y1: number, step: number, c: RGB = TRIM[3]): void {
	const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
	for (let i = 0; i <= n; i++) { p.px(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c); }
}

/** A gold barrel pointing left from (x, y). */
function barrel(p: Pix, x: number, y: number, len: number, w: number): void {
	p.rect(Math.round(x - len), Math.round(y - w / 2), len, w, TRIM, 'cylH');
	p.rect(Math.round(x - len - 2), Math.round(y - w / 2 - 1), 3, w + 2, DARKSTEEL, 'cylH', 0.1);
	p.line(x - len + 2, y - w / 2 + 1, x - 2, y - w / 2 + 1, TRIM[4]);
}

/** A round cannon pod: armoured ball, dark hub, ring of bolts. */
function pod(p: Pix, cx: number, cy: number, r: number, armor: Ramp = ARMOR): void {
	p.ellipse(cx, cy, r, r, armor, 'sphere');
	p.ellipse(cx, cy, r * 0.55, r * 0.55, DARKSTEEL, 'sphere', -0.05);
	for (let i = 0; i < 10; i++) {
		const a = (i / 10) * Math.PI * 2;
		p.px(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78, TRIM[3]);
	}
	p.ellipse(cx - r * 0.3, cy - r * 0.35, r * 0.18, r * 0.12, [[255, 230, 210], [255, 255, 255]], 'flat');
}

/** A glowing core: halo, ball, glint, gold ring. */
function coreBall(p: Pix, cx: number, cy: number, r: number, c: Ramp, f: number): void {
	p.ellipse(cx, cy, r + 2, r + 2, TRIM, 'sphere');
	p.glow(cx, cy, r + 1, c[3], 0.4);
	p.ellipse(cx, cy, r, r, c, 'sphere', f ? 0.25 : 0.05);
	p.px(cx - r * 0.4, cy - r * 0.45, [255, 255, 255]).px(cx - r * 0.4 + 1, cy - r * 0.45, [255, 255, 255]);
}

/** An armour plate with a gold trim on top and rivets. */
function plate(p: Pix, x: number, y: number, w: number, h: number, r: Ramp = ARMOR): void {
	p.rect(x, y, w, h, r, 'box');
	p.line(x + 1, y + 1, x + w - 2, y + 1, TRIM[3]);
	rivets(p, x + 2, y + h - 3, x + w - 3, y + h - 3, 4, TRIM[2]);
}

/** Darkens the lower half (after mirrorY) so the light stays above. */
function shadeLower(p: Pix, f = 0.78): void {
	for (let y = Math.ceil(p.h / 2); y < p.h; y++) {
		const k = f + (1 - f) * (1 - (y - p.h / 2) / (p.h / 2)) * 0.3;
		for (let x = 0; x < p.w; x++) {
			const i = (y * p.w + x) * 4;
			if (p.data[i + 3]) { p.data[i] *= k; p.data[i + 1] *= k; p.data[i + 2] *= k; }
		}
	}
}

/** Vent grille. */
function vents(p: Pix, x: number, y: number, w: number, h: number): void {
	p.rect(x, y, w, h, DARKSTEEL, 'flat', -0.2);
	for (let i = x + 1; i < x + w - 1; i += 2) { p.line(i, y + 1, i, y + h - 2, DARKSTEEL[3]); }
}

function mechs(scene: Phaser.Scene): void {
	// IRON WARDEN: a black dreadnought. Serrated jaws around the eye socket of its core,
	// a bridge with slit windows, red-hot seams, spines, a bank of engines
	sheet(scene, 'warden', frames(1, 136, 84, p => {
		// Engines
		for (const y of [24, 34]) {
			p.rect(124, y - 4, 10, 8, DARKSTEEL, 'cylH');
			p.glow(134, y, 6, HOT[3], 0.8);
			p.rect(132, y - 3, 2, 6, [HOT[3], HOT[4]], 'vgrad');
		}
		// Hull
		p.poly([[20, 42], [40, 28], [72, 18], [124, 16], [132, 26], [132, 42]], GUN, 'vgrad', 0.05);
		// Upper armour, in scales
		p.poly([[44, 30], [72, 15], [120, 11], [116, 20], [74, 25]], GUN, 'vgrad', 0.15);
		p.line(72, 15, 120, 11, GUN[5]);
		p.poly([[70, 26], [90, 20], [118, 20], [114, 25]], GUN, 'vgrad', -0.05);
		// The bridge, with slit windows
		p.poly([[84, 12], [94, 3], [116, 2], [120, 11]], GUN, 'vgrad', 0.2);
		p.line(94, 3, 116, 2, GUN[5]);
		for (let x = 96; x < 116; x += 4) { p.line(x, 7, x + 2, 7, HOT[3]); }
		// The turret socket of the gun
		p.ellipse(60, 11, 9, 5, GUN, 'sphere', 0.1);
		// Spines along the back
		for (let i = 0; i < 6; i++) {
			const x = 46 + i * 7, y = 29 - i * 2.4;
			p.poly([[x, y], [x + 6, y - 1], [x + 8, y - 7]], GUN, 'hgrad', 0.25);
		}
		// The upper jaw, serrated, red-hot along its edge
		p.poly([[0, 31], [26, 25], [58, 29], [54, 37], [26, 34]], GUN, 'vgrad', 0.2);
		p.line(1, 31, 26, 25, GUN[5]);
		p.line(26, 34, 54, 37, HOT[3]);
		for (let x = 4; x < 50; x += 5) { p.poly([[x, 32 + x * 0.06], [x + 3, 32.5 + x * 0.06], [x + 1, 37 + x * 0.05]], [GUN[4], GUN[5]], 'flat'); }
		// Seams, sensor lights, vents
		p.line(62, 32, 104, 26, HOT[2]);
		p.line(80, 38, 124, 34, HOT[1]);
		for (let x = 100; x < 118; x += 4) { p.px(x, 23, HOT[3]); }
		vents(p, 90, 38, 30, 3);
		p.mirrorY();
		shadeLower(p, 0.7);
		// The socket of the core, on the axis: black, ringed with red
		p.ellipse(34, 42, 15, 15, GUN, 'sphere', -0.1);
		p.ellipse(34, 42, 12, 12, ramp(0x000000, 0x08080c, 0x141620), 'sphere');
		for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; p.px(34 + Math.cos(a) * 13.5, 42 + Math.sin(a) * 13.5, HOT[i % 2 ? 1 : 2]); }
		p.outline(INK);
	}));

	// Mid-boss 1: FRIGATE VANTA - a black blade of a warship: jaws of serrated blades
	// around a slit red eye, swept fins, red-hot seams, three engines
	sheet(scene, 'mid0', frames(2, 112, 72, (p, f) => {
		// Engines at the back, white-hot
		for (const y of [21, 29]) {
			p.rect(100, y - 3, 10, 6, DARKSTEEL, 'cylH');
			p.glow(110, y, 5, HOT[3], f ? 0.9 : 0.6);
			p.rect(108, y - 2, 2, 4, [HOT[3], HOT[4]], 'vgrad');
		}
		// The hull: a long wedge
		p.poly([[16, 36], [40, 25], [70, 17], [100, 17], [108, 26], [108, 36]], GUN, 'vgrad', 0.05);
		// Upper armour layers, stacked like scales
		p.poly([[38, 27], [62, 14], [98, 11], [94, 18], [62, 22]], GUN, 'vgrad', 0.15);
		p.line(62, 14, 98, 11, GUN[5]);
		p.poly([[58, 22], [74, 17], [96, 17], [92, 21]], GUN, 'vgrad', -0.05);
		// A swept dorsal blade
		p.poly([[62, 14], [86, 1], [104, 0], [90, 12]], GUN, 'hgrad', 0.1);
		p.line(86, 1, 104, 0, GUN[5]);
		p.line(64, 13, 88, 2, HOT[2]);
		// Spikes along the back
		for (const x of [44, 52, 70, 80]) { p.poly([[x, 24 - (x - 40) * 0.2], [x + 6, 22 - (x - 40) * 0.2], [x + 7, 17 - (x - 40) * 0.25]], GUN, 'hgrad', 0.2); }
		// The upper jaw: a serrated blade reaching past the eye
		p.poly([[0, 23], [20, 19], [52, 23], [48, 30], [22, 27]], GUN, 'vgrad', 0.2);
		p.line(1, 23, 20, 19, GUN[5]);
		p.line(22, 27, 48, 30, HOT[f ? 3 : 2]);
		for (let x = 6; x < 46; x += 5) { p.poly([[x, 25 + x * 0.06], [x + 3, 25.5 + x * 0.06], [x + 1, 29 + x * 0.07]], [GUN[4], GUN[5]], 'flat'); }
		// Red-hot seams and sensor eyes
		p.line(58, 26, 86, 22, HOT[f ? 2 : 1]);
		p.line(72, 31, 100, 29, HOT[f ? 1 : 2]);
		for (let x = 76; x < 92; x += 4) { p.px(x, 19, HOT[3]); }
		vents(p, 66, 32, 28, 3);
		p.mirrorY();
		shadeLower(p, 0.7);
		// The eye in the jaws: a red slit in a black socket
		p.ellipse(30, 36, 10, 7, ramp(0x000000, 0x08080c, 0x141620), 'sphere');
		p.glow(30, 36, 9, HOT[2], f ? 0.6 : 0.4);
		p.ellipse(30, 36, 7, 3.5, CORE_R, 'sphere', f ? 0.25 : 0.05);
		p.line(30, 33, 30, 39, [20, 0, 4]);
		p.px(27, 35, [255, 255, 255]).px(28, 35, [255, 230, 220]);
		p.outline(INK);
	}));

	// Mid-boss 2: HEART POD - a beating heart in a cage of ribs
	sheet(scene, 'mid1', frames(2, 88, 88, (p, f) => {
		const beat = f ? 1.5 : 0;
		for (let i = 0; i < 5; i++) {
			// Ribs: arcs from the spine on the right around to the front
			const r = 30 - i * 2;
			for (let a = -0.2; a < 1.45; a += 0.012) {
				const x = 52 - Math.cos(a) * r * 1.1 + i * 3, y = 44 - Math.sin(a) * r;
				p.ellipse(x, y, 1.8, 1.8, BONE, 'sphere', -0.05);
			}
		}
		p.rect(70, 8, 8, 36, BONE, 'cylV');
		for (let y = 10; y < 44; y += 6) { p.ellipse(74, y, 5, 2.5, BONE, 'sphere', 0.1); }
		p.mirrorY();
		shadeLower(p, 0.85);
		p.ellipse(44, 44, 16 + beat, 18 + beat, FLESH, 'sphere', 0.05 + beat * 0.05);
		for (let i = 0; i < 6; i++) { const a = i * 1.05; p.line(44, 44, 44 + Math.cos(a) * 14, 44 + Math.sin(a) * 15, FLESH[1]); }
		p.ellipse(40, 44, 6, 7, CORE_R, 'sphere', 0.15 + beat * 0.08);
		for (const y of [34, 54]) { p.line(26, y, 8, y + (y < 44 ? -10 : 10), FLESH[2], 2); }
		p.outline(INK);
	}));

	// Mid-boss 3: MAGMA GOLEM - a hulk of basalt with a molten heart
	sheet(scene, 'mid2', frames(2, 84, 92, (p, f) => {
		const MAG = ramp(0x701000, 0xd03000, 0xff8000, 0xffd060, 0xffffc0);
		// Torso and head; the fists are separate parts that swing on their own (see bosses.ts)
		p.ellipse(44, 66, 27, 23, BASALT, 'sphere', 0.08);
		p.ellipse(20, 56, 12, 11, BASALT, 'sphere', 0.12);                // shoulder stump
		p.ellipse(67, 54, 12, 11, BASALT, 'sphere', 0.02);                // shoulder stump
		p.ellipse(42, 24, 14, 13, BASALT, 'sphere', 0.14);                // head
		// Cracked crust: basalt plates with glowing magma seams, pulsing as it flexes
		p.each((x, y) => {
			if (!p.solid(x, y)) { return null; }
			const plate = cells(x + f * 3, y - f * 2, 10, 71, 128);
			const seam = plate.d2 - plate.d1;
			if (seam > 0.7) { return null; }
			const pulse = 0.5 + 0.5 * Math.sin(plate.id * 0.7 + f * Math.PI);
			return pick(MAG, Math.max(0, (0.7 - seam) / 0.7) * (0.5 + pulse * 0.5) + 0.1, x, y);
		});
		// Face: glowing eyes over a dark, lava-lit maw
		p.rect(32, 19, 6, 3, MAG, 'flat', 0.4); p.rect(42, 19, 6, 3, MAG, 'flat', 0.4);
		p.poly([[31, 29], [53, 29], [50, 34], [34, 34]], [INK, INK], 'flat');
		for (let i = 0; i < 4; i++) { p.px(33 + i * 5, 30, MAG[3 - (i % 2)]); }
		// Molten chest core
		p.ellipse(44, 64, 9, 10, MAG, 'sphere', 0.15 + f * 0.15);
		p.glow(44, 64, 13, MAG[3], 0.4);
		p.outline(INK);
	}));

	// The golem's fist: swung on its own as a Part for a lumbering, punching motion
	sheet(scene, 'golemArm', frames(2, 26, 32, (p, f) => {
		const MAG = ramp(0x701000, 0xd03000, 0xff8000, 0xffd060, 0xffffc0);
		p.poly([[12, 1], [20, 8], [19, 20], [14, 26], [6, 24], [3, 10]], BASALT, 'hgrad', 0.12 + f * 0.04);
		p.each((x, y) => {
			if (!p.solid(x, y)) { return null; }
			const plate = cells(x, y, 7, 73);
			const seam = plate.d2 - plate.d1;
			if (seam > 0.6) { return null; }
			return pick(MAG, Math.max(0, (0.6 - seam) / 0.6) * (0.4 + f * 0.6) + 0.1, x, y);
		});
		p.glow(12, 14, 9, MAG[3], 0.2 + f * 0.25);
		p.outline(INK);
	}));

	// Mid-boss 4: CRYSTAL BLOOM - an eight-petalled crystal flower
	sheet(scene, 'mid3', frames(2, 88, 88, (p, f) => {
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
			const tip = [44 + Math.cos(a) * 42, 44 + Math.sin(a) * 42] as [number, number];
			const l = [44 + Math.cos(a - 0.32) * 18, 44 + Math.sin(a - 0.32) * 18] as [number, number];
			const r = [44 + Math.cos(a + 0.32) * 18, 44 + Math.sin(a + 0.32) * 18] as [number, number];
			p.poly([[44, 44], l, tip, r], i % 2 ? CRYSTAL : ICE, 'hgrad', 0.05);
			p.line(44 + Math.cos(a) * 10, 44 + Math.sin(a) * 10, tip[0], tip[1], (i % 2 ? CRYSTAL : ICE)[4]);
		}
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2;
			p.poly([[44, 44], [44 + Math.cos(a - 0.25) * 14, 44 + Math.sin(a - 0.25) * 14], [44 + Math.cos(a) * 22, 44 + Math.sin(a) * 22], [44 + Math.cos(a + 0.25) * 14, 44 + Math.sin(a + 0.25) * 14]], WHITE, 'hgrad', -0.1);
		}
		coreBall(p, 44, 44, 9, ramp(0x003040, 0x0090b0, 0x40f0ff, 0xc0ffff, 0xffffff), f);
		p.outline(INK);
	}));

	// Mid-boss 5: GATE SENTINEL - a tall war machine with twin cannon arms
	sheet(scene, 'mid4', frames(2, 80, 104, (p, f) => {
		p.rect(40, 4, 28, 48, DARKSTEEL, 'cylV', 0.05);           // spine
		for (let y = 8; y < 52; y += 8) { p.line(42, y, 66, y, DARKSTEEL[0]); }
		vents(p, 60, 14, 6, 30);
		plate(p, 30, 28, 30, 16);
		pod(p, 30, 14, 11);                                       // the upper arm pod
		barrel(p, 20, 11, 16, 3); barrel(p, 20, 17, 16, 3);
		p.rect(44, 0, 20, 6, ARMOR, 'box'); p.line(45, 1, 62, 1, TRIM[4]);
		p.mirrorY();
		shadeLower(p);
		// The eye on the axis
		p.rect(18, 44, 30, 16, ARMOR, 'box'); p.line(19, 45, 46, 45, TRIM[4]);
		coreBall(p, 30, 52, 7, CORE_R, f);
		p.poly([[4, 49], [22, 47], [22, 57], [4, 55]], TRIM, 'vgrad');
		p.outline(INK);
	}));
}

// ---------------------------------------------------------------------------

/** Number of the stage tilesets / skies. */
export const STAGE_TILES = ['lt1', 'lt2', 'lt3', 'lt4', 'lt5'] as const;

let made = false;

/**
 * Paints all textures of the game. They are kept by Phaser's Texture Manager, so this
 * only does work the first time.
 */
export function createLancerAssets(scene: Phaser.Scene): void {
	if (made && scene.textures.exists('fortress')) { return; }
	made = true;
	tileset(scene, 'lt1', tilesOrbit());
	tileset(scene, 'lt2', tilesBio());
	tileset(scene, 'lt3', tilesMagma());
	tileset(scene, 'lt4', tilesCrystal());
	tileset(scene, 'lt5', tilesCitadel());
	skies(scene);
	player(scene);
	common(scene);
	enemies(scene);
	bosses(scene);
	decor(scene);
	mechs(scene);
	// A plain white texel for the beams
	sheet(scene, 'white', [new Pix(2, 2).each(() => [255, 255, 255])]);
	// Silence the unused helper in builds that drop a stage
	void rgb;
}
