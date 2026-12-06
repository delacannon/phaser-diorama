import type { EntitySettings } from 'phaser-diorama';
import { bigExplosion, clamp, explode, EYE, LAYER, PX, S, sheetOf, TOP, VIEW_X } from './core';
import { SIZES } from './assets';
import { spawn, Dart, Flare, Leech } from './enemies';
import { fire, Foe, ring } from './foes';

type Key = keyof typeof SIZES;

/** Offset of a texel of a sprite from the sprite's center, in world units [x, z]. */
function off(key: Key, tx: number, ty: number): [number, number] {
	const [w, h] = SIZES[key];
	return [(tx - w / 2) * PX, (h / 2 - ty) * PX];
}

/**
 * @classdesc
 * A piece of a boss, positioned by the boss every frame. `key` picks the sprite sheet.
 */
export class Part extends Foe {
	override cull = false;
	override boss = true;
	key: Key = 'wardenGun';
	owner: Boss | null = null;
	/** Destroying it defeats the boss. */
	core = false;
	override init(x: number, y: number, settings?: EntitySettings): void {
		this.animSheet = sheetOf((settings?.key as Key) ?? 'wardenGun');
		super.init(x, y, settings);
	}
	override spawned(): void {
		super.spawned();
		const [w, h] = SIZES[this.key];
		this.hw = w * PX * 0.38;
		this.hh = h * PX * 0.38;
		this.playSeq([0]);
	}
	override step(): void {}
	override died(): void {
		this.owner?.partDown(this);
	}
	/** Shows a frame (or loops a sequence) if not shown already. */
	show(seq: number[], ft = 0.1): void {
		const cur = this.currentAnim;
		if (cur && cur.sequence.length === seq.length && cur.sequence.every((v, i) => v === seq[i])) { return; }
		this.playSeq(seq, ft);
	}
}

/**
 * @classdesc
 * Base of the bosses. The boss entity is the main body (armoured); its weak point is a
 * Part with `core` set, whose health the HUD shows.
 */
export abstract class Boss extends Foe {
	override cull = false;
	override boss = true;
	override armored = true;
	override layer: number = LAYER.BOSS;
	override boomSize = 2;
	/** The weak point. */
	weak!: Part;
	/** Full health of the weak point, for the HUD. */
	maxHp = 100;
	readonly parts: Part[] = [];
	/** Sprite scale of the body relative to its texture. */
	drawScale = 1;
	/** Seconds since the fight began. */
	t = 0;
	/** 0 = entering, 1.. = phases. */
	phase = 0;
	/** Name shown on the warning screen. */
	abstract readonly title: string;
	/** Where the boss rests, relative to the camera. */
	homeX = 70;
	homeZ = EYE;
	defeated = false;
	/** A mid-boss: holds the scroll, no stage clear when destroyed. */
	mid = false;
	/** Phase by remaining health: 1, 2, 3 (thirds). */
	level = 1;
	private rage = 0;

	override spawned(): void {
		super.spawned();
		this.hp = 99999;
		this.parts.length = 0;
		this.setup();
		S.setBoss(this);
	}

	abstract setup(): void;
	abstract fight(dt: number): void;

	/** Adds a part. */
	part(key: Key, settings: EntitySettings = {}): Part {
		const p = spawn(Part, this.x, this.z, { key, owner: this, ...settings });
		this.parts.push(p);
		return p;
	}

	/** Places a part at an offset from the body. */
	place(p: Part, dx: number, dz: number): void {
		p.x = this.x + dx;
		p.z = this.z + dz;
	}

	override step(dt: number): void {
		if (this.defeated) { return; }
		this.t += dt;
		if (this.phase === 0) {
			// Slide in from the right
			const tx = S.camX + this.homeX;
			this.x += clamp(tx - this.x, -70 * dt, 70 * dt);
			this.z += (this.homeZ - this.z) * dt * 2;
			if (Math.abs(tx - this.x) < 1) { this.phase = 1; this.t = 0; }
			this.fight(0);
			return;
		}
		this.fight(dt);
		// Phase breaks at 2/3 and 1/3 of the weak point's health
		const w = this.weak;
		if (w && !this.defeated) {
			const frac = Math.max(0, w.hp) / this.maxHp;
			const lv = frac < 0.34 ? 3 : frac < 0.67 ? 2 : 1;
			if (lv > this.level && !this.mid) {
				this.level = lv;
				this.phaseBreak();
			}
			// The last third: an aimed ring from the weak point every couple of seconds
			if (this.level === 3) {
				this.rage -= dt;
				if (this.rage <= 0 && S.ship && w.onScreen()) {
					this.rage = 2.4;
					ring(w.x, w.z, 10, 70, 7, S.angleToShip(w.x, w.z));
				}
			}
		}
	}

	/** Effects of a phase change: the armour cracks, bullets turn to medals. */
	phaseBreak(): void {
		const w = this.weak;
		S.cancelBullets(w.x, w.z, 9999);
		S.flash(0xffffff, 0.4, 1.2);
		S.shake(0.5, 0.008);
		S.hitstop(0.15);
		S.sfx('break');
		for (let i = 0; i < 6; i++) { explode(w.x + (Math.random() - 0.5) * 40, w.z + (Math.random() - 0.5) * 40, 1, 0, 6); }
	}

	/** Called when a part is destroyed. */
	partDown(p: Part): void {
		if (p.core) { this.defeat(true); }
	}

	/** The end of the fight: chain of explosions, then the stage is cleared. */
	defeat(won: boolean): void {
		if (this.defeated) { return; }
		this.defeated = true;
		S.clearBullets();
		const [w, h] = SIZES[this.animSheet!.key as Key] ?? [80, 80];
		const k = this.mid ? 0.5 : 1;
		bigExplosion(this.x, this.z, w * PX * this.drawScale, h * PX * this.drawScale, won ? Math.round(24 * k) : 4, 0);
		if (won) { S.flash(0xffffff, 1.6 * k, 2.5); S.shake(1.8 * k, 0.012); }
		S.time.delayedCall(won ? 1800 * k : 200, () => {
			for (const p of this.parts) { p.kill(); }
			this.kill();
			if (this.mid) { S.midDone(won); }
			else { S.bossDone(won); }
		});
	}
}

// ---------------------------------------------------------------------------
// 1 - IRON WARDEN

export class Warden extends Boss {
	override animSheet = sheetOf('warden');
	override dynamicLight = true;
	readonly title = 'IRON WARDEN';
	private guns: Part[] = [];
	private gunCd = [1, 1.6];
	private stream = 0;
	override setup(): void {
		// The hull's hit box starts behind the core, so the core can be shot
		this.hw = 25; this.hh = 20; this.hx = 13.5;
		this.playSeq([0]);
		this.weak = this.part('wardenCore', { core: true, hp: 140, score: 20000, armored: true, layer: LAYER.BOSS + 1 });
		this.maxHp = 140;
		this.guns = [this.part('wardenGun', { hp: 30, score: 3000, layer: LAYER.BOSS + 1 }), this.part('wardenGun', { hp: 30, score: 3000, layer: LAYER.BOSS + 1 })];
	}
	override fight(dt: number): void {
		const [cx, cz] = off('warden', 34, 42);
		const g1 = off('warden', 60, 9), g2 = off('warden', 60, 75);
		if (this.phase > 0) {
			this.z = EYE + Math.sin(this.t * 0.6) * 34;
			this.x = S.camX + this.homeX + Math.sin(this.t * 0.31) * 18;
		}
		this.place(this.weak, cx, cz);
		const ship = S.ship;
		this.guns.forEach((g, i) => {
			if (g._killed) { return; }
			const [dx, dz] = i ? g2 : g1;
			this.place(g, dx, dz);
			if (ship) { g.rot = Math.atan2(ship.z - g.z, ship.x - g.x) - Math.PI; }
			this.gunCd[i] -= dt;
			if (this.phase > 0 && this.gunCd[i] <= 0 && ship) {
				this.gunCd[i] = 1.5 - S.rankLevel * 0.15;
				for (let k = -1; k <= 1; k++) { g.aim(120, 0, k * 0.12, 0, -10); }
			}
		});
		if (this.phase === 0) { return; }
		// The core opens in a cycle: shut 3 s, opening, open 3 s
		const hurt = this.weak.hp < this.maxHp / 2;
		const cyc = this.t % 6.5;
		const open = cyc > 3.3;
		this.weak.armored = !open;
		this.weak.show([cyc < 3 ? 0 : cyc < 3.3 ? 1 : 2]);
		if (cyc > 3.3 && cyc - dt <= 3.3) {
			ring(this.weak.x, this.weak.z, hurt ? 18 : 12, 70, 6, this.t);
			S.sfx('zap');
		}
		if (open && hurt) {
			// Second phase: a sweeping stream from the core
			this.stream -= dt;
			if (this.stream <= 0) {
				this.stream = 0.07;
				fire(this.weak.x - 10, this.weak.z, Math.PI + Math.sin(this.t * 2.2) * 0.7, 130, 1);
			}
		}
		// Escort fighters out of the hangar
		if (this.t % 7 < dt) {
			for (let i = 0; i < 3; i++) { S.time.delayedCall(i * 250, () => spawn(Dart, this.x + 50, this.z + 30, { mode: 'swoop' })); }
		}
	}
}

// ---------------------------------------------------------------------------
// 2 - MATRIARCH

class Tentacle {
	readonly segs: Part[] = [];
	tip: Part;
	cd = 2;
	constructor(readonly boss: Boss, readonly side: number) {
		for (let i = 0; i < 11; i++) { this.segs.push(boss.part('tentSeg', { armored: true, hp: 9999, score: 0, layer: LAYER.BOSS + 1 })); }
		this.tip = boss.part('tentTip', { hp: 40, score: 5000, layer: LAYER.BOSS + 2, sparkColor: 3 });
		this.tip.playSeq([0, 1], 0.2);
	}
	update(t: number, dt: number, ox: number, oz: number, angry: boolean): void {
		if (this.tip._killed) {
			// Severed: the stump withers away
			for (const s of this.segs) { if (!s._killed) { s.destroy(); return; } }
			return;
		}
		let x = ox, z = oz;
		const base = Math.PI + this.side * (0.5 + Math.sin(t * (angry ? 1.3 : 0.8) + this.side) * 0.55);
		let a = base;
		for (let i = 0; i < this.segs.length; i++) {
			a += Math.sin(t * 1.9 + i * 0.45 + this.side * 2) * 0.16 - this.side * 0.04;
			x += Math.cos(a) * 7.5;
			z += Math.sin(a) * 7.5;
			this.segs[i].x = x; this.segs[i].z = z;
		}
		this.tip.x = x + Math.cos(a) * 8;
		this.tip.z = z + Math.sin(a) * 8;
		this.cd -= dt;
		if (this.cd <= 0 && S.ship) {
			this.cd = angry ? 1.1 : 1.8;
			for (let k = -1; k <= 1; k++) { this.tip.aim(90, 4, k * 0.25); }
		}
	}
}

export class Matriarch extends Boss {
	override animSheet = sheetOf('matriarch');
	override dynamicLight = true;
	readonly title = 'MATRIARCH';
	override homeX = 82;
	private tents: Tentacle[] = [];
	private spiral = 0;
	override setup(): void {
		this.hw = 22; this.hh = 32; this.hx = 11.8;
		this.playSeq([0, 1], 0.4);
		this.weak = this.part('mEye', { core: true, hp: 180, score: 25000, armored: true, layer: LAYER.BOSS + 1, sparkColor: 3 });
		this.maxHp = 180;
		this.tents = [new Tentacle(this, 1), new Tentacle(this, -1)];
	}
	override fight(dt: number): void {
		if (this.phase > 0) { this.z = EYE + Math.sin(this.t * 0.5) * 10; }
		const [ex, ez] = off('matriarch', 40, 60);
		this.place(this.weak, ex, ez);
		const angry = this.weak.hp < this.maxHp / 2;
		const t1 = off('matriarch', 56, 14), t2 = off('matriarch', 56, 106);
		this.tents[0].update(this.t, dt, this.x + t1[0], this.z + t1[1], angry);
		this.tents[1].update(this.t, dt, this.x + t2[0], this.z + t2[1], angry);
		if (this.phase === 0) { return; }
		const cyc = this.t % 7;
		const open = cyc > 3 && cyc < 6.4;
		this.weak.armored = !open;
		this.weak.show([!open ? (cyc > 2.6 || cyc > 6.4 ? 1 : 0) : 2]);
		if (open) {
			this.spiral -= dt;
			if (this.spiral <= 0) {
				this.spiral = angry ? 0.09 : 0.16;
				const a = this.t * 2.6;
				fire(this.weak.x, this.weak.z, a, 75, 5);
				if (angry) { fire(this.weak.x, this.weak.z, -a + Math.PI, 75, 5); }
			}
		}
		if (this.t % 6 < dt) {
			spawn(Leech, this.weak.x - 10, this.weak.z, { length: 4, vx: -70, hp: 4 });
			S.sfx('erupt');
		}
	}
}

// ---------------------------------------------------------------------------
// 3 - PYRE WYRM

export class Wyrm extends Boss {
	override animSheet = sheetOf('wyrmHead');
	readonly title = 'PYRE WYRM';
	override light = { r: 1, g: 0.5, b: 0.1, radius: 150 };
	override homeX = 60;
	private segs: Part[] = [];
	private path: number[] = [];
	private breath = 0;
	private burst = 0;
	private dive = 0;
	override setup(): void {
		this.hw = 14; this.hh = 9;
		this.armored = false;
		this.playSeq([0]);
		// The head itself is the weak point
		this.weak = this as unknown as Part;
		this.hp = 220;
		this.maxHp = 220;
		this.score = 30000;
		this.segs = [];
		this.path = [];
		for (let i = 0; i < 16; i++) { this.segs.push(this.part('wyrmSeg', { armored: true, hp: 9999, score: 0, layer: LAYER.BOSS - 1 - i * 0.05 })); }
		this.layer = LAYER.BOSS + 1;
	}
	override hit(dmg: number): boolean {
		if (this.phase === 0 || this.defeated) { return false; }
		return super.hit(dmg);
	}
	override destroy(): void {
		if (this.defeated) { return; }
		this.hp = 0;
		S.foeDestroyed(this);
		this.defeat(true);
	}
	override fight(dt: number): void {
		const ox = this.x, oz = this.z;
		if (this.phase > 0) {
			const angry = this.hp < this.maxHp / 2;
			const sp = angry ? 1.35 : 1;
			const t = this.t * sp;
			this.dive -= dt;
			// A big figure eight over the lava, with a dive into it every 11 seconds
			const diving = (t % 11) > 8.5;
			const tz = diving ? -50 : EYE + Math.sin(t * 1.3) * 52;
			const tx = S.camX + 30 + Math.cos(t * 0.65) * 95;
			this.x += (tx - this.x) * Math.min(1, dt * 2.2);
			this.z += (tz - this.z) * Math.min(1, dt * (diving ? 1.4 : 2.2));
			// Fire breath at the ship
			this.breath -= dt;
			if (this.breath <= 0 && S.ship && this.z > 10) {
				this.breath = angry ? 2 : 2.8;
				this.burst = 5;
			}
			if (this.burst > 0 && (this.t * 12) % 1 < dt * 12) {
				this.burst--;
				this.aim(130, 2, (Math.random() - 0.5) * 0.15);
				this.playSeq([1]);
				if (this.burst === 0) { this.playSeq([0]); }
			}
			// Segments that rise out of the lava spit fire upwards
			if (angry && (this.t * 3) % 1 < dt * 3) {
				const s = this.segs[Math.floor(Math.random() * this.segs.length)];
				if (s.z > 5 && s.z < TOP) { fire(s.x, s.z, Math.PI / 2 + (Math.random() - 0.5), 70, 8, { grav: 60, solid: false }); }
			}
		}
		const dx = this.x - ox, dz = this.z - oz;
		if (Math.abs(dx) + Math.abs(dz) > 0.01) {
			this.flipX = dx > 0;
			this.rot = this.flipX ? Math.atan2(dz, dx) : Math.atan2(-dz, -dx);
		}
		this.path.unshift(this.x, this.z);
		const spacing = 5;
		this.path.length = Math.min(this.path.length, (this.segs.length + 1) * spacing * 2);
		this.segs.forEach((s, i) => {
			const k = Math.min((i + 1) * spacing * 2, this.path.length - 2);
			s.x = this.path[k]; s.z = this.path[k + 1];
			const sc = 1 - i / this.segs.length * 0.45;
			s.tile?.quad.setSize(26 * PX * sc, 26 * PX * sc);
			s.hw = s.hh = 7 * sc;
		});
	}
}

// ---------------------------------------------------------------------------
// 4 - PRISM COLOSSUS

export class Colossus extends Boss {
	override animSheet = sheetOf('colossus');
	override dynamicLight = true;
	readonly title = 'PRISM COLOSSUS';
	override homeX = 88;
	private shards: Part[] = [];
	private beam: Part | null = null;
	private beamT = 0;
	private beamZ = 0;
	private rain = 0;
	override setup(): void {
		this.hw = 22; this.hh = 32; this.hx = 12;
		this.playSeq([0, 1], 0.5);
		this.weak = this.part('wardenCore', { core: true, hp: 200, score: 30000, armored: true, layer: LAYER.BOSS + 1, sparkColor: 5 });
		this.weak.baseTint = [0.45, 1, 1];
		this.weak.tint(0.45, 1, 1);
		this.maxHp = 200;
		this.shards = [];
		for (let i = 0; i < 6; i++) {
			const s = this.part('colShard', { hp: 22, score: 2000, layer: LAYER.BOSS + 2, sparkColor: 5 });
			s.playSeq([0, 1], 0.3);
			this.shards.push(s);
		}
		this.beam = null;
		this.beamT = 4;
	}
	override fight(dt: number): void {
		const [cx, cz] = off('colossus', 34, 60);
		this.place(this.weak, cx, cz);
		const alive = this.shards.filter(s => !s._killed);
		alive.forEach((s, i) => {
			const a = this.t * 0.9 + (i / alive.length) * Math.PI * 2;
			s.x = this.x - 10 + Math.cos(a) * 58;
			s.z = this.z + Math.sin(a) * 52;
			s.rot = a;
			if (this.phase > 0 && (this.t * 0.7 + i * 0.37) % 2.4 < dt && S.ship) { s.aim(110, 3); }
		});
		if (this.phase === 0) { return; }
		this.z = EYE + Math.sin(this.t * 0.4) * 8;
		const exposed = alive.length <= 2 || this.t % 9 > 6;
		this.weak.armored = !exposed;
		this.weak.show([exposed ? 2 : 0]);

		// Eye laser: telegraph at the ship's height, then a beam across the screen
		this.beamT -= dt;
		const [ex] = off('colossus', 28, 26);
		if (this.beamT <= 0 && !this.beam) {
			this.beamZ = S.ship ? S.ship.z : EYE;
			this.beam = spawn(Part, this.x + ex, this.beamZ, { key: 'white', owner: null, shootable: false, armored: true, hp: 9999, score: 0, deadly: false, layer: LAYER.BULLET });
			this.beamT = 1.6;
			S.sfx('charge');
		}
		if (this.beam) {
			const firing = this.beamT < 0.8;
			const w = VIEW_X * 2;
			this.beam.x = this.x + ex - w / 2;
			this.beam.z = this.beamZ;
			this.beam.hw = w / 2;
			this.beam.hh = firing ? 4 : 0;
			this.beam.deadly = firing;
			const on = Math.sin(this.t * 60) > 0;
			this.beam.tile?.quad.setSize(w, firing ? (on ? 9 : 7) : (on ? 1 : 0.01));
			this.beam.tint(firing ? 0.7 : 1, 1, 1);
			if (firing && this.beamT + dt >= 0.8) { S.sfx('beam'); S.shake(0.6, 0.004); }
			if (this.beamT <= 0) {
				this.beam.kill();
				this.beam = null;
				this.beamT = this.weak.hp < this.maxHp / 2 ? 3 : 4.5;
			}
		}
		// Second phase: crystals rain from above
		if (this.weak.hp < this.maxHp / 2) {
			this.rain -= dt;
			if (this.rain <= 0) {
				this.rain = 0.35;
				fire(S.camX - VIEW_X + Math.random() * VIEW_X * 1.6, TOP + 6, -Math.PI / 2 - 0.2, 60, 3, { grav: 40, solid: false });
			}
		}
	}
	override defeat(won: boolean): void {
		this.beam?.kill();
		this.beam = null;
		super.defeat(won);
	}
}

// ---------------------------------------------------------------------------
// 5 - OVERMIND

export class Overmind extends Boss {
	override animSheet = sheetOf('fortress');
	override dynamicLight = true;
	readonly title = 'THE OVERMIND';
	override homeX = VIEW_X - 26;
	override homeZ = TOP / 2;
	private pods: Part[] = [];
	private brain: Part | null = null;
	private spin = 0;
	private wave = 0;
	override setup(): void {
		this.hw = 17; this.hh = 80; this.hx = 12;
		this.playSeq([0]);
		this.weak = this.part('omCore', { core: false, hp: 160, score: 20000, armored: true, layer: LAYER.BOSS + 1, sparkColor: 2 });
		this.maxHp = 160;
		this.pods = [];
		for (let i = 0; i < 4; i++) { this.pods.push(this.part('omPod', { hp: 40, score: 4000, layer: LAYER.BOSS + 1 })); }
		this.brain = null;
	}
	override partDown(p: Part): void {
		if (p === this.weak && !this.brain) {
			// The shell breaks: the brain emerges for the final phase
			bigExplosion(this.x, this.z, 50, 140, 16, 2);
			S.flash(0x80ffb0, 1, 2);
			S.shake(1.2, 0.01);
			S.clearBullets();
			this.brain = this.part('omBrain', { core: true, hp: 260, score: 50000, layer: LAYER.BOSS + 2, sparkColor: 3 });
			this.brain.playSeq([0, 1, 2, 3], 0.12);
			this.brain.x = this.weak.x; this.brain.z = this.weak.z;
			this.weak = this.brain;
			this.maxHp = 260;
			this.level = 1;
			this.phase = 2;
			this.t = 0;
			for (const pod of this.pods) { if (!pod._killed) { pod.destroy(); } }
			S.bossPhase('THE OVERMIND AWAKENS');
			return;
		}
		super.partDown(p);
	}
	override fight(dt: number): void {
		const [cx, cz] = off('fortress', 38, 136);
		if (this.phase !== 2) {
			this.place(this.weak, cx, cz);
			const podPos = [[20, 40], [20, 96], [20, 176], [20, 232]] as const;
			this.pods.forEach((p, i) => {
				if (p._killed) { return; }
				const [px, pz] = off('fortress', podPos[i][0], podPos[i][1]);
				this.place(p, px - 8, pz);
				if (this.phase > 0 && (this.t + i * 0.6) % 2.4 < dt && S.ship) {
					if (i % 2) { for (let k = -2; k <= 2; k++) { p.aim(95, 1, k * 0.14, 0, -12); } }
					else { p.aim(150, 6, 0, 0, -12); }
				}
				p.show([(this.t + i * 0.6) % 2.4 > 2 ? 1 : 0]);
			});
			if (this.phase === 0) { return; }
			const podsLeft = this.pods.some(p => !p._killed);
			const cyc = this.t % 8;
			const open = !podsLeft || cyc > 5.5;
			this.weak.armored = !open;
			this.weak.show(open ? [2, 3] : [cyc > 5 ? 1 : 0], 0.1);
			if (open) {
				this.spin -= dt;
				if (this.spin <= 0) {
					this.spin = podsLeft ? 0.25 : 0.12;
					for (let k = 0; k < 3; k++) { fire(this.weak.x, this.weak.z, this.t * 1.7 + (k * Math.PI * 2) / 3, 80, 4); }
				}
			}
			if (this.t % 9 < dt) {
				for (let i = 0; i < 4; i++) { S.time.delayedCall(i * 200, () => spawn(Dart, S.camX + VIEW_X + 20, 20 + i * 40, { mode: 'swoop' })); }
			}
			return;
		}
		// Final phase: the brain flies free around the screen
		const b = this.brain!;
		const angry = b.hp < 130;
		b.x = S.camX + 40 + Math.cos(this.t * 0.55) * 80;
		b.z = EYE + Math.sin(this.t * 1.1) * 48;
		this.spin -= dt;
		if (this.spin <= 0) {
			this.spin = angry ? 0.07 : 0.1;
			const a = this.t * (angry ? 3.1 : 2.2);
			fire(b.x, b.z, a, 85, 4);
			fire(b.x, b.z, a + Math.PI, 85, 5);
			if (angry) { fire(b.x, b.z, -a * 0.7, 70, 1); }
		}
		this.wave -= dt;
		if (this.wave <= 0) {
			this.wave = angry ? 2 : 3;
			ring(b.x, b.z, angry ? 20 : 14, 60, 7, this.t);
			S.sfx('zap');
		}
		// The empty shell slowly sinks away
		this.z -= dt * 6;
	}
}

/** Boss of each stage, by index. */
export const BOSSES = [Warden, Matriarch, Wyrm, Colossus, Overmind];

// ---------------------------------------------------------------------------
// Mid-bosses: one per stage, holding the scroll for a short, sharp fight

/** Look of each mid-boss: sheet, scale, tint. */
const MIDS: { key: Key; scale: number; tint: [number, number, number]; title: string; hp: number }[] = [
	{ key: 'mid0', scale: 1, tint: [1, 1, 1], title: 'FRIGATE VANTA', hp: 120 },
	{ key: 'mid1', scale: 1, tint: [1, 1, 1], title: 'HEART POD', hp: 120 },
	{ key: 'mid2', scale: 1, tint: [1, 1, 1], title: 'MAGMA GOLEM', hp: 130 },
	{ key: 'mid3', scale: 1, tint: [1, 1, 1], title: 'CRYSTAL BLOOM', hp: 120 },
	{ key: 'mid4', scale: 1, tint: [1, 1, 1], title: 'GATE SENTINEL', hp: 150 }
];

export class MidBoss extends Boss {
	/** After the pattern moved the body: keep it in the open. */
	override afterStep(): void {
		if (this.phase > 0 && !this.defeated) { this.keepClear(); }
	}

	/** Keeps the whole body in the open: never sunk into the floor or the ceiling. */
	private keepClear(): void {
		let lo = -Infinity, hi = Infinity;
		for (let dx = -this.hw; dx <= this.hw; dx += 8) {
			lo = Math.max(lo, S.floorAt(this.x + dx));
			hi = Math.min(hi, S.ceilAt(this.x + dx));
		}
		const half = this.hh + 6;
		if (hi - lo > half * 2) { this.z = clamp(this.z, lo + half, hi - half); }
		else { this.z = (lo + hi) / 2; }
	}

	override mid = true;
	kind = 0;
	title = '';
	private cd = 1;
	private cd2 = 2;
	private spin = 0;
	private petals: Part[] = [];
	private armL: Part | null = null;
	private armR: Part | null = null;
	private punch = 0;
	override init(x: number, y: number, settings?: EntitySettings): void {
		const k = Number(settings?.kind ?? 0);
		this.animSheet = sheetOf(MIDS[k].key);
		super.init(x, y, settings);
	}
	override setup(): void {
		const m = MIDS[this.kind];
		this.title = m.title;
		this.drawScale = m.scale;
		this.armored = false;
		const [w, h] = SIZES[m.key];
		this.hw = w * PX * m.scale * 0.36;
		this.hh = h * PX * m.scale * 0.36;
		this.tile?.quad.setSize(w * PX * m.scale, h * PX * m.scale);
		this.baseTint = m.tint;
		this.tint(...m.tint);
		this.playSeq([0, 1], this.kind === 1 ? 0.25 : 0.12);
		this.weak = this as unknown as Part;
		this.hp = m.hp + S.rankLevel * 15;
		this.maxHp = this.hp;
		this.score = 15000;
		this.layer = LAYER.BOSS + 1;
		this.homeX = this.kind === 4 ? 90 : 70;
		// Rising out of the ground (golem out of the lava, frigate out of the wreck)
		if (this.kind === 0 || this.kind === 2) { this.z = -60; this.x = S.camX + this.homeX; }
		this.petals = [];
		this.armL = this.armR = null;
		if (this.kind === 3) {
			for (let i = 0; i < 4; i++) {
				const p = this.part('colShard', { hp: 18, score: 1500, layer: LAYER.BOSS + 2, sparkColor: 5 });
				p.playSeq([0, 1], 0.3);
				this.petals.push(p);
			}
		}
		if (this.kind === 2) {
			this.armL = this.part('golemArm', { shootable: false, deadly: false, hp: 9999, score: 0, layer: LAYER.BOSS + 1 });
			this.armR = this.part('golemArm', { shootable: false, deadly: false, hp: 9999, score: 0, layer: LAYER.BOSS + 1 });
			this.armL.playSeq([0, 1], 0.1);
			this.armR.playSeq([0, 1], 0.1);
		}
	}
	override hit(dmg: number): boolean {
		if (this.phase === 0 || this.defeated) { return false; }
		return super.hit(dmg);
	}
	override destroy(): void {
		if (this.defeated) { return; }
		this.hp = 0;
		S.foeDestroyed(this);
		this.defeat(true);
	}
	override fight(dt: number): void {
		const angry = this.hp < this.maxHp / 2;
		const alive = this.petals.filter(p => !p._killed);
		alive.forEach((p, i) => {
			const a = this.t * 1.4 + (i / alive.length) * Math.PI * 2;
			p.x = this.x + Math.cos(a) * 34; p.z = this.z + Math.sin(a) * 34; p.rot = a + Math.PI / 2;
		});
		if (this.phase === 0) { return; }
		// Too slow: it leaves
		if (this.t > 24) {
			this.x += 160 * dt;
			if (this.x > S.camX + VIEW_X + 80) { this.defeat(false); }
			return;
		}
		this.cd -= dt; this.cd2 -= dt;
		const ship = S.ship;
		switch (this.kind) {
			case 0: { // Frigate: aimed streams, fans, then a spiral
				this.z = EYE + Math.sin(this.t * 0.7) * 35;
				if (this.cd <= 0) { this.cd = angry ? 1.1 : 1.5; for (let i = 0; i < 5; i++) { S.time.delayedCall(i * 80, () => { if (!this.defeated) { this.aim(150, 0, 0, 0, -30); } }); } }
				if (this.cd2 <= 0) { this.cd2 = 2.6; for (let i = -3; i <= 3; i++) { this.aim(80, 6, i * 0.17, 0, -20); } }
				if (angry) { this.spin -= dt; if (this.spin <= 0) { this.spin = 0.12; fire(this.x, this.z, this.t * 2.5, 80, 1); } }
				break;
			}
			case 1: { // Heart pod: walls of spores with a gap, then rings
				this.z = EYE + Math.sin(this.t * 0.9) * 20;
				const beat = 1 + Math.max(0, Math.sin(this.t * 6)) * 0.12;
				const m = MIDS[1], [w, h] = SIZES[m.key];
				this.tile?.quad.setSize(w * PX * m.scale * beat, h * PX * m.scale * beat);
				if (this.cd <= 0) {
					this.cd = angry ? 1.6 : 2.2;
					const gapZ = 25 + Math.random() * 110;
					for (let z = 6; z < TOP; z += 13) { if (Math.abs(z - gapZ) > 22) { fire(this.x - 20, z, Math.PI, 55, 4); } }
					S.sfx('erupt');
				}
				if (angry && this.cd2 <= 0) { this.cd2 = 1.8; ring(this.x, this.z, 14, 65, 5, this.t); }
				break;
			}
			case 2: { // Magma golem: lobbed rocks and fire serpents, punched out by its fists
				this.z = 50 + Math.sin(this.t * 0.8) * 18;
				this.punch = Math.max(0, this.punch - dt);
				if (this.armL && this.armR) {
					const sway = Math.sin(this.t * 2.2), lunge = this.punch * 5;
					const [lx, lz] = off('mid2', 16, 54);
					const [rx, rz] = off('mid2', 68, 52);
					this.place(this.armL, lx - sway * 3, lz - 4 + lunge);
					this.place(this.armR, rx + sway * 3, rz - 4 - lunge);
					this.armL.rot = -0.25 + sway * 0.15 + this.punch * 0.5;
					this.armR.rot = 0.25 - sway * 0.15 - this.punch * 0.5;
				}
				if (this.cd <= 0) {
					this.cd = angry ? 1.4 : 2;
					this.punch = 0.4;
					for (let i = 0; i < 4; i++) { fire(this.x - 10, this.z + 20, Math.PI * (0.55 + i * 0.08), 100 + i * 12, 8, { grav: 70, solid: false }); }
				}
				if (this.cd2 <= 0) {
					this.cd2 = angry ? 2.5 : 3.5;
					if (angry) { spawn(Flare, S.camX - 40 + Math.random() * 120, -12, { vx: 10, vz: 185 }); }
					for (let i = -2; i <= 2; i++) { this.aim(110, 2, i * 0.09); }
				}
				break;
			}
			case 3: { // Crystal bloom: needle spirals from the petals and the core
				this.z = EYE + Math.sin(this.t * 0.6) * 25;
				this.spin -= dt;
				if (this.spin <= 0) {
					this.spin = angry ? 0.1 : 0.16;
					const a = this.t * (angry ? 2.4 : 1.6);
					fire(this.x, this.z, a, 85, 3);
					if (angry || alive.length === 0) { fire(this.x, this.z, a + Math.PI, 85, 3); }
				}
				if (this.cd <= 0 && ship) { this.cd = 2.2; for (const p of alive) { p.aim(110, 3); } }
				break;
			}
			default: { // Gate sentinel: sweeping streams above and below, then darts
				this.z = EYE + Math.sin(this.t * 1.1) * 45;
				this.spin -= dt;
				if (this.spin <= 0) {
					this.spin = 0.08;
					const sweep = Math.sin(this.t * 1.7) * 0.6;
					fire(this.x - 20, this.z, Math.PI + sweep, 120, 1);
					if (angry) { fire(this.x - 20, this.z, Math.PI - sweep, 120, 5); }
				}
				if (this.cd <= 0) { this.cd = 3; for (let i = 0; i < 3; i++) { spawn(Dart, S.camX + VIEW_X + 20, 30 + i * 50, { mode: 'swoop' }); } }
				break;
			}
		}
	}
}
