import * as Phaser from 'phaser';
import {
	Animation, DebugOverlay, type Entity, type GeometryMap, type LevelData, mapRange, type PointLight, Sky, Timer
} from 'phaser-diorama';
import { TILE } from '../assets';
import { Controls } from '../Controls';
import { Bolt, Bullet } from '../entities/Bolt';
import { Missile } from '../entities/Missile';
import { Door } from '../entities/Door';
import { Explosion, Spark } from '../entities/Particles';
import { AmmoPickup, HealthPickup } from '../entities/Pickups';
import { Player } from '../entities/Player';
import { Wisp, WispPortal } from '../entities/Wisp';
import { setupDiorama } from '../game';
import { GameHud } from '../GameHud';
import { createLevel, type Lamp, TILESIZE } from '../level';
import { createSfx } from '../sfx';
import { G } from '../state';
import { DioramaScene } from './DioramaScene';

/**
 * Color of the distance fog, as 0xRRGGBB: a dark blue. The background color of the world
 * (`world.clearColor`) is set to roughly the same color.
 */
const FOG_COLOR = 0x0a1826;

/**
 * @classdesc
 * "Wisp Hunt" - the first person shooter and the main example of the demo. Wisps keep
 * spawning from portals, faster and faster; the player hunts them with five weapons until
 * it is killed.
 *
 * The scene itself is small, because the plugin does most of the work: it sets up the 3D
 * view, loads a level, and from then on the World updates all entities by itself before
 * each `update()` of the scene. The game logic lives in the entity classes (entities/).
 * The scene adds what is not an entity: spawning, the flickering lamp lights, lightning,
 * the death animation and the minimap.
 *
 * Plugin features shown: `diorama.setup()`, entity registration and level loading, a
 * level with heights and stairs, gravity, sky, ambient light, fog, animated wall tiles,
 * dynamic point lights, `world.flash()`, the engine HUD (`world.hud`), Phaser Game
 * Objects on top of the view, pointer lock, fullscreen, the debug overlay, wireframe and
 * stereo rendering.
 */
export class GameScene extends DioramaScene {
	/**
	 * The floor layer of the loaded level. A tile has a floor exactly where the level is
	 * walkable, which is used to find spawn positions and to draw the minimap.
	 */
	protected floorMap!: GeometryMap;
	/** Runs until the next wisp portal is spawned. */
	private readonly wispTimer = new Timer();
	/** Runs until the next pickup is spawned. */
	private readonly pickupTimer = new Timer();
	/**
	 * Seconds between two wisp portals; shrinks with every spawn, down to 0.6.
	 *
	 * @default 2.5
	 */
	private wispWait = 2.5;
	/** Runs until the next lightning. */
	private readonly lightningTimer = new Timer();
	/**
	 * The dynamic point light of every lamp of the level, with the lamp it belongs to and
	 * the phase of its flicker, in radians.
	 */
	private lampLights: { light: PointLight; lamp: Lamp; phase: number }[] = [];
	/**
	 * Times the death animation; created in the first frame after the player died, null
	 * otherwise.
	 *
	 * @default null
	 */
	protected deathTimer: Timer | null = null;
	/** The minimap: a Phaser Graphics object in the top right corner, redrawn every frame. */
	protected minimap!: Phaser.GameObjects.Graphics;
	/** The plugin's statistics overlay (fps, draw calls, ...), toggled with Z. */
	private debug!: DebugOverlay;

	/**
	 * The message shown when a game starts. A scene that reuses this shooter with its own
	 * level (see OctoScene) sets its own.
	 *
	 * @default 'Hunt the wisps!'
	 */
	protected startMessage = 'Hunt the wisps!';

	/**
	 * @param key - Optional. The key the scene is registered under. Default `game`;
	 * subclasses that reuse the shooter with another level pass their own.
	 */
	constructor(key = 'game') {
		super(key);
	}

	/**
	 * Builds the level that `startLevel()` loads. A hook for subclasses: override it to
	 * play the shooter in another level.
	 *
	 * @returns The level data for `world.loadLevel()` (it has to contain a `Player`) and
	 * the lamps of the map, in tile coordinates.
	 */
	protected buildLevel(): { level: LevelData; lamps: Lamp[] } {
		return createLevel();
	}

	/**
	 * Sets up the 3D view and the world settings, creates the HUD and the input, loads the
	 * level in title mode and registers the input handlers. Called by Phaser when the
	 * scene starts.
	 */
	create(): void {
		// setup() creates the renderer, camera, world and view of the plugin for this
		// scene; everything is torn down again when the scene shuts down.
		// `fov` is the vertical field of view in degrees.
		const diorama = setupDiorama(this.diorama, { fov: 75 });
		const world = diorama.world;

		// Entity classes have to be registered under the names that level data uses as
		// `type` (here 'Player' and 'Door'). Classes that are only spawned from code,
		// with world.spawnEntity(Class, ...), would not need it.
		world.registerEntities({ Player, Wisp, WispPortal, Bolt, Spark, Explosion, HealthPickup, AmmoPickup, Door, Bullet, Missile });
		// Downward acceleration of `vel.z`, scaled per entity by its `gravityFactor`
		world.gravity = 6;
		// The night sky shows through the skylights; the world is slightly dimmed
		// (Sky: a 360 degree panorama behind the world, visible where there is no
		// ceiling. `ambient` multiplies all world colors; `clearColor` is the background.)
		world.sky = new Sky(diorama.image('sky'));
		world.ambient = { r: 0.88, g: 0.9, b: 1 };
		world.clearColor = [0.04, 0.09, 0.15];

		// Animate the rune wall panels: tile numbers here are zero based
		// `backgroundAnims[tileset key][tile]`: every tile of the 'tiles' tileset that
		// shows the rune panel cycles through the frames 3, 4, 5, 4 (its three glow
		// levels). The Animation needs no sheet here. Has to be set before loadLevel().
		world.backgroundAnims = {
			tiles: { [TILE.RUNE - 1]: new Animation(null, 0.22, [3, 4, 5, 4]) }
		};

		// The HUD uses a fixed virtual resolution, half the game size for chunky pixels
		G.hud = new GameHud(diorama, this.scale.width / 2, this.scale.height / 2);
		G.controls = new Controls(this, diorama);
		G.sfx = createSfx(this);
		// The World draws the HUD after the world, every frame
		world.hud = G.hud;
		// Fog from 96 to 640 world units (1.5 to 10 tiles). The renderer state is shared
		// by all scenes of the game, so every scene sets its own fog in create().
		diorama.renderer.setFog(FOG_COLOR, 96, 640);

		this.startLevel('title');

		// Regular Phaser Game Objects render on top of the 3D view
		// (`diorama.view` is an Image far down in the display list of the scene)
		this.minimap = this.add.graphics().setPosition(this.scale.width - 122, 54).setAlpha(0.85);
		this.debug = new DebugOverlay(diorama, 6, 6);
		this.debug.text.setVisible(false);

		this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
		const keyboard = this.input.keyboard!;
		// F = fullscreen (the plugin then also requests the pointer lock)
		keyboard.on('keydown-F', () => diorama.requestFullscreen());
		// (The number keys select weapons.)
		// Z = statistics, X = wireframe, C = side by side stereo rendering
		keyboard.on('keydown-Z', () => this.debug.text.setVisible(!this.debug.text.visible));
		keyboard.on('keydown-X', () => { this.debug.wireframe = !this.debug.wireframe; });
		keyboard.on('keydown-C', () => diorama.setStereoMode(!diorama.stereoMode));
	}

	/**
	 * (Re)loads the level and resets the game state. Used for the title screen, where the
	 * level is shown with a slowly turning camera, and to restart after the player died.
	 *
	 * @param mode - The game mode to start in: `title` or `playing`.
	 */
	protected startLevel(mode: 'title' | 'playing'): void {
		const world = this.diorama.world;
		G.mode = mode;
		G.kills = 0;
		G.hud.showMessage(null);

		// loadLevel() replaces the current level: it drops all entities, maps and lights,
		// builds the geometry and spawns the entities of the level data (the Player,
		// which sets G.player, and the doors). World settings such as gravity, sky and
		// ambient are kept.
		const { level, lamps } = this.buildLevel();
		world.loadLevel(level);
		this.floorMap = world.getMapByName('floor')!;

		// Every lamp also is a flickering dynamic light
		// (in addition to the static light baked into the light layers). A PointLight
		// added to `world.lights` is positioned in map pixels plus a height; here the
		// tile center, 14 units below the ceiling. Lamp radii are in tiles; 34 world
		// units per tile of radius. The color is set every frame in updateLights().
		this.lampLights = lamps.map((lamp, i) => {
			const cx = (lamp.x + 0.5) * TILESIZE, cy = (lamp.y + 0.5) * TILESIZE;
			const light: PointLight = {
				x: cx, y: cy, z: world.getCeilingHeight(cx, cy) - 14, radius: lamp.radius * 34, r: 0, g: 0, b: 0
			};
			world.lights.push(light);
			return { light, lamp, phase: i * 1.7 };
		});
		// Timers run on the plugin's game clock; set(seconds) restarts one
		this.lightningTimer.set(6);
		this.deathTimer = null;
		this.wispWait = 2.5;
		this.wispTimer.set(1.5);
		this.pickupTimer.set(8);

		if (mode === 'playing') {
			G.hud.showMessage(this.startMessage);
		}
	}

	/**
	 * Handles a click or a touch: locks the mouse pointer, starts the game from the title
	 * screen and restarts it after the player died.
	 *
	 * @param pointer - The pointer that went down.
	 */
	protected onPointerDown(pointer: Phaser.Input.Pointer): void {
		// The pointer lock makes the mouse turn the view (see Controls). Browsers only
		// grant it in response to a user gesture, such as this click.
		if (!pointer.wasTouch) {
			this.diorama.requestMouseLock();
		}
		if (G.mode === 'title') {
			G.mode = 'playing';
			G.hud.showMessage(this.startMessage);
			this.wispTimer.set(1.5);
		}
		// The death timer has a target of 1 second, so this is 1.5 seconds after the
		// start of the death animation: a click in the heat of the fight does not
		// restart right away
		else if (G.mode === 'dead' && this.deathTimer && this.deathTimer.delta() > 0.5) {
			this.startLevel('playing');
		}
	}

	/**
	 * Runs the part of the game that is not an entity: lights, spawning, the death
	 * animation and the minimap. Called by Phaser every frame.
	 *
	 * @override
	 */
	override update(): void {
		// (The world and its entities were already updated by the plugin.)
		this.updateLights();
		if (G.mode === 'playing') {
			// Timer.delta() turns positive when the time that was set has passed
			if (this.wispTimer.delta() > 0) { this.spawnWisp(); }
			if (this.pickupTimer.delta() > 0) { this.spawnPickup(); }
		}
		else if (G.mode === 'dead') {
			this.updateDeathAnim();
		}
		this.drawMinimap();
	}

	/** Flickering lamps and the occasional lightning. */
	protected updateLights(): void {
		// Point lights are plain objects that the World reads every frame: changing their
		// values is all it takes to animate them. `Timer.time` is the game clock.
		const t = Timer.time;
		for (const { light, lamp, phase } of this.lampLights) {
			// Two sine waves of different speed give an irregular flicker around 0.42
			const flicker = 0.42 + 0.1 * Math.sin(t * 13 + phase) + 0.08 * Math.sin(t * 31 + phase * 2);
			// The lamp color (0xRRGGBB) as components from 0 to 1, scaled by the flicker
			light.r = (((lamp.color >> 16) & 0xff) / 255) * flicker;
			light.g = (((lamp.color >> 8) & 0xff) / 255) * flicker;
			light.b = ((lamp.color & 0xff) / 255) * flicker;
		}

		// Lightning: world.flash(color, duration, strength) adds the color to the ambient
		// light of the whole world (and brightens the sky) and fades it out. The next
		// one follows after 9 to 21 seconds.
		if (this.lightningTimer.delta() > 0) {
			this.diorama.world.flash(0xb8d4ff, 0.7, 1.4);
			G.sfx('thunder');
			this.lightningTimer.set(9 + Math.random() * 12);
		}
	}

	/**
	 * Spawns a WispPortal on a random floor tile, preferably away from the player, and
	 * shortens the time until the next one.
	 */
	private spawnWisp(): void {
		const player = G.player!;
		let pos = this.randomSpawnPos();
		// Try a few times to find a position that's not too close to the player
		// (more than 256 pixels = 4 tiles away, as a Manhattan distance)
		for (let i = 0; i < 10; i++) {
			if (Math.abs(pos.x - player.pos.x) + Math.abs(pos.y - player.pos.y) > 256) { break; }
			pos = this.randomSpawnPos();
		}
		// Spawn positions are the top left corner of the collision box: -10 centers the
		// 20 pixel portal on the tile
		this.diorama.world.spawnEntity(WispPortal, pos.x - 10, pos.y - 10);

		// Spawn faster and faster
		this.wispWait = Math.max(this.wispWait / 1.02, 0.6);
		this.wispTimer.set(this.wispWait);
	}

	/**
	 * Spawns a pickup on a random floor tile: a HealthPickup in about one of three cases,
	 * else an AmmoPickup. The next one follows 6 seconds later.
	 */
	private spawnPickup(): void {
		const pos = this.randomSpawnPos();
		this.diorama.world.spawnEntity<Entity>(Math.random() < 0.34 ? HealthPickup : AmmoPickup, pos.x - 8, pos.y - 8);
		this.pickupTimer.set(6);
	}

	/**
	 * Returns the center of a random floor tile.
	 *
	 * @returns The map position of the tile center, in pixels.
	 */
	private randomSpawnPos(): { x: number; y: number } {
		const map = this.floorMap;
		// Pick random tiles until one has a floor; `hasTile()` takes tile coordinates
		for (;;) {
			const x = Math.floor(Math.random() * map.width), y = Math.floor(Math.random() * map.height);
			if (map.hasTile(x, y)) {
				return { x: (x + 0.5) * TILESIZE, y: (y + 0.5) * TILESIZE };
			}
		}
	}

	/** Sink to the floor when dead. */
	protected updateDeathAnim(): void {
		// The killed Player is no longer updated, so the camera stays where it was and
		// the scene can move it. A Timer with a target of 1 second: its delta() runs
		// from -1 to 0 during that second and is clamped to 0 afterwards.
		this.deathTimer ??= new Timer(1);
		const delta = Math.min(this.deathTimer.delta(), 0);
		// Relative to the height the player died at, not to the base floor
		const z = G.player ? G.player.pos.z : 0;
		// `camera.position` is in the renderer's space, [x, up, y]: index 1 is the
		// height. Lower the camera by a quarter tile (16 units) over the second.
		this.diorama.camera.position[1] = z + mapRange(delta, -1, 0, 0, -TILESIZE / 4);
	}

	/**
	 * A minimap made with a plain Phaser Graphics object. Shows the floor tiles, the
	 * wisps, the pickups and the player with its view direction, at 4 screen pixels per
	 * tile. Hidden on the title screen.
	 */
	protected drawMinimap(): void {
		const g = this.minimap, map = this.floorMap, s = 4;
		g.clear();
		g.setVisible(G.mode !== 'title');
		if (!g.visible) { return; }

		// Colors: background, floor, wisps, player
		const [c0, c1, c2, c3] = [0x000000, 0x8fa3b8, 0xe060ff, 0xffffff];
		g.fillStyle(c0, 0.45).fillRect(-2, -2, map.width * s + 4, map.height * s + 4);
		g.fillStyle(c1, 0.9);
		for (let y = 0; y < map.height; y++) {
			for (let x = 0; x < map.width; x++) {
				if (map.hasTile(x, y)) { g.fillRect(x * s, y * s, s, s); }
			}
		}
		// Entity positions are in map pixels: scale them down to minimap pixels.
		// `world.entities` holds all entities of the world.
		const k = s / TILESIZE;
		for (const ent of this.diorama.world.entities) {
			if (ent instanceof Wisp) { g.fillStyle(c2).fillRect(Math.round(ent.pos.x * k) - 1, Math.round(ent.pos.y * k) - 1, 3, 3); }
			else if (ent instanceof HealthPickup || ent instanceof AmmoPickup) {
				g.fillStyle(0x40e0ff).fillRect(Math.round(ent.pos.x * k), Math.round(ent.pos.y * k), 2, 2);
			}
		}
		const p = G.player;
		if (p) {
			// The center of the player's 24 pixel box, and a line in its view direction
			// (angle 0 = north, counter clockwise: the forward vector is -sin, -cos)
			const px = (p.pos.x + 12) * k, py = (p.pos.y + 12) * k;
			g.fillStyle(c3).fillRect(Math.round(px) - 2, Math.round(py) - 2, 4, 4);
			g.lineStyle(1, c3).lineBetween(px, py, px - Math.sin(p.angle) * 8, py - Math.cos(p.angle) * 8);
		}
	}
}
