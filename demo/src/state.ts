import type { Controls } from './Controls';
import type { Player } from './entities/Player';
import type { GameHud } from './GameHud';

/**
 * Game state shared between the scene, the HUD and the entities. Entities are created by
 * the plugin's World (`world.spawnEntity()` / level data), so they cannot get the scene
 * handed to their constructor; this module-level object is how they reach the HUD, the
 * input and each other. The first person shooter (GameScene) fills all of it; the other
 * examples only use `sfx` and `onImpact`.
 */
export const G = {
	/** Key of the scene the BootScene starts once everything is ready. */
	firstScene: 'game',
	/**
	 * State of the first person shooter: `title` (title screen, the camera looks around),
	 * `playing`, `dead` (the player was killed, a click restarts) or `won` (only used by
	 * the octagon shooter, OctoScene: the last hall is cleared, the game stands still).
	 */
	mode: 'title' as 'title' | 'playing' | 'dead' | 'won',
	/** Number of wisps killed since the level was started; shown by the HUD. */
	kills: 0,
	/** The player entity of the current level. It registers itself in `Player.init()`. */
	player: null as Player | null,
	/** The HUD of the first person shooter; created in `GameScene.create()`. */
	hud: null as unknown as GameHud,
	/** The merged keyboard/mouse/gamepad/touch input; created in `GameScene.create()`. */
	controls: null as unknown as Controls,
	/**
	 * Optional hook: called wherever a projectile hits something (used for destructible
	 * scenery). `x`/`y` is the map position of the impact in pixels, `damage` the damage of
	 * the projectile in health points.
	 */
	onImpact: null as ((x: number, y: number, damage: number) => void) | null,
	/**
	 * Plays one of the synthesized sound effects by name. A no-op until a scene assigns the
	 * function returned by `createSfx()`.
	 */
	sfx: (_name: 'shoot' | 'hit' | 'pop' | 'hurt' | 'pickup' | 'empty' | 'jump' | 'door' | 'thunder' | 'mg' | 'shotgun' | 'missile' | 'boom' | 'saw' | 'sawhit'): void => {}
};
