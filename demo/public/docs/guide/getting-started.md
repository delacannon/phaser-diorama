# Getting started

This chapter installs the plugin, builds a first scene with a small room you can look around in, and shows how to give `this.diorama` a type in TypeScript.

## Installing

The plugin is published on npm as `phaser-diorama`. It needs Phaser 4.2 or newer as a peer dependency and ships ES modules with type declarations:

```sh
pnpm add phaser phaser-diorama
# or
npm install phaser phaser-diorama
```

The game has to use Phaser's WebGL renderer. Set `type: Phaser.WEBGL` in the game config; with `Phaser.AUTO` the game falls back to the Canvas renderer on machines without WebGL, and `setup()` then throws an error. `DioramaPlugin.hasWebGL()` tells you in advance whether a WebGL context can be created, so you can show a message instead of starting the game.

## Without a bundler

The package also contains a minified build for a plain `<script>` tag, `dist/phaser-diorama.min.js`. Load it after Phaser; it reads the global `Phaser` object and puts all exports of the plugin on a global object named `Diorama`:

```html
<script src="https://cdn.jsdelivr.net/npm/phaser@4/dist/phaser.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/phaser-diorama@1/dist/phaser-diorama.min.js"></script>
<script>
	const { DioramaPlugin, Entity, AnimationSheet } = Diorama;
</script>
```

Everything in this guide works the same way with the global build; only the `import` lines are replaced by reading from `Diorama`.

## A first scene

The scene below loads a tileset, builds a level of one room in code and turns the camera slowly. It is complete: put a 192 x 64 pixel image with three 64 x 64 tiles (a floor, a ceiling and a wall texture, side by side) at `assets/tiles.png` and it runs.

```ts
import * as Phaser from 'phaser';
import { DioramaPlugin, type LevelData } from 'phaser-diorama';

// Tile numbers are 1-based positions in the tileset image; 0 means "no tile"
const FLOOR = 1, CEILING = 2, WALL = 3;
const rows = [
	'#######',
	'#.....#',
	'#.....#',
	'#..#..#',
	'#.....#',
	'#######'
];
// One grid per layer: `wall` where the plan has a '#', `open` everywhere else
const grid = (wall: number, open: number): number[][] =>
	rows.map(row => [...row].map(c => (c === '#' ? wall : open)));

const level: LevelData = {
	entities: [],
	layer: [
		{ name: 'floor', tilesize: 64, tilesetName: 'tiles', data: grid(0, FLOOR) },
		{ name: 'ceiling', tilesize: 64, tilesetName: 'tiles', data: grid(0, CEILING) },
		{ name: 'walls', tilesize: 64, tilesetName: 'tiles', data: grid(WALL, 0) },
		{ name: 'collision', tilesize: 64, data: grid(1, 0) }
	]
};

class Room extends Phaser.Scene {
	// Injected by the plugin; `declare` only tells TypeScript about it
	declare diorama: DioramaPlugin;

	constructor() {
		super('room');
	}

	preload(): void {
		this.load.image('tiles', 'assets/tiles.png');
	}

	create(): void {
		// Creates the camera, the world and the view (a Phaser Image) for this scene
		const diorama = this.diorama.setup({ fov: 75 });
		diorama.loadLevel(level);
		diorama.renderer.setFog(0x101820, 64, 400);
		// Map x, map y, height: in the room, north of the pillar, at eye level
		diorama.camera.setPosition(224, 128, 0);
	}

	override update(): void {
		// Turn by half a radian per second; `tick` is the frame time in seconds
		const camera = this.diorama.camera;
		camera.setRotation(0, 0, camera.rotation[1] + 0.5 * this.diorama.tick);
	}
}

new Phaser.Game({
	type: Phaser.WEBGL,
	width: 640,
	height: 400,
	plugins: { scene: [DioramaPlugin.config()] },
	scene: [Room]
});
```

Three calls do the work. `DioramaPlugin.config()` returns the entry for the `plugins.scene` list of the game config, `{ key: 'Diorama', plugin: DioramaPlugin, mapping: 'diorama' }`, which makes Phaser create one plugin instance per scene and put it on the scene as `this.diorama`. `this.diorama.setup()` creates what the scene needs to show a 3D view: a camera, an empty world and the view itself, a Game Object that is added to the scene's display list. It returns the plugin, so the calls can be chained. Finally `loadLevel()` builds the geometry of the level and spawns its entities.

The [Levels](./levels.md) chapter explains the layers of the level. The camera is placed with `camera.setPosition(x, y, height)` and turned with `camera.setRotation(pitch, roll, yaw)`; note the order of the rotation parameters, which the [Camera and picking](./camera.md) chapter explains together with the meaning of the height.

### The setup options

`setup()` takes an optional `DioramaConfig`. All members are optional:

| Option | Default | Meaning |
| --- | --- | --- |
| `width`, `height` | the game size | Logical size of the view, in pixels of the game. |
| `resolution` | `1` | Pixels of the render target per logical pixel. Below 1 gives a chunky retro look and saves fill rate; `window.devicePixelRatio` gives crisp pictures on high density screens. |
| `fov` | `75` | Vertical field of view, in degrees. |
| `near`, `far` | `1`, `10000` | Distances of the clipping planes, in world units. |
| `smooth` | `false` | Linear instead of pixelated scaling of the view. |
| `autoResize` | `true` unless a size is given | Follow the game size when Phaser's Scale Manager resizes. |
| `depth` | `-1000` | Depth of the view in the display list, so other Game Objects appear in front of it. |
| `bufferSize` | `2048` | Capacity of the renderer's quad batch. The renderer is shared by all scenes of the game, so only the value of the first `setup()` of the game counts. |

`setup()` may be called more than once; calls after the first are ignored until the scene has shut down and started again. The resolution and size can be changed later with `diorama.resize(width, height, resolution)`.

## Adding something to look at

Levels can contain entities, which are drawn as sprites. The [Entities](./entities.md) chapter covers them in depth; this is the shortest useful one, a sprite from a sheet of 64 x 64 frames that plays an animation:

```ts
import * as Phaser from 'phaser';
import { AnimationSheet, DioramaPlugin, Entity, type EntitySettings } from 'phaser-diorama';

class Blob extends Entity {
	// The collision box on the map, in pixels
	override size = { x: 16, y: 16 };
	// World units per sprite pixel: a 64 pixel frame becomes 32 units tall
	override scale = 0.5;
	// Phaser texture key and frame size of the sprite sheet
	override animSheet = new AnimationSheet('blob', 64, 64);

	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		// Name, seconds per frame, frame numbers (0-based)
		this.addAnim('crawl', 0.1, [0, 1, 2, 3, 2, 1]);
	}
}

class Room extends Phaser.Scene {
	declare diorama: DioramaPlugin;

	preload(): void {
		this.load.image('blob', 'assets/blob.png');
	}

	create(): void {
		const diorama = this.diorama.setup();
		// Level data refers to entity classes by name
		diorama.world.registerEntities({ Blob });
		// ...load a level, then spawn more at any time:
		diorama.world.spawnEntity(Blob, 160, 128);
	}
}
```

A level lists its entities as `{ type: 'Blob', x: 160, y: 128 }`; the type is the name the class was registered under with `world.registerEntities()`.

## Typing this.diorama

Phaser does not know about properties that plugins add to a scene, so TypeScript has to be told. The simplest way is a `declare` field in every scene class that uses the plugin, as in the examples above. `declare` produces no JavaScript; it only describes the property that Phaser injects.

If many scenes use the plugin, a small base class saves repeating it:

```ts
import * as Phaser from 'phaser';
import type { DioramaPlugin } from 'phaser-diorama';

export class DioramaScene extends Phaser.Scene {
	declare diorama: DioramaPlugin;
}

class Level1 extends DioramaScene {
	create(): void {
		this.diorama.setup();
	}
}
```

The property name is the `mapping` of the plugin entry. `DioramaPlugin.config('view3d')` would install the plugin as `this.view3d` instead, and the declared field has to use that name. The second parameter of `config()` is the key the plugin is registered with in Phaser's plugin manager, `Diorama` by default.

## Next steps

Read [Core concepts](./core-concepts.md) next. It explains the coordinate system, which you need for placing the camera and entities, and the order in which the plugin updates things during a frame.
