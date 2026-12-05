import assert from "node:assert/strict";
import { test } from "node:test";
import { ActionFormData, ModalFormData, MessageFormData } from "@minecraft/server-ui";
import {
  COLOSSEUM_RULES_DISCLAIMER,
  TRACKING_COMPASS_COST,
  getColosseumWagerBreakdown,
  formatColosseumEconomicsSummary,
  openColosseumDuelModal,
  openColosseumMainMenu,
  openColosseumEconomicsView,
  calculateBountyFeeBreakdown,
  formatBountyFeeBreakdown,
  validateBountyPost,
  checkBountyCancellationEligibility,
  getTrackingCompassPurchaseDetails,
  openBountyBoardMenu,
  openPostBountyModal,
  openPosterCancellationMenu,
  openPurchaseCompassMenu,
  getMegaLotteryStatusView,
  openMegaLotteryMenu,
  openPurchaseMegaTicketsModal,
  openMegaLotteryRulesView,
} from "../../src/gameplay/combat_ui.js";
import { SessionManager } from "../../src/gameplay/validation.js";
import { MockPlayer } from "./mock_minecraft.js";
import { handleCombatChatCommand, getCombatRuntime } from "../../src/gameplay/combat_integration.js";
import type { BountyContract, BountyContribution } from "../../src/core/bounty_engine.js";
import type { MegaRoundState } from "../../src/core/mega_lottery.js";

// ============================================================================
// Colosseum Wager Economics Tests
// ============================================================================

test("Colosseum 1v1 wager economics match exact requirements", () => {
  // 5c -> Pot 10c, Fee 1c, Winner 9c
  const b5 = getColosseumWagerBreakdown("1v1", 5);
  assert.equal(b5.totalPlayers, 2);
  assert.equal(b5.totalPot, 10);
  assert.equal(b5.fee, 1);
  assert.equal(b5.winnerPayout, 9);
  assert.equal(b5.rulesDisclaimer, COLOSSEUM_RULES_DISCLAIMER);
  assert.equal(formatColosseumEconomicsSummary("1v1", 5), "1v1: 5c -> Pot 10c, Fee 1c, Winner 9c");

  // 10c -> Pot 20c, Fee 2c, Winner 18c
  const b10 = getColosseumWagerBreakdown("1v1", 10);
  assert.equal(b10.totalPot, 20);
  assert.equal(b10.fee, 2);
  assert.equal(b10.winnerPayout, 18);
  assert.equal(formatColosseumEconomicsSummary("1v1", 10), "1v1: 10c -> Pot 20c, Fee 2c, Winner 18c");

  // 25c -> Pot 50c, Fee 5c, Winner 45c
  const b25 = getColosseumWagerBreakdown("1v1", 25);
  assert.equal(b25.totalPot, 50);
  assert.equal(b25.fee, 5);
  assert.equal(b25.winnerPayout, 45);
  assert.equal(formatColosseumEconomicsSummary("1v1", 25), "1v1: 25c -> Pot 50c, Fee 5c, Winner 45c");
});

test("Colosseum 2v2 wager economics match exact requirements", () => {
  // 5c -> Pot 20c, Fee 2c, Team Purse 18c (9c each)
  const b5 = getColosseumWagerBreakdown("2v2", 5);
  assert.equal(b5.totalPlayers, 4);
  assert.equal(b5.totalPot, 20);
  assert.equal(b5.fee, 2);
  assert.equal(b5.teamPurse, 18);
  assert.equal(b5.perPlayerShare, 9);
  assert.equal(b5.soloClutchPurse, 18);
  assert.equal(b5.rulesDisclaimer, COLOSSEUM_RULES_DISCLAIMER);
  assert.equal(
    formatColosseumEconomicsSummary("2v2", 5),
    "2v2: 5c -> Pot 20c, Fee 2c, Team Purse 18c (9c each)"
  );

  // 10c -> Pot 40c, Fee 4c, Team Purse 36c (18c each)
  const b10 = getColosseumWagerBreakdown("2v2", 10);
  assert.equal(b10.totalPot, 40);
  assert.equal(b10.fee, 4);
  assert.equal(b10.teamPurse, 36);
  assert.equal(b10.perPlayerShare, 18);
  assert.equal(b10.soloClutchPurse, 36);
  assert.equal(
    formatColosseumEconomicsSummary("2v2", 10),
    "2v2: 10c -> Pot 40c, Fee 4c, Team Purse 36c (18c each)"
  );

  // 25c -> Pot 100c, Fee 10c, Team Purse 90c (45c each)
  const b25 = getColosseumWagerBreakdown("2v2", 25);
  assert.equal(b25.totalPot, 100);
  assert.equal(b25.fee, 10);
  assert.equal(b25.teamPurse, 90);
  assert.equal(b25.perPlayerShare, 45);
  assert.equal(b25.soloClutchPurse, 90);
  assert.equal(
    formatColosseumEconomicsSummary("2v2", 25),
    "2v2: 25c -> Pot 100c, Fee 10c, Team Purse 90c (45c each)"
  );
});

test("Colosseum mandatory rules disclaimer is present in all breakdowns", () => {
  const disclaimer = "Real deaths. Your remaining items stay in your owner-only gravestone. Arena XP is preserved. Respawn at the entrance, collect your items, and restore your previous home spawn. Eliminated fighters cannot rejoin.";
  assert.equal(COLOSSEUM_RULES_DISCLAIMER, disclaimer);

  const b1 = getColosseumWagerBreakdown("1v1", 10);
  assert.ok(b1.displayText.includes(disclaimer));

  const b2 = getColosseumWagerBreakdown("2v2", 25);
  assert.ok(b2.displayText.includes(disclaimer));
});

test("an unchecked arena rules box leaves the player out of the queue", async () => {
  const player = new MockPlayer("arena-rules", "Marcus", false);
  const original = ModalFormData.prototype.show;
  ModalFormData.prototype.show = async () => ({ canceled: false, formValues: [1, 2, false] }) as any;
  try {
    let queued = false;
    const result = await openColosseumDuelModal(player as any, () => { queued = true; });
    assert.equal(result.canceled, true);
    assert.equal(queued, false);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = original;
  }
});

test("openColosseumDuelModal submits valid mode and stake tier and releases session", async () => {
  const player = new MockPlayer("gladiator-1", "Marcus", false);
  const origModal = ModalFormData.prototype.show;

  let submittedMode: string | undefined;
  let submittedStake: number | undefined;

  ModalFormData.prototype.show = async function () {
    // Select 2v2 (index 1) and 25c (index 2)
    return { canceled: false, formValues: [1, 2, true] } as any;
  };

  try {
    const res = await openColosseumDuelModal(player as any, (mode, stake) => {
      submittedMode = mode;
      submittedStake = stake;
    });

    assert.equal(res.canceled, false);
    assert.equal(res.mode, "2v2");
    assert.equal(res.stakeTier, 25);
    assert.equal(submittedMode, "2v2");
    assert.equal(submittedStake, 25);
    assert.equal(res.breakdown?.teamPurse, 90);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

// ============================================================================
// Bounty Board Calculations & UI Tests
// ============================================================================

test("bounty posting fee breakdown implements transparent 10% non-refundable fee", () => {
  // 10c -> fee 1c, total 11c
  const b10 = calculateBountyFeeBreakdown(10);
  assert.equal(b10.principal, 10);
  assert.equal(b10.fee, 1);
  assert.equal(b10.totalCost, 11);
  assert.equal(b10.displayText, "Post 10c: Costs 11c total [10c reward + 1c fee]");

  // 20c -> fee 2c, total 22c
  const b20 = calculateBountyFeeBreakdown(20);
  assert.equal(b20.principal, 20);
  assert.equal(b20.fee, 2);
  assert.equal(b20.totalCost, 22);
  assert.equal(b20.displayText, "Post 20c: Costs 22c total [20c reward + 2c fee]");

  // 30c -> fee 3c, total 33c
  const b30 = calculateBountyFeeBreakdown(30);
  assert.equal(b30.fee, 3);
  assert.equal(b30.totalCost, 33);

  // 40c -> fee 4c, total 44c
  const b40 = calculateBountyFeeBreakdown(40);
  assert.equal(b40.fee, 4);
  assert.equal(b40.totalCost, 44);

  // 50c -> fee 5c, total 55c
  const b50 = calculateBountyFeeBreakdown(50);
  assert.equal(b50.fee, 5);
  assert.equal(b50.totalCost, 55);
});

test("validateBountyPost rejects self-bounties, invalid amounts, and pool overflowing 50c", () => {
  // Self bounty rejected
  const selfVal = validateBountyPost("acc_steve", "acc_steve", 20);
  assert.equal(selfVal.valid, false);
  assert.ok(selfVal.error?.includes("cannot post a bounty on yourself"));

  // Invalid amount (not 10, 20, 30, 40, 50)
  const amtVal = validateBountyPost("acc_target", "acc_poster", 15 as any);
  assert.equal(amtVal.valid, false);
  assert.ok(amtVal.error?.includes("10, 20, 30, 40, or 50"));

  // Existing contract has 40c in player pool.
  // Adding 20c would make 40 + 20 = 60 > 50 -> REJECTED!
  const mockContract: any = {
    targetAccountId: "acc_target",
    playerPool: 40,
    civicPool: 50,
    totalPool: 90,
    status: "ACTIVE",
  };

  const overflowVal = validateBountyPost("acc_target", "acc_poster", 20, mockContract);
  assert.equal(overflowVal.valid, false);
  assert.ok(overflowVal.error?.includes("exceed maximum 50 coins"));
  assert.ok(overflowVal.error?.includes("maximum additional contribution allowed: 10c"));

  // Adding 10c makes 40 + 10 = 50 <= 50 -> ALLOWED!
  const okVal = validateBountyPost("acc_target", "acc_poster", 10, mockContract);
  assert.equal(okVal.valid, true);
});

test("4-Hour cancellation locks contribution before 4 hours and unlocks after 4 hours", () => {
  const postTime = 1_700_000_000_000;
  const mockContribution: BountyContribution = {
    contributionId: "contrib_123",
    contractId: "contract_456",
    targetAccountId: "acc_outlaw",
    posterAccountId: "acc_hunter",
    amount: 20,
    fee: 2,
    totalCost: 22,
    postedAtUtcMs: postTime,
    cancellationUnlockUtcMs: postTime + 4 * 3600 * 1000,
    expiryUtcMs: postTime + 8 * 3600 * 1000,
    status: "ACTIVE",
    refundAmount: 0,
  };

  // Check at 2 hours elapsed -> LOCKED!
  const check2h = checkBountyCancellationEligibility(mockContribution, postTime + 2 * 3600 * 1000);
  assert.equal(check2h.eligible, false);
  assert.ok(check2h.remainingMs > 0);
  assert.ok(check2h.displayText.includes("Cancellation locked"));
  assert.ok(check2h.displayText.includes("Remaining: 2h 0m"));

  // Check at 3 hours 50 minutes elapsed -> LOCKED (10m remaining)!
  const check3h50m = checkBountyCancellationEligibility(mockContribution, postTime + 3 * 3600 * 1000 + 50 * 60 * 1000);
  assert.equal(check3h50m.eligible, false);
  assert.ok(check3h50m.displayText.includes("10m"));

  // Check at 4 hours exactly -> UNLOCKED!
  const check4h = checkBountyCancellationEligibility(mockContribution, postTime + 4 * 3600 * 1000);
  assert.equal(check4h.eligible, true);
  assert.equal(check4h.remainingMs, 0);
  assert.ok(check4h.displayText.includes("Refunds 20c principal"));
  assert.ok(check4h.displayText.includes("retains 2c non-refundable fee"));

  // Check at 5 hours elapsed -> UNLOCKED!
  const check5h = checkBountyCancellationEligibility(mockContribution, postTime + 5 * 3600 * 1000);
  assert.equal(check5h.eligible, true);
});

test("Tracking Compass purchase details enforce 2-coin cost and date-aware fee routing", () => {
  // Date: Saturday, Oct 24 2026 15:00 UTC (Chicago is UTC-5 -> 10:00 AM Saturday)
  const saturdayUtc = Date.UTC(2026, 9, 24, 15, 0, 0);
  const satDetails = getTrackingCompassPurchaseDetails(saturdayUtc);
  assert.equal(satDetails.cost, 2);
  assert.equal(satDetails.isSaturday, true);
  assert.equal(satDetails.feeDestination, "Royal Treasury");
  assert.ok(satDetails.displayText.includes("Royal Treasury"));

  // Date: Friday, Oct 23 2026 15:00 UTC (Chicago is Friday)
  const fridayUtc = Date.UTC(2026, 9, 23, 15, 0, 0);
  const friDetails = getTrackingCompassPurchaseDetails(fridayUtc);
  assert.equal(friDetails.cost, 2);
  assert.equal(friDetails.isSaturday, false);
  assert.equal(friDetails.feeDestination, "Daily Lottery");
  assert.ok(friDetails.displayText.includes("Daily Lottery"));
});

test("openBountyBoardMenu displays active bounties with streak, civic (50c), player pool, and total jackpot", async () => {
  const player = new MockPlayer("bounty-hunter-1", "Hawkeye", false);
  const origAction = ActionFormData.prototype.show;

  let bodyCaptured = "";
  let buttonsCaptured: string[] = [];

  ActionFormData.prototype.show = async function () {
    bodyCaptured = (this as any).bodyText || "";
    buttonsCaptured = ((this as any).buttons || []).map((b: any) => b.text);
    return { canceled: true } as any;
  };

  const mockContract: BountyContract = {
    contractId: "bounty_01",
    targetAccountId: "acc_bandit",
    targetStreak: 6,
    civicPool: 50,
    playerPool: 30,
    totalPool: 80,
    createdAtUtcMs: Date.now() - 3600_000,
    expiryUtcMs: Date.now() + 7200_000,
    status: "ACTIVE",
    contributions: [],
  };

  try {
    await openBountyBoardMenu(player as any, {
      activeContracts: [mockContract],
    });

    assert.ok(bodyCaptured.includes("Active Wanted Bounties (1)"));
    assert.ok(buttonsCaptured.some((b) => b.includes("acc_bandit") && b.includes("Streak: 6")));
    assert.ok(buttonsCaptured.some(b=>b.includes("Jackpot: 80c")));
    assert.match(bodyCaptured,/Jackpot: 80c · Civic: 50c · Pool: 30c · Expires/);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

// ============================================================================
// Mega Lottery UI Tests
// ============================================================================

test("Mega Lottery status view model reflects 200c pot, 10c tickets, and quorum status", () => {
  // Pending quorum: only 2 distinct buyers (min 3 required)
  const mockPendingRound: any = {
    roundId: "mega_2026_w43",
    status: "OPEN",
    distinctBuyerCount: 2,
    accountTicketCounts: { acc_alice: 1, acc_bob: 2 },
  };

  const pendingView = getMegaLotteryStatusView(mockPendingRound, 1);
  assert.equal(pendingView.pot, 200);
  assert.equal(pendingView.ticketPrice, 10);
  assert.equal(pendingView.distinctBuyerCount, 2);
  assert.equal(pendingView.quorumMin, 3);
  assert.equal(pendingView.quorumMet, false);
  assert.ok(pendingView.quorumStatusText.includes("Pending Quorum (2/3 buyers required)"));
  assert.equal(pendingView.userTickets, 1);
  assert.equal(pendingView.maxTickets, 3);
  assert.equal(pendingView.remainingAllowed, 2); // 3 - 1 = 2

  // Quorum met: 3 distinct buyers
  const mockMetRound: any = {
    roundId: "mega_2026_w43",
    status: "OPEN",
    distinctBuyerCount: 3,
    accountTicketCounts: { acc_alice: 1, acc_bob: 2, acc_charlie: 1 },
  };

  const metView = getMegaLotteryStatusView(mockMetRound, 3);
  assert.equal(metView.distinctBuyerCount, 3);
  assert.equal(metView.quorumMet, true);
  assert.ok(metView.quorumStatusText.includes("Quorum Met"));
  assert.equal(metView.userTickets, 3);
  assert.equal(metView.remainingAllowed, 0); // Max 3 reached!
});

test("openPurchaseMegaTicketsModal allows purchasing up to remaining allowance and debits player", async () => {
  const player = new MockPlayer("lotto-buyer", "Lucky", false);
  const origModal = ModalFormData.prototype.show;

  let purchasedCount: number | undefined;

  ModalFormData.prototype.show = async function () {
    // Select option 1: 2 tickets (index 1 -> count = 2)
    return { canceled: false, formValues: [1, true] } as any;
  };

  try {
    await openPurchaseMegaTicketsModal(player as any, {
      userTickets: 1, // Already has 1 ticket, can buy 2 more
      playerBalance: 50,
      onBuyTickets: async (count) => {
        purchasedCount = count;
        return { success: true };
      },
    });

    assert.equal(purchasedCount, 2);
    assert.ok(player.messagesSent.some((m) => m.includes("Successfully purchased 2 Mega Lottery tickets for 20 coins")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

// ============================================================================
// Truthful UI Absence, Readiness, and Callback Flow Tests
// ============================================================================

test("openColosseumMainMenu with absent onQueue sends service unavailable on 1v1 and 2v2 and never says queued", async () => {
  const player = new MockPlayer("gladiator-unavail", "UnavailFighter", false);
  const origAction = ActionFormData.prototype.show;

  try {
    // 1. Test 1v1 selection (index 0) with absent onQueue
    ActionFormData.prototype.show = async function () {
      return { canceled: false, selection: 0 } as any;
    };
    await openColosseumMainMenu(player as any);
    assert.equal(player.messagesSent.some((m) => m.includes("Queued")), false);
    assert.ok(player.messagesSent.some((m) => m.includes("Service unavailable")));
    assert.equal(SessionManager.isBusy(player as any), false);

    // 2. Test 2v2 selection (index 1) with absent onQueue
    player.messagesSent.length = 0;
    ActionFormData.prototype.show = async function () {
      return { canceled: false, selection: 1 } as any;
    };
    await openColosseumMainMenu(player as any);
    assert.equal(player.messagesSent.some((m) => m.includes("Queued")), false);
    assert.ok(player.messagesSent.some((m) => m.includes("Service unavailable")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openColosseumMainMenu with valid onQueue invokes callback for 1v1 and 2v2", async () => {
  const player = new MockPlayer("gladiator-queue", "Queuer", false);
  const origAction = ActionFormData.prototype.show;

  let queuedMode: string | undefined;
  let queuedStake: number | undefined;

  try {
    // 1v1 test
    ActionFormData.prototype.show = async function () {
      return { canceled: false, selection: 0 } as any;
    };
    await openColosseumMainMenu(player as any, {
      onQueue: (mode, stake) => {
        queuedMode = mode;
        queuedStake = stake;
      },
    });
    assert.equal(queuedMode, "1v1");
    assert.equal(queuedStake, 10);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 2v2 test
    queuedMode = undefined;
    queuedStake = undefined;
    ActionFormData.prototype.show = async function () {
      return { canceled: false, selection: 1 } as any;
    };
    await openColosseumMainMenu(player as any, {
      onQueue: (mode, stake) => {
        queuedMode = mode;
        queuedStake = stake;
      },
    });
    assert.equal(queuedMode, "2v2");
    assert.equal(queuedStake, 10);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openColosseumMainMenu handles onQueue callback errors gracefully", async () => {
  const player = new MockPlayer("gladiator-err", "ErrFighter", false);
  const origAction = ActionFormData.prototype.show;

  ActionFormData.prototype.show = async function () {
    return { canceled: false, selection: 0 } as any;
  };

  try {
    await openColosseumMainMenu(player as any, {
      onQueue: () => {
        throw new Error("Matchmaking backend timeout");
      },
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Queue error: Matchmaking backend timeout")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openColosseumMainMenu distinguishes verified 0 balance from undefined balance", async () => {
  const player = new MockPlayer("bal-checker", "BalPlayer", false);
  const origAction = ActionFormData.prototype.show;

  let capturedBody = "";
  ActionFormData.prototype.show = async function () {
    capturedBody = (this as any).bodyText || "";
    return { canceled: true } as any;
  };

  try {
    // Case 1: Verified 0 balance
    await openColosseumMainMenu(player as any, { balance: 0 });
    assert.ok(capturedBody.includes("Your Balance: §60 coins"));

    // Case 2: Undefined / unavailable balance
    capturedBody = "";
    await openColosseumMainMenu(player as any, {});
    assert.ok(capturedBody.includes("Your Balance: §eUnavailable"));
    assert.equal(capturedBody.includes("§60 coins"), false);

    // Case 3: Positive balance
    capturedBody = "";
    await openColosseumMainMenu(player as any, { balance: 150 });
    assert.ok(capturedBody.includes("Your Balance: §6150 coins"));
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openColosseumDuelModal with absent onSubmit sends service unavailable and never claims fake queue", async () => {
  const player = new MockPlayer("modal-unavail", "NoSubmitFighter", false);
  const origModal = ModalFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: [0, 0, true] } as any;
  };

  try {
    const res = await openColosseumDuelModal(player as any);
    assert.equal(res.canceled, false);
    assert.ok(player.messagesSent.some((m) => m.includes("Service unavailable")));
    assert.equal(player.messagesSent.some((m) => m.includes("Queued")), false);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test("openColosseumDuelModal handles onSubmit callback error gracefully", async () => {
  const player = new MockPlayer("modal-err", "ErrModalFighter", false);
  const origModal = ModalFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: [0, 1, true] } as any;
  };

  try {
    await openColosseumDuelModal(player as any, () => {
      throw new Error("Arena reservation rejected");
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Queue error: Arena reservation rejected")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test("handleCombatChatCommand !arena with absent onQueue produces service unavailable message and no active match", async () => {
  const player = new MockPlayer("command-player-test", "CommandTestPlayer", false);
  const origAction = ActionFormData.prototype.show;

  ActionFormData.prototype.show = async function () {
    return { canceled: false, selection: 0 } as any; // Player clicks 1v1
  };

  try {
    const handled = await handleCombatChatCommand(player as any, "!arena");
    assert.equal(handled, true);
    // Must NOT announce "Queued"
    assert.equal(player.messagesSent.some((m) => m.includes("Queued")), false);
    // Must truthfully state service unavailable
    assert.ok(player.messagesSent.some((m) => m.includes("Service unavailable")));
    // Must not create active match
    assert.equal(getCombatRuntime().getPlayerActiveMatch(player.id), undefined);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openPostBountyModal with absent onPostBounty sends service unavailable and never says post validated", async () => {
  const player = new MockPlayer("bounty-poster-1", "PosterBob", false);
  const origModal = ModalFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: ["acc_bandit", 0, 1] } as any; // 20 coins
  };

  try {
    await openPostBountyModal(player as any, {
      activeContracts: [],
      // onPostBounty absent
    });

    assert.equal(player.messagesSent.some((m) => m.includes("Post validated")), false);
    assert.equal(player.messagesSent.some((m) => m.includes("Successfully posted")), false);
    assert.ok(player.messagesSent.some((m) => m.includes("Service unavailable")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test("openPostBountyModal with present onPostBounty handles success, failure, and error", async () => {
  const player = new MockPlayer("bounty-poster-2", "PosterAlice", false);
  const origModal = ModalFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: ["acc_bandit", 0, 1] } as any; // 20 coins
  };

  try {
    // 1. Success callback
    await openPostBountyModal(player as any, {
      activeContracts: [],
      onPostBounty: async (target, amount) => {
        assert.equal(target, "acc_bandit");
        assert.equal(amount, 20);
        return { success: true };
      },
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Successfully posted 20c bounty on acc_bandit")));
    assert.equal(SessionManager.isBusy(player as any), false);

    // 2. Failure callback
    player.messagesSent.length = 0;
    await openPostBountyModal(player as any, {
      activeContracts: [],
      onPostBounty: async () => ({ success: false, error: "Target has active immunity" }),
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Post failed: Target has active immunity")));
    assert.equal(SessionManager.isBusy(player as any), false);

    // 3. Exception in callback
    player.messagesSent.length = 0;
    await openPostBountyModal(player as any, {
      activeContracts: [],
      onPostBounty: async () => {
        throw new Error("Database transaction aborted");
      },
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Post error: Database transaction aborted")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test("openPostBountyModal distinguishes verified 0 balance from undefined balance", async () => {
  const player = new MockPlayer("bounty-poster-3", "PosterCharlie", false);
  const origModal = ModalFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: ["acc_bandit", 0, 1] } as any; // 20 coins (requires 22c)
  };

  let callbackCalled = false;
  try {
    // Case 1: Verified 0 balance -> Rejected immediately with insufficient funds
    await openPostBountyModal(player as any, {
      activeContracts: [],
      playerBalance: 0,
      onPostBounty: async () => {
        callbackCalled = true;
        return { success: true };
      },
    });
    assert.equal(callbackCalled, false);
    assert.ok(player.messagesSent.some((m) => m.includes("Insufficient funds") && m.includes("You have 0c")));

    // Case 2: Undefined balance -> Not blocked by UI balance check, callback executed
    player.messagesSent.length = 0;
    callbackCalled = false;
    await openPostBountyModal(player as any, {
      activeContracts: [],
      playerBalance: undefined,
      onPostBounty: async () => {
        callbackCalled = true;
        return { success: true };
      },
    });
    assert.equal(callbackCalled, true);
    assert.ok(player.messagesSent.some((m) => m.includes("Successfully posted")));
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test("openPosterCancellationMenu with absent onCancelContribution sends service unavailable and never claims refund", async () => {
  const player = new MockPlayer("canceller-1", "CancellerDan", false);
  const origAction = ActionFormData.prototype.show;

  const mockContribution: BountyContribution = {
    contributionId: "c_1",
    contractId: "ct_1",
    targetAccountId: "acc_bandit",
    posterAccountId: player.id,
    amount: 30,
    fee: 3,
    totalCost: 33,
    postedAtUtcMs: Date.now() - 5 * 3600 * 1000, // 5h ago (eligible)
    cancellationUnlockUtcMs: Date.now() - 1 * 3600 * 1000,
    expiryUtcMs: Date.now() + 3 * 3600 * 1000,
    status: "ACTIVE",
    refundAmount: 0,
  };

  ActionFormData.prototype.show = async function () {
    return { canceled: false, selection: 0 } as any; // Select first contribution
  };

  try {
    await openPosterCancellationMenu(player as any, {
      activeContracts: [],
      playerContributions: [mockContribution],
      // onCancelContribution absent
    });

    assert.equal(player.messagesSent.some((m) => m.includes("Cancelled contribution")), false);
    assert.equal(player.messagesSent.some((m) => m.includes("refunded")), false);
    assert.ok(player.messagesSent.some((m) => m.includes("Service unavailable")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openPosterCancellationMenu with present onCancelContribution handles success, failure, and error", async () => {
  const player = new MockPlayer("canceller-2", "CancellerEve", false);
  const origAction = ActionFormData.prototype.show;

  const mockContribution: BountyContribution = {
    contributionId: "c_2",
    contractId: "ct_2",
    targetAccountId: "acc_bandit",
    posterAccountId: player.id,
    amount: 20,
    fee: 2,
    totalCost: 22,
    postedAtUtcMs: Date.now() - 5 * 3600 * 1000,
    cancellationUnlockUtcMs: Date.now() - 1 * 3600 * 1000,
    expiryUtcMs: Date.now() + 3 * 3600 * 1000,
    status: "ACTIVE",
    refundAmount: 0,
  };

  ActionFormData.prototype.show = async function () {
    return { canceled: false, selection: 0 } as any;
  };

  try {
    // 1. Success callback
    await openPosterCancellationMenu(player as any, {
      activeContracts: [],
      playerContributions: [mockContribution],
      onCancelContribution: async (cid) => {
        assert.equal(cid, "c_2");
        return { success: true, refundAmount: 20 };
      },
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Contribution cancelled. Refunded 20 coins principal")));

    // 2. Failure callback
    player.messagesSent.length = 0;
    await openPosterCancellationMenu(player as any, {
      activeContracts: [],
      playerContributions: [mockContribution],
      onCancelContribution: async () => ({ success: false, error: "Contract already claimed" }),
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Cancellation failed: Contract already claimed")));

    // 3. Exception in callback
    player.messagesSent.length = 0;
    await openPosterCancellationMenu(player as any, {
      activeContracts: [],
      playerContributions: [mockContribution],
      onCancelContribution: async () => {
        throw new Error("Financial refund gateway locked");
      },
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Cancellation error: Financial refund gateway locked")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openPurchaseCompassMenu with absent onPurchaseCompass sends service unavailable and never claims purchased", async () => {
  const player = new MockPlayer("compass-buyer-1", "CompassBuyer", false);
  const origMessage = MessageFormData.prototype.show;

  MessageFormData.prototype.show = async function () {
    return { canceled: false, selection: 0 } as any; // Click Purchase
  };

  try {
    await openPurchaseCompassMenu(player as any, {
      activeContracts: [],
      // onPurchaseCompass absent
    });

    assert.equal(player.messagesSent.some((m) => m.includes("Purchased Tracking Compass")), false);
    assert.ok(player.messagesSent.some((m) => m.includes("Service unavailable")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("openPurchaseCompassMenu with present onPurchaseCompass handles success, failure, and error", async () => {
  const player = new MockPlayer("compass-buyer-2", "CompassBuyer2", false);
  const origMessage = MessageFormData.prototype.show;

  MessageFormData.prototype.show = async function () {
    return { canceled: false, selection: 0 } as any;
  };

  try {
    // 1. Success callback
    await openPurchaseCompassMenu(player as any, {
      activeContracts: [],
      playerBalance: 50,
      onPurchaseCompass: async () => ({ success: true }),
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Tracking Compass purchased for 2 coins!")));

    // 2. Failure callback
    player.messagesSent.length = 0;
    await openPurchaseCompassMenu(player as any, {
      activeContracts: [],
      playerBalance: 50,
      onPurchaseCompass: async () => ({ success: false, error: "Inventory is full" }),
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Purchase failed: Inventory is full")));

    // 3. Exception in callback
    player.messagesSent.length = 0;
    await openPurchaseCompassMenu(player as any, {
      activeContracts: [],
      playerBalance: 50,
      onPurchaseCompass: async () => {
        throw new Error("Item spawn failed");
      },
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Purchase error: Item spawn failed")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("openPurchaseCompassMenu distinguishes verified 0 balance from undefined balance", async () => {
  const player = new MockPlayer("compass-buyer-3", "CompassBuyer3", false);
  const origMessage = MessageFormData.prototype.show;

  let capturedBody = "";
  MessageFormData.prototype.show = async function () {
    capturedBody = (this as any).bodyText || "";
    return { canceled: false, selection: 0 } as any;
  };

  let callbackCalled = false;
  try {
    // Case 1: Verified 0 balance -> Displays 0 coins, purchase blocked by UI
    await openPurchaseCompassMenu(player as any, {
      activeContracts: [],
      playerBalance: 0,
      onPurchaseCompass: async () => {
        callbackCalled = true;
        return { success: true };
      },
    });
    assert.ok(capturedBody.includes("Your Balance: §60 coins"));
    assert.equal(callbackCalled, false);
    assert.ok(player.messagesSent.some((m) => m.includes("Insufficient funds: Tracking Compass costs 2 coins (you have 0c)")));

    // Case 2: Undefined balance -> Displays Unavailable, purchase proceeds to callback
    player.messagesSent.length = 0;
    capturedBody = "";
    callbackCalled = false;
    await openPurchaseCompassMenu(player as any, {
      activeContracts: [],
      playerBalance: undefined,
      onPurchaseCompass: async () => {
        callbackCalled = true;
        return { success: true };
      },
    });
    assert.ok(capturedBody.includes("Your Balance: §eUnavailable"));
    assert.equal(capturedBody.includes("§60 coins"), false);
    assert.equal(callbackCalled, true);
    assert.ok(player.messagesSent.some((m) => m.includes("Tracking Compass purchased for 2 coins!")));
  } finally {
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("openMegaLotteryMenu distinguishes verified 0 balance from undefined balance in display and button lock", async () => {
  const player = new MockPlayer("mega-viewer", "MegaViewer", false);
  const origAction = ActionFormData.prototype.show;

  let capturedBody = "";
  let capturedButtons: string[] = [];

  ActionFormData.prototype.show = async function () {
    capturedBody = (this as any).bodyText || "";
    capturedButtons = ((this as any).buttons || []).map((b: any) => b.text);
    return { canceled: true } as any;
  };

  try {
    // Case 1: Verified 0 balance
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 0,
    });
    assert.ok(capturedBody.includes("Your Balance: §60 coins"));
    // First button must be locked with Insufficient Coins
    assert.ok(capturedButtons[0]?.includes("Need 10 coins to enter"));

    // Case 2: Undefined balance (e.g. from chat command !mega)
    capturedBody = "";
    capturedButtons = [];
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: undefined,
    });
    assert.ok(capturedBody.includes("Your Balance: §eUnavailable"));
    assert.equal(capturedBody.includes("§60 coins"), false);
    // Button must NOT be locked with Insufficient Coins; allows navigating to buy modal
    assert.ok(capturedButtons[0]?.includes("Buy Tickets (10c each)"));

    // Case 3: Positive balance >= 10
    capturedBody = "";
    capturedButtons = [];
    await openMegaLotteryMenu(player as any, {
      userTickets: 1,
      playerBalance: 25,
    });
    assert.ok(capturedBody.includes("Your Balance: §625 coins"));
    assert.ok(capturedButtons[0]?.includes("Buy Tickets (10c each)"));

    // Case 4: Max tickets reached (3/3)
    capturedButtons = [];
    await openMegaLotteryMenu(player as any, {
      userTickets: 3,
      playerBalance: 50,
    });
    assert.ok(capturedButtons[0]?.includes("All 3 tickets purchased"));
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openPurchaseMegaTicketsModal with absent onBuyTickets sends service unavailable and never claims purchased", async () => {
  const player = new MockPlayer("mega-buyer-unavail", "LottoUnavail", false);
  const origModal = ModalFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: [0, true] } as any; // 1 ticket
  };

  try {
    await openPurchaseMegaTicketsModal(player as any, {
      userTickets: 0,
      // onBuyTickets absent
    });

    assert.equal(player.messagesSent.some((m) => m.includes("Purchased")), false);
    assert.equal(player.messagesSent.some((m) => m.includes("Successfully purchased")), false);
    assert.ok(player.messagesSent.some((m) => m.includes("Service unavailable")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test("openPurchaseMegaTicketsModal handles failure and exception gracefully", async () => {
  const player = new MockPlayer("mega-buyer-err", "LottoErr", false);
  const origModal = ModalFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: [0, true] } as any; // 1 ticket
  };

  try {
    // 1. Failure callback
    await openPurchaseMegaTicketsModal(player as any, {
      userTickets: 0,
      playerBalance: 50,
      onBuyTickets: async () => ({ success: false, error: "Round sales closed" }),
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Purchase failed: Round sales closed")));

    // 2. Exception in callback
    player.messagesSent.length = 0;
    await openPurchaseMegaTicketsModal(player as any, {
      userTickets: 0,
      playerBalance: 50,
      onBuyTickets: async () => {
        throw new Error("Treasury connection severed");
      },
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Purchase error: Treasury connection severed")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test("openPurchaseMegaTicketsModal distinguishes verified 0 balance from undefined balance", async () => {
  const player = new MockPlayer("mega-buyer-bal", "LottoBal", false);
  const origModal = ModalFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: [0, true] } as any; // 1 ticket = 10c
  };

  let callbackCalled = false;
  try {
    // Case 1: Verified 0 balance -> Rejected immediately by UI balance check
    await openPurchaseMegaTicketsModal(player as any, {
      userTickets: 0,
      playerBalance: 0,
      onBuyTickets: async () => {
        callbackCalled = true;
        return { success: true };
      },
    });
    assert.equal(callbackCalled, false);
    assert.ok(player.messagesSent.some((m) => m.includes("Insufficient funds") && m.includes("you have 0c")));

    // Case 2: Undefined balance -> Not rejected with "you have 0c", proceeds to callback
    player.messagesSent.length = 0;
    callbackCalled = false;
    await openPurchaseMegaTicketsModal(player as any, {
      userTickets: 0,
      playerBalance: undefined,
      onBuyTickets: async () => {
        callbackCalled = true;
        return { success: true };
      },
    });
    assert.equal(callbackCalled, true);
    assert.ok(player.messagesSent.some((m) => m.includes("Successfully purchased 1 Mega Lottery ticket for 10 coins!")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test("menu sessions release properly on form cancellation across all combat menus", async () => {
  const player = new MockPlayer("cancel-checker", "Canceller", false);
  const origAction = ActionFormData.prototype.show;
  const origModal = ModalFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;

  ActionFormData.prototype.show = async () => ({ canceled: true } as any);
  ModalFormData.prototype.show = async () => ({ canceled: true } as any);
  MessageFormData.prototype.show = async () => ({ canceled: true } as any);

  try {
    await openColosseumMainMenu(player as any);
    assert.equal(SessionManager.isBusy(player as any), false);

    await openColosseumDuelModal(player as any);
    assert.equal(SessionManager.isBusy(player as any), false);

    await openColosseumEconomicsView(player as any);
    assert.equal(SessionManager.isBusy(player as any), false);

    await openBountyBoardMenu(player as any, { activeContracts: [] });
    assert.equal(SessionManager.isBusy(player as any), false);

    await openPostBountyModal(player as any, { activeContracts: [] });
    assert.equal(SessionManager.isBusy(player as any), false);

    await openPosterCancellationMenu(player as any, { activeContracts: [] });
    assert.equal(SessionManager.isBusy(player as any), false);

    await openPurchaseCompassMenu(player as any, { activeContracts: [] });
    assert.equal(SessionManager.isBusy(player as any), false);

    await openMegaLotteryMenu(player as any, { userTickets: 0 });
    assert.equal(SessionManager.isBusy(player as any), false);

    await openPurchaseMegaTicketsModal(player as any, { userTickets: 0 });
    assert.equal(SessionManager.isBusy(player as any), false);

    await openMegaLotteryRulesView(player as any, { userTickets: 0 });
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    ModalFormData.prototype.show = origModal;
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("form submission aborts cleanly without invoking callback if player becomes invalid during display", async () => {
  const player = new MockPlayer("stale-player", "StalePlayer", false);
  const origModal = ModalFormData.prototype.show;

  let callbackCalled = false;
  ModalFormData.prototype.show = async function () {
    // Player disconnects while modal is displayed on client
    player.isValid = false;
    return { canceled: false, formValues: [0, 0, true] } as any;
  };

  try {
    const res = await openColosseumDuelModal(player as any, () => {
      callbackCalled = true;
    });

    assert.equal(res.canceled, true);
    assert.equal(callbackCalled, false);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    SessionManager.release(player as any);
  }
});

test('economics Back retains authorized queue callback and balance context',async()=>{
 const player=new MockPlayer('economics-back','Fighter'),old=ActionFormData.prototype.show;let step=0,queued=0;
 try{
  ActionFormData.prototype.show=async function(){step++;return {canceled:false,selection:step===1?3:0} as any;};
  await openColosseumMainMenu(player as any,{balance:100,onQueue:async(mode,stake)=>{assert.equal(mode,'1v1');assert.equal(stake,10);queued++;}});
  assert.equal(queued,1);assert.equal(player.messagesSent.some(m=>m.includes('offline')),false);
 }finally{ActionFormData.prototype.show=old;SessionManager.release(player as any);}
});
