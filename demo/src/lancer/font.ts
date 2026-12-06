import * as Phaser from 'phaser';

/**
 * The HUD font of "Nova Lancer": a 5x7 arcade pixel font, painted at runtime into a
 * texture and registered as a Phaser bitmap font (RetroFont). Each glyph has a light
 * vertical gradient, a dark outline and a drop shadow baked in, so it reads on any
 * background; `PixelText.setColor()` tints it.
 */

/** Key of the font texture and bitmap font. */
export const FONT_KEY = 'lancer-font';
/** Size of a glyph cell in texels. */
const CW = 8, CH = 10;

/** 5x7 glyphs, rows top to bottom. `#` is a full block, `$` an empty box, `^` a ship. */
const GLYPHS: Record<string, string[]> = {
	' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
	'!': ['..X..', '..X..', '..X..', '..X..', '..X..', '.....', '..X..'],
	"'": ['..X..', '..X..', '.....', '.....', '.....', '.....', '.....'],
	'(': ['...X.', '..X..', '.X...', '.X...', '.X...', '..X..', '...X.'],
	')': ['.X...', '..X..', '...X.', '...X.', '...X.', '..X..', '.X...'],
	'+': ['.....', '..X..', '..X..', 'XXXXX', '..X..', '..X..', '.....'],
	',': ['.....', '.....', '.....', '.....', '.....', '..X..', '.X...'],
	'-': ['.....', '.....', '.....', 'XXXXX', '.....', '.....', '.....'],
	'.': ['.....', '.....', '.....', '.....', '.....', '.....', '..X..'],
	'/': ['....X', '....X', '...X.', '..X..', '.X...', 'X....', 'X....'],
	'0': ['.XXX.', 'X...X', 'X..XX', 'X.X.X', 'XX..X', 'X...X', '.XXX.'],
	'1': ['..X..', '.XX..', '..X..', '..X..', '..X..', '..X..', '.XXX.'],
	'2': ['.XXX.', 'X...X', '....X', '..XX.', '.X...', 'X....', 'XXXXX'],
	'3': ['XXXX.', '....X', '....X', '.XXX.', '....X', '....X', 'XXXX.'],
	'4': ['...X.', '..XX.', '.X.X.', 'X..X.', 'XXXXX', '...X.', '...X.'],
	'5': ['XXXXX', 'X....', 'XXXX.', '....X', '....X', 'X...X', '.XXX.'],
	'6': ['.XXX.', 'X....', 'X....', 'XXXX.', 'X...X', 'X...X', '.XXX.'],
	'7': ['XXXXX', '....X', '...X.', '..X..', '.X...', '.X...', '.X...'],
	'8': ['.XXX.', 'X...X', 'X...X', '.XXX.', 'X...X', 'X...X', '.XXX.'],
	'9': ['.XXX.', 'X...X', 'X...X', '.XXXX', '....X', '....X', '.XXX.'],
	':': ['.....', '..X..', '..X..', '.....', '..X..', '..X..', '.....'],
	'?': ['.XXX.', 'X...X', '....X', '...X.', '..X..', '.....', '..X..'],
	'A': ['.XXX.', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'],
	'B': ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X...X', 'X...X', 'XXXX.'],
	'C': ['.XXX.', 'X...X', 'X....', 'X....', 'X....', 'X...X', '.XXX.'],
	'D': ['XXXX.', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', 'XXXX.'],
	'E': ['XXXXX', 'X....', 'X....', 'XXXX.', 'X....', 'X....', 'XXXXX'],
	'F': ['XXXXX', 'X....', 'X....', 'XXXX.', 'X....', 'X....', 'X....'],
	'G': ['.XXX.', 'X...X', 'X....', 'X.XXX', 'X...X', 'X...X', '.XXXX'],
	'H': ['X...X', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'],
	'I': ['.XXX.', '..X..', '..X..', '..X..', '..X..', '..X..', '.XXX.'],
	'J': ['..XXX', '...X.', '...X.', '...X.', '...X.', 'X..X.', '.XX..'],
	'K': ['X...X', 'X..X.', 'X.X..', 'XX...', 'X.X..', 'X..X.', 'X...X'],
	'L': ['X....', 'X....', 'X....', 'X....', 'X....', 'X....', 'XXXXX'],
	'M': ['X...X', 'XX.XX', 'X.X.X', 'X.X.X', 'X...X', 'X...X', 'X...X'],
	'N': ['X...X', 'XX..X', 'X.X.X', 'X..XX', 'X...X', 'X...X', 'X...X'],
	'O': ['.XXX.', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
	'P': ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X....', 'X....', 'X....'],
	'Q': ['.XXX.', 'X...X', 'X...X', 'X...X', 'X.X.X', 'X..X.', '.XX.X'],
	'R': ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X.X..', 'X..X.', 'X...X'],
	'S': ['.XXXX', 'X....', 'X....', '.XXX.', '....X', '....X', 'XXXX.'],
	'T': ['XXXXX', '..X..', '..X..', '..X..', '..X..', '..X..', '..X..'],
	'U': ['X...X', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
	'V': ['X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.X.X.', '..X..'],
	'W': ['X...X', 'X...X', 'X...X', 'X.X.X', 'X.X.X', 'XX.XX', 'X...X'],
	'X': ['X...X', 'X...X', '.X.X.', '..X..', '.X.X.', 'X...X', 'X...X'],
	'Y': ['X...X', 'X...X', '.X.X.', '..X..', '..X..', '..X..', '..X..'],
	'Z': ['XXXXX', '....X', '...X.', '..X..', '.X...', 'X....', 'XXXXX'],
	'#': ['.....', 'XXXX.', 'XXXX.', 'XXXX.', 'XXXX.', '.....', '.....'],
	'$': ['.....', 'XXXX.', 'X..X.', 'X..X.', 'XXXX.', '.....', '.....'],
	'^': ['.....', 'XX...', '.XXX.', 'XXXXX', '.XXX.', 'XX...', '.....'],
	'_': ['.....', '.....', '.....', '.....', '.....', '.....', 'XXXXX']
};

/** All characters, in the order of the cells in the texture. */
const CHARS = Object.keys(GLYPHS).join('');
const PER_ROW = 16;

/** Paints the font texture and registers the bitmap font (once per game). */
export function createLancerFont(scene: Phaser.Scene): void {
	createBigFont(scene);
	createHudFont(scene);
	if (scene.cache.bitmapFont.exists(FONT_KEY)) { return; }
	const rows = Math.ceil(CHARS.length / PER_ROW);
	const tex = scene.textures.createCanvas(FONT_KEY, PER_ROW * CW, rows * CH)!;
	const ctx = tex.getContext();
	const img = ctx.createImageData(PER_ROW * CW, rows * CH);
	const set = (x: number, y: number, r: number, g: number, b: number): void => {
		const i = (y * PER_ROW * CW + x) * 4;
		img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
	};
	[...CHARS].forEach((ch, n) => {
		const ox = (n % PER_ROW) * CW, oy = Math.floor(n / PER_ROW) * CH;
		const on = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < 5 && y < 7 && GLYPHS[ch][y][x] === 'X';
		// Shadow, then outline, then the glyph with its gradient
		for (let y = -1; y < 8; y++) {
			for (let x = -1; x < 6; x++) {
				if (on(x - 1, y - 1) && !on(x, y)) { set(ox + 1 + x, oy + 1 + y, 0, 0, 0); }
			}
		}
		for (let y = -1; y < 8; y++) {
			for (let x = -1; x < 6; x++) {
				if (!on(x, y) && (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1))) { set(ox + 1 + x, oy + 1 + y, 14, 10, 30); }
			}
		}
		for (let y = 0; y < 7; y++) {
			for (let x = 0; x < 5; x++) {
				if (!on(x, y)) { continue; }
				const c = y < 3 ? [255, 255, 255] : y < 5 ? [230, 236, 255] : [178, 190, 228];
				set(ox + 1 + x, oy + 1 + y, c[0], c[1], c[2]);
			}
		}
	});
	ctx.putImageData(img, 0, 0);
	tex.refresh();
	tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
	scene.cache.bitmapFont.add(FONT_KEY, Phaser.GameObjects.RetroFont.Parse(scene, {
		image: FONT_KEY, width: CW, height: CH, chars: CHARS, charsPerRow: PER_ROW,
		'spacing.x': 0, 'spacing.y': 0, 'offset.x': 0, 'offset.y': 0, lineSpacing: 0
	}));
}

/** Key of the bold HUD font: arcade score digits and labels. */
export const HUD_KEY = 'lancer-hud';
/** Cell of a bold HUD glyph: the 6x7 bold glyph, its outline and a one texel shadow. */
const HW = 6 + 2 + 1, HH = 7 + 2 + 1;

/**
 * Paints the bold HUD font: two texel strokes like the score digits of 80s arcade
 * boards, shaded like chrome (white top, a darker band across the middle), with a dark
 * outline and a hard shadow so it reads over any background without a panel.
 */
function createHudFont(scene: Phaser.Scene): void {
	if (scene.cache.bitmapFont.exists(HUD_KEY)) { return; }
	const rows = Math.ceil(CHARS.length / PER_ROW), w = PER_ROW * HW, h = rows * HH;
	const tex = scene.textures.createCanvas(HUD_KEY, w, h)!;
	const ctx = tex.getContext();
	const img = ctx.createImageData(w, h);
	const set = (x: number, y: number, c: readonly number[]): void => {
		const i = (y * w + x) * 4;
		img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
	};
	[...CHARS].forEach((ch, n) => {
		const ox = (n % PER_ROW) * HW + 1, oy = Math.floor(n / PER_ROW) * HH + 1;
		const thin = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < 5 && y < 7 && GLYPHS[ch][y][x] === 'X';
		const on = (x: number, y: number): boolean => thin(x, y) || thin(x - 1, y);
		const edge = (x: number, y: number): boolean => !on(x, y) && (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1) || on(x - 1, y - 1) || on(x + 1, y + 1) || on(x - 1, y + 1) || on(x + 1, y - 1));
		// Shadow: the outline shape, one texel down and right
		for (let y = 0; y < 9; y++) {
			for (let x = 0; x < 8; x++) {
				if (on(x - 1, y - 1) || edge(x - 1, y - 1)) { set(ox + x, oy + y, [4, 2, 12]); }
			}
		}
		for (let y = -1; y < 8; y++) {
			for (let x = -1; x < 7; x++) {
				if (edge(x, y)) { set(ox + x, oy + y, [20, 12, 40]); }
			}
		}
		for (let y = 0; y < 7; y++) {
			for (let x = 0; x < 6; x++) {
				if (!on(x, y)) { continue; }
				const c = y < 2 ? [255, 255, 255] : y < 3 ? [240, 242, 255] : y === 3 ? [168, 174, 210] : y < 6 ? [222, 226, 246] : [186, 192, 226];
				set(ox + x, oy + y, c);
			}
		}
	});
	ctx.putImageData(img, 0, 0);
	tex.refresh();
	tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
	scene.cache.bitmapFont.add(HUD_KEY, Phaser.GameObjects.RetroFont.Parse(scene, {
		image: HUD_KEY, width: HW, height: HH, chars: CHARS, charsPerRow: PER_ROW,
		'spacing.x': 0, 'spacing.y': 0, 'offset.x': 0, 'offset.y': 0, lineSpacing: 0
	}));
}

/** Key of the big banner font: bold strokes, chrome shading and a soft glow. */
export const BIG_KEY = 'lancer-big';
/** Glow margin around a big glyph, texels. */
const GLOW = 4;
/** Cell of a big glyph: the 6x7 bold glyph, its outline and the glow around it. */
export const BW = 6 + 2 + GLOW * 2, BH = 7 + 2 + GLOW * 2;
/** Big glyphs overlap by the glow margins: the letter spacing that undoes them. */
export const BIG_SPACING = -(GLOW * 2);

/**
 * Paints the big banner font: each 5x7 glyph made bold (every stroke two texels wide,
 * like the 80s arcade fonts), shaded like chrome (bright top, a dark horizon line, a
 * lighter bottom), outlined, and set in a glow that fades out over four texels.
 */
function createBigFont(scene: Phaser.Scene): void {
	if (scene.cache.bitmapFont.exists(BIG_KEY)) { return; }
	const rows = Math.ceil(CHARS.length / PER_ROW), w = PER_ROW * BW, h = rows * BH;
	const tex = scene.textures.createCanvas(BIG_KEY, w, h)!;
	const ctx = tex.getContext();
	const img = ctx.createImageData(w, h);
	const set = (x: number, y: number, c: readonly number[], a = 255): void => {
		const i = (y * w + x) * 4;
		if (img.data[i + 3] >= a) { return; }
		img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = a;
	};
	[...CHARS].forEach((ch, n) => {
		const ox = (n % PER_ROW) * BW + GLOW + 1, oy = Math.floor(n / PER_ROW) * BH + GLOW + 1;
		const thin = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < 5 && y < 7 && GLYPHS[ch][y][x] === 'X';
		const on = (x: number, y: number): boolean => thin(x, y) || thin(x - 1, y);
		// A hard drop shadow, two texels down and right
		for (let y = 0; y < 9; y++) {
			for (let x = 0; x < 8; x++) {
				if (on(x - 2, y - 2) || on(x - 1, y - 2) || on(x - 2, y - 1)) { set(ox + x, oy + y, [8, 4, 20], 255); }
			}
		}
		// Outline
		for (let y = -1; y < 8; y++) {
			for (let x = -1; x < 7; x++) {
				if (!on(x, y) && (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1) || on(x - 1, y - 1) || on(x + 1, y + 1))) {
					const i = ((oy + y) * w + ox + x) * 4;
					img.data[i] = 16; img.data[i + 1] = 10; img.data[i + 2] = 34; img.data[i + 3] = 255;
				}
			}
		}
		// Chrome strokes
		for (let y = 0; y < 7; y++) {
			for (let x = 0; x < 6; x++) {
				if (!on(x, y)) { continue; }
				const c = y === 0 ? [255, 255, 255] : y < 3 ? [236, 240, 255] : y === 3 ? [120, 128, 170] : y < 6 ? [200, 206, 236] : [150, 158, 200];
				const i = ((oy + y) * w + ox + x) * 4;
				// A bright edge on the left of each stroke
				const k = on(x - 1, y) ? 1 : 1.08;
				img.data[i] = Math.min(255, c[0] * k); img.data[i + 1] = Math.min(255, c[1] * k); img.data[i + 2] = Math.min(255, c[2] * k); img.data[i + 3] = 255;
			}
		}
	});
	ctx.putImageData(img, 0, 0);
	tex.refresh();
	tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
	scene.cache.bitmapFont.add(BIG_KEY, Phaser.GameObjects.RetroFont.Parse(scene, {
		image: BIG_KEY, width: BW, height: BH, chars: CHARS, charsPerRow: PER_ROW,
		'spacing.x': 0, 'spacing.y': 0, 'offset.x': 0, 'offset.y': 0, lineSpacing: 0
	}));
}

/**
 * @classdesc
 * HUD text in the pixel font, at a whole-number scale so the pixels stay crisp. It
 * keeps the small API the HUD used with Phaser Text: `setColor()` tints it, and
 * `setScale()` is relative to the text's base scale.
 */
export class PixelText extends Phaser.GameObjects.BitmapText {
	constructor(scene: Phaser.Scene, x: number, y: number, readonly base: number, font = FONT_KEY) {
		super(scene, x, y, font, '', font === HUD_KEY ? HH : CH);
		this.setCenterAlign();
		this.setLineSpacing(4);
		super.setScale(base);
		scene.add.existing(this);
	}

	/** Sets the text; characters the font lacks are mapped to its own. */
	override setText(value: string | string[]): this {
		const s = Array.isArray(value) ? value.join('\n') : value;
		return super.setText(s.toUpperCase().replace(/■/g, '#').replace(/□/g, '$').replace(/▶/g, '^'));
	}

	/** Tints the text with a CSS color ('#rrggbb'). */
	setColor(color: string): this {
		this.setTint(parseInt(color.slice(1), 16));
		return this;
	}

	/** Scale relative to the base scale. */
	override setScale(x = 1, y?: number): this {
		const b = this.base ?? 1;
		return super.setScale(x * b, (y ?? x) * b);
	}
}

/** Mixes two 0xRRGGBB colors. */
function mixRgb(a: number, b: number, t: number): number {
	const ch = (s: number): number => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
	return ch(16) | ch(8) | ch(0);
}

/**
 * @classdesc
 * Big banner text in the demoscene manner: the letters drop in one after another,
 * ride a sine wave, wobble, and carry a copper gradient that runs through the colors
 * of the rainbow under a highlight in the text's own color. Same small API as PixelText.
 */
export class WaveText extends Phaser.GameObjects.DynamicBitmapText {
	/** Scene time (ms) when the text last changed: the letters drop in from then. */
	private bornAt = 0;
	private color = 0xffffff;
	/** Height of a slow, gentle wave, font texels (0 = still). */
	amp = 0;
	constructor(scene: Phaser.Scene, x: number, y: number, readonly base: number) {
		super(scene, x, y, BIG_KEY, '', BH);
		this.setCenterAlign();
		this.setLetterSpacing(BIG_SPACING + 1);
		this.setLineSpacing(BIG_SPACING + 4);
		super.setScale(base);
		scene.add.existing(this);
		this.setDisplayCallback(d => {
			const t = scene.time.now / 1000, i = d.index, born = (scene.time.now - this.bornAt) / 1000;
			// Drop in: each letter a little after the previous one, with an overshoot; then
			// the letters stand still, arcade style
			const k = Math.max(0, Math.min(1, (born - i * 0.035) / 0.32));
			const e = k === 0 ? 0 : 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2);
			// Phaser counts the overlap of the last glyph in the width: re-center
			d.x += -(BIG_SPACING + 1) / 2;
			d.y += -(1 - e) * 26 + Math.sin(t * 2.2 - i * 0.35) * this.amp;
			d.scale = k === 0 ? 0 : 1;
			// The text's color, white on top; a shine sweeps across every couple of seconds
			const shine = Math.max(0, 1 - Math.abs(((t * 1.4) % 3) * 12 - 6 - i * 1.2) / 2.2);
			const top = mixRgb(mixRgb(this.color, 0xffffff, 0.55), 0xffffff, shine);
			const bottom = mixRgb(this.color, 0xffffff, shine * 0.8);
			d.tint.topLeft = d.tint.topRight = top;
			d.tint.bottomLeft = d.tint.bottomRight = bottom;
			return d;
		});
	}

	/** Sets the text; a new text drops in again. */
	override setText(value: string | string[]): this {
		const s = (Array.isArray(value) ? value.join('\n') : value).toUpperCase().replace(/■/g, '#').replace(/□/g, '$').replace(/▶/g, '^');
		if (s !== this.text) { this.bornAt = this.scene?.time.now ?? 0; }
		return super.setText(s);
	}

	/** The base color of the gradient ('#rrggbb'). */
	setColor(color: string): this {
		this.color = parseInt(color.slice(1), 16);
		return this;
	}

	/** Scale relative to the base scale. */
	override setScale(x = 1, y?: number): this {
		const b = this.base ?? 1;
		return super.setScale(x * b, (y ?? x) * b);
	}
}
