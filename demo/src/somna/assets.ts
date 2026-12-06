import type * as Phaser from 'phaser';

/**
 * The textures of "Somnambula", generated on canvases the first time the scene is
 * created. All keys are prefixed with `somna-`. Cool colors only: indigo, violet,
 * teal, cyan and a little pink.
 */

/** A color as [red, green, blue], each 0..255. */
type RGB = readonly [number, number, number];
/** Returns the color of the logical pixel (x, y), or null for a transparent pixel. */
type PixelFn = (x: number, y: number) => RGB | null;

/** Real pixels per logical pixel: the art is drawn at half resolution for a chunky look. */
const PX = 2;

/**
 * Tile numbers of the `somna-tiles` tileset (1-based, as used in level data). The tile of
 * a raised floor also textures its sides, so these are whole "materials".
 */
export const STILE = {
	VELVET: 1, GLASS: 2, CLOUD: 3, GHOST: 4,
	SEA: 5, BLINK: 6, SHY: 7, STAIR: 8,
	DEEP: 9, SCENE: 10, DAWN: 11, VOID: 12
} as const;

/** Number of frames per facing direction on the `somna-hero` sheet (right, then left). */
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
 * Mixes two colors.
 *
 * @param a - The first color.
 * @param b - The second color.
 * @param t - 0 returns `a`, 1 returns `b`.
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

/**
 * Mirrors a pixel function horizontally.
 *
 * @param fn - The pixel function.
 * @param w - Width of the cell, in logical pixels.
 *
 * @returns The mirrored pixel function.
 */
function flip(fn: PixelFn, w: number): PixelFn {
	return (x, y) => fn(w - 1 - x, y);
}

// ---------------------------------------------------------------------------------------
// Tiles (32 x 32 logical pixels each)
// ---------------------------------------------------------------------------------------

/** Deep violet velvet with tiny stars caught in it: the usual dream ground. */
const velvet: PixelFn = (x, y) => {
	if (y < 2) { return y ? [150, 120, 255] : [210, 190, 255]; }
	if (hash(x, y, 1) > 0.985) { return [190, 240, 255]; }
	const fold = Math.sin(x * 0.35 + Math.sin(y * 0.2) * 2) * 0.12;
	return shade([70, 44, 140], 0.85 + fold + hash(x >> 1, y >> 1, 2) * 0.15);
};

/** Glowing teal glass in a checker pattern. */
const glass: PixelFn = (x, y) => {
	if (y < 2) { return [170, 255, 250]; }
	const c = ((x >> 3) + (y >> 3)) % 2;
	const glint = (x - y + 64) % 16 === 0 ? 1.4 : 1;
	return shade(c ? [36, 150, 170] : [24, 96, 130], glint * (0.9 + hash(x, y, 3) * 0.1));
};

/** Soft lavender clouds. */
const cloud: PixelFn = (x, y) => {
	const puff = Math.sin(x * 0.4) * 2 + Math.sin(x * 0.17 + 1) * 3;
	const t = Math.min(1, Math.max(0, (y - 2 - puff) / 26));
	return mix([240, 236, 255], [140, 130, 210], t + hash(x, y, 4) * 0.05);
};

/** The ghost of a blink platform: dark, with a dotted outline. */
const ghost: PixelFn = (x, y) => {
	const edge = x === 0 || y === 0 || x === 31 || y === 31;
	if (edge && (x + y) % 4 < 2) { return [120, 80, 200]; }
	return shade([16, 12, 40], 0.9 + hash(x, y, 5) * 0.2);
};

/** Dark teal water with ripples. */
const sea: PixelFn = (x, y) => {
	const ripple = (y + ((x >> 2) % 3)) % 7 === 0 && hash(x >> 2, y, 6) > 0.35;
	if (y < 2) { return [140, 255, 230]; }
	return ripple ? [90, 220, 210] : shade([14, 80, 100], 0.8 + hash(x, y, 7) * 0.3);
};

/** Magenta blink platform with an eye on it. */
const blink: PixelFn = (x, y) => {
	if (y < 2) { return [255, 190, 250]; }
	const ex = (x - 15.5) / 9, ey = (y - 15.5) / 5;
	if (ex * ex + ey * ey < 1) {
		const d = Math.hypot(x - 15.5, y - 15.5);
		return d < 2.5 ? [20, 10, 40] : d < 4.5 ? [90, 230, 255] : [250, 240, 255];
	}
	return shade([170, 50, 190], 0.8 + hash(x >> 1, y >> 1, 8) * 0.3);
};

/** A blushing pink floor with little shy lines. */
const shy: PixelFn = (x, y) => {
	if (y < 2) { return [255, 220, 240]; }
	const blush = (y % 8 === 4) && (x % 8 > 1 && x % 8 < 6);
	return blush ? [255, 120, 170] : shade([200, 120, 190], 0.85 + hash(x, y, 9) * 0.2);
};

/** Indigo stone with a gold edge, for the stairs that never end. */
const stair: PixelFn = (x, y) => {
	if (y < 2) { return [255, 220, 140]; }
	if (y % 8 === 0) { return [30, 26, 80]; }
	return shade([60, 60, 160], 0.8 + hash(x >> 2, y >> 3, 10) * 0.3);
};

/** The dark foreground the camera looks across. */
const deep: PixelFn = (x, y) => {
	if (hash(x, y, 11) > 0.992) { return [150, 200, 255]; }
	return shade([10, 14, 40], 0.85 + hash(x >> 2, y >> 2, 12) * 0.3);
};

/** Blue grey blocks for the scenery behind the play row. */
const backdrop: PixelFn = (x, y) => {
	const row = y >> 3, bx = (x + (row % 2 ? 6 : 0)) % 12;
	if (y % 8 === 0 || bx === 0) { return [24, 28, 70]; }
	return shade([60, 70, 140], 0.75 + hash((x + (row % 2 ? 6 : 0)) / 12 | 0, row, 13) * 0.3 + hash(x, y, 14) * 0.08);
};

/** Pale dawn stone for the last room. */
const dawn: PixelFn = (x, y) => {
	if (y < 2) { return [255, 240, 255]; }
	return mix([200, 190, 255], [150, 200, 240], (y / 32) * 0.7 + hash(x, y, 15) * 0.15);
};

/** Pure darkness with sparse stars. */
const voidTile: PixelFn = (x, y) => (hash(x, y, 16) > 0.99 ? [200, 220, 255] : [6, 6, 18]);

// ---------------------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------------------

/**
 * The hero: a sleepwalker in striped pajamas with a long drooping nightcap, eyes closed,
 * arms stretched out in front. Faces right.
 *
 * @param f - The frame: 0-1 idle, 2-5 walk cycle, 6 jumping (rising), 7 falling.
 *
 * @returns The pixel function of the 16x16 frame; the feet touch the bottom edge.
 */
function hero(f: number): PixelFn {
	const run = f >= 2 && f <= 5, phase = f - 2;
	const bob = f === 1 || f === 3 || f === 5 ? 1 : 0;
	// The tip of the cap flops behind: higher while rising, lower while falling
	const tip = f === 6 ? -1 : f === 7 ? 1 : run ? phase % 2 : 0;
	return (x, py) => {
		const y = py - bob;
		// Pom-pom at the end of the cap
		if (Math.hypot(x - 1.5, y - (6 + tip)) < 1.3) { return [255, 250, 255]; }
		// The cap: a cone from the head drooping back to the pom-pom
		if (y >= 1 && y <= 6 && x >= 2 && x <= 10) {
			const top = 1 + Math.max(0, (6 - x) * 0.6) + (x < 6 ? tip * (6 - x) / 5 : 0);
			const bottom = 4 + Math.max(0, (6 - x) * 0.45) + (x < 6 ? tip * (6 - x) / 5 : 0);
			if (y >= top && y <= bottom) { return (x + Math.floor(y)) % 3 ? [110, 220, 255] : [190, 160, 255]; }
		}
		// Face, eyes closed (a little dark line), a hint of blush
		if (x >= 6 && x <= 11 && y >= 4 && y <= 8) {
			if (y === 6 && x >= 9 && x <= 10) { return [40, 30, 70]; }
			if (y === 7 && x === 8) { return [255, 160, 200]; }
			return [250, 226, 240];
		}
		// Arms stretched forward, sleepwalker style
		if (y === 9 && x >= 10 && x <= 14) { return x >= 13 ? [250, 226, 240] : [180, 170, 255]; }
		// Pajamas with stripes
		if (y >= 8 && y <= 12 && x >= 5 && x <= 10) { return x % 2 ? [200, 190, 255] : [140, 120, 240]; }
		// Legs
		if (py >= 13) {
			const stride = run ? [-2, 0, 2, 0][phase] : f === 7 ? -1 : 0;
			const back = x === 6 + stride, front = x === 9 - stride;
			if (f === 6) { return py === 13 && x >= 6 && x <= 9 ? [140, 120, 240] : null; }
			if (back && (py < 15 || !run || phase !== 2)) { return py === 15 ? [250, 226, 240] : [120, 100, 220]; }
			if (front && (py < 15 || !run || phase !== 0)) { return py === 15 ? [250, 226, 240] : [150, 130, 240]; }
		}
		return null;
	};
}

/**
 * The lampfish, a floating fish that talks too much. Faces left; its lure glows.
 *
 * @param f - The frame: 0 or 1, the tail flaps.
 *
 * @returns The pixel function of the 24x16 frame.
 */
function lampfish(f: number): PixelFn {
	return (x, y) => {
		// Lure ball on a curved stalk
		if (Math.hypot(x - 2.5, y - 2.5) < 1.8) { return [255, 250, 190]; }
		if ((y === 1 && x >= 4 && x <= 7) || (y === 2 && x >= 8 && x <= 9) || (x === 10 && y >= 3 && y <= 4)) {
			return [100, 200, 220];
		}
		// Tail fan, flapping
		const ty = 9 + (f ? 1 : -1);
		if (x >= 19 && x <= 23 && Math.abs(y - ty) <= (x - 18) * 0.9) { return shade([60, 190, 210], 0.8 + (x % 2) * 0.2); }
		// Body
		const ex = (x - 12) / 8, ey = (y - 9) / 5.2;
		if (ex * ex + ey * ey < 1) {
			// Eye
			const eye = Math.hypot(x - 8, y - 7);
			if (eye < 1.2) { return [10, 10, 30]; }
			if (eye < 2.4) { return [250, 250, 255]; }
			// Teeth along the mouth
			if (y === 11 && x >= 5 && x <= 10) { return x % 2 ? [255, 255, 255] : [30, 20, 50]; }
			// Pale belly, speckled back
			if (y > 10) { return [190, 240, 255]; }
			if (hash(x, y, 20) > 0.85) { return [130, 240, 255]; }
			return shade([50, 150, 190], 0.8 + (10 - y) * 0.04);
		}
		return null;
	};
}

/**
 * The door man: a door with eyes and thin legs, who claims to be the exit.
 *
 * @param f - The frame: 0 idle, 1-2 walking.
 *
 * @returns The pixel function of the 16x24 frame.
 */
function doorman(f: number): PixelFn {
	return (x, y) => {
		if (x >= 3 && x <= 12 && y <= 18) {
			if (x === 3 || x === 12 || y === 0 || y === 18) { return [40, 30, 110]; }
			// Eyes on the upper panel
			if (y === 5 && (x === 6 || x === 9)) { return [255, 255, 255]; }
			if (y === 6 && (x === 6 || x === 9)) { return [20, 20, 40]; }
			// Knob
			if (x === 10 && y === 11) { return [255, 220, 120]; }
			// Panels
			if ((y === 3 || y === 8 || y === 10 || y === 16) && x > 4 && x < 11) { return [60, 50, 170]; }
			if ((x === 5 || x === 10) && ((y > 3 && y < 8) || (y > 10 && y < 16))) { return [60, 50, 170]; }
			return [100, 84, 230];
		}
		if (y >= 19) {
			const s = f === 1 ? 1 : f === 2 ? -1 : 0;
			if (x === 5 + s || x === 10 - s) { return y === 23 ? [255, 255, 255] : [30, 26, 60]; }
		}
		return null;
	};
}

/**
 * A pale moth. Used both as a hazard and, bigger, as a talking choir.
 *
 * @param f - The frame: 0 wings spread, 1 halfway, 2 closed.
 *
 * @returns The pixel function of the 16x16 frame.
 */
function moth(f: number): PixelFn {
	const span = [7, 5, 2][f];
	return (x, y) => {
		const dx = Math.abs(x - 7.5);
		// Antennae
		if (y <= 2 && Math.abs(dx - (3 - y)) < 0.6) { return [220, 210, 255]; }
		// Body
		if (dx < 1 && y >= 3 && y <= 12) { return [60, 40, 90]; }
		// Wings
		if (dx < span + 1 && y >= 3 && y <= 12 - dx * 0.5 && dx >= 1) {
			if (Math.hypot(dx - span * 0.6, y - 6) < 1.4) { return [80, 230, 255]; }
			return shade([226, 214, 255], 0.8 + (y < 8 ? 0.2 : 0));
		}
		return null;
	};
}

/**
 * A jellyfish that drifts in the air.
 *
 * @param f - The frame: 0 or 1, the tentacles wave.
 *
 * @returns The pixel function of the 16x16 frame.
 */
function jelly(f: number): PixelFn {
	return (x, y) => {
		const dx = x - 7.5;
		// The bell
		if (y <= 8 && dx * dx / 42 + (y - 8) * (y - 8) / 50 < 1) {
			return y > 6 ? [255, 170, 240] : shade([110, 240, 255], 0.8 + (8 - y) * 0.03);
		}
		// Tentacles
		if (y > 8) {
			for (const t of [-4, -1, 2, 5]) {
				if (Math.round(7.5 + t + Math.sin(y * 0.9 + f * 2 + t) * 0.8) === x) { return [200, 140, 255]; }
			}
		}
		return null;
	};
}

/**
 * A cloud with a sleepy face.
 *
 * @param f - The frame: 0 eyes half open, 1 eyes closed.
 *
 * @returns The pixel function of the 24x16 frame.
 */
function cloudFace(f: number): PixelFn {
	return (x, y) => {
		const inside = Math.hypot(x - 7, y - 9) < 5.5 || Math.hypot(x - 13, y - 7) < 6.5 || Math.hypot(x - 18, y - 10) < 4.8;
		if (!inside) { return null; }
		// Eyes
		if ((x === 10 || x === 15) && (y === 8 || (f === 0 && y === 7))) { return f ? [90, 80, 150] : [40, 40, 90]; }
		// Mouth
		if (y === 11 && x >= 12 && x <= 13) { return [120, 100, 180]; }
		return mix([250, 248, 255], [170, 160, 230], Math.max(0, (y - 5) / 11));
	};
}

// ---------------------------------------------------------------------------------------
// Props and scenery
// ---------------------------------------------------------------------------------------

/**
 * A giant almond eye for the sky.
 *
 * @param f - The frame: 0 open, 1 half closed, 2 closed.
 *
 * @returns The pixel function of the 32x16 frame.
 */
function eye(f: number): PixelFn {
	const open = [1, 0.45, 0.06][f];
	return (x, y) => {
		const dx = (x - 15.5) / 15, dy = (y - 7.5) / 7;
		const lid = 1 - dx * dx;
		if (Math.abs(dy) > lid) {
			// Lashes along the upper edge
			if (dy < 0 && Math.abs(dy + lid) < 0.25 && x % 3 === 0 && f < 2) { return [30, 20, 70]; }
			return null;
		}
		if (Math.abs(dy) > lid * open - 0.08) {
			// The lid
			return Math.abs(Math.abs(dy) - lid * open) < 0.15 ? [40, 20, 80] : [120, 90, 200];
		}
		const d = Math.hypot(x - 15.5, (y - 7.5) * 1.2);
		if (d < 2) { return [10, 6, 30]; }
		if (d < 3) { return [255, 255, 255]; }
		if (d < 5.5) { return shade([140, 90, 255], 0.8 + hash(x, y, 30) * 0.4); }
		return [240, 236, 255];
	};
}

/** A pale hand reaching up out of the ground. 16x32. */
const hand: PixelFn = (x, y) => {
	const fingers = [[3, 6], [6, 2], [9, 1], [12, 4]];
	for (const [fx, top] of fingers) {
		if (x >= fx && x <= fx + 1 && y >= top && y <= 14) { return y === top ? [250, 240, 255] : [200, 210, 255]; }
	}
	// Thumb
	if (y >= 12 && y <= 15 && x >= 1 && x <= 2) { return [180, 190, 250]; }
	// Palm and wrist
	if (y >= 13 && y <= 20 && x >= 3 && x <= 13) { return shade([190, 200, 255], 0.85 + (x / 40)); }
	if (y > 20 && x >= 5 && x <= 11) { return shade([150, 160, 240], 0.8 + hash(x, y, 31) * 0.2); }
	return null;
};

/** A crescent moon with a rope ladder hanging from it. 32x32. */
const moon: PixelFn = (x, y) => {
	const d1 = Math.hypot(x - 14, y - 12), d2 = Math.hypot(x - 19, y - 9);
	if (d1 < 11 && d2 > 9) { return mix([255, 250, 220], [200, 190, 255], (y / 24) + hash(x, y, 32) * 0.1); }
	// The ladder: two ropes and rungs
	if (y > 20 && (x === 9 || x === 13)) { return [180, 170, 230]; }
	if (y > 21 && y % 3 === 0 && x > 9 && x < 13) { return [220, 200, 255]; }
	return null;
};

/** A clock without hands; it has an eye instead. 16x16. */
const clock: PixelFn = (x, y) => {
	const d = Math.hypot(x - 7.5, y - 7.5);
	if (d > 7.5) { return null; }
	if (d > 6.5) { return [120, 220, 255]; }
	const a = Math.atan2(y - 7.5, x - 7.5);
	if (d > 5 && Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) > 0.42) { return [60, 50, 120]; }
	if (d < 1.2) { return [20, 10, 50]; }
	if (d < 2.4) { return [150, 100, 255]; }
	return [230, 236, 255];
};

/**
 * A dream shard, a crystal tear turning around its axis.
 *
 * @param f - The frame of the turn, 0..3.
 *
 * @returns The pixel function of the 8x8 frame.
 */
function shard(f: number): PixelFn {
	const w = [1, 0.65, 0.25, 0.65][f];
	return (x, y) => {
		const dx = Math.abs(x - 3.5) / w;
		const max = y < 4 ? y * 0.9 : 4 - (y - 4) * 0.5;
		if (dx > max + 0.2) { return null; }
		if (x < 4 && y < 4) { return [255, 255, 255]; }
		return y > 4 ? [255, 140, 220] : [130, 240, 255];
	};
}

/** The bed of the first and last room, seen from the side. 32x16. */
const bed: PixelFn = (x, y) => {
	// Headboard on the left, footboard on the right
	if (x <= 2 && y >= 2) { return [110, 90, 220]; }
	if (x >= 29 && y >= 7) { return [110, 90, 220]; }
	// Legs
	if (y >= 14 && (x === 4 || x === 27)) { return [70, 60, 160]; }
	// Pillow
	if (y >= 6 && y <= 8 && x >= 3 && x <= 8) { return [250, 250, 255]; }
	// Blanket with stars
	if (y >= 8 && y <= 12 && x >= 3 && x <= 28) {
		if (y === 8 && x < 9) { return [250, 250, 255]; }
		return hash(x, y, 33) > 0.85 ? [255, 240, 160] : shade([60, 120, 220], 0.85 + (y === 8 ? 0.3 : 0));
	}
	if (y === 13 && x >= 3 && x <= 28) { return [80, 70, 180]; }
	return null;
};

/**
 * The exit: a door frame that glows, with a starry night inside.
 *
 * @param f - The frame: 0 or 1, the glow pulses.
 *
 * @returns The pixel function of the 16x24 frame.
 */
function exitDoor(f: number): PixelFn {
	return (x, y) => {
		const arch = y < 6 ? Math.hypot(x - 7.5, y - 6) <= 6.5 : x >= 1 && x <= 14;
		if (!arch) { return null; }
		const inner = y < 6 ? Math.hypot(x - 7.5, y - 6) <= 5 : x >= 3 && x <= 12;
		if (!inner) { return f ? [160, 255, 255] : [100, 220, 255]; }
		if (hash(x, y, 34 + f) > 0.92) { return [255, 255, 255]; }
		return mix([8, 10, 40], [60, 30, 120], y / 24);
	};
}

/** A small sign post. 16x16. */
const sign: PixelFn = (x, y) => {
	if (x >= 7 && x <= 8 && y >= 8) { return [90, 80, 170]; }
	if (y >= 1 && y <= 8 && x >= 1 && x <= 14) {
		if (y === 1 || y === 8 || x === 1 || x === 14) { return [60, 50, 140]; }
		// Scribbles that might be writing
		if ((y === 3 || y === 6) && x > 2 && x < 13 && hash(x, y, 35) > 0.3) { return [40, 30, 90]; }
		return [210, 220, 255];
	}
	return null;
};

/** A tile wide row of crystal thorns. 32x8. */
const thorns: PixelFn = (x, y) => {
	const d = Math.abs((x % 8) - 3.5);
	if (y < d * 2) { return null; }
	return y < d * 2 + 2 ? [230, 255, 255] : shade([80, 200, 240], d < 1.5 ? 1 : 0.7);
};

/**
 * Draws the sky panorama: a night gradient from indigo to teal, stars, aurora ribbons
 * and a huge ringed planet. 1024 x 256 pixels; it is tinted per room through `sky.color`.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
function createSky(scene: Phaser.Scene): void {
	if (scene.textures.exists('somna-sky')) { return; }
	const w = 1024, h = 256;
	const tex = scene.textures.createCanvas('somna-sky', w, h)!;
	const ctx = tex.getContext();
	const g = ctx.createLinearGradient(0, 0, 0, h);
	g.addColorStop(0, '#05041a');
	g.addColorStop(0.45, '#1c1450');
	g.addColorStop(0.62, '#3a2c8a');
	g.addColorStop(0.75, '#2a8aa8');
	g.addColorStop(1, '#0a1a3a');
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, w, h);

	// Stars
	for (let i = 0; i < 500; i++) {
		const x = hash(i, 1, 40) * w, y = hash(i, 2, 40) * h * 0.65;
		const b = 120 + hash(i, 3, 40) * 135;
		ctx.fillStyle = `rgb(${b * 0.8 | 0},${b * 0.9 | 0},${b | 0})`;
		ctx.fillRect(x | 0, y | 0, hash(i, 4, 40) > 0.9 ? 2 : 1, 1);
	}

	// Aurora ribbons
	ctx.globalCompositeOperation = 'lighter';
	for (let r = 0; r < 3; r++) {
		for (let x = 0; x < w; x += 2) {
			const y = 70 + r * 22 + Math.sin(x * 0.012 + r * 2) * 18 + Math.sin(x * 0.031 + r) * 7;
			const a = 0.05 + 0.05 * Math.sin(x * 0.02 + r * 3);
			const grad = ctx.createLinearGradient(0, y - 30, 0, y + 6);
			grad.addColorStop(0, 'rgba(0,0,0,0)');
			grad.addColorStop(1, r === 1 ? `rgba(255,120,230,${a})` : `rgba(80,255,220,${a})`);
			ctx.fillStyle = grad;
			ctx.fillRect(x, y - 30, 2, 36);
		}
	}
	ctx.globalCompositeOperation = 'source-over';

	// A huge ringed planet, half sunk below the horizon, and a small moon
	const planet = (cx: number) => {
		const pg = ctx.createRadialGradient(cx - 30, 120, 10, cx, 150, 90);
		pg.addColorStop(0, '#b8a8ff');
		pg.addColorStop(0.6, '#5a48c8');
		pg.addColorStop(1, '#20185a');
		ctx.fillStyle = pg;
		ctx.beginPath();
		ctx.arc(cx, 150, 80, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = 'rgba(160,255,255,0.7)';
		ctx.lineWidth = 3;
		ctx.beginPath();
		ctx.ellipse(cx, 150, 140, 22, -0.18, 0, Math.PI * 2);
		ctx.stroke();
	};
	planet(300);
	ctx.fillStyle = '#ffe8f8';
	ctx.beginPath();
	ctx.arc(760, 60, 12, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = '#1c1450';
	ctx.beginPath();
	ctx.arc(766, 56, 11, 0, Math.PI * 2);
	ctx.fill();
	tex.refresh();
}

/**
 * Generates all textures of the game. Safe to call on every `create()`: textures that
 * exist already are kept.
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
export function createSomnaTextures(scene: Phaser.Scene): void {
	// The tileset: 64 px tiles, 4 per row; the tile number is the cell number + 1
	const tiles = [velvet, glass, cloud, ghost, sea, blink, shy, stair, deep, backdrop, dawn, voidTile];
	sheet(scene, 'somna-tiles', 4, 3, 32, 32, i => tiles[i]);

	// The hero: 8 frames facing right, then the same 8 mirrored (a Tile can not be flipped)
	sheet(scene, 'somna-hero', HERO_FRAMES * 2, 1, 16, 16, i => {
		const pixel = hero(i % HERO_FRAMES);
		return i < HERO_FRAMES ? pixel : flip(pixel, 16);
	});

	sheet(scene, 'somna-lampfish', 2, 1, 24, 16, lampfish);
	sheet(scene, 'somna-doorman', 3, 1, 16, 24, doorman);
	sheet(scene, 'somna-moth', 3, 1, 16, 16, moth);
	sheet(scene, 'somna-jelly', 2, 1, 16, 16, jelly);
	sheet(scene, 'somna-cloud', 2, 1, 24, 16, cloudFace);
	sheet(scene, 'somna-eye', 3, 1, 32, 16, eye);
	sheet(scene, 'somna-hand', 1, 1, 16, 32, () => hand);
	sheet(scene, 'somna-moon', 1, 1, 32, 32, () => moon);
	sheet(scene, 'somna-clock', 1, 1, 16, 16, () => clock);
	sheet(scene, 'somna-shard', 4, 1, 8, 8, shard);
	sheet(scene, 'somna-bed', 1, 1, 32, 16, () => bed);
	sheet(scene, 'somna-exit', 2, 1, 16, 24, exitDoor);
	sheet(scene, 'somna-sign', 1, 1, 16, 16, () => sign);
	sheet(scene, 'somna-thorns', 1, 1, 32, 8, () => thorns);
	// The same thorns hanging from a ceiling
	sheet(scene, 'somna-thorns-down', 1, 1, 32, 8, () => (x, y) => thorns(x, 7 - y));
	createSky(scene);
}
