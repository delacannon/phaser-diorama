import * as Phaser from 'phaser';
import { DioramaPlugin } from 'phaser-diorama';
import { PreviewScene } from './editor/PreviewScene';
import { EditorUI } from './editor/ui';

// The level editor: a DOM panel on the left that edits the level as data, and a Phaser
// game on the right that shows it in 3D with the Diorama plugin. Every edit is baked to
// `LevelData` (with up to 8 `storeys`) and loaded into the preview.
const preview = new PreviewScene();

const game = new Phaser.Game({
	type: Phaser.WEBGL,
	parent: 'preview',
	backgroundColor: '#000000',
	// The 3D view fills the right half and follows its size
	scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
	render: { pixelArt: true },
	plugins: { scene: [DioramaPlugin.config()] },
	scene: [preview]
});

game.events.once(Phaser.Core.Events.READY, () => {
	const ui = new EditorUI(document.getElementById('editor')!, preview);
	if (import.meta.env.DEV) { Object.assign(window, { editor: { game, ui, preview } }); }
});
