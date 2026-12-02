import type * as Phaser from 'phaser';
import {
	type Mat4,
	mat4Create,
	mat4Identity,
	mat4Multiply,
	mat4PerspectiveTan,
	mat4RotateX,
	mat4RotateY,
	mat4RotateZ,
	mat4Scale,
	mat4Translate
} from '../math/Mat4.js';
import type { Camera } from './Camera.js';
import { OrthoCamera } from './OrthoCamera.js';
import { PerspectiveCamera } from './PerspectiveCamera.js';
import { createShaderSource, MAX_LIGHTS, Program } from './Program.js';
import { Quad } from './Quad.js';
import { StereoSettings } from './StereoSettings.js';
import { type ImageSource, DioramaImage } from './DioramaImage.js';
import type { TileMesh } from '../world/TileMesh.js';

/**
 * The distance fog settings of the Renderer, see `Renderer.setFog()`.
 *
 * @since 1.0.0
 */
export interface Fog {
	/** The fog color as a hex number, 0xRRGGBB. */
	color: number;
	/** Depth (distance along the view direction, in world units) at which the fog starts. */
	near: number;
	/** Depth, in world units, at which the fog reaches its maximum. */
	far: number;
	/** How much of the fog color the farthest fragments take on, 0..1. 1 hides them completely. */
	max: number;
}

/**
 * One eye of the stereo mode: its half of the render target and its projection.
 *
 * @since 1.0.0
 * @internal
 */
interface Eye {
	/** Sideways offset of the eye from the head's center in metres; negative = left. */
	offset: number;
	/** The perspective projection matrix of this eye. */
	projection: Mat4;
	/** Left edge of the eye's viewport in the render target, in pixels. */
	x: number;
	/** Bottom edge of the eye's viewport in the render target, in pixels. */
	y: number;
	/** Width of the eye's viewport, in pixels. */
	width: number;
	/** Height of the eye's viewport, in pixels. */
	height: number;
}

/**
 * A vertex array object together with the kind of index buffer attached to it.
 *
 * @since 1.0.0
 * @internal
 */
interface VaoRef {
	/** The vertex array object. */
	vao: WebGLVertexArrayObject;
	/** Whether the line (wireframe) index buffer is currently attached. */
	wire: boolean;
}

/**
 * GPU side of a TileMesh; owned by the Renderer. Created by `Renderer.pushMesh()` the
 * first time the mesh is drawn and freed by `Renderer.deleteMesh()`.
 *
 * @since 1.0.0
 * @internal
 */
export interface MeshGpu {
	/** The `Renderer.generation` these resources were created in. */
	generation: number;
	/** The vertex buffer holding all quads of the mesh. */
	vbo: WebGLBuffer;
	/** One VAO per chunk of 16384 quads, each pointing at its chunk's offset in `vbo`. */
	vaos: VaoRef[];
}

/**
 * WebGL1 with OES_vertex_array_object functions patched onto the context,
 * which is what Phaser 4 guarantees.
 *
 * @since 1.0.0
 * @internal
 */
type GL = WebGLRenderingContext & {
	/** Creates a vertex array object. */
	createVertexArray(): WebGLVertexArrayObject;
	/** Binds a vertex array object, or none with null. */
	bindVertexArray(vao: WebGLVertexArrayObject | null): void;
	/** Deletes a vertex array object. */
	deleteVertexArray(vao: WebGLVertexArrayObject | null): void;
};

/**
 * Max. number of quads addressable with 16 bit indices (16384 quads * 4 vertices =
 * 65536). Also the upper limit of the dynamic batch and the size of the chunks a mesh
 * is split into.
 *
 * @since 1.0.0
 * @internal
 */
const CHUNK_QUADS = 16384;

/**
 * log2 of `CHUNK_QUADS`: shifting a quad index right by this gives its chunk.
 *
 * @since 1.0.0
 * @internal
 */
const CHUNK_SHIFT = 14;

/**
 * Number of indices per quad when drawing triangles (two triangles).
 *
 * @since 1.0.0
 * @internal
 */
const TRI_INDICES = 6;

/**
 * Number of indices per quad when drawing the wireframe (5 lines: the 4 edges and one
 * diagonal).
 *
 * @since 1.0.0
 * @internal
 */
const LINE_INDICES = 10;

/**
 * @classdesc
 * The Diorama WebGL renderer.
 *
 * It runs inside Phaser's WebGL context (between Phaser's YieldContext and
 * RebindContext render nodes) and draws into a framebuffer that Phaser then
 * composites like any other texture.
 *
 * Optimizations over the original renderer:
 *  - indexed quads with packed colors: 96 instead of 216 bytes per quad
 *  - world meshes live in static VBOs/VAOs and are uploaded exactly once;
 *    animated tiles only patch their own 96 bytes when their frame changes
 *  - a single projection * view matrix uniform, fog depth from the vertex shader
 *  - opaque world geometry is drawn without blending
 *  - no per frame allocations in the hot paths
 *
 * The plugin creates one Renderer per Phaser game and exposes it as
 * `DioramaPlugin.renderer`. A frame is `begin()`, `render(callback)`, `end()`;
 * inside the callback a camera is set with `setCamera()` and geometry is submitted
 * with `pushQuad()` (dynamic quads, batched by texture and drawn with blending) and
 * `pushMesh()` (static world meshes, drawn immediately without blending).
 *
 * @since 1.0.0
 */
export class Renderer {
	/**
	 * Capacity of the dynamic quad batch, in quads. When the batch is full it is
	 * flushed (drawn) automatically.
	 *
	 * @since 1.0.0
	 */
	readonly bufferSize: number;

	/**
	 * The WebGL context of the Phaser game. Replaced by `restore()`.
	 *
	 * @since 1.0.0
	 */
	gl: GL;

	/**
	 * Incremented when the WebGL context was restored; invalidates all GL resources.
	 * Resources remember the generation they were created in and are recreated when it
	 * differs.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	generation = 0;

	/**
	 * Width of the render target, in pixels. Set by `setSize()` and by `begin()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	width = 0;

	/**
	 * Height of the render target, in pixels. Set by `setSize()` and by `begin()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	height = 0;

	/**
	 * Statistics of the last rendered frame: the number of draw calls. Updated at the
	 * end of `render()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	drawCalls = 0;

	/**
	 * Statistics of the last rendered frame: the number of quads drawn (in stereo mode
	 * both eyes count). Updated at the end of `render()`.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	quadCount = 0;

	/**
	 * Draw calls counted so far in the frame that is being rendered.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private _currentDrawCalls = 0;

	/**
	 * Quads counted so far in the frame that is being rendered.
	 *
	 * @default 0
	 * @since 1.0.0
	 * @internal
	 */
	private _currentQuadCount = 0;

	/**
	 * Whether the GL depth test is currently enabled. This mirrors the GL state: it is
	 * set to true by `begin()` and then follows the `depthTest` of the camera passed to
	 * `setCamera()`. Writing it does not change the GL state.
	 *
	 * @default true
	 * @since 1.0.0
	 */
	depthTest = true;

	/**
	 * When true, quads and meshes are drawn as lines (the 4 edges and one diagonal of
	 * each quad) instead of filled triangles. A debugging aid.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	wireframe = false;

	/**
	 * The current fog settings, or null if there is no fog. Use `setFog()` to change
	 * them.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	fog: Fog | null = null;

	/**
	 * Texels with less (premultiplied) alpha than this are discarded. A change takes
	 * effect the next time the shader program is (re)applied, at the latest at the next
	 * `begin()`.
	 *
	 * @default 0.8
	 * @since 1.0.0
	 */
	alphaTest = 0.8;

	/**
	 * Stereo settings; non-null while stereo mode is active. Use `setStereo()` to
	 * change them.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	stereo: StereoSettings | null = null;

	/**
	 * The WebGL renderer of the Phaser game; textures are created and deleted through it.
	 *
	 * @since 1.0.0
	 */
	readonly phaser: Phaser.Renderer.WebGL.WebGLRenderer;

	/**
	 * A 1x1 opaque white texture. Used for quads without a texture, which are then
	 * drawn in their vertex color only.
	 *
	 * @since 1.0.0
	 */
	readonly whiteTexture = DioramaImage.fromPixels('__diorama_white', new Uint8Array([255, 255, 255, 255]), 1, 1);

	/**
	 * Programs by feature bits: 1 = fog, 2 = lights, 4 = palette, 8 = see-through.
	 * Compiled lazily.
	 *
	 * @since 1.0.0
	 */
	private programs: (Program | null)[] = new Array<Program | null>(16).fill(null);

	/**
	 * See-through point in GL space (x, y, z) and the hole's radius in world units;
	 * null = off.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	private seeThrough: Float32Array | null = null;

	/**
	 * The hole in window coordinates: x, y, radius (pixels) and the depth it reaches
	 * to. Computed by `updateSeeThrough()`; a radius of 0 means no hole.
	 *
	 * @since 1.0.0
	 */
	private readonly seeThroughFrag = new Float32Array(4);

	/**
	 * Whether the `seeThrough` uniform of the current program currently holds the hole
	 * (true) or is zeroed (false).
	 *
	 * @default false
	 * @since 1.0.0
	 */
	private seeThroughApplied = false;

	/**
	 * The GL viewport that is currently drawn into, in pixels: the whole render target,
	 * or one eye's half in stereo mode. Used to project the see-through point.
	 *
	 * @since 1.0.0
	 */
	private viewport = { x: 0, y: 0, width: 0, height: 0 };

	/**
	 * The palette colors as 3 floats (r, g, b, 0..1) per entry, from dark to bright;
	 * null = no palette.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	private palette: Float32Array | null = null;

	/**
	 * Palette parameters: [dither strength, gamma].
	 *
	 * @since 1.0.0
	 */
	private readonly paletteParams = new Float32Array([1, 1]);

	/**
	 * Whether the world effects (fog, lights, ambient tint, see-through) are applied.
	 * See `setEffectsEnabled()`. Reset to true by `begin()`.
	 *
	 * @default true
	 * @since 1.0.0
	 */
	private effects = true;

	/**
	 * Number of active dynamic lights, 0..MAX_LIGHTS.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	private lightCount = 0;

	/**
	 * The light positions, 4 floats per light: x, y (up), z in GL space and the radius
	 * in world units. Unused slots are 0, 0, 0 with radius 1.
	 *
	 * @since 1.0.0
	 */
	private readonly lightPos = new Float32Array(MAX_LIGHTS * 4);

	/**
	 * The light colors, 3 floats (r, g, b) per light. Unused slots are black.
	 *
	 * @since 1.0.0
	 */
	private readonly lightColor = new Float32Array(MAX_LIGHTS * 3);

	/**
	 * The global tint of the world: [r, g, b]. See `setAmbient()`.
	 *
	 * @since 1.0.0
	 */
	private readonly ambient = new Float32Array([1, 1, 1]);

	/**
	 * The shader program in use. Unset until the first `begin()`.
	 *
	 * @since 1.0.0
	 */
	private program!: Program;

	/**
	 * CPU side vertex data of the dynamic quad batch, `bufferSize * Quad.SIZE` floats.
	 *
	 * @since 1.0.0
	 */
	private readonly buffer: Float32Array;

	/**
	 * A 32 bit word view of the same memory as `buffer`; quads copy themselves into it.
	 *
	 * @since 1.0.0
	 */
	private readonly bufferWords: Uint32Array;

	/**
	 * Number of quads currently waiting in the batch.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	private bufferIndex = 0;

	/**
	 * The texture that is currently bound; null = unknown/none.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	private texture: DioramaImage | null = null;

	/**
	 * The vertex buffer the dynamic quad batch is uploaded to.
	 *
	 * @since 1.0.0
	 */
	private batchVbo!: WebGLBuffer;

	/**
	 * The VAO of the dynamic quad batch.
	 *
	 * @since 1.0.0
	 */
	private batchVao!: VaoRef;

	/**
	 * The shared index buffer for filled quads: two triangles per quad, for
	 * `CHUNK_QUADS` quads.
	 *
	 * @since 1.0.0
	 */
	private triIbo!: WebGLBuffer;

	/**
	 * The shared index buffer for wireframe quads; created the first time `wireframe`
	 * is used, null before that.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	private lineIbo: WebGLBuffer | null = null;

	/**
	 * The VAO that is currently bound; null = unknown/none.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	private boundVao: VaoRef | null = null;

	/**
	 * Whether GL blending is currently enabled (cached GL state).
	 *
	 * @default false
	 * @since 1.0.0
	 */
	private blend = false;

	/**
	 * The combined projection * view matrix of the current camera.
	 *
	 * @since 1.0.0
	 */
	private readonly mvp = mat4Create();

	/**
	 * Scratch view matrix for the HUD plane in stereo mode.
	 *
	 * @since 1.0.0
	 */
	private readonly stereoView = mat4Create();

	/**
	 * The `generation` the renderer's own GL resources were created in; -1 = not
	 * created yet.
	 *
	 * @default -1
	 * @since 1.0.0
	 */
	private resourceGeneration = -1;

	/**
	 * True between `begin()` and `end()`. Only then do state setters touch GL
	 * immediately; otherwise the state is applied at the next `begin()`.
	 *
	 * @default false
	 * @since 1.0.0
	 */
	private active = false;

	/**
	 * Viewport, offset and projection of the two eyes of the stereo mode. Updated by
	 * `updateEyes()`.
	 *
	 * @since 1.0.0
	 */
	private readonly eyes: { left: Eye; right: Eye } = {
		left: { offset: 0, projection: mat4Create(), x: 0, y: 0, width: 0, height: 0 },
		right: { offset: 0, projection: mat4Create(), x: 0, y: 0, width: 0, height: 0 }
	};

	/**
	 * The eye that is being rendered; null outside of a stereo `render()`.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	private currentEye: Eye | null = null;

	/**
	 * Yaw of the HUD plane relative to the head, in radians, while the HUD lazily
	 * follows the head (`StereoSettings.hudFreelook` is false). Decays towards 0.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	private hmdRotation = 0;

	/**
	 * The head's yaw, in radians, when `hmdRotation` was last updated.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	private lastHmdRotation = 0;

	/**
	 * Creates the renderer. No GL resources are created here; that happens in the first
	 * `begin()`.
	 *
	 * @param phaser - The WebGL renderer of the Phaser game. Its context is drawn with, and
	 * textures are created through it.
	 * @param bufferSize - Optional. Capacity of the dynamic quad batch, in quads. Limited
	 * to 16384. Default 2048.
	 */
	constructor(phaser: Phaser.Renderer.WebGL.WebGLRenderer, bufferSize = 2048) {
		this.phaser = phaser;
		this.gl = phaser.gl as GL;
		this.bufferSize = Math.min(bufferSize, CHUNK_QUADS);
		this.buffer = new Float32Array(this.bufferSize * Quad.SIZE);
		this.bufferWords = new Uint32Array(this.buffer.buffer);
	}

	/**
	 * (Re)creates all GL resources owned by the renderer itself: the shared triangle
	 * index buffer and the vertex buffer and VAO of the dynamic batch. Also drops all
	 * compiled programs and the line index buffer, which are recreated lazily, and
	 * empties the batch.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private createResources(): void {
		const gl = this.gl;
		this.resourceGeneration = this.generation;
		this.programs.fill(null);
		// Shared index buffer: two triangles per quad
		const indices = new Uint16Array(CHUNK_QUADS * TRI_INDICES);
		for (let i = 0, v = 0; i < indices.length; i += 6, v += 4) {
			indices[i] = v; indices[i + 1] = v + 1; indices[i + 2] = v + 2;
			indices[i + 3] = v + 3; indices[i + 4] = v + 2; indices[i + 5] = v + 1;
		}
		this.triIbo = gl.createBuffer()!;
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triIbo);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
		this.lineIbo = null;

		this.batchVbo = gl.createBuffer()!;
		this.batchVao = this.createVao(this.batchVbo, 0);
		gl.bindVertexArray(null);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

		this.boundVao = null;
		this.texture = null;
		this.bufferIndex = 0;
	}

	/**
	 * Call after the WebGL context was restored. All GL resources are recreated lazily:
	 * this only stores the context and increments `generation`.
	 *
	 * @since 1.0.0
	 *
	 * @param gl - The restored WebGL context.
	 */
	restore(gl: WebGLRenderingContext): void {
		this.gl = gl as GL;
		this.generation++;
	}

	/**
	 * Creates a VAO for quad vertices stored in `vbo`, with the shared triangle index
	 * buffer attached. Attribute 0 is the position (3 floats), 1 the UV (2 floats) and
	 * 2 the color (4 normalized bytes). Leaves the new VAO and `vbo` bound.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param vbo - The vertex buffer holding the quads.
	 * @param byteOffset - Offset of the first vertex in `vbo`, in bytes.
	 *
	 * @returns The new VAO reference.
	 */
	private createVao(vbo: WebGLBuffer, byteOffset: number): VaoRef {
		const gl = this.gl;
		const vao = gl.createVertexArray();
		gl.bindVertexArray(vao);
		gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triIbo);
		const stride = Quad.VERTEX_SIZE * 4;
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, byteOffset);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, byteOffset + 12);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, stride, byteOffset + 20);
		this.boundVao = null;
		return { vao, wire: false };
	}

	/**
	 * Returns the shared index buffer for wireframe drawing, creating it on first use.
	 * Creating it unbinds the current VAO.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @returns The line index buffer: 10 indices (5 lines) per quad.
	 */
	private getLineIbo(): WebGLBuffer {
		if (!this.lineIbo) {
			const gl = this.gl;
			const pattern = [0, 1, 1, 3, 3, 2, 2, 0, 1, 2];
			const indices = new Uint16Array(CHUNK_QUADS * LINE_INDICES);
			for (let i = 0, v = 0; i < indices.length; i += LINE_INDICES, v += 4) {
				for (let j = 0; j < LINE_INDICES; j++) { indices[i + j] = v + pattern[j]; }
			}
			this.lineIbo = gl.createBuffer()!;
			// Binding an element buffer modifies the bound VAO, so make sure none is bound
			gl.bindVertexArray(null);
			this.boundVao = null;
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.lineIbo);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
		}
		return this.lineIbo;
	}

	/**
	 * Binds a VAO, unless it is bound already, and attaches the index buffer that
	 * matches the current `wireframe` setting to it.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param ref - The VAO to bind.
	 */
	private bindVao(ref: VaoRef): void {
		const gl = this.gl;
		// Resolve the index buffer first: creating the line buffer unbinds the current VAO
		const ibo = this.wireframe ? this.getLineIbo() : this.triIbo;
		if (this.boundVao !== ref) {
			gl.bindVertexArray(ref.vao);
			this.boundVao = ref;
		}
		if (ref.wire !== this.wireframe) {
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
			ref.wire = this.wireframe;
		}
	}

	/**
	 * Issues one draw call for a range of quads of the bound VAO, as triangles or, with
	 * `wireframe`, as lines. Updates the frame statistics.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param first - Index of the first quad, relative to the start of the VAO.
	 * @param count - Number of quads to draw.
	 */
	private drawQuads(first: number, count: number): void {
		const gl = this.gl;
		if (this.wireframe) {
			gl.drawElements(gl.LINES, count * LINE_INDICES, gl.UNSIGNED_SHORT, first * LINE_INDICES * 2);
		}
		else {
			gl.drawElements(gl.TRIANGLES, count * TRI_INDICES, gl.UNSIGNED_SHORT, first * TRI_INDICES * 2);
		}
		this._currentDrawCalls++;
		this._currentQuadCount += count;
	}

	/**
	 * Enables or disables GL blending, skipping the GL call if nothing changes.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param on - Whether blending should be enabled.
	 */
	private setBlend(on: boolean): void {
		if (on !== this.blend) {
			this.blend = on;
			if (on) { this.gl.enable(this.gl.BLEND); }
			else { this.gl.disable(this.gl.BLEND); }
		}
	}

	// ---------------------------------------------------------------------
	// Frame setup

	/**
	 * Stores the size of the render target and, in stereo mode, recomputes the
	 * viewports and projections of both eyes. Does not touch GL. `begin()` calls this
	 * when the size it is given differs.
	 *
	 * @since 1.0.0
	 *
	 * @param width - Width of the render target, in pixels.
	 * @param height - Height of the render target, in pixels.
	 */
	setSize(width: number, height: number): void {
		this.width = width;
		this.height = height;
		this.updateEyes();
	}

	/**
	 * Takes over the GL state and binds the render target. Must be paired
	 * with `end()`. Phaser's YieldContext/RebindContext nodes take care of
	 * everything that is not explicitly reset in `end()`.
	 *
	 * Creates the renderer's GL resources if needed (first frame, after a context
	 * restore), sets the viewport to the whole target, enables the depth test (LEQUAL)
	 * and premultiplied alpha blending, sets the clear color to opaque black,
	 * re-enables the world effects and applies the shader program for the current
	 * settings. It does not clear the target; call `clear()` for that.
	 *
	 * @since 1.0.0
	 *
	 * @param framebuffer - The framebuffer to draw into, or null for the canvas.
	 * @param width - Width of the render target, in pixels.
	 * @param height - Height of the render target, in pixels.
	 */
	begin(framebuffer: WebGLFramebuffer | null, width: number, height: number): void {
		const gl = this.gl;
		// GL resources are created here, inside the yielded context, so that
		// Phaser's cached GL state is never touched behind its back.
		if (this.resourceGeneration !== this.generation) {
			this.createResources();
		}
		if (width !== this.width || height !== this.height) {
			this.setSize(width, height);
		}

		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		gl.viewport(0, 0, width, height);
		this.viewport.x = this.viewport.y = 0;
		this.viewport.width = width;
		this.viewport.height = height;
		gl.disable(gl.SCISSOR_TEST);
		gl.disable(gl.STENCIL_TEST);
		gl.disable(gl.CULL_FACE);
		gl.colorMask(true, true, true, true);
		gl.depthMask(true);
		gl.depthFunc(gl.LEQUAL);
		gl.enable(gl.DEPTH_TEST);
		gl.enable(gl.BLEND);
		gl.blendEquation(gl.FUNC_ADD);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.activeTexture(gl.TEXTURE0);
		gl.clearColor(0, 0, 0, 1);

		this.depthTest = true;
		this.blend = true;
		this.boundVao = null;
		this.texture = null;
		this.bufferIndex = 0;
		this.active = true;
		this.effects = true;
		this.setProgram(this.pickProgram(), true);
	}

	/**
	 * Ends the frame started with `begin()`: draws the quads still waiting in the
	 * batch, unbinds the VAO and the texture and resets the depth function to LESS and
	 * the depth mask to true. The framebuffer stays bound.
	 *
	 * @since 1.0.0
	 */
	end(): void {
		const gl = this.gl;
		this.flush();
		this.active = false;
		gl.bindVertexArray(null);
		gl.bindTexture(gl.TEXTURE_2D, null);
		gl.depthFunc(gl.LESS);
		gl.depthMask(true);
		this.boundVao = null;
		this.texture = null;
	}

	/**
	 * Clears buffers of the bound render target. In stereo mode, inside the `render()`
	 * callback, only the current eye's half is cleared. Quads still waiting in the
	 * batch are not drawn first.
	 *
	 * @since 1.0.0
	 *
	 * @param color - Whether to clear the color buffer, to the color set with
	 * `setClearColor()`.
	 * @param depth - Optional. Whether to clear the depth buffer. Default false.
	 * @param stencil - Optional. Whether to clear the stencil buffer. Default false.
	 */
	clear(color: boolean, depth = false, stencil = false): void {
		const gl = this.gl;
		gl.clear(
			(color ? gl.COLOR_BUFFER_BIT : 0) |
			(depth ? gl.DEPTH_BUFFER_BIT : 0) |
			(stencil ? gl.STENCIL_BUFFER_BIT : 0)
		);
	}

	/**
	 * Sets the color used by `clear()`. `begin()` resets it to opaque black, so call
	 * this after `begin()`.
	 *
	 * @since 1.0.0
	 *
	 * @param r - Red component, 0..1.
	 * @param g - Green component, 0..1.
	 * @param b - Blue component, 0..1.
	 * @param a - Optional. Alpha component, 0..1. Default 1.
	 */
	setClearColor(r: number, g: number, b: number, a = 1): void {
		this.gl.clearColor(r, g, b, a);
	}

	/**
	 * Renders one frame through `callback`; in stereo mode it is invoked once per eye,
	 * with the viewport and scissor set to the left, then the right half of the render
	 * target. The batch is flushed after each invocation, and `drawCalls` and
	 * `quadCount` are updated at the end. Call between `begin()` and `end()`.
	 *
	 * @since 1.0.0
	 *
	 * @param callback - Draws the scene: sets cameras and pushes quads and meshes. It
	 * receives this renderer.
	 */
	render(callback: (renderer: Renderer) => void): void {
		const gl = this.gl;

		if (this.stereo) {
			gl.enable(gl.SCISSOR_TEST);
			this.renderEye(this.eyes.left, callback);
			this.renderEye(this.eyes.right, callback);
			gl.disable(gl.SCISSOR_TEST);
			gl.viewport(0, 0, this.width, this.height);
			this.currentEye = null;
		}
		else {
			callback(this);
			this.flush();
		}

		this.drawCalls = this._currentDrawCalls;
		this.quadCount = this._currentQuadCount;
		this._currentDrawCalls = 0;
		this._currentQuadCount = 0;
	}

	/**
	 * Renders the scene for one eye: restricts viewport and scissor to the eye's part
	 * of the render target, makes it the current eye, invokes the callback and flushes
	 * the batch.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param eye - The eye to render.
	 * @param callback - The draw callback passed to `render()`.
	 */
	private renderEye(eye: Eye, callback: (renderer: Renderer) => void): void {
		const gl = this.gl;
		gl.viewport(eye.x, eye.y, eye.width, eye.height);
		this.viewport.x = eye.x; this.viewport.y = eye.y;
		this.viewport.width = eye.width; this.viewport.height = eye.height;
		gl.scissor(eye.x, eye.y, eye.width, eye.height);
		this.currentEye = eye;
		callback(this);
		this.flush();
	}

	// ---------------------------------------------------------------------
	// State

	/**
	 * Enables fog with the given color (0xRRGGBB); call without arguments or with
	 * `false` to disable. The fog fades fragments towards the fog color between the
	 * depths `near` and `far`, up to `max` (80% by default, like the original engine;
	 * use 1 to let the world vanish completely, e.g. together with `world.cullDistance`
	 * and a matching clear color). Quads waiting in the batch are
	 * drawn with the previous settings first.
	 *
	 * @since 1.0.0
	 *
	 * @param color - Optional. The fog color as 0xRRGGBB, or `false`/omitted for no fog.
	 * @param near - Optional. Depth (distance along the view direction, in world units)
	 * at which the fog starts. Default 0.
	 * @param far - Optional. Depth, in world units, at which the fog reaches its maximum.
	 * Default 0.
	 * @param max - Optional. Strength of the fog at `far` and beyond, 0..1. Default 0.8.
	 */
	setFog(color?: number | false, near = 0, far = 0, max = 0.8): void {
		this.fog = color === false || color === undefined ? null : { color, near, far, max };
		if (this.active) {
			this.setProgram(this.pickProgram(), true);
		}
	}

	/**
	 * Temporarily switches all world effects (fog, dynamic lights, ambient
	 * tint) off/on without touching their settings. Used for the HUD. The
	 * see-through hole is switched with them; the palette is not affected. `begin()`
	 * switches the effects on again at the start of every frame.
	 *
	 * @since 1.0.0
	 *
	 * @param enabled - Whether the world effects are applied to the following draws.
	 */
	setEffectsEnabled(enabled: boolean): void {
		if (enabled !== this.effects) {
			this.effects = enabled;
			if (this.active) {
				this.setProgram(this.pickProgram(), true);
			}
		}
	}

	/**
	 * Alias of setEffectsEnabled(), kept for the original fog on/off semantics. Note
	 * that it switches all world effects, not only the fog.
	 *
	 * @since 1.0.0
	 *
	 * @param enabled - Whether the world effects are applied to the following draws.
	 */
	setFogEnabled(enabled: boolean): void {
		this.setEffectsEnabled(enabled);
	}

	/**
	 * Sets the global tint of the world, each component may exceed 1 (flashes). The
	 * vertex colors are multiplied by it. (1, 1, 1) is neutral. Not applied while the
	 * effects are disabled.
	 *
	 * @since 1.0.0
	 *
	 * @param r - Red factor; 1 = unchanged.
	 * @param g - Green factor; 1 = unchanged.
	 * @param b - Blue factor; 1 = unchanged.
	 */
	setAmbient(r: number, g: number, b: number): void {
		const a = this.ambient;
		if (a[0] === r && a[1] === g && a[2] === b) { return; }
		a[0] = r; a[1] = g; a[2] = b;
		if (this.active) {
			this.setProgram(this.pickProgram(), true);
		}
	}

	/**
	 * Sets the dynamic point lights for the following draws. A light adds its color
	 * to the fragments around it, fading out to nothing at its radius. The values are
	 * copied. The lights stay set until this is called again.
	 *
	 * @since 1.0.0
	 *
	 * @param count - Number of lights; limited to `MAX_LIGHTS`. 0 switches the lights
	 * off.
	 * @param positions - Optional. 4 floats per light: x, y (up), z in GL space and the
	 * radius in world units (at least 0.001). Without it all lights are black.
	 * @param colors - Optional. 3 floats per light: r, g, b (may exceed 1). Without it
	 * all lights are black.
	 */
	setLights(count: number, positions?: Float32Array, colors?: Float32Array): void {
		count = Math.min(count, MAX_LIGHTS);
		if (count === 0 && this.lightCount === 0) { return; }
		this.lightCount = count;
		const pos = this.lightPos, col = this.lightColor;
		for (let i = 0; i < MAX_LIGHTS; i++) {
			const on = i < count && positions && colors;
			pos[i * 4] = on ? positions[i * 4] : 0;
			pos[i * 4 + 1] = on ? positions[i * 4 + 1] : 0;
			pos[i * 4 + 2] = on ? positions[i * 4 + 2] : 0;
			pos[i * 4 + 3] = on ? Math.max(positions[i * 4 + 3], 0.001) : 1;
			col[i * 3] = on ? colors[i * 3] : 0;
			col[i * 3 + 1] = on ? colors[i * 3 + 1] : 0;
			col[i * 3 + 2] = on ? colors[i * 3 + 2] : 0;
		}
		if (this.active) {
			this.setProgram(this.pickProgram(), true);
		}
	}

	/**
	 * Restricts the output to a fixed palette (e.g. the 4 shades of a Game
	 * Boy): every pixel becomes the palette color that matches its
	 * brightness. Pass the colors (0xRRGGBB) from dark to bright, or null
	 * to switch the palette off. The palette also applies to the HUD (it is not
	 * one of the effects switched by `setEffectsEnabled()`). Changing the number of
	 * colors makes the affected shader programs compile again.
	 *
	 * @since 1.0.0
	 *
	 * @param colors - The palette colors as 0xRRGGBB, from dark to bright; null or an
	 * empty array switches the palette off.
	 * @param dither - Optional. Strength of the ordered dithering between shades, 0..1.
	 * Default 1.
	 * @param gamma - Optional. Exponent applied to the brightness before it is mapped;
	 * below 1 brightens the picture. Default 1.
	 */
	setPalette(colors: readonly number[] | null, dither = 1, gamma = 1): void {
		const size = colors ? colors.length : 0;
		if (size !== (this.palette ? this.palette.length / 3 : 0)) {
			// The palette size is compiled into the shaders
			for (let i = 0; i < this.programs.length; i++) {
				const program = this.programs[i];
				if (i & 4 && program) {
					if (this.resourceGeneration === this.generation) { this.gl.deleteProgram(program.program); }
					this.programs[i] = null;
				}
			}
		}
		this.palette = colors && size
			? new Float32Array(colors.flatMap(c => [((c >> 16) & 0xff) / 255, ((c >> 8) & 0xff) / 255, (c & 0xff) / 255]))
			: null;
		this.paletteParams[0] = dither;
		this.paletteParams[1] = gamma;
		if (this.active) {
			this.setProgram(this.pickProgram(), true);
		}
	}

	/**
	 * Cuts a dithered, circular hole into all world geometry (the static
	 * meshes) that lies in front of a point, so that this point - typically
	 * the player's character - stays visible when something is in the way.
	 * Entities and the HUD are not affected.
	 *
	 * The position of the hole on screen is computed when a camera is set, so call
	 * this before `setCamera()`. The hole only appears with a PerspectiveCamera.
	 *
	 * @since 1.0.0
	 *
	 * @param x - GL space x (= map x) of the point; pass null to switch the hole off.
	 * @param y - Optional. GL space y (up) of the point. Default 0.
	 * @param z - Optional. GL space z (= map y) of the point. Default 0.
	 * @param radius - Optional. Radius of the hole around the point, in world units.
	 * Default 0.
	 */
	setSeeThrough(x: number | null, y = 0, z = 0, radius = 0): void {
		const was = !!this.seeThrough;
		if (x === null) { this.seeThrough = null; }
		else {
			const s = this.seeThrough || (this.seeThrough = new Float32Array(4));
			s[0] = x; s[1] = y; s[2] = z; s[3] = radius;
		}
		if (this.active && was !== !!this.seeThrough) {
			this.setProgram(this.pickProgram(), true);
		}
	}

	/**
	 * Projects the see-through point with the current camera into window coordinates
	 * and stores the result in `seeThroughFrag`. The hole reaches to a quarter of its
	 * radius in front of the point. There is no hole (radius 0) for non perspective
	 * cameras and for points behind the camera. Also zeroes the program's uniform.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param perspective - Whether the current camera is a PerspectiveCamera.
	 */
	private updateSeeThrough(perspective: boolean): void {
		const out = this.seeThroughFrag, s = this.seeThrough, m = this.mvp;
		out[2] = 0; // Radius 0 = no hole
		out[3] = 0;
		if (s && perspective) {
			const w = m[3] * s[0] + m[7] * s[1] + m[11] * s[2] + m[15];
			if (w > 0.01) {
				const cx = (m[0] * s[0] + m[4] * s[1] + m[8] * s[2] + m[12]) / w;
				const cy = (m[1] * s[0] + m[5] * s[1] + m[9] * s[2] + m[13]) / w;
				const vp = this.viewport;
				out[0] = vp.x + (cx * 0.5 + 0.5) * vp.width;
				out[1] = vp.y + (cy * 0.5 + 0.5) * vp.height;
				// Size of one world unit at that depth, in pixels
				const scale = (Math.hypot(m[1], m[5], m[9]) * vp.height * 0.5) / w;
				out[2] = Math.max(s[3] * scale, 1);
				out[3] = w - s[3] * 0.25;
			}
		}
		// Start closed; pushMesh() opens the hole for the world geometry
		const u = this.program.uniform.seeThrough;
		if (u) { this.gl.uniform4f(u, 0, 0, 0, 0); }
		this.seeThroughApplied = false;
	}

	/**
	 * Opens or closes the see-through hole in the current program by setting or zeroing
	 * its `seeThrough` uniform. The hole only applies to meshes, not to the dynamic
	 * quads. Does nothing if the program has no such uniform.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param on - Whether the hole should be open. It stays closed if there is no hole.
	 */
	private applySeeThrough(on: boolean): void {
		const u = this.program.uniform.seeThrough;
		if (!u) { return; }
		on = on && this.seeThroughFrag[2] > 0;
		if (on && !this.seeThroughApplied) { this.gl.uniform4fv(u, this.seeThroughFrag); }
		else if (!on && this.seeThroughApplied) { this.gl.uniform4f(u, 0, 0, 0, 0); }
		this.seeThroughApplied = on;
	}

	/**
	 * Returns the shader program for the current combination of fog, lights, palette
	 * and see-through, compiling it on first use.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @returns The program matching the current settings.
	 *
	 * @throws Error if the program has to be compiled and that fails.
	 */
	private pickProgram(): Program {
		const fog = this.effects && !!this.fog, lights = this.effects && this.lightCount > 0;
		const paletteSize = this.palette ? this.palette.length / 3 : 0;
		const hole = this.effects && !!this.seeThrough;
		const index = (fog ? 1 : 0) | (lights ? 2 : 0) | (paletteSize ? 4 : 0) | (hole ? 8 : 0);
		let program = this.programs[index];
		if (!program) {
			const source = createShaderSource(fog, lights, paletteSize, hole);
			program = this.programs[index] = new Program(this.gl, source.vertex, source.fragment);
		}
		return program;
	}

	/**
	 * Makes a camera current for the following draws: draws the quads waiting in the
	 * batch, uploads the camera's projection * view matrix and applies its `depthTest`.
	 * The matrices are read now; call this again after moving the camera. Call between
	 * `begin()` and `end()`.
	 *
	 * In stereo mode, inside the `render()` callback, the projection is replaced by
	 * the current eye's. A PerspectiveCamera is shifted sideways by half the eye
	 * separation; an OrthoCamera (the HUD) is put on a plane `hudDistance` in front of
	 * the head, rotated by the head pose.
	 *
	 * @since 1.0.0
	 *
	 * @param camera - The camera to use.
	 */
	setCamera(camera: Camera): void {
		this.flush();

		let projection = camera.projection();
		let view = camera.view();

		const eye = this.currentEye, stereo = this.stereo;
		if (eye && stereo) {
			if (camera instanceof PerspectiveCamera) {
				// Shift the view to the current eye, along the camera's right axis
				const yaw = camera.rotation[1];
				const offset = eye.offset * stereo.worldScale;
				mat4Translate(view, Math.cos(yaw) * -offset, 0, Math.sin(yaw) * offset);
				projection = eye.projection;
			}
			else if (camera instanceof OrthoCamera) {
				// Put the HUD on a plane floating in front of the head
				const rot = stereo.getHMDState().rotation;
				view = mat4Identity(this.stereoView);
				mat4RotateX(view, -rot[2]);
				mat4RotateZ(view, -rot[1]);
				if (stereo.hudFreelook) {
					mat4RotateY(view, -rot[0]);
				}
				else {
					this.hmdRotation += this.lastHmdRotation - rot[0];
					this.hmdRotation *= 0.95;
					mat4RotateY(view, this.hmdRotation);
					this.lastHmdRotation = rot[0];
				}
				mat4Translate(view, -camera.width * 0.5, camera.height * 0.5, -stereo.hudDistance);
				mat4Scale(view, 1, -1, 1);
				projection = eye.projection;
			}
		}

		mat4Multiply(this.mvp, projection, view);
		this.gl.uniformMatrix4fv(this.program.uniform.mvp, false, this.mvp);
		if (this.seeThrough) { this.updateSeeThrough(camera instanceof PerspectiveCamera); }

		if (camera.depthTest !== this.depthTest) {
			this.depthTest = camera.depthTest;
			if (this.depthTest) { this.gl.enable(this.gl.DEPTH_TEST); }
			else { this.gl.disable(this.gl.DEPTH_TEST); }
		}
	}

	/**
	 * Makes a shader program current and uploads the renderer's state to its uniforms
	 * (texture unit, `alphaTest`, matrix, ambient tint and, where the program has them,
	 * fog, palette, lights and a closed see-through hole). Quads waiting in the batch
	 * are drawn with the previous program first.
	 *
	 * The renderer calls this itself whenever a setting changes and in `begin()`, each
	 * time with the program matching its settings, so a custom program stays current
	 * only until then.
	 *
	 * @since 1.0.0
	 *
	 * @param program - The program to use.
	 * @param force - Optional. Upload the uniforms even if `program` is already current.
	 * Default false.
	 */
	setProgram(program: Program, force = false): void {
		if (program === this.program && !force) { return; }

		this.flush();
		this.program = program;

		const gl = this.gl, u = program.uniform;
		gl.useProgram(program.program);
		gl.uniform1i(u.tex, 0);
		gl.uniform1f(u.alphaTest, this.alphaTest);
		gl.uniformMatrix4fv(u.mvp, false, this.mvp);

		if (this.effects) { gl.uniform3fv(u.ambient, this.ambient); }
		else { gl.uniform3f(u.ambient, 1, 1, 1); }

		const fog = this.fog;
		if (fog && u.fogColor) {
			gl.uniform3f(
				u.fogColor,
				((fog.color >> 16) & 0xff) / 255, ((fog.color >> 8) & 0xff) / 255, (fog.color & 0xff) / 255
			);
			gl.uniform1f(u.fogNear, fog.near);
			gl.uniform1f(u.fogFar, fog.far);
			gl.uniform1f(u.fogMax, fog.max);
		}
		if (this.palette && u.palette) {
			gl.uniform3fv(u.palette, this.palette);
			gl.uniform2fv(u.paletteParams, this.paletteParams);
		}
		if (u.lightPos) {
			gl.uniform4fv(u.lightPos, this.lightPos);
			gl.uniform3fv(u.lightColor, this.lightColor);
		}
		if (u.seeThrough) {
			gl.uniform4f(u.seeThrough, 0, 0, 0, 0);
			this.seeThroughApplied = false;
		}
	}

	/**
	 * Selects the texture for the quads pushed afterwards. If it differs from the current
	 * one (or is marked dirty) the quads waiting in the batch are drawn first. The texture
	 * is uploaded here if it is dirty or not on the GPU yet. `pushQuad()` and
	 * `pushMesh()` call this themselves.
	 *
	 * @since 1.0.0
	 *
	 * @param texture - The texture, or null for the plain white texture.
	 */
	setTexture(texture: DioramaImage | null): void {
		texture = texture || this.whiteTexture;
		if (texture === this.texture && !texture.dirty) { return; }

		this.flush();
		this.texture = texture;

		if (texture.dirty || !texture.glTexture) {
			this.uploadTexture(texture);
		}
		else {
			this.gl.bindTexture(this.gl.TEXTURE_2D, texture.glTexture.webGLTexture);
		}
	}

	/**
	 * Uploads the pixels of an image through Phaser's renderer and leaves the texture
	 * bound. The GL texture is a Phaser `WebGLTextureWrapper`, created on first use and
	 * updated afterwards; Phaser restores it after a context loss. It is uploaded with
	 * premultiplied alpha and not flipped, uses nearest magnification, linear
	 * minification and clamps at its edges. Raw `pixels` take precedence over
	 * `uploadSource`. Clears `image.dirty`.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param image - The image to upload.
	 */
	private uploadTexture(image: DioramaImage): void {
		const gl = this.gl, phaser = this.phaser;
		image.dirty = false;

		let data: ImageSource | Uint8Array | null = image.uploadSource;
		if (image.pixels) {
			// Raw bytes are not premultiplied by the browser, so do it by hand
			const src = image.pixels, px = new Uint8Array(src.length);
			for (let i = 0; i < src.length; i += 4) {
				const a = src[i + 3] / 255;
				px[i] = src[i] * a; px[i + 1] = src[i + 1] * a; px[i + 2] = src[i + 2] * a; px[i + 3] = src[i + 3];
			}
			data = px;
		}

		// We bind textures behind the back of Phaser's texture unit cache, so make it
		// forget what it believes is bound before it binds for the upload
		phaser.glTextureUnits.unbindAllUnits();
		const width = image.textureWidth, height = image.textureHeight;
		if (!image.glTexture) {
			image.glTexture = phaser.createTexture2D(
				0, gl.LINEAR, gl.NEAREST, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE, gl.RGBA,
				data as never, width, height, true, false, false
			);
		}
		else {
			image.glTexture.update(
				data as never, width, height, false, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE, gl.LINEAR, gl.NEAREST, gl.RGBA
			);
		}

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, image.glTexture ? image.glTexture.webGLTexture : null);
	}

	/**
	 * Creates an image that is not backed by a Phaser texture, from an image source or
	 * from raw RGBA pixel data. The upload to the GPU happens lazily on first use. The
	 * image has an empty key and is not registered anywhere.
	 *
	 * @since 1.0.0
	 *
	 * @param img - An image, canvas or bitmap, or raw RGBA bytes (non premultiplied, 4
	 * per pixel).
	 * @param width - Optional. Width in pixels. Default is the width of the image source,
	 * or 1 for raw bytes.
	 * @param height - Optional. Height in pixels. Default is the height of the image
	 * source, or 1 for raw bytes.
	 *
	 * @returns The new image.
	 */
	loadTexture(img: ImageSource | Uint8Array, width?: number, height?: number): DioramaImage {
		return img instanceof Uint8Array
			? DioramaImage.fromPixels('', img, width ?? 1, height ?? 1)
			: new DioramaImage('', img, width, height);
	}

	/**
	 * Frees the GL texture of an image (through Phaser's renderer); it is uploaded
	 * again if the image is used later. Do not call this while a frame is being drawn.
	 *
	 * @since 1.0.0
	 *
	 * @param image - The image whose GL texture is deleted.
	 */
	deleteTexture(image: DioramaImage): void {
		if (image.glTexture) {
			this.phaser.deleteTexture(image.glTexture);
		}
		if (this.texture === image) { this.texture = null; }
		image.glTexture = null;
		image.dirty = true;
	}

	// ---------------------------------------------------------------------
	// Drawing

	/**
	 * Draws all quads waiting in the dynamic batch in one draw call, with blending
	 * enabled and without the see-through hole, and empties the batch. Does nothing if
	 * the batch is empty. Called automatically whenever the texture, program, camera or
	 * another setting changes, when the batch is full and at the end of a frame.
	 *
	 * @since 1.0.0
	 */
	flush(): void {
		const count = this.bufferIndex;
		if (count === 0) { return; }

		const gl = this.gl;
		this.setBlend(true);
		this.applySeeThrough(false);
		this.bindVao(this.batchVao);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.batchVbo);
		gl.bufferData(gl.ARRAY_BUFFER, this.buffer.subarray(0, count * Quad.SIZE), gl.STREAM_DRAW);
		this.drawQuads(0, count);
		this.bufferIndex = 0;
	}

	/**
	 * Adds a quad to the dynamic batch. The quad's vertex data is copied, so the quad
	 * may be changed and pushed again right away. The batch is drawn when the texture
	 * changes or it is full; quads are drawn in the order they were pushed. Call between
	 * `begin()` and `end()`, after `setCamera()`.
	 *
	 * @since 1.0.0
	 *
	 * @param quad - The quad to draw.
	 */
	pushQuad(quad: Quad): void {
		this.setTexture(quad.texture);
		if (this.bufferIndex >= this.bufferSize) {
			this.flush();
		}
		quad.copyToBuffer(this.bufferWords, this.bufferIndex * Quad.SIZE);
		this.bufferIndex++;
	}

	/**
	 * Draws a mesh. Meshes are drawn immediately from their own static vertex buffer,
	 * after the quads waiting in the batch, without blending and with the see-through
	 * hole (if one is set) open: one draw call per texture group and chunk of 16384
	 * quads.
	 *
	 * The vertex buffer is uploaded the first time the mesh is drawn (and again after
	 * a context restore); later only the quads listed in `mesh.dirtyQuads` are patched.
	 * `mesh.dirtyQuads` is emptied either way. Empty meshes are skipped.
	 *
	 * @since 1.0.0
	 *
	 * @param mesh - The mesh to draw.
	 */
	pushMesh(mesh: TileMesh): void {
		this.flush();
		if (!mesh.length) { return; }

		const gl = this.gl;
		let gpu = mesh.gpu;

		if (!gpu || gpu.generation !== this.generation) {
			const vbo = gl.createBuffer()!;
			gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
			gl.bufferData(gl.ARRAY_BUFFER, mesh.buffer, mesh.animatedTiles.length ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
			const vaos: VaoRef[] = [];
			for (let first = 0; first < mesh.length; first += CHUNK_QUADS) {
				vaos.push(this.createVao(vbo, first * Quad.BYTES));
			}
			gpu = mesh.gpu = { generation: this.generation, vbo, vaos };
			mesh.dirtyQuads.length = 0;
		}
		else if (mesh.dirtyQuads.length) {
			// Patch only the quads whose animation frame changed
			gl.bindBuffer(gl.ARRAY_BUFFER, gpu.vbo);
			const dirty = mesh.dirtyQuads;
			for (let i = 0; i < dirty.length; i++) {
				const start = dirty[i] * Quad.SIZE;
				gl.bufferSubData(gl.ARRAY_BUFFER, start * 4, mesh.buffer.subarray(start, start + Quad.SIZE));
			}
			dirty.length = 0;
		}

		this.setBlend(false);
		this.applySeeThrough(true);

		const groups = mesh.groups;
		for (let g = 0; g < groups.length; g++) {
			const group = groups[g];
			this.setTexture(group.texture);

			let first = group.first, count = group.count;
			while (count > 0) {
				const local = first & (CHUNK_QUADS - 1);
				const n = Math.min(count, CHUNK_QUADS - local);
				this.bindVao(gpu.vaos[first >> CHUNK_SHIFT]);
				this.drawQuads(local, n);
				first += n;
				count -= n;
			}
		}
	}

	/**
	 * Frees the GPU buffers of a mesh (its vertex buffer and VAOs) and sets `mesh.gpu`
	 * to null. The mesh is uploaded again if it is drawn later.
	 *
	 * @since 1.0.0
	 *
	 * @param mesh - The mesh whose GPU resources are deleted.
	 */
	deleteMesh(mesh: TileMesh): void {
		const gpu = mesh.gpu;
		if (gpu && gpu.generation === this.generation) {
			const gl = this.gl;
			for (const ref of gpu.vaos) { gl.deleteVertexArray(ref.vao); }
			gl.deleteBuffer(gpu.vbo);
		}
		mesh.gpu = null;
		this.boundVao = null;
	}

	// ---------------------------------------------------------------------
	// Stereo

	/**
	 * Switches side by side stereo rendering on or off. With settings, `render()`
	 * draws the scene once per eye into the left and right half of the render target.
	 * Usually called through `DioramaPlugin.setStereoMode()`.
	 *
	 * `viewportFov` and `eyeSeparation` of the settings are read now and whenever the
	 * size changes; call this again after changing them.
	 *
	 * @since 1.0.0
	 *
	 * @param settings - The stereo settings, or null to switch stereo mode off.
	 */
	setStereo(settings: StereoSettings | null): void {
		this.stereo = settings;
		this.updateEyes();
	}

	/**
	 * Recomputes the viewport, offset and projection of both eyes from the stereo
	 * settings and the size of the render target. The eyes share one symmetric
	 * projection with the horizontal field of view `viewportFov`, near plane 1 and far
	 * plane 10000. Does nothing while stereo mode is off.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private updateEyes(): void {
		const stereo = this.stereo;
		if (!stereo) { return; }

		const { left, right } = this.eyes;
		const w2 = this.width >> 1;
		left.x = 0; left.y = 0; left.width = w2; left.height = this.height;
		right.x = w2; right.y = 0; right.width = this.width - w2; right.height = this.height;
		left.offset = -stereo.eyeSeparation / 2;
		right.offset = stereo.eyeSeparation / 2;

		const hTan = Math.tan(stereo.viewportFov / 2);
		const vTan = hTan * (this.height / Math.max(w2, 1));
		mat4PerspectiveTan(left.projection, vTan, vTan, hTan, hTan, 1, 10000);
		right.projection.set(left.projection);
	}
}
