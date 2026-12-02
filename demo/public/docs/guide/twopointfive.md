# Coming from TwoPointFive

phaser-diorama is a port of [TwoPointFive](https://github.com/phoboslab/twopointfive), the 3D plugin for the [Impact](https://impactjs.com/) engine. If you have written a game with it, most concepts carry over directly: the level format, the entity properties, the collision rules and many class names are the same. This chapter maps the original names to the new ones and lists the differences in behaviour.

## Where things went

| Original | phaser-diorama |
| --- | --- |
| `ig.system` (renderer, camera, field of view, fullscreen, mouse lock, stereo) | `DioramaPlugin`, available as `this.diorama` in a scene |
| `tpf.Game` (`loadLevel`, `clearLevel`, `drawWorld`, `drawHud`) and the entity management of `ig.Game` | `World`, available as `diorama.world` |
| `tpf.Entity` and `ig.Entity` (types, checks, collisions, animations) | `Entity`, plus `enableEntityPool()` |
| `tpf.Renderer`, `Program`, `Quad`, `PerspectiveCamera`, `OrthoCamera` | the same names |
| `tpf.StereoRenderer` | `diorama.setStereoMode()` and `StereoSettings` |
| `tpf.Tile`, `HudTile`, `TileMesh` | the same names |
| `tpf.Map`, `WallMap`, `LightMap`, `CulledSectors` | the same names, plus `LightMap.fromColors()` |
| `ig.CollisionMap` and its `trace()` | `CollisionMap` |
| `ig.Image` and its seam expansion | `DioramaImage`, from `diorama.image(key)`; `Map.fixTileSeams` |
| `tpf.Font` | `Font`, from `diorama.font(key)` or `diorama.createCanvasFont()` |
| `tpf.Hud` | `Hud` |
| `tpf.Loader` | `LoadingScreen` |
| `ig.Timer`, `ig.Animation`, `ig.AnimationSheet` | `Timer`, `Animation`, `AnimationSheet` |
| the debug panel | `DebugOverlay`, `renderer.wireframe` |
| the `mouse-delta` plugin | `diorama.mouseDelta` |
| `ig.system.tick` | `diorama.tick` |
| Weltmeister levels | the same JSON; also `levelFromTilemap()` for Tiled and Phaser tilemaps |

Everything else that Impact provided, such as input, sound, the loader and the main loop, comes from Phaser.

## Porting an entity

Impact classes are written with `extend()` and call the overridden method with `this.parent()`. In TypeScript they become subclasses with class fields and `super` calls. An entity from the original:

```js
EntityBlob = tpf.Entity.extend({
	size: { x: 16, y: 16 },
	animSheet: new ig.AnimationSheet('media/blob.png', 64, 64),

	init: function (x, y, settings) {
		this.parent(x, y, settings);
		this.addAnim('crawl', 0.04, [0, 1, 2, 3, 4, 5, 4, 3, 2, 1]);
	}
});
```

becomes:

```ts
class Blob extends Entity {
	override size = { x: 16, y: 16 };
	// The first argument is now a Phaser texture key; load the image under it in preload()
	override animSheet = new AnimationSheet('media/blob.png', 64, 64);

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('crawl', 0.04, [0, 1, 2, 3, 4, 5, 4, 3, 2, 1]);
	}
}
```

The class has to be registered under the name the levels use. Weltmeister stores the name of the entity's global class, such as `EntityBlob`, so register the new class under that name: `world.registerEntities({ EntityBlob: Blob })`. Calls on `ig.game`, such as `ig.game.spawnEntity()` or `ig.game.getEntityByName()`, become calls on the world, which every entity reaches as `this.world`.

## Differences in behaviour

- **Frame rate independence of the height.** The original moved entities by `vel.z` every frame. The port scales that movement by `tick * 60`, so it is the same at any frame rate, while `vel.z` keeps its unit of world units per 1/60 second. Code that relied on the original per-frame behaviour at 60 frames per second works unchanged. See [Entities](./entities.md#the-vertical-speed).
- **Collision tiles.** Solid tiles and the four 45 degree slope tiles (as [diagonal walls](./diagonal-walls.md)) are supported. Impact's other slope tiles and its one-way tiles are not ported and count as solid.
- **Culling.** The horizontal field of view used for culling is computed exactly, where the original approximated it, and it widens when the camera looks up or down. Sectors are also created for areas without portals, which the original did not draw at all.
- **Tilesets.** The floor, ceiling and walls may use different tilesets. The original required one tileset for all of them.
- **Stereo.** The original targeted the WebVR API, which browsers have removed. The port renders side by side images with a pluggable head tracker (`StereoSettings.tracker`) and does not handle WebXR sessions.
- **Renderer.** Only WebGL is supported, through Phaser's WebGL renderer. The world renders into its own framebuffer and is shown as a Phaser Image, so it can be combined with everything else in a Phaser scene.

## What is new

Compared with the original, the port adds per tile floor and ceiling heights, stairs and ramps, diagonal walls, dynamic point lights, an ambient tint and flashes, a sky, fog with a configurable maximum, a camera that looks up and down, runtime level editing, see-through, picking in both directions, a cull distance, a palette mode, canvas and bitmap fonts, Tiled maps through `levelFromTilemap()`, atlas frames and Phaser animations for sprites, `flipX`, entity pooling, and a scene lifecycle that cleans up after itself. The other chapters of this guide describe them.
