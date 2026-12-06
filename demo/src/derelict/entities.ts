import { AnimationSheet, enableEntityPool, Entity, type EntitySettings, limit, Timer, type TraceResult } from 'phaser-diorama';
import { Spark } from '../entities/Particles';
import { TEX } from './assets';
import { TS } from './map';
import type { DerelictScene } from './DerelictScene';

/** The scene an entity lives in. */
export function sceneOf(e: Entity): DerelictScene {
	return e.world.system.scene as DerelictScene;
}

const skitterSheet = new AnimationSheet(TEX.SKITTER, 64, 64);
const spitterSheet = new AnimationSheet(TEX.SPITTER, 64, 64);
const motherSheet = new AnimationSheet(TEX.MOTHER, 96, 96);
const propSheet = new AnimationSheet(TEX.PROPS, 48, 48);
const fxSheet = new AnimationSheet(TEX.FX, 16, 16);
const doorSheet = new AnimationSheet(TEX.DOOR, 64, 64);
const huskSheet = new AnimationSheet(TEX.HUSK, 64, 64);
const leaperSheet = new AnimationSheet(TEX.LEAPER, 64, 64);

// ---------------------------------------------------------------------------
// The player

/** Walk and run speed of the armoured marine, pixels per second. */
const WALK = 150, RUN = 235;

/**
 * @classdesc
 * Brother-Sergeant Varro: an invisible box that carries the camera.
 */
export class Marine extends Entity {
	override type = Entity.TYPE.A;
	override size = { x: 22, y: 22 };
	override collides = Entity.COLLIDES.PASSIVE;
	override gravityFactor = 0;
	angle = 0;
	pitch = 0;
	running = false;
	moving = false;
	/** View bobbing phase. */
	bob = 0;

	override update(): void {
		const S = sceneOf(this), k = S.keys, d = this.world.system, tick = d.tick;
		let forward = 0, side = 0;
		this.running = false;
		if (S.state === 'play') {
			forward = (k.W.isDown || k.UP.isDown ? 1 : 0) - (k.S.isDown || k.DOWN.isDown ? 1 : 0);
			side = (k.A.isDown ? 1 : 0) - (k.D.isDown ? 1 : 0);
			this.angle += ((k.LEFT.isDown ? 1 : 0) - (k.RIGHT.isDown ? 1 : 0)) * 2.4 * tick;
			this.angle -= d.mouseDelta.x / 420;
			this.pitch = limit(this.pitch - d.mouseDelta.y / 420, -0.9, 0.9);
			this.running = k.SHIFT.isDown && forward > 0;
		}
		else if (S.state === 'title') {
			this.angle += tick * 0.15;
		}
		const speed = (this.running ? RUN : WALK) * (forward && side ? Math.SQRT1_2 : 1);
		const a = this.angle;
		this.vel.x = (-Math.sin(a) * forward - Math.cos(a) * side) * speed;
		this.vel.y = (-Math.cos(a) * forward + Math.sin(a) * side) * speed;
		this.moving = !!(forward || side);
		super.update();
		this.pos.z = 0;
		if (this.moving) { this.bob += tick * speed * 0.075; }
		const shake = S.shake;
		d.camera.setPosition(
			this.pos.x + 11 + (Math.random() - 0.5) * shake * 6,
			this.pos.y + 11 + (Math.random() - 0.5) * shake * 6,
			4 + Math.abs(Math.sin(this.bob)) * 2.4
		);
		d.camera.setRotation(this.pitch, Math.sin(this.bob * 0.5) * 0.008 + (Math.random() - 0.5) * shake * 0.05, a);
	}
}

// ---------------------------------------------------------------------------
// Doors

/**
 * @classdesc
 * A hatch that slides up into the ceiling for anything alive that comes close: the
 * player and the brood alike.
 */
export class Hatch extends Entity {
	override scale = 1;
	override gravityFactor = 0;
	override rotateToView = false;
	override animSheet = doorSheet;
	override type: number = Entity.TYPE.B;
	override collides: number = Entity.COLLIDES.FIXED;
	open = false;
	/** True while it blocks the way and bullets. */
	blocking = true;

	override init(x: number, y: number, settings?: EntitySettings): void {
		const map = this.world.collisionMap;
		const alongX = map.getTile(x - 1, y + TS / 2) !== 0 && map.getTile(x + TS, y + TS / 2) !== 0;
		this.size = alongX ? { x: TS, y: 12 } : { x: 12, y: TS };
		super.init(alongX ? x : x + TS / 2 - 6, alongX ? y + TS / 2 - 6 : y, settings);
		this.addAnim('idle', 1, [0]);
		this.pos.z = 0;
		this.tile!.quad.rotation[1] = alongX ? 0 : Math.PI / 2;
		this.last.x = this.pos.x;
		this.last.y = this.pos.y;
		this.updateQuad();
	}

	override update(): void {
		const S = sceneOf(this);
		const cx = this.pos.x + this.size.x / 2, cy = this.pos.y + this.size.y / 2;
		const p = S.player;
		const near = (!p._killed && Math.hypot(p.pos.x + 11 - cx, p.pos.y + 11 - cy) < 105) || S.broodNear(cx, cy, 90);
		if (near !== this.open) {
			this.open = near;
			if (Math.hypot(p.pos.x - cx, p.pos.y - cy) < 600) { S.audio.door(); }
		}
		const step = 170 * this.world.system.tick;
		const target = this.open ? 62 : 0;
		this.pos.z += Math.max(-step, Math.min(step, target - this.pos.z));
		this.blocking = this.pos.z < 36;
		this.collides = this.blocking ? Entity.COLLIDES.FIXED : Entity.COLLIDES.NEVER;
		this.type = this.blocking ? Entity.TYPE.B : Entity.TYPE.NONE;
		this.updateQuad();
	}

	override receiveDamage(): void {}
}

// ---------------------------------------------------------------------------
// Particles

/** A drop of blood: falls, bounces, fades. Lit by the level, unlike sparks. */
export class Gore extends Spark {
	override animSheet = fxSheet;
	override dynamicLight = true;
	override bounciness = 0.2;
	override lifetime = 4;
	override fadetime = 1.5;
	override scale = 0.32;
}
enableEntityPool(Gore);

/** A chunk of meat, bone or an eye: bounces around and lies there for a while. */
export class Gib extends Spark {
	override animSheet = fxSheet;
	override dynamicLight = true;
	override bounciness = 0.35;
	override lifetime = 10;
	override fadetime = 3;
	override scale = 0.6;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.anims = {};
		this.currentAnim = null;
		this.addAnim('idle', 5, [12, 13, 14, 15]);
		this.currentAnim!.gotoRandomFrame();
		this.vel.x *= 1.8;
		this.vel.y *= 1.8;
		this.vel.z *= 1.5;
	}

	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.currentAnim?.gotoRandomFrame();
		this.vel.x *= 1.8;
		this.vel.y *= 1.8;
	}
}
enableEntityPool(Gib);

/** A hot spark of a bolt hitting metal. */
export class Ember extends Spark {
	override animSheet = fxSheet;
	override lifetime = 0.7;
	override fadetime = 0.4;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.anims = {};
		this.currentAnim = null;
		this.addAnim('idle', 5, [10, 11]);
		this.currentAnim!.gotoRandomFrame();
	}
}
enableEntityPool(Ember);

/** A tongue of promethium flame from the flamer. Damages the brood it touches. */
export class Flame extends Entity {
	override size = { x: 10, y: 10 };
	override scale = 1.6;
	override gravityFactor = 0;
	override dynamicLight = false;
	override stepHeight = 0;
	override checkAgainst = Entity.TYPE.B;
	override animSheet = fxSheet;
	angle = 0;
	z0 = 20;
	glow = false;
	private readonly age = new Timer();
	private hit = new Set<Entity>();

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('burn', 0.1, [4, 5, 6, 7], true);
		this.launch();
	}

	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.currentAnim!.rewind();
		this.launch();
	}

	private launch(): void {
		const speed = 360 + Math.random() * 80;
		this.vel.x = -Math.sin(this.angle) * speed;
		this.vel.y = -Math.cos(this.angle) * speed;
		this.pos.z = this.z0;
		this.light = this.glow ? { r: 1.4, g: 0.6, b: 0.15, radius: 140 } : null;
		this.age.reset();
		this.hit = new Set();
	}

	override update(): void {
		const t = this.age.delta();
		if (t > 0.42) { this.kill(); return; }
		this.pos.z = this.z0 + t * 30;
		this.tile!.quad.setAlpha(limit(1.4 - t * 3, 0, 1));
		if (this.light) { this.light.radius = 140 * (1 - t * 1.5); }
		super.update();
	}

	override handleMovementTrace(res: TraceResult): void {
		super.handleMovementTrace(res);
		if (res.collision.x || res.collision.y) { this.vel.x *= 0.2; this.vel.y *= 0.2; }
	}

	override check(other: Entity): void {
		if (other instanceof Hatch) { this.kill(); return; }
		if (this.hit.has(other)) { return; }
		this.hit.add(other);
		other.receiveDamage(4, this);
	}
}
enableEntityPool(Flame);

/** A glob of acid spat by a Spitter. */
export class Acid extends Entity {
	override size = { x: 8, y: 8 };
	override scale = 1.4;
	override gravityFactor = 0;
	override dynamicLight = false;
	override stepHeight = 0;
	override checkAgainst = Entity.TYPE.A;
	override animSheet = fxSheet;
	override light: Entity['light'] = { r: 0.3, g: 0.9, b: 0.1, radius: 90 };
	angle = 0;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('fly', 0.08, [8, 9]);
		this.vel.x = -Math.sin(this.angle) * 300;
		this.vel.y = -Math.cos(this.angle) * 300;
		this.pos.z = 22;
	}

	override update(): void {
		if (sceneOf(this).state !== 'play' && sceneOf(this).state !== 'title') { this.vel.x = this.vel.y = 0; }
		super.update();
		this.pos.z = 22;
	}

	override handleMovementTrace(res: TraceResult): void {
		super.handleMovementTrace(res);
		if (res.collision.x || res.collision.y) { this.kill(); }
	}

	override check(other: Entity): void {
		sceneOf(this).hurtPlayer(11, this);
		this.kill();
	}
}

// ---------------------------------------------------------------------------
// The brood

/**
 * @classdesc
 * Base of the brood: sleeps until it senses the player, then follows the scene's flow
 * field (shortest paths to the player) through the corridors and tears at them.
 */
export abstract class Brood extends Entity {
	override type = Entity.TYPE.B;
	override collides = Entity.COLLIDES.ACTIVE;
	override gravityFactor = 0;
	/** Pixels per second. */
	abstract speed: number;
	/** Melee damage per strike. */
	abstract damage: number;
	/** Melee range, center to center. */
	reach = 34;
	/** The frame shown once it is dead. */
	abstract corpseFrame: number;
	/** How much blood it sheds. */
	gore = 1;
	awake = false;
	/** Height of the feet above the floor. */
	hover = 0;
	/** Health at spawn: wounded brood leave a trail of blood. */
	private maxHealth = 0;
	private readonly trailTimer = new Timer();
	protected readonly strikeTimer = new Timer();
	/** While running, the strike frame is shown. */
	protected readonly poseTimer = new Timer();
	private readonly sound = new Timer(Math.random() * 4);

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnims();
		this.pos.z = 0;
		this.maxHealth = this.health;
	}

	protected addAnims(): void {
		this.addAnim('walk', 0.09, [0, 1, 2, 3]);
		this.addAnim('idle', 0.4, [0, 2]);
		this.addAnim('strike', 1, [4]);
	}

	/** Wakes it up: it hunts from now on. */
	wake(): void {
		if (this.awake) { return; }
		this.awake = true;
		sceneOf(this).broodAwoke(this);
	}

	get cx(): number { return this.pos.x + this.size.x / 2; }
	get cy(): number { return this.pos.y + this.size.y / 2; }

	override update(): void {
		const S = sceneOf(this);
		const p = S.player;
		this.vel.x = this.vel.y = 0;
		if (S.state === 'play' && !p._killed) {
			const dist = Math.hypot(p.pos.x + 11 - this.cx, p.pos.y + 11 - this.cy);
			if (!this.awake && this.senses(S, dist)) { this.wake(); }
			if (this.awake) { this.think(S, dist); }
			if (this.awake && this.sound.delta() > 0) {
				this.sound.set(3 + Math.random() * 5);
				if (dist < 700) { S.audio.screech(); }
			}
		}
		const moving = this.vel.x !== 0 || this.vel.y !== 0;
		if (this.health < this.maxHealth && this.trailTimer.delta() >= 0) {
			this.trailTimer.set(moving ? 0.08 : 0.3);
			S.drip(this.cx + (Math.random() - 0.5) * 14, this.cy + (Math.random() - 0.5) * 14, this.hover + 10 + Math.random() * 16);
		}
		this.currentAnim = this.pickAnim(moving);
		super.update();
		this.pos.z = this.hover;
	}

	/** True if it notices the player now. */
	protected senses(S: DerelictScene, dist: number): boolean {
		return S.alarm || dist < 120 || (dist < 420 && this.canSee(S.player));
	}

	/** The animation for this frame. */
	protected pickAnim(moving: boolean) {
		return this.poseTimer.delta() < 0 ? this.anims.strike : moving ? this.anims.walk : this.anims.idle;
	}

	/** Moves towards (and strikes at) the player. */
	protected think(S: DerelictScene, dist: number): void {
		if (dist < this.reach + this.size.x / 2) {
			this.strike(S);
			return;
		}
		this.moveTowardsPlayer(S, dist, this.speed);
	}

	protected moveTowardsPlayer(S: DerelictScene, dist: number, speed: number, sign = 1): void {
		const p = S.player;
		let gx = p.pos.x + 11, gy = p.pos.y + 11;
		if (!(dist < 150 && this.canSee(p))) {
			const next = S.flowNext(this.cx, this.cy);
			if (!next) { return; }
			if (next !== true) { gx = next.x; gy = next.y; }
		}
		const dx = gx - this.cx, dy = gy - this.cy, l = Math.hypot(dx, dy) || 1;
		this.vel.x = (dx / l) * speed * sign;
		this.vel.y = (dy / l) * speed * sign;
	}

	protected strike(S: DerelictScene): void {
		if (this.strikeTimer.delta() < 0) { return; }
		this.strikeTimer.set(0.85);
		this.poseTimer.set(0.25);
		S.audio.claw();
		S.hurtPlayer(this.damage, this);
	}

	override receiveDamage(amount: number, from?: Entity): void {
		if (this._killed) { return; }
		this.wake();
		this.health -= amount;
		const S = sceneOf(this);
		S.bleed(this.cx, this.cy, 26, Math.min(6, 1 + Math.round(amount / 4)));
		if (this.health <= 0) {
			S.broodDied(this, from);
			this.kill();
		}
	}
}

/** Fast, four armed hunter. */
export class Skitterer extends Brood {
	override size = { x: 24, y: 24 };
	override scale = 0.75;
	override animSheet = skitterSheet;
	override health = 26;
	speed = 175 + Math.random() * 40;
	damage = 9;
	corpseFrame = 5;
}

/** Bloated, spits acid from range. */
export class Spitter extends Brood {
	override size = { x: 26, y: 26 };
	override scale = 0.8;
	override animSheet = spitterSheet;
	override health = 40;
	speed = 95;
	damage = 7;
	corpseFrame = 5;
	private readonly spitTimer = new Timer(1);

	protected override think(S: DerelictScene, dist: number): void {
		const p = S.player;
		if (dist < 40) { this.strike(S); return; }
		if (dist < 420 && this.canSee(p)) {
			if (dist < 150) { this.moveTowardsPlayer(S, dist, this.speed * 0.8, -1); }
			if (this.spitTimer.delta() > 0) {
				this.spitTimer.set(1.6 + Math.random());
				this.poseTimer.set(0.3);
				const a = Math.atan2(-(p.pos.x + 11 - this.cx), -(p.pos.y + 11 - this.cy));
				this.world.spawnEntity(Acid, this.cx - 4, this.cy - 4, { angle: a });
				S.audio.spit();
			}
			return;
		}
		this.moveTowardsPlayer(S, dist, this.speed);
	}
}

/**
 * A dead pilgrim, puppeted by brood tendrils. Lies among the other bodies until the
 * player steps close, then rises.
 */
export class Husk extends Brood {
	override size = { x: 24, y: 24 };
	override scale = 0.78;
	override animSheet = huskSheet;
	override health = 55;
	speed = 62 + Math.random() * 22;
	damage = 15;
	corpseFrame = 5;
	override gore = 2;
	private readonly rise = new Timer();

	protected override addAnims(): void {
		super.addAnims();
		this.addAnim('dormant', 1, [6]);
	}

	protected override senses(S: DerelictScene, dist: number): boolean {
		return S.alarm || dist < 105;
	}

	override wake(): void {
		if (this.awake) { return; }
		super.wake();
		this.rise.set(0.9);
		const S = sceneOf(this);
		S.audio.groan();
		S.scare(0.5);
	}

	protected override think(S: DerelictScene, dist: number): void {
		if (this.rise.delta() < 0) { return; }
		super.think(S, dist);
	}

	protected override pickAnim(moving: boolean) {
		if (!this.awake) { return this.anims.dormant; }
		if (this.rise.delta() < 0) { return this.rise.delta() < -0.45 ? this.anims.dormant : this.anims.strike; }
		return super.pickAnim(moving);
	}
}

/**
 * Clings to the ceiling, waits, drops behind or in front of the player and pounces from
 * several tiles away.
 */
export class Leaper extends Brood {
	override size = { x: 22, y: 22 };
	override scale = 0.72;
	override animSheet = leaperSheet;
	override health = 34;
	speed = 150;
	damage = 14;
	corpseFrame = 4;
	private dropping = false;
	private readonly leap = new Timer();
	private readonly leapCooldown = new Timer(1);
	private readonly leapVel = { x: 0, y: 0 };

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.hover = this.world.getCeilingHeight(this.cx, this.cy) - 46;
		this.pos.z = this.hover;
	}

	protected override addAnims(): void {
		this.addAnim('walk', 0.08, [0, 1]);
		this.addAnim('idle', 0.3, [0, 1]);
		this.addAnim('strike', 1, [3]);
		this.addAnim('leap', 1, [2]);
		this.addAnim('cling', 0.5, [5]);
	}

	protected override senses(S: DerelictScene, dist: number): boolean {
		return S.alarm || dist < 140 || (dist < 300 && this.canSee(S.player));
	}

	override wake(): void {
		if (this.awake) { return; }
		super.wake();
		this.dropping = this.hover > 0;
		const S = sceneOf(this);
		S.audio.shriek();
		S.scare(0.7);
	}

	override update(): void {
		if (this.dropping) {
			this.hover = Math.max(0, this.hover - 260 * this.world.system.tick);
			if (this.hover === 0) { this.dropping = false; this.leapCooldown.set(0.4); }
		}
		super.update();
	}

	protected override think(S: DerelictScene, dist: number): void {
		if (this.dropping) { return; }
		const l = this.leap.delta();
		if (l < 0) {
			// Mid-leap: fly on in an arc
			this.vel.x = this.leapVel.x;
			this.vel.y = this.leapVel.y;
			this.hover = Math.sin((1 + l / 0.55) * Math.PI) * 26;
			if (dist < this.reach + 14) { this.strike(S); }
			return;
		}
		this.hover = 0;
		const p = S.player;
		if (dist > 80 && dist < 260 && this.leapCooldown.delta() > 0 && this.canSee(p)) {
			const dx = p.pos.x + 11 - this.cx, dy = p.pos.y + 11 - this.cy, d = Math.hypot(dx, dy) || 1;
			this.leapVel.x = (dx / d) * 520;
			this.leapVel.y = (dy / d) * 520;
			this.leap.set(0.55);
			this.leapCooldown.set(2.2 + Math.random());
			S.audio.shriek();
			return;
		}
		super.think(S, dist);
	}

	protected override pickAnim(moving: boolean) {
		if (!this.awake || this.dropping) { return this.anims.cling; }
		if (this.leap.delta() < 0) { return this.anims.leap; }
		return super.pickAnim(moving);
	}
}

/** The Brood Matriarch. */
export class Matriarch extends Brood {
	override size = { x: 40, y: 40 };
	override scale = 0.68;
	override animSheet = motherSheet;
	override health = 650;
	speed = 128;
	damage = 26;
	override reach = 48;
	corpseFrame = 3;
	override gore = 3;
	private readonly brood = new Timer(5);

	protected override addAnims(): void {
		this.addAnim('walk', 0.18, [0, 1]);
		this.addAnim('idle', 0.4, [0, 1]);
		this.addAnim('strike', 1, [2]);
	}

	protected override think(S: DerelictScene, dist: number): void {
		super.think(S, dist);
		if (this.brood.delta() > 0) {
			this.brood.set(7);
			S.audio.screech(true);
			S.shake = Math.max(S.shake, 0.6);
			S.spawnBroodNear(this.cx, this.cy, 2);
		}
	}
}

/** What is left of a dead thing. Never moves again. */
export class Corpse extends Entity {
	override size = { x: 1, y: 1 };
	override gravityFactor = 0;
	frame = 0;
	sheet = 'skitter';

	override init(x: number, y: number, settings?: EntitySettings): void {
		const sheets: Record<string, AnimationSheet> = { mother: motherSheet, spitter: spitterSheet, husk: huskSheet, leaper: leaperSheet };
		this.animSheet = sheets[settings?.sheet as string] ?? skitterSheet;
		this.scale = settings?.sheet === 'mother' ? 0.68 : 0.78;
		super.init(x, y, settings);
		this.addAnim('dead', 1, [this.frame]);
		this.pos.z = 0;
	}
}

// ---------------------------------------------------------------------------
// Props

/** Base of all props: a still frame of the prop sheet, on the floor. */
export class Prop extends Entity {
	override size = { x: 24, y: 24 };
	override scale = 0.62;
	override gravityFactor = 0;
	override animSheet = propSheet;
	frame = 0;

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [this.frame]);
		this.pos.z = 0;
	}
}

/** A prop the player can use with E. */
export abstract class Usable extends Prop {
	/** The text after "[E]". */
	abstract prompt(): string;
	/** Called when used. */
	abstract use(): void;
}

/** A data-slate with a log. */
export class Slate extends Usable {
	override frame = 0;
	override light: Entity['light'] = { r: 0.15, g: 0.6, b: 0.25, radius: 70 };
	slot = 0;
	read = false;
	prompt(): string { return this.read ? 'Read data-slate again' : 'Read data-slate'; }
	use(): void { sceneOf(this).readLog(this); }
	override update(): void {
		if (this.light) { this.light.g = this.read ? 0.25 : 0.5 + Math.sin(Timer.time * 4) * 0.2; }
		super.update();
	}
}

/** One of the four breakers of the power puzzle. */
export class Lever extends Usable {
	override frame = 1;
	slot = 0;
	up = false;
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('down', 1, [1]);
		this.addAnim('up', 1, [2]);
		this.set(this.up);
	}
	set(up: boolean): void {
		this.up = up;
		this.currentAnim = up ? this.anims.up : this.anims.down;
		this.light = { r: up ? 0.1 : 0.7, g: up ? 0.6 : 0.1, b: 0.05, radius: 50 };
	}
	prompt(): string { return `Throw breaker ${this.slot + 1} (${this.up ? 'UP' : 'DOWN'})`; }
	use(): void { sceneOf(this).throwLever(this); }
}

/** The vault cipher lock. */
export class Keypad extends Usable {
	override frame = 7;
	override light: Entity['light'] = { r: 0.6, g: 0.1, b: 0.05, radius: 60 };
	prompt(): string { return sceneOf(this).vaultOpen ? 'Cipher accepted' : 'Enter vault cipher'; }
	use(): void { sceneOf(this).openKeypad(); }
}

/** The Relic Core. */
export class Relic extends Usable {
	override frame = 6;
	override light: Entity['light'] = { r: 0.3, g: 0.6, b: 1.4, radius: 160 };
	prompt(): string { return 'Take the Relic Core'; }
	use(): void { sceneOf(this).takeRelic(this); }
	override update(): void {
		this.pos.z = 6 + Math.sin(Timer.time * 2) * 3;
		if (this.light) { this.light.radius = 150 + Math.sin(Timer.time * 5) * 20; }
		super.update();
	}
}

/** The boarding torpedo: the way out. */
export class Torpedo extends Usable {
	override frame = 8;
	override light: Entity['light'] = { r: 1, g: 0.6, b: 0.15, radius: 160 };
	prompt(): string { return 'Boarding torpedo'; }
	use(): void { sceneOf(this).useTorpedo(); }
}

/** Brother Halvard's flamer. */
export class FlamerPickup extends Usable {
	override frame = 5;
	override light: Entity['light'] = { r: 0.6, g: 0.3, b: 0.1, radius: 60 };
	prompt(): string { return 'Take the flamer'; }
	use(): void { sceneOf(this).takeFlamer(this); }
}

/** Touched to be picked up. */
export class Pickup extends Prop {
	override checkAgainst = Entity.TYPE.A;
	kind: 'ammo' | 'med' = 'ammo';
	override init(x: number, y: number, settings?: EntitySettings): void {
		this.frame = settings?.kind === 'med' ? 4 : 3;
		super.init(x, y, settings);
	}
	override check(): void {
		if (sceneOf(this).pickup(this)) { this.kill(); }
	}
}

/** Decoration: dead bodies and candles. */
export class Decor extends Prop {
	override init(x: number, y: number, settings?: EntitySettings): void {
		if (settings?.frame === 11) {
			this.light = { r: 1, g: 0.6, b: 0.25, radius: 110 };
		}
		super.init(x, y, settings);
	}
	override update(): void {
		if (this.light) { this.light.radius = 110 + Math.sin(Timer.time * 11 + this.pos.x) * 8; }
		super.update();
	}
}
