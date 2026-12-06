import { enableEntityPool } from 'phaser-diorama';
import { Actor, clamp, explode, LAYER, S, sheetOf, TOP, turnTowards, VIEW_X } from './core';
import type { Foe } from './foes';

/** Main weapons. */
export const WEAPON = { VULCAN: 0, LANCE: 1, RIPPLE: 2 } as const;

// ---------------------------------------------------------------------------
// Player shots

/**
 * @classdesc
 * Base of the player's projectiles. The scene tests them against `S.foes`.
 */
export class PShot extends Actor {
	override layer = LAYER.SHOT;
	override margin = 10;
	/** Damage per hit. */
	dmg = 1;
	/** Passes through foes (hits each one once). */
	pierce = false;
	/** Passes through terrain. */
	ghost = false;
	/** Ids of foes hit already (piercing shots). */
	readonly hits = new Set<number>();

	override spawned(): void {
		this.hits.clear();
		S.shots.push(this);
	}

	override step(dt: number): void {
		super.step(dt);
		if (this.x > S.camX + VIEW_X + 24 || this.x < S.camX - VIEW_X - 24) { this.kill(); return; }
		if (!this.ghost && S.groundAt(this.x, this.z)) {
			explode(this.x, this.z, 0, 0, 1);
			this.kill();
		}
	}

	/** Called by the scene after the shot damaged a foe. */
	onHit(_foe: Foe): void {
		if (!this.pierce) { this.kill(); }
	}
}

/** Pea, vulcan, option and halo bullets; `frame` picks the look. */
export class Bolt extends PShot {
	override animSheet = sheetOf('pshot');
	frame = 0;
	override spawned(): void {
		super.spawned();
		this.hw = 6;
		this.hh = 3;
		this.playSeq([this.frame]);
		this.rot = Math.atan2(this.vz, this.vx);
	}
}
enableEntityPool(Bolt);

/** The piercing laser. */
export class Lance extends PShot {
	override animSheet = sheetOf('lance');
	override pierce = true;
	wide = 1;
	override spawned(): void {
		super.spawned();
		this.hw = 12;
		this.hh = 2 * this.wide;
		this.playSeq([0, 1], 0.05);
		this.tile?.quad.setSize(40 * 0.6 * 1.0, 6 * 0.6 * this.wide);
	}
}
enableEntityPool(Lance);

/** An expanding ring that passes through walls. */
export class Ripple extends PShot {
	override animSheet = sheetOf('ripple');
	override pierce = true;
	override ghost = true;
	grow = 1;
	override spawned(): void {
		super.spawned();
		this.playSeq([0, 1], 0.06);
	}
	override step(dt: number): void {
		super.step(dt);
		const s = Math.min(1 + this.age * 4.5 * this.grow, 1 + 2.4 * this.grow);
		this.hw = 3 + s;
		this.hh = 6 * s;
		this.tile?.quad.setSize(12 * 0.59 * (0.6 + s * 0.4), 28 * 0.59 * s * 0.75);
	}
}
enableEntityPool(Ripple);

/** A missile that drops and runs along the floor, or climbs and runs along the ceiling. */
export class Missile extends PShot {
	override animSheet = sheetOf('missile');
	/** -1 floor runner, 1 ceiling runner, 0 homing. */
	dir = -1;
	private target: Foe | null = null;
	override spawned(): void {
		super.spawned();
		this.hw = 5;
		this.hh = 3;
		this.dmg = 3;
		this.target = null;
		this.playSeq([0, 1], 0.06);
	}
	override step(dt: number): void {
		if (this.dir === 0) {
			// Homing: turn towards the nearest foe on screen
			if (!this.target || this.target._killed) { this.target = S.nearestFoe(this.x, this.z); }
			const speed = 230;
			let a = Math.atan2(this.vz, this.vx);
			if (this.target) { a = turnTowards(a, Math.atan2(this.target.z - this.z, this.target.x - this.x), 5 * dt); }
			this.vx = Math.cos(a) * speed;
			this.vz = Math.sin(a) * speed;
		}
		else {
			if (this.dir > 0 && S.ceilAt(this.x + 6) > TOP) {
				// No ceiling to run along: climb forward at a shallow angle
				this.vx = 210; this.vz = 70;
				this.rot = Math.atan2(this.vz, this.vx);
				super.step(dt);
				return;
			}
			const f = this.dir < 0 ? S.floorAt(this.x + 6) + 4 : S.ceilAt(this.x + 6) - 4;
			const want = this.dir < 0 ? this.z <= f + 1 : this.z >= f - 1;
			this.vx = 200;
			if (want) {
				// Runs along the surface; climbs over steps
				this.z += (f - this.z) * Math.min(1, dt * 20);
				this.vz = 0;
			}
			else { this.vz = this.dir * 160; }
		}
		this.rot = Math.atan2(this.vz, this.vx);
		super.step(dt);
	}
}
enableEntityPool(Missile);

/** The charged shot: a crescent of plasma, sized by the charge. */
export class Burst extends PShot {
	override animSheet = sheetOf('burst');
	override pierce = true;
	override ghost = true;
	power = 1;
	override spawned(): void {
		super.spawned();
		this.playSeq([0, 1, 2, 3], 0.05);
		this.hw = 14 * this.power;
		this.hh = 10 * this.power;
		this.dmg = Math.round(8 + 22 * this.power);
		this.tile?.quad.setSize(48 * 0.59 * this.power, 32 * 0.59 * this.power);
		this.vx = 380;
	}
	override onHit(foe: Foe): void {
		// Strong enough enemies stop a weak burst
		if (this.power < 0.6 && foe.hp > this.dmg) { this.kill(); }
	}
}

// ---------------------------------------------------------------------------
// Satellites

/**
 * @classdesc
 * An option: follows the ship's trail and copies its fire.
 */
export class OptionPod extends Actor {
	override animSheet = sheetOf('option');
	override layer = LAYER.SHIP;
	override cull = false;
	index = 0;
	override spawned(): void {
		this.playSeq([0, 1, 2, 3], 0.08);
	}
	override step(dt: number): void {
		const ship = S.ship;
		if (!ship) { this.x += S.scrollSpeed * dt; return; }
		const p = ship.trail[Math.min((this.index + 1) * 10, ship.trail.length - 1)];
		if (!p) { return; }
		const k = Math.min(1, dt * 16);
		this.x += (S.camX + p.x - this.x) * k;
		this.z += (p.z - this.z) * k;
	}
}

/**
 * @classdesc
 * The Halo: an indestructible orb that docks at the front or the back of the ship,
 * blocks small bullets, burns what it touches and fires along with the ship. Launched
 * forward and recalled with the HALO button.
 */
export class Halo extends Actor {
	override animSheet = sheetOf('halo');
	override layer = LAYER.HALO;
	override cull = false;
	override light = { r: 1, g: 0.75, b: 0.25, radius: 80 };
	/** 'front', 'back', 'free' (flying out / holding position) or 'return'. */
	state: 'front' | 'back' | 'free' | 'return' = 'front';
	/** Position relative to the camera while free. */
	private lx = 0;
	/** Recently damaged foes, by id: time of the last hit. */
	readonly touched = new Map<number, number>();

	override spawned(): void {
		this.hw = this.hh = 8;
		this.playSeq([0, 1, 2, 3], 0.06);
	}

	get docked(): boolean {
		return this.state === 'front' || this.state === 'back';
	}

	toggle(): void {
		const ship = S.ship;
		if (!ship) { return; }
		if (this.docked) {
			this.state = 'free';
			this.lx = this.x - S.camX;
			S.sfx('launch');
		}
		else {
			this.state = 'return';
			S.sfx('recall');
		}
	}

	override step(dt: number): void {
		const ship = S.ship;
		if (this.state === 'front' || this.state === 'back') {
			if (!ship) { this.x += S.scrollSpeed * dt; return; }
			const tx = ship.x + (this.state === 'front' ? 17 : -15);
			this.x += (tx - this.x) * Math.min(1, dt * 30);
			this.z += (ship.z - this.z) * Math.min(1, dt * 30);
		}
		else if (this.state === 'free') {
			// Fly to the front third of the screen and hold there; drift with the ship's height
			const target = VIEW_X * 0.45;
			this.lx += clamp(target - this.lx, -260 * dt, 260 * dt);
			this.x = S.camX + this.lx;
			if (ship) { this.z += clamp(ship.z - this.z, -40 * dt, 40 * dt); }
		}
		else {
			if (!ship) { this.state = 'free'; this.lx = this.x - S.camX; return; }
			const dx = ship.x - this.x, dz = ship.z - this.z, d = Math.hypot(dx, dz);
			const v = 320 * dt;
			if (d < 14) {
				this.state = this.x < ship.x ? 'back' : 'front';
				S.sfx('dock');
			}
			else { this.x += (dx / d) * v + S.scrollSpeed * dt; this.z += (dz / d) * v; }
		}
		this.z = clamp(this.z, 4, TOP - 4);
	}
}

// ---------------------------------------------------------------------------

/** Charge glow in front of the ship. */
class ChargeFx extends Actor {
	override animSheet = sheetOf('charge');
	override layer = LAYER.FX;
	override cull = false;
	override spawned(): void {
		this.playSeq([0, 1, 2, 3], 0.05);
	}
}

/**
 * @classdesc
 * The Nova Lancer. Moves inside the scrolling view, fires the main weapon with FIRE
 * (hold for auto fire), charges the Nova Burst while BEAM is held, and launches or
 * recalls the Halo with HALO.
 */
export class Ship extends Actor {
	override animSheet = sheetOf('ship');
	override layer = LAYER.SHIP;
	override cull = false;
	override light = { r: 0.55, g: 0.65, b: 0.95, radius: 90 };
	/** Position relative to the camera. */
	lx = -90;
	/** Trail for the options, relative to the camera, newest first. */
	readonly trail: { x: number; z: number }[] = [];
	/** Seconds of invulnerability left. */
	shield = 0;
	private fireCd = 0;
	private missileCd = 0;
	private flip = 0;
	private chargeFx: ChargeFx | null = null;
	/** Shooting alternates between two muzzle heights. */
	private muzzle = 0;

	override spawned(): void {
		this.hw = 3;
		this.hh = 2.5;
		this.shield = 3;
		this.trail.length = 0;
		this.playSeq([0, 1], 0.05);
	}

	/** Set when the stage is cleared: the ship flies off to the right. */
	leaving = 0;

	override step(dt: number): void {
		if (this.leaving > 0) {
			this.leaving += dt;
			this.lx += this.leaving * 320 * dt;
			this.x = S.camX + this.lx;
			this.z += (80 - this.z) * dt;
			this.visible(true);
			// Keep the trail going, so the options follow the ship out
			this.trail.unshift({ x: this.lx, z: this.z });
			if (this.trail.length > 60) { this.trail.pop(); }
			return;
		}
		const inp = S.ctrl;
		const speed = 82 + S.speedLv * 22;
		let dx = inp.x, dz = inp.y;
		if (dx && dz) { dx *= 0.7071; dz *= 0.7071; }
		const blocked = this.shield > 0 || S.god;
		const ox = this.lx, oz = this.z;
		this.lx = clamp(this.lx + dx * speed * dt, -VIEW_X + 12, VIEW_X - 14);
		this.x = S.camX + this.lx;
		this.z = clamp(this.z + dz * speed * dt, 6, TOP - 6);
		// While invulnerable the terrain cannot kill the ship, so it blocks it instead:
		// slide along walls, and get pushed out if the scroll carries a wall into it
		if (blocked && this.hitsTerrain()) { this.unstick(ox, oz); }

		// Bank animation
		const bank = dz > 0 ? 2 : dz < 0 ? 4 : 0;
		this.flip = (this.flip + dt * 20) % 2;
		const frame = bank + (this.flip < 1 ? 0 : 1);
		if (this.currentAnim && this.currentAnim.tile !== frame) { this.playSeq([frame]); }

		const head = this.trail[0];
		if (!head || Math.abs(head.x - this.lx) + Math.abs(head.z - this.z) > 1.2) {
			this.trail.unshift({ x: this.lx, z: this.z });
			if (this.trail.length > 60) { this.trail.pop(); }
		}

		// Shooting
		this.fireCd -= dt;
		this.missileCd -= dt;
		// Charging the beam holds the guns: the Burst is a choice, not a free extra
		if (inp.fire && !inp.beam && this.fireCd <= 0) { this.shoot(); }
		if (inp.fire && S.missileLv > 0 && this.missileCd <= 0) { this.shootMissiles(); }

		// Charging
		if (inp.beam) {
			S.charge = Math.min(1, S.charge + dt / 1.2);
			if (S.charge > 0.25) {
				this.chargeFx ??= S.diorama.world.spawnEntity(ChargeFx, this.x, 0, { z: this.z });
				this.chargeFx.x = this.x + 18;
				this.chargeFx.z = this.z;
				const s = 0.4 + S.charge * 0.8;
				this.chargeFx.tile?.quad.setSize(20 * 0.59 * s, 20 * 0.59 * s);
				if (S.charge >= 1 && Math.random() < dt * 20) { this.chargeFx.visible(Math.random() > 0.3); }
			}
		}
		else if (S.charge > 0) {
			if (S.charge > 0.3) {
				S.diorama.world.spawnEntity(Burst, this.x + 20, 0, { z: this.z, power: 0.45 + S.charge * 0.75 });
				S.sfx(S.charge >= 1 ? 'burst' : 'burstS');
				S.shake(S.charge >= 1 ? 0.15 : 0.05, 0.004);
				this.lx -= 4; // recoil
			}
			S.charge = 0;
			this.chargeFx?.kill();
			this.chargeFx = null;
		}

		if (inp.haloPressed && S.halo) { S.halo.toggle(); }

		// Blink while invulnerable
		if (this.shield > 0) {
			this.shield -= dt;
			this.visible(Math.sin(this.age * 40) > -0.3 || this.shield <= 0);
		}
		// Terrain kills; so does skimming the lava
		else if (this.hitsTerrain() || (S.lavaAt(this.x) && this.z < S.floorAt(this.x) + 12)) { this.die(); }
	}

	/** Moves the ship out of the terrain: undo one axis of the move, then push. */
	private unstick(ox: number, oz: number): void {
		const nz = this.z;
		// Keep the horizontal move, undo the vertical one
		this.z = oz;
		if (!this.hitsTerrain()) { return; }
		// Keep the vertical move, undo the horizontal one
		this.z = nz; this.lx = ox; this.x = S.camX + this.lx;
		if (!this.hitsTerrain()) { return; }
		this.z = oz;
		if (!this.hitsTerrain()) { return; }
		// Still inside (the scroll brought the wall): find the nearest free height, else
		// push the ship back to the left
		for (let d = 2; d <= 60; d += 2) {
			for (const dz of [d, -d]) {
				const z = oz + dz;
				if (z < 6 || z > TOP - 6) { continue; }
				this.z = z;
				if (!this.hitsTerrain()) { return; }
			}
		}
		this.z = oz;
		for (let d = 2; d <= 80 && this.hitsTerrain(); d += 2) { this.lx = ox - d; this.x = S.camX + this.lx; }
	}

	/** Tests the ship's hit box against the terrain. */
	private hitsTerrain(): boolean {
		return this.inTerrain(5, 0) || this.inTerrain(-5, 0) || this.inTerrain(0, 3) || this.inTerrain(0, -3);
	}

	private bolt(x: number, z: number, angle: number, speed: number, frame: number, dmg = 1): void {
		S.diorama.world.spawnEntity(Bolt, x, 0, { z, vx: Math.cos(angle) * speed, vz: Math.sin(angle) * speed, frame, dmg });
	}

	private shoot(): void {
		const lv = S.weaponLv, w = S.weapon;
		const x = this.x + 12, z = this.z;
		const world = S.diorama.world;
		const halo = S.halo && S.halo.docked ? S.halo : null;
		this.muzzle ^= 1;
		if (lv === 0) {
			this.bolt(x, z + (this.muzzle ? 1.5 : -1.5), 0, 460, 0);
			this.fireCd = 0.09;
			S.sfx('pea');
		}
		else if (w === WEAPON.VULCAN) {
			const angles = lv === 1 ? [0, 0.13, -0.13] : [0, 0.11, -0.11, 0.24, -0.24];
			for (const a of angles) { this.bolt(x, z, a, 440, 1); }
			if (lv === 3) { this.bolt(this.x - 10, z, Math.PI - 0.12, 400, 1); this.bolt(this.x - 10, z, Math.PI + 0.12, 400, 1); }
			this.fireCd = 0.1;
			S.sfx('vulcan');
		}
		else if (w === WEAPON.LANCE) {
			const wide = lv === 3 ? 1.6 : 1;
			const dmg = lv === 1 ? 2 : 3;
			world.spawnEntity(Lance, x + 10, 0, { z, vx: 560, vz: 0, dmg, wide });
			if (lv >= 2) {
				world.spawnEntity(Lance, x + 4, 0, { z: z + 5, vx: 560, vz: 0, dmg: dmg - 1, wide: 0.7 });
				world.spawnEntity(Lance, x + 4, 0, { z: z - 5, vx: 560, vz: 0, dmg: dmg - 1, wide: 0.7 });
			}
			this.fireCd = lv === 3 ? 0.18 : 0.15;
			S.sfx('lance');
		}
		else {
			const grow = 0.6 + lv * 0.25;
			world.spawnEntity(Ripple, x + 4, 0, { z, vx: 300, vz: 0, dmg: 3, grow });
			if (lv === 3) {
				world.spawnEntity(Ripple, x, 0, { z, vx: 290, vz: 50, dmg: 1, grow: 0.5 });
				world.spawnEntity(Ripple, x, 0, { z, vx: 290, vz: -50, dmg: 1, grow: 0.5 });
			}
			this.fireCd = 0.2 - lv * 0.02;
			S.sfx('ripple');
		}

		// Options copy a lighter version of the weapon
		for (const o of S.options) {
			if (lv === 0 || w === WEAPON.VULCAN) { this.bolt(o.x + 6, o.z, 0, 460, 2); if (lv >= 2) { this.bolt(o.x + 6, o.z, (this.muzzle ? 0.15 : -0.15), 440, 2); } }
			else if (w === WEAPON.LANCE) { world.spawnEntity(Lance, o.x + 12, 0, { z: o.z, vx: 560, vz: 0, dmg: 2, wide: 0.7 }); }
			else { world.spawnEntity(Ripple, o.x + 4, 0, { z: o.z, vx: 300, vz: 0, dmg: 1, grow: 0.5 }); }
		}
		// The Halo adds shots of its own
		const h = S.halo;
		if (h) {
			const back = h.state === 'back';
			const dir = back ? Math.PI : 0;
			if (w === WEAPON.LANCE && lv > 0) {
				world.spawnEntity(Lance, h.x + (back ? -14 : 14), 0, { z: h.z, vx: back ? -560 : 560, vz: 0, dmg: 2, wide: 1 });
			}
			else if (w === WEAPON.RIPPLE && lv > 0) {
				world.spawnEntity(Ripple, h.x, 0, { z: h.z, vx: back ? -300 : 300, vz: 0, dmg: 2, grow: 0.9 });
			}
			else {
				const spread = halo ? [0.35, -0.35] : [0, 0.2, -0.2];
				for (const a of spread) { this.bolt(h.x, h.z, dir + a, 420, 3); }
			}
		}
	}

	private shootMissiles(): void {
		const world = S.diorama.world;
		if (S.missileLv === 1) {
			world.spawnEntity(Missile, this.x, 0, { z: this.z - 3, dir: -1, vx: 120, vz: -100 });
			world.spawnEntity(Missile, this.x, 0, { z: this.z + 3, dir: 1, vx: 120, vz: 100 });
			this.missileCd = 0.7;
		}
		else {
			for (const s of [1, -1]) { world.spawnEntity(Missile, this.x, 0, { z: this.z + s * 3, dir: 0, vx: 60, vz: s * 150 }); }
			this.missileCd = 0.55;
		}
		S.sfx('missile');
	}

	/** Called when something hits the ship. */
	die(): void {
		if (this._killed || this.shield > 0 || S.god) { return; }
		S.lastShipPos = { x: this.x, z: this.z };
		explode(this.x, this.z, 2, 4, 20);
		explode(this.x, this.z, 1, 1, 10);
		this.chargeFx?.kill();
		this.chargeFx = null;
		this.kill();
		S.shipLost();
	}
}
