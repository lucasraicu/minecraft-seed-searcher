import {profileProgress,type AdvancementCount} from './profile_progress.js';
import type {Player} from '@minecraft/server';
import {competitionWeek} from '../core/competitive_policy.js';
import {CombatTrophies} from '../core/combat_trophies.js';
import {STREAK_TIER_RAMPAGE_MIN,STREAK_TIER_THUNDERCLAP_MIN,STREAK_TIER_WIND_TRAIL_MIN} from '../core/streak_powers.js';
import type {Installed} from './financial_gameplay.js';
import {getVerifiedWealthRanking} from './verified_wealth_snapshot.js';
import {paginate,plain,showMenu} from './ui/menu.js';

export type ProfileSubject={kind:'player'|'team';id:string};
interface ProfileView {name:string;lines:string[];teamId?:string;}
function crownHistory(state:Installed,subject:ProfileSubject):{wins:string[];peakClosingWealth?:number}{
 const wins:string[]=[];let peakClosingWealth:number|undefined;
 for(const key of state.platform.engine.getLedger().publicHolds.keys()){
  if(!key.startsWith('competition:result:'))continue;
  const result=state.weekly.result(key.slice('competition:result:'.length));
  if(result?.status!=='FROZEN')continue;
  const week=result.weekKey;
  if(subject.kind==='team'&&result.teamIds.includes(subject.id)){
    const snapshot=state.weekly.teamSnapshot(week,subject.id);
    if(snapshot)peakClosingWealth=Math.max(peakClosingWealth??0,snapshot.wealth);
  }
  if(subject.kind==='player'){
   if(result.topMerchants.includes(subject.id))wins.push(week+' · Top Merchant');
   if(result.topHunters.includes(subject.id))wins.push(week+' · Top Hunter');
  }
  for(const [title,ids] of [['Wealth Champion',result.wealthWinners],['Wilderness Champion',result.wildernessWinners]] as const){
   if(ids.some(id=>subject.kind==='team'?id===subject.id:state.weekly.teamSnapshot(week,id)?.members.some(m=>m.accountId===subject.id)))
    wins.push(week+' · '+title);
  }
 }
 return {wins:wins.sort().reverse(),peakClosingWealth};
}
/** Public fields are assembled explicitly. Private hunts require the authenticated viewer. */
export function readProfile(state:Installed,viewer:string,subject:ProfileSubject,now:number,progress=new Map<string,AdvancementCount>()):ProfileView{
 const week=competitionWeek(now).weekKey,scores=state.weekly.killStandings(week),snapshot=getVerifiedWealthRanking(state.platform);
 const wealth=snapshot.status==='healthy'?new Map(snapshot.entries.map(e=>[e.accountId,e.totalWealth])):undefined;
 const rankings=state.teams.list().map(team=>({id:team.id,wealth:team.members.reduce((sum,m)=>sum+(wealth?.get(m.accountId)??0),0)}));
 const name=(id:string)=>plain(state.platform.engine.getAccount(id)?.displayName??'Former player');
 const online=new Map([...state.online.values()].filter(binding=>binding.player.isValid).map(binding=>[binding.account,binding.player]));
 const teamStanding=(id:string)=>{const row=rankings.find(t=>t.id===id);return wealth&&row?'#'+(1+rankings.filter(t=>t.wealth>row.wealth).length):'Unavailable';};
 const {wins:crowns,peakClosingWealth}=crownHistory(state,subject);
 if(subject.kind==='team'){
  const team=state.teams.team(subject.id);if(!team)throw Error('This team is unavailable.');
  const score=scores.teams.get(team.id),baseCount=state.teams.baseCount(team.id);
  const counts=team.members.map(m=>{const player=online.get(m.accountId);return player?state.milestoneCount?.(player):undefined;});
  const lines=[`[${plain(team.tag)}] · ${team.disbandedAt?'Disbanded':'Team'}`,
   ...team.members.map(m=>`${name(m.accountId)} · ${m.role.toLowerCase()} · ${online.has(m.accountId)?'online':'offline'}`),
   'Current team wealth: '+(wealth?(rankings.find(t=>t.id===team.id)?.wealth??0)+' coins':'Unavailable'),
   'Highest weekly closing wealth: '+(peakClosingWealth===undefined?'No completed week':peakClosingWealth+' coins'),
   'Team wealth rank: '+teamStanding(team.id),`Kills: ${score?.weekly??0} this week · ${score?.allTime??0} all time`,
   'Team bases: '+(baseCount??'Unavailable'),
   'Combined server milestones: '+(counts.every(v=>v!==undefined)?counts.reduce<number>((sum,v)=>sum+(v??0),0):'Unavailable'),
   'Combined Advancements: '+(team.members.length&&team.members.every(m=>progress.has(m.accountId))?
    team.members.reduce((sum,m)=>sum+progress.get(m.accountId)!.done,0)+' of '+team.members.reduce((sum,m)=>sum+progress.get(m.accountId)!.total,0):'Unavailable'),...crowns];
  return {name:plain(team.name),lines};
 }
 const id=subject.id,account=state.platform.engine.getAccount(id);if(!account)throw Error('This player is unavailable.');
 const teamId=state.teams.member(id).teamId,team=teamId?state.teams.team(teamId):undefined;
 const profile=state.combat.profile(id),s=profile.streak,coins=wealth?.get(id),score=scores.players.get(id);
 const tier=s.currentStreak>=STREAK_TIER_THUNDERCLAP_MIN?'Thunderclap':s.currentStreak>=STREAK_TIER_RAMPAGE_MIN?'Rampage':s.currentStreak>=STREAK_TIER_WIND_TRAIL_MIN?'Wind Trail':'No active power';
 const player=online.get(id),milestones=player?state.milestoneCount?.(player):undefined;
 const bounty=state.combat.isWanted(id,now)?state.combat.bounties().find(b=>b.target===id):undefined;
 const wanted=bounty?(now<bounty.civicExpiry?bounty.civic:0)+bounty.contributions.filter(c=>now<c.expires).reduce((sum,c)=>sum+c.amount,0):0;
 const trophies=new CombatTrophies(state.gateway).records(id).filter(t=>t.status==='DELIVERED').length;
 const lines=['Title: '+(state.weekly.selectedTitle(id,now)||'None'),team?`[${plain(team.tag)}] ${plain(team.name)} · ${team.members.find(m=>m.accountId===id)?.role.toLowerCase()}`:'Independent player',
  'Current wealth: '+(coins!==undefined&&wealth?`${coins} coins · #${1+[...wealth.values()].filter(n=>n>coins).length}`:'Unavailable'),
  ...(team?['Team wealth rank: '+teamStanding(team.id)]:[]),
  `Wilderness kills: ${score?.weekly??0} this week · ${score?.allTime??0} all time`,
  `Slayer kills: ${s.slayerKillsTotal} · Best streak: ${s.killStreakBest}`,`Current streak: ${s.currentStreak} · ${tier}`,
  `Glory Elo: ${profile.elo} · ${profile.arenaWins} wins, ${profile.arenaLosses} losses, ${profile.arenaDraws} draws`,
  `Hall of Fame ascensions: ${s.totalAscensions}`,`Collected bounty trophies on record: ${trophies}`,
  wanted?`WANTED: ${wanted} coins`:'No active bounty',
  ...(viewer===id?['Your accepted hunts: '+(state.combat.acceptedHunts(id,now).map(h=>name(h.target)).join(', ')||'None')]:[]),
  'Server milestones: '+(milestones===undefined?'Unavailable':milestones+' of 16'),'Advancements: '+(progress.has(id)?progress.get(id)!.done+' of '+progress.get(id)!.total:'Unavailable'),...crowns];
 return {name:name(id),lines,teamId};
}
export async function showProfile(player:Player,state:Installed,subject:ProfileSubject,valid:()=>boolean):Promise<void>{
 const viewer=state.platform.account(player);let page=0;
 if(!valid())return;
 const members=subject.kind==='team'?state.teams.team(subject.id)?.members.map(m=>m.accountId)??[]:[subject.id];
 const progress=await profileProgress(members);
 for(let step=0;step<100&&valid()&&state.platform.account(player)===viewer;step++){
  const view=readProfile(state,viewer,subject,Date.now(),progress),list=paginate(view.lines,page,7);page=list.page;
  const result=await showMenu(player,{area:subject.kind==='player'?'Player profile':'Team profile',screen:view.name,
   body:[view.name,...list.items],pager:list,buttons:view.teamId?[{id:'team',label:'View team profile',icon:'textures/items/book_normal'}]:[]});
  if(!valid()||result.kind!=='selected'||result.id==='exit')return;
  if(result.id==='previous')page--;else if(result.id==='next')page++;
  else if(result.id==='team'&&view.teamId)await showProfile(player,state,{kind:'team',id:view.teamId},valid);
 }
}
