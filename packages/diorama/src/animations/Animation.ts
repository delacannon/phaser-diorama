import { AnimationSheet } from './AnimationSheet.js';
import { Timer } from '../time/Timer.js';

/**
 * @classdesc
 * Frame sequence animation, driven by the shared Timer clock. An Animation only
 * computes which frame of its sequence is current (`tile`); whoever displays it reads
 * that value. Entities create their animations with `Entity.addAnim()` and show the
 * `currentAnim`; animations for world tiles are passed to the World, which updates
 * them once per frame.
 *
 * @since 1.0.0
 */
export class Animation {
	/**
	 * Measures the time since the animation was started or last rewound; `update()`
	 * derives the current frame from it. It runs on the global `Timer.time` clock.
	 *
	 * @since 1.0.0
	 */
	readonly timer = new Timer();
	/**
	 * Index of the current frame within `sequence` (0 based). Set by `update()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	frame = 0;
	/**
	 * The current frame number on the sheet (0 based): `sequence[frame]`. This is the
	 * value to pass to `Tile.setTile()`. Set by `update()`.
	 *
	 * @since 1.0.0
	 */
	tile: number;
	/**
	 * How many times the whole sequence has been played since the animation was started
	 * or last rewound. Set by `update()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	loopCount = 0;

	/**
	 * @param sheet - The sprite sheet the frame numbers refer to, or null. The Animation
	 * itself only stores it.
	 * @param frameTime - Duration of each frame, in seconds. Must be greater than 0.
	 * @param sequence - The frame numbers to play, in order (0 based). Must not be empty.
	 * @param stop - If true the animation stops at the last frame of the sequence after
	 * playing it once, instead of looping. Default false.
	 */
	constructor(
		public readonly sheet: AnimationSheet | null,
		public frameTime: number,
		public sequence: readonly number[],
		public stop = false
	) {
		this.tile = sequence[0];
	}

	/**
	 * Restarts the animation from the first frame of the sequence and resets `loopCount`.
	 *
	 * @since 1.0.0
	 *
	 * @returns This Animation, so the call can be chained (e.g. when assigning it to
	 * `Entity.currentAnim`).
	 */
	rewind(): this {
		this.timer.set();
		this.loopCount = 0;
		this.frame = 0;
		this.tile = this.sequence[0];
		return this;
	}

	/**
	 * Jumps to a frame of the sequence and continues playing from the start of that
	 * frame. Updates `frame`, `tile` and `loopCount` immediately.
	 *
	 * @since 1.0.0
	 *
	 * @param f - Index of the frame within `sequence` (0 based).
	 */
	gotoFrame(f: number): void {
		// Offset by a tiny amount so we land safely inside frame f
		this.timer.set(this.frameTime * -f - 0.0001);
		this.update();
	}

	/**
	 * Jumps to a random frame of the sequence, e.g. to keep several instances of the
	 * same animation from playing in sync.
	 *
	 * @since 1.0.0
	 */
	gotoRandomFrame(): void {
		this.gotoFrame(Math.floor(Math.random() * this.sequence.length));
	}

	/**
	 * Computes `frame`, `tile` and `loopCount` from the time elapsed on the animation's
	 * timer. Call it once per frame; `Entity.update()` does so for the entity's
	 * `currentAnim` and the World for the animations of world tiles.
	 *
	 * @since 1.0.0
	 */
	update(): void {
		const frameTotal = Math.floor(this.timer.delta() / this.frameTime);
		const len = this.sequence.length;
		this.loopCount = Math.floor(frameTotal / len);
		this.frame = this.stop && this.loopCount > 0 ? len - 1 : frameTotal % len;
		this.tile = this.sequence[this.frame];
	}
}
