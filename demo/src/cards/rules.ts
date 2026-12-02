import { CARDS, type CardDef, KEEPER_DECKS, MOTE_COUNT } from './data';

/**
 * The rules of "Wisp Gambit" as pure functions on a `Duel` state: no Phaser, no plugin.
 * Everything that has to be animated is returned as a list of `DuelEvent`s, which the scene
 * plays back one after the other. That keeps the game logic instant, deterministic and
 * testable, however long the tweens take.
 */

/** Number of lanes of the board. */
export const LANES = 4;
/** Wardlights each side starts a duel with; the side that loses all of them loses. */
export const WARDS = 8;
/** The most Glow a turn can start with, not counting Beacons. */
export const MAX_GLOW = 6;
/** The most cards the player can hold; a full hand skips the draw. */
export const HAND_LIMIT = 9;
/** From this round on the candles gutter: both sides lose a Wardlight at the end of a round. */
export const GUTTER_ROUND = 12;

/** A random number generator: returns a float in [0, 1). */
export type Rng = () => number;

/**
 * Creates a seeded random number generator (mulberry32), so a run can be replayed with
 * `?seed=N`.
 *
 * @param seed - Any integer.
 *
 * @returns The generator.
 */
export function makeRng(seed: number): Rng {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Shuffles a list in place (Fisher-Yates).
 *
 * @param list - The list to shuffle.
 * @param rng - The random number generator.
 *
 * @returns The same list.
 */
export function shuffle<T>(list: T[], rng: Rng): T[] {
	for (let i = list.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[list[i], list[j]] = [list[j], list[i]];
	}
	return list;
}

/** A card in a duel: its definition plus the values that change during play. */
export interface CardState {
	/** Unique number of the card in the run; the scene uses it as the frame of the card atlas. */
	uid: number;
	/** The printed card. */
	def: CardDef;
	/** Current base attack (before Kindle); Haunt lowers it. */
	atk: number;
	/** Current health. */
	hp: number;
	/** True once Shell has absorbed a hit in the current round. */
	shellUsed: boolean;
	/** The direction (lane step) a Drift card tries first. */
	driftDir: 1 | -1;
}

/** The two sides of the table. */
export type SideName = 'you' | 'keeper';

/** One side of the board. */
export interface Side {
	/** Wardlights that still burn, 0..`WARDS`. */
	wards: number;
	/** The card in each lane, or null. */
	slots: (CardState | null)[];
}

/** The whole state of one duel. */
export interface Duel {
	/** 0, 1 or 2: which deck of `KEEPER_DECKS` the Keeper plays and how many cards he queues. */
	level: number;
	/** Number of the current round, 1-based; 0 before the first turn. */
	round: number;
	/** The side of the player. */
	you: Side;
	/** The side of the Keeper. */
	keeper: Side;
	/** Behind each slot of the Keeper: the card he plays there next round, or null. */
	queue: (CardState | null)[];
	/** Glow the player can still spend this turn. */
	glow: number;
	/** Glow the turn started with (without Beacons): +1 per round up to `MAX_GLOW`. */
	maxGlow: number;
	/** True once the player has drawn this turn. */
	drawn: boolean;
	/** True once the player has snuffed a card this turn. */
	snuffed: boolean;
	/** The hand of the player. */
	hand: CardState[];
	/** The deck of the player; the last element is the top card. */
	deck: CardState[];
	/** The side deck of Motes; the last element is the top card. */
	motes: CardState[];
	/** The deck of the Keeper; the last element is the top card. */
	keeperDeck: CardState[];
	/** Dead cards of the Keeper; shuffled into a new deck when his deck runs out. */
	keeperDead: CardState[];
	/** Who won, or null while the duel is running. */
	winner: SideName | null;
}

/** Why the Keeper queued a card in a lane; shown in the log and used for his lines. */
export type QueueReason = 'block' | 'open' | 'wait';

/** Something that happened while a round was resolved, in order. The scene animates each. */
export type DuelEvent =
	/** A queued card moved into the Keeper's slot of its lane. */
	| { type: 'advance'; lane: number; card: CardState }
	/** A card struck with `atk`; `target` is the card it hit, null for the Wardlights. */
	| { type: 'strike'; side: SideName; lane: number; card: CardState; atk: number; target: CardState | null }
	/** A card of `side` was hit: `blocked` by its Shell, or left with `card.hp`, or `dead`. */
	| { type: 'damage'; side: SideName; lane: number; card: CardState; amount: number; blocked: boolean; dead: boolean }
	/** `side` lost Wardlights and has `left` now. */
	| { type: 'wards'; side: SideName; amount: number; left: number }
	/** A dying Haunt card lowered the attack of the card of `side` in that lane. */
	| { type: 'haunt'; side: SideName; lane: number; card: CardState }
	/** A Drift card moved to another lane. */
	| { type: 'drift'; side: SideName; from: number; to: number; card: CardState }
	/** The candles burn low: both sides are about to lose a Wardlight. */
	| { type: 'gutter' }
	/** The Keeper shuffled his dead cards into a new deck: `cards`, the last one on top. */
	| { type: 'recycle'; cards: CardState[] }
	/** The Keeper put a card from his deck into the queue of a lane. */
	| { type: 'queue'; lane: number; card: CardState; reason: QueueReason }
	/** The duel is over. */
	| { type: 'end'; winner: SideName };

/**
 * Creates the state of a card from its definition.
 *
 * @param id - Key of the card in `CARDS`.
 * @param uid - The unique number of the new card.
 *
 * @returns The card with its printed attack and health.
 */
export function makeCard(id: string, uid: number): CardState {
	const def = CARDS[id];
	return { uid, def, atk: def.atk, hp: def.hp, shellUsed: false, driftDir: 1 };
}

/**
 * Sets up a duel: shuffles both decks, deals three cards and a Mote to the player and lets
 * the Keeper queue his first card(s), so the player sees them before the first turn.
 *
 * @param level - 0, 1 or 2: the strength of the Keeper.
 * @param deckIds - The deck of the player, by card id.
 * @param rng - The random number generator of the run.
 * @param make - Creates a card state; the caller hands out the unique numbers. Called once
 * per card of all decks.
 *
 * @returns The new duel, before the first `startTurn()`.
 */
export function newDuel(level: number, deckIds: string[], rng: Rng, make: (id: string) => CardState): Duel {
	const side = (): Side => ({ wards: WARDS, slots: new Array<CardState | null>(LANES).fill(null) });
	const duel: Duel = {
		level, round: 0, you: side(), keeper: side(), queue: new Array<CardState | null>(LANES).fill(null),
		glow: 0, maxGlow: 0, drawn: false, snuffed: false, hand: [],
		deck: shuffle(deckIds.map(make), rng),
		motes: Array.from({ length: MOTE_COUNT }, () => make('mote')),
		keeperDeck: shuffle(KEEPER_DECKS[level].map(make), rng),
		keeperDead: [], winner: null
	};
	for (let i = 0; i < 3; i++) { duel.hand.push(duel.deck.pop()!); }
	duel.hand.push(duel.motes.pop()!);
	keeperQueues(duel, rng, []);
	return duel;
}

/**
 * Returns the side with the given name.
 *
 * @param duel - The duel.
 * @param side - Which side.
 *
 * @returns Its Wardlights and slots.
 */
export function sideOf(duel: Duel, side: SideName): Side {
	return side === 'you' ? duel.you : duel.keeper;
}

/**
 * The attack a card strikes with at the moment: its base attack plus 1 per empty
 * neighbouring slot of its own side if it has Kindle.
 *
 * @param duel - The duel.
 * @param side - The side of the card.
 * @param lane - The lane of the card.
 *
 * @returns The attack; 0 for an empty slot.
 */
export function attackOf(duel: Duel, side: SideName, lane: number): number {
	const slots = sideOf(duel, side).slots, card = slots[lane];
	if (!card) { return 0; }
	let atk = card.atk;
	if (card.def.keys.includes('kindle')) {
		for (const n of [lane - 1, lane + 1]) {
			if (n >= 0 && n < LANES && !slots[n]) { atk++; }
		}
	}
	return atk;
}

/**
 * Begins the turn of the player: the next round starts, Glow refills to one more than last
 * round (up to `MAX_GLOW`) plus 1 per living Beacon, and draw and snuff are available again.
 *
 * @param duel - The duel.
 */
export function startTurn(duel: Duel): void {
	duel.round++;
	duel.maxGlow = Math.min(MAX_GLOW, duel.maxGlow + 1);
	duel.glow = duel.maxGlow + duel.you.slots.filter(c => c?.def.keys.includes('beacon')).length;
	duel.snuffed = false;
	// Nothing to draw, or no room for it: the draw is skipped
	duel.drawn = duel.hand.length >= HAND_LIMIT || duel.deck.length + duel.motes.length === 0;
}

/**
 * Draws the top card of the deck or of the Mote pile into the hand; once per turn.
 *
 * @param duel - The duel.
 * @param from - Which pile to draw from.
 *
 * @returns The card drawn, or null if the player has drawn already or the pile is empty.
 */
export function drawCard(duel: Duel, from: 'deck' | 'motes'): CardState | null {
	const pile = duel[from];
	if (duel.drawn || !pile.length) { return null; }
	const card = pile.pop()!;
	duel.hand.push(card);
	duel.drawn = true;
	return card;
}

/**
 * Tells whether the player can play a card of his hand into a lane right now.
 *
 * @param duel - The duel.
 * @param card - A card of the hand.
 * @param lane - The lane to play it in.
 *
 * @returns True if the draw is done, the slot is free and the Glow suffices.
 */
export function canPlay(duel: Duel, card: CardState, lane: number): boolean {
	return duel.drawn && !duel.winner && duel.hand.includes(card) && !duel.you.slots[lane] && card.def.cost <= duel.glow;
}

/**
 * Plays a card from the hand into a lane and pays its cost. Check `canPlay()` first.
 *
 * @param duel - The duel.
 * @param card - A card of the hand.
 * @param lane - The lane to play it in.
 */
export function playCard(duel: Duel, card: CardState, lane: number): void {
	duel.hand.splice(duel.hand.indexOf(card), 1);
	duel.you.slots[lane] = card;
	duel.glow -= card.def.cost;
}

/**
 * Snuffs the player's card in a lane: it leaves the game and its Ember is added to the Glow
 * of this turn. Allowed once per turn.
 *
 * @param duel - The duel.
 * @param lane - The lane of the card.
 *
 * @returns The card that was snuffed, or null if there is none or the snuff is used up.
 */
export function snuff(duel: Duel, lane: number): CardState | null {
	const card = duel.you.slots[lane];
	if (!card || duel.snuffed || !duel.drawn || duel.winner) { return null; }
	duel.you.slots[lane] = null;
	duel.glow += card.def.ember;
	duel.snuffed = true;
	return card;
}

/**
 * Deals damage to a card on the board. Shell absorbs the first hit of a round; a card
 * without health dies, and a dying Haunt card weakens the card it faces.
 *
 * @param duel - The duel.
 * @param side - The side of the card that is hit.
 * @param lane - Its lane.
 * @param amount - The damage.
 * @param events - The list the resulting events are added to.
 */
function damage(duel: Duel, side: SideName, lane: number, amount: number, events: DuelEvent[]): void {
	const mine = sideOf(duel, side);
	const card = mine.slots[lane];
	if (!card || amount <= 0) { return; }
	if (card.def.keys.includes('shell') && !card.shellUsed) {
		card.shellUsed = true;
		events.push({ type: 'damage', side, lane, card, amount: 0, blocked: true, dead: false });
		return;
	}
	card.hp -= amount;
	const dead = card.hp <= 0;
	events.push({ type: 'damage', side, lane, card, amount, blocked: false, dead });
	if (!dead) { return; }
	mine.slots[lane] = null;
	if (side === 'keeper') { duel.keeperDead.push(card); }
	const other: SideName = side === 'you' ? 'keeper' : 'you';
	const facing = sideOf(duel, other).slots[lane];
	if (card.def.keys.includes('haunt') && facing && facing.atk > 0) {
		facing.atk--;
		events.push({ type: 'haunt', side: other, lane, card: facing });
	}
}

/**
 * Lets the card in a slot strike: the card across the lane, or the Wardlights behind an
 * empty slot. Then applies Reach and Drift. Sets `duel.winner` when the last light goes out.
 *
 * @param duel - The duel.
 * @param side - The side of the striking card.
 * @param lane - Its lane.
 * @param events - The list the resulting events are added to.
 */
function strike(duel: Duel, side: SideName, lane: number, events: DuelEvent[]): void {
	const mine = sideOf(duel, side);
	const card = mine.slots[lane];
	const atk = attackOf(duel, side, lane);
	if (!card || atk <= 0 || duel.winner) { return; }
	const other: SideName = side === 'you' ? 'keeper' : 'you';
	const foe = sideOf(duel, other);
	const target = foe.slots[lane];
	events.push({ type: 'strike', side, lane, card, atk, target });
	if (target) { damage(duel, other, lane, atk, events); }
	else {
		const amount = Math.min(atk, foe.wards);
		foe.wards -= amount;
		events.push({ type: 'wards', side: other, amount, left: foe.wards });
		if (foe.wards <= 0) { duel.winner = side; }
	}
	if (card.def.keys.includes('reach')) {
		for (const n of [lane - 1, lane + 1]) {
			if (n >= 0 && n < LANES) { damage(duel, other, n, 1, events); }
		}
	}
	// Drift: slide one lane sideways into a free slot, turning around at the edges
	if (card.def.keys.includes('drift') && mine.slots[lane] === card) {
		for (const dir of [card.driftDir, card.driftDir === 1 ? -1 : 1] as const) {
			const to = lane + dir;
			if (to >= 0 && to < LANES && !mine.slots[to]) {
				mine.slots[lane] = null;
				mine.slots[to] = card;
				card.driftDir = dir;
				events.push({ type: 'drift', side, from: lane, to, card });
				break;
			}
		}
	}
}

/**
 * The lane heuristics of the Keeper for one card: block the strongest card of the player,
 * attack empty lanes, and prefer blocking when his own Wardlights run low. A lane whose
 * slot is still occupied only gets a card when nothing better is free (the card then waits
 * in the queue).
 *
 * @param duel - The duel.
 * @param card - The card to place.
 * @param rng - Breaks ties.
 *
 * @returns The lane and the reason, or null if every queue slot is taken.
 */
function chooseLane(duel: Duel, card: CardState, rng: Rng): { lane: number; reason: QueueReason } | null {
	const low = duel.keeper.wards <= 3;
	let best: { lane: number; reason: QueueReason } | null = null, bestScore = -1;
	for (let lane = 0; lane < LANES; lane++) {
		if (duel.queue[lane]) { continue; }
		let score: number, reason: QueueReason;
		if (duel.keeper.slots[lane]) { score = 1; reason = 'wait'; }
		else if (duel.you.slots[lane]) { score = 10 + attackOf(duel, 'you', lane) * 2 + (low ? 6 : 0); reason = 'block'; }
		else { score = 9 + card.atk * 2 - (low ? 4 : 0); reason = 'open'; }
		score += rng() * 0.5;
		if (score > bestScore) { bestScore = score; best = { lane, reason }; }
	}
	return best;
}

/**
 * Lets the Keeper put the next card(s) of his deck into his queue: one per round in the
 * first duel, a second one every third round in the second duel and every other round in
 * the third. An empty deck is refilled from his dead cards.
 *
 * @param duel - The duel.
 * @param rng - The random number generator of the run.
 * @param events - The list the resulting events are added to.
 */
function keeperQueues(duel: Duel, rng: Rng, events: DuelEvent[]): void {
	const count = (duel.level === 1 && duel.round % 3 === 2) || (duel.level === 2 && duel.round % 2 === 1) ? 2 : 1;
	for (let i = 0; i < count; i++) {
		if (!duel.keeperDeck.length && duel.keeperDead.length) {
			for (const card of duel.keeperDead) { Object.assign(card, makeCard(card.def.id, card.uid)); }
			duel.keeperDeck = shuffle(duel.keeperDead, rng);
			duel.keeperDead = [];
			events.push({ type: 'recycle', cards: [...duel.keeperDeck] });
		}
		const card = duel.keeperDeck[duel.keeperDeck.length - 1];
		const choice = card && chooseLane(duel, card, rng);
		if (!choice) { return; }
		duel.keeperDeck.pop();
		duel.queue[choice.lane] = card;
		events.push({ type: 'queue', lane: choice.lane, card, reason: choice.reason });
	}
}

/**
 * Resolves the rest of a round after the player ended his turn:
 *  1. the queued cards of the Keeper move into his free slots
 *  2. combat: first the Flicker cards strike (the player's from left to right, then the
 *     Keeper's), then all other cards in the same order
 *  3. from round `GUTTER_ROUND` on both sides lose a Wardlight (the Keeper wins a tie)
 *  4. the Keeper queues his next card(s)
 *
 * @param duel - The duel; changed in place.
 * @param rng - The random number generator of the run.
 *
 * @returns Everything that happened, in order, for the scene to animate.
 */
export function resolveRound(duel: Duel, rng: Rng): DuelEvent[] {
	const events: DuelEvent[] = [];
	for (let lane = 0; lane < LANES; lane++) {
		const card = duel.queue[lane];
		if (card && !duel.keeper.slots[lane]) {
			duel.queue[lane] = null;
			duel.keeper.slots[lane] = card;
			events.push({ type: 'advance', lane, card });
		}
	}

	for (const side of [duel.you, duel.keeper]) {
		for (const card of side.slots) { if (card) { card.shellUsed = false; } }
	}
	for (const flicker of [true, false]) {
		for (const side of ['you', 'keeper'] as const) {
			// The cards are fixed before the side strikes, so a card that drifts into a
			// lane that has not had its turn yet does not strike twice
			const cards = [...sideOf(duel, side).slots];
			cards.forEach(card => {
				const lane = card ? sideOf(duel, side).slots.indexOf(card) : -1;
				if (card && lane >= 0 && card.def.keys.includes('flicker') === flicker) { strike(duel, side, lane, events); }
			});
		}
	}

	if (!duel.winner && duel.round >= GUTTER_ROUND) {
		events.push({ type: 'gutter' });
		for (const side of ['you', 'keeper'] as const) {
			const s = sideOf(duel, side);
			s.wards = Math.max(0, s.wards - 1);
			events.push({ type: 'wards', side, amount: 1, left: s.wards });
		}
		if (duel.you.wards <= 0) { duel.winner = 'keeper'; }
		else if (duel.keeper.wards <= 0) { duel.winner = 'you'; }
	}

	if (duel.winner) { events.push({ type: 'end', winner: duel.winner }); }
	else { keeperQueues(duel, rng, events); }
	return events;
}
