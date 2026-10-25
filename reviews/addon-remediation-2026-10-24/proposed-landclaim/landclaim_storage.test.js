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
            } else {
                props.set(key, value);
            }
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
        Array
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

test('migration normalizes missing dimension, blank welcome, and retains custom text and members', () => {
    const legacyRaw = JSON.stringify({
        claims: [
            {
                id: 'claim_1',
                name: 'Outpost',
                welcome: '',
                owner: 'player_a',
                members: ['friend_1', 'friend_2'],
                min: { x: 0, z: 0 },
                max: { x: 10, z: 10 }
            },
            {
                id: 'claim_2',
                name: '',
                welcome: null,
                owner: 'player_b',
                min: { x: 20, z: 20 },
                max: { x: 30, z: 30 }
            },
            {
                id: 'claim_3',
                name: 'Fortress',
                welcome: 'Custom Fortress Welcome',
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

    assert.equal(world.props.get('landclaim_data_legacy_backup'), legacyRaw);

    const claims = db.ALL_DATA.claims;
    assert.equal(claims.length, 3);

    assert.equal(claims[0].welcome, 'Welcome to Outpost!');
    assert.equal(claims[0].dimension, 'minecraft:overworld');
    assert.deepEqual(claims[0].members, ['friend_1', 'friend_2']);

    assert.equal(claims[1].welcome, 'Welcome to Land!');
    assert.equal(claims[1].dimension, 'minecraft:overworld');

    assert.equal(claims[2].welcome, 'Custom Fortress Welcome');
    assert.equal(claims[2].dimension, 'minecraft:the_nether');

    const head = JSON.parse(world.props.get('landclaim_data_head'));
    assert.equal(head.generation, 0);
    assert.equal(head.schema, 2);
});

test('failed chunk write does not commit and preserves exact prior generation upon reload', () => {
    const initialClaim = {
        id: 'stable_claim',
        name: 'Stable',
        dimension: 'minecraft:overworld',
        welcome: 'Welcome to Stable!',
        min: { x: 1, z: 1 },
        max: { x: 5, z: 5 }
    };
    const world = createMockWorld();
    const dbInitial = loadDatabaseInstance(world);
    dbInitial.loadAllData();
    dbInitial.ALL_DATA.claims.push(initialClaim);
    assert.equal(dbInitial.saveAllData(), true);

    const initialHead = JSON.parse(world.props.get('landclaim_data_head'));
    assert.equal(initialHead.generation, 1);

    const dbMutated = loadDatabaseInstance(world);
    dbMutated.loadAllData();
    dbMutated.ALL_DATA.claims.push({
        id: 'doomed_claim',
        name: 'Doomed',
        dimension: 'minecraft:overworld',
        welcome: 'Welcome to Doomed!',
        min: { x: 10, z: 10 },
        max: { x: 20, z: 20 }
    });

    world.hooks.beforeSet = (key) => {
        if (key.startsWith('landclaim_data_g0_')) {
            throw new Error('Disk write failed on chunk');
        }
    };

    const saveResult = dbMutated.saveAllData();
    assert.equal(saveResult, false);

    const headAfterFailedSave = JSON.parse(world.props.get('landclaim_data_head'));
    assert.equal(headAfterFailedSave.generation, 1);

    world.hooks.beforeSet = null;
    const dbReloaded = loadDatabaseInstance(world);
    assert.equal(dbReloaded.loadAllData(), true);
    assert.equal(dbReloaded.ALL_DATA.claims.length, 1);
    assert.equal(dbReloaded.ALL_DATA.claims[0].id, 'stable_claim');
});

test('failed head write does not advance generation and preserves prior generation upon reload', () => {
    const world = createMockWorld();
    const db = loadDatabaseInstance(world);
    db.loadAllData();
    db.ALL_DATA.claims.push({
        id: 'claim_initial',
        name: 'Initial',
        dimension: 'minecraft:overworld',
        welcome: 'Welcome to Initial!',
        min: { x: 0, z: 0 },
        max: { x: 2, z: 2 }
    });
    assert.equal(db.saveAllData(), true);

    db.ALL_DATA.claims.push({
        id: 'claim_second',
        name: 'Second',
        dimension: 'minecraft:overworld',
        welcome: 'Welcome to Second!',
        min: { x: 3, z: 3 },
        max: { x: 4, z: 4 }
    });

    world.hooks.beforeSet = (key) => {
        if (key === 'landclaim_data_head') {
            throw new Error('Head commit failure');
        }
    };

    assert.equal(db.saveAllData(), false);

    world.hooks.beforeSet = null;
    const dbReloaded = loadDatabaseInstance(world);
    assert.equal(dbReloaded.loadAllData(), true);
    assert.equal(dbReloaded.ALL_DATA.claims.length, 1);
    assert.equal(dbReloaded.ALL_DATA.claims[0].id, 'claim_initial');
});

test('malformed persisted head or missing chunk freezes storage and refuses writes', () => {
    const world = createMockWorld({
        landclaim_data_head: 'not_valid_json'
    });
    const db = loadDatabaseInstance(world);
    const loaded = db.loadAllData();

    assert.equal(loaded, false);
    assert.equal(db.isStorageFrozen(), true);
    assert.equal(db.isStorageReady(), false);
    assert.match(db.getStorageError(), /head/i);

    const saveAttempt = db.saveAllData();
    assert.equal(saveAttempt, false);
});

test('missing chunk in committed generation freezes storage and refuses writes', () => {
    const world = createMockWorld({
        landclaim_data_head: JSON.stringify({ schema: 2, generation: 0, chunkCount: 2 }),
        landclaim_data_g0_0: JSON.stringify({ players: {}, claims: [] }).substring(0, 5)
    });
    const db = loadDatabaseInstance(world);
    assert.equal(db.loadAllData(), false);
    assert.equal(db.isStorageFrozen(), true);
    assert.equal(db.saveAllData(), false);
});

test('legacy backup failure halts migration and freezes writes to prevent data loss', () => {
    const world = createMockWorld({
        landclaim_data: JSON.stringify({ claims: [{ id: 'p', name: 'P' }] })
    });
    world.hooks.beforeSet = (key) => {
        if (key.includes('legacy_backup')) {
            throw new Error('Backup failed');
        }
    };

    const db = loadDatabaseInstance(world);
    assert.equal(db.loadAllData(), false);
    assert.equal(db.isStorageFrozen(), true);
    assert.equal(db.saveAllData(), false);
    assert.equal(world.props.get('landclaim_data_head'), undefined);
});

test('handles unicode chunks without splitting surrogate pairs or exceeding bounds', () => {
    const world = createMockWorld();
    const db = loadDatabaseInstance(world);
    db.loadAllData();

    const largeUnicodeString = '🏰 土地 🌟 ⚔️ 🛡️'.repeat(1200);
    db.ALL_DATA.claims.push({
        id: 'unicode_claim',
        name: 'UnicodeLand',
        dimension: 'minecraft:overworld',
        welcome: largeUnicodeString,
        min: { x: 0, z: 0 },
        max: { x: 10, z: 10 }
    });

    assert.equal(db.saveAllData(), true);

    const head = JSON.parse(world.props.get('landclaim_data_head'));
    assert.ok(head.chunkCount >= 2);

    for (let i = 0; i < head.chunkCount; i++) {
        const chunk = world.props.get(`landclaim_data_g${head.generation}_${i}`);
        assert.ok(chunk.length <= 7500);
        assert.ok(Buffer.byteLength(chunk, 'utf8') <= 30000);
    }

    const reloaded = loadDatabaseInstance(world);
    assert.equal(reloaded.loadAllData(), true);
    assert.equal(reloaded.ALL_DATA.claims[0].welcome, largeUnicodeString);
});

test('getClaimAt correctly resolves dimension matches and objects', () => {
    const world = createMockWorld();
    const db = loadDatabaseInstance(world);
    db.loadAllData();
    db.ALL_DATA.claims = [
        {
            id: 'nether_base',
            name: 'Nether Base',
            dimension: 'minecraft:the_nether',
            welcome: 'Welcome to Nether Base!',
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
});
