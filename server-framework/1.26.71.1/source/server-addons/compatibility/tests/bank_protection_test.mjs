import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MockWorld,
  MockSystem,
  MockDimension,
  MockBlock,
  MockContainer,
  MockEntity,
  MockItemStack,
  createLandClaimBankModule,
  createGraveBankModule,
} from './bank_test_helpers/bank_harness.mjs';

const VALID_BOUNDS = {
  min: { x: 100, y: 10, z: 100 },
  max: { x: 136, y: 50, z: 140 }, // max.x - min.x = 36, max.z - min.z = 40
};
const VALID_ORIGIN = { x: 102, y: 16, z: 102 };
const VALID_ZONE_ID = 'bank-zone-godseed-001';

// ============================================================================
// PRIORITY 1: FORGERY AND MALFORMED PAYLOAD REJECTION
// ============================================================================

test('Land Claim Bridge rejects forged message sources', (t) => {
  const { db, system } = createLandClaimBankModule();
  db.loadAllData();
  assert.equal(db.isStorageReady(), true);

  const basePayload = JSON.stringify({
    version: 1,
    zoneId: VALID_ZONE_ID,
    dimension: 'minecraft:overworld',
    bounds: VALID_BOUNDS,
    origin: VALID_ORIGIN,
    createClaim: true,
  });

  // 1. sourceType === 'Entity' (e.g. player executing /scriptevent)
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: basePayload,
    sourceType: 'Entity',
    sourceEntity: new MockEntity({ typeId: 'minecraft:player', id: 'player-attacker' }),
    sourceBlock: null,
  });
  assert.equal(db.ALL_DATA.claims.length, 0);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0);

  // 2. sourceType === 'Block'
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: basePayload,
    sourceType: 'Block',
    sourceEntity: null,
    sourceBlock: {},
  });
  assert.equal(db.ALL_DATA.claims.length, 0);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0);

  // 3. sourceType === 'Server' but sourceEntity attached
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: basePayload,
    sourceType: 'Server',
    sourceEntity: new MockEntity({ typeId: 'minecraft:player', id: 'player-attacker' }),
    sourceBlock: null,
  });
  assert.equal(db.ALL_DATA.claims.length, 0);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0);

  // 4. sourceType === 'Server' but sourceBlock attached
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: basePayload,
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: {},
  });
  assert.equal(db.ALL_DATA.claims.length, 0);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0);

  // 5. Wrong event id
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:other_event',
    message: basePayload,
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });
  assert.equal(db.ALL_DATA.claims.length, 0);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0);
});

test('Land Claim Bridge rejects malformed payloads and invalid bounds', (t) => {
  const { db, system } = createLandClaimBankModule();
  db.loadAllData();
  assert.equal(db.isStorageReady(), true);

  const testCases = [
    { name: 'malformed JSON string', msg: 'NOT_VALID_JSON{' },
    {
      name: 'unsupported protocol version 2',
      msg: JSON.stringify({ version: 2, zoneId: VALID_ZONE_ID, dimension: 'minecraft:overworld', bounds: VALID_BOUNDS, createClaim: true }),
    },
    {
      name: 'missing zoneId',
      msg: JSON.stringify({ version: 1, dimension: 'minecraft:overworld', bounds: VALID_BOUNDS, createClaim: true }),
    },
    {
      name: 'non-string zoneId',
      msg: JSON.stringify({ version: 1, zoneId: 12345, dimension: 'minecraft:overworld', bounds: VALID_BOUNDS, createClaim: true }),
    },
    {
      name: 'wrong dimension (nether)',
      msg: JSON.stringify({ version: 1, zoneId: VALID_ZONE_ID, dimension: 'minecraft:the_nether', bounds: VALID_BOUNDS, createClaim: true }),
    },
    {
      name: 'missing bounds min',
      msg: JSON.stringify({ version: 1, zoneId: VALID_ZONE_ID, dimension: 'minecraft:overworld', bounds: { max: VALID_BOUNDS.max }, createClaim: true }),
    },
    {
      name: 'non-integer bounds coordinates',
      msg: JSON.stringify({
        version: 1,
        zoneId: VALID_ZONE_ID,
        dimension: 'minecraft:overworld',
        bounds: { min: { x: 100.5, y: 10, z: 100 }, max: { x: 136.5, y: 50, z: 140 } },
        createClaim: true,
      }),
    },
    {
      name: 'wrong X span (35 instead of 36)',
      msg: JSON.stringify({
        version: 1,
        zoneId: VALID_ZONE_ID,
        dimension: 'minecraft:overworld',
        bounds: { min: { x: 100, y: 10, z: 100 }, max: { x: 135, y: 50, z: 140 } },
        createClaim: true,
      }),
    },
    {
      name: 'wrong Z span (41 instead of 40)',
      msg: JSON.stringify({
        version: 1,
        zoneId: VALID_ZONE_ID,
        dimension: 'minecraft:overworld',
        bounds: { min: { x: 100, y: 10, z: 100 }, max: { x: 136, y: 50, z: 141 } },
        createClaim: true,
      }),
    },
  ];

  for (const tc of testCases) {
    system.afterEvents.scriptEventReceive.fire({
      id: 'economy:bank_protection',
      message: tc.msg,
      sourceType: 'Server',
      sourceEntity: null,
      sourceBlock: null,
    });
    assert.equal(db.ALL_DATA.claims.length, 0, `Failed case: ${tc.name}`);
    assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0, `ACK sent for case: ${tc.name}`);
  }
});

test('DEMONSTRATED DEFECT: Land Claim Bridge fails to validate origin coordinates', (t) => {
  // In the bank protection protocol, bank_protection_bridge.ts transmits state.origin,
  // and vendor grave.js explicitly validates origin and origin.y as safe integers.
  // Land Claim bank-bridge.js line 8 omits origin validation entirely.
  const { db, system } = createLandClaimBankModule();
  db.loadAllData();
  assert.equal(db.isStorageReady(), true);

  const payloadMissingOrigin = JSON.stringify({
    version: 1,
    zoneId: VALID_ZONE_ID,
    dimension: 'minecraft:overworld',
    bounds: VALID_BOUNDS,
    // origin is completely omitted
    createClaim: true,
  });

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: payloadMissingOrigin,
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  // Expected protocol behavior: missing origin must be rejected.
  // Genuine production bug: bank-bridge.js does not check data.origin,
  // so it creates a claim and sends an ACK.
  assert.equal(
    db.ALL_DATA.claims.length,
    0,
    'Vendor bug: Land Claim accepted payload with missing origin and created claim'
  );
  assert.equal(
    system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length,
    0,
    'Vendor bug: Land Claim acknowledged payload with missing origin'
  );
});

test('Grave Bridge rejects forged message sources', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  createGraveBankModule({ world, system });

  const basePayload = JSON.stringify({
    version: 1,
    zoneId: VALID_ZONE_ID,
    dimension: 'minecraft:overworld',
    bounds: VALID_BOUNDS,
    origin: VALID_ORIGIN,
  });

  // 1. sourceType === 'Entity'
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: basePayload,
    sourceType: 'Entity',
    sourceEntity: new MockEntity({ typeId: 'minecraft:player', id: 'player-attacker' }),
    sourceBlock: null,
  });
  assert.equal(world.getDynamicProperty('economy:grave_bank_zone'), undefined);
  assert.equal(world.getDimension('minecraft:overworld').commands.filter(command => command.startsWith('scriptevent economy:bank_protection_ack ') && JSON.parse(command.slice('scriptevent economy:bank_protection_ack '.length)).ready === true).length, 0);

  // 2. sourceType === 'Block'
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: basePayload,
    sourceType: 'Block',
    sourceEntity: null,
    sourceBlock: {},
  });
  assert.equal(world.getDynamicProperty('economy:grave_bank_zone'), undefined);
  assert.equal(world.getDimension('minecraft:overworld').commands.filter(command => command.startsWith('scriptevent economy:bank_protection_ack ') && JSON.parse(command.slice('scriptevent economy:bank_protection_ack '.length)).ready === true).length, 0);

  // 3. sourceEntity present
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: basePayload,
    sourceType: 'Server',
    sourceEntity: new MockEntity({ typeId: 'minecraft:player', id: 'player-attacker' }),
    sourceBlock: null,
  });
  assert.equal(world.getDynamicProperty('economy:grave_bank_zone'), undefined);
  assert.equal(world.getDimension('minecraft:overworld').commands.filter(command => command.startsWith('scriptevent economy:bank_protection_ack ') && JSON.parse(command.slice('scriptevent economy:bank_protection_ack '.length)).ready === true).length, 0);

  // 4. sourceBlock present
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: basePayload,
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: {},
  });
  assert.equal(world.getDynamicProperty('economy:grave_bank_zone'), undefined);
  assert.equal(world.getDimension('minecraft:overworld').commands.filter(command => command.startsWith('scriptevent economy:bank_protection_ack ') && JSON.parse(command.slice('scriptevent economy:bank_protection_ack '.length)).ready === true).length, 0);
});

test('Grave Bridge rejects malformed payloads and invalid bounds/origin', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  createGraveBankModule({ world, system });

  const invalidPayloads = [
    'MALFORMED_JSON_STRING',
    JSON.stringify({ version: 2, zoneId: VALID_ZONE_ID, dimension: 'minecraft:overworld', bounds: VALID_BOUNDS, origin: VALID_ORIGIN }),
    JSON.stringify({ version: 1, zoneId: 999, dimension: 'minecraft:overworld', bounds: VALID_BOUNDS, origin: VALID_ORIGIN }),
    JSON.stringify({ version: 1, zoneId: VALID_ZONE_ID, dimension: 'minecraft:the_end', bounds: VALID_BOUNDS, origin: VALID_ORIGIN }),
    JSON.stringify({ version: 1, zoneId: VALID_ZONE_ID, dimension: 'minecraft:overworld', bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 30, y: 10, z: 30 } }, origin: VALID_ORIGIN }),
    JSON.stringify({ version: 1, zoneId: VALID_ZONE_ID, dimension: 'minecraft:overworld', bounds: VALID_BOUNDS }), // missing origin
    JSON.stringify({ version: 1, zoneId: VALID_ZONE_ID, dimension: 'minecraft:overworld', bounds: VALID_BOUNDS, origin: { x: 100, y: 'ten', z: 100 } }), // invalid origin.y
  ];

  for (const payload of invalidPayloads) {
    system.afterEvents.scriptEventReceive.fire({
      id: 'economy:bank_protection',
      message: payload,
      sourceType: 'Server',
      sourceEntity: null,
      sourceBlock: null,
    });
    assert.equal(world.getDynamicProperty('economy:grave_bank_zone'), undefined);
    assert.equal(world.getDimension('minecraft:overworld').commands.filter(command => command.startsWith('scriptevent economy:bank_protection_ack ') && JSON.parse(command.slice('scriptevent economy:bank_protection_ack '.length)).ready === true).length, 0);
  }
});

// ============================================================================
// PRIORITY 2: LAND CLAIM PROTECTION & STORAGE INVARIANTS
// ============================================================================

test('Land Claim Bridge requires explicit createClaim flag to generate Server claim', (t) => {
  const { db, system } = createLandClaimBankModule();
  db.loadAllData();
  assert.equal(db.isStorageReady(), true);

  // Heartbeat without createClaim: true
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
      createClaim: false,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  assert.equal(db.ALL_DATA.claims.length, 0);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0);
});

test('Land Claim Bridge requires ready storage before creating claim', (t) => {
  const { db, system } = createLandClaimBankModule();
  // Do NOT call db.loadAllData() -> storage is not ready!
  assert.equal(db.isStorageReady(), false);

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
      createClaim: true,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  assert.equal(db.ALL_DATA.claims.length, 0);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0);
});

test('Land Claim Bridge creates Server bank claim when valid and ready, with required flags', (t) => {
  const { db, system, world } = createLandClaimBankModule();
  db.loadAllData();
  assert.equal(db.isStorageReady(), true);

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
      createClaim: true,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  // Verify created claim record
  assert.equal(db.ALL_DATA.claims.length, 1);
  const claim = db.ALL_DATA.claims[0];
  assert.equal(claim.owner, 'Server');
  assert.equal(claim.name, 'Central Bank');
  assert.equal(claim.dimension, 'minecraft:overworld');
  assert.equal(claim.min.x, 100);
  assert.equal(claim.min.z, 100);
  assert.equal(claim.max.x, 136);
  assert.equal(claim.max.z, 140);
  assert.equal(claim.baseY, 10);

  // Protection flags
  assert.equal(claim.flags.interact, true, 'Interact flag must be true for public stall and bank UI');
  assert.equal(claim.flags.tnt, false, 'TNT flag must be false to protect bank stockroom');
  assert.equal(claim.flags.pvp, false, 'PvP flag must be false in Central Bank');

  // Persistence verified
  const headRaw = world.getDynamicProperty('landclaim_data_head');
  assert.ok(headRaw, 'Claim snapshot must be persisted to dynamic properties');

  // Acknowledgement verified
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 1);
  const ack = JSON.parse(system.sentScriptEvents[0].message);
  assert.deepEqual(ack, {
    version: 1,
    zoneId: VALID_ZONE_ID,
    addon: 'landclaim',
    ready: true,
  });
});

test('Land Claim Bridge reuses adequate existing Server claim without duplication', (t) => {
  const { db, system } = createLandClaimBankModule();
  db.loadAllData();

  // Pre-seed an adequate Server claim covering the bank volume
  db.ALL_DATA.claims.push({
    id: 10,
    owner: 'Server',
    name: 'Existing Central Bank Claim',
    dimension: 'minecraft:overworld',
    min: { x: 90, z: 90 }, // wider than bank bounds
    max: { x: 150, z: 150 },
    baseY: 5,
    flags: { interact: true, tnt: false, pvp: false },
    welcomeMessage: 'Welcome to Central Bank',
    members: [],
    banned: [],
    visitors: [],
    logs: [],
    upvotes: [],
    downvotes: [],
  });
  db.saveAllData();
  assert.equal(db.ALL_DATA.claims.length, 1);

  // Send protection heartbeat (createClaim: false)
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
      createClaim: false,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  // Reuses existing claim without adding a new one
  assert.equal(db.ALL_DATA.claims.length, 1);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 1);
  const ack = JSON.parse(system.sentScriptEvents[0].message);
  assert.equal(ack.ready, true);
});

test('Land Claim Bridge rejects player claim overlaps without modifying player claims', (t) => {
  const { db, system } = createLandClaimBankModule();
  db.loadAllData();

  // Pre-existing player claim overlapping with bank bounds
  const playerClaim = {
    id: 'player_outpost_1',
    owner: 'player-steve',
    name: "Steve's Homestead",
    dimension: 'minecraft:overworld',
    min: { x: 110, z: 110 },
    max: { x: 120, z: 120 },
    baseY: 15,
    flags: { interact: false, tnt: false, pvp: true },
    welcomeMessage: 'Private property!',
    members: ['player-alex'],
    banned: [],
    visitors: [],
    logs: [],
    upvotes: [],
    downvotes: [],
  };
  db.ALL_DATA.claims.push(playerClaim);
  db.saveAllData();

  // Economy sends request to create claim over this region
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
      createClaim: true,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  // No bank claim created; player claim MUST be completely unchanged
  assert.equal(db.ALL_DATA.claims.length, 1);
  assert.deepEqual(db.ALL_DATA.claims[0], playerClaim);
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0, 'No ACK must be sent when player claims overlap');
});

test('Land Claim Bridge refuses acknowledgement if existing claim has invalid flags', (t) => {
  const { db, system } = createLandClaimBankModule();
  db.loadAllData();

  // Server claim exists, but tnt: true (unsafe for bank inventory)
  db.ALL_DATA.claims.push({
    id: 1,
    owner: 'Server',
    name: 'Central Bank',
    dimension: 'minecraft:overworld',
    min: { x: 100, z: 100 },
    max: { x: 136, z: 140 },
    baseY: 10,
    flags: { interact: true, tnt: true, pvp: false }, // TNT enabled!
  });
  db.saveAllData();

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
      createClaim: false,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0, 'Must NOT acknowledge when TNT flag is true');
});

test('DEMONSTRATED DEFECT: Positive acknowledgement on repeated heartbeat after failed save', (t) => {
  // Requirement in TASK.md:
  // "No positive acknowledgement after a failed save, including a repeated heartbeat after that failure."
  //
  // In bank-bridge.js lines 14-15:
  //   ALL_DATA.claims.push(claim);
  //   if(!saveAllData())return;
  //
  // When saveAllData() fails:
  // 1. claim is ALREADY in ALL_DATA.claims in memory.
  // 2. On heartbeat 1, saveAllData() returns false, returning before sending ACK.
  // 3. BUT on heartbeat 2 (repeated heartbeat), line 10 finds the unsaved claim in ALL_DATA.claims!
  //    Line 11 is skipped, line 17 passes, and line 18 sends POSITIVE ACK!
  // 4. The server/world now falsely acknowledges bank protection even though the claim was never saved!
  const world = new MockWorld();
  const system = new MockSystem();
  const { db } = createLandClaimBankModule({ world, system });
  db.loadAllData();
  assert.equal(db.isStorageReady(), true);

  // Trigger a failure on saveAllData() by simulating a property write failure
  world.failNextDynamicPropertySet = true;

  const heartbeatMessage = JSON.stringify({
    version: 1,
    zoneId: VALID_ZONE_ID,
    dimension: 'minecraft:overworld',
    bounds: VALID_BOUNDS,
    origin: VALID_ORIGIN,
    createClaim: true,
  });

  // Heartbeat 1: save fails
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: heartbeatMessage,
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });
  assert.equal(system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length, 0, 'First heartbeat after failed save sent no ack');

  // Allow storage writes again (simulating transient write recovery or storage ready)
  world.failNextDynamicPropertySet = false;

  // Heartbeat 2: repeated heartbeat
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: heartbeatMessage,
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  // Expected behavior (enforced by TASK.md):
  // "No positive acknowledgement after a failed save, including a repeated heartbeat after that failure."
  // The unsaved claim should NOT have stayed in memory, and NO positive ACK should be sent.
  // Genuine production bug: bank-bridge.js sends positive ACK on heartbeat 2!
  assert.equal(
    system.sentScriptEvents.filter(e => JSON.parse(e.message).ready === true).length,
    0,
    'Vendor bug: bank-bridge.js sent positive ACK on repeated heartbeat after failed save'
  );
  assert.equal(db.isStorageReady(), false, 'Failed persistence must keep the claim database frozen');
});

// ============================================================================
// PRIORITY 3: GRAVE EXCLUSION PERSISTENCE & BANK CHEST PRESERVATION
// ============================================================================

test('Grave Bridge refuses acknowledgement if dynamic property persistence fails', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  createGraveBankModule({ world, system });

  // Simulate dynamic property failure
  world.failNextDynamicPropertySet = true;

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  // In-memory zone must not be active, and no ack command sent
  assert.equal(world.getDynamicProperty('economy:grave_bank_zone'), undefined);
  assert.equal(world.getDimension('minecraft:overworld').commands.filter(command => command.startsWith('scriptevent economy:bank_protection_ack ') && JSON.parse(command.slice('scriptevent economy:bank_protection_ack '.length)).ready === true).length, 0);
});

test('Grave Bridge persists exclusion zone and retains guard across reloads', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  const mod1 = createGraveBankModule({ world, system });

  // Register bank zone
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  const savedProp = world.getDynamicProperty('economy:grave_bank_zone');
  assert.ok(savedProp, 'Dynamic property economy:grave_bank_zone must be persisted');

  // Simulate server / module reload with new fresh module instance sharing world
  const mod2 = createGraveBankModule({ world, system });
  const overworld = world.getDimension('minecraft:overworld');

  // Verify insideBank retains bank protection across reloads
  assert.equal(
    mod2.insideBank(overworld, { x: 105, y: 20, z: 105 }),
    true,
    'Coords inside bank must remain protected after reload'
  );
  assert.equal(
    mod2.insideBank(overworld, { x: 90, y: 20, z: 90 }),
    false,
    'Coords outside bank must remain unprotected after reload'
  );
});

test('Grave bridge emits the protection ACK using the pinned 1.13 command API', (t) => {
  // Protocol specification:
  // economy/bank_protection_bridge.ts listens on system.afterEvents.scriptEventReceive
  // for sourceType === ScriptEventSource.Server (or 'Server').
  // landclaim/bank-bridge.js uses system.sendScriptEvent('economy:bank_protection_ack', ...).
  // vendor grave.js line 37 executes:
  //   world.getDimension('minecraft:overworld').runCommand('scriptevent economy:bank_protection_ack ' + ...)
  // This fails to invoke system.sendScriptEvent directly, relying on command subsystem string execution.
  const world = new MockWorld();
  const system = new MockSystem();
  createGraveBankModule({ world, system });

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  // Expected: script event sent via system.sendScriptEvent so bank_protection_bridge.ts receives it
  // Genuine production bug: system.sendScriptEvent was NOT called; grave.js used dimension.runCommand
  assert.ok(
    world.getDimension('minecraft:overworld').commands.some(command => command.startsWith('scriptevent economy:bank_protection_ack ') && JSON.parse(command.slice('scriptevent economy:bank_protection_ack '.length)).ready === true),
    'Legacy grave API must emit a valid acknowledgement command; engine sourceType qualification remains required'
  );
});

test('Death at bank storage leaves native chest and its inventory intact; moves player items to external grave', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  const graveMod = createGraveBankModule({ world, system });

  // 1. Register bank zone
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  const overworld = world.getDimension('minecraft:overworld');

  // 2. Set up native chest in upstairs stockroom at (105, 20, 105)
  const chestBlock = overworld.getBlock({ x: 105, y: 20, z: 105 });
  chestBlock.typeId = 'minecraft:chest';
  chestBlock.container = new MockContainer(54);
  for (let slot = 0; slot < 54; slot++) {
    chestBlock.container.setItem(slot, new MockItemStack('minecraft:diamond_block', 64));
  }

  // 3. Provide a safe external location candidate outside the bank
  // safeBankGraveLocation checks [min.x - 2, cz + d] = [98, 120 + 0]
  // y = origin.y + 1 + dy = 10 + 1 + 0 = 11
  const extFloor = overworld.getBlock({ x: 98, y: 10, z: 120 });
  extFloor.typeId = 'minecraft:stone'; // solid floor
  const extBody = overworld.getBlock({ x: 98, y: 11, z: 120 });
  extBody.typeId = 'minecraft:air'; // air
  const extHead = overworld.getBlock({ x: 98, y: 12, z: 120 });
  extHead.typeId = 'minecraft:air'; // air

  // 4. Create player dying inside bank right on the chest
  const player = new MockEntity({
    typeId: 'minecraft:player',
    id: 'player-steve',
    name: 'Steve',
    location: { x: 105.5, y: 20, z: 105.5 },
    dimension: overworld,
  });
  player.levels = 15;
  player.inventory.setItem(0, new MockItemStack('minecraft:netherite_sword', 1));
  player.inventory.setItem(1, new MockItemStack('minecraft:golden_apple', 16));
  player.inventory.setItem(2, new MockItemStack('effect99:key', 1));
  player.equippable.setEquipment('Head', new MockItemStack('minecraft:diamond_helmet', 1));

  // 5. Fire death event
  graveMod.entityDieSignal.fire({ deadEntity: player });

  // Assertion 1: Bank chest MUST be untouched!
  assert.equal(chestBlock.typeId, 'minecraft:chest', 'Bank chest block must not be replaced');
  assert.equal(chestBlock.container.getItem(0)?.typeId, 'minecraft:diamond_block', 'Bank chest item 0 intact');
  assert.equal(chestBlock.container.getItem(53)?.typeId, 'minecraft:diamond_block', 'Bank chest item 53 intact');
  assert.equal(chestBlock.container.getItem(0)?.amount, 64, 'Bank chest inventory count intact');

  // Assertion 2: Player's items moved to grave outside the bank
  const gravesOutside = overworld.entities.filter((e) => e.typeId === 'entity:grave_inventory');
  assert.equal(gravesOutside.length, 1, 'Exactly one grave entity spawned');
  const grave = gravesOutside[0];

  assert.equal(grave.location.x, 98.5, 'Grave spawned outside bank X');
  assert.equal(grave.location.y, 11, 'Grave spawned outside bank Y');
  assert.equal(grave.location.z, 120.5, 'Grave spawned outside bank Z');
  assert.ok(grave.hasTag('player-steve'), 'Grave tagged with player id');

  // Player items inside grave inventory
  assert.equal(grave.inventory.getItem(0)?.typeId, 'minecraft:netherite_sword');
  assert.equal(grave.inventory.getItem(1)?.typeId, 'minecraft:golden_apple');
  assert.equal(grave.inventory.getItem(37)?.typeId, 'minecraft:diamond_helmet');

  // Grave block placed at safe exterior location
  assert.ok(extBody.typeId.startsWith('effect99:'), 'Grave block placed at exterior location');

  // Existing Economy-issued key stays with the player
  const playerKey = player.inventory.getItem(2);
  assert.equal(playerKey?.typeId, 'effect99:key');
  assert.equal(playerKey.lockMode, 'inventory');
  assert.equal(playerKey.keepOnDeath, true);
});

// ============================================================================
// PRIORITY 4: DELAYED GRAVE PLACEMENT & SAFE RETRY INVARIANTS
// ============================================================================

test('Death with no safe location preserves items in pending grave without overwriting bank blocks', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  const graveMod = createGraveBankModule({ world, system });

  // Register bank zone
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  const overworld = world.getDimension('minecraft:overworld');

  // Setup chest at (105, 20, 105)
  const chestBlock = overworld.getBlock({ x: 105, y: 20, z: 105 });
  chestBlock.typeId = 'minecraft:chest';
  chestBlock.container = new MockContainer(54);
  chestBlock.container.setItem(0, new MockItemStack('minecraft:emerald_block', 64));

  // Ensure NO safe exterior candidates exist: set all exterior candidates to solid stone
  for (const d of [0, 2, -2, 4, -4]) {
    for (const [x, z] of [
      [VALID_BOUNDS.min.x - 2, 120 + d],
      [VALID_BOUNDS.max.x + 2, 120 + d],
      [118 + d, VALID_BOUNDS.min.z - 2],
      [118 + d, VALID_BOUNDS.max.z + 2],
    ]) {
      for (const dy of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8]) {
        const b = overworld.getBlock({ x: x + 0.5, y: VALID_ORIGIN.y + 1 + dy, z: z + 0.5 });
        b.typeId = 'minecraft:bedrock'; // non-air -> cannot place
      }
    }
  }

  // Player dies at bank chest
  const player = new MockEntity({
    typeId: 'minecraft:player',
    id: 'player-alex',
    name: 'Alex',
    location: { x: 105.5, y: 20, z: 105.5 },
    dimension: overworld,
  });
  player.inventory.setItem(0, new MockItemStack('minecraft:bow', 1));
  graveMod.entityDieSignal.fire({ deadEntity: player });

  // Chest must be 100% intact!
  assert.equal(chestBlock.typeId, 'minecraft:chest', 'Bank chest must not be replaced');
  assert.equal(chestBlock.container.getItem(0)?.typeId, 'minecraft:emerald_block');

  // Grave entity spawned with bank_placement_pending: true
  const pendingGraves = overworld.entities.filter((e) => e.typeId === 'entity:grave_inventory');
  assert.equal(pendingGraves.length, 1);
  const pendingGrave = pendingGraves[0];

  assert.equal(pendingGrave.getDynamicProperty('bank_placement_pending'), true);
  assert.equal(pendingGrave.inventory.getItem(0)?.typeId, 'minecraft:bow');

  // Block at chest position was NOT converted to a grave block
  assert.equal(chestBlock.typeId, 'minecraft:chest');
});

test('Queued grave:model and grave:immovable callbacks refuse execution while pending inside bank', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  createGraveBankModule({ world, system });

  // Register bank zone
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  const overworld = world.getDimension('minecraft:overworld');
  const chestBlock = overworld.getBlock({ x: 105, y: 20, z: 105 });
  chestBlock.typeId = 'minecraft:chest';

  const pendingGrave = overworld.spawnEntity('entity:grave_inventory', { x: 105.5, y: 20, z: 105.5 });
  pendingGrave.setDynamicProperty('bank_placement_pending', true);
  pendingGrave.setProperty('grave:model', 1);

  // 1. Fire grave:model while pending inside bank
  system.afterEvents.scriptEventReceive.fire({
    id: 'grave:model',
    sourceEntity: pendingGrave,
    sourceType: 'Entity',
  });
  // Must NOT run setblock command to replace the chest!
  assert.equal(pendingGrave.commands.length, 0, 'Must NOT run setblock while pending');
  assert.equal(chestBlock.typeId, 'minecraft:chest', 'Chest remains intact');

  // 2. Fire grave:immovable while pending inside bank
  system.afterEvents.scriptEventReceive.fire({
    id: 'grave:immovable',
    sourceEntity: pendingGrave,
    sourceType: 'Entity',
  });
  // Must NOT teleport or modify coords
  assert.equal(pendingGrave.teleportCalls.length, 0, 'Must NOT teleport while pending');
});

test('Interrupted placement preserves real items and pending marker for subsequent retry', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  createGraveBankModule({ world, system });

  // Register bank zone
  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  const overworld = world.getDimension('minecraft:overworld');
  const pendingGrave = overworld.spawnEntity('entity:grave_inventory', { x: 105.5, y: 20, z: 105.5 });
  pendingGrave.setDynamicProperty('bank_placement_pending', true);
  pendingGrave.setProperty('grave:model', 1);
  pendingGrave.inventory.setItem(0, new MockItemStack('minecraft:elytra', 1));

  // Set candidate location as unloaded (simulating terrain unloaded during setBlockType)
  overworld.unloadedChunks.add('98,11,120');

  // Trigger retry interval callback
  const retryInterval = system.intervals.find((i) => i.ticks === 20);
  assert.ok(retryInterval, '20-tick retry interval must be registered');

  retryInterval.fn();

  // Placement threw on unloaded chunk:
  // Must NOT clear bank_placement_pending!
  assert.equal(
    pendingGrave.getDynamicProperty('bank_placement_pending'),
    true,
    'Must remain pending when setBlockType fails'
  );
  // Items must not be lost
  assert.equal(pendingGrave.inventory.getItem(0)?.typeId, 'minecraft:elytra');

  // Now terrain loads (chunk becomes available)
  overworld.unloadedChunks.delete('98,11,120');
  const floor = overworld.getBlock({ x: 98, y: 10, z: 120 });
  floor.typeId = 'minecraft:stone';
  const body = overworld.getBlock({ x: 98, y: 11, z: 120 });
  body.typeId = 'minecraft:air';
  const head = overworld.getBlock({ x: 98, y: 12, z: 120 });
  head.typeId = 'minecraft:air';

  // Run next retry tick
  retryInterval.fn();

  // Retry completes successfully:
  assert.equal(pendingGrave.getDynamicProperty('bank_placement_pending'), undefined);
  assert.equal(pendingGrave.location.x, 98.5);
  assert.equal(body.typeId, 'effect99:wooden_grave');
  assert.equal(pendingGrave.inventory.getItem(0)?.typeId, 'minecraft:elytra');
});

test('DEMONSTRATED DEFECT: Retried grave block fails to set block:destructible permutation state', (t) => {
  // In normal death (entityDie line 307):
  //   block.setPermutation(perm.withState("block:destructible", 1))
  // In repair callback (line 162):
  //   setblock ~ ~ ~ ... ["block:destructible"=1]
  //
  // In delayed retry (system.runInterval line 51):
  //   dimension.setBlockType(target, graves[grave.getProperty('grave:model')]);
  //
  // Defect: It calls setBlockType, but NEVER sets block:destructible to 1!
  // Consequence: When the entity is unloaded or unavailable:
  //   world.beforeEvents.playerBreakBlock checks:
  //     protectedGrave = graveInventories(event.block).length > 0 ||
  //                      event.block.permutation.getState("block:destructible") === 1
  //   Because destructible is not 1, mining is NOT cancelled! Anyone can break the retried grave!
  //   breakGrave treats it as "§7There are no stored items in this decorative gravestone."!
  const world = new MockWorld();
  const system = new MockSystem();
  createGraveBankModule({ world, system });

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  const overworld = world.getDimension('minecraft:overworld');

  // Provide safe candidate outside bank
  const floor = overworld.getBlock({ x: 98, y: 10, z: 120 });
  floor.typeId = 'minecraft:stone';
  const body = overworld.getBlock({ x: 98, y: 11, z: 120 });
  body.typeId = 'minecraft:air';
  const head = overworld.getBlock({ x: 98, y: 12, z: 120 });
  head.typeId = 'minecraft:air';

  const pendingGrave = overworld.spawnEntity('entity:grave_inventory', { x: 105.5, y: 20, z: 105.5 });
  pendingGrave.setDynamicProperty('bank_placement_pending', true);
  pendingGrave.setProperty('grave:model', 1);

  // Trigger retry placement
  const retryInterval = system.intervals.find((i) => i.ticks === 20);
  retryInterval.fn();

  assert.equal(body.typeId, 'effect99:wooden_grave');

  // Expected: block:destructible state must be 1 on placed grave blocks
  // Genuine production bug: grave.js line 51 did not set destructible state
  assert.equal(
    body.permutation.getState('block:destructible'),
    1,
    'Vendor bug: retried grave block omitted block:destructible=1 state'
  );
});

test('Multiple deaths during safe-terrain outage retry into distinct grave locations without collisions', (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  const graveMod = createGraveBankModule({ world, system });

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  const overworld = world.getDimension('minecraft:overworld');

  // Setup chest
  const chestBlock = overworld.getBlock({ x: 105, y: 20, z: 105 });
  chestBlock.typeId = 'minecraft:chest';

  // Initially block all exterior spots
  for (const d of [0, 2, -2, 4, -4]) {
    for (const [x, z] of [
      [VALID_BOUNDS.min.x - 2, 120 + d],
      [VALID_BOUNDS.max.x + 2, 120 + d],
      [118 + d, VALID_BOUNDS.min.z - 2],
      [118 + d, VALID_BOUNDS.max.z + 2],
    ]) {
      for (const dy of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8]) {
        overworld.getBlock({ x: x + 0.5, y: VALID_ORIGIN.y + 1 + dy, z: z + 0.5 }).typeId = 'minecraft:obsidian';
      }
    }
  }

  // Player 1 (Steve) dies
  const steve = new MockEntity({ typeId: 'minecraft:player', id: 'player-steve', name: 'Steve', location: { x: 105.5, y: 20, z: 105.5 }, dimension: overworld });
  steve.inventory.setItem(0, new MockItemStack('minecraft:iron_sword', 1));
  graveMod.entityDieSignal.fire({ deadEntity: steve });

  // Player 2 (Alex) dies
  const alex = new MockEntity({ typeId: 'minecraft:player', id: 'player-alex', name: 'Alex', location: { x: 105.5, y: 20, z: 105.5 }, dimension: overworld });
  alex.inventory.setItem(0, new MockItemStack('minecraft:diamond_pickaxe', 1));
  graveMod.entityDieSignal.fire({ deadEntity: alex });

  assert.equal(overworld.entities.filter((e) => e.getDynamicProperty('bank_placement_pending')).length, 2);

  // Now clear two exterior spots: spot 1 (d=0) and spot 2 (d=2)
  for (const [cz, dy] of [[120, 0], [122, 0]]) {
    overworld.getBlock({ x: 98, y: 10 + dy, z: cz }).typeId = 'minecraft:stone';
    overworld.getBlock({ x: 98, y: 11 + dy, z: cz }).typeId = 'minecraft:air';
    overworld.getBlock({ x: 98, y: 12 + dy, z: cz }).typeId = 'minecraft:air';
  }

  // Run retry interval
  const retryInterval = system.intervals.find((i) => i.ticks === 20);
  retryInterval.fn();

  const graves = overworld.entities.filter((e) => e.typeId === 'entity:grave_inventory');
  assert.equal(graves.length, 2);

  // Graves must occupy distinct coordinates
  const loc1 = graves[0].location;
  const loc2 = graves[1].location;
  assert.notDeepEqual(loc1, loc2, 'Graves must not occupy the same coordinates');

  // Both pending markers cleared
  assert.equal(graves[0].getDynamicProperty('bank_placement_pending'), undefined);
  assert.equal(graves[1].getDynamicProperty('bank_placement_pending'), undefined);

  // Both player inventories intact
  const items = graves.map((g) => g.inventory.getItem(0)?.typeId).sort();
  assert.deepEqual(items, ['minecraft:diamond_pickaxe', 'minecraft:iron_sword']);
});

// ============================================================================
// PRIORITY 5: OWNER-ONLY RECOVERY & REUSABLE KEY BEHAVIOR PRESERVED
// ============================================================================

test('Owner retrieves retried grave directly into inventory outside bank; stranger is denied', async (t) => {
  const world = new MockWorld();
  const system = new MockSystem();
  const graveMod = createGraveBankModule({ world, system });

  system.afterEvents.scriptEventReceive.fire({
    id: 'economy:bank_protection',
    message: JSON.stringify({
      version: 1,
      zoneId: VALID_ZONE_ID,
      dimension: 'minecraft:overworld',
      bounds: VALID_BOUNDS,
      origin: VALID_ORIGIN,
    }),
    sourceType: 'Server',
    sourceEntity: null,
    sourceBlock: null,
  });

  const overworld = world.getDimension('minecraft:overworld');

  // Setup exterior safe location
  overworld.getBlock({ x: 98, y: 10, z: 120 }).typeId = 'minecraft:stone';
  const graveBlock = overworld.getBlock({ x: 98, y: 11, z: 120 });
  graveBlock.typeId = 'minecraft:air';
  overworld.getBlock({ x: 98, y: 12, z: 120 }).typeId = 'minecraft:air';

  const player = new MockEntity({
    typeId: 'minecraft:player',
    id: 'player-owner',
    name: 'OwnerPlayer',
    location: { x: 105.5, y: 20, z: 105.5 },
    dimension: overworld,
  });
  player.inventory.setItem(0, new MockItemStack('minecraft:beacon', 1));
  player.inventory.setItem(1, new MockItemStack('effect99:key', 1));

  graveMod.entityDieSignal.fire({ deadEntity: player });

  assert.ok(graveBlock.typeId.startsWith('effect99:'));
  const graveEntity = overworld.getEntitiesAtBlockLocation({ x: 98, y: 11, z: 120 })[0];
  assert.ok(graveEntity);

  // Stranger attempts retrieval with key
  const stranger = new MockEntity({
    typeId: 'minecraft:player',
    id: 'player-stranger',
    name: 'Stranger',
    location: { x: 98, y: 11, z: 120 },
    dimension: overworld,
  });
  stranger.inventory.setItem(0, new MockItemStack('effect99:key', 1));

  graveMod.breakGrave(stranger, graveBlock);
  assert.equal(stranger.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');
  assert.ok(graveBlock.typeId.startsWith('effect99:'), 'Grave block must remain intact after stranger access');
  assert.equal(graveEntity.triggeredEvents.length, 0, 'No spawn_item event triggered for stranger');

  // Owner retrieves with key
  const ownerKey = player.inventory.getItem(1);
  assert.equal(ownerKey?.typeId, 'effect99:key');
  player.selectedSlotIndex=1;

  player.location={x:98.5,y:11,z:120.5};
  await graveMod.breakGrave(player, graveBlock);
  assert.equal(graveBlock.typeId, 'minecraft:air', 'Grave block removed upon owner retrieval');
  assert.equal(graveEntity.triggeredEvents.includes('spawn_item'),false,'Direct recovery must never release ground items');
  assert.ok([...player.inventory.slots.values()].some(item=>item.typeId==='minecraft:beacon'&&item.amount===1),'Original beacon returned to owner inventory');
  assert.equal(graveEntity.removed,true,'Empty grave entity removed only after collection');
  assert.equal(player.inventory.getItem(1), ownerKey, 'Reusable key kept in inventory');
});


test('Land Claim accepts forty exact storefronts and rejects a forty-first without retaining stale protection',()=>{
 const {db,system}=createLandClaimBankModule();db.loadAllData();
 const stalls=Array.from({length:40},(_,i)=>({x:1+i%10,y:1,z:1+Math.floor(i/10),typeId:'economy:market_stall'}));
 const send=fixtures=>system.afterEvents.scriptEventReceive.fire({id:'economy:bank_protection',sourceType:'Server',sourceEntity:null,sourceBlock:null,message:JSON.stringify({version:1,zoneId:VALID_ZONE_ID,dimension:'minecraft:overworld',bounds:VALID_BOUNDS,origin:VALID_ORIGIN,createClaim:true,fixtures})});
 send({stalls,boards:[]});assert.equal(JSON.parse(system.sentScriptEvents.at(-1).message).ready,true);
 send({stalls:[...stalls,{x:11,y:1,z:1,typeId:'economy:market_stall'}],boards:[]});assert.equal(JSON.parse(system.sentScriptEvents.at(-1).message).ready,false);
});
