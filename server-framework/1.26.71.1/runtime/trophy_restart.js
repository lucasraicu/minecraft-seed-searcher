// The actual Economy gateway persists this synthetic test entitlement and its receipt.
// Use a chest to carry the original item across GameTest's change of player ID.
import {world,system,GameMode} from '@minecraft/server';
import * as gt from '@minecraft/server-gametest';
import {createPlatform} from '../source/server-addons/economy/src/runtime/platform.js';
import {CombatTrophies,queueTrophy} from '../source/server-addons/economy/src/core/combat_trophies.js';
import {prepareTrophy,observeTrophyDelivery} from '../source/server-addons/economy/src/runtime/combat_trophies.js';
const wait=n=>new Promise(r=>system.runTimeout(r,n)),require=(v,m)=>{if(!v)throw Error(m)};
const property='qualification:ct_trophy',poster='ct_fixture_poster',key='trophy:ct_fixture_poster:target:1';
system.run(async()=>{
 const r={status:'FAIL',errors:[],checks:{}};let player;
 try{
  const checkpoint=world.getDynamicProperty(property);r.cold=!!checkpoint;
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('ct_receipt_'+Number(r.cold),{dimension,from:{x:112,y:70,z:112},to:{x:143,y:95,z:143}});
  await wait(5);
  const platform=createPlatform(),gateway=platform.services.gateway,service=new CombatTrophies(gateway);
  const chest=dimension.getBlock({x:120,y:80,z:120});
  if(!r.cold){
   dimension.runCommand('fill 116 79 116 132 79 132 stone');
   require(chest.isAir,'Occupied witness');chest.setType('minecraft:chest');
  }
  await wait(3);
  const box=chest.getComponent('minecraft:inventory').container;
  require(box.size===27,'Single witness chest required');
  player=gt.spawnSimulatedPlayer({dimension,x:122.5,y:80,z:120.5},'CTTrophyPoster',GameMode.Survival);await wait(4);
  const inv=player.getComponent('minecraft:inventory').container;
  const now=Date.now();
  if(!r.cold){
   require(box.emptySlotsCount===27,'Unexpected witness contents');
   platform.engine.getOrCreateAccount(poster,'CTTrophyPoster');platform.engine.commit();
   gateway.transact({issuer:'qualification_trophies',sequence:1,body:{poster},now},draft=>{
    queueTrophy(draft,{key,poster,target:'00000000-0000-4000-8000-000000000002',hunter:'hunter',streak:7,timestamp:now});return {queued:true};
   });
   const [record]=service.records(poster),plan=prepareTrophy(player,record,{target:'CTTestRanger',hunter:'CTTestHunter'},()=>true);
   let writes=0;
   const outcome=service.claim(poster,key,{...plan,deliver:()=>{writes++;require(plan.deliver()==='DELIVERED','Delivery failed');throw Error('Simulated lost reply')}},now+1);
   require(writes===1&&outcome==='HELD','Lost response was not held');
   const held=service.records(poster)[0];
   require(observeTrophyDelivery(player,held,()=>true)===held.manifest,'Not exactly one matching receipt');
   const slot=Array.from({length:inv.size},(_,i)=>i).find(i=>inv.getItem(i)?.typeId==='ct:ranger_head');
   require(slot!==undefined,'Second skin mapping failed');
   inv.moveItem(slot,0,box);require(!inv.getItem(slot)&&box.emptySlotsCount===26,'Escrow witness transfer failed');
   world.setDynamicProperty(property,JSON.stringify({receipt:held.receiptId,manifest:held.manifest}));
   r.receipt=held.receiptId;r.checks.lostReplyHeld=true;
  }else{
   const saved=JSON.parse(checkpoint),[held]=service.records(poster);
   require(held.status==='HELD'&&held.manifest===saved.manifest&&held.receiptId===saved.receipt,'Cold ledger mismatch');
   require(box.emptySlotsCount===26&&box.getItem(0)?.typeId==='ct:ranger_head'&&!inv.getItem(0),'Chest changed');
   box.moveItem(0,0,inv);
   const fingerprint=observeTrophyDelivery(player,held,()=>true);
   require(fingerprint===saved.manifest,'Original item lost its identity');
   service.acknowledgeObservedDelivery(poster,key,fingerprint,now);
   service.acknowledgeObservedDelivery(poster,key,fingerprint,now+1);
   let replay=0;
   const result=service.claim(poster,key,{hasCapacity:true,manifest:fingerprint,deliver:()=>{replay++;return 'DELIVERED'}},now+2);
   require(!replay&&result==='DELIVERED'&&box.emptySlotsCount===27,'Duplicate trophy or stale state');
   require(inv.getItem(0)?.amount===1&&inv.getItem(0).getLore().includes('§8Trophy receipt: '+held.receiptId),'Receipt was lost');
   r.receipt=held.receiptId;r.checks.coldRecoveryNoReplay=true;
  }
  require(platform.engine.getDiagnostics().invariantHolds,'Financial conservation failed');
  r.checks.conservation=true;r.status='PASS';
 }catch(e){r.errors.push(String(e),e.stack)}finally{
  await wait(6);if(player?.isValid)player.disconnect();await wait(3);console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r))
 }
});
