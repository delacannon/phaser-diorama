import {
	AnimationSheet, type Color, type DioramaImage, Entity, type EntitySettings, Quad, type Renderer
} from 'phaser-diorama';
import { type Cell } from './assets';
import { type Mount, T } from './museum';

/** A vector in GL space: [map x, up, map y]. */
export type Vec3 = [number, number, number];

/** The yaw of a quad that faces each compass direction (an unrotated quad faces south). */
const FACE_YAW = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 } as const;

/**
 * The axes of a mounted quad in GL space, computed the way `Quad` rotates its corners
 * (around y, then around x).
 *
 * @param mount - The mount.
 *
 * @returns Unit vectors: `right` and `up` span the quad, `normal` points out of its front.
 */
export function mountAxes(mount: Mount): { right: Vec3; up: Vec3; normal: Vec3 } {
	const yaw = FACE_YAW[mount.face], tilt = -(mount.tilt ?? 0);
	const s = Math.sin(tilt), c = Math.cos(tilt);
	const ax = Math.cos(yaw), az = -Math.sin(yaw);
	// Rotating around x turns y into (y c - z s) and z into (y s + z c)
	const right: Vec3 = [ax, -az * s, az * c];
	const up: Vec3 = [0, c, s];
	const normal: Vec3 = [
		right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]
	];
	return { right, up, normal };
}

/** One quad of a `Panel`. */
export interface PanelPart {
	/** Texture key. */
	key: string;
	/** Optional. The part of the texture to show: [cell, texture width, texture height]. */
	cell?: readonly [Cell, number, number];
	/** Width, in world units. */
	w: number;
	/** Height, in world units. */
	h: number;
	/** Optional. Offset of the centre along the panel's right axis. Default 0. */
	dx?: number;
	/** Optional. Offset of the centre along the panel's up axis. Default 0. */
	dy?: number;
	/** Distance in front of the wall, in world units; larger values are drawn on top. */
	out: number;
	/** How much the part shines by itself, 0 (only lit by the room) to 1 (always bright). */
	glow: number;
	/** Optional. Tint of the part. Default white. */
	tint?: Color;
	/** Optional. True for the part that lights up when the panel is highlighted. */
	frame?: boolean;
}

/** A rectangle in the world that the pointer can pick. */
export interface Pickable {
	/** Index of the tour stop it belongs to. */
	stop: number;
	/** The page it opens. */
	href: string;
	/** Centre, in GL space. */
	centre: Vec3;
	/** Unit vector along its width. */
	right: Vec3;
	/** Unit vector along its height. */
	up: Vec3;
	/** Unit vector out of its front. */
	normal: Vec3;
	/** Half of its width, in world units. */
	hw: number;
	/** Half of its height, in world units. */
	hh: number;
	/** The panel that shows it. */
	panel: Panel;
}

/** The (never drawn) sprite sheet that makes the plugin create a `tile` for a Panel. */
const frameSheet = new AnimationSheet('home-frame', 128, 80);

/**
 * @classdesc
 * Something flat on a wall: a framed screenshot with its title plaque, the big sign, a
 * text plaque or a link tablet. It is an entity that is not a billboard: its `draw()`
 * queues its own Quads, like the crates of the puzzle example. Being an entity it sits
 * in a sector of the level, so the plugin culls it together with its room.
 *
 * The scene passes `mount` and `parts` as settings.
 */
export class Panel extends Entity {
	override gravityFactor = 0;
	override rotateToView = false;
	// Only here so that init() creates `tile`: entities without one are not drawn
	override animSheet = frameSheet;
	/** Where the panel hangs. A setting. */
	mount!: Mount;
	/** The quads to build. A setting. */
	parts: PanelPart[] = [];
	/** 0..1: how strongly the frame part lights up (hovered, selected or focused). */
	highlight = 0;
	/** The built quads, in the order of `parts`. */
	private quads: Quad[] = [];
	/** The color of the light map at the panel. */
	private readonly lit = { r: 1, g: 1, b: 1 };

	/**
	 * Builds the quads.
	 *
	 * @param x - Map x of the mount, in pixels.
	 * @param y - Map y of the mount, in pixels.
	 * @param settings - `mount` and `parts`.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		const { right, up, normal } = mountAxes(this.mount);
		// The entity itself stands a little in front of the wall, inside the room, so
		// that it belongs to the room's sector and gets the room's light
		this.pos.x = x + normal[0] * 12 - this.size.x / 2;
		this.pos.y = y + normal[2] * 12 - this.size.y / 2;
		this.addAnim('idle', 1, [0]);

		const yaw = FACE_YAW[this.mount.face], tilt = -(this.mount.tilt ?? 0);
		this.quads = this.parts.map(part => {
			const quad = new Quad(part.w, part.h, this.world.system.image(part.key));
			const dx = part.dx ?? 0, dy = part.dy ?? 0;
			quad.setPosition(
				x + right[0] * dx + up[0] * dy + normal[0] * part.out,
				this.mount.z - T / 2 + right[1] * dx + up[1] * dy + normal[1] * part.out,
				y + right[2] * dx + up[2] * dy + normal[2] * part.out
			);
			quad.setRotation(tilt, yaw, 0);
			// A quad in the world shows its texture upside down unless v is flipped
			if (part.cell) {
				const [[cx, cy, cw, ch], tw, th] = part.cell;
				quad.setUV(cx / tw, (cy + ch) / th, (cx + cw) / tw, cy / th);
			}
			else { quad.setUV(0, 1, 1, 0); }
			return quad;
		});
		this.updateQuad();
		this.tint();
	}

	/**
	 * Replaces the texture of a part, e.g. when the screenshot has loaded.
	 *
	 * @param index - Index of the part in `parts`.
	 * @param image - The new texture.
	 */
	setImage(index: number, image: DioramaImage): void {
		this.quads[index].texture = image;
	}

	/**
	 * The pickable rectangle of one part.
	 *
	 * @param index - Index of the part in `parts`.
	 * @param stop - Index of the tour stop.
	 * @param href - The page it opens.
	 *
	 * @returns The rectangle in GL space.
	 */
	pickable(index: number, stop: number, href: string): Pickable {
		const part = this.parts[index], p = this.quads[index].position;
		return { stop, href, centre: [p[0], p[1], p[2]], ...mountAxes(this.mount), hw: part.w / 2, hh: part.h / 2, panel: this };
	}

	/**
	 * Nothing moves; only the highlight is animated by the scene.
	 *
	 * @override
	 */
	override update(): void {
		this.tint();
	}

	/**
	 * Remembers the light of the room instead of tinting the unused sprite.
	 *
	 * @param color - The color of the light map at the panel.
	 * @override
	 */
	override setLight(color: Color): void {
		this.lit.r = color.r; this.lit.g = color.g; this.lit.b = color.b;
		this.tint();
	}

	/** Colors every quad: room light mixed with its own glow, times its tint. */
	private tint(): void {
		const lit = this.lit, h = this.highlight;
		this.quads.forEach((quad, i) => {
			const part = this.parts[i], t = part.tint;
			const glow = part.frame ? Math.max(part.glow, h) : Math.min(1, part.glow + h * 0.25);
			// The frame turns from its dark tint to bright cyan-white when highlighted
			const tr = part.frame ? (t?.r ?? 1) * (1 - h) + 0.55 * h : t?.r ?? 1;
			const tg = part.frame ? (t?.g ?? 1) * (1 - h) + 1 * h : t?.g ?? 1;
			const tb = part.frame ? (t?.b ?? 1) * (1 - h) + 1 * h : t?.b ?? 1;
			quad.setColor({
				r: (lit.r + (1 - lit.r) * glow) * tr, g: (lit.g + (1 - lit.g) * glow) * tg, b: (lit.b + (1 - lit.b) * glow) * tb
			});
		});
	}

	/**
	 * Queues the quads, back to front.
	 *
	 * @param renderer - The renderer to draw with.
	 * @override
	 */
	override draw(renderer: Renderer): void {
		for (const quad of this.quads) { renderer.pushQuad(quad); }
	}
}

/**
 * @classdesc
 * The visitor: an invisible entity that carries the camera. On the guided tour the scene
 * moves it along a route (`free` is false); when the visitor walks, the plugin's entity
 * physics move it: collision with walls and diagonal walls, climbing stairs and ramps
 * (`stepHeight`), gravity.
 */
export class Walker extends Entity {
	override size = { x: 20, y: 20 };
	override height = 44;
	override stepHeight = 20;
	/** True while the plugin's physics move the entity (walking with the keys). */
	free = false;

	/** Map position of the centre of the box. */
	get centre(): { x: number; y: number } {
		return { x: this.pos.x + this.size.x / 2, y: this.pos.y + this.size.y / 2 };
	}

	/**
	 * Puts the centre of the box on a map position, standing on the floor there.
	 *
	 * @param x - Map x, in pixels.
	 * @param y - Map y, in pixels.
	 */
	place(x: number, y: number): void {
		this.pos.x = x - this.size.x / 2;
		this.pos.y = y - this.size.y / 2;
		this.pos.z = this.world.getFloorHeight(x, y);
		this.vel.x = this.vel.y = this.vel.z = 0;
		this.standing = true;
	}

	/**
	 * Runs the physics only while walking freely.
	 *
	 * @override
	 */
	override update(): void {
		if (this.free) { super.update(); }
	}
}

/** The sprite sheet of the flames: 2 frames of 32 pixels. */
const flameSheet = new AnimationSheet('home-flame', 32, 32);
/** The sprite sheet of the wisp of the shared demo assets: 6 frames of 32 pixels. */
const wispSheet = new AnimationSheet('wisp', 32, 32);

/**
 * @classdesc
 * A small flame (a billboard sprite) that carries a dynamic point light: the candles on
 * the card table and the lantern of the dark bay. The scene flickers `light.radius`.
 */
export class Flame extends Entity {
	override gravityFactor = 0;
	override size = { x: 8, y: 8 };
	override scale = 0.5;
	override animSheet = flameSheet;
	// The sprite is its own light source: do not darken it with the light map
	override dynamicLight = false;
	/** Radius of the light without flicker, in world units. */
	baseRadius = 0;

	/**
	 * Starts the flicker animation.
	 *
	 * @param x - Map x, in pixels.
	 * @param y - Map y, in pixels.
	 * @param settings - `light` and optionally `scale`; `z` is the height of the flame.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.pos.z = Number(settings?.z ?? 0);
		this.baseRadius = this.light?.radius ?? 0;
		this.addAnim('burn', 0.16, [0, 1]);
		this.updateQuad();
	}

	/**
	 * Only animates; a flame does not move.
	 *
	 * @override
	 */
	override update(): void {
		this.currentAnim?.update();
		this.updateQuad();
	}
}

/**
 * @classdesc
 * The guide: the wisp of the example games. It flies ahead of the camera to the next
 * exhibit and waits beside it. The scene sets `goal`; the wisp eases towards it.
 */
export class Wisp extends Entity {
	override gravityFactor = 0;
	override size = { x: 8, y: 8 };
	override scale = 0.45;
	override animSheet = wispSheet;
	override dynamicLight = false;
	/** Where the wisp wants to be: map position and height. */
	goal = { x: 0, y: 0, z: 40 };
	/** Seconds lived, for the bobbing. */
	private age = 0;

	/**
	 * Starts the animation.
	 *
	 * @param x - Map x, in pixels.
	 * @param y - Map y, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.goal.x = x; this.goal.y = y;
		this.addAnim('float', 0.09, [0, 1, 2, 3, 4, 5]);
	}

	/**
	 * Eases towards the goal and bobs.
	 *
	 * @override
	 */
	override update(): void {
		const tick = this.world.system.tick, k = Math.min(1, tick * 2.2);
		this.age += tick;
		this.pos.x += (this.goal.x - 4 - this.pos.x) * k;
		this.pos.y += (this.goal.y - 4 - this.pos.y) * k;
		this.pos.z += (this.goal.z + Math.sin(this.age * 2.4) * 4 - this.pos.z) * k;
		this.currentAnim?.update();
		this.updateQuad();
	}
}
