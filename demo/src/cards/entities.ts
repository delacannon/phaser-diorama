import { AnimationSheet, type Color, Entity, type EntitySettings } from 'phaser-diorama';
import { TILESIZE } from '../level';
import { BACK_FRAME, FACE_FRAMES, FACE_W, PROP } from './assets';
import type { CardState } from './rules';

/** Width of a card lying on the table, in world units. */
export const CARD_W = 36;
/** Height (length) of a card lying on the table, in world units. */
export const CARD_H = 50;

/**
 * The card faces as an atlas sheet: one frame per card in play plus the card back, taken
 * from the Phaser frames that `createCardTextures()` added to the canvas texture.
 */
const cardSheet = AnimationSheet.atlas('cards-atlas', FACE_FRAMES);
/** The small props as a regular grid sheet of 32 pixel cells. */
const propSheet = new AnimationSheet('cards-props', 32, 32);
/** The four expressions of the Keeper. */
const keeperSheet = new AnimationSheet('cards-keeper', 64, 96);

/** Where a card is and how it is oriented. */
export interface Pose {
	/** Map x of the center of the card, in pixels. */
	x: number;
	/** Map y of the center of the card, in pixels. */
	y: number;
	/** Height of the center of the card above the base floor, in world units. */
	h: number;
	/** Rotation around the x axis, in radians: 0 = upright facing south, -PI / 2 = flat, face up. */
	pitch: number;
	/** Rotation in the plane of the card, in radians (the fan of the hand, sloppy stacks). */
	roll: number;
	/** Size factor; 1 = `CARD_W` x `CARD_H`. */
	s: number;
}

/**
 * @classdesc
 * A playing card: an entity that does NOT face the camera (`rotateToView = false`). Its
 * quad is placed and rotated by hand in `update()`, so it can lie on the table, stand in
 * the hand in front of the camera or turn over in the air.
 *
 * Plugin features shown:
 *  - an atlas sheet with one frame per card (`AnimationSheet.atlas`), frame chosen with
 *    `tile.setTile()` instead of an animation
 *  - `tile.quad.setRotation(x, y, z)`: z is applied first (roll in the plane of the card),
 *    then y (the flip around its long axis), then x (lying down)
 *  - front and back with a single quad: the plugin does not cull back faces, so the frame
 *    is swapped to the card back whenever the camera sees the far side of the quad
 *  - no physics: all movement is a Phaser tween on `k`, `flip`, `lift`, `dx`, `dy` or
 *    `grow`. Setting `last.x` to NaN makes `updateQuad()` register the card in the sector
 *    it is in, which the plugin needs to cull and draw it.
 */
export class Card extends Entity {
	override animSheet = cardSheet;
	override rotateToView = false;
	override gravityFactor = 0;
	/** No collision box: `pos` is the center of the card. */
	override size = { x: 0, y: 0 };
	/** World units per pixel of the face: 120 pixels become `CARD_W` units. */
	override scale = CARD_W / FACE_W;

	/** The card of the duel this entity shows; its `uid` is the frame of the atlas. */
	state!: CardState;
	/** The pose a move started from. */
	from: Pose = { x: 0, y: 0, h: 0, pitch: 0, roll: 0, s: 1 };
	/**
	 * Returns the pose the card moves to (or rests in). A function, because the hand follows
	 * the camera: its pose is different every frame.
	 */
	to: () => Pose = () => this.from;
	/** Progress of the move from `from` to `to()`: 0..1. Tweened by the scene. */
	k = 1;
	/** Turn around the long axis of the card, in radians: 0 = face up, PI = face down. */
	flip = 0;
	/** Extra height in world units: the hop of a lunge, a card picked up from the table. */
	lift = 0;
	/** Offset along map x, in pixels: the shake of a hit. */
	dx = 0;
	/** Offset along map y, in pixels: the lunge of a strike. */
	dy = 0;
	/** Extra size factor: 0 when the card has shrunk away. */
	grow = 1;
	/** How much the card is raised out of the hand, 0..1; eased by the scene on hover. */
	raise = 0;
	/** The pose the card is drawn in at the moment; computed by `update()`. */
	readonly pose: Pose = { x: 0, y: 0, h: 0, pitch: 0, roll: 0, s: 1 };

	/**
	 * Takes the card state and the start pose from the settings and places the quad.
	 *
	 * @param x - Unused; the pose decides where the card is.
	 * @param y - Unused.
	 * @param settings - `state`, `to` and optionally `flip`.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.update();
	}

	/**
	 * Starts a move from the current pose: remembers it in `from` and resets `k`, which the
	 * caller then tweens to 1.
	 *
	 * @param to - The pose to move to.
	 */
	aim(to: () => Pose): void {
		this.from = { ...this.pose };
		this.to = to;
		this.k = 0;
	}

	/**
	 * Blends the pose and writes position, rotation, size and frame to the quad.
	 *
	 * @override
	 */
	override update(): void {
		const a = this.from, b = this.to(), k = this.k, p = this.pose;
		p.x = a.x + (b.x - a.x) * k;
		p.y = a.y + (b.y - a.y) * k;
		p.h = a.h + (b.h - a.h) * k;
		p.pitch = a.pitch + (b.pitch - a.pitch) * k;
		p.roll = a.roll + (b.roll - a.roll) * k;
		p.s = a.s + (b.s - a.s) * k;

		this.pos.x = p.x + this.dx;
		this.pos.y = p.y + this.dy;
		this.pos.z = p.h + this.lift;
		this.last.x = NaN; // Moved by tweens: makes updateQuad() keep the sector for culling up to date
		this.updateQuad(); // Without a currentAnim this only updates the light map tint and the sector

		const tile = this.tile!, quad = tile.quad;
		// Two sides with one quad. The plugin does not cull back faces: a quad seen from
		// behind shows its texture mirrored. So find out which side the camera looks at - the
		// normal of the face is (0, 0, 1) turned by the flip (around y) and the pitch (around
		// x) - and show the card back when it is the far side. Quads and the camera use GL
		// space: x = map x, y = up (the base floor is at -tilesize / 2), z = map y.
		const eye = this.world.system.camera.position;
		const nx = Math.sin(this.flip), ny = -Math.cos(this.flip) * Math.sin(p.pitch), nz = Math.cos(this.flip) * Math.cos(p.pitch);
		const y = this.pos.z - TILESIZE / 2;
		const facing = nx * (eye[0] - this.pos.x) + ny * (eye[1] - y) + nz * (eye[2] - this.pos.y) > 0;
		tile.setTile(facing ? this.state.uid : BACK_FRAME);
		const s = p.s * this.grow;
		quad.setSize(CARD_W * s, CARD_H * s);
		// A flat card stands on its long edge half-way through a flip: lift it by half its
		// width then, or it would cut through the table
		const rise = Math.abs(Math.sin(this.flip) * Math.sin(p.pitch)) * CARD_W * s / 2;
		quad.setPosition(this.pos.x, y + rise, this.pos.y);
		quad.setRotation(p.pitch, this.flip, p.roll);
	}
}

/**
 * @classdesc
 * A small object on the table, a frame of the `cards-props` sheet: either a billboard that
 * stands on its position and leans towards the camera (candles, Wardlights, gems, the
 * bell) or, with `flat`, a quad that
 * lies on the table (the slot outlines). The scene changes `frame`, `x`, `y` and `h` freely.
 */
export class Prop extends Entity {
	override animSheet = propSheet;
	override gravityFactor = 0;
	override size = { x: 0, y: 0 };
	/** The frame of the sheet to show, a `PROP` value. */
	frame = 0;
	/** True to alternate between `frame` and the frame after it: a flickering flame. */
	flicker = false;
	/** True for a quad that lies on the table instead of a billboard. */
	flat = false;
	/** Size of the quad in world units as [width, height]; default: 32 pixels x `scale`. */
	extent: [number, number] | null = null;
	/** Map x of the center, in pixels. */
	x = 0;
	/** Map y of the center, in pixels. */
	y = 0;
	/** Height of the bottom edge (of the whole quad if `flat`) above the base floor. */
	h = 0;
	/** Seconds this prop has existed; drives the flicker. */
	protected age = 0;

	/**
	 * Places the prop at a map position.
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - `frame`, `h`, `scale` and optionally `flat`, `extent`, `flicker`.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		this.rotateToView = !settings?.flat;
		super.init(x, y, settings);
		this.x = x;
		this.y = y;
		this.age = this.id * 0.37; // Out of step with the other flames
		this.update();
	}

	/**
	 * Writes position, frame and size to the quad. Billboards get their yaw in `draw()`.
	 *
	 * @override
	 */
	override update(): void {
		this.age += this.world.system.tick;
		this.pos.x = this.x;
		this.pos.y = this.y;
		this.pos.z = this.h;
		this.last.x = NaN;
		this.updateQuad();
		const tile = this.tile!, quad = tile.quad;
		tile.setTile(this.frame + (this.flicker && Math.floor(this.age * 7) % 2 ? 1 : 0));
		const [w, h] = this.extent ?? [32 * this.scale, 32 * this.scale];
		quad.setSize(w, h);
		if (this.flat) {
			quad.setRotation(-Math.PI / 2, 0, 0);
			quad.setPosition(this.x, this.h - TILESIZE / 2, this.y);
		}
		else {
			// A billboard only turns around the vertical axis. Seen from above it would look
			// squashed, so lean it back by a part of the camera's pitch, around its foot.
			const tilt = this.world.system.camera.rotation[0] * 0.6;
			quad.rotation[0] = tilt;
			quad.setPosition(this.x, this.h + Math.cos(tilt) * h / 2 - TILESIZE / 2, this.y + Math.sin(tilt) * h / 2);
		}
	}
}

/**
 * @classdesc
 * A spark that flies up from a dying card and falls back: a prop with a velocity and a
 * short life. Moved by hand, like everything else in this game.
 */
export class Spark extends Prop {
	override frame = PROP.SPARK;
	/** Velocity on the map and upwards, in units per second. */
	speed = { x: 0, y: 0, z: 0 };
	/** Seconds until the spark disappears. */
	life = 0.5;

	/**
	 * Moves the spark, lets it fall and shrink, and removes it at the end of its life.
	 *
	 * @override
	 */
	override update(): void {
		const tick = this.world.system.tick;
		this.life -= tick;
		if (this.life <= 0) { this.kill(); return; }
		this.speed.z -= 220 * tick;
		this.x += this.speed.x * tick;
		this.y += this.speed.y * tick;
		this.h += this.speed.z * tick;
		const size = 5 * Math.min(1, this.life * 4);
		this.extent = [size, size];
		super.update();
	}
}

/**
 * @classdesc
 * The Keeper: a regular billboard sprite with a flickering point light (`entity.light`) in
 * his lantern head. The scene sets `mood` (the frame) and tweens `lean` and `flare`.
 */
export class Keeper extends Entity {
	override animSheet = keeperSheet;
	override gravityFactor = 0;
	override size = { x: 16, y: 16 };
	/** World units per pixel: the 96 pixel sprite is 163 units tall, the table hides his legs. */
	override scale = 1.7;
	/** The light of the lantern; `z` is its height above the floor. */
	override light = { r: 1, g: 0.8, b: 0.5, radius: 230, z: 136 };
	/** The expression, a `MOOD` value = frame of the sheet. */
	mood = 0;
	/** How far he leans over the table, 0..1. */
	lean = 0;
	/** Extra brightness of the lantern; tweened back to 0 after a flare. */
	flare = 0;
	/** Map y of his seat, in pixels. */
	private seat = 0;
	/** Seconds since he was spawned; drives the flicker of the lantern. */
	private age = 0;
	/** The color of the light map at his seat, as last passed to `setLight()`. */
	private lit: Color = { r: 1, g: 1, b: 1 };

	/**
	 * Seats the Keeper and adds one single-frame animation per expression.
	 *
	 * @param x - Map x of his collision box, in pixels.
	 * @param y - Map y of his collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.seat = y;
		for (let mood = 0; mood < 4; mood++) { this.addAnim(`mood${mood}`, 1, [mood]); }
	}

	/**
	 * Shows the current expression, leans and lets the lantern flicker.
	 *
	 * @override
	 */
	override update(): void {
		this.age += this.world.system.tick;
		this.currentAnim = this.anims[`mood${this.mood}`];
		this.pos.y = this.seat + this.lean * 22;
		this.pos.z = -this.lean * 12;
		this.last.x = NaN;
		this.updateQuad();
		// A dim lantern when he concedes; otherwise two sines make an uneven flicker
		const base = this.mood === 3 ? 0.35 : 0.85;
		const f = base + Math.sin(this.age * 9) * 0.05 + Math.sin(this.age * 23) * 0.04 + this.flare;
		// An angry lantern burns red
		this.light.r = f;
		this.light.g = f * (this.mood === 2 ? 0.45 : 0.8);
		this.light.b = f * (this.mood === 2 ? 0.3 : 0.5);
		// The vertex color only scales the ambient part of the light; keep the sprite a
		// little brighter than the room so his silhouette stays readable
		this.tile!.quad.setColor({ r: this.lit.r * 1.6, g: this.lit.g * 1.6, b: this.lit.b * 1.6 });
	}

	/**
	 * Remembers the light map color; `update()` applies a brightened version.
	 *
	 * @param color - The color of the light map at the entity.
	 * @override
	 */
	override setLight(color: Color): void {
		this.lit = { r: color.r, g: color.g, b: color.b };
	}
}
