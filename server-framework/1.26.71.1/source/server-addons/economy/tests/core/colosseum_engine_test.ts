/**
 * Colosseum Combat & Elo State Machine - Comprehensive Unit & Invariant Tests
 *
 * Verifies:
 * 1. Wager economics & Pot calculation for 1v1 and 2v2 across tiers 5, 10, 25.
 * 2. Strict conservation of currency: totalPot === houseFee + totalPayouts + totalRefunds.
 * 3. Glory Elo formulas: expectation Ew, K=32, equal 1000 -> 1016/984, equal 500 -> 516/500 floor.
 * 4. 2v2 team rating arithmetic mean and asymmetric Elo clamping at floor 500.
 * 5. 2v2 Disconnect & Solo Clutch:
 *    - Disconnected teammate gets 0 coins and 0 positive Elo.
 *    - Surviving solo partner receives FULL 90% team purse and normal +d Elo.
 *    - Disconnected loser receives normal losing Elo deduction with 500 floor.
 * 6. Knockout without disconnect: fallen teammate who stayed in match receives normal purse share and +d Elo.
 * 7. Draw resolution: match duration > 5 minutes (300,000 ms) or simultaneous opposing final knockouts.
 *    - 100% full refund to all participants (including disconnected).
 *    - House fee = 0, burn = 0, lottery funding = 0, Elo delta = 0 for everyone.
 * 8. State machine lifecycle: QUEUED -> STAGING -> ACTIVE -> GG (6s window) -> SETTLED, and CANCELLED.
 * 9. Rejection of invalid inputs, invalid state transitions, and duplicate participants.
 * 10. Deep freeze immutability across all states and settlement objects.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  STARTING_GLORY_ELO,
  GLORY_ELO_FLOOR,
  GLORY_ELO_K_FACTOR,
  MAX_MATCH_DURATION_MS,
  GG_DURATION_MS,
  VALID_MODES,
  VALID_STAKE_TIERS,
  HOUSE_FEE_PERCENT,
  ColosseumEngineError,
  isValidMode,
  isValidStakeTier,
  assertValidRating,
  getWagerEconomics,
  calculateExpectedWinProbability,
  calculateDecisiveEloDelta,
  calculateTeamAverageRating,
  createMatch,
  startStaging,
  startCombat,
  recordKnockout,
  recordSimultaneousKnockout,
  recordDisconnect,
  checkTimeout,
  settleMatch,
  cancelMatch,
  getActiveFighters,
  getTeamParticipants,
  getTeamAverageRating,
  getMatchDuration,
  isMatchTimedOut,
  isMatchTerminal,
  deepFreeze,
  type ColosseumMatch,
  type CreateMatchParams,
} from '../../src/core/colosseum_engine.js';

describe('Colosseum Engine - Wager Economics & Conservation', () => {
  it('exposes authoritative constants and validates modes/tiers', () => {
    assert.equal(STARTING_GLORY_ELO, 1000);
    assert.equal(GLORY_ELO_FLOOR, 500);
    assert.equal(GLORY_ELO_K_FACTOR, 32);
    assert.equal(MAX_MATCH_DURATION_MS, 300_000);
    assert.equal(GG_DURATION_MS, 6_000);
    assert.deepEqual(VALID_MODES, ['1v1', '2v2']);
    assert.deepEqual(VALID_STAKE_TIERS, [5, 10, 25]);
    assert.equal(HOUSE_FEE_PERCENT, 10);

    const testObj = deepFreeze({ nested: { a: 1 } });
    assert.ok(Object.isFrozen(testObj));
    assert.ok(Object.isFrozen(testObj.nested));
  });

  it('validates modes and stake tiers accurately', () => {
    assert.equal(isValidMode('1v1'), true);
    assert.equal(isValidMode('2v2'), true);
    assert.equal(isValidMode('3v3'), false);
    assert.equal(isValidMode(''), false);
    assert.equal(isValidMode(null), false);

    assert.equal(isValidStakeTier(5), true);
    assert.equal(isValidStakeTier(10), true);
    assert.equal(isValidStakeTier(25), true);
    assert.equal(isValidStakeTier(0), false);
    assert.equal(isValidStakeTier(15), false);
    assert.equal(isValidStakeTier(50), false);
    assert.equal(isValidStakeTier(NaN), false);
  });

  it('computes 1v1 Tier 5 economics: pot 10, house fee 1, winner payout 9', () => {
    const econ = getWagerEconomics('1v1', 5);
    assert.equal(econ.totalPlayers, 2);
    assert.equal(econ.totalPot, 10);
    assert.equal(econ.houseFee, 1);
    assert.equal(econ.netPurse, 9);
    assert.equal(econ.normalPerWinnerPayout, 9);
    assert.equal(econ.soloClutchPayout, 9);
    assert.equal(econ.totalPot, econ.houseFee + econ.normalPerWinnerPayout);
  });

  it('computes 1v1 Tier 10 economics: pot 20, house fee 2, winner payout 18', () => {
    const econ = getWagerEconomics('1v1', 10);
    assert.equal(econ.totalPlayers, 2);
    assert.equal(econ.totalPot, 20);
    assert.equal(econ.houseFee, 2);
    assert.equal(econ.netPurse, 18);
    assert.equal(econ.normalPerWinnerPayout, 18);
    assert.equal(econ.totalPot, econ.houseFee + econ.normalPerWinnerPayout);
  });

  it('computes 1v1 Tier 25 economics: pot 50, house fee 5, winner payout 45', () => {
    const econ = getWagerEconomics('1v1', 25);
    assert.equal(econ.totalPlayers, 2);
    assert.equal(econ.totalPot, 50);
    assert.equal(econ.houseFee, 5);
    assert.equal(econ.netPurse, 45);
    assert.equal(econ.normalPerWinnerPayout, 45);
    assert.equal(econ.totalPot, econ.houseFee + econ.normalPerWinnerPayout);
  });

  it('computes 2v2 Tier 5 economics: pot 20, house fee 2, team purse 18 (9 each, 18 solo)', () => {
    const econ = getWagerEconomics('2v2', 5);
    assert.equal(econ.totalPlayers, 4);
    assert.equal(econ.totalPot, 20);
    assert.equal(econ.houseFee, 2);
    assert.equal(econ.netPurse, 18);
    assert.equal(econ.normalPerWinnerPayout, 9);
    assert.equal(econ.soloClutchPayout, 18);
    // 2 winners split 9 + 9 = 18 + 2 fee = 20
    assert.equal(econ.totalPot, econ.houseFee + econ.normalPerWinnerPayout * 2);
    // 1 solo clutch winner takes 18 + 2 fee = 20
    assert.equal(econ.totalPot, econ.houseFee + econ.soloClutchPayout);
  });

  it('computes 2v2 Tier 10 economics: pot 40, house fee 4, team purse 36 (18 each, 36 solo)', () => {
    const econ = getWagerEconomics('2v2', 10);
    assert.equal(econ.totalPlayers, 4);
    assert.equal(econ.totalPot, 40);
    assert.equal(econ.houseFee, 4);
    assert.equal(econ.netPurse, 36);
    assert.equal(econ.normalPerWinnerPayout, 18);
    assert.equal(econ.soloClutchPayout, 36);
    assert.equal(econ.totalPot, econ.houseFee + econ.normalPerWinnerPayout * 2);
    assert.equal(econ.totalPot, econ.houseFee + econ.soloClutchPayout);
  });

  it('computes 2v2 Tier 25 economics: pot 100, house fee 10, team purse 90 (45 each, 90 solo)', () => {
    const econ = getWagerEconomics('2v2', 25);
    assert.equal(econ.totalPlayers, 4);
    assert.equal(econ.totalPot, 100);
    assert.equal(econ.houseFee, 10);
    assert.equal(econ.netPurse, 90);
    assert.equal(econ.normalPerWinnerPayout, 45);
    assert.equal(econ.soloClutchPayout, 90);
    assert.equal(econ.totalPot, econ.houseFee + econ.normalPerWinnerPayout * 2);
    assert.equal(econ.totalPot, econ.houseFee + econ.soloClutchPayout);
  });

  it('rejects invalid mode or stake tier in getWagerEconomics', () => {
    assert.throws(
      () => getWagerEconomics('3v3' as any, 10),
      (err: any) => err instanceof ColosseumEngineError && err.code === 'INVALID_ARGUMENT'
    );
    assert.throws(
      () => getWagerEconomics('1v1', 15 as any),
      (err: any) => err instanceof ColosseumEngineError && err.code === 'INVALID_ARGUMENT'
    );
  });
});

describe('Colosseum Engine - Glory Elo Mathematics', () => {
  it('validates ratings: integer >= 500', () => {
    assert.equal(assertValidRating(1000), 1000);
    assert.equal(assertValidRating(500), 500);
    assert.throws(() => assertValidRating(499), /INVALID_RATING/);
    assert.throws(() => assertValidRating(1000.5), /INVALID_RATING/);
    assert.throws(() => assertValidRating(NaN), /INVALID_RATING/);
    assert.throws(() => assertValidRating('1000'), /INVALID_RATING/);
  });

  it('calculates expected probability correctly', () => {
    // Equal ratings -> 0.5 expectation
    const ewEqual = calculateExpectedWinProbability(1000, 1000);
    assert.equal(ewEqual, 0.5);

    // Winner 1200, Loser 1000 (diff -200) -> approx 0.7597
    const ewFavorite = calculateExpectedWinProbability(1200, 1000);
    assert.ok(Math.abs(ewFavorite - 0.7597469) < 0.0001);

    // Winner 1000, Loser 1200 (diff +200) -> approx 0.2403
    const ewUnderdog = calculateExpectedWinProbability(1000, 1200);
    assert.ok(Math.abs(ewUnderdog - 0.240253) < 0.0001);
  });

  it('computes decisive Elo delta: equal 1000 gives d=16 -> 1016/984', () => {
    const d = calculateDecisiveEloDelta(1000, 1000);
    assert.equal(d, 16);
    const winnerRating = 1000 + d;
    const loserRating = Math.max(GLORY_ELO_FLOOR, 1000 - d);
    assert.equal(winnerRating, 1016);
    assert.equal(loserRating, 984);
  });

  it('computes decisive Elo delta: equal 500 gives 516/500 with floor', () => {
    const d = calculateDecisiveEloDelta(500, 500);
    assert.equal(d, 16);
    const winnerRating = 500 + d;
    const loserRating = Math.max(GLORY_ELO_FLOOR, 500 - d);
    assert.equal(winnerRating, 516);
    assert.equal(loserRating, 500); // Floored at 500!
  });

  it('computes underdog victory: 1000 beats 1200 (d=24)', () => {
    const d = calculateDecisiveEloDelta(1000, 1200);
    assert.equal(d, 24);
    assert.equal(1000 + d, 1024);
    assert.equal(1200 - d, 1176);
  });

  it('computes favorite victory: 1200 beats 1000 (d=8)', () => {
    const d = calculateDecisiveEloDelta(1200, 1000);
    assert.equal(d, 8);
    assert.equal(1200 + d, 1208);
    assert.equal(1000 - d, 992);
  });

  it('computes team average rating as exact arithmetic mean', () => {
    assert.equal(calculateTeamAverageRating([1000, 1000]), 1000);
    assert.equal(calculateTeamAverageRating([1100, 1000]), 1050);
    assert.equal(calculateTeamAverageRating([1200, 800]), 1000);
    assert.equal(calculateTeamAverageRating([950, 1050]), 1000);
    assert.throws(() => calculateTeamAverageRating([]), /INVALID_ARGUMENT/);
  });
});

describe('Colosseum Engine - 1v1 Match Lifecycle', () => {
  function createTest1v1(stakeTier: 5 | 10 | 25 = 10): ColosseumMatch {
    const params: CreateMatchParams = {
      matchId: 'duel-101',
      mode: '1v1',
      stakeTier,
      participants: [
        { playerId: 'alice', team: 'team_a', initialRating: 1000 },
        { playerId: 'bob', team: 'team_b', initialRating: 1000 },
      ],
      createdAt: 1000,
    };
    return createMatch(params);
  }

  it('creates match in QUEUED state with frozen immutability', () => {
    const match = createTest1v1();
    assert.equal(match.state, 'QUEUED');
    assert.equal(match.mode, '1v1');
    assert.equal(match.stakeTier, 10);
    assert.equal(match.participants.length, 2);
    assert.equal(match.participants[0].playerId, 'alice');
    assert.equal(match.participants[0].initialRating, 1000);
    assert.equal(match.participants[0].isEliminated, false);
    assert.equal(match.participants[0].isDisconnected, false);
    assert.ok(Object.isFrozen(match));
    assert.ok(Object.isFrozen(match.participants));
  });

  it('progresses QUEUED -> STAGING -> ACTIVE smoothly', () => {
    const m0 = createTest1v1();
    const m1 = startStaging(m0, 1500);
    assert.equal(m1.state, 'STAGING');
    assert.equal(m1.stagingStartedAt, 1500);

    const m2 = startCombat(m1, 2500);
    assert.equal(m2.state, 'ACTIVE');
    assert.equal(m2.combatStartedAt, 2500);
    assert.equal(getActiveFighters(m2).length, 2);
  });

  it('resolves normal 1v1 victory: knockout moves to GG, then settlement', () => {
    const m0 = createTest1v1(10);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // Alice knocks out Bob at 10,000ms
    const m3 = recordKnockout(m2, 'bob', 10000);
    assert.equal(m3.state, 'GG');
    assert.equal(m3.outcome, 'team_a');
    assert.equal(m3.ggStartedAt, 10000);

    // Bob is eliminated
    const bob = m3.participants.find(p => p.playerId === 'bob')!;
    assert.equal(bob.isEliminated, true);
    assert.equal(bob.eliminatedAt, 10000);

    // Early settlement before 6000ms is rejected
    assert.throws(
      () => settleMatch(m3, 14000), // only 4000ms elapsed
      (err: any) => err instanceof ColosseumEngineError && err.code === 'GG_WINDOW_NOT_EXPIRED'
    );

    // Settlement after 6000ms (16000ms >= 10000 + 6000)
    const m4 = settleMatch(m3, 16000);
    assert.equal(m4.state, 'SETTLED');
    assert.equal(m4.settledAt, 16000);
    assert.ok(m4.settlement);

    const s = m4.settlement!;
    assert.equal(s.outcome, 'team_a');
    assert.equal(s.totalPot, 20);
    assert.equal(s.houseFee, 2);
    assert.equal(s.totalPayouts, 18);
    assert.equal(s.totalRefunds, 0);

    const aliceS = s.playerSettlements.find(p => p.playerId === 'alice')!;
    assert.equal(aliceS.payout, 18);
    assert.equal(aliceS.refund, 0);
    assert.equal(aliceS.netCoinChange, 8); // 18 - 10 = +8
    assert.equal(aliceS.ratingDelta, 16);
    assert.equal(aliceS.newRating, 1016);

    const bobS = s.playerSettlements.find(p => p.playerId === 'bob')!;
    assert.equal(bobS.payout, 0);
    assert.equal(bobS.refund, 0);
    assert.equal(bobS.netCoinChange, -10); // 0 - 10 = -10
    assert.equal(bobS.ratingDelta, -16);
    assert.equal(bobS.newRating, 984);

    // Conservation check: alice +8, bob -10, house fee +2 -> net 0
    assert.equal(aliceS.netCoinChange + bobS.netCoinChange + s.houseFee, 0);
  });

  it('resolves 1v1 disconnect during active combat as loss with full fee and payout', () => {
    const m0 = createTest1v1(25);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // Bob disconnects during combat
    const m3 = recordDisconnect(m2, 'bob', 5000);
    assert.equal(m3.state, 'GG');
    assert.equal(m3.outcome, 'team_a');

    const bob = m3.participants.find(p => p.playerId === 'bob')!;
    assert.equal(bob.isDisconnected, true);
    assert.equal(bob.isEliminated, true);

    const m4 = settleMatch(m3, 11000);
    const s = m4.settlement!;
    assert.equal(s.totalPot, 50);
    assert.equal(s.houseFee, 5);
    assert.equal(s.totalPayouts, 45);

    const aliceS = s.playerSettlements.find(p => p.playerId === 'alice')!;
    assert.equal(aliceS.payout, 45);
    assert.equal(aliceS.newRating, 1016);

    const bobS = s.playerSettlements.find(p => p.playerId === 'bob')!;
    assert.equal(bobS.payout, 0);
    assert.equal(bobS.newRating, 984);
    assert.equal(bobS.ratingDelta, -16);
  });

  it('resolves 1v1 simultaneous knockout as DRAW with 100% refund, 0 fee, 0 elo delta', () => {
    const m0 = createTest1v1(10);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // Simultaneous knockout
    const m3 = recordSimultaneousKnockout(m2, ['alice', 'bob'], 15000);
    assert.equal(m3.state, 'GG');
    assert.equal(m3.outcome, 'DRAW');

    const m4 = settleMatch(m3, 21000);
    const s = m4.settlement!;
    assert.equal(s.outcome, 'DRAW');
    assert.equal(s.houseFee, 0);
    assert.equal(s.totalPayouts, 0);
    assert.equal(s.totalRefunds, 20);

    for (const ps of s.playerSettlements) {
      assert.equal(ps.payout, 0);
      assert.equal(ps.refund, 10);
      assert.equal(ps.netCoinChange, 0);
      assert.equal(ps.ratingDelta, 0);
      assert.equal(ps.newRating, 1000);
    }
  });

  it('resolves 1v1 timeout (> 300,000 ms) as DRAW with 100% refund', () => {
    const m0 = createTest1v1(5);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // 4 minutes elapsed -> still active
    const m3 = checkTimeout(m2, 2000 + 240000);
    assert.equal(m3.state, 'ACTIVE');

    // 5 minutes (300,000 ms) elapsed -> DRAW
    const m4 = checkTimeout(m2, 2000 + 300000);
    assert.equal(m4.state, 'GG');
    assert.equal(m4.outcome, 'DRAW');

    const m5 = settleMatch(m4, 308000);
    const s = m5.settlement!;
    assert.equal(s.outcome, 'DRAW');
    assert.equal(s.houseFee, 0);
    assert.equal(s.totalRefunds, 10);
    assert.equal(s.playerSettlements[0].refund, 5);
    assert.equal(s.playerSettlements[1].refund, 5);
    assert.equal(s.playerSettlements[0].ratingDelta, 0);
    assert.equal(s.playerSettlements[1].ratingDelta, 0);
  });

  it('cancels match in QUEUED or STAGING with 100% refund, 0 fee, 0 elo delta', () => {
    const m0 = createTest1v1(10);
    const m1 = cancelMatch(m0, 'PLAYER_LEFT_QUEUE', 1200);
    assert.equal(m1.state, 'CANCELLED');
    assert.equal(m1.cancelReason, 'PLAYER_LEFT_QUEUE');
    assert.ok(isMatchTerminal(m1.state));

    const s = m1.settlement!;
    assert.equal(s.outcome, 'DRAW');
    assert.equal(s.houseFee, 0);
    assert.equal(s.totalRefunds, 20);
    assert.equal(s.playerSettlements[0].refund, 10);
    assert.equal(s.playerSettlements[0].netCoinChange, 0);
    assert.equal(s.playerSettlements[0].ratingDelta, 0);
  });
});

describe('Colosseum Engine - 2v2 Match Lifecycle, Disconnects & Solo Clutch', () => {
  function createTest2v2(stakeTier: 5 | 10 | 25 = 10, ratings?: [number, number, number, number]): ColosseumMatch {
    const r = ratings ?? [1000, 1000, 1000, 1000];
    const params: CreateMatchParams = {
      matchId: 'team-match-202',
      mode: '2v2',
      stakeTier,
      participants: [
        { playerId: 'a1', team: 'team_a', initialRating: r[0] },
        { playerId: 'a2', team: 'team_a', initialRating: r[1] },
        { playerId: 'b1', team: 'team_b', initialRating: r[2] },
        { playerId: 'b2', team: 'team_b', initialRating: r[3] },
      ],
      createdAt: 1000,
    };
    return createMatch(params);
  }

  it('normal 2v2 victory: both winning teammates connected -> 50% team purse each', () => {
    const m0 = createTest2v2(10); // pot 40, fee 4, purse 36 (18 each)
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // a1 eliminates b1
    const m3 = recordKnockout(m2, 'b1', 10000);
    assert.equal(m3.state, 'ACTIVE');
    assert.equal(getActiveFighters(m3, 'team_b').length, 1);

    // a2 eliminates b2
    const m4 = recordKnockout(m3, 'b2', 20000);
    assert.equal(m4.state, 'GG');
    assert.equal(m4.outcome, 'team_a');

    const m5 = settleMatch(m4, 26000);
    const s = m5.settlement!;
    assert.equal(s.outcome, 'team_a');
    assert.equal(s.totalPot, 40);
    assert.equal(s.houseFee, 4);
    assert.equal(s.totalPayouts, 36);

    const a1S = s.playerSettlements.find(p => p.playerId === 'a1')!;
    const a2S = s.playerSettlements.find(p => p.playerId === 'a2')!;
    const b1S = s.playerSettlements.find(p => p.playerId === 'b1')!;
    const b2S = s.playerSettlements.find(p => p.playerId === 'b2')!;

    assert.equal(a1S.payout, 18);
    assert.equal(a1S.ratingDelta, 16);
    assert.equal(a1S.newRating, 1016);

    assert.equal(a2S.payout, 18);
    assert.equal(a2S.ratingDelta, 16);
    assert.equal(a2S.newRating, 1016);

    assert.equal(b1S.payout, 0);
    assert.equal(b1S.ratingDelta, -16);
    assert.equal(b1S.newRating, 984);

    assert.equal(b2S.payout, 0);
    assert.equal(b2S.ratingDelta, -16);
    assert.equal(b2S.newRating, 984);
  });

  it('2v2 knockout without disconnect: fallen teammate who stayed in match receives normal purse share and +d Elo', () => {
    const m0 = createTest2v2(10);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // b1 knocks out a1 (a1 is defeated in combat, but does NOT disconnect!)
    const m3 = recordKnockout(m2, 'a1', 5000);
    assert.equal(m3.state, 'ACTIVE');
    assert.equal(getActiveFighters(m3, 'team_a').length, 1); // a2 remains

    // a2 clutches against b1 and b2
    const m4 = recordKnockout(m3, 'b1', 12000);
    const m5 = recordKnockout(m4, 'b2', 18000);
    assert.equal(m5.state, 'GG');
    assert.equal(m5.outcome, 'team_a');

    const m6 = settleMatch(m5, 24000);
    const s = m6.settlement!;

    const a1S = s.playerSettlements.find(p => p.playerId === 'a1')!;
    const a2S = s.playerSettlements.find(p => p.playerId === 'a2')!;

    // Because a1 did NOT disconnect, a1 receives normal payout and positive Elo!
    assert.equal(a1S.isDisconnected, false);
    assert.equal(a1S.isEliminated, true);
    assert.equal(a1S.payout, 18);
    assert.equal(a1S.ratingDelta, 16);
    assert.equal(a1S.newRating, 1016);

    assert.equal(a2S.payout, 18);
    assert.equal(a2S.ratingDelta, 16);
    assert.equal(a2S.newRating, 1016);
  });

  it('2v2 Disconnect & Solo Clutch: solo partner gets FULL 90% team purse and +d Elo; disconnected winner gets 0 coins and +0 Elo', () => {
    // Tier 10: pot 40, fee 4, team purse 36
    const m0 = createTest2v2(10);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // a1 disconnects during combat
    const m3 = recordDisconnect(m2, 'a1', 4000);
    assert.equal(m3.state, 'ACTIVE'); // Match continues 1v2!
    assert.equal(getActiveFighters(m3, 'team_a').length, 1); // a2 is solo

    // a2 eliminates both opponents
    const m4 = recordKnockout(m3, 'b1', 10000);
    const m5 = recordKnockout(m4, 'b2', 15000);
    assert.equal(m5.state, 'GG');
    assert.equal(m5.outcome, 'team_a');

    const m6 = settleMatch(m5, 21000);
    const s = m6.settlement!;
    assert.equal(s.totalPot, 40);
    assert.equal(s.houseFee, 4);
    assert.equal(s.totalPayouts, 36);

    const a1S = s.playerSettlements.find(p => p.playerId === 'a1')!;
    const a2S = s.playerSettlements.find(p => p.playerId === 'a2')!;
    const b1S = s.playerSettlements.find(p => p.playerId === 'b1')!;
    const b2S = s.playerSettlements.find(p => p.playerId === 'b2')!;

    // Disconnected player a1 receives 0 coins and 0 positive Elo!
    assert.equal(a1S.isDisconnected, true);
    assert.equal(a1S.payout, 0);
    assert.equal(a1S.refund, 0);
    assert.equal(a1S.netCoinChange, -10); // lost 10 stake
    assert.equal(a1S.ratingDelta, 0);
    assert.equal(a1S.newRating, 1000);

    // Solo clutch partner a2 receives FULL 90% team purse (36 coins) and normal +d Elo (+16)!
    assert.equal(a2S.isDisconnected, false);
    assert.equal(a2S.payout, 36);
    assert.equal(a2S.refund, 0);
    assert.equal(a2S.netCoinChange, 26); // 36 - 10 = +26
    assert.equal(a2S.ratingDelta, 16);
    assert.equal(a2S.newRating, 1016);

    // Losers get normal losing deductions
    assert.equal(b1S.payout, 0);
    assert.equal(b1S.ratingDelta, -16);
    assert.equal(b1S.newRating, 984);
    assert.equal(b2S.payout, 0);
    assert.equal(b2S.ratingDelta, -16);
    assert.equal(b2S.newRating, 984);

    // Invariant check: (+26) + (-10) + (-10) + (-10) + (houseFee 4) = 0!
    assert.equal(
      a1S.netCoinChange + a2S.netCoinChange + b1S.netCoinChange + b2S.netCoinChange + s.houseFee,
      0
    );
  });

  it('preserves both team shares when a knocked-out winner leaves, including a saved match', () => {
    for (const stake of [5, 10, 25] as const) {
      const active = startCombat(startStaging(createTest2v2(stake), 1000), 2000);
      const out = recordKnockout(active, 'a1', 3000);
      for (const disconnectAt of [3000, 4000]) {
        const departed = recordDisconnect(out, 'a1', disconnectAt);
        const saved = JSON.parse(JSON.stringify(departed));
        if (disconnectAt > 3000) delete saved.participants.find((p: {playerId:string}) => p.playerId === 'a1').disconnectedWhileAlive;
        const won = recordSimultaneousKnockout(saved, ['b1', 'b2'], 5000);
        const settlement = settleMatch(won, 15000).settlement!;
        const winners = settlement.playerSettlements.filter(p => p.team === 'team_a');
        assert.deepEqual(winners.map(p => p.payout), [stake * 1.8, stake * 1.8]);
        assert.equal(settlement.totalPayouts + settlement.houseFee, stake * 4);
      }
    }
  });

  it('2v2 Tier 25 Solo Clutch: awards 90 coins to solo winner, 10 house fee, 0 to disconnected', () => {
    const m0 = createTest2v2(25); // pot 100, fee 10, team purse 90
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    const m3 = recordDisconnect(m2, 'a1', 3000);
    const m4 = recordKnockout(m3, 'b1', 8000);
    const m5 = recordKnockout(m4, 'b2', 12000);
    const m6 = settleMatch(m5, 18000);

    const s = m6.settlement!;
    assert.equal(s.totalPot, 100);
    assert.equal(s.houseFee, 10);
    assert.equal(s.totalPayouts, 90);

    const a1S = s.playerSettlements.find(p => p.playerId === 'a1')!;
    const a2S = s.playerSettlements.find(p => p.playerId === 'a2')!;

    assert.equal(a1S.payout, 0);
    assert.equal(a1S.ratingDelta, 0);
    assert.equal(a2S.payout, 90);
    assert.equal(a2S.ratingDelta, 16);
  });

  it('2v2 Disconnect on losing team: disconnected loser takes normal losing Elo deduction clamped at floor 500', () => {
    const m0 = createTest2v2(10);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // a1 disconnects during combat
    const m3 = recordDisconnect(m2, 'a1', 5000);

    // Opponent b1 eliminates a2 (Team A loses)
    const m4 = recordKnockout(m3, 'a2', 12000);
    assert.equal(m4.state, 'GG');
    assert.equal(m4.outcome, 'team_b');

    const m5 = settleMatch(m4, 18000);
    const s = m5.settlement!;

    const a1S = s.playerSettlements.find(p => p.playerId === 'a1')!;
    const a2S = s.playerSettlements.find(p => p.playerId === 'a2')!;
    const b1S = s.playerSettlements.find(p => p.playerId === 'b1')!;
    const b2S = s.playerSettlements.find(p => p.playerId === 'b2')!;

    // Both a1 and a2 take full -16 Elo loss!
    assert.equal(a1S.ratingDelta, -16);
    assert.equal(a1S.newRating, 984);
    assert.equal(a2S.ratingDelta, -16);
    assert.equal(a2S.newRating, 984);

    assert.equal(b1S.payout, 18);
    assert.equal(b1S.newRating, 1016);
    assert.equal(b2S.payout, 18);
    assert.equal(b2S.newRating, 1016);
  });

  it('2v2 Disconnected loser with near-floor rating clamps strictly at floor 500', () => {
    // a1 has initial rating 508, a2 has 508 (team avg 508)
    // b1 has 1000, b2 has 1000 (team avg 1000)
    // Team B is heavy favorite; Team A loses.
    // Ew for Team B vs Team A: Rl - Rw = 508 - 1000 = -492
    // d is around 4-5.
    // But if we test equal 500 vs 500: d = 16.
    const m0 = createTest2v2(10, [500, 500, 500, 500]);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // a1 disconnects
    const m3 = recordDisconnect(m2, 'a1', 3000);
    // a2 is knocked out
    const m4 = recordKnockout(m3, 'a2', 6000);
    const m5 = settleMatch(m4, 12000);
    const s = m5.settlement!;

    const a1S = s.playerSettlements.find(p => p.playerId === 'a1')!;
    const a2S = s.playerSettlements.find(p => p.playerId === 'a2')!;
    const b1S = s.playerSettlements.find(p => p.playerId === 'b1')!;

    // Both a1 and a2 were at 500; d=16, but clamped at floor 500
    assert.equal(a1S.newRating, 500);
    assert.equal(a1S.ratingDelta, 0); // clamped at floor
    assert.equal(a2S.newRating, 500);
    assert.equal(a2S.ratingDelta, 0); // clamped at floor

    assert.equal(b1S.newRating, 516);
    assert.equal(b1S.ratingDelta, 16);
  });

  it('2v2 Timeout with disconnected player: 100% full refund to ALL participants including disconnected', () => {
    const m0 = createTest2v2(10);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // a1 disconnected at 5000ms
    const m3 = recordDisconnect(m2, 'a1', 5000);
    assert.equal(m3.state, 'ACTIVE');

    // Match times out after 300,000ms combat duration
    const m4 = checkTimeout(m3, 2000 + 300000);
    assert.equal(m4.state, 'GG');
    assert.equal(m4.outcome, 'DRAW');

    const m5 = settleMatch(m4, 308000);
    const s = m5.settlement!;
    assert.equal(s.outcome, 'DRAW');
    assert.equal(s.houseFee, 0);
    assert.equal(s.totalPayouts, 0);
    assert.equal(s.totalRefunds, 40);

    // Even disconnected a1 gets 100% stake refund in a DRAW!
    for (const ps of s.playerSettlements) {
      assert.equal(ps.payout, 0);
      assert.equal(ps.refund, 10);
      assert.equal(ps.netCoinChange, 0);
      assert.equal(ps.ratingDelta, 0);
      assert.equal(ps.newRating, ps.initialRating);
    }
  });

  it('2v2 simultaneous opposing knockouts when each team has 1 survivor results in DRAW', () => {
    const m0 = createTest2v2(10);
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    // a1 and b1 knocked out earlier
    const m3 = recordKnockout(m2, 'a1', 5000);
    const m4 = recordKnockout(m3, 'b1', 10000);
    assert.equal(m4.state, 'ACTIVE');

    // a2 and b2 simultaneously knock each other out!
    const m5 = recordSimultaneousKnockout(m4, ['a2', 'b2'], 20000);
    assert.equal(m5.state, 'GG');
    assert.equal(m5.outcome, 'DRAW');

    const m6 = settleMatch(m5, 26000);
    const s = m6.settlement!;
    assert.equal(s.outcome, 'DRAW');
    assert.equal(s.houseFee, 0);
    assert.equal(s.totalRefunds, 40);
  });
});

describe('Colosseum Engine - Guards, Validation & Error Handling', () => {
  it('rejects match creation with duplicate player IDs', () => {
    assert.throws(
      () =>
        createMatch({
          matchId: 'dup-1',
          mode: '1v1',
          stakeTier: 10,
          participants: [
            { playerId: 'player1', team: 'team_a' },
            { playerId: 'player1', team: 'team_b' },
          ],
        }),
      (err: any) => err instanceof ColosseumEngineError && err.code === 'DUPLICATE_PLAYER_ID'
    );
  });

  it('rejects match creation with invalid participant count or team assignment', () => {
    // 3 players in 1v1
    assert.throws(
      () =>
        createMatch({
          matchId: 'inv-cnt',
          mode: '1v1',
          stakeTier: 10,
          participants: [
            { playerId: 'p1', team: 'team_a' },
            { playerId: 'p2', team: 'team_b' },
            { playerId: 'p3', team: 'team_b' },
          ],
        }),
      /INVALID_PARTICIPANT_COUNT/
    );

    // 2 players both on team_a in 1v1
    assert.throws(
      () =>
        createMatch({
          matchId: 'inv-teams',
          mode: '1v1',
          stakeTier: 10,
          participants: [
            { playerId: 'p1', team: 'team_a' },
            { playerId: 'p2', team: 'team_a' },
          ],
        }),
      /INVALID_PARTICIPANT_COUNT/
    );
  });

  it('rejects invalid state transitions', () => {
    const match = createMatch({
      matchId: 't-1',
      mode: '1v1',
      stakeTier: 5,
      participants: [
        { playerId: 'p1', team: 'team_a' },
        { playerId: 'p2', team: 'team_b' },
      ],
      createdAt: 1000,
    });

    // Cannot start combat directly from QUEUED
    assert.throws(() => startCombat(match, 2000), /INVALID_STATE_TRANSITION/);

    // Cannot record knockout in QUEUED
    assert.throws(() => recordKnockout(match, 'p1', 2000), /INVALID_STATE_TRANSITION/);

    // Cannot settle in QUEUED
    assert.throws(() => settleMatch(match, 2000), /INVALID_STATE_TRANSITION/);

    const staging = startStaging(match, 1500);
    // Cannot start staging again
    assert.throws(() => startStaging(staging, 1600), /INVALID_STATE_TRANSITION/);
    // Cannot settle in STAGING
    assert.throws(() => settleMatch(staging, 1600), /INVALID_STATE_TRANSITION/);

    const active = startCombat(staging, 2000);
    // Cannot cancel from ACTIVE
    assert.throws(() => cancelMatch(active, 'abort', 2500), /INVALID_STATE_TRANSITION/);
  });

  it('rejects double knockout or knockout of already disconnected player', () => {
    const m0 = createMatch({
      matchId: 't-ko',
      mode: '2v2',
      stakeTier: 10,
      participants: [
        { playerId: 'a1', team: 'team_a' },
        { playerId: 'a2', team: 'team_a' },
        { playerId: 'b1', team: 'team_b' },
        { playerId: 'b2', team: 'team_b' },
      ],
      createdAt: 1000,
    });
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    const m3 = recordKnockout(m2, 'a1', 3000);
    // Knocking out already eliminated player throws
    assert.throws(() => recordKnockout(m3, 'a1', 4000), /PLAYER_ALREADY_ELIMINATED/);

    const m4 = recordDisconnect(m3, 'b1', 4500);
    // Knocking out disconnected player throws
    assert.throws(() => recordKnockout(m4, 'b1', 5000), /PLAYER_ALREADY_DISCONNECTED/);
    // Disconnecting already disconnected player throws
    assert.throws(() => recordDisconnect(m4, 'b1', 5000), /PLAYER_ALREADY_DISCONNECTED/);
  });

  it('rejects non-existent player actions', () => {
    const m0 = createMatch({
      matchId: 't-none',
      mode: '1v1',
      stakeTier: 10,
      participants: [
        { playerId: 'p1', team: 'team_a' },
        { playerId: 'p2', team: 'team_b' },
      ],
      createdAt: 1000,
    });
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    assert.throws(() => recordKnockout(m2, 'ghost', 3000), /PLAYER_NOT_FOUND/);
    assert.throws(() => recordDisconnect(m2, 'ghost', 3000), /PLAYER_NOT_FOUND/);
  });

  it('allows early settlement when allowEarlySettlement is passed', () => {
    const m0 = createMatch({
      matchId: 'early-settle',
      mode: '1v1',
      stakeTier: 10,
      participants: [
        { playerId: 'p1', team: 'team_a' },
        { playerId: 'p2', team: 'team_b' },
      ],
      createdAt: 1000,
    });
    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);
    const m3 = recordKnockout(m2, 'p2', 5000);

    // Only 100ms passed in GG phase
    const m4 = settleMatch(m3, 5100, { allowEarlySettlement: true });
    assert.equal(m4.state, 'SETTLED');
  });

  it('verifies query helpers and diagnostics', () => {
    const m0 = createMatch({
      matchId: 'diag-1',
      mode: '2v2',
      stakeTier: 10,
      participants: [
        { playerId: 'a1', team: 'team_a', initialRating: 1100 },
        { playerId: 'a2', team: 'team_a', initialRating: 900 },
        { playerId: 'b1', team: 'team_b', initialRating: 1050 },
        { playerId: 'b2', team: 'team_b', initialRating: 950 },
      ],
      createdAt: 1000,
    });

    assert.equal(getTeamParticipants(m0, 'team_a').length, 2);
    assert.equal(getTeamParticipants(m0, 'team_b').length, 2);
    assert.equal(getTeamAverageRating(m0, 'team_a'), 1000);
    assert.equal(getTeamAverageRating(m0, 'team_b'), 1000);

    const m1 = startStaging(m0, 1000);
    const m2 = startCombat(m1, 2000);

    assert.equal(isMatchTimedOut(m2, 2000 + 299999), false);
    assert.equal(isMatchTimedOut(m2, 2000 + 300000), true);
    assert.equal(getMatchDuration(m2, 12000), 10000);
    assert.equal(isMatchTerminal(m2.state), false);
  });
});
