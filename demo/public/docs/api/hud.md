# API reference: hud

The 2D overlay drawn by the diorama renderer (Hud), its bitmap Font and HudTile

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## Font

*class* - `src/hud/Font.ts`

```ts
class Font
```

Bitmap font for the HUD. Each glyph is a Quad that is pushed to the
renderer, so text batches with everything else that uses the same texture.

Fonts are created with `diorama.font(key)` from any bitmap font loaded with
Phaser (`this.load.bitmapFont()`), or with `diorama.createCanvasFont()` from a
regular web font.

```ts
const font = this.diorama.font('hud-font');
// inside the draw() of a Hud, after prepare():
font.draw('Health: 100', 8, 8);
font.draw('Game Over', hud.width / 2, 100, Font.ALIGN.CENTER);
```

### Font.image

```ts
readonly image: DioramaImage
```

The image that contains all glyphs of the font.

### Font.data

```ts
readonly data: FontData
```

The line height and the glyph metrics of the font.

### Font.ALIGN

```ts
static readonly ALIGN: {
	readonly LEFT: 0;
	readonly RIGHT: 1;
	readonly CENTER: 2;
}
```

The values for the `align` parameter of `draw()`. They determine which
point of each line is placed at the given x position: its left end
(`LEFT`), its right end (`RIGHT`) or its center (`CENTER`).

### Font.letterSpacing

```ts
letterSpacing: number
```

Additional space between two characters, in pixels. May be negative.

**Default:** `0`

### Font.lineSpacing

```ts
lineSpacing: number
```

Additional space between two lines of text, in pixels.

**Default:** `0`

### Font.height

```ts
readonly height: number
```

Line height in pixels, taken from the `lineHeight` of the font data.

### Font.constructor

```ts
new Font(renderer: Renderer, image: DioramaImage, data: FontData)
```

#### Parameters

- `renderer` - The renderer that the glyphs are pushed to by `draw()`.
- `image` - The image that contains all glyphs of the font.
- `data` - The line height and the glyph metrics of the font.

### Font.fromCanvas

```ts
static fromCanvas(renderer: Renderer, textures: Phaser.Textures.TextureManager, key: string, options?: CanvasFontOptions): Font
```

Renders the glyphs of a web font into a texture and creates a Font from it.

The glyphs are drawn into a new Phaser canvas texture, in rows of at most 1024 pixels.
The line height of the font is 1.25 times the font size (rounded up)
plus twice the outline width. The font has to be available to the
browser already (e.g. a loaded web font), otherwise the fallback font
of the browser is rendered. The created Font is not registered with
the plugin; use `diorama.createCanvasFont()` to have it available through
`diorama.font(key)`.

#### Parameters

- `renderer` - The renderer that the font draws with.
- `textures` - The Texture Manager of the game (`scene.textures`); the glyphs are drawn into a new Phaser `CanvasTexture` in it.
- `key` - The key of that canvas texture and of the font's DioramaImage. An existing texture with this key is replaced.
- `options` - Optional. Font family, size, colors and characters. Default `{}`.

**Returns:** The new Font.

### Font.widthForString

```ts
widthForString(text: string | number): number
```

Measures the width of a text as `draw()` would draw it, taking
`letterSpacing` into account. Characters that are not part of the font
are ignored.

#### Parameters

- `text` - The text; numbers are converted to a string. Lines are separated by \n.

**Returns:** The width of the widest line, in pixels.

### Font.heightForString

```ts
heightForString(text: string | number): number
```

Measures the height of a text as `draw()` would draw it.

#### Parameters

- `text` - The text; numbers are converted to a string. Lines are separated by \n.

**Returns:** The number of lines multiplied by `height + lineSpacing`, in pixels. The line spacing is included for the last line, too.

### Font.draw

```ts
draw(text: string | number, x: number, y: number, align?: number, alpha?: number): void
```

Draws text in HUD coordinates. Supports multiple lines separated by \n;
each further line is drawn `height + lineSpacing` pixels below the
previous one. Characters that are not part of the font are skipped.

The glyph quads are pushed to the renderer with its current camera, so
call this while a frame is being drawn and after the HUD camera was set
(`Hud.prepare()`).

#### Parameters

- `text` - The text; numbers are converted to a string.
- `x` - Horizontal position in HUD pixels: the left end, the right end or the center of each line, depending on `align`.
- `y` - Vertical position of the top of the first line, in HUD pixels (y points down).
- `align` - Optional. One of `Font.ALIGN`. Default `Font.ALIGN.LEFT`.
- `alpha` - Optional. Opacity of the text, 0..1. Default 1.

## Hud

*class* - `src/hud/Hud.ts`

```ts
class Hud
```

A 2D overlay that is drawn on top of the 3D world, through the same
renderer. Subclass it, add your own HudTiles and text and override
`draw()`; call `prepare()` first and `drawDefault()` for the message,
the damage indicator and the screen fade.

(In Phaser you can of course also put regular Game Objects on top of the
3D view. Use this Hud if you want everything in one pass, or for stereo
rendering where the HUD has to float in 3D space.)

Assign an instance to `world.hud`; the World then calls its `draw()` at
the end of every frame, after the world was drawn. HUD coordinates are
pixels of the HUD's own size, with the origin in the top left corner and
y pointing down; the HUD is stretched over the whole view.

```ts
class MyHud extends Hud {
    override draw(): void {
        this.prepare();
        this.font?.draw('Health: 100', 8, 8);
        this.drawDefault();
    }
}

this.diorama.world.hud = new MyHud(this.diorama, 640, 480, { font: this.diorama.font('hud-font') });
```

### Hud.system

```ts
readonly system: DioramaPlugin
```

The DioramaPlugin whose renderer the HUD draws with.

### Hud.width

```ts
readonly width: number
```

Width of the HUD coordinate space, in HUD pixels.

### Hud.height

```ts
readonly height: number
```

Height of the HUD coordinate space, in HUD pixels.

### Hud.TIME

```ts
static readonly TIME: {
	readonly DEFAULT: 2;
	readonly PERMANENT: -1;
}
```

Display times for `showMessage()`, in seconds: `DEFAULT` (2 seconds)
and `PERMANENT` (-1), which keeps the message until it is replaced or
hidden.

### Hud.camera

```ts
readonly camera: OrthoCamera
```

The 2D camera of the HUD. It spans `width` x `height` HUD pixels with
the origin in the top left corner and is set by `prepare()`.

### Hud.font

```ts
font: Font | null
```

The font the message is drawn with. No message is drawn while it is null.

**Default:** `null`

### Hud.damageIndicatorImage

```ts
damageIndicatorImage: DioramaImage | null
```

The image of the damage indicator, or null if none was given to the
constructor.

**Default:** `null`

### Hud.damageIndicator

```ts
damageIndicator: HudTile | null
```

The tile that shows the whole damage indicator image, or null if no
image was given to the constructor. It is drawn by `drawDefault()`
while `damageTimer` is running.

**Default:** `null`

### Hud.damageTimer

```ts
damageTimer: Timer | null
```

The timer of the damage indicator, started by `showDamageIndicator()`.
The seconds it has left are used as the opacity of the indicator. It is
null while the indicator is not shown.

**Default:** `null`

### Hud.fadeScreen

```ts
readonly fadeScreen: Quad
```

A quad that covers the whole HUD. It is drawn by `drawDefault()` for
`flash()` and `fadeToWhite`, which both set its color and alpha.

### Hud.fadeToWhite

```ts
fadeToWhite: number
```

Fades the whole screen to white: 0 is no fade, 1 is completely white.
Values above 1 are treated as 1. The fade is drawn by `drawDefault()`
on top of everything else it draws, and stays until this is set back
to 0.

**Default:** `0`

### Hud.message

```ts
message: string | null
```

The message that is currently shown, or null if there is none. Set it
with `showMessage()`.

**Default:** `null`

### Hud.messageTimer

```ts
messageTimer: Timer | null
```

The timer after which the message is hidden. It is null if there is no
message or if the message is permanent.

**Default:** `null`

### Hud.constructor

```ts
new Hud(system: DioramaPlugin, width: number, height: number, options?: {
	font?: Font;
	damageIndicatorImage?: DioramaImage;
})
```

#### Parameters

- `system` - The DioramaPlugin whose renderer the HUD draws with.
- `width` - Width of the HUD coordinate space, in HUD pixels.
- `height` - Height of the HUD coordinate space, in HUD pixels.
- `options` - Optional. `font` is the font for the message; `damageIndicatorImage` is an image that is shown as a whole by `showDamageIndicator()`. Default `{}`.

### Hud.showMessage

```ts
showMessage(text: string | null, time?: number): void
```

Shows a message, replacing the current one. It is drawn by
`drawDefault()` with `font`, centered horizontally at a third of the
height of the HUD, and hidden again after `time` seconds.

#### Parameters

- `text` - The message. Pass null (or an empty string) to hide the current one.
- `time` - Optional. How long the message is shown, in seconds of the game clock; `Hud.TIME.PERMANENT` to keep it. Default `Hud.TIME.DEFAULT` (2).

### Hud.showDamageIndicator

```ts
showDamageIndicator(x: number, y: number, initialAlpha?: number): void
```

Shows the damage indicator image at the given position and lets it
fade out. The opacity decreases by 1 per second, so `initialAlpha` is
both the opacity it starts with and the number of seconds until it is
gone. Does nothing if the HUD has no damage indicator image.

#### Parameters

- `x` - Left edge of the indicator, in HUD pixels.
- `y` - Top edge of the indicator, in HUD pixels.
- `initialAlpha` - Optional. Starting opacity and duration in seconds; the opacity is clamped to 1 while more than a second is left. Default 1.

### Hud.flash

```ts
flash(color?: number, duration?: number, alpha?: number): void
```

Flashes the whole screen in a color that fades out linearly over
`duration` seconds. A new flash replaces the current one. The flash is
drawn by `drawDefault()`.

#### Parameters

- `color` - Optional. The color as 0xRRGGBB. Default 0xffffff.
- `duration` - Optional. Duration of the flash in seconds. Default 0.3.
- `alpha` - Optional. Opacity at the start of the flash, 0..1. Default 0.6.

### Hud.prepare

```ts
prepare(): void
```

Sets the 2D camera of the HUD as the camera of the renderer, so that
everything that is drawn afterwards uses HUD coordinates. Call it first
in `draw()`.

### Hud.drawDefault

```ts
drawDefault(): void
```

Draws the built-in elements of the HUD, in this order: the message, the
damage indicator, the flash and the fade to white. It also hides the
message once its time is up and ends the damage indicator and the flash
when their timers have run out. Call it in `draw()` after `prepare()`,
usually last so that the flash and the fade cover your own elements.

### Hud.draw

```ts
draw(): void
```

Draws the HUD. It is called by `World.draw()` once per frame (once per
eye in stereo mode) after the world was drawn. The default
implementation calls `prepare()` and `drawDefault()`; override it to
draw your own elements.

## HudTile

*class* - `src/hud/HudTile.ts`

```ts
class HudTile extends Tile
```

A Tile for the HUD: positioned by its top left corner in HUD pixels. It
shows one tile of an image (or the whole image, if the tile size is the
image size) at a scale of 1, i.e. one pixel of the image per HUD pixel.

Create the tiles in your Hud subclass and draw them in its `draw()`, after
`prepare()`:

```ts
const icon = new HudTile(this.diorama.image('icons'), 0, 16);
icon.setPosition(8, 8);
// in Hud.draw():
icon.draw(this.system.renderer);
```

### HudTile.constructor

```ts
new HudTile(image: DioramaImage, tile: number | undefined, tileWidth: number, tileHeight?: number)
```

#### Parameters

- `image` - The image (tileset) that contains the tile.
- `tile` - The 0-based number of the tile to show, counted row by row from the top left of the image. Default 0.
- `tileWidth` - Width of one tile, in pixels.
- `tileHeight` - Optional. Height of one tile, in pixels. Default `tileWidth`.

### HudTile.setTile

```ts
setTile(t: number): void
```

Sets the tile that is shown. Unlike `Tile.setTile()` the UVs are not
flipped vertically, because y points down in HUD space, and neither a
crop nor the spacing of images with expanded seams is taken into
account. Does nothing if `t` is the current tile.

#### Parameters

- `t` - The 0-based tile number, counted row by row from the top left of the image.

### HudTile.setPosition

```ts
setPosition(x: number, y: number): void
```

Moves the tile.

#### Parameters

- `x` - Left edge of the tile, in HUD pixels from the left edge of the HUD.
- `y` - Top edge of the tile, in HUD pixels from the top edge of the HUD.

### HudTile.setAlpha

```ts
setAlpha(a: number): void
```

Sets the opacity of the tile.

#### Parameters

- `a` - The opacity, from 0 (invisible) to 1 (opaque). Values outside of this range are clamped.

## CanvasFontOptions

*interface* - `src/hud/Font.ts`

```ts
interface CanvasFontOptions
```

Options for a font that is rendered from a web or system font, see
`Font.fromCanvas()` and `DioramaPlugin.createCanvasFont()`.

### CanvasFontOptions.fontFamily

```ts
fontFamily?: string
```

CSS font family. Default: monospace

### CanvasFontOptions.fontSize

```ts
fontSize?: number
```

Font size in pixels. Default: 24

### CanvasFontOptions.fontStyle

```ts
fontStyle?: string
```

CSS font weight/style prefix, e.g. 'bold'.

### CanvasFontOptions.color

```ts
color?: string
```

Fill color, as a CSS color. Default: #fff

### CanvasFontOptions.stroke

```ts
stroke?: string
```

Optional outline: its CSS color. Without it the glyphs have no outline.

### CanvasFontOptions.strokeWidth

```ts
strokeWidth?: number
```

Width of the outline in pixels; only used if `stroke` is set. Default: 2

### CanvasFontOptions.chars

```ts
chars?: string
```

Characters to include. Default: ASCII 32..126

## FontChar

*interface* - `src/hud/Font.ts`

```ts
interface FontChar
```

The position and metrics of one glyph of a bitmap font, in pixels of the font
image. The members are the ones of the characters in Phaser's BitmapFontData.

### FontChar.x

```ts
x: number
```

Left edge of the glyph in the font image, in pixels.

### FontChar.y

```ts
y: number
```

Top edge of the glyph in the font image, in pixels.

### FontChar.width

```ts
width: number
```

Width of the glyph in pixels. Glyphs with a width of 0 are not drawn.

### FontChar.height

```ts
height: number
```

Height of the glyph in pixels. Glyphs with a height of 0 are not drawn.

### FontChar.xOffset

```ts
xOffset: number
```

Horizontal offset from the current text position to the left edge of the glyph.

### FontChar.yOffset

```ts
yOffset: number
```

Vertical offset from the top of the line to the top edge of the glyph.

### FontChar.xAdvance

```ts
xAdvance: number
```

How far the text position moves to the right after this glyph, in pixels.

## FontData

*interface* - `src/hud/Font.ts`

```ts
interface FontData
```

The subset of Phaser's BitmapFontData that is needed to draw text.

### FontData.lineHeight

```ts
lineHeight: number
```

Height of one line of text, in pixels.

### FontData.chars

```ts
chars: Record<number, FontChar>
```

The glyphs of the font by character code (UTF-16 code unit).
