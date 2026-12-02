import type { DioramaPlugin } from '../plugin/DioramaPlugin.js';
import { Quad } from '../renderer/Quad.js';
import type { Renderer } from '../renderer/Renderer.js';
import type { DioramaImage } from '../renderer/DioramaImage.js';
import { Tile } from '../world/Tile.js';

/**
 * Creates the image that is used for the faces of the rotating block if none is
 * given: a 64 x 64 pixel canvas with three nested squares in shades of light gray.
 * It does not need any loaded asset, so it is available before preloading.
 *
 * @since 1.0.0
 * @internal
 *
 * @param system - The plugin; the image is a canvas texture in its scene's Texture Manager.
 *
 * @returns The image of the canvas texture `__diorama_loading_block`, created on first use.
 */
function defaultBlockImage(system: DioramaPlugin): DioramaImage {
	const key = '__diorama_loading_block';
	const textures = system.scene.textures;
	if (!textures.exists(key)) {
		const texture = textures.createCanvas(key, 64, 64)!;
		const ctx = texture.getContext();
		ctx.fillStyle = '#bbb';
		ctx.fillRect(0, 0, 64, 64);
		ctx.fillStyle = '#fff';
		ctx.fillRect(4, 4, 56, 56);
		ctx.fillStyle = '#ddd';
		ctx.fillRect(12, 12, 40, 40);
		texture.refresh();
	}
	return system.image(key);
}

/**
 * @classdesc
 * The 3D loading screen (the original `tpf.Loader`): a rotating block that
 * spins faster the further loading has progressed, and a progress bar.
 *
 * It is drawn instead of the world while its `draw` function is assigned to
 * `diorama.drawCallback`. Set the callback to null again to show the world, e.g.
 * in the scene's create(). Drawing moves and rotates the camera of the
 * plugin, so position the camera again afterwards.
 *
 * Usage, in a scene's preload():
 *
 * ```ts
 * const loading = new LoadingScreen(this.diorama.setup());
 * this.diorama.drawCallback = loading.draw;
 * this.load.on('progress', (v: number) => { loading.status = v; });
 * ```
 *
 * @since 1.0.0
 */
export class LoadingScreen {
	/**
	 * Loading progress, from 0 (nothing loaded) to 1 (complete). It sets the
	 * length of the progress bar and the speed of the rotation.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	status = 0;

	/**
	 * Current angle of the camera around the block, in radians. `draw`
	 * advances it by `12 * status * status` radians per second.
	 *
	 * @default 0
	 * @since 1.0.0
	 */
	rotation = 0;

	/**
	 * Size of the complete progress bar in world units: `x` is its length,
	 * `y` its thickness. For comparison, the block is 8 units wide and the
	 * camera is 20 units away from it. The dark background of the bar is
	 * created in the constructor, so later changes only affect the bar itself.
	 *
	 * @since 1.0.0
	 */
	barSize = { x: 16, y: 0.1 };

	/**
	 * The four side faces of the rotating block.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly blockFaces: Tile[] = [];

	/**
	 * The quad of the progress bar. It is resized and repositioned every
	 * frame so that it grows from the left end of the background.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly loadingBar: Quad;

	/**
	 * The dark gray quad behind the progress bar that shows its full length.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private readonly loadingBarBackground: Quad;

	/**
	 * @param system - The DioramaPlugin of the scene, as returned by `diorama.setup()`.
	 * Its camera and `tick` are used for drawing.
	 * @param blockImage - Optional. The image shown on each side of the block; it is
	 * scaled so that its width covers the 8 world units of a side. Default is a
	 * generated light gray block image.
	 */
	constructor(private readonly system: DioramaPlugin, blockImage: DioramaImage = defaultBlockImage(system)) {
		this.loadingBarBackground = new Quad(this.barSize.x, this.barSize.y);
		this.loadingBarBackground.setPosition(0, -8, 0);
		this.loadingBarBackground.setColor({ r: 0.1, g: 0.1, b: 0.1 });

		this.loadingBar = new Quad(this.barSize.x, this.barSize.y);
		this.loadingBar.setPosition(0, -8, 0);

		const scale = 8 / blockImage.width;
		const faces: [number, number, number][] = [[0, -4, 0], [4, 0, -Math.PI / 2], [0, 4, 0], [-4, 0, Math.PI / 2]];
		for (const [x, z, rot] of faces) {
			const face = new Tile(blockImage, 0, blockImage.width, blockImage.height, scale);
			face.quad.setPosition(x, 0, z);
			face.quad.setRotation(0, rot, 0);
			this.blockFaces.push(face);
		}
	}

	/**
	 * Draws one frame of the loading screen. This is a bound function; assign
	 * it to `diorama.drawCallback`.
	 *
	 * It advances `rotation`, clears the view to black, draws the block with
	 * the camera circling around it and then the progress bar with a
	 * stationary camera. Fog and the other world effects are switched off
	 * while drawing and switched on again afterwards if fog was set. The
	 * position and rotation of the plugin's camera are overwritten and not
	 * restored.
	 *
	 * @since 1.0.0
	 *
	 * @param renderer - The renderer to draw with, as passed to the draw callback.
	 */
	readonly draw = (renderer: Renderer): void => {
		const camera = this.system.camera;
		const fogged = renderer.fog;
		this.rotation += 12 * this.status * this.status * this.system.tick;

		renderer.setFogEnabled(false);
		renderer.setClearColor(0, 0, 0);
		renderer.clear(true, true);

		// Rotate the camera around the center block
		camera.position[0] = Math.cos(this.rotation) * 20;
		camera.position[1] = 0;
		camera.position[2] = Math.sin(this.rotation) * 20;
		camera.rotation[0] = camera.rotation[2] = 0;
		camera.rotation[1] = -this.rotation + Math.PI / 2;
		renderer.setCamera(camera);

		for (let i = 0; i < this.blockFaces.length; i++) {
			const c = (Math.sin(this.rotation - (i + 1.2) * Math.PI / 2) + 1) / 2;
			const quad = this.blockFaces[i].quad;
			quad.setColor({ r: c, g: c, b: c });
			renderer.pushQuad(quad);
		}

		// Reset the camera to a stationary position for the loading bar
		camera.position[0] = 0;
		camera.position[2] = 20;
		camera.rotation[1] = 0;
		renderer.setCamera(camera);

		this.loadingBar.setPosition(-(1 - this.status) * this.barSize.x / 2, -8, 0);
		this.loadingBar.setSize(Math.max(this.status, 0.0001) * this.barSize.x, this.barSize.y);
		renderer.pushQuad(this.loadingBarBackground);
		renderer.pushQuad(this.loadingBar);

		if (fogged) { renderer.setFogEnabled(true); }
	};
}
