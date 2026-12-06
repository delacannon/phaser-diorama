import { AnimationSheet, type Color, Entity, type EntitySettings, Quad, type Renderer } from 'phaser-diorama';
import { TILESIZE } from '../level';
import { DIRECTIONS } from './sprites';

/** How far billboards lean back, as a fraction of the camera's pitch (1 = they face it fully). */
const LEAN = 0.45;

/**
 * @classdesc
 * A sprite that stands in the world: the base of everything "Wisp Tale" puts on its maps
 * (trees, chests, monsters) and of the people (`Actor`).
 *
 * Plugin features shown:
 *  - `entity.addAnimFromPhaser()`: the sprite plays an animation of Phaser's Animation
 *    Manager; no `animSheet` is declared, the plugin builds an atlas sheet for the
 *    texture of the animation
 *  - a billboard that leans back towards the tilted camera: `tile.quad.rotation[0]`
 *  - tint and alpha of the quad for hit flashes and fades
 *
 * The plugin's physics are not used: the game logic sets `cx`/`cy`/`lift` (often through
 * Phaser tweens) and `update()` copies them to `pos`, on the floor below.
 */
export class Billboard extends Entity {
	/** No gravity: `update()` puts the sprite on the floor itself. */
	override gravityFactor = 0;
	/** The (unused) collision box; the sprite is centered on it. */
	override size = { x: 16, y: 16 };
	/** World units per pixel of the sprite: a 64 pixel prop is 96 units tall. */
	override scale = 1.5;
	/** Map x of the center of the sprite, in pixels. Tween it to move the sprite. */
	cx = 0;
	/** Map y of the center of the sprite, in pixels. */
	cy = 0;
	/** Sideways offset from `cx` in pixels; tweened for lunges and recoils in battle. */
	ox = 0;
	/** Height above the floor, in world units: hovering monsters, hops. */
	lift = 0;
	/** Opacity, 0..1; tweened for the fade of a beaten monster. */
	alpha = 1;
	/** Color the sprite is multiplied with, on top of the light of the map. */
	tint: Color = { r: 1, g: 1, b: 1 };
	/** True to skip drawing, e.g. the hero while the party is lined up for a battle. */
	hidden = false;
	/** Key of the Phaser animation played from the start; a setting of the entity. */
	art: string | null = null;
	/** The color of the light map at the sprite, as last passed to `setLight()`. */
	private readonly lit = { r: 1, g: 1, b: 1 };
	/** How far the sprite leans back at the moment, in radians. */
	private tilt = 0;

	/**
	 * Centers the sprite on the given map position and starts its `art` animation.
	 *
	 * @param x - Map x of the center, in pixels.
	 * @param y - Map y of the center, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity, e.g. `art`, `scale`,
	 * `lift` or a `light`.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.cx = x;
		this.cy = y;
		if (this.art) { this.play(this.art); }
	}

	/**
	 * Switches to an animation of Phaser's Animation Manager and places the sprite right
	 * away. All animations of one sprite have to use the same texture.
	 *
	 * @override
	 * @param key - Key of the Phaser animation (`scene.anims.create({ key })`).
	 * @param ignoreIfPlaying - Keep playing if it already is the current animation.
	 */
	override play(key: string, ignoreIfPlaying = false): this {
		// The first call creates the entity's atlas sheet and its quad from the animation
		super.play(key, ignoreIfPlaying);
		this.update();
		return this;
	}

	/**
	 * Copies the position to `pos`, puts the sprite on the floor, advances the animation
	 * and leans the quad back towards the camera.
	 *
	 * @override
	 */
	override update(): void {
		this.pos.x = this.cx + this.ox - this.size.x / 2;
		this.pos.y = this.cy - this.size.y / 2;
		// Ramps, the terrace and sinking gates: whatever is below, stand on it
		this.pos.z = this.world.getFloorHeight(this.cx, this.cy) + this.lift;
		this.last.x = NaN; // Moved from outside: makes updateQuad() keep the sector for culling up to date
		this.currentAnim?.update();
		this.updateQuad();

		const tile = this.tile;
		if (!tile) { return; }
		// updateQuad() made an upright billboard. Tilt it around its bottom edge: a
		// negative rotation around x moves the top away from the camera in the south.
		const quad = tile.quad;
		const tilt = this.tilt = -this.world.system.camera.rotation[0] * LEAN;
		const half = (tile.frameHeight * this.scale) / 2;
		quad.rotation[0] = -tilt;
		quad.position[1] = this.pos.z - TILESIZE / 2 + half * Math.cos(tilt);
		quad.position[2] = this.cy - half * Math.sin(tilt);
		quad._dirty = true;
		quad.setColor({ r: this.lit.r * this.tint.r, g: this.lit.g * this.tint.g, b: this.lit.b * this.tint.b });
		quad.setAlpha(this.alpha);
	}

	/**
	 * The world point at the top of the leaning sprite, e.g. to hang a label over it
	 * with `diorama.worldToScreen(p.x, p.y, p.z)`.
	 *
	 * @param above - Extra distance beyond the top edge, in world units. Default 0.
	 *
	 * @returns Map position (`x`, `y`) and height (`z`) of the point.
	 */
	top(above = 0): { x: number; y: number; z: number } {
		const length = (this.tile?.frameHeight ?? 0) * this.scale + above;
		return { x: this.cx + this.ox, y: this.cy - Math.sin(this.tilt) * length, z: this.pos.z + Math.cos(this.tilt) * length };
	}

	/**
	 * Remembers the color of the light map; `update()` multiplies it with `tint`.
	 *
	 * @param color - The color of the light map at the sprite.
	 * @override
	 */
	override setLight(color: Color): void {
		this.lit.r = color.r; this.lit.g = color.g; this.lit.b = color.b;
	}

	/**
	 * Draws the sprite unless it is hidden.
	 *
	 * @param renderer - The renderer to draw with.
	 * @override
	 */
	override draw(renderer: Renderer): void {
		if (!this.hidden && this.alpha > 0) { super.draw(renderer); }
	}
}

/**
 * @classdesc
 * A person on the tile grid: the hero, a party member in battle or a villager. It has a
 * walk cycle and a standing frame for each direction, all of them Phaser animations
 * (see sprites.ts). Only "down", "up" and "side" are painted: looking left is the side
 * animation with `entity.flipX`.
 */
export class Actor extends Billboard {
	/** World units per pixel of the sprite: people are 54 units tall. */
	override scale = 1.7;
	/** Sprite id: the prefix of the animations, `jrpg-<who>-<direction>`. A setting. */
	who = 'nira';
	/** Tile column the actor is on for the game logic. */
	gx = 0;
	/** Tile row the actor is on for the game logic. */
	gy = 0;
	/** Drawn position in tiles along x (0 = center of column 0); fractional during a step. */
	tx = 0;
	/** Drawn position in tiles along y. */
	ty = 0;
	/** Direction the actor looks in: 0 down (south), 1 left, 2 up, 3 right. */
	facing = 0;
	/** True while the walk cycle plays. */
	walking = false;

	/**
	 * Puts the actor on the tile that contains the given map position and registers its
	 * animations.
	 *
	 * @param x - Map x in pixels, anywhere inside the tile.
	 * @param y - Map y in pixels, anywhere inside the tile.
	 * @param settings - Optional. Properties to copy onto the entity: `who`, `facing`.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.gx = this.tx = Math.floor(x / TILESIZE);
		this.gy = this.ty = Math.floor(y / TILESIZE);
		for (const dir of DIRECTIONS) {
			// Name on the entity, key in Phaser's Animation Manager
			this.addAnimFromPhaser(`walk-${dir}`, `jrpg-${this.who}-${dir}`);
			this.addAnimFromPhaser(`idle-${dir}`, `jrpg-${this.who}-${dir}-idle`);
		}
		this.pose(this.facing, false);
	}

	/**
	 * Sets the direction and whether the actor walks, and picks the animation for it.
	 *
	 * @param facing - 0 down, 1 left, 2 up, 3 right.
	 * @param walking - True for the walk cycle, false for the standing frame.
	 */
	pose(facing: number, walking = this.walking): void {
		this.facing = facing;
		this.walking = walking;
		this.currentAnim = this.anims[`${walking ? 'walk' : 'idle'}-${['down', 'side', 'up', 'side'][facing]}`];
		// The side frames look to the right; the plugin mirrors the sprite for the left
		this.flipX = facing === 1;
	}

	/**
	 * Converts the tile position to the map position of the sprite, then updates it.
	 *
	 * @override
	 */
	override update(): void {
		this.cx = (this.tx + 0.5) * TILESIZE;
		this.cy = (this.ty + 0.5) * TILESIZE;
		super.update();
	}
}

/** The sheet that gives a `Roof` its (never drawn) sprite, see the class. */
const roofSheet = new AnimationSheet('jrpg-roof', 192, 64);
/** How far the roof juts out over the walls, in world units. */
const EAVES = 10;
/** Height of the ridge above the top of the walls, in world units. */
const RISE = 34;

/**
 * @classdesc
 * The pitched roof of a house: a non-billboard entity made of four Quads in a custom
 * `draw()` (two slopes and the two triangles below the ridge). The walls below it are
 * ordinary wall tiles of the level.
 *
 * The settings `w` and `d` give the footprint of the house in tiles; the entity is
 * spawned at the center of it.
 */
export class Roof extends Entity {
	/** No gravity: the roof stays where it is spawned. */
	override gravityFactor = 0;
	// The sheet only makes init() create `tile`: entities without one are not put into
	// the sectors that are drawn. The sprite itself is never drawn, see draw().
	override animSheet = roofSheet;
	/** Width of the house in tiles (west to east). A setting. */
	w = 3;
	/** Depth of the house in tiles (north to south). A setting. */
	d = 2;
	/** Color of the shingles, multiplied with the texture. A setting. */
	tint: Color = { r: 1, g: 1, b: 1 };
	/** The faces: south slope, north slope, west gable, east gable. */
	private faces: Quad[] = [];
	/** The color of the light map at the house, as last passed to `setLight()`. */
	private lit: Color = { r: 1, g: 1, b: 1 };

	/**
	 * Builds the four quads around the given center.
	 *
	 * @param x - Map x of the center of the house, in pixels.
	 * @param y - Map y of the center of the house, in pixels.
	 * @param settings - Optional. Properties to copy onto the entity: `w`, `d`, `tint`.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		const system = this.world.system;
		const width = this.w * TILESIZE + EAVES * 2, half = (this.d * TILESIZE) / 2 + EAVES;
		// Each slope runs from the eaves up to the ridge above the middle of the house
		const length = Math.hypot(half, RISE), angle = Math.atan2(RISE, half);
		// Quads use GL space: x = map x, y = height (the base floor is at -tilesize / 2),
		// z = map y. The walls end one tile above the floor the house stands on.
		const top = this.world.getFloorHeight(x, y + half + 4) + TILESIZE / 2;
		const south = new Quad(width, length, system.image('jrpg-roof'));
		const north = new Quad(width, length, system.image('jrpg-roof'));
		// An unrotated quad stands upright and faces south; a rotation of -90 degrees
		// around x lays it flat. A bit less and it slopes down to the south, a bit more
		// and it slopes down to the north.
		// A plain Quad maps the top row of its image to its lower edge (the layout the HUD
		// uses, where y points down). The south slope has its upper edge at the ridge, so
		// its image is turned over; the north slope already has its lower edge there.
		south.setUV(0, 1, 1, 0);
		south.setRotation(angle - Math.PI / 2, 0, 0);
		south.setPosition(x, top + RISE / 2 - 3, y + half / 2);
		north.setRotation(-angle - Math.PI / 2, 0, 0);
		north.setPosition(x, top + RISE / 2 - 3, y - half / 2);
		this.faces = [south, north];
		for (const side of [-1, 1]) {
			const gable = new Quad(this.d * TILESIZE, RISE, system.image('jrpg-gable'));
			// The gable image has its tip in the top row: turn it over as well, or the
			// triangle stands on its tip and its corners stick out through the roof
			gable.setUV(0, 1, 1, 0);
			gable.setRotation(0, Math.PI / 2, 0);
			gable.setPosition(x + side * (this.w * TILESIZE) / 2, top + RISE / 2 - 3, y);
			this.faces.push(gable);
		}
		this.setLight(this.lit); // super.init() already asked for the light, before the faces existed
	}

	/**
	 * Tints the faces instead of the unused sprite: the light of the map, the color of
	 * the shingles and a fixed shade per face, as if the sun stood in the south.
	 *
	 * @param color - The color of the light map at the house.
	 * @override
	 */
	override setLight(color: Color): void {
		this.lit = { r: color.r, g: color.g, b: color.b };
		this.faces.forEach((quad, i) => {
			const shade = [1, 0.7, 0.8, 0.8][i], tint = i < 2 ? this.tint : { r: 1, g: 1, b: 1 };
			quad.setColor({ r: color.r * tint.r * shade, g: color.g * tint.g * shade, b: color.b * tint.b * shade });
		});
	}

	/**
	 * Draws the four quads of the roof.
	 *
	 * @param renderer - The renderer to draw with.
	 * @override
	 */
	override draw(renderer: Renderer): void {
		for (const quad of this.faces) { renderer.pushQuad(quad); }
	}
}
