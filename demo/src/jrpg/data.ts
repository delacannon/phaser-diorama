/**
 * The game data of "Wisp Tale": elements, skills, items, heroes, monsters, encounter
 * groups and the saved game state. Nothing in this file touches Phaser or the plugin.
 */

/** The three elements of magic. Monsters can be weak to one and resist another. */
export type Element = 'fire' | 'frost' | 'gale';
/** The party members. */
export type HeroId = 'nira' | 'tobb' | 'sel';
/** The two maps of the game. */
export type MapId = 'village' | 'wilds';
/** The numbers of a fighter. `hp` and `mp` are the maximum values. */
export interface Stats { hp: number; mp: number; atk: number; def: number; mag: number; spd: number }
/**
 * Conditions with a turn counter: `poison` hurts at the end of the own turn, `sleep` and
 * `stun` skip turns (damage wakes a sleeper), `guard` halves damage until the next own
 * turn, the others scale ATK+MAG or DEF (see `MODS` in combat.ts).
 */
export type StatusId = 'poison' | 'sleep' | 'stun' | 'guard' | 'atkUp' | 'defUp' | 'atkDown' | 'defDown';

/** Something a fighter can do in battle: a hero skill, a monster move or the plain attack. */
export interface SkillDef {
	/** Name shown in menus and in the battle message. */
	name: string;
	/** MP needed. */
	cost: number;
	/** Who it is aimed at, seen from the user: one foe, all foes, one ally or all allies. */
	target: 'foe' | 'foes' | 'ally' | 'allies';
	/** Strength factor of damage or healing; 0 for pure status moves. */
	power: number;
	/** The stat the damage or healing is calculated from. */
	stat: 'atk' | 'mag';
	/** True if `power` heals instead of hurting. */
	heal?: boolean;
	/** Element of the damage; physical moves have none. */
	element?: Element;
	/** A condition put on every target: for `turns` turns, with a `chance` of 0..1 (default 1). */
	status?: { id: StatusId; turns: number; chance?: number };
	/** One line for the menu. */
	text: string;
}

/** All skills and monster moves by id. */
export const SKILLS: Record<string, SkillDef> = {
	attack: { name: 'Attack', cost: 0, target: 'foe', power: 1, stat: 'atk', text: 'A plain strike.' },
	// Nira
	spark: { name: 'Spark', cost: 4, target: 'foe', power: 1.4, stat: 'mag', element: 'fire', text: 'Fire damage to one foe.' },
	mend: { name: 'Mend', cost: 5, target: 'ally', power: 1.5, stat: 'mag', heal: true, text: 'Heals one ally.' },
	rally: { name: 'Rally', cost: 6, target: 'allies', power: 0, stat: 'mag', status: { id: 'atkUp', turns: 3 }, text: 'Party ATK and MAG up for 3 turns.' },
	flarewave: { name: 'Flare Wave', cost: 9, target: 'foes', power: 1.1, stat: 'mag', element: 'fire', text: 'Fire damage to all foes.' },
	// Tobb
	bash: { name: 'Bash', cost: 3, target: 'foe', power: 1.3, stat: 'atk', status: { id: 'stun', turns: 1, chance: 0.4 }, text: 'Heavy blow that may stun.' },
	brace: { name: 'Brace', cost: 5, target: 'allies', power: 0, stat: 'atk', status: { id: 'defUp', turns: 3 }, text: 'Party DEF up for 3 turns.' },
	frostflask: { name: 'Frost Flask', cost: 7, target: 'foes', power: 1.5, stat: 'atk', element: 'frost', text: 'Frost damage to all foes.' },
	rust: { name: 'Rust Powder', cost: 4, target: 'foe', power: 0, stat: 'atk', status: { id: 'defDown', turns: 3 }, text: 'One foe: DEF down for 3 turns.' },
	// Sel
	gale: { name: 'Gale', cost: 4, target: 'foe', power: 1.4, stat: 'mag', element: 'gale', text: 'Gale damage to one foe.' },
	lullaby: { name: 'Lullaby', cost: 5, target: 'foe', power: 0, stat: 'mag', status: { id: 'sleep', turns: 2, chance: 0.75 }, text: 'Sings one foe to sleep.' },
	chorus: { name: 'Chorus', cost: 9, target: 'allies', power: 1, stat: 'mag', heal: true, text: 'Heals the whole party.' },
	tempest: { name: 'Tempest', cost: 10, target: 'foes', power: 1.15, stat: 'mag', element: 'gale', text: 'Gale damage to all foes.' },
	// Monsters
	sting: { name: 'Venom Sting', cost: 0, target: 'foe', power: 0.7, stat: 'atk', status: { id: 'poison', turns: 3 }, text: '' },
	spores: { name: 'Spore Burst', cost: 0, target: 'foes', power: 0.8, stat: 'mag', text: '' },
	croon: { name: 'Bell Croon', cost: 0, target: 'ally', power: 1.2, stat: 'mag', heal: true, text: '' },
	warbeat: { name: 'War Beat', cost: 0, target: 'allies', power: 0, stat: 'atk', status: { id: 'atkUp', turns: 3 }, text: '' },
	daze: { name: 'Cinder Daze', cost: 0, target: 'foe', power: 0.8, stat: 'mag', element: 'fire', status: { id: 'stun', turns: 1, chance: 0.6 }, text: '' },
	claw: { name: 'Hollow Claw', cost: 0, target: 'foe', power: 1.25, stat: 'atk', text: '' },
	smother: { name: 'Smother', cost: 0, target: 'foe', power: 0.8, stat: 'mag', status: { id: 'poison', turns: 3 }, text: '' },
	dim: { name: 'Dimming Hush', cost: 0, target: 'foes', power: 0, stat: 'mag', status: { id: 'atkDown', turns: 3 }, text: '' },
	nighttide: { name: 'Night Tide', cost: 0, target: 'foes', power: 0.85, stat: 'mag', text: '' }
};

/** A thing in the bag: a consumable, a piece of gear or a key item. */
export interface ItemDef {
	/** Name shown in menus. */
	name: string;
	/** `heal`/`mp` restore `power` points, `cure` removes poison, `revive` raises a fallen ally. */
	kind: 'heal' | 'mp' | 'cure' | 'revive' | 'weapon' | 'charm' | 'key';
	/** Points restored by `heal` and `mp` items; percent of max HP for `revive`. */
	power?: number;
	/** Stat bonus of gear while it is equipped. */
	bonus?: Partial<Stats>;
	/** Price in the shop, in gold; 0 = not sold. */
	price: number;
	/** One line for the menu. */
	text: string;
}

/** All items by id. */
export const ITEMS: Record<string, ItemDef> = {
	tonic: { name: 'Dew Tonic', kind: 'heal', power: 30, price: 8, text: 'Restores 30 HP.' },
	nectar: { name: 'Glow Nectar', kind: 'mp', power: 15, price: 14, text: 'Restores 15 MP.' },
	clearleaf: { name: 'Clearleaf', kind: 'cure', price: 5, text: 'Cures poison.' },
	rekindle: { name: 'Rekindle Coal', kind: 'revive', power: 50, price: 30, text: 'Raises a fallen ally with half HP.' },
	snuffer: { name: 'Brass Snuffer', kind: 'weapon', bonus: { atk: 3 }, price: 28, text: 'Weapon. ATK +3.' },
	wand: { name: 'Glass Wand', kind: 'weapon', bonus: { mag: 3 }, price: 28, text: 'Weapon. MAG +3.' },
	mosscharm: { name: 'Moss Charm', kind: 'charm', bonus: { def: 2 }, price: 22, text: 'Charm. DEF +2.' },
	feather: { name: 'Swift Feather', kind: 'charm', bonus: { spd: 4 }, price: 0, text: 'Charm. SPD +4.' },
	pendant: { name: 'Ember Pendant', kind: 'charm', bonus: { atk: 2, mag: 2 }, price: 0, text: 'Charm. ATK +2, MAG +2.' },
	key: { name: 'Lamp Key', kind: 'key', price: 0, text: 'Opens the bridge gate of Emberlee.' },
	shard: { name: 'Ember Shard', kind: 'key', price: 0, text: 'A splinter of the Glowwell\'s flame.' }
};

/** What the shop of Emberlee sells, as item ids. */
export const SHOP = ['tonic', 'nectar', 'clearleaf', 'rekindle', 'snuffer', 'wand', 'mosscharm'];
/** Price of a night at the inn, in gold. */
export const INN_PRICE = 10;

/** A playable character: stats at level 1, growth per level and the skills by level. */
export interface HeroDef {
	/** Name shown everywhere. */
	name: string;
	/** Stats at level 1. */
	base: Stats;
	/** Added per level above 1 (fractions add up, the result is rounded down). */
	growth: Stats;
	/** [level, skill id]: the skill is known from that level on. */
	skills: [number, string][];
}

/** The three heroes. */
export const HEROES: Record<HeroId, HeroDef> = {
	nira: {
		name: 'Nira',
		base: { hp: 34, mp: 12, atk: 7, def: 4, mag: 7, spd: 6 },
		growth: { hp: 7, mp: 3, atk: 2, def: 1.5, mag: 2, spd: 1 },
		skills: [[1, 'spark'], [2, 'mend'], [3, 'rally'], [4, 'flarewave']]
	},
	tobb: {
		name: 'Tobb',
		base: { hp: 42, mp: 8, atk: 8, def: 6, mag: 4, spd: 4 },
		growth: { hp: 9, mp: 2, atk: 2.5, def: 2, mag: 1, spd: 1 },
		skills: [[1, 'bash'], [2, 'brace'], [3, 'frostflask'], [4, 'rust']]
	},
	sel: {
		name: 'Sel',
		base: { hp: 27, mp: 16, atk: 4, def: 3, mag: 9, spd: 8 },
		growth: { hp: 6, mp: 4, atk: 1, def: 1, mag: 2.5, spd: 1.5 },
		skills: [[1, 'gale'], [1, 'lullaby'], [3, 'chorus'], [4, 'tempest']]
	}
};

/** How a monster picks its moves; see `chooseAction()` in combat.ts. */
export type AiId = 'basic' | 'sting' | 'spore' | 'healer' | 'drummer' | 'shade' | 'boss';

/** A kind of monster. */
export interface MonsterDef {
	/** Name shown in battle. */
	name: string;
	/** Its numbers; `mp` is unused. */
	stats: Stats;
	/** Experience for every living party member when it is beaten. */
	xp: number;
	/** Gold it leaves. */
	gold: number;
	/** Element that deals x1.5 damage. */
	weak?: Element;
	/** Element that deals x0.5 damage. */
	resist?: Element;
	/** [item id, chance 0..1] of a drop. */
	drop?: [string, number];
	/** Its behaviour. */
	ai: AiId;
	/** Height above the ground it hovers at, in world units. */
	hover?: number;
	/** True if sleep and stun never work on it. */
	immune?: boolean;
}

/** All monsters by id; the id is also the prefix of the sprite frames (see sprites.ts). */
export const MONSTERS: Record<string, MonsterDef> = {
	mossling: { name: 'Mossling', stats: { hp: 18, mp: 0, atk: 6, def: 2, mag: 0, spd: 4 }, xp: 4, gold: 4, weak: 'fire', resist: 'gale', drop: ['tonic', 0.2], ai: 'basic' },
	gnat: { name: 'Dusk Gnat', stats: { hp: 14, mp: 0, atk: 5, def: 1, mag: 0, spd: 9 }, xp: 5, gold: 4, weak: 'gale', drop: ['clearleaf', 0.3], ai: 'sting', hover: 22 },
	puff: { name: 'Bog Puff', stats: { hp: 24, mp: 0, atk: 5, def: 3, mag: 6, spd: 3 }, xp: 6, gold: 5, weak: 'frost', resist: 'gale', drop: ['tonic', 0.25], ai: 'spore' },
	toad: { name: 'Bell Toad', stats: { hp: 26, mp: 0, atk: 7, def: 3, mag: 7, spd: 5 }, xp: 7, gold: 6, weak: 'gale', resist: 'frost', drop: ['nectar', 0.2], ai: 'healer' },
	drummer: { name: 'Thorn Drummer', stats: { hp: 32, mp: 0, atk: 8, def: 4, mag: 0, spd: 5 }, xp: 8, gold: 7, weak: 'fire', drop: ['tonic', 0.3], ai: 'drummer' },
	shade: { name: 'Cinder Shade', stats: { hp: 58, mp: 0, atk: 10, def: 4, mag: 9, spd: 7 }, xp: 18, gold: 16, weak: 'frost', resist: 'fire', drop: ['rekindle', 1], ai: 'shade', hover: 8 },
	hush: { name: 'The Hush', stats: { hp: 540, mp: 0, atk: 13, def: 6, mag: 12, spd: 6 }, xp: 60, gold: 80, weak: 'gale', resist: 'frost', ai: 'boss', hover: 6, immune: true }
};

/**
 * Random encounter groups (monster ids, 1-4 per group): `near` around the entrance of the
 * wilds, `deep` in its northern half.
 */
export const ENCOUNTERS: Record<'near' | 'deep', string[][]> = {
	near: [['mossling', 'mossling'], ['mossling', 'gnat'], ['gnat', 'gnat'], ['puff', 'mossling']],
	deep: [
		['toad', 'mossling', 'gnat'], ['drummer', 'mossling'], ['puff', 'toad'], ['drummer', 'gnat', 'gnat'],
		['toad', 'puff', 'mossling', 'gnat']
	]
};

/** The story flags, in the order of the quest. */
export type Flag = 'elder' | 'tobb' | 'sel' | 'shard1' | 'shard2' | 'lair' | 'boss' | 'lit';

/** One party member as it is saved: `hp`/`mp` are the current values. */
export interface Member { id: HeroId; level: number; xp: number; hp: number; mp: number; weapon: string | null; charm: string | null }

/** Everything that is saved: where the hero is, the party, the bag and the story. */
export interface GameState {
	/** Format of the save; a save with another version is ignored. */
	version: number;
	/** Map the hero is on. */
	map: MapId;
	/** Tile column of the hero. */
	x: number;
	/** Tile row of the hero. */
	y: number;
	/** Direction the hero looks in: 0 down (south), 1 left, 2 up, 3 right. */
	facing: number;
	/** The party, leader first. */
	party: Member[];
	/** The bag: item id -> count. */
	items: Record<string, number>;
	/** Gold. */
	gold: number;
	/** Story flags that are set. */
	flags: Partial<Record<Flag, boolean>>;
	/** Ids of the chests that were opened. */
	chests: string[];
	/** The topic each NPC last talked about (see story.ts), for the speech markers. */
	heard: Record<string, string>;
	/** Steps walked in total. */
	steps: number;
	/** Battles won. */
	wins: number;
}

/** Version of the save format; see `GameState.version`. */
const SAVE_VERSION = 2;
/** The localStorage key of the single save slot. */
const SAVE_KEY = 'jrpg-wisp-tale-save';

/**
 * Creates a party member at a level, with full HP and MP.
 *
 * @param id - Which hero.
 * @param level - The level to start at; the experience is set to the start of that level.
 *
 * @returns The new member.
 */
export function createMember(id: HeroId, level: number): Member {
	const member: Member = { id, level, xp: totalXp(level), hp: 0, mp: 0, weapon: null, charm: null };
	const stats = memberStats(member);
	member.hp = stats.hp;
	member.mp = stats.mp;
	return member;
}

/**
 * Creates the state of a new game: Nira alone on the plaza of the village.
 *
 * @returns The fresh state.
 */
export function newGame(): GameState {
	return {
		version: SAVE_VERSION, map: 'village', x: 6, y: 13, facing: 2, party: [createMember('nira', 1)],
		items: { tonic: 2 }, gold: 40, flags: {}, chests: [], heard: {}, steps: 0, wins: 0
	};
}

/**
 * Experience needed to get from a level to the next one: 3 L^2 + 7 L (10, 26, 48, 76 ...).
 *
 * @param level - The current level.
 *
 * @returns The experience points of that step.
 */
export function xpForNext(level: number): number {
	return 3 * level * level + 7 * level;
}

/**
 * Total experience at which a level starts.
 *
 * @param level - The level.
 *
 * @returns The sum of `xpForNext()` of all levels below it.
 */
export function totalXp(level: number): number {
	let sum = 0;
	for (let l = 1; l < level; l++) { sum += xpForNext(l); }
	return sum;
}

/**
 * The stats of a party member: base + growth x (level - 1), rounded down, plus the
 * bonuses of the equipped weapon and charm.
 *
 * @param member - The party member.
 *
 * @returns Its current stats (`hp`/`mp` are the maximum values).
 */
export function memberStats(member: Member): Stats {
	const def = HEROES[member.id];
	const stats = {} as Stats;
	for (const key of ['hp', 'mp', 'atk', 'def', 'mag', 'spd'] as const) {
		stats[key] = Math.floor(def.base[key] + def.growth[key] * (member.level - 1));
		for (const gear of [member.weapon, member.charm]) {
			stats[key] += (gear && ITEMS[gear].bonus?.[key]) || 0;
		}
	}
	return stats;
}

/**
 * The skills a party member knows at its level.
 *
 * @param member - The party member.
 *
 * @returns The skill ids, in the order they are learned.
 */
export function knownSkills(member: Member): string[] {
	return HEROES[member.id].skills.filter(([level]) => level <= member.level).map(([, id]) => id);
}

/**
 * Gives experience to a party member and levels it up as often as it is due. A level up
 * raises the current HP and MP by the growth of the maximum.
 *
 * @param member - The party member.
 * @param xp - Experience points to add.
 *
 * @returns One line of text per event: each new level and each skill learned.
 */
export function gainXp(member: Member, xp: number): string[] {
	const lines: string[] = [];
	const name = HEROES[member.id].name;
	member.xp += xp;
	while (member.xp >= totalXp(member.level + 1)) {
		const before = memberStats(member);
		member.level++;
		const after = memberStats(member);
		member.hp += after.hp - before.hp;
		member.mp += after.mp - before.mp;
		lines.push(`${name} reaches level ${member.level}!  HP +${after.hp - before.hp}  ATK +${after.atk - before.atk}  MAG +${after.mag - before.mag}`);
		for (const [level, id] of HEROES[member.id].skills) {
			if (level === member.level) { lines.push(`${name} learns ${SKILLS[id].name}!`); }
		}
	}
	return lines;
}

/**
 * Adds items to the bag (or takes them out with a negative count).
 *
 * @param state - The game state.
 * @param id - Item id.
 * @param count - How many to add. Default 1.
 */
export function addItem(state: GameState, id: string, count = 1): void {
	state.items[id] = (state.items[id] ?? 0) + count;
	if (state.items[id] <= 0) { delete state.items[id]; }
}

/**
 * Writes the game state to localStorage. Storage can be unavailable (private windows,
 * blocked site data), so every access is guarded.
 *
 * @param state - The state to save.
 *
 * @returns True if it was written.
 */
export function saveGame(state: GameState): boolean {
	try {
		localStorage.setItem(SAVE_KEY, JSON.stringify(state));
		return true;
	}
	catch {
		return false;
	}
}

/**
 * Reads the saved game.
 *
 * @returns The saved state, or null if there is none, it cannot be read or it has another
 * `version`.
 */
export function loadGame(): GameState | null {
	try {
		const state = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as GameState | null;
		return state && state.version === SAVE_VERSION && Array.isArray(state.party) ? state : null;
	}
	catch {
		return null;
	}
}

/**
 * @classdesc
 * A small seeded random number generator (mulberry32). All encounters, damage spreads,
 * criticals and drops come from one instance, so `?seed=N` makes a run repeatable.
 */
export class Rng {
	/** The 32 bit state. */
	private state: number;

	/**
	 * @param seed - Any integer; the same seed gives the same sequence.
	 */
	constructor(seed: number) {
		this.state = seed >>> 0;
	}

	/**
	 * Returns the next random number.
	 *
	 * @returns A float in [0, 1).
	 */
	next(): number {
		this.state = (this.state + 0x6d2b79f5) >>> 0;
		let t = this.state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	/**
	 * Returns a random integer.
	 *
	 * @param min - Lowest value.
	 * @param max - Highest value (inclusive).
	 *
	 * @returns An integer in [min, max].
	 */
	int(min: number, max: number): number {
		return min + Math.floor(this.next() * (max - min + 1));
	}

	/**
	 * Picks a random element.
	 *
	 * @param list - A non-empty list.
	 *
	 * @returns One of its elements.
	 */
	pick<T>(list: readonly T[]): T {
		return list[Math.floor(this.next() * list.length)];
	}
}
