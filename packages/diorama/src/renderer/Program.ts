/**
 * Fixed attribute locations, shared by all programs so VAOs stay valid across program
 * switches. The index of a name is its attribute location: 0 = `pos`, 1 = `uv`,
 * 2 = `color`.
 *
 * @since 1.0.0
 */
export const ATTRIBUTES = ['pos', 'uv', 'color'] as const;

/**
 * @classdesc
 * A compiled and linked shader program with all its uniform locations collected.
 * The Renderer creates its programs lazily from the sources built by
 * `createShaderSource()`; a custom program can be made current with
 * `Renderer.setProgram()`.
 *
 * @since 1.0.0
 */
export class Program {
	/**
	 * The linked WebGL program.
	 *
	 * @since 1.0.0
	 */
	readonly program: WebGLProgram;

	/**
	 * The locations of all uniforms declared in the vertex and fragment source, by
	 * name. A location is null if the uniform is declared but not active in the linked
	 * program; names that are not declared at all are missing (undefined).
	 *
	 * @since 1.0.0
	 */
	readonly uniform: Record<string, WebGLUniformLocation | null> = {};

	/**
	 * Compiles both shaders, binds the attribute names in `ATTRIBUTES` to their fixed
	 * locations, links the program and collects the uniform locations.
	 *
	 * @param gl - The WebGL context to create the program in.
	 * @param vertexSource - GLSL source of the vertex shader.
	 * @param fragmentSource - GLSL source of the fragment shader.
	 *
	 * @throws Error if a shader does not compile or the program does not link, unless
	 * the WebGL context is lost.
	 */
	constructor(gl: WebGLRenderingContext, vertexSource: string, fragmentSource: string) {
		const vsh = this.compile(gl, vertexSource, gl.VERTEX_SHADER);
		const fsh = this.compile(gl, fragmentSource, gl.FRAGMENT_SHADER);

		const program = gl.createProgram()!;
		gl.attachShader(program, vsh);
		gl.attachShader(program, fsh);
		ATTRIBUTES.forEach((name, i) => gl.bindAttribLocation(program, i, name));
		gl.linkProgram(program);

		if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
			throw new Error('Diorama: program link failed: ' + gl.getProgramInfoLog(program));
		}
		gl.deleteShader(vsh);
		gl.deleteShader(fsh);
		this.program = program;

		const re = /\buniform\s+\w+\s+(\w+)/g;
		for (const source of [vertexSource, fragmentSource]) {
			let match: RegExpExecArray | null;
			while ((match = re.exec(source))) {
				this.uniform[match[1]] = gl.getUniformLocation(program, match[1]);
			}
		}
	}

	/**
	 * Creates and compiles one shader.
	 *
	 * @since 1.0.0
	 * @internal
	 *
	 * @param gl - The WebGL context.
	 * @param source - GLSL source of the shader.
	 * @param type - `gl.VERTEX_SHADER` or `gl.FRAGMENT_SHADER`.
	 *
	 * @returns The compiled shader.
	 *
	 * @throws Error with the shader info log if compilation fails, unless the WebGL
	 * context is lost.
	 */
	private compile(gl: WebGLRenderingContext, source: string, type: number): WebGLShader {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
			throw new Error('Diorama: shader compile failed: ' + gl.getShaderInfoLog(shader));
		}
		return shader;
	}
}

/**
 * GLSL preamble of the fragment shaders: selects `highp` float precision where the
 * device supports it in fragment shaders, `mediump` otherwise.
 *
 * @since 1.0.0
 * @internal
 */
const FRAGMENT_PRECISION = [
	'#ifdef GL_FRAGMENT_PRECISION_HIGH',
	'precision highp float;',
	'#else',
	'precision mediump float;',
	'#endif'
].join('\n');

/**
 * Max. number of dynamic point lights evaluated per fragment. This is the size of the
 * `lightPos` and `lightColor` uniform arrays; `Renderer.setLights()` ignores lights
 * beyond it.
 *
 * @since 1.0.0
 */
export const MAX_LIGHTS = 6;

/**
 * Builds the shader sources for a feature combination. Each combination is
 * its own branch free program; the renderer compiles them lazily.
 *
 * Textures are uploaded with premultiplied alpha, so the vertex color is
 * premultiplied here as well and blending uses (ONE, ONE_MINUS_SRC_ALPHA).
 * `ambient` is a global tint for the world (dimming, flashes).
 *
 * With `paletteSize` > 0 the final color is replaced by one of the palette
 * entries, picked by brightness with ordered (Bayer) dithering. Translucent
 * fragments are dithered as well instead of blended, so the output contains
 * nothing but palette colors.
 *
 * With `seeThrough`, world geometry in front of a point is cut open by a
 * dithered, circular hole (see Renderer.setSeeThrough).
 *
 * Uniforms of the generated shaders: `mvp` (projection * view), `ambient`, `tex`,
 * `alphaTest`; with fog `fogColor`, `fogNear`, `fogFar`, `fogMax` (distances in world units
 * along the view direction; the fog covers at most 80% of a fragment); with lights
 * `lightPos[MAX_LIGHTS]` (xyz in GL space, w = radius) and `lightColor[MAX_LIGHTS]`,
 * added on top of the vertex color; with a palette `palette[paletteSize]` and
 * `paletteParams` (x = dither strength, y = gamma); with see-through `seeThrough`
 * (x, y, radius in window pixels, w = depth up to which fragments are cut).
 *
 * @since 1.0.0
 *
 * @param fog - Whether to include distance fog.
 * @param lights - Whether to include the dynamic point lights.
 * @param paletteSize - Optional. Number of palette colors; it is compiled into the
 * fragment shader. 0 disables the palette. Default 0.
 * @param seeThrough - Optional. Whether to include the see-through hole. Default false.
 *
 * @returns The GLSL sources of the vertex and the fragment shader.
 */
export function createShaderSource(
	fog: boolean, lights: boolean, paletteSize = 0, seeThrough = false
): { vertex: string; fragment: string } {
	const palette = paletteSize > 0;
	const depth = fog || seeThrough;
	const vertex = `
precision highp float;
attribute vec3 pos;
attribute vec2 uv;
attribute vec4 color;
varying vec4 vColor;
varying vec2 vUv;
${depth ? 'varying float vDepth;' : ''}
${lights ? 'varying vec3 vWorld;' : ''}
uniform mat4 mvp;
uniform vec3 ambient;
void main(void) {
	vColor = vec4(color.rgb * ambient * color.a, color.a);
	vUv = uv;
	gl_Position = mvp * vec4(pos, 1.0);
	${depth ? 'vDepth = gl_Position.w;' : ''}
	${lights ? 'vWorld = pos;' : ''}
}`;

	const fragment = `
${FRAGMENT_PRECISION}
varying vec4 vColor;
varying vec2 vUv;
uniform sampler2D tex;
uniform float alphaTest;
${depth ? 'varying float vDepth;' : ''}
${fog ? 'uniform vec3 fogColor;\nuniform float fogNear;\nuniform float fogFar;\nuniform float fogMax;' : ''}
${seeThrough ? 'uniform vec4 seeThrough;' : ''}
${lights ? `varying vec3 vWorld;\nuniform vec4 lightPos[${MAX_LIGHTS}];\nuniform vec3 lightColor[${MAX_LIGHTS}];` : ''}
${palette || seeThrough ? `float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }` : ''}
${palette ? `uniform vec3 palette[${paletteSize}];
uniform vec2 paletteParams;` : ''}
void main(void) {
	${seeThrough ? `if (vDepth < seeThrough.w) {
		// Inside the hole: fully open in the middle, dithered towards the rim
		float r = distance(gl_FragCoord.xy, seeThrough.xy) / seeThrough.z;
		if (r < 1.0 && bayer4(gl_FragCoord.xy * 0.5) + 0.06 > r * r * r) discard;
	}` : ''}
	vec4 t = texture2D(tex, vUv);
	if (t.a < alphaTest) discard;
	vec4 c = t * vColor;
	${lights ? `vec3 l = vec3(0.0);
	for (int i = 0; i < ${MAX_LIGHTS}; i++) {
		vec3 d = vWorld - lightPos[i].xyz;
		float a = max(0.0, 1.0 - dot(d, d) / (lightPos[i].w * lightPos[i].w));
		l += lightColor[i] * (a * a);
	}
	c.rgb += t.rgb * l * vColor.a;` : ''}
	${fog ? `float fogFactor = min(smoothstep(fogNear, fogFar, vDepth), fogMax);
	c.rgb = mix(c.rgb, fogColor * c.a, fogFactor);` : ''}
	${palette ? `float threshold = bayer4(gl_FragCoord.xy);
	if (c.a < 0.999 && c.a <= threshold) discard;
	vec3 rgb = c.rgb / max(c.a, 0.001);
	float lum = pow(clamp(dot(rgb, vec3(0.299, 0.587, 0.114)), 0.0, 1.0), paletteParams.y);
	float index = floor(clamp(lum * ${(paletteSize - 1).toFixed(1)} + (threshold - 0.5) * paletteParams.x + 0.5, 0.0, ${(paletteSize - 1).toFixed(1)}));
	vec3 col = palette[0];
	for (int i = 1; i < ${paletteSize}; i++) {
		if (float(i) == index) col = palette[i];
	}
	c = vec4(col, 1.0);` : ''}
	gl_FragColor = c;
}`;

	return { vertex, fragment };
}

/**
 * The basic shader sources (no lights, no palette, no see-through), with and without
 * fog. Each getter builds the source anew with `createShaderSource()`.
 *
 * @since 1.0.0
 */
export const Shaders = {
	/**
	 * Source of the vertex shader without fog.
	 *
	 * @since 1.0.0
	 */
	get Vertex(): string { return createShaderSource(false, false).vertex; },

	/**
	 * Source of the fragment shader without fog.
	 *
	 * @since 1.0.0
	 */
	get Fragment(): string { return createShaderSource(false, false).fragment; },

	/**
	 * Source of the vertex shader with fog.
	 *
	 * @since 1.0.0
	 */
	get VertexWithFog(): string { return createShaderSource(true, false).vertex; },

	/**
	 * Source of the fragment shader with fog.
	 *
	 * @since 1.0.0
	 */
	get FragmentWithFog(): string { return createShaderSource(true, false).fragment; }
};
