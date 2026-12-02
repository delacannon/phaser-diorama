import type * as Phaser from 'phaser';
import { heroFighter, syncParty, useItem } from './combat';
import { type GameState, HEROES, ITEMS, type Member, SHOP, SKILLS, addItem, knownSkills, memberStats, totalXp } from './data';
import type { JrpgScene } from './JrpgScene';
import { questHint } from './story';
import { INK, ListMenu, type MenuItem, type Ui } from './ui';

/**
 * The pause menu and the shop of "Wisp Tale", built from the windows of ui.ts. Like the
 * story they are plain async functions that return when the player leaves them.
 */

/** A window with one text in it, e.g. the description line below a menu. */
interface Note { root: Phaser.GameObjects.Container; text: Phaser.GameObjects.Text }

/**
 * Creates a window with a word wrapped text.
 *
 * @param ui - The UI.
 * @param x - Left edge, in view pixels.
 * @param y - Top edge, in view pixels.
 * @param w - Width, in pixels.
 * @param h - Height, in pixels.
 *
 * @returns The window and its text object.
 */
function note(ui: Ui, x: number, y: number, w: number, h: number): Note {
	const root = ui.window(x, y, w, h);
	return { root, text: ui.label(root, 20, 14, '', 17).setWordWrapWidth(w - 40).setLineSpacing(4) };
}

/**
 * Creates the party window of the pause menu: per member the name, level, HP and MP
 * bars, experience to the next level, stats and gear.
 *
 * @param ui - The UI.
 * @param state - The game state.
 *
 * @returns The window and a function that redraws it after something changed.
 */
function partyWindow(ui: Ui, state: GameState): { root: Phaser.GameObjects.Container; refresh: () => void } {
	const root = ui.window(360, 56, 560, 318);
	const bars = ui.scene.add.graphics();
	root.add(bars);
	// Per member: a block of text, and the HP and MP numbers that sit in front of the bars
	const rows = [0, 1, 2].map(i => ({
		text: ui.label(root, 22, 14 + i * 98, '', 16).setLineSpacing(5),
		hp: ui.label(root, 22, 38 + i * 98, '', 16), mp: ui.label(root, 280, 38 + i * 98, '', 16)
	}));
	const refresh = (): void => {
		bars.clear();
		rows.forEach((row, i) => {
			const member = state.party[i];
			if (!member) { return; }
			const stats = memberStats(member), y = 45 + i * 98;
			row.text.setText([
				`${HEROES[member.id].name}   Lv ${member.level}      next level in ${totalXp(member.level + 1) - member.xp} XP`,
				'',
				`ATK ${stats.atk}   DEF ${stats.def}   MAG ${stats.mag}   SPD ${stats.spd}`,
				`Weapon: ${member.weapon ? ITEMS[member.weapon].name : '-'}     Charm: ${member.charm ? ITEMS[member.charm].name : '-'}`
			].join('\n'));
			row.hp.setText(`HP ${member.hp}/${stats.hp}`);
			row.mp.setText(`MP ${member.mp}/${stats.mp}`);
			ui.bar(bars, 124, y, 130, member.hp / stats.hp, INK.hp);
			ui.bar(bars, 382, y, 130, member.mp / stats.mp, INK.mp);
		});
	};
	refresh();
	return { root, refresh };
}

/**
 * Lets the player pick a party member.
 *
 * @param ui - The UI.
 * @param state - The game state.
 * @param title - Heading of the list.
 *
 * @returns A promise of the member, or null if the list was cancelled.
 */
async function pickMember(ui: Ui, state: GameState, title: string): Promise<Member | null> {
	const pick = await ui.choose({
		x: 110, y: 190, w: 230, title,
		items: state.party.map(m => ({ label: HEROES[m.id].name, value: `${m.hp}/${memberStats(m).hp}` }))
	});
	return pick < 0 ? null : state.party[pick];
}

/**
 * The rows of the bag for a list menu.
 *
 * @param state - The game state.
 * @param usable - Tells which items can be picked; the others are greyed out.
 *
 * @returns The item ids and the matching rows.
 */
export function bagRows(state: GameState, usable: (id: string) => boolean): { ids: string[]; items: MenuItem[] } {
	const ids = Object.keys(state.items);
	return { ids, items: ids.map(id => ({ label: ITEMS[id].name, value: `x${state.items[id]}`, disabled: !usable(id) })) };
}

/** Tells whether an item is a consumable that is used on a party member. */
export const isConsumable = (id: string): boolean => ['heal', 'mp', 'cure', 'revive'].includes(ITEMS[id].kind);

/**
 * The item list of the pause menu: pick a consumable, then who gets it.
 *
 * @param s - The scene.
 * @param info - The description line.
 * @param refresh - Redraws the party window.
 */
async function itemsMenu(s: JrpgScene, info: Note, refresh: () => void): Promise<void> {
	const { ui, state } = s;
	let bag = bagRows(state, isConsumable);
	const menu = new ListMenu(ui, {
		x: 40, y: 56, w: 300, title: 'Items', rows: 8, items: bag.items,
		onMove: i => info.text.setText(bag.ids[i] ? ITEMS[bag.ids[i]].text : 'The bag is empty.')
	});
	for (;;) {
		const pick = await menu.pick();
		if (pick < 0) { break; }
		const id = bag.ids[pick];
		const member = await pickMember(ui, state, `Use ${ITEMS[id].name} on`);
		if (!member) { continue; }
		// The rules of battle apply here as well: borrow them through a fighter
		const fighter = heroFighter(member);
		if (useItem(ITEMS[id], fighter)) {
			syncParty([fighter]);
			addItem(state, id, -1);
			s.sfx('pickup');
			info.text.setText(`${HEROES[member.id].name} uses ${ITEMS[id].name}.`);
		}
		else {
			s.sfx('saw');
			info.text.setText('It would have no effect.');
		}
		refresh();
		bag = bagRows(state, isConsumable);
		menu.setItems(bag.items);
	}
	menu.destroy();
}

/**
 * The equipment menu: pick a member, a slot and a piece of gear from the bag. The old
 * piece goes back into the bag; the stats in the party window change at once.
 *
 * @param s - The scene.
 * @param info - The description line.
 * @param refresh - Redraws the party window.
 */
async function equipMenu(s: JrpgScene, info: Note, refresh: () => void): Promise<void> {
	const { ui, state } = s;
	for (;;) {
		const member = await pickMember(ui, state, 'Equip whom?');
		if (!member) { return; }
		const slots = ['weapon', 'charm'] as const;
		const slotRows = (): MenuItem[] => slots.map(slot => ({
			label: slot === 'weapon' ? 'Weapon' : 'Charm', value: member[slot] ? ITEMS[member[slot]!].name : '-'
		}));
		const slotMenu = new ListMenu(ui, { x: 40, y: 56, w: 300, title: HEROES[member.id].name, items: slotRows() });
		for (;;) {
			const pick = await slotMenu.pick();
			if (pick < 0) { break; }
			const slot = slots[pick];
			const ids = Object.keys(state.items).filter(id => ITEMS[id].kind === slot);
			const gear = await ui.choose({
				x: 60, y: 160, w: 290, title: 'Bag', rows: 5,
				items: [...ids.map(id => ({ label: ITEMS[id].name, value: `x${state.items[id]}` })), { label: '(take off)' }],
				onMove: i => info.text.setText(ids[i] ? ITEMS[ids[i]].text : 'Wear nothing in this slot.')
			});
			if (gear < 0) { continue; }
			if (member[slot]) { addItem(state, member[slot]!); }
			member[slot] = ids[gear] ?? null;
			if (ids[gear]) { addItem(state, ids[gear], -1); }
			// A smaller maximum must not leave more HP or MP than fits
			const stats = memberStats(member);
			member.hp = Math.min(member.hp, stats.hp);
			member.mp = Math.min(member.mp, stats.mp);
			s.sfx('pickup');
			refresh();
			slotMenu.setItems(slotRows());
		}
		slotMenu.destroy();
	}
}

/**
 * Opens the pause menu: the party status with bars, the bag, equipment, the skills of
 * the party and the quest and save hints. Returns when the player closes it.
 *
 * @param s - The scene.
 */
export async function pauseMenu(s: JrpgScene): Promise<void> {
	const { ui, state } = s;
	const party = partyWindow(ui, state);
	const info = note(ui, 40, 392, 880, 124);
	const gold = note(ui, 40, 232, 196, 52);
	gold.text.setText(`Gold  ${state.gold}`).setColor(INK.gold);
	const skills = (): string => state.party.map(m =>
		`${HEROES[m.id].name}: ${knownSkills(m).map(id => `${SKILLS[id].name} (${SKILLS[id].cost} MP)`).join(', ')}`).join('\n');
	const help = [
		() => 'Use tonics and other items on the party.',
		() => 'Change weapons and charms. Gear changes the stats shown above.',
		skills,
		() => `${questHint(state)}\n\nTo save, touch a glowing crystal: on the plaza of Emberlee and before the rune gate.`,
		() => 'Back to the game.'
	];
	const main = new ListMenu(ui, {
		x: 40, y: 56, w: 196, items: ['Items', 'Equip', 'Skills', 'Quest', 'Close'].map(label => ({ label })),
		onMove: i => info.text.setText(help[i]())
	});
	for (;;) {
		const pick = await main.pick();
		if (pick < 0 || pick === 4) { break; }
		if (pick === 0) { await itemsMenu(s, info, party.refresh); }
		if (pick === 1) { await equipMenu(s, info, party.refresh); }
	}
	for (const root of [party.root, info.root, gold.root]) { root.destroy(); }
	main.destroy();
}

/**
 * Opens the shop: a list of goods with prices. Confirm buys one piece if the gold
 * suffices. Returns when the player leaves.
 *
 * @param s - The scene.
 */
export async function shopMenu(s: JrpgScene): Promise<void> {
	const { ui, state } = s;
	const info = note(ui, 40, 392, 880, 124);
	const gold = note(ui, 520, 70, 220, 52);
	const rows = (): MenuItem[] => SHOP.map(id => ({ label: ITEMS[id].name, value: `${ITEMS[id].price} g`, disabled: state.gold < ITEMS[id].price }));
	const describe = (i: number): void => {
		info.text.setText(`${ITEMS[SHOP[i]].text}\nIn the bag: ${state.items[SHOP[i]] ?? 0}`);
		gold.text.setText(`Gold  ${state.gold}`).setColor(INK.gold);
	};
	const menu = new ListMenu(ui, { x: 60, y: 70, w: 440, title: 'Marla\'s Wares', items: rows(), onMove: describe });
	for (;;) {
		const pick = await menu.pick();
		if (pick < 0) { break; }
		state.gold -= ITEMS[SHOP[pick]].price;
		addItem(state, SHOP[pick]);
		s.sfx('pickup');
		menu.setItems(rows());
		describe(pick);
		info.text.setText(`Bought ${ITEMS[SHOP[pick]].name}.\nIn the bag: ${state.items[SHOP[pick]]}`);
	}
	for (const root of [info.root, gold.root]) { root.destroy(); }
	menu.destroy();
}
