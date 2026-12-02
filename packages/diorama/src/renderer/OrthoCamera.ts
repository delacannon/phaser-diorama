import { type Mat4, mat4Create, mat4Ortho } from '../math/Mat4.js';
import type { Camera } from './Camera.js';

/**
 * @classdesc
 * 2D camera for the HUD (also used by the Sky). The origin is the top left corner,
 * x points right and y points down; the visible area is `width` x `height` units
 * and z ranges from -1000 to 1000. The projection is fixed at construction: create a
 * new OrthoCamera to change the size.
 *
 * In stereo mode the Renderer replaces this camera's matrices and shows its content
 * on a plane floating in front of the viewer (see StereoSettings).
 *
 * @since 1.0.0
 */
export class OrthoCamera implements Camera {
	/**
	 * Aspect ratio of the view, `width / height`. Set in the constructor; not used by
	 * the projection.
	 *
	 * @since 1.0.0
	 */
	aspect: number;

	/**
	 * Whether the depth test is enabled while this camera is current. Off by default,
	 * so quads are layered in the order they are drawn.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	depthTest = false;

	/**
	 * The orthographic projection matrix, computed once in the constructor.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly _projection = mat4Create();

	/**
	 * The view matrix. Always the identity matrix.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly _view = mat4Create();

	/**
	 * @param width - Width of the visible area, in HUD pixels.
	 * @param height - Height of the visible area, in HUD pixels.
	 */
	constructor(public readonly width: number, public readonly height: number) {
		mat4Ortho(this._projection, 0, width, height, 0, -1000, 1000);
		this.aspect = width / height;
	}

	/**
	 * Returns the orthographic projection matrix.
	 *
	 * @since 1.0.0
	 *
	 * @returns The projection matrix. Always the same instance; do not modify it.
	 */
	projection(): Mat4 {
		return this._projection;
	}

	/**
	 * Returns the view matrix, which is always the identity matrix.
	 *
	 * @since 1.0.0
	 *
	 * @returns The view matrix. Always the same instance; do not modify it.
	 */
	view(): Mat4 {
		return this._view;
	}
}
