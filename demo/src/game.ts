import * as Phaser from 'phaser';
import { type DioramaConfig, DioramaPlugin } from 'phaser-diorama';
import { ArenaScene } from './arena/ArenaScene';
import { CardsScene } from './cards/CardsScene';
import { BootScene } from './scenes/BootScene';
import { CrawlerScene } from './crawler/CrawlerScene';
import { DanmakuScene } from './danmaku/DanmakuScene';
import { DefenseScene } from './defense/DefenseScene';
import { DerelictScene } from './derelict/DerelictScene';
import { FlutterScene } from './flutter/FlutterScene';
import { GameScene } from './scenes/GameScene';
import { HomeScene } from './home/HomeScene';
import { JrpgScene } from './jrpg/JrpgScene';
import { KanaScene } from './kana/KanaScene';
import { LancerScene } from './lancer/LancerScene';
import { LeapScene } from './leap/LeapScene';
import { MazeScene } from './maze/MazeScene';
import { OctoScene } from './octo/OctoScene';
import { PlatformScene } from './platform/PlatformScene';
import { PuzzleScene } from './puzzle/PuzzleScene';
import { RaceScene } from './race/RaceScene';
import { RunnerScene } from './runner/RunnerScene';
import { RailScene } from './rail/RailScene';
import { ShmupScene } from './shmup/ShmupScene';
import { SlopesScene } from './slopes/SlopesScene';
import { SomnaScene } from './somna/SomnaScene';
import { G } from './state';
import { TacticsScene } from './tactics/TacticsScene';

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
 *  - `lancer`   five stage arcade shoot 'em up (Nova Lancer)
 *  - `somna`    short surreal dream platformer (Somnambula)
 *  - `derelict` first person sci-fi horror shooter on a derelict ship
 *  - `flutter`  one button flyer through pillars made of level geometry (Wisp Flutter)
 *  - `leap`     one button rooftop runner on a generated, collapsing city (Wisp Leap)
 *  - `tactics`  isometric turn based tactics battle on terrain with heights and ramps (Wisp Tactics)
 *  - `kana`     portrait, one finger dungeon crawler that teaches hiragana and katakana (Dungeons & Kanas)
 *  - `home`     the start page: a walkable gallery hall with a picture of every game
 */
export type GameKey = 'game' | 'crawler' | 'shmup' | 'rail' | 'arena' | 'race' | 'platform' | 'puzzle' | 'defense' | 'maze' | 'danmaku' | 'runner' | 'slopes' | 'octo' | 'jrpg' | 'cards' | 'lancer' | 'derelict' | 'somna' | 'flutter' | 'leap' | 'tactics' | 'kana' | 'home';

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
 * Sizes the game's parent element to the area that is really visible: on phones the
 * CSS viewport units can include the space behind the browser's bars, which would cut
 * off the bottom of the game.
 *
 * @returns The visible width and height, in CSS pixels.
 */
function fitParent(): { width: number; height: number } {
	const el = document.getElementById('game');
	// In fullscreen the element fills the whole screen by itself
	if (document.fullscreenElement) {
		if (el) { el.style.width = '100%'; el.style.height = '100%'; }
		return { width: window.screen.width, height: window.screen.height };
	}
	const width = window.visualViewport?.width ?? window.innerWidth;
	const height = window.visualViewport?.height ?? window.innerHeight;
	if (el) { el.style.width = `${width}px`; el.style.height = `${height}px`; }
	return { width, height };
}

/**
 * The height of a portrait game that is 540 pixels wide: it follows the shape of the
 * screen, so a phone held upright is covered without black bars (between 16:9 and
 * very tall 21:9 phones; desktop windows get the 16:9 portrait).
 *
 * @returns The game height in pixels.
 */
function portraitHeight(): number {
	const { width: w, height: h } = fitParent();
	const ratio = h / Math.max(1, w);
	return Math.round(540 * Math.min(2.4, Math.max(16 / 9, ratio)));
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
 * using the fixed 960x540 view (used by the start page). `portrait: true` uses a 540x960
 * view instead, for games made to be held upright on a phone.
 * @returns The Phaser game.
 */
export function startGame(first: GameKey = 'game', options: { fill?: boolean; portrait?: boolean } = {}): Phaser.Game {
	// The BootScene reads this to know which scene to start
	G.firstScene = first;

	const game = new Phaser.Game({
		// The plugin draws with WebGL; it does not work with the Canvas renderer
		type: Phaser.WEBGL,
		parent: 'game',
		width: options.portrait ? 540 : 960,
		height: options.portrait ? portraitHeight() : 540,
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
		scene: [BootScene, GameScene, CrawlerScene, ShmupScene, RailScene, ArenaScene, RaceScene, PlatformScene, PuzzleScene, DefenseScene, MazeScene, DanmakuScene, RunnerScene, SlopesScene, OctoScene, JrpgScene, CardsScene, LancerScene, DerelictScene, SomnaScene, KanaScene, FlutterScene, LeapScene, TacticsScene, HomeScene]
	});

	// Portrait games follow the visible area of the phone: when it changes (browser bars
	// showing or hiding, rotation) the game gets the new height and its scenes restart
	// (games save their state, e.g. Dungeons & Kanas keeps the adventure in localStorage)
	if (options.portrait) {
		let timer = 0;
		const refit = (): void => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				const height = portraitHeight();
				if (Math.abs(height - game.scale.height) >= 6) {
					game.scale.setGameSize(540, height);
					for (const scene of game.scene.getScenes(true)) { scene.scene.restart(); }
				}
				// Fit the canvas to the parent's new size (after the parent was resized)
				game.scale.refresh();
			}, 250);
		};
		window.addEventListener('resize', refit);
		window.visualViewport?.addEventListener('resize', refit);
		document.addEventListener('fullscreenchange', refit);
	}

	// Handy for poking around in the browser console during development
	if (import.meta.env.DEV) {
		Object.assign(window, { demo: { game, G } });
	}
	return game;
}
