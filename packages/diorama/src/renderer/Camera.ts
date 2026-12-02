import type { Mat4 } from '../math/Mat4.js';

/**
 * What the Renderer needs from a camera: a projection matrix, a view matrix and
 * whether depth testing is used while drawing with it. Implemented by
 * PerspectiveCamera (the 3D world) and OrthoCamera (HUD, sky). A camera is made
 * current with `Renderer.setCamera()`.
 *
 * @since 1.0.0
 */
export interface Camera {
	/**
	 * Aspect ratio of the camera's view, width / height.
	 *
	 * @since 1.0.0
	 */
	aspect: number;

	/**
	 * Whether the Renderer enables the GL depth test while this camera is current.
	 * Applied by `Renderer.setCamera()`.
	 *
	 * @since 1.0.0
	 */
	depthTest: boolean;

	/**
	 * Returns the projection matrix (view space to clip space).
	 *
	 * @since 1.0.0
	 *
	 * @returns The projection matrix, column major. Owned by the camera; do not modify it.
	 */
	projection(): Mat4;

	/**
	 * Returns the view matrix (GL space to view space).
	 *
	 * @since 1.0.0
	 *
	 * @returns The view matrix, column major. Owned by the camera. In stereo mode the
	 * Renderer translates the matrix returned by a PerspectiveCamera in place.
	 */
	view(): Mat4;
}
