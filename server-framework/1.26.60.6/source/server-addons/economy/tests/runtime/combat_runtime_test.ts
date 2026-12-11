/**
 * Colosseum Combat Runtime & Zero-Loss Adapter Test Suite
 *
 * Comprehensive verification of:
 * 1. Spatial Zone Classification (PLAZA_SAFE, ARENA, WILDERNESS)
 * 2. Arena Zero-Loss KO Interception (1v1 and 2v2)
 * 3. Health & Saturation Restoration (Deferred & Final GG)
 * 4. Zero Item Loss & Zero Armor Durability Loss
 * 5. GG Handshake Phase (6 seconds countdown) & Safe Plaza Teleportation
 * 6. Disconnect Handling (1v1 forfeit, 2v2 elimination & solo clutch, Draw full refunds)
 * 7. Wilderness 10-Second Combat Tagging & Combat Log Penalty
 * 8. Wilderness Streak Powers Application (Flame Strikes, Slowness Crits, Phoenix Defiance)
 * 9. Strict Arena Perk Suppression (Speed, Fire, Slowness, Phoenix strictly disabled)
 * 10. Clean Environment Mockability & Fault Safety
 * 11. Codex Audit Regressions (Findings 2, 3, 4, 5, 8, 9)
 * 12. Meaningful Restricted Port Setter, Custody Failure, Event Ordering, and Partial Ack Suites
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  CombatRuntime,
  createCombatRuntime,
  classifyCombatZone,
  DEFAULT_COMBAT_ZONE_CONFIG,
  CombatZoneConfig,
  Coordinate3D,
  CombatPreHurtEvent,
  PlayerMeleeAttackEvent,
  CombatEnvironmentPort,
  ArmorDurabilitySnapshot,
  CombatRuntimeError,
  CombatLoggingKillEvidence,
  CombatRecoveryStateSnapshot,
  PlazaRestorationRecord,
  deepClone,
  deepFreeze,
} from '../../src/runtime/combat_runtime.js';

import {
  createMatch,
  GG_DURATION_MS,
  MAX_MATCH_DURATION_MS,
  STARTING_GLORY_ELO,
  GLORY_ELO_FLOOR,
} from '../../src/core/colosseum_engine.js';

import {
  createInitialStreakState,
  processStreakReset,
  PHOENIX_HP_RESTORED,
  PHOENIX_SPEED_LEVEL,
  PHOENIX_SPEED_DURATION_SECONDS,
  PHOENIX_KNOCKBACK_BLOCKS,
  PHOENIX_SOUND_CUE,
} from '../../src/core/streak_powers.js';

// ============================================================================
// Test Environment Mock Port (Explicit Qualified Fixture)
// ============================================================================

interface EffectCall {
  playerId: string;
  effect: string;
  durationTicks: number;
  amplifier: number;
}

interface TeleportCall {
  playerId: string;
  location: Coordinate3D;
  dimension?: string;
}

interface FireCall {
  playerId: string;
  durationSeconds: number;
}

interface KnockbackCall {
  targetId: string;
  sourceLocation: Coordinate3D;
  blocks: number;
}

class MockCombatEnvironment implements CombatEnvironmentPort {
  public teleports: TeleportCall[] = [];
  public healthRestorations: Array<{ playerId: string; health?: number; saturation?: number }> = [];
  public appliedEffects: EffectCall[] = [];
  public removedEffects: Array<{ playerId: string; effect: string }> = [];
  public fires: FireCall[] = [];
  public knockbacks: KnockbackCall[] = [];
  public broadcasts: string[] = [];
  public messages: Array<{ playerId: string; message: string }> = [];
  public sounds: Array<{ playerId: string; sound: string }> = [];
  public nativeHealthWrites: Array<{ playerId: string; hp: number }> = [];
  public playerHealthMap = new Map<string, { currentValue: number; effectiveMax: number }>();
  public armorDurabilities = new Map<string, ArmorDurabilitySnapshot>();
  public arenaCustodyQualified = true;
  public autoEquip = true;

  public reset(): void {
    this.teleports = [];
    this.healthRestorations = [];
    this.appliedEffects = [];
    this.removedEffects = [];
    this.fires = [];
    this.knockbacks = [];
    this.broadcasts = [];
    this.messages = [];
    this.sounds = [];
    this.nativeHealthWrites = [];
    this.playerHealthMap.clear();
    this.armorDurabilities.clear();
    this.arenaCustodyQualified = true;
    this.autoEquip = true;
  }

  public isArenaCustodyQualified(_playerId: string): boolean {
    return this.arenaCustodyQualified;
  }

  public teleportPlayer(playerId: string, location: Coordinate3D, dimension?: string): void {
    this.teleports.push({ playerId, location, dimension });
  }

  public restoreHealthAndSaturation(playerId: string, health?: number, saturation?: number): void {
    this.healthRestorations.push({ playerId, health, saturation });
    if (health !== undefined) {
      this.setPlayerHealth(playerId, health);
    }
  }

  public applyEffect(playerId: string, effect: string, durationTicks: number, amplifier: number): void {
    this.appliedEffects.push({ playerId, effect, durationTicks, amplifier });
  }

  public removeEffect(playerId: string, effect: string): void {
    this.removedEffects.push({ playerId, effect });
  }

  public setOnFire(playerId: string, durationSeconds: number): void {
    this.fires.push({ playerId, durationSeconds });
  }

  public applyKnockback(targetId: string, sourceLocation: Coordinate3D, blocks: number): void {
    this.knockbacks.push({ targetId, sourceLocation, blocks });
  }

  public broadcastMessage(message: string): void {
    this.broadcasts.push(message);
  }

  public sendMessage(playerId: string, message: string): void {
    this.messages.push({ playerId, message });
  }

  public playSound(playerId: string, sound: string): void {
    this.sounds.push({ playerId, sound });
  }

  public getPlayerHealth(playerId: string): { currentValue: number; effectiveMax: number } | undefined {
    return this.playerHealthMap.get(playerId);
  }

  public setPlayerHealth(playerId: string, hp: number): void {
    this.nativeHealthWrites.push({ playerId, hp });
    const cur = this.playerHealthMap.get(playerId) ?? { currentValue: 20, effectiveMax: 20 };
    this.playerHealthMap.set(playerId, { ...cur, currentValue: hp });
  }

  public getArmorDurability(playerId: string): ArmorDurabilitySnapshot | undefined {
    let snap = this.armorDurabilities.get(playerId);
    if (!snap && this.autoEquip) {
      snap = {
        playerId,
        timestamp: Date.now(),
        pieces: [
          { slot: 0, typeId: 'minecraft:iron_helmet', damage: 0 },
          { slot: 1, typeId: 'minecraft:iron_chestplate', damage: 0 },
          { slot: 2, typeId: 'minecraft:iron_leggings', damage: 0 },
          { slot: 3, typeId: 'minecraft:iron_boots', damage: 0 },
        ],
      };
      this.armorDurabilities.set(playerId, snap);
    }
    return snap;
  }

  public setArmorDurability(playerId: string, snapshot: ArmorDurabilitySnapshot): void {
    this.armorDurabilities.set(playerId, snapshot);
  }
}

// ============================================================================
// Test Suite
// ============================================================================

describe('Colosseum Combat Runtime & Zero-Loss Adapter', () => {
  let mockEnv: MockCombatEnvironment;
  let runtime: CombatRuntime;
  const START_TIME = 1_700_000_000_000;

  beforeEach(() => {
    mockEnv = new MockCombatEnvironment();
    runtime = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, mockEnv);
  });

  // ==========================================================================
  // 1. Spatial Zone Classification
  // ==========================================================================
  describe('Zone Classification & Spatial Boundaries', () => {
    it('classifies PLAZA_SAFE inside plaza bounds', () => {
      const pos: Coordinate3D = { x: 100, y: 70, z: 200 };
      assert.equal(runtime.classifyZone(pos), 'PLAZA_SAFE');
    });

    it('classifies ARENA inside colosseum bounds', () => {
      const pos: Coordinate3D = { x: 190, y: 70, z: 200 };
      assert.equal(runtime.classifyZone(pos), 'ARENA');
    });

    it('classifies WILDERNESS outside protected zones', () => {
      const pos: Coordinate3D = { x: 500, y: 70, z: 800 };
      assert.equal(runtime.classifyZone(pos), 'WILDERNESS');
    });

    it('classifies other dimensions as WILDERNESS unconditionally', () => {
      const pos: Coordinate3D = { x: 100, y: 70, z: 200 };
      assert.equal(runtime.classifyZone(pos, 'minecraft:the_nether'), 'WILDERNESS');
      assert.equal(runtime.classifyZone(pos, 'minecraft:the_end'), 'WILDERNESS');
    });

    it('supports custom zone configurations', () => {
      const customConfig: CombatZoneConfig = {
        dimension: 'minecraft:overworld',
        plazaSafeBounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } },
        arenaBounds: { min: { x: 20, y: 0, z: 0 }, max: { x: 30, y: 10, z: 10 } },
        safePlazaSpawn: { x: 5, y: 1, z: 5 },
        arenaSpectatorSpawn: { x: 25, y: 12, z: 5 },
        combatTagDurationMs: 8_000,
        ggDurationMs: 5_000,
        maxMatchDurationMs: 180_000,
      };
      const customRuntime = createCombatRuntime(customConfig, mockEnv);

      assert.equal(customRuntime.classifyZone({ x: 5, y: 5, z: 5 }), 'PLAZA_SAFE');
      assert.equal(customRuntime.classifyZone({ x: 25, y: 5, z: 5 }), 'ARENA');
      assert.equal(customRuntime.classifyZone({ x: 15, y: 5, z: 5 }), 'WILDERNESS');
    });
  });

  // ==========================================================================
  // 2. Safe Zone Protection (PLAZA_SAFE)
  // ==========================================================================
  describe('Plaza Safe Zone Protection', () => {
    it('cancels all incoming combat damage in PLAZA_SAFE', () => {
      const event: CombatPreHurtEvent = {
        hurtEntityId: 'visitor_1',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'attacker_1' },
        hurtLocation: { x: 100, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const result = runtime.handleEntityHurtBefore(event, START_TIME);
      assert.equal(event.cancel, true);
      assert.equal(result.cancelled, true);
      assert.equal(result.action, 'PLAZA_SAFE_CANCELLED');
    });

    it('denies melee attack originating from or targeting PLAZA_SAFE', () => {
      const attack: PlayerMeleeAttackEvent = {
        attackerId: 'player_a',
        targetId: 'player_b',
        attackerLocation: { x: 100, y: 70, z: 200 }, // in plaza
        targetLocation: { x: 102, y: 70, z: 200 },   // in plaza
        dimension: 'minecraft:overworld',
        isJumpCrit: false,
      };

      const result = runtime.handlePlayerMeleeAttack(attack, START_TIME);
      assert.equal(result.allowed, false);
      assert.equal(result.combatTagged, false);
    });

    it('allows PLAZA_SAFE combat when isBountyCombatAllowed predicate authorizes bounty hunt (No Safe Harbor)', () => {
      const customConfig: CombatZoneConfig = {
        ...DEFAULT_COMBAT_ZONE_CONFIG,
        isBountyCombatAllowed: (targetId, attackerId) => targetId === 'outlaw_1' && attackerId === 'hunter_1',
      };
      const customRuntime = new CombatRuntime(customConfig, mockEnv);

      // 1. Authorized bounty hunt in plaza safe is permitted
      const authorizedEvent: CombatPreHurtEvent = {
        hurtEntityId: 'outlaw_1',
        damage: 8,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'hunter_1' },
        hurtLocation: { x: 100, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };
      const authResult = customRuntime.handleEntityHurtBefore(authorizedEvent, START_TIME);
      assert.equal(authorizedEvent.cancel, false);
      assert.equal(authResult.cancelled, false);
      assert.equal(authResult.action, 'WILDERNESS_STANDARD_HIT');

      // 2. Unauthorized bystander attack against peaceful player in plaza safe remains strictly cancelled
      const bystanderEvent: CombatPreHurtEvent = {
        hurtEntityId: 'citizen_1',
        damage: 8,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'stranger_1' },
        hurtLocation: { x: 100, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };
      const bystanderResult = customRuntime.handleEntityHurtBefore(bystanderEvent, START_TIME);
      assert.equal(bystanderEvent.cancel, true);
      assert.equal(bystanderResult.cancelled, true);
      assert.equal(bystanderResult.action, 'PLAZA_SAFE_CANCELLED');

      // 3. Melee attack in plaza safe is allowed for authorized hunt and applies combat tag
      const meleeAttack: PlayerMeleeAttackEvent = {
        attackerId: 'hunter_1',
        targetId: 'outlaw_1',
        attackerLocation: { x: 100, y: 70, z: 200 },
        targetLocation: { x: 102, y: 70, z: 200 },
        dimension: 'minecraft:overworld',
        isJumpCrit: false,
      };
      const meleeResult = customRuntime.handlePlayerMeleeAttack(meleeAttack, START_TIME);
      assert.equal(meleeResult.allowed, true);
      assert.equal(meleeResult.combatTagged, true);
      const testHit=customRuntime.handlePlayerMeleeAttack(meleeAttack,START_TIME,7,true);
      assert.equal(testHit.hitEffects.igniteEnemies,true);
      assert.equal(testHit.combatTagged,false);
    });
  });

  // ==========================================================================
  // 3. Arena Zero-Loss KO Interception (1v1)
  // ==========================================================================
  describe('Arena Zero-Loss KO Interception (1v1)', () => {
    let matchId: string;

    beforeEach(() => {
      matchId = 'arena_1v1_test';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'gladiator_a', team: 'team_a', initialRating: 1000 },
          { playerId: 'gladiator_b', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 1000);
      runtime.startCombatMatch(matchId, START_TIME + 6000);
    });

    it('allows non-lethal damage in arena and updates tracked health without cancelling', () => {
      runtime.setPlayerHealth('gladiator_a', 20);

      const event: CombatPreHurtEvent = {
        hurtEntityId: 'gladiator_a',
        damage: 6,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'gladiator_b' },
        hurtLocation: { x: 190, y: 70, z: 200 }, // in arena
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const res = runtime.handleEntityHurtBefore(event, START_TIME + 7000);
      assert.equal(event.cancel, false);
      assert.equal(res.cancelled, false);
      assert.equal(res.action, 'ARENA_NON_LETHAL');
      assert.equal(runtime.getPlayerHealth('gladiator_a').currentValue, 14);
    });

    it('intercepts lethal damage: cancels damage, marks eliminated, restores full 20 HP and enters GG phase', () => {
      runtime.setPlayerHealth('gladiator_a', 8);

      const event: CombatPreHurtEvent = {
        hurtEntityId: 'gladiator_a',
        damage: 10, // 10 >= 8 -> lethal!
        damageSource: { cause: 'entity_attack', damagingEntityId: 'gladiator_b' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const res = runtime.handleEntityHurtBefore(event, START_TIME + 8000);

      // 1. Damage must be cancelled (EntityHurtBeforeEvent.cancel = true)
      assert.equal(event.cancel, true);
      assert.equal(res.cancelled, true);
      assert.equal(res.action, 'ARENA_ZERO_LOSS_KO');

      // 2. State machine synchronously updated
      assert.ok(res.match);
      assert.equal(res.match?.state, 'GG');
      assert.equal(res.match?.outcome, 'team_b');

      // 3. Deferred restoration: both players restored to full 20 HP and saturation for GG phase
      assert.equal(runtime.getPlayerHealth('gladiator_a').currentValue, 20);
      assert.equal(runtime.getPlayerHealth('gladiator_b').currentValue, 20);

      // Verify synchronous phase did not mutate environment directly (Script API restricted context)
      // Mutations are processed in the writable tick phase
      runtime.processDeferredMutations();

      // Verify environment received health restoration calls
      const restorationsA = mockEnv.healthRestorations.filter(h => h.playerId === 'gladiator_a');
      assert.ok(restorationsA.length >= 1);
      assert.equal(restorationsA[restorationsA.length - 1].health, 20);

      // 4. GG announcement broadcasted
      assert.ok(mockEnv.broadcasts.some(b => b.includes('Match concluded')));
    });

    it('cancels any further damage to eliminated fighters or during GG phase', () => {
      runtime.setPlayerHealth('gladiator_a', 2);
      const lethalEvent: CombatPreHurtEvent = {
        hurtEntityId: 'gladiator_a',
        damage: 5,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'gladiator_b' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };
      runtime.handleEntityHurtBefore(lethalEvent, START_TIME + 8000);

      // Attempt second hit during GG phase
      const lateEvent: CombatPreHurtEvent = {
        hurtEntityId: 'gladiator_a',
        damage: 4,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'gladiator_b' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };
      const lateRes = runtime.handleEntityHurtBefore(lateEvent, START_TIME + 9000);
      assert.equal(lateEvent.cancel, true);
      assert.equal(lateRes.cancelled, true);
      assert.equal(lateRes.action, 'ARENA_ELIMINATED_CANCELLED');
    });

    it('rejects outsider damage from entities not part of the active match', () => {
      const outsiderEvent: CombatPreHurtEvent = {
        hurtEntityId: 'gladiator_a',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'spectator_x' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };
      const res = runtime.handleEntityHurtBefore(outsiderEvent, START_TIME + 7000);
      assert.equal(outsiderEvent.cancel, true);
      assert.equal(res.action, 'ARENA_OUTSIDER_CANCELLED');
    });
  });

  // ==========================================================================
  // 4. Arena Zero-Loss KO Interception (2v2)
  // ==========================================================================
  describe('Arena Zero-Loss KO Interception (2v2)', () => {
    let matchId: string;

    beforeEach(() => {
      matchId = 'arena_2v2_test';
      const match = createMatch({
        matchId,
        mode: '2v2',
        stakeTier: 10,
        participants: [
          { playerId: 'a1', team: 'team_a', initialRating: 1000 },
          { playerId: 'a2', team: 'team_a', initialRating: 1000 },
          { playerId: 'b1', team: 'team_b', initialRating: 1000 },
          { playerId: 'b2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 1000);
      runtime.startCombatMatch(matchId, START_TIME + 6000);
    });

    it('first KO in 2v2 does NOT heal active fighters; active fighters continue with current HP', () => {
      // Set active healths
      runtime.setPlayerHealth('a1', 5);
      runtime.setPlayerHealth('a2', 12);
      runtime.setPlayerHealth('b1', 15);
      runtime.setPlayerHealth('b2', 18);

      // B1 knocks out A1
      const koEvent: CombatPreHurtEvent = {
        hurtEntityId: 'a1',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'b1' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };
      const res = runtime.handleEntityHurtBefore(koEvent, START_TIME + 10000);

      // KO intercepted
      assert.equal(koEvent.cancel, true);
      assert.equal(res.action, 'ARENA_ZERO_LOSS_KO');
      assert.ok(res.match);
      assert.equal(res.match?.state, 'ACTIVE'); // Match still active because A2 is alive!

      // Eliminated fighter A1 is restored to full health for spectator safety
      assert.equal(runtime.getPlayerHealth('a1').currentValue, 20);

      // CRITICAL REQUIREMENT: Active fighters A2, B1, B2 are NOT healed!
      assert.equal(runtime.getPlayerHealth('a2').currentValue, 12);
      assert.equal(runtime.getPlayerHealth('b1').currentValue, 15);
      assert.equal(runtime.getPlayerHealth('b2').currentValue, 18);

      // Process deferred side-effects in writable phase
      runtime.processDeferredMutations();

      // A1 was teleported to spectator area
      assert.ok(mockEnv.teleports.some(t => t.playerId === 'a1' && t.location.y === DEFAULT_COMBAT_ZONE_CONFIG.arenaSpectatorSpawn.y));
    });

    it('strictly cancels friendly fire between teammates in 2v2', () => {
      const ffEvent: CombatPreHurtEvent = {
        hurtEntityId: 'a1',
        damage: 4,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'a2' }, // Teammate!
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };
      const res = runtime.handleEntityHurtBefore(ffEvent, START_TIME + 8000);
      assert.equal(ffEvent.cancel, true);
      assert.equal(res.action, 'ARENA_FRIENDLY_FIRE_CANCELLED');
    });

    it('second KO on team transitions match to GG and restores ALL fighters to full 20 HP', () => {
      runtime.setPlayerHealth('a1', 4);
      runtime.setPlayerHealth('a2', 6);
      runtime.setPlayerHealth('b1', 14);
      runtime.setPlayerHealth('b2', 16);

      // 1st KO: A1
      runtime.handleEntityHurtBefore({
        hurtEntityId: 'a1',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'b1' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      }, START_TIME + 7000);

      // 2nd KO: A2
      const finalKo = runtime.handleEntityHurtBefore({
        hurtEntityId: 'a2',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'b2' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      }, START_TIME + 8000);

      assert.equal(finalKo.match?.state, 'GG');
      assert.equal(finalKo.match?.outcome, 'team_b');

      // Now ALL 4 participants must be at full 20 HP!
      assert.equal(runtime.getPlayerHealth('a1').currentValue, 20);
      assert.equal(runtime.getPlayerHealth('a2').currentValue, 20);
      assert.equal(runtime.getPlayerHealth('b1').currentValue, 20);
      assert.equal(runtime.getPlayerHealth('b2').currentValue, 20);
    });
  });

  // ==========================================================================
  // 5. GG Handshake Phase (6 seconds) & Safe Plaza Teleportation
  // ==========================================================================
  describe('GG Phase & Safe Plaza Return', () => {
    let matchId: string;

    beforeEach(() => {
      matchId = 'arena_gg_test';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'p1', team: 'team_a', initialRating: 1000 },
          { playerId: 'p2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 1000);
      runtime.startCombatMatch(matchId, START_TIME + 5000);

      // Trigger knockout to enter GG at START_TIME + 10000
      runtime.setPlayerHealth('p2', 5);
      runtime.handleEntityHurtBefore({
        hurtEntityId: 'p2',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'p1' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      }, START_TIME + 10000);
    });

    it('cancels all damage during the 6-second GG celebration window', () => {
      const ggHit: CombatPreHurtEvent = {
        hurtEntityId: 'p1',
        damage: 5,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'p2' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };
      const res = runtime.handleEntityHurtBefore(ggHit, START_TIME + 12000); // 2s into GG
      assert.equal(ggHit.cancel, true);
      assert.equal(res.action, 'ARENA_ELIMINATED_CANCELLED');
    });

    it('settles match after 6 seconds and teleports participants to designated safe plaza spawn point', () => {
      // Advance clock by 6000ms (GG duration)
      const tickRes = runtime.tick(START_TIME + 10000 + GG_DURATION_MS);

      assert.equal(tickRes.settledMatches.length, 1);
      const settled = tickRes.settledMatches[0];
      assert.equal(settled.state, 'SETTLED');
      assert.equal(settled.settlement?.outcome, 'team_a');

      // Flush deferred mutations queued for plaza return
      runtime.processDeferredMutations();

      // Both players teleported to safe plaza spawn
      const p1Teleports = mockEnv.teleports.filter(t => t.playerId === 'p1');
      const p2Teleports = mockEnv.teleports.filter(t => t.playerId === 'p2');
      assert.ok(p1Teleports.some(t => t.location.x === DEFAULT_COMBAT_ZONE_CONFIG.safePlazaSpawn.x));
      assert.ok(p2Teleports.some(t => t.location.x === DEFAULT_COMBAT_ZONE_CONFIG.safePlazaSpawn.x));
    });
  });

  // ==========================================================================
  // 6. Arena Disconnect Handling
  // ==========================================================================
  describe('Arena Disconnect Handling', () => {
    it('disconnected 1v1 player forfeits immediately to opponent', () => {
      const matchId = 'dc_1v1';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'dc_p1', team: 'team_a', initialRating: 1000 },
          { playerId: 'dc_p2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 1000);
      runtime.startCombatMatch(matchId, START_TIME + 2000);

      // dc_p1 disconnects
      const dcRes = runtime.handlePlayerDisconnect('dc_p1', START_TIME + 5000);
      assert.equal(dcRes.inArena, true);
      assert.ok(dcRes.match);
      assert.equal(dcRes.match?.state, 'GG');
      assert.equal(dcRes.match?.outcome, 'team_b'); // opponent wins!

      // When settled, dc_p2 wins 18 coins, dc_p1 gets 0
      const settled = runtime.settleGGMatch(matchId, START_TIME + 5000 + GG_DURATION_MS);
      const s1 = settled.settlement?.playerSettlements.find(s => s.playerId === 'dc_p1');
      const s2 = settled.settlement?.playerSettlements.find(s => s.playerId === 'dc_p2');
      assert.equal(s1?.payout, 0);
      assert.equal(s2?.payout, 18);
    });

    it('disconnected 2v2 player is eliminated; solo clutch partner receives entire 90% team purse', () => {
      const matchId = 'dc_2v2_solo_clutch';
      const match = createMatch({
        matchId,
        mode: '2v2',
        stakeTier: 10, // Pot 40, House Fee 4, Team Purse 36
        participants: [
          { playerId: 'c_a1', team: 'team_a', initialRating: 1000 },
          { playerId: 'c_a2', team: 'team_a', initialRating: 1000 },
          { playerId: 'c_b1', team: 'team_b', initialRating: 1000 },
          { playerId: 'c_b2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 1000);
      runtime.startCombatMatch(matchId, START_TIME + 2000);

      // A1 disconnects! A2 continues solo!
      const dcRes = runtime.handlePlayerDisconnect('c_a1', START_TIME + 5000);
      assert.equal(dcRes.inArena, true);
      assert.equal(dcRes.match?.state, 'ACTIVE'); // Match continues!

      // Solo clutcher A2 knocks out B1 and B2!
      runtime.setPlayerHealth('c_b1', 5);
      runtime.handleEntityHurtBefore({
        hurtEntityId: 'c_b1',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'c_a2' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      }, START_TIME + 7000);

      runtime.setPlayerHealth('c_b2', 5);
      const finalHit = runtime.handleEntityHurtBefore({
        hurtEntityId: 'c_b2',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'c_a2' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      }, START_TIME + 8000);

      assert.equal(finalHit.match?.state, 'GG');
      assert.equal(finalHit.match?.outcome, 'team_a'); // Team A wins via solo clutch!

      // Settle match
      const settled = runtime.settleGGMatch(matchId, START_TIME + 8000 + GG_DURATION_MS);
      const sa1 = settled.settlement?.playerSettlements.find(s => s.playerId === 'c_a1');
      const sa2 = settled.settlement?.playerSettlements.find(s => s.playerId === 'c_a2');

      // SPEC GUARANTEE: Disconnected A1 gets 0 payout and 0 Elo gain
      assert.equal(sa1?.payout, 0);
      assert.equal(sa1?.ratingDelta, 0);

      // SPEC GUARANTEE: Solo clutcher A2 receives the ENTIRE 90% team purse (36 coins)!
      assert.equal(sa2?.payout, 36);
      assert.ok((sa2?.ratingDelta ?? 0) > 0);
    });

    it('disconnected arena participant recovers at safe plaza on reconnect with full health', () => {
      const matchId = 'dc_reconnect';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'dc_rec_1', team: 'team_a', initialRating: 1000 },
          { playerId: 'dc_rec_2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 500);
      runtime.startCombatMatch(matchId, START_TIME + 1000);

      runtime.handlePlayerDisconnect('dc_rec_1', START_TIME + 2000);

      // Reconnect
      const recRes = runtime.handlePlayerReconnect('dc_rec_1');
      assert.equal(recRes.restoredAtPlaza, false);
      assert.equal(recRes.restorationPending, true);
      assert.equal(recRes.healthRestored, false);

      // Lookup cannot claim or perform recovery; a verified lifecycle consumer owns effects.
      assert.equal(recRes.restorationScheduled, false);
      assert.ok(runtime.getPendingPlazaRestoration('dc_rec_1'));
      assert.equal(runtime.acknowledgePlazaRestoration('dc_rec_1', recRes.restorationId!), true);
      assert.equal(runtime.getPendingPlazaRestoration('dc_rec_1'), undefined);
    });
  });

  // ==========================================================================
  // 7. Arena Draws (Timeout >5 min & Simultaneous Final KOs)
  // ==========================================================================
  describe('Arena Draw Resolution', () => {
    it('draw on match exceeding 5 minutes (>300,000ms): 100% full refunds, 0 house fee, 0 Elo changes', () => {
      const matchId = 'draw_timeout';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 25, // 25 coins each
        participants: [
          { playerId: 't_a', team: 'team_a', initialRating: 1000 },
          { playerId: 't_b', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME);
      runtime.startCombatMatch(matchId, START_TIME);

      // Tick at 5 minutes + 1 ms
      const tick1 = runtime.tick(START_TIME + MAX_MATCH_DURATION_MS + 1);
      assert.equal(tick1.timedOutMatches.length, 1);
      assert.equal(tick1.timedOutMatches[0].state, 'GG');
      assert.equal(tick1.timedOutMatches[0].outcome, 'DRAW');

      // Tick after 6 seconds GG duration
      const tick2 = runtime.tick(START_TIME + MAX_MATCH_DURATION_MS + 1 + GG_DURATION_MS);
      assert.equal(tick2.settledMatches.length, 1);
      const settlement = tick2.settledMatches[0].settlement;

      assert.equal(settlement?.outcome, 'DRAW');
      assert.equal(settlement?.houseFee, 0); // 0 fee on draw!
      assert.equal(settlement?.totalPayouts, 0);
      assert.equal(settlement?.totalRefunds, 50); // 100% refund of total pot

      for (const ps of settlement?.playerSettlements ?? []) {
        assert.equal(ps.refund, 25);
        assert.equal(ps.payout, 0);
        assert.equal(ps.netCoinChange, 0);
        assert.equal(ps.ratingDelta, 0);
        assert.equal(ps.newRating, 1000);
      }
    });

    it('draw on simultaneous final knockouts: 100% full refunds and zero loss', () => {
      const matchId = 'draw_simul_ko';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 's_a', team: 'team_a', initialRating: 1000 },
          { playerId: 's_b', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME);
      runtime.startCombatMatch(matchId, START_TIME);

      // Mutual knockout
      const updated = runtime.handleSimultaneousKnockout(matchId, ['s_a', 's_b'], START_TIME + 15000);
      assert.equal(updated.state, 'GG');
      assert.equal(updated.outcome, 'DRAW');

      const settled = runtime.settleGGMatch(matchId, START_TIME + 15000 + GG_DURATION_MS);
      assert.equal(settled.settlement?.outcome, 'DRAW');
      assert.equal(settled.settlement?.houseFee, 0);
      assert.equal(settled.settlement?.totalRefunds, 20);
    });
  });

  // ==========================================================================
  // 8. Wilderness 10-Second Combat Tagging & Combat Logging
  // ==========================================================================
  describe('Wilderness Combat Tagging & Combat Logging', () => {
    it('applies 10-second combat tag to both hunter and target on damaging hit', () => {
      const attack: PlayerMeleeAttackEvent = {
        attackerId: 'hunter_1',
        targetId: 'target_1',
        attackerLocation: { x: 500, y: 70, z: 500 },
        targetLocation: { x: 502, y: 70, z: 500 },
        dimension: 'minecraft:overworld',
        isJumpCrit: false,
      };

      const res = runtime.handlePlayerMeleeAttack(attack, START_TIME);
      assert.equal(res.allowed, true);
      assert.equal(res.inArena, false);
      assert.equal(res.combatTagged, true);

      assert.equal(runtime.isCombatTagged('hunter_1', START_TIME), true);
      assert.equal(runtime.isCombatTagged('target_1', START_TIME), true);
      assert.equal(runtime.isCombatTagged('target_1', START_TIME + 5000), true);
      assert.equal(runtime.isCombatTagged('target_1', START_TIME + 10000), false); // expires at 10s
    });

    it('refreshes 10-second combat tag on subsequent attacks', () => {
      runtime.applyCombatTag('p1', 'p2', START_TIME);
      assert.equal(runtime.getCombatTag('p1', START_TIME + 5000)?.expiresAt, START_TIME + 10000);

      // Re-hit at 5 seconds
      runtime.applyCombatTag('p1', 'p2', START_TIME + 5000);
      assert.equal(runtime.getCombatTag('p1', START_TIME + 5000)?.expiresAt, START_TIME + 15000);
      assert.equal(runtime.isCombatTagged('p1', START_TIME + 12000), true);
      assert.equal(runtime.isCombatTagged('p1', START_TIME + 15001), false);
    });

    it('combat logging: tagged player disconnecting in wilderness triggers streak reset with cause TAGGED_DISCONNECT_EXECUTION', () => {
      // Set initial streak of 6
      const streak = { ...createInitialStreakState('logged_player'), currentStreak: 6, killStreakBest: 6 };
      runtime.setStreakState('logged_player', streak);

      // Tag player
      runtime.applyCombatTag('logged_player', 'hunter_x', START_TIME);

      // Player disconnects while combat tagged
      const dcRes = runtime.handlePlayerDisconnect('logged_player', START_TIME + 3000);
      assert.equal(dcRes.inArena, false);
      assert.equal(dcRes.wasCombatTagged, true);
      assert.ok(dcRes.streakReset);
      assert.equal(dcRes.streakReset?.cause, 'TAGGED_DISCONNECT_EXECUTION');
      assert.equal(dcRes.streakReset?.previousStreak, 6);
      assert.equal(dcRes.streakReset?.newState.currentStreak, 0);
      assert.equal(dcRes.streakReset?.newState.killStreakBest, 6); // Best preserved!

      // Tag cleared
      assert.equal(runtime.isCombatTagged('logged_player', START_TIME + 3000), false);

      // Alert deferred mutation queued
      runtime.processDeferredMutations();
      assert.ok(mockEnv.broadcasts.some(b => b.includes('COMBAT LOG')));
    });

    it('disconnecting without combat tag incurs zero penalty', () => {
      const streak = { ...createInitialStreakState('peaceful_player'), currentStreak: 5 };
      runtime.setStreakState('peaceful_player', streak);

      const dcRes = runtime.handlePlayerDisconnect('peaceful_player', START_TIME);
      assert.equal(dcRes.wasCombatTagged, false);
      assert.equal(dcRes.streakReset, undefined);
      assert.equal(runtime.getStreakState('peaceful_player').currentStreak, 5);
    });
  });

  // ==========================================================================
  // 9. Wilderness Streak Powers Application
  // ==========================================================================
  describe('Wilderness Streak Powers Application', () => {
    it('applies Flame Strikes (2.5s fire) for streak 5+ attacker', () => {
      const streak = { ...createInitialStreakState('pyro_player'), currentStreak: 5 };
      runtime.setStreakState('pyro_player', streak);

      const attack: PlayerMeleeAttackEvent = {
        attackerId: 'pyro_player',
        targetId: 'victim_1',
        attackerLocation: { x: 500, y: 70, z: 500 },
        targetLocation: { x: 502, y: 70, z: 500 },
        dimension: 'minecraft:overworld',
        isJumpCrit: false,
      };

      const res = runtime.handlePlayerMeleeAttack(attack, START_TIME);
      assert.equal(res.hitEffects.igniteEnemies, true);
      assert.equal(res.hitEffects.igniteDurationSeconds, 2.5);

      // Check environment setOnFire called
      assert.ok(mockEnv.fires.some(f => f.playerId === 'victim_1' && f.durationSeconds === 2.5));
    });

    it('applies Slowness I (2s) on jump crits for streak 7+ attacker', () => {
      const streak = { ...createInitialStreakState('thunder_player'), currentStreak: 7 };
      runtime.setStreakState('thunder_player', streak);

      const attack: PlayerMeleeAttackEvent = {
        attackerId: 'thunder_player',
        targetId: 'victim_2',
        attackerLocation: { x: 500, y: 70, z: 500 },
        targetLocation: { x: 502, y: 70, z: 500 },
        dimension: 'minecraft:overworld',
        isJumpCrit: true, // Jump crit!
      };

      const res = runtime.handlePlayerMeleeAttack(attack, START_TIME);
      assert.equal(res.hitEffects.inflictSlowness, true);
      assert.equal(res.hitEffects.slownessDurationSeconds, 2);
      assert.ok(mockEnv.appliedEffects.some(e => e.playerId === 'victim_2' && e.effect === 'slowness' && e.durationTicks === 40));
      assert.equal(res.hitEffects.slownessLevel, 1);

      // Check environment applyEffect called for slowness
      assert.ok(mockEnv.appliedEffects.some(e => e.playerId === 'victim_2' && e.effect === 'slowness' && e.amplifier === 0));
    });

    it('Phoenix Defiance intercepts fatal wilderness hit: restores 8 HP, Speed II for 4s, pushes enemies ~5 blocks, plays temple gong', () => {
      const streak = {
        ...createInitialStreakState('phoenix_user'),
        displayName: 'PhoenixUser',
        currentStreak: 7,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
      };
      runtime.setStreakState('phoenix_user', streak);
      runtime.setPlayerHealth('phoenix_user', 4);

      const fatalEvent: CombatPreHurtEvent = {
        hurtEntityId: 'phoenix_user',
        damage: 10, // 10 >= 4 -> fatal hit!
        damageSource: { cause: 'entity_attack', damagingEntityId: 'assassin' },
        hurtLocation: { x: 600, y: 70, z: 600 }, // in wilderness
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const res = runtime.handleEntityHurtBefore(fatalEvent, START_TIME);

      // 1. Lethal damage intercepted!
      assert.equal(fatalEvent.cancel, true);
      assert.equal(res.cancelled, true);
      assert.equal(res.action, 'WILDERNESS_PHOENIX_INTERCEPTED');
      assert.equal(res.phoenixResult?.triggered, true);

      // 2. Phoenix restores exactly four hearts (8HP), not additive healing.
      assert.equal(runtime.getPlayerHealth('phoenix_user').currentValue, 8);

      // Process deferred mutations in writable phase
      runtime.processDeferredMutations();

      // 3. Speed II for 4s (80 ticks, amplifier 1)
      assert.ok(mockEnv.appliedEffects.some(e => e.playerId === 'phoenix_user' && e.effect === 'speed' && e.amplifier === 1 && e.durationTicks === 80));

      // 4. Temple gong sound played
      assert.ok(mockEnv.sounds.some(s => s.playerId === 'phoenix_user' && s.sound === PHOENIX_SOUND_CUE));

      // 5. Enemies pushed ~5 blocks away
      assert.ok(mockEnv.knockbacks.some(k => k.targetId === 'assassin' && k.blocks === PHOENIX_KNOCKBACK_BLOCKS));

      // 6. Phoenix marked consumed on updated state
      const updatedStreak = runtime.getStreakState('phoenix_user');
      assert.equal(updatedStreak.phoenixConsumedThisStreak, true);
      assert.equal(updatedStreak.phoenixAvailable, false);
      assert.equal(updatedStreak.currentStreak, 7); // Streak preserved!
    });

    it('held totem resolves before Phoenix without consuming charge or resetting streak',()=>{
      const state={...createInitialStreakState('totem_phoenix'),currentStreak:7,phoenixAvailable:true,phoenixConsumedThisStreak:false};
      runtime.setStreakState('totem_phoenix',state);runtime.setPlayerHealth('totem_phoenix',4);
      const event:CombatPreHurtEvent={hurtEntityId:'totem_phoenix',damage:100,healthPhase:'POST_DAMAGE',observedHealthAfterDamage:-96,heldTotem:true,damageSource:{cause:'entity_attack',damagingEntityId:'hunter'},hurtLocation:{x:600,y:70,z:600},hurtDimension:'minecraft:overworld',cancel:false};
      assert.equal(runtime.handleEntityHurtBefore(event,START_TIME).action,'WILDERNESS_STANDARD_HIT');assert.equal(event.cancel,false);
      assert.equal(runtime.getStreakState('totem_phoenix').phoenixAvailable,true);assert.equal(runtime.getStreakState('totem_phoenix').currentStreak,7);
      assert.equal(runtime.exportRecoveryState().combatLogEvidences.length,0);
      runtime.setPlayerHealth('totem_phoenix',2);
      const next={...event,heldTotem:false,cancel:false};assert.equal(runtime.handleEntityHurtBefore(next,START_TIME+1000).action,'WILDERNESS_PHOENIX_INTERCEPTED');
      assert.equal(runtime.getStreakState('totem_phoenix').phoenixConsumedThisStreak,true);
    });
    it('Absorption lets vanilla resolve damage and Totems without spending Phoenix; effect expiry restores eligibility',()=>{
      const state={...createInitialStreakState('gold_phoenix'),currentStreak:7,phoenixAvailable:true,phoenixConsumedThisStreak:false};
      runtime.setStreakState('gold_phoenix',state);runtime.setPlayerHealth('gold_phoenix',20);
      for(const observed of [17,0,-5])for(const heldTotem of [false,true]){
        const event:CombatPreHurtEvent={hurtEntityId:'gold_phoenix',damage:25,healthPhase:'POST_DAMAGE',observedHealthAfterDamage:observed,
          absorptionUnresolved:true,heldTotem,phoenixAuthorized:true,damageSource:{cause:'entityAttack',damagingEntityId:'hunter'},
          hurtLocation:{x:600,y:70,z:600},hurtDimension:'minecraft:overworld',cancel:false};
        assert.equal(runtime.handleEntityHurtBefore(event,START_TIME).action,'WILDERNESS_STANDARD_HIT');assert.equal(event.cancel,false);
        assert.deepEqual(runtime.getStreakState('gold_phoenix'),state);assert.equal(runtime.getDeferredQueueLength(),0);
      }
      const event:CombatPreHurtEvent={hurtEntityId:'gold_phoenix',damage:100,healthPhase:'POST_DAMAGE',observedHealthAfterDamage:-80,
        absorptionUnresolved:false,phoenixAuthorized:true,damageSource:{cause:'entityAttack',damagingEntityId:'hunter'},
        hurtLocation:{x:600,y:70,z:600},hurtDimension:'minecraft:overworld',cancel:false};
      assert.equal(runtime.handleEntityHurtBefore(event,START_TIME+1000).action,'WILDERNESS_PHOENIX_INTERCEPTED');
      assert.equal(event.cancel,true);assert.equal(runtime.getStreakState('gold_phoenix').phoenixAvailable,false);
    });

    it('Phoenix Defiance cannot trigger twice on the same streak; subsequent fatal hit kills and resets streak', () => {
      // Phoenix already consumed
      const streak = {
        ...createInitialStreakState('spent_phoenix'),
        currentStreak: 7,
        phoenixAvailable: false,
        phoenixConsumedThisStreak: true,
      };
      runtime.setStreakState('spent_phoenix', streak);
      runtime.setPlayerHealth('spent_phoenix', 4);

      const fatalEvent: CombatPreHurtEvent = {
        hurtEntityId: 'spent_phoenix',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'assassin' },
        hurtLocation: { x: 600, y: 70, z: 600 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const res = runtime.handleEntityHurtBefore(fatalEvent, START_TIME);

      // Damage NOT cancelled -> death
      assert.equal(fatalEvent.cancel, false);
      assert.equal(res.action, 'WILDERNESS_LETHAL_HIT');
      assert.equal(res.streakReset?.cause, 'WILDERNESS_PVP_DEATH');
      assert.equal(runtime.getStreakState('spent_phoenix').currentStreak, 0);
    });
  });

  // ==========================================================================
  // 10. Strict Arena Perk Suppression
  // ==========================================================================
  describe('Strict Arena Perk Suppression', () => {
    let matchId: string;

    beforeEach(() => {
      matchId = 'arena_suppression_test';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'super_fighter_a', team: 'team_a', initialRating: 1000 },
          { playerId: 'super_fighter_b', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);

      // Assign streak 9 + available Phoenix to super_fighter_a
      const streakA = {
        ...createInitialStreakState('super_fighter_a'),
        currentStreak: 9,
        phoenixAvailable: true,
        phoenixConsumedThisStreak: false,
      };
      runtime.setStreakState('super_fighter_a', streakA);

      runtime.startStagingMatch(matchId, START_TIME + 1000);
      runtime.startCombatMatch(matchId, START_TIME + 6000);
    });

    it('strips active potion buffs upon entering arena staging/combat', () => {
      assert.ok(mockEnv.removedEffects.some(e => e.playerId === 'super_fighter_a' && e.effect === 'speed'));
      assert.ok(mockEnv.removedEffects.some(e => e.playerId === 'super_fighter_a' && e.effect === 'night_vision'));
      assert.ok(mockEnv.removedEffects.some(e => e.playerId === 'super_fighter_a' && e.effect === 'absorption'));
    });

    it('strictly suppresses Flame Strikes inside arena even with streak >= 5', () => {
      const attack: PlayerMeleeAttackEvent = {
        attackerId: 'super_fighter_a',
        targetId: 'super_fighter_b',
        attackerLocation: { x: 190, y: 70, z: 200 },
        targetLocation: { x: 192, y: 70, z: 200 },
        dimension: 'minecraft:overworld',
        isJumpCrit: false,
      };

      const res = runtime.handlePlayerMeleeAttack(attack, START_TIME + 7000);
      assert.equal(res.inArena, true);
      assert.equal(res.hitEffects.igniteEnemies, false); // SUPPRESSED!
      assert.equal(mockEnv.fires.length, 0); // No fire applied!
    });

    it('strictly suppresses jump-crit Slowness inside arena even with streak >= 7', () => {
      const attack: PlayerMeleeAttackEvent = {
        attackerId: 'super_fighter_a',
        targetId: 'super_fighter_b',
        attackerLocation: { x: 190, y: 70, z: 200 },
        targetLocation: { x: 192, y: 70, z: 200 },
        dimension: 'minecraft:overworld',
        isJumpCrit: true,
      };

      const res = runtime.handlePlayerMeleeAttack(attack, START_TIME + 7000);
      assert.equal(res.inArena, true);
      assert.equal(res.hitEffects.inflictSlowness, false); // SUPPRESSED!
      assert.equal(mockEnv.appliedEffects.filter(e => e.effect === 'slowness').length, 0);
    });

    it('strictly suppresses Phoenix Defiance in arena; fatal damage triggers zero-loss KO instead', () => {
      runtime.setPlayerHealth('super_fighter_a', 4);

      const fatalEvent: CombatPreHurtEvent = {
        hurtEntityId: 'super_fighter_a',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'super_fighter_b' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const res = runtime.handleEntityHurtBefore(fatalEvent, START_TIME + 8000);

      // Handled by zero-loss KO, NOT Phoenix!
      assert.equal(res.action, 'ARENA_ZERO_LOSS_KO');
      assert.equal(res.phoenixResult, undefined);

      // Phoenix is still available and unconsumed for wilderness!
      const streakA = runtime.getStreakState('super_fighter_a');
      assert.equal(streakA.phoenixAvailable, true);
      assert.equal(streakA.phoenixConsumedThisStreak, false);
      assert.equal(streakA.currentStreak, 9); // Wilderness streak untouched!
    });
  });

  // ==========================================================================
  // 11. Cross-Zone Projectile & Durability Zero-Loss Edge Cases
  // ==========================================================================
  describe('Cross-Zone Interference & Zero Durability Wear', () => {
    it('cancels projectile damage launched from wilderness into arena', () => {
      const matchId = 'cross_zone_match';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'f1', team: 'team_a', initialRating: 1000 },
          { playerId: 'f2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME);
      runtime.startCombatMatch(matchId, START_TIME);

      const sniperEvent: CombatPreHurtEvent = {
        hurtEntityId: 'f1',
        damage: 8,
        damageSource: {
          cause: 'projectile',
          damagingEntityId: 'wild_sniper',
          isProjectile: true,
        },
        hurtLocation: { x: 190, y: 70, z: 200 }, // inside arena
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const res = runtime.handleEntityHurtBefore(sniperEvent, START_TIME + 5000);
      assert.equal(sniperEvent.cancel, true);
      assert.equal(res.action, 'ARENA_OUTSIDER_CANCELLED');
    });

    it('cancels damage when attacker is inside PLAZA_SAFE attacking outside', () => {
      const plazaAttack: PlayerMeleeAttackEvent = {
        attackerId: 'griefer',
        targetId: 'victim',
        attackerLocation: { x: 100, y: 70, z: 200 }, // inside plaza
        targetLocation: { x: 500, y: 70, z: 500 },   // in wilderness
        dimension: 'minecraft:overworld',
        isJumpCrit: false,
      };

      const res = runtime.handlePlayerMeleeAttack(plazaAttack, START_TIME);
      assert.equal(res.allowed, false);
    });

    it('disconnect during STAGING cancels match with 100% full refunds', () => {
      const matchId = 'staging_cancel_match';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 25,
        participants: [
          { playerId: 'stg_1', team: 'team_a', initialRating: 1000 },
          { playerId: 'stg_2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 1000);

      const dcRes = runtime.handlePlayerDisconnect('stg_1', START_TIME + 2000);
      assert.equal(dcRes.match?.state, 'CANCELLED');
      assert.equal(dcRes.match?.settlement?.totalRefunds, 50); // 100% full refund
      assert.equal(dcRes.match?.settlement?.houseFee, 0);
    });

    it('guarantees zero armor durability loss by restoring durability snapshots', () => {
      const matchId = 'durability_guard_match';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'armored_1', team: 'team_a', initialRating: 1000 },
          { playerId: 'armored_2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);

      // Pre-match durability snapshot
      mockEnv.setArmorDurability('armored_1', {
        playerId: 'armored_1',
        timestamp: START_TIME,
        pieces: [
          { slot: 0, typeId: 'minecraft:netherite_helmet', damage: 0 },
          { slot: 1, typeId: 'minecraft:netherite_chestplate', damage: 0 },
          { slot: 2, typeId: 'minecraft:netherite_leggings', damage: 0 },
          { slot: 3, typeId: 'minecraft:netherite_boots', damage: 0 },
        ],
      });

      runtime.startStagingMatch(matchId, START_TIME);
      runtime.startCombatMatch(matchId, START_TIME);

      // Simulate armor degradation from vanilla
      mockEnv.setArmorDurability('armored_1', {
        playerId: 'armored_1',
        timestamp: START_TIME + 2000,
        pieces: [
          { slot: 0, typeId: 'minecraft:netherite_helmet', damage: 25 }, // Damaged!
          { slot: 1, typeId: 'minecraft:netherite_chestplate', damage: 40 },
          { slot: 2, typeId: 'minecraft:netherite_leggings', damage: 15 },
          { slot: 3, typeId: 'minecraft:netherite_boots', damage: 10 },
        ],
      });

      // Non-lethal hit triggers durability restoration
      runtime.handleEntityHurtBefore({
        hurtEntityId: 'armored_1',
        damage: 4,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'armored_2' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      }, START_TIME + 3000);

      // Process deferred mutations in writable phase
      runtime.processDeferredMutations();

      // SPEC GUARANTEE: Restored back to 0 damage! Zero durability loss!
      const restored = mockEnv.getArmorDurability('armored_1');
      assert.equal(restored?.pieces[0].damage, 0);
      assert.equal(restored?.pieces[1].damage, 0);
      assert.equal(restored?.pieces[2].damage, 0);
      assert.equal(restored?.pieces[3].damage, 0);
    });

    it('applies passive Speed II and Night Vision in wilderness for streak 5+, without Strength before 7', () => {
      const streak5 = { ...createInitialStreakState('speedy'), currentStreak: 5 };
      runtime.setStreakState('speedy', streak5);

      runtime.applyWildernessPassiveBuffs('speedy');

      assert.ok(mockEnv.appliedEffects.some(e => e.playerId === 'speedy' && e.effect === 'speed' && e.amplifier === 1));
      assert.ok(mockEnv.appliedEffects.some(e => e.playerId === 'speedy' && e.effect === 'night_vision' && e.amplifier === 0));
      assert.ok(!mockEnv.appliedEffects.some(e => e.playerId === 'speedy' && e.effect === 'strength'));
      assert.ok(!mockEnv.appliedEffects.some(e => e.playerId === 'speedy' && e.effect === 'absorption'));
    });

    it('adds passive Strength I in wilderness at streak 7+', () => {
      const streak7 = { ...createInitialStreakState('strong'), currentStreak: 7 };
      runtime.setStreakState('strong', streak7);

      runtime.applyWildernessPassiveBuffs('strong');

      assert.ok(mockEnv.appliedEffects.some(e => e.playerId === 'strong' && e.effect === 'speed' && e.amplifier === 1));
      assert.ok(mockEnv.appliedEffects.some(e => e.playerId === 'strong' && e.effect === 'strength' && e.amplifier === 0));
    });
  });

  // ==========================================================================
  // 12. Codex Audit Regressions (Findings 2, 3, 4, 5, 8, 9)
  // ==========================================================================
  describe('Codex Audit Regression Suites (Findings 2, 3, 4, 5, 8, 9)', () => {
    it('Finding 3: pre-hurt handler executes ZERO synchronous world mutations; mutations deferred to writable phase', () => {
      let isRestrictedCallback = false;
      const restrictedEnv: CombatEnvironmentPort = {
        getPlayerHealth: () => ({ currentValue: 20, effectiveMax: 20 }),
        setPlayerHealth: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: setPlayerHealth');
        },
        restoreHealthAndSaturation: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: restoreHealthAndSaturation');
        },
        teleportPlayer: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: teleportPlayer');
        },
        applyEffect: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: applyEffect');
        },
        removeEffect: () => {},
        setOnFire: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: setOnFire');
        },
        applyKnockback: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: applyKnockback');
        },
        broadcastMessage: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: broadcastMessage');
        },
        sendMessage: () => {},
        playSound: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: playSound');
        },
        isArenaCustodyQualified: () => true,
        getArmorDurability: (id) => ({
          playerId: id,
          timestamp: START_TIME,
          pieces: [{ slot: 0, typeId: 'minecraft:iron_helmet', damage: 0 }],
        }),
        setArmorDurability: () => {
          if (isRestrictedCallback) throw new Error('RESTRICTED_CONTEXT_MUTATION_PROHIBITED: setArmorDurability');
        },
      };

      const auditRuntime = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, restrictedEnv);
      const match = createMatch({
        matchId: 'audit_deferred_mutations',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'fighter_1', team: 'team_a', initialRating: 1000 },
          { playerId: 'fighter_2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      auditRuntime.registerMatch(match);
      auditRuntime.startStagingMatch('audit_deferred_mutations', START_TIME + 1000);
      auditRuntime.startCombatMatch('audit_deferred_mutations', START_TIME + 2000);

      // Now enter restricted BeforeEvent callback context
      isRestrictedCallback = true;

      // Lethal hit in arena must NOT throw RESTRICTED_CONTEXT_MUTATION_PROHIBITED
      const koResult = auditRuntime.handleEntityHurtBefore({
        hurtEntityId: 'fighter_1',
        damage: 20,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'fighter_2' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      }, START_TIME + 3000);

      assert.equal(koResult.action, 'ARENA_ZERO_LOSS_KO');
      assert.equal(koResult.cancelled, true);
      assert.ok((koResult.deferredMutations?.length ?? 0) > 0);

      // Switch context to writable tick phase and process
      isRestrictedCallback = false;
      const executed = auditRuntime.processDeferredMutations();
      assert.ok(executed > 0);
    });

    it('Finding 4: Authoritative live health overrides cached values and intercepts lethal damage', () => {
      const liveHealth = new Map<string, number>();
      const liveEnv: CombatEnvironmentPort = {
        getPlayerHealth: (id) => ({ currentValue: liveHealth.get(id) ?? 20, effectiveMax: 20 }),
        restoreHealthAndSaturation: () => {},
        teleportPlayer: () => {},
        applyEffect: () => {},
        removeEffect: () => {},
        setOnFire: () => {},
        applyKnockback: () => {},
        broadcastMessage: () => {},
        sendMessage: () => {},
        playSound: () => {},
        isArenaCustodyQualified: () => true,
        getArmorDurability: (id) => ({ playerId: id, timestamp: START_TIME, pieces: [] }),
        setArmorDurability: () => {},
      };

      const auditRuntime = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, liveEnv);
      const match = createMatch({
        matchId: 'audit_live_health',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'p_low_hp', team: 'team_a', initialRating: 1000 },
          { playerId: 'p_attacker', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      auditRuntime.registerMatch(match);
      auditRuntime.startStagingMatch('audit_live_health', START_TIME + 1000);
      auditRuntime.startCombatMatch('audit_live_health', START_TIME + 2000);

      // Simulate live player health is 5 HP due to external mitigation/damage/status
      liveHealth.set('p_low_hp', 5);

      // Incoming damage is 6 (which is >= 5 live HP, so it IS lethal!)
      const hitResult = auditRuntime.handleEntityHurtBefore({
        hurtEntityId: 'p_low_hp',
        damage: 6,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'p_attacker' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      }, START_TIME + 3000);

      // Must intercept as ZERO-LOSS KO, not ARENA_NON_LETHAL!
      assert.equal(hitResult.action, 'ARENA_ZERO_LOSS_KO');
      assert.equal(hitResult.cancelled, true);
      assert.equal(hitResult.match?.state, 'GG');
    });

    it('Finding 5: Sequential opposing final hits in same tick resolution boundary resolve to DRAW in both orders', () => {
      // Order 1: fighter_a hit first, then fighter_b
      {
        const env1 = new MockCombatEnvironment();
        const r1 = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, env1);
        const m1 = createMatch({
          matchId: 'order_1',
          mode: '1v1',
          stakeTier: 5,
          participants: [
            { playerId: 'fa', team: 'team_a', initialRating: 1000 },
            { playerId: 'fb', team: 'team_b', initialRating: 1000 },
          ],
          createdAt: START_TIME,
        });
        r1.registerMatch(m1);
        r1.startStagingMatch('order_1', START_TIME + 1000);
        r1.startCombatMatch('order_1', START_TIME + 2000);

        const first = r1.handleEntityHurtBefore({
          hurtEntityId: 'fa',
          damage: 20,
          damageSource: { cause: 'entity_attack', damagingEntityId: 'fb' },
          hurtLocation: { x: 190, y: 70, z: 200 },
          hurtDimension: 'minecraft:overworld',
          resolutionTick: 100,
          cancel: false,
        }, START_TIME + 3000);

        const second = r1.handleEntityHurtBefore({
          hurtEntityId: 'fb',
          damage: 20,
          damageSource: { cause: 'entity_attack', damagingEntityId: 'fa' },
          hurtLocation: { x: 190, y: 70, z: 200 },
          hurtDimension: 'minecraft:overworld',
          resolutionTick: 100,
          cancel: false,
        }, START_TIME + 3000);

        assert.equal(first.action, 'ARENA_ZERO_LOSS_KO');
        assert.equal(second.action, 'ARENA_SIMULTANEOUS_KO');
        assert.equal(r1.getMatch('order_1')?.outcome, 'DRAW');
      }

      // Order 2: fighter_b hit first, then fighter_a
      {
        const env2 = new MockCombatEnvironment();
        const r2 = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, env2);
        const m2 = createMatch({
          matchId: 'order_2',
          mode: '1v1',
          stakeTier: 5,
          participants: [
            { playerId: 'fa', team: 'team_a', initialRating: 1000 },
            { playerId: 'fb', team: 'team_b', initialRating: 1000 },
          ],
          createdAt: START_TIME,
        });
        r2.registerMatch(m2);
        r2.startStagingMatch('order_2', START_TIME + 1000);
        r2.startCombatMatch('order_2', START_TIME + 2000);

        const first = r2.handleEntityHurtBefore({
          hurtEntityId: 'fb',
          damage: 20,
          damageSource: { cause: 'entity_attack', damagingEntityId: 'fa' },
          hurtLocation: { x: 190, y: 70, z: 200 },
          hurtDimension: 'minecraft:overworld',
          resolutionTick: 100,
          cancel: false,
        }, START_TIME + 3000);

        const second = r2.handleEntityHurtBefore({
          hurtEntityId: 'fa',
          damage: 20,
          damageSource: { cause: 'entity_attack', damagingEntityId: 'fb' },
          hurtLocation: { x: 190, y: 70, z: 200 },
          hurtDimension: 'minecraft:overworld',
          resolutionTick: 100,
          cancel: false,
        }, START_TIME + 3000);

        assert.equal(first.action, 'ARENA_ZERO_LOSS_KO');
        assert.equal(second.action, 'ARENA_SIMULTANEOUS_KO');
        assert.equal(r2.getMatch('order_2')?.outcome, 'DRAW');
      }
    });

    it('Finding 8: Fails closed and never synthesizes fake diamond armor preimage when port unavailable', () => {
      const r = createCombatRuntime();
      const snapResult = r.snapshotArmorDurability('unarmored_player');
      assert.equal(snapResult, false);

      const admission = r.validateArenaEquipment('unarmored_player');
      assert.equal(admission.qualified, false);
      assert.equal(admission.reason, 'ARMOR_CUSTODY_PORT_UNAVAILABLE');
    });

    it('Finding 9: Durable reconnect recovery across restarts and wilderness tagged disconnect evidence', () => {
      const env = new MockCombatEnvironment();
      const r1 = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, env);
      const match = createMatch({
        matchId: 'dc_recovery_audit',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'gladiator_dc', team: 'team_a', initialRating: 1000 },
          { playerId: 'gladiator_survivor', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      r1.registerMatch(match);
      r1.startStagingMatch('dc_recovery_audit', START_TIME + 1000);
      r1.startCombatMatch('dc_recovery_audit', START_TIME + 2000);

      const dcRes = r1.handlePlayerDisconnect('gladiator_dc', START_TIME + 3000);
      assert.equal(dcRes.inArena, true);

      // Verify fresh instance without import has zero recovery state (no module globals!)
      const freshUnimported = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, env);
      const freshRec = freshUnimported.handlePlayerReconnect('gladiator_dc');
      assert.equal(freshRec.restoredAtPlaza, false);

      // Export state from r1 and import into restarted runtime instance
      const exportedSnapshot = r1.exportRecoveryState();
      assert.equal(exportedSnapshot.version, 2);
      assert.ok(exportedSnapshot.plazaRestorations.some(r => r.playerId === 'gladiator_dc'));

      const restartedRuntime = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, env);
      restartedRuntime.importRecoveryState(exportedSnapshot);

      const recRes = restartedRuntime.handlePlayerReconnect('gladiator_dc');
      assert.equal(recRes.restoredAtPlaza, false);
      assert.equal(recRes.restorationPending, true);
      assert.equal(recRes.healthRestored, false);

      // Wilderness tagged disconnect emits durable kill evidence with stable settlementId
      const wildRuntime = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, env);
      wildRuntime.applyCombatTag('prey', 'hunter', START_TIME);
      const wildDc = wildRuntime.handlePlayerDisconnect('prey', START_TIME + 1000);
      assert.equal(wildDc.wasCombatTagged, true);
      assert.ok(wildDc.evidence);
      assert.ok(wildDc.evidence?.settlementId.startsWith('clog_prey_'));
      assert.equal(wildDc.evidence?.attackerAccountId, 'hunter');
      assert.equal(wildDc.evidence?.pendingGrave, true);
      assert.equal(wildDc.evidence?.pendingSettlement, true);

      // Export wilderness state and import into new process
      const wildSnapshot = wildRuntime.exportRecoveryState();
      const restartedWild = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, env);
      restartedWild.importRecoveryState(wildSnapshot);

      // On reconnection before acknowledgment, evidence is NOT discarded and combatLogExecuted is false
      const wildRec = restartedWild.handlePlayerReconnect('prey');
      assert.equal(wildRec.combatLogExecuted, false);
      assert.equal(wildRec.evidence?.attackerAccountId, 'hunter');
      assert.equal(wildRec.evidence?.pendingGrave, true);
      assert.equal(wildRec.evidence?.pendingSettlement, true);
      assert.equal(restartedWild.exportRecoveryState().combatLogEvidences.length, 1);
    });
  });

  // ==========================================================================
  // 13. Restricted Port Setter & Synchronous Health Writes Isolation (F2)
  // ==========================================================================
  describe('Restricted Port Setter & No Synchronous Native Health Writes (F2)', () => {
    it('executes zero synchronous native health writes during lethal pre-hurt callback', () => {
      const writes: Array<{ id: string; hp: number }> = [];
      const testEnv = new MockCombatEnvironment();
      testEnv.setPlayerHealth = (id, hp) => {
        writes.push({ id, hp });
      };

      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, testEnv);
      const match = createMatch({
        matchId: 'f2_lethal_test',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'victim', team: 'team_a', initialRating: 1000 },
          { playerId: 'attacker', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);
      cr.startStagingMatch('f2_lethal_test', START_TIME + 1000);
      cr.startCombatMatch('f2_lethal_test', START_TIME + 2000);

      writes.length = 0; // Clear any staging/start writes
      cr.setPlayerHealth('victim', 5);

      const hitEvent: CombatPreHurtEvent = {
        hurtEntityId: 'victim',
        damage: 10,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'attacker' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const result = cr.handleEntityHurtBefore(hitEvent, START_TIME + 3000);
      assert.equal(result.cancelled, true);
      assert.equal(result.action, 'ARENA_ZERO_LOSS_KO');

      // CRITICAL GUARANTEE: Zero synchronous native writes occurred during BeforeEvent!
      assert.equal(writes.length, 0);

      // Now process in writable phase
      const flushed = cr.processDeferredMutations();
      assert.ok(flushed > 0);
      // Native write executed in writable phase
      assert.ok(writes.some(w => w.id === 'victim' && w.hp === 20));
    });

    it('executes zero synchronous native health writes during non-lethal pre-hurt hit', () => {
      const writes: Array<{ id: string; hp: number }> = [];
      const testEnv = new MockCombatEnvironment();
      testEnv.setPlayerHealth = (id, hp) => {
        writes.push({ id, hp });
      };

      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, testEnv);
      const match = createMatch({
        matchId: 'f2_nonlethal_test',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'f_a', team: 'team_a', initialRating: 1000 },
          { playerId: 'f_b', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);
      cr.startStagingMatch('f2_nonlethal_test', START_TIME + 1000);
      cr.startCombatMatch('f2_nonlethal_test', START_TIME + 2000);

      writes.length = 0;
      cr.setPlayerHealth('f_a', 20);

      const hitEvent: CombatPreHurtEvent = {
        hurtEntityId: 'f_a',
        damage: 4,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'f_b' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        cancel: false,
      };

      const result = cr.handleEntityHurtBefore(hitEvent, START_TIME + 3000);
      assert.equal(result.cancelled, false);
      assert.equal(result.action, 'ARENA_NON_LETHAL');

      // CRITICAL GUARANTEE: No pre-subtraction or synchronous native health write!
      assert.equal(writes.length, 0);
      // Tracked internal cache updated
      assert.equal(cr.getPlayerHealth('f_a').currentValue, 16);
    });
  });

  // ==========================================================================
  // 14. Arena Equipment Custody Failure Suites (F5)
  // ==========================================================================
  describe('Arena Equipment Custody Gate & Admission Failures (F5)', () => {
    it('fails closed when environment port is missing entirely', () => {
      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, undefined);
      const match = createMatch({
        matchId: 'no_env_match',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'p1', team: 'team_a', initialRating: 1000 },
          { playerId: 'p2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);

      const validation = cr.validateArenaEquipment('p1');
      assert.equal(validation.qualified, false);
      assert.equal(validation.reason, 'ARMOR_CUSTODY_PORT_UNAVAILABLE');

      assert.throws(
        () => cr.startStagingMatch('no_env_match', START_TIME + 1000),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'CUSTODY_ADMISSION_FAILED'
      );
      assert.equal(cr.getMatch('no_env_match')?.state, 'QUEUED');
    });

    it('fails closed when isArenaCustodyQualified is not declared or returns false', () => {
      const unqualifiedEnv = new MockCombatEnvironment();
      unqualifiedEnv.arenaCustodyQualified = false;

      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, unqualifiedEnv);
      const match = createMatch({
        matchId: 'unqualified_env_match',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'p1', team: 'team_a', initialRating: 1000 },
          { playerId: 'p2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);

      const validation = cr.validateArenaEquipment('p1');
      assert.equal(validation.qualified, false);
      assert.equal(validation.reason, 'ARENA_CUSTODY_NOT_QUALIFIED');

      assert.throws(
        () => cr.startStagingMatch('unqualified_env_match', START_TIME + 1000),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'CUSTODY_ADMISSION_FAILED'
      );
      assert.equal(cr.getMatch('unqualified_env_match')?.state, 'QUEUED');
    });

    it('fails closed when setArmorDurability writeback capability is absent', () => {
      const readOnlyEnv = new MockCombatEnvironment();
      (readOnlyEnv as any).setArmorDurability = undefined;

      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, readOnlyEnv);
      const match = createMatch({
        matchId: 'readonly_env_match',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'p1', team: 'team_a', initialRating: 1000 },
          { playerId: 'p2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);

      const validation = cr.validateArenaEquipment('p1');
      assert.equal(validation.qualified, false);
      assert.equal(validation.reason, 'ARMOR_CUSTODY_PORT_UNAVAILABLE');

      assert.throws(
        () => cr.startStagingMatch('readonly_env_match', START_TIME + 1000),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'CUSTODY_ADMISSION_FAILED'
      );
    });

    it('fails closed when armor snapshot capture fails', () => {
      const failingSnapshotEnv = new MockCombatEnvironment();
      failingSnapshotEnv.autoEquip = false; // Returns undefined on getArmorDurability

      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, failingSnapshotEnv);
      const match = createMatch({
        matchId: 'fail_snap_match',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'p1', team: 'team_a', initialRating: 1000 },
          { playerId: 'p2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);

      const validation = cr.validateArenaEquipment('p1');
      assert.equal(validation.qualified, false);
      assert.equal(validation.reason, 'ARMOR_SNAPSHOT_FAILED');

      assert.throws(
        () => cr.startStagingMatch('fail_snap_match', START_TIME + 1000),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'CUSTODY_ADMISSION_FAILED'
      );
    });
  });

  // ==========================================================================
  // 15. Tick-Bound Resolution, 2v2 Trade Wins & Protected GG Phase (F4)
  // ==========================================================================
  describe('Tick-Bound Resolution, 2v2 Trade Wins & Protected GG Phase (F4)', () => {
    it('preserves valid 2v2 survivor win when an opponent was knocked out in same tick (no false DRAW)', () => {
      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, mockEnv);
      const match = createMatch({
        matchId: '2v2_survivor_win',
        mode: '2v2',
        stakeTier: 10,
        participants: [
          { playerId: 'a1', team: 'team_a', initialRating: 1000 },
          { playerId: 'a2', team: 'team_a', initialRating: 1000 },
          { playerId: 'b1', team: 'team_b', initialRating: 1000 },
          { playerId: 'b2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);
      cr.startStagingMatch('2v2_survivor_win', START_TIME + 1000);
      cr.startCombatMatch('2v2_survivor_win', START_TIME + 2000);

      const hit = (hurt: string, attacker: string, damage: number, tick: number): CombatPreHurtEvent => ({
        hurtEntityId: hurt,
        damage,
        damageSource: { cause: 'entity_attack', damagingEntityId: attacker },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        resolutionTick: tick,
        cancel: false,
      });

      // Hit 1: A1 knocks out B1 at tick 100
      cr.handleEntityHurtBefore(hit('b1', 'a1', 20, 100), START_TIME + 3000);
      // Hit 2: B2 knocks out A1 at tick 100
      cr.handleEntityHurtBefore(hit('a1', 'b2', 20, 100), START_TIME + 3000);
      // Hit 3: B2 knocks out A2 at tick 100
      cr.handleEntityHurtBefore(hit('a2', 'b2', 20, 100), START_TIME + 3000);

      const updated = cr.getMatch('2v2_survivor_win');
      assert.ok(updated);
      const aliveFighters = updated.participants
        .filter(p => !p.isEliminated && !p.isDisconnected)
        .map(p => p.playerId);

      // SPEC GUARANTEE: B2 survived! Team B MUST WIN!
      assert.deepEqual(aliveFighters, ['b2']);
      assert.equal(updated.state, 'GG');
      assert.equal(updated.outcome, 'team_b'); // NOT DRAW!
    });

    it('strictly cancels non-lethal hit during protected GG celebration phase', () => {
      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, mockEnv);
      const match = createMatch({
        matchId: 'gg_nonlethal_cancel',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'p_a', team: 'team_a', initialRating: 1000 },
          { playerId: 'p_b', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);
      cr.startStagingMatch('gg_nonlethal_cancel', START_TIME + 1000);
      cr.startCombatMatch('gg_nonlethal_cancel', START_TIME + 2000);

      // p_b knocks out p_a at tick 100 -> match transitions to GG
      cr.handleEntityHurtBefore({
        hurtEntityId: 'p_a',
        damage: 20,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'p_b' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        resolutionTick: 100,
        cancel: false,
      }, START_TIME + 3000);

      assert.equal(cr.getMatch('gg_nonlethal_cancel')?.state, 'GG');
      assert.equal(cr.getMatch('gg_nonlethal_cancel')?.outcome, 'team_b');

      // Now eliminated p_a attempts non-lethal hit of 1 damage on p_b in the same tick
      const postMatchHit: CombatPreHurtEvent = {
        hurtEntityId: 'p_b',
        damage: 1,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'p_a' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        resolutionTick: 100,
        cancel: false,
      };

      const result = cr.handleEntityHurtBefore(postMatchHit, START_TIME + 3000);
      // SPEC GUARANTEE: Non-lethal damage during GG is strictly cancelled!
      assert.equal(postMatchHit.cancel, true);
      assert.equal(result.cancelled, true);
      assert.equal(result.action, 'ARENA_GG_PHASE_CANCELLED');
      assert.equal(cr.getMatch('gg_nonlethal_cancel')?.outcome, 'team_b');
    });

    it('resolves DRAW only when both teams have zero surviving fighters in same tick', () => {
      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, mockEnv);
      const match = createMatch({
        matchId: '2v2_true_draw',
        mode: '2v2',
        stakeTier: 10,
        participants: [
          { playerId: 'ta1', team: 'team_a', initialRating: 1000 },
          { playerId: 'ta2', team: 'team_a', initialRating: 1000 },
          { playerId: 'tb1', team: 'team_b', initialRating: 1000 },
          { playerId: 'tb2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);
      cr.startStagingMatch('2v2_true_draw', START_TIME + 1000);
      cr.startCombatMatch('2v2_true_draw', START_TIME + 2000);

      const hit = (hurt: string, attacker: string, tick: number): CombatPreHurtEvent => ({
        hurtEntityId: hurt,
        damage: 20,
        damageSource: { cause: 'entity_attack', damagingEntityId: attacker },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        resolutionTick: tick,
        cancel: false,
      });

      // Earlier knockouts: ta1 and tb1 eliminated at tick 50
      cr.handleEntityHurtBefore(hit('ta1', 'tb1', 50), START_TIME + 2500);
      cr.handleEntityHurtBefore(hit('tb1', 'ta2', 50), START_TIME + 2500);
      assert.equal(cr.getMatch('2v2_true_draw')?.state, 'ACTIVE');

      // Final simultaneous mutual elimination at tick 100: ta2 and tb2 knock each other out!
      cr.handleEntityHurtBefore(hit('tb2', 'ta2', 100), START_TIME + 3000);
      cr.handleEntityHurtBefore(hit('ta2', 'tb2', 100), START_TIME + 3000);

      const resolved = cr.getMatch('2v2_true_draw');
      assert.equal(resolved?.state, 'GG');
      // BOTH teams have 0 survivors -> TRUE DRAW!
      assert.equal(resolved?.outcome, 'DRAW');
    });

    it('different resolutionTick does not resolve as simultaneous even within 50ms wall clock', () => {
      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, mockEnv);
      const match = createMatch({
        matchId: 'tick_isolation_match',
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'f1', team: 'team_a', initialRating: 1000 },
          { playerId: 'f2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      cr.registerMatch(match);
      cr.startStagingMatch('tick_isolation_match', START_TIME + 1000);
      cr.startCombatMatch('tick_isolation_match', START_TIME + 2000);

      // f1 knocked out at resolutionTick 10
      cr.handleEntityHurtBefore({
        hurtEntityId: 'f1',
        damage: 20,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'f2' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        resolutionTick: 10,
        cancel: false,
      }, START_TIME + 3000);

      // f2 hit arrives at resolutionTick 11 (next server tick, even if only 10ms later in wall clock)
      const lateHit: CombatPreHurtEvent = {
        hurtEntityId: 'f2',
        damage: 20,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'f1' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        resolutionTick: 11, // Different tick!
        cancel: false,
      };

      const result = cr.handleEntityHurtBefore(lateHit, START_TIME + 3010);
      assert.equal(result.cancelled, true);
      assert.equal(result.action, 'ARENA_ELIMINATED_CANCELLED');
      assert.equal(cr.getMatch('tick_isolation_match')?.outcome, 'team_b'); // f2 retains decisive win!
    });
  });

  // ==========================================================================
  // 16. Durable Recovery & Partial Acknowledgment Suites (F3)
  // ==========================================================================
  describe('Durable Recovery & Partial Consequence Acknowledgment (F3)', () => {
    it('reconnect lookup does not discard pending evidence and returns combatLogExecuted false', () => {
      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, mockEnv);
      cr.applyCombatTag('wanted_player', 'hunter_x', START_TIME);
      const dcResult = cr.handlePlayerDisconnect('wanted_player', START_TIME + 1000);

      assert.ok(dcResult.evidence);
      const settlementId = dcResult.evidence.settlementId;
      assert.ok(settlementId.length > 0);
      assert.equal(dcResult.evidence.pendingGrave, true);
      assert.equal(dcResult.evidence.pendingSettlement, true);

      // First reconnect attempt
      const rec1 = cr.handlePlayerReconnect('wanted_player');
      assert.equal(rec1.combatLogExecuted, false); // NOT executed yet!
      assert.ok(rec1.evidence);
      assert.equal(rec1.evidence.pendingGrave, true);

      // Export state to verify snapshot retains unacknowledged evidence
      const snapshot = cr.exportRecoveryState();
      assert.equal(snapshot.combatLogEvidences.length, 1);
      assert.equal(snapshot.combatLogEvidences[0].settlementId, settlementId);
    });

    it('partial acknowledgment retains evidence record until both grave and settlement are complete', () => {
      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, mockEnv);
      cr.applyCombatTag('criminal', 'officer', START_TIME);
      const dcResult = cr.handlePlayerDisconnect('criminal', START_TIME + 1000);
      const settlementId = dcResult.evidence!.settlementId;

      // 1. Mismatched settlementId is rejected
      const badAck = cr.acknowledgeCombatLogConsequence('criminal', 'wrong_settlement_id', { grave: true });
      assert.equal(badAck.acknowledged, false);

      // 2. Partial acknowledgment: grave completed, settlement still pending
      const partialAck = cr.acknowledgeCombatLogConsequence('criminal', settlementId, { grave: true });
      assert.equal(partialAck.acknowledged, true);
      assert.equal(partialAck.remainingPendingGrave, false);
      assert.equal(partialAck.remainingPendingSettlement, true);

      // Reconnect lookup still reports not fully executed
      const rec = cr.handlePlayerReconnect('criminal');
      assert.equal(rec.combatLogExecuted, false);
      assert.equal(rec.evidence?.pendingGrave, false);
      assert.equal(rec.evidence?.pendingSettlement, true);

      // 3. Final acknowledgment: financial settlement completed
      const finalAck = cr.acknowledgeCombatLogConsequence('criminal', settlementId, { settlement: true });
      assert.equal(finalAck.acknowledged, true);
      assert.equal(finalAck.remainingPendingGrave, false);
      assert.equal(finalAck.remainingPendingSettlement, false);

      // Evidence is now cleanly purged after complete acknowledgment
      assert.equal(cr.exportRecoveryState().combatLogEvidences.length, 0);
      const cleanRec = cr.handlePlayerReconnect('criminal');
      assert.equal(cleanRec.combatLogExecuted, false);
      assert.equal(cleanRec.evidence, undefined);
    });

    it('fails closed on malformed recovery import data', () => {
      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, mockEnv);

      assert.throws(
        () => cr.importRecoveryState(null),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'MALFORMED_RECOVERY_STATE'
      );

      assert.throws(
        () => cr.importRecoveryState({ version: 99 }),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'MALFORMED_RECOVERY_STATE'
      );

      assert.throws(
        () => cr.importRecoveryState({ version: 1, plazaRestorations: ['valid'], combatLogEvidences: [{ invalid: true }] }),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'MALFORMED_RECOVERY_STATE'
      );
    });
  });

  // ==========================================================================
  // 17. Review Follow-up Hardening & Negative Cases (Gaps 1-6)
  // ==========================================================================
  describe('Review Follow-up Hardening & Negative Cases (Gaps 1-6)', () => {
    // Gap 1: qualification changes between staging and active
    it('qualificationchangesbetweenstaging/active: rejects active start if qualification revoked after staging', () => {
      const matchId = 'staging_to_active_qual_revoked';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'gladiator_x', team: 'team_a', initialRating: 1000 },
          { playerId: 'gladiator_y', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);

      // Successfully stage
      const staged = runtime.startStagingMatch(matchId, START_TIME + 1000);
      assert.equal(staged.state, 'STAGING');

      // Now qualification is revoked before starting combat!
      mockEnv.arenaCustodyQualified = false;

      // Attempt to start combat -> must fail closed
      assert.throws(
        () => runtime.startCombatMatch(matchId, START_TIME + 2000),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'CUSTODY_ADMISSION_FAILED'
      );

      // Verify match state is completely preserved as STAGING (no partial transition!)
      const current = runtime.getMatch(matchId);
      assert.equal(current?.state, 'STAGING');

      // Restore qualification and confirm clean transition
      mockEnv.arenaCustodyQualified = true;
      const combat = runtime.startCombatMatch(matchId, START_TIME + 3000);
      assert.equal(combat.state, 'ACTIVE');
    });

    // Gap 2: atomic import & deep mutation
    it('invalidsecondrecordatomicimport: rejects import and preserves prior state on malformed second record', () => {
      // Setup initial valid state with 1 combat log evidence
      runtime.applyCombatTag('initial_victim', 'initial_attacker', START_TIME);
      const dc1 = runtime.handlePlayerDisconnect('initial_victim', START_TIME + 1000);
      assert.ok(dc1.evidence);
      const initialSnapshot = runtime.exportRecoveryState();
      assert.equal(initialSnapshot.combatLogEvidences.length, 1);
      assert.equal(initialSnapshot.combatLogEvidences[0].victimAccountId, 'initial_victim');

      // Create a valid record
      runtime.applyCombatTag('valid_victim', 'attacker_2', START_TIME);
      const dcValid = runtime.handlePlayerDisconnect('valid_victim', START_TIME + 2000);
      const validRecord = dcValid.evidence!;
      const beforeInvalidImport = runtime.exportRecoveryState();

      // Prepare payload with Record 1 (valid) and Record 2 (invalid - has disallowed monetary field bountyAwarded)
      const malformedPayload = {
        version: 1,
        plazaRestorations: [],
        combatLogEvidences: [
          validRecord,
          {
            ...validRecord,
            victimAccountId: 'corrupt_victim',
            settlementId: 'clog_corrupt_123',
            bountyAwarded: 100, // Disallowed monetary field in marker store!
          },
        ],
      };

      assert.throws(
        () => runtime.importRecoveryState(malformedPayload),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'MALFORMED_RECOVERY_STATE'
      );

      // Prior state must be preserved completely! Record 1 was NOT incrementally imported!
      const afterFailedImport = runtime.exportRecoveryState();
      assert.deepEqual(afterFailedImport, beforeInvalidImport);
    });

    it('deepmutation: export returns deep frozen state and import isolates external object mutations', () => {
      runtime.applyCombatTag('deep_victim', 'deep_attacker', START_TIME);
      runtime.handlePlayerDisconnect('deep_victim', START_TIME + 1000);

      const exported = runtime.exportRecoveryState();
      assert.equal(exported.combatLogEvidences.length, 1);

      // 1. Exported state is frozen; mutating in strict mode throws
      assert.throws(() => {
        (exported.combatLogEvidences as any)[0].victimAccountId = 'hacked';
      }, TypeError);

      assert.throws(() => {
        (exported.combatLogEvidences[0].streakReset.newState as any).currentStreak = 999;
      }, TypeError);

      // 2. Import deep-clones external input so external mutation does not leak into runtime
      const streak = createInitialStreakState('ext_victim');
      const reset = processStreakReset(streak, 'TAGGED_DISCONNECT_EXECUTION');
      const mutablePayload = {
        version: 1,
        plazaRestorations: ['ext_p1'],
        combatLogEvidences: [
          {
            settlementId: 'clog_ext_1',
            victimAccountId: 'ext_victim',
            timestamp: START_TIME,
            streakReset: reset,
            pendingGrave: true,
            pendingSettlement: true,
          },
        ],
      };

      const mutableCopy = JSON.parse(JSON.stringify(mutablePayload));
      runtime.importRecoveryState(mutableCopy);

      // Mutate external payload after import
      mutableCopy.plazaRestorations.push('ext_p2');
      (mutableCopy.combatLogEvidences[0] as any).victimAccountId = 'tampered_victim';
      (mutableCopy.combatLogEvidences[0].streakReset.newState as any).currentStreak = 50;

      // Runtime state must remain completely isolated and unaffected!
      const runtimeExport = runtime.exportRecoveryState();
      assert.deepEqual(runtimeExport.plazaRestorations.map(r => r.playerId), ['ext_p1']);
      assert.equal(runtimeExport.combatLogEvidences[0].victimAccountId, 'ext_victim');
      assert.equal(runtimeExport.combatLogEvidences[0].streakReset.newState.currentStreak, 0);
    });

    it('duplicateIDs: rejects duplicate victimAccountId, settlementId, or plazaRestorations in import', () => {
      const streak = createInitialStreakState('dup_victim');
      const reset = processStreakReset(streak, 'TAGGED_DISCONNECT_EXECUTION');
      const makeRecord = (victim: string, settlement: string): CombatLoggingKillEvidence => ({
        settlementId: settlement,
        victimAccountId: victim,
        timestamp: START_TIME,
        streakReset: processStreakReset(createInitialStreakState(victim), 'TAGGED_DISCONNECT_EXECUTION'),
        pendingGrave: true,
        pendingSettlement: true,
      });

      // 1. Duplicate victimAccountId
      assert.throws(
        () =>
          runtime.importRecoveryState({
            version: 1,
            plazaRestorations: [],
            combatLogEvidences: [makeRecord('same_victim', 'settle_1'), makeRecord('same_victim', 'settle_2')],
          }),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'MALFORMED_RECOVERY_STATE' && err.message.includes('Duplicate victimAccountId')
      );

      // 2. Duplicate settlementId
      assert.throws(
        () =>
          runtime.importRecoveryState({
            version: 1,
            plazaRestorations: [],
            combatLogEvidences: [makeRecord('victim_a', 'same_settlement'), makeRecord('victim_b', 'same_settlement')],
          }),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'MALFORMED_RECOVERY_STATE' && err.message.includes('Duplicate settlementId')
      );

      // 3. Duplicate plazaRestorations
      assert.throws(
        () =>
          runtime.importRecoveryState({
            version: 1,
            plazaRestorations: ['dup_player', 'dup_player'],
            combatLogEvidences: [],
          }),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'MALFORMED_RECOVERY_STATE' && err.message.includes('Duplicate plazaRestorations')
      );
    });

    it('repeateddisconnect: preserves original settlementId and unacked consequence on repeated tagged disconnect', () => {
      runtime.applyCombatTag('tag_victim', 'tag_hunter', START_TIME);
      const dc1 = runtime.handlePlayerDisconnect('tag_victim', START_TIME + 1000);

      assert.ok(dc1.evidence);
      const originalSettlementId = dc1.evidence.settlementId;
      assert.equal(originalSettlementId, `clog_tag_victim_${START_TIME + 1000}`);
      assert.equal(dc1.evidence.timestamp, START_TIME + 1000);

      // Re-tag the player and trigger a second disconnect at START_TIME + 5000 before consequences are acknowledged
      runtime.applyCombatTag('tag_victim', 'tag_hunter_2', START_TIME + 4000);
      const dc2 = runtime.handlePlayerDisconnect('tag_victim', START_TIME + 5000);

      assert.ok(dc2.evidence);
      // Original settlementId and consequence flags MUST be preserved!
      assert.equal(dc2.evidence.settlementId, originalSettlementId);
      assert.equal(dc2.evidence.timestamp, START_TIME + 1000);
      assert.equal(dc2.evidence.pendingGrave, true);
      assert.equal(dc2.evidence.pendingSettlement, true);

      // Verify recovery state in runtime retained the original consequence
      const snapshot = runtime.exportRecoveryState();
      assert.equal(snapshot.combatLogEvidences.length, 1);
      assert.equal(snapshot.combatLogEvidences[0].settlementId, originalSettlementId);
    });

    // Gap 3: stable plaza acknowledgment and wrong ID rejection
    it('stableplazaack/wrongID: keeps plaza restoration pending until correct stable restorationID acknowledgment', () => {
      const matchId = 'plaza_ack_test';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'gladiator_dc_1', team: 'team_a', initialRating: 1000 },
          { playerId: 'gladiator_dc_2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 500);
      runtime.startCombatMatch(matchId, START_TIME + 1000);

      // gladiator_dc_1 disconnects in arena
      runtime.handlePlayerDisconnect('gladiator_dc_1', START_TIME + 2000);

      // Verify pending plaza restoration record exists
      const pendingRec = runtime.getPendingPlazaRestoration('gladiator_dc_1');
      assert.ok(pendingRec);
      assert.equal(pendingRec.pending, true);
      assert.ok(pendingRec.restorationId.startsWith('plz_gladiator_dc_1_'));

      // Player reconnects
      const rec = runtime.handlePlayerReconnect('gladiator_dc_1');
      assert.equal(rec.restoredAtPlaza, false);
      assert.equal(rec.restorationPending, true);
      assert.equal(rec.restorationScheduled, false);
      assert.equal(rec.restorationId, pendingRec.restorationId);

      // CRITICAL: Marker must NOT be removed on reconnect before acknowledgment!
      assert.ok(runtime.exportRecoveryState().plazaRestorations.some(r => r.playerId === 'gladiator_dc_1'));

      // Acknowledgment with wrong ID fails and retains marker
      const badAck = runtime.acknowledgePlazaRestoration('gladiator_dc_1', 'wrong_restoration_id');
      assert.equal(badAck, false);
      assert.ok(runtime.exportRecoveryState().plazaRestorations.some(r => r.playerId === 'gladiator_dc_1'));

      // Acknowledgment with wrong sessionIdentity fails
      const badSessionAck = runtime.acknowledgePlazaRestoration('gladiator_dc_1', pendingRec.restorationId, 'stale_session_xyz');
      assert.equal(badSessionAck, false);
      assert.ok(runtime.exportRecoveryState().plazaRestorations.some(r => r.playerId === 'gladiator_dc_1'));

      // Acknowledgment with correct ID succeeds
      const goodAck = runtime.acknowledgePlazaRestoration('gladiator_dc_1', pendingRec.restorationId);
      assert.equal(goodAck, true);

      // Marker is now verified and cleared from recovery snapshot!
      assert.equal(runtime.exportRecoveryState().plazaRestorations.some(r => r.playerId === 'gladiator_dc_1'), false);

      // Subsequent reconnect returns restoredAtPlaza false
      const rec2 = runtime.handlePlayerReconnect('gladiator_dc_1');
      assert.equal(rec2.restoredAtPlaza, false);
      assert.equal(rec2.restorationPending, false);
    });

    // Gap 4: deferred queue retention on failure
    it('deferredportfailurequeue: retains failed and remaining mutations on port error without dropping queue', () => {
      let failTeleport = true;
      const failingEnv = new MockCombatEnvironment();
      failingEnv.teleportPlayer = (_id, _loc, _dim) => {
        if (failTeleport) {
          throw new Error('NATIVE_TELEPORT_FAILED_BUSY');
        }
        failingEnv.teleports.push({playerId:_id,location:_loc,dimension:_dim});
      };

      const cr = createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG, failingEnv);

      // Enqueue 3 mutations: broadcast, teleport, message
      cr.enqueueDeferredMutation({
        type: 'BROADCAST_MESSAGE',
        message: 'Message 1: Success',
        timestamp: START_TIME,
      });
      cr.enqueueDeferredMutation({
        type: 'TELEPORT',
        targetId: 'target_p',
        location: { x: 100, y: 70, z: 200 },
        timestamp: START_TIME,
      });
      cr.enqueueDeferredMutation({
        type: 'SEND_MESSAGE',
        targetId: 'target_p',
        message: 'Message 3: Trailing',
        timestamp: START_TIME,
      });

      assert.equal(cr.getDeferredQueueLength(), 3);

      // First execution fails on teleport
      assert.throws(
        () => cr.processDeferredMutations(),
        (err: any) => err.message === 'NATIVE_TELEPORT_FAILED_BUSY'
      );

      // First mutation succeeded, failing mutation and remaining mutation are RETAINED!
      assert.equal(cr.getDeferredQueueLength(), 2);
      assert.equal(failingEnv.broadcasts.length, 1);
      assert.equal(failingEnv.broadcasts[0], 'Message 1: Success');

      // Second attempt also fails closed while port is down
      assert.throws(
        () => cr.processDeferredMutations(),
        (err: any) => err.message === 'NATIVE_TELEPORT_FAILED_BUSY'
      );
      assert.equal(cr.getDeferredQueueLength(), 2);

      // Fix environment and retry
      failTeleport = false;
      const processed = cr.processDeferredMutations();
      assert.equal(processed, 2);
      assert.equal(cr.getDeferredQueueLength(), 0);
      assert.equal(failingEnv.teleports.length, 1);
      assert.equal(failingEnv.messages.length, 1);
    });

    // Gap 5: two concurrent matches mutual KOs in same tick & invalid resolutionTick
    it('twoconcurrentmatch mutualKOs same tick: two concurrent matches resolve mutual KOs in same tick without interference', () => {
      // Register Match 1
      const m1 = createMatch({
        matchId: 'match_1',
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'm1_a', team: 'team_a', initialRating: 1000 },
          { playerId: 'm1_b', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      // Register Match 2
      const m2 = createMatch({
        matchId: 'match_2',
        mode: '1v1',
        stakeTier: 10,
        participants: [
          { playerId: 'm2_a', team: 'team_a', initialRating: 1000 },
          { playerId: 'm2_b', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });

      runtime.registerMatch(m1);
      runtime.registerMatch(m2);

      runtime.startStagingMatch('match_1', START_TIME + 1000);
      runtime.startCombatMatch('match_1', START_TIME + 2000);

      runtime.startStagingMatch('match_2', START_TIME + 1000);
      runtime.startCombatMatch('match_2', START_TIME + 2000);

      const hit = (hurt: string, attacker: string, tick: number): CombatPreHurtEvent => ({
        hurtEntityId: hurt,
        damage: 20,
        damageSource: { cause: 'entity_attack', damagingEntityId: attacker },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        resolutionTick: tick,
        cancel: false,
      });

      const SAME_TICK = 500;

      // Match 1: m1_a knocks out m1_b at tick 500
      runtime.handleEntityHurtBefore(hit('m1_b', 'm1_a', SAME_TICK), START_TIME + 3000);

      // Match 2: m2_a knocks out m2_b at tick 500 (interleaved!)
      runtime.handleEntityHurtBefore(hit('m2_b', 'm2_a', SAME_TICK), START_TIME + 3000);

      // Match 1: m1_b retaliates in same tick 500 against m1_a -> Match 1 resolves to DRAW!
      const m1Final = runtime.handleEntityHurtBefore(hit('m1_a', 'm1_b', SAME_TICK), START_TIME + 3000);
      assert.equal(m1Final.action, 'ARENA_SIMULTANEOUS_KO');
      assert.equal(runtime.getMatch('match_1')?.outcome, 'DRAW');

      // Match 2: m2_b retaliates in same tick 500 against m2_a -> Match 2 resolves to DRAW!
      const m2Final = runtime.handleEntityHurtBefore(hit('m2_a', 'm2_b', SAME_TICK), START_TIME + 3000);
      assert.equal(m2Final.action, 'ARENA_SIMULTANEOUS_KO');
      assert.equal(runtime.getMatch('match_2')?.outcome, 'DRAW');

      // Both matches independently resolved to DRAW without tick history collision or dropping!
      assert.equal(runtime.getMatch('match_1')?.state, 'GG');
      assert.equal(runtime.getMatch('match_2')?.state, 'GG');
    });

    it('invalidtick: resolutionTick explicit invalid fails closed and requires safe non-negative integer', () => {
      const matchId = 'invalid_tick_match';
      const match = createMatch({
        matchId,
        mode: '1v1',
        stakeTier: 5,
        participants: [
          { playerId: 'gladiator_tick_1', team: 'team_a', initialRating: 1000 },
          { playerId: 'gladiator_tick_2', team: 'team_b', initialRating: 1000 },
        ],
        createdAt: START_TIME,
      });
      runtime.registerMatch(match);
      runtime.startStagingMatch(matchId, START_TIME + 1000);
      runtime.startCombatMatch(matchId, START_TIME + 2000);

      const makeEvent = (tickValue: any): CombatPreHurtEvent => ({
        hurtEntityId: 'gladiator_tick_1',
        damage: 5,
        damageSource: { cause: 'entity_attack', damagingEntityId: 'gladiator_tick_2' },
        hurtLocation: { x: 190, y: 70, z: 200 },
        hurtDimension: 'minecraft:overworld',
        resolutionTick: tickValue,
        cancel: false,
      });

      // 1. Negative integer
      assert.throws(
        () => runtime.handleEntityHurtBefore(makeEvent(-1), START_TIME),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'INVALID_RESOLUTION_TICK'
      );

      // 2. Fractional float
      assert.throws(
        () => runtime.handleEntityHurtBefore(makeEvent(12.34), START_TIME),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'INVALID_RESOLUTION_TICK'
      );

      // 3. NaN
      assert.throws(
        () => runtime.handleEntityHurtBefore(makeEvent(NaN), START_TIME),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'INVALID_RESOLUTION_TICK'
      );

      // 4. Infinity
      assert.throws(
        () => runtime.handleEntityHurtBefore(makeEvent(Infinity), START_TIME),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'INVALID_RESOLUTION_TICK'
      );

      // 5. String
      assert.throws(
        () => runtime.handleEntityHurtBefore(makeEvent('50' as any), START_TIME),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'INVALID_RESOLUTION_TICK'
      );
    });

    // Native financial qualification gate
    it('Nativefinancialqualification remainsfalse untilactualproof: confirms non-monetary marker boundary and no money bypass', () => {
      // Verify that recovery state export contains ZERO monetary fields or currency amounts
      runtime.applyCombatTag('fin_prey', 'fin_hunter', START_TIME);
      runtime.handlePlayerDisconnect('fin_prey', START_TIME + 1000);

      const snap = runtime.exportRecoveryState();
      for (const ev of snap.combatLogEvidences) {
        assert.equal('bountyAwarded' in ev, false);
        assert.equal('coins' in ev, false);
        assert.equal('balance' in ev, false);
        assert.equal('payout' in ev, false);
      }

      // Any attempt to import monetary keys into recovery marker store must fail closed
      const streak = createInitialStreakState('fin_prey');
      const reset = processStreakReset(streak, 'TAGGED_DISCONNECT_EXECUTION');
      const monetaryInjection = {
        version: 1,
        plazaRestorations: [],
        combatLogEvidences: [
          {
            settlementId: 'clog_fin_1',
            victimAccountId: 'fin_prey',
            timestamp: START_TIME,
            streakReset: reset,
            pendingGrave: true,
            pendingSettlement: true,
            bountyAwarded: 1000, // Prohibited monetary bypass!
          },
        ],
      };

      assert.throws(
        () => runtime.importRecoveryState(monetaryInjection),
        (err: any) => err instanceof CombatRuntimeError && err.code === 'MALFORMED_RECOVERY_STATE'
      );
    });
  });
  it('queued effects are bound to the original session even when the periodic tick runs after reconnect', () => {
    let token='original';
    const env=new MockCombatEnvironment();
    (env as any).getSessionIdentity=()=>token;
    const r=createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG,env);
    r.enqueueDeferredMutation({type:'RESTORE_HEALTH_SATURATION',targetId:'player',hp:20,timestamp:START_TIME});
    token='replacement';
    const result=r.tick(START_TIME+1,false);
    assert.equal(result.processedMutationsCount,0);
    assert.throws(()=>r.processDeferredMutations(),(err:any)=>err.code==='STALE_SESSION');
    assert.equal(r.getDeferredQueueLength(),1);
    assert.equal(env.healthRestorations.length,0);
  });

  it('settlement retains the verified equipment preimage until its queued restoration executes', () => {
    const match=createMatch({matchId:'final-armor',mode:'1v1',stakeTier:5,createdAt:START_TIME,participants:[
      {playerId:'armor_a',team:'team_a',initialRating:1000},{playerId:'armor_b',team:'team_b',initialRating:1000}]});
    runtime.registerMatch(match);runtime.startStagingMatch(match.matchId,START_TIME+1);runtime.startCombatMatch(match.matchId,START_TIME+2);
    runtime.processDeferredMutations();
    runtime.handleSimultaneousKnockout(match.matchId,['armor_a','armor_b'],START_TIME+3);
    runtime.processDeferredMutations();
    runtime.settleGGMatch(match.matchId,START_TIME+3+GG_DURATION_MS);
    let writes=0;const write=mockEnv.setArmorDurability.bind(mockEnv);
    mockEnv.setArmorDurability=(id,snapshot)=>{writes++;write(id,snapshot);};
    runtime.processDeferredMutations();
    assert.equal(writes,2);
  });

  it('rejects malformed or cross-player equipment preimages before staging changes', () => {
    const valid=mockEnv.getArmorDurability('shape_a')!;
    for(const invalid of [
      {...valid,playerId:'somebody_else'}, {...valid,timestamp:NaN},
      {...valid,pieces:[{slot:0,typeId:'minecraft:iron_helmet',damage:NaN}]},
      {...valid,pieces:[valid.pieces[0],valid.pieces[0]]},
    ]) {
      const env=new MockCombatEnvironment();env.getArmorDurability=()=>invalid;
      const r=createCombatRuntime(DEFAULT_COMBAT_ZONE_CONFIG,env);
      r.registerMatch(createMatch({matchId:'invalid-gear',mode:'1v1',stakeTier:5,createdAt:START_TIME,participants:[
        {playerId:'shape_a',team:'team_a',initialRating:1000},{playerId:'shape_b',team:'team_b',initialRating:1000}]}));
      assert.throws(()=>r.startStagingMatch('invalid-gear',START_TIME+1),/CUSTODY_ADMISSION_FAILED/);
      assert.equal(r.getMatch('invalid-gear')!.state,'QUEUED');
    }
  });

});
