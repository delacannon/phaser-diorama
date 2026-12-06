import { describe, expect, it, vi } from 'vitest';
import { AnimationSheet } from '../src/animations/AnimationSheet.js';
import { enableEntityPool, Entity } from '../src/entities/Entity.js';
import { EntityEvents, WorldEvents } from '../src/entities/events.js';
import type { World } from '../src/world/World.js';
import { createWorld } from './helpers.js';

const ROOM = [
	'#######',
	'#.....#',
	'#.....#',
	'#.....#',
	'#######'
];

class Box extends Entity {
	override size = { x: 16, y: 16 };
}

class Hunter extends Box {
	override type = Entity.TYPE.A;
	override checkAgainst = Entity.TYPE.B;
}

class Prey extends Box {
	override type = Entity.TYPE.B;
}

class Pusher extends Box {
	override collides = Entity.COLLIDES.ACTIVE;
}

class Sprite extends Box {
	override animSheet = new AnimationSheet('sheet', 16);

	override init(x: number, y: number, settings?: Record<string, unknown>): void {
		super.init(x, y, settings);
		this.addAnim('idle', 0.1, [0, 1]);
		this.addAnim('pop', 0.1, [2, 3], true);
	}
}

/** A stand-in for Phaser's TweenManager that records what it is given. */
function fakeTweens(world: World): { add: ReturnType<typeof vi.fn>; killTweensOf: ReturnType<typeof vi.fn> } {
	const tweens = { add: vi.fn((config: object) => ({ config })), killTweensOf: vi.fn() };
	Object.assign(world.system, { scene: { tweens } });
	return tweens;
}

describe('Entity events', () => {
	it('is an event emitter like Phaser objects', () => {
		const { world } = createWorld(ROOM);
		const e = world.spawnEntity(Box, 100, 100);
		const fn = vi.fn();
		e.once('custom', fn);
		e.emit('custom', 1, 2);
		e.emit('custom', 3, 4);
		expect(fn).toHaveBeenCalledTimes(1);
		expect(fn).toHaveBeenCalledWith(1, 2);
	});

	it('emits spawn and kill on the entity and the world', () => {
		const { world, step } = createWorld(ROOM);
		const spawned = vi.fn(), killedW = vi.fn(), killedE = vi.fn();
		world.on(WorldEvents.SPAWN, spawned);
		world.on(WorldEvents.KILL, killedW);
		const e = world.spawnEntity(Box, 100, 100);
		e.on(EntityEvents.KILL, killedE);
		expect(spawned).toHaveBeenCalledWith(e);

		e.kill();
		e.kill(); // Already marked: no second event
		step();
		expect(killedE).toHaveBeenCalledTimes(1);
		expect(killedE).toHaveBeenCalledWith(e);
		expect(killedW).toHaveBeenCalledWith(e);
	});

	it('keeps listeners of pooled entities and emits spawn again on reuse', () => {
		class Shot extends Box {}
		enableEntityPool(Shot);
		const { world, step } = createWorld(ROOM);
		const a = world.spawnEntity(Shot, 100, 100);
		const spawned = vi.fn();
		a.on(EntityEvents.SPAWN, spawned);
		a.kill();
		step();
		const b = world.spawnEntity(Shot, 200, 150);
		expect(b).toBe(a);
		expect(spawned).toHaveBeenCalledWith(b);
	});

	it('emits damage before the entity dies', () => {
		const { world } = createWorld(ROOM);
		const victim = world.spawnEntity(Box, 100, 100);
		const from = world.spawnEntity(Box, 200, 100);
		const seen: [number, Entity | undefined, boolean][] = [];
		victim.on(EntityEvents.DAMAGE, (amount: number, by?: Entity) => seen.push([amount, by, victim._killed]));
		victim.receiveDamage(4, from);
		victim.receiveDamage(6, from);
		expect(seen).toEqual([[4, from, false], [6, from, false]]);
		expect(victim._killed).toBe(true);
	});

	it('emits check for overlapping pairs', () => {
		const { world, step } = createWorld(ROOM);
		const hunter = world.spawnEntity(Hunter, 100, 100);
		const prey = world.spawnEntity(Prey, 108, 100);
		const onEntity = vi.fn(), onWorld = vi.fn();
		hunter.on(EntityEvents.CHECK, onEntity);
		world.on(WorldEvents.CHECK, onWorld);
		step();
		expect(onEntity).toHaveBeenCalledWith(prey);
		expect(onWorld).toHaveBeenCalledWith(hunter, prey);
		// Prey does not check against hunters
		expect(onWorld).toHaveBeenCalledTimes(1);
	});

	it('emits collide when two entities are pushed apart', () => {
		const { world, step } = createWorld(ROOM);
		const a = world.spawnEntity(Pusher, 100, 100).setVelocity(200, 0);
		const b = world.spawnEntity(Pusher, 140, 100).setVelocity(-200, 0);
		const onA = vi.fn(), onB = vi.fn(), onWorld = vi.fn();
		a.on(EntityEvents.COLLIDE, onA);
		b.on(EntityEvents.COLLIDE, onB);
		world.on(WorldEvents.COLLIDE, onWorld);
		for (let i = 0; i < 30 && !onWorld.mock.calls.length; i++) { step(); }
		expect(onA).toHaveBeenCalledWith(b, 'x');
		expect(onB).toHaveBeenCalledWith(a, 'x');
		expect(onWorld).toHaveBeenCalledTimes(1);
	});

	it('emits land once when an entity hits the floor, not when it appears', () => {
		const { world, step } = createWorld(ROOM);
		world.gravity = 4;
		const grounded = world.spawnEntity(Box, 200, 100);
		const faller = world.spawnEntity(Box, 100, 100).setPosition(100, 100, 30);
		const groundedLand = vi.fn(), land = vi.fn();
		grounded.on(EntityEvents.LAND, groundedLand);
		faller.on(EntityEvents.LAND, land);
		for (let i = 0; i < 120; i++) { step(); }
		expect(groundedLand).not.toHaveBeenCalled();
		expect(land).toHaveBeenCalledTimes(1);
		expect(land.mock.calls[0][0]).toBeLessThan(0);
	});

	it('emits animationcomplete once for an animation that does not loop', () => {
		const { world, step } = createWorld(ROOM);
		const e = world.spawnEntity(Sprite, 100, 100);
		const done = vi.fn();
		e.on(EntityEvents.ANIMATION_COMPLETE, done);
		e.play('idle');
		for (let i = 0; i < 20; i++) { step(); }
		expect(done).not.toHaveBeenCalled();

		e.play('pop');
		for (let i = 0; i < 20; i++) { step(); }
		expect(done).toHaveBeenCalledTimes(1);
		expect(done).toHaveBeenCalledWith('pop', e.anims.pop);

		// Playing it again completes again
		e.play('pop');
		for (let i = 0; i < 20; i++) { step(); }
		expect(done).toHaveBeenCalledTimes(2);
	});
});

describe('Entity.play', () => {
	it('switches and restarts animations, or keeps them with ignoreIfPlaying', () => {
		const { world, step } = createWorld(ROOM);
		const e = world.spawnEntity(Sprite, 100, 100);
		expect(e.play('pop')).toBe(e);
		expect(e.currentAnim).toBe(e.anims.pop);
		for (let i = 0; i < 7; i++) { step(); }
		expect(e.currentAnim!.frame).toBe(1);

		e.play('pop', true);
		expect(e.currentAnim!.frame).toBe(1);
		e.play('pop');
		expect(e.currentAnim!.frame).toBe(0);
		expect(e.tile!.tile).toBe(2);
	});

	it('takes animations it does not have from Phaser', () => {
		const { world } = createWorld(ROOM);
		const e = world.spawnEntity(Sprite, 100, 100);
		const spy = vi.spyOn(e, 'addAnimFromPhaser').mockImplementation(function (this: Entity, name: string) {
			return this.addAnim(name, 0.1, [1]);
		});
		e.play('walk');
		expect(spy).toHaveBeenCalledWith('walk');
		expect(e.currentAnim).toBe(e.anims.walk);
	});
});

describe('Entity setters', () => {
	it('are chainable and default y to x like Arcade bodies', () => {
		const { world } = createWorld(ROOM);
		const e = world.spawnEntity(Box, 100, 100);
		e.vel.z = 2;
		e.accel.z = 3;
		e.maxVel.z = 9;
		const r = e
			.setVelocity(50)
			.setAcceleration(10)
			.setMaxVelocity(80)
			.setDrag(30)
			.setBounce(0.5)
			.setGravityFactor(0)
			.setFlipX(true);
		expect(r).toBe(e);
		expect(e.vel).toEqual({ x: 50, y: 50, z: 2 });
		expect(e.accel).toEqual({ x: 10, y: 10, z: 3 });
		expect(e.maxVel).toEqual({ x: 80, y: 80, z: 9 });
		expect(e.friction).toEqual({ x: 30, y: 30 });
		expect(e.bounciness).toBe(0.5);
		expect(e.gravityFactor).toBe(0);
		expect(e.flipX).toBe(true);

		e.setVelocity(1, 2, 3).setVelocityX(4).setVelocityZ(5);
		expect(e.vel).toEqual({ x: 4, y: 2, z: 5 });
		e.setAcceleration(1, 2, 3).setAccelerationY(7).setAccelerationZ(8);
		expect(e.accel).toEqual({ x: 1, y: 7, z: 8 });
		e.setFriction(1, 2);
		expect(e.friction).toEqual({ x: 1, y: 2 });
	});

	it('drive the physics', () => {
		const { world, step } = createWorld(ROOM);
		const e = world.spawnEntity(Box, 100, 100).setVelocityX(120).setMaxVelocity(60);
		step();
		expect(e.vel.x).toBe(60);
		expect(e.pos.x).toBeGreaterThan(100);
	});

	it('setPosition moves the sprite right away', () => {
		const { world } = createWorld(ROOM);
		const e = world.spawnEntity(Sprite, 100, 100);
		e.setPosition(200, 150, 12);
		expect(e.pos).toEqual({ x: 200, y: 150, z: 12 });
		expect(e.tile!.quad.position[0]).toBe(208);
		expect(e.tile!.quad.position[2]).toBe(158);
		e.setPosition(210, 150);
		expect(e.pos.z).toBe(12);
	});

	it('setAlpha changes the sprite and ignores entities without one', () => {
		const { world } = createWorld(ROOM);
		const e = world.spawnEntity(Sprite, 100, 100);
		const setAlpha = vi.spyOn(e.tile!.quad, 'setAlpha');
		expect(e.setAlpha(0.3)).toBe(e);
		expect(setAlpha).toHaveBeenCalledWith(0.3);
		expect(world.spawnEntity(Box, 100, 100).setAlpha(0.3)).toBeInstanceOf(Box);
	});
});

describe('Entity.tween', () => {
	it('tweens pos with the scene TweenManager and syncs the sprite', () => {
		const { world } = createWorld(ROOM);
		const tweens = fakeTweens(world);
		const e = world.spawnEntity(Sprite, 100, 100);
		const userUpdate = vi.fn();
		const scope = {};
		e.tween({ z: 40, duration: 500, onUpdate: userUpdate, callbackScope: scope });

		const config = tweens.add.mock.calls[0][0];
		expect(config.targets).toBe(e.pos);
		expect(config).toMatchObject({ z: 40, duration: 500 });

		e.pos.x = 140;
		config.onUpdate('tween', e.pos, 'x', 140, 100);
		expect(e.tile!.quad.position[0]).toBe(148);
		expect(userUpdate).toHaveBeenCalledWith('tween', e.pos, 'x', 140, 100);
		expect(userUpdate.mock.contexts[0]).toBe(scope);
	});

	it('stops its tweens when the entity is killed', () => {
		const { world } = createWorld(ROOM);
		const tweens = fakeTweens(world);
		const plain = world.spawnEntity(Box, 100, 100);
		plain.kill();
		expect(tweens.killTweensOf).not.toHaveBeenCalled();

		const e = world.spawnEntity(Box, 100, 100);
		e.tween({ x: 200, duration: 100 });
		e.kill();
		expect(tweens.killTweensOf).toHaveBeenCalledWith(e.pos);
	});
});
