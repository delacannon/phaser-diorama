import * as Phaser from 'phaser';
import { Animation, Sky } from 'phaser-diorama';
import { TILE } from '../assets';
import { setupDiorama } from '../game';
import { TILESIZE } from '../level';
import { DioramaScene } from '../scenes/DioramaScene';
import { createSfx } from '../sfx';
import { createRaceTextures } from './assets';
import { Gate, Kart, MAX_SPEED, TrackWisp } from './entities';
import { buildTrack, GATES, HEIGHT, START, type Track, WIDTH } from './track';

/** Number of laps of a race. */
const LAPS = 3;
/** The race is lost when it takes longer than this, in seconds. */
const TIME_LIMIT = 100;
/** Distance of the chase camera behind the kart at standstill, in pixels. */
const CAMERA_BACK = 92;
/** Height of the chase camera above the kart, in world units. */
const CAMERA_UP = 46;
/** Pixels per tile on the minimap. */
const MAP_SCALE = 4;

/** The keys of the racer. */
type Keys = Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT', Phaser.Input.Keyboard.Key>;

/** The phases of a race. */
type State = 'title' | 'countdown' | 'racing' | 'won' | 'lost';

/**
 * Formats a time for the HUD.
 *
 * @param seconds - The time in seconds.
 *
 * @returns The time as `m:ss.cc`.
 */
function formatTime(seconds: number): string {
	const m = Math.floor(seconds / 60), s = seconds - m * 60;
	return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/**
 * @classdesc
 * "Wisp Circuit" - a third person time trial racer: three laps around a closed circuit
 * against the clock, through all checkpoints, past roaming wisps and over boost pads.
 *
 * Plugin features this example shows:
 *  - A chase camera: `diorama.camera` is placed behind and above the kart each frame,
 *    follows its heading smoothly and rolls into turns.
 *  - Entity physics for a vehicle: `vel` set from heading and speed, collision against
 *    raised floor (`stepHeight`), `handleMovementTrace()` for wall hits, gravity.
 *  - A level made of heights only: kerbs and walls are raised floor, a hill is built
 *    from `stairs` tiles (see `buildTrack()`).
 *  - Entity checks (`checkAgainst` / `check()`) for the checkpoints and entity
 *    collisions (`collides` / `collideWith()`) for the wisps.
 *  - A non-billboard sprite (`rotateToView = false`) and a custom `draw()` (shadow).
 *  - `world.sky`, fog with `world.cullDistance`, an animated floor tile
 *    (`world.backgroundAnims`), entity lights and `world.flash()`.
 *  - Phaser Text and Graphics on top of the 3D view as HUD and minimap.
 */
export class RaceScene extends DioramaScene {
	/** The steering keys; read by the kart. */
	keys!: Keys;
	/** The current phase of the race. The entities only move while it is 'racing'. */
	state: State = 'title';
	/** The circuit: level data and lookup tables. */
	track!: Track;
	/** Plays a synthesized sound effect by name, see `createSfx()`. */
	sfx!: (name: string) => void;

	/** The player's kart. */
	private kart!: Kart;
	/** The checkpoint entities, in the order of `GATES`. */
	private gates: Gate[] = [];
	/** The roaming wisps, for the minimap. */
	private wisps: TrackWisp[] = [];
	/** The lap the kart is on, starting at 1. */
	private lap = 1;
	/** Index of the checkpoint that has to be passed next. */
	private nextGate = 1;
	/** Time of the current lap, in seconds. */
	private lapTime = 0;
	/** Time since the start of the race, in seconds. */
	private raceTime = 0;
	/** The best lap of this race, in seconds; Infinity before the first lap is done. */
	private bestLap = Infinity;
	/** Seconds left until the start while the state is 'countdown'. */
	private countdown = 0;
	/** The chase camera: smoothed yaw, roll (radians) and height (world units). */
	private readonly cam = { yaw: 0, roll: 0, z: 0 };

	/** The status lines in the top left corner. */
	private hud!: Phaser.GameObjects.Text;
	/** Large text in the middle of the screen: title, countdown, results. */
	private banner!: Phaser.GameObjects.Text;
	/** The moving parts of the minimap; redrawn every frame. */
	private blips!: Phaser.GameObjects.Graphics;

	/** Registers the scene under the key `race`. */
	constructor() {
		super('race');
	}

	/**
	 * Builds the world, the entities, the HUD and the controls. Runs again on every
	 * restart of the scene; the plugin has torn down the previous world by then.
	 *
	 * @param data - Scene data. `quick` skips the title screen (set when restarting with R).
	 */
	create(data: { quick?: boolean }): void {
		createRaceTextures(this);
		const diorama = setupDiorama(this.diorama, { fov: 70 });
		const world = diorama.world;
		this.sfx = createSfx(this);

		world.gravity = 6;
		// Open air: a panorama behind the world, and fog that fades the far end of the
		// circuit into the color of the horizon. Nothing beyond the fog is drawn.
		world.sky = new Sky(diorama.image('sky'));
		world.clearColor = [0.05, 0.06, 0.12];
		world.ambient = { r: 0.9, g: 0.92, b: 1 };
		diorama.renderer.setFog(0x161a30, 380, 1500);
		world.cullDistance = 1600;
		// The boost pads: the warning light tile cycles through its three brightness frames
		world.backgroundAnims = {
			'tiles-industrial': { [TILE.RUNE - 1]: new Animation(null, 0.1, [3, 4, 5, 4]) }
		};
		this.track = buildTrack();
		world.loadLevel(this.track.level);

		// Entities are spawned by their top left corner; `spot()` centers a box on a tile
		const spot = (tx: number, ty: number, w: number, h: number): [number, number] =>
			[(tx + 0.5) * TILESIZE - w / 2, (ty + 0.5) * TILESIZE - h / 2];
		this.kart = world.spawnEntity(Kart, ...spot(START[0], START[1], 18, 18));
		this.gates = GATES.map((g, index) => {
			// The box reaches across the three tiles of the road
			const across = Math.abs(Math.sin(g.angle)) > 0.5;
			const size = across ? { x: 28, y: 3 * TILESIZE } : { x: 3 * TILESIZE, y: 28 };
			return world.spawnEntity(Gate, ...spot(g.x, g.y, size.x, size.y), { index, angle: g.angle, size });
		});
		this.wisps = [0.3, 0.55, 0.8].map((f, i) => world.spawnEntity(TrackWisp, 0, 0, {
			distance: f * this.track.length, side: (i - 1) * 46
		}));

		this.lap = 1;
		this.lapTime = this.raceTime = 0;
		this.bestLap = Infinity;
		this.setNextGate(1);
		Object.assign(this.cam, { yaw: this.kart.angle, roll: 0, z: CAMERA_UP });

		// HUD: ordinary Phaser Game Objects on top of the 3D view (`diorama.view`)
		const style = { fontFamily: 'monospace', fontSize: '18px', color: '#f0f4ff', stroke: '#000', strokeThickness: 4 };
		this.hud = this.add.text(12, 10, '', style);
		this.banner = this.add.text(this.scale.width / 2, this.scale.height / 2 - 90, '', {
			...style, fontSize: '30px', align: 'center'
		}).setOrigin(0.5);
		this.createMinimap();

		this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as Keys;
		this.input.keyboard!.on('keydown-SPACE', () => { if (this.state === 'title') { this.startCountdown(); } });
		this.input.keyboard!.on('keydown-R', () => this.scene.restart({ quick: true }));

		if (data.quick) {
			this.startCountdown();
		}
		else {
			this.state = 'title';
			this.banner.setText(
				'WISP CIRCUIT\n\nW/S or Up/Down: accelerate, brake\nA/D or Left/Right: steer\n' +
				`${LAPS} laps through all gates in ${formatTime(TIME_LIMIT)}\n\nSPACE to start - R to restart`
			);
		}
	}

	/** Starts the countdown that leads into the race. */
	private startCountdown(): void {
		this.state = 'countdown';
		this.countdown = 3;
		this.banner.setText('3');
		this.sfx('jump');
	}

	/**
	 * Draws the static part of the minimap (the road, the pads and the start line) and
	 * creates the Graphics for its moving parts.
	 */
	private createMinimap(): void {
		const s = MAP_SCALE, x = this.scale.width - WIDTH * s - 12, y = 12;
		const g = this.add.graphics().setPosition(x, y);
		g.fillStyle(0x000000, 0.55).fillRect(-4, -4, WIDTH * s + 8, HEIGHT * s + 8);
		this.track.road.forEach((row, ty) => row.forEach((road, tx) => {
			if (!road) { return; }
			const pad = this.track.pads.has(ty * WIDTH + tx);
			const line = tx === GATES[0].x && ty <= 3;
			g.fillStyle(pad ? 0xff8030 : line ? 0xffffff : 0x66708c).fillRect(tx * s, ty * s, s, s);
		}));
		this.blips = this.add.graphics().setPosition(x, y);
	}

	/**
	 * Makes a checkpoint the next one to pass and highlights its arch.
	 *
	 * @param index - Index of the checkpoint in `GATES`.
	 */
	private setNextGate(index: number): void {
		this.nextGate = index;
		this.gates.forEach((gate, i) => gate.highlight(i === index));
	}

	/**
	 * Called by a Gate while the kart drives through it. Only the next checkpoint in
	 * order counts; passing the start/finish line (gate 0) completes a lap.
	 *
	 * @param index - Index of the checkpoint in `GATES`.
	 */
	passGate(index: number): void {
		if (this.state !== 'racing' || index !== this.nextGate) { return; }
		this.setNextGate((index + 1) % GATES.length);
		this.sfx('pickup');
		if (index !== 0) { return; }

		this.bestLap = Math.min(this.bestLap, this.lapTime);
		this.lapTime = 0;
		if (this.lap < LAPS) {
			this.lap++;
			this.showBanner(this.lap === LAPS ? 'FINAL LAP' : `LAP ${this.lap}`, 1200);
			return;
		}
		this.state = 'won';
		this.diorama.world.flash(0xffffff, 0.8, 1);
		this.banner.setText(
			`FINISHED!\n\nTotal ${formatTime(this.raceTime)}\nBest lap ${formatTime(this.bestLap)}\n\nR to race again`
		);
	}

	/**
	 * Shows a text in the middle of the screen for a moment.
	 *
	 * @param text - The text.
	 * @param duration - How long it stays, in milliseconds.
	 */
	private showBanner(text: string, duration: number): void {
		this.banner.setText(text);
		this.time.delayedCall(duration, () => {
			// Do not wipe a newer text, e.g. the result
			if (this.banner.text === text) { this.banner.setText(''); }
		});
	}

	/**
	 * Runs the race clock, the chase camera and the HUD. The plugin has already updated
	 * the world (and with it all entities) when Phaser calls this.
	 *
	 * @override
	 */
	override update(): void {
		const tick = this.diorama.tick;
		if (this.state === 'countdown') {
			const before = Math.ceil(this.countdown);
			this.countdown -= tick;
			if (this.countdown <= 0) {
				this.state = 'racing';
				this.showBanner('GO!', 700);
				this.sfx('pickup');
			}
			else if (Math.ceil(this.countdown) !== before) {
				this.banner.setText(String(Math.ceil(this.countdown)));
				this.sfx('jump');
			}
		}
		else if (this.state === 'racing') {
			this.lapTime += tick;
			this.raceTime += tick;
			if (this.raceTime >= TIME_LIMIT) {
				this.state = 'lost';
				this.sfx('thunder');
				this.banner.setText('OUT OF TIME\n\nR to try again');
			}
		}
		this.updateCamera(tick);
		this.updateHud();
	}

	/**
	 * Places the chase camera behind and above the kart.
	 *
	 * @param tick - Seconds since the last frame.
	 */
	private updateCamera(tick: number): void {
		const kart = this.kart, cam = this.cam, world = this.diorama.world;
		const k = Math.min(1, tick * 5);
		const fast = Math.min(1, Math.abs(kart.speed) / MAX_SPEED);

		// The yaw follows the heading with a little lag, so the kart visibly turns
		// before the view does. On the title screen the camera circles the kart.
		if (this.state === 'title') { cam.yaw += tick * 0.35; }
		else { cam.yaw += (kart.angle - cam.yaw) * k; }
		// Lean into the turn, more so at speed: in a right turn the camera rolls
		// clockwise (negative roll), which tips the horizon the other way
		cam.roll += (-kart.steer * fast * 0.07 - cam.roll) * k;

		// Behind the kart, against the view direction (-sin(yaw), -cos(yaw)); further
		// back at speed. Kept inside the map, where the culled sectors are.
		const back = CAMERA_BACK + fast * 26;
		const cx = kart.pos.x + kart.size.x / 2, cy = kart.pos.y + kart.size.y / 2;
		const x = Phaser.Math.Clamp(cx + Math.sin(cam.yaw) * back, 20, WIDTH * TILESIZE - 20);
		const y = Phaser.Math.Clamp(cy + Math.cos(cam.yaw) * back, 20, HEIGHT * TILESIZE - 20);
		// Above the kart - and above whatever the camera is over, e.g. the outer wall
		// in a corner, so it never ends up inside of raised floor
		const z = Math.max(kart.pos.z + CAMERA_UP, world.getFloorHeight(x, y) + 18);
		cam.z += (z - cam.z) * k;

		// Camera height 0 is the middle of a regular wall; the base floor is at -tilesize / 2.
		// Look down at a point on the track ahead of the kart.
		const camera = this.diorama.camera;
		camera.setPosition(x, y, cam.z - TILESIZE / 2);
		camera.setRotation(-Math.atan2(cam.z - kart.pos.z - 14, back + 70), cam.roll, cam.yaw);
	}

	/** Updates the status text and the moving parts of the minimap. */
	private updateHud(): void {
		const kart = this.kart, s = MAP_SCALE / TILESIZE;
		const best = this.bestLap === Infinity ? '-:--.--' : formatTime(this.bestLap);
		this.hud.setText(
			`LAP ${this.lap}/${LAPS}   SPEED ${String(Math.round(Math.abs(kart.speed))).padStart(3, ' ')}\n` +
			`TIME ${formatTime(this.lapTime)}\nBEST ${best}\n` +
			`LEFT ${formatTime(Math.max(TIME_LIMIT - this.raceTime, 0))}${kart.boost > 0 ? '\nBOOST!' : ''}`
		);

		const g = this.blips.clear();
		const next = GATES[this.nextGate];
		g.fillStyle(0x60ff90).fillRect((next.x - 1) * MAP_SCALE, (next.y - 1) * MAP_SCALE, 3 * MAP_SCALE, 3 * MAP_SCALE);
		g.fillStyle(0xd070ff);
		for (const wisp of this.wisps) { g.fillCircle((wisp.pos.x + 10) * s, (wisp.pos.y + 10) * s, 2.5); }
		g.fillStyle(0xffffff).fillCircle((kart.pos.x + 9) * s, (kart.pos.y + 9) * s, 3);
	}
}
