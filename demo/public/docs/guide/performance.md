# Performance

The plugin is built to run well on phones: the static level is uploaded to the GPU once, only what can be seen is drawn, and the hot paths allocate nothing per frame. Most games never need to tune anything. When one does, this chapter explains where the time goes and which settings help.

## Measuring

Add a `DebugOverlay` while developing. It shows the frame rate, the draw calls and the quads of the last frame, the number of sector visits of the culling and the number of entities:

```ts
const debug = new DebugOverlay(this.diorama);
// debug.wireframe = true; shows the geometry as lines
```

The same numbers are available in code as `renderer.drawCalls`, `renderer.quadCount`, `world.culledSectors.sectorsTraversed` and `world.entities.length`.

## How the level is drawn

When a level is loaded, the map is divided into square sectors of `world.sectorSize` tiles (4 by default), and all floor, ceiling and wall quads of a sector are merged into one static mesh, grouped by texture. The meshes are uploaded to the GPU the first time they are drawn and stay there. Each frame the plugin starts at the sector of the camera and looks through the openings (portals) between sectors that lie inside the field of view, and draws only the sectors it reaches, with one draw call per texture of a sector. Opaque world geometry is drawn without blending.

This gives two levers:

- **`world.cullDistance`** stops the traversal at portals farther away than this many map pixels. It is the most effective setting for long, open levels: in a long open corridor, limiting it to the far end of the fog reduced the sector visits from 1767 to 26 and the draw calls from 150 to 17. Set it to the distance at which the fog hides everything (see [fog](./lighting.md#fog)), so that the cut is invisible.
- **`world.sectorSize`**, read when a level is loaded. Larger sectors mean fewer draw calls but coarser culling; smaller sectors cull more precisely but cost more draw calls and traversal. The default of 4 suits corridors and rooms; open outdoor levels seen from above can use larger sectors.

The culling uses the camera's yaw and horizontal field of view, widened when the camera pitches or rolls. A camera outside of the map draws every sector within `cullDistance`.

## Entities

Entity sprites and other dynamic quads are collected in a batch and drawn together, one draw call per run of quads with the same texture. A change of texture ends the run, so:

- put the sprites that appear together into one texture (an atlas or a sprite sheet) rather than one image per entity type;
- the batch holds `bufferSize` quads (2048 by default, set in the first `setup()` of the game) and is drawn whenever it is full, so a larger batch helps only scenes with very many quads of one texture.

Entities with a `zIndex` other than 0 are sorted every frame before they are drawn, so use it only for those that need it, such as translucent effects.

Entities are only drawn when their sector is visible, but every living entity is updated every frame. Entities that do nothing should not call `super.update()` (a static decoration needs no physics), and entities that leave the play area should be killed. For many short-lived entities, [pool them](./entities.md#pooling) with `enableEntityPool()` to avoid garbage collection pauses.

The entity versus entity checks use a spatial hash of `world.cellSize` pixels (64 by default). Entities with `type` and `checkAgainst` of `NONE` and `collides` of `NEVER` are skipped entirely; keep decoration and particles that way unless they need to interact.

## Fill rate

On phones and integrated graphics the cost of a frame is often the number of pixels drawn times the work per pixel. Settings that change it:

- **`resolution`** of `setup()`: a value of 0.5 renders a quarter of the pixels and gives a chunky retro look. `window.devicePixelRatio` renders crisp pictures on high density screens at a much higher cost.
- **Dynamic lights** run a loop over all active lights for every pixel of the world. Levels without lights use a simpler shader. Keep the number of active lights low on weak devices; at most six are used in any case.
- **Palette mode** and **see-through** add a little work per pixel and use their own shader variants.
- **Translucent sprites** that overlap many times, such as large smoke clouds, draw the same pixels repeatedly.

## Runtime changes

Changing the level at runtime rebuilds the quads of the changed tile and its neighbours at once, and the meshes of the affected sectors (one, or up to four at a sector corner) before the next frame. Adding or removing floor tiles also rebuilds all portals. Animated tiles are cheap by comparison: a frame change patches only the 96 bytes of each changed quad. See [Runtime level editing](./runtime-editing.md#what-a-change-costs).

## Loading

At load time, every tileset is redrawn once into a slightly larger canvas with a border around each tile (unless `Map.fixTileSeams` is false), and all sector meshes are built. Very large levels can take a noticeable moment to load on slow devices; a [loading screen](./hud.md#loading-screen) or a short transition hides it.
