import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  ActionFormData,
  ModalFormData,
  MessageFormData,
} from "@minecraft/server-ui";
import { openTellerMenu } from "../../src/gameplay/teller_ui.js";
import { handleStallInteraction } from "../../src/gameplay/stall_ui.js";
import { SessionManager } from "../../src/gameplay/validation.js";
import { resetTransactionFeedbackStateForTesting } from "../../src/gameplay/transaction_feedback.js";
import type { EconomyPlatform } from "../../src/gameplay/types.js";

// Dedicated form queue for caller tests
const queue: any[] = [];

ActionFormData.prototype.show = async function (_player: any) {
  const response = queue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true, selection: undefined };
};

ModalFormData.prototype.show = async function (_player: any) {
  const response = queue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true, formValues: undefined };
};

MessageFormData.prototype.show = async function (_player: any) {
  const response = queue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true, selection: undefined };
};

function createCallerTestPlayer(opts?: { id?: string; name?: string; x?: number; y?: number; z?: number }) {
  const messages: string[] = [];
  const sounds: { sound: string; options?: any }[] = [];
  const particles: { effect: string; location: any }[] = [];

  const player: any = {
    id: opts?.id ?? "player_caller_1",
    name: opts?.name ?? "Alice",
    isValid: true,
    location: {
      x: opts?.x ?? 0,
      y: opts?.y ?? 64,
      z: opts?.z ?? 0,
    },
    dimension: {
      id: "minecraft:overworld",
      spawnParticle(effect: string, location: any) {
        particles.push({ effect, location });
      },
    },
    sendMessage(msg: string) {
      messages.push(msg);
    },
    playSound(sound: string, options?: any) {
      sounds.push({ sound, options });
    },
    getComponent(id: string) {
      if (id === "minecraft:inventory") {
        return {
          container: {
            size: 36,
            getItem(_slot: number) { return undefined; },
          },
        };
      }
      return undefined;
    },
    messages,
    sounds,
    particles,
  };

  return player;
}

function createCallerTestPlatform(opts?: {
  canMutate?: boolean;
  canUseTeller?: boolean;
  diamondCount?: number;
  diamondCapacity?: number;
  coins?: number;
  pendingCoins?: number;
  quarantinedRecoveries?: any[];
  engineDepositError?: string;
  engineWithdrawError?: string;
  engineBuyQuarantined?: boolean;
  buyResultPrice?: number;
  buyResultCount?: number;
  recoveryClaimDeliveredCount?: number;
}) {
  const canMutate = opts?.canMutate ?? true;
  const canUseTeller = opts?.canUseTeller ?? true;
  let diamonds = opts?.diamondCount ?? 20;
  let capacity = opts?.diamondCapacity ?? 64;
  let coins = opts?.coins ?? 500;
  let pendingCoins = opts?.pendingCoins ?? 0;
  const recoveries = opts?.quarantinedRecoveries ?? [];

  const stalls = new Map<string, any>();
  const lots = new Map<string, any>();

  const calls = {
    deposit: 0,
    withdraw: 0,
    collectEarnings: 0,
    claimRecoveryItem: 0,
    buyLot: 0,
    refreshDisplays: 0,
  };

  const platform: any = {
    account(player: any): string {
      return `acc_${player.id}`;
    },
    bank: {
      canMutate(_player: any) { return canMutate; },
      canUseTeller(_player: any) { return canUseTeller && canMutate; },
      isMaintenance() { return !canMutate; },
      refreshDisplays() { calls.refreshDisplays++; },
      stallAt(_block: any) {
        return {
          id: "stall_001",
          location: { dimension: "minecraft:overworld", x: 0, y: 64, z: 0 },
        };
      },
    },
    inventory: {
      countDiamonds(accId: string) { return diamonds; },
      getDiamondCapacity(accId: string) { return capacity; },
      selectStack(_accId: string, _slot: number) { return null; },
    },
    engine: {
      getConfig() { return { maxLotsPerStall: 20 }; },
      getLedger() { return { stalls, lots }; },
      getAccount(accId: string) {
        return { accountId: accId, displayName: "Merchant", lifetimeSalesCoins: 0 };
      },
      getBalance(accId: string) {
        return {
          ok: true,
          value: {
            coins,
            pendingCoins,
            totalWealth: coins + pendingCoins,
            revision: 1,
          },
        };
      },
      deposit(accId: string, qty: number) {
        calls.deposit++;
        if (opts?.engineDepositError) {
          return { ok: false, error: { message: opts.engineDepositError } };
        }
        diamonds -= qty;
        coins += qty * 10;
        return {
          ok: true,
          value: {
            opId: `op_dep_${calls.deposit}`,
            accountId: accId,
            diamondCount: qty,
            coinsCredited: qty * 10,
            newBalanceCoins: coins,
            reserveDiamonds: 100 + qty,
            timestamp: Date.now(),
          },
        };
      },
      withdraw(accId: string, amountCoins: number) {
        calls.withdraw++;
        if (opts?.engineWithdrawError) {
          return { ok: false, error: { message: opts.engineWithdrawError } };
        }
        const dispensed = Math.floor(amountCoins / 10);
        coins -= amountCoins;
        diamonds += dispensed;
        return {
          ok: true,
          value: {
            opId: `op_wdr_${calls.withdraw}`,
            accountId: accId,
            diamondCountDispensed: dispensed,
            coinsDebited: amountCoins,
            remainderCoins: 0,
            newBalanceCoins: coins,
            reserveDiamonds: 100 - dispensed,
            timestamp: Date.now(),
          },
        };
      },
      collectEarnings(accId: string, _rev: number) {
        calls.collectEarnings++;
        const collected = pendingCoins;
        coins += collected;
        pendingCoins = 0;
        return {
          ok: true,
          value: {
            collectedCoins: collected,
            availableCoins: coins,
            opId: `op_earn_${calls.collectEarnings}`,
          },
        };
      },
      getRecoveryEntries(accId: string) {
        return recoveries;
      },
      claimRecoveryItem(accId: string, recoveryId: string) {
        calls.claimRecoveryItem++;
        const target = recoveries.find((r) => r.recoveryId === recoveryId);
        const count = opts?.recoveryClaimDeliveredCount ?? target?.count ?? 1;
        return {
          ok: true,
          value: {
            opId: `op_claim_${calls.claimRecoveryItem}`,
            recoveryId,
            accountId: accId,
            count,
            timestamp: Date.now(),
          },
        };
      },
      buyLot(buyerAccountId: string, lotId: string, options: any) {
        calls.buyLot++;
        const isQuarantined = opts?.engineBuyQuarantined ?? false;
        return {
          ok: true,
          value: {
            opId: `op_buy_${calls.buyLot}`,
            stallId: "stall_001",
            lotId,
            buyerAccountId,
            sellerAccountId: "acc_owner",
            priceCoins: opts?.buyResultPrice ?? options.expectedPrice ?? 25,
            count: opts?.buyResultCount ?? 1,
            quarantined: isQuarantined,
            recoveryId: isQuarantined ? "rec_buy_vault_1" : undefined,
            timestamp: Date.now(),
          },
        };
      },
    },
  };

  return { platform, calls, stalls, lots };
}

describe("Caller Form Path Tests: Teller UI Cosmetic Feedback", () => {
  beforeEach(() => {
    queue.length = 0;
    resetTransactionFeedbackStateForTesting();
  });

  it("deposit success path: plays random.orb and villager_happy particles on confirmed commit", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const { platform, calls } = createCallerTestPlatform({ diamondCount: 10 });

    // 1. Action form -> selection 0 (Deposit)
    queue.push({ canceled: false, selection: 0 });
    // 2. Modal form -> quantity 2 diamonds
    queue.push({ canceled: false, formValues: [2] });
    // 3. Confirm message -> confirm (0)
    queue.push({ canceled: false, selection: 0 });
    // 4. Success dialog -> Back to Teller (0)
    queue.push({ canceled: false, selection: 1 }); // Close

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.deposit, 1);
    assert.strictEqual(player.sounds.length, 1);
    assert.strictEqual(player.sounds[0].sound, "random.orb");
    assert.strictEqual(player.particles.length, 1);
    assert.strictEqual(player.particles[0].effect, "minecraft:villager_happy");
    assert.strictEqual(SessionManager.isBusy(player), false);
  });

  it("deposit cancel path: user cancels confirmation -> zero sound, zero particles, zero engine calls", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const { platform, calls } = createCallerTestPlatform({ diamondCount: 10 });

    queue.push({ canceled: false, selection: 0 }); // Deposit
    queue.push({ canceled: false, formValues: [2] }); // 2 diamonds
    queue.push({ canceled: false, selection: 1 }); // Cancel confirmation

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.deposit, 0);
    assert.strictEqual(player.sounds.length, 0);
    assert.strictEqual(player.particles.length, 0);
  });

  it("deposit failure path: engine deposit failure -> zero sound, zero particles", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const { platform, calls } = createCallerTestPlatform({
      diamondCount: 10,
      engineDepositError: "Inventory state corrupted",
    });

    queue.push({ canceled: false, selection: 0 }); // Deposit
    queue.push({ canceled: false, formValues: [2] });
    queue.push({ canceled: false, selection: 0 }); // Confirm

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.deposit, 1);
    assert.strictEqual(player.sounds.length, 0, "No cosmetic feedback on engine failure");
    assert.strictEqual(player.particles.length, 0);
  });

  it("deposit audio API throw: player.playSound throws -> deposit completes cleanly, balance updated, no crash", async () => {
    const player = createCallerTestPlayer();
    player.playSound = () => { throw new Error("Audio driver bus error"); };
    SessionManager.release(player);
    const { platform, calls } = createCallerTestPlatform({ diamondCount: 10 });

    queue.push({ canceled: false, selection: 0 });
    queue.push({ canceled: false, formValues: [3] });
    queue.push({ canceled: false, selection: 0 });
    queue.push({ canceled: false, selection: 1 });

    let threw = false;
    try {
      await openTellerMenu(player, platform);
    } catch {
      threw = true;
    }

    assert.strictEqual(threw, false, "Cosmetic audio exception must never throw to form caller");
    assert.strictEqual(calls.deposit, 1, "Financial deposit must succeed");
    assert.strictEqual(player.particles.length, 1, "Particles continue to execute");
  });

  it("withdraw success path: plays random.orb and villager_happy particles on confirmed commit", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const { platform, calls } = createCallerTestPlatform({ coins: 200, diamondCapacity: 64 });

    queue.push({ canceled: false, selection: 1 }); // Withdraw
    queue.push({ canceled: false, formValues: [2] }); // 2 diamonds (20 coins)
    queue.push({ canceled: false, selection: 0 }); // Confirm
    queue.push({ canceled: false, selection: 1 }); // Close

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.withdraw, 1);
    assert.strictEqual(player.sounds.length, 1);
    assert.strictEqual(player.sounds[0].sound, "random.orb");
    assert.strictEqual(player.particles.length, 1);
    assert.strictEqual(player.particles[0].effect, "minecraft:villager_happy");
  });

  it("withdraw cancel path: user cancels confirm -> zero feedback", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const { platform, calls } = createCallerTestPlatform({ coins: 200 });

    queue.push({ canceled: false, selection: 1 }); // Withdraw
    queue.push({ canceled: false, formValues: [2] });
    queue.push({ canceled: false, selection: 1 }); // Cancel

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.withdraw, 0);
    assert.strictEqual(player.sounds.length, 0);
    assert.strictEqual(player.particles.length, 0);
  });

  it("collect earnings success path: plays random.orb and particles on positive collection", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const { platform, calls } = createCallerTestPlatform({ coins: 50, pendingCoins: 75 });

    queue.push({ canceled: false, selection: 3 }); // Collect earnings
    queue.push({ canceled: false, selection: 0 }); // Confirm Collect
    queue.push({ canceled: false, selection: 1 }); // Close dialog

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.collectEarnings, 1);
    assert.strictEqual(player.sounds.length, 1);
    assert.strictEqual(player.sounds[0].sound, "random.orb");
    assert.strictEqual(player.particles.length, 1);
  });

  it("collect earnings zero pending: no feedback triggered", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const { platform, calls } = createCallerTestPlatform({ coins: 50, pendingCoins: 0 });

    queue.push({ canceled: false, selection: 3 }); // Collect earnings
    queue.push({ canceled: false, selection: 1 }); // Close "No pending earnings"

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.collectEarnings, 0);
    assert.strictEqual(player.sounds.length, 0);
    assert.strictEqual(player.particles.length, 0);
  });

  it("proven recovery claim full delivery: plays note.harp and particles", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const recoveryItem = {
      recoveryId: "rec_101",
      ownerAccountId: "acc_player_caller_1",
      count: 2,
      reason: "Inventory full",
      status: "PENDING",
      itemPreview: { typeId: "minecraft:diamond_block", nameTag: "Precious" },
    };
    const { platform, calls } = createCallerTestPlatform({
      quarantinedRecoveries: [recoveryItem],
      recoveryClaimDeliveredCount: 2, // Full delivery: 2 of 2
    });

    queue.push({ canceled: false, selection: 5 }); // More services
    queue.push({ canceled: false, selection: 2 }); // Recover items
    queue.push({ canceled: false, selection: 0 }); // Choose first pending item
    queue.push({ canceled: false, selection: 0 }); // Confirm Claim

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.claimRecoveryItem, 1);
    assert.strictEqual(player.sounds.length, 1);
    assert.strictEqual(player.sounds[0].sound, "note.harp");
    assert.strictEqual(player.particles.length, 1);
    assert.strictEqual(player.particles[0].effect, "minecraft:villager_happy");
  });

  it("recovery claim partial delivery: delivered < expected count -> NO success feedback", async () => {
    const player = createCallerTestPlayer();
    SessionManager.release(player);
    const recoveryItem = {
      recoveryId: "rec_102",
      ownerAccountId: "acc_player_caller_1",
      count: 5,
      reason: "Inventory full",
      status: "PENDING",
      itemPreview: { typeId: "minecraft:iron_ingot" },
    };
    const { platform, calls } = createCallerTestPlatform({
      quarantinedRecoveries: [recoveryItem],
      recoveryClaimDeliveredCount: 2, // Partial delivery: only 2 delivered out of 5
    });

    queue.push({ canceled: false, selection: 5 }); // More services
    queue.push({ canceled: false, selection: 2 }); // Recover items
    queue.push({ canceled: false, selection: 0 }); // Choose item
    queue.push({ canceled: false, selection: 0 }); // Confirm Claim

    await openTellerMenu(player, platform);

    assert.strictEqual(calls.claimRecoveryItem, 1);
    assert.strictEqual(player.sounds.length, 0, "Partial delivery must NOT emit success feedback");
    assert.strictEqual(player.particles.length, 0);
  });
});

describe("Caller Form Path Tests: Market Stall UI Cosmetic Feedback", () => {
  beforeEach(() => {
    queue.length = 0;
    resetTransactionFeedbackStateForTesting();
  });

  it("stall purchase non-quarantined success: plays random.orb and villager_happy particles on confirmed delivery", async () => {
    const buyer = createCallerTestPlayer({ id: "buyer_1", name: "BuyerBob" });
    const fakeBlock: any = { location: { x: 0, y: 64, z: 0 } };
    const { platform, calls, stalls, lots } = createCallerTestPlatform({
      coins: 200,
      engineBuyQuarantined: false,
    });

    stalls.set("stall_001", {
      stallId: "stall_001",
      ownerAccountId: "acc_seller",
      displayName: "Seller Shop",
      lotIds: ["lot_abc"],
    });
    lots.set("lot_abc", {
      lotId: "lot_abc",
      stallId: "stall_001",
      status: "ACTIVE",
      priceCoins: 30,
      count: 1,
      revision: 1,
      itemPreview: { typeId: "minecraft:golden_apple", nameTag: "Golden Apple" },
    });

    queue.push({ canceled: false, selection: 0 }); // Select item
    queue.push({ canceled: false, selection: 0 }); // Confirm Purchase

    await handleStallInteraction(buyer, fakeBlock, platform);

    assert.strictEqual(calls.buyLot, 1);
    assert.strictEqual(buyer.sounds.length, 1);
    assert.strictEqual(buyer.sounds[0].sound, "random.orb");
    assert.strictEqual(buyer.particles.length, 1);
    assert.strictEqual(buyer.particles[0].effect, "minecraft:villager_happy");
  });

  it("stall purchase quarantined (inventory full): NO success feedback emitted", async () => {
    const buyer = createCallerTestPlayer({ id: "buyer_1", name: "BuyerBob" });
    const fakeBlock: any = { location: { x: 0, y: 64, z: 0 } };
    const { platform, calls, stalls, lots } = createCallerTestPlatform({
      coins: 200,
      engineBuyQuarantined: true, // Quarantined to vault!
    });

    stalls.set("stall_001", {
      stallId: "stall_001",
      ownerAccountId: "acc_seller",
      displayName: "Seller Shop",
      lotIds: ["lot_abc"],
    });
    lots.set("lot_abc", {
      lotId: "lot_abc",
      stallId: "stall_001",
      status: "ACTIVE",
      priceCoins: 30,
      count: 1,
      revision: 1,
      itemPreview: { typeId: "minecraft:diamond" },
    });

    queue.push({ canceled: false, selection: 0 });
    queue.push({ canceled: false, selection: 0 });

    await handleStallInteraction(buyer, fakeBlock, platform);

    assert.strictEqual(calls.buyLot, 1);
    assert.strictEqual(buyer.sounds.length, 0, "Quarantined buy must NOT emit success feedback");
    assert.strictEqual(buyer.particles.length, 0);
  });

  it("stall purchase cancel: user cancels confirmation -> zero feedback", async () => {
    const buyer = createCallerTestPlayer({ id: "buyer_1" });
    const fakeBlock: any = { location: { x: 0, y: 64, z: 0 } };
    const { platform, calls, stalls, lots } = createCallerTestPlatform({ coins: 200 });

    stalls.set("stall_001", {
      stallId: "stall_001",
      ownerAccountId: "acc_seller",
      displayName: "Seller Shop",
      lotIds: ["lot_abc"],
    });
    lots.set("lot_abc", {
      lotId: "lot_abc",
      stallId: "stall_001",
      status: "ACTIVE",
      priceCoins: 30,
      count: 1,
      revision: 1,
      itemPreview: { typeId: "minecraft:apple" },
    });

    queue.push({ canceled: false, selection: 0 });
    queue.push({ canceled: false, selection: 1 }); // Cancel

    await handleStallInteraction(buyer, fakeBlock, platform);

    assert.strictEqual(calls.buyLot, 0);
    assert.strictEqual(buyer.sounds.length, 0);
    assert.strictEqual(buyer.particles.length, 0);
  });

  it("stall purchase walkaway: player walks away before confirmation -> purchase rejected, zero feedback", async () => {
    const buyer = createCallerTestPlayer({ id: "buyer_1", x: 0, z: 0 });
    const fakeBlock: any = { location: { x: 0, y: 64, z: 0 } };
    const { platform, calls, stalls, lots } = createCallerTestPlatform({ coins: 200 });

    stalls.set("stall_001", {
      stallId: "stall_001",
      ownerAccountId: "acc_seller",
      displayName: "Seller Shop",
      lotIds: ["lot_abc"],
    });
    lots.set("lot_abc", {
      lotId: "lot_abc",
      stallId: "stall_001",
      status: "ACTIVE",
      priceCoins: 30,
      count: 1,
      revision: 1,
      itemPreview: { typeId: "minecraft:apple" },
    });

    queue.push({ canceled: false, selection: 0 });
    // Buyer walks away during confirmation dialog
    queue.push(() => {
      buyer.location.x = 20;
      return { canceled: false, selection: 0 };
    });

    await handleStallInteraction(buyer, fakeBlock, platform);

    assert.strictEqual(calls.buyLot, 0);
    assert.strictEqual(buyer.sounds.length, 0);
    assert.strictEqual(buyer.particles.length, 0);
  });

  it("stall purchase audio throw: playSound throws during purchase -> purchase finishes, zero crash", async () => {
    const buyer = createCallerTestPlayer({ id: "buyer_1" });
    buyer.playSound = () => { throw new Error("Audio driver unplugged"); };
    const fakeBlock: any = { location: { x: 0, y: 64, z: 0 } };
    const { platform, calls, stalls, lots } = createCallerTestPlatform({ coins: 200 });

    stalls.set("stall_001", {
      stallId: "stall_001",
      ownerAccountId: "acc_seller",
      displayName: "Seller Shop",
      lotIds: ["lot_abc"],
    });
    lots.set("lot_abc", {
      lotId: "lot_abc",
      stallId: "stall_001",
      status: "ACTIVE",
      priceCoins: 30,
      count: 1,
      revision: 1,
      itemPreview: { typeId: "minecraft:apple" },
    });

    queue.push({ canceled: false, selection: 0 });
    queue.push({ canceled: false, selection: 0 });

    let threw = false;
    try {
      await handleStallInteraction(buyer, fakeBlock, platform);
    } catch {
      threw = true;
    }

    assert.strictEqual(threw, false, "Audio exception must not throw during purchase");
    assert.strictEqual(calls.buyLot, 1, "Engine purchase must complete successfully");
    assert.strictEqual(buyer.particles.length, 1, "Particles execute");
  });
});
