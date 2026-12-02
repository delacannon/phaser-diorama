import type * as Phaser from 'phaser';
import { Quad } from '../renderer/Quad.js';
import type { Renderer } from '../renderer/Renderer.js';
import { DioramaImage } from '../renderer/DioramaImage.js';

/**
 * The position and metrics of one glyph of a bitmap font, in pixels of the font
 * image. The members are the ones of the characters in Phaser's BitmapFontData.
 *
 * @since 1.0.0
 */
export interface FontChar {
	/** Left edge of the glyph in the font image, in pixels. */
	x: number;
	/** Top edge of the glyph in the font image, in pixels. */
	y: number;
	/** Width of the glyph in pixels. Glyphs with a width of 0 are not drawn. */
	width: number;
	/** Height of the glyph in pixels. Glyphs with a height of 0 are not drawn. */
	height: number;
	/** Horizontal offset from the current text position to the left edge of the glyph. */
	xOffset: number;
	/** Vertical offset from the top of the line to the top edge of the glyph. */
	yOffset: number;
	/** How far the text position moves to the right after this glyph, in pixels. */
	xAdvance: number;
}

/**
 * The subset of Phaser's BitmapFontData that is needed to draw text.
 *
 * @since 1.0.0
 */
export interface FontData {
	/** Height of one line of text, in pixels. */
	lineHeight: number;
	/** The glyphs of the font by character code (UTF-16 code unit). */
	chars: Record<number, FontChar>;
}

/**
 * Options for a font that is rendered from a web or system font, see
 * `Font.fromCanvas()` and `DioramaPlugin.createCanvasFont()`.
 *
 * @since 1.0.0
 */
export interface CanvasFontOptions {
	/** CSS font family. Default: monospace */
	fontFamily?: string;
	/** Font size in pixels. Default: 24 */
	fontSize?: number;
	/** CSS font weight/style prefix, e.g. 'bold'. */
	fontStyle?: string;
	/** Fill color, as a CSS color. Default: #fff */
	color?: string;
	/** Optional outline: its CSS color. Without it the glyphs have no outline. */
	stroke?: string;
	/** Width of the outline in pixels; only used if `stroke` is set. Default: 2 */
	strokeWidth?: number;
	/** Characters to include. Default: ASCII 32..126 */
	chars?: string;
}

/**
 * @classdesc
 * Bitmap font for the HUD. Each glyph is a Quad that is pushed to the
 * renderer, so text batches with everything else that uses the same texture.
 *
 * Fonts are created with `diorama.font(key)` from any bitmap font loaded with
 * Phaser (`this.load.bitmapFont()`), or with `diorama.createCanvasFont()` from a
 * regular web font.
 *
 * ```ts
 * const font = this.diorama.font('hud-font');
 * // inside the draw() of a Hud, after prepare():
 * font.draw('Health: 100', 8, 8);
 * font.draw('Game Over', hud.width / 2, 100, Font.ALIGN.CENTER);
 * ```
 *
 * @since 1.0.0
 */
export class Font {
	/**
	 * The values for the `align` parameter of `draw()`. They determine which
	 * point of each line is placed at the given x position: its left end
	 * (`LEFT`), its right end (`RIGHT`) or its center (`CENTER`).
	 *
	 * @since 1.0.0
	 */
	static readonly ALIGN = { LEFT: 0, RIGHT: 1, CENTER: 2 } as const;

	/**
	 * Additional space between two characters, in pixels. May be negative.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	letterSpacing = 0;

	/**
	 * Additional space between two lines of text, in pixels.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	lineSpacing = 0;

	/**
	 * Line height in pixels, taken from the `lineHeight` of the font data.
	 *
	 * @since 1.0.0
	 */
	readonly height: number;

	/**
	 * The quads of the glyphs that were drawn so far, by character code. Each
	 * quad is created when its character is drawn for the first time and is
	 * then reused for every occurrence of that character.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly quads: Record<number, Quad> = {};

	/**
	 * @param renderer - The renderer that the glyphs are pushed to by `draw()`.
	 * @param image - The image that contains all glyphs of the font.
	 * @param data - The line height and the glyph metrics of the font.
	 */
	constructor(
		private readonly renderer: Renderer,
		public readonly image: DioramaImage,
		public readonly data: FontData
	) {
		this.height = data.lineHeight;
	}

	/**
	 * Renders the glyphs of a web font into a texture and creates a Font from it.
	 *
	 * The glyphs are drawn into a new Phaser canvas texture, in rows of at most 1024 pixels.
	 * The line height of the font is 1.25 times the font size (rounded up)
	 * plus twice the outline width. The font has to be available to the
	 * browser already (e.g. a loaded web font), otherwise the fallback font
	 * of the browser is rendered. The created Font is not registered with
	 * the plugin; use `diorama.createCanvasFont()` to have it available through
	 * `diorama.font(key)`.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer that the font draws with.
	 * @param textures - The Texture Manager of the game (`scene.textures`); the glyphs are
	 * drawn into a new Phaser `CanvasTexture` in it.
	 * @param key - The key of that canvas texture and of the font's DioramaImage. An
	 * existing texture with this key is replaced.
	 * @param options - Optional. Font family, size, colors and characters. Default `{}`.
	 *
	 * @returns The new Font.
	 */
	static fromCanvas(
		renderer: Renderer, textures: Phaser.Textures.TextureManager, key: string, options: CanvasFontOptions = {}
	): Font {
		const size = options.fontSize ?? 24;
		const strokeWidth = options.stroke ? options.strokeWidth ?? 2 : 0;
		const chars = options.chars ?? Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
		const cssFont = `${options.fontStyle ? options.fontStyle + ' ' : ''}${size}px ${options.fontFamily ?? 'monospace'}`;

		// The glyphs are drawn into a canvas texture of the game's Texture Manager
		if (textures.exists(key)) { textures.remove(key); }
		const texture = textures.createCanvas(key, 1, 1)!;
		let ctx = texture.getContext();
		ctx.font = cssFont;

		const pad = strokeWidth + 1;
		const lineHeight = Math.ceil(size * 1.25) + strokeWidth * 2;
		const widths = Array.from(chars, ch => Math.ceil(ctx.measureText(ch).width));

		// Lay the glyphs out in rows of at most 1024px
		const data: FontData = { lineHeight, chars: {} };
		let x = 0, y = 0, atlasWidth = 0;
		widths.forEach((w, i) => {
			const cellWidth = w + pad * 2;
			if (x + cellWidth > 1024) { x = 0; y += lineHeight + 1; }
			data.chars[chars.charCodeAt(i)] = {
				x, y, width: cellWidth, height: lineHeight, xOffset: -pad, yOffset: 0, xAdvance: w
			};
			x += cellWidth + 1;
			atlasWidth = Math.max(atlasWidth, x);
		});

		// Resizing a canvas resets its context
		texture.setSize(atlasWidth, y + lineHeight);
		ctx = texture.getContext();
		ctx.font = cssFont;
		ctx.textBaseline = 'middle';
		ctx.lineJoin = 'round';
		for (let i = 0; i < chars.length; i++) {
			const c = data.chars[chars.charCodeAt(i)];
			if (strokeWidth) {
				ctx.strokeStyle = options.stroke!;
				ctx.lineWidth = strokeWidth * 2;
				ctx.strokeText(chars[i], c.x + pad, c.y + lineHeight / 2);
			}
			ctx.fillStyle = options.color ?? '#fff';
			ctx.fillText(chars[i], c.x + pad, c.y + lineHeight / 2);
		}

		texture.refresh();
		return new Font(renderer, new DioramaImage(key, texture), data);
	}

	/**
	 * Measures the width of a text as `draw()` would draw it, taking
	 * `letterSpacing` into account. Characters that are not part of the font
	 * are ignored.
	 *
	 * @since 1.0.0
	 *
	 * @param text - The text; numbers are converted to a string. Lines are separated by \n.
	 *
	 * @returns The width of the widest line, in pixels.
	 */
	widthForString(text: string | number): number {
		const s = String(text);
		let max = 0, start = 0;
		for (let i = 0; i <= s.length; i++) {
			if (i === s.length || s.charCodeAt(i) === 10) {
				max = Math.max(max, this.widthForLine(s, start, i));
				start = i + 1;
			}
		}
		return max;
	}

	/**
	 * Measures the height of a text as `draw()` would draw it.
	 *
	 * @since 1.0.0
	 *
	 * @param text - The text; numbers are converted to a string. Lines are separated by \n.
	 *
	 * @returns The number of lines multiplied by `height + lineSpacing`, in pixels. The
	 * line spacing is included for the last line, too.
	 */
	heightForString(text: string | number): number {
		const s = String(text);
		let lines = 1;
		for (let i = 0; i < s.length; i++) {
			if (s.charCodeAt(i) === 10) { lines++; }
		}
		return lines * (this.height + this.lineSpacing);
	}

	/**
	 * Measures the width of one line: the sum of the advances of its
	 * characters plus the letter spacing between them (but not after the
	 * last one). Characters that are not part of the font are ignored.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param s - The string that contains the line.
	 * @param start - Index of the first character of the line.
	 * @param end - Index after the last character of the line.
	 *
	 * @returns The width in pixels; 0 if the sum is not positive.
	 */
	private widthForLine(s: string, start: number, end: number): number {
		const chars = this.data.chars;
		let width = 0;
		for (let i = start; i < end; i++) {
			const c = chars[s.charCodeAt(i)];
			if (c) { width += c.xAdvance + this.letterSpacing; }
		}
		return width > 0 ? width - this.letterSpacing : 0;
	}

	/**
	 * Draws text in HUD coordinates. Supports multiple lines separated by \n;
	 * each further line is drawn `height + lineSpacing` pixels below the
	 * previous one. Characters that are not part of the font are skipped.
	 *
	 * The glyph quads are pushed to the renderer with its current camera, so
	 * call this while a frame is being drawn and after the HUD camera was set
	 * (`Hud.prepare()`).
	 *
	 * @since 1.0.0
	 *
	 * @param text - The text; numbers are converted to a string.
	 * @param x - Horizontal position in HUD pixels: the left end, the right end or the
	 * center of each line, depending on `align`.
	 * @param y - Vertical position of the top of the first line, in HUD pixels (y points
	 * down).
	 * @param align - Optional. One of `Font.ALIGN`. Default `Font.ALIGN.LEFT`.
	 * @param alpha - Optional. Opacity of the text, 0..1. Default 1.
	 */
	draw(text: string | number, x: number, y: number, align: number = Font.ALIGN.LEFT, alpha = 1): void {
		const s = String(text);
		let start = 0;
		for (let i = 0; i <= s.length; i++) {
			if (i === s.length || s.charCodeAt(i) === 10) {
				this.drawLine(s, start, i, x, y, align, alpha);
				y += this.height + this.lineSpacing;
				start = i + 1;
			}
		}
	}

	/**
	 * Draws one line of text: positions the cached quad of every character
	 * and pushes it to the renderer.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param s - The string that contains the line.
	 * @param start - Index of the first character of the line.
	 * @param end - Index after the last character of the line.
	 * @param x - Horizontal anchor of the line in HUD pixels, see `align`.
	 * @param y - Top of the line in HUD pixels.
	 * @param align - One of `Font.ALIGN`.
	 * @param alpha - Opacity of the text, 0..1.
	 */
	private drawLine(s: string, start: number, end: number, x: number, y: number, align: number, alpha: number): void {
		if (align !== Font.ALIGN.LEFT) {
			const width = this.widthForLine(s, start, end);
			x -= align === Font.ALIGN.CENTER ? width / 2 : width;
		}

		const chars = this.data.chars;
		const renderer = this.renderer;
		for (let i = start; i < end; i++) {
			const code = s.charCodeAt(i);
			const c = chars[code];
			if (!c) { continue; }

			if (c.width > 0 && c.height > 0) {
				const q = this.quads[code] || (this.quads[code] = this.createQuad(c));
				if (q.color.a !== alpha) { q.setAlpha(alpha); }
				q.setPosition(x + c.xOffset + c.width / 2, y + c.yOffset + c.height / 2, 0);
				renderer.pushQuad(q);
			}
			x += c.xAdvance + this.letterSpacing;
		}
	}

	/**
	 * Creates the quad for a glyph: it has the size of the glyph in pixels,
	 * uses the font image as its texture and the area of the glyph as its UVs.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param c - The glyph.
	 *
	 * @returns The new quad.
	 */
	private createQuad(c: FontChar): Quad {
		const img = this.image;
		const q = new Quad(c.width, c.height, img);
		q.setUV(
			c.x / img.textureWidth, c.y / img.textureHeight,
			(c.x + c.width) / img.textureWidth, (c.y + c.height) / img.textureHeight
		);
		return q;
	}
}
