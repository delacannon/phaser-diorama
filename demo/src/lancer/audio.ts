/**
 * Chiptune music and sound effects for "Nova Lancer", synthesized with Web Audio: no
 * audio files. The music is a small four channel tracker (bass, arpeggio, lead, drums)
 * that plays generated patterns from a chord progression and a melody per track.
 */

/** A track: tempo, chord roots (semitones from A2) with quality, and a lead melody. */
interface Track {
	bpm: number;
	/** One chord per bar: [root semitone, minor?]. */
	chords: [number, boolean][];
	/** Lead notes per 8th, scale degrees of the chord (null = rest), one string per bar. */
	lead: string[];
	/** Waveform of the lead. */
	wave: OscillatorType;
	/** Bass rhythm: 16 steps, x = note, o = octave up, . = rest. */
	bass: string;
	/** Drum pattern: 16 steps per voice. */
	kick: string;
	snare: string;
	hat: string;
}

const TRACKS: Track[] = [
	// 0 Orbital Wreckage: driving, heroic
	{
		bpm: 148, wave: 'square',
		chords: [[0, true], [-4, false], [-2, false], [3, false], [0, true], [-4, false], [-2, false], [-5, true]],
		lead: ['0.2.4.5.', '4...2.1.', '0.1.2.4.', '5.4.2...', '7.6.5.4.', '2.4.5...', '4.2.1.0.', '1...-...'],
		bass: 'x.xox.xox.xox.xo', kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.'
	},
	// 1 Bio Hive: creeping, chromatic
	{
		bpm: 118, wave: 'triangle',
		chords: [[0, true], [1, false], [0, true], [-1, true], [0, true], [1, false], [3, true], [-1, true]],
		lead: ['0...1...', '0.....-.', '4...3...', '2.1.0...', '0...1...', '2.....-.', '4.5.4.3.', '1.......'],
		bass: 'x..x..x.x..x..x.', kick: 'x.....x...x.....', snare: '....x.......x..x', hat: 'x.x.x.x.x.x.x.x.'
	},
	// 2 Magma Rift: fast and furious
	{
		bpm: 164, wave: 'sawtooth',
		chords: [[0, true], [0, true], [-2, false], [-4, false], [0, true], [3, false], [-2, false], [-5, true]],
		lead: ['0.0.4.0.', '5.4.2.0.', '0.2.4.6.', '7...4...', '0.0.4.0.', '5.4.2.4.', '7.6.5.4.', '2...0...'],
		bass: 'xoxoxoxoxoxoxoxo', kick: 'x..x..x.x..x..x.', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx'
	},
	// 3 Crystal Abyss: shimmering, wide
	{
		bpm: 132, wave: 'square',
		chords: [[0, false], [-3, true], [5, false], [7, false], [0, false], [-3, true], [-5, false], [7, false]],
		lead: ['4.....5.', '4.2.0...', '2...4...', '6.5.4...', '7.....6.', '5.4.2...', '4.2.4.5.', '4.......'],
		bass: 'x...x.o.x...x.o.', kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x.x.x.'
	},
	// 4 Citadel: dark march
	{
		bpm: 140, wave: 'square',
		chords: [[0, true], [1, false], [-2, false], [-1, false], [0, true], [1, false], [3, false], [2, false]],
		lead: ['0.0.0.1.', '0...-...', '2.2.2.4.', '1...-...', '4.4.4.5.', '4.2.1.0.', '1.2.4.5.', '7.......'],
		bass: 'x.x.xox.x.x.xox.', kick: 'x...x...x...x.x.', snare: '....x.......x...', hat: 'x.xxx.xxx.xxx.xx'
	},
	// 5 Boss: urgent
	{
		bpm: 172, wave: 'sawtooth',
		chords: [[0, true], [1, false], [0, true], [-1, false]],
		lead: ['0.1.0.1.', '4.3.2.1.', '0.1.0.1.', '5.4.3.2.'],
		bass: 'xxxoxxxoxxxoxxxo', kick: 'x.x.x.x.x.x.x.x.', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx'
	},
	// 6 Title: anthem
	{
		bpm: 120, wave: 'square',
		chords: [[0, false], [-5, false], [-3, true], [-7, false], [0, false], [-5, false], [-7, false], [-5, false]],
		lead: ['4...5.7.', '7...6...', '4...2...', '0.....2.', '4...5.7.', '9...7...', '6...4...', '4.......'],
		bass: 'x.....x.x.....x.', kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.'
	}
];

/** Sound effect shapes: wave, start / end pitch, length, volume, noise. */
type Fx = { type: OscillatorType | 'noise'; from: number; to: number; time: number; gain: number };

const FX: Record<string, Fx | Fx[]> = {
	pea: { type: 'square', from: 1200, to: 600, time: 0.04, gain: 0.03 },
	vulcan: { type: 'square', from: 900, to: 300, time: 0.05, gain: 0.035 },
	lance: { type: 'sawtooth', from: 1800, to: 900, time: 0.08, gain: 0.03 },
	ripple: { type: 'sine', from: 400, to: 1200, time: 0.12, gain: 0.06 },
	missile: { type: 'noise', from: 3000, to: 800, time: 0.15, gain: 0.05 },
	hit: { type: 'square', from: 220, to: 160, time: 0.03, gain: 0.04 },
	ting: { type: 'triangle', from: 2400, to: 2200, time: 0.05, gain: 0.04 },
	pop: [{ type: 'noise', from: 2000, to: 300, time: 0.18, gain: 0.14 }, { type: 'square', from: 300, to: 60, time: 0.15, gain: 0.06 }],
	boom: [{ type: 'noise', from: 900, to: 80, time: 0.6, gain: 0.3 }, { type: 'sawtooth', from: 120, to: 30, time: 0.5, gain: 0.12 }],
	burst: [{ type: 'sawtooth', from: 200, to: 1600, time: 0.3, gain: 0.12 }, { type: 'noise', from: 4000, to: 500, time: 0.4, gain: 0.12 }],
	burstS: { type: 'sawtooth', from: 300, to: 1200, time: 0.18, gain: 0.08 },
	launch: { type: 'square', from: 300, to: 900, time: 0.15, gain: 0.07 },
	recall: { type: 'square', from: 900, to: 300, time: 0.15, gain: 0.07 },
	dock: { type: 'triangle', from: 1400, to: 1400, time: 0.08, gain: 0.08 },
	zap: { type: 'sawtooth', from: 1600, to: 200, time: 0.2, gain: 0.05 },
	erupt: { type: 'noise', from: 400, to: 100, time: 0.4, gain: 0.12 },
	crack: { type: 'noise', from: 5000, to: 2000, time: 0.12, gain: 0.08 },
	charge: { type: 'sine', from: 200, to: 1400, time: 0.8, gain: 0.08 },
	beam: [{ type: 'sawtooth', from: 90, to: 70, time: 0.8, gain: 0.12 }, { type: 'noise', from: 2000, to: 1500, time: 0.8, gain: 0.08 }],
	pickup: [{ type: 'square', from: 660, to: 660, time: 0.06, gain: 0.06 }, { type: 'square', from: 990, to: 1320, time: 0.14, gain: 0.06 }],
	bonus: { type: 'triangle', from: 1320, to: 1760, time: 0.12, gain: 0.08 },
	extend: [{ type: 'square', from: 523, to: 523, time: 0.5, gain: 0.07 }, { type: 'square', from: 784, to: 1046, time: 0.5, gain: 0.05 }],
	die: [{ type: 'noise', from: 3000, to: 60, time: 1.2, gain: 0.35 }, { type: 'sawtooth', from: 400, to: 20, time: 1.1, gain: 0.15 }],
	warning: { type: 'square', from: 440, to: 330, time: 0.45, gain: 0.08 },
	select: { type: 'square', from: 880, to: 880, time: 0.05, gain: 0.05 },
	start: [{ type: 'square', from: 440, to: 1760, time: 0.5, gain: 0.08 }, { type: 'noise', from: 6000, to: 1000, time: 0.6, gain: 0.06 }],
	tick: { type: 'square', from: 1600, to: 1600, time: 0.02, gain: 0.03 },
	medal: { type: 'triangle', from: 2000, to: 2600, time: 0.05, gain: 0.035 },
	break: [{ type: 'noise', from: 5000, to: 200, time: 0.9, gain: 0.25 }, { type: 'square', from: 900, to: 90, time: 0.7, gain: 0.08 }],
	dive: [{ type: 'sawtooth', from: 900, to: 120, time: 1.2, gain: 0.08 }, { type: 'noise', from: 2000, to: 200, time: 1.2, gain: 0.05 }]
};

/**
 * @classdesc
 * The sound chip: music sequencer and sound effects on one AudioContext.
 */
export class Chip {
	readonly ctx: AudioContext | null;
	private master: GainNode | null = null;
	private musicGain: GainNode | null = null;
	/** Sound effects bus: loud, through a compressor so stacked blasts do not clip. */
	private sfxGain: GainNode | null = null;
	private noise: AudioBuffer | null = null;
	private track: Track | null = null;
	private step = 0;
	private nextTime = 0;
	private timer = 0;
	muted = false;
	/** Last time each effect was played, to avoid stacking dozens per frame. */
	private last = new Map<string, number>();

	constructor(ctx?: AudioContext) {
		this.ctx = ctx ?? null;
		if (!this.ctx) { return; }
		const c = this.ctx;
		this.master = c.createGain();
		this.master.gain.value = 0.8;
		this.master.connect(c.destination);
		this.musicGain = c.createGain();
		this.musicGain.gain.value = 0.32;
		this.musicGain.connect(this.master);
		const comp = c.createDynamicsCompressor();
		comp.threshold.value = -14;
		comp.knee.value = 10;
		comp.ratio.value = 6;
		comp.attack.value = 0.002;
		comp.release.value = 0.12;
		comp.connect(this.master);
		this.sfxGain = c.createGain();
		this.sfxGain.gain.value = 2.4;
		this.sfxGain.connect(comp);
		this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
		const d = this.noise.getChannelData(0);
		for (let i = 0; i < d.length; i++) { d[i] = Math.random() * 2 - 1; }
	}

	get running(): boolean {
		return !!this.ctx && this.ctx.state === 'running';
	}

	toggleMute(): void {
		this.muted = !this.muted;
		if (this.master && this.ctx) { this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05); }
	}

	/** Plays a sound effect by name. */
	sfx(name: string): void {
		const ctx = this.ctx;
		if (!ctx || !this.running || !this.master) { return; }
		const t = ctx.currentTime;
		if ((this.last.get(name) ?? -1) > t - 0.03) { return; }
		this.last.set(name, t);
		const def = FX[name];
		if (!def) { return; }
		for (const s of Array.isArray(def) ? def : [def]) { this.voice(s, t, this.sfxGain ?? this.master); }
	}

	private voice(s: Fx, t: number, out: AudioNode): void {
		const ctx = this.ctx!;
		const gain = ctx.createGain();
		gain.gain.setValueAtTime(s.gain, t);
		gain.gain.exponentialRampToValueAtTime(0.0005, t + s.time);
		gain.connect(out);
		if (s.type === 'noise') {
			const src = ctx.createBufferSource();
			src.buffer = this.noise;
			const filter = ctx.createBiquadFilter();
			filter.type = 'lowpass';
			filter.frequency.setValueAtTime(s.from, t);
			filter.frequency.exponentialRampToValueAtTime(Math.max(20, s.to), t + s.time);
			src.connect(filter).connect(gain);
			src.start(t, Math.random() * 0.5);
			src.stop(t + s.time + 0.02);
		}
		else {
			const osc = ctx.createOscillator();
			osc.type = s.type;
			osc.frequency.setValueAtTime(s.from, t);
			osc.frequency.exponentialRampToValueAtTime(Math.max(20, s.to), t + s.time);
			osc.connect(gain);
			osc.start(t);
			osc.stop(t + s.time + 0.02);
		}
	}

	/** The FM soundtrack (mp3), by track index; null until loaded (or if missing). */
	private songs: (AudioBuffer | null)[] = [];
	private song: AudioBufferSourceNode | null = null;
	private songGain: GainNode | null = null;
	/** The track asked for last; an mp3 that finishes loading for it takes over. */
	private wanted = -1;
	private loading = false;

	/** Loads the FM soundtrack in the background; until a song is there, the chiptune plays. */
	loadSoundtrack(): void {
		const ctx = this.ctx;
		if (!ctx || this.loading || !this.master) { return; }
		this.loading = true;
		this.songGain = ctx.createGain();
		this.songGain.gain.value = 0.7;
		this.songGain.connect(this.master);
		// The title theme and the first stage first: they are needed first
		[6, 0, 1, 5, 2, 3, 4, 7, 8].map(i => [SONGS[i], i] as const).forEach(([file, i]) => {
			fetch(`${import.meta.env.BASE_URL}music/lancer/${file}`)
				.then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
				.then(b => ctx.decodeAudioData(b))
				.then(buf => {
					this.songs[i] = buf;
					if (this.wanted === i && !this.song) { this.play(i); }
				})
				.catch(() => { this.songs[i] = null; });
		});
	}

	/** Starts a track, or stops the music with -1. Uses the mp3 when it is loaded. */
	play(index: number): void {
		this.wanted = index;
		if (this.song) {
			const old = this.song;
			this.song = null;
			try { old.stop(); } catch { /* already stopped */ }
		}
		const buf = index >= 0 ? this.songs[index] : null;
		if (buf && this.ctx && this.songGain) {
			const src = this.ctx.createBufferSource();
			src.buffer = buf;
			// Songs loop, the ending plays once
			src.loop = index !== ENDING_TRACK;
			src.connect(this.songGain);
			src.start(this.ctx.currentTime + 0.05);
			this.song = src;
			index = -1; // silence the chiptune
		}
		// Still loading: wait for the mp3 (it starts as soon as it is decoded) instead of
		// starting the chiptune and switching mid-way
		else if (index >= 0 && this.loading && this.songs[index] === undefined) { index = -1; }
		this.track = index >= 0 ? TRACKS[Math.min(index, TRACKS.length - 1)] : null;
		if (index >= TRACKS.length) { this.track = TRACKS[index === FINAL_BOSS_TRACK ? BOSS_TRACK : TITLE_TRACK]; }
		this.step = 0;
		if (!this.ctx) { return; }
		this.nextTime = this.ctx.currentTime + 0.1;
		if (!this.timer && this.track) {
			this.timer = window.setInterval(() => this.schedule(), 25);
		}
		if (!this.track && this.timer) {
			clearInterval(this.timer);
			this.timer = 0;
		}
	}

	/** Plays a short fanfare: 'clear' (stage clear) or 'over' (game over). */
	jingle(kind: 'clear' | 'over'): void {
		const ctx = this.ctx;
		if (!ctx || !this.running || !this.master) { return; }
		const A = 220, t0 = ctx.currentTime + 0.05;
		const notes = kind === 'clear'
			? [[0, 0.12], [4, 0.12], [7, 0.12], [12, 0.24], [7, 0.12], [12, 0.6]]
			: [[7, 0.3], [6, 0.3], [5, 0.3], [0, 0.9]];
		let t = t0;
		for (const [semi, len] of notes) {
			for (const [type, oct, vol] of [['square', 12, 0.06], ['triangle', 0, 0.12]] as const) {
				const osc = ctx.createOscillator(), g = ctx.createGain();
				osc.type = type;
				osc.frequency.value = A * Math.pow(2, (semi + oct) / 12);
				g.gain.setValueAtTime(vol, t);
				g.gain.exponentialRampToValueAtTime(0.0005, t + len * 0.95);
				osc.connect(g).connect(this.master);
				osc.start(t);
				osc.stop(t + len);
			}
			t += len;
		}
	}

	/** Stops everything (scene shutdown). */
	stop(): void {
		this.play(-1);
	}

	private schedule(): void {
		const ctx = this.ctx, tr = this.track;
		if (!ctx || !tr || !this.musicGain) { return; }
		if (ctx.state !== 'running') { this.nextTime = ctx.currentTime + 0.05; return; }
		const dur = 60 / tr.bpm / 4;
		while (this.nextTime < ctx.currentTime + 0.12) {
			this.note(tr, this.step, this.nextTime, dur);
			this.step++;
			this.nextTime += dur;
		}
	}

	private tone(type: OscillatorType, freq: number, t: number, len: number, vol: number): void {
		const ctx = this.ctx!;
		const osc = ctx.createOscillator();
		const g = ctx.createGain();
		osc.type = type;
		osc.frequency.setValueAtTime(freq, t);
		g.gain.setValueAtTime(vol, t);
		g.gain.setValueAtTime(vol, t + len * 0.7);
		g.gain.exponentialRampToValueAtTime(0.0005, t + len);
		osc.connect(g).connect(this.musicGain!);
		osc.start(t);
		osc.stop(t + len + 0.02);
	}

	private drum(kind: 'kick' | 'snare' | 'hat', t: number): void {
		const ctx = this.ctx!;
		const g = ctx.createGain();
		g.connect(this.musicGain!);
		if (kind === 'kick') {
			const osc = ctx.createOscillator();
			osc.frequency.setValueAtTime(150, t);
			osc.frequency.exponentialRampToValueAtTime(40, t + 0.12);
			g.gain.setValueAtTime(0.5, t);
			g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
			osc.connect(g);
			osc.start(t);
			osc.stop(t + 0.16);
			return;
		}
		const src = ctx.createBufferSource();
		src.buffer = this.noise;
		const f = ctx.createBiquadFilter();
		f.type = kind === 'hat' ? 'highpass' : 'bandpass';
		f.frequency.value = kind === 'hat' ? 7000 : 1800;
		const len = kind === 'hat' ? 0.03 : 0.12;
		g.gain.setValueAtTime(kind === 'hat' ? 0.1 : 0.3, t);
		g.gain.exponentialRampToValueAtTime(0.001, t + len);
		src.connect(f).connect(g);
		src.start(t, Math.random() * 0.5);
		src.stop(t + len + 0.01);
	}

	private note(tr: Track, step: number, t: number, dur: number): void {
		const bar = Math.floor(step / 16) % tr.chords.length;
		const s = step % 16;
		const [root, minor] = tr.chords[bar];
		const A2 = 110;
		const f = (semi: number): number => A2 * Math.pow(2, semi / 12);
		const third = minor ? 3 : 4;
		const scale = minor ? [0, 2, 3, 5, 7, 8, 10, 12, 14, 15] : [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];

		const b = tr.bass[s];
		if (b === 'x') { this.tone('triangle', f(root - 12 + 12), t, dur * 0.9, 0.35); }
		if (b === 'o') { this.tone('triangle', f(root + 12), t, dur * 0.9, 0.3); }

		// Arpeggio over the chord, two octaves up, every 16th
		const arp = [0, third, 7, 12][s % 4];
		this.tone('square', f(root + 24 + arp), t, dur * 0.5, 0.045);

		// Lead: one character per 8th
		if (s % 2 === 0) {
			const ch = tr.lead[bar % tr.lead.length][s / 2];
			if (ch && ch !== '.' && ch !== '-') {
				const deg = Number(ch);
				let len = 1;
				const line = tr.lead[bar % tr.lead.length];
				for (let k = s / 2 + 1; k < 8 && line[k] === '.'; k++) { len++; }
				this.tone(tr.wave, f(root + 24 + scale[deg % scale.length]), t, dur * 2 * len * 0.95, tr.wave === 'sawtooth' ? 0.05 : 0.07);
			}
		}
		if (tr.kick[s] === 'x') { this.drum('kick', t); }
		if (tr.snare[s] === 'x') { this.drum('snare', t); }
		if (tr.hat[s] === 'x') { this.drum('hat', t); }
	}
}

/** Index of the boss track and of the title track. */
export const BOSS_TRACK = 5;
export const TITLE_TRACK = 6;
/** Tracks of the FM soundtrack only (the chiptune falls back to the boss / title themes). */
export const FINAL_BOSS_TRACK = 7;
export const ENDING_TRACK = 8;

/**
 * The FM soundtrack, by track index: 5 stages, boss, title, final boss, ending. PC-98
 * (OPNA) pieces, album "Nova Lancer" by ORCA98, loop renders (each under 2:00) as mp3.
 */
const SONGS = [
	'stage1.mp3', 'stage2.mp3', 'stage3.mp3', 'stage4.mp3', 'stage5.mp3',
	'boss.mp3', 'title.mp3', 'final-boss.mp3', 'ending.mp3'
];
