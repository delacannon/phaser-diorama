import type * as Phaser from 'phaser';

/** Lydian scale in semitones: dreamy, never quite resolving. */
const SCALE = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16];

/**
 * @classdesc
 * Generative dream music, synthesized with Web Audio so the game needs no audio files:
 * a soft detuned pad on the room's root note and a slow music box melody that wanders
 * over a lydian scale. One instance lives for the whole page and survives scene
 * restarts; every room only changes the root.
 */
export class DreamMusic {
	/** The AudioContext of Phaser's sound manager, if it has one. */
	private readonly ctx: AudioContext | undefined;
	/** Master volume. */
	private master: GainNode | null = null;
	/** The two pad oscillators. */
	private pad: OscillatorNode[] = [];
	/** Root frequency of the current room, in Hz. */
	private root = 110;
	/** AudioContext time at which the next melody note is due. */
	private next = 0;
	/** Index into SCALE of the last melody note; the melody walks in small steps. */
	private degree = 4;

	/**
	 * @param scene - Any scene of the game; only its sound manager is used.
	 */
	constructor(scene: Phaser.Scene) {
		this.ctx = (scene.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
	}

	/**
	 * Sets the root note; the pad glides there.
	 *
	 * @param root - Root frequency, in Hz.
	 */
	setRoot(root: number): void {
		this.root = root;
		const ctx = this.ctx;
		if (!ctx || !this.pad.length) { return; }
		this.pad[0].frequency.setTargetAtTime(root / 2, ctx.currentTime, 0.8);
		this.pad[1].frequency.setTargetAtTime(root * 0.75, ctx.currentTime, 0.8);
	}

	/**
	 * Call every frame. Starts the pad once the browser allows audio, then schedules the
	 * melody a little ahead of time.
	 */
	update(): void {
		const ctx = this.ctx;
		if (!ctx || ctx.state !== 'running') { return; }
		if (!this.master) { this.start(ctx); }
		const now = ctx.currentTime;
		while (this.next < now + 0.2) {
			this.next = Math.max(this.next, now);
			// A random walk over the scale, sometimes a rest
			this.degree = Math.max(0, Math.min(SCALE.length - 1, this.degree + Math.round((Math.random() - 0.5) * 4)));
			if (Math.random() > 0.2) { this.note(ctx, this.next, this.root * 2 * 2 ** (SCALE[this.degree] / 12)); }
			this.next += Math.random() > 0.7 ? 0.9 : 0.45;
		}
	}

	/**
	 * Builds the master gain, the pad and its slow filter sweep.
	 *
	 * @param ctx - The running AudioContext.
	 */
	private start(ctx: AudioContext): void {
		this.master = ctx.createGain();
		this.master.gain.value = 0.5;
		this.master.connect(ctx.destination);

		const filter = ctx.createBiquadFilter();
		filter.type = 'lowpass';
		filter.frequency.value = 500;
		// A slow LFO opens and closes the filter: the pad breathes
		const lfo = ctx.createOscillator(), depth = ctx.createGain();
		lfo.frequency.value = 0.07;
		depth.gain.value = 260;
		lfo.connect(depth).connect(filter.frequency);
		lfo.start();

		const gain = ctx.createGain();
		gain.gain.value = 0.05;
		filter.connect(gain).connect(this.master);
		this.pad = [this.root / 2, this.root * 0.75].map((f, i) => {
			const osc = ctx.createOscillator();
			osc.type = 'sawtooth';
			osc.frequency.value = f;
			osc.detune.value = i ? 7 : -7;
			osc.connect(filter);
			osc.start();
			return osc;
		});
		this.next = ctx.currentTime + 0.5;
	}

	/**
	 * Plays one music box note with a soft echo.
	 *
	 * @param ctx - The running AudioContext.
	 * @param t - Start time, AudioContext time.
	 * @param freq - Frequency, in Hz.
	 */
	private note(ctx: AudioContext, t: number, freq: number): void {
		for (const [delay, vol] of [[0, 0.06], [0.33, 0.02]] as const) {
			const osc = ctx.createOscillator(), gain = ctx.createGain();
			osc.type = 'triangle';
			osc.frequency.value = freq;
			gain.gain.setValueAtTime(0.0001, t + delay);
			gain.gain.exponentialRampToValueAtTime(vol, t + delay + 0.02);
			gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 1.6);
			osc.connect(gain).connect(this.master!);
			osc.start(t + delay);
			osc.stop(t + delay + 1.7);
		}
	}
}
