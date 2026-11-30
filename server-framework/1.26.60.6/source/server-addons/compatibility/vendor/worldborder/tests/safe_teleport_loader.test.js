import { hudClientPrelude } from '../../../tests/helpers/hud_client_inline.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SCRIPT_URL = new URL('../scripts/safe-teleport-loader.js', import.meta.url);
const rawCandidateSource = fs.readFileSync(SCRIPT_URL, 'utf8');

function loadSafeTeleportLoader(sandboxGlobals = {}) {
    let transformed = rawCandidateSource.replace(/^\s*import\s+[^;\n]+;?/gm, '');

    transformed = transformed.replace(
        /const (getWorld|getSystem|getResolveRiding|getFindSafeDest|getIsSafeLanding)\s*=\s*\(\)\s*=>[^;\n]+;/g,
        (_, name) => {
            const map = {
                getWorld: 'world',
                getSystem: 'system',
                getResolveRiding: 'resolveRiding',
                getFindSafeDest: 'findSafeBorderDestination',
                getIsSafeLanding: 'isSafeLandingSpot'
            };
            return `const ${name} = () => ${map[name]};`;
        }
    );

    transformed = transformed.replace(/\bexport\s+(async\s+function|function|const|let|var)\b/g, '$1');
    transformed = transformed.replace(/^\s*export\s*\{[^}]*\};?/gm, '');

    const wrapped = `(function() {
${hudClientPrelude()}
${transformed}
return {
    MAX_QUEUE_SIZE,
    requestQueue,
    activePlayerIds,
    failureCooldowns,
    getQueueStatus,
    resetQueueForTest,
    enqueueReturnRequest,
    processSafeReturnQueue,
    processSinglePlayerSafeReturn,
    getClampedInbound,
    findSafeLandingAround,
    safeReturnPlayerToBorder
};
})()`;

    const baseGlobals = {
        console,
        Date,
        Math,
        Set,
        Map,
        Array,
        Object,
        world: {
            tickingAreaManager: null,
            getDefaultSpawnLocation: () => ({ x: 0, y: 64, z: 0 })
        },
        system: {
            currentTick: 0,
            run: (cb) => Promise.resolve().then(cb)
        },
        emitBorderRepelled: () => {},
        BorderEvents: {
            PLAYER_TELEPORTED: 'playerTeleported'
        },
        MESSAGES: {
            AT_BORDER: (name) => `Border reached: ${name}`
        },
        SOUNDS: {
            BORDER_HIT: 'border.hit'
        },
        findSafeBorderDestination: () => ({ x: 10, y: 64, z: 10 }),
        isSafeLandingSpot: () => true,
        resolveRiding: () => true,
        ...sandboxGlobals
    };

    const context = vm.createContext(baseGlobals);
    return vm.runInContext(wrapped, context);
}

function createMockManager(overrides = {}) {
    return {
        distanceOutside: (loc, cfg) => {
            const size = cfg?.size ?? 1024;
            const cx = cfg?.centerX ?? 0;
            const cz = cfg?.centerZ ?? 0;
            return Math.max(Math.abs(loc.x - cx), Math.abs(loc.z - cz)) - size;
        },
        geometry: (cfg) => ({
            centerX: cfg?.centerX ?? 0,
            centerZ: cfg?.centerZ ?? 0,
            size: cfg?.size ?? 1024
        }),
        borderNames: () => 'Overworld Border',
        lastValidInBoundsPosition: new Map(),
        recentPortalReturns: new Map(),
        events: {
            emitted: [],
            emit(event, data) {
                this.emitted.push({ event, data });
            }
        },
        getMainRegion: () => ({
            settings: { centerX: 0, centerZ: 0, size: 1024 }
        }),
        ...overrides
    };
}

function createMockPlayer(overrides = {}) {
    const teleportCalls = [];
    const playSoundCalls = [];
    const actionBarMessages = [];
    return {
        id: 'player-1',
        isValid: true,
        location: { x: 1050, y: 70, z: 0 },
        dimension: {
            id: 'minecraft:overworld',
            heightRange: { min: -64, max: 320 }
        },
        teleportCalls,
        teleport(dest, opts) {
            teleportCalls.push({ dest, opts });
            this.location = { ...dest };
        },
        playSoundCalls,
        playSound(sound, opts) {
            playSoundCalls.push({ sound, opts });
        },
        actionBarMessages,
        onScreenDisplay: {
            setActionBar(msg) {
                actionBarMessages.push(msg);
            }
        },
        ...overrides
    };
}

describe('safe-teleport-loader geometry clamping', () => {
    it('clamps 1024 size to 1021 with margin 3 and handles edge bounds', () => {
        const mod = loadSafeTeleportLoader();
        const geom = { centerX: 0, centerZ: 0, size: 1024 };

        const clampedPos = mod.getClampedInbound({ x: 1050, z: 500 }, geom, 3);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(clampedPos)), { x: 1021, z: 500 });

        const clampedNeg = mod.getClampedInbound({ x: -1100, z: -1050 }, geom, 3);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(clampedNeg)), { x: -1021, z: -1021 });

        const clampedInside = mod.getClampedInbound({ x: 100, z: 200 }, geom, 3);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(clampedInside)), { x: 100, z: 200 });

        const clampedTiny = mod.getClampedInbound({ x: 50, z: 50 }, { centerX: 10, centerZ: 20, size: 2 }, 3);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(clampedTiny)), { x: 10, z: 20 });

        assert.equal(mod.getClampedInbound(null, geom), null);
        assert.equal(mod.getClampedInbound({ x: 0, z: 0 }, null), null);
    });
});

describe('queue coalescing and capacity cap', () => {
    it('coalesces duplicate player requests in-place and enforces max 20 queue cap', () => {
        const mod = loadSafeTeleportLoader();

        const r1 = mod.enqueueReturnRequest({
            playerId: 'p1',
            player: { isValid: true },
            attempts: 5
        });
        assert.equal(r1, true);
        assert.equal(mod.getQueueStatus().queueLength, 1);

        const r1Update = mod.enqueueReturnRequest({
            playerId: 'p1',
            player: { isValid: true },
            attempts: 4
        });
        assert.equal(r1Update, true);
        assert.equal(mod.getQueueStatus().queueLength, 1);
        assert.equal(mod.requestQueue[0].attempts, 4);

        mod.activePlayerIds.add('p_active');
        const rActive = mod.enqueueReturnRequest({
            playerId: 'p_active',
            player: { isValid: true }
        });
        assert.equal(rActive, true);
        assert.equal(mod.getQueueStatus().queueLength, 1);

        for (let i = 2; i <= 19; i++) {
            mod.enqueueReturnRequest({
                playerId: `p${i}`,
                player: { isValid: true }
            });
        }
        assert.equal(mod.getQueueStatus().totalCount, 20);

        const rOverflow = mod.enqueueReturnRequest({
            playerId: 'p_overflow',
            player: { isValid: true }
        });
        assert.equal(rOverflow, false);
        assert.equal(mod.getQueueStatus().totalCount, 20);

        mod.activePlayerIds.add('p_invalid');
        mod.failureCooldowns.set('p_invalid', 50);
        const rInvalid = mod.enqueueReturnRequest({
            playerId: 'p_invalid',
            player: { isValid: false }
        });
        assert.equal(rInvalid, false);
        assert.equal(mod.activePlayerIds.has('p_invalid'), false);
        assert.equal(mod.failureCooldowns.has('p_invalid'), false);
    });
});

describe('riding check prevents teleportation', () => {
    it('blocks immediate safe return and sets failure cooldown when resolveRiding returns false', () => {
        const mod = loadSafeTeleportLoader({
            resolveRiding: () => false
        });
        const manager = createMockManager();
        const player = createMockPlayer();
        const config = { centerX: 0, centerZ: 0, size: 1024 };

        mod.safeReturnPlayerToBorder(manager, player, player.location, config, null);

        assert.equal(player.teleportCalls.length, 0);
        assert.equal(mod.failureCooldowns.get(player.id), 20);
    });

    it('aborts single player return and cleans up ticking area when resolveRiding is false after chunk load', async () => {
        let removedArea = null;
        const tickingMgr = {
            hasCapacity: () => true,
            createTickingArea: async () => {},
            hasTickingArea: () => true,
            removeTickingArea: (id) => {
                removedArea = id;
            }
        };
        const mod = loadSafeTeleportLoader({
            world: { tickingAreaManager: tickingMgr },
            resolveRiding: () => false
        });
        const manager = createMockManager();
        const player = createMockPlayer();

        const success = await mod.processSinglePlayerSafeReturn(manager, {
            playerId: player.id,
            player,
            initialDimId: player.dimension.id,
            currentLocation: player.location,
            borderConfig: { centerX: 0, centerZ: 0, size: 1024 },
            region: null,
            attempts: 5
        });

        assert.equal(success, false);
        assert.equal(player.teleportCalls.length, 0);
        assert.ok(removedArea !== null);
    });
});

describe('Overworld spawn fallback only', () => {
    it('provides world spawn fallback only for Overworld returns and passes null in Nether', () => {
        let receivedFallback = undefined;
        const mod = loadSafeTeleportLoader({
            world: {
                getDefaultSpawnLocation: () => ({ x: 12, y: 64, z: 34 })
            },
            findSafeBorderDestination: (p, geom, persisted, spawnFallback) => {
                receivedFallback = spawnFallback;
                return null;
            }
        });
        const manager = createMockManager();
        const config = { centerX: 0, centerZ: 0, size: 1024 };

        const owPlayer = createMockPlayer();
        mod.safeReturnPlayerToBorder(manager, owPlayer, owPlayer.location, config, { dimension: 'overworld' });
        assert.deepStrictEqual(JSON.parse(JSON.stringify(receivedFallback)), { x: 12, y: 64, z: 34 });

        receivedFallback = undefined;
        const netherPlayer = createMockPlayer({
            dimension: { id: 'minecraft:nether', heightRange: { min: 0, max: 256 } }
        });
        mod.safeReturnPlayerToBorder(manager, netherPlayer, netherPlayer.location, config, { dimension: 'nether' });
        assert.equal(receivedFallback, null);
    });
});

describe('async chunk loading before terrain check', () => {
    it('ensures ticking area is created before terrain checks and emits full telemetry on success', async () => {
        const callTimeline = [];
        const tickingMgr = {
            hasCapacity: () => true,
            createTickingArea: async (id) => {
                callTimeline.push(`create:${id}`);
            },
            hasTickingArea: () => true,
            removeTickingArea: (id) => {
                callTimeline.push(`remove:${id}`);
            }
        };
        const mod = loadSafeTeleportLoader({
            world: { tickingAreaManager: tickingMgr },
            isSafeLandingSpot: (dim, x, y, z) => {
                callTimeline.push(`checkTerrain:${x},${y},${z}`);
                return true;
            }
        });
        const manager = createMockManager();
        const player = createMockPlayer();

        const success = await mod.processSinglePlayerSafeReturn(manager, {
            playerId: player.id,
            player,
            initialDimId: player.dimension.id,
            currentLocation: player.location,
            borderConfig: { centerX: 0, centerZ: 0, size: 1024 },
            region: null,
            attempts: 5
        });

        assert.equal(success, true);
        assert.ok(callTimeline[0].startsWith('create:wb_safe_'));
        const firstTerrainIndex = callTimeline.findIndex(c => c.startsWith('checkTerrain:'));
        assert.ok(firstTerrainIndex > 0);
        assert.ok(callTimeline[callTimeline.length - 1].startsWith('remove:wb_safe_'));

        assert.equal(player.teleportCalls.length, 1);
        assert.equal(player.playSoundCalls.length, 1);
        assert.equal(player.playSoundCalls[0].sound, 'border.hit');
        assert.equal(player.actionBarMessages.length, 1);
        assert.equal(manager.events.emitted.length, 1);
        assert.equal(manager.events.emitted[0].event, 'playerTeleported');
        assert.deepStrictEqual(manager.events.emitted[0].data.to, player.teleportCalls[0].dest);
    });
});

describe('ticking area cleanup on faults and rejections', () => {
    it('cleans up ticking area when createTickingArea rejects but engine created it', async () => {
        let removedId = null;
        const tickingMgr = {
            hasCapacity: () => true,
            createTickingArea: async (id) => {
                throw new Error('Async network/engine timeout during ticking area load');
            },
            hasTickingArea: (id) => true,
            removeTickingArea: (id) => {
                removedId = id;
            }
        };
        const mod = loadSafeTeleportLoader({
            world: { tickingAreaManager: tickingMgr }
        });
        const manager = createMockManager();
        const player = createMockPlayer();

        const success = await mod.processSinglePlayerSafeReturn(manager, {
            playerId: player.id,
            player,
            initialDimId: player.dimension.id,
            currentLocation: player.location,
            borderConfig: { centerX: 0, centerZ: 0, size: 1024 },
            region: null,
            attempts: 5
        });

        assert.equal(success, false);
        assert.ok(removedId !== null);
        assert.ok(removedId.startsWith('wb_safe_'));
    });
});

describe('stale border config and dimension change cancellations', () => {
    it('aborts teleport and cleans up when border geometry is modified during chunk load', async () => {
        let loadStarted = false;
        let cleanedArea = false;
        const manager = createMockManager({
            getMainRegion: () => ({
                settings: loadStarted
                    ? { centerX: 0, centerZ: 0, size: 2048 }
                    : { centerX: 0, centerZ: 0, size: 1024 }
            }),
            geometry: (cfg) => ({
                centerX: cfg?.centerX ?? 0,
                centerZ: cfg?.centerZ ?? 0,
                size: cfg?.size ?? 1024
            })
        });
        const tickingMgr = {
            hasCapacity: () => true,
            createTickingArea: async () => {
                loadStarted = true;
            },
            hasTickingArea: () => true,
            removeTickingArea: () => {
                cleanedArea = true;
            }
        };
        const mod = loadSafeTeleportLoader({
            world: { tickingAreaManager: tickingMgr }
        });
        const player = createMockPlayer();

        const success = await mod.processSinglePlayerSafeReturn(manager, {
            playerId: player.id,
            player,
            initialDimId: player.dimension.id,
            currentLocation: player.location,
            borderConfig: { centerX: 0, centerZ: 0, size: 1024 },
            region: null,
            attempts: 5
        });

        assert.equal(success, false);
        assert.equal(player.teleportCalls.length, 0);
        assert.equal(cleanedArea, true);
    });

    it('aborts return when player dimension changes during chunk load', async () => {
        const player = createMockPlayer();
        let cleaned = false;
        const tickingMgr = {
            hasCapacity: () => true,
            createTickingArea: async () => {
                player.dimension = { id: 'minecraft:the_end', heightRange: { min: 0, max: 256 } };
            },
            hasTickingArea: () => true,
            removeTickingArea: () => {
                cleaned = true;
            }
        };
        const mod = loadSafeTeleportLoader({
            world: { tickingAreaManager: tickingMgr }
        });
        const manager = createMockManager();

        const success = await mod.processSinglePlayerSafeReturn(manager, {
            playerId: player.id,
            player,
            initialDimId: 'minecraft:overworld',
            currentLocation: player.location,
            borderConfig: { centerX: 0, centerZ: 0, size: 1024 },
            region: null,
            attempts: 5
        });

        assert.equal(success, false);
        assert.equal(player.teleportCalls.length, 0);
        assert.equal(cleaned, true);
    });

    it('aborts return when player becomes invalid during chunk load', async () => {
        const player = createMockPlayer();
        const tickingMgr = {
            hasCapacity: () => true,
            createTickingArea: async () => {
                player.isValid = false;
            },
            hasTickingArea: () => true,
            removeTickingArea: () => {}
        };
        const mod = loadSafeTeleportLoader({
            world: { tickingAreaManager: tickingMgr }
        });
        const manager = createMockManager();

        const success = await mod.processSinglePlayerSafeReturn(manager, {
            playerId: player.id,
            player,
            initialDimId: player.dimension.id,
            currentLocation: player.location,
            borderConfig: { centerX: 0, centerZ: 0, size: 1024 },
            region: null,
            attempts: 5
        });

        assert.equal(success, false);
        assert.equal(player.teleportCalls.length, 0);
    });
});

describe('terrain scanning and boundary search', () => {
    it('scans downwards from top bound in Overworld and from 125 in Nether', () => {
        const checkedY = [];
        const mod = loadSafeTeleportLoader({
            isSafeLandingSpot: (dim, x, y, z) => {
                checkedY.push(y);
                return y === 70;
            }
        });
        const manager = createMockManager();
        const owDim = { id: 'minecraft:overworld', heightRange: { min: -64, max: 320 } };
        const borderConfig = { centerX: 0, centerZ: 0, size: 1024 };

        const owSpot = mod.findSafeLandingAround(owDim, 1020, 0, borderConfig, manager);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(owSpot)), { x: 1020.5, y: 70, z: 0.5 });
        assert.equal(checkedY[0], 318);

        checkedY.length = 0;
        const netherDim = { id: 'minecraft:nether', heightRange: { min: 0, max: 256 } };
        const netherSpot = mod.findSafeLandingAround(netherDim, 100, 100, borderConfig, manager);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(netherSpot)), { x: 100.5, y: 70, z: 100.5 });
        assert.equal(checkedY[0], 125);
    });
});

describe('queue processing and cooldown lifecycle', () => {
    it('processes queued requests, sets failure cooldowns on failed returns, and prevents re-entrant loops', async () => {
        const mod = loadSafeTeleportLoader({ isSafeLandingSpot: () => false });
        const manager = createMockManager();
        const failingPlayer = createMockPlayer({ id: 'p_fail', isValid: true });

        mod.enqueueReturnRequest({
            playerId: failingPlayer.id,
            player: failingPlayer,
            initialDimId: failingPlayer.dimension.id,
            currentLocation: failingPlayer.location,
            borderConfig: { centerX: 0, centerZ: 0, size: 1024 },
            region: { dimension: "overworld" },
            attempts: 5
        });

        await mod.processSafeReturnQueue(manager);

        assert.equal(mod.requestQueue.length, 0);
        assert.equal(mod.failureCooldowns.get(failingPlayer.id), 20);
        assert.equal(mod.getQueueStatus().isProcessing, false);
    });
});
