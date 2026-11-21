import {world,system,ItemStack,EntityDamageCause} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {BankChestEscrow,readStorageRegistry} from '../../server-addons/economy/src/runtime/bank_storage.js';
import {WorldStoragePort} from '../../server-addons/economy/src/runtime/storage.js';
import {NativeShelfDisplays} from '../../server-addons/economy/src/runtime/shelf_displays.js';
import {storefrontBindings,storefrontSlots} from '../../server-addons/economy/src/runtime/storefronts.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {SHELF_WORKSPACE} from '../../server-addons/economy/src/runtime/shelf_workspace.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
const assert=(condition:unknown,message:string)=>{if(!condition)throw Error(message);};
const yieldTick=()=>new Promise<void>(resolve=>system.runTimeout(resolve,1));
export async function qualifyShelfService(platform:EconomyPlatform,player:any,receipt:any):Promise<void>{
 receipt.shelfStage='prepare-owner';
 const state=platform.bank.getState()!,dimension=world.getDimension(state.dimension),owner=platform.account(player),services=platform.services!,column=services.registry()!.columns[1],
  binding=storefrontBindings(state).find(binding=>binding.stallId===column.stallId)!,slot=storefrontSlots(state).find(slot=>slot.slotId===binding.slotId)!,inventory=player.getComponent('minecraft:inventory')!.container!;
 assert(platform.engine.activateBankCard(owner).ok,'Native sample owner card activation failed');inventory.setItem(35,new ItemStack('minecraft:diamond',2));assert(platform.engine.deposit(owner,2).ok,'Native market funding failed');
 services.enable(owner,'MARKET',services.gateway.nextSequence(`services:${owner}`),Date.now(),{stallId:column.stallId,displayName:'Native sample shop',location:{...slot.counter,dimension:state.dimension}});
 assert(platform.engine.upgradeStall(owner,column.stallId).ok,'Native ten-slot display entitlement upgrade failed');
 player.teleport(slot.approach,{dimension});platform.isNativeShelfDisplayQualified=()=>true;const before=platform.engine.getAccount(owner)!.coins,service=platform.shelfDisplays!,originals:string[]=[];receipt.shelfStage='seed-items';
 let cartDamageObserved=0,cartDamageCancelled=0,cartDamageSurvived=0,surfaceMachineryObserved=false;const attacked=new Set<string>();
 const hurt=(event:any)=>{if(event.hurtEntity.typeId==='economy:display_extractor'&&event.hurtEntity.hasTag('economy:bank')){cartDamageObserved++;if(event.cancel)cartDamageCancelled++;}};
 (world.beforeEvents as any).entityHurt.subscribe(hurt);
 const attack=system.runInterval(()=>{if(!dimension.getBlock({...slot.shelf,y:slot.shelf.y+1})?.isAir)surfaceMachineryObserved=true;for(const entity of dimension.getEntities({type:'economy:display_extractor'}))if(entity.hasTag('economy:bank')&&!attacked.has(entity.id)){
  attacked.add(entity.id);entity.applyDamage(100,{cause:EntityDamageCause.entityAttack,damagingEntity:player});if(entity.isValid)cartDamageSurvived++;
 }},1);
 try{
  for(let i=0;i<9;i++){const item=new ItemStack(i<6?'minecraft:diamond':'minecraft:shield',1);if(i===6){item.nameTag='Original native shop shield';item.getComponent('minecraft:durability')!.damage=7;item.setDynamicProperty('economy:sample_owner','original');}
   if(i===7)item.setLore(Array.from({length:20},(_,line)=>`Original line ${line}`));originals.push(displaySampleIdentity(item));inventory.setItem(i,item);}
  for(let i=0;i<9;i++){receipt.shelfStage=`deposit-${i}`;console.warn(`[SHELF_SERVICE_STAGE] deposit-${i}`);await service.deposit(column.stallId,player,i);}
  const saved=service.snapshot(column.stallId);assert(saved.status==='READY'&&saved.samples.length===9&&saved.samples.filter(s=>s.place==='SHELF').length===3&&saved.samples.filter(s=>s.place==='BUFFER').length===6,'Production native sample layout incomplete');
  receipt.checks.nativeServiceNineOwnedSamples=true;console.warn('[SHELF_SERVICE_STAGE] nine-owned');
  const escrow=new BankChestEscrow(new WorldStoragePort(),()=>state,BANK_LAYOUT.storagePairs);
  for(let i=0;i<156;i++){escrow.reserve(`native_capacity_${i}`,column.stallId);if(i%4===3)await yieldTick();}
  assert(!escrow.hasFreeSlot(column.stallId)&&escrow.hasFreeSlot(services.registry()!.columns[2].stallId),'Six samples did not consume exactly six of the original162market addresses');
  let refused=false;try{escrow.reserve('native_capacity_overflow',column.stallId);}catch{refused=true;}assert(refused,'Display storage borrowed capacity beyond162');
  for(let i=0;i<156;i++){escrow.release(`native_capacity_${i}`);if(i%4===3)await yieldTick();}receipt.checks.nativeSixDisplaySlotsWithin162=true;
  // Force the saved due time in the disposable nonfinancial journal, without
  // changing the production60second scheduling policy or the native clock.
  const store=new WorldStoragePort(),journal=`shelf_samples_${column.stallId}`;
  for(let round=0;round<2;round++){const value=JSON.parse(store.loadShard(journal)!);value.nextRotationAt=Date.now();store.saveShard(journal,JSON.stringify(value));await service.rotateLoaded([column.stallId],()=>true);assert(service.snapshot(column.stallId).revision===value.revision+1,'The native loaded-display batch did not complete its due rotation');}receipt.nativeLoadedBatchRotationUsed=true;
  assert(service.snapshot(column.stallId).status==='READY'&&!service.canRelink(column.stallId),'Owned native samples allowed relink');receipt.checks.nativeServiceRotationAndRelinkFence=true;
  await service.returnAll(column.stallId,player);
  const returned=Array.from({length:inventory.size},(_,i)=>inventory.getItem(i)).filter((item:any)=>item&&originals.includes(displaySampleIdentity(item))).map((item:any)=>displaySampleIdentity(item)).sort();
  assert(JSON.stringify(returned)===JSON.stringify([...originals].sort()),'Nine original samples were not conserved by production return');assert(service.canRelink(column.stallId),'Empty returned storefront remained locked');
  receipt.checks.nativeServiceOriginalMetadataAndAllReturns=true;console.warn('[SHELF_SERVICE_STAGE] returned-nine');
  const nativeEscrow=new BankChestEscrow(store,()=>state,BANK_LAYOUT.storagePairs);let lose=true;
  const port:any={reserveDisplayBuffers:(s:string,count:1|6=6)=>nativeEscrow.reserveDisplayBuffers(s,count),inspectDisplay:(key:string)=>nativeEscrow.inspectDisplay(key),owns:(key:string,s:string)=>nativeEscrow.owns(key,s),
   moveDisplayIn:(...args:any[])=>nativeEscrow.moveDisplayIn(args[0],args[1],args[2]),replaceOwned:(...args:any[])=>nativeEscrow.replaceOwned(args[0],args[1],args[2]),
   moveDisplayOut:(...args:any[])=>{nativeEscrow.moveDisplayOut(args[0],args[1],args[2]);if(lose){lose=false;throw Error('EXPECTED_NATIVE_REPLY_LOSS');}},
   reconcileDisplayMove:(...args:any[])=>nativeEscrow.reconcileDisplayMove(args[0],args[1],args[2],args[3]),release:(key:string)=>nativeEscrow.release(key)};
  const context=()=>({bankId:readStorageRegistry(state)!.bankId,bank:state,owner,active:true,tier:10 as const,stallId:column.stallId,binding,slot,workspace:{shelf:{x:state.origin.x+SHELF_WORKSPACE.shelf.x,y:state.origin.y+SHELF_WORKSPACE.shelf.y,z:state.origin.z+SHELF_WORKSPACE.shelf.z},input:{x:state.origin.x+SHELF_WORKSPACE.input.x,y:state.origin.y+SHELF_WORKSPACE.input.y,z:state.origin.z+SHELF_WORKSPACE.input.z}}}),faulted=new NativeShelfDisplays(store,port,context,()=>true,p=>platform.account(p));
  const extra=new ItemStack('minecraft:shield',1);extra.nameTag='Actual interruption witness';extra.getComponent('minecraft:durability')!.damage=11;const original=displaySampleIdentity(extra);inventory.setItem(20,extra);
  let held=false;try{await faulted.deposit(column.stallId,player,20);}catch(error){held=String(error).includes('EXPECTED_NATIVE_REPLY_LOSS');}
  assert(held&&faulted.snapshot(column.stallId).status==='HELD','Native reply loss did not hold the original operation');
  const cold=new NativeShelfDisplays(new WorldStoragePort(),new BankChestEscrow(new WorldStoragePort(),()=>state,BANK_LAYOUT.storagePairs),context,()=>true,p=>platform.account(p));
  await cold.returnAll(column.stallId,player);
  assert(Array.from({length:inventory.size},(_,i)=>inventory.getItem(i)).filter(item=>item&&displaySampleIdentity(item)===original).length===1,'Cold native display recovery duplicated or lost the interruption witness');
  assert(cold.snapshot(column.stallId).status==='READY'&&cold.snapshot(column.stallId).samples.length===0,'Cold recovery did not complete');receipt.checks.nativeServiceColdReplyLossRecovery=true;
  assert(platform.engine.getAccount(owner)!.coins===before&&platform.engine.getDiagnostics().invariantHolds,'Sample custody changed money');
  assert(attacked.size>0&&cartDamageSurvived===attacked.size,'Engine-level extraction protection did not survive actual native damage');receipt.cartDamage={observed:cartDamageObserved,cancelled:cartDamageCancelled,attempts:attacked.size,survived:cartDamageSurvived};receipt.checks.nativeExtractionDamageProtected=true;
  assert(dimension.getBlock({...slot.shelf,y:slot.shelf.y+1})!.isAir&&!dimension.getEntities({type:'economy:display_extractor'}).some(e=>e.hasTag('economy:bank')),'Native sample transit was left behind');
  assert(platform.engine.abandonStall(owner,column.stallId).ok&&!platform.engine.getLedger().stalls.has(column.stallId),'Returned samples prevented native shop closure');receipt.checks.nativeSampleClosureAndEmptyTransit=true;assert(!surfaceMachineryObserved,'The public frontage briefly exposed transfer machinery');receipt.checks.noSurfaceTransferMachinery=true;
  receipt.fullStoppedProcessShelfRestoreQualified=false;receipt.nativePlayerRawInteractionQualified=false;
 }catch(error){console.warn('[SHELF_SERVICE_ERROR]'+JSON.stringify({stage:receipt.shelfStage,error:String(error),stack:(error as Error)?.stack}));throw error;}finally{receipt.cartDamage={observed:cartDamageObserved,cancelled:cartDamageCancelled,attempts:attacked.size,survived:cartDamageSurvived};try{receipt.currentShelfJournal=service.snapshot(column.stallId);}catch(error){receipt.journalReadError=String(error);}platform.isNativeShelfDisplayQualified=()=>false;system.clearRun(attack);(world.beforeEvents as any).entityHurt.unsubscribe(hurt);}
}
