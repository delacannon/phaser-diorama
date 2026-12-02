import * as Phaser from 'phaser';
import { Animation, type Color, type LevelData, type PointLight } from 'phaser-diorama';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createPuzzleTextures, PUZZLE_TILE } from './assets';
import { Crate, CRATE_HEIGHT, Hero } from './pieces';

/**
 * The levels, as ASCII maps:
 *
 *   # wall (raised floor)   . floor          @ hero start   $ crate
 *   o target rune           _ pressure plate G gate (down while the plate is held)
 *
 * Every map is a rectangle enclosed by walls; `loadLevel()` adds a border of empty floor.
 * The comment above each level is a solution (U/D/L/R = one step up/down/left/right on
 * the map); the Playwright script `.scratch/verify/puzzle/play.mjs` plays exactly these
 * to prove the levels solvable.
 */
const LEVELS: string[][] = [
	// URULRRDLDR (10 moves)
	[
		'#######',
		'#o...##',
		'#.$$..#',
		'#.@..o#',
		'#######'
	],
	// UUURRDDUULLDRRRRURDLLLLLDDRULURRRRDRULUR (40 moves): park one crate on the plate
	[
		'#########',
		'#...#..o#',
		'#.$.G...#',
		'#.$$#..o#',
		'#@._#####',
		'#########'
	],
	// URRLLURRRRRDRULLLUULLDLDRRRRRURRLDLLLUULDLDRRDURRDRU (52 moves): the crate that
	// holds the plate is needed for the last rune, so it has to leave the plate last
	[
		'###########',
		'#....#....#',
		'#.$$.#.o.o#',
		'#.$..G....#',
		'#.$._#..o.#',
		'#@..o######',
		'###########'
	]
];

/** Height of the walls and of the raised gate, in world units. */
const WALL_HEIGHT = 28;
/** Duration of one tile step of the hero and of a pushed crate, in milliseconds. */
const STEP_TIME = 130;
/** Vertical field of view of the camera, in degrees. */
const FOV = 50;
/** How far the camera looks down, in radians below the horizon. */
const CAMERA_PITCH = 1;
/** Light map color of the room: the same dim light everywhere, so the point lights stand out. */
const ROOM_LIGHT = 0x9098b8;
/** Light map color of the empty floor around the room: nearly black. */
const OUTSIDE_LIGHT = 0x1a1e2c;
/** Light of a free target rune. */
const FREE: Color = { r: 0.15, g: 0.6, b: 1 };
/** Light of a target rune that is covered by a crate. */
const COVERED: Color = { r: 1, g: 0.7, b: 0.2 };

/** A step on the map, as [dx, dy] in tiles. */
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;
/** What a key can do: move one tile, take back a move or restart the level. */
type Action = keyof typeof DIRS | 'undo' | 'restart';
/** The actions by `KeyboardEvent.code`. */
const KEYS: Record<string, Action> = {
	KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left',
	KeyD: 'right', ArrowRight: 'right', KeyZ: 'undo', KeyR: 'restart'
};

/** The positions of all pieces before a move, for undo: the hero and every crate as [cx, cy]. */
type Snapshot = { hero: [number, number]; crates: [number, number][] };

/**
 * @classdesc
 * "Wisp Crates" - a top-down crate pushing puzzle on a grid. Push every crate onto a
 * glowing rune; a crate (or the hero) on the pressure plate lowers the gate.
 *
 * Plugin features shown:
 *  - a level without ceiling, seen from a fixed camera high above that frames the room
 *  - walls as raised floor (a `heights` layer), so they have tops when seen from above
 *  - grid logic in the scene, moves animated with Phaser tweens (the plugin's physics
 *    are not used at all)
 *  - non-billboard entities: the crates are blocks made of Quads (see `Crate` in
 *    `pieces.ts`, which also explains why they are not part of the level)
 *  - runtime level editing: the gate sinks and rises with `world.setFloorHeight()`, the
 *    pressure plate changes its tile with `world.setTile()`
 *  - animated tiles (`world.backgroundAnims`) and point lights (`world.lights`) on the
 *    targets that change color when covered, a point light on the hero (`entity.light`)
 *  - `world.flash()` for the celebration, Phaser Text objects over the view as HUD
 */
export class PuzzleScene extends DioramaScene {
	/** Plays a synthesized sound effect by name. */
	private sfx!: (name: string) => void;
	/** `title` until the first key press, `solved` during the celebration, `won` after the last level. */
	private mode: 'title' | 'play' | 'solved' | 'won' = 'title';
	/** Index into `LEVELS` of the level that is loaded. */
	private levelIndex = 0;
	/** Moves made in the current level; undo takes them back. */
	private moves = 0;
	/** Moves of all levels solved so far, for the final screen. */
	private totalMoves = 0;
	/** True while a step is tweened; key presses are buffered in `queued` meanwhile. */
	private busy = false;
	/** The one key press that is remembered while a step is tweened. */
	private queued: Action | null = null;
	/** `timeStamp` of the last key event that was handled, to skip events Phaser reports twice. */
	private lastKey = 0;
	/** The positions before each move of the current level, oldest first. */
	private history: Snapshot[] = [];

	/** The static part of the level with its border as `cells[y][x]`: '#', '.', 'o', '_', 'G' or ' '. */
	private cells: string[][] = [];
	/** The hero. */
	private hero!: Hero;
	/** All crates of the level. */
	private crates: Crate[] = [];
	/** The target runes: tile position, their point light and whether a crate is on them. */
	private targets: { x: number; y: number; light: PointLight; covered: boolean }[] = [];
	/** Tile position of the pressure plate and whether it is held down; null if the level has none. */
	private plate: { x: number; y: number; down: boolean } | null = null;
	/** The gate: tile position, state, current height `h` (tweened) and that tween; null if none. */
	private gate: { x: number; y: number; open: boolean; h: number; tween?: Phaser.Tweens.Tween } | null = null;

	/** Top left: level and move counter. */
	private hud!: Phaser.GameObjects.Text;
	/** Below the HUD: a warning while a crate is stuck. */
	private note!: Phaser.GameObjects.Text;
	/** Centered: title, "solved" and the final screen. */
	private banner!: Phaser.GameObjects.Text;

	constructor() {
		super('puzzle');
	}

	/**
	 * Sets up the plugin, the input and the HUD, then loads the first level behind the
	 * title. Resets all state, since the same scene instance is reused on a restart.
	 */
	create(): void {
		createPuzzleTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: FOV });
		const world = diorama.world;
		this.sfx = createSfx(this);

		world.registerEntities({ Hero, Crate });
		world.clearColor = [0.03, 0.035, 0.06];
		// Darken the light map a little more, so the point lights do most of the work
		world.ambient = { r: 0.8, g: 0.82, b: 0.95 };
		// Tile animations are set per tileset, by 0-based tile, with 0-based frames:
		// the target tile cycles through its three glow frames
		const t = PUZZLE_TILE.TARGET - 1;
		world.backgroundAnims = { 'puzzle-tiles': { [t]: new Animation(null, 0.16, [t, t + 1, t + 2, t + 1]) } };
		diorama.renderer.setFog(0x05060a, 900, 2400); // The renderer is shared by all scenes: always set it

		const keyboard = this.input.keyboard!;
		keyboard.addCapture('UP,DOWN,LEFT,RIGHT,SPACE'); // Keep the page from scrolling
		keyboard.on('keydown', (event: KeyboardEvent) => {
			// Phaser dispatches its whole key queue again when several key events arrive within
			// one frame; a puzzle must not make a move twice, so every event counts only once
			if (event.timeStamp > this.lastKey) {
				this.lastKey = event.timeStamp;
				this.onKey(KEYS[event.code]);
			}
		});

		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f0f4ff', stroke: '#000', strokeThickness: 4 };
		const { width, height } = this.scale;
		this.hud = this.add.text(12, 10, '', style);
		this.note = this.add.text(12, 36, '', { ...style, fontSize: '15px', color: '#ff9a8a' });
		this.add.text(width / 2, height - 10, 'WASD / ARROWS move    Z undo    R restart level', { ...style, fontSize: '15px' })
			.setOrigin(0.5, 1);
		this.banner = this.add.text(width / 2, height / 2 - 30, '', { ...style, fontSize: '26px', align: 'center' })
			.setOrigin(0.5);

		this.mode = 'title';
		this.totalMoves = 0;
		this.loadLevel(0);
		this.banner.setText(
			'W I S P   C R A T E S\n\nPush every crate onto a glowing rune.\n' +
			'A crate (or you) on the orange plate\nlowers the striped gate.\n\nPress any key'
		);
	}

	/**
	 * Builds the level data from an ASCII map, loads it, spawns the pieces and frames the
	 * room with the camera. Also used to restart a level; resets the moves and the undo
	 * history.
	 *
	 * @param index - Index into `LEVELS`.
	 */
	private loadLevel(index: number): void {
		const world = this.diorama.world;
		const map = LEVELS[index];
		const tiles: Record<string, number> = {
			'#': PUZZLE_TILE.WALL, o: PUZZLE_TILE.TARGET, _: PUZZLE_TILE.PLATE, G: PUZZLE_TILE.GATE
		};
		this.tweens.killAll(); // Steps, gate and hops of the previous level
		this.time.removeAllEvents();
		this.levelIndex = index;
		this.moves = 0;
		this.busy = false;
		this.queued = null;
		this.history = [];
		this.targets = [];
		this.plate = this.gate = null;

		// Frame the room: aim a little south of its center (the HUD and the wall tops take
		// room at the top) and back off until the room fits the view in both directions.
		const w = map[0].length * TILESIZE, h = map.length * TILESIZE;
		const tan = Math.tan(Phaser.Math.DegToRad(FOV / 2));
		const dist = Math.max((h * Math.sin(CAMERA_PITCH)) / tan, w / (tan * this.scale.width / this.scale.height)) * 0.62 + 90;
		const cameraY = TILESIZE + h / 2 + 12 + dist * Math.cos(CAMERA_PITCH);
		this.diorama.camera.setPosition(TILESIZE + w / 2, cameraY, dist * Math.sin(CAMERA_PITCH) - TILESIZE / 2);
		this.diorama.camera.setRotation(-CAMERA_PITCH, 0, 0);

		// The plugin only draws what is visible from the sector below the camera, so the
		// camera has to stay above the map: surround the room with dark, empty floor (' ')
		// that reaches far enough south.
		const empty = ' '.repeat(map[0].length + 2);
		const south = Math.ceil((cameraY - h) / TILESIZE);
		const rows = [empty, ...map.map(row => ` ${row} `), ...new Array<string>(south).fill(empty)];

		// Every tile is floor; walls and the gate are simply higher. The floor tile of a
		// raised tile is also used for its sides.
		const pieces: { ch: string; x: number; y: number }[] = [];
		this.cells = rows.map((row, y) => [...row].map((ch, x) => {
			if (ch === '@' || ch === '$') { pieces.push({ ch, x, y }); }
			return ch === '@' || ch === '$' ? '.' : ch;
		}));
		const level: LevelData = {
			entities: [],
			layer: [
				{ name: 'floor', tilesize: TILESIZE, tilesetName: 'puzzle-tiles', data: this.cells.map(r => r.map(c => tiles[c] ?? PUZZLE_TILE.FLOOR)) },
				// Heights in world units (scale 1); this layer is what enables setFloorHeight()
				{ name: 'heights', tilesize: TILESIZE, scale: 1, data: this.cells.map(r => r.map(c => (c === '#' || c === 'G' ? WALL_HEIGHT : 0))) },
				// A light layer can be given as colors instead of tiles of a palette texture
				{ name: 'light', tilesize: TILESIZE, data: [], colors: this.cells.map(r => r.map(c => (c === ' ' ? OUTSIDE_LIGHT : ROOM_LIGHT))) }
			]
		};
		world.loadLevel(level); // Also removes the entities and point lights of the previous level

		this.crates = [];
		for (const { ch, x, y } of pieces) {
			if (ch === '@') { this.hero = world.spawnEntity(Hero, x * TILESIZE, y * TILESIZE); }
			else { this.crates.push(world.spawnEntity(Crate, x * TILESIZE, y * TILESIZE)); }
		}
		this.cells.forEach((row, y) => row.forEach((c, x) => {
			if (c === 'o') {
				// A point light above the rune; color and height are set in refresh()
				const light = { x: (x + 0.5) * TILESIZE, y: (y + 0.5) * TILESIZE, z: 0, radius: 100, ...FREE };
				world.lights.push(light);
				this.targets.push({ x, y, light, covered: false });
			}
			else if (c === '_') { this.plate = { x, y, down: false }; }
			else if (c === 'G') { this.gate = { x, y, open: false, h: WALL_HEIGHT }; }
		}));

		this.banner.setText('');
		this.refresh();
	}

	/**
	 * Handles a key press: starts the game on the title, restarts, or queues/runs a move.
	 *
	 * @param action - What the key does; undefined for keys without a function.
	 */
	private onKey(action: Action | undefined): void {
		if (this.mode === 'title') {
			this.mode = 'play';
			this.banner.setText('');
		}
		else if (action === 'restart') {
			if (this.mode === 'solved') { return; } // The next level is on its way
			// After the last level R starts over; otherwise it resets the current level
			const again = this.mode === 'won';
			if (again) { this.totalMoves = 0; }
			this.sfx('pop');
			this.mode = 'play';
			this.loadLevel(again ? 0 : this.levelIndex);
		}
		else if (action && this.mode === 'play') {
			if (this.busy) { this.queued = action; } // Remember one key press while a step is tweened
			else if (action === 'undo') { this.undo(); }
			else { this.move(action); }
		}
	}

	/**
	 * Returns the crate on a tile.
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 *
	 * @returns The crate, or undefined if there is none.
	 */
	private crateAt(x: number, y: number): Crate | undefined {
		return this.crates.find(c => c.cx === x && c.cy === y);
	}

	/**
	 * Tells whether a tile can not be entered at all: a wall or the closed gate.
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 *
	 * @returns True if neither the hero nor a crate can move there.
	 */
	private blocked(x: number, y: number): boolean {
		const gate = this.gate;
		return this.cells[y][x] === '#' || (!!gate && gate.x === x && gate.y === y && !gate.open);
	}

	/**
	 * Moves the hero one tile, pushing the crate in front of him if there is room behind it.
	 *
	 * @param dir - The direction of the step.
	 */
	private move(dir: keyof typeof DIRS): void {
		const hero = this.hero;
		const [dx, dy] = DIRS[dir];
		const x = hero.cx + dx, y = hero.cy + dy;
		const crate = this.crateAt(x, y);
		// One crate at a time, and never into a wall, the closed gate or another crate
		if (this.blocked(x, y) || (crate && (this.blocked(x + dx, y + dy) || this.crateAt(x + dx, y + dy)))) {
			this.sfx('empty');
			return;
		}

		this.history.push(this.snapshot());
		this.moves++;
		hero.cx = x;
		hero.cy = y;
		if (crate) {
			crate.cx += dx;
			crate.cy += dy;
			this.sfx('sawhit');
		}
		// The logic is done; the rest is animation. The crate slides in sync with the hero.
		this.busy = true;
		hero.currentAnim = hero.anims.walk;
		if (crate) { this.tweens.add({ targets: crate, tx: crate.cx, ty: crate.cy, duration: STEP_TIME }); }
		this.tweens.add({
			targets: hero, tx: x, ty: y, duration: STEP_TIME,
			onComplete: () => {
				this.busy = false;
				hero.currentAnim = hero.anims.idle;
				const next = this.queued;
				this.queued = null;
				if (next) { this.onKey(next); }
			}
		});
		this.refresh();
	}

	/**
	 * Records where everything is.
	 *
	 * @returns The cells of the hero and of all crates, in the order of `crates`.
	 */
	private snapshot(): Snapshot {
		return { hero: [this.hero.cx, this.hero.cy], crates: this.crates.map(c => [c.cx, c.cy]) };
	}

	/** Takes back the last move: everything slides back to where it was before. */
	private undo(): void {
		const last = this.history.pop();
		if (!last) { return; }
		this.moves--;
		this.sfx('pop');
		[this.hero, ...this.crates].forEach((piece, i) => {
			[piece.cx, piece.cy] = i ? last.crates[i - 1] : last.hero;
			this.tweens.add({ targets: piece, tx: piece.cx, ty: piece.cy, duration: STEP_TIME / 2 });
		});
		this.refresh();
	}

	/**
	 * Brings everything that depends on the positions up to date after a move, an undo or
	 * loading a level: plate and gate, the lights of the targets, the tints of the crates
	 * and the HUD. Starts the celebration when all targets are covered.
	 */
	private refresh(): void {
		const world = this.diorama.world;
		const hero = this.hero;
		const gate = this.gate, plate = this.plate;

		if (gate && plate) {
			const down = !!this.crateAt(plate.x, plate.y) || (hero.cx === plate.x && hero.cy === plate.y);
			if (down !== plate.down) {
				plate.down = down;
				// Runtime level editing: swap the floor tile of the plate
				world.setTile('floor', plate.x, plate.y, down ? PUZZLE_TILE.PLATE_DOWN : PUZZLE_TILE.PLATE);
			}
			// The gate is down while the plate is held - and never rises below a crate or the hero
			const open = down || !!this.crateAt(gate.x, gate.y) || (hero.cx === gate.x && hero.cy === gate.y);
			if (open !== gate.open) {
				gate.open = open;
				this.sfx('door');
				const to = open ? 0 : WALL_HEIGHT;
				gate.tween?.stop();
				gate.tween = this.tweens.add({
					targets: gate, h: to, duration: 200, ease: 'Sine.easeInOut',
					// Runtime level editing: only the meshes around the tile are rebuilt, so
					// this is fine to call every frame. Whole units are plenty.
					onUpdate: () => world.setFloorHeight(gate.x, gate.y, Math.round(gate.h)),
					onComplete: () => world.setFloorHeight(gate.x, gate.y, to)
				});
			}
		}

		for (const target of this.targets) {
			const covered = !!this.crateAt(target.x, target.y);
			if (covered && !target.covered) { this.sfx('pickup'); }
			target.covered = covered;
			// Point lights are plain objects: change them at any time. A covered rune
			// lights its crate from above.
			Object.assign(target.light, covered ? COVERED : FREE, { z: covered ? CRATE_HEIGHT + 34 : 26 });
		}

		let stuck = false;
		for (const crate of this.crates) {
			const { cx, cy } = crate, wall = (x: number, y: number): boolean => this.cells[y][x] === '#';
			const onTarget = this.cells[cy][cx] === 'o';
			// In a corner of two walls a crate can never be pushed again (fine on the plate)
			const cornered = this.cells[cy][cx] === '.' && (wall(cx, cy - 1) || wall(cx, cy + 1)) && (wall(cx - 1, cy) || wall(cx + 1, cy));
			crate.setState(onTarget, cornered);
			stuck ||= cornered;
		}

		this.hud.setText(`LEVEL ${this.levelIndex + 1}/${LEVELS.length}    MOVES ${this.moves}`);
		this.note.setText(stuck ? 'A crate is stuck in a corner: Z to undo, R to restart' : '');
		if (this.mode === 'play' && this.targets.every(t => t.covered)) { this.celebrate(); }
	}

	/** Level solved: a flash, a fanfare and hopping crates; then the next level or the final screen. */
	private celebrate(): void {
		const last = this.levelIndex === LEVELS.length - 1;
		this.mode = 'solved';
		this.totalMoves += this.moves;
		this.diorama.world.flash(0xffe9a0, 0.7, 0.9); // Lights up the whole world, fading out
		this.sfx('pickup');
		this.time.delayedCall(160, () => this.sfx('jump'));
		this.hop();
		this.banner.setText(`LEVEL SOLVED\nin ${this.moves} moves`);

		this.time.delayedCall(1600, () => {
			if (!last) {
				this.mode = 'play';
				this.loadLevel(this.levelIndex + 1);
				return;
			}
			this.mode = 'won';
			this.banner.setText(`ALL LEVELS SOLVED\n\n${this.totalMoves} moves in total\n\nPress R to play again`);
			this.sfx('thunder');
			// Keep partying on the final screen
			this.time.addEvent({
				delay: 1100, loop: true, callback: () => {
					this.diorama.world.flash(Phaser.Utils.Array.GetRandom([0x66ccff, 0xffcc66, 0xcc88ff]), 0.6, 0.6);
					this.hop();
				}
			});
		});
	}

	/** Lets all crates and the hero jump once, one after the other. */
	private hop(): void {
		[...this.crates, this.hero].forEach((piece, i) => {
			this.tweens.add({ targets: piece, hop: 18, duration: 150, delay: i * 70, yoyo: true, ease: 'Quad.easeOut' });
		});
	}

	/** Lets the lights of the free runes pulse; everything else is driven by keys and tweens. */
	override update(): void {
		for (const target of this.targets) {
			target.light.radius = target.covered ? 120 : 96 + Math.sin(this.time.now / 180 + target.x) * 10;
		}
	}
}
