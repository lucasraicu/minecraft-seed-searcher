import {world,system,GameMode,ItemStack,EnchantmentTypes} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {observeGrave,recoverGrave} from '../../../compatibility/vendor/grave/scripts/grave-recovery.js';
const wait=n=>new Promise(r=>system.runTimeout(r,n));
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const ack={},zone={version:1,zoneId:'qualification',createClaim:true,dimension:'minecraft:overworld',origin:{x:104,y:79,z:104},bounds:{min:{x:102,y:79,z:102},max:{x:138,y:95,z:142}}};
system.afterEvents.scriptEventReceive.subscribe(e=>{
 if(e.id==='economy:bank_protection_ack'&&e.sourceType==='Server'){
   const m=JSON.parse(e.message); if(m.zoneId===zone.zoneId)ack[m.addon]=m.ready;
 }
});
system.run(async()=>{
 const r={status:'FAIL',ack,errors:[]};let p,guest;
 try {
  const d=world.getDimension(zone.dimension);
  await world.tickingAreaManager.createTickingArea('bankdeath',{dimension:d,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(6);
  d.runCommand('fill 96 79 96 143 79 143 stone');
  // First candidate is hazardous and the next has no headroom.
  d.runCommand('setblock 100 79 122 magma');
  d.runCommand('fill 140 81 122 140 95 122 stone');
  d.runCommand('scriptevent economy:bank_protection '+JSON.stringify(zone));await wait(12);
  p=gameTest.spawnSimulatedPlayer({dimension:d,x:125,y:80,z:120},'CTGrave',GameMode.Survival);await wait(8);
  p.setSpawnPoint({dimension:d,x:98,y:80,z:119});
  const inv=()=>p.getComponent('minecraft:inventory').container;
  const sword=new ItemStack('minecraft:diamond_sword');
  sword.getComponent('minecraft:enchantable').addEnchantment({type:EnchantmentTypes.get('sharpness'),level:3});
  inv().setItem(0,new ItemStack('minecraft:diamond',7));inv().setItem(1,sword);
  inv().setItem(2,new ItemStack('effect99:key',1));
  await wait(5);
  const owner=p.id;check(p.kill()!==false,'death failed');await wait(65);
  const graves=d.getEntities({type:'entity:grave_inventory'}).filter(e=>e.hasTag(owner));
  check(graves.length===1,'owned graves: '+graves.length);
  let g=graves[0];const {x,y,z}=g.location;
  r.grave={x,y,z,floor:d.getBlock({x,y:y-1,z}).typeId,marker:d.getBlock(g.location).typeId};
  const stored=g.getComponent('minecraft:inventory').container;
  r.held=Array.from({length:stored.size},(_,i)=>stored.getItem(i)).filter(Boolean).map(i=>[i.typeId,i.amount,i.getComponent('minecraft:enchantable')?.getEnchantment('sharpness')?.level]);
  check((x<102||x>=139||z<102||z>=143)&&r.grave.marker.startsWith('effect99:'),'no safe bank placement');
  check(r.grave.floor==='minecraft:stone'&&!(x===140.5&&z===122.5)&&d.getBlock({x,y:y+1,z}).isAir,'unsafe bank marker');
  check(p.respawn()!==false,'respawn failed');await wait(9);
  if(typeof CT_TEST_UNLOAD!=='undefined'&&CT_TEST_UNLOAD){
   const marker={x,y,z},originalId=g.id;
   await world.tickingAreaManager.createTickingArea('remote',{dimension:d,from:{x:640,y:60,z:640},to:{x:655,y:96,z:655}});
   d.runCommand('fill 640 79 640 655 79 655 stone');
   p.teleport({x:647,y:80,z:647},{dimension:d});await wait(6);
   world.tickingAreaManager.removeTickingArea('bankdeath');
   for(let i=0;i<90&&d.isChunkLoaded(marker);i++)await wait(5);
   r.unloaded=!d.isChunkLoaded(marker);check(r.unloaded,'BDS retained the grave chunk');
   // Chunk state and the lifetime of a cached native Entity handle differ.
   // Hold the real key through an entire refresh cycle. Never use a cached handle to retrieve.
   const keySlot=Array.from({length:inv().size},(_,i)=>i).find(i=>inv().getItem(i)?.typeId==='effect99:key');
   check(keySlot!==undefined,'retained key missing away from bank');p.selectedSlotIndex=keySlot;
   const keyBefore=inv().getItem(keySlot).getLore();await wait(60);
   check(!d.isChunkLoaded(marker),'marker chunk reloaded during key test');
   r.cachedHandleStillValid=g.isValid;
   r.keyPreserved=keyBefore.some(line=>line.includes(Math.floor(x)+', '+y+', '+Math.floor(z)))&&
     JSON.stringify(keyBefore)===JSON.stringify(inv().getItem(keySlot)?.getLore());
   check(r.keyPreserved,'key lost the unloaded grave coordinates');
   check(!Array.from({length:inv().size},(_,i)=>inv().getItem(i)).some(it=>it?.typeId.startsWith('minecraft:diamond')),'grave items delivered at a distance');
   g=undefined;
   await world.tickingAreaManager.createTickingArea('bankreload',{dimension:d,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});
   p.teleport({x:98,y:80,z:119},{dimension:d});await wait(15);
   const restored=d.getEntities({type:'entity:grave_inventory'}).filter(e=>e.hasTag(owner));
   check(restored.length===1&&restored[0].id===originalId,'grave identity or count changed on reload');
   g=restored[0];check(d.getBlock(g.location).typeId===r.grave.marker,'marker lost on reload');r.reloaded=true;
  }
  guest=gameTest.spawnSimulatedPlayer({dimension:d,x:98,y:80,z:115},'CTGuest',GameMode.Survival);
  await wait(6);
  let denied=false;
  try {observeGrave(g,guest)}catch(e){denied=String(e).includes('Only the grave owner')}
  check(denied,'guest could observe original inventory');
  r.outsiderDenied=true;
  const fill=[];
  for(let i=0;i<inv().size;i++)if(!inv().getItem(i)){inv().setItem(i,new ItemStack('minecraft:dirt',64));fill.push(i)}
  const blocked=recoverGrave(g,p,observeGrave(g,p));
  check(!blocked.empty&&blocked.transferred===0,'full inventory changed custody');
  r.fullInventoryHeld=true;
  for(const i of fill)inv().setItem(i,undefined);
  const before=observeGrave(g,p);
  const result=recoverGrave(g,p,before);
  check(result.transferred===8,'unexpected transfer quantity');
  let stale=false;
  try {recoverGrave(g,p,before)}catch(e){stale=true}
  check(stale&&observeGrave(g,p).contents.length===0,'old receipt was replayable');
  r.duplicateRejected=true;
  check(result.empty,'grave still has items');
  const items=Array.from({length:inv().size},(_,i)=>inv().getItem(i)).filter(Boolean);
  r.diamonds=items.filter(i=>i.typeId==='minecraft:diamond').reduce((n,i)=>n+i.amount,0);
  r.swords=items.filter(i=>i.typeId==='minecraft:diamond_sword'&&i.getComponent('minecraft:enchantable').getEnchantment('sharpness')?.level===3).length;
  r.keys=items.filter(i=>i.typeId==='effect99:key').length;
  const key=items.find(i=>i.typeId==='effect99:key');
  r.keyLore=key?.getLore();
  check(r.keys===1&&r.keyLore.some(line=>line.includes(String(Math.floor(x)))&&line.includes(String(Math.floor(z)))),'retained key did not follow marker');
  check(r.diamonds===7&&r.swords===1,'lost or duplicated grave items');
  check(ack.grave===true&&ack.landclaim===true,'missing protection acknowledgements');await wait(6);r.status='PASS';
 }catch(e){r.errors.push(String(e))}finally{try{guest?.disconnect();p?.disconnect()}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r))}
});
