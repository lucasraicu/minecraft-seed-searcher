import {system,world,type ScoreboardObjective} from '@minecraft/server';
import type {TeamBasePort,BasePlot} from '../core/team_bases.js';
import {teamNumber} from '../core/team_bases.js';
import {TeamService} from '../core/teams.js';
import type {FinancialGateway} from '../core/financial_gateway.js';
import type {EconomyPlatform} from './platform.js';

const LAND='lc_base_plots', ACCESS='ec_base_access';
/** Scoreboard objectives are shared by packs. Each pack rebuilds its own
 * read-only projection from durable records. A new land-pack boot issues a
 * challenge so a previous process's cached permissions cannot be reused. */
export function teamBaseBridge(platform:EconomyPlatform,gateway:FinancialGateway):TeamBasePort & {start():()=>void} {
  let lastOnline='', lastEpoch=0, board:ScoreboardObjective|undefined;
  const reader=new TeamService(gateway,()=>false);
  function scoreOf(objective:ScoreboardObjective|undefined,key:string):number|undefined {
    if(!objective)return;
    try{return objective.getScore(key);}catch(error){if(!String(error).includes('Failed to resolve identity'))throw error;}
  }
  const directory=()=>{
    const plots=world.scoreboard.getObjective(LAND);
    if(!plots||!(Number(scoreOf(plots,'!epoch'))>0))throw Error('Land Claim is loading. Reopen Teams in a moment.');
    return plots;
  };
  function readPlots():BasePlot[] {
    const rows:BasePlot[]=[];
    for(const entry of directory().getScores()){
      const key=entry.participant.displayName;
      if(key==='!epoch')continue;
      const match=/^(\d+)\|(.*)$/.exec(key);
      if(!match||!Number.isSafeInteger(Number(match[1]))||entry.score<0)throw Error('Invalid land ownership directory');
      rows.push({serial:Number(match[1]),owner:match[2],team:entry.score});
    }
    return rows.sort((a,b)=>a.serial-b.serial);
  }
  function invalidate(){
    board=world.scoreboard.getObjective(ACCESS)??world.scoreboard.addObjective(ACCESS,'Team base access');
    board.setScore('!ready',0);
    lastEpoch=0;
  }
  function publish(){
    invalidate();
    if(!gateway.ready)return;
    const epoch=scoreOf(directory(),'!epoch')!, desired=new Map<string,number>();
    for(const team of reader.list()){
      const number=teamNumber(team.id);
      desired.set('n|'+number+'|'+team.name,number);
      for(const m of team.members){
        const role=m.role==='OWNER'?3:m.role==='OFFICER'?2:1;
        const value=number*16+(team.members.length-1)*3+role;
        desired.set('a|'+m.accountId,value);
        const display=platform.engine.getAccount(m.accountId)?.displayName;
        if(display)desired.set('u|'+display,value);
        const nativeId=world.getDynamicProperty('bedrock_econ:account_binding:'+m.accountId);
        if(typeof nativeId==='string')desired.set('p|'+nativeId,value);
      }
    }
    for(const player of world.getAllPlayers()){
      const account=world.getDynamicProperty('bedrock_econ:player_binding:'+player.id);
      const reverse=typeof account==='string'&&world.getDynamicProperty('bedrock_econ:account_binding:'+account);
      desired.set('p|'+player.id,reverse===player.id?desired.get('a|'+account)??0:0);
    }
    for(const key of gateway.engine.getLedger().publicHolds.keys()){
      if(!key.startsWith('base:title:'))continue;
      const title=gateway.read<{team:number}>(key);
      if(!title||!Number.isSafeInteger(title.team)||title.team<1)throw Error('Invalid saved base title');
      desired.set('b|'+key.slice('base:title:'.length),title.team);
    }
    for(const row of board!.getScores()){
      const name=row.participant.displayName;
      if(name==='!ready')continue;
      if(!desired.has(name))board!.removeParticipant(row.participant);
      else if(desired.get(name)===row.score)desired.delete(name);
    }
    for(const [key,value] of desired)board!.setScore(key,value);
    board!.setScore('!ready',epoch);
    lastEpoch=epoch;lastOnline=world.getAllPlayers().map(p=>p.id).sort().join(',');
  }
  return {
    plots:readPlots,nativeOwner:account=>world.getDynamicProperty('bedrock_econ:account_binding:'+account) as string|undefined,
    assertChestClosed(account){
      const native=world.getDynamicProperty('bedrock_econ:account_binding:'+account);
      if(typeof native==='string' && scoreOf(world.scoreboard.getObjective('lc_open_base'),'p|'+native))throw Error('Close the open base container before changing its access. The roster is unchanged.');
    },
    invalidate,publish,
    start(){
      const refresh=()=>{
        try{
          const epoch=scoreOf(world.scoreboard?.getObjective(LAND),'!epoch');
          if(!epoch||!gateway.ready){if(lastEpoch)invalidate();return;}
          if(lastEpoch!==epoch||lastOnline!==world.getAllPlayers().map(p=>p.id).sort().join(','))publish();
        }catch{if(lastEpoch)invalidate();}
      };
      const timer=system.runInterval(refresh,10);
      return ()=>{system.clearRun(timer);if(board)invalidate();};
    }
  };
}
