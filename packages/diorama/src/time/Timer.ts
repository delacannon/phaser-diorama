/**
 * @classdesc
 * A countdown and stopwatch timer. All timers share one game clock (`Timer.time`) that is advanced
 * once per frame by the Diorama plugin, from the update of the scene that uses it (scaled
 * by `Timer.timeScale` and the scene's `time.timeScale`; it stands still while that scene is paused). A timer
 * itself only stores points in time on that clock, so it needs no update call.
 *
 * `delta()` is negative while the timer is still running towards its target
 * and positive once the target time has passed.
 *
 * ```ts
 * const cooldown = new Timer(0.5);
 * // later, every frame:
 * if (cooldown.delta() >= 0) {
 *     shoot();
 *     cooldown.reset();
 * }
 * ```
 *
 * @since 1.0.0
 */
export class Timer {
	/**
	 * The global game clock, in seconds: the sum of all (capped and scaled) ticks since
	 * the game started. It is shared by all timers and animations and advanced by
	 * `Timer.step()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	static time = 0;
	/**
	 * Speed of the global clock: 1 is real time, 0.5 is half speed (slow motion) and 0
	 * stops all timers and animations. It also scales the plugin's `tick`.
	 *
	 * @default 1
	 * @since 1.0.0
	 */
	static timeScale = 1;
	/**
	 * The largest frame time, in seconds, the clock advances by in one step, before
	 * `timeScale` is applied. Longer frames (a lag spike, an inactive tab) are capped to
	 * this value, so the game slows down instead of taking one huge step.
	 *
	 * @default 0.05
	 * @since 1.0.0
	 */
	static maxStep = 0.05;

	/**
	 * Advances the global clock. The Diorama plugin calls this once per frame; do
	 * not call it yourself while the plugin is running.
	 *
	 * @since 1.0.0
	 *
	 * @param deltaSeconds - The real time since the last frame, in seconds.
	 * @param scale - An extra time scale for this step (the scene's `time.timeScale`). Default 1.
	 *
	 * @returns The tick in seconds: `deltaSeconds` capped to `maxStep` and scaled by
	 * `timeScale`. This is the amount `Timer.time` was advanced by.
	 */
	static step(deltaSeconds: number, scale = 1): number {
		const tick = Math.min(deltaSeconds, Timer.maxStep) * Timer.timeScale * scale;
		Timer.time += tick;
		return tick;
	}

	/**
	 * The duration of the timer, in seconds: `delta()` reaches 0 this long after `base`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	target = 0;
	/**
	 * The value of `Timer.time`, in seconds, at which the timer was started: set by the
	 * constructor, `set()`, `reset()` and `tick()`, and moved forward by `unpause()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	base = 0;
	/**
	 * The value of `Timer.time`, in seconds, at which the timer was paused; 0 while it
	 * is not paused.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	private pausedAt = 0;

	/**
	 * @param seconds - The target time in seconds, counted from now. Default 0, which
	 * makes `delta()` return the time since the timer was created.
	 */
	constructor(seconds = 0) {
		this.base = Timer.time;
		this.target = seconds;
	}

	/**
	 * Restarts the timer from now with a new target time and unpauses it.
	 *
	 * @since 1.0.0
	 *
	 * @param seconds - The new target time in seconds, counted from now. Default 0.
	 */
	set(seconds = 0): void {
		this.target = seconds;
		this.base = Timer.time;
		this.pausedAt = 0;
	}

	/**
	 * Restarts the timer from now, keeping its target time, and unpauses it.
	 *
	 * @since 1.0.0
	 */
	reset(): void {
		this.base = Timer.time;
		this.pausedAt = 0;
	}

	/**
	 * Returns the time since the last call of `tick()` (or since the timer was started)
	 * and moves `base` to now, which also restarts the countdown read by `delta()`.
	 *
	 * @since 1.0.0
	 *
	 * @returns The elapsed time in seconds; 0 while the timer is paused.
	 */
	tick(): number {
		const delta = Timer.time - this.base;
		this.base = Timer.time;
		return this.pausedAt ? 0 : delta;
	}

	/**
	 * Returns the time relative to the target: negative while the timer is still running
	 * towards its target, 0 or positive once the target time has passed. While the timer
	 * is paused the value does not change.
	 *
	 * @since 1.0.0
	 *
	 * @returns The time in seconds since the target was reached (negative: the time left).
	 */
	delta(): number {
		return (this.pausedAt || Timer.time) - this.base - this.target;
	}

	/**
	 * Pauses the timer: `delta()` keeps its current value until `unpause()`, `set()` or
	 * `reset()` is called. Does nothing if the timer is already paused.
	 *
	 * @since 1.0.0
	 */
	pause(): void {
		if (!this.pausedAt) { this.pausedAt = Timer.time; }
	}

	/**
	 * Resumes a paused timer; the time spent paused does not count towards the target.
	 * Does nothing if the timer is not paused.
	 *
	 * @since 1.0.0
	 */
	unpause(): void {
		if (this.pausedAt) {
			this.base += Timer.time - this.pausedAt;
			this.pausedAt = 0;
		}
	}
}
