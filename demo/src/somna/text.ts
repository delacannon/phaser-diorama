import * as Phaser from 'phaser';
import { BH, BIG_KEY, BIG_SPACING, createLancerFont, PixelText } from '../lancer/font';

/**
 * The texts of "Somnambula" in pixel bitmap fonts (the 5x7 RetroFonts painted at
 * runtime by the Nova Lancer example): `DreamText` for the HUD, the dialog and the
 * banners, `PrismText` for the big titles, which shimmer through the rainbow.
 */

/** Characters of the game that the font lacks, mapped to ones it has. */
function toFont(value: string | string[]): string {
	const s = Array.isArray(value) ? value.join('\n') : value;
	return s.replace(/✦/g, '+').replace(/▮/g, '#').replace(/▯/g, '$');
}

/** Paints the fonts (once per game). */
export function createDreamFonts(scene: Phaser.Scene): void {
	createLancerFont(scene);
}

/**
 * @classdesc
 * Small pixel text with outline and shadow baked in; `setColor()` tints it.
 */
export class DreamText extends PixelText {
	/** @override */
	override setText(value: string | string[]): this {
		return super.setText(toFont(value));
	}

	/** @override Also takes short CSS colors ('#7ff'). */
	override setColor(color: string): this {
		const c = color.length === 4 ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}` : color;
		return super.setColor(c);
	}
}

/**
 * @classdesc
 * A big title in the bold glowing pixel font that shimmers like light through a prism:
 * every letter has its own hue, the hues flow along the line, a white shine sweeps
 * across, and the letters float on a slow wave.
 */
export class PrismText extends Phaser.GameObjects.DynamicBitmapText {
	/** Height of the wave, in font texels. */
	amp = 1.2;

	/**
	 * @param scene - The scene.
	 * @param x - Screen x.
	 * @param y - Screen y.
	 * @param base - Whole-number scale of the font texels, so the pixels stay crisp.
	 */
	constructor(scene: Phaser.Scene, x: number, y: number, readonly base: number) {
		super(scene, x, y, BIG_KEY, '', BH);
		this.setCenterAlign();
		this.setLetterSpacing(BIG_SPACING + 1);
		this.setLineSpacing(BIG_SPACING + 4);
		this.setScale(base);
		scene.add.existing(this);
		const hsv = Phaser.Display.Color.HSVToRGB;
		this.setDisplayCallback(d => {
			const t = scene.time.now / 1000, i = d.index;
			// Phaser counts the overlap of the last glyph in the width: re-center
			d.x += -(BIG_SPACING + 1) / 2;
			d.y += Math.sin(t * 2 - i * 0.45) * this.amp;
			const hue = (t * 0.18 + i * 0.07) % 1;
			const shine = Math.max(0, 1 - Math.abs(((t * 1.1) % 4) * 10 - 8 - i * 1.4) / 2.5);
			const top = hsv(hue, 0.35 * (1 - shine), 1) as Phaser.Types.Display.ColorObject;
			const bottom = hsv((hue + 0.12) % 1, 0.85 * (1 - shine * 0.7), 1) as Phaser.Types.Display.ColorObject;
			d.tint.topLeft = d.tint.topRight = top.color;
			d.tint.bottomLeft = d.tint.bottomRight = bottom.color;
			return d;
		});
	}

	/** @override Upper case (the font has no lower case letters). */
	override setText(value: string | string[]): this {
		return super.setText(toFont(value).toUpperCase());
	}
}
