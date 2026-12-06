import type * as Phaser from 'phaser';
import { canvas, inEllipse, inTri, mix, paint, type PixelFn, type RGB, seg, shade, sphere } from './pixels';

/**
 * The yokai of "Dungeons & Kanas", drawn pixel by pixel at runtime: 48 x 48 logical
 * pixels per frame, shaded like round RPG sprites (see `sphere()`), two frames each.
 */

/** Texture key of the monster sheet. */
export const MONSTER_TEX = 'dk-monsters';
/** Size of one frame in the texture, in pixels (48 logical pixels, 2 pixels each). */
export const MONSTER_FRAME = 96;
/** Logical size of a frame. */
const S = 48;

/** The kinds of monsters, in the order of their frames. */
export const MONSTER_KINDS = ['mochi', 'komori', 'kasa', 'yurei', 'kappa', 'kitsune', 'gaikotsu', 'oni'] as const;
/** A kind of monster. */
export type MonsterKind = typeof MONSTER_KINDS[number];

/**
 * Which yokai live on each dungeon theme (index of THEMES), the most common first. The
 * guardian (oni) is on every floor.
 */
export const THEME_MONSTERS: MonsterKind[][] = [
	['mochi', 'komori', 'kappa', 'gaikotsu'],
	['kasa', 'kitsune', 'mochi', 'yurei'],
	['mochi', 'yurei', 'komori', 'kitsune'],
	['kappa', 'kasa', 'kitsune', 'komori'],
	['komori', 'yurei', 'kasa', 'gaikotsu']
];

/** Name prefixes of the yokai of each theme; the guardian has its own names. */
export const THEME_PREFIX = ['', '', 'Yuki-', 'Mori-', 'Kage-'];
/** The guardian of each theme. */
export const THEME_GUARDIAN = ['Aka-Oni', 'Kin-Oni', 'Ao-Oni', 'Midori-Oni', 'Kuro-Oni'];

/**
 * Color variants per theme: the same yokai, recolored to fit (icy, forest, shadow...).
 * Whites, blacks and the outline stay as they are.
 */
const TINTS: ((c: RGB) => RGB)[] = [
	c => c,
	c => [Math.min(255, c[0] * 1.05 + 20), c[1] * 0.95 + 18, c[2] * 0.7],
	c => mix([c[2], c[1], c[0]], [200, 230, 255], 0.3),
	c => [c[1] * 0.85, Math.min(255, c[0] * 0.95 + 10), c[2] * 0.8],
	c => mix([c[0] * 0.55 + c[2] * 0.25, c[1] * 0.35, c[2] * 0.6 + c[0] * 0.35], [40, 20, 60], 0.25)
];

/** The main body color of each kind (before the theme's tint). */
const BODY: Record<MonsterKind, RGB> = {
	mochi: [248, 150, 190], komori: [130, 80, 165], kasa: [205, 55, 45], yurei: [200, 215, 250],
	kappa: [90, 175, 90], kitsune: [238, 138, 45], gaikotsu: [235, 228, 208], oni: [215, 62, 48]
};

/**
 * The main color of a yokai as it appears on a theme (for its particles).
 *
 * @returns The color as 0xRRGGBB.
 */
export function monsterColor(theme: number, kind: MonsterKind): number {
	const [r, g, b] = TINTS[theme](BODY[kind]);
	return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

/**
 * The frame of a monster in the sheet: one row per theme, two frames per kind.
 *
 * @param theme - Theme index.
 * @param kind - The kind.
 * @param frame - 0 or 1.
 *
 * @returns The frame index for an AnimationSheet of MONSTER_FRAME sized frames.
 */
export function monsterFrame(theme: number, kind: MonsterKind, frame: number): number {
	return theme * MONSTER_KINDS.length * 2 + MONSTER_KINDS.indexOf(kind) * 2 + frame;
}

/** An eye: white, iris, pupil and a glint. Null outside of it. */
function eye(x: number, y: number, ex: number, ey: number, r: number, iris: RGB, blink = false): RGB | null {
	const dx = x + 0.5 - ex, dy = y + 0.5 - ey;
	const d = Math.hypot(dx, dy);
	if (d > r) { return null; }
	if (blink) { return Math.abs(dy) < 0.9 ? [24, 12, 20] : null; }
	if (d < r * 0.8) {
		// Two glints: a big one top left, a small one bottom right (anime style)
		if (Math.hypot(dx + r * 0.28, dy + r * 0.3) < r * 0.28) { return [255, 255, 255]; }
		if (Math.hypot(dx - r * 0.3, dy - r * 0.32) < r * 0.13 + 0.3) { return [255, 255, 255]; }
		if (d < r * 0.36) { return [16, 8, 16]; }
		// The iris is lighter at the bottom
		return mix(shade(iris, 0.6), iris, (dy / r + 1) / 1.6);
	}
	return [246, 240, 232];
}

/** Rosy cheeks under the eyes. */
function blush(x: number, y: number, lx: number, rx: number, cy: number): RGB | null {
	return inEllipse(x + 0.5, y + 0.5, lx, cy, 2.4, 1.3) || inEllipse(x + 0.5, y + 0.5, rx, cy, 2.4, 1.3) ? [255, 125, 150] : null;
}

/** Inside a rotated ellipse? */
function inRot(x: number, y: number, cx: number, cy: number, rx: number, ry: number, angle: number): boolean {
	const c = Math.cos(angle), s = Math.sin(angle);
	const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
	const u = (dx * c + dy * s) / rx, v = (-dx * s + dy * c) / ry;
	return u * u + v * v <= 1;
}

/** A small flame (foxfire / will-o'-wisp): a teardrop with a hot core. */
function flame(x: number, y: number, cx: number, cy: number, r: number): RGB | null {
	const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
	const inBall = dx * dx + dy * dy <= r * r;
	const inTip = dy < 0 && dy > -r * 2.4 && Math.abs(dx) < r * (1 + dy / (r * 2.4));
	if (!inBall && !inTip) { return null; }
	const t = Math.hypot(dx, dy * 0.7) / (r * 1.4);
	return mix([240, 255, 255], [60, 140, 255], t);
}

/** The pixel function of one frame of a monster. */
function monsterFn(kind: MonsterKind, f: number): PixelFn {
	switch (kind) {
		// A glossy rice-cake slime with a sprout; squashes in frame 1
		case 'mochi': return (x, y) => {
			const cy = f ? 35 : 33, rx = f ? 18 : 15, ry = f ? 10 : 12;
			const top = cy - ry;
			if (seg(x, y, 24, top + 1, 24, top - 3) < 0.8) { return [70, 140, 50]; }
			if (inRot(x, y, 28, top - 4, 4, 2, -0.5)) { return sphere(x, y, 28, top - 4, 4, 2.5, [110, 200, 80]) ?? [110, 200, 80]; }
			if (!inEllipse(x + 0.5, y + 0.5, 24, cy, rx, ry)) { return null; }
			const e = eye(x, y, 18.5, cy - 1, 3.2, [90, 40, 60]) ?? eye(x, y, 29.5, cy - 1, 3.2, [90, 40, 60]);
			if (e) { return e; }
			if (inEllipse(x + 0.5, y + 0.5, 14, cy + 3, 2.5, 1.4) || inEllipse(x + 0.5, y + 0.5, 34, cy + 3, 2.5, 1.4)) { return [255, 120, 150]; }
			if (y === Math.round(cy + 3) && Math.abs(x + 0.5 - 24) < 2.5 && (x === 22 || x === 25 || x === 23 || x === 24)) { return x === 23 || x === 24 ? [120, 30, 60] : null; }
			return sphere(x, y, 24, cy, rx, ry, [248, 150, 190], 0.9);
		};

		// A bat with glowing eyes; wings up in frame 0, down in frame 1
		case 'komori': return (x, y) => {
			// Drawn low in the frame: the bat perches on the floor
			y -= 15;
			const adx = Math.abs(x + 0.5 - 24);
			if (inTri(x, y, 17, 16, 20, 7, 23, 15) || inTri(x, y, 25, 15, 28, 7, 31, 16)) { return inTri(x, y, 18.5, 15, 20, 10, 21.5, 15) || inTri(x, y, 26.5, 15, 28, 10, 29.5, 15) ? [200, 110, 150] : [90, 55, 115]; }
			const body = sphere(x, y, 24, 22, 8, 9, [115, 72, 145], 0.4);
			if (body) {
				const e = eye(x, y, 20.5, 20, 3.4, [255, 200, 60]) ?? eye(x, y, 27.5, 20, 3.4, [255, 200, 60]);
				if (e) { return e; }
				const b = blush(x, y, 18, 30, 24.5);
				if (b) { return b; }
				if (y >= 26 && y <= 27 && (x === 22 || x === 25)) { return [250, 250, 250]; }
				return body;
			}
			if (adx < 7 || adx > 23) { return null; }
			const k = adx - 7;
			const topY = f ? 18 + k * 0.35 : 21 - k * 0.8;
			const botY = topY + (f ? 10 : 11) - k * 0.2 - Math.abs(Math.sin(k * 0.55)) * 4;
			if (y + 0.5 < topY || y + 0.5 > botY) { return null; }
			if (y + 0.5 < topY + 1.2) { return [150, 110, 180]; }
			if (Math.abs(Math.sin(k * 0.55)) > 0.97) { return [130, 95, 160]; }
			return shade([85, 45, 108], 0.8 + (botY - y) / 30);
		};

		// Kasa-obake: a one-eyed paper umbrella hopping on one leg
		case 'kasa': return (x, y) => {
			y += f ? 3 : 0;
			const adx = Math.abs(x + 0.5 - 24);
			// Canopy: a cone from the tip down to a scalloped rim
			const rim = 26 - Math.abs(Math.sin((x + 0.5) * 0.52)) * 2;
			if (y + 0.5 >= 5 && y + 0.5 <= rim && adx <= (y + 0.5 - 5) * 0.95 + 1) {
				const e = eye(x, y, 24, 17, 5.8, [255, 190, 50]);
				if (e) { return e; }
				const rib = Math.abs(((x + 0.5 - 24) / Math.max(1, y + 0.5 - 5)) * 4 % 1) < 0.12;
				if (rib) { return [110, 30, 25]; }
				const panel = Math.floor(((x + 0.5 - 24) / Math.max(1, y + 0.5 - 5) + 2) * 2) % 2;
				const base: RGB = y + 0.5 > rim - 3 ? [240, 225, 200] : panel ? [205, 55, 45] : [180, 40, 35];
				return shade(base, 0.75 + (1 - adx / 22) * 0.35);
			}
			if (y + 0.5 > 3 && y + 0.5 < 6 && adx < 1.2) { return [120, 80, 50]; }
			// The tongue
			if (seg(x, y, 25, 24, 29, 32) < 1.6) { return y > 29 ? [255, 130, 150] : [230, 80, 110]; }
			// Pole, hairy leg and geta sandal
			if (adx < 1.3 && y >= 26 && y < 34) { return [150, 100, 60]; }
			if (adx < 2 && y >= 34 && y < 42) { return (x + y) % 3 === 0 ? [150, 110, 90] : [220, 180, 150]; }
			if (y >= 42 && y < 44 && adx < 7) { return [150, 100, 55]; }
			if (y >= 44 && y < 47 && (Math.abs(x + 0.5 - 20) < 1.4 || Math.abs(x + 0.5 - 28) < 1.4)) { return [110, 70, 40]; }
			return null;
		};

		// Yūrei: a ghost in a white kimono with long black hair, fading into a wisp
		case 'yurei': return (x, y) => {
			const sway = Math.sin(y * 0.35 + (f ? 2 : 0)) * 3;
			if (inTri(x, y, 20, 8, 28, 8, 24, 4)) { return [255, 255, 255]; }
			const face = inEllipse(x + 0.5, y + 0.5, 24, 15, 5, 6.5);
			if (face) {
				const e = eye(x, y, 21.6, 15, 2.2, [90, 120, 200], false) ?? eye(x, y, 26.4, 15, 2.2, [90, 120, 200]);
				if (e) { return e; }
				const b = blush(x, y, 20.5, 27.5, 17.5);
				if (b) { return b; }
				if (y === 19 && Math.abs(x + 0.5 - 24) < 1.5) { return [120, 60, 90]; }
				return shade([225, 235, 252], 0.85 + (20 - y) / 60);
			}
			const hair = inEllipse(x + 0.5, y + 0.5, 24, 14, 8.5, 9) || (y > 14 && y < 31 && Math.abs(x + 0.5 - 24 - sway * 0.3) < 9 - (y - 14) * 0.15 && Math.abs(x + 0.5 - 24) > 4.5);
			if (hair) { return (x * 3 + y) % 5 === 0 ? [50, 50, 70] : [18, 18, 28]; }
			// Sleeves with drooping hands
			if (inEllipse(x + 0.5, y + 0.5, 15, 28, 5, 4) || inEllipse(x + 0.5, y + 0.5, 33, 28, 5, 4)) { return sphere(x, y, x < 24 ? 15 : 33, 28, 5, 4, [225, 232, 250], 0.3); }
			if (inEllipse(x + 0.5, y + 0.5, 15, 33, 1.6, 2.5) || inEllipse(x + 0.5, y + 0.5, 33, 33, 1.6, 2.5)) { return [210, 225, 245]; }
			// The robe narrowing into a tail
			const cx = 24 + (y > 34 ? sway : 0);
			const w = y < 36 ? 7 + (y - 20) * 0.25 : 11 - (y - 36) * 1.1;
			if (y >= 20 && y < 47 && Math.abs(x + 0.5 - cx) < w) {
				const collar = y < 28 && Math.abs(Math.abs(x + 0.5 - 24) - (y - 20) * 0.6) < 0.7;
				if (collar) { return [120, 130, 170]; }
				return shade(mix([235, 240, 252], [140, 170, 230], (y - 30) / 18), 0.8 + (1 - Math.abs(x + 0.5 - cx) / w) * 0.3);
			}
			return null;
		};

		// Kappa: a river imp with a water dish, beak and shell
		case 'kappa': return (x, y) => {
			const armY = f ? 20 : 35;
			if (seg(x, y, 14, 28, 9, armY) < 2.2) { return sphere(x, y, 11, (28 + armY) / 2, 4, 9, [80, 165, 85], 0.3) ?? [80, 165, 85]; }
			if (inEllipse(x + 0.5, y + 0.5, 8.5, armY, 2.5, 2.5)) { return [100, 190, 100]; }
			if (seg(x, y, 34, 28, 39, 35) < 2.2) { return [75, 155, 80]; }
			if (inEllipse(x + 0.5, y + 0.5, 19, 44, 4, 2.5) || inEllipse(x + 0.5, y + 0.5, 29, 44, 4, 2.5)) { return [70, 150, 75]; }
			if (inEllipse(x + 0.5, y + 0.5, 24, 9, 7, 2.2)) { return sphere(x, y, 24, 9, 7, 2.4, [200, 230, 235], 1) ?? [200, 230, 235]; }
			if (inEllipse(x + 0.5, y + 0.5, 24, 10, 9, 3.8)) { return (x % 2) ? [40, 90, 50] : [30, 70, 40]; }
			const head = sphere(x, y, 24, 17, 10, 9, [95, 180, 95], 0.5);
			if (head) {
				const e = eye(x, y, 19.5, 15, 3.8, [70, 50, 30]) ?? eye(x, y, 28.5, 15, 3.8, [70, 50, 30]);
				if (e) { return e; }
				const b = blush(x, y, 16, 32, 20);
				if (b) { return b; }
				if (inEllipse(x + 0.5, y + 0.5, 24, 21, 4.5, 2.6)) { return sphere(x, y, 24, 21, 4.5, 2.6, [245, 195, 55], 0.8) ?? [245, 195, 55]; }
				return head;
			}
			const body = sphere(x, y, 24, 32, 11, 11, [85, 165, 85], 0.3);
			if (body) {
				if (inEllipse(x + 0.5, y + 0.5, 24, 33, 6, 8)) { return (y % 3 === 0) ? [190, 175, 100] : [225, 212, 135]; }
				return body;
			}
			if (inEllipse(x + 0.5, y + 0.5, 24, 31, 13.5, 12.5)) { return (x + y) % 4 === 0 ? [100, 65, 35] : [145, 100, 55]; }
			return null;
		};

		// Kitsune: a sitting fox spirit with three tails and floating foxfire
		case 'kitsune': return (x, y) => {
			const fire = flame(x, y, 6, f ? 12 : 15, 3) ?? flame(x, y, 42, f ? 9 : 6, 3);
			if (fire) { return fire; }
			if (inTri(x, y, 13, 13, 16, 2, 20, 11) || inTri(x, y, 24, 11, 28, 2, 31, 13)) {
				if (y < 6) { return [60, 30, 30]; }
				return inTri(x, y, 15, 12, 16.5, 5, 19, 11) || inTri(x, y, 25, 11, 27.5, 5, 29, 12) ? [180, 70, 60] : [235, 135, 45];
			}
			const head = sphere(x, y, 22, 17, 9, 8, [238, 138, 45], 0.4);
			if (head) {
				if ((y === 16 || y === 15) && (Math.abs(x + 0.5 - 18) < 2 || Math.abs(x + 0.5 - 26) < 2) && (y === 16 || Math.abs(x + 0.5 - 18) > 1 && Math.abs(x + 0.5 - 26) > 1)) { return [30, 15, 15]; }
				if (y === 12 && (Math.abs(x + 0.5 - 18) < 1.5 || Math.abs(x + 0.5 - 26) < 1.5)) { return [215, 35, 40]; }
				if (inEllipse(x + 0.5, y + 0.5, 22, 20.5, 1.2, 0.9)) { return [25, 15, 15]; }
				const b = blush(x, y, 16, 28, 19);
				if (b) { return b; }
				if (inEllipse(x + 0.5, y + 0.5, 22, 21.5, 4.5, 3.2)) { return [252, 246, 236]; }
				return head;
			}
			for (let i = 0; i < 3; i++) {
				const a = -0.9 + i * 0.55 + (f ? 0.08 : 0);
				const cx = 31 + Math.cos(a) * 8, cy = 34 + Math.sin(a) * 9;
				if (inRot(x, y, cx, cy, 10, 4.2, a)) {
					const tip = Math.hypot(x + 0.5 - (31 + Math.cos(a) * 16), y + 0.5 - (34 + Math.sin(a) * 17)) < 4.5;
					return tip ? [252, 248, 240] : shade([230, 125, 40], 0.85 + i * 0.08);
				}
			}
			const body = sphere(x, y, 22, 34, 10, 11, [230, 125, 40], 0.3);
			if (body) { return inEllipse(x + 0.5, y + 0.5, 22, 33, 5, 9) ? [250, 245, 235] : body; }
			if (inEllipse(x + 0.5, y + 0.5, 17, 45, 3.5, 2) || inEllipse(x + 0.5, y + 0.5, 27, 45, 3.5, 2)) { return [250, 240, 230]; }
			return null;
		};

		// Gaikotsu samurai: a skeleton in red lacquered armour with a kabuto and a katana
		case 'gaikotsu': return (x, y) => {
			const [kx0, ky0, kx1, ky1] = f ? [41, 3, 33, 30] : [37, 6, 37, 34];
			if (seg(x, y, kx0, ky0, (kx0 + kx1 * 3) / 4, (ky0 + ky1 * 3) / 4) < 1) { return [215, 228, 240]; }
			if (seg(x, y, (kx0 + kx1 * 3) / 4, (ky0 + ky1 * 3) / 4, kx1, ky1) < 1.2) { return (x + y) % 2 ? [40, 30, 50] : [140, 30, 40]; }
			if (Math.hypot(x + 0.5 - (kx0 + kx1 * 3) / 4, y + 0.5 - (ky0 + ky1 * 3) / 4) < 2.3) { return [200, 160, 60]; }
			if (seg(x, y, 24, 6, 16, 1) < 1 || seg(x, y, 24, 6, 32, 1) < 1) { return [240, 190, 60]; }
			if (inEllipse(x + 0.5, y + 0.5, 24, 10, 9.5, 6) && y < 11) { return sphere(x, y, 24, 11, 9.5, 7, [70, 65, 85], 0.7) ?? [70, 65, 85]; }
			if (y >= 10 && y < 13 && Math.abs(x + 0.5 - 24) < 11 && Math.abs(x + 0.5 - 24) > 7) { return [55, 50, 70]; }
			const skull = sphere(x, y, 24, 14, 6.5, 7, [238, 230, 208], 0.5);
			if (skull) {
				if (inEllipse(x + 0.5, y + 0.5, 21.5, 13.5, 1.8, 2.2) || inEllipse(x + 0.5, y + 0.5, 26.5, 13.5, 1.8, 2.2)) {
					const ex = x < 24 ? 21.5 : 26.5;
					if (Math.hypot(x + 0.5 - ex + 0.6, y + 0.5 - 12.8) < 0.8) { return [255, 255, 255]; }
					return inEllipse(x + 0.5, y + 0.5, ex, 13.8, 1.1, 1.1) ? (f ? [255, 90, 60] : [120, 220, 255]) : [25, 10, 15];
				}
				if (y >= 18 && (x % 2 === 0)) { return [60, 45, 40]; }
				return skull;
			}
			// Armour: shoulder guards and a plated torso
			if ((x >= 11 && x <= 17 || x >= 31 && x <= 37) && y >= 21 && y <= 29) { return y % 3 === 0 ? [240, 200, 80] : shade([175, 35, 40], 0.85 + (29 - y) / 30); }
			if (x >= 17 && x <= 31 && y >= 21 && y <= 34) {
				if (y % 3 === 0) { return x % 3 === 0 ? [240, 200, 80] : [70, 15, 20]; }
				return shade([190, 40, 45], 0.75 + (1 - Math.abs(x + 0.5 - 24) / 8) * 0.35);
			}
			if (seg(x, y, 21, 34, 20, 46) < 1.3 || seg(x, y, 27, 34, 28, 46) < 1.3) { return [230, 222, 200]; }
			if (seg(x, y, 34, 29, kx1, ky1 - 3) < 1.2 || seg(x, y, 14, 29, 12, 38) < 1.2) { return [230, 222, 200]; }
			return null;
		};

		// Oni: a red ogre with horns, a tiger skin and a studded iron club
		case 'oni': return (x, y) => {
			const [cx0, cy0, cx1, cy1] = f ? [43, 2, 37, 36] : [41, 4, 41, 38];
			const tclub = ((x + 0.5 - cx1) * (cx0 - cx1) + (y + 0.5 - cy1) * (cy0 - cy1)) / ((cx0 - cx1) ** 2 + (cy0 - cy1) ** 2);
			if (seg(x, y, cx0, cy0, cx1, cy1) < 1.2 + Math.max(0, Math.min(1, tclub)) * 2.4) {
				return (x * 7 + y * 3) % 9 === 0 && tclub > 0.3 ? [230, 230, 240] : shade([80, 78, 95], 0.8 + (x % 3) * 0.12);
			}
			if (seg(x, y, 33, 28, cx1, cy1 - 8) < 2.6) { return [200, 55, 45]; }
			if (inTri(x, y, 12, 9, 15, 0, 19, 7) || inTri(x, y, 29, 7, 33, 0, 36, 9)) { return y < 4 ? [255, 250, 230] : [235, 220, 180]; }
			const head = sphere(x, y, 24, 14, 11, 10, [215, 62, 48], 0.5);
			if (head) {
				if (inEllipse(x + 0.5, y + 0.5, 24, 6, 9, 3.5)) { return (x + y) % 3 ? [40, 25, 35] : [70, 45, 60]; }
				if (seg(x, y, 15, 9, 21, 11.5) < 1 || seg(x, y, 27, 11.5, 33, 9) < 1) { return [40, 20, 25]; }
				const e = eye(x, y, 19.5, 13.5, 3.6, [255, 200, 50]) ?? eye(x, y, 28.5, 13.5, 3.6, [255, 200, 50]);
				if (e) { return e; }
				const b = blush(x, y, 16, 32, 17.5);
				if (b) { return b; }
				if (inTri(x, y, 18, 19, 20, 19, 19, 16) || inTri(x, y, 28, 19, 30, 19, 29, 16)) { return [255, 255, 245]; }
				if (y >= 18 && y <= 20 && Math.abs(x + 0.5 - 24) < 6.5) { return y === 18 ? [250, 245, 235] : [70, 10, 15]; }
				return head;
			}
			if (y >= 36 && y <= 43 && Math.abs(x + 0.5 - 24) < 12) {
				return ((x + y * 0.6) % 6 < 1.6) ? [30, 20, 20] : [245, 190, 50];
			}
			if (inEllipse(x + 0.5, y + 0.5, 17, 45, 4.5, 2.5) || inEllipse(x + 0.5, y + 0.5, 31, 45, 4.5, 2.5)) { return [190, 50, 40]; }
			if (seg(x, y, 14, 27, 9, 36) < 2.6) { return [200, 55, 45]; }
			const body = sphere(x, y, 24, 31, 14, 11, [210, 62, 48], 0.4);
			if (body) { return y === 30 && Math.abs(x + 0.5 - 24) < 5 ? shade([210, 62, 48], 0.6) : body; }
			return null;
		};
	}
}

/**
 * Creates the monster sheet: one row per theme color variant, two frames per kind.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
export function createMonsters(scene: Phaser.Scene): void {
	const c = canvas(scene, MONSTER_TEX, MONSTER_KINDS.length * 2 * MONSTER_FRAME, TINTS.length * MONSTER_FRAME);
	if (!c) { return; }
	TINTS.forEach((tint, row) => {
		MONSTER_KINDS.forEach((kind, i) => {
			for (let frame = 0; frame < 2; frame++) {
				const fn = monsterFn(kind, frame);
				paint(c.ctx, (i * 2 + frame) * MONSTER_FRAME, row * MONSTER_FRAME, S, S, MONSTER_FRAME / S, (x, y) => {
					const col = fn(x, y);
					if (!col) { return null; }
					// Keep near-white and near-black pixels (eyes, teeth, outlines)
					const lo = Math.min(...col), hi = Math.max(...col);
					return (lo > 225 || hi < 40) ? col : tint(col);
				}, true);
				// Named frames, so Phaser Images can show the yokai in menus
				const index = monsterFrame(row, kind, frame);
				c.tex.add(`m${index}`, 0, (i * 2 + frame) * MONSTER_FRAME, row * MONSTER_FRAME, MONSTER_FRAME, MONSTER_FRAME);
			}
		});
	});
	c.tex.refresh();
}
