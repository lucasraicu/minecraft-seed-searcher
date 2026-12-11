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
  buildColosseumEconomicsBody,
  buildMegaRulesLines,
  formatPerPlayerFeeCoins,
  buildRankedEloPreviewLine,
  buildRankedQuoteConfirmSpec,
  confirmRankedJoinWithFreshQuote,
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
import {
  GLORY_ELO_FLOOR,
  GLORY_ELO_K_FACTOR,
  HOUSE_FEE_PERCENT,
  STARTING_GLORY_ELO,
  VALID_STAKE_TIERS,
  getWagerEconomics,
} from "../../src/core/colosseum_engine.js";
import {
  MEGA_MAX_TICKETS_PER_ACCOUNT,
  MEGA_PRIZE_COINS,
  MEGA_QUORUM_ACCOUNTS,
  MEGA_TICKET_PRICE_COINS,
  type MegaRoundState,
} from "../../src/core/mega_lottery.js";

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

test("openColosseumDuelModal submits valid mode and stake tier after explicit quote confirm and releases session", async () => {
  const player = new MockPlayer("gladiator-1", "Marcus", false);
  const origModal = ModalFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;

  let submittedMode: string | undefined;
  let submittedStake: number | undefined;
  let confirmBody = "";
  let confirmBtn1 = "";

  ModalFormData.prototype.show = async function () {
    // Select 2v2 (index 1) and 25c (index 2)
    return { canceled: false, formValues: [1, 2, true] } as any;
  };
  MessageFormData.prototype.show = async function () {
    confirmBody = (this as any).bodyText || "";
    confirmBtn1 = (this as any).btn1 || "";
    return { canceled: false, selection: 0 } as any;
  };

  try {
    const res = await openColosseumDuelModal(
      player as any,
      (mode, stake) => {
        submittedMode = mode;
        submittedStake = stake;
      },
      { balance: 100, viewer: { elo: 1080, wins: 4, losses: 2, draws: 1 } }
    );

    assert.equal(res.canceled, false);
    assert.equal(res.mode, "2v2");
    assert.equal(res.stakeTier, 25);
    assert.equal(submittedMode, "2v2");
    assert.equal(submittedStake, 25);
    assert.equal(res.breakdown?.teamPurse, 90);
    assert.equal(res.breakdown?.perPlayerFee, 2.5);
    assert.equal(confirmBtn1, "Stake 25c & join 2v2");
    assert.ok(confirmBody.includes("Per-player fee: 2.5c"));
    assert.ok(confirmBody.includes("Available balance: 100 coins"));
    assert.ok(confirmBody.includes("Remaining after stake: 75 coins"));
    assert.ok(confirmBody.includes("45 coins each"));
    assert.ok(confirmBody.includes("equal-rating example at your 1080"));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    MessageFormData.prototype.show = origMessage;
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

test("openColosseumMainMenu with valid onQueue invokes callback for 1v1 and 2v2 after quote confirm", async () => {
  const player = new MockPlayer("gladiator-queue", "Queuer", false);
  const origAction = ActionFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;

  let queuedMode: string | undefined;
  let queuedStake: number | undefined;

  try {
    MessageFormData.prototype.show = async function () {
      return { canceled: false, selection: 0 } as any;
    };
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
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("openColosseumMainMenu handles onQueue callback errors gracefully", async () => {
  const player = new MockPlayer("gladiator-err", "ErrFighter", false);
  const origAction = ActionFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;

  ActionFormData.prototype.show = async function () {
    return { canceled: false, selection: 0 } as any;
  };
  MessageFormData.prototype.show = async function () {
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
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("confirmRankedJoinWithFreshQuote, preset selector, and custom duel modal distinguish Cancel from X/busy without repeat", async () => {
  const player = new MockPlayer("ranked-cancel-nav", "CancelNav", false);
  const origAction = ActionFormData.prototype.show;
  const origModal = ModalFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;

  try {
    // 1. Direct confirmRankedJoinWithFreshQuote semantics: Cancel vs X vs UserBusy vs Confirmed
    MessageFormData.prototype.show = async () => ({ canceled: false, selection: 1 } as any);
    assert.deepEqual(
      await confirmRankedJoinWithFreshQuote({ player: player as any, mode: "1v1", stakeTier: 10, isCurrent: () => true }),
      { confirmed: false, reason: "cancelled" }
    );
    MessageFormData.prototype.show = async () => ({ canceled: true, cancelationReason: "UserClosed" } as any);
    assert.deepEqual(
      await confirmRankedJoinWithFreshQuote({ player: player as any, mode: "1v1", stakeTier: 10, isCurrent: () => true }),
      { confirmed: false, reason: "closed" }
    );
    MessageFormData.prototype.show = async () => ({ canceled: true, cancelationReason: "UserBusy" } as any);
    assert.deepEqual(
      await confirmRankedJoinWithFreshQuote({ player: player as any, mode: "1v1", stakeTier: 10, isCurrent: () => true }),
      { confirmed: false, reason: "busy" }
    );
    MessageFormData.prototype.show = async () => ({ canceled: false, selection: 0 } as any);
    assert.deepEqual(
      await confirmRankedJoinWithFreshQuote({
        player: player as any,
        mode: "1v1",
        stakeTier: 10,
        isCurrent: () => true,
        quoteProvider: (mode, stakeTier) => ({ mode, stakeTier, balance: 50, available: true, viewerElo: 1000 }),
      }),
      {
        confirmed: true,
        quote: { mode: "1v1", stakeTier: 10, balance: 50, available: true, viewerElo: 1000 },
      }
    );

    // 2. Preset selector: Cancel on 1v1 -> restores selector -> pick 2v2 -> confirm commits once
    let actionStep = 0;
    let confirmStep = 0;
    const queuedCalls: Array<[string, number]> = [];
    ActionFormData.prototype.show = async () => {
      actionStep++;
      return { canceled: false, selection: actionStep === 1 ? 0 : 1 } as any; // 1v1, then 2v2
    };
    MessageFormData.prototype.show = async () => {
      confirmStep++;
      return { canceled: false, selection: confirmStep === 1 ? 1 : 0 } as any; // Cancel, then Confirm
    };
    await openColosseumMainMenu(player as any, {
      balance: 50,
      quote: (mode, stakeTier) => ({ mode, stakeTier, balance: 50, available: true }),
      onQueue: (mode, stake) => { queuedCalls.push([mode, stake]); },
    });
    assert.equal(actionStep, 2);
    assert.equal(confirmStep, 2);
    assert.deepEqual(queuedCalls, [["2v2", 10]]);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 3. Custom duel modal: Cancel restores modal with preserved defaults, then re-submit + confirm commits once
    let modalStep = 0;
    let modalConfirmStep = 0;
    const modalTokens: Array<number | undefined> = [];
    const secondControls: any[] = [];
    const customQueued: Array<[string, number]> = [];
    ModalFormData.prototype.show = async function () {
      modalStep++;
      modalTokens.push(SessionManager.token(player as any));
      if (modalStep === 2) secondControls.push(...(this as any).controls);
      return modalStep === 1
        ? ({ canceled: false, formValues: [1, 2, true] } as any) // 2v2, 25c
        : ({ canceled: false, formValues: [0, 1, true] } as any); // 1v1, 10c
    };
    MessageFormData.prototype.show = async function () {
      modalConfirmStep++;
      if (modalConfirmStep === 1) {
        assert.equal((this as any).titleText, "Colosseum · Confirm Ranked 2v2");
        assert.equal((this as any).btn1, "Stake 25c & join 2v2");
        assert.equal((this as any).btn2, "Cancel");
        return { canceled: false, selection: 1 } as any; // Cancel
      }
      assert.equal((this as any).titleText, "Colosseum · Confirm Ranked 1v1");
      assert.equal((this as any).btn1, "Stake 10c & join 1v1");
      return { canceled: false, selection: 0 } as any; // Confirm
    };
    const customRes = await openColosseumDuelModal(
      player as any,
      (mode, stake) => { customQueued.push([mode, stake]); },
      { balance: 100, quote: (mode, stakeTier) => ({ mode, stakeTier, balance: 100, available: true }) }
    );
    assert.equal(modalStep, 2);
    assert.equal(modalConfirmStep, 2);
    assert.ok(modalTokens[0] !== undefined && modalTokens[1] === modalTokens[0]);
    assert.equal(secondControls[0]?.options?.defaultValueIndex, 1);
    assert.equal(secondControls[1]?.options?.defaultValueIndex, 2);
    assert.equal(secondControls[2]?.options?.defaultValue, true);
    assert.deepEqual(customQueued, [["1v1", 10]]);
    assert.equal(customRes.canceled, false);
    assert.equal(customRes.mode, "1v1");
    assert.equal(customRes.stakeTier, 10);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 4. Custom duel modal: native X (UserClosed) or UserBusy on confirm exits immediately without reopening modal
    for (const reason of ["UserClosed", "UserBusy"] as const) {
      let modalShows = 0;
      let submits = 0;
      ModalFormData.prototype.show = async () => {
        modalShows++;
        return { canceled: false, formValues: [0, 0, true] } as any;
      };
      MessageFormData.prototype.show = async () => ({ canceled: true, cancelationReason: reason } as any);
      const res = await openColosseumDuelModal(player as any, () => { submits++; }, { balance: 100 });
      assert.equal(modalShows, 1);
      assert.equal(submits, 0);
      assert.equal(res.canceled, true);
      assert.equal(SessionManager.isBusy(player as any), false);
    }
  } finally {
    ActionFormData.prototype.show = origAction;
    ModalFormData.prototype.show = origModal;
    MessageFormData.prototype.show = origMessage;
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
  const origMessage = MessageFormData.prototype.show;

  ModalFormData.prototype.show = async function () {
    return { canceled: false, formValues: [0, 1, true] } as any;
  };
  MessageFormData.prototype.show = async function () {
    return { canceled: false, selection: 0 } as any;
  };

  try {
    await openColosseumDuelModal(player as any, () => {
      throw new Error("Arena reservation rejected");
    });
    assert.ok(player.messagesSent.some((m) => m.includes("Queue error: Arena reservation rejected")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ModalFormData.prototype.show = origModal;
    MessageFormData.prototype.show = origMessage;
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

test("openMegaLotteryMenu shows stock ticket rows by balance/cap/status with no dummy buttons", async () => {
  const player = new MockPlayer("mega-viewer", "MegaViewer", false);
  const origAction = ActionFormData.prototype.show;

  let capturedTitle = "";
  let capturedBody = "";
  let capturedButtons: { text: string; icon?: string }[] = [];

  ActionFormData.prototype.show = async function () {
    capturedTitle = (this as any).titleText || "";
    capturedBody = (this as any).bodyText || "";
    capturedButtons = ((this as any).buttons || []).map((b: any) => ({ text: b.text, icon: b.icon }));
    return { canceled: true } as any;
  };

  try {
    // Case 1: Verified 0 balance -> no ticket rows, no dummy lock button, brief insufficient funds explanation
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 0,
    });
    assert.equal(capturedTitle, "Saturday Mega Lottery");
    assert.ok(capturedBody.includes("200 coins"));
    assert.ok(capturedBody.includes("Saturday 22:00 Chicago"));
    assert.ok(capturedBody.includes("Your entries: 0/3"));
    assert.ok(capturedBody.includes("Your Balance: §60 coins"));
    assert.ok(capturedBody.includes("Buyers: 0/3 needed"));
    assert.ok(capturedBody.includes("100% refund"));
    assert.ok(capturedBody.includes("Insufficient funds"));
    assert.equal(capturedButtons.some((b) => b.icon === "textures/ui/lock"), false);
    assert.equal(capturedButtons.some((b) => b.text.includes("ticket")), false);
    assert.deepEqual(
      capturedButtons.map((b) => b.icon),
      ["textures/items/book_enchanted", "textures/items/book_normal", "textures/ui/cancel"]
    );
    assert.ok(capturedButtons[0]?.text.startsWith("My entries"));
    assert.ok(capturedButtons[1]?.text.startsWith("Rules & refunds"));
    assert.equal(capturedButtons[2]?.text, "Close");

    // Case 2: Undefined balance (e.g. from chat command !mega) -> all 3 ticket rows with paper icon
    capturedBody = "";
    capturedButtons = [];
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: undefined,
    });
    assert.ok(capturedBody.includes("Your Balance: §eUnavailable"));
    assert.equal(capturedBody.includes("§60 coins"), false);
    assert.deepEqual(
      capturedButtons.map((b) => b.icon),
      [
        "textures/items/paper",
        "textures/items/paper",
        "textures/items/paper",
        "textures/items/book_enchanted",
        "textures/items/book_normal",
        "textures/ui/cancel",
      ]
    );
    assert.ok(capturedButtons[0]?.text.includes("1 ticket") && capturedButtons[0]?.text.includes("10 coins"));
    assert.ok(capturedButtons[1]?.text.includes("2 tickets") && capturedButtons[1]?.text.includes("20 coins"));
    assert.ok(capturedButtons[2]?.text.includes("3 tickets") && capturedButtons[2]?.text.includes("30 coins"));

    // Case 3: Partial affordability (15 coins, 0/3 entries -> only 1 ticket row)
    capturedBody = "";
    capturedButtons = [];
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 15,
    });
    assert.equal(capturedButtons.length, 4);
    assert.ok(capturedButtons[0]?.text.includes("1 ticket") && capturedButtons[0]?.text.includes("10 coins"));
    assert.equal(capturedButtons[0]?.icon, "textures/items/paper");
    assert.ok(capturedButtons[1]?.text.startsWith("My entries"));

    // Case 4: Positive balance >= 20 with 1/3 entries -> 1 and 2 ticket rows
    capturedBody = "";
    capturedButtons = [];
    await openMegaLotteryMenu(player as any, {
      userTickets: 1,
      playerBalance: 25,
    });
    assert.ok(capturedBody.includes("Your Balance: §625 coins"));
    assert.equal(capturedButtons.length, 5);
    assert.ok(capturedButtons[0]?.text.includes("1 ticket") && capturedButtons[0]?.text.includes("10 coins"));
    assert.ok(capturedButtons[1]?.text.includes("2 tickets") && capturedButtons[1]?.text.includes("20 coins"));

    // Case 5: Max tickets reached (3/3) -> no ticket rows, brief cap explanation
    capturedBody = "";
    capturedButtons = [];
    await openMegaLotteryMenu(player as any, {
      userTickets: 3,
      playerBalance: 50,
    });
    assert.ok(capturedBody.includes("Limit reached") && capturedBody.includes("3/3"));
    assert.equal(capturedButtons.length, 3);
    assert.ok(capturedButtons[0]?.text.startsWith("My entries"));
    assert.ok(capturedButtons[1]?.text.startsWith("Rules & refunds"));
    assert.equal(capturedButtons[2]?.text, "Close");

    // Case 6: Round not open + exit:'back' -> no ticket rows, brief closed explanation, Back button
    capturedBody = "";
    capturedButtons = [];
    await openMegaLotteryMenu(player as any, {
      roundState: {
        roundId: "mega-2026-10-24",
        status: "CLOSED_WAITING_DRAW",
        distinctBuyerCount: 3,
        accountTicketCounts: {},
      } as any,
      userTickets: 1,
      playerBalance: 50,
      exit: "back",
    });
    assert.ok(capturedBody.includes("Quorum met (3/3 buyers)"));
    assert.ok(capturedBody.includes("Ticket sales are not open"));
    assert.equal(capturedButtons.length, 3);
    assert.equal(capturedButtons[2]?.text, "Back");
    assert.equal(capturedButtons[2]?.icon, "textures/ui/arrow_left");
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openMegaLotteryMenu confirms exact selected ticket count, displays balances/entries, and emits real receipt without stale repeat", async () => {
  const player = new MockPlayer("mega-confirm-buy", "MegaBuyer", false);
  const origAction = ActionFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;

  let actionShows = 0;
  let confirmTitle = "";
  let confirmBody = "";
  let confirmBtn1 = "";
  let confirmBtn2 = "";
  const boughtCounts: number[] = [];

  ActionFormData.prototype.show = async function () {
    actionShows++;
    return { canceled: false, selection: 1 } as any; // Select 2 tickets
  };
  MessageFormData.prototype.show = async function () {
    confirmTitle = (this as any).titleText || "";
    confirmBody = (this as any).bodyText || "";
    confirmBtn1 = (this as any).btn1 || "";
    confirmBtn2 = (this as any).btn2 || "";
    return { canceled: false, selection: 0 } as any; // Pay and enter
  };

  try {
    await openMegaLotteryMenu(player as any, {
      roundState: {
        roundId: "mega-2026-10-24",
        status: "OPEN",
        distinctBuyerCount: 2,
        accountTicketCounts: {},
      } as any,
      userTickets: 1,
      playerBalance: 50,
      onBuyTickets: async (count) => {
        boughtCounts.push(count);
        return { success: true };
      },
    });

    assert.equal(actionShows, 1); // Never loops back into stale snapshot after purchase
    assert.equal(confirmTitle, "Confirm Mega entries");
    assert.equal(confirmBtn1, "Pay and enter");
    assert.equal(confirmBtn2, "Cancel");
    assert.ok(confirmBody.includes("Round: mega-2026-10-24"));
    assert.ok(confirmBody.includes("Draw: Saturday 22:00 Chicago"));
    assert.ok(confirmBody.includes("Tickets: 2 (2 × 10 coins)"));
    assert.ok(confirmBody.includes("Cost: 20 coins"));
    assert.ok(confirmBody.includes("Current balance: 50 coins"));
    assert.ok(confirmBody.includes("Balance after purchase: 30 coins"));
    assert.ok(confirmBody.includes("Your entries: 1/3 → 3/3"));
    assert.ok(confirmBody.includes("Quorum: 2/3 distinct buyers"));
    assert.ok(confirmBody.includes("100% of ticket costs are refunded"));

    assert.deepEqual(boughtCounts, [2]);
    assert.ok(
      player.messagesSent.some(
        (m) =>
          m.includes("Successfully purchased 2 Mega Lottery tickets for 20 coins!") &&
          m.includes("Entries: 3/3") &&
          m.includes("Round mega-2026-10-24") &&
          m.includes("Balance: 30 coins")
      )
    );
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("openMegaLotteryMenu confirmation handles unknown balance and Cancel/busy/invalid/superseded without mutation", async () => {
  const player = new MockPlayer("mega-safety", "MegaSafety", false);
  const origAction = ActionFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;

  let buyCalls = 0;
  let confirmBody = "";

  try {
    // 1. Unknown balance confirmation omits Balance after purchase and still buys on confirm
    ActionFormData.prototype.show = async () => ({ canceled: false, selection: 0 } as any); // 1 ticket
    MessageFormData.prototype.show = async function () {
      confirmBody = (this as any).bodyText || "";
      return { canceled: false, selection: 0 } as any;
    };
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: undefined,
      onBuyTickets: async (count) => {
        buyCalls += count;
        return { success: true };
      },
    });
    assert.ok(confirmBody.includes("Current balance: Unavailable"));
    assert.equal(confirmBody.includes("Balance after purchase"), false);
    assert.equal(buyCalls, 1);

    // 2. Explicit Cancel on confirmation returns to ticket choice in same session; Close exits without calling onBuyTickets
    buyCalls = 0;
    player.messagesSent.length = 0;
    const cancelTokens: Array<number | undefined> = [];
    const cancelScreens: string[] = [];
    let cancelActionStep = 0;
    ActionFormData.prototype.show = async function () {
      cancelActionStep++;
      cancelScreens.push((this as any).titleText || "");
      cancelTokens.push(SessionManager.token(player as any));
      if (cancelActionStep === 1) return { canceled: false, selection: 0 } as any; // 1 ticket
      return { canceled: false, selection: (this as any).buttons.length - 1 } as any; // Close
    };
    MessageFormData.prototype.show = async () => ({ canceled: false, selection: 1 } as any);
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 50,
      onBuyTickets: async () => {
        buyCalls++;
        return { success: true };
      },
    });
    assert.deepEqual(cancelScreens, ["Saturday Mega Lottery", "Saturday Mega Lottery"]);
    assert.ok(cancelTokens[0] !== undefined);
    assert.equal(cancelTokens[1], cancelTokens[0]);
    assert.equal(buyCalls, 0);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 2b. Native X (UserClosed) on confirmation exits immediately without reopening ticket choice or calling onBuyTickets
    let closedActionShows = 0;
    ActionFormData.prototype.show = async () => {
      closedActionShows++;
      return { canceled: false, selection: 0 } as any;
    };
    MessageFormData.prototype.show = async () => ({ canceled: true, cancelationReason: "UserClosed" } as any);
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 50,
      onBuyTickets: async () => {
        buyCalls++;
        return { success: true };
      },
    });
    assert.equal(closedActionShows, 1);
    assert.equal(buyCalls, 0);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 3. UserBusy on confirmation exits immediately without calling onBuyTickets
    let busyActionShows = 0;
    ActionFormData.prototype.show = async () => {
      busyActionShows++;
      return { canceled: false, selection: 0 } as any;
    };
    MessageFormData.prototype.show = async () => ({ canceled: true, cancelationReason: "UserBusy" } as any);
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 50,
      onBuyTickets: async () => {
        buyCalls++;
        return { success: true };
      },
    });
    assert.equal(busyActionShows, 1);
    assert.equal(buyCalls, 0);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 4. Superseded session during confirmation does not call onBuyTickets or release replacement session
    MessageFormData.prototype.show = async () => {
      SessionManager.release(player as any);
      SessionManager.acquire(player as any, "replacement_menu");
      return { canceled: false, selection: 0 } as any;
    };
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 50,
      onBuyTickets: async () => {
        buyCalls++;
        return { success: true };
      },
    });
    assert.equal(buyCalls, 0);
    assert.equal(SessionManager.isBusy(player as any), true);
    SessionManager.release(player as any);

    // 5. Player invalidated during confirmation does not call onBuyTickets
    MessageFormData.prototype.show = async () => {
      player.isValid = false;
      return { canceled: false, selection: 0 } as any;
    };
    await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 50,
      onBuyTickets: async () => {
        buyCalls++;
        return { success: true };
      },
    });
    assert.equal(buyCalls, 0);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("openMegaLotteryMenu My entries and Rules & refunds use explicit Back and close cleanly", async () => {
  const player = new MockPlayer("mega-submenus", "MegaNav", false);
  const origAction = ActionFormData.prototype.show;

  const screens: { title: string; body: string; buttons: { text: string; icon?: string }[] }[] = [];
  let step = 0;

  ActionFormData.prototype.show = async function () {
    step++;
    screens.push({
      title: (this as any).titleText || "",
      body: (this as any).bodyText || "",
      buttons: ((this as any).buttons || []).map((b: any) => ({ text: b.text, icon: b.icon })),
    });
    // Step 1: Main -> select My entries (idx 2 when 2 tickets available)
    // Step 2: My entries -> select Back (idx 0)
    // Step 3: Main -> select Rules & refunds (idx 3)
    // Step 4: Rules & refunds -> select Back (idx 0)
    // Step 5: Main -> select Close (idx 4)
    const picks = [2, 0, 3, 0, 4];
    return { canceled: false, selection: picks[step - 1] } as any;
  };

  try {
    await openMegaLotteryMenu(player as any, {
      roundState: {
        roundId: "mega-2026-10-24",
        status: "OPEN",
        distinctBuyerCount: 1,
        accountTicketCounts: {},
      } as any,
      userTickets: 1,
      playerBalance: 50,
    });

    assert.equal(screens.length, 5);
    assert.equal(screens[0].title, "Saturday Mega Lottery");
    assert.equal(screens[1].title, "Mega Lottery · My entries");
    assert.ok(screens[1].body.includes("Round: mega-2026-10-24"));
    assert.ok(screens[1].body.includes("Your entries: 1/3 (10 coins)"));
    assert.deepEqual(screens[1].buttons, [{ text: "Back", icon: "textures/ui/arrow_left" }]);

    assert.equal(screens[2].title, "Saturday Mega Lottery");
    assert.equal(screens[3].title, "Mega Lottery · Rules & refunds");
    assert.ok(screens[3].body.includes("Schedule (America/Chicago)"));
    assert.ok(screens[3].body.includes(`Sales open Sunday 00:00 (once ${MEGA_PRIZE_COINS}c prize is reserved) and close Saturday 21:59:59.`));
    assert.ok(screens[3].body.includes("Saturday 22:00 Chicago"));
    assert.ok(screens[3].body.includes(`${MEGA_TICKET_PRICE_COINS} coins per ticket · max ${MEGA_MAX_TICKETS_PER_ACCOUNT} tickets per round.`));
    assert.ok(screens[3].body.includes(`Needs at least ${MEGA_QUORUM_ACCOUNTS} distinct buyers.`));
    assert.ok(screens[3].body.includes("100% refund (no rollover)"));
    assert.ok(screens[3].body.includes("credit automatically to your bank account"));
    assert.ok(screens[3].body.includes("Daily Lottery → Last draw"));
    assert.deepEqual(screens[3].buttons, [{ text: "Back", icon: "textures/ui/arrow_left" }]);
    assert.equal(buildMegaRulesLines().join("\n").includes("Saturday 22:00 Chicago"), true);

    assert.equal(screens[4].title, "Saturday Mega Lottery");
    assert.equal(SessionManager.isBusy(player as any), false);

    // Inside openMegaLotteryMenu with exit:'back' (from Daily), Rules Back returns to ticket choices (not Daily),
    // and native X on Rules closes completely without returning or buying.
    screens.length = 0;
    step = 0;
    let megaBought = 0;
    ActionFormData.prototype.show = async function () {
      step++;
      screens.push({
        title: (this as any).titleText || "",
        body: (this as any).bodyText || "",
        buttons: ((this as any).buttons || []).map((b: any) => ({ text: b.text, icon: b.icon })),
      });
      if (step === 1) return { canceled: false, selection: (this as any).buttons.findIndex((b: any) => b.text.startsWith("Rules & refunds")) } as any;
      if (step === 2) return { canceled: false, selection: 0 } as any; // Back to ticket choices
      return { canceled: false, selection: (this as any).buttons.length - 1 } as any; // Back to Daily
    };
    const navBackToParent = await openMegaLotteryMenu(player as any, {
      userTickets: 0,
      playerBalance: 50,
      exit: "back",
      onBuyTickets: async () => {
        megaBought++;
        return { success: true };
      },
    });
    assert.equal(navBackToParent, "back");
    assert.deepEqual(
      screens.map((s) => s.title),
      ["Saturday Mega Lottery", "Mega Lottery · Rules & refunds", "Saturday Mega Lottery"]
    );
    assert.equal(megaBought, 0);

    screens.length = 0;
    step = 0;
    ActionFormData.prototype.show = async function () {
      step++;
      screens.push({
        title: (this as any).titleText || "",
        body: (this as any).bodyText || "",
        buttons: ((this as any).buttons || []).map((b: any) => ({ text: b.text, icon: b.icon })),
      });
      if (step === 1) return { canceled: false, selection: (this as any).buttons.findIndex((b: any) => b.text.startsWith("Rules & refunds")) } as any;
      return { canceled: true, cancelationReason: "UserClosed" } as any;
    };
    assert.equal(
      await openMegaLotteryMenu(player as any, {
        userTickets: 0,
        playerBalance: 50,
        exit: "back",
        onBuyTickets: async () => {
          megaBought++;
          return { success: true };
        },
      }),
      "closed"
    );
    assert.equal(screens.length, 2);
    assert.equal(megaBought, 0);

    // Direct openMegaLotteryRulesView Back returns to openMegaLotteryMenu, while native X closes cleanly
    screens.length = 0;
    step = 0;
    ActionFormData.prototype.show = async function () {
      step++;
      screens.push({
        title: (this as any).titleText || "",
        body: (this as any).bodyText || "",
        buttons: ((this as any).buttons || []).map((b: any) => ({ text: b.text, icon: b.icon })),
      });
      if (step === 1) return { canceled: false, selection: 0 } as any; // Back
      return { canceled: true } as any; // Close main menu
    };
    await openMegaLotteryRulesView(player as any, { userTickets: 0, playerBalance: 20 });
    assert.equal(screens.length, 2);
    assert.equal(screens[0].title, "Mega Lottery · Rules & refunds");
    assert.equal(screens[1].title, "Saturday Mega Lottery");
    assert.equal(SessionManager.isBusy(player as any), false);

    screens.length = 0;
    ActionFormData.prototype.show = async function () {
      screens.push({
        title: (this as any).titleText || "",
        body: (this as any).bodyText || "",
        buttons: ((this as any).buttons || []).map((b: any) => ({ text: b.text, icon: b.icon })),
      });
      return { canceled: true, cancelationReason: "UserClosed" } as any;
    };
    await openMegaLotteryRulesView(player as any, { userTickets: 0, playerBalance: 20 });
    assert.equal(screens.length, 1);
    assert.equal(screens[0].title, "Mega Lottery · Rules & refunds");
    assert.equal(SessionManager.isBusy(player as any), false);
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

test('economics Back retains authorized queue callback and balance context, while native X closes cleanly',async()=>{
 const player=new MockPlayer('economics-back','Fighter'),old=ActionFormData.prototype.show,oldMsg=MessageFormData.prototype.show;let step=0,queued=0,backs=0;
 const titles:string[]=[];
 const buttonsPerScreen:string[][]=[];
 try{
  ActionFormData.prototype.show=async function(){
   step++;
   titles.push((this as any).titleText||'');
   buttonsPerScreen.push(((this as any).buttons||[]).map((b:any)=>b.text));
   return {canceled:false,selection:step===1?3:0} as any;
  };
  MessageFormData.prototype.show=async function(){return {canceled:false,selection:0} as any;};
  await openColosseumMainMenu(player as any,{balance:100,exit:'back',onBack:()=>{backs++;},onQueue:async(mode,stake)=>{assert.equal(mode,'1v1');assert.equal(stake,10);queued++;}});
  assert.deepEqual(titles,['Imperial Colosseum','Colosseum · Stakes & purses','Imperial Colosseum']);
  assert.deepEqual(buttonsPerScreen[1],['Back']);
  assert.equal(queued,1);assert.equal(backs,0);assert.equal(player.messagesSent.some(m=>m.includes('offline')),false);

  // Native X on Colosseum · Stakes & purses must NOT reopen Imperial Colosseum or trigger onQueue/onBack
  titles.length=0;step=0;queued=0;backs=0;
  ActionFormData.prototype.show=async function(){
   step++;
   titles.push((this as any).titleText||'');
   if(step===1)return {canceled:false,selection:3} as any;
   return {canceled:true,cancelationReason:'UserClosed'} as any;
  };
  await openColosseumMainMenu(player as any,{balance:100,exit:'back',onBack:()=>{backs++;},onQueue:async()=>{queued++;}});
  assert.deepEqual(titles,['Imperial Colosseum','Colosseum · Stakes & purses']);
  assert.equal(queued,0);assert.equal(backs,0);
  assert.equal(SessionManager.isBusy(player as any),false);
 }finally{ActionFormData.prototype.show=old;MessageFormData.prototype.show=oldMsg;SessionManager.release(player as any);}
});

test("Colosseum per-player fee, rules copy, and Elo preview honor exact math without speculative rank/balance", async () => {
  assert.equal(formatPerPlayerFeeCoins("1v1", 5), "0.5");
  assert.equal(formatPerPlayerFeeCoins("1v1", 10), "1");
  assert.equal(formatPerPlayerFeeCoins("1v1", 25), "2.5");
  assert.equal(formatPerPlayerFeeCoins("2v2", 5), "0.5");
  assert.equal(formatPerPlayerFeeCoins("2v2", 10), "1");
  assert.equal(formatPerPlayerFeeCoins("2v2", 25), "2.5");

  const unknownEloLine = buildRankedEloPreviewLine(undefined, undefined);
  assert.ok(unknownEloLine.includes("Your Elo: Unavailable"));
  assert.ok(unknownEloLine.includes("Equal-rating example (1000 vs 1000): Win +16 / Loss -16"));

  const knownOpponentLine = buildRankedEloPreviewLine(1000, 1200, "Rival");
  assert.ok(knownOpponentLine.includes("your 1000 vs Rival 1200"));
  assert.ok(knownOpponentLine.includes("Win +24 (1024)"));
  assert.ok(knownOpponentLine.includes("Loss -8 (992)"));

  const quoteSpec = buildRankedQuoteConfirmSpec({
    mode: "1v1",
    stakeTier: 5,
    balance: 20,
    viewerElo: 1000,
  });
  const quoteText = quoteSpec.lines.join("\n");
  assert.ok(quoteText.includes("Stake: 5 coins"));
  assert.ok(quoteText.includes("Available balance: 20 coins"));
  assert.ok(quoteText.includes("Remaining after stake: 15 coins"));
  assert.ok(quoteText.includes("Per-player fee: 0.5c"));
  assert.ok(quoteText.includes("no separate debit"));
  assert.ok(quoteText.includes("Winner payout: 9 coins"));
  assert.ok(quoteText.includes("Timeout (5:00 / 5 min): draw with 100% stake refund"));

  // Economics view includes sourced stake tiers, per-player fees, solo-clutch, free modes, and 5:00 timeout draw rule
  const player = new MockPlayer("econ-copy", "Reader", false);
  const origAction = ActionFormData.prototype.show;
  let econTitle = "";
  let econBody = "";
  let econButtons: string[] = [];
  ActionFormData.prototype.show = async function () {
    econTitle = (this as any).titleText || "";
    econBody = (this as any).bodyText || "";
    econButtons = ((this as any).buttons || []).map((b: any) => b.text);
    return { canceled: true } as any;
  };
  try {
    await openColosseumEconomicsView(player as any);
    assert.equal(econTitle, "Colosseum · Stakes & purses");
    assert.deepEqual(econButtons, ["Back"]);
    assert.equal(econBody, buildColosseumEconomicsBody());
    for (const stake of VALID_STAKE_TIERS) {
      const e1 = getWagerEconomics("1v1", stake);
      const e2 = getWagerEconomics("2v2", stake);
      const fee1 = formatPerPlayerFeeCoins("1v1", stake);
      const fee2 = formatPerPlayerFeeCoins("2v2", stake);
      assert.ok(econBody.includes(`${stake}c stake: ${e1.totalPot}c pot · ${e1.houseFee}c fee (${fee1}c/player) · Winner ${e1.normalPerWinnerPayout}c`));
      assert.ok(econBody.includes(`${stake}c stake: ${e2.totalPot}c pot · ${e2.houseFee}c fee (${fee2}c/player) · Team ${e2.netPurse}c (${e2.normalPerWinnerPayout}c each)`));
    }
    assert.ok(econBody.includes(`full ${100 - HOUSE_FEE_PERCENT}% team purse (18c/36c/90c; normal +Elo)`));
    assert.ok(econBody.includes("disconnects while alive"));
    assert.ok(econBody.includes("knocked out before disconnecting keeps their share"));
    assert.ok(econBody.includes("Casual 1v1, Casual 2v2, and FFA Practice are free: 0c stake, 0 fee, no coin payouts, and 0 Elo change."));
    assert.ok(econBody.includes("5-minute (5:00) timeout is a draw"));
    assert.ok(econBody.includes("100% stake refund, 0 fee, 0 Elo"));
    assert.ok(econBody.includes("Unfilled 60-second lobbies"));
    assert.ok(econBody.includes(`starts at ${STARTING_GLORY_ELO}, floor ${GLORY_ELO_FLOOR}, K=${GLORY_ELO_K_FACTOR}`));
    assert.ok(econBody.includes("no extra debit"));
    assert.ok(econBody.includes(COLOSSEUM_RULES_DISCLAIMER));
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openColosseumMainMenu ranked join rejects Cancel, UserBusy, stale session, insufficient balance, and stale quote without committing", async () => {
  const player = new MockPlayer("ranked-guards", "GuardTester", false);
  const origAction = ActionFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;
  let queued = 0;

  try {
    // 1. Explicit Cancel on quote confirmation restores Imperial Colosseum in same session without queueing
    let cancelActionStep = 0;
    const cancelScreens: string[] = [];
    const cancelTokens: Array<number | undefined> = [];
    let cancelConfirmForm: { title?: string; btn1?: string; btn2?: string } | undefined;
    ActionFormData.prototype.show = async function () {
      cancelActionStep++;
      cancelScreens.push((this as any).titleText || "");
      cancelTokens.push(SessionManager.token(player as any));
      if (cancelActionStep === 1) return { canceled: false, selection: 0 } as any;
      return { canceled: false, selection: ((this as any).buttons || []).length - 1 } as any; // Close
    };
    MessageFormData.prototype.show = async function () {
      cancelConfirmForm = { title: (this as any).titleText, btn1: (this as any).btn1, btn2: (this as any).btn2 };
      return { canceled: false, selection: 1 } as any;
    };
    await openColosseumMainMenu(player as any, {
      balance: 50,
      viewer: { elo: 1050, wins: 3, losses: 1, draws: 0 },
      onQueue: () => { queued++; },
    });
    assert.deepEqual(cancelScreens, ["Imperial Colosseum", "Imperial Colosseum"]);
    assert.ok(cancelTokens[0] !== undefined && cancelTokens[1] === cancelTokens[0]);
    assert.deepEqual(cancelConfirmForm, {
      title: "Colosseum · Confirm Ranked 1v1",
      btn1: "Stake 10c & join 1v1",
      btn2: "Cancel",
    });
    assert.equal(queued, 0);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 1b. Native X (UserClosed) on quote confirmation exits immediately without reopening parent or triggering onBack
    let closedActionShows = 0;
    let backs = 0;
    ActionFormData.prototype.show = async () => {
      closedActionShows++;
      return { canceled: false, selection: 0 } as any;
    };
    MessageFormData.prototype.show = async () => ({ canceled: true, cancelationReason: "UserClosed" } as any);
    await openColosseumMainMenu(player as any, {
      balance: 50,
      exit: "back",
      onBack: () => { backs++; },
      onQueue: () => { queued++; },
    });
    assert.equal(closedActionShows, 1);
    assert.equal(backs, 0);
    assert.equal(queued, 0);
    assert.equal(SessionManager.isBusy(player as any), false);

    // 2. UserBusy on quote confirmation exits immediately without reopening parent
    let busyActionShows = 0;
    ActionFormData.prototype.show = async () => {
      busyActionShows++;
      return { canceled: false, selection: 0 } as any;
    };
    MessageFormData.prototype.show = async () => ({ canceled: true, cancelationReason: "UserBusy" } as any);
    await openColosseumMainMenu(player as any, {
      balance: 50,
      onQueue: () => { queued++; },
    });
    assert.equal(busyActionShows, 1);
    assert.equal(queued, 0);

    // 3. Stale session superseded during quote confirmation (does not commit or release replacement)
    ActionFormData.prototype.show = async () => ({ canceled: false, selection: 0 } as any);
    MessageFormData.prototype.show = async () => {
      SessionManager.release(player as any);
      SessionManager.acquire(player as any, "replacement");
      return { canceled: false, selection: 0 } as any;
    };
    await openColosseumMainMenu(player as any, {
      balance: 50,
      onQueue: () => { queued++; },
    });
    assert.equal(queued, 0);
    assert.equal(SessionManager.isBusy(player as any), true);
    SessionManager.release(player as any);

    // 4. Insufficient balance blocks before quote commit
    let confirmShown = false;
    MessageFormData.prototype.show = async () => {
      confirmShown = true;
      return { canceled: false, selection: 0 } as any;
    };
    player.messagesSent.length = 0;
    await openColosseumMainMenu(player as any, {
      balance: 5,
      onQueue: () => { queued++; },
    });
    assert.equal(confirmShown, false);
    assert.equal(queued, 0);
    assert.ok(player.messagesSent.some((m) => m.includes("Insufficient available balance")));

    // 5. Stale quote (balance changes between initial quote and post-confirm recheck) blocks commit
    let quoteCalls = 0;
    player.messagesSent.length = 0;
    MessageFormData.prototype.show = async () => ({ canceled: false, selection: 0 } as any);
    await openColosseumMainMenu(player as any, {
      balance: 50,
      quote: (mode, stakeTier) => {
        quoteCalls++;
        return {
          mode,
          stakeTier,
          balance: quoteCalls === 1 ? 50 : 30,
          available: true,
          viewerElo: 1050,
        };
      },
      onQueue: () => { queued++; },
    });
    assert.equal(quoteCalls, 2);
    assert.equal(queued, 0);
    assert.ok(player.messagesSent.some((m) => m.includes("Match quote changed while confirming")));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});

test("openColosseumMainMenu auditedResults renders real results or honest empty copy with Back", async () => {
  const player = new MockPlayer("results-viewer", "ResultsViewer", false);
  const origAction = ActionFormData.prototype.show;

  const bodies: string[] = [];
  let step = 0;
  ActionFormData.prototype.show = async function () {
    step++;
    bodies.push((this as any).bodyText || "");
    if (step === 1) {
      const idx = ((this as any).buttons || []).findIndex((b: any) => b.text.startsWith("Recent results"));
      return { canceled: false, selection: idx } as any;
    }
    if (step === 2) {
      return { canceled: false, selection: 0 } as any; // Back from results
    }
    return { canceled: true } as any;
  };

  try {
    await openColosseumMainMenu(player as any, {
      balance: 40,
      viewer: { elo: 1120, wins: 5, losses: 2, draws: 1 },
      auditedResults: [],
    });
    assert.equal(bodies.length, 3);
    assert.ok(bodies[0].includes("Glory Elo: §61120"));
    assert.ok(bodies[0].includes("5W"));
    assert.ok(bodies[0].includes("2L"));
    assert.ok(bodies[0].includes("1D"));
    assert.ok(bodies[1].includes("No audited Colosseum match results are available yet"));
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    SessionManager.release(player as any);
  }
});

test("openMegaLotteryMenu returns 'back' only on explicit Back and 'closed' on Close, X, Cancel, or purchase", async () => {
  const player = new MockPlayer("mega-nav-result", "MegaNavResult", false);
  const origAction = ActionFormData.prototype.show;
  const origMessage = MessageFormData.prototype.show;

  try {
    // 1. exit: "back" + Back button -> "back"
    ActionFormData.prototype.show = async function () {
      return { canceled: false, selection: (this as any).buttons.length - 1 } as any;
    };
    assert.equal(await openMegaLotteryMenu(player as any, { userTickets: 0, playerBalance: 50, exit: "back" }), "back");

    // 2. exit: "close" + Close button -> "closed"
    assert.equal(await openMegaLotteryMenu(player as any, { userTickets: 0, playerBalance: 50, exit: "close" }), "closed");

    // 3. exit: "back" + X/UserClosed -> "closed"
    ActionFormData.prototype.show = async () => ({ canceled: true, cancelationReason: "UserClosed" } as any);
    assert.equal(await openMegaLotteryMenu(player as any, { userTickets: 0, playerBalance: 50, exit: "back" }), "closed");

    // 4. exit: "back" + X inside My entries -> "closed"
    let step = 0;
    ActionFormData.prototype.show = async function () {
      step++;
      if (step === 1) return { canceled: false, selection: (this as any).buttons.findIndex((b: any) => b.text.startsWith("My entries")) } as any;
      return { canceled: true, cancelationReason: "UserClosed" } as any;
    };
    assert.equal(await openMegaLotteryMenu(player as any, { userTickets: 0, playerBalance: 50, exit: "back" }), "closed");

    // 5. exit: "back" + native X on confirm -> "closed" (does not reopen ticket choice)
    let xConfirmActionShows = 0;
    ActionFormData.prototype.show = async () => {
      xConfirmActionShows++;
      return { canceled: false, selection: 0 } as any;
    };
    MessageFormData.prototype.show = async () => ({ canceled: true, cancelationReason: "UserClosed" } as any);
    assert.equal(await openMegaLotteryMenu(player as any, { userTickets: 0, playerBalance: 50, exit: "back" }), "closed");
    assert.equal(xConfirmActionShows, 1);

    // 5b. exit: "back" + explicit Cancel on confirm -> returns to ticket choice -> Back -> "back" without mutation
    let cancelStep = 0;
    const cancelBought: number[] = [];
    ActionFormData.prototype.show = async function () {
      cancelStep++;
      if (cancelStep === 1) return { canceled: false, selection: 0 } as any; // 1 ticket
      return { canceled: false, selection: (this as any).buttons.length - 1 } as any; // Back
    };
    MessageFormData.prototype.show = async () => ({ canceled: false, selection: 1 } as any); // explicit Cancel
    assert.equal(
      await openMegaLotteryMenu(player as any, {
        userTickets: 0,
        playerBalance: 50,
        exit: "back",
        onBuyTickets: async (count) => {
          cancelBought.push(count);
          return { success: true };
        },
      }),
      "back"
    );
    assert.equal(cancelStep, 2);
    assert.deepEqual(cancelBought, []);

    // 5c. exit: "close" + explicit Cancel on confirm -> returns to ticket choice -> re-pick 2 tickets -> confirm -> purchases once
    cancelStep = 0;
    let confirmStep = 0;
    const pickedCounts: number[] = [];
    ActionFormData.prototype.show = async () => {
      cancelStep++;
      return { canceled: false, selection: cancelStep === 1 ? 0 : 1 } as any; // 1 ticket, then 2 tickets
    };
    MessageFormData.prototype.show = async () => {
      confirmStep++;
      return { canceled: false, selection: confirmStep === 1 ? 1 : 0 } as any; // Cancel, then Confirm
    };
    assert.equal(
      await openMegaLotteryMenu(player as any, {
        userTickets: 0,
        playerBalance: 50,
        exit: "close",
        onBuyTickets: async (count) => {
          pickedCounts.push(count);
          return { success: true };
        },
      }),
      "closed"
    );
    assert.equal(cancelStep, 2);
    assert.equal(confirmStep, 2);
    assert.deepEqual(pickedCounts, [2]);

    // 6. exit: "back" + confirmed purchase -> "closed"
    let bought = 0;
    ActionFormData.prototype.show = async () => ({ canceled: false, selection: 0 } as any);
    MessageFormData.prototype.show = async () => ({ canceled: false, selection: 0 } as any);
    assert.equal(
      await openMegaLotteryMenu(player as any, {
        userTickets: 0,
        playerBalance: 50,
        exit: "back",
        onBuyTickets: async (count) => {
          bought += count;
          return { success: true };
        },
      }),
      "closed"
    );
    assert.equal(bought, 1);
    assert.equal(SessionManager.isBusy(player as any), false);
  } finally {
    ActionFormData.prototype.show = origAction;
    MessageFormData.prototype.show = origMessage;
    SessionManager.release(player as any);
  }
});
