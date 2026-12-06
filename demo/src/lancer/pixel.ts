import type * as Phaser from 'phaser';

/**
 * A tiny pixel art painter. All art of "Nova Lancer" is drawn with it at runtime: shapes
 * are filled from a color ramp (dark to light) with a light source at the top left, and the
 * steps between the ramp colors are ordered-dithered, the way 16 bit era sprites were
 * shaded. `outline()` adds the dark contour that makes sprites read against any
 * background.
 */

/** An RGB color, components 0..255. */
export type RGB = readonly [number, number, number];
/** A color ramp from dark to light. */
export type Ramp = readonly RGB[];

/** Parses 0xRRGGBB into an RGB triple. */
export function rgb(hex: number): RGB {
	return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

/** Builds a ramp from 0xRRGGBB values, dark to light. */
export function ramp(...hex: number[]): Ramp {
	return hex.map(rgb);
}

/** Mixes two colors; `t` = 0 gives `a`, 1 gives `b`. */
export function mix(a: RGB, b: RGB, t: number): RGB {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Scales a color. */
export function scaleRGB(c: RGB, f: number): RGB {
	return [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
}

/** 4x4 Bayer matrix, normalized to 0..1: the ordered dither pattern. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);

/** Threshold of the ordered dither at a pixel. */
export function dither(x: number, y: number): number {
	return BAYER[(y & 3) * 4 + (x & 3)];
}

/**
 * Picks a color of a ramp for a brightness from 0 to 1, dithering between the two nearest
 * entries.
 */
export function pick(r: Ramp, lum: number, x: number, y: number): RGB {
	const v = Math.max(0, Math.min(0.9999, lum)) * (r.length - 1);
	const i = Math.floor(v);
	return v - i > dither(x, y) && i + 1 < r.length ? r[i + 1] : r[i];
}

/** A repeatable pseudo random number for an integer position, 0..1. */
export function hash(x: number, y: number, seed = 0): number {
	let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Light direction (x right, y down, z towards the viewer), normalized. */
const LX = -0.55, LY = -0.62, LZ = 0.56;

/** Shading modes of the filled shapes. */
export type Shade = 'sphere' | 'flat' | 'vgrad' | 'hgrad' | 'cylH' | 'cylV' | 'box';

/**
 * @classdesc
 * A small RGBA bitmap with drawing primitives.
 */
export class Pix {
	/** RGBA bytes, 4 per pixel. */
	readonly data: Uint8ClampedArray;

	constructor(readonly w: number, readonly h: number) {
		this.data = new Uint8ClampedArray(w * h * 4);
	}

	/** Sets one pixel (ignored outside the bitmap). */
	px(x: number, y: number, c: RGB, a = 255): this {
		x |= 0; y |= 0;
		if (x < 0 || y < 0 || x >= this.w || y >= this.h) { return this; }
		const i = (y * this.w + x) * 4;
		this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = a;
		return this;
	}

	/** True if the pixel is opaque. */
	solid(x: number, y: number): boolean {
		if (x < 0 || y < 0 || x >= this.w || y >= this.h) { return false; }
		return this.data[(y * this.w + x) * 4 + 3] > 0;
	}

	/** Clears one pixel. */
	clear(x: number, y: number): this {
		if (x >= 0 && y >= 0 && x < this.w && y < this.h) { this.data[(y * this.w + x) * 4 + 3] = 0; }
		return this;
	}

	/** Calls `fn` for every pixel and sets it to the returned color (null leaves it). */
	each(fn: (x: number, y: number) => RGB | null): this {
		for (let y = 0; y < this.h; y++) {
			for (let x = 0; x < this.w; x++) {
				const c = fn(x, y);
				if (c) { this.px(x, y, c); }
			}
		}
		return this;
	}

	/**
	 * Fills an ellipse. `shade` sphere lights it like a ball; `bias` brightens (+) or darkens
	 * (-) the whole shape.
	 */
	ellipse(cx: number, cy: number, rx: number, ry: number, r: Ramp, shade: Shade = 'sphere', bias = 0): this {
		for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
			for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
				const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
				const d = nx * nx + ny * ny;
				if (d > 1) { continue; }
				let lum: number;
				if (shade === 'sphere') {
					const nz = Math.sqrt(1 - d);
					lum = Math.max(0, nx * LX + ny * LY + nz * LZ) * 0.95 + 0.08;
					// A rim of reflected light on the dark side
					if (d > 0.72 && nx * LX + ny * LY < -0.2) { lum += 0.18; }
				}
				else { lum = this.shadeAt(shade, nx, ny); }
				this.px(x, y, pick(r, lum + bias, x, y));
			}
		}
		return this;
	}

	/** Brightness of a flat shading mode at normalized coordinates -1..1. */
	private shadeAt(shade: Shade, nx: number, ny: number): number {
		switch (shade) {
			case 'flat': return 0.6;
			case 'vgrad': return 0.85 - (ny + 1) * 0.35;
			case 'hgrad': return 0.85 - (nx + 1) * 0.35;
			case 'cylH': return Math.max(0, Math.sqrt(Math.max(0, 1 - ny * ny)) * 0.8 - ny * 0.45) + 0.08;
			case 'cylV': return Math.max(0, Math.sqrt(Math.max(0, 1 - nx * nx)) * 0.8 - nx * 0.45) + 0.08;
			case 'box': {
				const e = Math.max(Math.abs(nx), Math.abs(ny));
				if (e > 0.8) { return nx + ny < 0 ? 0.95 : 0.2; }
				return 0.6;
			}
			default: return 0.6;
		}
	}

	/** Fills a rectangle. */
	rect(x: number, y: number, w: number, h: number, r: Ramp, shade: Shade = 'box', bias = 0): this {
		for (let j = 0; j < h; j++) {
			for (let i = 0; i < w; i++) {
				const nx = ((i + 0.5) / w) * 2 - 1, ny = ((j + 0.5) / h) * 2 - 1;
				let lum = this.shadeAt(shade, nx, ny);
				if (shade === 'box') {
					// Bevel of one pixel instead of a relative border
					lum = i === 0 || j === 0 ? 0.95 : i === w - 1 || j === h - 1 ? 0.2 : 0.6;
				}
				this.px(x + i, y + j, pick(r, lum + bias, x + i, y + j));
			}
		}
		return this;
	}

	/** Fills a polygon (even-odd rule) with a vertical gradient by default. */
	poly(pts: readonly (readonly [number, number])[], r: Ramp, shade: Shade = 'vgrad', bias = 0): this {
		let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
		for (const [x, y] of pts) {
			minY = Math.min(minY, y); maxY = Math.max(maxY, y); minX = Math.min(minX, x); maxX = Math.max(maxX, x);
		}
		for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
			const yc = y + 0.5;
			const xs: number[] = [];
			for (let i = 0; i < pts.length; i++) {
				const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
				if ((y1 <= yc && y2 > yc) || (y2 <= yc && y1 > yc)) {
					xs.push(x1 + ((yc - y1) / (y2 - y1)) * (x2 - x1));
				}
			}
			xs.sort((a, b) => a - b);
			for (let k = 0; k + 1 < xs.length; k += 2) {
				for (let x = Math.round(xs[k]); x < Math.round(xs[k + 1]); x++) {
					const nx = ((x + 0.5 - minX) / Math.max(1, maxX - minX)) * 2 - 1;
					const ny = ((yc - minY) / Math.max(1, maxY - minY)) * 2 - 1;
					this.px(x, y, pick(r, this.shadeAt(shade, nx, ny) + bias, x, y));
				}
			}
		}
		return this;
	}

	/** Draws a line of a given thickness in one color. */
	line(x0: number, y0: number, x1: number, y1: number, c: RGB, width = 1): this {
		const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
		const h = (width - 1) / 2;
		for (let i = 0; i <= n; i++) {
			const t = i / n;
			const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
			for (let dy = -h; dy <= h; dy++) {
				for (let dx = -h; dx <= h; dx++) { this.px(Math.round(x + dx), Math.round(y + dy), c); }
			}
		}
		return this;
	}

	/** A dithered glow: a disc whose density falls off from the center. */
	glow(cx: number, cy: number, radius: number, c: RGB, strength = 1): this {
		for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
			for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
				const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / radius;
				if (d < 1 && (1 - d) * strength > dither(x, y) && !this.solid(x, y)) { this.px(x, y, c); }
			}
		}
		return this;
	}

	/**
	 * Adds a one pixel contour around everything opaque. `inner` darkens the outermost
	 * opaque pixels of the shape on the shadow side instead of adding to it.
	 */
	outline(c: RGB = [12, 10, 22]): this {
		const add: number[] = [];
		for (let y = 0; y < this.h; y++) {
			for (let x = 0; x < this.w; x++) {
				if (this.solid(x, y)) { continue; }
				if (this.solid(x - 1, y) || this.solid(x + 1, y) || this.solid(x, y - 1) || this.solid(x, y + 1)) {
					add.push(x, y);
				}
			}
		}
		for (let i = 0; i < add.length; i += 2) { this.px(add[i], add[i + 1], c); }
		return this;
	}

	/** Copies the left half mirrored onto the right half. */
	mirrorX(): this {
		for (let y = 0; y < this.h; y++) {
			for (let x = 0; x < this.w >> 1; x++) {
				const s = (y * this.w + x) * 4, d = (y * this.w + (this.w - 1 - x)) * 4;
				for (let k = 0; k < 4; k++) { this.data[d + k] = this.data[s + k]; }
			}
		}
		return this;
	}

	/** Copies the top half mirrored onto the bottom half (for sprites symmetric about y). */
	mirrorY(): this {
		for (let y = 0; y < this.h >> 1; y++) {
			for (let x = 0; x < this.w; x++) {
				const s = (y * this.w + x) * 4, d = ((this.h - 1 - y) * this.w + x) * 4;
				for (let k = 0; k < 4; k++) { this.data[d + k] = this.data[s + k]; }
			}
		}
		return this;
	}

	/** Returns a horizontally flipped copy. */
	flipped(): Pix {
		const p = new Pix(this.w, this.h);
		for (let y = 0; y < this.h; y++) {
			for (let x = 0; x < this.w; x++) {
				const s = (y * this.w + x) * 4, d = (y * this.w + (this.w - 1 - x)) * 4;
				for (let k = 0; k < 4; k++) { p.data[d + k] = this.data[s + k]; }
			}
		}
		return p;
	}

	/** Draws another bitmap onto this one (opaque pixels only). */
	blit(src: Pix, ox: number, oy: number): this {
		for (let y = 0; y < src.h; y++) {
			for (let x = 0; x < src.w; x++) {
				const i = (y * src.w + x) * 4;
				if (src.data[i + 3]) { this.px(ox + x, oy + y, [src.data[i], src.data[i + 1], src.data[i + 2]]); }
			}
		}
		return this;
	}

	/** Replaces every opaque pixel by `fn` of its color (e.g. a white hit flash). */
	recolor(fn: (c: RGB) => RGB): this {
		for (let i = 0; i < this.data.length; i += 4) {
			if (!this.data[i + 3]) { continue; }
			const c = fn([this.data[i], this.data[i + 1], this.data[i + 2]]);
			this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2];
		}
		return this;
	}

	/** Writes text with the 3x5 glyphs of `GLYPHS`. */
	text(s: string, x: number, y: number, c: RGB): this {
		for (const ch of s) {
			const g = GLYPHS[ch];
			if (g) {
				for (let j = 0; j < 5; j++) {
					for (let i = 0; i < 3; i++) { if (g[j * 3 + i] === '1') { this.px(x + i, y + j, c); } }
				}
			}
			x += 4;
		}
		return this;
	}
}

/** 3x5 pixel glyphs for the letters printed on capsules and signs. */
const GLYPHS: Record<string, string> = {
	V: '101101101101010', L: '100100100100111', R: '110101110101101', M: '101111111101101',
	S: '011100010001110', O: '010101101101010', H: '101101111101101', B: '110101110101110',
	P: '110101110100100', '1': '010110010010111', '!': '010010010000010', X: '101101010101101'
};

/**
 * Puts a list of frames, all of the same size, into one new canvas texture: one row if
 * it fits into 2048 pixels, otherwise a grid. AnimationSheet numbers frames row by row.
 */
export function sheet(scene: Phaser.Scene, key: string, frames: Pix[]): void {
	if (scene.textures.exists(key)) { scene.textures.remove(key); }
	const fw = frames[0].w, fh = frames[0].h;
	const cols = Math.max(1, Math.min(frames.length, Math.floor(2048 / fw)));
	const rows = Math.ceil(frames.length / cols);
	const tex = scene.textures.createCanvas(key, cols * fw, rows * fh)!;
	const ctx = tex.getContext();
	frames.forEach((p, i) => {
		const img = ctx.createImageData(fw, fh);
		img.data.set(p.data);
		ctx.putImageData(img, (i % cols) * fw, Math.floor(i / cols) * fh);
	});
	tex.refresh();
}

/** Makes `n` frames by calling `fn` with the frame number. */
export function frames(n: number, w: number, h: number, fn: (p: Pix, f: number) => void): Pix[] {
	return Array.from({ length: n }, (_, f) => {
		const p = new Pix(w, h);
		fn(p, f);
		return p;
	});
}
