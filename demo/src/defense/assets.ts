import * as Phaser from 'phaser';

/**
 * The bitmap fonts and the tower sprites of the tower defense example. Like all art of
 * the demo they are painted into canvas textures at runtime.
 */

/** Key of the small bitmap font (12 x 18 pixels per character, white). */
export const FONT_SMALL = 'defense-font';
/** Key of the big bitmap font (24 x 36 pixels per character, golden). */
export const FONT_BIG = 'defense-font-big';
/** Key of the tower sprite sheet: 3 frames of 32 x 40 pixels (bolt, frost, blast). */
export const TOWER_TEXTURE = 'defense-towers';

/**
 * The pixel font: one entry per glyph. The first character is the character the glyph
 * stands for, followed by its 7 rows from top to bottom. A row is 5 pixels wide and
 * written as one base 32 digit (0-9, a-v) whose highest bit is the leftmost pixel:
 * `v` (11111) is a full row, `h` (10001) only the two outer pixels.
 * `^` is drawn as a crystal (gold) and `~` as a heart (lives).
 */
const GLYPHS = [
	' 0000000', '!4444404', '#aavavaa', '$4fke5u4', '%pq248bj', '\'4480000', '(2488842', ')8422248',
	'*0level0', '+044v440', ',0000c48', '-000v000', '.00000cc', '/122488g', '0ehjlphe', '14c4444e',
	'2eh1248v', '3v2421he', '426aiv22', '5vgu11he', '668guhhe', '7v124888', '8ehhehhe', '9ehhf12c',
	':0cc0cc0', '<248g842', '=00v0v00', '>8421248', '?eh12404', 'Aehhvhhh', 'Buhhuhhu', 'Cehggghe',
	'Duhhhhhu', 'Evgguggv', 'Fvgguggg', 'Gehgnhhf', 'Hhhhvhhh', 'Ie44444e', 'J72222ic', 'Khikokih',
	'Lggggggv', 'Mhrllhhh', 'Nhpljhhh', 'Oehhhhhe', 'Puhhuggg', 'Qehhhlid', 'Ruhhukih', 'Sfgge11u',
	'Tv444444', 'Uhhhhhhe', 'Vhhhhha4', 'Whhhllrh', 'Xhha4ahh', 'Yhha4444', 'Zv1248gv', '[e88888e',
	']e22222e', '^4evvve4', '~0avve40'
];

/** Number of glyphs per row of a font texture. */
const COLUMNS = 16;

/** A color as red, green and blue, 0..255 each. */
type RGB = readonly [number, number, number];

/**
 * Paints the glyphs into a canvas texture and registers it as a Phaser bitmap font.
 *
 * `RetroFont.Parse()` builds the font data for a texture that holds a grid of equally
 * sized characters. What it returns is exactly the cache entry of a bitmap font,
 * `{ data, texture, frame }`: `this.add.bitmapText()` reads all three members and
 * `diorama.font()` reads `data` (line height and glyph rectangles) and `texture`.
 * Does nothing if the font exists already, as textures and caches outlive a scene.
 *
 * @param scene - Any scene of the game.
 * @param key - Key of both the texture and the bitmap font.
 * @param scale - Size of one font pixel, in texture pixels. Has to be even.
 * @param top - Color of the top row of every glyph.
 * @param bottom - Color of the bottom row; the rows in between are blended.
 * @param outline - CSS color of the outline, which is half a font pixel wide.
 */
function createFont(scene: Phaser.Scene, key: string, scale: number, top: RGB, bottom: RGB, outline: string): void {
	if (scene.textures.exists(key)) { return; }

	// A cell is 6 x 9 font pixels: the 5 x 7 glyph plus room for the outline and spacing
	const cellWidth = 6 * scale, cellHeight = 9 * scale, edge = scale / 2;
	const texture = scene.textures.createCanvas(key, COLUMNS * cellWidth, Math.ceil(GLYPHS.length / COLUMNS) * cellHeight)!;
	const ctx = texture.getContext();

	GLYPHS.forEach((glyph, i) => {
		const left = (i % COLUMNS) * cellWidth + edge, topEdge = Math.floor(i / COLUMNS) * cellHeight + scale;
		// First pass: every pixel a bit bigger in the outline color. Second pass: the pixels.
		for (let pass = 0; pass < 2; pass++) {
			for (let row = 0; row < 7; row++) {
				const bits = parseInt(glyph[row + 1], 32);
				const k = row / 6;
				ctx.fillStyle = pass === 0 ? outline : `rgb(${top.map((c, n) => Math.round(c + (bottom[n] - c) * k)).join(',')})`;
				for (let col = 0; col < 5; col++) {
					if (!(bits & (16 >> col))) { continue; }
					const x = left + col * scale, y = topEdge + row * scale;
					if (pass === 0) { ctx.fillRect(x - edge, y - edge, scale + edge * 2, scale + edge * 2); }
					else { ctx.fillRect(x, y, scale, scale); }
				}
			}
		}
	});
	texture.refresh(); // Upload the canvas to the GPU
	// Keep the pixels crisp when a BitmapText is scaled up
	texture.setFilter(Phaser.Textures.FilterMode.NEAREST);

	const entry = Phaser.GameObjects.RetroFont.Parse(scene, {
		image: key,
		width: cellWidth,
		height: cellHeight,
		chars: GLYPHS.map(glyph => glyph[0]).join(''),
		charsPerRow: COLUMNS,
		'offset.x': 0, 'offset.y': 0, 'spacing.x': 0, 'spacing.y': 0, lineSpacing: 0
	});

	// The font has capitals only: let the lower case letters show the same glyphs.
	// (Phaser's types call the return value BitmapFontData; it is the whole cache entry.)
	const chars = (entry as unknown as { data: Phaser.Types.GameObjects.BitmapText.BitmapFontData }).data.chars;
	for (let code = 65; code <= 90; code++) { chars[code + 32] = chars[code]; }

	scene.cache.bitmapFont.add(key, entry);
}

/**
 * Creates the two bitmap fonts of the example, `FONT_SMALL` and `FONT_BIG`. Call it
 * before `diorama.font()` or `this.add.bitmapText()` are used with these keys.
 *
 * @param scene - Any scene of the game.
 */
export function createDefenseFonts(scene: Phaser.Scene): void {
	createFont(scene, FONT_SMALL, 2, [255, 255, 255], [196, 208, 232], '#0a0c18');
	createFont(scene, FONT_BIG, 4, [255, 246, 170], [255, 140, 40], '#2a0c30');
}

/**
 * Creates the sprite sheet of the towers, `TOWER_TEXTURE`: a stone base that carries a
 * glowing orb (frame 0, bolt), an ice crystal (1, frost) or a mortar (2, blast). Does
 * nothing if the texture exists already.
 *
 * @param scene - Any scene of the game.
 */
export function createDefenseTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists(TOWER_TEXTURE)) { return; }
	const texture = scene.textures.createCanvas(TOWER_TEXTURE, 3 * 32, 40)!;
	const ctx = texture.getContext();

	// 16 x 20 logical pixels per frame, each 2 x 2 texture pixels big
	for (let frame = 0; frame < 3; frame++) {
		for (let y = 0; y < 20; y++) {
			for (let x = 0; x < 16; x++) {
				const dx = Math.abs(x - 7.5), dy = Math.abs(y - 5);
				let color: string | null = null;
				if (y >= 9 && dx < 3.5 + (y - 9) * 0.25) {
					// The base: wider towards the ground, lit from the left, with dark joints
					const v = (y % 4 === 0 ? 58 : 104) + (7.5 - x) * 5;
					color = `rgb(${v},${v},${v + 14})`;
				}
				if (frame === 0 && Math.hypot(dx, dy) < 4) { color = Math.hypot(dx, dy) < 2 ? '#fffbe0' : '#ffc83c'; }
				if (frame === 1 && dx + dy < 5) { color = dx + dy < 2 ? '#f0ffff' : x < 8 ? '#8fe6ff' : '#3fa8e8'; }
				if (frame === 2 && dx < 4 && dy < 3.5) { color = dx < 2 && dy < 1.5 ? '#2a1010' : y < 4 ? '#ff8a50' : '#d8452e'; }
				if (color) {
					ctx.fillStyle = color;
					ctx.fillRect(frame * 32 + x * 2, y * 2, 2, 2);
				}
			}
		}
	}
	texture.refresh();
}
