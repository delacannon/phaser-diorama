/**
 * The events an Entity emits, by constant name, in the style of Phaser's `Events`
 * namespaces. Listen with `entity.on(EntityEvents.KILL, ...)` or the plain string.
 *
 * Listeners stay registered when a pooled entity is killed and reused (see
 * `enableEntityPool()`): add them once in `init()`, or remove them yourself.
 *
 * @since 1.1.0
 */
export const EntityEvents = {
	/**
	 * After the entity was added to the world by `world.spawnEntity()`. Only listeners
	 * that exist at that time hear it: those added in `init()`, or, for a pooled entity,
	 * those that survived its last life. Args: `(entity)`.
	 */
	SPAWN: 'spawn',
	/** When the entity is marked for removal (`kill()`, `world.removeEntity()`). Args: `(entity)`. */
	KILL: 'kill',
	/**
	 * In `receiveDamage()`, after `health` was reduced and before the entity is killed
	 * for having none left. Args: `(amount, from)`.
	 */
	DAMAGE: 'damage',
	/**
	 * Every update while the entity overlaps an entity whose `type` matches its
	 * `checkAgainst`, right after `check()`. Args: `(other)`.
	 */
	CHECK: 'check',
	/**
	 * After the entity was separated from another entity it collided with (see
	 * `collides`), right after `collideWith()`. Args: `(other, axis)`.
	 */
	COLLIDE: 'collide',
	/**
	 * When `Entity.update()` puts an entity that was in the air on the floor. Not
	 * emitted on the entity's first update. Args: `(impactVelZ)`, the (negative) `vel.z`
	 * it hit the floor with.
	 */
	LAND: 'land',
	/**
	 * When an animation that does not loop reaches its last frame, during
	 * `Entity.update()`. Args: `(name, animation)`; `name` is its key in `anims`.
	 */
	ANIMATION_COMPLETE: 'animationcomplete'
} as const;

/**
 * The events a World emits, by constant name. They mirror the entity events, with the
 * entities involved as the first arguments, so one listener can watch all entities.
 *
 * ```ts
 * world.on(WorldEvents.KILL, (ent: Entity) => { if (ent instanceof Enemy) score++; });
 * ```
 *
 * @since 1.1.0
 */
export const WorldEvents = {
	/** After an entity was spawned. Args: `(entity)`. */
	SPAWN: 'spawn',
	/** When an entity is marked for removal. Args: `(entity)`. */
	KILL: 'kill',
	/** When `a.check(b)` was called. Args: `(a, b)`. */
	CHECK: 'check',
	/** Once per separated pair, after both `collideWith()` calls. Args: `(a, b, axis)`. */
	COLLIDE: 'collide'
} as const;
