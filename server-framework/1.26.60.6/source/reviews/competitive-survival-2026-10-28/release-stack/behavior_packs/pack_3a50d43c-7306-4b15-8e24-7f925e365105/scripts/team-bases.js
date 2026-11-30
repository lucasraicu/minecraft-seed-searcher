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
    const rows=plots.map(c=>{
        if(!Number.isSafeInteger(c.baseId)||c.baseId<1)throw Error('Missing protected base serial');
        const title=c.baseTeam??0;
        const owner=title?'':c.basePlayerId?'id:'+c.basePlayerId:'name:'+c.owner;
        return [c.baseId+'|'+owner,title];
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
    observeClaimWrites(refresh);
    refresh();
    system.runInterval(()=>{if(scoreOf(board,'!epoch')!==epoch)refresh();},20);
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
    return ALL_DATA.claims.filter(claim=>{
        if(claim.owner==='Server')return false;
        if(ownsBase(player,claim))return true;
        if(!scope.team||baseTeam(claim))return false;
        const owner=claim.basePlayerId?'p|'+claim.basePlayerId:'u|'+claim.owner;
        return Math.floor((scoreOf(board,owner)??0)/16)===scope.team;
    });
}
export function mayUseBase(player,claim){
    if(!claim.baseId)return claim.owner===player.name||(!(claim.banned??[]).includes(player.name)&&(claim.members??[]).includes(player.name));
    if(!access())return false;
    if(baseTeam(claim))return ownsBase(player,claim);
    return soloOwner(player,claim)||(!(claim.banned??[]).includes(player.name)&&(claim.members??[]).includes(player.name));
}
export function safeBaseDeparture(claim,packet){
    const board=access();
    if(!board)return false;
    const team=baseTeam(claim);
    if(team)return Math.floor((scoreOf(board,'a|'+packet.accountId)??0)/16)===team;
    return (claim.owner===packet.playerName||(claim.members??[]).includes(packet.playerName))&&!(claim.banned??[]).includes(packet.playerName);
}
export function baseOwnerLabel(claim){
    if(!claim.baseId)return claim.owner;
    const team=baseTeam(claim);
    if(!team)return claim.owner;
    const prefix='n|'+team+'|';
    const found=access()?.getParticipants().find(p=>p.displayName.startsWith(prefix));
    return found?.displayName.slice(prefix.length)??'Team '+team;
}
