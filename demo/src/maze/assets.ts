import type * as Phaser from 'phaser';

/** Key of the item sprite sheet: 2 frames of 32x32 pixels, frame 0 = key, frame 1 = oil flask. */
export const ITEMS = 'maze-items';

/** The colors of the pixel art below, as CSS colors per character. */
const COLORS: Record<string, string> = {
	G: '#ffd250', g: '#c08a20', W: '#d8f0f8', O: '#ff9a30', o: '#c05a10', B: '#8a5a32'
};

/** The item sprites, 16x16 logical pixels each; '.' is transparent. */
const SPRITES = [
	[
		'................',
		'......GGGG......',
		'.....GGggGG.....',
		'.....Gg..gG.....',
		'.....Gg..gG.....',
		'.....GGggGG.....',
		'......GGGG......',
		'.......Gg.......',
		'.......Gg.......',
		'.......Gg.......',
		'.......GGGg.....',
		'.......Gg.......',
		'.......GGGg.....',
		'.......Gg.......',
		'................',
		'................'
	],
	[
		'................',
		'................',
		'......BBBB......',
		'.......WW.......',
		'.......WW.......',
		'......WWWW......',
		'.....WOOOOW.....',
		'....WOOOOOOW....',
		'....WOOOOOoW....',
		'....WOOOOOoW....',
		'....WOOOOooW....',
		'.....WOoooW.....',
		'......WWWW......',
		'................',
		'................',
		'................'
	]
];

/**
 * Draws the item sprites of the maze game into a canvas texture. Like all art of the
 * demo it is generated at runtime; the plugin reads it through its Phaser texture key
 * (`new AnimationSheet(ITEMS, 32, 32)`). Does nothing if the texture exists already,
 * so it is safe to call from `create()` on every scene restart.
 *
 * @param scene - The scene whose Texture Manager gets the texture.
 */
export function createMazeTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists(ITEMS)) { return; }
	const tex = scene.textures.createCanvas(ITEMS, SPRITES.length * 32, 32)!;
	const ctx = tex.getContext();
	SPRITES.forEach((rows, frame) => rows.forEach((row, y) => {
		for (let x = 0; x < row.length; x++) {
			if (row[x] === '.') { continue; }
			ctx.fillStyle = COLORS[row[x]];
			ctx.fillRect(frame * 32 + x * 2, y * 2, 2, 2); // 2 real pixels per logical pixel
		}
	}));
	tex.refresh();
}
