import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  ActionFormData,
  ModalFormData,
  MessageFormData,
} from "@minecraft/server-ui";
import { openTellerMenu } from "../../src/gameplay/teller_ui.js";
import { SessionManager } from "../../src/gameplay/validation.js";
import type { EconomyPlatform } from "../../src/gameplay/types.js";
import { createMockPlatform as createIntegrationPlatform, ItemStack, world } from './mock_minecraft.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { WITHDRAWAL_TOTAL_COINS_PER_DIAMOND } from '../../src/core/fee_policy.js';
import { MockStoragePort, MockInventoryPort, MockEscrowPort } from '../core/mock_ports.js';

interface QueuedFormResponse {
  type: "action" | "modal" | "message";
  response: any;
}

const formQueue: QueuedFormResponse[] = [];

ActionFormData.prototype.show = async function (_player: any) {
  const item = formQueue.shift();
  if (!item || item.type !== "action") return { canceled: true, selection: undefined };
  return item.response;
};

ModalFormData.prototype.show = async function (_player: any) {
  const item = formQueue.shift();
  if (!item || item.type !== "modal") return { canceled: true, formValues: undefined };
  return item.response;
};

MessageFormData.prototype.show = async function (_player: any) {
  const item = formQueue.shift();
  if (!item || item.type !== "message") return { canceled: true, selection: undefined };
  return item.response;
};

function queueAction(selection: number | undefined, canceled = false): void {
  formQueue.push({ type: "action", response: { canceled, selection } });
}

function queueModal(formValues: (string | number | boolean)[] | undefined, canceled = false): void {
  formQueue.push({ type: "modal", response: { canceled, formValues } });
}

function queueMessage(selection: number | undefined, canceled = false): void {
  formQueue.push({ type: "message", response: { canceled, selection } });
}

function createMockPlayer(id = "p1", name = "Steve") {
  const messages: string[] = [];
  return {
    id,
    name,
    isValid: true,
    location: { x: 100, y: 64, z: 200 },
    dimension: { id: "minecraft:overworld" },
    sendMessage(msg: string) {
      messages.push(msg);
    },
    getComponent(_name: string) {
      return null;
    },
    messages,
  };
}

interface PlatformState {
  canMutate: boolean;
  isMaintenance: boolean;
  diamondCount: number;
  diamondCapacity: number;
  coinBalance: number;
  engineRemoveCount: number;
  engineAddCount: number;
  gatewayRemoveCount: number;
  gatewayAddCount: number;
  refreshDisplaysCount: number;
  hasCard: boolean;
  addItemResult: { success: boolean; overflowCount: number };
  engineDepositFails?: string;
  engineWithdrawFails?: string;
}

function createMockPlatform(state: PlatformState): EconomyPlatform {
  const opaqueAccount = "acc1";

  return {
    account(p: any): string {
      assert.strictEqual(p.id, "p1", "Account lookup must pass player entity");
      return opaqueAccount;
    },
    bank: {
      canUseTeller(_p: any): boolean { return state.canMutate; },
      canMutate(_p: any): boolean {
        return state.canMutate;
      },
      isMaintenance(): boolean {
        return state.isMaintenance;
      },
      refreshDisplays(): void {
        state.refreshDisplaysCount++;
      },
    },
    inventory: {
      countDiamonds(accId: string): number {
        assert.strictEqual(accId, opaqueAccount, "countDiamonds must assert opaque account ID");
        return state.diamondCount;
      },
      getDiamondCapacity(accId: string): number {
        assert.strictEqual(accId, opaqueAccount, "getDiamondCapacity must assert opaque account ID");
        return state.diamondCapacity;
      },
      removeDiamonds(accId: string, qty: number): boolean {
        assert.strictEqual(accId, opaqueAccount, "removeDiamonds must assert opaque account ID");
        state.gatewayRemoveCount += qty;
        return true;
      },
      addDiamonds(accId: string, qty: number): boolean {
        assert.strictEqual(accId, opaqueAccount, "addDiamonds must assert opaque account ID");
        state.gatewayAddCount += qty;
        return true;
      },
      hasItem(accId: string, predicate: (item: any) => boolean, _count: number): boolean {
        assert.strictEqual(accId, opaqueAccount, "hasItem must assert opaque account ID");
        return state.hasCard && predicate({ typeId: "economy:bank_card" });
      },
      addItem(accId: string, _stack: any): { success: boolean; overflowCount: number } {
        assert.strictEqual(accId, opaqueAccount, "addItem must assert opaque account ID");
        return state.addItemResult;
      },
    },
    engine: {
      getBankCommission() { return { commissioned: true }; },
      getBalance(accId: string) {
        assert.strictEqual(accId, opaqueAccount, "getBalance must assert opaque account ID");
        return { ok: true, value: { coins: state.coinBalance, pendingCoins: 0, totalWealth: state.coinBalance } };
      },
      deposit(accId: string, qty: number) {
        assert.strictEqual(accId, opaqueAccount, "deposit must assert opaque account ID");
        if (state.engineDepositFails) {
          return { ok: false, error: { message: state.engineDepositFails } };
        }
        state.engineRemoveCount += qty;
        state.diamondCount -= qty;
        state.coinBalance += qty * 10;
        return {
          ok: true,
          value: {
            diamondCount: qty,
            coinsCredited: qty * 10,
            newBalanceCoins: state.coinBalance,
            opId: "op_dep_1001",
          },
        };
      },
      withdraw(accId: string, coinsToDebit: number) {
        assert.strictEqual(accId, opaqueAccount, "withdraw must assert opaque account ID");
        if (state.engineWithdrawFails) {
          return { ok: false, error: { message: state.engineWithdrawFails } };
        }
        const diamonds = Math.floor(coinsToDebit / 10);
        state.engineAddCount += diamonds;
        state.diamondCount += diamonds;
        state.coinBalance -= coinsToDebit;
        return {
          ok: true,
          value: {
            diamondCountDispensed: diamonds,
            coinsDebited: coinsToDebit,
            newBalanceCoins: state.coinBalance,
            opId: "op_wdr_1001",
          },
        };
      },
      getRecoveryEntries(_accId: string) {
        return [];
      },
      claimRecoveryItem(_accId: string, _id: string) {
        return { ok: true, value: { count: 1 } };
      },
    },
  } as unknown as EconomyPlatform;
}

describe("Teller UI Gateway & Single Inventory Effect Regression Suite", () => {
  beforeEach(() => {
    formQueue.length = 0;
  });

  it("executes deposit with exactly ONE inventory effect inside core engine, zero direct gateway removal", async () => {
    const player = createMockPlayer("p1", "Alice");
    SessionManager.release(player as any);

    const state: PlatformState = {
      canMutate: true,
      isMaintenance: false,
      diamondCount: 15,
      diamondCapacity: 64,
      coinBalance: 50,
      engineRemoveCount: 0,
      engineAddCount: 0,
      gatewayRemoveCount: 0,
      gatewayAddCount: 0,
      refreshDisplaysCount: 0,
      hasCard: false,
      addItemResult: { success: true, overflowCount: 0 },
    };
    const platform = createMockPlatform(state);

    queueAction(0); // Choose Deposit
    queueModal([3]); // Quantity: 3 diamonds
    queueMessage(0); // Confirm Deposit
    queueMessage(0); // Close Receipt Notice

    await openTellerMenu(player as any, platform);

    assert.strictEqual(state.engineRemoveCount, 3, "Core engine must deduct exactly 3 diamonds");
    assert.strictEqual(state.gatewayRemoveCount, 0, "Gateway must not duplicate inventory removal");
    assert.strictEqual(state.refreshDisplaysCount, 1, "Bank displays must refresh once upon completion");
    assert.strictEqual(SessionManager.isBusy(player as any), false, "SessionManager must be cleanly released");
  });

  it("executes withdrawal with exactly ONE inventory effect inside core engine, zero direct gateway addition", async () => {
    const player = createMockPlayer("p1", "Bob");
    SessionManager.release(player as any);

    const state: PlatformState = {
      canMutate: true,
      isMaintenance: false,
      diamondCount: 0,
      diamondCapacity: 64,
      coinBalance: 200,
      engineRemoveCount: 0,
      engineAddCount: 0,
      gatewayRemoveCount: 0,
      gatewayAddCount: 0,
      refreshDisplaysCount: 0,
      hasCard: false,
      addItemResult: { success: true, overflowCount: 0 },
    };
    const platform = createMockPlatform(state);

    queueAction(1); // Choose Withdraw
    queueModal([4]); // Quantity: 4 diamonds (40 coins)
    queueMessage(0); // Confirm Withdrawal
    queueMessage(0); // Close Receipt Notice

    await openTellerMenu(player as any, platform);

    assert.strictEqual(state.engineAddCount, 4, "Core engine must dispense exactly 4 diamonds");
    assert.strictEqual(state.gatewayAddCount, 0, "Gateway must not duplicate inventory addition");
    assert.strictEqual(state.refreshDisplaysCount, 1, "Bank displays must refresh once upon completion");
    assert.strictEqual(SessionManager.isBusy(player as any), false, "SessionManager must be cleanly released");
  });

  it("announces only committed deposits of at least ten diamonds with the exact public name and amount", async () => {
    const player = createMockPlayer('teller-public-notice', '§cAlicia');
    const { platform } = createIntegrationPlatform();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine(new MockStoragePort(), new MockEscrowPort(), inventory, {storageBackend:'cow'});
    assert.equal(engine.initialize().ok,true);
    engine.getBankCommission=()=>({commissioned:true} as any);
    platform.engine = engine as any;
    platform.inventory = inventory as any;
    const account = platform.account(player as any);
    engine.getOrCreateAccount(account, player.name);
    inventory.getOrCreateInventory(account).diamonds = 36;
    const announces: Array<{message:string,diamonds:number,coins:number}> = [];
    const send = world.sendMessage;
    world.sendMessage = message => announces.push({message:message.replace(/§./g,''),diamonds:inventory.countDiamonds(account),
      coins:engine.getAccount(account)!.coins});
    const transact = async (kind: 0 | 1, quantity: number, ok = true) => {
      queueAction(kind);
      queueModal([quantity]);
      queueMessage(0);
      if (ok) queueMessage(0);
      await openTellerMenu(player as any, platform);
      assert.equal(formQueue.length, 0);
      assert.equal(SessionManager.isBusy(player as any), false);
    };
    try {
      inventory.failDiamondRemoval = true;
      await transact(0,10,false);
      inventory.failDiamondRemoval = false;
      assert.deepEqual(announces,[]);
      assert.equal(inventory.countDiamonds(account),36);
      await transact(0,9);
      assert.equal(engine.getAccount(account)!.coins,90);
      assert.deepEqual(announces,[]);
      await transact(0,10);
      await transact(0,12);
      const expected=[
        {message:'[Central Bank] Alicia deposited 10 diamonds.',diamonds:17,coins:190},
        {message:'[Central Bank] Alicia deposited 12 diamonds.',diamonds:5,coins:310},
      ];
      assert.deepEqual(announces,expected);
      await transact(1,10);
      assert.equal(inventory.countDiamonds(account),15);
      assert.equal(engine.getAccount(account)!.coins,310 - 10 * WITHDRAWAL_TOTAL_COINS_PER_DIAMOND);
      assert.deepEqual(announces,expected,'a successful withdrawal never broadcasts the player or amount');
      assert.equal(engine.getDiagnostics().invariantHolds,true);
    } finally {
      world.sendMessage = send;
    }
  });

  it("aborts deposit without engine call when bank proximity/canMutate flips after confirmation await", async () => {
    const player = createMockPlayer("p1", "Charlie");
    SessionManager.release(player as any);

    const state: PlatformState = {
      canMutate: true,
      isMaintenance: false,
      diamondCount: 10,
      diamondCapacity: 64,
      coinBalance: 0,
      engineRemoveCount: 0,
      engineAddCount: 0,
      gatewayRemoveCount: 0,
      gatewayAddCount: 0,
      refreshDisplaysCount: 0,
      hasCard: false,
      addItemResult: { success: true, overflowCount: 0 },
    };
    const platform = createMockPlatform(state);

    queueAction(0); // Choose Deposit
    queueModal([2]); // Quantity: 2
    // Confirm dialog shown, player moves away while dialog is active
    formQueue.push({
      type: "message",
      response: {
        canceled: false,
        selection: 0,
      },
    });

    // Hook show execution: simulate player moving out of proximity
    const origShow = MessageFormData.prototype.show;
    MessageFormData.prototype.show = async function (p: any) {
      state.canMutate = false; // Player moved away or bank closed during confirmation
      return origShow.call(this, p);
    };

    try {
      await openTellerMenu(player as any, platform);
    } finally {
      MessageFormData.prototype.show = origShow;
    }

    assert.strictEqual(state.engineRemoveCount, 0, "Engine deposit must NEVER execute if proximity/mutation failed");
    assert.ok(
      player.messages.some((m) => m.includes("bank availability changed")),
      "Player must be notified of availability change"
    );
    assert.strictEqual(SessionManager.isBusy(player as any), false, "Session lock must be released on failure");
  });

  it("suppresses success dialog and reports operational error when core engine rejects deposit", async () => {
    const player = createMockPlayer("p1", "Dave");
    SessionManager.release(player as any);

    const state: PlatformState = {
      canMutate: true,
      isMaintenance: false,
      diamondCount: 10,
      diamondCapacity: 64,
      coinBalance: 0,
      engineRemoveCount: 0,
      engineAddCount: 0,
      gatewayRemoveCount: 0,
      gatewayAddCount: 0,
      refreshDisplaysCount: 0,
      hasCard: false,
      addItemResult: { success: true, overflowCount: 0 },
      engineDepositFails: "Ledger mutex contention timeout",
    };
    const platform = createMockPlatform(state);

    queueAction(0); // Choose Deposit
    queueModal([1]); // Quantity: 1
    queueMessage(0); // Confirm Deposit

    await openTellerMenu(player as any, platform);

    assert.strictEqual(formQueue.length, 0, "No lingering forms in queue; success dialog must not trigger");
    assert.ok(
      player.messages.some((m) => m.includes("Ledger mutex contention timeout")),
      "Actionable engine error must reach player"
    );
    assert.strictEqual(SessionManager.isBusy(player as any), false, "Session must be released");
  });

  it("blocks remote bank card request immediately when player is outside active teller bounds", async () => {
    const player = createMockPlayer("p1", "Eve");
    SessionManager.release(player as any);

    const state: PlatformState = {
      canMutate: false,
      isMaintenance: false,
      diamondCount: 0,
      diamondCapacity: 64,
      coinBalance: 0,
      engineRemoveCount: 0,
      engineAddCount: 0,
      gatewayRemoveCount: 0,
      gatewayAddCount: 0,
      refreshDisplaysCount: 0,
      hasCard: false,
      addItemResult: { success: true, overflowCount: 0 },
    };
    const platform = createMockPlatform(state);

    queueAction(4); // Activate or replace card

    await openTellerMenu(player as any, platform);

    assert.ok(
      player.messages.some((m) => m.includes("within 8 blocks of a downstairs Bank Teller")),
      "Remote card request must be blocked"
    );
    assert.strictEqual(SessionManager.isBusy(player as any), false, "Session must be released");
  });

  it("handles full inventory during initial card issuance without drops or a false issuance record", async () => {
    const player = createMockPlayer("p1", "Frank");
    Object.assign(player, { getDynamicProperty: () => undefined, getComponent: (name: string) =>
      name === "minecraft:inventory" ? { container: { size: 1, getItem: () => new ItemStack("minecraft:stone"),
        setItem: () => { throw Error("Full slot must remain untouched"); } } } : undefined });
    SessionManager.release(player as any);

    const state: PlatformState = {
      canMutate: true,
      isMaintenance: false,
      diamondCount: 0,
      diamondCapacity: 0,
      coinBalance: 0,
      engineRemoveCount: 0,
      engineAddCount: 0,
      gatewayRemoveCount: 0,
      gatewayAddCount: 0,
      refreshDisplaysCount: 0,
      hasCard: false,
      addItemResult: { success: false, overflowCount: 1 },
    };
    const platform = createMockPlatform(state);

    queueAction(4); // Activate or replace card
    queueMessage(0); // Close Full Inventory Notice

    await openTellerMenu(player as any, platform);

    assert.strictEqual(formQueue.length, 0, "Inventory notice handled");
    assert.strictEqual(SessionManager.isBusy(player as any), false, "Session released after card refusal");
  });

  it("demonstrates SessionManager prevents concurrent forms and cleans up on terminal error", async () => {
    const player = createMockPlayer("p1", "Grace");
    SessionManager.release(player as any);

    assert.strictEqual(SessionManager.acquire(player as any, "teller"), true);
    assert.strictEqual(SessionManager.acquire(player as any, "teller"), false);
    assert.strictEqual(SessionManager.isBusy(player as any), true);

    SessionManager.release(player as any);
    assert.strictEqual(SessionManager.isBusy(player as any), false);
  });
});
