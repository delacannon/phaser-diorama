import type * as Phaser from 'phaser';
import { DEMOS } from '../demos';

/**
 * The textures of the start page. Like everything else in the demo they are painted at
 * runtime; the only files the page loads are the screenshots of the games (`thumbs/`)
 * and the pixel fonts. All keys start with `home-`.
 */

/** A color as [red, green, blue], 0 to 255. */
type RGB = readonly [number, number, number];
/** Returns the color of the logical pixel (x, y) of a 32 x 32 tile. */
type PixelFn = (x: number, y: number) => RGB;

/**
 * Deterministic 2D hash, the source of all noise in the tiles.
 *
 * @param x - An integer, usually the x position of a pixel.
 * @param y - An integer, usually the y position of a pixel.
 * @param seed - Selects an independent pattern.
 *
 * @returns A value from 0 (inclusive) to 1 (exclusive).
 */
function hash(x: number, y: number, seed: number): number {
	let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Scales a color.
 *
 * @param c - The base color.
 * @param f - The brightness factor; 1 keeps the color.
 *
 * @returns The scaled color (not clamped; the canvas clamps it).
 */
function shade(c: RGB, f: number): RGB {
	return [c[0] * f, c[1] * f, c[2] * f];
}

/**
 * Tile numbers (1-based, as used in level data) of the tileset `home-tiles`: 8 tiles of
 * 64 pixels per row. `CHEVRON` and `NEON` are the first of three animation frames each.
 */
export const HT = {
	FLOOR: 1, WALL: 2, CEIL: 3, CARPET: 4, BRICK: 5, MOSS: 6, WOOD: 7, GATE: 8,
	CHEVRON: 9, NEON: 12, GRASS: 15, STEEL: 16, LANE: 17, STONE: 18, PALE: 19, FELT: 20, CRATE: 21
} as const;

/** Red bricks in a running bond, a little colder than the ones of the games. */
const brick: PixelFn = (x, y) => {
	const row = y >> 3, bx = (x + (row % 2 ? 8 : 0)) % 16;
	if (y % 8 === 0 || bx === 0) { return [46, 42, 46]; }
	return shade([112, 68, 62], 0.78 + hash((x + (row % 2 ? 8 : 0)) >> 4, row, 7) * 0.36 + hash(x, y, 1) * 0.1);
};

/** Steel floor plates with a bolt in each corner. */
const steel: PixelFn = (x, y) => {
	const px = x % 16, py = y % 16;
	if (px === 0 || py === 0) { return [30, 34, 44]; }
	if ((px === 2 || px === 14) && (py === 2 || py === 14)) { return [140, 150, 170]; }
	return shade([74, 82, 100], 0.9 + hash(x, y, 21) * 0.1 + hash(x >> 4, y >> 4, 22) * 0.12);
};

/**
 * A boost pad: steel with arrow heads that point north (up in the texture).
 *
 * @param frame - Animation frame 0..2; each moves the arrows by 4 pixels.
 *
 * @returns The PixelFn of that frame.
 */
function chevron(frame: number): PixelFn {
	return (x, y) => {
		// |x - center| + y is constant along a "^" shape; the frame shifts the pattern up
		const v = (y + frame * 4 - Math.abs(x - 15.5) + 64) % 12;
		return v < 4 && x > 3 && x < 28 ? shade([255, 214, 64], 0.85 + frame * 0.07) : steel(x, y);
	};
}

/**
 * A dark wall panel with two glowing neon strips.
 *
 * @param glow - Brightness of the strips, 0..1.
 *
 * @returns The PixelFn of the panel with this glow.
 */
function neon(glow: number): PixelFn {
	return (x, y) => {
		const edge = Math.min(x, y, 31 - x, 31 - y);
		if (edge < 2) { return [26, 28, 40]; }
		if (y >= 9 && y <= 11) { return shade([255, 90, 208], glow); }
		if (y >= 20 && y <= 22) { return shade([90, 225, 255], glow); }
		// Thin circuit traces between the strips
		if ((x % 8 === 4 && y > 12 && y < 19) || (y === 15 && x % 16 < 9)) { return [70, 80, 110]; }
		return shade([40, 44, 62], 0.9 + hash(x, y, 31) * 0.15);
	};
}

/** All tiles of the tileset, in the order of their tile numbers (see `HT`). */
const TILES: PixelFn[] = [
	// FLOOR: a marble checker board
	(x, y) => {
		if (x % 16 === 0 || y % 16 === 0) { return [24, 26, 38]; }
		const dark = ((x >> 4) + (y >> 4)) % 2 === 0;
		return shade(dark ? [46, 50, 72] : [86, 92, 118], 0.9 + hash(x, y, 2) * 0.12 + hash(x >> 2, y >> 3, 3) * 0.08);
	},
	// WALL: dark blue gallery panels
	(x, y) => {
		if (x % 16 === 0) { return [34, 38, 56]; }
		if (y === 0 || y === 31) { return [30, 33, 50]; }
		return shade([58, 64, 92], 0.92 + hash(x >> 4, 0, 4) * 0.1 + hash(x, y, 5) * 0.07);
	},
	// CEIL: coffers
	(x, y) => {
		const edge = Math.min(x % 16, y % 16, 15 - (x % 16), 15 - (y % 16));
		return shade([44, 46, 66], (edge === 0 ? 0.55 : edge === 1 ? 1.2 : 0.85) + hash(x, y, 6) * 0.1);
	},
	// CARPET: a magenta runner with golden borders, running north-south
	(x, y) => (x < 3 || x > 28
		? shade([226, 184, 84], 0.85 + hash(x, y, 8) * 0.2)
		: shade([150, 44, 124], 0.85 + hash(x, y, 9) * 0.18 + ((x + y) % 8 === 0 ? 0.12 : 0))),
	brick,
	// MOSS: the bricks, overgrown
	(x, y) => (hash(x >> 2, y >> 2, 11) * 0.7 + hash(x, y, 12) * 0.3 > 0.55
		? shade([52, 104, 58], 0.7 + hash(x, y, 13) * 0.5) : brick(x, y)),
	// WOOD: planks
	(x, y) => {
		if (y % 8 === 0) { return [44, 30, 22]; }
		const joint = (x + (y >> 3) * 11) % 32 === 0;
		return joint ? [50, 34, 24] : shade([126, 88, 54], 0.8 + hash(0, y >> 3, 14) * 0.3 + hash(x, y, 15) * 0.08);
	},
	// GATE: the bars of the portcullis (a floor tile: the plugin draws the sides of a
	// raised floor with the floor tile, so the risen gate shows these bars)
	(x, y) => {
		if (y % 16 < 2) { return shade([120, 128, 150], 0.9 + hash(x, y, 16) * 0.2); }
		const bx = x % 8;
		return bx >= 2 && bx <= 4 ? shade([150, 158, 180], [0.7, 1.15, 0.8][bx - 2]) : [14, 16, 24];
	},
	chevron(0), chevron(1), chevron(2),
	neon(0.45), neon(0.75), neon(1),
	// GRASS
	(x, y) => shade([58, 124, 62], 0.75 + hash(x, y, 17) * 0.3 + (hash(x >> 1, y >> 2, 18) > 0.8 ? 0.25 : 0)),
	steel,
	// LANE: steel with the dashed side lines of a running lane
	(x, y) => ((x < 2 || x > 29) && y % 16 < 10 ? [214, 218, 230] : steel(x, y)),
	// STONE: large blocks
	(x, y) => {
		const row = y >> 4, bx = (x + (row % 2 ? 16 : 0)) % 32;
		if (y % 16 === 0 || bx === 0) { return [36, 38, 48]; }
		return shade([92, 96, 112], 0.8 + hash((x + (row % 2 ? 16 : 0)) >> 5, row, 19) * 0.25 + hash(x, y, 20) * 0.1);
	},
	// PALE: light plaster for the rooms below the open sky
	(x, y) => shade([132, 138, 160], (y === 0 ? 0.7 : 0.9) + hash(x >> 3, y >> 3, 23) * 0.08 + hash(x, y, 24) * 0.06),
	// FELT: the card table
	(x, y) => (Math.min(x, y, 31 - x, 31 - y) < 3
		? shade([120, 82, 50], 0.85 + hash(x, y, 25) * 0.2) : shade([30, 100, 74], 0.85 + hash(x, y, 26) * 0.2)),
	// CRATE: boards with a cross brace
	(x, y) => {
		const edge = Math.min(x, y, 31 - x, 31 - y);
		if (edge < 3) { return shade([150, 106, 58], edge === 0 ? 0.6 : 1); }
		if (Math.abs(x - y) < 2 || Math.abs(x + y - 31) < 2) { return [150, 106, 58]; }
		return x % 8 === 0 ? [70, 48, 28] : shade([112, 78, 44], 0.85 + hash(x, y, 27) * 0.2);
	}
];

/**
 * Paints a 32 x 32 logical pixel tile, doubled to 64 x 64, onto a canvas.
 *
 * @param ctx - The 2D context to paint on.
 * @param ox - Left edge on the canvas, in pixels.
 * @param oy - Top edge on the canvas, in pixels.
 * @param fn - Returns the color of each logical pixel.
 */
function paintTile(ctx: CanvasRenderingContext2D, ox: number, oy: number, fn: PixelFn): void {
	const img = ctx.createImageData(64, 64), d = img.data;
	for (let y = 0; y < 64; y++) {
		for (let x = 0; x < 64; x++) {
			const c = fn(x >> 1, y >> 1), i = (y * 64 + x) * 4;
			d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
		}
	}
	ctx.putImageData(img, ox, oy);
}

/** A rectangle of a texture, in pixels: [x, y, width, height]. */
export type Cell = readonly [number, number, number, number];

/** Edge length of the two text atlases `home-text` and `home-labels`, in pixels. */
export const ATLAS = 1024;

/** Where the sign, the wall plaques and the two link tablets are in `home-text`. */
export const TEXT_CELLS = {
	sign: [0, 0, 1024, 320], intro: [0, 324, 510, 286], credits: [514, 324, 510, 286],
	linkTpf: [0, 620, 280, 64], linkImpact: [290, 620, 280, 64], linkDocs: [580, 620, 280, 64]
} as const satisfies Record<string, Cell>;

/**
 * Where the title plaque of an example game is in `home-labels`.
 *
 * @param index - Index of the game in `DEMOS`.
 *
 * @returns The cell: 512 x 80 pixels, two per row.
 */
export function labelCell(index: number): Cell {
	return [(index % 2) * 512, (index >> 1) * 80, 512, 80];
}

/** The texts of the start page; the DOM overlay and the wall plaques show the same. */
export const COPY = {
	title: 'PHASER-DIORAMA',
	subtitle: 'Plugin',
	lead: '2D game logic, 3D view.',
	intro: 'A Phaser 4 scene plugin that shows tile based worlds in real 3D. Every game here is ' +
		'one Phaser scene built with phaser-diorama; all art and sound is generated at runtime.',
	credit: ['It is a Phaser port of ', 'TwoPointFive', ', Dominic Szablewski\'s plugin for the ', 'Impact',
		' game engine, extended with heights, ramps, diagonal walls, dynamic lights and more.'],
	tpfUrl: 'https://github.com/phoboslab/twopointfive',
	impactUrl: 'https://impactjs.com/',
	docsUrl: './docs.html'
} as const;

/** CSS font stacks of the two pixel fonts (loaded by the @font-face rules of the page). */
const FONT = { display: '"Silkscreen", ui-monospace, monospace', body: '"Pixelify Sans", ui-monospace, monospace' };

/**
 * Draws text with word wrap.
 *
 * @param ctx - The 2D context; its font and fill style are used.
 * @param text - The text.
 * @param x - Left edge, in pixels.
 * @param y - Baseline of the first line, in pixels.
 * @param width - Maximum line width, in pixels.
 * @param lineHeight - Distance between baselines, in pixels.
 *
 * @returns The baseline of the line after the last one.
 */
function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, lineHeight: number): number {
	let line = '';
	for (const word of text.split(' ')) {
		const next = line ? `${line} ${word}` : word;
		if (line && ctx.measureText(next).width > width) {
			ctx.fillText(line, x, y);
			y += lineHeight;
			line = word;
		}
		else { line = next; }
	}
	if (line) { ctx.fillText(line, x, y); y += lineHeight; }
	return y;
}

/**
 * Fills a cell with a dark panel and a bright one pixel style border.
 *
 * @param ctx - The 2D context.
 * @param cell - The area to fill.
 * @param border - CSS color of the border.
 * @param fill - CSS color of the panel.
 */
function panel(ctx: CanvasRenderingContext2D, cell: Cell, border: string, fill = '#0b101c'): void {
	const [x, y, w, h] = cell;
	ctx.fillStyle = border;
	ctx.fillRect(x, y, w, h);
	ctx.fillStyle = fill;
	ctx.fillRect(x + 6, y + 6, w - 12, h - 12);
}

/**
 * Creates the canvas textures of the start page that do not contain text: the tileset
 * `home-tiles`, the picture frame `home-frame`, the candle flame `home-flame` and the
 * stand-in `home-wait` that is shown until a screenshot has loaded. Does nothing if they
 * exist already (the scene may restart).
 *
 * @param scene - The scene whose Texture Manager the textures are added to.
 */
export function createHomeTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists('home-tiles')) { return; }

	// 512 x 256: a power of two size, 8 tiles per row
	const tiles = scene.textures.createCanvas('home-tiles', 512, 256)!;
	TILES.forEach((fn, i) => paintTile(tiles.getContext(), (i % 8) * 64, (i >> 3) * 64, fn));
	tiles.refresh();

	// The frame is light grey: the Exhibit tints it (dark bronze, or bright when picked)
	const frame = scene.textures.createCanvas('home-frame', 128, 80)!;
	let ctx = frame.getContext();
	for (let i = 0; i < 8; i += 2) {
		const v = [110, 235, 190, 90][i >> 1];
		ctx.fillStyle = `rgb(${v},${v},${v})`;
		ctx.fillRect(i, i, 128 - i * 2, 80 - i * 2);
	}
	frame.refresh();

	// Two frames of 32 pixels: a flame that leans left, then right
	const flame = scene.textures.createCanvas('home-flame', 64, 32)!;
	ctx = flame.getContext();
	for (let f = 0; f < 2; f++) {
		for (let y = 0; y < 16; y++) {
			for (let x = 0; x < 16; x++) {
				const lean = (f ? 1 : -1) * (15 - y) * 0.12;
				const d = Math.hypot((x - 7.5 - lean) * 1.5, (y - 10) * (y < 10 ? 0.7 : 1.4));
				if (d > 5.5) { continue; }
				ctx.fillStyle = d < 2 ? '#fff6c8' : d < 4 ? '#ffc040' : '#ff7a20';
				ctx.fillRect(f * 32 + x * 2, y * 2, 2, 2);
			}
		}
	}
	flame.refresh();

	// A dim test card pattern, 16:9 like the screenshots
	const wait = scene.textures.createCanvas('home-wait', 128, 72)!;
	ctx = wait.getContext();
	for (let y = 0; y < 9; y++) {
		for (let x = 0; x < 16; x++) {
			ctx.fillStyle = (x + y) % 2 ? '#141a2a' : '#1c2438';
			ctx.fillRect(x * 8, y * 8, 8, 8);
		}
	}
	wait.refresh();
}

/**
 * Creates the texture `home-thumb-<key>` for a game whose screenshot file is missing: a
 * generated card with the title and the genre of the game.
 *
 * @param scene - The scene whose Texture Manager the texture is added to.
 * @param index - Index of the game in `DEMOS`.
 *
 * @returns The key of the texture.
 */
export function createPlaceholder(scene: Phaser.Scene, index: number): string {
	const demo = DEMOS[index], key = `home-thumb-${demo.key}`;
	if (scene.textures.exists(key)) { return key; }
	const tex = scene.textures.createCanvas(key, 480, 270)!, ctx = tex.getContext();
	const hue = (index * 47) % 360;
	const sky = ctx.createLinearGradient(0, 0, 0, 270);
	sky.addColorStop(0, `hsl(${hue} 60% 16%)`);
	sky.addColorStop(1, `hsl(${(hue + 60) % 360} 70% 34%)`);
	ctx.fillStyle = sky;
	ctx.fillRect(0, 0, 480, 270);
	// A floor grid in perspective, as a hint of "2D map, 3D view"
	ctx.strokeStyle = 'rgba(255,255,255,0.25)';
	ctx.lineWidth = 2;
	for (let i = -8; i <= 8; i++) {
		ctx.beginPath(); ctx.moveTo(240 + i * 18, 150); ctx.lineTo(240 + i * 90, 270); ctx.stroke();
	}
	for (let i = 0; i < 6; i++) {
		const y = 150 + (i * i) * 4.8;
		ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(480, y); ctx.stroke();
	}
	ctx.textAlign = 'center';
	ctx.fillStyle = '#fff';
	ctx.font = `700 44px ${FONT.display}`;
	ctx.fillText(demo.title, 240, 96, 440);
	ctx.fillStyle = '#5ae1ff';
	ctx.font = `400 22px ${FONT.display}`;
	ctx.fillText(demo.genre.toUpperCase(), 240, 132, 440);
	tex.refresh();
	return key;
}

/**
 * Draws (or redraws) the two text atlases: `home-text` with the big sign, the two wall
 * plaques and the link tablets, and `home-labels` with a title plaque per game. The
 * scene calls it once at start and again when the pixel fonts have loaded, then
 * refreshes the plugin images (`diorama.image(key).refresh()`).
 *
 * @param scene - The scene whose Texture Manager holds the textures.
 */
export function drawHomeTexts(scene: Phaser.Scene): void {
	const get = (key: string) => (scene.textures.exists(key)
		? scene.textures.get(key) as Phaser.Textures.CanvasTexture : scene.textures.createCanvas(key, ATLAS, ATLAS)!);

	const text = get('home-text');
	let ctx = text.getContext();
	ctx.clearRect(0, 0, ATLAS, ATLAS);
	ctx.textAlign = 'left';
	ctx.textBaseline = 'alphabetic';

	// The sign: the title with the same double shadow as the heading of the page
	panel(ctx, TEXT_CELLS.sign, '#5ae1ff', '#080c16');
	ctx.textAlign = 'center';
	ctx.font = `700 100px ${FONT.display}`;
	const fit = Math.min(1, 940 / ctx.measureText(COPY.title).width);
	ctx.font = `700 ${Math.floor(100 * fit)}px ${FONT.display}`;
	for (const [dx, dy, color] of [[6, 6, '#e060ff'], [-3, -3, '#5ae1ff'], [0, 0, '#ffffff']] as const) {
		ctx.fillStyle = color;
		ctx.fillText(COPY.title, 512 + dx, 150 + dy);
	}
	ctx.font = `400 52px ${FONT.display}`;
	const sw = ctx.measureText(COPY.subtitle.toUpperCase()).width + 48;
	ctx.fillStyle = '#5ae1ff';
	ctx.fillRect(512 - sw / 2, 196, sw, 76);
	ctx.fillStyle = '#080c16';
	ctx.fillText(COPY.subtitle.toUpperCase(), 512, 253);
	ctx.textAlign = 'left';

	// The plaque with the introduction
	let [x, y]: readonly number[] = TEXT_CELLS.intro;
	panel(ctx, TEXT_CELLS.intro, '#e060ff');
	ctx.fillStyle = '#ffffff';
	ctx.font = `700 30px ${FONT.display}`;
	ctx.fillText(COPY.lead, x + 26, y + 58, 458);
	ctx.fillStyle = '#c4d2ee';
	ctx.font = `500 25px ${FONT.body}`;
	wrapText(ctx, COPY.intro, x + 26, y + 100, 458, 31);

	// The plaque with the credit; the names of the two links are highlighted
	[x, y] = TEXT_CELLS.credits;
	panel(ctx, TEXT_CELLS.credits, '#5ae1ff');
	ctx.fillStyle = '#ffffff';
	ctx.font = `700 30px ${FONT.display}`;
	ctx.fillText('Credits', x + 26, y + 58);
	ctx.fillStyle = '#c4d2ee';
	ctx.font = `500 25px ${FONT.body}`;
	wrapText(ctx, COPY.credit.join(''), x + 26, y + 100, 458, 31);

	// The tablets below the plaques: pickable links
	for (const [cell, label] of [
		[TEXT_CELLS.linkTpf, 'TwoPointFive >'], [TEXT_CELLS.linkImpact, 'Impact >'], [TEXT_CELLS.linkDocs, 'Read the docs >']
	] as const) {
		panel(ctx, cell, '#ffffff', '#16213a');
		ctx.fillStyle = '#5ae1ff';
		ctx.font = `700 30px ${FONT.display}`;
		ctx.textAlign = 'center';
		ctx.fillText(label, cell[0] + cell[2] / 2, cell[1] + 43, cell[2] - 24);
		ctx.textAlign = 'left';
	}
	text.refresh();

	const labels = get('home-labels');
	ctx = labels.getContext();
	ctx.clearRect(0, 0, ATLAS, ATLAS);
	DEMOS.forEach((demo, i) => {
		const cell = labelCell(i);
		panel(ctx, cell, '#3a4666', '#0b101c');
		ctx.fillStyle = '#e060ff';
		ctx.font = `400 22px ${FONT.display}`;
		ctx.fillText(demo.genre.toUpperCase(), cell[0] + 18, cell[1] + 30, 476);
		ctx.fillStyle = '#ffffff';
		ctx.font = `700 34px ${FONT.display}`;
		ctx.fillText(demo.title, cell[0] + 18, cell[1] + 66, 476);
	});
	labels.refresh();
}
