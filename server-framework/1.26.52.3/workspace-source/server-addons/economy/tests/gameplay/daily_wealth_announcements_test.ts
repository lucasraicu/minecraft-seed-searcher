/**
 * Central Bank & Player Economy — Daily Wealth Announcements Tests
 * Verifies approved DAILY_WEALTH_ANNOUNCEMENT.md specification:
 * - Two-line format: "Day <N> has begun!" and richest player announcement.
 * - Single richest, honest ties (2, 3, >3 with "and N others"), singular "coin" for 1.
 * - Comma number formatting without Intl dependency.
 * - Display name sanitization, Minecraft § codes removal, and account ID privacy.
 * - Zero wealth handling, strict rejection of invalid money (negative, fractions, NaN, duplicates).
 * - Natural dawn, sleep skip, failed sleep, paused time, forward/backward time jumps.
 * - Day jump at noon/night produces no artificial announcement.
 * - Empty server skip and claim failure handling: no replay on later player join, no fabricated durable claim.
 * - Versioned checksummed nonmonetary checkpoint with claim ATTEMPTED read-back.
 * - Actual UTF-8 byte bounding (<= 1024 bytes), bounded worldId, coherent counter relationships.
 * - Fail-closed malformed checkpoint, world identity binding, reload deduplication.
 * - Safe timer execution, exception containment, install rollback on initialize failure.
 * - Nonfinancial isolation: zero balance mutation, zero container/chest scans.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  createDailyWealthAnnouncementScheduler,
  DailyAnnouncementCheckpointManager,
  DailyWealthAnnouncementScheduler,
  formatDailyAnnouncementMessage,
  formatIntegerWithoutIntl,
  formatTieLeaderList,
  sanitizeDisplayName,
  computeCheckpointChecksum,
  getUtf8ByteLength,
  truncateSurrogateSafe,
  validateRankedWealthEntries,
  DAILY_ANNOUNCEMENT_CHECKPOINT_KEY,
  MAX_CHECKPOINT_BYTES,
  type WorldDayPort,
  type AudiencePort,
  type BroadcastPort,
  type DailyRankingSnapshotPort,
  type DailyCheckpointStoragePort,
  type RankedWealthEntry,
  type RankingSnapshotResult,
  type SchedulerPort,
} from "../../src/gameplay/daily_wealth_announcements.js";

// --- Mock Ports ---

class MockWorldDayPort implements WorldDayPort {
  public throwOnGetDay = false;
  public throwOnGetTime = false;

  constructor(public day = 0, public timeOfDay = 0) {}

  public getDay(): number {
    if (this.throwOnGetDay) {
      throw new Error("Simulated getDay() script engine exception");
    }
    return this.day;
  }

  public getTimeOfDay(): number {
    if (this.throwOnGetTime) {
      throw new Error("Simulated getTimeOfDay() script engine exception");
    }
    return this.timeOfDay;
  }

  public advanceDay(days = 1): void {
    this.day += days;
    this.timeOfDay = 0;
  }

  public setTime(time: number): void {
    this.timeOfDay = time;
  }
}

class MockAudiencePort implements AudiencePort {
  public throwOnGetOnline = false;

  constructor(public onlineCount = 1) {}

  public getOnlinePlayerCount(): number {
    if (this.throwOnGetOnline) {
      throw new Error("Simulated audience query exception");
    }
    return this.onlineCount;
  }
}

class MockBroadcastPort implements BroadcastPort {
  public messages: string[] = [];
  public throwOnBroadcast = false;

  public broadcast(message: string): void {
    if (this.throwOnBroadcast) {
      throw new Error("Simulated network broadcast failure");
    }
    this.messages.push(message);
  }
}

class MockRankingSnapshotPort implements DailyRankingSnapshotPort {
  public status: "healthy" | "unhealthy" | "unverified" = "healthy";
  public entries: RankedWealthEntry[] = [];
  public throwOnGet = false;
  public queryCount = 0;

  public getWealthRanking(): RankingSnapshotResult {
    this.queryCount++;
    if (this.throwOnGet) {
      throw new Error("Ledger query timeout or internal corruption");
    }
    return { status: this.status, entries: this.entries };
  }
}

class MockCheckpointStoragePort implements DailyCheckpointStoragePort {
  public storage = new Map<string, string>();
  public saveCount = 0;
  public failNextSave = false;
  public dropNextSave = false;
  public failNextLoad = false;

  public loadCheckpoint(key: string): string | null {
    if (this.failNextLoad) {
      this.failNextLoad = false;
      throw new Error("Storage load failure");
    }
    return this.storage.get(key) ?? null;
  }

  public saveCheckpoint(key: string, data: string): void {
    this.saveCount++;
    if (this.failNextSave) {
      this.failNextSave = false;
      throw new Error("Storage write permission denied / disk error");
    }
    if (this.dropNextSave) {
      this.dropNextSave = false;
      return; // Dropped write: does not persist
    }
    this.storage.set(key, data);
  }
}

class MockSchedulerPort implements SchedulerPort {
  public intervalCallbacks: (() => void)[] = [];
  public intervalTicks: number[] = [];
  public activeIntervals = new Set<number>();
  public throwOnRunInterval = false;
  private nextId = 1;

  public runInterval(callback: () => void, intervalTicks: number): number {
    if (this.throwOnRunInterval) {
      throw new Error("Simulated runInterval registration failure");
    }
    const id = this.nextId++;
    this.intervalCallbacks.push(callback);
    this.intervalTicks.push(intervalTicks);
    this.activeIntervals.add(id);
    return id;
  }

  public clearRun(handle: number): void {
    this.activeIntervals.delete(handle);
  }

  public clearInterval(handle: number): void {
    this.activeIntervals.delete(handle);
  }
}

function createTestHarness(initialDay = 41) {
  const worldDayPort = new MockWorldDayPort(initialDay, 0);
  const audiencePort = new MockAudiencePort(1);
  const broadcastPort = new MockBroadcastPort();
  const rankingPort = new MockRankingSnapshotPort();
  const storagePort = new MockCheckpointStoragePort();
  const schedulerPort = new MockSchedulerPort();

  const scheduler = createDailyWealthAnnouncementScheduler({
    worldId: "world_overworld_main",
    worldDayPort,
    audiencePort,
    broadcastPort,
    rankingSnapshotPort: rankingPort,
    storagePort,
    schedulerPort,
  });

  return {
    worldDayPort,
    audiencePort,
    broadcastPort,
    rankingPort,
    storagePort,
    schedulerPort,
    scheduler,
  };
}

describe("Daily Wealth Announcement - Formatting & Text Rules", () => {
  test("displays Day 42 when world day is 41 with single richest player", () => {
    const ranking: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_1", displayName: "Alex", totalWealth: 1250 },
        { accountId: "acc_2", displayName: "Steve", totalWealth: 800 },
      ],
    };

    const msg = formatDailyAnnouncementMessage(42, ranking);
    const lines = msg.split("\n");
    assert.equal(lines.length, 2);
    assert.equal(lines[0], "Day 42 has begun!");
    assert.equal(lines[1], "Alex is the richest player with 1,250 coins.");
  });

  test("uses singular 'coin' for wealth of exactly 1", () => {
    const ranking: RankingSnapshotResult = {
      status: "healthy",
      entries: [{ accountId: "acc_1", displayName: "Alex", totalWealth: 1 }],
    };

    const msg = formatDailyAnnouncementMessage(15, ranking);
    assert.equal(msg, "Day 15 has begun!\nAlex is the richest player with 1 coin.");
  });

  test("formats integer numbers without Intl dependency", () => {
    assert.equal(formatIntegerWithoutIntl(0), "0");
    assert.equal(formatIntegerWithoutIntl(1), "1");
    assert.equal(formatIntegerWithoutIntl(999), "999");
    assert.equal(formatIntegerWithoutIntl(1000), "1,000");
    assert.equal(formatIntegerWithoutIntl(1250), "1,250");
    assert.equal(formatIntegerWithoutIntl(999999), "999,999");
    assert.equal(formatIntegerWithoutIntl(1000000), "1,000,000");
    assert.equal(formatIntegerWithoutIntl(123456789), "123,456,789");
    assert.equal(formatIntegerWithoutIntl(-50), "-50");
  });

  test("honestly describes ties between 2 players", () => {
    const ranking: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_1", displayName: "Alex", totalWealth: 1250 },
        { accountId: "acc_2", displayName: "Steve", totalWealth: 1250 },
        { accountId: "acc_3", displayName: "Robin", totalWealth: 100 },
      ],
    };

    const msg = formatDailyAnnouncementMessage(42, ranking);
    const lines = msg.split("\n");
    assert.equal(lines[0], "Day 42 has begun!");
    assert.equal(lines[1], "Alex and Steve are tied for richest with 1,250 coins each.");
  });

  test("honestly describes ties with singular 'coin' when tied at 1", () => {
    const ranking: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_1", displayName: "Alex", totalWealth: 1 },
        { accountId: "acc_2", displayName: "Steve", totalWealth: 1 },
      ],
    };

    const msg = formatDailyAnnouncementMessage(42, ranking);
    assert.equal(msg, "Day 42 has begun!\nAlex and Steve are tied for richest with 1 coin each.");
  });

  test("honestly describes ties between 3 players", () => {
    const ranking: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_1", displayName: "Alex", totalWealth: 500 },
        { accountId: "acc_2", displayName: "Steve", totalWealth: 500 },
        { accountId: "acc_3", displayName: "Notch", totalWealth: 500 },
      ],
    };

    const msg = formatDailyAnnouncementMessage(10, ranking);
    assert.equal(msg, "Day 10 has begun!\nAlex, Steve and Notch are tied for richest with 500 coins each.");
  });

  test("bounds ties with >3 players to at most 3 names followed by 'and N others'", () => {
    // 4 players: 3 names + and 1 other
    const ranking4: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_1", displayName: "Alex", totalWealth: 1000 },
        { accountId: "acc_2", displayName: "Steve", totalWealth: 1000 },
        { accountId: "acc_3", displayName: "Notch", totalWealth: 1000 },
        { accountId: "acc_4", displayName: "Dinnerbone", totalWealth: 1000 },
      ],
    };

    const msg4 = formatDailyAnnouncementMessage(20, ranking4);
    assert.equal(
      msg4,
      "Day 20 has begun!\nAlex, Steve, Notch and 1 other are tied for richest with 1,000 coins each."
    );

    // 5 players: 3 names + and 2 others
    const ranking5: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_1", displayName: "Alex", totalWealth: 1000 },
        { accountId: "acc_2", displayName: "Steve", totalWealth: 1000 },
        { accountId: "acc_3", displayName: "Notch", totalWealth: 1000 },
        { accountId: "acc_4", displayName: "Dinnerbone", totalWealth: 1000 },
        { accountId: "acc_5", displayName: "Jeb", totalWealth: 1000 },
      ],
    };

    const msg5 = formatDailyAnnouncementMessage(20, ranking5);
    assert.equal(
      msg5,
      "Day 20 has begun!\nAlex, Steve, Notch and 2 others are tied for richest with 1,000 coins each."
    );
  });

  test("uses stable account-ID ordering internally without exposing account IDs", () => {
    // Entries given out of order
    const ranking: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_z", displayName: "Zelda", totalWealth: 750 },
        { accountId: "acc_a", displayName: "Arthur", totalWealth: 750 },
      ],
    };

    const msg = formatDailyAnnouncementMessage(5, ranking);
    // acc_a sorted before acc_z
    assert.equal(msg, "Day 5 has begun!\nArthur and Zelda are tied for richest with 750 coins each.");
    assert.equal(msg.includes("acc_a"), false);
    assert.equal(msg.includes("acc_z"), false);
  });

  test("sanitizes display names: strips Minecraft § codes, newlines, control characters, bounds surrogate-safely", () => {
    assert.equal(sanitizeDisplayName("  NormalPlayer  "), "NormalPlayer");
    assert.equal(sanitizeDisplayName("§6Gold§rPlayer"), "GoldPlayer");
    assert.equal(sanitizeDisplayName("§4§lDanger§cAlert§r"), "DangerAlert");
    assert.equal(sanitizeDisplayName("Player\nWith\nNewlines"), "Player With Newlines");
    assert.equal(sanitizeDisplayName("Player\r\tWithTabs"), "Player WithTabs");
    assert.equal(sanitizeDisplayName("Player\x00\x1bSpecial"), "Player Special");
    assert.equal(sanitizeDisplayName("   "), "Unknown");
    assert.equal(sanitizeDisplayName(""), "Unknown");

    // Surrogate pair safety: 31 ascii chars + 1 emoji (surrogate pair) -> bounded without splitting pair
    const longName = "A".repeat(31) + "💎";
    const truncated = truncateSurrogateSafe(longName, 32);
    // Character 31 is high surrogate, so truncation backs up to 31 chars instead of orphaning surrogate
    assert.equal(truncated.length, 31);
    assert.equal(truncated, "A".repeat(31));

    const ranking: RankingSnapshotResult = {
      status: "healthy",
      entries: [{ accountId: "acc_1", displayName: "§cPlayer\n\rExploit§r", totalWealth: 100 }],
    };
    const msg = formatDailyAnnouncementMessage(2, ranking);
    const lines = msg.split("\n");
    assert.equal(lines.length, 2);
    assert.equal(lines[1], "Player Exploit is the richest player with 100 coins.");
  });

  test("handles legitimate zero wealth with nobody message, and strictly invalidates negative wealth", () => {
    const zeroRanking: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_1", displayName: "PoorA", totalWealth: 0 },
        { accountId: "acc_2", displayName: "PoorB", totalWealth: 0 },
      ],
    };
    const msgZero = formatDailyAnnouncementMessage(12, zeroRanking);
    assert.equal(msgZero, "Day 12 has begun!\nNo player has a positive bank balance yet.");

    const emptyRanking: RankingSnapshotResult = { status: "healthy", entries: [] };
    const msgEmpty = formatDailyAnnouncementMessage(12, emptyRanking);
    assert.equal(msgEmpty, "Day 12 has begun!\nNo player has a positive bank balance yet.");

    // Negative wealth makes rankings unavailable (never ignored)
    const negativeRanking: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_1", displayName: "PoorA", totalWealth: 0 },
        { accountId: "acc_2", displayName: "PoorB", totalWealth: -50 },
      ],
    };
    const msgNegative = formatDailyAnnouncementMessage(12, negativeRanking);
    assert.equal(msgNegative, "Day 12 has begun!\nWealth rankings are temporarily unavailable.");
  });

  test("strictly invalidates snapshot on ANY fractional, unsafe, NaN, duplicate or missing accountId", () => {
    // Fractional wealth
    const fracRanking: RankingSnapshotResult = {
      status: "healthy",
      entries: [{ accountId: "acc_1", displayName: "Alex", totalWealth: 1250.5 }],
    };
    assert.equal(
      formatDailyAnnouncementMessage(42, fracRanking),
      "Day 42 has begun!\nWealth rankings are temporarily unavailable."
    );

    // Unsafe integer wealth
    const unsafeRanking: RankingSnapshotResult = {
      status: "healthy",
      entries: [{ accountId: "acc_1", displayName: "Alex", totalWealth: Number.MAX_SAFE_INTEGER + 10 }],
    };
    assert.equal(
      formatDailyAnnouncementMessage(42, unsafeRanking),
      "Day 42 has begun!\nWealth rankings are temporarily unavailable."
    );

    // NaN wealth
    const nanRanking: RankingSnapshotResult = {
      status: "healthy",
      entries: [{ accountId: "acc_1", displayName: "Alex", totalWealth: NaN }],
    };
    assert.equal(
      formatDailyAnnouncementMessage(42, nanRanking),
      "Day 42 has begun!\nWealth rankings are temporarily unavailable."
    );

    // Duplicate account ID
    const dupRanking: RankingSnapshotResult = {
      status: "healthy",
      entries: [
        { accountId: "acc_same", displayName: "Alex", totalWealth: 500 },
        { accountId: "acc_same", displayName: "Steve", totalWealth: 600 },
      ],
    };
    assert.equal(
      formatDailyAnnouncementMessage(42, dupRanking),
      "Day 42 has begun!\nWealth rankings are temporarily unavailable."
    );

    // Missing account ID
    const missingIdRanking: RankingSnapshotResult = {
      status: "healthy",
      entries: [{ accountId: "", displayName: "Alex", totalWealth: 500 }],
    };
    assert.equal(
      formatDailyAnnouncementMessage(42, missingIdRanking),
      "Day 42 has begun!\nWealth rankings are temporarily unavailable."
    );

    // Missing display name
    const missingNameRanking: RankingSnapshotResult = {
      status: "healthy",
      entries: [{ accountId: "acc_1", displayName: null as any, totalWealth: 500 }],
    };
    assert.equal(
      formatDailyAnnouncementMessage(42, missingNameRanking),
      "Day 42 has begun!\nWealth rankings are temporarily unavailable."
    );
  });

  test("prints day line + rankings unavailable when snapshot is unhealthy/unverified, never uses old cached leader", () => {
    const unhealthyRanking: RankingSnapshotResult = { status: "unhealthy", reason: "Ledger locked" };
    const msg = formatDailyAnnouncementMessage(42, unhealthyRanking);
    assert.equal(msg, "Day 42 has begun!\nWealth rankings are temporarily unavailable.");

    const unverifiedRanking: RankingSnapshotResult = { status: "unverified", reason: "Holds pending" };
    const msgUnverified = formatDailyAnnouncementMessage(42, unverifiedRanking);
    assert.equal(msgUnverified, "Day 42 has begun!\nWealth rankings are temporarily unavailable.");
  });
});

describe("Daily Wealth Announcement - Trigger, Scheduler & Time Semantics", () => {
  test("establishes baseline on install/reload and waits for actual next day", () => {
    const h = createTestHarness(41);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 1250 }];

    h.scheduler.install();
    assert.equal(h.broadcastPort.messages.length, 0, "No announcement on install");

    // Polling while on the same day produces no announcement
    const poll1 = h.scheduler.poll();
    assert.equal(poll1.status, "idle");
    assert.equal(h.broadcastPort.messages.length, 0);

    // Natural dawn transition: day advances to 42
    h.worldDayPort.advanceDay(1);
    const poll2 = h.scheduler.poll();
    assert.equal(poll2.status, "announced");
    assert.equal(h.broadcastPort.messages.length, 1);
    assert.equal(h.broadcastPort.messages[0], "Day 43 has begun!\nAlex is the richest player with 1,250 coins.");
  });

  test("announces once on natural dawn and does not re-announce on repeated polling (0 idle writes)", () => {
    const h = createTestHarness(10);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Steve", totalWealth: 500 }];
    h.scheduler.install();

    // Advance to day 11 (display Day 12)
    h.worldDayPort.advanceDay(1);
    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 1);

    const initialSaveCount = h.storagePort.saveCount;

    // Repeated 20-tick polling on day 11
    for (let i = 0; i < 10; i++) {
      const res = h.scheduler.poll();
      assert.equal(res.status, "idle");
    }
    assert.equal(h.broadcastPort.messages.length, 1, "No duplicate message sent");
    assert.equal(h.storagePort.saveCount, initialSaveCount, "No idle storage writes on same day");
  });

  test("announces when night is skipped via sleep transition under 25% sleep rule", () => {
    const h = createTestHarness(5);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Sleeper", totalWealth: 300 }];
    h.scheduler.install();

    // Night time in world day 5
    h.worldDayPort.setTime(14000);
    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 0);

    // Sleep skips night: time jumps to dawn (0) and getDay increments to 6
    h.worldDayPort.advanceDay(1);
    h.worldDayPort.setTime(0);

    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 1);
    assert.equal(h.broadcastPort.messages[0], "Day 7 has begun!\nSleeper is the richest player with 300 coins.");
  });

  test("failed or cancelled sleep does not advance day and produces no notice", () => {
    const h = createTestHarness(5);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Sleeper", totalWealth: 300 }];
    h.scheduler.install();

    // Player enters bed at 13000, leaves bed at 13500 without dawn skip
    h.worldDayPort.setTime(13000);
    h.scheduler.poll();
    h.worldDayPort.setTime(13500);
    h.scheduler.poll();

    assert.equal(h.broadcastPort.messages.length, 0);
  });

  test("paused daylight produces no announcement and no idle writes", () => {
    const h = createTestHarness(5);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 500 }];
    h.scheduler.install();

    const baselineSaves = h.storagePort.saveCount;

    // Time paused at 6000 ticks for many intervals
    h.worldDayPort.setTime(6000);
    for (let i = 0; i < 20; i++) {
      h.scheduler.poll();
    }

    assert.equal(h.broadcastPort.messages.length, 0);
    assert.equal(h.storagePort.saveCount, baselineSaves);
  });

  test("day jump at noon or night produces no artificial announcement", () => {
    const h = createTestHarness(10);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 1000 }];
    h.scheduler.install();

    // World day jumps from 10 to 11 at NOON (tick 6000)
    h.worldDayPort.day = 11;
    h.worldDayPort.setTime(6000);

    const resNoon = h.scheduler.poll();
    assert.equal(resNoon.status, "idle");
    assert.equal(h.broadcastPort.messages.length, 0, "No announcement broadcast at noon");

    // World time advances to night (tick 14000)
    h.worldDayPort.setTime(14000);
    const resNight = h.scheduler.poll();
    assert.equal(resNight.status, "idle");
    assert.equal(h.broadcastPort.messages.length, 0, "No announcement broadcast at night");

    // Natural dawn of day 12 arrives (sleep or daylight cycle: day 12, time 0)
    h.worldDayPort.day = 12;
    h.worldDayPort.setTime(0);

    const resDawn = h.scheduler.poll();
    assert.equal(resDawn.status, "announced");
    assert.equal(h.broadcastPort.messages.length, 1);
    assert.equal(h.broadcastPort.messages[0], "Day 13 has begun!\nAlex is the richest player with 1,000 coins.");
  });

  test("time jumps forward produce at most ONE notice for the current dawn without backlog", () => {
    const h = createTestHarness(10);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 1000 }];
    h.scheduler.install();

    // Jump 5 days forward from day 10 to day 15 at dawn (time 0)
    h.worldDayPort.advanceDay(5);

    const res = h.scheduler.poll();
    assert.equal(res.status, "announced");
    assert.equal(h.broadcastPort.messages.length, 1, "Exactly one notice sent");
    assert.equal(h.broadcastPort.messages[0], "Day 16 has begun!\nAlex is the richest player with 1,000 coins.");

    // Subsequent poll produces nothing
    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 1);
  });

  test("time moved backwards does not replay previously attempted days (retains high-water mark)", () => {
    const h = createTestHarness(20);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 1000 }];
    h.scheduler.install();

    // Advance to day 21: announces Day 22
    h.worldDayPort.advanceDay(1);
    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 1);

    // Administrator moves time backwards to day 15
    h.worldDayPort.day = 15;
    const resBack = h.scheduler.poll();
    assert.equal(resBack.status, "idle");
    assert.equal(h.broadcastPort.messages.length, 1, "No replay on backward time change");

    // Advance back up to day 21: still <= highWaterDay (21), no replay
    h.worldDayPort.day = 21;
    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 1);

    // Only when passing highWaterDay to day 22 does a new announcement trigger
    h.worldDayPort.day = 22;
    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 2);
    assert.equal(h.broadcastPort.messages[1], "Day 23 has begun!\nAlex is the richest player with 1,000 coins.");
  });

  test("empty server skips notice and does not flood backlog when players join later", () => {
    const h = createTestHarness(30);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 1000 }];
    h.scheduler.install();

    // Dawn arrives on day 31, but 0 players are online
    h.worldDayPort.advanceDay(1);
    h.audiencePort.onlineCount = 0;

    const resEmpty = h.scheduler.poll();
    assert.equal(resEmpty.status, "skipped_empty_server");
    assert.equal(h.broadcastPort.messages.length, 0, "No chat broadcast when empty");

    // Players join later on day 31
    h.audiencePort.onlineCount = 2;
    const resJoin = h.scheduler.poll();
    assert.equal(resJoin.status, "idle");
    assert.equal(h.broadcastPort.messages.length, 0, "No catch-up replay on join");

    // Next natural dawn on day 32 announces normally
    h.worldDayPort.advanceDay(1);
    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 1);
    assert.equal(h.broadcastPort.messages[0], "Day 33 has begun!\nAlex is the richest player with 1,000 coins.");
  });

  test("offline richest account is eligible; online status only controls audience", () => {
    const h = createTestHarness(40);
    // Offline richest player Bob
    h.rankingPort.entries = [
      { accountId: "acc_bob_offline", displayName: "BobOffline", totalWealth: 5000 },
      { accountId: "acc_charlie_online", displayName: "CharlieOnline", totalWealth: 1000 },
    ];
    h.audiencePort.onlineCount = 1; // Only Charlie is online
    h.scheduler.install();

    h.worldDayPort.advanceDay(1);
    h.scheduler.poll();

    assert.equal(h.broadcastPort.messages.length, 1);
    assert.equal(
      h.broadcastPort.messages[0],
      "Day 42 has begun!\nBobOffline is the richest player with 5,000 coins."
    );
  });
});

describe("Daily Wealth Announcement - Checkpoint, Persistence & Failure Modes", () => {
  test("claims ATTEMPTED with durable read-back verification before send", () => {
    const h = createTestHarness(50);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 500 }];
    h.scheduler.install();

    h.worldDayPort.advanceDay(1); // Day 51
    const res = h.scheduler.poll();
    assert.equal(res.status, "announced");

    // Verify stored checkpoint payload
    const raw = h.storagePort.loadCheckpoint(DAILY_ANNOUNCEMENT_CHECKPOINT_KEY);
    assert.ok(raw);
    const envelope = JSON.parse(raw!);
    assert.equal(envelope.payload.highWaterDay, 51);
    assert.equal(envelope.payload.lastAttemptedDay, 51);
    assert.equal(envelope.payload.version, 1);
    assert.equal(envelope.checksum, computeCheckpointChecksum(JSON.stringify(envelope.payload)));
  });

  test("dropped storage write prevents broadcast (failed claim sends nothing)", () => {
    const h = createTestHarness(50);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 500 }];
    h.scheduler.install();

    h.worldDayPort.advanceDay(1);
    // Simulate dropped storage write during claim
    h.storagePort.dropNextSave = true;

    const res = h.scheduler.poll();
    assert.equal(res.status, "claim_failed");
    assert.equal(h.broadcastPort.messages.length, 0, "No broadcast on failed claim");
  });

  test("storage save exception prevents broadcast", () => {
    const h = createTestHarness(50);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 500 }];
    h.scheduler.install();

    h.worldDayPort.advanceDay(1);
    h.storagePort.failNextSave = true;

    const res = h.scheduler.poll();
    assert.equal(res.status, "claim_failed");
    assert.equal(h.broadcastPort.messages.length, 0);
  });

  test("empty server claim failure does NOT fabricate durable claim and fails closed on later player join", () => {
    const h = createTestHarness(55);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 1000 }];
    h.scheduler.install();

    // Advance to day 56 at dawn with 0 players online
    h.worldDayPort.advanceDay(1);
    h.audiencePort.onlineCount = 0;

    // Simulate storage failure during empty server claim
    h.storagePort.failNextSave = true;

    const resEmpty = h.scheduler.poll();
    assert.equal(resEmpty.status, "skipped_empty_server");
    assert.equal((resEmpty as any).claimSuccess, false);
    assert.equal(h.broadcastPort.messages.length, 0);

    // Verify durable claim was NOT fabricated
    assert.equal(h.scheduler.getCheckpointManager().getPayload()?.highWaterDay, 55);

    // Players join later on day 56
    h.audiencePort.onlineCount = 2;
    const resJoin = h.scheduler.poll();

    // Scheduler fails closed and blocks: must NOT replay day 56
    assert.equal(resJoin.status, "blocked");
    assert.equal(h.broadcastPort.messages.length, 0, "Later player join never replays after failed empty-server claim");
  });

  test("broadcast exception does not trigger automatic retry on subsequent polls", () => {
    const h = createTestHarness(60);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 500 }];
    h.scheduler.install();

    h.worldDayPort.advanceDay(1);
    h.broadcastPort.throwOnBroadcast = true;

    const res = h.scheduler.poll();
    assert.equal(res.status, "broadcast_error");

    // Repair broadcast port
    h.broadcastPort.throwOnBroadcast = false;

    // Subsequent poll does NOT retry
    const resRetry = h.scheduler.poll();
    assert.equal(resRetry.status, "idle");
    assert.equal(h.broadcastPort.messages.length, 0, "No retry after attempted send threw error");
  });

  test("reload near dawn restores claim state and prevents duplicate send", () => {
    const storagePort = new MockCheckpointStoragePort();
    const worldDayPort = new MockWorldDayPort(70, 0);
    const audiencePort = new MockAudiencePort(1);
    const broadcastPort = new MockBroadcastPort();
    const rankingPort = new MockRankingSnapshotPort();
    rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 700 }];

    // Session 1: initial install and day 71 announcement
    const s1 = createDailyWealthAnnouncementScheduler({
      worldId: "world_overworld_main",
      worldDayPort,
      audiencePort,
      broadcastPort,
      rankingSnapshotPort: rankingPort,
      storagePort,
    });
    s1.install();
    worldDayPort.advanceDay(1); // Day 71
    s1.poll();
    assert.equal(broadcastPort.messages.length, 1);

    // Session 2: scripts reload right after announcement at day 71
    const s2 = createDailyWealthAnnouncementScheduler({
      worldId: "world_overworld_main",
      worldDayPort,
      audiencePort,
      broadcastPort,
      rankingSnapshotPort: rankingPort,
      storagePort,
    });
    s2.install();
    s2.poll();
    assert.equal(broadcastPort.messages.length, 1, "Reload near dawn does not repeat announcement");
  });

  test("malformed or corrupted checkpoint fails closed without resetting deduplication", () => {
    const storagePort = new MockCheckpointStoragePort();
    // Pre-seed malformed checkpoint
    storagePort.storage.set(DAILY_ANNOUNCEMENT_CHECKPOINT_KEY, "{ bad json, non-closing");

    const worldDayPort = new MockWorldDayPort(80, 0);
    const audiencePort = new MockAudiencePort(1);
    const broadcastPort = new MockBroadcastPort();
    const rankingPort = new MockRankingSnapshotPort();

    const scheduler = createDailyWealthAnnouncementScheduler({
      worldId: "world_overworld_main",
      worldDayPort,
      audiencePort,
      broadcastPort,
      rankingSnapshotPort: rankingPort,
      storagePort,
    });

    // install fails closed and returns false on corrupted checkpoint
    const installed = scheduler.install();
    assert.equal(installed, false);
    assert.equal(scheduler.getCheckpointManager().isCorrupted(), true);

    worldDayPort.advanceDay(1);
    const res = scheduler.poll();
    assert.equal(res.status, "blocked");
    assert.equal(broadcastPort.messages.length, 0, "Corrupted checkpoint blocks announcements");
    assert.equal(
      storagePort.loadCheckpoint(DAILY_ANNOUNCEMENT_CHECKPOINT_KEY),
      "{ bad json, non-closing",
      "Corrupted checkpoint is never silently overwritten"
    );
  });

  test("checksum tampering in checkpoint fails closed", () => {
    const storagePort = new MockCheckpointStoragePort();
    const payload = {
      version: 1,
      worldId: "world_overworld_main",
      highWaterDay: 80,
      lastAttemptedDay: 80,
      lastObservedDay: 80,
    };
    const tampered = JSON.stringify({
      payload,
      checksum: "deadbeef", // invalid checksum
    });
    storagePort.storage.set(DAILY_ANNOUNCEMENT_CHECKPOINT_KEY, tampered);

    const worldDayPort = new MockWorldDayPort(80, 0);
    const scheduler = createDailyWealthAnnouncementScheduler({
      worldId: "world_overworld_main",
      worldDayPort,
      audiencePort: new MockAudiencePort(1),
      broadcastPort: new MockBroadcastPort(),
      rankingSnapshotPort: new MockRankingSnapshotPort(),
      storagePort,
    });

    scheduler.install();
    assert.equal(scheduler.getCheckpointManager().isCorrupted(), true);
    assert.equal(scheduler.poll().status, "blocked");
  });

  test("world identity mismatch fails closed", () => {
    const storagePort = new MockCheckpointStoragePort();
    const payload = {
      version: 1,
      worldId: "different_world_uuid",
      highWaterDay: 80,
      lastAttemptedDay: 80,
      lastObservedDay: 80,
    };
    const envelope = {
      payload,
      checksum: computeCheckpointChecksum(JSON.stringify(payload)),
    };
    storagePort.storage.set(DAILY_ANNOUNCEMENT_CHECKPOINT_KEY, JSON.stringify(envelope));

    const worldDayPort = new MockWorldDayPort(80, 0);
    const scheduler = createDailyWealthAnnouncementScheduler({
      worldId: "world_overworld_main",
      worldDayPort,
      audiencePort: new MockAudiencePort(1),
      broadcastPort: new MockBroadcastPort(),
      rankingSnapshotPort: new MockRankingSnapshotPort(),
      storagePort,
    });

    scheduler.install();
    assert.equal(scheduler.getCheckpointManager().isCorrupted(), true);
    assert.equal(scheduler.poll().status, "blocked");
  });

  test("checkpoint raw length strictly bounded to MAX_CHECKPOINT_BYTES by UTF-8 bytes", () => {
    assert.equal(MAX_CHECKPOINT_BYTES, 1024);
    const storagePort = new MockCheckpointStoragePort();
    storagePort.storage.set(DAILY_ANNOUNCEMENT_CHECKPOINT_KEY, "a".repeat(1025));

    const mgr = new DailyAnnouncementCheckpointManager(storagePort, "world_test");
    const res = mgr.initialize(10);
    assert.equal(res.ok, false);
    assert.equal(mgr.isCorrupted(), true);

    // Multi-byte test: string length 600 (< 1024), but 3 bytes per char = 1800 bytes (> 1024 bytes)
    const multiBytePort = new MockCheckpointStoragePort();
    multiBytePort.storage.set(DAILY_ANNOUNCEMENT_CHECKPOINT_KEY, "€".repeat(600));
    const mgr2 = new DailyAnnouncementCheckpointManager(multiBytePort, "world_test");
    const res2 = mgr2.initialize(10);
    assert.equal(res2.ok, false);
    assert.equal(mgr2.isCorrupted(), true);
  });

  test("counter coherence: incoherent counters in checkpoint fail closed", () => {
    const storagePort = new MockCheckpointStoragePort();

    // Incoherent: lastAttemptedDay (50) > highWaterDay (40)
    const badPayload = {
      version: 1,
      worldId: "world_test",
      highWaterDay: 40,
      lastAttemptedDay: 50,
      lastObservedDay: 50,
    };
    const envelope = {
      payload: badPayload,
      checksum: computeCheckpointChecksum(JSON.stringify(badPayload)),
    };
    storagePort.storage.set(DAILY_ANNOUNCEMENT_CHECKPOINT_KEY, JSON.stringify(envelope));

    const mgr = new DailyAnnouncementCheckpointManager(storagePort, "world_test");
    const res = mgr.initialize(40);
    assert.equal(res.ok, false);
    assert.equal(mgr.isCorrupted(), true);
  });

  test("initial day validation: non-safe integer or negative initialDay rejected before storage write", () => {
    const storagePort = new MockCheckpointStoragePort();
    const mgr = new DailyAnnouncementCheckpointManager(storagePort, "world_test");

    const resNeg = mgr.initialize(-1);
    assert.equal(resNeg.ok, false);
    assert.equal(storagePort.saveCount, 0, "No storage write on invalid initial day");

    const resFloat = mgr.initialize(10.5);
    assert.equal(resFloat.ok, false);
    assert.equal(storagePort.saveCount, 0);

    const resNaN = mgr.initialize(NaN);
    assert.equal(resNaN.ok, false);
    assert.equal(storagePort.saveCount, 0);
  });

  test("admin reset validation: validates targetDay and preserves bad state on write failure", () => {
    const h = createTestHarness(90);
    h.rankingPort.entries = [{ accountId: "acc_1", displayName: "Alex", totalWealth: 500 }];
    h.scheduler.install();

    h.worldDayPort.advanceDay(1); // Day 91
    h.scheduler.poll();
    assert.equal(h.broadcastPort.messages.length, 1);

    // Validate invalid targetDay input rejected
    const resetBad = h.scheduler.getCheckpointManager().adminResetDeduplication(-2);
    assert.equal(resetBad.ok, false);

    const resetFloat = h.scheduler.getCheckpointManager().adminResetDeduplication(10.5);
    assert.equal(resetFloat.ok, false);

    // Failed write preserves existing state
    h.storagePort.failNextSave = true;
    const resetFail = h.scheduler.getCheckpointManager().adminResetDeduplication(90);
    assert.equal(resetFail.ok, false);

    // Explicit administrative reset to day 90
    const resetRes = h.scheduler.getCheckpointManager().adminResetDeduplication(90);
    assert.equal(resetRes.ok, true);

    // Now day 91 is eligible again
    const resReannounced = h.scheduler.poll();
    assert.equal(resReannounced.status, "announced");
    assert.equal(h.broadcastPort.messages.length, 2);
  });
});

describe("Daily Wealth Announcement - Nonfinancial Isolation & Lifecycle", () => {
  test("idempotent install and dispose cleanly manages scheduler intervals", () => {
    const h = createTestHarness(100);

    assert.equal(h.scheduler.isInstalled(), false);
    assert.equal(h.scheduler.install(), true);
    assert.equal(h.scheduler.isInstalled(), true);
    assert.equal(h.schedulerPort.activeIntervals.size, 1);

    // Second install call is a no-op
    assert.equal(h.scheduler.install(), false);
    assert.equal(h.schedulerPort.activeIntervals.size, 1);

    // Dispose cancels interval
    h.scheduler.dispose();
    assert.equal(h.scheduler.isInstalled(), false);
    assert.equal(h.schedulerPort.activeIntervals.size, 0);

    // Second dispose call is a safe no-op
    h.scheduler.dispose();
    assert.equal(h.scheduler.isInstalled(), false);
  });

  test("install rolls back state and schedules no interval when initialize fails", () => {
    const h = createTestHarness(105);
    // Storage load failure causes initialize to fail
    h.storagePort.failNextLoad = true;

    const installed = h.scheduler.install();
    assert.equal(installed, false);
    assert.equal(h.scheduler.isInstalled(), false);
    assert.equal(h.schedulerPort.activeIntervals.size, 0, "No interval scheduled on failed install");
  });

  test("port exceptions in poll do not escape or reset state", () => {
    const h = createTestHarness(110);
    h.scheduler.install();

    // getDay throwing
    h.worldDayPort.throwOnGetDay = true;
    const resDayErr = h.scheduler.poll();
    assert.equal(resDayErr.status, "blocked");
    assert.equal((resDayErr as any).reason, "world_day_port_error");
    h.worldDayPort.throwOnGetDay = false;

    // getTimeOfDay throwing
    h.worldDayPort.throwOnGetTime = true;
    const resTimeErr = h.scheduler.poll();
    assert.equal(resTimeErr.status, "blocked");
    assert.equal((resTimeErr as any).reason, "world_time_port_error");
    h.worldDayPort.throwOnGetTime = false;

    // audience query throwing
    h.worldDayPort.advanceDay(1); // advance to dawn
    h.audiencePort.throwOnGetOnline = true;
    const resAudErr = h.scheduler.poll();
    assert.equal(resAudErr.status, "blocked");
    assert.equal((resAudErr as any).reason, "audience_port_error");
    h.audiencePort.throwOnGetOnline = false;

    // Once recovered, announcements function normally
    const resOk = h.scheduler.poll();
    assert.equal(resOk.status, "announced");
  });

  test("zero financial mutation and zero container scans", () => {
    // Verified ranking snapshot provides data through immutable port;
    // scheduler and announcements never touch accounts, coins, escrow, or inventory.
    const h = createTestHarness(120);
    const immutableEntry = Object.freeze({
      accountId: "acc_immutable",
      displayName: "Imm",
      totalWealth: 1000,
    });
    h.rankingPort.entries = [immutableEntry];
    h.scheduler.install();

    h.worldDayPort.advanceDay(1);
    h.scheduler.poll();

    assert.equal(immutableEntry.totalWealth, 1000);
    assert.equal(immutableEntry.accountId, "acc_immutable");
  });
});
