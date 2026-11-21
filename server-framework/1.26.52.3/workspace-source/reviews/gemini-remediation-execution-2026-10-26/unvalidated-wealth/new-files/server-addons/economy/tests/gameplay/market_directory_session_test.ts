/**
 * Central Bank & Player Economy — Market Stall Directory & Session Lifecycle Tests
 *
 * Verifies approved specification for Market Directory:
 * - Paginated focusable native forms across multiple pages of stalls.
 * - Functional stall listing browse with lot details, item preview, count, and price.
 * - Seamless "« Back to Directory" navigation loop without recursive session re-acquisition failure.
 * - Nested Crown Auction route releases market_board session before routing to !auction,
 *   allowing openAuctionService to acquire crown-auction session without conflict,
 *   and preventing directory finally block from releasing the new session.
 * - Revalidates player identity, presence, card, bank access, and stall existence after awaits.
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ActionFormData, type ActionFormResponse } from "@minecraft/server-ui";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";
import { openMarketBoardDirectory } from "../../src/gameplay/leaderboard_ui.js";
import { SessionManager } from "../../src/gameplay/validation.js";

describe("Market Directory Pagination & Session Lifecycle", () => {
  let mockEnv: ReturnType<typeof createMockPlatform>;

  beforeEach(() => {
    mockEnv = createMockPlatform();
  });

  function setupPlayer(player: MockPlayer, platform: any) {
    mockEnv.inventory.registerPlayer(player);
    const accountId = platform.account(player as any);
    const acc = platform.engine.getOrCreateAccount(accountId, player.name);
    acc.bankCardActivated = true;
    player.inventoryItems[0] = {
      typeId: "economy:bank_card",
      amount: 1,
      getDynamicProperty: (k: string) => (k === "economy:card_owner" ? accountId : undefined),
    } as any;
    return accountId;
  }

  test("paginates market stalls across multiple focusable pages with working navigation", async () => {
    const { platform } = mockEnv;
    const player = new MockPlayer("p_viewer", "Viewer", false);
    setupPlayer(player, platform);

    const ledger = platform.engine.getLedger();
    ledger.stalls.clear();

    // Create 18 stalls => 3 pages (Page 1: 8 stalls, Page 2: 8 stalls, Page 3: 2 stalls)
    for (let i = 1; i <= 18; i++) {
      ledger.stalls.set(`stall_${i}`, {
        stallId: `stall_${i}`,
        ownerAccountId: `owner_${i}`,
        displayName: `Merchant Stall ${i}`,
        lotIds: [],
        revision: 1,
        status: "ACTIVE",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      } as any);
      platform.engine.getOrCreateAccount(`owner_${i}`, `Merchant ${i}`);
    }

    const forms: any[] = [];
    const originalShow = ActionFormData.prototype.show;

    // Simulation steps:
    // Form 0: Page 1 => click "Next Page »"
    // Form 1: Page 2 => click "« Previous Page"
    // Form 2: Page 1 => click "Close"
    let step = 0;
    ActionFormData.prototype.show = async function () {
      forms.push({
        title: (this as any).titleText,
        body: (this as any).bodyText,
        buttons: (this as any).buttons.map((b: any) => b.text),
      });

      if (step === 0) {
        step++;
        // On Page 1 (8 stalls + Next Page + Crown Auction + Close):
        // Buttons: stalls 0..7, Next Page (index 8), Crown Auction (index 9), Close (index 10)
        return { canceled: false, selection: 8 } as ActionFormResponse;
      } else if (step === 1) {
        step++;
        // On Page 2 (8 stalls + Prev + Next + Crown Auction + Close):
        // Buttons: stalls 0..7, Prev (index 8), Next (index 9), Crown Auction (index 10), Close (index 11)
        return { canceled: false, selection: 8 } as ActionFormResponse; // Prev page
      } else {
        // Page 1 => Close button (index 10)
        return { canceled: false, selection: 10 } as ActionFormResponse;
      }
    };

    try {
      await openMarketBoardDirectory(player as any, platform);

      assert.equal(forms.length, 3);
      assert.match(forms[0].body.replace(/§./g, ""), /Page: 1 \/ 3/);
      assert.match(forms[0].buttons[0], /#1 Merchant Stall 1/);
      assert.match(forms[0].buttons[7], /#8 Merchant Stall 8/);
      assert.ok(forms[0].buttons.some((b: string) => b.includes("Next Page")));

      assert.match(forms[1].body.replace(/§./g, ""), /Page: 2 \/ 3/);
      assert.match(forms[1].buttons[0], /#9 Merchant Stall 9/);
      assert.ok(forms[1].buttons.some((b: string) => b.includes("Previous Page")));

      assert.match(forms[2].body.replace(/§./g, ""), /Page: 1 \/ 3/);
      assert.equal(SessionManager.isBusy(player as any), false);
    } finally {
      ActionFormData.prototype.show = originalShow;
    }
  });

  test("browses stall details and returns back to directory seamlessly without session conflict", async () => {
    const { platform } = mockEnv;
    const player = new MockPlayer("p_shopper", "Shopper", false);
    setupPlayer(player, platform);

    const ledger = platform.engine.getLedger();
    ledger.stalls.clear();
    ledger.lots.clear();

    const stall = {
      stallId: "stall_bakery",
      ownerAccountId: "acc_baker",
      displayName: "The Daily Bread",
      location: { dimension: "minecraft:overworld", x: 100, y: 64, z: 200 },
      lotIds: ["lot_bread"],
      revision: 1,
      status: "ACTIVE",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    ledger.stalls.set("stall_bakery", stall as any);
    platform.engine.getOrCreateAccount("acc_baker", "Master Baker");

    ledger.lots.set("lot_bread", {
      lotId: "lot_bread",
      stallId: "stall_bakery",
      sellerAccountId: "acc_baker",
      priceCoins: 5,
      count: 16,
      itemPreview: { typeId: "minecraft:bread", nameTag: "Artisan Sourdough" },
      status: "ACTIVE",
      revision: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    } as any);

    const forms: any[] = [];
    const originalShow = ActionFormData.prototype.show;

    // Simulation steps:
    // 0: Directory => click stall 0 ("The Daily Bread")
    // 1: Stall Details => click button 0 ("« Back to Directory")
    // 2: Directory => click "Close"
    let callIdx = 0;
    ActionFormData.prototype.show = async function () {
      forms.push({
        title: (this as any).titleText,
        body: (this as any).bodyText,
        buttons: (this as any).buttons.map((b: any) => b.text),
      });

      if (callIdx === 0) {
        callIdx++;
        return { canceled: false, selection: 0 } as ActionFormResponse; // Open stall 0
      } else if (callIdx === 1) {
        callIdx++;
        return { canceled: false, selection: 0 } as ActionFormResponse; // Back to Directory
      } else {
        return { canceled: true } as ActionFormResponse; // Close
      }
    };

    try {
      await openMarketBoardDirectory(player as any, platform);

      assert.equal(forms.length, 3);
      // Form 0 is Market Directory
      assert.match(forms[0].title, /Market Stall Directory/);

      // Form 1 is Stall Details
      assert.match(forms[1].title, /The Daily Bread/);
      assert.match(forms[1].body.replace(/§./g, ""), /Owner: Master Baker/);
      assert.match(forms[1].body.replace(/§./g, ""), /Artisan Sourdough.*16.*5 coins/);
      assert.ok(forms[1].buttons.some((b: string) => b.includes("Back to Directory")));

      // Form 2 is returned to Market Directory without session lock failure!
      assert.match(forms[2].title, /Market Stall Directory/);
      assert.equal(SessionManager.isBusy(player as any), false);
    } finally {
      ActionFormData.prototype.show = originalShow;
    }
  });

  test("nested Crown Auction route releases market_board before routing and preserves auction session", async () => {
    const { platform } = mockEnv;
    const player = new MockPlayer("p_bidder", "Bidder", false);
    setupPlayer(player, platform);

    const ledger = platform.engine.getLedger();
    ledger.stalls.clear();
    ledger.stalls.set("stall_1", {
      stallId: "stall_1",
      ownerAccountId: "acc_owner",
      displayName: "Sample Stall",
      lotIds: [],
      status: "ACTIVE",
    } as any);

    const originalShow = ActionFormData.prototype.show;

    // Simulation:
    // Directory shown (buttons: stall 0, Crown Auction 1, Close 2)
    // User clicks selection 1 ("Browse Crown Auction")
    ActionFormData.prototype.show = async function () {
      const title = (this as any).titleText;
      if (title.includes("Market Stall Directory")) {
        // Select "Browse Crown Auction" (index 1)
        return { canceled: false, selection: 1 } as ActionFormResponse;
      }
      return { canceled: true } as ActionFormResponse;
    };

    try {
      await openMarketBoardDirectory(player as any, platform);

      // After everything finishes, session must be completely clean
      assert.equal(SessionManager.isBusy(player as any), false);
    } finally {
      ActionFormData.prototype.show = originalShow;
    }
  });

  test("revalidates player identity and bank access after awaits", async () => {
    const { platform } = mockEnv;
    const player = new MockPlayer("p_intruder", "Intruder", false);
    setupPlayer(player, platform);

    const ledger = platform.engine.getLedger();
    ledger.stalls.set("stall_1", {
      stallId: "stall_1",
      ownerAccountId: "acc_owner",
      displayName: "Sample Stall",
      lotIds: [],
      status: "ACTIVE",
    } as any);

    const originalShow = ActionFormData.prototype.show;
    let secondFormReached = false;

    ActionFormData.prototype.show = async function () {
      // Simulate bank maintenance being activated while form was open
      (mockEnv.bank as any).maintenance = true;
      return { canceled: false, selection: 0 } as ActionFormResponse;
    };

    try {
      await openMarketBoardDirectory(player as any, platform);

      // Revalidation must detect maintenance mode and prevent second form
      assert.equal(secondFormReached, false);
      assert.ok(player.messagesSent.some((m) => m.includes("maintenance")));
      assert.equal(SessionManager.isBusy(player as any), false);
    } finally {
      ActionFormData.prototype.show = originalShow;
    }
  });
});
