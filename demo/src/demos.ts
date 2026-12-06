/**
 * One example game of the demo site.
 */
export interface DemoInfo {
	/** Scene key; the page is `<key>.html` and the thumbnail `thumbs/<key>.png`. */
	key: string;
	/** Name of the game. */
	title: string;
	/** The kind of game, shown as a tag. */
	genre: string;
	/** One or two sentences: what it is and which plugin features it shows. */
	text: string;
	/** Short control hints. */
	controls: string;
}

/**
 * All example games, in the order they are listed on the start page and in the
 * demo switcher. This list is the single source for both.
 */
export const DEMOS: DemoInfo[] = [
	{
		key: 'fps', title: 'Wisp Hunt', genre: 'First person shooter',
		text: 'Stairs, heights, doors, coloured lights, sky, 5 weapons. The engine HUD and a Phaser minimap on top.',
		controls: 'WASD + mouse, click to shoot, Space jump, 1-5 weapons'
	},
	{
		key: 'octo', title: 'Wisp Bastion', genre: 'Arena shooter',
		text: 'First person shooter in octagonal halls: 45° walls from diagonal collision tiles, with projectiles and enemies sliding and bouncing along them.',
		controls: 'WASD + mouse, click to shoot, Space jump, 1-5 weapons'
	},
	{
		key: 'crawler', title: 'Wisp Crypt', genre: 'Dungeon crawler',
		text: 'Grid steps and 90° turns as Phaser tweens, turn based monsters, fog-of-war minimap, Phaser Text HUD.',
		controls: 'WASD move, Q/E turn, Space attack'
	},
	{
		key: 'maze', title: 'Wisp Hollow', genre: 'Maze escape',
		text: 'A generated maze in the dark: level data built in code, a lantern as dynamic light, a stalker that hunts by line of sight.',
		controls: 'WASD + mouse or arrows, Shift run, M map'
	},
	{
		key: 'shmup', title: 'Wisp Run', genre: 'Horizontal shmup',
		text: 'The camera looks at the level from the side; the height map is the terrain. Options, reflecting lasers, worms, a boss.',
		controls: 'WASD/arrows move, Space shoot'
	},
	{
		key: 'lancer', title: 'Nova Lancer', genre: 'Arcade shmup',
		text: 'A five stage arcade shoot \'em up: layered parallax scenery, slopes and crushers in the height map, a Halo force orb, charge beam, chains and five multi-part bosses.',
		controls: 'Arrows move, Z fire, X hold beam, C halo, Enter start'
	},
	{
		key: 'derelict', title: 'Derelict', genre: 'Sci-fi horror FPS',
		text: 'Horror FPS on a derelict pilgrim ship: an armoured marine against a brood that rises from the dead and drops from the ceiling. Motion tracker, flamer, breaker and cipher puzzles, logs - and every kill paints blood onto the deck and walls with runtime tile edits.',
		controls: 'WASD + mouse, click fire, R reload, 1-2 weapons, E use'
	},
	{
		key: 'kana', title: 'Dungeons & Kanas', genre: 'Kana dungeon crawler',
		text: 'Learn hiragana or katakana in a portrait, one finger crawler: generated mazes in five themes with their own yokai, each showing a kana - tap its romaji in time to strike (mirrored yokai ask the other way). Spaced repetition, a grimoire of mastered kana, treasures and quiet music.',
		controls: 'Tap/swipe to walk and turn, tap answers (or arrows, 1-4)'
	},
	{
		key: 'danmaku', title: 'Wisp Storm', genre: 'Bullet hell',
		text: 'Vertical danmaku over a scrolling 3D landscape: hundreds of pooled bullets, focus mode with a tiny hitbox, graze, bombs, a boss with pattern phases.',
		controls: 'Arrows move, Z shoot, Shift focus, X bomb'
	},
	{
		key: 'platform', title: 'Wisp Climb', genre: 'Platformer',
		text: 'Side view run and jump over height map terrain with real parallax; lifts and crumbling blocks change the level at runtime.',
		controls: 'A/D run, Space jump'
	},
	{
		key: 'somna', title: 'Somnambula', genre: 'Dream platformer',
		text: 'A five minute surreal dream in eight rooms, each bending one rule at runtime: shy floors, platforms that swap when giant eyes blink, a camera that rolls over, a breathing tide, gravity that comes and goes, stairs that never end.',
		controls: 'A/D walk, Space jump, R retry room'
	},
	{
		key: 'slopes', title: 'Wisp Hills', genre: 'Slope platformer',
		text: 'Rolling hills made of ramp tiles: smooth slopes instead of steps. Gain speed downhill, lose it uphill, launch off crests.',
		controls: 'A/D run, Space jump, S roll'
	},
	{
		key: 'flutter', title: 'Wisp Flutter', genre: 'One button flyer',
		text: 'Tap to flap through an endless row of carved pillars. The pillars are level geometry - raised floors and lowered ceilings written ahead on a looping strip, some rewritten every frame to move - and dusk turns to night as you go.',
		controls: 'Space / click / tap to flap'
	},
	{
		key: 'rail', title: 'Wisp Rail', genre: 'Rail shooter',
		text: 'Chase camera down a long corridor of obstacles, world-space reticles, see-through pillars, distance culling.',
		controls: 'WASD/arrows steer, Space shoot'
	},
	{
		key: 'runner', title: 'Wisp Dash', genre: 'Endless runner',
		text: 'Three lanes, jump and slide. The track never ends: a looping strip of tiles is rebuilt ahead of you at runtime, faster and denser the further you get.',
		controls: 'A/D lanes, Space jump, S slide'
	},
	{
		key: 'leap', title: 'Wisp Leap', genre: 'Rooftop runner',
		text: 'Run the rooftops of a neon city at ever higher speed, with one button. The roofs are floor heights generated ahead with gaps sized for your speed; the plugin\'s physics stops you at facades, and buildings that give way sink by runtime level editing.',
		controls: 'Space / click / tap to jump, hold for higher'
	},
	{
		key: 'race', title: 'Wisp Circuit', genre: 'Time trial racer',
		text: 'Third person hover kart on a tile track: chase camera, checkpoints and laps, boost pads, minimap.',
		controls: 'W/S throttle, A/D steer'
	},
	{
		key: 'arena', title: 'Wisp Arena', genre: 'Twin-stick shooter',
		text: 'Top-down arena, mouse aiming through picking, plugin physics, blocks that sink and barriers that rise while you play.',
		controls: 'WASD move, mouse aim + shoot, 1-4 weapons'
	},
	{
		key: 'jrpg', title: 'Wisp Tale', genre: 'JRPG',
		text: 'A small role playing game in a diorama look: village and wilds on a tilted camera, talking villagers, a quest, shop and turn based party battles.',
		controls: 'Arrows/WASD move, Z/Enter confirm, X/Esc cancel'
	},
	{
		key: 'tactics', title: 'Wisp Tactics', genre: 'Tactics RPG',
		text: 'A turn based tactics battle on an isometric battlefield: cliffs from floor heights, smooth ramps for roads and hills, high ground that adds damage and bow range, back attacks, a charge time turn order and an enemy AI. The camera orbits in 90° steps.',
		controls: 'Mouse or arrows + Enter, Esc back, Q/E rotate, wheel zoom'
	},
	{
		key: 'cards', title: 'Wisp Gambit', genre: 'Card battler',
		text: 'A lane based card duel at a candle lit table: cards are flat quads on the board, dealt and flipped with tweens, picked with the mouse through the 3D view.',
		controls: 'Mouse: pick card, pick lane, end turn'
	},
	{
		key: 'defense', title: 'Wisp Siege', genre: 'Tower defense',
		text: 'Every text is a Phaser bitmap font: in the engine HUD and as BitmapText objects. Towers are placed by picking.',
		controls: 'Mouse to build, 1-3 tower, N next wave'
	},
	{
		key: 'puzzle', title: 'Wisp Crates', genre: 'Puzzle',
		text: 'Push crates onto the targets. Tweened grid moves, crates and gates as live level geometry, undo.',
		controls: 'WASD/arrows move, Z undo, R restart'
	},
	{
		key: 'editor', title: 'Level Editor', genre: 'Tool',
		text: 'Build levels on a 2D grid and see them live in 3D: walls, floor and ceiling heights, stairs, ramps, 45° walls and lights on up to 8 stacked storeys. Walk the result, then export plain LevelData.',
		controls: 'Click paint, right click clear, F/W/C/H/S/R tools, 1-8 storey, G walk'
	}
];
