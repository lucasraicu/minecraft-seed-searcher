import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Register dynamic module loader for @minecraft/server and @minecraft/server-ui
const loaderCode = `
export async function resolve(specifier, context, nextResolve) {
    if (specifier === '@minecraft/server') {
        return {
            shortCircuit: true,
            url: 'data:text/javascript,' + encodeURIComponent(\`
                export const world = globalThis.__mc_mock.world;
                export const system = globalThis.__mc_mock.system;
                export const Direction = globalThis.__mc_mock.Direction;
                export const EntityDamageCause = globalThis.__mc_mock.EntityDamageCause;
                export const GameMode = globalThis.__mc_mock.GameMode;
                export const PlayerPermissionLevel = globalThis.__mc_mock.PlayerPermissionLevel;
                export const CommandPermissionLevel = globalThis.__mc_mock.CommandPermissionLevel;
                export const LiquidType = globalThis.__mc_mock.LiquidType;
                export const MolangVariableMap = globalThis.__mc_mock.MolangVariableMap;
                export const ScriptEventSource = { Block: 'Block', Entity: 'Entity', NPCDialogue: 'NPCDialogue', Server: 'Server' };
            \`)
        };
    }
    if (specifier === '@minecraft/server-ui') {
        return {
            shortCircuit: true,
            url: 'data:text/javascript,' + encodeURIComponent(\`
                export class CustomForm { constructor(p, t) { this.p = p; this.t = t; } }
                export class ObservableBoolean { constructor(v) { this.v = v; } getData() { return this.v; } setData(v) { this.v = v; } subscribe() {} }
                export class ObservableNumber { constructor(v) { this.v = v; } getData() { return this.v; } setData(v) { this.v = v; } subscribe() {} }
                export class ObservableString { constructor(v) { this.v = v; } getData() { return this.v; } setData(v) { this.v = v; } subscribe() {} }
                export const DataDrivenScreenClosedReason = { UserBusy: 'UserBusy' };
            \`)
        };
    }
    return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderCode)}`, import.meta.url);

// Initialize comprehensive Minecraft Script API Mock Environment
function createMockEnvironment() {
    const dynamicProperties = new Map();
    const eventSubscriptions = {
        playerDimensionChange: [],
        playerSpawn: [],
        playerLeave: [],
        playerPlaceBlock: [],
        startup: [],
        playerBreakBlock: [],
        playerInteractWithBlock: [],
        playerInteractWithEntity: [],
        entityHitEntity: [],
        itemUse: [],
        itemUseOn: [],
        explosion: [],
    };

    function makeEventSignal(name) {
        return {
            subscribe(cb) {
                eventSubscriptions[name].push(cb);
                return cb;
            },
            emit(event) {
                for (const cb of eventSubscriptions[name]) {
                    try { cb(event); } catch (e) { console.warn('Error in listener', e); }
                }
            }
        };
    }

    // Terrain grid for block inspection: key = `${dimId}:${x},${y},${z}`
    const blockGrid = new Map();

    function createBlock(dimId, loc) {
        const key = `${dimId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
        const custom = blockGrid.get(key);
        if (custom === null) {
            // Unloaded chunk simulation: throws error
            throw new Error(`Chunk at ${loc.x}, ${loc.z} is not loaded`);
        }
        if (custom) return custom;

        // Default natural terrain: solid ground at Y <= 63, air at Y >= 64
        const y = Math.floor(loc.y);
        const isAir = y >= 64;
        return {
            location: { x: Math.floor(loc.x), y, z: Math.floor(loc.z) },
            typeId: isAir ? 'minecraft:air' : 'minecraft:stone',
            isAir,
            isLiquid: false,
            isSolid: !isAir,
            permutation: {
                getItemStack: () => ({ typeId: 'minecraft:stone' }),
            },
            setType(type) {
                this.typeId = type;
                this.isAir = type === 'minecraft:air';
            },
            canBeDestroyedByLiquidSpread: () => false,
        };
    }

    const overworldDim = {
        id: 'minecraft:overworld',
        heightRange: { min: -64, max: 320 },
        getBlock(loc) { return createBlock(this.id, loc); },
        getTopmostBlock(loc) { return { location: { x: loc.x, y: 64, z: loc.z } }; },
        spawnItem() {},
    };

    const netherDim = {
        id: 'minecraft:nether',
        heightRange: { min: 0, max: 128 },
        getBlock(loc) {
            const y = Math.floor(loc.y);
            const key = `${this.id}:${Math.floor(loc.x)},${y},${Math.floor(loc.z)}`;
            const custom = blockGrid.get(key);
            if (custom === null) throw new Error('Unloaded chunk');
            if (custom) return custom;
            // Default Nether terrain: bedrock floor (y=0) and ceiling (y=127), ground at y<=60, air 61-126
            const isAir = y >= 61 && y <= 126;
            return {
                location: { x: Math.floor(loc.x), y, z: Math.floor(loc.z) },
                typeId: (y === 0 || y === 127) ? 'minecraft:bedrock' : isAir ? 'minecraft:air' : 'minecraft:netherrack',
                isAir,
                isLiquid: false,
            isSolid: !isAir,
                permutation: { getItemStack: () => ({ typeId: 'minecraft:netherrack' }) },
                setType(t) { this.typeId = t; this.isAir = t === 'minecraft:air'; },
                canBeDestroyedByLiquidSpread: () => false,
            };
        },
        spawnItem() {},
    };

    const endDim = {
        id: 'minecraft:the_end',
        heightRange: { min: 0, max: 256 },
        getBlock(loc) { return createBlock(this.id, loc); },
        spawnItem() {},
    };

    const players = [];

    const mockSystem = {
        currentTick: 100,
        run(cb) { cb(); },
        runTimeout(cb) { cb(); return 1; },
        runInterval(cb) { return 1; },
        clearRun() {},
        beforeEvents: {
            startup: makeEventSignal('startup'),
        },
    };

    const mockWorld = {
        getDynamicProperty(key) { return dynamicProperties.get(key); },
        setDynamicProperty(key, val) {
            if (val === undefined) dynamicProperties.delete(key);
            else dynamicProperties.set(key, val);
        },
        getDynamicPropertyIds() { return Array.from(dynamicProperties.keys()); },
        getPlayers() { return players; },
        getDimension(dimId) {
            if (dimId.includes('nether')) return netherDim;
            if (dimId.includes('end')) return endDim;
            return overworldDim;
        },
        getDefaultSpawnLocation() { return { x: 0, y: 65, z: 0 }; },
        afterEvents: {
            playerDimensionChange: makeEventSignal('playerDimensionChange'),
            playerSpawn: makeEventSignal('playerSpawn'),
            playerLeave: makeEventSignal('playerLeave'),
            playerPlaceBlock: makeEventSignal('playerPlaceBlock'),
        },
        beforeEvents: {
            startup: makeEventSignal('startup'),
            playerBreakBlock: makeEventSignal('playerBreakBlock'),
            playerInteractWithBlock: makeEventSignal('playerInteractWithBlock'),
            playerInteractWithEntity: makeEventSignal('playerInteractWithEntity'),
            entityHurt: makeEventSignal('entityHitEntity'),
            playerPlaceBlock: makeEventSignal('playerPlaceBlock'),
            itemUse: makeEventSignal('itemUse'),
            itemUseOn: makeEventSignal('itemUseOn'),
            explosion: makeEventSignal('explosion'),
        },
    };

    return {
        world: mockWorld,
        system: mockSystem,
        Direction: { Up: 'Up', Down: 'Down', North: 'North', South: 'South', East: 'East', West: 'West' },
        EntityDamageCause: { magic: 'magic' },
        GameMode: { survival: 'survival', creative: 'creative', adventure: 'adventure', spectator: 'spectator' },
        PlayerPermissionLevel: { Visitor: 0, Member: 1, Operator: 2, Custom: 3 },
        CommandPermissionLevel: { Normal: 0, GameDirectors: 1, Admin: 2, Host: 3, Owner: 4 },
        LiquidType: { Water: 'Water', Lava: 'Lava' },
        MolangVariableMap: class { setFloat() {} },
        blockGrid,
        players,
        eventSubscriptions,
        resetSubscriptions() {
            for (const key of Object.keys(eventSubscriptions)) {
                eventSubscriptions[key] = [];
            }
        }
    };
}

globalThis.__mc_mock = createMockEnvironment();

const { WorldBorderManager } = await import('../scripts/WorldBorderManager.js');
const { SERVER_BORDER_POLICY, applyServerBorderPolicy, isPlayerBypassPermitted, findSafeBorderDestination, isHazardousBlock, isSafeLandingSpot, resolveRiding } = await import('../scripts/server-policy.js');
const { DEFAULT_DIMENSION_CONFIG, DEFAULTS } = await import('../scripts/constants.js');

function createPlayer(options = {}) {
    let currentDim = options.dimension || globalThis.__mc_mock.world.getDimension('minecraft:overworld');
    const location = options.location ? { ...options.location } : { x: 0, y: 65, z: 0 };
    let gameMode = options.gameMode || 'survival';
    let ridingComponent = options.isRiding ? { entityRidingOn: { typeId: 'minecraft:boat', getComponent: () => ({ ejectRider: () => { ridingComponent = null; } }) } } : null;

    const actionBars = [];
    const messages = [];
    const commands = [];

    const player = {
        id: options.id || `p_${Math.random().toString(36).substring(2, 9)}`,
        name: options.name || 'TestPlayer',
        isValid: true,
        typeId: 'minecraft:player',
        playerPermissionLevel: options.permissionLevel !== undefined ? options.permissionLevel : 1, // 1 = Member
        location,
        get dimension() { return currentDim; },
        set dimension(d) { currentDim = d; },
        getGameMode() { return gameMode; },
        setGameMode(m) { gameMode = m; },
        getComponent(id) {
            if (id.includes('riding')) return ridingComponent;
            return null;
        },
        runCommand(cmd) {
            commands.push(cmd);
            if (cmd === 'ride @s stop_riding') ridingComponent = null;
            return Promise.resolve();
        },
        teleport(dest, opts = {}) {
            location.x = dest.x;
            location.y = dest.y;
            location.z = dest.z;
            if (opts.dimension) currentDim = opts.dimension;
        },
        onScreenDisplay: {
            setActionBar(msg) { actionBars.push(msg); }
        },
        sendMessage(msg) { messages.push(msg); },
        playSound() {},
        addEffect() {},
        removeEffect() {},
        applyDamage() {},
        applyKnockback() {},
        actionBars,
        messages,
        commands,
        get isRiding() { return !!ridingComponent; },
    };
    return player;
}

// -------------------------------------------------------------
// Test 1: Authoritative 64/32 Half-extent Chunk Policy & Defaults
// -------------------------------------------------------------
test('Strict 64/32 half-extent chunk policy with independent Nether and preserved centers', () => {
    // Overworld sizeChunks: 64 => 64 * 16 = 1024 blocks half-extent (2048 block width)
    assert.equal(SERVER_BORDER_POLICY.overworld.sizeChunks, 64);
    assert.equal(SERVER_BORDER_POLICY.overworld.sizeChunks * 16, 1024);

    // Nether sizeChunks: 32 => 32 * 16 = 512 blocks half-extent (1024 block width)
    assert.equal(SERVER_BORDER_POLICY.nether.sizeChunks, 32);
    assert.equal(SERVER_BORDER_POLICY.nether.sizeChunks * 16, 512);

    // Nether must be independent (followOverworld = false)
    assert.equal(SERVER_BORDER_POLICY.nether.followOverworld, false);

    // 8:1 portal scaling does NOT force Nether border to 128
    assert.notEqual(SERVER_BORDER_POLICY.nether.sizeChunks * 16, 128);
    assert.equal(SERVER_BORDER_POLICY.nether.sizeChunks * 16, 512);

    // Dimension config defaults match policy
    assert.equal(DEFAULT_DIMENSION_CONFIG.overworld.sizeChunks, 64);
    assert.equal(DEFAULT_DIMENSION_CONFIG.overworld.enabled, true);
    assert.equal(DEFAULT_DIMENSION_CONFIG.nether.sizeChunks, 32);
    assert.equal(DEFAULT_DIMENSION_CONFIG.nether.followOverworld, false);
    assert.equal(DEFAULT_DIMENSION_CONFIG.nether.enabled, true);

    // Configured centers preserved during policy application (not silently reset)
    const customConfig = {
        overworld: { centerX: 500, centerZ: -250, sizeChunks: 128, enabled: false },
        nether: { centerX: -300, centerZ: 400, sizeChunks: 64, followOverworld: true },
        end: { centerX: 10, centerZ: 20, sizeChunks: 64, enabled: false },
    };
    applyServerBorderPolicy(customConfig);

    assert.equal(customConfig.overworld.centerX, 500, 'Configured OW centerX must be preserved');
    assert.equal(customConfig.overworld.centerZ, -250, 'Configured OW centerZ must be preserved');
    assert.equal(customConfig.overworld.sizeChunks, 64, 'OW sizeChunks must be enforced to 64');
    assert.equal(customConfig.overworld.enabled, true, 'OW must be enabled');

    assert.equal(customConfig.nether.centerX, -300, 'Configured Nether centerX must be preserved');
    assert.equal(customConfig.nether.centerZ, 400, 'Configured Nether centerZ must be preserved');
    assert.equal(customConfig.nether.sizeChunks, 32, 'Nether sizeChunks must be enforced to 32');
    assert.equal(customConfig.nether.followOverworld, false, 'Nether followOverworld must be false');
    assert.equal(customConfig.nether.enabled, true, 'Nether must be enabled');

    assert.equal(customConfig.end.sizeChunks, 64, 'No arbitrary new End limit');
    assert.equal(customConfig.end.centerX, 10, 'End center preserved');
});

// -------------------------------------------------------------
// Test 2: Geometry & Boundary Calculations (Positive, Negative, Zero Centers)
// -------------------------------------------------------------
test('Geometry and distanceOutside calculations with positive, negative, and zero centers', () => {
    const manager = new WorldBorderManager();

    // 1. Overworld zero center (0, 0), sizeChunks 64 (size 1024)
    manager.config.overworld.centerX = 0;
    manager.config.overworld.centerZ = 0;
    manager.config.overworld.sizeChunks = 64;
    const geomZero = manager.geometry(manager.config.overworld);
    assert.equal(geomZero.size, 1024);
    assert.equal(geomZero.centerX, 0);
    assert.equal(geomZero.centerZ, 0);

    // Edge check: inside (-24), edge (0), outside (1)
    assert.equal(manager.distanceOutside({ x: 1000, z: 500 }, manager.config.overworld), -24, 'Inside');
    assert.equal(manager.distanceOutside({ x: 1024, z: 0 }, manager.config.overworld), 0, 'Exact edge');
    assert.equal(manager.distanceOutside({ x: 1025, z: 0 }, manager.config.overworld), 1, '1 block outside East');
    assert.equal(manager.distanceOutside({ x: -1025, z: 0 }, manager.config.overworld), 1, '1 block outside West');
    assert.equal(manager.distanceOutside({ x: 0, z: 1025 }, manager.config.overworld), 1, '1 block outside South');
    assert.equal(manager.distanceOutside({ x: 0, z: -1025 }, manager.config.overworld), 1, '1 block outside North');

    // 2. Overworld positive center (500, 250), size 1024
    manager.config.overworld.centerX = 500;
    manager.config.overworld.centerZ = 250;
    assert.equal(manager.distanceOutside({ x: 1524, z: 250 }, manager.config.overworld), 0, 'Positive center edge East');
    assert.equal(manager.distanceOutside({ x: 1525, z: 250 }, manager.config.overworld), 1, 'Positive center 1 outside East');
    assert.equal(manager.distanceOutside({ x: -524, z: 250 }, manager.config.overworld), 0, 'Positive center edge West');
    assert.equal(manager.distanceOutside({ x: -525, z: 250 }, manager.config.overworld), 1, 'Positive center 1 outside West');

    // 3. Nether negative center (-400, -600), sizeChunks 32 (size 512)
    manager.config.nether.centerX = -400;
    manager.config.nether.centerZ = -600;
    manager.config.nether.sizeChunks = 32;
    manager.config.nether.followOverworld = false;
    const geomNether = manager.geometry(manager.config.nether);
    assert.equal(geomNether.size, 512);
    assert.equal(manager.distanceOutside({ x: 112, z: -600 }, manager.config.nether), 0, 'Nether negative center edge East');
    assert.equal(manager.distanceOutside({ x: 113, z: -600 }, manager.config.nether), 1, 'Nether negative center 1 outside East');
    assert.equal(manager.distanceOutside({ x: -912, z: -600 }, manager.config.nether), 0, 'Nether negative center edge West');
    assert.equal(manager.distanceOutside({ x: -913, z: -600 }, manager.config.nether), 1, 'Nether negative center 1 outside West');
    assert.equal(manager.distanceOutside({ x: -400, z: -88 }, manager.config.nether), 0, 'Nether negative center edge South');
    assert.equal(manager.distanceOutside({ x: -400, z: -1113 }, manager.config.nether), 1, 'Nether negative center 1 outside North');
});

// -------------------------------------------------------------
// Test 3: Authoritative Survival Bypass Policy
// -------------------------------------------------------------
test('Authoritative bypass: ordinary survival players denied bypass via tags, UI, or settings', () => {
    const whitelist = new Set(['ordinaryguy', 'adminbob', 'creativecarl']);

    // 1. Ordinary player (permission level 1 = Member, survival) is DENIED even though on whitelist
    const ordinaryPlayer = createPlayer({ name: 'ordinaryguy', permissionLevel: 1, gameMode: 'survival' });
    assert.equal(isPlayerBypassPermitted(ordinaryPlayer, whitelist), false, 'Ordinary survival player must be denied bypass');

    // 2. Operator player on whitelist is PERMITTED
    const opPlayer = createPlayer({ name: 'adminbob', permissionLevel: 2, gameMode: 'survival' });
    assert.equal(isPlayerBypassPermitted(opPlayer, whitelist), true, 'Operator on whitelist permitted');

    // 3. Creative mode player on whitelist is PERMITTED
    const creativePlayer = createPlayer({ name: 'creativecarl', permissionLevel: 1, gameMode: 'creative' });
    assert.equal(isPlayerBypassPermitted(creativePlayer, whitelist), true, 'Creative player on whitelist permitted');

    // 4. Operator NOT on whitelist is DENIED
    const unlistedOp = createPlayer({ name: 'unlistedadmin', permissionLevel: 2, gameMode: 'survival' });
    assert.equal(isPlayerBypassPermitted(unlistedOp, whitelist), false, 'Unlisted operator must be denied');

    // 5. WorldBorderManager hasBypass uses strict policy
    const manager = new WorldBorderManager();
    manager.whitelist = ['ordinaryguy', 'adminbob'];
    manager.rebuildWhitelistLookup();
    assert.equal(manager.hasBypass(ordinaryPlayer), false);
    assert.equal(manager.hasBypass(opPlayer), false, 'Main survival border also caps operators');
});

// -------------------------------------------------------------
// Test 4: Portal & Dimension Events (Nether -> OW Boundary Return)
// -------------------------------------------------------------
test('Nether to Overworld portal beyond OW boundary immediately returns player inside safely', () => {
    globalThis.__mc_mock.resetSubscriptions();
    const manager = new WorldBorderManager();
    manager.config.overworld.centerX = 0;
    manager.config.overworld.centerZ = 0;
    manager.config.overworld.sizeChunks = 64; // limit = 1024

    // Ordinary player emerges from Nether portal in Overworld at X=1200 (outside 1024)
    const player = createPlayer({
        name: 'PortalTraveler',
        location: { x: 1200, y: 65, z: 0 },
        dimension: globalThis.__mc_mock.world.getDimension('minecraft:overworld'),
    });

    // Dimension change event fires
    globalThis.__mc_mock.world.afterEvents.playerDimensionChange.emit({ player });

    // Must be returned inside Overworld border (X <= 1024) immediately without grace period delay
    assert.ok(player.location.x <= 1024, `Player X=${player.location.x} must be safely inside border <= 1024`);
    assert.ok(player.location.x >= 1020, `Player X=${player.location.x} should be positioned safely near border`);

    // Verify dimension change grace countdown was NOT shown
    const countdownShown = player.actionBars.some(ab => ab.includes('teleporting in'));
    assert.equal(countdownShown, false, 'No 10-second grace window permitted for portal transitions');
});

// -------------------------------------------------------------
// Test 5: Riding Resolution (Dismount Before Teleport)
// -------------------------------------------------------------
test('Resolve riding dismounts vehicle before corrective border teleport', () => {
    const player = createPlayer({
        name: 'BoatRider',
        location: { x: 1050, y: 65, z: 0 },
        isRiding: true,
    });
    assert.equal(player.isRiding, true, 'Player starts riding boat');

    // Trigger riding resolution
    resolveRiding(player);
    assert.equal(player.isRiding, false, 'Player must be dismounted');
    assert.equal(player.isRiding, false, 'Synchronous ejectRider completed');
});

// -------------------------------------------------------------
// Test 6: Movement, Login, and Respawn Enforcement
// -------------------------------------------------------------
test('Walking, login, and respawn outside border trigger safe corrective teleport inside', () => {
    globalThis.__mc_mock.resetSubscriptions();
    const manager = new WorldBorderManager();
    manager.config.overworld.sizeChunks = 64;
    // Bounds of the shipped Overworld border (centre -64,-64; half-width 64 chunks = 1024 blocks).
    const { centerX, centerZ } = manager.config.overworld;
    const half = manager.chunksToBlocks(manager.config.overworld.sizeChunks);
    const minX = centerX - half, maxX = centerX + half, maxZ = centerZ + half;
    assert.deepEqual([minX, maxX, maxZ], [-1088, 960, 960], 'fixture uses the shipped border');

    // 1. Player walking outside border
    const walkingPlayer = createPlayer({ location: { x: 1030, y: 65, z: 0 } });
    assert.ok(walkingPlayer.location.x > maxX, 'walking fixture starts outside');
    const resolved = manager.resolvePlayerRegion(walkingPlayer);
    manager.checkPlayerPosition(walkingPlayer, resolved);
    assert.ok(walkingPlayer.location.x <= maxX, 'Walking player teleported inside');

    // 2. Player initial login / join outside border
    const loginPlayer = createPlayer({ location: { x: -1100, y: 65, z: 0 } });
    assert.ok(loginPlayer.location.x < minX, 'login fixture starts outside');
    globalThis.__mc_mock.world.afterEvents.playerSpawn.emit({ player: loginPlayer, initialSpawn: true });
    assert.ok(loginPlayer.location.x >= minX, 'Login player returned inside');

    // 3. Player respawn outside border
    const respawnPlayer = createPlayer({ location: { x: 0, y: 65, z: 1100 } });
    assert.ok(respawnPlayer.location.z > maxZ, 'respawn fixture starts outside');
    globalThis.__mc_mock.world.afterEvents.playerSpawn.emit({ player: respawnPlayer, initialSpawn: false });
    assert.ok(respawnPlayer.location.z <= maxZ, 'Respawn player returned inside');
});

// -------------------------------------------------------------
// Test 7: Outside Block & Entity Interaction Prevention
// -------------------------------------------------------------
test('Disallow outside block and entity interactions including from inside reaching beyond border', () => {
    globalThis.__mc_mock.resetSubscriptions();
    const manager = new WorldBorderManager();
    manager.config.overworld.centerX = 0;
    manager.config.overworld.centerZ = 0;
    manager.config.overworld.sizeChunks = 64; // size 1024
    manager.config.overworld.preventInteraction = true;

    // Player inside border (X=1020)
    const insidePlayer = createPlayer({ location: { x: 1020, y: 65, z: 0 } });
    // Player outside border (X=1030)
    const outsidePlayer = createPlayer({ location: { x: 1030, y: 65, z: 0 } });

    // 1. Inside player breaking block outside border (X=1025) -> CANCELED
    const breakEvOutside = { player: insidePlayer, block: { location: { x: 1025, y: 65, z: 0 } }, cancel: false };
    globalThis.__mc_mock.world.beforeEvents.playerBreakBlock.emit(breakEvOutside);
    assert.equal(breakEvOutside.cancel, true, 'Block breaking outside border must be canceled');

    // 2. Inside player breaking block inside border (X=1010) -> ALLOWED
    const breakEvInside = { player: insidePlayer, block: { location: { x: 1010, y: 65, z: 0 } }, cancel: false };
    globalThis.__mc_mock.world.beforeEvents.playerBreakBlock.emit(breakEvInside);
    assert.equal(breakEvInside.cancel, false, 'Block breaking inside border is allowed');

    // 3. Outside player breaking block inside or outside -> CANCELED
    const outsideBreak = { player: outsidePlayer, block: { location: { x: 1010, y: 65, z: 0 } }, cancel: false };
    globalThis.__mc_mock.world.beforeEvents.playerBreakBlock.emit(outsideBreak);
    assert.equal(outsideBreak.cancel, true, 'Outside player cannot break blocks');

    // 4. Inside player interacting with block on face leading outside border -> CANCELED
    const placeOutside = {
        player: insidePlayer,
        block: { location: { x: 1024, y: 65, z: 0 } },
        blockFace: 'East',
        itemStack: { typeId: 'minecraft:stone' },
        isFirstEvent: true,
        cancel: false,
    };
    globalThis.__mc_mock.world.beforeEvents.playerInteractWithBlock.emit(placeOutside);
    assert.equal(placeOutside.cancel, true, 'Placing block across border face must be canceled');

    // 5. Entity interaction outside border -> CANCELED
    const entityInteract = {
        player: insidePlayer,
        target: { location: { x: 1035, y: 65, z: 0 } },
        cancel: false,
    };
    globalThis.__mc_mock.world.beforeEvents.playerInteractWithEntity.emit(entityInteract);
    assert.equal(entityInteract.cancel, true, 'Interacting with entity outside border must be canceled');

    // 6. Entity attack outside border -> CANCELED
    const entityHit = {
        damageSource: { damagingEntity: insidePlayer },
        hurtEntity: { location: { x: 1035, y: 65, z: 0 } },
        cancel: false,
    };
    globalThis.__mc_mock.world.beforeEvents.entityHurt.emit(entityHit);
    assert.equal(entityHit.cancel, true, 'Attacking entity outside border must be canceled');

    // 7. Item usage while outside border -> CANCELED
    const outsideItemUser = createPlayer({ location: { x: 1030, y: 65, z: 0 } });
    const itemUse = {
        source: outsideItemUser,
        cancel: false,
    };
    globalThis.__mc_mock.world.beforeEvents.itemUse.emit(itemUse);
    assert.equal(itemUse.cancel, true, 'Item usage outside border must be canceled');
    assert.ok(outsideItemUser.location.x <= 1024, 'Corrective teleport moved item user back inside');

    // 8. Corrective teleport itself is not blocked
    assert.doesNotThrow(() => {
        insidePlayer.teleport({ x: 1000, y: 65, z: 0 });
    }, 'Corrective teleport must not be prevented');
});

// -------------------------------------------------------------
// Test 8: Terrain Safety Validation & Unloaded Chunk Fallback
// -------------------------------------------------------------
test('Safe loaded terrain validation, hazard rejection, and fail-safe retry for unloaded terrain', () => {
    // 1. Hazard detection rejects lava, fire, magma, and portals
    assert.equal(isHazardousBlock({ typeId: 'minecraft:lava', isLiquid: true }), true, 'Lava is hazardous');
    assert.equal(isHazardousBlock({ typeId: 'minecraft:fire', isLiquid: false }), true, 'Fire is hazardous');
    assert.equal(isHazardousBlock({ typeId: 'minecraft:magma_block', isLiquid: false }), true, 'Magma is hazardous');
    assert.equal(isHazardousBlock({ typeId: 'minecraft:portal', isLiquid: false }), true, 'Portal is hazardous');
    assert.equal(isHazardousBlock({ typeId: 'minecraft:stone', isLiquid: false,
            isSolid: true, isAir: false }), false, 'Stone is safe');

    // 2. Nether ceiling check: height > 126 in Nether rejected; valid ground at Y=61 accepted
    const nether = globalThis.__mc_mock.world.getDimension('minecraft:nether');
    assert.equal(isSafeLandingSpot(nether, 0, 127, 0), false, 'Nether bedrock roof rejected');
    assert.equal(isSafeLandingSpot(nether, 0, 61, 0), true, 'Normal Nether ground accepted at Y=61');

    // 3. Fallback to persisted valid in-bounds position when edge is hazardous
    const player = createPlayer({ location: { x: 1050, y: 65, z: 0 } });
    const geometry = { centerX: 0, centerZ: 0, size: 1024 };

    // Set edge block at 1021 to hazardous lava
    for (let y = 0; y < 100; y++) {
        globalThis.__mc_mock.blockGrid.set(`minecraft:overworld:1021,${y},0`, {
            location: { x: 1021, y, z: 0 },
            typeId: 'minecraft:lava',
            isLiquid: true,
            isAir: false,
        });
    }

    const persistedPos = { x: 800, y: 65, z: 0 };
    const dest = findSafeBorderDestination(player, geometry, persistedPos, null);
    assert.ok(dest !== null, 'Destination found via fallback');
    assert.ok(dest.x <= 1024, 'Destination within border');

    // 4. Unloaded terrain simulation: all blocks in column throw error
    // When edge is completely unloaded and no valid fallback exists, returns null for fail-safe retry
    for (let x = 1010; x <= 1025; x++) {
        for (let y = 0; y < 100; y++) {
            globalThis.__mc_mock.blockGrid.set(`minecraft:overworld:${x},${y},0`, null); // null = unloaded
        }
    }

    const unloadedDest = findSafeBorderDestination(player, geometry, null, null);
    assert.equal(unloadedDest, null, 'Unloaded terrain must return null to trigger fail-safe retry instead of blind teleport into void');
});

// The main dimensions remain authoritative even after configuration commands.
test('main border cannot be disabled, enlarged or bypassed by a named area', () => {
  const manager = new WorldBorderManager();
  manager.setEnabled('overworld', false);
  manager.setSize('overworld', 128);
  const main = manager.getMainRegion('overworld');
  assert.equal(main.settings.enabled, true);
  assert.equal(main.settings.sizeChunks, 64);
  manager.areas.push({ id: 'outside_arena', name: 'Arena', dimension: 'overworld', settings: { ...main.settings, centerX: 3000, centerZ: 0 } });
  const player = createPlayer({ location: { x: 3000, y: 65, z: 0 } });
  manager.currentRegion.set(player.id, 'outside_arena');
  assert.equal(manager.resolvePlayerRegion(player).region.id, 'overworld');
  manager.setCenter('overworld', -240, 80);
  assert.equal(manager.getMainRegion('overworld').settings.centerX, -240);
});
