# Troubleshooting

This chapter lists the errors the plugin throws and the most common surprises, with their cause and the fix. Every entry follows from how the plugin works; the other chapters have the background.

## Error messages

### Diorama needs the WebGL renderer

`setup()` throws this when the game does not use Phaser's WebGL renderer. Set `type: Phaser.WEBGL` in the game config. With `Phaser.AUTO`, Phaser falls back to the Canvas renderer on devices without WebGL; check `DioramaPlugin.hasWebGL()` before creating the game to show a message instead.

### Diorama: call this.diorama.setup() in the scene first

`image()`, `font()`, `sheet()` and `createCanvasFont()` need the plugin to be set up in the current scene. Call `this.diorama.setup()` first, in `create()` or `preload()`. After the scene shut down, the plugin is not set up until `setup()` is called again.

### Diorama: texture "..." is not loaded

A level layer, a sprite sheet, a sky or your own code asked for an image whose Phaser texture does not exist. Load the texture in `preload()` under exactly the key that is used. For Weltmeister levels the key is the image path stored in the level, such as `media/tiles.png`. Sprite sheets are resolved when the first entity that uses them is spawned, so the texture has to exist by then.

### Diorama: texture "..." has no image or canvas to read

The texture exists but has no source image the plugin can read, for example a compressed texture or one that exists only on the GPU. Use a regular image or a canvas texture.

### Diorama: the level needs a layer named "floor"

Every level needs a `floor` layer; it defines the walkable area and the tilesize of the level. With `levelFromTilemap()`, check the names of the tile layers in Tiled.

### Diorama: the level layer "..." needs a tilesetName

The `floor`, `ceiling`, `walls` and `light` layers need a `tilesetName`, the key of a Phaser texture. A `light` layer can use a `colors` grid instead. With `levelFromTilemap()`, a layer gets a tileset only if at least one of its cells has a tile.

### Diorama: can't spawn entity of type ...

The level, or a call of `spawnEntity()` with a name, uses an entity type that is not registered. Call `world.registerEntities()` with every class before loading the level, in every `create()` (each `setup()` creates a new world). Weltmeister levels use the global class names, such as `EntityPlayer`.

### Diorama: changing heights needs a level with a "heights", "ceilingHeights", "stairs" or "ramps" layer

`setFloorHeight()`, `setCeilingHeight()` and `setStairs()` need a height map. Add a `heights` layer full of zeros to a level that starts out flat. See [Runtime level editing](./runtime-editing.md).

### No animSheet to add the animation ... to

`addAnim()` was called on an entity without `animSheet`. Set `animSheet` as a class field or through the settings before `super.init()` runs. Entities that use Phaser animations with `addAnimFromPhaser()` get a sheet automatically.

### Errors about atlas frames and Phaser animations

`AnimationSheet.atlas()` sheets are checked when the first entity that uses them is created, and `addAnimFromPhaser()` checks the animation when it is called:

- **has no frame "..."** or **has no frames for an atlas sheet**: a frame name in the list does not exist in the texture, or the texture has no frames.
- **is rotated; export the atlas without rotation**: rotated atlas frames are not supported.
- **is not on the first image of the atlas**: only frames of the first image of a multi-atlas can be used.
- **Phaser animation "..." does not exist**: create it with `this.anims.create()` before the entity calls `addAnimFromPhaser()`.
- **uses more than one texture**: all frames of an animation have to come from one texture.
- **does not match the entity's animSheet** or **is not on the animSheet**: an entity with its own `animSheet` can only use Phaser animations of the same texture, and only with an atlas sheet that lists the frames. Use `AnimationSheet.atlas(key)` or no `animSheet` at all.

### Diorama: bitmap font "..." is not loaded

`diorama.font(key)` found neither a font created with `createCanvasFont()` under that key nor a bitmap font in Phaser's cache. Load it with `this.load.bitmapFont()` first.

## Surprises

### The camera is too high or inside the floor

The height passed to `camera.setPosition()` is a GL space coordinate, in which the base floor lies half a tile below 0. A height of 0 is half a tile above the floor; to place the camera at `h` world units above the base floor, pass `h - tilesize / 2`. See [Camera and picking](./camera.md#position-and-rotation).

### The camera turns or looks the wrong way

`setRotation()` takes pitch, roll and yaw in this order, but the `rotation` array stores pitch, yaw and roll. A yaw of 0 looks north (towards smaller map y), positive yaw turns left and positive pitch looks up. See [Directions and angles](./camera.md#directions-and-angles).

### An entity is invisible

An entity has a sprite only if it has an `animSheet`, and the sprite is moved to the entity only while it has a current animation: without any `addAnim()` call, the sprite stays at the origin of the map instead of following the entity. Give every visible entity at least one animation, even a single frame (`this.addAnim('idle', 1, [0])`). Entities are also only drawn while their sector is visible.

### An entity with a custom draw() disappears after it moved

Entities move between sectors when their sprite is synced after a move, which only happens for entities with a sprite (`tile`). An entity without `animSheet` that draws only its own quads stays registered in the sector where it was spawned. Call `this.world.culledSectors?.moveEntity(this)` after moving it, or give it a sprite.

### A play-once animation shows its last frame immediately

Animations run on their own timer from the moment they are created. Rewind an animation when you switch to it: `this.currentAnim = this.anims.die.rewind()`.

### Changing scale or animSheet in init() has no effect

The sprite is created by `super.init()` from `animSheet` and `scale`. Set them before, as class fields or in the settings.

### Wrong tiles or shifted textures

Level tile numbers are 1-based (0 is empty), while frame numbers, the keys of `backgroundAnims` and `Tile` numbers are 0-based. Tilesets have to consist of square tiles of exactly the layer's `tilesize`, in a grid starting at the top left corner without margin or spacing.

### Thin lines between tiles

The seam fix (`Map.fixTileSeams`, on by default) has to be on when the level is loaded. If it is on and lines remain, check that the tileset has no spacing between tiles and that its tile size matches the layer's `tilesize`.

### Soft sprite edges are cut off

Texels with an alpha below `renderer.alphaTest` (0.8 by default) are discarded, so sprites have hard edges like in the original engine. Lower `alphaTest` for softer edges; the value is shared by all scenes. Fading a whole sprite with `quad.setAlpha()` is not affected, because the test only looks at the texture's alpha.

### Fog, palette or wireframe appear in the wrong scene

The renderer, with its fog, palette, stereo and wireframe settings, is shared by all scenes of the game. Set these in every scene's `create()`.

### A restarted level still has the changes of the last run

The world uses the arrays of the loaded `LevelData` directly, and runtime changes such as `setTile()`, `setSolid()`, `carve()` and `fill()` write into them. Load a copy of the original level, for example with `structuredClone(level)`.

### Registered entities, gravity or the sky are gone after a restart

Every `setup()` creates a new world. Set everything that belongs to the world in `create()`, after `setup()`.

### Stairs or a ramp stay flat

A stairs or ramp tile rises to the floor height of the neighbouring tile it ascends to. If that tile is not higher, when the level is loaded or when `setStairs()` is called, the tile becomes flat. Check the direction and set the heights before the stairs.

### A light map made of colors is black

In a `colors` grid, 0 is black. Use 0xffffff for full brightness. In a `light` layer with a tileset, 0 means no light, which is full brightness.

### Only some lights are visible

At most six dynamic lights are used per frame: the ones closest to the camera on the map.

### The canvas font looks like a default font

The web font was not loaded when the glyphs were rendered, or its family name is not valid in a CSS font string. Wait for `document.fonts.load()` before `createCanvasFont()`, and quote family names such as `'"Press Start 2P"'`.

### Changes to a canvas texture do not show

The plugin keeps its own copy of the texture on the GPU. Call `diorama.image(key).refresh()` after drawing into the canvas.

### Mouse look does nothing

`diorama.mouseDelta` only collects movement while the pointer is locked, and browsers only grant the lock in response to a user gesture. Call `diorama.requestMouseLock()` from a click or key handler. `mouseDelta` is reset after every scene update, so read it in the scene's `update()` or in an entity's update.

### Picking returns a point behind a wall

`screenToWorld()` intersects the view ray with a horizontal plane; it ignores walls and floor heights. See [Picking](./camera.md#picking-from-the-screen-to-the-map) for a way to handle heights.

### Timers and animations keep running while the scene is paused

The clock is shared by all scenes of the game. While another scene that uses the plugin keeps updating, it keeps advancing the clock. `diorama.paused` only stops the world update, not the clock.
