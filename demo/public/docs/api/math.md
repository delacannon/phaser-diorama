# API reference: math

4x4 matrix helpers (Mat4) and small numeric utilities (angles, limit, mapRange)

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## Mat4

*type* - `src/math/Mat4.ts`

```ts
type Mat4 = Float32Array
```

A 4x4 matrix stored as 16 floats in column major order, like WebGL expects it
(elements 12, 13 and 14 hold the translation). This module provides minimal 4x4
matrix helpers for it. Apart from `mat4Create()` none of them allocates: they write
into a matrix passed by the caller and return that same matrix.

## limit

*function* - `src/math/Utils.ts`

```ts
function limit(v: number, min: number, max: number): number
```

Clamps a value to the range [min, max] (Impact's Number.limit). The lower bound is
checked first, so `min` is returned if `min` is greater than `max` and `v` is below it.

#### Parameters

- `v` - The value to clamp.
- `min` - The smallest value to return.
- `max` - The largest value to return.

**Returns:** `min` if `v` is less than `min`, `max` if `v` is greater than `max`, else `v`.

## mapRange

*function* - `src/math/Utils.ts`

```ts
function mapRange(v: number, istart: number, istop: number, ostart: number, ostop: number): number
```

Re-maps `v` linearly from the range [istart, istop] to [ostart, ostop] (Impact's
Number.map). The result is not clamped: values outside the input range are
extrapolated. `istart` and `istop` must differ, otherwise the result is not finite.

#### Parameters

- `v` - The value to re-map.
- `istart` - Start of the input range; maps to `ostart`.
- `istop` - End of the input range; maps to `ostop`.
- `ostart` - Start of the output range.
- `ostop` - End of the output range.

**Returns:** The re-mapped value.

## mat4Create

*function* - `src/math/Mat4.ts`

```ts
function mat4Create(): Mat4
```

Creates a new matrix, set to the identity matrix.

**Returns:** A newly allocated identity matrix.

## mat4Identity

*function* - `src/math/Mat4.ts`

```ts
function mat4Identity(m: Mat4): Mat4
```

Resets a matrix to the identity matrix, in place.

#### Parameters

- `m` - The matrix to reset.

**Returns:** The given matrix `m`.

## mat4Multiply

*function* - `src/math/Mat4.ts`

```ts
function mat4Multiply(out: Mat4, a: Mat4, b: Mat4): Mat4
```

Multiplies two matrices: out = a * b. Applied to a vector the result transforms by
`b` first and by `a` second. `out` may alias `a` or `b`.

#### Parameters

- `out` - The matrix to write the product into.
- `a` - The left operand.
- `b` - The right operand.

**Returns:** The given matrix `out`.

## mat4Ortho

*function* - `src/math/Mat4.ts`

```ts
function mat4Ortho(out: Mat4, left: number, right: number, bottom: number, top: number, near: number, far: number): Mat4
```

Writes an orthographic projection matrix into `out`, overwriting all of its
elements. The box given by the six planes is mapped to the WebGL clip range -1..1
on every axis. Passing `bottom` greater than `top` gives a y axis that points down,
as the OrthoCamera does for the HUD.

#### Parameters

- `out` - The matrix to write the projection into.
- `left` - The x coordinate that maps to the left edge of the viewport.
- `right` - The x coordinate that maps to the right edge of the viewport.
- `bottom` - The y coordinate that maps to the bottom edge of the viewport.
- `top` - The y coordinate that maps to the top edge of the viewport.
- `near` - Distance to the near clipping plane, along the negative z axis.
- `far` - Distance to the far clipping plane, along the negative z axis.

**Returns:** The given matrix `out`.

## mat4Perspective

*function* - `src/math/Mat4.ts`

```ts
function mat4Perspective(out: Mat4, fovy: number, aspect: number, near: number, far: number): Mat4
```

Writes a symmetric perspective projection matrix into `out`, overwriting all of its
elements. The camera looks down the negative z axis and depth is mapped to the WebGL
clip range -1..1.

#### Parameters

- `out` - The matrix to write the projection into.
- `fovy` - Full vertical field of view, in radians.
- `aspect` - Aspect ratio of the viewport (width / height).
- `near` - Distance to the near clipping plane; greater than 0.
- `far` - Distance to the far clipping plane; greater than `near`.

**Returns:** The given matrix `out`.

## mat4PerspectiveTan

*function* - `src/math/Mat4.ts`

```ts
function mat4PerspectiveTan(out: Mat4, upTan: number, downTan: number, leftTan: number, rightTan: number, near: number, far: number): Mat4
```

Writes an off-center perspective projection matrix into `out`, overwriting all of
its elements. The frustum is given by the tangents of the four half angles, that is
of the angles between the view axis and each side of the frustum. With equal up/down
and left/right tangents the projection is symmetric. The Renderer uses it for the
per eye projections of the stereo mode.

#### Parameters

- `out` - The matrix to write the projection into.
- `upTan` - Tangent of the angle from the view axis to the top of the frustum.
- `downTan` - Tangent of the angle from the view axis to the bottom of the frustum.
- `leftTan` - Tangent of the angle from the view axis to the left of the frustum.
- `rightTan` - Tangent of the angle from the view axis to the right of the frustum.
- `near` - Distance to the near clipping plane; greater than 0.
- `far` - Distance to the far clipping plane; greater than `near`.

**Returns:** The given matrix `out`.

## mat4RotateX

*function* - `src/math/Mat4.ts`

```ts
function mat4RotateX(m: Mat4, rad: number): Mat4
```

Rotates a matrix around the x axis, in place: m = m * Rx(rad). The rotation is
applied in the local space of `m`, that is before the transform `m` already holds.

#### Parameters

- `m` - The matrix to rotate.
- `rad` - The angle in radians.

**Returns:** The given matrix `m`.

## mat4RotateY

*function* - `src/math/Mat4.ts`

```ts
function mat4RotateY(m: Mat4, rad: number): Mat4
```

Rotates a matrix around the y axis, in place: m = m * Ry(rad). The rotation is
applied in the local space of `m`, that is before the transform `m` already holds.

#### Parameters

- `m` - The matrix to rotate.
- `rad` - The angle in radians.

**Returns:** The given matrix `m`.

## mat4RotateZ

*function* - `src/math/Mat4.ts`

```ts
function mat4RotateZ(m: Mat4, rad: number): Mat4
```

Rotates a matrix around the z axis, in place: m = m * Rz(rad). The rotation is
applied in the local space of `m`, that is before the transform `m` already holds.

#### Parameters

- `m` - The matrix to rotate.
- `rad` - The angle in radians.

**Returns:** The given matrix `m`.

## mat4Scale

*function* - `src/math/Mat4.ts`

```ts
function mat4Scale(m: Mat4, x: number, y: number, z: number): Mat4
```

Scales a matrix in place: m = m * S(x, y, z). The scale is applied in the local
space of `m`, that is before the transform `m` already holds.

#### Parameters

- `m` - The matrix to scale.
- `x` - Scale factor along the x axis.
- `y` - Scale factor along the y axis.
- `z` - Scale factor along the z axis.

**Returns:** The given matrix `m`.

## mat4Translate

*function* - `src/math/Mat4.ts`

```ts
function mat4Translate(m: Mat4, x: number, y: number, z: number): Mat4
```

Translates a matrix in place: m = m * T(x, y, z). The translation is applied in the
local space of `m`, that is before the transform `m` already holds.

#### Parameters

- `m` - The matrix to translate.
- `x` - Translation along the x axis.
- `y` - Translation along the y axis.
- `z` - Translation along the z axis.

**Returns:** The given matrix `m`.

## toDeg

*function* - `src/math/Utils.ts`

```ts
function toDeg(rad: number): number
```

Converts an angle from radians to degrees.

#### Parameters

- `rad` - The angle in radians.

**Returns:** The angle in degrees.

## toRad

*function* - `src/math/Utils.ts`

```ts
function toRad(deg: number): number
```

Converts an angle from degrees to radians.

#### Parameters

- `deg` - The angle in degrees.

**Returns:** The angle in radians.

## DEG_TO_RAD

*constant* - `src/math/Utils.ts`

```ts
const DEG_TO_RAD: number
```

Factor that converts an angle from degrees to radians (PI / 180).

## RAD_TO_DEG

*constant* - `src/math/Utils.ts`

```ts
const RAD_TO_DEG: number
```

Factor that converts an angle from radians to degrees (180 / PI).
