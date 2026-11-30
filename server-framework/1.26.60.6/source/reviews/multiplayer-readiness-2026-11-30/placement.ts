import {world, system, GameMode, PlayerPermissionLevel} from '@minecraft/server';
import {spawnSimulatedPlayer} from '@minecraft/server-gametest';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {readColumnSetup, NativeColumnWitness} from '../../server-addons/economy/src/runtime/player_columns.js';
import {storefrontBindings} from '../../server-addons/economy/src/runtime/storefronts.js';
import {requestBankProtection, bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {civicZones, civicFixture, saveCivicZone, waitForCivicRegistration} from '../../server-addons/economy/src/runtime/civic_zones.js';
import {civicPlacementZone, verifyCivicPlacement} from '../../server-addons/economy/src/runtime/civic_structures.js';
import {gazeboHostState, gazeboHostAnchor, reconcileGazeboHost} from '../../server-addons/economy/src/runtime/gazebo_host.js';
import {ARENA_PROFILE} from '../../server-addons/economy/src/runtime/arena_profile.js';
import {persistArenaPlacement, verifyPlacedArena} from '../../server-addons/economy/src/gameplay/arena_setup_ui.js';

const wait = (ticks: number) => new Promise<void>(resolve => system.runTimeout(resolve, ticks));
function requireCheck(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
system.run(async () => {
  const result = {probe:'multiplayer-placement', status:'FAIL', checks:{} as Record<string, unknown>, errors:[] as string[]};
  let operator;
  try {
    const dim = world.getDimension('minecraft:overworld');
    for (const [name, from, to] of [
      ['bank', {x:0,y:75,z:0}, {x:79,y:120,z:79}],
      ['arena', {x:96,y:75,z:96}, {x:143,y:120,z:143}]
    ] as const) {
      await world.tickingAreaManager.createTickingArea('p2p_'+name,{dimension:dim,from,to});
    }
    await wait(10);
    configureBankLayout(BANK_LAYOUT);
    const platform = createPlatform(), bank = platform.bank.getState();
    requireCheck(bank && platform.engine.getBankCommission()?.commissioned, 'Saved Central Bank commission missing');
    operator = spawnSimulatedPlayer({dimension:dim,x:16,y:82,z:18},'ReadinessSurveyor',GameMode.Creative);
    await wait(5);
    requireCheck(operator.playerPermissionLevel===PlayerPermissionLevel.Operator,'Survey operator unavailable');
    requestBankProtection(bank,false,BANK_LAYOUT);
    await wait(24);
    requireCheck(bankProtectionReady(bank,BANK_LAYOUT),'Bank protection acknowledgements missing');
    platform.bank.setMaintenance(operator,false);
    const registry = readColumnSetup(bank), shops = storefrontBindings(bank);
    requireCheck(registry.phase==='READY' && registry.columns.length===40 && shops.length===40,'Storage or shop registry incomplete');
    const witness = new NativeColumnWitness();
    const pairs = registry.columns.flatMap(c=>c.units);
    requireCheck(pairs.length===160,'Wrong number of chest pairs');
    for (const pair of pairs) {
      const check=witness.queryUnitWitness(bank.dimension,pair);
      requireCheck(check.size===54 && check.halvesMatched,'Unpaired storage chest');
    }
    platform.bank.refreshDisplays();
    for(const teller of BANK_LAYOUT.tellers) {
      const location = {x:teller.x,y:80+teller.y,z:teller.z};
      requireCheck(dim.getEntities({type:teller.typeId,location,maxDistance:.5}).some(e=>platform.bank.isTeller(e)),'Missing authorized teller');
    }
    requireCheck(!platform.bank.isMaintenance() && platform.engine.getDiagnostics().invariantHolds,'Bank closed or unbacked');
    result.checks.bank = {commissioned:true,open:true,shopBindings:shops.length,chestPairs:pairs.length,tellers:BANK_LAYOUT.tellers.length};
    for(const [kind,origin] of [['gazebo',{x:48,y:80,z:48}],['bounty',{x:48,y:80,z:0}]] as const) {
      const placement={kind,origin,rotation:0 as const}, expected=civicPlacementZone(placement);
      verifyCivicPlacement(placement);
      requireCheck(civicZones().some(z=>JSON.stringify(z)===JSON.stringify(expected)),kind+' registered bounds mismatch');
      requireCheck(expected.fixtures.length && expected.fixtures.every(f=>civicFixture(dim.getBlock(f)!)===f.service),kind+' service block missing');
      result.checks[kind]={origin,fixtures:expected.fixtures};
    }
    const host=reconcileGazeboHost();
    requireCheck(host && gazeboHostAnchor(host) && gazeboHostState()?.phase==='READY','Gazebo host has no authorized service anchor');
    result.checks.host={id:host.id,anchor:gazeboHostAnchor(host)};
    const arena={kind:'arena' as const,origin:{x:96,y:80,z:96},rotation:0 as const},zone=civicPlacementZone(arena);
    const arenaRecord={...arena,version:1 as const,dimension:dim.id,sourceSha256:ARENA_PROFILE.sourceSha256};
    if(!civicZones().some(z=>z.kind==='arena')) {
      world.structureManager.place('economy:arena_colosseum',dim,arena.origin,{includeBlocks:true,includeEntities:false,integrity:1});
      await wait(4);
      verifyPlacedArena(arenaRecord);
      persistArenaPlacement(arenaRecord);
      saveCivicZone(zone);
      await waitForCivicRegistration(zone);
    }
    verifyCivicPlacement(arena);
    verifyPlacedArena(arenaRecord);
    requireCheck(civicZones().some(z=>JSON.stringify(z)===JSON.stringify(zone)),'Arena protection or registration mismatch');
    result.checks.arena={origin:arena.origin,standingPositionsVerified:true,protected:true};
    result.status='PASS';
  } catch(error) {
    result.errors.push(String(error));
  } finally {
    try { operator?.disconnect(); } catch {}
    console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(result));
  }
});
