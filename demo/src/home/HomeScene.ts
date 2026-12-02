import * as Phaser from 'phaser';
import { Animation, type PointLight, Sky } from 'phaser-diorama';
import { DEMOS } from '../demos';
import { setupDiorama } from '../game';
import { DioramaScene } from '../scenes/DioramaScene';
import { ATLAS, COPY, createHomeTextures, createPlaceholder, drawHomeTexts, HT, labelCell, TEXT_CELLS } from './assets';
import { Flame, mountAxes, Panel, type PanelPart, type Pickable, type Vec3, Walker, Wisp } from './exhibits';
import {
	buildMuseum, CREDITS, diagonalSolid, findRoute, GATE, INTRO, type Mount, type Museum, PICTURE, PILLARS,
	type Route, routePoint, SIGN, STOPS, T
} from './museum';
import { bridge, recallStop, rememberStop, type SceneApi } from './ui';

/** Height of the camera above the feet of the visitor, minus half a tile (see `updateCamera`). */
const EYE = 14;
/** Speed of the guided tour, in map pixels per second. */
const TOUR_SPEED = 115;
/** Seconds the tour rests in front of each exhibit. */
const TOUR_PAUSE = 5.5;
/** Seconds without input after which the tour takes over again. */
const IDLE_RESUME = 15;
/** Walking speed with the keys, in map pixels per second. */
const WALK_SPEED = 200;

/** Where the camera stands and looks to show a stop. */
interface Pose {
	/** Map x, in pixels. */
	x: number;
	/** Map y, in pixels. */
	y: number;
	/** View angle on the map, in radians (0 = north, positive = to the left). */
	yaw: number;
	/** Radians the camera looks up. */
	pitch: number;
}

/** A camera move along a route. */
interface Flight {
	/** The route on the map. */
	route: Route;
	/** Distance travelled, in pixels. */
	s: number;
	/** Top speed, in pixels per second. */
	speed: number;
	/** The view to end with, or null to keep looking where the visitor looks (tap-to-walk). */
	pose: Pose | null;
	/** True if the route leads through the gate, which then opens early. */
	gate: boolean;
}

/** A dynamic light the scene may hand to the plugin, with its flicker. */
interface Glow extends PointLight {
	/** Radius without flicker, in world units. */
	base: number;
	/** Strength of the flicker, 0 for a steady light. */
	flicker: number;
}

/**
 * The shortest way to turn from one angle to another.
 *
 * @param from - Start angle, in radians.
 * @param to - Target angle, in radians.
 *
 * @returns The signed difference, in the range -PI..PI.
 */
function turn(from: number, to: number): number {
	return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/**
 * @classdesc
 * The start page of the demo site: a small museum you stand in, built with the plugin
 * the site is about. Every example game is an exhibit: its screenshot hangs in a room
 * that shows one of the plugin's features, and picking the picture opens the game.
 *
 * Plugin features shown:
 *  - one level with `heights` (terrace, crates, card table), `stairs`, `ramps` (the hill
 *    and the boost ramp), diagonal walls (the octagon) and `ceilingHeights`
 *  - a baked light layer given as colors, dynamic point lights (lantern, candles, the
 *    wisp, the highlight of a picked picture), fog and `world.cullDistance`
 *  - the sky through missing ceilings, animated tiles (`world.backgroundAnims`)
 *  - runtime level editing: `world.setFloorHeight()` moves the gate and the arena blocks
 *  - non-billboard entities made of Quads (`Panel`), billboards (`Flame`, `Wisp`) and
 *    the entity physics for walking (`Walker`)
 *  - exact picking: the pointer ray is built like `diorama.screenToWorld()` does and
 *    intersected with the picture rectangles; walls in between hide them
 *  - a view that fills the window: `resolution`, `diorama.resize()` and the field of
 *    view follow the window and the measured frame rate
 *
 * The page works without touching anything: the camera glides from exhibit to exhibit.
 * Dragging, walking or picking takes over; the DOM overlay (`HomeUi`) shows the caption
 * and offers the same as buttons and links.
 */
export class HomeScene extends DioramaScene implements SceneApi {
	/** The level and its navigation grids. */
	private museum!: Museum;
	/** The invisible visitor that carries the camera. */
	private walker!: Walker;
	/** The guide. */
	private wisp!: Wisp;
	/** Everything the pointer can pick: the pictures and the link tablets. */
	private pickables: Pickable[] = [];
	/** The pickable that stands for each stop (its picture), by stop index. */
	private mainPick: (Pickable | null)[] = [];
	/** View angle of the camera on the map, in radians. */
	private yaw = 0;
	/** Radians the camera looks up. */
	private pitch = 0;
	/** Smoothed height of the camera. */
	private eyeZ = EYE;
	/** `tour`: the camera moves by itself. `focus`: it stays at a stop. `walk`: the visitor moves. */
	private mode: 'tour' | 'focus' | 'walk' = 'tour';
	/** True after the visitor switched the tour off; it then does not resume by itself. */
	private tourOff = false;
	/** Index of the current stop in `STOPS`. */
	private stopIndex = 0;
	/** The camera move in progress, or null. */
	private flight: Flight | null = null;
	/** Seconds left until the tour moves on. */
	private pause = 0;
	/** Seconds since the last input. */
	private idle = 0;
	/** The pickable under the mouse, or null. */
	private hover: Pickable | null = null;
	/** The pickable chosen by a first tap (touch): a second tap opens it. */
	private selected: Pickable | null = null;
	/** True if the pointer moved and `hover` has to be found again. */
	private hoverDirty = false;
	/** The pointer that is held down: its id, last position, distance moved and kind. */
	private drag: { id: number; x: number; y: number; moved: number; touch: boolean } | null = null;
	/** The keys for walking. */
	private keys!: Record<string, Phaser.Input.Keyboard.Key>;
	/** True if the visitor asked for reduced motion: no gliding, no flicker, no pulsing. */
	private reduced = false;
	/** Render target pixels per CSS pixel; lowered when the frame rate is too low. */
	private resolution = 1;
	/** The most dynamic lights handed to the plugin per frame. */
	private maxLights = 6;
	/** All dynamic lights of the museum; the nearest ones are used. */
	private glows: Glow[] = [];
	/** The light in front of the highlighted picture. */
	private readonly spot: Glow = { x: 0, y: 0, z: 0, radius: 0, r: 0.5, g: 0.85, b: 1, base: 0, flicker: 0 };
	/** The light of the wisp. */
	private readonly wispGlow: Glow = { x: 0, y: 0, z: 0, radius: 110, r: 0.3, g: 0.75, b: 0.9, base: 110, flicker: 0.5 };
	/** Current height of the gate, in world units. */
	private gateHeight = GATE.height;
	/** Seconds since the scene started, for the animations of the building. */
	private clock = 0;
	/** Frames and seconds of the current frame rate measurement, and slow seconds in a row. */
	private readonly perf = { frames: 0, time: 0, slow: 0 };
	/** Measured by the scene, for the curious (and the tests): see `window.demo`. */
	readonly stats = { fps: 0, resolution: 1, drawCalls: 0, quads: 0, lights: 0 };
	/** The ids of the stops the guided tour has reached so far. */
	readonly visited: string[] = [];
	/** True once the first frame was drawn and the overlay was told. */
	private announced = false;
	/** Removes the DOM listeners of this run of the scene. */
	private cleanup: (() => void)[] = [];

	/**
	 * Registers the scene under the key `home`.
	 */
	constructor() {
		super('home');
	}

	/**
	 * Builds the museum. Called by Phaser when the scene starts.
	 */
	create(): void {
		const ui = bridge.ui;
		this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
		createHomeTextures(this);
		drawHomeTexts(this);

		// Crisp on a laptop, cheaper on a phone: the 3D view is rendered at `resolution`
		// target pixels per CSS pixel and scaled up (pixelated) by the plugin's view.
		// `measure()` lowers it further if the device turns out to be slow.
		const small = Math.min(window.innerWidth, window.innerHeight) < 500 || !!ui?.touch;
		this.resolution = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);
		this.maxLights = small ? 3 : 6;
		const diorama = setupDiorama(this.diorama, { fov: 70, resolution: this.resolution });
		const world = diorama.world;

		// Animated tiles: per tileset key, by 0-based tile number, with 0-based frames
		if (!this.reduced) {
			world.backgroundAnims = {
				'home-tiles': {
					[HT.CHEVRON - 1]: new Animation(null, 0.12, [HT.CHEVRON - 1, HT.CHEVRON, HT.CHEVRON + 1]),
					[HT.NEON - 1]: new Animation(null, 0.4, [HT.NEON - 1, HT.NEON, HT.NEON + 1, HT.NEON])
				}
			};
		}
		// The sky of the shared demo assets shows wherever a tile has no ceiling
		world.sky = new Sky(diorama.image('sky'));
		world.gravity = 4;
		// Nothing beyond the fog is traversed or drawn
		world.cullDistance = 1100;
		diorama.renderer.setFog(0x080b16, 280, 1100, 0.92);

		this.museum = buildMuseum();
		diorama.loadLevel(this.museum.level);

		this.pickables = [];
		this.mainPick = STOPS.map(() => null);
		this.glows = [];
		this.buildHall();
		this.buildExhibits();
		this.buildDecor();
		this.loadPictures();

		// The gate starts closed and the arena blocks at their first height. The level
		// was loaded with both at floor level, so routes may lead through the gate.
		this.gateHeight = GATE.height;
		world.setFloorHeight(GATE.x, GATE.y, this.gateHeight);
		this.clock = 0;
		this.movePillars(true);

		this.walker = world.spawnEntity(Walker, 0, 0) as Walker;
		this.wisp = world.spawnEntity(Wisp, SIGN.x, SIGN.y + 200) as Wisp;

		// The pixel fonts may arrive after the first drawing of the signs: draw them again
		void Promise.all(['700 32px Silkscreen', '400 32px Silkscreen', '500 25px "Pixelify Sans"'].map(f => document.fonts.load(f)))
			.then(() => {
				if (!this.sys.isActive() && !this.sys.isPaused()) { return; }
				drawHomeTexts(this);
				// The plugin keeps its own GPU copy of a canvas texture: refresh it
				diorama.image('home-text').refresh();
				diorama.image('home-labels').refresh();
			})
			.catch(() => { /* keep the fallback font */ });

		this.setupInput();
		this.applyView();

		// Back from a game: stand in front of the exhibit the visitor left from
		const back = STOPS.findIndex(stop => stop.id === recallStop());
		this.flight = null;
		this.selected = this.hover = null;
		this.tourOff = false;
		this.idle = 0;
		this.visited.length = 0;
		this.stopIndex = Math.max(0, back);
		this.jumpTo(this.poseOf(this.stopIndex));
		this.mode = back >= 0 ? 'focus' : 'tour';
		this.pause = 4;
		this.arrived();

		if (ui) { ui.scene = this; }
		this.announced = false;
		this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
			for (const off of this.cleanup) { off(); }
			this.cleanup = [];
			this.load.off(Phaser.Loader.Events.FILE_COMPLETE);
			this.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR);
			if (ui?.scene === this) { ui.scene = null; }
		});
	}

	/**
	 * Spawns a `Panel`.
	 *
	 * @param mount - Where it hangs.
	 * @param parts - Its quads.
	 * @param name - Optional. Name to find it by with `world.getEntityByName()`.
	 *
	 * @returns The panel.
	 */
	private addPanel(mount: Mount, parts: PanelPart[], name?: string): Panel {
		// A `name` in the settings is set by init(), so spawnEntity() registers it for
		// `world.getEntityByName()`
		return this.diorama.world.spawnEntity(Panel, mount.x, mount.y, { mount, parts, name }) as Panel;
	}

	/**
	 * Hangs the sign, the two text plaques and the three link tablets in the hall.
	 */
	private buildHall(): void {
		const cell = (c: readonly [number, number, number, number]) => [c, ATLAS, ATLAS] as const;
		this.addPanel(SIGN, [{ key: 'home-text', cell: cell(TEXT_CELLS.sign), w: 256, h: 80, out: 2, glow: 0.92 }]);
		this.addPanel(INTRO, [{ key: 'home-text', cell: cell(TEXT_CELLS.intro), w: 150, h: 84, out: 2, glow: 0.8 }]);
		this.addPanel(CREDITS, [{ key: 'home-text', cell: cell(TEXT_CELLS.credits), w: 150, h: 84, out: 2, glow: 0.8 }]);

		// The tablets are the pickable links: the docs below the introduction, the two
		// credits below the credit plaque
		const tablets: [Mount, number, keyof typeof TEXT_CELLS, number, string][] = [
			[INTRO, 0, 'linkDocs', 0, COPY.docsUrl],
			[CREDITS, -38, 'linkTpf', 1, COPY.tpfUrl],
			[CREDITS, 38, 'linkImpact', 1, COPY.impactUrl]
		];
		for (const [mount, dx, key, stop, href] of tablets) {
			const panel = this.addPanel({ ...mount, x: mount.x + dx, z: 10 }, [
				{ key: 'home-text', cell: cell(TEXT_CELLS[key]), w: 70, h: 16, out: 2, glow: 0.7, frame: true }
			]);
			this.pickables.push(panel.pickable(0, stop, href));
		}
		this.mainPick[0] = this.pickables[0];
	}

	/**
	 * Hangs the picture of every example game: a frame, the screenshot (a stand-in until
	 * its file has loaded) and the plaque with title and genre.
	 */
	private buildExhibits(): void {
		STOPS.forEach((stop, index) => {
			if (stop.demo < 0) { return; }
			const label: PanelPart = {
				key: 'home-labels', cell: [labelCell(stop.demo), ATLAS, ATLAS], w: PICTURE.w, h: 17.5, out: 1.5, glow: 0.6
			};
			const parts: PanelPart[] = [
				{ key: 'home-frame', w: PICTURE.w + 10, h: PICTURE.h + 10, out: 1, glow: 0.1, tint: { r: 0.72, g: 0.56, b: 0.3 }, frame: true },
				{ key: 'home-wait', w: PICTURE.w, h: PICTURE.h, out: 2, glow: 0.85 }
			];
			if (stop.mount.tilt) {
				// The picture that leans on the card table: its plaque goes on the front
				// of the table instead of below the picture
				this.addPanel({ x: stop.mount.x, y: 16 * T, z: 11, face: 'S' }, [label]);
			}
			else { parts.push({ ...label, dy: -(PICTURE.h / 2 + 17) }); }
			const panel = this.addPanel(stop.mount, parts, stop.id);
			// The whole frame is the click target
			const pick = panel.pickable(0, index, stop.href!);
			this.pickables.push(pick);
			this.mainPick[index] = pick;
		});
	}

	/**
	 * Adds the flames with their dynamic lights: the lantern of the dark bay and the two
	 * candles on the card table.
	 */
	private buildDecor(): void {
		const world = this.diorama.world;
		const flames: [number, number, number, number, number][] = [
			// map x, map y, height of the flame, sprite scale, radius of the light
			[2.4 * T, 2.5 * T, 62, 0.7, 200],
			[13.25 * T, 15.45 * T, 22, 0.45, 120],
			[14.75 * T, 15.45 * T, 22, 0.45, 120]
		];
		for (const [x, y, z, scale, radius] of flames) {
			world.spawnEntity(Flame, x - 4, y - 4, { z, scale });
			// World lights use the map position and the height above the base floor
			this.glows.push({ x, y, z: z + 10, radius, base: radius, r: 1, g: 0.62, b: 0.28, flicker: 1 });
		}
		this.glows.push(this.wispGlow, this.spot);
	}

	/**
	 * Loads the screenshots with Phaser's loader while the museum is already shown. A
	 * file that does not exist is replaced by a generated card.
	 */
	private loadPictures(): void {
		const show = (key: string): void => {
			const demo = DEMOS.find(d => `home-thumb-${d.key}` === key);
			const panel = demo && this.diorama.world.getEntityByName(demo.key);
			// Part 1 of an exhibit panel is the screenshot
			if (panel instanceof Panel) { panel.setImage(1, this.diorama.image(key)); }
		};
		this.load.on(Phaser.Loader.Events.FILE_COMPLETE, show);
		this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
			const index = DEMOS.findIndex(d => `home-thumb-${d.key}` === file.key);
			if (index >= 0) { show(createPlaceholder(this, index)); }
		});
		for (const demo of DEMOS) {
			const key = `home-thumb-${demo.key}`;
			// Relative to the page, so the built site works in any folder
			if (this.textures.exists(key)) { show(key); }
			else { this.load.image(key, `./thumbs/${demo.key}.png`); }
		}
		this.load.start();
	}

	/**
	 * Listens to pointer, keyboard, window size, tab visibility and pointer lock.
	 */
	private setupInput(): void {
		const input = this.input;
		// Not captured: Enter, Space and the arrows must keep working on the buttons and
		// links of the overlay
		this.keys = input.keyboard!.addKeys('W,A,S,D,Q,E,UP,DOWN', false) as Record<string, Phaser.Input.Keyboard.Key>;
		input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
		input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
		input.on(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
		input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, () => { this.drag = null; });
		input.on(Phaser.Input.Events.GAME_OUT, () => { this.hover = null; });
		this.scale.on(Phaser.Scale.Events.RESIZE, this.applyView, this);

		const listen = (target: EventTarget, type: string, fn: (event: Event) => void): void => {
			target.addEventListener(type, fn);
			this.cleanup.push(() => target.removeEventListener(type, fn));
		};
		// A hidden tab draws nothing: pause the scene, which also freezes the plugin's clock
		listen(document, 'visibilitychange', () => {
			if (document.hidden) { this.scene.pause(); }
			else { this.scene.resume(); }
		});
		listen(document, 'pointerlockchange', () => this.syncUi());
		// Keys that act once are read from the DOM event right away, not from Phaser's
		// queue (handled on the next frame): only then can Tab's default be prevented
		const onKey = (event: Event): void => this.onKey(event as KeyboardEvent);
		listen(window, 'keydown', onKey);
		const motion = matchMedia('(prefers-reduced-motion: reduce)');
		listen(motion, 'change', () => { this.reduced = motion.matches; });
		this.cleanup.push(() => this.scale.off(Phaser.Scale.Events.RESIZE, this.applyView, this));
	}

	/**
	 * Fits the view to the window: a wider field of view on upright screens, so that a
	 * picture still fits from inside its room, and the current render resolution. If the
	 * camera rests at a stop it is framed again.
	 */
	private applyView(): void {
		const diorama = this.diorama, width = this.scale.width, height = this.scale.height;
		if (!diorama.isReady || !width || !height) { return; }
		const aspect = width / height;
		// 70 degrees (vertical) on wide screens, up to 100 on a phone held upright
		diorama.fov = aspect >= 1.3 ? 70 : Math.min(100, 70 + (1.3 - aspect) * 36);
		diorama.resize(width, height, this.resolution);
		this.stats.resolution = this.resolution;
		if (this.walker && !this.flight && this.mode !== 'walk') { this.jumpTo(this.poseOf(this.stopIndex)); }
	}

	// ----------------------------------------------------------------- camera and tour

	/**
	 * Finds where the camera has to stand to show a stop: in front of its picture, far
	 * enough that it fits into the part of the window the overlay leaves free, but not
	 * farther than the room allows.
	 *
	 * @param index - Index of the stop in `STOPS`.
	 *
	 * @returns The pose.
	 */
	private poseOf(index: number): Pose {
		const stop = STOPS[index], mount = stop.mount, diorama = this.diorama;
		const normal = mountAxes(mount).normal;
		const nl = Math.hypot(normal[0], normal[2]), nx = normal[0] / nl, ny = normal[2] / nl;
		const width = diorama.width, height = diorama.height;
		const tanV = Math.tan((diorama.fov * Math.PI) / 360), tanH = tanV * (width / height);
		let { w, h } = stop.frame, z = mount.z + stop.frame.dz;
		// On a wide screen the first stop shows the whole wall: sign and both plaques
		if (index === 0 && width / height > 1.25) { w = 690; h = 176; z = 88; }

		const ins = bridge.ui?.insets() ?? { top: 0, bottom: 0, left: 0, right: 0 };
		const freeX = Math.max(0.3, 1 - (ins.left + ins.right) / width), freeY = Math.max(0.3, 1 - (ins.top + ins.bottom) / height);
		let d = Math.max((w / 2) * 1.1 / (tanH * freeX), (h / 2) * 1.1 / (tanV * freeY), 56);

		// How far can we step back? Until a wall or furniture (the table the card
		// picture stands on does not count).
		let free = 40;
		while (free < d + 26) {
			const tx = Math.floor((mount.x + nx * free) / T), ty = Math.floor((mount.y + ny * free) / T);
			if (this.museum.collision[ty]?.[tx] !== 0 || this.museum.blocked[ty][tx]) { break; }
			free += 8;
		}
		d = Math.min(d, free - 26);

		const x = mount.x + nx * d, y = mount.y + ny * d;
		const eye = this.diorama.world.getFloorHeight(x, y) + EYE;
		// Aim at the centre of the free part of the window: the camera looks a little
		// past the picture, away from the caption
		const offX = (ins.left - ins.right) / width, offY = (ins.bottom - ins.top) / height;
		return {
			x, y,
			yaw: Math.atan2(-(mount.x - x), -(mount.y - y)) + Math.atan(offX * tanH),
			pitch: Math.atan2(z - T / 2 - eye, d) - Math.atan(offY * tanV)
		};
	}

	/**
	 * Puts the camera into a pose at once.
	 *
	 * @param pose - The pose.
	 */
	private jumpTo(pose: Pose): void {
		this.walker.free = false;
		this.walker.place(pose.x, pose.y);
		this.yaw = pose.yaw;
		this.pitch = pose.pitch;
		this.eyeZ = this.walker.pos.z + EYE;
		this.wisp.pos.x = this.wisp.goal.x = pose.x;
		this.wisp.pos.y = this.wisp.goal.y = pose.y;
	}

	/**
	 * Tells if the visitor can walk from a tile to its neighbour: the floor on both sides
	 * of the shared edge must not differ by more than a step. Stairs and ramps pass,
	 * the edge of the terrace does not. Asked by `findRoute()`.
	 *
	 * @param ax - Tile column of the first tile.
	 * @param ay - Tile row of the first tile.
	 * @param bx - Tile column of the neighbour.
	 * @param by - Tile row of the neighbour.
	 *
	 * @returns True if the step is possible.
	 */
	private canStep = (ax: number, ay: number, bx: number, by: number): boolean => {
		// The gate opens for whoever comes near
		if ((ax === GATE.x && ay === GATE.y) || (bx === GATE.x && by === GATE.y)) { return true; }
		const world = this.diorama.world;
		const mx = (ax + bx + 1) * T / 2, my = (ay + by + 1) * T / 2, dx = (bx - ax) * 2, dy = (by - ay) * 2;
		return Math.abs(world.getFloorHeight(mx - dx, my - dy) - world.getFloorHeight(mx + dx, my + dy)) <= this.walker.stepHeight;
	};

	/**
	 * Moves the camera to a stop: along a walkable route, or at once if the visitor
	 * prefers reduced motion or no route exists.
	 *
	 * @param index - Index of the stop in `STOPS`.
	 * @param speed - Top speed in pixels per second, or 0 to arrive within about 2 seconds.
	 */
	private flyTo(index: number, speed: number): void {
		this.stopIndex = index;
		const pose = this.poseOf(index);
		const route = this.reduced ? null : findRoute(this.museum, this.canStep, this.walker.centre, pose);
		this.walker.free = false;
		if (!route || route.len < 2) {
			this.flight = null;
			this.jumpTo(pose);
			this.arrived();
			return;
		}
		this.flight = { route, s: 0, speed: speed || Math.max(260, Math.min(1100, route.len / 1.7)), pose, gate: this.throughGate(route) };
	}

	/**
	 * Tests if a route crosses the gate tile.
	 *
	 * @param route - The route.
	 *
	 * @returns True if it does.
	 */
	private throughGate(route: Route): boolean {
		return route.pts.some(p => Math.floor(p.x / T) === GATE.x && Math.floor(p.y / T) === GATE.y);
	}

	/**
	 * Called when the camera has reached the pose of the current stop.
	 */
	private arrived(): void {
		if (this.mode === 'tour') {
			this.pause = this.reduced ? TOUR_PAUSE + 3 : TOUR_PAUSE;
			this.visited.push(STOPS[this.stopIndex].id);
		}
	}

	/**
	 * Advances the camera move in progress.
	 *
	 * @param dt - Seconds since the last frame.
	 */
	private updateFlight(dt: number): void {
		const flight = this.flight!, route = flight.route, pose = flight.pose;
		// Ease in and out: slow at both ends of the route
		const ease = Math.max(0.14, Math.min(1, (flight.s + 30) / 130, (route.len - flight.s + 16) / 170));
		flight.s = Math.min(route.len, flight.s + flight.speed * ease * dt);
		const p = routePoint(route, flight.s);
		this.walker.place(p.x, p.y);

		const left = route.len - flight.s;
		const k = Math.min(1, dt * (flight.speed > 400 ? 6 : 2.6));
		if (pose && left < 170) {
			// Near the end: turn to the picture
			this.yaw += turn(this.yaw, pose.yaw) * k;
			this.pitch += (pose.pitch - this.pitch) * k;
		}
		else if (!this.drag || this.drag.moved < 10) {
			// On the way: look where we are going
			const ahead = routePoint(route, flight.s + 70);
			if (Math.hypot(ahead.x - p.x, ahead.y - p.y) > 4) {
				this.yaw += turn(this.yaw, Math.atan2(-(ahead.x - p.x), -(ahead.y - p.y))) * k;
			}
			if (pose) { this.pitch += (0 - this.pitch) * k; }
		}

		if (left > 0.5) { return; }
		if (!pose) { this.flight = null; return; }
		if (Math.abs(turn(this.yaw, pose.yaw)) < 0.012 && Math.abs(pose.pitch - this.pitch) < 0.012) {
			this.yaw = pose.yaw;
			this.pitch = pose.pitch;
			this.flight = null;
			this.arrived();
		}
	}

	/**
	 * Flies the camera to a stop and keeps it there (keyboard, list, tap on a picture).
	 *
	 * @param stop - Index of the stop in `STOPS`.
	 */
	focus(stop: number): void {
		if (stop < 0 || stop >= STOPS.length) { return; }
		this.idle = 0;
		this.mode = 'focus';
		if (this.selected && this.selected.stop !== stop) { this.selected = null; }
		this.flyTo(stop, 0);
	}

	/**
	 * Goes to the previous or next stop.
	 *
	 * @param direction - -1 or 1.
	 */
	step(direction: number): void {
		this.focus((this.stopIndex + direction + STOPS.length) % STOPS.length);
	}

	/**
	 * Starts or pauses the guided tour.
	 *
	 * @param on - True to start it.
	 */
	setTour(on: boolean): void {
		this.idle = 0;
		this.tourOff = !on;
		this.selected = null;
		if (!on) {
			this.mode = this.mode === 'tour' ? 'focus' : this.mode;
			return;
		}
		if (this.mode === 'tour') { return; }
		// Continue at the exhibit we are closest to
		const from = this.walker.centre;
		let best = this.stopIndex, bestD = Infinity;
		STOPS.forEach((stop, i) => {
			const d = Math.hypot(stop.mount.x - from.x, stop.mount.y - from.y);
			if (d < bestD) { bestD = d; best = i; }
		});
		this.mode = 'tour';
		this.flyTo(best, TOUR_SPEED * 1.6);
	}

	/**
	 * Locks the mouse to the view for walking like in a first person game.
	 */
	lockMouse(): void {
		this.startWalking();
		this.input.mouse?.requestPointerLock();
	}

	/**
	 * Finds the stop of an example game.
	 *
	 * @param demo - Index of the game in `DEMOS`.
	 *
	 * @returns Index of its stop in `STOPS`.
	 */
	stopOfDemo(demo: number): number {
		return STOPS.findIndex(stop => stop.demo === demo);
	}

	/**
	 * Hands the control to the visitor: ends the tour and any camera move.
	 */
	private startWalking(): void {
		this.idle = 0;
		this.mode = 'walk';
		this.flight = null;
	}

	/**
	 * Opens the page of a pickable (or of the current stop) in this tab.
	 *
	 * @param href - The page.
	 * @param stop - Index of the stop to come back to.
	 */
	private open(href: string, stop: number): void {
		rememberStop(STOPS[stop].id);
		window.location.href = href;
	}

	// ----------------------------------------------------------------------- picking

	/**
	 * Tells what is at a point of the world.
	 *
	 * @param x - Map x, in pixels.
	 * @param gy - Height in GL space (the base floor is at `-T / 2`).
	 * @param y - Map y, in pixels.
	 *
	 * @returns 0 for air, 1 for a wall or ceiling, 2 for the ground below a floor.
	 */
	private solidAt(x: number, gy: number, y: number): number {
		const tx = Math.floor(x / T), ty = Math.floor(y / T);
		const c = this.museum.collision[ty]?.[tx];
		if (c === undefined || c === 1) { return 1; }
		if (c && diagonalSolid(c, x / T - tx, y / T - ty)) { return 1; }
		const world = this.diorama.world, h = gy + T / 2;
		if (h < world.getFloorHeight(x, y)) { return 2; }
		return h > world.getCeilingHeight(x, y) ? 1 : 0;
	}

	/**
	 * Casts the ray of a view position into the world. The ray is built exactly like
	 * `DioramaPlugin.screenToWorld()` builds it; instead of a horizontal plane it is
	 * intersected with the rectangles of the pickables, and marched through the level to
	 * find the first wall or floor. The nearest picture in front of that wins.
	 *
	 * @param viewX - Horizontal position in the view, in game pixels.
	 * @param viewY - Vertical position in the view, in game pixels.
	 *
	 * @returns The pickable that was hit, or the point of the floor that was hit, or neither.
	 */
	pick(viewX: number, viewY: number): { pickable: Pickable | null; floor: { x: number; y: number } | null } {
		const diorama = this.diorama, camera = diorama.camera;
		const tan = Math.tan((camera.fov * Math.PI) / 360);
		// The ray in camera space (looking down -z) ...
		let dx = ((viewX / diorama.width) * 2 - 1) * tan * camera.aspect;
		let dy = (1 - (viewY / diorama.height) * 2) * tan;
		let dz = -1;
		// ... rotated into the world: pitch, then yaw (the camera never rolls here)
		const pitch = camera.rotation[0], yaw = camera.rotation[1];
		let s = Math.sin(pitch), c = Math.cos(pitch);
		[dy, dz] = [dy * c - dz * s, dy * s + dz * c];
		s = Math.sin(yaw); c = Math.cos(yaw);
		[dx, dz] = [dx * c + dz * s, -dx * s + dz * c];
		const len = Math.hypot(dx, dy, dz);
		dx /= len; dy /= len; dz /= len;
		const o = camera.position;

		// March to the first solid point, in steps of 4 units
		let wall = 1600, floor: { x: number; y: number } | null = null;
		for (let t = 4; t < 1600; t += 4) {
			const hit = this.solidAt(o[0] + dx * t, o[1] + dy * t, o[2] + dz * t);
			if (!hit) { continue; }
			wall = t;
			const x = o[0] + dx * t, y = o[2] + dz * t;
			// A floor seen from above (not the side of a block) is a place to walk to
			if (hit === 2 && dy < -0.05 && this.diorama.world.getFloorHeight(x, y) - (o[1] + dy * t + T / 2) < 6) {
				floor = { x, y };
			}
			break;
		}

		let best: Pickable | null = null, bestT = wall + 4;
		for (const p of this.pickables) {
			const n = p.normal, denom = dx * n[0] + dy * n[1] + dz * n[2];
			// Only the front can be picked
			if (denom > -0.001) { continue; }
			const t = ((p.centre[0] - o[0]) * n[0] + (p.centre[1] - o[1]) * n[1] + (p.centre[2] - o[2]) * n[2]) / denom;
			if (t <= 0 || t >= bestT) { continue; }
			const hx = o[0] + dx * t - p.centre[0], hy = o[1] + dy * t - p.centre[1], hz = o[2] + dz * t - p.centre[2];
			if (Math.abs(hx * p.right[0] + hy * p.right[1] + hz * p.right[2]) > p.hw) { continue; }
			if (Math.abs(hx * p.up[0] + hy * p.up[1] + hz * p.up[2]) > p.hh) { continue; }
			best = p;
			bestT = t;
		}
		return { pickable: best, floor: best ? null : floor };
	}

	/**
	 * The four corners of a pickable in the view, e.g. to test or to outline it.
	 *
	 * @param stop - Index of the stop whose picture is meant.
	 *
	 * @returns The corners in game pixels (null for corners behind the camera).
	 */
	cornersOf(stop: number): ({ x: number; y: number } | null)[] {
		const p = this.mainPick[stop];
		if (!p) { return []; }
		return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
			const v: Vec3 = [0, 1, 2].map(i => p.centre[i] + p.right[i] * p.hw * a + p.up[i] * p.hh * b) as Vec3;
			// worldToScreen() takes the map position and the height above the base floor
			return this.diorama.worldToScreen(v[0], v[2], v[1] + T / 2, { x: 0, y: 0 });
		});
	}

	// ------------------------------------------------------------------------- input

	/**
	 * A pointer went down on the view: it may become a drag (look around) or a click.
	 *
	 * @param pointer - The pointer.
	 */
	private onPointerDown(pointer: Phaser.Input.Pointer): void {
		this.idle = 0;
		// One finger looks; further fingers are ignored
		if (this.drag) { return; }
		this.drag = { id: pointer.id, x: pointer.x, y: pointer.y, moved: 0, touch: pointer.wasTouch };
	}

	/**
	 * A pointer moved: look around while it is held down (or the mouse is locked),
	 * otherwise remember to find what is below it.
	 *
	 * @param pointer - The pointer.
	 */
	private onPointerMove(pointer: Phaser.Input.Pointer): void {
		if (this.input.mouse?.locked) {
			// Locked: the mouse turns the head like in a first person game
			this.look(-pointer.movementX * 0.0026, -pointer.movementY * 0.0026);
			return;
		}
		const drag = this.drag;
		if (!drag || drag.id !== pointer.id) {
			this.hoverDirty = !pointer.wasTouch;
			return;
		}
		const dx = pointer.x - drag.x, dy = pointer.y - drag.y;
		drag.x = pointer.x; drag.y = pointer.y;
		drag.moved += Math.abs(dx) + Math.abs(dy);
		// A few pixels of slack, so that a click or tap is not taken for a drag
		if (drag.moved < (drag.touch ? 14 : 6)) { return; }
		// Dragging pulls the world along with the finger, like a panorama
		const k = (this.diorama.fov * Math.PI / 180) / this.diorama.height;
		this.look(dx * k, dy * k);
	}

	/**
	 * Turns the head; the visitor takes over from the tour.
	 *
	 * @param yaw - Radians to turn left.
	 * @param pitch - Radians to look up.
	 */
	private look(yaw: number, pitch: number): void {
		this.idle = 0;
		// A walk to a tapped place goes on while looking around
		if (this.mode !== 'walk' || this.flight?.pose) { this.startWalking(); }
		this.yaw += yaw;
		this.pitch = Math.max(-1.1, Math.min(1.1, this.pitch + pitch));
	}

	/**
	 * A pointer was released: if it did not drag, it is a click or tap.
	 *
	 * @param pointer - The pointer.
	 */
	private onPointerUp(pointer: Phaser.Input.Pointer): void {
		const drag = this.drag;
		if (this.input.mouse?.locked) {
			// The crosshair in the middle of the view picks
			this.drag = null;
			this.click(this.diorama.width / 2, this.diorama.height / 2, false);
			return;
		}
		if (!drag || drag.id !== pointer.id) { return; }
		this.drag = null;
		if (drag.moved < (drag.touch ? 14 : 6)) { this.click(pointer.x, pointer.y, drag.touch); }
	}

	/**
	 * Handles a click or tap on the view. With a mouse a click on a picture opens its
	 * game. A finger also drags to look around, so the first tap only selects the
	 * picture (the caption then offers "Play") and the second tap opens it. A click on
	 * the floor walks there.
	 *
	 * @param x - Position in the view, in game pixels.
	 * @param y - Position in the view, in game pixels.
	 * @param touch - True for a finger.
	 */
	private click(x: number, y: number, touch: boolean): void {
		this.idle = 0;
		const { pickable, floor } = this.pick(x, y);
		if (pickable) {
			if (!touch || this.selected === pickable) { this.open(pickable.href, pickable.stop); return; }
			this.selected = pickable;
			this.focus(pickable.stop);
			return;
		}
		this.selected = null;
		if (!floor) { return; }
		const tx = Math.floor(floor.x / T), ty = Math.floor(floor.y / T);
		if (this.museum.blocked[ty]?.[tx] || this.museum.collision[ty]?.[tx] !== 0) { return; }
		// Keep a little distance to the edges of the tile, where a wall may be
		const to = {
			x: Math.max(tx * T + 16, Math.min(tx * T + T - 16, floor.x)),
			y: Math.max(ty * T + 16, Math.min(ty * T + T - 16, floor.y))
		};
		const route = findRoute(this.museum, this.canStep, this.walker.centre, to);
		if (!route) { return; }
		this.startWalking();
		this.walker.free = false;
		if (this.reduced) { this.walker.place(to.x, to.y); return; }
		this.flight = { route, s: 0, speed: WALK_SPEED * 1.15, pose: null, gate: this.throughGate(route) };
	}

	/**
	 * Keys that act once: Tab / Shift+Tab and Left / Right change the exhibit, Enter opens
	 * it, Escape closes the list and returns to the tour. Keys typed on a button or link of the overlay
	 * belong to that element (except Escape).
	 *
	 * @param event - The DOM keyboard event.
	 */
	private onKey(event: KeyboardEvent): void {
		const target = event.target as HTMLElement | null;
		const onControl = !!target?.closest?.('a, button, input, select, textarea');
		if (event.key === 'Escape') {
			bridge.ui?.togglePanel(false);
			if (onControl) { target!.blur(); }
			this.setTour(true);
			return;
		}
		if (onControl || event.altKey || event.ctrlKey || event.metaKey) { return; }
		if (event.key === 'Tab') {
			// Tab and Shift+Tab cycle the exhibits while nothing of the page has the focus.
			// Past the last (or before the first) one the browser takes over again, so the
			// buttons and links of the overlay stay reachable by keyboard.
			const next = this.stopIndex + (event.shiftKey ? -1 : 1);
			if (next < 0 || next >= STOPS.length) { return; }
			event.preventDefault();
			this.focus(next);
		}
		else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			event.preventDefault();
			this.step(event.key === 'ArrowLeft' ? -1 : 1);
		}
		else if (event.key === 'Enter') {
			const stop = STOPS[this.stopIndex];
			if (stop.href) { this.open(stop.href, this.stopIndex); }
		}
	}

	/**
	 * Walks with the keys held down, using the plugin's entity physics.
	 */
	private walk(): void {
		const k = this.keys, down = (key: string) => (k[key].isDown ? 1 : 0);
		const locked = !!this.input.mouse?.locked;
		const forward = Math.max(down('W'), down('UP')) - Math.max(down('S'), down('DOWN'));
		// Without the mouse A and D turn; with the mouse locked they step sideways
		const side = down('E') - down('Q') + (locked ? down('D') - down('A') : 0);
		const turning = locked ? 0 : down('A') - down('D');
		const walker = this.walker;

		if (forward || side || turning) {
			if (this.mode !== 'walk' || this.flight) { this.startWalking(); }
			this.idle = 0;
			if (!walker.free) {
				walker.free = true;
				walker.place(walker.centre.x, walker.centre.y);
			}
		}
		if (!walker.free) { return; }
		this.yaw += turning * 2.3 * this.diorama.tick;
		// Forward is (-sin, -cos) of the view angle on the map; right is a quarter turn
		const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
		const scale = WALK_SPEED / Math.max(1, Math.hypot(forward, side));
		walker.vel.x = (-sin * forward + cos * side) * scale;
		walker.vel.y = (-cos * forward - sin * side) * scale;
	}

	// ------------------------------------------------------------------- per frame

	/**
	 * Runs the museum: tour, walking, the gate and the blocks, lights, highlight, caption.
	 * Called by Phaser every frame; the plugin has updated the entities before.
	 *
	 * @override
	 */
	override update(): void {
		const dt = this.diorama.tick, ui = bridge.ui;
		this.clock += dt;
		this.walk();

		if (this.flight) { this.updateFlight(dt); }
		else if (this.mode === 'tour') {
			this.pause -= dt;
			if (this.pause <= 0 && !ui?.panelOpen) { this.flyTo((this.stopIndex + 1) % STOPS.length, TOUR_SPEED); }
		}
		else {
			// The visitor is in charge. After a while without input the tour resumes.
			this.idle += dt;
			if (this.mode === 'walk') { this.nearestStop(); }
			if (this.idle > IDLE_RESUME && !this.tourOff && !this.drag && !ui?.panelOpen && !this.input.mouse?.locked) {
				this.setTour(true);
			}
		}

		this.updateCamera(dt);
		this.moveGate(dt);
		this.movePillars(false);

		if (this.hoverDirty) {
			this.hoverDirty = false;
			const p = this.input.activePointer;
			this.hover = this.pick(p.x, p.y).pickable;
			this.game.canvas.style.cursor = this.hover ? 'pointer' : 'grab';
		}
		this.updateHighlights(dt);
		this.updateLights();
		this.syncUi();
		this.measure();

		if (!this.announced) {
			this.announced = true;
			ui?.ready();
			// The caption was empty when create() framed the first stop: frame it again
			// now that the overlay shows its text and has its final size
			if (!this.flight && this.mode !== 'walk') { this.jumpTo(this.poseOf(this.stopIndex)); }
		}
	}

	/**
	 * While walking, the caption follows the visitor: the nearest picture in reach
	 * becomes the current stop.
	 */
	private nearestStop(): void {
		const from = this.walker.centre;
		let bestD = 300;
		STOPS.forEach((stop, i) => {
			const d = Math.hypot(stop.mount.x - from.x, stop.mount.y - from.y);
			if (d < bestD && !this.selected) { bestD = d; this.stopIndex = i; }
		});
	}

	/**
	 * Puts the plugin's camera at the eyes of the visitor.
	 *
	 * @param dt - Seconds since the last frame.
	 */
	private updateCamera(dt: number): void {
		const walker = this.walker, c = walker.centre;
		// On rails the visitor follows the floor; walking, the physics do that
		if (!walker.free) { walker.pos.z = this.diorama.world.getFloorHeight(c.x, c.y); }
		// Stairs would jolt the view: follow the height of the feet smoothly
		this.eyeZ += (walker.pos.z + EYE - this.eyeZ) * Math.min(1, dt * 12);
		// The portal culling of the plugin sees only the camera's own sector when the
		// camera stands exactly on a sector edge (it lies on the portal line), so the
		// camera never does: a hundredth of a pixel is invisible
		const edge = this.diorama.world.sectorSize * T;
		const cx = c.x % edge === 0 ? c.x + 0.01 : c.x, cy = c.y % edge === 0 ? c.y + 0.01 : c.y;
		// setPosition(map x, map y, height): height 0 is half a tile above the base floor
		this.diorama.camera.setPosition(cx, cy, this.eyeZ);
		// setRotation(pitch, roll, yaw)
		this.diorama.camera.setRotation(this.pitch, 0, this.yaw);

		// The wisp flies ahead on the route, or waits beside the picture
		const goal = this.wisp.goal;
		if (this.flight) {
			routePoint(this.flight.route, this.flight.s + 120, goal);
			goal.z = this.diorama.world.getFloorHeight(goal.x, goal.y) + 34;
		}
		else if (this.mode !== 'walk') {
			// Beside the right edge of the frame, at the height of the picture, so it never
			// hides the picture or its plaque
			const stop = STOPS[this.stopIndex], axes = mountAxes(stop.mount), side = stop.frame.w / 2 + 22;
			goal.x = stop.mount.x + axes.right[0] * side + axes.normal[0] * 10;
			goal.y = stop.mount.y + axes.right[2] * side + axes.normal[2] * 10;
			goal.z = stop.mount.z - 8;
		}
		const w = this.wisp;
		this.wispGlow.x = w.pos.x + 4; this.wispGlow.y = w.pos.y + 4; this.wispGlow.z = w.pos.z + 8;
	}

	/**
	 * Runtime level editing: the gate is a floor tile whose height is changed with
	 * `world.setFloorHeight()`. It sinks into the ground while the visitor is near (or
	 * on the way through) and rises again behind them.
	 *
	 * @param dt - Seconds since the last frame.
	 */
	private moveGate(dt: number): void {
		const c = this.walker.centre;
		const near = Math.hypot((GATE.x + 0.5) * T - c.x, (GATE.y + 0.5) * T - c.y) < 200;
		const target = near || this.flight?.gate ? 0 : GATE.height;
		if (target === this.gateHeight) { return; }
		const step = (this.reduced ? 2000 : 230) * dt;
		this.gateHeight = target > this.gateHeight ? Math.min(target, this.gateHeight + step) : Math.max(target, this.gateHeight - step);
		// Only the sectors around the tile are rebuilt
		this.diorama.world.setFloorHeight(GATE.x, GATE.y, this.gateHeight);
	}

	/**
	 * The four blocks of the arena rise and sink all the time (like the barriers of the
	 * twin-stick example), unless nobody is near or motion should be reduced.
	 *
	 * @param force - True to set the heights regardless of the distance.
	 */
	private movePillars(force: boolean): void {
		const world = this.diorama.world, cam = this.diorama.camera.position;
		if (!force && (this.reduced || Math.hypot(19 * T - cam[0], 17.5 * T - cam[2]) > 520)) { return; }
		for (const [x, y, phase] of PILLARS) {
			const wave = this.reduced ? 0.5 + 0.5 * Math.sin(phase) : 0.5 + 0.5 * Math.sin(this.clock * 0.9 + phase);
			world.setFloorHeight(x, y, 8 + Math.round(wave * 40));
		}
	}

	/**
	 * Lights up the frame of the picture under the mouse, of the selected picture and
	 * (weaker) of the picture the camera rests at.
	 *
	 * @param dt - Seconds since the last frame.
	 */
	private updateHighlights(dt: number): void {
		const pulse = this.reduced ? 1 : 0.86 + 0.14 * Math.sin(this.clock * 5);
		const resting = this.mode !== 'walk' && !this.flight ? this.mainPick[this.stopIndex] : null;
		let lit: Pickable | null = null, most = 0;
		for (const p of this.pickables) {
			const goal = p === this.hover ? 1 : p === this.selected ? 0.9 : p === resting ? 0.4 : 0;
			const panel = p.panel;
			panel.highlight = this.reduced ? goal : panel.highlight + (goal * pulse - panel.highlight) * Math.min(1, dt * 10);
			if (panel.highlight > most) { most = panel.highlight; lit = p; }
		}
		// A dynamic light in front of the brightest one
		const spot = this.spot;
		spot.base = lit && most > 0.05 ? 150 * most : 0;
		if (lit) {
			spot.x = lit.centre[0] + lit.normal[0] * 36;
			spot.y = lit.centre[2] + lit.normal[2] * 36;
			spot.z = lit.centre[1] + T / 2 + lit.normal[1] * 36;
		}
	}

	/**
	 * Hands the nearest dynamic lights to the plugin. The lights shader costs fill rate,
	 * so only lights near the camera are used, and fewer on small devices.
	 */
	private updateLights(): void {
		const cam = this.diorama.camera.position, lights = this.diorama.world.lights;
		const t = this.clock;
		const near = this.glows
			.filter(g => g.base > 0 && Math.hypot(g.x - cam[0], g.y - cam[2]) < 620)
			.sort((a, b) => Math.hypot(a.x - cam[0], a.y - cam[2]) - Math.hypot(b.x - cam[0], b.y - cam[2]))
			.slice(0, this.maxLights);
		lights.length = 0;
		near.forEach((g, i) => {
			// Flicker: two sine waves of different speed on the radius
			const f = this.reduced ? 0 : g.flicker * (0.07 * Math.sin(t * 13 + i * 2) + 0.05 * Math.sin(t * 31 + i));
			g.radius = g.base * (1 + f);
			lights.push(g);
		});
		this.stats.lights = near.length;
	}

	/**
	 * Tells the overlay which stop to show and which mode we are in.
	 */
	private syncUi(): void {
		const ui = bridge.ui;
		if (!ui) { return; }
		const shown = this.hover ?? this.selected;
		ui.showStop(STOPS[shown ? shown.stop : this.stopIndex], !!this.selected);
		ui.setMode(this.mode === 'tour', !!this.input.mouse?.locked);
	}

	/**
	 * Measures the frame rate once per second (in real time) and lowers the render
	 * resolution, then the number of lights, while it stays below 42 frames per second.
	 */
	private measure(): void {
		const perf = this.perf, stats = this.stats, renderer = this.diorama.renderer;
		perf.frames++;
		perf.time += this.game.loop.rawDelta / 1000;
		stats.drawCalls = renderer.drawCalls;
		stats.quads = renderer.quadCount;
		if (perf.time < 1) { return; }
		stats.fps = Math.round(perf.frames / perf.time);
		perf.slow = stats.fps < 42 ? perf.slow + 1 : 0;
		perf.frames = perf.time = 0;
		if (perf.slow >= 2 && this.resolution > 0.5) {
			perf.slow = 0;
			this.resolution = Math.max(0.5, this.resolution * 0.75);
			if (this.resolution < 0.7) { this.maxLights = Math.min(this.maxLights, 2); }
			this.diorama.resize(this.diorama.width, this.diorama.height, this.resolution);
			stats.resolution = this.resolution;
		}
	}
}
