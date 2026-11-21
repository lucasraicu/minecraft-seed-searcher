/** Disposable native delivery tests. Queue seeding is an explicit award fixture,
 * not evidence that the weekly-kill producer selected a winning team. */
import {world,type Container,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {WeeklyHuntingCaches,queueHuntingCache,type HuntingCachePlan} from '../../server-addons/economy/src/core/weekly_cache.js';
import {prepareHuntingCacheItems,prepareNativeHuntingCache,observeNativeHuntingCache} from '../../server-addons/economy/src/runtime/weekly_cache.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {utcEpochToChicagoCivil} from '../../server-addons/economy/src/core/lottery_schedule.js';
const assert=(value:unknown,message:string)=>{if(!value)throw Error(message);};
const CHECKPOINT='qualification:competitive_cache';
interface CacheCheckpoint {version:1;recipient:string;fullId:string;heldId:string;witness:{dimension:string;x:number;y:number;z:number};items:string[];}
export function qualifyNativeCaches(platform:EconomyPlatform,player:Player,witness:{container:Container;dimension:string;x:number;y:number;z:number},receipt:any):void {
 const owner=platform.account(player),gateway=platform.services!.gateway,service=new WeeklyHuntingCaches(gateway),container=player.getComponent('minecraft:inventory')!.container!,recipe=prepareHuntingCacheItems(),weekKey=utcEpochToChicagoCivil(Date.now()).dateKey;
 assert(recipe.length===19&&witness.container.size>=24&&witness.container.emptySlotsCount===witness.container.size,'Native cache recipe/witness capacity changed');
 assert(container.emptySlotsCount>=19,'Native cache fixture needs nineteen empty recipient slots');receipt.cacheAwardProducerSeeded=true;receipt.cacheQualificationOverride=true;
 receipt.checks.nativeHuntingCacheOrdinaryRecipe=true;
 const queue=(teamId:string)=>{
  const issuer=`qualification_cache:${teamId}`;gateway.transact({issuer,sequence:gateway.nextSequence(issuer),body:{owner,teamId},now:Date.now()},draft=>{draft.account(owner);queueHuntingCache(draft,{weekKey,teamId,teamName:'Native qualification cache',leader:owner,members:[owner],createdAt:Date.now()});return {queued:true};});return `competition:cache:${weekKey}:${teamId}`;
 };
 const fullId=queue('qualification_cache_full'),allowed=()=>player.isValid&&platform.account(player)===owner;
 assert(service.claim(owner,fullId,prepareNativeHuntingCache(player,service.record(fullId),allowed,true),Date.now())==='DELIVERED','Native complete cache delivery failed');
 const full=service.record(fullId),manifest=JSON.parse(full.deliveryManifest!);assert(manifest.slots.length===19,'Native cache delivery did not record all nineteen actual stack destinations');
 for(let i=0;i<recipe.length;i++){
  const position=manifest.slots[i].slot,actual=container.getItem(position);assert(actual&&displaySampleIdentity(actual)===displaySampleIdentity(recipe[i]),'Native plain potion/shield/quantity recipe changed');container.moveItem(position,i,witness.container);assert(!container.getItem(position),'Native cache witness transfer left a second source');
 }
 receipt.checks.nativeFullHuntingCacheDelivery=true;
 const heldId=queue('qualification_cache_partial');let writes=0;
 const proxy={size:container.size,getItem:(slot:number)=>container.getItem(slot),setItem:(slot:number,item:any)=>{container.setItem(slot,item);if(++writes===5)throw Error('EXPECTED_NATIVE_CACHE_REPLY_LOSS');}};
 const wrapped={isValid:true,getComponent:()=>({container:proxy})} as unknown as Player;
 assert(service.claim(owner,heldId,prepareNativeHuntingCache(wrapped,service.record(heldId),allowed,true),Date.now())==='HELD','Native partial cache did not hold its actual write evidence');
 assert(writes===5&&observeNativeHuntingCache(player,service.record(heldId),allowed)===undefined,'Incomplete native cache observation was accepted as complete');
 const partial=JSON.parse(service.record(heldId).deliveryManifest!);
 for(let i=0;i<5;i++){const position=partial.slots[i].slot,actual=container.getItem(position);assert(actual&&displaySampleIdentity(actual)===displaySampleIdentity(recipe[i]),'Native partial cache lost its original written item');container.moveItem(position,19+i,witness.container);}
 let attempts=0;
 const noReplay=(id:string):HuntingCachePlan=>({awardId:id,recipient:owner,revision:service.record(id).revision,catalog:service.record(id).catalog,manifest:service.record(id).deliveryManifest!,hasCapacity:true,nativeQualified:true,deliver:()=>{attempts++;throw Error('A finished or held native award cannot mint replacement goods');}});
 assert(service.claim(owner,fullId,noReplay(fullId),Date.now())==='DELIVERED'&&service.claim(owner,heldId,noReplay(heldId),Date.now())==='HELD'&&attempts===0,'Native cache completion/ambiguity replay attempted another delivery');
 receipt.checks.nativeHuntingCacheUncertainHeld=true;
 const checkpoint:CacheCheckpoint={version:1,recipient:owner,fullId,heldId,witness:{dimension:witness.dimension,x:witness.x,y:witness.y,z:witness.z},items:Array.from({length:24},(_,slot)=>displaySampleIdentity(witness.container.getItem(slot)!))};
 world.setDynamicProperty(CHECKPOINT,JSON.stringify(checkpoint));assert(world.getDynamicProperty(CHECKPOINT)===JSON.stringify(checkpoint),'Native cache stopped-recovery checkpoint did not persist');receipt.cacheCheckpoint=checkpoint;
 assert(platform.engine.getDiagnostics().invariantHolds,'Native cache prizes changed coin conservation');
}
export function verifyStoppedNativeCaches(platform:EconomyPlatform,receipt:any):void {
 const raw=world.getDynamicProperty(CHECKPOINT);assert(typeof raw==='string','Stopped native cache checkpoint missing');const checkpoint=JSON.parse(String(raw)) as CacheCheckpoint;
 assert(checkpoint.version===1&&checkpoint.items.length===24,'Stopped native cache checkpoint malformed');
 const container=world.getDimension(checkpoint.witness.dimension).getBlock(checkpoint.witness)!.getComponent('minecraft:inventory')!.container!;
 assert(checkpoint.items.every((identity,slot)=>{const item=container.getItem(slot);return item&&displaySampleIdentity(item)===identity;}),'Stopped native cache witness lost or changed original items');
 const service=new WeeklyHuntingCaches(platform.services!.gateway);let deliveries=0;
 for(const [id,status] of [[checkpoint.fullId,'DELIVERED'],[checkpoint.heldId,'HELD']] as const){const record=service.record(id);assert(record.status===status&&record.recipient===checkpoint.recipient,'Stopped native cache entitlement changed');assert(service.claim(checkpoint.recipient,id,{awardId:id,recipient:record.recipient,revision:record.revision,catalog:record.catalog,manifest:record.deliveryManifest!,hasCapacity:true,nativeQualified:true,deliver:()=>{deliveries++;return 'DELIVERED';}},Date.now())===status,'Stopped cache claim changed delivery state');}
 assert(deliveries===0,'Stopped native cache replay minted another prize');receipt.checks.nativeHuntingCacheRestartNoReplay=true;
}
