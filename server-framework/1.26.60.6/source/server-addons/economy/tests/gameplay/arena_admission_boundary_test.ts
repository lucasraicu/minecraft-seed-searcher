/**
 * Arena Admission Boundary & Truthful Native Qualification Tests
 *
 * Verifies:
 * 1. Production startup lacks hardcoded unsurveyed coordinates.
 * 2. Truthful native readiness: arenaPort.qualified remains false in production
 *    even when bank maintenance is off (no nativeCustody=true from maintenance).
 * 3. Unified truthful admission: eligible() calls real equipment admission preflight
 *    so stakes are never debited before known failure.
 * 4. Staged failure after legitimate reservation: durable cancellation & 100% refund
 *    via financial integration (settleArena) rather than pretend thrown staging refunds.
 * 5. Commissioned bank zone preserves PLAZA_SAFE behavior even when arena is unavailable.
 * 6. Distinct entity/account ID mapping and fail-closed defaults.
 */

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  world,
  system,
  MockPlayer,
  createMockPlatform,
  ActionFormData,
  ModalFormData,
} from "./mock_minecraft.js";
import {
  installCombatAndBountySubsystem,
  resetCombatSubsystemForTesting,
  evaluateCombatReadiness,
  isCombatSubsystemOperational,
  loadCommissionedZoneConfig,
  saveCommissionedZoneConfig,
  getCombatRuntime,
  type CombatZoneCoordinates,
  type CombatSubsystemDependencies,
} from "../../src/gameplay/combat_integration.js";
import {
  installFinancialGameplay,
  resetFinancialGameplayForTesting,
  handleFinancialCommand,
  financialServices,
  isBountyCombatAllowed,
  type ArenaAdmissionPort,
} from "../../src/gameplay/financial_gameplay.js";
import { EconomyEngine } from "../../src/core/engine.js";
import { MockStoragePort, MockEscrowPort, MockInventoryPort } from "../core/mock_ports.js";
import { createMatch } from "../../src/core/colosseum_engine.js";
import { BANK_CARD_OWNER_PROPERTY } from "../../src/gameplay/bank_access.js";
import {CombatEffects} from '../../src/core/combat_effects.js';

const TEST_TIMESTAMP = Date.parse("2026-10-26T18:00:00Z");
const originalNow = Date.now;
const originalGetAllPlayers = world.getAllPlayers;
const originalRunInterval = system.runInterval;

class TestSignal {
  listeners: Array<(event: any) => void> = [];
  subscribe(fn: (event: any) => void) {
    this.listeners.push(fn);
    return fn;
  }
  unsubscribe(fn: (event: any) => void) {
    this.listeners = this.listeners.filter((f) => f !== fn);
  }
  emit(event: any) {
    for (const fn of [...this.listeners]) fn(event);
  }
}

beforeEach(() => {
  const properties = new Map<string, unknown>();
  (world as any).getDynamicProperty = (key: string) => properties.get(key);
  (world as any).setDynamicProperty = (key: string, value: unknown) => { if(value===undefined)properties.delete(key);else properties.set(key,value); };
  Date.now = () => TEST_TIMESTAMP;
  resetCombatSubsystemForTesting();
  resetFinancialGameplayForTesting();
  (world.beforeEvents as any).entityHurt = new TestSignal();
  (world.beforeEvents as any).effectAdd = new TestSignal();
  (world.beforeEvents as any).itemUse = new TestSignal();
  (world.afterEvents as any).entityHitEntity=new TestSignal();
  (world.afterEvents as any).entityHurt=new TestSignal();
  (world.afterEvents as any).entityDie=new TestSignal();
  (world.afterEvents as any).playerLeave = new TestSignal();
  (world.afterEvents as any).playerSpawn = new TestSignal();
  system.runInterval = (() => 0) as any;
  saveCommissionedZoneConfig(undefined);
});

afterEach(() => {
  resetCombatSubsystemForTesting();
  resetFinancialGameplayForTesting();
  Date.now = originalNow;
  world.getAllPlayers = originalGetAllPlayers;
  system.runInterval = originalRunInterval;
  saveCommissionedZoneConfig(undefined);
});

interface ArenaTestFixture {
  platform: any;
  engine: EconomyEngine<any>;
  storage: MockStoragePort;
  inventory: MockInventoryPort;
  player1: MockPlayer;
  player2: MockPlayer;
  account1: string;
  account2: string;
}

function createArenaFixture(): ArenaTestFixture {
  const { platform } = createMockPlatform();
  platform.bank.maintenance = false;

  const storage = new MockStoragePort();
  const inventory = new MockInventoryPort();
  const escrow = new MockEscrowPort();
  const engine = new EconomyEngine(storage, escrow, inventory, { storageBackend: "cow" });
  assert.equal(engine.initialize().ok, true);
  engine.getBankCommission = () => ({ commissioned: platform.bank.commissioned,dimension:platform.bank.state.dimension,bounds:platform.bank.state.bounds } as any);
  platform.engine = engine as any;

  // Distinct entity IDs vs account IDs
  const player1 = new MockPlayer("entity_p1", "Alice");
  const player2 = new MockPlayer("entity_p2", "Bob");
  const account1 = "acc_alice";
  const account2 = "acc_bob";

  platform.account = (p: any) => (p.id === player1.id ? account1 : account2);

  // Fund accounts with coins
  inventory.getOrCreateInventory(account1).diamonds = 50;
  inventory.getOrCreateInventory(account2).diamonds = 50;
  assert.equal(engine.deposit(account1, 50).ok, true);
  assert.equal(engine.deposit(account2, 50).ok, true);
  engine.activateBankCard(account1);
  engine.activateBankCard(account2);

  const cardFor = (acc: string) => ({
    container: {
      size: 1,
      getItem: () => ({
        typeId: "economy:bank_card",
        getDynamicProperty: (k: string) => (k === BANK_CARD_OWNER_PROPERTY ? acc : undefined),
      }),
    },
  });

  player1.getComponent = ((id: string) => (id === "minecraft:inventory" ? cardFor(account1) : undefined)) as any;
  player2.getComponent = ((id: string) => (id === "minecraft:inventory" ? cardFor(account2) : undefined)) as any;

  world.getAllPlayers = () => [player1, player2] as any;
  return { platform, engine, storage, inventory, player1, player2, account1, account2 };
}

const VALID_COMMISSIONED_ZONE: CombatZoneCoordinates = Object.freeze({
  dimension: "minecraft:overworld",
  plazaSafeBounds: { min: { x: 100, y: 60, z: 400 }, max: { x: 200, y: 100, z: 500 } },
  arenaBounds: { min: { x: 210, y: 60, z: 400 }, max: { x: 300, y: 100, z: 500 } },
  safePlazaSpawn: { x: 150, y: 70, z: 450 },
  arenaSpectatorSpawn: { x: 150, y: 70, z: 450 },
  combatTagDurationMs: 10_000,
  ggDurationMs: 6_000,
  maxMatchDurationMs: 300_000,
});

test("Finding 2: Commissioned zone config round-trips via persisted registration", () => {
  assert.equal(loadCommissionedZoneConfig(), undefined);

  saveCommissionedZoneConfig(VALID_COMMISSIONED_ZONE);
  const loaded = loadCommissionedZoneConfig();
  assert.ok(loaded);
  assert.equal(loaded?.dimension, "minecraft:overworld");
  assert.deepEqual(loaded?.safePlazaSpawn, { x: 150, y: 70, z: 450 });

  saveCommissionedZoneConfig(undefined);
  assert.equal(loadCommissionedZoneConfig(), undefined);
});

test("Finding 2: Startup without commissioned zone fails closed and never enables sample bounds by default", () => {
  const f = createArenaFixture();
  installFinancialGameplay(f.platform);

  // Without commissioned zone, subsystem is uncommissioned
  const result = installCombatAndBountySubsystem(f.platform, {
    financialPort: { isQualified: true },
    nativeCustodyPort: { isQualified: false },
  });

  assert.equal(result.operational, false);
  assert.equal(result.readiness.zoneCommissioned, false);
  assert.equal(result.readiness.nativeCustodyQualified, false);

  const runtime = getCombatRuntime();
  // Fixed unsurveyed coordinates (100, 71, 200) are NOT plaza safe by default
  assert.equal(runtime.classifyZone({ x: 100, y: 71, z: 200 }, "minecraft:overworld"), "WILDERNESS");
  assert.equal(runtime.classifyZone({ x: 190, y: 85, z: 200 }, "minecraft:overworld"), "WILDERNESS");
});

test("Finding 2: Native custody does NOT qualify from bank.isMaintenance() === false", () => {
  const f = createArenaFixture();
  f.platform.bank.maintenance = false;

  const readiness = evaluateCombatReadiness(f.platform, {
    zoneConfig: VALID_COMMISSIONED_ZONE,
    financialPort: { isQualified: true },
    // nativeCustodyPort absent or false
  });

  assert.equal(readiness.bankMaintenance, false);
  assert.equal(readiness.nativeCustodyQualified, false);
  assert.ok(readiness.blockers.some(b => b.includes("NATIVE_CUSTODY_NOT_QUALIFIED")));
});

for(const scenario of ['late_join','withdraw_before_start','unacknowledged','full_roster'] as const)test(`FFA native-shaped admission: ${scenario}, one fixed deadline and no fictitious death or prize`,async()=>{
  const f=createArenaFixture(),third=new MockPlayer('entity_p3','Carol'),account3='acc_carol',players=[f.player1,f.player2,third],accounts=[f.account1,f.account2,account3];
  f.engine.getOrCreateAccount(account3,'Carol');
  if(scenario==='full_roster')for(let i=4;i<=8;i++){players.push(new MockPlayer(`entity_p${i}`,`Fighter${i}`));accounts.push(`acc_fighter${i}`);f.engine.getOrCreateAccount(accounts.at(-1)!,`Fighter${i}`);}
  f.platform.account=(player:any)=>accounts[players.indexOf(player)];world.getAllPlayers=()=>players as any;
  for(const player of players){player.location={...VALID_COMMISSIONED_ZONE.safePlazaSpawn};const inventory=player.getComponent.bind(player);
    player.getComponent=((id:string)=>id==='minecraft:health'?{currentValue:13,effectiveMax:20}:id==='minecraft:player.hunger'?{currentValue:15,effectiveMax:20}:id==='minecraft:player.saturation'?{currentValue:4,effectiveMax:20}:inventory(id)) as any;
  }
  f.platform.isNativePracticeQualified=()=>true;
  installFinancialGameplay(f.platform);
  let now=TEST_TIMESTAMP,serial=0;const armedAt:number[]=[];Date.now=()=>now;
  const scheduled=new Map<number,()=>void>(),originalTimeout=system.runTimeout,originalRun=system.run;
  system.runTimeout=((callback:()=>void)=>{scheduled.set(++serial,callback);return serial;}) as any;
  system.run=((callback:()=>void)=>{scheduled.set(++serial,callback);return serial;}) as any;
  const resolve=(id:string)=>players.find((p,index)=>p.id===id||accounts[index]===id),announcements:Array<{time:number;players:string[]}>=[],armed:string[]=[],cleanup:string[]=[],teleports:string[]=[];
  const checkpoint={prepare:async()=>{},activate:async()=>{},countdown:async()=>{},finish:(_match:string,ids:readonly string[])=>{cleanup.push(...ids);},
    announceFight:(fighters:readonly {id:string}[])=>{announcements.push({time:now,players:fighters.map(p=>p.id)});},
    atEntrance:(player:any)=>player.location.x===VALID_COMMISSIONED_ZONE.safePlazaSpawn.x,
    preparePractice:async(_match:string,player:any,valid:()=>boolean)=>{assert.equal(valid(),true);armed.push(player.id);armedAt.push(now);},
    activatePractice:async(_match:string,player:any,valid:()=>boolean)=>{if(scenario==='unacknowledged'&&player===f.player2)throw Error('Native activation acknowledgement unavailable');assert.equal(valid(),true);},
    practiceCountdown:()=>{},withdraw:()=>{}};
  const env:any={getPlayerPosition:(id:string)=>{const player=resolve(id);return player&&{location:player.location,dimension:player.dimension.id};},isSafeArenaSpawn:()=>true,
    teleportPlayer:(id:string,location:any)=>{teleports.push(id);resolve(id)!.location={...location};},getPlayerHealth:()=>({currentValue:13,effectiveMax:20}),isArenaCustodyQualified:()=>true,
    applyEffect:()=>{},removeEffect:()=>{},broadcastMessage:()=>{},sendMessage:()=>{},playSound:()=>{},restoreHealthAndSaturation:()=>{}};
  try{
    installCombatAndBountySubsystem(f.platform,{recoveryStorage:new MockStoragePort(),zoneConfig:{...VALID_COMMISSIONED_ZONE,
      arenaTeamSpawns:{team_a:[{x:220,y:70,z:410},{x:225,y:70,z:410}],team_b:[{x:240,y:70,z:410},{x:245,y:70,z:410}]},
      arenaFfaSpawns:Array.from({length:8},(_,i)=>({x:220+i*5,y:70,z:420}))},financialPort:{isQualified:true},nativeCustodyPort:{isQualified:true},combatEnvPort:env,
      arenaCheckpointService:checkpoint,playerResolver:resolve as any});
    const state=financialServices()!,port=state.arena!,entry={health:13,maxHealth:20,hunger:15,saturation:4};assert.equal(port.practiceQualified,true);
    f.platform.isNativePracticeQualified=()=>false;assert.equal(port.practiceQualified,false,'Ranked qualification cannot open free modes');f.platform.isNativePracticeQualified=()=>true;
    state.combat.joinFfaPractice(f.account1,entry,1,now,()=>true);const id=state.combat.joinFfaPractice(f.account2,entry,1,now,()=>true).matchId!,round=state.combat.matches()[0],deadline=round.admissionClosesAt!;
    if(scenario==='full_roster')for(const account of accounts.slice(2))assert.equal(state.combat.joinFfaPractice(account,entry,1,now,()=>true).matchId,id);
    const pending=port.admit(round);let joined=false,withdrew=false;
    for(let tick=0;tick<610;tick++){
      for(let step=0;step<12;step++)await Promise.resolve();
      if(scenario==='late_join'&&!joined&&now>=TEST_TIMESTAMP+10000){joined=true;assert.equal(state.combat.joinFfaPractice(account3,entry,1,now,()=>true).matchId,id);void port.admit(state.combat.matches()[0]);}
      if(scenario==='withdraw_before_start'&&!withdrew&&now>=TEST_TIMESTAMP+10000){withdrew=true;port.withdrawPractice!(f.account2);}
      if(now<deadline)assert.equal(announcements.length,0,'No Fight before the original 30-second deadline');
      now+=50;const callbacks=[...scheduled.values()];scheduled.clear();for(const callback of callbacks)callback();
    }
    await pending;
    const saved=state.gateway.read<any>(`arena:match:${id}`);assert.equal(f.engine.getAccount(f.account1)!.coins,500);assert.equal(state.combat.profile(f.account1).arenaWins,0);assert.equal(state.gateway.read<any>(`combat:life:${f.account1}`).dead,false);
    if(scenario==='late_join'||scenario==='full_roster'){
      const count=scenario==='full_roster'?8:3;
      assert.equal(saved.state,'ACTIVE');assert.equal(saved.admissionClosesAt,deadline);assert.equal(saved.participants.length,count);assert.equal(announcements.length,1);
      assert.equal(announcements[0].time,deadline);assert.equal(announcements[0].players.length,count);assert.equal(armed.length,count);assert.equal(teleports.length,count);
      if(scenario==='full_roster'){assert.equal(new Set(armedAt).size,8,'Spread all eight native preparations across separate ticks');assert.ok(Math.max(...armedAt)<deadline);} 
    }else{assert.equal(saved.state,'CANCELLED');assert.equal(saved.outcome,'DRAW','Cancellation uses the existing no-winner sentinel, without recording a rated draw');assert.ok(saved.settlement.playerSettlements.every((p:any)=>p.payout===0&&p.ratingDelta===0));assert.equal(announcements.length,0);assert.ok(cleanup.length>=2);}
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  }finally{system.runTimeout=originalTimeout;system.run=originalRun;}
});

test("Finding 2: Chat commands truthfully report service unavailable when native custody is unproved", async () => {
  const f = createArenaFixture();
  installFinancialGameplay(f.platform);
  installCombatAndBountySubsystem(f.platform, {
    zoneConfig: VALID_COMMISSIONED_ZONE,
    financialPort: { isQualified: true },
    nativeCustodyPort: { isQualified: false }, // Unqualified in production
  });

  f.player1.messagesSent = [];
  const handled = await handleFinancialCommand(f.player1 as any, "!arena");
  assert.equal(handled, true);
  assert.ok(
    f.player1.messagesSent.some(m =>
      m.includes("native death, gravestone and respawn protection not qualified")
    )
  );
});
test('safe practice exit stays available without a Bank Card and during bank maintenance',async()=>{
 const f=createArenaFixture();installFinancialGameplay(f.platform);const state=financialServices()!,entry={health:13,maxHealth:20,hunger:15,saturation:4};
 state.combat.joinCasualArena(f.account1,'1v1',entry,1,TEST_TIMESTAMP,()=>true);const id=state.combat.joinCasualArena(f.account2,'1v1',entry,1,TEST_TIMESTAMP,()=>true).matchId!;
 state.combat.activateArenaAdmission(id,TEST_TIMESTAMP);let exits=0;
 state.arena={qualified:false,eligible:()=>false,admit:()=>{},withdrawPractice:account=>{exits++;state.combat.withdrawPractice(account,1,TEST_TIMESTAMP+1);}};
 f.platform.bank.maintenance=true;f.player1.getComponent=(()=>undefined) as any;
 assert.equal(await handleFinancialCommand(f.player1 as any,'!leavepractice'),true);assert.equal(exits,1);assert.equal(state.combat.isPracticeReturnPending(f.account1),true);
 assert.equal(state.gateway.read<any>(`combat:life:${f.account1}`).dead,false);assert.ok(f.player1.messagesSent.some(m=>m.includes('Participation ended')));
});

test("Finding 2: eligible() preflights real equipment admission to prevent debit before failure", async () => {
  const f = createArenaFixture();
  installFinancialGameplay(f.platform);

  let isPlayerQualified = false;
  const mockEnv: any = {
    teleportPlayer: () => {},
    restoreHealthAndSaturation: () => {},
    applyEffect: () => {},
    removeEffect: () => {},
    setOnFire: () => {},
    applyKnockback: () => {},
    broadcastMessage: () => {},
    sendMessage: () => {},
    playSound: () => {},
    getPlayerHealth: () => ({ currentValue: 20, effectiveMax: 20 }),
    getArmorDurability: () => ({ playerId: "entity_p1", timestamp: TEST_TIMESTAMP, pieces: [] }),
    setArmorDurability: () => {},
    isArenaCustodyQualified: () => isPlayerQualified,
  };

  const installResult = installCombatAndBountySubsystem(f.platform, {
    recoveryStorage: new MockStoragePort(),
    zoneConfig: VALID_COMMISSIONED_ZONE,
    financialPort: { isQualified: true },
    nativeCustodyPort: { isQualified: true },
    combatEnvPort: mockEnv,
    arenaCheckpointService:{prepare:async()=>{},activate:async()=>{},countdown:async()=>{},announceFight:()=>{},finish:()=>{}},
    playerResolver: (id: string) => (id === "entity_p1" || id === "acc_alice" ? (f.player1 as any) : (f.player2 as any)),
  });

  assert.equal(installResult.operational, true);
  const finState = financialServices()!;
  const arenaPort = finState.arena!;

  // When player fails admission preflight (equipment/custody not qualified)
  isPlayerQualified = false;
  assert.equal(arenaPort.eligible(f.account1), false);

  // joinArena MUST throw/reject and NOT debit coins!
  const coinsBefore = f.engine.getAccount(f.account1)!.coins;
  assert.throws(
    () => finState.combat.joinArena(f.account1, "1v1", 10, 1, TEST_TIMESTAMP, id => arenaPort.eligible(id)),
    /Arena admission unavailable/
  );
  assert.equal(f.engine.getAccount(f.account1)!.coins, coinsBefore);

  // When player passes admission preflight
  isPlayerQualified = true;
  assert.equal(arenaPort.eligible(f.account1), true);

  const queued = finState.combat.joinArena(f.account1, "1v1", 10, 1, TEST_TIMESTAMP, id => arenaPort.eligible(id));
  assert.equal(queued.queued, true);
  assert.equal(f.engine.getAccount(f.account1)!.coins, coinsBefore - 10);
});

for(const failureCase of ['equipment','disconnect'] as const)test(`Preparation ${failureCase} failure commits cancellation and full refunds without rated results`,async()=>{
  const f = createArenaFixture();
  installFinancialGameplay(f.platform);

  let allowStagingCapture = true;
  const mockEnv: any = {
    teleportPlayer: () => {},
    restoreHealthAndSaturation: () => {},
    applyEffect: () => {},
    removeEffect: () => {},
    setOnFire: () => {},
    applyKnockback: () => {},
    broadcastMessage: () => {},
    sendMessage: () => {},
    playSound: () => {},
    getPlayerHealth: () => ({ currentValue: 20, effectiveMax: 20 }),
    getArmorDurability: (id: string) => {
      if (!allowStagingCapture) throw new Error("Equipment capture hardware fault");
      return { playerId: id, timestamp: TEST_TIMESTAMP, pieces: [] };
    },
    setArmorDurability: () => {},
    isArenaCustodyQualified: () => allowStagingCapture,
  };

  installCombatAndBountySubsystem(f.platform, {
    recoveryStorage: new MockStoragePort(),
    zoneConfig: VALID_COMMISSIONED_ZONE,
    financialPort: { isQualified: true },
    nativeCustodyPort: { isQualified: true },
    combatEnvPort: mockEnv,
    arenaCheckpointService:{prepare:async()=>{if(failureCase==='disconnect'){getCombatRuntime().handlePlayerDisconnect(f.player1.id,TEST_TIMESTAMP+1);throw Error('participant left');}},activate:async()=>{},countdown:async()=>{},announceFight:()=>{},finish:()=>{}},
    playerResolver: (id: string) => (id === "entity_p1" || id === "acc_alice" ? (f.player1 as any) : (f.player2 as any)),
  });

  const finState = financialServices()!;
  const arenaPort = finState.arena!;

  const p1Coins = f.engine.getAccount(f.account1)!.coins;
  const p2Coins = f.engine.getAccount(f.account2)!.coins;

  // 1. Both players queue and stakes are reserved
  const q1 = finState.combat.joinArena(f.account1, "1v1", 10, 1, TEST_TIMESTAMP, id => arenaPort.eligible(id));
  assert.equal(q1.queued, true);

  const q2 = finState.combat.joinArena(f.account2, "1v1", 10, 1, TEST_TIMESTAMP, id => arenaPort.eligible(id));
  assert.ok(q2.matchId);

  // Both accounts debited 10 coins into match escrow
  assert.equal(f.engine.getAccount(f.account1)!.coins, p1Coins - 10);
  assert.equal(f.engine.getAccount(f.account2)!.coins, p2Coins - 10);

  const match = finState.combat.matches().find(m => m.matchId === q2.matchId)!;
  assert.ok(match);

  // 2. Staging fails due to unexpected hardware/gear fault
  allowStagingCapture = failureCase!=='equipment';

  await assert.rejects(
    async () => arenaPort.admit(match),
    failureCase==='equipment'?/custody|qualification|qualified/i:/participant left/i
  );

  // 3. Guaranteed Durable Cancellation & 100% Refund
  // The match was cancelled and settled via financialServices()?.combat.settleArena
  assert.equal(f.engine.getAccount(f.account1)!.coins, p1Coins);
  assert.equal(f.engine.getAccount(f.account2)!.coins, p2Coins);

  for(const account of [f.account1,f.account2]){const profile=finState.combat.profile(account);assert.deepEqual([profile.arenaWins,profile.arenaLosses,profile.arenaDraws],[0,0,0]);}
  // Profile arenaMatch pointer cleared
  assert.equal(finState.combat.profile(f.account1).arenaMatch, undefined);
  assert.equal(finState.combat.profile(f.account2).arenaMatch, undefined);
});

test("Finding 2: Commissioned bank zone retains PLAZA_SAFE protection even when arena is uncommissioned", () => {
  const f = createArenaFixture();
  installFinancialGameplay(f.platform);

  // Bank placed at (182, 64, 487)
  const bankBounds = {
    min: { x: 166, y: 64, z: 469 },
    max: { x: 198, y: 95, z: 505 },
  };
  f.platform.bank.state = {
    cx: 182,
    cz: 487,
    origin: { x: 166, y: 64, z: 469 },
    dimension: "minecraft:overworld",
    bounds: bankBounds,
  };
  f.platform.bank.commissioned = true;

  // Subsystem initialized without commissioned arena (uncommissioned)
  installCombatAndBountySubsystem(f.platform, {
    financialPort: { isQualified: true },
    nativeCustodyPort: { isQualified: false },
  });

  const runtime = getCombatRuntime();

  // 1. Inside commissioned bank bounds is strictly PLAZA_SAFE
  const insideBank = { x: 182, y: 70, z: 487 };
  assert.equal(runtime.classifyZone(insideBank, "minecraft:overworld"), "PLAZA_SAFE");

  // 2. Outside bank bounds is WILDERNESS
  const outsideBank = { x: 100, y: 70, z: 200 };
  assert.equal(runtime.classifyZone(outsideBank, "minecraft:overworld"), "WILDERNESS");

  // 3. Attack inside bank is cancelled
  const preHurt = {
    hurtEntityId: "entity_p1",
    damage: 6,
    damageSource: { cause: "entity_attack", damagingEntityId: "stranger" },
    hurtLocation: insideBank,
    hurtDimension: "minecraft:overworld",
    cancel: false,
    resolutionTick: 100,
  };

  const hurtRes = runtime.handleEntityHurtBefore(preHurt, TEST_TIMESTAMP);
  assert.equal(preHurt.cancel, true);
  assert.equal(hurtRes.cancelled, true);
  assert.equal(hurtRes.action, "PLAZA_SAFE_CANCELLED");
});

test('actual financial damage guard uses the live staged match instead of the queued escrow snapshot',()=>{
  const f=createArenaFixture();
  f.player1.location={x:230,y:71,z:450};f.player2.location={x:240,y:71,z:450};
  (f.player1 as any).typeId=(f.player2 as any).typeId='minecraft:player';
  const resolve=(id:string)=>id===f.player1.id||id===f.account1?f.player1:id===f.player2.id||id===f.account2?f.player2:undefined;
  const env:any=Object.fromEntries(['teleportPlayer','restoreHealthAndSaturation','applyEffect','removeEffect','setOnFire','applyKnockback','broadcastMessage','sendMessage','playSound'].map(key=>[key,()=>{}]));
  env.getPlayerHealth=()=>({currentValue:20,effectiveMax:20});env.isArenaCustodyQualified=()=>true;
  env.getPlayerPosition=(id:string)=>{const player=resolve(id);return player?{location:player.location,dimension:player.dimension.id}:undefined;};
  installFinancialGameplay(f.platform);
  assert.equal(installCombatAndBountySubsystem(f.platform,{zoneConfig:VALID_COMMISSIONED_ZONE,financialPort:{isQualified:true},
    nativeCustodyPort:{isQualified:true},combatEnvPort:env,playerResolver:resolve as any,
    arenaCheckpointService:{prepare:async()=>{},activate:async()=>{},countdown:async()=>{},announceFight:()=>{},finish:()=>{}}}).operational,true);
  const state=financialServices()!,rt=getCombatRuntime();
  state.combat.joinArena(f.account1,'1v1',10,1,TEST_TIMESTAMP,()=>true);state.combat.joinArena(f.account2,'1v1',10,1,TEST_TIMESTAMP,()=>true);
  const match=state.combat.matches()[0];rt.registerMatch(match);rt.startStagingMatch(match.matchId,TEST_TIMESTAMP+1);
  assert.equal(isBountyCombatAllowed(f.player1.id,f.player2.id),false,'The countdown must still block combat');
  state.combat.activateArenaAdmission(match.matchId,TEST_TIMESTAMP+2);rt.startCombatMatch(match.matchId,TEST_TIMESTAMP+2);
  assert.equal(state.combat.matches()[0].state,'QUEUED','Escrow state is not the live match authority');
  assert.equal(isBountyCombatAllowed(f.player1.id,f.player2.id),true,'Registered live opponents must be able to fight');
  const hit={hurtEntity:f.player1,damage:5,damageSource:{cause:'entityAttack',damagingEntity:f.player2},cancel:false};
  ((world.beforeEvents as any).entityHurt as TestSignal).emit(hit);assert.equal(hit.cancel,false);
  const spectator=new MockPlayer('crowd','Crowd');(spectator as any).typeId='minecraft:player';
  spectator.location={x:250,y:71,z:450};
  const magic={hurtEntity:f.player1,damage:6,damageSource:{cause:'magic',damagingEntity:spectator},cancel:false};
  ((world.beforeEvents as any).entityHurt as TestSignal).emit(magic);assert.equal(magic.cancel,false,'Crowd harming potion is permitted on an active fighter');
  const direct={...magic,damageSource:{cause:'entityAttack',damagingEntity:spectator},cancel:false};
  ((world.beforeEvents as any).entityHurt as TestSignal).emit(direct);assert.equal(direct.cancel,true,'A potion exception must not enable ordinary attacks');
  rt.handleConfirmedArenaDeath(f.player1.id,1,TEST_TIMESTAMP+3);
  assert.equal(isBountyCombatAllowed(f.player1.id,f.player2.id),false,'Confirmed dead fighters cannot continue combat');
});

test('bank commissioned after combat startup is protected immediately without opening the arena or leaving stale bounds',()=>{
  const f=createArenaFixture();installFinancialGameplay(f.platform);
  f.platform.bank.commissioned=false;
  let commission:any=null;f.engine.getBankCommission=()=>commission;
  installCombatAndBountySubsystem(f.platform,{financialPort:{isQualified:true},nativeCustodyPort:{isQualified:false}});
  const point={x:182,y:70,z:487};f.player1.location=point;
  assert.equal(financialServices()!.classify!(f.player1 as any),'WILDERNESS');
  commission={commissioned:true,dimension:'minecraft:overworld',bounds:{min:{x:166,y:64,z:469},max:{x:198,y:95,z:505}}};
  f.platform.bank.commissioned=true;f.platform.bank.state={...f.platform.bank.state,dimension:commission.dimension,bounds:commission.bounds};
  assert.equal(financialServices()!.classify!(f.player1 as any),'PLAZA_SAFE');
  assert.equal(getCombatRuntime().classifyZone(point,'minecraft:overworld'),'PLAZA_SAFE');
  assert.equal(getCombatRuntime().classifyZone(point,'minecraft:nether'),'WILDERNESS');
  assert.equal(financialServices()!.arena!.qualified,false);
  commission=null;f.platform.bank.commissioned=false;
  assert.equal(getCombatRuntime().classifyZone(point,'minecraft:overworld'),'WILDERNESS');
});

test('installed confirmed-hit callback applies one queued Adrenaline activation and excludes arena hits',()=>{
 const f=createArenaFixture();installFinancialGameplay(f.platform);const finance=financialServices()!;
 finance.classify=()=> 'WILDERNESS';
 finance.gateway.transact({issuer:'adrenaline_treasury_fixture',sequence:1,body:{},now:TEST_TIMESTAMP},draft=>{draft.debit(f.account1,250);draft.put('royal:free','ROYAL_TREASURY',250);return {funded:true};});
 finance.combat.postBounty(f.account1,f.account2,20,1,TEST_TIMESTAMP);finance.combat.acceptHunt(f.account1,f.account2,1,TEST_TIMESTAMP);
 const props=new Map<string,unknown>(),effects=new Map<string,{amplifier:number;duration:number}>();let writes=0;
 const components=f.player2.getComponent.bind(f.player2);
 f.player2.getComponent=((id:string)=>id==='minecraft:health'?{currentValue:17,effectiveMax:20}:components(id)) as any;
 Object.assign(f.player2,{getDynamicProperty:(key:string)=>props.get(key),setDynamicProperty:(key:string,value:unknown)=>props.set(key,value),
  getEffect:(id:string)=>effects.get(id),addEffect:(id:string,duration:number,options:any)=>{writes++;effects.set(id,{amplifier:options.amplifier,duration});},removeEffect:(id:string)=>effects.delete(id)});
 const hit={hurtEntity:f.player2,damage:3,damageSource:{cause:'entityAttack',damagingEntity:f.player1}},signal=(world.afterEvents as any).entityHurt as TestSignal;
 signal.emit(hit);assert.deepEqual(effects.get('speed'),{amplifier:1,duration:100});assert.equal(writes,1);
 signal.emit(hit);assert.equal(writes,1);
 const queued=new CombatEffects(finance.gateway,{prepare:()=>undefined}).records(f.account2);
 assert.equal(queued.length,1);assert.equal(queued[0].status,'APPLIED');
 finance.classify=()=> 'ARENA';signal.emit(hit);assert.equal(writes,1);
 assert.equal(new CombatEffects(finance.gateway,{prepare:()=>undefined}).records(f.account2).length,1);
});

test('native melee hook reads saved streak and applies Flame Strikes only to authorized wilderness hits',()=>{
 const f=createArenaFixture();installFinancialGameplay(f.platform);const finance=financialServices()!;
 finance.gateway.transact({issuer:'fixture_melee_treasury',sequence:1,body:{},now:TEST_TIMESTAMP},draft=>{draft.debit(f.account1,250);draft.put('royal:free','ROYAL_TREASURY',250);return {funded:true};});
 finance.combat.postBounty(f.account1,f.account2,10,1,TEST_TIMESTAMP);finance.combat.acceptHunt(f.account1,f.account2,1,TEST_TIMESTAMP+1);
 finance.gateway.transact({issuer:'fixture_melee_streak',sequence:1,body:{},now:TEST_TIMESTAMP},draft=>{const p=finance.combat.profile(f.account1);p.streak={...p.streak,currentStreak:5};draft.state(`combat:profile:${f.account1}`,p);return {seeded:true};});
 const fires:Array<{id:string;seconds:number}>=[];
 const env:any={teleportPlayer:()=>{},restoreHealthAndSaturation:()=>{},applyEffect:()=>{},removeEffect:()=>{},setOnFire:(id:string,seconds:number)=>fires.push({id,seconds}),applyKnockback:()=>{},broadcastMessage:()=>{},sendMessage:()=>{},playSound:()=>{},getPlayerHealth:()=>({currentValue:20,effectiveMax:20}),isArenaCustodyQualified:()=>true};
 const result=installCombatAndBountySubsystem(f.platform,{zoneConfig:VALID_COMMISSIONED_ZONE,financialPort:{isQualified:true},nativeCustodyPort:{isQualified:true},combatEnvPort:env,recoveryStorage:new MockStoragePort(),playerResolver:id=>id===f.player1.id?f.player1 as any:id===f.player2.id?f.player2 as any:undefined});
 assert.equal(result.operational,true);f.player1.location={x:400,y:70,z:400};f.player2.location={x:402,y:70,z:400};
 const signal=(world.afterEvents as any).entityHurt as TestSignal;signal.emit({hurtEntity:f.player2,damage:7,damageSource:{cause:'entityAttack',damagingEntity:f.player1}});
 assert.deepEqual(fires,[{id:f.player2.id,seconds:2.5}]);
 signal.emit({hurtEntity:f.player2,damage:0,damageSource:{cause:'entityAttack',damagingEntity:f.player1}});signal.emit({hurtEntity:f.player2,damage:7,damageSource:{cause:'entityAttack',damagingEntity:f.player1,damagingProjectile:{id:'projectile'}}});assert.equal(fires.length,1);
 signal.emit({hurtEntity:f.player1,damage:7,damageSource:{cause:'entityAttack',damagingEntity:f.player2}});assert.equal(fires.length,1);
 f.player1.location={x:220,y:70,z:450};f.player2.location={x:222,y:70,z:450};signal.emit({hurtEntity:f.player2,damage:7,damageSource:{cause:'entityAttack',damagingEntity:f.player1}});assert.equal(fires.length,1);
});
