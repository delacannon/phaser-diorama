/**
 * Factor that converts an angle from degrees to radians (PI / 180).
 *
 * @since 1.0.0
 */
export const DEG_TO_RAD = Math.PI / 180;
/**
 * Factor that converts an angle from radians to degrees (180 / PI).
 *
 * @since 1.0.0
 */
export const RAD_TO_DEG = 180 / Math.PI;

/**
 * Converts an angle from degrees to radians.
 *
 * @since 1.0.0
 *
 * @param deg - The angle in degrees.
 *
 * @returns The angle in radians.
 */
export function toRad(deg: number): number {
	return deg * DEG_TO_RAD;
}

/**
 * Converts an angle from radians to degrees.
 *
 * @since 1.0.0
 *
 * @param rad - The angle in radians.
 *
 * @returns The angle in degrees.
 */
export function toDeg(rad: number): number {
	return rad * RAD_TO_DEG;
}

/**
 * Clamps a value to the range [min, max] (Impact's Number.limit). The lower bound is
 * checked first, so `min` is returned if `min` is greater than `max` and `v` is below it.
 *
 * @since 1.0.0
 *
 * @param v - The value to clamp.
 * @param min - The smallest value to return.
 * @param max - The largest value to return.
 *
 * @returns `min` if `v` is less than `min`, `max` if `v` is greater than `max`, else `v`.
 */
export function limit(v: number, min: number, max: number): number {
	return v < min ? min : v > max ? max : v;
}

/**
 * Re-maps `v` linearly from the range [istart, istop] to [ostart, ostop] (Impact's
 * Number.map). The result is not clamped: values outside the input range are
 * extrapolated. `istart` and `istop` must differ, otherwise the result is not finite.
 *
 * @since 1.0.0
 *
 * @param v - The value to re-map.
 * @param istart - Start of the input range; maps to `ostart`.
 * @param istop - End of the input range; maps to `ostop`.
 * @param ostart - Start of the output range.
 * @param ostop - End of the output range.
 *
 * @returns The re-mapped value.
 */
export function mapRange(v: number, istart: number, istop: number, ostart: number, ostop: number): number {
	return ostart + (ostop - ostart) * ((v - istart) / (istop - istart));
}
