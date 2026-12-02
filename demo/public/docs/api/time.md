# API reference: time

The Timer and the global game clock it runs on

Generated from the sources by `pnpm --filter demo docs:api`. Do not edit.

## Timer

*class* - `src/time/Timer.ts`

```ts
class Timer
```

A countdown and stopwatch timer. All timers share one game clock (`Timer.time`) that is advanced
once per frame by the Diorama plugin, from the update of the scene that uses it (scaled
by `Timer.timeScale` and the scene's `time.timeScale`; it stands still while that scene is paused). A timer
itself only stores points in time on that clock, so it needs no update call.

`delta()` is negative while the timer is still running towards its target
and positive once the target time has passed.

```ts
const cooldown = new Timer(0.5);
// later, every frame:
if (cooldown.delta() >= 0) {
    shoot();
    cooldown.reset();
}
```

### Timer.time

```ts
static time: number
```

The global game clock, in seconds: the sum of all (capped and scaled) ticks since
the game started. It is shared by all timers and animations and advanced by
`Timer.step()`.

**Default:** `0`

### Timer.timeScale

```ts
static timeScale: number
```

Speed of the global clock: 1 is real time, 0.5 is half speed (slow motion) and 0
stops all timers and animations. It also scales the plugin's `tick`.

**Default:** `1`

### Timer.maxStep

```ts
static maxStep: number
```

The largest frame time, in seconds, the clock advances by in one step, before
`timeScale` is applied. Longer frames (a lag spike, an inactive tab) are capped to
this value, so the game slows down instead of taking one huge step.

**Default:** `0.05`

### Timer.step

```ts
static step(deltaSeconds: number, scale?: number): number
```

Advances the global clock. The Diorama plugin calls this once per frame; do
not call it yourself while the plugin is running.

#### Parameters

- `deltaSeconds` - The real time since the last frame, in seconds.
- `scale` - An extra time scale for this step (the scene's `time.timeScale`). Default 1.

**Returns:** The tick in seconds: `deltaSeconds` capped to `maxStep` and scaled by `timeScale`. This is the amount `Timer.time` was advanced by.

### Timer.target

```ts
target: number
```

The duration of the timer, in seconds: `delta()` reaches 0 this long after `base`.

**Default:** `0`

### Timer.base

```ts
base: number
```

The value of `Timer.time`, in seconds, at which the timer was started: set by the
constructor, `set()`, `reset()` and `tick()`, and moved forward by `unpause()`.

**Default:** `0`

### Timer.constructor

```ts
new Timer(seconds?: number)
```

#### Parameters

- `seconds` - The target time in seconds, counted from now. Default 0, which makes `delta()` return the time since the timer was created.

### Timer.set

```ts
set(seconds?: number): void
```

Restarts the timer from now with a new target time and unpauses it.

#### Parameters

- `seconds` - The new target time in seconds, counted from now. Default 0.

### Timer.reset

```ts
reset(): void
```

Restarts the timer from now, keeping its target time, and unpauses it.

### Timer.tick

```ts
tick(): number
```

Returns the time since the last call of `tick()` (or since the timer was started)
and moves `base` to now, which also restarts the countdown read by `delta()`.

**Returns:** The elapsed time in seconds; 0 while the timer is paused.

### Timer.delta

```ts
delta(): number
```

Returns the time relative to the target: negative while the timer is still running
towards its target, 0 or positive once the target time has passed. While the timer
is paused the value does not change.

**Returns:** The time in seconds since the target was reached (negative: the time left).

### Timer.pause

```ts
pause(): void
```

Pauses the timer: `delta()` keeps its current value until `unpause()`, `set()` or
`reset()` is called. Does nothing if the timer is already paused.

### Timer.unpause

```ts
unpause(): void
```

Resumes a paused timer; the time spent paused does not count towards the target.
Does nothing if the timer is not paused.
