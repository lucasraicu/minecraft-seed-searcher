import assert from 'node:assert/strict';
import test from 'node:test';
import { system } from '@minecraft/server';
import {
  MockBankRuntime,
  MockEscrowPort,
  MockInventoryPort,
  MockPlayer,
  MockStoragePort,
  type MockItemStack,
} from './mock_minecraft.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { FinancialGateway } from '../../src/core/financial_gateway.js';
import { PlayerServices } from '../../src/core/player_services.js';
import type { ColumnRegistry, ColumnUnitRole, NativeColumnWitnessPort } from '../../src/core/player_storage_columns.js';
import type { InventoryPort, ItemDeliveryResult } from '../../src/core/ports.js';
import {
  SpecialRequestError,
  SpecialRequests,
  type RequestCustodyPlan,
  type RequestCustodyPort,
  type SpecialRequest,
} from '../../src/core/special_requests_engine.js';
import { DEFAULT_ECONOMY_CONFIG, type QuarantineRecord } from '../../src/core/types.js';
import { BANK_CARD_OWNER_PROPERTY } from '../../src/gameplay/bank_access.js';
import { listBankCollectionTargets } from '../../src/gameplay/teller_collection_bank.js';
import type { EconomyPlatform } from '../../src/gameplay/types.js';
import { RequestCustodyError } from '../../src/runtime/request_custody.js';

interface TestHarness {
  storage: MockStoragePort;
  escrow: MockEscrowPort;
  inventory: ControllableInventoryPort;
  engine: EconomyEngine<MockItemStack>;
  gateway: FinancialGateway<MockItemStack>;
  services: PlayerServices;
  custody: ControllableRequestCustody;
  requests: SpecialRequests;
  bank: MockBankRuntime;
  platform: EconomyPlatform;
  player: MockPlayer;
  account: string;
}

class ControllableInventoryPort extends MockInventoryPort {
  public capacityOverride?: (holderId: string, item: MockItemStack, requested: number) => number;
  public addItemOverride?: (holderId: string, item: MockItemStack) => ItemDeliveryResult<MockItemStack>;
  public canReceiveItemsOverride?: (holderId: string, items: MockItemStack[]) => boolean;

  public override getAvailableCapacity(holderId: string, itemTemplate: MockItemStack, requestedCount: number): number {
    if (this.capacityOverride) {
      return this.capacityOverride(holderId, itemTemplate, requestedCount);
    }
    return super.getAvailableCapacity(holderId, itemTemplate, requestedCount);
  }

  public override addItem(holderId: string, item: MockItemStack): ItemDeliveryResult<MockItemStack> {
    if (this.addItemOverride) {
      return this.addItemOverride(holderId, item);
    }
    return super.addItem(holderId, item);
  }

  public describeExactItem(item: MockItemStack): { identity: string; count: number } {
    return { identity: `${item.typeId}:${item.nameTag ?? ''}`, count: item.amount };
  }

  public canReceiveItems(holderId: string, items: MockItemStack[]): boolean {
    if (this.canReceiveItemsOverride) {
      return this.canReceiveItemsOverride(holderId, items);
    }
    return items.every((item) => this.getAvailableCapacity(holderId, item, item.amount) >= item.amount);
  }
}

class ControllableRequestCustody implements RequestCustodyPort {
  public prepareCollectionOverride?: (request: Readonly<SpecialRequest>) => RequestCustodyPlan;
  public collectOutcome: 'COMPLETE' | 'NO_EFFECT' | 'AMBIGUOUS' | 'THROW' = 'COMPLETE';
  public collectCalls = 0;

  prepareFulfillment(request: Readonly<SpecialRequest>, fulfiller: string): RequestCustodyPlan {
    return {
      manifest: JSON.stringify({ version: 1, requestId: request.id, fulfiller, phase: 'DELIVERY' }),
      execute: () => 'COMPLETE',
    };
  }

  prepareCollection(request: Readonly<SpecialRequest>): RequestCustodyPlan {
    if (this.prepareCollectionOverride) {
      return this.prepareCollectionOverride(request);
    }
    return {
      manifest: JSON.stringify({ version: 1, requestId: request.id, phase: 'COLLECTION' }),
      execute: () => {
        this.collectCalls++;
        if (this.collectOutcome === 'THROW') {
          throw new Error('Native container write failed');
        }
        return this.collectOutcome;
      },
    };
  }
}

function buildValidRegistry(): ColumnRegistry {
  const roles: readonly ColumnUnitRole[] = ['market1', 'market2', 'market3', 'job'];
  const columns = Array.from({ length: 20 }, (_, colIdx) => ({
    columnId: `col_${colIdx + 1}`,
    stallId: `stall_${colIdx + 1}`,
    units: roles.map((role, unitIdx) => ({
      unitId: `unit_${colIdx + 1}_${role}`,
      role,
      a: { x: colIdx * 10, y: 70 + unitIdx, z: 0 },
      b: { x: colIdx * 10 + 1, y: 70 + unitIdx, z: 0 },
      facing: 2 as const,
    })),
  }));
  return {
    version: 1,
    bankId: 'bank_main',
    dimension: 'minecraft:overworld',
    revision: 1,
    phase: 'READY',
    columns,
  };
}

function makeBankCard(ownerAccountId: string): MockItemStack & { getDynamicProperty(key: string): unknown } {
  const props = new Map<string, unknown>([[BANK_CARD_OWNER_PROPERTY, ownerAccountId]]);
  return {
    typeId: 'economy:bank_card',
    amount: 1,
    getDynamicProperty: (key: string) => props.get(key),
  };
}

function createCowHarness(playerId = 'p1'): TestHarness {
  const storage = new MockStoragePort();
  const escrow = new MockEscrowPort();
  const inventory = new ControllableInventoryPort();
  const engine = new EconomyEngine<MockItemStack>(
    storage,
    escrow,
    inventory as unknown as InventoryPort<MockItemStack>,
    { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' }
  );
  const initRes = engine.initialize();
  assert.equal(initRes.ok, true);

  const witness: NativeColumnWitnessPort = {
    queryUnitWitness: (_dimension, unit) => ({
      unitId: unit.unitId,
      loaded: true,
      size: 54,
      halvesMatched: true,
      emptySlotsCount: 54,
    }),
  };
  const gateway = new FinancialGateway<MockItemStack>(engine);
  const services = new PlayerServices(gateway, witness);
  const custody = new ControllableRequestCustody();
  const requests = new SpecialRequests(gateway, services, custody);
  const bank = new MockBankRuntime();

  const player = new MockPlayer(playerId, 'Alice');
  const account = `acc_${player.id}`;
  inventory.registerPlayer(player);

  // Commission bank, create account, deposit coins, activate card, register columns, enable requests.
  assert.equal(
    engine.commissionBank(
      'op_1',
      { x: -16, y: 64, z: -18 },
      { min: { x: -16, y: 64, z: -18 }, max: { x: 16, y: 95, z: 18 } },
      'hash_1',
      'minecraft:overworld'
    ).ok,
    true
  );
  engine.getOrCreateAccount(account, 'Alice');
  player.inventoryItems[0] = { typeId: 'minecraft:diamond', amount: 20 };
  assert.equal(engine.deposit(account, 20).ok, true);
  assert.equal(engine.activateBankCard(account).ok, true);
  player.inventoryItems[0] = makeBankCard(account);

  services.register(buildValidRegistry(), 'op_1', 1, 1000);
  services.enable(account, 'REQUESTS', 1, 1001);

  const platform: EconomyPlatform = {
    engine: engine as unknown as EconomyPlatform['engine'],
    inventory: inventory as unknown as EconomyPlatform['inventory'],
    services,
    requests,
    account: (p) => `acc_${p.id}`,
    bank,
    status: () => 'Active',
  };

  return { storage, escrow, inventory, engine, gateway, services, custody, requests, bank, platform, player, account };
}

function seedPendingRecovery(
  h: TestHarness,
  recoveryId: string,
  item: MockItemStack,
  reason = 'BUY_PARTIAL_DELIVERY_REMAINDER'
): void {
  const slotKey = `esc_rec_${recoveryId}`;
  h.escrow.deposit(slotKey, item);
  const rec: QuarantineRecord = {
    recoveryId,
    ownerAccountId: h.account,
    opId: `op_${recoveryId}`,
    escrowSlotKey: slotKey,
    itemPreview: {
      typeId: item.typeId,
      amount: item.amount,
      nameTag: item.nameTag,
    },
    count: item.amount,
    reason,
    status: 'PENDING',
    createdAt: 1000,
  };
  h.engine.getLedger().recoveries.set(recoveryId, rec);
  h.engine.commit();
}

function seedCargoRecovery(
  h: TestHarness,
  recoveryId: string,
  pieces: Array<{ slotKey: string; item: MockItemStack }>
): void {
  const components = pieces.map((p) => ({
    quantity: p.item.amount,
    nativeMaxStack: 64,
    identity: `${p.item.typeId}:${p.item.nameTag ?? ''}`,
    preview: {
      typeId: p.item.typeId,
      amount: p.item.amount,
      nameTag: p.item.nameTag,
    },
  }));
  for (const p of pieces) {
    h.escrow.deposit(p.slotKey, p.item);
  }
  const totalCount = pieces.reduce((sum, p) => sum + p.item.amount, 0);
  const rec: QuarantineRecord = {
    recoveryId,
    originStallId: 'stall_1',
    ownerAccountId: h.account,
    opId: `op_${recoveryId}`,
    escrowSlotKey: '',
    itemPreview: { typeId: pieces[0].item.typeId, amount: totalCount, nameTag: '§aPack\n\x00\x7fBundle' },
    count: totalCount,
    reason: 'BUY_PARTIAL_DELIVERY_REMAINDER',
    status: 'PENDING',
    createdAt: 1000,
    cargo: {
      version: 1,
      name: 'Starter Pack',
      components,
      pieces: pieces.map((p, index) => ({
        copyId: `copy_${index}`,
        component: index,
        escrowSlotKey: p.slotKey,
        count: p.item.amount,
        delivered: 0,
        phase: 'PENDING',
      })),
    },
  };
  h.engine.getLedger().recoveries.set(recoveryId, rec);
  h.engine.commit();
}

function seedPendingEarnings(h: TestHarness, amount: number, buyerId = 'buyer_earner'): number {
  let buyerAcc = `acc_${buyerId}`;
  if (!h.engine.getAccount(buyerAcc)) {
    const buyer = new MockPlayer(buyerId, 'Buyer');
    h.inventory.registerPlayer(buyer);
    h.engine.getOrCreateAccount(buyerAcc, 'Buyer');
    buyer.inventoryItems[0] = { typeId: 'minecraft:diamond', amount: 30 };
    assert.equal(h.engine.deposit(buyerAcc, 30).ok, true);
    assert.equal(h.engine.activateBankCard(buyerAcc).ok, true);
    h.services.enable(buyerAcc, 'REQUESTS', h.gateway.nextSequence(`services:${buyerAcc}`), 2000);
  }
  const postSeq = h.gateway.nextSequence(`requests_post:${buyerAcc}`);
  const posted = h.requests.post(buyerAcc, { typeId: 'minecraft:apple', count: 1 }, amount, postSeq, 2005);
  h.requests.fulfill(h.account, posted.id, posted.revision, 2006);
  return amount;
}

function seedCompletedRequest(h: TestHarness, itemTypeId: string, count: number, reward: number): SpecialRequest {
  const fulfiller = new MockPlayer('p2', 'Bob');
  const fulfillerAcc = `acc_${fulfiller.id}`;
  h.inventory.registerPlayer(fulfiller);
  h.engine.getOrCreateAccount(fulfillerAcc, 'Bob');
  h.engine.activateBankCard(fulfillerAcc);

  const postSeq = h.gateway.nextSequence(`requests_post:${h.account}`);
  const posted = h.requests.post(h.account, { typeId: itemTypeId, count }, reward, postSeq, 2000);
  h.requests.fulfill(fulfillerAcc, posted.id, posted.revision, 2001);
  return h.requests.get(posted.id);
}

async function withControlledOneTick<T>(
  fn: (flushNextTick: () => void) => Promise<T>
): Promise<T> {
  const original = system.runTimeout;
  const pending: Array<() => void> = [];
  (system as unknown as { runTimeout: (cb: () => void, ticks?: number) => number }).runTimeout = (
    cb: () => void,
    _ticks = 1
  ) => {
    pending.push(cb);
    return pending.length;
  };
  const flushNextTick = () => {
    const batch = pending.splice(0, pending.length);
    for (const cb of batch) cb();
  };
  try {
    return await fn(flushNextTick);
  } finally {
    (system as unknown as { runTimeout: typeof original }).runTimeout = original;
  }
}

test('lists only eligible owned targets, sanitizes labels, and isolates accounts', () => {
  const h = createCowHarness();
  const ledger = h.engine.getLedger();
  seedPendingEarnings(h, 75);

  seedPendingRecovery(h, 'rec_clean', {
    typeId: 'minecraft:apple',
    amount: 5,
    nameTag: '\n§cFresh\x00\x1bApples\x7f',
  });
  seedPendingRecovery(h, 'rec_ctrl_only', {
    typeId: 'minecraft:golden_carrot',
    amount: 3,
    nameTag: '§a\n\x00\x7f',
  });
  // Non-PENDING recovery must not appear.
  ledger.recoveries.set('rec_blocked', {
    recoveryId: 'rec_blocked',
    ownerAccountId: h.account,
    opId: 'op_blocked',
    escrowSlotKey: '',
    itemPreview: { typeId: 'minecraft:diamond', amount: 1 },
    count: 1,
    reason: 'AMBIGUITY',
    status: 'BLOCKED',
    createdAt: 1000,
  });

  // Other player's COMPLETE request + own OPEN request + own COMPLETE request.
  const completeJob = seedCompletedRequest(h, 'minecraft:carrot', 12, 15);
  const openSeq = h.gateway.nextSequence(`requests_post:${h.account}`);
  h.requests.post(h.account, { typeId: 'minecraft:bread', count: 4 }, 10, openSeq, 2000);

  const otherPlayer = new MockPlayer('other', 'Mallory');
  const otherAcc = `acc_${otherPlayer.id}`;
  h.inventory.registerPlayer(otherPlayer);
  h.engine.getOrCreateAccount(otherAcc, 'Mallory');
  otherPlayer.inventoryItems[0] = { typeId: 'minecraft:diamond', amount: 5 };
  h.engine.deposit(otherAcc, 5);
  h.engine.activateBankCard(otherAcc);
  h.services.enable(otherAcc, 'REQUESTS', 1, 2002);
  const otherJob = h.requests.post(otherAcc, { typeId: 'minecraft:potato', count: 8 }, 10, 1, 2003);
  h.requests.fulfill('acc_p2', otherJob.id, otherJob.revision, 2004);

  const targets = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });

  assert.deepEqual(
    targets.map((t) => ({ kind: t.kind, label: t.label, quantity: t.quantity })),
    [
      { kind: 'earnings', label: 'Sale earnings', quantity: 75 },
      { kind: 'recovery', label: 'Fresh Apples', quantity: 5 },
      { kind: 'recovery', label: 'Golden Carrot', quantity: 3 },
      { kind: 'request', label: 'Carrot', quantity: 12 },
    ]
  );
  assert.equal(targets[3].key, completeJob.id);
  for (const t of targets) {
    assert.equal(/[\x00-\x1f\x7f-\x9f§]/.test(t.label), false);
  }

  // Account mismatch returns nothing.
  assert.deepEqual(
    listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: otherAcc,
      valid: () => true,
    }),
    []
  );
});

test('earnings adapter collects exact quoted revision, rejects stale concurrent changes, and guards access/frozen state', async () => {
  const h = createCowHarness();
  seedPendingEarnings(h, 40);

  let allowValid = true;
  const [target] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => allowValid,
  });
  assert.equal(target.kind, 'earnings');

  // Valid false -> access-lost, nothing written.
  allowValid = false;
  assert.deepEqual(await target.collect(), { status: 'access-lost', delivered: 0 });
  assert.equal(h.engine.getBalance(h.account).ok && h.engine.getBalance(h.account).value.pendingCoins, 40);

  // Valid restored -> collects quoted 40 coins.
  allowValid = true;
  const first = await target.collect();
  assert.deepEqual(first, { status: 'collected', delivered: 40 });
  assert.equal(h.bank.displaysRefreshed, 1);
  const balAfter = h.engine.getBalance(h.account);
  assert.equal(balAfter.ok && balAfter.value.coins, 240);
  assert.equal(balAfter.ok && balAfter.value.pendingCoins, 0);

  // Re-invoking the same closure is stale/idempotent.
  assert.deepEqual(await target.collect(), { status: 'stale', delivered: 0 });

  // Concurrent revision change before collect leaves new earnings untouched.
  seedPendingEarnings(h, 30);
  const [target2] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  seedPendingEarnings(h, 25);
  assert.deepEqual(await target2.collect(), { status: 'stale', delivered: 0 });
  const balUntouched = h.engine.getBalance(h.account);
  assert.equal(balUntouched.ok && balUntouched.value.pendingCoins, 55);

  // Fenced account -> held.
  const [target3] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  (h.engine as unknown as { fencedAccounts: Set<string> }).fencedAccounts.add(h.account);
  assert.deepEqual(await target3.collect(), { status: 'held', delivered: 0 });
});

test('single recovery supports no-space waiting+retry, partial+re-quote, stale inside callback, access-lost inside callback, and held crash', async () => {
  const h = createCowHarness();
  seedPendingRecovery(h, 'rec_1', { typeId: 'minecraft:emerald', amount: 10 });

  // 1. No-space -> waiting, custody intact; retry after making space -> collected.
  h.inventory.capacityOverride = () => 0;
  const [target1] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  assert.deepEqual(await target1.collect(), { status: 'waiting', delivered: 0 });
  assert.equal(h.escrow.has('esc_rec_rec_1'), true);
  assert.equal(h.engine.getRecoveryEntries(h.account)[0].status, 'PENDING');

  h.inventory.capacityOverride = undefined;
  assert.deepEqual(await target1.collect(), { status: 'collected', delivered: 10 });
  assert.equal(h.engine.getRecoveryEntries(h.account)[0].status, 'CLAIMED');
  assert.equal(h.escrow.has('esc_rec_rec_1'), false);

  // 2. Partial delivery -> honest delivered count, old closure becomes stale, fresh re-quote collects remainder.
  seedPendingRecovery(h, 'rec_partial', { typeId: 'minecraft:gold_ingot', amount: 10 });
  let partialOnce = true;
  h.inventory.addItemOverride = (holderId, item) => {
    if (partialOnce) {
      partialOnce = false;
      const p = h.inventory.getPlayer(holderId)!;
      p.inventoryItems[2] = { typeId: item.typeId, amount: 4 };
      return {
        success: false,
        overflowCount: 6,
        deliveredCount: 4,
        remainderCount: 6,
        remainderItem: { typeId: item.typeId, amount: 6 },
      };
    }
    return MockInventoryPort.prototype.addItem.call(h.inventory, holderId, item);
  };
  const [partialTarget] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  assert.deepEqual(await partialTarget.collect(), { status: 'partial', delivered: 4 });
  const partialRow = h.engine.getRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_partial')!;
  assert.equal(partialRow.status, 'PENDING');
  assert.equal(partialRow.count, 6);

  // Old closure must reject mutated fingerprint as stale.
  assert.deepEqual(await partialTarget.collect(), { status: 'stale', delivered: 0 });

  // Fresh quote collects remaining 6.
  h.inventory.addItemOverride = undefined;
  const [freshPartialTarget] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  assert.equal(freshPartialTarget.quantity, 6);
  assert.deepEqual(await freshPartialTarget.collect(), { status: 'collected', delivered: 6 });

  // 3. Inside-callback revalidation: valid becomes false during 1-tick delay before claimRecoveryItem runs.
  seedPendingRecovery(h, 'rec_tick_valid', { typeId: 'minecraft:iron_ingot', amount: 8 });
  await withControlledOneTick(async (flushNextTick) => {
    let validNow = true;
    const [tickTarget] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => validNow,
    });
    const promise = tickTarget.collect();
    validNow = false;
    flushNextTick();
    assert.deepEqual(await promise, { status: 'access-lost', delivered: 0 });
  });
  assert.equal(h.engine.getRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_tick_valid')!.status, 'PENDING');

  // 4. Inside-callback revalidation: concurrent modification during 1-tick delay -> stale.
  await withControlledOneTick(async (flushNextTick) => {
    const [tickStaleTarget] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    const promise = tickStaleTarget.collect();
    const rec = h.engine.getRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_tick_valid')!;
    rec.count = 7;
    flushNextTick();
    assert.deepEqual(await promise, { status: 'stale', delivered: 0 });
    rec.count = 8;
  });

  // 5. Held / ambiguous delivery throw -> quarantines, returns held, never retries.
  h.inventory.addItemOverride = () => {
    throw new Error('Container write crashed mid-delivery');
  };
  const [crashTarget] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  assert.deepEqual(await crashTarget.collect(), { status: 'held', delivered: 0 });
  const blockedRec = h.engine.getRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_tick_valid')!;
  assert.equal(blockedRec.status, 'BLOCKED');
  h.inventory.addItemOverride = undefined;
  assert.deepEqual(await crashTarget.collect(), { status: 'held', delivered: 0 });
});

test('cargo recovery handles multi-piece collection, partial+no-space, concurrent change between ticks, and held crash on second piece', async () => {
  // 1. Multi-piece happy path + clean label.
  {
    const h = createCowHarness();
    seedCargoRecovery(h, 'cargo_ok', [
      { slotKey: 'esc_c1', item: { typeId: 'minecraft:diamond', amount: 4 } },
      { slotKey: 'esc_c2', item: { typeId: 'minecraft:emerald', amount: 6 } },
    ]);
    const [target] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    assert.equal(target.label, 'Starter Pack');
    assert.equal(target.quantity, 10);
    assert.deepEqual(await target.collect(), { status: 'collected', delivered: 10 });
    assert.equal(h.engine.getRecoveryEntries(h.account)[0].status, 'CLAIMED');
  }

  // 2. Partial cargo: piece 0 delivers 4, then piece 1 hits no-space -> partial(4), retry collects 6.
  {
    const h = createCowHarness();
    seedCargoRecovery(h, 'cargo_partial', [
      { slotKey: 'esc_p1', item: { typeId: 'minecraft:diamond', amount: 4 } },
      { slotKey: 'esc_p2', item: { typeId: 'minecraft:emerald', amount: 6 } },
    ]);
    let calls = 0;
    h.inventory.canReceiveItemsOverride = () => {
      calls++;
      return calls === 1;
    };
    const [target] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    assert.deepEqual(await target.collect(), { status: 'partial', delivered: 4 });
    const row = h.engine.getRecoveryEntries(h.account)[0];
    assert.equal(row.status, 'PENDING');
    assert.equal(row.count, 6);

    h.inventory.canReceiveItemsOverride = undefined;
    const [retryTarget] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    assert.equal(retryTarget.quantity, 6);
    assert.deepEqual(await retryTarget.collect(), { status: 'collected', delivered: 6 });
  }

  // 3. Concurrent change between cargo ticks -> stale with honest delivered count from piece 0.
  {
    const h = createCowHarness();
    seedCargoRecovery(h, 'cargo_concurrent', [
      { slotKey: 'esc_k1', item: { typeId: 'minecraft:diamond', amount: 4 } },
      { slotKey: 'esc_k2', item: { typeId: 'minecraft:emerald', amount: 6 } },
    ]);
    await withControlledOneTick(async (flushNextTick) => {
      const [target] = listBankCollectionTargets({
        player: h.player as any,
        platform: h.platform,
        account: h.account,
        valid: () => true,
      });
      const promise = target.collect();
      // Tick 0 claims piece 0 (4 diamonds).
      flushNextTick();
      await Promise.resolve();
      await Promise.resolve();
      // Mutate piece 1 before tick 1 runs.
      const rec = h.engine.getRecoveryEntries(h.account)[0];
      rec.cargo!.pieces[1].delivered = 1;
      flushNextTick();
      assert.deepEqual(await promise, { status: 'stale', delivered: 4 });
    });
  }

  // 4. Held crash on second cargo piece -> stops immediately, no retry, honest delivered count.
  {
    const h = createCowHarness();
    seedCargoRecovery(h, 'cargo_crash', [
      { slotKey: 'esc_x1', item: { typeId: 'minecraft:diamond', amount: 4 } },
      { slotKey: 'esc_x2', item: { typeId: 'minecraft:emerald', amount: 6 } },
    ]);
    let addCalls = 0;
    h.inventory.addItemOverride = (holderId, item) => {
      addCalls++;
      if (addCalls === 2) {
        throw new Error('Ambiguous second piece delivery');
      }
      return MockInventoryPort.prototype.addItem.call(h.inventory, holderId, item);
    };
    const [target] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    assert.deepEqual(await target.collect(), { status: 'held', delivered: 4 });
    assert.equal(addCalls, 2);
    const rec = h.engine.getRecoveryEntries(h.account)[0];
    assert.equal(rec.status, 'BLOCKED');
    assert.equal(rec.cargo!.pieces[0].phase, 'CLAIMED');
    assert.equal(rec.cargo!.pieces[1].phase, 'BLOCKED');
  }
});

test('request adapter enforces requireBankAccess, inside-callback revalidation, revision checks, NO_EFFECT waiting+retry, and HELD ambiguity', async () => {
  // 1. Happy path + idempotent stale re-invocation.
  {
    const h = createCowHarness();
    const job = seedCompletedRequest(h, 'minecraft:carrot', 16, 20);
    const [target] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    assert.equal(target.kind, 'request');
    assert.equal(target.key, job.id);
    assert.deepEqual(await target.collect(), { status: 'collected', delivered: 16 });
    assert.equal(h.requests.get(job.id).status, 'COLLECTED');
    assert.deepEqual(await target.collect(), { status: 'stale', delivered: 0 });
  }

  // 2. Carried card removed before collect AND inside 1-tick callback -> access-lost without touching request.
  {
    const h = createCowHarness();
    const job = seedCompletedRequest(h, 'minecraft:carrot', 8, 15);
    const [target] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });

    // Missing card before collect.
    const savedCard = h.player.inventoryItems[0];
    h.player.inventoryItems[0] = undefined;
    assert.deepEqual(await target.collect(), { status: 'access-lost', delivered: 0 });
    assert.equal(h.requests.get(job.id).status, 'COMPLETE');

    // Card present before collect, dropped during 1-tick delay before callback runs.
    h.player.inventoryItems[0] = savedCard;
    await withControlledOneTick(async (flushNextTick) => {
      const promise = target.collect();
      h.player.inventoryItems[0] = undefined;
      flushNextTick();
      assert.deepEqual(await promise, { status: 'access-lost', delivered: 0 });
    });
    assert.equal(h.custody.collectCalls, 0);
    assert.equal(h.requests.get(job.id).status, 'COMPLETE');
  }

  // 3. Stale revision inside 1-tick callback -> stale without invoking collect.
  {
    const h = createCowHarness();
    const job = seedCompletedRequest(h, 'minecraft:carrot', 8, 15);
    await withControlledOneTick(async (flushNextTick) => {
      const [target] = listBankCollectionTargets({
        player: h.player as any,
        platform: h.platform,
        account: h.account,
        valid: () => true,
      });
      const promise = target.collect();
      // Another flow collects the request during the 1-tick wait.
      h.requests.collect(h.account, job.id, job.revision, 3000);
      flushNextTick();
      assert.deepEqual(await promise, { status: 'stale', delivered: 0 });
    });
    assert.equal(h.custody.collectCalls, 1);
  }

  // 4. Proved no-space (prepareCollection) and proved NO_EFFECT (plan.execute) -> waiting, then retry collects.
  {
    const h = createCowHarness();
    const job = seedCompletedRequest(h, 'minecraft:carrot', 10, 15);
    h.custody.prepareCollectionOverride = () => {
      throw new RequestCustodyError('INSUFFICIENT_ITEM_SPACE', 'Make room for the entire delivery before collecting. Nothing was moved.');
    };
    const [noSpaceTarget] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    assert.deepEqual(await noSpaceTarget.collect(), { status: 'waiting', delivered: 0 });
    assert.equal(h.requests.get(job.id).revision, job.revision);

    // Now test source-proved NO_EFFECT during execute(), which rolls back to COMPLETE with revision + 2.
    h.custody.prepareCollectionOverride = undefined;
    h.custody.collectOutcome = 'NO_EFFECT';
    assert.deepEqual(await noSpaceTarget.collect(), { status: 'waiting', delivered: 0 });
    const afterNoEffect = h.requests.get(job.id);
    assert.equal(afterNoEffect.status, 'COMPLETE');
    assert.equal(afterNoEffect.revision, job.revision + 2);

    // Old closure with revision 2 is now stale; fresh quote collects.
    assert.deepEqual(await noSpaceTarget.collect(), { status: 'stale', delivered: 0 });
    h.custody.collectOutcome = 'COMPLETE';
    const [freshTarget] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    assert.deepEqual(await freshTarget.collect(), { status: 'collected', delivered: 10 });
    assert.equal(h.requests.get(job.id).status, 'COLLECTED');
  }

  // 5. Ambiguous / crash execute() -> transitions to HELD, returns held, never retries.
  {
    const h = createCowHarness();
    const job = seedCompletedRequest(h, 'minecraft:carrot', 10, 15);
    h.custody.collectOutcome = 'THROW';
    const [target] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });
    assert.deepEqual(await target.collect(), { status: 'held', delivered: 0 });
    assert.equal(h.custody.collectCalls, 1);
    assert.equal(h.requests.get(job.id).status, 'HELD');
    h.custody.collectOutcome = 'COMPLETE';
    assert.deepEqual(await target.collect(), { status: 'held', delivered: 0 });
    assert.equal(h.custody.collectCalls, 1);
  }
});

test('earnings honors unchanged pending amount after unrelated available balance revision bumps, but rejects changed pending amount', async () => {
  const h = createCowHarness();
  seedPendingEarnings(h, 40);

  const [target] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });

  // Unrelated available balance mutation bumps account.revision without changing pendingCoins (40).
  h.player.inventoryItems[1] = { typeId: 'minecraft:diamond', amount: 5 };
  assert.equal(h.engine.deposit(h.account, 5).ok, true);
  assert.equal(h.engine.getBalance(h.account).ok && h.engine.getBalance(h.account).value.pendingCoins, 40);

  assert.deepEqual(await target.collect(), { status: 'collected', delivered: 40 });
  const balAfter = h.engine.getBalance(h.account);
  assert.equal(balAfter.ok && balAfter.value.pendingCoins, 0);
  assert.equal(balAfter.ok && balAfter.value.coins, 290);

  // Changed pendingCoins (either increased or reduced) must still be rejected as stale.
  seedPendingEarnings(h, 30);
  const [reducedTarget] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  assert.equal(h.engine.adminTakeCoins('op_1', h.account, 300, 'adjust').ok, true);
  assert.equal(h.engine.getBalance(h.account).ok && h.engine.getBalance(h.account).value.pendingCoins, 20);
  assert.deepEqual(await reducedTarget.collect(), { status: 'stale', delivered: 0 });
  assert.equal(h.engine.getBalance(h.account).ok && h.engine.getBalance(h.account).value.pendingCoins, 20);
});

test('single recovery retains witnessed delivered count when post-claim observation throws and never retries', async () => {
  // 1. Full delivery confirmed (10), then post-claim getRecoveryEntries throws -> held with delivered: 10.
  {
    const h = createCowHarness('rec_obs_full');
    seedPendingRecovery(h, 'rec_obs_1', { typeId: 'minecraft:emerald', amount: 10 });
    const [target] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });

    const origGetRecoveryEntries = h.engine.getRecoveryEntries.bind(h.engine);
    let getCalls = 0;
    let claimCalls = 0;
    const origClaim = h.engine.claimRecoveryItem.bind(h.engine);
    h.engine.claimRecoveryItem = ((accountId: string, recoveryId: string) => {
      claimCalls++;
      return origClaim(accountId, recoveryId);
    }) as typeof h.engine.claimRecoveryItem;
    h.engine.getRecoveryEntries = ((accountId: string) => {
      getCalls++;
      // Call 1: pre-callback validateRecoveryForClaim; Call 2: in-callback validateRecoveryForClaim;
      // Call 3: post-claim findRecoveryEntry -> throw!
      if (getCalls === 3) {
        throw new Error('Post-claim recovery observation failure');
      }
      return origGetRecoveryEntries(accountId);
    }) as typeof h.engine.getRecoveryEntries;

    assert.deepEqual(await target.collect(), { status: 'held', delivered: 10 });
    assert.equal(claimCalls, 1);
    assert.equal(origGetRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_obs_1')?.status, 'CLAIMED');
    // Re-invoking old closure never retries or delivers again.
    assert.deepEqual(await target.collect(), { status: 'stale', delivered: 0 });
    assert.equal(claimCalls, 1);
  }

  // 2. Partial delivery confirmed (4 of 10), then post-claim observation throws -> held with delivered: 4.
  {
    const h = createCowHarness('rec_obs_partial');
    seedPendingRecovery(h, 'rec_obs_part', { typeId: 'minecraft:gold_ingot', amount: 10 });
    h.inventory.addItemOverride = (holderId, item) => {
      const p = h.inventory.getPlayer(holderId)!;
      p.inventoryItems[2] = { typeId: item.typeId, amount: 4 };
      return {
        success: false,
        overflowCount: 6,
        deliveredCount: 4,
        remainderCount: 6,
        remainderItem: { typeId: item.typeId, amount: 6 },
      };
    };
    const [target] = listBankCollectionTargets({
      player: h.player as any,
      platform: h.platform,
      account: h.account,
      valid: () => true,
    });

    const origGetRecoveryEntries = h.engine.getRecoveryEntries.bind(h.engine);
    let getCalls = 0;
    h.engine.getRecoveryEntries = ((accountId: string) => {
      getCalls++;
      if (getCalls === 3) {
        throw new Error('Post-partial observation failure');
      }
      return origGetRecoveryEntries(accountId);
    }) as typeof h.engine.getRecoveryEntries;

    assert.deepEqual(await target.collect(), { status: 'held', delivered: 4 });
    const row = origGetRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_obs_part')!;
    assert.equal(row.status, 'PENDING');
    assert.equal(row.count, 6);
  }
});

test('request adapter classifies source-owned typed error codes regardless of message text and holds on untyped English strings', async () => {
  const h = createCowHarness('req_typed');
  const job = seedCompletedRequest(h, 'minecraft:carrot', 10, 15);
  const [target] = listBankCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });

  // 1. Plain untyped Error with the old English substring MUST now hold (no English substring matching).
  h.custody.prepareCollectionOverride = () => {
    throw new Error('Make room for the entire delivery before collecting. Nothing was moved.');
  };
  assert.deepEqual(await target.collect(), { status: 'held', delivered: 0 });

  // 2. Typed RequestCustodyError('INSUFFICIENT_ITEM_SPACE') with completely different wording -> waiting.
  h.custody.prepareCollectionOverride = () => {
    throw new RequestCustodyError('INSUFFICIENT_ITEM_SPACE', 'Custom non-English capacity text');
  };
  assert.deepEqual(await target.collect(), { status: 'waiting', delivered: 0 });

  // 3. Typed SpecialRequestError codes with completely different wording map deterministically.
  const origCollect = h.requests.collect.bind(h.requests);
  let customError: Error | undefined;
  h.requests.collect = ((poster, id, rev, now) => {
    if (customError) throw customError;
    return origCollect(poster, id, rev, now);
  }) as typeof h.requests.collect;

  customError = new SpecialRequestError('CUSTODY_NO_EFFECT', 'Completely changed no-effect text');
  assert.deepEqual(await target.collect(), { status: 'waiting', delivered: 0 });

  customError = new SpecialRequestError('REQUEST_NOT_COLLECTIBLE', 'Completely changed collectible text');
  assert.deepEqual(await target.collect(), { status: 'stale', delivered: 0 });

  customError = new SpecialRequestError('REQUEST_CHANGED_BEFORE_CUSTODY', 'Completely changed race text');
  assert.deepEqual(await target.collect(), { status: 'stale', delivered: 0 });

  customError = new SpecialRequestError('REQUEST_UNAVAILABLE', 'Completely changed missing text');
  assert.deepEqual(await target.collect(), { status: 'stale', delivered: 0 });

  // CUSTODY_HELD holds even if message text resembles capacity wording.
  customError = new SpecialRequestError('CUSTODY_HELD', 'Make room for the entire delivery before collecting');
  assert.deepEqual(await target.collect(), { status: 'held', delivered: 0 });

  // Plain untyped Error matching old stale text also holds.
  customError = new Error('Delivery changed or cannot be collected');
  assert.deepEqual(await target.collect(), { status: 'held', delivered: 0 });

  // Clean up and verify normal collection succeeds.
  customError = undefined;
  h.custody.prepareCollectionOverride = undefined;
  assert.deepEqual(await target.collect(), { status: 'collected', delivered: 10 });
  assert.equal(h.requests.get(job.id).status, 'COLLECTED');
});
