import test from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_QUEUE_SIZE,
    requestQueue,
    enqueueReturnRequest,
    resetQueueForTest,
    processSinglePlayerSafeReturn,
    getClampedInbound
} from '../scripts/safe-teleport-loader.js';

test('enqueueReturnRequest coalesces duplicate player requests', () => {
    resetQueueForTest();
    const req1 = { playerId: 'player-1', attempts: 5, currentLocation: { x: 100, y: 70, z: 100 } };
    const req2 = { playerId: 'player-1', attempts: 4, currentLocation: { x: 105, y: 70, z: 105 } };

    const ok1 = enqueueReturnRequest(req1);
    const ok2 = enqueueReturnRequest(req2);

    assert.equal(ok1, true);
    assert.equal(ok2, true);
    assert.equal(requestQueue.length, 1);
    assert.equal(requestQueue[0].attempts, 4);
    assert.equal(requestQueue[0].currentLocation.x, 105);
});

test('enqueueReturnRequest enforces max 20 capacity limit and drops overflow', () => {
    resetQueueForTest();
    for (let i = 0; i < MAX_QUEUE_SIZE; i++) {
        const ok = enqueueReturnRequest({ playerId: `p-${i}`, attempts: 5 });
        assert.equal(ok, true);
    }
    assert.equal(requestQueue.length, MAX_QUEUE_SIZE);

    const overflow = enqueueReturnRequest({ playerId: 'overflow-player', attempts: 5 });
    assert.equal(overflow, false);
    assert.equal(requestQueue.length, MAX_QUEUE_SIZE);
});

test('processSinglePlayerSafeReturn cleans up ticking area in finally block on failure/no-terrain', async () => {
    resetQueueForTest();
    const removedAreas = [];
    const createdAreas = [];

    const mockTickingManager = {
        hasCapacity: () => true,
        createTickingArea: async (id, opts) => {
            createdAreas.push(id);
        },
        removeTickingArea: (id) => {
            removedAreas.push(id);
        }
    };

    // Global mock
    globalThis.world = { tickingAreaManager: mockTickingManager };

    const mockPlayer = {
        id: 'test-p1',
        isValid: true,
        dimension: { id: 'minecraft:overworld', heightRange: { min: -64, max: 320 } },
        location: { x: 500, y: 70, z: 500 },
        teleport: () => { throw new Error('Should not teleport when terrain unsafe'); }
    };

    const mockManager = {
        geometry: () => ({ centerX: 0, centerZ: 0, size: 200 }),
        distanceOutside: (loc) => (Math.abs(loc.x) > 100 ? 50 : 0),
        lastValidInBoundsPosition: new Map(),
        borderNames: () => 'Overworld',
        scheduleTeleportRetry: () => {}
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
    assert.equal(result, false);
    assert.equal(createdAreas.length > 0, true);
    assert.equal(createdAreas.length, removedAreas.length);
});

test('processSinglePlayerSafeReturn cancels when player dimension or validity becomes stale', async () => {
    resetQueueForTest();
    let created = 0;
    let removed = 0;

    globalThis.world = {
        tickingAreaManager: {
            hasCapacity: () => true,
            createTickingArea: async () => {
                created++;
                // Player disconnects or changes dimension during chunk load
                mockPlayer.dimension = { id: 'minecraft:the_nether' };
            },
            removeTickingArea: () => { removed++; }
        }
    };

    const mockPlayer = {
        id: 'test-stale',
        isValid: true,
        dimension: { id: 'minecraft:overworld', heightRange: { min: -64, max: 320 } },
        location: { x: 600, y: 70, z: 600 },
        teleport: () => assert.fail('Teleport should never be called for stale dimension')
    };

    const mockManager = {
        geometry: () => ({ centerX: 0, centerZ: 0, size: 200 }),
        distanceOutside: () => 100,
        lastValidInBoundsPosition: new Map(),
        borderNames: () => 'Overworld',
        scheduleTeleportRetry: () => {}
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
    assert.equal(result, false);
    assert.equal(created, 1);
    assert.equal(removed, 1);
});

test('getClampedInbound calculates bounded candidate safely inside border', () => {
    const geometry = { centerX: 0, centerZ: 0, size: 200 };
    const clamped = getClampedInbound({ x: 150, z: 0 }, geometry, 3);
    assert.ok(clamped);
    assert.equal(clamped.x, 97); // halfSize 100 - margin 3
    assert.equal(clamped.z, 0);
});
