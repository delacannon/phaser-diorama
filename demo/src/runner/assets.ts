import type * as Phaser from 'phaser';

/** Key of the tileset: `THEMES.length` rows of `T_COUNT` tiles of 64 pixels, one row per theme. */
export const TILES = 'runner-tiles';
/** Key of the runner's sprite sheet: frames of 32 x 40 pixels, see `HERO`. */
export const HERO_SHEET = 'runner-hero';
/** Key of the pickup sheet: frames of 24 x 24 pixels, see `ITEM`. */
export const ITEM_SHEET = 'runner-items';
/** Key of the crossing hazard's sheet: 3 frames of 32 x 32 pixels. */
export const MOTE_SHEET = 'runner-mote';
/** Key of the shield halo: one frame of 48 x 48 pixels. */
export const HALO_SHEET = 'runner-halo';

/** A color as [red, green, blue], each 0..255. */
type RGB = readonly [number, number, number];

/**
 * The look of one stretch of the track. The generator writes the tiles of the current
 * theme; the scene fades fog and ambient light to it and swaps the sky.
 */
export interface Theme {
	/** Name shown when the theme begins. */
	name: string;
	/** Base color of the lane slabs. */
	lane: RGB;
	/** Base color of banks, walls and pillars. */
	stone: RGB;
	/** Color of everything that glows: channels, pits, wall panels. */
	glow: RGB;
	/** Signal color of the obstacles. */
	accent: RGB;
	/** Fog color as 0xRRGGBB; the sky has this color at the horizon. */
	fog: number;
	/** Color of the top of the sky. */
	zenith: RGB;
	/** `world.ambient` of the theme: dims the world, so that dynamic lights show. */
	ambient: { r: number; g: number; b: number };
}

/** The themes, in the order the track runs through them (then it starts over). */
export const THEMES: Theme[] = [
	{
		name: 'EMBER HOLLOW', lane: [96, 70, 62], stone: [84, 52, 44], glow: [255, 120, 30], accent: [255, 214, 70],
		fog: 0x3a1408, zenith: [18, 6, 14], ambient: { r: 0.8, g: 0.7, b: 0.66 }
	},
	{
		name: 'FROST VAULT', lane: [108, 132, 160], stone: [70, 96, 132], glow: [90, 230, 255], accent: [255, 110, 170],
		fog: 0x16324e, zenith: [4, 10, 30], ambient: { r: 0.66, g: 0.76, b: 0.86 }
	},
	{
		name: 'MOSS SANCTUM', lane: [92, 112, 78], stone: [58, 84, 60], glow: [150, 255, 110], accent: [255, 150, 60],
		fog: 0x12301c, zenith: [4, 16, 14], ambient: { r: 0.7, g: 0.82, b: 0.68 }
	}
];

/**
 * Tile numbers within one theme, 1-based like all tile numbers in level data. Use
 * `tileOf()` to get the number in the tileset. PIT, PANEL and CHANNEL are the first frame
 * of a tile animation (2, 3 and 2 frames), see `tileAnimations()`.
 */
export const T = {
	LANE: 1, MID: 2, BANK: 3, BARRIER: 4, BEAM: 5, CANOPY: 6, PIT: 7, WALL: 9, PANEL: 10, PILLAR: 13, CHANNEL: 14,
	BLOCK: 16
} as const;
/** Number of tiles per theme: one row of the tileset. */
export const T_COUNT = 16;

/**
 * Returns the tile number of a theme's tile in the tileset.
 *
 * @param theme - Index into `THEMES`.
 * @param tile - One of the `T` numbers.
 *
 * @returns The 1-based tile number for level data and `world.setTile()`.
 */
export function tileOf(theme: number, tile: number): number {
	return theme * T_COUNT + tile;
}

/** Frame numbers on the runner's sheet. */
export const HERO = { RUN: [0, 1, 2, 3], JUMP: 4, FALL: 5, SLIDE: 6, TUMBLE: [7, 8], LEAN: 9 } as const;
/** Frame numbers on the pickup sheet; COIN is the first of 4 frames. */
export const ITEM = { COIN: 0, MAGNET: 4, SHIELD: 5, DASH: 6 } as const;

/**
 * A cheap, repeatable noise value for a pixel.
 *
 * @param x - Pixel column.
 * @param y - Pixel row.
 * @param seed - Selects one of many independent patterns.
 *
 * @returns A number from 0 to 1.
 */
function hash(x: number, y: number, seed: number): number {
	const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
	return n - Math.floor(n);
}

/**
 * Multiplies a color by a brightness factor.
 *
 * @param c - The color.
 * @param f - The factor; 1 leaves the color unchanged.
 *
 * @returns The new color; components above 255 are clamped by the canvas.
 */
function shade(c: RGB, f: number): RGB {
	return [c[0] * f, c[1] * f, c[2] * f];
}

/** Computes the color of one of the 32 x 32 logical pixels of a tile. */
type PixelFn = (x: number, y: number) => RGB;

/**
 * Builds the pixel functions of one theme's tiles, in tileset order.
 *
 * @param p - The colors of the theme.
 *
 * @returns `T_COUNT` functions; entry `i` paints the tile `T` number `i + 1`.
 */
function themeTiles(p: Theme): PixelFn[] {
	const dark: RGB = shade(p.stone, 0.32);
	// Slabs with seams every 16 pixels and a bright line along the lane borders: the
	// lines and seams rushing by are what makes the speed visible
	const lane = (mid: boolean): PixelFn => (x, y) => {
		if (x === 0 || x === 31) { return shade(p.glow, 0.55); }
		if (y % 16 === 0) { return shade(p.lane, 0.55); }
		if (mid && x >= 15 && x <= 16 && y % 16 < 8) { return shade(p.accent, 0.6); }
		return shade(p.lane, 0.86 + hash(x, y, 1) * 0.14 + hash(x >> 4, y >> 4, 2) * 0.12);
	};
	const bank: PixelFn = (x, y) => shade(p.stone, 0.6 + hash(x >> 1, y >> 1, 3) * 0.3);
	// Diagonal warning stripes
	const barrier: PixelFn = (x, y) => (y < 2 || y > 29 ? dark : (x + y) % 12 < 6 ? shade(p.accent, 0.95) : dark);
	const beam: PixelFn = (x, y) => (y % 16 < 3 ? shade(p.accent, 0.9) : shade(p.stone, 1.1 + ((x >> 2) % 2) * 0.25));
	const canopy: PixelFn = (x, y) => (x % 8 === 0 || y % 8 === 0 ? shade(p.stone, 1.2) : dark);
	const pit = (f: number): PixelFn => (x, y) =>
		hash(x >> 1, y >> 1, 5 + f) > 0.86 ? shade(p.glow, 0.9) : shade(p.glow, 0.12 + hash(x, y, 6) * 0.08);
	const wall: PixelFn = (x, y) => {
		const bx = (x + ((y >> 3) % 2 ? 8 : 0)) % 16;
		if (y % 8 === 0 || bx === 0) { return dark; }
		return shade(p.stone, 0.7 + hash((x + ((y >> 3) % 2 ? 8 : 0)) >> 4, y >> 3, 7) * 0.35);
	};
	// A wall with a glowing rune: three brightness levels for the tile animation
	const panel = (g: number): PixelFn => (x, y) => {
		const d = Math.abs(x - 15.5) + Math.abs(y - 15.5);
		if ((d > 7 && d < 10) || (Math.abs(x - 15.5) < 1 && d < 7)) { return shade(p.glow, g); }
		return wall(x, y);
	};
	const pillar: PixelFn = (x, y) => (y % 16 < 2 ? shade(p.glow, 0.7) : shade(p.stone, 0.75 + ((x >> 2) % 2) * 0.3));
	const channel = (f: number): PixelFn => (x, y) =>
		shade(p.glow, 0.55 + 0.4 * Math.sin((y + f * 8 + Math.sin(x * 0.4) * 3) * (Math.PI / 8)) ** 2);
	// The monolith that fills a lane: dark stone with a glowing cross
	const block: PixelFn = (x, y) => {
		const e = Math.min(x, y, 31 - x, 31 - y);
		if (e < 2) { return shade(p.accent, 0.8); }
		if (Math.abs(x - y) < 2 || Math.abs(x + y - 31) < 2) { return shade(p.accent, 1); }
		return shade(p.stone, 0.4 + hash(x, y, 9) * 0.12);
	};
	return [
		lane(false), lane(true), bank, barrier, beam, canopy, pit(0), pit(1), wall, panel(0.5), panel(0.8), panel(1.1),
		pillar, channel(0), channel(1), block
	];
}

/**
 * Creates the tileset `TILES`: one row of 16 tiles per theme, each tile 32 x 32 logical
 * pixels drawn at double size.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
function createTiles(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TILES, T_COUNT * 64, THEMES.length * 64)!;
	const ctx = tex.getContext();
	THEMES.forEach((theme, row) => {
		themeTiles(theme).forEach((fn, col) => {
			const img = ctx.createImageData(64, 64);
			for (let i = 0; i < 64 * 64; i++) {
				const c = fn((i % 64) >> 1, (i >> 6) >> 1);
				img.data.set([c[0], c[1], c[2], 255], i * 4);
			}
			ctx.putImageData(img, col * 64, row * 64);
		});
	});
	tex.refresh(); // Uploads the canvas; the plugin finds it under its key as a tileset
}

/**
 * Creates the sky panoramas `runner-sky-<theme>`: stars over a gradient that ends in the
 * theme's fog color at the horizon (the middle of the image), so that the fogged end of
 * the track melts into it. Everything below the horizon has the fog color.
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
function createSkies(scene: Phaser.Scene): void {
	THEMES.forEach((theme, i) => {
		const w = 1024, h = 256;
		const tex = scene.textures.createCanvas(`runner-sky-${i}`, w, h)!;
		const ctx = tex.getContext();
		const fog = `#${theme.fog.toString(16).padStart(6, '0')}`;
		const sky = ctx.createLinearGradient(0, 0, 0, h / 2);
		sky.addColorStop(0, `rgb(${theme.zenith.join(',')})`);
		sky.addColorStop(1, fog);
		ctx.fillStyle = sky;
		ctx.fillRect(0, 0, w, h / 2);
		for (let s = 0; s < 260; s++) {
			const y = hash(s, 1, 20 + i) * h * 0.4;
			ctx.fillStyle = `rgba(${theme.glow.join(',')},${0.25 + hash(s, 2, 21) * 0.6})`;
			ctx.fillRect(Math.floor(hash(s, 0, 22 + i) * w), Math.floor(y), 2, 2);
		}
		ctx.fillStyle = fog;
		ctx.fillRect(0, h / 2, w, h / 2);
		tex.refresh();
	});
}

/**
 * Draws one frame of the runner, seen from behind: a small hooded courier with a
 * lantern on its back and a scarf.
 *
 * @param ctx - The context of the sheet.
 * @param ox - Left edge of the frame on the sheet, in pixels.
 * @param f - The frame number, see `HERO`.
 */
function drawHero(ctx: CanvasRenderingContext2D, ox: number, f: number): void {
	const r = (color: string, x: number, y: number, w: number, h: number): void => {
		ctx.fillStyle = color;
		ctx.fillRect(ox + x, y, w, h);
	};
	const CLOAK = '#2f5fd0', SHADE = '#1c3a8c', HOOD = '#e6eeff', SCARF = '#ff8a3c', LAMP = '#ffe680', BOOT = '#2a2233';
	if (f === HERO.SLIDE) {
		// Low and long: feet first, leaning back
		r(BOOT, 9, 30, 5, 8); r(BOOT, 18, 30, 5, 8);
		r(CLOAK, 6, 26, 20, 8); r(SHADE, 6, 32, 20, 2);
		r(HOOD, 11, 20, 10, 8); r(SCARF, 9, 27, 14, 2); r(LAMP, 14, 29, 4, 3);
		return;
	}
	if (f === HERO.TUMBLE[0] || f === HERO.TUMBLE[1]) {
		// Head over heels: the second frame is the first one upside down
		const up = f === HERO.TUMBLE[0];
		r(CLOAK, 8, 16, 16, 14); r(SHADE, 8, up ? 26 : 16, 16, 4);
		r(HOOD, 11, up ? 26 : 10, 10, 8); r(BOOT, 9, up ? 10 : 30, 5, 6); r(BOOT, 18, up ? 12 : 28, 5, 6);
		r(SCARF, 4, 20, 6, 3); r(LAMP, 14, 20, 4, 4);
		return;
	}
	const run = f < 4;
	const bob = run && f % 2 ? 1 : 0;
	const lean = f === HERO.LEAN ? 3 : 0;
	// Legs: while running one is stretched and one lifted, alternating
	const legs: [number, number] = run ? (f < 2 ? [10 - bob * 3, 5 + bob * 2] : [5 + bob * 2, 10 - bob * 3])
		: f === HERO.JUMP ? [5, 6] : [10, 9];
	r(BOOT, 11 + lean, 28, 4, legs[0]); r(BOOT, 17 + lean, 28, 4, legs[1]);
	// Arms swing against the legs; up in a jump, out when falling
	const arms: [number, number] = run ? (f < 2 ? [16, 12] : [12, 16]) : f === HERO.JUMP ? [8, 8] : [13, 13];
	r(SHADE, 7 + lean * 2, arms[0] + bob, 3, 9); r(SHADE, 22 + lean * 2, arms[1] + bob, 3, 9);
	r(CLOAK, 10 + lean, 12 + bob, 12, 17); r(SHADE, 10 + lean, 26 + bob, 12, 3);
	r(HOOD, 11 + lean * 2, 3 + bob, 10, 10); r('#b8c4e8', 11 + lean * 2, 11 + bob, 10, 2);
	// The scarf flutters to alternating sides, the lantern glows on the back
	r(SCARF, 10 + lean * 2, 12 + bob, 12, 2); r(SCARF, f % 2 ? 5 : 23, 13 + bob, 4, 2 + (f % 3));
	r(LAMP, 14 + lean, 17 + bob, 4, 5); r('#fffbe0', 15 + lean, 18 + bob, 2, 3);
}

/**
 * Creates the sprite sheets of runner, pickups, crossing mote and shield halo.
 *
 * @param scene - The scene whose Texture Manager gets the textures.
 */
function createSprites(scene: Phaser.Scene): void {
	const hero = scene.textures.createCanvas(HERO_SHEET, 320, 40)!;
	for (let f = 0; f < 10; f++) { drawHero(hero.getContext(), f * 32, f); }
	hero.refresh();

	const items = scene.textures.createCanvas(ITEM_SHEET, 7 * 24, 24)!;
	const ctx = items.getContext();
	const disc = (frame: number, rx: number, ry: number, fill: string, edge: string): void => {
		ctx.fillStyle = edge;
		ctx.beginPath(); ctx.ellipse(frame * 24 + 12, 12, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
		ctx.fillStyle = fill;
		ctx.beginPath(); ctx.ellipse(frame * 24 + 12, 12, Math.max(rx - 2, 1), ry - 2, 0, 0, Math.PI * 2); ctx.fill();
	};
	// A coin spinning around its upright axis: the disc gets narrower and wider
	[8, 6, 2, 6].forEach((rx, f) => disc(f, rx, 8, f === 2 ? '#fff6b0' : '#ffd23c', '#b07a10'));
	// Power-ups: a colored token with a white symbol made of rectangles
	const symbols: [string, string, number[][]][] = [
		['#e04050', '#701020', [[7, 6, 3, 11], [14, 6, 3, 11], [7, 14, 10, 3]]],          // Magnet: a U
		['#3c9cf0', '#143c78', [[7, 6, 10, 7], [9, 13, 6, 3], [11, 16, 2, 2]]],           // Shield
		['#ff9a2c', '#7a3a08', [[12, 5, 4, 6], [8, 10, 8, 3], [9, 13, 4, 6]]]             // Dash: a bolt
	];
	symbols.forEach(([fill, edge, rects], k) => {
		disc(ITEM.MAGNET + k, 11, 11, fill, edge);
		ctx.fillStyle = '#ffffff';
		for (const [x, y, w, h] of rects) { ctx.fillRect((ITEM.MAGNET + k) * 24 + x, y, w, h); }
	});
	items.refresh();

	// The mote: a spiky ball of cold fire, three frames of flicker
	const mote = scene.textures.createCanvas(MOTE_SHEET, 96, 32)!;
	const mctx = mote.getContext();
	for (let f = 0; f < 3; f++) {
		for (let ring = 0; ring < 3; ring++) {
			mctx.fillStyle = ['#7a1fd0', '#e04cff', '#fff0ff'][ring];
			mctx.beginPath();
			for (let i = 0; i < 16; i++) {
				const rad = (i % 2 ? 15 - f * 2 : 10 + f) - ring * 4, a = (i / 16) * Math.PI * 2 + f * 0.3;
				mctx.lineTo(f * 32 + 16 + Math.cos(a) * rad, 16 + Math.sin(a) * rad);
			}
			mctx.fill();
		}
	}
	mote.refresh();

	const halo = scene.textures.createCanvas(HALO_SHEET, 48, 48)!;
	const hctx = halo.getContext();
	hctx.strokeStyle = '#8fe4ff';
	hctx.lineWidth = 3;
	hctx.beginPath(); hctx.arc(24, 24, 21, 0, Math.PI * 2); hctx.stroke();
	hctx.strokeStyle = '#e8fbff';
	hctx.lineWidth = 1;
	hctx.beginPath(); hctx.arc(24, 24, 18, 0, Math.PI * 2); hctx.stroke();
	halo.refresh();
}

/**
 * Generates all textures of the runner example. Textures belong to the game, not to the
 * scene, so they survive a scene restart: this does nothing when they exist already.
 *
 * @param scene - The scene that is being created.
 */
export function createRunnerTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists(TILES)) { return; }
	createTiles(scene);
	createSkies(scene);
	createSprites(scene);
}
