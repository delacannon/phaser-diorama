# Recipes

The demo site contains sixteen small but complete games. Each one is a single Phaser scene with its own page, and its code in `demo/src/<name>/` is commented throughout, with a summary of the plugin features it shows at the top of the scene file. This chapter lists them by the task they demonstrate, so you can find a worked example for what you want to build. All art and sound in the examples is generated at runtime, so the code also shows how to create textures without asset files.

## By kind of game

| You want to build | Look at | What to read in its code |
| --- | --- | --- |
| A first person shooter | [Wisp Hunt](../../../fps.html) | Mouse look with `mouseDelta`, jumping, stairs, doors as non-billboard entities, weapons that spawn projectiles, entity lights, the engine HUD plus a Phaser minimap, stereo mode on `C`. |
| Rooms with angled walls | [Wisp Bastion](../../../octo.html) | `DIAGONAL` collision tiles written as `/` and `\` in a string map, bolts that ricochet off diagonal walls, enemies that fire only with `canSee()`. |
| A grid based dungeon crawler | [Wisp Crypt](../../../crawler.html) | Steps and turns as Phaser tweens of the camera, turn based monsters that set `pos` directly without the plugin's physics, a HUD made of Phaser Text. |
| A generated level | [Wisp Hollow](../../../maze.html) | `LevelData` built in code from a generated maze, a lantern as an entity light, a stalker that hunts by line of sight, the exit opened with `world.carve()`. |
| A horizontal shoot 'em up | [Wisp Run](../../../shmup.html) | A side view camera, a height map as terrain with parallax, lasers drawn in a custom `draw()` with quads. |
| A bullet hell | [Wisp Storm](../../../danmaku.html) | Hundreds of pooled bullets with `enableEntityPool()`, pattern emitters, a scrolling camera over a 3D landscape. |
| A platformer | [Wisp Climb](../../../platform.html) | Gravity, `stepHeight` and `standing` on a height map seen from the side; lifts and a crumbling bridge with `world.setFloorHeight()`. |
| Slopes and momentum | [Wisp Hills](../../../slopes.html) | A level built from `ramps`, speed that depends on the slope, a lift whose ramp is remade with `world.setStairs()`, `flipX`. |
| A rail shooter | [Wisp Rail](../../../rail.html) | A chase camera with pitch and roll down a long corridor, `world.seeThrough`, fog with a matching `world.cullDistance`, `world.flash()`. |
| An endless runner | [Wisp Dash](../../../runner.html) | An infinite track on a fixed map: rows ahead of the player are rewritten at runtime and the player wraps back unnoticed. |
| A racing game | [Wisp Circuit](../../../race.html) | A kart on the plugin's physics, a chase camera with lean, a custom `draw()` for the shadow, animated boost pads, a hill of chained stairs. |
| A twin-stick shooter | [Wisp Arena](../../../arena.html) | Aiming with `screenToWorld()`, a camera above the level, blocks that sink and barriers that rise at runtime, `world.seeThrough`. |
| A JRPG | [Wisp Tale](../../../jrpg.html) | A tilted camera, tweened grid movement, characters animated with Phaser animations (`addAnimFromPhaser()`), UI anchored with `worldToScreen()`, battles staged in the same world. |
| A card game | [Wisp Gambit](../../../cards.html) | Cards as non-billboard entities lying on a table, faces painted into a canvas atlas at runtime, slots and piles picked with `screenToWorld()`. |
| Tower defense | [Wisp Siege](../../../defense.html) | Towers placed by picking, every text drawn with bitmap fonts through `diorama.font()` and Phaser BitmapText. |
| A block pushing puzzle | [Wisp Crates](../../../puzzle.html) | Crates drawn as boxes of quads in a custom `draw()`, gates as live level geometry, tweened grid moves, undo. |

## By task

- **Place the camera behind or above the player:** [Camera and picking](./camera.md#common-set-ups), and the camera code of [Wisp Circuit](../../../race.html) (chase), [Wisp Arena](../../../arena.html) (above) and [Wisp Run](../../../shmup.html) (side).
- **Click on the level:** `screenToWorld()` in [Wisp Arena](../../../arena.html), [Wisp Siege](../../../defense.html) and [Wisp Gambit](../../../cards.html).
- **Show names or bars over entities:** `worldToScreen()` in [Wisp Tale](../../../jrpg.html).
- **Doors:** the `Door` entity of [Wisp Hunt](../../../fps.html), a non-billboard entity that collides `FIXED` and slides up when the player comes near.
- **Destructible or moving level parts:** [Runtime level editing](./runtime-editing.md), with [Wisp Arena](../../../arena.html), [Wisp Climb](../../../platform.html) and [Wisp Dash](../../../runner.html).
- **Thousands of short-lived objects:** pooling in [Wisp Storm](../../../danmaku.html).
- **Characters from an atlas with Phaser animations:** [Wisp Tale](../../../jrpg.html).
- **Objects that are not sprites:** custom `draw()` with quads in [Wisp Run](../../../shmup.html), [Wisp Circuit](../../../race.html) and [Wisp Crates](../../../puzzle.html).
- **Textures drawn at runtime:** canvas textures and `diorama.image(key).refresh()` in [Wisp Gambit](../../../cards.html), which repaints card faces when their stats change.
- **Touch controls:** every example game has an on-screen stick and buttons on phones and tablets (`demo/src/touch.ts`). They are page elements over the game that turn touches into the key events the games already listen for, so no game needs touch code of its own.
