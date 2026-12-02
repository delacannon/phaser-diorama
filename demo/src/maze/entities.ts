import { AnimationSheet, Entity, type EntitySettings, limit, Timer } from 'phaser-diorama';
import { TILESIZE } from '../level';
import { ITEMS } from './assets';
import { type Cell, DIRS, flood } from './generate';
import type { MazeScene } from './MazeScene';

/** Walking and running speed of the player, in pixels per second. */
const WALK = 140, RUN = 225;
/** Speed of the stalker while it wanders and while it hunts, in pixels per second. */
const DRIFT = 60, HUNT = 165;
/** The stalker notices the player within this distance even without seeing them, in pixels. */
const HEAR = 120;
/** The stalker sees the lantern up to this distance if nothing is in the way, in pixels. */
const SIGHT = 460;

/**
 * Returns the scene an entity lives in. Entities reach the plugin through
 * `entity.world.system`, and the plugin knows its scene.
 *
 * @param entity - Any entity of the maze game.
 *
 * @returns The running MazeScene.
 */
function sceneOf(entity: Entity): MazeScene {
	return entity.world.system.scene as MazeScene;
}

/** The sprites of the key and the flask, generated in assets.ts. */
const itemSheet =new AnimationSheet(ITEMS, 32, 32);
/** The stalker reuses the wisp sprite that the BootScene generates for the shooter demo. */
const wispSheet = new AnimationSheet('wisp', 32, 32);

/**
 * @classdesc
 * The player: an invisible entity that is moved by the plugin's physics (velocity plus
 * collision with the `collision` layer) and carries the camera - that is all a first
 * person view needs.
 */
export class Explorer extends Entity {
	override type = Entity.TYPE.A;
	override size = { x: 20, y: 20 };
	/** View direction on the map, in radians: 0 looks north, positive turns left. */
	angle = 0;
	/** Looking up (+) or down (-), in radians. Only changed by the mouse. */
	pitch = 0;
	/** True while the player is moving with Shift held. */
	running = false;
	/** Phase of the view bobbing; advances with the distance walked. */
	private bob = 0;

	/**
	 * Reads the input, sets the velocity, lets the plugin move the entity and puts the
	 * camera where the entity is.
	 *
	 * @override
	 */
	override update(): void {
		const S = sceneOf(this);
		const k = S.keys, diorama = this.world.system, tick = diorama.tick;
		let forward = 0, side = 0;
		this.running = false;

		if (S.state === 'play') {
			forward = (k.W.isDown || k.UP.isDown ? 1 : 0) - (k.S.isDown || k.DOWN.isDown ? 1 : 0);
			side = (k.A.isDown ? 1 : 0) - (k.D.isDown ? 1 : 0);
			this.angle += ((k.LEFT.isDown || k.Q.isDown ? 1 : 0) - (k.RIGHT.isDown || k.E.isDown ? 1 : 0)) * 2.3 * tick;
			// `mouseDelta` only fills while the pointer is locked (see the POINTER_DOWN handler)
			this.angle -= diorama.mouseDelta.x / 400;
			this.pitch = limit(this.pitch - diorama.mouseDelta.y / 400, -1, 1);
			this.running = k.SHIFT.isDown && (forward !== 0 || side !== 0);
		}
		else if (S.state === 'title') {
			this.angle += tick * 0.2; // Look around slowly behind the title
		}

		// Forward is (-sin, -cos) of the angle; the strafe direction is a quarter turn left of it
		const speed = (this.running ? RUN : WALK) * (forward && side ? Math.SQRT1_2 : 1);
		const a = this.angle;
		this.vel.x = (-Math.sin(a) * forward - Math.cos(a) * side) * speed;
		this.vel.y = (-Math.cos(a) * forward + Math.sin(a) * side) * speed;
		super.update();

		if (forward || side) { this.bob += tick * speed * 0.085; }
		// Camera height 0 is the middle between floor and ceiling of a flat level
		diorama.camera.setPosition(this.pos.x + 10, this.pos.y + 10, Math.sin(this.bob) * 1.2);
		diorama.camera.setRotation(this.pitch, 0, a);
	}
}

/**
 * @classdesc
 * Base of the things to collect. Each one carries its own small point light
 * (`entity.light`), so it glows in the dark and can be spotted from a distance.
 */
export abstract class Item extends Entity {
	override checkAgainst = Entity.TYPE.A;
	override size = { x: 20, y: 20 };
	override scale = 0.6;
	override animSheet = itemSheet;
	/** Frame of the item sheet to show. */
	protected abstract readonly frame: number;
	/** Offset of the hover animation, so that the items do not move in sync. */
	private readonly phase = Math.random() * 6;

	/**
	 * Sets up the one-frame animation.
	 *
	 * @param x - Map position of the collision box, in pixels.
	 * @param y - Map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 *
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [this.frame]);
	}

	/**
	 * Lets the item hover above the floor.
	 *
	 * @override
	 */
	override update(): void {
		this.pos.z = 12 + Math.sin(Timer.time * 3 + this.phase) * 3;
		super.update();
	}

	/**
	 * Called by the plugin while the player overlaps the item: collects it.
	 *
	 * @override
	 */
	override check(): void {
		const S = sceneOf(this);
		if (S.state === 'play') {
			S.collect(this);
			this.kill();
		}
	}
}

/** One of the 3 keys of the exit gate. */
export class Key extends Item {
	protected readonly frame = 0;
	override light = { r: 0.9, g: 0.7, b: 0.2, radius: 90 };
}

/** An oil flask; refills the lantern. */
export class Flask extends Item {
	protected readonly frame = 1;
	override light = { r: 0.5, g: 0.25, b: 0.08, radius: 55 };
}

/**
 * @classdesc
 * The wisp that hunts the player. It drifts from one random tile to the next until it
 * sees the lantern (`entity.canSee()`) or the player comes too close, then it follows
 * the shortest path to the player - a flood fill of the maze grid that it walks downhill.
 */
export class Stalker extends Entity {
	override type = Entity.TYPE.B;
	override checkAgainst = Entity.TYPE.A;
	override size = { x: 16, y: 16 };
	override scale = 1.3;
	override animSheet = wispSheet;
	/** The sprite ignores the light map of the level: the wisp is lit by its own light only. */
	override dynamicLight = false;
	override light = { r: 1, g: 0.2, b: 0.15, radius: 150 };
	/** True while it knows where the player is. */
	hunting = false;
	/** Runs out when the player was neither seen nor heard for a while. */
	private readonly alert = new Timer();
	/** The tile it is heading for. */
	private target: Cell = { x: -1, y: -1 };
	/** Steps to `target` from every tile (see `flood()`); the path is the way downhill. */
	private steps: number[][] = [];

	/**
	 * Sets up the animation.
	 *
	 * @param x - Map position of the collision box, in pixels.
	 * @param y - Map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 *
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.07, [0, 1, 2, 3, 4, 5]);
	}

	/**
	 * Looks for the player, picks the target tile and moves one step along the path.
	 *
	 * @override
	 */
	override update(): void {
		const S = sceneOf(this);
		const player = S.player, solid = S.maze.solid;
		const cx = this.pos.x + 8, cy = this.pos.y + 8;
		const tx = Math.floor(cx / TILESIZE), ty = Math.floor(cy / TILESIZE);
		const playing = S.state === 'play';

		// Senses: a line of sight on the collision map, or simply being close
		const distance = this.distanceTo(player);
		if (playing && (distance < HEAR || (distance < SIGHT && this.canSee(player)))) {
			if (!this.hunting) { S.alarm(); }
			this.alert.set(3.5); // Keeps following the trail this long after losing the player
		}
		this.hunting = playing && this.alert.delta() < 0;

		let goal = this.target;
		if (this.hunting) { goal = S.tileOf(player); }
		else if (this.steps[ty]?.[tx] === undefined || this.steps[ty][tx] <= 0) {
			// Arrived (or just spawned): drift on, now and then towards the player
			goal = Math.random() < 0.35 ? S.tileOf(player) : S.randomTile();
		}
		if (goal.x !== this.target.x || goal.y !== this.target.y) {
			this.target = goal;
			this.steps = flood(solid, goal.x, goal.y);
		}

		// Head for the middle of the neighbour tile that is one step closer to the target;
		// on the target tile itself go straight for the player
		let gx = player.pos.x + 10, gy = player.pos.y + 10;
		const here = this.steps[ty][tx];
		const next = DIRS.find(d => here > 0 && this.steps[ty + d.y][tx + d.x] === here - 1);
		if (next) {
			gx = (tx + next.x + 0.5) * TILESIZE;
			gy = (ty + next.y + 0.5) * TILESIZE;
		}
		const length = Math.hypot(gx - cx, gy - cy) || 1;
		const speed = !playing || (here <= 0 && !this.hunting) ? 0 : this.hunting ? HUNT : DRIFT;
		this.vel.x = ((gx - cx) / length) * speed;
		this.vel.y = ((gy - cy) / length) * speed;

		this.pos.z = 10 + Math.sin(Timer.time * 4) * 4;
		// The light flares up while it hunts
		this.light.radius = (this.hunting ? 210 : 150) * (1 + Math.sin(Timer.time * 9) * 0.08);
		super.update();
	}

	/**
	 * Called by the plugin while the wisp overlaps the player: the run is lost.
	 *
	 * @override
	 */
	override check(): void {
		sceneOf(this).caught();
	}
}
