import type * as Phaser from 'phaser';

/**
 * The textures of "Wisp Flutter", generated on canvases the first time the scene is
 * created. All keys are prefixed with `flutter-`. The plugin picks them up like any
 * loaded texture: by key in an `AnimationSheet`, as `tilesetName` of a level layer or as
 * the image of the `Sky`.
 */

/** A color as [red, green, blue], each 0..255. */
type RGB = readonly [number, number, number];
/** Returns the color of the logical pixel (x, y), or null for a transparent pixel. */
type PixelFn = (x: number, y: number) => RGB | null;

/** Real pixels per logical pixel: the art is drawn at half resolution for a chunky look. */
const PX = 2;

/**
 * Tile numbers of the `flutter-tiles` tileset (1-based, as used in level data). The tile
 * of a raised floor also textures its sides, and the tile of a lowered ceiling the drop
 * down to it, so these are whole "materials".
 */
export const FTILE = { MEADOW: 1, PILLAR: 2, CLIFF: 3, WATER: 4, ROCK: 5, CAP: 6 } as const;

/** Number of wing frames of the owlet; the sheet has them for every tilt in `TILTS`. */
export const WING_FRAMES = 3;
/** Tilts of the owlet's frames, in radians; positive is nose down. */
export const TILTS = [-0.45, -0.2, 0, 0.3, 0.7, 1.2] as const;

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
 * @returns The scaled color (canvas drawing clamps it to 255).
 */
function shade(c: RGB, f: number): RGB {
	return [c[0] * f, c[1] * f, c[2] * f];
}

/**
 * Mixes two colors.
 *
 * @param a - The color at `t` = 0.
 * @param b - The color at `t` = 1.
 * @param t - The mix, 0..1.
 *
 * @returns The mixed color.
 */
function mix(a: RGB, b: RGB, t: number): RGB {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Creates a canvas texture with a grid of equally sized cells and paints each cell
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

// ---------------------------------------------------------------------------
// Tiles (32 x 32 logical pixels, 64 x 64 real: one level tile)

/** Short grass with clover dots over dark soil: the ground along the flight path. */
const meadow: PixelFn = (x, y) => {
	const edge = 6 + Math.round(hash(x >> 1, 0, 1) * 3);
	if (y < edge) {
		if (hash(x, y, 2) > 0.93) { return [250, 236, 170]; }
		return shade([92, 150, 88], 0.8 + hash(x >> 1, y, 3) * 0.35);
	}
	if (y === edge) { return [44, 70, 52]; }
	return shade([86, 62, 74], 0.75 + hash(x >> 2, y >> 2, 4) * 0.25 + hash(x, y, 5) * 0.1);
};

/**
 * A carved pillar: pale stone with vertical fluting and a band of glowing runes. The
 * same tile textures its top, its sides and the drops of the hanging pillars.
 */
const pillar: PixelFn = (x, y) => {
	const edge = Math.min(x, 31 - x);
	if (edge === 0) { return [52, 46, 76]; }
	// Glowing rune band in the middle of the tile
	if (y >= 13 && y <= 18) {
		if (y === 13 || y === 18) { return [60, 52, 90]; }
		const glyph = hash(x >> 2, 0, 6) > 0.4 && (x & 3) !== 0 && hash(x, y, 7) > 0.25;
		return glyph ? [140, 250, 230] : [72, 66, 110];
	}
	// Fluting: lighter ridges, darker grooves; light from the left
	const flute = (x % 6 === 0) ? 0.72 : (x % 6 === 1 ? 1.12 : 1);
	const side = 0.82 + (1 - x / 31) * 0.28;
	return shade([196, 186, 214], flute * side * (0.9 + hash(x, y >> 2, 8) * 0.12));
};

/** The grassy ledge in front of the flight path: layered earth. */
const cliff: PixelFn = (x, y) => {
	if (y < 4) { return shade([80, 136, 84], 0.8 + hash(x, y, 9) * 0.3); }
	if ((y + ((x >> 3) % 2) * 2) % 9 === 0) { return [54, 40, 58]; }
	return shade([118, 86, 92], 0.78 + hash(x >> 2, y >> 3, 10) * 0.25 + hash(x, y, 11) * 0.1);
};

/** A dusky lake mirroring the sky, the flat foreground the camera hangs over. */
const water: PixelFn = (x, y) => {
	const ripple = (y + ((x >> 2) % 3)) % 7 === 0 && hash(x >> 2, y, 12) > 0.45;
	return ripple ? [240, 170, 150] : shade([60, 52, 110], 0.85 + hash(x, y, 13) * 0.25);
};

/** Violet rock for the hills behind the flight path. */
const rock: PixelFn = (x, y) => {
	// Soft horizontal strata and a mossy top edge
	if (y < 3 + hash(x >> 2, 0, 14) * 3) { return shade([84, 118, 104], 0.9 + hash(x, y, 15) * 0.12); }
	return shade([96, 82, 134], 0.9 + ((y >> 3) % 2) * 0.06 + hash(x >> 3, y >> 3, 16) * 0.06 + hash(x, y, 17) * 0.04);
};

/** The cap of a pillar: a darker ring with a gold trim. */
const cap: PixelFn = (x, y) => {
	if (y < 3 || y > 28) { return [232, 190, 96]; }
	return shade([120, 108, 160], 0.8 + hash(x, y, 18) * 0.2);
};

// ---------------------------------------------------------------------------
// Sprites

/**
 * The owlet, a round night bird carrying its own glow, facing right and level.
 *
 * @param wing - The wing frame: 0 up, 1 middle, 2 down.
 *
 * @returns The pixel function on a 16 x 16 grid, in floating point coordinates
 * (it is sampled rotated); the body is centered on (8, 8).
 */
function owlet(wing: number): (x: number, y: number) => RGB | null {
	return (x, y) => {
		const dx = x - 8, dy = y - 8.5;
		// The wing, in front of the body
		const wy = [-2.5, 0, 2.5][wing];
		const wdx = dx + 2, wdy = dy - 0.5 - wy * (1 - Math.max(0, wdx + 3) / 6);
		if (wdx > -5 && wdx < 1.5 && Math.abs(wdy) < 1.6 - wdx * 0.12) {
			return wdx < -3.5 ? [70, 60, 120] : [120, 100, 180];
		}
		// Round body
		const r = Math.hypot(dx, dy * 1.08);
		if (r < 5.6) {
			// Big eye looking forward
			const ex = dx - 2.4, ey = dy + 1.4, er = Math.hypot(ex, ey);
			if (er < 0.9) { return [24, 20, 40]; }
			if (er < 2.1) { return [255, 236, 150]; }
			// Beak
			if (dx > 4.2 && Math.abs(dy - 0.4) < 0.9) { return [255, 160, 70]; }
			// Pale belly and dark tufts
			if (dy > 1.2 && dx > -2.5) { return [236, 220, 240]; }
			if (dy < -4 && Math.abs(dx + 1) < 2) { return [70, 60, 120]; }
			return shade([150, 132, 210], 0.82 + (dy < 0 ? 0.18 : 0) - dx * 0.01);
		}
		// Beak tip
		if (dx >= 5.2 && dx < 6.6 && Math.abs(dy - 0.4) < 0.7) { return [255, 160, 70]; }
		// Tail feathers
		if (dx < -4.8 && dx > -7.5 && Math.abs(dy - 1 + (dx + 5) * 0.4) < 0.9) { return [90, 76, 150]; }
		return null;
	};
}

/**
 * Generates all textures of the flutter example. Safe to call on every `create()`:
 * textures that exist already are kept.
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
export function createFlutterTextures(scene: Phaser.Scene): void {
	// The tileset: 64px tiles, 4 per row - the tile number is the cell number + 1
	const tiles = [meadow, pillar, cliff, water, rock, cap, rock, rock];
	sheet(scene, 'flutter-tiles', 4, 2, 32, 32, i => tiles[i]);

	// The owlet: one row of wing frames per tilt; each frame is the level bird rotated,
	// sampled on a 16 x 16 grid (a Tile can not be rotated by the plugin)
	sheet(scene, 'flutter-owlet', WING_FRAMES, TILTS.length, 16, 16, i => {
		const bird = owlet(i % WING_FRAMES), a = TILTS[Math.floor(i / WING_FRAMES)];
		const cos = Math.cos(a), sin = Math.sin(a);
		return (x, y) => {
			const dx = x + 0.5 - 8, dy = y + 0.5 - 8;
			// Rotate the sample point back into the level bird (y points down: + is nose down)
			return bird(8 + dx * cos + dy * sin, 8 - dx * sin + dy * cos);
		};
	});

	// A pillar cap: a ring wider than the pillar, seen from the front
	sheet(scene, 'flutter-cap', 1, 1, 40, 8, () => (x, y) => {
		if (y === 0 || y === 7) { return [52, 46, 76]; }
		if (x === 0 || x === 39) { return [52, 46, 76]; }
		if (y === 1 || y === 6) { return [240, 200, 110]; }
		return shade([176, 160, 210], 0.85 + (1 - x / 39) * 0.25 + hash(x, y, 19) * 0.06);
	});

	// A firefly to collect: a soft glowing dot, 2 frames of pulsing
	sheet(scene, 'flutter-firefly', 2, 1, 8, 8, i => (x, y) => {
		const r = Math.hypot(x - 3.5, y - 3.5);
		if (r < 1.4) { return [255, 255, 220]; }
		if (r < (i ? 3.6 : 2.6)) { return [190, 255, 140]; }
		return null;
	});

	// The dusk sky: a periodic panorama with a big low sun, bands of clouds and the first stars
	if (!scene.textures.exists('flutter-sky')) {
		const w = 512, h = 128;
		sheet(scene, 'flutter-sky', 1, 1, w, h, () => (x, y) => {
			const t = y / h, a = (x / w) * Math.PI * 2;
			// Distant blue mountains on the horizon (periodic, so the panorama wraps)
			const ridge = h * 0.74 - Math.abs(Math.sin(a * 2 + 0.6)) * 12 - Math.abs(Math.sin(a * 5)) * 5;
			if (y > ridge) { return mix([96, 80, 150], [70, 58, 120], (y - ridge) / 20); }
			// The sun, low and big, with a soft halo
			const sun = Math.hypot(x - 300, (y - 78) * 1.1);
			if (sun < 16) { return mix([255, 246, 200], [255, 200, 130], sun / 16); }
			// Cloud bands
			const cloud = Math.sin(x * 0.05 + Math.sin(x * 0.013) * 3) * 3 + hash(x >> 3, y >> 2, 20) * 2;
			if (Math.abs(y - 58 - cloud) < 2.5 + Math.sin(a * 3) * 2) { return [255, 168, 150]; }
			if (Math.abs(y - 30 - cloud * 0.6) < 1.5 + Math.sin(a * 4 + 1) * 1.5) { return [196, 120, 170]; }
			if (t < 0.3 && hash(x, y, 21) > 0.996) { return [255, 240, 255]; }
			// Gradient: deep violet at the top to peach at the horizon, warmer near the sun
			const warm = Math.max(0, 1 - sun / 140) * 0.3;
			return mix(mix([46, 34, 96], [255, 170, 140], Math.pow(t / 0.74, 1.6)), [255, 210, 150], warm);
		});
	}
}
