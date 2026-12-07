import {system,world,type Player,type Block,type ItemStack} from '@minecraft/server';
import {WeeklyHuntingCaches,awardedCacheChestContents,type ChestTarget} from '../core/weekly_cache.js';
import {teamNumber} from '../core/team_bases.js';
import {prepareHuntingCacheItems,cacheItemIdentity,CACHE_TOKEN} from '../runtime/weekly_cache.js';
import {refreshCacheTokens} from '../runtime/hunting_cache_custody.js';
import type {Installed} from './financial_gameplay.js';
type CachePlacementServices=Pick<Installed,'gateway'|'teams'|'platform'>;

const deltas:Record<string,readonly [number,number,number]>={Up:[0,1,0],Down:[0,-1,0],North:[0,0,-1],South:[0,0,1],West:[-1,0,0],East:[1,0,0]};
const CARDINAL=[[1,0],[-1,0],[0,1],[0,-1]] as const;
const same=(a:ChestTarget,b:ChestTarget)=>a.dimension===b.dimension&&a.x===b.x&&a.y===b.y&&a.z===b.z;
function idOf(item:ItemStack|undefined):string|undefined{
 const id=item?.typeId==='economy:hunting_cache'&&item.amount===1&&item.getDynamicProperty('economy:cache_id');
 return typeof id==='string'?id:undefined;
}
export function installCacheItemUse(state:CachePlacementServices):()=>void{
 const cache=new WeeklyHuntingCaches(state.gateway);
 interface Pending {id:string;player:Player;account:string;slot:number;award:string;target:ChestTarget;expires:number;}
 const pending=new Map<string,Pending>();let next=0;
 const ready=()=>!state.platform.bank.isMaintenance()&&state.gateway.ready&&state.platform.isNativeHuntingCacheQualified?.()===true;
 const interact=world.beforeEvents.playerInteractWithBlock.subscribe(event=>{
  if(event.itemStack?.typeId!=='economy:hunting_cache')return;
  event.cancel=true;
  if(!event.isFirstEvent)return;
  const p=event.player,slot=p.selectedSlotIndex,award=idOf(event.itemStack),clicked=event.block.location,dim=p.dimension.id,delta=deltas[event.blockFace];
  system.run(()=>{
   if(!p.isValid)return;
   try{
    if(!award||!delta||!ready())throw Error('Hunting Cache placement is unavailable.');
    const account=state.platform.account(p),record=cache.record(award);
    if(!record.format||!['COLLECTED','PLACING'].includes(record.status))throw Error('This Hunting Cache is unavailable or already used.');
    if(state.teams.member(account).teamId!==record.teamId)throw Error('Use this inside your team base.');
    const target={dimension:dim,x:clicked.x+delta[0],y:clicked.y+delta[1],z:clicked.z+delta[2]};
    if(record.placement&&same(record.placement.target,{dimension:dim,...clicked}))Object.assign(target,clicked);
    const id='cache_'+system.currentTick+'_'+(++next);
    const row:Pending={id,player:p,account,slot,award,target,expires:Date.now()+3000};
    pending.set(p.id,row);system.runTimeout(()=>{if(pending.get(p.id)===row){pending.delete(p.id);if(p.isValid)p.sendMessage('Use this inside your team base.');}},60);
    system.sendScriptEvent('economy:cache_base_check',JSON.stringify({version:1,id,team:teamNumber(record.teamId),target,player:p.id}));
   }catch(error){p.sendMessage(String(error));}
  });
 });
 const ack=system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='economy:cache_base_ack'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||event.message.length>1500)return;
  let player:Player|undefined;
  try{
   const proof=JSON.parse(event.message),row=[...pending.values()].find(q=>q.id===proof.id);
   if(!row)return;
   player=row.player;pending.delete(player.id);
   const p=player,t=row.target,dim=world.getDimension(t.dimension),record=cache.record(row.award);
   const container=()=>p.getComponent('minecraft:inventory')?.container;
   const block=():Block=>{const result=dim.getBlock(t);if(!result)throw Error('Load the cache position first.');return result;};
   const expected=prepareHuntingCacheItems(awardedCacheChestContents(record));
   const guard=()=>{
    const auth=world.scoreboard.getObjective('lc_cache_auth'),feet=p.location;
    if(!p.isValid||!ready()||proof.allowed!==true||Date.now()>row.expires||!auth||!Number.isSafeInteger(proof.boot)||proof.boot<=0||!Number.isSafeInteger(proof.revision)||proof.revision<=0||auth.getScore('boot')!==proof.boot||auth.getScore('revision')!==proof.revision||
      p.dimension.id!==t.dimension||!proof.feet||Math.floor(feet.x)!==proof.feet.x||Math.floor(feet.y)!==proof.feet.y||Math.floor(feet.z)!==proof.feet.z||
      state.platform.account(p)!==row.account||state.teams.member(row.account).teamId!==record.teamId||p.selectedSlotIndex!==row.slot||idOf(container()?.getItem(row.slot))!==record.id)throw Error('Use this inside your team base.');
    if(record.status==='COLLECTED'){
     if(!block().isAir||!dim.getBlock({...t,y:t.y-1})?.isSolid||!dim.getBlock({...t,y:t.y+1})?.isAir)throw Error('Choose an empty, supported chest position with room to open it.');
     for(const [dx,dz] of CARDINAL){const side=dim.getBlock({...t,x:t.x+dx,z:t.z+dz});if(!side||side.typeId==='minecraft:chest')throw Error('Leave a block of space between this cache and another chest.');}
     if(dim.getEntities({location:t,volume:{x:.999,y:.999,z:.999}}).length)throw Error('Step clear of the chest position.');
    }
   };
   const chest=()=>{const b=block(),c=b.getComponent('minecraft:inventory')?.container;if(b.typeId!=='minecraft:chest'||c?.size!==27)throw Error('Expected a single cache chest');return c;};
   cache.place(row.account,record.id,t,Date.now(),{guard,fill:()=>{block().setType('minecraft:chest');const c=chest();if(c.emptySlotsCount!==27)throw Error('New cache chest is not empty');expected.forEach((item,slot)=>c.setItem(slot,item));},
    verify:()=>{const c=chest();for(let i=0;i<c.size;i++){const actual=c.getItem(i),wanted=expected[i];if(wanted?(!actual||cacheItemIdentity(actual)!==cacheItemIdentity(wanted)):!!actual)return false;}return true;},
    consume:()=>{const c=container();if(c&&idOf(c.getItem(row.slot))===record.id){c.setItem(row.slot,undefined);
     // The spent receipt is already durable; an unverified removal is retired by the next inventory refresh.
     if(idOf(c.getItem(row.slot))===record.id)console.warn(`[HUNTING_CACHE] ${JSON.stringify({spentTokenRetained:record.id})}`);}}
   });
   p.sendMessage('Your Hunting Cache is ready. Open the chest to collect the prize.');
  }catch(error){if(player?.isValid)player.sendMessage(String(error));}
 });
 const custody=installCacheTokenCustody(state,cache);
 return ()=>{world.beforeEvents.playerInteractWithBlock.unsubscribe(interact);system.afterEvents.scriptEventReceive.unsubscribe(ack);pending.clear();custody();};
}

/** Locks old unplaced tokens, retires spent ones and refuses entity handoff (allays, item frames, trades). */
export function installCacheTokenCustody(state:CachePlacementServices,cache:WeeklyHuntingCaches=new WeeklyHuntingCaches(state.gateway)):()=>void{
 const context={caches:cache,account:(p:Player)=>state.platform.account(p),teamOf:(account:string)=>state.teams.member(account).teamId};
 const holding=(p:Player)=>{try{const c=p.getComponent('minecraft:inventory')?.container;if(!c)return false;for(let i=0;i<c.size;i++)if(c.getItem(i)?.typeId===CACHE_TOKEN)return true;}catch{}return false;};
 const refresh=(p:Player)=>{
  // Inventory scan first: gateway readiness runs a full ledger audit, so token-less players must never reach it.
  if(!p.isValid||!holding(p)||!state.gateway.ready)return;
  try{const result=refreshCacheTokens(p,context);if(result.upgraded.length||result.retired.length||result.skipped.length)console.warn(`[HUNTING_CACHE] ${JSON.stringify({player:p.name,...result})}`);}
  catch(error){console.warn(`[HUNTING_CACHE] ${String(error)}`);}
 };
 const spawn=world.afterEvents.playerSpawn.subscribe(({player})=>system.run(()=>refresh(player)));
 const change=world.afterEvents.playerInventoryItemChange.subscribe(({player,itemStack})=>{if(itemStack?.typeId===CACHE_TOKEN)system.run(()=>refresh(player));});
 const handoff=world.beforeEvents.playerInteractWithEntity.subscribe(event=>{
  if(event.itemStack?.typeId!==CACHE_TOKEN)return;
  event.cancel=true;const p=event.player;system.run(()=>{if(p.isValid)p.sendMessage('Hunting Cache tokens stay with your team. Use it inside your team base.');});
 });
 const interval=system.runInterval(()=>{for(const p of world.getAllPlayers())refresh(p);},200);
 return ()=>{world.afterEvents.playerSpawn.unsubscribe(spawn);world.afterEvents.playerInventoryItemChange.unsubscribe(change);world.beforeEvents.playerInteractWithEntity.unsubscribe(handoff);system.clearRun(interval);};
}
