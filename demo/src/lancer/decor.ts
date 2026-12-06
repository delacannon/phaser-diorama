import { Actor, CAM_ROW, clamp, EYE, PLAY_ROW, PX, S, sheetOf, TOP, TS, VIEW_X } from './core';

/** Distance of the camera from the play plane. */
const DIST = (CAM_ROW - PLAY_ROW) * TS;

/** Decor of a stage: what drifts behind the play plane and what passes in front of it. */
interface DecorDef {
	/** Background frames (see the decor sheet in assets.ts). */
	far: number[];
	/** Seconds between background pieces. */
	rate: number;
	/** Own drift speed (x) range and vertical drift. */
	vx: [number, number];
	vz: number;
	spin: number;
	/** Foreground silhouettes: [frame, hangs from the top]. */
	near: [number, boolean][];
	/** Seconds between foreground pieces. */
	nearRate: number;
	/** Tint of the foreground silhouettes. */
	nearTint: [number, number, number];
	/** Abandoned industry: strobing beacons, spark showers and falling debris. */
	industrial?: boolean;
	/** Volcanic: erupting volcanoes far away, smoke and geysers over the lava. */
	volcanic?: boolean;
	/** Snowfall, flakes per second: [normal, blizzard]; blizzard over the given tiles. */
	snow?: { rate: [number, number]; blizzard: [number, number][] };
	/** The hive: glowing motes drift up, goo drips from the ceiling. */
	bio?: boolean;
}

const DEFS: DecorDef[] = [
	{ far: [0, 1, 2, 0], rate: 0.9, vx: [-20, 10], vz: 4, spin: 0.6, near: [[11, false], [14, true], [17, false]], nearRate: 2.2, nearTint: [0.1, 0.12, 0.2], industrial: true },
	{ far: [3, 4, 3], rate: 0.7, vx: [-15, 5], vz: 8, spin: 0.2, near: [[16, false], [16, true], [12, false]], nearRate: 1.8, nearTint: [0.2, 0.04, 0.09], bio: true },
	{ far: [5, 5, 6], rate: 0.25, vx: [-30, 0], vz: 30, spin: 1.5, near: [[12, false], [12, true]], nearRate: 2.4, nearTint: [0.14, 0.04, 0.02], volcanic: true },
	{ far: [8, 8], rate: 0.3, vx: [-25, -5], vz: -18, spin: 1, near: [[15, false], [15, true]], nearRate: 2, nearTint: [0.06, 0.1, 0.2], snow: { rate: [45, 130], blizzard: [[54, 78], [92, 116], [126, 140]] } },
	{ far: [9, 10, 9], rate: 1.1, vx: [60, 140], vz: 0, spin: 0, near: [[17, false], [14, true], [11, false]], nearRate: 1.8, nearTint: [0.12, 0.03, 0.05], industrial: true }
];

/**
 * @classdesc
 * A piece of scenery that is not part of the level: it floats at some depth behind the
 * play plane (or in front of it) and drifts on its own. The perspective of the camera
 * gives every depth its own scroll speed - a parallax layer per depth.
 */
export class Decor extends Actor {
	override animSheet = sheetOf('decor');
	override cull = false;
	frame = 0;
	spin = 0;
	size2 = 1;
	/** Falls with this gravity. */
	grav = 0;
	/** Removed after this many seconds (0 = when it leaves the view). */
	life = 0;
	/** A beacon: strobes in a double flash. */
	strobe = false;
	/** Grows by this factor per second (smoke), up to `maxSize`. */
	grow = 0;
	maxSize = 1;
	/** Frames to step through over the lifetime (smoke dissolving). */
	fade: number[] | null = null;
	/** Dies when it reaches the floor of the play plane (slime drops). */
	splat = false;
	override spawned(): void {
		this.playSeq([this.frame]);
		this.tile?.quad.setSize(40 * PX * this.size2, 40 * PX * this.size2);
	}
	override step(dt: number): void {
		this.vz -= this.grav * dt;
		super.step(dt);
		if (this.grow && this.size2 < this.maxSize) {
			this.size2 = Math.min(this.maxSize, this.size2 * (1 + this.grow * dt));
			this.tile?.quad.setSize(40 * PX * this.size2, 40 * PX * this.size2);
		}
		if (this.fade && this.life) {
			const f = this.fade[Math.min(this.fade.length - 1, Math.floor(this.age / this.life * this.fade.length))];
			if (this.currentAnim?.tile !== f) { this.playSeq([f]); }
		}
		this.rot += this.spin * dt;
		if (this.strobe) {
			// Flash - flash - darkness
			const t = (this.age + this.spin * 10) % 1.4;
			const on = t < 0.06 || (t > 0.14 && t < 0.2);
			const want = on ? 19 : 18;
			if (this.currentAnim?.tile !== want) { this.playSeq([want]); }
		}
		const half = VIEW_X * (DIST - this.layer) / DIST;
		if (this.x < S.camX - half - 60 || this.x > S.camX + half + 400 || (this.life && this.age > this.life) || this.z < -150 ||
			(this.splat && this.z < S.floorAt(this.x))) { this.kill(); }
	}
}

/**
 * @classdesc
 * A slimy vine hanging from the ceiling of the hive, just behind the flight plane. No
 * collision: pure decoration. It drops out of the ceiling as it scrolls into view,
 * springs, sways, and now and then lets a drop of slime fall from its tip.
 */
export class Vine extends Actor {
	override animSheet = sheetOf('vine');
	override cull = false;
	override layer = -8;
	frame = 0;
	/** Length of the vine in world units (from its sprite frame). */
	len = 0;
	/** Anchor: where it hangs from the ceiling. */
	ax = 0;
	az = 0;
	/** How far it has dropped out of the ceiling, 0..1, and its speed (spring). */
	drop = 0;
	dropV = 0;
	phase = 0;
	dripClock = 0;
	/** Retracts into the ceiling when the ship comes close. */
	shy = false;
	override spawned(): void {
		this.playSeq([this.frame]);
		this.shy = this.frame < 4 && Math.random() < 0.4;
		this.ax = this.x;
		this.az = this.z;
		this.len = (this.frame < 4 ? [40, 56, 72, 88][this.frame] : this.frame === 4 ? 30 : 46) * PX;
		this.drop = 0;
		this.dropV = 0;
		this.phase = Math.random() * 7;
		this.dripClock = 1 + Math.random() * 4;
		this.place();
	}
	/** Puts the sprite so its top edge hangs from the anchor, rotated around it. */
	private place(): void {
		const h = 96 * PX;
		// Hidden part above the anchor until the vine has dropped out
		const top = this.az + (1 - this.drop) * (this.len + 4);
		this.rot = Math.sin(this.age * 1.3 + this.phase) * 0.07 + Math.sin(this.age * 0.5 + this.phase * 2) * 0.04;
		this.x = this.ax + Math.sin(this.rot) * h / 2;
		this.z = top - Math.cos(this.rot) * h / 2;
	}
	override step(dt: number): void {
		// Drop out of the ceiling once it scrolls into view, with a springy bounce
		if (this.ax < S.camX + VIEW_X + 10) {
			// Shy vines snap back into the ceiling while the ship is close, then creep out again
			const ship = S.ship;
			const near = this.shy && !!ship && Math.abs(ship.x - this.ax) < 34 && ship.z < this.az && ship.z > this.az - this.len - 30;
			const target = near ? 0 : 1;
			this.dropV += ((target - this.drop) * (near ? 260 : 60) - this.dropV * (near ? 16 : 7)) * dt;
			this.drop = clamp(this.drop + this.dropV * dt, -0.05, 1.15);
		}
		this.place();
		// The ceiling can move (breathing walls): stay attached to it
		const ceil = S.ceilAt(this.ax);
		if (ceil < TOP + 40) { this.az += (ceil - this.az) * Math.min(1, dt * 8); }
		this.dripClock -= dt;
		if (this.dripClock <= 0 && this.drop > 0.9) {
			this.dripClock = 2 + Math.random() * 5;
			const tipX = this.ax + Math.sin(this.rot) * this.len, tipZ = this.az - Math.cos(this.rot) * this.len;
			spawnDecor(tipX, tipZ, -this.layer, { frame: 26, vz: -5, grav: 140, size2: 0.35 + Math.random() * 0.2, life: 4, splat: true });
		}
		if (this.ax < S.camX - VIEW_X - 40 || this.ax > S.camX + VIEW_X + 700) { this.kill(); }
	}
}

/**
 * @classdesc
 * A vine that leaves the ceiling in a curve and grows back into it. Drops out of the
 * ceiling like the hanging vines, then breathes gently.
 */
export class VineLoop extends Actor {
	override animSheet = sheetOf('vineLoop');
	override cull = false;
	override layer = -9;
	frame = 0;
	ax = 0;
	az = 0;
	drop = 0;
	dropV = 0;
	phase = 0;
	override spawned(): void {
		this.playSeq([this.frame]);
		this.ax = this.x;
		this.az = this.z;
		this.drop = this.dropV = 0;
		this.phase = Math.random() * 7;
		this.place();
	}
	private place(): void {
		const h = 40 * PX;
		this.rot = Math.sin(this.age * 0.9 + this.phase) * 0.025;
		this.x = this.ax;
		this.z = this.az + (1 - this.drop) * h - h / 2 + Math.sin(this.age * 1.7 + this.phase) * 0.6;
	}
	override step(dt: number): void {
		if (this.ax < S.camX + VIEW_X + 20) {
			this.dropV += ((1 - this.drop) * 45 - this.dropV * 6) * dt;
			this.drop += this.dropV * dt;
		}
		const ceil = S.ceilAt(this.ax);
		if (ceil < TOP + 40) { this.az += (ceil - this.az) * Math.min(1, dt * 8); }
		this.place();
		if (this.ax < S.camX - VIEW_X - 60 || this.ax > S.camX + VIEW_X + 700) { this.kill(); }
	}
}

/**
 * @classdesc
 * A piece of a distant skyline: a wide strip of silhouettes standing on the horizon,
 * far behind the scenery rows, so the gap between the sky and the city fills with depth.
 */
export class Skyline extends Actor {
	override animSheet = sheetOf('skyline');
	override cull = false;
	frame = 0;
	size2 = 3;
	override spawned(): void {
		this.playSeq([this.frame]);
		this.tile?.quad.setSize(160 * PX * this.size2, 80 * PX * this.size2);
	}
	override step(): void {
		const half = VIEW_X * (DIST - this.layer) / DIST;
		if (this.x < S.camX - half - 160 * PX * this.size2) { this.kill(); }
	}
}

/** Right edges of the skyline layers so far, per layer. */
const skyEdge = [0, 0];

/** Two layers of skyline, ahead of the camera. */
function updateSkyline(stage: number): void {
	const layers = [{ depth: 480, size: 3, k: 0.75 }, { depth: 630, size: 4, k: 0.5 }];
	layers.forEach((l, i) => {
		const half = VIEW_X * widthAt(l.depth), w = 160 * PX * l.size;
		if (skyEdge[i] < S.camX - half - w || skyEdge[i] > S.camX + half + 3 * w) { skyEdge[i] = S.camX - half - w / 2; }
		while (skyEdge[i] < S.camX + half + w) {
			const x = skyEdge[i] + w / 2;
			skyEdge[i] += w * 0.92;
			// It rises above the city rows in front, its foot hidden behind them
			const z = (i ? 150 : 110) - 80 * PX * l.size / 2 + 60;
			const piece = S.diorama.world.spawnEntity(Skyline, x, 0, { z, layer: -l.depth, frame: Math.floor(Math.random() * 4), size2: l.size });
			piece.flipX = Math.random() < 0.5;
			const red = stage === 4;
			piece.tint(l.k * (red ? 1.3 : 0.9), l.k * (red ? 0.6 : 0.95), l.k * (red ? 0.7 : 1.2));
		}
	});
}

/** Next map x checked for a vine; vines hang only under closed ceilings. */
let vineX = 0;

/** Hangs vines under the ceiling ahead of the camera. */
function updateVines(): void {
	const ahead = S.camX + VIEW_X + 80;
	if (vineX < S.camX - VIEW_X || vineX > ahead + 400) { vineX = S.camX - VIEW_X; }
	while (vineX < ahead) {
		const x = vineX;
		vineX += 9 + Math.random() * 22;
		const ceil = S.ceilAt(x), floor = S.floorAt(x);
		if (ceil > TOP + 20 || Math.random() < 0.25) { continue; }
		// Now and then a vine that curves out of the ceiling and back into it
		if (Math.random() < 0.2 && ceil - floor > 60 && Math.abs(S.ceilAt(x + 20) - ceil) < 6 && Math.abs(S.ceilAt(x - 20) - ceil) < 6) {
			const loop = S.diorama.world.spawnEntity(VineLoop, x, 0, { z: ceil, frame: Math.floor(Math.random() * 3) });
			loop.flipX = Math.random() < 0.5;
			vineX += 30;
			continue;
		}
		// Never longer than ~45% of the gap: the ship still reads its way through
		const room = (ceil - floor) * 0.45 / PX;
		const fits = [40, 56, 72, 88].filter(l => l <= room);
		const strand = Math.random() < 0.3 || !fits.length;
		const frame = strand ? (room > 46 && Math.random() < 0.5 ? 5 : 4) : Math.floor(Math.random() * fits.length);
		if (strand && room < 30) { continue; }
		const v = S.diorama.world.spawnEntity(Vine, x, 0, { z: ceil, frame });
		v.flipX = Math.random() < 0.5;
		const k = 0.7 + Math.random() * 0.35;
		v.tint(k, k, k);
	}
}

let clock = 0, nearClock = 0, beaconClock = 0, sparkClock = 0, debrisClock = 0, volcClock = 0, smokeClock = 0;

/**
 * Nothing drifts closer than this behind the flight plane: the space the ship flies
 * through stays clean, and the background reads as background.
 */
const MIN_DEPTH = 220;

/** Darkens a piece by its depth, so distance reads at a glance. */
function shadeByDepth(d: Decor, depth: number): void {
	const k = Math.max(0.35, 0.95 - (depth - MIN_DEPTH) * 0.0013);
	d.tint(k, k, k * 1.05);
}

/** Width factor of the view at a depth behind (+) or in front of (-) the play plane. */
const widthAt = (depth: number): number => (DIST + depth) / DIST;

function spawnDecor(x: number, z: number, depth: number, s: Record<string, unknown>): Decor {
	return S.diorama.world.spawnEntity(Decor, x, 0, { z, layer: -depth, vx: 0, vz: 0, spin: 0, size2: 1, grav: 0, life: 0, strobe: false, grow: 0, maxSize: 1, fade: null, splat: false, ...s });
}

/** Spawns decor ahead of the camera. Called every frame by the scene. */
export function updateDecor(stage: number, dt: number, scroll: number): void {
	const def = DEFS[stage];
	// Speed: streaks of light and dust rush past, at several depths, more and faster the
	// faster the scroll; in front of the play plane only along the top and bottom edges,
	// so the flight lane stays clear
	if (scroll > 0) {
		const fast = scroll > 90 ? 2.2 : 1;
		streakAcc += dt * (6 + scroll * 0.12) * fast;
		while (streakAcc >= 1) {
			streakAcc--;
			const front = Math.random() < 0.35;
			const depth = front ? -(60 + Math.random() * 120) : MIN_DEPTH + Math.random() * 300, k = widthAt(depth);
			const z = front ? (Math.random() < 0.5 ? 6 + Math.random() * 18 : TOP - 6 - Math.random() * 18) : EYE + (Math.random() - 0.5) * 160 * k;
			const v = -(160 + scroll * 4) * (front ? 1.8 : 0.8) * (0.7 + Math.random() * 0.6);
			const d = spawnDecor(S.camX + VIEW_X * k + 40, z, depth, { frame: Math.random() < 0.6 ? 13 : 20, vx: v, size2: (front ? 1.4 : 0.7) + Math.random() * (front ? 1.2 : 0.8) });
			const c = front ? 0.35 : 0.55 + Math.random() * 0.3;
			d.tint(c * 0.8, c, c * 1.15);
		}
	}

	// Far layers: 80 to 560 units behind the play plane
	clock -= dt;
	if (clock <= 0) {
		clock = def.rate * (0.6 + Math.random() * 0.8);
		// Giant pieces only far away; everything stays well behind the flight plane
		const giant = Math.random() < 0.12;
		const depth = giant ? 450 + Math.random() * 120 : MIN_DEPTH + Math.random() * 340, k = widthAt(depth);
		const piece = spawnDecor(S.camX + VIEW_X * k + 30, EYE + (Math.random() - 0.5) * 150 * k, depth, {
			frame: def.far[Math.floor(Math.random() * def.far.length)],
			vx: def.vx[0] + Math.random() * (def.vx[1] - def.vx[0]), vz: (Math.random() - 0.5) * def.vz + (def.vz < 0 ? def.vz : 0),
			spin: (Math.random() - 0.5) * def.spin, size2: (0.6 + Math.random() * 1.1) * (giant ? 2.6 : 1)
		});
		shadeByDepth(piece, depth);
	}

	// Foreground silhouettes, 110-200 units in front of the play plane, at the bottom or
	// hanging from the top edge of the view; they rush past with the scroll
	nearClock -= dt;
	if (nearClock <= 0 && scroll > 0) {
		nearClock = def.nearRate * (0.6 + Math.random() * 0.8);
		const [frame, top] = def.near[Math.floor(Math.random() * def.near.length)];
		const near = 110 + Math.random() * 90, k = widthAt(-near);
		const size = 0.9 + Math.random() * 0.5;
		const half = 40 * PX * size / 2;
		const z = top ? EYE + 80 * k - half + 8 : EYE - 80 * k + half - 10;
		const d = spawnDecor(S.camX + VIEW_X * k + 40, z, -near, { frame, size2: size, rot: top && frame !== 14 ? Math.PI : 0 });
		d.flipX = Math.random() < 0.5;
		d.tint(...def.nearTint);
	}

	if (def.volcanic) { updateVolcanic(dt); }
	if (def.snow) { updateSnow(def.snow, dt); }
	if (def.bio) { updateBio(dt); updateVines(); }
	if (def.industrial) { updateSkyline(stage); }
	if (!def.industrial) { return; }

	// Strobing beacons on the dead structures in the distance
	beaconClock -= dt;
	if (beaconClock <= 0) {
		beaconClock = 0.7 + Math.random() * 1.1;
		const depth = MIN_DEPTH + Math.random() * 340, k = widthAt(depth);
		spawnDecor(S.camX + VIEW_X * k + 20, 30 + Math.random() * 130 * k, depth, { frame: 18, strobe: true, spin: Math.random(), size2: 0.8 + Math.random() * 0.5 });
	}
	// Showers of sparks from broken power lines
	sparkClock -= dt;
	if (sparkClock <= 0) {
		sparkClock = 0.9 + Math.random() * 1.6;
		const depth = MIN_DEPTH + Math.random() * 250, k = widthAt(depth);
		const x = S.camX + (Math.random() * 1.6 - 0.4) * VIEW_X * k, z = 70 + Math.random() * 80 * k;
		const hot = Math.random() < 0.5;
		for (let i = 0; i < 10; i++) {
			const sp = spawnDecor(x, z, depth, {
				frame: 20, vx: (Math.random() - 0.5) * 70, vz: 10 + Math.random() * 50, grav: 150, life: 0.7 + Math.random() * 0.8, size2: 0.25 + Math.random() * 0.2
			});
			sp.tint(1, hot ? 0.75 : 0.95, hot ? 0.35 : 0.8);
		}
		// The arc flashes the scenery around it
		S.addLight(x, z, 0xffd090, 60 + depth * 0.2, 0.08);
	}
	// Plates and girders tearing loose and falling
	debrisClock -= dt;
	if (debrisClock <= 0) {
		debrisClock = 1 + Math.random() * 1.6;
		const depth = MIN_DEPTH + Math.random() * 340, k = widthAt(depth);
		const plate = spawnDecor(S.camX + (Math.random() * 1.4 - 0.2) * VIEW_X * k, TOP + 30 + 40 * k, depth, {
			frame: Math.random() < 0.6 ? 21 : 2, vx: (Math.random() - 0.5) * 20, vz: -10, grav: 45, spin: (Math.random() - 0.5) * 3, size2: 0.6 + Math.random() * 1.2
		});
		shadeByDepth(plate, depth);
	}
}

// ---------------------------------------------------------------------------
// Volcanic atmosphere

/**
 * @classdesc
 * A volcano far behind the play plane. It stands on the horizon, smokes all the time
 * and erupts now and then, hurling glowing lava bombs into the sky.
 */
export class BgVolcano extends Actor {
	override animSheet = sheetOf('volcbg');
	override cull = false;
	depth = 500;
	private puff = 0;
	private erupt = 1;
	override spawned(): void {
		this.playSeq([0, 1], 0.4);
		this.puff = 0;
		this.erupt = 1 + Math.random() * 2;
		this.tint(0.75, 0.6, 0.55);
	}
	override step(dt: number): void {
		const k = widthAt(this.depth);
		if (this.x < S.camX - VIEW_X * k - 100) { this.kill(); return; }
		const cx = this.x, cz = this.z + 64 * PX / 2 - 4;
		// A steady column of smoke
		this.puff -= dt;
		if (this.puff <= 0) {
			this.puff = 0.12;
			const sm = spawnDecor(cx + (Math.random() - 0.5) * 6, cz + 4, this.depth + 2, {
				frame: 22, vx: 10 + Math.random() * 8, vz: 16 + Math.random() * 8, grow: 0.35, size2: 0.22, maxSize: 0.6,
				life: 4.5, fade: SMOKE, spin: (Math.random() - 0.5) * 0.5
			});
			sm.tint(0.65, 0.52, 0.48);
		}
		// Eruptions
		this.erupt -= dt;
		if (this.erupt <= 0) {
			this.erupt = 2.5 + Math.random() * 3;
			S.addLight(cx, cz, 0xff7020, 160, 0.4);
			// A fountain of small glowing bombs and sparks, and a burst of hot smoke
			for (let i = 0; i < 18; i++) {
				const spark = i % 3 !== 0;
				spawnDecor(cx + (Math.random() - 0.5) * 4, cz + 2, this.depth - 2, {
					frame: spark ? 20 : 23, vx: (Math.random() - 0.5) * 60, vz: 50 + Math.random() * 60, grav: 60,
					life: 2 + Math.random() * 1.5, size2: spark ? 0.15 + Math.random() * 0.1 : 0.14 + Math.random() * 0.1
				}).tint(1, spark ? 0.6 : 0.8, spark ? 0.2 : 0.6);
			}
			for (let i = 0; i < 5; i++) {
				spawnDecor(cx + (Math.random() - 0.5) * 8, cz + 6, this.depth + 1, {
					frame: 22, vx: (Math.random() - 0.5) * 16, vz: 20 + Math.random() * 14, grow: 0.5, size2: 0.25, maxSize: 0.7, life: 3.5, fade: SMOKE
				}).tint(0.95, 0.55, 0.4);
			}
		}
	}
}

/** Smoke dissolving: dense, medium, thin. */
const SMOKE = [22, 27, 28];

function updateVolcanic(dt: number): void {
	const world = S.diorama.world;
	// Volcanoes on the horizon, one after another
	volcClock -= dt;
	if (volcClock <= 0) {
		volcClock = 7 + Math.random() * 6;
		const depth = 470 + Math.random() * 90, k = widthAt(depth);
		world.spawnEntity(BgVolcano, S.camX + VIEW_X * k + 80, 0, { z: 64 * PX / 2 - 6 + Math.random() * 10, layer: -depth, depth });
	}
	// Smoke and geysers rise from the lava seas
	smokeClock -= dt;
	if (smokeClock <= 0) {
		smokeClock = 0.25;
		const depth = MIN_DEPTH + Math.random() * 200, k = widthAt(depth);
		const x = S.camX + (Math.random() * 2 - 0.6) * VIEW_X * k;
		if (S.lavaAt(x) || Math.random() < 0.3) {
			spawnDecor(x, 4, depth, { frame: 22, vx: 6, vz: 10 + Math.random() * 8, grow: 0.3, size2: 0.2, maxSize: 0.5, life: 4, fade: SMOKE }).tint(0.8, 0.5, 0.42);
			if (Math.random() < 0.15) {
				// A small lava geyser
				for (let i = 0; i < 10; i++) {
					spawnDecor(x, 6, depth, { frame: 20, vx: (Math.random() - 0.5) * 24, vz: 40 + Math.random() * 40, grav: 90, life: 1.6, size2: 0.12 + Math.random() * 0.08 }).tint(1, 0.55, 0.15);
				}
				S.addLight(x, 10, 0xff6010, 90, 0.25);
			}
		}
	}
}

// ---------------------------------------------------------------------------
// Snow and the hive

let snowAcc = 0, bioAcc = 0, streakAcc = 0;

/** Snowfall in layers, from far behind to right in front of the camera, driven by gusts. */
function updateSnow(snow: NonNullable<DecorDef['snow']>, dt: number): void {
	const tile = S.camX / TS;
	const heavy = snow.blizzard.some(([a, b]) => tile >= a && tile < b);
	snowClock += dt;
	// Gusts: the wind swells and drops
	const gust = 1 + Math.sin(snowClock * 0.9) * 0.45 + Math.sin(snowClock * 2.3) * 0.2;
	const wind = (heavy ? 150 : 60) * gust;
	snowAcc += dt * snow.rate[heavy ? 1 : 0] * (0.7 + gust * 0.3);
	while (snowAcc >= 1) {
		snowAcc--;
		// A third in front of the play plane, the rest behind it
		const front = Math.random() < 0.33;
		const depth = front ? -40 - Math.random() * 160 : 20 + Math.random() * 520;
		const k = widthAt(depth);
		// Enter from the top or, in strong wind, from the right edge
		const fromSide = Math.random() < (heavy ? 0.5 : 0.25);
		const x = fromSide ? S.camX + VIEW_X * k + 10 : S.camX + (Math.random() * 2.6 - 0.9) * VIEW_X * k;
		const z = fromSide ? EYE + (Math.random() - 0.3) * 160 * k : EYE + 80 * k + 4;
		const speed = 0.75 + Math.random() * 0.5;
		const flake = spawnDecor(x, z, depth, {
			frame: 24, vx: -wind * speed * (front ? 1.4 : 1), vz: (-28 - Math.random() * 24 - (heavy ? 30 : 0)) * speed,
			size2: front ? 0.24 + Math.random() * 0.1 : 0.13 + Math.random() * 0.07, life: 4, spin: 0
		});
		flake.tint(front ? 0.95 : 0.72, front ? 0.97 : 0.84, 1);
		// In a blizzard some flakes are streaks, blurred by the wind
		if (heavy && front && Math.random() < 0.35) {
			const streak = spawnDecor(x, z, depth, { frame: 13, vx: flake.vx, vz: flake.vz, size2: 0.35, life: 4 });
			streak.rot = Math.atan2(flake.vz, flake.vx) + Math.PI;
			streak.tint(0.8, 0.9, 1);
		}
	}
}
let snowClock = 0;

/** Glowing motes rising and goo dripping in the hive. */
function updateBio(dt: number): void {
	bioAcc += dt * 9;
	while (bioAcc >= 1) {
		bioAcc--;
		const depth = MIN_DEPTH * 0.5 + Math.random() * 400, k = widthAt(depth);
		const x = S.camX + (Math.random() * 2 - 0.8) * VIEW_X * k;
		if (Math.random() < 0.7) {
			spawnDecor(x, 10 + Math.random() * 40, depth, { frame: 25, vx: (Math.random() - 0.5) * 10, vz: 8 + Math.random() * 10, size2: 0.4 + Math.random() * 0.4, life: 7 });
		}
		else {
			spawnDecor(x, EYE + 70 * k, depth, { frame: 26, vz: -10, grav: 90, size2: 0.4 + Math.random() * 0.3, life: 3 });
		}
	}
}
