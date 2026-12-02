import * as Phaser from 'phaser';
import type { DioramaPlugin } from 'phaser-diorama';

/**
 * @classdesc
 * A scene with the Diorama plugin mapped to `this.diorama` (see the game config). All
 * scenes of the demo extend it instead of Phaser.Scene, so the property is typed once.
 * The plugin is installed for every scene by `DioramaPlugin.config()` in `startGame()`
 * (game.ts); a scene still has to call `this.diorama.setup()` in its `create()` to get a
 * 3D view.
 */
export class DioramaScene extends Phaser.Scene {
	/**
	 * The Diorama scene plugin of this scene. It is injected by Phaser through the plugin
	 * mapping, which is why it is only declared here and never assigned.
	 */
	declare diorama: DioramaPlugin;
}
