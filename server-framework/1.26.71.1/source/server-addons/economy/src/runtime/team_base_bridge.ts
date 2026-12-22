import {gameplayPlayers} from './map_surveyor_identity.js';
import {showScreenNotice} from './hud_notice.js';
import {system,world,type ScoreboardObjective} from '@minecraft/server';
import type {TeamBasePort,BasePlot,BaseGrace} from '../core/team_bases.js';
import {teamNumber} from '../core/team_bases.js';
import {TeamService} from '../core/teams.js';
import type {FinancialGateway} from '../core/financial_gateway.js';
import type {EconomyPlatform} from './platform.js';

const LAND='lc_base_plots', ACCESS='ec_base_access';
/** Scoreboard objectives are shared by packs. Each pack rebuilds its own
 * read-only projection from durable records. A new land-pack boot issues a
 * challenge so a previous process's cached permissions cannot be reused. */
export function teamBaseBridge(platform:EconomyPlatform,gateway:FinancialGateway):TeamBasePort & {start():()=>void} {
  let lastOnline='', lastEpoch=0, nextDeadline=Infinity, board:ScoreboardObjective|undefined;
  const notified=new Set<string>();
  let activeGrace:BaseGrace[]=[];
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
    const rows:BasePlot[]=[],details=new Map<number,{name:string;published:boolean}>();
    for(const entry of directory().getScores()){
      const key=entry.participant.displayName;
      if(key==='!epoch')continue;
      if(key.startsWith('meta|')){
        const match=/^meta\|(\d+)\|([\s\S]*)$/.exec(key);
        if(!match)throw Error('Invalid base description');
        details.set(Number(match[1]),{name:match[2],published:entry.score===1});continue;
      }
      const match=/^(\d+)\|(.*)$/.exec(key);
      if(!match||!Number.isSafeInteger(Number(match[1]))||entry.score<0)throw Error('Invalid land ownership directory');
      rows.push({serial:Number(match[1]),owner:match[2],team:entry.score});
    }
    return rows.map(plot=>({...plot,...details.get(plot.serial)})).sort((a,b)=>a.serial-b.serial);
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
    const names=new Map<string,number>();
    for(const account of platform.engine.getLedger().accounts.values()){
      const name=account.displayName?.toLowerCase();
      if(name)names.set(name,(names.get(name)??0)+1);
    }
    for(const player of gameplayPlayers()){
      const account=world.getDynamicProperty('bedrock_econ:player_binding:'+player.id);
      const reverse=typeof account==='string'&&world.getDynamicProperty('bedrock_econ:account_binding:'+account);
      desired.set('p|'+player.id,reverse===player.id?desired.get('a|'+account)??0:0);
      if(typeof account==='string'&&reverse===player.id&&platform.engine.getAccount(account)?.displayName===player.name&&names.get(player.name.toLowerCase())===1)
        desired.set('legacy|'+player.name+'|'+player.id,1);
    }
    const now=Date.now(),graces:BaseGrace[]=[];nextDeadline=Infinity;
    for(const key of gateway.engine.getLedger().publicHolds.keys()){
      if(key.startsWith('base:grace:')){
        const grace=gateway.read<BaseGrace>(key);
        if(!grace||!Number.isSafeInteger(grace.until)||grace.until<0||key!=='base:grace:'+grace.serial)throw Error('Invalid saved base grace');
        if(now>=grace.until)desired.set('expire|'+grace.serial+'|'+grace.owner,1);
        else {
          graces.push(grace);nextDeadline=Math.min(nextDeadline,grace.until);
          desired.set('grace|'+grace.serial,1);
        }
        continue;
      }
      if(!key.startsWith('base:title:'))continue;
      const title=gateway.read<{team:number;privateOnReclaim?:boolean}>(key);
      if(!title||!Number.isSafeInteger(title.team)||title.team<1)throw Error('Invalid saved base title');
      if(title.privateOnReclaim)desired.set('reclaim|'+key.slice('base:title:'.length),title.team);
      desired.set('b|'+key.slice('base:title:'.length),title.team);
    }
    for(const row of board!.getScores()){
      const name=row.participant.displayName;
      if(name==='!ready')continue;
      if(!desired.has(name))board!.removeParticipant(row.participant);
      else if(desired.get(name)===row.score)desired.delete(name);
    }
    for(const [key,value] of desired)board!.setScore(key,value);
    board!.setScore('!ready',epoch);activeGrace=graces;
    lastEpoch=epoch;lastOnline=gameplayPlayers().map(p=>p.id).sort().join(',');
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
          const online=gameplayPlayers();
          if(Date.now()>=nextDeadline||lastEpoch!==epoch||lastOnline!==online.map(p=>p.id).sort().join(','))publish();
          if(activeGrace.length||notified.size){
            const active=new Set<string>(),now=Date.now();
            for(const grace of activeGrace){
              const native=world.getDynamicProperty('bedrock_econ:account_binding:'+grace.account),player=online.find(p=>p.id===native);
              if(!player||!player.isValid||now>=grace.until)continue;
              const minutes=Math.ceil((grace.until-now)/60000),key=grace.serial+'|'+player.id+'|'+grace.until+'|'+(minutes<=60?'hour':'day');
              active.add(key);
              if(!notified.has(key)){
                const message=`Your solo base will be unclaimed in ${minutes>60?Math.ceil(minutes/60)+' hours':minutes+' minutes'}. Move your valuables or reclaim it in Teams.`;
                player.sendMessage(message);showScreenNotice(player,message);notified.add(key);
              }
            }
            for(const key of notified)if(!active.has(key))notified.delete(key);
          }
        }catch{if(lastEpoch)invalidate();}
      };
      const timer=system.runInterval(refresh,10);
      return ()=>{system.clearRun(timer);if(board)invalidate();};
    }
  };
}
