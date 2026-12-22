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
import { restoreLegacyArena } from './legacy_arena_fixture.js';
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
  MockBankRuntime,
  MockEscrowPort,
  MockInventoryPort,
  MockPlayer,
  MockStoragePort,
  PlayerPermissionLevel,
} from "./mock_minecraft.js";
import { EconomyEngine } from "../../src/core/engine.js";
import { DEFAULT_ECONOMY_CONFIG } from "../../src/core/types.js";
import {
  installFinancialGameplay,
  resetFinancialGameplayForTesting,
  financialServices,
} from "../../src/gameplay/financial_gameplay.js";
import { readPracticeEntry } from "../../src/gameplay/practice_return.js";
import { ARENA_MOVE_KEY } from "../../src/runtime/arena_relocation_state.js";
import { CombatRuntime } from "../../src/runtime/combat_runtime.js";
import { CombatLifecycle } from "../../src/runtime/combat_lifecycle.js";
import { createMatch } from "../../src/core/colosseum_engine.js";
import {createInitialStreakState} from '../../src/core/streak_powers.js';
import { MatchTimerHud, liveArenaClockSnapshot } from "../../src/gameplay/colosseum_timer.js";
import { ECONOMY_HUD_SOURCE, hudNoticeOwner, releaseHudNotice, reserveHudNotice, writeHudOnce } from "../../src/runtime/hud_notice.js";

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

test('an invalid player at spawn time is ignored without a session or queued reconnect',()=>{
  const {platform,dependencies}=readyFixture();
  assert.equal(installCombatAndBountySubsystem(platform,dependencies).operational,true);
  const spawn=(world.afterEvents as any).playerSpawn as TestSignal;const before=queued.length;
  const gone={id:'gone',isValid:false,get name():string{throw Error("Failed to get property 'name'");}};
  assert.doesNotThrow(()=>spawn.emit({initialSpawn:true,player:gone}));
  assert.equal(queued.length,before);
});

function setupInstalledFfaArena(options?: { useProductionReadiness?: boolean }) {
  const storage = new MockStoragePort();
  const escrow = new MockEscrowPort();
  const inventory = new MockInventoryPort();
  const engine = new EconomyEngine(storage, escrow, inventory as any, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' });
  assert.equal(engine.initialize().ok, true);
  assert.equal(
    engine.commissionBank(
      'op_seed',
      { x: -16, y: 64, z: -18 },
      { min: { x: -16, y: 64, z: -18 }, max: { x: 16, y: 95, z: 18 } },
      'mock_hash',
      'minecraft:overworld',
    ).ok,
    true,
  );
  const bank = new MockBankRuntime();
  bank.maintenance = false;

  let nativePractice = true;
  let nativePolicy = true;
  let diagHealthy = true;
  let diagCalls = 0;
  const origDiagnostics = engine.getDiagnostics.bind(engine);
  engine.getDiagnostics = () => {
    diagCalls++;
    const report = origDiagnostics();
    return diagHealthy
      ? report
      : { ...report, healthy: false, invariantHolds: false, discrepancyCoins: 5 };
  };

  const platform: any = {
    engine,
    inventory,
    account: (player: any) => `acc_${player.id}`,
    bank,
    status: () => 'Active',
    isNativePracticeQualified: () => nativePractice,
    isNativeCompetitivePolicyQualified: () => nativePolicy,
  };

  const players: FakeNativePlayer[] = [];
  for (let i = 1; i <= 8; i++) {
    const p = new FakeNativePlayer(`ffa_p${i}`, `Fighter${i}`);
    (p as any).typeId = 'minecraft:player';
    p.location = { x: 100, y: 71, z: 200 };
    const acc = platform.account(p);
    engine.getOrCreateAccount(acc, p.name);
    inventory.registerPlayer(p as any);
    players.push(p);
  }
  (world as any).getAllPlayers = () => players;

  const zoneConfig: CombatZoneCoordinates = {
    dimension: 'minecraft:overworld',
    plazaSafeBounds: { min: { x: 50, y: 50, z: 150 }, max: { x: 150, y: 120, z: 250 } },
    arenaBounds: { min: { x: 160, y: 50, z: 150 }, max: { x: 220, y: 120, z: 250 } },
    arenaFfaSpawns: Array.from({ length: 8 }, (_, idx) => ({ x: 170 + idx * 4, y: 71, z: 200 })),
    safePlazaSpawn: { x: 100, y: 71, z: 200 },
    arenaSpectatorSpawn: { x: 100, y: 71, z: 200 },
    arenaCheckpoint: { x: 100, y: 70, z: 200 },
  };

  let atEntrance = true;
  let custodyQualified = true;
  const resolver = (id: string) => players.find(p => p.id === id || platform.account(p) === id) as any;
  const native = createBedrockCombatEnvironmentPort(resolver);
  const checkpointStub = {
    prepare: async () => {},
    activate: async () => {},
    countdown: async () => {},
    finish: () => {},
    announceFight: () => {},
    atEntrance: () => atEntrance,
    preparePractice: async () => {},
    activatePractice: async () => {},
    practiceCountdown: () => {},
  };

  installFinancialGameplay(platform);
  const readinessPorts = options?.useProductionReadiness
    ? productionCombatReadiness(platform)
    : {
        financialPort: { isQualified: true },
        nativeCustodyPort: { isQualified: true },
        combatLogPort: { isQualified: true },
      };
  const installRes = installCombatAndBountySubsystem(platform, {
    ...readinessPorts,
    zoneConfig,
    recoveryStorage: new MockStoragePort(),
    playerResolver: resolver,
    combatEnvPort: { ...native, isArenaCustodyQualified: () => custodyQualified },
    arenaCheckpointService: checkpointStub,
  });
  assert.equal(installRes.operational, true);

  return {
    engine,
    bank,
    platform,
    players,
    finance: financialServices()!,
    getDiagCalls: () => diagCalls,
    resetDiagCalls: () => { diagCalls = 0; },
    setDiagHealthy: (v: boolean) => { diagHealthy = v; },
    setNativePractice: (v: boolean) => { nativePractice = v; },
    setAtEntrance: (v: boolean) => { atEntrance = v; },
    setCustodyQualified: (v: boolean) => { custodyQualified = v; },
  };
}

function withInstalledFfaEnv(fn: (props: Map<string, unknown>) => void): void {
  const oldGetAllPlayers = world.getAllPlayers;
  const oldGetProp = world.getDynamicProperty;
  const oldSetProp = (world as any).setDynamicProperty;
  const oldIdsProp = (world as any).getDynamicPropertyIds;
  const oldRunInterval = system.runInterval;
  const oldClearRun = system.clearRun;
  const oldAfterDim = (world.afterEvents as any).playerDimensionChange;
  const oldBeforeInteract = (world.beforeEvents as any).playerInteractWithBlock;
  const oldScriptEvent = (system.afterEvents as any).scriptEventReceive;
  const props = new Map<string, unknown>();
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];
  (world.afterEvents as any).playerDimensionChange = new TestSignal();
  (world.beforeEvents as any).playerInteractWithBlock = new TestSignal();
  (system.afterEvents as any).scriptEventReceive = new TestSignal();
  system.runInterval = (() => 1) as any;
  system.clearRun = () => {};

  try {
    fn(props);
  } finally {
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    world.getAllPlayers = oldGetAllPlayers;
    world.getDynamicProperty = oldGetProp;
    (world as any).setDynamicProperty = oldSetProp;
    (world as any).getDynamicPropertyIds = oldIdsProp;
    system.runInterval = oldRunInterval;
    system.clearRun = oldClearRun;
    (world.afterEvents as any).playerDimensionChange = oldAfterDim;
    (world.beforeEvents as any).playerInteractWithBlock = oldBeforeInteract;
    (system.afterEvents as any).scriptEventReceive = oldScriptEvent;
  }
}

test('installed ArenaAdmissionPort runs one readiness evaluation per eligibility call and fails closed when unhealthy', () => {
  withInstalledFfaEnv((props) => {
    const ctx = setupInstalledFfaArena({ useProductionReadiness: false });
    const arena = ctx.finance.arena!;
    const accountId = ctx.platform.account(ctx.players[0]);

    ctx.resetDiagCalls();
    assert.equal(arena.qualified, true);
    assert.equal(ctx.getDiagCalls(), 1);

    ctx.resetDiagCalls();
    assert.equal(arena.practiceQualified, true);
    assert.equal(ctx.getDiagCalls(), 1);

    ctx.resetDiagCalls();
    assert.equal(arena.eligible(accountId), true);
    assert.equal(ctx.getDiagCalls(), 1);

    ctx.resetDiagCalls();
    assert.equal(arena.practiceEligible!(accountId, true), true);
    assert.equal(ctx.getDiagCalls(), 1);

    // Per-player gates remain independent and fail closed without bypassing.
    ctx.setAtEntrance(false);
    assert.equal(arena.practiceEligible!(accountId, true), false);
    assert.equal(arena.eligible(accountId), true);
    ctx.setAtEntrance(true);

    const runtime = getCombatRuntime();
    runtime.applyCombatTag(ctx.players[0].id, 'other_player', Date.now());
    assert.equal(arena.practiceEligible!(accountId, true), false);
    runtime.clearCombatTag(ctx.players[0].id);

    ctx.setNativePractice(false);
    assert.equal(arena.practiceQualified, false);
    assert.equal(arena.practiceEligible!(accountId, true), false);
    assert.equal(arena.qualified, true);
    assert.equal(arena.eligible(accountId), true);
    ctx.setNativePractice(true);

    ctx.setCustodyQualified(false);
    assert.equal(arena.practiceEligible!(accountId, true), false);
    assert.equal(arena.eligible(accountId), false);
    ctx.setCustodyQualified(true);

    // State becoming unhealthy on a subsequent call fails closed immediately (no cross-call caching).
    ctx.resetDiagCalls();
    ctx.setDiagHealthy(false);
    assert.equal(arena.practiceEligible!(accountId, true), false);
    assert.equal(ctx.getDiagCalls(), 1);
    ctx.setDiagHealthy(true);
    assert.equal(arena.practiceEligible!(accountId, true), true);

    ctx.bank.maintenance = true;
    assert.equal(arena.practiceEligible!(accountId, true), false);
    ctx.bank.maintenance = false;

    props.set(ARENA_MOVE_KEY, JSON.stringify({ version: 1, phase: 'MOVING' }));
    ctx.resetDiagCalls();
    assert.equal(arena.practiceEligible!(accountId, true), false);
    assert.equal(ctx.getDiagCalls(), 0);
    props.delete(ARENA_MOVE_KEY);
    assert.equal(arena.practiceEligible!(accountId, true), true);

    // Production wiring: evaluateReadiness shares its single getDiagnostics() read with
    // productionCombatReadiness().financialPort = 1 call per eligibility check (down from 2, originally 8).
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    const prodCtx = setupInstalledFfaArena({ useProductionReadiness: true });
    const prodArena = prodCtx.finance.arena!;
    const prodAcc = prodCtx.platform.account(prodCtx.players[0]);
    prodCtx.resetDiagCalls();
    assert.equal(prodArena.practiceEligible!(prodAcc, true), true);
    assert.equal(prodCtx.getDiagCalls(), 1);
    prodCtx.setDiagHealthy(false);
    prodCtx.resetDiagCalls();
    assert.equal(prodArena.practiceEligible!(prodAcc, true), false);
    assert.equal(prodCtx.getDiagCalls(), 1);
    prodCtx.setDiagHealthy(true);

    // Overriding financialPort still runs the custom port and fails closed.
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    const customPortCtx = setupInstalledFfaArena({ useProductionReadiness: false });
    assert.equal(
      evaluateCombatReadiness(customPortCtx.platform, {
        ...productionCombatReadiness(customPortCtx.platform),
        financialPort: { isQualified: false },
        nativeCustodyPort: { isQualified: true },
        zoneConfig: {
          dimension: 'minecraft:overworld',
          plazaSafeBounds: { min: { x: 50, y: 50, z: 150 }, max: { x: 150, y: 120, z: 250 } },
          arenaBounds: { min: { x: 160, y: 50, z: 150 }, max: { x: 220, y: 120, z: 250 } },
          safePlazaSpawn: { x: 100, y: 71, z: 200 },
          arenaSpectatorSpawn: { x: 100, y: 71, z: 200 },
        },
      }).operational,
      false
    );
  });
});

test('MatchTimerHud protects important notices, cleans up only owned display, and repairs active clock visibility without scanning all holds every second', () => {
  const hud = new MatchTimerHud();
  const prevTick = system.currentTick;
  system.currentTick = 100;
  const barsA: string[] = [];
  const barsB: string[] = [];
  const pA = { id: 'hud_a', isValid: true, onScreenDisplay: { setActionBar: (t: string) => barsA.push(t) } };
  const pB = { id: 'hud_b', isValid: true, onScreenDisplay: { setActionBar: (t: string) => barsB.push(t) } };
  try {
    // 1. Active match clock using combatStartedAt
    const activeMatch = { state: 'ACTIVE' as const, combatStartedAt: 100_000, stagingStartedAt: 70_000, createdAt: 60_000 };
    hud.update([{ player: pA, match: activeMatch }, { player: pB, match: activeMatch }], 105_000);
    assert.equal(barsA.at(-1), 'Colosseum · 4:55 left');
    assert.equal(barsB.at(-1), 'Colosseum · 4:55 left');

    // 2. Important 'event' notice on pA wins the bar and is protected from subsequent hud.update AND hud.clear!
    assert.equal(writeHudOnce(pA, 'Grave created', { priority: 'event', ticks: 40 }), true);
    assert.equal(barsA.at(-1), 'Grave created');
    hud.update([{ player: pA, match: activeMatch }, { player: pB, match: activeMatch }], 106_000);
    assert.equal(barsA.at(-1), 'Grave created');
    assert.equal(barsB.at(-1), 'Colosseum · 4:54 left');

    // 3. Another Economy 'direction' writer on pB (without hud's token) also cannot be wiped by hud.clear!
    assert.equal(writeHudOnce(pB, 'Compass: 120m N', { priority: 'direction', ticks: 30 }), true);
    assert.equal(barsB.at(-1), 'Compass: 120m N');

    // Match ends -> hud.update([], ...) must NOT clear either player's non-owned bar!
    hud.update([], 107_000);
    assert.equal(barsA.at(-1), 'Grave created');
    assert.equal(barsB.at(-1), 'Compass: 120m N');

    // 4. Other pack notice is also protected
    system.currentTick = 200;
    reserveHudNotice('hud_a', 50, { priority: 'event', source: 'land_claim' });
    hud.sync([{ player: pA, text: 'Colosseum · Casual 1v1 (1/2) · 0:45' }]);
    assert.equal(hudNoticeOwner('hud_a')?.source, 'land_claim');
    hud.sync([]);
    assert.equal(hudNoticeOwner('hud_a')?.source, 'land_claim');

    // 5. Owned display IS cleared cleanly when hud owns it, and notifyCancelled uses event priority without self-wiping
    system.currentTick = 300;
    hud.sync([{ player: pA, text: 'Colosseum · Tap 10,64,10 · 2:59' }]);
    assert.equal(barsA.at(-1), 'Colosseum · Tap 10,64,10 · 2:59');
    hud.sync([]);
    assert.equal(barsA.at(-1), '');
    hud.notifyCancelled([pA], 'Arena checkpoint timed out');
    assert.ok(barsA.at(-1)!.includes('Cancelled: Arena checkpoint timed out'));
    assert.equal(hudNoticeOwner('hud_a')?.priority, 'event');
    hud.sync([]);
    assert.ok(barsA.at(-1)!.includes('Cancelled: Arena checkpoint timed out'));
  } finally {
    releaseHudNotice('hud_a', ECONOMY_HUD_SOURCE);
    releaseHudNotice('hud_a', 'land_claim');
    releaseHudNotice('hud_b', ECONOMY_HUD_SOURCE);
    hud.reset();
    system.currentTick = prevTick;
  }
});

test('installed combat subsystem uses O(1) HUD lookup without scanning matches(), deduplicates admit, and exposes live clock snapshots for QUEUED/STAGING/ACTIVE', async () => {
  const oldNow = Date.now;
  const oldRunInterval = system.runInterval;
  const oldClearRun = system.clearRun;
  const oldGetAllPlayers = world.getAllPlayers;
  const oldGetProp = world.getDynamicProperty;
  const oldSetProp = (world as any).setDynamicProperty;
  const oldIdsProp = (world as any).getDynamicPropertyIds;
  const oldBeforeInteract = (world.beforeEvents as any).playerInteractWithBlock;
  const oldBeforeBreak = (world.beforeEvents as any).playerBreakBlock;
  const oldAfterDim = (world.afterEvents as any).playerDimensionChange;
  const oldScriptEvent = (system.afterEvents as any).scriptEventReceive;
  const oldRunTimeout = system.runTimeout;
  const oldGetDimension = (world as any).getDimension;

  let nowMs = 1_000_000;
  Date.now = () => nowMs;
  const intervals: Array<{ fn: () => void; ticks: number }> = [];
  const timeouts: Array<{ id: number; fn: () => void }> = [];
  let timeoutId = 100;
  const props = new Map<string, unknown>();

  system.runInterval = ((fn: () => void, ticks: number) => { intervals.push({ fn, ticks }); return intervals.length; }) as any;
  system.runTimeout = ((fn: () => void) => { const id = ++timeoutId; timeouts.push({ id, fn }); return id; }) as any;
  system.clearRun = (id: number) => { const idx = timeouts.findIndex(t => t.id === id); if (idx >= 0) timeouts.splice(idx, 1); };
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];
  (world.beforeEvents as any).playerInteractWithBlock = new TestSignal();
  (world.beforeEvents as any).playerBreakBlock = new TestSignal();
  (world.afterEvents as any).playerDimensionChange = new TestSignal();
  (system.afterEvents as any).scriptEventReceive = new TestSignal();
  (world as any).getDimension = () => ({
    getBlock: (loc: any) => (loc.y <= 70 ? { isAir: false, isSolid: true, typeId: 'minecraft:stone' } : { isAir: true, isSolid: false, typeId: 'minecraft:air' }),
    runCommand: () => {},
  });

  try {
    const ctx = setupInstalledFfaArena({ useProductionReadiness: false });
    const p1 = ctx.players[0] as any;
    const p2 = ctx.players[1] as any;
    const actionBars = new Map<string, string[]>();
    for (const p of [p1, p2]) {
      actionBars.set(p.id, []);
      p.teleport = (loc: any, opts?: any) => { p.teleports.push({ location: loc, dimension: opts?.dimension }); p.location = { ...loc }; };
      p.onScreenDisplay = {
        setActionBar: (t: string) => actionBars.get(p.id)!.push(t),
        setTitle: () => {},
      };
    }

    // Spy on combat.matches() during 1s HUD interval tick
    let matchesCalls = 0;
    const origMatches = ctx.finance.combat.matches.bind(ctx.finance.combat);
    ctx.finance.combat.matches = () => { matchesCalls++; return origMatches(); };

    const a1 = ctx.platform.account(p1);
    const a2 = ctx.platform.account(p2);
    const vitals = readPracticeEntry(p1);
    const eligible = (id: string) => ctx.finance.arena!.practiceEligible!(id, true);

    // 1. Open FFA lobby with 2 entrants -> lobby HUD shows live clock without calling matches()
    ctx.finance.combat.joinFfaPractice(a1, vitals, ctx.finance.gateway.nextSequence(`arena:${a1}`), nowMs, eligible);
    ctx.finance.combat.joinFfaPractice(a2, vitals, ctx.finance.gateway.nextSequence(`arena:${a2}`), nowMs, eligible);
    const lobby = ctx.finance.combat.arenaLobby(nowMs)!;
    assert.equal(lobby.joined.length, 2);

    const tick20 = intervals.filter(i => i.ticks === 20).at(-1)!;
    assert.ok(tick20);
    matchesCalls = 0;
    tick20.fn();
    assert.equal(matchesCalls, 0, '1s HUD tick must not scan all holds via matches()');
    assert.ok(actionBars.get(p1.id)!.at(-1)!.includes('Colosseum · FFA (2/8)'));

    // 2. Host Start now reserves FFA match and admits ONCE even if admit() is invoked twice concurrently
    const started = ctx.finance.combat.startArenaLobby(a1, {
      generation: lobby.generation,
      kind: 'FFA',
      mode: 'ffa',
      stake: null,
      host: a1,
      roster: [a1, a2],
    }, ctx.finance.gateway.nextSequence(`arena_start:${a1}`), nowMs, eligible);
    const match = restoreLegacyArena(ctx.finance.gateway,started.matchId);
    const pA = ctx.finance.arena!.admit(match);
    const pB = ctx.finance.arena!.admit(match);
    assert.equal(pA, pB, 'Duplicate concurrent admit() must deduplicate to a single invocation');

    // While QUEUED, liveArenaClockSnapshot exposes QUEUED + countdownMs + checkpoint
    const snapQueued = liveArenaClockSnapshot(match.matchId, nowMs);
    assert.equal(snapQueued?.state, 'QUEUED');
    assert.equal(snapQueued?.countdownMs, 30_000);
    assert.deepEqual(snapQueued?.checkpoint, { x: 100, y: 70, z: 200 });

    // Pump microtasks & timeouts to stage both FFA entrants, observe STAGING, then finish 30s countdown -> ACTIVE
    for (let step = 0; step < 6; step++) {
      await Promise.resolve();
      const pending = timeouts.splice(0);
      for (const t of pending) t.fn();
      await Promise.resolve();
    }
    const snapStaging = liveArenaClockSnapshot(match.matchId, nowMs);
    assert.equal(snapStaging?.state, 'STAGING');
    assert.ok((snapStaging?.countdownMs ?? 0) > 0);

    // Advance past 30s admissionClosesAt so FFA transitions to ACTIVE
    nowMs += 30_000;
    for (let step = 0; step < 5; step++) {
      const pending = timeouts.splice(0);
      for (const t of pending) t.fn();
      await Promise.resolve();
    }
    await pA;

    const snapActive = liveArenaClockSnapshot(match.matchId, nowMs);
    assert.equal(snapActive?.state, 'ACTIVE');
    assert.equal(snapActive?.timeLeftMs, 300_000);
    matchesCalls = 0;
    tick20.fn();
    assert.equal(matchesCalls, 0, '1s ACTIVE HUD tick must not scan all holds via matches()');
    assert.equal(actionBars.get(p1.id)!.at(-1), 'Colosseum · 5:00 left');
  } finally {
    Date.now = oldNow;
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    world.getAllPlayers = oldGetAllPlayers;
    world.getDynamicProperty = oldGetProp;
    (world as any).setDynamicProperty = oldSetProp;
    (world as any).getDynamicPropertyIds = oldIdsProp;
    (world.beforeEvents as any).playerInteractWithBlock = oldBeforeInteract;
    (world.beforeEvents as any).playerBreakBlock = oldBeforeBreak;
    (world.afterEvents as any).playerDimensionChange = oldAfterDim;
    (system.afterEvents as any).scriptEventReceive = oldScriptEvent;
    (world as any).getDimension = oldGetDimension;
    system.runInterval = oldRunInterval;
    system.clearRun = oldClearRun;
    system.runTimeout = oldRunTimeout;
  }
});

test('Casual 1v1 QUEUED checkpoint wait notifies both players via HUD, cancels on timeout with chat + HUD notice, and supports real block tap flow', async () => {
  const oldRunInterval = system.runInterval;
  const oldClearRun = system.clearRun;
  const oldRunTimeout = system.runTimeout;
  const oldGetAllPlayers = world.getAllPlayers;
  const oldGetProp = world.getDynamicProperty;
  const oldSetProp = (world as any).setDynamicProperty;
  const oldIdsProp = (world as any).getDynamicPropertyIds;
  const oldBeforeInteract = (world.beforeEvents as any).playerInteractWithBlock;
  const oldBeforeBreak = (world.beforeEvents as any).playerBreakBlock;
  const oldAfterHitBlock = (world.afterEvents as any).entityHitBlock;
  const oldAfterDim = (world.afterEvents as any).playerDimensionChange;
  const oldScriptEvent = (system.afterEvents as any).scriptEventReceive;
  const oldGetDimension = (world as any).getDimension;

  const intervals: Array<{ fn: () => void; ticks: number }> = [];
  const timeouts = new Map<number, { fn: () => void; ticks: number }>();
  let timeoutId = 0;
  const props = new Map<string, unknown>();
  const actionBars = new Map<string, string[]>();

  system.runInterval = ((fn: () => void, ticks: number) => { intervals.push({ fn, ticks }); return intervals.length; }) as any;
  system.runTimeout = ((fn: () => void, ticks: number) => { const id = ++timeoutId; timeouts.set(id, { fn, ticks }); return id; }) as any;
  system.clearRun = (id: number) => { timeouts.delete(id); };
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];
  (world.beforeEvents as any).playerInteractWithBlock = new TestSignal();
  (world.beforeEvents as any).playerBreakBlock = new TestSignal();
  (world.afterEvents as any).entityHitBlock = new TestSignal();
  (world.afterEvents as any).playerDimensionChange = new TestSignal();
  (system.afterEvents as any).scriptEventReceive = new TestSignal();

  try {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine(storage, escrow, inventory as any, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
    assert.equal(engine.commissionBank('op_seed', { x: -16, y: 64, z: -18 }, { min: { x: -16, y: 64, z: -18 }, max: { x: 16, y: 95, z: 18 } }, 'mock_hash', 'minecraft:overworld').ok, true);
    const bank = new MockBankRuntime();
    bank.maintenance = false;
    const platform: any = {
      engine,
      inventory,
      account: (player: any) => `acc_${player.id}`,
      bank,
      status: () => 'Active',
      isNativePracticeQualified: () => true,
      isNativeCompetitivePolicyQualified: () => true,
    };

    const p1 = new FakeNativePlayer('cas_p1', 'Alice') as any;
    const p2 = new FakeNativePlayer('cas_p2', 'Bob') as any;
    const players = [p1, p2];
    for (const p of players) {
      p.typeId = 'minecraft:player';
      p.location = { x: 180, y: 71, z: 200 }; // Initially inside pit, away from entrance checkpoint
      actionBars.set(p.id, []);
      p.onScreenDisplay = {
        setActionBar: (t: string) => actionBars.get(p.id)!.push(t),
        setTitle: () => {},
      };
      engine.getOrCreateAccount(platform.account(p), p.name);
      inventory.registerPlayer(p);
    }
    (world as any).getAllPlayers = () => players;

    const cpCoord = { x: 100, y: 70, z: 200 };
    (world as any).getDimension = () => ({
      getBlock: (loc: any) => (loc.x === cpCoord.x && loc.y === cpCoord.y && loc.z === cpCoord.z ? { location: cpCoord, dimension: { id: 'minecraft:overworld' }, typeId: 'minecraft:stone', isSolid: true } : undefined),
      runCommand: () => {},
    });

    const zoneConfig: CombatZoneCoordinates = {
      dimension: 'minecraft:overworld',
      plazaSafeBounds: { min: { x: 50, y: 50, z: 150 }, max: { x: 150, y: 120, z: 250 } },
      arenaBounds: { min: { x: 160, y: 50, z: 150 }, max: { x: 220, y: 120, z: 250 } },
      arenaTeamSpawns: {
        team_a: [{ x: 170, y: 71, z: 200 }, { x: 172, y: 71, z: 200 }],
        team_b: [{ x: 200, y: 71, z: 200 }, { x: 202, y: 71, z: 200 }],
      },
      arenaFfaSpawns: Array.from({ length: 8 }, (_, idx) => ({ x: 170 + idx * 4, y: 71, z: 200 })),
      safePlazaSpawn: { x: 100, y: 71, z: 200 },
      arenaSpectatorSpawn: { x: 100, y: 71, z: 200 },
      arenaCheckpoint: cpCoord,
    };

    const resolver = (id: string) => players.find(p => p.id === id || platform.account(p) === id);
    const native = createBedrockCombatEnvironmentPort(resolver);
    installFinancialGameplay(platform);
    const installRes = installCombatAndBountySubsystem(platform, {
      ...productionCombatReadiness(platform),
      zoneConfig,
      recoveryStorage: new MockStoragePort(),
      playerResolver: resolver,
      combatEnvPort: { ...native, isArenaCustodyQualified: () => true },
    });
    assert.equal(installRes.operational, true);

    const finance = financialServices()!;
    const a1 = platform.account(p1);
    const a2 = platform.account(p2);
    const eligible = (id: string) => finance.arena!.practiceEligible!(id, false);
    finance.combat.joinCasualArena(a1, '1v1', readPracticeEntry(p1), finance.gateway.nextSequence(`arena:${a1}`), Date.now(), eligible);
    const res = finance.combat.joinCasualArena(a2, '1v1', readPracticeEntry(p2), finance.gateway.nextSequence(`arena:${a2}`), Date.now(), eligible);
    assert.ok(res.matchId);
    const match = restoreLegacyArena(finance.gateway,res.matchId);
    assert.equal(match.state, 'QUEUED');

    const admitPromise = finance.arena!.admit(match);
    while (queued.length) queued.shift()!();

    // Players in pit see Entrance check clock on HUD and live QUEUED state
    const tick20 = intervals.filter(i => i.ticks === 20).at(-1)!;
    tick20.fn();
    assert.ok(actionBars.get(p1.id)!.at(-1)!.includes('Use checkpoint 100,70,200'));
    assert.ok(actionBars.get(p2.id)!.at(-1)!.includes('Use checkpoint 100,70,200'));
    assert.equal(liveArenaClockSnapshot(match.matchId, Date.now())?.state, 'QUEUED');

    // Fire checkpoint timeout (3600 ticks) -> match cancels cleanly and notifies both players via chat & HUD
    const timeoutEntry = [...timeouts.entries()].find(([, v]) => v.ticks === 3600);
    assert.ok(timeoutEntry);
    timeouts.delete(timeoutEntry[0]);
    timeoutEntry[1].fn();
    await assert.rejects(admitPromise, /timed out/);

    const saved = finance.gateway.read<any>(`arena:match:${res.matchId}`)!;
    assert.equal(saved.state, 'CANCELLED');
    assert.ok(p1.messagesSent.some((m: string) => m.includes('Match cancelled')));
    assert.ok(p2.messagesSent.some((m: string) => m.includes('Match cancelled')));
    assert.ok(actionBars.get(p1.id)!.at(-1)!.includes('Cancelled:'));
    assert.ok(actionBars.get(p2.id)!.at(-1)!.includes('Cancelled:'));
  } finally {
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    world.getAllPlayers = oldGetAllPlayers;
    world.getDynamicProperty = oldGetProp;
    (world as any).setDynamicProperty = oldSetProp;
    (world as any).getDynamicPropertyIds = oldIdsProp;
    (world.beforeEvents as any).playerInteractWithBlock = oldBeforeInteract;
    (world.beforeEvents as any).playerBreakBlock = oldBeforeBreak;
    (world.afterEvents as any).entityHitBlock = oldAfterHitBlock;
    (world.afterEvents as any).playerDimensionChange = oldAfterDim;
    (system.afterEvents as any).scriptEventReceive = oldScriptEvent;
    (world as any).getDimension = oldGetDimension;
    system.runInterval = oldRunInterval;
    system.clearRun = oldClearRun;
    system.runTimeout = oldRunTimeout;
  }
});

test('eight-player FFA selection through joinFfaPractice runs one readiness evaluation per practiceEligible call', () => {
  withInstalledFfaEnv(() => {
    // 1. With single-diag financialPort:
    //    Joins 1..7: 2 practiceEligible (pre-check + in-tx; 0 in reserveReadyArena) + 2 FinancialGateway.ready = 4 per join (28 total, down from 63).
    //    Join 8: 9 practiceEligible (1 pre-check + 1 in-tx + 7 reserveReadyArena) + 2 FinancialGateway.ready = 11 (down from 13). Total = 39 (down from 76).
    const ctx = setupInstalledFfaArena({ useProductionReadiness: false });
    const arena = ctx.finance.arena!;
    const eligible = (id: string) => arena.practiceEligible!(id, true);
    let totalJoinsDiag = 0;
    for (let i = 0; i < 7; i++) {
      const p = ctx.players[i];
      const acc = ctx.platform.account(p);
      ctx.resetDiagCalls();
      const q = ctx.finance.combat.joinFfaPractice(acc, readPracticeEntry(p as any), ctx.finance.gateway.nextSequence(`arena:${acc}`), 1000 + i, eligible);
      assert.equal(ctx.getDiagCalls(), 4);
      totalJoinsDiag += ctx.getDiagCalls();
      assert.equal(q.queued, true);
      assert.equal(q.matchId, undefined);
    }
    ctx.resetDiagCalls();
    const eighth = ctx.players[7];
    const eighthAcc = ctx.platform.account(eighth);
    const eighthSeq = ctx.finance.gateway.nextSequence(`arena:${eighthAcc}`);
    const reserved = ctx.finance.combat.joinFfaPractice(eighthAcc, readPracticeEntry(eighth as any), eighthSeq, 1007, eligible);
    assert.equal(reserved.queued, false);
    assert.ok(reserved.matchId);
    assert.equal(ctx.getDiagCalls(), 11);
    totalJoinsDiag += ctx.getDiagCalls();
    assert.equal(totalJoinsDiag, 39);

    // Same-sequence replay of joinFfaPractice: 1 pre-check + 1 gateway replay = 2 (down from 3).
    ctx.resetDiagCalls();
    const replayedJoin = ctx.finance.combat.joinFfaPractice(eighthAcc, readPracticeEntry(eighth as any), eighthSeq, 1008, eligible);
    assert.deepEqual(replayedJoin, reserved);
    assert.equal(ctx.getDiagCalls(), 2);

    const match = ctx.finance.gateway.read<any>(`arena:match:${reserved.matchId}`);
    assert.equal(match.kind, 'FFA');
    assert.equal(match.mode, 'ffa');
    assert.equal(match.state, 'QUEUED');
    assert.equal(match.participants.length, 8);

    // 2. With productionCombatReadiness: identical 4 per join (1..7), 11 on join 8, 39 total (down from 128; join 8 down from 23 -> 11).
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    const prodCtx = setupInstalledFfaArena({ useProductionReadiness: true });
    const prodArena = prodCtx.finance.arena!;
    const prodEligible = (id: string) => prodArena.practiceEligible!(id, true);
    let prodTotalDiag = 0;
    for (let i = 0; i < 7; i++) {
      const p = prodCtx.players[i];
      const acc = prodCtx.platform.account(p);
      prodCtx.resetDiagCalls();
      const q = prodCtx.finance.combat.joinFfaPractice(acc, readPracticeEntry(p as any), prodCtx.finance.gateway.nextSequence(`arena:${acc}`), 2000 + i, prodEligible);
      assert.equal(prodCtx.getDiagCalls(), 4);
      prodTotalDiag += prodCtx.getDiagCalls();
      assert.equal(q.queued, true);
    }
    prodCtx.resetDiagCalls();
    const p8 = prodCtx.players[7];
    const p8Acc = prodCtx.platform.account(p8);
    const p8Seq = prodCtx.finance.gateway.nextSequence(`arena:${p8Acc}`);
    const prodReserved = prodCtx.finance.combat.joinFfaPractice(p8Acc, readPracticeEntry(p8 as any), p8Seq, 2007, prodEligible);
    assert.equal(prodReserved.queued, false);
    assert.ok(prodReserved.matchId);
    assert.equal(prodCtx.getDiagCalls(), 11);
    prodTotalDiag += prodCtx.getDiagCalls();
    assert.equal(prodTotalDiag, 39);

    prodCtx.resetDiagCalls();
    const prodReplayedJoin = prodCtx.finance.combat.joinFfaPractice(p8Acc, readPracticeEntry(p8 as any), p8Seq, 2008, prodEligible);
    assert.deepEqual(prodReplayedJoin, prodReserved);
    assert.equal(prodCtx.getDiagCalls(), 2);
  });
});

test('host Start now, protected countdown, fail-closed cancellation, eight-player admission, and once-only replay with productionCombatReadiness', async () => {
  const oldNow = Date.now;
  const oldRunInterval = system.runInterval;
  const oldClearRun = system.clearRun;
  const oldRunTimeout = system.runTimeout;
  const oldGetAllPlayers = world.getAllPlayers;
  const oldGetProp = world.getDynamicProperty;
  const oldSetProp = (world as any).setDynamicProperty;
  const oldIdsProp = (world as any).getDynamicPropertyIds;
  const oldBeforeInteract = (world.beforeEvents as any).playerInteractWithBlock;
  const oldBeforeBreak = (world.beforeEvents as any).playerBreakBlock;
  const oldAfterDim = (world.afterEvents as any).playerDimensionChange;
  const oldScriptEvent = (system.afterEvents as any).scriptEventReceive;
  const oldGetDimension = (world as any).getDimension;

  let nowMs = Date.parse('2026-10-26T18:00:00Z');
  Date.now = () => nowMs;
  const intervals: Array<{ fn: () => void; ticks: number }> = [];
  const timeouts: Array<{ id: number; fn: () => void }> = [];
  let timeoutId = 100;
  const props = new Map<string, unknown>();

  system.runInterval = ((fn: () => void, ticks: number) => { intervals.push({ fn, ticks }); return intervals.length; }) as any;
  system.runTimeout = ((fn: () => void) => { const id = ++timeoutId; timeouts.push({ id, fn }); return id; }) as any;
  system.clearRun = (id: number) => { const idx = timeouts.findIndex(t => t.id === id); if (idx >= 0) timeouts.splice(idx, 1); };
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];
  (world.beforeEvents as any).playerInteractWithBlock = new TestSignal();
  (world.beforeEvents as any).playerBreakBlock = new TestSignal();
  (world.afterEvents as any).playerDimensionChange = new TestSignal();
  (system.afterEvents as any).scriptEventReceive = new TestSignal();
  (world as any).getDimension = () => ({
    getBlock: (loc: any) => (loc.y <= 70 ? { isAir: false, isSolid: true, typeId: 'minecraft:stone' } : { isAir: true, isSolid: false, typeId: 'minecraft:air' }),
    runCommand: () => {},
  });

  try {
    const ctx = setupInstalledFfaArena({ useProductionReadiness: true });
    for (const p of ctx.players as any[]) {
      p.teleport = (loc: any, opts?: any) => { p.teleports.push({ location: loc, dimension: opts?.dimension }); p.location = { ...loc }; };
      p.onScreenDisplay = { setActionBar: () => {}, setTitle: () => {} };
    }
    const eligible = (id: string) => ctx.finance.arena!.practiceEligible!(id, true);
    const accounts = ctx.players.map(p => ctx.platform.account(p));

    // 1. Host Start now with 7 FFA players + once-only replay
    for (let i = 0; i < 7; i++) {
      nowMs += 1;
      ctx.finance.combat.joinFfaPractice(accounts[i], readPracticeEntry(ctx.players[i] as any), ctx.finance.gateway.nextSequence(`arena:${accounts[i]}`), nowMs, eligible);
    }
    nowMs += 10;
    const lobby = ctx.finance.combat.arenaLobby(nowMs)!;
    assert.equal(lobby.joined.length, 7);
    const expected = {
      generation: lobby.generation,
      kind: 'FFA' as const,
      mode: 'ffa' as const,
      stake: null,
      host: accounts[0],
      roster: accounts.slice(0, 7),
    };
    const startSeq = ctx.finance.gateway.nextSequence(`arena_start:${accounts[0]}`);
    nowMs += 10;
    ctx.resetDiagCalls();
    const started = ctx.finance.combat.startArenaLobby(accounts[0], expected, startSeq, nowMs, eligible);
    assert.equal(started.started, true);
    // 7 practiceEligible (1 each) + 2 FinancialGateway.ready = 9 (down from 17).
    assert.equal(ctx.getDiagCalls(), 9);
    assert.equal(ctx.finance.combat.arenaLobby(nowMs), undefined);

    // Once-only replay returns exact receipt with 1 getDiagnostics() (down from 2) and 0 extra matches
    ctx.resetDiagCalls();
    const replayed = ctx.finance.combat.startArenaLobby(accounts[0], expected, startSeq, nowMs + 1, eligible);
    assert.deepEqual(replayed, started);
    assert.equal(ctx.getDiagCalls(), 1);
    assert.equal(ctx.finance.combat.matches().length, 1);

    // 2. Protected countdown fails closed when native practice custody drops mid-countdown
    const startedMatch = restoreLegacyArena(ctx.finance.gateway,started.matchId);
    assert.equal(startedMatch.admissionClosesAt, nowMs + 30_000);
    const failAdmit = ctx.finance.arena!.admit(startedMatch);
    await Promise.resolve();
    ctx.setNativePractice(false);
    ctx.resetDiagCalls();
    assert.equal(ctx.finance.arena!.practiceQualified, false);
    assert.equal(ctx.getDiagCalls(), 0);
    for (let step = 0; step < 3; step++) {
      for (const t of timeouts.splice(0)) t.fn();
      await Promise.resolve();
    }
    await assert.rejects(failAdmit, /readiness changed|Practice preparation failed/);
    ctx.setNativePractice(true);
    const cancelled = ctx.finance.gateway.read<any>(`arena:match:${started.matchId}`)!;
    assert.equal(cancelled.state, 'CANCELLED');
    for (const acc of accounts.slice(0, 7)) {
      if (ctx.finance.combat.isPracticeReturnPending(acc)) {
        ctx.finance.combat.acknowledgePracticeReturn(acc, started.matchId, 1, nowMs + 30, () => {});
      }
      ctx.finance.combat.acknowledgeArenaSpawnCleanup(started.matchId, acc, nowMs + 31);
    }
    assert.equal(ctx.finance.combat.arenaBusy(), false);

    // 3. Eight-player admission + protected countdown through STAGING -> ACTIVE
    nowMs += 1000;
    for (const p of ctx.players as any[]) {
      p.location = { x: 100, y: 71, z: 200 };
    }
    ctx.resetDiagCalls();
    let eighthMatchId = '';
    for (let i = 0; i < 8; i++) {
      nowMs += 1;
      const q = ctx.finance.combat.joinFfaPractice(accounts[i], readPracticeEntry(ctx.players[i] as any), ctx.finance.gateway.nextSequence(`arena:${accounts[i]}`), nowMs, eligible);
      if (q.matchId) eighthMatchId = q.matchId;
    }
    // 7*4 + 11 = 39 (down from 128)
    assert.equal(ctx.getDiagCalls(), 39);
    const match8 = restoreLegacyArena(ctx.finance.gateway,eighthMatchId!);
    assert.equal(match8.participants.length, 8);

    ctx.resetDiagCalls();
    const admit8 = ctx.finance.arena!.admit(match8);
    // Pump 10 ticks to launch & finish all 8 prepare() jobs while still inside countdown (< 30s)
    for (let step = 0; step < 10; step++) {
      await Promise.resolve();
      for (const t of timeouts.splice(0)) t.fn();
      await Promise.resolve();
    }
    assert.equal(liveArenaClockSnapshot(eighthMatchId, nowMs)?.state, 'STAGING');
    // Advance past 30s countdown to enter ACTIVE
    nowMs += 30_000;
    for (let step = 0; step < 4; step++) {
      for (const t of timeouts.splice(0)) t.fn();
      await Promise.resolve();
    }
    await admit8;
    const activeMatch8 = ctx.finance.gateway.read<any>(`arena:match:${eighthMatchId}`)!;
    assert.equal(activeMatch8.state, 'ACTIVE');
    assert.equal(activeMatch8.participants.length, 8);
    // 1 admit gate + 11 countdown loop ticks + 8 * (2 practiceEligible + 1 post-activate valid + 3 tx * 2) + 1 savePracticeState(staging) * 2 + 1 savePracticeState(active) * 2 + 1 syncCivicArenaLease = 89.
    assert.equal(ctx.getDiagCalls(), 89);

    // 1s HUD tick does not call matches()
    let matchesCalls = 0;
    const origMatches = ctx.finance.combat.matches.bind(ctx.finance.combat);
    ctx.finance.combat.matches = () => { matchesCalls++; return origMatches(); };
    const tick20 = intervals.filter(i => i.ticks === 20).at(-1)!;
    tick20.fn();
    assert.equal(matchesCalls, 0);
  } finally {
    Date.now = oldNow;
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    world.getAllPlayers = oldGetAllPlayers;
    world.getDynamicProperty = oldGetProp;
    (world as any).setDynamicProperty = oldSetProp;
    (world as any).getDynamicPropertyIds = oldIdsProp;
    (world.beforeEvents as any).playerInteractWithBlock = oldBeforeInteract;
    (world.beforeEvents as any).playerBreakBlock = oldBeforeBreak;
    (world.afterEvents as any).playerDimensionChange = oldAfterDim;
    (system.afterEvents as any).scriptEventReceive = oldScriptEvent;
    (world as any).getDimension = oldGetDimension;
    system.runInterval = oldRunInterval;
    system.clearRun = oldClearRun;
    system.runTimeout = oldRunTimeout;
  }
});

// Patch 08: empty-town fast path for the 20-tick combat heartbeat.
function withCombatHeartbeat(fn: (ctx: ReturnType<typeof setupInstalledFfaArena>, heartbeat: () => void, setEmpty: (empty: boolean) => void) => void): void {
  const saved = {
    now: Date.now, interval: system.runInterval, clearRun: system.clearRun, timeout: system.runTimeout, players: world.getAllPlayers,
    get: world.getDynamicProperty, set: (world as any).setDynamicProperty, ids: (world as any).getDynamicPropertyIds,
    interact: (world.beforeEvents as any).playerInteractWithBlock, breakBlock: (world.beforeEvents as any).playerBreakBlock,
    dim: (world.afterEvents as any).playerDimensionChange, script: (system.afterEvents as any).scriptEventReceive, dimension: (world as any).getDimension,
  };
  const intervals: Array<{ fn: () => void; ticks: number }> = [];
  const props = new Map<string, unknown>();
  Date.now = () => 1_000_000;
  system.runInterval = ((fn: () => void, ticks: number) => { intervals.push({ fn, ticks }); return intervals.length; }) as any;
  system.runTimeout = (() => 1) as any;
  system.clearRun = () => {};
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];
  (world.beforeEvents as any).playerInteractWithBlock = new TestSignal();
  (world.beforeEvents as any).playerBreakBlock = new TestSignal();
  (world.afterEvents as any).playerDimensionChange = new TestSignal();
  (system.afterEvents as any).scriptEventReceive = new TestSignal();
  (world as any).getDimension = () => ({ getBlock: () => ({ isAir: true, isSolid: false, typeId: 'minecraft:air' }), runCommand: () => {} });
  try {
    const ctx = setupInstalledFfaArena({ useProductionReadiness: false });
    const heartbeat = intervals.find(i => i.ticks === 20 && /emptyTownIdle/.test(String(i.fn)));
    assert.ok(heartbeat, 'combat 20-tick heartbeat installed');
    const players = ctx.players;
    fn(ctx, heartbeat!.fn, empty => { (world as any).getAllPlayers = () => (empty ? [] : players); });
  } finally {
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    Date.now = saved.now; system.runInterval = saved.interval; system.clearRun = saved.clearRun; system.runTimeout = saved.timeout;
    world.getAllPlayers = saved.players; world.getDynamicProperty = saved.get; (world as any).setDynamicProperty = saved.set;
    (world as any).getDynamicPropertyIds = saved.ids; (world.beforeEvents as any).playerInteractWithBlock = saved.interact;
    (world.beforeEvents as any).playerBreakBlock = saved.breakBlock; (world.afterEvents as any).playerDimensionChange = saved.dim;
    (system.afterEvents as any).scriptEventReceive = saved.script; (world as any).getDimension = saved.dimension;
  }
}

test('combat heartbeat: an empty town with nothing in flight runs no readiness audit; a joining player restores the full pass', () => {
  withCombatHeartbeat((ctx, heartbeat, setEmpty) => {
    ctx.resetDiagCalls(); heartbeat();
    const populated = ctx.getDiagCalls();
    assert.ok(populated > 0, 'an occupied town still audits each pass');
    setEmpty(true);
    ctx.resetDiagCalls(); heartbeat(); heartbeat(); heartbeat();
    assert.equal(ctx.getDiagCalls(), 0, 'empty idle town: no readiness audit');
    setEmpty(false);
    ctx.resetDiagCalls(); heartbeat();
    assert.equal(ctx.getDiagCalls(), populated, 'first pass after a join is the full pass');
  });
});

test('combat heartbeat: an empty town still runs the full pass while a combat tag or arena work is in flight', () => {
  withCombatHeartbeat((ctx, heartbeat, setEmpty) => {
    setEmpty(true);
    const runtime = getCombatRuntime();
    runtime.applyCombatTag(ctx.players[0].id, ctx.players[1].id, Date.now());
    ctx.resetDiagCalls(); heartbeat();
    assert.ok(ctx.getDiagCalls() > 0, 'an unexpired combat tag keeps the full pass (tag expiry runs there)');
    Date.now = () => 1_000_000 + 10 * 60_000;
    heartbeat();
    assert.equal(runtime.isQuiescent(), true, 'the full pass expired the tag');
    ctx.resetDiagCalls(); heartbeat();
    assert.equal(ctx.getDiagCalls(), 0, 'then the empty town goes idle');
    const busy = ctx.finance.combat.arenaBusy.bind(ctx.finance.combat);
    ctx.finance.combat.arenaBusy = () => true;
    ctx.resetDiagCalls(); heartbeat();
    assert.ok(ctx.getDiagCalls() > 0, 'a reservation, match, cleanup or practice return keeps the full pass');
    ctx.finance.combat.arenaBusy = busy;
  });
});

test('combat heartbeat: a ledger that turns unhealthy while the town is empty is audited on the first pass after a join', () => {
  withCombatHeartbeat((ctx, heartbeat, setEmpty) => {
    setEmpty(true); heartbeat();
    ctx.setDiagHealthy(false);
    heartbeat();
    assert.equal(isCombatSubsystemOperational(), false);
    setEmpty(false);
    ctx.resetDiagCalls(); heartbeat();
    assert.ok(ctx.getDiagCalls() > 0, 'the joining pass audits and records the unhealthy ledger');
    ctx.setDiagHealthy(true);
  });
});
