import * as Phaser from 'phaser';
import type { DioramaPlugin } from '../plugin/DioramaPlugin.js';

/**
 * Shorthand for Phaser's WebGL renderer.
 *
 * @since 1.0.0
 * @internal
 */
type WebGLRenderer = Phaser.Renderer.WebGL.WebGLRenderer;

/**
 * Shorthand for Phaser's wrapper around a WebGL framebuffer.
 *
 * @since 1.0.0
 * @internal
 */
type FramebufferWrapper = Phaser.Renderer.WebGL.Wrappers.WebGLFramebufferWrapper;

/**
 * Number of render targets created so far by all views on the page. It is used to
 * give every render target a unique texture key (`__diorama_view_<n>`).
 *
 * @since 1.0.0
 * @internal
 */
let targetCounter = 0;

/**
 * The WebGL render step that is inserted before the regular Image rendering of a
 * View3D. It first lets the plugin render the 3D frame into the framebuffer of the
 * view (`DioramaPlugin.renderFrame()`) and then continues with the next render
 * step of the Game Object, which draws the Image that shows that framebuffer.
 *
 * @since 1.0.0
 * @internal
 *
 * @param renderer - The Phaser WebGL renderer.
 * @param gameObject - The View3D that is being rendered.
 * @param drawingContext - The current Phaser drawing context.
 * @param parentMatrix - The transform matrix of the parent container, if any.
 * @param step - The index of this render step. Treated as 0 if undefined.
 * @param displayList - The display list that is being rendered.
 * @param displayListIndex - The index of the Game Object in the display list.
 */
const renderStep: Phaser.Types.GameObjects.RenderWebGLStep = (
	renderer, gameObject, drawingContext, parentMatrix, step, displayList, displayListIndex
) => {
	// First render the 3D world into our framebuffer...
	(gameObject as View3D).system.renderFrame(renderer, drawingContext);

	// ...then let Phaser draw this Image (which shows that framebuffer) as usual.
	gameObject.renderWebGLStep(
		renderer, gameObject, drawingContext, parentMatrix, (step ?? 0) + 1, displayList, displayListIndex
	);
};

/**
 * @classdesc
 * The Game Object that shows the 3D viewport.
 *
 * The world is rendered into an offscreen framebuffer (with its own depth
 * buffer), which this Image then displays. Because it is a regular Phaser
 * Image you can position, scale, tint and fade it, put Game Objects in front
 * of it for a 2D HUD, apply camera effects and filters, and so on.
 *
 * A View3D is created and added to the scene by `DioramaPlugin.setup()`
 * and is available as `this.diorama.view`; there is normally no need to create
 * one yourself. Its origin is the top left corner and its `type` is
 * `DioramaView`. The plugin sets its display size to the logical size
 * of the view and its render target to that size times the resolution.
 *
 * @since 1.0.0
 */
export class View3D extends Phaser.GameObjects.Image {
	/**
	 * The framebuffer (color texture plus depth and stencil buffer) that the 3D
	 * frame is rendered into. It is null until `setTargetSize()` was called and
	 * after the view was destroyed.
	 *
	 * @default null
	 * @since 1.0.0
	 */
	framebuffer: FramebufferWrapper | null = null;

	/**
	 * Width of the render target, in pixels. 0 until `setTargetSize()` was called.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	targetWidth = 0;

	/**
	 * Height of the render target, in pixels. 0 until `setTargetSize()` was called.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	targetHeight = 0;

	/**
	 * Key of the current render target texture in Phaser's Texture Manager
	 * (`__diorama_view_<n>`), or an empty string before the first target was created.
	 *
	 * @default ''
	 * @since 1.0.0
	 * @internal
	 */
	private targetKey = '';

	/**
	 * @param scene - The Scene this Game Object belongs to. It is not added to the display
	 * list automatically.
	 * @param system - The DioramaPlugin that renders the 3D frame into this view.
	 * @param smooth - Whether the render target is scaled with linear filtering (true) or
	 * with nearest neighbour filtering, i.e. pixelated (false).
	 */
	constructor(scene: Phaser.Scene, public readonly system: DioramaPlugin, private readonly smooth: boolean) {
		super(scene, 0, 0, '__DEFAULT');
		this.type = 'DioramaView';
		this.setOrigin(0, 0);
		this.addRenderStep(renderStep, 0);
	}

	/**
	 * (Re)creates the render target with the given size in pixels. The size is
	 * rounded to whole pixels and is at least 1 x 1. Nothing happens if a
	 * render target of that size already exists; otherwise the old framebuffer
	 * and its texture are released, a new texture and framebuffer are created
	 * and the new texture is set as the texture of this Image. This does not
	 * change the display size of the Image.
	 *
	 * @since 1.0.0
	 *
	 * @param width - Width of the render target, in pixels.
	 * @param height - Height of the render target, in pixels.
	 *
	 * @throws Error if the texture for the render target could not be created.
	 */
	setTargetSize(width: number, height: number): void {
		width = Math.max(1, Math.round(width));
		height = Math.max(1, Math.round(height));
		if (width === this.targetWidth && height === this.targetHeight && this.framebuffer) {
			return;
		}

		this.releaseTarget();

		const renderer = this.scene.sys.renderer as WebGLRenderer;
		const scaleMode = this.smooth ? Phaser.ScaleModes.LINEAR : Phaser.ScaleModes.NEAREST;
		const texture = renderer.createTextureFromSource(null as never, width, height, scaleMode, true);
		if (!texture) {
			throw new Error('Diorama: could not create the render target');
		}

		// Depth + stencil gives us a 24 bit depth buffer
		this.framebuffer = renderer.createFramebuffer(texture, true, true);
		this.targetWidth = width;
		this.targetHeight = height;
		this.targetKey = `__diorama_view_${targetCounter++}`;
		this.scene.textures.addGLTexture(this.targetKey, texture);
		this.setTexture(this.targetKey);
	}

	/**
	 * Deletes the framebuffer and removes the render target texture from
	 * Phaser's Texture Manager. While the view still belongs to a scene its
	 * texture is switched back to `__DEFAULT` first. Does nothing if there is
	 * no framebuffer.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private releaseTarget(): void {
		if (!this.framebuffer) { return; }
		const scene = this.scene ?? this.system.scene;
		const renderer = scene.sys.renderer as WebGLRenderer;
		if (this.scene) {
			this.setTexture('__DEFAULT');
		}
		renderer.deleteFramebuffer(this.framebuffer);
		this.framebuffer = null;
		if (scene.textures.exists(this.targetKey)) {
			scene.textures.remove(this.targetKey);
		}
	}

	/**
	 * Releases the render target. Called by Phaser from GameObject.destroy().
	 *
	 * @since 1.0.0
	 * @internal
	 */
	protected preDestroy(): void {
		this.releaseTarget();
	}
}
