/**
 * Authoritative Server World Border Policy & Hardening Module
 *
 * Implements strict survival world-border policy:
 * - Overworld: half-extent 64 chunks (1024 blocks), width 2048 blocks.
 * - Nether: half-extent 32 chunks (512 blocks), width 1024 blocks, independent (followOverworld=false).
 *   Note: 8:1 Nether coordinate mapping does NOT force Nether border to 128 blocks; 512 is preserved.
 * - End: no arbitrary new limit (preserves configured / default settings).
 * - Center coordinates: preserved across config loads (not silently reset to 0); admin setup supported.
 * - Ordinary player bypass: disallowed via tags, UI, or settings in survival mode.
 * - Safe return: loaded terrain validation, persisted valid in-bounds position fallback,
 *   validated spawn fallback, and fail-safe retry (never teleports into blocks/lava/void).
 * - Interaction prevention: strict before-event cancellation for block breaking, block interaction,
 *   block placement, entity interaction, entity attacks, and item usage outside the border.
 * - Riding resolution: dismounts player before corrective teleport to prevent vehicle desync.
 * - Portal loop prevention: prevents infinite oscillation between Nether and Overworld portals.
 *
 * Engine Latency Semantics:
 * In the Minecraft Bedrock Script API (@minecraft/server), player movement, dimension change,
 * and spawn provide ONLY after-events (world.afterEvents.playerDimensionChange, playerSpawn)
 * or polling (system.runInterval); there are NO pre-event cancellation hooks (e.g. beforePlayerMove).
 * Consequently, there is an unavoidable after-event engine latency between the engine completing
 * the transition/movement and the script detecting the out-of-bounds position to issue a corrective
 * teleport. However, because ALL block and entity interactions offer beforeEvents with event.cancel=true,
 * this policy cancels every interaction attempt outside the border, completely eliminating any
 * gameplay or economy exploit window during that latency.
 *
 * @module server-policy
 */

import { PlayerPermissionLevel, GameMode } from '@minecraft/server';
import { CHUNK_SIZE } from './constants.js';

export const POLICY_LOCKED_MESSAGE =
    'Overworld and Nether border limits, action, and protection are fixed by server policy. Centers, warnings, and wall appearance remain configurable.';

export function isPolicyLockedRegion(region) {
    return Boolean(region?.isMain && ['overworld', 'nether'].includes(region.dimension));
}

export const SERVER_BORDER_POLICY = {
    overworld: {
        sizeChunks: 64, // 1024 blocks half-extent (2048 total width)
        enabled: true,
        action: 'teleport',
        preventInteraction: true,
    },
    nether: {
        sizeChunks: 32, // 512 blocks half-extent (1024 total width)
        followOverworld: false, // Independent Nether border; 8:1 portal mapping does not force 128
        enabled: true,
        action: 'teleport',
        preventInteraction: true,
    },
};

/**
 * Apply authoritative server policy onto the manager configuration.
 * Preserves configured center coordinates (centerX, centerZ) without silently resetting them.
 * Does not impose arbitrary limits on the End.
 *
 * @param {Record<string, any>} config - Configuration object with dimension keys
 * @returns {Record<string, any>} Updated config
 */
export function applyServerBorderPolicy(config) {
    if (!config) return config;

    // Overworld: 64 chunks half-extent, enabled, teleport, prevent interaction
    if (config.overworld) {
        const savedX = config.overworld.centerX;
        const savedZ = config.overworld.centerZ;
        config.overworld.enabled = SERVER_BORDER_POLICY.overworld.enabled;
        config.overworld.sizeChunks = SERVER_BORDER_POLICY.overworld.sizeChunks;
        config.overworld.action = SERVER_BORDER_POLICY.overworld.action;
        config.overworld.preventInteraction = SERVER_BORDER_POLICY.overworld.preventInteraction;
        config.overworld.centerX = typeof savedX === 'number' && Number.isFinite(savedX) ? savedX : 0;
        config.overworld.centerZ = typeof savedZ === 'number' && Number.isFinite(savedZ) ? savedZ : 0;
        delete config.overworld.resize;
    }

    // Nether: 32 chunks half-extent, independent, enabled, teleport, prevent interaction
    if (config.nether) {
        const savedX = config.nether.centerX;
        const savedZ = config.nether.centerZ;
        config.nether.enabled = SERVER_BORDER_POLICY.nether.enabled;
        config.nether.sizeChunks = SERVER_BORDER_POLICY.nether.sizeChunks;
        config.nether.followOverworld = SERVER_BORDER_POLICY.nether.followOverworld;
        config.nether.action = SERVER_BORDER_POLICY.nether.action;
        config.nether.preventInteraction = SERVER_BORDER_POLICY.nether.preventInteraction;
        config.nether.centerX = typeof savedX === 'number' && Number.isFinite(savedX) ? savedX : 0;
        config.nether.centerZ = typeof savedZ === 'number' && Number.isFinite(savedZ) ? savedZ : 0;
        delete config.nether.resize;
    }

    // End: retains configured/default settings; no arbitrary new limit
    return config;
}

/**
 * Determine whether a player is permitted to bypass the world border.
 * Authoritative survival policy: ordinary players CANNOT bypass via tags, UI, or settings.
 * Only verified operators or creative/spectator players explicitly on the whitelist are permitted.
 *
 * @param {import('@minecraft/server').Player} player
 * @param {Set<string>} whitelistLookup
 * @returns {boolean}
 */
export function isPlayerBypassPermitted(player, whitelistLookup) {
    if (!player || !player.isValid) return false;

    // Check operator privileges or non-survival creative/spectator mode
    const permLevel = player.playerPermissionLevel;
    const isOp = permLevel === PlayerPermissionLevel?.Operator ||
                 permLevel === 2 ||
                 player.isOp?.() === true;

    let gameMode = null;
    try {
        gameMode = player.getGameMode?.();
    } catch {}

    const isPrivileged = isOp ||
        gameMode === GameMode?.creative ||
        gameMode === GameMode?.spectator ||
        gameMode === 'creative' ||
        gameMode === 'spectator';

    // Ordinary survival players cannot bypass under any circumstances
    if (!isPrivileged) return false;

    // Privileged operators/creative players must also be explicitly whitelisted
    const name = String(player.name ?? '').toLowerCase();
    return whitelistLookup ? whitelistLookup.has(name) : false;
}

/**
 * Check if a block represents a dangerous hazard that players must not be landed in or on.
 *
 * @param {import('@minecraft/server').Block|null|undefined} block
 * @returns {boolean} True if hazardous
 */
export function isHazardousBlock(block) {
    if (!block) return false;
    const typeId = block.typeId || '';

    // Lava and liquid hazards
    if (block.isLiquid && typeId !== 'minecraft:water' && typeId !== 'minecraft:flowing_water') {
        return true;
    }

    // Fire, magma, and portals (portals cause infinite teleport loops)
    if (typeId.includes('fire') ||
        typeId === 'minecraft:magma' || typeId === 'minecraft:magma_block' || typeId.includes('cactus') || typeId.includes('powder_snow') || typeId.includes('campfire') || typeId.includes('berry') || typeId.includes('berries') || typeId.includes('wither_rose') ||
        typeId.includes('portal') ||
        typeId.includes('gateway') ||
        typeId === 'minecraft:lava' ||
        typeId === 'minecraft:flowing_lava') {
        return true;
    }

    return false;
}

/**
 * Check if a block can be safely stood in (feet or head space).
 *
 * @param {import('@minecraft/server').Block|null|undefined} block
 * @returns {boolean}
 */
export function isPassableSpace(block) {
    if (!block) return false;
    if (isHazardousBlock(block)) return false;
    if (block.isAir) return true;
    if (block.isLiquid) {
        return block.typeId === 'minecraft:water' || block.typeId === 'minecraft:flowing_water';
    }
    try {
        return typeof block.canBeDestroyedByLiquidSpread === 'function' &&
            block.canBeDestroyedByLiquidSpread('Water');
    } catch {
        return false;
    }
}

/**
 * Check if a block is solid, non-hazardous ground that can support a standing player.
 *
 * @param {import('@minecraft/server').Block|null|undefined} block
 * @returns {boolean}
 */
export function isSolidSafeGround(block) {
    if (!block) return false;
    if (block.isAir || block.isLiquid || block.isSolid !== true) return false;
    if (isHazardousBlock(block)) return false;
    if (isPassableSpace(block)) return false;
    return true;
}

/**
 * Validate that a coordinate represents a loaded, safe landing spot:
 * - Chunk is loaded (blocks are readable)
 * - Ground underneath is solid and non-hazardous
 * - Feet and head blocks are passable and non-hazardous
 * - In Nether, strictly within 1 <= y <= 126 (never on bedrock roof or in void)
 *
 * @param {import('@minecraft/server').Dimension} dimension
 * @param {number} x
 * @param {number} y - Feet height
 * @param {number} z
 * @returns {boolean}
 */
export function isSafeLandingSpot(dimension, x, y, z) {
    if (!dimension) return false;
    const bx = Math.floor(x);
    const by = Math.floor(y);
    const bz = Math.floor(z);

    const { min = -64, max = 320 } = dimension.heightRange || {};
    if (by <= min || by >= max - 1) return false;

    // Nether ceiling/floor guard
    const isNether = (dimension.id || '').includes('nether');
    if (isNether && (by < 2 || by > 125)) {
        return false;
    }

    try {
        const ground = dimension.getBlock({ x: bx, y: by - 1, z: bz });
        const feet = dimension.getBlock({ x: bx, y: by, z: bz });
        const head = dimension.getBlock({ x: bx, y: by + 1, z: bz });

        if (!ground || !feet || !head) return false;
        if (!isSolidSafeGround(ground)) return false;
        if (!isPassableSpace(feet)) return false;
        if (!isPassableSpace(head)) return false;

        return true;
    } catch {
        // Chunk is unloaded or out of reach
        return false;
    }
}

/**
 * Search up and down a column for a safe landing spot.
 *
 * @param {import('@minecraft/server').Dimension} dimension
 * @param {number} x
 * @param {number} z
 * @param {number} startY
 * @param {number} searchRange
 * @returns {number|null} Safe feet Y, or null if unavailable
 */
export function findSafeLandingInColumn(dimension, x, z, startY, searchRange = 48) {
    const isNether = (dimension?.id || '').includes('nether');
    const minY = isNether ? 2 : (dimension?.heightRange?.min ?? -64) + 1;
    const maxY = isNether ? 125 : (dimension?.heightRange?.max ?? 320) - 2;

    const base = Math.min(maxY, Math.max(minY, Math.floor(startY)));

    for (let offset = 0; offset <= searchRange; offset++) {
        const candidates = offset === 0 ? [base] : [base + offset, base - offset];
        for (const candidateY of candidates) {
            if (candidateY < minY || candidateY > maxY) continue;
            if (isSafeLandingSpot(dimension, x, candidateY, z)) {
                return candidateY;
            }
        }
    }
    return null;
}

/**
 * Resolve riding entities before teleporting a player.
 * Dismounts the player to avoid teleport failure, vehicle desync, or leaving player mounted outside.
 *
 * @param {import('@minecraft/server').Player} player
 */
export function resolveRiding(player) {
    if (!player || !player.isValid) return false;
    try {
        const riding = player.getComponent('minecraft:riding');
        if (!riding?.entityRidingOn) return true;
        const mount = riding.entityRidingOn;
        const rideable = mount.getComponent('minecraft:rideable');
        if (rideable) rideable.ejectRider(player);
        else player.runCommand('ride @s stop_riding');
        return !player.getComponent('minecraft:riding')?.entityRidingOn;
    } catch { return false; }
}

/**
 * Robust multi-stage destination finder for safely returning a player inside the border:
 * 1. Clamped position: clamped just inside boundary (inset by >=2 blocks to clear portal frames)
 *    and searches for validated terrain.
 * 2. Radial search: if edge is unloaded or unsafe, steps radially towards center.
 * 3. Persisted in-bounds fallback: if available and validated in this dimension.
 * 4. Validated spawn fallback: dimension spawn or player spawn fallback if inside and safe.
 * 5. Returns null if all terrain is currently unavailable (triggers fail-safe retry without blind teleport).
 *
 * @param {import('@minecraft/server').Player} player
 * @param {{centerX: number, centerZ: number, size: number}} geometry
 * @param {object|null} persistedValidPos
 * @param {object|null} spawnFallback
 * @returns {{x: number, y: number, z: number}|null}
 */
export function findSafeBorderDestination(player, geometry, persistedValidPos, spawnFallback) {
    if (!player || !player.isValid || !player.dimension) return null;

    const { centerX, centerZ, size } = geometry;
    const loc = player.location;
    const dimension = player.dimension;

    // Step 1 & 2: Clamped position with safe radial search towards center
    const inset = Math.max(2, Math.min(size / 4, 3));
    const limit = Math.max(1, size - inset);
    const clamp = (val, center) => Math.min(center + limit, Math.max(center - limit, val));

    const clampedX = clamp(loc.x, centerX);
    const clampedZ = clamp(loc.z, centerZ);

    // Vector towards center for radial stepping if edge is obstructed
    const dx = centerX - clampedX;
    const dz = centerZ - clampedZ;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const stepX = dist > 0 ? (dx / dist) * 2 : 0;
    const stepZ = dist > 0 ? (dz / dist) * 2 : 0;

    // Check clamped column and up to 3 radial steps inward
    for (let i = 0; i < 4; i++) {
        const testX = Math.floor(clampedX + stepX * i) + 0.5;
        const testZ = Math.floor(clampedZ + stepZ * i) + 0.5;
        const safeY = findSafeLandingInColumn(dimension, testX, testZ, loc.y, 48);
        if (safeY !== null) {
            return { x: testX, y: safeY, z: testZ };
        }
    }

    // Step 3: Persisted valid in-bounds position in this dimension
    if (persistedValidPos && Number.isFinite(persistedValidPos.x) && Number.isFinite(persistedValidPos.z) && Math.max(Math.abs(persistedValidPos.x - centerX), Math.abs(persistedValidPos.z - centerZ)) < size - 1) {
        const px = Math.floor(persistedValidPos.x) + 0.5;
        const pz = Math.floor(persistedValidPos.z) + 0.5;
        const py = persistedValidPos.y;
        if (isSafeLandingSpot(dimension, px, py, pz)) {
            return { x: px, y: py, z: pz };
        }
        const safeY = findSafeLandingInColumn(dimension, px, pz, py, 24);
        if (safeY !== null) {
            return { x: px, y: safeY, z: pz };
        }
    }

    // Step 4: Validated spawn fallback
    if (spawnFallback && typeof spawnFallback.x === 'number') {
        const sx = Math.floor(spawnFallback.x) + 0.5;
        const sz = Math.floor(spawnFallback.z) + 0.5;
        const sy = spawnFallback.y;
        // Verify spawn is inside border
        const outsideX = Math.abs(sx - centerX);
        const outsideZ = Math.abs(sz - centerZ);
        if (Math.max(outsideX, outsideZ) < size) {
            if (isSafeLandingSpot(dimension, sx, sy, sz)) {
                return { x: sx, y: sy, z: sz };
            }
            const safeY = findSafeLandingInColumn(dimension, sx, sz, sy, 32);
            if (safeY !== null) {
                return { x: sx, y: safeY, z: sz };
            }
        }
    }

    // All candidates currently unavailable or unloaded; caller must schedule retry
    return null;
}
