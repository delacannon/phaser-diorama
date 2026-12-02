/**
 * The content of "Wisp Gambit": keywords, cards, decks and the lines of the Keeper. Plain
 * data without any reference to Phaser or the plugin; `rules.ts` plays with it, `assets.ts`
 * paints it.
 */

/** The abilities a card can have. Each has an icon on the card face, see `assets.ts`. */
export type Keyword = 'flicker' | 'reach' | 'shell' | 'kindle' | 'haunt' | 'drift' | 'beacon';

/** Display name, rules text and icon color (CSS) of every keyword. */
export const KEYWORDS: Record<Keyword, { name: string; text: string; color: string }> = {
	flicker: { name: 'Flicker', text: 'Strikes before all cards without Flicker.', color: '#ffe36e' },
	reach: { name: 'Reach', text: 'Also deals 1 to the cards facing the lanes beside it.', color: '#7fd6ff' },
	shell: { name: 'Shell', text: 'Ignores the first damage it takes each round.', color: '#b8f0e0' },
	kindle: { name: 'Kindle', text: '+1 attack for each empty slot beside it.', color: '#ff9a4a' },
	haunt: { name: 'Haunt', text: 'When it dies, the card facing it loses 1 attack.', color: '#c59bff' },
	drift: { name: 'Drift', text: 'After striking it slides into a free slot beside it.', color: '#9fe6a0' },
	beacon: { name: 'Beacon', text: 'While it lives you start each turn with +1 Glow.', color: '#fff2b0' }
};

/** The pixel art shapes of `assets.ts` a card can use. */
export type Shape =
	'mote' | 'wisp' | 'candle' | 'shard' | 'clockwork' | 'lantern' | 'golem' | 'shade' | 'chandelier' | 'furnace';

/** The printed values of a card. Cards in play are `CardState`s (rules.ts) that refer to one. */
export interface CardDef {
	/** Key of the card in `CARDS`. */
	id: string;
	/** Name printed on the card. */
	name: string;
	/** Glow needed to play it. Cards of the Keeper are played from his queue for free. */
	cost: number;
	/** Printed attack: the damage of its strike. */
	atk: number;
	/** Printed health. */
	hp: number;
	/** Glow gained when the player snuffs the card. */
	ember: number;
	/** The keywords of the card, at most two. */
	keys: Keyword[];
	/** Which creature is painted on it. */
	shape: Shape;
	/** CSS colors of the creature: body, shade and glow. */
	pal: [string, string, string];
}

/**
 * Shorthand to define a card.
 *
 * @param id - Key of the card.
 * @param name - Printed name.
 * @param cost - Glow cost.
 * @param atk - Printed attack.
 * @param hp - Printed health.
 * @param ember - Glow gained by snuffing it.
 * @param keys - Its keywords.
 * @param shape - The creature to paint.
 * @param pal - Body, shade and glow color of the creature.
 *
 * @returns The card definition.
 */
function card(
	id: string, name: string, cost: number, atk: number, hp: number, ember: number, keys: Keyword[],
	shape: Shape, pal: [string, string, string]
): CardDef {
	return { id, name, cost, atk, hp, ember, keys, shape, pal };
}

/** All cards by id: the Mote, 12 cards of the player and 8 of the Keeper. */
export const CARDS: Record<string, CardDef> = Object.fromEntries([
	// The side deck: free, harmless, worth 1 Glow when snuffed
	card('mote', 'Mote', 0, 0, 1, 1, [], 'mote', ['#ffe9a8', '#e0a850', '#ffffff']),
	// The starter deck of the player
	card('imp', 'Candle Imp', 1, 1, 2, 1, [], 'candle', ['#f1e3c4', '#b9a37c', '#ffb347']),
	card('shardling', 'Shardling', 1, 1, 1, 1, ['flicker'], 'shard', ['#9be8ff', '#4a9ac8', '#ffffff']),
	card('ticker', 'Brass Ticker', 2, 2, 2, 1, [], 'clockwork', ['#d9a441', '#8a5f1e', '#ffe9a0']),
	card('guard', 'Tallow Guard', 2, 1, 4, 1, ['shell'], 'candle', ['#cfe8d8', '#7fa890', '#9ff0ff']),
	card('lamplighter', 'Lamplighter', 2, 0, 3, 2, ['beacon'], 'lantern', ['#e8c860', '#8a6a28', '#fff6c0']),
	card('cinder', 'Cinder Wisp', 3, 2, 2, 2, ['kindle'], 'wisp', ['#ff9a4a', '#c8481e', '#ffe36e']),
	card('prism', 'Prism Wisp', 3, 2, 3, 2, ['reach'], 'wisp', ['#8fd0ff', '#5a68d8', '#f0f8ff']),
	// Only offered as rewards between the duels
	card('mirror', 'Mirror Shade', 2, 2, 1, 1, ['haunt'], 'shade', ['#b9a0e8', '#5a3f98', '#f0e0ff']),
	card('paper', 'Paper Lantern', 2, 2, 2, 1, ['drift'], 'lantern', ['#ff8f7a', '#b8483a', '#ffe0a0']),
	card('pyre', 'Pyre Dancer', 4, 3, 3, 2, ['flicker', 'kindle'], 'wisp', ['#ffd04a', '#e8621e', '#ffffff']),
	card('bulwark', 'Glass Bulwark', 4, 2, 6, 2, ['shell', 'reach'], 'shard', ['#b8f0e0', '#4a9a90', '#ffffff']),
	card('colossus', 'Brass Colossus', 5, 4, 6, 3, [], 'golem', ['#d9a441', '#7a4f1a', '#ff7a3a']),
	// The cards of the Keeper: cold colors
	card('hollow', 'Hollow Lantern', 0, 1, 2, 0, [], 'lantern', ['#8a86b8', '#4a4670', '#b0a8ff']),
	card('soot', 'Soot Crawler', 0, 2, 1, 0, ['haunt'], 'shade', ['#6a6a80', '#2c2c3c', '#ff6a8a']),
	card('sentinel', 'Glass Sentinel', 0, 1, 4, 0, ['shell'], 'shard', ['#a08ae8', '#4a3a98', '#e0d8ff']),
	card('wraith', 'Wick Wraith', 0, 2, 2, 0, ['flicker'], 'wisp', ['#a8a0ff', '#5a48c8', '#ffffff']),
	card('lone', 'Lone Flame', 0, 1, 3, 0, ['kindle'], 'candle', ['#8a80b0', '#4a4470', '#c8a0ff']),
	card('drifter', 'Drift Shade', 0, 2, 3, 0, ['drift'], 'shade', ['#7aa8a8', '#2c5858', '#a0fff0']),
	card('chandelier', 'Chandelier', 0, 2, 5, 0, ['reach'], 'chandelier', ['#9a90c8', '#4a4478', '#d0b8ff']),
	card('furnace', 'Furnace Heart', 0, 4, 5, 0, [], 'furnace', ['#70688a', '#38324a', '#ff5a7a'])
].map(c => [c.id, c]));

/** The ten cards the player starts a run with, by id. */
export const STARTER_DECK = [
	'imp', 'imp', 'shardling', 'shardling', 'ticker', 'ticker', 'guard', 'lamplighter', 'cinder', 'prism'
];

/** Number of Motes in the side deck of every duel. */
export const MOTE_COUNT = 8;

/** The cards offered between duels: three different ones of these, drawn at random. */
export const REWARDS = ['mirror', 'paper', 'pyre', 'bulwark', 'colossus', 'cinder', 'prism'];

/** The deck of the Keeper for the first, second and third duel of a run, by card id. */
export const KEEPER_DECKS = [
	['hollow', 'hollow', 'hollow', 'soot', 'soot', 'lone', 'lone', 'sentinel', 'wraith'],
	['hollow', 'hollow', 'hollow', 'soot', 'soot', 'lone', 'lone', 'sentinel', 'wraith', 'wraith', 'drifter', 'chandelier'],
	['hollow', 'hollow', 'soot', 'soot', 'lone', 'sentinel', 'sentinel', 'wraith', 'wraith', 'drifter', 'drifter', 'chandelier',
		'furnace']
];

/** The expressions of the Keeper; the values are the frames of the `cards-keeper` texture. */
export const MOOD = { calm: 0, pleased: 1, angry: 2, dim: 3 } as const;

/** What the Keeper says. Tutorial lines are spoken in the first duel of a run only. */
export const LINES = {
	title: 'A game, then. Eight lights each. Whoever sits in the dark at the end... stays.',
	intro: [
		'Eight Wardlights burn on your edge of the table, eight on mine. Put mine out.',
		'Again. I have sharpened my deck.',
		'The last duel. No more teaching.'
	],
	draw: 'First, draw: a card from your deck, or a Mote from the small pile. Motes cost nothing.',
	play: 'Cards cost Glow, the gems before you. Choose a card, then a lane. Ring the bell when you are done.',
	combat: 'Every card strikes straight across its lane. Where nothing stands, the blow puts out lights.',
	queue: 'Behind my row lies what I play next: read it. And once a turn you may snuff a card of yours for its Ember.',
	block: ['I will smother that flame.', 'That one burns too bright.'],
	open: ['An open lane. How generous.', 'Nothing guards that lane.'],
	hurt: ['Hss. The dark does not forgive that.', 'You burn brighter than you look.'],
	gloat: ['Your lights gutter.', 'Darker already.'],
	gutter: 'The candles burn low. From now on every round costs us both a light.',
	concede: 'Enough. My lantern dims... this duel is yours.',
	victory: 'Darkness, then. As agreed.',
	runWon: 'You may leave. Take a light for the road.',
	runLost: 'Stay. It is quiet here in the dark.'
};
