# API reference: plugin

The DioramaPlugin scene plugin (the main entry point) and its config type

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## DioramaPlugin

*class* - `src/plugin/DioramaPlugin.ts`

```ts
class DioramaPlugin extends Phaser.Plugins.ScenePlugin
```

Diorama for Phaser 4 (a port of the TwoPointFive engine) - a 3D viewport for tile based 2D game worlds.

Install it as a Scene Plugin:

```ts
new Phaser.Game({
    type: Phaser.WEBGL,
    plugins: { scene: [DioramaPlugin.config()] }
});
```

which is short for
`{ key: 'Diorama', plugin: DioramaPlugin, mapping: 'diorama' }`,
and call `this.diorama.setup()` in every scene that wants a 3D view. This
plugin is the equivalent of the original's `ig.system` additions: it owns
the renderer, the camera, the view and the world.

```ts
class Level extends Phaser.Scene {
    declare diorama: DioramaPlugin;

    preload(): void {
        this.load.image('tiles', 'tiles.png');
        this.load.tilemapTiledJSON('level1', 'level1.json');
    }

    create(): void {
        this.diorama.setup({ fov: 75 });
        this.diorama.loadLevel(levelFromTilemap(this.make.tilemap({ key: 'level1' })));
        this.diorama.camera.setPosition(96, 96, 0);
    }
}
```

Every scene has its own plugin instance with its own camera, world and
view. The renderer, the images, the fonts and the clock are shared by all
scenes of a game. The Phaser game has to use the WebGL renderer.

### DioramaPlugin.VERSION

```ts
static readonly VERSION = "1.1.0"
```

Version of the phaser-diorama package, as a semver string.

### DioramaPlugin.config

```ts
static config(mapping?: string, key?: string): {
	key: string;
	plugin: typeof DioramaPlugin;
	mapping: string;
}
```

The entry for the game config that installs the plugin:

```ts
plugins: { scene: [DioramaPlugin.config()] }
```

#### Parameters

- `mapping` - Optional. Name of the scene property the plugin is available as. Default `diorama`.
- `key` - Optional. The key the plugin is registered with in Phaser's Plugin Manager. Default `Diorama`.

**Returns:** The scene plugin entry: `{ key, plugin: DioramaPlugin, mapping }`.

### DioramaPlugin.hasWebGL

```ts
static hasWebGL(): boolean
```

Tests for WebGL support without creating a game, by requesting a
`webgl` (or `experimental-webgl`) context from a temporary canvas.

**Returns:** True if a WebGL context could be created; false if not, or if creating it threw an error (e.g. without a DOM).

### DioramaPlugin.scene

```ts
scene: Phaser.Scene
```

The Scene this plugin instance belongs to. Redeclared as non-null; it
is only unset once the plugin was destroyed.

### DioramaPlugin.renderer

```ts
renderer: Renderer
```

The Diorama renderer. It is shared by all scenes of the game and
draws with the WebGL context of Phaser. Undefined before the first
`setup()`.

### DioramaPlugin.camera

```ts
camera: PerspectiveCamera
```

The 3D camera the world is drawn with. Created by `setup()`; undefined
before the first `setup()`.

### DioramaPlugin.world

```ts
world: World
```

The World of this scene: the level, its entities, the sky and the HUD.
A new, empty World is created by every `setup()`; undefined before the
first `setup()`.

### DioramaPlugin.view

```ts
view: View3D
```

The Game Object that displays the 3D view. It is created and added to
the scene by `setup()`, with a scroll factor of 0, and destroyed when
the scene shuts down. Undefined before the first `setup()`.

### DioramaPlugin.fov

```ts
fov: number
```

Vertical field of view in degrees. Call `resize()` after changing it.
In stereo mode the field of view of the StereoSettings is used instead.

**Default:** `75`

### DioramaPlugin.width

```ts
width: number
```

Logical width of the view, in pixels of the Phaser game. Read only;
change it with `resize()`.

**Default:** `0`

### DioramaPlugin.height

```ts
height: number
```

Logical height of the view, in pixels of the Phaser game. Read only;
change it with `resize()`.

**Default:** `0`

### DioramaPlugin.resolution

```ts
resolution: number
```

Render target pixels per logical pixel of the view. Read only; change
it with `resize()`.

**Default:** `1`

### DioramaPlugin.mouseDelta

```ts
readonly mouseDelta: {
	x: number;
	y: number;
}
```

Mouse movement since the last frame while the pointer is locked, in
pixels: positive x is to the right, positive y is down. It is reset to
0 after every update of the scene, so read it in the scene's `update()`
or in the update of an entity.

### DioramaPlugin.autoUpdate

```ts
autoUpdate: boolean
```

If true the world is updated automatically before the scene's update().
Set it to false to call `world.update()` yourself.

**Default:** `true`

### DioramaPlugin.paused

```ts
paused: boolean
```

Skips the automatic world update while true. The world is still drawn,
and the clock (`tick`, timers and animations) keeps running. It is
reset to false when the scene shuts down.

**Default:** `false`

### DioramaPlugin.drawCallback

```ts
drawCallback: ((renderer: Renderer) => void) | null
```

Replaces the default frame drawing (world + HUD), e.g. to show a
LoadingScreen or a title screen. Set to null to draw the world again.
The callback is called once per rendered frame (once per eye in stereo
mode) and has to clear the view itself. It is reset to null when the
scene shuts down.

**Default:** `null`

### DioramaPlugin.tick

```ts
get tick(): number
```

Seconds elapsed since the last frame, capped at `Timer.maxStep` and
scaled by `Timer.timeScale` and the scene's `time.timeScale`. It is the same for all scenes of the game
and 0 before the first `setup()`.

### DioramaPlugin.isFullscreen

```ts
get isFullscreen(): boolean
```

Whether the game is currently in fullscreen mode, according to
Phaser's Scale Manager.

### DioramaPlugin.hasMouseLock

```ts
get hasMouseLock(): boolean
```

Whether the mouse pointer is currently locked to the game. False if
the mouse input of the scene is not available.

### DioramaPlugin.stereoMode

```ts
get stereoMode(): boolean
```

Whether side by side stereo rendering is active, see `setStereoMode()`.
The stereo mode belongs to the renderer and is therefore shared by all
scenes of the game. False before the first `setup()`.

### DioramaPlugin.isReady

```ts
get isReady(): boolean
```

True between `setup()` and the shutdown of the scene.

### DioramaPlugin.boot

*internal*

```ts
boot(): void
```

Called by Phaser once, when the scene boots. Makes sure the plugin is
destroyed together with its scene.

### DioramaPlugin.destroy

```ts
destroy(): void
```

Called when the scene is destroyed. Tears down the view like a shutdown
of the scene does and releases the references of the plugin to its
scene. Does nothing if the plugin was destroyed already.

### DioramaPlugin.setup

```ts
setup(config?: DioramaConfig): this
```

Creates the renderer, camera, world and view for this scene. Call it
in the scene's `create()` (or `preload()`); everything is torn down
again when the scene shuts down. Safe to call more than once: later
calls (and their config) are ignored until the scene has restarted.

The view is added to the display list of the scene at the top left
corner, with a scroll factor of 0. While the scene runs, the world is
updated before every scene update (see `autoUpdate` and `paused`), the
mouse movement is collected in `mouseDelta`, the view follows the game
size (if `autoResize` is on) and the pointer lock is requested whenever
the game enters fullscreen mode.

#### Parameters

- `config` - Optional. Size, resolution, field of view and other settings of the view. Default `{}`.

**Returns:** This plugin instance.

**Throws:** Error if the game does not use the WebGL renderer.

### DioramaPlugin.resolveSheet

```ts
resolveSheet(sheet: AnimationSheet): AnimationSheet
```

Resolves an atlas sheet (`AnimationSheet.atlas()`): looks up its frames in the
Phaser texture and stores their rectangles and trim offsets on the sheet. Entities
call this for their `animSheet` on first use.

#### Parameters

- `sheet` - The atlas sheet to resolve.

**Returns:** The sheet.

**Throws:** If the texture or one of the frames does not exist, or a frame is rotated.

### DioramaPlugin.sheet

```ts
sheet(key: string): AnimationSheet
```

Returns an atlas sheet with all frames of a Phaser texture. The sheet is cached per
game and dropped when the texture is removed.

#### Parameters

- `key` - Phaser texture key.

**Returns:** The resolved sheet.

### DioramaPlugin.animation

```ts
animation(key: string): PhaserAnimationData
```

Converts an animation of Phaser's Animation Manager into the form entities use.
`Entity.addAnimFromPhaser()` is the usual way to call this.

#### Parameters

- `key` - Key of the Phaser animation (`this.anims.create({ key, ... })`).

**Returns:** The sheet, frame sequence and timing of the animation.

**Throws:** If the animation does not exist, has no frames or uses several textures.

### DioramaPlugin.resize

```ts
resize(width: number, height: number, resolution?: number): void
```

Resizes the view (logical size) and its render target, and updates the
projection of the camera with the current `fov` and the new aspect
ratio. The render target gets `width * resolution` by
`height * resolution` pixels and is only recreated if that size has
changed. Only available after `setup()`.

#### Parameters

- `width` - Logical width of the view, in pixels of the Phaser game.
- `height` - Logical height of the view, in pixels of the Phaser game.
- `resolution` - Optional. Render target pixels per logical pixel. Default is the current `resolution`.

### DioramaPlugin.horizontalFov

```ts
horizontalFov(): number
```

Calculates the horizontal field of view from the vertical `fov` and the
aspect ratio of the camera. In stereo mode it is the `viewportFov` of
the StereoSettings (the field of view of one eye) instead.

**Returns:** The horizontal field of view in degrees.

### DioramaPlugin.cullFov

```ts
cullFov(): number
```

Calculates the field of view that is used for sector culling. It is the
horizontal field of view, widened by twice the sum of the absolute
pitch and roll of the camera, because a tilted view sees more of the
map to its sides.

**Returns:** The field of view for culling, in radians.

### DioramaPlugin.worldToScreen

```ts
worldToScreen(x: number, y: number, height?: number, out?: {
	x: number;
	y: number;
}): {
	x: number;
	y: number;
} | null
```

The inverse of `screenToWorld()`: finds where a point of the world is shown in the
view, e.g. to place a Phaser Game Object (a label, a health bar, floating text)
over an entity. Stereo rendering is not taken into account.

```ts
const p = this.diorama.worldToScreen(enemy.pos.x + 8, enemy.pos.y + 8, enemy.pos.z + 40);
label.setVisible(!!p);
if (p) { label.setPosition(p.x, p.y); }
```

#### Parameters

- `x` - Map x of the point, in pixels.
- `y` - Map y of the point, in pixels.
- `height` - Height of the point above the base floor, in world units. Default 0.
- `out` - Optional. Object to store the result in.

**Returns:** The position inside the view, in logical pixels from its top left corner (it may lie outside of the view), or null if the point is behind the camera.

### DioramaPlugin.screenToWorld

```ts
screenToWorld(viewX: number, viewY: number, height?: number, out?: {
	x: number;
	y: number;
}): {
	x: number;
	y: number;
} | null
```

Picking: finds the point on the map that is shown at a position of the
view (e.g. the mouse pointer), at the given height above the base
floor. Returns null if the view ray never gets there.

The ray is calculated from the position, rotation, field of view and
aspect ratio of the camera and the logical size of the view. Walls and
the height map of the level are not taken into account, and neither is
stereo mode.

```ts
const pointer = this.input.activePointer;
const hit = this.diorama.screenToWorld(pointer.x, pointer.y);
```

#### Parameters

- `viewX` - Horizontal position inside the view, in logical pixels from its top left corner.
- `viewY` - Vertical position inside the view, in logical pixels from its top left corner.
- `height` - Optional. Height of the horizontal plane to hit, in world units above the base floor. Default 0.
- `out` - Optional. The object the result is written to. Default is a new object.

**Returns:** `out` with the map position (x/y in pixels on the 2D map) of the hit, or null if the ray is parallel to the plane or points away from it. `out` is not modified in that case.

### DioramaPlugin.setStereoMode

```ts
setStereoMode(on: boolean, settings?: StereoSettings): StereoSettings | null
```

Switches side by side stereo rendering on or off. Pass your own
StereoSettings to configure eye separation, fov and head tracking.
The stereo mode is a setting of the renderer and therefore applies to
all scenes of the game. Only available after `setup()`.

#### Parameters

- `on` - True to switch stereo rendering on, false to switch it off.
- `settings` - Optional. The settings to use when switching on. Default is the settings that are already active, or else new StereoSettings.

**Returns:** The active StereoSettings, or null if stereo rendering was switched off.

### DioramaPlugin.requestFullscreen

```ts
requestFullscreen(): void
```

Asks Phaser's Scale Manager to enter fullscreen mode, unless the game
is in fullscreen mode already. Browsers only allow this in response to
a user gesture, such as a click or a key press. Once fullscreen mode is
entered the pointer lock is requested, too.

### DioramaPlugin.requestMouseLock

```ts
requestMouseLock(): void
```

Asks the browser to lock the mouse pointer to the game, so that mouse
movement is reported in `mouseDelta`. Browsers only allow this in
response to a user gesture. Does nothing if the mouse input of the
scene is not available. It is also called automatically when the game
enters fullscreen mode.

### DioramaPlugin.image

```ts
image(key: string): DioramaImage
```

Returns the diorama image for a Phaser texture key. Images are cached per
game and dropped when the Phaser texture is removed. After drawing
into a canvas texture call `diorama.image(key).refresh()`.

The image is created from the source image of the whole texture; the
frames of the Phaser texture are not used.

#### Parameters

- `key` - The key of a loaded Phaser texture.

**Returns:** The image for the texture; the same object for every call with this key.

**Throws:** Error if `setup()` was not called in this scene, or if there is no texture with this key.

### DioramaPlugin.releaseImage

```ts
releaseImage(key: string): void
```

Drops a cached image and frees its GL texture, e.g. after removing the
Phaser texture. The font that is cached under the same key, if any, is
dropped as well. Objects that still use the image keep working: its
texture is uploaded again when it is drawn the next time. Does nothing
for unknown keys.

#### Parameters

- `key` - The Phaser texture key the image was requested with.

### DioramaPlugin.font

```ts
font(key: string): Font
```

Returns a HUD font for a bitmap font loaded with Phaser
(`this.load.bitmapFont()`), or a font that was created with
`createCanvasFont()` under this key. Fonts are cached per game.

#### Parameters

- `key` - The key of the bitmap font in Phaser's cache, or of a canvas font.

**Returns:** The font; the same object for every call with this key.

**Throws:** Error if `setup()` was not called in this scene, or if there is neither a cached font nor a loaded bitmap font with this key.

### DioramaPlugin.createCanvasFont

```ts
createCanvasFont(key: string, options?: CanvasFontOptions): Font
```

Creates a HUD font from a web/system font; later available through
`font(key)`. The glyphs are rendered into a canvas with
`Font.fromCanvas()`. A font that is already cached under this key is
replaced.

```ts
const font = this.diorama.createCanvasFont('hud', { fontFamily: 'Arial', fontSize: 16 });
```

#### Parameters

- `key` - The key of the font, also used as the key of its image.
- `options` - Optional. Font family, size, colors and characters. See CanvasFontOptions for the defaults.

**Returns:** The new font.

**Throws:** Error if `setup()` was not called in this scene.

### DioramaPlugin.loadLevel

```ts
loadLevel(data: LevelData): void
```

Loads a level into the world, replacing the current one. Shortcut for
`world.loadLevel()`. Only available after `setup()`.

#### Parameters

- `data` - The level data, e.g. from `levelFromTilemap()` or a Weltmeister level.

### DioramaPlugin.renderFrame

*internal*

```ts
renderFrame(phaserRenderer: WebGLRenderer, drawingContext: Phaser.Renderer.WebGL.DrawingContext): void
```

Renders the 3D frame into the view's framebuffer. Called by the View3D
while Phaser renders the display list.

The frame is rendered at most once per game frame, even if the view is
drawn by several Phaser cameras. Phaser's batch is flushed and its GL
state is handed over before the frame is drawn through `drawCallback`
(or the world, if there is none), and restored afterwards. Does nothing
if the view has no framebuffer.

#### Parameters

- `phaserRenderer` - The Phaser WebGL renderer.
- `drawingContext` - The drawing context Phaser is currently rendering with.

## DioramaConfig

*interface* - `src/plugin/DioramaPlugin.ts`

```ts
interface DioramaConfig
```

The configuration of a 3D view, passed to `DioramaPlugin.setup()`. All
members are optional.

### DioramaConfig.width

```ts
width?: number
```

Logical width of the 3D view, in pixels of the Phaser game. Default: the game width.

### DioramaConfig.height

```ts
height?: number
```

Logical height of the 3D view, in pixels of the Phaser game. Default: the game height.

### DioramaConfig.resolution

```ts
resolution?: number
```

Render target pixels per logical pixel. Use values below 1 for a
chunky retro look (and less fill rate), or window.devicePixelRatio for
crisp rendering on high-dpi screens. Default: 1

### DioramaConfig.fov

```ts
fov?: number
```

Vertical field of view in degrees. Default: 75

### DioramaConfig.near

```ts
near?: number
```

Distance of the near clipping plane from the camera, in world units. Default: 1

### DioramaConfig.far

```ts
far?: number
```

Distance of the far clipping plane from the camera, in world units. Default: 10000

### DioramaConfig.smooth

```ts
smooth?: boolean
```

Smooth (linear) instead of pixelated scaling of the view. Default: false

### DioramaConfig.autoResize

```ts
autoResize?: boolean
```

Follow the game size when the Scale Manager resizes. Default: true, unless a
`width` or `height` is given.

### DioramaConfig.depth

```ts
depth?: number
```

Display list depth of the view. Default: -1000

### DioramaConfig.bufferSize

```ts
bufferSize?: number
```

Capacity of the dynamic quad batch, in quads. The renderer is shared by all
scenes of a game, so only the value of the first `setup()` call of the game
is used. Default: 2048

## PhaserAnimationData

*interface* - `src/plugin/DioramaPlugin.ts`

```ts
interface PhaserAnimationData
```

A Phaser animation in the form entities use, as returned by `DioramaPlugin.animation()`.

### PhaserAnimationData.sheet

```ts
sheet: AnimationSheet
```

An atlas sheet with all frames of the animation's texture.

### PhaserAnimationData.frameNames

```ts
frameNames: (string | number)[]
```

Phaser frame name of each step of the animation.

### PhaserAnimationData.sequence

```ts
sequence: number[]
```

Frame number on `sheet` of each step of the animation.

### PhaserAnimationData.frameTime

```ts
frameTime: number
```

Seconds per frame.

### PhaserAnimationData.stop

```ts
stop: boolean
```

True if the animation plays once and stops on its last frame (`repeat` is not -1).

## VERSION

*constant* - `src/const.ts`

```ts
const VERSION = "1.1.0"
```

Version of the phaser-diorama package, as a semver string. It is kept in sync with
package.json by a test and is also available as `DioramaPlugin.VERSION`.
