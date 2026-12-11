import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

function createMockWorld(initialProps = {}) {
    const props = new Map(Object.entries(initialProps));
    const hooks = {
        beforeGet: null,
        beforeSet: null
    };
    return {
        props,
        hooks,
        getDynamicProperty(key) {
            if (hooks.beforeGet) hooks.beforeGet(key);
            return props.get(key);
        },
        setDynamicProperty(key, value) {
            if (hooks.beforeSet) hooks.beforeSet(key, value);
            if (value === undefined) {
                props.delete(key);
                return;
            }
            if (typeof value === 'string') {
                const byteLen = Buffer.byteLength(value, 'utf8');
                if (byteLen > 32767) {
                    throw new Error(`Dynamic property '${key}' size ${byteLen} exceeds maximum allowed limit of 32767 bytes`);
                }
            }
            props.set(key, value);
        }
    };
}

function loadDatabaseInstance(mockWorld, customConfig = {}) {
    const config = {
        DATA_KEY: 'landclaim_data',
        DEFAULT_CLAIM_LIMIT: 3,
        DEFAULT_MAX_CLAIM_SIZE_X: 64,
        DEFAULT_MAX_CLAIM_SIZE_Z: 64,
        CLAIM_DEPTH: 40,
        DEFAULT_CLAIM_TOOL: 'minecraft:stick',
        ...customConfig
    };

    const targetPath = fileURLToPath(new URL('../vendor/landclaim/scripts/database.js', import.meta.url));
    let code = fs.readFileSync(targetPath, 'utf8');

    code = code
        .replace(/import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, '')
        .replace(/export\s+let\s+/g, 'let ')
        .replace(/export\s+function\s+/g, 'function ');

    const context = vm.createContext({
        world: mockWorld,
        ...config,
        console: {
            log: () => {},
            warn: () => {},
            error: () => {}
        },
        Math,
        JSON,
        Array,
        Buffer,
        Date,
        Number,
        String,
        Boolean,
        Error
    });

    const script = new vm.Script(`
        (function() {
            ${code}
            return {
                get ALL_DATA() { return ALL_DATA; },
                set ALL_DATA(v) { ALL_DATA = v; },
                loadAllData,
                saveAllData,
                getPlayerData,
                getClaimAt,
                isStorageReady,
                isStorageFrozen,
                getStorageError
            };
        })()
    `, { filename: targetPath });

    return script.runInContext(context);
}

test('saveAllData refuses before successful load and does not write head', () => {
    const world = createMockWorld();
    const db = loadDatabaseInstance(world);

    assert.equal(db.isStorageReady(), false);
    assert.equal(db.saveAllData(), false);
    assert.equal(world.props.get('landclaim_data_head'), undefined);
});

test('migration normalizes missing dimension, blank welcomeMessage, and retains custom text and members', () => {
    const legacyRaw = JSON.stringify({
        claims: [
            {
                id: 'claim_1',
                name: 'Outpost',
                welcomeMessage: '',
                owner: 'player_a',
                members: ['friend_1', 'friend_2'],
                min: { x: 0, z: 0 },
                max: { x: 10, z: 10 }
            },
            {
                id: 'claim_2',
                name: '',
                welcomeMessage: null,
                owner: 'player_b',
                min: { x: 20, z: 20 },
                max: { x: 30, z: 30 }
            },
            {
                id: 'claim_3',
                name: 'Fortress',
                welcomeMessage: 'Custom Fortress Welcome',
                dimension: 'minecraft:the_nether',
                owner: 'player_c',
                min: { x: 40, z: 40 },
                max: { x: 50, z: 50 }
            }
        ],
        players: {
            player_a: { limits: { claims: 5, maxSize: { x: 64, z: 64 } } }
        }
    });

    const world = createMockWorld({ landclaim_data: legacyRaw });
    const db = loadDatabaseInstance(world);

    const loaded = db.loadAllData();
    assert.equal(loaded, true);
    assert.equal(db.isStorageReady(), true);
    assert.equal(db.isStorageFrozen(), false);

    const backupMeta = JSON.parse(world.props.get('landclaim_data_legacy_backup'));
    assert.equal(backupMeta.chunkCount, 1);
    assert.equal(world.props.get('landclaim_data_legacy_backup_0'), legacyRaw);
    assert.equal(world.props.get('landclaim_data'), legacyRaw);

    const claims = db.ALL_DATA.claims;
    assert.equal(claims.length, 3);

    assert.equal(claims[0].welcomeMessage, 'Welcome to Outpost!');
    assert.equal(claims[0].welcome, undefined);
    assert.equal(claims[0].dimension, 'minecraft:overworld');
    assert.deepEqual(claims[0].members, ['friend_1', 'friend_2']);

    assert.equal(claims[1].welcomeMessage, 'Welcome to Land!');
    assert.equal(claims[1].welcome, undefined);
    assert.equal(claims[1].dimension, 'minecraft:overworld');

    assert.equal(claims[2].welcomeMessage, 'Custom Fortress Welcome');
    assert.equal(claims[2].dimension, 'minecraft:the_nether');

    const head = JSON.parse(world.props.get('landclaim_data_head'));
    assert.equal(head.generation, 1);
    assert.equal(head.schema, 2);
});

test('large Unicode legacy backup >32767 bytes chunks properly and verifies without overwriting', () => {
    const world = createMockWorld();
    const largeUnicodeString = '🏰 土地 🌟 ⚔️ 🛡️'.repeat(1800);
    const legacyRaw = JSON.stringify({
        claims: [
            {
                id: 'huge_claim',
                name: 'HugeLand',
                welcomeMessage: largeUnicodeString,
                dimension: 'minecraft:overworld',
                min: { x: 0, z: 0 },
                max: { x: 100, z: 100 }
            }
        ],
        players: {}
    });

    assert.ok(Buffer.byteLength(legacyRaw, 'utf8') > 32767);
    world.props.set('landclaim_data', legacyRaw);

    const db = loadDatabaseInstance(world);
    assert.equal(db.loadAllData(), true);

    const backupMetaRaw = world.props.get('landclaim_data_legacy_backup');
    const backupMeta = JSON.parse(backupMetaRaw);
    assert.ok(backupMeta.chunkCount > 1);

    let reassembled = '';
    for (let i = 0; i < backupMeta.chunkCount; i++) {
        const chunk = world.props.get(`landclaim_data_legacy_backup_${i}`);
        assert.ok(chunk.length <= 7500);
        assert.ok(Buffer.byteLength(chunk, 'utf8') <= 32767);
        reassembled += chunk;
    }
    assert.equal(reassembled, legacyRaw);

    world.props.set('landclaim_data_legacy_backup', JSON.stringify({ ...backupMeta, sentinel: 'immutable' }));
    const dbReload = loadDatabaseInstance(world);
    assert.equal(dbReload.loadAllData(), true);
    const metaCheck = JSON.parse(world.props.get('landclaim_data_legacy_backup'));
    assert.equal(metaCheck.sentinel, 'immutable');
});

test('legacy backup failure halts migration, retains valid original claims in memory, and freezes writes', () => {
    const world = createMockWorld({
        landclaim_data: JSON.stringify({
            claims: [{ id: 'p', name: 'SafeClaim', min: { x: 0, z: 0 }, max: { x: 10, z: 10 } }]
        })
    });
    world.hooks.beforeSet = (key) => {
        if (key.startsWith('landclaim_data_legacy_backup')) {
            throw new Error('Backup disk write failed');
        }
    };

    const db = loadDatabaseInstance(world);
    assert.equal(db.loadAllData(), false);
    assert.equal(db.isStorageFrozen(), true);
    assert.equal(db.isStorageReady(), false);
    assert.equal(db.saveAllData(), false);
    assert.equal(world.props.get('landclaim_data_head'), undefined);
    assert.equal(db.ALL_DATA.claims.length, 1);
    assert.equal(db.ALL_DATA.claims[0].id, 'p');
});

test('bad payload shape, missing claims, or future schema freezes storage and never resets to empty', () => {
    const worldNonStringHead = createMockWorld({
        landclaim_data_head: 99999,
        landclaim_data: JSON.stringify({ claims: [{ id: 'c', min: { x: 0, z: 0 }, max: { x: 1, z: 1 } }] })
    });
    const dbNonString = loadDatabaseInstance(worldNonStringHead);
    assert.equal(dbNonString.loadAllData(), false);
    assert.equal(dbNonString.isStorageFrozen(), true);
    assert.equal(dbNonString.isStorageReady(), false);

    const worldBadSchema = createMockWorld({
        landclaim_data_head: JSON.stringify({ schema: 99, generation: 0, chunkCount: 1 })
    });
    const dbBadSchema = loadDatabaseInstance(worldBadSchema);
    assert.equal(dbBadSchema.loadAllData(), false);
    assert.equal(dbBadSchema.isStorageFrozen(), true);

    const worldBadChunkCount = createMockWorld({
        landclaim_data_head: JSON.stringify({ schema: 2, generation: 0, chunkCount: 0 })
    });
    const dbBadChunkCount = loadDatabaseInstance(worldBadChunkCount);
    assert.equal(dbBadChunkCount.loadAllData(), false);
    assert.equal(dbBadChunkCount.isStorageFrozen(), true);

    const worldArrayPayload = createMockWorld({
        landclaim_data_head: JSON.stringify({ schema: 2, generation: 0, chunkCount: 1 }),
        landclaim_data_g0_0: JSON.stringify([1, 2, 3])
    });
    const dbArrayPayload = loadDatabaseInstance(worldArrayPayload);
    assert.equal(dbArrayPayload.loadAllData(), false);
    assert.equal(dbArrayPayload.isStorageFrozen(), true);

    const worldBadClaim = createMockWorld({
        landclaim_data_head: JSON.stringify({ schema: 2, generation: 0, chunkCount: 1 }),
        landclaim_data_g0_0: JSON.stringify({ schema: 2, claims: [{ id: 'broken' }] })
    });
    const dbBadClaim = loadDatabaseInstance(worldBadClaim);
    assert.equal(dbBadClaim.loadAllData(), false);
    assert.equal(dbBadClaim.isStorageFrozen(), true);
});

test('failed chunk write does not commit and preserves exact prior generation upon reload', () => {
    const initialClaim = {
        id: 'stable_claim',
        name: 'Stable',
        dimension: 'minecraft:overworld',
        welcomeMessage: 'Welcome to Stable!',
        min: { x: 1, z: 1 },
        max: { x: 5, z: 5 }
    };
    const world = createMockWorld();
    const dbInitial = loadDatabaseInstance(world);
    assert.equal(dbInitial.loadAllData(), true);
    dbInitial.ALL_DATA.claims.push(initialClaim);
    assert.equal(dbInitial.saveAllData(), true);

    const initialHead = JSON.parse(world.props.get('landclaim_data_head'));
    assert.equal(initialHead.generation, 1);

    const dbMutated = loadDatabaseInstance(world);
    assert.equal(dbMutated.loadAllData(), true);
    dbMutated.ALL_DATA.claims.push({
        id: 'doomed_claim',
        name: 'Doomed',
        dimension: 'minecraft:overworld',
        welcomeMessage: 'Welcome to Doomed!',
        min: { x: 10, z: 10 },
        max: { x: 20, z: 20 }
    });

    world.hooks.beforeSet = (key) => {
        if (key.startsWith('landclaim_data_g0_')) {
            throw new Error('Disk write failed on chunk');
        }
    };

    assert.equal(dbMutated.saveAllData(), false);
    assert.equal(dbMutated.isStorageFrozen(), true);

    const headAfterFailedSave = JSON.parse(world.props.get('landclaim_data_head'));
    assert.equal(headAfterFailedSave.generation, 1);

    world.hooks.beforeSet = null;
    const dbReloaded = loadDatabaseInstance(world);
    assert.equal(dbReloaded.loadAllData(), true);
    assert.equal(dbReloaded.ALL_DATA.claims.length, 1);
    assert.equal(dbReloaded.ALL_DATA.claims[0].id, 'stable_claim');
});

test('failed head write does not advance generation and freezes until reload', () => {
    const world = createMockWorld();
    const db = loadDatabaseInstance(world);
    assert.equal(db.loadAllData(), true);
    db.ALL_DATA.claims.push({
        id: 'claim_initial',
        name: 'Initial',
        dimension: 'minecraft:overworld',
        welcomeMessage: 'Welcome to Initial!',
        min: { x: 0, z: 0 },
        max: { x: 2, z: 2 }
    });
    assert.equal(db.saveAllData(), true);

    db.ALL_DATA.claims.push({
        id: 'claim_second',
        name: 'Second',
        dimension: 'minecraft:overworld',
        welcomeMessage: 'Welcome to Second!',
        min: { x: 3, z: 3 },
        max: { x: 4, z: 4 }
    });

    world.hooks.beforeSet = (key) => {
        if (key === 'landclaim_data_head') {
            throw new Error('Head commit failure');
        }
    };

    assert.equal(db.saveAllData(), false);
    assert.equal(db.isStorageFrozen(), true);

    world.hooks.beforeSet = null;
    const dbReloaded = loadDatabaseInstance(world);
    assert.equal(dbReloaded.loadAllData(), true);
    assert.equal(dbReloaded.ALL_DATA.claims.length, 1);
    assert.equal(dbReloaded.ALL_DATA.claims[0].id, 'claim_initial');
});

test('mandatory non-blank welcomeMessage default preserving valid text', () => {
    const world = createMockWorld({
        landclaim_data: JSON.stringify({
            claims: [
                { id: '1', name: 'Alpha', welcomeMessage: '   ', min: { x: 0, z: 0 }, max: { x: 1, z: 1 } },
                { id: '2', name: 'Beta', welcome: 'Legacy Welcome', min: { x: 2, z: 2 }, max: { x: 3, z: 3 } },
                { id: '3', name: '', min: { x: 4, z: 4 }, max: { x: 5, z: 5 } }
            ]
        })
    });
    const db = loadDatabaseInstance(world);
    assert.equal(db.loadAllData(), true);
    assert.equal(db.ALL_DATA.claims[0].welcomeMessage, 'Welcome to Alpha!');
    assert.equal(db.ALL_DATA.claims[1].welcomeMessage, 'Legacy Welcome');
    assert.equal(db.ALL_DATA.claims[2].welcomeMessage, 'Welcome to Land!');
});

test('getClaimAt correctly resolves dimension matches and objects', () => {
    const world = createMockWorld();
    const db = loadDatabaseInstance(world);
    assert.equal(db.loadAllData(), true);
    db.ALL_DATA.claims = [
        {
            id: 'nether_base',
            name: 'Nether Base',
            dimension: 'minecraft:the_nether',
            welcomeMessage: 'Welcome to Nether Base!',
            min: { x: 100, z: 100 },
            max: { x: 150, z: 150 },
            baseY: 60
        }
    ];

    const matchString = db.getClaimAt({ x: 120, y: 70, z: 120 }, 'minecraft:the_nether');
    assert.ok(matchString);
    assert.equal(matchString.id, 'nether_base');

    const matchObj = db.getClaimAt({ x: 120, y: 70, z: 120 }, { id: 'minecraft:the_nether' });
    assert.ok(matchObj);
    assert.equal(matchObj.id, 'nether_base');

    const mismatchDim = db.getClaimAt({ x: 120, y: 70, z: 120 }, 'minecraft:overworld');
    assert.equal(mismatchDim, undefined);

    const outsideXZ = db.getClaimAt({ x: 200, y: 70, z: 200 }, 'minecraft:the_nether');
    assert.equal(outsideXZ, undefined);

    const belowY = db.getClaimAt({ x: 120, y: 15, z: 120 }, 'minecraft:the_nether');
    assert.equal(belowY, undefined);
});

test('the Land Claim menu opens with a frozen Bedrock item-use after-event',()=>{
 const source=fs.readFileSync(new URL('../vendor/landclaim/scripts/main.js',import.meta.url),'utf8');
 const start=source.indexOf('world.afterEvents.itemUse.subscribe(');
 const end=source.indexOf('system.afterEvents.scriptEventReceive',start);
 assert.ok(start>=0&&end>start);
 let use;const menus=[];
 vm.runInNewContext('"use strict";'+source.slice(start,end),{
  world:{afterEvents:{itemUse:{subscribe:handler=>{use=handler;}}}},
  system:{run:fn=>fn()},MENU_ITEMS:new Set(['claim-tool']),showMainMenu:p=>menus.push(p)
 });
 const player={id:'owner'};use(Object.freeze({itemStack:{typeId:'claim-tool'},source:player}));
 assert.deepEqual(menus,[player]);
});
