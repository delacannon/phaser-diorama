import type * as Phaser from 'phaser';

// All textures of "Wisp Storm" are painted into canvas textures at runtime, pixel by
// pixel. Keys are prefixed with `danmaku-`. `createDanmakuTextures()` makes them once;
// they survive scene restarts.

/** A color as [r, g, b] or [r, g, b, a] with components from 0 to 255; null = transparent. */
type RGBA = readonly [number, number, number, number?] | null;
/** Returns the color of the pixel at (x, y) of a sprite or tile. */
type PixelFn = (x: number, y: number) => RGBA;
/** An RGB color with components from 0 to 255. */
type RGB = readonly [number, number, number];

/**
 * A repeatable pseudo random number for an integer position.
 *
 * @param x - First coordinate.
 * @param y - Second coordinate.
 * @param seed - Optional. Selects another pattern. Default 0.
 *
 * @returns A number from 0 (inclusive) to 1 (exclusive).
 */
function hash(x: number, y: number, seed = 0): number {
	let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Scales a color.
 *
 * @param c - The color.
 * @param f - The factor; 1 leaves the color unchanged.
 *
 * @returns The scaled color (the canvas clamps components above 255).
 */
function shade(c: RGB, f: number): [number, number, number] {
	return [c[0] * f, c[1] * f, c[2] * f];
}

/**
 * Paints a grid of cells into a new canvas texture. Each cell is `size` x `size`
 * logical pixels, drawn `zoom` times enlarged.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 * @param key - Key of the new texture.
 * @param columns - Number of cells per row.
 * @param size - Edge length of a cell, in logical pixels.
 * @param zoom - Real pixels per logical pixel.
 * @param cells - One pixel function per cell, row by row.
 */
function sheet(scene: Phaser.Scene, key: string, columns: number, size: number, zoom: number, cells: PixelFn[]): void {
	const px = size * zoom, rows = Math.ceil(cells.length / columns);
	const tex = scene.textures.createCanvas(key, columns * px, rows * px)!;
	const ctx = tex.getContext();
	cells.forEach((fn, i) => {
		// A new ImageData is transparent; its `data` holds 4 bytes (RGBA) per pixel
		const img = ctx.createImageData(px, px);
		for (let y = 0; y < px; y++) {
			for (let x = 0; x < px; x++) {
				const c = fn(Math.floor(x / zoom), Math.floor(y / zoom));
				if (c) { img.data.set([c[0], c[1], c[2], c[3] ?? 255], (y * px + x) * 4); }
			}
		}
		ctx.putImageData(img, (i % columns) * px, Math.floor(i / columns) * px);
	});
	// Upload the finished canvas to the GPU
	tex.refresh();
}

// ---------------------------------------------------------------------------
// Landscape tiles: 32 logical pixels, doubled to the 64 pixel tiles of the level

/** Tile numbers (1 based, as used in level data) of the `danmaku-tiles` tileset. */
export const DTILE = { MOSS: 1, ROCK: 2, WATER: 3, PLANK: 4, TOWER: 5, PIT: 6, SAND: 7, WATER2: 9, WATER3: 10 } as const;

/** Mossy ground of the valley: dark teal with lighter tufts. */
const moss: PixelFn = (x, y) => {
	const tuft = hash(x >> 1, y >> 1, 1) > 0.8 ? 1.25 : 1;
	return shade([58, 104, 92], (0.8 + hash(x >> 2, y >> 2, 2) * 0.25 + hash(x, y, 3) * 0.12) * tuft);
};

/** Cliff rock in layers; also shown on the sides of the canyon walls. */
const rock: PixelFn = (x, y) => {
	// Strata: bands of 5 or 6 pixels, each with its own shade, with dark cracks
	const band = (y + (hash(x >> 3, 0, 4) > 0.5 ? 2 : 0)) % 11;
	if (band === 0 || band === 6) { return [38, 34, 52]; }
	return shade([98, 86, 118], 0.75 + hash(x >> 3, (y / 5) | 0, 5) * 0.4 + hash(x, y, 6) * 0.1);
};

/**
 * Makes one frame of the water tile.
 *
 * @param f - Frame number, 0 to 2: shifts the ripples.
 *
 * @returns The pixel function of the frame.
 */
function water(f: number): PixelFn {
	return (x, y) => {
		// Diagonal ripples that wrap around the tile (32 is a multiple of 8)
		const ripple = (x + y * 2 + f * 3) % 16 < 2 && hash(x >> 2, y >> 1, 7) > 0.35;
		return ripple ? [130, 200, 230] : shade([24, 70, 120], 0.85 + hash(x >> 2, y >> 2, 8) * 0.25);
	};
}

/** Planks of the bridges, running across the canyon. */
const plank: PixelFn = (x, y) => {
	if (y % 8 === 0 || (x + ((y >> 3) % 2) * 9) % 18 === 0) { return [50, 34, 26]; }
	return shade([150, 104, 64], 0.8 + hash(x >> 4, y >> 3, 9) * 0.3 + hash(x, y, 10) * 0.1);
};

/** Stone blocks of the towers with a lit window (on the sides) or skylight (on top). */
const tower: PixelFn = (x, y) => {
	const dx = Math.abs(x - 15.5), dy = Math.abs(y - 15.5);
	if (dx < 4 && dy < 6) { return dx < 3 && dy < 5 ? [255, 214, 120] : [40, 30, 40]; }
	if (y % 8 === 0 || (x + ((y >> 3) % 2) * 8) % 16 === 0) { return [44, 42, 60]; }
	return shade([120, 116, 146], 0.8 + hash(x >> 4, y >> 3, 11) * 0.3 + hash(x, y, 12) * 0.1);
};

/** A dark pit. */
const pit: PixelFn = (x, y) => shade([20, 16, 30], 0.6 + hash(x >> 1, y >> 1, 13) * 0.6);

/** Sand of the river banks. */
const sand: PixelFn = (x, y) => shade([150, 132, 96], 0.8 + hash(x >> 1, y, 14) * 0.2 + hash(x >> 3, y >> 3, 15) * 0.15);

// ---------------------------------------------------------------------------
// Bullets and other small sprites: 16 x 16 real pixels per cell

/** The four bullet colors as [rim, body]: red, blue, yellow, violet. */
const BULLET_COLORS: [RGB, RGB][] = [
	[[150, 20, 40], [255, 80, 90]], [[20, 60, 170], [90, 170, 255]],
	[[150, 100, 0], [255, 220, 70]], [[100, 30, 160], [220, 120, 255]]
];
/** The dark outline around every bullet; it keeps them readable on any background. */
const OUTLINE: RGB = [12, 8, 24];

/**
 * Makes a bullet sprite. Every bullet has the same structure, from the outside in: a
 * dark outline, a colored rim, a lighter body and a white core.
 *
 * @param shape - 0 = orb, 1 = shard (points along +x), 2 = bubble (large and hollow),
 * 3 = pellet (diamond).
 * @param color - Index into `BULLET_COLORS`.
 *
 * @returns The pixel function of the bullet.
 */
function bullet(shape: number, color: number): PixelFn {
	const [rim, body] = BULLET_COLORS[color];
	return (x, y) => {
		const dx = x - 7.5, dy = y - 7.5;
		// d: distance from the center in "shape space", 1 = the outer edge of the sprite
		let d = Math.hypot(dx, dy) / 7.5;
		if (shape === 1) { d = Math.hypot(dx / 7.5, dy / 3.8); }
		if (shape === 3) { d = (Math.abs(dx) + Math.abs(dy)) / 7.5; }
		if (d > 1) { return null; }
		if (d > 0.8) { return OUTLINE; }
		// The bubble is a ring around a dark, tinted inside
		if (shape === 2) { return d > 0.62 ? body : d > 0.5 ? [255, 255, 255] : shade(rim, 0.45); }
		return d > 0.6 ? rim : d > 0.36 ? body : [255, 255, 255];
	};
}

/** Frame numbers on the `danmaku-small` sheet that follow the 16 bullets. */
export const SMALL = { SHOT: 16, SIDE_SHOT: 17, SPARK: 18, GRAZE: 19, POWER: 20, POINT: 21, DOT: 22, RING: 23 } as const;

/** The player's main shot: a bright bolt pointing up. */
const shot: PixelFn = (x, y) => {
	const dx = Math.abs(x - 7.5), w = y < 4 ? y * 0.8 : 3.2;
	return dx < w * 0.45 ? [255, 255, 255] : dx < w ? [110, 230, 255, 220] : null;
};
/** The smaller shot of the side guns. */
const sideShot: PixelFn = (x, y) => (Math.abs(x - 7.5) < 1.6 && y > 2 && y < 14 ? [190, 255, 210, 220] : null);
/** A white spark with four points. */
const spark: PixelFn = (x, y) => {
	const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5);
	return dx * dy < 2.2 && dx + dy < 7.5 ? [255, 255, 255] : null;
};
/** A small diamond spark that marks a grazed bullet. */
const grazeSpark: PixelFn = (x, y) => (Math.abs(x - 7.5) + Math.abs(y - 7.5) < 4 ? [200, 255, 255] : null);

/**
 * Makes an item sprite: a framed square with a letter.
 *
 * @param color - The color of the square.
 * @param glyph - The letter as 5 rows of 5 characters, `X` = pixel set.
 *
 * @returns The pixel function of the item.
 */
function item(color: RGB, glyph: string[]): PixelFn {
	return (x, y) => {
		const e = Math.min(x, y, 15 - x, 15 - y);
		if (e < 1) { return null; }
		if (e < 2) { return OUTLINE; }
		if (e < 3) { return [255, 255, 255]; }
		// The glyph is doubled to 10 x 10 pixels and centered
		return glyph[(y - 3) >> 1]?.[(x - 3) >> 1] === 'X' ? [255, 255, 255] : color;
	};
}
/** The hitbox dot shown in focus mode: white with a red rim and a dark outline. */
const dot: PixelFn = (x, y) => {
	const d = Math.hypot(x - 7.5, y - 7.5);
	return d > 7.5 ? null : d > 6 ? OUTLINE : d > 4 ? [255, 60, 80] : [255, 255, 255];
};
/** A thin ring; scaled up for the shock wave of a bomb. */
const ringSprite: PixelFn = (x, y) => {
	const d = Math.hypot(x - 7.5, y - 7.5);
	return d < 7.6 && d > 5.4 ? [255, 255, 255, d > 6.4 ? 255 : 150] : null;
};

// ---------------------------------------------------------------------------
// Craft: 16 logical pixels, doubled. All of them are seen from above.

/** Frame numbers on the `danmaku-craft` sheet; every enemy has two frames. */
export const CRAFT = { PLAYER: 0, MOTE: 3, LANTERN: 5, SKIMMER: 7, SEEDER: 9, COIL: 11 } as const;

/**
 * Makes a frame of the player's glider, which points up the screen.
 *
 * @param bank - -1 = banking left, 0 = level, 1 = banking right.
 *
 * @returns The pixel function of the frame.
 */
function glider(bank: number): PixelFn {
	return (x, y) => {
		// When banking, the wing on the inside of the turn looks shorter
		const sx = x - 7.5, dx = Math.abs(sx) * (bank && Math.sign(sx) === bank ? 1.5 : 1);
		if (dx < 1 && y >= 4 && y <= 6) { return [120, 235, 255]; } // Canopy
		if (dx < 1.2 && y >= 13 && y <= 14) { return [255, 190, 80]; } // Engine glow
		if (dx < 1.8 && y >= 1 && y <= 12) { return shade([232, 236, 246], dx < 0.8 ? 1 : 0.8); } // Hull
		if (y >= 7 && y <= 11 && dx < (y - 5) * 1.25) { return y === 11 ? [200, 60, 80] : [176, 184, 206]; } // Wings
		if (y >= 12 && y <= 13 && dx > 1.8 && dx < 4) { return [120, 126, 150]; } // Tail
		return null;
	};
}

/**
 * Makes a frame of a round enemy: a body with a rim, two eyes and a decoration that
 * depends on the kind.
 *
 * @param kind - 0 = mote (flame tail), 1 = lantern (frame and glow), 2 = skimmer
 * (wings), 3 = seeder (spikes), 4 = coil (spiral arms).
 * @param f - Frame number, 0 or 1.
 *
 * @returns The pixel function of the frame.
 */
function foe(kind: number, f: number): PixelFn {
	const body: RGB = ([[150, 240, 190], [255, 170, 70], [150, 170, 230], [170, 220, 90], [210, 130, 255]] as RGB[])[kind];
	const r = [4.2, 5, 3.6, 5.2, 4.6][kind];
	return (x, y) => {
		const dx = x - 7.5, dy = y - 8, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
		if (d < r) {
			if (Math.abs(Math.abs(dx) - 1.8) < 0.8 && dy > 0 && dy < 2) { return [20, 10, 36]; } // Eyes
			return d > r - 1.2 ? shade(body, 0.55) : d < 1.6 ? [255, 255, 255] : body;
		}
		// Mote: a flickering flame above the body (it trails behind when the mote dives)
		if (kind === 0 && Math.abs(dx) < 3 && dy < 0 && dy > -r - 1 - hash(x, f, 20) * 3) { return shade(body, 0.8); }
		// Lantern: the four posts of a frame
		if (kind === 1 && d < 7.5 && Math.abs(Math.abs(dx) - Math.abs(dy)) < 1) { return [90, 60, 50]; }
		// Skimmer: wings that flap between the frames
		if (kind === 2 && Math.abs(dy + Math.abs(dx) * (f ? 0.15 : -0.25)) < 1.3 && Math.abs(dx) < 7.5) { return shade(body, 0.7); }
		// Seeder: eight spikes
		if (kind === 3 && d < 7.4 && Math.cos(a * 8 + f * Math.PI) > 0.55) { return shade(body, 0.6); }
		// Coil: two spiral arms that turn between the frames
		if (kind === 4 && d < 7.5 && Math.cos(a * 2 - d * 0.9 + f * 1.5) > 0.6) { return shade(body, 0.75); }
		return null;
	};
}

/**
 * Makes a frame of a boss sprite (32 logical pixels).
 *
 * @param kind - 0 = the Warden (midboss): an armoured ring around an eye; 1 = the
 * Storm Heart (boss): a crown of cloud petals around a bright core.
 * @param f - Frame number, 0 or 1.
 *
 * @returns The pixel function of the frame.
 */
function boss(kind: number, f: number): PixelFn {
	return (x, y) => {
		const dx = x - 15.5, dy = y - 15.5, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
		if (kind === 0) {
			if (d < 4) { return d < 1.8 ? [20, 10, 36] : [255, 240, 200]; } // The eye
			if (d < 7) { return [200, 70, 60]; }
			// Armour plates: a ring cut into 6 segments, with studs that blink
			if (d > 9 && d < 14 && Math.cos(a * 6) > -0.75) {
				const stud = Math.abs(d - 11.5) < 1 && Math.cos(a * 6) > 0.8;
				return stud ? (f ? [255, 220, 120] : [160, 120, 60]) : shade([132, 140, 170], d > 12.6 ? 0.6 : 1);
			}
			return d < 9 ? [60, 50, 80] : null;
		}
		if (d < 4.5) { return d < 2.5 ? [255, 255, 255] : [255, 230, 140]; } // The core
		if (d < 8) { return shade([120, 90, 230], 1.3 - d / 10); }
		// Seven petals whose outline swells between the frames
		const edge = 12.5 + Math.cos(a * 7 + f * Math.PI) * 2.4;
		if (d < edge) { return d > edge - 1.4 ? [40, 30, 90] : shade([150, 190, 255], 0.7 + hash(x >> 1, y >> 1, 30) * 0.3); }
		return null;
	};
}

/**
 * Creates all textures of the game, unless they already exist (the Texture Manager
 * belongs to the game, so they are still there after a scene restart):
 *
 *  - `danmaku-tiles`: the tileset of the landscape, 4 tiles of 64 pixels per row
 *  - `danmaku-small`: bullets (frame = shape * 4 + color), shots, sparks and items in
 *    cells of 16 pixels, 4 per row
 *  - `danmaku-craft`: the player and the enemies in cells of 32 pixels, 8 per row
 *  - `danmaku-boss`: midboss and boss in cells of 64 pixels
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
export function createDanmakuTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists('danmaku-tiles')) { return; }
	// Tiles 1 to 10; tile 8 is unused. The three water frames are animated by the scene
	sheet(scene, 'danmaku-tiles', 4, 32, 2, [moss, rock, water(0), plank, tower, pit, sand, pit, water(1), water(2)]);

	const small: PixelFn[] = [];
	for (let shape = 0; shape < 4; shape++) {
		for (let color = 0; color < 4; color++) { small.push(bullet(shape, color)); }
	}
	small.push(
		shot, sideShot, spark, grazeSpark,
		item([220, 50, 70], ['XXXX.', 'X...X', 'XXXX.', 'X....', 'X....']),
		item([50, 110, 230], ['.XXX.', 'X....', '.XXX.', '....X', 'XXXX.']),
		dot, ringSprite
	);
	sheet(scene, 'danmaku-small', 4, 16, 1, small);

	const craft: PixelFn[] = [glider(-1), glider(0), glider(1)];
	for (let kind = 0; kind < 5; kind++) { craft.push(foe(kind, 0), foe(kind, 1)); }
	sheet(scene, 'danmaku-craft', 8, 16, 2, craft);

	sheet(scene, 'danmaku-boss', 4, 32, 2, [boss(0, 0), boss(0, 1), boss(1, 0), boss(1, 1)]);
}
