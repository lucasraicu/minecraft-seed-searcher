import { world, system } from '@minecraft/server';
import { BorderEvents } from './events.js';
import { MESSAGES, SOUNDS } from './messages.js';
import { findSafeBorderDestination, isSafeLandingSpot, resolveRiding } from './server-policy.js';

export const MAX_QUEUE_SIZE = 20;
export const requestQueue = [];
let isProcessing = false;
let areaCounter = 0;

export function getQueueStatus() {
    return {
        queueLength: requestQueue.length,
        isProcessing
    };
}

export function resetQueueForTest() {
    requestQueue.length = 0;
    isProcessing = false;
    areaCounter = 0;
}

export function enqueueReturnRequest(request) {
    const existingIndex = requestQueue.findIndex(r => r.playerId === request.playerId);
    if (existingIndex !== -1) {
        requestQueue[existingIndex] = request;
        return true;
    }
    if (requestQueue.length >= MAX_QUEUE_SIZE) {
        console.warn(`[WorldBorder] Safe return queue full (${MAX_QUEUE_SIZE}). Request dropped to prevent unbounded queue.`);
        return false;
    }
    requestQueue.push(request);
    return true;
}

export async function processSafeReturnQueue(manager) {
    if (isProcessing) return;
    isProcessing = true;

    try {
        while (requestQueue.length > 0) {
            const req = requestQueue.shift();
            await processSinglePlayerSafeReturn(manager, req);
        }
    } finally {
        isProcessing = false;
    }
}

export async function processSinglePlayerSafeReturn(manager, req) {
    const { player, initialDimId, borderConfig, region, attempts } = req;
    if (!player || !player.isValid) return false;
    if (player.dimension?.id !== initialDimId) return false;

    const outside = manager.distanceOutside(player.location, borderConfig);
    if (outside <= 0) return true;

    const geometry = manager.geometry(borderConfig);
    const candidates = [];

    // 1. Clamped inbound candidate
    const clamped = getClampedInbound(player.location, geometry, 3);
    if (clamped) candidates.push(clamped);

    // 2. Persisted position fallback
    const persistedMap = manager.lastValidInBoundsPosition?.get(player.id);
    const persistedPos = persistedMap ? persistedMap[region.dimension] : null;
    if (persistedPos && manager.distanceOutside(persistedPos, borderConfig) <= 0) {
        candidates.push(persistedPos);
    }

    // 3. Center fallback
    candidates.push({ x: Math.floor(geometry.centerX) + 0.5, z: Math.floor(geometry.centerZ) + 0.5 });

    const tickingMgr = world.tickingAreaManager;
    const dimension = player.dimension;

    for (const cand of candidates) {
        if (!player || !player.isValid || player.dimension?.id !== initialDimId) return false;

        // Bounded area: max 4 chunks (2x2 chunk bounding box)
        const cx = Math.floor(cand.x / 16);
        const cz = Math.floor(cand.z / 16);
        const areaOptions = {
            dimension,
            from: { x: cx * 16, y: dimension.heightRange?.min ?? -64, z: cz * 16 },
            to: { x: (cx + 2) * 16 - 1, y: dimension.heightRange?.max ?? 319, z: (cz + 2) * 16 - 1 }
        };

        if (tickingMgr && typeof tickingMgr.hasCapacity === 'function') {
            if (!tickingMgr.hasCapacity(areaOptions)) {
                console.warn('[WorldBorder] TickingAreaManager has insufficient capacity for border chunk loading.');
                continue;
            }
        }

        const areaId = `wb_safe_${Date.now()}_${++areaCounter}`;
        let loaded = false;

        try {
            if (tickingMgr && typeof tickingMgr.createTickingArea === 'function') {
                await tickingMgr.createTickingArea(areaId, areaOptions);
                loaded = true;
            }

            // Post-await state re-checks
            if (!player || !player.isValid) return false;
            if (player.dimension?.id !== initialDimId) return false;
            if (manager.distanceOutside(player.location, borderConfig) <= 0) return true;

            // Terrain validation before teleport (no blind air/lava/void)
            const safeDest = findSafeLandingAround(dimension, cand.x, cand.z, borderConfig, manager);
            if (safeDest) {
                resolveRiding(player);
                player.teleport(safeDest, { dimension });
                player.onScreenDisplay?.setActionBar?.(MESSAGES.AT_BORDER(manager.borderNames(region)));
                player.playSound?.(SOUNDS.BORDER_HIT, { volume: 0.5, pitch: 0.8 });
                manager.recentPortalReturns?.set(player.id, system.currentTick);
                manager.events?.emit(BorderEvents.PLAYER_TELEPORTED, {
                    player,
                    from: req.currentLocation,
                    to: safeDest
                });
                return true;
            }
        } catch (error) {
            console.warn('[WorldBorder] Error during chunk load/safe teleport:', error);
        } finally {
            if (loaded && tickingMgr && typeof tickingMgr.removeTickingArea === 'function') {
                try {
                    tickingMgr.removeTickingArea(areaId);
                } catch (cleanupErr) {
                    console.warn('[WorldBorder] Error cleaning up ticking area:', cleanupErr);
                }
            }
        }
    }

    console.warn(`[WorldBorder] No safe solid landing spot found in loaded chunks for player ${player.id}. Interaction remains blocked.`);
    if (attempts > 1) {
        manager.scheduleTeleportRetry(player, borderConfig, region, attempts - 1);
    }
    return false;
}

export function getClampedInbound(loc, geometry, margin = 3) {
    if (!loc || !geometry) return null;
    const halfSize = (geometry.size / 2) - margin;
    if (halfSize <= 0) return { x: geometry.centerX, z: geometry.centerZ };
    const dx = loc.x - geometry.centerX;
    const dz = loc.z - geometry.centerZ;
    const clampedX = geometry.centerX + Math.max(-halfSize, Math.min(halfSize, dx));
    const clampedZ = geometry.centerZ + Math.max(-halfSize, Math.min(halfSize, dz));
    return { x: clampedX, z: clampedZ };
}

export function findSafeLandingAround(dimension, targetX, targetZ, borderConfig, manager) {
    const x = Math.floor(targetX) + 0.5;
    const z = Math.floor(targetZ) + 0.5;
    const minHeight = dimension.heightRange?.min ?? -64;
    const maxHeight = dimension.heightRange?.max ?? 319;

    const startY = dimension.id?.includes('nether') ? 110 : maxHeight - 2;
    for (let y = startY; y > minHeight + 1; y--) {
        const spot = { x, y, z };
        if (manager.distanceOutside(spot, borderConfig) <= 0) {
            if (isSafeLandingSpot(dimension, x, y, z)) {
                return spot;
            }
        }
    }
    return null;
}

export function safeReturnPlayerToBorder(manager, player, currentLocation, borderConfig, region, attempts = 5) {
    if (!player || !player.isValid) return;

    resolveRiding(player);

    const geometry = manager.geometry(borderConfig);
    const dimKey = region.dimension;
    const persistedMap = manager.lastValidInBoundsPosition?.get(player.id);
    const persistedPos = persistedMap ? persistedMap[dimKey] : null;

    let spawnFallback = null;
    try {
        const spawnLoc = world.getDefaultSpawnLocation?.();
        if (spawnLoc) {
            spawnFallback = { x: spawnLoc.x, y: spawnLoc.y, z: spawnLoc.z };
        }
    } catch {}

    // Immediate check in already-loaded chunks
    const destination = findSafeBorderDestination(player, geometry, persistedPos, spawnFallback);
    if (destination) {
        try {
            player.teleport(destination);
            player.onScreenDisplay?.setActionBar?.(MESSAGES.AT_BORDER(manager.borderNames(region)));
            player.playSound?.(SOUNDS.BORDER_HIT, { volume: 0.5, pitch: 0.8 });
            manager.recentPortalReturns?.set(player.id, system.currentTick);
            manager.events?.emit(BorderEvents.PLAYER_TELEPORTED, { player, from: currentLocation, to: destination });
            return;
        } catch (error) {
            console.warn('Failed immediate teleport back:', error);
            if (attempts > 1) {
                manager.scheduleTeleportRetry(player, borderConfig, region, attempts - 1);
            }
            return;
        }
    }

    // Terrain unloaded/unsafe: enqueue bounded temporary chunk load
    const enqueued = enqueueReturnRequest({
        playerId: player.id,
        player,
        initialDimId: player.dimension.id,
        currentLocation,
        borderConfig,
        region,
        attempts
    });

    if (enqueued) {
        system.run(() => {
            processSafeReturnQueue(manager).catch(err => {
                console.warn('[WorldBorder] Unhandled queue processing error:', err);
            });
        });
    }
}
