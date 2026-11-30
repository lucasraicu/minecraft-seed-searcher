import {adoptSoloBases,baseTitle,teamNumber,type TeamBasePort} from './team_bases.js';
import {FinancialGateway, type FinancialDraft} from './financial_gateway.js';
import {eveningWindow} from './competitive_policy.js';

export type TeamRole='OWNER'|'OFFICER'|'MEMBER';
export interface TeamMember {accountId:string;role:TeamRole;joinedAt:number;}
export interface TeamRecord {
  version:1;id:string;name:string;tag:string;revision:number;createdAt:number;disbandedAt?:number;
  members:TeamMember[];applications:string[];applicationBases?:Record<string,number[]>;
}
export interface TeamNotice {id:string;message:string;createdAt:number;}
export interface TeamMembership {
  version:1;accountId:string;teamId?:string;joinedAt?:number;lastLeftAt?:number;
  invitations:string[];formerAllies:Array<{accountId:string;until:number}>;notices:TeamNotice[];
}
const DAY=86_400_000;
const recordKey=(id:string)=>`team:record:${id}`;
const memberKey=(id:string)=>`team:member:${id}`;
const copy=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
function id(value:string):void {if(!/^[-a-zA-Z0-9_:./]{1,160}$/.test(value))throw Error('Invalid team/account identity');}
function timestamp(value:number):void {if(!Number.isSafeInteger(value)||value<0||!Number.isSafeInteger(value+DAY))throw Error('Invalid team time');}
function display(value:string,max:number):string {
  const clean=value.trim();
  if(!clean||clean.length>max||/[\u0000-\u001f\u007f§\r\n]/.test(clean))throw Error('Invalid team name or tag');
  return clean;
}
export function validateTeam(value:TeamRecord):TeamRecord {
  if(!value||value.version!==1)throw Error('Invalid team version');
  id(value.id);timestamp(value.createdAt);
  if(display(value.name,32)!==value.name||display(value.tag,6)!==value.tag||!Number.isSafeInteger(value.revision)||value.revision<1||
    !Array.isArray(value.members)||value.members.length>4||!Array.isArray(value.applications)||value.applications.length>64||
    new Set(value.applications).size!==value.applications.length||new Set(value.members.map(m=>m.accountId)).size!==value.members.length)throw Error('Invalid team roster');
  for(const member of value.members){id(member.accountId);timestamp(member.joinedAt);if(!['OWNER','OFFICER','MEMBER'].includes(member.role)||member.joinedAt<value.createdAt)throw Error('Invalid team role');}
  value.applications.forEach(id);
  if(value.applicationBases!==undefined){
    if(!value.applicationBases||typeof value.applicationBases!=='object'||Array.isArray(value.applicationBases))throw Error('Invalid protected-base consent');
    for(const [applicant,serials] of Object.entries(value.applicationBases)){
      if(!value.applications.includes(applicant)||!Array.isArray(serials)||serials.some(serial=>!Number.isSafeInteger(serial)||serial<1)||new Set(serials).size!==serials.length)throw Error('Invalid protected-base consent');
    }
  }
  if(value.disbandedAt!==undefined){timestamp(value.disbandedAt);if(value.disbandedAt<value.createdAt||value.members.length||value.applications.length)throw Error('Invalid disbanded team');}
  else if(!value.members.length||value.members.filter(m=>m.role==='OWNER').length!==1)throw Error('Team needs one owner');
  return value;
}
function membership(value:TeamMembership|undefined,accountId:string):TeamMembership {
  id(accountId);
  const state=value??{version:1,accountId,invitations:[],formerAllies:[],notices:[]};
  if(state.version!==1||state.accountId!==accountId||!Array.isArray(state.invitations)||state.invitations.length>32||
    new Set(state.invitations).size!==state.invitations.length||!Array.isArray(state.formerAllies)||!Array.isArray(state.notices)||
    new Set(state.formerAllies.map(a=>a.accountId)).size!==state.formerAllies.length||new Set(state.notices.map(n=>n.id)).size!==state.notices.length)throw Error('Invalid membership record');
  state.invitations.forEach(id);
  if(state.teamId!==undefined){id(state.teamId);timestamp(state.joinedAt!);}
  else if(state.joinedAt!==undefined)throw Error('Membership has no team');
  if(state.lastLeftAt!==undefined)timestamp(state.lastLeftAt);
  for(const former of state.formerAllies){id(former.accountId);timestamp(former.until);if(former.accountId===accountId)throw Error('Invalid former teammate');}
  for(const notice of state.notices){id(notice.id);timestamp(notice.createdAt);if(typeof notice.message!=='string'||notice.message.length>180)throw Error('Invalid team notice');}
  return state;
}
function draftMembership(draft:FinancialDraft,account:string):TeamMembership {
  draft.account(account);return membership(draft.data<TeamMembership>(memberKey(account)),account);
}
function draftTeam(draft:FinancialDraft,teamId:string):TeamRecord {
  id(teamId);const value=draft.data<TeamRecord>(recordKey(teamId));
  if(!value)throw Error('Team does not exist');return validateTeam(value);
}
export {draftMembership as readTeamMembershipInDraft,draftTeam as readTeamInDraft};
/** Death capture may read the roster of a fenced combat-logout victim. This
 * grants no mutation or spending permission on that account. */
export function readTeamMembershipSnapshot(draft:FinancialDraft,account:string):TeamMembership {
  if(!draft.accounts.has(account))throw Error('Account not registered');
  return membership(draft.data<TeamMembership>(memberKey(account)),account);
}
function saveTeam(draft:FinancialDraft,team:TeamRecord):void {team.revision++;draft.state(recordKey(team.id),validateTeam(team));}
export function teamRosterLocked(now:number):boolean {
  timestamp(now);return eveningWindow(now).rosterLocked;
}

/** One roster in the existing financial root. Permission predicates use current
 * combat/arena/hunt state, never player names or client-supplied membership. */
export class TeamService<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>,private readonly canChange:(accountId:string)=>boolean,private readonly bases?:TeamBasePort) {}
  team(teamId:string):TeamRecord|undefined {
    id(teamId);const value=this.gateway.read<TeamRecord>(recordKey(teamId));return value?copy(validateTeam(value)):undefined;
  }
  member(accountId:string):TeamMembership {
    const state=membership(this.gateway.read<TeamMembership>(memberKey(accountId)),accountId);
    if(state.teamId){const team=this.team(state.teamId);if(!team||!team.members.some(m=>m.accountId===accountId))throw Error('Roster/membership mismatch');}
    return copy(state);
  }
  list():TeamRecord[] {
    // Only called by explicit browse/snapshot actions, never by a player tick.
    return [...this.gateway.engine.getLedger().publicHolds.keys()].filter(k=>k.startsWith('team:record:'))
      .map(k=>this.team(k.slice('team:record:'.length))!).filter(t=>t.disbandedAt===undefined);
  }
  soloBaseIds(account:string):number[] {
    if(!this.bases)return [];
    const name=this.gateway.engine.getAccount(account)?.displayName,native=this.bases.nativeOwner(account);
    return this.bases.plots().filter(p=>!p.team&&!this.gateway.read(`base:title:${p.serial}`)&&
      (p.owner==='name:'+name||p.owner==='id:'+native)).map(p=>p.serial);
  }
  shareExistingBases(actor:string,approved:number[],sequence:number,now:number):void {
    if(!this.bases||!approved.length)throw Error('No personal bases to share');
    this.transact(actor,sequence,now,{action:'shareBases',approved},draft=>{
      const team=this.actorTeam(draft,actor);
      adoptSoloBases(this.bases!,draft,team,actor,approved);
      return {shared:approved.length};
    });
  }
  sameTeam(a:string,b:string):boolean {
    const first=this.member(a).teamId;return !!first&&first===this.member(b).teamId;
  }
  formerTeammates(a:string,b:string,now:number):boolean {
    timestamp(now);return this.member(a).formerAllies.some(x=>x.accountId===b&&now<x.until)||this.member(b).formerAllies.some(x=>x.accountId===a&&now<x.until);
  }
  departurePreview(accountId:string):Readonly<{teamId:string;revision:number;warning:string}> {
    const state=this.member(accountId),team=state.teamId?this.team(state.teamId):undefined;
    if(!team)throw Error('You are not in a team');
    return {teamId:team.id,revision:team.revision,warning:'Leaving ends your access to the team bases and starts a 24-hour team-switch cooldown. You and your former teammates cannot earn kill credit from each other for 24 hours. Earned team points stay with the team.'};
  }
  private changeAllowed(accounts:readonly string[],now:number):void {
    if(teamRosterLocked(now))throw Error('Team roster is locked Saturday 21:45–midnight Chicago');
    for(const account of accounts)if(!this.canChange(account))throw Error('Finish combat, arena participation or conflicting hunts before changing teams');
  }
  private transact<T>(actor:string,sequence:number,now:number,body:Record<string,unknown>,transition:(draft:FinancialDraft)=>T):Readonly<T> {
    id(actor);timestamp(now);
    const changesLand=['create','join','remove','role','shareBases'].includes(String(body.action))||(body.action==='application'&&body.accept===true);
    if(changesLand)this.bases?.invalidate();
    try{return this.gateway.transact({issuer:`teams:${actor}`,sequence,now,body},draft=>{draft.account(actor);return transition(draft);});}finally{if(changesLand)this.bases?.publish();}
  }
  create(actor:string,name:string,tag:string,sequence:number,now:number,baseIds:number[]=[]):Readonly<{teamId:string}> {
    name=display(name,32);tag=display(tag,6);
    return this.transact(actor,sequence,now,{action:'create',name,tag,baseIds},draft=>{
      this.changeAllowed([actor],now);const m=draftMembership(draft,actor);this.joinAllowed(m,now);
      const directory=draft.data<{nextId:number}>('team:directory')??{nextId:1};
      if(!Number.isSafeInteger(directory.nextId)||directory.nextId<1||!Number.isSafeInteger(directory.nextId+1))throw Error('Invalid team directory');
      if(this.list().some(t=>t.name.toLowerCase()===name.toLowerCase()||t.tag.toLowerCase()===tag.toLowerCase()))throw Error('Team name or tag already used');
      const teamId=`team_${directory.nextId++}`;
      if(draft.hold(recordKey(teamId)))throw Error('Team identity already exists');
      const team:TeamRecord={version:1,id:teamId,name,tag,revision:1,createdAt:now,members:[{accountId:actor,role:'OWNER',joinedAt:now}],applications:[]};
      if(this.bases)adoptSoloBases(this.bases,draft,team,actor,baseIds);
      draft.state(recordKey(teamId),validateTeam(team));draft.state('team:directory',directory);
      m.teamId=teamId;m.joinedAt=now;m.invitations=[];draft.state(memberKey(actor),m);return {teamId};
    });
  }
  invite(actor:string,target:string,sequence:number,now:number):Readonly<{invited:boolean}> {
    id(target);return this.transact(actor,sequence,now,{action:'invite',target},draft=>{
      const team=this.actorTeam(draft,actor);this.officer(team,actor);
      if(team.members.length>=4)throw Error('Team already has four members');
      const m=draftMembership(draft,target);this.joinAllowed(m,now);
      if(!m.invitations.includes(team.id)){if(m.invitations.length>=32)throw Error('Recipient has too many pending invitations');m.invitations.push(team.id);}
      draft.state(memberKey(target),m);return {invited:true};
    });
  }
  apply(actor:string,teamId:string,sequence:number,now:number,baseIds:number[]=[]):Readonly<{applied:boolean}> {
    id(teamId);return this.transact(actor,sequence,now,{action:'apply',teamId,baseIds},draft=>{
      this.joinAllowed(draftMembership(draft,actor),now);const team=draftTeam(draft,teamId);
      if(team.disbandedAt!==undefined||team.members.length>=4)throw Error('Team is closed or full');
      if(!team.applications.includes(actor)){if(team.applications.length>=64)throw Error('Team applications are full');team.applications.push(actor);}
      if(this.bases){if(JSON.stringify(baseIds)!==JSON.stringify(this.soloBaseIds(actor)))throw Error('Your protected land changed. Review the application again.');team.applicationBases={...team.applicationBases,[actor]:baseIds};}
      saveTeam(draft,team);
      return {applied:true};
    });
  }
  join(actor:string,teamId:string,sequence:number,now:number,baseIds:number[]=[]):Readonly<{joined:boolean}> {
    id(teamId);return this.transact(actor,sequence,now,{action:'join',teamId,baseIds},draft=>{
      const m=draftMembership(draft,actor);if(!m.invitations.includes(teamId))throw Error('Team invitation required');
      this.addMember(draft,draftTeam(draft,teamId),m,now,baseIds);return {joined:true};
    });
  }
  decideApplication(actor:string,target:string,accept:boolean,sequence:number,now:number):Readonly<{accepted:boolean}> {
    id(target);return this.transact(actor,sequence,now,{action:'application',target,accept},draft=>{
      const team=this.actorTeam(draft,actor);this.officer(team,actor);
      if(!team.applications.includes(target))throw Error('Application is no longer pending');
      if(accept)this.addMember(draft,team,draftMembership(draft,target),now,team.applicationBases?.[target]??[]);
      else {if(team.applicationBases)delete team.applicationBases[target];team.applications=team.applications.filter(a=>a!==target);saveTeam(draft,team);}
      return {accepted:accept};
    });
  }
  private joinAllowed(m:TeamMembership,now:number):void {
    if(m.teamId)throw Error('Already in a team');
    if(m.lastLeftAt!==undefined&&now<m.lastLeftAt+DAY)throw Error('Wait 24 hours after leaving before joining another team');
  }
  private addMember(draft:FinancialDraft,team:TeamRecord,m:TeamMembership,now:number,baseIds:number[]):void {
    this.changeAllowed([m.accountId,...team.members.map(x=>x.accountId)],now);this.joinAllowed(m,now);
    if(team.disbandedAt!==undefined||team.members.length>=4)throw Error('Team is closed or full');
    if(this.bases)adoptSoloBases(this.bases,draft,team,m.accountId,baseIds);
    if(team.applicationBases)delete team.applicationBases[m.accountId];
    team.members.push({accountId:m.accountId,role:'MEMBER',joinedAt:now});team.applications=team.applications.filter(a=>a!==m.accountId);saveTeam(draft,team);
    m.teamId=team.id;m.joinedAt=now;m.invitations=[];draft.state(memberKey(m.accountId),m);
  }
  private actorTeam(draft:FinancialDraft,actor:string):TeamRecord {
    const m=draftMembership(draft,actor);if(!m.teamId)throw Error('You are not in a team');
    const team=draftTeam(draft,m.teamId);if(!team.members.some(x=>x.accountId===actor))throw Error('Roster/membership mismatch');return team;
  }
  private officer(team:TeamRecord,actor:string):TeamRole {
    const role=team.members.find(m=>m.accountId===actor)?.role;
    if(!role||role==='MEMBER')throw Error('Team officer permission required');return role;
  }
  setRole(actor:string,target:string,role:'OFFICER'|'MEMBER'|'OWNER',expectedRevision:number,sequence:number,now:number):Readonly<{changed:boolean}> {
    id(target);if(!['OFFICER','MEMBER','OWNER'].includes(role))throw Error('Invalid role');
    return this.transact(actor,sequence,now,{action:'role',target,role,expectedRevision},draft=>{
      const team=this.actorTeam(draft,actor);if(this.officer(team,actor)!=='OWNER')throw Error('Team owner permission required');
      this.changeAllowed(team.members.map(m=>m.accountId),now);
      if(team.revision!==expectedRevision)throw Error('Team roster changed; reopen management');
      const member=team.members.find(m=>m.accountId===target);
      if(!member||target===actor)throw Error('Choose another current member');
      if(role==='OWNER')team.members.find(m=>m.accountId===actor)!.role='OFFICER';
      member.role=role;saveTeam(draft,team);return {changed:true};
    });
  }
  leave(actor:string,expectedRevision:number,confirmed:boolean,sequence:number,now:number):Readonly<{left:boolean}> {
    return this.remove(actor,actor,expectedRevision,confirmed,sequence,now);
  }
  kick(actor:string,target:string,expectedRevision:number,sequence:number,now:number):Readonly<{left:boolean}> {
    id(target);if(actor===target)throw Error('Use confirmed Leave Team');return this.remove(actor,target,expectedRevision,true,sequence,now);
  }
  private remove(actor:string,target:string,expectedRevision:number,confirmed:boolean,sequence:number,now:number):Readonly<{left:boolean}> {
    return this.transact(actor,sequence,now,{action:'remove',target,expectedRevision,confirmed},draft=>{
      const team=this.actorTeam(draft,actor),member=team.members.find(m=>m.accountId===target);
      if(!confirmed)throw Error('Confirm the team-departure warning first');
      if(!member||team.revision!==expectedRevision)throw Error('Team roster changed; review departure again');
      this.changeAllowed(team.members.map(m=>m.accountId),now);
      if(actor!==target){const role=this.officer(team,actor);if(member.role==='OWNER'||(role==='OFFICER'&&member.role!=='MEMBER'))throw Error('Cannot remove that team role');}
      if(member.role==='OWNER'&&team.members.length>1)throw Error('Transfer leadership before leaving');
      this.bases?.assertChestClosed(target);
      if(team.members.length===1&&this.bases?.plots().some(p=>baseTitle(draft,p)===teamNumber(team.id)))throw Error('Release the team bases in My Claims before disbanding. They remain protected until you confirm.');
      for(const current of team.members) {
        const m=draftMembership(draft,current.accountId);
        if(m.teamId!==team.id)throw Error('Roster/membership mismatch');
        m.formerAllies=m.formerAllies.filter(a=>now<a.until);
        const excluded=current.accountId===target?team.members.filter(x=>x.accountId!==target).map(x=>x.accountId):[target];
        for(const accountId of excluded){const previous=m.formerAllies.find(a=>a.accountId===accountId);if(previous)previous.until=Math.max(previous.until,now+DAY);else m.formerAllies.push({accountId,until:now+DAY});}
        m.notices.push({id:`${team.id}:${team.revision}:${target}`,message:`${draft.account(target).displayName.slice(0,64)} left ${team.name}. No mutual kill credit for 24 hours.`,createdAt:now});
        if(current.accountId===target){delete m.teamId;delete m.joinedAt;m.lastLeftAt=now;m.invitations=[];}
        draft.state(memberKey(current.accountId),m);
      }
      team.members=team.members.filter(m=>m.accountId!==target);
      if(!team.members.length){team.disbandedAt=now;team.applications=[];delete team.applicationBases;}
      saveTeam(draft,team);return {left:true};
    });
  }
  acknowledgeNotices(actor:string,noticeIds:readonly string[],sequence:number,now:number):Readonly<{remaining:number}> {
    if(noticeIds.length>16)throw Error('Acknowledge at most sixteen notices at once');noticeIds.forEach(id);
    return this.transact(actor,sequence,now,{action:'notices',noticeIds},draft=>{
      const m=draftMembership(draft,actor);m.notices=m.notices.filter(n=>!noticeIds.includes(n.id));draft.state(memberKey(actor),m);return {remaining:m.notices.length};
    });
  }
}
