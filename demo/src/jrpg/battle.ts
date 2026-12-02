import type * as Phaser from 'phaser';
import type { PointLight } from 'phaser-diorama';
import { TILESIZE } from '../level';
import { Actor, Billboard } from './actors';
import {
	type Fighter, type Hit, STATUS_LABEL, beginTurn, chooseAction, endTurn, heroFighter, monsterFighter, runChance,
	syncParty, turnOrder, useItem, useSkill
} from './combat';
import { ITEMS, SKILLS, type SkillDef, addItem, gainXp } from './data';
import type { JrpgScene } from './JrpgScene';
import { bagRows, isConsumable } from './menus';
import { INK, ListMenu } from './ui';

/** How a battle ended. */
export type Outcome = 'win' | 'lose' | 'run';
/** The camera during a battle: low and close, looking at the field from the side. */
const BATTLE_CAMERA = { pitch: 0.4, dist: 340 };
/** World light flashes of the elements, as 0xRRGGBB. */
const ELEMENT_FLASH = { fire: 0xff7a30, frost: 0x70b8ff, gale: 0x90ffb0 };

/**
 * @classdesc
 * One turn based battle of "Wisp Tale", fought right on the map: the camera swings from
 * the tilted exploration view down to a side view of a flat spot near the hero, the
 * party lines up on the right and the monsters on the left - all of them entities in
 * the same 3D world, lit by two point lights that are added for the fight.
 *
 * Plugin features shown:
 *  - reusing a loaded level as a stage: entities are spawned for the fight and killed
 *    afterwards, `world.lights` gets two temporary lights, the camera is tweened
 *  - `diorama.worldToScreen()`: the target cursor, the HP bars of the monsters and the
 *    floating damage numbers are Phaser Game Objects placed over world points
 *  - `world.flash()` for spells, quad tints for hit flashes, alpha for fading monsters
 *
 * The rules are in combat.ts; this class shows them and asks the player for commands.
 */
export class Battle {
	/** The heroes, in party order. */
	readonly party: Fighter[];
	/** The monsters. */
	readonly foes: Fighter[];
	/** The fighter whose command menu is open; null during animations and enemy turns. */
	active: Fighter | null = null;
	/** The fighters the target cursor can choose from, while it is shown. */
	targets: Fighter[] | null = null;
	/** Index into `targets` of the fighter under the cursor. */
	targetIndex = 0;
	/** The sprite of each fighter. */
	private readonly sprites = new Map<Fighter, Billboard>();
	/** The two point lights of the fight: a warm one over the party, a cool one over the foes. */
	private readonly lights: PointLight[] = [];
	/** Everything the battle adds to the UI, destroyed at the end. */
	private readonly hud: Phaser.GameObjects.GameObject[] = [];
	/** The line of text at the top: who does what. */
	private message!: Phaser.GameObjects.Text;
	/** The rows of the party window. */
	private rows: Phaser.GameObjects.Text[] = [];
	/** The HP and MP numbers of the party window, per row. */
	private readonly numbers: Phaser.GameObjects.Text[][] = [];
	/** Bars of the party window. */
	private bars!: Phaser.GameObjects.Graphics;
	/** HP bars over the monsters, redrawn every frame at their screen positions. */
	private marks!: Phaser.GameObjects.Graphics;
	/** The target cursor. */
	private cursor!: Phaser.GameObjects.Text;

	/**
	 * @param s - The scene.
	 * @param group - Monster ids (keys of `MONSTERS`), one to four.
	 * @param boss - True for a fixed fight that cannot be fled.
	 * @param spot - Center of the battlefield on the map, in pixels.
	 */
	constructor(private readonly s: JrpgScene, group: string[], private readonly boss: boolean, private readonly spot: { x: number; y: number }) {
		this.party = s.state.party.map(heroFighter);
		// Several monsters of a kind get a letter: Mossling A, Mossling B
		this.foes = group.map((id, i) => monsterFighter(id, group.filter(g => g === id).length > 1 ? ` ${'ABCD'[group.slice(0, i).filter(g => g === id).length]}` : ''));
	}

	/**
	 * Fights the battle from the camera swing to the rewards.
	 *
	 * @returns A promise of the outcome. On `win` and `run` the HP and MP of the heroes
	 * are written back to the saved party.
	 */
	async run(): Promise<Outcome> {
		const { s, party, foes } = this;
		this.setup();
		await s.swingCamera({ x: this.spot.x, y: this.spot.y - 84, ...BATTLE_CAMERA }, 700);
		await this.announce(foes.length > 1 ? `${foes[0].name} and company attack!` : `${foes[0].name} attacks!`, 700);

		let outcome: Outcome | null = null;
		while (!outcome) {
			for (const fighter of turnOrder(s.rng, [...party, ...foes])) {
				if (fighter.hp <= 0) { continue; }
				const skip = beginTurn(fighter);
				this.refresh();
				if (skip) { await this.announce(`${fighter.name} ${skip === 'sleep' ? 'is fast asleep.' : 'is stunned.'}`, 600); }
				else if (fighter.party) {
					if (await this.command(fighter)) { outcome = 'run'; break; }
				}
				else {
					const action = chooseAction(s.rng, fighter, foes, party);
					if (action.phase) { await this.unveil(fighter); }
					await this.perform(fighter, action.skill, action.targets);
				}
				const poison = endTurn(fighter);
				if (poison) {
					this.showHit(poison);
					await s.wait(450);
				}
				this.refresh();
				outcome = foes.every(f => f.hp <= 0) ? 'win' : party.every(f => f.hp <= 0) ? 'lose' : null;
				if (outcome) { break; }
			}
		}

		if (outcome === 'win') { await this.reward(); }
		else if (outcome === 'lose') { await this.announce('The party falls. The light fades...', 1600); }
		else { syncParty(party); }
		this.teardown();
		return outcome;
	}

	/** Spawns the sprites and lights and builds the battle HUD. */
	private setup(): void {
		const { s, party, foes, spot } = this;
		const world = s.diorama.world, ui = s.ui;
		party.forEach((fighter, i) => {
			const x = spot.x + 92 + i * 30, y = spot.y + (i - (party.length - 1) / 2) * 46;
			const actor = world.spawnEntity(Actor, x, y, { who: fighter.member!.id, facing: 1 });
			// Actors are placed in tiles; fractions put them anywhere
			actor.tx = x / TILESIZE - 0.5;
			actor.ty = y / TILESIZE - 0.5;
			this.sprites.set(fighter, actor);
		});
		foes.forEach((fighter, i) => {
			const big = fighter.monster === 'hush';
			const x = spot.x - (big ? 112 : 96 + (i % 2) * 48), y = spot.y + (i - (foes.length - 1) / 2) * 42;
			const sprite = world.spawnEntity(Billboard, x, y, {
				art: `jrpg-mon-${fighter.monster}`, scale: big ? 1.7 : 1.8, lift: fighter.def!.hover ?? 0
			});
			// Hovering monsters bob up and down
			if (sprite.lift) { s.tweens.add({ targets: sprite, lift: sprite.lift + 7, duration: 600 + i * 90, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' }); }
			this.sprites.set(fighter, sprite);
		});
		// Point lights are plain objects in `world.lights`; they are removed in teardown()
		const z = world.getFloorHeight(spot.x, spot.y) + 90;
		this.lights.push(
			{ x: spot.x + 120, y: spot.y + 30, z, radius: 250, r: 1, g: 0.8, b: 0.5 },
			{ x: spot.x - 120, y: spot.y + 30, z, radius: 250, ...(this.boss ? { r: 0.8, g: 0.4, b: 1 } : { r: 0.45, g: 0.6, b: 1 }) }
		);
		world.lights.push(...this.lights);

		const bar = ui.window(180, 44, 600, 42);
		this.message = ui.label(bar, 300, 10, '', 19).setOrigin(0.5, 0);
		const panel = ui.window(420, 406, 500, 22 + party.length * 32);
		this.bars = s.add.graphics();
		panel.add(this.bars);
		this.rows = party.map((_, i) => ui.label(panel, 20, 12 + i * 32, '', 17));
		this.marks = s.add.graphics().setDepth(90);
		this.cursor = ui.label(null, 0, 0, '▼', 26, INK.gold).setOrigin(0.5, 1).setVisible(false);
		this.hud.push(bar, panel, this.marks, this.cursor);
		this.refresh();
	}

	/** Removes everything `setup()` created. The fighters keep their final values. */
	private teardown(): void {
		const world = this.s.diorama.world;
		for (const sprite of this.sprites.values()) {
			this.s.tweens.killTweensOf(sprite);
			sprite.kill();
		}
		world.lights = world.lights.filter(light => !this.lights.includes(light));
		for (const object of this.hud) { object.destroy(); }
	}

	/**
	 * Brings the party window and the tints of the sprites up to date.
	 */
	private refresh(): void {
		this.bars.clear();
		this.party.forEach((f, i) => {
			const status = Object.keys(f.status).map(id => STATUS_LABEL[id as keyof typeof STATUS_LABEL]).join(' ');
			this.rows[i].setText(f.name).setColor(f === this.active ? INK.gold : f.hp > 0 ? INK.text : INK.dim);
			this.s.ui.bar(this.bars, 96, 20 + i * 32, 96, f.hp / f.stats.hp, f.hp > f.stats.hp / 4 ? INK.hp : 0xe85a4a);
			this.s.ui.bar(this.bars, 266, 20 + i * 32, 70, f.mp / Math.max(1, f.stats.mp), INK.mp);
			this.numbers[i] ??= [0, 1].map(k => this.s.ui.label(this.rows[i].parentContainer, k ? 342 : 198, 12 + i * 32, '', 15));
			this.numbers[i][0].setText(`${f.hp}/${f.stats.hp}`);
			this.numbers[i][1].setText(`${f.mp}/${f.stats.mp}  ${status}`);
		});
		for (const [f, sprite] of this.sprites) { sprite.tint = this.restTint(f); }
	}

	/**
	 * The tint that shows the condition of a fighter while nothing else happens to it.
	 *
	 * @param f - The fighter.
	 *
	 * @returns Dark for a hero that is down, blue for sleep, green for poison, else white.
	 */
	private restTint(f: Fighter): { r: number; g: number; b: number } {
		return f.hp <= 0 ? { r: 0.3, g: 0.3, b: 0.42 } : f.status.sleep ? { r: 0.55, g: 0.65, b: 1 }
			: f.status.poison ? { r: 0.7, g: 1, b: 0.55 } : { r: 1, g: 1, b: 1 };
	}

	/**
	 * Shows a line in the message bar.
	 *
	 * @param text - The line.
	 * @param hold - Milliseconds to wait before the promise resolves. Default 0.
	 *
	 * @returns A promise that resolves after `hold`.
	 */
	private announce(text: string, hold = 0): Promise<void> {
		this.message.setText(text);
		return this.s.wait(hold);
	}

	/**
	 * The view position above the head of a fighter: a world point run through
	 * `diorama.worldToScreen()`.
	 *
	 * @param f - The fighter.
	 * @param above - Extra height above the sprite, in world units. Default 0.
	 *
	 * @returns The position in view pixels, or null if it is behind the camera.
	 */
	private head(f: Fighter, above = 0): { x: number; y: number } | null {
		const top = this.sprites.get(f)!.top(above - 8);
		const p = this.s.diorama.worldToScreen(top.x, top.y, top.z);
		// Keep clear of the message bar at the top of the view
		if (p) { p.y = Math.max(p.y, 104); }
		return p;
	}

	/**
	 * Places the world-anchored parts of the HUD. Called by the scene every frame while
	 * the battle runs, after the camera has moved.
	 */
	update(): void {
		this.marks.clear();
		for (const f of this.foes) {
			const p = f.hp > 0 ? this.head(f, 8) : null;
			if (p) { this.s.ui.bar(this.marks, p.x - 22, p.y, 44, f.hp / f.stats.hp, 0xe85a4a); }
		}
		const target = this.targets?.[this.targetIndex];
		const p = target ? this.head(target, 6) : null;
		this.cursor.setVisible(!!p);
		if (p) { this.cursor.setPosition(p.x, p.y + Math.sin(this.s.time.now / 120) * 4); }
	}

	/**
	 * Lets the player point at a fighter with the cursor: any direction key moves it,
	 * confirm picks, cancel goes back.
	 *
	 * @param list - The fighters to choose from.
	 *
	 * @returns A promise of the picked fighter, or null for cancel.
	 */
	private async pickTarget(list: Fighter[]): Promise<Fighter | null> {
		if (!list.length) { return null; }
		this.targets = list;
		this.targetIndex = 0;
		const show = (): void => { this.message.setText(`▸ ${list[this.targetIndex].name}`); };
		show();
		const pick = await this.s.ui.listen<Fighter | null>((action, done) => {
			if (action === 'ok') { this.s.sfx('mg'); done(list[this.targetIndex]); }
			else if (action === 'cancel') { this.s.sfx('pop'); done(null); }
			else {
				const step = action === 'up' || action === 'left' ? list.length - 1 : 1;
				this.targetIndex = (this.targetIndex + step) % list.length;
				this.s.sfx('empty');
				show();
			}
		});
		this.targets = null;
		return pick;
	}

	/**
	 * The turn of a hero: opens the command menu and carries out what the player picks.
	 * Sub menus and the target cursor can be cancelled back to the command menu.
	 *
	 * @param f - The hero whose turn it is.
	 *
	 * @returns A promise of true if the party ran away.
	 */
	private async command(f: Fighter): Promise<boolean> {
		const { s } = this;
		const alive = (list: Fighter[]): Fighter[] => list.filter(t => t.hp > 0);
		this.active = f;
		this.refresh();
		const menu = new ListMenu(s.ui, {
			x: 40, y: 344, w: 170, title: f.name, items: ['Attack', 'Skill', 'Item', 'Defend', 'Run'].map(label => ({ label }))
		});
		let ran = false;
		for (;;) {
			this.message.setText(`What will ${f.name} do?`);
			const pick = await menu.pick(false);
			if (pick === 0) {
				const target = await this.pickTarget(alive(this.foes));
				if (!target) { continue; }
				menu.destroy();
				await this.perform(f, SKILLS.attack, [target]);
			}
			else if (pick === 1) {
				const index = await s.ui.choose({
					x: 216, y: 370, w: 250, title: `MP ${f.mp}/${f.stats.mp}`,
					items: f.skills.map(id => ({ label: SKILLS[id].name, value: `${SKILLS[id].cost}`, disabled: SKILLS[id].cost > f.mp })),
					onMove: i => this.message.setText(SKILLS[f.skills[i]].text)
				});
				if (index < 0) { continue; }
				const skill = SKILLS[f.skills[index]];
				const side = skill.target === 'foe' || skill.target === 'foes' ? this.foes : this.party;
				// Skills on "all" need no cursor
				const one = skill.target === 'foe' || skill.target === 'ally' ? await this.pickTarget(alive(side)) : null;
				if (!one && (skill.target === 'foe' || skill.target === 'ally')) { continue; }
				menu.destroy();
				await this.perform(f, skill, one ? [one] : alive(side));
			}
			else if (pick === 2) {
				const bag = bagRows(s.state, isConsumable);
				const index = await s.ui.choose({
					x: 216, y: 370, w: 250, title: 'Items', rows: 4, items: bag.items,
					onMove: i => this.message.setText(bag.ids[i] ? ITEMS[bag.ids[i]].text : 'The bag is empty.')
				});
				if (index < 0) { continue; }
				const item = ITEMS[bag.ids[index]];
				const target = await this.pickTarget(this.party);
				if (!target) { continue; }
				const hit = useItem(item, target);
				if (!hit) {
					s.sfx('saw');
					await this.announce('It would have no effect.', 600);
					continue;
				}
				menu.destroy();
				addItem(s.state, bag.ids[index], -1);
				await this.announce(`${f.name} uses ${item.name}.`);
				s.sfx('pickup');
				this.showHit(hit);
				await s.wait(650);
			}
			else if (pick === 3) {
				menu.destroy();
				f.status.guard = 1;
				s.sfx('jump');
				await this.announce(`${f.name} defends.`, 500);
			}
			else {
				if (this.boss) {
					s.sfx('saw');
					await this.announce('There is no escape from this fight!', 700);
					continue;
				}
				menu.destroy();
				ran = s.rng.next() < runChance(this.party, this.foes);
				s.sfx(ran ? 'jump' : 'saw');
				await this.announce(ran ? 'The party gets away!' : 'No way through!', 700);
			}
			break;
		}
		this.active = null;
		return ran;
	}

	/**
	 * Carries out a skill with its animation: a lunge for blows, a hop and a flash of
	 * world light for magic; then the results on every target.
	 *
	 * @param user - Who acts.
	 * @param skill - What is used.
	 * @param targets - Who is aimed at.
	 */
	private async perform(user: Fighter, skill: SkillDef, targets: Fighter[]): Promise<void> {
		const { s } = this;
		const sprite = this.sprites.get(user)!;
		await this.announce(skill === SKILLS.attack ? `${user.name} attacks!` : `${user.name}: ${skill.name}!`, 250);
		if (skill.stat === 'atk' && skill.power > 0) {
			// The party stands in the east and lunges west, the monsters the other way
			await s.tween({ targets: sprite, ox: user.party ? -46 : 46, duration: 120, yoyo: true, ease: 'Quad.easeOut', onYoyo: () => s.sfx('hit') });
		}
		else {
			s.sfx(skill.heal ? 'pickup' : skill.power ? 'missile' : 'jump');
			await s.tween({ targets: sprite, lift: sprite.lift + 14, duration: 130, yoyo: true, ease: 'Quad.easeOut' });
			// world.flash() lights up the whole world in the color of the element
			if (skill.power && !skill.heal) { s.diorama.world.flash(skill.element ? ELEMENT_FLASH[skill.element] : 0xd0c8ff, 0.35, 0.7); }
		}
		for (const hit of useSkill(s.rng, user, skill, targets)) { this.showHit(hit); }
		this.refresh();
		await s.wait(700);
	}

	/**
	 * Shows what happened to a target: a tint flash, floating numbers and words at its
	 * screen position, and the fade of a monster that goes down.
	 *
	 * @param hit - The result from the rules.
	 */
	private showHit(hit: Hit): void {
		const { s } = this;
		const f = hit.target, sprite = this.sprites.get(f)!;
		const p = this.head(f) ?? { x: 480, y: 200 };
		const words: [string, string][] = [];
		if (hit.heal) { words.push([hit.text ?? `+${hit.amount}`, '#8dff8a']); }
		else if (hit.amount) { words.push([`${hit.amount}`, f.party ? '#ff9a8a' : '#ffffff']); }
		if (hit.crit) { words.push(['CRITICAL!', '#ffe070']); }
		if (hit.weak) { words.push(['WEAK!', '#ff9a3a']); }
		if (hit.resist) { words.push(['RESIST', '#9aa6c8']); }
		if (hit.status) { words.push([STATUS_LABEL[hit.status], '#d8a0ff']); }
		if (hit.miss) { words.push(['MISS', '#9aa6c8']); }
		// The number first, the words stacked above it
		words.forEach(([text, color], i) => s.ui.float(p.x, p.y - i * 24, text, color, i ? 18 : 28));

		if (hit.amount && !hit.heal) {
			sprite.tint = { r: 1, g: 0.25, b: 0.25 };
			s.sfx(f.party ? 'hurt' : 'sawhit');
			s.tweens.add({ targets: sprite, ox: f.party ? 10 : -10, duration: 60, yoyo: true });
			s.time.delayedCall(170, () => { sprite.tint = this.restTint(f); });
		}
		if (f.hp <= 0 && !f.party) {
			s.sfx('pop');
			s.tweens.add({ targets: sprite, alpha: 0, lift: sprite.lift - 12, duration: 520, delay: 180 });
		}
		this.refresh();
	}

	/**
	 * The boss changes its pattern: the screen shakes, the world flashes and the sprite
	 * switches to its second animation.
	 *
	 * @param f - The boss.
	 */
	private async unveil(f: Fighter): Promise<void> {
		const { s } = this;
		await this.announce(`${f.name} tears its cloak open!`, 300);
		s.sfx('thunder');
		s.cameras.main.shake(500, 0.012);
		s.diorama.world.flash(0xc070ff, 0.9, 1.2);
		// Another Phaser animation on the same texture
		this.sprites.get(f)!.play('jrpg-mon-hush2');
		f.name = 'The Hush Unveiled';
		s.ui.float(480, 230, 'ITS HOLLOW HEART IS BARE!', '#d8a0ff', 26);
		await s.wait(1100);
		await this.announce('It moves twice as fast now. Fire sears it!', 1100);
	}

	/**
	 * Victory: a fanfare, experience, gold and drops, then the level ups.
	 */
	private async reward(): Promise<void> {
		const { s } = this;
		const xp = this.foes.reduce((sum, f) => sum + f.def!.xp, 0), gold = this.foes.reduce((sum, f) => sum + f.def!.gold, 0);
		const pages = [`Victory!  The party gains ${xp} XP and ${gold} gold.`];
		['pickup', 'jump', 'pickup'].forEach((name, i) => s.time.delayedCall(i * 150, () => s.sfx(name)));
		for (const actor of this.party.filter(f => f.hp > 0).map(f => this.sprites.get(f)!)) {
			s.tweens.add({ targets: actor, lift: 16, duration: 170, yoyo: true, repeat: 1, ease: 'Quad.easeOut' });
		}
		s.state.gold += gold;
		s.state.wins++;
		for (const f of this.foes) {
			const [item, chance] = f.def!.drop ?? ['', 0];
			if (item && s.rng.next() < chance) {
				addItem(s.state, item);
				pages.push(`${f.name} dropped ${ITEMS[item].name}.`);
			}
		}
		// HP and MP first, so that the growth of a level up is added on top of them
		syncParty(this.party);
		for (const member of s.state.party) { pages.push(...gainXp(member, xp)); }
		this.message.setText('');
		await s.ui.say('', pages);
	}
}
