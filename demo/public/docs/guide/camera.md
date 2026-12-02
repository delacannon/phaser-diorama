# Camera and picking

Every scene that uses the plugin has one 3D camera, `diorama.camera`, a `PerspectiveCamera`. This chapter explains its conventions, shows the camera set-ups the example games use, and covers picking: finding the map position under a point of the screen, and the screen position of a point of the world.

## Position and rotation

```ts
const camera = this.diorama.camera;
camera.setPosition(mapX, mapY, height);
camera.setRotation(pitch, roll, yaw);
```

`setPosition()` takes the map position in pixels and a height. The height is stored unchanged as the vertical GL space coordinate, and in GL space the base floor lies half a tile below 0. A height of 0 therefore puts the camera half a tile above the base floor, at the middle of a regular wall, which is a good eye height for a first person view. To place the camera at `h` world units above the base floor, pass `h - world.tilesize / 2`. A player standing on a raised floor at `pos.z` gets the same eye height by passing `player.pos.z`.

`setRotation()` takes pitch, roll and yaw, in radians, in that order, while the `rotation` array stores them as `[pitch, yaw, roll]`. Read the current yaw as `camera.rotation[1]`. The position array is likewise `[map x, up, map y]`. Both orders are those of GL space, where y points up.

Both calls only store values; the view matrix is rebuilt from them when the frame is drawn, so the camera can be set any number of times per frame.

## Directions and angles

- **Yaw** turns the camera around the vertical axis. A yaw of 0 looks north, towards smaller map y. Positive yaw turns to the left: `Math.PI / 2` looks west, `-Math.PI / 2` looks east and `Math.PI` looks south. The direction the camera looks at, on the map, is `(-Math.sin(yaw), -Math.cos(yaw))`.
- **Pitch** tilts the view up and down: positive values look up, negative values look down.
- **Roll** tilts the view sideways, for leaning into curves.

Angles on the map, such as the result of `entity.angleTo()`, follow `Math.atan2`: 0 points east and `Math.PI / 2` south. A map angle and a yaw that look the same way are related by `yaw = -angle - Math.PI / 2`, and back by `angle = -yaw - Math.PI / 2`:

```ts
// Turn the camera towards an entity
const angle = player.angleTo(enemy);
camera.setRotation(0, 0, -angle - Math.PI / 2);
```

## Field of view and clipping

The vertical field of view is set with `setup({ fov })` and defaults to 75 degrees. To change it later, set `diorama.fov` and call `diorama.resize()` with the current size, which rebuilds the projection:

```ts
diorama.fov = 60;
diorama.resize(diorama.width, diorama.height);
```

The clipping planes are set with `setup({ near, far })` or with `camera.setProjection(fov, aspect, near, far)`. Later resizes keep them.

The plugin culls the level by sectors, using the horizontal field of view and the camera's yaw. When the camera pitches or rolls it sees more of the map to its sides, so the culling field of view is widened automatically by twice the sum of the absolute pitch and roll.

## Common set-ups

### First person

Put the camera at the centre of the player's box, at the height of its feet (which is half a tile above them in GL space), and turn it to the player's view angles. Do it after `super.update()` so that the camera uses the new position:

```ts
class FirstPersonPlayer extends Entity {
	yaw = 0;
	pitch = 0;

	override update(): void {
		const system = this.world.system;
		// Mouse look while the pointer is locked
		this.yaw -= system.mouseDelta.x * 0.003;
		this.pitch = limit(this.pitch - system.mouseDelta.y * 0.003, -1.2, 1.2);
		super.update();
		system.camera.setRotation(this.pitch, 0, this.yaw);
		system.camera.setPosition(this.pos.x + this.size.x / 2, this.pos.y + this.size.y / 2, this.pos.z);
	}
}
```

`diorama.mouseDelta` collects the mouse movement while the pointer is locked; ask for the lock with `diorama.requestMouseLock()` from a click handler (browsers only allow it in response to a user gesture). `diorama.requestFullscreen()` enters fullscreen and requests the lock as well. The player of [Wisp Hunt](../../../fps.html) adds view bobbing and a smoothed eye height for stairs.

### Chase camera

A camera behind a moving entity follows its heading: move back from the entity against the heading, raise the camera and look slightly down.

```ts
function chase(camera: PerspectiveCamera, target: Entity, heading: number, distance: number, above: number): void {
	const cx = target.pos.x + target.size.x / 2, cy = target.pos.y + target.size.y / 2;
	const x = cx - Math.cos(heading) * distance;
	const y = cy - Math.sin(heading) * distance;
	const tilesize = target.world.tilesize;
	camera.setPosition(x, y, target.pos.z + above - tilesize / 2);
	camera.setRotation(-Math.atan2(above, distance), 0, -heading - Math.PI / 2);
}
```

[Wisp Circuit](../../../race.html) smooths the position and leans the camera into curves with the roll parameter.

### Looking down at the level

Top-down and tilted views put the camera south of what it looks at, above it, and pitch it down. With a pitch of `p` radians and a distance `d` from the point of interest at height `h` above the base floor:

```ts
const p = 0.9, d = 400;
camera.setPosition(focusX, focusY + Math.cos(p) * d, h + Math.sin(p) * d - tilesize / 2);
camera.setRotation(-p, 0, 0);
```

A yaw of 0 keeps north at the top of the screen, which makes map directions and screen directions agree. [Wisp Arena](../../../arena.html), [Wisp Siege](../../../defense.html), [Wisp Crates](../../../puzzle.html) and [Wisp Tale](../../../jrpg.html) use this set-up with different pitches.

### Side views

For a side view, the camera stands south of the play area and looks north with no pitch. Map x becomes the screen's x axis and the height becomes the screen's y axis; the rows of the map behind the play plane become a background with real parallax. [Wisp Run](../../../shmup.html) and [Wisp Climb](../../../platform.html) work this way. [Wisp Rail](../../../rail.html) looks east down a long corridor instead (`yaw = -Math.PI / 2`).

### Cameras outside the map

The camera does not have to be inside the level. When it is outside of the map, for example high above a small level or beside it, the plugin draws all sectors within `world.cullDistance` instead of looking through portals, so the whole level is visible.

## Picking: from the screen to the map

`diorama.screenToWorld(viewX, viewY, height)` returns the map position that is shown at a point of the view, by intersecting the view ray with a horizontal plane at `height` above the base floor (0 by default). It returns null if the ray never reaches that plane, for example when the camera looks up.

```ts
this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
	const hit = this.diorama.screenToWorld(pointer.x, pointer.y);
	if (hit) {
		const tx = Math.floor(hit.x / this.diorama.world.tilesize);
		const ty = Math.floor(hit.y / this.diorama.world.tilesize);
		console.log(`clicked tile ${tx}, ${ty}`);
	}
});
```

The coordinates are logical pixels from the top left corner of the view. The view sits at the top left of the game with a scroll factor of 0, so as long as you do not move or scale it, `pointer.x` and `pointer.y` can be passed directly. Walls and heights are not taken into account: the result is where the ray meets the plane, even if a wall is in front of it. For a level with different floor heights, a good approximation is to pick at height 0, look up the floor height there with `world.getFloorHeight()`, and pick again at that height; one or two repetitions are usually enough. Stereo rendering is not taken into account either.

To avoid creating an object per call, pass your own result object as the fourth argument. [Wisp Arena](../../../arena.html) aims with it, and [Wisp Gambit](../../../cards.html) and [Wisp Siege](../../../defense.html) select cards, slots and tiles with it.

## From the map to the screen

`diorama.worldToScreen(x, y, height)` does the opposite: it returns where a point of the world appears in the view, in logical pixels from its top left corner, or null if the point is behind the camera. The result may lie outside of the view. Use it to keep Phaser Game Objects, such as name tags, health bars or speech bubbles, over entities:

```ts
const label = this.add.text(0, 0, 'Blob', { fontSize: '14px' }).setOrigin(0.5, 1).setScrollFactor(0);

// In update(), after the world has moved:
const p = this.diorama.worldToScreen(blob.pos.x + blob.size.x / 2, blob.pos.y + blob.size.y / 2, blob.pos.z + 40);
label.setVisible(!!p);
if (p) { label.setPosition(p.x, p.y); }
```

The label in the example has a scroll factor of 0, like the view, so that a scrolling main camera does not move it away from the view. [Wisp Tale](../../../jrpg.html) anchors its battle UI to the 3D world this way.
