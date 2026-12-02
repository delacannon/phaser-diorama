/**
 * A 4x4 matrix stored as 16 floats in column major order, like WebGL expects it
 * (elements 12, 13 and 14 hold the translation). This module provides minimal 4x4
 * matrix helpers for it. Apart from `mat4Create()` none of them allocates: they write
 * into a matrix passed by the caller and return that same matrix.
 *
 * @since 1.0.0
 */
export type Mat4 = Float32Array;

/**
 * Creates a new matrix, set to the identity matrix.
 *
 * @since 1.0.0
 *
 * @returns A newly allocated identity matrix.
 */
export function mat4Create(): Mat4 {
	const m = new Float32Array(16);
	m[0] = m[5] = m[10] = m[15] = 1;
	return m;
}

/**
 * Resets a matrix to the identity matrix, in place.
 *
 * @since 1.0.0
 *
 * @param m - The matrix to reset.
 *
 * @returns The given matrix `m`.
 */
export function mat4Identity(m: Mat4): Mat4 {
	m.fill(0);
	m[0] = m[5] = m[10] = m[15] = 1;
	return m;
}

/**
 * Writes a symmetric perspective projection matrix into `out`, overwriting all of its
 * elements. The camera looks down the negative z axis and depth is mapped to the WebGL
 * clip range -1..1.
 *
 * @since 1.0.0
 *
 * @param out - The matrix to write the projection into.
 * @param fovy - Full vertical field of view, in radians.
 * @param aspect - Aspect ratio of the viewport (width / height).
 * @param near - Distance to the near clipping plane; greater than 0.
 * @param far - Distance to the far clipping plane; greater than `near`.
 *
 * @returns The given matrix `out`.
 */
export function mat4Perspective(out: Mat4, fovy: number, aspect: number, near: number, far: number): Mat4 {
	const f = 1 / Math.tan(fovy / 2);
	const nf = 1 / (near - far);
	out.fill(0);
	out[0] = f / aspect;
	out[5] = f;
	out[10] = (far + near) * nf;
	out[11] = -1;
	out[14] = 2 * far * near * nf;
	return out;
}

/**
 * Writes an off-center perspective projection matrix into `out`, overwriting all of
 * its elements. The frustum is given by the tangents of the four half angles, that is
 * of the angles between the view axis and each side of the frustum. With equal up/down
 * and left/right tangents the projection is symmetric. The Renderer uses it for the
 * per eye projections of the stereo mode.
 *
 * @since 1.0.0
 *
 * @param out - The matrix to write the projection into.
 * @param upTan - Tangent of the angle from the view axis to the top of the frustum.
 * @param downTan - Tangent of the angle from the view axis to the bottom of the frustum.
 * @param leftTan - Tangent of the angle from the view axis to the left of the frustum.
 * @param rightTan - Tangent of the angle from the view axis to the right of the frustum.
 * @param near - Distance to the near clipping plane; greater than 0.
 * @param far - Distance to the far clipping plane; greater than `near`.
 *
 * @returns The given matrix `out`.
 */
export function mat4PerspectiveTan(
	out: Mat4, upTan: number, downTan: number, leftTan: number, rightTan: number, near: number, far: number
): Mat4 {
	const xs = 2 / (leftTan + rightTan);
	const ys = 2 / (upTan + downTan);
	const nf = 1 / (near - far);
	out.fill(0);
	out[0] = xs;
	out[5] = ys;
	out[8] = -((leftTan - rightTan) * xs * 0.5);
	out[9] = (upTan - downTan) * ys * 0.5;
	out[10] = (far + near) * nf;
	out[11] = -1;
	out[14] = 2 * far * near * nf;
	return out;
}

/**
 * Writes an orthographic projection matrix into `out`, overwriting all of its
 * elements. The box given by the six planes is mapped to the WebGL clip range -1..1
 * on every axis. Passing `bottom` greater than `top` gives a y axis that points down,
 * as the OrthoCamera does for the HUD.
 *
 * @since 1.0.0
 *
 * @param out - The matrix to write the projection into.
 * @param left - The x coordinate that maps to the left edge of the viewport.
 * @param right - The x coordinate that maps to the right edge of the viewport.
 * @param bottom - The y coordinate that maps to the bottom edge of the viewport.
 * @param top - The y coordinate that maps to the top edge of the viewport.
 * @param near - Distance to the near clipping plane, along the negative z axis.
 * @param far - Distance to the far clipping plane, along the negative z axis.
 *
 * @returns The given matrix `out`.
 */
export function mat4Ortho(
	out: Mat4, left: number, right: number, bottom: number, top: number, near: number, far: number
): Mat4 {
	const lr = 1 / (left - right);
	const bt = 1 / (bottom - top);
	const nf = 1 / (near - far);
	out.fill(0);
	out[0] = -2 * lr;
	out[5] = -2 * bt;
	out[10] = 2 * nf;
	out[12] = (left + right) * lr;
	out[13] = (top + bottom) * bt;
	out[14] = (far + near) * nf;
	out[15] = 1;
	return out;
}

/**
 * Multiplies two matrices: out = a * b. Applied to a vector the result transforms by
 * `b` first and by `a` second. `out` may alias `a` or `b`.
 *
 * @since 1.0.0
 *
 * @param out - The matrix to write the product into.
 * @param a - The left operand.
 * @param b - The right operand.
 *
 * @returns The given matrix `out`.
 */
export function mat4Multiply(out: Mat4, a: Mat4, b: Mat4): Mat4 {
	const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
	const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
	const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
	const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
	for (let i = 0; i < 16; i += 4) {
		const b0 = b[i], b1 = b[i + 1], b2 = b[i + 2], b3 = b[i + 3];
		out[i] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
		out[i + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
		out[i + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
		out[i + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
	}
	return out;
}

/**
 * Translates a matrix in place: m = m * T(x, y, z). The translation is applied in the
 * local space of `m`, that is before the transform `m` already holds.
 *
 * @since 1.0.0
 *
 * @param m - The matrix to translate.
 * @param x - Translation along the x axis.
 * @param y - Translation along the y axis.
 * @param z - Translation along the z axis.
 *
 * @returns The given matrix `m`.
 */
export function mat4Translate(m: Mat4, x: number, y: number, z: number): Mat4 {
	m[12] += m[0] * x + m[4] * y + m[8] * z;
	m[13] += m[1] * x + m[5] * y + m[9] * z;
	m[14] += m[2] * x + m[6] * y + m[10] * z;
	m[15] += m[3] * x + m[7] * y + m[11] * z;
	return m;
}

/**
 * Scales a matrix in place: m = m * S(x, y, z). The scale is applied in the local
 * space of `m`, that is before the transform `m` already holds.
 *
 * @since 1.0.0
 *
 * @param m - The matrix to scale.
 * @param x - Scale factor along the x axis.
 * @param y - Scale factor along the y axis.
 * @param z - Scale factor along the z axis.
 *
 * @returns The given matrix `m`.
 */
export function mat4Scale(m: Mat4, x: number, y: number, z: number): Mat4 {
	m[0] *= x; m[1] *= x; m[2] *= x; m[3] *= x;
	m[4] *= y; m[5] *= y; m[6] *= y; m[7] *= y;
	m[8] *= z; m[9] *= z; m[10] *= z; m[11] *= z;
	return m;
}

/**
 * Rotates a matrix around the x axis, in place: m = m * Rx(rad). The rotation is
 * applied in the local space of `m`, that is before the transform `m` already holds.
 *
 * @since 1.0.0
 *
 * @param m - The matrix to rotate.
 * @param rad - The angle in radians.
 *
 * @returns The given matrix `m`.
 */
export function mat4RotateX(m: Mat4, rad: number): Mat4 {
	const s = Math.sin(rad), c = Math.cos(rad);
	for (let i = 0; i < 4; i++) {
		const a1 = m[4 + i], a2 = m[8 + i];
		m[4 + i] = a1 * c + a2 * s;
		m[8 + i] = a2 * c - a1 * s;
	}
	return m;
}

/**
 * Rotates a matrix around the y axis, in place: m = m * Ry(rad). The rotation is
 * applied in the local space of `m`, that is before the transform `m` already holds.
 *
 * @since 1.0.0
 *
 * @param m - The matrix to rotate.
 * @param rad - The angle in radians.
 *
 * @returns The given matrix `m`.
 */
export function mat4RotateY(m: Mat4, rad: number): Mat4 {
	const s = Math.sin(rad), c = Math.cos(rad);
	for (let i = 0; i < 4; i++) {
		const a0 = m[i], a2 = m[8 + i];
		m[i] = a0 * c - a2 * s;
		m[8 + i] = a0 * s + a2 * c;
	}
	return m;
}

/**
 * Rotates a matrix around the z axis, in place: m = m * Rz(rad). The rotation is
 * applied in the local space of `m`, that is before the transform `m` already holds.
 *
 * @since 1.0.0
 *
 * @param m - The matrix to rotate.
 * @param rad - The angle in radians.
 *
 * @returns The given matrix `m`.
 */
export function mat4RotateZ(m: Mat4, rad: number): Mat4 {
	const s = Math.sin(rad), c = Math.cos(rad);
	for (let i = 0; i < 4; i++) {
		const a0 = m[i], a1 = m[4 + i];
		m[i] = a0 * c + a1 * s;
		m[4 + i] = a1 * c - a0 * s;
	}
	return m;
}
