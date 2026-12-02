import type * as Phaser from 'phaser';

/**
 * The textures of the world of "Wisp Tale", all painted at runtime: the tileset, the sky,
 * the roof of the houses and the props (trees, lanterns, chests ...). The characters and
 * monsters are in sprites.ts.
 */

/** Edge length of a tile of the tileset, in pixels. Tiles are painted at half size and doubled. */
const TILE_PX = 64;
/** Tiles per row of the tileset. */
const COLUMNS = 8;

/**
 * Tile numbers of the `jrpg-tiles` tileset (1-based, as used in level data). WATER and
 * BASIN have three frames, RUNE two; the scene plays them as tile animations.
 */
export const JT = {
	GRASS: 1, PATH: 2, STONE: 3, WATER: 4, PLANKS: 7, HEDGE: 8, WALL: 9, DOOR: 10, WINDOW: 11, GATE: 12,
	BASIN: 13, ROCK: 16, MOSS: 17, TRAIL: 18, LAIR: 19, RUNE: 20, THICKET: 22, MURK: 23, FLOWERS: 24, BASIN_DARK: 25
} as const;

/** A color as [red, green, blue], 0..255. */
type Rgb = [number, number, number];
/** Returns the color of one pixel of a 32 x 32 tile. */
type TileFn = (x: number, y: number) => Rgb;

/**
 * A cheap, repeatable noise value for a pixel.
 *
 * @param x - Any integer.
 * @param y - Any integer.
 * @param seed - Selects one of many independent patterns.
 *
 * @returns A float in [0, 1).
 */
export function hash(x: number, y: number, seed = 0): number {
	const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
	return n - Math.floor(n);
}

/**
 * Scales a color.
 *
 * @param c - The color.
 * @param f - Brightness factor; 1 leaves it unchanged.
 *
 * @returns The scaled color, limited to 255 per channel.
 */
function shade(c: Rgb, f: number): Rgb {
	return [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
}

/**
 * @classdesc
 * A tiny pixel art toolbox on top of a canvas context: filled rectangles and ellipses
 * with hard edges, relative to an origin. The sprite painters of this example are
 * written with it.
 */
export class Pen {
	/**
	 * @param ctx - The canvas context to draw into.
	 * @param ox - Left edge of the frame that is painted, in canvas pixels.
	 * @param oy - Top edge of the frame.
	 */
	constructor(private readonly ctx: CanvasRenderingContext2D, private readonly ox = 0, private readonly oy = 0) {}

	/**
	 * Fills a rectangle.
	 *
	 * @param x - Left edge, relative to the frame.
	 * @param y - Top edge.
	 * @param w - Width in pixels.
	 * @param h - Height in pixels.
	 * @param color - CSS color.
	 *
	 * @returns This pen, for chaining.
	 */
	r(x: number, y: number, w: number, h: number, color: string): this {
		this.ctx.fillStyle = color;
		this.ctx.fillRect(this.ox + Math.round(x), this.oy + Math.round(y), Math.round(w), Math.round(h));
		return this;
	}

	/**
	 * Fills an ellipse row by row, so it has hard pixel edges.
	 *
	 * @param cx - Center x, relative to the frame.
	 * @param cy - Center y.
	 * @param rx - Horizontal radius.
	 * @param ry - Vertical radius.
	 * @param color - CSS color.
	 *
	 * @returns This pen, for chaining.
	 */
	e(cx: number, cy: number, rx: number, ry: number, color: string): this {
		for (let y = Math.ceil(cy - ry); y <= cy + ry; y++) {
			const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2)));
			if (half > 0) { this.r(cx - half, y, half * 2, 1, color); }
		}
		return this;
	}
}

/**
 * Draws a one pixel outline around everything opaque on a canvas, which keeps sprites
 * readable on any background.
 *
 * @param ctx - The context of the canvas.
 * @param color - The outline color.
 */
export function outline(ctx: CanvasRenderingContext2D, color: Rgb): void {
	const { width, height } = ctx.canvas;
	const image = ctx.getImageData(0, 0, width, height);
	const data = image.data, solid = new Uint8Array(width * height);
	for (let i = 0; i < solid.length; i++) { solid[i] = data[i * 4 + 3] > 40 ? 1 : 0; }
	for (let y = 1; y < height - 1; y++) {
		for (let x = 1; x < width - 1; x++) {
			const i = y * width + x;
			if (!solid[i] && (solid[i - 1] || solid[i + 1] || solid[i - width] || solid[i + width])) {
				data.set([color[0], color[1], color[2], 255], i * 4);
			}
		}
	}
	ctx.putImageData(image, 0, 0);
}

/** A cobbled floor: stones of 8 x 8 pixels in shifted rows. */
const cobble = (base: Rgb, seed: number): TileFn => (x, y) => {
	const row = y >> 3, sx = (x + (row % 2) * 4) % 32;
	if (y % 8 === 0 || sx % 8 === 0) { return shade(base, 0.62); }
	return shade(base, 0.86 + hash(sx >> 3, row, seed) * 0.24 + hash(x, y, seed) * 0.05);
};

/** Speckled ground (grass, dirt, moss): a base color with noise and lighter tufts. */
const ground = (base: Rgb, seed: number, tuft = 1.25): TileFn => (x, y) =>
	shade(base, (hash(x >> 1, y >> 1, seed) > 0.88 ? tuft : 0.92) + hash(x, y, seed) * 0.14);

/** Water with highlights that move with the frame number. */
const water = (base: Rgb, frame: number, glow = 1.5): TileFn => (x, y) => {
	const wave = Math.sin((x + frame * 5) * 0.4 + Math.sin(y * 0.8 + frame * 2) * 1.6) + Math.sin(y * 0.6 - frame * 2.1);
	return shade(base, wave > 1.25 ? glow : 0.92 + hash(x >> 1, y >> 1, 3) * 0.14);
};

/** The plaster wall of the houses with dark beams; `inset` paints a door or a window into it. */
const wall = (inset?: (x: number, y: number) => Rgb | null): TileFn => (x, y) => {
	const hit = inset?.(x, y);
	if (hit) { return hit; }
	if (y < 3 || y > 28 || x < 2 || x > 29) { return shade([98, 66, 42], 0.9 + hash(x, y, 9) * 0.2); }
	return shade([228, 214, 186], 0.94 + hash(x >> 1, y >> 1, 8) * 0.1);
};

/** Leafy blobs, for the hedges and the thicket around the maps. */
const leaves = (base: Rgb, seed: number): TileFn => (x, y) => {
	const d = Math.hypot((x % 8) - 3.5, (y % 8) - 3.5 + ((x >> 3) % 2) * 2);
	return shade(base, (d < 2.2 ? 1.3 : d < 3.6 ? 1 : 0.7) + hash(x, y, seed) * 0.12);
};

/** The fountain basin: rings of light that run outwards, inside a stone rim. */
const basin = (frame: number, lit: boolean): TileFn => (x, y) => {
	const d = Math.hypot(x - 15.5, y - 15.5);
	if (d > 14.5) { return cobble([150, 148, 160], 4)(x, y); }
	if (d > 12) { return [186, 184, 196]; }
	if (!lit) { return shade([40, 62, 96], 0.9 + hash(x, y, 5) * 0.2); }
	return shade([120, 215, 255], (d + 12 - frame * 2) % 6 < 2 ? 1.25 : 0.82);
};

/**
 * The painters of all tiles, in tileset order (see `JT`).
 *
 * @returns One painter per tile.
 */
function tilePainters(): TileFn[] {
	const rock: TileFn = (x, y) => {
		const crack = hash(x >> 3, y >> 2, 12) > 0.82 || y % 16 === 0;
		return shade([96, 92, 112], (crack ? 0.62 : 0.9) + hash(x >> 1, y >> 1, 11) * 0.22);
	};
	const rune = (frame: number): TileFn => (x, y) => {
		const glyph = (Math.abs(x - 15.5) + Math.abs(y - 15.5) < 9 && Math.abs(x - 15.5) + Math.abs(y - 15.5) > 6) || (Math.abs(x - 15.5) < 1.5 && Math.abs(y - 15.5) < 12);
		return glyph ? shade([200, 120, 255], frame ? 1.15 : 0.8) : rock(x, y);
	};
	return [
		ground([84, 150, 70], 1),
		ground([198, 168, 118], 2, 0.8),
		cobble([156, 154, 166], 4),
		water([52, 112, 196], 0), water([52, 112, 196], 1), water([52, 112, 196], 2),
		// Planks across the bridge: boards of 8 pixels with dark gaps and nail heads
		(x, y) => (x % 8 === 0 ? [84, 56, 34] : (y === 4 || y === 27) && x % 8 === 4 ? [60, 44, 30]
			: shade([160, 112, 64], 0.9 + hash(x >> 3, 0, 6) * 0.2 + hash(x, y, 6) * 0.06)),
		leaves([44, 112, 56], 7),
		wall(),
		wall((x, y) => (x < 9 || x > 22 || y < 7 ? null : x === 9 || x === 22 || y === 7 ? [70, 46, 30]
			: x === 19 && y === 20 ? [240, 200, 90] : shade([134, 88, 50], x % 4 === 1 ? 0.8 : 1))),
		wall((x, y) => (x < 9 || x > 22 || y < 9 || y > 21 ? null : x === 9 || x === 22 || y === 9 || y === 21 || x === 15 || x === 16 || y === 15 ? [70, 46, 30]
			: shade([255, 208, 112], 0.9 + hash(x, y, 10) * 0.15))),
		// The gate: dark planks bound with two iron bands
		(x, y) => (y % 16 > 5 && y % 16 < 9 ? (x % 8 === 4 ? [210, 210, 220] : [134, 136, 150]) : x % 8 === 0 ? [40, 30, 28] : shade([104, 76, 58], 0.9 + hash(x >> 3, 1, 13) * 0.25)),
		basin(0, true), basin(1, true), basin(2, true),
		rock,
		ground([46, 82, 74], 14, 1.3),
		ground([112, 102, 88], 15, 0.8),
		(x, y) => (x % 16 === 0 || y % 16 === 0 ? [36, 30, 52] : shade([64, 56, 84], 0.9 + hash(x >> 4, y >> 4, 16) * 0.2 + hash(x, y, 16) * 0.06)),
		rune(0), rune(1),
		leaves([26, 78, 46], 17),
		water([30, 52, 86], 0, 1.2),
		(x, y) => {
			const bloom = hash(x >> 1, y >> 1, 18);
			return bloom > 0.95 ? [250, 236, 140] : bloom > 0.91 ? [240, 150, 190] : ground([84, 150, 70], 1)(x, y);
		},
		basin(0, false)
	];
}

/**
 * Paints the tileset `jrpg-tiles`: 8 tiles of 64 pixels per row, see `JT`.
 *
 * @param scene - Any scene; used for its Texture Manager.
 */
function createTiles(scene: Phaser.Scene): void {
	const painters = tilePainters();
	const tex = scene.textures.createCanvas('jrpg-tiles', COLUMNS * TILE_PX, Math.ceil(painters.length / COLUMNS) * TILE_PX)!;
	const ctx = tex.getContext();
	painters.forEach((fn, i) => {
		const ox = (i % COLUMNS) * TILE_PX, oy = Math.floor(i / COLUMNS) * TILE_PX;
		for (let y = 0; y < 32; y++) {
			for (let x = 0; x < 32; x++) {
				const [r, g, b] = fn(x, y);
				ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
				ctx.fillRect(ox + x * 2, oy + y * 2, 2, 2);
			}
		}
	});
	tex.refresh();
}

/**
 * Paints `jrpg-sky` (512 x 256): a day sky with clouds above soft hills. The lower half
 * is haze, because the tilted camera mostly sees the part below the horizon. The scene
 * tints it with `sky.color` for dusk and night.
 *
 * @param scene - Any scene; used for its Texture Manager.
 */
function createSky(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas('jrpg-sky', 512, 256)!;
	const ctx = tex.getContext();
	for (let y = 0; y < 128; y++) {
		for (let x = 0; x < 256; x++) {
			const a = (x / 256) * Math.PI * 2, t = y / 128;
			// Periodic in x, so the panorama wraps around without a seam
			const hills = 62 - Math.abs(Math.sin(a * 2 + 1)) * 9 - Math.abs(Math.sin(a * 5)) * 5;
			const cloud = Math.sin(a * 3 + Math.sin(y * 0.3) * 0.8) + Math.sin(a * 7 + y * 0.2) * 0.6 + Math.sin(y * 0.45) * 0.8;
			let c: Rgb = [118 + t * 150, 176 + t * 90, 236 + t * 10];
			if (y > hills) { c = y < 66 ? [104, 150, 128] : [150 + t * 40, 182 + t * 20, 190 + t * 10]; }
			else if (y > 8 && y < 46 && cloud > 1.5) { c = [250, 250, 255]; }
			ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
			ctx.fillRect(x * 2, y * 2, 2, 2);
		}
	}
	tex.refresh();
}

/**
 * Paints the two textures of the house roofs: `jrpg-roof` (192 x 64, rows of shingles
 * for one slope) and `jrpg-gable` (128 x 64, the triangle below the ridge at each end,
 * transparent outside).
 *
 * @param scene - Any scene; used for its Texture Manager.
 */
function createRoof(scene: Phaser.Scene): void {
	const roof = scene.textures.createCanvas('jrpg-roof', 192, 64)!;
	const pen = new Pen(roof.getContext());
	for (let y = 0; y < 32; y++) {
		for (let x = 0; x < 96; x++) {
			const row = y >> 3, sx = x + (row % 2) * 4;
			const edge = y % 8 === 7 || sx % 8 === 0;
			const [r, g, b] = shade([186, 86, 62], (edge ? 0.6 : 0.9 + hash(sx >> 3, row, 20) * 0.25) * (y < 2 ? 1.35 : 1));
			pen.r(x * 2, y * 2, 2, 2, `rgb(${r | 0},${g | 0},${b | 0})`);
		}
	}
	roof.refresh();

	const gable = scene.textures.createCanvas('jrpg-gable', 128, 64)!;
	const g = new Pen(gable.getContext());
	for (let y = 0; y < 32; y++) {
		// One row of the triangle: two beams along the edges, plaster between them
		const half = Math.round((y / 31) * 31);
		g.r((32 - half) * 2, y * 2, half * 4, 2, '#d8cbb0');
		g.r((32 - half) * 2, y * 2, 6, 2, '#62422a').r((32 + half) * 2 - 6, y * 2, 6, 2, '#62422a');
	}
	gable.refresh();
}

/** Size of a frame of the prop sheet, in pixels. */
const PROP_W = 48, PROP_H = 64;

/**
 * The props by frame name. Each painter draws into a 48 x 64 frame whose bottom edge is
 * the ground. Names that end in a digit are frames of one animation.
 */
const PROPS: Record<string, (p: Pen) => void> = {
	tree: p => p.r(21, 44, 6, 20, '#6a4428').e(24, 40, 18, 12, '#2f7a3c').e(18, 28, 14, 12, '#3c9448').e(30, 26, 13, 11, '#37883f')
		.e(24, 16, 12, 10, '#4aa653').e(20, 12, 5, 3, '#6cc06a'),
	pine: p => p.r(22, 50, 5, 14, '#4a3524').e(24, 46, 16, 8, '#1f4a40').e(24, 34, 13, 8, '#25584a').e(24, 23, 10, 8, '#2c6654')
		.e(24, 12, 6, 8, '#347660'),
	lantern: p => p.r(22, 22, 4, 42, '#3a3a48').r(19, 60, 10, 4, '#2a2a34').r(17, 8, 14, 3, '#3a3a48').r(18, 11, 12, 12, '#ffd77a')
		.r(21, 13, 6, 8, '#fff4c8').r(17, 22, 14, 2, '#3a3a48').r(22, 4, 4, 4, '#3a3a48'),
	mushroom: p => p.r(21, 46, 6, 18, '#cfe8e0').e(24, 44, 14, 9, '#3fd6c0').e(24, 41, 10, 5, '#8ff5e0').r(15, 46, 4, 3, '#e8fffa')
		.r(28, 43, 3, 3, '#e8fffa'),
	chest: p => p.r(10, 44, 28, 20, '#8a5a2c').r(10, 44, 28, 7, '#a8733a').r(10, 51, 28, 2, '#3e2a18').r(22, 49, 4, 7, '#f0c850')
		.r(10, 44, 2, 20, '#5e3c1c').r(36, 44, 2, 20, '#5e3c1c'),
	'chest-open': p => p.r(10, 36, 28, 10, '#5e3c1c').r(12, 38, 24, 7, '#2a1c10').r(10, 50, 28, 14, '#8a5a2c').r(10, 48, 28, 3, '#3e2a18')
		.r(10, 50, 2, 14, '#5e3c1c').r(36, 50, 2, 14, '#5e3c1c').r(16, 44, 16, 4, '#ffe9a0'),
	crystal0: p => p.e(24, 60, 10, 3, '#3a4a70').r(19, 26, 10, 30, '#7fe0ff').r(21, 20, 6, 6, '#b8f2ff').r(23, 16, 2, 4, '#e8fcff')
		.r(19, 26, 3, 30, '#4aa8e0').r(21, 56, 6, 3, '#4aa8e0'),
	crystal1: p => p.e(24, 60, 10, 3, '#3a4a70').r(19, 23, 10, 30, '#a8ecff').r(21, 17, 6, 6, '#d8f8ff').r(23, 13, 2, 4, '#ffffff')
		.r(19, 23, 3, 30, '#6cc4f0').r(21, 53, 6, 3, '#6cc4f0').r(12, 30, 2, 2, '#ffffff').r(35, 20, 2, 2, '#ffffff'),
	jet0: p => p.r(22, 30, 4, 34, '#bfeaff').e(24, 30, 9, 5, '#e6f8ff').r(14, 34, 2, 10, '#bfeaff').r(32, 34, 2, 10, '#bfeaff'),
	jet1: p => p.r(22, 26, 4, 38, '#d6f2ff').e(24, 27, 11, 5, '#ffffff').r(12, 32, 2, 14, '#bfeaff').r(34, 32, 2, 14, '#bfeaff'),
	pedestal: p => p.r(14, 48, 20, 16, '#6c6880').r(12, 44, 24, 5, '#8a86a0').r(21, 28, 6, 14, '#ff9a4a').r(23, 24, 2, 5, '#ffe0a0')
		.r(19, 34, 2, 6, '#ffc060').r(27, 32, 2, 6, '#e0603a'),
	'pedestal-empty': p => p.r(14, 48, 20, 16, '#6c6880').r(12, 44, 24, 5, '#8a86a0')
};

/**
 * Paints the prop sheet `jrpg-props`, adds one frame per prop to the texture and creates
 * a Phaser animation `jrpg-prop-<name>` for each (two frames for crystal and jet).
 *
 * @param scene - The scene; used for its Texture and Animation Managers.
 */
function createProps(scene: Phaser.Scene): void {
	const names = Object.keys(PROPS);
	const tex = scene.textures.createCanvas('jrpg-props', names.length * PROP_W, PROP_H)!;
	names.forEach((name, i) => PROPS[name](new Pen(tex.getContext(), i * PROP_W, 0)));
	outline(tex.getContext(), [24, 22, 36]);
	// Frames of a canvas texture are added by hand: name, source index, x, y, width, height
	names.forEach((name, i) => tex.add(name, 0, i * PROP_W, 0, PROP_W, PROP_H));
	tex.refresh();

	for (const name of names) {
		if (/1$/.test(name)) { continue; }
		const base = name.replace(/0$/, '');
		const frames = name === base ? [name] : [name, `${base}1`];
		scene.anims.create({
			key: `jrpg-prop-${base}`, frames: frames.map(frame => ({ key: 'jrpg-props', frame })), frameRate: 3, repeat: -1
		});
	}
}

/**
 * Creates all world textures of the game, unless they exist already (textures and
 * animations belong to the Phaser game and survive a restart of the scene).
 *
 * @param scene - The scene; used for its Texture and Animation Managers.
 */
export function createWorldTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists('jrpg-tiles')) { return; }
	createTiles(scene);
	createSky(scene);
	createRoof(scene);
	createProps(scene);
}
