import type { LevelData } from 'phaser-diorama';
import { STAIRS } from 'phaser-diorama';
import { createRng, PLAY_ROW, ROWS, S, TS } from './core';
import {
	Carrier, Dart, Eye, Flare, Gunship, Hatch, Icicle, Leech, Magmite, Mirror, Phoenix, Polyp, Prism, Shard, spawn,
	spawnGate, Spinner, Spore, Turret, Volcano,
	blockWall, CeilSpikes,
} from './enemies';
import { fire, Formation, ITEM } from './foes';
import { MidBoss } from './bosses';

/** One column of the play row. Heights in steps of 16 world units. */
export interface Col {
	floor: number;
	/** Ceiling height (absolute steps); ignored where `open`. */
	ceil: number;
	/** No ceiling: open to the sky. */
	open: boolean;
	/** Tile of the terrain (1 based, see the tileset layout in assets.ts). */
	ftile: number;
	/** Smooth slopes (ramps) instead of steps. */
	smooth: boolean;
	/** A crusher / breathing ceiling: amplitude in steps, 0 = none. */
	crush: number;
	/** Rising floor (lava pillar): amplitude in steps, 0 = none. Uses `phase`. */
	rise: number;
	/** Under the mothership: a low, lit ceiling over the scenery rows. */
	mship: boolean;
	/** Phase of the crusher, radians. */
	phase: number;
}

/** Arguments of the wave callback: the map x of the trigger tile, in pixels. */
type WaveFn = (x: number) => void;
export interface Wave { at: number; fn: () => void }

/** The description of one stage. */
export interface StageDef {
	/** Light level cap of the far scenery (d >= 5); default 8. */
	farLight?: number;
	name: string;
	title: string;
	tiles: string;
	sky: string;
	clear: [number, number, number];
	fog: [number, number, number];
	/** Base light color of the play row and the scenery. */
	tint: number;
	/** Light color of the animated tiles (lamps, lava, glow). */
	glow: number;
	/** Scroll speed, pixels per second, per tile column. */
	speed: (tile: number) => number;
	length: number;
	music: number;
	col: (x: number, r: () => number) => Col;
	/** Scenery behind the play row at depth d (1..6): floor height and tile. */
	/**
	 * Scenery behind the play row at depth d (1 = just behind it, BACK = the last row):
	 * floor height, tile, and whether the row is shaped with smooth ramps.
	 */
	scen: (x: number, d: number, c: Col, r: () => number) => { floor: number; tile: number; smooth?: boolean };
	waves: (w: (tile: number, fn: WaveFn) => void, cols: Col[]) => void;
	/** Seconds per frame of the animated tiles. */
	anim: number;
}

const C = (floor: number, ceil: number, open: boolean, ftile = 1, smooth = false): Col =>
	({ floor, ceil, open, ftile, smooth, crush: 0, phase: 0, rise: 0, mship: false });

const TOPSTEPS = 10;

/** Depth of the back row of the scenery. */
const BACK = PLAY_ROW;

/** Smooth 1D noise along x, 0..1: rolling silhouettes for the background layers. */
function ridge(x: number, seed: number, scale: number): number {
	const h = (i: number): number => {
		let n = Math.imul(i + seed * 7919, 374761393);
		n = Math.imul(n ^ (n >>> 13), 1274126177);
		return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
	};
	const f = x / scale, i = Math.floor(f), t = f - i, k = t * t * (3 - 2 * t);
	return h(i) + (h(i + 1) - h(i)) * k;
}

/** Background band of a depth: 0 near, 1 mid, 2 far. */
const band = (d: number): number => (d <= 3 ? 0 : d <= 6 ? 1 : 2);

// ---------------------------------------------------------------------------
// Wave helpers

const sp = spawn;
/** Height of the gap between floor and ceiling at a tile, from 0 (floor) to 1 (ceiling). */
function gap(cols: Col[], tile: number, f: number): number {
	const c = cols[Math.max(0, Math.min(cols.length - 1, tile))];
	const lo = c.floor * 16 + 14, hi = (c.open ? TOPSTEPS : Math.min(c.ceil, TOPSTEPS)) * 16 - 14;
	return lo + (hi - lo) * f;
}

/** A formation of `n` foes; they drop `drop` (an ITEM or -1) when all are shot down. */
function formation(n: number, drop: number, each: (i: number, g: Formation) => void): void {
	const g = new Formation(n, drop);
	for (let i = 0; i < n; i++) { each(i, g); }
}

/** A mid-boss: it holds the scroll until it is destroyed or leaves. */
function midBoss(w: (tile: number, fn: WaveFn) => void, tile: number, kind: number): void {
	w(tile, x => sp(MidBoss, x + 120, EYE_Z, { kind }));
}
const EYE_Z = 80;


/**
 * A column of a narrow, winding tunnel: floor and ceiling follow the same twisting
 * path, 4 steps apart (3 where a slope meets a step), with smooth ramps on the floor.
 * These stretches demand precise flying.
 */
function tunnelCol(x: number, start: number, seed: number, end: number, ftile = 1): Col {
	const t = x - start;
	// The winding eases in over the first and out over the last three tiles, so the
	// tunnel opens from the floor level around it instead of a wall
	const ease = Math.min(1, t / 3, (end - 1 - x) / 3);
	const mid = 3.4 + (Math.sin(t * 0.55 + seed) * 2 + Math.sin(t * 0.21 + seed * 2) * 1.1) * Math.max(0, ease);
	const floor = Math.max(0, Math.min(6, Math.round(mid - 2)));
	const ceil = Math.min(10, floor + 4 + (t % 9 === 4 ? 1 : 0));
	return C(floor, ceil, false, x % 4 === 0 ? 4 : ftile, true);
}

/** The tunnel stretches of each stage: [first tile, last tile + 1, seed]. */
export const TUNNELS: [number, number, number][][] = [
	[[46, 57, 1]],
	[[105, 118, 2]],
	[[102, 113, 3]],
	[[36, 47, 4]],
	[[108, 119, 5]]
];

/** Map x of the center of a tile column. */
const cx = (tile: number): number => tile * TS + TS / 2;

// ---------------------------------------------------------------------------
// Stage 1 - ORBITAL WRECKAGE

const stage1: StageDef = {
	name: 'STAGE 1', title: 'ORBITAL WRECKAGE', tiles: 'lt1', sky: 'lsky1',
	clear: [0.01, 0.01, 0.04], fog: [0x05060f, 300, 700], tint: 0xc8d4ff, glow: 0xffa050,
	speed: () => 58, length: 142, music: 0, anim: 0.22,
	col: (x, r) => {
		for (const [a, b, seed] of TUNNELS[0]) { if (x >= a && x < b) { return tunnelCol(x, a, seed, b); } }
		if (x < 6) { return C(1, 0, true); }
		if (x < 22) { return C(x % 7 >= 3 && x % 7 <= 4 ? 3 : 1, 0, true, x % 7 === 3 ? 8 : x % 8 === 0 ? 4 : 1); }
		if (x < 30) { return C(0, 0, true, 1); }
		if (x < 58) {
			const f = x % 9 < 3 ? 2 : 1;
			const ce = x % 11 < 2 ? 6 : 8;
			return C(f, Math.max(ce, f + 5), false, x % 6 === 0 ? 4 : 8);
		}
		if (x < 85) {
			const hang = x % 9 < 2;
			return C(r() > 0.75 ? 1 : 0, hang ? 7 : 12, !hang, 1);
		}
		if (x < 128) {
			const tower = x % 10 >= 6 && x % 10 <= 7;
			// The battleship's back: armoured slopes rise to the gun towers
			return C(tower ? 5 + (x % 20 < 10 ? 1 : 0) : 2 + (x % 10 === 5 || x % 10 === 8 ? 1 : 0), 0, true, tower ? 7 : x % 8 === 0 ? 4 : 1, true);
		}
		return C(1, 0, true, x % 8 === 0 ? 4 : 1);
	},
	scen: (x, d, c, r) => {
		if (d === BACK) { return { floor: 0, tile: 1 }; }
		const b = band(d);
		// Near: wreckage of the hull; mid: station blocks; far: colossal spires in the haze
		if (b === 0) { return { floor: Math.max(0, Math.round(ridge(x, d, 5) * 2.5) - (r() > 0.7 ? 1 : 0)), tile: d % 2 ? 8 : 1 }; }
		if (x >= 86 && x < 130 && b === 1) {
			// Along the battleship: its flank, with rows of glowing engines
			return { floor: c.floor + 1 + (d % 2), tile: (x + d) % 4 === 0 ? 4 : d % 2 ? 7 : 8 };
		}
		if (b === 1) { return r() > 0.6 ? { floor: 2 + Math.floor(ridge(x, d + 9, 3) * 5), tile: r() > 0.5 ? 2 : 8 } : { floor: 0, tile: 1 }; }
		// Far: the broken ribs and hull plates of a dead mothership
		const rib = (x + d * 2) % 9;
		if (rib < 2) { return { floor: 5 + Math.floor(ridge(x, d + 20, 2.2) * 8), tile: 7 }; }
		return ridge(x, d + 20, 2.2) > 0.55 ? { floor: 3 + Math.floor(r() * 4), tile: 8 } : { floor: 0, tile: 8 };
	},
	waves: (w, cols) => {
		const sine = (t: number, f: number, drop: number, n = 5): void => w(t, x => formation(n, drop, (i, g) =>
			sp(Dart, x + i * 22, gap(cols, t, f), { mode: 'sine', phase: i * 0.6, group: g })));
		const swoop = (t: number, f: number, n = 4): void => w(t, x => formation(n, -1, (i, g) =>
			sp(Dart, x + i * 26, gap(cols, t, f), { mode: 'swoop', group: g })));
		const carrier = (t: number, f: number): void => w(t, x => sp(Carrier, x + 20, gap(cols, t, f)));
		const turret = (t: number, ceil = false): void => w(t - 1, () => sp(Turret, cx(t), 0, { ceil }));
		sine(5, 0.7, ITEM.VULCAN);
		sine(9, 0.3, -1);
		carrier(12, 0.5);
		turret(17); turret(20);
		swoop(16, 0.85);
		swoop(19, 0.15);
		w(23, x => { sp(Spinner, x, 40, { vz: 80 }); sp(Spinner, x + 30, 120, { vz: -80 }); });
		carrier(26, 0.6);
		sine(27, 0.5, ITEM.SPEED);
		// Inside the wreck
		w(33, () => sp(Hatch, cx(34), 0));
		turret(37, true); turret(41); turret(44, true);
		w(36, x => formation(3, -1, (i, g) => sp(Spinner, x + i * 30, 60 + i * 20, { vz: i % 2 ? 70 : -70, group: g })));
		w(39, () => sp(Hatch, cx(40), 0, { ceil: true }));
		sine(43, 0.5, ITEM.MISSILE, 6);
		carrier(47, 0.5);
		w(50, x => formation(4, -1, (i, g) => sp(Dart, x + i * 18, gap(cols, 50, 0.2 + i * 0.2), { mode: 'line', group: g })));
		turret(52); turret(55, true);
		sine(54, 0.6, ITEM.OPTION);
		// Debris field
		swoop(60, 0.8, 5);
		swoop(62, 0.2, 5);
		carrier(64, 0.5);
		midBoss(w, 66, 0);
		sine(74, 0.3, -1);
		sine(76, 0.75, ITEM.HALO);
		w(79, x => formation(4, -1, (i, g) => sp(Spinner, x + i * 24, 30 + i * 30, { vz: 90, group: g })));
		carrier(82, 0.6);
		// The battleship's back
		for (const t of [88, 93, 101, 108, 113, 119, 124]) { turret(t); }
		w(90, () => sp(Hatch, cx(91), 0));
		swoop(94, 0.85);
		w(98, x => formation(4, -1, (i, g) => sp(Dart, x - 300 - i * 24, 120 - i * 12, { mode: 'chase', group: g })));
		carrier(100, 0.7);
		w(104, () => sp(Hatch, cx(105), 0));
		sine(110, 0.75, ITEM.OPTION);
		carrier(114, 0.6);
		w(118, x => sp(Gunship, x + 30, 110));
		sine(124, 0.6, -1);
		// Finale rush before the Warden
		w(127, x => formation(5, -1, (i, g) => sp(Dart, x + i * 24, 140, { mode: 'swoop', group: g })));
		w(129, x => formation(5, -1, (i, g) => sp(Dart, x + i * 24, 30, { mode: 'swoop', group: g })));
		turret(130, false); w(129, () => sp(Turret, cx(132), 0, { stream: true }));
		w(131, x => sp(Gunship, x + 30, 80));
		sine(134, 0.5, ITEM.SPEED);
		for (const t of [8, 14, 18]) { w(t, x => sp(Turret, cx(t + 2), 0, { stream: true })); }
		swoop(34, 0.5); sine(57, 0.4, -1); swoop(72, 0.8); swoop(84, 0.2);
	}
};

// ---------------------------------------------------------------------------
// Stage 2 - BIO HIVE

const stage2: StageDef = {
	name: 'STAGE 2', title: 'THE BIO HIVE', tiles: 'lt2', sky: 'lsky2',
	clear: [0.06, 0.0, 0.03], fog: [0x1a0612, 220, 560], tint: 0xffb0c0, glow: 0x80ff60, farLight: 3,
	speed: () => 52, length: 140, music: 1, anim: 0.3,
	col: (x, r) => {
		for (const [a, b, seed] of TUNNELS[1]) { if (x >= a && x < b) { return tunnelCol(x, a, seed, b); } }
		const s = Math.sin(x * 0.31) + Math.sin(x * 0.13 + 1) * 0.8;
		let floor = Math.round(1 + s * 0.9 + r() * 0.5);
		let ceil = Math.round(8.6 - Math.sin(x * 0.27 + 2) * 1.4 - r() * 0.6);
		if (x < 6 || x >= 126) { floor = 1; ceil = 13; }
		// A narrow gullet
		if (x >= 40 && x < 52) { floor = 2 + (x % 4 < 2 ? 1 : 0); ceil = 8 - (x % 5 < 2 ? 1 : 0); }
		floor = Math.max(0, floor);
		ceil = Math.max(ceil, floor + 5);
		const open = x >= 62 && x < 74;
		const c = C(floor, ceil, open, x % 11 === 0 ? 4 : 1, true);
		// The walls breathe
		if (x >= 84 && x < 104) { c.crush = 1.6; c.phase = x * 0.5; c.ceil = Math.max(c.ceil, floor + 6); }
		return c;
	},
	scen: (x, d, c, r) => {
		if (d === BACK) { return { floor: 0, tile: 7 }; }
		const b = band(d);
		// Near: fleshy bumps; mid: ribbed growths; far: great organic mounds
		if (b === 0) { return { floor: Math.max(0, Math.round(c.floor - 1 + ridge(x, d, 3) * 3)), tile: (x + d) % 9 === 0 ? 4 : 1, smooth: true }; }
		if (b === 1) { return { floor: Math.round(2 + ridge(x, d + 5, 2.5) * 5 + r() * 0.6), tile: (x + d) % 5 === 0 ? 4 : (x + d) % 3 ? 1 : 7, smooth: true }; }
		return { floor: Math.round(4 + ridge(x, d + 11, 4) * 7), tile: 8, smooth: true };
	},
	waves: (w, cols) => {
		const spores = (t: number, n: number, drop = -1): void => w(t, x => formation(n, drop, (i, g) =>
			sp(Spore, x + i * 20, gap(cols, t, 0.2 + ((i * 0.37) % 0.6)), { vx: -35 - i * 4, group: g })));
		const polyp = (t: number, ceil = false): void => w(t - 1, () => sp(Polyp, cx(t), 0, { ceil, length: 5 + (t % 3) }));
		const eye = (t: number, ceil = false): void => w(t - 1, () => sp(Eye, cx(t), 0, { ceil }));
		const carrier = (t: number, f: number): void => w(t, x => sp(Carrier, x + 20, gap(cols, t, f)));
		spores(5, 5, ITEM.VULCAN);
		polyp(10); polyp(13, true);
		spores(12, 4);
		carrier(16, 0.5);
		eye(19); eye(22, true);
		w(20, x => sp(Leech, x + 20, gap(cols, 20, 0.5), { length: 7 }));
		spores(25, 6, ITEM.LANCE);
		polyp(28); polyp(29, true); polyp(32);
		carrier(31, 0.5);
		eye(35, true); eye(37);
		spores(36, 5);
		// The gullet
		w(41, x => sp(Leech, x + 20, gap(cols, 41, 0.5), { length: 6, vx: -45 }));
		eye(44, true); eye(47); eye(50, true);
		carrier(48, 0.5);
		spores(54, 6, ITEM.OPTION);
		polyp(57); polyp(58, true);
		w(59, x => { sp(Leech, x + 30, 120, { length: 9 }); });
		// The open wound
		midBoss(w, 64, 1);
		w(66, x => formation(6, ITEM.HALO, (i, g) => sp(Spore, x + i * 16, 40 + i * 16, { vx: -50, vz: 6, group: g })));
		carrier(67, 0.6);
		polyp(69); polyp(72);
		w(71, x => formation(3, -1, (i, g) => sp(Leech, x + i * 60, 40 + i * 35, { length: 5, group: g })));
		eye(77, true); eye(80);
		spores(78, 6, ITEM.MISSILE);
		// The breathing chamber
		polyp(86); polyp(90); polyp(94); polyp(98);
		spores(88, 5);
		carrier(92, 0.5);
		eye(96, true); eye(101, true);
		spores(100, 6, ITEM.SPEED);
		w(106, x => { sp(Leech, x + 20, 120, { length: 10 }); sp(Leech, x + 160, 40, { length: 10 }); });
		eye(110); eye(112, true); eye(114);
		carrier(112, 0.5);
		polyp(117); polyp(118, true); polyp(121);
		spores(120, 6, ITEM.OPTION);
		// Finale: a swarm from both ends of the tunnel
		w(124, x => { for (let i = 0; i < 3; i++) { sp(Leech, x + 40 + i * 50, 30 + i * 45, { length: 5, hp: 5 }); } });
		w(126, x => sp(Leech, x - 340, 80, { length: 8, vx: 70 }));
		spores(128, 8, ITEM.SPEED); polyp(130); polyp(131, true);
		spores(8, 4); spores(33, 5); spores(60, 4); spores(108, 6);
	}
};

// ---------------------------------------------------------------------------
// Stage 3 - MAGMA RIFT

/** Columns of the magma stage that are lava pools. */
function isLava(x: number): boolean {
	return (x > 8 && x % 13 < 4) || (x >= 64 && x < 84 && x % 6 < 3);
}

const stage3: StageDef = {
	name: 'STAGE 3', title: 'MAGMA RIFT', tiles: 'lt3', sky: 'lsky3',
	clear: [0.12, 0.03, 0.02], fog: [0x3a1008, 260, 620], tint: 0xffd0b0, glow: 0xff7020,
	speed: () => 60, length: 150, music: 2, anim: 0.2,
	col: (x, r) => {
		for (const [a, b, seed] of TUNNELS[2]) { if (x >= a && x < b) { return tunnelCol(x, a, seed, b); } }
		if (x < 6 || x >= 136) { return C(x >= 136 ? 0 : 1, 0, true, x >= 136 ? 4 : 1); }
		if (isLava(x)) {
			const c = C(0, 0, true, 4);
			// In the lake some lava columns rise and fall
			if (x >= 64 && x < 84 && x % 6 === 1) { c.rise = 4; c.phase = x * 0.9; }
			else if (x > 20 && x % 13 === 2) { c.rise = 3; c.phase = x; }
			return c;
		}
		const tunnel = (x >= 40 && x < 58) || (x >= 100 && x < 116);
		const f = Math.round(1.5 + Math.sin(x * 0.4) * 1.3 + r() * 1.2);
		const isle = Math.max(1, f + (x % 13 === 6 ? 2 : 0));
		if (tunnel) { return C(isle, Math.max(8 - (x % 7 === 0 ? 2 : 0), isle + 5), false, x % 4 ? 1 : 8, true); }
		return C(isle, 0, true, x % 5 === 0 ? 8 : 1, true);
	},
	scen: (x, d, _c, r) => {
		if (d === BACK) { return { floor: 0, tile: 4 }; }
		const b = band(d);
		// Near: the lava lake with rocks; mid: basalt mesas; far: a chain of volcanoes
		if (b === 0) { return isLava(x + d) || r() > 0.6 ? { floor: 0, tile: 4 } : { floor: 1 + Math.floor(r() * 2), tile: 8, smooth: true }; }
		if (b === 1) { const m = ridge(x, d, 3); return m > 0.5 ? { floor: 2 + Math.round((m - 0.5) * 10), tile: 2 } : { floor: 0, tile: 4 }; }
		// Far: low basalt ranges fading into the haze (the volcanoes are sprites, see decor.ts)
		return { floor: Math.round(1 + ridge(x, d + 3, 3.5) * 3 + (d - 7) * 0.5), tile: 2 };
	},
	waves: (w, cols) => {
		const flare = (t: number, n = 1): void => w(t, () => {
			for (let i = 0; i < n; i++) { sp(Flare, cx(t) + i * 30, -12, { vx: -45 - i * 5, vz: 175 + i * 10 }); }
		});
		const flock = (t: number, n: number, drop = -1): void => w(t, x => formation(n, drop, (i, g) =>
			sp(Phoenix, x + i * 22, 140 - i * 8, { group: g })));
		const volcano = (t: number): void => w(t - 1, () => sp(Volcano, cx(t), 0));
		const carrier = (t: number, f: number): void => w(t, x => sp(Carrier, x + 20, gap(cols, t, f)));
		flock(5, 5, ITEM.VULCAN);
		flare(10);
		volcano(14);
		carrier(16, 0.6);
		flare(23, 2);
		flock(20, 5);
		volcano(27);
		w(30, x => formation(5, ITEM.SPEED, (i, g) => sp(Dart, x + i * 22, gap(cols, 30, 0.7), { mode: 'sine', phase: i * 0.6, group: g })));
		flare(36, 2);
		carrier(34, 0.5);
		// Tunnel
		w(42, () => sp(Turret, cx(43), 0, { ceil: true }));
		w(45, x => formation(4, -1, (i, g) => sp(Magmite, x + i * 14, gap(cols, 45, 0.6), { vx: -100, vz: 40, group: g })));
		w(46, () => sp(Turret, cx(48), 0));
		carrier(50, 0.5);
		w(52, () => sp(Turret, cx(53), 0, { ceil: true }));
		flock(55, 6, ITEM.OPTION);
		volcano(60);
		// The rain of fire over the lava lake
		for (let t = 64; t < 84; t += 2) {
			w(t, x => {
				for (let i = 0; i < 3; i++) {
					fire(x - 100 - Math.random() * 180, 175, -Math.PI / 2 - 0.4 + Math.random() * 0.3, 40, 8, { grav: 50, solid: false });
				}
			});
		}
		flare(66, 2); midBoss(w, 73, 2); flare(78, 2);
		carrier(70, 0.7);
		flock(75, 5, ITEM.HALO);
		volcano(88); volcano(94);
		w(90, x => sp(Gunship, x + 30, 110));
		flare(97, 2);
		// Second tunnel
		w(101, () => sp(Turret, cx(102), 0, { ceil: true }));
		w(104, x => formation(5, ITEM.MISSILE, (i, g) => sp(Dart, x + i * 22, gap(cols, 104, 0.5), { mode: 'sine', amp: 14, phase: i * 0.6, group: g })));
		w(108, () => sp(Turret, cx(110), 0));
		carrier(112, 0.5);
		flock(118, 6);
		flare(121, 3);
		volcano(124); volcano(127);
		carrier(126, 0.6);
		flock(130, 6, ITEM.OPTION);
		// Finale: the rift erupts
		flare(133, 3); flare(135, 3); volcano(134);
		w(136, x => formation(6, -1, (i, g) => sp(Phoenix, x + i * 20, 150 - i * 20, { group: g })));
		flock(39, 5); flock(48, 4); flare(140, 4);
	}
};

// ---------------------------------------------------------------------------
// Stage 4 - CRYSTAL ABYSS

const stage4: StageDef = {
	name: 'STAGE 4', title: 'CRYSTAL ABYSS', tiles: 'lt4', sky: 'lsky4',
	clear: [0.01, 0.02, 0.06], fog: [0x081428, 240, 600], tint: 0xc8f0ff, glow: 0x60ffff,
	// The descent: the cave rushes past twice as fast
	speed: t => (t >= 92 && t < 116 ? 104 : 56), length: 150, music: 3, anim: 0.25,
	col: (x, r) => {
		for (const [a, b, seed] of TUNNELS[3]) { if (x >= a && x < b) { return tunnelCol(x, a, seed, b); } }
		if (x < 6 || x >= 136) { return C(1, 13, x < 6, 1); }
		if (x >= 56 && x < 76) {
			// The open chasm, with crystal shelves jutting from the cliff above every few tiles
			const shelf = x % 5 === 2 || x % 5 === 3;
			return C(Math.round(1 + ridge(x, 4, 3) * 3 + r() * 0.5), shelf ? 8 : 0, !shelf, x % 5 === 0 ? 4 : 8, true);
		}
		// Jagged crystal spikes from both sides
		// (none right after the dive and its collapsing cave: the way out stays open)
		const calm = x >= 112 && x < 132;
		const spikeF = x % 6 === 2 && !calm ? 2 + Math.floor(r() * 2) : 0;
		const spikeC = x % 7 === 4 && !calm ? 2 + Math.floor(r() * 2) : 0;
		let floor = 1 + spikeF, ceil = 9 - spikeC;
		if (x >= 92 && x < 116) {
			// The dive: a tight shaft that plunges downwards
			const mid = 7.2 - (x - 92) * 0.2 + Math.sin(x * 0.7) * 0.6;
			floor = Math.max(0, Math.round(mid - 2)); ceil = floor + 4;
			return C(floor, ceil, false, x % 4 === 0 ? 4 : 1, true);
		}
		ceil = Math.max(ceil, floor + 5);
		const c = C(floor, ceil, false, spikeF ? 4 : x % 3 ? 1 : 8);
		// The cave collapses behind the dive: a wave of falling ceiling
		if (x >= 118 && x < 127) { c.crush = 4; c.phase = -x * 0.8; c.ceil = 9; c.floor = 1; }
		return c;
	},
	scen: (x, d, c, r) => {
		if (d === BACK) { return { floor: 0, tile: 1 }; }
		const b = band(d);
		// Near: snow drifts; mid: crystal spires; far: ice mountains
		if (b === 0) { return { floor: Math.max(0, c.floor - 1 + Math.round(ridge(x, d, 3) * 2)), tile: 8, smooth: true }; }
		if (b === 1) { return r() > 0.7 ? { floor: 3 + Math.floor(r() * 5), tile: 2 } : { floor: 1 + Math.round(ridge(x, d, 2)), tile: (x + d) % 8 === 0 ? 4 : 1, smooth: true }; }
		return { floor: Math.round(3 + ridge(x, d + 7, 5) * 9), tile: 1, smooth: true };
	},
	waves: (w, cols) => {
		const shards = (t: number, n: number, f: number, drop = -1): void => w(t, x => formation(n, drop, (i, g) =>
			sp(Shard, x + i * 24, gap(cols, t, f), { group: g })));
		const icicles = (from: number, to: number): void => {
			for (let t = from; t <= to; t += 2) { w(t - 1, () => sp(Icicle, cx(t), 0)); }
		};
		const prism = (t: number, ceil = false): void => w(t - 1, () => sp(Prism, cx(t), 0, { ceil }));
		const carrier = (t: number, f: number): void => w(t, x => sp(Carrier, x + 20, gap(cols, t, f)));
		shards(5, 4, 0.5, ITEM.VULCAN);
		icicles(10, 16);
		prism(12); prism(15, true);
		carrier(14, 0.5);
		w(18, x => formation(3, -1, (i, g) => sp(Mirror, x + i * 30, gap(cols, 18, 0.2 + i * 0.3), { group: g })));
		shards(22, 5, 0.3, ITEM.SPEED);
		icicles(24, 32);
		prism(26); prism(29); prism(31, true);
		carrier(28, 0.5);
		w(34, x => formation(4, -1, (i, g) => sp(Spinner, x + i * 22, 40 + i * 25, { vz: 80, group: g })));
		shards(38, 5, 0.7, ITEM.OPTION);
		prism(42, true); prism(44);
		icicles(44, 52);
		w(47, x => formation(3, -1, (i, g) => sp(Mirror, x + i * 30, 60 + i * 20, { group: g })));
		carrier(50, 0.5);
		// The open chasm under the aurora
		shards(57, 6, 0.6, ITEM.HALO);
		// Crystal spikes break off the cliffs above the open chasm and fall
		for (let t = 57; t < 76; t++) { if (t % 5 === 2 || t % 5 === 3) { w(t - 1, () => sp(Icicle, cx(t), 0)); } }
		icicles(4, 9); icicles(34, 42); icicles(128, 134);
		midBoss(w, 62, 3);
		shards(66, 6, 0.3);
		carrier(68, 0.6);
		w(72, x => formation(4, -1, (i, g) => sp(Mirror, x + i * 26, 40 + i * 25, { group: g })));
		prism(78); prism(80, true); icicles(80, 88);
		shards(82, 5, 0.5, ITEM.MISSILE);
		carrier(86, 0.5);
		// The descent: fast and narrow
		w(91, () => S.dive());
		for (let t = 95; t < 114; t += 3) { w(t, x => sp(Shard, x + 10, gap(cols, t, 0.5), { vx: -40 })); }
		for (let t = 96; t < 114; t += 4) { w(t - 1, () => sp(Icicle, cx(t), 0)); }
		carrier(104, 0.5);
		icicles(118, 126);
		w(120, x => formation(4, ITEM.OPTION, (i, g) => sp(Mirror, x + i * 26, 40 + i * 25, { group: g })));
		prism(122); prism(125, true);
		shards(128, 6, 0.5);
		carrier(130, 0.5);
		// Finale: mirrors and blades in the last hall
		w(133, x => formation(5, -1, (i, g) => sp(Mirror, x + i * 24, 30 + i * 25, { group: g })));
		w(136, x => formation(4, -1, (i, g) => sp(Spinner, x + i * 24, 40 + i * 25, { vz: 100, group: g })));
		shards(139, 6, 0.4, ITEM.SPEED);
		shards(52, 4, 0.6); shards(89, 4, 0.4);
	}
};

// ---------------------------------------------------------------------------
// Stage 5 - OVERMIND CITADEL

const stage5: StageDef = {
	name: 'FINAL STAGE', title: 'OVERMIND CITADEL', tiles: 'lt5', sky: 'lsky5',
	clear: [0.02, 0.0, 0.02], fog: [0x0a0410, 240, 620], tint: 0xd0d0e8, glow: 0xff3048,
	speed: () => 60, length: 158, music: 4, anim: 0.12,
	col: (x) => {
		for (const [a, b, seed] of TUNNELS[4]) { if (x >= a && x < b) { return tunnelCol(x, a, seed, b); } }
		if (x < 6) { return C(1, 9, false, 1); }
		if (x >= 76 && x < 100) {
			// The open deck right under the mothership's belly
			const c = C(x % 8 < 2 ? 4 : x % 8 === 2 || x % 8 === 7 ? 3 : 2, 12, false, x % 8 < 2 ? 4 : 8, true);
			c.mship = true;
			return c;
		}
		if (x >= 144) { return C(0, 13, false, 4); }
		const c = C(x % 10 < 2 ? 2 : 1, x % 12 < 2 ? 8 : 9, false, x % 9 === 0 ? 4 : x % 2 ? 1 : 8);
		// Crushers
		if ((x >= 30 && x < 50 && x % 4 === 0) || (x >= 118 && x < 136 && x % 3 === 0)) {
			c.floor = 1; c.ceil = 9; c.crush = 5.5; c.phase = x * 1.3; c.ftile = 7;
		}
		return c;
	},
	scen: (x, d, c, r) => {
		if (d === BACK) { return { floor: 0, tile: 2 }; }
		const b = band(d);
		// Near: machinery; mid: conduit towers; far: the megastructure
		if (b === 0) { return { floor: c.floor + (r() > 0.7 ? 2 : 0), tile: (x + d) % 7 === 0 ? 4 : 8 }; }
		if (b === 1) { return { floor: (x + d * 3) % 5 < 2 ? 3 + ((x * 7 + d) % 5) : 1, tile: (x + d) % 6 === 0 ? 4 : 2 }; }
		return { floor: (x + d) % 4 < 3 ? 7 + Math.round(ridge(x, d, 3) * 6) : 2, tile: 2 };
	},
	waves: (w, cols) => {
		const sine = (t: number, f: number, drop: number, n = 5): void => w(t, x => formation(n, drop, (i, g) =>
			sp(Dart, x + i * 22, gap(cols, t, f), { mode: 'sine', amp: 16, phase: i * 0.6, group: g })));
		const turret = (t: number, ceil = false): void => w(t - 1, () => sp(Turret, cx(t), 0, { ceil, rate: 1.4 }));
		const carrier = (t: number, f: number): void => w(t, x => sp(Carrier, x + 20, gap(cols, t, f)));
		const gate = (t: number): void => w(t - 1, () => spawnGate(cx(t)));
		sine(5, 0.5, ITEM.VULCAN);
		turret(9); turret(11, true); turret(13);
		carrier(12, 0.5);
		w(15, () => sp(Hatch, cx(16), 0));
		w(17, () => sp(Hatch, cx(18), 0, { ceil: true }));
		gate(21); gate(24);
		sine(22, 0.5, ITEM.SPEED);
		carrier(27, 0.5);
		// Crusher hall
		w(32, x => formation(4, -1, (i, g) => sp(Spinner, x + i * 30, 50 + i * 15, { vz: 60, group: g })));
		turret(35); turret(39, true); turret(43); turret(47, true);
		sine(40, 0.5, ITEM.OPTION);
		carrier(45, 0.5);
		w(52, x => sp(Gunship, x + 30, 80));
		midBoss(w, 56, 4);
		gate(60); gate(63);
		w(58, x => formation(4, -1, (i, g) => sp(Dart, x - 300 - i * 24, 40 + i * 20, { mode: 'chase', group: g })));
		w(64, () => { sp(Eye, cx(66), 0); sp(Eye, cx(68), 0, { ceil: true }); });
		carrier(68, 0.5);
		sine(71, 0.3, ITEM.HALO);
		// The open deck under the mothership
		turret(78); turret(82); turret(86); turret(90); turret(94);
		w(80, x => formation(5, -1, (i, g) => sp(Dart, x + i * 26, 140, { mode: 'swoop', group: g })));
		w(84, () => sp(Hatch, cx(85), 0));
		carrier(88, 0.7);
		w(92, x => { sp(Gunship, x + 30, 120); sp(Gunship, x + 80, 50); });
		sine(98, 0.6, ITEM.MISSILE);
		// The core corridors
		w(102, x => sp(Leech, x + 20, 80, { length: 10, hp: 16 }));
		gate(104); gate(107);
		turret(106, true); turret(109);
		w(111, () => { sp(Eye, cx(112), 0, { ceil: true }); sp(Eye, cx(114), 0); });
		carrier(114, 0.5);
		turret(120); turret(126, true); turret(132);
		w(122, x => formation(4, -1, (i, g) => sp(Spinner, x + i * 26, 40 + i * 25, { vz: 90, group: g })));
		sine(128, 0.5, ITEM.OPTION);
		gate(137); gate(140);
		carrier(139, 0.5);
		// The citadel's own versions of everything met so far, recoloured
		const tinted = <T extends { tint(r: number, g: number, b: number): void; baseTint: [number, number, number] }>(e: T, c: [number, number, number]): T => {
			e.baseTint = c; e.tint(...c); return e;
		};
		const RED_T: [number, number, number] = [1, 0.45, 0.45], PURPLE_T: [number, number, number] = [0.8, 0.5, 1];
		w(8, x => formation(3, -1, (i, g) => sp(Mirror, x + i * 30, 40 + i * 35, { group: g })));
		w(26, x => { for (let i = 0; i < 6; i++) { tinted(sp(Spore, x + i * 26, 25 + (i * 37) % 120, { vx: -30 }), PURPLE_T); } });
		w(29, () => { sp(Prism, cx(31), 0, { ceil: true }); sp(Prism, cx(33), 0); });
		w(44, x => formation(5, ITEM.SPEED, (i, g) => tinted(sp(Phoenix, x + i * 22, 140 - i * 14, { group: g }), RED_T)));
		w(70, x => formation(5, -1, (i, g) => tinted(sp(Shard, x + i * 24, gap(cols, 70, 0.3 + i * 0.1), { group: g }), RED_T)));
		w(88, x => formation(4, -1, (i, g) => sp(Mirror, x + i * 26, 60 + i * 20, { group: g })));
		w(100, x => { for (let i = 0; i < 7; i++) { tinted(sp(Spore, x + i * 22, 20 + (i * 31) % 130, { vx: -35 }), PURPLE_T); } });
		w(123, () => { sp(Prism, cx(125), 0); sp(Prism, cx(127), 0, { ceil: true }); });
		w(134, x => formation(6, -1, (i, g) => tinted(sp(Phoenix, x + i * 20, 20 + i * 22, { group: g }), RED_T)));
		w(118, x => sp(Leech, x + 20, 80, { length: 12, hp: 18 }));
		// Finale: everything at once
		w(142, x => formation(6, -1, (i, g) => sp(Dart, x + i * 20, 20 + i * 24, { mode: 'line', group: g })));
		w(144, x => { sp(Gunship, x + 40, 120); sp(Gunship, x + 90, 40); });
		w(146, x => formation(4, -1, (i, g) => sp(Dart, x - 300 - i * 24, 40 + i * 25, { mode: 'chase', group: g })));
		for (const t of [12, 36, 108, 130]) { w(t, () => sp(Turret, cx(t + 2), 0, { stream: true, ceil: t % 2 === 0 })); }
	}
};

export const STAGES: StageDef[] = [stage1, stage2, stage3, stage4, stage5];

// ---------------------------------------------------------------------------

/** The light layers need a level per tile; this is the brightest. */
const LIGHT_MAX = 8;

/** A built stage: the level data, the play row profile and the waves. */
export interface BuiltStage {
	level: LevelData;
	cols: Col[];
	waves: Wave[];
}

/**
 * Builds the level of a stage: the play row from `def.col()`, the scenery behind it
 * from `def.scen()`, a flat foreground for the camera, heights and ramps, and light
 * layers tinted in the stage's colors.
 */
export function buildStage(def: StageDef, index: number): BuiltStage {
	const rng = createRng(1000 + index * 77);
	const W = def.length;
	const cols: Col[] = [];
	for (let x = 0; x < W; x++) { cols.push(def.col(x, rng)); }

	const grid = (): number[][] => Array.from({ length: ROWS }, () => new Array<number>(W).fill(0));
	const floor = grid(), ceiling = grid(), walls = grid(), heights = grid(), ceils = grid(), ramps = grid();
	const light = grid();
	const smoothRows = grid();
	const colors: number[][] = Array.from({ length: ROWS }, () => new Array<number>(W).fill(def.tint));

	for (let x = 0; x < W; x++) {
		const c = cols[x];
		for (let y = 0; y < ROWS; y++) {
			let f = 0, tile = 1, cl = TOPSTEPS + 4, open = c.open;
			if (y === PLAY_ROW) {
				f = c.floor; tile = c.ftile; cl = c.ceil;
			}
			else if (y < PLAY_ROW) {
				const d = PLAY_ROW - y;
				const s = def.scen(x, d, c, rng);
				f = s.floor; tile = s.tile;
				if (s.smooth) { smoothRows[y][x] = 1; }
				cl = Math.max(c.ceil + d, f + 3);
				// The mothership hangs low over the scenery: its lit belly fills the top
				if (c.mship) { cl = Math.max(f + 3, 10 + Math.floor(d * 0.6)); }
				// In caves the back row is a solid wall up to the ceiling
				if (d === BACK && !c.open) { f = cl; }
			}
			else {
				// The foreground under the camera: flat, the same surface as the play row
				f = 0; tile = c.ftile === 4 ? 4 : 1; cl = TOPSTEPS + 4;
				open = c.open;
			}
			floor[y][x] = tile;
			heights[y][x] = f;
			ceiling[y][x] = open ? 0 : c.mship && (x + y) % 5 === 0 ? 4 : 3;
			ceils[y][x] = (open ? TOPSTEPS + 2 : cl) - 4;
			// Lights: full at the play row, dimmer with depth; animated tiles glow
			const depth = Math.abs(y - PLAY_ROW);
			light[y][x] = Math.max(2, Math.round(LIGHT_MAX - (y < PLAY_ROW ? depth * 0.55 : 0)));
			if (y < PLAY_ROW && depth >= 5 && def.farLight) { light[y][x] = Math.min(light[y][x], def.farLight); }
			if (tile === 4) { light[y][x] = LIGHT_MAX; colors[y][x] = def.glow; }
		}
		// Smooth slopes on the play row
		if (c.smooth) {
			const r = x + 1 < W ? cols[x + 1].floor : c.floor, l = x > 0 ? cols[x - 1].floor : c.floor;
			if (r > c.floor) { ramps[PLAY_ROW][x] = STAIRS.EAST; }
			else if (l > c.floor) { ramps[PLAY_ROW][x] = STAIRS.WEST; }
		}
	}
	// Smooth slopes on the scenery rows that ask for them: rolling hills in the background
	for (let y = 0; y < PLAY_ROW; y++) {
		for (let x = 1; x < W - 1; x++) {
			if (!smoothRows[y][x]) { continue; }
			const f = heights[y][x];
			if (heights[y][x + 1] > f) { ramps[y][x] = STAIRS.EAST; }
			else if (heights[y][x - 1] > f) { ramps[y][x] = STAIRS.WEST; }
		}
	}
	// Glow spills over to the neighbours of animated tiles
	for (let y = 0; y < ROWS; y++) {
		for (let x = 0; x < W; x++) {
			if (floor[y][x] !== 4) {
				const near = (floor[y][x - 1] === 4 || floor[y][x + 1] === 4 || floor[y - 1]?.[x] === 4 || floor[y + 1]?.[x] === 4);
				if (near) { colors[y][x] = blend(def.tint, def.glow, 0.5); }
			}
		}
	}

	const base = { tilesize: TS, tilesetName: def.tiles };
	const level: LevelData = {
		entities: [],
		layer: [
			{ ...base, name: 'floor', data: floor },
			{ ...base, name: 'ceiling', data: ceiling },
			{ ...base, name: 'walls', data: walls },
			{ name: 'light', tilesize: TS, tilesetName: 'lights', data: light },
			{ name: 'light-colors', tilesize: TS, data: [], colors },
			{ name: 'heights', tilesize: TS, scale: 16, data: heights },
			{ name: 'ceilingHeights', tilesize: TS, scale: 16, data: ceils },
			{ name: 'ramps', tilesize: TS, data: ramps }
		]
	};

	const waves: Wave[] = [];
	for (const [t0, t1] of TUNNELS[index]) {
		waves.push({ at: (t0 - 2) * TS, fn: () => S.notice('CAUTION: NARROW PASSAGE', '#ffb040') });
		// Walls of breakable blocks seal the passage: blast a way through
		for (const t of [t0 + 4, t0 + 8]) {
			if (t < t1 - 2) { waves.push({ at: (t - 1) * TS, fn: () => blockWall(t * TS + TS / 2) }); }
		}
	}
	// Ice walls across the crystal caves
	if (index === 3) {
		for (const t of [82, 87]) { waves.push({ at: (t - 1) * TS, fn: () => blockWall(t * TS + TS / 2) }); }
	}
	// Spikes under every moving ceiling
	cols.forEach((c, x) => {
		if (c.crush) { waves.push({ at: (x - 2) * TS, fn: () => { S.diorama.world.spawnEntity(CeilSpikes, x * TS + TS / 2, 0, { z: 0 }); } }); }
	});
	def.waves((tile, fn) => {
		const x = tile * TS;
		waves.push({ at: x, fn: () => fn(x) });
	}, cols);
	waves.sort((a, b) => a.at - b.at);
	return { level, cols, waves };
}

/** Mixes two 0xRRGGBB colors. */
function blend(a: number, b: number, t: number): number {
	const ch = (s: number): number => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
	return ch(16) | ch(8) | ch(0);
}
