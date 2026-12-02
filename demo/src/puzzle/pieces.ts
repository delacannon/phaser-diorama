import {
	AnimationSheet, type Color, Entity, type EntitySettings, Quad, type Renderer
} from 'phaser-diorama';
import { TILESIZE } from '../level';

/** Edge length of the footprint of a crate, in world units; a bit less than a tile. */
export const CRATE_SIZE = 50;
/** Height of a crate, in world units. */
export const CRATE_HEIGHT = 42;
/** The sprite sheet of the hero (texture `hero` of the shared demo assets, 2 frames). */
const heroSheet = new AnimationSheet('hero', 32, 32);
/** The texture of the crates as a sheet with a single frame. */
const crateSheet = new AnimationSheet('puzzle-crate', 64, 64);

/**
 * @classdesc
 * Something that stands on a tile of the grid: the hero or a crate. The game logic only
 * uses the cell (`cx`, `cy`); the scene tweens the drawn position (`tx`, `ty`, `hop`)
 * towards it. The plugin's physics are not used: `update()` just copies the tweened
 * values to `pos`, where the plugin reads them for drawing, lighting and culling.
 */
export class Piece extends Entity {
	override gravityFactor = 0;
	/** Column of the cell the piece is on (game logic). */
	cx = 0;
	/** Row of the cell the piece is on (game logic). */
	cy = 0;
	/** Drawn position in tiles along x; fractional while a step is tweened. */
	tx = 0;
	/** Drawn position in tiles along y; fractional while a step is tweened. */
	ty = 0;
	/** Height above the floor in world units; tweened for the little jumps of joy. */
	hop = 0;

	/**
	 * Puts the piece on the tile that contains the given map position.
	 *
	 * @param x - Map position in pixels, anywhere inside the tile.
	 * @param y - Map position in pixels, anywhere inside the tile.
	 * @param settings - Optional. Properties to copy onto the entity.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 1, [0]);
		this.cx = this.tx = Math.floor(x / TILESIZE);
		this.cy = this.ty = Math.floor(y / TILESIZE);
		this.update();
	}

	/**
	 * Centers the collision box on the drawn tile position and stands the piece on the
	 * floor below it - so whatever is on the gate rides along when its height changes.
	 *
	 * @override
	 */
	override update(): void {
		this.pos.x = (this.tx + 0.5) * TILESIZE - this.size.x / 2;
		this.pos.y = (this.ty + 0.5) * TILESIZE - this.size.y / 2;
		this.pos.z = this.world.getFloorHeight((this.tx + 0.5) * TILESIZE, (this.ty + 0.5) * TILESIZE) + this.hop;
		this.last.x = NaN; // Tweens move us: makes updateQuad() keep the sector for culling up to date
		this.currentAnim?.update();
		this.updateQuad();
	}
}

/**
 * @classdesc
 * The hero: a regular billboard sprite that carries a point light (`entity.light`).
 */
export class Hero extends Piece {
	override size = { x: 16, y: 16 };
	override scale = 1.7;
	override animSheet = heroSheet;
	override light = { r: 0.55, g: 0.6, b: 0.75, radius: 150 };

	/**
	 * Adds the walk animation to the idle one of every piece.
	 *
	 * @param x - Map position in pixels, anywhere inside the start tile.
	 * @param y - Map position in pixels, anywhere inside the start tile.
	 * @param settings - Optional. Properties to copy onto the entity.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('walk', 0.07, [0, 1]);
	}
}

/**
 * @classdesc
 * A crate: a real 3D block instead of a billboard, built from four Quads in a custom
 * `draw()`.
 *
 * Why an entity and not a raised floor tile (`world.setFloorHeight()`)? A tile can only
 * sink at the old place while it rises at the new one. An entity slides smoothly from
 * tile to tile, which reads much better as "pushing", can hop, keeps the rune or plate
 * below it intact and is tinted on its own. The level editing of the plugin is used
 * where it fits: for the gate and the pressure plate, see `PuzzleScene`.
 */
export class Crate extends Piece {
	override size = { x: CRATE_SIZE, y: CRATE_SIZE };
	// The sheet only makes init() create `tile`: entities without one are not put into
	// the sectors that are drawn. The sprite itself is never drawn, see draw().
	override animSheet = crateSheet;

	/** The faces: top, south, west, east. The camera never sees the north face or the bottom. */
	private readonly faces = [0, 1, 2, 3].map(() => new Quad(CRATE_SIZE, CRATE_HEIGHT));
	/** The color of the light map at the crate, as last passed to `setLight()`. */
	private readonly lit = { r: 1, g: 1, b: 1 };
	/** Tint for the state of the crate: on a rune, stuck in a corner or neither. */
	private glow: Color = { r: 1, g: 1, b: 1 };

	/**
	 * Gives the quads their texture and their fixed orientation.
	 *
	 * @param x - Map position in pixels, anywhere inside the tile.
	 * @param y - Map position in pixels, anywhere inside the tile.
	 * @param settings - Optional. Properties to copy onto the entity.
	 * @override
	 */
	override init(x: number, y: number, settings?: EntitySettings): void {
		const [top, , west, east] = this.faces;
		for (const quad of this.faces) { quad.texture = this.world.system.image('puzzle-crate'); }
		// An unrotated quad stands upright, facing south. Lay the top one flat ...
		top.setSize(CRATE_SIZE, CRATE_SIZE);
		top.setRotation(-Math.PI / 2, 0, 0);
		// ... and turn the sides by a quarter around the vertical axis
		west.setRotation(0, Math.PI / 2, 0);
		east.setRotation(0, Math.PI / 2, 0);
		super.init(x, y, settings);
	}

	/**
	 * Sets the state that is shown by the tint of the crate.
	 *
	 * @param onTarget - True while the crate covers a target rune.
	 * @param stuck - True if the crate can never be moved again and is not on a rune.
	 */
	setState(onTarget: boolean, stuck: boolean): void {
		this.glow = onTarget ? { r: 1.25, g: 1.15, b: 0.7 } : stuck ? { r: 1, g: 0.45, b: 0.4 } : { r: 1, g: 1, b: 1 };
		this.setLight(this.lit);
	}

	/**
	 * Tints the faces instead of the unused sprite: light map color x state x a fixed
	 * shade per face, which makes the block look lit from above.
	 *
	 * @param color - The color of the light map at the crate.
	 * @override
	 */
	override setLight(color: Color): void {
		const lit = this.lit, glow = this.glow;
		lit.r = color.r; lit.g = color.g; lit.b = color.b;
		this.faces.forEach((quad, i) => {
			const shade = i === 0 ? 1 : i === 1 ? 0.78 : 0.6;
			quad.setColor({ r: lit.r * glow.r * shade, g: lit.g * glow.g * shade, b: lit.b * glow.b * shade });
		});
	}

	/**
	 * Draws the block: positions the four quads around the entity and queues them.
	 * Quads use GL space: x = map x, y = height (the base floor is at -tilesize / 2),
	 * z = map y.
	 *
	 * @param renderer - The renderer to draw with.
	 * @override
	 */
	override draw(renderer: Renderer): void {
		const [top, south, west, east] = this.faces;
		const half = CRATE_SIZE / 2;
		const x = this.pos.x + half, z = this.pos.y + half;
		const bottom = this.pos.z - TILESIZE / 2, middle = bottom + CRATE_HEIGHT / 2;
		top.setPosition(x, bottom + CRATE_HEIGHT, z);
		south.setPosition(x, middle, z + half);
		west.setPosition(x - half, middle, z);
		east.setPosition(x + half, middle, z);
		for (const quad of this.faces) { renderer.pushQuad(quad); }
	}
}
