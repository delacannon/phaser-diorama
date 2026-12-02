# phaser-diorama

**Diorama** — a 3D viewport for tile based 2D worlds in **Phaser 4**.
Game logic stays 2D (tile maps, boxes, `pos.x/y`); the view is real 3D: textured floors, walls and ceilings, billboard sprites, fog, lights, stairs.
Build first-person shooters, dungeon crawlers, rail shooters, shmups with parallax terrain, or top-down 3D arenas — as a normal Phaser scene.

TypeScript port and extension of [phoboslab/twopointfive](https://github.com/phoboslab/twopointfive) (MIT). ~70 kB minified, no dependencies besides Phaser.

**[▶ Live demo: 16 example games](https://delacannon.github.io/phaser-diorama/)** · **[Documentation](https://delacannon.github.io/phaser-diorama/docs.html)** · **[GitHub](https://github.com/delacannon/phaser-diorama)**

[![The demo site, a 3D museum built with phaser-diorama](https://raw.githubusercontent.com/delacannon/phaser-diorama/main/docs/home.png)](https://delacannon.github.io/phaser-diorama/)

**Documentation:** a [guide](https://delacannon.github.io/phaser-diorama/docs.html) (17 chapters, from first scene to troubleshooting) and an [API reference](https://delacannon.github.io/phaser-diorama/docs.html#/api) generated from the sources; as Markdown in the repository: [guide](https://github.com/delacannon/phaser-diorama/blob/main/demo/public/docs/guide/README.md), [API](https://github.com/delacannon/phaser-diorama/blob/main/demo/public/docs/api/README.md).

## Install

```sh
pnpm add phaser phaser-diorama     # or npm i / yarn add
```

Needs Phaser `^4.2.0` and the WebGL renderer (`type: Phaser.WEBGL`). ES module, types included.

Without a bundler — load after Phaser, everything is on the global `Diorama`:

```html
<script src="https://cdn.jsdelivr.net/npm/phaser@4/dist/phaser.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/phaser-diorama@1/dist/phaser-diorama.min.js"></script>
<script>
  const { DioramaPlugin, Entity } = Diorama;
</script>
```

## Quick start

```ts
import * as Phaser from 'phaser';
import { DioramaPlugin, Entity, AnimationSheet, type LevelData } from 'phaser-diorama';

class Blob extends Entity {
  override size = { x: 16, y: 16 };                          // 2D collision box
  override scale = 0.5;                                      // world units per sprite pixel
  override animSheet = new AnimationSheet('blob', 64, 64);   // Phaser texture key, frame size
  override init(x: number, y: number, settings?: Record<string, unknown>) {
    super.init(x, y, settings);
    this.addAnim('crawl', 0.04, [0, 1, 2, 3, 4, 5, 4, 3, 2, 1]);
  }
}

class Game extends Phaser.Scene {
  declare diorama: DioramaPlugin;                           // injected by the plugin mapping

  preload() {
    this.load.image('tiles', 'tiles.png');                   // tileset, 64px tiles
    this.load.image('blob', 'blob.png');
  }

  create() {
    const diorama = this.diorama.setup({ fov: 75 });                 // renderer, camera, world, view
    diorama.world.registerEntities({ Blob });                    // names used in level data
    diorama.world.gravity = 4;
    diorama.loadLevel(level);                                    // or levelFromTilemap(map)
    diorama.renderer.setFog(0x041928, 128, 512);
    diorama.camera.setPosition(160, 160, 0);                     // map x, map y, height
  }

  update() {
    const cam = this.diorama.camera;
    cam.setRotation(0, 0, cam.rotation[1] + 0.5 * this.diorama.tick);   // pitch, roll, yaw
  }
}

// 0 = empty. Tile numbers are 1-based indices into the tileset.
const W = 3, F = 1, C = 2;
const rows = ['#####', '#...#', '#...#', '#...#', '#####'];
const grid = (wall: number, open: number) => rows.map(r => [...r].map(c => (c === '#' ? wall : open)));
const level: LevelData = {
  entities: [{ type: 'Blob', x: 150, y: 100 }],
  layer: [
    { name: 'floor', tilesize: 64, tilesetName: 'tiles', data: grid(0, F) },
    { name: 'ceiling', tilesize: 64, tilesetName: 'tiles', data: grid(0, C) },
    { name: 'walls', tilesize: 64, tilesetName: 'tiles', data: grid(W, 0) },
    { name: 'collision', tilesize: 64, data: grid(1, 0) }
  ]
};

new Phaser.Game({
  type: Phaser.WEBGL,
  plugins: { scene: [DioramaPlugin.config()] },         // every scene gets `this.diorama`
  scene: [Game]
});
```

## Concepts

- **Scene plugin.** `DioramaPlugin.config(mapping = 'diorama')` installs it; call `this.diorama.setup(config?)` in each scene that wants a 3D view. Everything (world, view, render target, listeners) is torn down on scene shutdown, so scene restarts/switches just work. `diorama.isReady` tells if set up.
- **`diorama.view`** is a normal Phaser Image showing the 3D frame: put any Game Object on top for HUD/minimap, tint/scale/fade it, apply filters and camera effects.
- **`diorama.world`** holds the level and entities, updated automatically before the scene's `update()` (`diorama.autoUpdate`, `diorama.paused`).
- **`diorama.camera`**: `setPosition(x, y, z)` (map position + height), `setRotation(pitch, roll, yaw)`.
- **Coordinates.** `x/y` = position on the 2D map in pixels, `z` = height above base floor. Entities have `pos/vel/accel` with an extra `.z`.
- **Time.** `diorama.tick` = seconds since last frame (capped, scaled by `Timer.timeScale`). `Timer` and `Animation` share that clock. It is driven by the scene: pausing the scene (`this.scene.pause()`) freezes timers, animations and physics; `this.time.timeScale` speeds them up or slows them down.
- **Images.** `diorama.image(key)` wraps a Phaser texture of the Texture Manager (cached per game, dropped automatically when the Phaser texture is removed). The GPU texture is created through Phaser's renderer, which also restores it after a context loss. After drawing into a canvas texture: `diorama.image(key).refresh()`. Compressed textures are not supported.
- **Renderer state** (`diorama.renderer`: fog, palette, stereo, wireframe) is shared by all scenes of a game — set it in each scene's `create()`.

### Setup options

| Option | Default | |
|---|---|---|
| `width`, `height` | game size | logical size of the view |
| `resolution` | `1` | render target pixels per logical pixel (`0.5` = chunky retro, `devicePixelRatio` = crisp) |
| `fov` | `75` | vertical field of view, degrees |
| `near`, `far` | `1`, `10000` | clip planes |
| `smooth` | `false` | linear instead of pixelated scaling |
| `autoResize` | `true` unless size given | follow Scale Manager resizes |
| `depth` | `-1000` | display list depth of the view |
| `bufferSize` | `2048` | dynamic quad batch capacity |

### Levels

`LevelData` = `{ entities: [{ type, x, y, settings? }], layer: [...] }` — same JSON as Impact's Weltmeister.
Layers are found by name: `floor`, `ceiling`, `walls`, `light`, `collision` (same tilesize); `tilesetName` = Phaser texture key; `data` = rows of 1-based tile numbers, 0 = empty. Optional: `heights`, `ceilingHeights`, `stairs`, `light-*` (below).

**Tiled / Phaser tilemaps:**

```ts
import { levelFromTilemap } from 'phaser-diorama';

const map = this.make.tilemap({ key: 'level1' });
diorama.loadLevel(levelFromTilemap(map, { tilesets: { 'Dungeon Tiles': 'tiles' } }));   // Tiled tileset name → texture key
```

Tile layers use the names above; objects of object layers become entities (object class/type or name = entity type, custom properties = settings). Custom layer properties (`scale`, `steps`) are passed through.

### Entities

Subclass `Entity`; spawn through level data or `world.spawnEntity(Class, x, y, settings)`; remove with `kill()`.

- Physics like Impact: `vel`, `accel`, `friction`, `maxVel`, `bounciness`, `gravityFactor`; world collision through the `collision` layer.
- Entity vs. entity: `type` / `checkAgainst` (`Entity.TYPE.A/B/BOTH`) → `check(other)`; `collides` (`Entity.COLLIDES.*`) → `collideWith(other, axis)`.
- Override `update()` (call `super.update()` for physics) and `draw()`.
- Sprites: a grid sheet `new AnimationSheet('blob', 64, 64)`, or frames of a Phaser atlas / sprite sheet `AnimationSheet.atlas('knight', ['idle', 'walk1', 'walk2'])` (trimmed frames ok, rotated not). Then `addAnim(name, frameTime, [frameNumbers])`.
- Phaser animations: `this.anims.create({ key: 'knight-walk', frames: 'knight', frameRate: 10, repeat: -1 })` in the scene, `this.addAnimFromPhaser('walk', 'knight-walk')` in the entity's `init()`: no `animSheet` needed. Frames, frame rate, `yoyo`, loop (`repeat: -1`) or play-once are taken over.
- `entity.flipX = true` mirrors the sprite. Entities stay on a floor that drops by up to `stepHeight` (stairs down, lifts).
- `enableEntityPool(Class)` reuses killed instances (`reset()` instead of `init()`) — for particles, projectiles.
- Queries: `world.getEntityByName()`, `world.getEntitiesByType()`, `entity.distanceTo()`, `angleTo()`, `canSee()`.

### HUD

Either Phaser Game Objects over `diorama.view`, or the engine `Hud` (same render pass; needed for stereo): subclass, add `HudTile`s and `Font` text, assign `world.hud`.
`LoadingScreen` = spinning 3D block + progress bar: `diorama.drawCallback = new LoadingScreen(diorama).draw`.
`DebugOverlay` shows fps / draw calls / quads / sectors.

## Features beyond the original engine

All optional. Level without these layers/properties renders through the original flat path, unchanged.

**Heights, stairs + ramps** — extra level layers (same size as `floor`):

| Layer | Meaning |
|---|---|
| `heights` | floor height per tile × layer `scale` |
| `ceilingHeights` | ceiling offset per tile × `scale` (negative = lower) |
| `stairs` | `STAIRS.NORTH/EAST/SOUTH/WEST` = ascend direction; rises to neighbour floor; `steps` (default 4) |
| `ramps` | same values as `stairs`, but drawn as one smooth slope (tilted floor + wedge side faces) |

Engine generates walls floor→ceiling, risers between floor levels, ceiling drops, stair steps (texture-aligned, light-mapped, still static sector meshes).
Physics: `entity.stepHeight` (max climbable step), `entity.height` (body, ceiling collision + z overlap in entity checks), `entity.standing`, falling off ledges, jumping (`vel.z`). Stairs = smooth ramp for logic; `ramps` look smooth too. `world.setStairs(tx, ty, dir, ramp)` changes a tile at runtime. `world.getFloorHeight(x, y)`, `world.getCeilingHeight(x, y)`. Projectiles hit steps/floor/ceiling. Collision trace takes `z, stepHeight, bodyHeight`.

**Diagonal walls** — collision tile `DIAGONAL.SE / NE / SW / NW` (= 2 / 13 / 24 / 35, Impact's 45° slope tiles; named after the solid corner): a floor tile cut by a wall from corner to corner, for octagonal rooms and angled corridors. The tile needs `floor` (+ `ceiling`), a `walls` tile (texture of the diagonal face) and the collision value. Entities slide along it (`trace().collision.slope = { nx, ny }`), bouncy ones reflect, `canSee()` is blocked. Floor/ceiling of the tile stay full squares (visible from outside/above only).

**Lighting**
- Multiple light layers: `light` × any `light-*` layer (tileset palette or `colors: 0xRRGGBB[][]`) → brightness layer + color layer, dimmed corridors.
- Dynamic point lights (per-fragment, max 6 nearest): `entity.light = { r, g, b, radius }` or `world.lights.push({ x, y, z, radius, r, g, b })`. Flicker by changing values.
- `world.ambient = { r, g, b }` global dim/tint.
- `world.flash(color, duration, strength)` world light flash (lightning, muzzle). `hud.flash(color, duration, alpha)` screen flash.

**Sky** — `world.sky = new Sky(diorama.image('sky'))`: 360° panorama behind world where no ceiling, follows yaw/pitch; `sky.color` tints it.

**Fog** — `renderer.setFog(color, near, far, max = 0.8)`; `max: 1` lets the distance vanish completely.

**Look up/down** — `camera.setRotation(pitch, roll, yaw)`; culling widens automatically.

**Non-billboard entities** — `rotateToView = false` + `tile.quad.rotation` (e.g. sliding doors: quad + `COLLIDES.FIXED`).

**Palette mode** — `renderer.setPalette([0x0f380f, 0x306230, 0x8bac0f, 0x9bbc0f], dither, gamma)`: every pixel the engine draws becomes one palette shade (by brightness, ordered Bayer dither; translucency dithered instead of blended). `setPalette(null)` = off. Any palette size.

**Runtime level editing** — only sectors around a changed tile are rebuilt:
- `world.setFloorHeight(tx, ty, h)`, `world.setCeilingHeight(tx, ty, h)` — lifts, sinking blocks, rising barriers (call every frame from a tween; entities ride along)
- `world.setTile('floor' | 'ceiling' | 'walls', tx, ty, tile)`, `world.setSolid(tx, ty, bool)`
- `world.carve(tx, ty, floorTile, ceilingTile, floorHeight?, ceilingHeight?)` wall → open floor (destructible walls, digging); `world.fill(tx, ty, wallTile)` back. Portals for culling rebuilt automatically.
- Works on flat levels too (tile changes); height changes need height layers.

**See-through** — `world.seeThrough = { x, y, z, radius }`: dithered hole cut into world geometry in front of that point (keeps the player visible behind pillars/blocks). Entities + HUD unaffected.

**Picking** — `diorama.screenToWorld(viewX, viewY, height)` → map position under a screen point (mouse aiming, click-to-move). `diorama.worldToScreen(x, y, height)` → the inverse, to put Phaser Game Objects (labels, health bars) over world points.

**Cull distance** — `world.cullDistance = fogFar`: nothing beyond is traversed or drawn. Long open corridor: 1767 → 26 sector visits, 150 → 17 draw calls.

**Fonts** — HUD text via `Font`:
- any CSS/web font: `diorama.createCanvasFont('hud', { fontFamily: 'Press Start 2P', fontSize: 16, stroke: '#000' })` (font must be loaded first, e.g. `await document.fonts.load('16px "Press Start 2P"')`)
- Phaser bitmap fonts: `this.load.bitmapFont('pixel', 'pixel.png', 'pixel.xml')` → `hud.font = diorama.font('pixel')`
- or skip engine HUD: put Phaser `Text` / `BitmapText` objects over the view (crawler demo does this)

A camera outside the map (high above, beside a small level) shows all sectors within `cullDistance`.

Limits: no rooms-over-rooms (one floor per tile); stereo sky not corrected; lights shader costs fill rate (only compiled/used when lights exist).

## Coming from the original TwoPointFive

| Original | Here |
|---|---|
| `ig.system` (renderer, camera, fov, fullscreen, mouse lock, stereo) | `DioramaPlugin` (`this.diorama`) |
| `tpf.Game` (loadLevel, clearLevel, drawWorld, drawHud) + `ig.Game` entity mgmt | `World` (`diorama.world`) |
| `tpf.Entity` + `ig.Entity` (types, checks, collisions, anims) | `Entity`, `enableEntityPool()` |
| `tpf.Renderer`, `Program`, `Quad`, `PerspectiveCamera`, `OrthoCamera` | same names |
| `tpf.StereoRenderer` | `diorama.setStereoMode()` + `StereoSettings` |
| `tpf.Tile`, `HudTile`, `TileMesh` | same names |
| `tpf.Map`, `WallMap`, `LightMap`, `CulledSectors` | same names (+ `LightMap.fromColors`) |
| `ig.CollisionMap.trace` | `CollisionMap` |
| `ig.Image` + `expandSeams` | `DioramaImage` via `diorama.image(key)`; `Map.fixTileSeams` |
| `tpf.Font` | `Font` via `diorama.font(bitmapFontKey)` or `diorama.createCanvasFont()` |
| `tpf.Hud` | `Hud` |
| `tpf.Loader` | `LoadingScreen` |
| `ig.Timer`, `ig.Animation`, `ig.AnimationSheet` | `Timer`, `Animation`, `AnimationSheet` |
| debug panel | `DebugOverlay`, `renderer.wireframe` |
| `plugins/mouse-delta` | `diorama.mouseDelta` |
| Weltmeister levels | same JSON; also `levelFromTilemap()` for Tiled/Phaser tilemaps |

## Phaser integration

World renders into own framebuffer (color + 24-bit depth) between Phaser's `YieldContext` / `RebindContext`
render nodes, then Phaser composites it as a texture. No Phaser GL state touched outside that window.
WebGL context loss handled (resources rebuilt lazily).

## Optimizations vs original

- Indexed quads, packed byte colors: 96 B/quad (was 216).
- Sector meshes in static VBO+VAO, uploaded once (original re-uploaded every mesh every frame). Animated tiles patch 96 B only on frame change.
- Single `projection*view` uniform; fog depth from vertex shader.
- World drawn without blending; batch of 2048 quads (was 64).
- Portal culling allocation-free; O(1) entity sector moves.
- Meshes grouped per texture → floor/walls/ceiling may use different tilesets (original: one).
- Entity pooling, reused collision trace result, reused spatial hash.
- `resolution` option to render at lower res.

## Differences / limits

- Collision map: solid tiles plus the four 45° diagonal tiles (below). Impact's other slope tiles (22°, 67°…) and one-way tiles are not ported; they count as solid.
- Stereo: side-by-side with pluggable head tracker (`StereoSettings.tracker`). Original targeted the removed WebVR API; no WebXR session handling included.
- `pos.z += vel.z` now scaled by `tick * 60` → frame-rate independent.
- Exact horizontal fov for culling (original approximated `fov * aspect`).
- Sectors also created for portal-less areas (original drew nothing there).
- WebGL only (`type: Phaser.WEBGL`).

## License

MIT. Based on TwoPointFive © Dominic Szablewski.
