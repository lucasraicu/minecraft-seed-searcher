import test from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_QUEUE_SIZE,
    requestQueue,
    activePlayerIds,
    failureCooldowns,
    enqueueReturnRequest,
    resetQueueForTest,
    processSinglePlayerSafeReturn,
    getClampedInbound,
    safeReturnPlayerToBorder
} from '../scripts/safe-teleport-loader.js';

test('enqueueReturnRequest coalesces queued and active player requests', () => {
    resetQueueForTest();
    const req1 = { playerId: 'p1', attempts: 5, currentLocation: { x: 100, y: 70, z: 100 } };
    const req2 = { playerId: 'p1', attempts: 4, currentLocation: { x: 105, y: 70, z: 105 } };

    assert.equal(enqueueReturnRequest(req1), true);
    assert.equal(enqueueReturnRequest(req2), true);
    assert.equal(requestQueue.length, 1);
    assert.equal(requestQueue[0].attempts, 4);
    assert.equal(requestQueue[0].currentLocation.x, 105);

    activePlayerIds.add('active-p2');
    const reqActive = { playerId: 'active-p2', attempts: 3 };
    assert.equal(enqueueReturnRequest(reqActive), true);
    assert.equal(requestQueue.length, 1);
});

test('enqueueReturnRequest enforces max 20 TOTAL capacity limit including active', () => {
    resetQueueForTest();
    activePlayerIds.add('active-p1');

    for (let i = 0; i < MAX_QUEUE_SIZE - 1; i++) {
        const ok = enqueueReturnRequest({ playerId: `p-${i}`, attempts: 5 });
        assert.equal(ok, true);
    }
    assert.equal(requestQueue.length, 19);
    assert.equal(requestQueue.length + activePlayerIds.size, MAX_QUEUE_SIZE);

    const overflow = enqueueReturnRequest({ playerId: 'overflow-player', attempts: 5 });
    assert.equal(overflow, false);
    assert.equal(requestQueue.length, 19);
});

test('getClampedInbound calculates bounded candidate with 1024 => 1021 halfExtent clamp', () => {
    const geometry = { centerX: 0, centerZ: 0, size: 1024 };
    const clampedPositive = getClampedInbound({ x: 1500, z: 0 }, geometry, 3);
    assert.ok(clampedPositive);
    assert.equal(clampedPositive.x, 1021);
    assert.equal(clampedPositive.z, 0);

    const clampedNegative = getClampedInbound({ x: -2000, z: -1050 }, geometry, 3);
    assert.ok(clampedNegative);
    assert.equal(clampedNegative.x, -1021);
    assert.equal(clampedNegative.z, -1021);
});

test('processSinglePlayerSafeReturn ensures chunk loaded before terrain evaluation', async () => {
    resetQueueForTest();
    const eventSequence = [];

    globalThis.world = {
        tickingAreaManager: {
            hasCapacity: () => true,
            createTickingArea: async (id) => {
                eventSequence.push(`loaded:${id.startsWith('wb_safe_')}`);
            },
            hasTickingArea: () => true,
            removeTickingArea: () => {
                eventSequence.push('removed');
            }
        }
    };
    globalThis.system = { currentTick: 100 };
    globalThis.__mockIsSafeLandingSpot = () => {
        eventSequence.push('evaluated-terrain');
        return true;
    };
    globalThis.__mockResolveRiding = () => true;

    let teleported = false;
    const mockPlayer = {
        id: 'p-order',
        isValid: true,
        dimension: { id: 'minecraft:overworld', heightRange: { min: -64, max: 320 } },
        location: { x: 1200, y: 70, z: 0 },
        teleport: () => { teleported = true; }
    };

    const mockManager = {
        geometry: () => ({ centerX: 0, centerZ: 0, size: 1024 }),
        distanceOutside: (loc) => (Math.abs(loc.x) > 1024 ? 176 : 0),
        lastValidInBoundsPosition: new Map(),
        getMainRegion: () => ({ dimension: 'overworld', settings: { enabled: true } }),
        borderNames: () => 'Overworld',
        events: { emit: () => {} },
        recentPortalReturns: new Map()
    };

    const req = {
        playerId: mockPlayer.id,
        player: mockPlayer,
        initialDimId: 'minecraft:overworld',
        borderConfig: { enabled: true },
        region: { dimension: 'overworld' },
        attempts: 1,
        currentLocation: mockPlayer.location
    };

    const result = await processSinglePlayerSafeReturn(mockManager, req);
    assert.equal(result, true);
    assert.equal(teleported, true);
    assert.equal(eventSequence[0], 'loaded:true');
    assert.equal(eventSequence[1], 'evaluated-terrain');
    assert.equal(eventSequence[2], 'removed');
});

test('processSinglePlayerSafeReturn cleans up ticking area on rejection after creation', async () => {
    resetQueueForTest();
    const createdAreas = [];
    const removedAreas = [];
    const activeAreas = new Set();

    globalThis.world = {
        tickingAreaManager: {
            hasCapacity: () => true,
            createTickingArea: async (id) => {
                createdAreas.push(id);
                activeAreas.add(id);
                throw new Error('Async failure after area creation');
            },
            hasTickingArea: (id) => activeAreas.has(id),
            removeTickingArea: (id) => {
                removedAreas.push(id);
                activeAreas.delete(id);
            }
        }
    };
    globalThis.system = { currentTick: 100 };

    const mockPlayer = {
        id: 'p-reject',
        isValid: true,
        dimension: { id: 'minecraft:overworld', heightRange: { min: -64, max: 320 } },
        location: { x: 1200, y: 70, z: 0 },
        teleport: () => assert.fail('Teleport should never be called on failure')
    };

    const mockManager = {
        geometry: () => ({ centerX: 0, centerZ: 0, size: 1024 }),
        distanceOutside: () => 100,
        lastValidInBoundsPosition: new Map(),
        getMainRegion: () => ({ dimension: 'overworld', settings: {} })
    };

    const req = {
        playerId: mockPlayer.id,
        player: mockPlayer,
        initialDimId: 'minecraft:overworld',
        borderConfig: {},
        region: { dimension: 'overworld' },
        attempts: 1,
        currentLocation: mockPlayer.location
    };

    const result = await processSinglePlayerSafeReturn(mockManager, req);
    assert.equal(result, false);
    assert.equal(createdAreas.length, 1);
    assert.deepEqual(createdAreas, removedAreas);
    assert.equal(activeAreas.size, 0);
});

test('processSinglePlayerSafeReturn cancels and requeues on border reconfiguration during await', async () => {
    resetQueueForTest();
    let currentConfig = { centerX: 0, centerZ: 0, size: 1024 };

    globalThis.world = {
        tickingAreaManager: {
            hasCapacity: () => true,
            createTickingArea: async () => {
                currentConfig = { centerX: 100, centerZ: 100, size: 512 };
            },
            hasTickingArea: () => true,
            removeTickingArea: () => {}
        }
    };
    globalThis.system = { currentTick: 100 };

    const mockPlayer = {
        id: 'p-reconfig',
        isValid: true,
        dimension: { id: 'minecraft:overworld', heightRange: { min: -64, max: 320 } },
        location: { x: 1200, y: 70, z: 0 },
        teleport: () => assert.fail('Should not teleport with stale config')
    };

    const mockManager = {
        geometry: (cfg) => (cfg.size === 512 ? { centerX: 100, centerZ: 100, size: 512 } : { centerX: 0, centerZ: 0, size: 1024 }),
        distanceOutside: () => 500,
        lastValidInBoundsPosition: new Map(),
        getMainRegion: () => ({ dimension: 'overworld', settings: currentConfig })
    };

    const req = {
        playerId: mockPlayer.id,
        player: mockPlayer,
        initialDimId: 'minecraft:overworld',
        borderConfig: { centerX: 0, centerZ: 0, size: 1024 },
        region: { dimension: 'overworld' },
        attempts: 2,
        currentLocation: mockPlayer.location
    };

    const result = await processSinglePlayerSafeReturn(mockManager, req);
    assert.equal(result, false);
    assert.equal(requestQueue.length, 1);
    assert.equal(requestQueue[0].borderConfig.size, 512);
});

test('processSinglePlayerSafeReturn cancels on stale dimension change during await', async () => {
    resetQueueForTest();
    globalThis.world = {
        tickingAreaManager: {
            hasCapacity: () => true,
            createTickingArea: async () => {
                mockPlayer.dimension = { id: 'minecraft:the_nether' };
            },
            hasTickingArea: () => true,
            removeTickingArea: () => {}
        }
    };
    globalThis.system = { currentTick: 100 };

    const mockPlayer = {
        id: 'p-dim-change',
        isValid: true,
        dimension: { id: 'minecraft:overworld', heightRange: { min: -64, max: 320 } },
        location: { x: 1200, y: 70, z: 0 },
        teleport: () => assert.fail('Should not teleport stale dimension')
    };

    const mockManager = {
        geometry: () => ({ centerX: 0, centerZ: 0, size: 1024 }),
        distanceOutside: () => 100,
        lastValidInBoundsPosition: new Map(),
        getMainRegion: () => ({ dimension: 'overworld' })
    };

    const req = {
        playerId: mockPlayer.id,
        player: mockPlayer,
        initialDimId: 'minecraft:overworld',
        borderConfig: {},
        region: { dimension: 'overworld' },
        attempts: 1,
        currentLocation: mockPlayer.location
    };

    const result = await processSinglePlayerSafeReturn(mockManager, req);
    assert.equal(result, false);
});

test('safeReturnPlayerToBorder defers teleport when resolveRiding returns false', () => {
    resetQueueForTest();
    globalThis.system = { currentTick: 200 };
    globalThis.__mockResolveRiding = () => false;
    globalThis.__mockFindSafeBorderDestination = () => ({ x: 100, y: 70, z: 100 });

    let teleportCalled = false;
    const mockPlayer = {
        id: 'p-mounted',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 1200, y: 70, z: 0 },
        teleport: () => { teleportCalled = true; }
    };

    const mockManager = {
        geometry: () => ({ centerX: 0, centerZ: 0, size: 1024 }),
        distanceOutside: () => 176,
        lastValidInBoundsPosition: new Map(),
        getMainRegion: () => ({ dimension: 'overworld' }),
        borderNames: () => 'Overworld'
    };

    safeReturnPlayerToBorder(mockManager, mockPlayer, mockPlayer.location, {}, { dimension: 'overworld' });
    assert.equal(teleportCalled, false);
    assert.equal(failureCooldowns.get('p-mounted'), 220);
});

test('safeReturnPlayerToBorder never provides Overworld spawn fallback in Nether', () => {
    resetQueueForTest();
    globalThis.system = { currentTick: 300 };
    globalThis.world = { 
        getDefaultSpawnLocation: () => ({ x: 10, y: 64, z: 10 })
    };

    let capturedFallback = 'unset';
    globalThis.__mockFindSafeBorderDestination = (player, geom, persisted, spawnFallback) => {
        capturedFallback = spawnFallback;
        return null;
    };

    const mockNetherPlayer = {
        id: 'p-nether',
        isValid: true,
        dimension: { id: 'minecraft:the_nether' },
        location: { x: 600, y: 70, z: 0 }
    };

    const mockManager = {
        geometry: () => ({ centerX: 0, centerZ: 0, size: 512 }),
        distanceOutside: () => 88,
        lastValidInBoundsPosition: new Map(),
        getMainRegion: () => ({ dimension: 'nether' })
    };

    safeReturnPlayerToBorder(mockManager, mockNetherPlayer, mockNetherPlayer.location, {}, { dimension: 'nether' });
    assert.equal(capturedFallback, null);

    const mockOWPlayer = {
        id: 'p-ow',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 1200, y: 70, z: 0 }
    };
    safeReturnPlayerToBorder(mockManager, mockOWPlayer, mockOWPlayer.location, {}, { dimension: 'overworld' });
    assert.deepEqual(capturedFallback, { x: 10, y: 64, z: 10 });
});

test('safeReturnPlayerToBorder respects 20-tick cooldown and avoids per-tick scan spam', () => {
    resetQueueForTest();
    globalThis.system = { currentTick: 500 };
    globalThis.__mockFindSafeBorderDestination = () => null;

    let scanCount = 0;
    const mockPlayer = {
        id: 'p-cooldown',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 1200, y: 70, z: 0 }
    };

    const mockManager = {
        geometry: () => ({ centerX: 0, centerZ: 0, size: 1024 }),
        distanceOutside: () => { scanCount++; return 176; },
        lastValidInBoundsPosition: new Map(),
        getMainRegion: () => ({ dimension: 'overworld' })
    };

    failureCooldowns.set('p-cooldown', 520);
    safeReturnPlayerToBorder(mockManager, mockPlayer, mockPlayer.location, {}, { dimension: 'overworld' });
    assert.equal(scanCount, 0);

    globalThis.system.currentTick = 521;
    safeReturnPlayerToBorder(mockManager, mockPlayer, mockPlayer.location, {}, { dimension: 'overworld' });
    assert.equal(scanCount, 1);
});
