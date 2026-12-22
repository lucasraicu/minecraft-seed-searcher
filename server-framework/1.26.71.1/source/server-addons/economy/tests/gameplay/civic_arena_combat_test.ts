import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, system, MockPlayer, MockStoragePort, MockEscrowPort, MockInventoryPort, MockBankRuntime, ScriptEventSource } from './mock_minecraft.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { DEFAULT_ECONOMY_CONFIG } from '../../src/core/types.js';
import { CIVIC_KEY, type CivicZone } from '../../src/runtime/civic_zones.js';
import { ARENA_MOVE_KEY } from '../../src/runtime/arena_relocation_state.js';
import { installCivicGuard, resetCivicGuardForTesting } from '../../src/gameplay/civic_guard.js';
import {
  installFinancialGameplay,
  resetFinancialGameplayForTesting,
  financialServices,
  authorizedCivicArenaAttack,
} from '../../src/gameplay/financial_gameplay.js';
import {
  installCombatAndBountySubsystem,
  createBedrockCombatEnvironmentPort,
  getCombatRuntime,
  resetCombatSubsystemForTesting,
  type CombatZoneCoordinates,
} from '../../src/gameplay/combat_integration.js';
import { createMatch } from '../../src/core/colosseum_engine.js';
import { restoreLegacyArena } from './legacy_arena_fixture.js';
import {
  CIVIC_ARENA_COMBAT_EVENT,
  getCivicArenaCombatLease,
  handleCivicArenaCombatEvent,
  resetCivicArenaCombat,
} from '../../../compatibility/vendor/landclaim/scripts/civic-arena-combat.js';
import { claimCombatDenied } from '../../../compatibility/vendor/landclaim/scripts/combat-policy.js';

function makeEventSignal() {
  const listeners: Function[] = [];
  return {
    listeners,
    subscribe(fn: Function) { listeners.push(fn); return fn; },
    unsubscribe(fn: Function) {
      const idx = listeners.indexOf(fn);
      if (idx >= 0) listeners.splice(idx, 1);
    },
    emit(ev: any) { for (const fn of [...listeners]) fn(ev); },
  };
}

function makeArenaPlayer(id: string, name: string, location: { x: number; y: number; z: number }) {
  const player = new MockPlayer(id, name) as any;
  player.location = { ...location };
  player.dimension = { id: 'minecraft:overworld' };
  player.healthCurrent = 20;
  player.isOnGround = true;
  player.isFalling = false;
  player.isClimbing = false;
  player.isInWater = false;
  player.isFlying = false;
  player.isGliding = false;
  player.isSprinting = false;
  player.nameTag = name;
  const props = new Map<string, unknown>();
  player.getDynamicProperty = (k: string) => props.get(k);
  player.setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  player.getEffect = () => undefined;
  player.getEffects = () => [];
  player.getVelocity = () => ({ x: 0, y: 0, z: 0 });
  player.playSound = () => {};
  player.spawnParticle = () => {};
  player.teleport = (loc: any, opts?: any) => {
    player.location = { ...loc };
    if (opts?.dimension?.id) player.dimension = { id: opts.dimension.id };
  };
  player.onScreenDisplay = { setTitle: () => {}, setActionBar: () => {} };
  const baseGetComp = player.getComponent.bind(player);
  player.getComponent = (id: string) => {
    if (id === 'minecraft:health') {
      return {
        currentValue: player.healthCurrent,
        effectiveMax: 20,
        setCurrentValue: (v: number) => { player.healthCurrent = v; return true; },
      };
    }
    if (id === 'minecraft:equippable') {
      return { getEquipment: () => undefined, setEquipment: () => true };
    }
    return baseGetComp(id);
  };
  return player;
}

test('civic_guard resolves attributed arrows for active pit opponents while failing closed on magic without allowArenaMagic', () => {
  const town: CivicZone = {
    id: 'civic:town', kind: 'town', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, y: -64, z: -100 }, max: { x: 100, y: 319, z: 100 }, fixtures: [],
  };
  const arena: CivicZone = {
    id: 'civic:arena', kind: 'arena', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, y: 0, z: 0 }, max: { x: 42, y: 23, z: 42 }, fixtures: [],
  };
  const oldGet = world.getDynamicProperty;
  const oldBefore = (world.beforeEvents as any).entityHurt;
  const oldSpawn = (world.afterEvents as any).entitySpawn;
  const beforeHurt = makeEventSignal();
  const entitySpawn = makeEventSignal();
  const props = new Map<string, unknown>([[CIVIC_KEY, JSON.stringify([town, arena])]]);
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world.beforeEvents as any).entityHurt = beforeHurt;
  (world.afterEvents as any).entitySpawn = entitySpawn;

  try {
    resetCivicGuardForTesting();
    installCivicGuard((a, v) => a.id === 'pA' && v.id === 'pB');
    const fighterA = new MockPlayer('pA', 'FighterA');
    fighterA.location = { x: 20, y: 5, z: 15 };
    const fighterB = new MockPlayer('pB', 'FighterB');
    fighterB.location = { x: 22, y: 5, z: 25 };
    const spectator = new MockPlayer('spec', 'Spectator');
    spectator.location = { x: 5, y: 8, z: 20 };

    const meleeEv = { hurtEntity: fighterB, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(meleeEv);
    assert.equal(meleeEv.cancel, false);

    const arrowEntity: any = {
      typeId: 'minecraft:arrow',
      dimension: { id: 'minecraft:overworld' },
      location: { x: 21, y: 5, z: 20 },
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA } : undefined,
    };
    const arrowEv = { hurtEntity: fighterB, damageSource: { cause: 'projectile', damagingEntity: arrowEntity, damagingProjectile: arrowEntity }, cancel: false };
    beforeHurt.emit(arrowEv);
    assert.equal(arrowEv.cancel, false);

    // Without allowArenaMagic, spectator/unattributed magic still fails closed.
    const specPotionEv = { hurtEntity: fighterB, damageSource: { cause: 'magic', damagingEntity: spectator }, cancel: false };
    beforeHurt.emit(specPotionEv);
    assert.equal(specPotionEv.cancel, true);

    const unattrPotionEv = { hurtEntity: fighterB, damageSource: { cause: 'magic' }, cancel: false };
    beforeHurt.emit(unattrPotionEv);
    assert.equal(unattrPotionEv.cancel, true);

    // With allowArenaMagic, active pit fighter receives approved magic while spectator does not.
    resetCivicGuardForTesting();
    installCivicGuard((a, v) => a.id === 'pA' && v.id === 'pB', victim => victim.id === 'pB');
    const allowedSpecPotionEv = { hurtEntity: fighterB, damageSource: { cause: 'magic', damagingEntity: spectator }, cancel: false };
    beforeHurt.emit(allowedSpecPotionEv);
    assert.equal(allowedSpecPotionEv.cancel, false);

    const disallowedMagicTargetEv = { hurtEntity: spectator, damageSource: { cause: 'magic', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(disallowedMagicTargetEv);
    assert.equal(disallowedMagicTargetEv.cancel, true);
  } finally {
    resetCivicGuardForTesting();
    world.getDynamicProperty = oldGet;
    (world.beforeEvents as any).entityHurt = oldBefore;
    (world.afterEvents as any).entitySpawn = oldSpawn;
  }
});

test('combined Economy + Land Claim before-hurt gates enforce registered town/arena fail-before/pass-after, independent non-clear cancel, and rewards', async () => {
  const townZone: CivicZone = {
    id: 'civic:town', kind: 'town', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, y: -64, z: -100 }, max: { x: 100, y: 319, z: 100 }, fixtures: [],
  };
  const arenaZone: CivicZone = {
    id: 'civic:arena', kind: 'arena', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, y: 0, z: 0 }, max: { x: 42, y: 23, z: 42 }, fixtures: [],
  };
  const townClaim = {
    id: 'civic:town', owner: 'Server', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, z: -100 }, max: { x: 100, z: 100 }, baseY: -29,
    flags: { interact: true, tnt: false, pvp: false }, civicManaged: true, civicKind: 'town',
  };
  const arenaClaim = {
    id: 'civic:arena', owner: 'Server', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, z: 0 }, max: { x: 42, z: 42 }, baseY: 35,
    flags: { interact: true, tnt: false, pvp: false }, civicManaged: true, civicKind: 'arena',
  };
  const privateBase = {
    id: 50, baseId: 'base_1', owner: 'PlayerOne', name: 'Base', dimension: 'minecraft:overworld',
    min: { x: 200, z: 200 }, max: { x: 220, z: 220 }, baseY: 64,
    flags: { interact: true, tnt: false, pvp: false },
  };
  let claims: any[] = [townClaim, arenaClaim, privateBase];
  let landclaimStorageReady = true;
  const nestedClaimAt = (loc: any, dim: string) =>
    claims
      .filter(c => c.dimension === dim && loc.x >= c.min.x && loc.x <= c.max.x && loc.z >= c.min.z && loc.z <= c.max.z && loc.y >= c.baseY - 35)
      .sort((a, b) => (a.max.x - a.min.x + 1) * (a.max.z - a.min.z + 1) - (b.max.x - b.min.x + 1) * (b.max.z - b.min.z + 1))[0];

  const oldGet = world.getDynamicProperty;
  const oldSet = (world as any).setDynamicProperty;
  const oldIds = (world as any).getDynamicPropertyIds;
  const oldGetAllPlayers = world.getAllPlayers;
  const oldGetDimension = (world as any).getDimension;
  const oldBefore = { ...(world.beforeEvents as any) };
  const oldAfter = { ...(world.afterEvents as any) };
  const oldTick = system.currentTick;
  const oldRun = system.run;
  const oldRunInterval = system.runInterval;
  const oldClearRun = system.clearRun;
  const oldSendScriptEvent = system.sendScriptEvent;

  const props = new Map<string, unknown>([[CIVIC_KEY, JSON.stringify([townZone, arenaZone])]]);
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];

  const beforeHurt = makeEventSignal();
  const afterHurt = makeEventSignal();
  const afterDie = makeEventSignal();
  const afterLeave = makeEventSignal();
  const afterSpawn = makeEventSignal();
  const afterDim = makeEventSignal();
  const entitySpawn = makeEventSignal();
  (world.beforeEvents as any).entityHurt = beforeHurt;
  (world.afterEvents as any).entityHurt = afterHurt;
  (world.afterEvents as any).entityDie = afterDie;
  (world.afterEvents as any).playerLeave = afterLeave;
  (world.afterEvents as any).playerSpawn = afterSpawn;
  (world.afterEvents as any).playerDimensionChange = afterDim;
  (world.afterEvents as any).entitySpawn = entitySpawn;

  const fighterA = makeArenaPlayer('pA', 'FighterA', { x: 18, y: 4, z: 18 });
  const fighterA2 = makeArenaPlayer('pA2', 'FighterA2', { x: 19, y: 4, z: 19 });
  const fighterB = makeArenaPlayer('pB', 'FighterB', { x: 24, y: 4, z: 24 });
  const fighterB2 = makeArenaPlayer('pB2', 'FighterB2', { x: 25, y: 4, z: 25 });
  const spectator = makeArenaPlayer('spec', 'Spectator', { x: -20, y: 5, z: 20 });
  const baseA = makeArenaPlayer('baseA', 'BaseA', { x: 210, y: 65, z: 210 });
  const baseB = makeArenaPlayer('baseB', 'BaseB', { x: 211, y: 65, z: 210 });
  const players = [fighterA, fighterA2, fighterB, fighterB2, spectator, baseA, baseB];
  world.getAllPlayers = () => players;
  (world as any).getDimension = () => ({
    getBlock: () => ({ isAir: true, isSolid: true, typeId: 'minecraft:stone' }),
    getEntities: () => [],
    runCommand: () => {},
  });

  const queuedRuns: Function[] = [];
  const intervals: Array<{ id: number; fn: Function; ticks: number }> = [];
  let nextIntervalId = 1;
  const sentScriptEvents: Array<{ id: string; message: string; tick: number }> = [];
  system.currentTick = 100;
  system.run = (fn: Function) => { queuedRuns.push(fn); return 0; };
  system.runInterval = (fn: Function, ticks: number) => {
    const id = nextIntervalId++;
    intervals.push({ id, fn, ticks });
    return id;
  };
  system.clearRun = (id: number) => {
    const idx = intervals.findIndex(row => row.id === id);
    if (idx >= 0) intervals.splice(idx, 1);
  };
  system.sendScriptEvent = (id: string, message: string) => {
    sentScriptEvents.push({ id, message, tick: system.currentTick });
    if (id === CIVIC_ARENA_COMBAT_EVENT) {
      handleCivicArenaCombatEvent(
        { id, sourceType: ScriptEventSource.Server, message },
        system.currentTick,
        claims,
        landclaimStorageReady,
      );
    }
  };

  try {
    resetCivicArenaCombat();
    resetCivicGuardForTesting();
    resetFinancialGameplayForTesting();
    resetCombatSubsystemForTesting();

    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine(storage, escrow, inventory as any, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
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
    for (const p of players) {
      const acc = platform.account(p);
      engine.getOrCreateAccount(acc, p.name);
      inventory.registerPlayer(p);
      inventory.addDiamonds(acc, 5);
      assert.equal(engine.deposit(acc, 5).ok, true);
    }

    const zoneConfig: CombatZoneCoordinates = {
      dimension: 'minecraft:overworld',
      plazaSafeBounds: { min: { x: 35.01, y: 2, z: 18 }, max: { x: 36, y: 7, z: 23 } },
      arenaBounds: { min: { x: 8, y: 3, z: 7 }, max: { x: 35, y: 23, z: 34 } },
      arenaPublicBounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 43, y: 24, z: 43 } },
      arenaFloorSections: [
        { min: { x: 10, y: 3, z: 12 }, max: { x: 32, y: 23, z: 29 } },
      ],
      arenaTeamSpawns: {
        team_a: [{ x: 18, y: 4, z: 18 }, { x: 19, y: 4, z: 19 }],
        team_b: [{ x: 24, y: 4, z: 24 }, { x: 25, y: 4, z: 25 }],
      },
      safePlazaSpawn: { x: 35.5, y: 3, z: 20.5 },
      arenaSpectatorSpawn: { x: 35.5, y: 3, z: 20.5 },
      arenaCheckpoint: { x: 35, y: 2, z: 20 },
    };

    const resolver = (id: string) => players.find(p => p.id === id || platform.account(p) === id);
    const native = createBedrockCombatEnvironmentPort(resolver);
    let releaseCountdown!: () => void;
    const checkpointStub = {
      prepare: async () => {},
      activate: async () => {},
      countdown: () => new Promise<void>(resolve => { releaseCountdown = resolve; }),
      finish: () => {},
      announceFight: () => {},
    };

    installFinancialGameplay(platform);
    installCivicGuard(authorizedCivicArenaAttack);
    const installRes = installCombatAndBountySubsystem(platform, {
      zoneConfig,
      financialPort: { isQualified: true },
      nativeCustodyPort: { isQualified: true },
      combatLogPort: { isQualified: true },
      recoveryStorage: new MockStoragePort(),
      playerResolver: resolver,
      combatEnvPort: { ...native, isArenaCustodyQualified: () => true },
      arenaCheckpointService: checkpointStub,
    });
    assert.equal(installRes.operational, true);

    // Subscribe independent Land Claim entityHurt gate both before and after Economy's gates
    // to verify neither pack can clear cancel regardless of listener registration order.
    const landClaimBeforeHurt = (ev: any) => {
      if (claimCombatDenied(ev.hurtEntity, ev.damageSource, landclaimStorageReady, nestedClaimAt, { currentTick: system.currentTick, claims })) {
        ev.cancel = true;
      }
    };
    beforeHurt.listeners.unshift(landClaimBeforeHurt);
    beforeHurt.subscribe(landClaimBeforeHurt);

    const finance = financialServices()!;
    const runtime = getCombatRuntime();
    for (const p of [fighterA, fighterA2, fighterB, fighterB2]) {
      const q = finance.combat.joinArena(platform.account(p), '2v2', 5, finance.gateway.nextSequence(`arena:${p.id}`), 1000, () => true);
      if (q.matchId) {
        const match = restoreLegacyArena(finance.gateway,q.matchId);
        // Start admission; pauses at countdown (STAGING).
        void finance.arena!.admit(match);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 0));
    const match = finance.combat.matches()[0];
    assert.equal(runtime.getMatch(match.matchId)?.state, 'STAGING');

    const arrowFromA: any = {
      typeId: 'minecraft:arrow',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA } : undefined,
    };
    const arrowFromA2: any = {
      typeId: 'minecraft:arrow',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA2 } : undefined,
    };
    const splashFromSpec: any = {
      typeId: 'minecraft:splash_potion',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: spectator } : undefined,
    };
    const splashFromA2: any = {
      typeId: 'minecraft:splash_potion',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA2 } : undefined,
    };
    const lingeringFromA2: any = {
      typeId: 'minecraft:lingering_potion',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA2 } : undefined,
    };
    const splashFromA: any = {
      typeId: 'minecraft:splash_potion',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA } : undefined,
    };
    const lingeringFromA: any = {
      typeId: 'minecraft:lingering_potion',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA } : undefined,
    };

    // Fail-before: countdown (STAGING) has no active lease and cancels melee, arrows, and potions.
    assert.equal(getCivicArenaCombatLease(), null);
    for (const ev of [
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'projectile', damagingProjectile: arrowFromA, damagingEntity: arrowFromA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic', damagingEntity: spectator }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'magic', damagingEntity: fighterA2 }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'magic', damagingEntity: fighterA }, cancel: false },
    ]) {
      beforeHurt.emit(ev);
      assert.equal(ev.cancel, true);
    }

    // Complete countdown -> ACTIVE.
    releaseCountdown();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(runtime.getMatch(match.matchId)?.state, 'ACTIVE');
    const lease = getCivicArenaCombatLease() as any;
    assert.ok(lease);
    assert.equal(lease.matchId, match.matchId);
    assert.equal(lease.expiresTick - lease.tick, 40);
    assert.equal(lease.fighters.size, 4);

    // Pass-after: opposing ACTIVE pit fighters pass melee and attributed arrows across ALL combined gates,
    // and harmful potions pass for opponents, spectators, teammates, self, and unattributed magic.
    for (const ev of [
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'projectile', damagingProjectile: arrowFromA, damagingEntity: arrowFromA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'projectile', damagingEntity: arrowFromA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic', damagingEntity: spectator }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic', damagingProjectile: splashFromSpec }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic', damagingEntity: fighterA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic', damagingProjectile: splashFromA }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'magic', damagingEntity: fighterA2 }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'magic', damagingProjectile: splashFromA2 }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'magic', damagingProjectile: lingeringFromA2 }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'magic', damagingEntity: fighterA }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'magic', damagingProjectile: splashFromA }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'magic', damagingProjectile: lingeringFromA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic' }, cancel: false },
    ]) {
      beforeHurt.emit(ev);
      assert.equal(ev.cancel, false);
    }

    // Teammate direct melee/arrows, spectator direct melee/arrow, unattributed/invalid projectile, bleachers/town, and non-potion magic fail closed.
    const arrowUnowned: any = { typeId: 'minecraft:arrow', getComponent: () => undefined };
    const arrowSpec: any = { typeId: 'minecraft:arrow', getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: spectator } : undefined };
    const arrowFakeMagic: any = { typeId: 'minecraft:arrow', getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: spectator } : undefined };
    for (const ev of [
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA2 }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'projectile', damagingProjectile: arrowFromA2, damagingEntity: arrowFromA2 }, cancel: false },
      { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'projectile', damagingEntity: arrowFromA2 }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: spectator }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'projectile', damagingProjectile: arrowSpec }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'projectile', damagingProjectile: arrowUnowned }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic', damagingProjectile: arrowFakeMagic }, cancel: false },
      { hurtEntity: spectator, damage: 4, damageSource: { cause: 'magic', damagingEntity: fighterA }, cancel: false },
    ]) {
      beforeHurt.emit(ev);
      assert.equal(ev.cancel, true);
    }

    // Fighter stepping onto bleachers (inside arenaPublicBounds/civic:arena, outside pit floor) fails closed.
    const savedBLoc = { ...fighterB.location };
    fighterB.location = { x: 2, y: 8, z: 2 };
    const bleacherEv = { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(bleacherEv);
    assert.equal(bleacherEv.cancel, true);
    fighterB.location = savedBLoc;

    // Neither pack can clear cancel: Land Claim storage unavailable cancels even while Economy is ACTIVE.
    landclaimStorageReady = false;
    const lcDownEv = { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(lcDownEv);
    assert.equal(lcDownEv.cancel, true);
    landclaimStorageReady = true;

    // Stale/expired bridge lease cancels even if Economy is ACTIVE; boundaryGuard refreshes when tick advances by 10.
    system.currentTick = 141;
    const expiredEv = { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(expiredEv);
    assert.equal(expiredEv.cancel, true);
    const guard1Tick = intervals.find(row => row.ticks === 1)!;
    guard1Tick.fn();
    assert.equal(getCivicArenaCombatLease()!.expiresTick, 181);
    const refreshedEv = { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(refreshedEv);
    assert.equal(refreshedEv.cancel, false);

    // Private base protection stays intact.
    const baseEv = { hurtEntity: baseB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: baseA }, cancel: false };
    beforeHurt.emit(baseEv);
    assert.equal(baseEv.cancel, true);

    // Bank maintenance clears the bridge lease on boundaryGuard and fails closed on damage,
    // while still enforcing physical fighter boundaries every tick; restoring maintenance re-publishes.
    platform.bank.maintenance = true;
    fighterB.location = { x: 2, y: 8, z: 2 };
    system.currentTick = 142;
    guard1Tick.fn();
    assert.equal(getCivicArenaCombatLease(), null);
    assert.deepEqual(fighterB.location, zoneConfig.arenaTeamSpawns!.team_b[0]);
    for (const ev of [
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'projectile', damagingProjectile: arrowFromA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic', damagingEntity: fighterA }, cancel: false },
    ]) {
      beforeHurt.emit(ev);
      assert.equal(ev.cancel, true);
    }
    platform.bank.maintenance = false;
    system.currentTick = 143;
    guard1Tick.fn();
    assert.ok(getCivicArenaCombatLease());

    // Relocation readiness block clears the lease and denies combat, while still enforcing physical boundaries.
    props.set(ARENA_MOVE_KEY, JSON.stringify({ version: 1, phase: 'MOVING' }));
    fighterA.location = { x: 2, y: 8, z: 2 };
    system.currentTick = 144;
    guard1Tick.fn();
    assert.equal(getCivicArenaCombatLease(), null);
    assert.deepEqual(fighterA.location, zoneConfig.arenaTeamSpawns!.team_a[0]);
    const relocEv = { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(relocEv);
    assert.equal(relocEv.cancel, true);
    props.delete(ARENA_MOVE_KEY);
    system.currentTick = 145;
    guard1Tick.fn();
    assert.ok(getCivicArenaCombatLease());

    // Confirmed death of fighterB2 updates roster immediately while match remains ACTIVE; fighterB2 is excluded.
    system.currentTick = 146;
    afterDie.emit({ deadEntity: fighterB2 });
    while (queuedRuns.length) queuedRuns.shift()!();
    const updatedLease = getCivicArenaCombatLease() as any;
    assert.ok(updatedLease);
    assert.equal(updatedLease.fighters.has('pB2'), false);
    assert.equal(updatedLease.fighters.size, 3);
    const hitDeadB2 = { hurtEntity: fighterB2, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(hitDeadB2);
    assert.equal(hitDeadB2.cancel, true);

    // Final death of fighterB transitions match to GG, clears bridge lease, blocks further hits, and settles rewards.
    system.currentTick = 151;
    const balABefore = engine.getAccount(platform.account(fighterA))!.coins;
    afterDie.emit({ deadEntity: fighterB });
    while (queuedRuns.length) queuedRuns.shift()!();
    assert.equal(getCivicArenaCombatLease(), null);
    assert.equal(runtime.getMatch(match.matchId)?.state, 'GG');
    const postGgEv = { hurtEntity: fighterA, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterB }, cancel: false };
    beforeHurt.emit(postGgEv);
    assert.equal(postGgEv.cancel, true);

    // Advance past GG duration and run 20-tick settlement interval to verify rewards stay intact.
    const originalNow = Date.now;
    const futureNow = Date.now() + 7000;
    Date.now = () => futureNow;
    try {
      intervals.find(row => row.ticks === 20)!.fn();
      while (queuedRuns.length) queuedRuns.shift()!();
    } finally {
      Date.now = originalNow;
    }
    const balAAfter = engine.getAccount(platform.account(fighterA))!.coins;
    assert.ok(balAAfter > balABefore);

    // Late stale ACTIVE replay after GG CLEAR must be rejected by Land Claim.
    const lastActive = [...sentScriptEvents]
      .reverse()
      .find(ev => ev.id === CIVIC_ARENA_COMBAT_EVENT && JSON.parse(ev.message).action === 'ACTIVE');
    assert.ok(lastActive);
    const replayed = handleCivicArenaCombatEvent(
      { id: CIVIC_ARENA_COMBAT_EVENT, sourceType: ScriptEventSource.Server, message: lastActive!.message },
      system.currentTick,
      claims,
      true,
    );
    assert.equal(replayed, false);
    assert.equal(getCivicArenaCombatLease(), null);
  } finally {
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    resetCivicGuardForTesting();
    resetCivicArenaCombat();
    world.getDynamicProperty = oldGet;
    (world as any).setDynamicProperty = oldSet;
    (world as any).getDynamicPropertyIds = oldIds;
    world.getAllPlayers = oldGetAllPlayers;
    (world as any).getDimension = oldGetDimension;
    Object.assign(world.beforeEvents as any, oldBefore);
    Object.assign(world.afterEvents as any, oldAfter);
    system.currentTick = oldTick;
    system.run = oldRun;
    system.runInterval = oldRunInterval;
    system.clearRun = oldClearRun;
    system.sendScriptEvent = oldSendScriptEvent;
  }
});

test('one-tick boundary guard performs zero whole-bank diagnostics, combat.matches or online scans and refreshes lease on bounded cadence', async () => {
  const townZone: CivicZone = {
    id: 'civic:town', kind: 'town', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, y: -64, z: -100 }, max: { x: 100, y: 319, z: 100 }, fixtures: [],
  };
  const arenaZone: CivicZone = {
    id: 'civic:arena', kind: 'arena', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, y: 0, z: 0 }, max: { x: 42, y: 23, z: 42 }, fixtures: [],
  };
  const townClaim = {
    id: 'civic:town', owner: 'Server', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, z: -100 }, max: { x: 100, z: 100 }, baseY: -29,
    flags: { interact: true, tnt: false, pvp: false }, civicManaged: true, civicKind: 'town',
  };
  const arenaClaim = {
    id: 'civic:arena', owner: 'Server', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, z: 0 }, max: { x: 42, z: 42 }, baseY: 35,
    flags: { interact: true, tnt: false, pvp: false }, civicManaged: true, civicKind: 'arena',
  };
  const claims = [townClaim, arenaClaim];

  const oldGet = world.getDynamicProperty;
  const oldSet = (world as any).setDynamicProperty;
  const oldIds = (world as any).getDynamicPropertyIds;
  const oldGetAllPlayers = world.getAllPlayers;
  const oldGetDimension = (world as any).getDimension;
  const oldBefore = { ...(world.beforeEvents as any) };
  const oldAfter = { ...(world.afterEvents as any) };
  const oldTick = system.currentTick;
  const oldRun = system.run;
  const oldRunInterval = system.runInterval;
  const oldClearRun = system.clearRun;
  const oldSendScriptEvent = system.sendScriptEvent;

  const props = new Map<string, unknown>([[CIVIC_KEY, JSON.stringify([townZone, arenaZone])]]);
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];
  (world.beforeEvents as any).entityHurt = makeEventSignal();
  (world.afterEvents as any).entityHurt = makeEventSignal();
  (world.afterEvents as any).entityDie = makeEventSignal();
  (world.afterEvents as any).playerLeave = makeEventSignal();
  (world.afterEvents as any).playerSpawn = makeEventSignal();
  (world.afterEvents as any).playerDimensionChange = makeEventSignal();
  (world.afterEvents as any).entitySpawn = makeEventSignal();

  const fighterA = makeArenaPlayer('pA', 'FighterA', { x: 18, y: 4, z: 18 });
  const fighterB = makeArenaPlayer('pB', 'FighterB', { x: 24, y: 4, z: 24 });
  const players = [fighterA, fighterB];
  let getAllPlayersCalls = 0;
  world.getAllPlayers = () => {
    getAllPlayersCalls++;
    return players;
  };
  (world as any).getDimension = () => ({
    getBlock: () => ({ isAir: true, isSolid: true, typeId: 'minecraft:stone' }),
    getEntities: () => [],
    runCommand: () => {},
  });

  const intervals: Array<{ id: number; fn: Function; ticks: number }> = [];
  let nextIntervalId = 1;
  let scriptEventsSent = 0;
  system.currentTick = 200;
  system.run = (fn: Function) => { fn(); return 0; };
  system.runInterval = (fn: Function, ticks: number) => {
    const id = nextIntervalId++;
    intervals.push({ id, fn, ticks });
    return id;
  };
  system.clearRun = (id: number) => {
    const idx = intervals.findIndex(row => row.id === id);
    if (idx >= 0) intervals.splice(idx, 1);
  };
  system.sendScriptEvent = (id: string, message: string) => {
    if (id === CIVIC_ARENA_COMBAT_EVENT) {
      scriptEventsSent++;
      handleCivicArenaCombatEvent(
        { id, sourceType: ScriptEventSource.Server, message },
        system.currentTick,
        claims,
        true,
      );
    }
  };

  try {
    resetCivicArenaCombat();
    resetCivicGuardForTesting();
    resetFinancialGameplayForTesting();
    resetCombatSubsystemForTesting();

    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine(storage, escrow, inventory as any, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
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
    for (const p of players) {
      const acc = platform.account(p);
      engine.getOrCreateAccount(acc, p.name);
      inventory.registerPlayer(p);
      inventory.addDiamonds(acc, 5);
      assert.equal(engine.deposit(acc, 5).ok, true);
    }

    const zoneConfig: CombatZoneCoordinates = {
      dimension: 'minecraft:overworld',
      plazaSafeBounds: { min: { x: 35.01, y: 2, z: 18 }, max: { x: 36, y: 7, z: 23 } },
      arenaBounds: { min: { x: 8, y: 3, z: 7 }, max: { x: 35, y: 23, z: 34 } },
      arenaPublicBounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 43, y: 24, z: 43 } },
      arenaFloorSections: [{ min: { x: 10, y: 3, z: 12 }, max: { x: 32, y: 23, z: 29 } }],
      arenaTeamSpawns: {
        team_a: [{ x: 18, y: 4, z: 18 }, { x: 19, y: 4, z: 19 }],
        team_b: [{ x: 24, y: 4, z: 24 }, { x: 25, y: 4, z: 25 }],
      },
      safePlazaSpawn: { x: 35.5, y: 3, z: 20.5 },
      arenaSpectatorSpawn: { x: 35.5, y: 3, z: 20.5 },
      arenaCheckpoint: { x: 35, y: 2, z: 20 },
    };

    const native = createBedrockCombatEnvironmentPort();
    let diagCalls = 0;
    const origGetDiagnostics = engine.getDiagnostics.bind(engine);
    engine.getDiagnostics = () => {
      diagCalls++;
      return origGetDiagnostics();
    };

    installFinancialGameplay(platform);
    const finance = financialServices()!;
    let matchesCalls = 0;
    const origMatches = finance.combat.matches.bind(finance.combat);
    finance.combat.matches = () => {
      matchesCalls++;
      return origMatches();
    };

    const installRes = installCombatAndBountySubsystem(platform, {
      zoneConfig,
      financialPort: {
        get isQualified() {
          const d = engine.getDiagnostics();
          return d.healthy && d.invariantHolds && d.discrepancyCoins === 0;
        },
      },
      nativeCustodyPort: { isQualified: true },
      combatLogPort: { isQualified: true },
      recoveryStorage: new MockStoragePort(),
      combatEnvPort: { ...native, isArenaCustodyQualified: () => true },
      arenaCheckpointService: {
        prepare: async () => {},
        activate: async () => {},
        countdown: async () => {},
        finish: () => {},
        announceFight: () => {},
      },
    });
    assert.equal(installRes.operational, true);

    const guard1Tick = intervals.find(row => row.ticks === 1)!;

    // 1. Idle ticks: 0 diagnostics, 0 combat.matches(), 0 getAllPlayers().
    diagCalls = 0;
    matchesCalls = 0;
    getAllPlayersCalls = 0;
    for (let t = 201; t <= 205; t++) {
      system.currentTick = t;
      guard1Tick.fn();
    }
    assert.equal(diagCalls, 0);
    assert.equal(matchesCalls, 0);
    assert.equal(getAllPlayersCalls, 0);

    // 2. Start a 1v1 match without custom playerResolver (uses O(1) session binding + indexed reservation).
    finance.combat.joinArena(platform.account(fighterA), '1v1', 5, 1, 1000, () => true);
    const q2 = finance.combat.joinArena(platform.account(fighterB), '1v1', 5, 1, 1000, () => true);
    const match = restoreLegacyArena(finance.gateway,q2.matchId!);
    system.currentTick = 210;
    await finance.arena!.admit(match);
    assert.equal(getCivicArenaCombatLease()!.tick, 210);
    assert.equal(getCivicArenaCombatLease()!.expiresTick, 250);

    diagCalls = 0;
    matchesCalls = 0;
    getAllPlayersCalls = 0;
    scriptEventsSent = 0;
    // Ticks 211..219: boundary check runs without diagnostics, matches(), getAllPlayers(), or scriptevent refresh.
    for (let t = 211; t <= 219; t++) {
      system.currentTick = t;
      guard1Tick.fn();
    }
    assert.equal(diagCalls, 0);
    assert.equal(matchesCalls, 0);
    assert.equal(getAllPlayersCalls, 0);
    assert.equal(scriptEventsSent, 0);
    assert.equal(getCivicArenaCombatLease()!.expiresTick, 250);

    // Tick 220 (10-tick cadence): refreshes lease using indexed reservation and active roster only.
    system.currentTick = 220;
    guard1Tick.fn();
    assert.equal(diagCalls, 0);
    assert.equal(matchesCalls, 0);
    assert.equal(getAllPlayersCalls, 0);
    assert.equal(scriptEventsSent, 1);
    assert.equal(getCivicArenaCombatLease()!.tick, 220);
    assert.equal(getCivicArenaCombatLease()!.expiresTick, 260);
  } finally {
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    resetCivicGuardForTesting();
    resetCivicArenaCombat();
    world.getDynamicProperty = oldGet;
    (world as any).setDynamicProperty = oldSet;
    (world as any).getDynamicPropertyIds = oldIds;
    world.getAllPlayers = oldGetAllPlayers;
    (world as any).getDimension = oldGetDimension;
    Object.assign(world.beforeEvents as any, oldBefore);
    Object.assign(world.afterEvents as any, oldAfter);
    system.currentTick = oldTick;
    system.run = oldRun;
    system.runInterval = oldRunInterval;
    system.clearRun = oldClearRun;
    system.sendScriptEvent = oldSendScriptEvent;
  }
});

test('one-tick boundary guard enforces fighter boundaries during fenced or unhealthy state while denying lease and damage, and ignores stale generations', async () => {
  const townZone: CivicZone = {
    id: 'civic:town', kind: 'town', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, y: -64, z: -100 }, max: { x: 100, y: 319, z: 100 }, fixtures: [],
  };
  const arenaZone: CivicZone = {
    id: 'civic:arena', kind: 'arena', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, y: 0, z: 0 }, max: { x: 42, y: 23, z: 42 }, fixtures: [],
  };
  const townClaim = {
    id: 'civic:town', owner: 'Server', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, z: -100 }, max: { x: 100, z: 100 }, baseY: -29,
    flags: { interact: true, tnt: false, pvp: false }, civicManaged: true, civicKind: 'town',
  };
  const arenaClaim = {
    id: 'civic:arena', owner: 'Server', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, z: 0 }, max: { x: 42, z: 42 }, baseY: 35,
    flags: { interact: true, tnt: false, pvp: false }, civicManaged: true, civicKind: 'arena',
  };
  const claims = [townClaim, arenaClaim];
  const nestedClaimAt = (loc: any, dim: string) =>
    claims
      .filter(c => c.dimension === dim && loc.x >= c.min.x && loc.x <= c.max.x && loc.z >= c.min.z && loc.z <= c.max.z && loc.y >= c.baseY - 35)
      .sort((a, b) => (a.max.x - a.min.x + 1) * (a.max.z - a.min.z + 1) - (b.max.x - b.min.x + 1) * (b.max.z - b.min.z + 1))[0];

  const oldGet = world.getDynamicProperty;
  const oldSet = (world as any).setDynamicProperty;
  const oldIds = (world as any).getDynamicPropertyIds;
  const oldGetAllPlayers = world.getAllPlayers;
  const oldGetDimension = (world as any).getDimension;
  const oldBefore = { ...(world.beforeEvents as any) };
  const oldAfter = { ...(world.afterEvents as any) };
  const oldTick = system.currentTick;
  const oldRun = system.run;
  const oldRunInterval = system.runInterval;
  const oldClearRun = system.clearRun;
  const oldSendScriptEvent = system.sendScriptEvent;

  const props = new Map<string, unknown>([[CIVIC_KEY, JSON.stringify([townZone, arenaZone])]]);
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];
  const beforeHurt = makeEventSignal();
  (world.beforeEvents as any).entityHurt = beforeHurt;
  (world.afterEvents as any).entityHurt = makeEventSignal();
  (world.afterEvents as any).entityDie = makeEventSignal();
  (world.afterEvents as any).playerLeave = makeEventSignal();
  (world.afterEvents as any).playerSpawn = makeEventSignal();
  (world.afterEvents as any).playerDimensionChange = makeEventSignal();
  (world.afterEvents as any).entitySpawn = makeEventSignal();

  const fighterA = makeArenaPlayer('pA', 'FighterA', { x: 18, y: 4, z: 18 });
  const fighterB = makeArenaPlayer('pB', 'FighterB', { x: 24, y: 4, z: 24 });
  const players = [fighterA, fighterB];
  world.getAllPlayers = () => players;
  (world as any).getDimension = () => ({
    getBlock: () => ({ isAir: true, isSolid: true, typeId: 'minecraft:stone' }),
    getEntities: () => [],
    runCommand: () => {},
  });

  const intervals: Array<{ id: number; fn: Function; ticks: number }> = [];
  let nextIntervalId = 1;
  system.currentTick = 300;
  system.run = (fn: Function) => { fn(); return 0; };
  system.runInterval = (fn: Function, ticks: number) => {
    const id = nextIntervalId++;
    intervals.push({ id, fn, ticks });
    return id;
  };
  system.clearRun = (id: number) => {
    const idx = intervals.findIndex(row => row.id === id);
    if (idx >= 0) intervals.splice(idx, 1);
  };
  system.sendScriptEvent = (id: string, message: string) => {
    if (id === CIVIC_ARENA_COMBAT_EVENT) {
      handleCivicArenaCombatEvent({ id, sourceType: ScriptEventSource.Server, message }, system.currentTick, claims, true);
    }
  };

  try {
    resetCivicArenaCombat();
    resetCivicGuardForTesting();
    resetFinancialGameplayForTesting();
    resetCombatSubsystemForTesting();

    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine(storage, escrow, inventory as any, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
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
    for (const p of players) {
      const acc = platform.account(p);
      engine.getOrCreateAccount(acc, p.name);
      inventory.registerPlayer(p);
      inventory.addDiamonds(acc, 5);
      assert.equal(engine.deposit(acc, 5).ok, true);
    }

    const zoneConfig: CombatZoneCoordinates = {
      dimension: 'minecraft:overworld',
      plazaSafeBounds: { min: { x: 35.01, y: 2, z: 18 }, max: { x: 36, y: 7, z: 23 } },
      arenaBounds: { min: { x: 8, y: 3, z: 7 }, max: { x: 35, y: 23, z: 34 } },
      arenaPublicBounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 43, y: 24, z: 43 } },
      arenaFloorSections: [{ min: { x: 10, y: 3, z: 12 }, max: { x: 32, y: 23, z: 29 } }],
      arenaTeamSpawns: {
        team_a: [{ x: 18, y: 4, z: 18 }, { x: 19, y: 4, z: 19 }],
        team_b: [{ x: 24, y: 4, z: 24 }, { x: 25, y: 4, z: 25 }],
      },
      safePlazaSpawn: { x: 35.5, y: 3, z: 20.5 },
      arenaSpectatorSpawn: { x: 35.5, y: 3, z: 20.5 },
      arenaCheckpoint: { x: 35, y: 2, z: 20 },
    };

    const resolver = (id: string) => players.find(p => p.id === id || platform.account(p) === id);
    const native = createBedrockCombatEnvironmentPort(resolver);
    let healthAvailable = true;
    let financialQualified = true;

    installFinancialGameplay(platform);
    installCivicGuard(authorizedCivicArenaAttack);
    const installRes = installCombatAndBountySubsystem(platform, {
      zoneConfig,
      financialPort: { get isQualified() { return financialQualified; } },
      nativeCustodyPort: { isQualified: true },
      combatLogPort: { isQualified: true },
      recoveryStorage: new MockStoragePort(),
      playerResolver: resolver,
      combatEnvPort: {
        ...native,
        getPlayerHealth: (id: string) => healthAvailable ? native.getPlayerHealth(id) : undefined,
        isArenaCustodyQualified: () => true,
      },
      arenaCheckpointService: {
        prepare: async () => {},
        activate: async () => {},
        countdown: async () => {},
        finish: () => {},
        announceFight: () => {},
      },
    });
    assert.equal(installRes.operational, true);

    const landClaimBeforeHurt = (ev: any) => {
      if (claimCombatDenied(ev.hurtEntity, ev.damageSource, true, nestedClaimAt, { currentTick: system.currentTick, claims })) {
        ev.cancel = true;
      }
    };
    beforeHurt.listeners.unshift(landClaimBeforeHurt);
    beforeHurt.subscribe(landClaimBeforeHurt);

    const finance = financialServices()!;
    finance.combat.joinArena(platform.account(fighterA), '1v1', 5, 1, 1000, () => true);
    const q2 = finance.combat.joinArena(platform.account(fighterB), '1v1', 5, 1, 1000, () => true);
    const match = restoreLegacyArena(finance.gateway,q2.matchId!);
    system.currentTick = 310;
    await finance.arena!.admit(match);
    assert.ok(getCivicArenaCombatLease());

    const guard1Tick = intervals.find(row => row.ticks === 1)!;
    const interval20Tick = intervals.filter(row => row.ticks === 20).at(-1)!;

    // 1. Unhealthy financial readiness suspends lease via 20-tick interval while 1-tick guard keeps enforcing pit boundaries.
    financialQualified = false;
    system.currentTick = 320;
    interval20Tick.fn();
    assert.equal(getCivicArenaCombatLease(), null);
    fighterA.location = { x: 2, y: 8, z: 2 };
    system.currentTick = 321;
    guard1Tick.fn();
    assert.deepEqual(fighterA.location, zoneConfig.arenaTeamSpawns!.team_a[0]);
    assert.equal(getCivicArenaCombatLease(), null);
    const unhealthyEv = { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(unhealthyEv);
    assert.equal(unhealthyEv.cancel, true);

    financialQualified = true;
    system.currentTick = 340;
    interval20Tick.fn();
    assert.ok(getCivicArenaCombatLease());

    // 2. Fenced installationFailure immediately clears lease and denies damage, while 1-tick guard still enforces boundaries.
    healthAvailable = false;
    const triggerFenceEv = { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false };
    beforeHurt.emit(triggerFenceEv);
    assert.equal(triggerFenceEv.cancel, true);
    healthAvailable = true;
    assert.equal(getCivicArenaCombatLease(), null);

    fighterA.location = { x: 2, y: 8, z: 2 };
    fighterB.location = { x: 40, y: 8, z: 40 };
    system.currentTick = 341;
    guard1Tick.fn();
    assert.deepEqual(fighterA.location, zoneConfig.arenaTeamSpawns!.team_a[0]);
    assert.deepEqual(fighterB.location, zoneConfig.arenaTeamSpawns!.team_b[0]);
    assert.equal(getCivicArenaCombatLease(), null);

    const arrowFromA: any = {
      typeId: 'minecraft:arrow',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA } : undefined,
    };
    for (const ev of [
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'projectile', damagingProjectile: arrowFromA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'magic', damagingEntity: fighterA }, cancel: false },
    ]) {
      beforeHurt.emit(ev);
      assert.equal(ev.cancel, true);
    }

    // 3. Stale-generation guard ignores ticks after resetCombatSubsystemForTesting().
    resetCombatSubsystemForTesting();
    fighterA.location = { x: 2, y: 8, z: 2 };
    system.currentTick = 342;
    guard1Tick.fn();
    assert.deepEqual(fighterA.location, { x: 2, y: 8, z: 2 });
  } finally {
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    resetCivicGuardForTesting();
    resetCivicArenaCombat();
    world.getDynamicProperty = oldGet;
    (world as any).setDynamicProperty = oldSet;
    (world as any).getDynamicPropertyIds = oldIds;
    world.getAllPlayers = oldGetAllPlayers;
    (world as any).getDimension = oldGetDimension;
    Object.assign(world.beforeEvents as any, oldBefore);
    Object.assign(world.afterEvents as any, oldAfter);
    system.currentTick = oldTick;
    system.run = oldRun;
    system.runInterval = oldRunInterval;
    system.clearRun = oldClearRun;
    system.sendScriptEvent = oldSendScriptEvent;
  }
});

test('one fighter with an obstructed return does not stop the guard returning the other fighter, keeps PvP fenced and throttles identical warnings', async () => {
  const townZone: CivicZone = {
    id: 'civic:town', kind: 'town', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, y: -64, z: -100 }, max: { x: 100, y: 319, z: 100 }, fixtures: [],
  };
  const arenaZone: CivicZone = {
    id: 'civic:arena', kind: 'arena', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, y: 0, z: 0 }, max: { x: 42, y: 23, z: 42 }, fixtures: [],
  };
  const townClaim = {
    id: 'civic:town', owner: 'Server', name: 'Central Town', dimension: 'minecraft:overworld',
    min: { x: -100, z: -100 }, max: { x: 100, z: 100 }, baseY: -29,
    flags: { interact: true, tnt: false, pvp: false }, civicManaged: true, civicKind: 'town',
  };
  const arenaClaim = {
    id: 'civic:arena', owner: 'Server', name: 'Colosseum', dimension: 'minecraft:overworld',
    min: { x: 0, z: 0 }, max: { x: 42, z: 42 }, baseY: 35,
    flags: { interact: true, tnt: false, pvp: false }, civicManaged: true, civicKind: 'arena',
  };
  const claims = [townClaim, arenaClaim];
  const nestedClaimAt = (loc: any, dim: string) =>
    claims
      .filter(c => c.dimension === dim && loc.x >= c.min.x && loc.x <= c.max.x && loc.z >= c.min.z && loc.z <= c.max.z && loc.y >= c.baseY - 35)
      .sort((a, b) => (a.max.x - a.min.x + 1) * (a.max.z - a.min.z + 1) - (b.max.x - b.min.x + 1) * (b.max.z - b.min.z + 1))[0];

  const oldGet = world.getDynamicProperty;
  const oldSet = (world as any).setDynamicProperty;
  const oldIds = (world as any).getDynamicPropertyIds;
  const oldGetAllPlayers = world.getAllPlayers;
  const oldGetDimension = (world as any).getDimension;
  const oldBefore = { ...(world.beforeEvents as any) };
  const oldAfter = { ...(world.afterEvents as any) };
  const oldTick = system.currentTick;
  const oldRun = system.run;
  const oldRunInterval = system.runInterval;
  const oldClearRun = system.clearRun;
  const oldSendScriptEvent = system.sendScriptEvent;
  const oldWarn = console.warn;
  const warnings: string[] = [];

  const props = new Map<string, unknown>([[CIVIC_KEY, JSON.stringify([townZone, arenaZone])]]);
  world.getDynamicProperty = (k: string) => props.get(k) as any;
  (world as any).setDynamicProperty = (k: string, v: unknown) => (v === undefined ? props.delete(k) : props.set(k, v));
  (world as any).getDynamicPropertyIds = () => [...props.keys()];
  const beforeHurt = makeEventSignal();
  (world.beforeEvents as any).entityHurt = beforeHurt;
  (world.afterEvents as any).entityHurt = makeEventSignal();
  (world.afterEvents as any).entityDie = makeEventSignal();
  (world.afterEvents as any).playerLeave = makeEventSignal();
  (world.afterEvents as any).playerSpawn = makeEventSignal();
  (world.afterEvents as any).playerDimensionChange = makeEventSignal();
  (world.afterEvents as any).entitySpawn = makeEventSignal();

  const fighterA = makeArenaPlayer('pA', 'FighterA', { x: 18, y: 4, z: 18 });
  const fighterB = makeArenaPlayer('pB', 'FighterB', { x: 24, y: 4, z: 24 });
  const players = [fighterA, fighterB];
  world.getAllPlayers = () => players;
  let obstructA = false;
  (world as any).getDimension = () => ({
    // After admission, a block occupies fighter A's assigned start so A's return fails.
    getBlock: (p: any) => obstructA && p.x === 18 && p.y === 4 && p.z === 18
      ? { isAir: false, isSolid: true, typeId: 'minecraft:stone' }
      : { isAir: true, isSolid: true, typeId: 'minecraft:stone' },
    getEntities: () => [],
    runCommand: () => {},
  });

  const intervals: Array<{ id: number; fn: Function; ticks: number }> = [];
  let nextIntervalId = 1;
  system.currentTick = 300;
  system.run = (fn: Function) => { fn(); return 0; };
  system.runInterval = (fn: Function, ticks: number) => {
    const id = nextIntervalId++;
    intervals.push({ id, fn, ticks });
    return id;
  };
  system.clearRun = (id: number) => {
    const idx = intervals.findIndex(row => row.id === id);
    if (idx >= 0) intervals.splice(idx, 1);
  };
  system.sendScriptEvent = (id: string, message: string) => {
    if (id === CIVIC_ARENA_COMBAT_EVENT) {
      handleCivicArenaCombatEvent({ id, sourceType: ScriptEventSource.Server, message }, system.currentTick, claims, true);
    }
  };

  try {
    console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(' ')); };
    resetCivicArenaCombat();
    resetCivicGuardForTesting();
    resetFinancialGameplayForTesting();
    resetCombatSubsystemForTesting();

    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine(storage, escrow, inventory as any, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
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
    for (const p of players) {
      const acc = platform.account(p);
      engine.getOrCreateAccount(acc, p.name);
      inventory.registerPlayer(p);
      inventory.addDiamonds(acc, 5);
      assert.equal(engine.deposit(acc, 5).ok, true);
    }

    const zoneConfig: CombatZoneCoordinates = {
      dimension: 'minecraft:overworld',
      plazaSafeBounds: { min: { x: 35.01, y: 2, z: 18 }, max: { x: 36, y: 7, z: 23 } },
      arenaBounds: { min: { x: 8, y: 3, z: 7 }, max: { x: 35, y: 23, z: 34 } },
      arenaPublicBounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 43, y: 24, z: 43 } },
      arenaFloorSections: [{ min: { x: 10, y: 3, z: 12 }, max: { x: 32, y: 23, z: 29 } }],
      arenaTeamSpawns: {
        team_a: [{ x: 18, y: 4, z: 18 }, { x: 19, y: 4, z: 19 }],
        team_b: [{ x: 24, y: 4, z: 24 }, { x: 25, y: 4, z: 25 }],
      },
      safePlazaSpawn: { x: 35.5, y: 3, z: 20.5 },
      arenaSpectatorSpawn: { x: 35.5, y: 3, z: 20.5 },
      arenaCheckpoint: { x: 35, y: 2, z: 20 },
    };

    const resolver = (id: string) => players.find(p => p.id === id || platform.account(p) === id);
    const native = createBedrockCombatEnvironmentPort(resolver);
    let healthAvailable = true;
    let financialQualified = true;

    installFinancialGameplay(platform);
    installCivicGuard(authorizedCivicArenaAttack);
    const installRes = installCombatAndBountySubsystem(platform, {
      zoneConfig,
      financialPort: { get isQualified() { return financialQualified; } },
      nativeCustodyPort: { isQualified: true },
      combatLogPort: { isQualified: true },
      recoveryStorage: new MockStoragePort(),
      playerResolver: resolver,
      combatEnvPort: {
        ...native,
        getPlayerHealth: (id: string) => healthAvailable ? native.getPlayerHealth(id) : undefined,
        isArenaCustodyQualified: () => true,
      },
      arenaCheckpointService: {
        prepare: async () => {},
        activate: async () => {},
        countdown: async () => {},
        finish: () => {},
        announceFight: () => {},
      },
    });
    assert.equal(installRes.operational, true);

    const landClaimBeforeHurt = (ev: any) => {
      if (claimCombatDenied(ev.hurtEntity, ev.damageSource, true, nestedClaimAt, { currentTick: system.currentTick, claims })) {
        ev.cancel = true;
      }
    };
    beforeHurt.listeners.unshift(landClaimBeforeHurt);
    beforeHurt.subscribe(landClaimBeforeHurt);

    const finance = financialServices()!;
    finance.combat.joinArena(platform.account(fighterA), '1v1', 5, 1, 1000, () => true);
    const q2 = finance.combat.joinArena(platform.account(fighterB), '1v1', 5, 1, 1000, () => true);
    const match = restoreLegacyArena(finance.gateway,q2.matchId!);
    system.currentTick = 310;
    await finance.arena!.admit(match);
    assert.ok(getCivicArenaCombatLease());

    const guard1Tick = intervals.find(row => row.ticks === 1)!;

    const admitted = finance.gateway.read<any>(`arena:match:${q2.matchId}`)!;
    assert.equal(admitted.participants[0].playerId, platform.account(fighterA), 'Fighter A must be checked before fighter B');
    const startB = zoneConfig.arenaTeamSpawns!.team_b[0];
    const boundaryWarnings = () => warnings.filter(w => w.includes('ARENA_RETURN_UNAVAILABLE'));

    // Fighter A leaves the pit and its start is obstructed; fighter B also leaves the pit.
    obstructA = true;
    fighterA.location = { x: 2, y: 8, z: 2 };
    fighterB.location = { x: 40, y: 8, z: 40 };
    system.currentTick = 321;
    guard1Tick.fn();
    assert.deepEqual(fighterB.location, startB, 'B is returned in the same pass even though A failed first');
    assert.deepEqual(fighterA.location, { x: 2, y: 8, z: 2 }, 'A is not forced onto an obstructed start');
    assert.equal(getCivicArenaCombatLease(), null, 'The boundary fault fences the PvP lease');
    assert.equal(boundaryWarnings().length, 1);

    // The fault persists for 10 seconds: B keeps being enforced every tick, warnings stay throttled.
    for (let tick = 322; tick <= 520; tick++) {
      if (tick === 400) fighterB.location = { x: 40, y: 8, z: 40 };
      system.currentTick = tick;
      guard1Tick.fn();
      if (tick === 400) assert.deepEqual(fighterB.location, startB, 'B is still returned while the A fault persists');
    }
    assert.equal(getCivicArenaCombatLease(), null);
    assert.equal(boundaryWarnings().length, 1, 'Identical boundary warnings are throttled');
    system.currentTick = 521;
    guard1Tick.fn();
    assert.equal(boundaryWarnings().length, 2, 'The warning repeats after the interval');
    assert.match(boundaryWarnings()[1], /\(199 boundary warnings suppressed\)/);

    // Clearing the position fault does not lift the fence: the lease stays clear and PvP stays denied.
    obstructA = false;
    fighterA.location = { x: 20, y: 4, z: 20 };
    system.currentTick = 522;
    guard1Tick.fn();
    assert.equal(getCivicArenaCombatLease(), null);
    const arrowFromA: any = {
      typeId: 'minecraft:arrow',
      getComponent: (id: string) => id === 'minecraft:projectile' ? { owner: fighterA } : undefined,
    };
    for (const ev of [
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'entityAttack', damagingEntity: fighterA }, cancel: false },
      { hurtEntity: fighterB, damage: 4, damageSource: { cause: 'projectile', damagingProjectile: arrowFromA }, cancel: false },
    ]) {
      beforeHurt.emit(ev);
      assert.equal(ev.cancel, true);
    }
  } finally {
    resetCombatSubsystemForTesting();
    resetFinancialGameplayForTesting();
    resetCivicGuardForTesting();
    resetCivicArenaCombat();
    world.getDynamicProperty = oldGet;
    (world as any).setDynamicProperty = oldSet;
    (world as any).getDynamicPropertyIds = oldIds;
    world.getAllPlayers = oldGetAllPlayers;
    (world as any).getDimension = oldGetDimension;
    Object.assign(world.beforeEvents as any, oldBefore);
    Object.assign(world.afterEvents as any, oldAfter);
    system.currentTick = oldTick;
    system.run = oldRun;
    system.runInterval = oldRunInterval;
    system.clearRun = oldClearRun;
    system.sendScriptEvent = oldSendScriptEvent;
    console.warn = oldWarn;
  }
});
