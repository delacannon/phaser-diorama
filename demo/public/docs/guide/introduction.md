# Introduction

phaser-diorama is a scene plugin for [Phaser 4](https://phaser.io/) that draws a tile based 2D game world as a real 3D scene. Your game logic stays two dimensional: entities have a position on a tile map and a rectangular collision box, they collide with a collision layer, and levels are grids of tile numbers. The plugin turns those grids into textured floors, walls and ceilings, draws your entities as sprites standing in that world, and looks at it all through a perspective camera that you place and turn.

The result is the look of early first person games and of "2.5D" games in general, but with true perspective, so the same camera can also look down on the level from above, follow a kart from behind or watch a platformer from the side.

## What it suits

The plugin is a good fit when a game can be described as a flat map with some height added on top:

- First person shooters and dungeon crawlers in the style of the early nineties, including doors, keys, stairs and coloured lights. The [Wisp Hunt](../../../fps.html) and [Wisp Crypt](../../../crawler.html) examples show both.
- Games seen from above or at an angle that still play on a grid, such as twin-stick shooters, tower defense, puzzles, tactics and JRPG towns. See [Wisp Arena](../../../arena.html), [Wisp Siege](../../../defense.html), [Wisp Crates](../../../puzzle.html) and [Wisp Tale](../../../jrpg.html).
- Side and rear views where the tile map is the ground under the action, such as shoot 'em ups with parallax terrain, platformers, rail shooters, endless runners and racers. See [Wisp Run](../../../shmup.html), [Wisp Climb](../../../platform.html), [Wisp Rail](../../../rail.html), [Wisp Dash](../../../runner.html) and [Wisp Circuit](../../../race.html).
- Scenes that are mostly 2D game logic but want a 3D stage, such as the card table of [Wisp Gambit](../../../cards.html).

Because the world is an ordinary Phaser Game Object, you keep using Phaser for everything around it: loading, input, sound, tweens, text, cameras and scenes all work as usual.

## Honest limits

The plugin is deliberately small, and some things are outside of what it does:

- There is exactly one floor and one ceiling per tile. Rooms above rooms, bridges you can walk under and multi storey buildings are not possible.
- Walls are whole tiles or, with [diagonal walls](./diagonal-walls.md), 45 degree cuts through a tile. There are no arbitrary angles, curved walls or free 3D models.
- Entities are flat quads, usually sprites that always face the camera. They are not 3D models, although you can build simple shapes out of several quads in a custom `draw()`.
- Collision is 2D: boxes on a tile grid, plus heights, steps and diagonal walls. There is no 3D physics engine; use Phaser's own physics or your own code for anything beyond that.
- Only the WebGL renderer of Phaser is supported (`type: Phaser.WEBGL`). Compressed textures can not be used as level or sprite images.
- At most six dynamic point lights are applied at once, and per-pixel lights cost fill rate on weak devices.
- The stereo mode renders side by side images, but it does not start WebXR sessions for you, and the sky is not corrected for stereo.

## Where it comes from

phaser-diorama is a TypeScript port and extension of [TwoPointFive](https://github.com/phoboslab/twopointfive) by Dominic Szablewski, a plugin for the [Impact](https://impactjs.com/) game engine. TwoPointFive showed that the 2D level format and entity system of Impact (and its level editor Weltmeister) are enough to drive a convincing 3D game. This port keeps that idea and the level format, so Weltmeister levels load unchanged, and adds what a modern game needs: heights, stairs and ramps, diagonal walls, dynamic lights, a sky, fog with a configurable maximum, a camera that can look up and down, runtime level editing, picking, Tiled maps through Phaser, Phaser atlases and animations for sprites, and a clean scene lifecycle. If you know the original, the chapter [Coming from TwoPointFive](./twopointfive.md) maps its names to the ones used here.

## How this guide is organised

The next two chapters get a first scene running and explain the handful of ideas everything else rests on: the coordinate system, the 3D view as a Phaser Image, the order in which things are updated, and which state is shared between scenes. The chapters after that each cover one area of the plugin and can be read in any order. The [API reference](../api/README.md) lists every exported class, function and type with its full documentation.
