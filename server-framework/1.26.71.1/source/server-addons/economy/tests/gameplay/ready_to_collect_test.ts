import assert from 'node:assert/strict';
import test from 'node:test';
import { FormCancelationReason } from '@minecraft/server';
import { ActionFormData, MessageFormData } from '@minecraft/server-ui';
import { EconomyEngine } from '../../src/core/engine.js';
import { FinancialGateway } from '../../src/core/financial_gateway.js';
import { PlayerServices } from '../../src/core/player_services.js';
import type { ColumnRegistry, ColumnUnitRole, NativeColumnWitnessPort } from '../../src/core/player_storage_columns.js';
import type { InventoryPort, ItemDeliveryResult } from '../../src/core/ports.js';
import {
  SpecialRequests,
  type RequestCustodyPlan,
  type RequestCustodyPort,
  type SpecialRequest,
} from '../../src/core/special_requests_engine.js';
import { DEFAULT_ECONOMY_CONFIG, type QuarantineRecord } from '../../src/core/types.js';
import { BANK_CARD_OWNER_PROPERTY } from '../../src/gameplay/bank_access.js';
import { openCardUI } from '../../src/gameplay/card_ui.js';
import {
  formatCollectionReceipt,
  listTellerCollectionTargets,
  openReadyToCollect,
  runTellerCollection,
} from '../../src/gameplay/ready_to_collect.js';
import type { TellerCollectionTarget } from '../../src/gameplay/teller_collection_types.js';
import { openTellerMenu } from '../../src/gameplay/teller_ui.js';
import type { EconomyPlatform } from '../../src/gameplay/types.js';
import { SessionManager } from '../../src/gameplay/validation.js';
import {
  MockBankRuntime,
  MockEscrowPort,
  MockInventoryPort,
  MockPlayer,
  MockStoragePort,
  type MockItemStack,
} from './mock_minecraft.js';

class ControllableInventoryPort extends MockInventoryPort {
  public capacityOverride?: (holderId: string, item: MockItemStack, requested: number) => number;
  public addItemOverride?: (holderId: string, item: MockItemStack) => ItemDeliveryResult<MockItemStack>;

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
    return items.every((item) => this.getAvailableCapacity(holderId, item, item.amount) >= item.amount);
  }
}

class ControllableRequestCustody implements RequestCustodyPort {
  public collectOutcome: 'COMPLETE' | 'NO_EFFECT' | 'AMBIGUOUS' | 'THROW' = 'COMPLETE';

  prepareFulfillment(request: Readonly<SpecialRequest>, fulfiller: string): RequestCustodyPlan {
    return {
      manifest: JSON.stringify({ version: 1, requestId: request.id, fulfiller, phase: 'DELIVERY' }),
      execute: () => 'COMPLETE',
    };
  }

  prepareCollection(request: Readonly<SpecialRequest>): RequestCustodyPlan {
    return {
      manifest: JSON.stringify({ version: 1, requestId: request.id, phase: 'COLLECTION' }),
      execute: () => {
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

interface Harness {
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

function createHarness(playerId = 'rtc_p1'): Harness {
  const storage = new MockStoragePort();
  const escrow = new MockEscrowPort();
  const inventory = new ControllableInventoryPort();
  const engine = new EconomyEngine<MockItemStack>(
    storage,
    escrow,
    inventory as unknown as InventoryPort<MockItemStack>,
    { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' }
  );
  assert.equal(engine.initialize().ok, true);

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

  return { escrow, inventory, engine, gateway, services, custody, requests, bank, platform, player, account };
}

function seedPendingEarnings(h: Harness, amount: number, buyerId = 'buyer_earner'): void {
  const buyerAcc = `acc_${buyerId}`;
  if (!h.engine.getAccount(buyerAcc)) {
    const buyer = new MockPlayer(buyerId, 'Buyer');
    h.inventory.registerPlayer(buyer);
    h.engine.getOrCreateAccount(buyerAcc, 'Buyer');
    buyer.inventoryItems[0] = { typeId: 'minecraft:diamond', amount: 40 };
    assert.equal(h.engine.deposit(buyerAcc, 40).ok, true);
    assert.equal(h.engine.activateBankCard(buyerAcc).ok, true);
    h.services.enable(buyerAcc, 'REQUESTS', h.gateway.nextSequence(`services:${buyerAcc}`), 2000);
  }
  const postSeq = h.gateway.nextSequence(`requests_post:${buyerAcc}`);
  const posted = h.requests.post(buyerAcc, { typeId: 'minecraft:apple', count: 1 }, amount, postSeq, 2005);
  h.requests.fulfill(h.account, posted.id, posted.revision, 2006);
}

function seedPendingRecovery(h: Harness, recoveryId: string, item: MockItemStack): void {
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
    reason: 'BUY_PARTIAL_DELIVERY_REMAINDER',
    status: 'PENDING',
    createdAt: 1000,
  };
  h.engine.getLedger().recoveries.set(recoveryId, rec);
  h.engine.commit();
}

function seedCompletedRequest(h: Harness, itemTypeId: string, count: number, reward: number): SpecialRequest {
  const fulfillerId = 'fulfiller_p2';
  const fulfillerAcc = `acc_${fulfillerId}`;
  if (!h.engine.getAccount(fulfillerAcc)) {
    const fulfiller = new MockPlayer(fulfillerId, 'Bob');
    h.inventory.registerPlayer(fulfiller);
    h.engine.getOrCreateAccount(fulfillerAcc, 'Bob');
    h.engine.activateBankCard(fulfillerAcc);
  }
  const postSeq = h.gateway.nextSequence(`requests_post:${h.account}`);
  const posted = h.requests.post(h.account, { typeId: itemTypeId, count }, reward, postSeq, 2000);
  h.requests.fulfill(fulfillerAcc, posted.id, posted.revision, 2001);
  return h.requests.get(posted.id);
}

interface RecordedForm {
  kind: 'action' | 'confirm';
  titleText?: string;
  bodyText?: string;
  buttons?: Array<{ text: string; icon?: string }>;
  btn1?: string;
  btn2?: string;
}

type ActionDriver = (form: ActionFormData, index: number) => unknown | Promise<unknown>;
type ConfirmDriver = (form: MessageFormData, index: number) => unknown | Promise<unknown>;

async function withMockForms(
  onAction: ActionDriver,
  onConfirm: ConfirmDriver,
  run: (forms: RecordedForm[]) => Promise<void>
): Promise<void> {
  const origAction = ActionFormData.prototype.show;
  const origConfirm = MessageFormData.prototype.show;
  const forms: RecordedForm[] = [];
  let actionIdx = 0;
  let confirmIdx = 0;

  ActionFormData.prototype.show = async function () {
    forms.push({
      kind: 'action',
      titleText: this.titleText,
      bodyText: this.bodyText,
      buttons: [...this.buttons],
    });
    return onAction(this, actionIdx++);
  };
  MessageFormData.prototype.show = async function () {
    forms.push({
      kind: 'confirm',
      titleText: this.titleText,
      bodyText: this.bodyText,
      btn1: this.btn1,
      btn2: this.btn2,
    });
    return onConfirm(this, confirmIdx++);
  };

  try {
    await run(forms);
  } finally {
    ActionFormData.prototype.show = origAction;
    MessageFormData.prototype.show = origConfirm;
  }
}

test('teller Ready to collect shows all six target kinds, live counts, item names, icons, truthful units, and review screen', async () => {
  const h = createHarness();
  const calls: string[] = [];
  const targets: TellerCollectionTarget[] = [
    {
      kind: 'earnings',
      key: 'earn_1',
      label: 'Sale earnings',
      quantity: 75,
      icon: 'textures/items/gold_ingot',
      collect: async () => {
        calls.push('earnings');
        return { status: 'collected', delivered: 75 };
      },
    },
    {
      kind: 'recovery',
      key: 'rec_1',
      label: 'Diamond Pickaxe',
      quantity: 2,
      icon: 'textures/items/diamond_pickaxe',
      collect: async () => {
        calls.push('recovery');
        return { status: 'collected', delivered: 2 };
      },
    },
    {
      kind: 'request',
      key: 'req_1',
      label: 'Oak Log',
      quantity: 16,
      icon: 'textures/blocks/log_oak',
      collect: async () => {
        calls.push('request');
        return { status: 'collected', delivered: 16 };
      },
    },
    {
      kind: 'auction',
      key: 'auc_1',
      label: 'Curing Pack',
      quantity: 1,
      icon: 'textures/items/apple_golden',
      collect: async () => {
        calls.push('auction');
        return { status: 'collected', delivered: 1 };
      },
    },
    {
      kind: 'cache',
      key: 'cache_1',
      label: 'Alpha Hunting Cache',
      quantity: 1,
      icon: 'textures/blocks/chest_front',
      collect: async () => {
        calls.push('cache');
        return { status: 'collected', delivered: 1 };
      },
    },
    {
      kind: 'trophy',
      key: 'trophy_1',
      label: "Outlaw Bob's Head",
      quantity: 1,
      icon: 'textures/items/skull_char',
      collect: async () => {
        calls.push('trophy');
        return { status: 'collected', delivered: 1 };
      },
    },
  ];

  // Player has 1 card in slot 0 -> 35 free slots.
  let confirmCalls = 0;
  await withMockForms(
    async (_form, idx) => {
      if (idx === 0) return { canceled: false, selection: 0 }; // Collect all
      return { canceled: true }; // Close receipt
    },
    async () => {
      confirmCalls++;
      return { canceled: false, selection: 0 }; // Confirm
    },
    async (forms) => {
      await openReadyToCollect(h.player as any, h.platform, {
        origin: 'teller',
        listTargets: () => targets,
      });

      assert.equal(confirmCalls, 1);
      assert.deepEqual(calls, ['earnings', 'recovery', 'request', 'auction', 'cache', 'trophy']);

      const mainForm = forms[0];
      assert.equal(mainForm.titleText, 'Central Bank · Ready to collect');
      assert.ok(mainForm.bodyText?.includes('Free inventory slots: 35'));
      assert.ok(mainForm.bodyText?.includes('Sale earnings: 75 coins'));
      assert.ok(mainForm.bodyText?.includes('Item recovery: 1 (2 items)'));
      assert.ok(mainForm.bodyText?.includes('Fulfilled requests: 1 (16 items)'));
      assert.ok(mainForm.bodyText?.includes('Auction winnings: 1 reward'));
      assert.ok(mainForm.bodyText?.includes('Hunting caches: 1 cache'));
      assert.ok(mainForm.bodyText?.includes('Bounty trophies: 1 trophy'));
      assert.ok(mainForm.bodyText?.includes('Lottery and Colosseum coins are paid automatically'));

      const buttons = mainForm.buttons ?? [];
      assert.match(buttons[0].text, /^Collect all/);
      assert.match(buttons[1].text, /^Sale earnings/);
      assert.match(buttons[1].text, /75 coins/);
      assert.equal(buttons[1].icon, 'textures/items/gold_ingot');
      assert.match(buttons[2].text, /^Diamond Pickaxe/);
      assert.match(buttons[2].text, /2 items/);
      assert.equal(buttons[2].icon, 'textures/items/diamond_pickaxe');
      assert.match(buttons[3].text, /^Oak Log/);
      assert.match(buttons[3].text, /16 items/);
      assert.equal(buttons[3].icon, 'textures/blocks/log_oak');
      assert.match(buttons[4].text, /^Curing Pack/);
      assert.match(buttons[4].text, /1 reward/);
      assert.equal(buttons[4].icon, 'textures/items/apple_golden');
      assert.match(buttons[5].text, /^Alpha Hunting Cache/);
      assert.match(buttons[5].text, /1 cache/);
      assert.match(buttons[6].text, /^Outlaw Bob's Head/);
      assert.match(buttons[6].text, /1 trophy/);
      assert.equal(buttons[7].text, 'Close');

      const reviewForm = forms[1];
      assert.equal(reviewForm.kind, 'confirm');
      assert.equal(reviewForm.titleText, 'Central Bank · Collect all');
      assert.equal(reviewForm.btn1, 'Collect all');
      assert.equal(reviewForm.btn2, 'Cancel');
      assert.ok(reviewForm.bodyText?.includes('Free inventory slots: 35'));
      assert.ok(reviewForm.bodyText?.includes('Coins: 75 coins'));
      assert.ok(reviewForm.bodyText?.includes('Items: 18 items'));
      assert.ok(reviewForm.bodyText?.includes('Anything that does not fit stays waiting safely for later.'));
      assert.equal(/estimated|predicted fit/i.test(reviewForm.bodyText ?? ''), false);

      const receiptForm = forms[2];
      assert.equal(receiptForm.titleText, 'Central Bank · Receipt');
      assert.ok(receiptForm.bodyText?.includes('Coins collected: 75 coins'));
      assert.ok(receiptForm.bodyText?.includes('Items collected: 18 items'));
      assert.ok(receiptForm.bodyText?.includes('Auction winnings collected: 1 reward'));
      assert.ok(receiptForm.bodyText?.includes('Hunting caches collected: 1 cache'));
      assert.ok(receiptForm.bodyText?.includes('Bounty trophies collected: 1 trophy'));
    }
  );
  assert.equal(SessionManager.isBusy(h.player as any), false);
});

test('real bank targets execute strictly sequentially in order with single confirm, stable snapshot, and no late-loaded awards', async () => {
  const h = createHarness();
  seedPendingEarnings(h, 50, 'buyer_1');
  seedPendingRecovery(h, 'rec_apples', { typeId: 'minecraft:apple', amount: 5 });
  const reqJob = seedCompletedRequest(h, 'minecraft:carrot', 12, 10);

  // Open request posted before menu opens; will be fulfilled late after menu opens.
  const fulfiller = new MockPlayer('fulfiller_late', 'LateBob');
  const fulfillerAcc = `acc_${fulfiller.id}`;
  h.inventory.registerPlayer(fulfiller);
  h.engine.getOrCreateAccount(fulfillerAcc, 'LateBob');
  h.engine.activateBankCard(fulfillerAcc);
  const lateSeq = h.gateway.nextSequence(`requests_post:${h.account}`);
  const openPotatoReq = h.requests.post(h.account, { typeId: 'minecraft:potato', count: 8 }, 5, lateSeq, 2002);

  let lateSeeded = false;
  let confirmCalls = 0;

  await withMockForms(
    async (_form, idx) => {
      if (idx === 0) {
        // Late recovery & late-fulfilled request arrive after Ready to collect opened!
        if (!lateSeeded) {
          lateSeeded = true;
          seedPendingRecovery(h, 'rec_late', { typeId: 'minecraft:emerald', amount: 9 });
          h.requests.fulfill(fulfillerAcc, openPotatoReq.id, openPotatoReq.revision, 2003);
        }
        return { canceled: false, selection: 0 }; // Collect all
      }
      return { canceled: true };
    },
    async () => {
      confirmCalls++;
      // Even adding a new recovery AFTER confirm must not enter the runner.
      seedPendingRecovery(h, 'rec_after_confirm', { typeId: 'minecraft:gold_ingot', amount: 4 });
      return { canceled: false, selection: 0 };
    },
    async (forms) => {
      await openReadyToCollect(h.player as any, h.platform, { origin: 'teller' });

      assert.equal(confirmCalls, 1);
      const bal = h.engine.getBalance(h.account);
      assert.equal(bal.ok && bal.value.pendingCoins, 0);
      assert.equal(bal.ok && bal.value.coins, 235); // 200 initial - 10 carrot - 5 potato + 50 earnings

      const recApples = h.engine.getRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_apples');
      assert.equal(recApples?.status, 'CLAIMED');
      assert.equal(h.requests.get(reqJob.id).status, 'COLLECTED');

      // Late-added awards were NOT collected!
      const recLate = h.engine.getRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_late');
      const recAfterConfirm = h.engine.getRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_after_confirm');
      assert.equal(recLate?.status, 'PENDING');
      assert.equal(recAfterConfirm?.status, 'PENDING');
      assert.equal(h.requests.get(openPotatoReq.id).status, 'COMPLETE');

      const receipt = forms.find((f) => f.titleText === 'Central Bank · Receipt');
      assert.ok(receipt);
      assert.ok(receipt.bodyText?.includes('Coins collected: 50 coins'));
      assert.ok(receipt.bodyText?.includes('Items collected: 17 items'));
    }
  );
});

test('runner executes strictly sequentially without overlapping writes', async () => {
  let active = 0;
  let maxConcurrent = 0;
  const order: string[] = [];

  const mkTarget = (key: string, kind: TellerCollectionTarget['kind'], qty: number): TellerCollectionTarget => ({
    kind,
    key,
    label: key,
    quantity: qty,
    collect: async () => {
      active++;
      maxConcurrent = Math.max(maxConcurrent, active);
      await Promise.resolve();
      order.push(key);
      active--;
      return { status: 'collected', delivered: qty };
    },
  });

  const run = await runTellerCollection(
    [
      mkTarget('t1', 'earnings', 25),
      mkTarget('t2', 'recovery', 4),
      mkTarget('t3', 'request', 6),
    ],
    () => true
  );

  assert.equal(maxConcurrent, 1);
  assert.deepEqual(order, ['t1', 't2', 't3']);
  assert.equal(run.coinsCollected, 25);
  assert.equal(run.itemsCollected, 10);
  assert.equal(run.stoppedReason, undefined);
});

test('Collect all spans all pages, skips waiting and stale without retry, handles partial, and continues with smaller rewards', async () => {
  const h = createHarness();
  const attemptsMap = new Map<string, number>();

  const makeTarget = (
    key: string,
    kind: TellerCollectionTarget['kind'],
    qty: number,
    outcome: { status: 'collected' | 'waiting' | 'stale' | 'partial'; delivered: number }
  ): TellerCollectionTarget => ({
    kind,
    key,
    label: `Reward ${key}`,
    quantity: qty,
    collect: async () => {
      attemptsMap.set(key, (attemptsMap.get(key) ?? 0) + 1);
      return outcome;
    },
  });

  // 8 targets -> 2 pages (6 on page 0, 2 on page 1).
  const targets: TellerCollectionTarget[] = [
    makeTarget('p0_earn', 'earnings', 40, { status: 'collected', delivered: 40 }),
    makeTarget('p0_wait', 'recovery', 20, { status: 'waiting', delivered: 0 }),
    makeTarget('p0_stale', 'request', 8, { status: 'stale', delivered: 0 }),
    makeTarget('p0_partial', 'recovery', 10, { status: 'partial', delivered: 4 }),
    makeTarget('p0_ok1', 'recovery', 2, { status: 'collected', delivered: 2 }),
    makeTarget('p0_ok2', 'auction', 1, { status: 'collected', delivered: 1 }),
    makeTarget('p1_ok3', 'cache', 1, { status: 'collected', delivered: 1 }),
    makeTarget('p1_ok4', 'trophy', 1, { status: 'collected', delivered: 1 }),
  ];

  // Navigate to page 1, then trigger Collect all from page 1!
  await withMockForms(
    async (form, idx) => {
      if (idx === 0) {
        const nextBtn = form.buttons.findIndex((b) => b.text === 'Next page');
        assert.ok(nextBtn >= 0);
        return { canceled: false, selection: nextBtn };
      }
      if (idx === 1) {
        assert.ok(form.bodyText?.includes('Page 2 of 2'));
        return { canceled: false, selection: 0 }; // Collect all on page 2
      }
      return { canceled: true };
    },
    async () => ({ canceled: false, selection: 0 }),
    async (forms) => {
      await openReadyToCollect(h.player as any, h.platform, {
        origin: 'teller',
        listTargets: () => targets,
      });

      // Every single target across both pages attempted exactly once (no retries!).
      for (const t of targets) {
        assert.equal(attemptsMap.get(t.key), 1);
      }

      const receipt = forms.find((f) => f.titleText === 'Central Bank · Receipt');
      assert.ok(receipt);
      assert.ok(receipt.bodyText?.includes('Coins collected: 40 coins'));
      assert.ok(receipt.bodyText?.includes('Items collected: 6 items')); // 4 partial + 2 ok
      assert.ok(receipt.bodyText?.includes('Auction winnings collected: 1 reward'));
      assert.ok(receipt.bodyText?.includes('Hunting caches collected: 1 cache'));
      assert.ok(receipt.bodyText?.includes('Bounty trophies collected: 1 trophy'));
      assert.ok(receipt.bodyText?.includes('Waiting (no space): Reward p0_wait'));
      assert.ok(receipt.bodyText?.includes('Changed before claim: Reward p0_stale'));
      assert.ok(receipt.bodyText?.includes('Partial: Reward p0_partial (4 items delivered, 6 items waiting)'));
    }
  );
});

test('held and access-lost stop subsequent writes immediately and report only proven progress', async () => {
  // 1. Held stops subsequent writes; reports prior partial cargo/coins progress only.
  {
    const h = createHarness('held_p1');
    const executed: string[] = [];
    const targets: TellerCollectionTarget[] = [
      {
        kind: 'earnings',
        key: 'e1',
        label: 'Sale earnings',
        quantity: 30,
        collect: async () => {
          executed.push('e1');
          return { status: 'collected', delivered: 30 };
        },
      },
      {
        kind: 'recovery',
        key: 'r_held',
        label: 'Starter Pack',
        quantity: 10,
        collect: async () => {
          executed.push('r_held');
          return { status: 'held', delivered: 4 };
        },
      },
      {
        kind: 'request',
        key: 'req_never',
        label: 'Carrot',
        quantity: 12,
        collect: async () => {
          executed.push('req_never');
          return { status: 'collected', delivered: 12 };
        },
      },
    ];

    await withMockForms(
      async (_form, idx) => (idx === 0 ? { canceled: false, selection: 0 } : { canceled: true }),
      async () => ({ canceled: false, selection: 0 }),
      async (forms) => {
        await openReadyToCollect(h.player as any, h.platform, {
          origin: 'teller',
          listTargets: () => targets,
        });
        assert.deepEqual(executed, ['e1', 'r_held']);
        const receipt = forms.find((f) => f.titleText === 'Central Bank · Receipt');
        assert.ok(receipt);
        assert.ok(receipt.bodyText?.includes('Coins collected: 30 coins'));
        assert.ok(receipt.bodyText?.includes('Items collected: 4 items'));
        assert.ok(receipt.bodyText?.includes('Held for review after partial delivery: Starter Pack (4 items delivered)'));
        assert.ok(receipt.bodyText?.includes('Not attempted: 1 remaining reward'));
      }
    );
  }

  // 2. Access-lost mid-run stops before next target writes.
  {
    const h = createHarness('access_p1');
    const executed: string[] = [];
    const targets: TellerCollectionTarget[] = [
      {
        kind: 'earnings',
        key: 'e1',
        label: 'Sale earnings',
        quantity: 25,
        collect: async () => {
          executed.push('e1');
          h.bank.maintenance = true; // Teller access drops right after first target!
          return { status: 'collected', delivered: 25 };
        },
      },
      {
        kind: 'request',
        key: 'req_after',
        label: 'Wheat',
        quantity: 16,
        collect: async () => {
          executed.push('req_after');
          return { status: 'collected', delivered: 16 };
        },
      },
    ];

    await withMockForms(
      async (_form, idx) => (idx === 0 ? { canceled: false, selection: 0 } : { canceled: true }),
      async () => ({ canceled: false, selection: 0 }),
      async (forms) => {
        await openReadyToCollect(h.player as any, h.platform, {
          origin: 'teller',
          listTargets: () => targets,
        });
        assert.deepEqual(executed, ['e1']);
        const receipt = forms.find((f) => f.titleText === 'Central Bank · Receipt');
        assert.ok(receipt);
        assert.ok(receipt.bodyText?.includes('Coins collected: 25 coins'));
        assert.ok(receipt.bodyText?.includes('Not attempted: 1 remaining reward'));
        assert.equal(receipt.bodyText?.includes('Items collected'), false);
      }
    );
  }

  // 3. Access-lost after confirm before runner starts -> zero writes.
  {
    const h = createHarness('access_before_start');
    let calls = 0;
    const targets: TellerCollectionTarget[] = [
      {
        kind: 'earnings',
        key: 'e1',
        label: 'Sale earnings',
        quantity: 25,
        collect: async () => {
          calls++;
          return { status: 'collected', delivered: 25 };
        },
      },
    ];

    await withMockForms(
      async () => ({ canceled: false, selection: 0 }),
      async () => {
        h.bank.maintenance = true;
        return { canceled: false, selection: 0 };
      },
      async () => {
        await openReadyToCollect(h.player as any, h.platform, {
          origin: 'teller',
          listTargets: () => targets,
        });
        assert.equal(calls, 0);
      }
    );
  }
});

test('cancel, close, busy cause zero moves; explicit Back from detail returns to parent maintaining page; per-row claim collects only selected row', async () => {
  const h = createHarness('nav_p1');
  const collectedKeys: string[] = [];
  const targets: TellerCollectionTarget[] = Array.from({ length: 8 }, (_, i) => ({
    kind: i === 0 ? 'earnings' : 'recovery',
    key: `k_${i}`,
    label: i === 0 ? 'Sale earnings' : `Item ${i}`,
    quantity: i + 1,
    collect: async () => {
      collectedKeys.push(`k_${i}`);
      return { status: 'collected', delivered: i + 1 };
    },
  }));

  // 1. Busy / closed / cancel -> 0 moves.
  for (const scenario of ['busy_list', 'closed_list', 'cancel_collect_all', 'busy_confirm'] as const) {
    collectedKeys.length = 0;
    await withMockForms(
      async (_form, idx) => {
        if (scenario === 'busy_list') {
          return { canceled: true, cancelationReason: FormCancelationReason.UserBusy };
        }
        if (scenario === 'closed_list') {
          return { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
        }
        if (idx === 0) return { canceled: false, selection: 0 }; // Collect all
        return { canceled: true };
      },
      async () => {
        if (scenario === 'busy_confirm') {
          return { canceled: true, cancelationReason: FormCancelationReason.UserBusy };
        }
        return { canceled: false, selection: 1 }; // Cancel
      },
      async () => {
        await openReadyToCollect(h.player as any, h.platform, {
          origin: 'teller',
          listTargets: () => targets,
        });
        assert.deepEqual(collectedKeys, []);
        assert.equal(SessionManager.isBusy(h.player as any), false);
      }
    );
  }

  // 2. Page 2 -> open row k_6 -> Back returns to parent still on Page 2 -> open row k_7 -> Cancel confirm -> Back -> Claim k_7 -> Confirm -> collects ONLY k_7!
  collectedKeys.length = 0;
  let confirmStep = 0;
  await withMockForms(
    async (form, idx) => {
      if (idx === 0) {
        // Page 1 -> Next page
        const nextBtn = form.buttons!.findIndex((b) => b.text === 'Next page');
        return { canceled: false, selection: nextBtn };
      }
      if (idx === 1) {
        // Page 2 -> select row k_6 (Collect all is 0, k_6 is 1, k_7 is 2)
        assert.ok(form.bodyText?.includes('Page 2 of 2'));
        assert.match(form.buttons![1].text, /^Item 6/);
        return { canceled: false, selection: 1 };
      }
      if (idx === 2) {
        // Detail for Item 6 -> explicit Back (index 1)
        assert.equal(form.titleText, 'Central Bank · Reward details');
        assert.equal(form.buttons![1].text, 'Back');
        return { canceled: false, selection: 1 };
      }
      if (idx === 3) {
        // Returned to parent Ready to collect STILL on Page 2! Select Item 7 (index 2).
        assert.equal(form.titleText, 'Central Bank · Ready to collect');
        assert.ok(form.bodyText?.includes('Page 2 of 2'));
        assert.match(form.buttons![2].text, /^Item 7/);
        return { canceled: false, selection: 2 };
      }
      if (idx === 4) {
        // Detail for Item 7 -> Claim (index 0)
        return { canceled: false, selection: 0 };
      }
      if (idx === 5) {
        // After Cancel on confirm, still on Detail for Item 7 -> Claim again (index 0)
        assert.equal(form.titleText, 'Central Bank · Reward details');
        return { canceled: false, selection: 0 };
      }
      return { canceled: true };
    },
    async () => {
      confirmStep++;
      // First confirm cancels, second confirms!
      return { canceled: false, selection: confirmStep === 1 ? 1 : 0 };
    },
    async (forms) => {
      await openReadyToCollect(h.player as any, h.platform, {
        origin: 'teller',
        listTargets: () => targets,
      });
      assert.deepEqual(collectedKeys, ['k_7']);
      const receipt = forms.find((f) => f.titleText === 'Central Bank · Receipt');
      assert.ok(receipt?.bodyText?.includes('Items collected: 8 items'));
    }
  );
});

test('mounted bank teller enters Ready to collect with Collect all, while remote Server Card preserves source-local routing and never treats remote card as teller', async () => {
  // 1. Mounted bank teller via openTellerMenu -> Ready to collect -> Collect all collects earnings & recovery.
  {
    const h = createHarness('mounted_teller');
    seedPendingEarnings(h, 60, 'buyer_m1');
    seedPendingRecovery(h, 'rec_m1', { typeId: 'minecraft:emerald', amount: 3 });

    await withMockForms(
      async (form, idx) => {
        if (idx === 0) {
          assert.equal(form.titleText, 'Bank · Teller');
          const collectIdx = form.buttons!.findIndex((b) => b.text.startsWith('Ready to collect'));
          assert.ok(collectIdx >= 0);
          return { canceled: false, selection: collectIdx };
        }
        if (idx === 1) {
          assert.equal(form.titleText, 'Central Bank · Ready to collect');
          assert.match(form.buttons![0].text, /^Collect all/);
          return { canceled: false, selection: 0 };
        }
        return { canceled: true };
      },
      async () => ({ canceled: false, selection: 0 }),
      async () => {
        await openTellerMenu(h.player as any, h.platform);
        const bal = h.engine.getBalance(h.account);
        assert.equal(bal.ok && bal.value.pendingCoins, 0);
        assert.equal(bal.ok && bal.value.coins, 260);
        const rec = h.engine.getRecoveryEntries(h.account).find((r) => r.recoveryId === 'rec_m1');
        assert.equal(rec?.status, 'CLAIMED');
      }
    );
    assert.equal(SessionManager.isBusy(h.player as any), false);
  }

  // 2. Remote Server Card via openCardUI -> Ready to collect uses source-local menu (no Collect all, no mutation).
  {
    const h = createHarness('remote_card');
    seedPendingEarnings(h, 45, 'buyer_c1');
    seedPendingRecovery(h, 'rec_c1', { typeId: 'minecraft:diamond', amount: 2 });
    // Even remotely (canUseTeller false), card opens source-local Ready to collect.
    h.bank.canUseTeller = () => false;

    let confirmShown = false;
    await withMockForms(
      async (form, idx) => {
        if (idx === 0) {
          assert.equal(form.titleText, 'Server Card');
          const collectIdx = form.buttons!.findIndex((b) => b.text.startsWith('Ready to collect'));
          assert.ok(collectIdx >= 0);
          return { canceled: false, selection: collectIdx };
        }
        if (idx === 1) {
          assert.equal(form.titleText, 'Central Bank · Ready to collect');
          // Must NOT show Collect all button on remote Server Card!
          assert.equal(form.buttons!.some((b) => b.text.startsWith('Collect all')), false);
          // Select Sale earnings (coins) -> tells player to visit downstairs teller.
          return { canceled: false, selection: 0 };
        }
        return { canceled: true };
      },
      async () => {
        confirmShown = true;
        return { canceled: false, selection: 0 };
      },
      async () => {
        await openCardUI(h.player as any, h.platform);
        assert.equal(confirmShown, false);
        const bal = h.engine.getBalance(h.account);
        assert.equal(bal.ok && bal.value.pendingCoins, 45);
        assert.ok(h.player.messagesSent.some((m) => m.includes('Visit a downstairs Central Bank teller')));
      }
    );
  }

  // 3. Even if canUseTeller were true, calling openReadyToCollect without explicit teller origin never runs teller Collect all.
  {
    const h = createHarness('default_caller');
    seedPendingEarnings(h, 30, 'buyer_d1');
    await withMockForms(
      async (form) => {
        assert.equal(form.titleText, 'Central Bank · Ready to collect');
        assert.equal(form.buttons!.some((b) => b.text.startsWith('Collect all')), false);
        return { canceled: true };
      },
      async () => ({ canceled: false, selection: 0 }),
      async () => {
        await openReadyToCollect(h.player as any, h.platform);
        const bal = h.engine.getBalance(h.account);
        assert.equal(bal.ok && bal.value.pendingCoins, 30);
      }
    );
  }
});

test('listTellerCollectionTargets reuses bank collection targets cleanly', () => {
  const h = createHarness('adapter_reuse');
  seedPendingEarnings(h, 35, 'buyer_a1');
  const targets = listTellerCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].kind, 'earnings');
  assert.equal(targets[0].quantity, 35);
});

test('receipt distinguishes unavailable cache delivery from no space and preserves remaining rewards', async () => {
  const targets: TellerCollectionTarget[] = [
    {
      kind: 'earnings',
      key: 'e1',
      label: 'Sale earnings',
      quantity: 50,
      collect: async () => ({ status: 'collected', delivered: 50 }),
    },
    {
      kind: 'cache',
      key: 'cache_unavail',
      label: 'Hunting caches',
      quantity: 1,
      collect: async () => ({ status: 'unavailable', delivered: 0 }),
    },
    {
      kind: 'trophy',
      key: 'trophy_wait',
      label: 'Bounty trophies',
      quantity: 1,
      collect: async () => ({ status: 'waiting', delivered: 0 }),
    },
  ];

  const run = await runTellerCollection(targets, () => true);
  assert.equal(run.stoppedReason, undefined);
  assert.equal(run.coinsCollected, 50);
  assert.equal(run.kindCollected.cache, 0);

  const receipt = formatCollectionReceipt(run);
  assert.equal(receipt.headline, 'Collection finished. Uncollected rewards remain waiting safely.');
  const cacheLine = receipt.lines.find((line) => line.includes('Hunting caches'))!;
  assert.ok(cacheLine);
  assert.match(cacheLine, /unavailable/i);
  assert.match(cacheLine, /saved/i);
  assert.equal(/no space/i.test(cacheLine), false);
  assert.ok(receipt.lines.includes('Waiting (no space): Bounty trophies'));
});

test('post-success single recovery throw stops batch with held and retains only witnessed delivered items', async () => {
  const h = createHarness('rtc_rec_obs');
  seedPendingRecovery(h, 'rec_s1', { typeId: 'minecraft:emerald', amount: 8 });
  const reqJob = seedCompletedRequest(h, 'minecraft:carrot', 6, 10);

  const targets = listTellerCollectionTargets({
    player: h.player as any,
    platform: h.platform,
    account: h.account,
    valid: () => true,
  });
  assert.deepEqual(targets.map((t) => t.kind), ['recovery', 'request']);

  const origGetRecoveryEntries = h.engine.getRecoveryEntries.bind(h.engine);
  let calls = 0;
  h.engine.getRecoveryEntries = ((accountId: string) => {
    calls++;
    if (calls === 3) {
      throw new Error('Observation failure after confirmed single recovery');
    }
    return origGetRecoveryEntries(accountId);
  }) as typeof h.engine.getRecoveryEntries;

  const run = await runTellerCollection(targets, () => true);
  assert.equal(run.stoppedReason, 'held');
  assert.equal(run.itemsCollected, 8);
  assert.equal(run.attempts.length, 1);
  assert.equal(run.attempts[0].status, 'held');
  assert.equal(run.attempts[0].delivered, 8);
  assert.equal(run.skippedTargets.length, 1);
  assert.equal(run.skippedTargets[0].kind, 'request');
  assert.equal(h.requests.get(reqJob.id).status, 'COMPLETE');

  const receipt = formatCollectionReceipt(run);
  assert.ok(receipt.lines.includes('Items collected: 8 items'));
  assert.ok(receipt.lines.some((l) => l.includes('Held for review after partial delivery') && l.includes('8 items delivered')));
  assert.ok(receipt.lines.includes('Not attempted: 1 remaining reward'));
});
