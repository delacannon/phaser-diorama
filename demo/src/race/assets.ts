import type * as Phaser from 'phaser';

/** A color as [r, g, b] with components from 0 to 255, or null for a transparent pixel. */
type Pixel = readonly [number, number, number] | null;

/**
 * Creates a canvas texture and paints it pixel by pixel. Every logical pixel becomes a
 * block of 2 x 2 real pixels, which gives the chunky look of the other demo sprites.
 * Pixels are either fully opaque or fully transparent: the plugin's renderer discards
 * translucent texels (`renderer.alphaTest`).
 *
 * @param scene - The scene whose Texture Manager receives the texture.
 * @param key - Texture key to create.
 * @param width - Width in logical pixels (the texture is twice as wide).
 * @param height - Height in logical pixels (the texture is twice as high).
 * @param fn - Returns the color of the logical pixel at (x, y).
 */
function paint(
	scene: Phaser.Scene, key: string, width: number, height: number, fn: (x: number, y: number) => Pixel
): void {
	const tex = scene.textures.createCanvas(key, width * 2, height * 2)!;
	const ctx = tex.getContext();
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const c = fn(x, y);
			if (!c) { continue; }
			ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
			ctx.fillRect(x * 2, y * 2, 2, 2);
		}
	}
	tex.refresh();
}

/**
 * The hover kart seen from behind, 24 x 24 logical pixels: hull, canopy, two glowing
 * thrusters, fins and a strip of underglow. The shape is rotated around its center to
 * lean into turns.
 *
 * @param lean - Lean angle in radians; negative leans to the left.
 *
 * @returns The pixel function of one frame; x is relative to the left edge of the frame.
 */
function kartFrame(lean: number): (x: number, y: number) => Pixel {
	const c = Math.cos(lean), s = Math.sin(lean);
	return (x, y) => {
		const dx = x - 11.5, dy = y - 12.5;
		// Position in the kart's own, leaning coordinate system
		const rx = dx * c + dy * s, ry = -dx * s + dy * c;
		const ax = Math.abs(rx);

		// Thrusters: white-hot core, orange rim
		const jet = Math.hypot(ax - 5, ry - 0.5);
		if (jet < 1.2) { return [255, 250, 220]; }
		if (jet < 2.3) { return [255, 160, 50]; }
		// Canopy
		if ((rx / 4) ** 2 + ((ry + 4) / 3.6) ** 2 < 1) {
			return rx + ry < -5.5 ? [215, 245, 255] : [40, 70, 120];
		}
		// Hull, lit from above, with a yellow stripe down the middle
		if ((rx / 9) ** 2 + (ry / 4.2) ** 2 < 1) {
			if (ax < 1) { return [250, 215, 70]; }
			return ry < -1 ? [60, 205, 190] : ry < 2 ? [38, 150, 145] : [24, 96, 104];
		}
		// Fins
		if (ax >= 8.5 && ax < 11 && ry > -3.5 && ry < 1.5) { return [225, 70, 60]; }
		// Underglow
		if (ry >= 4.2 && ry < 5.6 && ax < 6) { return [110, 230, 255]; }
		return null;
	};
}

/**
 * Generates the textures only the racer needs. Call it from the scene's `create()`; it
 * does nothing for textures that already exist, because the scene may be restarted.
 *
 *  - `race-kart`: 3 frames of 48 x 48 pixels - leaning left, level, leaning right.
 *  - `race-gate`: one frame of 192 x 96 pixels - a checkpoint arch that spans the
 *    three tiles of the track, high enough for the chase camera to pass below the
 *    banner. Painted in greys, so the gate entity can tint it.
 *
 * @param scene - The scene whose Texture Manager receives the textures.
 */
export function createRaceTextures(scene: Phaser.Scene): void {
	if (!scene.textures.exists('race-kart')) {
		const frames = [kartFrame(-0.3), kartFrame(0), kartFrame(0.3)];
		paint(scene, 'race-kart', 72, 24, (x, y) => frames[Math.floor(x / 24)](x % 24, y));
	}
	if (!scene.textures.exists('race-gate')) {
		paint(scene, 'race-gate', 96, 48, (x, y) => {
			// Two posts ...
			if (x < 3 || x > 92) { return y % 8 < 2 ? [255, 255, 255] : [150, 150, 150]; }
			// ... carrying a chequered banner; everything below it stays open
			if (y < 8) { return ((x >> 2) + (y >> 2)) % 2 ? [255, 255, 255] : [70, 70, 70]; }
			return null;
		});
	}
}
