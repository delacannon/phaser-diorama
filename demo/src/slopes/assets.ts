import type * as Phaser from 'phaser';

/**
 * The textures of the slopes example ("Wisp Hills"), painted pixel by pixel on canvases
 * the first time the scene is created. All keys start with `slopes-`. The plugin uses
 * them like loaded textures: by key in an `AnimationSheet` or as the `tilesetName` of a
 * level layer.
 */

/** A color as [red, green, blue], each 0..255. */
type RGB = readonly [number, number, number];
/** Returns the color of the logical pixel (x, y) of a cell, or null for transparent. */
type Painter = (x: number, y: number) => RGB | null;

/** Canvas pixels per logical pixel: everything is drawn at half resolution. */
const ZOOM = 2;

/**
 * Tile numbers of the `slopes-tiles` tileset (1-based, as level data wants them). A
 * floor tile also textures the risers below it and the surface and the wedge shaped
 * sides of a ramp, so every tile is a whole material.
 */
export const STILE = { MEADOW: 1, HILL: 2, ROCK: 3, WATER: 4, LIFT: 5, SAND: 6, PLANK: 7 } as const;

/** Frame numbers on the `slopes-hero` sheet. */
export const HERO = { IDLE: [0, 1], RUN: [2, 3, 4, 5], JUMP: [6], FALL: [7], BALL: [8] } as const;

/**
 * Deterministic noise.
 *
 * @param x - Horizontal position, an integer.
 * @param y - Vertical position, an integer.
 * @param seed - Selects one of many independent patterns.
 *
 * @returns A pseudo random number, 0 <= n < 1.
 */
function noise(x: number, y: number, seed: number): number {
	let n = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(seed, 83492791)) | 0;
	n = Math.imul(n ^ (n >>> 15), 2246822519);
	return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

/**
 * Scales the brightness of a color.
 *
 * @param c - The color.
 * @param f - The factor; 1 keeps the color.
 *
 * @returns The new color (values above 255 are clamped by the canvas).
 */
function lit(c: RGB, f: number): RGB {
	return [c[0] * f, c[1] * f, c[2] * f];
}

/**
 * Creates a canvas texture that is a grid of equally sized cells and paints every cell.
 * Does nothing if the texture exists: scenes restart, textures stay.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 * @param key - Key of the new texture.
 * @param cols - Cells per row.
 * @param rows - Number of rows.
 * @param w - Width of a cell, in logical pixels.
 * @param h - Height of a cell, in logical pixels.
 * @param painter - Returns the Painter of cell `i` (counted row by row).
 */
function paint(
	scene: Phaser.Scene, key: string, cols: number, rows: number, w: number, h: number, painter: (i: number) => Painter
): void {
	if (scene.textures.exists(key)) { return; }
	const tex = scene.textures.createCanvas(key, cols * w * ZOOM, rows * h * ZOOM)!;
	const ctx = tex.getContext();
	for (let i = 0; i < cols * rows; i++) {
		const fn = painter(i);
		const ox = (i % cols) * w * ZOOM, oy = Math.floor(i / cols) * h * ZOOM;
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const c = fn(x, y);
				if (c) {
					ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
					ctx.fillRect(ox + x * ZOOM, oy + y * ZOOM, ZOOM, ZOOM);
				}
			}
		}
	}
	tex.refresh();
}

/**
 * Makes the Painter of a ground material: horizontal strata with a dark line every 8
 * pixels and a lighter rim at the top. The straight lines make it easy to see how the
 * plugin maps the texture onto ramps and their wedge shaped side faces.
 *
 * @param base - Main color.
 * @param line - Color of the strata lines.
 * @param speck - Color of the specks sprinkled over it.
 * @param seed - Noise seed, so every material has its own pattern.
 *
 * @returns The Painter of the 32x32 tile.
 */
function ground(base: RGB, line: RGB, speck: RGB, seed: number): Painter {
	return (x, y) => {
		if (y % 8 === 0) { return lit(line, x % 8 === (y >> 3) % 8 ? 1.5 : 1); }
		if (noise(x >> 1, y >> 1, seed) > 0.86) { return lit(speck, 0.85 + noise(x, y, seed + 1) * 0.3); }
		return lit(base, 0.82 + noise(x >> 2, y >> 3, seed + 2) * 0.2 + noise(x, y, seed + 3) * 0.12);
	};
}

/** Dark water with short ripples. */
const water: Painter = (x, y) => {
	const ripple = (y + ((x >> 2) % 4)) % 8 === 0 && noise(x >> 2, y, 20) > 0.45;
	return ripple ? [96, 150, 170] : lit([24, 60, 92], 0.8 + noise(x, y, 21) * 0.3);
};

/** A riveted metal plate with an arrow: the lift. */
const lift: Painter = (x, y) => {
	const edge = Math.min(x, y, 31 - x, 31 - y);
	if (edge < 2) { return edge ? [170, 180, 196] : [34, 38, 52]; }
	if (Math.abs(x - 15.5) < (y - 8) * 0.6 && y < 20) { return [255, 214, 90]; }
	return lit([84, 96, 128], 0.85 + noise(x, y, 22) * 0.2);
};

/** Wooden planks, for classic stairs and the drawbridge ramp next to the lift. */
const plank: Painter = (x, y) => {
	if (y % 8 === 0 || (x + (y >> 3) * 11) % 32 === 0) { return [70, 44, 30]; }
	return lit([176, 124, 72], 0.8 + noise(x >> 3, y >> 3, 23) * 0.25 + noise(x, y, 24) * 0.1);
};

/**
 * The hero: Pip, a round amber hill sprite with pointed ears and a leafy tail, facing
 * right (the entity mirrors it with `flipX`).
 *
 * @param f - Frame: 0-1 idle, 2-5 run, 6 jump, 7 fall, 8 curled up into a ball.
 *
 * @returns The Painter of the 16x16 frame; the feet touch the bottom edge.
 */
function pip(f: number): Painter {
	if (f === 8) {
		// The ball fills the frame and has a spiral stripe, so its spin is visible
		return (x, y) => {
			const dx = x - 7.5, dy = y - 7.5, d = Math.hypot(dx, dy);
			if (d > 7.6) { return null; }
			if (d > 6.4) { return [120, 60, 20]; }
			const arm = (Math.atan2(dy, dx) + d * 0.55 + Math.PI * 2) % Math.PI;
			return arm < 0.9 ? [255, 236, 170] : lit([240, 150, 50], 1.1 - d * 0.04);
		};
	}
	const run = f >= 2 && f <= 5, phase = f - 2;
	const bob = f === 1 || f === 3 || f === 5 ? 1 : 0;
	return (x, py) => {
		const y = py - bob + (f === 6 ? 1 : 0);
		// Ears
		if (y >= 1 && y <= 4 && (Math.abs(x - 5) <= (y - 1) / 2 || Math.abs(x - 10) <= (y - 1) / 2)) {
			return y === 1 ? [255, 240, 200] : [214, 120, 40];
		}
		// Body
		const d = Math.hypot((x - 7.5) / 5.4, (y - 8.5) / 4.6);
		if (d < 1) {
			if (x === 10 && (y === 7 || y === 8)) { return [30, 22, 30]; }
			if (x >= 12 && y === 9) { return [90, 40, 30]; }
			if (y > 9 && x > 5 && x < 11) { return [255, 230, 180]; }
			return lit([244, 156, 54], d > 0.8 ? 0.72 : y < 7 ? 1.12 : 1);
		}
		// Tail: a leaf that streams behind when moving
		const lift2 = f === 6 ? 2 : f === 7 ? -2 : run ? (phase % 2 ? 0 : -1) : 0;
		if (x <= 2 && Math.abs(y - (9 + lift2 + (x === 0 ? -1 : 0))) <= (x === 1 ? 1 : 0)) { return [96, 190, 96]; }
		// Feet
		if (py >= 13) {
			if (f === 6) { return py === 13 && (x === 6 || x === 9) ? [120, 60, 30] : null; }
			const stride = run ? [-2, 0, 2, 0][phase] : f === 7 ? -1 : 0;
			if (x === 6 + stride && (py < 15 || !run || phase !== 2)) { return [120, 60, 30]; }
			if (x === 9 - stride && (py < 15 || !run || phase !== 0)) { return [150, 80, 40]; }
		}
		return null;
	};
}

/**
 * Generates all textures of the slopes example. Safe to call from every `create()`.
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
export function createSlopesTextures(scene: Phaser.Scene): void {
	// The tileset: 64 pixel tiles, 4 per row; the tile number is the cell number + 1
	const tiles: Painter[] = [
		ground([92, 158, 74], [44, 92, 50], [200, 220, 110], 1),    // Meadow
		ground([70, 120, 110], [36, 70, 80], [110, 160, 140], 2),   // Hills behind
		ground([112, 116, 150], [58, 60, 92], [150, 156, 190], 3),  // Far rock
		water, lift,
		ground([214, 190, 128], [150, 124, 80], [240, 226, 170], 4), // Sand
		plank, water
	];
	paint(scene, 'slopes-tiles', 4, 2, 32, 32, i => tiles[i]);

	paint(scene, 'slopes-hero', 9, 1, 16, 16, pip);

	// A gem turning around its vertical axis
	paint(scene, 'slopes-gem', 4, 1, 8, 8, i => (x, y) => {
		const dx = Math.abs(x - 3.5) / [1, 0.7, 0.3, 0.7][i], dy = Math.abs(y - 3.5);
		if (dx + dy > 4) { return null; }
		return dx + dy > 2.8 ? [30, 120, 150] : x + y < 6 ? [230, 255, 255] : [90, 220, 240];
	});

	// A tile wide row of thorns
	paint(scene, 'slopes-spikes', 1, 1, 32, 8, () => (x, y) => {
		const d = Math.abs((x % 8) - 3.5);
		if (y < d * 2) { return null; }
		return y < d * 2 + 2 ? [255, 240, 240] : lit([170, 70, 90], d < 1.5 ? 1 : 0.7);
	});

	// The goal: a windmill on a pole, 2 frames
	paint(scene, 'slopes-goal', 2, 1, 16, 24, i => (x, y) => {
		const dx = x - 7.5, dy = y - 7.5;
		if (Math.hypot(dx, dy) < 1.6) { return [255, 250, 200]; }
		const blade = i ? Math.abs(Math.abs(dx) - Math.abs(dy)) < 1.1 : Math.min(Math.abs(dx), Math.abs(dy)) < 0.8;
		if (blade && Math.hypot(dx, dy) < 7.5) { return (dx > 0) === (dy > 0) ? [255, 120, 150] : [255, 214, 90]; }
		return x >= 7 && x <= 8 && y > 8 ? [200, 204, 220] : null;
	});

	// A checkpoint lantern: dark (frame 0) and lit (frame 1)
	paint(scene, 'slopes-lantern', 2, 1, 8, 16, i => (x, y) => {
		if (y >= 7) { return x >= 3 && x <= 4 ? [110, 84, 60] : y === 15 && x >= 1 && x <= 6 ? [80, 60, 44] : null; }
		if (Math.hypot(x - 3.5, y - 3.5) > 3.6) { return null; }
		if (Math.hypot(x - 3.5, y - 3.5) > 2.6) { return [60, 50, 70]; }
		return i ? [255, 236, 140] : [70, 80, 110];
	});

	// A spring: relaxed (frame 0) and squeezed (frame 1)
	paint(scene, 'slopes-spring', 2, 1, 16, 8, i => (x, y) => {
		const top = i ? 4 : 0;
		if (y >= top && y <= top + 1) { return x > 0 && x < 15 ? [255, 110, 90] : null; }
		if (y > top + 1 && x >= 4 && x <= 11) { return (x + y * (i ? 2 : 1)) % 4 < 2 ? [210, 214, 230] : [120, 124, 150]; }
		return null;
	});

	// A crate
	paint(scene, 'slopes-crate', 1, 1, 12, 12, () => (x, y) => {
		const edge = Math.min(x, y, 11 - x, 11 - y);
		if (edge === 0) { return [74, 46, 30]; }
		if (x === y || x === 11 - y) { return [110, 70, 40]; }
		return lit([196, 142, 78], 0.85 + noise(x, y >> 1, 30) * 0.25);
	});

	// The boulder; the notch and the speckles show that it turns
	paint(scene, 'slopes-boulder', 1, 1, 14, 14, () => (x, y) => {
		const d = Math.hypot(x - 6.5, y - 6.5);
		if (d > 6.9) { return null; }
		if (d > 5.8 || (x > 8 && Math.abs(y - 4) < 1)) { return [50, 48, 66]; }
		return lit([134, 130, 156], 0.75 + noise(x >> 1, y >> 1, 31) * 0.4 - (y - 6.5) * 0.02);
	});

	// The mossback: a mossy beetle, 2 frames of walking
	paint(scene, 'slopes-mossback', 2, 1, 16, 10, i => (x, y) => {
		const d = Math.hypot((x - 7.5) / 7, (y - 7) / 5.5);
		if (y < 8 && d < 1) {
			if (x === 12 && y === 5) { return [255, 240, 120]; }
			return noise(x >> 1, y >> 1, 32) > 0.55 ? [70, 140, 70] : lit([120, 80, 110], d > 0.8 ? 0.7 : 1);
		}
		return y >= 8 && (x + i * 2) % 4 === 1 && x > 1 && x < 14 ? [60, 40, 50] : null;
	});
}
