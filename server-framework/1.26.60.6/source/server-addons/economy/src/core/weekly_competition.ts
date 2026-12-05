import {readWeeklyFees,weeklyWealthShare} from './weekly_fees.js';
import {FinancialGateway,ROYAL_FREE_HOLD,type FinancialDraft} from './financial_gateway.js';
import {readTeamMembershipSnapshot as readTeamMembershipInDraft,readTeamInDraft,type TeamRecord} from './teams.js';
import {firstCompetitionSunday,competitionWeek,eveningWindow} from './competitive_policy.js';
import {parseDateKey,chicagoCivilToUtcEpoch} from './lottery_schedule.js';
import {checkedCoinSum,checkedCoins,validatePublicHold,type PublicHoldRecord} from './financial_state.js';
import type {Ledger} from './ledger.js';
import {queueHuntingCache} from './weekly_cache.js';
const LAUNCH='competition:launch',HOUR=3600000;
export interface CompetitionLaunch {version:1;configuredBy:string;activatedAt:number;firstWeekStartAt:number;}
export interface EligibleDeathInput {victim:string;killer?:string;lifeSequence:number;now:number;serverVerified:boolean;wilderness:boolean;testDeath?:boolean;}
export interface KillCredit {
  eligible:boolean;reason?:'NOT_LAUNCHED'|'UNVERIFIED'|'ARENA_OR_OTHER_ZONE'|'TEST_DEATH'|'NO_OPPONENT'|'SAME_TEAM'|'FORMER_TEAMMATE'|'PEACE'|'RECENT_VICTIM';
  until?:number;teamId?:string;weekKey?:string;teamPoint:boolean;
}
interface CreditWindow {version:1;victim:string;lastAt:number;entries:Array<{attacker:string;group:string;until:number}>;}
export interface WeeklyScore {version:1;weekKey:string;subjectId:string;kills:number;scorers:string[];}
/** Structurally shared with the existing verified wealth ranking adapter. */
export interface CompetitionWealthEntry {accountId:string;displayName:string;totalWealth:number;availableCoins:number;pendingCoins:number;holdCoins:number;}
export interface FrozenTeam {
  version:1;weekKey:string;teamId:string;name:string;tag:string;leader:string;
  members:Array<{accountId:string;displayName:string}>;wealth:number;kills:number;scorers:string[];
}
export interface WeeklyResult {
  version:1;weekKey:string;cutoffAt:number;recordedAt:number;status:'FROZEN'|'HELD';reason?:string;
  teamIds:string[];wealthWinners:string[];wildernessWinners:string[];topMerchants:string[];topHunters:string[];
  wealthReward?:{due:number;paid:number;shortfall:number};
  charterStatus:'NONE'|'PENDING'|'FUNDED'|'EXPIRED';charterExpiresAt:number;
}
export const WEEKLY_TITLES=['Merchant Champion','Wilderness Champion','Top Merchant','Top Hunter'] as const;
export type WeeklyTitle=typeof WEEKLY_TITLES[number];
interface TitleGrant {version:1;weekKey:string;expiresAt:number;titles:WeeklyTitle[];}
const resultKey=(week:string)=>`competition:result:${week}`;
const snapshotKey=(week:string,teamId:string)=>`competition:snapshot:${week}:${teamId}`;
const charterKey=(week:string,teamId:string)=>`competition:charter:${week}:${teamId}`;
const beneficiaryKey=(account:string)=>`competition:charter_for:${account}`;
export interface MerchantCharter {
  version:1;weekKey:string;teamId:string;activatedAt:number;expiresAt:number;status:'ACTIVE'|'EXPIRED';
  beneficiaries:string[];spentCoins:number;halfCarry:Array<{accountId:string;half:0|1}>;
}
function holdData<T>(hold:PublicHoldRecord|undefined):T|undefined {
  if(!hold)return;validatePublicHold(hold);return hold.payload?JSON.parse(hold.payload).data as T:undefined;
}
function validateCharter(value:MerchantCharter,coins:number):MerchantCharter {
  const week=weekFromKey(value?.weekKey);
  if(!value||value.version!==1||!value.teamId||!['ACTIVE','EXPIRED'].includes(value.status)||!Number.isSafeInteger(value.activatedAt)||value.activatedAt<week.cutoffAt||
    value.expiresAt!==competitionWeek(week.nextStartAt).cutoffAt||value.activatedAt>=value.expiresAt||!Number.isSafeInteger(value.spentCoins)||value.spentCoins<0||value.spentCoins>20||
    coins!==(value.status==='ACTIVE'?20-value.spentCoins:0)||!Array.isArray(value.beneficiaries)||value.beneficiaries.length<1||value.beneficiaries.length>4||new Set(value.beneficiaries).size!==value.beneficiaries.length||
    value.beneficiaries.some(id=>typeof id!=='string'||!id)||!Array.isArray(value.halfCarry)||value.halfCarry.length>4||new Set(value.halfCarry.map(c=>c.accountId)).size!==value.halfCarry.length||
    value.halfCarry.some(c=>!value.beneficiaries.includes(c.accountId)||![0,1].includes(c.half)))throw Error('Invalid reserved Merchant Charter');
  return value;
}
/** Native checkout reads the winning membership saved at cutoff, including members who later leave. */
export function sellerTaxExempt(ledger:Ledger,account:string,now:number):boolean{
  const right=holdData<{week:string;start:number;end:number}>(ledger.publicHolds.get('competition:tax_free:'+account));
  if(!right)return false;
  const week=weekFromKey(right.week);
  if(right.start!==week.cutoffAt||right.end!==competitionWeek(week.nextStartAt).cutoffAt)throw Error('Invalid Wealth Crown tax exemption');
  return now>=right.start&&now<right.end;
}
export interface CharterRebatePlan {coins:number;holdId?:string;revision?:number;next?:MerchantCharter;}
/** Bounded lookup of the seller's own winning-snapshot entitlement. Tax itself
 * and its normal routing remain unchanged. No scan of historical awards. */
export function planCharterRebate(ledger:Ledger,seller:string,taxCoins:number,now:number):CharterRebatePlan {
  checkedCoins(taxCoins,'actual sale tax');checkedCoins(now,'Charter sale time');
  const pointer=holdData<{charterId:string}>(ledger.publicHolds.get(beneficiaryKey(seller)));
  if(!pointer)return {coins:0};if(typeof pointer.charterId!=='string')throw Error('Invalid Charter beneficiary pointer');
  const hold=ledger.publicHolds.get(pointer.charterId),raw=holdData<MerchantCharter>(hold);
  if(!hold||hold.kind!=='ROYAL_TREASURY'||!raw)throw Error('Charter backing is unavailable');
  const charter=validateCharter(raw,hold.coins);
  if(pointer.charterId!==charterKey(charter.weekKey,charter.teamId)||!charter.beneficiaries.includes(seller))throw Error('Charter beneficiary identity changed');
  if(charter.status!=='ACTIVE'||now<charter.activatedAt||now>=charter.expiresAt||!hold.coins||!taxCoins)return {coins:0};
  const entry=charter.halfCarry.find(c=>c.accountId===seller),half=entry?.half??0,total=checkedCoinSum([taxCoins,half],'Charter half-tax carry');
  const coins=Math.min(hold.coins,Math.floor(total/2));
  if(entry)entry.half=total%2 as 0|1;else charter.halfCarry.push({accountId:seller,half:total%2 as 0|1});
  charter.spentCoins+=coins;
  return {coins,holdId:hold.holdId,revision:hold.revision,next:charter};
}
export function applyCharterRebate(ledger:Ledger,plan:CharterRebatePlan):void {
  if(!plan.holdId)return;
  const hold=ledger.publicHolds.get(plan.holdId);
  if(!hold||hold.kind!=='ROYAL_TREASURY'||hold.revision!==plan.revision||!plan.next||hold.coins<plan.coins)throw Error('Charter budget changed before completed sale');
  validateCharter(plan.next,hold.coins-plan.coins);hold.coins-=plan.coins;hold.revision++;
  hold.payload=JSON.stringify({version:1,data:plan.next});ledger.monetary.publicHeldCoins-=plan.coins;validatePublicHold(hold);
}
export function weekFromKey(weekKey:string):ReturnType<typeof competitionWeek> {
  const date=parseDateKey(weekKey),week=competitionWeek(chicagoCivilToUtcEpoch(date.year,date.month,date.day,0,0).epochMs);
  if(week.weekKey!==weekKey)throw Error('Competition week must start on Sunday');return week;
}
function validateResult(value:WeeklyResult,weekKey:string):WeeklyResult {
  const week=weekFromKey(weekKey);
  if(!value||value.version!==1||value.weekKey!==weekKey||value.cutoffAt!==week.cutoffAt||value.charterExpiresAt!==competitionWeek(week.nextStartAt).cutoffAt||
    !Number.isSafeInteger(value.recordedAt)||value.recordedAt<week.cutoffAt||!['FROZEN','HELD'].includes(value.status)||
    !['NONE','PENDING','FUNDED','EXPIRED'].includes(value.charterStatus))throw Error('Invalid weekly cutoff result');
  for(const ids of [value.teamIds,value.wealthWinners,value.wildernessWinners,value.topMerchants,value.topHunters]){
    if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!id))throw Error('Invalid weekly winner directory');
  }
  if([...value.wealthWinners,...value.wildernessWinners].some(id=>!value.teamIds.includes(id))||
    (value.status==='HELD'&&(!value.reason||value.teamIds.length||value.wealthWinners.length||value.wildernessWinners.length||value.topMerchants.length||value.topHunters.length||value.charterStatus!=='NONE'))||
    (value.status==='FROZEN'&&((value.wealthWinners.length===0)!==(value.charterStatus==='NONE'))))throw Error('Invalid weekly result entitlement');
  if(value.wealthReward){
    const reward=value.wealthReward;
    for(const n of [reward.due,reward.paid,reward.shortfall])checkedCoins(n,'wealth reward');
    if(reward.due!==checkedCoinSum([reward.paid,reward.shortfall],'wealth reward')||!value.wealthWinners.length||value.status!=='FROZEN')throw Error('Invalid Wealth Crown reward');
  }
  return value;
}
function best<T>(entries:readonly T[],value:(entry:T)=>number,id:(entry:T)=>string):string[]{
  const max=entries.reduce((highest,entry)=>Math.max(highest,value(entry)),0);
  return max>0?entries.filter(entry=>value(entry)===max).map(id).sort():[];
}
const scoreKey=(kind:'team'|'player',week:string,subject:string)=>`competition:${kind}:${week}:${subject}`;
function validLaunch(value:CompetitionLaunch|undefined):CompetitionLaunch|undefined {
  if(!value)return;
  if(value.version!==1||typeof value.configuredBy!=='string'||!value.configuredBy||!Number.isSafeInteger(value.activatedAt)||value.activatedAt<0||value.firstWeekStartAt!==firstCompetitionSunday(value.activatedAt))throw Error('Invalid competition launch checkpoint');
  return value;
}
function score(value:WeeklyScore|undefined,weekKey:string,subjectId:string,team:boolean):WeeklyScore {
  parseDateKey(weekKey);
  const record=value??{version:1,weekKey,subjectId,kills:0,scorers:[]};
  if(record.version!==1||record.weekKey!==weekKey||record.subjectId!==subjectId||!Number.isSafeInteger(record.kills)||record.kills<0||
    !Array.isArray(record.scorers)||record.scorers.length>(team?4:1)||new Set(record.scorers).size!==record.scorers.length||
    record.scorers.some(id=>typeof id!=='string'||!id||(!team&&id!==subjectId))||record.scorers.length>record.kills||(record.kills>0&&record.scorers.length===0))throw Error('Invalid weekly score');
  return record;
}
function bump(record:WeeklyScore,attacker:string,team:boolean):boolean {
  if(!record.scorers.includes(attacker)){
    if(team&&record.scorers.length===4)return false;
    record.scorers.push(attacker);
  }
  if(!Number.isSafeInteger(record.kills+1))throw Error('Weekly kill count overflow');record.kills++;return true;
}
function roster(draft:FinancialDraft,accountId:string):TeamRecord|undefined {
  const member=readTeamMembershipInDraft(draft,accountId);if(!member.teamId)return;
  const team=readTeamInDraft(draft,member.teamId);
  if(!team.members.some(m=>m.accountId===accountId))throw Error('Roster/membership mismatch at death capture');return team;
}

/** Weekly scoring shares the death-capture financial draft. It does not listen
 * to damage/death independently and cannot issue bounty payments. */
export class WeeklyCompetition<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>) {}
  launch():CompetitionLaunch|undefined {return validLaunch(this.gateway.read<CompetitionLaunch>(LAUNCH));}
  activate(operator:string,now:number,assertAuthorized:()=>void):CompetitionLaunch {
    assertAuthorized();const existing=this.launch();if(existing)return existing;
    const result=this.gateway.transact({issuer:'competition_activation',sequence:1,body:{operator},now},draft=>{
      assertAuthorized();draft.account(operator);
      const launch:CompetitionLaunch={version:1,configuredBy:operator,activatedAt:now,firstWeekStartAt:firstCompetitionSunday(now)};
      draft.state(LAUNCH,launch);return launch;
    });return {...result};
  }
  teamScore(weekKey:string,teamId:string):WeeklyScore {return score(this.gateway.read<WeeklyScore>(scoreKey('team',weekKey,teamId)),weekKey,teamId,true);}
  playerScore(weekKey:string,accountId:string):WeeklyScore {return score(this.gateway.read<WeeklyScore>(scoreKey('player',weekKey,accountId)),weekKey,accountId,false);}
  /** Sum recorded weekly credits when the standings are opened. Historical
   * scores retain their original team, including after a roster change. */
  killStandings(weekKey:string):{players:Map<string,{weekly:number;allTime:number}>;teams:Map<string,{weekly:number;allTime:number}>} {
    const players=new Map<string,{weekly:number;allTime:number}>(), teams=new Map<string,{weekly:number;allTime:number}>();
    for(const key of this.gateway.engine.getLedger().publicHolds.keys()){
      const match=/^competition:(team|player):(\d{4}-\d{2}-\d{2}|outside):(.*)$/.exec(key);
      if(!match)continue;
      const [,kind,week,subject]=match, table=kind==='team'?teams:players;
      const kills=week==='outside'?this.gateway.read<{kills:number}>(key)?.kills:score(this.gateway.read<WeeklyScore>(key),week,subject,kind==='team').kills;
      if(kills===undefined)throw Error('Missing saved kill score');
      const row=table.get(subject)??{weekly:0,allTime:0};
      row.allTime=checkedCoinSum([row.allTime,kills],'recorded kill total');
      if(week===weekKey)row.weekly=kills;
      table.set(subject,row);
    }
    return {players,teams};
  }
  result(weekKey:string):WeeklyResult|undefined {
    const result=this.gateway.read<WeeklyResult>(resultKey(weekKey));return result?validateResult(result,weekKey):undefined;
  }
  latestResult():WeeklyResult|undefined {
    const latest=this.gateway.read<{weekKey:string}>('competition:latest');return latest?this.result(latest.weekKey):undefined;
  }
  titles(account:string,now:number):readonly WeeklyTitle[] {
    checkedCoins(now,'title observation time');const grant=this.gateway.read<TitleGrant>(`competition:titles:${account}`);if(!grant)return [];
    const week=weekFromKey(grant.weekKey);
    if(grant.version!==1||grant.expiresAt!==competitionWeek(week.nextStartAt).cutoffAt||!Array.isArray(grant.titles)||new Set(grant.titles).size!==grant.titles.length||
      grant.titles.some(title=>!WEEKLY_TITLES.includes(title)))throw Error('Invalid weekly title grant');
    return now>=week.cutoffAt&&now<grant.expiresAt?[...grant.titles]:[];
  }
  selectedTitle(account:string,now:number):WeeklyTitle|undefined {
    const owned=this.titles(account,now),choice=this.gateway.read<{title:WeeklyTitle|''}>(`competition:title_choice:${account}`);
    if(choice&&(choice.title!==''&&!WEEKLY_TITLES.includes(choice.title)))throw Error('Invalid selected title');
    return choice?owned.find(title=>title===choice.title):owned[0];
  }
  chooseTitle(account:string,title:WeeklyTitle|'',sequence:number,now:number):void {
    if(title!==''&&!this.titles(account,now).includes(title))throw Error('Choose a currently earned weekly title');
    this.gateway.transact({issuer:`title_choice:${account}`,sequence,body:{title},now},draft=>{
      draft.account(account);if(title!==''&&!this.titles(account,now).includes(title))throw Error('Weekly title expired before confirmation');
      draft.state(`competition:title_choice:${account}`,{title});return {selected:true};
    });
  }
  /** Called after due cash settlement/refill. All tied budgets move together;
   * no account receives an automatic20coin grant. */
  fundCharters(now:number):boolean {
    checkedCoins(now,'Charter funding time');const result=this.latestResult();
    if(!result||result.status!=='FROZEN'||result.charterStatus!=='PENDING')return false;
    if(now>=result.charterExpiresAt){this.expireCharters(now);return false;}
    const needed=checkedCoinSum(result.wealthWinners.map(()=>20),'all tied Charter budgets');
    if((this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins??0)<needed)return false;
    const issuer=`charter_funding:${result.weekKey}`;
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{weekKey:result.weekKey},now},draft=>{
      const saved=validateResult(draft.data<WeeklyResult>(resultKey(result.weekKey))!,result.weekKey);
      if(saved.charterStatus!=='PENDING'||now>=saved.charterExpiresAt)throw Error('Charter period changed before funding');
      if((draft.hold(ROYAL_FREE_HOLD)?.coins??0)<needed)throw Error('Full tied Charter backing is unavailable');
      for(const teamId of saved.wealthWinners){
        const snapshot=draft.data<FrozenTeam>(snapshotKey(saved.weekKey,teamId));if(!snapshot||snapshot.teamId!==teamId||snapshot.weekKey!==saved.weekKey)throw Error('Winning snapshot is unavailable');
        const key=charterKey(saved.weekKey,teamId),charter:MerchantCharter={version:1,weekKey:saved.weekKey,teamId,activatedAt:now,expiresAt:saved.charterExpiresAt,status:'ACTIVE',
          beneficiaries:snapshot.members.map(m=>m.accountId),spentCoins:0,halfCarry:[]};
        if(draft.hold(key))throw Error('Charter was already reserved');
        draft.move(ROYAL_FREE_HOLD,key,'ROYAL_TREASURY',20);draft.put(key,'ROYAL_TREASURY',20,validateCharter(charter,20));
        for(const account of charter.beneficiaries)draft.state(beneficiaryKey(account),{charterId:key});
      }
      saved.charterStatus='FUNDED';draft.state(resultKey(saved.weekKey),saved);return true;
    });
  }
  expireCharters(now:number):void {
    checkedCoins(now,'Charter expiry time');const result=this.latestResult();
    if(!result||result.status!=='FROZEN'||!['PENDING','FUNDED'].includes(result.charterStatus)||now<result.charterExpiresAt)return;
    const issuer=`charter_expiry:${result.weekKey}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{weekKey:result.weekKey},now},draft=>{
      const saved=validateResult(draft.data<WeeklyResult>(resultKey(result.weekKey))!,result.weekKey);
      this.expireChartersInDraft(draft,saved,now);return {expired:true};
    });
  }
  private expireChartersInDraft(draft:FinancialDraft,saved:WeeklyResult,now:number):void {
    if(now<saved.charterExpiresAt||!['PENDING','FUNDED'].includes(saved.charterStatus))return;
    if(saved.charterStatus==='FUNDED'&&!saved.wealthReward)for(const teamId of saved.wealthWinners){
        const key=charterKey(saved.weekKey,teamId),hold=draft.hold(key),raw=draft.data<MerchantCharter>(key);
        if(!hold||!raw)throw Error('Expired Charter backing missing');const charter=validateCharter(raw,hold.coins);
        if(hold.coins)draft.move(key,ROYAL_FREE_HOLD,'ROYAL_TREASURY',hold.coins);
        charter.status='EXPIRED';draft.put(key,'ROYAL_TREASURY',0,charter);
      }
    saved.charterStatus='EXPIRED';draft.state(resultKey(saved.weekKey),saved);
  }
  private expirePreviousCharters(draft:FinancialDraft,now:number):void {
    const previous=draft.data<{weekKey:string}>('competition:latest');if(!previous)return;
    const result=validateResult(draft.data<WeeklyResult>(resultKey(previous.weekKey))!,previous.weekKey);
    this.expireChartersInDraft(draft,result,now);
  }
  teamSnapshot(weekKey:string,teamId:string):FrozenTeam|undefined {
    weekFromKey(weekKey);const team=this.gateway.read<FrozenTeam>(snapshotKey(weekKey,teamId));
    if(team&&(team.version!==1||team.weekKey!==weekKey||team.teamId!==teamId||!Array.isArray(team.members)||team.members.length<1||team.members.length>4||
      new Set(team.members.map(m=>m.accountId)).size!==team.members.length||!team.members.some(m=>m.accountId===team.leader)||
      !Number.isSafeInteger(team.wealth)||team.wealth<0||!Number.isSafeInteger(team.kills)||team.kills<0))throw Error('Invalid frozen winning roster');
    return team;
  }
  holdCutoff(draft:FinancialDraft,weekKey:string,now:number,reason:string):WeeklyResult {
    const existing=draft.data<WeeklyResult>(resultKey(weekKey));if(existing)return validateResult(existing,weekKey);
    const week=weekFromKey(weekKey);
    if(typeof reason!=='string'||!reason||reason.length>300)throw Error('Invalid weekly review reason');
    const held:WeeklyResult={version:1,weekKey,cutoffAt:week.cutoffAt,recordedAt:now,status:'HELD',reason,teamIds:[],wealthWinners:[],wildernessWinners:[],
      topMerchants:[],topHunters:[],charterStatus:'NONE',charterExpiresAt:competitionWeek(week.nextStartAt).cutoffAt};
    this.expirePreviousCharters(draft,now);draft.state(resultKey(weekKey),validateResult(held,weekKey));draft.state('competition:latest',{weekKey});return held;
  }
  /** Invoked only by the shared cutoff guard, before any due wallet payment.
   * Wealth must come from the existing verified all-account ranking adapter. */
  freezeCutoff(draft:FinancialDraft,weekKey:string,now:number,wealth:readonly CompetitionWealthEntry[]):WeeklyResult {
    const existing=draft.data<WeeklyResult>(resultKey(weekKey));if(existing)return validateResult(existing,weekKey);
    const week=weekFromKey(weekKey),launch=validLaunch(draft.data<CompetitionLaunch>(LAUNCH));
    if(!launch||week.startAt<launch.firstWeekStartAt||now<week.cutoffAt)throw Error('Competition week is not due');
    for(const id of draft.holds.keys())if(id.startsWith('combat:disconnect:')){
      const departure=draft.data<{counter?:object;departedAt:number;safety?:{status:string}}>(id);
      if(departure?.counter&&departure.departedAt>=week.startAt&&departure.departedAt<week.cutoffAt&&departure.safety?.status==='PENDING')
        throw Error('A pre-cutoff hunter departure still needs its land-safety receipt');
    }
    if(!Array.isArray(wealth)||wealth.length!==draft.accounts.size||new Set(wealth.map(e=>e.accountId)).size!==wealth.length)throw Error('Verified wealth must include every registered account once');
    const balances=new Map<string,CompetitionWealthEntry>();
    for(const entry of wealth){
      const account=draft.accounts.get(entry.accountId);
      if(!account||entry.availableCoins!==account.coins||entry.pendingCoins!==account.pendingCoins||typeof entry.displayName!=='string'||
        entry.totalWealth!==checkedCoinSum([entry.availableCoins,entry.pendingCoins,entry.holdCoins],'weekly verified wealth'))throw Error('Verified wealth snapshot changed or contains unsupported ownership');
      balances.set(entry.accountId,entry);
    }
    const frozen:FrozenTeam[]=[];
    for(const key of draft.holds.keys()){
      if(!key.startsWith('team:record:'))continue;
      const team=readTeamInDraft(draft,key.slice('team:record:'.length));if(team.disbandedAt!==undefined)continue;
      for(const member of team.members)if(readTeamMembershipInDraft(draft,member.accountId).teamId!==team.id)throw Error('Roster changed before weekly cutoff');
      const earned=score(draft.data<WeeklyScore>(scoreKey('team',weekKey,team.id)),weekKey,team.id,true);
      const snapshot:FrozenTeam={version:1,weekKey,teamId:team.id,name:team.name,tag:team.tag,leader:team.members.find(m=>m.role==='OWNER')!.accountId,
        members:team.members.map(m=>({accountId:m.accountId,displayName:balances.get(m.accountId)!.displayName})),
        wealth:checkedCoinSum(team.members.map(m=>balances.get(m.accountId)!.totalWealth),'weekly team wealth'),kills:earned.kills,scorers:[...earned.scorers]};
      frozen.push(snapshot);draft.state(snapshotKey(weekKey,team.id),snapshot);
    }
    const players=[...balances.keys()].map(accountId=>({accountId,kills:score(draft.data<WeeklyScore>(scoreKey('player',weekKey,accountId)),weekKey,accountId,false).kills}));
    const wealthWinners=best(frozen,t=>t.wealth,t=>t.teamId);
    const result:WeeklyResult={version:1,weekKey,cutoffAt:week.cutoffAt,recordedAt:now,status:'FROZEN',teamIds:frozen.map(t=>t.teamId).sort(),
      wealthWinners,wildernessWinners:best(frozen,t=>t.kills,t=>t.teamId),topMerchants:best(wealth,e=>e.totalWealth,e=>e.accountId),
      topHunters:best(players,e=>e.kills,e=>e.accountId),charterStatus:wealthWinners.length?'PENDING':'NONE',charterExpiresAt:competitionWeek(week.nextStartAt).cutoffAt};
    const grants=new Map<string,WeeklyTitle[]>(),give=(account:string,title:WeeklyTitle)=>{const owned=grants.get(account)??[];if(!owned.includes(title))owned.push(title);grants.set(account,owned);};
    for(const teamId of result.wealthWinners)for(const member of frozen.find(t=>t.teamId===teamId)!.members)give(member.accountId,'Merchant Champion');
    for(const teamId of result.wildernessWinners)for(const member of frozen.find(t=>t.teamId===teamId)!.members)give(member.accountId,'Wilderness Champion');
    for(const account of result.topMerchants)give(account,'Top Merchant');for(const account of result.topHunters)give(account,'Top Hunter');
    for(const [account,titles] of grants)draft.state(`competition:titles:${account}`,{version:1,weekKey,expiresAt:result.charterExpiresAt,titles} satisfies TitleGrant);
    for(const teamId of result.wildernessWinners){
      const team=frozen.find(t=>t.teamId===teamId)!;
      queueHuntingCache(draft,{format:'TEAM_CHEST',weekKey,teamId,teamName:team.name,leader:team.leader,members:team.members.map(m=>m.accountId),createdAt:now});
    }
    this.expirePreviousCharters(draft,now);
    if(wealthWinners.length){
      const due=weeklyWealthShare(readWeeklyFees(draft.holds,weekKey)),available=draft.hold(ROYAL_FREE_HOLD)?.coins??0,paid=Math.min(due,available);
      const beneficiaries=wealthWinners.flatMap(id=>readTeamInDraft(draft,id).members)
        .sort((a,b)=>a.joinedAt-b.joinedAt||a.accountId.localeCompare(b.accountId));
      const base=Math.floor(paid/beneficiaries.length),extra=paid%beneficiaries.length;
      beneficiaries.forEach((member,index)=>{
        const amount=base+(index<extra?1:0);
        draft.pay(ROYAL_FREE_HOLD,member.accountId,amount,`wealth_share:${weekKey}:${member.accountId}`);
        draft.state('competition:tax_free:'+member.accountId,{week:weekKey,start:week.cutoffAt,end:result.charterExpiresAt});
      });
      result.wealthReward={due,paid,shortfall:due-paid};result.charterStatus='FUNDED';
    }
    draft.state(resultKey(weekKey),validateResult(result,weekKey));draft.state('competition:latest',{weekKey});return result;
  }
  /** Caller must use the authoritative once-per-life death-capture transition;
   * the saved credit result is reused at later monetary settlement/restart. */
  captureCredit(draft:FinancialDraft,event:EligibleDeathInput):KillCredit {
    const launch=validLaunch(draft.data<CompetitionLaunch>(LAUNCH));
    const no=(reason:KillCredit['reason'],extra:Partial<KillCredit>={}):KillCredit=>({eligible:false,teamPoint:false,reason,...extra});
    if(!launch||event.now<launch.activatedAt)return no('NOT_LAUNCHED');
    if(event.serverVerified!==true)return no('UNVERIFIED');
    if(event.testDeath!==undefined&&typeof event.testDeath!=='boolean')throw Error('Invalid test-death classification');
    if(event.wilderness!==true)return no('ARENA_OR_OTHER_ZONE');
    if(event.testDeath===true)return no('TEST_DEATH');
    if(!event.killer||event.killer===event.victim)return no('NO_OPPONENT');
    if(!Number.isSafeInteger(event.lifeSequence)||event.lifeSequence<1||!Number.isSafeInteger(event.now)||event.now<0||!Number.isSafeInteger(event.now+HOUR))throw Error('Invalid death credit identity/time');
    const {killer,victim,now}=event,attackerTeam=roster(draft,killer),victimTeam=roster(draft,victim);
    if(attackerTeam&&attackerTeam.id===victimTeam?.id)return no('SAME_TEAM');
    const attacker=readTeamMembershipInDraft(draft,killer),target=readTeamMembershipInDraft(draft,victim);
    const former=[...attacker.formerAllies.filter(m=>m.accountId===victim),...target.formerAllies.filter(m=>m.accountId===killer)].filter(m=>now<m.until);
    if(former.length)return no('FORMER_TEAMMATE',{until:Math.max(...former.map(m=>m.until))});
    if(eveningWindow(now).wildernessPeace)return no('PEACE');
    const key=`competition:credit:${victim}`,window=draft.data<CreditWindow>(key)??{version:1,victim,lastAt:0,entries:[]};
    if(window.version!==1||window.victim!==victim||!Number.isSafeInteger(window.lastAt)||window.lastAt<0||!Array.isArray(window.entries)||window.entries.some(e=>
      !e.attacker||!e.group||!Number.isSafeInteger(e.until)||e.until<0))throw Error('Invalid hourly credit window');
    if(now<window.lastAt)throw Error('Death credit clock regressed; hold for review');
    const group=attackerTeam?`team:${attackerTeam.id}`:`solo:${killer}`,active=window.entries.filter(e=>now<e.until);
    const blocked=active.filter(e=>e.group===group||e.attacker===killer);
    if(blocked.length)return no('RECENT_VICTIM',{until:Math.max(...blocked.map(e=>e.until)),teamId:attackerTeam?.id});
    draft.state(key,{version:1,victim,lastAt:now,entries:[...active,{attacker:killer,group,until:now+HOUR}]} satisfies CreditWindow);
    const week=competitionWeek(now),result:KillCredit={eligible:true,teamPoint:false,...(attackerTeam?{teamId:attackerTeam.id}:{})};
    const recordLifetimeOnly=(kind:'player'|'team',subject:string)=>{
      const key=scoreKey(kind,'outside',subject);
      const prior=draft.data<{kills:number}>(key);
      draft.state(key,{kills:checkedCoinSum([prior?.kills??0,1],'all-time wilderness kills')});
    };
    if(now>=launch.firstWeekStartAt&&week.open){
      if(draft.data<WeeklyResult>(resultKey(week.weekKey))?.status==='FROZEN')throw Error('A frozen weekly result cannot receive a late death credit');
      const individualKey=scoreKey('player',week.weekKey,killer),individual=score(draft.data<WeeklyScore>(individualKey),week.weekKey,killer,false);
      bump(individual,killer,false);draft.state(individualKey,individual);result.weekKey=week.weekKey;
      if(attackerTeam){
        const teamKey=scoreKey('team',week.weekKey,attackerTeam.id),team=score(draft.data<WeeklyScore>(teamKey),week.weekKey,attackerTeam.id,true);
        result.teamPoint=bump(team,killer,true);
        if(result.teamPoint)draft.state(teamKey,team);
        else recordLifetimeOnly('team',attackerTeam.id);
      }
    }else{
      // Warm-up and the closed weekly window still count toward lifetime totals.
      recordLifetimeOnly('player',killer);
      if(attackerTeam)recordLifetimeOnly('team',attackerTeam.id);
    }
    return result;
  }
}
