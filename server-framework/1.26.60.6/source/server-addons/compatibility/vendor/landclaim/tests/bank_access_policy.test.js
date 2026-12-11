import { hudClientPrelude } from '../../../tests/helpers/hud_client_inline.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SCRIPTS_DIR = path.resolve(__dirname, '../scripts');
const UTILS_PATH = path.join(SCRIPTS_DIR, 'utils.js');
const DB_PATH = path.join(SCRIPTS_DIR, 'database.js');
const BRIDGE_PATH = path.join(SCRIPTS_DIR, 'bank-bridge.js');
const PROT_PATH = path.join(SCRIPTS_DIR, 'protection-manager.js');

class MockEventSignal {
  constructor() {
    this.subscribers = [];
  }
  subscribe(fn) {
    this.subscribers.push(fn);
    return fn;
  }
  fire(event) {
    for (const fn of this.subscribers) {
      fn(event);
    }
  }
}

class MockWorld {
  constructor() {
    this.dynamicProperties = new Map();
    this.players = [];
    this.dimensions = new Map();
    this.beforeEvents = {
      playerBreakBlock: new MockEventSignal(),
      playerPlaceBlock: new MockEventSignal(),
      playerInteractWithBlock: new MockEventSignal(),
      explosion: new MockEventSignal(),
      entityHurt: new MockEventSignal(),
      itemUse: new MockEventSignal(),
    };
    this.afterEvents = {
      playerPlaceBlock: new MockEventSignal(),
      playerBreakBlock: new MockEventSignal(),
      playerJoin: new MockEventSignal(),
      playerLeave: new MockEventSignal(),
      itemUse: new MockEventSignal(),
    };
  }
  getDynamicProperty(key) {
    return this.dynamicProperties.get(key);
  }
  setDynamicProperty(key, val) {
    if (val === undefined) this.dynamicProperties.delete(key);
    else this.dynamicProperties.set(key, val);
  }
  getDynamicPropertyIds() {
    return Array.from(this.dynamicProperties.keys());
  }
  getPlayers() {
    return this.players;
  }
  getAllPlayers() {
    return this.players;
  }
  getDimension(id) {
    if (!this.dimensions.has(id)) {
      this.dimensions.set(id, { id, commands: [] });
    }
    return this.dimensions.get(id);
  }
}

class MockSystem {
  constructor() {
    this.runQueue = [];
    this.intervals = [];
    this.sentScriptEvents = [];
    this.afterEvents = {
      scriptEventReceive: new MockEventSignal(),
    };
  }
  run(fn) {
    this.runQueue.push(fn);
    fn(); // Synchronous flush in unit tests
  }
  runInterval(fn, ticks) {
    this.intervals.push({ fn, ticks });
  }
  runTimeout(fn, ticks) {
    this.runQueue.push(fn);
    fn();
  }
  sendScriptEvent(id, message) {
    this.sentScriptEvents.push({ id, message });
    this.afterEvents.scriptEventReceive.fire({
      id,
      message,
      sourceType: 'Server',
      sourceEntity: null,
      sourceBlock: null,
    });
  }
}

function createFullLandClaimEnvironment() {
  const world = new MockWorld();
  const system = new MockSystem();

  const config = {
    DATA_KEY: 'landclaim_data',
    DEFAULT_CLAIM_LIMIT: 3,
    DEFAULT_MAX_CLAIM_SIZE_X: 64,
    DEFAULT_MAX_CLAIM_SIZE_Z: 64,
    CLAIM_DEPTH: 40,
    DEFAULT_CLAIM_TOOL: 'minecraft:stick',
    INSPECTOR_TOOL: 'minecraft:compass',
    ADMIN_TAG: 'admin',
    CLICK_DELAY_MS: 500,
    PROTECTED_BLOCKS: new Set(['minecraft:chest', 'minecraft:trapped_chest', 'minecraft:barrel', 'minecraft:hopper', 'minecraft:dispenser', 'minecraft:dropper', 'minecraft:furnace']),
    SHOW_BORDER_PARTICLES_ON_ENTRY: false,
    HEAL_IN_CLAIMS: false,
  };

  let utilsCode = fs.readFileSync(UTILS_PATH, 'utf8')
    .replace(/import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, '')
    .replace(/export\s+function\s+/g, 'function ')
    .replace(/export\s+async\s+function\s+/g, 'async function ');

  let dbCode = fs.readFileSync(DB_PATH, 'utf8')
    .replace(/import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, '')
    .replace(/export\s+let\s+/g, 'let ')
    .replace(/export\s+function\s+/g, 'function ');

  let bridgeCode = fs.readFileSync(BRIDGE_PATH, 'utf8')
    .replace(/import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, '')
    .replace(/export\s+function\s+/g, 'function ');

  let protCode = fs.readFileSync(PROT_PATH, 'utf8')
    .replace(/import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, '')
    .replace(/export\s+const\s+/g, 'const ')
    .replace(/export\s+function\s+/g, 'function ');

  const context = vm.createContext({
    world,
    system,
    PlayerPermissionLevel: {Operator: 2},
    ...config,
    console,
    Math,
    JSON,
    Array,
    Buffer,
    Date,
    Number,
    String,
    Boolean,
    Error,
    Set,
    Map,
    parseInt,
  });

  const fullScript = new vm.Script(`
    (function() {
      ${utilsCode}
      ${dbCode}
      ${fs.readFileSync(path.join(SCRIPTS_DIR, 'civic-arena-combat.js'), 'utf8').replace(/^export /gm, '')}
      ${fs.readFileSync(path.join(SCRIPTS_DIR, 'combat-policy.js'), 'utf8').replace(/^import .*;\r?$/gm, '').replace(/^export /gm, '')}
      ${bridgeCode}
      ${fs.readFileSync(path.join(SCRIPTS_DIR,'team-bases.js'),'utf8').replace(/^import .*;\r?$/gm,'').replace(/^export /gm,'')}
      ${hudClientPrelude()}
      ${protCode}
      loadAllData();
      installBankBridge();
      initializeProtection();
      return {
        ALL_DATA,
        getClaimAt,
        getPlayerData,
        isStorageReady,
        saveAllData,
        isBankClaim,
        isAuthorizedBankFixtureBlock,
        isVerifiedBankZone,
        getVerifiedBankZone
      };
    })()
  `);

  const env = fullScript.runInContext(context);
  return { world, system, env, ALL_DATA: env.ALL_DATA };
}

function makePlayer(name, isOp = false) {
  const notices = [];
  const messages = [];
  const tags = new Set(isOp ? ['admin', 'Admin'] : []);
  return {
    name,
    isValid: true,
    id: `id_${name}`,
    playerPermissionLevel: isOp ? 2 : 1,
    isOp: () => isOp,
    hasTag: (tag) => tags.has(tag),
    addTag: (tag) => tags.add(tag),
    removeTag: (tag) => tags.delete(tag),
    getTags: () => Array.from(tags),
    dimension: { id: 'minecraft:overworld' },
    location: { x: 100, y: 70, z: 100 },
    notices,
    messages,
    onScreenDisplay: {
      setActionBar: (msg) => notices.push(msg),
      setTitle: (title, opts) => notices.push({ title, subtitle: opts?.subtitle }),
    },
    playSound: (sound, opts) => {},
    sendMessage: (msg) => messages.push(msg),
  };
}

test('Central Bank Claim - Non-admin cannot break or place blocks', () => {
  const { world, env, ALL_DATA } = createFullLandClaimEnvironment();

  // Create Central Bank claim
  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 64,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);

  const visitor = makePlayer('Alex', false);

  // 1. Break block
  const breakEv = {
    player: visitor,
    block: { location: { x: 110, y: 70, z: 110 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:stone' },
    cancel: false,
  };
  world.beforeEvents.playerBreakBlock.fire(breakEv);
  assert.equal(breakEv.cancel, true, 'Non-admin break block in Central Bank must be cancelled');

  // 2. Place block
  const placeEv = {
    player: visitor,
    block: { location: { x: 110, y: 70, z: 110 }, dimension: { id: 'minecraft:overworld' } },
    cancel: false,
  };
  world.beforeEvents.playerPlaceBlock.fire(placeEv);
  assert.equal(placeEv.cancel, true, 'Non-admin place block in Central Bank must be cancelled');
});

test('Central Bank Claim - Strict Registered Fixture Whitelist & Rogue Rejection', () => {
  const { world, system, env, ALL_DATA } = createFullLandClaimEnvironment();

  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 58,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);

  const visitor = makePlayer('Alex', false);
  const origin = { x: 102, y: 64, z: 102 };

  // 0. Before active verified registration, interaction fails closed
  const preRegStallEv = {
    player: visitor,
    block: { location: { x: origin.x + 3, y: origin.y + 1, z: origin.z + 15 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:market_stall' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(preRegStallEv);
  assert.equal(preRegStallEv.cancel, true, 'Before verified registration handshake, stall interaction must fail closed');

  // Authoritative registration handshake via server script event
  system.sendScriptEvent('economy:bank_protection', JSON.stringify({
    version: 1,
    zoneId: 'test-bank-zone-fixture-auth',
    dimension: 'minecraft:overworld',
    bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
    origin,
    createClaim: false,
    fixtures: {
      stalls: [{ x: 3, y: 1, z: 15, typeId: 'economy:market_stall' }],
      boards: [{ x: 2, y: 2, z: 22, typeId: 'economy:market_board' }]
    }
  }));

  // 1. Registered stall interaction is permitted through to economy
  const stallEv = {
    player: visitor,
    block: { location: { x: origin.x + 3, y: origin.y + 1, z: origin.z + 15 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:market_stall' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(stallEv);
  assert.equal(stallEv.cancel, false, 'Registered stall interaction must be allowed through to economy handler');

  // 2. Registered wallboard interaction is permitted through to economy
  const boardEv = {
    player: visitor,
    block: { location: { x: origin.x + 2, y: origin.y + 2, z: origin.z + 22 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:market_board' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(boardEv);
  assert.equal(boardEv.cancel, false, 'Registered wallboard interaction must be allowed through to economy handler');

  // 3. Rogue stall at unapproved coordinates is cancelled
  const rogueStallEv = {
    player: visitor,
    block: { location: { x: origin.x + 10, y: origin.y + 1, z: origin.z + 10 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:market_stall' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(rogueStallEv);
  assert.equal(rogueStallEv.cancel, true, 'Rogue stall at unauthorized coords must be cancelled');

  // 4. Rogue wallboard at unapproved coordinates is cancelled
  const rogueBoardEv = {
    player: visitor,
    block: { location: { x: origin.x + 10, y: origin.y + 1, z: origin.z + 10 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:market_board' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(rogueBoardEv);
  assert.equal(rogueBoardEv.cancel, true, 'Rogue wallboard interaction at unauthorized coords must be cancelled');

  // 5. Wrong block type at registered stall coordinate is cancelled
  const wrongTypeStallEv = {
    player: visitor,
    block: { location: { x: origin.x + 3, y: origin.y + 1, z: origin.z + 15 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:stone' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(wrongTypeStallEv);
  assert.equal(wrongTypeStallEv.cancel, true, 'Wrong block type at stall coordinate must be cancelled');

  // 6. Wallboard in wrong dimension fails fixture authorization
  const wrongDimBlock = { location: { x: origin.x + 2, y: origin.y + 2, z: origin.z + 22 }, dimension: { id: 'minecraft:nether' }, typeId: 'economy:market_board' };
  assert.equal(env.isAuthorizedBankFixtureBlock(wrongDimBlock, bankClaim), false, 'Wallboard in wrong dimension must fail fixture authorization');

  // 7. Ordinary blocks (doors, buttons, quartz) in Central Bank are cancelled
  const doorEv = {
    player: visitor,
    block: { location: { x: origin.x + 16, y: origin.y + 1, z: origin.z + 27 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:birch_door' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(doorEv);
  assert.equal(doorEv.cancel, true, 'Ordinary door interaction in Central Bank must be cancelled');

  const buttonEv = {
    player: visitor,
    block: { location: { x: origin.x + 16, y: origin.y + 1, z: origin.z + 20 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:stone_button' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(buttonEv);
  assert.equal(buttonEv.cancel, true, 'Button interaction in Central Bank must be cancelled');
});

test('Central Bank Claim - Movement & Destructive Items Prevented Before Action', () => {
  const { world, env, ALL_DATA } = createFullLandClaimEnvironment();

  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 64,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);

  const visitor = makePlayer('Alex', false);
  const bankBlock = { location: { x: 110, y: 70, z: 110 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:quartz_block' };

  // Ender pearl, chorus fruit, wind charge on bank block
  for (const item of ['minecraft:ender_pearl', 'minecraft:chorus_fruit', 'minecraft:wind_charge', 'minecraft:flint_and_steel']) {
    const ev = {
      player: visitor,
      block: bankBlock,
      itemStack: { typeId: item },
      cancel: false,
    };
    world.beforeEvents.playerInteractWithBlock.fire(ev);
    assert.equal(ev.cancel, true, `Prohibited item ${item} must be cancelled in Central Bank for non-OP`);
  }

  // Admin/OP player bypasses movement item restrictions consistent with approved OP administration
  const opPlayer = makePlayer('AdminSteve', true);
  const opEv = {
    player: opPlayer,
    block: bankBlock,
    itemStack: { typeId: 'minecraft:ender_pearl' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(opEv);
  assert.equal(opEv.cancel, false, 'Admin / OP is allowed to bypass movement item restrictions');
});

test('Central Bank Claim - Explosions Filtered & Outside Blocks Preserved', () => {
  const { world, env, ALL_DATA } = createFullLandClaimEnvironment();

  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 64,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);

  const insideBlock = { location: { x: 110, y: 70, z: 110 }, dimension: { id: 'minecraft:overworld' } };
  const outsideBlock = { location: { x: 50, y: 70, z: 50 }, dimension: { id: 'minecraft:overworld' } };

  let filtered = [];
  const event = {
    getImpactedBlocks: () => [insideBlock, outsideBlock],
    setImpactedBlocks: (blocks) => { filtered = blocks; },
    cancel: false,
  };

  world.beforeEvents.explosion.fire(event);

  assert.equal(event.cancel, false);
  assert.equal(filtered.length, 1);
  assert.deepEqual(filtered[0], outsideBlock, 'Outside wilderness block must be preserved');
});

test('Ordinary Player Claims - Existing Hard Settings & Interaction Flags Preserved', () => {
  const { world, env, ALL_DATA } = createFullLandClaimEnvironment();

  // Ordinary player claim with interact: true
  const openClaim = {
    id: 2,
    owner: 'Steve',
    name: "Steve's Farm",
    dimension: 'minecraft:overworld',
    min: { x: 200, z: 200 },
    max: { x: 250, z: 250 },
    baseY: 64,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(openClaim);

  const visitor = makePlayer('Alex', false);

  // In open player claim, door interaction is ALLOWED (not Central Bank!)
  const doorEv = {
    player: visitor,
    block: { location: { x: 210, y: 65, z: 210 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:birch_door' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(doorEv);
  assert.equal(doorEv.cancel, false, 'Ordinary claim with interact:true allows door interaction');

  // Container is protected
  const chestEv = {
    player: visitor,
    block: { location: { x: 210, y: 65, z: 210 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:chest' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(chestEv);
  assert.equal(chestEv.cancel, true, 'Ordinary claim protects containers');

  // Ordinary claim with interact: false
  openClaim.flags.interact = false;
  const doorEvClosed = {
    player: visitor,
    block: { location: { x: 210, y: 65, z: 210 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:birch_door' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(doorEvClosed);
  assert.equal(doorEvClosed.cancel, true, 'Ordinary claim with interact:false disables interaction');
});

test('Vendor Handshake Safety - Missing Fixtures Fails Closed (No Fallback Guesses)', () => {
  const { world, system, env, ALL_DATA } = createFullLandClaimEnvironment();
  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 58,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);
  const origin = { x: 102, y: 64, z: 102 };

  // Handshake without fixtures property
  system.sendScriptEvent('economy:bank_protection', JSON.stringify({
    version: 1,
    zoneId: 'test-zone-missing-fixtures',
    dimension: 'minecraft:overworld',
    bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
    origin,
    createClaim: false
  }));

  const visitor = makePlayer('Alex', false);
  // Former fallback coords: STANDARD_STALL_OFFSETS (3, 1, 15) and market board (2, 2, 22)
  const stallEv = {
    player: visitor,
    block: { location: { x: origin.x + 3, y: origin.y + 1, z: origin.z + 15 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:market_stall' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(stallEv);
  assert.equal(stallEv.cancel, true, 'Missing fixtures registration must fail closed; no fallback guess permissions');

  const boardEv = {
    player: visitor,
    block: { location: { x: origin.x + 2, y: origin.y + 2, z: origin.z + 22 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:market_board' },
    cancel: false,
  };
  world.beforeEvents.playerInteractWithBlock.fire(boardEv);
  assert.equal(boardEv.cancel, true, 'Missing fixtures registration must deny wallboards; no fallback guess');
});

test('Vendor Handshake Safety - Wrong Claim ID & Missing Dimension Fail Closed', () => {
  const { world, system, env, ALL_DATA } = createFullLandClaimEnvironment();
  const bankClaim = {
    id: 42,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 58,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);
  const origin = { x: 102, y: 64, z: 102 };

  system.sendScriptEvent('economy:bank_protection', JSON.stringify({
    version: 1,
    zoneId: 'test-zone-claim-dim',
    dimension: 'minecraft:overworld',
    bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
    origin,
    createClaim: false,
    fixtures: {
      stalls: [{ x: 3, y: 1, z: 15, typeId: 'economy:market_stall' }],
      boards: [{ x: 2, y: 2, z: 22, typeId: 'economy:market_board' }]
    }
  }));

  const validBlock = {
    location: { x: origin.x + 3, y: origin.y + 1, z: origin.z + 15 },
    dimension: { id: 'minecraft:overworld' },
    typeId: 'economy:market_stall'
  };

  // 1. Wrong claim ID
  const wrongClaim = { ...bankClaim, id: 999 };
  assert.equal(env.isAuthorizedBankFixtureBlock(validBlock, wrongClaim), false, 'Interaction with mismatched claim ID must fail authorization');

  // 2. Missing dimension (no defaulting to overworld)
  const noDimBlock = {
    location: { x: origin.x + 3, y: origin.y + 1, z: origin.z + 15 },
    typeId: 'economy:market_stall'
  };
  assert.equal(env.isAuthorizedBankFixtureBlock(noDimBlock, bankClaim), false, 'Block with missing dimension must fail authorization');
});

test('Vendor Handshake Safety - Duplicate & Out-Of-Bounds Coordinates Negative ACK', () => {
  const { system, ALL_DATA } = createFullLandClaimEnvironment();
  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 58,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);
  const origin = { x: 102, y: 64, z: 102 };

  // 1. Duplicate stall coordinates
  system.sentScriptEvents.length = 0;
  system.sendScriptEvent('economy:bank_protection', JSON.stringify({
    version: 1,
    zoneId: 'test-zone-dupe-coords',
    dimension: 'minecraft:overworld',
    bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
    origin,
    createClaim: false,
    fixtures: {
      stalls: [
        { x: 3, y: 1, z: 15, typeId: 'economy:market_stall' },
        { x: 3, y: 1, z: 15, typeId: 'economy:market_stall' }
      ],
      boards: []
    }
  }));
  const dupeAck = JSON.parse(system.sentScriptEvents[system.sentScriptEvents.length - 1].message);
  assert.equal(dupeAck.ready, false, 'Duplicate coordinates must yield negative ACK');

  // 2. Out of bounds coordinates (x=40 exceeds bounds max.x - origin.x = 136 - 102 = 34)
  system.sentScriptEvents.length = 0;
  system.sendScriptEvent('economy:bank_protection', JSON.stringify({
    version: 1,
    zoneId: 'test-zone-oob-coords',
    dimension: 'minecraft:overworld',
    bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
    origin,
    createClaim: false,
    fixtures: {
      stalls: [{ x: 40, y: 1, z: 15, typeId: 'economy:market_stall' }],
      boards: []
    }
  }));
  const oobAck = JSON.parse(system.sentScriptEvents[system.sentScriptEvents.length - 1].message);
  assert.equal(oobAck.ready, false, 'Out-of-bounds coordinates must yield negative ACK');
});

test('Vendor Handshake Safety - Malicious Arbitrary Terminal Types Negative ACK', () => {
  const { system, ALL_DATA } = createFullLandClaimEnvironment();
  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 58,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);
  const origin = { x: 102, y: 64, z: 102 };

  // Attempting to register arbitrary/malicious terminal type
  for (const badType of ['minecraft:tnt', 'minecraft:enchanting_table', 'minecraft:crafting_table', 'minecraft:chest']) {
    system.sentScriptEvents.length = 0;
    system.sendScriptEvent('economy:bank_protection', JSON.stringify({
      version: 1,
      zoneId: 'test-zone-arbitrary-term',
      dimension: 'minecraft:overworld',
      bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
      origin,
      createClaim: false,
      fixtures: {
        stalls: [{ x: 3, y: 1, z: 15, typeId: 'economy:market_stall' }],
        boards: [{ x: 2, y: 2, z: 22, typeId: badType }]
      }
    }));
    const ack = JSON.parse(system.sentScriptEvents[system.sentScriptEvents.length - 1].message);
    assert.equal(ack.ready, false, `Arbitrary terminal type ${badType} in boards must yield negative ACK`);
  }
});

test('Vendor Handshake Safety - New Layout / Hash Change & Valid 3 Boards + 20 Stalls Allowance', () => {
  const { world, system, env, ALL_DATA } = createFullLandClaimEnvironment();
  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 58,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);
  const origin = { x: 102, y: 64, z: 102 };

  // Generate 20 distinct valid stalls + 3 allowed boards
  const stalls20 = Array.from({ length: 20 }, (_, i) => ({
    x: 3 + (i % 5) * 4,
    y: 1,
    z: 15 + Math.floor(i / 5) * 4,
    typeId: 'economy:market_stall'
  }));
  const boards3 = [
    { x: 2, y: 2, z: 22, typeId: 'economy:market_board' },
    { x: 32, y: 2, z: 22, typeId: 'economy:wealth_board' },
    { x: 5, y: 2, z: 14, typeId: 'economy:job_board' }
  ];

  system.sentScriptEvents.length = 0;
  system.sendScriptEvent('economy:bank_protection', JSON.stringify({
    version: 1,
    zoneId: 'test-zone-valid-full',
    dimension: 'minecraft:overworld',
    bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
    origin,
    createClaim: false,
    fixtures: {
      stalls: stalls20,
      boards: boards3
    }
  }));

  const fullAck = JSON.parse(system.sentScriptEvents[system.sentScriptEvents.length - 1].message);
  assert.equal(fullAck.ready, true, 'Valid 3 boards and 20 stalls must yield positive ACK');
  assert.ok(typeof fullAck.fixtureHash === 'string' && fullAck.fixtureHash.length > 0, 'Positive ACK must be bound to fixtureHash');

  const zone = env.getVerifiedBankZone();
  assert.ok(zone);
  assert.equal(zone.fixtureHash, fullAck.fixtureHash);

  // All 20 stalls and 3 boards are authorized
  for (const s of stalls20) {
    const block = { location: { x: origin.x + s.x, y: origin.y + s.y, z: origin.z + s.z }, dimension: { id: 'minecraft:overworld' }, typeId: s.typeId };
    assert.equal(env.isAuthorizedBankFixtureBlock(block, bankClaim), true);
  }
  for (const bo of boards3) {
    const block = { location: { x: origin.x + bo.x, y: origin.y + bo.y, z: origin.z + bo.z }, dimension: { id: 'minecraft:overworld' }, typeId: bo.typeId };
    assert.equal(env.isAuthorizedBankFixtureBlock(block, bankClaim), true);
  }

  // Unauthorized block is denied
  const unauthBlock = { location: { x: origin.x + 10, y: origin.y + 1, z: origin.z + 10 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:market_stall' };
  assert.equal(env.isAuthorizedBankFixtureBlock(unauthBlock, bankClaim), false);

  // Registering a new layout with different hash updates verified zone and invalidates old fixtures
  const newStalls = stalls20.slice(0, 10);
  system.sendScriptEvent('economy:bank_protection', JSON.stringify({
    version: 1,
    zoneId: 'test-zone-valid-full',
    dimension: 'minecraft:overworld',
    bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
    origin,
    createClaim: false,
    fixtures: {
      stalls: newStalls,
      boards: boards3
    }
  }));

  const updatedZone = env.getVerifiedBankZone();
  assert.notEqual(updatedZone.fixtureHash, fullAck.fixtureHash, 'New layout must produce a different fixture hash');
  // Stalls 10-19 are no longer authorized in the new layout
  const removedStall = stalls20[15];
  const removedBlock = { location: { x: origin.x + removedStall.x, y: origin.y + removedStall.y, z: origin.z + removedStall.z }, dimension: { id: 'minecraft:overworld' }, typeId: removedStall.typeId };
  assert.equal(env.isAuthorizedBankFixtureBlock(removedBlock, bankClaim), false, 'Removed stall must fail authorization in updated layout');
});

test('Central Bank Claim - Bounty Board, Map Board, and Lottery Gazebo Fixtures Authorized', () => {
  const { world, system, env, ALL_DATA } = createFullLandClaimEnvironment();
  const bankClaim = {
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 58,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bankClaim);
  const origin = { x: 102, y: 64, z: 102 };
  const visitor = makePlayer('Alex', false);

  const civicBoards = [
    { x: 2, y: 2, z: 22, typeId: 'economy:market_board' },
    { x: 32, y: 2, z: 22, typeId: 'economy:wealth_board' },
    { x: 5, y: 2, z: 14, typeId: 'economy:job_board' },              // Bounty Board
    { x: 16, y: 2, z: 16, typeId: 'economy:lottery_terminal' },       // Lottery Gazebo Terminal
    { x: 20, y: 2, z: 25, typeId: 'minecraft:cartography_table' },   // Map Board Cartography Table
    { x: 20, y: 3, z: 25, typeId: 'minecraft:frame' },               // Map Board Item Frame
    { x: 21, y: 3, z: 25, typeId: 'minecraft:glow_frame' },          // Map Board Glow Frame
    { x: 5, y: 2, z: 15, typeId: 'minecraft:lectern' },              // Bounty Monument Lectern
  ];

  system.sendScriptEvent('economy:bank_protection', JSON.stringify({
    version: 1,
    zoneId: 'test-civic-fixtures-auth',
    dimension: 'minecraft:overworld',
    bounds: { min: { x: 100, y: 58, z: 100 }, max: { x: 136, y: 98, z: 140 } },
    origin,
    createClaim: false,
    fixtures: {
      stalls: [{ x: 3, y: 1, z: 15, typeId: 'economy:market_stall' }],
      boards: civicBoards
    }
  }));

  const ack = JSON.parse(system.sentScriptEvents[system.sentScriptEvents.length - 1].message);
  assert.equal(ack.ready, true, 'Registration with expanded civic boards must yield positive ACK');

  // Verify each registered board allows interaction through without cancellation
  for (const bo of civicBoards) {
    const ev = {
      player: visitor,
      block: { location: { x: origin.x + bo.x, y: origin.y + bo.y, z: origin.z + bo.z }, dimension: { id: 'minecraft:overworld' }, typeId: bo.typeId },
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.fire(ev);
    assert.equal(ev.cancel, false, `Interaction with registered ${bo.typeId} must be permitted`);
  }

  // Rogue lottery terminal at unauthorized coordinate is cancelled
  const rogueLotteryEv = {
    player: visitor,
    block: { location: { x: origin.x + 10, y: origin.y + 2, z: origin.z + 10 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:lottery_terminal' },
    cancel: false
  };
  world.beforeEvents.playerInteractWithBlock.fire(rogueLotteryEv);
  assert.equal(rogueLotteryEv.cancel, true, 'Rogue lottery terminal must be cancelled');

  // Rogue map cartography table at unauthorized coordinate is cancelled
  const rogueMapEv = {
    player: visitor,
    block: { location: { x: origin.x + 10, y: origin.y + 2, z: origin.z + 10 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:cartography_table' },
    cancel: false
  };
  world.beforeEvents.playerInteractWithBlock.fire(rogueMapEv);
  assert.equal(rogueMapEv.cancel, true, 'Rogue cartography table must be cancelled');

  // Ordinary door and buttons in Central Bank are still cancelled
  const doorEv = {
    player: visitor,
    block: { location: { x: origin.x + 16, y: origin.y + 1, z: origin.z + 27 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:birch_door' },
    cancel: false
  };
  world.beforeEvents.playerInteractWithBlock.fire(doorEv);
  assert.equal(doorEv.cancel, true, 'Ordinary door in Central Bank must still be cancelled');
});

test('Dedicated Civic Claims - Lottery Gazebo, Map Board, and Bounty Board Claims', () => {
  const { world, ALL_DATA } = createFullLandClaimEnvironment();
  const visitor = makePlayer('Alex', false);

  // 1. Lottery Gazebo claim
  const gazeboClaim = {
    id: 10,
    owner: 'Server',
    name: 'Lottery Gazebo',
    dimension: 'minecraft:overworld',
    min: { x: 200, z: 200 },
    max: { x: 230, z: 230 },
    baseY: 60,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(gazeboClaim);

  // Lottery terminal interaction permitted
  const termEv = {
    player: visitor,
    block: { location: { x: 215, y: 64, z: 215 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:lottery_terminal' },
    cancel: false
  };
  world.beforeEvents.playerInteractWithBlock.fire(termEv);
  assert.equal(termEv.cancel, false, 'Lottery terminal in Lottery Gazebo claim must be permitted');

  // Ordinary container / block interaction denied
  const chestEv = {
    player: visitor,
    block: { location: { x: 215, y: 64, z: 216 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:chest' },
    cancel: false
  };
  world.beforeEvents.playerInteractWithBlock.fire(chestEv);
  assert.equal(chestEv.cancel, true, 'Chest interaction in Lottery Gazebo claim must be cancelled');

  // Placing blocks in Lottery Gazebo claim denied for non-admin
  const placeEv = {
    player: visitor,
    block: { location: { x: 215, y: 65, z: 215 }, dimension: { id: 'minecraft:overworld' } },
    cancel: false
  };
  world.beforeEvents.playerPlaceBlock.fire(placeEv);
  assert.equal(placeEv.cancel, true, 'Placing block in Lottery Gazebo claim must be cancelled');

  // Breaking blocks in Lottery Gazebo claim denied for non-admin
  const breakEv = {
    player: visitor,
    block: { location: { x: 215, y: 64, z: 215 }, dimension: { id: 'minecraft:overworld' } },
    cancel: false
  };
  world.beforeEvents.playerBreakBlock.fire(breakEv);
  assert.equal(breakEv.cancel, true, 'Breaking block in Lottery Gazebo claim must be cancelled');

  // Prohibited item denied in Lottery Gazebo claim
  const pearlEv = {
    player: visitor,
    block: { location: { x: 215, y: 64, z: 215 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:lottery_terminal' },
    itemStack: { typeId: 'minecraft:ender_pearl' },
    cancel: false
  };
  world.beforeEvents.playerInteractWithBlock.fire(pearlEv);
  assert.equal(pearlEv.cancel, true, 'Ender pearl prohibited in Lottery Gazebo claim');

  // 2. World Map Monument claim
  const mapClaim = {
    id: 11,
    owner: 'Server',
    name: 'World Map Monument',
    dimension: 'minecraft:overworld',
    min: { x: 300, z: 300 },
    max: { x: 315, z: 315 },
    baseY: 60,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(mapClaim);

  // Map frames and cartography table permitted
  for (const mapType of ['minecraft:frame', 'minecraft:glow_frame', 'minecraft:cartography_table']) {
    const ev = {
      player: visitor,
      block: { location: { x: 305, y: 64, z: 305 }, dimension: { id: 'minecraft:overworld' }, typeId: mapType },
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.fire(ev);
    assert.equal(ev.cancel, false, `${mapType} in World Map Monument claim must be permitted`);
  }

  // 3. Bounty Board claim
  const bountyClaim = {
    id: 12,
    owner: 'Server',
    name: 'Bounty Board',
    dimension: 'minecraft:overworld',
    min: { x: 400, z: 400 },
    max: { x: 415, z: 415 },
    baseY: 60,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(bountyClaim);

  // Job board, lectern, and frames permitted
  for (const bType of ['economy:job_board', 'minecraft:lectern', 'minecraft:frame']) {
    const ev = {
      player: visitor,
      block: { location: { x: 405, y: 64, z: 405 }, dimension: { id: 'minecraft:overworld' }, typeId: bType },
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.fire(ev);
    assert.equal(ev.cancel, false, `${bType} in Bounty Board claim must be permitted`);
  }

  // Door in Bounty Board claim cancelled
  const bDoorEv = {
    player: visitor,
    block: { location: { x: 405, y: 64, z: 406 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:iron_door' },
    cancel: false
  };
  world.beforeEvents.playerInteractWithBlock.fire(bDoorEv);
  assert.equal(bDoorEv.cancel, true, 'Door in Bounty Board claim must be cancelled');
});

test('Unified Central Town Civic Zone - Universal Amenity Access & Anti-Griefing Protection', () => {
  const { world, system, ALL_DATA } = createFullLandClaimEnvironment();
  const visitor = makePlayer('Alex', false);
  world.players = [visitor];

  // 1. Create unified Central Town Server claim covering the town center
  const townClaim = {
    id: 100,
    owner: 'Server',
    name: 'Central Town',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 300, z: 300 },
    baseY: 60,
    flags: { interact: true, tnt: false, pvp: false },
    members: [],
    banned: [],
    logs: [],
  };
  ALL_DATA.claims.push(townClaim);

  // 2. Player entry into Central Town triggers entry notice with default protected zone banner
  visitor.location = { x: 182, y: 65, z: 200 };
  for (const interval of system.intervals) {
    interval.fn();
  }
  const hasNotice = visitor.notices.some(n =>
    (typeof n === 'string' && n.includes('Entering \'Central Town\'') && n.includes('Protected Zone')) ||
    (typeof n === 'object' && n.title && n.title.includes('Central Town') && n.subtitle && n.subtitle.includes('Protected Zone'))
  );
  assert.ok(hasNotice, 'Entering Central Town must display on-screen protected zone notification banner');

  // 3. Block breaking is strictly cancelled for non-admins
  const breakEv = {
    player: visitor,
    block: { location: { x: 182, y: 65, z: 200 }, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:quartz_block' },
    cancel: false
  };
  world.beforeEvents.playerBreakBlock.fire(breakEv);
  assert.equal(breakEv.cancel, true, 'Non-admin cannot break blocks in Central Town');

  // 4. Block placing is strictly cancelled for non-admins
  const placeEv = {
    player: visitor,
    block: { location: { x: 182, y: 66, z: 200 }, dimension: { id: 'minecraft:overworld' } },
    cancel: false
  };
  world.beforeEvents.playerPlaceBlock.fire(placeEv);
  assert.equal(placeEv.cancel, true, 'Non-admin cannot place blocks in Central Town');

  // 5. Explosions in Central Town are completely filtered out
  const impactedInside = { x: 182, y: 65, z: 200 };
  const impactedOutside = { x: 50, y: 65, z: 50 };
  let filteredBlocks = null;
  const explosionEv = {
    getImpactedBlocks: () => [
      { location: impactedInside, dimension: { id: 'minecraft:overworld' } },
      { location: impactedOutside, dimension: { id: 'minecraft:overworld' } }
    ],
    setImpactedBlocks: (blocks) => { filteredBlocks = blocks; },
    cancel: false
  };
  world.beforeEvents.explosion.fire(explosionEv);
  assert.ok(filteredBlocks, 'Explosion event must set filtered blocks');
  assert.equal(filteredBlocks.some(b => b.location.x === impactedInside.x && b.location.z === impactedInside.z), false, 'Central Town blocks must be protected from explosion');
  assert.equal(filteredBlocks.some(b => b.location.x === impactedOutside.x && b.location.z === impactedOutside.z), true, 'Outside wilderness blocks remain impacted');

  // 6. Prohibited teleportation and destructive items are cancelled before action
  for (const item of ['minecraft:ender_pearl', 'minecraft:chorus_fruit', 'minecraft:wind_charge', 'minecraft:flint_and_steel', 'minecraft:fire_charge', 'minecraft:lava_bucket']) {
    const itemEv = {
      player: visitor,
      block: { location: { x: 182, y: 65, z: 200 }, dimension: { id: 'minecraft:overworld' }, typeId: 'economy:lottery_terminal' },
      itemStack: { typeId: item },
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.fire(itemEv);
    assert.equal(itemEv.cancel, true, `Prohibited item ${item} must be cancelled in Central Town`);
  }

  // 7. Universal Civic Amenities: all public fixtures in Central Town are interactable
  const civicAmenities = [
    'economy:market_stall',
    'economy:market_board',
    'economy:wealth_board',
    'economy:job_board',
    'economy:lottery_terminal',
    'minecraft:cartography_table',
    'minecraft:frame',
    'minecraft:glow_frame',
    'minecraft:lectern'
  ];

  for (const amenity of civicAmenities) {
    const ev = {
      player: visitor,
      block: { location: { x: 182, y: 65, z: 200 }, dimension: { id: 'minecraft:overworld' }, typeId: amenity },
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.fire(ev);
    assert.equal(ev.cancel, false, `Public amenity ${amenity} must be interactable in Central Town`);
  }

  // 8. Rogue / ordinary unauthorized blocks in Central Town remain protected / disabled
  const unauthorizedBlocks = [
    'minecraft:birch_door',
    'minecraft:iron_door',
    'minecraft:stone_button',
    'minecraft:lever',
    'minecraft:chest',
    'minecraft:hopper',
    'minecraft:dispenser',
    'minecraft:furnace',
    'minecraft:tnt'
  ];

  for (const unauth of unauthorizedBlocks) {
    const ev = {
      player: visitor,
      block: { location: { x: 182, y: 65, z: 200 }, dimension: { id: 'minecraft:overworld' }, typeId: unauth },
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.fire(ev);
    assert.equal(ev.cancel, true, `Unauthorized block ${unauth} must be disabled in Central Town`);
  }

  // 9. LandClaim does not blanket-cancel entity hurt in Central Town (defers to Economy addon combat policy)
  const attacker = makePlayer('Hunter', false);
  const hurtEv = {
    hurtEntity: visitor,
    damageSource: { damagingEntity: attacker },
    cancel: false
  };
  world.beforeEvents.entityHurt.fire(hurtEv);
  assert.equal(hurtEv.cancel, false, 'LandClaim must defer entity hurt in civic zone to Economy addon combat policy');
});


test('native bank operator can inspect containers and edit blocks without a tag',()=>{
 const {world,ALL_DATA}=createFullLandClaimEnvironment();
 ALL_DATA.claims.push({id:500,owner:'Server',name:'Central Bank',dimension:'minecraft:overworld',min:{x:100,z:100},max:{x:136,z:140},baseY:64,flags:{interact:true},members:[],banned:[],logs:[]});
 const operator=makePlayer('NativeOperator');operator.playerPermissionLevel=2;
 const block={location:{x:110,y:70,z:110},dimension:{id:'minecraft:overworld'},typeId:'minecraft:chest'};
 const interact={player:operator,block,cancel:false};world.beforeEvents.playerInteractWithBlock.fire(interact);assert.equal(interact.cancel,false);
 const destroy={player:operator,block,cancel:false};world.beforeEvents.playerBreakBlock.fire(destroy);assert.equal(destroy.cancel,false);
});
test('Central Bank claim entry and exit emit no title, smoke or claim chime',()=>{
 const {world,system,ALL_DATA}=createFullLandClaimEnvironment();
 ALL_DATA.claims.push({id:501,owner:'Server',name:'Central Bank',dimension:'minecraft:overworld',min:{x:100,z:100},max:{x:136,z:140},baseY:64,flags:{interact:true},members:[],banned:[],logs:[]});
 const p=makePlayer('Visitor');let sounds=0,particles=0;p.playSound=()=>sounds++;p.dimension.spawnParticle=()=>particles++;
 world.players=[p];const poll=system.intervals.find(i=>i.ticks===10);assert.ok(poll);poll.fn();poll.fn();p.location={x:-100,y:70,z:-100};poll.fn();
 assert.equal(p.notices.length,0);assert.equal(sounds,0);assert.equal(particles,0);
});

test('trusted civic registration persists manual town and exact child fixture while rejecting player overlap',()=>{
 const {world,system,env,ALL_DATA}=createFullLandClaimEnvironment();
 const town={id:'civic:town',kind:'town',name:'Central Town',dimension:'minecraft:overworld',min:{x:-256,y:-64,z:-256},max:{x:255,y:319,z:255},fixtures:[]};
 const gazebo={id:'civic:gazebo',kind:'gazebo',name:'Lottery Gazebo',dimension:'minecraft:overworld',min:{x:0,y:4,z:0},max:{x:30,y:13,z:30},fixtures:[{x:15,y:4,z:15,typeId:'minecraft:chiseled_quartz_block',service:'lottery'}]};
 const message=JSON.stringify({version:1,zones:[town,gazebo]});
 system.afterEvents.scriptEventReceive.fire({id:'economy:civic_zones',sourceType:'Entity',message});assert.equal(env.ALL_DATA.claims.length,0);
 system.afterEvents.scriptEventReceive.fire({id:'economy:civic_zones',sourceType:'Server',message});
 // Save normalizes/replaces ALL_DATA; use the live DB accessor, not an earlier object snapshot.
 const claim=env.getClaimAt({x:15,y:4,z:15},'minecraft:overworld');assert.equal(claim.name,'Lottery Gazebo');
 const block={location:{x:15,y:4,z:15},dimension:{id:'minecraft:overworld'},typeId:'minecraft:chiseled_quartz_block'};assert.equal(env.isAuthorizedBankFixtureBlock(block,claim),true);assert.equal(env.isAuthorizedBankFixtureBlock({...block,location:{x:16,y:4,z:15}},claim),false);
 assert.equal(env.getClaimAt({x:200,y:4,z:200},'minecraft:overworld').name,'Central Town');
 const generation=world.getDynamicProperty('landClaimData_v4_Final_head');system.afterEvents.scriptEventReceive.fire({id:'economy:civic_zones',sourceType:'Server',message});assert.equal(world.getDynamicProperty('landClaimData_v4_Final_head'),generation);
});

 test('native operators can place and break in private and civic claims; spoofed member stays blocked',()=>{
 for(const name of ['Central Bank','Central Town','Private Home'])for(const op of [false,true]){
 const {world,ALL_DATA}=createFullLandClaimEnvironment();
 ALL_DATA.claims.push({id:900,owner:name==='Private Home'?'Other':'Server',name,dimension:'minecraft:overworld',min:{x:100,z:100},max:{x:136,z:140},baseY:64,flags:{interact:true},members:[],banned:[],logs:[]});
 const player=makePlayer('Builder');player.playerPermissionLevel=op?2:1;player.isOp=()=>true;
 const block={location:{x:110,y:70,z:110},dimension:{id:'minecraft:overworld'},typeId:'minecraft:stone'};
 for(const eventName of ['playerBreakBlock','playerPlaceBlock']){const event={player,block,cancel:false};world.beforeEvents[eventName].fire(event);assert.equal(event.cancel,!op,`${name} ${eventName} realOperator=${op}`);}
 }
 });
