/**
 * Gateway Staleness & Concurrency Tests
 * Verifies that stale form submissions (revisions or price changed during UI wait)
 * are rejected cleanly by the core gateway without balance or item corruption.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createMockPlatform, MockPlayer, type MockItemStack } from "./mock_minecraft.js";

describe("Gateway Staleness & Concurrency", () => {
  let mockEnv: ReturnType<typeof createMockPlatform>;
  let seller: MockPlayer;
  let buyer: MockPlayer;

  beforeEach(() => {
    mockEnv = createMockPlatform();
    seller = new MockPlayer("seller_1", "SellerSteve");
    buyer = new MockPlayer("buyer_1", "BuyerBob");

    mockEnv.inventory.registerPlayer(seller);
    mockEnv.inventory.registerPlayer(buyer);

    // Fund buyer with 1000 coins (deposit 100 diamonds)
    buyer.inventoryItems[0] = { typeId: "minecraft:diamond", amount: 100 };
    mockEnv.engine.deposit("acc_buyer_1", 100);

    // Setup seller stall
    mockEnv.engine.claimStall("acc_seller_1", "stall_01", "Steve's Shop", {
      dimension: "minecraft:overworld",
      x: 0,
      y: 64,
      z: 0,
    });
  });

  it("should reject purchase when lot revision changes between form open and commit (reprice race)", () => {
    const sword: MockItemStack = {
      typeId: "minecraft:diamond_sword",
      amount: 1,
      damage: 0,
      maxDamage: 1561,
    };
    seller.inventoryItems[0] = sword;

    // Seller lists sword for 100 coins (Lot revision = 1)
    const listRes = mockEnv.engine.listLot("acc_seller_1", "stall_01", sword, 100, 1);
    assert.equal(listRes.ok, true);
    if (!listRes.ok) return;

    const lotId = listRes.value.lotId;
    const initialLot = mockEnv.engine.getLedger().lots.get(lotId);
    assert.ok(initialLot);
    if (!initialLot) return;

    assert.equal(initialLot.revision, 1);
    assert.equal(initialLot.priceCoins, 100);

    // Buyer opens form (captures expectedRevision: 1, expectedPrice: 100)
    const buyerSnapshotRevision = initialLot.revision;
    const buyerSnapshotPrice = initialLot.priceCoins;

    // While buyer views form, seller reprices lot to 150 coins (Revision becomes 2)
    const repriceRes = mockEnv.engine.repriceLot("acc_seller_1", lotId, 150, buyerSnapshotRevision);
    assert.equal(repriceRes.ok, true);
    if (!repriceRes.ok) return;

    assert.equal(repriceRes.value.revision, 2);
    assert.equal(repriceRes.value.priceCoins, 150);

    // Buyer confirms purchase using stale expectedRevision = 1
    const buyRes = mockEnv.engine.buyLot("acc_buyer_1", lotId, {
      expectedRevision: buyerSnapshotRevision,
      expectedPrice: buyerSnapshotPrice,
    });

    // Core gateway MUST reject with STALE_REVISION error!
    assert.equal(buyRes.ok, false);
    if (!buyRes.ok) {
      assert.equal(buyRes.error.code, "STALE_REVISION");
    }

    // Verify invariant: Buyer coins NOT debited, seller coins NOT credited
    const buyerBal = mockEnv.engine.getBalance("acc_buyer_1");
    assert.equal(buyerBal.ok && buyerBal.value.coins, 1000);

    const sellerBal = mockEnv.engine.getBalance("acc_seller_1");
    assert.equal(sellerBal.ok && sellerBal.value.coins, 0);

    // Escrow still holds the item
    assert.equal(mockEnv.engine.getLedger().lots.get(lotId)?.status, "ACTIVE");
  });

  it("should reject purchase when expectedPrice differs even if revision is omitted", () => {
    const bow: MockItemStack = {
      typeId: "minecraft:bow",
      amount: 1,
    };
    seller.inventoryItems[0] = bow;

    const listRes = mockEnv.engine.listLot("acc_seller_1", "stall_01", bow, 50, 1);
    assert.equal(listRes.ok, true);
    if (!listRes.ok) return;

    const lotId = listRes.value.lotId;

    // Buyer attempts to buy expecting price 40 instead of actual 50
    const buyRes = mockEnv.engine.buyLot("acc_buyer_1", lotId, {
      expectedPrice: 40,
    });

    assert.equal(buyRes.ok, false);
    if (!buyRes.ok) {
      assert.equal(buyRes.error.code, "STALE_PRICE");
    }
  });

  it("should fail cleanly when selected item slot is moved across await before synchronous listLot", () => {
    // Simulate seller having item in slot 5
    const potion: MockItemStack = {
      typeId: "minecraft:healing_potion",
      amount: 2,
    };
    seller.inventoryItems[5] = potion;

    // UI form was opened showing slot 5 has 2 potions
    // During await, player moved or used the item: slot 5 is now empty
    seller.inventoryItems[5] = undefined;

    // Fresh selection immediately before engine.listLot detects slot modification
    assert.throws(
      () => {
        mockEnv.inventory.selectStack(seller.id, 5);
      },
      /Slot empty/
    );
  });
});
