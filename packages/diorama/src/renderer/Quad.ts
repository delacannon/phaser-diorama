import type { DioramaImage } from './DioramaImage.js';

/**
 * A color with float components. 0 is black/transparent, 1 is full intensity/opaque.
 *
 * @since 1.0.0
 */
export interface Color {
	/** Red component, 0..1. */
	r: number;
	/** Green component, 0..1. */
	g: number;
	/** Blue component, 0..1. */
	b: number;
	/** Optional. Alpha component, 0..1. Ignored by `Quad.setColor()`. */
	a?: number;
}

/**
 * Converts a float color component to a byte, rounding to the nearest value.
 *
 * @since 1.0.0
 * @internal
 *
 * @param v - The component. Values <= 0 give 0, values >= 1 give 255.
 *
 * @returns The component as an integer in the range 0..255.
 */
function toByte(v: number): number {
	return v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
}

/**
 * @classdesc
 * The Quad is the heart of Diorama. Everything that's drawn on the
 * screen is drawn through a Quad or, like the TileMesh, generated from Quads.
 *
 * Compared to the original (6 vertices * 9 floats = 216 bytes) this port uses
 * indexed rendering and packed vertex colors:
 *
 * struct vert {
 *   float x, y, z;  // words 0, 1, 2
 *   float u, v;     // words 3, 4
 *   uint8 r, g, b, a; // word 5
 * }
 * 4 verts * 6 words = 24 words = 96 bytes
 *
 * Vertex order: 0 = (-w/2, -h/2), 1 = (+w/2, -h/2), 2 = (-w/2, +h/2), 3 = (+w/2, +h/2)
 *
 * A Quad has no means to draw itself. It can only copy itself into another
 * buffer; the Renderer collects all quads with the same texture and draws
 * them in one call (see `Renderer.pushQuad()`).
 *
 * The vertex positions are in the space of the camera that is current when the
 * quad is drawn: GL space for the world, HUD pixels for an OrthoCamera.
 *
 * @since 1.0.0
 */
export class Quad {
	/**
	 * Size of one vertex, in 32 bit words: x, y, z, u, v and the packed color.
	 *
	 * @default 6
	 * @since 1.0.0
	 */
	static readonly VERTEX_SIZE = 6;

	/**
	 * Number of vertices of a quad.
	 *
	 * @default 4
	 * @since 1.0.0
	 */
	static readonly VERTICES = 4;

	/**
	 * Size of one quad, in 32 bit words: `VERTEX_SIZE * VERTICES` = 24.
	 *
	 * @since 1.0.0
	 */
	static readonly SIZE = Quad.VERTEX_SIZE * Quad.VERTICES;

	/**
	 * Size of one quad, in bytes: `SIZE * 4` = 96.
	 *
	 * @since 1.0.0
	 */
	static readonly BYTES = Quad.SIZE * 4;

	/**
	 * The texture this quad is drawn with. Null draws it with the Renderer's plain
	 * white texture, i.e. in the quad's color only.
	 *
	 * @since 1.0.0
	 */
	texture: DioramaImage | null;

	/**
	 * Width of the quad, along its local x axis. Use `setSize()` to change it: writing
	 * the property directly does not update the vertices.
	 *
	 * @since 1.0.0
	 */
	width: number;

	/**
	 * Height of the quad, along its local y axis. Use `setSize()` to change it: writing
	 * the property directly does not update the vertices.
	 *
	 * @since 1.0.0
	 */
	height: number;

	/**
	 * The vertex color (tint) and alpha of the quad as floats 0..1, the same for all 4
	 * vertices. Initially opaque white. Use `setColor()` and `setAlpha()` to change it:
	 * writing the components directly does not update the vertices.
	 *
	 * @since 1.0.0
	 */
	readonly color = { r: 1, g: 1, b: 1, a: 1 };

	/**
	 * Position of the center of the quad: [x, y, z]. Use `setPosition()` to change it:
	 * writing the elements directly does not update the vertices.
	 *
	 * @since 1.0.0
	 */
	readonly position = new Float32Array(3);

	/**
	 * Rotation of the quad around its center, in radians: [around x, around y, around z].
	 * Use `setRotation()` to change it: writing the elements directly does not update
	 * the vertices.
	 *
	 * @since 1.0.0
	 */
	readonly rotation = new Float32Array(3);

	/**
	 * True when size, position or rotation changed since the vertex positions were
	 * last computed. They are recomputed lazily by `copyToBuffer()`.
	 *
	 * @default true
	 * @since 1.0.0
	 * @internal
	 */
	_dirty = true;

	/**
	 * The vertex data of the quad as floats (positions and UVs), `Quad.SIZE` elements
	 * in the layout described in the class description.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	readonly _verts = new Float32Array(Quad.SIZE);

	/**
	 * A 32 bit word view of the same memory as `_verts`. Used to write the packed
	 * colors and to copy the quad into other buffers.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	readonly _words = new Uint32Array(this._verts.buffer);

	/**
	 * @param width - Optional. Width of the quad. Default 1.
	 * @param height - Optional. Height of the quad. Default 1.
	 * @param texture - Optional. The texture to draw the quad with, or null for the plain
	 * white texture. Default null.
	 */
	constructor(width = 1, height = 1, texture: DioramaImage | null = null) {
		this.width = width;
		this.height = height;
		this.texture = texture;
		this.setUV(0, 0, 1, 1);
		this.packColor();
	}

	/**
	 * Offsets added to the height (GL y) of the four corners, or null for a regular
	 * rectangle: bottom left, bottom right, top left, top right, as seen along the
	 * quad's local axes. See `setCornerLift()`.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	cornerLift: Float32Array | null = null;

	/**
	 * Moves the four corners of the quad up or down individually, turning the rectangle
	 * into a trapezoid or (with two corners at the same point) a triangle. Used for the
	 * sloped side faces of ramps. The texture coordinates follow the corners, so the
	 * texture is cut by the sloped edge rather than squeezed (set the size first).
	 *
	 * @since 1.0.0
	 *
	 * @param bottomLeft - Height offset of the corner at local (-x, -y), in world units.
	 * @param bottomRight - Height offset of the corner at local (+x, -y).
	 * @param topLeft - Height offset of the corner at local (-x, +y).
	 * @param topRight - Height offset of the corner at local (+x, +y).
	 */
	setCornerLift(bottomLeft: number, bottomRight: number, topLeft: number, topRight: number): void {
		const lift = this.cornerLift || (this.cornerLift = new Float32Array(4));
		lift[0] = bottomLeft; lift[1] = bottomRight; lift[2] = topLeft; lift[3] = topRight;
		this.liftUV();
		this._dirty = true;
	}

	/**
	 * Sets the size of the quad. The quad stays centered on its position.
	 *
	 * @since 1.0.0
	 *
	 * @param width - Width of the quad, along its local x axis.
	 * @param height - Height of the quad, along its local y axis.
	 */
	setSize(width: number, height: number): void {
		this.width = width;
		this.height = height;
		this._dirty = true;
	}

	/**
	 * Sets the position of the center of the quad, in the space of the camera it is
	 * drawn with. For world quads this is GL space (y = up), not the map order.
	 *
	 * @since 1.0.0
	 *
	 * @param x - The x coordinate.
	 * @param y - The y coordinate.
	 * @param z - The z coordinate.
	 */
	setPosition(x: number, y: number, z: number): void {
		const p = this.position;
		p[0] = x; p[1] = y; p[2] = z;
		this._dirty = true;
	}

	/**
	 * Sets the rotation of the quad around its center. The rotation around z is
	 * applied first, then y, then x. An unrotated quad lies in the x/y plane.
	 *
	 * @since 1.0.0
	 *
	 * @param x - Rotation around the x axis, in radians.
	 * @param y - Rotation around the y axis, in radians.
	 * @param z - Rotation around the z axis, in radians.
	 */
	setRotation(x: number, y: number, z: number): void {
		const r = this.rotation;
		r[0] = x; r[1] = y; r[2] = z;
		this._dirty = true;
	}

	/**
	 * Sets the texture coordinates of the quad, as fractions (0..1) of the uploaded
	 * texture. Vertices 0 and 2 (local -x) get `x1`, vertices 1 and 3 get `x2`;
	 * vertices 0 and 1 (local -y) get `y1`, vertices 2 and 3 get `y2`. The default set
	 * by the constructor is (0, 0, 1, 1), the whole texture.
	 *
	 * A new quad uses (0, 0, 1, 1): the top row of the image is at the quad's lower
	 * edge. That is the layout for the HUD, where y points down. For a quad that
	 * stands in the world and should show its image upright, use `setUV(0, 1, 1, 0)`
	 * (`Tile` does this for you).
	 *
	 * @since 1.0.0
	 *
	 * @param x1 - The u coordinate at the local -x edge.
	 * @param y1 - The v coordinate at the local -y edge.
	 * @param x2 - The u coordinate at the local +x edge.
	 * @param y2 - The v coordinate at the local +y edge.
	 */
	setUV(x1: number, y1: number, x2: number, y2: number): void {
		const v = this._verts;
		v[3] = x1; v[4] = y1;
		v[9] = x2; v[10] = y1;
		v[15] = x1; v[16] = y2;
		v[21] = x2; v[22] = y2;
		this.uvBottom = y1;
		this.uvTop = y2;
		if (this.cornerLift) { this.liftUV(); }
	}

	/**
	 * The v coordinates of the lower and upper edge as given to `setUV()`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private uvBottom = 0;
	/** @internal */
	private uvTop = 1;

	/**
	 * Moves the v coordinate of each lifted corner along with it, so that the texture
	 * is cut off by the sloped edge instead of being squeezed into it.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private liftUV(): void {
		const lift = this.cornerLift, v = this._verts;
		if (!lift || !this.height) { return; }
		const perUnit = (this.uvTop - this.uvBottom) / this.height;
		v[4] = this.uvBottom + lift[0] * perUnit;
		v[10] = this.uvBottom + lift[1] * perUnit;
		v[16] = this.uvTop + lift[2] * perUnit;
		v[22] = this.uvTop + lift[3] * perUnit;
	}

	/**
	 * Sets the vertex color (tint) of the quad. Only r, g and b are copied; the alpha
	 * of the quad is not changed (use `setAlpha()`). The components are clamped to
	 * 0..1 when they are packed into bytes.
	 *
	 * @since 1.0.0
	 *
	 * @param c - The color. Its `a` component is ignored.
	 */
	setColor(c: Color): void {
		const col = this.color;
		col.r = c.r; col.g = c.g; col.b = c.b;
		this.packColor();
	}

	/**
	 * Sets the alpha (opacity) of the quad.
	 *
	 * @since 1.0.0
	 *
	 * @param a - The alpha, 0 (transparent) to 1 (opaque). Clamped to this range when
	 * packed.
	 */
	setAlpha(a: number): void {
		this.color.a = a;
		this.packColor();
	}

	/**
	 * Packs `color` into one 32 bit word (bytes r, g, b, a in memory order on little
	 * endian platforms) and writes it to the color word of all 4 vertices.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private packColor(): void {
		const c = this.color;
		const packed = ((toByte(c.a) << 24) | (toByte(c.b) << 16) | (toByte(c.g) << 8) | toByte(c.r)) >>> 0;
		const w = this._words;
		w[5] = w[11] = w[17] = w[23] = packed;
	}

	/**
	 * Transforms the 4 corners: translate * rotateX * rotateY * rotateZ. Writes the
	 * resulting vertex positions into `_verts`.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private recalcPositions(): void {
		const v = this._verts;
		const p = this.position;
		const rx = this.rotation[0], ry = this.rotation[1], rz = this.rotation[2];
		const hw = this.width / 2, hh = this.height / 2;

		// Local x and y axes after rotation, scaled to half size
		let ax = hw, ay = 0, az = 0;
		let bx = 0, by = hh, bz = 0;

		if (rz) {
			const s = Math.sin(rz), c = Math.cos(rz);
			ax = c * hw; ay = s * hw;
			bx = -s * hh; by = c * hh;
		}
		if (ry) {
			const s = Math.sin(ry), c = Math.cos(ry);
			az = -ax * s; ax *= c;
			bz = -bx * s; bx *= c;
		}
		if (rx) {
			const s = Math.sin(rx), c = Math.cos(rx);
			const ay2 = ay * c - az * s, by2 = by * c - bz * s;
			az = ay * s + az * c; ay = ay2;
			bz = by * s + bz * c; by = by2;
		}

		const px = p[0], py = p[1], pz = p[2];
		v[0] = px - ax - bx; v[1] = py - ay - by; v[2] = pz - az - bz;
		v[6] = px + ax - bx; v[7] = py + ay - by; v[8] = pz + az - bz;
		v[12] = px - ax + bx; v[13] = py - ay + by; v[14] = pz - az + bz;
		v[18] = px + ax + bx; v[19] = py + ay + by; v[20] = pz + az + bz;

		const lift = this.cornerLift;
		if (lift) {
			v[1] += lift[0]; v[7] += lift[1]; v[13] += lift[2]; v[19] += lift[3];
		}
	}

	/**
	 * Copies this quad into `buffer` (a word view of a vertex buffer) at the given word
	 * index. Recomputes the vertex positions first if size, position or rotation
	 * changed since the last copy.
	 *
	 * @since 1.0.0
	 *
	 * @param buffer - The destination, a 32 bit word view of a vertex buffer.
	 * @param index - Index of the first word to write. `Quad.SIZE` words are written.
	 */
	copyToBuffer(buffer: Uint32Array, index: number): void {
		if (this._dirty) {
			this.recalcPositions();
			this._dirty = false;
		}
		buffer.set(this._words, index);
	}

	/**
	 * Same as setUV(), but operates on quad number `offset` of a vertex buffer.
	 * Used by TileMeshes to update the UVs of animated world tiles in place.
	 *
	 * @since 1.0.0
	 *
	 * @param buffer - A float view of a vertex buffer made of quads.
	 * @param offset - Index of the quad in the buffer (in quads, not in words).
	 * @param x1 - The u coordinate for vertices 0 and 2.
	 * @param y1 - The v coordinate for vertices 0 and 1.
	 * @param x2 - The u coordinate for vertices 1 and 3.
	 * @param y2 - The v coordinate for vertices 2 and 3.
	 */
	static setUVInBuffer(buffer: Float32Array, offset: number, x1: number, y1: number, x2: number, y2: number): void {
		const b = offset * Quad.SIZE;
		buffer[b + 3] = x1; buffer[b + 4] = y1;
		buffer[b + 9] = x2; buffer[b + 10] = y1;
		buffer[b + 15] = x1; buffer[b + 16] = y2;
		buffer[b + 21] = x2; buffer[b + 22] = y2;
	}
}
