import {world,system,Direction,PlayerPermissionLevel,ItemStack,type Container,type ItemPotionComponent,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {teamBaseBridge} from '../../server-addons/economy/src/runtime/team_base_bridge.js';
import {TeamService} from '../../server-addons/economy/src/core/teams.js';
import {teamNumber} from '../../server-addons/economy/src/core/team_bases.js';
import {WeeklyHuntingCaches,queueHuntingCache,cacheChestContents,type ChestTarget,type HuntingCachePlan} from '../../server-addons/economy/src/core/weekly_cache.js';
import {prepareHuntingCacheItems,prepareNativeHuntingCache,observeNativeHuntingCache,cacheItemIdentity,isLockedCacheToken} from '../../server-addons/economy/src/runtime/weekly_cache.js';
import {installCacheItemUse} from '../../server-addons/economy/src/gameplay/place_hunting_cache.js';
import {assert,wait} from './native_support.js';

const KEY='qualification:team_cache_chest';
const target:ChestTarget={dimension:'minecraft:overworld',x:166,y:82,z:120};
const outside={...target,x:172};
// The signed-in phone can spend a minute connecting and loading the test world.
const ENROLLMENT_TICKS=1_600;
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

export async function qualifyPlaceableCache(platform:EconomyPlatform,leader:Player,witness:ChestTarget&{container:Container},receipt:any){
 let member:Player|undefined;
 for(let i=0;i<ENROLLMENT_TICKS&&!member;i++){
  const players=world.getAllPlayers();
  member=enrolledDeviceId?players.find(p=>p.id===enrolledDeviceId):players.find(p=>p.name==='CacheTestClient');
  if(!member)await wait(1);
 }
 assert(member,'No cache test client joined or enrolled with !cachecheck');const client=member;
 const handheld=client.id===enrolledDeviceId;receipt.cacheInput=handheld?'enrolled-client':'loopback';
 const standingOffset=handheld?3:1;
 const gateway=platform.services!.gateway,bridge=teamBaseBridge(platform,gateway),teams=new TeamService(gateway,()=>true,bridge),cache=new WeeklyHuntingCaches(gateway);
 const owner=platform.account(leader),other=platform.account(member),time=Date.UTC(2026,10,9,18),seq=(actor:string)=>gateway.nextSequence('teams:'+actor);
 const team=teams.create(owner,'Native Cache Team','CACHE',seq(owner),time,[]).teamId;
 const seed=(weekKey:string)=>{
  const award='competition:cache:'+weekKey+':'+team,issuer='qualification_cache_item';
  gateway.transact({issuer,sequence:gateway.nextSequence(issuer),body:{award},now:time},draft=>{
   queueHuntingCache(draft,{weekKey,teamId:team,teamName:'Native Cache Team',leader:owner,members:[owner],createdAt:time,format:'TEAM_CHEST'});return {};
  });
  assert(JSON.parse(cache.record(award).catalog).version===3,'Expected a newly awarded version-three chest recipe');
  return award;
 };
 const award=seed('2026-11-08'),heldAward=seed('2026-11-01');
 const recipeSizes=[8,14,20,26],expectedPotions=new Map([['minecraft:regeneration',900],['minecraft:swiftness',3600],['minecraft:fire_resistance',3600]]);
 for(const [index,size] of recipeSizes.entries()){
  const recipe=prepareHuntingCacheItems(cacheChestContents(index+1));
  const potionCounts=new Map<string,number>();
  for(const item of recipe){
   const potion=item.getComponent('minecraft:potion') as ItemPotionComponent|undefined;
   if(!potion)continue;
   const effect=potion.potionEffectType;
   assert(expectedPotions.get(effect.id)===effect.durationTicks&&potion.potionDeliveryType.id.replace(/^minecraft:/,'').toLowerCase()==='consume',
    'Fresh cache recipe potion effect, duration or delivery changed');
   potionCounts.set(effect.id,(potionCounts.get(effect.id)??0)+1);
  }
  assert(recipe.length===size&&potionCounts.size===3&&[...potionCounts.values()].every(value=>value===index+1),
   'New cache recipe does not fit its single-chest size or potion counts');
 }
 receipt.checks.nativeHuntingCacheOrdinaryRecipe=true;
 const dim=world.getDimension(target.dimension);
 await world.tickingAreaManager.createTickingArea('cache_plot_capture',{dimension:dim,from:{x:160,y:64,z:112},to:{x:191,y:100,z:143}});await wait(3);
 for(const t of [target,outside]){
  const base=dim.getBlock(floor(t)),standing=dim.getBlock({...floor(t),x:t.x+standingOffset}),space=dim.getBlock(t);
  assert(base?.isAir&&standing?.isAir&&space?.isAir,'Cache probe would overwrite a fixture');base.setType('minecraft:stone');standing.setType('minecraft:stone');
 }
 const samePosition=(a:ChestTarget,b:ChestTarget)=>a.dimension===b.dimension&&a.x===b.x&&a.y===b.y&&a.z===b.z;
 const checkedTargets=new Map<string,ChestTarget>();
 let plot=false,allowed=0,denied=0;
 const ack=system.afterEvents.scriptEventReceive.subscribe(e=>{
  if(e.sourceType!=='Server'||e.sourceEntity||e.sourceBlock)return;
  if(e.id==='qualification:cache_plot_ready'&&JSON.parse(e.message).team===teamNumber(team))plot=true;
  if(e.id==='qualification:cache_tap_observed'){
   const observed=JSON.parse(e.message);
   if(observed.player===client.id)receipt.cacheLandClaimTaps.push(observed);
  }
  if(e.id==='economy:cache_base_ack'){
   const proof=JSON.parse(e.message),checked=checkedTargets.get(proof.id);
   if(checked&&proof.allowed===true&&samePosition(checked,target))allowed++;
   if(checked&&proof.allowed===false&&samePosition(checked,outside))denied++;
  }
 });
 receipt.cacheInteractions=[];receipt.cacheLandClaimTaps=[];receipt.cacheRequests=0;
 const events=world.beforeEvents.playerInteractWithBlock.subscribe(e=>{
  if(e.player.id===client.id)receipt.cacheInteractions.push({block:e.block.location,item:e.itemStack?.typeId,first:e.isFirstEvent,face:e.blockFace});
 });
 const requests=system.afterEvents.scriptEventReceive.subscribe(e=>{
  if(e.id!=='economy:cache_base_check'||e.sourceType!=='Server'||e.sourceEntity||e.sourceBlock)return;
  const check=JSON.parse(e.message);
  if(check.player!==client.id)return;
  receipt.cacheRequests++;
  checkedTargets.set(check.id,check.target);
 });
 const stop=installCacheItemUse({platform,gateway,teams});
 const prior=platform.isNativeHuntingCacheQualified;platform.isNativeHuntingCacheQualified=()=>true;
 try{
  system.sendScriptEvent('qualification:cache_plot',JSON.stringify({team:teamNumber(team),owner:leader.name}));
  await observe(()=>plot,'Native cache fixture missing from the real Land Claim authority');bridge.publish();
  const inventory=items(leader),record=cache.record(award),canCollect=()=>leader.isValid&&platform.account(leader)===owner;
  const emptySlots=Array.from({length:inventory.size},(_,slot)=>slot).filter(slot=>!inventory.getItem(slot));
  assert(emptySlots.length>0,'The native cache fixture needs at least one initially empty slot');
  for(const slot of emptySlots)inventory.setItem(slot,new ItemStack('minecraft:stone',64));
  try{
   const full=prepareNativeHuntingCache(leader,record,canCollect,true,owner);
   assert(!full.hasCapacity&&cache.claim(owner,award,full,time)==='PENDING'&&cache.record(award).revision===record.revision,
    'A full inventory ran or advanced the new cache delivery');
   assert(emptySlots.every(slot=>inventory.getItem(slot)?.typeId==='minecraft:stone'&&inventory.getItem(slot)?.amount===64),
    'A failed collection changed a full inventory');
  }finally{for(const slot of emptySlots)inventory.setItem(slot);}
  const proxy={size:inventory.size,getItem:(slot:number)=>inventory.getItem(slot),setItem:(slot:number,item:ItemStack)=>{
   inventory.setItem(slot,item);throw Error('EXPECTED_NATIVE_CACHE_REPLY_LOSS');
  }};
  const wrapped={isValid:true,getComponent:()=>({container:proxy})} as unknown as Player;
  const interrupted=prepareNativeHuntingCache(wrapped,cache.record(heldAward),canCollect,true,owner);
  assert(cache.claim(owner,heldAward,interrupted,time)==='HELD','Lost native token reply did not retain the fresh award for review');
  const held=cache.record(heldAward);
  assert(observeNativeHuntingCache(leader,held,canCollect)===held.deliveryManifest,'The actual held token could not be verified after the lost reply');
  const heldSlot=JSON.parse(held.deliveryManifest!).slots[0].slot;
  const heldItem=inventory.getItem(heldSlot)!;
  assert(isLockedCacheToken(heldItem)&&!witness.container.getItem(0),'Held award token or witness chest changed');
  const heldIdentity=cacheItemIdentity(heldItem);
  inventory.moveItem(heldSlot,0,witness.container);
  assert(!inventory.getItem(heldSlot)&&cacheItemIdentity(witness.container.getItem(0)!)===heldIdentity,'Held token witness has an extra or changed copy');
  const forbidReplay={...interrupted,deliver:()=>{throw Error('Held cache token delivery replayed');}};
  assert(cache.claim(owner,heldAward,forbidReplay,time)==='HELD'&&cache.record(heldAward).revision===held.revision,
   'Held award replay advanced the saved state');
  receipt.checks.nativeHuntingCacheUncertainHeld=true;
  const plan=prepareNativeHuntingCache(leader,record,canCollect,true,owner);
  assert(cache.claim(owner,award,plan,time)==='COLLECTED','Cache did not issue a single actual item');
  const slot=JSON.parse(plan.manifest).slots[0].slot;
  const token=items(leader).getItem(slot);
  assert(token?.typeId==='economy:hunting_cache'&&token.amount===1&&token.maxAmount===1&&isLockedCacheToken(token),'Wrong or unprotected cache token');
  receipt.checks.nativeFullHuntingCacheDelivery=true;
  const free=Array.from({length:9},(_,i)=>i).find(i=>!items(member).getItem(i));
  assert(free!==undefined,'Native cache recipient needs an empty hotbar slot');items(leader).moveItem(slot,free,items(member));member.selectedSlotIndex=free;
  await wait(2);
  assert(items(member).getItem(free)?.typeId==='economy:hunting_cache'&&!items(leader).getItem(slot),'Cache transfer failed to move the actual token');
  const use=async(t:ChestTarget,step:number)=>{
   const point=floor(t),support=dim.getBlock(point)!;
   if(handheld){
    const inactive=floor(t===target?outside:target);
    dim.getBlock(inactive)!.setType('minecraft:air');
    dim.getBlock({...inactive,x:inactive.x+standingOffset})!.setType('minecraft:air');
    dim.getBlock({...point,x:point.x+standingOffset})!.setType('minecraft:stone');
    support.setType('minecraft:gold_block');
   }
   member.teleport({x:t.x+standingOffset+.5,y:t.y,z:t.z+.5},{dimension:dim,facingLocation:{x:t.x+.5,y:t.y,z:t.z+.5}});
   await wait(32);
   if(handheld)member.setRotation({x:28,y:90});
   if(handheld&&step===3){
    const occupants=dim.getEntities({location:t,volume:{x:.999,y:.999,z:.999}});
    receipt.cacheChestOccupants=occupants.map(e=>({type:e.typeId,location:e.location}));
    assert(!occupants.length,'The chest position is occupied before the approved placement tap');
   }
   if(!handheld){
    // Send two real block updates so the loopback client names the exact native runtime ID.
    support.setType('minecraft:andesite');await wait(2);support.setType('minecraft:stone');await wait(4);
   }
   const prior=receipt.cacheInteractions.length;
   const priorLandClaim=receipt.cacheLandClaimTaps.length;
   if(handheld)client.sendMessage(`Cache test ${step}/3. Stay on the stone pad. Tap the GOLD block’s top face with the Hunting Cache selected.`);
   else client.sendMessage('QUALIFICATION_CLICK '+JSON.stringify({...point,slot:free}));
   const matches=(e:{first:boolean;face:Direction;item?:string;block:{x:number;y:number;z:number}})=>
    e.first&&e.face===Direction.Up&&e.item==='economy:hunting_cache'&&e.block.x===point.x&&e.block.y===point.y&&e.block.z===point.z;
   let seen=prior;
   await observe(()=>{
    if(handheld&&step===1&&receipt.cacheLandClaimTaps.slice(priorLandClaim).some(matches))return true;
    for(;seen<receipt.cacheInteractions.length;seen++){
     const e=receipt.cacheInteractions[seen];
     if(matches(e))return true;
     assert(handheld,'Expected a real first use of the held cache on the selected support');
     if(e.first)client.sendMessage('That tap missed the top of the gold block. Look down and tap the top again.');
    }
    return false;
   },'No top-face Hunting Cache tap on the highlighted block',handheld?600:70);
  };
  await use(target,1);await wait(6);
  assert(cache.record(award).status==='COLLECTED'&&dim.getBlock(target)?.isAir&&items(member).getItem(free)?.typeId===token.typeId,'Outsider consumed a cache or changed the chest cell');
  teams.invite(owner,other,seq(owner),time);teams.join(other,team,seq(other),time,[]);bridge.publish();
  await use(outside,2);await observe(()=>denied>0,'Land Claim never denied the out-of-base native interaction');
  assert(dim.getBlock(outside)?.isAir&&cache.record(award).status==='COLLECTED'&&items(member).getItem(free)?.typeId===token.typeId,'Outside placement consumed the cache');
  await use(target,3);await observe(()=>cache.record(award).status==='DELIVERED','Native placement did not finish');
  assert(allowed>0&&!items(member).getItem(free),'Placement lacks Land Claim authorization or token consumption');
  const contents=observeChest(target,1);assert(contents.length===8,'Wrong fresh single-player recipe');
  const checkpoint={team,award,target,member:other,contents,heldAward,heldIdentity,witness:{
   dimension:witness.dimension,x:witness.x,y:witness.y,z:witness.z,
  }};world.setDynamicProperty(KEY,JSON.stringify(checkpoint));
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
 const held=service.record(saved.heldAward),token=world.getDimension(saved.witness.dimension).getBlock(saved.witness)
  ?.getComponent('minecraft:inventory')?.container?.getItem(0);
 assert(held.status==='HELD'&&token&&isLockedCacheToken(token)&&cacheItemIdentity(token)===saved.heldIdentity,'Saved held token or its entitlement changed');
 let deliveries=0;
 for(const fresh of [record,held]){
  const plan:HuntingCachePlan={awardId:fresh.id,recipient:fresh.recipient,revision:fresh.revision,catalog:fresh.catalog,
   manifest:fresh.deliveryManifest!,hasCapacity:true,nativeQualified:true,deliver:()=>{deliveries++;return 'DELIVERED';}};
  assert(service.claim(fresh.recipient,fresh.id,plan,Date.now())===fresh.status,'A stopped cache claim changed its state');
 }
 assert(deliveries===0,'A stopped cache claim attempted to mint a second token');
 receipt.checks.nativeHuntingCacheRestartNoReplay=true;
 let refused=false,writes=0;
 try{service.place(saved.member,saved.award,target,Date.now(),{guard:()=>{},fill:()=>{writes++;},verify:()=>false,consume:()=>{writes++;}});}catch{refused=true;}
 assert(refused&&writes===0,'Stopped placement replay wrote to the chest or inventory');
 receipt.checks.nativePlaceableCacheRestoreOnce=true;
}
