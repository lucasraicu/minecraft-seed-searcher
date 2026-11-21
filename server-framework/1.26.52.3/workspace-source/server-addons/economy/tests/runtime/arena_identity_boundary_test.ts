/**
 * Arena Identity Boundary & Production Fail-Closed Runtime Tests
 *
 * Verifies:
 * 1. Explicit account/entity/session mapping across register, damage, KO, disconnect, GG, and recovery.
 * 2. Zero displayname authority: attacker/victim identity resolved strictly by account ID, not client strings.
 * 3. Equipment validation and admission fail-closed when native custody is unproved or port missing.
 * 4. Staging match atomic pre-validation with staged failure recovery.
 * 5. Simultaneous knockout handling with distinct entity/account IDs resolving to DRAW.
 * 6. Sane safe-zone behavior with commissioned bank bounds preserved even when arena is uncommissioned.
 * 7. Stale session token fencing during deferred mutation processing.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  CombatRuntime,
  DEFAULT_COMBAT_ZONE_CONFIG,
  type CombatZoneConfig,
  type Coordinate3D,
  type CombatPreHurtEvent,
  type CombatEnvironmentPort,
  type ArmorDurabilitySnapshot,
  CombatRuntimeError,
} from "../../src/runtime/combat_runtime.js";

import {
  createMatch,
  type ColosseumMatch,
} from "../../src/core/colosseum_engine.js";

const TEST_TIMESTAMP = Date.parse("2026-10-26T20:00:00Z");

class MockBoundaryEnvironment implements CombatEnvironmentPort {
  public teleports: Array<{ playerId: string; location: Coordinate3D; dimension?: string }> = [];
  public healthRestorations: Array<{ playerId: string; health?: number; saturation?: number }> = [];
  public appliedEffects: Array<{ playerId: string; effect: string; durationTicks: number; amplifier: number }> = [];
  public removedEffects: Array<{ playerId: string; effect: string }> = [];
  public broadcasts: string[] = [];
  public messages: Array<{ playerId: string; message: string }> = [];
  public playerHealthMap = new Map<string, { currentValue: number; effectiveMax: number }>();
  public armorDurabilities = new Map<string, ArmorDurabilitySnapshot>();
  public arenaCustodyQualified = false; // Default: unproved native custody in production
  public sessionTokens = new Map<string, string>();
  public allowArmorRead = true;

  public getSessionIdentity(playerId: string): string | undefined {
    return this.sessionTokens.get(playerId);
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

  public broadcastMessage(message: string): void {
    this.broadcasts.push(message);
  }

  public sendMessage(playerId: string, message: string): void {
    this.messages.push({ playerId, message });
  }

  public getPlayerHealth(playerId: string): { currentValue: number; effectiveMax: number } | undefined {
    return this.playerHealthMap.get(playerId);
  }

  public setPlayerHealth(playerId: string, hp: number): void {
    const existing = this.getPlayerHealth(playerId);
    this.playerHealthMap.set(playerId, { currentValue: hp, effectiveMax: existing?.effectiveMax ?? 20 });
  }

  public getArmorDurability(playerId: string): ArmorDurabilitySnapshot | undefined {
    if (!this.allowArmorRead) {
      throw new Error("Bedrock equippable component hardware read failure");
    }
    return (
      this.armorDurabilities.get(playerId) ?? {
        playerId,
        timestamp: TEST_TIMESTAMP,
        pieces: [
          { slot: 0, typeId: "minecraft:diamond_helmet", damage: 10 },
          { slot: 1, typeId: "minecraft:diamond_chestplate", damage: 20 },
        ],
      }
    );
  }

  public setArmorDurability(playerId: string, snapshot: ArmorDurabilitySnapshot): void {
    this.armorDurabilities.set(playerId, snapshot);
  }
}

function makeMatch(matchId: string, p1: string, p2: string): ColosseumMatch {
  return createMatch({
    matchId,
    mode: "1v1",
    stakeTier: 10,
    participants: [
      { playerId: p1, team: "team_a", initialRating: 1000 },
      { playerId: p2, team: "team_b", initialRating: 1000 },
    ],
    createdAt: TEST_TIMESTAMP,
  });
}

describe("Arena Identity Boundary & Fail-Closed Runtime Verification", () => {
  let env: MockBoundaryEnvironment;
  let runtime: CombatRuntime;

  const ENTITY_ALPHA = "bedrock_entity_alpha_101";
  const ENTITY_BETA = "bedrock_entity_beta_202";
  const ACCOUNT_ALPHA = "account_uuid_alpha_master";
  const ACCOUNT_BETA = "account_uuid_beta_master";

  const TEST_ZONE_CONFIG: CombatZoneConfig = Object.freeze({
    dimension: "minecraft:overworld",
    plazaSafeBounds: { min: { x: 100, y: 60, z: 400 }, max: { x: 200, y: 100, z: 500 } },
    arenaBounds: { min: { x: 210, y: 60, z: 400 }, max: { x: 300, y: 100, z: 500 } },
    safePlazaSpawn: { x: 150, y: 70, z: 450 },
    arenaSpectatorSpawn: { x: 250, y: 80, z: 450 },
    combatTagDurationMs: 10_000,
    ggDurationMs: 6_000,
    maxMatchDurationMs: 300_000,
    bankBounds: { min: { x: 120, y: 60, z: 420 }, max: { x: 160, y: 90, z: 460 } },
    resolveAccountId: (entityId: string) => {
      if (entityId === ENTITY_ALPHA) return ACCOUNT_ALPHA;
      if (entityId === ENTITY_BETA) return ACCOUNT_BETA;
      return entityId;
    },
    resolveEntityId: (accountId: string) => {
      if (accountId === ACCOUNT_ALPHA) return ENTITY_ALPHA;
      if (accountId === ACCOUNT_BETA) return ENTITY_BETA;
      return accountId;
    },
  });

  beforeEach(() => {
    env = new MockBoundaryEnvironment();
    env.sessionTokens.set(ENTITY_ALPHA, "token_alpha_v1");
    env.sessionTokens.set(ENTITY_BETA, "token_beta_v1");
    runtime = new CombatRuntime(TEST_ZONE_CONFIG, env);
    runtime.bindPlayerIdentity(ENTITY_ALPHA, ACCOUNT_ALPHA);
    runtime.bindPlayerIdentity(ENTITY_BETA, ACCOUNT_BETA);
  });

  it("resolves bidirectional identity mapping correctly", () => {
    assert.equal(runtime.resolveAccountId(ENTITY_ALPHA), ACCOUNT_ALPHA);
    assert.equal(runtime.resolveAccountId(ENTITY_BETA), ACCOUNT_BETA);
    assert.equal(runtime.resolveEntityId(ACCOUNT_ALPHA), ENTITY_ALPHA);
    assert.equal(runtime.resolveEntityId(ACCOUNT_BETA), ENTITY_BETA);

    // Unmapped fallback
    assert.equal(runtime.resolveAccountId("unknown_ent"), "unknown_ent");
    assert.equal(runtime.resolveEntityId("unknown_acc"), "unknown_acc");
  });

  it("Finding 2: validateArenaEquipment fails closed when native custody is unproved in production", () => {
    env.arenaCustodyQualified = false;

    // Both entity ID and account ID queries fail closed
    const resEntity = runtime.validateArenaEquipment(ENTITY_ALPHA);
    assert.equal(resEntity.qualified, false);
    assert.equal(resEntity.reason, "ARENA_CUSTODY_NOT_QUALIFIED");

    const resAccount = runtime.validateArenaEquipment(ACCOUNT_ALPHA);
    assert.equal(resAccount.qualified, false);
    assert.equal(resAccount.reason, "ARENA_CUSTODY_NOT_QUALIFIED");

    // Lacking port entirely also fails closed
    const bareRuntime = new CombatRuntime(TEST_ZONE_CONFIG, undefined);
    const bareRes = bareRuntime.validateArenaEquipment(ENTITY_ALPHA);
    assert.equal(bareRes.qualified, false);
    assert.equal(bareRes.reason, "ARMOR_CUSTODY_PORT_UNAVAILABLE");
  });

  it("handles match registration and lookups with distinct entity and account IDs", () => {
    const match = makeMatch("match_1001", ACCOUNT_ALPHA, ACCOUNT_BETA);
    runtime.registerMatch(match);

    // Active match accessible via account ID
    assert.equal(runtime.getPlayerActiveMatch(ACCOUNT_ALPHA)?.matchId, "match_1001");
    assert.equal(runtime.getPlayerActiveMatch(ACCOUNT_BETA)?.matchId, "match_1001");

    // Active match accessible via Bedrock entity ID
    assert.equal(runtime.getPlayerActiveMatch(ENTITY_ALPHA)?.matchId, "match_1001");
    assert.equal(runtime.getPlayerActiveMatch(ENTITY_BETA)?.matchId, "match_1001");
  });

  it("Finding 2: staging pre-validation aborts atomically on gear read failure without partial mutation", () => {
    env.arenaCustodyQualified = true;
    const match = makeMatch("match_staging_fail", ACCOUNT_ALPHA, ACCOUNT_BETA);
    runtime.registerMatch(match);

    // Simulate gear hardware failure during staging
    env.allowArmorRead = false;

    assert.throws(
      () => runtime.startStagingMatch("match_staging_fail", TEST_TIMESTAMP),
      /Bedrock equippable component hardware read failure/
    );

    // Match remains in QUEUED state, NOT half-staged
    const currentMatch = runtime.getMatch("match_staging_fail")!;
    assert.equal(currentMatch.state, "QUEUED");

    // Clean cancellation via cancelStagingMatch
    const cancelled = runtime.cancelStagingMatch("match_staging_fail", "Hardware failure rollback", TEST_TIMESTAMP);
    assert.equal(cancelled.state, "CANCELLED");
    assert.equal(cancelled.cancelReason, "Hardware failure rollback");
  });

  it("zero displayname authority: hurt events resolve combatants by Bedrock entity ID mapped to account ID", () => {
    env.arenaCustodyQualified = true;
    let match = makeMatch("match_combat_01", ACCOUNT_ALPHA, ACCOUNT_BETA);
    runtime.registerMatch(match);
    match = runtime.startStagingMatch("match_combat_01", TEST_TIMESTAMP);
    match = runtime.startCombatMatch("match_combat_01", TEST_TIMESTAMP + 1000);

    const arenaLocation = { x: 250, y: 70, z: 450 };

    // Hurt event references Bedrock entity IDs
    const preHurt: CombatPreHurtEvent = {
      hurtEntityId: ENTITY_ALPHA,
      damage: 5,
      damageSource: {
        cause: "entity_attack",
        damagingEntityId: ENTITY_BETA,
      },
      hurtLocation: arenaLocation,
      hurtDimension: "minecraft:overworld",
      cancel: false,
      resolutionTick: 200,
    };

    const hurtRes = runtime.handleEntityHurtBefore(preHurt, TEST_TIMESTAMP + 2000);
    assert.equal(preHurt.cancel, false);
    assert.equal(hurtRes.action, "ARENA_NON_LETHAL");
    assert.equal(hurtRes.cancelled, false);
    assert.equal(hurtRes.match?.matchId, "match_combat_01");

    // Non-lethal damage reduced health
    assert.equal(runtime.getPlayerHealth(ENTITY_ALPHA).currentValue, 15);
  });

  it("arena defeat cancels death, creates no grave consequence and returns both fighters to the entryway with normal gear wear",()=>{
    const entry={x:150,y:70,z:450};
    runtime=new CombatRuntime({...TEST_ZONE_CONFIG,safePlazaSpawn:entry,arenaSpectatorSpawn:entry,allowEquipmentWear:true},env);
    runtime.bindPlayerIdentity(ENTITY_ALPHA,ACCOUNT_ALPHA);runtime.bindPlayerIdentity(ENTITY_BETA,ACCOUNT_BETA);
    env.arenaCustodyQualified=true;
    for(const id of [ENTITY_ALPHA,ENTITY_BETA,ACCOUNT_ALPHA,ACCOUNT_BETA])env.playerHealthMap.set(id,{currentValue:20,effectiveMax:20});
    const wilderness={...runtime.getStreakState(ACCOUNT_ALPHA),currentStreak:7,killStreakBest:9,phoenixConsumedThisStreak:true};
    runtime.setStreakState(ACCOUNT_ALPHA,wilderness);
    runtime.registerMatch(makeMatch('entry-no-grave',ACCOUNT_ALPHA,ACCOUNT_BETA));
    runtime.startStagingMatch('entry-no-grave',TEST_TIMESTAMP);
    runtime.startCombatMatch('entry-no-grave',TEST_TIMESTAMP+1000);
    // Simulate legitimate wear accumulated during the fight. Completion must not rewind it.
    const worn={playerId:ENTITY_ALPHA,timestamp:TEST_TIMESTAMP+1500,pieces:[{slot:0,typeId:'minecraft:diamond_helmet',damage:27}]};
    env.armorDurabilities.set(ENTITY_ALPHA,worn);
    const hit:CombatPreHurtEvent={hurtEntityId:ENTITY_ALPHA,damage:25,damageSource:{cause:'entity_attack',damagingEntityId:ENTITY_BETA},
      hurtLocation:{x:250,y:70,z:450},hurtDimension:'minecraft:overworld',cancel:false,resolutionTick:250};
    assert.equal(runtime.handleEntityHurtBefore(hit,TEST_TIMESTAMP+2000).action,'ARENA_ZERO_LOSS_KO');
    assert.equal(hit.cancel,true); // No vanilla death is requested; the Grave death handler must not run.
    runtime.processDeferredMutations();
    runtime.settleGGMatch('entry-no-grave',TEST_TIMESTAMP+9000);
    runtime.processDeferredMutations();
    for(const entity of [ENTITY_ALPHA,ENTITY_BETA]){
      assert.ok(env.teleports.some(t=>t.playerId===entity&&JSON.stringify(t.location)===JSON.stringify(entry)));
      assert.equal(env.playerHealthMap.get(entity)?.currentValue,20);
    }
    assert.deepEqual(env.armorDurabilities.get(ENTITY_ALPHA),worn);
    assert.deepEqual(runtime.getStreakState(ACCOUNT_ALPHA),wilderness);
    assert.deepEqual(runtime.exportRecoveryState(),{version:2,plazaRestorations:[],combatLogEvidences:[]});
  });

  it("handles simultaneous knockout resolving to DRAW with distinct entity and account IDs", () => {
    env.arenaCustodyQualified = true;
    let match = makeMatch("match_draw_simul", ACCOUNT_ALPHA, ACCOUNT_BETA);
    runtime.registerMatch(match);
    match = runtime.startStagingMatch("match_draw_simul", TEST_TIMESTAMP);
    match = runtime.startCombatMatch("match_draw_simul", TEST_TIMESTAMP + 1000);

    // Both fighters simultaneously eliminate each other in tick 500
    const resolvedMatch = runtime.handleSimultaneousKnockout(
      "match_draw_simul",
      [ACCOUNT_ALPHA, ACCOUNT_BETA],
      TEST_TIMESTAMP + 5000
    );

    assert.equal(resolvedMatch.state, "GG");
    assert.equal(resolvedMatch.outcome, "DRAW");

    // Flush deferred GG effects (broadcast and restorations)
    runtime.processDeferredMutations();

    // Celebration broadcast contains draw refund announcement
    assert.ok(
      env.broadcasts.some((b) => b.includes("Match ended in a DRAW! Full refunds returned to all gladiators."))
    );
  });

  it("wilderness combat log disconnect records authoritative account ID, ignoring untrusted display names", () => {
    // Tag victim in wilderness
    runtime.applyCombatTag(ACCOUNT_ALPHA, ACCOUNT_BETA, TEST_TIMESTAMP);

    // Victim disconnects with Bedrock entity ID
    const disconnectResult = runtime.handlePlayerDisconnect(ENTITY_ALPHA, TEST_TIMESTAMP + 1000);

    assert.equal(disconnectResult.wasCombatTagged, true);
    assert.ok(disconnectResult.evidence);
    // Crucial: evidence stores authoritative account ID
    assert.equal(disconnectResult.evidence.victimAccountId, ACCOUNT_ALPHA);
    assert.equal(disconnectResult.evidence.attackerAccountId, ACCOUNT_BETA);
  });

  it("stale session token fencing strictly rejects deferred mutations from prior incarnations", () => {
    runtime.enqueueDeferredMutation({
      type: "RESTORE_HEALTH_SATURATION",
      targetId: ENTITY_ALPHA,
      hp: 20,
      saturation: 20,
      timestamp: TEST_TIMESTAMP,
    });

    assert.equal(runtime.getDeferredQueueLength(), 1);

    // Process with current session token -> succeeds
    const processed = runtime.processDeferredMutations();
    assert.equal(processed, 1);
    assert.equal(runtime.getDeferredQueueLength(), 0);

    // Enqueue another mutation
    runtime.enqueueDeferredMutation({
      type: "RESTORE_HEALTH_SATURATION",
      targetId: ENTITY_ALPHA,
      hp: 20,
      saturation: 20,
      timestamp: TEST_TIMESTAMP + 100,
    });

    // Simulate player reconnection with a NEW session token
    env.sessionTokens.set(ENTITY_ALPHA, "token_alpha_v2_new_incarnation");

    // Deferred mutation from old incarnation MUST be rejected!
    assert.throws(
      () => runtime.processDeferredMutations(),
      (err: any) => err instanceof CombatRuntimeError && err.code === "STALE_SESSION"
    );
  });

  it("preserves commissioned bank zone as PLAZA_SAFE even when arena is uncommissioned", () => {
    // Uncommissioned arena config with valid bank bounds
    const uncommissionedZone: CombatZoneConfig = Object.freeze({
      dimension: "minecraft:overworld",
      plazaSafeBounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
      arenaBounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
      safePlazaSpawn: { x: 0, y: 0, z: 0 },
      arenaSpectatorSpawn: { x: 0, y: 0, z: 0 },
      combatTagDurationMs: 10_000,
      ggDurationMs: 6_000,
      maxMatchDurationMs: 300_000,
      bankBounds: { min: { x: 50, y: 60, z: 50 }, max: { x: 80, y: 90, z: 80 } },
    });

    const uncommissionedRuntime = new CombatRuntime(uncommissionedZone, env);

    // Coordinates inside bank bounds classify as PLAZA_SAFE
    const insideBank = { x: 65, y: 70, z: 65 };
    assert.equal(uncommissionedRuntime.classifyZone(insideBank, "minecraft:overworld"), "PLAZA_SAFE");

    // Coordinates outside bank bounds classify as WILDERNESS
    const outsideBank = { x: 100, y: 70, z: 100 };
    assert.equal(uncommissionedRuntime.classifyZone(outsideBank, "minecraft:overworld"), "WILDERNESS");

    // Attack inside bank bounds is cancelled
    const preHurt: CombatPreHurtEvent = {
      hurtEntityId: ENTITY_ALPHA,
      damage: 10,
      damageSource: { cause: "entity_attack", damagingEntityId: ENTITY_BETA },
      hurtLocation: insideBank,
      hurtDimension: "minecraft:overworld",
      cancel: false,
      resolutionTick: 50,
    };

    const hurtRes = uncommissionedRuntime.handleEntityHurtBefore(preHurt, TEST_TIMESTAMP);
    assert.equal(preHurt.cancel, true);
    assert.equal(hurtRes.cancelled, true);
    assert.equal(hurtRes.action, "PLAZA_SAFE_CANCELLED");
  });
});
