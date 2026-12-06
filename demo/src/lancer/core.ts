import { AnimationSheet, enableEntityPool, Entity, type EntitySettings } from 'phaser-diorama';
import { SIZES } from './assets';
import type { LancerScene } from './LancerScene';

// ---------------------------------------------------------------------------
// Geometry of the side view
//
// The level is a long strip along the map's x axis. Rows of tiles run from the back
// (row 0, far from the camera) to the front; everything that plays happens in the
// vertical plane through the middle of PLAY_ROW: an actor's `x` is its map x and its
// `z` its height above the base floor. The camera sits three tiles in front of that
// plane and looks straight at it.

/** Edge length of a level tile, in pixels on the map / world units. */
export const TS = 64;
/** Number of tile rows of every stage map. */
export const ROWS = 18;
/** The row with the playfield; rows 1..PLAY_ROW-1 are scenery behind it. */
export const PLAY_ROW = 10;
/** The row the camera flies along: six tiles in front of the play row, for a flat, almost orthographic look. */
export const CAM_ROW = 16;
/** Map y of the play plane. */
export const PLAY_Y = (PLAY_ROW + 0.5) * TS;
/** Map y of the camera. */
export const CAM_Y = (CAM_ROW + 0.5) * TS;
/** Height of the playfield, world units: the camera shows z = 0..TOP on the play plane. */
export const TOP = 160;
/** Eye height of the camera. */
export const EYE = TOP / 2;
/** Vertical field of view in degrees; with the camera 384 units away it covers TOP. */
export const FOV = (2 * Math.atan(EYE / ((CAM_ROW - PLAY_ROW) * TS)) * 180) / Math.PI;
/** Half the visible width of the play plane (16:9), world units. */
export const VIEW_X = 141;
/** Render resolution of the 3D view: half of the 960x540 game, 480x270 pixels. */
export const RESOLUTION = 0.5;
/**
 * World units per sprite texel. One texel then covers one pixel of the 480x270 view on
 * the play plane, so the pixel art stays crisp and evenly sized.
 */
export const PX = 159 / 270;

/**
 * Drawing layers: offsets on the map y axis towards the camera. All actors share one
 * plane, so the depth test needs them a little apart to decide what is drawn on top.
 * The shift in perspective (a couple of units out of 192) is invisible.
 */
export const LAYER = { BACK: -10, BOSS: -5, FOE: 0, SHOT: 2, ITEM: 3, SHIP: 4, HALO: 5, BULLET: 7, FX: 9 } as const;

/** The running scene; set in `LancerScene.create()`. */
export let S: LancerScene;

/** Stores the running scene in `S`. */
export function setScene(scene: LancerScene): void {
	S = scene;
}

/** AnimationSheets by texture key; the frame sizes come from `SIZES` in assets.ts. */
const sheets = new Map<string, AnimationSheet>();

/** The AnimationSheet of a generated texture. */
export function sheetOf(key: keyof typeof SIZES): AnimationSheet {
	let s = sheets.get(key);
	if (!s) {
		const [w, h] = SIZES[key];
		s = new AnimationSheet(key, w, h);
		sheets.set(key, s);
	}
	return s;
}

/** A small seeded random generator (mulberry32), 0..1. */
export function createRng(seed: number): () => number {
	let a = seed | 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Clamps a value. */
export function clamp(v: number, lo: number, hi: number): number {
	return v < lo ? lo : v > hi ? hi : v;
}

/** Moves an angle towards a target angle by at most `step` radians. */
export function turnTowards(a: number, target: number, step: number): number {
	let d = target - a;
	while (d > Math.PI) { d -= Math.PI * 2; }
	while (d < -Math.PI) { d += Math.PI * 2; }
	return a + clamp(d, -step, step);
}

// ---------------------------------------------------------------------------

/**
 * @classdesc
 * Base of everything in the play plane. Actors replace the physics of the plugin's
 * Entity with their own center position (`x`, `z`) and speed (`vx`, `vz`), keep a
 * rectangular hit box of half extents `hw` x `hh` around the center, and draw their
 * sprite centered on it, optionally rotated by `rot`. Collisions are tested by the
 * scene (see `LancerScene.collide()`), not by the World.
 */
export class Actor extends Entity {
	override gravityFactor = 0;
	override dynamicLight = false;
	override scale = PX;
	override size = { x: 4, y: 4 };
	/** Map x of the center. */
	x = 0;
	/** Height of the center. */
	z = 0;
	/** Speed along x, units per second. */
	vx = 0;
	/** Speed along z (up), units per second. */
	vz = 0;
	/** Half width of the hit box. */
	hw = 4;
	/** Half height of the hit box. */
	hh = 4;
	/** Offset of the hit box center from the sprite center (x). */
	hx = 0;
	/** Offset of the hit box center from the sprite center (z). */
	hz = 0;
	/** Drawing layer, see LAYER. */
	layer: number = LAYER.FOE;
	/** Rotation of the sprite in radians (counter-clockwise). */
	rot = 0;
	/** Seconds since the spawn. */
	age = 0;
	/** How far beyond the left edge of the view the actor survives. */
	margin = 40;
	/** False for actors that manage their own lifetime. */
	cull = true;
	/** Last rotation written to the quad. */
	private quadRot = NaN;

	override init(x: number, _y: number, settings?: EntitySettings): void {
		super.init(x, PLAY_Y, settings);
		this.x = x;
		this.age = 0;
		this.spawned();
		this.updateQuad();
	}

	override reset(x: number, _y: number, settings?: EntitySettings): void {
		this.rot = 0;
		this.vx = this.vz = 0;
		super.reset(x, PLAY_Y, settings);
		this.x = x;
		this.age = 0;
		this.quadRot = NaN;
		this.tile?.quad.setColor({ r: 1, g: 1, b: 1 });
		this.spawned();
		this.updateQuad();
	}

	/** Called after every init() and reset(): set up animations and state here. */
	spawned(): void {}

	/** Replaces the animations by one sequence. */
	playSeq(seq: readonly number[], frameTime = 0.1, stop = false): void {
		this.anims = {};
		this.currentAnim = null;
		this.addAnim('a', frameTime, seq, stop);
	}

	/** Called after `step()`, before culling and drawing. */
	afterStep(): void {}

	/** Per frame behavior; the default moves by the speed. */
	step(dt: number): void {
		this.x += this.vx * dt;
		this.z += this.vz * dt;
	}

	override update(): void {
		const dt = S.dt;
		this.age += dt;
		this.step(dt);
		if (this._killed) { return; }
		this.afterStep();
		if (this.cull && (this.x < S.camX - VIEW_X - this.margin || this.x > S.camX + VIEW_X + 420 ||
			this.z < -80 || this.z > TOP + 80)) {
			this.kill();
			return;
		}
		this.currentAnim?.update();
		this.updateQuad();
	}

	override updateQuad(): void {
		this.pos.x = this.x - this.size.x / 2;
		this.pos.y = PLAY_Y + this.layer - this.size.y / 2;
		this.pos.z = this.z;
		this.last.x = NaN; // Moved without the plugin's physics: always refresh the sector
		super.updateQuad();
		const quad = this.tile?.quad;
		if (quad && this.currentAnim) {
			// GL space: x = map x, y = up (the base floor lies half a tile below 0), z = map y
			quad.setPosition(this.x, this.z - TS / 2, PLAY_Y + this.layer);
			if (this.rot !== this.quadRot) {
				this.quadRot = this.rot;
				quad.setRotation(0, 0, this.rot);
			}
		}
	}

	/** True if this hit box overlaps another. */
	overlaps(o: { x: number; z: number; hw: number; hh: number; hx?: number; hz?: number }): boolean {
		return Math.abs(this.x + this.hx - o.x - (o.hx ?? 0)) < this.hw + o.hw &&
			Math.abs(this.z + this.hz - o.z - (o.hz ?? 0)) < this.hh + o.hh;
	}

	/** True while the center is inside the view (with a margin). */
	onScreen(margin = 0): boolean {
		return Math.abs(this.x - S.camX) < VIEW_X + margin && this.z > -margin && this.z < TOP + margin;
	}

	/** Tints the sprite (components 0..1). */
	tint(r: number, g: number, b: number): void {
		this.tile?.quad.setColor({ r, g, b });
	}

	/** Shows or hides the sprite (alpha below the renderer's alpha test is not drawn). */
	visible(on: boolean): void {
		this.tile?.quad.setAlpha(on ? 1 : 0);
	}

	/** True if the center point is inside the terrain. */
	inTerrain(dx = 0, dz = 0): boolean {
		return S.solidAt(this.x + dx, this.z + dz);
	}
}

// ---------------------------------------------------------------------------
// Effects

/**
 * @classdesc
 * An explosion: a short animation in one of three sizes. Pooled.
 */
export class Boom extends Actor {
	override layer = LAYER.FX;
	/** 0 small, 1 medium, 2 large. */
	big = 0;
	override spawned(): void {
		this.playSeq([0, 1, 2, 3, 4, 5, 6, 7], 0.045, true);
	}
	override init(x: number, y: number, settings?: EntitySettings): void {
		// Not pooled: the size picks the sheet, and the sprite is made for that sheet
		this.big = Number(settings?.big ?? 0);
		this.animSheet = sheetOf(this.big === 2 ? 'boomL' : this.big === 1 ? 'boomM' : 'boomS');
		super.init(x, y, settings);
	}
	override step(dt: number): void {
		super.step(dt);
		if (this.currentAnim && this.currentAnim.loopCount > 0) { this.kill(); }
	}
}

/**
 * @classdesc
 * A pixel of debris that flies off, falls and fades. Pooled.
 */
export class Spark extends Actor {
	override layer = LAYER.FX;
	override animSheet = sheetOf('spark');
	/** Color row of the spark sheet: 0 fire, 1 blue, 2 green, 3 pink, 4 white, 5 crystal. */
	color = 0;
	/** Gravity, units per second squared. */
	grav = 160;
	override spawned(): void {
		const s = this.color * 4;
		this.playSeq([s, s + 1, s + 2, s + 3], 0.08 + Math.random() * 0.08, true);
		const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 110;
		this.vx = Math.cos(a) * v + (this.vx || 0);
		this.vz = Math.sin(a) * v + 30;
	}
	override step(dt: number): void {
		this.vz -= this.grav * dt;
		this.vx *= 1 - dt * 1.5;
		super.step(dt);
		if (this.currentAnim && this.currentAnim.loopCount > 0) { this.kill(); }
	}
}

enableEntityPool(Spark);

/**
 * Spawns an explosion with sparks.
 *
 * @param size - 0 small, 1 medium, 2 large.
 * @param color - Spark color row (see Spark.color).
 */
export function explode(x: number, z: number, size = 0, color = 0, sparks = 6): void {
	const world = S.diorama.world;
	world.spawnEntity(Boom, x, 0, { z, big: size, vx: 0 });
	for (let i = 0; i < sparks; i++) { world.spawnEntity(Spark, x, 0, { z, color, vx: 0 }); }
	if (size >= 1) { S.addLight(x, z, size === 2 ? 0xffb050 : 0xff9040, size === 2 ? 150 : 90, 0.35); }
}

/**
 * A chain of explosions over an area, for big enemies and bosses.
 */
export function bigExplosion(x: number, z: number, w: number, h: number, count: number, color = 0): void {
	for (let i = 0; i < count; i++) {
		S.time.delayedCall(i * 70, () => {
			explode(x + (Math.random() - 0.5) * w, z + (Math.random() - 0.5) * h, i % 3 === 0 ? 2 : 1, color, 5);
			if (i % 2 === 0) { S.sfx('boom'); }
		});
	}
}
