import type * as Phaser from 'phaser';

/**
 * All graphics of the demo are generated at runtime on canvases - there are
 * no image files. Each generator registers one Phaser texture; the plugin
 * picks them up through `diorama.image(key)` like any loaded texture.
 */

/**
 * The color of one pixel as [red, green, blue, alpha?] with components from 0 to 255;
 * alpha defaults to 255 (opaque). null leaves the pixel transparent.
 */
type RGBA = readonly [number, number, number, number?] | null;
/**
 * A procedural texture: returns the color of the logical pixel at (x, y), where (0, 0) is
 * the top left pixel of the area that is painted. See `paint()`.
 */
type PixelFn = (x: number, y: number) => RGBA;

/**
 * Deterministic 2D hash -> 0..1
 *
 * The source of all "randomness" in the textures: an integer hash (multiplications with
 * large constants and xor-shifts) that gives the same pseudo random value for the same
 * input every time, so the textures look the same on every start. Hashing `x >> n` and
 * `y >> n` instead of x and y gives blocks of 2^n pixels that share one value.
 *
 * @param x - An integer, usually the x position of a pixel.
 * @param y - An integer, usually the y position of a pixel.
 * @param seed - Selects an independent pattern; the textures use a different seed for
 * every purpose. Default 0.
 *
 * @returns A value from 0 (inclusive) to 1 (exclusive).
 */
function hash(x: number, y: number, seed = 0): number {
	let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Scales a color, to make a lighter or darker shade of it.
 *
 * @param c - The base color as [red, green, blue], 0 to 255.
 * @param f - The brightness factor: 1 keeps the color, below 1 darkens and above 1
 * lightens it. Results above 255 are clamped when the pixel is written.
 *
 * @returns The opaque color [red, green, blue, 255].
 */
function shade(c: readonly [number, number, number], f: number): [number, number, number, number] {
	return [c[0] * f, c[1] * f, c[2] * f, 255];
}

/**
 * Paints w*h logical pixels, each `scale` real pixels big, at (ox, oy).
 *
 * All textures of the demo are drawn at half resolution and doubled (`scale` 2), which
 * gives them their chunky pixel look. The area is replaced, not blended: pixels for which
 * `fn` returns null become fully transparent.
 *
 * @param ctx - The 2D context of the canvas to paint on.
 * @param ox - Left edge of the area on the canvas, in real pixels.
 * @param oy - Top edge of the area on the canvas, in real pixels.
 * @param w - Width of the area, in logical pixels.
 * @param h - Height of the area, in logical pixels.
 * @param scale - Edge length of a logical pixel, in real pixels.
 * @param fn - Returns the color of each logical pixel.
 */
function paint(
	ctx: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number, scale: number, fn: PixelFn
): void {
	// A new ImageData is transparent black; its `data` holds 4 bytes (RGBA) per pixel
	const img = ctx.createImageData(w * scale, h * scale);
	const d = img.data;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const c = fn(x, y);
			// Transparent pixel: leave it as it is
			if (!c) { continue; }
			for (let sy = 0; sy < scale; sy++) {
				for (let sx = 0; sx < scale; sx++) {
					// Write the color to each of the scale x scale real pixels: index =
					// (real row * real width + real column) * 4 bytes
					const i = ((y * scale + sy) * w * scale + x * scale + sx) * 4;
					d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] ?? 255;
				}
			}
		}
	}
	ctx.putImageData(img, ox, oy);
}

/**
 * Creates an empty Phaser canvas texture: a texture whose source is a canvas that can be
 * drawn on. After drawing, `tex.refresh()` has to be called, which uploads the canvas to
 * the GPU; the Diorama plugin then finds the texture under its key like a loaded image
 * (as a tileset of a level layer, an AnimationSheet or through `diorama.image(key)`).
 *
 * @param scene - Any scene; textures belong to the game, not to the scene.
 * @param key - The texture key to register. It must not be in use yet.
 * @param width - Width of the canvas, in pixels.
 * @param height - Height of the canvas, in pixels.
 *
 * @returns The texture and the 2D context of its canvas.
 */
function canvasTexture(scene: Phaser.Scene, key: string, width: number, height: number) {
	const tex = scene.textures.createCanvas(key, width, height)!;
	return { tex, ctx: tex.getContext() };
}

// ---------------------------------------------------------------------------
// World tiles: 8 tiles of 64px (32 logical pixels), 4 per row
// Each tile below is a PixelFn for a 32 x 32 area. A tile is repeated across the level,
// so the patterns (bricks, slabs, planks) have periods that divide the tile size.

/**
 * Wall tile: red bricks in a running bond. Bricks are 16 x 8 pixels, every other row is
 * shifted by half a brick; each brick has its own brightness.
 */
const brick: PixelFn = (x, y) => {
	// The row of bricks, and the x position within a brick (odd rows are shifted by 8)
	const row = y >> 3;
	const bx = (x + (row % 2 ? 8 : 0)) % 16;
	// Mortar: the top line of every row and the left line of every brick
	if (y % 8 === 0 || bx === 0) { return [58, 50, 46]; }
	// One random value per brick for its shade, plus a little noise per pixel
	const id = hash((x + (row % 2 ? 8 : 0)) >> 4, row, 7);
	return shade([128, 72, 52], 0.78 + id * 0.36 + hash(x, y, 1) * 0.1);
};

/**
 * Floor tile: grey stone slabs of 16 x 16 pixels with dark joints. Each slab has its own
 * brightness, with a little noise per pixel.
 */
const floor: PixelFn = (x, y) => {
	if (x % 16 === 0 || y % 16 === 0) { return [44, 47, 54]; }
	const v = 0.85 + hash(x >> 4, y >> 4, 3) * 0.2 + hash(x, y, 2) * 0.1;
	return shade([92, 97, 108], v);
};

/**
 * Ceiling tile: dark wooden planks, 8 pixels wide, with gaps between them and a few
 * darker knots. Each plank has its own brightness.
 */
const ceiling: PixelFn = (x, y) => {
	if (x % 8 === 0) { return [30, 24, 20]; }
	// About 7% of the 8 x 4 pixel blocks are knots, drawn 30% darker
	const knot = hash(x >> 3, y >> 2, 9) > 0.93 ? 0.7 : 1;
	return shade([70, 54, 42], (0.8 + hash(x >> 3, 0, 5) * 0.3 + hash(x, y, 4) * 0.08) * knot);
};

/**
 * Floor tile: a metal grate. Bars every 4 pixels in both directions over a dark pit.
 */
const grate: PixelFn = (x, y) => {
	if (x % 4 === 0 || y % 4 === 0) { return shade([74, 76, 86], 0.9 + hash(x, y, 6) * 0.2); }
	return [22, 23, 28];
};

/**
 * Wall tile: the brick wall, overgrown with patches of moss. The patches come from noise
 * in blocks of 4 x 4 pixels mixed with noise per pixel, which frays their edges.
 */
const mossy: PixelFn = (x, y) => {
	const moss = hash(x >> 2, y >> 2, 11) * 0.7 + hash(x, y, 12) * 0.3;
	return moss > 0.55 ? shade([58, 112, 50], 0.7 + hash(x, y, 13) * 0.5) : brick(x, y);
};

/**
 * Wall tile: a riveted metal panel with a glowing rune. The level animates this tile by
 * cycling through three versions with a different glow (see `createTiles()`).
 *
 * @param glow - Brightness of the rune, 0..1.
 *
 * @returns The PixelFn of the panel with this glow.
 */
function rune(glow: number): PixelFn {
	return (x, y) => {
		// Distance to the nearest edge of the tile: a dark frame of 2 pixels
		const edge = Math.min(x, y, 31 - x, 31 - y);
		if (edge < 2) { return [34, 36, 46]; }
		// The rune, around the center of the tile. dx + dy is the Manhattan distance,
		// whose contour lines are diamonds: a diamond ring, a dot in the middle and a
		// vertical bar above and below it.
		const dx = Math.abs(x - 15.5), dy = Math.abs(y - 15.5);
		const d = dx + dy;
		const glyph = (d > 8 && d < 11) || d < 3 || (dx < 1 && dy < 13 && dy > 5);
		if (glyph) { return shade([90, 225, 255], glow); }
		// The panel itself, with a bright rivet in each corner
		const rivet = (x === 4 || x === 27) && (y === 4 || y === 27);
		return shade([62, 66, 84], (rivet ? 1.5 : 0.9) + hash(x, y, 8) * 0.15);
	};
}

/**
 * Creates the texture 'tiles': the tileset of the dungeon levels, 256 x 128 pixels with
 * 8 tiles of 64 pixels, 4 per row. Level layers refer to it through `tilesetName` and use
 * 1-based tile numbers (see `TILE`): 1 floor, 2 brick, 3 ceiling, 4-6 the rune panel at
 * three glow levels, 7 mossy brick, 8 grate. Only tile 4 is placed in a level; 5 and 6
 * are the further frames of its tile animation (`world.backgroundAnims`).
 *
 * @param scene - The scene whose Texture Manager the texture is added to.
 */
export function createTiles(scene: Phaser.Scene): void {
	const { tex, ctx } = canvasTexture(scene, 'tiles', 256, 128);
	const tiles = [floor, brick, ceiling, rune(0.45), rune(0.72), rune(1), mossy, grate];
	// Tile i goes to column i % 4 and row i >> 2 of the sheet: 32 logical pixels, doubled
	tiles.forEach((fn, i) => paint(ctx, (i % 4) * 64, (i >> 2) * 64, 32, 32, 2, fn));
	// Upload the finished canvas to the GPU
	tex.refresh();
}

// ---------------------------------------------------------------------------
// A second, industrial tileset with the same layout as 'tiles': steel
// plating, pipes, girders, warning lights, hazard stripes and vents.

/** Base color of the steel floor plates, as [red, green, blue]. */
const STEEL_BLUE = [84, 92, 106] as const;

/**
 * Industrial floor tile (takes the place of `floor`): steel plates of 16 x 16 pixels with
 * dark seams, a bright bolt in each corner and a diamond tread pattern.
 */
const plateFloor: PixelFn = (x, y) => {
	const px = x % 16, py = y % 16;
	// Seams between the plates, then the four bolts of each plate
	if (px === 0 || py === 0) { return [34, 38, 46]; }
	if ((px === 2 || px === 14) && (py === 2 || py === 14)) { return [150, 158, 172]; }
	// Diamond tread pattern
	const tread = (x + y) % 6 === 0 || (x - y + 32) % 6 === 0;
	return shade(STEEL_BLUE, (tread ? 1.14 : 0.9) + hash(x, y, 101) * 0.1 + hash(x >> 4, y >> 4, 102) * 0.1);
};

/**
 * Industrial wall tile (takes the place of `brick`): bolted panels with a grey and a
 * copper pipe running down in front of them.
 */
const pipeWall: PixelFn = (x, y) => {
	// Two vertical pipes in front of bolted panels
	// Each pipe is 5 pixels wide; the factors shade it from left to right so that it
	// looks round. Every 16 pixels a dark clamp holds it.
	if (x >= 5 && x <= 9) {
		const clamp = y % 16 === 3 || y % 16 === 4;
		return shade(clamp ? [60, 64, 74] : [128, 136, 150], [0.7, 1.05, 1.3, 1, 0.65][x - 5]);
	}
	if (x >= 21 && x <= 25) {
		const clamp = y % 16 === 11 || y % 16 === 12;
		return shade(clamp ? [60, 64, 74] : [168, 104, 62], [0.7, 1.05, 1.3, 1, 0.65][x - 21]);
	}
	// The panels behind: seams, a rivet in each corner, and some darker rust stains
	if (y % 16 === 0 || x === 0 || x === 15 || x === 16) { return [30, 34, 42]; }
	if ((x % 16 === 2 || x % 16 === 13) && (y % 16 === 2 || y % 16 === 13)) { return [132, 140, 154]; }
	const rust = hash(x >> 1, y >> 2, 104) > 0.9 ? 0.75 : 1;
	return shade([66, 72, 86], (0.88 + hash(x, y, 103) * 0.14) * rust);
};

/**
 * Industrial ceiling tile (takes the place of `ceiling`): a steel frame with cross
 * bracing in front of a dark void.
 */
const girderCeiling: PixelFn = (x, y) => {
	const edge = Math.min(x, y, 31 - x, 31 - y);
	// The frame: 3 pixels, dark outside and with a highlight next to it, like a bevel
	if (edge < 3) { return shade([92, 98, 112], edge === 0 ? 0.6 : edge === 1 ? 1.15 : 0.9); }
	// Cross bracing
	if (Math.abs(x - y) < 2 || Math.abs(x + y - 31) < 2) { return shade([78, 84, 98], 0.9 + hash(x, y, 105) * 0.15); }
	return shade([28, 31, 40], 0.85 + hash(x, y, 106) * 0.3);
};

/**
 * Industrial wall tile (takes the place of `rune`, so it is animated the same way): a
 * panel with a round orange warning light.
 *
 * @param glow - Brightness of the light, 0..1.
 *
 * @returns The PixelFn of the panel with this glow.
 */
function warningLight(glow: number): PixelFn {
	return (x, y) => {
		const edge = Math.min(x, y, 31 - x, 31 - y);
		if (edge < 2) { return [30, 33, 40]; }
		// Distance to the center of the tile: the lamp (with a hotter core) and a dark
		// ring around it as its socket
		const d = Math.hypot(x - 15.5, y - 15.5);
		if (d < 5) { return shade([255, 120, 50], glow * (d < 2.5 ? 1.15 : 1)); }
		if (d < 7) { return [40, 43, 52]; }
		// A grille behind the lamp
		if (y % 4 === 0 && edge > 3) { return [44, 48, 58]; }
		return shade([70, 76, 90], 0.9 + hash(x, y, 107) * 0.14);
	};
}

/**
 * Industrial wall tile (takes the place of `mossy`): a panel with rust stains and a band
 * of diagonal yellow and black hazard stripes.
 */
const hazardPanel: PixelFn = (x, y) => {
	// The band, with a dark line above and below; (x + y) gives diagonal stripes
	if (y >= 11 && y <= 20) {
		if (y === 11 || y === 20) { return [28, 28, 30]; }
		return (x + y) % 8 < 4 ? shade([226, 180, 40], 0.9 + hash(x, y, 108) * 0.15) : [30, 30, 34];
	}
	if (x % 16 === 0 || y === 0 || y === 31) { return [30, 34, 42]; }
	const rust = hash(x >> 2, y >> 1, 109) > 0.82;
	return rust ? shade([118, 70, 46], 0.8 + hash(x, y, 110) * 0.3) : shade([72, 78, 92], 0.9 + hash(x, y, 111) * 0.14);
};

/**
 * Industrial floor tile (takes the place of `grate`): a framed ventilation grille with
 * horizontal slats.
 */
const ventFloor: PixelFn = (x, y) => {
	const edge = Math.min(x, y, 31 - x, 31 - y);
	if (edge < 2) { return shade([96, 102, 116], edge ? 1 : 0.6); }
	return y % 4 < 2 ? [16, 18, 24] : shade([78, 84, 98], 0.9 + hash(x, y, 112) * 0.15);
};

/**
 * Creates the texture 'tiles-industrial': a second tileset with exactly the layout of
 * 'tiles', so the tile numbers of `TILE` and the tile animation work with either. A level
 * selects it with `LevelSource.tileset` (see `buildLevel()` in level.ts).
 *
 * @param scene - The scene whose Texture Manager the texture is added to.
 */
export function createIndustrialTiles(scene: Phaser.Scene): void {
	const { tex, ctx } = canvasTexture(scene, 'tiles-industrial', 256, 128);
	const tiles = [
		plateFloor, pipeWall, girderCeiling, warningLight(0.35), warningLight(0.7), warningLight(1), hazardPanel, ventFloor
	];
	tiles.forEach((fn, i) => paint(ctx, (i % 4) * 64, (i >> 2) * 64, 32, 32, 2, fn));
	tex.refresh();
}

/**
 * Tile numbers (one based, as used in map data). They are positions in the tilesets
 * created above. `RUNE` is the first of three animation frames (tiles 4, 5 and 6); the
 * World animates it with zero based frame numbers, hence `TILE.RUNE - 1` there.
 */
export const TILE = { FLOOR: 1, BRICK: 2, CEILING: 3, RUNE: 4, MOSSY: 7, GRATE: 8 } as const;

// ---------------------------------------------------------------------------
// Light palette: the top left pixel of each 64px cell (the level's tilesize)
// is a light color. 8 brightness levels, from dim to fully lit.
// This is how the plugin's LightMap reads the tileset of a `light` layer: tile number n
// of the layer tints its level tile with the color of the n-th cell.

/**
 * Number of brightness levels in the 'lights' texture. The `light` layer of a level holds
 * tile numbers from 1 (darkest) to this value (fully lit).
 */
export const LIGHT_LEVELS = 8;

/**
 * Creates the texture 'lights', the palette of the `light` level layer: a row of
 * `LIGHT_LEVELS` cells of 64 x 64 pixels in shades of grey, from 30% to 100% brightness.
 *
 * @param scene - The scene whose Texture Manager the texture is added to.
 */
export function createLights(scene: Phaser.Scene): void {
	const { tex, ctx } = canvasTexture(scene, 'lights', LIGHT_LEVELS * 64, 64);
	for (let level = 0; level < LIGHT_LEVELS; level++) {
		// The darkest level still lets 30% of the texture color through. Only the top
		// left pixel of a cell counts, but filling the whole cell is just as easy.
		const c = Math.round(255 * (0.3 + (0.7 * level) / (LIGHT_LEVELS - 1)));
		ctx.fillStyle = `rgb(${c},${c},${c})`;
		ctx.fillRect(level * 64, 0, 64, 64);
	}
	tex.refresh();
}

// ---------------------------------------------------------------------------
// Sky panorama (wraps around horizontally) and the door

/**
 * Creates the texture 'sky': a night panorama of 1024 x 256 pixels with a moon, stars and
 * mountains on the horizon. It is used as the image of the plugin's `Sky`
 * (`world.sky = new Sky(diorama.image('sky'))`), which wraps it around the view
 * horizontally and shows it wherever a level has no ceiling.
 *
 * @param scene - The scene whose Texture Manager the texture is added to.
 */
export function createSky(scene: Phaser.Scene): void {
	const w = 512, h = 128;
	const { tex, ctx } = canvasTexture(scene, 'sky', w * 2, h * 2);
	paint(ctx, 0, 0, w, h, 2, (x, y) => {
		// 0 at the top of the image, 1 at the bottom
		const t = y / h;
		// Jagged mountains on the horizon; the profile is periodic so the panorama wraps
		const a = (x / w) * Math.PI * 2;
		const ridge = h * 0.78 - Math.abs(Math.sin(a * 3)) * 14 - Math.abs(Math.sin(a * 7 + 1)) * 8 - hash(x >> 2, 0, 71) * 3;
		// Below the ridge line: the dark silhouette of the mountains
		if (y > ridge) { return shade([16, 20, 36], 0.7 + hash(x, y, 72) * 0.3); }
		// The moon: a disc with a few darker craters (noise in blocks of 2 x 2 pixels)
		const moon = Math.hypot(x - 120, y - 30);
		if (moon < 11) { return hash(x >> 1, y >> 1, 73) > 0.8 ? [200, 205, 215] : [236, 238, 228]; }
		// Stars: about one pixel in 300, bluish white, each with its own brightness
		if (hash(x, y, 70) > 0.9965) { const s = 150 + hash(x, y, 74) * 105; return [s, s, 255]; }
		// The sky itself: a gradient from dark blue at the top to a lighter horizon
		return [12 + t * 70, 14 + t * 34, 40 + t * 70];
	});
	tex.refresh();
}

/**
 * Creates the texture 'door' (64 x 64 pixels): a two-winged steel door with a dark frame,
 * a seam in the middle, a brass band across each wing and two rows of rivets. The Door
 * entities show it on an upright quad.
 *
 * @param scene - The scene whose Texture Manager the texture is added to.
 */
export function createDoor(scene: Phaser.Scene): void {
	const { tex, ctx } = canvasTexture(scene, 'door', 64, 64);
	paint(ctx, 0, 0, 32, 32, 2, (x, y) => {
		const edge = Math.min(x, y, 31 - x, 31 - y);
		if (edge < 2) { return [40, 42, 52]; }
		// The gap between the two wings
		if (x === 15 || x === 16) { return [28, 30, 38]; }
		// The brass band, left open around the gap
		if (y > 13 && y < 18 && (x < 13 || x > 18)) { return shade([210, 170, 60], 0.85 + hash(x, y, 80) * 0.3); }
		const rivet = (x % 9 === 4) && (y === 5 || y === 26);
		return shade([96, 104, 122], (rivet ? 1.45 : 0.9) + hash(x, y >> 1, 81) * 0.16);
	});
	tex.refresh();
}

// ---------------------------------------------------------------------------
// Sprites

/**
 * A strip of `frames` frames, each `size` logical pixels (2 real pixels per logical pixel).
 *
 * Creates a sprite sheet texture with all frames in one row. The plugin addresses the
 * frames through an `AnimationSheet(key, frameSize)` with frame numbers counting from 0
 * at the left; the frame size there is in real pixels, i.e. `size * 2`.
 *
 * @param scene - The scene whose Texture Manager the texture is added to.
 * @param key - The texture key to register.
 * @param frames - Number of frames.
 * @param size - Width and height of a frame, in logical pixels.
 * @param fn - Returns the PixelFn that paints the frame with the given number (0-based).
 * Pixels for which it returns null stay transparent.
 */
function strip(scene: Phaser.Scene, key: string, frames: number, size: number, fn: (frame: number) => PixelFn): void {
	const { tex, ctx } = canvasTexture(scene, key, frames * size * 2, size * 2);
	for (let f = 0; f < frames; f++) {
		paint(ctx, f * size * 2, 0, size, size, 2, fn(f));
	}
	tex.refresh();
}

/**
 * Creates the sprite sheets of the dungeon games (first person shooter and crawler):
 * 'wisp' (6 frames of 32 pixels), 'portal' (8 x 32), 'bolt' (4 x 16), 'bullet' (2 x 8),
 * 'missile' (2 x 16), 'spark' (4 x 8), 'explosion' (6 x 32) and 'pickups' (2 x 16). The
 * entity classes refer to them with AnimationSheets of these frame sizes.
 *
 * @param scene - The scene whose Texture Manager the textures are added to.
 */
export function createSprites(scene: Phaser.Scene): void {
	// The wisp: a hovering ball of light with a flickering crown
	strip(scene, 'wisp', 6, 16, f => (x, y) => {
		const cx = 7.5, cy = 9;
		// The body pulses: its radius swings by half a pixel over the 6 frames
		const r = 5.2 + Math.sin((f / 6) * Math.PI * 2) * 0.5;
		const d = Math.hypot(x - cx, y - cy);
		if (d < r) {
			// Two dark eyes, then three shades from a white core to a violet rim
			if ((x === 5 || x === 10) && (y === 8 || y === 9)) { return [28, 8, 48]; }
			return d < 2.3 ? [255, 240, 255] : d < 4 ? [240, 140, 255] : [168, 70, 222];
		}
		// The crown: a flame of random height above each column of the body, different
		// in every frame
		const flame = 1 + hash(x, f, 21) * 4;
		if (Math.abs(x - cx) < r - 1 && y < cy && y > cy - r - flame) {
			return hash(x, y + f, 22) > 0.4 ? [255, 130, 255] : [196, 90, 240];
		}
		return null;
	});

	// Spawn portal: a growing ring that fills up
	strip(scene, 'portal', 8, 16, f => (x, y) => {
		const d = Math.hypot(x - 7.5, y - 7.5);
		// A ring that grows with the frame number; from frame 4 on its inside fills up
		// with more and more random pixels
		const r = 1.5 + f * 0.8;
		if (d < r && d > r - 1.6) { return [140, 240, 255]; }
		if (d < r - 1.6 && f > 3 && hash(x, y, 30 + f) < (f - 3) / 5) { return [240, 160, 255]; }
		return null;
	});

	// The player's projectile
	strip(scene, 'bolt', 4, 8, f => (x, y) => {
		const dx = Math.abs(x - 3.5), dy = Math.abs(y - 3.5);
		if (dx < 1 && dy < 1) { return [255, 255, 255]; }
		// A four-pointed star around a white core: a "+" on even frames and an "x" on
		// odd ones, so the bolt seems to spin
		const arm = f % 2 ? Math.abs(dx - dy) < 1 && dx < 3.6 : (dx < 1 || dy < 1) && dx + dy < 4;
		return arm ? (dx + dy < 2.5 ? [255, 240, 140] : [255, 170, 60]) : null;
	});

	// Machine gun / shotgun tracer
	strip(scene, 'bullet', 2, 4, f => (x, y) => {
		const d = Math.abs(x - 1.5) + Math.abs(y - 1.5);
		return d < 1.5 ? [255, 250, 210] : d < 2.5 && f === 0 ? [255, 190, 80] : null;
	});

	// Homing missile with a flickering exhaust
	strip(scene, 'missile', 2, 8, f => (x, y) => {
		const d = Math.hypot(x - 3.5, y - 3.5);
		if (d < 2) { return [230, 232, 240]; }
		if (d < 3) { return [200, 54, 48]; }
		return d < 4 && hash(x, y, 90 + f) > 0.45 ? [255, 180, 60] : null;
	});

	// Particles
	strip(scene, 'spark', 4, 4, f => (x, y) => {
		// One color per frame, from bright to dark violet; a 4 x 4 square without its
		// corners. The Spark entity picks one of the frames at random.
		const c: [number, number, number][] = [[255, 200, 255], [230, 120, 255], [170, 70, 222], [110, 50, 160]];
		return (x === 0 || x === 3) && (y === 0 || y === 3) ? null : [...c[f], 255];
	});

	strip(scene, 'explosion', 6, 16, f => (x, y) => {
		const d = Math.hypot(x - 7.5, y - 7.5);
		// An expanding ring that gets thinner, breaks up (random holes from frame 3 on)
		// and cools down from white over orange to red
		const r = 2 + f * 1.1;
		if (d > r || d < r - 2.6 + f * 0.25) { return null; }
		if (f > 2 && hash(x, y, 40 + f) < (f - 2) * 0.22) { return null; }
		return f < 2 ? [255, 250, 220] : f < 4 ? [255, 180, 70] : [220, 80, 40];
	});

	// Pickups / HUD icons: frame 0 = heart, frame 1 = crystal
	// The shapes are drawn as 8 x 8 character maps (X = pixel set) and colored with three
	// shades each: light at the top left, dark at the bottom right
	const shapes = [
		['.XX..XX.', 'XXXXXXXX', 'XXXXXXXX', 'XXXXXXXX', '.XXXXXX.', '..XXXX..', '...XX...', '........'],
		['...XX...', '..XXXX..', '.XXXXXX.', 'XXXXXXXX', 'XXXXXXXX', '.XXXXXX.', '..XXXX..', '...XX...']
	];
	const palettes: [number, number, number][][] = [
		[[255, 120, 130], [225, 50, 70], [150, 25, 45]],
		[[200, 250, 255], [90, 215, 255], [40, 120, 200]]
	];
	strip(scene, 'pickups', 2, 8, f => (x, y) => {
		if (shapes[f][y][x] !== 'X') { return null; }
		const p = palettes[f];
		return x + y < 5 ? [...p[0], 255] : x + y > 9 ? [...p[2], 255] : [...p[1], 255];
	});
}

/**
 * Sprites of the shoot 'em up demo: everything is seen from the side. The sheets of the
 * other examples that share these graphics are created here as well: 'hero' for the
 * top-down arena and 'ship-rear' for the rail shooter. Creates 'ship' (2 frames of 32
 * pixels), 'hero' (2 x 32), 'ship-rear' (3 x 32), 'turret' (1 x 32), 'worm' (2 x 32),
 * 'pod' (2 x 16), 'ray' (1 x 32), 'capsule' (3 x 16) and 'orb' (2 x 12).
 *
 * @param scene - The scene whose Texture Manager the textures are added to.
 */
export function createShmupSprites(scene: Phaser.Scene): void {
	// The player's ship, flying to the right; 2 frames of exhaust flicker
	strip(scene, 'ship', 2, 16, f => (x, y) => {
		// In this order: exhaust flame (longer in frame 1), cockpit window, the tapered
		// hull with a light top and a dark belly, tail fin, lower wing
		if (x <= 2 + f && y >= 7 && y <= 9 && hash(x, y, 95 + f) > 0.25) {
			return x < 1 + f ? [255, 150, 40] : [255, 230, 120];
		}
		if (x >= 8 && x <= 10 && y >= 6 && y <= 7) { return [110, 225, 255]; }
		if (y >= 6 && y <= 10 && x >= 3 && x <= 13.5 - Math.abs(y - 8) * 1.6) {
			return shade([176, 182, 198], y < 8 ? 1.1 : y > 8 ? 0.72 : 0.95);
		}
		if (y >= 3 && y <= 5 && x >= 3 && x - 3 <= y - 2) { return [205, 60, 54]; }
		if (y >= 11 && y <= 12 && x >= 4 && x <= 9 - (y - 11) * 2) { return [92, 96, 112]; }
		return null;
	});

	// The hero of the top-down arena: a little robot, 2 frames of walking
	strip(scene, 'hero', 2, 16, f => (x, y) => {
		const dx = Math.abs(x - 7.5);
		if (y >= 2 && y <= 6 && dx < 3) {
			if (y === 4 && dx < 2.2) { return [110, 225, 255]; } // Visor
			return shade([176, 182, 198], y < 4 ? 1.1 : 0.85);
		}
		if (y === 1 && dx < 0.6) { return [205, 60, 54]; } // Antenna
		if (y >= 7 && y <= 11 && dx < 4) { return shade([205, 60, 54], dx > 2.6 ? 0.7 : y < 9 ? 1.1 : 0.9); }
		if (y >= 8 && y <= 10 && dx >= 4 && dx < 5.5) { return [140, 146, 162]; } // Arms
		// Legs take turns
		const left = x < 7.5;
		if (y >= 12 && y <= (left === (f === 0) ? 14 : 13) && dx > 0.6 && dx < 3) { return [92, 96, 112]; }
		return null;
	});

	// The same ship seen from behind, for the rail shooter: banking left, level, banking right
	strip(scene, 'ship-rear', 3, 16, f => (x, y) => {
		// Bank angle of the frame: -0.38, 0 or +0.38 radians. (rx, ry) is the pixel
		// position rotated around the center of the ship by that angle, so the same
		// shape tests below draw the ship tilted.
		const a = (f - 1) * 0.38, c = Math.cos(a), s = Math.sin(a);
		const dx = x - 7.5, dy = y - 8.5;
		const rx = dx * c + dy * s, ry = -dx * s + dy * c;
		// Engine glow, tail fin, the oval fuselage, and the wings with red tips
		if (Math.abs(rx) < 1.3 && ry > 0.2 && ry < 2.4) { return ry < 1.4 ? [255, 240, 170] : [255, 150, 50]; }
		if (Math.abs(rx) < 0.9 && ry < -1.5 && ry > -6) { return [205, 60, 54]; }
		if ((rx / 2.7) ** 2 + (ry / 3.3) ** 2 < 1) { return shade([176, 182, 198], ry < -0.5 ? 1.12 : 0.78); }
		if (Math.abs(ry) < 1.1 && Math.abs(rx) < 7.6) {
			return Math.abs(rx) > 6 ? [205, 60, 54] : shade([150, 156, 172], ry < 0 ? 1.1 : 0.75);
		}
		return null;
	});

	// A ground turret: a dome with a barrel pointing up and to the left
	strip(scene, 'turret', 1, 16, () => (x, y) => {
		// Base plate, dome (lit from the left) and the barrel, a slanted line
		if (y >= 13) { return shade([70, 74, 90], 0.8 + hash(x, y, 97) * 0.3); }
		if (Math.hypot(x - 8, y - 13) < 6) { return shade([132, 138, 156], x < 8 ? 1.1 : 0.8); }
		if (y >= 3 && y <= 8 && Math.abs(x - (2 + (y - 3) * 0.8)) < 1.4) { return [60, 64, 78]; }
		return null;
	});

	// The worm: frame 0 = head (facing left), frame 1 = an armoured body segment
	strip(scene, 'worm', 2, 16, f => (x, y) => {
		const d = Math.hypot(x - 7.5, y - 7.5);
		if (f === 0) {
			if (d > 7.2) { return null; }
			// Jaws open to the left
			if (x < 6 && Math.abs(y - 7.5) < (6 - x) * 0.55) { return x > 3 ? [120, 20, 30] : null; }
			if (Math.hypot(x - 8, y - 4.5) < 1.6) { return [255, 230, 90]; }
			if (x < 7 && (y === 5 || y === 10) && x % 2 === 0) { return [235, 235, 225]; }
			return shade([96, 150, 84], d > 6 ? 0.6 : y < 7 ? 1.15 : 0.85);
		}
		// Body segment: a disc with a dark outline and a light stripe down the middle
		if (d > 6.6) { return null; }
		if (d > 5.4) { return [38, 52, 40]; }
		if (Math.abs(x - 7.5) < 1) { return [150, 158, 150]; }
		return shade([74, 118, 70], y < 6 ? 1.2 : y > 9 ? 0.7 : 0.95);
	});

	// An "option": a glowing pod that follows the ship
	strip(scene, 'pod', 2, 8, f => (x, y) => {
		const d = Math.hypot(x - 3.5, y - 3.5);
		if (d < 1.4) { return [255, 250, 220]; }
		if (d < 2.8) { return f ? [255, 190, 70] : [255, 160, 50]; }
		return d < 3.7 && (x + y + f) % 2 === 0 ? [230, 100, 30] : null;
	});

	// One segment of the reflecting laser; it is rotated to its flight direction
	strip(scene, 'ray', 1, 16, () => (x, y) => {
		if (y === 7 || y === 8) { return [235, 255, 255]; }
		return (y === 6 || y === 9) && x > 0 && x < 15 ? [70, 200, 255] : null;
	});

	// Capsules: 0 = power (diamond), 1 = option (ring), 2 = laser (cross)
	strip(scene, 'capsule', 3, 8, f => (x, y) => {
		const dx = Math.abs(x - 3.5), dy = Math.abs(y - 3.5);
		const d = Math.hypot(dx, dy);
		if (d > 4.2) { return null; }
		// A disc in the color of the capsule type: a bright rim, a dark inside and the
		// white symbol on it
		const colors: [number, number, number][] = [[255, 220, 70], [255, 140, 50], [80, 210, 255]];
		const symbol = f === 0 ? dx + dy < 2.2 : f === 1 ? d > 1.2 && d < 2.6 : Math.abs(dx - dy) < 0.8 && d < 3;
		if (symbol) { return [255, 255, 255]; }
		return d > 3.3 ? [...colors[f], 255] : shade(colors[f], 0.45);
	});

	// Enemy shot
	strip(scene, 'orb', 2, 6, f => (x, y) => {
		const d = Math.hypot(x - 2.5, y - 2.5);
		return d < 1.3 ? [255, 240, 230] : d < 2.6 ? (f ? [255, 110, 90] : [255, 70, 120]) : null;
	});
}

// ---------------------------------------------------------------------------
// HUD graphics

/**
 * Creates the graphics of the first person shooter's HUD: the weapon sprite sheets
 * 'caster', 'machinegun', 'shotgun', 'launcher' and 'chainsaw' (3 frames of 96 pixels
 * each: 0 = idle, 1 and 2 = firing), the damage indicator 'damage' (160 x 120) and the
 * 'crosshair' (16 x 16). The weapons are drawn the way the player sees them in its
 * hands, pointing up into the screen, and are shown by HudTiles (see Weapon.ts and
 * GameHud.ts).
 *
 * @param scene - The scene whose Texture Manager the textures are added to.
 */
export function createHudGraphics(scene: Phaser.Scene): void {
	// The weapon: a caster staff. Frame 0 = idle, 1 + 2 = firing
	strip(scene, 'caster', 3, 48, f => (x, y) => {
		// The orb at the tip: it swells when firing, and is white hot in frame 1
		const orbR = [6.5, 10, 8][f];
		const d = Math.hypot(x - 23.5, y - 13);
		if (d < orbR) {
			if (f === 1) { return d < 6 ? [255, 255, 255] : [190, 245, 255]; }
			return d < 2.5 ? [240, 255, 255] : d < orbR - 2 ? [90, 215, 255] : [40, 120, 200];
		}
		// Prongs holding the orb
		const px = Math.abs(x - 23.5);
		if (y > 8 && y < 24 && px > 7.5 && px < 10.5) { return shade([150, 120, 70], 0.8 + hash(x, y, 50) * 0.3); }
		if (y >= 21 && y < 25 && px < 10.5) { return shade([150, 120, 70], 0.9 + hash(x, y, 51) * 0.2); }
		// Shaft, wider towards the bottom
		const half = 3 + (y - 24) * 0.12;
		if (y >= 25 && px < half) {
			const band = y % 9 === 0 ? 0.6 : 1;
			return shade([96, 66, 44], (px < half - 2 ? 1.1 : 0.75) * band + hash(x, y, 52) * 0.12);
		}
		return null;
	});

	// The other weapons are built from simple boxes: [x1, y1, x2, y2, color].
	// Frame 0 = idle, 1 + 2 = firing (with `flash` boxes and `shift` applied).
	// `body` boxes are drawn in order, later ones over earlier ones. `flash` boxes (the
	// muzzle fire) are only drawn in the firing frames, on top of everything. `teeth` is
	// an optional test for extra light pixels that may depend on the frame.
	type Box = [number, number, number, number, readonly [number, number, number]];
	const STEEL = [112, 118, 132] as const, DARK = [52, 55, 66] as const, WOOD = [110, 72, 44] as const;
	const RED = [200, 54, 48] as const, FIRE = [255, 226, 130] as const, HOT = [255, 250, 235] as const;

	const boxWeapon = (key: string, body: Box[], flash: Box[], teeth?: (x: number, y: number, f: number) => boolean): void => {
		strip(scene, key, 3, 48, f => (x, y) => {
			if (f > 0) {
				for (const [x1, y1, x2, y2, c] of flash) {
					// In the first firing frame the fire is a pixel bigger to the left,
					// the right and the top
					const grow = f === 1 ? 1 : 0;
					if (x >= x1 - grow && x <= x2 + grow && y >= y1 - grow && y <= y2) { return [c[0], c[1], c[2], 255]; }
				}
			}
			if (teeth?.(x, y, f)) { return [228, 230, 236, 255]; }
			// Find the topmost box at this pixel: search from the last one backwards
			for (let i = body.length - 1; i >= 0; i--) {
				const [x1, y1, x2, y2, c] = body[i];
				if (x >= x1 && x <= x2 && y >= y1 && y <= y2) {
					// Dark side edges and a highlight next to the left edge give the
					// box some volume; the noise is seeded differently per weapon
					const edge = x === x1 || x === x2 ? 0.72 : x === x1 + 1 ? 1.2 : 1;
					return shade(c, edge * (0.92 + hash(x, y, key.length) * 0.16));
				}
			}
			return null;
		});
	};

	boxWeapon('machinegun',
		[[19, 22, 28, 47, STEEL], [21, 8, 26, 22, DARK], [22, 4, 25, 8, STEEL], [16, 30, 19, 40, DARK], [28, 26, 33, 36, DARK], [20, 34, 27, 36, DARK]],
		[[21, 0, 26, 4, FIRE], [23, 1, 24, 3, HOT]]);

	boxWeapon('shotgun',
		[[17, 30, 30, 47, WOOD], [18, 8, 22, 30, STEEL], [25, 8, 29, 30, STEEL], [17, 20, 30, 23, DARK], [19, 6, 21, 8, DARK], [26, 6, 28, 8, DARK]],
		[[16, 0, 23, 6, FIRE], [24, 0, 31, 6, FIRE], [19, 2, 20, 5, HOT], [27, 2, 28, 5, HOT]]);

	boxWeapon('launcher',
		[[16, 18, 31, 47, STEEL], [14, 12, 33, 18, DARK], [18, 14, 29, 16, RED], [31, 26, 36, 38, DARK], [16, 28, 31, 30, DARK], [16, 38, 31, 40, DARK]],
		[[17, 4, 30, 12, FIRE], [21, 6, 26, 10, HOT]]);

	boxWeapon('chainsaw',
		[[14, 30, 33, 47, RED], [18, 34, 29, 40, DARK], [20, 4, 27, 30, STEEL], [22, 6, 25, 28, DARK], [10, 36, 14, 44, DARK]],
		[],
		// Teeth along both edges of the blade; they move while the saw runs
		(x, y, f) => (x === 19 || x === 28) && y >= 4 && y < 30 && (y + f * 2) % 4 < 2);

	// Damage indicator: dithered red towards the edges. Pixels are fully
	// opaque (the renderer discards translucent texels); the fade happens
	// through the quad's alpha.
	const { tex, ctx } = canvasTexture(scene, 'damage', 160, 120);
	paint(ctx, 0, 0, 80, 60, 2, (x, y) => {
		// Normalized distance from the center: 1 at the middle of each edge. The
		// probability of a red pixel rises from 0 at r = 0.72 towards the corners.
		const r = Math.hypot((x - 39.5) / 40, (y - 29.5) / 30);
		return hash(x, y, 60) < (r - 0.72) * 1.6 ? [200 + hash(x, y, 61) * 55, 20, 24] : null;
	});
	tex.refresh();

	// A tiny crosshair
	// (four short lines around an empty center; the HUD draws it 70% opaque)
	const cross = canvasTexture(scene, 'crosshair', 16, 16);
	paint(cross.ctx, 0, 0, 8, 8, 2, (x, y) => {
		const dx = Math.abs(x - 3.5), dy = Math.abs(y - 3.5);
		return (dx < 1 && dy > 1.5) || (dy < 1 && dx > 1.5) ? [255, 255, 255] : null;
	});
	cross.tex.refresh();
}
