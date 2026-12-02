# Time

The entity physics, timers, sprite animations and tile animations of the plugin all run on one clock. This chapter explains how that clock advances, how to use it in your own code, and how pausing and slow motion work.

## The tick

`diorama.tick` is the time of the current frame in seconds. It is the frame time Phaser reports, capped at `Timer.maxStep` (0.05 seconds, so a lag spike or an inactive tab slows the game down instead of making it jump) and multiplied by two time scales: the global `Timer.timeScale` and the `time.timeScale` of the scene. The entity physics use it for every movement, and your own code should too:

```ts
override update(): void {
	// 90 pixels per second, independent of the frame rate
	this.marker.x += 90 * this.diorama.tick;
}
```

The tick is the same for all scenes of the game within a frame. It is 0 before the first `setup()` of the game.

## The shared clock

`Timer.time` is the clock itself: the sum of all ticks since the game started. The plugin advances it once per frame in the PRE_UPDATE event of a scene that uses the plugin, so everything the scene does in that frame sees the new time. If several scenes use the plugin, the first one to update in a frame advances the clock and the others use the same tick. While a scene that uses the plugin is still loading, the clock advances too, so a [loading screen](./hud.md#loading-screen) can animate.

The clock is driven by the scenes, not by the game loop. It stands still while no scene that uses the plugin is updating: pausing or sleeping such a scene (`this.scene.pause()`) freezes its physics, timers and animations. If another scene with the plugin keeps running, the clock keeps running with it, because there is only one clock for the whole game. Several Phaser games on one page also share it; the first game advances it.

`Timer.step()` is what advances the clock. The plugin calls it; do not call it yourself while the plugin runs.

## Timers

A `Timer` stores points in time on the shared clock, so it needs no update call. `delta()` is negative while the timer still runs towards its target and 0 or positive once the target time has passed:

```ts
const cooldown = new Timer(0.5);

// every frame:
if (cooldown.delta() >= 0) {
	fire();
	cooldown.reset(); // run the same 0.5 seconds again
}
```

- `set(seconds)` restarts the timer with a new target; `reset()` restarts it with the same target.
- `tick()` returns the time since its last call and restarts the timer, which is handy for measuring intervals.
- `pause()` freezes `delta()`; `unpause()` continues, and the paused time does not count.
- `new Timer()` without a target counts up from 0, so `delta()` is the time since it was created.

Because timers follow the shared clock, they stop with a paused scene and follow the time scales, unlike `setTimeout` or `Date.now()`.

## Animations

An `Animation` computes which frame of its sequence is current from the time on its own timer. Entities create their animations with `addAnim()` or `addAnimFromPhaser()` and advance the `currentAnim` in `update()`; tile animations are advanced by the world. An animation's `frame` is the index within the sequence, `tile` the frame number on the sheet and `loopCount` the number of completed passes.

An animation keeps running on its own timer whether it is the current one or not. When you switch to an animation that should start from its first frame, in particular a play-once animation such as a death or an attack, rewind it:

```ts
class Fighter extends Entity {
	override init(x: number, y: number, settings?: EntitySettings): void {
		super.init(x, y, settings);
		this.addAnim('idle', 0.5, [0, 1]);
		this.addAnim('attack', 0.08, [2, 3, 4, 5], true);
	}

	attack(): void {
		// Without rewind() a play-once animation that was added long ago shows its last frame at once
		this.currentAnim = this.anims.attack.rewind();
	}

	override update(): void {
		const anim = this.currentAnim;
		// A play-once animation has finished when it completed one pass
		if (anim === this.anims.attack && anim.loopCount > 0) {
			this.currentAnim = this.anims.idle;
		}
		super.update();
	}
}
```

`gotoFrame(index)` jumps to a frame of the sequence, and `gotoRandomFrame()` starts at a random one, so that several copies of the same animation do not play in sync.

## Pausing

There are three ways to stop time, with different effects:

| Method | World update | Clock (timers, animations) | Drawing |
| --- | --- | --- | --- |
| `this.scene.pause()` | stops | stops (unless another scene with the plugin runs) | the last frame stays visible |
| `diorama.paused = true` | stops | keeps running | continues |
| `Timer.timeScale = 0` | runs with a tick of 0 | stops | continues |

`diorama.paused` suits menus that should keep animations in the HUD alive. `diorama.autoUpdate = false` hands the world update to you: call `diorama.world.update()` yourself when you want it to run. Note that every call uses the current `tick`, so calling it twice in one frame runs the world at double speed.

## Slow motion and fast forward

Set `Timer.timeScale` (global) or the scene's `this.time.timeScale` to change the speed of the plugin's clock: 0.5 is half speed, 2 is double speed. Both scale `diorama.tick`, the entity physics, timers and animations.

```ts
// Bullet time for two seconds; Phaser's own timer is not slowed down by Timer.timeScale
Timer.timeScale = 0.3;
this.time.delayedCall(2000, () => { Timer.timeScale = 1; });
```

Phaser's own systems have their own time scales: Phaser timers follow `this.time.timeScale` like the plugin does, but tweens use `this.tweens.timeScale`, which the plugin does not read. When you animate the camera or entities with tweens, as [Wisp Crypt](../../../crawler.html) and [Wisp Tale](../../../jrpg.html) do for grid movement, set both if a slow motion should affect them alike. Both stop when the scene is paused.
