import type * as Phaser from 'phaser';

/**
 * The textures of the platformer example, generated on canvases the first time the
 * scene is created. All keys are prefixed with `platform-`. The plugin picks them up
 * like any loaded texture: by key in an `AnimationSheet`, or as `tilesetName` of a
 * level layer.
 */

/** A color as [red, green, blue], each 0..255. */
type RGB = readonly [number, number, number];
/** Returns the color of the logical pixel (x, y), or null for a transparent pixel. */
type PixelFn = (x: number, y: number) => RGB | null;

/** Real pixels per logical pixel: the art is drawn at half resolution for a chunky look. */
const PX = 2;

/**
 * Tile numbers of the `platform-tiles` tileset (1-based, as used in level data).
 * The tile of a raised floor also textures its sides, so these are whole "materials".
 */
export const PTILE = { TURF: 1, STONE: 2, LIFT: 3, CRUMBLE: 4, DEEP: 5 } as const;

/** Number of frames per facing direction on the `platform-hero` sheet (right, then left). */
export const HERO_FRAMES = 8;

/**
 * Deterministic 2D noise.
 *
 * @param x - Horizontal position, an integer.
 * @param y - Vertical position, an integer.
 * @param seed - Selects one of many independent noise patterns.
 *
 * @returns A pseudo random number from 0 to 1 (exclusive).
 */
function hash(x: number, y: number, seed: number): number {
	let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Multiplies a color with a brightness factor.
 *
 * @param c - The color.
 * @param f - The factor; 1 leaves the color unchanged.
 *
 * @returns The scaled color (canvas image data clamps it to 255).
 */
function shade(c: RGB, f: number): RGB {
	return [c[0] * f, c[1] * f, c[2] * f];
}

/**
 * Creates a canvas texture with a row of equally sized cells and paints each cell
 * pixel by pixel.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 * @param key - Key of the new texture. Nothing happens if it exists already.
 * @param cells - Number of cells per row.
 * @param rows - Number of rows of cells.
 * @param w - Width of a cell, in logical pixels.
 * @param h - Height of a cell, in logical pixels.
 * @param fn - Returns the pixel function for cell number `i` (counted row by row).
 */
function sheet(
	scene: Phaser.Scene, key: string, cells: number, rows: number, w: number, h: number, fn: (i: number) => PixelFn
): void {
	// Scenes restart, textures stay: only create them once
	if (scene.textures.exists(key)) { return; }
	const tex = scene.textures.createCanvas(key, cells * w * PX, rows * h * PX)!;
	const ctx = tex.getContext();
	for (let i = 0; i < cells * rows; i++) {
		const pixel = fn(i);
		const ox = (i % cells) * w * PX, oy = Math.floor(i / cells) * h * PX;
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const c = pixel(x, y);
				if (!c) { continue; }
				ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
				ctx.fillRect(ox + x * PX, oy + y * PX, PX, PX);
			}
		}
	}
	tex.refresh();
}

/** Layered earth with patches of moss: the ground the hero walks on. */
const turf: PixelFn = (x, y) => {
	const moss = hash(x >> 2, y >> 1, 3) * 0.6 + hash(x, y, 4) * 0.4;
	if (moss > 0.68) { return shade([86, 150, 70], 0.75 + hash(x, y, 5) * 0.45); }
	// Wavy strata lines
	if ((y + ((x >> 3) % 2) * 2) % 8 === 0) { return [70, 52, 44]; }
	return shade([150, 110, 76], 0.8 + hash(x >> 2, y >> 3, 6) * 0.25 + hash(x, y, 7) * 0.12);
};

/** Cool grey blocks for the scenery behind the play row. */
const stone: PixelFn = (x, y) => {
	const row = y >> 3, bx = (x + (row % 2 ? 6 : 0)) % 12;
	if (y % 8 === 0 || bx === 0) { return [46, 54, 76]; }
	return shade([104, 118, 150], 0.78 + hash((x + (row % 2 ? 6 : 0)) / 12 | 0, row, 8) * 0.3 + hash(x, y, 9) * 0.1);
};

/** A metal plate with chevrons pointing up, for lifts. */
const lift: PixelFn = (x, y) => {
	const edge = Math.min(x, y, 31 - x, 31 - y);
	if (edge < 2) { return edge ? [150, 170, 180] : [30, 40, 48]; }
	if ((y + Math.abs(x - 15.5) | 0) % 10 < 3) { return shade([250, 200, 60], 0.85 + hash(x, y, 10) * 0.2); }
	return shade([60, 110, 124], 0.85 + hash(x, y, 11) * 0.2);
};

/** Pale, cracked sandstone for the crumbling blocks. */
const crumble: PixelFn = (x, y) => {
	const crack = Math.abs(((x * 3 + hash(x >> 2, y >> 2, 12) * 14) | 0) % 17 - y % 17) < 1;
	if (crack || x % 16 === 0 || y % 16 === 0) { return [96, 72, 50]; }
	return shade([226, 190, 128], 0.8 + hash(x >> 1, y >> 1, 13) * 0.25);
};

/** Dark water with a few ripples: the flat foreground the camera looks across. */
const deep: PixelFn = (x, y) => {
	const ripple = (y + ((x >> 2) % 3)) % 8 === 0 && hash(x >> 2, y, 14) > 0.4;
	return ripple ? [70, 120, 150] : shade([26, 54, 84], 0.8 + hash(x, y, 15) * 0.3);
};

/**
 * The hero, a hooded lantern bearer with a scarf, facing right.
 *
 * @param f - The frame: 0-1 idle, 2-5 run cycle, 6 jumping (rising), 7 falling.
 *
 * @returns The pixel function of the 16x16 frame; the feet touch the bottom edge.
 */
function hero(f: number): PixelFn {
	const run = f >= 2 && f <= 5, phase = f - 2;
	// Breathing while idle, bouncing while running
	const bob = f === 1 || f === 3 || f === 5 ? 1 : 0;
	return (x, py) => {
		const y = py - bob;
		// Hood with a pointed tip, and the face looking out of it
		if (Math.hypot(x - 7.5, y - 5) < 3.9 || (y >= 0 && y <= 1 && x >= 5 && x <= 6 + y)) {
			if (x === 10 && y === 5) { return [30, 24, 40]; }
			if (x >= 8 && y >= 4 && y <= 6) { return [244, 200, 160]; }
			return shade([64, 170, 160], x < 6 ? 0.75 : y < 3 ? 1.15 : 1);
		}
		// The scarf; its tail flutters behind
		const flutter = f === 6 ? 1 : f === 7 ? -2 : run ? (phase % 2 ? -1 : 0) : 0;
		if (y === 9 && x >= 5 && x <= 10) { return [255, 150, 50]; }
		if (x >= 1 && x <= 4 && y === 9 + (x < 3 ? flutter : 0)) { return [235, 110, 40]; }
		// Cloak, and the lantern held in front
		if (y >= 10 && y <= 12 && Math.abs(x - 7.5) < 3.2) { return shade([46, 124, 130], x < 6 ? 0.8 : 1); }
		if (y >= 10 && y <= 11 && x >= 11 && x <= 12) { return [255, 236, 140]; }
		// Legs: planted, striding, tucked in (jump) or spread (fall)
		if (py >= 13) {
			const stride = run ? [-2, 0, 2, 0][phase] : f === 7 ? -1 : 0;
			const back = x === 6 + stride, front = x === 9 - stride;
			if (f === 6) { return py === 13 && x >= 6 && x <= 9 ? [90, 60, 44] : null; }
			// While running, the leg that swings forward is lifted off the ground
			if (back && (py < 15 || !run || phase !== 2)) { return [90, 60, 44]; }
			if (front && (py < 15 || !run || phase !== 0)) { return [110, 74, 52]; }
		}
		return null;
	};
}

/**
 * Generates all textures of the platformer example. Safe to call on every
 * `create()`: textures that exist already are kept.
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
export function createPlatformTextures(scene: Phaser.Scene): void {
	// The tileset: 64px tiles, 4 per row - the tile number is the cell number + 1
	const tiles = [turf, stone, lift, crumble, deep, stone, stone, stone];
	sheet(scene, 'platform-tiles', 4, 2, 32, 32, i => tiles[i]);

	// The hero: 8 frames facing right, then the same 8 mirrored (a Tile can not be flipped)
	sheet(scene, 'platform-hero', HERO_FRAMES * 2, 1, 16, 16, i => {
		const pixel = hero(i % HERO_FRAMES);
		return i < HERO_FRAMES ? pixel : (x, y) => pixel(15 - x, y);
	});

	// A gem turning around its vertical axis
	sheet(scene, 'platform-gem', 4, 1, 8, 8, i => (x, y) => {
		const dx = Math.abs(x - 3.5) / [1, 0.7, 0.3, 0.7][i], dy = Math.abs(y - 3.5);
		if (dx + dy > 4) { return null; }
		return dx + dy > 2.8 ? [200, 120, 20] : x + y < 6 ? [255, 250, 200] : [255, 200, 60];
	});

	// A tile wide row of spikes
	sheet(scene, 'platform-spikes', 1, 1, 32, 8, () => (x, y) => {
		const d = Math.abs((x % 8) - 3.5);
		if (y < d * 2) { return null; }
		return y < d * 2 + 2 ? [240, 244, 250] : shade([150, 156, 176], d < 1.5 ? 1 : 0.7);
	});

	// The goal: a pennant on a pole, 2 frames of waving
	sheet(scene, 'platform-flag', 2, 1, 16, 24, i => (x, y) => {
		if (x >= 2 && x <= 3) { return y > 0 ? [200, 204, 214] : [255, 230, 120]; }
		if (y >= 22 && x <= 6) { return [120, 124, 140]; }
		const wave = Math.round(Math.sin((x + i * 3) * 0.9));
		// The pennant tapers towards its tip
		if (x > 3 && x < 15 && Math.abs(y - 5 - wave) < 4 - (x - 4) * 0.33) {
			return (x + y) % 6 < 3 ? [255, 96, 120] : [255, 210, 90];
		}
		return null;
	});
}
