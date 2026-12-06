import type * as Phaser from 'phaser';

/**
 * Small pixel art helpers shared by the generated art of "Dungeons & Kanas": every
 * texture is drawn pixel by pixel from a function on a canvas at runtime.
 */

/** An RGB color, 0-255 per channel. */
export type RGB = readonly [number, number, number];
/** Returns the color of the logical pixel (x, y), or null for transparent. */
export type PixelFn = (x: number, y: number) => RGB | null;

/** Deterministic hash -> 0..1. */
export function hash(x: number, y: number, seed = 0): number {
	let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Scales a color (clamped). */
export function shade(c: RGB, f: number): RGB {
	return [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f))];
}

/** Mixes two colors; t = 0 gives a, 1 gives b. */
export function mix(a: RGB, b: RGB, t: number): RGB {
	t = Math.max(0, Math.min(1, t));
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Inside an ellipse? */
export function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean {
	const dx = (x - cx) / rx, dy = (y - cy) / ry;
	return dx * dx + dy * dy <= 1;
}

/** Distance from a point to the segment a-b. */
export function seg(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
	const vx = bx - ax, vy = by - ay;
	const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
	return Math.hypot(x - ax - vx * t, y - ay - vy * t);
}

/** Inside the triangle a-b-c? */
export function inTri(x: number, y: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
	const s = (a: number, b: number, c: number, d: number, e: number, f: number): number => (a - e) * (d - f) - (c - e) * (b - f);
	const d1 = s(x, y, ax, ay, bx, by), d2 = s(x, y, bx, by, cx, cy), d3 = s(x, y, cx, cy, ax, ay);
	return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

/**
 * A shaded ellipsoid, lit from the top left: diffuse light, a specular highlight and a
 * darker rim. This is what gives the sprites their rounded "RPG" look.
 *
 * @returns The color at (x, y), or null outside the ellipse.
 */
export function sphere(x: number, y: number, cx: number, cy: number, rx: number, ry: number, base: RGB, gloss = 0.6): RGB | null {
	const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
	const d = nx * nx + ny * ny;
	if (d > 1) { return null; }
	const nz = Math.sqrt(1 - d);
	const light = Math.max(0, -nx * 0.5 - ny * 0.6 + nz * 0.62);
	let c = shade(base, 0.42 + light * 0.85);
	const spec = Math.pow(light, 14) * gloss;
	if (spec > 0.05) { c = mix(c, [255, 255, 245], spec); }
	// Bounce light from below on the rim
	if (d > 0.8 && ny > 0.3) { c = mix(c, shade(base, 1.1), 0.25); }
	return c;
}

/**
 * Paints w x h logical pixels, `scale` real pixels each, at (ox, oy). With `outline` a
 * dark one pixel border is added around every opaque area (for sprites).
 */
export function paint(ctx: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number, scale: number, fn: PixelFn, outline = false): void {
	const grid: (RGB | null)[] = [];
	for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) { grid.push(fn(x, y)); } }
	if (outline) {
		const solid = grid.map(c => c !== null);
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				if (solid[y * w + x]) { continue; }
				const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
					const nx = x + dx, ny = y + dy;
					return nx >= 0 && ny >= 0 && nx < w && ny < h && solid[ny * w + nx];
				});
				if (near) { grid[y * w + x] = [18, 10, 22]; }
			}
		}
	}
	const img = ctx.createImageData(w * scale, h * scale);
	const d = img.data;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const c = grid[y * w + x];
			if (!c) { continue; }
			for (let sy = 0; sy < scale; sy++) {
				for (let sx = 0; sx < scale; sx++) {
					const i = ((y * scale + sy) * w * scale + x * scale + sx) * 4;
					d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
				}
			}
		}
	}
	ctx.putImageData(img, ox, oy);
}

/** Creates a canvas texture, or returns null if it exists already. */
export function canvas(scene: Phaser.Scene, key: string, w: number, h: number): { tex: Phaser.Textures.CanvasTexture; ctx: CanvasRenderingContext2D } | null {
	if (scene.textures.exists(key)) { return null; }
	const tex = scene.textures.createCanvas(key, w, h)!;
	return { tex, ctx: tex.getContext() };
}
