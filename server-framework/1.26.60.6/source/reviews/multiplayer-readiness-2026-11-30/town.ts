// Isolated commissioning entry, built together with the normal addon so each
// action observes the installed financial platform and the real pack namespace.
import '../../server-addons/economy/src/main.js';
import {world,system,BlockPermutation} from '@minecraft/server';
import {financialServices} from '../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {readColumnSetup,NativeColumnWitness} from '../../server-addons/economy/src/runtime/player_columns.js';
import {storefrontBindings,storefrontSlots,inspectStorefrontSlot,storefrontRevision,bindStorefront} from '../../server-addons/economy/src/runtime/storefronts.js';
import {requestBankProtection,bankProtectionReady} from '../../server-addons/economy/src/runtime/bank_protection_bridge.js';
import {civicZones,civicFixture,saveCivicZone,waitForCivicRegistration} from '../../server-addons/economy/src/runtime/civic_zones.js';
import {verifyCivicPlacement,civicPlacementZone,type CivicPlacement} from '../../server-addons/economy/src/runtime/civic_structures.js';
import {CIVIC_CATALOG} from '../../server-addons/economy/src/runtime/civic_catalog.js';
import {savedArenaPlacement} from '../../server-addons/economy/src/runtime/arena_height_move.js';
import {verifyPlacedArena} from '../../server-addons/economy/src/gameplay/arena_setup_ui.js';
import {loadCommissionedZoneConfig} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {gazeboHostState,gazeboHostAnchor,reconcileGazeboHost,gazeboHostPoints} from '../../server-addons/economy/src/runtime/gazebo_host.js';
import {wait,assert} from '../competitive-survival-2026-10-28/native_support.js';
system.run(async()=>{
 const result={probe:'multiplayer-town',status:'FAIL',checks:{} as Record<string,unknown>,errors:[] as string[]};
 const areas:string[]=[];
 try{
  const dim=world.getDimension('minecraft:overworld');
  for(const [name,minX,minZ,maxX,maxZ] of [['bank',-8,-8,40,44],['gazebo',35,42,99,110],['arena',-76,64,-26,116]] as const){
   const id='town_check_'+name;await world.tickingAreaManager.createTickingArea(id,{dimension:dim,from:{x:minX,y:-4,z:minZ},to:{x:maxX,y:48,z:maxZ}});areas.push(id);
  }
  await wait(25);
  const platform=financialServices()?.platform;assert(platform,'Production economy failed to start');
  const bank=platform.bank.getState();assert(bank&&platform.engine.getBankCommission()?.commissioned&&!platform.bank.isMaintenance(),'Saved bank is not commissioned and open');
  const registry=readColumnSetup(bank);assert(registry.phase==='READY'&&registry.columns.length===40,'Unfinished saved bank storage');
  const witness=new NativeColumnWitness();let pairs=0;
  for(const column of registry.columns){for(const unit of column.units){const w=witness.queryUnitWitness(bank.dimension,unit);assert(w.halvesMatched&&w.size===54,'Chest pair '+unit.unitId+' failed');pairs++;}if(pairs%32===0)await wait(1);}
  assert(pairs===160,'Missing bank storage pairs');
  const oldBindings=storefrontBindings(bank);
  // A server-side commissioning job owns this copied save. Give its entries
  // their own audit identity and avoid creating an artificial player account.
  const authorized=()=>assert(platform.bank.getState()?.structureHash===BANK_LAYOUT.structureHash&&platform.engine.getBankCommission()?.commissioned,'Bank changed during setup');
  authorized();
  // Existing numbered owners and fixtures retain their exact identities.
  const slots=storefrontSlots(bank),open=slots.filter(s=>!oldBindings.some(b=>b.slotId===s.slotId));
  for(const row of oldBindings)inspectStorefrontSlot(bank,row.slotId,true);
  for(const slot of open)inspectStorefrontSlot(bank,slot.slotId,false);
  const freeBays=registry.columns.filter(c=>!oldBindings.some(b=>b.stallId===c.stallId));
  assert(freeBays.length===open.length,'Unbound bay/fixture mismatch');
  for(const [i,slot] of open.entries()){
   const counter=dim.getBlock(slot.counter)!,shelf=dim.getBlock(slot.shelf)!;
   if(counter.isAir)counter.setType('economy:market_stall');
   if(shelf.isAir)shelf.setPermutation(BlockPermutation.resolve('minecraft:birch_shelf',{'minecraft:cardinal_direction':slot.facing}));
   const bay=Number(freeBays[i].columnId.slice('column_'.length));
   bindStorefront(bank,{bayNumber:bay,slotId:slot.slotId,expectedRevision:storefrontRevision(bank),operatorId:'server:staged-commissioning',now:Date.now()},authorized,()=>false);
   if(i%8===7)await wait(1);
  }
  requestBankProtection(bank,false,BANK_LAYOUT);await wait(25);assert(bankProtectionReady(bank,BANK_LAYOUT),'Bank protection unconfirmed');
  platform.bank.refreshDisplays();
  const tellerIds:string[]=[];
  for(const teller of BANK_LAYOUT.tellers){
   const location={x:bank.origin.x+teller.x,y:bank.origin.y+teller.y,z:bank.origin.z+teller.z};
   const actor=dim.getEntities({type:teller.typeId,location,maxDistance:.6}).find(e=>platform.bank.isTeller(e));
   assert(actor,'Bank teller missing');tellerIds.push(actor.id);
  }
  const bindings=storefrontBindings(bank);
  assert(bindings.length===40,'Incomplete shop registry');
  for(const slot of slots){
   const expected=bindings.find(row=>row.slotId===slot.slotId);
   assert(expected&&platform.bank.stallAt(dim.getBlock(slot.counter)!)?.id===expected.stallId&&platform.bank.stallAt(dim.getBlock(slot.shelf)!)?.id===expected.stallId,'Shop routing mismatch at '+slot.slotId);
  }
  result.checks.bank={origin:bank.origin,open:true,tellers:tellerIds.length,tellerIds,pairs,existingShops:oldBindings.length,connectedShops:bindings.length,counters:slots.map(s=>[s.counter.x,s.counter.y,s.counter.z])};
  const gazebo=gazeboHostState();assert(gazebo,'No registered gazebo host');verifyCivicPlacement(gazebo.placement);
  result.checks.hostFloor=Object.values(gazeboHostPoints(gazebo.placement)).map(p=>({floor:dim.getBlock({...p,y:p.y-1})?.typeId,feet:dim.getBlock(p)?.typeId}));
  const host=reconcileGazeboHost();assert(host&&host.id===gazebo.entityId&&gazeboHostAnchor(host),'Registered host unavailable');
  result.checks.gazebo={host:host.id,location:host.location,backup:gazeboHostAnchor(host),label:host.nameTag};
  const arena=savedArenaPlacement();verifyPlacedArena(arena);verifyCivicPlacement({...arena,kind:'arena'});
  const checkpoint=loadCommissionedZoneConfig()?.arenaCheckpoint;
  const entry=checkpoint&&dim.getBlock(checkpoint);
  assert(checkpoint&&(entry?.isSolid||entry?.typeId==='minecraft:bed'),'Configured arena entrance is missing');
  result.checks.arena={origin:arena.origin,rotation:arena.rotation,checkpoint};
  const existing=civicZones().find(z=>z.kind==='bounty');
  if(!existing){
   // Only place on level empty grass with empty approaches, no actors and no
   // overlap with an existing service footprint. The surrounding town is shared.
   let chosen:CivicPlacement|undefined;
   for(const z of [66,68,63,55,47,71,79,87,95,103])for(const x of [55,43,67,79,87]){
    if(chosen)break;
    const p:CivicPlacement={kind:'bounty',origin:{x,y:4,z},rotation:0},zone=civicPlacementZone(p);
    if(civicZones().some(zone2=>zone2.kind!=='town'&&zone.min.x-2<=zone2.max.x&&zone.max.x+2>=zone2.min.x&&zone.min.z-2<=zone2.max.z&&zone.max.z+2>=zone2.min.z))continue;
    if(dim.getEntities({location:{x:x+5.5,y:5,z:z+2.5},maxDistance:9}).length)continue;
    let free=true;
    for(let dx=-1;free&&dx<=11;dx++)for(let dz=-2;free&&dz<=6;dz++){
     if(dim.getBlock({x:x+dx,y:3,z:z+dz})?.typeId!=='minecraft:grass_block'){free=false;break;}
     for(let y=4;y<=12;y++)if(!dim.getBlock({x:x+dx,y,z:z+dz})?.isAir){free=false;break;}
    }
    if(free)chosen=p;
   }
   assert(chosen,'No unoccupied, level grass footprint available for a bounty board');
   world.structureManager.place(CIVIC_CATALOG.bounty.asset,dim,chosen.origin,{includeBlocks:true,includeEntities:false,integrity:1});
   await wait(3);verifyCivicPlacement(chosen);const zone=civicPlacementZone(chosen);saveCivicZone(zone);await waitForCivicRegistration(zone);
  }
  const bounty=civicZones().find(z=>z.kind==='bounty')!;assert(bounty?.fixtures.length===1&&civicFixture(dim.getBlock(bounty.fixtures[0])!)==='bounty','Uncommissioned bounty lectern');
  result.checks.bounty=bounty.fixtures[0];
  const diag=platform.engine.getDiagnostics();assert(diag.healthy&&diag.invariantHolds&&diag.discrepancyCoins===0,'Bank health or backing failed');result.checks.backed=true;
  result.status='PASS';
 }catch(error){result.errors.push(String(error));}finally{
  for(const id of areas)try{world.tickingAreaManager.removeTickingArea(id);}catch{}
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(result));
 }
});
