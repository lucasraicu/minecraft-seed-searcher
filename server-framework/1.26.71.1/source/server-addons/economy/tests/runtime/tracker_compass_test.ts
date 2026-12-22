import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  TRACKER_LICENSE_COST,
  NORMAL_SAMPLING_INTERVAL_SECONDS,
  RADAR_OVERDRIVE_INTERVAL_SECONDS,
  RADAR_OVERDRIVE_STREAK_THRESHOLD,
  HEARTBEAT_TRIGGER_RADIUS_BLOCKS,
  HEARTBEAT_RATE_LIMIT_MS,
  HEARTBEAT_WARNING_MESSAGE,
  HEARTBEAT_SOUND_CUE,
  ADRENALINE_SPEED_LEVEL,
  ADRENALINE_SPEED_DURATION_SECONDS,
  ADRENALINE_COOLDOWN_MS,
  EXECUTIONER_SENSE_HP_THRESHOLD,
  EXECUTIONER_SENSE_PARTICLE_ID,
  TURN_THE_TABLES_HEAL_HP,
  TURN_THE_TABLES_HEAL_HEARTS,
  TURN_THE_TABLES_MAX_COIN_TRANSFER,
  DEFAULT_MAX_HP,
  DP_ADRENALINE_COOLDOWN,
  DP_ACCOUNT_ID,
  calculateCardinalDirection,
  formatApproximateDistance,
  formatBiomeName,
  formatTrackerCompassHud,
  getSamplingIntervalSeconds,
  shouldUpdateSample,
  evaluateHeartbeatWarning,
  evaluateAdrenalineDash,
  evaluateExecutionerSense,
  TrackerCompassManager,
  TrackerCompassError,
  isHoldingTrackerCompass,
  getHeldBountyCompassTarget,
  cleanupPlayerBountyCompasses,
  cleanupPlayerBountyCompassesReport,
  renderTrackerCompassHud,
  playHeartbeatSound,
  applyAdrenalineSpeedEffect,
  spawnExecutionerParticles,
  syncPlayerAdrenalineCooldownFromDynamicProperty,
  persistPlayerAdrenalineCooldownToDynamicProperty,
  hasPlayerBountyCompass,
  type BedrockPlayerLike,
  type BedrockDimensionLike,
} from '../../src/runtime/tracker_compass.js';

describe('Tracker Compass & Target Abilities Runtime Suite', () => {
  // ==========================================================================
  // 1. Authoritative Constants & Specifications
  // ==========================================================================
  describe('Authoritative Constants & Parameters', () => {
    it('declares exact license cost and sampling intervals', () => {
      assert.equal(TRACKER_LICENSE_COST, 2);
      assert.equal(NORMAL_SAMPLING_INTERVAL_SECONDS, 30);
      assert.equal(RADAR_OVERDRIVE_INTERVAL_SECONDS, 5);
      assert.equal(RADAR_OVERDRIVE_STREAK_THRESHOLD, 7);
    });

    it('declares exact Heartbeat warning radius, message, and sound cue', () => {
      assert.equal(HEARTBEAT_TRIGGER_RADIUS_BLOCKS, 150);
      assert.equal(HEARTBEAT_RATE_LIMIT_MS, 5000);
      assert.equal(HEARTBEAT_WARNING_MESSAGE, '§c"You feel eyes watching you... a hunter is near."');
      assert.equal(HEARTBEAT_SOUND_CUE, 'note.bass');
    });

    it('declares exact Adrenaline Dash parameters', () => {
      assert.equal(ADRENALINE_SPEED_LEVEL, 2);
      assert.equal(ADRENALINE_SPEED_DURATION_SECONDS, 5.0);
      assert.equal(ADRENALINE_COOLDOWN_MS, 120_000); // 120s
    });

    it('declares exact Executioner Sense parameters', () => {
      assert.equal(EXECUTIONER_SENSE_HP_THRESHOLD, 8); // 4 hearts = 8 HP
      assert.equal(EXECUTIONER_SENSE_PARTICLE_ID, 'minecraft:redstone_ore_dust_particle');
    });

    it('declares exact Turn the Tables parameters', () => {
      assert.equal(TURN_THE_TABLES_HEAL_HP, 6);
      assert.equal(TURN_THE_TABLES_HEAL_HEARTS, 3);
      assert.equal(TURN_THE_TABLES_MAX_COIN_TRANSFER, 5);
      assert.equal(DEFAULT_MAX_HP, 20);
    });
  });

  // ==========================================================================
  // 2. Spatial Approximation & Cardinal Directions
  // ==========================================================================
  describe('Spatial Approximation & Cardinal Directions', () => {
    it('calculates all 8 cardinal directions matching Minecraft coordinates (+X East, +Z South)', () => {
      const origin = { x: 0, z: 0 };

      // North: -Z
      assert.equal(calculateCardinalDirection(origin, { x: 0, z: -100 }), 'North');
      // North-East: +X, -Z
      assert.equal(calculateCardinalDirection(origin, { x: 100, z: -100 }), 'North-East');
      // East: +X
      assert.equal(calculateCardinalDirection(origin, { x: 100, z: 0 }), 'East');
      // South-East: +X, +Z
      assert.equal(calculateCardinalDirection(origin, { x: 100, z: 100 }), 'South-East');
      // South: +Z
      assert.equal(calculateCardinalDirection(origin, { x: 0, z: 100 }), 'South');
      // South-West: -X, +Z
      assert.equal(calculateCardinalDirection(origin, { x: -100, z: 100 }), 'South-West');
      // West: -X
      assert.equal(calculateCardinalDirection(origin, { x: -100, z: 0 }), 'West');
      // North-West: -X, -Z
      assert.equal(calculateCardinalDirection(origin, { x: -100, z: -100 }), 'North-West');

      // Zero delta returns North safely
      assert.equal(calculateCardinalDirection(origin, { x: 0, z: 0 }), 'North');
    });

    it('formats approximate distance rounded to 10m or 50m intervals', () => {
      // 50m resolution (default)
      assert.equal(formatApproximateDistance(348, 50), '~350m');
      assert.equal(formatApproximateDistance(324, 50), '~300m');
      assert.equal(formatApproximateDistance(375, 50), '~400m');
      assert.equal(formatApproximateDistance(12, 50), '~50m'); // Clamped to minimum resolution step

      // 10m resolution
      assert.equal(formatApproximateDistance(44, 10), '~40m');
      assert.equal(formatApproximateDistance(47, 10), '~50m');
      assert.equal(formatApproximateDistance(3, 10), '~10m');

      // Invalid distance fallback
      assert.equal(formatApproximateDistance(-10), '~0m');
      assert.equal(formatApproximateDistance(Number.NaN), '~0m');
    });

    it('formats biome identifier into clean capitalized words', () => {
      assert.equal(formatBiomeName('minecraft:dark_forest'), 'Dark Forest');
      assert.equal(formatBiomeName('plains'), 'Plains');
      assert.equal(formatBiomeName('nether_wastes'), 'Nether Wastes');
      assert.equal(formatBiomeName('cherry_grove'), 'Cherry Grove');
      assert.equal(formatBiomeName('deep_dark'), 'Deep Dark');
      assert.equal(formatBiomeName(''), 'Unknown');
    });
  });

  // ==========================================================================
  // 3. Action-Bar HUD Display Fallback
  // ==========================================================================
  describe('Action-Bar HUD Display Fallback', () => {
    it('formats normal target tracking display with distance, direction, and biome', () => {
      // Hunter at (0, 0), Target at (250, -250) in Dark Forest
      // Distance is sqrt(250^2 + 250^2) = 353.55m -> rounded to ~350m, direction North-East
      const hud = formatTrackerCompassHud({
        isOnline: true,
        hunterDimensionId: 'minecraft:overworld',
        targetDimensionId: 'minecraft:overworld',
        hunterLocation: { x: 0, y: 70, z: 0 },
        targetLocation: { x: 250, y: 70, z: -250 },
        targetBiome: 'minecraft:dark_forest',
        resolution: 50,
      });

      assert.equal(hud, '🧭 Target: ~350m North-East (Dark Forest)');
    });

    it('displays Signal Lost (Offline) when target is offline', () => {
      const hud = formatTrackerCompassHud({
        isOnline: false,
        hunterDimensionId: 'minecraft:overworld',
        targetDimensionId: 'minecraft:overworld',
        hunterLocation: { x: 0, y: 70, z: 0 },
        targetLocation: { x: 100, y: 70, z: 100 },
        targetBiome: 'plains',
      });

      assert.equal(hud, '🧭 Target: Signal Lost (Offline)');
    });

    it('displays Signal Lost (Different Dimension) when dimensions do not match', () => {
      const hud = formatTrackerCompassHud({
        isOnline: true,
        hunterDimensionId: 'minecraft:overworld',
        targetDimensionId: 'minecraft:nether',
        hunterLocation: { x: 0, y: 70, z: 0 },
        targetLocation: { x: 100, y: 70, z: 100 },
        targetBiome: 'nether_wastes',
      });

      assert.equal(hud, '🧭 Target: Signal Lost (Different Dimension)');
    });

    it('displays Signal Lost (Unavailable) when coordinates are missing or invalid', () => {
      const hud = formatTrackerCompassHud({
        isOnline: true,
        hunterDimensionId: 'minecraft:overworld',
        targetDimensionId: 'minecraft:overworld',
        hunterLocation: { x: 0, y: 70, z: 0 },
        targetLocation: undefined,
      });

      assert.equal(hud, '🧭 Target: Signal Lost (Unavailable)');
    });
  });

  // ==========================================================================
  // 4. Lodestone Tracker Compass License Lifecycle & Fee Routing
  // ==========================================================================
  describe('Tracker Compass License & Date-Aware Fee Routing', () => {
    let manager: TrackerCompassManager;

    beforeEach(() => {
      manager = new TrackerCompassManager();
    });

    it('issues license costing 2 coins via date-aware fee router on weekday (Daily Lottery)', () => {
      // Wednesday 2026-10-21 14:00:00 Chicago
      const weekdayEpoch = new Date('2026-10-21T19:00:00Z').getTime();
      const result = manager.issueLicense({
        hunterAccountId: 'hunter_alice',
        targetAccountId: 'target_bob',
        currentDailyPot: 40,
        currentFreeTreasury: 300,
        epochMs: weekdayEpoch,
      });

      assert.equal(result.isExisting, false);
      assert.equal(result.license.active, true);
      assert.equal(result.license.costCoins, 2);
      assert.equal(result.license.hunterAccountId, 'hunter_alice');
      assert.equal(result.license.targetAccountId, 'target_bob');

      // Date-aware fee routing: weekday routes to Daily Lottery
      assert.equal(result.feeRouting.grossFee, 2);
      assert.equal(result.feeRouting.destination, 'DAILY_LOTTERY');
      assert.equal(result.feeRouting.fundedDaily, 2);
      assert.equal(result.feeRouting.burnedCoins, 0);
      assert.equal(result.feeRouting.deltas.deltaC, -2);
      assert.equal(result.feeRouting.deltas.deltaL_daily, 2);
    });

    it('routes 100% of license fee to Royal Treasury on Saturday', () => {
      // Saturday 2026-10-24 14:00:00 Chicago
      const saturdayEpoch = new Date('2026-10-24T19:00:00Z').getTime();
      const result = manager.issueLicense({
        hunterAccountId: 'hunter_charlie',
        targetAccountId: 'target_bob',
        currentDailyPot: 50,
        currentFreeTreasury: 300,
        epochMs: saturdayEpoch,
      });

      assert.equal(result.license.costCoins, 2);
      assert.equal(result.feeRouting.destination, 'ROYAL_TREASURY');
      assert.equal(result.feeRouting.fundedTreasury, 2);
      assert.equal(result.feeRouting.fundedDaily, 0);
      assert.equal(result.feeRouting.deltas.deltaC, -2);
      assert.equal(result.feeRouting.deltas.deltaT_royal, 2);
    });

    it('is idempotent when hunter purchases license for the same target again', () => {
      const epoch = Date.now();
      const first = manager.issueLicense({
        hunterAccountId: 'hunter_alice',
        targetAccountId: 'target_bob',
        currentDailyPot: 20,
        currentFreeTreasury: 200,
        epochMs: epoch,
      });

      const second = manager.issueLicense({
        hunterAccountId: 'hunter_alice',
        targetAccountId: 'target_bob',
        currentDailyPot: 20,
        currentFreeTreasury: 200,
        epochMs: epoch + 1000,
      });

      assert.equal(second.isExisting, true);
      assert.equal(second.license.licenseId, first.license.licenseId);
      assert.equal(second.feeRouting.grossFee, 0); // No double debit
    });

    it('revokes previous license when hunter purchases license for a different target', () => {
      manager.issueLicense({
        hunterAccountId: 'hunter_alice',
        targetAccountId: 'target_bob',
        currentDailyPot: 20,
        currentFreeTreasury: 200,
      });

      assert.ok(manager.isHunterTrackingTarget('hunter_alice', 'target_bob'));

      // Now switch target to target_charlie
      manager.issueLicense({
        hunterAccountId: 'hunter_alice',
        targetAccountId: 'target_charlie',
        currentDailyPot: 20,
        currentFreeTreasury: 200,
      });

      assert.equal(manager.isHunterTrackingTarget('hunter_alice', 'target_bob'), false);
      assert.ok(manager.isHunterTrackingTarget('hunter_alice', 'target_charlie'));
    });

    it('strictly forbids a player from hunting themselves', () => {
      assert.throws(
        () => {
          manager.issueLicense({
            hunterAccountId: 'steve',
            targetAccountId: 'steve',
            currentDailyPot: 0,
            currentFreeTreasury: 100,
          });
        },
        (err: unknown) => {
          assert.ok(err instanceof TrackerCompassError);
          assert.equal(err.code, 'CANNOT_TRACK_SELF');
          return true;
        }
      );
    });

    it('revokes all licenses for target on target death', () => {
      manager.issueLicense({
        hunterAccountId: 'hunter_1',
        targetAccountId: 'outlaw',
        currentDailyPot: 0,
        currentFreeTreasury: 100,
      });
      manager.issueLicense({
        hunterAccountId: 'hunter_2',
        targetAccountId: 'outlaw',
        currentDailyPot: 0,
        currentFreeTreasury: 100,
      });

      assert.equal(manager.getActiveLicensesForTarget('outlaw').length, 2);

      const revoked = manager.revokeAllLicensesForTarget('outlaw', 'TARGET_DEATH');
      assert.equal(revoked.length, 2);
      assert.equal(manager.getActiveLicensesForTarget('outlaw').length, 0);
      assert.equal(manager.getActiveLicenseForHunter('hunter_1'), undefined);
      assert.equal(manager.getActiveLicenseForHunter('hunter_2'), undefined);
    });

    it('revokes hunter license on hunter death', () => {
      manager.issueLicense({
        hunterAccountId: 'hunter_1',
        targetAccountId: 'outlaw',
        currentDailyPot: 0,
        currentFreeTreasury: 100,
      });

      const revoked = manager.revokeAllLicensesForHunter('hunter_1', 'HUNTER_DEATH');
      assert.ok(revoked);
      assert.equal(revoked.active, false);
      assert.equal(revoked.revokedReason, 'HUNTER_DEATH');
      assert.equal(manager.getActiveLicenseForHunter('hunter_1'), undefined);
    });

    it('revokes licenses upon evening survival maturity (21:30 Chicago)', () => {
      manager.issueLicense({
        hunterAccountId: 'hunter_1',
        targetAccountId: 'outlaw',
        currentDailyPot: 0,
        currentFreeTreasury: 100,
      });

      const revoked = manager.revokeAllLicensesForTarget('outlaw', 'SURVIVAL_MATURITY');
      assert.equal(revoked.length, 1);
      assert.equal(revoked[0].revokedReason, 'SURVIVAL_MATURITY');
      assert.equal(manager.getActiveLicensesForTarget('outlaw').length, 0);
    });
  });

  // ==========================================================================
  // 5. Sampling Interval & Radar Overdrive
  // ==========================================================================
  describe('Sampling Interval & Radar Overdrive', () => {
    it('uses normal 30-second sampling interval for target streaks 0 through 6', () => {
      assert.equal(getSamplingIntervalSeconds(0), 30);
      assert.equal(getSamplingIntervalSeconds(3), 30);
      assert.equal(getSamplingIntervalSeconds(5), 30);
      assert.equal(getSamplingIntervalSeconds(6), 30);
    });

    it('accelerates to 5-second Radar Overdrive for target streaks 7 through 9', () => {
      assert.equal(getSamplingIntervalSeconds(7), 5);
      assert.equal(getSamplingIntervalSeconds(8), 5);
      assert.equal(getSamplingIntervalSeconds(9), 5);
      assert.equal(getSamplingIntervalSeconds(10), 5);
    });

    it('evaluates sample expiration correctly under normal vs overdrive rates', () => {
      const now = 1_000_000;

      // Normal rate: streak 4 (30s)
      assert.equal(shouldUpdateSample(now, now + 10_000, 4), false); // 10s elapsed < 30s
      assert.equal(shouldUpdateSample(now, now + 29_999, 4), false);
      assert.equal(shouldUpdateSample(now, now + 30_000, 4), true); // 30s elapsed
      assert.equal(shouldUpdateSample(now, now + 45_000, 4), true);

      // Overdrive rate: streak 8 (5s)
      assert.equal(shouldUpdateSample(now, now + 4_000, 8), false); // 4s elapsed < 5s
      assert.equal(shouldUpdateSample(now, now + 5_000, 8), true); // 5s elapsed
      assert.equal(shouldUpdateSample(now, now + 12_000, 8), true);
    });

    it('caches and retrieves target position samples in TrackerCompassManager', () => {
      const manager = new TrackerCompassManager();
      manager.issueLicense({
        hunterAccountId: 'hunter_alice',
        targetAccountId: 'target_bob',
        currentDailyPot: 10,
        currentFreeTreasury: 200,
      });

      const sample = manager.recordTargetSample({
        targetAccountId: 'target_bob',
        timestampUtcMs: Date.now(),
        dimensionId: 'minecraft:overworld',
        location: { x: 300, y: 64, z: -300 },
        biome: 'minecraft:dark_forest',
        isOnline: true,
        targetStreak: 7, // Radar Overdrive
      });

      assert.equal(manager.getTargetSample('target_bob')?.location.x, 300);

      // Hunter queries HUD with cached sample
      const hud = manager.getHunterCompassHud(
        'hunter_alice',
        { x: 0, y: 64, z: 0 },
        'minecraft:overworld'
      );
      assert.ok(hud?.includes('Dark Forest'));
      assert.ok(hud?.includes('North-East'));
    });
  });

  // ==========================================================================
  // 6. Wanted Target (Huntee) Defensive Abilities: Heartbeat Warning
  // ==========================================================================
  describe('Huntee Defensive Abilities: Heartbeat Warning', () => {
    it('triggers warning when an active licensed hunter enters within 150 blocks radius', () => {
      const now = 5_000_000;
      const targetLoc = { x: 100, y: 64, z: 100 };

      // Hunter is 100 blocks away (within 150 blocks)
      const hunterLoc = { x: 100, y: 64, z: 200 }; // dz = 100

      const result = evaluateHeartbeatWarning({
        targetAccountId: 'target_bob',
        targetLocation: targetLoc,
        targetDimensionId: 'minecraft:overworld',
        hunters: [
          {
            hunterAccountId: 'hunter_alice',
            hunterLocation: hunterLoc,
            hunterDimensionId: 'minecraft:overworld',
            hasActiveLicense: true,
          },
        ],
        lastHeartbeatUtcMs: 0,
        currentUtcMs: now,
      });

      assert.equal(result.shouldTrigger, true);
      assert.equal(result.minDistance, 100);
      assert.deepEqual(result.nearbyHunterAccountIds, ['hunter_alice']);
      assert.equal(result.warningMessage, '§c"You feel eyes watching you... a hunter is near."');
      assert.equal(result.soundCue, 'note.bass');
      assert.equal(result.rateLimited, false);
    });

    it('does not trigger warning when hunter is beyond 150 blocks', () => {
      const result = evaluateHeartbeatWarning({
        targetAccountId: 'target_bob',
        targetLocation: { x: 0, y: 64, z: 0 },
        targetDimensionId: 'minecraft:overworld',
        hunters: [
          {
            hunterAccountId: 'hunter_alice',
            hunterLocation: { x: 151, y: 64, z: 0 }, // 151 blocks away
            hunterDimensionId: 'minecraft:overworld',
            hasActiveLicense: true,
          },
        ],
        currentUtcMs: 1_000,
      });

      assert.equal(result.shouldTrigger, false);
      assert.equal(result.nearbyHunterAccountIds.length, 0);
    });

    it('does not trigger warning if hunter is in a different dimension', () => {
      const result = evaluateHeartbeatWarning({
        targetAccountId: 'target_bob',
        targetLocation: { x: 0, y: 64, z: 0 },
        targetDimensionId: 'minecraft:overworld',
        hunters: [
          {
            hunterAccountId: 'hunter_alice',
            hunterLocation: { x: 10, y: 64, z: 10 },
            hunterDimensionId: 'minecraft:nether',
            hasActiveLicense: true,
          },
        ],
        currentUtcMs: 1_000,
      });

      assert.equal(result.shouldTrigger, false);
    });

    it('does not trigger warning if hunter does not have an active tracking license', () => {
      const result = evaluateHeartbeatWarning({
        targetAccountId: 'target_bob',
        targetLocation: { x: 0, y: 64, z: 0 },
        targetDimensionId: 'minecraft:overworld',
        hunters: [
          {
            hunterAccountId: 'stranger_charlie',
            hunterLocation: { x: 10, y: 64, z: 10 },
            hunterDimensionId: 'minecraft:overworld',
            hasActiveLicense: false,
          },
        ],
        currentUtcMs: 1_000,
      });

      assert.equal(result.shouldTrigger, false);
    });

    it('rate-limits warning to at most once per 5 seconds and coalesces multiple hunters', () => {
      const targetLoc = { x: 0, y: 64, z: 0 };
      const hunters = [
        {
          hunterAccountId: 'hunter_1',
          hunterLocation: { x: 50, y: 64, z: 0 },
          hunterDimensionId: 'minecraft:overworld',
          hasActiveLicense: true,
        },
        {
          hunterAccountId: 'hunter_2',
          hunterLocation: { x: 80, y: 64, z: 0 },
          hunterDimensionId: 'minecraft:overworld',
          hasActiveLicense: true,
        },
      ];

      // T = 0ms: triggers warning
      const res1 = evaluateHeartbeatWarning({
        targetAccountId: 'target_bob',
        targetLocation: targetLoc,
        targetDimensionId: 'minecraft:overworld',
        hunters,
        lastHeartbeatUtcMs: 0,
        currentUtcMs: 10_000,
      });

      assert.equal(res1.shouldTrigger, true);
      assert.equal(res1.nearbyHunterAccountIds.length, 2); // Both coalesced

      // T = 2000ms later (less than 5000ms rate limit): suppressed
      const res2 = evaluateHeartbeatWarning({
        targetAccountId: 'target_bob',
        targetLocation: targetLoc,
        targetDimensionId: 'minecraft:overworld',
        hunters,
        lastHeartbeatUtcMs: 10_000,
        currentUtcMs: 12_000,
      });

      assert.equal(res2.shouldTrigger, false);
      assert.equal(res2.rateLimited, true);

      // T = 5001ms later: triggers again
      const res3 = evaluateHeartbeatWarning({
        targetAccountId: 'target_bob',
        targetLocation: targetLoc,
        targetDimensionId: 'minecraft:overworld',
        hunters,
        lastHeartbeatUtcMs: 10_000,
        currentUtcMs: 15_001,
      });

      assert.equal(res3.shouldTrigger, true);
      assert.equal(res3.rateLimited, false);
    });
  });

  // ==========================================================================
  // 7. Wanted Target (Huntee) Defensive Abilities: Adrenaline Dash
  // ==========================================================================
  describe('Huntee Defensive Abilities: Adrenaline Dash', () => {
    it('grants Speed II for 5s on first valid damage from active tracking hunter in wilderness', () => {
      const now = 2_000_000;
      const result = evaluateAdrenalineDash({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        damageAmount: 4.5,
        isWilderness: true,
        hasActiveTrackingLicense: true,
        currentCooldownUntilUtcMs: 0,
        currentUtcMs: now,
      });

      assert.equal(result.granted, true);
      assert.equal(result.speedLevel, 2);
      assert.equal(result.durationSeconds, 5.0);
      assert.equal(result.newCooldownUntilUtcMs, now + 120_000);
    });

    it('strictly enforces 120-second cooldown on subsequent hits', () => {
      const now = 2_000_000;
      const cooldownUntil = now + 120_000;

      // Hit at now + 30s: rejected due to cooldown
      const result = evaluateAdrenalineDash({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        damageAmount: 3.0,
        isWilderness: true,
        hasActiveTrackingLicense: true,
        currentCooldownUntilUtcMs: cooldownUntil,
        currentUtcMs: now + 30_000,
      });

      assert.equal(result.granted, false);
      assert.equal(result.reason, 'ON_COOLDOWN');
      assert.equal(result.remainingCooldownMs, 90_000);
      assert.equal(result.speedLevel, 0);

      // Hit at now + 120.001s: cooldown expired, granted again
      const resultAfter = evaluateAdrenalineDash({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        damageAmount: 3.0,
        isWilderness: true,
        hasActiveTrackingLicense: true,
        currentCooldownUntilUtcMs: cooldownUntil,
        currentUtcMs: now + 120_001,
      });

      assert.equal(resultAfter.granted, true);
      assert.equal(resultAfter.speedLevel, 2);
    });

    it('rejects zero damage or non-positive damage amounts', () => {
      const result = evaluateAdrenalineDash({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        damageAmount: 0,
        isWilderness: true,
        hasActiveTrackingLicense: true,
      });

      assert.equal(result.granted, false);
      assert.equal(result.reason, 'ZERO_DAMAGE');
    });

    it('rejects damage outside wilderness (e.g. Colosseum arena)', () => {
      const result = evaluateAdrenalineDash({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        damageAmount: 5.0,
        isWilderness: false, // In Arena
        hasActiveTrackingLicense: true,
      });

      assert.equal(result.granted, false);
      assert.equal(result.reason, 'NOT_WILDERNESS');
    });

    it('rejects damage from attacker without an active tracking license', () => {
      const result = evaluateAdrenalineDash({
        targetAccountId: 'target_bob',
        hunterAccountId: 'random_attacker',
        damageAmount: 5.0,
        isWilderness: true,
        hasActiveTrackingLicense: false,
      });

      assert.equal(result.granted, false);
      assert.equal(result.reason, 'NO_ACTIVE_LICENSE');
    });

    it('persists cooldown against relog abuse via state export/import', () => {
      const manager1 = new TrackerCompassManager();
      manager1.issueLicense({
        hunterAccountId: 'hunter_alice',
        targetAccountId: 'target_bob',
        currentDailyPot: 10,
        currentFreeTreasury: 100,
      });

      const now = 5_000_000;
      // First damage triggers adrenaline and sets cooldown to now + 120_000
      const dash1 = manager1.onTargetDamaged('target_bob', 'hunter_alice', 4, true, now);
      assert.equal(dash1.granted, true);

      // Player target_bob logs off: state exported and imported into fresh session
      const persisted = manager1.exportState();
      const manager2 = new TrackerCompassManager();
      manager2.importState(persisted);

      // Relogged player gets attacked 20 seconds later: still on cooldown!
      const dashRelog = manager2.onTargetDamaged(
        'target_bob',
        'hunter_alice',
        4,
        true,
        now + 20_000
      );
      assert.equal(dashRelog.granted, false);
      assert.equal(dashRelog.reason, 'ON_COOLDOWN');
      assert.equal(dashRelog.remainingCooldownMs, 100_000);
    });
  });

  // ==========================================================================
  // 8. Wanted Target (Huntee) Defensive Abilities: Executioner Sense
  // ==========================================================================
  describe('Huntee Defensive Abilities: Executioner Sense', () => {
    it('emits red particle trail when target health is below 4 hearts (8 HP) to licensed hunter', () => {
      const result = evaluateExecutionerSense({
        targetAccountId: 'target_bob',
        targetCurrentHp: 7.5, // Below 8 HP
        targetMaxHp: 20,
        viewerAccountId: 'hunter_alice',
        hasActiveLicenseOnTarget: true,
      });

      assert.equal(result.shouldEmitParticles, true);
      assert.equal(result.particleId, 'minecraft:redstone_ore_dust_particle');
      assert.equal(result.hpThreshold, 8);
    });

    it('does not emit particles when target health is at or above 8 HP', () => {
      const resultAt8 = evaluateExecutionerSense({
        targetAccountId: 'target_bob',
        targetCurrentHp: 8.0,
        viewerAccountId: 'hunter_alice',
        hasActiveLicenseOnTarget: true,
      });
      assert.equal(resultAt8.shouldEmitParticles, false);
      assert.equal(resultAt8.reason, 'HEALTH_ABOVE_THRESHOLD');

      const resultAt15 = evaluateExecutionerSense({
        targetAccountId: 'target_bob',
        targetCurrentHp: 15.0,
        viewerAccountId: 'hunter_alice',
        hasActiveLicenseOnTarget: true,
      });
      assert.equal(resultAt15.shouldEmitParticles, false);
    });

    it('strictly hides particle trail from viewers without active tracking license', () => {
      const result = evaluateExecutionerSense({
        targetAccountId: 'target_bob',
        targetCurrentHp: 4.0, // Critically low!
        viewerAccountId: 'unlicensed_bystander',
        hasActiveLicenseOnTarget: false,
      });

      assert.equal(result.shouldEmitParticles, false);
      assert.equal(result.reason, 'VIEWER_NOT_LICENSED');
    });

    it('unknown or dead health is not evidence of a living low-health target',()=>{
      for(const health of [NaN,Infinity,-1,0])assert.equal(evaluateExecutionerSense({targetAccountId:'target',viewerAccountId:'hunter',hasActiveLicenseOnTarget:true,targetCurrentHp:health}).shouldEmitParticles,false);
    });
  });

  // ==========================================================================
  // 9. Turn the Tables Defense (Self-Defense Counter-Kill)
  // ==========================================================================
  describe('Turn the Tables Defense Settlement', () => {
    let manager: TrackerCompassManager;

    beforeEach(() => {
      manager = new TrackerCompassManager();
      manager.issueLicense({
        hunterAccountId: 'hunter_alice',
        targetAccountId: 'target_bob',
        currentDailyPot: 10,
        currentFreeTreasury: 200,
      });
    });

    it('heals target +3 hearts (6 HP), transfers min(5, balance), and revokes hunter license', () => {
      const settlement = manager.onHunterSlainByTarget({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        hunterAvailableBalance: 14,
        targetCurrentHp: 10,
        targetMaxHp: 20,
        isWilderness: true,
      });

      assert.equal(settlement.validDefense, true);
      assert.ok(settlement.turnTheTablesResult);

      const res = settlement.turnTheTablesResult;
      assert.equal(res.heartsHealed, 3);
      assert.equal(res.hpHealed, 6);
      assert.equal(res.targetNewHp, 16);
      assert.equal(res.coinsTransferred, 5); // min(5, 14) = 5
      assert.equal(res.hunterNewBalance, 9);
      assert.equal(res.bountyIntact, true);
      assert.equal(res.gainsSlayerStreak, false);

      // Hunter's license is revoked server-side
      assert.ok(settlement.revokedLicense);
      assert.equal(settlement.revokedLicense.active, false);
      assert.equal(settlement.revokedLicense.revokedReason, 'TURN_THE_TABLES');
      assert.equal(manager.getActiveLicenseForHunter('hunter_alice'), undefined);
    });

    it('clamps heal to targetMaxHp when target is already near full health', () => {
      const settlement = manager.onHunterSlainByTarget({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        hunterAvailableBalance: 20,
        targetCurrentHp: 18,
        targetMaxHp: 20,
        isWilderness: true,
      });

      assert.equal(settlement.validDefense, true);
      assert.ok(settlement.turnTheTablesResult);
      assert.equal(settlement.turnTheTablesResult.targetNewHp, 20); // Clamped at 20
      assert.equal(settlement.turnTheTablesResult.hpHealed, 2); // 20 - 18 = 2
    });

    it('transfers remaining hunter balance when hunter has less than 5 coins', () => {
      const settlement = manager.onHunterSlainByTarget({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        hunterAvailableBalance: 3, // only 3 coins
        targetCurrentHp: 10,
        targetMaxHp: 20,
        isWilderness: true,
      });

      assert.equal(settlement.validDefense, true);
      assert.equal(settlement.turnTheTablesResult?.coinsTransferred, 3);
      assert.equal(settlement.turnTheTablesResult?.hunterNewBalance, 0);
    });

    it('rejects Turn the Tables if counter-kill occurred in Arena rather than wilderness', () => {
      const settlement = manager.onHunterSlainByTarget({
        targetAccountId: 'target_bob',
        hunterAccountId: 'hunter_alice',
        hunterAvailableBalance: 10,
        targetCurrentHp: 10,
        targetMaxHp: 20,
        isWilderness: false, // In Arena
      });

      assert.equal(settlement.validDefense, false);
      assert.equal(settlement.rejectionReason, 'NOT_WILDERNESS');
      // License remains unrevoked
      assert.ok(manager.getActiveLicenseForHunter('hunter_alice'));
    });

    it('rejects Turn the Tables if slain entity was not an active licensed hunter', () => {
      const settlement = manager.onHunterSlainByTarget({
        targetAccountId: 'target_bob',
        hunterAccountId: 'unrelated_player',
        hunterAvailableBalance: 10,
        targetCurrentHp: 10,
        targetMaxHp: 20,
        isWilderness: true,
      });

      assert.equal(settlement.validDefense, false);
      assert.equal(settlement.rejectionReason, 'NO_ACTIVE_LICENSE');
    });
  });

  // ==========================================================================
  // 10. Bedrock Platform Helpers & Dynamic Properties
  // ==========================================================================
  describe('Bedrock Platform Helpers & Dynamic Property Integration', () => {
    it('isHoldingTrackerCompass identifies compass in main hand correctly', () => {
      // Mock player holding compass via inventory component
      const playerWithCompass: BedrockPlayerLike = {
        id: 'player_1',
        isValid: true,
        selectedSlotIndex: 0,
        getComponent: (id: string) => {
          if (id === 'inventory') {
            return {
              container: {
                getItem: (slot: number) =>
                  slot === 0 ? { typeId: 'minecraft:compass' } : undefined,
              },
            };
          }
          return undefined;
        },
      };

      assert.equal(isHoldingTrackerCompass(playerWithCompass), true);

      // Mock player holding lodestone compass via equippable component
      const playerWithLodestone: BedrockPlayerLike = {
        id: 'player_2',
        isValid: true,
        getComponent: (id: string) => {
          if (id === 'minecraft:equippable') {
            return {
              getEquipment: (slot: string) =>
                slot === 'Mainhand' ? { typeId: 'minecraft:lodestone_compass' } : undefined,
            };
          }
          return undefined;
        },
      };

      assert.equal(isHoldingTrackerCompass(playerWithLodestone), true);

      // Mock player holding diamond sword
      const playerWithSword: BedrockPlayerLike = {
        id: 'player_3',
        isValid: true,
        selectedSlotIndex: 0,
        getComponent: (id: string) => {
          if (id === 'inventory') {
            return {
              container: {
                getItem: (slot: number) =>
                  slot === 0 ? { typeId: 'minecraft:diamond_sword' } : undefined,
              },
            };
          }
          return undefined;
        },
      };

      assert.equal(isHoldingTrackerCompass(playerWithSword), false);

      // Mock player holding economy:bounty_compass in Offhand
      const playerWithOffhandBounty: BedrockPlayerLike = {
        id: 'player_offhand',
        isValid: true,
        getComponent: (id: string) => {
          if (id === 'minecraft:equippable') {
            return {
              getEquipment: (slot: string) =>
                slot === 'Offhand'
                  ? {
                      typeId: 'economy:bounty_compass',
                      getDynamicProperty: (key: string) => (({'economy:target':'target_bob','economy:hunter':'hunter','economy:license_id':'license','economy:episode':1} as Record<string,string|number>)[key]),
                    }
                  : undefined,
            };
          }
          return undefined;
        },
      };

      assert.equal(isHoldingTrackerCompass(playerWithOffhandBounty), true);
      assert.equal(getHeldBountyCompassTarget(playerWithOffhandBounty), 'target_bob');
    });

    it('cleanupPlayerBountyCompasses purges matching bounty compasses from container and hands', () => {
      const items: Record<number, { typeId: string; getDynamicProperty?: (k: string) => unknown } | undefined> = {
        0: {
          typeId: 'economy:bounty_compass',
          getDynamicProperty: (k: string) => (k === 'economy:target' ? 'target_1' : 'hunter_1'),
        },
        1: {
          typeId: 'economy:bounty_compass',
          getDynamicProperty: (k: string) => (k === 'economy:target' ? 'target_2' : 'hunter_1'),
        },
        2: {
          typeId: 'minecraft:compass', // Normal compass without target dynamic property
        },
      };

      const hands: Record<string, { typeId: string; getDynamicProperty?: (k: string) => unknown } | undefined> = {
        Offhand: {
          typeId: 'economy:bounty_compass',
          getDynamicProperty: (k: string) => (k === 'economy:target' ? 'target_1' : 'hunter_1'),
        },
      };

      const mockPlayer: BedrockPlayerLike = {
        id: 'mock_hunter',
        isValid: true,
        getComponent: (id: string) => {
          if (id === 'inventory') {
            return {
              container: {
                size: 36,
                getItem: (slot: number) => items[slot],
                setItem: (slot: number, item?: unknown) => {
                  items[slot] = item as typeof items[0];
                },
              },
            };
          }
          if (id === 'minecraft:equippable') {
            return {
              getEquipment: (slot: string) => hands[slot],
              setEquipment: (slot: string, item?: unknown) => {
                hands[slot] = item as typeof hands['Offhand'];
              },
            };
          }
          return undefined;
        },
      };

      // Filtered cleanup for target_1: slot 0 and offhand should be removed, slot 1 kept, slot 2 kept
      const removedCount = cleanupPlayerBountyCompasses(mockPlayer, { target: 'target_1' });
      assert.equal(removedCount, 2);
      assert.equal(items[0], undefined);
      assert.ok(items[1]);
      assert.ok(items[2]);
      assert.equal(hands.Offhand, undefined);

      // Remaining cleanup for all bounty compasses: slot 1 removed, slot 2 kept
      const removedRemaining = cleanupPlayerBountyCompasses(mockPlayer);
      assert.equal(removedRemaining, 1);
      assert.equal(items[1], undefined);
      assert.ok(items[2]);
    });

    it('held tracking rejects incomplete or vanilla identities and filtered cleanup requires exact fields',()=>{
      const props:Record<string,unknown>={'economy:target':'target','economy:hunter':'hunter','economy:license_id':'license','economy:episode':2};
      const compass={typeId:'economy:bounty_compass',getDynamicProperty:(key:string)=>props[key]};
      const items:Array<typeof compass|undefined>=[compass,{...compass,typeId:'minecraft:compass'}];
      let selectedSlot=0;
      const player:BedrockPlayerLike={id:'native',isValid:true,get selectedSlotIndex(){return selectedSlot;},getComponent:id=>
        id==='inventory'?{container:{size:2,getItem:(slot:number)=>items[slot],setItem:(slot:number,item:any)=>{items[slot]=item;}}}:undefined};
      assert.equal(getHeldBountyCompassTarget(player),'target');
      delete props['economy:hunter'];
      assert.equal(getHeldBountyCompassTarget(player),undefined);
      assert.equal(cleanupPlayerBountyCompasses(player,{hunter:'hunter'}),0);
      props['economy:hunter']='hunter';
      assert.equal(cleanupPlayerBountyCompasses(player,{episode:1}),0);
      assert.equal(cleanupPlayerBountyCompasses(player,{hunter:'hunter',episode:2}),1);
      selectedSlot=1;
      assert.equal(getHeldBountyCompassTarget(player),undefined);
      assert.equal(cleanupPlayerBountyCompasses(player),0);
      assert.ok(items[1]);
    });

    it('safely renders action bar, plays sound, applies effects, and spawns particles', () => {
      const renderedMessages: string[] = [];
      const playedSounds: string[] = [];
      const appliedEffects: string[] = [];
      const spawnedParticles: string[] = [];

      const mockPlayer: BedrockPlayerLike = {
        id: 'mock_player',
        isValid: true,
        onScreenDisplay: {
          setActionBar: (text: string) => {
            renderedMessages.push(text);
          },
        },
        playSound: (sound: string) => {
          playedSounds.push(sound);
        },
        addEffect: (effect: string) => {
          appliedEffects.push(effect);
        },
        spawnParticle:particle=>{spawnedParticles.push(particle);},
      };

      assert.equal(renderTrackerCompassHud(mockPlayer, 'Test HUD'), true);
      assert.deepEqual(renderedMessages, ['Test HUD']);

      assert.equal(playHeartbeatSound(mockPlayer), true);
      assert.deepEqual(playedSounds, [HEARTBEAT_SOUND_CUE]);

      assert.equal(applyAdrenalineSpeedEffect(mockPlayer), true);
      assert.deepEqual(appliedEffects, ['speed']);

      assert.equal(spawnExecutionerParticles(mockPlayer, { x: 0, y: 0, z: 0 }), true);
      assert.deepEqual(spawnedParticles, [EXECUTIONER_SENSE_PARTICLE_ID]);
      const noPrivateApi={id:'viewer',isValid:true,dimension:{id:'overworld',spawnParticle:()=>{throw Error('Public fallback must never run');}}};
      assert.equal(spawnExecutionerParticles(noPrivateApi,{x:0,y:0,z:0}),false);
    });

    it('syncs and persists Adrenaline cooldown via Bedrock dynamic property', () => {
      const props = new Map<string, unknown>();
      const mockPlayer: BedrockPlayerLike = {
        id: 'player_target',
        getDynamicProperty: (key: string) => props.get(key),
        setDynamicProperty: (key: string, val: unknown) => {
          props.set(key, val);
        },
      };

      const manager = new TrackerCompassManager();

      // Persist cooldown
      const futureCooldown = Date.now() + 100_000;
      persistPlayerAdrenalineCooldownToDynamicProperty(mockPlayer, futureCooldown);
      assert.equal(props.get(DP_ADRENALINE_COOLDOWN), futureCooldown);

      // Set account ID property
      props.set(DP_ACCOUNT_ID, 'target_account_123');

      // Sync into new manager
      const freshManager = new TrackerCompassManager();
      syncPlayerAdrenalineCooldownFromDynamicProperty(mockPlayer, freshManager);
      assert.equal(freshManager.getPlayerAdrenalineCooldown('target_account_123'), futureCooldown);
    });

    it('hasPlayerBountyCompass accurately detects held or inventory bounty compasses to prevent duplicates', () => {
      // 1. Empty player has no compass
      const emptyPlayer: BedrockPlayerLike = { id: 'p1' };
      assert.equal(hasPlayerBountyCompass(emptyPlayer, 'target_alice'), false);

      // 2. Player with regular compass does not match
      const regularCompassItem = { typeId: 'minecraft:compass' };
      const playerWithRegularCompass: BedrockPlayerLike = {
        id: 'p2',
        getComponent: (comp: string) => {
          if (comp === 'inventory') {
            return {
              container: {
                size: 36,
                getItem: (slot: number) => slot === 0 ? regularCompassItem : undefined,
              },
            };
          }
          return undefined;
        },
      };
      assert.equal(hasPlayerBountyCompass(playerWithRegularCompass, 'target_alice'), false);

      // 3. Player with matching bounty compass in inventory returns true
      const bountyCompassItem = {
        typeId: 'economy:bounty_compass',
        getDynamicProperty: (key: string) => key === 'economy:target' ? 'target_alice' : undefined,
      };
      const playerWithTargetCompass: BedrockPlayerLike = {
        id: 'p3',
        getComponent: (comp: string) => {
          if (comp === 'inventory') {
            return {
              container: {
                size: 36,
                getItem: (slot: number) => slot === 5 ? bountyCompassItem : undefined,
              },
            };
          }
          return undefined;
        },
      };
      assert.equal(hasPlayerBountyCompass(playerWithTargetCompass, 'target_alice'), true);
      assert.equal(hasPlayerBountyCompass(playerWithTargetCompass, 'target_bob'), false);

      // 4. Player holding bounty compass in offhand returns true
      const playerWithOffhandCompass: BedrockPlayerLike = {
        id: 'p4',
        getComponent: (comp: string) => {
          if (comp === 'minecraft:equippable') {
            return {
              getEquipment: (slot: string) => slot === 'Offhand' ? bountyCompassItem : undefined,
            };
          }
          return undefined;
        },
      };
      assert.equal(hasPlayerBountyCompass(playerWithOffhandCompass, 'target_alice'), true);
    });
  });
});

describe('bounty compass cleanup reads only what it needs (patch 16)', () => {
  type Item = { typeId: string; getDynamicProperty?: (k: string) => unknown };
  // The 56 matcher, verbatim, as the reference for every filter combination.
  const original = (item: Item | undefined, filter?: { target?: string; hunter?: string; licenseId?: string; episode?: number }) => {
    if (!item) return false;
    const isCustomCompass = item.typeId === 'economy:bounty_compass';
    const itemTarget = item.getDynamicProperty?.('economy:target') ?? item.getDynamicProperty?.('target');
    const itemHunter = item.getDynamicProperty?.('economy:hunter') ?? item.getDynamicProperty?.('hunter');
    const itemLicense = item.getDynamicProperty?.('economy:license_id') ?? item.getDynamicProperty?.('license_id');
    const itemEpisode = item.getDynamicProperty?.('economy:episode') ?? item.getDynamicProperty?.('episode');
    if (!isCustomCompass) return false;
    if (filter?.target !== undefined && filter.target !== itemTarget) return false;
    if (filter?.hunter !== undefined && filter.hunter !== itemHunter) return false;
    if (filter?.licenseId !== undefined && filter.licenseId !== itemLicense) return false;
    if (filter?.episode !== undefined && filter.episode !== itemEpisode) return false;
    return true;
  };
  let reads = 0;
  const item = (typeId: string, props: Record<string, unknown>): Item => ({ typeId, getDynamicProperty: (k: string) => { reads++; return props[k]; } });
  const kinds: Item[] = [
    item('minecraft:dirt', {}), item('minecraft:compass', { 'economy:target': 't1' }), item('minecraft:lodestone_compass', {}),
    item('economy:bounty_compass', { 'economy:target': 't1', 'economy:hunter': 'h1', 'economy:license_id': 'L1', 'economy:episode': 1 }),
    item('economy:bounty_compass', { 'economy:target': 't2', 'economy:hunter': 'h1', 'economy:license_id': 'L2', 'economy:episode': 2 }),
    item('economy:bounty_compass', { target: 't1', hunter: 'h2', license_id: 'L1', episode: 1 }), // legacy keys only
    item('economy:bounty_compass', { 'economy:target': 't1', target: 't2', 'economy:episode': 3 }), // current key wins
    item('economy:bounty_compass', {}),
  ];
  const filters = [undefined, { target: 't1' }, { target: 't2' }, { hunter: 'h1' }, { hunter: 'h2', target: 't1' },
    { licenseId: 'L1' }, { episode: 1 }, { episode: 3, target: 't1' }, { target: 't1', hunter: 'h1', licenseId: 'L1', episode: 1 }, { target: 'nobody' }];
  const playerWith = (slots: Array<Item | undefined>, hands: Record<string, Item | undefined> = {}, failAt?: number) => ({
    id: 'p', isValid: true, getComponent: (id: string) => id === 'minecraft:inventory' ? { container: { size: slots.length,
      getItem: (i: number) => { if (i === failAt) throw Error('slot unreadable'); return slots[i]; }, setItem: (i: number, v?: Item) => { slots[i] = v; } } } :
      id === 'minecraft:equippable' ? { getEquipment: (s: string) => hands[s], setEquipment: (s: string, v?: Item) => { hands[s] = v; } } : undefined,
  }) as unknown as BedrockPlayerLike;

  it('removes exactly the items the 56 matcher removed, for every filter', () => {
    for (const filter of filters) {
      const slots = [...kinds], hands: Record<string, Item | undefined> = { Offhand: kinds[3], Mainhand: kinds[5] };
      const expected = [...kinds.map(k => original(k, filter)), original(hands.Offhand, filter), original(hands.Mainhand, filter)];
      const removed = cleanupPlayerBountyCompasses(playerWith(slots, hands), filter);
      const actual = [...slots.map(s => s === undefined), hands.Offhand === undefined, hands.Mainhand === undefined];
      assert.deepEqual(actual, expected, JSON.stringify(filter));
      assert.equal(removed, expected.filter(Boolean).length);
    }
  });

  it('ordinary items and regular compasses cost no metadata reads', () => {
    reads = 0;
    const slots = Array.from({ length: 36 }, (_, i) => item(i % 3 ? 'minecraft:dirt' : 'minecraft:compass', { 'economy:target': 't1' }));
    assert.equal(cleanupPlayerBountyCompasses(playerWith(slots, { Offhand: item('minecraft:shield', {}) }), { target: 't1' }), 0);
    assert.equal(reads, 0, 'the 56 matcher made 8 reads per occupied slot and hand here');
  });

  it('reports a completed scan, and an unreadable slot or invalid player as incomplete', () => {
    assert.deepEqual(cleanupPlayerBountyCompassesReport(playerWith([kinds[3], kinds[0]]), { target: 't1' }), { removed: 1, complete: true });
    const slots = [kinds[3], kinds[0], kinds[3]];
    assert.deepEqual(cleanupPlayerBountyCompassesReport(playerWith(slots, {}, 1), { target: 't1' }), { removed: 1, complete: false });
    assert.ok(slots[2], 'the scan stopped at the unreadable slot, so a retry is still needed');
    assert.deepEqual(cleanupPlayerBountyCompassesReport({ id: 'gone', isValid: false } as unknown as BedrockPlayerLike), { removed: 0, complete: false });
  });
});
