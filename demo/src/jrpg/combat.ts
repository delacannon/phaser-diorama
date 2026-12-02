import {
	type Element, HEROES, type ItemDef, type Member, MONSTERS, type MonsterDef, type Rng, SKILLS, type SkillDef, type Stats,
	type StatusId, knownSkills, memberStats
} from './data';

/**
 * The rules of the turn based battles, free of any drawing (battle.ts shows what happens
 * here). The formulas:
 *
 *   damage = (STAT x 2 x power - DEF of the target), at least 1
 *            x a random spread of 0.9 .. 1.1
 *            x 1.5 if the target is weak to the element, x 0.5 if it resists it
 *            x 1.5 on a critical hit (8 % chance)
 *            x 0.5 if the target guards
 *   healing = (MAG x 2 x power + 4) x spread
 *   STAT is ATK or MAG of the user. `atkUp` x 1.3 / `atkDown` x 0.75 scale ATK and MAG,
 *   `defUp` x 1.5 / `defDown` x 0.6 scale DEF.
 *   poison = 8 % of max HP (at most 12) at the end of the own turn; the boss is immune
 *   to sleep and stun
 *   running away works with 55 % + 5 % per point the party is faster on average
 *   (30 % .. 90 %), never against a boss.
 */

/** Factor of a buff or debuff on the stats it changes. */
const MODS: Partial<Record<StatusId, { stats: (keyof Stats)[]; factor: number }>> = {
	atkUp: { stats: ['atk', 'mag'], factor: 1.3 }, atkDown: { stats: ['atk', 'mag'], factor: 0.75 },
	defUp: { stats: ['def'], factor: 1.5 }, defDown: { stats: ['def'], factor: 0.6 }
};
/** A buff and the debuff that cancel each other. */
const OPPOSITE: Partial<Record<StatusId, StatusId>> = { atkUp: 'atkDown', atkDown: 'atkUp', defUp: 'defDown', defDown: 'defUp' };
/** Short labels of the conditions for the HUD. */
export const STATUS_LABEL: Record<StatusId, string> = {
	poison: 'PSN', sleep: 'SLP', stun: 'STN', guard: 'GRD', atkUp: 'ATK+', defUp: 'DEF+', atkDown: 'ATK-', defDown: 'DEF-'
};

/** One side's member in a battle: a hero or a monster. */
export interface Fighter {
	/** Name shown in messages. */
	name: string;
	/** True for heroes. */
	party: boolean;
	/** The saved party member behind a hero; HP and MP are written back after the battle. */
	member?: Member;
	/** Id of the monster (key of `MONSTERS`). */
	monster?: string;
	/** The monster's definition. */
	def?: MonsterDef;
	/** Unmodified stats; `hp`/`mp` are the maximum values. */
	stats: Stats;
	/** Current HP; 0 = down. */
	hp: number;
	/** Current MP. */
	mp: number;
	/** Active conditions with the turns they still last. */
	status: Partial<Record<StatusId, number>>;
	/** Element that hurts more. */
	weak?: Element;
	/** Element that hurts less. */
	resist?: Element;
	/** Skill ids a hero can pick. */
	skills: string[];
	/** Own turns taken so far; drives the patterns of the monsters. */
	turns: number;
	/** 0, or 1 once the boss has changed its pattern. */
	phase: number;
}

/** What happened to one target of an action; battle.ts turns it into numbers and flashes. */
export interface Hit {
	/** Who was hit, healed or changed. */
	target: Fighter;
	/** HP lost or restored; 0 for pure status moves. */
	amount: number;
	/** True if `amount` was restored. */
	heal?: boolean;
	/** True for a critical hit. */
	crit?: boolean;
	/** True if the element hit a weakness. */
	weak?: boolean;
	/** True if the element was resisted. */
	resist?: boolean;
	/** The condition that was applied, if any. */
	status?: StatusId;
	/** True if a status move failed. */
	miss?: boolean;
	/** Text to show instead of the amount, e.g. '+15 MP'. */
	text?: string;
}

/**
 * Creates the fighter of a party member.
 *
 * @param member - The party member; its current HP and MP are taken over.
 *
 * @returns The fighter.
 */
export function heroFighter(member: Member): Fighter {
	return {
		name: HEROES[member.id].name, party: true, member, stats: memberStats(member), hp: member.hp, mp: member.mp,
		status: {}, skills: knownSkills(member), turns: 0, phase: 0
	};
}

/**
 * Creates the fighter of a monster.
 *
 * @param id - Key of `MONSTERS`.
 * @param suffix - Appended to the name to tell several of a kind apart, e.g. ' B'.
 *
 * @returns The fighter, at full HP.
 */
export function monsterFighter(id: string, suffix = ''): Fighter {
	const def = MONSTERS[id];
	return {
		name: def.name + suffix, party: false, monster: id, def, stats: { ...def.stats }, hp: def.stats.hp, mp: 0,
		status: {}, weak: def.weak, resist: def.resist, skills: [], turns: 0, phase: 0
	};
}

/**
 * A stat of a fighter with its buffs and debuffs applied.
 *
 * @param fighter - The fighter.
 * @param stat - Which stat.
 *
 * @returns The effective value.
 */
export function effective(fighter: Fighter, stat: keyof Stats): number {
	let value = fighter.stats[stat];
	for (const id in fighter.status) {
		const mod = MODS[id as StatusId];
		if (mod?.stats.includes(stat)) { value *= mod.factor; }
	}
	return value;
}

/**
 * Lets a fighter use a skill on its targets: takes the MP, deals damage or heals and
 * applies the condition of the skill. See the formulas at the top of this file.
 *
 * @param rng - The random numbers for spread, criticals and chances.
 * @param user - Who acts.
 * @param skill - What is used.
 * @param targets - Who is aimed at; fighters that are down are skipped.
 *
 * @returns One entry per target that was affected.
 */
export function useSkill(rng: Rng, user: Fighter, skill: SkillDef, targets: Fighter[]): Hit[] {
	const hits: Hit[] = [];
	user.mp -= skill.cost;
	for (const target of targets) {
		if (target.hp <= 0) { continue; }
		const hit: Hit = { target, amount: 0 };
		const spread = 0.9 + rng.next() * 0.2;
		if (skill.heal) {
			hit.heal = true;
			hit.amount = Math.min(target.stats.hp - target.hp, Math.round((effective(user, 'mag') * 2 * skill.power + 4) * spread));
			target.hp += hit.amount;
		}
		else if (skill.power > 0) {
			let amount = Math.max(1, effective(user, skill.stat) * 2 * skill.power - effective(target, 'def')) * spread;
			hit.weak = !!skill.element && skill.element === target.weak;
			hit.resist = !!skill.element && skill.element === target.resist;
			hit.crit = rng.next() < 0.08;
			amount *= (hit.weak ? 1.5 : 1) * (hit.resist ? 0.5 : 1) * (hit.crit ? 1.5 : 1) * (target.status.guard ? 0.5 : 1);
			hit.amount = Math.min(target.hp, Math.max(1, Math.round(amount)));
			target.hp -= hit.amount;
			delete target.status.sleep; // Pain wakes a sleeper
		}
		if (skill.status && target.hp > 0) {
			// The boss cannot be put to sleep or stunned
			const immune = !!target.def?.immune && (skill.status.id === 'sleep' || skill.status.id === 'stun');
			if (!immune && rng.next() < (skill.status.chance ?? 1)) {
				const id = skill.status.id, opposite = OPPOSITE[id];
				hit.status = id;
				// A buff first cancels the matching debuff (and the other way round)
				if (opposite && target.status[opposite]) { delete target.status[opposite]; }
				else { target.status[id] = skill.status.turns; }
			}
			else if (!skill.power) { hit.miss = true; }
		}
		hits.push(hit);
	}
	return hits;
}

/**
 * Uses a consumable item on a hero, in battle or from the pause menu.
 *
 * @param item - The item: a `heal`, `mp`, `cure` or `revive` item.
 * @param target - Who gets it.
 *
 * @returns What it did, or null if it has no effect on the target (nothing is used up).
 */
export function useItem(item: ItemDef, target: Fighter): Hit | null {
	const down = target.hp <= 0, power = item.power ?? 0;
	if (item.kind === 'heal' && !down && target.hp < target.stats.hp) {
		const amount = Math.min(power, target.stats.hp - target.hp);
		target.hp += amount;
		return { target, amount, heal: true };
	}
	if (item.kind === 'mp' && !down && target.mp < target.stats.mp) {
		const amount = Math.min(power, target.stats.mp - target.mp);
		target.mp += amount;
		return { target, amount: 0, heal: true, text: `+${amount} MP` };
	}
	if (item.kind === 'cure' && target.status.poison) {
		delete target.status.poison;
		return { target, amount: 0, heal: true, text: 'CURED' };
	}
	if (item.kind === 'revive' && down) {
		target.hp = Math.round((target.stats.hp * power) / 100);
		return { target, amount: target.hp, heal: true };
	}
	return null;
}

/**
 * Starts the turn of a fighter: its guard ends, and sleep or stun make it lose the turn.
 *
 * @param fighter - Whose turn it is.
 *
 * @returns The condition that makes it skip the turn, or null if it can act.
 */
export function beginTurn(fighter: Fighter): 'sleep' | 'stun' | null {
	delete fighter.status.guard;
	fighter.turns++;
	for (const id of ['sleep', 'stun'] as const) {
		if (fighter.status[id]) {
			if (--fighter.status[id]! <= 0) { delete fighter.status[id]; }
			return id;
		}
	}
	return null;
}

/**
 * Ends the turn of a fighter: poison hurts, then the counters of poison, buffs and
 * debuffs run down.
 *
 * @param fighter - Whose turn ends.
 *
 * @returns The poison damage as a hit, or null without poison.
 */
export function endTurn(fighter: Fighter): Hit | null {
	let hit: Hit | null = null;
	if (fighter.status.poison && fighter.hp > 0) {
		const amount = Math.min(fighter.hp, 12, Math.max(1, Math.round(fighter.stats.hp * 0.08)));
		fighter.hp -= amount;
		hit = { target: fighter, amount, status: 'poison' };
	}
	for (const id of ['poison', 'atkUp', 'defUp', 'atkDown', 'defDown'] as const) {
		if (fighter.status[id] && --fighter.status[id]! <= 0) { delete fighter.status[id]; }
	}
	return hit;
}

/**
 * The order in which the fighters act in a round: fastest first (effective SPD plus a
 * random 0..2 to break ties). The boss acts a second time at the end of the round once
 * it is in its second phase.
 *
 * @param rng - The random numbers.
 * @param fighters - Everybody in the battle.
 *
 * @returns The living fighters in turn order.
 */
export function turnOrder(rng: Rng, fighters: Fighter[]): Fighter[] {
	const order = fighters.filter(f => f.hp > 0)
		.map(f => ({ f, speed: effective(f, 'spd') + rng.next() * 2 }))
		.sort((a, b) => b.speed - a.speed).map(e => e.f);
	return order.concat(order.filter(f => f.def?.ai === 'boss' && f.phase === 1));
}

/**
 * The chance that the party gets away, see the formulas at the top of this file.
 *
 * @param party - The heroes.
 * @param foes - The monsters.
 *
 * @returns The chance as 0..1.
 */
export function runChance(party: Fighter[], foes: Fighter[]): number {
	const avg = (list: Fighter[]): number => {
		const alive = list.filter(f => f.hp > 0);
		return alive.reduce((sum, f) => sum + effective(f, 'spd'), 0) / Math.max(1, alive.length);
	};
	return Math.min(0.9, Math.max(0.3, 0.55 + 0.05 * (avg(party) - avg(foes))));
}

/** What a monster decided to do. `phase` marks the turn in which the boss changes. */
export interface Action { skill: SkillDef; targets: Fighter[]; phase?: boolean }

/**
 * Picks the move of a monster. Each kind has its own behaviour:
 *  - `basic` attacks a random hero
 *  - `sting` poisons with 40 % of its moves
 *  - `spore` hits the whole party every second turn
 *  - `healer` heals the weakest ally that is below half HP, else attacks
 *  - `drummer` raises the ATK of all allies on its first and every third turn
 *  - `shade` stuns with 35 % of its moves
 *  - `boss` cycles claw / smother / claw / dim; below 50 % HP it spends one turn to
 *    change (new weakness, `phase` = 1, from then on two moves per round, see
 *    `turnOrder()`) and cycles night tide / claw / smother instead.
 *
 * @param rng - The random numbers.
 * @param user - The monster whose turn it is; `user.turns` counts from 1.
 * @param allies - All monsters.
 * @param foes - All heroes.
 *
 * @returns The move and its targets.
 */
export function chooseAction(rng: Rng, user: Fighter, allies: Fighter[], foes: Fighter[]): Action {
	const alive = foes.filter(f => f.hp > 0), friends = allies.filter(f => f.hp > 0);
	const one = (): Fighter[] => [rng.pick(alive)];
	const act = (id: string): Action => {
		const skill = SKILLS[id];
		const targets = skill.target === 'foe' ? one() : skill.target === 'foes' ? alive : skill.target === 'allies' ? friends : [user];
		return { skill, targets };
	};
	const turn = user.turns;

	switch (user.def?.ai) {
		case 'sting': return act(rng.next() < 0.4 ? 'sting' : 'attack');
		case 'spore': return act(turn % 2 === 0 ? 'spores' : 'attack');
		case 'healer': {
			const hurt = friends.filter(f => f.hp < f.stats.hp / 2).sort((a, b) => a.hp / a.stats.hp - b.hp / b.stats.hp)[0];
			return hurt ? { skill: SKILLS.croon, targets: [hurt] } : act('attack');
		}
		case 'drummer': return act(turn % 3 === 1 ? 'warbeat' : 'attack');
		case 'shade': return act(rng.next() < 0.35 ? 'daze' : 'attack');
		case 'boss':
			if (user.phase === 0 && user.hp < user.stats.hp / 2) {
				// The pattern change: it costs the boss a turn and swaps its weakness
				user.phase = 1;
				user.weak = 'fire';
				user.resist = 'gale';
				return { skill: SKILLS.dim, targets: alive, phase: true };
			}
			return act(user.phase ? ['nighttide', 'claw', 'smother'][turn % 3] : ['claw', 'smother', 'claw', 'dim'][(turn - 1) % 4]);
		default: return act('attack');
	}
}

/**
 * Writes HP and MP of the heroes back to the saved party. A hero that went down gets
 * up with 1 HP after a battle that was won or fled.
 *
 * @param party - The fighters of the heroes.
 */
export function syncParty(party: Fighter[]): void {
	for (const fighter of party) {
		if (fighter.member) {
			fighter.member.hp = Math.max(1, fighter.hp);
			fighter.member.mp = fighter.mp;
		}
	}
}
