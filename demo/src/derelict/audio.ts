import type * as Phaser from 'phaser';

/** Synthesized sounds of "Derelict": gunfire, flames, brood screeches, the auspex and a drone. */
export class DerelictAudio {
	private readonly ctx: AudioContext | undefined;
	private noise: AudioBuffer | null = null;
	private drone: { stop(): void } | null = null;
	private readonly master: GainNode | null = null;

	constructor(scene: Phaser.Scene) {
		this.ctx = (scene.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
		if (this.ctx) {
			this.master = this.ctx.createGain();
			this.master.gain.value = 0.8;
			this.master.connect(this.ctx.destination);
		}
	}

	private get ok(): boolean {
		return !!this.ctx && this.ctx.state === 'running' && !!this.master;
	}

	private noiseBuffer(): AudioBuffer {
		if (!this.noise) {
			const ctx = this.ctx!;
			this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
			const d = this.noise.getChannelData(0);
			for (let i = 0; i < d.length; i++) { d[i] = Math.random() * 2 - 1; }
		}
		return this.noise;
	}

	/** A burst of filtered noise. */
	private burst(time: number, gain: number, freq: number, q = 1, type: BiquadFilterType = 'lowpass', freqTo = freq): void {
		if (!this.ok) { return; }
		const ctx = this.ctx!, t = ctx.currentTime;
		const src = ctx.createBufferSource();
		src.buffer = this.noiseBuffer();
		src.loop = true;
		const f = ctx.createBiquadFilter();
		f.type = type;
		f.Q.value = q;
		f.frequency.setValueAtTime(freq, t);
		f.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t + time);
		const g = ctx.createGain();
		g.gain.setValueAtTime(gain, t);
		g.gain.exponentialRampToValueAtTime(0.001, t + time);
		src.connect(f).connect(g).connect(this.master!);
		src.start(t, Math.random() * 0.5);
		src.stop(t + time);
	}

	/** An oscillator sweep. */
	private tone(type: OscillatorType, from: number, to: number, time: number, gain: number, delay = 0): void {
		if (!this.ok) { return; }
		const ctx = this.ctx!, t = ctx.currentTime + delay;
		const o = ctx.createOscillator(), g = ctx.createGain();
		o.type = type;
		o.frequency.setValueAtTime(from, t);
		o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + time);
		g.gain.setValueAtTime(gain, t);
		g.gain.exponentialRampToValueAtTime(0.001, t + time);
		o.connect(g).connect(this.master!);
		o.start(t);
		o.stop(t + time);
	}

	rifle(): void {
		this.burst(0.16, 0.5, 2400, 0.7, 'lowpass', 300);
		this.tone('square', 140, 45, 0.12, 0.18);
	}

	flame(): void { this.burst(0.12, 0.16, 900, 0.5, 'bandpass', 500); }

	empty(): void { this.tone('square', 900, 700, 0.04, 0.08); }

	reload(): void {
		this.tone('square', 300, 200, 0.05, 0.08);
		this.tone('square', 500, 420, 0.05, 0.08, 0.5);
		this.burst(0.08, 0.15, 3000, 2, 'highpass', 2000);
	}

	/** A brood screech; `big` for the Matriarch. */
	screech(big = false): void {
		const base = big ? 220 : 700 + Math.random() * 500;
		this.tone('sawtooth', base, base * (big ? 0.5 : 1.8), big ? 1.2 : 0.35, big ? 0.25 : 0.09);
		this.tone('sawtooth', base * 1.07, base * (big ? 0.4 : 1.5), big ? 1.2 : 0.35, big ? 0.18 : 0.06);
		this.burst(big ? 1 : 0.3, big ? 0.25 : 0.08, 2000, 3, 'bandpass', 800);
	}

	/** Wet impact of a bolt in flesh. */
	splat(): void { this.burst(0.14, 0.3, 700, 1, 'lowpass', 120); }

	ricochet(): void { this.tone('sine', 2400 + Math.random() * 800, 900, 0.12, 0.04); }

	claw(): void { this.burst(0.12, 0.35, 4000, 1.5, 'bandpass', 1200); this.tone('sawtooth', 120, 60, 0.15, 0.15); }

	spit(): void { this.burst(0.25, 0.2, 400, 4, 'bandpass', 1400); }

	hurt(): void { this.tone('sawtooth', 160, 60, 0.3, 0.2); }

	ping(near: number): void { this.tone('sine', 1100 + near * 500, 1050 + near * 500, 0.18, 0.05 + near * 0.06); }

	beep(ok = true): void { this.tone('square', ok ? 880 : 180, ok ? 1320 : 140, ok ? 0.08 : 0.25, 0.08); }

	lever(): void { this.burst(0.1, 0.4, 600, 1, 'lowpass', 100); this.tone('square', 90, 60, 0.12, 0.12); }

	zap(): void { this.burst(0.4, 0.3, 5000, 4, 'bandpass', 800); }

	door(): void { this.tone('sawtooth', 60, 110, 0.5, 0.08); this.burst(0.5, 0.1, 400, 1, 'lowpass', 200); }

	boom(): void { this.burst(1.4, 0.6, 900, 0.7, 'lowpass', 40); this.tone('sine', 90, 30, 1.2, 0.4); }

	pickup(): void { this.tone('sine', 520, 1040, 0.15, 0.12); }

	alarm(): void {
		for (let i = 0; i < 4; i++) { this.tone('square', 660, 440, 0.4, 0.07, i * 0.5); }
	}

	/** The low, wet groan of a rising Husk. */
	groan(): void {
		this.tone('sawtooth', 90, 55, 1.1, 0.22);
		this.tone('sawtooth', 93, 50, 1.1, 0.14);
		this.burst(1, 0.15, 300, 6, 'bandpass', 180);
	}

	/** The Leaper's shriek: high, tearing. */
	shriek(): void {
		this.tone('sawtooth', 1800, 3200, 0.25, 0.1);
		this.tone('square', 2400, 900, 0.4, 0.06, 0.05);
		this.burst(0.4, 0.15, 6000, 6, 'bandpass', 2500);
	}

	/** One beat of the marine's heart: two thumps. */
	heartbeat(volume: number): void {
		this.tone('sine', 62, 34, 0.14, volume);
		this.tone('sine', 55, 30, 0.12, volume * 0.7, 0.2);
	}

	/** Something heavy hitting metal far away. */
	bang(): void {
		this.burst(1.6, 0.35, 260, 1, 'lowpass', 40);
		this.tone('triangle', 70, 40, 1.4, 0.12);
		this.tone('sine', 420, 400, 1.8, 0.02);
	}

	/** A distant scream, human, cut short. */
	scream(): void {
		this.tone('sawtooth', 620, 880, 0.6, 0.035);
		this.tone('sawtooth', 640, 300, 0.9, 0.03, 0.55);
		this.burst(1.2, 0.03, 1400, 8, 'bandpass', 900);
	}

	/** Breathy whispers in the vents. */
	whisper(): void {
		for (let i = 0; i < 5; i++) {
			if (!this.ok) { return; }
			setTimeout(() => this.burst(0.25 + Math.random() * 0.3, 0.06, 1800 + Math.random() * 2500, 9, 'bandpass', 1200 + Math.random() * 1500), i * 260);
		}
	}

	/** Claws scratching in the duct overhead. */
	scratch(): void {
		for (let i = 0; i < 7; i++) {
			if (!this.ok) { return; }
			setTimeout(() => this.burst(0.06, 0.12, 5000, 3, 'highpass', 3000), i * 90 + Math.random() * 60);
		}
	}

	/** A sharp musical sting for jump scares. */
	sting(): void {
		for (const f of [146.8, 155.6, 207.7, 311.1]) { this.tone('sawtooth', f, f * 0.97, 1.4, 0.07); }
		this.burst(0.8, 0.25, 3000, 1, 'lowpass', 200);
	}

	/** Starts the ship's low drone once the AudioContext is running. */
	startDrone(): void {
		if (this.drone || !this.ok) { return; }
		const ctx = this.ctx!;
		const g = ctx.createGain();
		g.gain.value = 0.05;
		const oscs = [41, 41.6, 82.3].map(f => {
			const o = ctx.createOscillator();
			o.type = 'sawtooth';
			o.frequency.value = f;
			return o;
		});
		const lp = ctx.createBiquadFilter();
		lp.type = 'lowpass';
		lp.frequency.value = 180;
		for (const o of oscs) { o.connect(lp); o.start(); }
		lp.connect(g).connect(this.master!);
		this.drone = { stop: () => { for (const o of oscs) { o.stop(); } g.disconnect(); } };
	}

	stop(): void {
		this.drone?.stop();
		this.drone = null;
	}
}
