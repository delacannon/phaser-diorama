import {
	type Mat4,
	mat4Create,
	mat4Identity,
	mat4Perspective,
	mat4RotateX,
	mat4RotateY,
	mat4RotateZ,
	mat4Translate
} from '../math/Mat4.js';
import { toRad } from '../math/Utils.js';
import type { Camera } from './Camera.js';

/**
 * @classdesc
 * The 3D camera. The world uses the 2D map's x/y as the ground plane and z
 * as height; internally (GL space) y points up, so `position` is stored as
 * [x, z, y] and `rotation` as [pitch, yaw, roll] - exactly like the original.
 *
 * The plugin creates one and exposes it as `DioramaPlugin.camera`. Use
 * `setPosition()` and `setRotation()` to move it, and `setProjection()` to change
 * the field of view, aspect ratio or clipping planes.
 *
 * @since 1.0.0
 */
export class PerspectiveCamera implements Camera {
	/**
	 * Position of the camera in GL space: [map x, up, map y]. Changes take effect the
	 * next time `view()` is called. See `setPosition()` for the map based order.
	 *
	 * @since 1.0.0
	 */
	readonly position = new Float32Array(3);

	/**
	 * Rotation of the camera in radians: [pitch, yaw, roll]. Yaw is the view angle on
	 * the 2D map. Changes take effect the next time `view()` is called.
	 *
	 * @since 1.0.0
	 */
	readonly rotation = new Float32Array(3);

	/**
	 * Aspect ratio of the view, width / height. Changing it directly does not update
	 * the projection matrix; use `setProjection()`.
	 *
	 * @since 1.0.0
	 */
	aspect: number;

	/**
	 * Whether the depth test is enabled while this camera is current.
	 *
	 * @default true
	 * @since 1.0.0
	 */
	depthTest = true;

	/**
	 * The perspective projection matrix, rebuilt by the constructor and by
	 * `setProjection()`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly _projection = mat4Create();

	/**
	 * The view matrix, rebuilt from `position` and `rotation` on every `view()` call.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly _view = mat4Create();

	/**
	 * @param fov - Vertical field of view in degrees. Changing the property directly does
	 * not update the projection matrix; use `setProjection()`.
	 * @param aspect - Aspect ratio of the view, width / height.
	 * @param near - Distance of the near clipping plane, in world units. Changing the
	 * property directly does not update the projection matrix; use `setProjection()`.
	 * @param far - Distance of the far clipping plane, in world units. Changing the
	 * property directly does not update the projection matrix; use `setProjection()`.
	 */
	constructor(public fov: number, aspect: number, public near: number, public far: number) {
		this.aspect = aspect;
		mat4Perspective(this._projection, toRad(fov), aspect, near, far);
	}

	/**
	 * Stores the given values in `fov`, `aspect`, `near` and `far` and rebuilds the
	 * projection matrix from them.
	 *
	 * @since 1.0.0
	 *
	 * @param fov - Vertical field of view in degrees.
	 * @param aspect - Aspect ratio of the view, width / height.
	 * @param near - Optional. Distance of the near clipping plane, in world units.
	 * Default is the current `near`.
	 * @param far - Optional. Distance of the far clipping plane, in world units. Default
	 * is the current `far`.
	 */
	setProjection(fov: number, aspect: number, near = this.near, far = this.far): void {
		this.fov = fov;
		this.aspect = aspect;
		this.near = near;
		this.far = far;
		mat4Perspective(this._projection, toRad(fov), aspect, near, far);
	}

	/**
	 * Sets the rotation of the camera. Note the order of the parameters differs from
	 * the order in which the values are stored in `rotation` ([pitch, yaw, roll]).
	 *
	 * @since 1.0.0
	 *
	 * @param x - Pitch in radians.
	 * @param y - Roll in radians.
	 * @param z - Yaw in radians (the view angle on the 2D map).
	 */
	setRotation(x: number, y: number, z: number): void {
		this.rotation[0] = x;
		this.rotation[1] = z;
		this.rotation[2] = y;
	}

	/**
	 * Sets the position of the camera from a map position and a height. The values
	 * are written to `position` unchanged, as [x, z, y].
	 *
	 * @since 1.0.0
	 *
	 * @param x - Horizontal position on the 2D map, in pixels.
	 * @param y - Vertical position on the 2D map, in pixels.
	 * @param z - Height, stored as the GL space y (up) coordinate of the camera.
	 */
	setPosition(x: number, y: number, z: number): void {
		this.position[0] = x;
		this.position[1] = z;
		this.position[2] = y;
	}

	/**
	 * Returns the perspective projection matrix.
	 *
	 * @since 1.0.0
	 *
	 * @returns The projection matrix. Always the same instance; do not modify it.
	 */
	projection(): Mat4 {
		return this._projection;
	}

	/**
	 * Rebuilds the view matrix from `rotation` and `position` and returns it. The
	 * matrix is roll (around z) * pitch (around x) * yaw (around y) * translation, each
	 * with the negated camera value.
	 *
	 * @since 1.0.0
	 *
	 * @returns The view matrix. Always the same instance, overwritten by the next call.
	 */
	view(): Mat4 {
		const m = mat4Identity(this._view);
		const rot = this.rotation;
		if (rot[2]) { mat4RotateZ(m, -rot[2]); }
		if (rot[0]) { mat4RotateX(m, -rot[0]); }
		if (rot[1]) { mat4RotateY(m, -rot[1]); }
		return mat4Translate(m, -this.position[0], -this.position[1], -this.position[2]);
	}
}
