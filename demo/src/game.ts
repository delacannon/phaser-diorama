import * as Phaser from 'phaser';
import { type DioramaConfig, DioramaPlugin } from 'phaser-diorama';
import { ArenaScene } from './arena/ArenaScene';
import { CardsScene } from './cards/CardsScene';
import { BootScene } from './scenes/BootScene';
import { CrawlerScene } from './crawler/CrawlerScene';
import { DanmakuScene } from './danmaku/DanmakuScene';
import { DefenseScene } from './defense/DefenseScene';
import { GameScene } from './scenes/GameScene';
import { HomeScene } from './home/HomeScene';
import { JrpgScene } from './jrpg/JrpgScene';
import { MazeScene } from './maze/MazeScene';
import { OctoScene } from './octo/OctoScene';
import { PlatformScene } from './platform/PlatformScene';
import { PuzzleScene } from './puzzle/PuzzleScene';
import { RaceScene } from './race/RaceScene';
import { RunnerScene } from './runner/RunnerScene';
import { RailScene } from './rail/RailScene';
import { ShmupScene } from './shmup/ShmupScene';
import { SlopesScene } from './slopes/SlopesScene';
import { G } from './state';

/**
 * The example games of the demo; each is one scene, started from its own page:
 *  - `game`     first person shooter (index.html)
 *  - `crawler`  grid based dungeon crawler
 *  - `shmup`    horizontal shoot 'em up
 *  - `rail`     into-the-screen rail shooter
 *  - `arena`    top-down twin-stick shooter
 *  - `race`     third person time trial racer
 *  - `platform` side view platformer
 *  - `puzzle`   top-down crate pushing puzzle
 *  - `defense`  top-down tower defense, all text drawn with Phaser bitmap fonts
 *  - `maze`     first person maze escape in the dark
 *  - `danmaku`  vertical bullet hell shooter
 *  - `runner`   endless runner on a track that is generated while you run
 *  - `slopes`   momentum platformer on hills built from ramp tiles
 *  - `octo`     first person shooter in octagonal rooms (diagonal walls)
 *  - `jrpg`     role playing game: village, dialogs, turn based battles
 *  - `cards`    lane based card battler at a table in a dark room
 *  - `home`     the start page: a walkable gallery hall with a picture of every game
 */
export type GameKey = 'game' | 'crawler' | 'shmup' | 'rail' | 'arena' | 'race' | 'platform' | 'puzzle' | 'defense' | 'maze' | 'danmaku' | 'runner' | 'slopes' | 'octo' | 'jrpg' | 'cards' | 'home';

/**
 * Plugin setup shared by all scenes of the demo. Each scene that wants a 3D view calls
 * this first in its `create()`. `diorama.setup()` creates the renderer, the camera, the
 * World and the view (a Phaser Image that shows the 3D frame) for that scene; all of it
 * is torn down again when the scene shuts down.
 *
 * @param diorama - The Diorama plugin of the scene (`this.diorama`).
 * @param config - Optional. Settings of the view, e.g. `fov` (vertical field of view in
 * degrees). Default `{}`: the view has the size of the game.
 *
 * @returns The plugin, ready to use: `world`, `camera` and `renderer` exist now.
 */
export function setupDiorama(diorama: DioramaPlugin, config: DioramaConfig = {}): DioramaPlugin {
	return diorama.setup(config);
}

/**
 * Creates the Phaser game. The BootScene generates all textures, then starts
 * the scene of the given example.
 *
 * All example pages share this one game configuration and differ only in the scene they
 * start; each entry file (main.ts, crawler.ts, ...) is a single call of this function.
 *
 * @param first - The example to start once the textures exist. Default `game`.
 *
 * @param options - Optional. `fill: true` makes the game fill its parent element instead of
 * using the fixed 960x540 view (used by the start page).
 * @returns The Phaser game.
 */
export function startGame(first: GameKey = 'game', options: { fill?: boolean } = {}): Phaser.Game {
	// The BootScene reads this to know which scene to start
	G.firstScene = first;

	const game = new Phaser.Game({
		// The plugin draws with WebGL; it does not work with the Canvas renderer
		type: Phaser.WEBGL,
		parent: 'game',
		width: 960,
		height: 540,
		backgroundColor: '#000000',
		// The games use a fixed 960x540 view that is scaled to fit. With `fill` the game
		// takes the size of its parent element instead and follows it when it changes;
		// the plugin resizes its 3D view along with the game (`autoResize`).
		scale: options.fill
			? { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' }
			: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
		input: { gamepad: true },
		plugins: {
			// Install Diorama as a Scene Plugin; every scene gets `this.diorama`
			// (config() takes the property name as its argument, default 'diorama')
			scene: [DioramaPlugin.config()]
		},
		// The first scene of the list starts automatically: the BootScene
		scene: [BootScene, GameScene, CrawlerScene, ShmupScene, RailScene, ArenaScene, RaceScene, PlatformScene, PuzzleScene, DefenseScene, MazeScene, DanmakuScene, RunnerScene, SlopesScene, OctoScene, JrpgScene, CardsScene, HomeScene]
	});

	// Handy for poking around in the browser console during development
	if (import.meta.env.DEV) {
		Object.assign(window, { demo: { game, G } });
	}
	return game;
}
