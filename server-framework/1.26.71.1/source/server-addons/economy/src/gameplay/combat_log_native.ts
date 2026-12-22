import {gameplayPlayers,isMapSurveyor,isSurveyorDeparture,afterGameplaySpawn} from '../runtime/map_surveyor_identity.js';
import {world,system,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {CombatLogRecovery,type CombatLogRecord} from '../core/combat_log_recovery.js';
import {CombatLogCoordinator,type CombatLogNativeRequest} from './combat_log_coordinator.js';
import type {Installed} from './financial_gameplay.js';

export function combatLogRequest(record:CombatLogRecord):CombatLogNativeRequest {
 if(!record.executionEntityId||!record.executionSessionId)throw Error('Combat-log execution session missing');
 return {version:1,accountId:record.accountId,consequenceId:record.consequenceId,entityId:record.executionEntityId,
  sessionId:record.executionSessionId,lifeSequence:record.lifeSequence,location:{...record.location}};
}
/** The qualification callback stays false in production until the installed
 * departure/shutdown/native-death/custody campaign is source-bound and passed. */
export function installCombatLogNative(state:Installed,qualification:()=>boolean):void {
 if(state.combatLog)return;
 const sessions=new Map<string,{player:Player;token:string}>();let serial=0,stopping=false;
 const departingNames=new Map<string,string>(),safetyRequests=new Map<string,{accountId:string;consequenceId:string;timer:number}>();
 const boot=`clog_${Date.now()}_${Math.random().toString(36).slice(2)}`;
 const before=world.beforeEvents as Record<string,any>,after=world.afterEvents as Record<string,any>,shutdown=(system.beforeEvents as any)?.shutdown;
 const supported=[before.playerLeave,after.playerLeave,after.playerSpawn,system.afterEvents.scriptEventReceive,shutdown]
  .every(signal=>typeof signal?.subscribe==='function'&&typeof signal?.unsubscribe==='function');
 const register=(player:Player)=>{if(player?.isValid)sessions.set(player.id,{player,token:`${boot}_${++serial}`});};
 for(const player of gameplayPlayers())register(player);
 const recovery=new CombatLogRecovery(state.gateway);
 const qualified=()=>supported&&!stopping&&qualification();
 const send=(action:string,request:CombatLogNativeRequest)=>world.getDimension('minecraft:overworld').runCommand('scriptevent economy:combat_log '+JSON.stringify({action,request}));
 const notified=new Set<string>();
 const coordinator=new CombatLogCoordinator(recovery,{
  get qualified(){return qualified();},
  observe:entityId=>{
   const binding=state.online.get(entityId),session=sessions.get(entityId);
   if(!binding||!session||!binding.player.isValid||session.player!==binding.player)return;
   const life=state.gateway.read<{sequence:number;dead:boolean}>(`combat:life:${binding.account}`);if(!life)return;
   return {entityId,accountId:binding.account,sessionId:session.token,lifeSequence:life.sequence,location:{...binding.player.location,dimension:binding.player.dimension.id},
    counter:state.counterDeparture?.(binding.account,Date.now()),inArena:state.combat.isArenaAdmitted(binding.account)||state.classify?.(binding.player)==='ARENA'};
  },
  writable:callback=>{system.run(()=>{try{callback();}catch(error){state.lastError=String(error);console.warn('[Combat-log] Recovery held: '+String(error));}});},
  requestExecution:request=>send('EXECUTE',request),
  departureSafety:{nonce:()=>`${boot}_safety_${++serial}`,request:(record,entityId)=>{
   const playerName=departingNames.get(entityId),requestId=record.safety?.requestId;
   if(!playerName||!requestId)throw Error('Captured native departure identity is unavailable');
   const entry={accountId:record.accountId,consequenceId:record.consequenceId,timer:0};safetyRequests.set(requestId,entry);
   entry.timer=system.runTimeout(()=>{
    if(stopping||safetyRequests.get(requestId)!==entry)return;safetyRequests.delete(requestId);
    try{recovery.holdForReview(record.accountId,record.consequenceId,'Protected-base departure acknowledgement was not verified; inspect the captured location before any consequence.',Date.now());}catch(error){state.lastError=String(error);}
   },100);
   world.getDimension('minecraft:overworld').runCommand('scriptevent economy:departure_safety '+JSON.stringify({version:1,requestId,accountId:record.accountId,
    consequenceId:record.consequenceId,playerName,nativePlayerId:entityId,location:record.location,departedAt:record.departedAt}));
  }},
  notifyPending:(entityId,message)=>state.online.get(entityId)?.player.sendMessage('§e[Combat-log] '+message),now:Date.now,
 },boot);
 // Ownership is fixed for this installation. Shutdown disables execution but
 // must not switch back to a legacy penalty producer during playerLeave.
 state.combatLog={recovery,coordinator,qualified,ownsWilderness:qualified()};
 const subscribe=(signal:any,callback:(event:any)=>void)=>{signal.subscribe(callback);state.stop.push(()=>signal.unsubscribe(callback));};
 if(!supported)return;
 subscribe(shutdown,()=>{stopping=true;coordinator.shutdown();});
 subscribe(before.playerLeave,event=>{if(isMapSurveyor(event.player))return;try{if(departingNames.size<256)departingNames.set(event.player.id,event.player.name);coordinator.beforeLeave(event.player.id);}catch(error){state.lastError=String(error);}});
 subscribe(after.playerLeave,event=>{if(isSurveyorDeparture(event.playerId))return;try{coordinator.afterLeave(event.playerId);}catch(error){state.lastError=String(error);}sessions.delete(event.playerId);system.run(()=>departingNames.delete(event.playerId));});
 subscribe(after.playerSpawn,event=>afterGameplaySpawn(event.player,()=>{
  register(event.player);system.run(()=>{try{coordinator.reconnect(event.player.id);}catch(error){state.lastError=String(error);}});
 }));
 subscribe(system.afterEvents.scriptEventReceive,event=>{
  if(event.id==='economy:departure_safety_ack'){
   if(event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||stopping)return;
   try{
    if(event.message.length>3072)return;const packet=JSON.parse(event.message),entry=safetyRequests.get(packet.requestId);
    if(!entry||packet.version!==1||entry.accountId!==packet.accountId||entry.consequenceId!==packet.consequenceId||typeof packet.safe!=='boolean')return;
    const record=recovery.read(entry.accountId);
    if(!record||record.consequenceId!==entry.consequenceId||record.departedAt!==packet.departedAt||!packet.location||
      ['dimension','x','y','z'].some(key=>(record.location as any)[key]!==packet.location[key]))return;
    recovery.acknowledgeDepartureSafety(entry.accountId,entry.consequenceId,packet.requestId,{safe:packet.safe,claimId:packet.claimId,checkedAt:packet.checkedAt},Date.now(),(draft,record)=>{
      const target=[...state.online.values()].find(b=>b.account===record.opponentAccountId)?.player;
      const heal=!!target?.isValid&&state.classify?.(target)==='WILDERNESS'&&target.dimension.id===record.location.dimension;
      state.combat.settleCounterDeparture(draft,record,heal);
    });
    system.clearRun(entry.timer);safetyRequests.delete(packet.requestId);
   }catch(error){state.lastError=String(error);}
   return;
  }
  if(event.id!=='economy:combat_log_ack'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||stopping)return;
  try{
   if(event.message.length>4096)return;const packet=JSON.parse(event.message),request=packet.request as CombatLogNativeRequest;
   if(packet.version!==1||request?.version!==1)return;
   const record=recovery.read(request.accountId);if(!record||record.consequenceId!==request.consequenceId)return;
   if(packet.phase==='HELD'||packet.phase==='REJECTED'){
    const reason=typeof packet.reason==='string'?packet.reason.replace(/[\x00-\x1f\x7f]/g,'').slice(0,400):'Native grave recovery requires operator review.';
    coordinator.acknowledge(request,{heldReason:reason||'Native grave recovery requires operator review.'});
    if(!notified.has(request.consequenceId)){
     notified.add(request.consequenceId);
     state.online.get(request.entityId)?.player.sendMessage('§e[Combat-log] Recovery is held safely for operator review: '+reason);
     for(const player of gameplayPlayers())if(player.playerPermissionLevel===PlayerPermissionLevel.Operator)player.sendMessage('§e[Combat-log review] '+request.accountId+': '+reason);
    }
    return;
   }
   if(packet.phase==='GRAVE_READY'){
    // The actual finance entityDie producer owns death/payment acknowledgement.
    // A Grave message alone cannot authorize an account award.
    coordinator.acknowledge(request,{death:true,graveId:packet.graveId});
    const financial=state.gateway.read<{lastSequence:number}>(`service:cursor:death:${request.accountId}`);
    if(financial?.lastSequence===request.lifeSequence&&!state.gateway.read(`combat:pending_death:${request.accountId}`))coordinator.acknowledge(request,{financial:true});
    if(recovery.read(request.accountId)?.phase==='COMPLETE')send('COMPLETE',request);
   }
  }catch(error){state.lastError=String(error);console.warn('[Combat-log] Native acknowledgement held: '+String(error));}
 });
 // Read-only and audit-free: the loop below acts only on an online binding whose saved record is not
 // COMPLETE or EXEMPT. A record that cannot be read counts as pending so the full path handles it.
 const pendingOnline=():boolean=>{
  for(const binding of state.online.values()){try{if(recovery.blocksGameplay(binding.account))return true;}catch{return true;}}
  return false;
 };
 const interval=system.runInterval(()=>{
  if(stopping||!pendingOnline()||!state.gateway.ready)return;
  for(const binding of state.online.values())try{
   const record=recovery.read(binding.account);if(!record||record.phase==='COMPLETE'||record.phase==='EXEMPT')continue;
   if(record.safety?.status==='PENDING'&&!safetyRequests.has(record.safety.requestId)){
    recovery.holdForReview(binding.account,record.consequenceId,'Departure safety verification was interrupted; inspect the original captured location. Do not infer arrival from the reconnect position.',Date.now());continue;
   }
   if(record.phase==='READY')coordinator.reconnect(binding.player.id);
   else if(record.executionEntityId)send('STATUS',combatLogRequest(record));
  }catch(error){state.lastError=String(error);}
 },40);state.stop.push(()=>{stopping=true;coordinator.shutdown();system.clearRun(interval);for(const entry of safetyRequests.values())system.clearRun(entry.timer);safetyRequests.clear();departingNames.clear();});
 for(const player of gameplayPlayers())system.run(()=>coordinator.reconnect(player.id));
}
