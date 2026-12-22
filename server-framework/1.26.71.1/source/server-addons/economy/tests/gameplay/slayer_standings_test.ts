import assert from "node:assert/strict";
import { test } from "node:test";
import { ActionFormData } from "@minecraft/server-ui";
import {
  CROWN_ICON,
  STARTING_GLORY_ELO,
  GLORY_ELO_FLOOR,
  RAMPAGE_STREAK_THRESHOLD,
  ASCENSION_STREAK_THRESHOLD,
  CIVIC_BOUNTY_REWARD,
  ASCENSION_TREASURY_REWARD,
  MEGA_JACKPOT_REWARD,
  sanitizePlayerDisplayName,
  formatRampageAnnouncement,
  formatAscensionAnnouncement,
  formatBountyClaimAnnouncement,
  formatMegaLotteryWinnerAnnouncement,
  broadcastRampage,
  broadcastAscension,
  broadcastBountyClaim,
  broadcastMegaLotteryWinner,
  triggerHarmlessAudioParticle,
  triggerRampageFeedback,
  triggerAscensionFeedback,
  triggerBountyClaimFeedback,
  triggerMegaLotteryWinnerFeedback,
  computeSlayerLeaderboard,
  computeGloryEloLeaderboard,
  getSlayerStandingsCached,
  getGloryEloStandingsCached,
  resetStandingsCacheForTesting,
  openSlayerLeaderboardMenu,
  openGloryEloLeaderboardMenu,
  type PlayerSlayerRecord,
  type PlayerGloryEloRecord,
} from "../../src/gameplay/slayer_standings.js";
import { SessionManager } from "../../src/gameplay/validation.js";
import { MockPlayer } from "./mock_minecraft.js";

// ============================================================================
// Display Name Sanitization Tests
// ============================================================================

test("sanitizePlayerDisplayName strips color codes, control chars, and command injection", () => {
  // Color codes
  assert.equal(sanitizePlayerDisplayName("§aSteve§r"), "Steve");
  assert.equal(sanitizePlayerDisplayName("§c§lWarrior§r"), "Warrior");

  // Command injection attempts
  assert.equal(sanitizePlayerDisplayName("/tellraw @a malicious"), "tellraw a malicious");
  assert.equal(sanitizePlayerDisplayName("Steve; give @a diamond"), "Steve give a diamond");
  assert.equal(sanitizePlayerDisplayName('Player" OR "1"="1'), "Player OR 1=1");
  assert.equal(sanitizePlayerDisplayName("User$VAR`exec`"), "UserVARexec");
  assert.equal(sanitizePlayerDisplayName("<script>alert(1)</script>"), "scriptalert(1)script");

  // Control characters and whitespace collapsing
  assert.equal(sanitizePlayerDisplayName("   Alex   \n\r\t   Pro   "), "Alex Pro");

  // Fallbacks
  assert.equal(sanitizePlayerDisplayName(""), "Unknown");
  assert.equal(sanitizePlayerDisplayName("     "), "Unknown");
  assert.equal(sanitizePlayerDisplayName("///@@@"), "Unknown");
  assert.equal(sanitizePlayerDisplayName(undefined), "Unknown");
  assert.equal(sanitizePlayerDisplayName(null), "Unknown");

  // Length bounding (surrogate safe)
  const longName = "A".repeat(50);
  const truncated = sanitizePlayerDisplayName(longName, 24);
  assert.equal(truncated.length, 24);
  assert.equal(truncated, "A".repeat(24));
});

// ============================================================================
// Public Announcement Formatting Tests
// ============================================================================

test("public announcement formatters produce exact required templates", () => {
  // 5-Kill Rampage
  const rampageMsg = formatRampageAnnouncement("§cNightStalker§r");
  assert.equal(
    rampageMsg,
    "§c[RAMPAGE] NightStalker is on a 5-Kill Rampage! A 50-Coin Civic Bounty has been issued!"
  );

  // 10-Kill Ascension
  const ascensionMsg = formatAscensionAnnouncement("§6GladiatorKing§r");
  assert.equal(
    ascensionMsg,
    "§6[ASCENSION] GladiatorKing has achieved a 10-Kill Gladiator Ascension! Awarded 200 Coins from Royal Treasury!"
  );

  // Bounty Claim
  const claimMsg = formatBountyClaimAnnouncement("HunterBob", "OutlawJoe", 100);
  assert.equal(
    claimMsg,
    "§a[BOUNTY] HunterBob has claimed the 100 Coin bounty on OutlawJoe!"
  );

  // Mega Lottery Winner
  const megaMsg = formatMegaLotteryWinnerAnnouncement("LuckyPlayer", 200);
  assert.equal(
    megaMsg,
    "§6[MEGA LOTTERY] LuckyPlayer has won the 200 Coin Saturday Mega Jackpot!"
  );
});

test("broadcast helpers send announcements to port or world", () => {
  const broadcasts: string[] = [];
  const mockPort = {
    broadcast: (msg: string) => broadcasts.push(msg),
  };

  const rMsg = broadcastRampage("WarriorA", mockPort);
  assert.equal(broadcasts.length, 1);
  assert.ok(broadcasts[0].includes("WarriorA"));
  assert.ok(broadcasts[0].includes("5-Kill Rampage"));
  assert.equal(rMsg, broadcasts[0]);

  const aMsg = broadcastAscension("ChampionB", mockPort);
  assert.equal(broadcasts.length, 2);
  assert.ok(broadcasts[1].includes("ChampionB"));
  assert.ok(broadcasts[1].includes("Gladiator Ascension"));

  const bMsg = broadcastBountyClaim("HunterC", "TargetD", 75, mockPort);
  assert.equal(broadcasts.length, 3);
  assert.ok(broadcasts[2].includes("HunterC"));
  assert.ok(broadcasts[2].includes("TargetD"));
  assert.ok(broadcasts[2].includes("75 Coin"));

  const mMsg = broadcastMegaLotteryWinner("WinnerE", 200, mockPort);
  assert.equal(broadcasts.length, 4);
  assert.ok(broadcasts[3].includes("WinnerE"));
  assert.ok(broadcasts[3].includes("200 Coin Saturday Mega Jackpot"));
});

// ============================================================================
// Harmless Audio & Particle Triggers Tests
// ============================================================================

test("harmless triggers play audio and particles without damage, fire, or explosions", () => {
  const playedSounds: { sound: string; pitch: number; volume: number }[] = [];
  const spawnedParticles: { effect: string; loc: any }[] = [];

  const player: any = {
    id: "p1",
    name: "Steve",
    isValid: true,
    location: { x: 10, y: 64, z: 20 },
    dimension: {
      id: "minecraft:overworld",
      spawnParticle: (effect: string, loc: any) => {
        spawnedParticles.push({ effect, loc });
      },
    },
    playSound: (sound: string, opts: any) => {
      playedSounds.push({ sound, pitch: opts.pitch, volume: opts.volume });
    },
    // Verify no damage method is called
    applyDamage: () => {
      assert.fail("Harmless trigger must NEVER apply damage!");
    },
  };

  // Rampage feedback
  const rRes = triggerRampageFeedback(player);
  assert.equal(rRes, true);
  assert.ok(playedSounds.some((s) => s.sound === "raid.horn"));
  assert.ok(spawnedParticles.some((p) => p.effect === "minecraft:villager_happy"));

  // Ascension feedback
  const aRes = triggerAscensionFeedback(player);
  assert.equal(aRes, true);
  assert.ok(playedSounds.some((s) => s.sound === "ui.toast.challenge_complete"));
  assert.ok(spawnedParticles.some((p) => p.effect === "minecraft:totem_particle"));

  // Bounty Claim feedback
  const bRes = triggerBountyClaimFeedback(player);
  assert.equal(bRes, true);
  assert.ok(playedSounds.some((s) => s.sound === "random.orb"));

  // Mega Lottery feedback
  const mRes = triggerMegaLotteryWinnerFeedback(player);
  assert.equal(mRes, true);
  assert.ok(playedSounds.some((s) => s.sound === "random.levelup"));

  // Invalid / offline player handles safely
  const offlinePlayer: any = { isValid: false };
  assert.equal(triggerRampageFeedback(offlinePlayer), false);
  assert.equal(triggerHarmlessAudioParticle(null, {}), false);

  // Throwing dimension or sound API handles safely
  const throwingPlayer: any = {
    isValid: true,
    playSound: () => {
      throw new Error("Sound API unavailable");
    },
    dimension: {
      spawnParticle: () => {
        throw new Error("Particle API unavailable");
      },
    },
  };
  assert.doesNotThrow(() => {
    const res = triggerRampageFeedback(throwingPlayer);
    assert.equal(res, false);
  });
});

// ============================================================================
// Authoritative Slayer Leaderboard Tests
// ============================================================================

test("computeSlayerLeaderboard enforces authoritative wilderness kills, permanent best streak, crown icon, and tie rules", () => {
  const records: PlayerSlayerRecord[] = [
    {
      accountId: "acc_steve",
      displayName: "§aSteve",
      slayerKillsTotal: 15,
      killStreakBest: 10,
      currentStreak: 2,
      totalAscensions: 1,
      isOnline: true,
    },
    {
      accountId: "acc_alex",
      displayName: "Alex",
      slayerKillsTotal: 25,
      killStreakBest: 10,
      currentStreak: 0,
      totalAscensions: 2,
      isOnline: false, // Offline accounts MUST be included!
    },
    {
      accountId: "acc_bob",
      displayName: "Bob",
      slayerKillsTotal: 15,
      killStreakBest: 10,
      currentStreak: 5,
      totalAscensions: 1,
      isOnline: true,
    },
    {
      accountId: "acc_noob",
      displayName: "Noob",
      slayerKillsTotal: 0,
      killStreakBest: 0,
      currentStreak: 0,
      totalAscensions: 0,
      isOnline: true,
    },
    {
      accountId: "acc_pro",
      displayName: "Pro",
      slayerKillsTotal: 15,
      killStreakBest: 8, // Lower best streak than Steve and Bob
      currentStreak: 3,
      totalAscensions: 0,
      isOnline: false,
    },
  ];

  const board = computeSlayerLeaderboard(records);

  assert.equal(board.length, 5);

  // #1 Alex: 25 kills -> Rank 1 with Crown 👑
  assert.equal(board[0].accountId, "acc_alex");
  assert.equal(board[0].rank, 1);
  assert.equal(board[0].isTied, false);
  assert.equal(board[0].rankDisplay, "👑 #1");
  assert.equal(board[0].slayerKillsTotal, 25);
  assert.equal(board[0].killStreakBest, 10);

  // #2 Steve and Bob: Tied at 15 kills & 10 best streak!
  // Steve and Bob share rank 2: "T-#2"
  assert.equal(board[1].rank, 2);
  assert.equal(board[1].isTied, true);
  assert.equal(board[1].rankDisplay, "T-#2");

  assert.equal(board[2].rank, 2);
  assert.equal(board[2].isTied, true);
  assert.equal(board[2].rankDisplay, "T-#2");

  // Deterministic order between Steve and Bob: "acc_bob" < "acc_steve"
  assert.equal(board[1].accountId, "acc_bob");
  assert.equal(board[2].accountId, "acc_steve");

  // #4 Pro: 15 kills, but best streak is 8 (lower than Bob/Steve's 10).
  // In competition ranking (1, 2, 2, 4), Pro gets rank 4!
  assert.equal(board[3].accountId, "acc_pro");
  assert.equal(board[3].rank, 4);
  assert.equal(board[3].isTied, false);
  assert.equal(board[3].rankDisplay, "#4");

  // #5 Noob: 0 kills -> Rank 5
  assert.equal(board[4].accountId, "acc_noob");
  assert.equal(board[4].rank, 5);
  assert.equal(board[4].isTied, false);
  assert.equal(board[4].rankDisplay, "#5");
});

test("computeSlayerLeaderboard places Crown 👑 and T-#1 on tied first place", () => {
  const records: PlayerSlayerRecord[] = [
    {
      accountId: "acc_1",
      displayName: "PlayerOne",
      slayerKillsTotal: 20,
      killStreakBest: 10,
    },
    {
      accountId: "acc_2",
      displayName: "PlayerTwo",
      slayerKillsTotal: 20,
      killStreakBest: 10,
    },
    {
      accountId: "acc_3",
      displayName: "PlayerThree",
      slayerKillsTotal: 10,
      killStreakBest: 5,
    },
  ];

  const board = computeSlayerLeaderboard(records);
  assert.equal(board.length, 3);

  // Both rank 1 players get Crown and T-#1!
  assert.equal(board[0].rank, 1);
  assert.equal(board[0].isTied, true);
  assert.equal(board[0].rankDisplay, "👑 T-#1");

  assert.equal(board[1].rank, 1);
  assert.equal(board[1].isTied, true);
  assert.equal(board[1].rankDisplay, "👑 T-#1");

  // Next player is rank 3 (1224 competition ranking)
  assert.equal(board[2].rank, 3);
  assert.equal(board[2].isTied, false);
  assert.equal(board[2].rankDisplay, "#3");
});

// ============================================================================
// Authoritative Glory Elo Leaderboard Tests
// ============================================================================

test("computeGloryEloLeaderboard ranks by arena Elo with floor 500 and tie formatting", () => {
  const records: PlayerGloryEloRecord[] = [
    {
      accountId: "p_gladiator",
      displayName: "Gladiator",
      gloryElo: 1250,
      matchesPlayed: 10,
      wins: 8,
      losses: 2,
    },
    {
      accountId: "p_veteran",
      displayName: "Veteran",
      gloryElo: 1100,
      matchesPlayed: 20,
      wins: 12,
      losses: 8,
    },
    {
      accountId: "p_tied1",
      displayName: "TiedA",
      gloryElo: 1100,
      matchesPlayed: 15,
      wins: 12,
      losses: 3,
    },
    {
      accountId: "p_low",
      displayName: "SubFloor",
      gloryElo: 300, // Below floor 500 -> Clamped to 500!
      matchesPlayed: 5,
      wins: 0,
      losses: 5,
    },
  ];

  const board = computeGloryEloLeaderboard(records);
  assert.equal(board.length, 4);

  // Top rank: Gladiator with 1250 Elo -> Crown 👑 #1
  assert.equal(board[0].accountId, "p_gladiator");
  assert.equal(board[0].rank, 1);
  assert.equal(board[0].rankDisplay, "👑 #1");
  assert.equal(board[0].gloryElo, 1250);

  // Tied at 1100 Elo: TiedA and Veteran
  assert.equal(board[1].rank, 2);
  assert.equal(board[1].isTied, true);
  assert.equal(board[1].rankDisplay, "T-#2");

  assert.equal(board[2].rank, 2);
  assert.equal(board[2].isTied, true);
  assert.equal(board[2].rankDisplay, "T-#2");

  // SubFloor clamped to floor 500
  assert.equal(board[3].accountId, "p_low");
  assert.equal(board[3].rank, 4);
  assert.equal(board[3].gloryElo, GLORY_ELO_FLOOR);
  assert.equal(board[3].rankDisplay, "#4");
});

// ============================================================================
// Caching Tests
// ============================================================================

test("standings caching returns identical data within TTL and refreshes on request", () => {
  resetStandingsCacheForTesting();

  const records: PlayerSlayerRecord[] = [
    { accountId: "acc_1", slayerKillsTotal: 5, killStreakBest: 5 },
  ];

  const snap1 = getSlayerStandingsCached(records);
  const snap2 = getSlayerStandingsCached(records);
  assert.equal(snap1, snap2); // Same cached reference

  const snap3 = getSlayerStandingsCached(records, true); // Force refresh
  assert.notEqual(snap1, snap3);
  assert.equal(snap3.entries.length, 1);
});

// ============================================================================
// Interactive UI Forms Tests
// ============================================================================

test("openSlayerLeaderboardMenu renders paginated UI with Crown icon and releases session", async () => {
  const player = new MockPlayer("slayer-tester", "Steve", false);
  const originalShow = ActionFormData.prototype.show;

  let formsShown = 0;
  let lastBody = "";

  ActionFormData.prototype.show = async function () {
    formsShown++;
    lastBody = (this as any).bodyText || "";
    // First form: click close (button index 2)
    return { canceled: false, selection: 2 } as any;
  };

  const records: PlayerSlayerRecord[] = [
    {
      accountId: "acc_top",
      displayName: "TopSlayer",
      slayerKillsTotal: 50,
      killStreakBest: 15,
      currentStreak: 4,
      totalAscensions: 2,
    },
    {
      accountId: "acc_second",
      displayName: "SecondSlayer",
      slayerKillsTotal: 20,
      killStreakBest: 8,
      currentStreak: 0,
      totalAscensions: 0,
    },
  ];

  try {
    await openSlayerLeaderboardMenu(player as any, records);
    assert.equal(formsShown, 1);
    assert.ok(lastBody.includes("Grand Slayer Standings"));
    assert.ok(lastBody.includes("Total Kills: §c70"));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = originalShow;
    SessionManager.release(player as any);
  }
});

test("openGloryEloLeaderboardMenu renders paginated UI and releases session", async () => {
  const player = new MockPlayer("elo-tester", "Alex", false);
  const originalShow = ActionFormData.prototype.show;

  let formsShown = 0;
  let lastBody = "";

  ActionFormData.prototype.show = async function () {
    formsShown++;
    lastBody = (this as any).bodyText || "";
    return { canceled: false, selection: 2 } as any;
  };

  const records: PlayerGloryEloRecord[] = [
    {
      accountId: "acc_champ",
      displayName: "ColosseumChamp",
      gloryElo: 1300,
      matchesPlayed: 15,
      wins: 12,
      losses: 3,
    },
    {
      accountId: "acc_challenger",
      displayName: "Challenger",
      gloryElo: 1050,
      matchesPlayed: 8,
      wins: 4,
      losses: 4,
    },
  ];

  try {
    await openGloryEloLeaderboardMenu(player as any, records);
    assert.equal(formsShown, 1);
    assert.ok(lastBody.includes("Colosseum Glory Elo Standings"));
    assert.ok(lastBody.includes("Top Elo: §61300"));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = originalShow;
    SessionManager.release(player as any);
  }
});

test("computeGloryEloLeaderboard excludes zero-match records and computes W/L/D with draws", () => {
  const records: PlayerGloryEloRecord[] = [
    { accountId: "p_zero", displayName: "NeverPlayed", gloryElo: 1000, matchesPlayed: 0, wins: 0, losses: 0, draws: 0 },
    { accountId: "p_implicit_zero", displayName: "AlsoZero", gloryElo: 1200 },
    { accountId: "p_drawn", displayName: "DrawMaster", gloryElo: 1080, wins: 3, losses: 1, draws: 2 },
    { accountId: "p_tied_a", displayName: "TiedA", gloryElo: 1080, matchesPlayed: 6, wins: 3, losses: 1 },
  ];

  const board = computeGloryEloLeaderboard(records);
  assert.equal(board.length, 2);
  assert.equal(board.some((e) => e.accountId === "p_zero" || e.accountId === "p_implicit_zero"), false);
  assert.equal(board[0].rankDisplay, "👑 T-#1");
  assert.equal(board[0].draws, 2);
  assert.equal(board[0].matchesPlayed, 6);
  assert.equal(board[1].rankDisplay, "👑 T-#1");
  assert.equal(board[1].draws, 2);
});

test("openGloryEloLeaderboardMenu emphasizes viewer, shows W/L/D, opens public Glory stats card + Back, and ignores legacy wealth profile callback", async () => {
  const player = new MockPlayer("viewer-id", "Bob", false);
  const originalShow = ActionFormData.prototype.show;

  const screens: { title: string; body: string; buttons: string[] }[] = [];
  let legacyProfileCalls = 0;
  let step = 0;

  ActionFormData.prototype.show = async function () {
    step++;
    const buttons = ((this as any).buttons || []).map((b: any) => b.text);
    screens.push({
      title: (this as any).titleText || "",
      body: (this as any).bodyText || "",
      buttons,
    });
    // Step 1: tap first entry (Alice, not viewer)
    // Step 2: public Glory stats card -> click Back (selection 0)
    // Step 3: standings again -> click Close (last button)
    if (step === 1) return { canceled: false, selection: 0 } as any;
    if (step === 2) return { canceled: false, selection: 0 } as any;
    return { canceled: false, selection: buttons.length - 1 } as any;
  };

  const records: PlayerGloryEloRecord[] = [
    { accountId: "acc_zero", displayName: "IdleAccount", gloryElo: 1000, matchesPlayed: 0, wins: 0, losses: 0, draws: 0 },
    { accountId: "acc_alice", displayName: "Alice", gloryElo: 1240, matchesPlayed: 10, wins: 7, losses: 2, draws: 1 },
    { accountId: "acc_bob", displayName: "Bob", gloryElo: 1050, matchesPlayed: 5, wins: 2, losses: 2, draws: 1 },
  ];

  try {
    await openGloryEloLeaderboardMenu(
      player as any,
      records,
      0,
      async () => {
        legacyProfileCalls++;
      },
      { viewerAccountId: "acc_bob" }
    );

    assert.equal(legacyProfileCalls, 0);
    assert.equal(screens.length, 3);

    // List excludes IdleAccount, preserves rank order (Alice #1, Bob #2), emphasizes Bob, shows W/L/D
    assert.equal(screens[0].buttons.some((b) => b.includes("IdleAccount")), false);
    assert.ok(screens[0].buttons[0].includes("👑 #1 Alice"));
    assert.ok(screens[0].buttons[0].includes("7W-2L-1D"));
    assert.ok(screens[0].buttons[1].includes("► #2 Bob (You)"));
    assert.ok(screens[0].buttons[1].includes("2W-2L-1D"));
    assert.ok(screens[0].body.includes("Your Standing: §f#2 §7· §61050 Elo §7· §a2W-2L-1D"));

    // Stats card shows public Glory stats only and Back button
    assert.equal(screens[1].title, "Glory Standings · Alice");
    assert.ok(screens[1].body.includes("1240 Glory Elo"));
    assert.ok(screens[1].body.includes("7W-2L-1D"));
    assert.ok(screens[1].body.includes("Matches played"));
    assert.ok(screens[1].body.includes("Win rate"));
    assert.ok(screens[1].body.includes("70.0%"));
    assert.ok(screens[1].body.includes("wealth are excluded"));
    assert.deepEqual(screens[1].buttons, ["Back"]);

    // Returned to standings without losing session or resetting state
    assert.equal(screens[2].title, "Glory Elo Standings");
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = originalShow;
    SessionManager.release(player as any);
  }
});

test("openGloryEloLeaderboardMenu handles zero-match-only list honestly and preserves replacement session if superseded", async () => {
  const player = new MockPlayer("elo-empty", "EmptyTester", false);
  const originalShow = ActionFormData.prototype.show;

  let bodyCaptured = "";
  ActionFormData.prototype.show = async function () {
    bodyCaptured = (this as any).bodyText || "";
    SessionManager.release(player as any);
    SessionManager.acquire(player as any, "replacement");
    return { canceled: false, selection: 0 } as any;
  };

  try {
    await openGloryEloLeaderboardMenu(
      player as any,
      [{ accountId: "acc_0", displayName: "Idle", gloryElo: 1000, matchesPlayed: 0 }],
      { viewerAccountId: "acc_0" }
    );
    assert.ok(bodyCaptured.includes("No ranked Colosseum matches have been completed yet"));
    assert.ok(bodyCaptured.includes("Unranked (0 ranked arena matches)"));
    assert.equal(SessionManager.isBusy(player as any), true);
  } finally {
    ActionFormData.prototype.show = originalShow;
    SessionManager.release(player as any);
  }
});
