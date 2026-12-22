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
 const r={status:'FAIL',ack,errors:[]};let p;
 try {
  const d=world.getDimension(zone.dimension);
  await world.tickingAreaManager.createTickingArea('bankdeath',{dimension:d,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(6);
  d.runCommand('fill 96 79 96 143 79 143 stone');
  d.runCommand('scriptevent economy:bank_protection '+JSON.stringify(zone));await wait(12);
  p=gameTest.spawnSimulatedPlayer({dimension:d,x:125,y:80,z:120},'CTGrave',GameMode.Survival);await wait(8);
  p.setSpawnPoint({dimension:d,x:98,y:80,z:119});
  const inv=()=>p.getComponent('minecraft:inventory').container;
  const sword=new ItemStack('minecraft:diamond_sword');
  sword.getComponent('minecraft:enchantable').addEnchantment({type:EnchantmentTypes.get('sharpness'),level:3});
  inv().setItem(0,new ItemStack('minecraft:diamond',7));inv().setItem(1,sword);
  const owner=p.id;check(p.kill()!==false,'death failed');await wait(65);
  const graves=d.getEntities({type:'entity:grave_inventory'}).filter(e=>e.hasTag(owner));
  check(graves.length===1,'owned graves: '+graves.length);
  const g=graves[0],{x,y,z}=g.location;
  r.grave={x,y,z,floor:d.getBlock({x,y:y-1,z}).typeId,marker:d.getBlock(g.location).typeId};
  const stored=g.getComponent('minecraft:inventory').container;
  r.held=Array.from({length:stored.size},(_,i)=>stored.getItem(i)).filter(Boolean).map(i=>[i.typeId,i.amount,i.getComponent('minecraft:enchantable')?.getEnchantment('sharpness')?.level]);
  check((x<102||x>=139||z<102||z>=143)&&r.grave.marker.startsWith('effect99:'),'no safe bank placement');
  check(p.respawn()!==false,'respawn failed');await wait(9);
  const result=recoverGrave(g,p,observeGrave(g,p));
  check(result.empty,'grave still has items');
  const items=Array.from({length:inv().size},(_,i)=>inv().getItem(i)).filter(Boolean);
  r.diamonds=items.filter(i=>i.typeId==='minecraft:diamond').reduce((n,i)=>n+i.amount,0);
  r.swords=items.filter(i=>i.typeId==='minecraft:diamond_sword'&&i.getComponent('minecraft:enchantable').getEnchantment('sharpness')?.level===3).length;
  r.keys=items.filter(i=>i.typeId==='effect99:key').length;
  check(r.diamonds===7&&r.swords===1,'lost or duplicated grave items');
  check(ack.grave===true&&ack.landclaim===true,'missing protection acknowledgements');r.status='PASS';
 }catch(e){r.errors.push(String(e))}finally{try{p?.disconnect()}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r))}
});
