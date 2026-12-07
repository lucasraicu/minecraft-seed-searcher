import {CURRENT_MILESTONE_IDS} from './advancements.js';
import {profileProgress,type AdvancementCount} from './profile_progress.js';
import type {Player} from '@minecraft/server';
import {competitionWeek} from '../core/competitive_policy.js';
import {CombatTrophies} from '../core/combat_trophies.js';
import {STREAK_TIER_RAMPAGE_MIN,STREAK_TIER_THUNDERCLAP_MIN,STREAK_TIER_WIND_TRAIL_MIN} from '../core/streak_powers.js';
import type {TeamMember,TeamRole} from '../core/teams.js';
import type {Installed} from './financial_gameplay.js';
import {TEAM_RULES} from './teams_screens.js';
import {getVerifiedWealthRanking} from './verified_wealth_snapshot.js';
import {PAGE_SIZE,barStep,paginate,plain,showMenu,tone} from './ui/menu.js';

export type ProfileSubject={kind:'player'|'team';id:string};
interface ProfileView {name:string;lines:string[];teamId?:string;}
const ROLE_ORDER:Readonly<Record<TeamRole,number>>={OWNER:0,OFFICER:1,MEMBER:2};
const CURRENT_MILESTONE_COUNT = CURRENT_MILESTONE_IDS.length;
function validMilestoneCount(value:unknown):number|undefined{
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=CURRENT_MILESTONE_COUNT?value:undefined;
}
function validAdvancementCount(entry:AdvancementCount|undefined):entry is AdvancementCount{
 return entry!==undefined&&Number.isSafeInteger(entry.done)&&Number.isSafeInteger(entry.total)&&entry.total>=1&&entry.done>=0&&entry.done<=entry.total;
}
/** Clamped 10-cell stock progress bar with percentage, or Unavailable when incomplete. */
export function formatProgressBar(done:number|undefined,total:number|undefined):string{
 if(done===undefined||total===undefined||!Number.isFinite(done)||!Number.isFinite(total)||total<=0||done<0){
  return `[${tone('muted','░'.repeat(10))}] Unavailable`;
 }
 const clampedDone=Math.min(done,total);
 const filled=barStep(clampedDone,total);
 const pct=Math.min(100,Math.max(0,Math.floor(100*clampedDone/total)));
 const bar=(filled>0?tone('success','█'.repeat(filled)):'')+(filled<10?tone('muted','░'.repeat(10-filled)):'');
 return `[${bar}] ${pct}%`;
}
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
  const orderedMembers=[...team.members].sort((a,b)=>ROLE_ORDER[a.role]-ROLE_ORDER[b.role]);
  const owner=orderedMembers.find(m=>m.role==='OWNER');
  const teamRow=rankings.find(t=>t.id===team.id);
  const milestoneCounts=orderedMembers.map(m=>{const player=online.get(m.accountId);return player?validMilestoneCount(state.milestoneCount?.(player)):undefined;});
  const milestonesKnown=orderedMembers.length>0&&milestoneCounts.every((v):v is number=>v!==undefined);
  const milestonesDone=milestonesKnown?milestoneCounts.reduce((sum,v)=>sum+v,0):undefined;
  const milestonesMax=milestonesKnown?CURRENT_MILESTONE_COUNT*orderedMembers.length:undefined;
  const advCounts=orderedMembers.map(m=>progress.get(m.accountId));
  const advKnown=orderedMembers.length>0&&advCounts.every(validAdvancementCount);
  const advDone=advKnown?advCounts.reduce((sum,v)=>sum+v!.done,0):undefined;
  const advTotal=advKnown?advCounts.reduce((sum,v)=>sum+v!.total,0):undefined;
  const teamTag=plain(team.tag);
  const lines=[
   `${teamTag?`[${teamTag}] · `:''}${team.disbandedAt?'Disbanded':`Team (${orderedMembers.length} of ${TEAM_RULES.maxMembers})`}`,
   tone('value','Roster & bases'),
   'Leader: '+(owner?name(owner.accountId):'None'),
   ...(orderedMembers.length
    ?orderedMembers.map((m:TeamMember)=>`${name(m.accountId)} · ${m.role.toLowerCase()} · ${online.has(m.accountId)?'online':'offline'}`)
    :['No active members']),
   'Team bases: '+(baseCount===undefined?'Unavailable':`${baseCount} of ${TEAM_RULES.baseSlots}`),
   tone('value','Wealth & kills'),
   'Current team wealth: '+(wealth&&teamRow?`${teamRow.wealth} coins`:'Unavailable'),
   'Highest weekly closing wealth: '+(peakClosingWealth===undefined?'No completed week':`${peakClosingWealth} coins`),
   'Team wealth rank: '+teamStanding(team.id),
   `Kills: ${score?.weekly??0} this week · ${score?.allTime??0} all time`,
   tone('value','Team progress'),
   'Combined server milestones: '+(milestonesDone!==undefined&&milestonesMax!==undefined?`${milestonesDone} of ${milestonesMax}`:'Unavailable'),
   formatProgressBar(milestonesDone,milestonesMax),
   'Combined Advancements: '+(advDone!==undefined&&advTotal!==undefined?`${advDone} of ${advTotal}`:'Unavailable'),
   formatProgressBar(advDone,advTotal),
   tone('value','Trophies & championships'),
   ...(crowns.length?crowns:['No championships won yet']),
  ];
  return {name:plain(team.name),lines};
 }
 const id=subject.id,account=state.platform.engine.getAccount(id);if(!account)throw Error('This player is unavailable.');
 const teamId=state.teams.member(id).teamId,team=teamId?state.teams.team(teamId):undefined;
 const profile=state.combat.profile(id),s=profile.streak,coins=wealth?.get(id),score=scores.players.get(id);
 const tier=s.currentStreak>=STREAK_TIER_THUNDERCLAP_MIN?'Thunderclap':s.currentStreak>=STREAK_TIER_RAMPAGE_MIN?'Rampage':s.currentStreak>=STREAK_TIER_WIND_TRAIL_MIN?'Wind Trail':'No active power';
 const player=online.get(id),milestones=player?validMilestoneCount(state.milestoneCount?.(player)):undefined;
 const bounty=state.combat.isWanted(id,now)?state.combat.bounties().find(b=>b.target===id):undefined;
 const wanted=bounty?(now<bounty.civicExpiry?bounty.civic:0)+bounty.contributions.filter(c=>now<c.expires).reduce((sum,c)=>sum+c.amount,0):0;
 const trophies=new CombatTrophies(state.gateway).records(id).filter(t=>t.status==='DELIVERED').length;
 const playerAdv=progress.get(id);
 const teamTag=team?plain(team.tag):'';
 const lines=['Title: '+(state.weekly.selectedTitle(id,now)||'None'),team?`${teamTag?`[${teamTag}] `:''}${plain(team.name)} · ${team.members.find(m=>m.accountId===id)?.role.toLowerCase()}`:'Independent player',
  'Current wealth: '+(coins!==undefined&&wealth?`${coins} coins · #${1+[...wealth.values()].filter(n=>n>coins).length}`:'Unavailable'),
  ...(team?['Team wealth rank: '+teamStanding(team.id)]:[]),
  `Wilderness kills: ${score?.weekly??0} this week · ${score?.allTime??0} all time`,
  `Slayer kills: ${s.slayerKillsTotal} · Best streak: ${s.killStreakBest}`,`Current streak: ${s.currentStreak} · ${tier}`,
  "The same opponent counts once every 30 minutes.",
  `Glory Elo: ${profile.elo} · ${profile.arenaWins} wins, ${profile.arenaLosses} losses, ${profile.arenaDraws} draws`,
  `Hall of Fame ascensions: ${s.totalAscensions}`,`Collected bounty trophies on record: ${trophies}`,
  wanted?`WANTED: ${wanted} coins`:'No active bounty',
  ...(viewer===id?['Your accepted hunts: '+(state.combat.acceptedHunts(id,now).map(h=>name(h.target)).join(', ')||'None')]:[]),
  'Server milestones: '+(milestones===undefined?'Unavailable':`${milestones} of ${CURRENT_MILESTONE_COUNT}`),
  'Advancements: '+(validAdvancementCount(playerAdv)?`${playerAdv.done} of ${playerAdv.total}`:'Unavailable'),...crowns];
 return {name:name(id),lines,teamId};
}
function playerProfileDisplayLine(line:string):string{
 if(line.startsWith('WANTED:'))return tone('warning',line);
 const split=line.indexOf(': ');
 if(split<0)return line;
 const label=line.slice(0,split+2),value=line.slice(split+2);
 return label+tone(value==='Unavailable'||value==='None'?'muted':'value',value);
}

export async function showProfile(player:Player,state:Installed,subject:ProfileSubject,valid:()=>boolean):Promise<'back'|'closed'>{
 const viewer=state.platform.account(player);let page=0;
 if(!valid())return 'closed';
 const currentMembers=()=>subject.kind==='team'?state.teams.team(subject.id)?.members.map(m=>m.accountId)??[]:[subject.id];
 let queriedMembers=currentMembers();
 let progress=await profileProgress(queriedMembers);
 const pageSize=subject.kind==='team'?PAGE_SIZE:7;
 for(let step=0;step<100&&valid()&&state.platform.account(player)===viewer;step++){
  const latestMembers=currentMembers();
  if(subject.kind==='team'&&latestMembers.join('\0')!==queriedMembers.join('\0')){
   queriedMembers=latestMembers;
   progress=await profileProgress(queriedMembers);
   if(!valid()||state.platform.account(player)!==viewer)return 'closed';
  }
  const view=readProfile(state,viewer,subject,Date.now(),progress);
  const list=paginate(view.lines,page,pageSize);page=list.page;
  const result=await showMenu(player,{area:subject.kind==='player'?'Player profile':'Team profile',screen:view.name,
   body:[tone('value',plain(view.name)),...(subject.kind==='player'?list.items.map(playerProfileDisplayLine):list.items)],
   pager:list,buttons:view.teamId?[{id:'team',label:'View team profile',icon:'textures/items/book_normal'}]:[]});
  if(!valid()||state.platform.account(player)!==viewer||result.kind!=='selected')return 'closed';
  if(result.id==='exit')return 'back';
  if(result.id==='previous')page--;else if(result.id==='next')page++;
  else if(result.id==='team'&&view.teamId){
   const nested=await showProfile(player,state,{kind:'team',id:view.teamId},valid);
   if(nested==='closed')return 'closed';
  }
 }
 return 'closed';
}
