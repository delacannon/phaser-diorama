# phaser-diorama guide

This guide explains phaser-diorama, a Phaser 4 scene plugin that shows tile based 2D game worlds in real 3D. It is written for Phaser developers who are new to the plugin and is meant to be read from top to bottom; later chapters build on the earlier ones. Every chapter links to the example games of the demo site that use the features it describes.

The same texts are shown on the documentation page of the demo site (`docs.html`), together with an API reference that is generated from the sources. The Markdown edition of that reference is in [../api/README.md](../api/README.md).

## Chapters

1. [Introduction](./introduction.md) - What the plugin is for, what it can not do, and where it comes from.
2. [Getting started](./getting-started.md) - Installing the plugin and a first complete scene.
3. [Core concepts](./core-concepts.md) - Coordinates, the view, the update order and what is shared between scenes.
4. [Levels](./levels.md) - Level layers, tile numbers, tilesets, Weltmeister and Tiled maps, levels built in code.
5. [Entities](./entities.md) - Lifecycle, physics, collisions, sprites, animations and custom drawing.
6. [Camera and picking](./camera.md) - Moving the camera, common camera set-ups and converting between screen and map.
7. [Heights, stairs and ramps](./heights.md) - Floors and ceilings at different heights, and how entities move over them.
8. [Diagonal walls](./diagonal-walls.md) - 45 degree walls from diagonal collision tiles.
9. [Storeys and the level editor](./storeys.md) - Up to 8 storeys stacked in one level, and the visual level editor.
10. [Lighting, sky and fog](./lighting.md) - Light maps, dynamic point lights, ambient tint, flashes, the sky and fog.
11. [Runtime level editing](./runtime-editing.md) - Changing tiles, heights and walls while the game runs.
12. [HUD and fonts](./hud.md) - Phaser Game Objects over the view, the engine HUD and its fonts.
13. [Time](./time.md) - The shared clock, timers, animations, pausing and slow motion.
14. [Performance](./performance.md) - What costs time and which settings help.
15. [Palette, see-through and stereo](./effects.md) - Retro palettes, a hole in the walls in front of the player, side by side stereo.
16. [Recipes](./recipes.md) - Where to find a worked example for common game types and tasks.
17. [Coming from TwoPointFive](./twopointfive.md) - How the names and behaviour of the original engine map to this plugin.
18. [Troubleshooting](./troubleshooting.md) - Error messages and surprises, and what causes them.
