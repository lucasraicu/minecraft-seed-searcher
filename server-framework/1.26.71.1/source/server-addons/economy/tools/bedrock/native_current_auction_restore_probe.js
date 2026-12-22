// Disposable restored-world verification. Never imported by a gameplay pack.
import {auctionFaultStore} from './native_auction_failure_cases.js';
import {world,system} from '@minecraft/server';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {MinecraftCrownItemFactory} from '../../src/runtime/crown_items.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
system.run(async()=>{
 const receipt={probe:'native-claim-stopped-restore-v1',status:'FAIL',restoredDays:0,replayNativeWrites:0,errors:[],liveWorldModified:false};
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('restored_claims',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:100,z:143}});await wait(10);
  const engine=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'}),loaded=engine.initialize();
  if(!loaded.ok)throw Error(loaded.error.message);
  if(!engine.getDiagnostics().invariantHolds)throw Error('Restored backing invariant failed');
  const custody=JSON.parse(String(world.getDynamicProperty('economy:qualification_reward_custody'))),factory=new MinecraftCrownItemFactory();
  if(!Array.isArray(custody)||custody.length<24)throw Error('Physical custody manifest missing');
  const days=new Set();
  for(const entry of custody){
   const item=dimension.getBlock(entry.position)?.getComponent('minecraft:inventory')?.container?.getItem(entry.slot);
   if(!item||JSON.stringify(factory.inspect(item))!==JSON.stringify(entry.observed))throw Error(`Physical reward changed after stopped backup/restore on day${entry.day}`);
   days.add(entry.day);
  }
  const claims=[...engine.getLedger().auctionClaims.values()];
  if(claims.length!==24||claims.some(claim=>claim.status!=='CLAIMED'))throw Error('Restored claims are not all finalized');
  for(const claim of claims){
   const replay=engine.deliverCrownClaim(claim.winnerAccountId,claim.id,{day:claim.day,manifest:'no native redelivery permitted',nativeQualified:false,hasCapacity:false,deliver:()=>{receipt.replayNativeWrites++;return 'DELIVERED';}},claim.settledAt+1);
   if(!replay.ok)throw Error(replay.error.message);
  }
  if(days.size!==24||receipt.replayNativeWrites!==0)throw Error('Restored reward population or replay check failed');
  const faultClaims=JSON.parse(String(world.getDynamicProperty('qualification:auction_fault_claims'))),fault=new EconomyEngine(auctionFaultStore(),{},new MinecraftInventory(),{storageBackend:'cow'});
  if(!Array.isArray(faultClaims)||faultClaims.length!==2||!fault.initialize().ok)throw Error('Stopped uncertain-claim namespace missing');
  let faultWrites=0;
  for(const claim of faultClaims){
   const replay=fault.deliverCrownClaim(claim.winnerAccountId,claim.id,{day:claim.day,manifest:'no native replay',nativeQualified:true,hasCapacity:true,deliver:()=>{faultWrites++;return 'DELIVERED';}},claim.settledAt+1);
   if(replay.ok)throw Error('Stopped uncertain claim replay was accepted');
  }
  if(faultWrites!==0||!fault.getDiagnostics().invariantHolds)throw Error('Stopped uncertain claims duplicated native writes or broke backing');
  receipt.nativePartialAndInterruptedStoppedReplayBlocked=true;
  receipt.restoredDays=days.size;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));
});
