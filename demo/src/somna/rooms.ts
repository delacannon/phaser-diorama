import { STILE } from './assets';

/**
 * The rooms of "Somnambula". Each room is one strip of terrain, like the platformer
 * example: `h` is the ground height per column (a base 36 digit, in steps of 16 world
 * units; 0 = a pit), `o` says what stands in that column and `d` what floats far behind
 * it in the scenery. The three strings of a room have the same length.
 *
 * Objects (`o`):
 *
 *   P start / checkpoint   o dream shard     ^ crystal thorns   E exit door
 *   f lampfish (talks)     d door man (talks, then runs into the X pit)
 *   m moth choir (talks)   c cloud (talks)   ! sign (talks)
 *   j drifting jellyfish   M diving moth     z bed (the goal of the last room)
 *   X a pit that is an exit, not a death     s shy floor: sinks when stood on
 *   a / b blink platforms: only one set exists at a time, they swap when the eye blinks
 *   ~ tide floor: rises and falls like breathing
 *   / stairs up to the next column           W a wall that opens after three loops
 *
 * Every other pit (height 0) is lined with thorns.
 *
 * Scenery (`d`):  e giant eye   h hand   u moon   k clock
 */
export interface Room {
	/** Shown when the room starts. */
	title: string;
	/** Ground heights, one base 36 digit per column. */
	h: string;
	/** Objects, one character per column. */
	o: string;
	/** Scenery far behind, one character per column. */
	d: string;
	/** What the talking things say, in the order they appear in `o` (left to right). */
	talk: string[][];
	/** Colors and materials. */
	look: {
		/** Fog and clear color, 0xRRGGBB. */
		fog: number;
		/** Tint of the sky panorama, r, g, b (1 = unchanged). */
		sky: [number, number, number];
		/** World ambient tint, r, g, b. */
		ambient: [number, number, number];
		/** Tile of the play row, the scenery behind it and the foreground in front of it. */
		ground: number;
		back: number;
		front: number;
	};
	/** Root frequency of the room's music, in Hz. */
	root: number;
	/** The special rule of the room. */
	rule?: 'roll' | 'tide' | 'loop' | 'blink' | 'float';
	/**
	 * Optional. A low ceiling lined with thorns over the columns marked '=' in `roof`
	 * (same length as `o`): its height above the base floor, in steps of 16 world units.
	 */
	ceiling?: number;
	roof?: string;
}

/** Length of the rising part of the endless stairs, in columns. */
const STAIR_COLS = 32;

/**
 * Builds the strings of the stair room: a low exit behind a wall on the left, a short
 * landing, then stairs that rise one step per column. The stairs are perfectly regular,
 * so the scene can move the hero (and the camera) back down a few columns without
 * anyone noticing: they never end.
 *
 * @returns The `h`, `o` and `d` strings of the room.
 */
function stairRoom(): Pick<Room, 'h' | 'o' | 'd'> {
	let h = 'k44g4444', o = '.E!W.Pf.', d = '..u.....';
	for (let i = 0; i < STAIR_COLS; i++) {
		h += (4 + i).toString(36);
		o += i < STAIR_COLS - 1 ? '/' : '.';
		// The clocks repeat every LOOP_COLS columns, so the loop is seamless
		d += i % LOOP_COLS === 6 ? 'k' : '.';
	}
	return { h: h + 'zzzz', o: o + '....', d: d + '....' };
}

/** How many columns the hero is moved back when the stairs loop. */
export const LOOP_COLS = 12;
/** Column of the stairs at which the hero is moved back by LOOP_COLS. */
export const LOOP_AT = 8 + 22;

export const ROOMS: Room[] = [
	{
		title: 'I. the bed that fell asleep',
		h: 'k444444444566664440044466888888k',
		o: '.zP...f..o...!.....o...f....E...',
		d: '...k......e.......u.......h.....',
		talk: [
			["Oh. You're up.", "No, wait. You're still asleep. Good.", 'Walk to the right. Everything important is on the right.', "Except me. I'm on the left of the important things."],
			['SIGN: this sign has nothing to say.', 'SIGN: ...', 'SIGN: please stop reading me.'],
			["I took a shortcut. Don't ask where.", 'That door opens inwards. Into you.']
		],
		look: { fog: 0x0a0c30, sky: [0.8, 0.9, 1], ambient: [0.9, 0.95, 1.1], ground: STILE.VELVET, back: STILE.SCENE, front: STILE.DEEP },
		root: 110
	},
	{
		title: 'II. the shy floor',
		h: 'k666666666666666666666666666600666666k',
		o: '.P..f..sss.o..sss..P..!..d...XX...!...',
		d: '..e.......h.......k.......u......e....',
		talk: [
			['This floor is shy.', "Don't stand on the pink parts too long. They get embarrassed.", 'Embarrassed floors leave.'],
			['SIGN: NOT A PIT'],
			['I am the exit.', "Please don't use me.", '...', 'Fine. Follow me then. Down is a direction too.'],
			['SIGN: the exit was back there. obviously.']
		],
		look: { fog: 0x1a0a30, sky: [1, 0.75, 1], ambient: [1.05, 0.9, 1.1], ground: STILE.VELVET, back: STILE.SCENE, front: STILE.DEEP },
		root: 98
	},
	{
		title: 'III. when it blinks',
		h: 'k555555666666666655557777777777555555k',
		o: '.P.f...aabbaabbaa.Pc.bbaabbaabb.o.E...',
		d: '.......e..........e..........e........',
		talk: [
			['Something up there is watching.', 'When it blinks, the world changes its mind.', 'Jump just as it closes its eye.'],
			['I used to be rain.', 'Now I am mostly... ambience.']
		],
		look: { fog: 0x050a24, sky: [0.6, 0.8, 1.1], ambient: [0.85, 0.95, 1.2], ground: STILE.GLASS, back: STILE.SCENE, front: STILE.DEEP },
		root: 123.47,
		rule: 'blink'
	},
	{
		title: 'IV. which way is down',
		h: 'k444444455566600666444666007778888888k',
		o: '.P..f....^....M..o..m.P..M..o...^..E..',
		d: '...u.......k........h.......k.........',
		talk: [
			['Which way is down?', 'Asking for a friend.', 'The friend is gravity.'],
			['We are the moth choir.', 'We only know one song.', "It's this one."]
		],
		look: { fog: 0x200830, sky: [1, 0.7, 1.1], ambient: [1.1, 0.85, 1.15], ground: STILE.VELVET, back: STILE.SCENE, front: STILE.DEEP },
		root: 103.83,
		rule: 'roll'
	},
	{
		title: 'V. the breathing tide',
		h: 'k55555555555555555555555555555559999k',
		o: '.P.f..~~~~~~j~~~~~~.P.~~~~~j~~~~..E..',
		d: '..e........u........h.........k......',
		talk: [
			["Finally, water. I'm a fish, you know.", 'The floor breathes here.', 'Ride the big breaths.', 'Mind the ceiling. Jump when the floor breathes out.']
		],
		look: { fog: 0x04202a, sky: [0.5, 1, 1], ambient: [0.85, 1.1, 1.1], ground: STILE.GLASS, back: STILE.SCENE, front: STILE.SEA },
		root: 87.31,
		rule: 'tide',
		// A jump from the crest of a breath, or a held bounce off a jellyfish, ends in the
		// thorns; from the trough it is safe. The last stretch is open for the exit jump.
		ceiling: 12,
		roof: '......=============...======.........'
	},
	{
		title: 'VI. the top of the stairs',
		...stairRoom(),
		talk: [
			['SIGN: way out (the long way round)'],
			['Up. Up is good.', 'Everyone goes up.', 'Off you go.']
		],
		look: { fog: 0x0a0a28, sky: [0.7, 0.7, 1.1], ambient: [0.95, 0.95, 1.15], ground: STILE.STAIR, back: STILE.SCENE, front: STILE.VOID },
		root: 82.41,
		rule: 'loop'
	},
	{
		title: 'VII. the light hours',
		h: 'k5555555555555555500000055555599999555555555555555k',
		o: '..P.f.^..^^^^^..o...M...P...c..^^^.^^^^.o.^M^...E..',
		d: '...u.......h........k......u.........h..........k..',
		talk: [
			['The air is thin up here.', 'Every few breaths you weigh almost nothing.', 'Wait until you feel light. Then jump.'],
			['I am mostly weightless.', 'You are mostly not.', 'Float as high as you like. The moths like that too.']
		],
		look: { fog: 0x140a3a, sky: [0.85, 0.8, 1.2], ambient: [1, 0.95, 1.2], ground: STILE.VELVET, back: STILE.SCENE, front: STILE.DEEP },
		root: 116.54,
		rule: 'float'
	},
	{
		title: 'VIII. almost morning',
		h: 'k5555555556666666666555555555k',
		o: '.P..c.....o...f..........z....',
		d: '...h......u.........k.........',
		talk: [
			['Morning is coming.', 'It always comes from the right. Have you noticed?'],
			['You could stay.', '...', 'No? Alright. Your bed is just there.', 'Say hi to the real fish for me.']
		],
		look: { fog: 0x6a5aa0, sky: [1.3, 1.15, 1.3], ambient: [1.15, 1.1, 1.2], ground: STILE.DAWN, back: STILE.CLOUD, front: STILE.CLOUD },
		root: 130.81
	}
];

/** What the hero hears after "dying": in a dream nobody dies, they just wake up a bit. */
export const WAKE_LINES = [
	'you woke up. you went back to sleep.',
	"that didn't happen.",
	"the floor will pretend it didn't see that.",
	'again, but softer.',
	'nobody saw. probably.',
	'the dream rewinds a little.',
	'you blinked. it blinked back.'
];

/** Lines that appear on the endless stairs, one per loop. */
export const LOOP_LINES = [
	'floor 2.',
	'floor 3. still going?',
	'floor 4. the top is behind you.',
	'...the wall at the bottom just moved.'
];
