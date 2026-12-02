# API reference: renderer

The WebGL renderer, its shader programs, cameras, quads, textures and stereo settings.

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## DioramaImage

*class* - `src/renderer/DioramaImage.ts`

```ts
class DioramaImage
```

A Phaser texture, prepared for the Diorama renderer (the equivalent of Impact's
`ig.Image` with the tpf additions).

It is a thin layer over Phaser's own classes:
 - the pixels come from a `Phaser.Textures.Texture` of the game's Texture Manager
   (`diorama.image(key)` looks it up by key);
 - the GPU side is a Phaser `WebGLTextureWrapper`, created through Phaser's renderer,
   so Phaser manages its lifetime and restores it after a context loss;
 - a tileset with expanded seams is drawn into a Phaser `CanvasTexture`.

The wrapper is the image's own (it does not share the one of the Phaser texture),
because a 3D world needs texture settings that must not depend on the game config:
no vertical flip, nearest magnification with linear minification, clamped edges.

Besides Phaser textures an image can be made from a plain image source or from raw
pixels (`fromPixels()`); the renderer's white texture is one of those.

### DioramaImage.key

```ts
readonly key: string
```

Key of the image; for images of Phaser textures the texture key.

### DioramaImage.texture

```ts
readonly texture: Phaser.Textures.Texture | null
```

The Phaser texture this image shows, or null for an image made from a plain image
source or from raw pixels.

### DioramaImage.source

```ts
readonly source: ImageSource | null
```

The image the pixels are read from: the source image of the Phaser texture, the
plain image source given to the constructor, or null for raw pixels.

### DioramaImage.width

```ts
readonly width: number
```

Logical width of the image in pixels. Tile and frame positions refer to this size.

### DioramaImage.height

```ts
readonly height: number
```

Logical height of the image in pixels.

### DioramaImage.textureWidth

```ts
textureWidth: number
```

Width of the uploaded texture in pixels; larger than `width` once seams are
expanded. UV coordinates are fractions of this.

### DioramaImage.textureHeight

```ts
textureHeight: number
```

Height of the uploaded texture in pixels; larger than `height` once seams are
expanded.

### DioramaImage.seamsExpanded

```ts
seamsExpanded: boolean
```

True once `expandSeams()` has redrawn the image with a border around each tile.
Tiles are then `tilesize + 2` pixels apart in the texture.

**Default:** `false`

### DioramaImage.glTexture

```ts
glTexture: GLTexture | null
```

The texture on the GPU, or null until the renderer uploads the image on first use
(and after `Renderer.deleteTexture()`). Owned by Phaser's renderer.

**Default:** `null`

### DioramaImage.dirty

```ts
dirty: boolean
```

True if the pixels have changed and have to be uploaded again before the next
draw. Set by `refresh()` and `expandSeams()`, cleared by the renderer.

**Default:** `true`

### DioramaImage.uploadSource

```ts
uploadSource: ImageSource | null
```

What gets uploaded: `source`, or the canvas of the seam expanded copy.

### DioramaImage.pixels

```ts
pixels: Uint8Array | null
```

Raw RGBA bytes (4 per pixel, not premultiplied) of an image made with
`fromPixels()`; null otherwise.

**Default:** `null`

### DioramaImage.constructor

```ts
new DioramaImage(key: string, source: Phaser.Textures.Texture | ImageSource | null, width?: number, height?: number)
```

#### Parameters

- `key` - Key of the image; for images of Phaser textures the texture key.
- `source` - The Phaser texture to show, a plain image source, or null for an image whose pixels are set otherwise (`fromPixels()`).
- `width` - Optional. Logical width in pixels. Default: the width of the source image, or 1 without one.
- `height` - Optional. Logical height in pixels. Default: the height of the source image, or 1 without one.

### DioramaImage.fromPixels

```ts
static fromPixels(key: string, pixels: Uint8Array, width: number, height: number): DioramaImage
```

Creates an image from raw RGBA bytes instead of a Phaser texture.

#### Parameters

- `key` - Key of the image.
- `pixels` - RGBA bytes, 4 per pixel, row by row from the top, not premultiplied.
- `width` - Width in pixels.
- `height` - Height in pixels.

**Returns:** The new image.

### DioramaImage.refresh

```ts
refresh(): void
```

Marks the image for another upload. Call it after the pixels of the Phaser texture
have changed, e.g. after drawing into a `CanvasTexture`:
`diorama.image(key).refresh()`. An image with expanded seams is expanded again.

### DioramaImage.getPixel

```ts
getPixel(x: number, y: number, out?: {
	r: number;
	g: number;
	b: number;
	a: number;
}): {
	r: number;
	g: number;
	b: number;
	a: number;
}
```

Reads the color of one pixel of the (not seam expanded) image, through Phaser's
Texture Manager for Phaser textures.

#### Parameters

- `x` - Horizontal position in pixels, from the left.
- `y` - Vertical position in pixels, from the top.
- `out` - Optional. Object to store the result in.

**Returns:** The color with components from 0 to 1. Opaque white if the pixel can not be read (outside of the image, or an image without readable pixels).

### DioramaImage.expandSeams

```ts
expandSeams(tilesize: number): void
```

Redraws the tileset into a slightly larger texture with a 1px border
(a copy of the neighbouring pixels) around each tile. This avoids
visible seams when the GPU samples slightly outside of a tile.

The copy is a Phaser `CanvasTexture` with the key `__diorama_seams_<key>`. Only
images of Phaser textures can be expanded; for others this does nothing.

#### Parameters

- `tilesize` - Size of one (square) tile of the tileset, in pixels.

### DioramaImage.destroy

```ts
destroy(): void
```

Frees what the image created in the Texture Manager (the seam expanded copy). The
GL texture is freed by `Renderer.deleteTexture()`. The Phaser texture itself is
not touched.

## OrthoCamera

*class* - `src/renderer/OrthoCamera.ts`

```ts
class OrthoCamera implements Camera
```

2D camera for the HUD (also used by the Sky). The origin is the top left corner,
x points right and y points down; the visible area is `width` x `height` units
and z ranges from -1000 to 1000. The projection is fixed at construction: create a
new OrthoCamera to change the size.

In stereo mode the Renderer replaces this camera's matrices and shows its content
on a plane floating in front of the viewer (see StereoSettings).

### OrthoCamera.width

```ts
readonly width: number
```

Width of the visible area, in HUD pixels.

### OrthoCamera.height

```ts
readonly height: number
```

Height of the visible area, in HUD pixels.

### OrthoCamera.aspect

```ts
aspect: number
```

Aspect ratio of the view, `width / height`. Set in the constructor; not used by
the projection.

### OrthoCamera.depthTest

```ts
depthTest: boolean
```

Whether the depth test is enabled while this camera is current. Off by default,
so quads are layered in the order they are drawn.

**Default:** `false`

### OrthoCamera.constructor

```ts
new OrthoCamera(width: number, height: number)
```

#### Parameters

- `width` - Width of the visible area, in HUD pixels.
- `height` - Height of the visible area, in HUD pixels.

### OrthoCamera.projection

```ts
projection(): Mat4
```

Returns the orthographic projection matrix.

**Returns:** The projection matrix. Always the same instance; do not modify it.

### OrthoCamera.view

```ts
view(): Mat4
```

Returns the view matrix, which is always the identity matrix.

**Returns:** The view matrix. Always the same instance; do not modify it.

## PerspectiveCamera

*class* - `src/renderer/PerspectiveCamera.ts`

```ts
class PerspectiveCamera implements Camera
```

The 3D camera. The world uses the 2D map's x/y as the ground plane and z
as height; internally (GL space) y points up, so `position` is stored as
[x, z, y] and `rotation` as [pitch, yaw, roll] - exactly like the original.

The plugin creates one and exposes it as `DioramaPlugin.camera`. Use
`setPosition()` and `setRotation()` to move it, and `setProjection()` to change
the field of view, aspect ratio or clipping planes.

### PerspectiveCamera.fov

```ts
fov: number
```

Vertical field of view in degrees. Changing the property directly does
not update the projection matrix; use `setProjection()`.

### PerspectiveCamera.near

```ts
near: number
```

Distance of the near clipping plane, in world units. Changing the
property directly does not update the projection matrix; use `setProjection()`.

### PerspectiveCamera.far

```ts
far: number
```

Distance of the far clipping plane, in world units. Changing the
property directly does not update the projection matrix; use `setProjection()`.

### PerspectiveCamera.position

```ts
readonly position: Float32Array<ArrayBuffer>
```

Position of the camera in GL space: [map x, up, map y]. Changes take effect the
next time `view()` is called. See `setPosition()` for the map based order.

### PerspectiveCamera.rotation

```ts
readonly rotation: Float32Array<ArrayBuffer>
```

Rotation of the camera in radians: [pitch, yaw, roll]. Yaw is the view angle on
the 2D map. Changes take effect the next time `view()` is called.

### PerspectiveCamera.aspect

```ts
aspect: number
```

Aspect ratio of the view, width / height. Changing it directly does not update
the projection matrix; use `setProjection()`.

### PerspectiveCamera.depthTest

```ts
depthTest: boolean
```

Whether the depth test is enabled while this camera is current.

**Default:** `true`

### PerspectiveCamera.constructor

```ts
new PerspectiveCamera(fov: number, aspect: number, near: number, far: number)
```

#### Parameters

- `fov` - Vertical field of view in degrees. Changing the property directly does not update the projection matrix; use `setProjection()`.
- `aspect` - Aspect ratio of the view, width / height.
- `near` - Distance of the near clipping plane, in world units. Changing the property directly does not update the projection matrix; use `setProjection()`.
- `far` - Distance of the far clipping plane, in world units. Changing the property directly does not update the projection matrix; use `setProjection()`.

### PerspectiveCamera.setProjection

```ts
setProjection(fov: number, aspect: number, near?: number, far?: number): void
```

Stores the given values in `fov`, `aspect`, `near` and `far` and rebuilds the
projection matrix from them.

#### Parameters

- `fov` - Vertical field of view in degrees.
- `aspect` - Aspect ratio of the view, width / height.
- `near` - Optional. Distance of the near clipping plane, in world units. Default is the current `near`.
- `far` - Optional. Distance of the far clipping plane, in world units. Default is the current `far`.

### PerspectiveCamera.setRotation

```ts
setRotation(x: number, y: number, z: number): void
```

Sets the rotation of the camera. Note the order of the parameters differs from
the order in which the values are stored in `rotation` ([pitch, yaw, roll]).

#### Parameters

- `x` - Pitch in radians.
- `y` - Roll in radians.
- `z` - Yaw in radians (the view angle on the 2D map).

### PerspectiveCamera.setPosition

```ts
setPosition(x: number, y: number, z: number): void
```

Sets the position of the camera from a map position and a height. The values
are written to `position` unchanged, as [x, z, y].

#### Parameters

- `x` - Horizontal position on the 2D map, in pixels.
- `y` - Vertical position on the 2D map, in pixels.
- `z` - Height, stored as the GL space y (up) coordinate of the camera.

### PerspectiveCamera.projection

```ts
projection(): Mat4
```

Returns the perspective projection matrix.

**Returns:** The projection matrix. Always the same instance; do not modify it.

### PerspectiveCamera.view

```ts
view(): Mat4
```

Rebuilds the view matrix from `rotation` and `position` and returns it. The
matrix is roll (around z) * pitch (around x) * yaw (around y) * translation, each
with the negated camera value.

**Returns:** The view matrix. Always the same instance, overwritten by the next call.

## Program

*class* - `src/renderer/Program.ts`

```ts
class Program
```

A compiled and linked shader program with all its uniform locations collected.
The Renderer creates its programs lazily from the sources built by
`createShaderSource()`; a custom program can be made current with
`Renderer.setProgram()`.

### Program.program

```ts
readonly program: WebGLProgram
```

The linked WebGL program.

### Program.uniform

```ts
readonly uniform: Record<string, WebGLUniformLocation | null>
```

The locations of all uniforms declared in the vertex and fragment source, by
name. A location is null if the uniform is declared but not active in the linked
program; names that are not declared at all are missing (undefined).

### Program.constructor

```ts
new Program(gl: WebGLRenderingContext, vertexSource: string, fragmentSource: string)
```

Compiles both shaders, binds the attribute names in `ATTRIBUTES` to their fixed
locations, links the program and collects the uniform locations.

#### Parameters

- `gl` - The WebGL context to create the program in.
- `vertexSource` - GLSL source of the vertex shader.
- `fragmentSource` - GLSL source of the fragment shader.

**Throws:** Error if a shader does not compile or the program does not link, unless the WebGL context is lost.

## Quad

*class* - `src/renderer/Quad.ts`

```ts
class Quad
```

The Quad is the heart of Diorama. Everything that's drawn on the
screen is drawn through a Quad or, like the TileMesh, generated from Quads.

Compared to the original (6 vertices * 9 floats = 216 bytes) this port uses
indexed rendering and packed vertex colors:

struct vert {
  float x, y, z;  // words 0, 1, 2
  float u, v;     // words 3, 4
  uint8 r, g, b, a; // word 5
}
4 verts * 6 words = 24 words = 96 bytes

Vertex order: 0 = (-w/2, -h/2), 1 = (+w/2, -h/2), 2 = (-w/2, +h/2), 3 = (+w/2, +h/2)

A Quad has no means to draw itself. It can only copy itself into another
buffer; the Renderer collects all quads with the same texture and draws
them in one call (see `Renderer.pushQuad()`).

The vertex positions are in the space of the camera that is current when the
quad is drawn: GL space for the world, HUD pixels for an OrthoCamera.

### Quad.VERTEX_SIZE

```ts
static readonly VERTEX_SIZE = 6
```

Size of one vertex, in 32 bit words: x, y, z, u, v and the packed color.

**Default:** `6`

### Quad.VERTICES

```ts
static readonly VERTICES = 4
```

Number of vertices of a quad.

**Default:** `4`

### Quad.SIZE

```ts
static readonly SIZE: number
```

Size of one quad, in 32 bit words: `VERTEX_SIZE * VERTICES` = 24.

### Quad.BYTES

```ts
static readonly BYTES: number
```

Size of one quad, in bytes: `SIZE * 4` = 96.

### Quad.texture

```ts
texture: DioramaImage | null
```

The texture this quad is drawn with. Null draws it with the Renderer's plain
white texture, i.e. in the quad's color only.

### Quad.width

```ts
width: number
```

Width of the quad, along its local x axis. Use `setSize()` to change it: writing
the property directly does not update the vertices.

### Quad.height

```ts
height: number
```

Height of the quad, along its local y axis. Use `setSize()` to change it: writing
the property directly does not update the vertices.

### Quad.color

```ts
readonly color: {
	r: number;
	g: number;
	b: number;
	a: number;
}
```

The vertex color (tint) and alpha of the quad as floats 0..1, the same for all 4
vertices. Initially opaque white. Use `setColor()` and `setAlpha()` to change it:
writing the components directly does not update the vertices.

### Quad.position

```ts
readonly position: Float32Array<ArrayBuffer>
```

Position of the center of the quad: [x, y, z]. Use `setPosition()` to change it:
writing the elements directly does not update the vertices.

### Quad.rotation

```ts
readonly rotation: Float32Array<ArrayBuffer>
```

Rotation of the quad around its center, in radians: [around x, around y, around z].
Use `setRotation()` to change it: writing the elements directly does not update
the vertices.

### Quad._dirty

*internal*

```ts
_dirty: boolean
```

True when size, position or rotation changed since the vertex positions were
last computed. They are recomputed lazily by `copyToBuffer()`.

**Default:** `true`

### Quad._verts

*internal*

```ts
readonly _verts: Float32Array<ArrayBuffer>
```

The vertex data of the quad as floats (positions and UVs), `Quad.SIZE` elements
in the layout described in the class description.

### Quad._words

*internal*

```ts
readonly _words: Uint32Array<ArrayBuffer>
```

A 32 bit word view of the same memory as `_verts`. Used to write the packed
colors and to copy the quad into other buffers.

### Quad.constructor

```ts
new Quad(width?: number, height?: number, texture?: DioramaImage | null)
```

#### Parameters

- `width` - Optional. Width of the quad. Default 1.
- `height` - Optional. Height of the quad. Default 1.
- `texture` - Optional. The texture to draw the quad with, or null for the plain white texture. Default null.

### Quad.cornerLift

```ts
cornerLift: Float32Array | null
```

Offsets added to the height (GL y) of the four corners, or null for a regular
rectangle: bottom left, bottom right, top left, top right, as seen along the
quad's local axes. See `setCornerLift()`.

**Default:** `null`

### Quad.setCornerLift

```ts
setCornerLift(bottomLeft: number, bottomRight: number, topLeft: number, topRight: number): void
```

Moves the four corners of the quad up or down individually, turning the rectangle
into a trapezoid or (with two corners at the same point) a triangle. Used for the
sloped side faces of ramps. The texture coordinates follow the corners, so the
texture is cut by the sloped edge rather than squeezed (set the size first).

#### Parameters

- `bottomLeft` - Height offset of the corner at local (-x, -y), in world units.
- `bottomRight` - Height offset of the corner at local (+x, -y).
- `topLeft` - Height offset of the corner at local (-x, +y).
- `topRight` - Height offset of the corner at local (+x, +y).

### Quad.setSize

```ts
setSize(width: number, height: number): void
```

Sets the size of the quad. The quad stays centered on its position.

#### Parameters

- `width` - Width of the quad, along its local x axis.
- `height` - Height of the quad, along its local y axis.

### Quad.setPosition

```ts
setPosition(x: number, y: number, z: number): void
```

Sets the position of the center of the quad, in the space of the camera it is
drawn with. For world quads this is GL space (y = up), not the map order.

#### Parameters

- `x` - The x coordinate.
- `y` - The y coordinate.
- `z` - The z coordinate.

### Quad.setRotation

```ts
setRotation(x: number, y: number, z: number): void
```

Sets the rotation of the quad around its center. The rotation around z is
applied first, then y, then x. An unrotated quad lies in the x/y plane.

#### Parameters

- `x` - Rotation around the x axis, in radians.
- `y` - Rotation around the y axis, in radians.
- `z` - Rotation around the z axis, in radians.

### Quad.setUV

```ts
setUV(x1: number, y1: number, x2: number, y2: number): void
```

Sets the texture coordinates of the quad, as fractions (0..1) of the uploaded
texture. Vertices 0 and 2 (local -x) get `x1`, vertices 1 and 3 get `x2`;
vertices 0 and 1 (local -y) get `y1`, vertices 2 and 3 get `y2`. The default set
by the constructor is (0, 0, 1, 1), the whole texture.

A new quad uses (0, 0, 1, 1): the top row of the image is at the quad's lower
edge. That is the layout for the HUD, where y points down. For a quad that
stands in the world and should show its image upright, use `setUV(0, 1, 1, 0)`
(`Tile` does this for you).

#### Parameters

- `x1` - The u coordinate at the local -x edge.
- `y1` - The v coordinate at the local -y edge.
- `x2` - The u coordinate at the local +x edge.
- `y2` - The v coordinate at the local +y edge.

### Quad.setColor

```ts
setColor(c: Color): void
```

Sets the vertex color (tint) of the quad. Only r, g and b are copied; the alpha
of the quad is not changed (use `setAlpha()`). The components are clamped to
0..1 when they are packed into bytes.

#### Parameters

- `c` - The color. Its `a` component is ignored.

### Quad.setAlpha

```ts
setAlpha(a: number): void
```

Sets the alpha (opacity) of the quad.

#### Parameters

- `a` - The alpha, 0 (transparent) to 1 (opaque). Clamped to this range when packed.

### Quad.copyToBuffer

```ts
copyToBuffer(buffer: Uint32Array, index: number): void
```

Copies this quad into `buffer` (a word view of a vertex buffer) at the given word
index. Recomputes the vertex positions first if size, position or rotation
changed since the last copy.

#### Parameters

- `buffer` - The destination, a 32 bit word view of a vertex buffer.
- `index` - Index of the first word to write. `Quad.SIZE` words are written.

### Quad.setUVInBuffer

```ts
static setUVInBuffer(buffer: Float32Array, offset: number, x1: number, y1: number, x2: number, y2: number): void
```

Same as setUV(), but operates on quad number `offset` of a vertex buffer.
Used by TileMeshes to update the UVs of animated world tiles in place.

#### Parameters

- `buffer` - A float view of a vertex buffer made of quads.
- `offset` - Index of the quad in the buffer (in quads, not in words).
- `x1` - The u coordinate for vertices 0 and 2.
- `y1` - The v coordinate for vertices 0 and 1.
- `x2` - The u coordinate for vertices 1 and 3.
- `y2` - The v coordinate for vertices 2 and 3.

## Renderer

*class* - `src/renderer/Renderer.ts`

```ts
class Renderer
```

The Diorama WebGL renderer.

It runs inside Phaser's WebGL context (between Phaser's YieldContext and
RebindContext render nodes) and draws into a framebuffer that Phaser then
composites like any other texture.

Optimizations over the original renderer:
 - indexed quads with packed colors: 96 instead of 216 bytes per quad
 - world meshes live in static VBOs/VAOs and are uploaded exactly once;
   animated tiles only patch their own 96 bytes when their frame changes
 - a single projection * view matrix uniform, fog depth from the vertex shader
 - opaque world geometry is drawn without blending
 - no per frame allocations in the hot paths

The plugin creates one Renderer per Phaser game and exposes it as
`DioramaPlugin.renderer`. A frame is `begin()`, `render(callback)`, `end()`;
inside the callback a camera is set with `setCamera()` and geometry is submitted
with `pushQuad()` (dynamic quads, batched by texture and drawn with blending) and
`pushMesh()` (static world meshes, drawn immediately without blending).

### Renderer.bufferSize

```ts
readonly bufferSize: number
```

Capacity of the dynamic quad batch, in quads. When the batch is full it is
flushed (drawn) automatically.

### Renderer.gl

```ts
gl: GL
```

The WebGL context of the Phaser game. Replaced by `restore()`.

### Renderer.generation

```ts
generation: number
```

Incremented when the WebGL context was restored; invalidates all GL resources.
Resources remember the generation they were created in and are recreated when it
differs.

**Default:** `0`

### Renderer.width

```ts
width: number
```

Width of the render target, in pixels. Set by `setSize()` and by `begin()`.

**Default:** `0`

### Renderer.height

```ts
height: number
```

Height of the render target, in pixels. Set by `setSize()` and by `begin()`.

**Default:** `0`

### Renderer.drawCalls

```ts
drawCalls: number
```

Statistics of the last rendered frame: the number of draw calls. Updated at the
end of `render()`.

**Default:** `0`

### Renderer.quadCount

```ts
quadCount: number
```

Statistics of the last rendered frame: the number of quads drawn (in stereo mode
both eyes count). Updated at the end of `render()`.

**Default:** `0`

### Renderer.depthTest

```ts
depthTest: boolean
```

Whether the GL depth test is currently enabled. This mirrors the GL state: it is
set to true by `begin()` and then follows the `depthTest` of the camera passed to
`setCamera()`. Writing it does not change the GL state.

**Default:** `true`

### Renderer.wireframe

```ts
wireframe: boolean
```

When true, quads and meshes are drawn as lines (the 4 edges and one diagonal of
each quad) instead of filled triangles. A debugging aid.

**Default:** `false`

### Renderer.fog

```ts
fog: Fog | null
```

The current fog settings, or null if there is no fog. Use `setFog()` to change
them.

**Default:** `null`

### Renderer.alphaTest

```ts
alphaTest: number
```

Texels with less (premultiplied) alpha than this are discarded. A change takes
effect the next time the shader program is (re)applied, at the latest at the next
`begin()`.

**Default:** `0.8`

### Renderer.stereo

```ts
stereo: StereoSettings | null
```

Stereo settings; non-null while stereo mode is active. Use `setStereo()` to
change them.

**Default:** `null`

### Renderer.phaser

```ts
readonly phaser: Phaser.Renderer.WebGL.WebGLRenderer
```

The WebGL renderer of the Phaser game; textures are created and deleted through it.

### Renderer.whiteTexture

```ts
readonly whiteTexture: DioramaImage
```

A 1x1 opaque white texture. Used for quads without a texture, which are then
drawn in their vertex color only.

### Renderer.constructor

```ts
new Renderer(phaser: Phaser.Renderer.WebGL.WebGLRenderer, bufferSize?: number)
```

Creates the renderer. No GL resources are created here; that happens in the first
`begin()`.

#### Parameters

- `phaser` - The WebGL renderer of the Phaser game. Its context is drawn with, and textures are created through it.
- `bufferSize` - Optional. Capacity of the dynamic quad batch, in quads. Limited to 16384. Default 2048.

### Renderer.restore

```ts
restore(gl: WebGLRenderingContext): void
```

Call after the WebGL context was restored. All GL resources are recreated lazily:
this only stores the context and increments `generation`.

#### Parameters

- `gl` - The restored WebGL context.

### Renderer.setSize

```ts
setSize(width: number, height: number): void
```

Stores the size of the render target and, in stereo mode, recomputes the
viewports and projections of both eyes. Does not touch GL. `begin()` calls this
when the size it is given differs.

#### Parameters

- `width` - Width of the render target, in pixels.
- `height` - Height of the render target, in pixels.

### Renderer.begin

```ts
begin(framebuffer: WebGLFramebuffer | null, width: number, height: number): void
```

Takes over the GL state and binds the render target. Must be paired
with `end()`. Phaser's YieldContext/RebindContext nodes take care of
everything that is not explicitly reset in `end()`.

Creates the renderer's GL resources if needed (first frame, after a context
restore), sets the viewport to the whole target, enables the depth test (LEQUAL)
and premultiplied alpha blending, sets the clear color to opaque black,
re-enables the world effects and applies the shader program for the current
settings. It does not clear the target; call `clear()` for that.

#### Parameters

- `framebuffer` - The framebuffer to draw into, or null for the canvas.
- `width` - Width of the render target, in pixels.
- `height` - Height of the render target, in pixels.

### Renderer.end

```ts
end(): void
```

Ends the frame started with `begin()`: draws the quads still waiting in the
batch, unbinds the VAO and the texture and resets the depth function to LESS and
the depth mask to true. The framebuffer stays bound.

### Renderer.clear

```ts
clear(color: boolean, depth?: boolean, stencil?: boolean): void
```

Clears buffers of the bound render target. In stereo mode, inside the `render()`
callback, only the current eye's half is cleared. Quads still waiting in the
batch are not drawn first.

#### Parameters

- `color` - Whether to clear the color buffer, to the color set with `setClearColor()`.
- `depth` - Optional. Whether to clear the depth buffer. Default false.
- `stencil` - Optional. Whether to clear the stencil buffer. Default false.

### Renderer.setClearColor

```ts
setClearColor(r: number, g: number, b: number, a?: number): void
```

Sets the color used by `clear()`. `begin()` resets it to opaque black, so call
this after `begin()`.

#### Parameters

- `r` - Red component, 0..1.
- `g` - Green component, 0..1.
- `b` - Blue component, 0..1.
- `a` - Optional. Alpha component, 0..1. Default 1.

### Renderer.render

```ts
render(callback: (renderer: Renderer) => void): void
```

Renders one frame through `callback`; in stereo mode it is invoked once per eye,
with the viewport and scissor set to the left, then the right half of the render
target. The batch is flushed after each invocation, and `drawCalls` and
`quadCount` are updated at the end. Call between `begin()` and `end()`.

#### Parameters

- `callback` - Draws the scene: sets cameras and pushes quads and meshes. It receives this renderer.

### Renderer.setFog

```ts
setFog(color?: number | false, near?: number, far?: number, max?: number): void
```

Enables fog with the given color (0xRRGGBB); call without arguments or with
`false` to disable. The fog fades fragments towards the fog color between the
depths `near` and `far`, up to `max` (80% by default, like the original engine;
use 1 to let the world vanish completely, e.g. together with `world.cullDistance`
and a matching clear color). Quads waiting in the batch are
drawn with the previous settings first.

#### Parameters

- `color` - Optional. The fog color as 0xRRGGBB, or `false`/omitted for no fog.
- `near` - Optional. Depth (distance along the view direction, in world units) at which the fog starts. Default 0.
- `far` - Optional. Depth, in world units, at which the fog reaches its maximum. Default 0.
- `max` - Optional. Strength of the fog at `far` and beyond, 0..1. Default 0.8.

### Renderer.setEffectsEnabled

```ts
setEffectsEnabled(enabled: boolean): void
```

Temporarily switches all world effects (fog, dynamic lights, ambient
tint) off/on without touching their settings. Used for the HUD. The
see-through hole is switched with them; the palette is not affected. `begin()`
switches the effects on again at the start of every frame.

#### Parameters

- `enabled` - Whether the world effects are applied to the following draws.

### Renderer.setFogEnabled

```ts
setFogEnabled(enabled: boolean): void
```

Alias of setEffectsEnabled(), kept for the original fog on/off semantics. Note
that it switches all world effects, not only the fog.

#### Parameters

- `enabled` - Whether the world effects are applied to the following draws.

### Renderer.setAmbient

```ts
setAmbient(r: number, g: number, b: number): void
```

Sets the global tint of the world, each component may exceed 1 (flashes). The
vertex colors are multiplied by it. (1, 1, 1) is neutral. Not applied while the
effects are disabled.

#### Parameters

- `r` - Red factor; 1 = unchanged.
- `g` - Green factor; 1 = unchanged.
- `b` - Blue factor; 1 = unchanged.

### Renderer.setLights

```ts
setLights(count: number, positions?: Float32Array, colors?: Float32Array): void
```

Sets the dynamic point lights for the following draws. A light adds its color
to the fragments around it, fading out to nothing at its radius. The values are
copied. The lights stay set until this is called again.

#### Parameters

- `count` - Number of lights; limited to `MAX_LIGHTS`. 0 switches the lights off.
- `positions` - Optional. 4 floats per light: x, y (up), z in GL space and the radius in world units (at least 0.001). Without it all lights are black.
- `colors` - Optional. 3 floats per light: r, g, b (may exceed 1). Without it all lights are black.

### Renderer.setPalette

```ts
setPalette(colors: readonly number[] | null, dither?: number, gamma?: number): void
```

Restricts the output to a fixed palette (e.g. the 4 shades of a Game
Boy): every pixel becomes the palette color that matches its
brightness. Pass the colors (0xRRGGBB) from dark to bright, or null
to switch the palette off. The palette also applies to the HUD (it is not
one of the effects switched by `setEffectsEnabled()`). Changing the number of
colors makes the affected shader programs compile again.

#### Parameters

- `colors` - The palette colors as 0xRRGGBB, from dark to bright; null or an empty array switches the palette off.
- `dither` - Optional. Strength of the ordered dithering between shades, 0..1. Default 1.
- `gamma` - Optional. Exponent applied to the brightness before it is mapped; below 1 brightens the picture. Default 1.

### Renderer.setSeeThrough

```ts
setSeeThrough(x: number | null, y?: number, z?: number, radius?: number): void
```

Cuts a dithered, circular hole into all world geometry (the static
meshes) that lies in front of a point, so that this point - typically
the player's character - stays visible when something is in the way.
Entities and the HUD are not affected.

The position of the hole on screen is computed when a camera is set, so call
this before `setCamera()`. The hole only appears with a PerspectiveCamera.

#### Parameters

- `x` - GL space x (= map x) of the point; pass null to switch the hole off.
- `y` - Optional. GL space y (up) of the point. Default 0.
- `z` - Optional. GL space z (= map y) of the point. Default 0.
- `radius` - Optional. Radius of the hole around the point, in world units. Default 0.

### Renderer.setCamera

```ts
setCamera(camera: Camera): void
```

Makes a camera current for the following draws: draws the quads waiting in the
batch, uploads the camera's projection * view matrix and applies its `depthTest`.
The matrices are read now; call this again after moving the camera. Call between
`begin()` and `end()`.

In stereo mode, inside the `render()` callback, the projection is replaced by
the current eye's. A PerspectiveCamera is shifted sideways by half the eye
separation; an OrthoCamera (the HUD) is put on a plane `hudDistance` in front of
the head, rotated by the head pose.

#### Parameters

- `camera` - The camera to use.

### Renderer.setProgram

```ts
setProgram(program: Program, force?: boolean): void
```

Makes a shader program current and uploads the renderer's state to its uniforms
(texture unit, `alphaTest`, matrix, ambient tint and, where the program has them,
fog, palette, lights and a closed see-through hole). Quads waiting in the batch
are drawn with the previous program first.

The renderer calls this itself whenever a setting changes and in `begin()`, each
time with the program matching its settings, so a custom program stays current
only until then.

#### Parameters

- `program` - The program to use.
- `force` - Optional. Upload the uniforms even if `program` is already current. Default false.

### Renderer.setTexture

```ts
setTexture(texture: DioramaImage | null): void
```

Selects the texture for the quads pushed afterwards. If it differs from the current
one (or is marked dirty) the quads waiting in the batch are drawn first. The texture
is uploaded here if it is dirty or not on the GPU yet. `pushQuad()` and
`pushMesh()` call this themselves.

#### Parameters

- `texture` - The texture, or null for the plain white texture.

### Renderer.loadTexture

```ts
loadTexture(img: ImageSource | Uint8Array, width?: number, height?: number): DioramaImage
```

Creates an image that is not backed by a Phaser texture, from an image source or
from raw RGBA pixel data. The upload to the GPU happens lazily on first use. The
image has an empty key and is not registered anywhere.

#### Parameters

- `img` - An image, canvas or bitmap, or raw RGBA bytes (non premultiplied, 4 per pixel).
- `width` - Optional. Width in pixels. Default is the width of the image source, or 1 for raw bytes.
- `height` - Optional. Height in pixels. Default is the height of the image source, or 1 for raw bytes.

**Returns:** The new image.

### Renderer.deleteTexture

```ts
deleteTexture(image: DioramaImage): void
```

Frees the GL texture of an image (through Phaser's renderer); it is uploaded
again if the image is used later. Do not call this while a frame is being drawn.

#### Parameters

- `image` - The image whose GL texture is deleted.

### Renderer.flush

```ts
flush(): void
```

Draws all quads waiting in the dynamic batch in one draw call, with blending
enabled and without the see-through hole, and empties the batch. Does nothing if
the batch is empty. Called automatically whenever the texture, program, camera or
another setting changes, when the batch is full and at the end of a frame.

### Renderer.pushQuad

```ts
pushQuad(quad: Quad): void
```

Adds a quad to the dynamic batch. The quad's vertex data is copied, so the quad
may be changed and pushed again right away. The batch is drawn when the texture
changes or it is full; quads are drawn in the order they were pushed. Call between
`begin()` and `end()`, after `setCamera()`.

#### Parameters

- `quad` - The quad to draw.

### Renderer.pushMesh

```ts
pushMesh(mesh: TileMesh): void
```

Draws a mesh. Meshes are drawn immediately from their own static vertex buffer,
after the quads waiting in the batch, without blending and with the see-through
hole (if one is set) open: one draw call per texture group and chunk of 16384
quads.

The vertex buffer is uploaded the first time the mesh is drawn (and again after
a context restore); later only the quads listed in `mesh.dirtyQuads` are patched.
`mesh.dirtyQuads` is emptied either way. Empty meshes are skipped.

#### Parameters

- `mesh` - The mesh to draw.

### Renderer.deleteMesh

```ts
deleteMesh(mesh: TileMesh): void
```

Frees the GPU buffers of a mesh (its vertex buffer and VAOs) and sets `mesh.gpu`
to null. The mesh is uploaded again if it is drawn later.

#### Parameters

- `mesh` - The mesh whose GPU resources are deleted.

### Renderer.setStereo

```ts
setStereo(settings: StereoSettings | null): void
```

Switches side by side stereo rendering on or off. With settings, `render()`
draws the scene once per eye into the left and right half of the render target.
Usually called through `DioramaPlugin.setStereoMode()`.

`viewportFov` and `eyeSeparation` of the settings are read now and whenever the
size changes; call this again after changing them.

#### Parameters

- `settings` - The stereo settings, or null to switch stereo mode off.

## StereoSettings

*class* - `src/renderer/StereoSettings.ts`

```ts
class StereoSettings
```

Settings for side by side stereo rendering (the equivalent of the original
`tpf.StereoRenderer`). While an instance is set on the Renderer (see
`Renderer.setStereo()`, usually through `DioramaPlugin.setStereoMode()`), every
frame is drawn twice: the left eye into the left half of the render target, the
right eye into the right half.

The WebVR API the original was written against no longer exists, so head tracking
is pluggable: assign `tracker` to feed in poses from any source (WebXR, device
orientation, ...).

`viewportFov` and `eyeSeparation` are read when the settings are passed to
`Renderer.setStereo()` and when the renderer is resized; the other values are read
every time a camera is set.

### StereoSettings.worldScale

```ts
worldScale: number
```

World units per metre. Converts `eyeSeparation` into the distance by which the
3D camera is shifted sideways for each eye. The initializer is `32 / 1.8`.

### StereoSettings.viewportFov

```ts
viewportFov: number
```

Horizontal field of view of one eye, in radians. The vertical field of view
follows from the size of one eye's half of the render target. The initializer is
110 degrees.

### StereoSettings.eyeSeparation

```ts
eyeSeparation: number
```

Distance between the eyes in metres.

**Default:** `0.064`

### StereoSettings.hudFreelook

```ts
hudFreelook: boolean
```

If true the HUD is fixed in space, otherwise it lazily follows the head's yaw.

**Default:** `false`

### StereoSettings.hudDistance

```ts
hudDistance: number
```

Distance of the HUD plane from the eyes, in HUD pixels.

**Default:** `250`

### StereoSettings.tracker

```ts
tracker: (() => HMDState) | null
```

Optional head tracking source. When set, `getHMDState()` calls it and returns its
result; when null, a neutral pose (all zero) is used.

**Default:** `null`

### StereoSettings.onReset

```ts
onReset: (() => void) | null
```

Called by `reset()`, e.g. to re-center the tracking source. Null means `reset()`
does nothing.

**Default:** `null`

### StereoSettings.getHMDState

```ts
getHMDState(): HMDState
```

Returns the current head pose. The Renderer calls this for every eye when an
OrthoCamera (the HUD) is set in stereo mode, and uses the rotation of the pose.

**Returns:** The result of `tracker` if one is set, otherwise the neutral pose.

### StereoSettings.reset

```ts
reset(): void
```

Asks the tracking source to re-center by calling `onReset`, if it is set.

## Camera

*interface* - `src/renderer/Camera.ts`

```ts
interface Camera
```

What the Renderer needs from a camera: a projection matrix, a view matrix and
whether depth testing is used while drawing with it. Implemented by
PerspectiveCamera (the 3D world) and OrthoCamera (HUD, sky). A camera is made
current with `Renderer.setCamera()`.

### Camera.aspect

```ts
aspect: number
```

Aspect ratio of the camera's view, width / height.

### Camera.depthTest

```ts
depthTest: boolean
```

Whether the Renderer enables the GL depth test while this camera is current.
Applied by `Renderer.setCamera()`.

### Camera.projection

```ts
projection(): Mat4
```

Returns the projection matrix (view space to clip space).

**Returns:** The projection matrix, column major. Owned by the camera; do not modify it.

### Camera.view

```ts
view(): Mat4
```

Returns the view matrix (GL space to view space).

**Returns:** The view matrix, column major. Owned by the camera. In stereo mode the Renderer translates the matrix returned by a PerspectiveCamera in place.

## Color

*interface* - `src/renderer/Quad.ts`

```ts
interface Color
```

A color with float components. 0 is black/transparent, 1 is full intensity/opaque.

### Color.r

```ts
r: number
```

Red component, 0..1.

### Color.g

```ts
g: number
```

Green component, 0..1.

### Color.b

```ts
b: number
```

Blue component, 0..1.

### Color.a

```ts
a?: number
```

Optional. Alpha component, 0..1. Ignored by `Quad.setColor()`.

## Fog

*interface* - `src/renderer/Renderer.ts`

```ts
interface Fog
```

The distance fog settings of the Renderer, see `Renderer.setFog()`.

### Fog.color

```ts
color: number
```

The fog color as a hex number, 0xRRGGBB.

### Fog.near

```ts
near: number
```

Depth (distance along the view direction, in world units) at which the fog starts.

### Fog.far

```ts
far: number
```

Depth, in world units, at which the fog reaches its maximum.

### Fog.max

```ts
max: number
```

How much of the fog color the farthest fragments take on, 0..1. 1 hides them completely.

## HMDState

*interface* - `src/renderer/StereoSettings.ts`

```ts
interface HMDState
```

The pose of a head mounted display, as returned by `StereoSettings.getHMDState()`
and by a custom `StereoSettings.tracker`.

### HMDState.position

```ts
position: [number, number, number]
```

Head position offset in world units: [x, y (up), z].

### HMDState.rotation

```ts
rotation: [number, number, number]
```

Head rotation in radians: [yaw, roll, pitch].

## GLTexture

*type* - `src/renderer/DioramaImage.ts`

```ts
type GLTexture = Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper
```

The Phaser class that owns a WebGL texture: it creates, updates and deletes the GL
object and restores it after a WebGL context loss.

## ImageSource

*type* - `src/renderer/DioramaImage.ts`

```ts
type ImageSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap
```

A browser image that can be drawn to a canvas and uploaded as a texture: what
`Phaser.Textures.Texture.getSourceImage()` returns for image and canvas textures.

## createShaderSource

*function* - `src/renderer/Program.ts`

```ts
function createShaderSource(fog: boolean, lights: boolean, paletteSize?: number, seeThrough?: boolean): {
	vertex: string;
	fragment: string;
}
```

Builds the shader sources for a feature combination. Each combination is
its own branch free program; the renderer compiles them lazily.

Textures are uploaded with premultiplied alpha, so the vertex color is
premultiplied here as well and blending uses (ONE, ONE_MINUS_SRC_ALPHA).
`ambient` is a global tint for the world (dimming, flashes).

With `paletteSize` > 0 the final color is replaced by one of the palette
entries, picked by brightness with ordered (Bayer) dithering. Translucent
fragments are dithered as well instead of blended, so the output contains
nothing but palette colors.

With `seeThrough`, world geometry in front of a point is cut open by a
dithered, circular hole (see Renderer.setSeeThrough).

Uniforms of the generated shaders: `mvp` (projection * view), `ambient`, `tex`,
`alphaTest`; with fog `fogColor`, `fogNear`, `fogFar`, `fogMax` (distances in world units
along the view direction; the fog covers at most 80% of a fragment); with lights
`lightPos[MAX_LIGHTS]` (xyz in GL space, w = radius) and `lightColor[MAX_LIGHTS]`,
added on top of the vertex color; with a palette `palette[paletteSize]` and
`paletteParams` (x = dither strength, y = gamma); with see-through `seeThrough`
(x, y, radius in window pixels, w = depth up to which fragments are cut).

#### Parameters

- `fog` - Whether to include distance fog.
- `lights` - Whether to include the dynamic point lights.
- `paletteSize` - Optional. Number of palette colors; it is compiled into the fragment shader. 0 disables the palette. Default 0.
- `seeThrough` - Optional. Whether to include the see-through hole. Default false.

**Returns:** The GLSL sources of the vertex and the fragment shader.

## MAX_LIGHTS

*constant* - `src/renderer/Program.ts`

```ts
const MAX_LIGHTS = 6
```

Max. number of dynamic point lights evaluated per fragment. This is the size of the
`lightPos` and `lightColor` uniform arrays; `Renderer.setLights()` ignores lights
beyond it.

## Shaders

*constant* - `src/renderer/Program.ts`

```ts
const Shaders: {
	readonly Vertex: string;
	readonly Fragment: string;
	readonly VertexWithFog: string;
	readonly FragmentWithFog: string;
}
```

The basic shader sources (no lights, no palette, no see-through), with and without
fog. Each getter builds the source anew with `createShaderSource()`.
