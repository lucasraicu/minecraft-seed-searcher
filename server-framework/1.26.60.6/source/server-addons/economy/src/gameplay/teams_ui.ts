import {showMenu,showConfirm,type MenuButton} from './ui/menu.js';
import {showScreenNotice} from '../runtime/hud_notice.js';
import {showProfile,type ProfileSubject} from './profiles_ui.js';
import {system,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {ModalFormData} from '@minecraft/server-ui';
import type {Installed} from './financial_gameplay.js';
import type {TeamRecord} from '../core/teams.js';
import {competitionWeek,eveningWindow} from '../core/competitive_policy.js';
import {WeeklyHuntingCaches,type HuntingCacheRecord} from '../core/weekly_cache.js';
import {prepareNativeHuntingCache,observeNativeHuntingCache} from '../runtime/weekly_cache.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {SessionManager} from './validation.js';
import {getVerifiedWealthRanking} from './verified_wealth_snapshot.js';
const clean=(value:string,max=32)=>{let text=value.replace(/§./g,'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);if(/[\uD800-\uDBFF]$/.test(text))text=text.slice(0,-1);return text||'Player';};
export function composeCompetitionIdentity(name:string,tag:string|undefined,title:string|undefined,status:readonly string[]):string {
  return [`${tag?`§7[${clean(tag,6)}] §r`:''}§f${clean(name)}`,...(title?[`§6${clean(title)}`]:[]),...(status.length?[status.join(' §7| §r')]:[])].join('\n');
}
export function showTeamInbox(player:Player,state:Installed,account:string):void{
  const now=Date.now(),membership=state.teams.member(account);
  const team=membership.teamId?state.teams.team(membership.teamId):undefined;
  const manager=team?.members.some(member=>member.accountId===account&&member.role!=='MEMBER');
  const count=team&&manager?state.teams.applicants(team,now).length:state.teams.invitations(account,now).length;
  if(membership.notices.length){
    const message=`You have ${membership.notices.length} unread team notice${membership.notices.length===1?'':'s'} · !teams`;
    player.sendMessage(message);showScreenNotice(player,message);
  }
  if(!count)return;
  const message=`You have ${count} team ${manager?'application':'invitation'}${count===1?'':'s'} · !teams`;
  player.sendMessage(message);showScreenNotice(player,message);
}
/** Existing Minecraft forms, short pages, explicit destructive confirmations,
 * authenticated account/session checks after every asynchronous response. */
export async function openTeamsMenu(player:Player,state:Installed,valid:()=>boolean,start:'HOME'|'STANDINGS'|'CACHES'='HOME'):Promise<void>{
  if(!SessionManager.acquire(player,'teams')){player.sendMessage('§eClose your current menu, then open Teams again.');return;}
  const token=SessionManager.token(player),owner=state.platform.account(player),caches=new WeeklyHuntingCaches(state.gateway);
  const guard=()=>{if(!player.isValid||!SessionManager.isCurrent(player,token)||!valid()||state.platform.account(player)!==owner)throw Error('Your menu session changed. Reopen Teams.');};
  const name=(account:string)=>clean(state.platform.engine.getAccount(account)?.displayName??'Player');
  const seq=()=>state.gateway.nextSequence(`teams:${owner}`);
  const choose=async(title:string,body:string,buttons:readonly MenuButton[],exit:'back'|'close'='back'):Promise<string|undefined>=>{
    for(let attempt=1;attempt<=10;attempt++){
      guard();const reply=await showMenu(player,{area:title,body:[body],buttons,exit});guard();
      if(reply.kind!=='busy')return reply.kind==='selected'&&reply.id!=='exit'?reply.id:undefined;
      if(attempt<10)await new Promise<void>(resolve=>system.runTimeout(resolve,10));
    }
    player.sendMessage('Close chat or your other menu, then reopen Teams.');
  };
  const pick=async<T>(title:string,items:readonly T[],key:(item:T)=>string,label:(item:T)=>string,body='Choose an entry.'):Promise<T|undefined>=>{
    let page=0;
    while(true){
      const shown=items.slice(page*6,page*6+6);
      const buttons=shown.map(item=>{
        const [first,...rest]=label(item).split('\n');
        return {id:'entry:'+key(item),label:first,detail:rest.join(' · ')};
      });
      const navigation:MenuButton[]=[];
      if(page>0)navigation.push({id:'previous',label:'Previous page'});
      if((page+1)*6<items.length)navigation.push({id:'next',label:'Next page'});
      const selected=await choose(title,items.length?body+'\nPage '+(page+1)+' of '+Math.ceil(items.length/6):'Nothing here yet.',[...buttons,...navigation]);
      if(selected==='previous'){page--;continue;}if(selected==='next'){page++;continue;}
      return shown.find(item=>'entry:'+key(item)===selected);
    }
  };
  const confirm=async(title:string,body:string,action:string):Promise<boolean>=>{
    guard();const answer=await showConfirm(player,{area:title,screen:'',lines:[body],confirmLabel:action});guard();return answer==='confirmed';
  };
  const text=async(title:string,label:string,placeholder:string,max:number):Promise<string|undefined>=>{
    guard();const answer=await new ModalFormData().title(title).textField(label,placeholder).show(player);guard();if(answer.canceled)return;
    const value=answer.formValues?.[0];if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[§\x00-\x1f\x7f]/.test(value))throw Error(`Enter 1–${max} characters without formatting or line breaks.`);return value.trim();
  };
  const currentTeam=():TeamRecord|undefined=>{const id=state.teams.member(owner).teamId;return id?state.teams.team(id):undefined;};
  const landNote=(ids:number[],teamId?:string)=>{
    const details=state.teams.baseDetails(ids);
    if(!details.length)return 'You have no solo house to unclaim. Team bases are shared with teammates.';
    const houses=details.map(plot=>`${clean(plot.name??('Base '+plot.serial))} (${plot.published?'published':'private'})`).join(', ');
    return `Your base ${houses} will be unclaimed in 24 hours. Move your valuables or reclaim it for the team. After that anyone may build here and open its chests.`+
      (teamId&&state.teams.baseCount(teamId)===2?' Both team base slots are occupied; free one before you can reclaim.':'');
  };
  const create=async()=>{
    guard();const answer=await new ModalFormData().title('Create Team').textField('Team name · up to 32 characters','Team name').textField('Tag · up to 6 characters','Tag').show(player);guard();
    if(answer.canceled)return;const [name,tag]=answer.formValues??[];if(typeof name!=='string'||typeof tag!=='string')throw Error('Enter a team name and short tag.');
    const bases=state.teams.soloBaseIds(owner);
    if(await confirm('Create Team',`${clean(name)} [${clean(tag,6)}]\nUp to four members. ${landNote(bases)} Bank accounts stay personal.`,'Create team'))state.teams.create(owner,name,tag,seq(),Date.now(),bases);
  };
  const invitations=async()=>{
    const teams=state.teams.invitations(owner,Date.now()).map(id=>state.teams.team(id)).filter((t):t is TeamRecord=>!!t&&t.disbandedAt===undefined);
    const team=await pick('Team Invitations',teams,t=>t.id,t=>`${clean(t.name)} [${clean(t.tag,6)}]\n${t.members.length}/4 members`);
    if(!team)return;
    const expiry=state.teams.member(owner).invitationExpiry?.[team.id];
    if(!expiry)return;
    const response=await choose('Team invitation',clean(team.name)+' · '+team.members.length+'/4 members',[
      {id:'join',label:'Review joining'},{id:'decline',label:'Decline invitation'}]);
    if(response==='decline'){
      state.teams.declineInvitation(owner,team.id,expiry,seq(),Date.now());player.sendMessage('Team invitation declined.');return;
    }
    if(response!=='join')return;
    const bases=state.teams.soloBaseIds(owner);
    if(await confirm('Join Team',`Join ${clean(team.name)}? ${landNote(bases,team.id)}`,'Join team'))state.teams.join(owner,team.id,seq(),Date.now(),bases);
  };
  const browse=async()=>{
    const team=await pick('Browse Teams',state.teams.list(),t=>t.id,t=>`${clean(t.name)} [${clean(t.tag,6)}]\n${t.members.length}/4 members`);
    if(!team)return;const choice=await choose(clean(team.name),team.members.map(m=>`${name(m.accountId)} · ${m.role.toLowerCase()}`).join('\n')+`\n${4-team.members.length} open slots. Staying solo keeps your own base and bank account.`,team.members.length<4?[{id:'apply',label:'Apply to join'}]:[]);
    if(choice==='apply'){const bases=state.teams.soloBaseIds(owner);if(!await confirm('Apply to Join',landNote(bases,team.id),'Send application'))return;state.teams.apply(owner,team.id,seq(),Date.now(),bases);notify(team.members.filter(m=>m.role!=='MEMBER').map(m=>m.accountId));player.sendMessage('§a[Teams] Application sent. A team officer can review it.');}
  };
  const notify=(accounts:string[])=>{
    for(const {player:recipient,account} of state.online.values())if(recipient.isValid&&accounts.includes(account))showTeamInbox(recipient,state,account);
  };
  const withdraw=async()=>{
    const pending=state.teams.list().filter(team=>state.teams.applicants(team,Date.now()).includes(owner));
    const team=await pick('My applications',pending,team=>team.id,team=>clean(team.name));
    if(team&&await confirm('Withdraw application',`Withdraw your application to ${clean(team.name)}?`,'Withdraw application'))
      state.teams.withdrawApplication(owner,team.id,seq(),Date.now());
  };
  const invite=async()=>{
    const team=currentTeam();if(!team)return;
    const eligible=[...state.platform.engine.getLedger().accounts.values()]
      .filter(account=>account.accountId!==owner&&!state.teams.member(account.accountId).teamId)
      .sort((a,b)=>Number(isOnline(b.accountId))-Number(isOnline(a.accountId))||a.displayName.localeCompare(b.displayName)||a.accountId.localeCompare(b.accountId));
    const target=await pick('Invite Player',eligible,a=>a.accountId,a=>clean(a.displayName)+'\n'+(isOnline(a.accountId)?'Online':'Offline'),'Choose a registered player. Invitations last seven days.');
    if(target&&await confirm('Invite Player',`Invite ${name(target.accountId)} to ${clean(team.name)}?`,'Send invitation')){
      state.teams.invite(owner,target.accountId,seq(),Date.now());notify([target.accountId]);
    }
  };
  const applications=async()=>{
    const team=currentTeam();if(!team)return;
    const target=await pick('Team Applications',state.teams.applicants(team,Date.now()),id=>id,id=>name(id));if(!target)return;
    const answer=await choose('Review Application',`${name(target)} wants to join ${clean(team.name)}.`,[{id:'accept',label:'Accept player'},{id:'decline',label:'Decline application',role:'destructive'}]);
    if(answer==='accept'||answer==='decline'){
      const result=state.teams.decideApplication(owner,target,answer==='accept',seq(),Date.now());
      if(result.needsConsent){player.sendMessage('Their land changed. They received a fresh invitation to review.');notify([target]);}
    }
  };
  const manage=async()=>{
    const team=currentTeam();if(!team)return;
    const target=await pick('Team Members',team.members,m=>m.accountId,m=>`${name(m.accountId)}\n${m.role.toLowerCase()} · ${isOnline(m.accountId)?'Online':'Offline'}`);if(!target||target.accountId===owner)return;
    const role=team.members.find(m=>m.accountId===owner)?.role;
    if(role!=='OWNER'&&role!=='OFFICER'){await choose(name(target.accountId),`${target.role.toLowerCase()} · ${clean(team.name)}`,[]);return;}
    const actions=[...(role==='OWNER'?[{id:'officer',label:'Make officer'},{id:'member',label:'Make member'},{id:'transfer',label:'Transfer leadership'}]:[]),{id:'remove',label:'Remove member',role:'destructive' as const}];
    const selected=await choose(name(target.accountId),'Changes use this saved roster. If it changes, reopen the menu.',actions);if(!selected)return;
    const kick=selected==='remove';
    const warning=kick?`Remove ${name(target.accountId)}? They and their former teammates cannot earn kill credit from each other for 24 hours. Their access to team bases ends immediately. Earned team points remain.`:
      selected==='transfer'?`Make ${name(target.accountId)} the team leader? You become an officer.`:`Change ${name(target.accountId)} to ${selected==='officer'?'officer':'member'}?`;
    if(!await confirm(kick?'Remove Member':'Change Team Role',warning,kick?'Remove member':'Confirm role'))return;
    if(kick)state.teams.kick(owner,target.accountId,team.revision,seq(),Date.now());
    else state.teams.setRole(owner,target.accountId,selected==='officer'?'OFFICER':selected==='member'?'MEMBER':'OWNER',team.revision,seq(),Date.now());
  };
  const isOnline=(id:string)=>[...state.online.values()].some(b=>b.account===id&&b.player.isValid);
  const changeLeader=async(team:TeamRecord,target:string,operator=false)=>{
    const prior=team.members.find(m=>m.role==='OWNER')!;
    const authorize=()=>{guard();if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission required');};
    if(operator)authorize();
    if(!await confirm('Transfer team ownership',`Make ${name(target)} the owner of ${clean(team.name)}? ${name(prior.accountId)} will become an officer. All members will receive a notice.`,'Transfer ownership'))return;
    state.teams.transferLeadership(owner,team.id,target,team.revision,seq(),Date.now(),{ownerOnline:isOnline,...(operator?{authorizeOperator:authorize}:{})});
    for(const b of state.online.values())if(b.player.isValid&&team.members.some(m=>m.accountId===b.account))showTeamInbox(b.player,state,b.account);
  };
  const operatorTransfer=async()=>{
    const team=await pick('Transfer team ownership',state.teams.list().filter(t=>t.members.length>1),t=>t.id,t=>clean(t.name));
    if(!team)return;
    const target=await pick('New team owner',team.members.filter(m=>m.role!=='OWNER'),m=>m.accountId,m=>name(m.accountId));
    if(target)await changeLeader(team,target.accountId,true);
  };
  const chat=async()=>{
    const team=currentTeam();if(!team)return;const message=await text('Team Chat','Message · up to 160 characters','Message',160);if(!message)return;
    const fresh=currentTeam();if(!fresh||fresh.id!==team.id)throw Error('Your team changed. Reopen Team Chat.');
    let delivered=0;
    for(const binding of state.online.values())if(binding.player.isValid&&fresh.members.some(m=>m.accountId===binding.account)){
      binding.player.sendMessage(`§b[${clean(fresh.tag,6)}] ${name(owner)}: §f${message}`);delivered++;
    }
    if(!delivered)throw Error('No current team members are online.');
  };
  const notices=async()=>{
    const shown=state.teams.member(owner).notices.slice(0,8);const answer=await choose('Team Notices',shown.length?shown.map(n=>n.message).join('\n\n'):'No unread notices.',shown.length?[{id:'ack',label:'Mark these read'}]:[]);
    if(shown.length&&answer==='ack')state.teams.acknowledgeNotices(owner,shown.map(n=>n.id),seq(),Date.now());
  };
  const standings=async()=>{
    const result=state.weekly.latestResult(),launch=state.weekly.launch(),week=competitionWeek(Date.now());
    const body=!launch?'Weekly competition is awaiting operator activation.':!result?`First full week starts ${new Date(launch.firstWeekStartAt).toISOString().slice(0,10)} at 00:00 Chicago.\nCurrent week: ${week.weekKey}. Standings freeze Saturday 22:00 Chicago.`:
      result.status==='HELD'?'The last result is held for operator review. Historical standings were not replaced with current balances.':
      `Week ${result.weekKey}\nWealth: ${result.wealthWinners.length} winning team${result.wealthWinners.length===1?'':'s'}\nWilderness: ${result.wildernessWinners.length} winning team${result.wildernessWinners.length===1?'':'s'}\nAll ties are retained. Open frozen standings for every winner.\n${result.wealthReward?`Wealth prize: ${result.wealthReward.paid} coins shared · ${result.wealthReward.shortfall} shortfall. Winning members pay no market tax until the next cutoff.`:'Charters: '+result.charterStatus.toLowerCase()}`;
    const action=await choose('Weekly Standings',body,[{id:'teams',label:'Current team standings'},{id:'frozen',label:'Last frozen standings'},{id:'players',label:'Player standings'}]);if(!action)return;
    if(action==='frozen'&&result?.status!=='FROZEN')throw Error('A verified frozen result is not available yet. Current balances cannot replace it.');
    let rows:Array<{subject:ProfileSubject;label:string}>;
    if(action==='frozen'&&result?.status==='FROZEN'){rows=result.teamIds.map(id=>{const t=state.weekly.teamSnapshot(result.weekKey,id)!,crowns=[...(result.wealthWinners.includes(id)?['Wealth Champion']:[]),...(result.wildernessWinners.includes(id)?['Wilderness Champion']:[])];return {subject:{kind:'team' as const,id},label:`${clean(t.name)} · ${t.wealth} coins · ${t.kills} kills${crowns.length?'\n'+crowns.join(' · '):''}`};});
      for(const [title,winners] of [['Top Merchant',result.topMerchants],['Top Hunter',result.topHunters]] as const){
        for(const id of winners)rows.push({subject:{kind:'player',id},label:`${title} · ${name(id)}`});
      }
    }else{
      const snapshot=getVerifiedWealthRanking(state.platform);if(snapshot.status!=='healthy')throw Error('Current verified wealth is unavailable. Try again after bank recovery.');
      const balances=new Map(snapshot.entries.map(entry=>[entry.accountId,entry.totalWealth]));
      const scores=state.weekly.killStandings(week.weekKey);
      const current=action==='players'?snapshot.entries.map(entry=>({id:entry.accountId,name:clean(entry.displayName),wealth:entry.totalWealth,score:scores.players.get(entry.accountId)})):
        state.teams.list().map(team=>({id:team.id,name:clean(team.name),wealth:team.members.reduce((sum,member)=>sum+(balances.get(member.accountId)??0),0),score:scores.teams.get(team.id)}));
      rows=current.sort((a,b)=>b.wealth-a.wealth||(b.score?.weekly??0)-(a.score?.weekly??0)||a.name.localeCompare(b.name))
        .map(row=>({subject:{kind:action==='players'?'player':'team',id:row.id},label:`${row.name} · ${row.wealth} coins\nKills · ${row.score?.weekly??0} this week · ${row.score?.allTime??0} all time`}));
    }
    const chosen=await pick(action==='players'?'Player Standings':action==='frozen'?'Frozen Standings':'Team Standings',rows,row=>row.subject.kind+':'+row.subject.id,row=>row.label,'Eligible wilderness kills only. Weekly standings close Saturday at 22:00 Chicago time.');
    if(chosen)await showProfile(player,state,chosen.subject,()=>{guard();return true;});
  };
  const titles=async()=>{
    const earned=state.weekly.titles(owner,Date.now()),choice=await choose('Choose Earned Title',earned.length?'Show one earned title with your team tag. Titles last until the next weekly cutoff.':'No current weekly titles. Earn a crown or finish at the top of an individual standing.',[...earned.map(title=>({id:'title:'+title,label:title})),{id:'hide',label:'Hide title'}]);
    if(!choice)return;
    const title=earned.find(value=>'title:'+value===choice);if(choice!=='hide'&&!title)return;
    state.weekly.chooseTitle(owner,title??'',state.gateway.nextSequence(`title_choice:${owner}`),Date.now());
  };
  const cacheDetail=async(record:HuntingCacheRecord)=>{
    if(record.format){
      const size=record.members.length,contents=`${size*32} arrows, ${size*32} cooked beef, ${size*8} cobwebs, ${size*2} golden apples, ${size} shields, ${size} Swiftness I potions and ${size} Fire Resistance potions.`;
      const choice=await choose('Team Hunting Cache',`${clean(record.teamName)} · ${record.weekKey}
Prize for ${size} winning member${size===1?'':'s'}. ${contents}
One inventory slot. Use the cache inside the team base to place a chest.`,[{id:'collect',label:'Collect Hunting Cache'}]);
      if(choice!=='collect'||!await confirm('Collect Hunting Cache','Collect the single cache item for the whole team? The first successful collection uses this award.','Collect item'))return;
      const current=caches.record(record.id);
      if(current.revision!==record.revision||!caches.canCollect(current,owner))throw Error('The cache or your role changed. Reopen Teams.');
      if(['HELD','INTENT'].includes(current.status)){
        const observed=observeNativeHuntingCache(player,current,()=>{guard();return true;});
        if(!observed)throw Error('The original cache item must be verified before collection can finish.');
        caches.acknowledgeObserved(owner,current.id,observed,Date.now());player.sendMessage('Your cache item is ready to place inside the team base.');return;
      }
      const qualified=state.platform.isNativeHuntingCacheQualified?.()===true;
      if(!qualified)throw Error('Hunting Cache delivery is awaiting native qualification. The prize is saved.');
      const status=await changeMenuInventory(player,()=>{
        guard();
        const plan=prepareNativeHuntingCache(player,current,()=>{guard();return true;},qualified,owner);
        return caches.claim(owner,current.id,plan,Date.now());
      });
      player.sendMessage(status==='COLLECTED'?'Hunting Cache collected. Use it inside your team base.':status==='PENDING'?'Make room for one item and try again.':'Existing item delivery needs review.');
      return;
    }
    const labels=[...(record.recipient===owner?[{id:'collect',label:'Collect whole cache'}]:[]),...(record.leader===owner?[{id:'assign',label:'Choose snapshot collector'}]:[])];
    const choice=await choose('Team Hunting Cache',`${clean(record.teamName)} · week ${record.weekKey}\nCollector: ${name(record.recipient)}\n256 arrows, 128 cooked beef, 4 shields, 4 Swiftness I, 4 Fire Resistance and 16 cobwebs. Potions last 3 minutes.\nNeeds 19 empty slots. Claims never expire.`,labels);
    if(!choice)return;
    if(record.recipient===owner&&choice==='collect'){
      if(!await confirm('Collect Hunting Cache','Collect the whole prize into your inventory? Keep 19 slots empty until delivery finishes.','Collect cache'))return;
      const current=caches.record(record.id);if(current.revision!==record.revision)throw Error('The cache changed. Reopen its details.');
      if(['HELD','INTENT'].includes(current.status)){
        const observed=observeNativeHuntingCache(player,current,()=>{try{guard();return true;}catch{return false;}});
        if(!observed)throw Error('Delivery is held for review. Missing or moved items are not automatically replaced.');
        caches.acknowledgeObserved(owner,current.id,observed,Date.now());player.sendMessage('§a[Cache] Existing complete delivery verified.');return;
      }
      const qualified=state.platform.isNativeHuntingCacheQualified?.()===true;
      if(!qualified)throw Error('Hunting-cache delivery is awaiting native qualification. Your prize remains saved.');
      const status=await changeMenuInventory(player,()=>{
        guard();
        if(caches.record(current.id).revision!==current.revision)throw Error('The cache changed. Reopen its details.');
        const plan=prepareNativeHuntingCache(player,current,()=>{try{guard();return caches.record(current.id).recipient===owner;}catch{return false;}},qualified);
        return caches.claim(owner,current.id,plan,Date.now());
      });
      player.sendMessage(status==='DELIVERED'?'§a[Cache] Complete hunting cache collected.':status==='PENDING'?'§e[Cache] Keep 19 inventory slots empty, then collect again.':'§e[Cache] Delivery is held for review. Do not attempt to replace missing items.');
    }else{
      if(record.leader!==owner)throw Error('Only the winning snapshot leader can change the collector. Ask an operator if that leader is unavailable.');
      const target=await pick('Choose Cache Collector',record.members,id=>id,id=>name(id),'Only members of the winning snapshot can collect this prize.');
      if(target&&await confirm('Assign Collector',`Assign this cache to ${name(target)}?`,'Assign collector'))caches.assign(owner,record.id,target,record.revision,Date.now());
    }
  };
  const cacheMenu=async()=>{
    let page=0,section=0;while(true){
      const inbox=caches.availablePage(owner,page),shown=inbox.records.slice(section*6,section*6+6);
      const buttons:MenuButton[]=shown.map(r=>({id:'cache:'+r.id,label:clean(r.teamName)+' · '+r.weekKey,detail:r.status==='PENDING'?'Ready to collect':'Delivery held'}));
      if(page>0||section>0)buttons.push({id:'previous',label:'Previous page'});
      if((section+1)*6<inbox.records.length||page+1<inbox.pages)buttons.push({id:'next',label:'Next page'});
      const selection=await choose('Saved Hunting Caches',inbox.records.length?'Each winning team receives one complete cache.':'No uncollected caches on this page.',buttons);
      if(selection==='previous'){if(section>0)section--;else{page--;section=Math.max(0,Math.ceil(caches.availablePage(owner,page).records.length/6)-1);}continue;}
      if(selection==='next'){if((section+1)*6<inbox.records.length)section++;else{page++;section=0;}continue;}
      const record=shown.find(row=>'cache:'+row.id===selection);if(!record)return;await cacheDetail(record);
    }
  };
  const operatorCaches=async()=>{
    const authorize=()=>{guard();if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission is required to reassign a saved cache');};authorize();
    const input=await text('Cache Reassignment','Exact registered collector or snapshot leader name','Player name',64);authorize();if(!input)return;
    const accounts=[...state.platform.engine.getLedger().accounts.values()].filter(a=>a.displayName.toLowerCase()===input.toLowerCase());
    if(accounts.length!==1)throw Error('Use one unambiguous registered player name.');const account=accounts[0].accountId;let page=0,record:HuntingCacheRecord|undefined;
    while(!record){
      authorize();const inbox=caches.page(account,page),shown=await pick('Saved Player Caches',inbox.records,r=>r.id,r=>`${clean(r.teamName)} · ${r.weekKey}\n${r.status.toLowerCase()}`,'Select a saved award to inspect.');
      authorize();if(shown){record=shown;break;}
      if(page+1>=inbox.pages)return;const next=await choose('Older Saved Awards','More saved inbox pages are available.',[{id:'next',label:'Next saved page'}]);if(next!=='next')return;page++;
    }
    if(record.status!=='PENDING')throw Error('An attempted or delivered cache cannot be reassigned. Inspect its existing delivery receipts.');
    const target=await pick('Assign Snapshot Collector',record.members,id=>id,id=>name(id),'Only a member of this winning snapshot may receive the cache.');authorize();if(!target)return;
    const reason=await text('Record Reassignment Reason','Short operator reason · saved with the award','Why the collector needs to change',200);authorize();if(!reason)return;
    if(!await confirm('Reassign Hunting Cache',`${clean(record.teamName)} · ${record.weekKey}\nCurrent: ${name(record.recipient)}\nNew: ${name(target)}\nReason: ${reason}`,'Reassign cache'))return;
    authorize();caches.assign(owner,record.id,target,record.revision,Date.now(),{reason,assertAuthorized:authorize});player.sendMessage('§a[Cache] Collector reassigned to the selected winning snapshot member. The reason is saved.');
  };
  try{
    guard();if(start==='CACHES')await cacheMenu();else if(start==='STANDINGS')await standings();
    while(true){
      guard();const team=currentTeam(),member=state.teams.member(owner),role=team?.members.find(m=>m.accountId===owner)?.role,actions:Array<{id:string;label:string;run:()=>Promise<void>}>=[];
      if(!team){actions.push({id:'create',label:'Create a team',run:create},{id:'invitations',label:`Invitations · ${state.teams.invitations(owner,Date.now()).length}`,run:invitations},{id:'browse',label:'Browse teams',run:browse},{id:'withdraw',label:'My applications',run:withdraw});}
      else{
        if(state.teams.leadershipCandidate(team,Date.now())===owner&&!isOnline(team.members.find(m=>m.role==='OWNER')!.accountId))
          actions.push({id:'leadership',label:'Claim leadership',run:()=>changeLeader(team,owner)});
        const reclaimable=state.teams.reclaimableBases(owner,Date.now());
        if(reclaimable.length)actions.push({id:'reclaim',label:'Reclaim a house for the team',run:async()=>{
          const chosen=await pick('Reclaim a house',reclaimable,p=>String(p.serial),p=>clean(p.name??('Base '+p.serial)));
          if(chosen&&await confirm('Reclaim team base',`Reclaim ${clean(chosen.name??('Base '+chosen.serial))}? It is currently ${chosen.published?'published':'private'}. It will start unpublished. All teammates can build here and open its chests. Uses one of the two team base slots.`,'Reclaim for team'))
            state.teams.reclaimBase(owner,chosen.serial,seq(),Date.now());
        }});
        actions.push({id:'manage',label:'Team members',run:manage},{id:'chat',label:'Team chat',run:chat});
        if(role==='OWNER'||role==='OFFICER')actions.push({id:'invite',label:'Invite player',run:invite},{id:'applications',label:`Applications · ${state.teams.applicants(team,Date.now()).length}`,run:applications});
        actions.push({id:'departure',label:role==='OWNER'?(team.members.length>1?'Transfer leadership':'Disband team'):'Leave team',run:async()=>{
          if(role==='OWNER'&&team.members.length>1){
            const next=await pick('Transfer leadership',team.members.filter(m=>m.accountId!==owner),m=>m.accountId,m=>name(m.accountId));
            if(next&&await confirm('Transfer leadership',`Make ${name(next.accountId)} the owner? You become an officer.`,'Transfer leadership'))
              state.teams.setRole(owner,next.accountId,'OWNER',team.revision,seq(),Date.now());
            return;
          }
          const preview=state.teams.departurePreview(owner),action=role==='OWNER'?'Disband team':'Leave team';
          if(await confirm(action,preview.warning,action))state.teams.leave(owner,preview.revision,true,seq(),Date.now());
        }});
      }
      actions.push({id:'standings',label:'Weekly standings',run:standings},{id:'titles',label:'Earned title',run:titles},{id:'cacheMenu',label:'Saved hunting caches',run:cacheMenu},{id:'notices',label:`Team notices · ${member.notices.length}`,run:notices});
      if(player.playerPermissionLevel===PlayerPermissionLevel.Operator)actions.push({id:'operatorCaches',label:'Reassign saved cache',run:operatorCaches},{id:'operatorTransfer',label:'Transfer team ownership',run:operatorTransfer});
      actions.push({id:'profile',label:'My profile',run:()=>showProfile(player,state,{kind:'player',id:owner},()=>{guard();return true;})});
      const locked=eveningWindow(Date.now()).rosterLocked;
      const selected=await choose(team?`${clean(team.name)} [${clean(team.tag,6)}]`:'Teams',`${team?`${team.members.length}/4 members\n`:''}${locked?'Roster locked until 00:00 Chicago.':'Up to four members. Changes may be unavailable during combat, arena participation or hunts.'}`,actions,'close');
      const action=actions.find(row=>row.id===selected);if(!action)return;
      try{await action.run();}catch(error){guard();player.sendMessage(`§e[Teams] ${clean(String(error instanceof Error?error.message:error),220)}`);}
    }
  }catch(error){if(player.isValid)player.sendMessage(`§e[Teams] ${clean(String(error instanceof Error?error.message:error),220)}`);}
  finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
}
