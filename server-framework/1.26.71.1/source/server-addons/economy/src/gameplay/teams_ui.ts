import {modalTitle,menuTitle,showMenu,buildConfirm,paginate,truncate,WORDS,LABEL_MAX,type MenuButton} from './ui/menu.js';
import {showScreenNotice} from '../runtime/hud_notice.js';
import {showProfile,type ProfileSubject} from './profiles_ui.js';
import {system,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {FormCancelationReason,ModalFormData} from '@minecraft/server-ui';
import type {Installed} from './financial_gameplay.js';
import {validateTeamName,validateTeamTag,type TeamMember,type TeamRecord,type TeamRole} from '../core/teams.js';
import {graceKey,type BaseGrace,type BasePlot} from '../core/team_bases.js';
import {competitionWeek,eveningWindow} from '../core/competitive_policy.js';
import type {FrozenTeam,HeldWeekRecoveryEvidence,HeldWeekRecoveryPreview} from '../core/weekly_competition.js';
import {WeeklyHuntingCaches,awardedCacheChestContents,type HuntingCacheRecord} from '../core/weekly_cache.js';
import {prepareNativeHuntingCache,observeNativeHuntingCache} from '../runtime/weekly_cache.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {SessionManager} from './validation.js';
import {openCacheCustodyRecovery} from './hunting_cache_recovery_ui.js';
import {getVerifiedWealthRanking} from './verified_wealth_snapshot.js';
import {TEAM_RULES,TEAMS_PAGE_SIZE,NOTICES_SHOWN,TEAM_CHAT_MAX,TEAM_ICONS,titleIcon,plural,roleName,membersOf,fitLabel,timeLeft,
  soloBaseLines,chestCacheContents,wholeCacheContents,cachePotionMinutes,teamRuleLines} from './teams_screens.js';
export interface HeldStandingsEvidenceProvider {
  loadPairedCutoffEvidence(weekKey:string):HeldWeekRecoveryEvidence|undefined;
  verifyCutoffEvidence(evidence:HeldWeekRecoveryEvidence):{verified:true}|{verified:false;reason:string};
}
const sanitize=(value:string,max=32)=>{let text=value.replace(/§./g,'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);if(/[\uD800-\uDBFF]$/.test(text))text=text.slice(0,-1);return text;};
const clean=(value:string,max=32)=>sanitize(value,max)||'Player';
const cleanTagValue=(tag:string|undefined):string=>tag?sanitize(tag,TEAM_RULES.tagMax):'';
export function composeCompetitionIdentity(name:string,tag:string|undefined,title:string|undefined,status:readonly string[]):string {
  const cleanTag=cleanTagValue(tag),cleanTitle=title?sanitize(title):'';
  return [`${cleanTag?`§7[${cleanTag}] §r`:''}§f${clean(name)}`,...(cleanTitle?[`§6${cleanTitle}`]:[]),...(status.length?[status.join(' §7| §r')]:[])].join('\n');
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
const AREA='Teams';
/** The player closed the window (or it stayed busy): leave Teams without another form. */
class MenuClosed extends Error{constructor(){super('Teams closed');}}
type Action=MenuButton&{run:()=>Promise<unknown>};
/** Stock Minecraft forms, short pages, explicit destructive confirmations,
 * authenticated account/session checks after every asynchronous response.
 * Back returns to the parent screen, Cancel on a confirmation returns to the screen
 * it came from, and closing the window leaves Teams. */
export async function openTeamsMenu(player:Player,state:Installed,valid:()=>boolean,start:'HOME'|'STANDINGS'|'CACHES'='HOME'):Promise<void>{
  if(!SessionManager.acquire(player,'teams')){player.sendMessage('§eClose your current menu, then open Teams again.');return;}
  const token=SessionManager.token(player),owner=state.platform.account(player),caches=new WeeklyHuntingCaches(state.gateway);
  const guard=()=>{if(!player.isValid||!SessionManager.isCurrent(player,token)||!valid()||state.platform.account(player)!==owner)throw Error('Your menu session changed. Reopen Teams.');};
  const name=(account:string)=>clean(state.platform.engine.getAccount(account)?.displayName??'Player');
  const seq=()=>state.gateway.nextSequence(`teams:${owner}`);
  const done=(message:string)=>player.sendMessage(`§a[Teams]§r ${message}`);
  const tagged=(team:TeamRecord)=>{const tag=cleanTagValue(team.tag);return tag?`${clean(team.name)} [${tag}]`:clean(team.name);};
  const baseName=(plot:BasePlot)=>clean(plot.name??('Base '+plot.serial));
  const isOnline=(id:string)=>[...state.online.values()].some(b=>b.account===id&&b.player.isValid);
  const presence=(id:string)=>isOnline(id)?'Online':'Offline';
  const retryForm=async<T>(show:()=>Promise<T>,busy:(reply:T)=>boolean):Promise<T>=>{
    for(let attempt=1;attempt<=10;attempt++){
      guard();const reply=await show();guard();
      if(!busy(reply))return reply;
      if(attempt<10)await new Promise<void>(resolve=>system.runTimeout(resolve,10));
    }
    player.sendMessage('Close chat or your other menu, then reopen Teams.');throw new MenuClosed();
  };
  const isBusyReply=(reply:{canceled?:boolean;cancelationReason?:unknown})=>
    !!reply.canceled&&(reply.cancelationReason===FormCancelationReason.UserBusy||reply.cancelationReason==='UserBusy');
  /** One stock menu. Returns the chosen id, undefined for Back/Close; throws MenuClosed when the window closes. */
  const choose=async(screen:string,body:readonly string[],buttons:readonly MenuButton[],options:{exit?:'back'|'close';pager?:{page:number;pages:number}}={}):Promise<string|undefined>=>{
    const reply=await retryForm(()=>showMenu(player,{area:AREA,screen,body:body.filter(Boolean),buttons,exit:options.exit??'back',pager:options.pager}),r=>r.kind==='busy');
    if(reply.kind!=='selected')throw new MenuClosed();
    return reply.id==='exit'?undefined:reply.id;
  };
  /** A paged list (TEAMS_PAGE_SIZE rows). Back returns undefined. */
  const pick=async<T>(screen:string,items:readonly T[],key:(item:T)=>string,row:(item:T)=>Omit<MenuButton,'id'>,body:readonly string[]):Promise<T|undefined>=>{
    let page=0;
    while(true){
      const shown=paginate(items,page,TEAMS_PAGE_SIZE);
      const selected=await choose(screen,items.length?body:[...body,'Nothing here yet.'],shown.items.map(item=>({...row(item),id:'entry:'+key(item)})),{pager:{page:shown.page,pages:shown.pages}});
      if(selected==='previous'){page=shown.page-1;continue;}
      if(selected==='next'){page=shown.page+1;continue;}
      return selected===undefined?undefined:shown.items.find(item=>'entry:'+key(item)===selected);
    }
  };
  /** Explicit confirmation: true when confirmed, false on Cancel button, throws MenuClosed on X/close or persistent busy. */
  const confirm=async(screen:string,lines:readonly string[],action:string,destructive=false):Promise<boolean>=>{
    const reply=await retryForm(()=>buildConfirm({area:AREA,screen,lines,confirmLabel:action,destructive}).show(player),isBusyReply);
    if(reply.canceled||reply.selection===undefined)throw new MenuClosed();
    return reply.selection===0;
  };
  const modal=async(build:()=>ModalFormData)=>{
    const reply=await retryForm(()=>build().show(player),isBusyReply);
    if(reply.canceled)throw new MenuClosed();
    return reply.formValues??[];
  };
  const text=async(screen:string,label:string,placeholder:string,max:number):Promise<string>=>{
    const values=await modal(()=>new ModalFormData().title(modalTitle(menuTitle(AREA,screen))).textField(label,placeholder));
    const value=values[0];if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[§\x00-\x1f\x7f]/.test(value))throw Error(`Enter 1–${max} characters without formatting or line breaks.`);return value.trim();
  };
  /** Run a screen; a refused action is reported and the caller's screen shows again. */
  const attempt=async(run:()=>Promise<unknown>):Promise<void>=>{
    try{await run();}catch(error){if(error instanceof MenuClosed)throw error;guard();player.sendMessage(`§e[Teams] ${clean(String(error instanceof Error?error.message:error),220)}`);}
  };
  const currentTeam=():TeamRecord|undefined=>{const id=state.teams.member(owner).teamId;return id?state.teams.team(id):undefined;};
  const roleIn=(team:TeamRecord|undefined):TeamRole|undefined=>team?.members.find(m=>m.accountId===owner)?.role;
  /** Live re-check after a form await: still in `teamId` with one of `roles`. Core re-checks again in the transaction. */
  const requireRole=(teamId:string,roles:readonly TeamRole[]):void=>{
    const team=currentTeam(),role=roleIn(team);
    if(!team||team.id!==teamId||!role||!roles.includes(role))throw Error('Your team or role changed. Reopen Teams.');
  };
  const managers:readonly TeamRole[]=['OWNER','OFFICER'];
  const landLines=(ids:number[],teamId?:string,ifAccepted=false)=>soloBaseLines(state.teams.baseDetails(ids),baseName,teamId?state.teams.baseCount(teamId):undefined,ifAccepted);
  const notify=(accounts:string[])=>{
    for(const {player:recipient,account} of state.online.values())if(recipient.isValid&&accounts.includes(account))showTeamInbox(recipient,state,account);
  };

  // ── No team ───────────────────────────────────────────────────────────────
  const create=async()=>{
    const [teamName,tag]=await modal(()=>new ModalFormData().title(modalTitle(menuTitle(AREA,'Create Team')))
      .textField(`Team name · up to ${TEAM_RULES.nameMax} characters`,'Team name')
      .textField(`Team tag (optional) · up to ${TEAM_RULES.tagMax} characters`,'Optional tag'));
    if(typeof teamName!=='string'||(tag!==undefined&&typeof tag!=='string'))throw Error('Enter a team name and an optional short tag.');
    const validName=validateTeamName(teamName),validTag=validateTeamTag(tag??'');
    const bases=state.teams.soloBaseIds(owner);
    const displayTag=cleanTagValue(validTag),summary=displayTag?`${clean(validName)} [${displayTag}]`:clean(validName);
    if(!await confirm('Create Team',[`${summary} · up to ${TEAM_RULES.maxMembers} members`,...landLines(bases),'Bank accounts stay personal.'],'Create team'))return;
    state.teams.create(owner,validName,validTag,seq(),Date.now(),bases);done(`${clean(validName)} created. Invite players from Teams.`);
  };
  /** True when the player joined (leave the list); false returns to the invitation list. */
  const invitation=async(team:TeamRecord):Promise<boolean>=>{
    while(true){
      const expiry=state.teams.member(owner).invitationExpiry?.[team.id];
      if(!expiry)return false;
      const response=await choose('Team invitation',[`${tagged(team)} · ${membersOf(team.members.length)}`,`Expires in ${timeLeft(expiry,Date.now())}.`],[
        {id:'join',label:'Review joining',icon:TEAM_ICONS.team},{id:'decline',label:'Decline invitation',icon:TEAM_ICONS.decline}]);
      if(response==='decline'){
        state.teams.declineInvitation(owner,team.id,expiry,seq(),Date.now());player.sendMessage('Team invitation declined.');return false;
      }
      if(response!=='join')return false;
      const bases=state.teams.soloBaseIds(owner);
      if(!await confirm('Join Team',[`Join ${clean(team.name)} · ${membersOf(team.members.length+1)}`,...landLines(bases,team.id)],'Join team'))continue;
      state.teams.join(owner,team.id,seq(),Date.now(),bases);done(`You joined ${clean(team.name)}.`);return true;
    }
  };
  const invitations=async()=>{
    while(true){
      const teams=state.teams.invitations(owner,Date.now()).map(id=>state.teams.team(id)).filter((t):t is TeamRecord=>!!t&&t.disbandedAt===undefined);
      const team=await pick('Team Invitations',teams,t=>t.id,t=>({label:tagged(t),detail:membersOf(t.members.length),icon:TEAM_ICONS.team}),
        [`${plural(teams.length,'invitation')} waiting. Invitations last ${TEAM_RULES.responseDays} days.`]);
      if(!team||await invitation(team))return;
    }
  };
  /** True when an application was sent (leave the list); false returns to Browse Teams. */
  const browseTeam=async(teamId:string):Promise<boolean>=>{
    while(true){
      const team=state.teams.team(teamId);if(!team||team.disbandedAt!==undefined)return false;
      const open=TEAM_RULES.maxMembers-team.members.length;
      const choice=await choose(clean(team.name),[`Open slots: ${Math.max(0,open)} of ${TEAM_RULES.maxMembers}`,...team.members.map(m=>`${name(m.accountId)} · ${m.role.toLowerCase()}`),'Staying solo keeps your own base and bank account.'],
        open>0?[{id:'apply',label:'Apply to join',icon:TEAM_ICONS.invite}]:[]);
      if(choice!=='apply')return false;
      const bases=state.teams.soloBaseIds(owner);
      if(!await confirm('Apply to Join',[`Apply to ${clean(team.name)}. A team officer can review it.`,...landLines(bases,team.id,true)],'Send application'))continue;
      state.teams.apply(owner,team.id,seq(),Date.now(),bases);notify(team.members.filter(m=>m.role!=='MEMBER').map(m=>m.accountId));done('Application sent. A team officer can review it.');return true;
    }
  };
  const browse=async()=>{
    while(true){
      const teams=state.teams.list();
      const team=await pick('Browse Teams',teams,t=>t.id,t=>({label:tagged(t),detail:membersOf(t.members.length),icon:TEAM_ICONS.team}),[`${plural(teams.length,'team')}. Choose one to see its members.`]);
      if(!team||await browseTeam(team.id))return;
    }
  };
  const withdraw=async()=>{
    while(true){
      const pending=state.teams.list().filter(team=>state.teams.applicants(team,Date.now()).includes(owner));
      const team=await pick('My applications',pending,t=>t.id,t=>({label:clean(t.name),detail:membersOf(t.members.length),icon:TEAM_ICONS.team}),
        [`${plural(pending.length,'application')} waiting for an officer. Choose one to withdraw it.`]);
      if(!team)return;
      if(!await confirm('Withdraw application',[`Withdraw your application to ${clean(team.name)}?`,'You can apply again later.'],'Withdraw application'))continue;
      state.teams.withdrawApplication(owner,team.id,seq(),Date.now());done(`Application to ${clean(team.name)} withdrawn.`);
    }
  };

  // ── Team management ───────────────────────────────────────────────────────
  const invite=async()=>{
    while(true){
      const team=currentTeam();if(!team)return;requireRole(team.id,managers);
      if(team.members.length>=TEAM_RULES.maxMembers)throw Error(`Your team already has ${TEAM_RULES.maxMembers} members.`);
      const eligible=[...state.platform.engine.getLedger().accounts.values()]
        .filter(account=>account.accountId!==owner&&!state.teams.member(account.accountId).teamId)
        .sort((a,b)=>Number(isOnline(b.accountId))-Number(isOnline(a.accountId))||a.displayName.localeCompare(b.displayName)||a.accountId.localeCompare(b.accountId));
      const target=await pick('Invite Player',eligible,a=>a.accountId,a=>({label:clean(a.displayName),detail:presence(a.accountId),icon:TEAM_ICONS.player}),
        [`${plural(eligible.length,'player')} without a team · ${membersOf(team.members.length)}`,`Choose a registered player. Invitations last ${TEAM_RULES.responseDays} days.`]);
      if(!target)return;
      requireRole(team.id,managers);
      const who=name(target.accountId);
      if(!await confirm('Invite Player',[`Invite ${who} to ${tagged(team)}.`,`Members after joining: ${team.members.length+1} of ${TEAM_RULES.maxMembers}`,`${who} sees it in Teams for ${TEAM_RULES.responseDays} days.`],`Invite ${who}`))continue;
      requireRole(team.id,managers);
      state.teams.invite(owner,target.accountId,seq(),Date.now());notify([target.accountId]);done(`Invitation sent to ${who}.`);return;
    }
  };
  const applications=async()=>{
    while(true){
      const team=currentTeam();if(!team)return;requireRole(team.id,managers);
      const waiting=state.teams.applicants(team,Date.now());
      const target=await pick('Team Applications',waiting,id=>id,id=>({label:name(id),detail:presence(id),icon:TEAM_ICONS.player}),
        [`${plural(waiting.length,'application')} waiting · ${membersOf(team.members.length)}`,`Applications last ${TEAM_RULES.responseDays} days.`]);
      if(!target)return;
      requireRole(team.id,managers);
      const answer=await choose('Review Application',[`${name(target)} wants to join ${clean(team.name)}.`,`Members after joining: ${team.members.length+1} of ${TEAM_RULES.maxMembers}`],
        [{id:'accept',label:'Accept player',icon:TEAM_ICONS.team},{id:'decline',label:'Decline application',role:'destructive',icon:TEAM_ICONS.decline}]);
      if(answer!=='accept'&&answer!=='decline')continue;
      requireRole(team.id,managers);
      const result=state.teams.decideApplication(owner,target,answer==='accept',seq(),Date.now());
      if(result.needsConsent){player.sendMessage('Their land changed. They received a fresh invitation to review.');notify([target]);}
      else done(answer==='accept'?`${name(target)} joined ${clean(team.name)}.`:`Application from ${name(target)} declined.`);
    }
  };
  /** One member. Actions use the roster revision the member list showed; a changed roster is refused by core. */
  const member=async(team:TeamRecord,target:TeamMember)=>{
    const who=name(target.accountId);
    while(true){
      const live=currentTeam();if(!live||live.id!==team.id)throw Error('Your team changed. Reopen Teams.');
      const role=roleIn(live),self=target.accountId===owner;
      const actions:MenuButton[]=self?[]:[
        ...(role==='OWNER'?[
          ...(target.role!=='OFFICER'?[{id:'officer',label:'Make officer',icon:TEAM_ICONS.team}]:[]),
          ...(target.role!=='MEMBER'?[{id:'member',label:'Make member',icon:TEAM_ICONS.member}]:[]),
          {id:'transfer',label:'Transfer leadership',icon:TEAM_ICONS.leadership}]:[]),
        ...((role==='OWNER'&&target.role!=='OWNER')||(role==='OFFICER'&&target.role==='MEMBER')?[{id:'remove',label:'Remove from team',role:'destructive' as const,icon:TEAM_ICONS.decline}]:[]),
      ];
      const selected=await choose(who,[`${roleName(target.role)} · ${presence(target.accountId)} · ${clean(team.name)}`,
        ...(actions.length?['Changes use this saved roster. If it changes, reopen the menu.']:[])],actions);
      if(!selected)return;
      if(selected==='remove'){
        requireRole(team.id,managers);
        if(!await confirm('Remove Member',[`Remove ${who} from ${clean(team.name)}.`,'Their team base access ends immediately.',
          `No kill credit between ${who} and the team for ${TEAM_RULES.killCreditHours} hours.`,'Earned team points stay with the team.'],'Remove from team',true))continue;
        requireRole(team.id,managers);state.teams.kick(owner,target.accountId,team.revision,seq(),Date.now());done(`${who} was removed from ${clean(team.name)}.`);return;
      }
      if(selected!=='transfer'&&selected!=='officer'&&selected!=='member')continue;
      requireRole(team.id,['OWNER']);
      if(selected==='transfer'){
        if(!await confirm('Transfer leadership',[`New owner: ${who}`,'You become: Officer'],'Transfer leadership'))continue;
        requireRole(team.id,['OWNER']);state.teams.setRole(owner,target.accountId,'OWNER',team.revision,seq(),Date.now());done(`${who} is now the team owner. You are an officer.`);return;
      }
      const next=selected==='officer'?'OFFICER':'MEMBER';
      if(!await confirm('Change Team Role',[`${who}: ${roleName(target.role)} → ${roleName(next)}`,
        next==='OFFICER'?'Officers can invite players, review applications and remove members.':'Members cannot invite players or review applications.'],
        next==='OFFICER'?'Make officer':'Make member'))continue;
      requireRole(team.id,['OWNER']);state.teams.setRole(owner,target.accountId,next,team.revision,seq(),Date.now());done(`${who} is now ${next==='OFFICER'?'an officer':'a member'}.`);return;
    }
  };
  const manage=async()=>{
    while(true){
      const team=currentTeam();if(!team)return;
      const target=await pick('Team Members',team.members,m=>m.accountId,m=>({label:name(m.accountId),detail:`${m.role.toLowerCase()} · ${presence(m.accountId)}`,icon:m.role==='OWNER'?TEAM_ICONS.owner:TEAM_ICONS.member}),
        [`${tagged(team)} · ${membersOf(team.members.length)}`,'Choose a member. The owner manages roles; officers can remove members.']);
      if(!target)return;
      await member(team,target);
    }
  };
  /** Absent-owner claim (player) or operator transfer. Returns true when ownership changed. */
  const changeLeader=async(team:TeamRecord,target:string,operator=false):Promise<boolean>=>{
    const prior=team.members.find(m=>m.role==='OWNER')!;
    const authorize=()=>{guard();if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission required');};
    if(operator)authorize();
    if(!await confirm(operator?'Transfer team ownership':'Claim leadership',[`New owner: ${name(target)}${target===owner?' (you)':''}`,`${name(prior.accountId)} becomes: Officer`,'All members receive a notice.',
      operator?'Operator action.':`The owner has been away ${TEAM_RULES.ownerAbsenceDays} days and you are the senior eligible teammate.`],operator?'Transfer ownership':'Claim leadership'))return false;
    if(operator)authorize();
    state.teams.transferLeadership(owner,team.id,target,team.revision,seq(),Date.now(),{ownerOnline:isOnline,...(operator?{authorizeOperator:authorize}:{})});
    for(const b of state.online.values())if(b.player.isValid&&team.members.some(m=>m.accountId===b.account))showTeamInbox(b.player,state,b.account);
    return true;
  };
  const operatorTransfer=async()=>{
    const assertOperator=()=>{guard();if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission required');};
    assertOperator();
    while(true){
      assertOperator();
      const teams=state.teams.list().filter(t=>t.members.length>1);
      const team=await pick('Transfer team ownership',teams,t=>t.id,t=>({label:tagged(t),detail:membersOf(t.members.length),icon:TEAM_ICONS.team}),
        ['Operator only. Teams with more than one member. Next, choose the new owner.']);
      assertOperator();if(!team)return;
      while(true){
        assertOperator();
        const fresh=state.teams.team(team.id);if(!fresh||fresh.disbandedAt!==undefined)break;
        const current=fresh.members.find(m=>m.role==='OWNER');
        const target=await pick('New team owner',fresh.members.filter(m=>m.role!=='OWNER'),m=>m.accountId,m=>({label:name(m.accountId),detail:`${m.role.toLowerCase()} · ${presence(m.accountId)}`,icon:TEAM_ICONS.member}),
          [`${tagged(fresh)} · owner ${current?name(current.accountId):'none'}`,'Choose the new owner.']);
        assertOperator();if(!target)break;
        if(await changeLeader(fresh,target.accountId,true)){done(`${name(target.accountId)} now owns ${clean(fresh.name)}.`);return;}
      }
    }
  };
  const reclaim=async()=>{
    while(true){
      const now=Date.now(),houses=state.teams.reclaimableBases(owner,now);if(!houses.length)return;
      const team=currentTeam();if(!team)return;
      const until=(serial:number)=>state.gateway.read<BaseGrace>(graceKey(serial))?.until;
      const chosen=await pick('Reclaim a house',houses,p=>String(p.serial),p=>{const end=until(p.serial);return {label:baseName(p),detail:end?`Unclaimed in ${timeLeft(end,now)}`:undefined,icon:TEAM_ICONS.base};},
        [`${plural(houses.length,'house')} to reclaim. Reclaim before its ${TEAM_RULES.graceHours} hours run out.`]);
      if(!chosen)return;
      if(currentTeam()?.id!==team.id)throw Error('Your team changed. Reopen Teams.');
      const used=state.teams.baseCount(team.id);
      if(!await confirm('Reclaim team base',[`Reclaim ${baseName(chosen)} for the team.`,`Currently ${chosen.published?'published':'private'}. It starts unpublished.`,'All teammates can build here and open its chests.',
        `Uses one of ${TEAM_RULES.baseSlots} team base slots${used!==undefined?` (${used} used now)`:''}.`],'Reclaim for team'))continue;
      if(currentTeam()?.id!==team.id)throw Error('Your team changed. Reopen Teams.');
      state.teams.reclaimBase(owner,chosen.serial,seq(),Date.now());done(`${baseName(chosen)} is now a team base.`);return;
    }
  };
  const departure=async(team:TeamRecord,role:TeamRole|undefined)=>{
    if(role==='OWNER'&&team.members.length>1){
      while(true){
        const fresh=currentTeam();if(!fresh||fresh.id!==team.id)return;
        requireRole(team.id,['OWNER']);
        const next=await pick('Transfer leadership',fresh.members.filter(m=>m.accountId!==owner),m=>m.accountId,m=>({label:name(m.accountId),detail:`${m.role.toLowerCase()} · ${presence(m.accountId)}`,icon:TEAM_ICONS.member}),
          ['Choose the new owner. You become an officer.',`Transfer leadership before you can leave ${clean(fresh.name)}.`]);
        if(!next)return;
        requireRole(team.id,['OWNER']);
        if(!await confirm('Transfer leadership',[`New owner: ${name(next.accountId)}`,'You become: Officer'],'Transfer leadership'))continue;
        requireRole(team.id,['OWNER']);
        state.teams.setRole(owner,next.accountId,'OWNER',fresh.revision,seq(),Date.now());done(`${name(next.accountId)} is now the team owner. You are an officer.`);return;
      }
    }
    const preview=state.teams.departurePreview(owner),action=role==='OWNER'?'Disband team':'Leave team';
    if(await confirm(action,[role==='OWNER'?`Disband ${clean(team.name)}. You are its only member.`:`Leave ${clean(team.name)}.`,preview.warning],action,true)){
      state.teams.leave(owner,preview.revision,true,seq(),Date.now());done(role==='OWNER'?`${clean(team.name)} was disbanded.`:`You left ${clean(team.name)}.`);
    }
  };
  const chat=async()=>{
    const team=currentTeam();if(!team)return;
    const online=team.members.filter(m=>m.accountId!==owner&&isOnline(m.accountId)).length;
    const message=await text('Team Chat',`${plural(online,'teammate')} online. Only current teammates who are online receive it.\nMessage · up to ${TEAM_CHAT_MAX} characters`,'Message',TEAM_CHAT_MAX);if(!message)return;
    const fresh=currentTeam();if(!fresh||fresh.id!==team.id)throw Error('Your team changed. Reopen Team Chat.');
    const chatTag=cleanTagValue(fresh.tag),chatLabel=chatTag?`[${chatTag}]`:'[Team]';
    let delivered=0;
    for(const binding of state.online.values())if(binding.player.isValid&&fresh.members.some(m=>m.accountId===binding.account)){
      binding.player.sendMessage(`§b${chatLabel} ${name(owner)}: §f${message}`);delivered++;
    }
    if(!delivered)throw Error('No current team members are online.');
  };
  const notices=async()=>{
    const all=state.teams.member(owner).notices,shown=all.slice(0,NOTICES_SHOWN);
    const answer=await choose('Team Notices',shown.length?[`${plural(all.length,'unread notice')}${all.length>shown.length?` · showing ${shown.length}`:''}`,...shown.map(n=>n.message),'Notices stay until you mark them read.']:['No unread notices.'],
      shown.length?[{id:'ack',label:'Mark these read',icon:TEAM_ICONS.notices}]:[]);
    if(shown.length&&answer==='ack'){state.teams.acknowledgeNotices(owner,shown.map(n=>n.id),seq(),Date.now());done(`${plural(shown.length,'notice')} marked read.`);}
  };

  const viewProfile=async(subject:ProfileSubject)=>{
    if(await showProfile(player,state,subject,()=>{guard();return true;})==='closed')throw new MenuClosed();
  };

  // ── Weekly standings and titles ───────────────────────────────────────────
  const standingsList=async(action:'teams'|'frozen'|'players')=>{
    const result=state.weekly.latestResult(),week=competitionWeek(Date.now());
    if(action==='frozen'&&result?.status!=='FROZEN')throw Error('A verified frozen result is not available yet. Current balances cannot replace it.');
    if(action==='frozen'&&result?.status==='FROZEN'){
      type FrozenRow=
        |{key:string;kind:'team';id:string;snapshot?:FrozenTeam;wealth:boolean;wild:boolean;label:string;detail?:string;icon:string}
        |{key:string;kind:'player';id:string;title:'Top Merchant'|'Top Hunter';tied:boolean;label:string;detail?:string;icon:string};
      const wealthTie=result.wealthWinners.length>1,wildTie=result.wildernessWinners.length>1;
      const merchantTie=result.topMerchants.length>1,hunterTie=result.topHunters.length>1;
      const rows:FrozenRow[]=[];
      for(const id of new Set([...result.teamIds,...result.wealthWinners,...result.wildernessWinners])){
        const t=state.weekly.teamSnapshot(result.weekKey,id);
        const wealth=result.wealthWinners.includes(id),wild=result.wildernessWinners.includes(id);
        const crowns=[...(wealth?[wealthTie?'Tied Wealth Champion':'Wealth Champion']:[]),...(wild?[wildTie?'Tied Wilderness Champion':'Wilderness Champion']:[])];
        const icon=wealth?TEAM_ICONS.wealth:wild?TEAM_ICONS.wilderness:TEAM_ICONS.team;
        rows.push(t
          ?{key:`team:${id}`,kind:'team',id,snapshot:t,wealth,wild,label:fitLabel(clean(t.name),`${t.wealth} coins`),detail:[`${t.kills} kills`,...crowns].join(' · '),icon}
          :{key:`team:${id}`,kind:'team',id,wealth,wild,label:'Frozen snapshot missing',detail:[...crowns,'Record unavailable'].join(' · '),icon});
      }
      for(const [title,winners,tied,icon] of [['Top Merchant',result.topMerchants,merchantTie,TEAM_ICONS.merchant],['Top Hunter',result.topHunters,hunterTie,TEAM_ICONS.hunter]] as const){
        for(const id of winners){
          const account=state.platform.engine.getAccount(id);
          const display=account?clean(account.displayName):'Unavailable';
          rows.push({key:`player:${title}:${id}`,kind:'player',id,title,tied,label:`${title} · ${truncate(display,LABEL_MAX-title.length-3)}`,detail:tied?'Tied':undefined,icon});
        }
      }
      const body=[`Week ${result.weekKey} · all ties kept`,`Frozen ${TEAM_RULES.weeklyCutoff}. Current balances never replace it.`];
      const frozenDetail=async(row:FrozenRow)=>{
        while(true){
          if(row.kind==='team'){
            const t=row.snapshot;
            const crowns=[...(row.wealth?[`Wealth Champion${wealthTie?' (Tied)':''}`]:[]),...(row.wild?[`Wilderness Champion${wildTie?' (Tied)':''}`]:[])];
            const liveTeam=state.teams.team(row.id),frozenTag=t?cleanTagValue(t.tag):'';
            const lines=t?[
              `Frozen week ${result.weekKey}${frozenTag?` · [${frozenTag}]`:''}`,
              `Frozen wealth: ${t.wealth} coins · Frozen kills: ${t.kills}`,
              ...(crowns.length?[`Frozen crowns: ${crowns.join(', ')}`]:[]),
              ...(t.members?.length?[`Frozen roster (${t.members.length}): ${t.members.map(m=>`${clean(m.displayName)}${m.accountId===t.leader?' (Owner)':''}`).join(', ')}`]:[]),
            ]:[
              `Frozen week ${result.weekKey} · Team ${row.id}`,
              'Frozen snapshot record is missing.',
              'Actual frozen wealth, kills and roster were not recorded.',
              ...(crowns.length?[`Frozen crowns: ${crowns.join(', ')}`]:[]),
            ];
            const buttons:MenuButton[]=liveTeam?[{id:'current',label:'Current team profile',detail:'Live stats · not frozen',icon:TEAM_ICONS.profile}]:[];
            if(!liveTeam)lines.push('Current live team profile is unavailable.');
            const choice=await choose(t?clean(t.name):'Frozen Team Snapshot',lines,buttons);
            if(choice!=='current')return;
            await viewProfile({kind:'team',id:row.id});
          }else{
            const account=state.platform.engine.getAccount(row.id);
            const kills=state.weekly.playerScore(result.weekKey,row.id).kills;
            const awards=[...(result.topMerchants.includes(row.id)?[`Top Merchant${merchantTie?' (Tied)':''}`]:[]),...(result.topHunters.includes(row.id)?[`Top Hunter${hunterTie?' (Tied)':''}`]:[])];
            const lines=[
              `Frozen week ${result.weekKey} · Saved cutoff winner`,
              `Frozen award: ${row.title}${row.tied?' (Tied)':''}`,
              ...(awards.length>1?[`All individual awards this week: ${awards.join(', ')}`]:[]),
              ...(row.title==='Top Hunter'&&kills>0?[`Frozen wilderness kills: ${kills}`]:[]),
              ...(!account?['Current live player profile is unavailable.']:[]),
            ];
            const buttons:MenuButton[]=account?[{id:'current',label:'Current player profile',detail:'Live stats · not frozen',icon:TEAM_ICONS.profile}]:[];
            const choice=await choose(account?clean(account.displayName):'Frozen Player Award',lines,buttons);
            if(choice!=='current')return;
            await viewProfile({kind:'player',id:row.id});
          }
        }
      };
      while(true){
        const chosen=await pick('Frozen Standings',rows,row=>row.key,({label,detail,icon})=>({label,detail,icon}),body);
        if(!chosen)return;
        await frozenDetail(chosen);
      }
    }
    const snapshot=getVerifiedWealthRanking(state.platform);if(snapshot.status!=='healthy')throw Error('Current verified wealth is unavailable. Try again after bank recovery.');
    const balances=new Map(snapshot.entries.map(entry=>[entry.accountId,entry.totalWealth]));
    const scores=state.weekly.killStandings(week.weekKey);
    const current=action==='players'?snapshot.entries.map(entry=>({id:entry.accountId,name:clean(entry.displayName),wealth:entry.totalWealth,score:scores.players.get(entry.accountId)})):
      state.teams.list().map(team=>({id:team.id,name:clean(team.name),wealth:team.members.reduce((sum,member)=>sum+(balances.get(member.accountId)??0),0),score:scores.teams.get(team.id)}));
    const rows=current.sort((a,b)=>b.wealth-a.wealth||(b.score?.weekly??0)-(a.score?.weekly??0)||a.name.localeCompare(b.name))
      .map(row=>({subject:{kind:action==='players'?'player':'team',id:row.id} as ProfileSubject,label:fitLabel(row.name,`${row.wealth} coins`),detail:`Kills · ${row.score?.weekly??0} this week · ${row.score?.allTime??0} all time`,icon:action==='players'?TEAM_ICONS.player:TEAM_ICONS.team}));
    const body=[`Week ${week.weekKey} · ${action==='players'?'verified wealth':plural(rows.length,'team')}`,`Eligible wilderness kills only. Weekly standings close ${TEAM_RULES.weeklyCutoff}.`];
    while(true){
      const chosen=await pick(action==='players'?'Player Standings':'Team Standings',rows,row=>row.subject.kind+':'+row.subject.id,({label,detail,icon})=>({label,detail,icon}),body);
      if(!chosen)return;
      await viewProfile(chosen.subject);
    }
  };
  const operatorHeldStandings=async()=>{
    const assertOperator=()=>{guard();if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission is required to recover held standings');};
    assertOperator();
    while(true){
      assertOperator();
      const held=state.weekly.heldResults();
      if(!held.length){await choose('Held Weekly Standings',['No held competition weeks require review.'],[]);return;}
      const chosen=await pick('Held Weekly Standings',held,r=>r.weekKey,r=>({label:`Week ${r.weekKey}`,detail:'Held for review',icon:TEAM_ICONS.operator}),
        ['Operator only · Select a held week to inspect saved evidence and recovery readiness.']);
      assertOperator();if(!chosen)return;
      const info=state.weekly.inspectHeldWeek(chosen.weekKey);
      const provider=(state as Installed&{heldStandingsEvidence?:HeldStandingsEvidenceProvider}).heldStandingsEvidence
        ??(state.platform as Installed['platform']&{heldStandingsEvidence?:HeldStandingsEvidenceProvider}).heldStandingsEvidence;
      const inspectionLines=[
        `Held reason: ${clean(info?.reason||chosen.reason||'Unverified cutoff',140)}`,
        `Saved week records: ${info?.savedTeamScores??0} team kills · ${info?.savedPlayerScores??0} player kills · fee share ${info?.eligibleFeeShare??0} coins`,
        ...(info?.pendingPreCutoffDepartures?[`Unresolved pre-cutoff departures: ${info.pendingPreCutoffDepartures}`]:[]),
      ];
      let evidence:HeldWeekRecoveryEvidence|undefined,preview:HeldWeekRecoveryPreview|undefined,gap:string|undefined;
      if(!provider){
        gap='Paired pre-cutoff snapshot provider is not connected; current balances cannot replace historical standings.';
      }else{
        try{evidence=provider.loadPairedCutoffEvidence(chosen.weekKey);}catch(error){gap=clean(String(error instanceof Error?error.message:error),180);}
        if(!gap&&!evidence)gap=`No paired pre-cutoff snapshot is available for ${chosen.weekKey}; result remains held.`;
        if(!gap&&evidence){
          try{
            preview=state.weekly.previewHeldWeekRecovery(chosen.weekKey,evidence,Date.now(),ev=>{
              const check=provider.verifyCutoffEvidence(ev);
              if(!check.verified)throw Error(check.reason||'Paired cutoff evidence failed verification');
            });
          }catch(error){gap=clean(String(error instanceof Error?error.message:error),180);}
        }
      }
      if(gap||!preview||!evidence||!provider){
        await choose(`Held Week ${chosen.weekKey}`,[...inspectionLines,`Gap: ${gap??'Paired evidence unavailable.'}`,'Result remains held; today’s balances are never used.'],[]);
        continue;
      }
      const activeProvider=provider;
      const teamLabel=(ids:readonly string[])=>ids.length?ids.map(id=>clean(preview!.frozenTeams.find(t=>t.teamId===id)?.name??id)).join(', '):'None';
      const playerLabel=(ids:readonly string[])=>ids.length?ids.map(id=>name(id)).join(', '):'None';
      const summaryLines=[
        `Wealth Champion: ${teamLabel(preview.wealthWinners)}`,
        `Wilderness Champion: ${teamLabel(preview.wildernessWinners)}`,
        `Top Merchant: ${playerLabel(preview.topMerchants)}`,
        `Top Hunter: ${playerLabel(preview.topHunters)}`,
        ...(preview.wealthWinners.length?[`Wealth prize due: ${preview.wealthRewardDue} coins`]:[]),
      ];
      const choice=await choose(`Held Week ${chosen.weekKey}`,[...inspectionLines,`Paired source: ${clean(preview.sourceId,64)}`,...summaryLines],
        [{id:'recover',label:'Recover week standings',role:'primary',icon:TEAM_ICONS.operator}]);
      assertOperator();
      if(choice!=='recover')continue;
      const reason=await text('Recovery Audit Reason','Operator reason (8–200 chars) · saved permanently','Why paired pre-cutoff evidence is applied',200);
      assertOperator();
      if(reason.length<8)throw Error('Enter a recovery reason of at least 8 characters.');
      if(!await confirm('Recover Weekly Standings',[`Week ${chosen.weekKey} · source ${clean(preview.sourceId,64)}`,...summaryLines,`Reason: ${reason}`,'Uses only paired pre-cutoff evidence and saved scores.'],'Recover standings'))continue;
      assertOperator();
      const recovered=state.weekly.recoverHeldWeek({
        operator:owner,weekKey:chosen.weekKey,now:Date.now(),reason,evidence,
        assertAuthorized:assertOperator,
        assertTrustedEvidence:ev=>{
          const check=activeProvider.verifyCutoffEvidence(ev);
          if(!check.verified)throw Error(check.reason||'Paired cutoff evidence failed verification');
        },
      });
      done(recovered.idempotentReplay?`Week ${chosen.weekKey} was already recovered with this exact evidence.`:`Week ${chosen.weekKey} standings recovered and frozen from paired evidence.`);
      return;
    }
  };
  const standings=async()=>{
    while(true){
      const result=state.weekly.latestResult(),launch=state.weekly.launch(),week=competitionWeek(Date.now()),held=state.weekly.heldResults();
      const body=!launch?['Weekly competition is awaiting operator activation.']:
        !result?[
          `First full week starts ${new Date(launch.firstWeekStartAt).toISOString().slice(0,10)} at 00:00 Chicago.`,
          `Current week: ${week.weekKey}. Standings freeze ${TEAM_RULES.weeklyCutoff}.`,
          ...(held.length?[`${plural(held.length,'week')} held for operator review · rosters locked.`]:[]),
        ]:
        result.status==='HELD'?[
          `Week ${result.weekKey} · held for operator review`,
          'Historical standings were not replaced with current balances.',
          ...(held.length>1?[`${held.length} weeks held for operator review · rosters locked.`]:[]),
        ]:[
          `Week ${result.weekKey} · frozen`,
          result.wealthReward?`Wealth prize: ${result.wealthReward.paid} coins shared · ${result.wealthReward.shortfall} shortfall. Winning members pay no market tax until the next cutoff.`:'Charters: '+result.charterStatus.toLowerCase(),
          'All ties are retained.',
          ...(held.length?[`${plural(held.length,'earlier week')} held for operator review · rosters locked.`]:[]),
        ];
      const frozen=result?.status==='FROZEN'?result:undefined;
      const buttons:MenuButton[]=[
        {id:'teams',label:'Current team standings',detail:'Verified wealth and kills',icon:TEAM_ICONS.team},
        {id:'frozen',label:'Last frozen standings',detail:frozen?`${frozen.wealthWinners.length} wealth · ${frozen.wildernessWinners.length} wilderness winners`:'Not available yet',icon:TEAM_ICONS.wealth},
        {id:'players',label:'Player standings',detail:'Verified wealth and kills',icon:TEAM_ICONS.player},
        ...(player.playerPermissionLevel===PlayerPermissionLevel.Operator&&held.length
          ?[{id:'operatorHeld',label:'Recover held standings',detail:`${plural(held.length,'week')} held`,icon:TEAM_ICONS.operator}]:[]),
      ];
      const action=await choose('Weekly Standings',body,buttons);
      if(action==='operatorHeld'){await attempt(operatorHeldStandings);continue;}
      if(action!=='teams'&&action!=='frozen'&&action!=='players')return;
      await attempt(()=>standingsList(action));
    }
  };
  const titles=async()=>{
    const now=Date.now(),earned=state.weekly.titles(owner,now),shown=earned.length?state.weekly.selectedTitle(owner,now):undefined;
    const choice=await choose('Choose Earned Title',earned.length?[`${plural(earned.length,'title')} earned · showing ${shown??'none'}`,'Shown above your name with any team tag until the next weekly cutoff.']:
      ['No current weekly titles. Earn a crown or finish at the top of an individual standing.'],
      [...earned.map(title=>({id:'title:'+title,label:title,detail:title===shown?'Shown now':undefined,icon:titleIcon(title)})),{id:'hide',label:'Hide title',icon:TEAM_ICONS.decline}]);
    if(!choice)return;
    const title=earned.find(value=>'title:'+value===choice);if(choice!=='hide'&&!title)return;
    state.weekly.chooseTitle(owner,title??'',state.gateway.nextSequence(`title_choice:${owner}`),Date.now());
    done(title?`Showing title: ${title}.`:'Title hidden.');
  };

  // ── Hunting Cache (custody paths unchanged: revision, role and native checks before changeMenuInventory) ──
  const cacheDetail=async(id:string)=>{
    while(true){
      const record:HuntingCacheRecord=caches.record(id);
      if(record.format){
        if(!['PENDING','INTENT','HELD'].includes(record.status)||!caches.canCollect(record,owner))return;
        const size=record.members.length;
        const choice=await choose('Team Hunting Cache',[`${clean(record.teamName)} · ${record.weekKey} · ${plural(size,'winner')}`,
          chestCacheContents(size,awardedCacheChestContents(record)),'One inventory slot. Use the cache inside the team base to place a chest.'],
          [{id:'collect',label:'Collect Hunting Cache',role:'primary',icon:TEAM_ICONS.cache}]);
        if(choice!=='collect')return;
        if(!await confirm('Collect Hunting Cache',['One cache item for the whole team.','Inventory: 1 free slot · use it inside the team base.','The first successful collection uses this award.'],'Collect item'))continue;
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
      if(record.status==='DELIVERED')return;
      const whole=wholeCacheContents();
      const labels:MenuButton[]=[...(record.recipient===owner?[{id:'collect',label:'Collect whole cache',role:'primary' as const,icon:TEAM_ICONS.cache}]:[]),
        ...(record.leader===owner?[{id:'assign',label:'Choose snapshot collector',icon:TEAM_ICONS.player}]:[])];
      const choice=await choose('Team Hunting Cache',[`${clean(record.teamName)} · week ${record.weekKey}`,`Collector: ${name(record.recipient)} · needs ${whole.slots} empty slots`,
        `${whole.text} Potions last ${cachePotionMinutes()} minutes.`,'Claims never expire.'],labels);
      if(!choice)return;
      if(record.recipient===owner&&choice==='collect'){
        if(!await confirm('Collect Hunting Cache',['Collect the whole prize into your inventory.',`Keep ${whole.slots} slots empty until delivery finishes.`],'Collect cache'))continue;
        const current=caches.record(record.id);if(current.revision!==record.revision||current.recipient!==owner)throw Error('The cache changed. Reopen its details.');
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
        player.sendMessage(status==='DELIVERED'?'§a[Cache] Complete hunting cache collected.':status==='PENDING'?`§e[Cache] Keep ${whole.slots} inventory slots empty, then collect again.`:'§e[Cache] Delivery is held for review. Do not attempt to replace missing items.');
        return;
      }
      if(choice!=='assign')continue;
      if(record.leader!==owner)throw Error('Only the winning snapshot leader can change the collector. Ask an operator if that leader is unavailable.');
      const target=await pick('Choose Cache Collector',record.members,id=>id,id=>({label:name(id),detail:id===record.recipient?'Current collector':undefined,icon:TEAM_ICONS.player}),
        ['Only members of the winning snapshot can collect this prize.']);
      if(!target)continue;
      if(!await confirm('Assign Collector',[`Assign this cache to ${name(target)}.`,`Current collector: ${name(record.recipient)}`],'Assign collector'))continue;
      const current=caches.record(record.id);if(current.revision!==record.revision||current.leader!==owner)throw Error('The cache or your role changed. Reopen its details.');
      caches.assign(owner,record.id,target,record.revision,Date.now());done(`${name(target)} now collects this cache.`);
    }
  };
  const cacheMenu=async()=>{
    let page=0,section=0;while(true){
      const inbox=caches.availablePage(owner,page),shown=inbox.records.slice(section*TEAMS_PAGE_SIZE,section*TEAMS_PAGE_SIZE+TEAMS_PAGE_SIZE);
      const buttons:MenuButton[]=shown.map(r=>({id:'cache:'+r.id,label:fitLabel(clean(r.teamName),r.weekKey),detail:r.status==='PENDING'?'Ready to collect':'Delivery held',icon:TEAM_ICONS.cache}));
      if(page>0||section>0)buttons.push({id:'previous',label:WORDS.previous,icon:'textures/ui/arrow_left'});
      if((section+1)*TEAMS_PAGE_SIZE<inbox.records.length||page+1<inbox.pages)buttons.push({id:'next',label:WORDS.next,icon:'textures/ui/arrow_right'});
      const selection=await choose('Saved Hunting Caches',inbox.records.length?[`${plural(inbox.records.length,'uncollected cache')}${inbox.pages>1?' on this page':''}`,'Each winning team receives one complete cache.']:['No uncollected caches on this page.'],buttons);
      if(selection==='previous'){if(section>0)section--;else{page--;section=Math.max(0,Math.ceil(caches.availablePage(owner,page).records.length/TEAMS_PAGE_SIZE)-1);}continue;}
      if(selection==='next'){if((section+1)*TEAMS_PAGE_SIZE<inbox.records.length)section++;else{page++;section=0;}continue;}
      const record=shown.find(row=>'cache:'+row.id===selection);if(!record)return;await attempt(()=>cacheDetail(record.id));
    }
  };
  const cacheHint=():string|undefined=>{
    try{const first=caches.availablePage(owner,0),ready=first.records.length;return ready?`${ready}${first.pages>1?'+':''} waiting`:first.pages>1?undefined:'None waiting';}catch{return undefined;}
  };
  const operatorCaches=async()=>{
    const authorize=()=>{guard();if(player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission is required to reassign a saved cache');};authorize();
    const input=await text('Cache Reassignment','Exact registered collector or snapshot leader name','Player name',64);authorize();if(!input)return;
    const accounts=[...state.platform.engine.getLedger().accounts.values()].filter(a=>a.displayName.toLowerCase()===input.toLowerCase());
    if(accounts.length!==1)throw Error('Use one unambiguous registered player name.');const account=accounts[0].accountId;let page=0,record:HuntingCacheRecord|undefined;
    while(!record){
      authorize();const inbox=caches.page(account,page),shown=await pick('Saved Player Caches',inbox.records,r=>r.id,r=>({label:fitLabel(clean(r.teamName),r.weekKey),detail:r.status.toLowerCase(),icon:TEAM_ICONS.cache}),
        [`Operator only · ${name(account)}`,'Select a saved award to inspect.']);
      authorize();if(shown){record=shown;break;}
      if(page+1>=inbox.pages)return;const next=await choose('Older Saved Awards',['More saved inbox pages are available.'],[{id:'next',label:'Next saved page',icon:'textures/ui/arrow_right'}]);authorize();if(next!=='next')return;page++;
    }
    const chosen:HuntingCacheRecord=record;
    if(chosen.status!=='PENDING')throw Error('An attempted or delivered cache cannot be reassigned. Inspect its existing delivery receipts.');
    const target=await pick('Choose New Collector',chosen.members,id=>id,id=>({label:name(id),detail:id===chosen.recipient?'Current collector':undefined,icon:TEAM_ICONS.player}),
      ['Only a member of this winning snapshot may receive the cache.']);authorize();if(!target)return;
    const reason=await text('Reassignment Reason','Short operator reason · saved with the award','Why the collector needs to change',200);authorize();if(!reason)return;
    if(!await confirm('Reassign Hunting Cache',[`Award: ${clean(chosen.teamName)} · ${chosen.weekKey}`,`Current: ${name(chosen.recipient)}`,`New: ${name(target)}`,`Reason: ${reason}`,'The reason is saved with the award.'],'Reassign cache'))return;
    authorize();caches.assign(owner,chosen.id,target,chosen.revision,Date.now(),{reason,assertAuthorized:authorize});player.sendMessage('§a[Cache] Collector reassigned to the selected winning snapshot member. The reason is saved.');
  };
  const rules=async()=>{await choose('Team rules',teamRuleLines(),[]);};

  // ── Home ──────────────────────────────────────────────────────────────────
  try{
    guard();if(start==='CACHES')await attempt(cacheMenu);else if(start==='STANDINGS')await attempt(standings);
    while(true){
      guard();const now=Date.now(),team=currentTeam(),notes=state.teams.member(owner).notices.length,role=roleIn(team),actions:Action[]=[];
      const locked=state.teams.isRosterLocked(now);
      const status=locked?(state.teams.rosterLockMessage(now)??'Roster locked until Saturday standings freeze is verified.'):'Changes may be unavailable during combat, arena participation or hunts.';
      let body:string[];
      if(!team){
        actions.push({id:'create',label:'Create a team',icon:TEAM_ICONS.team,run:create},
          {id:'invitations',label:`Invitations · ${state.teams.invitations(owner,now).length}`,icon:TEAM_ICONS.invite,run:invitations},
          {id:'browse',label:'Browse teams',icon:TEAM_ICONS.browse,run:browse},
          {id:'withdraw',label:'My applications',icon:TEAM_ICONS.applications,run:withdraw});
        body=[`No team yet · up to ${TEAM_RULES.maxMembers} members`,'Create a team, answer an invitation or browse teams.',status];
      }else{
        const leader=team.members.find(m=>m.role==='OWNER')!;
        if(state.teams.leadershipCandidate(team,now)===owner&&!isOnline(leader.accountId))
          actions.push({id:'leadership',label:'Claim leadership',detail:`Owner away ${TEAM_RULES.ownerAbsenceDays} days`,role:'primary',icon:TEAM_ICONS.leadership,
            run:async()=>{if(await changeLeader(team,owner))done('You are now the team owner.');}});
        const reclaimable=state.teams.reclaimableBases(owner,now);
        if(reclaimable.length)actions.push({id:'reclaim',label:'Reclaim a house for the team',detail:`${plural(reclaimable.length,'house')} · unclaims soon`,role:'primary',icon:TEAM_ICONS.base,run:reclaim});
        actions.push({id:'manage',label:'Team members',detail:'Roles and online status',icon:TEAM_ICONS.team,run:manage},
          {id:'chat',label:'Team chat',detail:'Current teammates only',icon:TEAM_ICONS.chat,run:chat});
        if(role==='OWNER'||role==='OFFICER')actions.push({id:'invite',label:'Invite player',detail:`Invitations last ${TEAM_RULES.responseDays} days`,icon:TEAM_ICONS.invite,run:invite},
          {id:'applications',label:`Applications · ${state.teams.applicants(team,now).length}`,detail:'Accept or decline',icon:TEAM_ICONS.applications,run:applications});
        const bases=state.teams.baseCount(team.id);
        body=[`${roleName(role)} · ${membersOf(team.members.length)}${bases!==undefined?` · ${bases} of ${TEAM_RULES.baseSlots} team bases`:''}`,status];
      }
      actions.push({id:'standings',label:'Weekly standings',detail:'Teams, frozen results, players',icon:TEAM_ICONS.standings,run:standings},
        {id:'titles',label:'Earned title',detail:'Show a weekly title',icon:TEAM_ICONS.title,run:titles},
        {id:'cacheMenu',label:'Saved hunting caches',detail:cacheHint(),icon:TEAM_ICONS.cache,run:cacheMenu},
        {id:'notices',label:`Team notices · ${notes}`,icon:TEAM_ICONS.notices,run:notices},
        {id:'profile',label:'My profile',icon:TEAM_ICONS.profile,run:()=>viewProfile({kind:'player',id:owner})},
        {id:'rules',label:'Team rules',icon:TEAM_ICONS.rules,run:rules});
      if(player.playerPermissionLevel===PlayerPermissionLevel.Operator){
        const heldCount=state.weekly.heldResults().length;
        actions.push({id:'operatorCaches',label:'Reassign saved cache',detail:'Operator only',icon:TEAM_ICONS.operator,run:operatorCaches},
          {id:'operatorCacheRecovery',label:'Recover cache token',detail:'Operator only · left team',icon:TEAM_ICONS.operator,run:()=>openCacheCustodyRecovery(player,state,valid)},
          {id:'operatorTransfer',label:'Transfer team ownership',detail:'Operator only',icon:TEAM_ICONS.operator,run:operatorTransfer},
          {id:'operatorHeld',label:'Recover held standings',detail:heldCount?`${plural(heldCount,'week')} held`:'None held',icon:TEAM_ICONS.operator,run:operatorHeldStandings});
      }
      if(team){
        const handover=role==='OWNER'&&team.members.length>1;
        actions.push({id:'departure',label:role==='OWNER'?(handover?'Transfer leadership':'Disband team'):'Leave team',
          detail:handover?'Required before you leave':'Review departure consequences',role:handover?'secondary':'destructive',icon:handover?TEAM_ICONS.leadership:TEAM_ICONS.team,run:()=>departure(team,role)});
      }
      const selected=await choose(team?tagged(team):'',body,actions.map(a=>({id:a.id,label:a.label,detail:a.detail,role:a.role,icon:a.icon})),{exit:'close'});
      const action=actions.find(row=>row.id===selected);if(!action)return;
      await attempt(action.run);
    }
  }catch(error){if(!(error instanceof MenuClosed)&&player.isValid)player.sendMessage(`§e[Teams] ${clean(String(error instanceof Error?error.message:error),220)}`);}
  finally{if(SessionManager.isCurrent(player,token))SessionManager.release(player);}
}
