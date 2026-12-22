import { world, system, GameMode } from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {
  SURVEYOR_NAME,
  isMapSurveyor,
  markMapSurveyor,
  gameplayPlayers,
  afterGameplaySpawn,
  isSurveyorDeparture,
  installSurveyorProtection,
} from '../source/server-addons/economy/src/runtime/map_surveyor_identity.js';
import {
  MAP_SURVEYOR_NAME,
  hasServerActorName,
} from '../source/server-addons/economy/src/core/server_actor_names.js';
import {
  isMapSurveyor as vcmcIsMapSurveyor,
  isGameplayPlayer as vcmcIsGameplayPlayer,
  ignoreSurveySpawn,
  ignoreSurveyLeave,
  voicePlayers,
} from '../packages/safety-2/behavior_packs/pack_3960504b-f277-484b-9c7b-c865e19bc50e/scripts/map-surveyor.js';

const AREA_NAME = 'surveyor_probe_area';
const ORIGIN = { x: 120, y: 80, z: 120 };
const wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
const assert = (value, message) => {
  if (!value) throw Error(message);
};
const idsOf = (players) => players.map((p) => p.id).sort();
const sameIds = (actual, expected) =>
  actual.length === expected.length && actual.every((id, idx) => id === expected[idx]);

system.run(async () => {
  const receipt = {
    probe: 'native-surveyor-probe-v1',
    status: 'FAIL',
    checks: {},
    errors: [],
    productionServicesTested: false,
    rankingTested: false,
    voicePluginRuntimeTested: false,
  };
  const trackedActors = [];
  const spawnRecords = new Map();
  const spawnSub = world.afterEvents.playerSpawn.subscribe((event) => {
    const player = event.player;
    const record = {
      name: player.name,
      initialSpawn: event.initialSpawn,
      afterSpawnCount: 0,
    };
    spawnRecords.set(player.id, record);
    afterGameplaySpawn(player, () => {
      record.afterSpawnCount += 1;
    });
  });

  try {
    assert(
      SURVEYOR_NAME === MAP_SURVEYOR_NAME && SURVEYOR_NAME === 'TownMapSurveyor',
      'Unexpected surveyor constant: ' + SURVEYOR_NAME
    );
    assert(
      hasServerActorName(SURVEYOR_NAME) && !hasServerActorName('ProbeControlPlayer'),
      'hasServerActorName classification mismatch'
    );
    installSurveyorProtection();
    receipt.checks.identityConstantsAndProtectionInstalled = true;

    const dimension = world.getDimension('minecraft:overworld');
    await world.tickingAreaManager.createTickingArea(AREA_NAME, {
      dimension,
      from: { x: 112, y: 76, z: 112 },
      to: { x: 128, y: 88, z: 128 },
    });
    await wait(3);

    for (let x = 116; x <= 124; x++) {
      for (let z = 116; z <= 124; z++) {
        dimension.getBlock({ x, y: 79, z }).setType('minecraft:stone');
      }
    }
    for (let x = 118; x <= 122; x++) {
      for (let z = 118; z <= 122; z++) {
        for (let y = 80; y <= 81; y++) {
          dimension.getBlock({ x, y, z }).setType('minecraft:air');
        }
      }
    }

    // Phase 1: Spawn marked surveyor + normal control player.
    const surveyor = gameTest.spawnSimulatedPlayer(
      { dimension, x: ORIGIN.x, y: ORIGIN.y, z: ORIGIN.z },
      SURVEYOR_NAME,
      GameMode.Survival
    );
    trackedActors.push(surveyor);
    markMapSurveyor(surveyor);

    const control = gameTest.spawnSimulatedPlayer(
      { dimension, x: ORIGIN.x + 2, y: ORIGIN.y, z: ORIGIN.z },
      'ProbeControlPlayer',
      GameMode.Survival
    );
    trackedActors.push(control);
    await wait(3);

    assert(surveyor.isValid && control.isValid, 'Phase 1 simulated actors did not stay valid');
    assert(surveyor.name === SURVEYOR_NAME, 'Marked surveyor lost production name');
    assert(
      surveyor.hasTag('economy:map_surveyor:' + surveyor.id),
      'Marked surveyor missing native ID tag'
    );
    assert(
      isMapSurveyor(surveyor) && vcmcIsMapSurveyor(surveyor) && !vcmcIsGameplayPlayer(surveyor),
      'Marked surveyor was not recognized by Economy/VCMC filters'
    );
    assert(
      !isMapSurveyor(control) && !vcmcIsMapSurveyor(control) && vcmcIsGameplayPlayer(control),
      'Control player was misclassified as surveyor'
    );

    let markRejected = false;
    try {
      markMapSurveyor(control);
    } catch {
      markRejected = true;
    }
    assert(markRejected, 'markMapSurveyor accepted non-surveyor player name');

    const allPhase1 = idsOf(world.getAllPlayers());
    assert(
      sameIds(allPhase1, [control.id, surveyor.id].sort()),
      'Unexpected native player set in Phase 1: ' + JSON.stringify(allPhase1)
    );
    assert(
      sameIds(idsOf(gameplayPlayers()), [control.id]),
      'gameplayPlayers() did not filter marked surveyor'
    );
    assert(
      sameIds(idsOf(voicePlayers(world)), [control.id]),
      'VCMC voicePlayers(world) did not filter marked surveyor'
    );

    let directMarkedCalls = 0;
    afterGameplaySpawn(surveyor, () => {
      directMarkedCalls += 1;
    });
    await wait(2);
    assert(directMarkedCalls === 0, 'Direct afterGameplaySpawn ran for marked surveyor');
    assert(
      spawnRecords.get(surveyor.id)?.afterSpawnCount === 0,
      'Native playerSpawn afterGameplaySpawn ran for marked surveyor'
    );
    assert(
      spawnRecords.get(control.id)?.afterSpawnCount === 1,
      'Native playerSpawn afterGameplaySpawn missed control player'
    );
    assert(
      ignoreSurveySpawn(surveyor) === true && ignoreSurveySpawn(control) === false,
      'VCMC ignoreSurveySpawn did not distinguish surveyor vs control'
    );
    receipt.checks.markedSurveyorAndNativeFiltering = true;
    receipt.checks.vcmcVoicePlayersFilterMarked = true;

    // Phase 2: Disconnect marked surveyor and verify departure tracking + cleanup.
    const surveyorId = surveyor.id;
    surveyor.disconnect();
    await wait(2);

    assert(!surveyor.isValid, 'Surveyor remained valid after disconnect');
    assert(
      !world.getAllPlayers().some((p) => p.id === surveyorId),
      'Disconnected surveyor still present in world.getAllPlayers()'
    );
    assert(
      isSurveyorDeparture(surveyorId) && !isSurveyorDeparture(control.id),
      'Surveyor departure tracking failed on playerLeave'
    );
    assert(
      ignoreSurveyLeave(surveyorId) === true &&
        ignoreSurveyLeave(surveyorId) === false &&
        ignoreSurveyLeave(control.id) === false,
      'VCMC ignoreSurveyLeave cleanup state mismatch'
    );
    await wait(22);
    assert(
      !isSurveyorDeparture(surveyorId),
      'Surveyor departure entry did not expire after 20 ticks'
    );
    receipt.checks.disconnectAndDepartureCleanup = true;

    // Phase 3: Unmarked same-name actor must be treated as gameplay/voice player,
    // and delayed spawn guards must suppress callbacks if actor disconnects pre-tick.
    const unmarked = gameTest.spawnSimulatedPlayer(
      { dimension, x: ORIGIN.x - 2, y: ORIGIN.y, z: ORIGIN.z },
      SURVEYOR_NAME,
      GameMode.Survival
    );
    trackedActors.push(unmarked);
    await wait(3);

    assert(unmarked.isValid && unmarked.name === SURVEYOR_NAME, 'Unmarked same-name actor invalid');
    assert(
      !isMapSurveyor(unmarked) && !vcmcIsMapSurveyor(unmarked) && vcmcIsGameplayPlayer(unmarked),
      'Unmarked same-name actor was wrongly classified as marked surveyor'
    );
    assert(ignoreSurveySpawn(unmarked) === false, 'VCMC ignoreSurveySpawn accepted unmarked actor');

    const expectedBoth = [control.id, unmarked.id].sort();
    assert(
      sameIds(idsOf(gameplayPlayers()), expectedBoth),
      'gameplayPlayers() dropped unmarked same-name actor'
    );
    assert(
      sameIds(idsOf(voicePlayers(world)), expectedBoth),
      'VCMC voicePlayers(world) dropped unmarked same-name actor'
    );
    assert(
      spawnRecords.get(unmarked.id)?.afterSpawnCount === 1,
      'Delayed afterGameplaySpawn did not fire for unmarked same-name actor'
    );
    receipt.checks.unmarkedSameNameDistinguished = true;

    let sameTickDisconnectCalls = 0;
    afterGameplaySpawn(unmarked, () => {
      sameTickDisconnectCalls += 1;
    });
    unmarked.disconnect();
    await wait(3);
    assert(
      sameTickDisconnectCalls === 0,
      'Delayed afterGameplaySpawn ran after actor disconnected before next tick'
    );

    let invalidCalls = 0;
    afterGameplaySpawn(unmarked, () => {
      invalidCalls += 1;
    });
    await wait(2);
    assert(invalidCalls === 0, 'afterGameplaySpawn ran for already-disconnected actor');
    receipt.checks.delayedSpawnGuards = true;

    // Phase 4: Disconnect remaining control actor and verify zero leftovers.
    control.disconnect();
    await wait(3);

    assert(world.getAllPlayers().length === 0, 'Leftover players in world.getAllPlayers()');
    assert(gameplayPlayers().length === 0, 'Leftover players in gameplayPlayers()');
    assert(voicePlayers(world).length === 0, 'Leftover players in voicePlayers(world)');
    const nearbyEntities = dimension.getEntities({ location: ORIGIN, maxDistance: 16 });
    assert(
      nearbyEntities.length === 0,
      'Leftover entities near test origin: ' + nearbyEntities.map((e) => e.typeId).join(',')
    );
    receipt.checks.zeroLeftovers = true;
    receipt.status = 'PASS';
  } catch (error) {
    receipt.errors.push(String(error instanceof Error ? error.stack || error.message : error));
  } finally {
    for (const actor of trackedActors) {
      try {
        if (actor?.isValid) actor.disconnect();
      } catch {}
    }
    try {
      if (world.tickingAreaManager.getTickingArea(AREA_NAME)) {
        await world.tickingAreaManager.removeTickingArea(AREA_NAME);
      }
    } catch {}
    try {
      world.afterEvents.playerSpawn.unsubscribe(spawnSub);
    } catch {}
    console.warn('[ECONOMY_RECEIPT]' + JSON.stringify(receipt));
  }
});
