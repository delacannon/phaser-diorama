import { AnimationSheet, Entity, type EntitySettings } from 'phaser-diorama';
import { G } from '../state';

/** Sprite sheet of the door: the 'door' texture, a single frame of 64 x 64 pixels. */
const sheet = new AnimationSheet('door', 64, 64);

/**
 * @classdesc
 * A door that slides up when the player comes near. It is a regular entity,
 * but drawn as a fixed, upright quad instead of a billboard and it blocks
 * other entities through a FIXED collision box.
 *
 * Plugin features shown: non-billboard entities (`rotateToView = false` plus
 * `tile.quad.rotation`), entity vs. entity collisions (`collides`), and reading the
 * collision map of the level. The door is not part of the level geometry or of the
 * collision map: it only blocks entities that collide (the player, the wisps) and, as an
 * entity of type B, stops projectiles.
 */
export class Door extends Entity {
	/**
	 * World units per sprite pixel: the 64 pixel texture fills a whole tile.
	 *
	 * @default 1
	 */
	override scale = 1;
	/**
	 * No gravity; `update()` moves the door up and down itself.
	 *
	 * @default 0
	 */
	override gravityFactor = 0;
	/**
	 * Do not turn the sprite towards the camera: the door keeps the fixed rotation that
	 * `init()` gives its quad.
	 *
	 * @default false
	 */
	override rotateToView = false;
	/** The sprite sheet with the door texture. */
	override animSheet = sheet;
	/**
	 * Type B while the door blocks, so the player's projectiles (which check against B)
	 * hit it; `TYPE.NONE` while it is open.
	 */
	override type: number = Entity.TYPE.B;
	/**
	 * `COLLIDES.FIXED` while the door blocks: in a collision only the other entity is
	 * moved, never the door. `COLLIDES.NEVER` while it is open.
	 */
	override collides: number = Entity.COLLIDES.FIXED;

	/**
	 * True while the player is near and the door is open or opening.
	 *
	 * @default false
	 */
	private open = false;

	/**
	 * Called once after the door was spawned: works out which way the door faces, sizes
	 * and places its collision box and rotates its quad accordingly.
	 *
	 * @override
	 *
	 * @param x - Map x of the top left corner of the door's tile, in pixels.
	 * @param y - Map y of the top left corner of the door's tile, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		// x/y is the top left corner of the door's tile. Doors span the
		// passage between two walls; find out which way that is.
		// `collisionMap.getTile()` takes pixel positions: probe one pixel left of the
		// tile and the first pixel right of it, at half its height. Walls on both sides
		// mean the door runs along the x axis; otherwise along y.
		const ts = this.world.tilesize;
		const map = this.world.collisionMap;
		const alongX = map.getTile(x - 1, y + ts / 2) !== 0 && map.getTile(x + ts, y + ts / 2) !== 0;
		// The collision box: a tile long, 12 pixels thick
		this.size = alongX ? { x: ts, y: 12 } : { x: 12, y: ts };

		// Center the thin box in the tile (6 = half its thickness)
		super.init(alongX ? x : x + ts / 2 - 6, alongX ? y + ts / 2 - 6 : y, settings);
		this.addAnim('idle', 1, [0]);
		// Stand on the floor of the tile, which may be raised
		this.pos.z = this.world.getFloorHeight(x + ts / 2, y + ts / 2);
		// The quad's rotation is [x, y, z] in the renderer's space, where y is the
		// vertical axis. Unrotated, an upright quad spans the map's x axis; a quarter
		// turn around the vertical axis makes it span the map's y axis.
		this.tile!.quad.rotation[1] = alongX ? 0 : Math.PI / 2;
		this.last.x = this.pos.x;
		this.last.y = this.pos.y;
		// Apply position and rotation to the quad now (updateQuad() marks it as changed)
		this.updateQuad();
	}

	/**
	 * Opens the door while the player is near and closes it otherwise, by sliding it
	 * towards its target height. The door does not call `super.update()`: it needs none of
	 * the entity physics, only the sync of its quad.
	 *
	 * @override
	 */
	override update(): void {
		// `distanceTo()` measures between the centers of the two boxes, on the map
		const player = G.player;
		const near = !!player && !player._killed && this.distanceTo(player) < 110;
		// The same sound for opening and closing
		if (near !== this.open) {
			this.open = near;
			G.sfx('door');
		}

		// Slide into the ceiling; stop blocking once there is room to pass
		// Move by at most 150 world units per second towards the target: the floor
		// height when closed, 60 units above it when open
		const base = this.world.getFloorHeight(this.pos.x + this.size.x / 2, this.pos.y + this.size.y / 2);
		const target = base + (this.open ? 60 : 0);
		const step = 150 * this.world.system.tick;
		this.pos.z += Math.max(-step, Math.min(step, target - this.pos.z));

		// The door blocks while its bottom edge is less than 36 units above the floor.
		// Once open it neither collides nor is hit by projectiles (type NONE).
		const blocking = this.pos.z - base < 36;
		this.collides = blocking ? Entity.COLLIDES.FIXED : Entity.COLLIDES.NEVER;
		this.type = blocking ? Entity.TYPE.B : Entity.TYPE.NONE;
		this.updateQuad();
	}

	// Doors are indestructible (but stop projectiles)
	/**
	 * Ignores all damage.
	 *
	 * @override
	 */
	override receiveDamage(): void {}
}
