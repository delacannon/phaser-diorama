import * as Phaser from 'phaser';
import { type DioramaPlugin, Entity, type LevelData, type PointLight } from 'phaser-diorama';
import type { EnvDef, LightDef, SpawnDef } from './model';
import { TILE_PX } from './tiles';

/** Gravity of the walk mode, in the units of `world.gravity`. */
const GRAVITY = 11.4;
/** Upward speed of a jump, in units per 1/60 s. */
const JUMP = 4.2;
/** Eye height of the walker above its feet, in world units. */
const EYE = 44;

/** The start point of the level: an invisible marker, kept for export. */
class PlayerStart extends Entity {
	override size = { x: 1, y: 1 };
	override gravityFactor = 0;
}

/**
 * The player of the walk mode: a 20 x 20 box, 52 units tall, that climbs steps of 12
 * units and moves between storeys over stairs, ramps and holes like any entity.
 */
class Walker extends Entity {
	override size = { x: 20, y: 20 };
	override height = 52;
	override stepHeight = 12;
	/** View direction on the map, radians. */
	angle = 0;
	/** Look up (+) / down (-), radians. */
	pitch = 0;
	/** Input of this frame, set by the scene. */
	input = { fwd: 0, side: 0, jump: false, run: false };

	override update(): void {
		const speed = this.input.run ? 260 : 150;
		const c = Math.cos(this.angle), s = Math.sin(this.angle);
		const f = this.input.fwd, r = this.input.side;
		const len = Math.hypot(f, r) || 1;
		this.vel.x = ((c * f - s * r) / len) * speed * Math.min(1, Math.hypot(f, r));
		this.vel.y = ((s * f + c * r) / len) * speed * Math.min(1, Math.hypot(f, r));
		if (this.input.jump && this.standing) { this.vel.z = JUMP; }
		super.update();
	}
}

/** True while a text field has the keyboard focus (checkboxes and buttons do not count). */
export function isTyping(): boolean {
	const el = document.activeElement;
	if (!el) { return false; }
	if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') { return true; }
	return el.tagName === 'INPUT' && ['text', 'number', 'search', 'email', 'url', ''].includes((el as HTMLInputElement).type);
}

/** What the editor UI hears from the preview. */
export interface PreviewEvents {
	/** The 3D cursor moved over a cell (null when it left the level). */
	hover?: (cell: { x: number; y: number } | null) => void;
	/** A click with the paint modifier (Ctrl / Cmd) on a cell. */
	paint?: (cell: { x: number; y: number }, button: number) => void;
	/** The walk mode started or ended. */
	walk?: (on: boolean) => void;
}

/**
 * @classdesc
 * The right half of the editor: the level in 3D. Two camera modes:
 *
 * - **Orbit**: drag to turn, right drag (or Shift drag) to pan, wheel to zoom, WASD / arrows
 *   to move the focus, Q / E to move it down / up a storey. Ctrl + click paints with the
 *   current tool on the cell under the mouse, at the height of the edited storey.
 * - **Walk**: a first person walker with gravity, mouse look (pointer lock), WASD,
 *   Shift to run, Space to jump. Esc leaves it.
 */
export class PreviewScene extends Phaser.Scene {
	declare diorama: DioramaPlugin;

	/** Callbacks into the editor UI. */
	events_: PreviewEvents = {};
	/** Focus point of the orbit camera: map x, y and height. */
	private target = { x: 12 * TILE_PX, y: 10 * TILE_PX, z: 0 };
	/** Orbit yaw (map angle the camera looks along), elevation and distance. */
	private orbit = { yaw: -Math.PI / 2 - 0.6, elev: 0.75, dist: 1100 };
	/** Height of the edited storey's base, for the 3D cursor and Ctrl + click. */
	editHeight = 0;
	/** The cell under the mouse, or null. */
	private hoverCell: { x: number; y: number } | null = null;
	/** Light that marks the hovered cell. */
	private cursorLight: PointLight = { x: 0, y: 0, z: 0, radius: 0, r: 1.4, g: 1.4, b: 1.6 };
	/** Lights of the level (without the cursor). */
	private levelLights: PointLight[] = [];
	private walker: Walker | null = null;
	private spawn: SpawnDef & { z: number } = { x: 0, y: 0, z: 0, storey: 0, angle: 0 };
	/** Keys held down, by `KeyboardEvent.code`. */
	private keys = new Set<string>();
	private drag: { x: number; y: number; pan: boolean } | null = null;
	private ready = false;
	/** A level that arrived before `create()`. */
	private pending: (() => void) | null = null;

	constructor() {
		super('preview');
	}

	create(): void {
		const d = this.diorama.setup({ fov: 70 });
		d.world.registerEntities({ PlayerStart, Walker });
		d.world.gravity = GRAVITY;
		d.world.cullDistance = Infinity;
		this.input.mouse?.disableContextMenu();
		this.bindInput();
		this.ready = true;
		this.pending?.();
		this.pending = null;
	}

	/**
	 * Loads a baked level. The camera stays where it is; a running walk keeps its
	 * position.
	 */
	applyLevel(level: LevelData, lights: LightDef[], spawn: SpawnDef & { z: number }, env: EnvDef): void {
		if (!this.ready) { this.pending = () => this.applyLevel(level, lights, spawn, env); return; }
		const d = this.diorama, world = d.world;
		const keep = this.walker ? { ...this.walker.pos, angle: this.walker.angle, pitch: this.walker.pitch } : null;
		world.loadLevel(level);
		this.spawn = spawn;
		this.levelLights = lights.map(l => ({
			x: l.x, y: l.y, z: l.z, radius: l.radius,
			r: ((l.color >> 16) & 255) / 160, g: ((l.color >> 8) & 255) / 160, b: (l.color & 255) / 160
		}));
		this.applyEnv(env);
		this.walker = null;
		if (keep) {
			this.startWalk(keep.x, keep.y, keep.z, keep.angle);
			this.walker!.pitch = keep.pitch;
		}
	}

	/** Fog, ambient light and the background color. */
	applyEnv(env: EnvDef): void {
		if (!this.ready) { return; }
		const d = this.diorama;
		d.renderer.setFog(env.fog, env.fogNear, env.fogFar);
		d.world.ambient = { r: env.ambient, g: env.ambient, b: env.ambient };
		const c = env.clear;
		d.world.clearColor = [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
	}

	/** Moves the orbit focus to a map position at a height. */
	focus(x: number, y: number, z: number): void {
		this.target.x = x; this.target.y = y; this.target.z = z;
	}

	/** Starts the walk mode at the spawn point, or ends it. */
	toggleWalk(): void {
		if (this.walker) { this.stopWalk(); return; }
		const s = this.spawn;
		this.startWalk(s.x - 10, s.y - 10, s.z, s.angle);
		this.diorama.requestMouseLock();
	}

	get walking(): boolean { return !!this.walker; }

	private startWalk(x: number, y: number, z: number, angle: number): void {
		const w = this.diorama.world.spawnEntity(Walker, x, y) as Walker;
		w.pos.z = z;
		w.angle = angle;
		this.walker = w;
		this.events_.walk?.(true);
	}

	private stopWalk(): void {
		if (!this.walker) { return; }
		// Leave the orbit camera looking at where the walk ended
		this.target = { x: this.walker.pos.x + 10, y: this.walker.pos.y + 10, z: this.walker.pos.z };
		this.orbit.yaw = this.walker.angle;
		this.orbit.dist = 420;
		this.walker.kill();
		this.walker = null;
		if (document.pointerLockElement) { document.exitPointerLock(); }
		this.events_.walk?.(false);
	}

	private typing(): boolean {
		return isTyping();
	}

	private bindInput(): void {
		const canvas = this.game.canvas;
		window.addEventListener('keydown', e => {
			if (this.typing()) { return; }
			if (e.code === 'Escape' && this.walker) { this.stopWalk(); return; }
			const over = canvas.matches(':hover') || !!this.walker;
			if (over && /^(Key[WASDQE]|Arrow|Space|Shift)/.test(e.code)) {
				this.keys.add(e.code);
				if (e.code === 'Space' || e.code.startsWith('Arrow')) { e.preventDefault(); }
			}
		});
		window.addEventListener('keyup', e => this.keys.delete(e.code));
		window.addEventListener('blur', () => this.keys.clear());

		canvas.addEventListener('pointerdown', e => {
			(document.activeElement as HTMLElement | null)?.blur?.();
			if (this.walker) {
				if (!document.pointerLockElement) { this.diorama.requestMouseLock(); }
				return;
			}
			if ((e.ctrlKey || e.metaKey) && this.hoverCell) {
				this.events_.paint?.(this.hoverCell, e.button);
				return;
			}
			this.drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey };
			canvas.setPointerCapture(e.pointerId);
		});
		canvas.addEventListener('pointermove', e => {
			if (this.walker) {
				// Browsers sometimes report a huge jump right after the lock: ignore it
				if (document.pointerLockElement && Math.abs(e.movementX) < 300 && Math.abs(e.movementY) < 300) {
					this.walker.angle += e.movementX * 0.0025;
					this.walker.pitch = Phaser.Math.Clamp(this.walker.pitch - e.movementY * 0.0025, -1.3, 1.3);
				}
				return;
			}
			this.updateHover(e);
			if ((e.ctrlKey || e.metaKey) && (e.buttons & 1) && this.hoverCell) {
				this.events_.paint?.(this.hoverCell, 0);
				return;
			}
			const drag = this.drag;
			if (!drag) { return; }
			const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
			drag.x = e.clientX; drag.y = e.clientY;
			if (drag.pan) {
				const k = this.orbit.dist / 700;
				const c = Math.cos(this.orbit.yaw), s = Math.sin(this.orbit.yaw);
				// Right is (-sin, cos) on the map, forward is (cos, sin)
				this.target.x -= (-s * dx + c * dy) * k;
				this.target.y -= (c * dx + s * dy) * k;
			}
			else {
				this.orbit.yaw += dx * 0.006;
				this.orbit.elev = Phaser.Math.Clamp(this.orbit.elev + dy * 0.005, -0.2, 1.52);
			}
		});
		const end = (): void => { this.drag = null; };
		canvas.addEventListener('pointerup', end);
		canvas.addEventListener('pointercancel', end);
		canvas.addEventListener('pointerleave', () => { this.hoverCell = null; this.events_.hover?.(null); });
		canvas.addEventListener('wheel', e => {
			e.preventDefault();
			this.orbit.dist = Phaser.Math.Clamp(this.orbit.dist * Math.exp(e.deltaY * 0.0012), 80, 6000);
		}, { passive: false });
		document.addEventListener('pointerlockchange', () => {
			// Leaving the pointer lock with Esc ends the walk
			if (!document.pointerLockElement && this.walker) { this.stopWalk(); }
		});
	}

	/** Finds the cell under the mouse on the plane of the edited storey. */
	private updateHover(e: PointerEvent): void {
		const d = this.diorama;
		const rect = this.game.canvas.getBoundingClientRect();
		const vx = ((e.clientX - rect.left) / rect.width) * d.width;
		const vy = ((e.clientY - rect.top) / rect.height) * d.height;
		const p = d.screenToWorld(vx, vy, this.editHeight);
		const cell = p ? { x: Math.floor(p.x / TILE_PX), y: Math.floor(p.y / TILE_PX) } : null;
		if (cell?.x !== this.hoverCell?.x || cell?.y !== this.hoverCell?.y) {
			this.hoverCell = cell;
			this.events_.hover?.(cell);
		}
	}

	/** Shows the 3D cursor (a light) over a cell, or hides it with null. */
	setCursor(cell: { x: number; y: number } | null): void {
		const l = this.cursorLight;
		if (!cell) { l.radius = 0; return; }
		l.x = (cell.x + 0.5) * TILE_PX; l.y = (cell.y + 0.5) * TILE_PX; l.z = this.editHeight + 40; l.radius = 110;
	}

	override update(): void {
		if (!this.ready) { return; }
		const d = this.diorama, cam = d.camera, k = this.keys, tick = d.tick;
		d.world.lights = this.cursorLight.radius > 0 && !this.walker
			? [this.cursorLight, ...this.levelLights]
			: this.levelLights;

		const axis = (pos: string[], neg: string[]): number =>
			(pos.some(c => k.has(c)) ? 1 : 0) - (neg.some(c => k.has(c)) ? 1 : 0);
		const fwd = axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
		const side = axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);

		const w = this.walker;
		if (w) {
			if (!d.world.entities.includes(w)) { this.walker = null; this.events_.walk?.(false); return; }
			w.input.fwd = fwd; w.input.side = side;
			w.input.jump = k.has('Space'); w.input.run = k.has('ShiftLeft') || k.has('ShiftRight');
			cam.setPosition(w.pos.x + w.size.x / 2, w.pos.y + w.size.y / 2, w.pos.z + EYE - TILE_PX / 2);
			cam.setRotation(w.pitch, 0, -w.angle - Math.PI / 2);
			return;
		}

		// Orbit camera: WASD moves the focus along the view, Q / E down and up
		const o = this.orbit, t = this.target;
		const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
		const speed = (o.dist * 0.9 + 200) * tick;
		t.x += (c * fwd - s * side) * speed;
		t.y += (s * fwd + c * side) * speed;
		t.z += axis(['KeyE'], ['KeyQ']) * 300 * tick;
		const horiz = Math.cos(o.elev) * o.dist;
		const x = t.x - c * horiz, y = t.y - s * horiz, z = t.z + Math.sin(o.elev) * o.dist;
		cam.setPosition(x, y, z - TILE_PX / 2);
		cam.setRotation(-o.elev, 0, -o.yaw - Math.PI / 2);
	}
}
