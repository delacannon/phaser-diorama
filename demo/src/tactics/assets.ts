import type * as Phaser from 'phaser';
import { hash, outline, Pen } from '../jrpg/assets';

/**
 * The textures of "Wisp Tactics", all painted at runtime: the terrain tileset, the unit
 * sheet, the translucent panel that marks tiles, the turn pointer and a few effects.
 */

/** Edge length of a tile of the tileset, in pixels. Tiles are painted at 32 px and doubled. */
const TILE_PX = 64;
/** Tiles per row of the tileset. */
const COLUMNS = 8;

/** Texture keys. */
export const TEX = {
	TILES: 'tactics-tiles',
	UNITS: 'tactics-units',
	PANEL: 'tactics-panel',
	POINTER: 'tactics-pointer',
	FX: 'tactics-fx',
	SHADOW: 'tactics-shadow'
} as const;

/**
 * Tile numbers of the tileset (1-based, as used in level data). WATER has three frames
 * (WATER, +1, +2) that the scene plays as a tile animation.
 */
export const T = {
	GRASS: 1, MEADOW: 2, FLOWERS: 3, DIRT: 4, ROAD: 5, ROCK: 6, BRICK: 7, PLANKS: 8, WATER: 9, FLAGS: 12
} as const;

/** A color as [red, green, blue], 0..255. */
type Rgb = [number, number, number];
/** Returns the color of one pixel of a 32 x 32 tile. */
type TileFn = (x: number, y: number) => Rgb;

/** Scales a color, limited to 255 per channel. */
const shade = (c: Rgb, f: number): Rgb => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];

/** Grass: two shades of noise plus a few bright blades. */
const grass = (base: Rgb, seed: number): TileFn => (x, y) => {
	const n = hash(x, y, seed), blade = hash(x >> 1, y, seed + 3) > 0.93;
	return shade(base, blade ? 1.35 : 0.88 + n * 0.22);
};

/** Earth with pebbles. */
const dirt: TileFn = (x, y) => {
	const n = hash(x, y, 7);
	return n > 0.95 ? [150, 130, 110] : shade([120, 88, 58], 0.85 + hash(x >> 1, y >> 1, 8) * 0.3);
};

/** Big flag stones of a road, with dark mortar. */
const road: TileFn = (x, y) => {
	const row = y >> 3, sx = (x + (row % 2) * 5) % 32;
	if (y % 8 === 0 || sx % 10 === 0) { return [70, 64, 70]; }
	const stone = hash(Math.floor(sx / 10), row, 11);
	return shade([150, 142, 136], 0.85 + stone * 0.2 + hash(x, y, 12) * 0.08);
};

/** Layered rock for cliffs: horizontal strata with cracks. */
const rock: TileFn = (x, y) => {
	const band = Math.floor((y + Math.sin(x * 0.4) * 1.5) / 6);
	const crack = hash(x >> 2, band, 21) > 0.86 && x % 4 === 0;
	if (crack) { return [52, 46, 48]; }
	return shade([118, 108, 100], 0.75 + hash(band, 0, 22) * 0.25 + hash(x, y, 23) * 0.12);
};

/** Mossy brick of the ruined tower. */
const brick: TileFn = (x, y) => {
	const row = y >> 3, sx = (x + (row % 2) * 8) % 32;
	if (y % 8 === 0 || sx % 16 === 0) { return [56, 58, 70]; }
	const moss = hash(x >> 1, y >> 1, 31) > 0.78 - (y / 32) * 0.3;
	if (moss) { return shade([70, 120, 60], 0.85 + hash(x, y, 32) * 0.3); }
	return shade([158, 160, 176], 0.85 + hash(Math.floor(sx / 16), row, 33) * 0.15);
};

/** Wooden planks of the bridge. */
const planks: TileFn = (x, y) => {
	if (x % 8 === 0) { return [52, 34, 22]; }
	const nail = (y % 16 === 3 || y % 16 === 12) && (x % 8 === 2 || x % 8 === 6);
	if (nail) { return [40, 40, 44]; }
	return shade([150, 104, 62], 0.85 + hash(x >> 3, y >> 2, 41) * 0.2);
};

/** Water, frame `f` of three: ripples that drift. */
const water = (f: number): TileFn => (x, y) => {
	const w = Math.sin((x + f * 4) * 0.45 + Math.sin(y * 0.35) * 2) + Math.sin((y - f * 3) * 0.6);
	const crest = w > 1.45;
	return crest ? [170, 220, 240] : shade([46, 104, 168], 0.85 + w * 0.08);
};

/** Flowers over meadow grass. */
const flowers: TileFn = (x, y) => {
	const cell = hash(x >> 2, y >> 2, 51);
	if (cell > 0.8 && x % 4 === 1 && y % 4 === 1) { return cell > 0.9 ? [250, 230, 120] : [240, 150, 190]; }
	return grass([92, 150, 70], 52)(x, y);
};

/** Square flag stones of the tower floor. */
const flags: TileFn = (x, y) => {
	if (x % 16 === 0 || y % 16 === 0) { return [60, 60, 66]; }
	return shade([128, 124, 132], 0.85 + hash(x >> 4, y >> 4, 61) * 0.2 + hash(x, y, 62) * 0.06);
};

/** The tiles in tileset order (tile number = index + 1). */
const TILES: TileFn[] = [
	grass([84, 150, 64], 1), grass([66, 122, 56], 2), flowers, dirt, road, rock, brick, planks,
	water(0), water(1), water(2), flags
];

/**
 * Paints the tileset `TEX.TILES`. Every tile is painted at 32 x 32 and doubled, so the
 * pixels stay chunky at the view distance of the game.
 *
 * @param scene - Any scene of the game.
 */
function createTiles(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.TILES, COLUMNS * TILE_PX, Math.ceil(TILES.length / COLUMNS) * TILE_PX)!;
	const ctx = tex.getContext();
	TILES.forEach((fn, i) => {
		const ox = (i % COLUMNS) * TILE_PX, oy = Math.floor(i / COLUMNS) * TILE_PX;
		for (let y = 0; y < 32; y++) {
			for (let x = 0; x < 32; x++) {
				const [r, g, b] = fn(x, y);
				ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
				ctx.fillRect(ox + x * 2, oy + y * 2, 2, 2);
			}
		}
	});
	tex.refresh();
}

/** Size of a frame of the unit sheet, in pixels. */
export const UNIT_W = 32, UNIT_H = 40;
/**
 * Frames per unit kind, in this order: front (2 idle frames), back (2 idle frames),
 * strike, hurt.
 */
export const UNIT_FRAMES = { FRONT: 0, BACK: 2, STRIKE: 4, HURT: 5 } as const;
/** Number of frames per row of the unit sheet. */
const FRAMES_PER_KIND = 6;

/** Weapons a unit can carry. */
type Weapon = 'sword' | 'bow' | 'staff' | 'dagger' | 'club';

/** The looks of a unit. */
interface Look {
	skin: string;
	hair: string;
	top: string;
	legs: string;
	trim: string;
	weapon: Weapon;
	/** Color of the orb or blade of the weapon. */
	tip: string;
	/** Headgear: none, a helmet, a hood or a pointy hat, in this color. */
	helmet?: string;
	hood?: string;
	hat?: string;
	/** A long robe instead of trousers. */
	robe?: boolean;
	/** A shield on the left arm. */
	shield?: string;
	/** Bigger, broader body (the ogre). */
	big?: boolean;
	/** Pointy ears (goblins). */
	ears?: boolean;
	/** Color of the eyes. */
	eyes?: string;
}

/** Color of shoes and other dark details. */
const DARK = '#241e2c';

/** All unit kinds by id; the row of each in the sheet is its index here. */
export const LOOKS: Record<string, Look> = {
	knight: { skin: '#f2c9a0', hair: '#d8a040', top: '#a8b4c8', legs: '#46506a', trim: '#3a64c8', weapon: 'sword', tip: '#e8f0ff', helmet: '#c8d0e0', shield: '#3a64c8' },
	archer: { skin: '#e8b890', hair: '#6a3a20', top: '#4e8a46', legs: '#5a4630', trim: '#c8a050', weapon: 'bow', tip: '#c89a5a', hood: '#3e7038' },
	mage: { skin: '#f6dcc6', hair: '#e9e6ff', top: '#7048b8', legs: '#3a2a60', trim: '#ffc850', weapon: 'staff', tip: '#ff8a3a', hat: '#5a38a0', robe: true },
	cleric: { skin: '#f2c9a0', hair: '#f0d070', top: '#eeeae0', legs: '#8a8678', trim: '#5ab0e0', weapon: 'staff', tip: '#9af0ff', robe: true },
	goblin: { skin: '#7ab84a', hair: '#3a2a1a', top: '#8a5a34', legs: '#4a3626', trim: '#c83a3a', weapon: 'dagger', tip: '#d8d8e0', ears: true, eyes: '#ffe040' },
	gobarcher: { skin: '#6aa848', hair: '#2a2018', top: '#4a4030', legs: '#2e2a22', trim: '#c83a3a', weapon: 'bow', tip: '#8a6a40', ears: true, hood: '#5a3a28', eyes: '#ffe040' },
	hexer: { skin: '#8ab868', hair: '#1a1424', top: '#3a2448', legs: '#22162c', trim: '#e04a6a', weapon: 'staff', tip: '#ff3a6a', hood: '#2a1a38', robe: true, ears: true, eyes: '#ff4a6a' },
	ogre: { skin: '#8a9a6a', hair: '#3a3020', top: '#6a4a30', legs: '#4a3a2a', trim: '#2a2018', weapon: 'club', tip: '#7a5a3a', big: true, eyes: '#ffb040' }
};
/** Unit kind ids in sheet row order. */
export const KINDS = Object.keys(LOOKS);

/**
 * Paints a weapon held at hand position (hx, hy).
 *
 * @param p - The pen.
 * @param look - The unit; gives the weapon and its colors.
 * @param hx - Hand x.
 * @param hy - Hand y.
 * @param raised - True for the strike frame: the weapon is lifted high.
 */
function paintWeapon(p: Pen, look: Look, hx: number, hy: number, raised: boolean): void {
	const wood = '#6a4428';
	switch (look.weapon) {
		case 'sword':
			if (raised) { p.r(hx, hy - 16, 3, 14, look.tip).r(hx - 2, hy - 3, 7, 2, '#c8a040'); }
			else { p.r(hx, hy - 1, 3, 13, look.tip).r(hx - 2, hy - 2, 7, 2, '#c8a040'); }
			break;
		case 'dagger':
			p.r(hx, raised ? hy - 8 : hy, 2, 6, look.tip);
			break;
		case 'club':
			if (raised) { p.r(hx, hy - 14, 4, 14, wood).e(hx + 2, hy - 16, 4, 4, look.tip); }
			else { p.r(hx, hy - 2, 4, 12, wood).e(hx + 2, hy + 11, 4, 4, look.tip); }
			break;
		case 'staff':
			p.r(hx + 1, hy - 16, 2, 26, wood).e(hx + 2, hy - 17, 3, 3, look.tip);
			if (raised) { p.e(hx + 2, hy - 17, 5, 5, look.tip).e(hx + 2, hy - 17, 2, 2, '#ffffff'); }
			break;
		case 'bow':
			p.r(hx + 2, hy - 10, 2, 3, look.tip).r(hx + 3, hy - 7, 2, 12, look.tip).r(hx + 2, hy + 5, 2, 3, look.tip);
			p.r(hx + 1, hy - 8, 1, 15, '#e8e0c8');
			if (raised) { p.r(hx - 6, hy - 1, 9, 1, '#e8e0c8').r(hx - 7, hy - 2, 2, 3, '#a0a0a8'); }
			break;
	}
}

/**
 * Paints one frame of a unit: a big head on a small body.
 *
 * @param p - The pen, with its origin at the top left of the 32 x 40 frame.
 * @param look - Colors and features.
 * @param frame - Frame index, see `UNIT_FRAMES`.
 */
function paintUnit(p: Pen, look: Look, frame: number): void {
	const back = frame === UNIT_FRAMES.BACK || frame === UNIT_FRAMES.BACK + 1;
	const strike = frame === UNIT_FRAMES.STRIKE, hurt = frame === UNIT_FRAMES.HURT;
	const bob = frame % 2 === 1 && frame < 4 ? 1 : 0; // Breathing: the body sinks a pixel
	const w = look.big ? 4 : 0; // Extra half width of the ogre
	const body = 22 + bob - (look.big ? 3 : 0), head = 8 + bob + (hurt ? 2 : 0) - (look.big ? 1 : 0);
	const cx = 16;

	// Legs and feet
	if (look.robe) { p.r(cx - 7, body + 6, 14, 33 - body - 6, look.top).r(cx - 7, 36, 14, 2, look.trim); }
	else { p.r(cx - 5 - w, body + 8, 4 + w / 2, 29 - body, look.legs).r(cx + 1, body + 8, 4 + w / 2, 29 - body, look.legs); }
	p.r(cx - 6 - w, 37, 5 + w / 2, 2, DARK).r(cx + 1, 37, 5 + w / 2, 2, DARK);

	// Body with belt
	p.r(cx - 7 - w, body, 14 + w * 2, 10, look.top).r(cx - 7 - w, body + 7, 14 + w * 2, 2, look.trim);
	if (look.helmet && !back) { p.r(cx - 3, body + 1, 6, 5, look.trim); } // Tabard

	// Arms. The weapon hand is on the right of the front view, on the left from behind.
	const armY = body + 1;
	const weaponX = back ? cx - 11 - w : cx + 8 + w;
	const otherX = back ? cx + 8 + w : cx - 11 - w;
	p.r(otherX, armY, 3, 8, look.top).r(otherX, armY + 7, 3, 2, look.skin);
	if (look.shield && !back) { p.e(otherX + 1, armY + 6, 5, 6, look.shield).e(otherX + 1, armY + 6, 2, 3, '#ffd860'); }
	if (strike) {
		p.r(weaponX, armY - 4, 3, 7, look.top).r(weaponX, armY - 5, 3, 2, look.skin);
		paintWeapon(p, look, weaponX, armY - 4, true);
	}
	else {
		p.r(weaponX, armY, 3, 8, look.top).r(weaponX, armY + 7, 3, 2, look.skin);
		if (!back || look.weapon !== 'bow') { paintWeapon(p, look, weaponX, armY + 7, false); }
	}
	if (look.shield && back) { p.e(cx, body + 4, 6, 6, look.shield).e(cx, body + 4, 2, 2, '#ffd860'); }
	if (back && look.weapon === 'bow') { p.r(cx - 3, body - 1, 3, 11, '#7a4a2a').r(cx - 3, body - 3, 1, 3, '#e8e0c8').r(cx - 1, body - 3, 1, 3, '#e8e0c8'); }

	// Head
	const hw = look.big ? 16 : 14, hx = cx - hw / 2;
	p.r(hx, head, hw, 12, look.skin);
	if (look.ears) { p.r(hx - 3, head + 4, 3, 3, look.skin).r(hx + hw, head + 4, 3, 3, look.skin); }
	if (back) {
		p.r(hx - 1, head - 1, hw + 2, 11, look.hair);
	}
	else {
		p.r(hx, head - 1, hw, 4, look.hair).r(hx - 1, head + 1, 2, 6, look.hair).r(hx + hw - 1, head + 1, 2, 6, look.hair);
		const eye = look.eyes ?? DARK;
		if (hurt) { p.r(cx - 4, head + 6, 3, 1, DARK).r(cx + 2, head + 6, 3, 1, DARK); }
		else { p.r(cx - 4, head + 5, 2, 3, eye).r(cx + 3, head + 5, 2, 3, eye); }
		if (look.big) { p.r(cx - 4, head + 10, 2, 2, '#f0f0e0').r(cx + 3, head + 10, 2, 2, '#f0f0e0'); } // Tusks
	}

	// Headgear
	if (look.helmet) {
		p.r(hx - 1, head - 3, hw + 2, 6, look.helmet).r(cx - 1, head - 6, 2, 4, look.trim);
		if (!back) { p.r(hx - 1, head + 3, 2, 6, look.helmet).r(hx + hw - 1, head + 3, 2, 6, look.helmet); }
		else { p.r(hx - 1, head + 3, hw + 2, 7, look.helmet); }
	}
	if (look.hood) {
		p.r(hx - 2, head - 3, hw + 4, 5, look.hood).r(hx - 2, head + 1, 3, 10, look.hood).r(hx + hw - 1, head + 1, 3, 10, look.hood);
		if (back) { p.r(hx - 2, head, hw + 4, 12, look.hood); }
	}
	if (look.hat) {
		p.r(hx - 4, head - 1, hw + 8, 3, look.hat).r(hx + 2, head - 5, hw - 4, 4, look.hat).r(hx + 4, head - 9, hw - 8, 4, look.hat)
			.r(cx + 1, head - 12, 3, 4, look.hat).r(hx + 2, head - 2, hw - 4, 1, look.trim);
	}
}

/**
 * Paints the unit sheet `TEX.UNITS`: one row per kind (`KINDS`), `FRAMES_PER_KIND`
 * frames of `UNIT_W` x `UNIT_H` each.
 *
 * @param scene - Any scene of the game.
 */
function createUnits(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.UNITS, FRAMES_PER_KIND * UNIT_W, KINDS.length * UNIT_H)!;
	const ctx = tex.getContext();
	KINDS.forEach((kind, row) => {
		for (let f = 0; f < FRAMES_PER_KIND; f++) {
			paintUnit(new Pen(ctx, f * UNIT_W, row * UNIT_H), LOOKS[kind], f);
		}
	});
	outline(ctx, [20, 16, 28]);
	// Named frames for the portraits of the turn order: the head of the front view
	KINDS.forEach((kind, row) => tex.add(`face-${kind}`, 0, 4, row * UNIT_H, 24, 22));
	tex.refresh();
}

/**
 * Index of the first frame of a kind in the unit sheet (for an `AnimationSheet` of
 * `UNIT_W` x `UNIT_H` frames).
 *
 * @param kind - The kind id.
 *
 * @returns The frame index.
 */
export function kindFrame(kind: string): number {
	return KINDS.indexOf(kind) * FRAMES_PER_KIND;
}

/**
 * Paints the tile marker `TEX.PANEL`: a grey square with a white rim. Tiles are marked
 * by flat quads with this texture, tinted per use and made translucent with the quad's
 * alpha. The texture itself is opaque: the renderer discards texels whose alpha is
 * below `renderer.alphaTest` (0.8), so a translucent fill would vanish.
 *
 * @param scene - Any scene of the game.
 */
function createPanel(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.PANEL, 64, 64)!;
	const ctx = tex.getContext();
	const glow = ctx.createRadialGradient(32, 32, 4, 32, 32, 40);
	glow.addColorStop(0, '#6a6a6a');
	glow.addColorStop(1, '#b4b4b4');
	ctx.fillStyle = glow;
	ctx.fillRect(3, 3, 58, 58);
	ctx.strokeStyle = '#ffffff';
	ctx.lineWidth = 4;
	ctx.strokeRect(5, 5, 54, 54);
	tex.refresh();
}

/**
 * Paints the turn pointer `TEX.POINTER`: a golden gem over a downward arrow, 16 x 24.
 *
 * @param scene - Any scene of the game.
 */
function createPointer(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.POINTER, 16, 24)!;
	const p = new Pen(tex.getContext());
	p.e(8, 6, 5, 6, '#ffd040').e(7, 5, 2, 3, '#fff8c0').r(6, 13, 4, 4, '#ffb020').r(4, 16, 8, 2, '#ffb020')
		.r(5, 18, 6, 2, '#ffb020').r(6, 20, 4, 2, '#ffb020').r(7, 22, 2, 2, '#ffb020');
	outline(tex.getContext(), [60, 30, 10]);
	tex.refresh();
}

/**
 * Paints the effects sheet `TEX.FX`, frames of 16 x 16: 0 arrow, 1-2 fireball,
 * 3 sparkle, 4 dark bolt.
 *
 * @param scene - Any scene of the game.
 */
function createFx(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.FX, 5 * 16, 16)!;
	const ctx = tex.getContext();
	new Pen(ctx, 0, 0).r(2, 7, 11, 2, '#c8a070').r(12, 6, 3, 4, '#e0e0e8').r(1, 5, 3, 2, '#f0f0f0').r(1, 9, 3, 2, '#f0f0f0');
	new Pen(ctx, 16, 0).e(8, 8, 6, 6, '#ff6020').e(8, 8, 4, 4, '#ffb040').e(7, 7, 2, 2, '#fff0a0');
	new Pen(ctx, 32, 0).e(8, 8, 7, 5, '#ff4010').e(8, 8, 4, 4, '#ffc050').e(8, 7, 2, 2, '#ffffff');
	new Pen(ctx, 48, 0).r(7, 1, 2, 14, '#b0ffff').r(1, 7, 14, 2, '#b0ffff').r(6, 6, 4, 4, '#ffffff');
	new Pen(ctx, 64, 0).e(8, 8, 6, 6, '#8a2ad0').e(8, 8, 3, 3, '#ff4a8a').e(8, 8, 1, 1, '#ffffff');
	tex.refresh();
}

/**
 * Paints the blob shadow `TEX.SHADOW`: a black disc with a pixel edge. It is opaque
 * (see `createPanel()` on the alpha test); the quad's alpha makes it translucent. Seen
 * from the tilted camera the disc on the ground looks like an ellipse.
 *
 * @param scene - Any scene of the game.
 */
function createShadow(scene: Phaser.Scene): void {
	const tex = scene.textures.createCanvas(TEX.SHADOW, 32, 32)!;
	new Pen(tex.getContext()).e(16, 16, 15, 15, '#000000');
	tex.refresh();
}

/**
 * Creates all textures of the game, unless they exist already (textures outlive a
 * scene restart).
 *
 * @param scene - Any scene of the game.
 */
export function createTacticsTextures(scene: Phaser.Scene): void {
	if (scene.textures.exists(TEX.TILES)) { return; }
	createTiles(scene);
	createUnits(scene);
	createPanel(scene);
	createPointer(scene);
	createFx(scene);
	createShadow(scene);
}
