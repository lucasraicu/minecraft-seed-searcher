import {FEE_SOURCES,readWeeklyFees,weeklyWealthShare,type CollectedSource,type FeeTally} from './weekly_fees.js';
import {FinancialGateway,ROYAL_FREE_HOLD,type FinancialDraft} from './financial_gateway.js';
import {readTeamMembershipSnapshot as readTeamMembershipInDraft,readTeamInDraft,validateTeam,validateTeamName,validateTeamTag,type TeamRecord} from './teams.js';
import {firstCompetitionSunday,competitionWeek,eveningWindow} from './competitive_policy.js';
import {parseDateKey,chicagoCivilToUtcEpoch} from './lottery_schedule.js';
import {checkedCoinSum,checkedCoins,validatePublicHold,type PublicHoldRecord} from './financial_state.js';
import type {Ledger} from './ledger.js';
import {queueHuntingCache} from './weekly_cache.js';
const LAUNCH='competition:launch',HELD_WEEKS='competition:held';
const LEGACY_KILL_CREDIT_WINDOW_MS=60*60_000;
export const KILL_CREDIT_WINDOW_MS=30*60_000;
export interface CompetitionLaunch {version:1;configuredBy:string;activatedAt:number;firstWeekStartAt:number;}
export interface EligibleDeathInput {victim:string;killer?:string;lifeSequence:number;now:number;serverVerified:boolean;wilderness:boolean;testDeath?:boolean;}
export interface KillCredit {
  eligible:boolean;reason?:'NOT_LAUNCHED'|'UNVERIFIED'|'ARENA_OR_OTHER_ZONE'|'TEST_DEATH'|'NO_OPPONENT'|'SAME_TEAM'|'FORMER_TEAMMATE'|'PEACE'|'RECENT_VICTIM';
  until?:number;teamId?:string;weekKey?:string;teamPoint:boolean;
}
type CreditWindow={victim:string;lastAt:number}&(
  {version:1;entries:Array<{attacker:string;group:string;until:number}>}|
  {version:2;entries:Array<{attacker:string;until:number}>}
);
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
const recoveryKey=(week:string)=>`competition:recovery:${week}`;
const ACTIVITY='evening:activity';
const SHA256_K=new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
]);
function sha256Hex(text:string):string {
  const bytes:number[]=[];
  for(let i=0;i<text.length;i++){
    const c=text.charCodeAt(i);
    if(c<0x80)bytes.push(c);
    else if(c<0x800)bytes.push(0xc0|(c>>6),0x80|(c&0x3f));
    else if(c>=0xd800&&c<=0xdbff&&i+1<text.length){
      const lo=text.charCodeAt(i+1);
      if(lo>=0xdc00&&lo<=0xdfff){
        const cp=0x10000+((c-0xd800)<<10)+(lo-0xdc00);
        bytes.push(0xf0|(cp>>18),0x80|((cp>>12)&0x3f),0x80|((cp>>6)&0x3f),0x80|(cp&0x3f));
        i++;continue;
      }
      bytes.push(0xe0|(c>>12),0x80|((c>>6)&0x3f),0x80|(c&0x3f));
    }else bytes.push(0xe0|(c>>12),0x80|((c>>6)&0x3f),0x80|(c&0x3f));
  }
  const bitLen=bytes.length*8;
  bytes.push(0x80);
  while((bytes.length+8)%64!==0)bytes.push(0);
  const hi=Math.floor(bitLen/0x100000000)>>>0,lo=bitLen>>>0;
  bytes.push((hi>>>24)&0xff,(hi>>>16)&0xff,(hi>>>8)&0xff,hi&0xff,(lo>>>24)&0xff,(lo>>>16)&0xff,(lo>>>8)&0xff,lo&0xff);
  const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const w=new Uint32Array(64),rotr=(x:number,n:number)=>(x>>>n)|(x<<(32-n));
  for(let i=0;i<bytes.length;i+=64){
    for(let t=0;t<16;t++)w[t]=((bytes[i+t*4]<<24)|(bytes[i+t*4+1]<<16)|(bytes[i+t*4+2]<<8)|bytes[i+t*4+3])>>>0;
    for(let t=16;t<64;t++){
      const s0=rotr(w[t-15],7)^rotr(w[t-15],18)^(w[t-15]>>>3),s1=rotr(w[t-2],17)^rotr(w[t-2],19)^(w[t-2]>>>10);
      w[t]=(w[t-16]+s0+w[t-7]+s1)>>>0;
    }
    let [a,b,c,d,e,f,g,hh]=h;
    for(let t=0;t<64;t++){
      const S1=rotr(e,6)^rotr(e,11)^rotr(e,25),ch=(e&f)^((~e)&g),t1=(hh+S1+ch+SHA256_K[t]+w[t])>>>0;
      const S0=rotr(a,2)^rotr(a,13)^rotr(a,22),maj=(a&b)^(a&c)^(b&c),t2=(S0+maj)>>>0;
      hh=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
    }
    h[0]=(h[0]+a)>>>0;h[1]=(h[1]+b)>>>0;h[2]=(h[2]+c)>>>0;h[3]=(h[3]+d)>>>0;
    h[4]=(h[4]+e)>>>0;h[5]=(h[5]+f)>>>0;h[6]=(h[6]+g)>>>0;h[7]=(h[7]+hh)>>>0;
  }
  return Array.from(h,v=>v.toString(16).padStart(8,'0')).join('');
}
export interface PairedAccountSnapshot {
  readonly accountId:string;readonly displayName:string;readonly availableCoins:number;
  readonly pendingCoins:number;readonly holdCoins:number;readonly totalWealth:number;
}
export interface PairedTeamMemberSnapshot {
  readonly accountId:string;readonly displayName:string;readonly joinedAt:number;
}
export interface PairedTeamSnapshot {
  readonly teamId:string;readonly name:string;readonly tag:string;readonly leader:string;
  readonly members:readonly PairedTeamMemberSnapshot[];
}
export interface PairedCutoffWitness {
  readonly version:1;readonly generation:number;readonly observedAt:number;
  readonly sourceId:string;readonly evidenceDigest:string;
}
export interface HeldWeekRecoveryEvidence {
  readonly version:1;readonly weekKey:string;readonly cutoffAt:number;
  readonly witness:PairedCutoffWitness;readonly reserveDiamonds?:number;
  readonly accounts:readonly PairedAccountSnapshot[];readonly teams:readonly PairedTeamSnapshot[];
  readonly teamScores:readonly WeeklyScore[];readonly playerScores:readonly WeeklyScore[];
  readonly feeTally:FeeTally;readonly pendingPreCutoffDepartures?:number;
}
export interface HeldWeekRecoveryRecord {
  readonly version:1;readonly weekKey:string;readonly recoveredAt:number;
  readonly operator:string;readonly reason:string;readonly sourceId:string;
  readonly witnessGeneration:number;readonly witnessObservedAt:number;
  readonly evidenceDigest:string;readonly resultDigest:string;
  readonly wealthWinners:readonly string[];readonly wildernessWinners:readonly string[];
  readonly topMerchants:readonly string[];readonly topHunters:readonly string[];
  readonly wealthReward?:{readonly due:number;readonly paid:number;readonly shortfall:number};
}
export interface HeldWeekInspection {
  readonly weekKey:string;readonly cutoffAt:number;readonly recordedAt:number;readonly reason:string;
  readonly savedTeamScores:number;readonly savedPlayerScores:number;
  readonly feeRecordPresent:boolean;readonly eligibleFeeShare:number;
  readonly pendingPreCutoffDepartures:number;readonly recovery?:HeldWeekRecoveryRecord;
}
export interface HeldWeekRecoveryPreview {
  readonly weekKey:string;readonly sourceId:string;readonly witnessGeneration:number;
  readonly witnessObservedAt:number;readonly evidenceDigest:string;
  readonly frozenTeams:readonly FrozenTeam[];readonly wealthWinners:readonly string[];
  readonly wildernessWinners:readonly string[];readonly topMerchants:readonly string[];
  readonly topHunters:readonly string[];readonly wealthRewardDue:number;
  readonly charterStatus:'NONE'|'FUNDED'|'EXPIRED';readonly charterExpiresAt:number;
}
export interface HeldWeekEvidencePort {
  verifyCutoffEvidence(evidence:HeldWeekRecoveryEvidence):{verified:true}|{verified:false;reason:string};
}
export interface RecoverHeldWeekInput {
  readonly operator:string;readonly weekKey:string;readonly now:number;readonly reason:string;
  readonly evidence:HeldWeekRecoveryEvidence;readonly assertAuthorized:()=>void;
  readonly assertTrustedEvidence?:(evidence:HeldWeekRecoveryEvidence)=>void;
}
export interface RecoverHeldWeekResult {
  readonly result:WeeklyResult;readonly recovery:HeldWeekRecoveryRecord;readonly idempotentReplay:boolean;
}
function canonicalFeeTally(tally:FeeTally):Record<string,number> {
  if(!tally||typeof tally!=='object'||Array.isArray(tally))throw Error('Invalid weekly fee evidence');
  const normalized:Record<string,number>={};
  for(const [k,v] of Object.entries(tally)){
    if(!FEE_SOURCES.includes(k as CollectedSource))throw Error('Unknown fee source in paired evidence');
    checkedCoins(v,'paired weekly fee');
    if(v>0)normalized[k]=v;
  }
  return Object.fromEntries(Object.entries(normalized).sort((a,b)=>a[0].localeCompare(b[0])));
}
/** Canonical SHA-256 digest binding paired cutoff witness, economic balances, rosters, scores and fees. */
export function computeCutoffEvidenceDigest(
  evidence:Omit<HeldWeekRecoveryEvidence,'witness'>&{witness:Omit<PairedCutoffWitness,'evidenceDigest'>}
):string {
  const payload={
    version:evidence.version,weekKey:evidence.weekKey,cutoffAt:evidence.cutoffAt,
    witness:{version:evidence.witness.version,generation:evidence.witness.generation,observedAt:evidence.witness.observedAt,sourceId:evidence.witness.sourceId},
    reserveDiamonds:evidence.reserveDiamonds??null,
    pendingPreCutoffDepartures:evidence.pendingPreCutoffDepartures??0,
    accounts:[...evidence.accounts].map(a=>({
      accountId:a.accountId,displayName:a.displayName,availableCoins:a.availableCoins,
      pendingCoins:a.pendingCoins,holdCoins:a.holdCoins,totalWealth:a.totalWealth,
    })).sort((a,b)=>a.accountId.localeCompare(b.accountId)),
    teams:[...evidence.teams].map(t=>({
      teamId:t.teamId,name:t.name,tag:t.tag,leader:t.leader,
      members:[...t.members].map(m=>({accountId:m.accountId,displayName:m.displayName,joinedAt:m.joinedAt})).sort((a,b)=>a.accountId.localeCompare(b.accountId)),
    })).sort((a,b)=>a.teamId.localeCompare(b.teamId)),
    teamScores:[...evidence.teamScores].filter(s=>s.kills>0).map(s=>({version:s.version,weekKey:s.weekKey,subjectId:s.subjectId,kills:s.kills,scorers:[...s.scorers]})).sort((a,b)=>a.subjectId.localeCompare(b.subjectId)),
    playerScores:[...evidence.playerScores].filter(s=>s.kills>0).map(s=>({version:s.version,weekKey:s.weekKey,subjectId:s.subjectId,kills:s.kills,scorers:[...s.scorers]})).sort((a,b)=>a.subjectId.localeCompare(b.subjectId)),
    feeTally:canonicalFeeTally(evidence.feeTally),
  };
  return sha256Hex(JSON.stringify(payload));
}
export function computeWeeklyResultDigest(result:WeeklyResult):string {
  return sha256Hex(JSON.stringify({
    version:result.version,weekKey:result.weekKey,cutoffAt:result.cutoffAt,status:result.status,
    teamIds:[...result.teamIds].sort(),wealthWinners:[...result.wealthWinners].sort(),
    wildernessWinners:[...result.wildernessWinners].sort(),topMerchants:[...result.topMerchants].sort(),
    topHunters:[...result.topHunters].sort(),wealthReward:result.wealthReward??null,
    charterStatus:result.charterStatus,charterExpiresAt:result.charterExpiresAt,
  }));
}
function matchesRecoveryResult(recovery:HeldWeekRecoveryRecord,result:WeeklyResult):boolean {
  if(recovery.resultDigest===computeWeeklyResultDigest(result))return true;
  // An in-window recovery binds the funded result. Expiry changes only its charter status.
  return result.charterStatus==='EXPIRED'&&recovery.recoveredAt<result.charterExpiresAt&&
    recovery.resultDigest===computeWeeklyResultDigest({...result,charterStatus:'FUNDED'});
}
/** Extract strictly verified pre-cutoff paired evidence from an intact historical Ledger snapshot. */
export function extractPairedCutoffEvidence(
  pairedLedger:Ledger,
  weekKey:string,
  sourceId:string,
  holdCoinsByAccount?:ReadonlyMap<string,number>
):HeldWeekRecoveryEvidence {
  const week=weekFromKey(weekKey);
  if(typeof sourceId!=='string'||!sourceId.trim()||sourceId.length>120)throw Error('Invalid paired evidence source identity');
  const launch=validLaunch(holdData<CompetitionLaunch>(pairedLedger.publicHolds.get(LAUNCH)));
  if(!launch||week.startAt<launch.firstWeekStartAt)throw Error('Paired snapshot predates competition launch');
  if(pairedLedger.corrupted||!pairedLedger.checkInvariant().holds)throw Error('Paired snapshot failed monetary conservation invariant');
  const witnessHold=pairedLedger.publicHolds.get(ACTIVITY);
  const witness=holdData<{version?:number;generation?:number;observedAt?:number}>(witnessHold);
  if(!witnessHold||witnessHold.kind!=='SERVICE_STATE'||witnessHold.coins!==0||witnessHold.status!=='HELD'||witnessHold.ownerAccountId||
    !witness||witness.version!==1||witness.generation!==pairedLedger.generation||!Number.isSafeInteger(witness.observedAt)||
    witness.observedAt!<week.startAt||witness.observedAt!>=week.cutoffAt){
    throw Error('Paired snapshot witness is missing or not bound before this week cutoff');
  }
  let pendingPreCutoffDepartures=0;
  for(const id of pairedLedger.publicHolds.keys()){
    if(!id.startsWith('combat:disconnect:'))continue;
    const dep=holdData<{counter?:object;departedAt?:number;safety?:{status?:string}}>(pairedLedger.publicHolds.get(id));
    if(dep?.counter&&Number.isSafeInteger(dep.departedAt)&&dep.departedAt!>=week.startAt&&dep.departedAt!<week.cutoffAt&&dep.safety?.status==='PENDING'){
      pendingPreCutoffDepartures++;
    }
  }
  if(pendingPreCutoffDepartures>0)throw Error('Paired snapshot has unresolved pre-cutoff hunter departures');
  if(pairedLedger.monetary.jobHeldCoins>0&&!holdCoinsByAccount)throw Error('Paired snapshot request ownership balances are unavailable');
  let accountedHolds=0;
  const accounts:PairedAccountSnapshot[]=[];
  for(const acc of [...pairedLedger.accounts.values()].sort((a,b)=>a.accountId.localeCompare(b.accountId))){
    const holdCoins=holdCoinsByAccount?.get(acc.accountId)??0;
    checkedCoins(holdCoins,'paired account hold');
    accountedHolds=checkedCoinSum([accountedHolds,holdCoins],'paired held request sum');
    accounts.push({
      accountId:acc.accountId,displayName:acc.displayName,availableCoins:acc.coins,pendingCoins:acc.pendingCoins,
      holdCoins,totalWealth:checkedCoinSum([acc.coins,acc.pendingCoins,holdCoins],'paired account wealth'),
    });
  }
  if(pairedLedger.monetary.jobHeldCoins!==accountedHolds)throw Error('Paired snapshot request ownership total mismatch');
  const accountMap=new Map(accounts.map(a=>[a.accountId,a]));
  const teams:PairedTeamSnapshot[]=[];
  for(const key of [...pairedLedger.publicHolds.keys()].sort()){
    if(!key.startsWith('team:record:'))continue;
    const raw=holdData<TeamRecord>(pairedLedger.publicHolds.get(key));
    if(!raw)continue;
    const team=validateTeam(raw);
    if(team.disbandedAt!==undefined)continue;
    for(const m of team.members){
      const membership=holdData<{teamId?:string}>(pairedLedger.publicHolds.get(`team:member:${m.accountId}`));
      if(membership?.teamId!==team.id||!accountMap.has(m.accountId))throw Error('Paired snapshot roster/account mismatch');
    }
    const leader=team.members.find(m=>m.role==='OWNER')!.accountId;
    teams.push({
      teamId:team.id,name:team.name,tag:team.tag,leader,
      members:team.members.map(m=>({accountId:m.accountId,displayName:accountMap.get(m.accountId)!.displayName,joinedAt:m.joinedAt})),
    });
  }
  const teamScores:WeeklyScore[]=[],playerScores:WeeklyScore[]=[];
  for(const key of [...pairedLedger.publicHolds.keys()].sort()){
    if(key.startsWith(`competition:team:${weekKey}:`)){
      const s=score(holdData<WeeklyScore>(pairedLedger.publicHolds.get(key)),weekKey,key.slice(`competition:team:${weekKey}:`.length),true);
      if(s.kills>0)teamScores.push(s);
    }else if(key.startsWith(`competition:player:${weekKey}:`)){
      const s=score(holdData<WeeklyScore>(pairedLedger.publicHolds.get(key)),weekKey,key.slice(`competition:player:${weekKey}:`.length),false);
      if(s.kills>0)playerScores.push(s);
    }
  }
  const feeTally=canonicalFeeTally(readWeeklyFees(pairedLedger.publicHolds,weekKey));
  const base={
    version:1 as const,weekKey,cutoffAt:week.cutoffAt,
    witness:{version:1 as const,generation:witness.generation!,observedAt:witness.observedAt!,sourceId:sourceId.trim()},
    reserveDiamonds:pairedLedger.reserveDiamonds,accounts,teams,teamScores,playerScores,feeTally,pendingPreCutoffDepartures,
  };
  return {...base,witness:{...base.witness,evidenceDigest:computeCutoffEvidenceDigest(base)}};
}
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

function validateRecoveryRecord(value:HeldWeekRecoveryRecord,weekKey:string):HeldWeekRecoveryRecord {
  const week=weekFromKey(weekKey);
  if(!value||value.version!==1||value.weekKey!==weekKey||!Number.isSafeInteger(value.recoveredAt)||value.recoveredAt<week.cutoffAt||
    typeof value.operator!=='string'||!value.operator||typeof value.reason!=='string'||value.reason.trim().length<8||value.reason.length>300||
    typeof value.sourceId!=='string'||!value.sourceId||!Number.isSafeInteger(value.witnessGeneration)||value.witnessGeneration<1||
    !Number.isSafeInteger(value.witnessObservedAt)||value.witnessObservedAt<week.startAt||value.witnessObservedAt>=week.cutoffAt||
    typeof value.evidenceDigest!=='string'||!/^[0-9a-f]{64}$/.test(value.evidenceDigest)||
    typeof value.resultDigest!=='string'||!/^[0-9a-f]{64}$/.test(value.resultDigest)){
    throw Error('Invalid held competition recovery trail');
  }
  for(const ids of [value.wealthWinners,value.wildernessWinners,value.topMerchants,value.topHunters]){
    if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!id))throw Error('Invalid held recovery winners');
  }
  if(value.wealthReward){
    for(const n of [value.wealthReward.due,value.wealthReward.paid,value.wealthReward.shortfall])checkedCoins(n,'recovery wealth reward');
    if(value.wealthReward.due!==checkedCoinSum([value.wealthReward.paid,value.wealthReward.shortfall],'recovery wealth reward'))throw Error('Invalid recovery reward accounting');
  }
  return value;
}
function readFeesFromReader(read:<T>(key:string)=>T|undefined,week:string):FeeTally {
  const data=read<FeeTally>(`weekly:fees:${week}`);
  return data?canonicalFeeTally(data):{};
}
function validateRecoveryReason(reason:string):string {
  if(typeof reason!=='string'||/[\x00-\x1f\x7f]/.test(reason))throw Error('Invalid recovery audit reason');
  const trimmed=reason.trim();
  if(trimmed.length<8||trimmed.length>300)throw Error('Recovery audit reason must be 8 to 300 characters');
  return trimmed;
}

/** Weekly scoring shares the death-capture financial draft. It does not listen
 * to damage/death independently and cannot issue bounty payments. */
export class WeeklyCompetition<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>,private readonly evidencePort?:HeldWeekEvidencePort) {}
  launch():CompetitionLaunch|undefined {return validLaunch(this.gateway.read<CompetitionLaunch>(LAUNCH));}
  activate(operator:string,now:number,assertAuthorized:()=>void,onNewLaunch?:(draft:FinancialDraft)=>void):CompetitionLaunch {
    assertAuthorized();const existing=this.launch();if(existing)return existing;
    const result=this.gateway.transact({issuer:'competition_activation',sequence:1,body:{operator},now},draft=>{
      assertAuthorized();draft.account(operator);
      const launch:CompetitionLaunch={version:1,configuredBy:operator,activatedAt:now,firstWeekStartAt:firstCompetitionSunday(now)};
      draft.state(LAUNCH,launch);onNewLaunch?.(draft);return launch;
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
  heldResults():WeeklyResult[] {
    const held:WeeklyResult[]=[];
    for(const key of this.gateway.engine.getLedger().publicHolds.keys()){
      if(!key.startsWith('competition:result:'))continue;
      const result=this.result(key.slice('competition:result:'.length));
      if(result?.status==='HELD')held.push(result);
    }
    return held.sort((a,b)=>a.weekKey.localeCompare(b.weekKey));
  }
  heldWeeksDirectory():string[] {
    return this.readHeldWeeks(key=>this.gateway.read(key));
  }
  recoveryRecord(weekKey:string):HeldWeekRecoveryRecord|undefined {
    weekFromKey(weekKey);
    const rec=this.gateway.read<HeldWeekRecoveryRecord>(recoveryKey(weekKey));
    return rec?validateRecoveryRecord(rec,weekKey):undefined;
  }
  private readHeldWeeks(read:<T>(key:string)=>T|undefined):string[] {
    const raw=read<{weekKeys?:string[]}>(HELD_WEEKS);
    if(!raw)return [];
    if(!Array.isArray(raw.weekKeys)||raw.weekKeys.some(k=>typeof k!=='string'||!k))throw Error('Invalid held competition weeks directory');
    return [...new Set(raw.weekKeys)].sort();
  }
  private computeHeldWeeks(
    holdKeys:Iterable<string>,
    read:<T>(key:string)=>T|undefined
  ):{existing:string[];hasDirectory:boolean;next:string[]} {
    const hasDirectory=read<{weekKeys?:string[]}>(HELD_WEEKS)!==undefined;
    const existing=this.readHeldWeeks(read);
    const results=new Map<string,WeeklyResult>();
    for(const key of holdKeys){
      if(!key.startsWith('competition:result:'))continue;
      const wk=key.slice('competition:result:'.length);
      results.set(wk,validateResult(read<WeeklyResult>(key)!,wk));
    }
    const next=new Set<string>();
    for(const [wk,res] of results){
      if(res.status==='HELD')next.add(wk);
    }
    // Preserve orphaned directory entries (missing result) so unresolved weeks never unlock silently; drop FROZEN weeks.
    for(const wk of existing){
      weekFromKey(wk);
      if(!results.has(wk))next.add(wk);
    }
    return {existing,hasDirectory,next:[...next].sort()};
  }
  reconcileHeldWeeksInDraft(draft:FinancialDraft):boolean {
    const {existing,hasDirectory,next}=this.computeHeldWeeks(draft.holds.keys(),key=>draft.data(key));
    if(JSON.stringify(existing)===JSON.stringify(next)&&(next.length===0||hasDirectory)){
      return false;
    }
    if(next.length===0&&!hasDirectory)return false;
    draft.state(HELD_WEEKS,{weekKeys:next});
    return true;
  }
  /** Reconstruct `competition:held` from validated persisted `competition:result:*` records without synthesizing unobserved weeks. */
  reconcileHeldDirectory(now:number):boolean {
    checkedCoins(now,'held directory reconciliation time');
    const ledger=this.gateway.engine.getLedger();
    const {existing,hasDirectory,next}=this.computeHeldWeeks(ledger.publicHolds.keys(),key=>this.gateway.read(key));
    if(JSON.stringify(existing)===JSON.stringify(next)&&(next.length===0||hasDirectory))return false;
    if(next.length===0&&!hasDirectory)return false;
    const issuer='competition_held_sync';
    return this.gateway.transact({
      issuer,sequence:this.gateway.nextSequence(issuer),
      body:{count:next.length,first:next[0]??null,last:next[next.length-1]??null},now,
    },draft=>this.reconcileHeldWeeksInDraft(draft));
  }
  private recordHeldWeek(draft:FinancialDraft,weekKey:string):void {
    weekFromKey(weekKey);
    const weeks=this.readHeldWeeks(key=>draft.data(key));
    if(!weeks.includes(weekKey)){
      weeks.push(weekKey);weeks.sort();
      draft.state(HELD_WEEKS,{weekKeys:weeks});
    }
  }
  inspectHeldWeek(weekKey:string):HeldWeekInspection|undefined {
    const week=weekFromKey(weekKey);
    const current=this.result(weekKey);
    if(!current)return undefined;
    let savedTeamScores=0,savedPlayerScores=0,pendingPreCutoffDepartures=0;
    for(const key of this.gateway.engine.getLedger().publicHolds.keys()){
      if(key.startsWith(`competition:team:${weekKey}:`)){
        if(score(this.gateway.read<WeeklyScore>(key),weekKey,key.slice(`competition:team:${weekKey}:`.length),true).kills>0)savedTeamScores++;
      }else if(key.startsWith(`competition:player:${weekKey}:`)){
        if(score(this.gateway.read<WeeklyScore>(key),weekKey,key.slice(`competition:player:${weekKey}:`.length),false).kills>0)savedPlayerScores++;
      }else if(key.startsWith('combat:disconnect:')){
        const dep=this.gateway.read<{counter?:object;departedAt?:number;safety?:{status?:string}}>(key);
        if(dep?.counter&&Number.isSafeInteger(dep.departedAt)&&dep.departedAt!>=week.startAt&&dep.departedAt!<week.cutoffAt&&dep.safety?.status==='PENDING')pendingPreCutoffDepartures++;
      }
    }
    const feeRecordPresent=this.gateway.engine.getLedger().publicHolds.has(`weekly:fees:${weekKey}`);
    const fees=readFeesFromReader(key=>this.gateway.read(key),weekKey);
    return {
      weekKey,cutoffAt:current.cutoffAt,recordedAt:current.recordedAt,reason:current.reason??'',
      savedTeamScores,savedPlayerScores,feeRecordPresent,eligibleFeeShare:weeklyWealthShare(fees),
      pendingPreCutoffDepartures,recovery:this.recoveryRecord(weekKey),
    };
  }
  private verifyTrustedEvidence(evidence:HeldWeekRecoveryEvidence,assertTrustedEvidence?:(evidence:HeldWeekRecoveryEvidence)=>void):void {
    if(!this.evidencePort&&!assertTrustedEvidence){
      throw Error('Trusted paired cutoff evidence verifier is unavailable; keeping result held');
    }
    if(this.evidencePort){
      const res=this.evidencePort.verifyCutoffEvidence(evidence);
      if(!res.verified)throw Error(res.reason||'Paired cutoff evidence failed trusted verification');
    }
    if(assertTrustedEvidence)assertTrustedEvidence(evidence);
  }
  private evaluateHeldEvidence(
    holdKeys:Iterable<string>,
    read:<T>(key:string)=>T|undefined,
    hasAccount:(accountId:string)=>boolean,
    weekKey:string,
    evidence:HeldWeekRecoveryEvidence,
    now:number,
    assertTrustedEvidence?:(evidence:HeldWeekRecoveryEvidence)=>void
  ):{
    week:ReturnType<typeof competitionWeek>;
    preview:HeldWeekRecoveryPreview;
    balances:Map<string,PairedAccountSnapshot>;
    teamsById:Map<string,PairedTeamSnapshot>;
    frozenTeams:FrozenTeam[];
    result:WeeklyResult;
    feeTally:FeeTally;
  } {
    const week=weekFromKey(weekKey),launch=validLaunch(read<CompetitionLaunch>(LAUNCH));
    if(!launch||week.startAt<launch.firstWeekStartAt)throw Error('Competition week precedes competition launch');
    if(!Number.isSafeInteger(now)||now<week.cutoffAt)throw Error('Held week recovery time precedes week cutoff');
    if(!evidence||evidence.version!==1)throw Error('Invalid paired cutoff evidence');
    if(evidence.weekKey!==weekKey||evidence.cutoffAt!==week.cutoffAt)throw Error('Paired cutoff evidence is bound to a different competition week');
    const w=evidence.witness;
    if(!w||w.version!==1||!Number.isSafeInteger(w.generation)||w.generation<1||!Number.isSafeInteger(w.observedAt)||
      typeof w.sourceId!=='string'||!w.sourceId.trim()||w.sourceId.length>120||typeof w.evidenceDigest!=='string'||!/^[0-9a-f]{64}$/.test(w.evidenceDigest)){
      throw Error('Invalid paired cutoff witness');
    }
    if(w.observedAt<week.startAt||w.observedAt>=week.cutoffAt)throw Error('Paired cutoff witness is not pre-cutoff for this exact week');
    if(w.observedAt<launch.firstWeekStartAt)throw Error('Paired cutoff witness precedes first competition week');
    if(evidence.pendingPreCutoffDepartures!==undefined&&(!Number.isSafeInteger(evidence.pendingPreCutoffDepartures)||evidence.pendingPreCutoffDepartures!==0)){
      throw Error('Paired cutoff evidence has unresolved pre-cutoff hunter departures');
    }
    if(computeCutoffEvidenceDigest(evidence)!==w.evidenceDigest)throw Error('Paired cutoff evidence digest mismatch');
    this.verifyTrustedEvidence(evidence,assertTrustedEvidence);

    const keyList=[...holdKeys];
    for(const id of keyList){
      if(!id.startsWith('combat:disconnect:'))continue;
      const departure=read<{counter?:object;departedAt?:number;safety?:{status?:string}}>(id);
      if(departure?.counter&&Number.isSafeInteger(departure.departedAt)&&departure.departedAt!>=week.startAt&&
        departure.departedAt!<week.cutoffAt&&departure.safety?.status==='PENDING'){
        throw Error('A pre-cutoff hunter departure still needs its land-safety receipt');
      }
    }
    if(!Array.isArray(evidence.accounts))throw Error('Paired account balances are missing');
    const balances=new Map<string,PairedAccountSnapshot>();
    let totalPairedWealth=0;
    for(const entry of evidence.accounts){
      if(!entry||typeof entry.accountId!=='string'||!entry.accountId||balances.has(entry.accountId)||typeof entry.displayName!=='string'||
        !hasAccount(entry.accountId)||
        entry.totalWealth!==checkedCoinSum([entry.availableCoins,entry.pendingCoins,entry.holdCoins],'paired verified wealth')){
        throw Error('Paired wealth snapshot is invalid or references unregistered accounts');
      }
      totalPairedWealth=checkedCoinSum([totalPairedWealth,entry.totalWealth],'paired wealth total');
      balances.set(entry.accountId,entry);
    }
    if(evidence.reserveDiamonds!==undefined){
      const diamonds=checkedCoins(evidence.reserveDiamonds,'paired reserve diamonds');
      if(totalPairedWealth>diamonds*10)throw Error('Paired account wealth exceeds paired diamond reserve');
    }
    if(!Array.isArray(evidence.teams))throw Error('Paired team roster snapshot is missing');
    const teamsById=new Map<string,PairedTeamSnapshot>(),seenTeamMembers=new Set<string>();
    for(const team of evidence.teams){
      if(!team||typeof team.teamId!=='string'||!team.teamId||teamsById.has(team.teamId))throw Error('Invalid or duplicate team in paired snapshot');
      if(validateTeamName(team.name)!==team.name||validateTeamTag(team.tag)!==team.tag)throw Error('Invalid team name or tag in paired snapshot');
      if(!Array.isArray(team.members)||team.members.length<1||team.members.length>4||!team.members.some((m:PairedTeamMemberSnapshot)=>m.accountId===team.leader)){
        throw Error('Invalid team roster in paired snapshot');
      }
      for(const member of team.members){
        if(!member||typeof member.accountId!=='string'||!balances.has(member.accountId)||seenTeamMembers.has(member.accountId)||
          typeof member.displayName!=='string'||!Number.isSafeInteger(member.joinedAt)||member.joinedAt<0||member.joinedAt>w.observedAt){
          throw Error('Paired team member roster or join time is inconsistent with pre-cutoff witness');
        }
        seenTeamMembers.add(member.accountId);
      }
      teamsById.set(team.teamId,team);
    }

    if(!Array.isArray(evidence.teamScores)||!Array.isArray(evidence.playerScores))throw Error('Paired score evidence is missing');
    const evTeamScores=new Map<string,WeeklyScore>(),evPlayerScores=new Map<string,WeeklyScore>();
    for(const row of evidence.teamScores){
      const s=score(row,weekKey,row?.subjectId,true);
      if(evTeamScores.has(s.subjectId))throw Error('Duplicate team score in paired evidence');
      if(s.kills>0)evTeamScores.set(s.subjectId,s);
    }
    for(const row of evidence.playerScores){
      const s=score(row,weekKey,row?.subjectId,false);
      if(evPlayerScores.has(s.subjectId)||!balances.has(s.subjectId))throw Error('Invalid or duplicate player score in paired evidence');
      if(s.kills>0)evPlayerScores.set(s.subjectId,s);
    }
    const savedTeamScores=new Map<string,WeeklyScore>(),savedPlayerScores=new Map<string,WeeklyScore>();
    for(const key of keyList){
      if(key.startsWith(`competition:team:${weekKey}:`)){
        const subject=key.slice(`competition:team:${weekKey}:`.length);
        const s=score(read<WeeklyScore>(key),weekKey,subject,true);
        if(s.kills>0)savedTeamScores.set(subject,s);
      }else if(key.startsWith(`competition:player:${weekKey}:`)){
        const subject=key.slice(`competition:player:${weekKey}:`.length);
        const s=score(read<WeeklyScore>(key),weekKey,subject,false);
        if(s.kills>0)savedPlayerScores.set(subject,s);
      }
    }
    if(evTeamScores.size!==savedTeamScores.size||[...evTeamScores].some(([id,s])=>{
      const saved=savedTeamScores.get(id);return !saved||saved.kills!==s.kills||JSON.stringify(saved.scorers)!==JSON.stringify(s.scorers);
    }))throw Error('Paired team kill scores disagree with persisted week scores');
    if(evPlayerScores.size!==savedPlayerScores.size||[...evPlayerScores].some(([id,s])=>{
      const saved=savedPlayerScores.get(id);return !saved||saved.kills!==s.kills||JSON.stringify(saved.scorers)!==JSON.stringify(s.scorers);
    }))throw Error('Paired player kill scores disagree with persisted week scores');

    const feeTally=canonicalFeeTally(evidence.feeTally);
    if(keyList.includes(`weekly:fees:${weekKey}`)){
      const savedFees=readFeesFromReader(read,weekKey);
      if(JSON.stringify(feeTally)!==JSON.stringify(savedFees))throw Error('Paired fee tally disagrees with saved weekly fees for this week');
    }

    const frozenTeams:FrozenTeam[]=[...teamsById.values()].sort((a,b)=>a.teamId.localeCompare(b.teamId)).map(team=>{
      const earned=savedTeamScores.get(team.teamId)??score(undefined,weekKey,team.teamId,true);
      return {
        version:1,weekKey,teamId:team.teamId,name:team.name,tag:team.tag,leader:team.leader,
        members:team.members.map(m=>({accountId:m.accountId,displayName:balances.get(m.accountId)!.displayName})),
        wealth:checkedCoinSum(team.members.map(m=>balances.get(m.accountId)!.totalWealth),'weekly team wealth'),
        kills:earned.kills,scorers:[...earned.scorers],
      };
    });
    const players=[...balances.keys()].map(accountId=>({accountId,kills:savedPlayerScores.get(accountId)?.kills??0}));
    const wealthWinners=best(frozenTeams,t=>t.wealth,t=>t.teamId);
    const wildernessWinners=best(frozenTeams,t=>t.kills,t=>t.teamId);
    const topMerchants=best([...balances.values()],e=>e.totalWealth,e=>e.accountId);
    const topHunters=best(players,e=>e.kills,e=>e.accountId);
    const charterExpiresAt=competitionWeek(week.nextStartAt).cutoffAt;
    const charterStatus:'NONE'|'FUNDED'|'EXPIRED'=!wealthWinners.length?'NONE':now>=charterExpiresAt?'EXPIRED':'FUNDED';
    const wealthRewardDue=wealthWinners.length?weeklyWealthShare(feeTally):0;
    const result:WeeklyResult={
      version:1,weekKey,cutoffAt:week.cutoffAt,recordedAt:now,status:'FROZEN',
      teamIds:frozenTeams.map(t=>t.teamId).sort(),wealthWinners,wildernessWinners,topMerchants,topHunters,
      charterStatus,charterExpiresAt,
    };
    const preview:HeldWeekRecoveryPreview={
      weekKey,sourceId:w.sourceId.trim(),witnessGeneration:w.generation,witnessObservedAt:w.observedAt,
      evidenceDigest:w.evidenceDigest,frozenTeams,wealthWinners,wildernessWinners,topMerchants,topHunters,
      wealthRewardDue,charterStatus,charterExpiresAt,
    };
    return {week,preview,balances,teamsById,frozenTeams,result,feeTally};
  }
  previewHeldWeekRecovery(
    weekKey:string,
    evidence:HeldWeekRecoveryEvidence,
    now:number,
    assertTrustedEvidence?:(evidence:HeldWeekRecoveryEvidence)=>void
  ):HeldWeekRecoveryPreview {
    const existing=this.result(weekKey);
    if(!existing)throw Error('Week has no persisted cutoff result to recover; never synthesize unobserved weeks');
    if(existing.status==='FROZEN'){
      const recovery=this.recoveryRecord(weekKey);
      if(!recovery||recovery.evidenceDigest!==evidence?.witness?.evidenceDigest||!matchesRecoveryResult(recovery,existing)){
        throw Error('Competition week is already frozen; cannot apply conflicting recovery evidence');
      }
    }
    const ledger=this.gateway.engine.getLedger();
    return this.evaluateHeldEvidence(
      ledger.publicHolds.keys(),
      key=>this.gateway.read(key),
      accountId=>ledger.accounts.has(accountId),
      weekKey,evidence,now,assertTrustedEvidence
    ).preview;
  }
  recoverHeldWeek(input:RecoverHeldWeekInput):RecoverHeldWeekResult {
    input.assertAuthorized();
    const reason=validateRecoveryReason(input.reason);
    const ledger=this.gateway.engine.getLedger();
    const preExisting=this.result(input.weekKey);
    if(!preExisting)throw Error('Week has no persisted cutoff result to recover; never synthesize unobserved weeks');
    const preEval=this.evaluateHeldEvidence(
      ledger.publicHolds.keys(),
      key=>this.gateway.read(key),
      accountId=>ledger.accounts.has(accountId),
      input.weekKey,input.evidence,input.now,input.assertTrustedEvidence
    );
    if(preExisting.status==='FROZEN'){
      const existingRecovery=this.recoveryRecord(input.weekKey);
      if(existingRecovery&&existingRecovery.evidenceDigest===input.evidence.witness.evidenceDigest&&
        matchesRecoveryResult(existingRecovery,preExisting)){
        return {result:preExisting,recovery:existingRecovery,idempotentReplay:true};
      }
      throw Error('Competition week is already frozen; cannot apply conflicting recovery evidence');
    }

    const issuer=`competition_held_recovery:${input.weekKey}`;
    const receipt=this.gateway.transact({
      issuer,sequence:this.gateway.nextSequence(issuer),
      body:{weekKey:input.weekKey,operator:input.operator,evidenceDigest:input.evidence.witness.evidenceDigest},now:input.now,
    },draft=>{
      input.assertAuthorized();
      draft.account(input.operator);
      const existingRaw=draft.data<WeeklyResult>(resultKey(input.weekKey));
      if(!existingRaw)throw Error('Week has no persisted cutoff result to recover; never synthesize unobserved weeks');
      const existing=validateResult(existingRaw,input.weekKey);
      if(existing.status==='FROZEN'){
        const savedRecovery=draft.data<HeldWeekRecoveryRecord>(recoveryKey(input.weekKey));
        if(savedRecovery&&validateRecoveryRecord(savedRecovery,input.weekKey).evidenceDigest===input.evidence.witness.evidenceDigest&&
          matchesRecoveryResult(savedRecovery,existing)){
          return {weekKey:input.weekKey,idempotentReplay:true};
        }
        throw Error('Competition week is already frozen; cannot apply conflicting recovery evidence');
      }
      const evalResult=this.evaluateHeldEvidence(
        draft.holds.keys(),
        key=>draft.data(key),
        accountId=>draft.accounts.has(accountId),
        input.weekKey,input.evidence,input.now,input.assertTrustedEvidence
      );
      const {week,frozenTeams,teamsById,result,feeTally}=evalResult;
      for(const snapshot of frozenTeams){
        const snapId=snapshotKey(input.weekKey,snapshot.teamId);
        if(draft.hold(snapId))throw Error('Frozen team snapshot already exists for held week');
        draft.state(snapId,snapshot);
      }
      if(input.now<result.charterExpiresAt){
        const grants=new Map<string,WeeklyTitle[]>(),give=(account:string,title:WeeklyTitle)=>{const owned=grants.get(account)??[];if(!owned.includes(title))owned.push(title);grants.set(account,owned);};
        for(const teamId of result.wealthWinners)for(const member of frozenTeams.find(t=>t.teamId===teamId)!.members)give(member.accountId,'Merchant Champion');
        for(const teamId of result.wildernessWinners)for(const member of frozenTeams.find(t=>t.teamId===teamId)!.members)give(member.accountId,'Wilderness Champion');
        for(const account of result.topMerchants)give(account,'Top Merchant');
        for(const account of result.topHunters)give(account,'Top Hunter');
        for(const [account,titles] of grants){
          const existingTitle=draft.data<TitleGrant>(`competition:titles:${account}`);
          if(!existingTitle||existingTitle.weekKey<=input.weekKey){
            draft.state(`competition:titles:${account}`,{version:1,weekKey:input.weekKey,expiresAt:result.charterExpiresAt,titles} satisfies TitleGrant);
          }
        }
      }
      for(const teamId of result.wildernessWinners){
        const team=frozenTeams.find(t=>t.teamId===teamId)!;
        if(!draft.hold(`competition:cache:${input.weekKey}:${teamId}`)){
          queueHuntingCache(draft,{format:'TEAM_CHEST',weekKey:input.weekKey,teamId,teamName:team.name,leader:team.leader,members:team.members.map(m=>m.accountId),createdAt:input.now});
        }
      }
      if(result.wealthWinners.length){
        const due=weeklyWealthShare(feeTally);
        const beneficiaries=result.wealthWinners.flatMap(id=>teamsById.get(id)!.members)
          .sort((a,b)=>a.joinedAt-b.joinedAt||a.accountId.localeCompare(b.accountId));
        result.wealthReward=this.distributeWealthReward(draft,input.weekKey,week.cutoffAt,result.charterExpiresAt,due,beneficiaries,input.now<result.charterExpiresAt);
      }
      const validatedResult=validateResult(result,input.weekKey);
      const recovery:HeldWeekRecoveryRecord=validateRecoveryRecord({
        version:1,weekKey:input.weekKey,recoveredAt:input.now,operator:input.operator,reason,
        sourceId:preEval.preview.sourceId,witnessGeneration:preEval.preview.witnessGeneration,
        witnessObservedAt:preEval.preview.witnessObservedAt,evidenceDigest:preEval.preview.evidenceDigest,
        resultDigest:computeWeeklyResultDigest(validatedResult),
        wealthWinners:[...validatedResult.wealthWinners],wildernessWinners:[...validatedResult.wildernessWinners],
        topMerchants:[...validatedResult.topMerchants],topHunters:[...validatedResult.topHunters],
        ...(validatedResult.wealthReward?{wealthReward:{...validatedResult.wealthReward}}:{}),
      },input.weekKey);
      draft.state(resultKey(input.weekKey),validatedResult);
      draft.state(recoveryKey(input.weekKey),recovery);
      const previousLatest=draft.data<{weekKey:string}>('competition:latest');
      if(!previousLatest||input.weekKey>=previousLatest.weekKey){
        draft.state('competition:latest',{weekKey:input.weekKey});
      }
      this.reconcileHeldWeeksInDraft(draft);
      return {weekKey:input.weekKey,idempotentReplay:false};
    });
    return {
      result:this.result(input.weekKey)!,
      recovery:this.recoveryRecord(input.weekKey)!,
      idempotentReplay:receipt.idempotentReplay,
    };
  }
  private distributeWealthReward(
    draft:FinancialDraft,
    weekKey:string,
    cutoffAt:number,
    charterExpiresAt:number,
    due:number,
    beneficiaries:ReadonlyArray<{accountId:string;joinedAt:number}>,
    grantTaxExemption:boolean
  ):{due:number;paid:number;shortfall:number} {
    const available=draft.hold(ROYAL_FREE_HOLD)?.coins??0,paid=Math.min(due,available);
    const base=Math.floor(paid/beneficiaries.length),extra=paid%beneficiaries.length;
    beneficiaries.forEach((member,index)=>{
      const amount=base+(index<extra?1:0);
      draft.pay(ROYAL_FREE_HOLD,member.accountId,amount,`wealth_share:${weekKey}:${member.accountId}`);
      if(grantTaxExemption){
        const existingTax=draft.data<{week:string;start:number;end:number}>('competition:tax_free:'+member.accountId);
        if(!existingTax||existingTax.week<=weekKey){
          draft.state('competition:tax_free:'+member.accountId,{week:weekKey,start:cutoffAt,end:charterExpiresAt});
        }
      }
    });
    return {due,paid,shortfall:due-paid};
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
    this.expirePreviousCharters(draft,now);this.recordHeldWeek(draft,weekKey);draft.state(resultKey(weekKey),validateResult(held,weekKey));draft.state('competition:latest',{weekKey});this.reconcileHeldWeeksInDraft(draft);return held;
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
      const due=weeklyWealthShare(readWeeklyFees(draft.holds,weekKey));
      const beneficiaries=wealthWinners.flatMap(id=>readTeamInDraft(draft,id).members)
        .sort((a,b)=>a.joinedAt-b.joinedAt||a.accountId.localeCompare(b.accountId));
      result.wealthReward=this.distributeWealthReward(draft,weekKey,week.cutoffAt,result.charterExpiresAt,due,beneficiaries,true);
      result.charterStatus='FUNDED';
    }
    const previousLatest=draft.data<{weekKey:string}>('competition:latest');
    if(previousLatest&&previousLatest.weekKey!==weekKey){
      const prevResult=draft.data<WeeklyResult>(resultKey(previousLatest.weekKey));
      if(!prevResult||prevResult.status==='HELD')this.recordHeldWeek(draft,previousLatest.weekKey);
    }
    draft.state(resultKey(weekKey),validateResult(result,weekKey));draft.state('competition:latest',{weekKey});this.reconcileHeldWeeksInDraft(draft);return result;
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
    if(!Number.isSafeInteger(event.lifeSequence)||event.lifeSequence<1||!Number.isSafeInteger(event.now)||event.now<0||!Number.isSafeInteger(event.now+KILL_CREDIT_WINDOW_MS))throw Error('Invalid death credit identity/time');
    const {killer,victim,now}=event,attackerTeam=roster(draft,killer),victimTeam=roster(draft,victim);
    if(attackerTeam&&attackerTeam.id===victimTeam?.id)return no('SAME_TEAM');
    const attacker=readTeamMembershipInDraft(draft,killer),target=readTeamMembershipInDraft(draft,victim);
    const former=[...attacker.formerAllies.filter(m=>m.accountId===victim),...target.formerAllies.filter(m=>m.accountId===killer)].filter(m=>now<m.until);
    if(former.length)return no('FORMER_TEAMMATE',{until:Math.max(...former.map(m=>m.until))});
    if(eveningWindow(now).wildernessPeace)return no('PEACE');
    const key=`competition:credit:${victim}`,window=draft.data<CreditWindow>(key)??{version:2,victim,lastAt:0,entries:[]};
    if((window.version!==1&&window.version!==2)||window.victim!==victim||!Number.isSafeInteger(window.lastAt)||
      window.lastAt<0||!Array.isArray(window.entries))throw Error('Invalid kill credit window');
    if(now<window.lastAt)throw Error('Death credit clock regressed; hold for review');
    const active:Extract<CreditWindow,{version:2}>['entries']=[];
    for(const entry of window.entries){
      if(typeof entry?.attacker!=='string'||!entry.attacker||!Number.isSafeInteger(entry.until)||
        entry.until<(window.version===1?LEGACY_KILL_CREDIT_WINDOW_MS:KILL_CREDIT_WINDOW_MS))throw Error('Invalid kill credit entry');
      const until=window.version===1?entry.until-LEGACY_KILL_CREDIT_WINDOW_MS+KILL_CREDIT_WINDOW_MS:entry.until;
      if(now<until)active.push({attacker:entry.attacker,until});
    }
    const blocked=active.find(entry=>entry.attacker===killer);
    if(blocked)return no('RECENT_VICTIM',{until:blocked.until,teamId:attackerTeam?.id});
    draft.state(key,{version:2,victim,lastAt:now,entries:[...active,{attacker:killer,until:now+KILL_CREDIT_WINDOW_MS}]} satisfies CreditWindow);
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
