import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  world,
  system,
  mockHost,
  PlayerPermissionLevel,
  MockEntity
} from '@minecraft/server';
import { createBankRuntime, type BankState, type BankLayoutConfig } from '../../src/runtime/bank.js';
import { BANK_REGISTRATION_PROPERTY, writeBankRegistration } from '../../src/runtime/bank_registration.js';
import { STANDARD_WALLBOARD_OFFSETS } from '../../src/runtime/bank_access_policy.js';
import { bankZoneId, requestBankProtection, bankProtectionReady, normalizeBankFixtures, invalidateBankProtection } from '../../src/runtime/bank_protection_bridge.js';
import { ScriptEventSource } from '@minecraft/server';

const DIM = 'minecraft:overworld';
const ORIGIN = { x: 500, y: 70, z: 500 };
const BOUNDS = {
  min: { x: ORIGIN.x - 2, y: ORIGIN.y - 4 - 2, z: ORIGIN.z - 2 },
  max: { x: ORIGIN.x + 33 - 1 + 2, y: ORIGIN.y + 32 - 1 + 2, z: ORIGIN.z + 37 - 1 + 2 }
};
const STATE: BankState = {
  cx: ORIGIN.x + 16,
  cz: ORIGIN.z + 18,
  origin: ORIGIN,
  dimension: DIM,
  bounds: BOUNDS
};

const LAYOUT: BankLayoutConfig = {
  layoutVersion: 2,
  staffMinY: 6,
  verified: true,
  name: 'economy:bank_empty',
  structureHash: 'test-hash-protection',
  dimensions: { width: 33, height: 32, length: 37 },
  centroidOffset: { x: 16, y: 0, z: 18 },
  shulkers: [
    { id: 'stall_1', x: 3, y: 1, z: 15, blockType: 'economy:market_stall' },
    { id: 'stall_2', x: 5, y: 1, z: 15, blockType: 'economy:market_stall' }
  ],
  tellers: [
    { typeId: 'economy:teller', x: 16.5, y: 1.0, z: 12.0 }
  ],
  displays: [
    { typeId: 'economy:display', x: 16.5, y: 4.0, z: 18.0 }
  ],
  terminals: [
    { typeId: 'economy:market_board', x: 2, y: 2, z: 22 }
  ]
};

function ensureBeforeEvents() {
  const be = world.beforeEvents as any;
  if (!be.itemUse) {
    be.itemUse = {
      listeners: [] as any[],
      subscribe(fn: any) { this.listeners.push(fn); return fn; },
      trigger(e: any) { for (const fn of this.listeners) fn(e); return e; }
    };
  }
  if (!be.itemUseOn) {
    be.itemUseOn = {
      listeners: [] as any[],
      subscribe(fn: any) { this.listeners.push(fn); return fn; },
      trigger(e: any) { for (const fn of this.listeners) fn(e); return e; }
    };
  }
}

function createTestPlayer(name = 'Alex', isOp = false, pos = { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 }) {
  const p: any = new MockEntity('minecraft:player', pos, world.getDimension(DIM));
  p.name = name;
  p.id = `id_${name}`;
  p.playerPermissionLevel = isOp ? PlayerPermissionLevel.Operator : PlayerPermissionLevel.Member;
  p.messages = [];
  p.sendMessage = (m: string) => p.messages.push(m);
  return p;
}

function setupBankFixture() {
  mockHost.reset();
  invalidateBankProtection(STATE);
  ensureBeforeEvents();
  world.setDynamicProperty('bedrock_econ:bank_state', JSON.stringify(STATE));
  world.setDynamicProperty('bedrock_econ:commissioned', true);
  world.setDynamicProperty('bedrock_econ:maintenance_mode', false);

  // Set solid floor and air blocks for landing
  const landing = { x: ORIGIN.x + 16.5, y: ORIGIN.y + 2, z: ORIGIN.z + 15.5 };
  mockHost.setBlock(DIM, { x: 16 + ORIGIN.x, y: ORIGIN.y + 1, z: 15 + ORIGIN.z }, 'minecraft:stone'); // floor
  mockHost.setBlock(DIM, { x: 16 + ORIGIN.x, y: ORIGIN.y + 2, z: 15 + ORIGIN.z }, 'minecraft:air');   // feet
  mockHost.setBlock(DIM, { x: 16 + ORIGIN.x, y: ORIGIN.y + 3, z: 15 + ORIGIN.z }, 'minecraft:air');   // head
}

describe('Bank Access Guard - 1-Tick Movement Enforcement', () => {
  beforeEach(() => {
    setupBankFixture();
  });

  it('skips registration reads on an empty guard tick and enforces on arrival', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();
    const guard = [...system._intervals.values()][0];
    assert.ok(guard);

    const original = world.getDynamicProperty;
    let reads = 0;
    world.getDynamicProperty = (key: string) => {
      if (key === 'bedrock_econ:bank_state') reads++;
      return original.call(world, key);
    };
    try {
      guard();
      assert.equal(reads, 0);
      const surveyor = createTestPlayer('TownMapSurveyor');
      surveyor.addTag(`economy:map_surveyor:${surveyor.id}`);
      mockHost.players = [surveyor];
      guard();
      assert.equal(reads, 0, 'a tagged surveyor does not activate the player guard');

      const visitor = createTestPlayer('Arriving', false, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 10 });
      mockHost.players = [visitor];
      guard();
      assert.equal(reads, 1);
      assert.deepEqual(visitor.location, { x: ORIGIN.x + 16.5, y: ORIGIN.y + 2, z: ORIGIN.z + 15.5 });
      guard();
      assert.equal(reads, 1, 'an occupied tick reuses the validated registration');
    } finally {
      world.getDynamicProperty = original;
    }
  });

  it('leaves operators and players in other dimensions at their positions', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();
    const position = { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 10 };
    const operator = createTestPlayer('Operator', true, position);
    const remote = createTestPlayer('Remote', false, position);
    remote.dimension = world.getDimension('minecraft:nether');
    mockHost.players = [operator, remote];

    system._tick();
    assert.deepEqual(operator.location, position);
    assert.deepEqual(remote.location, position);
    assert.deepEqual(operator.messages, []);
    assert.deepEqual(remote.messages, []);
  });

  it('reloads registration on the next occupied tick after an uncertain write', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();
    const guard = [...system._intervals.values()][0];
    assert.ok(guard);
    const visitor = createTestPlayer();
    mockHost.players = [visitor];
    guard();

    const shift = 100;
    const moved = {
      ...STATE,
      cx: STATE.cx + shift,
      origin: { ...ORIGIN, x: ORIGIN.x + shift },
      bounds: {
        min: { ...BOUNDS.min, x: BOUNDS.min.x + shift },
        max: { ...BOUNDS.max, x: BOUNDS.max.x + shift }
      }
    };
    const original = world.setDynamicProperty;
    world.setDynamicProperty = (key, value) => {
      original.call(world, key, value);
      if (key === BANK_REGISTRATION_PROPERTY) throw new Error('Lost write acknowledgement');
    };
    try {
      assert.throws(() => writeBankRegistration(JSON.stringify(moved)), /Lost write acknowledgement/);
    } finally {
      world.setDynamicProperty = original;
    }

    mockHost.setBlock(DIM, { x: moved.origin.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 15 }, 'minecraft:stone');
    mockHost.setBlock(DIM, { x: moved.origin.x + 16, y: ORIGIN.y + 2, z: ORIGIN.z + 15 }, 'minecraft:air');
    mockHost.setBlock(DIM, { x: moved.origin.x + 16, y: ORIGIN.y + 3, z: ORIGIN.z + 15 }, 'minecraft:air');
    visitor.location = { x: moved.origin.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 10 };
    guard();
    assert.deepEqual(visitor.location, { x: moved.origin.x + 16.5, y: ORIGIN.y + 2, z: ORIGIN.z + 15.5 });
  });

  it('allows non-OP visitor to walk freely in public concourse (local z >= 14) without teleport or messages', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    mockHost.players = [visitor];

    system._tick();

    // Position remains unmutated
    assert.deepEqual(visitor.location, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    assert.equal(visitor.messages.length, 0, 'No warning messages emitted while in public lobby');
  });

  it('egests non-OP visitor immediately from staff counter quarters (local z < 14) to public landing', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    // Player walks behind counter
    const intruder = createTestPlayer('Sneak', false, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 12 });
    mockHost.players = [intruder];

    system._tick();

    assert.deepEqual(intruder.location, { x: ORIGIN.x + 16.5, y: ORIGIN.y + 2, z: ORIGIN.z + 15.5 });
    assert.ok(intruder.messages.some((m: string) => m.includes('Bank counter and staff areas are restricted')));
  });

  it('egests non-OP visitor from upstairs storage (local y >= 6) to public landing', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    // Player enters upstairs storage
    const trespasser = createTestPlayer('Glitcher', false, { x: ORIGIN.x + 16, y: ORIGIN.y + 10, z: ORIGIN.z + 18 });
    mockHost.players = [trespasser];

    system._tick();

    assert.deepEqual(trespasser.location, { x: ORIGIN.x + 16.5, y: ORIGIN.y + 2, z: ORIGIN.z + 15.5 });
    assert.ok(trespasser.messages.some((m: string) => m.includes('Bank storage is staff-only')));
  });

  it('fails closed into maintenance mode when safe public landing is blocked', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    // Obstruct the landing feet
    mockHost.setBlock(DIM, { x: 16 + ORIGIN.x, y: ORIGIN.y + 2, z: 15 + ORIGIN.z }, 'minecraft:stone');

    const trespasser = createTestPlayer('Glitcher', false, { x: ORIGIN.x + 16, y: ORIGIN.y + 10, z: ORIGIN.z + 18 });
    mockHost.players = [trespasser];

    system._tick();

    // Did not teleport into solid stone block
    assert.deepEqual(trespasser.location, { x: ORIGIN.x + 16, y: ORIGIN.y + 10, z: ORIGIN.z + 18 });
    assert.equal(rt.isMaintenance(), true, 'Bank must enter maintenance mode fail-closed');
  });

  it('catches reactive teleport arrivals into restricted zones on the next tick', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    // Player starts outside
    const pearlThrower = createTestPlayer('Teleporter', false, { x: ORIGIN.x + 50, y: ORIGIN.y + 1, z: ORIGIN.z + 50 });
    mockHost.players = [pearlThrower];
    system._tick();

    // Teleports directly into staff vault
    pearlThrower.location = { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 10 };
    system._tick();

    // Reactive guard egests to public landing
    assert.deepEqual(pearlThrower.location, { x: ORIGIN.x + 16.5, y: ORIGIN.y + 2, z: ORIGIN.z + 15.5 });
  });
});

describe('Bank Access Guard - Pre-use Item Interception', () => {
  beforeEach(() => {
    setupBankFixture();
  });

  it('cancels movement items (ender pearl, chorus fruit, wind charge) before action inside bank', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();
    const be = world.beforeEvents as any;

    const visitor = createTestPlayer('Alex', false, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });

    for (const typeId of ['minecraft:ender_pearl', 'minecraft:chorus_fruit', 'minecraft:wind_charge']) {
      const ev = {
        source: visitor,
        itemStack: { typeId },
        cancel: false
      };
      be.itemUse.trigger(ev);
      assert.equal(ev.cancel, true, `Expected pre-use cancellation for ${typeId}`);
    }
  });

  it('cancels destructive items (flint & steel, lava bucket) used on bank blocks before action', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();
    const be = world.beforeEvents as any;

    const visitor = createTestPlayer('Alex', false, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    const bankBlock = mockHost.setBlock(DIM, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 }, 'minecraft:quartz_block');

    for (const typeId of ['minecraft:flint_and_steel', 'minecraft:lava_bucket', 'minecraft:fire_charge']) {
      const ev = {
        source: visitor,
        itemStack: { typeId },
        block: bankBlock,
        cancel: false
      };
      be.itemUseOn.trigger(ev);
      assert.equal(ev.cancel, true, `Expected pre-use cancellation for ${typeId} on bank block`);
    }
  });

  it('cancels destructive items and movement items on bank blocks via playerInteractWithBlock for non-OP', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    const bankBlock = mockHost.setBlock(DIM, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 }, 'minecraft:quartz_block');

    for (const typeId of ['minecraft:ender_pearl', 'minecraft:flint_and_steel', 'minecraft:lava_bucket']) {
      const ev = {
        player: visitor,
        itemStack: { typeId },
        block: bankBlock,
        cancel: false
      };
      world.beforeEvents.playerInteractWithBlock.trigger(ev);
      assert.equal(ev.cancel, true, `Expected playerInteractWithBlock cancellation for ${typeId}`);
    }
  });

  it('allows OP interaction while destructive items retain maintenance restrictions', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const op = createTestPlayer('OpAdmin', true, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    const bankBlock = mockHost.setBlock(DIM, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 }, 'minecraft:quartz_block');

    const pearlEv = {
      player: op,
      itemStack: { typeId: 'minecraft:ender_pearl' },
      block: bankBlock,
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.trigger(pearlEv);
    assert.equal(pearlEv.cancel, false, 'OP should bypass movement item restriction');

    // Destructive item requires maintenance mode even for OP
    const flintEvNoMaint = {
      player: op,
      itemStack: { typeId: 'minecraft:flint_and_steel' },
      block: bankBlock,
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.trigger(flintEvNoMaint);
    assert.equal(flintEvNoMaint.cancel, true, 'OP destructive item denied without maintenance mode');

    // With maintenance mode enabled, OP can use destructive item
    world.setDynamicProperty('bedrock_econ:maintenance_mode', true);
    const flintEvMaint = {
      player: op,
      itemStack: { typeId: 'minecraft:flint_and_steel' },
      block: bankBlock,
      cancel: false
    };
    world.beforeEvents.playerInteractWithBlock.trigger(flintEvMaint);
    assert.equal(flintEvMaint.cancel, true, 'OP destructive item remains denied in maintenance');
  });

  it('permits item use outside bank boundaries without interference', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();
    const be = world.beforeEvents as any;

    const outsidePlayer = createTestPlayer('Outside', false, { x: ORIGIN.x + 80, y: ORIGIN.y + 1, z: ORIGIN.z + 80 });
    const ev = {
      source: outsidePlayer,
      itemStack: { typeId: 'minecraft:ender_pearl' },
      cancel: false
    };
    be.itemUse.trigger(ev);
    assert.equal(ev.cancel, false, 'Item use outside bank must not be cancelled');
  });
});

describe('Bank Access Guard - Explosion Filtering & OP All-Explosion Rule', () => {
  beforeEach(() => {
    setupBankFixture();
  });

  it('denies inside bank block damage while preserving outside blocks when API supports filtering', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const insideBlock = { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 18 };
    const outsideBlock = { x: ORIGIN.x - 15, y: ORIGIN.y + 1, z: ORIGIN.z + 18 };

    let filtered: any[] = [];
    const event = {
      dimension: world.getDimension(DIM),
      getImpactedBlocks: () => [insideBlock, outsideBlock],
      setImpactedBlocks: (blocks: any[]) => { filtered = blocks; },
      cancel: false
    };

    world.beforeEvents.explosion.trigger(event);

    assert.equal(event.cancel, false, 'Explosion event not completely cancelled when outside blocks can be filtered');
    assert.equal(filtered.length, 1);
    assert.deepEqual(filtered[0], outsideBlock, 'Outside block preserved in filtered impacted blocks');
  });

  it('denies all explosion damage inside bank even when triggered by an OP player', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const opPlayer = createTestPlayer('OpAdmin', true, { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    const insideBlock = { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 18 };

    let filtered: any[] = [insideBlock];
    const event = {
      dimension: world.getDimension(DIM),
      source: opPlayer,
      getImpactedBlocks: () => [insideBlock],
      setImpactedBlocks: (blocks: any[]) => { filtered = blocks; },
      cancel: false
    };

    world.beforeEvents.explosion.trigger(event);

    assert.equal(filtered.length, 0, 'OP-sourced explosion inside bank must not damage bank blocks');
  });

  it('cancels explosion cleanly as safe fallback when setImpactedBlocks is unavailable', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const insideBlock = { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 18 };
    const event: any = {
      dimension: world.getDimension(DIM),
      getImpactedBlocks: () => [insideBlock],
      cancel: false
    };

    world.beforeEvents.explosion.trigger(event);
    assert.equal(event.cancel, true, 'Falls back to event.cancel when filtering method unavailable');
  });
});

describe('Bank Access Guard - Strict Interaction Whitelist & Rogue Fixture Rejection', () => {
  beforeEach(() => {
    setupBankFixture();
  });

  it('authorizes non-OP interaction with registered stall (suppressing vanilla container)', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false);
    const stallBlock = mockHost.setBlock(DIM, { x: ORIGIN.x + 3, y: ORIGIN.y + 1, z: ORIGIN.z + 15 }, 'economy:market_stall');

    const event = { cancel: false, player: visitor, block: stallBlock };
    world.beforeEvents.playerInteractWithBlock.trigger(event);

    // Cancelled for vanilla interaction so custom gameplay handler routes it
    assert.equal(event.cancel, true);
  });

  it('denies non-OP interaction with wrong block type at registered stall coordinates', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false);
    // Placed stone at stall coordinate instead of economy:market_stall
    const stoneBlock = mockHost.setBlock(DIM, { x: ORIGIN.x + 3, y: ORIGIN.y + 1, z: ORIGIN.z + 15 }, 'minecraft:stone');

    const event = { cancel: false, player: visitor, block: stoneBlock };
    world.beforeEvents.playerInteractWithBlock.trigger(event);

    // Cancelled because it is not an authorized stall block type
    assert.equal(event.cancel, true);
    // And verify stallAt returns undefined for non-stall block type
    assert.equal(rt.stallAt(stoneBlock as any), undefined);
  });

  it('authorizes non-OP interaction with registered wallboard (suppressing vanilla interaction)', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false);
    const boardBlock = mockHost.setBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 2, z: ORIGIN.z + 22 }, 'economy:market_board');

    const event = { cancel: false, player: visitor, block: boardBlock };
    world.beforeEvents.playerInteractWithBlock.trigger(event);

    assert.equal(event.cancel, true);
  });

  it('denies non-OP interaction with ordinary bank blocks (doors, buttons, quartz)', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false);
    const doorBlock = mockHost.setBlock(DIM, { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 27 }, 'minecraft:birch_door');

    const event = { cancel: false, player: visitor, block: doorBlock };
    world.beforeEvents.playerInteractWithBlock.trigger(event);

    assert.equal(event.cancel, true, 'Non-OP interaction with ordinary bank blocks must be strictly denied');
  });

  it('denies non-OP interaction with rogue wallboard at unregistered coordinates', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false);
    // Placed at rogue coords (x=10, y=1, z=18)
    const rogueBoard = mockHost.setBlock(DIM, { x: ORIGIN.x + 10, y: ORIGIN.y + 1, z: ORIGIN.z + 18 }, 'economy:market_board');

    const event = { cancel: false, player: visitor, block: rogueBoard };
    world.beforeEvents.playerInteractWithBlock.trigger(event);

    assert.equal(event.cancel, true, 'Rogue wallboard interaction must be denied');
  });

  it('denies non-OP interaction with rogue tellers or unauthorized entities inside bank', () => {
    const rt = createBankRuntime(LAYOUT);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false);

    // Rogue untagged teller
    const rogueTeller = world.getDimension(DIM).spawnEntity('economy:teller', { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    const ev1 = { cancel: false, player: visitor, target: rogueTeller };
    world.beforeEvents.playerInteractWithEntity.trigger(ev1);
    assert.equal(ev1.cancel, true, 'Untagged rogue teller interaction must be denied');

    // Armor stand or animal
    const armorStand = world.getDimension(DIM).spawnEntity('minecraft:armor_stand', { x: ORIGIN.x + 16, y: ORIGIN.y + 1, z: ORIGIN.z + 18 });
    const ev2 = { cancel: false, player: visitor, target: armorStand };
    world.beforeEvents.playerInteractWithEntity.trigger(ev2);
    assert.equal(ev2.cancel, true, 'Unauthorized entity interaction must be denied');
  });
});

describe('Bank Protection Bridge - Fixture Protocol & Hash Safety', () => {
  const stalls20 = Array.from({ length: 20 }, (_, i) => ({
    id: `stall_${i}`,
    x: 3 + (i % 5) * 4,
    y: 1,
    z: 15 + Math.floor(i / 5) * 4,
    blockType: 'economy:market_stall'
  }));

  const layout3Boards: BankLayoutConfig = {
    ...LAYOUT,
    shulkers: stalls20,
    terminals: [
      { typeId: 'economy:market_board', x: 2, y: 2, z: 22 },
      { typeId: 'economy:wealth_board', x: 32, y: 2, z: 22 },
      { typeId: 'economy:job_board', x: 5, y: 2, z: 14 }
    ]
  };

  it('authorizes all 3 registered boards and 20 stalls in active certified layout', () => {
    const norm = normalizeBankFixtures(STATE, layout3Boards);
    assert.ok(norm);
    assert.equal(norm.fixtures.stalls.length, 20);
    assert.equal(norm.fixtures.boards.length, 3);
  });

  it('rejects late old ACK with previous fixture hash when layout has switched', () => {
    setupBankFixture();
    requestBankProtection(STATE, false, layout3Boards);

    // Grave acknowledges
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });

    // Landclaim sends late old ACK with wrong/old hash
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({
        version: 1,
        zoneId: bankZoneId(STATE),
        addon: 'landclaim',
        ready: true,
        fixtureHash: 'stale_old_hash_1234'
      })
    });

    assert.equal(bankProtectionReady(STATE, layout3Boards), false, 'Late old ACK with stale hash must not ready protection');
  });

  it('clears readiness immediately upon registry / layout switch with different hash', () => {
    setupBankFixture();
    requestBankProtection(STATE, false, layout3Boards);

    const norm1 = normalizeBankFixtures(STATE, layout3Boards)!;

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({
        version: 1,
        zoneId: bankZoneId(STATE),
        addon: 'landclaim',
        ready: true,
        fixtureHash: norm1.fixtureHash
      })
    });

    assert.equal(bankProtectionReady(STATE, layout3Boards), true, 'Valid initial handshake is ready');

    // Switch to new layout with fewer stalls (different hash)
    const newLayout: BankLayoutConfig = {
      ...layout3Boards,
      shulkers: stalls20.slice(0, 10)
    };
    requestBankProtection(STATE, false, newLayout);

    // Readiness must be cleared immediately upon layout switch
    assert.equal(bankProtectionReady(STATE, newLayout), false, 'Switching layout must clear landclaim readiness');

    // Previous ACK cannot ready the new layout
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);
  });

  it('missing or invalid fixtures fail closed without authorizing ghost boards', () => {
    const emptyLayout: BankLayoutConfig = {
      ...LAYOUT,
      shulkers: [],
      terminals: []
    };
    const norm = normalizeBankFixtures(STATE, emptyLayout);
    assert.ok(norm);
    assert.equal(norm.fixtures.boards.length, 0);

    const rt = createBankRuntime(emptyLayout);
    rt.installProtection();

    const visitor = createTestPlayer('Alex', false);
    const ghostBoard = mockHost.setBlock(DIM, { x: ORIGIN.x + 2, y: ORIGIN.y + 2, z: ORIGIN.z + 22 }, 'economy:market_board');
    const ev = { cancel: false, player: visitor, block: ghostBoard };
    world.beforeEvents.playerInteractWithBlock.trigger(ev);
    assert.equal(ev.cancel, true, 'Ghost board not in active layout must be denied');
  });

  it('hashless ACK with missing fixtureHash cannot ready protection when layout is requested', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    requestBankProtection(STATE, false, layout3Boards);

    // Grave ACKs
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });

    // Landclaim sends ACK with NO fixtureHash
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({
        version: 1,
        zoneId: bankZoneId(STATE),
        addon: 'landclaim',
        ready: true
      })
    });

    assert.equal(bankProtectionReady(STATE, layout3Boards), false, 'Hashless ACK must never ready protection when layout is registered');
  });

  it('empty fixtureHash ACK cannot ready protection', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    requestBankProtection(STATE, false, layout3Boards);

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });

    // Landclaim sends empty string hash
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({
        version: 1,
        zoneId: bankZoneId(STATE),
        addon: 'landclaim',
        ready: true,
        fixtureHash: ''
      })
    });

    assert.equal(bankProtectionReady(STATE, layout3Boards), false, 'Empty fixtureHash ACK must not ready protection');
  });

  it('wrong fixtureHash ACK cannot ready protection', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    requestBankProtection(STATE, false, layout3Boards);

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({
        version: 1,
        zoneId: bankZoneId(STATE),
        addon: 'landclaim',
        ready: true,
        fixtureHash: 'completely_wrong_hash_xyz'
      })
    });

    assert.equal(bankProtectionReady(STATE, layout3Boards), false, 'Wrong fixtureHash ACK must not ready protection');
  });

  it('correct current fixture hash and grave ACK achieves ready status', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    requestBankProtection(STATE, false, layout3Boards);

    const norm = normalizeBankFixtures(STATE, layout3Boards)!;

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({
        version: 1,
        zoneId: bankZoneId(STATE),
        addon: 'landclaim',
        ready: true,
        fixtureHash: norm.fixtureHash
      })
    });

    assert.equal(bankProtectionReady(STATE, layout3Boards), true, 'Exact matching fixtureHash and grave ACK must establish readiness');
  });

  it('missing, empty, or wrong hash cannot refresh or reactivate after valid old ready and layout switch', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    requestBankProtection(STATE, false, layout3Boards);
    const norm1 = normalizeBankFixtures(STATE, layout3Boards)!;

    // Initially establish valid ready state
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({
        version: 1,
        zoneId: bankZoneId(STATE),
        addon: 'landclaim',
        ready: true,
        fixtureHash: norm1.fixtureHash
      })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), true);

    // Switch to new layout
    const newLayout: BankLayoutConfig = {
      ...layout3Boards,
      shulkers: stalls20.slice(0, 10)
    };
    requestBankProtection(STATE, false, newLayout);
    assert.equal(bankProtectionReady(STATE, newLayout), false);

    // Late hashless ACK cannot reactivate
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true })
    });
    assert.equal(bankProtectionReady(STATE, newLayout), false);

    // Empty hash ACK cannot reactivate
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: '' })
    });
    assert.equal(bankProtectionReady(STATE, newLayout), false);

    // Stale old hash cannot reactivate
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: norm1.fixtureHash })
    });
    assert.equal(bankProtectionReady(STATE, newLayout), false);

    // Only legitimate new hash with grave achieves readiness
    const norm2 = normalizeBankFixtures(STATE, newLayout)!;
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: norm2.fixtureHash })
    });
    assert.equal(bankProtectionReady(STATE, newLayout), true);
  });

  it('invalid normalize layout request clears ready and late hashless ACK cannot reactivate', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    requestBankProtection(STATE, false, layout3Boards);
    const norm = normalizeBankFixtures(STATE, layout3Boards)!;

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: norm.fixtureHash })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), true);

    // Invalid layout: 41 stalls (exceeds approved maximum40)
    const invalidLayout: BankLayoutConfig = {
      ...layout3Boards,
      shulkers: Array.from({length:41},(_,i)=>({id:`stall_${i}`,x:1+i%20,y:1,z:1+Math.floor(i/20),blockType:'economy:market_stall'}))
    };
    assert.equal(normalizeBankFixtures(STATE, invalidLayout), undefined);

    // Requesting with invalid layout clears ready immediately
    requestBankProtection(STATE, false, invalidLayout);
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);
    assert.equal(bankProtectionReady(STATE, invalidLayout), false);

    // Late hashless ACK cannot reactivate invalid layout state
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);
    assert.equal(bankProtectionReady(STATE, invalidLayout), false);
  });

  it('invalidateBankProtection clears ready and late hashless ACK cannot reactivate', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    requestBankProtection(STATE, false, layout3Boards);
    const norm = normalizeBankFixtures(STATE, layout3Boards)!;

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: norm.fixtureHash })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), true);

    invalidateBankProtection(STATE);
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);

    // Late hashless ACK for invalidated zone does not make it ready
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);
  });

  it('legacy request without layout allows separate geometry readiness but ready with layout strictly rejects missing hash', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    // Request WITHOUT layout (legacy geometry request)
    requestBankProtection(STATE, false);

    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true })
    });

    // Calling bankProtectionReady without layout PASSES for legacy geometry
    assert.equal(bankProtectionReady(STATE), true, 'Legacy geometry-only readiness separate call must pass');

    // BUT calling bankProtectionReady with layout must NEVER accept missing hash
    assert.equal(bankProtectionReady(STATE, layout3Boards), false, 'Calling ready with layout must NEVER accept missing hash');
  });

  it('subscriber ignores non-server, entity/block-sourced, invalid JSON, or wrong protocol messages', () => {
    setupBankFixture();
    invalidateBankProtection(STATE);
    requestBankProtection(STATE, false, layout3Boards);

    const norm = normalizeBankFixtures(STATE, layout3Boards)!;

    // Non-server source
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Entity,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: norm.fixtureHash })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);

    // Sourced by entity or block
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      sourceEntity: { id: 'impostor' },
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: norm.fixtureHash })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);

    // Malformed JSON message
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: '{ bad json syntax'
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);

    // Wrong version or unknown addon
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 2, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: norm.fixtureHash })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);

    // Negative acknowledgement clears readiness
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'grave', ready: true })
    });
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: true, fixtureHash: norm.fixtureHash })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), true);

    // Landclaim negative ACK revokes readiness
    system.afterEvents.scriptEventReceive.trigger({
      id: 'economy:bank_protection_ack',
      sourceType: ScriptEventSource.Server,
      message: JSON.stringify({ version: 1, zoneId: bankZoneId(STATE), addon: 'landclaim', ready: false })
    });
    assert.equal(bankProtectionReady(STATE, layout3Boards), false);
  });
});
