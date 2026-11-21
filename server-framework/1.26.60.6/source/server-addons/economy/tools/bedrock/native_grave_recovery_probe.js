// Disposable native CONTAINER qualification. Not death, grave entity, forms or
// client certification; those require the integrated arena/grave study.
import {world,system,GameMode,ItemStack} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {observeGrave,recoverGrave,discardGraveContents} from '../../../compatibility/vendor/grave/scripts/grave-recovery.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
system.run(async()=>{
 const receipt={probe:'native-grave-recovery-v1',status:'FAIL',checks:{},errors:[],containerOnly:true,liveWorldModified:false};
 let player;
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('grave_recovery',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(3);
  dimension.getBlock({x:120,y:79,z:120}).setType('minecraft:stone');
  const block=dimension.getBlock({x:124,y:80,z:120});block.setType('minecraft:chest');
  player=gameTest.spawnSimulatedPlayer({dimension,x:120,y:80,z:120},'GraveRecovery',GameMode.Survival);await wait(3);
  const destination=player.getComponent('minecraft:inventory').container;
  const source=block.getComponent('minecraft:inventory').container;
  const clear=()=>{for(let i=0;i<source.size;i++)source.setItem(i,undefined);for(let i=0;i<destination.size;i++)destination.setItem(i,undefined);};
  let serial=0;
  const grave=(container=source)=>{
   const prefix=`grave_probe_${++serial}:`;
   return {id:prefix,hasTag:id=>id===player.id,getComponent:()=>({container}),
    getDynamicProperty:key=>world.getDynamicProperty(prefix+key),setDynamicProperty:(key,value)=>world.setDynamicProperty(prefix+key,value)};
  };
  const fill=()=>{for(let i=0;i<destination.size;i++)destination.setItem(i,new ItemStack('minecraft:stone',64));};
  clear();fill();source.setItem(0,new ItemStack('minecraft:carrot',16));
  const full=grave();let outcome=recoverGrave(full,player,observeGrave(full,player));
  assert(outcome.transferred===0&&!outcome.empty&&source.getItem(0)?.amount===16,'Full inventory lost grave contents');
  receipt.checks.nativeFullInventoryKeepsContents=true;
  destination.setItem(0,new ItemStack('minecraft:carrot',60));
  outcome=recoverGrave(full,player,observeGrave(full,player));
  receipt.partial={transferred:outcome.transferred,source:source.getItem(0)?.amount??0,destination:destination.getItem(0)?.amount??0};
  assert(outcome.transferred===4&&!outcome.empty&&source.getItem(0)?.amount===12&&destination.getItem(0)?.amount===64,'Native partial transfer did not preserve source remainder: '+JSON.stringify(receipt.partial));
  destination.setItem(1,undefined);outcome=recoverGrave(full,player,observeGrave(full,player));
  assert(outcome.transferred===12&&outcome.empty,'Remainder could not be recovered');
  receipt.checks.nativePartialAndRetryPreserveQuantity=true;
  clear();const sword=new ItemStack('minecraft:diamond_sword',1);sword.nameTag='Native preserved sword';sword.setLore(['Saved original']);
  sword.setDynamicProperty('qualification:receipt','unique');sword.getComponent('minecraft:durability').damage=27;source.setItem(3,sword);
  const special=grave();outcome=recoverGrave(special,player,observeGrave(special,player));const delivered=destination.getItem(0);
  assert(outcome.transferred===1&&outcome.empty&&delivered?.typeId==='minecraft:diamond_sword'&&delivered.nameTag===sword.nameTag&&
   delivered.getLore()[0]==='Saved original'&&delivered.getDynamicProperty('qualification:receipt')==='unique'&&delivered.getComponent('minecraft:durability').damage===27,'Native nonstackable metadata lost');
  receipt.checks.nativeNonstackableOriginalMetadata=true;
  for(const afterWrite of [false,true]){
   clear();source.setItem(0,new ItemStack('minecraft:diamond',3));
   const wrapper={size:source.size,getItem:slot=>source.getItem(slot),transferItem:(slot,to)=>{if(afterWrite)source.transferItem(slot,to);throw Error('injected native write fault');}};
   const held=grave(wrapper);let rejected=false;try{recoverGrave(held,player,observeGrave(held,player));}catch{rejected=true;}
   assert(rejected,'Write failure was not rejected');rejected=false;try{observeGrave(held,player);}catch{rejected=true;}
   assert(rejected&&(source.getItem(0)?.amount??0)===(afterWrite?0:3)&&(destination.getItem(0)?.amount??0)===(afterWrite?3:0),'Held native write duplicated or lost custody');
  }
  receipt.checks.nativeFailedWritesFenceReplay=true;
  clear();source.setItem(0,new ItemStack('minecraft:diamond',3));const discard=grave(),old=observeGrave(discard,player);
  source.setItem(0,new ItemStack('minecraft:diamond',4));let rejected=false;try{discardGraveContents(discard,player,old);}catch{rejected=true;}
  assert(rejected&&source.getItem(0)?.amount===4,'Stale discard confirmation deleted new items');
  discardGraveContents(discard,player,observeGrave(discard,player));assert(!source.getItem(0)&&!destination.getItem(0),'Native confirmed discard granted items or left contents');
  receipt.checks.nativeStaleAndConfirmedDiscard=true;
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{try{player?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
