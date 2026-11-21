/** Leave nine real originals loaded across an actual stopped BDS restore. */
import {world,ItemStack,Potions,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {storefrontBindings,storefrontSlots} from '../../server-addons/economy/src/runtime/storefronts.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {WorldStoragePort} from '../../server-addons/economy/src/runtime/storage.js';
import {assert} from './native_support.js';
const KEY='qualification:competitive_loaded_shelf';
interface Checkpoint {version:1;owner:string;stall:string;originals:string[];coins:number;binding:string;}
export async function prepareLoadedShelf(platform:EconomyPlatform,player:Player,receipt:any):Promise<void>{
 const state=platform.bank.getState()!,owner=platform.account(player),services=platform.services!,column=services.column(owner)!,binding=storefrontBindings(state).find(row=>row.stallId===column.stallId)!,slot=storefrontSlots(state).find(row=>row.slotId===binding.slotId)!,inventory=player.getComponent('minecraft:inventory')!.container!;
 assert(inventory.emptySlotsCount===inventory.size,'Loaded shelf fixture requires returned earlier originals to be preserved elsewhere');
 services.enable(owner,'MARKET',services.gateway.nextSequence(`services:${owner}`),Date.now(),{stallId:column.stallId,displayName:'Stopped native originals',location:{dimension:state.dimension,...slot.counter}});
 assert((platform.engine.getLedger().stalls.get(column.stallId)!.tier??5)>=10,'Loaded nine-sample fixture lost paid ten-slot entitlement');player.teleport(slot.approach,{dimension:world.getDimension(state.dimension)});platform.isNativeShelfDisplayQualified=()=>true;
 const shield=new ItemStack('minecraft:shield',1);shield.nameTag='Stopped native original shield';shield.getComponent('minecraft:durability')!.damage=17;shield.setDynamicProperty('economy:stopped_original','preserved');
 const book=new ItemStack('minecraft:book',1);book.setLore(Array.from({length:20},(_,line)=>`Original full lore line ${line}`));
 const items=[new ItemStack('minecraft:arrow',1),new ItemStack('minecraft:cooked_beef',1),shield,new ItemStack('minecraft:web',1),new ItemStack('minecraft:diamond',1),new ItemStack('minecraft:emerald',1),Potions.resolve(Potions.getEffectType('minecraft:swiftness')!,'Consume'),Potions.resolve(Potions.getEffectType('minecraft:fire_resistance')!,'Consume'),book],originals=items.map(displaySampleIdentity);
 for(const [index,item] of items.entries()){inventory.setItem(index,item);await platform.shelfDisplays!.deposit(column.stallId,player,index);}
 const snapshot=platform.shelfDisplays!.snapshot(column.stallId);assert(snapshot.status==='READY'&&snapshot.samples.length===9&&snapshot.samples.filter(sample=>sample.place==='SHELF').length===3&&snapshot.samples.filter(sample=>sample.place==='BUFFER').length===6&&inventory.emptySlotsCount===inventory.size,'Native stopped fixture is not nine owned originals with3surface/6hidden');
 const checkpoint:Checkpoint={version:1,owner,stall:column.stallId,originals,coins:platform.engine.getAccount(owner)!.coins,binding:JSON.stringify(binding)};world.setDynamicProperty(KEY,JSON.stringify(checkpoint));receipt.loadedShelfCheckpoint=checkpoint;receipt.checks.nativeLoadedNineSampleCapture=true;
}
export async function verifyStoppedLoadedShelf(platform:EconomyPlatform,player:Player,receipt:any):Promise<void>{
 const raw=world.getDynamicProperty(KEY);assert(typeof raw==='string','Stopped loaded shelf checkpoint missing');const saved=JSON.parse(raw) as Checkpoint;assert(saved.version===1&&saved.originals.length===9&&platform.account(player)===saved.owner,'Stopped native sample owner authentication changed');
 const state=platform.bank.getState()!,binding=storefrontBindings(state).find(row=>row.stallId===saved.stall)!;assert(JSON.stringify(binding)===saved.binding,'Stopped native sample fixture binding changed');const slot=storefrontSlots(state).find(row=>row.slotId===binding.slotId)!;player.teleport(slot.approach,{dimension:world.getDimension(state.dimension)});platform.isNativeShelfDisplayQualified=()=>true;
 const service=platform.shelfDisplays!,snapshot=service.snapshot(saved.stall);assert(snapshot.status==='READY'&&snapshot.samples.length===9&&snapshot.samples.filter(sample=>sample.place==='SHELF').length===3&&snapshot.samples.filter(sample=>sample.place==='BUFFER').length===6,'Stopped native shelf lost its saved nine originals');
 const store=new WorldStoragePort(),key=`shelf_samples_${saved.stall}`,due=JSON.parse(store.loadShard(key)!);due.nextRotationAt=Date.now();store.saveShard(key,JSON.stringify(due));await service.rotateLoaded([saved.stall],()=>true);assert(service.snapshot(saved.stall).revision===due.revision+1,'Stopped loaded-display batch did not finish the due native rotation');receipt.nativeLoadedBatchRotationUsed=true;await service.returnAll(saved.stall,player);
 const container=player.getComponent('minecraft:inventory')!.container!,actual=Array.from({length:container.size},(_,slot)=>container.getItem(slot)).filter(item=>item).map(item=>displaySampleIdentity(item!)).sort();
 assert(JSON.stringify(actual)===JSON.stringify([...saved.originals].sort())&&service.snapshot(saved.stall).samples.length===0&&service.canRelink(saved.stall),'Stopped loaded native shelf rotation/return lost, duplicated or changed native originals');
 await service.returnAll(saved.stall,player);assert(JSON.stringify(Array.from({length:container.size},(_,slot)=>container.getItem(slot)).filter(item=>item).map(item=>displaySampleIdentity(item!)).sort())===JSON.stringify(actual),'Stopped empty shelf recovery issued another item');
 assert(platform.engine.getAccount(saved.owner)!.coins===saved.coins&&platform.engine.getDiagnostics().invariantHolds,'Stopped sample recovery changed money');receipt.checks.nativeStoppedLoadedShelfRecovery=true;
}
