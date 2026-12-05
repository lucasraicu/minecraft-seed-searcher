import {world,ItemStack,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {CIVIC_CATALOG} from '../../server-addons/economy/src/runtime/civic_catalog.js';
import {surveyCivicPlacement} from '../../server-addons/economy/src/runtime/civic_placement.js';
import {civicPlacementZone,verifyCivicPlacement} from '../../server-addons/economy/src/runtime/civic_structures.js';
import {saveCivicZone,waitForCivicRegistration} from '../../server-addons/economy/src/runtime/civic_zones.js';
import {previewCivicRelocation,assertRelocationActors,moveCivicActor,placementActors} from '../../server-addons/economy/src/runtime/civic_relocation.js';
import {previewGazeboHost,configureGazeboHost,gazeboHostState,reconcileGazeboHost,gazeboHostAnchor,previewGazeboHosts,configureGazeboHosts,isBountyHost,bountyHostAvailable} from '../../server-addons/economy/src/runtime/gazebo_host.js';
import {assert,wait} from './native_support.js';

/** Actual native adapters; forms and device rendering remain separate checks. */
export async function qualifySetupUsability(platform:EconomyPlatform,player:Player,receipt:any):Promise<void>{
 const dimension=world.getDimension('minecraft:overworld'),placement={kind:'gazebo' as const,origin:{x:48,y:80,z:48},rotation:0 as const},zone=civicPlacementZone(placement);
 for(let x=53;x<=57;x++)for(let z=53;z<=57;z++)dimension.getBlock({x,y:80,z})!.setType('minecraft:stone');
 const cow=dimension.spawnEntity('minecraft:cow',{x:54.5,y:81,z:54.5}),item=dimension.spawnItem(new ItemStack('minecraft:diamond',7),{x:56.5,y:81,z:55.5}),ids=[cow.id,item.id];
 const rows=previewCivicRelocation(zone,platform.bank.getState());assert(rows.length===2&&ids.every(id=>rows.some(row=>row.id===id)),'Native placement relocation missed an original actor');
 for(const row of rows){assertRelocationActors(zone,rows);row.state='MOVING';moveCivicActor(zone,row,platform.bank.getState());row.state='MOVED';}
 assertRelocationActors(zone,rows);assert(placementActors(zone).length===0&&cow.id===ids[0]&&item.id===ids[1]&&cow.isValid&&item.isValid,'Native placement relocation changed or lost an identity');
 const stack=item.getComponent('minecraft:item')?.itemStack;assert(stack?.typeId==='minecraft:diamond'&&stack.amount===7,'Native relocation changed the dropped original stack');
 receipt.checks.nativeCivicOriginalActorRelocation=true;

 world.structureManager.place(CIVIC_CATALOG.gazebo.asset,dimension,placement.origin,{includeBlocks:true,includeEntities:false,integrity:1});await wait(2);verifyCivicPlacement(placement);saveCivicZone(zone);await waitForCivicRegistration(zone);
 const before=platform.engine.getLedger().generation,preview=previewGazeboHost(placement);configureGazeboHost(preview,player,()=>platform.bank.isMaintenance());
 const first=gazeboHostState(),host=first?.entityId?world.getEntity(first.entityId):undefined;assert(first?.phase==='READY'&&host&&gazeboHostAnchor(host),'Actual gazebo host was not registered with the shared service anchor');
 const health=host!.getComponent('minecraft:health')!.currentValue;host!.applyDamage(5);await wait(2);assert(host!.getComponent('minecraft:health')!.currentValue===health,'Native gazebo host damage protection failed');
 assert(reconcileGazeboHost()?.id===host!.id,'Native host reconnect created a different actor');
 let stale=false;try{configureGazeboHost(preview,player,()=>true,true);}catch{stale=true;}assert(stale,'Stale native host setup was accepted');
 configureGazeboHost(previewGazeboHost(placement),player,()=>platform.bank.isMaintenance(),true);const replacement=gazeboHostState();
 assert(replacement?.phase==='READY'&&replacement.entityId!==first!.entityId&&!world.getEntity(first!.entityId!),'Native host replacement retained its retired actor');
 assert(dimension.getEntities({type:'economy:lottery_host'}).length===1&&platform.engine.getLedger().generation===before,'Native host replacement duplicated an actor or changed financial state');
 assert(gazeboHostAnchor(world.getEntity(replacement!.entityId!)!)!==undefined,'Replacement host lost the shared gazebo service');
 receipt.checks.nativeGazeboStationaryProtectedHostReplacement=true;receipt.gazeboHostIdentity=replacement!.entityId;
 const hostPreview=previewGazeboHosts(placement), originalLocation={...player.location};
 configureGazeboHosts(hostPreview,player,()=>platform.bank.isMaintenance());
 const bountyState=gazeboHostState('bounties');
 const bounty=bountyState?.entityId?world.getEntity(bountyState.entityId):undefined;
 assert(bountyState?.phase==='READY'&&bounty&&isBountyHost(bounty),'Actual Bounties host did not register');
 assert(gazeboHostState()?.entityId===replacement!.entityId,'Adding Bounties replaced the saved Lottery host');
 assert(!gazeboHostAnchor(bounty)&&!isBountyHost(world.getEntity(replacement!.entityId!)!),'The two native host roles shared an interaction identity');
 configureGazeboHosts(previewGazeboHosts(placement),player,()=>platform.bank.isMaintenance());
 assert(reconcileGazeboHost('bounties')?.id===bounty.id&&dimension.getEntities({type:'economy:bounty_host'}).length===1,'Native Bounties setup replay duplicated or replaced its actor');
 player.teleport(hostPreview.bounties.approach,{dimension});
 assert(bountyHostAvailable(player,bounty),'The registered Bounties approach could not reach its host');
 player.teleport({x:placement.origin.x,y:hostPreview.bounties.approach.y,z:placement.origin.z},{dimension});
 assert(!bountyHostAvailable(player,bounty),'Bounties interaction accepted a distant player');
 player.teleport(originalLocation,{dimension});
 assert(platform.engine.getLedger().generation===before,'Bounties host setup changed financial state');
 let retired=false;
 try{surveyCivicPlacement({kind:'bounty',origin:{x:48,y:80,z:0},rotation:0});}
 catch(error){retired=error instanceof Error&&error.message.startsWith('The Bounty Board monument is retired.');}
 assert(retired,'The civic placement survey accepted the retired Bounty Board monument');
 receipt.checks.nativeRetiredBountyPlacementRefused=true;
 receipt.checks.nativeIndependentGazeboBountiesHost=true;
 receipt.bountyHostIdentity=bounty.id;
}
