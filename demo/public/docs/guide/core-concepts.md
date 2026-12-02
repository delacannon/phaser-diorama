# Core concepts

A few ideas run through the whole plugin. This chapter explains the coordinate system, what the 3D view is from Phaser's point of view, the order in which the plugin updates things during a frame, the lifecycle of a scene that uses the plugin, and which state is shared by all scenes of a game.

## Coordinates

Game logic happens on the 2D map, exactly as in a 2D tile game:

- **Map x and map y** are positions on the tile map, in pixels. A tile of the level covers `tilesize` by `tilesize` pixels, and tile column `tx` starts at `tx * tilesize`. Map y grows downwards, as in every Phaser tilemap. In the 3D view, smaller map y is "north" and larger map x is "east"; the `STAIRS` constants use these names.
- **Height** is the distance above the base floor, in world units. A regular floor is at height 0, a regular ceiling at height `tilesize`. One world unit is as long as one map pixel, so a 64 pixel tile is a cube of 64 units.

Entities follow this scheme. `entity.pos.x` and `entity.pos.y` are the top left corner of the collision box on the map, `entity.size` is the size of that box in pixels, and `entity.pos.z` is the height of the entity's feet above the base floor. Its sprite is centred on the box and stands on `pos.z`.

Inside the renderer, positions are stored in GL space, where the second coordinate points up: a point is `[map x, up, map y]`. The camera position and the position of a raw `Quad` are in GL space, and in GL space the base floor lies half a tile below 0. That is why `camera.setPosition(x, y, 0)` puts the camera half a tile above the base floor, at the middle of a regular wall, which is a natural eye height. The functions that take a height for you, such as `diorama.screenToWorld()`, `diorama.worldToScreen()` and `world.getFloorHeight()`, all use heights above the base floor. The [Camera and picking](./camera.md) chapter has the details and the conversion.

Angles on the map follow `Math.atan2`: `entity.angleTo(other)` returns 0 for a target towards positive map x (east) and `Math.PI / 2` for one towards positive map y (south). The camera's yaw uses the convention of the original engine instead; how the two relate is shown in [Camera and picking](./camera.md#directions-and-angles).

## The view is a Phaser Image

`setup()` adds one Game Object to the scene: `diorama.view`, a `View3D`, which extends `Phaser.GameObjects.Image`. The plugin renders the 3D world into an offscreen framebuffer with its own depth buffer, and the view displays that framebuffer like any other texture. Its origin is the top left corner, its scroll factor is 0 and its depth is -1000 unless `setup()` was given another `depth`.

Because the view is a normal Image, everything Phaser can do with an Image applies. You can tint it, fade it, scale it, give it filters, move it into a container or show it through several Phaser cameras, and any Game Object with a higher depth is drawn in front of it. Health bars, minimaps, dialog boxes and touch controls are usually plain Phaser objects on top of the view. The 3D frame itself is rendered at most once per game frame, even when several Phaser cameras show the view.

The size of the view is its logical size in game pixels (`diorama.width`, `diorama.height`), and the render target has `resolution` times as many pixels. By default the view follows the game size when the Scale Manager resizes the game; pass a `width` or `height` to `setup()` to keep a fixed size, and use `diorama.resize()` to change it later.

## The update order

During every step of the game, the plugin does its work around your scene's `update()`:

1. **PRE_UPDATE of the scene.** The shared clock is advanced. `diorama.tick` now holds the duration of this frame in seconds, capped and scaled as described in [Time](./time.md), and `Timer` objects and animations see the new time.
2. **UPDATE of the scene.** The world is updated: every living entity's `update()` runs (entities spawned during this pass are updated in the same frame), then the entity versus entity checks and collisions are resolved, entities killed in this frame are removed from `world.entities` (and returned to their pool, if their class has one), and the tile animations of the level advance.
3. **The scene's own `update()` method.** At this point all entities have moved for this frame, so this is a good place to place the camera and to react to what happened.
4. **POST_UPDATE of the scene.** `diorama.mouseDelta` is reset to 0.
5. **Rendering.** When Phaser draws the display list and reaches the view, the plugin draws the frame: the sky, the visible parts of the level with their entities, and the engine HUD.

Two switches change step 2. Set `diorama.paused = true` to skip the world update while the world is still drawn and the clock keeps running, for example behind a menu. Set `diorama.autoUpdate = false` to call `diorama.world.update()` yourself, for example several times per frame or only every other frame.

Because the world updates before the scene's `update()`, a camera that follows the player should be positioned either in the scene's `update()` or at the end of the player's own `update()`, after `super.update()`. Both see the player's new position and are drawn in the same frame.

## The lifecycle of a scene

Call `this.diorama.setup()` in the scene's `create()`, or in `preload()` if you want to show a [loading screen](./hud.md#loading-screen). From then until the scene shuts down, `diorama.isReady` is true.

When the scene shuts down (because it is stopped, restarted or switched away from) or is destroyed, the plugin tears down what `setup()` created: it removes its event listeners, clears the level of the world (entities are removed without calling `kill()`), destroys the view and resets `drawCallback`, `paused` and `mouseDelta`. When the scene starts again, `create()` calls `setup()` again, which creates a fresh camera, a fresh `World` and a new view. Everything that was set on the old world, such as registered entity classes, `gravity`, the `sky` or the `hud`, has to be set again; doing all of this in `create()` keeps scene restarts working without extra code.

Before `setup()` the properties `camera`, `world`, `view` and `renderer` are undefined, and methods that need the plugin to be set up, such as `diorama.image()`, throw an error that says so.

## Shared and per-scene state

Each scene has its own plugin instance with its own camera, world and view, so several scenes can show different 3D views at the same time. Some things exist only once per Phaser game and are shared by all scenes:

- **The renderer**, `diorama.renderer`, with its settings: fog, palette, stereo mode, wireframe mode and `alphaTest`. A scene that changes the fog changes it for every scene. Set these in each scene's `create()` so that every scene shows what it expects, no matter which scene ran before.
- **Images and fonts.** `diorama.image(key)` and `diorama.font(key)` return the same object for the same key in every scene of the game.
- **The clock.** `diorama.tick`, `Timer.time` and therefore all timers and animations use one clock, which is advanced once per frame by whichever scene updates first.

## Images

The plugin draws with its own WebGL code, so it needs its own view of a texture. `diorama.image(key)` returns a `DioramaImage` for a texture of Phaser's Texture Manager, creating it on the first call. Levels, sprite sheets, the sky and fonts all call it for you; you only call it yourself for a `Sky`, a `HudTile` or a raw `Quad`.

A few rules follow from how images are made:

- The texture has to be loaded before the image is requested, otherwise `image()` throws. Request images in `create()`, or later.
- The image is made from the whole source image of the texture. Atlas frames are used only for entity sprites, by sheets made with `AnimationSheet.atlas()` and by Phaser animations; tilesets have to be plain images with the tiles in a grid.
- After drawing into a canvas texture, call `diorama.image(key).refresh()` so that the new pixels are uploaded.
- Removing or replacing a Phaser texture also drops the cached image and the fonts made from it. `diorama.releaseImage(key)` drops an image without removing the Phaser texture.
- Compressed textures and textures that exist only on the GPU can not be used, because the plugin needs the pixels (for example to read light map colors and to fix seams between tiles).

GPU textures are created through Phaser's renderer, which also restores them after a lost WebGL context; the plugin rebuilds its own buffers lazily after a restore.
