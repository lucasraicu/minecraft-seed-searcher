import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chicagoCivilToUtcEpoch } from '../../src/core/lottery_schedule.js';
import {
  TOWN_ARENA_PARTICIPANT_CUE,
  TOWN_QUIET_WARNING_CHIME,
  TOWN_REWARD_CHIME,
  TOWN_UNLOCK_CHIME,
  formatBountyClaimNotice,
  formatBountyExpiryNotice,
  formatBountyPostedNotice,
  formatColosseumCancelledNotice,
  formatColosseumCheckpointNotice,
  formatColosseumLiveNotice,
  formatColosseumLobbyOpenedNotice,
  formatColosseumResultNotice,
  formatCrownOutbidNotice,
  formatCrownOutcomeNotice,
  formatDailyOutcomeNotice,
  formatDeadlineReminderNotice,
  formatEveningTransitionNotice,
  formatMegaOutcomeNotice,
  formatPhoenixStatusNotice,
  formatSaturdayStandingsNotice,
  formatStreakMilestoneNotice,
  formatTownChicagoTime,
  sanitizeTownPlayerName,
  type TownNoticePacket,
} from '../../src/gameplay/town_notice_formatters.js';

const FORBIDDEN_SHORTCUTS = /!(?:daily|lottery|mega|bounty|bounties|arena|colosseum|slayer|glory|teams|team|crowns|rules|help|bank|bal|rich|auction)\b|\/economy:/i;
const BARE_CHARACTER_NOUNS = /(?:Speak to|visit|talk to|choose at)\s+(?:the\s+)?(?:Lottery & Auctions|Bounties|Colosseum Attendant)\b(?!\s+NPC\b)/i;

function assertTownNoticeInvariants(packet: TownNoticePacket): void {
  assert.ok(packet.dedupeKey.length > 0, 'dedupeKey must be non-empty');
  for (const msg of packet.messages) {
    assert.equal(FORBIDDEN_SHORTCUTS.test(msg.text), false, `Unexpected command shortcut in: ${msg.text}`);
    assert.equal(BARE_CHARACTER_NOUNS.test(msg.text), false, `NPC suffix missing in: ${msg.text}`);
    assert.equal(msg.text.includes('**'), false, `Markdown bold markers should not appear in chat: ${msg.text}`);
    if (msg.audience === 'PRIVATE') {
      assert.ok(msg.recipientAccountId && msg.recipientAccountId.length > 0, 'Private notice requires recipientAccountId');
    } else {
      assert.equal(msg.recipientAccountId, undefined, 'Public notice must not set recipientAccountId');
    }
    if (msg.role === 'INFO_LINE') {
      assert.equal(msg.sound, undefined, 'Info line must never have a separate sound');
    }
    if (msg.sound) {
      assert.ok(msg.sound.volume > 0 && msg.sound.volume <= 0.5, `Sound volume should stay restrained: ${msg.sound.volume}`);
    }
  }
}

test('sanitizes player names and formats Chicago CST/CDT times without Intl', () => {
  assert.equal(sanitizeTownPlayerName('§c§l/give @a "Bob";<>`$\nTest'), 'give a Bob Test');
  assert.equal(sanitizeTownPlayerName('§g§k   \r\n  '), 'Unknown');
  // Surrogate pair preservation near maxLength
  const emojiName = 'Alex😀Smith';
  const truncated = sanitizeTownPlayerName(emojiName, 5);
  assert.equal(truncated, 'Alex');

  const winterCutoff = chicagoCivilToUtcEpoch(2026, 1, 15, 22, 0).epochMs;
  const summerCutoff = chicagoCivilToUtcEpoch(2026, 7, 15, 21, 30).epochMs;
  const midnightNextDay = chicagoCivilToUtcEpoch(2026, 7, 16, 0, 0).epochMs;
  assert.equal(formatTownChicagoTime(winterCutoff), '10:00 p.m. Chicago');
  assert.equal(formatTownChicagoTime(summerCutoff), '9:30 p.m. Chicago');
  assert.equal(formatTownChicagoTime(midnightNextDay, summerCutoff), 'midnight Chicago');
});

test('deadline reminders combine simultaneous services, respect Mega funding, separate legacy Crown settle, and chime once at 1 min', () => {
  const cutoff = chicagoCivilToUtcEpoch(2026, 10, 29, 22, 0).epochMs;
  const legacyClose = chicagoCivilToUtcEpoch(2026, 10, 29, 21, 30).epochMs;

  // Simultaneous Daily + funded Mega + v3 Crown at 15 min -> silent, combined
  const combined15 = formatDeadlineReminderNotice({
    window: '15_MIN',
    nowMs: cutoff - 15 * 60_000,
    deadlineAtMs: cutoff,
    daily: { open: true, round: 14, closesAtMs: cutoff },
    mega: { open: true, funded: true, roundId: 'mega-2026-10-31', closesAtMs: cutoff },
    crown: { open: true, auctionId: 'crown:cal:3', day: 3, closesAtMs: cutoff, settlesAtMs: cutoff },
    competitive: { enabled: true, wildernessPeaceAtMs: cutoff },
  });
  assertTownNoticeInvariants(combined15);
  assert.equal(combined15.messages.length, 1);
  assert.ok(combined15.messages[0].text.startsWith('§6[Gazebo]§r'));
  assert.match(combined15.messages[0].text, /Daily Lottery, Mega Lottery, and Crown bidding close at 10:00 p\.m\. Chicago in 15 min/);
  assert.match(combined15.messages[0].text, /Lottery & Auctions NPC in the gazebo for tickets or bids/);
  assert.equal(combined15.messages[0].sound, undefined);

  // Unfunded Mega must be omitted
  const unfundedMegaExcluded = formatDeadlineReminderNotice({
    window: '15_MIN',
    nowMs: cutoff - 15 * 60_000,
    deadlineAtMs: cutoff,
    daily: { open: true, round: 14, closesAtMs: cutoff },
    mega: { open: true, funded: false, roundId: 'mega-2026-10-31', closesAtMs: cutoff },
  });
  assertTownNoticeInvariants(unfundedMegaExcluded);
  assert.equal(unfundedMegaExcluded.messages[0].text.includes('Mega Lottery'), false);
  assert.match(unfundedMegaExcluded.messages[0].text, /for tickets\.$/);

  // Legacy Crown 9:30 p.m. close with separate 10:00 p.m. settle at 1 min -> single quiet chime
  const legacy1 = formatDeadlineReminderNotice({
    window: '1_MIN',
    nowMs: legacyClose - 60_000,
    deadlineAtMs: legacyClose,
    crown: { open: true, auctionId: 'crown:cal:1', day: 1, closesAtMs: legacyClose, settlesAtMs: cutoff },
  });
  assertTownNoticeInvariants(legacy1);
  assert.match(legacy1.messages[0].text, /Crown bidding closes at 9:30 p\.m\. Chicago in 1 min \(settlement at 10:00 p\.m\. Chicago\)/);
  assert.match(legacy1.messages[0].text, /for bids\.$/);
  assert.deepEqual(legacy1.messages[0].sound, TOWN_QUIET_WARNING_CHIME);

  // Combined 1-min warning with Competitive 10:00 p.m. wilderness peace -> single quiet chime
  const peaceCombined1 = formatDeadlineReminderNotice({
    window: '1_MIN',
    nowMs: cutoff - 60_000,
    deadlineAtMs: cutoff,
    daily: { open: true, round: 14, closesAtMs: cutoff },
    crown: { open: true, auctionId: 'crown:cal:4', day: 4, closesAtMs: cutoff, settlesAtMs: cutoff },
    competitive: { enabled: true, wildernessPeaceAtMs: cutoff },
  });
  assertTownNoticeInvariants(peaceCombined1);
  assert.match(peaceCombined1.messages[0].text, /and wilderness peace begins\./);
  assert.deepEqual(peaceCombined1.messages[0].sound, TOWN_QUIET_WARNING_CHIME);
});

test('evening transitions cover 9:45 warning, 10:00 green wilderness peace, combined cutoff headline, and midnight reopen', () => {
  const dateKey = '2026-10-31';
  const peaceAtMs = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0).epochMs;
  const resumesAtMs = chicagoCivilToUtcEpoch(2026, 11, 1, 0, 0).epochMs;

  const warn945 = formatEveningTransitionNotice({
    kind: 'HUNT_PAUSED_945',
    dateKey,
    peaceAtMs,
    resumesAtMs,
    saturday: true,
    weeklyActive: true,
  });
  assertTownNoticeInvariants(warn945);
  assert.match(warn945.messages[0].text, /Bounties and Rampage tracking pause until midnight Chicago/);
  assert.match(warn945.messages[0].text, /Team rosters are locked until verified Saturday freeze/);

  const peace1000 = formatEveningTransitionNotice({
    kind: 'WILDERNESS_PEACE_1000',
    dateKey,
    resumesAtMs,
  });
  assertTownNoticeInvariants(peace1000);
  assert.equal(
    peace1000.messages[0].text,
    '§a[Wilderness]§r Wilderness peace is active until midnight Chicago. Colosseum matches can continue.'
  );

  const combined1000 = formatEveningTransitionNotice({
    kind: 'WILDERNESS_PEACE_1000',
    dateKey,
    resumesAtMs,
    coincidedCutoffs: ['DAILY', 'CROWN'],
  });
  assertTownNoticeInvariants(combined1000);
  assert.match(combined1000.messages[0].text, /^§a\[Wilderness\]§r Daily Lottery and Crown bidding closed; wilderness peace is active until midnight Chicago/);

  const reopen = formatEveningTransitionNotice({
    kind: 'WILDERNESS_REOPEN_0000',
    dateKey: '2026-11-01',
    competitive: true,
    dailyReopens: true,
    megaOpens: true,
    crownDay: 5,
    crownLotName: 'Sniper Bow',
  });
  assertTownNoticeInvariants(reopen);
  assert.match(reopen.messages[0].text, /Wilderness PvP and unexpired bounty hunts have resumed/);
  assert.match(reopen.messages[0].text, /Lottery & Auctions NPC in the gazebo/);
});

test('lottery and crown outcomes report truthful pending capacity, private collection prompt, legacy close, and private outbid', () => {
  const nextDraw = chicagoCivilToUtcEpoch(2026, 10, 30, 22, 0).epochMs;

  const dailyWonPartial = formatDailyOutcomeNotice({
    outcome: 'WON',
    round: 9,
    winnerAccountId: 'acc_alice',
    winnerName: '§bAlice/Admin',
    prizeCoins: 100,
    paidCoins: 40,
    pendingCoins: 60,
  });
  assertTownNoticeInvariants(dailyWonPartial);
  assert.equal(dailyWonPartial.messages[0].audience, 'PRIVATE');
  assert.match(dailyWonPartial.messages[0].text, /40 coins credited; 60 coins protected pending account capacity/);
  assert.equal(dailyWonPartial.messages[1].audience, 'PUBLIC');
  assert.match(dailyWonPartial.messages[1].text, /AliceAdmin won 100 coins in Daily Round #9/);
  assert.deepEqual(dailyWonPartial.messages[1].sound, TOWN_REWARD_CHIME);

  const dailyRollover = formatDailyOutcomeNotice({
    outcome: 'ROLLOVER',
    round: 10,
    potCoins: 85,
    reason: 'NO_QUORUM',
    nextDrawAtMs: nextDraw,
    nowMs: nextDraw - 86_400_000,
  });
  assertTownNoticeInvariants(dailyRollover);
  assert.match(dailyRollover.messages[0].text, /rolled over \(not enough distinct buyers\); 85 coins carry forward/);

  const megaCancelled = formatMegaOutcomeNotice({
    outcome: 'CANCELLED_REFUND',
    roundId: 'mega-2026-10-31',
    reason: 'NO_QUORUM',
    buyerCount: 2,
    quorumRequired: 3,
    refundedBuyers: [
      { accountId: 'acc_bob', refundCoins: 30, paidCoins: 10, pendingCoins: 20 },
    ],
  });
  assertTownNoticeInvariants(megaCancelled);
  assert.equal(megaCancelled.messages[0].audience, 'PRIVATE');
  assert.match(megaCancelled.messages[0].text, /10 coins credited; 20 coins protected pending account capacity/);
  assert.match(megaCancelled.messages[1].text, /2\/3 distinct buyers/);

  const megaSkipped = formatMegaOutcomeNotice({
    outcome: 'SKIPPED_UNFUNDED',
    roundId: 'mega-2026-10-31',
    requiredCoins: 200,
    availableCoins: 120,
  });
  assertTownNoticeInvariants(megaSkipped);
  assert.match(megaSkipped.messages[0].text, /did not reach 200 coins before the Saturday 12:00 p\.m\. Chicago cutoff/);

  const crownSettled = formatCrownOutcomeNotice({
    outcome: 'SETTLED',
    auctionId: 'crown:cal:2',
    day: 2,
    lotName: 'Master Angler’s Rod',
    winnerAccountId: 'acc_alice',
    winnerName: 'Alice',
    winningBidCoins: 75,
  });
  assertTownNoticeInvariants(crownSettled);
  assert.equal(
    crownSettled.messages[0].text,
    '§6[Crown Auction]§r You won Master Angler’s Rod! Speak to the Lottery & Auctions NPC in the gazebo and choose Open auction, then My auction winnings.'
  );
  assert.match(crownSettled.messages[1].text, /Alice won Day 2 \(Master Angler’s Rod\) for 75 coins/);

  const crownLegacyClose = formatCrownOutcomeNotice({
    outcome: 'BIDDING_CLOSED_AWAITING_SETTLEMENT',
    auctionId: 'crown:cal:1',
    day: 1,
    lotName: 'Diamond Pickaxe',
    currentBidCoins: 40,
    highBidderName: 'Bob',
    settlesAtMs: nextDraw,
  });
  assertTownNoticeInvariants(crownLegacyClose);
  assert.match(crownLegacyClose.messages[0].text, /Bidding closed.*Bob leading at 40 coins\. Settlement runs at 10:00 p\.m\. Chicago/);

  const outbidPending = formatCrownOutbidNotice({
    auctionId: 'crown:cal:2',
    day: 2,
    lotName: 'Master Angler’s Rod',
    outbidAccountId: 'acc_bob',
    previousBidCoins: 50,
    newHighBidCoins: 60,
    escrowDisposition: 'PENDING_CAPACITY',
    refundedCoins: 0,
    pendingCoins: 50,
    closesAtMs: nextDraw,
  });
  assertTownNoticeInvariants(outbidPending);
  assert.equal(outbidPending.messages[0].audience, 'PRIVATE');
  assert.match(outbidPending.messages[0].text, /50 coins are protected pending account capacity/);
  assert.equal(outbidPending.messages[0].sound, undefined);
});

test('streak milestones 3/4/5/7/9/10 and Phoenix cover order, colors, sounds, 100c vs 200c, unfunded, and privacy', () => {
  const s3 = formatStreakMilestoneNotice({ milestone: 3, accountId: 'a1', playerName: '§4Nyx' });
  assertTownNoticeInvariants(s3);
  assert.deepEqual(
    s3.messages.map((m) => [m.audience, m.role]),
    [
      ['PRIVATE', 'PRIVATE_BRIEFING'],
      ['PUBLIC', 'PUBLIC_EVENT'],
      ['PUBLIC', 'INFO_LINE'],
    ]
  );
  assert.ok(s3.messages[0].text.startsWith('§3[Killing Spree]§r'));
  assert.deepEqual(s3.messages[0].sound, TOWN_UNLOCK_CHIME);
  assert.ok(s3.messages[1].text.startsWith('§e[Wilderness]§r Nyx unlocked Wind Trail'));
  assert.equal(s3.messages[1].sound, undefined);
  assert.ok(s3.messages[2].text.startsWith('§7[Power-up Info]'));

  const s4 = formatStreakMilestoneNotice({ milestone: 4, accountId: 'a1' });
  assertTownNoticeInvariants(s4);
  assert.equal(s4.messages[0].text, '§eOne eligible kill from Rampage.');
  assert.equal(s4.messages[0].sound, undefined);

  const resumeMidnight = chicagoCivilToUtcEpoch(2026, 10, 30, 0, 0).epochMs;
  const s5FundedPaused = formatStreakMilestoneNotice({
    milestone: 5,
    accountId: 'a1',
    playerName: 'Nyx',
    civicBountyFunded: true,
    civicBountyCoins: 25,
    huntPaused: true,
    resumesAtMs: resumeMidnight,
    nowMs: resumeMidnight - 60_000,
  });
  assertTownNoticeInvariants(s5FundedPaused);
  assert.match(s5FundedPaused.messages[1].text, /25-coin civic bounty active; hunting resumes at midnight Chicago\. Speak to the Bounties NPC in the gazebo/);

  const s5Unfunded = formatStreakMilestoneNotice({
    milestone: 5,
    accountId: 'a1',
    playerName: 'Nyx',
    civicBountyFunded: false,
    civicBountyCoins: 0,
    huntPaused: false,
  });
  assertTownNoticeInvariants(s5Unfunded);
  assert.equal(s5Unfunded.messages[1].text.includes('civic bounty'), false);

  const s7Unarmed = formatStreakMilestoneNotice({
    milestone: 7,
    accountId: 'a1',
    playerName: 'Nyx',
    phoenixArmed: false,
  });
  assertTownNoticeInvariants(s7Unarmed);
  assert.equal(s7Unarmed.messages[0].text.includes('Phoenix ready'), false);
  assert.equal(s7Unarmed.messages[1].text.includes('Phoenix'), false);
  assert.equal(s7Unarmed.messages[1].text.includes('radar'), false);
  assert.match(s7Unarmed.messages[2].text, /eligible for Phoenix Defiance, which can intercept one fatal hit when armed/);

  const s7Armed = formatStreakMilestoneNotice({
    milestone: 7,
    accountId: 'a1',
    playerName: 'Nyx',
    phoenixArmed: true,
  });
  assertTownNoticeInvariants(s7Armed);
  assert.match(s7Armed.messages[0].text, /Phoenix ready/);
  assert.equal(s7Armed.messages[1].text.includes('Phoenix'), false);

  const phoenixSpent = formatPhoenixStatusNotice({
    status: 'USED',
    accountId: 'a1',
    leaseId: 2,
  });
  assertTownNoticeInvariants(phoenixSpent);
  assert.equal(phoenixSpent.messages[0].audience, 'PRIVATE');
  assert.match(phoenixSpent.messages[0].text, /intercepted a fatal hit.*spent for this streak/);

  const s9 = formatStreakMilestoneNotice({ milestone: 9, accountId: 'a1' });
  assertTownNoticeInvariants(s9);
  assert.equal(s9.messages[0].text, '§6One eligible kill from Ascension.');

  const s10Funded200 = formatStreakMilestoneNotice({
    milestone: 10,
    accountId: 'a1',
    playerName: 'Nyx',
    funded: true,
    treasuryPrizeCoins: 200,
    sweptBountyCoins: 75,
    totalAwardCoins: 275,
    paidCoins: 200,
    pendingCoins: 75,
    bestStreak: 10,
    careerKills: 24,
  });
  assertTownNoticeInvariants(s10Funded200);
  assert.deepEqual(
    s10Funded200.messages.map((m) => [m.audience, m.role]),
    [
      ['PRIVATE', 'PRIVATE_BRIEFING'],
      ['PUBLIC', 'PUBLIC_EVENT'],
      ['PUBLIC', 'INFO_LINE'],
    ]
  );
  assert.match(s10Funded200.messages[0].text, /Treasury prize: 200 coins\. Active bounty swept: 75 coins \(total award: 275 coins\)\. 200 coins credited; 75 coins protected pending account capacity/);
  assert.match(s10Funded200.messages[1].text, /Treasury prize: 200 coins\. Speak to the Bounties NPC in the gazebo and choose Hall of Fame/);
  assert.deepEqual(s10Funded200.messages[1].sound, TOWN_REWARD_CHIME);

  const s10Saved100 = formatStreakMilestoneNotice({
    milestone: 10,
    accountId: 'a1',
    playerName: 'Nyx',
    funded: true,
    treasuryPrizeCoins: 100,
    sweptBountyCoins: 0,
    totalAwardCoins: 100,
    paidCoins: 100,
    pendingCoins: 0,
    bestStreak: 10,
    careerKills: 15,
  });
  assertTownNoticeInvariants(s10Saved100);
  assert.match(s10Saved100.messages[1].text, /Treasury prize: 100 coins\./);
});

test('bounties preserve privacy, skip public repeat on contributions, append stopped streak on claim, and notify expiry privately', () => {
  const expires = chicagoCivilToUtcEpoch(2026, 10, 30, 21, 30).epochMs;
  const resumes = chicagoCivilToUtcEpoch(2026, 10, 31, 0, 0).epochMs;

  const posted = formatBountyPostedNotice({
    kind: 'NEW_EPISODE',
    episode: 3,
    contributionId: 'c1',
    posterAccountId: 'acc_poster',
    targetAccountId: 'acc_target',
    targetName: 'Outlaw@1',
    amountCoins: 30,
    totalPoolCoins: 30,
    feeCoins: 3,
    expiresAtMs: expires,
    huntPaused: true,
    resumesAtMs: resumes,
    nowMs: expires,
  });
  assertTownNoticeInvariants(posted);
  assert.equal(posted.messages.length, 3);
  assert.equal(posted.messages[0].recipientAccountId, 'acc_poster');
  assert.equal(posted.messages[1].recipientAccountId, 'acc_target');
  assert.ok(posted.messages[2].text.startsWith('§c[Bounty]§r A 30-coin bounty is posted on Outlaw1.'));
  assert.match(posted.messages[2].text, /Hunting resumes at midnight Chicago\. Speak to the Bounties NPC in the gazebo/);
  assert.equal(/x=|y=|z=|hunter/i.test(posted.messages[2].text), false);

  const contrib = formatBountyPostedNotice({
    kind: 'CONTRIBUTION',
    episode: 3,
    contributionId: 'c2',
    posterAccountId: 'acc_poster2',
    targetAccountId: 'acc_target',
    targetName: 'Outlaw1',
    amountCoins: 20,
    totalPoolCoins: 50,
    feeCoins: 2,
    expiresAtMs: expires,
    huntPaused: false,
  });
  assertTownNoticeInvariants(contrib);
  assert.equal(contrib.messages.every((m) => m.audience === 'PRIVATE'), true);

  const claimWithStreak = formatBountyClaimNotice({
    hunterAccountId: 'acc_hunter',
    hunterName: 'Ranger',
    targetAccountId: 'acc_target',
    targetName: 'Outlaw1',
    amountCoins: 80,
    paidCoins: 80,
    pendingCoins: 0,
    stoppedStreak: 7,
  });
  assertTownNoticeInvariants(claimWithStreak);
  assert.match(claimWithStreak.messages[1].text, /Ranger claimed the 80-coin bounty on Outlaw1! Ranger stopped Outlaw1’s 7-kill streak!/);

  const expiry = formatBountyExpiryNotice({
    episode: 3,
    targetAccountId: 'acc_target',
    targetName: 'Outlaw1',
    targetSurvivedCoins: 75,
    targetPaidCoins: 50,
    targetPendingCoins: 25,
    survivalForfeited: false,
    posterRefunds: [
      { accountId: 'acc_poster', refundCoins: 25, paidCoins: 25, pendingCoins: 0, forfeited: false },
    ],
  });
  assertTownNoticeInvariants(expiry);
  assert.equal(expiry.messages.every((m) => m.audience === 'PRIVATE'), true);
  assert.match(expiry.messages[0].text, /50 coins credited; 25 coins protected pending account capacity/);
  assert.match(expiry.messages[1].text, /50% survival split refund\): 25 coins/);
});

test('Saturday standings keep per-player recovery private and handle locked, frozen, and held states', () => {
  const frozen = formatSaturdayStandingsNotice({
    kind: 'FROZEN',
    weekKey: '2026-10-25',
    wealthWinners: ['Guild One', 'Guild Two'],
    wildernessWinners: ['Wolves'],
    topMerchants: ['Alice'],
    topHunters: ['Bob'],
    wealthReward: { due: 100, paid: 80, shortfall: 20 },
    charterStatus: 'FUNDED',
    playerRecoveries: [{ accountId: 'acc_alice', message: 'Pending tax rebate 12c held in charter.' }],
  });
  assertTownNoticeInvariants(frozen);
  assert.equal(frozen.messages[0].audience, 'PRIVATE');
  assert.equal(frozen.messages[1].audience, 'PUBLIC');
  assert.match(frozen.messages[1].text, /80c paid, 20c shortfall/);
  assert.equal(frozen.messages[1].text.includes('Pending tax rebate'), false);

  const held = formatSaturdayStandingsNotice({ kind: 'HELD', weekKey: '2026-10-25' });
  assertTownNoticeInvariants(held);
  assert.match(held.messages[0].text, /held for staff review\. Team rosters remain locked until verified/);
});

test('Colosseum lifecycle covers public vs private lobbies, checkpoint non-replay, live phase guard, results, and pre-combat cancellation', () => {
  const privateLobby = formatColosseumLobbyOpenedNotice({
    lobbyGeneration: 10,
    isPublic: false,
    kind: 'RANKED',
    mode: '1v1',
    stakeCoins: 10,
    hostName: 'Alice',
  });
  assert.equal(privateLobby.messages.length, 0);

  const publicRanked = formatColosseumLobbyOpenedNotice({
    lobbyGeneration: 11,
    isPublic: true,
    kind: 'RANKED',
    mode: '1v1',
    stakeCoins: 25,
    hostName: 'Alice',
  });
  assertTownNoticeInvariants(publicRanked);
  assert.match(publicRanked.messages[0].text, /Alice opened Ranked 1v1\. 25 coins per fighter\. Speak to the Colosseum Attendant NPC at the entrance to join or watch/);
  assert.equal(publicRanked.messages[0].sound, undefined);

  const checkpoint = formatColosseumCheckpointNotice({
    matchId: 'arena_12',
    admissionDeadlineMs: chicagoCivilToUtcEpoch(2026, 10, 29, 20, 5).epochMs,
    fighters: [
      { accountId: 'acc_a', alreadyAdmitted: false },
      { accountId: 'acc_b', alreadyAdmitted: true },
    ],
  });
  assertTownNoticeInvariants(checkpoint);
  assert.equal(checkpoint.messages.length, 1);
  assert.equal(checkpoint.messages[0].recipientAccountId, 'acc_a');
  assert.deepEqual(checkpoint.messages[0].sound, TOWN_ARENA_PARTICIPANT_CUE);

  assert.throws(
    () => formatColosseumLiveNotice({ matchId: 'arena_12', phase: 'STAGING', kind: 'RANKED', mode: '1v1', fighterCount: 2 }),
    /ACTIVE phase/
  );

  const liveFfa = formatColosseumLiveNotice({
    matchId: 'arena_13',
    phase: 'ACTIVE',
    kind: 'FFA',
    mode: 'ffa',
    fighterCount: 6,
  });
  assertTownNoticeInvariants(liveFfa);
  assert.equal(
    liveFfa.messages[0].text,
    '§b[Colosseum]§r FFA is live with 6 fighters! Speak to the Colosseum Attendant NPC at the entrance to watch.'
  );
  assert.equal(liveFfa.messages[0].sound, undefined);

  const ffaResult = formatColosseumResultNotice({
    matchId: 'arena_13',
    settled: true,
    kind: 'FFA',
    mode: 'ffa',
    outcome: 'DECISIVE',
    winnerNameOrTeam: 'Alice',
    participants: [
      { accountId: 'acc_a', payoutCoins: 0, refundCoins: 0, feeCoins: 0, paidCoins: 0, pendingCoins: 0, outcomeLabel: 'WON' },
    ],
  });
  assertTownNoticeInvariants(ffaResult);
  assert.equal(ffaResult.messages[1].text, '§b[Colosseum]§r Alice is the last fighter standing!');

  const rankedDraw = formatColosseumResultNotice({
    matchId: 'arena_14',
    settled: true,
    kind: 'RANKED',
    mode: '2v2',
    outcome: 'DRAW',
    rankedRefundConfirmed: true,
    participants: [
      {
        accountId: 'acc_a',
        payoutCoins: 0,
        refundCoins: 10,
        feeCoins: 0,
        paidCoins: 0,
        pendingCoins: 10,
        initialRating: 1000,
        newRating: 1000,
        ratingDelta: 0,
        outcomeLabel: 'DRAW',
      },
    ],
  });
  assertTownNoticeInvariants(rankedDraw);
  assert.match(rankedDraw.messages[0].text, /Refund: 10 coins.*All 10 coins protected pending account capacity/);
  assert.equal(rankedDraw.messages[1].text, '§b[Colosseum]§r Ranked 2v2 ended in a draw. Ranked stakes were refunded.');

  const ffaDraw = formatColosseumResultNotice({
    matchId: 'arena_15',
    settled: true,
    kind: 'FFA',
    mode: 'ffa',
    outcome: 'DRAW',
    participants: [],
  });
  assertTownNoticeInvariants(ffaDraw);
  assert.equal(ffaDraw.messages[0].text, '§b[Colosseum]§r FFA ended with no winner.');

  const rankedCancelled = formatColosseumCancelledNotice({
    lobbyOrMatchId: 'arena_16',
    kind: 'RANKED',
    mode: '1v1',
    previouslyAnnounced: true,
    authoritativeRefundVerified: true,
  });
  assertTownNoticeInvariants(rankedCancelled);
  assert.equal(rankedCancelled.messages[0].text, '§e[Colosseum]§r Ranked 1v1 closed before combat. Ranked stakes were refunded.');

  const freeCancelled = formatColosseumCancelledNotice({
    lobbyOrMatchId: 'arena_17',
    kind: 'CASUAL',
    mode: '1v1',
    previouslyAnnounced: true,
    authoritativeRefundVerified: true,
  });
  assertTownNoticeInvariants(freeCancelled);
  assert.equal(freeCancelled.messages[0].text, '§e[Colosseum]§r Casual 1v1 closed before combat.');

  const unannouncedCancelled = formatColosseumCancelledNotice({
    lobbyOrMatchId: 'arena_18',
    kind: 'RANKED',
    mode: '1v1',
    previouslyAnnounced: false,
    authoritativeRefundVerified: true,
  });
  assert.equal(unannouncedCancelled.messages.length, 0);

  const rankedCancelledUnverified = formatColosseumCancelledNotice({
    lobbyOrMatchId: 'arena_19',
    kind: 'RANKED',
    mode: '2v2',
    previouslyAnnounced: true,
    authoritativeRefundVerified: false,
  });
  assertTownNoticeInvariants(rankedCancelledUnverified);
  assert.equal(rankedCancelledUnverified.messages[0].text, '§e[Colosseum]§r Ranked 2v2 closed before combat.');

  const win2v2 = formatColosseumResultNotice({
    matchId: 'arena_20',
    settled: true,
    kind: 'RANKED',
    mode: '2v2',
    outcome: 'DECISIVE',
    winnerNameOrTeam: 'Alice & Bob',
    rankedRefundConfirmed: false,
    participants: [
      {
        accountId: 'acc_a',
        payoutCoins: 45,
        refundCoins: 0,
        feeCoins: 5,
        paidCoins: 45,
        pendingCoins: 0,
        initialRating: 1000,
        newRating: 1016,
        ratingDelta: 16,
        outcomeLabel: 'WON',
      },
    ],
  });
  assertTownNoticeInvariants(win2v2);
  assert.match(win2v2.messages[0].text, /Purse: 45 coins · Fee: 5 coins\. Glory Elo: 1016 \(\+16\)\. 45 coins credited/);
  assert.equal(win2v2.messages[1].text, '§b[Colosseum]§r Alice & Bob won Ranked 2v2!');
});

test('covers additional edge variants: peace-only 1m, all-pending Daily, Mega WON, Crown no-bids/outbid, Phoenix armed/restart, unfunded Ascension, forfeited expiry, and roster lock', () => {
  const cutoff = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0).epochMs;

  const peaceOnly1 = formatDeadlineReminderNotice({
    window: '1_MIN',
    nowMs: cutoff - 60_000,
    deadlineAtMs: cutoff,
    competitive: { enabled: true, wildernessPeaceAtMs: cutoff },
  });
  assertTownNoticeInvariants(peaceOnly1);
  assert.match(peaceOnly1.messages[0].text, /^§e\[Wilderness\]§r Wilderness peace begins at 10:00 p\.m\. Chicago in 1 min\. Colosseum matches can continue\.$/);
  assert.deepEqual(peaceOnly1.messages[0].sound, TOWN_QUIET_WARNING_CHIME);

  const dailyAllPending = formatDailyOutcomeNotice({
    outcome: 'WON',
    round: 15,
    winnerAccountId: 'acc_a',
    winnerName: 'Alice',
    prizeCoins: 100,
    paidCoins: 0,
    pendingCoins: 100,
  });
  assertTownNoticeInvariants(dailyAllPending);
  assert.match(dailyAllPending.messages[0].text, /All 100 coins protected pending account capacity/);

  const megaWon = formatMegaOutcomeNotice({
    outcome: 'WON',
    roundId: 'mega-2026-10-31',
    winnerAccountId: 'acc_a',
    winnerName: 'Alice',
    prizeCoins: 200,
    paidCoins: 100,
    pendingCoins: 100,
  });
  assertTownNoticeInvariants(megaWon);
  assert.match(megaWon.messages[0].text, /100 coins credited; 100 coins protected pending account capacity/);
  assert.match(megaWon.messages[1].text, /Alice won 200 coins in the Saturday Mega Lottery/);

  const crownNoBids = formatCrownOutcomeNotice({
    outcome: 'NO_BIDS',
    auctionId: 'crown:cal:5',
    day: 5,
    lotName: 'Sniper Bow',
  });
  assertTownNoticeInvariants(crownNoBids);
  assert.match(crownNoBids.messages[0].text, /Day 5 \(Sniper Bow\) closed with no bids/);

  const outbidCredited = formatCrownOutbidNotice({
    auctionId: 'crown:cal:5',
    day: 5,
    lotName: 'Sniper Bow',
    outbidAccountId: 'acc_b',
    previousBidCoins: 20,
    newHighBidCoins: 30,
    escrowDisposition: 'CREDITED',
    refundedCoins: 20,
    pendingCoins: 0,
    closesAtMs: cutoff,
  });
  assertTownNoticeInvariants(outbidCredited);
  assert.match(outbidCredited.messages[0].text, /Your 20 coins returned to your bank account/);

  const outbidPartial = formatCrownOutbidNotice({
    auctionId: 'crown:cal:5',
    day: 5,
    lotName: 'Sniper Bow',
    outbidAccountId: 'acc_b',
    previousBidCoins: 20,
    newHighBidCoins: 30,
    escrowDisposition: 'PARTIAL_PENDING',
    refundedCoins: 12,
    pendingCoins: 8,
    closesAtMs: cutoff,
  });
  assertTownNoticeInvariants(outbidPartial);
  assert.match(outbidPartial.messages[0].text, /12 coins returned to your bank account; 8 coins are protected pending account capacity/);

  const phoenixArmed = formatPhoenixStatusNotice({ status: 'ARMED', accountId: 'acc_a', leaseId: 1 });
  assertTownNoticeInvariants(phoenixArmed);
  assert.match(phoenixArmed.messages[0].text, /Phoenix ready/);

  const phoenixRestart = formatPhoenixStatusNotice({ status: 'UNCERTAIN_RESTART', accountId: 'acc_a', leaseId: 2 });
  assertTownNoticeInvariants(phoenixRestart);
  assert.match(phoenixRestart.messages[0].text, /restart left your previous Phoenix Defiance charge uncertain/);

  const s5Huntable = formatStreakMilestoneNotice({
    milestone: 5,
    accountId: 'acc_a',
    playerName: 'Nyx',
    civicBountyFunded: true,
    civicBountyCoins: 50,
    huntPaused: false,
  });
  assertTownNoticeInvariants(s5Huntable);
  assert.match(s5Huntable.messages[1].text, /50-coin civic bounty\. Speak to the Bounties NPC in the gazebo\.$/);

  const s10Unfunded = formatStreakMilestoneNotice({
    milestone: 10,
    accountId: 'acc_a',
    playerName: 'Nyx',
    funded: false,
    treasuryPrizeCoins: 0,
    sweptBountyCoins: 0,
    totalAwardCoins: 0,
    paidCoins: 0,
    pendingCoins: 0,
    bestStreak: 10,
    careerKills: 12,
  });
  assertTownNoticeInvariants(s10Unfunded);
  assert.match(s10Unfunded.messages[0].text, /Treasury prize: 0 coins\./);
  assert.match(s10Unfunded.messages[1].text, /Treasury prize: 0 coins \(unfunded cycle\)/);

  const claimNoStreak = formatBountyClaimNotice({
    hunterAccountId: 'acc_h',
    hunterName: 'Ranger',
    targetAccountId: 'acc_t',
    targetName: 'Bandit',
    amountCoins: 40,
    paidCoins: 40,
    pendingCoins: 0,
    stoppedStreak: 4,
  });
  assertTownNoticeInvariants(claimNoStreak);
  assert.equal(claimNoStreak.messages[1].text.includes('stopped'), false);

  const expiryForfeited = formatBountyExpiryNotice({
    episode: 9,
    targetAccountId: 'acc_t',
    targetName: 'Bandit',
    targetSurvivedCoins: 0,
    targetPaidCoins: 0,
    targetPendingCoins: 0,
    survivalForfeited: true,
    posterRefunds: [
      { accountId: 'acc_p', refundCoins: 30, paidCoins: 30, pendingCoins: 0, forfeited: true },
    ],
  });
  assertTownNoticeInvariants(expiryForfeited);
  assert.match(expiryForfeited.messages[0].text, /forfeited due to an earlier non-hunter death/);
  assert.match(expiryForfeited.messages[1].text, /full principal refund\): 30 coins/);

  const lock = formatSaturdayStandingsNotice({
    kind: 'ROSTER_LOCKED',
    weekKey: '2026-10-25',
    weeklyLaunched: true,
    cutoffAtMs: cutoff,
  });
  assertTownNoticeInvariants(lock);
  assert.match(lock.messages[0].text, /Team rosters are locked until Saturday standings freeze at 10:00 p\.m\. Chicago is verified/);
});
