import {world,system,Direction,PlayerPermissionLevel,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {teamBaseBridge} from '../../server-addons/economy/src/runtime/team_base_bridge.js';
import {TeamService} from '../../server-addons/economy/src/core/teams.js';
import {teamNumber} from '../../server-addons/economy/src/core/team_bases.js';
import {WeeklyHuntingCaches,queueHuntingCache,cacheChestContents,type ChestTarget} from '../../server-addons/economy/src/core/weekly_cache.js';
import {prepareHuntingCacheItems,prepareNativeHuntingCache,cacheItemIdentity} from '../../server-addons/economy/src/runtime/weekly_cache.js';
import {installCacheItemUse} from '../../server-addons/economy/src/gameplay/place_hunting_cache.js';
import {assert,wait} from './native_support.js';

const KEY='qualification:team_cache_chest';
const target:ChestTarget={dimension:'minecraft:overworld',x:166,y:82,z:120};
const outside={...target,x:172};
const items=(p:Player)=>p.getComponent('minecraft:inventory')!.container!;
const floor=(t:ChestTarget)=>({x:t.x,y:t.y-1,z:t.z});
async function observe(check:()=>boolean,message:string,ticks=70){
 for(let i=0;i<ticks;i++){if(check())return;await wait(1);}
 throw Error(message);
}
function observeChest(point:ChestTarget,size:number):string[]{
 const block=world.getDimension(point.dimension).getBlock(point),chest=block?.getComponent('minecraft:inventory')?.container;
 assert(block?.typeId==='minecraft:chest'&&chest?.size===27,'Expected a native single cache chest');
 const wanted=prepareHuntingCacheItems(cacheChestContents(size)),observed:string[]=[];
 for(let slot=0;slot<27;slot++){
  const actual=chest.getItem(slot);
  if(slot>=wanted.length){assert(!actual,'Unexpected extra item in cache chest');continue;}
  assert(actual&&cacheItemIdentity(actual)===cacheItemIdentity(wanted[slot]),'Cache chest contents differ in slot '+slot);
  observed.push(cacheItemIdentity(actual));
 }
 return observed;
}
// The probe BP is installed only in the disposable integrated market test.
let enrolledDeviceId:string|undefined;
world.beforeEvents.chatSend?.subscribe(event=>{
 if(event.message.trim().toLowerCase()!=='!cachecheck')return;
 event.cancel=true;
 const who=event.sender;
 system.run(()=>{
  if(!who.isValid)return;
  if(who.playerPermissionLevel!==PlayerPermissionLevel.Member){who.sendMessage('Join as a member to test the cache.');return;}
  if(enrolledDeviceId&&enrolledDeviceId!==who.id){who.sendMessage('Another player is already doing the cache check.');return;}
  enrolledDeviceId=who.id;
  who.sendMessage('Ready for the Hunting Cache test. Wait for the prompt before each tap.');
 });
});

export async function qualifyPlaceableCache(platform:EconomyPlatform,leader:Player,receipt:any){
 let member:Player|undefined;
 for(let i=0;i<1200&&!member;i++){
  const players=world.getAllPlayers();
  member=enrolledDeviceId?players.find(p=>p.id===enrolledDeviceId):players.find(p=>p.name==='CacheTestClient');
  if(!member)await wait(1);
 }
 assert(member,'No cache test client joined or enrolled with !cachecheck');const client=member;
 const handheld=client.id===enrolledDeviceId;receipt.cacheInput=handheld?'enrolled-client':'loopback';
 const gateway=platform.services!.gateway,bridge=teamBaseBridge(platform,gateway),teams=new TeamService(gateway,()=>true,bridge),cache=new WeeklyHuntingCaches(gateway);
 const owner=platform.account(leader),other=platform.account(member),time=Date.UTC(2026,10,9,18),seq=(actor:string)=>gateway.nextSequence('teams:'+actor);
 const team=teams.create(owner,'Native Cache Team','CACHE',seq(owner),time,[]).teamId;
 const week='2026-11-08',award='competition:cache:'+week+':'+team;
 gateway.transact({issuer:'qualification_cache_item',sequence:1,body:{award},now:time},draft=>{
  queueHuntingCache(draft,{weekKey:week,teamId:team,teamName:'Native Cache Team',leader:owner,members:[owner],createdAt:time,format:'TEAM_CHEST'});return {};
 });
 const dim=world.getDimension(target.dimension);
 await world.tickingAreaManager.createTickingArea('cache_plot_capture',{dimension:dim,from:{x:160,y:64,z:112},to:{x:191,y:100,z:143}});await wait(3);
 for(const t of [target,outside]){
  const base=dim.getBlock(floor(t)),standing=dim.getBlock({...floor(t),x:t.x+1}),space=dim.getBlock(t);
  assert(base?.isAir&&standing?.isAir&&space?.isAir,'Cache probe would overwrite a fixture');base.setType('minecraft:stone');standing.setType('minecraft:stone');
 }
 let plot=false,allowed=0,denied=0;
 const ack=system.afterEvents.scriptEventReceive.subscribe(e=>{
  if(e.sourceType!=='Server'||e.sourceEntity||e.sourceBlock)return;
  if(e.id==='qualification:cache_plot_ready'&&JSON.parse(e.message).team===teamNumber(team))plot=true;
  if(e.id==='economy:cache_base_ack'){if(JSON.parse(e.message).allowed)allowed++;else denied++;}
 });
 receipt.cacheInteractions=[];receipt.cacheRequests=0;
 const events=world.beforeEvents.playerInteractWithBlock.subscribe(e=>{
  if(e.player.id===client.id)receipt.cacheInteractions.push({block:e.block.location,item:e.itemStack?.typeId,first:e.isFirstEvent,face:e.blockFace});
 });
 const requests=system.afterEvents.scriptEventReceive.subscribe(e=>{if(e.id==='economy:cache_base_check')receipt.cacheRequests++;});
 const stop=installCacheItemUse({platform,gateway,teams});
 const prior=platform.isNativeHuntingCacheQualified;platform.isNativeHuntingCacheQualified=()=>true;
 try{
  system.sendScriptEvent('qualification:cache_plot',JSON.stringify({team:teamNumber(team),owner:leader.name}));
  await observe(()=>plot,'Native cache fixture missing from the real Land Claim authority');bridge.publish();
  const record=cache.record(award),plan=prepareNativeHuntingCache(leader,record,()=>leader.isValid,true,owner);
  assert(cache.claim(owner,award,plan,time)==='COLLECTED','Cache did not issue a single actual item');
  const slot=JSON.parse(plan.manifest).slots[0].slot;
  const token=items(leader).getItem(slot);
  assert(token?.typeId==='economy:hunting_cache'&&token.amount===1&&token.maxAmount===1,'Wrong cache token');
  const free=Array.from({length:9},(_,i)=>i).find(i=>!items(member).getItem(i));
  assert(free!==undefined,'Native cache recipient needs an empty hotbar slot');items(leader).moveItem(slot,free,items(member));member.selectedSlotIndex=free;
  await wait(2);
  assert(items(member).getItem(free)?.typeId==='economy:hunting_cache'&&!items(leader).getItem(slot),'Cache transfer failed to move the actual token');
  const use=async(t:ChestTarget)=>{
   member.teleport({x:t.x+1.5,y:t.y,z:t.z+.5},{dimension:dim,facingLocation:{x:t.x+.5,y:t.y,z:t.z+.5}});
   await wait(32);
   // Send two real block updates so the loopback client names the exact native runtime ID.
   const point=floor(t),support=dim.getBlock(point)!;
   support.setType('minecraft:andesite');await wait(2);support.setType('minecraft:stone');await wait(4);
   const prior=receipt.cacheInteractions.length;
   if(handheld)client.sendMessage('Tap the TOP of the stone block in front of you once with the Hunting Cache. Keep the cache selected.');
   else client.sendMessage('QUALIFICATION_CLICK '+JSON.stringify({...point,slot:free}));
   await observe(()=>receipt.cacheInteractions.length>prior,'No native held-item interaction from the selected client',handheld?600:70);
   const e=receipt.cacheInteractions[prior];
   assert(e.first&&e.face===Direction.Up&&e.item==='economy:hunting_cache'&&e.block.x===point.x&&e.block.y===point.y&&e.block.z===point.z,'Expected a real first use of the held cache on the selected support');

  };
  await use(target);await wait(6);
  assert(cache.record(award).status==='COLLECTED'&&dim.getBlock(target)?.isAir&&items(member).getItem(free)?.typeId===token.typeId,'Outsider consumed a cache or changed the chest cell');
  teams.invite(owner,other,seq(owner),time);teams.join(other,team,seq(other),time,[]);bridge.publish();
  await use(outside);await observe(()=>denied>0,'Land Claim never denied the out-of-base native interaction');
  assert(dim.getBlock(outside)?.isAir&&cache.record(award).status==='COLLECTED'&&items(member).getItem(free)?.typeId===token.typeId,'Outside placement consumed the cache');
  await use(target);await observe(()=>cache.record(award).status==='DELIVERED','Native placement did not finish');
  assert(allowed>0&&!items(member).getItem(free),'Placement lacks Land Claim authorization or token consumption');
  const contents=observeChest(target,1);assert(contents.length===7,'Wrong frozen single-player recipe');
  const checkpoint={team,award,target,member:other,contents};world.setDynamicProperty(KEY,JSON.stringify(checkpoint));
  assert(world.getDynamicProperty(KEY)===JSON.stringify(checkpoint),'Placeable cache checkpoint not durable');
  receipt.cachePlotSeeded=true;receipt.checks.nativePlaceableCacheMemberAndBase=true;receipt.checks.nativePlaceableCacheSingleChest=true;
 }finally{world.beforeEvents.playerInteractWithBlock.unsubscribe(events);system.afterEvents.scriptEventReceive.unsubscribe(requests);stop();platform.isNativeHuntingCacheQualified=prior;system.afterEvents.scriptEventReceive.unsubscribe(ack);}
}
export async function verifyPlaceableCache(platform:EconomyPlatform,receipt:any){
 const dim=world.getDimension(target.dimension);
 await world.tickingAreaManager.createTickingArea('cache_plot_restore',{dimension:dim,from:{x:160,y:64,z:112},to:{x:191,y:100,z:143}});await wait(3);
 const raw=world.getDynamicProperty(KEY);assert(typeof raw==='string','Stopped placeable cache checkpoint missing');
 const saved=JSON.parse(raw),service=new WeeklyHuntingCaches(platform.services!.gateway);
 assert(JSON.stringify(saved.target)===JSON.stringify(target)&&JSON.stringify(observeChest(target,1))===JSON.stringify(saved.contents),'Stopped native cache chest identity changed');
 const record=service.record(saved.award);assert(record.status==='DELIVERED'&&record.placement?.verified&&record.placement.owner===saved.member,'Stopped cache entitlement changed');
 let refused=false,writes=0;
 try{service.place(saved.member,saved.award,target,Date.now(),{guard:()=>{},fill:()=>{writes++;},verify:()=>false,consume:()=>{writes++;}});}catch{refused=true;}
 assert(refused&&writes===0,'Stopped placement replay wrote to the chest or inventory');
 receipt.checks.nativePlaceableCacheRestoreOnce=true;
}
