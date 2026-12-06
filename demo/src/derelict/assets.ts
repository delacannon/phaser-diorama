import * as Phaser from 'phaser';

/**
 * All art of "Derelict" is generated at runtime on canvases, like the rest of the demo:
 * the tileset of the wreck, the brood, props, particles and the first person weapons.
 */

/** An RGB color, 0-255 per channel, with optional alpha. null = transparent. */
type RGBA = readonly [number, number, number, number?] | null;
/** Returns the color of the logical pixel (x, y) of a tile. */
type PixelFn = (x: number, y: number) => RGBA;

/** Texture keys. */
export const TEX = {
	TILES: 'dr-tiles',
	LIGHTS: 'dr-lights',
	DOOR: 'dr-door',
	SKITTER: 'dr-skitter',
	SPITTER: 'dr-spitter',
	MOTHER: 'dr-mother',
	PROPS: 'dr-props',
	FX: 'dr-fx',
	RIFLE: 'dr-rifle',
	FLAMER: 'dr-flamer',
	HUSK: 'dr-husk',
	LEAPER: 'dr-leaper',
	VIGNETTE: 'dr-vignette'
} as const;

/**
 * Tile numbers (1-based) of the 'dr-tiles' tileset: 4 x 4 tiles of 64 pixels.
 * WARN is the first of three animation frames (4, 5, 6).
 */
export const T = {
	FLOOR: 1, WALL: 2, CEILING: 3, WARN: 4, HIVE: 7, GRATE: 8,
	BLOOD: 9, GORE: 10, BLAST: 11, TERMINAL: 12, GOTHIC: 13, RESIN: 14, REMAINS: 15, BIOMASS: 16,
	WALL_BLOOD: 17, GOTHIC_BLOOD: 18, SCRAWL: 19, GIBS: 20, COCOON: 21, CLAW: 22, FLESH: 23, WALL_BLOOD2: 24,
	WALL_VENT: 25, WALL_PIPES: 26, WALL_STENCIL: 27, WALL_CABLES: 28,
	FLOOR_DIAMOND: 29, FLOOR_HAZARD: 30, FLOOR_HATCH: 31, FLOOR_CRACKED: 32,
	CEIL_VENT: 33, CEIL_PIPES: 34, GOTHIC_GLASS: 35, GOTHIC_SAINT: 36,
	HIVE_EGGS: 37, TRAIL: 38, WALL_GUTS: 39, CEIL_BLOOD: 40
} as const;

/** Number of brightness levels of the light palette. */
export const LIGHT_LEVELS = 8;

/** Deterministic hash -> 0..1. */
function hash(x: number, y: number, seed = 0): number {
	let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Scales a color. */
function shade(c: readonly [number, number, number], f: number): [number, number, number] {
	return [c[0] * f, c[1] * f, c[2] * f];
}

/** Paints w x h logical pixels of `scale` real pixels at (ox, oy). */
function paint(ctx: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number, scale: number, fn: PixelFn): void {
	const img = ctx.createImageData(w * scale, h * scale);
	const d = img.data;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const c = fn(x, y);
			if (!c) { continue; }
			for (let sy = 0; sy < scale; sy++) {
				for (let sx = 0; sx < scale; sx++) {
					const i = ((y * scale + sy) * w * scale + x * scale + sx) * 4;
					d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] ?? 255;
				}
			}
		}
	}
	ctx.putImageData(img, ox, oy);
}

// ---------------------------------------------------------------------------
// Tiles (32 x 32 logical pixels each)

/** Grimy deck plating, with an optional blood mask. */
function deck(blood: number, bones = false): PixelFn {
	return (x, y) => {
		// Blood: blobs from a few seeded centers
		if (blood > 0) {
			let b = 0;
			for (let i = 0; i < 2 + blood; i++) {
				const cx = hash(i, 1, 300 + blood) * 32, cy = hash(i, 2, 300 + blood) * 32;
				const r = 1.5 + hash(i, 3, 300 + blood) * (1.5 + blood * 1.5);
				const d = Math.hypot(x - cx, y - cy) / r;
				b = Math.max(b, 1.15 - d + (hash(x, y, 310) - 0.5) * 0.4);
			}
			// Drips and streaks
			if (hash(x, y, 320 + blood) > 0.985) { b = Math.max(b, 0.7); }
			if (b > 0.55) { return shade([120, 8, 10], 0.55 + b * 0.4 + hash(x, y, 330) * 0.15); }
		}
		if (bones) {
			// A skull and some long bones
			const sk = Math.hypot(x - 11, y - 12);
			if (sk < 4.5) { return (Math.hypot(x - 9.5, y - 12) < 1.3 || Math.hypot(x - 12.5, y - 12) < 1.3) ? [30, 24, 20] : shade([200, 190, 165], 0.85 + hash(x, y, 340) * 0.2); }
			if (Math.abs((x - 16) - (y - 18) * 0.5) < 1.1 && y > 15 && y < 28) { return [196, 186, 160]; }
			if (Math.abs((y - 22) + (x - 20) * 0.3) < 1 && x > 13 && x < 29) { return [180, 170, 150]; }
		}
		const px = x % 16, py = y % 16;
		if (px === 0 || py === 0) { return [22, 22, 24]; }
		if ((px === 2 || px === 14) && (py === 2 || py === 14)) { return [110, 108, 100]; }
		const rust = hash(x >> 2, y >> 2, 11) > 0.9 ? 1 : 0;
		const base = rust ? [74, 48, 32] as const : [54, 56, 58] as const;
		const tread = (x + y) % 4 === 0 ? 1.12 : 1;
		return shade(base, (0.75 + hash(x, y, 12) * 0.2 + hash(x >> 3, y >> 3, 13) * 0.15) * tread);
	};
}

/** Bulkhead wall: ribbed panels, a seam, rust streaks running down. */
const wall: PixelFn = (x, y) => {
	if (y === 0 || y === 31 || y === 15 || y === 16) { return [18, 20, 20]; }
	if (x === 0 || x === 31) { return [26, 28, 28]; }
	if ((y === 3 || y === 28 || y === 12 || y === 19) && x % 6 === 3) { return [130, 126, 110]; }
	const rib = x % 8 < 2 ? 0.72 : x % 8 === 2 ? 1.25 : 1;
	const streak = hash(x, 0, 21) > 0.92 && hash(x, y >> 3, 22) > 0.4 ? 1 : 0;
	const base = streak ? [70, 40, 26] as const : [58, 62, 60] as const;
	return shade(base, rib * (0.78 + hash(x, y, 23) * 0.18));
};

/** Ceiling: girders and cables. */
const ceiling: PixelFn = (x, y) => {
	if (x % 16 < 3 || y % 16 < 3) { return shade([48, 46, 44], 0.9 + hash(x, y, 31) * 0.2); }
	if (Math.abs(((x + y) % 16) - 8) < 1) { return [20, 18, 18]; }
	if ((x + 4) % 9 === 0) { return shade([70, 30, 20], 0.8 + hash(x, y, 33) * 0.3); }
	return shade([24, 26, 30], 0.7 + hash(x, y, 32) * 0.3);
};

/** Wall with a caged red emergency lamp; `glow` animates it. */
function warn(glow: number): PixelFn {
	return (x, y) => {
		const d = Math.hypot(x - 15.5, y - 12);
		if (d < 4.5) {
			if ((x + y) % 3 === 0) { return [40, 30, 28]; } // The cage
			return [140 + 115 * glow, 20 + 60 * glow * glow, 10 + 30 * glow * glow];
		}
		if (d < 6) { return [44, 44, 40]; }
		const halo = Math.max(0, 1 - d / 16) * glow;
		const c = wall(x, y)!;
		return [c[0] + 150 * halo, c[1] + 20 * halo, c[2] + 10 * halo];
	};
}

/** Brood resin wall: organic ridges, glistening. */
const hive: PixelFn = (x, y) => {
	const v = Math.sin(x * 0.7 + Math.sin(y * 0.4) * 2.2) + Math.sin(y * 0.33 + x * 0.12) * 0.8;
	const wet = hash(x, y, 41) > 0.93;
	if (wet) { return [180, 150, 190]; }
	const f = 0.55 + (v + 2) * 0.16 + hash(x, y, 42) * 0.1;
	return shade(v > 1 ? [76, 40, 70] : [50, 30, 48], f);
};

/** Steel floor grating over a dark void. */
const grate: PixelFn = (x, y) => {
	if (x % 4 === 0 || y % 4 === 0) { return shade([70, 72, 74], 0.85 + hash(x, y, 51) * 0.25); }
	return hash(x >> 2, y >> 2, 52) > 0.92 ? [80, 10, 10] : [12, 12, 14];
};

/** A sealed blast door: hazard stripes around heavy plating and a red lock lamp. */
const blast: PixelFn = (x, y) => {
	const edge = Math.min(x, y, 31 - x, 31 - y);
	if (edge < 3) { return ((x + y) >> 2) % 2 ? [210, 160, 20] : [22, 20, 16]; }
	if (Math.hypot(x - 15.5, y - 6) < 2.2) { return [255, 40, 20]; }
	if (x === 15 || x === 16) { return [16, 16, 16]; }
	if (y % 7 === 0) { return [40, 42, 42]; }
	return shade([96, 98, 92], 0.8 + hash(x, y >> 2, 61) * 0.2);
};

/** A wall terminal: green screen with scrolling lines. */
const terminal: PixelFn = (x, y) => {
	if (x > 5 && x < 26 && y > 5 && y < 20) {
		if (x === 6 || x === 25 || y === 6 || y === 19) { return [30, 34, 30]; }
		const line = y % 2 === 0 && hash(y, x >> 2, 71) > 0.35 && x < 8 + hash(y, 0, 72) * 18;
		return line ? [120, 255, 140] : [10, 40, 18];
	}
	if (y > 22 && y < 27 && x > 6 && x < 25 && x % 3 !== 0) { return hash(x, 0, 73) > 0.6 ? [200, 40, 30] : [60, 64, 60]; }
	return wall(x, y);
};

/** Gothic wall of the pilgrim ship: dark stone with a pointed arch and brass trim. */
const gothic: PixelFn = (x, y) => {
	const ax = Math.abs(x - 15.5);
	// The pointed arch: two circles intersecting
	const inArch = y > 4 && (y > 14 ? ax < 8 : Math.hypot(ax + 6, y - 14) < 14 && ax < 8);
	const rim = y > 3 && (y > 14 ? ax < 10 && ax >= 8 : Math.hypot(ax + 6, y - 14) < 16 && !inArch && ax < 10);
	if (rim) { return shade([150, 116, 50], 0.8 + hash(x, y, 81) * 0.3); }
	if (inArch) {
		// A candle niche: dark, with a little flame at the bottom
		if (ax < 1 && y > 22 && y < 26) { return [255, 200, 90]; }
		if (ax < 1.5 && y >= 26 && y < 30) { return [210, 200, 180]; }
		return shade([22, 18, 20], 0.8 + hash(x, y, 82) * 0.3 + Math.max(0, 1 - Math.hypot(ax, y - 24) / 8) * 1.5);
	}
	const block = (y >> 3) % 2 ? (x + 4) % 12 : x % 12;
	if (y % 8 === 0 || block === 0) { return [24, 22, 24]; }
	return shade([66, 60, 64], 0.75 + hash(x >> 1, y >> 1, 83) * 0.25);
};

/** Resin floor of the nest. */
const resin: PixelFn = (x, y) => {
	const v = Math.sin(x * 0.5 + y * 0.2) * Math.cos(y * 0.45 - x * 0.15);
	if (hash(x, y, 91) > 0.95) { return [150, 120, 160]; }
	return shade(v > 0.3 ? [70, 36, 64] : [44, 26, 44], 0.7 + hash(x, y, 92) * 0.3);
};

/** Biomass: a pulsing flesh growth that blocks the way. Burnable. */
const biomass: PixelFn = (x, y) => {
	const vein = Math.abs(Math.sin(x * 0.4 + Math.sin(y * 0.3) * 3)) < 0.12;
	if (vein) { return [200, 40, 50]; }
	const eye = Math.hypot(x - 21, y - 9);
	if (eye < 3) { return eye < 1.2 ? [10, 0, 0] : [230, 200, 40]; }
	const pore = hash(x >> 1, y >> 1, 101) > 0.88;
	return shade(pore ? [60, 10, 20] : [130, 40, 60], 0.6 + hash(x, y, 102) * 0.3 + Math.sin(y * 0.5) * 0.1);
};

/**
 * Splashes blood over another tile: a few big splats with drips running down, and
 * (for walls) a smeared hand print. `seed` varies the pattern.
 */
function bloodied(fn: PixelFn, seed: number, amount: number, hand = false): PixelFn {
	return (x, y) => {
		let b = 0;
		for (let i = 0; i < 2 + amount * 2; i++) {
			const cx = 4 + hash(i, 1, seed) * 24, cy = 3 + hash(i, 2, seed) * 18;
			const r = 2 + hash(i, 3, seed) * (3 + amount * 3);
			b = Math.max(b, 1.15 - Math.hypot(x - cx, (y - cy) * 1.2) / r + (hash(x, y, seed + 5) - 0.5) * 0.5);
			// Drips run down from each splat
			const dx = Math.round(cx + (hash(i, 4, seed) - 0.5) * r);
			if (Math.abs(x - dx) < 1 && y > cy && y < cy + 6 + hash(i, 5, seed) * 16) { b = 1; }
		}
		if (hand) {
			const hx = x - 20, hy = y - 8;
			const palm = Math.hypot(hx, hy * 1.2) < 3.2;
			const finger = hy < -1 && hy > -8 && [-3, -1, 1, 3].some(f => Math.abs(hx - f - hy * 0.1) < 0.7);
			if (palm || finger) { b = 1; }
			// The smear where the hand slid down
			if (Math.abs(hx) < 3 && hy > 0 && hy < 14 && hash(x, y, seed + 9) > 0.35) { b = Math.max(b, 0.8); }
		}
		if (b > 0.6) { return shade([110, 6, 8], 0.5 + b * 0.35 + hash(x, y, seed + 7) * 0.15); }
		return fn(x, y);
	};
}

/** A 3x5 pixel font for blood scrawls. */
const GLYPHS: Record<string, string[]> = {
	R: ['XX.', 'X.X', 'XX.', 'X.X', 'X.X'], U: ['X.X', 'X.X', 'X.X', 'X.X', 'XXX'], N: ['X.X', 'XXX', 'XXX', 'X.X', 'X.X']
};

/** Wall with RUN smeared across it in blood. */
const scrawl: PixelFn = (x, y) => {
	const word = 'RUN', lx = x - 3, ly = y - 9;
	const letter = Math.floor(lx / 9), gx = Math.floor((lx % 9) / 2), gy = Math.floor(ly / 2);
	if (letter >= 0 && letter < 3 && gx < 3 && gy >= 0 && gy < 5 && GLYPHS[word[letter]][gy][gx] === 'X') {
		return shade([130, 8, 8], 0.75 + hash(x, y, 140) * 0.3);
	}
	// Drips under the letters
	if (hash(x, 0, 141) > 0.7 && x > 2 && x < 29 && y >= 19 && y < 19 + hash(x, 1, 142) * 11) { return [100, 6, 6]; }
	return bloodied(wall, 143, 0)(x, y);
};

/** Wall torn by claws: four deep gashes, bloody. */
const claw: PixelFn = (x, y) => {
	for (let i = 0; i < 4; i++) {
		const t = (y - 4) / 24, cx = 8 + i * 5 + t * 8;
		if (t > 0 && t < 1 && Math.abs(x - cx) < 1.2 - Math.abs(t - 0.5)) { return [8, 6, 6]; }
		if (t > 0 && t < 1 && Math.abs(x - cx) < 2) { return [150, 140, 120]; }
	}
	return bloodied(wall, 150, 1)(x, y);
};

/** Floor covered in gibs: chunks of meat, ribs, pools. */
const gibs: PixelFn = (x, y) => {
	const rib = y > 10 && y < 20 && x > 6 && x < 22 && (x % 4 === 0) && Math.abs(y - 15 - Math.sin(x * 0.3) * 2) < 4;
	if (rib) { return [210, 196, 170]; }
	for (let i = 0; i < 6; i++) {
		const cx = hash(i, 1, 160) * 32, cy = hash(i, 2, 160) * 32;
		const d = Math.hypot(x - cx, y - cy);
		if (d < 2 + hash(i, 3, 160) * 2.5) { return shade([150, 50, 60], 0.7 + hash(x, y, 161) * 0.4); }
	}
	return deck(3)(x, y);
};

/** Hive wall with a pilgrim cocooned in resin: a screaming skull face and ribs. */
const cocoon: PixelFn = (x, y) => {
	const fx = x - 16, fy = y - 9;
	const head = Math.hypot(fx, fy * 0.85) < 5;
	if (head) {
		if (Math.hypot(fx + 2, fy + 0.5) < 1.3 || Math.hypot(fx - 2, fy + 0.5) < 1.3) { return [10, 4, 6]; }
		if (Math.hypot(fx, (fy - 3) * 0.7) < 1.6) { return [20, 4, 6]; } // The open mouth
		return shade([190, 170, 150], 0.7 + hash(x, y, 170) * 0.2);
	}
	if (y > 14 && y < 28 && Math.abs(fx) < 6) {
		if (y % 3 === 0 && Math.abs(fx) > 1) { return [170, 150, 130]; }
		return shade([90, 20, 30], 0.6 + hash(x, y, 171) * 0.3);
	}
	// Hands pressed against the resin from inside
	if ((Math.hypot(x - 7, y - 16) < 2 || Math.hypot(x - 25, y - 14) < 2)) { return [170, 140, 130]; }
	const c = hive(x, y)!;
	return Math.abs(fx) < 9 && y > 2 && y < 30 ? [c[0] * 1.2, c[1], c[2] * 0.9] : c;
};

/** Living flesh floor: veins and pulsing pustules. */
const flesh: PixelFn = (x, y) => {
	if (Math.abs(Math.sin(x * 0.35 + Math.sin(y * 0.25) * 2.5)) < 0.1) { return [170, 20, 40]; }
	if (hash(x >> 1, y >> 1, 180) > 0.93) { return [210, 190, 90]; }
	return shade([96, 30, 44], 0.55 + hash(x, y, 181) * 0.35);
};

// --- Variants: the map picks among them per tile, so no corridor looks the same

/** Wall with a ventilation grille; something has bent the slats outward. */
const wallVent: PixelFn = (x, y) => {
	if (x > 7 && x < 24 && y > 7 && y < 24) {
		if (x === 8 || x === 23 || y === 8 || y === 23) { return [30, 32, 30]; }
		const bent = x > 14 && x < 20 && y > 12 && y < 20;
		if (y % 3 === 0) { return bent ? [120, 118, 104] : [86, 90, 86]; }
		return bent ? [6, 4, 4] : [14, 14, 16];
	}
	return wall(x, y);
};

/** Wall with three pipes, one of them leaking. */
const wallPipes: PixelFn = (x, y) => {
	for (const [px, col] of [[6, [90, 96, 100]], [14, [120, 80, 40]], [24, [70, 74, 80]]] as const) {
		const d = Math.abs(x - px);
		if (d < 3) {
			if (y % 12 === 4) { return [30, 30, 30]; }
			return shade(col, 1.25 - d * 0.25 + hash(x, y, 200) * 0.1);
		}
	}
	// The leak runs down the panel
	if (Math.abs(x - 17) < 1 && y > 10) { return [40, 70, 60]; }
	return shade([40, 42, 40], 0.8 + hash(x, y, 201) * 0.2);
};

/** Wall panel with a stenciled deck number and a hazard band. */
const wallStencil: PixelFn = (x, y) => {
	if (y > 24 && y < 29) { return ((x + y) >> 2) % 2 ? [170, 130, 20] : [24, 22, 18]; }
	// "9" in a 3x5 stencil, doubled
	const NINE = ['XXX', 'X.X', 'XXX', '..X', 'XXX'];
	const gx = Math.floor((x - 12) / 3), gy = Math.floor((y - 6) / 3);
	if (gx >= 0 && gx < 3 && gy >= 0 && gy < 5 && NINE[gy][gx] === 'X' && hash(x, y, 210) > 0.15) { return [190, 180, 150]; }
	return wall(x, y);
};

/** Wall with torn cable bundles hanging out of an open panel. */
const wallCables: PixelFn = (x, y) => {
	if (x > 4 && x < 27 && y > 3 && y < 14) { return [10, 10, 12]; }
	for (let i = 0; i < 5; i++) {
		const cx = 7 + i * 4 + Math.sin(y * 0.3 + i) * 1.5;
		if (y > 4 && y < 18 + i * 2 && Math.abs(x - cx) < 1) { return ([[160, 30, 20], [30, 80, 160], [180, 160, 30], [40, 40, 40], [30, 120, 40]] as const)[i]; }
	}
	return wall(x, y);
};

/** A different deck plate: big diamond tread, olive green. */
const floorDiamond: PixelFn = (x, y) => {
	if (x % 32 === 0 || y % 32 === 0) { return [20, 20, 20]; }
	const d = (Math.abs((x % 8) - 4) + Math.abs((y % 8) - 4));
	return shade([60, 64, 50], (d === 3 ? 1.3 : 0.85) + hash(x, y, 220) * 0.15);
};

/** Deck plate with a hazard-striped edge along one side. */
const floorHazard: PixelFn = (x, y) => {
	if (y < 6) { return ((x + y) >> 2) % 2 ? shade([170, 130, 20], 0.7 + hash(x, y, 230) * 0.3) : [26, 24, 20]; }
	return deck(0)(x, y);
};

/** Floor with a maintenance hatch, its edge pried open. */
const floorHatch: PixelFn = (x, y) => {
	const e = Math.max(Math.abs(x - 15.5), Math.abs(y - 15.5));
	if (e < 10 && e > 8) { return [30, 30, 30]; }
	if (e <= 8) {
		if (y < 9 && x > 18) { return [4, 4, 4]; } // The pried open corner
		return shade([70, 72, 70], 0.8 + hash(x, y >> 2, 240) * 0.2);
	}
	return deck(0)(x, y);
};

/** Cracked, buckled plating. */
const floorCracked: PixelFn = (x, y) => {
	const crack = Math.abs(y - 16 - Math.sin(x * 0.4) * 4 - (x > 16 ? (x - 16) * 0.5 : 0)) < 0.8;
	const branch = x > 10 && x < 18 && Math.abs(x - 10 - (y - 16) * 0.7) < 0.7 && y > 16;
	if (crack || branch) { return [6, 6, 6]; }
	return deck(0)(x, y);
};

/** Ceiling with a vent grate. */
const ceilVent: PixelFn = (x, y) => {
	if (x > 6 && x < 26 && y > 6 && y < 26) { return (x + y) % 3 === 0 ? [50, 50, 48] : [6, 6, 8]; }
	return ceiling(x, y);
};

/** Ceiling with pipes and a dead lamp. */
const ceilPipes: PixelFn = (x, y) => {
	if (Math.abs(y - 8) < 3) { return shade([80, 76, 70], 1.2 - Math.abs(y - 8) * 0.2); }
	if (Math.abs(y - 22) < 2) { return shade([110, 60, 30], 1.1 - Math.abs(y - 22) * 0.2); }
	if (x > 12 && x < 20 && y > 13 && y < 18) { return x === 16 && y === 15 ? [60, 50, 40] : [30, 32, 30]; }
	return ceiling(x, y);
};

/** Gothic wall with a dark stained glass lancet window. */
const gothicGlass: PixelFn = (x, y) => {
	const ax = Math.abs(x - 15.5);
	const inWin = y > 4 && y < 29 && (y > 12 ? ax < 6 : Math.hypot(ax + 4, y - 12) < 10 && ax < 6);
	if (inWin) {
		if (x % 4 === 0 || y % 5 === 0) { return [20, 16, 14]; }
		const c = [[120, 20, 30], [30, 40, 120], [140, 110, 30], [40, 90, 60]][Math.floor(hash(x >> 2, Math.floor(y / 5), 250) * 4)];
		return shade(c as [number, number, number], 0.6 + hash(x, y, 251) * 0.3);
	}
	return gothic(x, y);
};

/** Gothic wall with a hooded saint statue in a niche; its face is gone. */
const gothicSaint: PixelFn = (x, y) => {
	const ax = Math.abs(x - 15.5);
	if (y > 6 && y < 30 && ax < 7) {
		const hood = Math.hypot(ax, y - 11) < 4.5;
		const body = y > 13 && ax < 2.5 + (y - 13) * 0.25;
		if (hood && Math.hypot(ax, y - 12) < 2.2) { return [8, 6, 6]; } // The empty face
		if (hood || body) { return shade([120, 116, 108], 0.7 + hash(x, y, 260) * 0.2 - (x - 15.5) * 0.02); }
		return shade([20, 18, 20], 0.9 + hash(x, y, 261) * 0.3);
	}
	return gothic(x, y);
};

/** Resin wall full of leathery eggs, some split open. */
const hiveEggs: PixelFn = (x, y) => {
	for (let i = 0; i < 4; i++) {
		const cx = 6 + (i % 2) * 18 + hash(i, 0, 270) * 4, cy = 8 + Math.floor(i / 2) * 15;
		const d = Math.hypot((x - cx) * 1.2, y - cy);
		if (d < 5) {
			if (i === 1 && y < cy - 1) { return [12, 4, 8]; } // Split open
			return shade([150, 120, 100], 0.6 + (1 - d / 5) * 0.4 + hash(x, y, 271) * 0.1);
		}
	}
	return hive(x, y);
};

/** A thin trail where something bleeding was dragged across the deck. */
const trail: PixelFn = (x, y) => {
	const t = Math.abs(y - 16 - Math.sin(x * 0.2) * 3);
	if ((t < 1 && hash(x, y, 280) > 0.25) || (t < 2.2 && hash(x, y, 281) > 0.8)) { return shade([110, 6, 8], 0.6 + hash(x, y, 282) * 0.3); }
	// Finger streaks along the trail
	if ((x % 7 === 0) && Math.abs(y - 13 - Math.sin(x * 0.2) * 3) < 1.5 && hash(x, 0, 283) > 0.5) { return [90, 4, 6]; }
	return deck(0)(x, y);
};

/** Wall with entrails nailed to it and tally marks in blood. */
const wallGuts: PixelFn = (x, y) => {
	const rope = Math.abs(y - 6 - Math.sin(x * 0.35) * 3) < 1.6 + Math.sin(x) * 0.4;
	if (rope) { return shade([150, 50, 60], 0.7 + hash(x, y, 290) * 0.4); }
	if (y > 7 && (x === 9 || x === 22) && y < 12 + hash(x, 1, 291) * 14) { return [110, 6, 8]; }
	if (y > 18 && y < 26 && x > 4 && x < 26 && (x % 3 === 0 || (y === 22 && x > 4 && x < 15))) { return [120, 8, 10]; }
	return wall(x, y);
};

/** Ceiling stained by blood that soaked through from the deck above. */
const ceilBlood: PixelFn = (x, y) => {
	const d = Math.hypot(x - 15, y - 17) / (8 + hash(x >> 2, y >> 2, 300) * 3);
	if (d < 1) { return shade([90, 4, 6], 0.6 + (1 - d) * 0.4 + hash(x, y, 301) * 0.1); }
	return ceiling(x, y);
};

/** Creates the tileset 'dr-tiles' (256 x 640: 40 tiles of 64 pixels, 4 per row). */
function createTiles(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.TILES, 256, 640)!;
	const ctx = tex.getContext();
	const tiles = [
		deck(0), wall, ceiling, warn(0.35), warn(0.7), warn(1), hive, grate,
		deck(1), deck(3), blast, terminal, gothic, resin, deck(1, true), biomass,
		bloodied(wall, 190, 2, true), bloodied(gothic, 191, 2), scrawl, gibs, cocoon, claw, flesh, bloodied(wall, 192, 1),
		wallVent, wallPipes, wallStencil, wallCables, floorDiamond, floorHazard, floorHatch, floorCracked,
		ceilVent, ceilPipes, gothicGlass, gothicSaint, hiveEggs, trail, wallGuts, ceilBlood
	];
	tiles.forEach((fn, i) => paint(ctx, (i % 4) * 64, (i >> 2) * 64, 32, 32, 2, fn));
	tex.refresh();
}

/** The light palette: 8 cells of 64 pixels, 18% to 100% brightness. */
function createLights(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.LIGHTS, LIGHT_LEVELS * 64, 64)!;
	const ctx = tex.getContext();
	for (let l = 0; l < LIGHT_LEVELS; l++) {
		const c = Math.round(255 * (0.18 + (0.82 * l) / (LIGHT_LEVELS - 1)));
		ctx.fillStyle = `rgb(${c},${c},${c})`;
		ctx.fillRect(l * 64, 0, 64, 64);
	}
	tex.refresh();
}

/** A heavy hatch door with hazard edges. */
function createDoor(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.DOOR, 64, 64)!;
	paint(tex.getContext(), 0, 0, 32, 32, 2, (x, y) => {
		const edge = Math.min(x, y, 31 - x, 31 - y);
		if (edge < 2) { return [26, 26, 26]; }
		if (y > 26) { return ((x + y) >> 1) % 2 ? [200, 150, 20] : [20, 20, 20]; }
		if (Math.abs(x - 15.5) + Math.abs(y - 13) < 8 && Math.abs(x - 15.5) + Math.abs(y - 13) > 5.5) { return [140, 120, 60]; }
		if (x === 15 || x === 16) { return [14, 14, 14]; }
		return shade([84, 88, 84], 0.75 + hash(x, y >> 1, 111) * 0.2 + (y < 4 ? 0.2 : 0));
	});
	tex.refresh();
}

// ---------------------------------------------------------------------------
// Sprites: drawn with canvas paths on a small canvas, then scaled up 2x with nearest
// neighbour, for the chunky pixel look of the rest of the demo.

/** Draws `frames` frames of `size` logical pixels with `draw` and registers them 2x as `key`. */
function sheet(scene: Phaser.Scene, key: string, frames: number, size: number, draw: (c: CanvasRenderingContext2D, frame: number) => void): void {
	const small = document.createElement('canvas');
	small.width = frames * size;
	small.height = size;
	const sc = small.getContext('2d')!;
	for (let f = 0; f < frames; f++) {
		sc.save();
		sc.translate(f * size, 0);
		sc.beginPath();
		sc.rect(0, 0, size, size);
		sc.clip();
		draw(sc, f);
		sc.restore();
	}
	// Hard alpha edges, so the sprites stay crisp
	const img = sc.getImageData(0, 0, small.width, small.height);
	for (let i = 3; i < img.data.length; i += 4) { img.data[i] = img.data[i] > 110 ? 255 : 0; }
	sc.putImageData(img, 0, 0);
	const tex = scene.textures.createCanvas(key, small.width * 2, size * 2)!;
	const ctx = tex.getContext();
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(small, 0, 0, small.width * 2, size * 2);
	tex.refresh();
}

/** Fills an ellipse. */
function ell(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, rot = 0): void {
	c.fillStyle = color;
	c.beginPath();
	c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
	c.fill();
}

/** Strokes a polyline. */
function limb(c: CanvasRenderingContext2D, color: string, width: number, ...pts: number[]): void {
	c.strokeStyle = color;
	c.lineWidth = width;
	c.lineCap = 'round';
	c.lineJoin = 'round';
	c.beginPath();
	c.moveTo(pts[0], pts[1]);
	for (let i = 2; i < pts.length; i += 2) { c.lineTo(pts[i], pts[i + 1]); }
	c.stroke();
}

/**
 * The Skitterer, 6 frames of 32 px: 0-3 walk, 4 strike, 5 corpse. A hunched, four armed
 * hunter with an elongated, ridged skull.
 */
function drawSkitter(c: CanvasRenderingContext2D, f: number): void {
	const shell = '#2e1a3a', dark = '#140a18', flesh = '#5e3050', claw = '#d8ccb8';
	if (f === 5) {
		// Corpse: sprawled on the floor in a pool of ichor
		ell(c, 16, 28, 14, 3.5, '#5a0810');
		ell(c, 14, 26, 8, 3, shell);
		ell(c, 22, 25, 5, 3, flesh, 0.4);
		limb(c, dark, 2, 8, 26, 3, 28);
		limb(c, dark, 2, 18, 27, 25, 30);
		limb(c, claw, 1, 3, 28, 1, 27);
		ell(c, 10, 25, 2, 1.5, '#8a0a14');
		return;
	}
	const strike = f === 4;
	const step = strike ? 0 : [0, 1, 0, -1][f];
	// Legs
	limb(c, dark, 2.4, 14, 20, 11 + step * 2, 25, 10 + step * 3, 31);
	limb(c, dark, 2.4, 18, 20, 21 - step * 2, 25, 22 - step * 3, 31);
	// Tail
	limb(c, dark, 2, 16, 21, 23, 24, 29, 22 + step);
	// Torso, hunched forward
	ell(c, 16, 17, 6, 6.5, shell);
	ell(c, 16, 15, 4.5, 3.5, flesh);
	for (let i = 0; i < 4; i++) { limb(c, dark, 1, 12, 13 + i * 2.2, 20, 13 + i * 2.2); }
	// Head: the long ridged skull points up and back
	ell(c, 16, 8, 4.2, 4.5, shell);
	ell(c, 18.5, 4.5, 2.8, 4, shell, 0.6);
	ell(c, 16, 10, 3.2, 2, '#1a0a14');
	ell(c, 14.4, 7.6, 1, 0.8, '#ffd23a');
	ell(c, 17.6, 7.6, 1, 0.8, '#ffd23a');
	// Teeth
	c.fillStyle = claw;
	for (let i = 0; i < 4; i++) { c.fillRect(14 + i, 10, 0.7, 1.2); }
	// Arms: upper pair with scything claws, lower pair grasping
	if (strike) {
		limb(c, dark, 2, 11, 13, 6, 6, 9, 1);
		limb(c, dark, 2, 21, 13, 26, 6, 23, 1);
		limb(c, claw, 1.2, 9, 1, 12, 3);
		limb(c, claw, 1.2, 23, 1, 20, 3);
	}
	else {
		limb(c, dark, 2, 11, 13, 6, 16 + step, 5, 21 + step);
		limb(c, dark, 2, 21, 13, 26, 16 - step, 27, 21 - step);
		limb(c, claw, 1.2, 5, 21 + step, 7, 24 + step);
		limb(c, claw, 1.2, 27, 21 - step, 25, 24 - step);
	}
	limb(c, flesh, 1.4, 12, 18, 9, 21, 10, 23);
	limb(c, flesh, 1.4, 20, 18, 23, 21, 22, 23);
}

/** The Spitter, 6 frames of 32 px: 0-3 walk, 4 spit, 5 corpse. Bloated with a glowing acid sac. */
function drawSpitter(c: CanvasRenderingContext2D, f: number): void {
	const shell = '#3a3a24', dark = '#1a1a10', sac = '#8aff4a', claw = '#e0d8b0';
	if (f === 5) {
		ell(c, 16, 28, 14, 3.5, '#3a5a08');
		ell(c, 15, 26, 9, 3.5, shell);
		ell(c, 20, 24, 4, 3, '#4a8a20');
		limb(c, dark, 2, 7, 27, 2, 29);
		return;
	}
	const spit = f === 4, step = spit ? 0 : [0, 1, 0, -1][f];
	limb(c, dark, 3, 12, 22, 9 + step * 2, 31);
	limb(c, dark, 3, 20, 22, 23 - step * 2, 31);
	// The acid sac on the back, glowing
	ell(c, 16, 12, 9, 7.5, '#2a5a10');
	ell(c, 16, 11, 7.5, 6, sac);
	ell(c, 13, 9, 2, 1.5, '#e8ffc0');
	ell(c, 16, 20, 7, 5, shell);
	// The head is mostly a maw
	ell(c, 16, 18, 4.5, spit ? 4 : 3, dark);
	ell(c, 16, 18, 3, spit ? 2.8 : 1.4, spit ? '#b0ff60' : '#400a10');
	ell(c, 13, 15.5, 0.9, 0.9, '#ff4020');
	ell(c, 19, 15.5, 0.9, 0.9, '#ff4020');
	limb(c, dark, 2, 11, 20, 6, 23, 6, 27);
	limb(c, dark, 2, 21, 20, 26, 23, 26, 27);
	limb(c, claw, 1, 6, 27, 4, 28);
	limb(c, claw, 1, 26, 27, 28, 28);
}

/** The Brood Matriarch, 4 frames of 48 px: 0-1 walk, 2 strike, 3 corpse. */
function drawMother(c: CanvasRenderingContext2D, f: number): void {
	const shell = '#5a1a2a', dark = '#2a0810', flesh = '#c06a7a', claw = '#f0e8d0';
	if (f === 3) {
		ell(c, 24, 42, 22, 5, '#5a0810');
		ell(c, 22, 39, 14, 5, shell);
		ell(c, 34, 37, 7, 4, flesh);
		limb(c, claw, 2, 8, 40, 2, 34);
		limb(c, claw, 2, 36, 41, 46, 36);
		return;
	}
	const strike = f === 2, step = f === 1 ? 1.5 : -1.5;
	limb(c, dark, 4, 19, 32, 15 + (strike ? 0 : step), 47);
	limb(c, dark, 4, 29, 32, 33 - (strike ? 0 : step), 47);
	limb(c, dark, 3, 24, 34, 36, 40, 44, 36);
	ell(c, 24, 26, 11, 10, shell);
	ell(c, 24, 24, 7, 6, flesh);
	for (let i = 0; i < 5; i++) { limb(c, dark, 1, 18, 20 + i * 2.5, 30, 20 + i * 2.5); }
	// The crown of spines
	for (let i = -3; i <= 3; i++) { limb(c, claw, 1.5, 24 + i * 2.2, 10, 24 + i * 4.5, 1 + Math.abs(i)); }
	ell(c, 24, 12, 7, 6, shell);
	ell(c, 24, 15, 5, 2.5, '#1a0008');
	ell(c, 21, 11, 1.3, 1, '#ffe040');
	ell(c, 27, 11, 1.3, 1, '#ffe040');
	ell(c, 24, 9, 1, 1, '#ffe040');
	// Scything arms
	if (strike) {
		limb(c, dark, 3, 15, 20, 8, 8, 12, 2);
		limb(c, dark, 3, 33, 20, 40, 8, 36, 2);
		limb(c, claw, 2, 12, 2, 18, 6);
		limb(c, claw, 2, 36, 2, 30, 6);
	}
	else {
		limb(c, dark, 3, 15, 20, 6, 24, 4, 34);
		limb(c, dark, 3, 33, 20, 42, 24, 44, 34);
		limb(c, claw, 2, 4, 34, 9, 40);
		limb(c, claw, 2, 44, 34, 39, 40);
	}
}

/**
 * Props, 12 frames of 24 px: 0 data-slate, 1 lever down, 2 lever up, 3 ammo crate,
 * 4 medi-pack, 5 flamer, 6 relic core, 7 keypad, 8 torpedo beacon, 9 dead warden,
 * 10 dead pilgrim, 11 candle stand.
 */
function drawProps(c: CanvasRenderingContext2D, f: number): void {
	const box = (x: number, y: number, w: number, h: number, col: string): void => { c.fillStyle = col; c.fillRect(x, y, w, h); };
	switch (f) {
		case 0: // Data-slate on a little stand
			box(10, 14, 4, 10, '#303030');
			box(5, 4, 14, 11, '#4a4438');
			box(6, 5, 12, 9, '#103a1a');
			for (let i = 0; i < 4; i++) { box(7, 6 + i * 2, 4 + ((i * 7) % 6), 1, '#7aff90'); }
			break;
		case 1: case 2: { // Breaker lever on a box
			box(5, 8, 14, 16, '#3a3c3a');
			box(6, 9, 12, 2, '#c8a020');
			box(10, 12, 4, 10, '#141414');
			const up = f === 2;
			limb(c, '#9a9a90', 2.5, 12, 17, 12, up ? 3 : 22);
			ell(c, 12, up ? 3 : 22, 2.5, 2.5, '#c02010');
			ell(c, 16.5, 20, 1.3, 1.3, up ? '#40ff60' : '#ff3020');
			break;
		}
		case 3: // Ammo crate
			box(3, 12, 18, 12, '#3a4a2a');
			box(3, 12, 18, 2, '#5a6a3a');
			box(10, 15, 4, 6, '#c8a020');
			box(4, 22, 16, 2, '#22281a');
			break;
		case 4: // Medi-pack
			box(4, 13, 16, 11, '#d0d0c8');
			box(10, 14, 4, 9, '#c01010');
			box(7, 17, 10, 3, '#c01010');
			break;
		case 5: // Flamer lying on the floor
			box(2, 17, 16, 5, '#5a4030');
			box(15, 16, 7, 7, '#8a2010');
			ell(c, 18.5, 19.5, 3, 3, '#b03018');
			box(1, 18, 3, 3, '#202020');
			ell(c, 1.5, 19.5, 1.2, 1.2, '#60a0ff');
			box(8, 22, 3, 2, '#202020');
			break;
		case 6: // The Relic Core: a gold reliquary around a blue star
			box(8, 18, 8, 6, '#a07a20');
			box(6, 22, 12, 2, '#c09a30');
			ell(c, 12, 12, 6, 6, '#c09a30');
			ell(c, 12, 12, 4.5, 4.5, '#30a0ff');
			ell(c, 12, 12, 2.2, 2.2, '#e0f4ff');
			limb(c, '#ffe080', 1, 12, 3, 12, 6);
			limb(c, '#ffe080', 1, 6, 12, 3, 12);
			limb(c, '#ffe080', 1, 18, 12, 21, 12);
			break;
		case 7: // Keypad on a post
			box(10, 14, 4, 10, '#303030');
			box(6, 2, 12, 13, '#2a2c2a');
			box(7, 3, 10, 3, '#300a08');
			for (let y = 0; y < 3; y++) { for (let x = 0; x < 3; x++) { box(7.5 + x * 3.2, 7 + y * 2.6, 2.4, 1.8, '#c8b060'); } }
			break;
		case 8: // Boarding torpedo beacon
			box(9, 6, 6, 18, '#3a3a3a');
			ell(c, 12, 5, 4, 4, '#ffb020');
			ell(c, 12, 5, 2, 2, '#fff4c0');
			box(7, 20, 10, 4, '#c8a020');
			break;
		case 9: // A dead warden in ash grey armour
			ell(c, 12, 22, 11, 2.5, '#5a0808');
			ell(c, 10, 20, 8, 3.5, '#6a6a64');
			ell(c, 18, 19, 3.5, 3, '#7a7a72');
			box(17, 18, 3, 1.4, '#c02010');
			ell(c, 6, 18, 3, 2.5, '#4a4a46');
			box(3, 21, 6, 2, '#8a1010');
			break;
		case 10: // A long dead pilgrim: robes and bones
			ell(c, 12, 22, 10, 2.5, '#2a1a10');
			ell(c, 11, 20, 8, 3, '#4a3a2a');
			ell(c, 19, 19, 2.8, 2.6, '#d8d0b8');
			ell(c, 18.2, 19, 0.7, 0.7, '#201810');
			ell(c, 19.8, 19, 0.7, 0.7, '#201810');
			limb(c, '#d8d0b8', 1, 4, 20, 1, 23);
			break;
		case 11: // Candle stand
			box(11, 10, 2, 14, '#8a6a20');
			box(7, 22, 10, 2, '#8a6a20');
			box(7, 9, 10, 2, '#8a6a20');
			for (let i = 0; i < 3; i++) {
				box(7.5 + i * 3.5, 5, 2, 4, '#e0d8c0');
				ell(c, 8.5 + i * 3.5, 3.5, 1, 1.6, '#ffc040');
			}
			break;
	}
}

/**
 * Small effects, 12 frames of 8 px: 0-3 blood drops, 4-7 flames, 8-9 acid globs,
 * 10-11 sparks.
 */
function drawFx(c: CanvasRenderingContext2D, f: number): void {
	if (f < 4) {
		c.fillStyle = ['#c01018', '#a00810', '#7a0408', '#e02028'][f];
		c.fillRect(3, 3, f % 2 ? 2 : 1, f > 1 ? 2 : 1);
	}
	else if (f < 8) {
		const k = f - 4;
		ell(c, 4, 4.5, 3.8 - k * 0.4, 3.8 - k * 0.4, ['#ffe080', '#ffa020', '#ff6010', '#c02808'][k]);
		ell(c, 4, 4, 2 - k * 0.3, 2 - k * 0.3, ['#ffffff', '#fff0a0', '#ffc040', '#ff8020'][k]);
	}
	else if (f < 10) {
		ell(c, 4, 4, 3.2, 3.2, '#60c020');
		ell(c, 4, 4, 2, 2, f === 8 ? '#d0ff80' : '#a0ff40');
	}
	else if (f < 12) {
		ell(c, 4, 4, 1.6, 1.6, f === 10 ? '#fff0b0' : '#ffb040');
	}
	else if (f === 12) { ell(c, 4, 4, 3, 2.2, '#8a1a24', 0.5); ell(c, 3, 3.5, 1.4, 1, '#c04050'); }
	else if (f === 13) { limb(c, '#d8ccb0', 1.4, 1, 6, 7, 2); ell(c, 1.5, 6, 1.2, 1.2, '#e8dcc0'); ell(c, 6.5, 2, 1.2, 1.2, '#e8dcc0'); }
	else if (f === 14) { ell(c, 4, 4, 3.4, 2.6, '#3a1a40'); ell(c, 4.5, 3.5, 1.6, 1.2, '#6a3a5a'); }
	else { ell(c, 4, 4, 2.4, 2.4, '#e8e0d0'); ell(c, 4.6, 4, 1.2, 1.2, '#ffd23a'); ell(c, 4.8, 4, 0.5, 0.6, '#000'); }
}

/**
 * The Husk, 7 frames of 32 px: 0-3 shamble, 4 strike, 5 corpse, 6 dormant (lying
 * like any other dead pilgrim). A long dead pilgrim, puppeted by brood tendrils.
 */
function drawHusk(c: CanvasRenderingContext2D, f: number): void {
	const robe = '#3a2a1e', skin = '#b8a890', bone = '#ddd2b8', tendril = '#5a2a50';
	if (f >= 5) {
		// Lying: the same silhouette as a dead pilgrim, with a tendril twitching out of it
		ell(c, 16, 29, 14, 3, f === 5 ? '#6a0810' : '#2a1a10');
		ell(c, 14, 27, 10, 3.5, robe);
		ell(c, 25, 26, 3.6, 3.2, bone);
		ell(c, 24, 25.6, 0.9, 0.9, '#100804');
		ell(c, 26.2, 25.6, 0.9, 0.9, '#100804');
		if (f === 6) { limb(c, tendril, 1, 10, 26, 8, 22, 10, 19); }
		else { ell(c, 8, 28, 3, 1.5, '#9a1a20'); }
		return;
	}
	const strike = f === 4, sway = strike ? 0 : [0, 1, 0, -1][f];
	// Legs, dragging
	limb(c, robe, 3, 14, 22, 13 + sway, 31);
	limb(c, robe, 3, 18, 22, 19 - sway, 31);
	// Robe, torn open over the ribs
	c.fillStyle = robe;
	c.beginPath(); c.moveTo(10 + sway, 10); c.lineTo(22 + sway, 10); c.lineTo(24, 26); c.lineTo(8, 26); c.closePath(); c.fill();
	for (let i = 0; i < 4; i++) { limb(c, bone, 1, 13 + sway, 13 + i * 2.4, 19 + sway, 13 + i * 2.4); }
	ell(c, 16 + sway, 17, 1.5, 5, '#3a0810');
	// Head lolling to the side, jaw hanging open
	ell(c, 17 + sway * 1.5, 6.5, 4, 4.6, skin, 0.3);
	ell(c, 15.4 + sway * 1.5, 5.6, 1.2, 1.4, '#000');
	ell(c, 18.8 + sway * 1.5, 5.4, 1.2, 1.4, '#000');
	ell(c, 15.4 + sway * 1.5, 5.6, 0.4, 0.4, '#ffd23a');
	ell(c, 17.3 + sway * 1.5, 9.6, 1.6, 2.2, '#1a0404');
	// Brood tendrils bursting from the back and the neck
	limb(c, tendril, 1.4, 14, 11, 8, 6, 5, 9, 3, 4);
	limb(c, tendril, 1.4, 19, 11, 25, 5, 28, 8, 30, 3);
	// Arms: reaching forward or clawing
	if (strike) {
		limb(c, skin, 1.8, 10, 12, 6, 6, 8, 2);
		limb(c, skin, 1.8, 22, 12, 26, 6, 24, 2);
	}
	else {
		limb(c, skin, 1.8, 10, 12, 7, 16 + sway, 6, 20 + sway);
		limb(c, skin, 1.8, 22, 12, 25, 16 - sway, 26, 20 - sway);
	}
	ell(c, 6, 20 + sway, 1.4, 1, '#8a1010');
}

/**
 * The Leaper, 6 frames of 32 px: 0-1 crawl, 2 leap, 3 strike, 4 corpse, 5 clinging to
 * the ceiling, upside down. All limbs and teeth.
 */
function drawLeaper(c: CanvasRenderingContext2D, f: number): void {
	const shell = '#1e2a26', dark = '#0a1210', flesh = '#7a3a3a', claw = '#e0e0d0';
	if (f === 4) {
		ell(c, 16, 28, 14, 3, '#5a0810');
		ell(c, 15, 26, 9, 2.6, shell);
		limb(c, dark, 1.4, 8, 26, 2, 22, 1, 28);
		limb(c, dark, 1.4, 22, 26, 28, 21, 31, 27);
		return;
	}
	if (f === 5) {
		c.save();
		c.translate(16, 16);
		c.scale(1, -1);
		c.translate(-16, -16);
	}
	const leap = f === 2, strike = f === 3, k = f === 1 ? 1.5 : 0;
	const body = leap ? 12 : 18;
	// Four long legs, spider-like
	limb(c, dark, 1.6, 12, body + 2, 5 - k, body - 4, 2, 31);
	limb(c, dark, 1.6, 20, body + 2, 27 + k, body - 4, 30, 31);
	limb(c, dark, 1.6, 13, body + 3, 8 + k, body + 6, 7, 31);
	limb(c, dark, 1.6, 19, body + 3, 24 - k, body + 6, 25, 31);
	ell(c, 16, body + 2, 6, 4, shell);
	ell(c, 16, body + 1, 4, 2, flesh);
	// The head: no eyes, a vertical maw of needle teeth
	ell(c, 16, body - 5, 4.5, 5.5, shell);
	ell(c, 16, body - 4, 2.2, strike || leap ? 4.4 : 3, '#200608');
	c.fillStyle = claw;
	for (let i = 0; i < 4; i++) { c.fillRect(14.2, body - 7 + i * 2, 1, 0.7); c.fillRect(16.8, body - 6 + i * 2, 1, 0.7); }
	if (strike || leap) {
		limb(c, dark, 1.4, 11, body, 4, body - 8, 6, body - 12);
		limb(c, dark, 1.4, 21, body, 28, body - 8, 26, body - 12);
		limb(c, claw, 1, 6, body - 12, 9, body - 13);
		limb(c, claw, 1, 26, body - 12, 23, body - 13);
	}
	if (f === 5) { c.restore(); }
}

/** A dark vignette over the whole view, to close in the edges of the screen. */
function createVignette(scene: Phaser.Scene): void {
	const w = 960, h = 540;
	const tex = scene.textures.createCanvas(TEX.VIGNETTE, w, h)!;
	const ctx = tex.getContext();
	const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.28, w / 2, h / 2, w * 0.62);
	g.addColorStop(0, 'rgba(0,0,0,0)');
	g.addColorStop(0.6, 'rgba(0,0,0,0.45)');
	g.addColorStop(1, 'rgba(0,0,0,0.95)');
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, w, h);
	tex.refresh();
}

/**
 * First person weapons (Phaser images on top of the 3D view, drawn at 1/4 size):
 * the storm rifle (frames 0 idle, 1 firing) and the flamer.
 */
function createGuns(scene: Phaser.Scene): void {
	const W = 110, H = 64;
	const gun = (key: string, frames: number, draw: (c: CanvasRenderingContext2D, f: number) => void): void => {
		const small = document.createElement('canvas');
		small.width = W * frames;
		small.height = H;
		const sc = small.getContext('2d')!;
		for (let f = 0; f < frames; f++) {
			sc.save();
			sc.translate(f * W, 0);
			draw(sc, f);
			sc.restore();
		}
		const img = sc.getImageData(0, 0, small.width, H);
		for (let i = 3; i < img.data.length; i += 4) { img.data[i] = img.data[i] > 100 ? 255 : 0; }
		sc.putImageData(img, 0, 0);
		const tex = scene.textures.createCanvas(key, small.width, H)!;
		tex.getContext().drawImage(small, 0, 0);
		tex.refresh();
		for (let f = 0; f < frames; f++) { tex.add(f, 0, f * W, 0, W, H); }
		tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
	};
	const poly = (c: CanvasRenderingContext2D, col: string, ...p: number[]): void => {
		c.fillStyle = col;
		c.beginPath();
		c.moveTo(p[0], p[1]);
		for (let i = 2; i < p.length; i += 2) { c.lineTo(p[i], p[i + 1]); }
		c.closePath();
		c.fill();
	};
	gun(TEX.RIFLE, 2, (c, f) => {
		if (f === 1) {
			// Muzzle flash
			poly(c, '#ffb030', 55, 2, 48, 14, 40, 6, 46, 18, 34, 20, 47, 24, 44, 34, 55, 26, 66, 34, 63, 24, 76, 20, 64, 18, 70, 6, 62, 14);
			poly(c, '#fff4c0', 55, 10, 51, 18, 45, 21, 52, 24, 55, 30, 58, 24, 65, 21, 59, 18);
		}
		// The armoured gauntlet holding the rifle
		poly(c, '#2a2a28', 30, 64, 40, 40, 70, 40, 82, 64);
		// Twin barrels with a shroud
		poly(c, '#3a3c3a', 47, 22, 63, 22, 66, 44, 44, 44);
		poly(c, '#5a5c58', 49, 22, 61, 22, 62, 28, 48, 28);
		ell(c, 52, 23, 2.5, 2, '#0a0a0a');
		ell(c, 58, 23, 2.5, 2, '#0a0a0a');
		// The body with brass trim and an eagle-less plain sigil
		poly(c, '#4a4c48', 38, 40, 72, 40, 80, 64, 30, 64);
		poly(c, '#a08030', 42, 44, 68, 44, 69, 47, 41, 47);
		poly(c, '#6a6c66', 44, 50, 66, 50, 68, 58, 42, 58);
		ell(c, 55, 54, 3, 3, '#c02010');
		// Ash grey gauntlet fingers over the grip
		poly(c, '#7a7a72', 64, 52, 84, 50, 90, 64, 66, 64);
		poly(c, '#5a5a54', 68, 54, 82, 53, 84, 58, 70, 59);
	});
	gun(TEX.FLAMER, 2, (c, f) => {
		if (f === 1) {
			poly(c, '#ff8020', 55, 0, 42, 12, 46, 22, 55, 26, 64, 22, 68, 12);
			poly(c, '#ffe080', 55, 8, 49, 16, 55, 24, 61, 16);
		}
		poly(c, '#3a2a20', 50, 24, 60, 24, 62, 42, 48, 42);
		ell(c, 55, 24, 4, 2.5, '#141414');
		ell(c, 55, 30, 2, 2, f === 1 ? '#fff0a0' : '#60a0ff');
		// The fuel canister
		poly(c, '#8a2010', 28, 44, 50, 40, 52, 64, 26, 64);
		poly(c, '#b03018', 30, 46, 48, 43, 49, 50, 30, 52);
		poly(c, '#c8a020', 28, 56, 51, 54, 51, 57, 28, 59);
		poly(c, '#4a3a30', 46, 40, 66, 40, 78, 64, 46, 64);
		poly(c, '#7a7a72', 64, 50, 84, 48, 90, 64, 66, 64);
	});
}

/**
 * Creates all textures of the game. Safe to call on every restart: does nothing if
 * they exist already.
 *
 * @param scene - Any scene of the game.
 */
export function createDerelictTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists(TEX.TILES)) { return; }
	createTiles(scene);
	createLights(scene);
	createDoor(scene);
	sheet(scene, TEX.SKITTER, 6, 32, drawSkitter);
	sheet(scene, TEX.SPITTER, 6, 32, drawSpitter);
	sheet(scene, TEX.MOTHER, 4, 48, drawMother);
	sheet(scene, TEX.PROPS, 12, 24, drawProps);
	sheet(scene, TEX.FX, 16, 8, drawFx);
	sheet(scene, TEX.HUSK, 7, 32, drawHusk);
	sheet(scene, TEX.LEAPER, 6, 32, drawLeaper);
	createVignette(scene);
	createGuns(scene);
}
