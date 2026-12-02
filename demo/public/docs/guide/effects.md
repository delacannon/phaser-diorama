# Palette, see-through and stereo

Three optional effects change how the frame is rendered: a palette mode that restricts the picture to a few colors, a see-through hole that keeps a character visible behind walls, and side by side stereo rendering. All three are off by default and cost nothing while they are off.

## Palette mode

`renderer.setPalette(colors, dither, gamma)` maps every pixel the plugin draws to one color of a fixed palette, chosen by the pixel's brightness. Pass the colors as 0xRRGGBB numbers from dark to bright; any number of colors works. For the four greens of the original Game Boy:

```ts
diorama.renderer.setPalette([0x0f380f, 0x306230, 0x8bac0f, 0x9bbc0f]);
```

`dither` (0 to 1, default 1) is the strength of the ordered (Bayer) dithering between neighbouring shades; 0 gives hard bands. `gamma` (default 1) is applied to the brightness before it is mapped; values below 1 brighten the picture, which helps dark levels that would otherwise use only the darkest shade. `setPalette(null)` switches the mode off.

In palette mode translucent pixels are dithered instead of blended, since a blend would produce colors outside of the palette. The palette applies to the world, the sky and the engine HUD, but not to Phaser Game Objects in front of the view; use the engine HUD for a HUD in the same palette. Changing the number of colors compiles the affected shader programs again, so prefer switching between palettes of the same size during play. Like fog, the palette is a setting of the renderer and therefore shared by all scenes of the game.

## See-through

In games seen from above or from behind, walls and pillars between the camera and the player hide the player. `world.seeThrough` cuts a round, dithered hole into the static level geometry in front of a point, so that the point stays visible:

```ts
// In the scene's update(), after the world has moved the player
const p = this.player;
this.diorama.world.seeThrough = {
	x: p.pos.x + p.size.x / 2,
	y: p.pos.y + p.size.y / 2,
	z: p.pos.z + 16,
	radius: 40
};
```

`x` and `y` are the map position, `z` is the height above the base floor and `radius` the radius of the hole around the point, in world units. The hole is fully open in its middle and dithered towards its rim, and it only cuts geometry that lies in front of the point (up to a quarter of the radius in front of it). Entities and the HUD are never cut. The hole only works with the 3D camera and is computed for the current camera each frame. Set `world.seeThrough = null` to close it.

[Wisp Rail](../../../rail.html) cuts open the pillars between the camera and the ship, and [Wisp Arena](../../../arena.html) keeps the player visible behind blocks.

## Stereo rendering

`diorama.setStereoMode(true)` renders every frame twice, side by side: the left eye into the left half of the render target and the right eye into the right half. It is meant for phone headsets and other displays that show one half to each eye. `setStereoMode(false)` switches it off, and `diorama.stereoMode` tells whether it is on. The stereo mode belongs to the shared renderer, so it applies to all scenes of the game.

```ts
const settings = diorama.setStereoMode(true);
if (settings) {
	settings.eyeSeparation = 0.07;   // metres
	settings.worldScale = 32 / 1.8;  // world units per metre: a 1.8 m person is 32 units tall
}
```

`setStereoMode()` returns the active `StereoSettings`; you can also pass your own instance. Its members:

- `eyeSeparation` (0.064 metres) and `worldScale` (world units per metre) give the sideways shift of each eye's camera.
- `viewportFov` is the horizontal field of view of one eye, in radians (110 degrees by default). It replaces the plugin's `fov` while stereo is on, also for culling.
- `hudDistance` (250 HUD pixels) is the distance of the HUD plane from the eyes. The engine HUD floats on that plane; Phaser Game Objects in front of the view are not split per eye, so use the engine HUD in stereo mode.
- `hudFreelook` keeps the HUD fixed in space (true) or lets it lazily follow the head's yaw (false, the default).
- `tracker` is an optional function that returns the current head pose, `{ position, rotation }`, for example from WebXR or the device orientation. The renderer uses the pose to place the HUD; turning the world camera with the head is up to you, by reading the same pose and passing it to `camera.setRotation()`.
- `onReset` is called by `settings.reset()`, for example to re-center the tracking source.

The original TwoPointFive targeted the WebVR API, which no longer exists. The plugin does not start WebXR sessions; it only renders the two views. Picking and `worldToScreen()` ignore the stereo mode, and the sky is not corrected for the two eyes. [Wisp Hunt](../../../fps.html) toggles stereo rendering with the `C` key.
