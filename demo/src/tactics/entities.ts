import { AnimationSheet, type Color, Entity, type EntitySettings, Quad, type Renderer } from 'phaser-diorama';
import { kindFrame, TEX, UNIT_FRAMES, UNIT_H, UNIT_W } from './assets';
import { type Battlefield, TILESIZE } from './map';
import { DIRS, type Unit } from './rules';

/** The unit sheet: frames of 32 x 40 pixels. */
const unitSheet = new AnimationSheet(TEX.UNITS, UNIT_W, UNIT_H);
/** The turn pointer: one frame of 16 x 24. */
const pointerSheet = new AnimationSheet(TEX.POINTER, 16, 24);
/** The effects: frames of 16 x 16. */
const fxSheet = new AnimationSheet(TEX.FX, 16, 16);

/**
 * @classdesc
 * Base of the sprites of this game: an entity without physics that stands at `cx`/`cy`
 * on whatever floor is below (raised tiles, ramps), `lift` units above it. The game
 * logic moves it by tweening these fields.
 */
class Standee extends Entity {
	override gravityFactor = 0;
	override size = { x: 8, y: 8 };
	/** No light map in this level: the world's ambient light colors the sprites. */
	override dynamicLight = false;
	/** Map x of the center, in pixels. */
	cx = 0;
	/** Map y of the center, in pixels. */
	cy = 0;
	/** Height above the floor, in world units. */
	lift = 0;
	/** Opacity, 0..1. */
	alpha = 1;
	/** Tint of the sprite. */
	tint: Color = { r: 1, g: 1, b: 1 };
	/** Diameter of the blob shadow on the ground, in world units; 0 for none. */
	shadowSize = 0;
	/** The blob shadow, created on demand. */
	private shadow: Quad | null = null;

	/** Centers the sprite on (x, y). @override */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.cx = x;
		this.cy = y;
	}

	/** Copies `cx`/`cy`/`lift` to `pos`, standing on the floor. @override */
	override update(): void {
		this.pos.x = this.cx - this.size.x / 2;
		this.pos.y = this.cy - this.size.y / 2;
		this.pos.z = this.world.getFloorHeight(this.cx, this.cy) + this.lift;
		this.last.x = NaN; // Moved from outside: keeps the sector up to date for culling
		this.currentAnim?.update();
		this.updateQuad();
		if (this.tile) {
			this.tile.quad.setColor(this.tint);
			this.tile.quad.setAlpha(this.alpha);
		}
	}

	/**
	 * Places the blob shadow: flat on the floor below the sprite, whatever `lift` is.
	 * The higher the sprite, the smaller and fainter the shadow, which is what makes
	 * hops and flying arrows readable. On ramps the corners follow the slope.
	 */
	private placeShadow(): void {
		const world = this.world;
		const quad = this.shadow ??= new Quad(1, 1, world.system.image(TEX.SHADOW));
		const k = Math.max(0.35, 1 - this.lift / 160);
		const size = this.shadowSize * k, r = size / 2;
		const x = this.cx, y = this.cy;
		const floor = world.getFloorHeight(x, y);
		quad.setSize(size, size);
		quad.setRotation(-Math.PI / 2, 0, 0); // Lying on the ground; local +y points north
		// A little above the tile markers, so they do not flicker against each other
		quad.setPosition(x, floor - TILESIZE / 2 + 2.5, y);
		const sw = world.getFloorHeight(x - r, y + r), se = world.getFloorHeight(x + r, y + r);
		const nw = world.getFloorHeight(x - r, y - r), ne = world.getFloorHeight(x + r, y - r);
		quad.setCornerLift(sw - floor, se - floor, nw - floor, ne - floor);
		quad.setColor({ r: 0, g: 0, b: 0 });
		quad.setAlpha(0.42 * k * this.alpha);
	}

	/** Draws the shadow first, then the sprite; nothing when invisible. @override */
	override draw(renderer: Renderer): void {
		if (this.alpha <= 0) { return; }
		if (this.shadowSize > 0) {
			this.placeShadow();
			renderer.pushQuad(this.shadow!);
		}
		super.draw(renderer);
	}
}

/**
 * @classdesc
 * The sprite of a unit. It shows the front or the back of the unit depending on where
 * the unit faces relative to the camera, and mirrors it to look left or right, so
 * rotating the camera around the battlefield turns the units with it.
 */
export class UnitSprite extends Standee {
	/** A 40 pixel sprite is 80 world units tall: more than a tile, as in the genre. */
	override scale = 2;
	override animSheet = unitSheet;
	/** Drawn after the tile markers. */
	override zIndex = 2;
	override shadowSize = 44;
	/** The unit this sprite shows; set through the spawn settings. */
	unit!: Unit;
	/** A pose that replaces the idle animation, or null. */
	pose: 'strike' | 'hurt' | null = null;

	/** Creates the animations of the unit's kind. @override */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		const base = kindFrame(this.unit.kind);
		// Different breathing speeds, so a group does not bob in unison
		const t = 0.45 + (this.unit.id % 4) * 0.04;
		this.addAnim('front', t, [base + UNIT_FRAMES.FRONT, base + UNIT_FRAMES.FRONT + 1]);
		this.addAnim('back', t, [base + UNIT_FRAMES.BACK, base + UNIT_FRAMES.BACK + 1]);
		this.addAnim('strike', 1, [base + UNIT_FRAMES.STRIKE]);
		this.addAnim('hurt', 1, [base + UNIT_FRAMES.HURT]);
		this.currentAnim = this.anims.front;
	}

	/** Picks front or back and the mirroring from the camera's yaw. @override */
	override update(): void {
		const yaw = this.world.system.camera.rotation[1];
		const [fx, fy] = DIRS[this.unit.facing];
		// The camera looks along (-sin yaw, -cos yaw); its right is (cos yaw, -sin yaw)
		const away = fx * -Math.sin(yaw) + fy * -Math.cos(yaw);
		const right = fx * Math.cos(yaw) - fy * Math.sin(yaw);
		const anim = this.pose ?? (away > 0.01 ? 'back' : 'front');
		if (this.currentAnim !== this.anims[anim]) { this.currentAnim = this.anims[anim]; }
		this.flipX = this.pose || away <= 0.01 ? right < -0.01 : right > 0.01;
		super.update();
	}
}

/**
 * @classdesc
 * The pointer that hovers over the unit whose turn it is.
 */
export class TurnPointer extends Standee {
	override scale = 1.4;
	override animSheet = pointerSheet;
	override zIndex = 3;
	/** Seconds since spawn, for the bobbing. */
	private time = 0;

	/** @override */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.tint = { r: 1.3, g: 1.3, b: 1.3 };
	}

	/** Bobs up and down. @override */
	override update(): void {
		this.time += this.world.system.tick;
		this.lift = 100 + Math.sin(this.time * 4) * 5;
		super.update();
	}
}

/**
 * @classdesc
 * An arrow, a fireball or a sparkle: a glowing effect sprite. The scene tweens it.
 */
export class Effect extends Standee {
	override scale = 1.8;
	override animSheet = fxSheet;
	override zIndex = 4;
	override shadowSize = 16;
	/** First frame of the animation; set through the spawn settings. */
	frames: number[] = [0];

	/** @override */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 0.08, this.frames);
		this.tint = { r: 1.4, g: 1.4, b: 1.4 };
	}
}

/** A group of marked tiles: one color, one set of tiles. */
interface MarkLayer {
	color: Color;
	alpha: number;
	/** True for a slow pulse of the alpha. */
	pulse: boolean;
	quads: Quad[];
}

/**
 * @classdesc
 * Colored panels that lie on tiles: the blue move range, the red attack range, the
 * yellow area of an attack and the cursor. Each panel is a flat Quad with the panel
 * texture; on ramps its corners are lifted to the slope with `quad.setCornerLift()`.
 *
 * The entity has no sprite of its own: it registers with the sector culling by hand
 * and pushes its quads in `draw()`. The camera is outside the map, so every sector,
 * and with it this entity, is drawn.
 */
export class TileMarks extends Entity {
	override gravityFactor = 0;
	override zIndex = 1;
	/** The terrain; set through the spawn settings. */
	field!: Battlefield;
	/** The layers by name, drawn in insertion order. */
	private readonly layers = new Map<string, MarkLayer>();
	/** Seconds since spawn, for pulsing. */
	private time = 0;

	/** Registers with the sector culling, as there is no sprite to do it. @override */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.world.culledSectors?.moveEntity(this);
	}

	/**
	 * Replaces the tiles of a layer.
	 *
	 * @param name - Layer name, e.g. 'move'.
	 * @param tiles - The tiles to mark; an empty list clears the layer.
	 * @param color - Tint of the panels.
	 * @param alpha - Opacity of the panels.
	 * @param pulse - True to let them pulse.
	 */
	set(name: string, tiles: Iterable<{ x: number; y: number }>, color: number, alpha = 0.8, pulse = false): void {
		const quads: Quad[] = [];
		const image = this.world.system.image(TEX.PANEL);
		const c = { r: ((color >> 16) & 255) / 255, g: ((color >> 8) & 255) / 255, b: (color & 255) / 255 };
		for (const t of tiles) {
			const [nw, ne, sw, se] = this.field.corners(t.x, t.y);
			const mid = (nw + ne + sw + se) / 4;
			const quad = new Quad(TILESIZE - 4, TILESIZE - 4, image);
			// Flat on the ground: rotated to face up. Local +y then points north.
			quad.setRotation(-Math.PI / 2, 0, 0);
			quad.setPosition((t.x + 0.5) * TILESIZE, mid - TILESIZE / 2 + 1.5, (t.y + 0.5) * TILESIZE);
			if (nw !== ne || nw !== sw || nw !== se) {
				// A ramp: bottom left/right are the south corners, top left/right the north ones
				quad.setCornerLift(sw - mid, se - mid, nw - mid, ne - mid);
			}
			quad.setColor(c);
			quad.setAlpha(alpha);
			quads.push(quad);
		}
		this.layers.set(name, { color: c, alpha, pulse, quads });
	}

	/** Removes all panels of a layer. */
	clear(name: string): void {
		this.layers.delete(name);
	}

	/** Pulses the layers that want it. @override */
	override update(): void {
		this.time += this.world.system.tick;
		const k = 0.75 + Math.sin(this.time * 5) * 0.25;
		for (const layer of this.layers.values()) {
			if (layer.pulse) { for (const q of layer.quads) { q.setAlpha(layer.alpha * k); } }
		}
	}

	/** Pushes all panels. @override */
	override draw(renderer: Renderer): void {
		for (const layer of this.layers.values()) {
			for (const q of layer.quads) { renderer.pushQuad(q); }
		}
	}
}
