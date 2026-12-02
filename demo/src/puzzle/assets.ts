import type * as Phaser from 'phaser';

/** Edge length of one tile of the generated textures, in pixels. */
const SIZE = 64;

/**
 * Tile numbers of the `puzzle-tiles` tileset (1-based, as used in level data). The
 * target has three frames (tiles 3 to 5) that the scene plays as a tile animation.
 */
export const PUZZLE_TILE = { FLOOR: 1, WALL: 2, TARGET: 3, PLATE: 6, PLATE_DOWN: 7, GATE: 8 } as const;

/** Paints one tile into a 64 x 64 area whose top left corner is the origin of `ctx`. */
type Painter = (ctx: CanvasRenderingContext2D) => void;

/**
 * Fills the tile with a color and adds a light top/left and a dark bottom/right edge.
 *
 * @param ctx - The context to draw with, translated to the tile.
 * @param color - CSS color of the tile.
 * @param inset - Distance of the bevel from the edge of the tile, in pixels.
 */
function slab(ctx: CanvasRenderingContext2D, color: string, inset = 0): void {
	const s = SIZE - inset * 2;
	ctx.fillStyle = color;
	ctx.fillRect(inset, inset, s, s);
	ctx.fillStyle = 'rgba(255,255,255,0.16)';
	ctx.fillRect(inset, inset, s, 3);
	ctx.fillRect(inset, inset, 3, s);
	ctx.fillStyle = 'rgba(0,0,0,0.3)';
	ctx.fillRect(inset, inset + s - 3, s, 3);
	ctx.fillRect(inset + s - 3, inset, 3, s);
}

/** The plain floor: one dark stone slab with a few specks. */
const floor: Painter = ctx => {
	slab(ctx, '#3b4257');
	ctx.fillStyle = 'rgba(0,0,0,0.18)';
	for (let i = 0; i < 14; i++) { ctx.fillRect((i * 37) % 56 + 4, (i * 23) % 56 + 4, 3, 2); }
};

/** The walls: lighter masonry; the same tile covers the top and the sides of a raised tile. */
const wall: Painter = ctx => {
	slab(ctx, '#7c86a6');
	ctx.fillStyle = '#4c5470';
	ctx.fillRect(0, 31, SIZE, 3);
	ctx.fillRect(31, 0, 3, 31);
	ctx.fillRect(15, 34, 3, 30);
	ctx.fillRect(47, 34, 3, 30);
};

/**
 * Creates the painter of one frame of the target rune: a ring and a diamond on the floor.
 *
 * @param glow - Brightness of the rune, 0..1.
 *
 * @returns The painter of that frame.
 */
function target(glow: number): Painter {
	return ctx => {
		floor(ctx);
		const color = `rgba(${Math.round(120 + 135 * glow)},${Math.round(200 + 55 * glow)},255,${0.55 + 0.45 * glow})`;
		ctx.strokeStyle = color;
		ctx.fillStyle = color;
		ctx.lineWidth = 4;
		ctx.beginPath();
		ctx.arc(32, 32, 20, 0, Math.PI * 2);
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo(32, 22); ctx.lineTo(42, 32); ctx.lineTo(32, 42); ctx.lineTo(22, 32);
		ctx.fill();
	};
}

/**
 * Creates the painter of the pressure plate.
 *
 * @param down - True for the plate while something stands on it.
 *
 * @returns The painter of that state.
 */
function plate(down: boolean): Painter {
	return ctx => {
		floor(ctx);
		slab(ctx, down ? '#7a4a1c' : '#d98a2b', down ? 12 : 8);
		ctx.fillStyle = down ? '#ffd27a' : '#5a3410';
		ctx.fillRect(28, 28, 8, 8);
	};
}

/** The gate: hazard stripes in a steel frame, on its top as well as on its sides. */
const gate: Painter = ctx => {
	slab(ctx, '#2a2c34');
	ctx.save();
	ctx.beginPath();
	ctx.rect(6, 6, 52, 52);
	ctx.clip();
	ctx.fillStyle = '#e6b422';
	for (let i = -64; i < 64; i += 20) {
		ctx.beginPath();
		ctx.moveTo(i, 64); ctx.lineTo(i + 64, 0); ctx.lineTo(i + 74, 0); ctx.lineTo(i + 10, 64);
		ctx.fill();
	}
	ctx.restore();
};

/** The crate: planks in a frame with a cross brace. One texture is used for all its faces. */
const crate: Painter = ctx => {
	slab(ctx, '#b98244');
	ctx.fillStyle = '#8f5f2c';
	for (let x = 16; x < SIZE; x += 16) { ctx.fillRect(x - 1, 0, 2, SIZE); }
	ctx.strokeStyle = '#6e4519';
	ctx.lineWidth = 7;
	ctx.strokeRect(3.5, 3.5, 57, 57);
	ctx.beginPath();
	ctx.moveTo(6, 6); ctx.lineTo(58, 58);
	ctx.moveTo(58, 6); ctx.lineTo(6, 58);
	ctx.stroke();
};

/**
 * Generates the textures of the puzzle on canvases, unless they exist already (textures
 * belong to the game and survive a restart of the scene):
 *  - `puzzle-tiles`: the tileset of the level, 4 x 2 tiles of 64 px, see `PUZZLE_TILE`
 *  - `puzzle-crate`: the 64 x 64 texture of all faces of a crate
 *
 * @param scene - Any scene of the game; used for its Texture Manager.
 */
export function createPuzzleTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists('puzzle-tiles')) { return; }

	const tiles = scene.textures.createCanvas('puzzle-tiles', SIZE * 4, SIZE * 2)!;
	const painters = [floor, wall, target(0), target(0.5), target(1), plate(false), plate(true), gate];
	painters.forEach((paint, i) => {
		const ctx = tiles.getContext();
		ctx.save();
		ctx.translate((i % 4) * SIZE, (i >> 2) * SIZE);
		paint(ctx);
		ctx.restore();
	});
	tiles.refresh();

	const box = scene.textures.createCanvas('puzzle-crate', SIZE, SIZE)!;
	crate(box.getContext());
	box.refresh();
}
