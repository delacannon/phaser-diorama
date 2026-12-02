import { type GameState, HEROES, type HeroId, INN_PRICE, ITEMS, addItem, createMember, memberStats, saveGame } from './data';
import type { JrpgScene } from './JrpgScene';
import type { Thing } from './maps';
import { shopMenu } from './menus';

/**
 * The story of "Wisp Tale": what every person and thing says and does, driven by the
 * story flags (`state.flags`):
 *
 *   elder   Elder Odrun handed over the Lamp Key
 *   tobb    Tobb joined and the bridge gate of the village is open
 *   sel     Sel joined in the wilds
 *   shard1, shard2   the two Ember Shards were found (the second one is guarded)
 *   lair    both shards: the rune gate to the lair is open
 *   boss    The Hush is beaten: the dusk lifts
 *   lit     the Glowwell burns again: the ending
 *
 * The scripts are async functions: `await ui.say(...)` returns when the player has read
 * the pages, `await scene.fight(...)` when the battle is over.
 */

/**
 * What a person currently has to say, as a short key. The scene shows a speech marker
 * over everybody whose topic differs from the one the player last heard.
 *
 * @param id - The person.
 * @param state - The game state.
 *
 * @returns The key of the topic.
 */
export function topic(id: string, state: GameState): string {
	const f = state.flags;
	switch (id) {
		case 'elder': return !f.elder ? 'ask' : !f.boss ? 'go' : !f.lit ? 'hurry' : 'done';
		case 'tobb': return f.elder ? 'join' : 'wait';
		case 'kid': return f.boss ? 'bright' : f.elder ? 'tip' : 'sad';
		case 'fisher': return f.boss ? 'sparkle' : 'gloom';
		default: return id;
	}
}

/**
 * Tells whether a person is on the map at this point of the story: Tobb and Sel leave
 * their spot when they join, the boss when it is beaten.
 *
 * @param id - The person.
 * @param state - The game state.
 *
 * @returns True if the person stands on the map.
 */
export function isPresent(id: string, state: GameState): boolean {
	return !((id === 'tobb' && state.flags.tobb) || (id === 'sel' && state.flags.sel) || (id === 'hush' && state.flags.boss));
}

/**
 * The quest hint of the pause menu.
 *
 * @param state - The game state.
 *
 * @returns One or two sentences that say where to go next.
 */
export function questHint(state: GameState): string {
	const f = state.flags;
	if (!f.elder) { return 'The Glowwell has gone dark. Speak with Elder Odrun on the terrace north of the plaza.'; }
	if (!f.tobb) { return 'Show the Lamp Key to Tobb. He waits at the bridge, east of the plaza.'; }
	if (!f.lair) {
		return `Find the two Ember Shards in the Gloamwood (${state.items.shard ?? 0}/2): one lies in the north west, one in the east.`;
	}
	if (!f.boss) { return 'The rune gate in the north of the Gloamwood stands open. Face what waits behind it.'; }
	if (!f.lit) { return 'Carry the flame home: kindle the Glowwell on the plaza of Emberlee.'; }
	return 'The light is back in Emberlee.';
}

/**
 * Adds a hero to the party, with a little fanfare.
 *
 * @param s - The scene.
 * @param id - Who joins.
 */
async function join(s: JrpgScene, id: HeroId): Promise<void> {
	// Newcomers arrive at the level of the leader, so nobody lags behind
	s.state.party.push(createMember(id, s.state.party[0].level));
	s.stage.removeNpc(id);
	s.sfx('pickup');
	s.time.delayedCall(140, () => s.sfx('jump'));
	await s.ui.say('', [`${HEROES[id].name} joins the party!`]);
}

/**
 * Takes an Ember Shard from its pedestal; the second one opens the rune gate.
 *
 * @param s - The scene.
 * @param thing - The pedestal.
 */
async function takeShard(s: JrpgScene, thing: Thing): Promise<void> {
	const state = s.state;
	state.flags[thing.id === '1' ? 'shard1' : 'shard2'] = true;
	addItem(state, 'shard');
	s.stage.propAt(thing.x, thing.y)?.play('jrpg-prop-pedestal-empty');
	s.sfx('pickup');
	await s.ui.say('', [`You take the Ember Shard. (${state.items.shard}/2)`]);
	if (state.flags.shard1 && state.flags.shard2) {
		state.flags.lair = true;
		await s.ui.say('', ['The two shards hum as one. Far in the north, stone grinds on stone...']);
		await s.stage.openGate('R');
	}
}

/**
 * Runs the script of a person or thing the hero interacts with.
 *
 * @param s - The scene.
 * @param thing - What the hero faces.
 */
export async function interact(s: JrpgScene, thing: Thing): Promise<void> {
	const { ui, state } = s;
	const f = state.flags;
	if (thing.kind === 'npc') { state.heard[thing.id] = topic(thing.id, state); }

	switch (thing.kind === 'npc' ? thing.id : thing.kind) {
		case 'elder':
			if (!f.elder) {
				const no = await ui.say('Elder Odrun', [
					'Nira! You saw it too, then. The Glowwell has gone dark, and without its light the wisps have fled.',
					'Something in the Gloamwood drinks the light. It carried two Ember Shards off across the river.',
					'You are our lamplighter. Will you bring the shards home?'
				], ['I will', 'Not yet']);
				if (no) {
					state.heard.elder = ''; // He still has something to say
					await ui.say('Elder Odrun', ['Then the dusk stays. Come back when your heart is lit.']);
					return;
				}
				f.elder = true;
				addItem(state, 'key');
				s.sfx('pickup');
				await ui.say('Elder Odrun', [
					'Take the Lamp Key. It opens the bridge gate in the east.',
					'Tobb the tinker waits at the bridge. Do not go alone, child.'
				]);
			}
			else {
				await ui.say('Elder Odrun', [!f.boss ? 'Cross the bridge with Tobb. Find both Ember Shards, and whatever keeps them.'
					: !f.lit ? 'You did it! Quick, carry the flame to the Glowwell on the plaza!' : 'The wisps dance again. Thank you, lamplighter.']);
			}
			break;

		case 'tobb':
			if (!f.elder) {
				await ui.say('Tobb', ['Gate\'s locked tight. Elder Odrun keeps the Lamp Key, up on the terrace.']);
				break;
			}
			await ui.say('Tobb', ['The Lamp Key! About time. I packed frost flasks and my good hammer.']);
			f.tobb = true;
			await join(s, 'tobb');
			await s.stage.openGate('G');
			break;

		case 'sel':
			await ui.say('Sel', [
				'A lamplighter, here? I am Sel. I sing to the wisps, but they hide from the thing in the north.',
				'It hates the wind, and my songs are made of wind. Let me walk with you.'
			]);
			f.sel = true;
			await join(s, 'sel');
			break;

		case 'shop':
			await ui.say('Marla', ['Welcome to Marla\'s! Tonics, charms, all a traveller needs.']);
			s.mode = 'shop';
			await shopMenu(s);
			break;

		case 'inn': {
			const no = await ui.say('Bram', [`A bed and a bowl of stew for ${INN_PRICE} gold. Stay the night?`], ['Stay', 'No thanks']);
			if (no) { break; }
			if (state.gold < INN_PRICE) {
				await ui.say('Bram', ['No coin, no stew. Sorry, lass.']);
				break;
			}
			state.gold -= INN_PRICE;
			await s.fade(() => s.healParty());
			await ui.say('', ['You wake up rested. HP and MP are restored.']);
			break;
		}

		case 'kid':
			await ui.say('Pim', [f.boss ? 'It is bright again! Look, look!'
				: f.elder ? 'Gran says: mossy things burn, buzzy things hate wind and puffy things hate the cold!'
					: 'The wisps tickled my nose every evening. Now they are gone...']);
			break;

		case 'fisher':
			await ui.say('Hale', f.boss ? ['The pond sparkles again. Even the fish are smiling.'] : [
				'Even the fish sulk in this gloom.',
				'If the night bites you, sleep at Bram\'s. And touch the crystal on the plaza: it remembers you.'
			]);
			break;

		case 'hush': {
			await ui.say('', ['The dark itself unfolds before you.']);
			await ui.say('The Hush', ['Little lamp... I drank the well. I will drink you, too.']);
			if (await s.fight(['hush'], true) !== 'win') { return; }
			f.boss = true;
			s.stage.removeNpc('hush');
			s.stage.refreshMood();
			await ui.say('', [
				'The Hush frays into nothing. The stolen light streams south, towards Emberlee.',
				'Carry the flame home and kindle the Glowwell!'
			]);
			break;
		}

		case 'pedestal':
			if (f[thing.id === '1' ? 'shard1' : 'shard2']) {
				await ui.say('', ['An empty pedestal.']);
			}
			else if (thing.id === '1') {
				await ui.say('', ['An Ember Shard rests on the stone, warm as a hearth.']);
				await takeShard(s, thing);
			}
			else {
				await ui.say('', ['As you reach for the shard, the ash around it stirs...']);
				if (await s.fight(['gnat', 'shade', 'gnat'], true) !== 'win') { return; }
				await takeShard(s, thing);
			}
			break;

		case 'chest': {
			if (state.chests.includes(thing.id)) {
				await ui.say('', ['The chest is empty.']);
				break;
			}
			const [item, count] = s.stage.map.chests[Number(thing.id.split('-')[1])];
			state.chests.push(thing.id);
			s.stage.propAt(thing.x, thing.y)?.play('jrpg-prop-chest-open');
			s.sfx('door');
			if (item === 'gold') { state.gold += count; }
			else { addItem(state, item, count); }
			await ui.say('', [item === 'gold' ? `Found ${count} gold!` : `Found ${ITEMS[item].name}${count > 1 ? ` x${count}` : ''}!`]);
			break;
		}

		case 'crystal': {
			const wild = state.map === 'wilds';
			if (wild) { s.healParty(); }
			const no = await ui.say('', [`The crystal hums softly.${wild ? ' Its glow mends the party.' : ''} Save your journey?`], ['Save', 'Cancel']);
			if (!no) {
				const ok = saveGame(state);
				s.sfx(ok ? 'pickup' : 'saw');
				await ui.say('', [ok ? 'The crystal remembers you. (Game saved.)' : 'The crystal stays silent. (Saving is not possible here.)']);
			}
			break;
		}

		case 'fountain':
			if (!f.boss) {
				await ui.say('', ['The Glowwell. Its water lies dark and still.']);
			}
			else if (!f.lit) {
				const no = await ui.say('', ['The Glowwell waits. Kindle it with the flame of the Ember Shards?'], ['Kindle', 'Wait']);
				if (!no) { await s.showEnding(); }
			}
			break;

		case 'gate':
			await ui.say('', [thing.id === 'G' ? 'The bridge gate. It needs the Lamp Key and a strong arm.'
				: 'A wall of rune stone. It hums, waiting for two flames.']);
			break;
	}
}

/**
 * Restores HP and MP of the whole party.
 *
 * @param state - The game state.
 */
export function restoreParty(state: GameState): void {
	for (const member of state.party) {
		const stats = memberStats(member);
		member.hp = stats.hp;
		member.mp = stats.mp;
	}
}
