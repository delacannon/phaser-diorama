/**
 * Tiles of the level editor: a default tileset that is painted at runtime, plus custom
 * tiles imported from an image. Both are packed into one atlas canvas with 64 px tiles,
 * 8 per row; tile numbers are 1-based as in the level layers (0 = no tile). The default
 * tiles always keep the numbers 1..DEFAULT_TILES.length, custom tiles follow.
 */

/** Edge length of a tile in the atlas, in pixels; also the tilesize of the levels. */
export const TILE_PX = 64;
/** Tiles per row of the atlas. */
export const ATLAS_COLS = 8;

type RGB = readonly [number, number, number];
type PixelFn = (x: number, y: number) => RGB;

/** Deterministic 2D hash, 0..1. */
function hash(x: number, y: number, seed = 0): number {
	let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const mul = (c: RGB, f: number): RGB => [c[0] * f, c[1] * f, c[2] * f];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Per pixel noise around 1 with the given amplitude. */
const grain = (x: number, y: number, seed: number, amp: number): number => 1 - amp / 2 + hash(x, y, seed) * amp;

/** One default tile: its name in the palette and its pixels (32 x 32 logical pixels). */
interface TileDef { name: string; fn: PixelFn }

const STONE: RGB = [112, 110, 104];
const BRICK: RGB = [150, 62, 48];
const WOOD: RGB = [128, 86, 50];
const GRASS: RGB = [70, 128, 52];
const METAL: RGB = [96, 106, 120];

/** The default tiles, in atlas order (tile number = index + 1). */
export const DEFAULT_TILES: TileDef[] = [
	{ name: 'Stone slabs', fn: (x, y) => {
		const edge = x % 16 === 0 || y % 16 === 0;
		const slab = hash(x >> 4, y >> 4, 1) * 0.25 + 0.85;
		return edge ? mul(STONE, 0.55) : mul(STONE, slab * grain(x, y, 2, 0.16));
	} },
	{ name: 'Wood planks', fn: (x, y) => {
		const row = y >> 3, off = (row * 11) % 32;
		const seam = y % 8 === 0 || (x + off) % 32 === 0;
		const tone = 0.85 + hash(row, (x + off) >> 5, 3) * 0.3;
		const ring = Math.sin((x + hash(row, 0, 4) * 40) * 0.6) * 0.06;
		return seam ? mul(WOOD, 0.45) : mul(WOOD, tone + ring);
	} },
	{ name: 'Grass', fn: (x, y) => {
		const blade = hash(x, y, 5);
		return blade > 0.92 ? mul(GRASS, 1.35) : mul(GRASS, 0.75 + hash(x >> 1, y >> 1, 6) * 0.35);
	} },
	{ name: 'Sand', fn: (x, y) => mul([196, 170, 116], grain(x, y, 7, 0.18) * (0.95 + Math.sin((x + y * 0.5) * 0.4) * 0.04)) },
	{ name: 'Red brick', fn: (x, y) => {
		const row = y >> 3, off = row % 2 ? 8 : 0;
		const mortar = y % 8 === 7 || (x + off) % 16 === 15;
		return mortar ? [150, 140, 130] : mul(BRICK, (0.8 + hash((x + off) >> 4, row, 8) * 0.35) * grain(x, y, 9, 0.12));
	} },
	{ name: 'Stone wall', fn: (x, y) => {
		const row = y >> 4, off = row % 2 ? 10 : 0;
		const joint = y % 16 === 0 || (x + off) % 20 === 0;
		return joint ? mul(STONE, 0.4) : mul(STONE, (0.75 + hash((x + off) / 20 | 0, row, 10) * 0.35) * grain(x, y, 11, 0.2));
	} },
	{ name: 'Metal plate', fn: (x, y) => {
		const rivet = (x % 16 === 3 || x % 16 === 12) && (y % 16 === 3 || y % 16 === 12);
		const edge = x % 16 === 0 || y % 16 === 0;
		const diamond = (x + y) % 6 === 0 || (x - y + 64) % 6 === 0;
		return rivet ? mul(METAL, 1.5) : edge ? mul(METAL, 0.55) : mul(METAL, diamond ? 1.1 : 0.92);
	} },
	{ name: 'Tech panel', fn: (x, y) => {
		const frame = x < 2 || y < 2 || x > 29 || y > 29;
		const light = y >= 22 && y <= 24 && x >= 6 && x <= 25;
		const vent = x >= 6 && x <= 25 && y >= 6 && y <= 16 && y % 3 === 0;
		if (light) { return [80, 220, 255]; }
		return frame ? [50, 56, 66] : vent ? [30, 34, 40] : mul([74, 82, 96], grain(x, y, 12, 0.08));
	} },
	{ name: 'Plaster ceiling', fn: (x, y) => mul([186, 180, 166], grain(x, y, 13, 0.1) * (x % 32 === 0 || y % 32 === 0 ? 0.8 : 1)) },
	{ name: 'Wood beams', fn: (x, y) => {
		const beam = y % 16 < 5;
		return beam ? mul(WOOD, 0.7 + hash(x >> 3, y >> 4, 14) * 0.15) : mul([150, 140, 120], grain(x, y, 15, 0.1));
	} },
	{ name: 'Water', fn: (x, y) => {
		const w = Math.sin(x * 0.4 + Math.sin(y * 0.3) * 2) * 0.5 + 0.5;
		return mix([24, 70, 130], [70, 150, 200], w * 0.7 + hash(x, y, 16) * 0.1);
	} },
	{ name: 'Lava', fn: (x, y) => {
		const w = Math.sin(x * 0.35 + Math.cos(y * 0.27) * 2.5) * Math.cos(y * 0.3) * 0.5 + 0.5;
		return mix([150, 30, 10], [255, 200, 60], w);
	} },
	{ name: 'Checker tiles', fn: (x, y) => (((x >> 3) + (y >> 3)) % 2 ? [210, 206, 196] : [48, 48, 56]) },
	{ name: 'Mossy stone', fn: (x, y) => {
		const moss = hash(x >> 2, y >> 2, 17) + (y / 32) * 0.4 > 0.9;
		const joint = y % 16 === 0 || (x + (y >> 4) * 8) % 16 === 0;
		return joint ? mul(STONE, 0.45) : moss ? mul(GRASS, 0.7 + hash(x, y, 18) * 0.3) : mul(STONE, grain(x, y, 19, 0.25));
	} },
	{ name: 'Hazard stripes', fn: (x, y) => (((x + y) >> 3) % 2 ? [230, 186, 30] : [30, 30, 30]) },
	{ name: 'Marble', fn: (x, y) => {
		const v = Math.sin((x + y * 0.6) * 0.25 + Math.sin(y * 0.2 + x * 0.1) * 3) * 0.5 + 0.5;
		return mix([236, 232, 226], [150, 150, 160], Math.pow(v, 6));
	} }
];

/** Default tile numbers by role, for new levels and new cells. */
export const DEFAULT_PICK = { floor: 1, wall: 6, ceiling: 9 } as const;

/**
 * Paints the default tiles onto a canvas, 32 logical pixels doubled to 64.
 *
 * @returns One canvas per default tile.
 */
export function paintDefaultTiles(): HTMLCanvasElement[] {
	return DEFAULT_TILES.map(def => {
		const c = document.createElement('canvas');
		c.width = c.height = TILE_PX;
		const ctx = c.getContext('2d')!;
		const img = ctx.createImageData(TILE_PX, TILE_PX);
		for (let y = 0; y < TILE_PX; y++) {
			for (let x = 0; x < TILE_PX; x++) {
				const p = def.fn(x >> 1, y >> 1);
				const i = (y * TILE_PX + x) * 4;
				img.data[i] = p[0]; img.data[i + 1] = p[1]; img.data[i + 2] = p[2]; img.data[i + 3] = 255;
			}
		}
		ctx.putImageData(img, 0, 0);
		return c;
	});
}

/**
 * Packs tiles into one atlas canvas, ATLAS_COLS tiles per row.
 *
 * @param tiles - The tiles, each TILE_PX square.
 *
 * @returns The atlas canvas.
 */
export function packAtlas(tiles: HTMLCanvasElement[]): HTMLCanvasElement {
	const rows = Math.max(1, Math.ceil(tiles.length / ATLAS_COLS));
	const atlas = document.createElement('canvas');
	atlas.width = ATLAS_COLS * TILE_PX;
	atlas.height = rows * TILE_PX;
	const ctx = atlas.getContext('2d')!;
	tiles.forEach((t, i) => ctx.drawImage(t, (i % ATLAS_COLS) * TILE_PX, Math.floor(i / ATLAS_COLS) * TILE_PX));
	return atlas;
}

/**
 * Cuts an image into square tiles of `srcSize` pixels and scales each to TILE_PX
 * (nearest neighbour, so pixel art stays crisp). Fully transparent tiles are skipped.
 *
 * @param img - The source image, e.g. a tileset PNG.
 * @param srcSize - Edge length of a tile in the source image, in pixels.
 *
 * @returns The tiles.
 */
export function sliceTiles(img: CanvasImageSource & { width: number; height: number }, srcSize: number): HTMLCanvasElement[] {
	const out: HTMLCanvasElement[] = [];
	const cols = Math.floor(img.width / srcSize), rows = Math.floor(img.height / srcSize);
	for (let ty = 0; ty < rows; ty++) {
		for (let tx = 0; tx < cols; tx++) {
			const c = document.createElement('canvas');
			c.width = c.height = TILE_PX;
			const ctx = c.getContext('2d')!;
			ctx.imageSmoothingEnabled = false;
			ctx.drawImage(img, tx * srcSize, ty * srcSize, srcSize, srcSize, 0, 0, TILE_PX, TILE_PX);
			const px = ctx.getImageData(0, 0, TILE_PX, TILE_PX).data;
			let opaque = false;
			for (let i = 3; i < px.length; i += 4) { if (px[i] > 8) { opaque = true; break; } }
			if (opaque) { out.push(c); }
		}
	}
	return out;
}

/**
 * Loads an image from a data URL or object URL.
 *
 * @param src - The URL.
 *
 * @returns The loaded image.
 */
export function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('Could not load image'));
		img.src = src;
	});
}
