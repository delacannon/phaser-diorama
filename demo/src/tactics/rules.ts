import type { Battlefield } from './map';

/**
 * The rules of "Wisp Tactics", free of any drawing: unit stats, abilities, movement
 * over heights, hit chances and damage, the charge time (CT) turn order and the
 * enemy AI. The scene animates whatever these functions decide.
 */

/** The four map directions as [dx, dy]: south, west, north, east. */
export const DIRS: readonly (readonly [number, number])[] = [[0, 1], [-1, 0], [0, -1], [1, 0]];

/** Which side a unit fights for. */
export type Team = 'ally' | 'foe';

/** How an ability works. */
export interface Ability {
	/** Shown in menus. */
	name: string;
	/** Magic points it costs. */
	mp: number;
	/** Smallest and largest distance to the target tile, in tiles (Manhattan). */
	range: [number, number];
	/** Radius of the area around the target tile (0 = only that tile). */
	area: number;
	/** `phys` uses ATK, facing and height; `magic` uses MAG and always hits; `heal` restores HP. */
	kind: 'phys' | 'magic' | 'heal';
	/** Multiplier of ATK or MAG. */
	power: number;
	/** Bows reach one tile further for every 32 world units the shooter stands higher. */
	heightReach?: boolean;
	/** Extra effect: knock the target back a tile, or reset its charge time. */
	effect?: 'push' | 'pin';
	/** The animation the scene plays. */
	fx: 'melee' | 'arrow' | 'fire' | 'heal' | 'hex';
	/** Short description for the help line. */
	text: string;
}

/** The abilities of the game by id. */
export const ABILITIES: Record<string, Ability> = {
	strike: { name: 'Attack', mp: 0, range: [1, 1], area: 0, kind: 'phys', power: 1, fx: 'melee', text: 'Strike an adjacent foe. Hits harder from the side and from behind.' },
	shoot: { name: 'Attack', mp: 0, range: [2, 4], area: 0, kind: 'phys', power: 0.9, heightReach: true, fx: 'arrow', text: 'Shoot from 2-4 tiles. High ground adds range and damage.' },
	bash: { name: 'Shield Bash', mp: 6, range: [1, 1], area: 0, kind: 'phys', power: 0.8, effect: 'push', fx: 'melee', text: 'Knock a foe back one tile - off a cliff, it takes falling damage.' },
	pin: { name: 'Pinning Shot', mp: 6, range: [2, 4], area: 0, kind: 'phys', power: 0.6, heightReach: true, effect: 'pin', fx: 'arrow', text: 'A shot that resets the target\'s charge time: its turn comes late.' },
	fire: { name: 'Fireball', mp: 10, range: [1, 4], area: 1, kind: 'magic', power: 1.5, fx: 'fire', text: 'Burns a cross of five tiles. Friend or foe!' },
	mend: { name: 'Mend', mp: 6, range: [0, 3], area: 0, kind: 'heal', power: 1.6, fx: 'heal', text: 'Restore the HP of a unit within 3 tiles.' },
	hex: { name: 'Hex Bolt', mp: 8, range: [1, 4], area: 0, kind: 'magic', power: 1.5, fx: 'hex', text: 'A bolt of dark magic.' }
};

/** The numbers of a kind of unit. */
interface Spec {
	name: string;
	job: string;
	hp: number;
	mp: number;
	atk: number;
	mag: number;
	def: number;
	/** Charge time gained per clock tick; a unit acts at 100. */
	spd: number;
	/** Tiles per move. */
	move: number;
	/** Highest climb per tile, in world units. */
	jump: number;
	/** Chance to dodge, in percent. */
	evade: number;
	/** Ability ids; the first one is the basic attack. */
	abilities: string[];
}

/** All kinds of unit. The keys match `LOOKS` in assets.ts. */
export const SPECS: Record<string, Spec> = {
	knight: { name: 'Aldric', job: 'Knight', hp: 120, mp: 20, atk: 26, mag: 6, def: 10, spd: 8, move: 4, jump: 40, evade: 5, abilities: ['strike', 'bash'] },
	archer: { name: 'Wren', job: 'Archer', hp: 84, mp: 18, atk: 22, mag: 6, def: 5, spd: 10, move: 4, jump: 56, evade: 12, abilities: ['shoot', 'pin'] },
	mage: { name: 'Isolde', job: 'Mage', hp: 70, mp: 40, atk: 10, mag: 24, def: 3, spd: 9, move: 3, jump: 40, evade: 5, abilities: ['strike', 'fire'] },
	cleric: { name: 'Bram', job: 'Cleric', hp: 78, mp: 36, atk: 12, mag: 20, def: 5, spd: 9, move: 3, jump: 40, evade: 5, abilities: ['strike', 'mend'] },
	goblin: { name: 'Goblin', job: 'Raider', hp: 64, mp: 0, atk: 22, mag: 4, def: 4, spd: 10, move: 4, jump: 56, evade: 10, abilities: ['strike'] },
	gobarcher: { name: 'Goblin', job: 'Sniper', hp: 56, mp: 0, atk: 20, mag: 4, def: 3, spd: 9, move: 3, jump: 48, evade: 10, abilities: ['shoot'] },
	hexer: { name: 'Hexer', job: 'Shaman', hp: 60, mp: 40, atk: 8, mag: 20, def: 3, spd: 8, move: 3, jump: 40, evade: 5, abilities: ['strike', 'hex'] },
	ogre: { name: 'Ogre', job: 'Brute', hp: 150, mp: 0, atk: 34, mag: 2, def: 9, spd: 6, move: 3, jump: 32, evade: 0, abilities: ['strike'] }
};

/** A unit in the battle: its stats, where it stands and how it is doing. */
export class Unit {
	/** The numbers of its kind. */
	readonly spec: Spec;
	/** Hit points left. */
	hp: number;
	/** Magic points left. */
	mp: number;
	/** Charge time: the unit acts when it reaches 100. */
	ct = 0;
	/** Facing: an index into `DIRS`. */
	facing: number;
	/** True once the unit moved this turn. */
	moved = false;
	/** True once the unit acted this turn. */
	acted = false;

	/**
	 * @param id - Unique id, also the number shown in the turn order.
	 * @param kind - Key of `SPECS` and `LOOKS`.
	 * @param team - Side.
	 * @param x - Tile column.
	 * @param y - Tile row.
	 */
	constructor(readonly id: number, readonly kind: string, readonly team: Team, public x: number, public y: number) {
		this.spec = SPECS[kind];
		this.hp = this.spec.hp;
		this.mp = this.spec.mp;
		this.facing = team === 'ally' ? 2 : 0;
		// A random head start, so the turn order is not just the speed order
		this.ct = Math.floor(Math.random() * 40);
	}

	/** True while the unit can still fight. */
	get alive(): boolean {
		return this.hp > 0;
	}

	/** The abilities of the unit. */
	get abilities(): Ability[] {
		return this.spec.abilities.map(id => ABILITIES[id]);
	}
}

/** Key of a tile for sets and maps. */
export const key = (x: number, y: number): number => y * 1000 + x;

/** A tile a unit can reach, and how it gets there. */
export interface Reach {
	x: number;
	y: number;
	/** Tiles walked. */
	cost: number;
	/** The tile it came from, or null for the start. */
	from: Reach | null;
}

/**
 * Finds every tile a unit can reach this turn: a breadth-first search over the tiles
 * that it can climb onto (`jump`), that are not blocked by foes, within `move` steps.
 * Allies can be walked through but not stood on.
 *
 * @param unit - The unit that moves.
 * @param field - The terrain.
 * @param units - All units of the battle.
 * @param limit - Optional. Maximum number of steps. Default: the unit's `move`.
 *
 * @returns Reachable tiles by `key()`, including the start; only free tiles are
 * destinations, the others are kept for the paths through them.
 */
export function reachable(unit: Unit, field: Battlefield, units: Unit[], limit = unit.spec.move): Map<number, Reach> {
	const out = new Map<number, Reach>();
	const occupied = new Map<number, Unit>();
	for (const u of units) { if (u.alive) { occupied.set(key(u.x, u.y), u); } }

	const start: Reach = { x: unit.x, y: unit.y, cost: 0, from: null };
	out.set(key(unit.x, unit.y), start);
	const queue = [start];
	while (queue.length) {
		const cur = queue.shift()!;
		if (cur.cost >= limit) { continue; }
		for (const [dx, dy] of DIRS) {
			const nx = cur.x + dx, ny = cur.y + dy, k = key(nx, ny);
			if (out.has(k) || !field.walkable(nx, ny)) { continue; }
			// Up by at most `jump`; down by at most twice that
			const climb = field.climb(cur.x, cur.y, dx, dy);
			if (climb > unit.spec.jump || climb < -unit.spec.jump * 2) { continue; }
			const other = occupied.get(k);
			if (other && other.team !== unit.team) { continue; }
			const next: Reach = { x: nx, y: ny, cost: cur.cost + 1, from: cur };
			out.set(k, next);
			queue.push(next);
		}
	}
	// Tiles taken by allies are only passed through
	for (const k of [...out.keys()]) {
		const other = occupied.get(k);
		if (other && other !== unit) { out.delete(k); }
	}
	return out;
}

/**
 * The path to a reachable tile, from the first step to the destination.
 *
 * @param to - The destination, from `reachable()`.
 *
 * @returns The tiles to walk, without the start.
 */
export function pathTo(to: Reach): { x: number; y: number }[] {
	const path: { x: number; y: number }[] = [];
	for (let r: Reach | null = to; r && r.from; r = r.from) { path.unshift({ x: r.x, y: r.y }); }
	return path;
}

/**
 * The tiles an ability can be aimed at from a position.
 *
 * @param user - The unit that uses it.
 * @param ability - The ability.
 * @param field - The terrain.
 * @param x - Tile column the user stands on.
 * @param y - Tile row.
 *
 * @returns The target tiles by `key()`.
 */
export function targetTiles(user: Unit, ability: Ability, field: Battlefield, x = user.x, y = user.y): Map<number, { x: number; y: number }> {
	const out = new Map<number, { x: number; y: number }>();
	const h = field.height(x, y);
	const [min] = ability.range;
	// Bows may reach up to 3 tiles further from high ground; checked per tile below
	const max = ability.range[1] + (ability.heightReach ? 3 : 0);
	for (let ty = y - max; ty <= y + max; ty++) {
		for (let tx = x - max; tx <= x + max; tx++) {
			const d = Math.abs(tx - x) + Math.abs(ty - y);
			if (d < min || d > max || !field.inside(tx, ty) || !field.walkable(tx, ty)) { continue; }
			const th = field.height(tx, ty);
			if (ability.heightReach) {
				// One more tile per 32 units (2 height steps) of advantage, up to 3
				const bonus = Math.max(0, Math.min(3, Math.floor((h - th) / 32)));
				if (d > ability.range[1] + bonus) { continue; }
			}
			// Melee needs the target within reach of the blade: at most 40 units up or down
			if (ability.fx === 'melee' && Math.abs(th - h) > 40) { continue; }
			out.set(key(tx, ty), { x: tx, y: ty });
		}
	}
	return out;
}

/**
 * The tiles an ability hits when aimed at a tile: the tile and, with an area, the
 * tiles around it within `area` steps.
 */
export function areaTiles(ability: Ability, field: Battlefield, x: number, y: number): { x: number; y: number }[] {
	const out: { x: number; y: number }[] = [];
	const r = ability.area;
	for (let ty = y - r; ty <= y + r; ty++) {
		for (let tx = x - r; tx <= x + r; tx++) {
			if (Math.abs(tx - x) + Math.abs(ty - y) <= r && field.inside(tx, ty)) { out.push({ x: tx, y: ty }); }
		}
	}
	return out;
}

/** Where an attack comes from, seen from the target. */
export type Side = 'front' | 'side' | 'back';

/**
 * Finds whether an attacker at (x, y) hits the target in the front, the side or the back.
 */
export function sideOf(target: Unit, x: number, y: number): Side {
	const [fx, fy] = DIRS[target.facing];
	const dx = x - target.x, dy = y - target.y;
	const dot = dx * fx + dy * fy, cross = Math.abs(dx * fy - dy * fx);
	return dot > cross ? 'front' : -dot > cross ? 'back' : 'side';
}

/** The forecast of an ability against one unit. */
export interface Forecast {
	target: Unit;
	/** Chance to hit, in percent. */
	hit: number;
	/** Damage on a hit; negative for healing. */
	amount: number;
	side: Side;
}

/**
 * Computes hit chance and damage of an ability against a unit. Physical attacks hit
 * harder downhill and from behind and are easier to dodge from the front; magic always
 * hits and ignores both; healing restores up to the missing HP.
 *
 * @param user - The unit that uses the ability.
 * @param ability - The ability.
 * @param target - The unit that is hit.
 * @param field - The terrain.
 * @param x - Tile column the user acts from. Default: where it stands.
 * @param y - Tile row.
 *
 * @returns The forecast.
 */
export function forecast(user: Unit, ability: Ability, target: Unit, field: Battlefield, x = user.x, y = user.y): Forecast {
	const side = sideOf(target, x, y);
	if (ability.kind === 'heal') {
		const amount = Math.min(target.spec.hp - target.hp, Math.round(user.spec.mag * ability.power));
		return { target, hit: 100, amount: -amount, side };
	}
	if (ability.kind === 'magic') {
		const amount = Math.max(1, Math.round(user.spec.mag * ability.power - target.spec.def / 2));
		return { target, hit: 100, amount, side };
	}
	const dh = field.height(x, y) - field.height(target.x, target.y);
	const heightMod = Math.max(0.75, Math.min(1.5, 1 + dh / 160));
	const sideMod = side === 'back' ? 1.4 : side === 'side' ? 1.2 : 1;
	const amount = Math.max(1, Math.round(user.spec.atk * ability.power * heightMod * sideMod - target.spec.def));
	const base = side === 'back' ? 100 : side === 'side' ? 90 : 78;
	const hit = Math.max(5, Math.min(100, base - target.spec.evade + (dh > 0 ? 5 : 0)));
	return { target, hit, amount, side };
}

/**
 * Advances the clock until a unit's charge time reaches 100.
 *
 * @param units - All units; the living ones gain `spd` per tick.
 *
 * @returns The unit whose turn it is: the one with the highest CT, ties broken by id.
 */
export function nextTurn(units: Unit[]): Unit {
	const living = units.filter(u => u.alive);
	for (let guard = 0; guard < 1000; guard++) {
		const ready = living.filter(u => u.ct >= 100).sort((a, b) => b.ct - a.ct || a.id - b.id);
		if (ready.length) { return ready[0]; }
		for (const u of living) { u.ct += u.spec.spd; }
	}
	return living[0];
}

/**
 * Predicts the next turns without changing the units, for the turn order display.
 *
 * @param units - All units.
 * @param current - The unit acting now (first in the list), or null.
 * @param count - How many turns to predict.
 *
 * @returns Units in the order they will act.
 */
export function turnOrder(units: Unit[], current: Unit | null, count: number): Unit[] {
	const sim = units.filter(u => u.alive).map(u => ({ u, ct: u === current ? 0 : u.ct }));
	const out: Unit[] = current ? [current] : [];
	for (let guard = 0; out.length < count && guard < 2000; guard++) {
		const ready = sim.filter(s => s.ct >= 100).sort((a, b) => b.ct - a.ct || a.u.id - b.u.id);
		if (ready.length) {
			out.push(ready[0].u);
			ready[0].ct -= 100;
			continue;
		}
		for (const s of sim) { s.ct += s.u.spec.spd; }
	}
	return out;
}

/**
 * Charge time a unit keeps after its turn: FFT style, acting and moving cost the most.
 */
export function endTurn(unit: Unit): void {
	unit.ct = Math.max(0, unit.ct - (unit.moved && unit.acted ? 100 : unit.moved || unit.acted ? 80 : 60));
	unit.moved = unit.acted = false;
}

/** The direction (index into `DIRS`) that points most closely from one tile to another. */
export function faceTowards(fromX: number, fromY: number, toX: number, toY: number, fallback: number): number {
	const dx = toX - fromX, dy = toY - fromY;
	if (!dx && !dy) { return fallback; }
	if (Math.abs(dx) >= Math.abs(dy)) { return dx > 0 ? 3 : 1; }
	return dy > 0 ? 0 : 2;
}

/** What an AI unit decides to do on its turn. */
export interface Plan {
	/** Where to move first; null to stay. */
	move: Reach | null;
	/** The ability and its target tile, or null to only move. */
	ability: Ability | null;
	tx: number;
	ty: number;
	/** The direction to face at the end. */
	facing: number;
}

/**
 * The enemy AI: tries every reachable tile with every affordable ability against every
 * target tile and picks the best expected outcome (damage, kills, heals; minus damage
 * to its own side). Without anything to hit it walks towards the nearest opponent and
 * prefers high ground.
 *
 * @param unit - The unit to plan for.
 * @param field - The terrain.
 * @param units - All units.
 *
 * @returns The plan.
 */
export function planTurn(unit: Unit, field: Battlefield, units: Unit[]): Plan {
	const tiles = reachable(unit, field, units);
	const living = units.filter(u => u.alive);
	const at = new Map<number, Unit>();
	for (const u of living) { at.set(key(u.x, u.y), u); }
	const foes = living.filter(u => u.team !== unit.team);

	let best: Plan | null = null, bestScore = 0;
	for (const reach of tiles.values()) {
		// Pretend the unit stands on the tile
		const ox = unit.x, oy = unit.y;
		at.delete(key(ox, oy));
		at.set(key(reach.x, reach.y), unit);
		unit.x = reach.x; unit.y = reach.y;
		const highGround = field.height(reach.x, reach.y) / 128;

		for (const ability of unit.abilities) {
			if (ability.mp > unit.mp) { continue; }
			for (const t of targetTiles(unit, ability, field).values()) {
				let score = 0;
				for (const a of areaTiles(ability, field, t.x, t.y)) {
					const target = at.get(key(a.x, a.y));
					if (!target || (target === unit && ability.kind !== 'heal')) { continue; }
					const f = forecast(unit, ability, target, field);
					const friendly = target.team === unit.team;
					if (ability.kind === 'heal') {
						if (friendly && target.hp < target.spec.hp * 0.6) { score += -f.amount * 1.2; }
						continue;
					}
					const expected = (f.hit / 100) * Math.min(f.amount, target.hp);
					const kill = f.amount >= target.hp ? 40 * (f.hit / 100) : 0;
					score += friendly ? -(expected + kill) * 1.5 : expected + kill;
				}
				if (score <= 0) { continue; } // Hits nothing worth hitting
				score += highGround - reach.cost * 0.1;
				if (score > bestScore) {
					bestScore = score;
					best = { move: reach, ability, tx: t.x, ty: t.y, facing: faceTowards(reach.x, reach.y, t.x, t.y, unit.facing) };
				}
			}
		}
		at.delete(key(reach.x, reach.y));
		at.set(key(ox, oy), unit);
		unit.x = ox; unit.y = oy;
	}
	if (best) { return best; }

	// Nothing in reach: close in on the nearest opponent (by walking distance)
	const far = reachable(unit, field, units.filter(u => u.team === unit.team), 40);
	let goal: Reach | null = null;
	for (const foe of foes) {
		for (const [dx, dy] of DIRS) {
			const r = far.get(key(foe.x + dx, foe.y + dy));
			if (r && (!goal || r.cost < goal.cost)) { goal = r; }
		}
	}
	let move: Reach | null = null;
	if (goal) {
		// Walk back along the path to the furthest tile that is reachable this turn
		for (let r: Reach | null = goal; r; r = r.from) {
			const mine = tiles.get(key(r.x, r.y));
			if (mine) { move = mine; break; }
		}
	}
	const dest = move ?? { x: unit.x, y: unit.y };
	const nearest = foes.sort((a, b) => Math.abs(a.x - dest.x) + Math.abs(a.y - dest.y) - Math.abs(b.x - dest.x) - Math.abs(b.y - dest.y))[0];
	return {
		move, ability: null, tx: 0, ty: 0,
		facing: nearest ? faceTowards(dest.x, dest.y, nearest.x, nearest.y, unit.facing) : unit.facing
	};
}
