import type * as Phaser from 'phaser';
import type { MonsterKind } from './monsters';

/**
 * The sound of "Dungeons & Kanas", synthesized with Web Audio (no files):
 *
 *  - very quiet dungeon music: a low drone and sparse koto-like plucks in a Japanese
 *    "in" scale, through a soft echo. It ducks whenever a kana is spoken, so it never
 *    covers the pronunciation.
 *  - a defeat sound for every kind of yokai, and chimes for right and wrong answers.
 */

/** The controls of the game's audio. */
export interface KanaAudio {
	/** Turns everything (music and effects) on or off. */
	setEnabled(on: boolean): void;
	/** Lowers the music for a while (while a kana is spoken). */
	duck(seconds: number): void;
	/** The sound of a yokai being defeated. */
	defeat(kind: MonsterKind): void;
	/** A right or wrong answer. */
	answer(ok: boolean): void;
	/** A treasure / reward jingle. */
	treasure(): void;
	/** A short, sad game over phrase: falling koto notes and a low gong. */
	gameOver(): void;
	/** Plays (true) or stops (false) the cheerful adventure loop of the start menu. */
	title(on: boolean): void;
	/** Stops everything for good (the scene shuts down). */
	dispose(): void;
}

/** Notes of the "in" scale on D (D, Eb, G, A, Bb), in Hz, two octaves. */
const SCALE = [293.7, 311.1, 392, 440, 466.2, 587.3, 622.3, 784, 880, 932.3];
/** Loudness of the music bus: very low on purpose. */
const MUSIC_GAIN = 0.05;

/**
 * Creates the audio of the game on Phaser's Web Audio context.
 *
 * @param scene - The scene; its sound manager provides the context and its clock the timing.
 *
 * @returns The audio controls; all calls are no-ops without Web Audio.
 */
export function createKanaAudio(scene: Phaser.Scene): KanaAudio {
	const ctx = (scene.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
	if (!ctx) {
		return { setEnabled: () => {}, duck: () => {}, defeat: () => {}, answer: () => {}, treasure: () => {}, gameOver: () => {}, title: () => {}, dispose: () => {} };
	}
	let enabled = true;
	const master = ctx.createGain();
	master.connect(ctx.destination);
	const music = ctx.createGain();
	music.gain.value = MUSIC_GAIN;
	music.connect(master);

	// A soft echo for the plucks
	const delay = ctx.createDelay(1);
	delay.delayTime.value = 0.42;
	const feedback = ctx.createGain();
	feedback.gain.value = 0.38;
	const damp = ctx.createBiquadFilter();
	damp.type = 'lowpass';
	damp.frequency.value = 1400;
	delay.connect(damp).connect(feedback).connect(delay);
	damp.connect(music);

	const running = (): boolean => enabled && ctx.state === 'running';

	// The drone: two detuned low sines through a lowpass, slowly breathing
	let droneStarted = false;
	const drones: OscillatorNode[] = [];
	const startDrone = (): void => {
		if (droneStarted || ctx.state !== 'running') { return; }
		droneStarted = true;
		const filter = ctx.createBiquadFilter();
		filter.type = 'lowpass';
		filter.frequency.value = 320;
		const drone = ctx.createGain();
		drone.gain.value = 0.55;
		const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
		lfo.frequency.value = 0.07;
		lfoGain.gain.value = 0.25;
		lfo.connect(lfoGain).connect(drone.gain);
		for (const [f, type] of [[73.4, 'sine'], [73.9, 'sine'], [110, 'triangle']] as const) {
			const o = ctx.createOscillator();
			o.type = type;
			o.frequency.value = f;
			o.connect(filter);
			o.start();
			drones.push(o);
		}
		lfo.start();
		drones.push(lfo);
		filter.connect(drone).connect(music);
	};

	/** One koto-like pluck: a triangle and a quiet octave, fast attack, long decay. */
	const pluck = (freq: number, at: number, gain: number): void => {
		for (const [mult, g] of [[1, 1], [2, 0.25]] as const) {
			const o = ctx.createOscillator(), v = ctx.createGain();
			o.type = 'triangle';
			o.frequency.value = freq * mult;
			v.gain.setValueAtTime(0, at);
			v.gain.linearRampToValueAtTime(gain * g, at + 0.008);
			v.gain.exponentialRampToValueAtTime(0.0008, at + 1.8);
			o.connect(v);
			v.connect(music);
			v.connect(delay);
			o.start(at);
			o.stop(at + 1.9);
		}
	};

	// The start menu's adventure loop: a heroic fanfare in D minor - a brassy lead with
	// vibrato over sustained power chords, a marching snare and big taiko drums,
	// scheduled a little ahead of time
	const titleBus = ctx.createGain();
	titleBus.gain.value = 0;
	titleBus.connect(master);
	let titleOn = false, step = 0, nextAt = 0;
	/** D natural minor, D4 to A5. */
	const MINOR = [293.7, 329.6, 349.2, 392, 440, 466.2, 523.3, 587.3, 659.3, 698.5, 784, 880];
	const MELODY = [
		0, -1, 0, 4, 7, -1, 6, 7, 8, -1, 7, 6, 4, -1, -1, -1, 5, -1, 5, 6, 7, -1, 9, 8, 7, -1, -1, 4, 7, -1, -1, -1,
		9, -1, 9, 8, 7, -1, 6, 5, 6, -1, 6, 5, 4, -1, 3, 4, 5, 6, 7, 8, 9, 8, 9, 11, 7, -1, -1, -1, -1, -1, -1, -1
	];
	/** The chord root of each bar: Dm, Bb, F, A, Dm, Gm, C, A. */
	const ROOTS = [73.4, 58.3, 87.3, 55, 73.4, 98, 65.4, 55];
	const EIGHTH = 60 / 120 / 2;
	/** A brassy note: two detuned saws through a lowpass, with vibrato. */
	const brass = (freq: number, at: number, len: number): void => {
		const f = ctx.createBiquadFilter(), v = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
		f.type = 'lowpass';
		f.frequency.setValueAtTime(900, at);
		f.frequency.linearRampToValueAtTime(2200, at + 0.06);
		lfo.frequency.value = 5.5;
		depth.gain.value = freq * 0.006;
		v.gain.setValueAtTime(0, at);
		v.gain.linearRampToValueAtTime(0.06, at + 0.035);
		v.gain.setValueAtTime(0.06, at + len * 0.7);
		v.gain.exponentialRampToValueAtTime(0.001, at + len);
		for (const detune of [-6, 6]) {
			const o = ctx.createOscillator();
			o.type = 'sawtooth';
			o.frequency.value = freq;
			o.detune.value = detune;
			lfo.connect(depth).connect(o.frequency);
			o.connect(f);
			o.start(at);
			o.stop(at + len + 0.02);
		}
		f.connect(v).connect(titleBus);
		lfo.start(at);
		lfo.stop(at + len + 0.02);
	};
	/** A sustained power chord (root, fifth, octave) for a whole bar. */
	const pad = (root: number, at: number, len: number): void => {
		const f = ctx.createBiquadFilter(), v = ctx.createGain();
		f.type = 'lowpass';
		f.frequency.value = 800;
		v.gain.setValueAtTime(0, at);
		v.gain.linearRampToValueAtTime(0.05, at + 0.25);
		v.gain.setValueAtTime(0.05, at + len - 0.2);
		v.gain.linearRampToValueAtTime(0, at + len);
		for (const mult of [2, 3, 4]) {
			const o = ctx.createOscillator();
			o.type = 'sawtooth';
			o.frequency.value = root * mult;
			o.connect(f);
			o.start(at);
			o.stop(at + len + 0.02);
		}
		f.connect(v).connect(titleBus);
	};
	const pulse = (type: OscillatorType, from: number, to: number, at: number, time: number, gain: number): void => {
		const o = ctx.createOscillator(), v = ctx.createGain();
		o.type = type;
		o.frequency.setValueAtTime(from, at);
		o.frequency.exponentialRampToValueAtTime(to, at + time);
		v.gain.setValueAtTime(gain, at);
		v.gain.exponentialRampToValueAtTime(0.001, at + time);
		o.connect(v).connect(titleBus);
		o.start(at);
		o.stop(at + time + 0.02);
	};
	const snare = (at: number, gain: number): void => {
		const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.12), ctx.sampleRate);
		const data = buffer.getChannelData(0);
		for (let i = 0; i < data.length; i++) { data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2); }
		const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), v = ctx.createGain();
		src.buffer = buffer;
		f.type = 'bandpass';
		f.frequency.value = 1900;
		v.gain.value = gain;
		src.connect(f).connect(v).connect(titleBus);
		src.start(at);
	};
	scene.time.addEvent({
		delay: 60, loop: true, callback: () => {
			if (!titleOn || !running()) { return; }
			if (nextAt < ctx.currentTime) { nextAt = ctx.currentTime + 0.05; }
			while (nextAt < ctx.currentTime + 0.3) {
				const i = step % MELODY.length, beat = i % 8, bar = Math.floor(i / 8);
				const root = ROOTS[bar % ROOTS.length];
				// Melody: a note lasts until the next one starts
				if (MELODY[i] >= 0) {
					let len = 1;
					while (len < 8 && MELODY[(i + len) % MELODY.length] < 0) { len++; }
					brass(MINOR[MELODY[i]], nextAt, EIGHTH * len * 0.95);
				}
				if (beat === 0) { pad(root, nextAt, EIGHTH * 8); }
				// Bass on the beats, an octave jump on the off beats
				if (beat % 2 === 0) { pulse('sawtooth', beat === 4 ? root * 2 : root, beat === 4 ? root * 2 : root, nextAt, EIGHTH * 1.6, 0.08); }
				// Taiko: the heroic dotted rhythm (1, 2+, 3)
				if (beat === 0 || beat === 3 || beat === 4) { pulse('sine', 140, 42, nextAt, 0.35, beat === 0 ? 0.42 : 0.28); }
				// Marching snare on 2 and 4, with a roll at the end of every second bar
				if (beat === 2 || beat === 6) { snare(nextAt, 0.22); }
				if (bar % 2 === 1 && beat >= 6) { snare(nextAt + EIGHTH / 2, 0.12); snare(nextAt + EIGHTH * 0.75, 0.15); }
				step++;
				nextAt += EIGHTH;
			}
		}
	});

	// Sparse phrases: a few notes walking through the scale, then silence
	let note = 2;
	scene.time.addEvent({
		delay: 2600, loop: true, callback: () => {
			if (!running() || titleOn) { return; }
			startDrone();
			if (Math.random() < 0.35) { return; }
			const t = ctx.currentTime + 0.05;
			const count = 1 + Math.floor(Math.random() * 3);
			for (let i = 0; i < count; i++) {
				note = Math.max(0, Math.min(SCALE.length - 1, note + Math.floor(Math.random() * 5) - 2));
				pluck(SCALE[note], t + i * (0.35 + Math.random() * 0.3), 0.5);
			}
		}
	});

	/** A tone with a pitch slide and a fading volume, straight to the effects output. */
	const tone = (type: OscillatorType, from: number, to: number, at: number, time: number, gain: number): void => {
		const o = ctx.createOscillator(), v = ctx.createGain();
		o.type = type;
		o.frequency.setValueAtTime(from, at);
		o.frequency.exponentialRampToValueAtTime(to, at + time);
		v.gain.setValueAtTime(gain, at);
		v.gain.exponentialRampToValueAtTime(0.001, at + time);
		o.connect(v).connect(master);
		o.start(at);
		o.stop(at + time + 0.02);
	};

	/** A burst of filtered noise. */
	const noise = (at: number, time: number, gain: number, freq: number, type: BiquadFilterType = 'bandpass'): void => {
		const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * time), ctx.sampleRate);
		const data = buffer.getChannelData(0);
		for (let i = 0; i < data.length; i++) { data[i] = (Math.random() * 2 - 1) * (1 - i / data.length); }
		const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), v = ctx.createGain();
		src.buffer = buffer;
		filter.type = type;
		filter.frequency.value = freq;
		v.gain.value = gain;
		src.connect(filter).connect(v).connect(master);
		src.start(at);
	};

	/** A bell: a few sine partials with a long decay. */
	const bell = (freq: number, at: number, gain: number, time = 1.2): void => {
		for (const [m, g] of [[1, 1], [2.76, 0.4], [5.4, 0.15]] as const) { tone('sine', freq * m, freq * m * 0.998, at, time / (m > 1 ? 2 : 1), gain * g); }
	};

	return {
		setEnabled(on) {
			enabled = on;
			master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.05);
		},
		duck(seconds) {
			const t = ctx.currentTime;
			music.gain.cancelScheduledValues(t);
			music.gain.setTargetAtTime(MUSIC_GAIN * 0.15, t, 0.05);
			music.gain.setTargetAtTime(MUSIC_GAIN, t + seconds, 0.4);
		},
		defeat(kind) {
			if (!running()) { return; }
			const t = ctx.currentTime;
			switch (kind) {
				case 'mochi': tone('sine', 260, 760, t, 0.12, 0.2); tone('sine', 760, 180, t + 0.12, 0.2, 0.18); break;
				case 'komori': for (let i = 0; i < 3; i++) { tone('square', 2300 - i * 200, 1500, t + i * 0.07, 0.05, 0.05); } break;
				case 'kasa': noise(t, 0.18, 0.4, 2200); tone('triangle', 520, 110, t + 0.05, 0.25, 0.18); break;
				case 'yurei': tone('sine', 950, 280, t, 0.9, 0.12); tone('sine', 960, 290, t + 0.03, 0.9, 0.08); break;
				case 'kappa': tone('sine', 180, 900, t, 0.11, 0.2); tone('sine', 280, 1200, t + 0.13, 0.11, 0.16); break;
				case 'kitsune': bell(1320, t, 0.1); bell(1760, t + 0.12, 0.08); break;
				case 'gaikotsu': for (let i = 0; i < 6; i++) { noise(t + i * 0.05, 0.03, 0.5, 3500, 'highpass'); } tone('square', 200, 70, t, 0.35, 0.06); break;
				case 'oni': tone('sawtooth', 120, 40, t, 0.7, 0.16); noise(t, 0.6, 0.35, 380, 'lowpass'); bell(196, t + 0.15, 0.14, 2.2); break;
			}
		},
		answer(ok) {
			if (!running()) { return; }
			const t = ctx.currentTime;
			if (ok) { tone('triangle', 880, 880, t, 0.12, 0.12); tone('triangle', 1318, 1318, t + 0.07, 0.2, 0.12); }
			else { tone('sawtooth', 160, 90, t, 0.3, 0.12); }
		},
		dispose() {
			titleOn = false;
			for (const o of drones) { o.stop(); }
			master.disconnect();
		},
		title(on) {
			titleOn = on;
			const t = ctx.currentTime;
			titleBus.gain.cancelScheduledValues(t);
			titleBus.gain.setTargetAtTime(on ? 0.8 : 0, t, on ? 0.3 : 0.15);
			// The dungeon's drone stays quiet behind the menu tune
			music.gain.cancelScheduledValues(t);
			music.gain.setTargetAtTime(on ? 0 : MUSIC_GAIN, t, 0.3);
			if (on) { step = 0; nextAt = 0; }
		},
		gameOver() {
			if (!running()) { return; }
			const t = ctx.currentTime + 0.1;
			this.duck(4);
			// Falling through the scale, slowing down, then a deep gong
			[8, 7, 5, 4, 2, 1].forEach((n, i) => {
				const at = t + i * 0.32 + i * i * 0.02;
				tone('triangle', SCALE[n], SCALE[n] * 0.998, at, 1.4, 0.13);
				tone('sine', SCALE[n] * 2, SCALE[n] * 2, at, 0.5, 0.03);
			});
			bell(73.4, t + 2.3, 0.22, 3.5);
			tone('sine', 55, 40, t + 2.3, 2.5, 0.16);
		},
		treasure() {
			if (!running()) { return; }
			const t = ctx.currentTime;
			[0, 3, 5, 7].forEach((n, i) => bell(SCALE[n] * 2, t + i * 0.09, 0.07, 0.9));
		}
	};
}
