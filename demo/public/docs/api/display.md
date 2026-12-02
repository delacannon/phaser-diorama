# API reference: display

The View3D Game Object, the Sky panorama, the 3D LoadingScreen and the DebugOverlay

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## DebugOverlay

*class* - `src/display/DebugOverlay.ts`

```ts
class DebugOverlay
```

A small text overlay with renderer statistics (the equivalent of the
original's debug panel additions). It shows the frame rate, the draw calls
and quads of the last rendered frame, the number of sectors traversed by
the culling and the number of entities in the world. Wireframe rendering
and entity drawing can be toggled through `wireframe` and `drawEntities`.

The overlay is a regular Phaser Text Game Object that is added to the
plugin's scene. Create it after `this.diorama.setup()`:

```ts
const debug = new DebugOverlay(this.diorama);
debug.wireframe = true;
```

### DebugOverlay.text

```ts
readonly text: Phaser.GameObjects.Text
```

The Text Game Object that displays the statistics. It does not scroll with
the camera (scroll factor 0) and has a depth of 100000. Hide it
(`text.setVisible(false)`) to pause the updates of the overlay.

### DebugOverlay.constructor

```ts
new DebugOverlay(system: DioramaPlugin, x?: number, y?: number)
```

#### Parameters

- `system` - The DioramaPlugin of the scene; the text is added to its scene.
- `x` - Horizontal position of the text, in pixels of the Phaser game. Default 4.
- `y` - Vertical position of the text, in pixels of the Phaser game. Default 4.

### DebugOverlay.wireframe

```ts
get wireframe(): boolean
set wireframe(v: boolean)
```

Whether the renderer draws all quads as wireframes (lines) instead of
textured triangles. This reads and writes `renderer.wireframe`, which is
shared by all scenes of the game.

### DebugOverlay.drawEntities

```ts
get drawEntities(): boolean
set drawEntities(v: boolean)
```

Whether the entities of the visible sectors are drawn. This reads and
writes `world.culledSectors.drawEntitiesEnabled`. While no level is
loaded it reads as true and setting it has no effect; it is therefore
not carried over to the next level.

### DebugOverlay.destroy

```ts
destroy(): void
```

Destroys the text Game Object, which also removes the update listener
from the scene. The same happens when the text is destroyed in any
other way, e.g. when the scene shuts down.

## LoadingScreen

*class* - `src/display/LoadingScreen.ts`

```ts
class LoadingScreen
```

The 3D loading screen (the original `tpf.Loader`): a rotating block that
spins faster the further loading has progressed, and a progress bar.

It is drawn instead of the world while its `draw` function is assigned to
`diorama.drawCallback`. Set the callback to null again to show the world, e.g.
in the scene's create(). Drawing moves and rotates the camera of the
plugin, so position the camera again afterwards.

Usage, in a scene's preload():

```ts
const loading = new LoadingScreen(this.diorama.setup());
this.diorama.drawCallback = loading.draw;
this.load.on('progress', (v: number) => { loading.status = v; });
```

### LoadingScreen.status

```ts
status: number
```

Loading progress, from 0 (nothing loaded) to 1 (complete). It sets the
length of the progress bar and the speed of the rotation.

**Default:** `0`

### LoadingScreen.rotation

```ts
rotation: number
```

Current angle of the camera around the block, in radians. `draw`
advances it by `12 * status * status` radians per second.

**Default:** `0`

### LoadingScreen.barSize

```ts
barSize: {
	x: number;
	y: number;
}
```

Size of the complete progress bar in world units: `x` is its length,
`y` its thickness. For comparison, the block is 8 units wide and the
camera is 20 units away from it. The dark background of the bar is
created in the constructor, so later changes only affect the bar itself.

### LoadingScreen.constructor

```ts
new LoadingScreen(system: DioramaPlugin, blockImage?: DioramaImage)
```

#### Parameters

- `system` - The DioramaPlugin of the scene, as returned by `diorama.setup()`. Its camera and `tick` are used for drawing.
- `blockImage` - Optional. The image shown on each side of the block; it is scaled so that its width covers the 8 world units of a side. Default is a generated light gray block image.

### LoadingScreen.draw

```ts
readonly draw: (renderer: Renderer) => void
```

Draws one frame of the loading screen. This is a bound function; assign
it to `diorama.drawCallback`.

It advances `rotation`, clears the view to black, draws the block with
the camera circling around it and then the progress bar with a
stationary camera. Fog and the other world effects are switched off
while drawing and switched on again afterwards if fog was set. The
position and rotation of the plugin's camera are overwritten and not
restored.

#### Parameters

- `renderer` - The renderer to draw with, as passed to the draw callback.

## Sky

*class* - `src/display/Sky.ts`

```ts
class Sky
```

A panorama that is drawn behind the world, wherever there is no ceiling.
The image wraps around horizontally (360°) and scrolls with the camera's
yaw and pitch. It is not affected by fog or lights, but it is tinted by
`color`, e.g. to flash it together with the world.

Assign an instance to `world.sky` to use it; the World then draws it at
the start of every frame, right after clearing the view:

```ts
this.diorama.world.sky = new Sky(this.diorama.image('sky'));
```

### Sky.image

```ts
image: DioramaImage
```

The panorama image. It can be replaced at any time through the
`image` property.

### Sky.visibleHeight

```ts
visibleHeight: number
```

How much of the image height is visible at once, as a fraction (0..1)
of the image. The visible part is centered on the horizon (the vertical
middle of the image) when the camera looks straight ahead and moves
towards the top of the image when the camera looks up, until it reaches
the edge of the image.

**Default:** `0.6`

### Sky.repeat

```ts
repeat: number
```

How many times the image repeats around the full circle (360° of yaw).

**Default:** `1`

### Sky.color

```ts
readonly color: {
	r: number;
	g: number;
	b: number;
}
```

The color the image is multiplied with (a tint); r, g and b are floats from 0 to 1,
where 1 leaves the image unchanged. Change it to darken or tint the sky, e.g. to
fade between times of day.

### Sky.flash

```ts
readonly flash: {
	r: number;
	g: number;
	b: number;
}
```

Brightness added to `color` for the current frame. `World.draw()` sets it to the
current flash of the world (`world.flash()`), so that a tinted sky lights up with
it; the sum is limited to 1.

### Sky.constructor

```ts
new Sky(image: DioramaImage)
```

#### Parameters

- `image` - The panorama image. It can be replaced at any time through the `image` property.

### Sky.draw

```ts
draw(renderer: Renderer, camera: PerspectiveCamera, hfov: number): void
```

Draws the part of the panorama that is visible with the yaw and pitch of
the given camera, covering the whole view. This sets the camera of the
renderer to the internal 2D camera of the sky, so the caller has to set
its own camera again afterwards. It is called by `World.draw()` with fog
and lights switched off.

#### Parameters

- `renderer` - The renderer to draw with.
- `camera` - The 3D camera whose yaw (`rotation[1]`) and pitch (`rotation[0]`) select the visible part of the image.
- `hfov` - Horizontal field of view of the view, in radians. It determines how much of the image width is visible at once.

## View3D

*class* - `src/display/View3D.ts`

```ts
class View3D extends Phaser.GameObjects.Image
```

The Game Object that shows the 3D viewport.

The world is rendered into an offscreen framebuffer (with its own depth
buffer), which this Image then displays. Because it is a regular Phaser
Image you can position, scale, tint and fade it, put Game Objects in front
of it for a 2D HUD, apply camera effects and filters, and so on.

A View3D is created and added to the scene by `DioramaPlugin.setup()`
and is available as `this.diorama.view`; there is normally no need to create
one yourself. Its origin is the top left corner and its `type` is
`DioramaView`. The plugin sets its display size to the logical size
of the view and its render target to that size times the resolution.

### View3D.system

```ts
readonly system: DioramaPlugin
```

The DioramaPlugin that renders the 3D frame into this view.

### View3D.framebuffer

```ts
framebuffer: FramebufferWrapper | null
```

The framebuffer (color texture plus depth and stencil buffer) that the 3D
frame is rendered into. It is null until `setTargetSize()` was called and
after the view was destroyed.

**Default:** `null`

### View3D.targetWidth

```ts
targetWidth: number
```

Width of the render target, in pixels. 0 until `setTargetSize()` was called.

**Default:** `0`

### View3D.targetHeight

```ts
targetHeight: number
```

Height of the render target, in pixels. 0 until `setTargetSize()` was called.

**Default:** `0`

### View3D.constructor

```ts
new View3D(scene: Phaser.Scene, system: DioramaPlugin, smooth: boolean)
```

#### Parameters

- `scene` - The Scene this Game Object belongs to. It is not added to the display list automatically.
- `system` - The DioramaPlugin that renders the 3D frame into this view.
- `smooth` - Whether the render target is scaled with linear filtering (true) or with nearest neighbour filtering, i.e. pixelated (false).

### View3D.setTargetSize

```ts
setTargetSize(width: number, height: number): void
```

(Re)creates the render target with the given size in pixels. The size is
rounded to whole pixels and is at least 1 x 1. Nothing happens if a
render target of that size already exists; otherwise the old framebuffer
and its texture are released, a new texture and framebuffer are created
and the new texture is set as the texture of this Image. This does not
change the display size of the Image.

#### Parameters

- `width` - Width of the render target, in pixels.
- `height` - Height of the render target, in pixels.

**Throws:** Error if the texture for the render target could not be created.

### View3D.preDestroy

*internal*

```ts
protected preDestroy(): void
```

Releases the render target. Called by Phaser from GameObject.destroy().
