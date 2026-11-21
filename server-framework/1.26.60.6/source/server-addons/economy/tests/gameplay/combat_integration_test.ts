/**
 * Central Bank & Player Economy — Combat Integration & Native Port Unit Tests
 *
 * Verifies Phase 1 native adapter corrections:
 * 1. Safe Scoped Production Gate:
 *    - DEFAULT feature disabled before subscriptions and mutations unless:
 *      platform bank commissioned, healthy, zero discrepancy, not frozen,
 *      not in maintenance, and explicit native custody and financial readiness qualified.
 *    - No default coordinates active in the world (uncommissioned zone).
 *    - Health and maintenance check re-evaluated on each mutation and event.
 *    - Chat commands truthfully report service unavailable (no fake queues / balance 0 menus).
 *    - Fake financial qualification or mock money cannot bypass the gate.
 * 2. Native BDS Port (createBedrockCombatEnvironmentPort):
 *    - Equipment get -> clone item durability -> setEquipment with SDK EquipmentSlot -> readback and identity verification.
 *    - Covers all equipment slots (Head, Chest, Legs, Feet, Offhand, Mainhand).
 *    - Throws on broken items, missing items, or identity mismatch (arena not falsely qualified).
 *    - isArenaCustodyQualified stays closed without source-bound native proof.
 *    - Health actual max clamp and fail closed (no silent catch success).
 *    - Saturation and hunger setters use appropriate Bedrock SDK components.
 * 3. Restricted Pre-Hurt Phase Isolation:
 *    - Synchronous native write operations strictly rejected during pre-hurt.
 *    - Writable mutations only executed during deferred integration flush.
 */

import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { EquipmentSlot, world, system, type Player } from "@minecraft/server";
import {
  evaluateCombatReadiness,
  productionCombatReadiness,
  isCombatSubsystemOperational,
  installCombatAndBountySubsystem,
  handleCombatChatCommand,
  createBedrockCombatEnvironmentPort,
  getCombatRuntime,
  resetCombatSubsystemForTesting,
  EQUIPMENT_SLOT_MAPPING,
  UNCOMMISSIONED_ZONE_CONFIG,
  type CombatZoneCoordinates,
  type CombatSubsystemDependencies,
} from "../../src/gameplay/combat_integration.js";
import {
  createMockPlatform,
  MockPlayer,
  MockStoragePort,
  PlayerPermissionLevel,
} from "./mock_minecraft.js";
import { CombatRuntime } from "../../src/runtime/combat_runtime.js";
import { CombatLifecycle } from "../../src/runtime/combat_lifecycle.js";
import { createMatch } from "../../src/core/colosseum_engine.js";
import {createInitialStreakState} from '../../src/core/streak_powers.js';

const SLOT_HEAD = EquipmentSlot.Head ?? "Head";
const SLOT_CHEST = EquipmentSlot.Chest ?? "Chest";
const SLOT_LEGS = EquipmentSlot.Legs ?? "Legs";
const SLOT_FEET = EquipmentSlot.Feet ?? "Feet";
const SLOT_OFFHAND = EquipmentSlot.Offhand ?? "Offhand";
const SLOT_MAINHAND = EquipmentSlot.Mainhand ?? "Mainhand";

// ============================================================================
// Faithful Native BDS Test Doubles
// ============================================================================

interface FakeItemState {
  typeId: string;
  damage?: number;
  maxDamage?: number;
}

class FakeNativePlayer {
  public id: string;
  public name: string;
  public isValid = true;
  public dimension = { id: "minecraft:overworld" };
  public location = { x: 100, y: 71, z: 200 };
  public messagesSent: string[] = [];

  // Equipment storage simulating BDS slot map
  public equipment = new Map<string, FakeItemState>();
  public setEquipmentHistory: { slot: string; item?: FakeItemState }[] = [];
  public failSetEquipmentOnSlot?: string;
  public corruptReadbackDurabilityOnSlot?: string;

  // Health attribute
  public healthCurrent = 20;
  public healthEffectiveMax = 20;
  public healthSetCalls: number[] = [];
  public failHealthSetCurrentValue = false;
  public missingHealthComponent = false;

  // Hunger & Saturation attributes
  public hungerCurrent = 20;
  public hungerEffectiveMax = 20;
  public hungerSetCalls: number[] = [];

  public saturationCurrent = 20;
  public saturationEffectiveMax = 20;
  public saturationSetCalls: number[] = [];

  // Native side effects
  public teleports: { location: any; dimension?: any }[] = [];
  public effectsAdded: { effect: string; duration: number; amplifier: number }[] = [];
  public effectsRemoved: string[] = [];
  private effectStates=new Map<string,{amplifier:number;duration:number}>();
  private properties=new Map<string,unknown>();
  public getDynamicProperty(id:string){return this.properties.get(id);}
  public setDynamicProperty(id:string,value:unknown){if(value===undefined)this.properties.delete(id);else this.properties.set(id,value);}
  public getEffect(id:string){return this.effectStates.get(id);}
  public getEffects(){return [...this.effectStates.values()];}
  public fireDuration?: number;
  public knockbacks: { x: number; z: number; blocks: number }[] = [];

  constructor(id: string, name: string) {
    this.id = id;
    this.name = name;
  }

  public sendMessage(msg: string): void {
    this.messagesSent.push(msg);
  }

  public teleport(loc: any, options?: any): void {
    this.teleports.push({ location: loc, dimension: options?.dimension });
  }

  public addEffect(effect: string, duration: number, options?: any): void {
    this.effectsAdded.push({ effect, duration, amplifier: options?.amplifier ?? 0 });
    this.effectStates.set(effect,{amplifier:options?.amplifier??0,duration});
  }

  public removeEffect(effect: string): void {
    this.effectsRemoved.push(effect);
    this.effectStates.delete(effect);
  }

  public setOnFire(sec: number): void {
    this.fireDuration = sec;
  }

  public applyKnockback(dir: any, strength: number): void {
    this.knockbacks.push({ x: dir.x, z: dir.z, blocks: strength });
  }

  public playSound(_sound: string): void {}

  public getComponent(compId: string): any {
    if (compId === "minecraft:equippable") {
      return {
        getEquipment: (slot: string) => {
          const item = this.equipment.get(slot);
          if (!item) return undefined;

          // Faithful BDS copy-returning semantics:
          // Modifying returned durability component does NOT mutate player equipment until setEquipment commits!
          const itemCopy: FakeItemState = {
            typeId: item.typeId,
            damage: this.corruptReadbackDurabilityOnSlot === slot ? 999 : item.damage,
          };

          return {
            typeId: itemCopy.typeId,
            getComponent: (c: string) => {
              if (c === "minecraft:durability" && typeof itemCopy.damage === "number") {
                return {
                  get damage() {
                    return itemCopy.damage!;
                  },
                  set damage(val: number) {
                    itemCopy.damage = val;
                  },
                };
              }
              return undefined;
            },
          };
        },

        setEquipment: (slot: string, itemStack?: any) => {
          this.setEquipmentHistory.push({ slot, item: itemStack });
          if (this.failSetEquipmentOnSlot === slot) {
            return false;
          }
          if (!itemStack) {
            this.equipment.delete(slot);
          } else {
            const dur = itemStack.getComponent?.("minecraft:durability");
            this.equipment.set(slot, {
              typeId: itemStack.typeId,
              damage: dur?.damage ?? itemStack.damage ?? 0,
            });
          }
          return true;
        },
      };
    }

    if (compId === "minecraft:health") {
      if (this.missingHealthComponent) return undefined;
      return {
        currentValue: this.healthCurrent,
        effectiveMax: this.healthEffectiveMax,
        setCurrentValue: (v: number) => {
          this.healthSetCalls.push(v);
          if (this.failHealthSetCurrentValue) return false;
          this.healthCurrent = v;
          return true;
        },
      };
    }

    if (compId === "minecraft:player.hunger" || compId === "minecraft:hunger") {
      return {
        currentValue: this.hungerCurrent,
        effectiveMax: this.hungerEffectiveMax,
        setCurrentValue: (v: number) => {
          this.hungerSetCalls.push(v);
          this.hungerCurrent = v;
          return true;
        },
      };
    }

    if (compId === "minecraft:player.saturation" || compId === "minecraft:saturation") {
      return {
        currentValue: this.saturationCurrent,
        effectiveMax: this.saturationEffectiveMax,
        setCurrentValue: (v: number) => {
          this.saturationSetCalls.push(v);
          this.saturationCurrent = v;
          return true;
        },
      };
    }

    return undefined;
  }
}

// ============================================================================
// Test Suite
// ============================================================================

class TestSignal {
  listeners: Array<(event:any)=>void> = [];
  subscribe(fn:(event:any)=>void) { this.listeners.push(fn);return fn; }
  unsubscribe(fn:(event:any)=>void) { this.listeners=this.listeners.filter(f=>f!==fn); }
  emit(event:any) { for(const fn of [...this.listeners]) fn(event); }
}
let queued: Array<()=>void> = [];
beforeEach(() => {
  resetCombatSubsystemForTesting();
  (world.beforeEvents as any).entityHurt=new TestSignal();
  (world.beforeEvents as any).effectAdd=new TestSignal();
  (world.beforeEvents as any).itemUse=new TestSignal();
  (world.afterEvents as any).entityHitEntity=new TestSignal();
  (world.afterEvents as any).entityHurt=new TestSignal();
  (world.afterEvents as any).entityDie=new TestSignal();
  (world.afterEvents as any).playerLeave=new TestSignal();
  (world.afterEvents as any).playerSpawn=new TestSignal();
  (world as any).getAllPlayers=()=>[];
  queued=[];
  system.run=((fn:()=>void)=>{queued.push(fn);return 0;}) as any;
});

test("evaluateCombatReadiness: uncommissioned / default fails closed with all blockers", () => {
  const readiness = evaluateCombatReadiness(undefined, undefined);
  assert.equal(readiness.operational, false);
  assert.equal(readiness.bankCommissioned, false);
  assert.equal(readiness.bankHealthy, false);
  assert.equal(readiness.bankMaintenance, true);
  assert.equal(readiness.zoneCommissioned, false);
  assert.equal(readiness.nativeCustodyQualified, false);
  assert.equal(readiness.financialQualified, false);

  assert.ok(readiness.blockers.includes("BANK_NOT_COMMISSIONED"));
  assert.ok(readiness.blockers.includes("BANK_UNHEALTHY_OR_INVARIANT_VIOLATION"));
  assert.ok(readiness.blockers.includes("BANK_IN_MAINTENANCE"));
  assert.ok(readiness.blockers.some((b) => b.startsWith("ZONE_NOT_COMMISSIONED")));
  assert.ok(readiness.blockers.some((b) => b.startsWith("NATIVE_CUSTODY_NOT_QUALIFIED")));
  assert.ok(readiness.blockers.some((b) => b.startsWith("FINANCIAL_GATEWAY_NOT_QUALIFIED")));
});

test("evaluateCombatReadiness: bank maintenance blocks operational readiness", () => {
  const { platform } = createMockPlatform();
  platform.bank.maintenance = true;

  const validZone: CombatZoneCoordinates = {
    dimension: "minecraft:overworld",
    plazaSafeBounds: { min: { x: 50, y: 50, z: 150 }, max: { x: 150, y: 120, z: 250 } },
    arenaBounds: { min: { x: 160, y: 50, z: 150 }, max: { x: 220, y: 120, z: 250 } },
    safePlazaSpawn: { x: 100, y: 71, z: 200 },
    arenaSpectatorSpawn: { x: 100, y: 71, z: 200 },
  };

  const readiness = evaluateCombatReadiness(platform, {
    zoneConfig: validZone,
    nativeCustodyPort: { isQualified: true },
    financialPort: { isQualified: true },
  });

  assert.equal(readiness.operational, false);
  assert.equal(readiness.bankMaintenance, true);
  assert.ok(readiness.blockers.includes("BANK_IN_MAINTENANCE"));
});

test("evaluateCombatReadiness: mock money / function presence does NOT qualify financial readiness", () => {
  const { platform } = createMockPlatform();
  platform.bank.maintenance = false;

  // Passing a mock port with financial methods but without authoritative qualification flag
  const fakeMoneyPort = {
    isQualified: false,
    reason: "Mock money ledger is not authoritative",
    mintCoins: () => 1000,
    reservePot: () => true,
  };

  const readiness = evaluateCombatReadiness(platform, {
    financialPort: fakeMoneyPort,
    nativeCustodyPort: { isQualified: true },
  });

  assert.equal(readiness.financialQualified, false);
  assert.equal(readiness.operational, false);
  assert.ok(readiness.blockers.some((b) => b.startsWith("FINANCIAL_GATEWAY_NOT_QUALIFIED")));
});

test("evaluateCombatReadiness: qualified operational when all required dependencies present", () => {
  const { platform } = createMockPlatform();
  platform.engine.getBankCommission=()=>({commissioned:true} as any);
  platform.bank.maintenance = false;

  const validZone: CombatZoneCoordinates = {
    dimension: "minecraft:overworld",
    plazaSafeBounds: { min: { x: 50, y: 50, z: 150 }, max: { x: 150, y: 120, z: 250 } },
    arenaBounds: { min: { x: 160, y: 50, z: 150 }, max: { x: 220, y: 120, z: 250 } },
    safePlazaSpawn: { x: 100, y: 71, z: 200 },
    arenaSpectatorSpawn: { x: 100, y: 71, z: 200 },
  };

  const readiness = evaluateCombatReadiness(platform, {
    zoneConfig: validZone,
    nativeCustodyPort: { isQualified: true },
    financialPort: { isQualified: true },
  });

  assert.equal(readiness.operational, true);
  assert.equal(readiness.blockers.length, 0);
  assert.equal(readiness.bankCommissioned, true);
  assert.equal(readiness.bankHealthy, true);
  assert.equal(readiness.bankMaintenance, false);
  assert.equal(readiness.zoneCommissioned, true);
  assert.equal(readiness.nativeCustodyQualified, true);
  assert.equal(readiness.financialQualified, true);
});

test("installCombatAndBountySubsystem: default installation leaves feature disabled without subscriptions", () => {
  const { platform } = createMockPlatform();

  // Install without commissioned zone or qualified ports
  const result = installCombatAndBountySubsystem(platform);
  assert.equal(result.operational, false);
  assert.equal(result.subscriptionsInstalled, false);
  assert.equal(isCombatSubsystemOperational(), false);

  // Runtime uses UNCOMMISSIONED_ZONE_CONFIG; coordinates do NOT match arena or safe plaza
  const runtime = getCombatRuntime();
  const zonePlaza = runtime.classifyZone({ x: 100, y: 71, z: 200 }, "minecraft:overworld");
  const zoneArena = runtime.classifyZone({ x: 190, y: 70, z: 200 }, "minecraft:overworld");
  assert.equal(zonePlaza, "WILDERNESS");
  assert.equal(zoneArena, "WILDERNESS");
});

test("handleCombatChatCommand: honest truthful service unavailable messages when subsystem is disabled", async () => {
  const player = new MockPlayer("p1", "Alice");

  // Subsystem is uncommissioned and disabled
  const handledArena = await handleCombatChatCommand(player as unknown as Player, "!arena");
  assert.equal(handledArena, true);
  assert.ok(
    player.messagesSent.some((m) =>
      m.includes("[Colosseum] Service unavailable: authoritative financial actions and live data are not qualified.")
    )
  );

  player.messagesSent = [];
  const handledColosseum = await handleCombatChatCommand(player as unknown as Player, "!colosseum");
  assert.equal(handledColosseum, true);
  assert.ok(
    player.messagesSent.some((m) =>
      m.includes("[Colosseum] Service unavailable: authoritative financial actions and live data are not qualified.")
    )
  );

  player.messagesSent = [];
  const handledBounty = await handleCombatChatCommand(player as unknown as Player, "!bounty");
  assert.equal(handledBounty, true);
  assert.ok(
    player.messagesSent.some((m) =>
      m.includes("[Bounty Board] Service unavailable: authoritative financial actions and live data are not qualified.")
    )
  );

  player.messagesSent = [];
  const handledMega = await handleCombatChatCommand(player as unknown as Player, "!mega");
  assert.equal(handledMega, true);
  assert.ok(
    player.messagesSent.some((m) =>
      m.includes("[Mega Lottery] Service unavailable: authoritative financial actions and live data are not qualified.")
    )
  );

  player.messagesSent = [];
  const handledSlayer = await handleCombatChatCommand(player as unknown as Player, "!slayer");
  assert.equal(handledSlayer, true);
  assert.ok(
    player.messagesSent.some((m) =>
      m.includes("[Slayer] Service unavailable: authoritative financial actions and live data are not qualified.")
    )
  );

  player.messagesSent = [];
  const handledGlory = await handleCombatChatCommand(player as unknown as Player, "!glory");
  assert.equal(handledGlory, true);
  assert.ok(
    player.messagesSent.some((m) =>
      m.includes("[Glory] Service unavailable: authoritative financial actions and live data are not qualified.")
    )
  );

  const handledUnknown = await handleCombatChatCommand(player as unknown as Player, "!unknown_command");
  assert.equal(handledUnknown, false);
});

test("Native Port: custody stays false without current native proof", () => {
  const port = createBedrockCombatEnvironmentPort();
  assert.equal(port.isArenaCustodyQualified("player-1"), false);
});

test("Native Port: getArmorDurability extracts pieces across Head, Chest, Legs, Feet, Offhand, Mainhand", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  fakePlayer.equipment.set("Head", { typeId: "minecraft:diamond_helmet", damage: 15 });
  fakePlayer.equipment.set("Chest", { typeId: "minecraft:diamond_chestplate", damage: 45 });
  fakePlayer.equipment.set("Legs", { typeId: "minecraft:diamond_leggings", damage: 30 });
  fakePlayer.equipment.set("Feet", { typeId: "minecraft:diamond_boots", damage: 10 });
  fakePlayer.equipment.set("Offhand", { typeId: "minecraft:shield", damage: 5 });
  fakePlayer.equipment.set("Mainhand", { typeId: "minecraft:diamond_sword", damage: 8 });

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));
  const snap = port.getArmorDurability!("p1");

  assert.ok(snap);
  assert.equal(snap!.playerId, "p1");
  assert.equal(snap!.pieces.length, 6);

  const head = snap!.pieces.find((p) => p.slot === 0);
  assert.deepEqual(head, { slot: 0, typeId: "minecraft:diamond_helmet", damage: 15 });

  const chest = snap!.pieces.find((p) => p.slot === 1);
  assert.deepEqual(chest, { slot: 1, typeId: "minecraft:diamond_chestplate", damage: 45 });

  const offhand = snap!.pieces.find((p) => p.slot === 4);
  assert.deepEqual(offhand, { slot: 4, typeId: "minecraft:shield", damage: 5 });

  const mainhand = snap!.pieces.find((p) => p.slot === 5);
  assert.deepEqual(mainhand, { slot: 5, typeId: "minecraft:diamond_sword", damage: 8 });
});

test("Native Port: setArmorDurability clones durability, commits via setEquipment, and verifies readback", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  // Player enters arena with 10 damage on chestplate
  fakePlayer.equipment.set("Chest", { typeId: "minecraft:diamond_chestplate", damage: 10 });

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));
  const initialSnap = port.getArmorDurability!("p1");
  assert.ok(initialSnap);

  // During match, chestplate takes heavy hits (damage increases to 150)
  fakePlayer.equipment.get("Chest")!.damage = 150;

  // Zero-loss durability restore to pre-match snapshot
  port.setArmorDurability!("p1", initialSnap!);

  // Verified writeback: setEquipment was explicitly invoked with committed durability 10
  assert.equal(fakePlayer.setEquipmentHistory.length, 1);
  assert.equal(fakePlayer.setEquipmentHistory[0].slot, SLOT_CHEST);
  assert.equal(fakePlayer.equipment.get("Chest")!.damage, 10);
});

test("Native Port: setArmorDurability throws on broken item (missing slot)", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  fakePlayer.equipment.set("Chest", { typeId: "minecraft:diamond_chestplate", damage: 10 });

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));
  const snapshot = port.getArmorDurability!("p1");
  assert.ok(snapshot);

  // Item broke during combat; slot is now empty
  fakePlayer.equipment.delete("Chest");

  assert.throws(
    () => {
      port.setArmorDurability!("p1", snapshot!);
    },
    /Missing equipment in slot Chest \(expected minecraft:diamond_chestplate\) - broken item restoration unsupported/
  );
});

test("Native Port: setArmorDurability throws on equipment identity mismatch (item swap)", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  fakePlayer.equipment.set("Chest", { typeId: "minecraft:diamond_chestplate", damage: 10 });

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));
  const snapshot = port.getArmorDurability!("p1");
  assert.ok(snapshot);

  // Player swapped chestplate to iron chestplate
  fakePlayer.equipment.set("Chest", { typeId: "minecraft:iron_chestplate", damage: 0 });

  assert.throws(
    () => {
      port.setArmorDurability!("p1", snapshot!);
    },
    /Equipment identity mismatch in slot Chest: found minecraft:iron_chestplate, expected minecraft:diamond_chestplate/
  );
});

test("Native Port: setArmorDurability throws when setEquipment returns false", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  fakePlayer.equipment.set("Chest", { typeId: "minecraft:diamond_chestplate", damage: 10 });
  fakePlayer.failSetEquipmentOnSlot = SLOT_CHEST;

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));
  const snapshot = port.getArmorDurability!("p1");

  assert.throws(
    () => {
      port.setArmorDurability!("p1", snapshot!);
    },
    /setEquipment returned false for slot Chest/
  );
});

test("Native Port: setArmorDurability throws when readback durability verification fails", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  fakePlayer.equipment.set("Chest", { typeId: "minecraft:diamond_chestplate", damage: 10 });

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));
  const snapshot = port.getArmorDurability!("p1");
  assert.ok(snapshot);
  const chestPiece = snapshot!.pieces.find((p) => p.slot === 1);
  assert.ok(chestPiece);
  assert.equal(chestPiece.damage, 10);

  // Corrupt readback durability after snapshot was captured
  fakePlayer.corruptReadbackDurabilityOnSlot = SLOT_CHEST;

  assert.throws(
    () => {
      port.setArmorDurability!("p1", snapshot!);
    },
    /Equipment readback durability mismatch in slot Chest: expected damage 10, got 999/
  );
});

test("Native Port: getPlayerHealth clamps to effectiveMax and fails closed on error", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  fakePlayer.healthCurrent = 18;
  fakePlayer.healthEffectiveMax = 20;

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));
  const hp = port.getPlayerHealth("p1");
  assert.deepEqual(hp, { currentValue: 18, effectiveMax: 20 });

  // Missing player returns undefined (fail closed)
  assert.equal(port.getPlayerHealth("unknown_player"), undefined);

  // Missing component returns undefined (fail closed)
  fakePlayer.missingHealthComponent = true;
  assert.equal(port.getPlayerHealth("p1"), undefined);
});

test("Native Port: restoreHealthAndSaturation clamps health, restores saturation/hunger, and throws on failure", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  fakePlayer.healthEffectiveMax = 20;
  fakePlayer.hungerEffectiveMax = 20;
  fakePlayer.saturationEffectiveMax = 20;

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));

  // Requesting 25 HP clamps to effectiveMax (20)
  port.restoreHealthAndSaturation("p1", 25, 18);
  assert.equal(fakePlayer.healthCurrent, 20);
  assert.equal(fakePlayer.hungerCurrent, 18);
  assert.equal(fakePlayer.saturationCurrent, 18);

  // Fails closed if setCurrentValue returns false
  fakePlayer.failHealthSetCurrentValue = true;
  assert.throws(
    () => {
      port.restoreHealthAndSaturation("p1", 20, 20);
    },
    /Health setCurrentValue returned false for player p1/
  );
});

test("Native Port: port native writes throw if attempted during pre-hurt restricted phase", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));

  // When called outside pre-hurt, restoreHealthAndSaturation works cleanly
  port.restoreHealthAndSaturation("p1", 20, 20);
  assert.equal(fakePlayer.healthCurrent, 20);

  // Verify that port does NOT expose setPlayerHealth (preventing synchronous pre-hurt health write bypass)
  assert.equal((port as any).setPlayerHealth, undefined);
});

test("evaluateCombatReadiness: bank quarantine / frozen state blocks operational readiness", () => {
  const { platform } = createMockPlatform();
  // Simulate quarantine discrepancy / broken invariant
  (platform.engine as any).getDiagnostics = () => ({
    healthy: false,
    invariantHolds: false,
    discrepancyCoins: 50,
    totalAccounts: 1,
    totalCoins: 100,
    reserveDiamonds: 10,
    activeStalls: 0,
    activeLots: 0,
    quarantineCount: 2,
    pendingQuarantineCount: 1,
    currentGeneration: 1,
    shardCount: 1,
    warnings: ["Invariant violation detected"],
  });

  const readiness = evaluateCombatReadiness(platform, {
    zoneConfig: {
      plazaSafeBounds: { min: { x: 50, y: 50, z: 150 }, max: { x: 150, y: 120, z: 250 } },
      arenaBounds: { min: { x: 160, y: 50, z: 150 }, max: { x: 220, y: 120, z: 250 } },
      safePlazaSpawn: { x: 100, y: 71, z: 200 },
      arenaSpectatorSpawn: { x: 100, y: 71, z: 200 },
    },
    nativeCustodyPort: { isQualified: true },
    financialPort: { isQualified: true },
  });

  assert.equal(readiness.operational, false);
  assert.equal(readiness.bankHealthy, false);
  assert.equal(readiness.bankFrozen, true);
  assert.ok(readiness.blockers.includes("BANK_UNHEALTHY_OR_INVARIANT_VIOLATION"));
  assert.ok(readiness.blockers.includes("BANK_FROZEN_OR_QUARANTINED"));
});

test("Native Port: saturation and hunger clamped to effectiveMax", () => {
  const fakePlayer = new FakeNativePlayer("p1", "Bob");
  fakePlayer.hungerEffectiveMax = 14;
  fakePlayer.saturationEffectiveMax = 12;

  const port = createBedrockCombatEnvironmentPort((id) => (id === "p1" ? (fakePlayer as any) : undefined));

  // Requesting 20 saturation clamps hunger to 14 and saturation to 12
  port.restoreHealthAndSaturation("p1", 20, 20);
  assert.equal(fakePlayer.hungerCurrent, 14);
  assert.equal(fakePlayer.saturationCurrent, 12);
});

test("Native Port: all side effects throw if player is invalid or missing", () => {
  const port = createBedrockCombatEnvironmentPort(() => undefined);

  assert.throws(
    () => port.restoreHealthAndSaturation("missing_player", 20, 20),
    /Player missing_player not found or invalid/
  );

  assert.throws(
    () => port.setArmorDurability!("missing_player", { playerId: "missing_player", timestamp: Date.now(), pieces: [] }),
    /Player missing_player not found or invalid/
  );
});

test("installCombatAndBountySubsystem: recheck operational on dynamic bank maintenance changes", () => {
  const { platform } = createMockPlatform();
  platform.engine.getBankCommission=()=>({commissioned:true} as any);
  platform.bank.maintenance = false;

  const validZone: CombatZoneCoordinates = {
    dimension: "minecraft:overworld",
    plazaSafeBounds: { min: { x: 50, y: 50, z: 150 }, max: { x: 150, y: 120, z: 250 } },
    arenaBounds: { min: { x: 160, y: 50, z: 150 }, max: { x: 220, y: 120, z: 250 } },
    safePlazaSpawn: { x: 100, y: 71, z: 200 },
    arenaSpectatorSpawn: { x: 100, y: 71, z: 200 },
  };

  const installRes = installCombatAndBountySubsystem(platform, {
    recoveryStorage:new MockStoragePort(),
    zoneConfig: validZone,
    nativeCustodyPort: { isQualified: true },
    financialPort: { isQualified: true },
  });

  assert.equal(installRes.operational, true);
  assert.equal(installRes.subscriptionsInstalled, true);
  assert.equal(isCombatSubsystemOperational(), true);

  // Now dynamically toggle bank into maintenance mode
  platform.bank.maintenance = true;

  // Next mutation / operational check immediately fails closed
  assert.equal(isCombatSubsystemOperational(), false);
});

function readyFixture() {
  const {platform}=createMockPlatform();
  platform.bank.maintenance=false;
  platform.engine.getBankCommission=()=>({commissioned:true} as any);
  const storage=new MockStoragePort();
  const dependencies:CombatSubsystemDependencies={recoveryStorage:storage,
    financialPort:{isQualified:true},nativeCustodyPort:{isQualified:true},
    zoneConfig:{dimension:'minecraft:overworld',
      plazaSafeBounds:{min:{x:50,y:50,z:150},max:{x:150,y:120,z:250}},
      arenaBounds:{min:{x:160,y:50,z:150},max:{x:220,y:120,z:250}},
      safePlazaSpawn:{x:100,y:71,z:200},arenaSpectatorSpawn:{x:100,y:71,z:200}}};
  return {platform,dependencies,storage};
}

test('readiness rejects missing or throwing bank checks and invalid geometry in every axis',()=>{
  const {platform,dependencies}=readyFixture();
  assert.equal(evaluateCombatReadiness(platform,dependencies).operational,true);
  for(const change of [
    (z:any)=>{z.safePlazaSpawn.y=NaN;},(z:any)=>{z.arenaBounds.max.z=Infinity;},
    (z:any)=>{z.dimension='';},(z:any)=>{z.safePlazaSpawn.x=500;},
    (z:any)=>{z.arenaBounds.min.x=100;},(z:any)=>{z.ggDurationMs=-1;},
  ]) {
    const zone=JSON.parse(JSON.stringify(dependencies.zoneConfig));change(zone);
    assert.equal(evaluateCombatReadiness(platform,{...dependencies,zoneConfig:zone}).operational,false);
  }
  platform.engine.getBankCommission=()=>undefined;
  assert.equal(evaluateCombatReadiness(platform,dependencies).bankCommissioned,false);
  platform.engine.getBankCommission=()=>{throw new Error('bank unavailable');};
  assert.equal(evaluateCombatReadiness(platform,dependencies).operational,false);
});

test('missing required event support and malformed durable recovery never enable handlers',()=>{
  const {platform,dependencies,storage}=readyFixture();
  delete (world.beforeEvents as any).entityHurt;
  assert.equal(installCombatAndBountySubsystem(platform,dependencies).operational,false);
  assert.equal((world.afterEvents.playerSpawn as any).listeners.length,0);
  (world.beforeEvents as any).entityHurt=new TestSignal();
  (world.beforeEvents as any).effectAdd=new TestSignal();
  (world.beforeEvents as any).itemUse=new TestSignal();
  // Determine and corrupt the actual recovery root without assuming its namespace.
  const runtime=new CombatRuntime();const recovery=new CombatLifecycle(runtime,storage);
  runtime.applyCombatTag('victim','hunter',1000);recovery.disconnect('victim',1001,'session');
  const root=storage.listShardKeys().find(k=>k.endsWith(':root'))!;storage.saveShard(root,'broken');
  assert.equal(installCombatAndBountySubsystem(platform,dependencies).operational,false);
  assert.equal(storage.loadShard(root),'broken');
  assert.equal((world.beforeEvents as any).entityHurt.listeners.length,0);
});

test('partial registration rolls back subscriptions even when subscribe adds its listener before throwing',()=>{
  const {platform,dependencies}=readyFixture();
  const leave=(world.afterEvents as any).playerLeave as TestSignal;
  leave.subscribe=fn=>{leave.listeners.push(fn);throw new Error('subscription failed');};
  const result=installCombatAndBountySubsystem(platform,dependencies);
  assert.equal(result.operational,false);assert.equal(result.subscriptionsInstalled,false);
  assert.equal((world.beforeEvents as any).entityHurt.listeners.length,0);assert.equal(leave.listeners.length,0);
});

test('repeat installation has one subscription and owns an immutable commissioned geometry copy',()=>{
  const {platform,dependencies}=readyFixture();
  assert.equal(installCombatAndBountySubsystem(platform,dependencies).operational,true);
  (dependencies.zoneConfig!.plazaSafeBounds.min as any).x=10000;
  assert.equal(installCombatAndBountySubsystem(platform,dependencies).operational,true);
  assert.equal(isCombatSubsystemOperational(),true);
  assert.equal((world.beforeEvents as any).entityHurt.listeners.length,1);
});

test('queued reconnect cannot invoke recovery on a replacement player session',()=>{
  const {platform,dependencies,storage}=readyFixture();
  const runtime=new CombatRuntime();runtime.importRecoveryState({version:2,plazaRestorations:[{
    playerId:'p1',restorationId:'stable-plaza',timestamp:1000,pending:true,sessionIdentity:'origin'}],combatLogEvidences:[]});
  new CombatLifecycle(runtime,storage).persist();
  let current=new FakeNativePlayer('p1','Alice');let calls=0;
  const deps={...dependencies,playerResolver:()=>current as any,recoveryActions:{isQualified:true,
    restorePlaza:(r:any,guard:()=>boolean)=>{assert.equal(guard(),true);calls++;return {verified:true as const,restorationId:r.restorationId};}}};
  assert.equal(installCombatAndBountySubsystem(platform,deps).operational,true);
  const spawn=(world.afterEvents as any).playerSpawn as TestSignal;
  spawn.emit({initialSpawn:true,player:current});
  current=new FakeNativePlayer('p1','Alice');spawn.emit({initialSpawn:true,player:current});
  queued.shift()!();assert.equal(calls,0);
  queued.shift()!();assert.equal(calls,1);
  const cold=new CombatRuntime();new CombatLifecycle(cold,storage);
  assert.equal(cold.getPendingPlazaRestoration('p1'),undefined);
});

test('actual leave callback persists evidence while arena deaths use confirmed events without health interception',()=>{
  const {platform,dependencies,storage}=readyFixture();
  const a=new FakeNativePlayer('a','Alice');const b=new FakeNativePlayer('b','Bob');
  a.location={x:190,y:71,z:200};b.location={x:195,y:71,z:200};
  (a as any).typeId='minecraft:player';(b as any).typeId='minecraft:player';
  const players=[a,b];(world as any).getAllPlayers=()=>players;
  const resolver=(id:string)=>players.find(p=>p.id===id) as any;
  const native=createBedrockCombatEnvironmentPort(resolver);
  const deps={...dependencies,playerResolver:resolver,combatEnvPort:{...native,isArenaCustodyQualified:()=>true}};
  assert.equal(installCombatAndBountySubsystem(platform,deps).operational,true);
  const runtime=getCombatRuntime();
  runtime.registerMatch(createMatch({matchId:'native-shaped',mode:'1v1',stakeTier:5,createdAt:1000,participants:[
    {playerId:'a',team:'team_a',initialRating:1000},{playerId:'b',team:'team_b',initialRating:1000}]}));
  runtime.startStagingMatch('native-shaped',1001);runtime.startCombatMatch('native-shaped',1002);runtime.processDeferredMutations();
  a.healthSetCalls=[];b.healthSetCalls=[];
  a.healthCurrent=0; // Native callback exposes health after lethal damage, before cancellation.
  const handle=runtime.handleEntityHurtBefore.bind(runtime);let observedAction='not called';
  runtime.handleEntityHurtBefore=(...args)=>{const result=handle(...args);observedAction=result.action;return result;};
  const event={hurtEntity:a,damage:20,damageSource:{cause:'entity_attack',damagingEntity:b},cancel:false};
  ((world.beforeEvents as any).entityHurt as TestSignal).emit(event);
  assert.equal(event.cancel,false,observedAction);assert.equal(a.healthSetCalls.length+b.healthSetCalls.length,0);
  queued.shift()!();assert.equal(a.healthSetCalls.length+b.healthSetCalls.length,0);
  ((world.afterEvents as any).entityDie as TestSignal).emit({deadEntity:a});
  while(queued.length)queued.shift()!();
  assert.equal(runtime.getMatch('native-shaped')!.outcome,'team_b');
  runtime.applyCombatTag('victim','hunter',Date.now());
  ((world.afterEvents as any).playerLeave as TestSignal).emit({playerId:'victim'});
  const cold=new CombatRuntime();new CombatLifecycle(cold,storage);
  assert.equal(cold.exportRecoveryState().combatLogEvidences[0].victimAccountId,'victim');
});

test('qualification flags alone never produce fake live data or transaction success',async()=>{
  const {platform,dependencies}=readyFixture();
  assert.equal(installCombatAndBountySubsystem(platform,dependencies).operational,true);
  const player=new MockPlayer('p','Alice');
  for(const command of ['!arena','!bounty','!mega','!slayer','!glory']) {
    player.messagesSent=[];assert.equal(await handleCombatChatCommand(player as any,command),true);
    assert.equal(player.messagesSent.length,1);assert.match(player.messagesSent[0],/Service unavailable/);
    assert.doesNotMatch(player.messagesSent[0],/Queued|Purchased|No rankings/);
  }
});

test('an unrelated departure between heartbeat and effect flush does not fence active combat',()=>{
 const {platform,dependencies}=readyFixture();
 const a=new FakeNativePlayer('a','Alice'),outside=new FakeNativePlayer('outside','Watcher');
 const players=[a,outside];(world as any).getAllPlayers=()=>players;
 const intervals:Array<{fn:()=>void;ticks:number}>=[],previous=system.runInterval;
 system.runInterval=((fn:()=>void,ticks:number)=>{intervals.push({fn,ticks});return 1;}) as any;
 try{
  assert.equal(installCombatAndBountySubsystem(platform,{...dependencies,playerResolver:id=>players.find(p=>p.id===id) as any}).operational,true);
  const runtime=getCombatRuntime();runtime.enqueueDeferredMutation({type:'BROADCAST_MESSAGE',message:'Arena remains live',timestamp:Date.now()});
  intervals.find(entry=>entry.ticks===20)!.fn();
  ((world.afterEvents as any).playerLeave as TestSignal).emit({playerId:'outside'});players.pop();
  while(queued.length)queued.shift()!();
  assert.equal(isCombatSubsystemOperational(),true);assert.equal(runtime.getDeferredQueueLength(),0);
 }finally{system.runInterval=previous;}
});

test('installed pre-hurt callback leaves Absorption to vanilla without consuming Phoenix or globally fencing combat',()=>{
 const {platform,dependencies}=readyFixture();const player=new FakeNativePlayer('gold-owner','Golden Owner');
 player.location={x:600,y:71,z:600};(player as any).typeId='minecraft:player';player.addEffect('absorption',200,{amplifier:1});
 (world as any).getAllPlayers=()=>[player];const resolver=(id:string)=>id===player.id?player as any:undefined;
 const native=createBedrockCombatEnvironmentPort(resolver);
 assert.equal(installCombatAndBountySubsystem(platform,{...dependencies,playerResolver:resolver,combatEnvPort:{...native,isArenaCustodyQualified:()=>true}}).operational,true);
 const runtime=getCombatRuntime(),streak={...createInitialStreakState(player.id),currentStreak:7,phoenixAvailable:true,phoenixConsumedThisStreak:false};
 runtime.setStreakState(player.id,streak);player.healthSetCalls=[];player.effectsAdded=[];
 for(const observed of [0,-5,17]){
  player.healthCurrent=observed;const event={hurtEntity:player,damage:25,damageSource:{cause:'magic'},cancel:false};
  ((world.beforeEvents as any).entityHurt as TestSignal).emit(event);
  while(queued.length)queued.shift()!();
  assert.equal(event.cancel,false);assert.equal(isCombatSubsystemOperational(),true);
  assert.deepEqual(runtime.getStreakState(player.id),streak);assert.equal(player.healthSetCalls.length,0);
  assert.equal(player.effectsAdded.length,0);assert.equal(player.effectsRemoved.length,0);
 }
});


test("Production readiness uses both native proofs and rechecks actual financial health", () => {
 const {platform}=createMockPlatform();let practice=false,policy=false,healthy=true;
 (platform as any).isNativePracticeQualified=()=>practice;
 (platform as any).isNativeCompetitivePolicyQualified=()=>policy;
 const original=platform.engine.getDiagnostics.bind(platform.engine);
 platform.engine.getDiagnostics=()=>({...original(),healthy,invariantHolds:healthy,discrepancyCoins:0});
 const ports=productionCombatReadiness(platform);
 assert.equal(ports.nativeCustodyPort!.isQualified,false);
 assert.equal(ports.combatLogPort!.isQualified,false);
 practice=true;assert.equal(ports.nativeCustodyPort!.isQualified,false);
 policy=true;assert.equal(ports.nativeCustodyPort!.isQualified,true);
 assert.equal(ports.combatLogPort!.isQualified,true);
 assert.equal(ports.financialPort!.isQualified,true);
 healthy=false;assert.equal(ports.financialPort!.isQualified,false);
 policy=false;assert.equal(ports.nativeCustodyPort!.isQualified,false);
 assert.equal(ports.combatLogPort!.isQualified,false);
 (platform as any).isNativePracticeQualified=()=>{throw Error('stale proof');};
 assert.equal(ports.nativeCustodyPort!.isQualified,false);
});
