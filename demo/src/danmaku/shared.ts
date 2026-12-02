import { Entity, type EntitySettings, type Renderer } from 'phaser-diorama';
import { TILESIZE } from '../level';
import type { DanmakuScene } from './DanmakuScene';

// ---------------------------------------------------------------------------
// The playfield: a flat rectangle that hovers above the landscape and travels with
// the camera. All game logic uses "field positions": x from -HALF_W (left) to HALF_W
// (right), y from 0 (top, far from the camera) to FIELD_H (bottom, near the camera).

/** Width of the map, in tiles. Wider than the view at its far end, so no edge shows. */
export const MAP_W = 28;
/** Map x of the middle of the map and of the playfield, in pixels. */
export const CENTER_X = (MAP_W * TILESIZE) / 2;
/** Half the width of the playfield, in pixels on the map. */
export const HALF_W = 200;
/** Depth of the playfield (its extent along map y), in pixels on the map. */
export const FIELD_H = 500;
/** Height of the playfield above the base floor, in world units. The towers end below it. */
export const PLANE = 176;
/** Vertical field of view of the camera, in degrees. */
export const FOV = 42;
/** How far the camera looks down, in radians below the horizon. */
export const PITCH = 61 * (Math.PI / 180);

/**
 * Half the vertical field of view in radians: the top and the bottom edge of the view
 * look down by `PITCH - HALF_FOV` and `PITCH + HALF_FOV`.
 */
const HALF_FOV = (FOV / 2) * (Math.PI / 180);
/**
 * Height of the camera above the playfield, in world units. Chosen so that the view
 * covers exactly the depth of the field plus a margin of 8 at both ends: a ray that
 * looks down by an angle `a` meets the field `height / tan(a)` ahead of the camera.
 */
export const CAM_HEIGHT = (FIELD_H + 16) / (1 / Math.tan(PITCH - HALF_FOV) - 1 / Math.tan(PITCH + HALF_FOV));
/** How far the camera is behind (south of) the bottom edge of the field, in pixels. */
export const CAM_BACK = CAM_HEIGHT / Math.tan(PITCH + HALF_FOV) + 8;

/**
 * Drawing layers. Everything flies at the same height, so sprites that overlap would
 * fight for the depth buffer. Each kind of sprite is therefore pulled towards the
 * camera by this fraction of its distance, along its own view ray: it stays at
 * exactly the same place on screen (just a few percent larger) but is nearer, so
 * the depth test puts it on top. See `FieldEntity.place()`.
 */
export const LAYER = { FOE: 0, ITEM: 0.012, SHOT: 0.024, PLAYER: 0.036, BULLET: 0.05, FX: 0.064 } as const;

/**
 * The running scene; set by `setGame()` in `DanmakuScene.create()`. Entities and
 * pattern helpers reach the state of the game through it (frame time, position of the
 * player, random numbers, score).
 */
export let game: DanmakuScene;

/**
 * Stores the running scene in `game`. Called at the start of `DanmakuScene.create()`,
 * also after a scene restart.
 *
 * @param scene - The scene that has just been created.
 */
export function setGame(scene: DanmakuScene): void {
	game = scene;
}

/**
 * Creates a small seeded random number generator (mulberry32). The same seed always
 * gives the same sequence, which makes the stage reproducible.
 *
 * @param seed - Any integer.
 *
 * @returns A function that returns the next number, from 0 (inclusive) to 1 (exclusive).
 */
export function createRng(seed: number): () => number {
	let a = seed | 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** A script as a generator: every `yield` is a pause in seconds. */
export type Script = Generator<number, void, void>;

/**
 * @classdesc
 * Runs a Script, the timeline format of this game. A script is a generator function
 * that fires bullets or spawns enemies and yields the number of seconds to wait
 * before it goes on:
 *
 * ```ts
 * function* burst(): Script {
 * 	for (let i = 0; i < 3; i++) { ring(x, y, 12, 90, LOOK.ORB_RED); yield 0.4; }
 * }
 * ```
 *
 * Enemies, bosses and the stage itself each own a Routine and step it once per frame.
 */
export class Routine {
	/**
	 * Seconds left until the script goes on.
	 *
	 * @default 0
	 */
	private wait = 0;
	/**
	 * True once the script has run to its end.
	 *
	 * @default false
	 */
	done = false;

	/**
	 * @param script - The running generator, e.g. `new Routine(this.script())`.
	 */
	constructor(private readonly script: Script) {}

	/**
	 * Advances the script. It runs until its pauses add up to more than the elapsed
	 * time, so no event is lost or delayed by a long frame.
	 *
	 * @param dt - Time since the last call, in seconds.
	 */
	step(dt: number): void {
		this.wait -= dt;
		while (this.wait <= 0 && !this.done) {
			const next = this.script.next();
			if (next.done) { this.done = true; }
			else { this.wait += next.value; }
		}
	}
}

/**
 * @classdesc
 * Base of everything on the playfield. It does not use the physics of the plugin at
 * all (`Entity.update()` is never called): a field entity has a field position
 * (`fx`, `fy`) that subclasses change with plain arithmetic, and `place()` turns it
 * into a map position and a sprite position once per frame.
 *
 * The plugin still draws these entities, culls them by sector, lights them and runs
 * its entity checks for those that ask for it.
 *
 * Spawn it with `world.spawnEntity(Class, fx, fy)`: x and y are field positions.
 */
export class FieldEntity extends Entity {
	/** Not affected by gravity. */
	override gravityFactor = 0;
	/** Not tinted by the light map of the landscape far below. */
	override dynamicLight = false;
	/**
	 * The sprite is no upright billboard: it is tilted back to face the pitched camera,
	 * see `init()`, and `draw()` does not turn it.
	 */
	override rotateToView = false;
	/**
	 * Horizontal field position of the center, in pixels: 0 is the middle of the field.
	 *
	 * @default 0
	 */
	fx = 0;
	/**
	 * Vertical field position of the center, in pixels: 0 is the top edge of the field.
	 *
	 * @default 0
	 */
	fy = 0;
	/**
	 * How far the sprite is pulled towards the camera, as a fraction of its distance;
	 * one of the `LAYER` values.
	 *
	 * @default 0
	 */
	layer: number = LAYER.FOE;
	/**
	 * Radius of the body for the hand-written circle tests, in pixels.
	 *
	 * @default 8
	 */
	radius = 8;

	/**
	 * Takes x and y as a field position, tilts the sprite and places it.
	 *
	 * @override
	 *
	 * @param x - Horizontal field position of the center, in pixels.
	 * @param y - Vertical field position of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// `Entity.updateQuad()` would only set the yaw (rotation[1]) of a billboard. We
		// write the pitch (rotation[0]) once: the quad is tilted back by the pitch of
		// the camera and so always faces it.
		this.tile!.quad.rotation[0] = -PITCH;
		this.tile!.setTile(0);
		this.fx = x;
		this.fy = y;
		this.pos.z = PLANE;
		this.place();
	}

	/**
	 * The same as `init()`, for a pooled instance that is reused (see
	 * `enableEntityPool()`).
	 *
	 * @override
	 *
	 * @param x - Horizontal field position of the center, in pixels.
	 * @param y - Vertical field position of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override reset(x: number, y: number, settings?: EntitySettings): void {
		super.reset(x, y, settings);
		this.fx = x;
		this.fy = y;
		this.pos.z = PLANE;
		this.place();
	}

	/**
	 * Replaces `Entity.updateQuad()`: converts the field position to the map position
	 * (the field travels up the map with the camera), writes the position of the
	 * sprite, shifted along the view ray by `layer`, and tells the plugin which sector
	 * the entity is in now, so it is drawn. Call it once per frame, at the end of
	 * `update()`.
	 */
	place(): void {
		const g = game, k = this.layer;
		const x = CENTER_X + this.fx, y = g.fieldTop + this.fy;
		// `pos` is the top left corner of the collision box
		this.pos.x = x - this.size.x / 2;
		this.pos.y = y - this.size.y / 2;
		const quad = this.tile!.quad, p = quad.position;
		// Quad positions are in GL space: (map x, height - TILESIZE / 2, map y). The
		// sprite is centered on the point, k of the way from there to the camera
		p[0] = x + (g.camX - x) * k;
		p[1] = g.planeY + (g.camHeight - g.planeY) * k;
		p[2] = y + (g.camY - y) * k;
		quad._dirty = true;
		// Returns at once while the entity stays in the same sector
		this.world.culledSectors!.moveEntity(this);
	}

	/**
	 * Shows a frame of the sprite sheet. Field entities set their frames by number
	 * instead of using animations.
	 *
	 * @param frame - Frame number on the `animSheet`, 0 based.
	 */
	setFrame(frame: number): void {
		this.tile!.setTile(frame);
	}

	/**
	 * Queues the sprite for drawing, as it is: unlike a billboard it does not have to
	 * be turned to the camera first.
	 *
	 * @override
	 *
	 * @param renderer - The Renderer of the plugin.
	 */
	override draw(renderer: Renderer): void {
		renderer.pushQuad(this.tile!.quad);
	}
}

/**
 * Plane y (GL space) of the playfield: quads and the camera are positioned half a
 * tile below their height above the base floor.
 */
export const PLANE_Y = PLANE - TILESIZE / 2;
