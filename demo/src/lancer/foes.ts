import { enableEntityPool, type EntitySettings } from 'phaser-diorama';
import { Actor, explode, LAYER, S, sheetOf } from './core';

/**
 * @classdesc
 * Base of every enemy and boss part. The scene keeps all living foes in `S.foes` and
 * tests the player's shots, the Halo and the ship against them.
 */
export class Foe extends Actor {
	/** Health points. */
	hp = 1;
	/** Points for destroying it (multiplied by the chain multiplier). */
	score = 100;
	/** Shots bounce off armour: no damage. */
	armored = false;
	/** Touching it kills the ship. */
	deadly = true;
	/**
	 * Share of the hit box that kills the ship on contact. Shots hit the whole box, but
	 * the body only counts near its core, so grazing a sprite's fins or glow is safe.
	 * Boss parts, walls and beams use their whole box.
	 */
	contact = 0.6;
	/** Size of the explosion: 0 small, 1 medium, 2 large, 3 boss. */
	boomSize = 0;
	/** Spark color row of the explosion. */
	sparkColor = 0;
	/** An item kind to drop when destroyed, or -1. */
	drop = -1;
	/** Part of a formation: the formation drops an item when all members are shot. */
	group: Formation | null = null;
	/** Normal tint, restored after the hit flash. */
	baseTint: [number, number, number] = [1, 1, 1];
	/** Time left of the hit flash. */
	private flash = 0;
	/** True for parts of a boss. */
	boss = false;
	/** Flying foes slide along the terrain instead of passing through it. */
	avoidTerrain = true;
	/** Player shots collide with it (false for beams and other hazards). */
	shootable = true;
	/** Set once destroyed by the player. */
	private destroyed = false;

	private scaled = false;

	override spawned(): void {
		this.scaled = false;
		this.destroyed = false;
		S.foes.push(this);
	}

	override afterStep(): void {
		if (!this.avoidTerrain || this.boss) { return; }
		const lo = S.floorAt(this.x) + this.hh + 2, hi = S.ceilAt(this.x) - this.hh - 2;
		if (lo < hi) {
			if (this.z < lo) { this.z = lo; if (this.vz < 0) { this.vz = 0; } }
			else if (this.z > hi) { this.z = hi; if (this.vz > 0) { this.vz = 0; } }
		}
	}

	override kill(): void {
		if (!this._killed && !this.destroyed && this.group) { this.group.memberEscaped(); }
		super.kill();
	}

	override update(): void {
		// The stronger the player, the tougher the enemies
		if (!this.scaled) {
			this.scaled = true;
			if (!this.boss && this.hp < 999) { this.hp = Math.ceil(this.hp * rank.hp); }
		}
		if (this.flash > 0 && (this.flash -= S.dt) <= 0) { this.tint(...this.baseTint); }
		super.update();
	}

	/** Takes damage. Returns false if the hit bounced off. */
	hit(dmg: number): boolean {
		if (this._killed) { return false; }
		if (this.armored || !this.onScreen(-4)) {
			S.sfx('ting');
			return false;
		}
		this.hp -= dmg;
		this.flash = 0.06;
		this.tint(1, 0.45, 0.3);
		if (this.hp <= 0) { this.destroy(); }
		else { S.sfx('hit'); }
		return true;
	}

	/** Destroyed by the player: explosion, score, drops. */
	destroy(): void {
		if (this._killed) { return; }
		this.destroyed = true;
		explode(this.x, this.z, Math.min(2, this.boomSize), this.sparkColor, 4 + this.boomSize * 4);
		S.sfx(this.boomSize >= 1 ? 'boom' : 'pop');
		S.foeDestroyed(this);
		if (this.drop >= 0) { S.spawnItem(this.x, this.z, this.drop); }
		if (this.group) { this.group.memberDown(this); }
		this.died();
		this.kill();
	}

	/** Hook called when destroyed by the player (not when culled). */
	died(): void {}

	/** Places a ground foe on the floor or the ceiling, tilted to the slope under it. */
	stickTo(ceil: boolean, off: number): void {
		if (ceil) {
			this.z = S.ceilAt(this.x) - off;
			this.rot = Math.PI;
			return;
		}
		const a = Math.atan2(S.floorAt(this.x + 6) - S.floorAt(this.x - 6), 12);
		this.rot = a;
		this.z = S.floorAt(this.x) + off * Math.cos(a);
	}

	/** Fires a bullet from this foe towards the ship. */
	aim(speed: number, kind = 0, spread = 0, dz = 0, dx = 0): void {
		const a = S.angleToShip(this.x + dx, this.z + dz) + spread;
		fire(this.x + dx, this.z + dz, a, speed, kind);
	}
}

/**
 * @classdesc
 * A group of foes. When every member was shot down (none escaped), an item drops at
 * the last one and the chain bonus increases.
 */
export class Formation {
	private left: number;
	private escaped = false;
	constructor(count: number, readonly drop: number) {
		this.left = count;
	}
	memberDown(f: Foe): void {
		if (--this.left === 0 && !this.escaped) {
			// Only some formations leave a capsule: power-ups stay precious
			if (this.drop >= 0 && Math.random() < 0.5) { S.spawnItem(f.x, f.z, S.pickDrop(this.drop)); }
			S.formationBonus(f.x, f.z);
		}
	}
	memberEscaped(): void {
		this.escaped = true;
	}
}

// ---------------------------------------------------------------------------

/** Bullet kinds: frame offset on their sheet, hit box half size. */
const KINDS: { big: boolean; frame: number; r: number; rotate?: boolean }[] = [
	{ big: false, frame: 0, r: 2.2 },   // 0 red orb
	{ big: false, frame: 2, r: 2.2 },   // 1 blue orb
	{ big: false, frame: 4, r: 2.4 },   // 2 fireball
	{ big: false, frame: 6, r: 2, rotate: true }, // 3 crystal needle
	{ big: false, frame: 8, r: 2.2 },   // 4 spore
	{ big: false, frame: 10, r: 2.2 },  // 5 violet orb
	{ big: true, frame: 0, r: 4.5 },    // 6 big red
	{ big: true, frame: 2, r: 4.5 },    // 7 big violet
	{ big: true, frame: 4, r: 4.5 }     // 8 magma rock (falls)
];

/**
 * @classdesc
 * An enemy bullet. Pooled per size (small and big bullets use different sheets).
 */
export class Bullet extends Actor {
	override layer = LAYER.BULLET;
	override animSheet = sheetOf('bullet');
	override margin = 10;
	kind = 0;
	/** Downward acceleration (for lobbed rocks). */
	grav = 0;
	/** Dies in terrain. */
	solid = true;
	/** Can be blocked by the Halo. */
	blockable = true;

	override spawned(): void {
		const k = KINDS[this.kind];
		this.hw = this.hh = k.r;
		this.playSeq([k.frame, k.frame + 1], 0.08);
		this.rot = k.rotate ? Math.atan2(this.vz, this.vx) : 0;
		S.bullets.push(this);
	}

	override step(dt: number): void {
		this.vz -= this.grav * dt;
		super.step(dt);
		if (KINDS[this.kind].rotate) { this.rot = Math.atan2(this.vz, this.vx); }
		if (this.solid && this.age > 0.05 && this.inTerrain()) {
			explode(this.x, this.z, 0, this.kind === 2 || this.kind === 8 ? 0 : 4, 1);
			this.kill();
		}
	}
}
enableEntityPool(Bullet);

/** A big bullet. */
export class BigBullet extends Bullet {
	override animSheet = sheetOf('bigbullet');
}
enableEntityPool(BigBullet);

/**
 * The rank of the game. `speed` scales bullet speeds (stage and player power), `extra`
 * is the chance of an extra flanking bullet per shot, `big` the chance that an aimed
 * small bullet becomes a big one (which the Halo cannot block), `hp` scales enemy health.
 */
export const rank = { speed: 1, extra: 0, big: 0, hp: 1 };

/**
 * Fires an enemy bullet.
 *
 * @param angle - Radians, 0 = right, PI/2 = up.
 */
export function fire(x: number, z: number, angle: number, speed: number, kind = 0, extra?: EntitySettings, flank = true): Bullet {
	if ((kind === 0 || kind === 5) && Math.random() < rank.big) { kind = kind === 0 ? 6 : 7; }
	if (flank && Math.random() < rank.extra) {
		fire(x, z, angle + 0.14, speed * 0.92, kind, extra, false);
		fire(x, z, angle - 0.14, speed * 0.92, kind, extra, false);
	}
	const cls = KINDS[kind].big ? BigBullet : Bullet;
	const v = speed * rank.speed;
	return S.diorama.world.spawnEntity(cls, x, 0, { z, kind, vx: Math.cos(angle) * v, vz: Math.sin(angle) * v, grav: 0, solid: true, blockable: !KINDS[kind].big, ...extra });
}

/** Fires `n` bullets in a ring. */
export function ring(x: number, z: number, n: number, speed: number, kind = 0, offset = 0): void {
	for (let i = 0; i < n; i++) { fire(x, z, offset + (i / n) * Math.PI * 2, speed, kind); }
}

// ---------------------------------------------------------------------------

/**
 * @classdesc
 * A gold medal, left behind by cancelled bullets. It pops up, then homes in on the ship.
 */
export class Medal extends Actor {
	override layer = LAYER.ITEM;
	override animSheet = sheetOf('medal');
	override margin = 30;
	override spawned(): void {
		this.hw = this.hh = 5;
		this.vx = (Math.random() - 0.5) * 50;
		this.vz = 30 + Math.random() * 40;
		this.playSeq([0, 1, 2, 3], 0.06);
		S.medals.push(this);
	}
	override step(dt: number): void {
		const ship = S.ship;
		if (ship && this.age > 0.3) {
			const dx = ship.x - this.x, dz = ship.z - this.z, d = Math.max(1, Math.hypot(dx, dz));
			const sp = Math.min(520, 140 + this.age * 380);
			this.vx = (dx / d) * sp;
			this.vz = (dz / d) * sp;
		}
		else { this.vz -= 120 * dt; }
		super.step(dt);
		if (this.age > 5) { this.kill(); }
	}
}
enableEntityPool(Medal);

/** Item kinds, also the row on the item sheet. */
export const ITEM = { VULCAN: 0, LANCE: 1, RIPPLE: 2, MISSILE: 3, SPEED: 4, OPTION: 5, HALO: 6 } as const;
export const ITEM_NAMES = ['VULCAN', 'LANCE', 'RIPPLE', 'MISSILE', 'SPEED UP', 'OPTION', 'HALO'];

/**
 * @classdesc
 * A power-up capsule. Weapon capsules (V, L, R) cycle through the three weapons every
 * two seconds, so the player can wait for the one they want - risk against reward.
 */
export class Item extends Actor {
	override layer = LAYER.ITEM;
	override animSheet = sheetOf('item');
	override margin = 20;
	kind = 0;
	private cycle = 0;
	override spawned(): void {
		this.hw = this.hh = 9;
		this.vx = 22;
		this.vz = 20;
		this.cycle = 0;
		this.setKind(this.kind);
		S.items.push(this);
	}
	setKind(k: number): void {
		this.kind = k;
		this.playSeq([k * 2, k * 2 + 1], 0.15);
	}
	override step(dt: number): void {
		// Drifts with the scroll, slower, and bobs
		this.vx += (S.scrollSpeed * 0.55 - this.vx) * dt;
		this.vz = Math.sin(this.age * 2.5) * 14;
		super.step(dt);
		if (this.kind <= ITEM.RIPPLE) {
			this.cycle += dt;
			if (this.cycle > 2.2) {
				this.cycle = 0;
				this.setKind((this.kind + 1) % 3);
			}
		}
		this.z = Math.max(this.z, S.floorAt(this.x) + 10);
		this.z = Math.min(this.z, S.ceilAt(this.x) - 10);
	}
}
