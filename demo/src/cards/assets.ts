import type * as Phaser from 'phaser';
import { type CardDef, type Keyword, KEYWORDS, type Shape } from './data';

/**
 * All textures of "Wisp Gambit", painted at runtime into canvas textures:
 *  - `cards-tiles`  the tileset of the room (64 pixel tiles)
 *  - `cards-props`  a grid sheet of 32 pixel cells: flames, gems, bell, snuffer ...
 *  - `cards-keeper` the opponent, four expressions of 64 x 96 pixels
 *  - `cards-atlas`  the card faces: ONE canvas with a frame per card in play
 */

/** Tile numbers of the `cards-tiles` tileset (1-based, as used in level data). */
export const ROOM_TILE = { FLOOR: 1, WALL: 2, CEILING: 3, TABLE: 4 } as const;

/** Frame numbers of the `cards-props` sheet (0-based). */
export const PROP = {
	CANDLE: 0, CANDLE_B: 1, WARD: 2, WARD_B: 3, WARD_OUT: 4, GEM: 5, GEM_SPENT: 6, GEM_LOCKED: 7,
	BELL: 8, SNUFFER: 9, SPARK: 10, SLOT: 11, KEEPER_WARD: 12, KEEPER_WARD_B: 13, SLOT_OK: 14, SLOT_PICKED: 15
} as const;

/** Width of a card face in the atlas, in pixels. */
export const FACE_W = 120;
/** Height of a card face in the atlas, in pixels. */
export const FACE_H = 168;
/** Card faces per row of the atlas. */
const ATLAS_COLS = 8;
/** Rows of card faces in the atlas. */
const ATLAS_ROWS = 6;
/** Number of card faces the atlas has room for; the frame after them is the card back. */
export const FACE_SLOTS = ATLAS_COLS * ATLAS_ROWS - 1;
/** Frame number of the card back in the atlas sheet. */
export const BACK_FRAME = FACE_SLOTS;
/** Names of the atlas frames in frame number order: `c0`, `c1`, ... and `back`. */
export const FACE_FRAMES = [...Array.from({ length: FACE_SLOTS }, (_, i) => `c${i}`), 'back'];

/**
 * The creatures as pixel art: 12 rows of 8 characters, the left half of a 16 pixel wide
 * figure that is mirrored to the right. `a` = body, `b` = shade and `c` = glow color of the
 * card (`CardDef.pal`), `k` = dark (eyes, outlines), `.` = empty.
 */
const SHAPES: Record<Shape, string[]> = {
	mote: ['........', '.......c', '......cc', '.....cca', '....ccaa', '....cakc', '....ccaa', '.....cca', '......cc',
		'.......c', '........', '........'],
	wisp: ['.......a', '......aa', '......aa', '.....aaa', '....aaac', '...aaacc', '...aakcc', '...aaccc', '...baccc',
		'....bacc', '.....bba', '........'],
	candle: ['.......c', '......cc', '......ca', '.......k', '....aaaa', '....aaaa', '....akaa', '....aaaa', '....baaa',
		'...abaaa', '...bbaaa', '...bbbbb'],
	shard: ['.......a', '......aa', '.....aac', '.....acc', '....aacc', '....akcc', '...aaacc', '....abcc', '....abbc',
		'.....abb', '......ab', '.......b'],
	clockwork: ['........', '.....k..', '....k...', '...aaaaa', '..aaaaaa', '..aakaac', '..aaaacc', '..baaaac', '...bbbbb',
		'..k..k..', '.k...k..', '........'],
	lantern: ['.....kkk', '....k...', '...bbbbb', '...acccc', '...acccc', '...ackcc', '...acccc', '...acccc', '...bbbbb',
		'....bbbb', '........', '........'],
	golem: ['....bbbb', '....aaaa', '....akaa', '.bbbaaaa', '.aabaaaa', '.aabaacc', '.aa.aacc', '.bb.aaaa', '....aaab',
		'....aa.b', '....aa..', '...bbb..'],
	shade: ['.....aaa', '....aaaa', '...aaaaa', '...aacaa', '...aacaa', '..aaaaaa', '..aaaaaa', '..baaaaa', '..baabaa',
		'..b.ab.a', '....b...', '........'],
	chandelier: ['.......k', '.......k', '.c.....k', '.c..c..b', '.a..a.bb', '.abbabbb', '..bbbbbb', '....bbbk', '.....bbc',
		'......bc', '.......b', '........'],
	furnace: ['..bbbbbb', '..aaaaaa', '..akaaka', '..aaaaaa', '..aabbbb', '..abcccc', '..abccac', '..abcccc', '..aabbbb',
		'..aaaaaa', '..bb..bb', '........']
};

/**
 * Creates a canvas texture unless it exists already (textures belong to the game and
 * survive a restart of the scene).
 *
 * @param scene - Any scene.
 * @param key - The texture key.
 * @param width - Width in pixels.
 * @param height - Height in pixels.
 * @param paint - Paints the texture; only called when it is created.
 */
function canvasTexture(
	scene: Phaser.Scene, key: string, width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void
): void {
	if (scene.textures.exists(key)) { return; }
	const tex = scene.textures.createCanvas(key, width, height)!;
	paint(tex.getContext());
	tex.refresh(); // Uploads the canvas; the plugin finds the texture under its key
}

/**
 * Paints one cell of a sheet with the origin moved to its top left corner.
 *
 * @param ctx - The context of the sheet.
 * @param x - Left edge of the cell, in pixels.
 * @param y - Top edge of the cell, in pixels.
 * @param paint - Paints the cell.
 */
function cell(ctx: CanvasRenderingContext2D, x: number, y: number, paint: () => void): void {
	ctx.save();
	ctx.translate(x, y);
	paint();
	ctx.restore();
}

/**
 * Fills a list of rectangles with one color.
 *
 * @param ctx - The context to draw with.
 * @param color - CSS color.
 * @param rects - The rectangles as [x, y, width, height].
 */
function rects(ctx: CanvasRenderingContext2D, color: string, rects: number[][]): void {
	ctx.fillStyle = color;
	for (const [x, y, w, h] of rects) { ctx.fillRect(x, y, w, h); }
}

/**
 * Paints the tileset of the room: dark floor boards, wall panels, a ceiling and the wood of
 * the table (which the plugin also uses for the sides of the raised table tiles).
 *
 * @param ctx - The context of the 256 x 64 tileset.
 */
function paintTiles(ctx: CanvasRenderingContext2D): void {
	const planks = (x: number, base: string, line: string, vertical: boolean, count: number): void => cell(ctx, x, 0, () => {
		rects(ctx, base, [[0, 0, 64, 64]]);
		const step = 64 / count;
		for (let i = 0; i < count; i++) {
			// A slightly different shade per plank, a dark gap and a few grain lines
			ctx.fillStyle = `rgba(255,220,170,${0.03 + ((i * 7) % 4) * 0.025})`;
			if (vertical) { ctx.fillRect(i * step, 0, step, 64); }
			else { ctx.fillRect(0, i * step, 64, step); }
			ctx.fillStyle = line;
			if (vertical) { ctx.fillRect(i * step, 0, 2, 64); }
			else { ctx.fillRect(0, i * step, 64, 2); }
			ctx.fillStyle = 'rgba(0,0,0,0.14)';
			for (let g = 0; g < 3; g++) {
				const a = ((i * 29 + g * 17) % 11) / 11 * (step - 5) + 3, b = (i * 13 + g * 23) % 40;
				if (vertical) { ctx.fillRect(i * step + a, b, 1, 22); }
				else { ctx.fillRect(b, i * step + a, 22, 1); }
			}
		}
	});
	planks(0, '#3a2c26', '#1c1412', true, 4);     // Floor
	planks(64, '#4a3a44', '#221a22', true, 2);    // Wall panels
	planks(128, '#221c20', '#120e12', false, 2);  // Ceiling
	planks(192, '#7a5236', '#4a2e1c', false, 4);  // Table
}

/**
 * Paints the sheet of small props, 8 cells of 32 x 32 pixels per row. Everything is drawn
 * with hard edges: the plugin discards translucent texels (alpha test).
 *
 * @param ctx - The context of the 256 x 64 sheet.
 */
function paintProps(ctx: CanvasRenderingContext2D): void {
	const at = (frame: number, paint: () => void): void => cell(ctx, (frame % 8) * 32, Math.floor(frame / 8) * 32, paint);
	const flame = (x: number, y: number, lean: number, outer: string, inner: string): void => {
		rects(ctx, outer, [[x - 3, y - 6, 6, 6], [x - 2 + lean, y - 9, 4, 3], [x - 1 + lean, y - 12, 2, 3]]);
		rects(ctx, inner, [[x - 1, y - 5, 2, 4]]);
	};
	// Table candle, two flame frames
	[PROP.CANDLE, PROP.CANDLE_B].forEach((frame, i) => at(frame, () => {
		rects(ctx, '#e8dcc0', [[12, 14, 8, 16]]);
		rects(ctx, '#b0a080', [[18, 14, 2, 16], [10, 30, 12, 2]]);
		rects(ctx, '#2a2020', [[15, 12, 2, 2]]);
		flame(16, 12, i ? 1 : -1, '#ffb040', '#fff4c0');
	}));
	// Wardlights: a small cup with a flame (gold for the player, violet for the Keeper), or put out
	const cup = (): void => rects(ctx, '#8a7448', [[10, 24, 12, 6], [12, 30, 8, 2]]);
	[[PROP.WARD, -1, '#ffd060', '#ffffff'], [PROP.WARD_B, 1, '#ffd060', '#ffffff'],
		[PROP.KEEPER_WARD, -1, '#b080ff', '#f0e0ff'], [PROP.KEEPER_WARD_B, 1, '#b080ff', '#f0e0ff']
	].forEach(([frame, lean, outer, inner]) => at(frame as number, () => {
		cup();
		flame(16, 24, lean as number, outer as string, inner as string);
	}));
	at(PROP.WARD_OUT, () => {
		cup();
		rects(ctx, '#4a4038', [[10, 24, 12, 2]]);
		rects(ctx, '#6a6470', [[15, 19, 2, 4], [17, 14, 2, 4], [14, 9, 2, 4]]); // A wisp of smoke
	});
	// Glow gems: lit, spent this turn, not unlocked yet
	const gem = (body: string, light: string): void => {
		ctx.fillStyle = body;
		ctx.beginPath(); ctx.moveTo(16, 4); ctx.lineTo(26, 16); ctx.lineTo(16, 28); ctx.lineTo(6, 16); ctx.fill();
		ctx.fillStyle = light;
		ctx.beginPath(); ctx.moveTo(16, 8); ctx.lineTo(21, 16); ctx.lineTo(16, 20); ctx.lineTo(11, 16); ctx.fill();
	};
	at(PROP.GEM, () => gem('#ffb020', '#fff6c0'));
	at(PROP.GEM_SPENT, () => gem('#5a4630', '#7a6444'));
	at(PROP.GEM_LOCKED, () => gem('#2c2630', '#221c26'));
	at(PROP.BELL, () => {
		rects(ctx, '#c89a3a', [[13, 5, 6, 3], [10, 8, 12, 6], [8, 14, 16, 8], [6, 22, 20, 4]]);
		rects(ctx, '#f0d070', [[11, 9, 3, 12]]);
		rects(ctx, '#7a5a1a', [[14, 26, 4, 4], [14, 2, 4, 3]]);
	});
	at(PROP.SNUFFER, () => {
		// A cone on a long handle
		rects(ctx, '#8a8f9a', [[6, 6, 4, 4], [4, 10, 8, 5], [2, 15, 12, 5]]);
		rects(ctx, '#c8ccd4', [[5, 11, 2, 8]]);
		rects(ctx, '#6a5a3a', [[10, 8, 16, 2], [24, 8, 2, 20], [22, 28, 6, 2]]);
	});
	at(PROP.SPARK, () => rects(ctx, '#fff2b0', [[12, 12, 8, 8]]));
	// The outline of a slot: only the corners, so the wood shows through. Three colors,
	// because the vertex color of a quad does not tint the light of point lights
	[[PROP.SLOT, '#6a5a44'], [PROP.SLOT_OK, '#7dff8a'], [PROP.SLOT_PICKED, '#ffa040']].forEach(([frame, color]) => at(frame as number, () => {
		rects(ctx, color as string, [[0, 0, 10, 2], [0, 0, 2, 10], [22, 0, 10, 2], [30, 0, 2, 10],
			[0, 30, 10, 2], [0, 22, 2, 10], [22, 30, 10, 2], [30, 22, 2, 10]]);
	}));
}

/**
 * Paints the four expressions of the Keeper (calm, pleased, angry, dim): a hooded robe
 * with a lantern for a head, whose flames are his eyes.
 *
 * @param ctx - The context of the 256 x 96 sheet.
 */
function paintKeeper(ctx: CanvasRenderingContext2D): void {
	for (let mood = 0; mood < 4; mood++) {
		cell(ctx, mood * 64, 0, () => {
			const bow = mood === 3 ? 4 : 0; // Conceding: the head hangs
			// Robe: shoulders widening to the bottom, with folds
			ctx.fillStyle = '#2a2238';
			ctx.beginPath();
			ctx.moveTo(22, 40); ctx.lineTo(42, 40); ctx.lineTo(58, 56); ctx.lineTo(62, 96); ctx.lineTo(2, 96); ctx.lineTo(6, 56);
			ctx.fill();
			rects(ctx, '#3a3050', [[14, 58, 3, 38], [30, 50, 3, 46], [46, 58, 3, 38]]);
			rects(ctx, '#1a1426', [[22, 54, 2, 42], [40, 54, 2, 42]]);
			// Hood around the head
			ctx.fillStyle = '#1e182c';
			ctx.beginPath(); ctx.ellipse(32, 26 + bow, 21, 25, 0, 0, Math.PI * 2); ctx.fill();
			ctx.fillStyle = '#3a3050';
			ctx.beginPath(); ctx.ellipse(32, 25 + bow, 18, 22, 0, Math.PI, Math.PI * 2); ctx.fill();
			ctx.fillStyle = '#120e1c';
			ctx.beginPath(); ctx.ellipse(32, 27 + bow, 15, 19, 0, 0, Math.PI * 2); ctx.fill();
			// The lantern: brass frame, glass, flame eyes
			const y = 12 + bow;
			const glass = ['#ffd98a', '#ffe9a8', '#ff8a5a', '#4a4058'][mood];
			rects(ctx, '#b88a30', [[21, y, 22, 28], [26, y - 4, 12, 4], [30, y - 7, 4, 3]]);
			rects(ctx, glass, [[24, y + 3, 16, 22]]);
			rects(ctx, '#b88a30', [[31, y + 3, 2, 22]]);
			rects(ctx, '#f0d070', [[21, y, 22, 2], [21, y + 26, 22, 2]]);
			const eye = mood === 3 ? '#8a7aa0' : '#3a1808';
			if (mood === 0) { rects(ctx, eye, [[26, y + 9, 3, 8], [35, y + 9, 3, 8]]); }
			else if (mood === 1) { rects(ctx, eye, [[25, y + 12, 2, 3], [27, y + 10, 2, 2], [29, y + 12, 2, 3], [34, y + 12, 2, 3], [36, y + 10, 2, 2], [38, y + 12, 2, 3]]); }
			else if (mood === 2) { rects(ctx, eye, [[25, y + 8, 2, 3], [27, y + 10, 2, 4], [29, y + 13, 1, 3], [37, y + 8, 2, 3], [35, y + 10, 2, 4], [34, y + 13, 1, 3]]); }
			else { rects(ctx, eye, [[27, y + 15, 2, 2], [35, y + 15, 2, 2]]); }
		});
	}
}

/**
 * Draws the icon of a keyword into a 12 x 12 pixel area.
 *
 * @param ctx - The context to draw with.
 * @param key - The keyword.
 * @param x - Left edge of the icon.
 * @param y - Top edge of the icon.
 */
function paintIcon(ctx: CanvasRenderingContext2D, key: Keyword, x: number, y: number): void {
	const shapes: Record<Keyword, number[][]> = {
		flicker: [[6, 0, 3, 5], [3, 4, 6, 3], [3, 7, 3, 5]],                        // A bolt
		reach: [[5, 1, 2, 10], [0, 4, 3, 2], [9, 4, 3, 2], [2, 6, 8, 2]],           // Arms to both sides
		shell: [[3, 1, 6, 2], [1, 3, 10, 5], [3, 8, 6, 3]],                         // A shield
		kindle: [[5, 0, 2, 3], [3, 3, 6, 4], [2, 7, 8, 4]],                         // A flame
		haunt: [[2, 1, 8, 7], [2, 8, 2, 3], [5, 8, 2, 3], [8, 8, 2, 3]],            // A ghost
		drift: [[0, 5, 12, 2], [2, 3, 2, 6], [8, 3, 2, 6]],                         // A double arrow
		beacon: [[4, 4, 4, 4], [5, 0, 2, 3], [5, 9, 2, 3], [0, 5, 3, 2], [9, 5, 3, 2]] // Rays
	};
	rects(ctx, KEYWORDS[key].color, shapes[key].map(([rx, ry, w, h]) => [x + rx, y + ry, w, h]));
	if (key === 'haunt') { rects(ctx, '#1a1024', [[x + 4, y + 3, 1, 2], [x + 7, y + 3, 1, 2]]); }
}

/**
 * Traces a rounded rectangle as the current path.
 *
 * @param ctx - The context.
 * @param x - Left edge.
 * @param y - Top edge.
 * @param w - Width.
 * @param h - Height.
 * @param r - Corner radius.
 */
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.arcTo(x + w, y, x + w, y + h, r);
	ctx.arcTo(x + w, y + h, x, y + h, r);
	ctx.arcTo(x, y + h, x, y, r);
	ctx.arcTo(x, y, x + w, y, r);
	ctx.closePath();
}

/** What `paintFace()` needs to know about a card: its definition and its current values. */
export interface FaceValues {
	/** The printed card. */
	def: CardDef;
	/** Current attack, including Kindle. */
	atk: number;
	/** Current health. */
	hp: number;
}

/**
 * Paints a number with a dark outline, centered on a point.
 *
 * @param ctx - The context to draw with.
 * @param text - The text.
 * @param x - Horizontal center.
 * @param y - Vertical center.
 * @param font - CSS font.
 * @param color - CSS fill color.
 */
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, color: string): void {
	ctx.font = font;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.lineWidth = 4;
	ctx.strokeStyle = '#140e18';
	ctx.strokeText(text, x, y);
	ctx.fillStyle = color;
	ctx.fillText(text, x, y);
}

/**
 * Paints the face of a card into its frame of the atlas canvas: border, cost gem, name,
 * the pixel art creature, keyword icons with their names, and the attack / health badges.
 * Values that differ from the printed ones are colored (red = lower, green = higher).
 * The caller has to upload the canvas afterwards, see `CardsScene.repaint()`.
 *
 * @param scene - Any scene of the game.
 * @param slot - The frame of the atlas to paint, 0..`FACE_SLOTS` - 1.
 * @param card - The card and its current values.
 */
export function paintFace(scene: Phaser.Scene, slot: number, card: FaceValues): void {
	const ctx = (scene.textures.get('cards-atlas') as Phaser.Textures.CanvasTexture).getContext();
	const def = card.def;
	const foe = def.ember === 0; // Only the cards of the Keeper have no Ember
	cell(ctx, (slot % ATLAS_COLS) * FACE_W, Math.floor(slot / ATLAS_COLS) * FACE_H, () => {
		ctx.clearRect(0, 0, FACE_W, FACE_H);
		roundRect(ctx, 1, 1, FACE_W - 2, FACE_H - 2, 9);
		ctx.fillStyle = foe ? '#8a6ad8' : '#d8a848';
		ctx.fill();
		roundRect(ctx, 5, 5, FACE_W - 10, FACE_H - 10, 6);
		ctx.fillStyle = foe ? '#221a34' : '#2e2218';
		ctx.fill();

		// Art window with the creature: every character of the shape is a 5 pixel square
		ctx.fillStyle = foe ? '#120e20' : '#1a120c';
		ctx.fillRect(10, 32, 100, 66);
		const colors: Record<string, string> = { a: def.pal[0], b: def.pal[1], c: def.pal[2], k: '#141018' };
		SHAPES[def.shape].forEach((row, y) => [...row].forEach((ch, x) => {
			if (ch === '.') { return; }
			ctx.fillStyle = colors[ch];
			ctx.fillRect(20 + x * 5, 35 + y * 5, 5, 5);
			ctx.fillRect(20 + (15 - x) * 5, 35 + y * 5, 5, 5); // Mirrored right half
		}));

		// Name, shrunk to fit beside the cost gem
		ctx.textBaseline = 'middle';
		ctx.textAlign = 'left';
		ctx.fillStyle = '#f6ecd0';
		let size = 14;
		const left = foe ? 10 : 33;
		do { ctx.font = `bold ${size}px sans-serif`; } while (ctx.measureText(def.name).width > FACE_W - left - 8 && --size > 8);
		ctx.fillText(def.name, left, 19);
		if (!foe) {
			ctx.fillStyle = '#ffb020';
			ctx.beginPath(); ctx.arc(19, 19, 11, 0, Math.PI * 2); ctx.fill();
			label(ctx, String(def.cost), 19, 20, 'bold 16px sans-serif', '#ffffff');
		}

		// Keywords: icon + name, one line each
		def.keys.forEach((key, i) => {
			paintIcon(ctx, key, 12, 103 + i * 15);
			ctx.font = 'bold 12px sans-serif';
			ctx.textAlign = 'left';
			ctx.fillStyle = KEYWORDS[key].color;
			ctx.fillText(KEYWORDS[key].name, 29, 110 + i * 15);
		});

		// Attack (left, a flame colored disc) and health (right, a pale disc)
		const tone = (now: number, printed: number): string => (now < printed ? '#ff7a6a' : now > printed ? '#8dff8a' : '#ffffff');
		ctx.fillStyle = '#c8501e';
		ctx.beginPath(); ctx.arc(22, 146, 14, 0, Math.PI * 2); ctx.fill();
		label(ctx, String(card.atk), 22, 147, 'bold 21px sans-serif', tone(card.atk, def.atk));
		ctx.fillStyle = '#3a6a8a';
		ctx.beginPath(); ctx.arc(FACE_W - 22, 146, 14, 0, Math.PI * 2); ctx.fill();
		label(ctx, String(Math.max(0, card.hp)), FACE_W - 22, 147, 'bold 21px sans-serif', tone(card.hp, def.hp));
		if (!foe) {
			// Ember: what snuffing the card is worth
			ctx.fillStyle = '#ffb020';
			ctx.beginPath(); ctx.moveTo(53, 140); ctx.lineTo(58, 147); ctx.lineTo(53, 154); ctx.lineTo(48, 147); ctx.fill();
			label(ctx, `${def.ember}`, 67, 148, 'bold 13px sans-serif', '#ffd98a');
		}
	});
}

/**
 * Creates all textures of the game that do not exist yet. The card atlas starts with only
 * the card back painted; the faces are painted when a duel deals its cards.
 *
 * One Phaser frame is added per card face with `texture.add()`: the plugin turns those into
 * the frames of an atlas sheet (`AnimationSheet.atlas('cards-atlas', FACE_FRAMES)`), and
 * Phaser Images (the inspector) can show the very same frames.
 *
 * @param scene - The scene that is being created.
 */
export function createCardTextures(scene: Phaser.Scene): void {
	canvasTexture(scene, 'cards-tiles', 256, 64, paintTiles);
	canvasTexture(scene, 'cards-props', 256, 64, paintProps);
	canvasTexture(scene, 'cards-keeper', 256, 96, paintKeeper);
	canvasTexture(scene, 'cards-atlas', 1024, 1024, ctx => {
		const tex = scene.textures.get('cards-atlas');
		FACE_FRAMES.forEach((name, i) => {
			tex.add(name, 0, (i % ATLAS_COLS) * FACE_W, Math.floor(i / ATLAS_COLS) * FACE_H, FACE_W, FACE_H);
		});
		// The card back: a lantern emblem on dark cloth
		cell(ctx, (BACK_FRAME % ATLAS_COLS) * FACE_W, Math.floor(BACK_FRAME / ATLAS_COLS) * FACE_H, () => {
			roundRect(ctx, 1, 1, FACE_W - 2, FACE_H - 2, 9);
			ctx.fillStyle = '#6a5a8a';
			ctx.fill();
			roundRect(ctx, 5, 5, FACE_W - 10, FACE_H - 10, 6);
			ctx.fillStyle = '#241c38';
			ctx.fill();
			ctx.fillStyle = '#3a2e58';
			for (let i = 0; i < 9; i++) { ctx.fillRect(12 + i * 11, 12, 5, FACE_H - 24); }
			roundRect(ctx, 34, 52, 52, 64, 8);
			ctx.fillStyle = '#b88a30';
			ctx.fill();
			rects(ctx, '#241c38', [[40, 60, 40, 48]]);
			rects(ctx, '#ffd98a', [[54, 70, 12, 22], [57, 64, 6, 6]]);
			rects(ctx, '#b88a30', [[52, 44, 16, 8]]);
		});
	});
}
