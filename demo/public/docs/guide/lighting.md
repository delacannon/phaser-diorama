# Lighting, sky and fog

The plugin has several independent ways to light a level and to set its mood. Light maps tint the static level tile by tile, dynamic point lights add light around moving sources, the ambient tint and flashes change the whole world at once, the sky fills open ceilings, and fog fades out the distance.

## Light maps

A light map gives every tile a color that its floor, ceiling and wall faces are multiplied with. It is the main tool for dark corridors, lit rooms and coloured areas, and it costs nothing at runtime because the colors are baked into the static world meshes when the level is loaded.

The `light` layer of a level works like in the original engine: its values are 1-based tile numbers of a tileset image, and the color of a tile number is the color of the **top left pixel** of that tile in the image. 0, and numbers beyond the last tile of the tileset, mean full brightness. The tiles of the light tileset have the same size as the level's tiles.

```ts
// A tileset whose tiles are filled with shades of grey and a few colors
const light: LevelLayer = { name: 'light', tilesize: 64, tilesetName: 'light-tiles', data: lightData };
```

Instead of a tileset, a light layer can give the colors directly in a `colors` grid of 0xRRGGBB numbers. Here 0 is black, not "no light"; use 0xffffff for full brightness. The `data` grid is required by the layer type but not used in this case:

```ts
const light: LevelLayer = { name: 'light', tilesize: 64, data: [], colors: [
	[0xffffff, 0xffffff, 0x808080],
	[0xffffff, 0xffd0a0, 0x404040]
] };
```

A level may have more light layers, named `light-` followed by anything (for example `light-colors` or `light-torches`). All light layers are multiplied tile by tile, which makes it easy to keep brightness and color in separate layers. In a level with heights, the generated faces (walls, risers, steps) are tinted with the light of the tile they belong to.

Entities pick up the light map too: while `entity.dynamicLight` is true (the default), the sprite is tinted with the light of the tile its centre is on, so a monster walking into a dark corridor gets darker.

## Dynamic point lights

Point lights add light around a position and fade out to nothing at their radius. They are computed per pixel and affect the level and the entities. There are two kinds:

- **Entity lights.** Set `entity.light = { r, g, b, radius }` to make an entity carry a light. It sits above the centre of the entity's box, at half the height of its sprite, or at `light.z` above `pos.z` if you give a `z`. Set it back to null to switch it off.
- **Free lights.** Push `PointLight` objects, `{ x, y, z, radius, r, g, b }`, into `world.lights`. `x` and `y` are map positions and `z` is the height above the base floor. The list is emptied when a level is loaded or cleared.

```ts
class Torch extends Entity {
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.light = { r: 1.2, g: 0.8, b: 0.4, radius: 160 };
	}

	override update(): void {
		super.update();
		// Flicker: change the values every frame
		this.light!.radius = 150 + Math.random() * 20;
	}
}

// A light that is not attached to an entity
diorama.world.lights.push({ x: 320, y: 192, z: 40, radius: 200, r: 0.2, g: 0.4, b: 1 });
```

Color components may exceed 1 for strong lights. The values are read every frame, so lights are animated by changing them.

At most **six** lights (`MAX_LIGHTS`) are applied in a frame: the ones closest to the camera, measured on the map without the height. Lights cost fill rate, because every pixel of the world is lit by all active lights. The lighting shader is only compiled and used while there is at least one light, so levels without dynamic lights do not pay for them. The lantern of [Wisp Hollow](../../../maze.html) is an entity light that dims as it runs out of oil; the bolts, missiles, particles and wisps of [Wisp Hunt](../../../fps.html) carry lights as well.

## Ambient tint and flashes

`world.ambient` multiplies the colors of the whole world, including entities, in addition to the light map. Values below 1 dim the world; unequal values tint it:

```ts
diorama.world.ambient = { r: 0.5, g: 0.55, b: 0.7 }; // a cold, dark night
```

`world.flash(color, duration, strength)` lights up the whole world briefly, for lightning, explosions or muzzle flashes. The color (0xRRGGBB, white by default) is added to the ambient tint and fades out linearly over `duration` seconds (0.25 by default); `strength` scales it. A new flash replaces one that is still fading. A flash also brightens the sky. For a flash of the screen itself, including the HUD, use `hud.flash()` of the [engine HUD](./hud.md) or a Phaser camera flash.

## The sky

A `Sky` is a panorama that is drawn behind the world wherever a tile has no ceiling. It wraps around horizontally through 360 degrees and moves with the camera's yaw and pitch:

```ts
this.load.image('sky', 'assets/sky.png'); // in preload()

diorama.world.sky = new Sky(diorama.image('sky'));
diorama.world.sky.repeat = 2;            // the image repeats twice around the circle
diorama.world.sky.color.r = 0.8;         // tint, e.g. for the time of day
```

`visibleHeight` (0.6 by default) is the fraction of the image height that is visible at once; the visible part is centred on the vertical middle of the image when the camera looks straight ahead. The sky is not affected by fog or lights, but it is tinted by `color` and brightened by `world.flash()`. Unlike the level, the sky is kept when a level is cleared or another one is loaded; set `world.sky = null` to remove it.

Where there is neither ceiling nor sky, the background color shows: `world.clearColor`, an `[r, g, b]` array with components from 0 to 1, or black if it is null.

## Fog

Fog fades the world towards a color with the distance from the camera. It is a setting of the shared renderer:

```ts
diorama.renderer.setFog(0x041928, 128, 512);
```

The fragments take on more and more of the fog color between the depths `near` and `far` (in world units along the view direction), up to `max`. By default `max` is 0.8, like in the original engine, so distant walls stay faintly visible. With a `max` of 1 the distance vanishes completely, which looks best together with a matching background color and `world.cullDistance`, so that nothing beyond the fog is drawn at all:

```ts
const FOG = 0x101018;
diorama.renderer.setFog(FOG, 200, 900, 1);
diorama.world.clearColor = [0x10 / 255, 0x10 / 255, 0x18 / 255];
diorama.world.cullDistance = 900;
```

`setFog()` without arguments, or with `false`, switches the fog off. The HUD and the sky are never fogged. Because the renderer is shared by all scenes of a game, set the fog in every scene's `create()`.
