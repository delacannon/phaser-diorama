import type * as Phaser from 'phaser';
import { TILESIZE } from '../level';
import { Actor, Billboard, Roof } from './actors';
import type { MapId } from './data';
import type { JrpgScene } from './JrpgScene';
import { GATE_HEIGHT, type GameMap, type Thing, buildMap, isBlocked } from './maps';
import { isPresent, topic } from './story';

/** The tile offsets of the four facings: 0 down (south), 1 left, 2 up, 3 right. */
export const DIRS = [[0, 1], [-1, 0], [0, -1], [1, 0]];
/** Dynamic lights of the props that glow, by kind. */
const GLOW: Record<string, { r: number; g: number; b: number; radius: number; z: number }> = {
	lantern: { r: 1, g: 0.72, b: 0.36, radius: 200, z: 70 }, mushroom: { r: 0.25, g: 1, b: 0.8, radius: 180, z: 30 },
	crystal: { r: 0.45, g: 0.8, b: 1, radius: 170, z: 40 }
};
/** The shingle colors of the houses, in the order they appear on the map. */
const ROOF_TINTS = [{ r: 1, g: 1, b: 1 }, { r: 0.6, g: 0.78, b: 1 }, { r: 0.78, g: 1, b: 0.7 }];

/** A person on the map: the thing it was spawned from, its sprite and its speech marker. */
interface Person { thing: Thing; sprite: Billboard; marker: Phaser.GameObjects.Text }

/**
 * @classdesc
 * The loaded map of "Wisp Tale" and everything that stands on it: it spawns the props,
 * roofs, people and the hero after `diorama.loadLevel()`, answers the questions of the
 * grid logic (who is there? can I walk there? where is room for a battle?) and changes
 * the world when the story asks for it.
 *
 * Plugin features shown:
 *  - switching levels: `diorama.loadLevel()` drops all entities and lights of the old
 *    map, the new ones are spawned with `world.spawnEntity()`
 *  - `entity.light`: lanterns, mushrooms and crystals carry point lights (the plugin
 *    uses the six that are closest to the camera)
 *  - `world.getFloorHeight()` as the source of truth for where the hero can walk
 *  - `world.setFloorHeight()` from a tween: the gates sink into the ground
 *  - `world.ambient`, `sky.color` and fog set the mood: dusk, night in the wilds, day
 *  - `diorama.worldToScreen()`: speech markers (Phaser Text) over people
 */
export class Stage {
	/** The map that is loaded. */
	map!: GameMap;
	/** The hero on the map. */
	hero!: Actor;
	/** The people on the map by id. */
	readonly people = new Map<string, Person>();
	/** The props, gates and exits on the map by tile, as `x,y`. */
	readonly things = new Map<string, { thing: Thing; sprite?: Billboard }>();

	/**
	 * @param s - The scene.
	 */
	constructor(private readonly s: JrpgScene) {}

	/**
	 * Loads a map and spawns everything on it: props with their lights, roofs, people
	 * and the hero.
	 *
	 * @param id - Which map.
	 * @param x - Tile column of the hero. Default: where one arrives from the other map.
	 * @param y - Tile row of the hero.
	 * @param facing - Direction the hero looks in.
	 */
	load(id: MapId, x?: number, y?: number, facing?: number): void {
		const s = this.s, world = s.diorama.world, state = s.state;
		const map = this.map = buildMap(id, state.flags);
		const center = (t: number): number => (t + 0.5) * TILESIZE;
		for (const person of this.people.values()) { person.marker.destroy(); }
		this.people.clear();
		this.things.clear();
		state.map = id;
		// Replaces the level; the entities and point lights of the old one are dropped
		s.diorama.loadLevel(map.level);

		let houses = 0;
		for (const thing of map.things) {
			const px = center(thing.x), py = center(thing.y);
			if (thing.kind === 'house') {
				// The walls are tiles of the level; the roof is an entity over their center
				world.spawnEntity(Roof, (thing.x + thing.w! / 2) * TILESIZE, (thing.y + thing.d! / 2) * TILESIZE, {
					w: thing.w, d: thing.d, tint: ROOF_TINTS[houses++ % 3]
				});
			}
			else if (thing.kind === 'npc') {
				if (!isPresent(thing.id, state)) { continue; }
				const sprite = thing.id === 'hush'
					? world.spawnEntity(Billboard, px, py, { art: 'jrpg-mon-hush', scale: 1.9, lift: 6 })
					: world.spawnEntity(Actor, px, py, { who: thing.id });
				const marker = s.add.text(0, 0, '!', {
					fontFamily: 'Georgia', fontSize: '20px', fontStyle: 'bold', color: '#1a1408', backgroundColor: '#ffd35a', padding: { x: 7, y: 1 }
				}).setOrigin(0.5, 1).setDepth(50);
				this.people.set(thing.id, { thing, sprite, marker });
				if (thing.id === 'kid') { this.pace(sprite as Actor, thing.x - 2, thing.x + 2); }
			}
			else if (thing.kind === 'exit' || thing.kind === 'gate') {
				this.things.set(`${thing.x},${thing.y}`, { thing });
			}
			else {
				// Trees, lanterns, chests ...: one billboard each, some with a point light
				const lit = !!state.flags.lit;
				const art = thing.kind === 'chest' && state.chests.includes(thing.id) ? 'chest-open'
					: thing.kind === 'pedestal' && state.flags[thing.id === '1' ? 'shard1' : 'shard2'] ? 'pedestal-empty'
						: thing.kind === 'fountain' ? 'jet' : thing.kind;
				// The fountain only gets its jet and its light in the ending
				const light = thing.kind === 'fountain' ? (lit ? { r: 0.3, g: 0.55, b: 0.7, radius: 320, z: 50 } : null) : GLOW[thing.kind] ?? null;
				const sprite = world.spawnEntity(Billboard, px, py, { art: `jrpg-prop-${art}`, light, hidden: thing.kind === 'fountain' && !lit });
				this.things.set(`${thing.x},${thing.y}`, { thing, sprite });
			}
		}

		this.hero = world.spawnEntity(Actor, center(x ?? map.entry.x), center(y ?? map.entry.y), { who: 'nira', facing: facing ?? map.entry.facing });
		// In the dark wilds the lamplighter carries her own light
		if (id === 'wilds') { this.hero.light = { r: 0.45, g: 0.36, b: 0.22, radius: 240, z: 30 }; }
		this.refreshMood();
	}

	/**
	 * Sets ambient light, sky tint and fog for the map and the story: dusk hangs over
	 * everything until the boss is beaten.
	 */
	refreshMood(): void {
		const s = this.s, world = s.diorama.world, day = !!s.state.flags.boss, wild = this.map.id === 'wilds';
		const set = (ambient: number[], sky: number[], fog: number, near: number, far: number, max: number): void => {
			// `world.ambient` scales all light of the world, `sky.color` tints the panorama
			world.ambient = { r: ambient[0], g: ambient[1], b: ambient[2] };
			Object.assign(world.sky!.color, { r: sky[0], g: sky[1], b: sky[2] });
			// The renderer is shared by all scenes of the game: always set the fog
			s.diorama.renderer.setFog(fog, near, far, max);
		};
		if (wild) { set(day ? [0.85, 0.9, 1] : [0.6, 0.64, 0.86], day ? [0.5, 0.6, 0.8] : [0.2, 0.2, 0.42], day ? 0x26364e : 0x0b1024, 440, 1050, 0.92); }
		else { set(day ? [1, 0.98, 0.9] : [0.6, 0.58, 0.84], day ? [1, 1, 1] : [0.5, 0.42, 0.7], day ? 0xbcd6ee : 0x3c3660, 600, 1800, 0.6); }
	}

	/**
	 * Lets a person walk back and forth along a row, one tweened tile step at a time.
	 *
	 * @param actor - Who paces.
	 * @param from - Leftmost tile column.
	 * @param to - Rightmost tile column.
	 */
	private pace(actor: Actor, from: number, to: number): void {
		const s = this.s;
		let dir = 1;
		const step = (): void => {
			if (this.people.get('kid')?.sprite !== actor) { return; } // Another map was loaded since
			const next = actor.gx + dir;
			// Wait while somebody talks or the hero is in the way
			if (s.mode !== 'explore' || (this.hero.gx === next && this.hero.gy === actor.gy)) {
				s.time.delayedCall(500, step);
				return;
			}
			if (next < from || next > to) { dir = -dir; }
			actor.gx += dir;
			actor.pose(dir > 0 ? 3 : 1, true);
			s.tweens.add({
				targets: actor, tx: actor.gx, duration: 420,
				onComplete: () => { actor.pose(actor.facing, false); s.time.delayedCall(700, step); }
			});
		};
		s.time.delayedCall(900, step);
	}

	/**
	 * Returns the person that stands on a tile.
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 *
	 * @returns The person, or undefined if nobody is there.
	 */
	personAt(x: number, y: number): Person | undefined {
		for (const person of this.people.values()) {
			// Actors know their tile; the boss is a plain billboard on the tile of its thing
			const actor = person.sprite as Partial<Pick<Actor, 'gx' | 'gy'>>;
			if ((actor.gx ?? person.thing.x) === x && (actor.gy ?? person.thing.y) === y) { return person; }
		}
		return undefined;
	}

	/**
	 * Returns the prop on a tile, e.g. to change its animation.
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 *
	 * @returns The billboard, or undefined if the tile has none.
	 */
	propAt(x: number, y: number): Billboard | undefined {
		return this.things.get(`${x},${y}`)?.sprite;
	}

	/**
	 * Removes a person from the map, e.g. when it joins the party.
	 *
	 * @param id - The person.
	 */
	removeNpc(id: string): void {
		const person = this.people.get(id);
		person?.sprite.kill();
		person?.marker.destroy();
		this.people.delete(id);
	}

	/**
	 * The floor height at the center of a tile.
	 *
	 * @param x - Tile column.
	 * @param y - Tile row.
	 *
	 * @returns The height in world units above the base floor.
	 */
	floorAt(x: number, y: number): number {
		return this.s.diorama.world.getFloorHeight((x + 0.5) * TILESIZE, (y + 0.5) * TILESIZE);
	}

	/**
	 * Tells whether the hero can step from a tile to its neighbour. The map characters
	 * block water, walls and props; people block; ramp tiles can only be entered and
	 * left along their slope; and everywhere else the floor heights of the plugin's
	 * height map decide: a step may rise or drop by at most 8 units, which stops the
	 * hero at the edge of the terrace and at gates that are still up.
	 *
	 * @param x - Tile column to start from.
	 * @param y - Tile row to start from.
	 * @param dir - Facing to move in, an index into `DIRS`.
	 *
	 * @returns True if the step is possible.
	 */
	canWalk(x: number, y: number, dir: number): boolean {
		const nx = x + DIRS[dir][0], ny = y + DIRS[dir][1];
		const from = this.map.cells[y][x], to = this.map.cells[ny]?.[nx];
		if (!to || isBlocked(to) || this.personAt(nx, ny)) { return false; }
		if (from === '^' || to === '^') { return DIRS[dir][0] === 0; }
		return Math.abs(this.floorAt(nx, ny) - this.floorAt(x, y)) <= 8;
	}

	/**
	 * Finds the battlefield: the flat, empty patch of 7 x 4 tiles whose center is
	 * closest to the hero. The fighters stand in its upper three rows; the row below
	 * them is kept free so that nothing hides them from the low battle camera.
	 *
	 * @returns The center of the field as a map position in pixels; the position of the
	 * hero if the map has no such patch.
	 */
	findSpot(): { x: number; y: number } {
		const { hero, map } = this;
		let best = { x: hero.cx, y: hero.cy }, bestDist = Infinity;
		for (let y = 1; y < map.cells.length - 2; y++) {
			for (let x = 3; x < map.cells[0].length - 3; x++) {
				const dist = Math.hypot(x - hero.gx, y - hero.gy);
				if (dist >= bestDist) { continue; }
				const level = this.floorAt(x, y);
				let free = true;
				for (let ty = y - 1; ty <= y + 2 && free; ty++) {
					for (let tx = x - 3; tx <= x + 3 && free; tx++) {
						free = !isBlocked(map.cells[ty][tx]) && this.floorAt(tx, ty) === level;
					}
				}
				if (free) {
					bestDist = dist;
					best = { x: (x + 0.5) * TILESIZE, y: (y + 0.5) * TILESIZE };
				}
			}
		}
		return best;
	}

	/**
	 * Clears the stage for a battle, or sets it again afterwards: hides all people and
	 * the props that stand between the battlefield and the camera south of it.
	 *
	 * @param spot - Center of the battlefield, as a map position in pixels.
	 * @param hidden - True to hide, false to show everything again.
	 */
	setBattle(spot: { x: number; y: number }, hidden: boolean): void {
		const row = Math.floor(spot.y / TILESIZE);
		this.hero.hidden = hidden;
		for (const person of this.people.values()) { person.sprite.hidden = hidden; }
		for (const { thing, sprite } of this.things.values()) {
			if (sprite && thing.kind !== 'fountain' && thing.y > row + 1) { sprite.hidden = hidden; }
		}
	}

	/**
	 * Opens a gate of the story: its raised floor tile sinks into the ground.
	 *
	 * @param ch - The map character of the gate: `G` in the village, `R` in the wilds.
	 *
	 * @returns A promise that resolves when the gate is down.
	 */
	async openGate(ch: string): Promise<void> {
		const s = this.s, world = s.diorama.world;
		const gate = this.map.things.find(t => t.kind === 'gate' && t.id === ch);
		if (!gate) { return; }
		const level = { h: GATE_HEIGHT };
		s.sfx('door');
		await s.tween({
			targets: level, h: 0, duration: 900, ease: 'Sine.easeInOut',
			// Runtime level editing: only the meshes around the tile are rebuilt, so this is
			// fine to call every frame
			onUpdate: () => world.setFloorHeight(gate.x, gate.y, Math.round(level.h))
		});
		world.setFloorHeight(gate.x, gate.y, 0);
		s.sfx('boom');
	}

	/**
	 * Places a "!" over everybody who has something new to say. `worldToScreen()` gives
	 * the view position of the point above the head. Called by the scene every frame.
	 */
	updateMarkers(): void {
		const s = this.s;
		for (const [id, person] of this.people) {
			const top = person.sprite.top(6);
			const p = s.mode === 'explore' && id !== 'hush' && s.state.heard[id] !== topic(id, s.state)
				? s.diorama.worldToScreen(top.x, top.y, top.z) : null;
			person.marker.setVisible(!!p);
			if (p) { person.marker.setPosition(p.x, p.y + Math.sin(s.time.now / 200) * 3); }
		}
	}
}
