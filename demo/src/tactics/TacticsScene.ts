import * as Phaser from 'phaser';
import { Animation } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { G } from '../state';
import { createTacticsTextures, T, TEX } from './assets';
import { Effect, TileMarks, TurnPointer, UnitSprite } from './entities';
import { ALLIES, Battlefield, buildBattlefield, FOES, MAP_H, MAP_W, TILESIZE } from './map';
import {
	type Ability, areaTiles, DIRS, endTurn, faceTowards, forecast, key, nextTurn, pathTo, planTurn, type Reach, reachable,
	targetTiles, turnOrder, Unit
} from './rules';
import { FONT, label, Menu, Timeline, UnitPanel } from './ui';

/** What the player is doing at the moment. */
type Mode = 'title' | 'menu' | 'move' | 'target' | 'facing' | 'busy' | 'over';

/** Colors of the tile markers. */
const MARK = { MOVE: 0x3aa0ff, RANGE: 0xff4a3a, HEAL: 0x4affa0, AREA: 0xffd040, CURSOR: 0xffffff } as const;

/** Vertical field of view of the camera, in degrees: narrow, for a nearly isometric look. */
const FOV = 24;
/** How far the camera looks down, in radians. */
const PITCH = 0.62;
/** Distance of the camera from the point it looks at: default, nearest, farthest. */
const DISTANCE = { START: 1700, MIN: 900, MAX: 3000 };

/**
 * @classdesc
 * "Wisp Tactics" - a turn based tactics battle on terrain with heights, in the style of
 * the classic isometric tactics RPGs.
 *
 * The battlefield is a regular Diorama level of floor tiles only: the `heights` layer
 * raises them into cliffs and terraces, the `ramps` layer turns tiles into smooth slopes
 * (a road winding up to a ruined tower, a grassy knoll, a hill), and the plugin builds
 * all side faces. The rules (rules.ts) read the terrain with `world.getFloorHeight()`,
 * so climbing, falling, high ground bonuses and bow range all come from the same
 * geometry the player sees.
 *
 * Plugin features shown:
 *  - an isometric style camera outside the map: narrow field of view, pitched down,
 *    yawed by 45 degrees, orbiting in 90 degree steps (Q / E) and zooming (mouse wheel)
 *  - picking on uneven terrain: `diorama.screenToWorld()` at decreasing heights until
 *    the ray meets the floor
 *  - flat `Quad`s with `setCornerLift()` for move and attack panels that follow ramps
 *  - billboards that turn to show a unit's front or back as the camera orbits
 *  - `diorama.worldToScreen()` for health bars, numbers and damage pop-ups
 *  - dynamic point lights on spells, `world.flash()`, pooled Spark particles
 */
export class TacticsScene extends DioramaScene {
	private mode: Mode = 'title';
	private field!: Battlefield;
	private units: Unit[] = [];
	private readonly sprites = new Map<Unit, UnitSprite>();
	private marks!: TileMarks;
	private pointer!: TurnPointer;
	/** The unit whose turn it is. */
	private active: Unit | null = null;
	/** The tile under the mouse or the keyboard cursor. */
	private cursor = { x: 7, y: 11 };
	/** Tiles the active unit can move to. */
	private reach = new Map<number, Reach>();
	/** The ability being aimed, and the tiles it can be aimed at. */
	private ability: Ability | null = null;
	private targets = new Map<number, { x: number; y: number }>();
	/** Highest floor of the map, for picking. */
	private maxHeight = 0;
	/** Scratch result of `screenToWorld()`. */
	private readonly hit = { x: 0, y: 0 };

	/** Camera: yaw (current and goal), distance, and the point it looks at (current and goal). */
	private yaw = Math.PI / 4;
	private yawGoal = Math.PI / 4;
	private distance = DISTANCE.START;
	private readonly focus = { x: 0, y: 0, z: 0 };
	private readonly focusGoal = { x: 0, y: 0, z: 0 };

	// The interface
	private menu!: Menu;
	private panel!: UnitPanel;
	private targetPanel!: UnitPanel;
	private timeline!: Timeline;
	private hint!: Phaser.GameObjects.Text;
	private hintBg!: Phaser.GameObjects.Graphics;
	private heightText!: Phaser.GameObjects.Text;
	/** Health bars and numbers over the units, redrawn every frame. */
	private overlay!: Phaser.GameObjects.Graphics;
	private tags = new Map<Unit, Phaser.GameObjects.Text>();
	/** Hit chance and damage over the units an aimed ability would hit. */
	private forecasts: Phaser.GameObjects.Text[] = [];
	private titleCard!: Phaser.GameObjects.Container;

	/** Registers the scene under the key `tactics`. */
	constructor() {
		super('tactics');
	}

	/** Builds the battlefield, the units, the interface and the input. Also runs after a restart. */
	create(): void {
		createTacticsTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: FOV, far: 8000 });
		const world = diorama.world;
		G.sfx = createSfx(this);

		world.gravity = 4; // Only the sparks fall
		world.clearColor = [0.07, 0.09, 0.2];
		world.ambient = { r: 1, g: 0.97, b: 1.05 };
		world.backgroundAnims = { [TEX.TILES]: { [T.WATER - 1]: new Animation(null, 0.28, [T.WATER - 1, T.WATER, T.WATER + 1]) } };
		diorama.renderer.setFog(0x121730, 2400, 5200);
		world.loadLevel(buildBattlefield());
		this.field = new Battlefield(world);
		this.maxHeight = this.field.maxHeight();

		this.marks = world.spawnEntity(TileMarks, MAP_W * TILESIZE / 2, MAP_H * TILESIZE / 2, { field: this.field });
		this.pointer = world.spawnEntity(TurnPointer, 0, 0);
		this.pointer.alpha = 0;

		// The units: allies are numbered first, as in the turn order
		this.units = [];
		this.sprites.clear();
		[...ALLIES.map(d => ({ ...d, team: 'ally' as const })), ...FOES.map(d => ({ ...d, team: 'foe' as const }))]
			.forEach((d, i) => {
				const unit = new Unit(i + 1, d.kind, d.team, d.x, d.y);
				this.units.push(unit);
				this.sprites.set(unit, world.spawnEntity(UnitSprite, (d.x + 0.5) * TILESIZE, (d.y + 0.5) * TILESIZE, { unit }));
			});

		this.createInterface();
		this.createInput();

		this.mode = 'title';
		this.active = null;
		this.yaw = this.yawGoal = Math.PI / 4;
		this.distance = DISTANCE.START;
		this.setFocus(MAP_W / 2, MAP_H / 2 + 1, true);
	}

	// ---------------------------------------------------------------- interface

	/** Creates the panels, the menu, the texts and the title card. */
	private createInterface(): void {
		const w = this.scale.width, h = this.scale.height;
		this.overlay = this.add.graphics();
		this.tags.clear();
		for (const unit of this.units) {
			this.tags.set(unit, label(this, 0, 0, String(unit.id), 12, unit.team === 'ally' ? '#9ad0ff' : '#ff9a8a').setOrigin(1, 0.5));
		}
		this.forecasts = [];
		this.timeline = new Timeline(this, 9);
		this.panel = new UnitPanel(this, 10, h - 130);
		this.targetPanel = new UnitPanel(this, w - 272, h - 130);
		this.menu = new Menu(this, 284, h - 12);

		this.hintBg = this.add.graphics();
		// Below the demo site's navigation bar
		this.hint = label(this, w / 2, 56, '', 16).setOrigin(0.5);
		label(this, w - 20, 14, 'HEIGHT', 12, '#c8b88a').setOrigin(1, 0);
		this.heightText = this.add.text(w - 20, 28, '', {
			fontFamily: FONT, fontSize: '40px', color: '#7ae0b0', stroke: '#14101e', strokeThickness: 5
		}).setOrigin(1, 0);
		label(this, w - 20, 80, 'Q/E ROTATE   WHEEL ZOOM   ESC BACK', 11, '#8a84a0').setOrigin(1, 0);

		// The title card
		const shade = this.add.rectangle(w / 2, h / 2, w, h, 0x07060e, 0.55);
		const title = this.add.text(w / 2, h / 2 - 90, 'WISP TACTICS', {
			fontFamily: FONT, fontSize: '56px', color: '#f4e0a0', stroke: '#2a1a08', strokeThickness: 8
		}).setOrigin(0.5);
		const sub = label(this, w / 2, h / 2 - 30, 'The Battle of Wrenford Crossing', 20, '#c8b88a').setOrigin(0.5);
		const text = label(this, w / 2, h / 2 + 50, [
			'Goblin raiders hold the road to the old watchtower.',
			'Cross the river and rout them. Mind the high ground:',
			'it adds damage and bow range - and cliffs block the way.',
			'',
			'Click to begin'
		].join('\n'), 16).setOrigin(0.5).setAlign('center').setLineSpacing(6);
		this.titleCard = this.add.container(0, 0, [shade, title, sub, text]);
		this.tweens.add({ targets: text, alpha: 0.6, yoyo: true, repeat: -1, duration: 900 });

		this.panel.show(null);
		this.targetPanel.show(null);
		this.timeline.show([]);
	}

	/** Shows a line at the top of the screen. */
	private say(text: string): void {
		this.hint.setText(text);
		const g = this.hintBg.clear();
		if (!text) { return; }
		const w = this.hint.width + 40;
		g.fillStyle(0x14101e, 0.75).fillRoundedRect(this.scale.width / 2 - w / 2, 40, w, 32, 16);
	}

	/** Lets a text float up from a unit and fade. */
	private popup(unit: Unit, text: string, color: string): void {
		const sprite = this.sprites.get(unit)!;
		const p = this.diorama.worldToScreen(sprite.cx, sprite.cy, sprite.pos.z + 90);
		if (!p) { return; }
		const t = this.add.text(p.x, p.y, text, {
			fontFamily: FONT, fontSize: '26px', color, stroke: '#14101e', strokeThickness: 5
		}).setOrigin(0.5);
		this.tweens.add({ targets: t, y: p.y - 46, duration: 500, ease: 'Back.easeOut' });
		this.tweens.add({ targets: t, alpha: 0, delay: 900, duration: 400, onComplete: () => t.destroy() });
	}

	/** Draws health bars and numbers over the units and the forecast labels. */
	private drawOverlay(): void {
		const g = this.overlay.clear();
		for (const unit of this.units) {
			const tag = this.tags.get(unit)!;
			const sprite = this.sprites.get(unit)!;
			const p = unit.alive || sprite.alpha > 0 ? this.diorama.worldToScreen(sprite.cx, sprite.cy, sprite.pos.z + 92) : null;
			tag.setVisible(!!p && this.mode !== 'title');
			if (!p || this.mode === 'title') { continue; }
			const x = Math.round(p.x), y = Math.round(p.y);
			const color = unit.team === 'ally' ? 0x4aa8ff : 0xff5a4a;
			g.fillStyle(0x0a0810, 0.9).fillRect(x - 15, y - 3, 34, 6);
			g.fillStyle(color, 1).fillRect(x - 14, y - 2, 32 * Math.max(0, unit.hp / unit.spec.hp), 4);
			tag.setPosition(x - 17, y).setAlpha(sprite.alpha);
		}
	}

	/** Updates the panels: the active (or hovered ally) unit and the hovered other unit. */
	private updatePanels(): void {
		const hovered = this.unitAt(this.cursor.x, this.cursor.y);
		const main = this.active && this.mode !== 'title' ? this.active : hovered;
		this.panel.show(this.mode === 'over' ? null : main ?? null);
		this.targetPanel.show(hovered && hovered !== main && this.mode !== 'over' ? hovered : null);
		this.timeline.show(this.mode === 'title' || this.mode === 'over' ? [] : turnOrder(this.units, this.active, 9));

		const h = this.field.height(this.cursor.x, this.cursor.y) / 16;
		this.heightText.setText(this.field.walkable(this.cursor.x, this.cursor.y) ? `${Math.round(h * 2) / 2}` : '-');
	}

	/** Shows hit chance and damage over everything the aimed ability would hit. */
	private updateForecast(): void {
		this.forecasts.forEach(t => t.setVisible(false));
		if (this.mode !== 'target' || !this.active || !this.ability || !this.targets.has(key(this.cursor.x, this.cursor.y))) { return; }
		let n = 0;
		for (const t of areaTiles(this.ability, this.field, this.cursor.x, this.cursor.y)) {
			const unit = this.unitAt(t.x, t.y);
			if (!unit || (unit === this.active && this.ability.kind !== 'heal')) { continue; }
			const f = forecast(this.active, this.ability, unit, this.field);
			const sprite = this.sprites.get(unit)!;
			const p = this.diorama.worldToScreen(sprite.cx, sprite.cy, sprite.pos.z + 118);
			if (!p) { continue; }
			const text = this.forecasts[n] ?? (this.forecasts[n] = label(this, 0, 0, '', 15).setOrigin(0.5, 1));
			const side = this.ability.kind === 'phys' && f.side !== 'front' ? ` ${f.side.toUpperCase()}` : '';
			text.setText(f.amount < 0 ? `+${-f.amount} HP` : `${f.hit}%  ${f.amount} DMG${side}`)
				.setColor(f.amount < 0 ? '#8affc0' : f.amount >= unit.hp ? '#ff8a6a' : '#ffe080')
				.setPosition(p.x, p.y).setVisible(true);
			n++;
		}
	}

	// ---------------------------------------------------------------- input

	/** Keyboard and mouse. */
	private createInput(): void {
		const kb = this.input.keyboard!;
		kb.on('keydown-Q', () => this.rotate(1));
		kb.on('keydown-E', () => this.rotate(-1));
		kb.on('keydown-R', () => this.scene.restart());
		kb.on('keydown-ESC', () => this.back());
		kb.on('keydown-X', () => this.back());
		kb.on('keydown-BACKSPACE', () => this.back());
		const confirm = (): void => this.confirm();
		kb.on('keydown-ENTER', confirm);
		kb.on('keydown-SPACE', confirm);
		kb.on('keydown-Z', confirm);
		const arrows: [string, number, number][] = [['UP', 0, -1], ['DOWN', 0, 1], ['LEFT', -1, 0], ['RIGHT', 1, 0], ['W', 0, -1], ['S', 0, 1], ['A', -1, 0], ['D', 1, 0]];
		for (const [name, sx, sy] of arrows) { kb.on(`keydown-${name}`, () => this.arrow(sx, sy)); }

		this.input.on(Phaser.Input.Events.POINTER_MOVE, (p: Phaser.Input.Pointer) => this.hover(p.x, p.y));
		this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
			if (p.rightButtonDown()) { this.back(); return; }
			if (this.mode === 'title' || this.mode === 'over') { this.confirm(); return; }
			if (this.hover(p.x, p.y)) { this.confirm(); }
		});
		this.input.on(Phaser.Input.Events.POINTER_WHEEL, (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
			this.distance = Phaser.Math.Clamp(this.distance * (dy > 0 ? 1.1 : 0.9), DISTANCE.MIN, DISTANCE.MAX);
		});
		this.input.mouse?.disableContextMenu();
	}

	/**
	 * Finds the tile under a point of the screen. The terrain is not flat, so the view ray
	 * is intersected with horizontal planes from the highest floor downwards; the first
	 * point that lies on (or below) the floor is where the ray meets the terrain.
	 *
	 * @returns True if the cursor moved onto a tile of the map.
	 */
	private hover(sx: number, sy: number): boolean {
		if (this.mode === 'title' || this.mode === 'over') { return false; }
		for (let h = this.maxHeight + 4; h >= -4; h -= 3) {
			const p = this.diorama.screenToWorld(sx, sy, h, this.hit);
			if (!p) { continue; }
			const tx = Math.floor(p.x / TILESIZE), ty = Math.floor(p.y / TILESIZE);
			if (!this.field.inside(tx, ty)) { continue; }
			if (this.diorama.world.getFloorHeight(p.x, p.y) >= h - 2) {
				this.setCursor(tx, ty);
				return true;
			}
		}
		return false;
	}

	/** Moves the cursor (and refreshes everything that depends on it). */
	private setCursor(x: number, y: number): void {
		if (!this.field.inside(x, y)) { return; }
		if (x !== this.cursor.x || y !== this.cursor.y) { G.sfx('empty'); }
		this.cursor.x = x;
		this.cursor.y = y;
		this.marks.set('cursor', [this.cursor], MARK.CURSOR, 0.6, true);
		if (this.mode === 'target' && this.ability) {
			const aimed = this.targets.has(key(x, y));
			this.marks.set('area', aimed ? areaTiles(this.ability, this.field, x, y).filter(t => this.field.walkable(t.x, t.y)) : [], MARK.AREA, 0.7);
		}
		if (this.mode === 'facing' && this.active) {
			this.active.facing = faceTowards(this.active.x, this.active.y, x, y, this.active.facing);
		}
	}

	/**
	 * Arrow keys: move the menu highlight, or the cursor in the direction that is "up",
	 * "left" ... on the screen at the current camera angle.
	 */
	private arrow(sx: number, sy: number): void {
		if (this.menu.open) { if (sy) { this.menu.move(sy); G.sfx('empty'); } return; }
		if (this.mode !== 'move' && this.mode !== 'target' && this.mode !== 'facing') { return; }
		// Screen up is the camera's view direction on the map; screen right is its right
		const yaw = this.yaw - 0.01;
		const dx = sx * Math.cos(yaw) + sy * Math.sin(yaw), dy = -sx * Math.sin(yaw) + sy * Math.cos(yaw);
		const [mx, my] = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
		if (this.mode === 'facing' && this.active) {
			this.setCursor(this.active.x + mx, this.active.y + my);
			return;
		}
		this.setCursor(this.cursor.x + mx, this.cursor.y + my);
	}

	/** Enter / click. */
	private confirm(): void {
		switch (this.mode) {
			case 'title':
				this.titleCard.destroy();
				G.sfx('door');
				this.startTurn();
				return;
			case 'over':
				this.scene.restart();
				return;
			case 'menu':
				this.menu.confirm();
				return;
			case 'move': {
				const r = this.reach.get(key(this.cursor.x, this.cursor.y));
				if (r && this.active && (r.x !== this.active.x || r.y !== this.active.y)) { void this.playerMove(r); }
				else { G.sfx('empty'); }
				return;
			}
			case 'target':
				if (this.targets.has(key(this.cursor.x, this.cursor.y))) { void this.playerAct(); }
				else { G.sfx('empty'); }
				return;
			case 'facing':
				this.finishTurn();
				return;
		}
	}

	/** Esc / right click: one step back. */
	private back(): void {
		if (this.mode === 'move' || this.mode === 'facing') { this.openMenu(); }
		else if (this.mode === 'target') { this.openAbilities(); }
		else if (this.mode === 'menu' && this.inAbilities) { this.openMenu(); }
	}

	/** Turns the camera by 90 degrees. */
	private rotate(dir: number): void {
		this.yawGoal += dir * Math.PI / 2;
		G.sfx('jump');
	}

	/** Sets the point the camera looks at to the middle of a tile. */
	private setFocus(x: number, y: number, now = false): void {
		this.focusGoal.x = (x + 0.5) * TILESIZE;
		this.focusGoal.y = (y + 0.5) * TILESIZE;
		this.focusGoal.z = this.field.inside(x, y) ? this.field.height(Math.floor(x), Math.floor(y)) : 0;
		if (now) { Object.assign(this.focus, this.focusGoal); }
	}

	/** Places the camera: orbiting the focus point at the current yaw, pitch and distance. */
	private updateCamera(dt: number): void {
		const k = 1 - Math.exp(-dt * 5);
		this.yaw += (this.yawGoal - this.yaw) * (1 - Math.exp(-dt * 8));
		this.focus.x += (this.focusGoal.x - this.focus.x) * k;
		this.focus.y += (this.focusGoal.y - this.focus.y) * k;
		this.focus.z += (this.focusGoal.z - this.focus.z) * k;
		// The camera looks along (-sin yaw, -cos yaw) on the map, so it stands behind the focus
		const flat = Math.cos(PITCH) * this.distance;
		const camera = this.diorama.camera;
		camera.setPosition(
			this.focus.x + Math.sin(this.yaw) * flat,
			this.focus.y + Math.cos(this.yaw) * flat,
			this.focus.z + Math.sin(PITCH) * this.distance - TILESIZE / 2
		);
		camera.setRotation(-PITCH, 0, this.yaw);
	}

	// ---------------------------------------------------------------- turns

	/** True while the ability list (not the main menu) is open. */
	private inAbilities = false;

	/** Finds the unit standing on a tile. */
	private unitAt(x: number, y: number): Unit | null {
		return this.units.find(u => u.alive && u.x === x && u.y === y) ?? null;
	}

	/** Clears all markers but the cursor. */
	private clearMarks(): void {
		for (const name of ['move', 'range', 'area', 'facing']) { this.marks.clear(name); }
	}

	/** Starts the turn of the next unit. */
	private startTurn(): void {
		const unit = this.active = nextTurn(this.units);
		unit.moved = unit.acted = false;
		this.pointer.alpha = 1;
		this.setFocus(unit.x, unit.y);
		this.setCursor(unit.x, unit.y);
		if (unit.team === 'ally') {
			G.sfx('pickup');
			this.openMenu();
		}
		else {
			this.mode = 'busy';
			this.menu.hide();
			this.say(`${unit.spec.name} ${unit.spec.job}'s turn`);
			this.time.delayedCall(600, () => { void this.enemyTurn(unit); });
		}
	}

	/** Opens the command menu of the active unit. */
	private openMenu(): void {
		const unit = this.active!;
		this.mode = 'menu';
		this.inAbilities = false;
		this.clearMarks();
		this.setCursor(unit.x, unit.y);
		this.say(`${unit.spec.name}'s turn - choose a command`);
		this.menu.show(unit.spec.name, [
			{ text: 'Move', disabled: unit.moved, action: () => this.startMove() },
			{ text: 'Act', disabled: unit.acted, action: () => this.openAbilities() },
			{ text: 'Wait', action: () => this.startFacing() }
		]);
	}

	/** Opens the list of abilities. */
	private openAbilities(): void {
		const unit = this.active!;
		this.mode = 'menu';
		this.inAbilities = true;
		this.clearMarks();
		this.setCursor(unit.x, unit.y);
		this.say('Choose an ability');
		this.menu.show('Act', unit.abilities.map(a => ({
			text: a.name, note: a.mp ? `${a.mp} MP` : undefined, disabled: a.mp > unit.mp,
			action: () => this.startTarget(a)
		})));
	}

	/** Shows where the active unit can go. */
	private startMove(): void {
		const unit = this.active!;
		this.mode = 'move';
		this.menu.hide();
		this.reach = reachable(unit, this.field, this.units);
		this.marks.set('move', this.reach.values(), MARK.MOVE, 0.6);
		this.say('Select a tile to move to');
	}

	/** Shows where an ability can be aimed. */
	private startTarget(ability: Ability): void {
		const unit = this.active!;
		this.mode = 'target';
		this.ability = ability;
		this.menu.hide();
		this.targets = targetTiles(unit, ability, this.field);
		this.marks.set('range', this.targets.values(), ability.kind === 'heal' ? MARK.HEAL : MARK.RANGE, 0.55);
		this.say(ability.text);
		// Start on the nearest unit in range of the other side (or a wounded friend)
		const wanted = [...this.targets.values()].map(t => this.unitAt(t.x, t.y))
			.filter((u): u is Unit => !!u && (ability.kind === 'heal' ? u.team === unit.team : u.team !== unit.team));
		const first = wanted[0];
		this.setCursor(first ? first.x : unit.x, first ? first.y : unit.y);
	}

	/** Lets the player pick the direction to face at the end of the turn. */
	private startFacing(): void {
		const unit = this.active!;
		this.mode = 'facing';
		this.menu.hide();
		this.clearMarks();
		this.marks.set('facing', DIRS.map(([dx, dy]) => ({ x: unit.x + dx, y: unit.y + dy })).filter(t => this.field.inside(t.x, t.y)), MARK.AREA, 0.45);
		this.say('Choose a direction to face, then confirm');
		const [dx, dy] = DIRS[unit.facing];
		this.setCursor(unit.x + dx, unit.y + dy);
	}

	/** Ends the turn of the active unit and starts the next one. */
	private finishTurn(): void {
		const unit = this.active!;
		endTurn(unit);
		this.clearMarks();
		this.menu.hide();
		this.active = null;
		if (!this.checkEnd()) { this.startTurn(); }
	}

	/** After moving or acting: back to the menu, or straight on to facing once both are done. */
	private afterAction(): void {
		const unit = this.active!;
		if (this.checkEnd()) { return; }
		if (!unit.alive) { this.finishTurn(); return; }
		if (unit.moved && unit.acted) { this.startFacing(); }
		else { this.openMenu(); }
	}

	/** Moves the active unit along a path picked by the player. */
	private async playerMove(to: Reach): Promise<void> {
		const unit = this.active!;
		this.mode = 'busy';
		this.clearMarks();
		this.say('');
		await this.walk(unit, to);
		unit.moved = true;
		this.afterAction();
	}

	/** Uses the aimed ability of the active unit. */
	private async playerAct(): Promise<void> {
		const unit = this.active!, ability = this.ability!;
		this.mode = 'busy';
		this.clearMarks();
		this.forecasts.forEach(t => t.setVisible(false));
		this.say(ability.name);
		await this.perform(unit, ability, this.cursor.x, this.cursor.y);
		unit.acted = true;
		this.afterAction();
	}

	/** Plays the turn of an enemy: plan, move, act, face. */
	private async enemyTurn(unit: Unit): Promise<void> {
		const plan = planTurn(unit, this.field, this.units);
		if (plan.move && (plan.move.x !== unit.x || plan.move.y !== unit.y)) {
			this.marks.set('move', reachable(unit, this.field, this.units).values(), MARK.MOVE, 0.4);
			await this.wait(350);
			this.clearMarks();
			await this.walk(unit, plan.move);
			unit.moved = true;
		}
		if (plan.ability) {
			this.marks.set('area', areaTiles(plan.ability, this.field, plan.tx, plan.ty).filter(t => this.field.walkable(t.x, t.y)), MARK.RANGE, 0.6);
			this.setCursor(plan.tx, plan.ty);
			this.say(`${unit.spec.name}: ${plan.ability.name}`);
			await this.wait(450);
			this.clearMarks();
			await this.perform(unit, plan.ability, plan.tx, plan.ty);
			unit.acted = true;
		}
		if (unit.alive) { unit.facing = plan.facing; }
		await this.wait(250);
		if (this.mode !== 'over') { this.finishTurn(); }
	}

	/** Ends the battle if one side is gone. @returns True if it ended. */
	private checkEnd(): boolean {
		if (this.mode === 'over') { return true; }
		const allies = this.units.some(u => u.alive && u.team === 'ally');
		const foes = this.units.some(u => u.alive && u.team === 'foe');
		if (allies && foes) { return false; }
		this.mode = 'over';
		this.menu.hide();
		this.clearMarks();
		this.marks.clear('cursor');
		this.pointer.alpha = 0;
		const w = this.scale.width, h = this.scale.height;
		this.add.rectangle(w / 2, h / 2, w, 170, 0x07060e, 0.7);
		this.add.text(w / 2, h / 2 - 30, foes ? 'DEFEAT' : 'VICTORY', {
			fontFamily: FONT, fontSize: '56px', color: foes ? '#ff8a7a' : '#f4e0a0', stroke: '#2a1a08', strokeThickness: 8
		}).setOrigin(0.5);
		label(this, w / 2, h / 2 + 36, foes ? 'The raiders hold the crossing. Click to try again.' : 'The crossing is free! Click to fight again.', 18).setOrigin(0.5);
		this.say('');
		G.sfx(foes ? 'boom' : 'pickup');
		if (!foes) { this.diorama.world.flash(0xfff0c0, 1, 0.6); }
		return true;
	}

	// ---------------------------------------------------------------- animation

	/** Resolves after a delay. */
	private wait(ms: number): Promise<void> {
		return new Promise(resolve => this.time.delayedCall(ms, resolve));
	}

	/** Runs a tween and resolves when it completes. */
	private tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
		return new Promise(resolve => this.tweens.add({ ...config, onComplete: () => resolve() }));
	}

	/**
	 * Walks a unit to a tile, step by step. Steps up or down a cliff are hops: the height
	 * is animated from the edge of one tile to the next with an arc on top, so the unit
	 * does not snap to the new floor.
	 */
	private async walk(unit: Unit, to: Reach): Promise<void> {
		const sprite = this.sprites.get(unit)!;
		for (const step of pathTo(to)) {
			unit.facing = faceTowards(unit.x, unit.y, step.x, step.y, unit.facing);
			const dx = step.x - unit.x, dy = step.y - unit.y;
			const climb = this.field.climb(unit.x, unit.y, dx, dy);
			const x0 = sprite.cx, y0 = sprite.cy, x1 = (step.x + 0.5) * TILESIZE, y1 = (step.y + 0.5) * TILESIZE;
			const z0 = this.field.height(unit.x, unit.y), z1 = this.field.height(step.x, step.y);
			const hop = Math.abs(climb) > 8;
			if (hop) { G.sfx('jump'); }
			const state = { t: 0 };
			await this.tween({
				targets: state, t: 1, duration: hop ? 300 : 190, ease: 'Linear',
				onUpdate: () => {
					const t = state.t;
					sprite.cx = x0 + (x1 - x0) * t;
					sprite.cy = y0 + (y1 - y0) * t;
					if (hop) {
						// Height along the hop: from start to end height, plus an arc
						const z = z0 + (z1 - z0) * t + Math.sin(t * Math.PI) * (Math.abs(climb) * 0.4 + 16);
						sprite.lift = z - this.diorama.world.getFloorHeight(sprite.cx, sprite.cy);
					}
				}
			});
			sprite.lift = 0;
			unit.x = step.x;
			unit.y = step.y;
			this.setFocus(unit.x, unit.y);
		}
	}

	/** Spawns a burst of sparks at a tile. */
	private sparks(x: number, y: number, count: number): void {
		const world = this.diorama.world;
		const z = this.field.height(x, y) + 20;
		for (let i = 0; i < count; i++) { world.spawnEntity(Spark, (x + 0.5) * TILESIZE, (y + 0.5) * TILESIZE, { z0: z }); }
	}

	/** Flies an effect sprite from one unit's tile to another tile, in an arc. */
	private async fly(from: Unit, tx: number, ty: number, frames: number[], arc: number, ms: number, light: { r: number; g: number; b: number } | null): Promise<void> {
		const fx = this.diorama.world.spawnEntity(Effect, (from.x + 0.5) * TILESIZE, (from.y + 0.5) * TILESIZE, { frames });
		if (light) { fx.light = { ...light, radius: 180 }; }
		const x0 = fx.cx, y0 = fx.cy, x1 = (tx + 0.5) * TILESIZE, y1 = (ty + 0.5) * TILESIZE;
		const z0 = this.field.height(from.x, from.y) + 36, z1 = this.field.height(tx, ty) + 28;
		const state = { t: 0 };
		await this.tween({
			targets: state, t: 1, duration: ms, ease: 'Linear',
			onUpdate: () => {
				const t = state.t;
				fx.cx = x0 + (x1 - x0) * t;
				fx.cy = y0 + (y1 - y0) * t;
				const z = z0 + (z1 - z0) * t + Math.sin(t * Math.PI) * arc;
				fx.lift = z - this.diorama.world.getFloorHeight(fx.cx, fx.cy);
			}
		});
		fx.kill();
	}

	/**
	 * Uses an ability: the animation of the user, the projectile, then hit or miss,
	 * damage or healing and the extra effects on every unit in the area.
	 */
	private async perform(user: Unit, ability: Ability, tx: number, ty: number): Promise<void> {
		const sprite = this.sprites.get(user)!;
		user.facing = faceTowards(user.x, user.y, tx, ty, user.facing);
		user.mp -= ability.mp;
		this.setFocus((user.x + tx) / 2, (user.y + ty) / 2);

		// Who is hit, decided before anything moves
		const hits = areaTiles(ability, this.field, tx, ty)
			.map(t => this.unitAt(t.x, t.y))
			.filter((u): u is Unit => !!u && (u !== user || ability.kind === 'heal'))
			.map(target => ({ target, f: forecast(user, ability, target, this.field) }));

		sprite.pose = 'strike';
		switch (ability.fx) {
			case 'melee': {
				const [dx, dy] = DIRS[user.facing];
				G.sfx('saw');
				await this.tween({ targets: sprite, cx: sprite.cx + dx * 18, cy: sprite.cy + dy * 18, duration: 110, yoyo: true, ease: 'Quad.easeOut' });
				break;
			}
			case 'arrow':
				G.sfx('shoot');
				await this.fly(user, tx, ty, [0], 40 + Math.abs(tx - user.x + ty - user.y) * 10, 380, null);
				break;
			case 'fire':
				G.sfx('missile');
				await this.wait(200);
				await this.fly(user, tx, ty, [1, 2], 90, 560, { r: 1.6, g: 0.8, b: 0.3 });
				G.sfx('boom');
				this.diorama.world.flash(0xff8030, 0.4, 0.5);
				for (const t of areaTiles(ability, this.field, tx, ty)) { if (this.field.walkable(t.x, t.y)) { this.sparks(t.x, t.y, 6); } }
				break;
			case 'hex':
				G.sfx('mg');
				await this.wait(150);
				await this.fly(user, tx, ty, [4], 20, 420, { r: 1.2, g: 0.3, b: 1.4 });
				this.sparks(tx, ty, 8);
				break;
			case 'heal': {
				G.sfx('pickup');
				await this.wait(200);
				const fx = this.diorama.world.spawnEntity(Effect, (tx + 0.5) * TILESIZE, (ty + 0.5) * TILESIZE, { frames: [3] });
				fx.light = { r: 0.4, g: 1.4, b: 1.0, radius: 160 };
				await this.tween({ targets: fx, lift: 90, alpha: 0, duration: 700 });
				fx.kill();
				break;
			}
		}
		sprite.pose = null;

		for (const { target, f } of hits) {
			const hitSprite = this.sprites.get(target)!;
			if (f.amount < 0) {
				target.hp = Math.min(target.spec.hp, target.hp - f.amount);
				this.popup(target, `+${-f.amount}`, '#8affc0');
				continue;
			}
			if (Math.random() * 100 >= f.hit) {
				this.popup(target, 'MISS', '#c8c0d8');
				G.sfx('empty');
				void this.tween({ targets: hitSprite, lift: 16, duration: 120, yoyo: true });
				continue;
			}
			this.damage(target, f.amount);
			if (target.alive && ability.effect === 'pin') {
				target.ct = 0;
				this.time.delayedCall(350, () => this.popup(target, 'PINNED', '#ffd040'));
			}
			if (target.alive && ability.effect === 'push') { await this.push(user, target); }
		}
		await this.wait(500);
		for (const { target } of hits) { if (!target.alive) { await this.fall(target); } }
	}

	/** Applies damage with a flash and the hurt pose. */
	private damage(target: Unit, amount: number): void {
		const sprite = this.sprites.get(target)!;
		target.hp = Math.max(0, target.hp - amount);
		this.popup(target, String(amount), '#ffffff');
		G.sfx(target.hp > 0 ? 'hit' : 'hurt');
		sprite.pose = 'hurt';
		sprite.tint = { r: 2, g: 0.6, b: 0.6 };
		this.time.delayedCall(260, () => {
			sprite.tint = { r: 1, g: 1, b: 1 };
			if (target.alive) { sprite.pose = null; }
		});
	}

	/** Removes a defeated unit: it fades and sinks. */
	private async fall(unit: Unit): Promise<void> {
		const sprite = this.sprites.get(unit)!;
		sprite.pose = 'hurt';
		this.sparks(unit.x, unit.y, 10);
		await this.tween({ targets: sprite, alpha: 0, lift: -20, duration: 600 });
		sprite.kill();
		unit.x = unit.y = -100; // Off the map: no longer blocks a tile
	}

	/**
	 * Knocks a unit back one tile, away from the attacker. A wall, a cliff face that is
	 * too high or another unit stops it (and hurts); a drop makes it fall, for damage that
	 * grows with the height.
	 */
	private async push(user: Unit, target: Unit): Promise<void> {
		const [dx, dy] = DIRS[faceTowards(user.x, user.y, target.x, target.y, user.facing)];
		const nx = target.x + dx, ny = target.y + dy;
		const sprite = this.sprites.get(target)!;
		const climb = this.field.walkable(nx, ny) ? this.field.climb(target.x, target.y, dx, dy) : Infinity;
		if (climb > 16 || this.unitAt(nx, ny)) {
			await this.tween({ targets: sprite, cx: sprite.cx + dx * 12, cy: sprite.cy + dy * 12, duration: 90, yoyo: true });
			this.time.delayedCall(300, () => this.damage(target, 6));
			return;
		}
		await this.walk(target, { x: nx, y: ny, cost: 1, from: { x: target.x, y: target.y, cost: 0, from: null } });
		const drop = -climb;
		if (drop > 32) {
			await this.wait(200);
			this.damage(target, Math.round(drop / 5));
			this.diorama.world.flash(0xffffff, 0.15, 0.3);
		}
		this.setFocus(this.active!.x, this.active!.y);
	}

	// ---------------------------------------------------------------- frame

	/** Camera, pointer, panels and overlays. */
	override update(_time: number, delta: number): void {
		const dt = Math.min(0.1, delta / 1000);
		if (this.mode === 'title') {
			// A slow orbit behind the title card
			this.yawGoal += dt * 0.15;
		}
		this.updateCamera(dt);

		const active = this.active;
		if (active && active.alive) {
			const s = this.sprites.get(active)!;
			this.pointer.cx = s.cx;
			this.pointer.cy = s.cy;
			this.pointer.alpha = this.mode === 'over' ? 0 : 1;
		}
		else { this.pointer.alpha = 0; }

		this.drawOverlay();
		this.updatePanels();
		this.updateForecast();
	}
}
