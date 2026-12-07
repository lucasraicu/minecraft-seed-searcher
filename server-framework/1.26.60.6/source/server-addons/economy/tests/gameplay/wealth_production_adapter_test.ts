/**
 * Central Bank & Player Economy — Wealth Production Adapter Tests
 *
 * Verifies approved specification for authoritative wealth calculation and daily schedule:
 * - Fresh verified wealth: available + pendingCoins + own funded request rewards counted once.
 * - Fixes Finding 6 regression: pendingCoins (not pendingEarningsCoins) correctly accounts
 *   for pending earnings, ranking 10 available + 100 pending above 20 available + 0 pending.
 * - Typed WealthContributionAdapter integration allows future Special Requests holds from shared root.
 * - Strictly excludes public treasury (ROYAL_TREASURY), fee burns, and other players' holdings.
 * - Safe display name fallback: NEVER leaks or exposes internal account IDs (falls back to "Unknown").
 * - Strips section codes (§) and control characters from player names.
 * - Rejects unhealthy/invariant-broken/corrupted states with honest unavailable status.
 * - Removes 30-minute parallel broadcast while preserving on-demand player command aliases.
 * - Preserves offline account eligibility and deterministic tie-breaking.
 */

import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { world, system, CustomCommandStatus } from "@minecraft/server";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";
import {
  getVerifiedWealthRanking,
  computeRankedWealthEntries,
  sanitizeSafeDisplayName,
  registerWealthContributionAdapter,
  type WealthContributionAdapter,
} from "../../src/gameplay/verified_wealth_snapshot.js";
import {
  initializeChatAndBroadcasts,
  registerCustomCommands,
  setGameplayPlatform,
} from "../../src/gameplay/chat_and_commands.js";
import { getRankedLeaderboard } from "../../src/gameplay/leaderboard_ui.js";

describe("Authoritative Wealth Production Adapter & Cadence", () => {
  let mockEnv: ReturnType<typeof createMockPlatform>;

  const dynamicProps = new Map<string, any>();

  beforeEach(() => {
    mockEnv = createMockPlatform();
    setGameplayPlatform(mockEnv.platform);
    registerWealthContributionAdapter(undefined);
    dynamicProps.clear();
    (world as any).getDynamicProperty = (k: string) => dynamicProps.get(k);
    (world as any).setDynamicProperty = (k: string, v: any) => dynamicProps.set(k, v);
  });

  afterEach(() => {
    registerWealthContributionAdapter(undefined);
    delete (world as any).getDynamicProperty;
    delete (world as any).setDynamicProperty;
  });

  test("correctly includes pendingCoins and ranks 10 available + 100 pending above 20 available + 0 pending", () => {
    const { platform } = mockEnv;
    const ledger = platform.engine.getLedger();
    ledger.accounts.clear();

    // Player A: 10 available, 100 pending => 110 total
    const accA = platform.engine.getOrCreateAccount("acc_alice", "Alice");
    accA.coins = 10;
    accA.pendingCoins = 100;

    // Player B: 20 available, 0 pending => 20 total
    const accB = platform.engine.getOrCreateAccount("acc_bob", "Bob");
    accB.coins = 20;
    accB.pendingCoins = 0;

    const ranking = computeRankedWealthEntries(platform);
    assert.equal(ranking.length, 2);
    assert.equal(ranking[0].accountId, "acc_alice");
    assert.equal(ranking[0].totalWealth, 110);
    assert.equal(ranking[0].displayName, "Alice");
    assert.equal(ranking[1].accountId, "acc_bob");
    assert.equal(ranking[1].totalWealth, 20);
    assert.equal(ranking[1].displayName, "Bob");

    // Leaderboard display must reflect the exact same ranking
    const lb = getRankedLeaderboard(platform, true);
    assert.equal(lb.entries.length, 2);
    assert.equal(lb.entries[0].displayName, "Alice");
    assert.equal(lb.entries[0].coins, 110);
    assert.equal(lb.entries[0].rank, 1);
    assert.equal(lb.entries[1].displayName, "Bob");
    assert.equal(lb.entries[1].coins, 20);
    assert.equal(lb.entries[1].rank, 2);
  });

  test("saved exact bot names are absent from wealth rankings while similar human names remain", () => {
    const { platform } = mockEnv;
    platform.engine.getLedger().accounts.clear();
    const bot = platform.engine.getOrCreateAccount("old_server_actor", "TownMapSurveyor");
    bot.coins = 1000;
    const townSetup = platform.engine.getOrCreateAccount("town_setup_actor", "TownSetup");
    townSetup.coins = 2000;
    const human = platform.engine.getOrCreateAccount("offline_human", "TownMapSurveyorFan");
    human.coins = 2;
    const similarHuman = platform.engine.getOrCreateAccount("similar_human", "TownSetupFan");
    similarHuman.coins = 1;

    assert.deepEqual(computeRankedWealthEntries(platform).map(row => row.accountId), ["offline_human", "similar_human"]);
    assert.deepEqual(getRankedLeaderboard(platform, true).entries.map(row => row.displayName), ["TownMapSurveyorFan", "TownSetupFan"]);
    assert.equal(platform.engine.getLedger().accounts.get("old_server_actor")?.coins, 1000);
    assert.equal(platform.engine.getLedger().accounts.get("town_setup_actor")?.coins, 2000);
  });

  test("safe display name fallback NEVER outputs internal account IDs", () => {
    assert.equal(sanitizeSafeDisplayName(undefined), "Unknown");
    assert.equal(sanitizeSafeDisplayName(""), "Unknown");
    assert.equal(sanitizeSafeDisplayName("   "), "Unknown");
    assert.equal(sanitizeSafeDisplayName("§6§lGolden§r Warrior"), "Golden Warrior");
    assert.equal(sanitizeSafeDisplayName("Bad\nName\t\r"), "Bad Name");

    const { platform } = mockEnv;
    const ledger = platform.engine.getLedger();
    ledger.accounts.clear();

    // Create account with empty/whitespace displayName
    const acc = platform.engine.getOrCreateAccount("secret_hash_999", "");
    acc.displayName = ""; // explicitly clear
    acc.coins = 50;
    acc.pendingCoins = 0;

    const entries = computeRankedWealthEntries(platform);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].displayName, "Unknown");
    assert.ok(!entries[0].displayName.includes("secret_hash_999"));

    const lb = getRankedLeaderboard(platform, true);
    assert.equal(lb.entries[0].displayName, "Unknown");
    assert.ok(!lb.entries[0].displayName.includes("secret_hash_999"));
  });

  test("includes own-funded request holds via WealthContributionAdapter and excludes public treasury/burns", () => {
    const { platform } = mockEnv;
    const ledger = platform.engine.getLedger();
    ledger.accounts.clear();

    const acc = platform.engine.getOrCreateAccount("acc_trader", "Trader");
    acc.coins = 100;
    acc.pendingCoins = 50;

    // Public treasury hold in shared root: must be strictly excluded!
    ledger.publicHolds.set("hold_royal", {
      holdId: "hold_royal",
      kind: "ROYAL_TREASURY",
      coins: 5000,
      status: "HELD",
      revision: 1,
      createdAt: Date.now(),
    });

    // Monetary burn state: must be strictly excluded!
    ledger.monetary.withdrawalBurnCoins = 300;
    ledger.monetary.marketTaxBurnCoins = 150;

    // Register a typed WealthContributionAdapter from shared root for Item Special Requests
    const customAdapter: WealthContributionAdapter = {
      getOwnFundedRequestHolds(accountId: string): number {
        if (accountId === "acc_trader") return 75; // 75 coins held in own special requests
        return 0;
      },
    };
    registerWealthContributionAdapter(customAdapter);

    const ranking = computeRankedWealthEntries(platform);
    assert.equal(ranking.length, 1);
    // 100 available + 50 pending + 75 request holds = 225 total wealth
    assert.equal(ranking[0].totalWealth, 225);
    assert.equal(ranking[0].availableCoins, 100);
    assert.equal(ranking[0].pendingCoins, 50);
    assert.equal(ranking[0].holdCoins, 75);

    // Verify fallback to platform.wealthContributionAdapter
    registerWealthContributionAdapter(undefined);
    (platform as any).wealthContributionAdapter = {
      getOwnFundedRequestHolds: (id: string) => (id === "acc_trader" ? 40 : 0),
    };
    const ranking2 = computeRankedWealthEntries(platform);
    assert.equal(ranking2[0].totalWealth, 190); // 100 + 50 + 40
    delete (platform as any).wealthContributionAdapter;
  });

  test("fails closed with status unhealthy when monetary invariant or diagnostics fail", () => {
    const { platform } = mockEnv;

    // Healthy baseline
    const healthySnap = getVerifiedWealthRanking(platform);
    assert.equal(healthySnap.status, "healthy");

    // Simulate invariant failure in diagnostics
    const origDiag = platform.engine.getDiagnostics;
    platform.engine.getDiagnostics = () => ({
      healthy: false,
      invariantHolds: false,
      discrepancyCoins: 100,
      totalAccounts: 1,
      totalCoins: 100,
      reserveDiamonds: 0,
      activeStalls: 0,
      activeLots: 0,
      quarantineCount: 0,
      pendingQuarantineCount: 0,
      currentGeneration: 1,
      shardCount: 1,
      shardBytesUsage: {},
      warnings: ["INVARIANT_DISCREPANCY"],
    });

    try {
      const snap = getVerifiedWealthRanking(platform);
      assert.equal(snap.status, "unhealthy");
      assert.ok(snap.reason?.includes("invariant"));
    } finally {
      platform.engine.getDiagnostics = origDiag;
    }
  });

  test("includes offline accounts in authoritative ranking snapshot and handles ties", () => {
    const { platform } = mockEnv;
    const ledger = platform.engine.getLedger();
    ledger.accounts.clear();

    // Two offline players with identical total wealth
    const acc1 = platform.engine.getOrCreateAccount("acc_offline_b", "Bravo");
    acc1.coins = 50;
    acc1.pendingCoins = 50; // total 100

    const acc2 = platform.engine.getOrCreateAccount("acc_offline_a", "Alpha");
    acc2.coins = 80;
    acc2.pendingCoins = 20; // total 100

    const ranking = computeRankedWealthEntries(platform);
    assert.equal(ranking.length, 2);
    // Stable tie-break by accountId ascending: acc_offline_a precedes acc_offline_b
    assert.equal(ranking[0].accountId, "acc_offline_a");
    assert.equal(ranking[1].accountId, "acc_offline_b");

    // Leaderboard displays shared rank #1 for both
    const lb = getRankedLeaderboard(platform, true);
    assert.equal(lb.entries[0].rank, 1);
    assert.equal(lb.entries[1].rank, 1);
  });

  test("daily-only announcement scheduler is installed by initializeChatAndBroadcasts", () => {
    const { platform } = mockEnv;

    // Track interval registrations on system
    const intervals: number[] = [];
    const origRunInterval = system.runInterval;
    system.runInterval = (cb: () => void, intervalTicks: number) => {
      intervals.push(intervalTicks);
      return origRunInterval.call(system, cb, intervalTicks);
    };

    try {
      initializeChatAndBroadcasts(platform);

      // Verify that 20-tick daily scheduler interval is registered
      assert.ok(intervals.includes(20), "20-tick daily scheduler interval must be installed");

      // Verify that the old 36,000 tick (30-min) broadcast interval was REMOVED
      assert.ok(!intervals.includes(36_000), "Old 30-min broadcast interval must NOT be registered");
    } finally {
      system.runInterval = origRunInterval;
    }
  });

  test("on-demand custom slash command /economy:leaderboard remains functional", () => {
    const { platform } = mockEnv;
    const registry: any = {
      commands: new Map<string, any>(),
      registerCommand(def: any, callback: any) {
        this.commands.set(def.name, callback);
      },
    };

    registerCustomCommands(registry);
    const lbCmd = registry.commands.get("economy:leaderboard");
    assert.ok(typeof lbCmd === "function", "/economy:leaderboard command must be registered");

    const player = new MockPlayer("viewer", "Viewer", false);
    const origin = { sourceType: 1, sourceEntity: player }; // Entity origin

    const res = lbCmd(origin);
    assert.equal(res.status, CustomCommandStatus.Success);
  });
});
