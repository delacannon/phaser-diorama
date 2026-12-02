import type * as Phaser from 'phaser';
import { Pen, outline } from './assets';

/**
 * The character and monster sprites of "Wisp Tale". Each sheet is painted into a canvas
 * texture; its frames are then added to the texture by name (`texture.add()`), and the
 * walk cycles are created in Phaser's Animation Manager (`scene.anims.create()`). The
 * entities in actors.ts play those animations through `entity.addAnimFromPhaser()`.
 */

/** Size of a frame of the character sheet `jrpg-chars`, in pixels. */
const CHAR_W = 24, CHAR_H = 32;
/** The directions a character is painted in. `side` looks right; left is `entity.flipX`. */
export const DIRECTIONS = ['down', 'up', 'side'] as const;
/** Color of eyes, shoes and other dark details. */
const DARK = '#2a2233';

/** The looks of a person: colors plus a few optional features. */
interface Look {
	/** Skin color. */
	skin: string;
	/** Hair color. */
	hair: string;
	/** Color of the tunic or robe. */
	top: string;
	/** Color of the trousers. */
	legs: string;
	/** Color of the belt. */
	trim: string;
	/** Color of a hat; none if omitted. */
	hat?: string;
	/** True for hair down to the shoulders. */
	long?: boolean;
	/** Color of a beard; none if omitted. */
	beard?: string;
	/** True for a robe down to the feet. */
	robe?: boolean;
}

/** Everybody who walks or stands around, by sprite id: the three heroes and the villagers. */
const PEOPLE: Record<string, Look> = {
	nira: { skin: '#f2c9a0', hair: '#e2772e', top: '#3f6fc4', legs: '#39405e', trim: '#ffd35a' },
	tobb: { skin: '#d9a877', hair: '#5a3a22', top: '#5c9a54', legs: '#6a4a30', trim: '#3a2a1c', hat: '#8a5a30', beard: '#5a3a22' },
	sel: { skin: '#f6dcc6', hair: '#e9e6ff', top: '#8a5ac8', legs: '#4a3470', trim: '#7fe0ff', long: true, robe: true },
	elder: { skin: '#e8c4a0', hair: '#f0f0f0', top: '#a03c3c', legs: '#502020', trim: '#f0c850', beard: '#f0f0f0', robe: true, hat: '#702828' },
	shop: { skin: '#f2c9a0', hair: '#b83a3a', top: '#f0e6d0', legs: '#70504a', trim: '#4a9a8a', long: true },
	inn: { skin: '#e0b088', hair: '#3a3a44', top: '#c88a3a', legs: '#4a4a5a', trim: '#f4f4f4', beard: '#3a3a44' },
	kid: { skin: '#f6d2aa', hair: '#f0d060', top: '#e86a8a', legs: '#5a6aa0', trim: '#ffffff' },
	fisher: { skin: '#d0a070', hair: '#7a7a7a', top: '#4a8aa0', legs: '#3a5060', trim: '#2a3a44', hat: '#e0c070' }
};

/**
 * Paints one frame of a person: a big head on a small body, in the style of the genre.
 *
 * @param p - The pen, with its origin at the top left of the 24 x 32 frame.
 * @param look - Colors and features.
 * @param dir - Which way the person looks.
 * @param step - 0 standing, 1 and 2 the two strides of the walk cycle.
 */
function paintPerson(p: Pen, look: Look, dir: typeof DIRECTIONS[number], step: number): void {
	const bob = step ? -1 : 0; // The body rises a pixel in the stride frames
	const body = 17 + bob, head = 6 + bob;

	if (dir === 'side') {
		const stride = step === 1 ? 3 : step === 2 ? -2 : 0;
		p.r(10 - stride, 26, 3, 5, look.legs).r(10 - stride, 30, 4, 1, DARK);
		p.r(11 + stride, 26, 3, 5, look.legs).r(11 + stride, 30, 4, 1, DARK);
	}
	else {
		// The lifted leg is drawn shorter
		const left = step === 1 ? 3 : 5, right = step === 2 ? 3 : 5;
		p.r(8, 26, 3, left, look.legs).r(8, 25 + left, 3, 1, DARK).r(13, 26, 3, right, look.legs).r(13, 25 + right, 3, 1, DARK);
	}

	if (look.robe) { p.r(6, body + 5, 12, 25 - body, look.top); }
	p.r(7, body, 10, 9, look.top).r(7, body + 6, 10, 2, look.trim);
	if (dir === 'side') {
		const swing = step === 1 ? -2 : step === 2 ? 2 : 0;
		p.r(10 + swing, body + 1, 3, 6, look.top).r(10 + swing, body + 6, 3, 2, look.skin);
	}
	else {
		const l = step === 1 ? -1 : 0, r = step === 2 ? -1 : 0;
		p.r(5, body + 1 + l, 2, 6, look.top).r(5, body + 6 + l, 2, 2, look.skin);
		p.r(17, body + 1 + r, 2, 6, look.top).r(17, body + 6 + r, 2, 2, look.skin);
	}

	p.r(6, head, 12, 11, look.skin);
	const fall = look.long ? 13 : 6; // How far the hair hangs down at the sides
	if (dir === 'down') {
		p.r(6, head - 1, 12, 4, look.hair).r(5, head + 1, 2, fall, look.hair).r(17, head + 1, 2, fall, look.hair);
		p.r(9, head + 5, 2, 3, DARK).r(13, head + 5, 2, 3, DARK);
		if (look.beard) { p.r(8, head + 9, 8, 4, look.beard); }
	}
	else if (dir === 'up') {
		p.r(5, head - 1, 14, look.long ? 15 : 10, look.hair);
	}
	else {
		p.r(6, head - 1, 12, 4, look.hair).r(5, head + 1, 6, fall + 1, look.hair).r(14, head + 5, 2, 3, DARK);
		if (look.beard) { p.r(12, head + 9, 6, 4, look.beard); }
	}
	if (look.hat) { p.r(4, head - 1, 16, 2, look.hat).r(7, head - 4, 10, 3, look.hat); }
}

/** Size of a frame of the monster sheet `jrpg-monsters`, in pixels. */
const MON = 32;
/** Size of a frame of the boss sheet `jrpg-boss`, in pixels. */
const BOSS = 64;

/**
 * The monsters by id (the keys of `MONSTERS` in data.ts). Each painter draws frame `f`
 * (0 or 1) of the idle animation into a 32 x 32 frame; the monsters look to the right,
 * towards the party.
 */
const MONSTER_ART: Record<string, (p: Pen, f: number) => void> = {
	mossling: (p, f) => p.r(9, 29, 5, 2, '#356b36').r(19, 29, 5, 2, '#356b36').e(16, 22 - f, 11, 8 + f, '#4f9a4a')
		.e(12, 19 - f, 5, 3, '#77c46a').r(17, 20 - f, 2, 3, DARK).r(22, 20 - f, 2, 3, DARK).r(15, 8 - f, 2, 7, '#2f6a34')
		.e(19, 8 - f, 4, 2, '#8fdc6a'),
	gnat: (p, f) => p.e(13, f ? 10 : 13, f ? 3 : 6, f ? 5 : 2, '#bcd0f0').e(16, 19, 7, 5, '#7a52b0').e(9, 21, 4, 3, '#ffb84a')
		.r(19, 17, 3, 3, '#ffffff').r(20, 18, 2, 2, DARK).r(22, 22, 5, 1, '#e8e8f0'),
	puff: (p, f) => p.r(12, 21, 8, 9, '#e6dcc8').r(15, 24, 2, 2, DARK).r(19, 24, 2, 2, DARK).e(16, 15 - f, 12 + f, 8, '#b07ad0')
		.e(11, 12 - f, 2, 2, '#f2d8ff').e(20, 14 - f, 3, 2, '#f2d8ff').e(16, 9 - f, 2, 1, '#f2d8ff'),
	toad: (p, f) => p.r(4, 27, 8, 3, '#2c6c6c').r(19, 28, 9, 2, '#2c6c6c').e(15, 22, 12, 7, '#3a8a8a').e(20, 15, 8, 6, '#46a0a0')
		.e(22, 23, 5 + f * 2, 4 + f * 2, '#f0c850').e(21, 22, 2, 2, '#fff0b0').e(23, 11, 3, 3, '#f4f4d0').r(23, 10, 2, 3, DARK),
	drummer: (p, f) => p.r(9, 13, 13, 17, '#7a5236').r(9, 13, 3, 17, '#5e3e28').e(15, 13, 7, 3, '#a8784e').r(6, 16, 3, 2, '#c8e070')
		.r(22, 13, 3, 2, '#c8e070').r(6, 23, 3, 2, '#c8e070').r(14, 17, 2, 3, '#ffe070').r(19, 17, 2, 3, '#ffe070')
		.e(25, 25, 6, 5, '#d8c8a8').e(25, 25, 4, 3, '#f4ecd8').r(23, 13 + f * 5, 2, 7, '#3a2618'),
	shade: (p, f) => p.r(8, 25 + f, 3, 5, '#2a2238').r(21, 26 - f, 3, 5, '#2a2238').r(14, 27, 3, 4 + f, '#2a2238')
		.e(16, 20, 9, 9, '#2a2238').e(16, 11 - f, 6, 7, '#3a2e50').e(16, 21, 4, 4, '#ff7a30').e(16, 21, 2, 2, '#ffe0a0')
		.r(15, 10 - f, 2, 2, '#ffb040').r(19, 10 - f, 2, 2, '#ffb040')
};

/**
 * Paints one frame of the boss, "The Hush": a hooded shadow behind a crescent mask. In
 * its second phase the cloak opens over a hollow, glowing heart and three red eyes.
 *
 * @param p - The pen, with its origin at the top left of the 64 x 64 frame.
 * @param f - Frame of the idle animation, 0 or 1.
 * @param open - True for the second phase.
 */
function paintBoss(p: Pen, f: number, open: boolean): void {
	const sway = f * 2;
	p.r(12, 54 + sway, 7, 8, '#1c1a30').r(28, 57 - sway, 7, 6, '#1c1a30').r(44, 54 + sway, 7, 8, '#1c1a30');
	p.e(32, 40, open ? 25 : 20, 21, '#1c1a30').e(32, 18, 14, 14, '#26233f');
	p.r(open ? 54 : 50, 34 + f, 9, 3, '#b8b0d8').r(open ? 1 : 5, 37 - f, 9, 3, '#b8b0d8');
	if (open) {
		p.e(32, 41, 10, 12, '#07060e').e(32, 41, 6, 7, '#9a5af0').e(32, 41 - f, 2, 3, '#ffffff');
		p.r(26, 15, 4, 3, '#ff5a7a').r(35, 15, 4, 3, '#ff5a7a').r(31, 21, 3, 3, '#ff5a7a');
	}
	else {
		// The mask: a pale disc with a bite taken out of it
		p.e(34, 19, 8, 9, '#e8e4f8').e(38, 18, 7, 8, '#26233f').r(29, 17, 3, 2, DARK);
	}
}

/**
 * Creates the sprite textures and their Phaser animations, unless they exist already:
 *  - `jrpg-chars`: per person three directions x three frames, named `<id>-<dir>-<n>`;
 *    animations `jrpg-<id>-<dir>` (walk cycle) and `jrpg-<id>-<dir>-idle`
 *  - `jrpg-monsters`: two frames per monster, animation `jrpg-mon-<id>`
 *  - `jrpg-boss`: two frames per phase, animations `jrpg-mon-hush` and `jrpg-mon-hush2`
 *
 * @param scene - The scene; used for its Texture and Animation Managers.
 */
export function createSprites(scene: Phaser.Scene): void {
	if (scene.textures.exists('jrpg-chars')) { return; }
	const ink: [number, number, number] = [24, 22, 36];
	const ids = Object.keys(PEOPLE);

	const chars = scene.textures.createCanvas('jrpg-chars', 9 * CHAR_W, ids.length * CHAR_H)!;
	ids.forEach((id, row) => DIRECTIONS.forEach((dir, d) => {
		for (let step = 0; step < 3; step++) {
			paintPerson(new Pen(chars.getContext(), (d * 3 + step) * CHAR_W, row * CHAR_H), PEOPLE[id], dir, step);
		}
	}));
	outline(chars.getContext(), ink);
	ids.forEach((id, row) => DIRECTIONS.forEach((dir, d) => {
		const frame = (n: number): Phaser.Types.Animations.AnimationFrame => ({ key: 'jrpg-chars', frame: `${id}-${dir}-${n}` });
		// Each frame becomes a named frame of the canvas texture, like the frames of an atlas
		for (let n = 0; n < 3; n++) { chars.add(`${id}-${dir}-${n}`, 0, (d * 3 + n) * CHAR_W, row * CHAR_H, CHAR_W, CHAR_H); }
		// The walk cycle: stand, left stride, stand, right stride
		scene.anims.create({ key: `jrpg-${id}-${dir}`, frames: [0, 1, 0, 2].map(frame), frameRate: 9, repeat: -1 });
		scene.anims.create({ key: `jrpg-${id}-${dir}-idle`, frames: [frame(0)], frameRate: 1, repeat: -1 });
	}));
	chars.refresh();

	const kinds = Object.keys(MONSTER_ART);
	const monsters = scene.textures.createCanvas('jrpg-monsters', kinds.length * 2 * MON, MON)!;
	kinds.forEach((id, i) => [0, 1].forEach(f => MONSTER_ART[id](new Pen(monsters.getContext(), (i * 2 + f) * MON, 0), f)));
	outline(monsters.getContext(), ink);
	kinds.forEach((id, i) => {
		[0, 1].forEach(f => monsters.add(`${id}-${f}`, 0, (i * 2 + f) * MON, 0, MON, MON));
		scene.anims.create({
			key: `jrpg-mon-${id}`, frames: [0, 1].map(f => ({ key: 'jrpg-monsters', frame: `${id}-${f}` })), frameRate: 3, repeat: -1
		});
	});
	monsters.refresh();

	const boss = scene.textures.createCanvas('jrpg-boss', 4 * BOSS, BOSS)!;
	for (let i = 0; i < 4; i++) { paintBoss(new Pen(boss.getContext(), i * BOSS, 0), i % 2, i > 1); }
	outline(boss.getContext(), [120, 100, 180]);
	for (let i = 0; i < 4; i++) { boss.add(`hush-${i}`, 0, i * BOSS, 0, BOSS, BOSS); }
	[['jrpg-mon-hush', 0], ['jrpg-mon-hush2', 2]].forEach(([key, first]) => scene.anims.create({
		key: key as string, frames: [0, 1].map(f => ({ key: 'jrpg-boss', frame: `hush-${(first as number) + f}` })), frameRate: 3, repeat: -1
	}));
	boss.refresh();
}
