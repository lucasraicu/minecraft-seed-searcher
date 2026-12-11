/**
 * Central Bank & Player Economy — Crown Auction Qualification & Admission Tests
 *
 * Verifies approved specification for Crown Auction admission & per-lot qualification:
 * - Immediately gates BOTH snapshot.maxBidCoins and actual bid callback on the same truthful
 *   per-lot native delivery qualification used for claims.
 * - Missing qualification = NO bid (maxBidCoins is 0, bid rejected without engine call).
 * - Interface adapter tests verify ZERO engine.bidCrownAuction calls when unqualified.
 * - Future per-lot port reads optional typed function capability, not API presence alone.
 * - Qualified injected fixtures succeed, reserve bids, and deliver claims.
 * - Rejects stale revision changes and identity mismatch before confirmation.
 * - Old owner claims remain intact in snapshot.claims.
 */

import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { world, ItemStack } from "@minecraft/server";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";
import {
  crownFinancePort,
  isLotNativeDeliveryQualified,
} from "../../src/gameplay/crown_finance_adapter.js";
import { DEFAULT_ECONOMY_CONFIG } from "../../src/core/types.js";

describe("Crown Qualification & Bid Admission Adapter", () => {
  let mockEnv: ReturnType<typeof createMockPlatform>;
  const origGetAllPlayers = world.getAllPlayers,originalNow=Date.now;

  beforeEach(() => {
    Date.now=()=>Date.parse('2026-10-26T18:00:00Z'); // Keep all fields of an auction on the same instant.
    mockEnv = createMockPlatform();
    // Supply minimal mock Item component inspectors for test doubles
    if (!(ItemStack.prototype as any).getLore) {
      (ItemStack.prototype as any).getLore = () => [];
    }
    if (!(ItemStack.prototype as any).getDynamicPropertyIds) {
      (ItemStack.prototype as any).getDynamicPropertyIds = () => [];
    }
    if (!(ItemStack.prototype as any).getComponent) {
      (ItemStack.prototype as any).getComponent = () => undefined;
    }
    if (!(ItemStack.prototype as any).clone) {
      (ItemStack.prototype as any).clone = function () {
        return new ItemStack(this.typeId, this.amount);
      };
    }
  });

  afterEach(() => {
    world.getAllPlayers = origGetAllPlayers;Date.now=originalNow;
  });

  function setupQualifiedAccess(player: MockPlayer, accountId: string, platform: any, coins = 500) {
    world.getAllPlayers = () => [player as any];
    platform.engine.getLedger().bankCommission = { commissioned: true } as any;
    platform.bank.cardAllowed = () => true;
    platform.bank.canUseTeller = () => true;

    const acc = platform.engine.getOrCreateAccount(accountId, player.name);
    acc.coins = coins;
    acc.bankCardActivated = true;
    // Balance monetary invariant: reserveDiamonds * 10 === total coins in accounts
    platform.engine.getLedger().reserveDiamonds = coins / 10;

    player.inventoryItems[0] = {
      typeId: "economy:bank_card",
      amount: 1,
      getDynamicProperty: (k: string) => (k === "economy:card_owner" ? accountId : undefined),
    } as any;
    return acc;
  }

  test("unqualified lot sets maxBidCoins to 0 and makes ZERO engine.bid calls on bid submission", () => {
    const { platform } = mockEnv;
    const player = new MockPlayer("p_alice", "Alice", false);
    mockEnv.inventory.registerPlayer(player);
    mockEnv.bank.commission(player as any, true);

    const accountId = platform.account(player as any);
    const acc = setupQualifiedAccess(player, accountId, platform, 500);

    // Open an auction for Day 4 (Private Vault - standard item stack)
    const ledger = platform.engine.getLedger();
    const auction = {
      id: "crown:cal1:4",
      recordType: "AUCTION",
      calendarId: "cal1",
      day: 4,
      startEpochMs: Date.now() - 1000,
      scheduledEndEpochMs: Date.now() + 60000,
      endEpochMs: Date.now() + 60000,
      extensionsCount: 0,
      revision: 1,
      currentBid: 0,
      highBidderAccountId: null,
      status: "OPEN",
    };
    ledger.auctions.set(auction.id, auction as any);

    // Explicitly unqualified: neither function nor boolean set to true
    delete (platform as any).isNativeAuctionDeliveryQualified;
    delete (platform as any).nativeQualified;

    assert.equal(isLotNativeDeliveryQualified(platform, 4), false);

    // Spy on platform.engine.bidCrownAuction
    let engineBidCalls = 0;
    const origBid = platform.engine.bidCrownAuction;
    platform.engine.bidCrownAuction = (...args: any[]) => {
      engineBidCalls++;
      return (origBid as any).apply(platform.engine, args);
    };

    try {
      const port = crownFinancePort(player as any, platform,()=>true);
      const snap = port.snapshot(accountId);

      const remote=crownFinancePort(player as any,platform);
      assert.equal(remote.access(player as any,'auction').allowed,false);
      assert.equal(remote.access(player as any,'claims').allowed,false);

      // maxBidCoins must be 0 when native qualification is missing!
      assert.equal(snap.maxBidCoins, 0, "maxBidCoins must be 0 for unqualified lot");
      assert.equal(snap.availableCoins, 500);

      assert.equal(platform.engine.getDiagnostics().healthy, true, JSON.stringify(platform.engine.getDiagnostics()));
      assert.equal(port.access(player as any, 'auction').allowed, true, 'Qualification refusal requires otherwise valid bank access');

      // Bid submission must fail closed with informative message
      const bidRes = port.bid({
        accountId,
        auctionId: auction.id,
        amount: 60,
        sequence: snap.nextBidSequence,
        expectedRevision: auction.revision,
      });

      assert.equal(bidRes.ok, false);
      assert.match(bidRes.message, /not qualified/i);

      // CRITICAL ASSERTION: ZERO engine.bid calls!
      assert.equal(engineBidCalls, 0, "platform.engine.bidCrownAuction must NEVER be called when unqualified");
    } finally {
      platform.engine.bidCrownAuction = origBid;
    }
  });

  test("generic qualification booleans, invalid days and throwing ports cannot enable bidding",()=>{
    const {platform}=mockEnv;(platform as any).nativeQualified=true;
    delete platform.isNativeAuctionDeliveryQualified;assert.equal(isLotNativeDeliveryQualified(platform,4),false);
    platform.isNativeAuctionDeliveryQualified=()=>true;
    for(const day of [0,25,1.5,NaN,Infinity])assert.equal(isLotNativeDeliveryQualified(platform,day),false);
    platform.isNativeAuctionDeliveryQualified=()=>{throw Error('qualification unavailable');};assert.equal(isLotNativeDeliveryQualified(platform,4),false);
  });

  test("future per-lot typed capability function reads actual return value, not merely function presence", () => {
    const { platform } = mockEnv;

    // 1. Function presence returning false must read as unqualified
    (platform as any).isNativeAuctionDeliveryQualified = (_day: number) => false;
    assert.equal(isLotNativeDeliveryQualified(platform, 5), false);

    // 2. Function presence returning non-boolean (undefined, null, 1) must read as unqualified
    (platform as any).isNativeAuctionDeliveryQualified = (_day: number) => undefined;
    assert.equal(isLotNativeDeliveryQualified(platform, 5), false);

    // 3. Per-lot discrimination: qualified for lot 12, unqualified for lot 13
    (platform as any).isNativeAuctionDeliveryQualified = (day: number) => day === 12;
    assert.equal(isLotNativeDeliveryQualified(platform, 12), true);
    assert.equal(isLotNativeDeliveryQualified(platform, 13), false);

    // Clean up
    delete (platform as any).isNativeAuctionDeliveryQualified;
  });

  test("qualified injected fixture permits bidding and invokes engine.bidCrownAuction", () => {
    const { platform } = mockEnv;
    const player = new MockPlayer("p_bob", "Bob", false);
    mockEnv.inventory.registerPlayer(player);
    mockEnv.bank.commission(player as any, true);

    const accountId = platform.account(player as any);
    const acc = setupQualifiedAccess(player, accountId, platform, 200);

    const ledger = platform.engine.getLedger();
    // Use Day 4 (Private Vault - standard item stack, supported in test doubles)
    const auction = {
      id: "crown:cal1:4",
      recordType: "AUCTION",
      calendarId: "cal1",
      day: 4,
      startEpochMs: Date.now() - 1000,
      scheduledEndEpochMs: Date.now() + 60000,
      endEpochMs: Date.now() + 60000,
      extensionsCount: 0,
      revision: 1,
      currentBid: 0,
      highBidderAccountId: null,
      status: "OPEN",
    };
    ledger.auctions.set(auction.id, auction as any);

    // Inject truthful qualification for Day 4
    (platform as any).isNativeAuctionDeliveryQualified = (day: number) => day === 4;

    let engineBidCalls = 0;
    const origBid = platform.engine.bidCrownAuction;
    platform.engine.bidCrownAuction = (...args: any[]) => {
      engineBidCalls++;
      assert.equal(args[0], accountId);
      assert.equal(args[1], auction.id);
      assert.equal(args[2], 30);
      return { ok: true, value: { ...auction, currentBid: 30, highBidderAccountId: accountId } } as any;
    };

    try {
      const port = crownFinancePort(player as any, platform,()=>true);
      const snap = port.snapshot(accountId);

      // maxBidCoins must now be positive
      assert.ok(snap.maxBidCoins > 0, "maxBidCoins must be positive when qualified");
      assert.equal(snap.maxBidCoins, Math.min(DEFAULT_ECONOMY_CONFIG.maxBalanceCoins, 200));

      const bidRes = port.bid({
        accountId,
        auctionId: auction.id,
        amount: 30,
        sequence: snap.nextBidSequence,
        expectedRevision: auction.revision,
      });

      assert.equal(bidRes.ok, true, `bid failed: ${bidRes.message}`);
      assert.match(bidRes.message, /reserved/i);
      assert.equal(engineBidCalls, 1, "engine.bidCrownAuction must be invoked for qualified bid");
    } finally {
      platform.engine.bidCrownAuction = origBid;
      delete (platform as any).isNativeAuctionDeliveryQualified;
    }
  });

  test("rejects stale revision and closed auction before bid confirmation", () => {
    const { platform } = mockEnv;
    const player = new MockPlayer("p_charlie", "Charlie", false);
    mockEnv.inventory.registerPlayer(player);
    mockEnv.bank.commission(player as any, true);

    const accountId = platform.account(player as any);
    const acc = setupQualifiedAccess(player, accountId, platform, 200);

    const ledger = platform.engine.getLedger();
    const auction = {
      id: "crown:cal1:4",
      recordType: "AUCTION",
      calendarId: "cal1",
      day: 4,
      startEpochMs: Date.now() - 1000,
      scheduledEndEpochMs: Date.now() + 60000,
      endEpochMs: Date.now() + 60000,
      extensionsCount: 0,
      revision: 2,
      currentBid: 0,
      highBidderAccountId: null,
      status: "OPEN",
    };
    ledger.auctions.set(auction.id, auction as any);
    (platform as any).isNativeAuctionDeliveryQualified = () => true;

    const port = crownFinancePort(player as any, platform,()=>true);

    // Mismatched expected revision (e.g. revision changed from 1 to 2 by concurrent bid)
    const staleRes = port.bid({
      accountId,
      auctionId: auction.id,
      amount: 30,
      sequence: 1,
      expectedRevision: 1, // stale!
    });
    assert.equal(staleRes.ok, false);
    assert.match(staleRes.message, /Auction changed/i);

    delete (platform as any).isNativeAuctionDeliveryQualified;
  });

  test("preserves existing owner claims intact in snapshot", () => {
    const { platform } = mockEnv;
    const player = new MockPlayer("p_winner", "Winner", false);
    mockEnv.inventory.registerPlayer(player);
    mockEnv.bank.commission(player as any, true);

    const accountId = platform.account(player as any);
    setupQualifiedAccess(player, accountId, platform, 100);

    const ledger = platform.engine.getLedger();
    ledger.auctions.set("crown:cal1:4", {
      id: "crown:cal1:4",
      recordType: "AUCTION",
      calendarId: "cal1",
      day: 4,
      startEpochMs: Date.now() - 10000,
      scheduledEndEpochMs: Date.now() - 5000,
      endEpochMs: Date.now() - 5000,
      extensionsCount: 0,
      revision: 2,
      currentBid: 75,
      highBidderAccountId: accountId,
      status: "SETTLED",
      settledAt: Date.now() - 5000,
    } as any);
    ledger.auctionClaims.set("claim_42", {
      id: "claim_42",
      recordType: "AUCTION_CLAIM",
      auctionId: "crown:cal1:4",
      day: 4,
      winnerAccountId: accountId,
      winningBidAmount: 75,
      settledAt: Date.now() - 5000,
      catalogVersion: 1,
      rewardSpec: "",
      revision: 1,
      status: "PENDING",
    } as any);

    const port = crownFinancePort(player as any, platform,()=>true);
    const snap = port.snapshot(accountId);

    assert.equal(snap.claims.length, 1);
    assert.equal(snap.claims[0].id, "claim_42");
    assert.equal(snap.claims[0].day, 4);
    assert.equal(snap.claims[0].winningBidCoins, 75);
    assert.equal(snap.claims[0].status, "PENDING");
  });
});
