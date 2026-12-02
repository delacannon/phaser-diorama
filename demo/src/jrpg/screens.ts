import { TILESIZE } from '../level';
import { Actor } from './actors';
import { loadGame, newGame } from './data';
import type { JrpgScene } from './JrpgScene';
import { INK, ListMenu } from './ui';

/**
 * The three screens around the game of "Wisp Tale": title, game over and ending. Each
 * is an async function that the scene starts; they use the loaded village as backdrop.
 */

/** The fountain on the plaza of the village, as a map position in pixels. */
const PLAZA = { x: 8.5 * TILESIZE, y: 10.5 * TILESIZE };

/**
 * Shows the title over a slow pan across the village and starts a new game or continues
 * the saved one ("Continue" is greyed out without a save).
 *
 * @param s - The scene; it has to have the village loaded and `mode` set to `title`.
 */
export async function titleScreen(s: JrpgScene): Promise<void> {
	const ui = s.ui;
	// A higher, flatter camera than in the game, drifting sideways; loadMap() ends the tween
	s.follow = false;
	Object.assign(s.cam, { x: PLAZA.x - 110, y: PLAZA.y, z: 0, pitch: 0.6, dist: 620 });
	s.tweens.add({ targets: s.cam, x: PLAZA.x + 110, duration: 12000, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

	const texts = [
		ui.label(null, 480, 128, 'Wisp Tale', 76, INK.gold).setOrigin(0.5).setFontStyle('bold italic').setStroke('#0a0f20', 10),
		ui.label(null, 480, 192, 'A lamplighter, a long dusk and the dark that drinks the light', 19).setOrigin(0.5),
		ui.label(null, 480, 508, 'ARROWS / WASD  move        Z / ENTER / SPACE  confirm, talk        X / ESC  cancel, menu        R  restart', 14)
			.setOrigin(0.5)
	];
	const save = loadGame();
	const menu = new ListMenu(ui, { x: 385, y: 290, w: 190, items: [{ label: 'New Game' }, { label: 'Continue', disabled: !save }] });
	if (save) { menu.index = 1; }
	const pick = await menu.pick(false);
	for (const text of texts) { text.destroy(); }
	menu.destroy();

	s.state = pick === 1 && save ? save : newGame();
	s.mode = 'dialog'; // No longer the title: loadMap() shows the hero
	await s.fade(() => s.loadMap(s.state.map, s.state.x, s.state.y, s.state.facing));
	s.mode = 'explore';
	if (pick === 0) {
		await s.script(() => ui.say('', [
			'For three days the dusk has not lifted over Emberlee.',
			'Nira, the village lamplighter, finds the Glowwell on the plaza dark and cold. Elder Odrun, up on the terrace, will know more.'
		]));
	}
}

/**
 * Shows the game over screen after a lost battle: continue from the last save or go
 * back to the title (which restarts the scene; R does the same).
 *
 * @param s - The scene.
 *
 * @returns A promise that resolves once a saved game is loaded. It never resolves when
 * the scene is restarted instead.
 */
export async function gameOverScreen(s: JrpgScene): Promise<void> {
	const ui = s.ui;
	s.mode = 'gameover';
	const veil = s.add.rectangle(480, 270, 960, 540, 0x05060f, 0.62).setDepth(95);
	const texts = [
		ui.label(null, 480, 170, 'The light fades...', 46, '#ff9a8a').setOrigin(0.5).setFontStyle('italic'),
		ui.label(null, 480, 480, 'R  back to the title', 15).setOrigin(0.5)
	];
	const save = loadGame();
	const menu = new ListMenu(ui, {
		x: 320, y: 270, w: 320, items: [{ label: 'Continue from the last save', disabled: !save }, { label: 'Back to the title' }]
	});
	if (!save) { menu.index = 1; }
	const pick = await menu.pick(false);
	menu.destroy();
	if (pick === 0 && save) {
		s.state = save;
		await s.fade(() => {
			veil.destroy();
			for (const text of texts) { text.destroy(); }
			s.loadMap(save.map, save.x, save.y, save.facing);
		});
		s.mode = 'explore';
		return;
	}
	s.scene.restart();
	await new Promise(() => { /* The scene restarts: whatever waited for this battle never goes on */ });
}

/**
 * The ending: the village is loaded again with the last story flag set (the fountain
 * glows and gets its light), the world flashes, the camera rises over the plaza and
 * the closing words appear.
 *
 * @param s - The scene.
 */
export async function endingScreen(s: JrpgScene): Promise<void> {
	const ui = s.ui, state = s.state;
	s.mode = 'ending';
	await s.fade(() => {
		s.loadMap('village', 8, 11, 2);
		// The companions stand left and right of the hero
		state.party.slice(1).forEach((member, i) => s.diorama.world.spawnEntity(Actor, (6.5 + i * 3) * TILESIZE, 11.5 * TILESIZE, { who: member.id, facing: 2 }));
		s.follow = false;
		Object.assign(s.cam, { x: PLAZA.x, y: PLAZA.y, pitch: 0.95, dist: 360 });
	});
	s.diorama.world.flash(0x9fe8ff, 1.6, 1.3);
	['pickup', 'jump', 'pickup', 'jump'].forEach((name, i) => s.time.delayedCall(i * 170, () => s.sfx(name)));
	s.tweens.add({ targets: s.stage.hero, lift: 14, duration: 220, yoyo: true, repeat: -1, repeatDelay: 500, ease: 'Quad.easeOut' });
	await s.swingCamera({ x: PLAZA.x, y: PLAZA.y + 130, pitch: 0.62, dist: 600 }, 4200);

	const box = ui.window(170, 296, 620, 232);
	ui.label(box, 310, 24, 'The Glowwell burns again', 30, INK.gold).setOrigin(0.5, 0).setFontStyle('bold italic');
	ui.label(box, 310, 74, [
		'One by one the wisps drift home, and the long dusk lifts over Emberlee.',
		'Nira hangs up her lamp. Tonight, the village lights itself.'
	].join('\n'), 18).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(560).setLineSpacing(6);
	ui.label(box, 310, 158, `Level ${state.party[0].level}        Battles won ${state.wins}        Steps ${state.steps}        Gold ${state.gold}`, 16).setOrigin(0.5, 0);
	ui.label(box, 310, 192, 'Thank you for playing.     Press R to return to the title.', 16, INK.gold).setOrigin(0.5, 0);
}
