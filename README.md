<div align="center">

# PHASER-DIORAMA

**2D game logic, 3D view.** A [Phaser 4](https://phaser.io) plugin that shows tile based 2D worlds in real 3D.

[![npm](https://img.shields.io/npm/v/phaser-diorama?color=e060ff&label=npm)](https://www.npmjs.com/package/phaser-diorama)
[![Phaser](https://img.shields.io/badge/Phaser-4.2%2B-5ae1ff)](https://phaser.io)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)](packages/diorama/src)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Deploy demo](https://github.com/delacannon/phaser-diorama/actions/workflows/pages.yml/badge.svg)](https://github.com/delacannon/phaser-diorama/actions/workflows/pages.yml)

### [▶ Live demo: 23 example games + level editor](https://delacannon.github.io/phaser-diorama/) · [Documentation](https://delacannon.github.io/phaser-diorama/docs.html) · [npm](https://www.npmjs.com/package/phaser-diorama)

<a href="https://delacannon.github.io/phaser-diorama/"><img src="docs/home.png" alt="The demo site: a walkable 3D museum built with phaser-diorama, with one exhibit per example game" width="100%"></a>

</div>

Your game keeps thinking in 2D — tile maps, collision boxes, `pos.x` / `pos.y` — while the player sees textured floors, walls and ceilings, billboard sprites, stairs, ramps, diagonal walls, fog, sky and dynamic lights, rendered with WebGL inside a normal Phaser scene. Build first person shooters, dungeon crawlers, racers, side view platformers with real parallax, top-down arenas, RPGs or card games at a candle lit table.

phaser-diorama is a TypeScript port of [TwoPointFive](https://github.com/phoboslab/twopointfive), Dominic Szablewski's 2.5D plugin for the [Impact](https://impactjs.com/) game engine, extended with heights, stairs, ramps, diagonal walls, dynamic lights, a sky, runtime level editing and more. About 70 kB minified, no dependencies besides Phaser.

## Example games

Every game is one Phaser scene with fully commented code in [`demo/src`](demo/src). All art and sound is generated at runtime, and on phones and tablets each game gets on-screen touch controls. Play them all on the **[demo site](https://delacannon.github.io/phaser-diorama/)** — itself a 3D museum built with the plugin.

<table>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/fps.html"><img src="demo/public/thumbs/fps.png" alt="Wisp Hunt screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/fps.html">Wisp Hunt</a></b> — first person shooter.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/octo.html"><img src="demo/public/thumbs/octo.png" alt="Wisp Bastion screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/octo.html">Wisp Bastion</a></b> — the FPS in octagonal halls: 45° walls from `DIAGONAL` collision tiles (octagons, a diamond hall, a zig-zag corridor, an octagonal pillar), a ricochet weapon that reflects off them, enemies that fire only with line of sight.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/crawler.html"><img src="demo/public/thumbs/crawler.png" alt="Wisp Crypt screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/crawler.html">Wisp Crypt</a></b> — grid dungeon crawler.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/maze.html"><img src="demo/public/thumbs/maze.png" alt="Wisp Hollow screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/maze.html">Wisp Hollow</a></b> — first person escape from a generated maze in the dark.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/shmup.html"><img src="demo/public/thumbs/shmup.png" alt="Wisp Run screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/shmup.html">Wisp Run</a></b> — horizontal shmup.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/danmaku.html"><img src="demo/public/thumbs/danmaku.png" alt="Wisp Storm screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/danmaku.html">Wisp Storm</a></b> — vertical bullet hell over a scrolling 3D landscape.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/platform.html"><img src="demo/public/thumbs/platform.png" alt="Wisp Climb screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/platform.html">Wisp Climb</a></b> — side view platformer on height-map terrain using the plugin's entity physics (gravity, `stepHeight`, `standing`).</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/slopes.html"><img src="demo/public/thumbs/slopes.png" alt="Wisp Hills screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/slopes.html">Wisp Hills</a></b> — momentum platformer on rolling hills built from `ramps` tiles: faster downhill, slower uphill, roll, launch off crests; boulders and enemies on slopes; a lift whose ramp is re-made at runtime with `world.setStairs()`.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/rail.html"><img src="demo/public/thumbs/rail.png" alt="Wisp Rail screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/rail.html">Wisp Rail</a></b> — into-the-screen rail shooter.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/runner.html"><img src="demo/public/thumbs/runner.png" alt="Wisp Dash screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/runner.html">Wisp Dash</a></b> — endless runner.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/race.html"><img src="demo/public/thumbs/race.png" alt="Wisp Circuit screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/race.html">Wisp Circuit</a></b> — third person time trial racer.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/arena.html"><img src="demo/public/thumbs/arena.png" alt="Wisp Arena screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/arena.html">Wisp Arena</a></b> — top-down twin-stick shooter.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/jrpg.html"><img src="demo/public/thumbs/jrpg.png" alt="Wisp Tale screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/jrpg.html">Wisp Tale</a></b> — a small complete JRPG: village + wilds on a tilted camera, tweened grid steps, NPC dialogs with choices, quest flags, shop, inn, chests, save/continue, and turn-based party battles (skills, elements, status effects, 2-phase boss) staged in the same 3D world.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/cards.html"><img src="demo/public/thumbs/cards.png" alt="Wisp Gambit screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/cards.html">Wisp Gambit</a></b> — lane based card duel at a candle lit table against "the Keeper".</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/defense.html"><img src="demo/public/thumbs/defense.png" alt="Wisp Siege screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/defense.html">Wisp Siege</a></b> — tower defense.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/puzzle.html"><img src="demo/public/thumbs/puzzle.png" alt="Wisp Crates screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/puzzle.html">Wisp Crates</a></b> — crate pushing puzzle.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/lancer.html"><img src="demo/public/thumbs/lancer.png" alt="Nova Lancer screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/lancer.html">Nova Lancer</a></b> — five stage arcade shoot 'em up: layered parallax scenery, slopes and crushers in the height map, a force orb, charge beam and five multi-part bosses.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/derelict.html"><img src="demo/public/thumbs/derelict.png" alt="Derelict screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/derelict.html">Derelict</a></b> — sci-fi horror FPS on a derelict ship: motion tracker, flamer, puzzles, and every kill paints blood onto deck and walls with runtime tile edits.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/somna.html"><img src="demo/public/thumbs/somna.png" alt="Somnambula screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/somna.html">Somnambula</a></b> — five minute surreal dream platformer in eight rooms, each bending one rule at runtime: shy floors, blinking eyes that swap platforms, a rolling camera, gravity that comes and goes, endless stairs.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/flutter.html"><img src="demo/public/thumbs/flutter.png" alt="Wisp Flutter screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/flutter.html">Wisp Flutter</a></b> — one button flyer through carved pillars written ahead as level geometry on a looping strip.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/leap.html"><img src="demo/public/thumbs/leap.png" alt="Wisp Leap screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/leap.html">Wisp Leap</a></b> — one button rooftop runner: roofs are generated floor heights, facades stop you with the plugin's physics, collapsing buildings sink at runtime.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/tactics.html"><img src="demo/public/thumbs/tactics.png" alt="Wisp Tactics screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/tactics.html">Wisp Tactics</a></b> — turn based tactics on an isometric battlefield: cliffs from floor heights, ramps, high ground bonuses, charge time turn order, enemy AI, 90° camera orbit.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/kana.html"><img src="demo/public/thumbs/kana.png" alt="Dungeons &amp; Kanas screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/kana.html">Dungeons &amp; Kanas</a></b> — portrait, one finger kana learning crawler: generated mazes, yokai that show a kana, tap its romaji to strike, spaced repetition.</td>
<td width="50%" valign="top"><a href="https://delacannon.github.io/phaser-diorama/editor.html"><img src="demo/public/thumbs/editor.png" alt="Level editor screenshot" width="100%"></a><br><b><a href="https://delacannon.github.io/phaser-diorama/editor.html">Level editor</a></b> — not a game: paint levels on a 2D grid and see them live in 3D — heights, stairs, ramps, diagonal walls, lights, up to 8 stacked storeys — walk them, export `LevelData`.</td>
</tr>
</table>

## Install

```sh
npm install phaser phaser-diorama      # or: pnpm add / yarn add
```

The same package is mirrored to [GitHub Packages](https://github.com/delacannon/phaser-diorama/pkgs/npm/phaser-diorama) as `@delacannon/phaser-diorama` (installing from there needs a GitHub token in your `.npmrc`; npm is the simpler choice).

Needs Phaser `^4.2.0` and the WebGL renderer. ES module with TypeScript types. Without a bundler, load the script build after Phaser and use the global `Diorama`:

```html
<script src="https://cdn.jsdelivr.net/npm/phaser@4/dist/phaser.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/phaser-diorama@1/dist/phaser-diorama.min.js"></script>
```

## Quick start

```ts
import * as Phaser from 'phaser';
import {
  DioramaPlugin,
  Entity,
  AnimationSheet,
  type LevelData,
} from 'phaser-diorama';

class Blob extends Entity {
  override size = { x: 16, y: 16 }; // 2D collision box on the map
  override animSheet = new AnimationSheet('blob', 64, 64); // Phaser texture key, frame size
  override init(
    x: number,
    y: number,
    settings?: Record<string, unknown>,
  ): void {
    super.init(x, y, settings);
    this.addAnim('idle', 0.1, [0, 1, 2, 1]);
  }
}

class Game extends Phaser.Scene {
  declare diorama: DioramaPlugin; // added by the plugin

  preload(): void {
    this.load.image('tiles', 'tiles.png'); // tileset with 64 px tiles
    this.load.image('blob', 'blob.png');
  }

  create(): void {
    const diorama = this.diorama.setup({ fov: 75 }); // renderer, camera, world and view
    diorama.world.registerEntities({ Blob }); // names used in the level data
    diorama.loadLevel(level); // or levelFromTilemap(tilemap) for Tiled
    diorama.renderer.setFog(0x041928, 128, 512);
    diorama.camera.setPosition(160, 160, 0);
  }

  override update(): void {
    const camera = this.diorama.camera; // turn slowly on the spot
    camera.setRotation(0, 0, camera.rotation[1] + 0.5 * this.diorama.tick);
  }
}

// 0 = empty, other numbers are 1-based tiles of the tileset
const rows = ['#####', '#...#', '#...#', '#...#', '#####'];
const grid = (wall: number, open: number): number[][] =>
  rows.map((r) => [...r].map((c) => (c === '#' ? wall : open)));
const level: LevelData = {
  entities: [{ type: 'Blob', x: 150, y: 100 }],
  layer: [
    { name: 'floor', tilesize: 64, tilesetName: 'tiles', data: grid(0, 1) },
    { name: 'ceiling', tilesize: 64, tilesetName: 'tiles', data: grid(0, 2) },
    { name: 'walls', tilesize: 64, tilesetName: 'tiles', data: grid(3, 0) },
    { name: 'collision', tilesize: 64, data: grid(1, 0) },
  ],
};

new Phaser.Game({
  type: Phaser.WEBGL,
  plugins: { scene: [DioramaPlugin.config()] }, // every scene gets this.diorama
  scene: [Game],
});
```

Continue with the **[guide](https://delacannon.github.io/phaser-diorama/docs.html)** — 18 chapters from the first scene to troubleshooting — and the [API reference](https://delacannon.github.io/phaser-diorama/docs.html#/api), generated from the sources. Both are also in this repository as Markdown: [guide](demo/public/docs/guide/README.md), [API](demo/public/docs/api/README.md).

## Features

- **Levels** from Weltmeister JSON, from Tiled / Phaser tilemaps (`levelFromTilemap()`), or built in code. Floor, ceiling and wall layers may use different tilesets; animated tiles.
- **Heights, stairs and ramps:** per tile floor and ceiling heights, stepped stairs and smooth ramps, with physics that walks up and down them.
- **Storeys:** up to 8 storeys stacked in one level, rooms above rooms; entities climb stairs between them and fall through holes. Built visually with the [level editor](https://delacannon.github.io/phaser-diorama/editor.html).
- **Diagonal walls:** 45° wall tiles for octagonal rooms and angled corridors; entities slide along them, bouncy ones reflect.
- **Entities** with arcade style physics and tile collision, a body height for 3D overlap tests, pooling, billboards or free standing quads, grid sheets, atlas frames, Phaser animations and `flipX`.
- **Lighting:** baked light map layers in any colour, up to 6 dynamic point lights, ambient tint, flashes, fog, a 360° sky panorama.
- **Runtime level editing:** change tiles, floor and ceiling heights, stairs and ramps, carve and fill walls — lifts, sinking blocks, gates, destructible walls, endless generated worlds. Only the affected sectors are rebuilt.
- **Cameras:** first person, chase, side view or top-down; `screenToWorld()` and `worldToScreen()` for picking and for UI anchored to the world.
- **Phaser integration:** the 3D view is a Phaser Image (tint, filters, camera effects, any Game Object on top); scene pause and `time.timeScale` apply; WebGL context loss is handled; textures come from Phaser's Texture Manager.
- **HUD:** an engine HUD with canvas or Phaser bitmap fonts, or plain Phaser Text over the view.
- **Fast:** portal culling over sectors, static meshes uploaded once, batched quads, a cull distance; also a palette mode, a see-through hole for third person cameras and side by side stereo.

<p align="center"><img src="docs/games.png" alt="Screenshots of the 16 example games" width="100%"></p>

## Repository

| Path                                   | What                                                                                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/diorama`](packages/diorama) | The plugin, published to npm as [`phaser-diorama`](https://www.npmjs.com/package/phaser-diorama). Fully documented sources, unit tests.               |
| [`demo`](demo)                         | The demo site: start page, 23 example games, level editor, documentation. Deployed to GitHub Pages by [`.github/workflows/pages.yml`](.github/workflows/pages.yml). |
| [`demo/public/docs`](demo/public/docs) | The guide and the API reference as Markdown.                                                                                                          |

```sh
pnpm install
pnpm dev          # demo site at http://localhost:5173
pnpm test         # plugin unit tests (vitest)
pnpm typecheck    # plugin, demo, docs samples and links
pnpm build        # plugin (ESM + types + script build) and the static demo site in demo/dist
```

## Credits

Based on [TwoPointFive](https://github.com/phoboslab/twopointfive) by Dominic Szablewski (MIT). Built for [Phaser](https://phaser.io). Fonts on the demo site: Silkscreen and Pixelify Sans (SIL Open Font License).

## License

[MIT](LICENSE)
