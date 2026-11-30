import {PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ActionFormData,ModalFormData,MessageFormData} from '@minecraft/server-ui';
import type {Installed} from './financial_gameplay.js';
import type {TeamRecord} from '../core/teams.js';
import {competitionWeek,eveningWindow} from '../core/competitive_policy.js';
import {WeeklyHuntingCaches,type HuntingCacheRecord} from '../core/weekly_cache.js';
import {prepareNativeHuntingCache,observeNativeHuntingCache} from '../runtime/weekly_cache.js';
import {SessionManager} from './validation.js';
import {getVerifiedWealthRanking} from './verified_wealth_snapshot.js';
const clean=(value:string,max=32)=>{let text=value.replace(/§./g,'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);if(/[\uD800-\uDBFF]$/.test(text))text=text.slice(0,-1);return text||'Player';};
export function composeCompetitionIdentity(name:string,tag:string|undefined,title:string|undefined,status:readonly string[]):string {
  return [`${tag?`§7[${clean(tag,6)}] §r`:''}§f${clean(name)}`,...(title?[`§6${clean(title)}`]:[]),...(status.length?[status.join(' §7| §r')]:[])].join('\n');
}
/** Existing Minecraft forms, short pages, explicit destructive confirmations,
 * authenticated account/session checks after every asynchronous response. */
export async function openTeamsMenu(player:Player,state:Installed,valid:()=>boolean,start:'HOME'|'STANDINGS'|'CACHES'='HOME'):Promise<void>{
  if(!SessionManager.acquire(player,'teams')){player.sendMessage('§eClose your current menu, then open Teams again.');return;}
  const token=SessionManager.token(player),owner=state.platform.account(player),caches=new WeeklyHuntingCaches(state.gateway);
  const guard=()=>{if(!player.isValid||!SessionManager.isCurrent(player,token)||!valid()||state.platform.account(player)!==owner)throw Error('Your menu session changed. Reopen Teams.');};
  const name=(account:string)=>clean(state.platform.engine.getAccount(account)?.displayName??'Player');
  const seq=()=>state.gateway.nextSequence(`teams:${owner}`);
  const choose=async(title:string,body:string,labels:readonly string[]):Promise<number|undefined>=>{
    guard();const form=new ActionFormData().title(title).body(body);labels.forEach(label=>form.button(label));
    const reply=await form.show(player);guard();return !reply.canceled&&Number.isSafeInteger(reply.selection)&&reply.selection!>=0&&reply.selection!<labels.length?reply.selection:undefined;
  };
  const pick=async<T>(title:string,items:readonly T[],label:(item:T)=>string,body='Choose an entry.'):Promise<T|undefined>=>{
    let page=0;
    while(true){
      const shown=items.slice(page*6,page*6+6),labels=shown.map(label),previous=page>0?labels.push('Previous page')-1:-1,next=(page+1)*6<items.length?labels.push('Next page')-1:-1;
      labels.push('Back');const selected=await choose(title,items.length?`${body}\nPage ${page+1} of ${Math.ceil(items.length/6)}`:'Nothing here yet.',labels);
      if(selected===previous){page--;continue;}if(selected===next){page++;continue;}
      return selected!==undefined&&selected<shown.length?shown[selected]:undefined;
    }
  };
  const confirm=async(title:string,body:string,action:string):Promise<boolean>=>{
    guard();const answer=await new MessageFormData().title(title).body(body).button1('Cancel').button2(action).show(player);guard();return !answer.canceled&&answer.selection===1;
  };
  const text=async(title:string,label:string,placeholder:string,max:number):Promise<string|undefined>=>{
    guard();const answer=await new ModalFormData().title(title).textField(label,placeholder).show(player);guard();if(answer.canceled)return;
    const value=answer.formValues?.[0];if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[§\x00-\x1f\x7f]/.test(value))throw Error(`Enter1–${max} characters without formatting or line breaks.`);return value.trim();
  };
  const currentTeam=():TeamRecord|undefined=>{const id=state.teams.member(owner).teamId;return id?state.teams.team(id):undefined;};
  const landNote=(ids:number[])=>ids.length?`Your ${ids.length===1?'solo base will become team property':'personal claims will become team property'}. All current teammates can build and open chests. Leaving ends your access.`:'Current teammates can build and open chests at both team bases.';
  const create=async()=>{
    guard();const answer=await new ModalFormData().title('Create Team').textField('Team name · up to32 characters','Team name').textField('Tag · up to6 characters','Tag').show(player);guard();
    if(answer.canceled)return;const [name,tag]=answer.formValues??[];if(typeof name!=='string'||typeof tag!=='string')throw Error('Enter a team name and short tag.');
    const bases=state.teams.soloBaseIds(owner);
    if(await confirm('Create Team',`${clean(name)} [${clean(tag,6)}]\nUp to four members. ${landNote(bases)} Bank accounts stay personal.`,'Create team'))state.teams.create(owner,name,tag,seq(),Date.now(),bases);
  };
  const invitations=async()=>{
    const member=state.teams.member(owner),teams=member.invitations.map(id=>state.teams.team(id)).filter((t):t is TeamRecord=>!!t&&t.disbandedAt===undefined);
    const team=await pick('Team Invitations',teams,t=>`${clean(t.name)} [${clean(t.tag,6)}]\n${t.members.length}/4 members`);
    if(!team)return;
    const bases=state.teams.soloBaseIds(owner);
    if(await confirm('Join Team',`Join ${clean(team.name)}? ${landNote(bases)}`,'Join team'))state.teams.join(owner,team.id,seq(),Date.now(),bases);
  };
  const browse=async()=>{
    const team=await pick('Browse Teams',state.teams.list(),t=>`${clean(t.name)} [${clean(t.tag,6)}]\n${t.members.length}/4 members`);
    if(!team)return;const choice=await choose(clean(team.name),team.members.map(m=>`${name(m.accountId)} · ${m.role.toLowerCase()}`).join('\n'),['Apply to join','Back']);
    if(choice===0){const bases=state.teams.soloBaseIds(owner);if(!await confirm('Apply to Join',landNote(bases),'Send application'))return;state.teams.apply(owner,team.id,seq(),Date.now(),bases);player.sendMessage('§a[Teams] Application sent. A team officer can review it.');}
  };
  const invite=async()=>{
    const team=currentTeam();if(!team)return;
    const input=await text('Invite Player','Exact registered player name','Player name',64);if(!input)return;
    const matches=[...state.platform.engine.getLedger().accounts.values()].filter(a=>a.displayName.toLowerCase()===input.toLowerCase());
    if(matches.length!==1)throw Error('No unique registered player has that name. Ask them to visit a teller first.');
    if(await confirm('Invite Player',`Invite ${name(matches[0].accountId)} to ${clean(team.name)}?`,'Send invitation'))state.teams.invite(owner,matches[0].accountId,seq(),Date.now());
  };
  const applications=async()=>{
    const team=currentTeam();if(!team)return;
    const target=await pick('Team Applications',team.applications,id=>name(id));if(!target)return;
    const answer=await choose('Review Application',`${name(target)} wants to join ${clean(team.name)}.`,['Accept player','Decline application','Back']);
    if(answer===0||answer===1)state.teams.decideApplication(owner,target,answer===0,seq(),Date.now());
  };
  const manage=async()=>{
    const team=currentTeam();if(!team)return;
    const target=await pick('Team Members',team.members,m=>`${name(m.accountId)}\n${m.role.toLowerCase()}`);if(!target||target.accountId===owner)return;
    const role=team.members.find(m=>m.accountId===owner)?.role;
    if(role!=='OWNER'&&role!=='OFFICER'){await choose(name(target.accountId),`${target.role.toLowerCase()} · ${clean(team.name)}`,['Back']);return;}
    const actions=role==='OWNER'?['Make officer','Make member','Transfer leadership','Remove member','Back']:['Remove member','Back'];
    const selected=await choose(name(target.accountId),'Changes use this saved roster. If it changes, reopen the menu.',actions);if(selected===undefined||selected===actions.length-1)return;
    const kick=role!=='OWNER'||selected===3;
    const warning=kick?`Remove ${name(target.accountId)}? They and their former teammates cannot earn kill credit from each other for24hours. Their access to team bases ends immediately. Earned team points remain.`:
      selected===2?`Make ${name(target.accountId)} the team leader? You become an officer.`:`Change ${name(target.accountId)} to ${selected===0?'officer':'member'}?`;
    if(!await confirm(kick?'Remove Member':'Change Team Role',warning,kick?'Remove member':'Confirm role'))return;
    if(kick)state.teams.kick(owner,target.accountId,team.revision,seq(),Date.now());
    else state.teams.setRole(owner,target.accountId,selected===0?'OFFICER':selected===1?'MEMBER':'OWNER',team.revision,seq(),Date.now());
  };
  const chat=async()=>{
    const team=currentTeam();if(!team)return;const message=await text('Team Chat','Message · up to160 characters','Message',160);if(!message)return;
    const fresh=currentTeam();if(!fresh||fresh.id!==team.id)throw Error('Your team changed. Reopen Team Chat.');
    let delivered=0;
    for(const binding of state.online.values())if(binding.player.isValid&&fresh.members.some(m=>m.accountId===binding.account)){
      binding.player.sendMessage(`§b[${clean(fresh.tag,6)}] ${name(owner)}: §f${message}`);delivered++;
    }
    if(!delivered)throw Error('No current team members are online.');
  };
  const notices=async()=>{
    const shown=state.teams.member(owner).notices.slice(0,8);const answer=await choose('Team Notices',shown.length?shown.map(n=>n.message).join('\n\n'):'No unread notices.',shown.length?['Mark these read','Back']:['Back']);
    if(shown.length&&answer===0)state.teams.acknowledgeNotices(owner,shown.map(n=>n.id),seq(),Date.now());
  };
  const standings=async()=>{
    const result=state.weekly.latestResult(),launch=state.weekly.launch(),week=competitionWeek(Date.now());
    const body=!launch?'Weekly competition is awaiting operator activation.':!result?`First full week starts ${new Date(launch.firstWeekStartAt).toISOString().slice(0,10)} at00:00 Chicago.\nCurrent week: ${week.weekKey}. Standings freeze Saturday22:00 Chicago.`:
      result.status==='HELD'?'The last result is held for operator review. Historical standings were not replaced with current balances.':
      `Week ${result.weekKey}\nWealth: ${result.wealthWinners.length} winning team${result.wealthWinners.length===1?'':'s'}\nWilderness: ${result.wildernessWinners.length} winning team${result.wildernessWinners.length===1?'':'s'}\nAll ties are retained. Open frozen standings for every winner.\nCharters: ${result.charterStatus.toLowerCase()}`;
    const action=await choose('Weekly Standings',body,['Current team standings','Last frozen standings','Player standings','Back']);if(action!==0&&action!==1&&action!==2)return;
    if(action===1&&result?.status!=='FROZEN')throw Error('A verified frozen result is not available yet. Current balances cannot replace it.');
    let rows:string[];
    if(action===1&&result?.status==='FROZEN')rows=result.teamIds.map(id=>{const t=state.weekly.teamSnapshot(result.weekKey,id)!,crowns=[...(result.wealthWinners.includes(id)?['Wealth Champion']:[]),...(result.wildernessWinners.includes(id)?['Wilderness Champion']:[])];return `${clean(t.name)} · ${t.wealth} coins · ${t.kills} kills${crowns.length?'\n'+crowns.join(' · '):''}`;});
    else{
      const snapshot=getVerifiedWealthRanking(state.platform);if(snapshot.status!=='healthy')throw Error('Current verified wealth is unavailable. Try again after bank recovery.');
      const balances=new Map(snapshot.entries.map(entry=>[entry.accountId,entry.totalWealth]));
      const scores=state.weekly.killStandings(week.weekKey);
      const current=action===2?snapshot.entries.map(entry=>({name:clean(entry.displayName),wealth:entry.totalWealth,score:scores.players.get(entry.accountId)})):
        state.teams.list().map(team=>({name:clean(team.name),wealth:team.members.reduce((sum,member)=>sum+(balances.get(member.accountId)??0),0),score:scores.teams.get(team.id)}));
      rows=current.sort((a,b)=>b.wealth-a.wealth||(b.score?.weekly??0)-(a.score?.weekly??0)||a.name.localeCompare(b.name))
        .map(row=>`${row.name} · ${row.wealth} coins\nKills · ${row.score?.weekly??0} this week · ${row.score?.allTime??0} all time`);
    }
    await pick(action===2?'Player Standings':'Team Standings',rows,row=>row,'Eligible wilderness kills only. Weekly standings close Saturday at 22:00 Chicago time.');
  };
  const titles=async()=>{
    const earned=state.weekly.titles(owner,Date.now()),choice=await choose('Choose Earned Title',earned.length?'Show one earned title with your team tag. Titles last until the next weekly cutoff.':'No current weekly titles. Earn a crown or finish at the top of an individual standing.',[...earned,'Hide title','Back']);
    if(choice===undefined||choice>earned.length)return;
    state.weekly.chooseTitle(owner,choice===earned.length?'':earned[choice],state.gateway.nextSequence(`title_choice:${owner}`),Date.now());
  };
  const cacheDetail=async(record:HuntingCacheRecord)=>{
    const labels=record.recipient===owner?['Collect whole cache','Choose snapshot collector','Back']:['Choose snapshot collector','Back'];
    const choice=await choose('Team Hunting Cache',`${clean(record.teamName)} · week ${record.weekKey}\nCollector: ${name(record.recipient)}\n256 arrows,128 cooked beef,4 shields,4 SwiftnessI,4 Fire Resistance and16 cobwebs. Potions last3minutes.\nNeeds19 empty slots. Claims never expire.`,labels);
    if(choice===undefined||choice===labels.length-1)return;
    if(record.recipient===owner&&choice===0){
      if(!await confirm('Collect Hunting Cache','Collect the whole prize into your inventory? Keep19 slots empty until delivery finishes.','Collect cache'))return;
      const current=caches.record(record.id);if(current.revision!==record.revision)throw Error('The cache changed. Reopen its details.');
      if(['HELD','INTENT'].includes(current.status)){
        const observed=observeNativeHuntingCache(player,current,()=>{try{guard();return true;}catch{return false;}});
        if(!observed)throw Error('Delivery is held for review. Missing or moved items are not automatically replaced.');
        caches.acknowledgeObserved(owner,current.id,observed,Date.now());player.sendMessage('§a[Cache] Existing complete delivery verified.');return;
      }
      const qualified=state.platform.isNativeHuntingCacheQualified?.()===true;
      if(!qualified)throw Error('Hunting-cache delivery is awaiting native qualification. Your prize remains saved.');
      const plan=prepareNativeHuntingCache(player,current,()=>{try{guard();return caches.record(current.id).recipient===owner;}catch{return false;}},qualified);
      const status=caches.claim(owner,current.id,plan,Date.now());
      player.sendMessage(status==='DELIVERED'?'§a[Cache] Complete hunting cache collected.':status==='PENDING'?'§e[Cache] Keep19 inventory slots empty, then collect again.':'§e[Cache] Delivery is held for review. Do not attempt to replace missing items.');
    }else{
      if(record.leader!==owner)throw Error('Only the winning snapshot leader can change the collector. Ask an operator if that leader is unavailable.');
      const target=await pick('Choose Cache Collector',record.members,id=>name(id),'Only members of the winning snapshot can collect this prize.');
      if(target&&await confirm('Assign Collector',`Assign this cache to ${name(target)}?`,'Assign collector'))caches.assign(owner,record.id,target,record.revision,Date.now());
    }
  };
  const cacheMenu=async()=>{
    let page=0,section=0;while(true){
      const inbox=caches.page(owner,page),shown=inbox.records.slice(section*6,section*6+6),labels=shown.map(r=>`${clean(r.teamName)} · ${r.weekKey}\n${r.status==='PENDING'?'Ready to collect':'Delivery held'}`);
      const previous=page>0||section>0?labels.push('Previous page')-1:-1,next=(section+1)*6<inbox.records.length||page+1<inbox.pages?labels.push('Next page')-1:-1;labels.push('Back');
      const selection=await choose('Saved Hunting Caches',inbox.records.length?'Each winning team receives one complete cache.':'No uncollected caches on this page.',labels);
      if(selection===previous){if(section>0)section--;else{page--;section=Math.max(0,Math.ceil(caches.page(owner,page).records.length/6)-1);}continue;}
      if(selection===next){if((section+1)*6<inbox.records.length)section++;else{page++;section=0;}continue;}
      if(selection===undefined||selection>=shown.length)return;await cacheDetail(shown[selection]);
    }
  };
  const operatorCaches=async()=>{
    const authorize=()=>{guard();if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission is required to reassign a saved cache');};authorize();
    const input=await text('Cache Reassignment','Exact registered collector or snapshot leader name','Player name',64);authorize();if(!input)return;
    const accounts=[...state.platform.engine.getLedger().accounts.values()].filter(a=>a.displayName.toLowerCase()===input.toLowerCase());
    if(accounts.length!==1)throw Error('Use one unambiguous registered player name.');const account=accounts[0].accountId;let page=0,record:HuntingCacheRecord|undefined;
    while(!record){
      authorize();const inbox=caches.page(account,page),shown=await pick('Saved Player Caches',inbox.records,r=>`${clean(r.teamName)} · ${r.weekKey}\n${r.status.toLowerCase()}`,'Select a saved award to inspect.');
      authorize();if(shown){record=shown;break;}
      if(page+1>=inbox.pages)return;const next=await choose('Older Saved Awards','More saved inbox pages are available.',['Next saved page','Back']);if(next!==0)return;page++;
    }
    if(record.status!=='PENDING')throw Error('An attempted or delivered cache cannot be reassigned. Inspect its existing delivery receipts.');
    const target=await pick('Assign Snapshot Collector',record.members,id=>name(id),'Only a member of this winning snapshot may receive the cache.');authorize();if(!target)return;
    const reason=await text('Record Reassignment Reason','Short operator reason · saved with the award','Why the collector needs to change',200);authorize();if(!reason)return;
    if(!await confirm('Reassign Hunting Cache',`${clean(record.teamName)} · ${record.weekKey}\nCurrent: ${name(record.recipient)}\nNew: ${name(target)}\nReason: ${reason}`,'Reassign cache'))return;
    authorize();caches.assign(owner,record.id,target,record.revision,Date.now(),{reason,assertAuthorized:authorize});player.sendMessage('§a[Cache] Collector reassigned to the selected winning snapshot member. The reason is saved.');
  };
  try{
    guard();if(start==='CACHES')await cacheMenu();else if(start==='STANDINGS')await standings();
    while(true){
      guard();const team=currentTeam(),member=state.teams.member(owner),role=team?.members.find(m=>m.accountId===owner)?.role,actions:Array<{label:string;run:()=>Promise<void>}>=[];
      if(!team){actions.push({label:'Create a team',run:create},{label:`Invitations · ${member.invitations.length}`,run:invitations},{label:'Browse teams',run:browse});}
      else{
        const inherited=state.teams.soloBaseIds(owner);
        if(inherited.length)actions.push({label:'Share existing personal bases',run:async()=>{
          if(await confirm('Share protected land',landNote(inherited),'Transfer to team'))state.teams.shareExistingBases(owner,inherited,seq(),Date.now());
        }});
        actions.push({label:'Team members',run:manage},{label:'Team chat',run:chat});
        if(role==='OWNER'||role==='OFFICER')actions.push({label:'Invite player',run:invite},{label:`Applications · ${team.applications.length}`,run:applications});
        actions.push({label:'Leave team',run:async()=>{const preview=state.teams.departurePreview(owner);if(await confirm('Leave Team',preview.warning,'Leave team'))state.teams.leave(owner,preview.revision,true,seq(),Date.now());}});
      }
      actions.push({label:'Weekly standings',run:standings},{label:'Earned title',run:titles},{label:'Saved hunting caches',run:cacheMenu},{label:`Team notices · ${member.notices.length}`,run:notices});
      if(player.playerPermissionLevel===PlayerPermissionLevel.Operator)actions.push({label:'Operator: reassign saved cache',run:operatorCaches});
      const locked=eveningWindow(Date.now()).rosterLocked;
      const selected=await choose(team?`${clean(team.name)} [${clean(team.tag,6)}]`:'Teams',`${team?`${team.members.length}/4 members\n`:''}${locked?'Roster locked until00:00 Chicago.':'Up to four members. Changes may be unavailable during combat, arena participation or hunts.'}`,[...actions.map(a=>a.label),'Close']);
      if(selected===undefined||selected>=actions.length)return;
      try{await actions[selected].run();}catch(error){guard();player.sendMessage(`§e[Teams] ${clean(String(error instanceof Error?error.message:error),220)}`);}
    }
  }catch(error){if(player.isValid)player.sendMessage(`§e[Teams] ${clean(String(error instanceof Error?error.message:error),220)}`);}
  finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
}
