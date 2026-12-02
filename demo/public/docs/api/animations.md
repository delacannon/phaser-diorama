# API reference: animations

Frame sequence animations (Animation) and the sprite sheets they play (AnimationSheet)

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## Animation

*class* - `src/animations/Animation.ts`

```ts
class Animation
```

Frame sequence animation, driven by the shared Timer clock. An Animation only
computes which frame of its sequence is current (`tile`); whoever displays it reads
that value. Entities create their animations with `Entity.addAnim()` and show the
`currentAnim`; animations for world tiles are passed to the World, which updates
them once per frame.

### Animation.sheet

```ts
readonly sheet: AnimationSheet | null
```

The sprite sheet the frame numbers refer to, or null. The Animation
itself only stores it.

### Animation.frameTime

```ts
frameTime: number
```

Duration of each frame, in seconds. Must be greater than 0.

### Animation.sequence

```ts
sequence: readonly number[]
```

The frame numbers to play, in order (0 based). Must not be empty.

### Animation.stop

```ts
stop: boolean
```

If true the animation stops at the last frame of the sequence after
playing it once, instead of looping. Default false.

### Animation.timer

```ts
readonly timer: Timer
```

Measures the time since the animation was started or last rewound; `update()`
derives the current frame from it. It runs on the global `Timer.time` clock.

### Animation.frame

```ts
frame: number
```

Index of the current frame within `sequence` (0 based). Set by `update()`.

**Default:** `0`

### Animation.tile

```ts
tile: number
```

The current frame number on the sheet (0 based): `sequence[frame]`. This is the
value to pass to `Tile.setTile()`. Set by `update()`.

### Animation.loopCount

```ts
loopCount: number
```

How many times the whole sequence has been played since the animation was started
or last rewound. Set by `update()`.

**Default:** `0`

### Animation.constructor

```ts
new Animation(sheet: AnimationSheet | null, frameTime: number, sequence: readonly number[], stop?: boolean)
```

#### Parameters

- `sheet` - The sprite sheet the frame numbers refer to, or null. The Animation itself only stores it.
- `frameTime` - Duration of each frame, in seconds. Must be greater than 0.
- `sequence` - The frame numbers to play, in order (0 based). Must not be empty.
- `stop` - If true the animation stops at the last frame of the sequence after playing it once, instead of looping. Default false.

### Animation.rewind

```ts
rewind(): this
```

Restarts the animation from the first frame of the sequence and resets `loopCount`.

**Returns:** This Animation, so the call can be chained (e.g. when assigning it to `Entity.currentAnim`).

### Animation.gotoFrame

```ts
gotoFrame(f: number): void
```

Jumps to a frame of the sequence and continues playing from the start of that
frame. Updates `frame`, `tile` and `loopCount` immediately.

#### Parameters

- `f` - Index of the frame within `sequence` (0 based).

### Animation.gotoRandomFrame

```ts
gotoRandomFrame(): void
```

Jumps to a random frame of the sequence, e.g. to keep several instances of the
same animation from playing in sync.

### Animation.update

```ts
update(): void
```

Computes `frame`, `tile` and `loopCount` from the time elapsed on the animation's
timer. Call it once per frame; `Entity.update()` does so for the entity's
`currentAnim` and the World for the animations of world tiles.

## AnimationSheet

*class* - `src/animations/AnimationSheet.ts`

```ts
class AnimationSheet
```

Describes the frames of a sprite: a Phaser texture key plus either the size of one
frame of a regular grid, or the frames of a Phaser texture atlas. The image (and the
atlas frames) are resolved lazily through the Diorama plugin. Frames are numbered
from 0: row by row from the top left for a grid, in the given order for an atlas.

Assign one to `Entity.animSheet` and add animations with `Entity.addAnim()`:

```ts
class Blob extends Entity {
    // A grid of 64x64 pixel frames
    override animSheet = new AnimationSheet('blob', 64, 64);
}

class Knight extends Entity {
    // Frames of an atlas loaded with this.load.atlas('knight', ...), by name
    override animSheet = AnimationSheet.atlas('knight', ['idle', 'walk1', 'walk2']);
}
```

### AnimationSheet.key

```ts
readonly key: string
```

Phaser texture key of the sprite sheet image. The texture has to be
loaded by the time the first entity that uses the sheet is initialized.

### AnimationSheet.width

```ts
width: number
```

Width of one frame, in pixels. For atlas sheets this is the untrimmed
width of the first frame, set when the sheet is resolved.

### AnimationSheet.height

```ts
height: number
```

Height of one frame, in pixels. Default: `width`.

### AnimationSheet.image

```ts
image: DioramaImage | null
```

The texture of the sheet, or null until it has been resolved. `Entity.init()` sets
it on first use by looking up `key` with the plugin's `image()` method.

**Default:** `null`

### AnimationSheet.frameNames

```ts
frameNames: readonly (string | number)[] | null | undefined
```

For atlas sheets: the names of the Phaser texture frames to use, in frame number
order, or null for all frames of the texture in the order Phaser lists them.
Undefined for grid sheets.

### AnimationSheet.frames

```ts
frames: SheetFrame[] | null
```

For atlas sheets: the resolved frames, by frame number. Null for grid sheets and
until the plugin has resolved the sheet (`DioramaPlugin.resolveSheet()`).

**Default:** `null`

### AnimationSheet.constructor

```ts
new AnimationSheet(key: string, width: number, height?: number)
```

#### Parameters

- `key` - Phaser texture key of the sprite sheet image. The texture has to be loaded by the time the first entity that uses the sheet is initialized.
- `width` - Width of one frame, in pixels. For atlas sheets this is the untrimmed width of the first frame, set when the sheet is resolved.
- `height` - Height of one frame, in pixels. Default: `width`.

### AnimationSheet.atlas

```ts
static atlas(key: string, frameNames?: readonly (string | number)[] | null): AnimationSheet
```

Creates a sheet from the frames of a Phaser texture: an atlas
(`this.load.atlas()`, `this.load.multiatlas()` with one image), a sprite sheet
(`this.load.spritesheet()`) or frames added by hand. Frames may have different
sizes and may be trimmed; rotated frames are not supported.

The size of the entity's sprite is taken from the untrimmed size of the first
frame.

#### Parameters

- `key` - Phaser texture key.
- `frameNames` - Names of the frames to use; their order defines the frame numbers used by `Entity.addAnim()`. Default: all frames of the texture.

**Returns:** The new sheet. It is resolved when the first entity using it is created.

### AnimationSheet.isAtlas

```ts
get isAtlas(): boolean
```

True for sheets made of atlas frames, false for regular grids.

### AnimationSheet.setFrames

*internal*

```ts
setFrames(names: readonly (string | number)[], frames: SheetFrame[], width: number, height: number): void
```

Sets the resolved frames of an atlas sheet. Called by the plugin.

#### Parameters

- `names` - Phaser frame name of each frame.
- `frames` - The frames, in frame number order.
- `width` - Untrimmed width of the first frame, in pixels.
- `height` - Untrimmed height of the first frame, in pixels.

### AnimationSheet.frameIndex

```ts
frameIndex(name: string | number): number
```

Returns the frame number of a Phaser frame of a resolved atlas sheet.

#### Parameters

- `name` - Phaser frame name (or index, for sprite sheets).

**Returns:** The frame number, or -1 if the sheet does not contain that frame.

## SheetFrame

*interface* - `src/animations/AnimationSheet.ts`

```ts
interface SheetFrame
```

One frame of an atlas sheet: where it sits in the texture and how it was trimmed.

### SheetFrame.x

```ts
x: number
```

Left edge of the frame's pixels in the texture, in pixels.

### SheetFrame.y

```ts
y: number
```

Top edge of the frame's pixels in the texture, in pixels.

### SheetFrame.width

```ts
width: number
```

Width of the frame's pixels in the texture (after trimming), in pixels.

### SheetFrame.height

```ts
height: number
```

Height of the frame's pixels in the texture (after trimming), in pixels.

### SheetFrame.realHeight

```ts
realHeight: number
```

Height of the untrimmed frame, in pixels; the sprite stands on its lower edge.

### SheetFrame.offsetX

```ts
offsetX: number
```

Horizontal offset of the center of the trimmed pixels from the center of the
untrimmed frame, in pixels (positive = right). 0 for untrimmed frames.

### SheetFrame.offsetY

```ts
offsetY: number
```

Vertical offset of the center of the trimmed pixels from the center of the
untrimmed frame, in pixels (positive = down). 0 for untrimmed frames.
