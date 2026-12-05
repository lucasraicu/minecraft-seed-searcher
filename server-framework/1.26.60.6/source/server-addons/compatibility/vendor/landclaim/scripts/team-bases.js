import {world,system} from '@minecraft/server';
import {ALL_DATA,isStorageReady,saveAllData,observeClaimWrites,getClaimAt} from './database.js';

const LAND='lc_base_plots', ACCESS='ec_base_access';
let epoch=0, published='';
// The native API throws for an unknown fake-player identity on first use.
function scoreOf(board, key){
    if(!board)return;
    try{return board.getScore(key);}catch(error){
        if(!String(error).includes('Failed to resolve identity'))throw error;
    }
}
function clearOpened(board, key){if(scoreOf(board,key)!==undefined)board.removeParticipant(key);}
export function allocateBaseId(){
    const settings=ALL_DATA.globalSettings;
    const id=settings.nextBaseSerial??1;
    if(!Number.isSafeInteger(id)||id<1||id>=2147483647)throw Error('Land claim serial exhausted');
    settings.nextBaseSerial=id+1;
    return id;
}
function syncDirectory(){
    const board=world.scoreboard.getObjective(LAND)??world.scoreboard.addObjective(LAND,'Protected bases');
    if(!isStorageReady()){board.setScore('!epoch',0);published='';return;}
    const plots=ALL_DATA.claims.filter(c=>c.owner!=='Server');
    const rows=plots.flatMap(c=>{
        if(!Number.isSafeInteger(c.baseId)||c.baseId<1)throw Error('Missing protected base serial');
        const title=c.baseTeam??0;
        const owner=title?'':c.basePlayerId?'id:'+c.basePlayerId:'name:'+c.owner;
        return [[c.baseId+'|'+owner,title],['meta|'+c.baseId+'|'+String(c.name??'Base').replace(/[\x00-\x1f§]/g,'').slice(0,32),c.isPublished?1:0]];
    });
    const signature=JSON.stringify(rows);
    if(signature===published&&scoreOf(board,'!epoch')===epoch)return;
    board.setScore('!epoch',0);
    const desired=new Map(rows);
    for(const row of board.getScores()){
        const key=row.participant.displayName;
        if(key==='!epoch')continue;
        if(!desired.has(key))board.removeParticipant(row.participant);
        else if(desired.get(key)===row.score)desired.delete(key);
    }
    for(const [key,value] of desired)board.setScore(key,value);
    board.setScore('!epoch',epoch);
    published=signature;
}
export function installTeamBases(){
    const board=world.scoreboard.getObjective(LAND)??world.scoreboard.addObjective(LAND,'Protected bases');
    const previous=scoreOf(board,'!epoch');
    epoch=1+Math.floor(Math.random()*2147483645);
    if(previous===epoch)epoch=epoch===1?2:epoch-1;
    board.setScore('!epoch',0);
    const refresh=()=>{try{syncDirectory();}catch(error){board.setScore('!epoch',0);console.warn('[Base registry] '+error);}};
    if(!isStorageReady())return;
    const plots=ALL_DATA.claims.filter(c=>c.owner!=='Server'), seen=new Set();
    for(const c of plots)if(c.baseId!==undefined){
        if(!Number.isSafeInteger(c.baseId)||c.baseId<1||seen.has(c.baseId))throw Error('Invalid or duplicate protected base serial');
        seen.add(c.baseId);
    }
    const highest=plots.reduce((n,c)=>Math.max(n,c.baseId??0),0);
    ALL_DATA.globalSettings.nextBaseSerial=Math.max(ALL_DATA.globalSettings.nextBaseSerial??1,highest+1);
    let changed=false;
    for(const claim of plots)if(claim.baseId===undefined){claim.baseId=allocateBaseId();changed=true;}
    if(changed&&!saveAllData())return;
    const opened=world.scoreboard.getObjective('lc_open_base')??world.scoreboard.addObjective('lc_open_base','Open base containers');
    for(const p of opened.getParticipants())opened.removeParticipant(p);
    world.afterEvents.blockContainerOpened.subscribe(event=>{
        const actor=event.openSource.entity;
        if(actor?.typeId==='minecraft:player'&&getClaimAt(event.block.location,event.block.dimension.id)?.baseId)opened.setScore('p|'+actor.id,1);
    });
    world.afterEvents.blockContainerClosed.subscribe(event=>{
        const actor=event.closeSource.entity;
        if(actor?.typeId==='minecraft:player')clearOpened(opened,'p|'+actor.id);
    });
    world.afterEvents.playerLeave.subscribe(event=>clearOpened(opened,'p|'+event.playerId));
    const cacheAuthority=world.scoreboard.getObjective('lc_cache_auth')??world.scoreboard.addObjective('lc_cache_auth','Cache placement authority');
    cacheAuthority.setScore('boot',epoch);
    let claimRevision=1;
    cacheAuthority.setScore('revision',claimRevision);
    observeClaimWrites(()=>{
        cacheAuthority.setScore('revision',++claimRevision);
        refresh();
    });
    refresh();
    system.runInterval(()=>{
        if(scoreOf(board,'!epoch')!==epoch)refresh();
        reconcileTeamLand();
    },20);
}
// Economy grants expiry for the saved serial and owner. Removing the claim releases its protection.
export function reconcileTeamLand(){
    const board=access();if(!board)return;
    const previous=ALL_DATA.claims.slice(),undo=[],migrated=[],renamed=[];
    // Label only: an ID-owned solo base shows its owner's current gamertag. Access never reads this name.
    const online=new Map((world.getAllPlayers?.()??[]).map(p=>[p.id,p.name]));
    for(const claim of previous){
        if(!claim.baseId||claim.owner==='Server'||claim.baseTeam)continue;
        const reclaimed=scoreOf(board,'reclaim|'+claim.baseId);
        if(reclaimed>0&&reclaimed===scoreOf(board,'b|'+claim.baseId)){
            undo.push([claim,claim.isPublished,claim.baseTeam]);
            claim.baseTeam=reclaimed;claim.isPublished=false;
            continue;
        }
        const owner=claim.basePlayerId?'id:'+claim.basePlayerId:'name:'+claim.owner;
        if(scoreOf(board,'expire|'+claim.baseId+'|'+owner)===1&&!baseTeam(claim)){
            ALL_DATA.claims.splice(ALL_DATA.claims.indexOf(claim),1);
            continue;
        }
        if(claim.basePlayerId&&!baseTeam(claim)){
            const current=online.get(claim.basePlayerId);
            if(typeof current==='string'&&current.trim()&&current!==claim.owner){renamed.push([claim,claim.owner]);claim.owner=current;}
            continue;
        }
        if(!claim.basePlayerId&&!baseTeam(claim)&&!scoreOf(board,'grace|'+claim.baseId)){
            const candidates=(world.getAllPlayers?.()??[]).filter(p=>p.name===claim.owner&&scoreOf(board,'legacy|'+p.name+'|'+p.id)===1);
            if(candidates.length===1&&!previous.some(c=>c.owner===claim.owner&&c.basePlayerId&&c.basePlayerId!==candidates[0].id)){
                migrated.push(claim);claim.basePlayerId=candidates[0].id;
            }
        }
    }
    if(previous.length===ALL_DATA.claims.length&&!undo.length&&!migrated.length&&!renamed.length)return;
    if(!saveAllData(true)){
        ALL_DATA.claims.splice(0,ALL_DATA.claims.length,...previous);
        for(const claim of migrated)delete claim.basePlayerId;
        for(const [claim,name] of renamed)claim.owner=name;
        for(const [claim,published,team] of undo){claim.isPublished=published;claim.baseTeam=team;}
    }
}
function access(){
    if(!epoch||!isStorageReady()||scoreOf(world.scoreboard.getObjective(LAND),'!epoch')!==epoch)return;
    const board=world.scoreboard.getObjective(ACCESS);
    if(scoreOf(board,'!ready')===epoch)return board;
}
export function baseScope(player){
    const board=access(), value=scoreOf(board,'p|'+player.id);
    if(!Number.isInteger(value)||value<0)return;
    const team=Math.floor(value/16), role=value%16;
    return {team,manager:!team||((role-1)%3)>0,limit:team?2:1};
}
export function publishedBase(claim){
    return !!claim?.isPublished&&(!claim.baseId||!!claim.baseTeam||!scoreOf(access(),'reclaim|'+claim.baseId));
}
export function baseTeam(claim){
    if(!claim.baseId)return 0;
    return claim.baseTeam||scoreOf(access(),'b|'+claim.baseId)||0;
}
function soloOwner(player,claim){return claim.basePlayerId?claim.basePlayerId===player.id:claim.owner===player.name;}
export function ownsBase(player,claim){
    if(!claim.baseId)return claim.owner===player.name;
    const scope=baseScope(player);
    if(!scope)return false;
    const team=baseTeam(claim);
    return team?team===scope.team:soloOwner(player,claim);
}
export function quotaClaims(player){
    const scope=baseScope(player), board=access();
    if(!scope||!board)throw Error('Base permissions are loading');
    return ALL_DATA.claims.filter(claim=>claim.owner!=='Server'&&(scope.team?
        baseTeam(claim)===scope.team:ownsBase(player,claim)));
}
export function mayUseBase(player,claim){
    if(!claim.baseId)return claim.owner===player.name||(!(claim.banned??[]).includes(player.name)&&(claim.members??[]).includes(player.name));
    if(!access())return false;
    if(baseTeam(claim))return ownsBase(player,claim);
    return soloOwner(player,claim)||(!(claim.banned??[]).includes(player.name)&&(claim.members??[]).includes(player.name));
}
export function safeBaseDeparture(claim,packet){
    const board=access();
    if(!board)throw Error('Base permissions are loading');
    const team=baseTeam(claim);
    if(team)return Math.floor((scoreOf(board,'a|'+packet.accountId)??0)/16)===team;
    if(claim.basePlayerId&&(typeof packet.nativePlayerId!=='string'||!packet.nativePlayerId||packet.nativePlayerId.length>160))
        throw Error('Stable departure identity required');
    const owner=claim.basePlayerId?claim.basePlayerId===packet.nativePlayerId:claim.owner===packet.playerName;
    return (owner||(claim.members??[]).includes(packet.playerName))&&!(claim.banned??[]).includes(packet.playerName);
}
export function baseOwnerLabel(claim){
    if(!claim.baseId)return claim.owner;
    const team=baseTeam(claim);
    if(!team)return claim.owner;
    const prefix='n|'+team+'|';
    const found=access()?.getParticipants().find(p=>p.displayName.startsWith(prefix));
    return found?.displayName.slice(prefix.length)??'Team '+team;
}

// A wall snapshot uses the same publication and current team directory as the claim editor.
export function installMapBaseDirectory(){
    system.afterEvents.scriptEventReceive.subscribe(event=>{
        if(event.id!=='economy:map_wall_bases'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||
           !/^wall_[0-9]+_[0-9]+$/.test(event.message)||event.message.length>64)return;
        const board=access();
        const names=new Map();
        if(board)for(const entry of board.getParticipants()){
            const match=/^n\|(\d+)\|(.+)$/.exec(entry.displayName);
            if(match)names.set(Number(match[1]),match[2]);
        }
        const online=new Map(world.getAllPlayers().map(player=>[player.id,player.name]));
        const rows=[];
        if(board)for(const claim of ALL_DATA.claims){
            if(!Number.isSafeInteger(claim.baseId)||claim.baseId<1||claim.owner==='Server'||
               (claim.dimension??'minecraft:overworld')!=='minecraft:overworld'||!publishedBase(claim))continue;
            const team=baseTeam(claim),owner=team?names.get(team):(online.get(claim.basePlayerId)??claim.owner);
            if(typeof owner!=='string'||!owner.trim())continue;
            const x=(claim.min.x+claim.max.x+1)/2,z=(claim.min.z+claim.max.z+1)/2;
            if(Number.isFinite(x)&&Number.isFinite(z))rows.push({id:claim.baseId,name:owner,x,z});
        }
        const pages=Math.max(1,Math.ceil(rows.length/16));
        for(let page=0;page<pages;page++)system.sendScriptEvent('economy:map_wall_base_rows',JSON.stringify({
            request:event.message,page,pages,rows:rows.slice(page*16,page*16+16)
        }));
    },{namespaces:['economy']});
}
