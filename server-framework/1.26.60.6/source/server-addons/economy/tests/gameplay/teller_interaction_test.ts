import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ActionFormData,
  BlockPermutation,
  MessageFormData,
  MockPlayer,
  PlayerPermissionLevel,
  ScriptEventSource,
  system,
  world,
  type Block,
  type Entity,
  type Player,
} from '@minecraft/server';
import { startGameplay, createPlatform } from '../../src/gameplay/index.js';
import { handleTellerBlockInteraction } from '../../src/gameplay/teller_interaction.js';
import { SessionManager } from '../../src/gameplay/validation.js';
import { configureBankLayout, createBankRuntime, type BankLayoutConfig, type BankState } from '../../src/runtime/bank.js';
import { bankZoneId, invalidateBankProtection, normalizeBankFixtures, requestBankProtection } from '../../src/runtime/bank_protection_bridge.js';
import { beginStorageConstruction, finishStorageConstruction } from '../../src/runtime/bank_storage.js';
import { BANK_LAYOUT } from '../../src/runtime/layout.js';
import { resolveTellerWindowBlock } from '../../src/runtime/teller_interaction.js';
import type { EconomyPlatform } from '../../src/gameplay/types.js';

const DIM_OVERWORLD = 'minecraft:overworld';
const ORIGIN = { x: -209, y: 4, z: 139 };

const abs = (dx: number, dy: number, dz: number) => ({
  x: ORIGIN.x + dx,
  y: ORIGIN.y + dy,
  z: ORIGIN.z + dz,
});

const PRODUCTION_STATE: BankState = {
  structureHash: BANK_LAYOUT.structureHash,
  cx: ORIGIN.x + BANK_LAYOUT.centroidOffset.x,
  cz: ORIGIN.z + BANK_LAYOUT.centroidOffset.z,
  origin: ORIGIN,
  dimension: DIM_OVERWORLD,
  bounds: {
    min: abs(-2, -6, -2),
    max: abs(
      BANK_LAYOUT.dimensions.width - 1 + 2,
      BANK_LAYOUT.dimensions.height - 1 + 2,
      BANK_LAYOUT.dimensions.length - 1 + 2
    ),
  },
};

class Signal {
  public listeners: Array<(e: any) => void> = [];
  subscribe(fn: (e: any) => void) {
    this.listeners.push(fn);
    return fn;
  }
  unsubscribe(fn: (e: any) => void) {
    this.listeners = this.listeners.filter(l => l !== fn);
  }
  trigger(event: any) {
    for (const fn of [...this.listeners]) fn(event);
    return event;
  }
}

interface MockWorldStore {
  blocks: Map<string, any>;
  entities: any[];
  players: any[];
  openedForms: Array<{ playerId: string; title: string; body: string; buttons: string[] }>;
  openedMessages: Array<{ playerId: string; title: string; body: string }>;
  formBehavior: (player: any, title: string) => Promise<{ canceled: boolean; selection?: number }>;
}

const store: MockWorldStore = {
  blocks: new Map(),
  entities: [],
  players: [],
  openedForms: [],
  openedMessages: [],
  formBehavior: async () => ({ canceled: true }),
};

function blockKey(dimId: string, pos: { x: number; y: number; z: number }): string {
  return `${dimId}:${Math.floor(pos.x)},${Math.floor(pos.y)},${Math.floor(pos.z)}`;
}

function makeBlock(
  dimId: string,
  pos: { x: number; y: number; z: number },
  typeId: string,
  states: Record<string, string | number | boolean> = {}
): any {
  const applyPerm = (target: any, perm: BlockPermutation) => {
    const id = perm.type.id;
    target.typeId = id;
    target.isAir = id === 'minecraft:air';
    target.isLiquid = id.includes('water') || id.includes('lava');
    target.isSolid = id !== 'minecraft:air' && !id.includes('water') && !id.includes('lava');
    target.permutation = perm;
    if (id === 'minecraft:chest') {
      const container = { size: 54, emptySlotsCount: 54 };
      target.getComponent = (compId: string) =>
        compId === 'inventory' || compId === 'minecraft:inventory' ? { container } : undefined;
    } else if (id === 'minecraft:barrel') {
      const container = { size: 27, emptySlotsCount: 27 };
      target.getComponent = (compId: string) =>
        compId === 'inventory' || compId === 'minecraft:inventory' ? { container } : undefined;
    } else {
      target.getComponent = () => undefined;
    }
  };
  const block: any = {
    dimension: { id: dimId },
    location: { x: Math.floor(pos.x), y: Math.floor(pos.y), z: Math.floor(pos.z) },
    setPermutation(perm: BlockPermutation) {
      applyPerm(block, perm);
    },
  };
  applyPerm(block, BlockPermutation.resolve(typeId, states));
  return block;
}

function setWorldBlock(
  dimId: string,
  pos: { x: number; y: number; z: number },
  typeId: string,
  states?: Record<string, string | number | boolean>
): any {
  const b = makeBlock(dimId, pos, typeId, states);
  store.blocks.set(blockKey(dimId, pos), b);
  return b;
}

function setWorldBlockIfEmpty(
  dimId: string,
  pos: { x: number; y: number; z: number },
  typeId: string,
  states?: Record<string, string | number | boolean>
): any {
  const key = blockKey(dimId, pos);
  if (store.blocks.has(key)) return store.blocks.get(key);
  return setWorldBlock(dimId, pos, typeId, states);
}

function deleteWorldBlock(dimId: string, pos: { x: number; y: number; z: number }): void {
  store.blocks.delete(blockKey(dimId, pos));
}

function makeDimension(dimId: string): any {
  return {
    id: dimId,
    getBlock(pos: { x: number; y: number; z: number }) {
      return store.blocks.get(blockKey(dimId, pos));
    },
    getBlocks() {
      return { getCapacity: () => 0 };
    },
    getEntities(filter?: { type?: string; tags?: string[]; location?: { x: number; y: number; z: number }; maxDistance?: number }) {
      return store.entities.filter(e => {
        if (!e.isValid || e.dimension.id !== dimId) return false;
        if (filter?.type && e.typeId !== filter.type) return false;
        if (filter?.tags && !filter.tags.every(t => e.hasTag(t))) return false;
        if (filter?.location && filter?.maxDistance !== undefined) {
          const dx = e.location.x - filter.location.x;
          const dy = e.location.y - filter.location.y;
          const dz = e.location.z - filter.location.z;
          if (dx * dx + dy * dy + dz * dz > filter.maxDistance * filter.maxDistance) return false;
        }
        return true;
      });
    },
    spawnEntity(typeId: string, loc: { x: number; y: number; z: number }) {
      const tags = new Set<string>();
      const ent = {
        id: `ent_${store.entities.length + 1}`,
        typeId,
        location: { ...loc },
        dimension: { id: dimId },
        isValid: true,
        nameTag: '',
        hasTag: (t: string) => tags.has(t),
        addTag: (t: string) => {
          tags.add(t);
        },
        removeTag: (t: string) => {
          tags.delete(t);
        },
        teleport: (next: { x: number; y: number; z: number }) => {
          ent.location = { ...next };
        },
        remove: () => {
          ent.isValid = false;
        },
      };
      store.entities.push(ent);
      return ent;
    },
  };
}

function spawnTeller(slotIndex: number, loc: { x: number; y: number; z: number }, tagged = true): any {
  const tags = new Set<string>();
  if (tagged) {
    tags.add('economy:bank');
    tags.add('economy:teller');
    tags.add(`economy:teller_slot_${slotIndex}`);
  }
  const ent = {
    id: `teller_${slotIndex}_${store.entities.length + 1}`,
    typeId: 'economy:teller',
    location: { ...loc },
    dimension: { id: DIM_OVERWORLD },
    isValid: true,
    nameTag: '',
    hasTag: (t: string) => tags.has(t),
    addTag: (t: string) => {
      tags.add(t);
    },
    remove: () => {
      ent.isValid = false;
    },
  };
  store.entities.push(ent);
  return ent;
}

function makePlayer(
  id: string,
  loc: { x: number; y: number; z: number },
  opts?: { isOp?: boolean; dimensionId?: string; isSneaking?: boolean }
): MockPlayer & { isSneaking?: boolean; hasTag: (t: string) => boolean; getDynamicProperty: (k: string) => unknown; setDynamicProperty: (k: string, v: unknown) => void } {
  const p = new MockPlayer(id, id, opts?.isOp ?? false) as any;
  p.location = { ...loc };
  p.dimension = makeDimension(opts?.dimensionId ?? DIM_OVERWORLD);
  p.isSneaking = opts?.isSneaking ?? false;
  const props = new Map<string, unknown>();
  const tags = new Set<string>();
  p.hasTag = (t: string) => tags.has(t);
  p.addTag = (t: string) => tags.add(t);
  p.getDynamicProperty = (k: string) => props.get(k);
  p.setDynamicProperty = (k: string, v: unknown) => {
    if (v === undefined) props.delete(k);
    else props.set(k, v);
  };
  const origGetComp = p.getComponent.bind(p);
  p.getComponent = (comp: string) => origGetComp(comp === 'inventory' ? 'minecraft:inventory' : comp);
  p.playSound = () => {};
  p.spawnParticle = () => {};
  p.teleport = (next: { x: number; y: number; z: number }, opts?: { dimension?: { id: string } }) => {
    p.location = { ...next };
    if (opts?.dimension?.id) p.dimension = { id: opts.dimension.id };
  };
  return p;
}

function makeOrdinaryDiamondStack(amount: number): any {
  const stack: any = {
    typeId: 'minecraft:diamond',
    amount,
    maxAmount: 64,
    lockMode: 'none',
    keepOnDeath: false,
    getLore: () => [],
    getDynamicPropertyIds: () => [],
    getComponent: () => undefined,
    isStackableWith: (other: any) => other?.typeId === 'minecraft:diamond' && !other?.nameTag,
    clone: () => makeOrdinaryDiamondStack(stack.amount),
  };
  return stack;
}

function installWorldShimsOnce(): void {
  const w = world as any;
  if (w.__tellerTestShimsInstalled) return;
  w.__tellerTestShimsInstalled = true;

  w.getDimension = (id: string) => makeDimension(id);
  w.getAllPlayers = () => store.players;
  w.primitiveShapesManager = { getShapes: () => [], addText: () => {} };
  w.structureManager = { get: () => undefined, place: () => {} };

  const missingBefore = [
    'explosion',
    'entityHurt',
    'itemUseOn',
    'playerLeave',
  ];
  for (const name of missingBefore) {
    if (!w.beforeEvents[name]) w.beforeEvents[name] = new Signal();
  }
  const missingAfter = [
    'playerLeave',
    'entitySpawn',
    'entityDie',
    'entityHurt',
    'playerDimensionChange',
    'itemUse',
    'playerInteractWithBlock',
    'playerInteractWithEntity',
    'playerPlaceBlock',
    'playerBreakBlock',
  ];
  for (const name of missingAfter) {
    if (!w.afterEvents[name]) w.afterEvents[name] = new Signal();
  }

  // Ensure all beforeEvents have .trigger for tests
  for (const key of Object.keys(w.beforeEvents)) {
    const sig = w.beforeEvents[key];
    if (sig && !sig.trigger) {
      sig.trigger = (event: any) => {
        for (const fn of [...sig.listeners]) fn(event);
        return event;
      };
    }
  }

  // Defer scheduled tasks when needed or allow microtask flush
  const origRun = system.run.bind(system);
  (system as any).run = (fn: () => void) => origRun(fn);
  (system as any).runInterval = () => 0;

  const scriptSig = system.afterEvents.scriptEventReceive as any;
  if (scriptSig && !scriptSig.trigger) {
    scriptSig.trigger = (event: any) => {
      for (const fn of [...scriptSig.listeners]) fn(event);
      return event;
    };
  }

  // Spy on ActionFormData.prototype.show and MessageFormData.prototype.show so openTellerMenu exercises real UI flow
  ActionFormData.prototype.show = function (player: any) {
    const title = String(this.titleText ?? '');
    store.openedForms.push({
      playerId: player?.id ?? 'unknown',
      title,
      body: String(this.bodyText ?? ''),
      buttons: (this.buttons ?? []).map((b: any) => String(b.text ?? '')),
    });
    return store.formBehavior(player, title);
  };
  MessageFormData.prototype.show = function (player: any) {
    store.openedMessages.push({
      playerId: player?.id ?? 'unknown',
      title: String(this.titleText ?? ''),
      body: String(this.bodyText ?? ''),
    });
    return Promise.resolve({ canceled: true });
  };
}

function isPersistedCowOrIdentityKey(key: string): boolean {
  return (
    key.startsWith('bedrock_econ:shard:') ||
    key === 'bedrock_econ:shard_index' ||
    key === 'bedrock_econ:storage_index_mode' ||
    key.startsWith('bedrock_econ:player_binding:') ||
    key.startsWith('bedrock_econ:account_binding:')
  );
}

function acknowledgeProductionProtection(): void {
  invalidateBankProtection();
  requestBankProtection(PRODUCTION_STATE, false, BANK_LAYOUT);
  const zoneId = bankZoneId(PRODUCTION_STATE);
  const normalized = normalizeBankFixtures(PRODUCTION_STATE, BANK_LAYOUT);
  assert.ok(normalized, 'Expected valid BANK_LAYOUT fixture normalization');
  const scriptSig = system.afterEvents.scriptEventReceive as any;
  scriptSig.trigger({
    id: 'economy:bank_protection_ack',
    sourceType: ScriptEventSource.Server,
    message: JSON.stringify({ version: 1, addon: 'grave', zoneId, ready: true }),
  });
  scriptSig.trigger({
    id: 'economy:bank_protection_ack',
    sourceType: ScriptEventSource.Server,
    message: JSON.stringify({
      version: 1,
      addon: 'landclaim',
      zoneId,
      ready: true,
      fixtureHash: normalized.fixtureHash,
    }),
  });
}

function assertHealthyStockTellerForm(
  form: { title: string; body: string; buttons: string[] },
  expectedCoins?: number
): void {
  assert.equal(form.title, 'Bank · Teller');
  assert.match(form.body, /Balance:\s+§e[\d,]+ coins§r/);
  if (expectedCoins !== undefined) {
    assert.ok(
      form.body.includes(`Balance: §e${expectedCoins.toLocaleString()} coins§r`),
      `Expected teller balance ${expectedCoins.toLocaleString()} coins in body:\n${form.body}`
    );
  }
  assert.doesNotMatch(form.body, /Bank setup is incomplete|scheduled maintenance|currently restricted/);
  const labels = form.buttons.map(text => text.replace(/§./g, '').split('\n')[0]);
  assert.ok(labels.includes('Deposit diamonds'));
  assert.ok(labels.includes('Withdraw diamonds'));
  assert.ok(labels.includes('Close'));
}

function populateProductionBankWorld(): void {
  store.blocks.clear();
  store.entities = [];
  store.players = [];
  store.openedForms = [];
  store.openedMessages = [];
  store.formBehavior = async () => ({ canceled: true });

  // Preserve COW ledger shards and account bindings when reusing the real COW EconomyEngine.
  for (const k of world.getDynamicPropertyIds()) {
    if (!isPersistedCowOrIdentityKey(k)) {
      world.setDynamicProperty(k, undefined);
    }
  }

  // Vault barrels at origin.y - 3 so legacy runtime canMutate/canUseTeller tests also have intact vault storage
  for (let i = 0; i < 80; i++) {
    const vx = 1 + (i % 16) * 2;
    const vz = 1 + Math.floor(i / 16) * 2;
    setWorldBlock(DIM_OVERWORLD, abs(vx, -3, vz), 'minecraft:barrel');
  }

  // Prepare clear upstairs storage cells, support floors, lid air, approach cells, and neighbor cells for BANK_LAYOUT.storagePairs
  for (const unit of BANK_LAYOUT.storagePairs ?? []) {
    setWorldBlockIfEmpty(DIM_OVERWORLD, abs(unit.approach.x, unit.approach.y, unit.approach.z), 'minecraft:air');
    setWorldBlockIfEmpty(DIM_OVERWORLD, abs(unit.approach.x, unit.approach.y + 1, unit.approach.z), 'minecraft:air');
    setWorldBlockIfEmpty(DIM_OVERWORLD, abs(unit.approach.x, unit.approach.y - 1, unit.approach.z), 'minecraft:quartz_block');
    for (const pt of [unit.a, unit.b]) {
      setWorldBlockIfEmpty(DIM_OVERWORLD, abs(pt.x, pt.y, pt.z), 'minecraft:air');
      setWorldBlockIfEmpty(DIM_OVERWORLD, abs(pt.x, pt.y + 1, pt.z), 'minecraft:air');
      setWorldBlockIfEmpty(DIM_OVERWORLD, abs(pt.x, pt.y - 1, pt.z), 'minecraft:quartz_block');
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        setWorldBlockIfEmpty(DIM_OVERWORLD, abs(pt.x + dx, pt.y, pt.z + dz), 'minecraft:air');
      }
    }
  }

  // Populate all 5 exact production teller bays from generated/bank-empty.mcstructure
  BANK_LAYOUT.tellers.forEach((slot, idx) => {
    const cx = Math.floor(slot.x); // 11, 15, 19, 23, 27
    // Behind-counter z=13: actual birch_slab y=1 and light_weighted_pressure_plate y=2 (NOT air!)
    setWorldBlock(DIM_OVERWORLD, abs(cx, 1, 13), 'minecraft:birch_slab');
    setWorldBlock(DIM_OVERWORLD, abs(cx, 2, 13), 'minecraft:light_weighted_pressure_plate');

    // Counter & window plane z=14
    setWorldBlock(DIM_OVERWORLD, abs(cx, 1, 14), 'minecraft:quartz_block');
    setWorldBlock(DIM_OVERWORLD, abs(cx, 2, 14), 'minecraft:air');
    setWorldBlock(DIM_OVERWORLD, abs(cx, 3, 14), 'minecraft:white_stained_glass_pane');
    setWorldBlock(DIM_OVERWORLD, abs(cx - 1, 2, 14), 'minecraft:white_stained_glass_pane');
    setWorldBlock(DIM_OVERWORLD, abs(cx + 1, 2, 14), 'minecraft:white_stained_glass_pane');

    // Unrelated adjacent facade blocks
    setWorldBlock(DIM_OVERWORLD, abs(cx - 1, 1, 14), 'minecraft:quartz_block');
    setWorldBlock(DIM_OVERWORLD, abs(cx - 1, 3, 14), 'minecraft:white_stained_glass_pane');

    // Customer-facing stairs z=15
    setWorldBlock(DIM_OVERWORLD, abs(cx, 1, 15), 'minecraft:quartz_stairs');

    // Live teller entity behind counter at exact slot coordinates
    spawnTeller(idx, {
      x: ORIGIN.x + slot.x,
      y: ORIGIN.y + slot.y,
      z: ORIGIN.z + slot.z,
    });
  });

  // Lobby floor sample
  setWorldBlock(DIM_OVERWORLD, abs(16, 0, 18), 'minecraft:quartz_block');

  world.setDynamicProperty('bedrock_econ:bank_state', JSON.stringify(PRODUCTION_STATE));
  world.setDynamicProperty('bedrock_econ:commissioned', true);
  world.setDynamicProperty('bedrock_econ:maintenance_mode', false);

  // Build and commission real v2 upstairs storage registry for BANK_LAYOUT.storagePairs
  const storageBuilt = beginStorageConstruction(PRODUCTION_STATE, BANK_LAYOUT.storagePairs ?? []);
  assert.equal(storageBuilt, false);
  finishStorageConstruction(PRODUCTION_STATE);
}

let sharedPlatform: EconomyPlatform | undefined;

function ensureGameplayStarted(): EconomyPlatform {
  installWorldShimsOnce();
  if (!sharedPlatform) {
    configureBankLayout(BANK_LAYOUT);
    const plat = createPlatform();
    startGameplay(plat);
    sharedPlatform = plat;
  }
  return sharedPlatform;
}

async function flushMicrotasks(): Promise<void> {
  await new Promise<void>(resolve => setImmediate(resolve));
}

describe('v2 teller-window block fallback & preserved interaction invariants', () => {
  beforeEach(() => {
    installWorldShimsOnce();
    populateProductionBankWorld();
    const plat = ensureGameplayStarted();
    // Keep core engine commissioned & healthy for openTellerMenu
    const commRes = plat.engine.commissionBank(
      'SetupOp',
      PRODUCTION_STATE.origin,
      PRODUCTION_STATE.bounds,
      BANK_LAYOUT.structureHash,
      DIM_OVERWORLD
    );
    assert.equal(commRes.ok, true, `Expected commissionBank to succeed: ${commRes.ok ? '' : commRes.error.message}`);
    world.setDynamicProperty('bedrock_econ:bank_state', JSON.stringify(PRODUCTION_STATE));
    world.setDynamicProperty('bedrock_econ:commissioned', true);
    world.setDynamicProperty('bedrock_econ:maintenance_mode', false);
    acknowledgeProductionProtection();
    assert.equal(plat.engine.isFrozen(), false);
    assert.equal(plat.engine.getBankCommission()?.commissioned, true);
    assert.equal(plat.bank.isMaintenance(), false);
    SessionManager.release('cust_1');
    SessionManager.release('op_1');
  });

  it('opens stock teller from all 5 production teller slots despite z=13 birch_slab and pressure plate', async () => {
    const plat = ensureGameplayStarted();
    const player = makePlayer('cust_1', abs(11.5, 1, 16.5));
    store.players = [player];

    // Seed a real diamond deposit via the real COW engine and assert known-ready Balance/form
    const accId = plat.account(player as unknown as Player);
    const beforeBal = plat.engine.getBalance(accId);
    assert.equal(beforeBal.ok, true);
    if (beforeBal.value.coins === 0) {
      player.inventoryItems[0] = makeOrdinaryDiamondStack(2);
      const depRes = plat.engine.deposit(accId, 2);
      assert.equal(depRes.ok, true, `Expected real COW deposit to succeed: ${depRes.ok ? '' : depRes.error.message}`);
    }
    const expectedBal = plat.engine.getBalance(accId);
    assert.equal(expectedBal.ok, true);
    assert.equal(expectedBal.value.coins, 20);

    for (const slot of BANK_LAYOUT.tellers) {
      const cx = Math.floor(slot.x);
      player.location = abs(cx + 0.5, 1, 16.5);
      store.openedForms = [];
      store.openedMessages = [];
      assert.equal(plat.bank.canUseTeller(player as unknown as Player), true, `Expected canUseTeller=true at slot cx=${cx}`);

      // Verify z=13 still contains birch_slab & light_weighted_pressure_plate (not air)
      const dim = world.getDimension(DIM_OVERWORLD);
      assert.equal(dim.getBlock(abs(cx, 1, 13))?.typeId, 'minecraft:birch_slab');
      assert.equal(dim.getBlock(abs(cx, 2, 13))?.typeId, 'minecraft:light_weighted_pressure_plate');

      const pane = dim.getBlock(abs(cx, 3, 14))!;
      const ev = { player, block: pane, cancel: false, isFirstEvent: true };
      (world.beforeEvents.playerInteractWithBlock as any).trigger(ev);
      await flushMicrotasks();

      assert.equal(ev.cancel, true, `Expected central pane tap to cancel vanilla block event at cx=${cx}`);
      assert.equal(store.openedMessages.length, 0, `Unexpected MessageFormData fallback at cx=${cx}`);
      assert.equal(store.openedForms.length, 1, `Expected stock teller menu to open for slot cx=${cx}`);
      assertHealthyStockTellerForm(store.openedForms[0], expectedBal.value.coins);
    }
  });

  it('matches central counter, verified left/right frame panes, and customer stair on slot 0', async () => {
    const player = makePlayer('cust_1', abs(11.5, 1, 16.5));
    store.players = [player];
    const dim = world.getDimension(DIM_OVERWORLD);

    for (const slot of BANK_LAYOUT.tellers) {
      const cx = Math.floor(slot.x);
      player.location = abs(cx + 0.5, 1, 16.5);
      const targets = [
        abs(cx, 3, 14), // central pane
        abs(cx - 1, 2, 14), // left frame pane
        abs(cx + 1, 2, 14), // right frame pane
        abs(cx, 1, 14), // counter quartz_block
        abs(cx, 1, 15), // customer quartz_stairs
      ];

      for (const pos of targets) {
        store.openedForms = [];
        store.openedMessages = [];
        const block = dim.getBlock(pos)!;
        const ev = { player, block, cancel: false };
        (world.beforeEvents.playerInteractWithBlock as any).trigger(ev);
        await flushMicrotasks();
        assert.equal(ev.cancel, true);
        assert.equal(store.openedMessages.length, 0);
        assert.equal(store.openedForms.length, 1, `Expected teller menu for target (${pos.x},${pos.y},${pos.z})`);
        assertHealthyStockTellerForm(store.openedForms[0]);
      }
    }
  });

  it('rejects wrong side (behind counter), upstairs, out-of-range, and wrong dimension', async () => {
    const dim = world.getDimension(DIM_OVERWORLD);
    const pane = dim.getBlock(abs(11, 3, 14))!;

    // Behind counter at z=13.5 (even for non-maintenance OP)
    const opBehind = makePlayer('op_1', abs(11.5, 1, 13.5), { isOp: true });
    const evOpBehind = { player: opBehind, block: pane, cancel: false };
    (world.beforeEvents.playerInteractWithBlock as any).trigger(evOpBehind);
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);
    assert.equal(evOpBehind.cancel, false);

    // Non-OP behind counter
    const memberBehind = makePlayer('cust_1', abs(11.5, 1, 13.5));
    const evMemberBehind = { player: memberBehind, block: pane, cancel: false };
    (world.beforeEvents.playerInteractWithBlock as any).trigger(evMemberBehind);
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);
    assert.equal(evMemberBehind.cancel, true);

    // Inside counter wall z=14.5
    const onCounter = makePlayer('cust_1', abs(11.5, 1, 14.5));
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player: onCounter, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);

    // Upstairs staff storage
    const upstairs = makePlayer('cust_1', abs(11.5, 6, 16.5));
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player: upstairs, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);

    // Out-of-range in lobby (> 6 blocks from block)
    const farAway = makePlayer('cust_1', abs(11.5, 1, 22.5));
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player: farAway, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);

    // Wrong dimension
    const netherPlayer = makePlayer('cust_1', abs(11.5, 1, 16.5), { dimensionId: 'minecraft:nether' });
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player: netherPlayer, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);
  });

  it('requires live matching teller by slot and intact color/material/gap', async () => {
    const dim = world.getDimension(DIM_OVERWORLD);
    const player = makePlayer('cust_1', abs(19.5, 1, 16.5));

    // Remove slot 2 (cx=19) teller while other slots remain live
    for (const e of store.entities) {
      if (e.hasTag('economy:teller_slot_2')) e.isValid = false;
    }
    const paneSlot2 = dim.getBlock(abs(19, 3, 14))!;
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: paneSlot2, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0, 'Absent slot teller must fail closed');

    // Untagged rogue teller at slot 2 still fails
    spawnTeller(2, { x: ORIGIN.x + 19.5, y: ORIGIN.y + 1, z: ORIGIN.z + 12.5 }, false);
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: paneSlot2, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0, 'Untagged rogue teller must not authorize window');

    // Neighboring slot 1 (cx=15) still works
    player.location = abs(15.5, 1, 16.5);
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: dim.getBlock(abs(15, 3, 14))!, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedMessages.length, 0);
    assert.equal(store.openedForms.length, 1);
    assertHealthyStockTellerForm(store.openedForms[0]);
    store.openedForms = [];

    // Wrong glass color at slot 0 (cx=11)
    player.location = abs(11.5, 1, 16.5);
    const wrongColorPane = setWorldBlock(DIM_OVERWORLD, abs(11, 3, 14), 'minecraft:black_stained_glass_pane');
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: wrongColorPane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0, 'Wrong pane color must be rejected');

    // Restore white pane, obstruct gap (11, 2, 14)
    const whitePane = setWorldBlock(DIM_OVERWORLD, abs(11, 3, 14), 'minecraft:white_stained_glass_pane');
    setWorldBlock(DIM_OVERWORLD, abs(11, 2, 14), 'minecraft:quartz_block');
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: whitePane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0, 'Obstructed window gap must be rejected');

    // Restore gap, wrong stair material
    setWorldBlock(DIM_OVERWORLD, abs(11, 2, 14), 'minecraft:air');
    const wrongStair = setWorldBlock(DIM_OVERWORLD, abs(11, 1, 15), 'minecraft:birch_stairs');
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: wrongStair, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0, 'Wrong stair material must be rejected');
  });

  it('rejects unrelated blocks and does not suppress other block handlers', async () => {
    const dim = world.getDimension(DIM_OVERWORLD);
    const player = makePlayer('cust_1', abs(11.5, 1, 16.5));

    // Unrelated adjacent facade / slab / pressure plate / floor blocks
    const unrelated = [
      abs(10, 1, 14),
      abs(10, 3, 14),
      abs(11, 1, 13),
      abs(11, 2, 13),
      abs(16, 0, 18),
    ];
    for (const pos of unrelated) {
      const b = dim.getBlock(pos)!;
      (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: b, cancel: false });
      await flushMicrotasks();
      assert.equal(store.openedForms.length, 0);
    }

    // Outside-bank block leaves cancel=false and reaches downstream listeners
    let downstreamCalled = false;
    const listener = (ev: any) => {
      if (!ev.cancel) downstreamCalled = true;
    };
    world.beforeEvents.playerInteractWithBlock.subscribe(listener);
    try {
      const outsideBlock = makeBlock(DIM_OVERWORLD, { x: ORIGIN.x - 20, y: ORIGIN.y + 1, z: ORIGIN.z + 16 }, 'minecraft:oak_door');
      const outsidePlayer = makePlayer('cust_1', { x: ORIGIN.x - 19, y: ORIGIN.y + 1, z: ORIGIN.z + 16 });
      const ev = { player: outsidePlayer, block: outsideBlock, cancel: false };
      (world.beforeEvents.playerInteractWithBlock as any).trigger(ev);
      await flushMicrotasks();
      assert.equal(ev.cancel, false);
      assert.equal(downstreamCalled, true);
      assert.equal(store.openedForms.length, 0);
    } finally {
      world.beforeEvents.playerInteractWithBlock.unsubscribe(listener);
    }
  });

  it('guards operator repair, sneak, restricted held items, and repeat events while allowing safe held items', async () => {
    const dim = world.getDimension(DIM_OVERWORLD);
    const pane = dim.getBlock(abs(11, 3, 14))!;

    // 1. Operator in maintenance mode can repair freely
    world.setDynamicProperty('bedrock_econ:maintenance_mode', true);
    const op = makePlayer('op_1', abs(11.5, 1, 16.5), { isOp: true });
    const evOpMaint = { player: op, block: pane, cancel: false };
    (world.beforeEvents.playerInteractWithBlock as any).trigger(evOpMaint);
    await flushMicrotasks();
    assert.equal(evOpMaint.cancel, false);
    assert.equal(store.openedForms.length, 0);

    // 2. Sneaking operator or customer does not open teller
    world.setDynamicProperty('bedrock_econ:maintenance_mode', false);
    const opSneak = makePlayer('op_1', abs(11.5, 1, 16.5), { isOp: true, isSneaking: true });
    const evOpSneak = { player: opSneak, block: pane, cancel: false };
    (world.beforeEvents.playerInteractWithBlock as any).trigger(evOpSneak);
    await flushMicrotasks();
    assert.equal(evOpSneak.cancel, false);
    assert.equal(store.openedForms.length, 0);

    const custSneak = makePlayer('cust_1', abs(11.5, 1, 16.5), { isSneaking: true });
    const evCustSneak = { player: custSneak, block: pane, cancel: false };
    (world.beforeEvents.playerInteractWithBlock as any).trigger(evCustSneak);
    await flushMicrotasks();
    assert.equal(evCustSneak.cancel, true);
    assert.equal(store.openedForms.length, 0);

    // 3. Restricted held items do not open teller
    const cust = makePlayer('cust_1', abs(11.5, 1, 16.5));
    for (const itemType of ['minecraft:flint_and_steel', 'minecraft:hopper', 'minecraft:ender_pearl', 'economy:admin_tool']) {
      const evRestricted = { player: cust, block: pane, itemStack: { typeId: itemType }, cancel: false };
      (world.beforeEvents.playerInteractWithBlock as any).trigger(evRestricted);
      await flushMicrotasks();
      assert.equal(store.openedForms.length, 0, `Restricted item ${itemType} must not open teller`);
    }

    // 4. Repeat hold event (isFirstEvent=false) is ignored
    const evRepeat = { player: cust, block: pane, cancel: false, isFirstEvent: false };
    (world.beforeEvents.playerInteractWithBlock as any).trigger(evRepeat);
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);

    // 5. Normal deposit item (diamond) held by customer opens teller
    const evDiamond = { player: cust, block: pane, itemStack: { typeId: 'minecraft:diamond', amount: 4 }, cancel: false };
    (world.beforeEvents.playerInteractWithBlock as any).trigger(evDiamond);
    await flushMicrotasks();
    assert.equal(evDiamond.cancel, true);
    assert.equal(store.openedMessages.length, 0);
    assert.equal(store.openedForms.length, 1);
    assertHealthyStockTellerForm(store.openedForms[0]);
  });

  it('preserves direct NPC clicks after closing and across legacy layouts', async () => {
    const plat = ensureGameplayStarted();
    const player = makePlayer('cust_1', abs(11.5, 1, 16.5));
    store.players = [player];
    const expectedCoins = plat.engine.getBalance(plat.account(player as unknown as Player));
    assert.equal(expectedCoins.ok, true);
    const slot0Teller = store.entities.find(e => e.hasTag('economy:teller_slot_0'))!;
    const pane = world.getDimension(DIM_OVERWORLD).getBlock(abs(11, 3, 14))!;

    // Open via window block, close immediately via formBehavior, then reopen via direct NPC click
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedMessages.length, 0);
    assert.equal(store.openedForms.length, 1);
    assertHealthyStockTellerForm(store.openedForms[0], expectedCoins.value.coins);

    const npcEvent = { player, target: slot0Teller, cancel: false };
    (world.beforeEvents.playerInteractWithEntity as any).trigger(npcEvent);
    await flushMicrotasks();
    assert.equal(npcEvent.cancel, true);
    assert.equal(store.openedMessages.length, 0);
    assert.equal(store.openedForms.length, 2);
    assertHealthyStockTellerForm(store.openedForms[1], expectedCoins.value.coins);

    // Legacy layout: v2 block fallback does NOT activate, direct isTeller NPC check still works
    const legacyLayout: BankLayoutConfig = {
      verified: true,
      name: 'economy:bank',
      structureHash: 'legacy_hash',
      dimensions: { width: 33, height: 32, length: 37 },
      centroidOffset: { x: 16, y: 0, z: 18 },
      shulkers: [],
      tellers: [{ typeId: 'economy:teller', x: 10, y: 1, z: 10 }],
      displays: [],
      terminals: [],
    };
    const legacyState: BankState = {
      ...PRODUCTION_STATE,
      structureHash: 'legacy_hash',
    };
    world.setDynamicProperty('bedrock_econ:bank_state', JSON.stringify(legacyState));
    const legacyRt = createBankRuntime(legacyLayout);
    const legacyTeller = spawnTeller(0, abs(10, 1, 10), true);
    assert.equal(legacyRt.isTeller(legacyTeller), true);
    assert.equal(legacyRt.canUseTeller(player as unknown as Player), true);
    assert.equal(legacyRt.tellerWindowAt?.(pane, player as unknown as Player), undefined);
  });

  it('fails closed cleanly on uncommissioned, missing, mismatched, or corrupted bank state', async () => {
    const dim = world.getDimension(DIM_OVERWORLD);
    const pane = dim.getBlock(abs(11, 3, 14))!;
    const player = makePlayer('cust_1', abs(11.5, 1, 16.5));

    // Uncommissioned
    world.setDynamicProperty('bedrock_econ:commissioned', false);
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);

    // Missing bank state
    world.setDynamicProperty('bedrock_econ:commissioned', true);
    world.setDynamicProperty('bedrock_econ:bank_state', undefined);
    const missingEv = { player, block: pane, cancel: false };
    (world.beforeEvents.playerInteractWithBlock as any).trigger(missingEv);
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);
    assert.equal(missingEv.cancel, false);

    // Corrupted JSON in bank state
    world.setDynamicProperty('bedrock_econ:bank_state', '{corrupted');
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);

    // Mismatched structureHash
    world.setDynamicProperty(
      'bedrock_econ:bank_state',
      JSON.stringify({ ...PRODUCTION_STATE, structureHash: 'wrong_hash' })
    );
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);

    // Unloaded block cell inside window
    world.setDynamicProperty('bedrock_econ:bank_state', JSON.stringify(PRODUCTION_STATE));
    deleteWorldBlock(DIM_OVERWORLD, abs(11, 2, 14));
    (world.beforeEvents.playerInteractWithBlock as any).trigger({ player, block: pane, cancel: false });
    await flushMicrotasks();
    assert.equal(store.openedForms.length, 0);

    // Direct helper check with throwing getter fails closed
    const badBlock = {
      dimension: { id: DIM_OVERWORLD },
      location: abs(11, 3, 14),
      get typeId(): string {
        throw new Error('native getter error');
      },
    } as unknown as Block;
    const plat = ensureGameplayStarted();
    assert.equal(
      handleTellerBlockInteraction({ player, block: badBlock, cancel: false } as any, plat),
      false
    );
    assert.equal(
      resolveTellerWindowBlock({
        block: badBlock,
        player: player as unknown as Player,
        state: PRODUCTION_STATE,
        layout: BANK_LAYOUT,
        stateMatchesLayout: () => true,
        isMaintenance: () => false,
        isTeller: (e: Entity) => plat.bank.isTeller(e),
        canUseTeller: (p: Player) => plat.bank.canUseTeller(p),
      }),
      undefined
    );
  });
});
