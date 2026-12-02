import * as Phaser from 'phaser';
import {
	Animation, AnimationSheet, Entity, type EntitySettings, limit, Quad, type Renderer, Timer
} from 'phaser-diorama';
import { TILE } from '../assets';
import { Bolt, Bullet } from '../entities/Bolt';
import { Missile } from '../entities/Missile';
import { Explosion, Spark } from '../entities/Particles';
import type { Player } from '../entities/Player';
import { Wisp, WispPortal } from '../entities/Wisp';
import { setupDiorama } from '../game';
import { buildLevel, type Rect, TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { G } from '../state';

/**
 * "Wisp Arena" - a top-down twin-stick shooter.
 *
 * The camera hangs high above the arena and looks down at an angle. WASD
 * moves, the mouse aims: the pointer is projected onto the floor with
 * `diorama.screenToWorld()`. Unlike the crawler and the shmup, this demo uses
 * the plugin's own physics and collision - and the very same enemy and
 * projectile classes as the first person game.
 *
 * Seen from above, wall blocks would be hollow, so everything solid in the
 * arena is raised floor instead: it has a top, sides, and blocks whatever
 * can not step that high. That also makes the arena easy to change at
 * runtime - hazard blocks sink into the ground when shot, and barriers
 * rise and fall between waves (`world.setFloorHeight()`).
 */
/** Width of the map, in tiles. */
const WIDTH = 30;
/**
 * Height of the map, in tiles. The rows south of the playable area are raised like
 * the walls; the camera hovers above them.
 */
const HEIGHT = 26;
/** The playable area, in tiles (inclusive). */
const AREA = { x1: 2, y1: 2, x2: 27, y2: 19 };

/** Height of the walls around the arena and of the pillars, in world units. */
const WALL_HEIGHT = 80;
/** Height of the breakable blocks and of the raised barriers, in world units. */
const BLOCK_HEIGHT = 64;
/** Height of the camera above the base floor, in world units. */
const CAMERA_HEIGHT = 320;
/** How steeply the camera looks down, in radians (about 56 degrees). */
const CAMERA_PITCH = 0.98; // Radians below the horizon

/** Tile positions [x, y] of the pillars: as high as the walls and indestructible. */
const PILLARS: [number, number][] = [
	[7, 6], [8, 6], [21, 6], [22, 6], [7, 15], [8, 15], [21, 15], [22, 15], [14, 10], [15, 10], [14, 11], [15, 11]
];
/** Tile positions [x, y] of the hazard blocks, which can be shot away. */
const BREAKABLE: [number, number][] = [
	[11, 5], [12, 5], [13, 5], [16, 5], [17, 5], [18, 5],
	[11, 16], [12, 16], [13, 16], [16, 16], [17, 16], [18, 16],
	[5, 9], [5, 10], [5, 11], [5, 12], [24, 9], [24, 10], [24, 11], [24, 12]
];
/**
 * Two sets of barriers, each a list of tile positions [x, y]; one of them is up at
 * any time. They swap at the start of every wave after the first.
 */
const BARRIERS: [number, number][][] = [
	[[10, 10], [11, 10], [12, 10], [17, 11], [18, 11], [19, 11]],
	[[14, 7], [14, 8], [15, 13], [15, 14], [10, 13], [19, 8]]
];
/**
 * The lamps of the arena: the map character for `buildLevel()` ('o' warm, 'c' cyan,
 * 'v' violet light) by tile position, written as "x,y".
 */
const LAMPS: Record<string, string> = { '5,4': 'o', '24,4': 'c', '5,17': 'v', '24,17': 'o', '14,8': 'c', '15,13': 'v' };

/** Sprite sheet of the hero: 32 x 32 pixel frames; frames 0 and 1 are the walk cycle. */
const heroSheet = new AnimationSheet('hero', 32, 32);

/**
 * The running ArenaScene; set in `ArenaScene.create()`. The entities use it to reach
 * the keys, the aim point and the Phaser camera of the scene.
 */
let S: ArenaScene;

/**
 * The weapons of the hero, in the order of the keys 1 to 4: the name shown in the
 * HUD and the time between two shots, in seconds.
 */
const WEAPONS = [
	{ name: 'BLASTER', cooldown: 0.22 },
	{ name: 'MACHINE GUN', cooldown: 0.07 },
	{ name: 'SHOTGUN', cooldown: 0.7 },
	{ name: 'HOMING', cooldown: 0.8 }
];

/**
 * @classdesc
 * The player: moved by the plugin's physics, aimed with the mouse. It only sets its
 * velocity; `Entity.update()` moves it, lets it collide with the raised floors of
 * the arena and keeps it on the ground. It stands in for the first person game's
 * Player as `G.player`, so the shared Wisp enemies chase and hurt it.
 */
class Hero extends Entity {
	/** Group A: the player. The wisps check against this group. */
	override type = Entity.TYPE.A;
	/**
	 * Entity vs. entity collision: PASSIVE entities are pushed apart from ACTIVE ones
	 * (the wisps), but not from each other.
	 */
	override collides = Entity.COLLIDES.PASSIVE;
	/** Collision box on the map, in pixels. */
	override size = { x: 16, y: 16 };
	/** Height of the body in world units, for ceilings and the z axis of entity checks. */
	override height = 30;
	/**
	 * The hero walks up steps of up to 10 world units. Everything raised in the arena
	 * is higher, so the plugin's movement trace blocks him there like a wall.
	 */
	override stepHeight = 10;
	/** World units per sprite pixel. */
	override scale = 1.1;
	/** Health points; the game is over at 0. */
	override health = 100;
	/** The hero sprites. */
	override animSheet = heroSheet;
	/** A dynamic point light that travels with the hero. */
	override light = { r: 0.5, g: 0.55, b: 0.7, radius: 120 };

	/**
	 * Walking speed, in pixels per second on the map.
	 *
	 * @default 170
	 */
	speed = 170;
	/**
	 * Aim direction in radians, in the convention of the projectiles: 0 = north (towards
	 * negative map y), counter clockwise.
	 *
	 * @default 0
	 */
	angle = 0;
	/**
	 * The selected weapon: an index into `WEAPONS`.
	 *
	 * @default 0
	 */
	weapon = 0;
	/** Runs until the next shot may be fired. */
	private readonly shootTimer = new Timer();

	/**
	 * Adds the animations.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.addAnim('walk', 0.12, [0, 1]);
	}

	/**
	 * Turns the keys into a velocity, aims at the point under the mouse pointer and
	 * fires; then the plugin's `update()` does the movement.
	 *
	 * @override
	 */
	override update(): void {
		const k = S.keys;
		// -1, 0 or 1 per axis; diagonals are scaled so they are not faster
		let dx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
		let dy = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
		if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }

		// The camera looks north, so screen directions are map directions
		this.vel.x = dx * this.speed;
		this.vel.y = dy * this.speed;
		this.currentAnim = dx || dy ? this.anims.walk : this.anims.idle;

		// Aim at the point under the mouse pointer
		// The angle of the vector from the hero's center to the aim point, with 0 = north
		// (-y) and counter clockwise: its direction is (-sin(angle), -cos(angle))
		const cx = this.pos.x + 8, cy = this.pos.y + 8;
		const aim = S.aim;
		this.angle = Math.atan2(-(aim.x - cx), -(aim.y - cy));

		const pointer = this.world.system.scene.input.activePointer;
		if ((pointer.isDown || k.SPACE.isDown) && this.shootTimer.delta() >= 0) {
			this.shootTimer.set(WEAPONS[this.weapon].cooldown);
			this.fire(cx, cy);
		}

		// The plugin's physics: movement, collision with the arena, falling
		super.update();
	}

	/**
	 * Fires the selected weapon in the aim direction: a bolt, a slightly scattered
	 * bullet (machine gun), eight widely scattered bullets (shotgun) or a homing
	 * missile. The projectiles are the entities of the first person game.
	 *
	 * @param cx - Map x of the center of the hero, in pixels.
	 * @param cy - Map y of the center of the hero, in pixels.
	 */
	private fire(cx: number, cy: number): void {
		const world = this.world, a = this.angle;
		// The muzzle: 12 pixels in front of the hero, 12 units above his feet. The spawn
		// positions below subtract half the size of each projectile to center it there
		const x = cx - Math.sin(a) * 12, y = cy - Math.cos(a) * 12, z0 = this.pos.z + 12;
		if (this.weapon === 0) {
			// `angle` and `pitch` (0 = level) set the direction, `z0` the height of the shot
			world.spawnEntity(Bolt, x - 4, y - 4, { angle: a, pitch: 0, z0 });
			G.sfx('shoot');
		}
		else if (this.weapon === 1) {
			world.spawnEntity(Bullet, x - 2, y - 2, { angle: a + (Math.random() - 0.5) * 0.07, pitch: 0, z0, damage: 4 });
			G.sfx('mg');
		}
		else if (this.weapon === 2) {
			for (let i = 0; i < 8; i++) {
				world.spawnEntity(Bullet, x - 2, y - 2, { angle: a + (Math.random() - 0.5) * 0.4, pitch: 0, z0, damage: 6 });
			}
			G.sfx('shotgun');
		}
		else {
			world.spawnEntity(Missile, x - 5, y - 5, { angle: a, pitch: 0, z0 });
			G.sfx('missile');
		}
	}

	/**
	 * Shakes and flashes the Phaser camera (which also shows the 3D view), then lets
	 * the plugin subtract the health and kill the hero at 0.
	 *
	 * @override
	 *
	 * @param amount - The damage, in health points.
	 * @param from - Optional. The entity that caused the damage.
	 */
	override receiveDamage(amount: number, from?: Entity): void {
		if (this._killed) { return; }
		S.cameras.main.shake(140, 0.01);
		S.cameras.main.flash(160, 150, 20, 20);
		G.sfx('hurt');
		super.receiveDamage(amount, from);
	}

	/**
	 * The hero dies: a burst of sparks, and the scene shows the game over text.
	 *
	 * @override
	 */
	override kill(): void {
		this.health = 0;
		for (let i = 0; i < 20; i++) {
			this.world.spawnEntity(Spark, this.pos.x + 8, this.pos.y + 8, { z0: this.pos.z + 14 });
		}
		G.mode = 'dead';
		G.sfx('boom');
		super.kill();
		S.gameOver();
	}
}

/**
 * @classdesc
 * The aiming reticle: a quad lying flat on whatever the pointer is over. It is
 * drawn with a custom `draw()`: the plugin calls `draw()` for every entity in a
 * visible sector, and there any Quad can be passed to `renderer.pushQuad()`.
 */
class Reticle extends Entity {
	/** Not affected by gravity. */
	override gravityFactor = 0;
	/**
	 * Gives the entity a sprite, which is what makes the plugin keep it in a sector and
	 * call its `draw()`. The sprite itself is never drawn.
	 */
	override animSheet = heroSheet; // Not drawn; keeps the entity in a sector
	/** The reticle: a quad of 22 x 22 world units. */
	private readonly quad = new Quad(22, 22);

	/**
	 * Sets up the quad: crosshair texture, a green tint, and turned to lie flat.
	 *
	 * @override
	 *
	 * @param x - Horizontal map position of the collision box, in pixels.
	 * @param y - Vertical map position of the collision box, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		// The image for a Phaser texture key, usable as the texture of any Quad
		this.quad.texture = this.world.system.image('crosshair');
		this.quad.setColor({ r: 0.5, g: 1, b: 0.6 });
		// An unrotated quad stands upright; turned by -90 degrees around x it lies flat
		this.quad.setRotation(-Math.PI / 2, 0, 0);
	}

	/**
	 * Moves the entity to the aim point, so it is in the sector that is drawn there.
	 * The physics of the plugin are not used.
	 *
	 * @override
	 */
	override update(): void {
		this.pos.x = S.aim.x - 8;
		this.pos.y = S.aim.y - 8;
		// NaN never equals pos.x: updateQuad() then always puts the entity into the
		// sector of its new position
		this.last.x = NaN;
		this.updateQuad();
	}

	/**
	 * Draws the reticle instead of the sprite, on the floor (or the top of the block)
	 * at the aim point. Quads are positioned in GL space: (map x, height - TILESIZE / 2,
	 * map y), as the base floor lies half a tile below the origin.
	 *
	 * @override
	 *
	 * @param renderer - The Renderer of the plugin.
	 */
	override draw(renderer: Renderer): void {
		const z = this.world.getFloorHeight(S.aim.x, S.aim.y);
		// One unit above the floor, so it does not flicker in it
		this.quad.setPosition(S.aim.x, z - TILESIZE / 2 + 1, S.aim.y);
		renderer.pushQuad(this.quad);
	}
}

/** The keys of the game, by the names passed to `addKeys()`. */
type Keys = Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SPACE', Phaser.Input.Keyboard.Key>;

/**
 * @classdesc
 * "Wisp Arena" - a top-down twin-stick shooter: the scene builds the arena, runs
 * the waves of enemies and changes the arena while the game runs.
 *
 * Plugin features shown here: a level made of floor heights only, the plugin's
 * physics on a height map, a fixed-angle camera from above, mouse picking with
 * `diorama.screenToWorld()`, `world.seeThrough`, and changing the level at runtime
 * with `world.setFloorHeight()` and `world.setTile()`.
 */
export class ArenaScene extends DioramaScene {
	/** The keys the hero is moved with. */
	keys!: Keys;
	/**
	 * The point the mouse points at, as a map position in pixels. It is picked on the
	 * horizontal plane at the height of the hero's gun, updated every frame.
	 */
	readonly aim = { x: 0, y: 0 };

	/** The player's entity of the current game. */
	private hero!: Hero;
	/**
	 * Number of the current wave; 0 before the first one.
	 *
	 * @default 0
	 */
	private wave = 0;
	/**
	 * True after the hero died; a click then starts a new game.
	 *
	 * @default false
	 */
	private over = false;
	/**
	 * Number of portals still to open in the current wave.
	 *
	 * @default 0
	 */
	private toSpawn = 0;
	/** Runs until the next portal of the wave opens. */
	private readonly spawnTimer = new Timer();
	/**
	 * Runs until the next wave starts; null while a wave is running.
	 *
	 * @default null
	 */
	private nextWave: Timer | null = null;
	/**
	 * Index into `BARRIERS` of the set that is raised.
	 *
	 * @default 0
	 */
	private barrierSet = 0;
	/**
	 * Hit points of the breakable blocks that still stand, by tile position written
	 * as "x,y". Every block starts with 3.
	 */
	private blocks = new Map<string, number>();
	/** The smoothed map position, in pixels, the camera looks at; it trails the hero. */
	private readonly cam = { x: 0, y: 0 };

	/** Health, wave, kills and weapon: a Phaser text on top of the 3D view. */
	private hud!: Phaser.GameObjects.Text;
	/** The large centered text for the wave number and game over. */
	private banner!: Phaser.GameObjects.Text;

	/** Creates the scene with the key 'arena'. */
	constructor() {
		super('arena');
	}

	/**
	 * Called by Phaser when the scene starts: sets up the plugin and the world (light,
	 * fog, animated tiles), the input and the Phaser HUD objects, and starts the first
	 * game.
	 */
	create(): void {
		// Let the entities reach this scene
		S = this;
		// Initialize the plugin for this scene; a narrow field of view of 55 degrees
		// flattens the perspective of the view from above
		const diorama = setupDiorama(this.diorama, { fov: 55 });
		const world = diorama.world;
		G.sfx = createSfx(this);
		// The shared projectiles report every impact here: that is how blocks get damaged
		G.onImpact = (x, y, damage) => this.impact(x, y, damage);

		// Make the classes known to the world by name. (Needed for entities named in level
		// data; this game spawns everything in code and passes the classes themselves.)
		world.registerEntities({ Hero, Reticle, Wisp, WispPortal, Bolt, Bullet, Missile, Spark, Explosion });
		// Gravity pulls down the sparks - and whoever stands on a tile that sinks away
		world.gravity = 6;
		world.clearColor = [0.02, 0.03, 0.05];
		// A slightly bluish tint over the whole world
		world.ambient = { r: 0.85, g: 0.88, b: 1 };
		// Animate the rune tiles: frames 3, 4, 5, 4 of the tileset, 0.18 seconds each.
		// Tile numbers are zero based here, hence the - 1
		world.backgroundAnims = {
			'tiles-industrial': { [TILE.RUNE - 1]: new Animation(null, 0.18, [3, 4, 5, 4]) }
		};
		// Distance fog; it only shows towards the far end of the arena
		diorama.renderer.setFog(0x04060a, 520, 1100);

		this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE') as Keys;
		// Weapon selection: number keys or the mouse wheel
		['ONE', 'TWO', 'THREE', 'FOUR'].forEach((name, i) => {
			this.input.keyboard!.on(`keydown-${name}`, () => { if (!this.over) { this.hero.weapon = i; } });
		});
		this.input.on(Phaser.Input.Events.POINTER_WHEEL, (_p: unknown, _o: unknown, _dx: number, dy: number) => {
			if (!this.over) { this.hero.weapon = (this.hero.weapon + Math.sign(dy) + WEAPONS.length) % WEAPONS.length; }
		});
		// After the game is over, a click starts a new one
		this.input.on(Phaser.Input.Events.POINTER_DOWN, () => { if (this.over) { this.startGame(); } });
		this.input.setDefaultCursor('crosshair');

		// The HUD is made of ordinary Phaser objects; they are displayed above the 3D view
		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f0f4ff', stroke: '#000', strokeThickness: 4 };
		this.hud = this.add.text(12, 10, '', style);
		this.banner = this.add.text(this.scale.width / 2, this.scale.height / 2 - 60, '', {
			...style, fontSize: '34px', align: 'center'
		}).setOrigin(0.5);

		// G and the mouse cursor are shared by all scenes: clean up when this one ends
		this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
			G.onImpact = null;
			this.input.setDefaultCursor('default');
		});
		this.startGame();
	}

	/**
	 * Starts a game: builds the arena and loads it as the level of the world, resets the
	 * game state and spawns the hero and the reticle. Loading a level replaces the
	 * previous one with all its entities.
	 */
	private startGame(): void {
		const world = this.diorama.world;
		// Stop the tiles of the previous game that are still moving
		this.tweens.killAll();

		// Every tile is floor; what is solid is simply higher. Heights are in steps of 16.
		const rows: string[] = [];
		const heights: Rect[] = [];
		for (let y = 0; y < HEIGHT; y++) {
			let row = '';
			for (let x = 0; x < WIDTH; x++) {
				const inside = x >= AREA.x1 && x <= AREA.x2 && y >= AREA.y1 && y <= AREA.y2;
				// The map for buildLevel() (see ../level.ts): '.' is plain floor, a letter is
				// floor with a lamp. Heights are rectangles of [x1, y1, x2, y2, steps]
				row += LAMPS[`${x},${y}`] || '.';
				if (!inside) { heights.push([x, y, x, y, WALL_HEIGHT / 16]); }
			}
			rows.push(row);
		}
		for (const [x, y] of PILLARS) { heights.push([x, y, x, y, WALL_HEIGHT / 16]); }
		for (const [x, y] of BREAKABLE) { heights.push([x, y, x, y, BLOCK_HEIGHT / 16]); }
		for (const [x, y] of BARRIERS[0]) { heights.push([x, y, x, y, BLOCK_HEIGHT / 16]); }

		// `noCeiling` leaves out the ceiling tiles, so the camera can look in from above
		const { level } = buildLevel({ map: rows, floorHeights: heights, tileset: 'tiles-industrial', noCeiling: true });

		// The floor tile of a raised tile also covers its sides: pipes for the
		// walls and pillars, hazard stripes for what can be destroyed, vents for the barriers
		// (Tile numbers in layer data are 1-based, like the TILE constants)
		const floor = level.layer.find(l => l.name === 'floor')!.data;
		for (let y = 0; y < HEIGHT; y++) {
			for (let x = 0; x < WIDTH; x++) {
				const inside = x >= AREA.x1 && x <= AREA.x2 && y >= AREA.y1 && y <= AREA.y2;
				if (!inside) { floor[y][x] = TILE.BRICK; }
			}
		}
		for (const [x, y] of PILLARS) { floor[y][x] = TILE.BRICK; }
		for (const [x, y] of BREAKABLE) { floor[y][x] = TILE.MOSSY; }
		for (const set of BARRIERS) { for (const [x, y] of set) { floor[y][x] = TILE.GRATE; } }
		world.loadLevel(level);

		// Three hit points for every breakable block
		this.blocks = new Map(BREAKABLE.map(([x, y]) => [`${x},${y}`, 3]));
		this.barrierSet = 0;
		this.wave = 0;
		this.over = false;
		this.nextWave = new Timer(1.5);
		this.toSpawn = 0;
		G.kills = 0;
		G.mode = 'playing';
		this.banner.setText('');

		this.hero = world.spawnEntity(Hero, 10.5 * TILESIZE, 13.5 * TILESIZE);
		// The hero is not a Player, but has everything the wisps need of one
		G.player = this.hero as unknown as Player; // The enemies chase whoever is G.player
		world.spawnEntity(Reticle, 0, 0);
		this.cam.x = this.hero.pos.x;
		this.cam.y = this.hero.pos.y;
	}

	// ------------------------------------------------------------------
	// The arena changes at runtime

	/**
	 * Raises or lowers a tile smoothly; entities standing on it ride along. A Phaser
	 * tween animates the height, and `world.setFloorHeight()` applies it to the level:
	 * the plugin rebuilds the geometry and its physics keeps entities on the new floor.
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 * @param to - The floor height to reach, in world units.
	 * @param duration - Duration of the movement, in milliseconds.
	 * @param onDone - Optional. Called when the tile has arrived.
	 */
	private moveTile(x: number, y: number, to: number, duration: number, onDone?: () => void): void {
		const world = this.diorama.world;
		// Start from the current floor height of the tile
		const state = { h: world.heightMap!.floorAt(x, y) };
		this.tweens.add({
			targets: state,
			h: to,
			duration,
			ease: 'Sine.easeInOut',
			// Whole units are plenty; every change rebuilds the meshes around the tile
			onUpdate: () => world.setFloorHeight(x, y, Math.round(state.h)),
			onComplete: () => {
				world.setFloorHeight(x, y, to);
				onDone?.();
			}
		});
	}

	/**
	 * A projectile hit something at (x, y): damage breakable blocks next to it. Called
	 * through the `G.onImpact` hook by the bolts, bullets and missiles. Only the
	 * closest block within 46 pixels is damaged; when it has no hit points left, it
	 * sinks into the floor.
	 *
	 * @param x - Map x of the impact, in pixels.
	 * @param y - Map y of the impact, in pixels.
	 * @param damage - The damage of the projectile, in health points.
	 */
	private impact(x: number, y: number, damage: number): void {
		const tx = Math.floor(x / TILESIZE), ty = Math.floor(y / TILESIZE);
		// Look at the tile of the impact and its 8 neighbors for the closest block
		let best: string | null = null, bestDistance = 46;
		for (let cy = ty - 1; cy <= ty + 1; cy++) {
			for (let cx = tx - 1; cx <= tx + 1; cx++) {
				const key = `${cx},${cy}`;
				if (!this.blocks.has(key)) { continue; }
				// Distance to the block's box
				const dx = Math.max(cx * TILESIZE - x, 0, x - (cx + 1) * TILESIZE);
				const dy = Math.max(cy * TILESIZE - y, 0, y - (cy + 1) * TILESIZE);
				const d = Math.hypot(dx, dy);
				if (d < bestDistance) { bestDistance = d; best = key; }
			}
		}
		if (!best) { return; }

		// A block has 3 hit points: a missile (damage 30) takes it down at once, a bolt
		// (10) takes one point, a bullet about a third
		const hp = this.blocks.get(best)! - (damage >= 10 ? (damage >= 30 ? 3 : 1) : 0.34);
		if (hp > 0) {
			this.blocks.set(best, hp);
			return;
		}

		// Destroyed: the block sinks into the floor and becomes plain ground
		this.blocks.delete(best);
		const [bx, by] = best.split(',').map(Number);
		const world = this.diorama.world;
		const cxp = (bx + 0.5) * TILESIZE, cyp = (by + 0.5) * TILESIZE;
		for (let i = 0; i < 3; i++) {
			world.spawnEntity(Explosion, cxp + (Math.random() - 0.5) * 40, cyp + (Math.random() - 0.5) * 40, { z0: 20 + i * 14 });
		}
		for (let i = 0; i < 10; i++) { world.spawnEntity(Spark, cxp, cyp, { z0: BLOCK_HEIGHT }); }
		world.flash(0xffc080, 0.2, 0.4);
		G.sfx('boom');
		// Sink in half a second, then swap the hazard stripes for a plain floor tile
		this.moveTile(bx, by, 0, 500, () => world.setTile('floor', bx, by, TILE.FLOOR));
	}

	/**
	 * Swaps the barrier layout: one set sinks, the other one rises, both over 1.2
	 * seconds.
	 */
	private swapBarriers(): void {
		for (const [x, y] of BARRIERS[this.barrierSet]) { this.moveTile(x, y, 0, 1200); }
		this.barrierSet = 1 - this.barrierSet;
		for (const [x, y] of BARRIERS[this.barrierSet]) { this.moveTile(x, y, BLOCK_HEIGHT, 1200); }
		G.sfx('door');
	}

	// ------------------------------------------------------------------

	/**
	 * Starts the next wave: two more portals than in the last one. From the second
	 * wave on the barriers swap and the hero gets 20 health back (up to 100).
	 */
	private startWave(): void {
		this.wave++;
		this.toSpawn = 3 + this.wave * 2;
		this.spawnTimer.set(0.3);
		if (this.wave > 1) {
			this.swapBarriers();
			this.hero.health = Math.min(100, this.hero.health + 20);
		}
		this.banner.setText(`WAVE ${this.wave}`);
		this.time.delayedCall(1400, () => { if (!this.over) { this.banner.setText(''); } });
	}

	/**
	 * Opens a portal on a free tile, away from the player: tries up to 30 random tiles
	 * of the playable area for one that is not raised and more than 220 pixels from the
	 * hero. If none is found, no portal opens.
	 */
	private spawnPortal(): void {
		const world = this.diorama.world;
		for (let i = 0; i < 30; i++) {
			const x = AREA.x1 + Math.floor(Math.random() * (AREA.x2 - AREA.x1 + 1));
			const y = AREA.y1 + Math.floor(Math.random() * (AREA.y2 - AREA.y1 + 1));
			const px = (x + 0.5) * TILESIZE, py = (y + 0.5) * TILESIZE;
			// "Free" = (almost) at ground level: not a pillar, block or raised barrier
			if (world.getFloorHeight(px, py) < 1 && Math.hypot(px - this.hero.pos.x, py - this.hero.pos.y) > 220) {
				// The portal's box is 20 pixels wide; center it on the tile
				world.spawnEntity(WispPortal, px - 10, py - 10);
				return;
			}
		}
	}

	/** Called by the hero when it died: ends the game and shows the result. */
	gameOver(): void {
		this.over = true;
		this.banner.setText(`GAME OVER\nWave ${this.wave} - ${G.kills} wisps\nClick to try again`);
	}

	/**
	 * Called by Phaser every frame, after the plugin has updated the world: moves the
	 * camera, picks the aim point, sets the see through hole, runs the waves and
	 * refreshes the HUD.
	 *
	 * @override
	 */
	override update(): void {
		const diorama = this.diorama, world = diorama.world;
		const hero = this.hero;

		// The camera follows the hero, looking down from the south
		// Ease the look-at point towards the center of the hero
		const k = Math.min(1, diorama.tick * 6);
		this.cam.x += (hero.pos.x + 8 - this.cam.x) * k;
		this.cam.y += (hero.pos.y + 8 - this.cam.y) * k;
		// How far south of the look-at point the camera has to be, so that the center of
		// the view hits the ground there
		const back = CAMERA_HEIGHT / Math.tan(CAMERA_PITCH);
		const camera = diorama.camera;
		// Map position (kept inside the map) and height (GL y: half a tile below the
		// height above the base floor). The rotation is pitch, roll, yaw: a negative
		// pitch looks down, a yaw of 0 north
		camera.setPosition(
			limit(this.cam.x, TILESIZE, (WIDTH - 1) * TILESIZE),
			Math.min(this.cam.y + back, (HEIGHT - 0.5) * TILESIZE),
			CAMERA_HEIGHT - TILESIZE / 2
		);
		camera.setRotation(-CAMERA_PITCH, 0, 0);

		// Where on the floor is the mouse pointer?
		const pointer = this.input.activePointer;
		// The plane to hit is at the height of the gun, so shots pass through the point
		// under the pointer. Without a hit (null), `aim` keeps its last value
		diorama.screenToWorld(pointer.x, pointer.y, hero.pos.z + 12, this.aim);

		// Blocks between the camera and the hero are cut open
		world.seeThrough = hero._killed ? null : { x: hero.pos.x + 8, y: hero.pos.y + 8, z: hero.pos.z + 15, radius: 30 };

		if (!this.over) {
			// Time for the next wave?
			if (this.nextWave && this.nextWave.delta() >= 0) {
				this.nextWave = null;
				this.startWave();
			}
			// Open the portals of the wave one by one
			if (this.toSpawn > 0 && this.spawnTimer.delta() >= 0) {
				this.toSpawn--;
				this.spawnTimer.set(0.7);
				this.spawnPortal();
			}
			// Wave cleared?
			if (!this.nextWave && this.toSpawn === 0 &&
				!world.entities.some(e => e instanceof Wisp || e instanceof WispPortal)) {
				// No wisps and no portals left: the next wave starts in 3 seconds
				this.nextWave = new Timer(3);
			}
		}

		this.hud.setText(
			`HP ${Math.max(Math.round(hero.health), 0)}   WAVE ${this.wave}   WISPS ${G.kills}` +
			`   [${hero.weapon + 1}] ${WEAPONS[hero.weapon].name}`
		);
	}
}
