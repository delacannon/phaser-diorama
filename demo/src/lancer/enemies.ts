import type { EntitySettings } from 'phaser-diorama';
import { Actor, clamp, explode, LAYER, PX, S, sheetOf, TOP, TS, VIEW_X } from './core';
import { fire, Foe, ring } from './foes';

/** Spawns an actor at map x / height z. */
export function spawn<T extends Actor>(cls: new (...args: never[]) => T, x: number, z: number, settings: EntitySettings = {}): T {
	return S.diorama.world.spawnEntity(cls as never, x, 0, { z, ...settings }) as T;
}

/** True if the foe may fire: on screen, not too close to the ship, ship alive. */
function canFire(f: Foe, minDist = 50): boolean {
	const ship = S.ship;
	const d = S.rankLevel >= 2 ? Math.min(minDist, 30) : minDist;
	return !!ship && f.onScreen(-8) && Math.abs(ship.x - f.x) > d && S.playing;
}

// ---------------------------------------------------------------------------
// Fighters

/**
 * Small fighter. `mode`: 'sine' wave, 'swoop' (comes in, turns back), 'line', 'chase'
 * (from behind), 'hop' (launched from a hatch).
 */
export class Dart extends Foe {
	override animSheet = sheetOf('dart');
	mode = 'sine';
	phase = 0;
	amp = 26;
	private z0 = 0;
	private shot = 0;
	override spawned(): void {
		super.spawned();
		this.hw = 8; this.hh = 5; this.hp = 1; this.score = 100;
		this.z0 = this.z;
		this.shot = 0.8 + Math.random() * 2.5;
		this.playSeq([0, 1, 2, 3], 0.08);
		if (this.mode === 'chase') { this.flipX = true; }
		if (!this.vx) { this.vx = this.mode === 'line' ? -150 : this.mode === 'chase' ? 160 : -90; }
	}
	override step(dt: number): void {
		const ship = S.ship;
		if (this.mode === 'sine') {
			this.x += this.vx * dt;
			this.z = this.z0 + Math.sin(this.age * 3.2 + this.phase) * this.amp;
		}
		else if (this.mode === 'swoop') {
			// Fly in, curve towards the ship's height, turn around and leave
			const t = this.age;
			if (t < 1.4) { this.vx = -140; this.vz += ((ship ? ship.z : 80) - this.z) * dt * 3 - this.vz * dt * 2; }
			else { this.vx = Math.min(this.vx + 260 * dt, 160); this.vz *= 1 - dt; this.flipX = this.vx > S.scrollSpeed; }
			super.step(dt);
		}
		else if (this.mode === 'hop') {
			this.vz -= 120 * dt;
			if (this.age > 0.6) { this.vx = -130; this.vz += ((ship ? ship.z : 80) - this.z) * dt * 2; this.vz *= 1 - dt * 2; }
			super.step(dt);
		}
		else { super.step(dt); }
		this.shot -= dt;
		if (this.shot <= 0 && canFire(this)) { this.shot = 2.5 + Math.random() * 2; this.aim(95); }
	}
}

/** Red item carrier: slow, a little tougher, always drops a capsule. */
export class Carrier extends Foe {
	override animSheet = sheetOf('carrier');
	private z0 = 0;
	override spawned(): void {
		super.spawned();
		this.hw = 10; this.hh = 7; this.hp = 4; this.score = 300; this.boomSize = 1;
		this.drop = S.nextDrop();
		this.z0 = this.z;
		this.vx = -60;
		this.playSeq([0, 1], 0.2);
	}
	override step(dt: number): void {
		this.x += this.vx * dt;
		this.z = this.z0 + Math.sin(this.age * 2) * 12;
	}
}

/** Ground or ceiling turret that aims at the ship. */
export class Turret extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('turret');
	override dynamicLight = true;
	ceil = false;
	rate = 1.8;
	/** Fires a stream of 5 quick shots instead of one. */
	stream = false;
	private burst = 0;
	private cd = 1;
	override spawned(): void {
		super.spawned();
		this.hw = 9; this.hh = 6; this.hp = 4; this.score = 200;
		this.cd = 0.6 + Math.random() * this.rate;
		this.playSeq([0]);
		this.rot = this.ceil ? Math.PI : 0;
		this.flipX = false;
	}
	override step(dt: number): void {
		// Stays on the surface it was put on
		this.stickTo(this.ceil, 6);
		const ship = S.ship;
		if (ship) {
			// A ceiling turret is the floor turret turned by 180 degrees and mirrored
			let a = Math.atan2(ship.z - this.z, ship.x - this.x);
			if (this.ceil) { a = -a; }
			if (a < 0) { a = ship.x < this.x ? Math.PI : Math.PI / 4; }
			// Frame 0 points left (PI), frame 4 up-right (PI/4)
			const f = clamp(Math.round(((Math.PI - Math.max(a, Math.PI / 4)) / (Math.PI * 0.75)) * 4), 0, 4);
			this.flipX = this.ceil;
			if (this.currentAnim?.tile !== f) { this.playSeq([f]); }
		}
		this.cd -= dt;
		if (this.cd <= 0 && canFire(this, 30)) {
			if (this.stream && this.burst === 0) { this.burst = 5; }
			if (this.burst > 0) { this.burst--; this.cd = this.burst ? 0.09 : this.rate * 1.4; }
			else { this.cd = this.rate; }
			this.aim(this.stream ? 125 : 100, 0, 0, this.ceil ? -6 : 6);
		}
	}
}

/** A hatch on the floor or ceiling that releases fighters. */
export class Hatch extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('hatch');
	override dynamicLight = true;
	ceil = false;
	private cd = 1;
	private released = 0;
	override spawned(): void {
		super.spawned();
		this.hw = 14; this.hh = 5; this.hp = 14; this.score = 800; this.boomSize = 1;
		this.cd = 0.5;
		this.released = 0;
		this.rot = this.ceil ? Math.PI : 0;
		this.playSeq([0]);
	}
	override step(dt: number): void {
		this.stickTo(this.ceil, 4);
		this.cd -= dt;
		if (this.onScreen() && this.cd <= 0 && this.released < 6) {
			this.playSeq([1, 2], 0.08, true);
			this.cd = 0.45;
			this.released++;
			spawn(Dart, this.x, this.z + (this.ceil ? -6 : 6), { mode: 'hop', vx: -20, vz: this.ceil ? -60 : 60 });
			if (this.released % 3 === 0) { this.cd = 2.2; this.playSeq([0]); }
		}
	}
}

/** A spinning blade that bounces between floor and ceiling. */
export class Spinner extends Foe {
	override animSheet = sheetOf('spinner');
	override spawned(): void {
		super.spawned();
		this.hw = this.hh = 7; this.hp = 3; this.score = 150; this.sparkColor = 4;
		if (!this.vx) { this.vx = -70; }
		if (!this.vz) { this.vz = 70; }
		this.playSeq([0, 1, 2, 3], 0.04);
	}
	override step(dt: number): void {
		super.step(dt);
		if (this.z < S.floorAt(this.x) + 8 && this.vz < 0) { this.vz = -this.vz; }
		if (this.z > Math.min(TOP - 6, S.ceilAt(this.x) - 8) && this.vz > 0) { this.vz = -this.vz; }
	}
}

/** Armoured gunship: enters, hovers and fires bursts, then leaves. Drops an item. */
export class Gunship extends Foe {
	override animSheet = sheetOf('gunship');
	override light = { r: 0.9, g: 0.4, b: 0.2, radius: 70 };
	private cd = 1;
	private volley = 0;
	override spawned(): void {
		super.spawned();
		this.hw = 18; this.hh = 10; this.hp = 34; this.score = 2000; this.boomSize = 2;
		this.drop = S.nextDrop();
		this.cd = 1.2;
		this.volley = 0;
		this.playSeq([0, 1], 0.06);
	}
	override step(dt: number): void {
		const lx = this.x - S.camX;
		const ship = S.ship;
		if (this.age < 9) {
			// Glide to the right third and follow the ship's height lazily
			this.x += (clamp(VIEW_X * 0.55 - lx, -120, 120)) * dt * 1.5 + S.scrollSpeed * dt;
			if (ship) { this.z += clamp(ship.z - this.z, -30, 30) * dt; }
		}
		else { this.x += (S.scrollSpeed + 120) * dt; }
		this.cd -= dt;
		if (this.cd <= 0 && canFire(this, 20)) {
			this.volley++;
			if (this.volley % 3 === 0) {
				for (let i = -2; i <= 2; i++) { this.aim(90, 6, i * 0.18, 0, -16); }
				this.cd = 1.6;
			}
			else {
				this.aim(140, 0, 0, 6, -16); this.aim(140, 0, 0, -6, -16);
				this.cd = 0.35;
			}
		}
		this.z = clamp(this.z, S.floorAt(this.x) + 14, S.ceilAt(this.x) - 14);
	}
}

// ---------------------------------------------------------------------------
// Hive

/** A pulsing spore that bursts into bullets when shot (revenge fire). */
export class Spore extends Foe {
	override animSheet = sheetOf('spore');
	override sparkColor = 2;
	private z0 = 0;
	override spawned(): void {
		super.spawned();
		this.hw = this.hh = 5.5; this.hp = 2; this.score = 150;
		this.z0 = this.z;
		if (!this.vx) { this.vx = -40; }
		this.playSeq([0, 1, 2, 3], 0.12);
	}
	override step(dt: number): void {
		this.x += this.vx * dt;
		this.z0 += this.vz * dt;
		this.z = this.z0 + Math.sin(this.age * 2 + this.x * 0.05) * 10;
	}
	override died(): void {
		if (S.ship && S.rankLevel >= 1) { ring(this.x, this.z, 5 + S.rankLevel, 60, 4, this.age); }
	}
}

/** One armoured segment of a polyp or leech. */
export class Segment extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('polypSeg');
	override armored = true;
	override cull = false;
	sheetKey: 'polypSeg' | 'leechSeg' | 'flareSeg' | 'tentSeg' | 'wyrmSeg' = 'polypSeg';
	override init(x: number, y: number, settings?: EntitySettings): void {
		this.animSheet = sheetOf((settings?.sheetKey as Segment['sheetKey']) ?? 'polypSeg');
		super.init(x, y, settings);
	}
	override spawned(): void {
		super.spawned();
		const [w] = { polypSeg: [10], leechSeg: [14], flareSeg: [12], tentSeg: [14], wyrmSeg: [26] }[this.sheetKey];
		this.hw = this.hh = w * 0.3;
		this.score = 0;
		this.playSeq(this.sheetKey === 'polypSeg' || this.sheetKey === 'tentSeg' ? [0] : [0, 1], 0.12);
	}
	override step(): void {}
	/** Bursts without score. */
	burst(color = 3): void {
		if (this._killed) { return; }
		explode(this.x, this.z, 0, color, 3);
		S.sfx('pop');
		this.kill();
	}
}

/** A tentacle growing from the floor or ceiling, swaying, spitting spores from its mouth. */
export class Polyp extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('polypHead');
	override sparkColor = 3;
	ceil = false;
	length = 6;
	private segs: Segment[] = [];
	private baseZ = 0;
	private cd = 2;
	override spawned(): void {
		super.spawned();
		this.hw = this.hh = 6; this.hp = 6; this.score = 400;
		this.segs = [];
		this.baseZ = this.ceil ? S.ceilAt(this.x) : S.floorAt(this.x);
		for (let i = 0; i < this.length; i++) { this.segs.push(spawn(Segment, this.x, this.baseZ, { sheetKey: 'polypSeg' })); }
		this.cd = 1 + Math.random() * 2;
		this.playSeq([0]);
	}
	override step(dt: number): void {
		const dir = this.ceil ? -1 : 1;
		const seg = 7;
		let px = this.x, pz = this.baseZ;
		let a = Math.PI / 2;
		for (let i = 0; i < this.segs.length; i++) {
			a = Math.PI / 2 + Math.sin(this.age * 1.6 + i * 0.5) * 0.25 * (i + 1) * 0.35;
			px += Math.cos(a) * seg;
			pz += Math.sin(a) * seg * dir;
			const s = this.segs[i];
			s.x = px; s.z = pz;
		}
		this.z = pz + dir * 7;
		this.headX = px + Math.cos(a) * 6;
		this.cd -= dt;
		if (this.cd < 0.4 && this.currentAnim?.tile !== 1) { this.playSeq([1]); }
		if (this.cd <= 0) {
			this.cd = 2.6 - S.rankLevel * 0.3;
			this.playSeq([0]);
			if (canFire(this, 30)) { this.aim(80, 4); }
		}
	}
	private headX = 0;
	override updateQuad(): void {
		const x = this.x;
		this.x = this.headX || x;
		super.updateQuad();
		this.x = x;
	}
	override kill(): void {
		const shot = this.hp <= 0;
		super.kill();
		this.segs.forEach((s, i) => (shot ? S.time.delayedCall(60 * (this.segs.length - i), () => s.burst()) : s.kill()));
	}
}

/** A worm: head leads, armoured segments follow its path. */
export class Leech extends Foe {
	override animSheet = sheetOf('leechHead');
	override sparkColor = 3;
	override margin = 200;
	length = 8;
	segKey: 'leechSeg' | 'flareSeg' = 'leechSeg';
	private path: number[] = [];
	protected segs: Segment[] = [];
	private z0 = 0;
	override spawned(): void {
		super.spawned();
		this.hw = 8; this.hh = 6; this.hp = 10; this.score = 1000; this.boomSize = 1;
		this.path = [];
		this.segs = [];
		this.z0 = this.z;
		if (!this.vx) { this.vx = -60; }
		for (let i = 0; i < this.length; i++) { this.segs.push(spawn(Segment, this.x, this.z, { sheetKey: this.segKey })); }
		this.playSeq([0, 1], 0.2);
	}
	override step(dt: number): void {
		this.move(dt);
		this.path.unshift(this.x, this.z);
		const spacing = 6;
		this.path.length = Math.min(this.path.length, (this.segs.length + 1) * spacing * 2);
		this.segs.forEach((s, i) => {
			const k = Math.min((i + 1) * spacing * 2, this.path.length - 2);
			s.x = this.path[k]; s.z = this.path[k + 1];
		});
	}
	protected move(dt: number): void {
		this.x += this.vx * dt;
		const ship = S.ship;
		this.z = this.z0 + Math.sin(this.age * 1.7) * 40 + Math.sin(this.age * 4.3) * 6;
		if (ship && this.age > 2) { this.z0 += clamp(ship.z - this.z0, -20, 20) * dt; }
		this.z = clamp(this.z, Math.max(10, S.floorAt(this.x) + 9), Math.min(TOP - 10, S.ceilAt(this.x) - 9));
	}
	override kill(): void {
		const shot = this.hp <= 0;
		super.kill();
		this.segs.forEach((s, i) => (shot ? S.time.delayedCall(70 * (i + 1), () => s.burst(this.sparkColor)) : s.kill()));
	}
}

/** An eye in the wall: only vulnerable while open; fires a fan when open. */
export class Eye extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('eye');
	override sparkColor = 3;
	override dynamicLight = true;
	ceil = false;
	private cycle = 0;
	override spawned(): void {
		super.spawned();
		this.hw = this.hh = 10; this.hp = 10; this.score = 600; this.boomSize = 1;
		this.cycle = Math.random() * 2;
		this.playSeq([0]);
	}
	override step(dt: number): void {
		this.stickTo(this.ceil, 9);
		this.cycle += dt;
		const t = this.cycle % 4;
		const frame = t < 2 ? 0 : t < 2.2 ? 1 : t < 3.6 ? (t < 2.8 ? 2 : 3) : 1;
		this.armored = frame === 0;
		if (this.currentAnim?.tile !== frame) { this.playSeq([frame]); }
		if (t >= 2.6 && t - dt < 2.6 && canFire(this, 20)) {
			for (let i = -1; i <= 1; i++) { this.aim(85, 5, i * 0.22); }
		}
	}
}

// ---------------------------------------------------------------------------
// Magma

/** A serpent of flame that leaps out of the lava and dives back in. */
export class Flare extends Leech {
	override avoidTerrain = false;
	override animSheet = sheetOf('flareHead');
	override segKey: 'leechSeg' | 'flareSeg' = 'flareSeg';
	override length = 7;
	private fired = false;
	override spawned(): void {
		super.spawned();
		// The flare head is narrower than the leech's: don't keep its wider hit box
		this.hw = 6;
		this.hp = 5; this.score = 500; this.sparkColor = 0; this.boomSize = 1;
		this.margin = 120;
		this.fired = false;
		if (!this.vz) { this.vz = 175; }
		this.playSeq([0, 1], 0.08);
	}
	protected override move(dt: number): void {
		this.vz -= 120 * dt;
		this.x += this.vx * dt;
		this.z += this.vz * dt;
		this.rot = Math.atan2(this.vz, this.vx) + Math.PI;
		if (!this.fired && this.vz < 0) {
			this.fired = true;
			if (canFire(this, 20)) { ring(this.x, this.z, 6 + S.rankLevel * 2, 70, 2, this.age); }
		}
		if (this.z < -60) { this.kill(); }
	}
}

/** A fire bird that swoops down at the ship. */
export class Phoenix extends Foe {
	override animSheet = sheetOf('phoenix');
	private target = 80;
	override spawned(): void {
		super.spawned();
		this.hw = 10; this.hh = 6; this.hp = 3; this.score = 250;
		this.target = S.ship ? S.ship.z : 80;
		this.vx = -160;
		this.playSeq([0, 1, 2, 3], 0.07);
	}
	override step(dt: number): void {
		if (this.age < 1) { this.vz += (this.target - this.z) * dt * 6 - this.vz * dt * 3; }
		else { this.vz += 40 * dt; this.vx -= 60 * dt; }
		super.step(dt);
	}
}

/** Molten rock, thrown in an arc; splits into fireballs. */
export class Magmite extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('magmite');
	override spawned(): void {
		super.spawned();
		this.hw = this.hh = 6; this.hp = 2; this.score = 100;
		this.playSeq([0, 1], 0.1);
	}
	override step(dt: number): void {
		this.vz -= 110 * dt;
		super.step(dt);
		this.rot += dt * 4;
		if (this.vz < 0 && this.inTerrain()) {
			explode(this.x, this.z, 0, 0, 3);
			this.kill();
		}
	}
	override died(): void {
		if (S.rankLevel >= 1) { fire(this.x, this.z, Math.PI * 0.75, 70, 2); fire(this.x, this.z, Math.PI * 0.25, 70, 2); }
	}
}

/** A volcano on the ground that hurls magmites. */
export class Volcano extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('volcano');
	override dynamicLight = true;
	override light = { r: 1, g: 0.4, b: 0.05, radius: 90 };
	private cd = 1;
	override spawned(): void {
		super.spawned();
		this.hw = 14; this.hh = 7; this.hp = 22; this.score = 1500; this.boomSize = 2;
		this.drop = Math.random() < 0.5 ? S.nextDrop() : -1;
		this.cd = 0.8;
		this.playSeq([0]);
	}
	override step(dt: number): void {
		this.stickTo(false, 7);
		this.cd -= dt;
		if (this.cd <= 0 && this.onScreen(20) && S.playing) {
			this.cd = 2.2 - S.rankLevel * 0.25;
			this.playSeq([1, 0], 0.15, true);
			for (let i = 0; i < 2 + S.rankLevel; i++) {
				spawn(Magmite, this.x, this.z + 8, { vx: -60 + Math.random() * 90, vz: 120 + Math.random() * 50 });
			}
			S.sfx('erupt');
		}
	}
}

// ---------------------------------------------------------------------------
// Crystal

/** A spinning crystal that shatters into needles. */
export class Shard extends Foe {
	override animSheet = sheetOf('shard');
	override sparkColor = 5;
	private z0 = 0;
	override spawned(): void {
		super.spawned();
		this.hw = this.hh = 7; this.hp = 4; this.score = 200;
		this.z0 = this.z;
		if (!this.vx) { this.vx = -80; }
		this.playSeq([0, 1, 2, 3], 0.07);
	}
	override step(dt: number): void {
		this.x += this.vx * dt;
		this.z = this.z0 + Math.sin(this.age * 2.4) * 30;
	}
	override died(): void {
		for (let i = 0; i < 4; i++) { fire(this.x, this.z, i * (Math.PI / 2) + Math.PI / 4, 75, 3); }
	}
}

/** A crystal turret that charges, then fires a fast spread of needles. */
export class Prism extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('prism');
	override sparkColor = 5;
	ceil = false;
	private cd = 1.5;
	override spawned(): void {
		super.spawned();
		this.hw = 6; this.hh = 8; this.hp = 6; this.score = 400;
		this.rot = this.ceil ? Math.PI : 0;
		this.cd = 1 + Math.random();
		this.playSeq([0]);
	}
	override step(dt: number): void {
		this.stickTo(this.ceil, 8);
		this.cd -= dt;
		const f = this.cd < 0.5 ? 2 : this.cd < 1 ? 1 : 0;
		if (this.currentAnim?.tile !== f) { this.playSeq([f]); }
		if (this.cd <= 0) {
			this.cd = 2.4;
			if (canFire(this, 30)) { for (let i = -1; i <= 1; i++) { this.aim(150, 3, i * 0.1, this.ceil ? -6 : 6); } S.sfx('zap'); }
		}
	}
}

/** Hangs from the ceiling and falls when the ship passes below. */
export class Icicle extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('icicle');
	override sparkColor = 5;
	/** 0 hanging, 1 shaking loose, 2 falling. */
	private stage = 0;
	private shake = 0;
	private homeX = 0;
	override spawned(): void {
		super.spawned();
		this.hw = 4; this.hh = 9; this.contact = 0.8; this.hp = 2; this.score = 100;
		this.stage = 0;
		this.vz = 0;
		this.homeX = this.x;
		this.playSeq([0]);
		// Icicles only hang from a ceiling that can be seen; never out of thin air
		const ceil = S.ceilAt(this.x);
		if (ceil > TOP - 4) { this.kill(); return; }
		this.z = ceil - 9;
	}
	override step(dt: number): void {
		const ship = S.ship;
		if (this.stage === 0 && ship && Math.abs(ship.x - this.x) < 46 + S.rankLevel * 6 && ship.z < this.z) {
			// It cracks and shakes for a moment before it comes down: a fair warning
			this.stage = 1;
			this.shake = 0.55;
			S.sfx('crack');
		}
		if (this.stage === 1) {
			this.shake -= dt;
			this.x = this.homeX + (Math.random() - 0.5) * 2.4;
			this.rot = (Math.random() - 0.5) * 0.12;
			if (Math.random() < dt * 20) { explode(this.x + (Math.random() - 0.5) * 6, this.z + 9, 0, 5, 1); }
			if (this.shake <= 0) { this.stage = 2; this.x = this.homeX; this.rot = 0; }
		}
		else if (this.stage === 2) {
			this.vz -= 260 * dt;
			this.z += this.vz * dt;
			if (this.inTerrain(0, -9)) {
				explode(this.x, this.z - 8, 0, 5, 4);
				for (let i = 0; i < 3; i++) { fire(this.x, this.z - 6, Math.PI * (0.2 + i * 0.3), 70, 3); }
				this.kill();
			}
		}
	}
}

/** A mirror drone: flies in, stops, fires a fan, leaves. */
export class Mirror extends Foe {
	override animSheet = sheetOf('mirror');
	override sparkColor = 1;
	private fired = 0;
	override spawned(): void {
		super.spawned();
		this.hw = this.hh = 8; this.hp = 6; this.score = 350;
		this.fired = 0;
		this.playSeq([0, 1, 2, 3], 0.06);
	}
	override step(dt: number): void {
		const lx = this.x - S.camX;
		// Slide in to the right half of the view, hold, fire, then dash out to the left
		if (this.age < 1.2) { this.x += S.scrollSpeed * dt + clamp(VIEW_X * 0.5 - lx, -140, 0) * dt * 2; }
		else if (this.age < 2.6) {
			this.x += S.scrollSpeed * dt;
			if (this.fired === 0 && this.age > 1.5) {
				this.fired = 1;
				if (canFire(this)) { for (let i = -3; i <= 3; i++) { this.aim(90, 1, i * 0.16); } S.sfx('zap'); }
			}
		}
		else { this.x -= 150 * dt; }
	}
}

/**
 * A laser gate: two emitters, one on the floor and one on the ceiling, with a deadly
 * beam between them. Destroying either emitter switches the beam off.
 */
export class Gate extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('gate');
	override dynamicLight = true;
	partner: Gate | null = null;
	beam: Beam | null = null;
	top = false;
	override spawned(): void {
		super.spawned();
		this.hw = 4.5; this.hh = 6; this.contact = 1; this.hp = 10; this.score = 500;
		this.playSeq([0, 1], 0.1);
	}
	override step(): void {
		this.stickTo(this.top, 8);
	}
	override kill(): void {
		super.kill();
		this.beam?.kill();
		this.beam = null;
		if (this.partner) { this.partner.beam = null; this.partner.partner = null; }
	}
}

/** The beam of a gate: deadly, not shootable, drawn as a flickering column. */
export class Beam extends Foe {
	override avoidTerrain = false;
	override animSheet = sheetOf('white');
	override shootable = false;
	override layer = LAYER.FOE;
	a: Gate | null = null;
	b: Gate | null = null;
	/** Phase of the on/off cycle, so neighbouring gates alternate. */
	offset = 0;
	override spawned(): void {
		super.spawned();
		this.hp = 9999; this.score = 0;
		this.playSeq([0]);
	}
	override step(): void {
		if (!this.a || !this.b) { return; }
		this.x = this.a.x;
		const lo = this.a.z + 8, hi = this.b.z - 8;
		this.z = (lo + hi) / 2;
		this.hw = 2.5; this.contact = 1;
		this.hh = Math.max(1, (hi - lo) / 2);
		// A 3 second cycle: off, a warning flicker, then the deadly beam
		const t = (this.age + this.offset) % 3;
		const flick = Math.sin(this.age * 50) > 0;
		const live = t > 1.2;
		const warn = t > 0.7 && !live;
		this.deadly = live;
		this.visible(live || (warn && flick));
		this.tile?.quad.setSize(live ? (flick ? 5 : 4) : 1, hi - lo);
		this.tint(1, live ? 0.3 : 0.9, live ? 0.35 : 0.9);
		if (live && t - S.dt <= 1.2 && this.onScreen(20)) { S.sfx('zap'); }
	}
}

/** Spawns a laser gate at map x. */
export function spawnGate(x: number): void {
	const lo = spawn(Gate, x, 0, { top: false });
	const hi = spawn(Gate, x, 0, { top: true });
	hi.rot = Math.PI;
	lo.partner = hi; hi.partner = lo;
	lo.step(); hi.step();
	const beam = spawn(Beam, x, 80, { a: lo, b: hi, offset: (x / 192) % 3 });
	lo.beam = hi.beam = beam;
}

/**
 * A breakable block of rock (ice on the crystal stage). Blocks are terrain for the ship
 * and the enemy bullets (see `LancerScene.solidAt()`), but the player's shots break them:
 * walls of them seal the narrow passages until the ship blasts a way through.
 */
export class Block extends Foe {
	override avoidTerrain = false;
	override deadly = false;
	override animSheet = sheetOf('block');
	/** The block is a cube as deep as the terrain: this sprite is its front face. */
	override layer = TS / 2;
	private ice = 0;
	/** Side, top and bottom faces of the cube. */
	private faces: BlockFace[] = [];
	override spawned(): void {
		super.spawned();
		this.faces = (['l', 'r', 't', 'b'] as const).map(side => S.diorama.world.spawnEntity(BlockFace, this.x, 0, { z: this.z, side }));
		this.ice = S.stage === 3 ? 2 : 0;
		this.hw = 8.2; this.hh = 8.2; this.contact = 1; this.hp = 4; this.score = 30;
		this.sparkColor = this.ice ? 5 : 0;
		this.flipX = Math.random() < 0.5;
		this.playSeq([this.ice]);
		S.blocks.push(this);
	}
	override hit(dmg: number): boolean {
		const ok = super.hit(dmg);
		if (ok && !this._killed && this.hp <= 2) {
			this.playSeq([this.ice + 1]);
			for (const f of this.faces) { f.playSeq([this.ice + 1]); }
		}
		return ok;
	}
	override tint(r: number, g: number, b: number): void {
		super.tint(r, g, b);
		for (const f of this.faces) { f.shade(r, g, b); }
	}
	override kill(): void {
		for (const f of this.faces) { f.kill(); }
		this.faces = [];
		super.kill();
	}
	/** True if a point is inside the block. */
	contains(x: number, z: number): boolean {
		return Math.abs(x - this.x) < this.hw && Math.abs(z - this.z) < this.hh;
	}
}

/**
 * One side, the top or the bottom of a Block's cube: a quad turned by 90 degrees, as
 * deep as a terrain tile, and darker than the front so the cube reads as solid.
 */
export class BlockFace extends Actor {
	override animSheet = sheetOf('block');
	/** Keeps its own rotation instead of turning to face the camera. */
	override rotateToView = false;
	override cull = false;
	side: 'l' | 'r' | 't' | 'b' = 'l';
	private k = 1;
	override spawned(): void {
		this.playSeq([S.stage === 3 ? 2 : 0]);
		this.k = this.side === 't' ? 0.85 : this.side === 'b' ? 0.4 : 0.55;
		const h = 8.2;
		if (this.side === 'l' || this.side === 'r') { this.x += this.side === 'l' ? -h : h; }
		else { this.z += this.side === 't' ? h : -h; }
		this.shade(1, 1, 1);
	}
	/** Tints the face, keeping its shading. */
	shade(r: number, g: number, b: number): void {
		const k = this.k;
		this.tile?.quad.setColor(this.side === 't' ? { r: r * k, g: g * k, b: b * k * 1.08 } : { r: r * k, g: g * k, b: b * k });
	}
	override step(): void {}
	override updateQuad(): void {
		super.updateQuad();
		const quad = this.tile?.quad;
		if (!quad) { return; }
		if (this.side === 'l' || this.side === 'r') {
			quad.setSize(TS, 16.4);
			quad.setRotation(0, Math.PI / 2, 0);
		}
		else {
			quad.setSize(16.4, TS);
			quad.setRotation(Math.PI / 2, 0, 0);
		}
	}
}

/** Builds a wall of blocks across the passage at x, from the floor to the ceiling. */
export function blockWall(x: number): void {
	const floor = Math.max(S.floorAt(x - 8), S.floorAt(x + 8)), ceil = Math.min(S.ceilAt(x - 8), S.ceilAt(x + 8), TOP + 8);
	for (let z = floor + 8.2; z - 8.2 < ceil; z += 16.4) { spawn(Block, x, z); }
}

/** A row of spikes under a moving ceiling (a crusher); it rides the ceiling up and down. */
export class CeilSpikes extends Foe {
	override avoidTerrain = false;
	override shootable = false;
	override armored = true;
	override animSheet = sheetOf('spikes');
	override layer = LAYER.FOE + 1;
	override spawned(): void {
		super.spawned();
		this.hw = 30; this.hh = 3; this.hz = 1; this.contact = 0.85; this.hp = 9999;
		this.playSeq([S.stage === 3 ? 1 : S.stage === 1 ? 2 : 0]);
		this.place();
	}
	private place(): void {
		this.z = S.ceilAt(this.x) - 14 * PX / 2;
	}
	override step(): void {
		this.place();
	}
}
