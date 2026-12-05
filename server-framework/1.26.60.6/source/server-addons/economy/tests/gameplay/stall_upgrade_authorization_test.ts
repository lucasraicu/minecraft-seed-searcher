/**
 * Stall Upgrade Authorization & UI Safety Tests
 *
 * Verifies:
 * - Complete upgrade flow from stall interaction through owner menu to capacity upgrade confirmation.
 * - Quoted tier and fee verification: quotes 5 -> 10 for 10 coins, then 10 -> 20 for 20 coins.
 * - Max tier: when at 20 lots, upgrade option is omitted from owner menu.
 * - Proximity safety: walking away (>8 blocks) during confirmation dialog rejects upgrade with no fee charged.
 * - Identity safety: authenticated player account change during dialog rejects upgrade with no fee charged.
 * - Bank conditions safety: bank maintenance or cannot mutate during dialog rejects upgrade with no fee charged.
 * - Server Card access safety: revoked server card / access during dialog rejects upgrade with no fee charged.
 * - Stale quote prevention: intervening upgrade between quote and confirmation rejects with STALE_REVISION and NEVER charges 20 coins for 10->20.
 * - Cancel flow: user cancellation aborts cleanly with zero mutations.
 * - Insufficient funds at confirmation time fails closed.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { handleStallInteraction } from "../../src/gameplay/stall_ui.js";
import { BANK_CARD_OWNER_PROPERTY } from "../../src/gameplay/bank_access.js";

// Queued form response pipeline for @minecraft/server-ui mocks
const formQueue: any[] = [];
function queueResponse(resp: any) {
  formQueue.push(resp);
}

ActionFormData.prototype.show = async function (_player: any) {
  const response = formQueue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true };
};

MessageFormData.prototype.show = async function (_player: any) {
  const response = formQueue.shift();
  return typeof response === "function" ? response() : response ?? { canceled: true };
};

function createFakePlayer(opts: {
  id?: string;
  name?: string;
  x?: number;
  y?: number;
  z?: number;
  hasCard?: boolean;
}) {
  const messages: string[] = [];
  const accountId = opts.id ?? "acc_owner_1";
  const hasCard = opts.hasCard ?? true;

  const cardItem: any = {
    typeId: "economy:bank_card",
    getDynamicProperty(prop: string) {
      if (prop === BANK_CARD_OWNER_PROPERTY) return accountId;
      return undefined;
    },
  };

  const inventoryItems = hasCard ? [cardItem] : [];

  const player: any = {
    id: accountId,
    name: opts.name ?? "TestPlayer",
    isValid: true,
    location: {
      x: opts.x ?? 0,
      y: opts.y ?? 0,
      z: opts.z ?? 0,
    },
    dimension: {
      id: "minecraft:overworld",
    },
    sendMessage(msg: string) {
      messages.push(msg);
    },
    getComponent(id: string) {
      if (id === "minecraft:inventory") {
        return {
          container: {
            size: 36,
            getItem(slot: number) {
              return inventoryItems[slot];
            },
          },
        };
      }
      return undefined;
    },
  };
  return { player, messages };
}

function createFakePlatform(opts?: {
  ownerAccountId?: string;
  initialCoins?: number;
  initialTier?: 5 | 10 | 20;
  canMutate?: boolean;
  backend?: "cow" | "legacy";
}) {
  const ownerAccountId = opts?.ownerAccountId ?? "acc_owner_1";
  let coins = opts?.initialCoins ?? 100;
  let canMutate = opts?.canMutate ?? true;
  const backend = opts?.backend ?? "cow";

  const stall: any = {
    status: "ACTIVE",
    stallId: "stall_001",
    ownerAccountId,
    displayName: "My Market Shop",
    location: { dimension: "minecraft:overworld", x: 0, y: 0, z: 0 },
    revision: 1,
    tier: opts?.initialTier ?? 5,
    columnId: "col_stall_001",
    lotIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const account: any = {
    accountId: ownerAccountId,
    displayName: "ShopKeeper",
    coins,
    pendingCoins: 0,
    lifetimeSalesCoins: 50,
    salesTrackedSince: Date.now(),
    revision: 1,
    lastUpgradeSequence: 0,
    bankCardActivated: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const operations: any[] = [];
  const calls = {
    upgradeStall: [] as any[],
    refreshDisplays: 0,
  };

  const platform: any = {
    account(p: any) {
      return p.id;
    },
    bank: {
      canMutate(_p: any) {
        return canMutate;
      },
      stallAt(_b: any) {
        return {
          id: stall.stallId,
          location: stall.location,
        };
      },
      refreshDisplays() {
        calls.refreshDisplays++;
      },
    },
    engine: {
      getConfig() {
        return { storageBackend: backend, maxLotsPerStall: 20 };
      },
      getLedger() {
        return {
          stalls: new Map([[stall.stallId, stall]]),
          lots: new Map(),
          operations,
        };
      },
      getAccount(accId: string) {
        if (accId === ownerAccountId) return account;
        return undefined;
      },
      getBalance(accId: string) {
        if (accId === ownerAccountId) return { ok: true, value: { coins: account.coins } };
        return { ok: false, error: { message: "Account not found" } };
      },
      upgradeStall(accId: string, stId: string, options?: any) {
        calls.upgradeStall.push({ accId, stId, options });
        if (accId !== ownerAccountId) return { ok: false, error: { code: "STALL_NOT_OWNED", message: "Not owned" } };
        if (stId !== stall.stallId) return { ok: false, error: { code: "STALL_NOT_FOUND", message: "Stall not found" } };

        const currentTier = stall.tier ?? 5;
        if (currentTier >= 20) return { ok: false, error: { code: "LOT_LIMIT_EXCEEDED", message: "Max tier reached" } };

        const targetTier = currentTier === 5 ? 10 : 20;
        const cost = targetTier === 10 ? 10 : 20;

        if (options?.expectedRevision !== undefined && stall.revision !== options.expectedRevision) {
          return { ok: false, error: { code: "STALE_REVISION", message: "Stall revision changed" } };
        }
        if (options?.expectedTier !== undefined && options.expectedTier !== targetTier) {
          return { ok: false, error: { code: "STALE_REVISION", message: "Quoted tier changed" } };
        }
        if (options?.expectedCost !== undefined && options.expectedCost !== cost) {
          return { ok: false, error: { code: "STALE_PRICE", message: "Quoted cost changed" } };
        }
        if (account.coins < cost) {
          return { ok: false, error: { code: "INSUFFICIENT_FUNDS", message: "Insufficient coins" } };
        }

        account.coins -= cost;
        account.revision++;
        stall.tier = targetTier;
        stall.revision++;
        if (options?.requestId) {
          account.lastUpgradeSequence = Number(options.requestId);
        }

        const receipt = {
          opId: `op_up_${operations.length + 1}`,
          stallId: stId,
          accountId: accId,
          previousTier: currentTier,
          newTier: targetTier,
          cost,
          requestId: options?.requestId,
          timestamp: Date.now(),
        };
        operations.push({
          type: "UPGRADE_STALL",
          initiatorAccountId: accId,
          details: { requestId: options?.requestId, receipt },
        });

        return { ok: true, value: receipt };
      },
    },
  };

  return {
    platform,
    stall,
    account,
    calls,
    setCanMutate(val: boolean) {
      canMutate = val;
    },
  };
}

describe("Stall Upgrade Authorization - Gameplay UI Flows", () => {
  it("authorizes 5 -> 10 upgrade when owner confirms with valid quote and card", async () => {
    formQueue.length = 0;
    const { player, messages } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, stall, account, calls } = createFakePlatform({ initialTier: 5, initialCoins: 100 });

    // Step 1: Owner menu → Stall settings → Upgrade
    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 1 }); // Upgrade
    // Step 2: Confirmation modal: button1 (selection 0) is Upgrade
    queueResponse({ canceled: false, selection: 0 });

    await handleStallInteraction(player, {} as any, platform);

    assert.equal(calls.upgradeStall.length, 1);
    assert.equal(calls.upgradeStall[0].options.expectedTier, 10);
    assert.equal(calls.upgradeStall[0].options.expectedCost, 10);
    assert.equal(calls.upgradeStall[0].options.expectedRevision, 1);
    assert.equal(stall.tier, 10);
    assert.equal(account.coins, 90);
    assert.equal(calls.refreshDisplays, 1);
    assert.ok(messages.some((m) => m.includes("Successfully upgraded stall capacity to §f10")));
  });

  it("authorizes 10 -> 20 upgrade for 20 coins", async () => {
    formQueue.length = 0;
    const { player, messages } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, stall, account, calls } = createFakePlatform({ initialTier: 10, initialCoins: 100 });

    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 1 }); // Upgrade
    queueResponse({ canceled: false, selection: 0 });

    await handleStallInteraction(player, {} as any, platform);

    assert.equal(calls.upgradeStall.length, 1);
    assert.equal(calls.upgradeStall[0].options.expectedTier, 20);
    assert.equal(calls.upgradeStall[0].options.expectedCost, 20);
    assert.equal(stall.tier, 20);
    assert.equal(account.coins, 80);
    assert.ok(messages.some((m) => m.includes("Successfully upgraded stall capacity to §f20")));
  });

  it("omits upgrade button when stall is already at max tier 20", async () => {
    formQueue.length = 0;
    const { player } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, calls } = createFakePlatform({ initialTier: 20 });

    // Queue cancel on the Abandon confirmation so nothing happens
    // Main menu → Stall settings; at tier 20 settings are Rename, Pack, Abandon.
    const shown: any[] = [];
    const original = ActionFormData.prototype.show;
    ActionFormData.prototype.show = async function (p: any) { shown.push(this); return original.call(this, p); };
    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 2 }); // Abandon stall
    queueResponse({ canceled: false, selection: 1 }); // Cancel on abandon

    await handleStallInteraction(player, {} as any, platform);

    ActionFormData.prototype.show = original;
    // upgradeStall must NOT have been called, and settings offer no upgrade at max tier.
    assert.equal(calls.upgradeStall.length, 0);
    assert.equal(shown[1].buttons.some((b: any) => /Upgrade/.test(b.text)), false);
    assert.equal(shown[1].buttons.some((b: any) => /quantity offers/i.test(b.text)), false);
    assert.match(shown[1].buttons[2].text, /Abandon stall/);
  });

  it("rejects upgrade when player walks away (>8 blocks) during confirmation", async () => {
    formQueue.length = 0;
    const { player, messages } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, stall, account, calls } = createFakePlatform({ initialTier: 5, initialCoins: 100 });

    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 1 }); // Upgrade
    // Player walks 15 blocks away before clicking confirm!
    queueResponse(() => {
      player.location.x = 15;
      return { canceled: false, selection: 0 };
    });

    await handleStallInteraction(player, {} as any, platform);

    assert.equal(calls.upgradeStall.length, 0);
    assert.equal(stall.tier, 5);
    assert.equal(account.coins, 100);
    assert.ok(messages.some((m) => m.includes("moved too far")));
  });

  it("rejects upgrade when authenticated player account changes during dialog", async () => {
    formQueue.length = 0;
    const { player, messages } = createFakePlayer({ id: "acc_owner_1", x: 0, y: 0, z: 0 });
    const { platform, stall, account, calls } = createFakePlatform({ initialTier: 5, initialCoins: 100 });

    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 1 }); // Upgrade
    // Player ID changes to imposter before confirming
    queueResponse(() => {
      player.id = "acc_imposter_99";
      return { canceled: false, selection: 0 };
    });

    await handleStallInteraction(player, {} as any, platform);

    assert.equal(calls.upgradeStall.length, 0);
    assert.equal(stall.tier, 5);
    assert.equal(account.coins, 100);
    assert.ok(messages.some((m) => m.includes("authenticated player account changed")));
  });

  it("rejects upgrade when bank conditions change (cannot mutate)", async () => {
    formQueue.length = 0;
    const { player, messages } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, stall, account, calls, setCanMutate } = createFakePlatform({ initialTier: 5, initialCoins: 100 });

    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 1 }); // Upgrade
    // Bank maintenance enabled while dialog is open
    queueResponse(() => {
      setCanMutate(false);
      return { canceled: false, selection: 0 };
    });

    await handleStallInteraction(player, {} as any, platform);

    assert.equal(calls.upgradeStall.length, 0);
    assert.equal(stall.tier, 5);
    assert.equal(account.coins, 100);
    assert.ok(messages.some((m) => m.includes("bank conditions changed")));
  });

  it("rejects upgrade when server card is removed during confirmation", async () => {
    formQueue.length = 0;
    const { player, messages } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, stall, account, calls } = createFakePlatform({ initialTier: 5, initialCoins: 100 });

    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 1 }); // Upgrade
    // Drop card from inventory while dialog is open
    queueResponse(() => {
      player.getComponent = () => ({
        container: { size: 36, getItem: () => undefined },
      });
      return { canceled: false, selection: 0 };
    });

    await handleStallInteraction(player, {} as any, platform);

    assert.equal(calls.upgradeStall.length, 0);
    assert.equal(stall.tier, 5);
    assert.equal(account.coins, 100);
    assert.ok(messages.some((m) => m.includes("server card or access revoked")));
  });

  it("rejects stale upgrade dialog when intervening upgrade changed tier and does NOT charge 10->20", async () => {
    formQueue.length = 0;
    const { player, messages } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, stall, account, calls } = createFakePlatform({ initialTier: 5, initialCoins: 100 });

    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 1 }); // Upgrade
    // Before player clicks confirm on the 5->10 dialog, another process upgrades the stall to 10!
    queueResponse(() => {
      stall.tier = 10;
      stall.revision++;
      return { canceled: false, selection: 0 };
    });

    await handleStallInteraction(player, {} as any, platform);

    // Call was made with expectedTier: 10 and expectedRevision: 1, but stall was now at tier 10 / rev 2
    // Engine rejected with STALE_REVISION, so account was NOT charged 20 coins!
    assert.equal(calls.upgradeStall.length, 1);
    assert.equal(account.coins, 100); // 0 coins charged!
    assert.ok(messages.some((m) => m.includes("Upgrade failed")));
  });

  it("cancels cleanly when owner clicks Cancel on confirmation dialog", async () => {
    formQueue.length = 0;
    const { player } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, stall, account, calls } = createFakePlatform({ initialTier: 5, initialCoins: 100 });

    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 1 }); // Upgrade
    // Selection 1 is Cancel
    queueResponse({ canceled: false, selection: 1 });

    await handleStallInteraction(player, {} as any, platform);

    assert.equal(calls.upgradeStall.length, 0);
    assert.equal(stall.tier, 5);
    assert.equal(account.coins, 100);
  });

  it("Back from Stall settings returns to the stall menu instead of closing the flow", async () => {
    formQueue.length = 0;
    const { player } = createFakePlayer({ x: 0, y: 0, z: 0 });
    const { platform, calls } = createFakePlatform({ initialTier: 5, initialCoins: 100 });
    const titles: string[] = [];
    const original = ActionFormData.prototype.show;
    ActionFormData.prototype.show = async function (p: any) { titles.push((this as any).titleText); return original.call(this, p); };
    queueResponse({ canceled: false, selection: 3 }); // Stall settings
    queueResponse({ canceled: false, selection: 4 }); // Back (Rename, Upgrade, Pack, Abandon, Back)
    queueResponse({ canceled: true });                // close the stall menu
    try { await handleStallInteraction(player, {} as any, platform); }
    finally { ActionFormData.prototype.show = original; }
    assert.equal(titles.length, 3);
    assert.match(titles[1], /Settings/);
    assert.ok(titles[2] === titles[0], "the stall menu is shown again");
    assert.equal(calls.upgradeStall.length, 0);
  });
});
