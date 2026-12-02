# HUD and fonts

A game needs text, bars, icons and menus on top of the 3D view. There are two ways to draw them: regular Phaser Game Objects in front of the view, or the engine `Hud`, which draws in the same render pass as the world. This chapter covers both, the fonts of the engine HUD, the loading screen and the debug overlay.

## Phaser Game Objects over the view

The view is a Phaser Image with a depth of -1000, so every Game Object you add to the scene with the default depth of 0 appears in front of it. Text, BitmapText, Graphics, Images, Containers, DOM elements and whole UI scenes all work as they do in any Phaser game, with Phaser's input, tweens and layout. For most games this is the simplest and most flexible choice.

```ts
create(): void {
	this.diorama.setup();
	// ...
	this.add.text(8, 8, 'Health 100', { fontFamily: 'monospace', fontSize: '16px' }).setScrollFactor(0);
	this.add.rectangle(8, 30, 100, 6, 0xff4060).setOrigin(0).setScrollFactor(0);
}
```

Use `diorama.worldToScreen()` to anchor such objects to points of the world, as described in [Camera and picking](./camera.md#from-the-map-to-the-screen). [Wisp Crypt](../../../crawler.html) draws its whole HUD with Phaser Text, [Wisp Siege](../../../defense.html) uses BitmapText, and [Wisp Hunt](../../../fps.html) puts a Phaser minimap next to the engine HUD.

## The engine HUD

`Hud` is a 2D overlay that the world draws at the end of every frame, after the level and its entities, with fog and the other world effects switched off. Use it when the HUD should be part of the 3D frame: in stereo mode, where the HUD has to be drawn once per eye, or when you want the palette mode to apply to the HUD too.

A `Hud` has its own coordinate space of `width` by `height` HUD pixels, with the origin in the top left corner and y pointing down, which is stretched over the whole view. A low HUD resolution therefore gives big, chunky pixels. Subclass it and override `draw()`:

```ts
class GameHud extends Hud {
	health = 3;
	score = 0;
	private readonly heart: HudTile;

	constructor(system: DioramaPlugin) {
		super(system, 320, 200, { font: system.font('pixel') });
		// Tile 0 of a sheet of 16 x 16 pixel icons
		this.heart = new HudTile(system.image('icons'), 0, 16);
	}

	override draw(): void {
		// Switch to the HUD's 2D camera first
		this.prepare();
		for (let i = 0; i < this.health; i++) {
			// The quad is copied when it is drawn, so one tile can be drawn several times
			this.heart.setPosition(8 + i * 18, 8);
			this.heart.draw(this.system.renderer);
		}
		this.font?.draw(`SCORE ${this.score}`, this.width - 8, 8, Font.ALIGN.RIGHT);
		// The message, the damage indicator, the flash and the fade, on top
		this.drawDefault();
	}
}

// In create(), after loading the fonts and images:
this.diorama.world.hud = new GameHud(this.diorama);
```

`prepare()` sets the HUD camera on the renderer, so it has to come first. `drawDefault()` draws the built-in elements:

- `showMessage(text, time)` shows a centred message at a third of the HUD height for `time` seconds (2 by default, `Hud.TIME.PERMANENT` keeps it). It needs a `font`.
- `showDamageIndicator(x, y, alpha)` shows the `damageIndicatorImage` given to the constructor at a position and fades it out by 1 per second.
- `flash(color, duration, alpha)` flashes the whole screen in a color that fades out.
- `fadeToWhite`, from 0 to 1, fades the screen to white until you set it back to 0.

`HudTile` shows one tile of an image at a scale of one image pixel per HUD pixel, positioned by its top left corner. Its tile numbers are 0-based, row by row from the top left. A tile the size of the whole image shows the whole image. For anything else, push your own `Quad` objects with `this.system.renderer.pushQuad()`; in HUD space a quad's position is the centre of the quad in HUD pixels, and a new quad's default texture mapping is the right way up.

The engine HUD of [Wisp Hunt](../../../fps.html) shows health, ammunition, the weapon sprite, a crosshair and damage indicators.

## Fonts

The engine HUD draws text with `Font` objects. A font is created in one of two ways, and both are cached per game under their key.

**From a Phaser bitmap font.** Load the font with Phaser, then ask the plugin for it:

```ts
// In preload():
this.load.bitmapFont('pixel', 'assets/pixel.png', 'assets/pixel.xml');
// In create(), after setup():
const font = this.diorama.font('pixel');
```

Any bitmap font Phaser can load works, including fonts created at runtime with Phaser's `RetroFont`; [Wisp Siege](../../../defense.html) draws every text of the game with generated bitmap fonts.

**From a web or system font.** `diorama.createCanvasFont(key, options)` renders the glyphs of a CSS font into a canvas texture. The font has to be loaded by the browser first, otherwise the browser's fallback font is rendered. `fontFamily` is inserted into a CSS font string as it is, so family names that contain spaces followed by digits or other special characters need quotes:

```ts
document.fonts.load('16px "Press Start 2P"').then(() => {
	const font = this.diorama.createCanvasFont('hud', {
		fontFamily: '"Press Start 2P"',
		fontSize: 16,
		color: '#ffffff',
		stroke: '#000000',
		strokeWidth: 2
	});
	hud.font = font;
});
```

The options and their defaults are listed in `CanvasFontOptions`: `fontFamily` (monospace), `fontSize` (24), `fontStyle`, `color` (white), `stroke` (no outline), `strokeWidth` (2) and `chars` (the printable ASCII characters). Creating a canvas font again under the same key replaces the old one; afterwards it is also available through `diorama.font(key)`.

`font.draw(text, x, y, align, alpha)` draws text; `x` is the left end, the right end or the centre of each line depending on `Font.ALIGN.LEFT`, `RIGHT` or `CENTER`, and `y` is the top of the first line. `\n` starts a new line. `letterSpacing` and `lineSpacing` add space, and `widthForString()` and `heightForString()` measure text, for example to draw a box behind it. Characters that are not in the font are skipped.

## Loading screen

`LoadingScreen` is the loading screen of the original engine: a spinning block that turns faster as loading progresses, and a progress bar. It is drawn instead of the world while its `draw` function is the plugin's `drawCallback`, so set up the plugin in `preload()`:

```ts
preload(): void {
	const loading = new LoadingScreen(this.diorama.setup());
	this.diorama.drawCallback = loading.draw;
	this.load.on('progress', (value: number) => { loading.status = value; });
	// ...this.load calls
}

create(): void {
	this.diorama.drawCallback = null;
	// The loading screen moved the camera; place it again
	this.diorama.camera.setPosition(96, 96, 0);
}
```

`drawCallback` can also show anything else instead of the world, such as a title screen drawn with the renderer. It is called once per rendered frame (once per eye in stereo mode), has to clear the view itself, and is reset to null when the scene shuts down.

## Debug overlay

`new DebugOverlay(diorama)` adds a small Phaser Text to the scene that shows the frame rate, the draw calls and quads of the last frame, the sectors visited by the culling and the number of entities. Its `wireframe` switch draws all quads as lines (a setting of the shared renderer), and `drawEntities` hides the entities of the current level. Destroy it with `destroy()`.
