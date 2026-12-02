import type * as Phaser from 'phaser';

/**
 * One sound effect: a single oscillator whose pitch slides from `from` to `to` while its
 * volume fades out. `type` is the waveform of the oscillator, `from` and `to` the frequency
 * at the start and at the end in Hz, `time` the duration in seconds and `gain` the volume
 * at the start (a Web Audio gain value).
 */
type Shape = { type: OscillatorType; from: number; to: number; time: number; gain: number };

/**
 * All sound effects of the demo by name. The names match the ones accepted by `G.sfx()`
 * (see state.ts).
 */
const SOUNDS: Record<string, Shape> = {
	shoot: { type: 'square', from: 880, to: 220, time: 0.12, gain: 0.08 },
	hit: { type: 'sawtooth', from: 300, to: 80, time: 0.1, gain: 0.1 },
	pop: { type: 'triangle', from: 500, to: 60, time: 0.3, gain: 0.2 },
	hurt: { type: 'sawtooth', from: 160, to: 50, time: 0.35, gain: 0.18 },
	pickup: { type: 'sine', from: 520, to: 1040, time: 0.18, gain: 0.15 },
	jump: { type: 'sine', from: 180, to: 320, time: 0.12, gain: 0.1 },
	door: { type: 'sawtooth', from: 70, to: 110, time: 0.45, gain: 0.08 },
	thunder: { type: 'sawtooth', from: 70, to: 24, time: 1.4, gain: 0.25 },
	mg: { type: 'square', from: 420, to: 140, time: 0.05, gain: 0.07 },
	shotgun: { type: 'sawtooth', from: 260, to: 40, time: 0.3, gain: 0.22 },
	missile: { type: 'sawtooth', from: 120, to: 480, time: 0.35, gain: 0.1 },
	boom: { type: 'sawtooth', from: 140, to: 28, time: 0.6, gain: 0.3 },
	saw: { type: 'sawtooth', from: 95, to: 80, time: 0.09, gain: 0.07 },
	sawhit: { type: 'sawtooth', from: 190, to: 120, time: 0.09, gain: 0.1 },
	empty: { type: 'square', from: 120, to: 100, time: 0.05, gain: 0.06 }
};

/**
 * Tiny synthesized sound effects, so the demo needs no audio files. The sounds are played
 * directly on the AudioContext of Phaser's Web Audio sound manager; this has nothing to do
 * with the Diorama plugin.
 *
 * @param scene - Any scene of the game; only its sound manager is used.
 *
 * @returns A function that plays the sound with the given name (a key of `SOUNDS`). It
 * does nothing for unknown names, without Web Audio, and while the AudioContext is not
 * running (browsers keep it suspended until the first user gesture). A scene assigns it
 * to `G.sfx`.
 */
export function createSfx(scene: Phaser.Scene): (name: string) => void {
	const ctx = (scene.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
	return name => {
		const s = SOUNDS[name];
		if (!ctx || !s || ctx.state !== 'running') { return; }
		const t = ctx.currentTime;
		// A fresh oscillator -> gain -> output chain for every sound that is played
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = s.type;
		// Slide the pitch and fade the volume over the length of the sound. Exponential
		// ramps cannot reach 0, hence the fade to 0.001.
		osc.frequency.setValueAtTime(s.from, t);
		osc.frequency.exponentialRampToValueAtTime(s.to, t + s.time);
		gain.gain.setValueAtTime(s.gain, t);
		gain.gain.exponentialRampToValueAtTime(0.001, t + s.time);
		osc.connect(gain).connect(ctx.destination);
		osc.start(t);
		osc.stop(t + s.time);
	};
}
