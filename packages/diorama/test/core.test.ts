import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Animation } from '../src/animations/Animation.js';
import { VERSION } from '../src/const.js';
import { mat4Create, mat4Multiply, mat4RotateY, mat4Translate } from '../src/math/Mat4.js';
import { limit, mapRange, toDeg, toRad } from '../src/math/Utils.js';
import { Timer } from '../src/time/Timer.js';
import { DioramaImage } from '../src/renderer/DioramaImage.js';
import { CollisionMap } from '../src/world/CollisionMap.js';
import { DIAGONAL } from '../src/world/const.js';
import { Tile } from '../src/world/Tile.js';

describe('package', () => {
	it('VERSION matches package.json', () => {
		const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
		expect(VERSION).toBe(pkg.version);
	});
});

describe('math', () => {
	it('converts and clamps', () => {
		expect(toDeg(toRad(90))).toBeCloseTo(90);
		expect(limit(5, 0, 3)).toBe(3);
		expect(limit(-1, 0, 3)).toBe(0);
		expect(mapRange(5, 0, 10, 100, 200)).toBe(150);
	});

	it('multiplies matrices (out may alias)', () => {
		const a = mat4Translate(mat4Create(), 1, 2, 3);
		const b = mat4RotateY(mat4Create(), Math.PI / 2);
		const expected = Array.from(mat4Multiply(mat4Create(), a, b));
		mat4Multiply(a, a, b);
		expect(Array.from(a)).toEqual(expected);
		expect(a[12]).toBeCloseTo(1);
		expect(a[14]).toBeCloseTo(3);
	});
});

describe('Timer + Animation', () => {
	it('caps the step and scales time', () => {
		const t0 = Timer.time;
		expect(Timer.step(1)).toBe(Timer.maxStep);
		Timer.timeScale = 0.5;
		expect(Timer.step(0.02)).toBeCloseTo(0.01);
		Timer.timeScale = 1;
		expect(Timer.time - t0).toBeCloseTo(Timer.maxStep + 0.01);
	});

	it('counts down and pauses', () => {
		const timer = new Timer(0.1);
		expect(timer.delta()).toBeCloseTo(-0.1);
		Timer.step(0.05);
		timer.pause();
		Timer.step(0.05);
		expect(timer.delta()).toBeCloseTo(-0.05);
		timer.unpause();
		Timer.step(0.05); Timer.step(0.05);
		expect(timer.delta()).toBeGreaterThan(0);
	});

	it('advances frames, loops and stops', () => {
		const loop = new Animation(null, 0.04, [3, 4, 5]);
		const once = new Animation(null, 0.04, [3, 4, 5], true);
		Timer.step(0.05);
		loop.update(); once.update();
		expect(loop.tile).toBe(4);
		for (let i = 0; i < 3; i++) { Timer.step(0.04); }
		loop.update(); once.update();
		expect(loop.tile).toBe(4);
		expect(loop.loopCount).toBe(1);
		expect(once.tile).toBe(5);
	});
});

describe('CollisionMap', () => {
	const map = new CollisionMap(16, [
		[1, 1, 1, 1, 1],
		[1, 0, 0, 0, 1],
		[1, 0, 0, 0, 1],
		[1, 1, 1, 1, 1]
	]);

	it('moves freely in open space', () => {
		const res = map.trace(20, 20, 5, 3, 8, 8);
		expect(res.collision.x || res.collision.y).toBe(false);
		expect(res.pos).toEqual({ x: 25, y: 23 });
	});

	it('stops at walls, also for fast movement', () => {
		const res = map.trace(20, 20, 500, 0, 8, 8);
		expect(res.collision.x).toBe(true);
		expect(res.pos.x).toBe(4 * 16 - 8);
		const up = map.trace(20, 20, 0, -100, 8, 8);
		expect(up.collision.y).toBe(true);
		expect(up.pos.y).toBe(16);
	});

	it('staticNoCollision never collides', () => {
		const res = CollisionMap.staticNoCollision.trace(0, 0, 1000, -1000, 8, 8);
		expect(res.pos).toEqual({ x: 1000, y: -1000 });
	});
});

describe('CollisionMap diagonal walls', () => {
	// A room whose south east corner is cut off by a diagonal wall
	const map = new CollisionMap(16, [
		[1, 1, 1, 1, 1],
		[1, 0, 0, 0, 1],
		[1, 0, 0, 0, 1],
		[1, 0, 0, DIAGONAL.SE, 1],
		[1, 1, 1, 1, 1]
	]);

	it('lets a box into the open half and reports the tile', () => {
		expect(map.diagonalAt(3, 3)).toEqual({ sx: 1, sy: 1 });
		expect(map.diagonalAt(1, 1)).toBeNull();
		const res = map.trace(40, 40, 6, 0, 4, 4);
		expect(res.collision.slope).toBe(false);
		expect(res.pos).toEqual({ x: 46, y: 40 });
	});

	it('pushes a box out of the solid half and lets it slide', () => {
		// Moving east along the bottom of the room, into the diagonal
		let x = 34, y = 60;
		let hits = 0;
		for (let i = 0; i < 20; i++) {
			const res = map.trace(x, y, 2, 0, 4, 4);
			if (res.collision.slope) {
				hits++;
				expect(res.collision.slope.nx).toBeCloseTo(-Math.SQRT1_2);
				expect(res.collision.slope.ny).toBeCloseTo(-Math.SQRT1_2);
			}
			x = res.pos.x; y = res.pos.y;
			// The far corner of the box never gets past the wall (x + y = 112 in pixels)
			expect(x + 4 + y + 4).toBeLessThanOrEqual(112.01);
		}
		expect(hits).toBeGreaterThan(5);
		// It slid north east along the wall
		expect(y).toBeLessThan(56);
		expect(x).toBeGreaterThan(48);
	});
});

describe('CollisionMap diagonal runs', () => {
	const S = DIAGONAL.SE;
	// A wall running from the top right to the bottom left, with solid blocks behind it
	const map = new CollisionMap(16, [
		[1, 1, 1, 1, 1, 1],
		[1, 0, 0, 0, S, 1],
		[1, 0, 0, S, 1, 1],
		[1, 0, S, 1, 1, 1],
		[1, S, 1, 1, 1, 1],
		[1, 1, 1, 1, 1, 1]
	]);

	it('slides past the joints between diagonal tiles, in both directions', () => {
		for (const [vx, vy, sx0, sy0] of [[0, 3, 70, 18], [3, 0, 18, 60], [0, 1.3, 72, 17], [1.7, 0, 17, 62]]) {
			let x = sx0, y = sy0, moved = 0;
			for (let i = 0; i < 80; i++) {
				const res = map.trace(x, y, vx, vy, 4, 4);
				moved += Math.abs(res.pos.x - x) + Math.abs(res.pos.y - y);
				x = res.pos.x; y = res.pos.y;
				// Never behind the wall line x + y = 96 (box corner at x + 4, y + 4)
				expect(x + y + 8).toBeLessThanOrEqual(96.01);
			}
			// Pushing south ends in the bottom left corner, pushing east in the top right one
			if (vy) { expect(y).toBeGreaterThan(55); }
			else { expect(x).toBeGreaterThan(55); }
			expect(moved).toBeGreaterThan(60);
		}
	});

	it('does not let a fast box or a line of sight through the thin end of a wall', () => {
		// From the open side through the tip of tile (4, 1) towards the blocks behind
		const res = map.trace(40, 20, 60, 0, 1, 1);
		expect(res.pos.x + res.pos.y + 2).toBeLessThanOrEqual(96.01);
		expect(!!res.collision.x || !!res.collision.slope).toBe(true);
	});
});

describe('Tile with atlas frames', () => {
	it('takes size, UVs and trim offsets from the frame', () => {
		const tile = new Tile(new DioramaImage('atlas', null, 256, 128), 0, 64, 64, 0.5);
		tile.setFrames([
			{ x: 0, y: 0, width: 64, height: 64, realHeight: 64, offsetX: 0, offsetY: 0 },
			// 32x32 pixels cut from the top left corner of a 64x96 frame
			{ x: 64, y: 0, width: 32, height: 32, realHeight: 96, offsetX: -16, offsetY: -32 }
		]);
		expect([tile.quad.width, tile.quad.height]).toEqual([32, 32]);
		tile.setTile(1);
		expect([tile.quad.width, tile.quad.height]).toEqual([16, 16]);
		expect([tile.offsetX, tile.offsetY, tile.frameHeight]).toEqual([-8, 16, 96]);
		tile.setFrames(null);
		expect(tile.frameHeight).toBe(64);
	});
});
