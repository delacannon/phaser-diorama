import * as Phaser from 'phaser';
import { Animation, type Entity, type PointLight, Timer } from 'phaser-diorama';
import { TILE } from '../assets';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createMazeTextures } from './assets';
import { Explorer, Flask, Key, Stalker } from './entities';
import { type Cell, generateMaze, type Maze } from './generate';

/** Oil burned per second while walking (a full lantern holds 100) and the factor while running. */
const BURN = 1.1, RUN_BURN = 2.6;
/** Where the fog ends; also the cull distance, in pixels. */
const FOG_FAR = 420;
/** Size of one tile on the auto-map, in screen pixels. */
const MAP_SCALE = 7;

/** The keys the scene polls every frame. */
type Keys = Record<'W' | 'A' | 'S' | 'D' | 'Q' | 'E' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SHIFT', Phaser.Input.Keyboard.Key>;
/** The phases of a run. */
type State = 'title' | 'play' | 'won' | 'caught';

/**
 * @classdesc
 * "Wisp Hollow" - a first person escape from a generated maze in the dark.
 *
 * Shows how to build `LevelData` in code (generate.ts) and how to make darkness the
 * game: a very low `world.ambient`, short fog (`renderer.setFog()`) with a matching
 * `world.cullDistance`, and dynamic point lights for everything that glows - the
 * lantern is a `PointLight` in `world.lights` that follows the camera, the keys, flasks
 * and the stalker carry an `entity.light`. The gate is a wall tile that `world.carve()`
 * opens, the stalker uses `entity.canSee()`, and HUD and auto-map are plain Phaser Game
 * Objects on top of the 3D view. The entities are in entities.ts.
 */
export class MazeScene extends DioramaScene {
	/** The polled keys. */
	keys!: Keys;
	/** The phase of the run. */
	state: State = 'title';
	/** The maze of this run. */
	maze!: Maze;
	/** The player entity. */
	player!: Explorer;
	/** The wisp that hunts the player. */
	stalker!: Stalker;
	/** Number of keys collected, 0-3. */
	keysFound = 0;
	/** Oil left in the lantern, 0-100. */
	oil = 100;
	/** True once the gate was carved open. */
	gateOpen = false;
	/** The lantern: a dynamic light at the position of the camera. */
	private lantern!: PointLight;
	/** `seen[y][x]`: tiles that show on the auto-map. */
	private seen: boolean[][] = [];
	/** Counts down to the next heartbeat sound. */
	private readonly beat = new Timer();
	/** When this runs out, the hint text is cleared. */
	private readonly hintTimer = new Timer();
	/** If true, the run starts without the title: set when restarting with R. */
	private skipTitle = false;
	/** "KEYS 1/3", top left. */
	private hud!: Phaser.GameObjects.Text;
	/** The fill of the oil bar; scaled horizontally with the oil level. */
	private oilBar!: Phaser.GameObjects.Rectangle;
	/** Short messages at the bottom of the screen. */
	private hint!: Phaser.GameObjects.Text;
	/** Title, win and lose text in the middle of the screen. */
	private banner!: Phaser.GameObjects.Text;
	/** The auto-map, top right. */
	private automap!: Phaser.GameObjects.Graphics;
	/** Plays a sound effect of sfx.ts by name. */
	private sfx!: (name: string) => void;

	constructor() {
		super('maze');
	}

	/**
	 * Called by Phaser before `create()`, with the data of `scene.restart(data)`.
	 *
	 * @param data - `play`: skip the title screen.
	 */
	init(data?: { play?: boolean }): void {
		this.skipTitle = !!data?.play;
	}

	/**
	 * Sets up the plugin, generates and loads a maze, spawns the entities and creates
	 * the HUD. Runs again on every restart, so all state is reset here.
	 */
	create(): void {
		createMazeTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: 75 });
		const world = diorama.world;
		this.sfx = createSfx(this);

		// Darkness: the level is dimmed to almost nothing, the fog swallows what is far
		// away and nothing behind the fog is even traversed for drawing
		world.ambient = { r: 0.16, g: 0.18, b: 0.26 };
		world.clearColor = [0.004, 0.006, 0.012];
		world.cullDistance = FOG_FAR + TILESIZE;
		diorama.renderer.setFog(0x010204, 30, FOG_FAR);
		// The gate is a rune panel; animate its tile (tile numbers are zero based here)
		world.backgroundAnims = { tiles: { [TILE.RUNE - 1]: new Animation(null, 0.22, [3, 4, 5, 4]) } };

		// A fixed maze with ?seed=123 in the URL, a new one on every run otherwise
		const param = Number(new URLSearchParams(window.location.search).get('seed'));
		const maze = this.maze = generateMaze(param || Math.floor(Math.random() * 1e9));
		world.loadLevel(maze.level);
		this.seen = maze.solid.map(row => row.map(() => false));

		// Entities are placed by their top left corner; center them on their tiles
		const at = (c: Cell, size: number): [number, number] =>
			[(c.x + 0.5) * TILESIZE - size / 2, (c.y + 0.5) * TILESIZE - size / 2];
		this.player = world.spawnEntity(Explorer, ...at(maze.start, 20), { angle: maze.startAngle });
		this.stalker = world.spawnEntity(Stalker, ...at(maze.stalker, 16));
		for (const c of maze.keys) { world.spawnEntity(Key, ...at(c, 20)); }
		for (const c of maze.flasks) { world.spawnEntity(Flask, ...at(c, 20)); }

		// Lights in `world.lights` are plain objects: change them at any time
		this.lantern = { x: 0, y: 0, z: 0, radius: 0, r: 0, g: 0, b: 0 };
		world.lights.push(this.lantern);

		this.keysFound = 0;
		this.oil = 100;
		this.gateOpen = false;
		this.beat.set(1);

		// The HUD: Phaser Game Objects render on top of the 3D view (`diorama.view`)
		const w = this.scale.width, h = this.scale.height;
		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f4e8c8', stroke: '#000', strokeThickness: 4 };
		this.hud = this.add.text(12, 10, '', style);
		this.add.text(12, 38, 'OIL', style);
		this.add.rectangle(58, 50, 164, 14, 0x000000, 0.6).setOrigin(0, 0.5).setStrokeStyle(2, 0x6a5a40);
		this.oilBar = this.add.rectangle(60, 50, 160, 10, 0xffa030).setOrigin(0, 0.5);
		this.add.text(12, h - 10, `seed ${maze.seed}`, { ...style, fontSize: '13px' }).setOrigin(0, 1).setAlpha(0.7);
		this.hint = this.add.text(w / 2, h - 16, '', { ...style, align: 'center' }).setOrigin(0.5, 1);
		this.banner = this.add.text(w / 2, h / 2 - 20, '', { ...style, fontSize: '26px', align: 'center' }).setOrigin(0.5);
		this.automap = this.add.graphics().setPosition(w - maze.width * MAP_SCALE - 12, 12).setAlpha(0.85);

		const keyboard = this.input.keyboard!;
		this.keys = keyboard.addKeys('W,A,S,D,Q,E,UP,DOWN,LEFT,RIGHT,SHIFT') as Keys;
		keyboard.on('keydown-M', () => this.automap.setVisible(!this.automap.visible));
		keyboard.on('keydown-R', () => this.scene.restart({ play: true }));
		// Any key or a click starts the run; a click also locks the pointer for mouse look
		keyboard.on('keydown', () => this.start());
		this.input.on(Phaser.Input.Events.POINTER_DOWN, () => {
			diorama.requestMouseLock();
			this.start();
		});

		this.state = 'title';
		this.banner.setText(
			'W I S P   H O L L O W\n\nFind 3 keys, open the gate, get out.\nYour lantern is running out of oil -\nand something follows the light.\n\n' +
			'WASD move   Mouse / Arrows / Q E turn   Shift run\nM map   R new maze\n\nPress any key'
		);
		if (this.skipTitle) { this.start(); }
	}

	/** Leaves the title screen. Does nothing if the run has started already. */
	private start(): void {
		if (this.state !== 'title') { return; }
		this.state = 'play';
		this.player.angle = this.maze.startAngle; // The title turned the view; face the passage again
		this.banner.setText('');
		this.showHint('Find the 3 keys. Flasks refill your lantern.', 5);
	}

	/**
	 * Shows a message at the bottom of the screen.
	 *
	 * @param text - The message.
	 * @param seconds - How long it stays.
	 */
	private showHint(text: string, seconds = 3.5): void {
		this.hint.setText(text);
		this.hintTimer.set(seconds);
	}

	/**
	 * Returns the tile an entity is on.
	 *
	 * @param entity - The entity; the center of its collision box counts.
	 *
	 * @returns The tile position.
	 */
	tileOf(entity: Entity): Cell {
		return {
			x: Math.floor((entity.pos.x + entity.size.x / 2) / TILESIZE),
			y: Math.floor((entity.pos.y + entity.size.y / 2) / TILESIZE)
		};
	}

	/**
	 * Picks a random maze cell for the stalker to drift to.
	 *
	 * @returns The tile position of the cell. Never the exit chamber.
	 */
	randomTile(): Cell {
		// Cells are the tiles with odd coordinates; the two columns in the east are not part of the maze
		return {
			x: 1 + 2 * Math.floor(Math.random() * ((this.maze.width - 3) / 2)),
			y: 1 + 2 * Math.floor(Math.random() * ((this.maze.height - 1) / 2))
		};
	}

	/**
	 * The player touched an item: counts a key or refills the lantern. The third key
	 * opens the gate.
	 *
	 * @param item - The item; its class tells what it is.
	 */
	collect(item: Entity): void {
		this.sfx('pickup');
		if (!(item instanceof Key)) {
			this.oil = Math.min(100, this.oil + 45);
			this.showHint('Lantern refilled');
			return;
		}
		this.keysFound++;
		if (this.keysFound < 3) {
			this.showHint(`Key ${this.keysFound} of 3`);
			return;
		}
		// Runtime level editing: the sealed wall tile becomes open floor. The plugin
		// rebuilds the meshes around it and makes it passable in the collision map.
		const { gate, exit, solid } = this.maze;
		const world = this.diorama.world;
		world.carve(gate.x, gate.y, TILE.GRATE, TILE.CEILING);
		solid[gate.y][gate.x] = false; // Keep the grid of the path finding in sync
		this.gateOpen = true;
		// A beacon in the exit chamber, now that it can be seen
		world.lights.push({ x: (exit.x + 0.5) * TILESIZE, y: (exit.y + 0.5) * TILESIZE, z: 40, radius: 190, r: 0.3, g: 0.9, b: 1 });
		world.flash(0x80e8ff, 0.6, 0.5);
		this.sfx('door');
		this.showHint('The gate in the east wall grinds open - RUN', 6);
	}

	/** The stalker noticed the player: warn them. */
	alarm(): void {
		this.sfx('missile');
		this.showHint('It has seen your light!', 2.5);
	}

	/** The stalker touched the player: the run is lost. */
	caught(): void {
		if (this.state !== 'play') { return; }
		this.state = 'caught';
		this.sfx('hurt');
		this.diorama.view.setTint(0xff5050); // The view is a Phaser Image: tint it red
		this.banner.setText('THE WISP TOOK YOUR LIGHT\n\nPress R to try another maze');
	}

	/** Plays one beat of the stalker's heartbeat: a short, falling sine tone. */
	private thump(frequency: number, volume: number): void {
		const ctx = (this.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
		if (!ctx || ctx.state !== 'running') { return; }
		const t = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
		osc.frequency.setValueAtTime(frequency, t);
		osc.frequency.exponentialRampToValueAtTime(frequency / 2, t + 0.15);
		gain.gain.setValueAtTime(volume, t);
		gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
		osc.connect(gain).connect(ctx.destination);
		osc.start(t);
		osc.stop(t + 0.15);
	}

	/**
	 * Runs once per frame, after the plugin has updated the entities: burns oil,
	 * moves the lantern light, checks for the exit and refreshes HUD and auto-map.
	 *
	 * @override
	 */
	override update(): void {
		const diorama = this.diorama, tick = diorama.tick;
		const player = this.player, maze = this.maze;
		const tile = this.tileOf(player);

		if (this.state === 'play') {
			const before = this.oil;
			this.oil = Math.max(0, this.oil - BURN * (player.running ? RUN_BURN : 1) * tick);
			if (before > 25 && this.oil <= 25) { this.showHint('The lantern is running low...'); }
			if (before > 0 && this.oil === 0) { this.showHint('Out of oil. Only embers left.', 5); }

			if (tile.x === maze.exit.x && tile.y === maze.exit.y) {
				this.state = 'won';
				this.sfx('pickup');
				this.diorama.world.flash(0xffffff, 1.2, 1);
				this.banner.setText(`YOU ESCAPED WISP HOLLOW\n\nOil left: ${Math.round(this.oil)}%\nPress R for another maze`);
			}

			// The heartbeat: louder and faster the closer the stalker is, higher while it hunts
			const near = 1 - Math.min(1, this.stalker.distanceTo(player) / 600);
			if (near > 0 && this.beat.delta() >= 0) {
				this.beat.set(1.3 - near * 1.1);
				this.thump(this.stalker.hunting ? 95 : 60, 0.05 + near * 0.3);
			}
		}

		// The lantern: follows the camera, shrinks with the oil level and flickers - more
		// so when it is almost empty. Light height is measured from the base floor, the
		// camera height from the middle of the wall.
		const level = this.oil / 100;
		const t = Timer.time;
		const flicker = 1 + Math.sin(t * 13) * 0.03 + Math.sin(t * 31.7) * 0.02 +
			(level < 0.25 ? Math.sin(t * 47) * Math.sin(t * 5.3) * 0.18 : 0);
		const cam = diorama.camera.position; // [x, height, y]
		const lantern = this.lantern;
		lantern.x = cam[0];
		lantern.y = cam[2];
		lantern.z = cam[1] + TILESIZE / 2;
		lantern.radius = (55 + 235 * Math.sqrt(level)) * flicker;
		const glow = (0.2 + 0.45 * level) * flicker;
		lantern.r = glow;
		lantern.g = glow * 0.72;
		lantern.b = glow * 0.38;

		// HUD
		this.hud.setText(`KEYS ${this.keysFound}/3${this.gateOpen ? '   GATE OPEN' : ''}`);
		this.oilBar.setScale(level, 1).setFillStyle(level < 0.25 ? 0xff4020 : 0xffa030);
		if (this.hintTimer.delta() >= 0) { this.hint.setText(''); }

		// Auto-map: the tile we stand on and what is right next to it become known
		for (let y = tile.y - 1; y <= tile.y + 1; y++) {
			for (let x = tile.x - 1; x <= tile.x + 1; x++) {
				// Diagonal neighbours only if they are walls: no peeking around corners
				if (x === tile.x || y === tile.y || maze.solid[y][x]) { this.seen[y][x] = true; }
			}
		}
		if (this.automap.visible) { this.drawMap(); }
	}

	/**
	 * Redraws the auto-map with Phaser Graphics: only the tiles seen so far, the gate
	 * once it was seen, and the player with the view direction.
	 */
	private drawMap(): void {
		const g = this.automap, s = MAP_SCALE, maze = this.maze;
		g.clear();
		g.fillStyle(0x000000, 0.55).fillRect(-3, -3, maze.width * s + 6, maze.height * s + 6);
		for (let y = 0; y < maze.height; y++) {
			for (let x = 0; x < maze.width; x++) {
				if (!this.seen[y][x]) { continue; }
				const gate = x === maze.gate.x && y === maze.gate.y;
				g.fillStyle(gate ? 0x40d8ff : maze.solid[y][x] ? 0x5a4636 : 0xb8b0a0).fillRect(x * s, y * s, s, s);
			}
		}
		// The player: a dot and a smaller one in the view direction
		const cx = (this.player.pos.x + 10) / TILESIZE * s, cy = (this.player.pos.y + 10) / TILESIZE * s;
		const a = this.player.angle;
		g.fillStyle(0xff7020).fillRect(cx - 2, cy - 2, 4, 4);
		g.fillRect(cx - Math.sin(a) * 4 - 1, cy - Math.cos(a) * 4 - 1, 2, 2);
		g.lineStyle(1, 0x6a5a40).strokeRect(-3, -3, maze.width * s + 6, maze.height * s + 6);
	}
}
