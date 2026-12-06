import type * as Phaser from 'phaser';

/**
 * The textures of "Wisp Leap", generated on canvases the first time the scene is
 * created. All keys are prefixed with `leap-`.
 */

/** A color as [red, green, blue], each 0..255. */
type RGB = readonly [number, number, number];
/** Returns the color of the logical pixel (x, y), or null for a transparent pixel. */
type PixelFn = (x: number, y: number) => RGB | null;

/** Real pixels per logical pixel: the art is drawn at half resolution for a chunky look. */
const PX = 2;

/**
 * Tile numbers of the `leap-tiles` tileset (1-based, as used in level data). The tile of
 * a raised floor also textures its sides, so a building tile is roof and facade at once.
 * NEON_DIM is only used by the flicker animation of NEON.
 */
export const LTILE = {
	BRICK: 1, CONCRETE: 2, GLASS: 3, METAL: 4, NEON: 5, NEON_DIM: 6, CRACKED: 7, STREET: 8,
	MID: 9, MID_GLASS: 10, FAR: 11, ALLEY: 12
} as const;

/** The materials a building of the play row can have (a collapsing one is always CRACKED). */
export const BUILDING_TILES = [LTILE.BRICK, LTILE.CONCRETE, LTILE.GLASS, LTILE.METAL, LTILE.NEON] as const;

/** Frames of the courier on its sheet: run cycle, then jump and fall. */
export const RUN_FRAMES = 6;
export const JUMP_FRAME = 6;
export const FALL_FRAME = 7;

/** Cells of the `leap-decor` sheet: street lamps and rooftop clutter. */
export const DECOR = {
	LAMP: 0, TOWER: 1, ANTENNA: 2, ANTENNA_OFF: 3, AC: 4, BOARD: 5, BOARD_DIM: 6, DISH: 7
} as const;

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
// Tiles (32 x 32 logical pixels, 64 x 64 real: one level tile, 64 world units, two
// storeys of 16 pixels)

const WARM: RGB[] = [[255, 196, 110], [255, 168, 84], [255, 226, 150]];
const NEON: RGB[] = [[90, 236, 255], [255, 96, 200], [255, 216, 120]];

/**
 * A lit or dark window pane, with a little gradient so it reads as glass.
 *
 * @param lit - Whether the window is lit.
 * @param glow - The light color.
 * @param dark - The color of an unlit pane.
 * @param y - Pixel row inside the pane, 0 at its top.
 *
 * @returns The color.
 */
function pane(lit: boolean, glow: RGB, dark: RGB, y: number): RGB {
	return lit ? shade(glow, 1.1 - y * 0.06) : shade(dark, 1 + (y === 0 ? 0.35 : 0));
}

/** Warm brick with tall sash windows, lintels and a cornice. */
const brick: PixelFn = (x, y) => {
	const fy = y % 16, wx = x % 8;
	if (fy === 0 || fy === 1) { return fy ? [118, 64, 58] : [154, 92, 78]; } // Cornice
	if (wx >= 2 && wx <= 5 && fy >= 4 && fy <= 12) {
		if (fy === 4) { return [170, 150, 140]; } // Lintel
		const lit = hash(x >> 3, y >> 4, 31) < 0.4;
		return pane(lit, WARM[Math.floor(hash(x >> 3, y >> 4, 32) * 3)], [34, 26, 44], fy - 5);
	}
	// Brick bond
	const row = fy >> 1, bx = (x + (row % 2) * 2) % 4;
	if (fy % 2 === 0 || bx === 0) { return [74, 40, 44]; }
	return shade([128, 62, 56], 0.85 + hash((x + (row % 2) * 2) >> 2, y >> 1, 33) * 0.25);
};

/** Grey concrete with wide ribbon windows and a dark band under each. */
const concrete: PixelFn = (x, y) => {
	const fy = y % 16;
	if (fy >= 5 && fy <= 10) {
		if (x % 16 === 0) { return [70, 74, 86]; } // Mullion
		const lit = hash(x >> 4, y >> 4, 41) < 0.45;
		return pane(lit, lit && hash(x >> 4, y >> 4, 42) > 0.6 ? [200, 230, 255] : WARM[0], [30, 36, 52], fy - 5);
	}
	if (fy === 11) { return [52, 56, 70]; }
	return shade([118, 122, 136], 0.86 + hash(x >> 2, y, 43) * 0.12 - (fy < 3 ? 0.08 : 0));
};

/** A glass curtain wall: tinted panels, some lit offices, thin bright mullions. */
const glass: PixelFn = (x, y) => {
	if (x % 8 === 0 || y % 8 === 0) { return [56, 92, 118]; }
	const lit = hash(x >> 3, y >> 3, 51) < 0.18;
	if (lit) { return shade([110, 200, 214], 0.95 + (y % 8) * -0.04); }
	// A reflection: a diagonal sheen across the panels
	const sheen = ((x + y) % 24) < 3 ? 1.35 : 1;
	return shade([22, 44, 70], (0.9 + hash(x, y, 52) * 0.1) * sheen);
};

/** Corrugated metal with rust streaks and small, few windows: warehouses and workshops. */
const metal: PixelFn = (x, y) => {
	const fy = y % 16;
	if (fy >= 6 && fy <= 9 && x % 16 >= 6 && x % 16 <= 9) {
		return pane(hash(x >> 4, y >> 4, 61) < 0.5, [255, 150, 70], [26, 30, 40], fy - 6);
	}
	const rust = hash(x, y >> 3, 62) > 0.8;
	const rib = x % 3 === 0 ? 0.72 : x % 3 === 1 ? 1.1 : 0.95;
	return shade(mix([70, 96, 104], [120, 72, 50], rust ? 0.6 : 0), rib * (0.9 + hash(x, y, 63) * 0.08));
};

/**
 * Dark brick with a neon strip along every storey; `on` false is the dim frame of the
 * flicker animation.
 *
 * @param on - Whether the neon is lit.
 *
 * @returns The pixel function of the tile.
 */
function neonFacade(on: boolean): PixelFn {
	return (x, y) => {
		const fy = y % 16;
		if (fy === 2) { return on ? [255, 90, 210] : [110, 50, 100]; }
		if (fy === 1 || fy === 3) { return on ? [140, 50, 120] : [56, 30, 56]; }
		if (fy >= 6 && fy <= 12 && x % 10 >= 2 && x % 10 <= 7) {
			const w = Math.floor(x / 10);
			return pane(hash(w, y >> 4, 71) < 0.5, NEON[Math.floor(hash(w, y >> 4, 72) * 3)], [24, 20, 36], fy - 6);
		}
		return shade([48, 40, 64], 0.88 + hash(x >> 1, y >> 1, 73) * 0.15);
	};
}

/** A building about to come down: cracked concrete with warning stripes. */
const cracked: PixelFn = (x, y) => {
	const crack = Math.abs(((x * 2 + hash(x >> 2, y >> 2, 80) * 12) | 0) % 13 - y % 13) < 1;
	if (crack) { return [28, 22, 30]; }
	if (y % 16 < 2) { return (x + y) % 8 < 4 ? [230, 176, 50] : [40, 36, 40]; }
	if (y % 16 >= 6 && y % 16 <= 10 && x % 8 >= 2 && x % 8 <= 5) { return [20, 18, 26]; } // Broken windows
	return shade([104, 94, 100], 0.82 + hash(x >> 2, y >> 2, 81) * 0.16);
};

/** Wet asphalt with lane marks and puddles reflecting neon. */
const street: PixelFn = (x, y) => {
	if (y % 16 === 7 && x % 16 < 8) { return [190, 176, 110]; }
	if (hash(x >> 3, y >> 2, 90) > 0.86) { return mix([40, 40, 70], [200, 80, 170], hash(x, y, 91) * 0.5); }
	return shade([28, 28, 40], 0.85 + hash(x, y, 92) * 0.25);
};

/** The middle distance: dim facades, desaturated, a few windows. */
const mid: PixelFn = (x, y) => {
	if (x % 8 >= 3 && x % 8 <= 5 && y % 8 >= 3 && y % 8 <= 5) {
		return hash(x >> 3, y >> 3, 100) < 0.25 ? [200, 150, 170] : [30, 26, 50];
	}
	return shade([58, 50, 86], 0.9 + hash(x >> 3, y >> 3, 101) * 0.1);
};
/** Middle distance glass towers. */
const midGlass: PixelFn = (x, y) => {
	if (x % 8 === 0) { return [60, 90, 120]; }
	return hash(x >> 3, y >> 2, 110) < 0.2 ? [120, 190, 210] : shade([36, 50, 80], 0.9 + hash(x, y, 111) * 0.1);
};
/** Far silhouettes: almost flat, a pinprick of light here and there. */
const far: PixelFn = (x, y) => (hash(x >> 1, y >> 1, 120) > 0.97 ? [230, 160, 200] : [40, 30, 64]);
/** The alleys behind the play row: dark, damp. */
const alley: PixelFn = (x, y) => shade([22, 20, 34], 0.85 + hash(x >> 1, y >> 1, 130) * 0.2);

// ---------------------------------------------------------------------------
// Sprites

/**
 * The courier: a runner in a teal hoodie with a big orange parcel bag, facing right.
 *
 * @param f - The frame: 0-5 run cycle, 6 jumping, 7 falling.
 *
 * @returns The pixel function of the 16 x 16 frame; the feet touch the bottom edge.
 */
function courier(f: number): PixelFn {
	const run = f < RUN_FRAMES;
	const bob = run && f % 3 === 1 ? 1 : 0;
	return (x, py) => {
		const y = py + bob;
		// Head with a hood and a glowing visor
		if (Math.hypot(x - 9, y - 3) < 2.6) {
			if (y === 3 && x >= 10) { return [150, 255, 236]; }
			return x < 9 ? [30, 120, 124] : [52, 182, 178];
		}
		// The parcel bag on the back
		if (x >= 3 && x <= 6 && y >= 5 && y <= 9) { return y === 5 ? [255, 222, 140] : x === 3 ? [190, 90, 30] : [250, 140, 44]; }
		// Body, leaning forward
		if (y >= 5 && y <= 10 && x >= 6 && x <= 10 - (y > 8 ? 1 : 0)) { return shade([44, 176, 172], x > 8 ? 1.15 : 0.85); }
		// Arms: swinging while running, up while jumping
		const arm = f === JUMP_FRAME ? -2 : f === FALL_FRAME ? 0 : [1, 0, -1, -1, 0, 1][f];
		if (y === 7 + arm && x >= 10 && x <= 12) { return [240, 200, 170]; }
		// Legs
		if (py >= 11) {
			let a = 7, b = 9;
			if (run) { const s = [-2, -1, 1, 2, 1, -1][f]; a = 8 - s; b = 8 + s; }
			if (f === JUMP_FRAME) { a = 6; b = 10; if (py > 13) { return null; } }
			if (f === FALL_FRAME) { a = 7; b = 11; }
			const lift = run && py === 15 && (f === 0 || f === 3);
			if (x === a && !lift) { return [40, 40, 70]; }
			if (x === b) { return py === 15 ? [255, 90, 120] : [60, 60, 100]; }
		}
		return null;
	};
}

/**
 * Street lamps and rooftop clutter, on 32 x 48 cells; everything stands on the bottom
 * edge of its cell.
 *
 * @param i - The cell, see `DECOR`.
 *
 * @returns The pixel function of the cell.
 */
function decor(i: number): PixelFn {
	const steel: RGB = [56, 58, 80];
	switch (i) {
		case DECOR.LAMP:
			return (x, y) => {
				// A pole with a curved arm and a lamp head
				if (x >= 15 && x <= 16 && y >= 4) { return x === 15 ? [70, 72, 96] : [40, 40, 58]; }
				if (y === 3 && x >= 16 && x <= 25) { return [70, 72, 96]; }
				if (y >= 4 && y <= 5 && x >= 22 && x <= 27) { return y === 4 ? [60, 60, 80] : [255, 240, 200]; }
				if (y >= 44 && x >= 13 && x <= 18) { return [44, 44, 62]; }
				return null;
			};
		case DECOR.TOWER:
			return (x, y) => {
				// A wooden water tank on stilts, with a cone roof
				if (y >= 10 && y <= 13 && Math.abs(x - 16) <= 10 - (13 - y) * 2.5) { return [96, 64, 60]; }
				if (y >= 14 && y <= 32 && x >= 7 && x <= 25) {
					if (y % 6 === 0) { return [46, 40, 50]; }
					return shade([150, 104, 76], (x < 12 ? 0.8 : 1) * (0.9 + hash(x, y >> 1, 140) * 0.15));
				}
				if (y > 32 && (x === 9 || x === 23 || x === 16 || ((x + y) % 8 === 0 && x > 9 && x < 23))) { return steel; }
				return null;
			};
		case DECOR.ANTENNA:
		case DECOR.ANTENNA_OFF:
			return (x, y) => {
				if (y <= 2 && Math.abs(x - 16) <= 1) { return i === DECOR.ANTENNA ? [255, 60, 60] : [90, 30, 40]; }
				if (y > 2 && x === 16) { return steel; }
				if ((y === 14 || y === 24) && Math.abs(x - 16) <= (y === 14 ? 5 : 8)) { return steel; }
				if (y > 30 && Math.abs(x - 16) === Math.floor((y - 30) / 2)) { return steel; }
				return null;
			};
		case DECOR.AC:
			return (x, y) => {
				if (y < 34 || x < 6 || x > 26) { return null; }
				if (y === 34) { return [150, 156, 170]; }
				// The fan grill
				if (Math.hypot(x - 12, y - 41) < 4.5) { return (x + y) % 2 ? [40, 44, 56] : [90, 96, 110]; }
				if (x > 18 && y % 2 === 0) { return [80, 86, 100]; }
				return [120, 126, 140];
			};
		case DECOR.BOARD:
		case DECOR.BOARD_DIM:
			return (x, y) => {
				const on = i === DECOR.BOARD;
				if (y >= 4 && y <= 20 && x >= 1 && x <= 30) {
					if (y === 4 || y === 20 || x === 1 || x === 30) { return on ? [255, 120, 220] : [100, 50, 90]; }
					// A stylized wing logo and two lines of "text"
					if (Math.abs(y - 9 - Math.abs(x - 9) * 0.5) < 1 && x > 4 && x < 15) { return on ? [120, 255, 240] : [40, 90, 90]; }
					if ((y === 13 || y === 16) && x > 17 && x < 28 && x % 3) { return on ? [255, 220, 120] : [90, 80, 50]; }
					return [26, 18, 40];
				}
				if (y > 20 && (x === 6 || x === 25 || (y === 30 && x > 6 && x < 25))) { return steel; }
				return null;
			};
		default: // DECOR.DISH
			return (x, y) => {
				const dx = x - 14, dy = y - 34, r = Math.hypot(dx, dy), d = dx * 0.8 + dy * 0.6;
				if (Math.abs(d) < 1.6 && r < 9) { return [196, 200, 212]; }
				if (r < 9 && d < 0 && d > -4) { return [140, 146, 162]; }
				if (x >= 15 && x <= 16 && y > 36) { return steel; }
				return null;
			};
	}
}

/**
 * Generates all textures of the rooftop runner. Safe to call on every `create()`:
 * textures that exist already are kept.
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
export function createLeapTextures(scene: Phaser.Scene): void {
	const tiles = [
		brick, concrete, glass, metal, neonFacade(true), neonFacade(false), cracked, street,
		mid, midGlass, far, alley, far, far, far, far
	];
	sheet(scene, 'leap-tiles', 4, 4, 32, 32, i => tiles[i]);

	sheet(scene, 'leap-courier', 8, 1, 16, 16, courier);
	sheet(scene, 'leap-decor', 8, 1, 32, 48, decor);

	// A crate on a rooftop: wooden planks with a neon parcel label
	sheet(scene, 'leap-crate', 1, 1, 12, 12, () => (x, y) => {
		if (x === 0 || y === 0 || x === 11 || y === 11) { return [70, 44, 30]; }
		if (x === y || x === 11 - y) { return [120, 80, 50]; }
		if (x >= 4 && x <= 7 && y >= 4 && y <= 7) { return [90, 240, 255]; }
		return shade([176, 120, 70], 0.85 + hash(x, y >> 2, 150) * 0.2);
	});

	// The night sky: indigo above, a hazy violet glow over the city towards the horizon
	// (close to the fog color, so the far skyline melts into it), a ringed planet and
	// stars; periodic, so the panorama wraps
	if (!scene.textures.exists('leap-sky')) {
		const w = 512, h = 128;
		sheet(scene, 'leap-sky', 1, 1, w, h, () => (x, y) => {
			const t = y / h;
			const p = Math.hypot(x - 140, y - 30);
			if (p < 13) { return mix([226, 216, 255], [140, 130, 200], (x - 127) / 26); }
			const rx = (x - 140) / 26, ry = (y - 30 - (x - 140) * 0.25) / 4;
			if (Math.abs(Math.hypot(rx, ry) - 1) < 0.12 && (p >= 13 || y > 30 + (x - 140) * 0.25)) { return [200, 180, 240]; }
			if (t < 0.45 && hash(x, y, 160) > 0.998) { return shade([220, 210, 255], 0.6 + hash(x, y, 161) * 0.4); }
			// Thin, lit cloud streaks low over the city
			if (t > 0.45 && Math.abs(y - 70 - Math.sin(x * 0.03) * 4) < 1 + Math.sin(x * 0.011) * 1.2) { return [150, 70, 130]; }
			return mix([14, 12, 42], [92, 42, 110], Math.pow(t, 1.8));
		});
	}
}
