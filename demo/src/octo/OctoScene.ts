import { type Entity, Hud, type LevelData, Timer } from 'phaser-diorama';
import { AmmoPickup, HealthPickup } from '../entities/Pickups';
import { Wisp, WispPortal } from '../entities/Wisp';
import { type Lamp, TILESIZE } from '../level';
import { GameScene } from '../scenes/GameScene';
import { G } from '../state';
import { LockDoor, Prism, Warden } from './entities';
import { type Bastion, buildBastion } from './level';

/** Screen pixels per tile on the minimap. */
const MINIMAP_SCALE = 3;

/**
 * @classdesc
 * "Wisp Bastion" - the first person shooter of the demo (GameScene) in another level: a
 * bastion of octagonal halls. It is the example for the plugin's diagonal (45 degree)
 * walls, and for reusing a whole game with a different level.
 *
 * Everything the shooter consists of is inherited: the plugin setup, the Player, the
 * weapons, the HUD, the lamps and the lightning. This scene only replaces the level
 * (`buildLevel()`, see level.ts in this folder) and the game loop: instead of endless
 * spawning, each hall has waves of wisps, and clearing a hall unlocks the door to the
 * next one. Clearing the last hall wins the game.
 *
 * Plugin features shown:
 *  - Diagonal walls: `DIAGONAL` values in the `collision` layer (level.ts). They appear
 *    as the cut corners of the halls (concave), as pillars (convex), as a corridor that
 *    runs at 45 degrees, on a raised floor, below a high ceiling and below the open sky.
 *  - Their collisions come with the entity physics: the player and the wisps slide along
 *    them, projectiles hit them, and with `bounciness` projectiles are reflected by them
 *    (the Prism, weapon 6, and the embers of the wardens: entities.ts).
 *  - `collisionMap.diagonalAt()` to read them back, here for the minimap.
 *  - Together with the other level layers: `heights`, `ceilingHeights`, `stairs`, `ramps`,
 *    the sky and the light layers.
 */
export class OctoScene extends GameScene {
	/** The message shown when the game starts. */
	protected override startMessage = 'Clear the gatehouse!';
	/** The parts of the level that are not level data: halls, door and pickup tiles. */
	private bastion!: Bastion;
	/** The locked exit door of each hall, by the hall's index (the last hall has none). */
	private exits: (LockDoor | undefined)[] = [];
	/**
	 * Index into `bastion.halls` of the hall the player has to clear next.
	 *
	 * @default 0
	 */
	private hallIndex = 0;
	/**
	 * The number of waves of the current hall that were spawned so far; 0 while the player
	 * has not entered the hall yet.
	 *
	 * @default 0
	 */
	private wave = 0;
	/**
	 * Runs during the short break before a wave; null while a wave is fought or the player
	 * is on the way to the next hall.
	 *
	 * @default null
	 */
	private waveTimer: Timer | null = null;
	/**
	 * Measures the time of a run: created in the first frame of play, null before that.
	 *
	 * @default null
	 */
	private runTimer: Timer | null = null;

	/**
	 * Registers the scene under the key `octo`.
	 */
	constructor() {
		super('octo');
	}

	/**
	 * Sets up the shooter (see `GameScene.create()`, which also loads the level through
	 * `startLevel()`), then adjusts the title screen and adds the keys of this example.
	 *
	 * @override
	 */
	override create(): void {
		super.create();
		G.hud.title = 'WISP BASTION';
		G.hud.help = [
			'WASD move', 'Mouse/arrows look', 'Click/Ctrl shoot', 'Space jump', '1-6 weapons', 'R restart'
		];
		// The bastion is 41 tiles wide: put the minimap into the top right corner again
		this.minimap.setPosition(this.scale.width - 41 * MINIMAP_SCALE - 8, 54);

		const keyboard = this.input.keyboard!;
		// The Controls of the shooter know the keys 1-5; the Prism is weapon number 6
		keyboard.on('keydown-SIX', () => { if (G.mode === 'playing') { G.player?.switchWeapon(5); } });
		// R restarts a run at any time; Enter starts one without the mouse
		keyboard.on('keydown-R', () => { if (G.mode !== 'title') { this.startLevel('playing'); } });
		keyboard.on('keydown-ENTER', () => {
			if (G.mode === 'title') {
				G.mode = 'playing';
				G.hud.showMessage(this.startMessage);
			}
		});
	}

	/**
	 * Builds the bastion instead of the level of the shooter.
	 *
	 * @override
	 *
	 * @returns The level data for `world.loadLevel()` and the lamps of the map.
	 */
	protected override buildLevel(): { level: LevelData; lamps: Lamp[] } {
		this.bastion = buildBastion();
		return this.bastion;
	}

	/**
	 * (Re)loads the level and resets the run: spawns the doors and the pickups, hands the
	 * player the Prism and makes the first hall the current one.
	 *
	 * @override
	 *
	 * @param mode - The game mode to start in: `title` or `playing`.
	 */
	protected override startLevel(mode: 'title' | 'playing'): void {
		super.startLevel(mode);
		const world = this.diorama.world;
		const { halls, doors, pickups } = this.bastion;

		// Entities that are only spawned from code need no registerEntities(). A door is
		// spawned at the top left corner of its tile; it is locked if it is the exit of a hall.
		this.exits = [];
		for (const { x, y } of doors) {
			const hall = halls.findIndex(h => h.exit?.x === x && h.exit.y === y);
			const door = world.spawnEntity(LockDoor, x * TILESIZE, y * TILESIZE, { locked: hall >= 0 });
			if (hall >= 0) { this.exits[hall] = door; }
		}
		// Pickups are 16 pixels big: +24 centers them on the tile
		for (const { x, y, health } of pickups) {
			world.spawnEntity<Entity>(health ? HealthPickup : AmmoPickup, x * TILESIZE + 24, y * TILESIZE + 24);
		}
		// The Player created its weapons in ready(), at the end of loadLevel()
		G.player!.weapons.push(new Prism(world));

		this.hallIndex = 0;
		this.wave = 0;
		this.waveTimer = null;
		this.runTimer = null;
		G.hud.status = '';
	}

	/**
	 * Runs the game: lights, the waves of the current hall, the death animation, the
	 * minimap. Called by Phaser every frame, after the plugin has updated the world.
	 *
	 * @override
	 */
	override update(): void {
		this.updateLights();
		if (G.mode === 'playing') { this.updateHalls(); }
		else if (G.mode === 'dead') { this.updateDeathAnim(); }
		this.drawMinimap();
	}

	/**
	 * The game loop: starts the waves of the current hall once the player has entered it,
	 * unlocks its exit when the last wave is beaten, and wins the game after the last hall.
	 * Also keeps the status line of the HUD up to date.
	 */
	private updateHalls(): void {
		const halls = this.bastion.halls, hall = halls[this.hallIndex], player = G.player!;
		// A Timer without a target counts up from 0: delta() is the time since it was made
		this.runTimer ??= new Timer();
		const title = `Hall ${this.hallIndex + 1}/${halls.length}: ${hall.name}`;

		if (this.wave === 0) {
			// Not entered yet: wait until the center of the player is inside the hall
			const tx = (player.pos.x + player.size.x / 2) / TILESIZE;
			const ty = (player.pos.y + player.size.y / 2) / TILESIZE;
			const [x1, y1, x2, y2] = hall.rect;
			if (tx >= x1 && tx < x2 + 1 && ty >= y1 && ty < y2 + 1) { this.spawnWave(); }
			G.hud.status = `${title}\nFind the hall`;
			return;
		}

		// The enemies left: wisps (wardens are wisps, too) and portals that did not open yet
		let left = 0;
		for (const ent of this.diorama.world.entities) {
			if ((ent instanceof Wisp || ent instanceof WispPortal) && !ent._killed) { left++; }
		}
		G.hud.status = `${title}\nWave ${this.wave}/${hall.waves.length} - ${left} left`;
		if (left > 0) { return; }

		if (this.wave < hall.waves.length) {
			// A break of 1.5 seconds, then the next wave
			this.waveTimer ??= new Timer(1.5);
			if (this.waveTimer.delta() >= 0) { this.spawnWave(); }
		}
		else if (this.hallIndex < halls.length - 1) {
			// Hall cleared: open the way to the next one
			this.exits[this.hallIndex]?.unlock();
			this.hallIndex++;
			this.wave = 0;
			G.hud.showMessage(`${hall.name} cleared!\nA door unlocked`, 3);
			G.sfx('pickup');
		}
		else {
			// The last hall: the game is won. In the `won` mode the Player ignores the
			// input and the HUD hides the weapon; R starts a new run.
			const time = Math.floor(this.runTimer.delta());
			const clock = `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
			G.mode = 'won';
			G.hud.status = '';
			G.hud.showMessage(
				`BASTION CLEARED!\nTime ${clock} - ${G.kills} wisps\nPress R to play again`, Hud.TIME.PERMANENT
			);
			G.sfx('thunder');
			this.diorama.world.flash(0xd0b0ff, 1.2, 1.2);
		}
	}

	/**
	 * Opens the portals of the next wave of the current hall, on random portal tiles of
	 * that hall. Wardens join the last wave.
	 */
	private spawnWave(): void {
		const world = this.diorama.world, hall = this.bastion.halls[this.hallIndex];
		const count = hall.waves[this.wave];
		this.wave++;
		this.waveTimer = null;

		// Shuffle the portal tiles (Fisher-Yates) and use the first ones, so no two
		// portals of a wave share a tile while there are enough tiles
		const tiles = [...hall.portals];
		for (let i = tiles.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[tiles[i], tiles[j]] = [tiles[j], tiles[i]];
		}
		for (let i = 0; i < count; i++) {
			const { x, y } = tiles[i % tiles.length];
			// +22 centers the 20 pixel box on the tile. A WispPortal releases a Wisp when
			// the player is near; a Warden appears right away.
			const warden = this.wave === hall.waves.length && i < hall.wardens;
			world.spawnEntity<Entity>(warden ? Warden : WispPortal, x * TILESIZE + 22, y * TILESIZE + 22);
		}
		if (this.wave > 1) {
			G.hud.showMessage(this.wave === hall.waves.length ? 'Last wave!' : 'Next wave!', 1.5);
		}
	}

	/**
	 * The minimap of the shooter, with diagonal tiles: of a tile that is cut by a diagonal
	 * wall only the open half is drawn, as a triangle. Also shows the locked doors.
	 *
	 * @override
	 */
	protected override drawMinimap(): void {
		const g = this.minimap, map = this.floorMap, s = MINIMAP_SCALE;
		const collision = this.diorama.world.collisionMap;
		g.clear();
		g.setVisible(G.mode !== 'title');
		if (!g.visible) { return; }

		g.fillStyle(0x000000, 0.45).fillRect(-2, -2, map.width * s + 4, map.height * s + 4);
		g.fillStyle(0x8fa3b8, 0.9);
		for (let y = 0; y < map.height; y++) {
			for (let x = 0; x < map.width; x++) {
				if (!map.hasTile(x, y)) { continue; }
				// diagonalAt() returns the solid corner of a diagonal tile as signs
				// (sx, sy: -1 = west / north, 1 = east / south), or null for other tiles
				const d = collision.diagonalAt(x, y);
				if (!d) {
					g.fillRect(x * s, y * s, s, s);
					continue;
				}
				// The open half: the corner opposite the solid one (ox, oy) and the two
				// corners the wall runs between
				const ox = d.sx > 0 ? x : x + 1, oy = d.sy > 0 ? y : y + 1;
				const wx = d.sx > 0 ? x + 1 : x, wy = d.sy > 0 ? y + 1 : y;
				g.fillTriangle(ox * s, oy * s, wx * s, oy * s, ox * s, wy * s);
			}
		}

		// Entity positions are in map pixels: scale them down to minimap pixels
		const k = s / TILESIZE;
		for (const ent of this.diorama.world.entities) {
			// Wardens orange, wisps violet, pickups cyan, locked doors red
			let color = -1;
			if (ent instanceof Wisp) { color = ent instanceof Warden ? 0xff9040 : 0xe060ff; }
			else if (ent instanceof HealthPickup || ent instanceof AmmoPickup) { color = 0x40e0ff; }
			else if (ent instanceof LockDoor && ent.locked) { color = 0xff4040; }
			if (color >= 0) {
				const ex = Math.round((ent.pos.x + ent.size.x / 2) * k), ey = Math.round((ent.pos.y + ent.size.y / 2) * k);
				g.fillStyle(color).fillRect(ex - 1, ey - 1, 3, 3);
			}
		}
		const p = G.player;
		if (p) {
			// The center of the player's box, and a line in its view direction
			// (angle 0 = north, counter clockwise: the forward vector is -sin, -cos)
			const px = (p.pos.x + p.size.x / 2) * k, py = (p.pos.y + p.size.y / 2) * k;
			g.fillStyle(0xffffff).fillRect(Math.round(px) - 1, Math.round(py) - 1, 3, 3);
			g.lineStyle(1, 0xffffff).lineBetween(px, py, px - Math.sin(p.angle) * 7, py - Math.cos(p.angle) * 7);
		}
	}
}
