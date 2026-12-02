import * as Phaser from 'phaser';
import { AnimationSheet, Entity, type EntitySettings, type PointLight, STAIRS, Timer } from 'phaser-diorama';
import { Explosion, Spark } from '../entities/Particles';
import { setupDiorama } from '../game';
import { buildLevel, TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { G } from '../state';

/**
 * "Wisp Crypt" - a classic grid based dungeon crawler.
 *
 * This demo shows that the plugin does not force its Impact style physics on
 * you: nothing here uses velocities or collision traces. The player and the
 * monsters live on tile coordinates; every step and every 90° turn is a
 * Phaser tween, and the scene just copies the tweened values to the
 * Diorama camera and entities. The game is turn based - the monsters
 * move whenever the player has moved.
 *
 * The HUD is made of regular Phaser Game Objects on top of the 3D view.
 *
 *   # wall   . floor   D door   m monster   h potion   X exit   P start
 *   o c      lamps
 *
 * The map of the crypt: 20 x 14 tiles, one string per tile row (north at the top). It is
 * turned into level data by `buildLevel()` (level.ts); the letters come back as markers.
 */
const MAP = [
	'####################',
	'#P..#......#.......#',
	'#...D..m...D...h...#',
	'#...#......#.......#',
	'##D###..####..m....#',
	'#....#..#..#####D###',
	'#.h..#..#..........#',
	'#....#..D....o.....#',
	'###.##..#......m...#',
	'#...#...####..######',
	'#.m.#......#..#....#',
	'#...D..c...D..D..X.#',
	'#...#......#..#....#',
	'####################'
];

/** Duration of one step from tile to tile, in milliseconds (Phaser tween time). */
const STEP_TIME = 220;
/** Duration of a 90° turn, in milliseconds. */
const TURN_TIME = 180;
/** The highest floor difference between two tiles that can be walked. */
const MAX_STEP = 18;
/**
 * The tile offset of one step for each facing: 0 = north, 1 = east, 2 = south, 3 = west
 * (clockwise; north is towards smaller map y).
 */
const DIRS = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
/** The letters shown in the HUD for the four facings, in the order of `DIRS`. */
const COMPASS = ['N', 'E', 'S', 'W'];

/** Sprite sheet of the monsters: the 'wisp' texture, frames of 32 x 32 pixels. */
const wispSheet = new AnimationSheet('wisp', 32, 32);
/** Sprite sheet of the potion: the 'pickups' texture, frames of 16 x 16 pixels. */
const pickupSheet = new AnimationSheet('pickups', 16, 16);
/** Sprite sheet of the exit: the 'portal' texture, frames of 32 x 32 pixels. */
const portalSheet = new AnimationSheet('portal', 32, 32);
/** Sprite sheet of the doors: the 'door' texture, one frame of 64 x 64 pixels. */
const doorSheet = new AnimationSheet('door', 64, 64);

/**
 * @classdesc
 * Base for everything that sits on a tile. `update()` deliberately does not
 * call the plugin's physics (Entity.update): the position is set directly,
 * or tweened by the scene.
 *
 * The plugin's Entity is still used for what it is good at here: a sprite in the 3D world
 * with animations, sector culling and an optional point light.
 */
class GridEntity extends Entity {
	/**
	 * Tile column the entity is on. This is the logical position: it changes at the
	 * start of a move, while the sprite is tweened there.
	 *
	 * @default 0
	 */
	gx = 0;
	/**
	 * Tile row the entity is on.
	 *
	 * @default 0
	 */
	gy = 0;
	/** Height above the floor. */
	hover = 0;
	/**
	 * No gravity. It would not act anyway, because `Entity.update()` is never called.
	 *
	 * @default 0
	 */
	override gravityFactor = 0;

	/**
	 * Called once after the entity was spawned: derives the tile position from the spawn
	 * position and puts the entity on the floor.
	 *
	 * @override
	 *
	 * @param x - Map x of the top left corner of the entity's tile, in pixels.
	 * @param y - Map y of the top left corner of the entity's tile, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.gx = Math.floor(x / TILESIZE);
		this.gy = Math.floor(y / TILESIZE);
		this.snapToFloor();
	}

	/**
	 * Centers the entity on a tile position (which may be fractional while tweening).
	 *
	 * @param gx - Tile column.
	 * @param gy - Tile row.
	 */
	place(gx: number, gy: number): void {
		// `pos` is the top left corner of the collision box, in map pixels
		this.pos.x = (gx + 0.5) * TILESIZE - this.size.x / 2;
		this.pos.y = (gy + 0.5) * TILESIZE - this.size.y / 2;
	}

	/**
	 * Sets the height of the entity to the floor height below its center plus `hover`.
	 * `world.getFloorHeight()` treats stairs as a ramp, so entities glide up and down them.
	 */
	snapToFloor(): void {
		this.pos.z = this.world.getFloorHeight(this.pos.x + this.size.x / 2, this.pos.y + this.size.y / 2) + this.hover;
	}

	/**
	 * Replaces the physics update of the plugin: only follows the floor, advances the
	 * animation and syncs the sprite with the position.
	 *
	 * @override
	 */
	override update(): void {
		// `updateQuad()` moves the entity to another sector of the world (for culling)
		// only when `pos` differs from `last`. Entity.update() would store `last`; here
		// NaN makes the comparison always true.
		this.last.x = NaN; // Always keep the sector up to date; tweens move us
		this.snapToFloor();
		this.currentAnim?.update();
		this.updateQuad();
	}
}

/**
 * @classdesc
 * A wisp that guards the crypt. It has 3 health, sleeps until the player comes close and
 * then moves one tile per turn towards the player. All of its behaviour is in the scene
 * (`CrawlerScene.endTurn()`); the entity is only the hovering sprite with its light.
 */
class Monster extends GridEntity {
	/** Collision box on the map, in pixels; only used to center the sprite on its tile. */
	override size = { x: 20, y: 20 };
	/**
	 * World units per sprite pixel: the 32 pixel frame is 40 units big.
	 *
	 * @default 1.25
	 */
	override scale = 1.25;
	/**
	 * Not tinted by the light map: wisps glow.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	/** A dim violet point light (radius 90 world units) that moves with the monster. */
	override light = { r: 0.5, g: 0.2, b: 0.75, radius: 90 };
	/** The sprite sheet with the hover animation. */
	override animSheet = wispSheet;
	/**
	 * Hit points; the player's attacks deal 1 or 2.
	 *
	 * @default 3
	 */
	override health = 3;
	/**
	 * True once the monster has noticed the player (or was hit); only then it moves.
	 *
	 * @default false
	 */
	awake = false;
	/** Random phase of the hovering, in radians, so monsters do not bob in sync. */
	private readonly phase = Math.random() * 6;

	/**
	 * Called once after the monster was spawned: adds the animation and centers the
	 * monster on its tile.
	 *
	 * @override
	 *
	 * @param x - Map x of the top left corner of the monster's tile, in pixels.
	 * @param y - Map y of the top left corner of the monster's tile, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('hover', 0.1, [0, 1, 2, 3, 4, 5]).gotoRandomFrame();
		this.place(this.gx, this.gy);
	}

	/**
	 * Lets the monster bob 5 to 11 world units above the floor.
	 *
	 * @override
	 */
	override update(): void {
		// `Timer.time` is the plugin's game clock, in seconds
		this.hover = 8 + Math.sin(Timer.time * 3 + this.phase) * 3;
		super.update();
	}
}

/**
 * @classdesc
 * A healing potion (the heart of the 'pickups' texture) with a faint red glow. The scene
 * removes it when the player steps on its tile while hurt.
 */
class Potion extends GridEntity {
	/** Collision box on the map, in pixels; only used to center the sprite on its tile. */
	override size = { x: 16, y: 16 };
	/**
	 * World units per sprite pixel: the 16 pixel frame is 16 units big.
	 *
	 * @default 1
	 */
	override scale = 1;
	/**
	 * Floats 4 world units above the floor.
	 *
	 * @default 4
	 */
	override hover = 4;
	/** A dim red point light, radius 60 world units. */
	override light = { r: 0.6, g: 0.15, b: 0.2, radius: 60 };
	/** The sprite sheet of the pickups. */
	override animSheet = pickupSheet;

	/**
	 * Called once after the potion was spawned: shows frame 0 (the heart) and centers the
	 * potion on its tile.
	 *
	 * @override
	 *
	 * @param x - Map x of the top left corner of the potion's tile, in pixels.
	 * @param y - Map y of the top left corner of the potion's tile, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.place(this.gx, this.gy);
	}
}

/**
 * @classdesc
 * The portal that ends the level when the player steps onto its tile: a pulsing ring
 * with a bright cyan light that can be seen from afar.
 */
class Exit extends GridEntity {
	/** Collision box on the map, in pixels; only used to center the sprite on its tile. */
	override size = { x: 20, y: 20 };
	/**
	 * World units per sprite pixel: the 32 pixel frame is 51.2 units big.
	 *
	 * @default 1.6
	 */
	override scale = 1.6;
	/**
	 * Floats 4 world units above the floor.
	 *
	 * @default 4
	 */
	override hover = 4;
	/**
	 * Not tinted by the light map: the portal glows.
	 *
	 * @default false
	 */
	override dynamicLight = false;
	/** A cyan point light, radius 120 world units. */
	override light = { r: 0.3, g: 0.8, b: 1, radius: 120 };
	/** The sprite sheet of the portal. */
	override animSheet = portalSheet;

	/**
	 * Called once after the exit was spawned: adds the pulsing animation (the last frames
	 * of the portal sheet, back and forth) and centers the exit on its tile.
	 *
	 * @override
	 *
	 * @param x - Map x of the top left corner of the exit's tile, in pixels.
	 * @param y - Map y of the top left corner of the exit's tile, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('spin', 0.09, [4, 5, 6, 7, 6, 5]);
		this.place(this.gx, this.gy);
	}
}

/**
 * @classdesc
 * A door: an upright quad across the passage that slides up when opened.
 *
 * Like the Door of the shooter it is a non-billboard entity (`rotateToView = false`),
 * but here it does not collide with anything: whether a tile can be entered is decided
 * by the scene (`CrawlerScene.canPass()`), which looks at `isOpen`.
 */
class GridDoor extends GridEntity {
	/** Collision box in pixels; `init()` swaps it for doors that run along the y axis. */
	override size = { x: 64, y: 12 };
	/**
	 * World units per sprite pixel: the 64 pixel texture fills a whole tile.
	 *
	 * @default 1
	 */
	override scale = 1;
	/**
	 * Do not turn the sprite towards the camera; the quad keeps the rotation set in
	 * `init()`.
	 *
	 * @default false
	 */
	override rotateToView = false;
	/** The sprite sheet with the door texture. */
	override animSheet = doorSheet;
	/**
	 * True once the door was opened; it then no longer blocks. Doors never close again.
	 *
	 * @default false
	 */
	isOpen = false;
	/** How far the door has slid up; tweened by the scene. */
	lift = 0;

	/**
	 * Called once after the door was spawned: works out which way the door faces, rotates
	 * its quad accordingly and centers the door on its tile.
	 *
	 * @override
	 *
	 * @param x - Map x of the top left corner of the door's tile, in pixels.
	 * @param y - Map y of the top left corner of the door's tile, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		// Doors span the passage between two walls; find out which way that is
		// `collisionMap.getTile()` takes pixel positions: probe the tiles to the left
		// and to the right at half the tile's height (32). Walls on both sides mean the
		// door runs along the x axis.
		const map = this.world.collisionMap;
		const alongX = map.getTile(x - 1, y + 32) !== 0 && map.getTile(x + TILESIZE, y + 32) !== 0;
		this.size = alongX ? { x: 64, y: 12 } : { x: 12, y: 64 };
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		// Rotation around the vertical axis of the renderer's space: unrotated the quad
		// spans the map's x axis, a quarter turn makes it span the y axis
		this.tile!.quad.rotation[1] = alongX ? 0 : Math.PI / 2;
		this.place(this.gx, this.gy);
	}

	/**
	 * Applies the tweened `lift` as the height above the floor.
	 *
	 * @override
	 */
	override update(): void {
		this.hover = this.lift;
		super.update();
	}
}

/**
 * The things the player can do with one key press. Moving, attacking and waiting take a
 * turn (the monsters act afterwards); turning on the spot does not.
 */
type Action = 'forward' | 'back' | 'left' | 'right' | 'turnLeft' | 'turnRight' | 'attack' | 'wait';

/**
 * @classdesc
 * The scene of the dungeon crawler "Wisp Crypt" (see the description at the top of this
 * file). The whole game state lives in this class as plain tile coordinates; the plugin
 * is only the view. Every frame `update()` copies the tweened `view` object to the
 * Diorama camera.
 *
 * Plugin features shown: a level built from the same ASCII helper as the shooter (with
 * heights and stairs), entities without physics, non-billboard doors, dynamic point
 * lights (a torch that follows the camera), `world.flash()`, fog and ambient light, and a
 * HUD made of Phaser Text and Graphics objects on top of the view.
 */
export class CrawlerScene extends DioramaScene {
	/** Tile position and facing (0 = north, clockwise). */
	private gx = 0;
	/**
	 * Tile row of the player.
	 *
	 * @default 0
	 */
	private gy = 0;
	/**
	 * The direction the player faces, as an index into `DIRS`: 0 = north, 1 = east,
	 * 2 = south, 3 = west.
	 *
	 * @default 1
	 */
	private facing = 1;
	/**
	 * What the camera shows. These plain numbers are the tween targets:
	 * tile coordinates (fractional while moving), eye height, view angle.
	 * `z` is the floor height below the player in world units, `angle` the camera yaw in
	 * radians and `bob` a vertical offset in world units for the head bob.
	 */
	private readonly view = { x: 0, y: 0, z: 0, angle: 0, bob: 0 };

	/**
	 * The player's health; the game is lost at 0.
	 *
	 * @default 10
	 */
	private hp = 10;
	/**
	 * The health the player starts with and potions fill up to.
	 *
	 * @default 10
	 */
	private readonly maxHp = 10;
	/**
	 * True while a tween of the player or the monsters' turn is running; no new action is
	 * started until then.
	 *
	 * @default false
	 */
	private busy = false;
	/**
	 * The action of the last key pressed while `busy`; it runs as soon as the current
	 * action is done.
	 *
	 * @default null
	 */
	private queued: Action | null = null;
	/**
	 * True once the game is won or lost; then only "attack" (which restarts) is accepted.
	 *
	 * @default false
	 */
	private over = false;

	/** The monsters that are alive. */
	private monsters: Monster[] = [];
	/** The potions that have not been drunk yet. */
	private potions: Potion[] = [];
	/** All doors of the level, open or not. */
	private doors: GridDoor[] = [];
	/**
	 * The exit portal of the level.
	 *
	 * @default null
	 */
	private exit: Exit | null = null;
	/** Which tiles the minimap shows, as `explored[tileY][tileX]`. */
	private explored: boolean[][] = [];
	/** The player's torch: a dynamic point light that `update()` moves with the camera. */
	private torch!: PointLight;

	/** The status line at the top left: health and facing. */
	private hud!: Phaser.GameObjects.Text;
	/** The message log at the bottom left. */
	private log!: Phaser.GameObjects.Text;
	/** The large text in the middle of the screen when the game is over. */
	private banner!: Phaser.GameObjects.Text;
	/** The minimap in the top right corner, redrawn every frame. */
	private minimap!: Phaser.GameObjects.Graphics;
	/** The last (up to four) messages of the log, oldest first. */
	private logLines: string[] = [];

	/**
	 * Registers the scene under the key `crawler`.
	 */
	constructor() {
		super('crawler');
	}

	/**
	 * Sets up the 3D view and the world settings, creates the HUD objects, binds the keys
	 * and starts the level. Called by Phaser when the scene starts.
	 */
	create(): void {
		// setup() creates the renderer, camera, world and view for this scene
		const diorama = setupDiorama(this.diorama, { fov: 70 });
		const world = diorama.world;
		G.sfx = createSfx(this);

		// Registering is what lets level data refer to entity classes by name. This
		// scene spawns everything by class (the level's entity list stays empty), so it
		// is not strictly needed here.
		world.registerEntities({ Monster, Potion, Exit, GridDoor, Spark, Explosion });
		world.gravity = 6; // Only used by the spark particles
		world.clearColor = [0, 0, 0];
		// A dark crypt: dim everything, the player's torch does the rest
		world.ambient = { r: 0.5, g: 0.5, b: 0.58 };
		// Dense fog: it starts one tile ahead and is at its maximum after 420 units
		diorama.renderer.setFog(0x05070a, 64, 420);

		// Plain Phaser Game Objects as HUD
		// (they are drawn above the plugin's view, which sits at a depth of -1000)
		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f0e6d0', stroke: '#000', strokeThickness: 4 };
		this.hud = this.add.text(12, 10, '', style);
		this.log = this.add.text(12, this.scale.height - 12, '', { ...style, fontSize: '15px' }).setOrigin(0, 1);
		this.banner = this.add.text(this.scale.width / 2, this.scale.height / 2 - 40, '', {
			...style, fontSize: '34px', align: 'center'
		}).setOrigin(0.5);
		// 20 tiles of 6 pixels, 12 pixels from the right edge
		this.minimap = this.add.graphics().setPosition(this.scale.width - 20 * 6 - 12, 12);

		// Actions are triggered by key events, not polled: one press, one action
		const keyboard = this.input.keyboard!;
		const bind = (keys: string, action: Action): void => {
			for (const key of keys.split(',')) {
				keyboard.on(`keydown-${key}`, () => this.act(action));
			}
		};
		bind('W,UP', 'forward');
		bind('S,DOWN', 'back');
		bind('A', 'left');
		bind('D', 'right');
		bind('Q,LEFT', 'turnLeft');
		bind('E,RIGHT', 'turnRight');
		bind('SPACE,ENTER', 'attack');
		bind('PERIOD', 'wait');
		this.input.on(Phaser.Input.Events.POINTER_DOWN, () => this.act('attack'));

		this.startLevel();
	}

	/**
	 * (Re)builds the level, spawns its entities and lights and resets the game state.
	 * Called at the start and to play again after the game is over.
	 */
	private startLevel(): void {
		const world = this.diorama.world;
		// Tweens of the previous game must not move the new one
		this.tweens.killAll();
		// The same helper as the shooter: an ASCII map plus rectangles of raised floors
		// and ceilings (in height steps of 16 units) and a stair tile that ascends east
		const { level, lamps, markers } = buildLevel({
			map: MAP,
			floorHeights: [[12, 1, 18, 4, 1], [13, 7, 16, 8, 2]],
			ceilingHeights: [[12, 1, 18, 4, 1], [9, 6, 18, 8, 2]],
			stairs: [[12, 7, STAIRS.EAST]]
		});
		// Replaces the previous level, including its entities and lights
		world.loadLevel(level);

		// The scene keeps its own lists of the entities, by kind: it has to find them by
		// tile position all the time. spawnEntity() returns the new entity; the position
		// passed is the top left corner of the tile (each init() centers the entity).
		this.monsters = [];
		this.potions = [];
		this.doors = [];
		this.exit = null;
		for (const { ch, x, y } of markers) {
			const px = x * TILESIZE, py = y * TILESIZE;
			if (ch === 'P') { this.gx = x; this.gy = y; }
			else if (ch === 'm') { this.monsters.push(world.spawnEntity(Monster, px, py)); }
			else if (ch === 'h') { this.potions.push(world.spawnEntity(Potion, px, py)); }
			else if (ch === 'D') { this.doors.push(world.spawnEntity(GridDoor, px, py)); }
			else if (ch === 'X') { this.exit = world.spawnEntity(Exit, px, py); }
		}

		// Lamps glow softly; the torch is carried by the player
		// Both are PointLights in `world.lights`: map position in pixels, height and
		// radius in world units, color components from 0 to 1 (or above). The lamps get
		// their 0xRRGGBB color at half strength.
		for (const lamp of lamps) {
			const c = lamp.color;
			world.lights.push({
				x: (lamp.x + 0.5) * TILESIZE, y: (lamp.y + 0.5) * TILESIZE, z: 60, radius: 190,
				r: ((c >> 16) & 0xff) / 255 * 0.5, g: ((c >> 8) & 0xff) / 255 * 0.5, b: (c & 0xff) / 255 * 0.5
			});
		}
		// The torch object is kept: update() changes its position and color every frame
		this.torch = { x: 0, y: 0, z: 0, radius: 230, r: 1, g: 0.7, b: 0.4 };
		world.lights.push(this.torch);

		// Start facing east, with the view on the player's tile
		this.facing = 1;
		this.hp = this.maxHp;
		this.busy = false;
		this.queued = null;
		this.over = false;
		this.view.x = this.gx;
		this.view.y = this.gy;
		this.view.z = this.floorAt(this.gx, this.gy);
		this.view.angle = this.angleFor(this.facing);
		this.view.bob = 0;
		this.explored = MAP.map(row => new Array<boolean>(row.length).fill(false));
		this.logLines = [];
		this.banner.setText('');
		this.say('You enter the crypt. Find the portal.');
		this.say('WASD move  Q/E turn  Space attack');
		this.explore();
	}

	// ------------------------------------------------------------------
	// Grid helpers

	/**
	 * Converts a facing into a camera yaw. The yaw of the Diorama camera is 0 when
	 * looking north and grows counter clockwise, while the facings count clockwise.
	 *
	 * @param facing - 0 = north, 1 = east, 2 = south, 3 = west.
	 *
	 * @returns The yaw in radians.
	 */
	private angleFor(facing: number): number {
		return -facing * (Math.PI / 2);
	}

	/**
	 * Floor height at the center of a tile (stairs: the middle of the ramp).
	 *
	 * @param gx - Tile column.
	 * @param gy - Tile row.
	 *
	 * @returns The height above the base floor, in world units.
	 */
	private floorAt(gx: number, gy: number): number {
		return this.diorama.world.getFloorHeight((gx + 0.5) * TILESIZE, (gy + 0.5) * TILESIZE);
	}

	/**
	 * Finds the monster on a tile.
	 *
	 * @param gx - Tile column.
	 * @param gy - Tile row.
	 *
	 * @returns The monster, or undefined if there is none on the tile.
	 */
	private monsterAt(gx: number, gy: number): Monster | undefined {
		return this.monsters.find(m => m.gx === gx && m.gy === gy);
	}

	/**
	 * Finds the door on a tile.
	 *
	 * @param gx - Tile column.
	 * @param gy - Tile row.
	 *
	 * @returns The door (open or closed), or undefined if the tile has none.
	 */
	private doorAt(gx: number, gy: number): GridDoor | undefined {
		return this.doors.find(d => d.gx === gx && d.gy === gy);
	}

	/**
	 * Can something walk from one tile to a neighbouring one? Walls, closed doors and
	 * ledges block.
	 *
	 * @param fromX - Tile column to start from.
	 * @param fromY - Tile row to start from.
	 * @param toX - Tile column of the target.
	 * @param toY - Tile row of the target.
	 *
	 * @returns True if the target tile can be entered from the start tile. Monsters and
	 * the player on the target tile are not considered.
	 */
	private canPass(fromX: number, fromY: number, toX: number, toY: number): boolean {
		// The collision map of the level is read directly as a grid, `data[tileY][tileX]`,
		// instead of tracing a movement through it
		const map = this.diorama.world.collisionMap;
		if (toX < 0 || toY < 0 || toX >= map.width || toY >= map.height || map.data[toY][toX]) { return false; }
		const door = this.doorAt(toX, toY);
		if (door && !door.isOpen) { return false; }
		// One height step (16 units) can be walked, and so can stairs, whose tile
		// center is half way up; a higher ledge blocks
		return Math.abs(this.floorAt(toX, toY) - this.floorAt(fromX, fromY)) <= MAX_STEP;
	}

	// ------------------------------------------------------------------
	// Player actions

	/**
	 * Starts an action of the player, or remembers it if another one is still running.
	 * Called by the key and pointer handlers. Once the game is over, "attack" starts a
	 * new game and everything else is ignored.
	 *
	 * @param action - What the player wants to do.
	 */
	private act(action: Action): void {
		if (this.over) {
			if (action === 'attack' && !this.busy) { this.startLevel(); }
			return;
		}
		if (this.busy) {
			this.queued = action; // Remember one key press while a tween is running
			return;
		}

		// Sidesteps and steps back are steps in a facing relative to the current one:
		// +1 = to the right, +2 = backwards, +3 = to the left
		switch (action) {
			case 'turnLeft': this.turn(-1); break;
			case 'turnRight': this.turn(1); break;
			case 'forward': this.step(this.facing); break;
			case 'back': this.step(this.facing + 2); break;
			case 'left': this.step(this.facing + 3); break;
			case 'right': this.step(this.facing + 1); break;
			case 'attack': this.attack(); break;
			case 'wait': this.endTurn(); break;
		}
	}

	/** Called when a tween finished: run the buffered key press, if any. */
	private done(): void {
		this.busy = false;
		const next = this.queued;
		this.queued = null;
		if (next) { this.act(next); }
	}

	/**
	 * Turns the player by 90°. Turning does not take a turn: the monsters do not act.
	 *
	 * @param by - -1 to turn left, 1 to turn right.
	 */
	private turn(by: number): void {
		this.busy = true;
		this.facing = (this.facing + by + 4) % 4;
		// The angle keeps counting up or down, so the tween always takes the short way
		// (it is not wrapped into one full turn). Turning right decreases the yaw.
		this.tweens.add({
			targets: this.view,
			angle: this.view.angle - by * (Math.PI / 2),
			duration: TURN_TIME,
			ease: 'Sine.easeInOut',
			onComplete: () => this.done()
		});
	}

	/**
	 * Tries to move the player one tile. Opens a closed door in the way instead, and
	 * bumps into walls, ledges and monsters.
	 *
	 * @param direction - The facing to move in; values above 3 wrap around.
	 */
	private step(direction: number): void {
		const d = DIRS[direction % 4];
		const tx = this.gx + d.x, ty = this.gy + d.y;

		// Walking into a closed door opens it (and takes a turn)
		const door = this.doorAt(tx, ty);
		if (door && !door.isOpen) {
			this.openDoor(door);
			return;
		}

		if (!this.canPass(this.gx, this.gy, tx, ty) || this.monsterAt(tx, ty)) {
			this.bump(d);
			return;
		}

		// The logical position changes right away; the view is tweened after it. `z`
		// goes to the floor height of the new tile, which walks the camera up and down
		// steps and stairs.
		this.busy = true;
		this.gx = tx;
		this.gy = ty;
		this.tweens.add({
			targets: this.view,
			x: tx,
			y: ty,
			z: this.floorAt(tx, ty),
			duration: STEP_TIME,
			ease: 'Sine.easeInOut',
			onComplete: () => {
				this.arrive();
				this.endTurn();
			}
		});
		// A little head bob for each step
		// (down by 3 units in the first half of the step and back up in the second)
		this.tweens.add({ targets: this.view, bob: -3, duration: STEP_TIME / 2, yoyo: true, ease: 'Sine.easeOut' });
		G.sfx('empty');
	}

	/**
	 * Blocked: lean into the obstacle and back. Does not take a turn.
	 *
	 * @param d - The tile offset of the direction that is blocked.
	 */
	private bump(d: { x: number; y: number }): void {
		this.busy = true;
		this.tweens.add({
			targets: this.view,
			x: this.gx + d.x * 0.12,
			y: this.gy + d.y * 0.12,
			duration: 70,
			yoyo: true,
			ease: 'Quad.easeOut',
			onComplete: () => this.done()
		});
	}

	/**
	 * Opens a door, which takes a turn. The door is passable at once for the game logic;
	 * its sprite slides up 60 world units.
	 *
	 * @param door - The closed door to open.
	 */
	private openDoor(door: GridDoor): void {
		this.busy = true;
		door.isOpen = true;
		G.sfx('door');
		this.say('The door grinds open.');
		// Tweening a property of the entity itself: GridDoor.update() applies `lift`
		this.tweens.add({ targets: door, lift: 60, duration: 420, ease: 'Sine.easeInOut', onComplete: () => this.endTurn() });
	}

	/**
	 * Attacks the tile in front of the player, which takes a turn. A monster there (on
	 * about the same floor level) loses 1 or 2 health and bursts when it has none left.
	 */
	private attack(): void {
		this.busy = true;
		const d = DIRS[this.facing];
		const target = this.monsterAt(this.gx + d.x, this.gy + d.y);

		// Lunge forward and back
		this.tweens.add({
			targets: this.view,
			x: this.gx + d.x * 0.22,
			y: this.gy + d.y * 0.22,
			duration: 80,
			yoyo: true,
			ease: 'Quad.easeOut',
			onComplete: () => this.endTurn()
		});

		// No monster, or one on a ledge that is out of reach
		if (!target || Math.abs(this.floorAt(target.gx, target.gy) - this.floorAt(this.gx, this.gy)) > MAX_STEP) {
			this.say('You swing at the air.');
			G.sfx('saw');
			return;
		}

		const damage = 1 + Math.floor(Math.random() * 2);
		target.health -= damage;
		target.awake = true;
		const world = this.diorama.world;
		// The center of the monster's 20 pixel box. The particle entities of the shooter
		// are reused: they do use the plugin's physics, hence the gravity set in create().
		const cx = target.pos.x + 10, cy = target.pos.y + 10;
		world.spawnEntity(Explosion, cx, cy, { z0: target.pos.z });
		// A short, warm flash of the whole world light
		world.flash(0xffd9a0, 0.12, 0.3);
		G.sfx('hit');

		if (target.health <= 0) {
			for (let i = 0; i < 14; i++) { world.spawnEntity(Spark, cx, cy, { z0: target.pos.z + 12 }); }
			this.monsters.splice(this.monsters.indexOf(target), 1);
			// kill() removes the entity (and its light) from the world
			target.kill();
			this.say('The wisp bursts!');
			G.sfx('pop');
		}
		else {
			this.say(`You hit the wisp for ${damage}.`);
		}
	}

	/** Things that happen when the player arrives on a tile. */
	private arrive(): void {
		this.explore();

		// A potion is only drunk when the player is hurt; otherwise it stays
		const potion = this.potions.find(p => p.gx === this.gx && p.gy === this.gy);
		if (potion && this.hp < this.maxHp) {
			this.hp = Math.min(this.maxHp, this.hp + 4);
			this.potions.splice(this.potions.indexOf(potion), 1);
			potion.kill();
			this.say('You drink the potion. +4 HP');
			this.diorama.world.flash(0xff8090, 0.3, 0.5);
			G.sfx('pickup');
		}

		if (this.exit && this.exit.gx === this.gx && this.exit.gy === this.gy) {
			this.over = true;
			this.banner.setText('You escaped the crypt!\nSpace to play again');
			// A long, strong flash (strength 2) that fades over 1.2 seconds
			this.diorama.world.flash(0x80e0ff, 1.2, 2);
			G.sfx('pickup');
		}
	}

	/**
	 * Marks the 5 x 5 tiles around the player as explored, for the minimap. Walls do not
	 * block this.
	 */
	private explore(): void {
		for (let y = this.gy - 2; y <= this.gy + 2; y++) {
			for (let x = this.gx - 2; x <= this.gx + 2; x++) {
				// Skips positions outside of the map
				if (this.explored[y]?.[x] !== undefined) { this.explored[y][x] = true; }
			}
		}
	}

	// ------------------------------------------------------------------
	// The monsters' turn

	/**
	 * Ends the player's turn: every awake monster attacks the player if it stands next to
	 * it, or else steps one tile towards it. The next action of the player is accepted
	 * once the monsters have finished moving.
	 */
	private endTurn(): void {
		if (this.over) {
			this.busy = false;
			return;
		}

		let moving = 0;
		for (const m of this.monsters) {
			// Monsters wake up when the player is within 5 tiles (Manhattan distance),
			// even behind walls, and never fall asleep again
			const dx = this.gx - m.gx, dy = this.gy - m.gy;
			const dist = Math.abs(dx) + Math.abs(dy);
			if (dist <= 5) { m.awake = true; }
			if (!m.awake) { continue; }

			// Next to the player, with no ledge in between: attack
			if (dist === 1 && this.canPass(m.gx, m.gy, this.gx, this.gy)) {
				this.monsterAttack(m, dx, dy);
				continue;
			}

			// Step towards the player: first along the longer axis, else the other one
			// There is no path finding: a monster whose both options are blocked waits.
			const options = Math.abs(dx) >= Math.abs(dy)
				? [{ x: Math.sign(dx), y: 0 }, { x: 0, y: Math.sign(dy) }]
				: [{ x: 0, y: Math.sign(dy) }, { x: Math.sign(dx), y: 0 }];
			for (const o of options) {
				const tx = m.gx + o.x, ty = m.gy + o.y;
				// (o.x || o.y) skips the option of an axis on which the distance is 0
				if ((o.x || o.y) && this.canPass(m.gx, m.gy, tx, ty) && !this.monsterAt(tx, ty) &&
					!(tx === this.gx && ty === this.gy)) {
					const from = { x: m.gx, y: m.gy };
					m.gx = tx;
					m.gy = ty;
					moving++;
					// Tween a plain object and place the entity each frame
					// (GridEntity.update() then follows the floor and syncs the sprite)
					this.tweens.add({
						targets: from,
						x: tx,
						y: ty,
						duration: STEP_TIME,
						ease: 'Sine.easeInOut',
						onUpdate: () => m.place(from.x, from.y),
						onComplete: () => m.place(tx, ty)
					});
					break;
				}
			}
		}

		// Wait for the monsters to finish their steps before the next action
		if (moving) { this.time.delayedCall(STEP_TIME, () => this.done()); }
		else { this.done(); }
	}

	/**
	 * Lets a monster attack the player: it lunges, the player loses 1 health and the
	 * screen shakes and flashes red. At 0 health the game is lost.
	 *
	 * @param m - The attacking monster; it stands next to the player.
	 * @param dx - Tile offset from the monster to the player on the x axis (-1, 0 or 1).
	 * @param dy - Tile offset from the monster to the player on the y axis (-1, 0 or 1).
	 */
	private monsterAttack(m: Monster, dx: number, dy: number): void {
		// Lunge at the player and back
		const from = { x: m.gx, y: m.gy };
		this.tweens.add({
			targets: from,
			x: m.gx + dx * 0.4,
			y: m.gy + dy * 0.4,
			duration: 90,
			yoyo: true,
			onUpdate: () => m.place(from.x, from.y),
			onComplete: () => m.place(m.gx, m.gy)
		});

		this.hp -= 1;
		this.say('The wisp burns you!');
		// Phaser camera effects work on the 3D view like on anything else
		// (the view is a regular Image in the scene)
		this.cameras.main.shake(140, 0.012);
		this.cameras.main.flash(180, 150, 20, 20);
		G.sfx('hurt');

		if (this.hp <= 0) {
			this.over = true;
			this.banner.setText('You died in the dark.\nSpace to try again');
			// Sink to the floor: lower the camera by 22 units
			this.tweens.add({ targets: this.view, z: this.view.z - 22, duration: 900, ease: 'Quad.easeIn' });
		}
	}

	// ------------------------------------------------------------------

	/**
	 * Adds a line to the message log, which shows the last four lines.
	 *
	 * @param text - The message.
	 */
	private say(text: string): void {
		this.logLines.push(text);
		if (this.logLines.length > 4) { this.logLines.shift(); }
		this.log.setText(this.logLines.join('\n'));
	}

	/**
	 * Copies the tweened view to the camera, lets the torch follow and flicker and
	 * refreshes the HUD. Called by Phaser every frame; the plugin has already updated the
	 * entities of the world by then.
	 *
	 * @override
	 */
	override update(): void {
		// Copy the tweened view to the Diorama camera
		// setPosition(map x, map y, height): the center of the (fractional) tile in
		// pixels. A camera height of 0 is half a tile above the base floor, so the floor
		// height of the tile puts the eyes half a tile above that floor.
		// setRotation(pitch, roll, yaw).
		const v = this.view, camera = this.diorama.camera;
		const px = (v.x + 0.5) * TILESIZE, py = (v.y + 0.5) * TILESIZE;
		camera.setPosition(px, py, v.z + v.bob);
		camera.setRotation(0, 0, v.angle);

		// The torch flickers
		// It is the PointLight object that was added to world.lights: the World reads
		// it every frame, so changing its values moves and dims the light.
		const t = Timer.time;
		const flicker = 0.85 + 0.1 * Math.sin(t * 11) + 0.06 * Math.sin(t * 27);
		this.torch.x = px;
		this.torch.y = py;
		this.torch.z = v.z + 36;
		this.torch.r = flicker;
		this.torch.g = 0.68 * flicker;
		this.torch.b = 0.38 * flicker;

		// One heart per health point, a dot for each one that is missing
		this.hud.setText(`HP ${'♥'.repeat(Math.max(this.hp, 0))}${'·'.repeat(this.maxHp - Math.max(this.hp, 0))}   Facing ${COMPASS[this.facing]}`);
		this.drawMinimap();
	}

	/**
	 * Only shows what has been explored. Redraws the minimap at 6 pixels per tile:
	 * walls, floors, closed doors, monsters, the exit and the player.
	 */
	private drawMinimap(): void {
		const g = this.minimap, s = 6;
		const map = this.diorama.world.collisionMap;
		g.clear();
		g.fillStyle(0x000000, 0.5).fillRect(-3, -3, map.width * s + 6, map.height * s + 6);
		for (let y = 0; y < map.height; y++) {
			for (let x = 0; x < map.width; x++) {
				if (!this.explored[y][x]) { continue; }
				// Dark = wall (solid in the collision map), yellow = closed door, light = floor
				const door = this.doorAt(x, y);
				g.fillStyle(map.data[y][x] ? 0x39404d : door && !door.isOpen ? 0xd2aa3c : 0x8fa3b8);
				g.fillRect(x * s, y * s, s, s);
			}
		}
		g.fillStyle(0xe060ff);
		for (const m of this.monsters) {
			if (this.explored[m.gy][m.gx]) { g.fillRect(m.gx * s + 1, m.gy * s + 1, s - 2, s - 2); }
		}
		if (this.exit && this.explored[this.exit.gy][this.exit.gx]) {
			g.fillStyle(0x50e0ff).fillRect(this.exit.gx * s + 1, this.exit.gy * s + 1, s - 2, s - 2);
		}
		// The player, with a nose pointing where they look
		const d = DIRS[this.facing];
		g.fillStyle(0xffffff).fillRect(this.gx * s + 1, this.gy * s + 1, s - 2, s - 2);
		g.fillRect(this.gx * s + 2 + d.x * 3, this.gy * s + 2 + d.y * 3, 2, 2);
	}
}
