/**
 * The pose of a head mounted display, as returned by `StereoSettings.getHMDState()`
 * and by a custom `StereoSettings.tracker`.
 *
 * @since 1.0.0
 */
export interface HMDState {
	/** Head position offset in world units: [x, y (up), z]. */
	position: [number, number, number];
	/** Head rotation in radians: [yaw, roll, pitch]. */
	rotation: [number, number, number];
}

/**
 * @classdesc
 * Settings for side by side stereo rendering (the equivalent of the original
 * `tpf.StereoRenderer`). While an instance is set on the Renderer (see
 * `Renderer.setStereo()`, usually through `DioramaPlugin.setStereoMode()`), every
 * frame is drawn twice: the left eye into the left half of the render target, the
 * right eye into the right half.
 *
 * The WebVR API the original was written against no longer exists, so head tracking
 * is pluggable: assign `tracker` to feed in poses from any source (WebXR, device
 * orientation, ...).
 *
 * `viewportFov` and `eyeSeparation` are read when the settings are passed to
 * `Renderer.setStereo()` and when the renderer is resized; the other values are read
 * every time a camera is set.
 *
 * @since 1.0.0
 */
export class StereoSettings {
	/**
	 * World units per metre. Converts `eyeSeparation` into the distance by which the
	 * 3D camera is shifted sideways for each eye. The initializer is `32 / 1.8`.
	 *
	 * @since 1.0.0
	 */
	worldScale = 32 / 1.8;

	/**
	 * Horizontal field of view of one eye, in radians. The vertical field of view
	 * follows from the size of one eye's half of the render target. The initializer is
	 * 110 degrees.
	 *
	 * @since 1.0.0
	 */
	viewportFov = (110 * Math.PI) / 180;

	/**
	 * Distance between the eyes in metres.
	 *
	 * @default 0.064
	 * @since 1.0.0
	 */
	eyeSeparation = 0.064;

	/**
	 * If true the HUD is fixed in space, otherwise it lazily follows the head's yaw.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	hudFreelook = false;

	/**
	 * Distance of the HUD plane from the eyes, in HUD pixels.
	 *
	 * @default 250
	 * @since 1.0.0
	 */
	hudDistance = 250;

	/**
	 * Optional head tracking source. When set, `getHMDState()` calls it and returns its
	 * result; when null, a neutral pose (all zero) is used.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	tracker: (() => HMDState) | null = null;

	/**
	 * Called by `reset()`, e.g. to re-center the tracking source. Null means `reset()`
	 * does nothing.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	onReset: (() => void) | null = null;

	/**
	 * The neutral pose (position and rotation all zero) returned by `getHMDState()`
	 * while no `tracker` is set.
	 *
	 * @since 1.0.0
	 */
	private readonly state: HMDState = { position: [0, 0, 0], rotation: [0, 0, 0] };

	/**
	 * Returns the current head pose. The Renderer calls this for every eye when an
	 * OrthoCamera (the HUD) is set in stereo mode, and uses the rotation of the pose.
	 *
	 * @since 1.0.0
	 *
	 * @returns The result of `tracker` if one is set, otherwise the neutral pose.
	 */
	getHMDState(): HMDState {
		return this.tracker ? this.tracker() : this.state;
	}

	/**
	 * Asks the tracking source to re-center by calling `onReset`, if it is set.
	 *
	 * @since 1.0.0
	 */
	reset(): void {
		this.onReset?.();
	}
}
