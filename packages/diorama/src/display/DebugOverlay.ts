import * as Phaser from 'phaser';
import type { DioramaPlugin } from '../plugin/DioramaPlugin.js';

/**
 * @classdesc
 * A small text overlay with renderer statistics (the equivalent of the
 * original's debug panel additions). It shows the frame rate, the draw calls
 * and quads of the last rendered frame, the number of sectors traversed by
 * the culling and the number of entities in the world. Wireframe rendering
 * and entity drawing can be toggled through `wireframe` and `drawEntities`.
 *
 * The overlay is a regular Phaser Text Game Object that is added to the
 * plugin's scene. Create it after `this.diorama.setup()`:
 *
 * ```ts
 * const debug = new DebugOverlay(this.diorama);
 * debug.wireframe = true;
 * ```
 *
 * @since 1.0.0
 */
export class DebugOverlay {
	/**
	 * The Text Game Object that displays the statistics. It does not scroll with
	 * the camera (scroll factor 0) and has a depth of 100000. Hide it
	 * (`text.setVisible(false)`) to pause the updates of the overlay.
	 *
	 * @since 1.0.0
	 */
	readonly text: Phaser.GameObjects.Text;

	/**
	 * @listens Phaser.Scenes.Events#POST_UPDATE
	 * @listens Phaser.GameObjects.Events#DESTROY
	 *
	 * @param system - The DioramaPlugin of the scene; the text is added to its scene.
	 * @param x - Horizontal position of the text, in pixels of the Phaser game. Default 4.
	 * @param y - Vertical position of the text, in pixels of the Phaser game. Default 4.
	 */
	constructor(private readonly system: DioramaPlugin, x = 4, y = 4) {
		const scene = system.scene;
		this.text = scene.add.text(x, y, '', {
			fontFamily: 'monospace', fontSize: '12px', color: '#0f0', backgroundColor: 'rgba(0,0,0,0.5)'
		}).setScrollFactor(0).setDepth(100000);
		scene.sys.events.on(Phaser.Scenes.Events.POST_UPDATE, this.update, this);
		this.text.once(Phaser.GameObjects.Events.DESTROY, () => {
			scene.sys.events.off(Phaser.Scenes.Events.POST_UPDATE, this.update, this);
		});
	}

	/**
	 * Whether the renderer draws all quads as wireframes (lines) instead of
	 * textured triangles. This reads and writes `renderer.wireframe`, which is
	 * shared by all scenes of the game.
	 *
	 * @since 1.0.0
	 */
	get wireframe(): boolean { return this.system.renderer.wireframe; }
	set wireframe(v: boolean) { this.system.renderer.wireframe = v; }

	/**
	 * Whether the entities of the visible sectors are drawn. This reads and
	 * writes `world.culledSectors.drawEntitiesEnabled`. While no level is
	 * loaded it reads as true and setting it has no effect; it is therefore
	 * not carried over to the next level.
	 *
	 * @since 1.0.0
	 */
	get drawEntities(): boolean { return this.system.world.culledSectors?.drawEntitiesEnabled ?? true; }
	set drawEntities(v: boolean) {
		const sectors = this.system.world.culledSectors;
		if (sectors) { sectors.drawEntitiesEnabled = v; }
	}

	/**
	 * Writes the current statistics into the text. Called after every update
	 * of the scene; does nothing while the text is not visible.
	 *
	 * @since 1.0.0
	 * @internal
	 */
	private update(): void {
		if (!this.text.visible) { return; }
		const { renderer, world, scene } = this.system;
		this.text.setText(
			`fps ${scene.game.loop.actualFps.toFixed(0)}  draws ${renderer.drawCalls}  quads ${renderer.quadCount}` +
			`  sectors ${world.culledSectors?.sectorsTraversed ?? 0}  entities ${world.entities.length}`
		);
	}

	/**
	 * Destroys the text Game Object, which also removes the update listener
	 * from the scene. The same happens when the text is destroyed in any
	 * other way, e.g. when the scene shuts down.
	 *
	 * @since 1.0.0
	 */
	destroy(): void {
		this.text.destroy();
	}
}
