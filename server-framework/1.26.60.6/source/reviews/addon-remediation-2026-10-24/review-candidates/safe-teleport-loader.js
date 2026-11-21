import { world, system } from '@minecraft/server';
import { BorderEvents } from './events.js';
import { MESSAGES, SOUNDS } from './constants.js';
import { findSafeBorderDestination, isSafeLandingSpot, resolveRiding } from './server-policy.js';

export const MAX_QUEUE_SIZE = 20;
export const requestQueue = [];
export const activePlayerIds = new Set();
export const failureCooldowns = new Map();
let isProcessing = false;
let areaCounter = 0;

const getWorld = () => (typeof globalThis !== 'undefined' && globalThis.world) || world;
const getSystem = () => (typeof globalThis !== 'undefined' && globalThis.system) || system;
const getResolveRiding = () => (typeof globalThis !== 'undefined' && globalThis.__mockResolveRiding) || resolveRiding;
const getFindSafeDest = () => (typeof globalThis !== 'undefined' && globalThis.__mockFindSafeBorderDestination) || findSafeBorderDestination;
const getIsSafeLanding = () => (typeof globalThis !== 'undefined' && globalThis.__mockIsSafeLandingSpot) || isSafeLandingSpot;

export function getQueueStatus() {
    return {
        queueLength: requestQueue.length,
        activeCount: activePlayerIds.size,
        totalCount: requestQueue.length + activePlayerIds.size,
        isProcessing
    };
}

export function resetQueueForTest() {
    requestQueue.length = 0;
    activePlayerIds.clear();
    failureCooldowns.clear();
    isProcessing = false;
    areaCounter = 0;
}

export function enqueueReturnRequest(request) {
    if (!request || !request.playerId) return false;
    if (request.player && request.player.isValid === false) {
        activePlayerIds.delete(request.playerId);
        failureCooldowns.delete(request.playerId);
        return false;
    }

    const existingIndex = requestQueue.findIndex(r => r.playerId === request.playerId);
    if (existingIndex !== -1) {
        requestQueue[existingIndex] = request;
        return true;
    }

    if (activePlayerIds.has(request.playerId)) {
        return true;
    }

    if (requestQueue.length + activePlayerIds.size >= MAX_QUEUE_SIZE) {
        console.warn(`[WorldBorder] Safe return queue full (${MAX_QUEUE_SIZE}). Request dropped to prevent unbounded queue.`);
        return false;
    }

    if (failureCooldowns.size > 100) {
        const now = getSystem()?.currentTick ?? 0;
        for (const [id, tick] of failureCooldowns.entries()) {
            if (tick <= now) failureCooldowns.delete(id);
        }
        if (failureCooldowns.size > 100) failureCooldowns.clear();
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
            if (!req || !req.playerId) continue;

            const player = req.player;
            if (!player || !player.isValid) {
                activePlayerIds.delete(req.playerId);
                failureCooldowns.delete(req.playerId);
                continue;
            }

            activePlayerIds.add(req.playerId);
            let success = false;
            try {
                success = await processSinglePlayerSafeReturn(manager, req);
            } catch (err) {
                console.warn('[WorldBorder] Error processing return for player:', req.playerId, err);
            } finally {
                activePlayerIds.delete(req.playerId);
            }

            if (!success) {
                const now = getSystem()?.currentTick ?? 0;
                failureCooldowns.set(req.playerId, now + 20);
            }
        }
    } finally {
        isProcessing = false;
    }
}

export async function processSinglePlayerSafeReturn(manager, req) {
    const { player, initialDimId, region, attempts } = req;
    if (!player || !player.isValid) {
        if (req.playerId) failureCooldowns.delete(req.playerId);
        return false;
    }
    if (player.dimension?.id !== initialDimId) return false;

    const dimKey = region?.dimension || player.dimension?.id?.replace('minecraft:', '');
    const initialMainRegion = manager.getMainRegion ? manager.getMainRegion(dimKey) : region;
    const borderConfig = initialMainRegion?.settings || initialMainRegion || req.borderConfig;

    const outside = manager.distanceOutside(player.location, borderConfig);
    if (outside <= 0) return true;

    const initialGeom = manager.geometry(borderConfig);
    const candidates = [];

    const clamped = getClampedInbound(player.location, initialGeom, 3);
    if (clamped) candidates.push(clamped);

    const persistedMap = manager.lastValidInBoundsPosition?.get(player.id);
    const persistedPos = persistedMap ? persistedMap[dimKey] : null;
    if (persistedPos && manager.distanceOutside(persistedPos, borderConfig) <= 0) {
        candidates.push(persistedPos);
    }

    candidates.push({ x: Math.floor(initialGeom.centerX) + 0.5, z: Math.floor(initialGeom.centerZ) + 0.5 });

    const tickingMgr = getWorld()?.tickingAreaManager;
    const dimension = player.dimension;

    for (const cand of candidates) {
        if (!player || !player.isValid || player.dimension?.id !== initialDimId) return false;

        const cx = Math.floor(cand.x / 16);
        const cz = Math.floor(cand.z / 16);
        const minY = dimension.heightRange?.min ?? -64;
        const maxY = (dimension.heightRange?.max !== undefined) ? (dimension.heightRange.max - 1) : 319;
        const areaOptions = {
            dimension,
            from: { x: cx * 16, y: minY, z: cz * 16 },
            to: { x: (cx + 2) * 16 - 1, y: maxY, z: (cz + 2) * 16 - 1 }
        };

        if (tickingMgr && typeof tickingMgr.hasCapacity === 'function') {
            if (!tickingMgr.hasCapacity(areaOptions)) {
                console.warn('[WorldBorder] TickingAreaManager has insufficient capacity for border chunk loading.');
                continue;
            }
        }

        const areaId = `wb_safe_${Date.now()}_${++areaCounter}_${Math.random().toString(36).slice(2, 7)}`;
        let loaded = false;

        try {
            if (tickingMgr && typeof tickingMgr.createTickingArea === 'function') {
                await tickingMgr.createTickingArea(areaId, areaOptions);
                loaded = true;
            }

            if (!player || !player.isValid) return false;
            if (player.dimension?.id !== initialDimId) return false;

            const liveRegion = manager.getMainRegion ? manager.getMainRegion(dimKey) : null;
            const liveConfig = liveRegion?.settings || liveRegion || borderConfig;
            const liveGeom = manager.geometry ? manager.geometry(liveConfig) : null;

            if (liveGeom && initialGeom) {
                const configChanged = liveGeom.centerX !== initialGeom.centerX ||
                                      liveGeom.centerZ !== initialGeom.centerZ ||
                                      liveGeom.size !== initialGeom.size;
                if (configChanged) {
                    console.warn('[WorldBorder] Border reconfigured during chunk load; cancelling stale teleport and requeuing live geometry.');
                    if (manager.distanceOutside(player.location, liveConfig) > 0) {
                        enqueueReturnRequest({
                            playerId: player.id,
                            player,
                            initialDimId: player.dimension.id,
                            currentLocation: player.location,
                            borderConfig: liveConfig,
                            region: liveRegion || region,
                            attempts
                        });
                    }
                    return false;
                }
            }

            if (manager.distanceOutside(player.location, liveConfig) <= 0) return true;

            const safeDest = findSafeLandingAround(dimension, cand.x, cand.z, liveConfig, manager);
            if (safeDest) {
                const dismounted = getResolveRiding()(player);
                if (!dismounted) {
                    console.warn(`[WorldBorder] Player ${player.id} still mounted; deferring teleport.`);
                    return false;
                }

                player.teleport(safeDest, { dimension });
                player.onScreenDisplay?.setActionBar?.(MESSAGES.AT_BORDER(manager.borderNames(liveRegion || region)));
                player.playSound?.(SOUNDS.BORDER_HIT, { volume: 0.5, pitch: 0.8 });
                manager.recentPortalReturns?.set(player.id, getSystem()?.currentTick ?? 0);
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
            if (tickingMgr && typeof tickingMgr.removeTickingArea === 'function') {
                const areaExists = (typeof tickingMgr.hasTickingArea === 'function')
                    ? tickingMgr.hasTickingArea(areaId)
                    : loaded;
                if (areaExists || loaded) {
                    try {
                        tickingMgr.removeTickingArea(areaId);
                    } catch (cleanupErr) {
                        console.warn('[WorldBorder] Error cleaning up ticking area:', cleanupErr);
                    }
                }
            }
        }
    }

    console.warn(`[WorldBorder] No safe solid landing spot found in loaded chunks for player ${player.id}. Interaction remains blocked.`);
    return false;
}

export function getClampedInbound(loc, geometry, margin = 3) {
    if (!loc || !geometry) return null;
    const halfExtent = geometry.size - margin;
    if (halfExtent <= 0) return { x: geometry.centerX, z: geometry.centerZ };
    const dx = loc.x - geometry.centerX;
    const dz = loc.z - geometry.centerZ;
    const clampedX = geometry.centerX + Math.max(-halfExtent, Math.min(halfExtent, dx));
    const clampedZ = geometry.centerZ + Math.max(-halfExtent, Math.min(halfExtent, dz));
    return { x: clampedX, z: clampedZ };
}

export function findSafeLandingAround(dimension, targetX, targetZ, borderConfig, manager) {
    if (!dimension) return null;
    const x = Math.floor(targetX) + 0.5;
    const z = Math.floor(targetZ) + 0.5;
    const minHeight = dimension.heightRange?.min ?? -64;
    const maxHeight = (dimension.heightRange?.max !== undefined) ? (dimension.heightRange.max - 1) : 319;

    const isNether = dimension.id?.includes('nether');
    const startY = isNether ? 110 : maxHeight - 1;
    const checkLanding = getIsSafeLanding();

    for (let y = startY; y > minHeight + 1; y--) {
        const spot = { x, y, z };
        if (manager.distanceOutside(spot, borderConfig) <= 0) {
            if (checkLanding(dimension, x, y, z)) {
                return spot;
            }
        }
    }
    return null;
}

export function safeReturnPlayerToBorder(manager, player, currentLocation, borderConfig, region, attempts = 5) {
    if (!player || !player.isValid) {
        if (player?.id) {
            activePlayerIds.delete(player.id);
            failureCooldowns.delete(player.id);
        }
        return;
    }

    const currentTick = getSystem()?.currentTick ?? 0;
    const cooldown = failureCooldowns.get(player.id);
    if (cooldown) {
        if (currentTick < cooldown) return;
        failureCooldowns.delete(player.id);
    }

    const dimKey = region?.dimension || player.dimension?.id?.replace('minecraft:', '');
    const mainRegion = manager.getMainRegion ? manager.getMainRegion(dimKey) : region;
    const activeConfig = mainRegion?.settings || mainRegion || borderConfig;

    const loc = currentLocation || player.location;
    if (manager.distanceOutside(loc, activeConfig) <= 0) return;

    const geometry = manager.geometry(activeConfig);
    const persistedMap = manager.lastValidInBoundsPosition?.get(player.id);
    const persistedPos = persistedMap ? persistedMap[dimKey] : null;

    let spawnFallback = null;
    const isOverworld = dimKey === 'overworld' || player.dimension?.id === 'minecraft:overworld';
    if (isOverworld) {
        try {
            const spawnLoc = getWorld()?.getDefaultSpawnLocation?.();
            if (spawnLoc) {
                spawnFallback = { x: spawnLoc.x, y: spawnLoc.y, z: spawnLoc.z };
            }
        } catch {}
    }

    const destination = getFindSafeDest()(player, geometry, persistedPos, spawnFallback);
    if (destination) {
        const dismounted = getResolveRiding()(player);
        if (!dismounted) {
            failureCooldowns.set(player.id, currentTick + 20);
            return;
        }

        try {
            player.teleport(destination);
            player.onScreenDisplay?.setActionBar?.(MESSAGES.AT_BORDER(manager.borderNames(mainRegion || region)));
            player.playSound?.(SOUNDS.BORDER_HIT, { volume: 0.5, pitch: 0.8 });
            manager.recentPortalReturns?.set(player.id, currentTick);
            manager.events?.emit(BorderEvents.PLAYER_TELEPORTED, {
                player,
                from: loc,
                to: destination
            });
            return;
        } catch (error) {
            console.warn('[WorldBorder] Failed immediate teleport back:', error);
            failureCooldowns.set(player.id, currentTick + 20);
            return;
        }
    }

    const enqueued = enqueueReturnRequest({
        playerId: player.id,
        player,
        initialDimId: player.dimension?.id,
        currentLocation: loc,
        borderConfig: activeConfig,
        region: mainRegion || region,
        attempts
    });

    if (enqueued && !isProcessing) {
        getSystem()?.run?.(() => {
            processSafeReturnQueue(manager).catch(err => {
                console.warn('[WorldBorder] Unhandled queue processing error:', err);
            });
        });
    }
}
