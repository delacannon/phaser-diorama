# Changelog

## 1.1.0

- Phaser-style entity API:
  - `Entity` and `World` are event emitters (`on`, `once`, `off`, `emit`; eventemitter3, the base of `Phaser.Events.EventEmitter`). `EntityEvents`: `spawn`, `kill`, `damage`, `check`, `collide`, `land`, `animationcomplete`. `WorldEvents`: `spawn`, `kill`, `check`, `collide`.
  - Chainable Arcade-style setters: `setPosition`, `setVelocity`/`X`/`Y`/`Z`, `setAcceleration`/`X`/`Y`/`Z`, `setMaxVelocity`, `setFriction`/`setDrag`, `setBounce`, `setGravityFactor`, `setAlpha`, `setFlipX`.
  - `entity.play(key, ignoreIfPlaying)`: animations from `anims` or Phaser's Animation Manager.
  - `entity.tween(config)`: Phaser tween on `pos` with the sprite kept in sync; stopped on `kill()`.
  - The plugin removes the world's listeners on scene shutdown.
- Note: the new `Entity` members can clash with members of the same name in your subclasses (e.g. `play`, `once`, `setVelocity`, `tween`); rename those.
- Storeys: `LevelData.storeys` stacks up to 8 (`MAX_STOREYS`) complete layer sets for rooms above rooms. Entities move between storeys over stairs and ramps and fall through holes (`StoreyStack`, `StackedHeightMap`, `StackedCollisionMap`); `world.storeys`, `world.storeyStack`, `world.storeyAt()`; optional height argument for `getFloorHeight()` / `getCeilingHeight()`.
- `HeightGeometry` takes optional `slab` and `wallTop` callbacks (used by storeys).
- Demo: visual level editor (`editor.html`) with default and imported tiles, heights, stairs, ramps, diagonal walls and storeys.

## 1.0.0

First release as `phaser-diorama`.

- TwoPointFive engine ported to Phaser 4 (`^4.2.0`) and TypeScript: scene plugin, portal-culled sector meshes, entities, collision, HUD, fonts, loading screen, stereo.
- Extensions: heights + stairs, dynamic lights, ambient + flashes, sky, look up/down, palette mode, runtime level editing, see-through, picking, cull distance, canvas + bitmap fonts, Tiled import (`levelFromTilemap`).
- Phaser data for sprites: `AnimationSheet.atlas()` (atlas / sprite sheet frames, trimmed frames) and `Entity.addAnimFromPhaser()` (animations of Phaser's Animation Manager).
- Clock driven by the scene: pausing a scene freezes timers, animations and physics; `scene.time.timeScale` applies.
- Built on Phaser's texture classes: images wrap `Phaser.Textures.Texture`, GPU textures are Phaser texture wrappers, generated atlases are `CanvasTexture`s.
- `Entity.flipX`, `diorama.worldToScreen()`, entities follow a descending floor, cameras outside the map draw the level.
- Diagonal 45° walls (`DIAGONAL` collision tiles): geometry, sliding collision, line of sight.
- Ramps: `ramps` level layer and `world.setStairs()` for smooth slopes; `Quad.setCornerLift()`.
- `setFog(..., max)`, `sky.color` tint.
- `DioramaPlugin.config()` helper, `isReady`, `VERSION`.
- Clean teardown on scene shutdown / scene removal / game destroy; cached images follow Phaser texture removal; one shared clock with several games on a page.
- ES module with source maps and Node16-resolvable types; minified script-tag build (`dist/phaser-diorama.min.js`, global `Diorama`).
