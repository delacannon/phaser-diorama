import type { DioramaImage } from '../renderer/DioramaImage.js';

/**
 * One frame of an atlas sheet: where it sits in the texture and how it was trimmed.
 *
 * @since 1.0.0
 */
export interface SheetFrame {
	/** Left edge of the frame's pixels in the texture, in pixels. */
	x: number;
	/** Top edge of the frame's pixels in the texture, in pixels. */
	y: number;
	/** Width of the frame's pixels in the texture (after trimming), in pixels. */
	width: number;
	/** Height of the frame's pixels in the texture (after trimming), in pixels. */
	height: number;
	/** Height of the untrimmed frame, in pixels; the sprite stands on its lower edge. */
	realHeight: number;
	/**
	 * Horizontal offset of the center of the trimmed pixels from the center of the
	 * untrimmed frame, in pixels (positive = right). 0 for untrimmed frames.
	 */
	offsetX: number;
	/**
	 * Vertical offset of the center of the trimmed pixels from the center of the
	 * untrimmed frame, in pixels (positive = down). 0 for untrimmed frames.
	 */
	offsetY: number;
}

/**
 * @classdesc
 * Describes the frames of a sprite: a Phaser texture key plus either the size of one
 * frame of a regular grid, or the frames of a Phaser texture atlas. The image (and the
 * atlas frames) are resolved lazily through the Diorama plugin. Frames are numbered
 * from 0: row by row from the top left for a grid, in the given order for an atlas.
 *
 * Assign one to `Entity.animSheet` and add animations with `Entity.addAnim()`:
 *
 * ```ts
 * class Blob extends Entity {
 *     // A grid of 64x64 pixel frames
 *     override animSheet = new AnimationSheet('blob', 64, 64);
 * }
 *
 * class Knight extends Entity {
 *     // Frames of an atlas loaded with this.load.atlas('knight', ...), by name
 *     override animSheet = AnimationSheet.atlas('knight', ['idle', 'walk1', 'walk2']);
 * }
 * ```
 *
 * @since 1.0.0
 */
export class AnimationSheet {
	/**
	 * The texture of the sheet, or null until it has been resolved. `Entity.init()` sets
	 * it on first use by looking up `key` with the plugin's `image()` method.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	image: DioramaImage | null = null;

	/**
	 * For atlas sheets: the names of the Phaser texture frames to use, in frame number
	 * order, or null for all frames of the texture in the order Phaser lists them.
	 * Undefined for grid sheets.
	 *
	 * @since 1.0.0
	 */
	frameNames: readonly (string | number)[] | null | undefined = undefined;

	/**
	 * For atlas sheets: the resolved frames, by frame number. Null for grid sheets and
	 * until the plugin has resolved the sheet (`DioramaPlugin.resolveSheet()`).
	 *
	 * @default null
	 * @since 1.0.0
	 */
	frames: SheetFrame[] | null = null;

	/**
	 * Frame numbers by Phaser frame name; filled together with `frames`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly indexByName = new Map<string, number>();

	/**
	 * @param key - Phaser texture key of the sprite sheet image. The texture has to be
	 * loaded by the time the first entity that uses the sheet is initialized.
	 * @param width - Width of one frame, in pixels. For atlas sheets this is the untrimmed
	 * width of the first frame, set when the sheet is resolved.
	 * @param height - Height of one frame, in pixels. Default: `width`.
	 */
	constructor(
		public readonly key: string,
		public width: number,
		public height: number = width
	) {}

	/**
	 * Creates a sheet from the frames of a Phaser texture: an atlas
	 * (`this.load.atlas()`, `this.load.multiatlas()` with one image), a sprite sheet
	 * (`this.load.spritesheet()`) or frames added by hand. Frames may have different
	 * sizes and may be trimmed; rotated frames are not supported.
	 *
	 * The size of the entity's sprite is taken from the untrimmed size of the first
	 * frame.
	 *
	 * @since 1.0.0
	 *
	 * @param key - Phaser texture key.
	 * @param frameNames - Names of the frames to use; their order defines the frame
	 * numbers used by `Entity.addAnim()`. Default: all frames of the texture.
	 *
	 * @returns The new sheet. It is resolved when the first entity using it is created.
	 */
	static atlas(key: string, frameNames: readonly (string | number)[] | null = null): AnimationSheet {
		const sheet = new AnimationSheet(key, 0, 0);
		sheet.frameNames = frameNames;
		return sheet;
	}

	/**
	 * True for sheets made of atlas frames, false for regular grids.
	 *
	 * @since 1.0.0
	 */
	get isAtlas(): boolean {
		return this.frameNames !== undefined;
	}

	/**
	 * Sets the resolved frames of an atlas sheet. Called by the plugin.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param names - Phaser frame name of each frame.
	 * @param frames - The frames, in frame number order.
	 * @param width - Untrimmed width of the first frame, in pixels.
	 * @param height - Untrimmed height of the first frame, in pixels.
	 */
	setFrames(names: readonly (string | number)[], frames: SheetFrame[], width: number, height: number): void {
		this.frames = frames;
		this.width = width;
		this.height = height;
		this.indexByName.clear();
		names.forEach((name, i) => {
			if (!this.indexByName.has(String(name))) { this.indexByName.set(String(name), i); }
		});
	}

	/**
	 * Returns the frame number of a Phaser frame of a resolved atlas sheet.
	 *
	 * @since 1.0.0
	 *
	 * @param name - Phaser frame name (or index, for sprite sheets).
	 *
	 * @returns The frame number, or -1 if the sheet does not contain that frame.
	 */
	frameIndex(name: string | number): number {
		return this.indexByName.get(String(name)) ?? -1;
	}
}
