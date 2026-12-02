import { OrthoCamera } from '../renderer/OrthoCamera.js';
import type { PerspectiveCamera } from '../renderer/PerspectiveCamera.js';
import { Quad } from '../renderer/Quad.js';
import type { Renderer } from '../renderer/Renderer.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';

/**
 * @classdesc
 * A panorama that is drawn behind the world, wherever there is no ceiling.
 * The image wraps around horizontally (360°) and scrolls with the camera's
 * yaw and pitch. It is not affected by fog or lights, but it is tinted by
 * `color`, e.g. to flash it together with the world.
 *
 * Assign an instance to `world.sky` to use it; the World then draws it at
 * the start of every frame, right after clearing the view:
 *
 * ```ts
 * this.diorama.world.sky = new Sky(this.diorama.image('sky'));
 * ```
 *
 * @since 1.0.0
 */
export class Sky {
	/**
	 * How much of the image height is visible at once, as a fraction (0..1)
	 * of the image. The visible part is centered on the horizon (the vertical
	 * middle of the image) when the camera looks straight ahead and moves
	 * towards the top of the image when the camera looks up, until it reaches
	 * the edge of the image.
	 *
	 * @default 0.6
	 * @since 1.0.0
	 */
	visibleHeight = 0.6;

	/**
	 * How many times the image repeats around the full circle (360° of yaw).
	 *
	 * @default 1
	 * @since 1.0.0
	 */
	repeat = 1;

	/**
	 * The color the image is multiplied with (a tint); r, g and b are floats from 0 to 1,
	 * where 1 leaves the image unchanged. Change it to darken or tint the sky, e.g. to
	 * fade between times of day.
	 *
	 * @since 1.0.0
	 */
	readonly color = { r: 1, g: 1, b: 1 };

	/**
	 * Brightness added to `color` for the current frame. `World.draw()` sets it to the
	 * current flash of the world (`world.flash()`), so that a tinted sky lights up with
	 * it; the sum is limited to 1.
	 *
	 * @since 1.0.0
	 */
	readonly flash = { r: 0, g: 0, b: 0 };

	/**
	 * Scratch color: `color` plus `flash`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly drawColor = { r: 1, g: 1, b: 1 };

	/**
	 * The 2D camera the panorama is drawn with. It spans a 1 x 1 unit square
	 * that covers the whole view, with the origin in the top left corner.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly camera = new OrthoCamera(1, 1);

	/**
	 * The two quads that are used alternately for the parts of the panorama,
	 * which is split wherever the image wraps around.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly quads = [new Quad(1, 1), new Quad(1, 1)];

	/**
	 * @param image - The panorama image. It can be replaced at any time through the
	 * `image` property.
	 */
	constructor(public image: DioramaImage) {}

	/**
	 * Draws the part of the panorama that is visible with the yaw and pitch of
	 * the given camera, covering the whole view. This sets the camera of the
	 * renderer to the internal 2D camera of the sky, so the caller has to set
	 * its own camera again afterwards. It is called by `World.draw()` with fog
	 * and lights switched off.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer to draw with.
	 * @param camera - The 3D camera whose yaw (`rotation[1]`) and pitch (`rotation[0]`)
	 * select the visible part of the image.
	 * @param hfov - Horizontal field of view of the view, in radians. It determines how
	 * much of the image width is visible at once.
	 */
	draw(renderer: Renderer, camera: PerspectiveCamera, hfov: number): void {
		const tint = this.drawColor, c = this.color, f = this.flash;
		tint.r = Math.min(c.r + f.r, 1); tint.g = Math.min(c.g + f.g, 1); tint.b = Math.min(c.b + f.b, 1);
		const span = (hfov / (Math.PI * 2)) * this.repeat;
		// Turning left (positive yaw) moves the panorama to the right
		let u0 = ((-camera.rotation[1] / (Math.PI * 2)) * this.repeat - span / 2) % 1;
		if (u0 < 0) { u0 += 1; }

		// Looking up reveals the top of the image
		const h = this.visibleHeight;
		const center = Math.min(Math.max(0.5 - camera.rotation[0] / Math.PI, h / 2), 1 - h / 2);
		const v0 = center - h / 2, v1 = center + h / 2;

		renderer.setCamera(this.camera);

		// The texture does not repeat, so split the view where the image wraps
		let x = 0, remaining = span;
		for (let i = 0; remaining > 0.0001 && i < 64; i++) {
			const part = Math.min(remaining, 1 - u0);
			const w = part / span;
			const q = this.quads[i & 1];
			q.texture = this.image;
			q.setSize(w, 1);
			q.setPosition(x + w / 2, 0.5, 0);
			q.setUV(u0, v0, u0 + part, v1);
			q.setColor(tint);
			renderer.pushQuad(q);
			if (i & 1) { renderer.flush(); }
			x += w;
			remaining -= part;
			u0 = 0;
		}
	}
}
