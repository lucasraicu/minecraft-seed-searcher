/**
 * Streak Powers & Gladiator Ascension Logic - Comprehensive Unit & Invariant Contract Tests
 *
 * Verifies:
 * 1. Streak Progression & Domain Isolation:
 *    - Only committed eligible wilderness bounty kills increment Slayer kills and current streak.
 *    - Arena Colosseum matches (wins, losses, knockouts, draws) NEVER increment or reset wilderness streaks.
 *    - Ineligible/unsanctioned/self kills produce zero changes.
 *    - Streak resets to 0 on: wilderness PvP death, wilderness PvE death (mobs/fall/lava/void),
 *      and tagged combat disconnect execution.
 *    - `killStreakBest` is permanently recorded and NEVER resets (persists across deaths and Ascension).
 * 2. Progressive Streak Powers:
 *    - Streak 0-2: No special powers.
 *    - Streak 3-4: White wind trail, on kill Speed I (5s) + full hunger/saturation refill, killing spree cue.
 *    - Streak 5-6: Active Speed II + Night Vision, Flame Strikes (2.5s burn), on kill hunger and saturation refill
 *                  (4 HP, 30s refresh, does not stack infinitely) + hunger refill. 5th kill triggers Rampage
 *                  announcement and 50-coin civic bounty qualification.
 *    - Streak 7-9: Thunderclap Crits (jump crits inflict Slowness I for 2s), passive Strength I, Phoenix Defiance 1-time lifeline,
 *                  Hunter Radar Overdrive (updates accelerate from 30s to 5s).
 *    - Streak 10: Gladiator Ascension! 200-coin Treasury Jackpot, sweeps active civic + player bounties
 *                  (up to 300 coins total), global announcement, Hall of Fame induction, graceful retirement
 *                  resetting current streak to 0 while preserving best streak >= 10.
 * 3. Arena Perk Suppression:
 *    - Colosseum arena matches strictly suppress ALL streak perks: no Speed, no Night Vision,
 *      no Flame Strikes, no Absorption, no Slowness, and NO Phoenix Defiance.
 *    - `evaluateEffectivePowers(streak, inArena)` returns zeroed perks when inArena is true.
 * 4. Phoenix Defiance Mechanics:
 *    - Strictly ONE-TIME per streak lifeline.
 *    - Intercepts lethal damage, restores 4 hearts (8 HP), grants Speed II (4s), pushes ~5 blocks.
 *    - Cannot trigger a second time on the same streak.
 *    - Suppressed in Arena (does not trigger, does not consume).
 * 5. Invariant & Immutability Guarantees:
 *    - Deeply frozen results, pure calculations, safe numeric assertions.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  // Constants
  STREAK_TIER_NONE_MAX,
  STREAK_TIER_WIND_TRAIL_MIN,
  STREAK_TIER_WIND_TRAIL_MAX,
  STREAK_TIER_RAMPAGE_MIN,
  STREAK_TIER_RAMPAGE_MAX,
  STREAK_TIER_THUNDERCLAP_MIN,
  STREAK_TIER_THUNDERCLAP_MAX,
  ASCENSION_STREAK_THRESHOLD,
  ASCENSION_JACKPOT_TREASURY_COINS,
  CIVIC_BOUNTY_RAMPAGE_COINS,
  MAX_PLAYER_BOUNTY_ON_HEAD_COINS,
  MAX_ASCENSION_TOTAL_SWEEP_COINS,
  TIER_3_KILL_SPEED_LEVEL,
  TIER_3_KILL_SPEED_DURATION_SECONDS,
  TIER_5_PASSIVE_SPEED_LEVEL,
  TIER_5_FLAME_STRIKES_DURATION_SECONDS,
  TIER_5_KILL_ABSORPTION_HEARTS,
  TIER_5_KILL_ABSORPTION_HP,
  TIER_5_KILL_ABSORPTION_DURATION_SECONDS,
  TIER_7_THUNDERCLAP_SLOWNESS_LEVEL,
  TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS,
  TIER_7_PASSIVE_STRENGTH_LEVEL,
  passiveStrengthLevel,
  PHOENIX_HP_RESTORED,
  PHOENIX_SPEED_LEVEL,
  PHOENIX_SPEED_DURATION_SECONDS,
  PHOENIX_KNOCKBACK_BLOCKS,
  PHOENIX_SOUND_CUE,
  HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,
  HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS,
  // State & Functions
  StreakPowersError,
  createInitialStreakState,
  freezeStreakState,
  evaluateEffectivePowers,
  evaluateMeleeHit,
  canTriggerPhoenix,
  processPhoenixLifeline,
  processStreakReset,
  processArenaMatch,
  processWildernessBountyKill,
  formatAscensionAnnouncement,
  formatRampageAnnouncement,
  formatKillingSpreeAnnouncement,
  formatPhoenixAnnouncement,
  // Types
  type PlayerStreakState,
} from '../../src/core/streak_powers.js';

describe('Streak Powers & Gladiator Ascension Engine', () => {

  // ==========================================================================
  // 0. Authoritative Constants Verification
  // ==========================================================================
  describe('Authoritative Constants Verification', () => {
    it('exports correct streak thresholds and economic constants', () => {
      assert.equal(STREAK_TIER_NONE_MAX, 2);
      assert.equal(STREAK_TIER_WIND_TRAIL_MIN, 3);
      assert.equal(STREAK_TIER_WIND_TRAIL_MAX, 4);
      assert.equal(STREAK_TIER_RAMPAGE_MIN, 5);
      assert.equal(STREAK_TIER_RAMPAGE_MAX, 6);
      assert.equal(STREAK_TIER_THUNDERCLAP_MIN, 7);
      assert.equal(STREAK_TIER_THUNDERCLAP_MAX, 9);
      assert.equal(ASCENSION_STREAK_THRESHOLD, 10);
      assert.equal(ASCENSION_JACKPOT_TREASURY_COINS, 200);
      assert.equal(CIVIC_BOUNTY_RAMPAGE_COINS, 50);
      assert.equal(MAX_PLAYER_BOUNTY_ON_HEAD_COINS, 50);
      assert.equal(MAX_ASCENSION_TOTAL_SWEEP_COINS, 300);
      assert.equal(TIER_3_KILL_SPEED_LEVEL, 1);
      assert.equal(TIER_3_KILL_SPEED_DURATION_SECONDS, 5.0);
      assert.equal(TIER_5_PASSIVE_SPEED_LEVEL, 2);
      assert.equal(TIER_5_FLAME_STRIKES_DURATION_SECONDS, 2.5);
      // The on-kill absorption shield was removed (device findings); the constants stay at zero.
      assert.equal(TIER_5_KILL_ABSORPTION_HEARTS, 0);
      assert.equal(TIER_5_KILL_ABSORPTION_HP, 0);
      assert.equal(TIER_5_KILL_ABSORPTION_DURATION_SECONDS, 0);
      assert.equal(TIER_7_PASSIVE_STRENGTH_LEVEL, 1);
      assert.equal(TIER_7_THUNDERCLAP_SLOWNESS_LEVEL, 1);
      assert.equal(TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS, 2.0);
      assert.equal(PHOENIX_HP_RESTORED, 8);
      assert.equal(PHOENIX_SPEED_LEVEL, 2);
      assert.equal(PHOENIX_SPEED_DURATION_SECONDS, 4.0);
      assert.equal(PHOENIX_KNOCKBACK_BLOCKS, 5.0);
      assert.equal(PHOENIX_SOUND_CUE, 'TEMPLE_GONG');
      assert.equal(HUNTER_RADAR_INTERVAL_NORMAL_SECONDS, 30);
      assert.equal(HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS, 5);
    });
  });

  // ==========================================================================
  // 1. Initial State & Basic Validations
  // ==========================================================================
  describe('State Initialization & Immutability', () => {
    it('creates a clean initial state with zero streak and preserved identities', () => {
      const state = createInitialStreakState('player_123', 'GladiatorAlex');

      assert.equal(state.accountId, 'player_123');
      assert.equal(state.displayName, 'GladiatorAlex');
      assert.equal(state.currentStreak, 0);
      assert.equal(state.killStreakBest, 0);
      assert.equal(state.slayerKillsTotal, 0);
      assert.equal(state.phoenixAvailable, false);
      assert.equal(state.phoenixConsumedThisStreak, false);
      assert.equal(state.totalAscensions, 0);
      assert.equal(state.lastAscensionTimestamp, undefined);
      assert.ok(Object.isFrozen(state));
    });

    it('rejects empty or invalid account IDs', () => {
      assert.throws(() => createInitialStreakState(''), StreakPowersError);
      assert.throws(() => createInitialStreakState('   '), StreakPowersError);
      assert.throws(() => createInitialStreakState(null as unknown as string), StreakPowersError);
    });

    it('freezes state clones preventing caller mutation', () => {
      const state = createInitialStreakState('p1', 'Alex');
      const frozen = freezeStreakState(state);
      assert.ok(Object.isFrozen(frozen));
      assert.throws(() => {
        // @ts-expect-error mutating frozen property
        frozen.currentStreak = 5;
      });
    });
  });

  // ==========================================================================
  // 2. Arena Perk Suppression & Evaluation
  // ==========================================================================
  describe('Arena Perk Suppression', () => {
    it('strictly suppresses ALL perks inside rated arena across all streaks', () => {
      const testStreaks = [0, 1, 3, 5, 7, 9, 10, 20];

      for (const streak of testStreaks) {
        const arenaPowers = evaluateEffectivePowers(streak, true);

        assert.equal(arenaPowers.inArena, true);
        assert.equal(arenaPowers.streak, streak);
        assert.equal(arenaPowers.speedBuffLevel, 0, `Speed should be 0 in arena at streak ${streak}`);
        assert.equal(arenaPowers.hasNightVision, false, `Night vision suppressed in arena at streak ${streak}`);
        assert.equal(arenaPowers.flameStrikesEnabled, false, `Flame strikes suppressed in arena at streak ${streak}`);
        assert.equal(arenaPowers.flameStrikesDurationSeconds, 0);
        assert.equal(arenaPowers.thunderclapCritsEnabled, false, `Thunderclap suppressed in arena at streak ${streak}`);
        assert.equal(arenaPowers.thunderclapSlownessLevel, 0);
        assert.equal(arenaPowers.thunderclapSlownessDurationSeconds, 0);
        assert.equal(arenaPowers.onKillSpeedLevel, 0);
        assert.equal(arenaPowers.onKillSpeedDurationSeconds, 0);
        assert.equal(arenaPowers.onKillHungerRefill, false);
        assert.equal(arenaPowers.onKillSaturationRefill, false);
        assert.equal(arenaPowers.onKillAbsorptionHearts, 0);
        assert.equal(arenaPowers.onKillAbsorptionHp, 0);
        assert.equal(arenaPowers.onKillAbsorptionDurationSeconds, 0);
        assert.equal(arenaPowers.phoenixDefianceEligible, false, `Phoenix suppressed in arena at streak ${streak}`);
        assert.equal(arenaPowers.hunterRadarIntervalSeconds, HUNTER_RADAR_INTERVAL_NORMAL_SECONDS);
        assert.equal(arenaPowers.whiteWindTrail, false);
        assert.equal(arenaPowers.fieryAura, false);
        assert.equal(arenaPowers.civicBountyQualified, false);
      }
    });

    it('suppresses melee hit perks (Flame Strikes and Slowness) inside arena', () => {
      const hitResult = evaluateMeleeHit(10, true, true);
      assert.equal(hitResult.inArena, true);
      assert.equal(hitResult.igniteEnemies, false);
      assert.equal(hitResult.igniteDurationSeconds, 0);
      assert.equal(hitResult.inflictSlowness, false);
      assert.equal(hitResult.slownessLevel, 0);
      assert.equal(hitResult.slownessDurationSeconds, 0);
    });

    it('strictly isolates Colosseum match outcomes from wilderness streaks', () => {
      let state = createInitialStreakState('player_1', 'Champion');
      // Advance to streak 6 in wilderness
      for (let i = 1; i <= 6; i++) {
        const killRes = processWildernessBountyKill(state, {
          killerAccountId: 'player_1',
          killerDisplayName: 'Champion',
          victimAccountId: `victim_${i}`,
          victimDisplayName: `Victim ${i}`,
          isEligibleWildernessBounty: true,
          timestamp: 1000 + i,
        });
        state = killRes.newState;
      }
      assert.equal(state.currentStreak, 6);
      assert.equal(state.slayerKillsTotal, 6);

      // Arena match outcomes
      const arenaWin = processArenaMatch(state, { accountId: 'player_1', outcomeType: 'WIN', timestamp: 2000 });
      assert.equal(arenaWin.isolated, true);
      assert.equal(arenaWin.stateUnchanged, true);
      assert.equal(arenaWin.newState.currentStreak, 6);
      assert.equal(arenaWin.newState.slayerKillsTotal, 6);

      const arenaLoss = processArenaMatch(state, { accountId: 'player_1', outcomeType: 'LOSS', timestamp: 2001 });
      assert.equal(arenaLoss.newState.currentStreak, 6);

      const arenaKO = processArenaMatch(state, { accountId: 'player_1', outcomeType: 'KNOCKOUT', timestamp: 2002 });
      assert.equal(arenaKO.newState.currentStreak, 6);

      const arenaDraw = processArenaMatch(state, { accountId: 'player_1', outcomeType: 'DRAW', timestamp: 2003 });
      assert.equal(arenaDraw.newState.currentStreak, 6);
    });
  });

  // ==========================================================================
  // 3. Wilderness Streak Progression & Power Tiers
  // ==========================================================================
  describe('Wilderness Streak Progression', () => {
    it('evaluates Streak 0–2: No special powers', () => {
      for (const streak of [0, 1, 2]) {
        const powers = evaluateEffectivePowers(streak, false);
        assert.equal(powers.speedBuffLevel, 0);
        assert.equal(powers.hasNightVision, false);
        assert.equal(powers.flameStrikesEnabled, false);
        assert.equal(powers.thunderclapCritsEnabled, false);
        assert.equal(powers.onKillSpeedLevel, 0);
        assert.equal(powers.onKillHungerRefill, false);
        assert.equal(powers.onKillAbsorptionHearts, 0);
        assert.equal(powers.phoenixDefianceEligible, false);
        assert.equal(powers.hunterRadarIntervalSeconds, 30);
        assert.equal(powers.whiteWindTrail, false);
        assert.equal(powers.fieryAura, false);
        assert.equal(powers.civicBountyQualified, false);
      }
    });

    it('evaluates Streak 3–4: White wind trail, Speed I (5s) on kill + hunger refill', () => {
      for (const streak of [3, 4]) {
        const powers = evaluateEffectivePowers(streak, false);
        assert.equal(powers.whiteWindTrail, true);
        assert.equal(powers.fieryAura, false);
        assert.equal(powers.speedBuffLevel, 0, 'No persistent speed buff yet in tier 3-4');
        assert.equal(powers.hasNightVision, false);
        assert.equal(powers.flameStrikesEnabled, false);
        assert.equal(powers.onKillSpeedLevel, TIER_3_KILL_SPEED_LEVEL);
        assert.equal(powers.onKillSpeedDurationSeconds, TIER_3_KILL_SPEED_DURATION_SECONDS);
        assert.equal(powers.onKillHungerRefill, true);
        assert.equal(powers.onKillSaturationRefill, true);
        assert.equal(powers.onKillAbsorptionHearts, 0);
        assert.equal(powers.phoenixDefianceEligible, false);
        assert.equal(powers.hunterRadarIntervalSeconds, 30);
        assert.equal(powers.civicBountyQualified, false);
      }
    });

    it('evaluates Streak 5–6: Speed II + Night Vision, Flame Strikes, hunger and saturation refill on kill', () => {
      for (const streak of [5, 6]) {
        const powers = evaluateEffectivePowers(streak, false);
        assert.equal(powers.whiteWindTrail, true);
        assert.equal(powers.fieryAura, false, 'the fiery aura was removed');
        assert.equal(powers.speedBuffLevel, 2);
        assert.equal(passiveStrengthLevel(streak, false), 0, 'no Strength before 7 kills');
        assert.equal(powers.hasNightVision, true);
        assert.equal(powers.flameStrikesEnabled, true);
        assert.equal(powers.flameStrikesDurationSeconds, TIER_5_FLAME_STRIKES_DURATION_SECONDS);
        assert.equal(powers.thunderclapCritsEnabled, false);
        assert.equal(powers.onKillAbsorptionHearts, 0);
        assert.equal(powers.onKillAbsorptionHp, 0);
        assert.equal(powers.onKillAbsorptionDurationSeconds, 0);
        assert.equal(powers.onKillHungerRefill, true);
        assert.equal(powers.phoenixDefianceEligible, false);
        assert.equal(powers.hunterRadarIntervalSeconds, 30);
        assert.equal(powers.civicBountyQualified, true);
      }

      // Melee evaluation in tier 5
      const meleeHit = evaluateMeleeHit(5, false, false);
      assert.equal(meleeHit.igniteEnemies, true);
      assert.equal(meleeHit.igniteDurationSeconds, 2.5);
      assert.equal(meleeHit.inflictSlowness, false);
    });

    it('evaluates Streak 7–9: Thunderclap Crits, Phoenix Defiance eligible, Radar Overdrive 5s', () => {
      for (const streak of [7, 8, 9]) {
        const powers = evaluateEffectivePowers(streak, false, false);
        assert.equal(powers.speedBuffLevel, 2);
        assert.equal(powers.onKillAbsorptionHearts, 0);
        assert.equal(powers.fieryAura, false);
        assert.equal(passiveStrengthLevel(streak, false), 1, 'Strength I from 7 kills');
        assert.equal(passiveStrengthLevel(streak, true), 0, 'no Strength in the Colosseum');
        assert.equal(powers.hasNightVision, true);
        assert.equal(powers.flameStrikesEnabled, true);
        assert.equal(powers.thunderclapCritsEnabled, true);
        assert.equal(powers.thunderclapSlownessLevel, TIER_7_THUNDERCLAP_SLOWNESS_LEVEL);
        assert.equal(powers.thunderclapSlownessDurationSeconds, TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS);
        assert.equal(powers.phoenixDefianceEligible, true);
        assert.equal(powers.hunterRadarIntervalSeconds, HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS);
        assert.equal(powers.civicBountyQualified, true);
      }

      // Jump crit evaluation in tier 7
      const normalHit = evaluateMeleeHit(7, false, false);
      assert.equal(normalHit.igniteEnemies, true);
      assert.equal(normalHit.inflictSlowness, false, 'Non-jump crit does not inflict slowness');

      const jumpCrit = evaluateMeleeHit(7, false, true);
      assert.equal(jumpCrit.igniteEnemies, true);
      assert.equal(jumpCrit.inflictSlowness, true);
      assert.equal(jumpCrit.slownessLevel, 1);
      assert.equal(jumpCrit.slownessDurationSeconds, 2.0);
    });
  });

  // ==========================================================================
  // 4. Kill-by-Kill Lifecycle & Milestone Triggers
  // ==========================================================================
  describe('Full Kill Progression from 0 to 10', () => {
    it('steps sequentially through kills 1 to 10 and triggers all milestone rewards', () => {
      let state = createInitialStreakState('fighter_1', 'Conan');

      // Kill 1
      const res1 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_1',
        victimDisplayName: 'Victim 1',
        isEligibleWildernessBounty: true,
        timestamp: 1000,
      });
      assert.equal(res1.success, true);
      assert.equal(res1.newState.currentStreak, 1);
      assert.equal(res1.newState.slayerKillsTotal, 1);
      assert.equal(res1.newState.killStreakBest, 1);
      assert.equal(res1.killRewards, null);
      assert.equal(res1.isKillingSpree, false);
      assert.equal(res1.isRampage, false);
      assert.equal(res1.isAscension, false);
      state = res1.newState;

      // Kill 2
      const res2 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_2',
        victimDisplayName: 'Victim 2',
        isEligibleWildernessBounty: true,
        timestamp: 2000,
      });
      assert.equal(res2.newState.currentStreak, 2);
      assert.equal(res2.killRewards, null);
      state = res2.newState;

      // Kill 3: Killing Spree!
      const res3 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_3',
        victimDisplayName: 'Victim 3',
        isEligibleWildernessBounty: true,
        timestamp: 3000,
      });
      assert.equal(res3.newState.currentStreak, 3);
      assert.equal(res3.isKillingSpree, true);
      assert.equal(res3.killingSpreeAnnouncement, '§e[STREAK] Conan is on a 3-Kill Streak!');
      assert.notEqual(res3.killRewards, null);
      assert.equal(res3.killRewards?.speedGranted, true);
      assert.equal(res3.killRewards?.speedLevel, 1);
      assert.equal(res3.killRewards?.speedDurationSeconds, 5.0);
      assert.equal(res3.killRewards?.hungerRefilled, true);
      assert.equal(res3.killRewards?.saturationRefilled, true);
      assert.equal(res3.killRewards?.absorptionGranted, false);
      state = res3.newState;

      // Kill 4
      const res4 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_4',
        victimDisplayName: 'Victim 4',
        isEligibleWildernessBounty: true,
        timestamp: 4000,
      });
      assert.equal(res4.newState.currentStreak, 4);
      assert.equal(res4.isKillingSpree, false);
      assert.equal(res4.killRewards?.speedGranted, true);
      state = res4.newState;

      // Kill 5: Rampage & Civic Bounty!
      const res5 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_5',
        victimDisplayName: 'Victim 5',
        isEligibleWildernessBounty: true,
        timestamp: 5000,
      });
      assert.equal(res5.newState.currentStreak, 5);
      assert.equal(res5.isRampage, true);
      assert.equal(res5.rampageAnnouncement, '§c[RAMPAGE] Conan is on a 5-Kill Rampage! A 50-Coin Civic Bounty has been issued!');
      assert.equal(res5.civicBountyStaked, true);
      assert.equal(res5.civicBountyAmount, 50);
      assert.equal(res5.killRewards?.absorptionGranted, false);
      assert.equal(res5.killRewards?.absorptionHearts, 0);
      assert.equal(res5.killRewards?.hungerRefilled, true);
      assert.equal(res5.killRewards?.saturationRefilled, true);
      assert.equal(res5.effectivePowers.hasNightVision, true);
      assert.equal(res5.effectivePowers.flameStrikesEnabled, true);
      state = res5.newState;

      // Kill 6: Absorption refreshes, does not stack infinitely
      const res6 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_6',
        victimDisplayName: 'Victim 6',
        isEligibleWildernessBounty: true,
        timestamp: 6000,
      });
      assert.equal(res6.newState.currentStreak, 6);
      assert.equal(res6.isRampage, false);
      assert.equal(res6.killRewards?.absorptionGranted, false);
      assert.equal(res6.killRewards?.hungerRefilled, true);
      assert.equal(res6.killRewards?.saturationRefilled, true);
      state = res6.newState;

      // Kill 7: Thunderclap Crits + Phoenix Defiance armed + Radar Overdrive
      const res7 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_7',
        victimDisplayName: 'Victim 7',
        isEligibleWildernessBounty: true,
        timestamp: 7000,
      });
      assert.equal(res7.newState.currentStreak, 7);
      assert.equal(res7.newState.phoenixAvailable, true);
      assert.equal(res7.newState.phoenixConsumedThisStreak, false);
      assert.equal(res7.effectivePowers.thunderclapCritsEnabled, true);
      assert.equal(res7.effectivePowers.hunterRadarIntervalSeconds, 5);
      state = res7.newState;

      // Kill 8 & 9
      const res8 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_8',
        victimDisplayName: 'Victim 8',
        isEligibleWildernessBounty: true,
        timestamp: 8000,
      });
      state = res8.newState;
      assert.equal(state.currentStreak, 8);
      assert.equal(state.phoenixAvailable, true);

      const res9 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_9',
        victimDisplayName: 'Victim 9',
        isEligibleWildernessBounty: true,
        timestamp: 9000,
      });
      state = res9.newState;
      assert.equal(state.currentStreak, 9);

      // Kill 10: Gladiator Ascension!
      const res10 = processWildernessBountyKill(state, {
        killerAccountId: 'fighter_1',
        killerDisplayName: 'Conan',
        victimAccountId: 'victim_10',
        victimDisplayName: 'Victim 10',
        isEligibleWildernessBounty: true,
        activeCivicBountyOnKiller: 50,
        activePlayerBountyOnKiller: 50,
        timestamp: 10000,
      });

      assert.equal(res10.isAscension, true);
      assert.notEqual(res10.ascensionResult, null);
      const asc = res10.ascensionResult!;
      assert.equal(asc.achieved, true);
      assert.equal(asc.treasuryJackpotCoins, 200);
      assert.equal(asc.civicBountySweptCoins, 50);
      assert.equal(asc.playerBountySweptCoins, 50);
      assert.equal(asc.totalCoinsAwarded, 300); // 200 + 50 + 50 = 300 max
      assert.equal(asc.globalAnnouncement, '§6[ASCENSION] Conan has achieved a 10-Kill Gladiator Ascension!');
      assert.equal(asc.hallOfFameEntry.accountId, 'fighter_1');
      assert.equal(asc.hallOfFameEntry.displayName, 'Conan');
      assert.equal(asc.hallOfFameEntry.streakRetired, 10);
      assert.equal(asc.hallOfFameEntry.totalCoinsAwarded, 300);
      assert.equal(asc.hallOfFameEntry.ascensionNumber, 1);
      assert.equal(asc.activeBountiesCleared, true);

      // Graceful retirement verification:
      const retiredState = res10.newState;
      assert.equal(retiredState.currentStreak, 0, 'Current streak resets to 0 upon Ascension');
      assert.equal(retiredState.killStreakBest, 10, 'Best streak permanently retained as at least 10');
      assert.equal(retiredState.slayerKillsTotal, 10, 'Slayer kills permanently preserved');
      assert.equal(retiredState.totalAscensions, 1);
      assert.equal(retiredState.lastAscensionTimestamp, 10000);
      assert.equal(retiredState.phoenixAvailable, false);
      assert.equal(retiredState.phoenixConsumedThisStreak, false);

      // Streak powers reset to 0:
      assert.equal(res10.effectivePowers.streak, 0);
      assert.equal(res10.effectivePowers.speedBuffLevel, 0);
      assert.equal(res10.effectivePowers.hasNightVision, false);
      assert.equal(res10.effectivePowers.flameStrikesEnabled, false);
      assert.equal(res10.effectivePowers.whiteWindTrail, false);
    });
  });

  // ==========================================================================
  // 5. Ineligible Kills & Filtering
  // ==========================================================================
  describe('Ineligible Combat Events', () => {
    it('refuses to increment on non-bounty wilderness kills', () => {
      const state = createInitialStreakState('p1', 'Alex');
      const res = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'Alex',
        victimAccountId: 'p2',
        victimDisplayName: 'Bob',
        isEligibleWildernessBounty: false, // unsanctioned random kill
        timestamp: 1234,
      });

      assert.equal(res.success, false);
      assert.equal(res.ineligibleReason, 'NOT_ELIGIBLE_WILDERNESS_BOUNTY');
      assert.equal(res.newState.currentStreak, 0);
      assert.equal(res.newState.slayerKillsTotal, 0);
    });

    it('refuses to increment when inArena is true', () => {
      const state = createInitialStreakState('p1', 'Alex');
      const res = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'Alex',
        victimAccountId: 'p2',
        victimDisplayName: 'Bob',
        isEligibleWildernessBounty: true,
        inArena: true,
        timestamp: 1234,
      });

      assert.equal(res.success, false);
      assert.equal(res.ineligibleReason, 'ARENA_MATCH_ISOLATED');
      assert.equal(res.newState.currentStreak, 0);
    });

    it('disallows self-kills / suicide', () => {
      const state = createInitialStreakState('p1', 'Alex');
      const res = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'Alex',
        victimAccountId: 'p1',
        victimDisplayName: 'Alex',
        isEligibleWildernessBounty: true,
        timestamp: 1234,
      });

      assert.equal(res.success, false);
      assert.equal(res.ineligibleReason, 'SELF_KILL_DISALLOWED');
      assert.equal(res.newState.currentStreak, 0);
    });
  });

  // ==========================================================================
  // 6. Phoenix Defiance Lifeline Mechanics
  // ==========================================================================
  describe('Phoenix Defiance Lifeline', () => {
    it('rejects trigger when streak is under 7', () => {
      const state = { ...createInitialStreakState('p1', 'Alex'), currentStreak: 6 };
      const res = processPhoenixLifeline(state, false);

      assert.equal(res.triggered, false);
      assert.equal(res.reason, 'INSUFFICIENT_STREAK');
      assert.equal(res.updatedState.currentStreak, 6);
    });

    it('strictly suppresses Phoenix Defiance inside arena even with streak >= 7', () => {
      const state = {
        ...createInitialStreakState('p1', 'Alex'),
        currentStreak: 8,
        phoenixAvailable: true,
      };

      const res = processPhoenixLifeline(state, true);
      assert.equal(res.triggered, false);
      assert.equal(res.reason, 'SUPPRESSED_IN_ARENA');
      assert.equal(res.updatedState.phoenixAvailable, true, 'Phoenix not consumed when suppressed in arena');
    });

    it('successfully triggers in wilderness: restores 8 HP (4 hearts), Speed II (4s), pushes 5 blocks', () => {
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'PhoenixHero',
        currentStreak: 8,
        killStreakBest: 8,
        slayerKillsTotal: 8,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
        totalAscensions: 0,
      };

      assert.equal(canTriggerPhoenix(state, false), true);

      const res = processPhoenixLifeline(state, false);
      assert.equal(res.triggered, true);
      assert.equal(res.effects?.damageIntercepted, true);
      assert.equal(res.effects?.hpRestored, 8); // 4 hearts = 8 HP
      assert.equal(res.effects?.speedLevel, 2); // Speed II
      assert.equal(res.effects?.speedDurationSeconds, 4.0);
      assert.equal(res.effects?.knockbackPushBlocks, 5.0);
      assert.equal(res.effects?.soundCue, 'TEMPLE_GONG');
      assert.equal(res.effects?.announcement, '§6[PHOENIX] Phoenix Defiance activated! Fatal blow intercepted for PhoenixHero.');

      const updated = res.updatedState;
      assert.equal(updated.currentStreak, 8, 'Player survives - streak is not reset!');
      assert.equal(updated.phoenixAvailable, false);
      assert.equal(updated.phoenixConsumedThisStreak, true);

      // Verify cannot trigger a second time on the same streak
      assert.equal(canTriggerPhoenix(updated, false), false);
      const secondHitRes = processPhoenixLifeline(updated, false);
      assert.equal(secondHitRes.triggered, false);
      assert.equal(secondHitRes.reason, 'ALREADY_CONSUMED_THIS_STREAK');
    });

    it('does NOT re-arm Phoenix on subsequent kills within the same streak', () => {
      // Player had streak 7, used Phoenix
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'PhoenixHero',
        currentStreak: 7,
        killStreakBest: 7,
        slayerKillsTotal: 7,
        phoenixAvailable: false,
        phoenixConsumedThisStreak: true,
        totalAscensions: 0,
      };

      // Player gets 8th kill
      const killRes = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'PhoenixHero',
        victimAccountId: 'victim_8',
        victimDisplayName: 'Victim 8',
        isEligibleWildernessBounty: true,
        timestamp: 8888,
      });

      assert.equal(killRes.newState.currentStreak, 8);
      assert.equal(killRes.newState.phoenixConsumedThisStreak, true, 'Remains consumed on this streak');
      assert.equal(killRes.newState.phoenixAvailable, false, 'Does not re-arm until next streak');
      assert.equal(killRes.effectivePowers.phoenixDefianceEligible, false);
    });
  });

  // ==========================================================================
  // 7. Death Resets & Best Streak Invariants
  // ==========================================================================
  describe('Death Resets & Best Streak Persistence', () => {
    it('resets current streak on wilderness PvP death while permanently preserving killStreakBest', () => {
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Alex',
        currentStreak: 7,
        killStreakBest: 7,
        slayerKillsTotal: 25,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
        totalAscensions: 1,
      };

      const resetRes = processStreakReset(state, 'WILDERNESS_PVP_DEATH');
      assert.equal(resetRes.resetOccurred, true);
      assert.equal(resetRes.cause, 'WILDERNESS_PVP_DEATH');
      assert.equal(resetRes.previousStreak, 7);
      assert.equal(resetRes.newState.currentStreak, 0);
      assert.equal(resetRes.newState.killStreakBest, 7, 'killStreakBest NEVER resets');
      assert.equal(resetRes.newState.slayerKillsTotal, 25, 'slayerKillsTotal preserved');
      assert.equal(resetRes.newState.phoenixAvailable, false);
      assert.equal(resetRes.newState.phoenixConsumedThisStreak, false);
      assert.equal(resetRes.newState.totalAscensions, 1);
    });

    it('resets current streak on wilderness PvE death (mobs/fall/lava/void)', () => {
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Alex',
        currentStreak: 9,
        killStreakBest: 9,
        slayerKillsTotal: 30,
        phoenixAvailable: false,
        phoenixConsumedThisStreak: true,
        totalAscensions: 0,
      };

      const resetRes = processStreakReset(state, 'WILDERNESS_PVE_DEATH');
      assert.equal(resetRes.newState.currentStreak, 0);
      assert.equal(resetRes.newState.killStreakBest, 9);
      assert.equal(resetRes.newState.phoenixConsumedThisStreak, false, 'Reset clears consumption flag for next streak');
    });

    it('resets current streak on tagged disconnect execution', () => {
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Alex',
        currentStreak: 5,
        killStreakBest: 12, // from earlier ascension
        slayerKillsTotal: 40,
        phoenixAvailable: false,
        phoenixConsumedThisStreak: false,
        totalAscensions: 1,
      };

      const resetRes = processStreakReset(state, 'TAGGED_DISCONNECT_EXECUTION');
      assert.equal(resetRes.newState.currentStreak, 0);
      assert.equal(resetRes.newState.killStreakBest, 12, 'Higher best streak retained');
    });

    it('persists best streak across death after an Ascension', () => {
      // Player ascended (best streak 10), then reached streak 4, then died
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Gladiator',
        currentStreak: 4,
        killStreakBest: 10,
        slayerKillsTotal: 14,
        phoenixAvailable: false,
        phoenixConsumedThisStreak: false,
        totalAscensions: 1,
      };

      const resetRes = processStreakReset(state, 'WILDERNESS_PVP_DEATH');
      assert.equal(resetRes.newState.currentStreak, 0);
      assert.equal(resetRes.newState.killStreakBest, 10, 'Still 10, never lowered');
    });
  });

  // ==========================================================================
  // 8. Ascension Sweep Calculations & Multiple Ascensions
  // ==========================================================================
  describe('Gladiator Ascension Bounty Sweep Calculations', () => {
    it('requires verified collateral and sweeps 0 civic coins when collateral evidence is absent', () => {
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Titan',
        currentStreak: 9,
        killStreakBest: 9,
        slayerKillsTotal: 9,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
        totalAscensions: 0,
      };

      const res = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'Titan',
        victimAccountId: 'victim_10',
        victimDisplayName: 'Victim 10',
        isEligibleWildernessBounty: true,
        // activeCivicBountyOnKiller is omitted!
        timestamp: 50000,
      });

      assert.equal(res.isAscension, true);
      assert.equal(res.ascensionResult?.treasuryJackpotCoins, 200);
      assert.equal(res.ascensionResult?.civicBountySweptCoins, 0); // Strictly 0, not 50!
      assert.equal(res.ascensionResult?.playerBountySweptCoins, 0);
      assert.equal(res.ascensionResult?.totalCoinsAwarded, 200);
      assert.equal(res.ascensionResult?.activeBountiesCleared, false);
    });

    it('sweeps 50 civic + 0 player bounty = 250 coins total', () => {
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Titan',
        currentStreak: 9,
        killStreakBest: 9,
        slayerKillsTotal: 9,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
        totalAscensions: 0,
      };

      const res = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'Titan',
        victimAccountId: 'victim_10',
        victimDisplayName: 'Victim 10',
        isEligibleWildernessBounty: true,
        activeCivicBountyOnKiller: 50,
        activePlayerBountyOnKiller: 0,
        timestamp: 50000,
      });

      assert.equal(res.isAscension, true);
      assert.equal(res.ascensionResult?.treasuryJackpotCoins, 200);
      assert.equal(res.ascensionResult?.civicBountySweptCoins, 50);
      assert.equal(res.ascensionResult?.playerBountySweptCoins, 0);
      assert.equal(res.ascensionResult?.totalCoinsAwarded, 250);
      assert.equal(res.ascensionResult?.hallOfFameEntry.totalCoinsAwarded, 250);
    });

    it('sweeps 50 civic + 50 player bounty = 300 coins maximum jackpot', () => {
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Titan',
        currentStreak: 9,
        killStreakBest: 9,
        slayerKillsTotal: 9,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
        totalAscensions: 0,
      };

      const res = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'Titan',
        victimAccountId: 'victim_10',
        victimDisplayName: 'Victim 10',
        isEligibleWildernessBounty: true,
        activeCivicBountyOnKiller: 50,
        activePlayerBountyOnKiller: 50,
        timestamp: 50000,
      });

      assert.equal(res.ascensionResult?.totalCoinsAwarded, MAX_ASCENSION_TOTAL_SWEEP_COINS);
      assert.equal(res.ascensionResult?.totalCoinsAwarded, 300);
    });

    it('clamps swept player bounties exceeding the 50-coin cap', () => {
      const state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Titan',
        currentStreak: 9,
        killStreakBest: 9,
        slayerKillsTotal: 9,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
        totalAscensions: 0,
      };

      const res = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'Titan',
        victimAccountId: 'victim_10',
        victimDisplayName: 'Victim 10',
        isEligibleWildernessBounty: true,
        activeCivicBountyOnKiller: 100, // over cap, clamps to 50
        activePlayerBountyOnKiller: 200, // over cap, clamps to 50
        timestamp: 50000,
      });

      assert.equal(res.ascensionResult?.civicBountySweptCoins, 50);
      assert.equal(res.ascensionResult?.playerBountySweptCoins, 50);
      assert.equal(res.ascensionResult?.totalCoinsAwarded, 300);
    });

    it('correctly tracks multiple sequential Ascensions', () => {
      let state: PlayerStreakState = {
        accountId: 'p1',
        displayName: 'Legend',
        currentStreak: 9,
        killStreakBest: 10,
        slayerKillsTotal: 19,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
        totalAscensions: 1, // already ascended once
      };

      const res = processWildernessBountyKill(state, {
        killerAccountId: 'p1',
        killerDisplayName: 'Legend',
        victimAccountId: 'victim_20',
        victimDisplayName: 'Victim 20',
        isEligibleWildernessBounty: true,
        timestamp: 99999,
      });

      assert.equal(res.isAscension, true);
      assert.equal(res.ascensionResult?.hallOfFameEntry.ascensionNumber, 2);
      assert.equal(res.newState.totalAscensions, 2);
      assert.equal(res.newState.slayerKillsTotal, 20);
      assert.equal(res.newState.currentStreak, 0);
    });
  });

  // ==========================================================================
  // 9. Edge Cases & Boundary Conditions
  // ==========================================================================
  describe('Edge Cases & Defense in Depth', () => {
    it('handles negative or invalid streak numbers gracefully in evaluateEffectivePowers', () => {
      const powersNegative = evaluateEffectivePowers(-5, false);
      assert.equal(powersNegative.streak, 0);
      assert.equal(powersNegative.speedBuffLevel, 0);

      const powersNaN = evaluateEffectivePowers(NaN, false);
      assert.equal(powersNaN.streak, 0);
    });

    it('formats announcement strings safely even with whitespace or missing names', () => {
      assert.equal(
        formatAscensionAnnouncement('  '),
        '§6[ASCENSION] Unknown Fighter has achieved a 10-Kill Gladiator Ascension!'
      );
      assert.equal(
        formatRampageAnnouncement('Valkyrie'),
        '§c[RAMPAGE] Valkyrie is on a 5-Kill Rampage! A 50-Coin Civic Bounty has been issued!'
      );
      assert.equal(
        formatKillingSpreeAnnouncement('BladeMaster'),
        '§e[STREAK] BladeMaster is on a 3-Kill Streak!'
      );
      assert.equal(
        formatPhoenixAnnouncement('Hero'),
        '§6[PHOENIX] Phoenix Defiance activated! Fatal blow intercepted for Hero.'
      );
    });
  });
});
