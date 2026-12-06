import * as Phaser from 'phaser';
import { Animation, type Entity, type PointLight, Timer } from 'phaser-diorama';
import { Explosion } from '../entities/Particles';
import { setupDiorama } from '../game';
import { DioramaScene } from '../scenes/DioramaScene';
import { createDerelictTextures, T, TEX } from './assets';
import { DerelictAudio } from './audio';
import {
	Brood, Corpse, Decor, Ember, FlamerPickup, Flame, Gib, Gore, Hatch, Husk, Keypad, Leaper, Lever, Marine, Matriarch, Pickup, Relic,
	Skitterer, Slate, Spitter, Torpedo, Usable
} from './entities';
import { BRIEFING, CONTROLS, LOGS, SUBTITLE, TITLE, VOX } from './lore';
import { buildDerelictMap, type Cell, type DerelictMap, TS } from './map';

/** The polled keys. */
type Keys = Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SHIFT' | 'SPACE', Phaser.Input.Keyboard.Key>;
/** Phases of the level. */
type State = 'title' | 'play' | 'read' | 'keypad' | 'dead' | 'won';

/** The breaker positions of the Litany of Waking: up, down, up, up. */
const LITANY = [true, false, true, true];
/** The vault cipher. */
const CIPHER = '7319';
/** Where the breakers start. */
const LEVER_START = [true, true, false, true];
/** Fog end and cull distance. */
const FOG_FAR = 470;
/** Range of the auspex, in pixels. */
const AUSPEX_RANGE = 720;
/** Auto-map pixels per tile. */
const MAP_SCALE = 6;
/** Storm rifle magazine size. */
const MAG = 30;

/**
 * @classdesc
 * "Derelict: Vigil of Ashes" - level 1, The Breach. A first person sci-fi horror shooter
 * in the corridors of a derelict pilgrim ship: an armoured marine against a brood of
 * alien hunters. Puzzles (a breaker litany, burnable biomass, a vault cipher spread over
 * logs), lore on data-slates, an auspex motion tracker, and an escape once the relic is
 * taken. Gore paints the deck: every kill writes blood tiles into the level with
 * `world.setTile()`.
 */
export class DerelictScene extends DioramaScene {
	keys!: Keys;
	state: State = 'title';
	map!: DerelictMap;
	player!: Marine;
	audio!: DerelictAudio;
	/** Screen shake strength, decays. */
	shake = 0;
	/** True once the relic was taken: the whole wreck hunts the player. */
	alarm = false;
	vaultOpen = false;
	powerOn = false;
	hasFlamer = false;
	hasRelic = false;

	health = 100;
	ammo = MAG;
	reserve = 120;
	fuel = 0;
	weapon: 'rifle' | 'flamer' = 'rifle';
	kills = 0;
	logsRead = new Set<number>();

	private brood: Brood[] = [];
	private hatches: Hatch[] = [];
	private usables: Usable[] = [];
	private levers: Lever[] = [];
	/** Steps to the player for every tile, -1 = unreachable. */
	private flow: number[][] = [];
	private flowTile = { x: -1, y: -1 };
	private readonly flowTimer = new Timer();
	private readonly fireTimer = new Timer();
	private readonly reloadTimer = new Timer();
	private reloading = false;
	private readonly flameSound = new Timer();
	private readonly ventTimer = new Timer(25);
	private readonly pingTimer = new Timer(1);
	private readonly voxTimer = new Timer();
	private readonly hurtTimer = new Timer();
	private readonly startTime = { t: 0 };
	private biomassHeat = 0;
	private biomassHinted = new Timer();
	private firstContact = false;
	private powerHinted = false;
	private flameCount = 0;
	private skipTitle = false;
	private seen: boolean[][] = [];
	private flashlight!: PointLight;
	private powerLights: PointLight[] = [];
	private code = '';
	private focus: Usable | null = null;
	private gunKick = 0;
	private gunFlash = new Timer();
	/** While running, the helmet lamp is dead. */
	private readonly lampOut = new Timer();
	private readonly heartTimer = new Timer();
	private readonly ambientScare = new Timer(20);
	private scaresDone = new Set<string>();
	/** Blood on the visor: blobs that run down and fade. */
	private splats: { x: number; y: number; r: number; a: number; drip: number }[] = [];
	private visor!: Phaser.GameObjects.Graphics;
	private vignette!: Phaser.GameObjects.Image;

	// HUD
	private gun!: Phaser.GameObjects.Image;
	private hpBar!: Phaser.GameObjects.Rectangle;
	private hpText!: Phaser.GameObjects.Text;
	private ammoText!: Phaser.GameObjects.Text;
	private objective!: Phaser.GameObjects.Text;
	private vox!: Phaser.GameObjects.Text;
	private promptText!: Phaser.GameObjects.Text;
	private banner!: Phaser.GameObjects.Text;
	private redness!: Phaser.GameObjects.Rectangle;
	private auspex!: Phaser.GameObjects.Graphics;
	private automap!: Phaser.GameObjects.Graphics;
	private panel!: Phaser.GameObjects.Container;
	private panelTitle!: Phaser.GameObjects.Text;
	private panelText!: Phaser.GameObjects.Text;
	private keypad!: Phaser.GameObjects.Container;
	private keypadDisplay!: Phaser.GameObjects.Text;

	constructor() {
		super('derelict');
	}

	init(data?: { play?: boolean }): void {
		this.skipTitle = !!data?.play;
	}

	create(): void {
		createDerelictTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: 78 });
		const world = diorama.world;
		this.audio = new DerelictAudio(this);
		this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.audio.stop());

		world.ambient = { r: 0.15, g: 0.13, b: 0.16 };
		world.clearColor = [0.004, 0.003, 0.004];
		world.cullDistance = FOG_FAR + TS;
		world.gravity = 5;
		diorama.renderer.setFog(0x010001, 40, FOG_FAR);
		world.backgroundAnims = { tiles: { [T.WARN - 1]: new Animation(null, 0.18, [3, 4, 5, 4, 3, 3]) } };

		// Reset all state: create() runs again on every restart
		Object.assign(this, {
			shake: 0, alarm: false, vaultOpen: false, powerOn: false, hasFlamer: false, hasRelic: false,
			health: 100, ammo: MAG, reserve: 120, fuel: 0, weapon: 'rifle', kills: 0, logsRead: new Set<number>(),
			brood: [], hatches: [], usables: [], levers: [], biomassHeat: 0, firstContact: false, powerHinted: false,
			code: '', focus: null, reloading: false, powerLights: [], flowTile: { x: -1, y: -1 }, scaresDone: new Set<string>(), splats: []
		});
		this.ventTimer.set(25);
		this.ambientScare.set(18);

		const map = this.map = buildDerelictMap();
		world.loadLevel(map.level);
		this.seen = map.solid.map(r => r.map(() => false));

		const center = (c: Cell, size: number): [number, number] => [(c.x + 0.5) * TS - size / 2, (c.y + 0.5) * TS - size / 2];
		this.player = world.spawnEntity(Marine, ...center(map.start, 22), { angle: map.startAngle });
		for (const s of map.spawns) {
			const c = { x: s.x, y: s.y };
			switch (s.kind) {
				case 'door': this.hatches.push(world.spawnEntity(Hatch, s.x * TS, s.y * TS)); break;
				case 'skitter': this.brood.push(world.spawnEntity(Skitterer, ...center(c, 24))); break;
				case 'spitter': this.brood.push(world.spawnEntity(Spitter, ...center(c, 26))); break;
				case 'husk': this.brood.push(world.spawnEntity(Husk, ...center(c, 24))); break;
				case 'leaper': this.brood.push(world.spawnEntity(Leaper, ...center(c, 22))); break;
				case 'slate': this.usables.push(world.spawnEntity(Slate, ...center(c, 24), { slot: s.id })); break;
				case 'lever': {
					const lever = world.spawnEntity(Lever, ...center(c, 24), { slot: s.id, up: LEVER_START[s.id ?? 0] });
					this.levers.push(lever);
					this.usables.push(lever);
					break;
				}
				case 'keypad': this.usables.push(world.spawnEntity(Keypad, ...center(c, 24))); break;
				case 'relic': this.usables.push(world.spawnEntity(Relic, ...center(c, 24))); break;
				case 'torpedo': this.usables.push(world.spawnEntity(Torpedo, ...center(c, 24))); break;
				case 'flamer': this.usables.push(world.spawnEntity(FlamerPickup, ...center(c, 24))); break;
				case 'ammo': case 'med': world.spawnEntity(Pickup, ...center(c, 24), { kind: s.kind }); break;
				case 'deadWarden': world.spawnEntity(Decor, ...center(c, 24), { frame: 9 }); break;
				case 'deadPilgrim': world.spawnEntity(Decor, ...center(c, 24), { frame: 10 }); break;
				case 'candle': world.spawnEntity(Decor, ...center(c, 24), { frame: 11 }); break;
			}
		}

		this.flashlight = { x: 0, y: 0, z: 0, radius: 0, r: 0, g: 0, b: 0 };
		world.lights.push(this.flashlight);

		this.createHud();

		const kb = this.input.keyboard!;
		this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT,SPACE') as Keys;
		kb.on('keydown', (e: KeyboardEvent) => this.onKey(e));
		this.input.on(Phaser.Input.Events.POINTER_DOWN, () => {
			if (this.state === 'title') { this.start(); }
			if (this.state === 'play') { diorama.requestMouseLock(); }
			else if (this.state === 'read') { this.closePanel(); }
		});

		this.state = 'title';
		this.banner.setText(`${TITLE}\n${SUBTITLE}\n\n${BRIEFING.join('\n')}\n\n${CONTROLS}\n\nClick or press Enter to begin`);
		if (this.skipTitle) { this.start(); }
	}

	// ------------------------------------------------------------------
	// HUD

	private createHud(): void {
		const w = this.scale.width, h = this.scale.height;
		const mono = 'monospace';
		const style = { fontFamily: mono, fontSize: '16px', color: '#d8d0b8', stroke: '#000', strokeThickness: 4 };

		this.gun = this.add.image(w / 2 + 70, h + 6, TEX.RIFLE, 0).setOrigin(0.5, 1).setScale(3.6);
		this.vignette = this.add.image(0, 0, TEX.VIGNETTE).setOrigin(0).setDisplaySize(w, h);
		this.visor = this.add.graphics();
		this.redness = this.add.rectangle(0, 0, w, h, 0xa00000, 0).setOrigin(0);

		// Crosshair
		const ch = this.add.graphics();
		ch.lineStyle(2, 0xd8d0b8, 0.7);
		ch.lineBetween(w / 2 - 10, h / 2, w / 2 - 4, h / 2); ch.lineBetween(w / 2 + 4, h / 2, w / 2 + 10, h / 2);
		ch.lineBetween(w / 2, h / 2 - 10, w / 2, h / 2 - 4); ch.lineBetween(w / 2, h / 2 + 4, w / 2, h / 2 + 10);

		// Vitals, bottom left next to the auspex
		this.add.text(170, h - 64, 'ARMOUR', { ...style, fontSize: '13px', color: '#a09880' });
		this.add.rectangle(170, h - 38, 184, 16, 0x000000, 0.6).setOrigin(0, 0.5).setStrokeStyle(2, 0x6a5a40);
		this.hpBar = this.add.rectangle(172, h - 38, 180, 12, 0xc8a020).setOrigin(0, 0.5);
		this.hpText = this.add.text(360, h - 38, '', style).setOrigin(0, 0.5);
		this.ammoText = this.add.text(w - 16, h - 14, '', { ...style, fontSize: '22px', align: 'right' }).setOrigin(1, 1);
		this.objective = this.add.text(14, 12, '', { ...style, fontSize: '15px', wordWrap: { width: 390 } });
		this.vox = this.add.text(w / 2, 110, '', { ...style, fontSize: '15px', color: '#9ae0a0', align: 'center', wordWrap: { width: 760 } }).setOrigin(0.5, 0);
		this.promptText = this.add.text(w / 2, h / 2 + 46, '', { ...style, color: '#ffe080' }).setOrigin(0.5, 0);
		this.auspex = this.add.graphics().setPosition(84, h - 84);
		this.automap = this.add.graphics()
			.setPosition(w - this.map.width * MAP_SCALE - 12, 12).setAlpha(0.85).setVisible(false);
		this.banner = this.add.text(w / 2, h / 2, '', {
			...style, fontSize: '16px', align: 'center', backgroundColor: '#000000c0', padding: { x: 24, y: 18 }
		}).setOrigin(0.5).setDepth(10);

		// The log reader
		const pw = 820, ph = 330;
		const bg = this.add.rectangle(0, 0, pw, ph, 0x050805, 0.94).setStrokeStyle(2, 0x4a8a50);
		this.panelTitle = this.add.text(-pw / 2 + 20, -ph / 2 + 16, '', { fontFamily: mono, fontSize: '16px', color: '#9aff9a' });
		this.panelText = this.add.text(-pw / 2 + 20, -ph / 2 + 50, '', { fontFamily: mono, fontSize: '15px', color: '#c8e8c0', lineSpacing: 4 });
		const close = this.add.text(pw / 2 - 20, ph / 2 - 14, '[E] close', { fontFamily: mono, fontSize: '13px', color: '#6aa06a' }).setOrigin(1, 1);
		this.panel = this.add.container(w / 2, h / 2, [bg, this.panelTitle, this.panelText, close]).setDepth(20).setVisible(false);

		// The vault keypad: type digits or click them
		const kbg = this.add.rectangle(0, 0, 260, 340, 0x101010, 0.96).setStrokeStyle(3, 0xa08030);
		this.keypadDisplay = this.add.text(0, -130, '', { fontFamily: mono, fontSize: '34px', color: '#ff5030', backgroundColor: '#200404', padding: { x: 12, y: 4 } }).setOrigin(0.5);
		const items: Phaser.GameObjects.GameObject[] = [kbg, this.keypadDisplay];
		const labels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'OK'];
		labels.forEach((l, i) => {
			const x = -70 + (i % 3) * 70, y = -60 + Math.floor(i / 3) * 56;
			const b = this.add.rectangle(x, y, 60, 46, 0x3a3420).setStrokeStyle(2, 0xa08030).setInteractive({ useHandCursor: true });
			b.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => this.keypadInput(l === 'C' ? 'Backspace' : l === 'OK' ? 'Enter' : l));
			items.push(b, this.add.text(x, y, l, { fontFamily: mono, fontSize: '20px', color: '#ffe0a0' }).setOrigin(0.5));
		});
		items.push(this.add.text(0, 160, 'Esc: step back', { fontFamily: mono, fontSize: '12px', color: '#8a7a50' }).setOrigin(0.5));
		this.keypad = this.add.container(w / 2, h / 2, items).setDepth(20).setVisible(false);
	}

	private say(text: string, seconds = 5): void {
		this.vox.setText(text);
		this.voxTimer.set(seconds);
	}

	private objectiveText(): string {
		if (this.hasRelic) { return 'OBJECTIVE: Return to the boarding torpedo (west). RUN.'; }
		if (this.vaultOpen) { return 'OBJECTIVE: Take the Relic Core from the reliquary.'; }
		if (this.biomassHeat < 0) { return 'OBJECTIVE: Open the reliquary vault. The cipher has four runes.'; }
		if (this.powerOn) { return this.hasFlamer ? 'OBJECTIVE: Reach the chapel-bridge at the end of the nave.' : 'OBJECTIVE: Reach the chapel-bridge. Find a way through the biomass.'; }
		return 'OBJECTIVE: The forward bulkhead is sealed. Restore power.';
	}

	// ------------------------------------------------------------------
	// Input

	private start(): void {
		if (this.state !== 'title') { return; }
		this.state = 'play';
		this.player.angle = this.map.startAngle;
		this.banner.setText('').setVisible(false);
		this.startTime.t = Timer.time;
		this.audio.startDrone();
		this.say(VOX.start, 7);
	}

	private onKey(e: KeyboardEvent): void {
		const key = e.key;
		if (this.state === 'title') {
			if (key === 'Enter' || key === ' ') { this.start(); }
			return;
		}
		if (this.state === 'dead' || this.state === 'won') {
			if (key === 'r' || key === 'R' || key === 'Enter') { this.scene.restart({ play: true }); }
			return;
		}
		if (this.state === 'read') {
			if (key === 'e' || key === 'E' || key === 'Escape' || key === 'Enter') { this.closePanel(); }
			return;
		}
		if (this.state === 'keypad') {
			this.keypadInput(key);
			return;
		}
		switch (key) {
			case 'e': case 'E': this.focus?.use(); break;
			case 'r': case 'R': this.reload(); break;
			case '1': this.selectWeapon('rifle'); break;
			case '2': this.selectWeapon('flamer'); break;
			case 'q': case 'Q': this.selectWeapon(this.weapon === 'rifle' ? 'flamer' : 'rifle'); break;
			case 'm': case 'M': this.automap.setVisible(!this.automap.visible); break;
		}
	}

	private selectWeapon(w: 'rifle' | 'flamer'): void {
		if (w === 'flamer' && !this.hasFlamer) { return; }
		this.weapon = w;
		this.reloading = false;
		this.gun.setTexture(w === 'rifle' ? TEX.RIFLE : TEX.FLAMER, 0);
		this.gunKick = 30;
	}

	private reload(): void {
		if (this.weapon !== 'rifle' || this.reloading || this.ammo === MAG || this.reserve <= 0) { return; }
		this.reloading = true;
		this.reloadTimer.set(1.5);
		this.audio.reload();
	}

	// ------------------------------------------------------------------
	// Weapons

	private fire(): void {
		if (this.fireTimer.delta() < 0 || this.reloading) { return; }
		if (this.weapon === 'rifle') {
			if (this.ammo <= 0) {
				this.fireTimer.set(0.3);
				this.audio.empty();
				this.reload();
				return;
			}
			this.fireTimer.set(0.11);
			this.ammo--;
			this.audio.rifle();
			this.gunKick = 14;
			this.gunFlash.set(0.05);
			this.shake = Math.max(this.shake, 0.15);
			this.diorama.world.flash(0xffb060, 0.07, 0.35);
			this.hitscan(this.player.angle + (Math.random() - 0.5) * 0.035, 13);
			this.noise(520);
			if (this.ammo === 0 && this.reserve > 0) { this.reload(); }
		}
		else {
			if (this.fuel <= 0) { this.fireTimer.set(0.3); this.audio.empty(); return; }
			this.fireTimer.set(0.045);
			this.fuel = Math.max(0, this.fuel - 0.55);
			const p = this.player, a = p.angle + (Math.random() - 0.5) * 0.16;
			const ox = p.pos.x + 11 - Math.sin(p.angle) * 14, oy = p.pos.y + 11 - Math.cos(p.angle) * 14;
			this.diorama.world.spawnEntity(Flame, ox - 5, oy - 5, { angle: a, z0: 18 + Math.random() * 6, glow: this.flameCount++ % 3 === 0 });
			this.gunKick = 4 + Math.random() * 3;
			this.gunFlash.set(0.06);
			if (this.flameSound.delta() > 0) { this.flameSound.set(0.1); this.audio.flame(); }
			this.burnAhead();
			this.noise(300);
		}
	}

	/** Bolt hitscan along the view: hits the first brood, door or wall. */
	private hitscan(angle: number, damage: number): void {
		const p = this.player, world = this.diorama.world;
		const ox = p.pos.x + 11, oy = p.pos.y + 11;
		const dx = -Math.sin(angle), dy = -Math.cos(angle);
		let hitD = 900, wallTile: Cell | null = null;
		for (let d = 6; d < 900; d += 5) {
			const tx = Math.floor((ox + dx * d) / TS), ty = Math.floor((oy + dy * d) / TS);
			if (this.map.solid[ty]?.[tx] !== false) { hitD = d; wallTile = { x: tx, y: ty }; break; }
		}
		// Slab test of a ray against an axis aligned box
		const slab = (x: number, y: number, w: number, h: number): number => {
			let t0 = 0, t1 = hitD;
			for (const [o, dd, lo, hi] of [[ox, dx, x, x + w], [oy, dy, y, y + h]] as const) {
				if (Math.abs(dd) < 1e-6) { if (o < lo || o > hi) { return -1; } continue; }
				let a = (lo - o) / dd, b = (hi - o) / dd;
				if (a > b) { [a, b] = [b, a]; }
				t0 = Math.max(t0, a); t1 = Math.min(t1, b);
				if (t0 > t1) { return -1; }
			}
			return t0;
		};
		for (const h of this.hatches) {
			if (!h.blocking) { continue; }
			const t = slab(h.pos.x, h.pos.y, h.size.x, h.size.y);
			if (t >= 0 && t < hitD) { hitD = t; wallTile = null; }
		}
		let target: Brood | null = null;
		for (const b of this.brood) {
			if (b._killed) { continue; }
			const t = slab(b.pos.x - 4, b.pos.y - 4, b.size.x + 8, b.size.y + 8);
			if (t >= 0 && t < hitD) { hitD = t; target = b; }
		}
		const hx = ox + dx * hitD, hy = oy + dy * hitD;
		if (target) {
			this.spray(hx, hy, 22 + Math.random() * 10, dx, dy, 10);
			target.receiveDamage(damage, p);
			this.audio.splat();
			// Blood sprays on through: onto the deck and the wall behind
			if (Math.random() < 0.15) { this.paintWalls(hx + dx * 30, hy + dy * 30, 0.5); }
			return;
		}
		const back = Math.max(2, hitD - 6);
		for (let i = 0; i < 3; i++) { world.spawnEntity(Ember, ox + dx * back, oy + dy * back, { z0: 26 + this.player.pitch * hitD * 0.5 }); }
		if (Math.random() < 0.3) { this.audio.ricochet(); }
		if (wallTile && this.map.biomass.some(b => b.x === wallTile!.x && b.y === wallTile!.y)) {
			this.bleed(hx, hy, 24, 3);
			if (this.biomassHinted.delta() > 0) {
				this.biomassHinted.set(8);
				this.say(this.hasFlamer ? 'The bolts only feed it. Use the flamer (2).' : VOX.biomassNoFire, 5);
			}
		}
	}

	/** Flamer against the biomass: enough heat burns it away. */
	private burnAhead(): void {
		if (this.biomassHeat < 0) { return; }
		const p = this.player;
		for (const d of [40, 80, 120]) {
			const tx = Math.floor((p.pos.x + 11 - Math.sin(p.angle) * d) / TS);
			const ty = Math.floor((p.pos.y + 11 - Math.cos(p.angle) * d) / TS);
			if (this.map.biomass.some(b => b.x === tx && b.y === ty)) {
				this.biomassHeat += Math.max(0.045, this.diorama.tick);
				this.shake = Math.max(this.shake, 0.12);
				if (this.biomassHeat > 1.5) { this.burnBiomass(); }
				return;
			}
		}
	}

	private burnBiomass(): void {
		const world = this.diorama.world;
		this.biomassHeat = -1;
		for (const b of this.map.biomass) {
			world.carve(b.x, b.y, T.REMAINS, T.CEILING);
			this.map.solid[b.y][b.x] = false;
			for (let i = 0; i < 3; i++) {
				world.spawnEntity(Explosion, (b.x + Math.random()) * TS, (b.y + Math.random()) * TS, { z0: 10 + Math.random() * 30 });
			}
			this.bleed((b.x + 0.5) * TS, (b.y + 0.5) * TS, 30, 6);
		}
		world.flash(0xff6020, 0.8, 0.8);
		this.audio.screech(true);
		this.shake = 0.8;
		this.say(VOX.biomassBurn, 4);
		this.flowTile.x = -1;
	}

	/** Gunfire wakes the brood within `radius`. */
	private noise(radius: number): void {
		const p = this.player;
		for (const b of this.brood) {
			if (!b.awake && !b._killed && Math.hypot(b.cx - p.pos.x, b.cy - p.pos.y) < radius) { b.wake(); }
		}
	}

	// ------------------------------------------------------------------
	// Blood and death

	/** Sprays blood drops at a position. */
	bleed(x: number, y: number, z: number, count: number): void {
		const world = this.diorama.world;
		for (let i = 0; i < count * 4; i++) { world.spawnEntity(Gore, x, y, { z0: z + Math.random() * 14 }); }
		// Close by, it sprays the visor
		const p = this.player;
		const d = Math.hypot(x - p.pos.x - 11, y - p.pos.y - 11);
		if (d < 80 && count > 3) { this.splatter(Math.min(3, count >> 2)); }
	}

	/**
	 * Arterial spray: a jet of tiny drops flying on in the direction of the shot.
	 *
	 * @param dx - Direction on the map (unit vector).
	 * @param dy - Direction on the map (unit vector).
	 */
	spray(x: number, y: number, z: number, dx: number, dy: number, n: number): void {
		const world = this.diorama.world;
		for (let i = 0; i < n; i++) {
			const g = world.spawnEntity(Gore, x, y, { z0: z + Math.random() * 8 });
			const sp = 160 + Math.random() * 220;
			g.vel.x = dx * sp + (Math.random() - 0.5) * 120;
			g.vel.y = dy * sp + (Math.random() - 0.5) * 120;
			g.vel.z = 0.5 + Math.random() * 2;
		}
	}

	/** One drop falling straight down, e.g. from a bloody ceiling or a wounded brood. */
	drip(x: number, y: number, z: number): void {
		const g = this.diorama.world.spawnEntity(Gore, x, y, { z0: z });
		g.vel.x = g.vel.y = g.vel.z = 0;
	}

	/** Blood drips from the stained ceilings around the player. */
	private ceilingDrips(): void {
		if (Math.random() > 0.35) { return; }
		const ceil = this.diorama.world.getMapByName('ceiling');
		const p = this.player;
		const tx = Math.floor((p.pos.x + 11) / TS) + Math.floor(Math.random() * 7) - 3;
		const ty = Math.floor((p.pos.y + 11) / TS) + Math.floor(Math.random() * 7) - 3;
		if (ceil?.data[ty]?.[tx] !== T.CEIL_BLOOD) { return; }
		const x = (tx + 0.3 + Math.random() * 0.4) * TS, y = (ty + 0.3 + Math.random() * 0.4) * TS;
		this.drip(x, y, this.diorama.world.getCeilingHeight(x, y) - 4);
	}

	/** Throws chunks of meat and bone. */
	gib(x: number, y: number, count: number): void {
		const world = this.diorama.world;
		for (let i = 0; i < count; i++) { world.spawnEntity(Gib, x, y, { z0: 14 + Math.random() * 16 }); }
	}

	/** Blood on the visor. */
	splatter(n: number): void {
		const w = this.scale.width, h = this.scale.height;
		for (let i = 0; i < n; i++) {
			this.splats.push({
				x: Math.random() * w, y: Math.random() * h * 0.8,
				r: 5 + Math.random() * 16, a: 0.85, drip: 0
			});
		}
		if (this.splats.length > 16) { this.splats.splice(0, this.splats.length - 16); }
	}

	/** Smears blood on the walls around a map position. */
	private paintWalls(x: number, y: number, chance: number): void {
		const world = this.diorama.world, walls = world.getMapByName('walls');
		if (!walls) { return; }
		const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
		for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
			if (Math.random() > chance) { continue; }
			const cur = walls.data[ty + dy]?.[tx + dx];
			const plain = [T.WALL, T.WALL_VENT, T.WALL_PIPES, T.WALL_STENCIL, T.WALL_CABLES] as number[];
			const gothic = [T.GOTHIC, T.GOTHIC_GLASS, T.GOTHIC_SAINT] as number[];
			const bloody = [T.CLAW, T.WALL_BLOOD, T.WALL_BLOOD2, T.WALL_GUTS];
			const next = plain.includes(cur) ? bloody[Math.floor(Math.random() * bloody.length)] : gothic.includes(cur) ? T.GOTHIC_BLOOD : 0;
			if (next) { world.setTile('walls', tx + dx, ty + dy, next); }
		}
	}

	/**
	 * A jump scare beat: shakes the view, a sting for the big ones.
	 *
	 * @param strength - 0..1.
	 */
	scare(strength: number): void {
		this.shake = Math.max(this.shake, strength);
		if (strength >= 0.5) { this.audio.sting(); }
	}

	/** Paints blood onto the deck around a tile position. */
	private paintBlood(x: number, y: number, heavy: boolean): void {
		const world = this.diorama.world;
		const floor = world.getMapByName('floor');
		if (!floor) { return; }
		const paint = (tx: number, ty: number, tile: number): void => {
			const cur = floor.data[ty]?.[tx];
			const plain = [T.FLOOR, T.GRATE, T.FLOOR_DIAMOND, T.FLOOR_CRACKED, T.FLOOR_HAZARD, T.FLOOR_HATCH] as number[];
			if (plain.includes(cur) || (cur === T.BLOOD && tile === T.GORE)) { world.setTile('floor', tx, ty, plain.includes(cur) && Math.random() < 0.5 ? T.TRAIL : tile); }
		};
		const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
		paint(tx, ty, heavy ? T.GORE : T.BLOOD);
		if (heavy) {
			const d = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)];
			paint(tx + d[0], ty + d[1], T.BLOOD);
		}
	}

	broodDied(b: Brood, _from?: Entity): void {
		const world = this.diorama.world;
		this.kills++;
		const big = b instanceof Matriarch;
		this.bleed(b.cx, b.cy, 20, big ? 40 : 14);
		// The body keeps pumping for a moment
		const cx = b.cx, cy = b.cy;
		this.time.addEvent({
			delay: 120, repeat: big ? 20 : 8, callback: () => {
				const a = Math.random() * Math.PI * 2;
				this.spray(cx, cy, 6, Math.cos(a) * 0.4, Math.sin(a) * 0.4, 4);
			}
		});
		if (big || Math.random() < 0.35) { this.paintBlood(b.cx, b.cy, false); }
		this.paintWalls(b.cx, b.cy, big ? 1 : 0.6);
		this.gib(b.cx, b.cy, big ? 24 : 5 + Math.floor(Math.random() * 5));
		const sheet = big ? 'mother' : b instanceof Spitter ? 'spitter' : b instanceof Husk ? 'husk' : b instanceof Leaper ? 'leaper' : 'skitter';
		world.spawnEntity(Corpse, b.cx, b.cy, { frame: b.corpseFrame, sheet });
		if (big) {
			world.flash(0xff2000, 1, 0.6);
			this.shake = 1;
			this.audio.screech(true);
			this.say('The Matriarch falls, screaming. The brood falters - for now.', 5);
		}
		else if (Math.random() < 0.5) { this.audio.screech(); }
	}

	broodAwoke(_b: Brood): void {
		if (!this.firstContact) {
			this.firstContact = true;
			this.say(VOX.firstContact, 4);
		}
	}

	/** True if a living brood is within `r` of the point. */
	broodNear(x: number, y: number, r: number): boolean {
		return this.brood.some(b => !b._killed && b.awake && Math.hypot(b.cx - x, b.cy - y) < r);
	}

	hurtPlayer(amount: number, _from: Entity): void {
		if (this.state !== 'play') { return; }
		this.health -= amount;
		this.hurtTimer.set(0.35);
		this.shake = Math.max(this.shake, 0.5);
		this.audio.hurt();
		const p = this.player;
		this.bleed(p.pos.x + 11, p.pos.y + 11, 30, 3);
		this.splatter(amount > 12 ? 2 : 1);
		if (this.health <= 0) {
			this.health = 0;
			this.state = 'dead';
			this.diorama.view.setTint(0xff4040);
			this.banner.setVisible(true).setText(
				'BROTHER-SERGEANT VARRO HAS FALLEN\n\nThe Vigil keeps another soul.\n\n' +
				`Brood purged: ${this.kills}\n\nPress R to try again`
			);
		}
	}

	/** Spawns `n` skitterers on the free tiles around a point (the Matriarch's brood). */
	spawnBroodNear(x: number, y: number, n: number): void {
		const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
		for (let i = 0, tries = 0; i < n && tries < 20; tries++) {
			const cx = tx + Math.floor(Math.random() * 5) - 2, cy = ty + Math.floor(Math.random() * 5) - 2;
			if (this.map.solid[cy]?.[cx] !== false) { continue; }
			this.spawnBrood(Skitterer, { x: cx, y: cy }, true);
			i++;
		}
	}

	private spawnBrood(type: typeof Skitterer | typeof Spitter | typeof Matriarch, c: Cell, awake: boolean): Brood {
		const size = type === Matriarch ? 40 : 26;
		const b = this.diorama.world.spawnEntity(type, (c.x + 0.5) * TS - size / 2, (c.y + 0.5) * TS - size / 2);
		this.brood.push(b);
		if (awake) { b.wake(); }
		return b;
	}

	// ------------------------------------------------------------------
	// Puzzles and items

	readLog(slate: Slate): void {
		const log = LOGS[slate.slot];
		slate.read = true;
		this.logsRead.add(slate.slot);
		this.state = 'read';
		this.panelTitle.setText(log.title);
		this.panelText.setText(log.text);
		this.panel.setVisible(true);
		this.audio.beep();
	}

	private closePanel(): void {
		this.panel.setVisible(false);
		this.state = 'play';
	}

	throwLever(lever: Lever): void {
		lever.set(!lever.up);
		this.audio.lever();
		if (this.powerOn) { return; }
		const state = this.levers.map(l => l.up);
		if (state.every((u, i) => u === LITANY[i])) {
			this.restorePower();
			return;
		}
		// Every breaker against the litany: the relay trips and they all drop back
		if (state.every((u, i) => u !== LITANY[i])) {
			this.audio.zap();
			this.diorama.world.flash(0x80a0ff, 0.3, 0.6);
			this.hurtPlayer(5, lever);
			for (const l of this.levers) { l.set(LEVER_START[l.slot]); }
			this.say(VOX.leverWrong, 4);
		}
	}

	private restorePower(): void {
		const world = this.diorama.world;
		const d = this.map.powerDoor;
		this.powerOn = true;
		world.carve(d.x, d.y, T.GRATE, T.CEILING);
		this.map.solid[d.y][d.x] = false;
		this.flowTile.x = -1;
		world.ambient = { r: 0.24, g: 0.21, b: 0.21 };
		world.flash(0xffe0a0, 0.6, 0.6);
		for (const [x, y] of [[13, 14], [26, 14], [13, 4], [13, 23]]) {
			const l = { x: (x + 0.5) * TS, y: (y + 0.5) * TS, z: 56, radius: 300, r: 0.7, g: 0.62, b: 0.45 };
			world.lights.push(l);
			this.powerLights.push(l);
		}
		this.audio.door();
		this.audio.beep();
		this.say(VOX.power, 5);
		// The noise of the bulkhead wakes the nave
		for (const b of this.brood) { if (b.cx > 20 * TS && b.cx < 33 * TS && b.cy > 12 * TS) { b.wake(); } }
	}

	openKeypad(): void {
		if (this.vaultOpen) { return; }
		this.state = 'keypad';
		this.code = '';
		this.keypadDisplay.setText('____').setColor('#ff5030');
		this.keypad.setVisible(true);
		this.audio.beep();
	}

	private keypadInput(key: string): void {
		if (this.state !== 'keypad') { return; }
		if (key === 'Escape' || key === 'e' || key === 'E') {
			this.keypad.setVisible(false);
			this.state = 'play';
			return;
		}
		if (key === 'Backspace') { this.code = this.code.slice(0, -1); }
		else if (/^[0-9]$/.test(key) && this.code.length < 4) { this.code += key; this.audio.beep(); }
		else if (key === 'Enter') {
			if (this.code === CIPHER) {
				this.keypadDisplay.setText(CIPHER).setColor('#60ff60');
				this.audio.beep();
				this.time.delayedCall(500, () => {
					this.keypad.setVisible(false);
					this.state = 'play';
					this.openVault();
				});
				return;
			}
			this.audio.beep(false);
			this.code = '';
			this.keypadDisplay.setText('DENY');
			this.time.delayedCall(600, () => this.keypadDisplay.setText('____'));
			return;
		}
		this.keypadDisplay.setText(this.code.padEnd(4, '_'));
	}

	private openVault(): void {
		const world = this.diorama.world;
		const d = this.map.vaultDoor;
		this.vaultOpen = true;
		world.carve(d.x, d.y, T.GRATE, T.CEILING);
		this.map.solid[d.y][d.x] = false;
		this.flowTile.x = -1;
		world.flash(0x60a0ff, 0.6, 0.5);
		this.audio.door();
		this.say(VOX.vault, 4);
	}

	takeRelic(relic: Relic): void {
		relic.kill();
		this.usables = this.usables.filter(u => u !== relic);
		this.hasRelic = true;
		this.alarm = true;
		const world = this.diorama.world;
		world.flash(0x4080ff, 1.2, 1.2);
		this.audio.alarm();
		this.audio.pickup();
		this.shake = 0.7;
		this.say(VOX.relic, 6);
		this.ventTimer.set(2);
		this.time.delayedCall(2500, () => {
			if (this.state !== 'play') { return; }
			this.spawnBrood(Matriarch, this.map.motherAt, true);
			this.audio.screech(true);
			this.shake = 1;
			world.flash(0xff2000, 0.6, 0.5);
			this.say(VOX.mother, 6);
		});
	}

	useTorpedo(): void {
		if (this.hasRelic) { this.win(); }
		else { this.say(VOX.extractNoRelic, 4); }
	}

	takeFlamer(f: FlamerPickup): void {
		f.kill();
		this.usables = this.usables.filter(u => u !== f);
		this.hasFlamer = true;
		this.fuel = 100;
		this.audio.pickup();
		this.say(VOX.flamer, 5);
		this.selectWeapon('flamer');
	}

	pickup(item: Pickup): boolean {
		if (item.kind === 'med') {
			if (this.health >= 100) { return false; }
			this.health = Math.min(100, this.health + 45);
			this.say('Medi-pack: armour sealant and stimms. +45', 3);
		}
		else {
			this.reserve = Math.min(300, this.reserve + 60);
			if (this.hasFlamer) { this.fuel = Math.min(150, this.fuel + 40); }
			this.say(this.hasFlamer ? 'Bolt magazines and promethium.' : 'Bolt magazines. +60', 3);
		}
		this.audio.pickup();
		return true;
	}

	private win(): void {
		if (this.state !== 'play') { return; }
		this.state = 'won';
		this.diorama.world.flash(0xffffff, 1.5, 1.2);
		this.audio.boom();
		const secs = Math.round(Timer.time - this.startTime.t);
		this.banner.setVisible(true).setText(
			'RELIC CORE RECOVERED\n\n' +
			'The torpedo tears itself free of the Vigil. Behind you, a thousand\n' +
			'voices scream into the void - and something answers from deeper inside.\n\n' +
			`Time ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}    Brood purged ${this.kills}    ` +
			`Logs ${this.logsRead.size}/${LOGS.length}    Armour ${Math.round(this.health)}%\n\n` +
			'NEXT: II. THE CHOIR DECKS\n\nPress R to play again'
		);
	}

	// ------------------------------------------------------------------
	// AI support

	/** Breadth first search from the player's tile over the open tiles. */
	private updateFlow(): void {
		const p = this.player;
		const tx = Math.floor((p.pos.x + 11) / TS), ty = Math.floor((p.pos.y + 11) / TS);
		if (tx === this.flowTile.x && ty === this.flowTile.y && this.flowTimer.delta() < 0) { return; }
		this.flowTile = { x: tx, y: ty };
		this.flowTimer.set(0.5);
		const solid = this.map.solid;
		const steps = solid.map(r => r.map(() => -1));
		steps[ty][tx] = 0;
		const q: Cell[] = [{ x: tx, y: ty }];
		for (let i = 0; i < q.length; i++) {
			const c = q[i];
			for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
				const x = c.x + dx, y = c.y + dy;
				if (solid[y]?.[x] === false && steps[y][x] < 0) { steps[y][x] = steps[c.y][c.x] + 1; q.push({ x, y }); }
			}
		}
		this.flow = steps;
	}

	/**
	 * The next waypoint towards the player from a map position: the center of the
	 * neighbouring tile one step closer. true = same tile (go straight), null = no path.
	 */
	flowNext(x: number, y: number): { x: number; y: number } | true | null {
		const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
		const here = this.flow[ty]?.[tx] ?? -1;
		if (here < 0) { return null; }
		if (here <= 1) { return true; }
		let best: [number, number] | null = null;
		for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
			if (this.flow[ty + dy]?.[tx + dx] === here - 1) { best = [dx, dy]; break; }
		}
		if (!best) { return null; }
		// Also look one more step ahead: cut corners when the next two steps go straight on
		return { x: (tx + best[0] + 0.5) * TS, y: (ty + best[1] + 0.5) * TS };
	}

	/** Brood crawls out of the ducts: rarely while the wreck sleeps, in waves once the relic sings. */
	private vents(): void {
		if (this.ventTimer.delta() < 0) { return; }
		const alive = this.brood.filter(b => !b._killed).length;
		this.ventTimer.set(this.alarm ? 3.2 : 22);
		if (alive >= (this.alarm ? 18 : 10)) { return; }
		const p = this.player;
		const options = this.map.vents.filter(v => {
			const d = Math.hypot((v.x + 0.5) * TS - p.pos.x, (v.y + 0.5) * TS - p.pos.y);
			return d > 380 && d < 1400 && (this.flow[v.y]?.[v.x] ?? -1) >= 0;
		});
		if (!options.length) { return; }
		const v = options[Math.floor(Math.random() * options.length)];
		const n = this.alarm ? 2 : 1;
		for (let i = 0; i < n; i++) {
			this.spawnBrood(this.alarm && Math.random() < 0.25 ? Spitter : Skitterer, v, this.alarm);
		}
	}

	// ------------------------------------------------------------------
	// Frame

	override update(): void {
		const d = this.diorama, tick = d.tick, p = this.player;
		this.brood = this.brood.filter(b => !b._killed);

		if (this.state === 'play') {
			this.updateFlow();
			this.vents();
			const firing = this.keys.SPACE.isDown || (this.input.activePointer.isDown && this.input.activePointer.leftButtonDown() && !!this.input.mouse?.locked);
			if (firing) { this.fire(); }
			if (this.reloading && this.reloadTimer.delta() >= 0) {
				const n = Math.min(MAG - this.ammo, this.reserve);
				this.ammo += n;
				this.reserve -= n;
				this.reloading = false;
			}
			// The objective nags the player towards engineering once they find the sealed door
			const tx = Math.floor((p.pos.x + 11) / TS), ty = Math.floor((p.pos.y + 11) / TS);
			if (!this.powerOn && !this.powerHinted && tx >= 17 && ty === 14) { this.powerHinted = true; this.say(VOX.powerHint, 5); }
			const ex = this.map.extraction;
			if (this.hasRelic && tx >= ex.x1 && tx <= ex.x2 && ty >= ex.y1 && ty <= ex.y2) { this.win(); }
			this.updateFocus();
			this.updateSeen(tx, ty);
			this.scripted(tx, ty);
			this.ceilingDrips();
			this.dread();
		}

		// The escape: the deck pulses red
		if (this.alarm && this.state === 'play') {
			const k = 0.5 + Math.sin(Timer.time * 5) * 0.5;
			d.world.ambient = { r: 0.38 + k * 0.25, g: 0.24, b: 0.24 };
		}

		this.shake = Math.max(0, this.shake - tick * 2.2);

		// Helmet lamp: a light a little ahead of the eyes
		const cam = d.camera.position;
		const f = this.flashlight;
		f.x = cam[0] - Math.sin(p.angle) * 34;
		f.y = cam[2] - Math.cos(p.angle) * 34;
		f.z = cam[1] + TS / 2 + 4;
		const near = this.nearestAwake();
		const flick = this.lampOut.delta() < 0 ? 0 : Math.random() < (near < 300 ? 0.05 : 0.006) ? 0.25 : 1;
		f.radius = 300 * flick;
		f.r = 0.95 * flick; f.g = 0.92 * flick; f.b = 0.8 * flick;

		this.updateHud();
	}

	/** Distance to the nearest hunting brood. */
	private nearestAwake(): number {
		const p = this.player;
		let n = Infinity;
		for (const b of this.brood) {
			if (b.awake && !b._killed) { n = Math.min(n, Math.hypot(b.cx - p.pos.x - 11, b.cy - p.pos.y - 11)); }
		}
		return n;
	}

	/** The heartbeat, and random noises from the dark. */
	private dread(): void {
		const near = this.nearestAwake();
		if (near < 380 && this.heartTimer.delta() >= 0) {
			const k = 1 - near / 380;
			this.heartTimer.set(1.1 - k * 0.65);
			this.audio.heartbeat(0.12 + k * 0.3);
		}
		if (this.ambientScare.delta() >= 0) {
			this.ambientScare.set(14 + Math.random() * 22);
			const r = Math.random();
			if (r < 0.2) { this.audio.bang(); this.shake = Math.max(this.shake, 0.25); }
			else if (r < 0.4) { this.audio.scream(); }
			else if (r < 0.6) { this.audio.whisper(); }
			else if (r < 0.8) { this.audio.scratch(); }
			else {
				// The helmet lamp dies for a moment
				this.lampOut.set(0.6 + Math.random() * 0.8);
				this.audio.zap();
			}
		}
	}

	/** Scripted scares, once each, when the player walks into their area. */
	private scripted(tx: number, ty: number): void {
		for (const sc of this.map.scares) {
			if (this.scaresDone.has(sc.id) || tx < sc.x1 || tx > sc.x2 || ty < sc.y1 || ty > sc.y2) { continue; }
			this.scaresDone.add(sc.id);
			switch (sc.id) {
				case 'lightsOut':
					this.lampOut.set(1.8);
					this.audio.zap();
					this.time.delayedCall(700, () => this.audio.bang());
					this.time.delayedCall(1300, () => this.audio.whisper());
					this.say('Your helmet lamp dies. Something in the dark is breathing.', 4);
					break;
				case 'scratch':
					this.audio.scratch();
					this.time.delayedCall(600, () => this.audio.scratch());
					this.say('Scratching. Above you. In the ceiling.', 4);
					break;
				case 'scream':
					this.audio.scream();
					this.say('VOX - ...is anyone... they are in the walls... they wear our dead... <static>', 6);
					break;
				case 'nest':
					this.audio.sting();
					this.audio.whisper();
					this.say('The walls are breathing. Some of them have faces.', 5);
					break;
				case 'chapel':
					this.lampOut.set(1.2);
					this.audio.bang();
					this.time.delayedCall(900, () => this.audio.scream());
					this.say('The candles gutter. The bodies on the pews... did that one move?', 5);
					break;
				case 'quarters':
					this.audio.whisper();
					this.say('Bunks. Hundreds of them. Every one of them torn open from the inside.', 5);
					break;
			}
		}
	}

	/** The usable thing in front of the player, for the [E] prompt. */
	private updateFocus(): void {
		const p = this.player;
		const px = p.pos.x + 11, py = p.pos.y + 11;
		let best: Usable | null = null, bestD = 90;
		for (const u of this.usables) {
			if (u._killed) { continue; }
			const ux = u.pos.x + 12, uy = u.pos.y + 12;
			const dist = Math.hypot(ux - px, uy - py);
			if (dist > bestD) { continue; }
			const a = Math.atan2(-(ux - px), -(uy - py));
			const diff = Math.abs(Phaser.Math.Angle.Wrap(a - p.angle));
			if (diff < 0.9 || dist < 34) { best = u; bestD = dist; }
		}
		this.focus = best;
	}

	private updateSeen(tx: number, ty: number): void {
		for (let y = ty - 2; y <= ty + 2; y++) {
			for (let x = tx - 2; x <= tx + 2; x++) {
				if (this.seen[y]?.[x] !== undefined) { this.seen[y][x] = true; }
			}
		}
	}

	private updateHud(): void {
		const tick = this.diorama.tick, p = this.player;
		// Weapon: bob, kick, flash frame
		this.gunKick *= Math.max(0, 1 - tick * 14);
		const bob = p.moving ? Math.sin(p.bob) : 0;
		const w = this.scale.width, h = this.scale.height;
		this.gun.setPosition(w / 2 + 70 + bob * 8, h + 6 + Math.abs(bob) * 6 + this.gunKick + (this.reloading ? 120 : 0));
		this.gun.setFrame(this.gunFlash.delta() < 0 ? 1 : 0);
		this.gun.setVisible(this.state !== 'title' && this.state !== 'won');

		const hp = Math.max(0, this.health) / 100;
		this.hpBar.setScale(hp, 1).setFillStyle(hp < 0.3 ? 0xd02010 : 0xc8a020);
		this.hpText.setText(`${Math.ceil(Math.max(0, this.health))}%`);
		this.ammoText.setText(this.weapon === 'rifle'
			? `STORM RIFLE\n${this.reloading ? 'RELOADING' : `${this.ammo} / ${this.reserve}`}`
			: `FLAMER\nFUEL ${Math.ceil(this.fuel)}`);
		this.objective.setText(this.state === 'title' ? '' : this.objectiveText());
		if (this.voxTimer.delta() >= 0) { this.vox.setText(''); }
		this.promptText.setText(this.state === 'play' && this.focus ? `[E] ${this.focus.prompt()}` : '');

		// Damage: red overlay, and a pulse when armour is critical
		const hurt = this.hurtTimer.delta() < 0 ? -this.hurtTimer.delta() / 0.35 : 0;
		const low = this.health < 30 && this.state === 'play' ? (0.5 + Math.sin(Timer.time * 6) * 0.5) * 0.18 : 0;
		this.redness.setAlpha(Math.min(0.6, hurt * 0.45 + low));
		this.vignette.setAlpha(0.75 + (1 - hp) * 0.25).setTint(hp < 0.4 ? 0xff4040 : 0xffffff);

		// Blood on the visor runs down and fades
		const v = this.visor;
		v.clear();
		this.splats = this.splats.filter(sp => sp.a > 0.02);
		for (const sp of this.splats) {
			sp.a -= tick * 0.28;
			sp.drip = Math.min(sp.r * 3, sp.drip + tick * 22);
			v.fillStyle(0x7a0006, sp.a);
			v.fillCircle(sp.x, sp.y, sp.r);
			v.fillCircle(sp.x + sp.r * 0.5, sp.y - sp.r * 0.4, sp.r * 0.55);
			v.fillRect(sp.x - sp.r * 0.15, sp.y, sp.r * 0.3, sp.drip);
			v.fillCircle(sp.x, sp.y + sp.drip, sp.r * 0.2);
			v.fillStyle(0xb01010, sp.a * 0.6);
			v.fillCircle(sp.x - sp.r * 0.3, sp.y - sp.r * 0.3, sp.r * 0.35);
		}

		this.drawAuspex();
		if (this.automap.visible) { this.drawMap(); }
	}

	/** The auspex motion tracker: blips of moving brood, forward is up. */
	private drawAuspex(): void {
		const g = this.auspex, R = 70, p = this.player;
		g.clear();
		if (this.state === 'title') { return; }
		g.fillStyle(0x021204, 0.85).fillCircle(0, 0, R);
		g.lineStyle(1, 0x1a6a2a, 0.8).strokeCircle(0, 0, R).strokeCircle(0, 0, R * 0.66).strokeCircle(0, 0, R * 0.33);
		g.lineBetween(-R, 0, R, 0).lineBetween(0, -R, 0, R);
		// The sweep
		const sweep = (Timer.time * 2.4) % (Math.PI * 2);
		g.lineStyle(2, 0x40ff60, 0.5).lineBetween(0, 0, Math.cos(sweep) * R, Math.sin(sweep) * R);
		const a = p.angle, fx = -Math.sin(a), fy = -Math.cos(a), rx = Math.cos(a), ry = -Math.sin(a);
		const px = p.pos.x + 11, py = p.pos.y + 11;
		let nearest = Infinity;
		for (const b of this.brood) {
			if (b._killed || (!b.awake && !this.alarm)) { continue; }
			const dx = b.cx - px, dy = b.cy - py, dist = Math.hypot(dx, dy);
			if (dist > AUSPEX_RANGE) { continue; }
			nearest = Math.min(nearest, dist);
			const k = R / AUSPEX_RANGE;
			const sx = (dx * rx + dy * ry) * k, sy = -(dx * fx + dy * fy) * k;
			const big = b instanceof Matriarch;
			g.fillStyle(big ? 0xff4020 : 0x80ff90, 0.6 + Math.sin(Timer.time * 10) * 0.3).fillCircle(sx, sy, big ? 5 : 3);
		}
		g.fillStyle(0xffffff).fillTriangle(0, -5, -4, 4, 4, 4);
		if (this.state === 'play' && nearest < AUSPEX_RANGE && this.pingTimer.delta() > 0) {
			const near = 1 - nearest / AUSPEX_RANGE;
			this.pingTimer.set(1.4 - near * 1.1);
			this.audio.ping(near);
		}
	}

	private drawMap(): void {
		const g = this.automap, s = MAP_SCALE, m = this.map;
		g.clear();
		g.fillStyle(0x000000, 0.6).fillRect(-3, -3, m.width * s + 6, m.height * s + 6);
		const floor = this.diorama.world.getMapByName('floor')!;
		for (let y = 0; y < m.height; y++) {
			for (let x = 0; x < m.width; x++) {
				if (!this.seen[y][x]) { continue; }
				const ft = floor.data[y][x];
				const color = m.solid[y][x] ? 0x4a4440 : ft === T.BLOOD || ft === T.GORE ? 0x8a2020 : ft === T.RESIN ? 0x5a3060 : 0x9a9488;
				g.fillStyle(color).fillRect(x * s, y * s, s, s);
			}
		}
		const p = this.player;
		const cx = (p.pos.x + 11) / TS * s, cy = (p.pos.y + 11) / TS * s;
		g.fillStyle(0x40ff60).fillRect(cx - 2, cy - 2, 4, 4);
		g.fillRect(cx - Math.sin(p.angle) * 5 - 1, cy - Math.cos(p.angle) * 5 - 1, 2, 2);
		if (this.hasRelic) {
			const e = m.extraction;
			g.lineStyle(1, 0xffb020).strokeRect(e.x1 * s, e.y1 * s, (e.x2 - e.x1 + 1) * s, (e.y2 - e.y1 + 1) * s);
		}
	}
}
