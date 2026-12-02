import * as Phaser from 'phaser';
import { limit, type DioramaPlugin } from 'phaser-diorama';

/** The Phaser Key objects that are polled every frame (held keys), by key name. */
type Keys = Record<
	'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SPACE' | 'CTRL' | 'ENTER', Phaser.Input.Keyboard.Key
>;

/**
 * Turn speed with the arrow keys and the right gamepad stick: 120 degrees per second,
 * here in radians per second.
 */
const TURN_SPEED = (120 * Math.PI) / 180;

/**
 * @classdesc
 * Merges keyboard, mouse, gamepad and touch into one set of game inputs.
 *
 * `poll()` is called once per frame (by the Player entity) and stores the result in the
 * public properties, so the game logic does not care where the input came from. All of
 * it is regular Phaser input; from the plugin it uses the pointer lock helpers
 * (`diorama.hasMouseLock`, `diorama.mouseDelta`) for mouse look and `diorama.tick` to
 * make turning frame rate independent.
 */
export class Controls {
	/**
	 * Sidestep movement, -1..1 (+1 = left). Analog with the gamepad and touch.
	 *
	 * @default 0
	 */
	moveX = 0;
	/**
	 * Forward (+1) or backward (-1) movement, -1..1. Analog with the gamepad and touch.
	 *
	 * @default 0
	 */
	moveY = 0;
	/** Turn for this frame, in radians (positive = left). */
	turn = 0;
	/** Look up/down for this frame, in radians (positive = up). */
	pitch = 0;
	/**
	 * True while a fire button is held: Ctrl, Enter, the left mouse button (with pointer
	 * lock), gamepad X or right trigger, or a touch on the right half of the screen.
	 *
	 * @default false
	 */
	shoot = false;
	/**
	 * True while a jump button is held: Space or gamepad A.
	 *
	 * @default false
	 */
	jump = false;
	/** Weapon slot chosen with the number keys this frame, or -1. */
	weaponSlot = -1;
	/** +1 / -1 to cycle through the weapons (Q/E, mouse wheel, gamepad bumpers). */
	weaponCycle = 0;

	/** The keys that are polled for movement, turning, shooting and jumping. */
	private readonly keys: Keys;
	/**
	 * The x position at the last poll of every touch pointer that is turning the view, by
	 * pointer id. The view turns by the difference to the current position.
	 */
	private lastTouchX = new Map<number, number>();
	// Key presses are collected from events: polling with JustDown() would
	// miss taps that are shorter than one frame.
	/**
	 * Weapon slot (0-based) of the number key pressed since the last poll, or -1. Handed
	 * over to `weaponSlot` by `poll()`.
	 *
	 * @default -1
	 */
	private pendingSlot = -1;
	/**
	 * Weapon cycle direction (+1 / -1) requested by Q/E or the mouse wheel since the last
	 * poll, or 0. Handed over to `weaponCycle` by `poll()`.
	 *
	 * @default 0
	 */
	private pendingCycle = 0;
	/**
	 * True while a gamepad bumper is held, so that holding it cycles only one weapon.
	 *
	 * @default false
	 */
	private padCycleHeld = false;

	/**
	 * @param scene - The scene whose keyboard, pointer and gamepad input is read.
	 * @param diorama - The Diorama plugin of the scene, for `tick`, `hasMouseLock` and
	 * `mouseDelta`.
	 */
	constructor(private readonly scene: Phaser.Scene, private readonly diorama: DioramaPlugin) {
		this.keys = scene.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,CTRL,ENTER') as Keys;
		// Multi-touch needs more than Phaser's single default touch pointer: one finger
		// moves while another one turns and shoots
		scene.input.addPointer(2);

		const keyboard = scene.input.keyboard!;
		// Number keys 1-5 select the weapon slots 0-4
		['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE'].forEach((name, slot) => {
			keyboard.on(`keydown-${name}`, () => { this.pendingSlot = slot; });
		});
		keyboard.on('keydown-E', () => { this.pendingCycle = 1; });
		keyboard.on('keydown-Q', () => { this.pendingCycle = -1; });
		// Wheel down (positive deltaY) = next weapon, wheel up = previous one
		scene.input.on(Phaser.Input.Events.POINTER_WHEEL, (_p: unknown, _o: unknown, _dx: number, dy: number) => {
			this.pendingCycle = Math.sign(dy);
		});
	}

	/**
	 * Reads all input devices and updates the public properties. Call it once per frame,
	 * before using them; `Player.update()` does so while the game is being played. The
	 * devices are read in the order keyboard, mouse, gamepad, touch: analog movement of a
	 * later device replaces the keyboard's, turning adds up.
	 */
	poll(): void {
		const k = this.keys, tick = this.diorama.tick;
		let dx = 0, dy = 0, turn = 0, pitch = 0;
		let shoot = k.CTRL.isDown || k.ENTER.isDown, jump = k.SPACE.isDown;

		// Weapons: number keys pick one directly, Q/E and the wheel cycle
		this.weaponSlot = this.pendingSlot;
		this.weaponCycle = this.pendingCycle;
		this.pendingSlot = -1;
		this.pendingCycle = 0;

		// W/S or up/down move, A/D sidestep, left/right turn. `tick` is the plugin's
		// frame time in seconds, so the turn speed does not depend on the frame rate.
		if (k.W.isDown || k.UP.isDown) { dy = 1; }
		else if (k.S.isDown || k.DOWN.isDown) { dy = -1; }
		if (k.A.isDown) { dx = 1; }
		else if (k.D.isDown) { dx = -1; }
		if (k.LEFT.isDown) { turn += TURN_SPEED * tick; }
		else if (k.RIGHT.isDown) { turn -= TURN_SPEED * tick; }

		// Mouse look while the pointer is locked. `mouseDelta` is the mouse movement since
		// the last frame in pixels (x to the right, y down): 400 pixels turn by 1 radian.
		// It is an amount per frame already, so it is not scaled by `tick`.
		if (this.diorama.hasMouseLock) {
			turn -= this.diorama.mouseDelta.x / 400;
			pitch -= this.diorama.mouseDelta.y / 400;
			shoot ||= this.scene.input.activePointer.leftButtonDown();
		}

		// Gamepad: left stick moves, right stick looks, A jumps, X or right trigger shoots
		const pad = this.scene.input.gamepad?.getPad(0);
		if (pad) {
			// Ignore small stick values, sticks rarely rest at exactly 0
			const dead = 0.2;
			if (Math.abs(pad.leftStick.x) > dead) { dx = -pad.leftStick.x; }
			if (Math.abs(pad.leftStick.y) > dead) { dy = -pad.leftStick.y; }
			if (Math.abs(pad.rightStick.x) > dead) { turn -= pad.rightStick.x * TURN_SPEED * tick; }
			if (Math.abs(pad.rightStick.y) > dead) { pitch -= pad.rightStick.y * TURN_SPEED * 0.6 * tick; }
			shoot ||= pad.R2 > 0.3 || pad.X;
			jump ||= pad.A;
			// The bumpers cycle the weapons: R1 = next, L1 = previous. Only the frame in
			// which a bumper goes down counts.
			const cycle = (pad.R1 > 0.5 ? 1 : 0) - (pad.L1 > 0.5 ? 1 : 0);
			if (cycle && !this.padCycleHeld) { this.weaponCycle = cycle; }
			this.padCycleHeld = cycle !== 0;
		}

		// Touch: drag on the left half to move, drag on the right half to turn and shoot
		const half = this.scene.scale.width / 2;
		for (const p of this.scene.input.manager.pointers) {
			if (!p.wasTouch || !p.isDown) {
				this.lastTouchX.delete(p.id);
				continue;
			}
			if (p.downX < half) {
				// A virtual stick: the offset from where the finger went down, with full
				// speed at 60 pixels. Dragging up is forward, dragging left a left sidestep.
				dx = -limit((p.x - p.downX) / 60, -1, 1);
				dy = -limit((p.y - p.downY) / 60, -1, 1);
			}
			else {
				// Turn by the distance the finger moved since the last poll: 100 pixels
				// are 1 radian
				turn -= (p.x - (this.lastTouchX.get(p.id) ?? p.x)) / 100;
				this.lastTouchX.set(p.id, p.x);
				shoot = true;
			}
		}

		this.moveX = dx;
		this.moveY = dy;
		this.turn = turn;
		this.pitch = pitch;
		this.jump = jump;
		this.shoot = shoot;
	}
}
