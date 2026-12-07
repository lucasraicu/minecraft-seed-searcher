import {recordCycleFundingShortage} from './treasury_policy.js';
import {queueStreakUnlock,streakNoticeFacts,type CombatTownNotice} from './combat_town_notices.js';
import {ARENA_PENDING_RESULT} from './public_holds.js';
import type {CombatLogRecord} from './combat_log_recovery.js';
import {COUNTER_WINDOW,validateEncounter,type EncounterEvidence} from './combat_encounters.js';
import {queueTrophy} from './combat_trophies.js';
import {queueCombatEffect} from './combat_effects.js';
import { FinancialGateway, type FinancialDraft, type PaymentResult, ROYAL_FREE_HOLD } from './financial_gateway.js';
import { checkedCoins } from './financial_state.js';
import {bountyScheduleForTerms,validateBountyDeadline,personalCycleTerms,eveningWindow,CURRENT_COMPETITIVE_TERMS,type CombatTermsVersion} from './competitive_policy.js';
import {WeeklyCompetition,type KillCredit} from './weekly_competition.js';
import {readTeamMembershipSnapshot} from './teams.js';
import { calculateBountyExpiry,calculatePostingFee,isBountyGracePeriod,CIVIC_BOUNTY_REQUIRED_STREAK } from './bounty_engine.js';
import { createMatch,settleMatch,cancelMatch,isRankedMatch,isValidMode,isValidStakeTier,GLORY_ELO_FLOOR,recordWithdrawal,type ArenaKind,type ArenaFormat,type ColosseumMatch,type ColosseumMode,type MatchOutcome,type PlayerSettlement,type StakeTier,type MatchTeam } from './colosseum_engine.js';
import { createInitialStreakState,processWildernessBountyKill,processStreakReset,type PlayerStreakState,type StreakKillResult } from './streak_powers.js';
import { queueRewardNotice } from './lottery_services.js';
import {
  createHuntIssuanceIntent,
  beginHuntNativeWrite,
  witnessHuntDelivery,
  recordHuntSpaceBlocked,
  recordHuntAmbiguousBlocked,
  revokeHunterAllIssuances,revokeHuntIssuance,
  revokeTargetAllIssuances,
  getHuntIssuance,
  getHunterIssuances,
  type HuntIssuanceRecord,
  type HuntDeliveryWitness,
} from './hunt_issuance.js';

interface Contribution { id:string;poster:string;amount:number;fee:number;posted:number;unlock:number;expires:number;survivalForfeited?:boolean;termsVersion?:CombatTermsVersion; }
export interface FundedBounty { target:string;episode:number;civic:number;civicExpiry:number;nextContribution:number;contributions:Contribution[];civicTermsVersion?:CombatTermsVersion; }
export interface PersonalCycle {termsVersion:CombatTermsVersion;funded:boolean;startedAt:number;civicTopupCoins:0|25;}
export interface CombatProfile { streak:PlayerStreakState;elo:number;arenaWins:number;arenaLosses:number;arenaDraws:number;arenaMatch?:string;cycle?:PersonalCycle; }
export interface ArenaEntryVitals {health:number;maxHealth:number;hunger:number;saturation:number;}
export interface PracticeReturn extends ArenaEntryVitals {version:1;matchId:string;accountId:string;lifeSequence:number;requestedAt:number;}
interface ArenaSpawnCleanup {matchId:string;accountId:string;returnLifeSequence?:number;}
export interface RankedMatchHistoryEntry {
  readonly matchId:string;
  readonly accountId:string;
  readonly kind:'RANKED';
  readonly mode:ColosseumMode;
  readonly label:string;
  readonly outcome:MatchOutcome;
  readonly outcomeText:string;
  readonly participants:readonly string[];
  readonly opponents:readonly string[];
  readonly teammates:readonly string[];
  readonly settledAtMs:number;
  readonly stake:StakeTier;
  readonly payout:number;
  readonly refund:number;
  readonly netCoinChange:number;
  readonly eloDelta:number;
  readonly initialRating:number;
  readonly newRating:number;
  readonly isDisconnected:boolean;
  readonly isEliminated:boolean;
}
const DEFAULT_RANKED_HISTORY_LIMIT=8;
const MAX_RANKED_HISTORY_LIMIT=50;
function isValidRankedPlayerSettlement(ps:unknown,stakeTier:StakeTier):ps is PlayerSettlement {
  if(!ps||typeof ps!=='object')return false;
  const r=ps as Partial<PlayerSettlement>;
  return typeof r.playerId==='string'&&r.playerId.length>0&&(r.team==='team_a'||r.team==='team_b')&&
    Number.isSafeInteger(r.initialStake)&&r.initialStake===stakeTier&&
    Number.isSafeInteger(r.payout)&&r.payout!>=0&&
    Number.isSafeInteger(r.refund)&&r.refund!>=0&&
    Number.isSafeInteger(r.netCoinChange)&&r.netCoinChange===(r.payout!+r.refund!)-r.initialStake!&&
    Number.isSafeInteger(r.initialRating)&&r.initialRating!>=GLORY_ELO_FLOOR&&
    Number.isSafeInteger(r.newRating)&&r.newRating!>=GLORY_ELO_FLOOR&&
    Number.isSafeInteger(r.ratingDelta)&&r.ratingDelta===r.newRating!-r.initialRating!&&
    typeof r.isDisconnected==='boolean'&&typeof r.isEliminated==='boolean';
}
function formatRankedOutcomeText(outcome:MatchOutcome,me:PlayerSettlement):string {
  if(outcome==='DRAW')return `Draw (${me.refund}c refund)`;
  if(me.team===outcome){
    if(me.payout>0)return `Won ${me.payout}c (${me.netCoinChange>=0?`+${me.netCoinChange}`:me.netCoinChange}c net)`;
    return `Won (forfeited, ${me.netCoinChange}c)`;
  }
  return `Lost (${me.netCoinChange}c)`;
}
function parseArenaMatchNumber(matchId:string):number|undefined {
  const m=/^arena_(\d+)$/.exec(matchId);
  if(!m)return undefined;
  const n=Number(m[1]);
  return Number.isSafeInteger(n)?n:undefined;
}
interface QueueEntry { accountId:string;mode:ArenaFormat;stake:StakeTier|null;kind?:ArenaKind;queuedAt:number;entryVitals?:ArenaEntryVitals;lifeSequence?:number; }
interface ArenaQueue { entries:QueueEntry[];nextMatch:number;nextLobby?:number; }
/**
 * Hosted lobby (one at a time). The first entrant hosts a lobby for one exact kind/format/stake;
 * only matching entrants may join until it fills (1v1: 2, 2v2: 4, FFA: 8) and starts, or its
 * 60-second timer ends. At the end an FFA starts with at least two; anything short refunds every
 * entrant in full. The record lives beside arena:queue and changes in the same transaction.
 * Restart: the timer is wall-clock and resumes; a lobby that expired while the server was down
 * resolves on the first queue tick with the same rule (start if ready, otherwise refund).
 */
export interface ArenaLobby { version:1;key:string;kind:ArenaKind|'RANKED';mode:ArenaFormat;stake:StakeTier|null;host:string;openedAt:number;expiresAt:number;generation?:number; }
export const ARENA_LOBBY='arena:lobby';
export const LOBBY_MS=60_000;
export function lobbySize(mode:ArenaFormat):number {return mode==='2v2'?4:mode==='ffa'?8:2;}
export interface ArenaLobbyView { generation:number;kind:ArenaKind|'RANKED';mode:ArenaFormat;stake:StakeTier|null;host:string;joined:readonly string[];needed:number;expiresAt:number;secondsLeft:number; }
export interface StartLobbyExpectation { readonly generation:number;readonly kind:ArenaKind|'RANKED';readonly mode:ArenaFormat;readonly stake:StakeTier|null;readonly host:string;readonly roster:readonly string[]; }
function hashRoster(roster:readonly string[]):string {
  let hash=0x811c9dc5;
  for(const item of roster){
    for(let i=0;i<item.length;i++){hash^=item.charCodeAt(i);hash=Math.imul(hash,0x01000193);}
    hash^=0xff;hash=Math.imul(hash,0x01000193);
  }
  return (hash>>>0).toString(16);
}
const entryKey=(entry:Pick<QueueEntry,'kind'|'mode'|'stake'>)=>`${entry.kind??'RANKED'}:${entry.mode}:${entry.stake??'free'}`;
export interface DeathEvidence { victim:string;killer?:string;killerLifeSequence?:number;lifeSequence:number;now:number;wilderness:boolean;serverVerified:boolean;testDeath?:boolean;encounter?:EncounterEvidence; }
interface DeathAward {holdId:string;to:string;coins:number;event:string;kind:'BOUNTY'|'ASCENSION';target?:string;combat?:CombatTownNotice;}
interface DeathOutcome {eligible:boolean;payout:number;streak:number;ascension:boolean;}
interface CapturedDeath extends DeathEvidence {policyVersion:2;credit:KillCredit;outcome:DeathOutcome;awards:DeathAward[];counter?:{target:string;episode:number;heal:boolean};}
export interface AcceptedHunt {
  readonly licenseId?: string;
  readonly hunter: string;
  readonly target: string;
  readonly episode: number;
  readonly acceptedAt: number;
  readonly cost?: number;
  readonly trackerPaid?: boolean;
  readonly issuanceId?: string;
  readonly issuanceStatus?: string;
}
const profileId=(account:string)=>`combat:profile:${account}`;
function sameArenaRoster(a:ColosseumMatch,b:ColosseumMatch):boolean {
  return a.matchId===b.matchId&&a.publicLobbyGeneration===b.publicLobbyGeneration&&a.readyProtocol===b.readyProtocol&&a.stakeTier===b.stakeTier&&a.mode===b.mode&&(a.kind??'RANKED')===(b.kind??'RANKED')&&
    JSON.stringify(a.participants.map(p=>[p.playerId,p.team,p.initialRating]))===JSON.stringify(b.participants.map(p=>[p.playerId,p.team,p.initialRating]));
}
const bountyId=(account:string)=>`combat:bounty:${account}`;
const streakReserveId=(account:string)=>`royal:streak:${account}`;
const huntKey=(hunter:string,target:string)=>`combat:hunt:${hunter}:${target}`;
const hunterLicensesKey=(hunter:string)=>`combat:hunter_licenses:${hunter}`;
const targetHuntersKey=(target:string,episode:number)=>`combat:target_hunters:${target}:${episode}`;
const ARENA_RESERVATION='arena:reservation';
function validateEntryVitals(value:ArenaEntryVitals):void {
  if(!value||![value.health,value.maxHealth,value.hunger,value.saturation].every(Number.isFinite)||value.health<=0||value.health>value.maxHealth||value.maxHealth>2048||value.hunger<0||value.hunger>20||value.saturation<0||value.saturation>20)throw Error('Casual admission needs a valid native health/food snapshot');
}
function releaseArenaReservation(draft:FinancialDraft):void {
  const reservation=draft.data<{matchId:string}>(ARENA_RESERVATION);if(!reservation)return;
  const match=draft.data<ColosseumMatch>(`arena:match:${reservation.matchId}`);
  if(!match||!['SETTLED','CANCELLED'].includes(match.state))return;
  for(const participant of match.participants){
    if(draft.hold(`arena:spawn_cleanup:${match.matchId}:${participant.playerId}`)||draft.data<{matchId:string}>(`arena:respawn:${participant.playerId}`)?.matchId===match.matchId||
      draft.data<{matchId:string}>(`arena:practice_return:${participant.playerId}`)?.matchId===match.matchId)return;
  }
  draft.removeEmpty(ARENA_RESERVATION);
}

function revokeHunterLicenses(draft:FinancialDraft,hunter:string):void {
  const targets=draft.data<string[]>(hunterLicensesKey(hunter))??[];
  for(const t of targets)draft.removeEmpty(huntKey(hunter,t));
  draft.removeEmpty(hunterLicensesKey(hunter));
  draft.removeEmpty(`combat:hunt:${hunter}`);
  revokeHunterAllIssuances(draft,hunter,draft.now);
}

function loseCounterHunt(draft:FinancialDraft,hunter:string,target:string,episode:number):void{
  draft.removeEmpty(huntKey(hunter,target));
  if(draft.data<AcceptedHunt>('combat:hunt:'+hunter)?.target===target)draft.removeEmpty('combat:hunt:'+hunter);
  const licenses=(draft.data<string[]>(hunterLicensesKey(hunter))??[]).filter(id=>id!==target);
  if(licenses.length)draft.state(hunterLicensesKey(hunter),licenses);else draft.removeEmpty(hunterLicensesKey(hunter));
  const key=targetHuntersKey(target,episode),others=(draft.data<string[]>(key)??[]).filter(id=>id!==hunter);
  if(others.length)draft.state(key,others);else draft.removeEmpty(key);
  revokeHuntIssuance(draft,hunter,target,episode,draft.now,'COUNTER_KILL');
  draft.state(`combat:counter_lost:${hunter}:${target}`,{episode});
}
function revokeTargetHunts(draft:FinancialDraft,target:string,episode:number):void {
  const hunters=draft.data<string[]>(targetHuntersKey(target,episode))??[];
  for(const h of hunters){
    draft.removeEmpty(huntKey(h,target));
    const licenses=(draft.data<string[]>(hunterLicensesKey(h))??[]).filter(t=>t!==target);
    if(licenses.length>0)draft.state(hunterLicensesKey(h),licenses);
    else draft.removeEmpty(hunterLicensesKey(h));
    const legacy=draft.data<AcceptedHunt>(`combat:hunt:${h}`);
    if(legacy?.target===target)draft.removeEmpty(`combat:hunt:${h}`);
  }
  draft.removeEmpty(targetHuntersKey(target,episode));
  revokeTargetAllIssuances(draft,target,episode,draft.now);
}

function releaseStreakReserve(draft:FinancialDraft,account:string):void {
  const reserve=draft.hold(streakReserveId(account))?.coins??0;
  if(reserve)draft.move(streakReserveId(account),ROYAL_FREE_HOLD,'ROYAL_TREASURY',reserve);
  revokeHunterLicenses(draft,account);
}

function blankBounty(target:string):FundedBounty {return {target,episode:0,civic:0,civicExpiry:0,nextContribution:1,contributions:[]};}
function validateBounty(state:FundedBounty,coins:number):FundedBounty {
  const terms=personalCycleTerms(state?.civicTermsVersion??1);
  if(!state||typeof state.target!=='string'||!Number.isSafeInteger(state.episode)||state.episode<0||![0,terms.civicHunterCoins].includes(state.civic)||!Number.isSafeInteger(state.civicExpiry)||state.civicExpiry<0||
    !Number.isSafeInteger(state.nextContribution)||state.nextContribution<1||!Array.isArray(state.contributions)||state.contributions.length>5||
    new Set(state.contributions.map(c=>c.id)).size!==state.contributions.length||state.contributions.some(c=>
      !c.id||!c.poster||![10,20,30,40,50].includes(c.amount)||c.fee!==c.amount/10||!Number.isSafeInteger(c.posted)||
      c.unlock!==c.posted+14400000||(c.survivalForfeited!==undefined&&typeof c.survivalForfeited!=='boolean'))||
    state.contributions.reduce((sum,c)=>sum+c.amount,0)>50||coins!==state.civic+state.contributions.reduce((sum,c)=>sum+c.amount,0))throw new Error('Corrupt bounty collateral');
  for(const contribution of state.contributions)validateBountyDeadline(contribution.posted,contribution.expires,contribution.termsVersion);
  return state;
}
function profile(draft:FinancialDraft,account:string,readFenced=false):CombatProfile {
  const value=draft.data<CombatProfile>(profileId(account))??{streak:createInitialStreakState(account,
    readFenced?(draft.accounts.get(account)?.displayName??(()=>{throw Error('Account not registered');})()):draft.account(account).displayName),elo:1000,arenaWins:0,arenaLosses:0,arenaDraws:0};
  if(!value.streak||value.streak.accountId!==account||!Number.isSafeInteger(value.elo)||value.elo<500||
    [value.arenaWins,value.arenaLosses,value.arenaDraws,value.streak.currentStreak,value.streak.killStreakBest,value.streak.slayerKillsTotal].some(n=>!Number.isSafeInteger(n)||n<0))throw new Error('Corrupt combat profile');
  if(value.cycle){
    const terms=personalCycleTerms(value.cycle.termsVersion);
    if(typeof value.cycle.funded!=='boolean'||!Number.isSafeInteger(value.cycle.startedAt)||value.cycle.startedAt<0||
      ![0,terms.survivalTopUpCoins].includes(value.cycle.civicTopupCoins)||(value.cycle.civicTopupCoins>0&&!value.cycle.funded))throw Error('Corrupt personal cycle');
  }
  return value;
}
function readBounty(draft:FinancialDraft,account:string):FundedBounty {
  return validateBounty(draft.data<FundedBounty>(bountyId(account))??blankBounty(account),draft.hold(bountyId(account))?.coins??0);
}
function saveBounty(draft:FinancialDraft,state:FundedBounty):void {
  const coins=state.civic+state.contributions.reduce((sum,c)=>sum+c.amount,0);
  draft.put(bountyId(state.target),'BOUNTY_ESCROW',coins,state,state.target);
}
function payNotice(draft:FinancialDraft,from:string,to:string,amount:number,event:string,kind:'BOUNTY'|'ASCENSION',target?:string,combat?:CombatTownNotice):PaymentResult {
  const payment=draft.pay(from,to,amount,`claim:${event}:${to}`);
  if(amount)queueRewardNotice(draft,{id:event,kind,accountId:to,targetId:target,amount,...payment,timestamp:draft.now,...(combat?{combat}:{})});
  return payment;
}

/** Gameplay transitions own no storage; financial gateway publishes every account,
 * escrow, progress, outcome and notification change together in the shared root. */
export class CombatServices<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>,readonly newTermsVersion:CombatTermsVersion=1,
    private readonly useCompetitionDeathCapture=false) {personalCycleTerms(newTermsVersion);}
  private get capturesCredit():boolean {return this.useCompetitionDeathCapture||this.newTermsVersion!==1;}
  private huntsPaused(now:number):boolean {return this.newTermsVersion!==1?eveningWindow(now).huntPaused:isBountyGracePeriod(now);}
  profile(account:string):CombatProfile {
    const data=this.gateway.read<CombatProfile>(profileId(account));
    return data??{streak:createInitialStreakState(account,this.gateway.engine.getAccount(account)?.displayName??account),elo:1000,arenaWins:0,arenaLosses:0,arenaDraws:0};
  }
  bounties():readonly FundedBounty[] {
    return [...this.gateway.engine.getLedger().publicHolds.values()].filter(h=>h.kind==='BOUNTY_ESCROW'&&h.holdId.startsWith('combat:bounty:')&&h.coins>0)
      .map(h=>validateBounty(this.gateway.read<FundedBounty>(h.holdId)!,h.coins));
  }
  isWanted(accountId:string,now:number):boolean {
    if(this.gateway.read(`combat:pending_death:${accountId}`))return false;
    const hold=this.gateway.engine.getLedger().publicHolds.get(bountyId(accountId));
    if(!hold||!hold.coins)return false;
    const bounty=validateBounty(this.gateway.read<FundedBounty>(hold.holdId)!,hold.coins);
    return (bounty.civic>0&&now<bounty.civicExpiry)||bounty.contributions.some(c=>now<c.expires);
  }
  isAcceptedHunter(hunter:string,target:string,now:number,episode?:number):boolean {
    if(!this.isWanted(target,now))return false;
    const bounty=this.gateway.read<FundedBounty>(bountyId(target));
    if(!bounty)return false;
    const accepted=this.gateway.read<AcceptedHunt>(huntKey(hunter,target))??this.gateway.read<AcceptedHunt>(`combat:hunt:${hunter}`);
    if(!accepted||accepted.target!==target)return false;
    return bounty.episode===accepted.episode&&(episode===undefined||episode===accepted.episode);
  }
  acceptedHunts(hunter:string,now:number):readonly AcceptedHunt[] {
    const targets=this.gateway.read<string[]>(hunterLicensesKey(hunter))??[];
    const result:AcceptedHunt[]=[];
    for(const target of targets){
      const hunt=this.gateway.read<AcceptedHunt>(huntKey(hunter,target));
      if(hunt&&this.isAcceptedHunter(hunter,target,now))result.push(hunt);
    }
    if(result.length===0){
      const legacy=this.gateway.read<AcceptedHunt>(`combat:hunt:${hunter}`);
      if(legacy&&this.isAcceptedHunter(hunter,legacy.target,now))result.push(legacy);
    }
    return result;
  }
  acceptedHunt(hunter:string,now:number):AcceptedHunt|undefined {
    const all=this.acceptedHunts(hunter,now);
    return all.length>0?all[all.length-1]:undefined;
  }
  /** Called only for a confirmed, authorized native wilderness hit. Cooldown and
   * queued benefit publish together; relogging cannot obtain another activation. */
  recordHunterHit(target:string,hunter:string,damage:number,now:number,wilderness:boolean):boolean {
    if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(now+120000))throw Error('Invalid adrenaline time');
    if(!wilderness||!Number.isFinite(damage)||damage<=0||target===hunter||this.huntsPaused(now)||
      this.isArenaAdmitted(target)||this.isArenaAdmitted(hunter)||!this.isAcceptedHunter(hunter,target,now))return false;
    const key=`combat:adrenaline:${target}`,cooldown=this.gateway.read<{until:number}>(key);
    if(cooldown&&(!Number.isSafeInteger(cooldown.until)||cooldown.until<0))throw Error('Invalid adrenaline cooldown');
    if(cooldown&&now<cooldown.until)return false;
    const life=this.gateway.read<{sequence:number;dead:boolean}>(`combat:life:${target}`);
    if(!life||life.dead)return false;
    const issuer=`adrenaline:${target}`,sequence=this.gateway.nextSequence(issuer);
    return this.gateway.transact({issuer,sequence,body:{hunter,damage,lifeSequence:life.sequence},now},draft=>{
      const currentLife=draft.data<{sequence:number;dead:boolean}>(`combat:life:${target}`),currentCooldown=draft.data<{until:number}>(key);
      if(currentLife?.sequence!==life.sequence||currentLife.dead||
        (currentCooldown&&now<currentCooldown.until)||this.isArenaAdmitted(target)||this.isArenaAdmitted(hunter)||
        !this.isAcceptedHunter(hunter,target,now))throw Error('Adrenaline eligibility changed');
      draft.state(key,{until:now+120000});
      queueCombatEffect(draft,target,{id:`adrenaline_${sequence}`,kind:'ADRENALINE',createdAt:now});
      return {queued:true};
    }).queued;
  }
  acceptHunt(hunter:string,target:string,sequence:number,now:number,isFreeRampage=false):Readonly<{accepted:boolean;target:string;licenseId:string;cost:number;issuanceId?:string}> {
    if(hunter===target||this.huntsPaused(now))throw new Error('Hunt acceptance pauses during grace');
    return this.gateway.transact({issuer:`hunt:${hunter}`,sequence,body:{target,action:isFreeRampage?'open_deputize':'accept'},now},draft=>{
      if(this.isArenaAdmitted(hunter))throw new Error('Leave the arena before accepting a hunt');
      const state=readBounty(draft,target);
      if(!this.isWanted(target,now))throw new Error('Target has no active funded bounty');
      if(isFreeRampage&&draft.data<{episode:number}>(`combat:counter_lost:${hunter}:${target}`)?.episode===state.episode)
        throw Error('This hunt was lost. Re-accept it at the Bounty Board for 2 coins.');
      if(isFreeRampage) {
        const isRampageTarget=state.civic>0||profile(draft,target).streak.currentStreak>=5;
        if(!isRampageTarget)throw new Error('Target is not in Rampage state');
      }

      const existing=draft.data<AcceptedHunt>(huntKey(hunter,target));
      const existingIssuance=getHuntIssuance(draft,hunter,target,state.episode);
      if(existing&&existing.episode===state.episode){
        return {accepted:true,target,licenseId:existing.licenseId??`hunt_${hunter}_${target}`,cost:0,issuanceId:existingIssuance?.issuanceId};
      }

      const cost=isFreeRampage?0:2;
      if(!isFreeRampage){
        draft.debit(hunter,2);
        draft.routeFee(2,'huntLicence',now);
      }

      const currentProfile=profile(draft,hunter),terms=personalCycleTerms(1);
      const required=currentProfile.streak.currentStreak<5?terms.reserveCoins:terms.ascensionCoins;
      const already=draft.hold(streakReserveId(hunter))?.coins??0;
      if(this.newTermsVersion===1&&already<required){
        const needed=required-already;
        const freeHold=draft.hold(ROYAL_FREE_HOLD)?.coins??0;
        if(freeHold<needed){
          throw new Error(`Insufficient royal treasury reserve to back hunt: required ${needed}, available ${freeHold}. You were not charged. Staff can add Treasury funds by depositing diamonds with !treasury.`);
        }
        draft.move(ROYAL_FREE_HOLD,streakReserveId(hunter),'ROYAL_TREASURY',needed,hunter);
      }

      const licenseId=isFreeRampage?`hunt_${hunter}_${target}_ep${state.episode}_free`:`hunt_${hunter}_${target}_ep${state.episode}_${now}`;
      const record:AcceptedHunt={licenseId,hunter,target,episode:state.episode,acceptedAt:now,cost,trackerPaid:true};
      draft.state(huntKey(hunter,target),record);
      draft.state(`combat:hunt:${hunter}`,record);

      const currentLicenses=draft.data<string[]>(hunterLicensesKey(hunter))??[];
      if(!currentLicenses.includes(target))draft.state(hunterLicensesKey(hunter),[...currentLicenses,target]);
      const targetHunters=draft.data<string[]>(targetHuntersKey(target,state.episode))??[];
      if(!targetHunters.includes(hunter))draft.state(targetHuntersKey(target,state.episode),[...targetHunters,hunter]);

      const issuance=createHuntIssuanceIntent(draft,{
        hunter,
        target,
        episode:state.episode,
        licenseId,
        kind:isFreeRampage?'FREE_RAMPAGE':'PAID',
        cost,
        now,
        status:'READY'
      });

      return {accepted:true,target,licenseId,cost,issuanceId:issuance.issuanceId};
    });
  }
  purchaseTracker(hunter:string,_sequence:number,now:number):Readonly<{target:string;cost:number}> {
    const accepted=this.acceptedHunt(hunter,now);if(!accepted||this.huntsPaused(now))throw new Error('Accept an active hunt outside grace first');
    return {target:accepted.target,cost:0};
  }
  postBounty(poster:string,target:string,amount:number,sequence:number,now:number):Readonly<{contributionId:string;cost:number;expires:number}> {
    if(poster===target||![10,20,30,40,50].includes(amount))throw new Error('Choose another target and a bounty of 10/20/30/40/50');
    return this.gateway.transact({issuer:`bounty:${poster}`,sequence,body:{target,amount},now},draft=>{
      draft.account(target);const state=readBounty(draft,target);
      if(!state.civic&&state.contributions.length===0)state.episode++;
      if(state.contributions.some(c=>c.expires<=now)||(state.civic&&state.civicExpiry<=now))throw new Error('Bounty expiry is being settled; reopen board');
      if(state.contributions.reduce((sum,c)=>sum+c.amount,0)+amount>50)throw new Error('Player bounty pool capped at 50 coins');
      const fee=calculatePostingFee(amount),cost=amount+fee;draft.debit(poster,cost);draft.routeFee(fee,'bountyPosting');
      const contribution:Contribution={id:`${target}_${state.nextContribution++}`,poster,amount,fee,posted:now,unlock:now+14400000,expires:bountyScheduleForTerms(now,this.newTermsVersion).expires,
        ...(this.newTermsVersion!==1?{termsVersion:this.newTermsVersion}:{})};
      state.contributions.push(contribution);saveBounty(draft,state);
      return {contributionId:contribution.id,cost,expires:contribution.expires};
    });
  }
  cancelBounty(poster:string,target:string,contributionId:string,sequence:number,now:number):Readonly<PaymentResult> {
    return this.gateway.transact({issuer:`bounty:${poster}`,sequence,body:{target,contributionId,action:'cancel'},now},draft=>{
      const state=readBounty(draft,target),contribution=state.contributions.find(c=>c.id===contributionId);
      if(!contribution||contribution.poster!==poster)throw new Error('Contribution not owned by this poster');
      if(now<contribution.unlock)throw new Error('Bounty cancellation locked for four hours');
      if(now>=contribution.expires)throw new Error('Contribution already expired');
      const payment=draft.pay(bountyId(target),poster,contribution.amount,`claim:cancel:${contributionId}`);
      state.contributions=state.contributions.filter(c=>c.id!==contributionId);saveBounty(draft,state);return payment;
    });
  }
  settleExpired(now:number):void {
    for(const pending of this.bounties()) {
      if(this.gateway.read(`combat:pending_death:${pending.target}`))continue;
      if((!pending.civic||pending.civicExpiry>now)&&pending.contributions.every(c=>c.expires>now))continue;
      const issuer=`expiry:${pending.target}`;
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{target:pending.target,due:Math.min(...pending.contributions.map(c=>c.expires),pending.civic?pending.civicExpiry:Infinity)},now},draft=>{
        if(this.newTermsVersion!==1){
          const awards:DeathAward[]=[],state=readBounty(draft,pending.target);
          this.expireCapturedBounty(draft,state,awards,`expiry_${state.target}_${draft.hold(bountyId(state.target))!.revision}`);
          let payout=0;
          for(const award of awards){payNotice(draft,award.holdId,award.to,award.coins,award.event,award.kind,award.target,award.combat);draft.removeEmpty(award.holdId);payout+=award.coins;}
          return {payout};
        }
        const state=readBounty(draft,pending.target);let payout=0;
        if(state.civic&&state.civicExpiry<=now){payout+=state.civic;state.civic=0;state.civicExpiry=0;}
        for(const contribution of state.contributions.filter(c=>c.expires<=now)) {
          const refund=contribution.survivalForfeited?contribution.amount:contribution.amount/2;
          payout+=contribution.amount-refund;
          const paid=draft.pay(bountyId(state.target),contribution.poster,refund,`claim:survival:${contribution.id}:poster`);
          queueRewardNotice(draft,{
            id:`expiry_${contribution.id}_refund`,kind:'BOUNTY',accountId:contribution.poster,amount:refund,
            ...paid,timestamp:now,combat:{expiry:'REFUND',target:state.target,episode:state.episode,forfeited:!!contribution.survivalForfeited},
          });
        }
        const survivalId=`survival_${state.target}_${issuer.split(':')[0]}_${draft.hold(bountyId(state.target))!.revision}`;
        const forfeited=state.contributions.some(c=>c.expires<=now&&c.survivalForfeited);
        if(payout)payNotice(draft,bountyId(state.target),state.target,payout,survivalId,'BOUNTY',undefined,
          {expiry:'SURVIVAL',target:state.target,episode:state.episode,forfeited});
        else if(forfeited)queueStreakUnlock(draft,survivalId,state.target,
          {expiry:'FORFEITED',target:state.target,episode:state.episode,forfeited});
        state.contributions=state.contributions.filter(c=>c.expires>now);
        if(!state.civic&&state.contributions.length===0)revokeTargetHunts(draft,state.target,state.episode);
        saveBounty(draft,state);return {payout};
      });
    }
  }
  /** An award is a liability until the saved death settles. It is deliberately
   * not a retryable account claim, which could pay before the cutoff snapshot. */
  private captureAward(draft:FinancialDraft,awards:DeathAward[],from:string,to:string,coins:number,event:string,kind:'BOUNTY'|'ASCENSION'='BOUNTY',target?:string,combat?:CombatTownNotice):void {
    if(!coins)return;
    const holdId=`combat:award:${event}:${to}`;
    if(draft.hold(holdId))throw Error('Death award identity already reserved');
    draft.move(from,holdId,'BOUNTY_ESCROW',coins,to);
    awards.push({holdId,to,coins,event,kind,...(target?{target}:{}),...(combat?{combat}:{})});
  }
  private expireCapturedBounty(draft:FinancialDraft,state:FundedBounty,awards:DeathAward[],event:string):void {
    let survival=0,forfeited=false;
    if(state.civic&&state.civicExpiry<=draft.now){
      survival=state.civic;
      const terms=personalCycleTerms(state.civicTermsVersion??1),topUp=terms.survivalTopUpCoins;
      if(topUp){
        const owner=profile(draft,state.target,true);
        if(!owner.cycle?.funded||owner.cycle.termsVersion!==terms.version||owner.cycle.civicTopupCoins!==topUp)throw Error('Civic survival top-up is not backed by its recorded cycle');
        draft.move(streakReserveId(state.target),bountyId(state.target),'BOUNTY_ESCROW',topUp,state.target);
        owner.cycle.civicTopupCoins=0;draft.state(profileId(state.target),owner);survival+=topUp;
      }
      state.civic=0;state.civicExpiry=0;
    }
    for(const contribution of state.contributions.filter(c=>c.expires<=draft.now)){
      const refund=contribution.survivalForfeited?contribution.amount:contribution.amount/2;
      this.captureAward(draft,awards,bountyId(state.target),contribution.poster,refund,`${event}_${contribution.id}_refund`,
        'BOUNTY',undefined,{expiry:'REFUND',target:state.target,episode:state.episode,forfeited:!!contribution.survivalForfeited});
      forfeited||=!!contribution.survivalForfeited;
      survival+=contribution.amount-refund;
    }
    this.captureAward(draft,awards,bountyId(state.target),state.target,survival,`${event}_survival`,
      'BOUNTY',undefined,{expiry:'SURVIVAL',target:state.target,episode:state.episode,forfeited});
    if(!survival&&forfeited)queueStreakUnlock(draft,`${event}_survival`,state.target,
      {expiry:'FORFEITED',target:state.target,episode:state.episode,forfeited});
    state.contributions=state.contributions.filter(c=>c.expires>draft.now);
    if(!state.civic&&!state.contributions.length)revokeTargetHunts(draft,state.target,state.episode);
    saveBounty(draft,state);
  }
  /** Called in the same transaction as the correlated unsafe-land receipt. */
  settleCounterDeparture(draft:FinancialDraft,record:CombatLogRecord,inFight:boolean):void{
    const hit=record.counter,owner=record.accountId,target=record.opponentAccountId;
    if(this.newTermsVersion===1||!hit?.huntEpisode||record.phase!=='READY'||record.safety?.status!=='UNSAFE'||record.counterResult||
      hit.initiator!==owner||hit.defender!==target||hit.initiatorLife!==record.lifeSequence||
      record.departedAt<hit.lastHitAt||record.departedAt>=hit.lastHitAt+COUNTER_WINDOW)throw Error('Counter departure evidence changed');
    const saved=draft.data<CombatLogRecord>('combat:disconnect:'+owner),hunt=draft.data<AcceptedHunt>(huntKey(owner,target));
    if(saved?.consequenceId!==record.consequenceId||saved.safety?.status!=='PENDING'||saved.counterResult||hunt?.episode!==hit.huntEpisode||
      !hunt||this.gateway.engine.getFencedAccounts().includes(owner))throw Error('Saved counter departure or licence changed');
    // The departure fence protects this wallet. Only this exact saved penalty can spend up to five coins.
    const wallet=draft.accounts.get(owner);if(!wallet)throw Error('Hunter wallet unavailable');
    const amount=Math.min(5,wallet.coins),event='counter_'+owner+'_'+record.lifeSequence;
    const credit=new WeeklyCompetition(this.gateway).captureCredit(draft,{victim:owner,killer:target,lifeSequence:record.lifeSequence,
      now:record.departedAt,wilderness:true,serverVerified:true});
    loseCounterHunt(draft,owner,target,hit.huntEpisode);
    if(amount){
      wallet.coins-=amount;const hold='counter:'+owner+':'+record.lifeSequence;
      draft.put(hold,'BOUNTY_ESCROW',amount);payNotice(draft,hold,target,amount,event,'BOUNTY',owner);draft.removeEmpty(hold);
    }
    const life=draft.data<{sequence:number;dead:boolean}>('combat:life:'+target);
    if(inFight&&life&&!life.dead&&life.sequence===hit.defenderLife)queueCombatEffect(draft,target,{id:event,kind:'COUNTER_HEAL',healHp:6,createdAt:record.departedAt});
    draft.state('combat:counter_notice:'+owner,{target,amount,life:record.lifeSequence});
    draft.state('combat:counter_won:'+target,{hunter:owner,amount,life:record.lifeSequence,heal:inFight&&!!life&&!life.dead&&life.sequence===hit.defenderLife});
    record.counterResult={amount,credit};
  }
  private captureCompetitiveDeath(draft:FinancialDraft,evidence:DeathEvidence):CapturedDeath {
    const {victim,killer,lifeSequence,now}=evidence;
    if(this.isArenaAdmitted(victim)||(killer&&this.isArenaAdmitted(killer)))throw Error('Arena results cannot enter wilderness death capture');
    const departure=draft.data<CombatLogRecord>('combat:disconnect:'+victim);
    const settledDeparture=departure?.phase==='EXECUTING'&&departure.lifeSequence===lifeSequence&&departure.opponentAccountId===killer?departure.counterResult:undefined;
    const credit=settledDeparture?.credit??new WeeklyCompetition(this.gateway).captureCredit(draft,evidence),awards:DeathAward[]=[],event=`kill_${victim}_${lifeSequence}`;
    if(evidence.testDeath)return {...evidence,policyVersion:2,credit,awards,
      outcome:{eligible:false,payout:0,streak:killer?profile(draft,killer).streak.currentStreak:0,ascension:false}};
    if(killer&&this.newTermsVersion===1&&this.huntsPaused(now)){
      releaseStreakReserve(draft,victim);
      const outlaw=profile(draft,victim,true);
      outlaw.streak=processStreakReset(outlaw.streak,'WILDERNESS_PVP_DEATH').newState;
      draft.state(profileId(victim),outlaw);
      return {...evidence,policyVersion:2,credit,awards,outcome:{eligible:false,payout:0,streak:0,ascension:false}};
    }
    const hit=evidence.encounter;
    let counter:CapturedDeath['counter'];
    if(killer&&hit?.huntEpisode&&evidence.serverVerified&&evidence.wilderness&&!evidence.testDeath&&
      hit.initiator===victim&&hit.defender===killer&&hit.initiatorLife===lifeSequence&&
      hit.defenderLife===evidence.killerLifeSequence&&now>=hit.lastHitAt&&now<hit.lastHitAt+COUNTER_WINDOW){
      const hunt=draft.data<AcceptedHunt>(huntKey(victim,killer));
      const life=draft.data<{sequence:number;dead:boolean}>('combat:life:'+killer);
      if(hunt?.episode===hit.huntEpisode&&life&&!life.dead&&life.sequence===hit.defenderLife){
        counter={target:killer,episode:hunt.episode,heal:true};loseCounterHunt(draft,victim,killer,hunt.episode);
      }
    }
    const target=readBounty(draft,victim);
    this.expireCapturedBounty(draft,target,awards,event);
    const outlaw=profile(draft,victim,true),victimStreak=outlaw.streak.currentStreak;
    const acceptance=killer?(draft.data<AcceptedHunt>(huntKey(killer,victim))??draft.data<AcceptedHunt>(`combat:hunt:${killer}`)):undefined;
    let payout=0;
    if(killer&&killer!==victim&&acceptance?.hunter===killer&&acceptance.target===victim&&
      acceptance.episode===target.episode&&Number.isSafeInteger(acceptance.acceptedAt)&&acceptance.acceptedAt<=now&&
      evidence.wilderness&&evidence.serverVerified&&!evidence.testDeath&&!this.huntsPaused(now)){
      const hunterTeam=readTeamMembershipSnapshot(draft,killer).teamId;
      const targetTeam=readTeamMembershipSnapshot(draft,victim).teamId;
      if(!hunterTeam||hunterTeam!==targetTeam)payout=target.civic+target.contributions.reduce((sum,c)=>sum+c.amount,0);
    }
    if(killer&&payout>0){
      this.captureAward(draft,awards,bountyId(victim),killer,payout,event,'BOUNTY',victim,{claim:true,stoppedStreak:victimStreak});
      for(const poster of new Set(target.contributions.map(c=>c.poster)))queueTrophy(draft,{key:`trophy:${poster}:${victim}:${lifeSequence}`,poster,target:victim,hunter:killer,streak:victimStreak,timestamp:now});
      target.contributions=[];
    }else{
      if(target.civic)draft.move(bountyId(victim),ROYAL_FREE_HOLD,'ROYAL_TREASURY',target.civic);
      target.contributions=target.contributions.map(c=>(c.termsVersion??1)!==1?{...c,survivalForfeited:true}:c);
    }
    target.civic=0;target.civicExpiry=0;saveBounty(draft,target);
    if(!target.contributions.length)revokeTargetHunts(draft,victim,target.episode);
    const unused=draft.hold(streakReserveId(victim))?.coins??0;
    if(unused)draft.move(streakReserveId(victim),ROYAL_FREE_HOLD,'ROYAL_TREASURY',unused);
    outlaw.streak=processStreakReset(outlaw.streak,killer?'WILDERNESS_PVP_DEATH':'WILDERNESS_PVE_DEATH').newState;
    delete outlaw.cycle;draft.state(profileId(victim),outlaw);

    let result:StreakKillResult|undefined,streak=0;
    if(killer&&credit.eligible){
      const hunter=profile(draft,killer,true),life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${killer}`);
      const alive=!!life&&!life.dead&&(evidence.killerLifeSequence===undefined||evidence.killerLifeSequence===life.sequence);
      if(alive){
        const own=readBounty(draft,killer);this.expireCapturedBounty(draft,own,awards,`${event}_own`);
        // Expiry can consume the survival top-up and update the same profile.
        const refreshed=profile(draft,killer,true);hunter.cycle=refreshed.cycle;
        if(!hunter.cycle){
          if(own.civic&&(own.civicTermsVersion??1)!==1)throw Error('Competitive civic funding has no recorded personal cycle');
          const reserve=draft.hold(streakReserveId(killer))?.coins??0;
          const legacy=reserve>0||hunter.streak.currentStreak>0||own.civic>0;
          const termsVersion=legacy?1:this.newTermsVersion,required=personalCycleTerms(termsVersion).reserveCoins;
          const free=draft.hold(ROYAL_FREE_HOLD)?.coins??0;
          const funded=legacy?reserve>0:free>=required;
          hunter.cycle={termsVersion,funded,startedAt:now,civicTopupCoins:0};
          if(!legacy&&funded)draft.move(ROYAL_FREE_HOLD,streakReserveId(killer),'ROYAL_TREASURY',required,killer);
          if(!funded&&termsVersion===CURRENT_COMPETITIVE_TERMS)recordCycleFundingShortage(draft,free,required);
        }
        const cycle=hunter.cycle,terms=personalCycleTerms(cycle.termsVersion);
        if(terms.version===CURRENT_COMPETITIVE_TERMS){
          const reserve=draft.hold(streakReserveId(killer));
          const expected=!cycle.funded?0:hunter.streak.currentStreak<CIVIC_BOUNTY_REQUIRED_STREAK?
            terms.reserveCoins:terms.ascensionCoins+cycle.civicTopupCoins;
          if((reserve?.coins??0)!==expected||(expected>0&&(reserve?.kind!=='ROYAL_TREASURY'||reserve.ownerAccountId!==killer))||
            (own.civic>0&&(own.civicTermsVersion!==terms.version||cycle.civicTopupCoins!==terms.survivalTopUpCoins))){
            throw Error('Personal streak reserve differs from the saved funding promise');
          }
        }
        result=processWildernessBountyKill(hunter.streak,{killerAccountId:killer,killerDisplayName:draft.accounts.get(killer)!.displayName,
          victimAccountId:victim,victimDisplayName:draft.accounts.get(victim)!.displayName,isEligibleWildernessBounty:true,inArena:false,
          activeCivicBountyOnKiller:own.civic,activePlayerBountyOnKiller:own.contributions.reduce((sum,c)=>sum+c.amount,0),timestamp:now,
          cashTerms:{termsVersion:cycle.termsVersion,funded:cycle.funded}});
        const combat=streakNoticeFacts(result);
        if(combat&&'milestone' in combat&&combat.milestone!==10&&(!result.isRampage||!cycle.funded)){
          queueStreakUnlock(draft,`streak_${event}`,killer,combat);
        }
        if(result.isRampage&&cycle.funded){
          if(own.civic)throw Error('Civic episode already funded');
          if(!own.contributions.length)own.episode++;
          draft.move(streakReserveId(killer),bountyId(killer),'BOUNTY_ESCROW',terms.civicHunterCoins,killer);
          own.civic=terms.civicHunterCoins;own.civicTermsVersion=cycle.termsVersion;
          own.civicExpiry=bountyScheduleForTerms(now,cycle.termsVersion).expires;
          cycle.civicTopupCoins=terms.survivalTopUpCoins;saveBounty(draft,own);
          queueRewardNotice(draft,{id:`rampage_${killer}_${lifeSequence}_${victim}`,kind:'RAMPAGE',accountId:killer,amount:terms.civicHunterCoins,paidCoins:0,pendingCoins:0,timestamp:now,combat});
        }
        if(result.isAscension){
          const ownFunds=own.civic+own.contributions.reduce((sum,c)=>sum+c.amount,0),awardHold=`ascension:${killer}`;
          const base=cycle.funded?terms.ascensionCoins:0;
          if(base)draft.move(streakReserveId(killer),awardHold,'ROYAL_TREASURY',base);
          if(ownFunds)draft.move(bountyId(killer),awardHold,'ROYAL_TREASURY',ownFunds);
          if(base+ownFunds){
            this.captureAward(draft,awards,awardHold,killer,base+ownFunds,`${event}_ascension`,'ASCENSION',undefined,combat);
          }else if(combat){
            queueStreakUnlock(draft,`streak_${event}`,killer,combat);
          }
          own.civic=0;own.civicExpiry=0;own.contributions=[];saveBounty(draft,own);revokeTargetHunts(draft,killer,own.episode);
          const remaining=draft.hold(streakReserveId(killer))?.coins??0;
          if(remaining)draft.move(streakReserveId(killer),ROYAL_FREE_HOLD,'ROYAL_TREASURY',remaining);
          delete hunter.cycle;draft.state(`combat:hall:${killer}`,result.ascensionResult!.hallOfFameEntry);
        }
        hunter.streak=result.newState;
        if(result.killRewards)queueCombatEffect(draft,killer,{id:event,kind:'KILL_REWARDS',rewards:result.killRewards,createdAt:now,streak:result.newState.currentStreak});
      }else{
        // A posthumous projectile still earns career/week credit, but cannot
        // reopen a dead incarnation's personal cycle or grant active powers.
        checkedCoins(hunter.streak.slayerKillsTotal+1,'career kills');
        hunter.streak={...hunter.streak,slayerKillsTotal:hunter.streak.slayerKillsTotal+1};
      }
      draft.state(profileId(killer),hunter);streak=hunter.streak.currentStreak;
    }else if(killer)streak=profile(draft,killer,true).streak.currentStreak;
    return {...evidence,policyVersion:2,credit,awards,...(counter?{counter}:{}),outcome:{eligible:credit.eligible,payout,streak,ascension:result?.isAscension??false}};
  }
  wildernessDeath(evidence:DeathEvidence):Readonly<{eligible:boolean;payout:number;streak:number;ascension:boolean;result?:StreakKillResult}> {
    let captured=this.gateway.read<CapturedDeath>(`combat:pending_death:${evidence.victim}`);
    if(!captured&&this.capturesCredit&&this.gateway.nextSequence(`death:${evidence.victim}`)>evidence.lifeSequence){
      return this.gateway.transact({issuer:`death:${evidence.victim}`,sequence:evidence.lifeSequence,body:{victim:evidence.victim,killer:evidence.killer},now:evidence.now},()=>{throw Error('Settled death receipt unexpectedly missing');});
    }
    if(this.capturesCredit&&!captured){this.pendingDeath(evidence);captured=this.gateway.read<CapturedDeath>(`combat:pending_death:${evidence.victim}`);}
    if(captured?.policyVersion===2){
      if(captured.lifeSequence!==evidence.lifeSequence||captured.killer!==evidence.killer||captured.now!==evidence.now)throw Error('Death settlement does not match its captured identity');
      return this.gateway.transact({issuer:`death:${captured.victim}`,sequence:captured.lifeSequence,body:{victim:captured.victim,killer:captured.killer},now:captured.now},draft=>{
        const saved=draft.data<CapturedDeath>(`combat:pending_death:${captured!.victim}`);
        if(!saved||JSON.stringify(saved)!==JSON.stringify(captured))throw Error('Captured death changed before settlement');
        if(saved.counter){
          const {target,heal}=saved.counter,amount=Math.min(5,draft.account(saved.victim).coins);
          if(amount){
            const hold=`counter:${saved.victim}:${saved.lifeSequence}`;
            draft.debit(saved.victim,amount);draft.put(hold,'BOUNTY_ESCROW',amount);
            payNotice(draft,hold,target,amount,`counter_${saved.victim}_${saved.lifeSequence}`,'BOUNTY',saved.victim);draft.removeEmpty(hold);
          }
          if(heal)queueCombatEffect(draft,target,{id:`counter_${saved.victim}_${saved.lifeSequence}`,kind:'COUNTER_HEAL',healHp:6,createdAt:saved.now});
          draft.state('combat:counter_won:'+target,{hunter:saved.victim,amount,life:saved.lifeSequence,heal});
          draft.state('combat:counter_notice:'+saved.victim,{target,amount,life:saved.lifeSequence});
        }
        for(const award of saved.awards){
          const hold=draft.hold(award.holdId);
          if(!hold||hold.kind!=='BOUNTY_ESCROW'||hold.ownerAccountId!==award.to||hold.coins!==award.coins)throw Error('Death award backing changed');
          payNotice(draft,award.holdId,award.to,award.coins,award.event,award.kind,award.target,award.combat);draft.removeEmpty(award.holdId);
        }
        return saved.outcome;
      });
    }
    if(!evidence.serverVerified||!evidence.wilderness||evidence.killer===evidence.victim)throw new Error('A verified wilderness death is required');
    const {victim,killer,now,lifeSequence}=evidence;checkedCoins(lifeSequence,'victim life');
    if(evidence.encounter)validateEncounter(evidence.encounter);
    const recovery=this.gateway.read<{consequenceId:string;lifeSequence:number;phase:string}>(`combat:disconnect:${victim}`);
    const recoveryAuthorization=recovery&&recovery.lifeSequence===lifeSequence&&['EXECUTING','DEATH_CONFIRMED','HELD'].includes(recovery.phase)?
      {accountId:victim,consequenceId:recovery.consequenceId,lifeSequence}:undefined;
    return this.gateway.transact({issuer:`death:${victim}`,sequence:lifeSequence,body:{victim,killer},now,combatLogRecovery:recoveryAuthorization},draft=>{
      const target=readBounty(draft,victim),outlaw=profile(draft,victim);
      if(this.isArenaAdmitted(victim))throw new Error('Arena results cannot claim wilderness bounties');
      if(!killer){
        releaseStreakReserve(draft,victim);
        if(target.civic)draft.move(bountyId(victim),ROYAL_FREE_HOLD,'ROYAL_TREASURY',target.civic);
        target.civic=0;target.civicExpiry=0;
        target.contributions=target.contributions.map(c=>({...c,survivalForfeited:true}));saveBounty(draft,target);
        outlaw.streak=processStreakReset(outlaw.streak,'WILDERNESS_PVE_DEATH').newState;draft.state(profileId(victim),outlaw);
        return {eligible:false,payout:0,streak:0,ascension:false};
      }
      if(isBountyGracePeriod(now)){
        releaseStreakReserve(draft,victim);
        outlaw.streak=processStreakReset(outlaw.streak,'WILDERNESS_PVP_DEATH').newState;
        draft.state(profileId(victim),outlaw);
        return {eligible:false,payout:0,streak:0,ascension:false};
      }
      const hunter=profile(draft,killer);
      if(this.isArenaAdmitted(killer))throw new Error('Arena results cannot claim wilderness bounties');
      const defendingHunt=draft.data<AcceptedHunt>(huntKey(victim,killer))??draft.data<AcceptedHunt>(`combat:hunt:${victim}`),defenderBounty=readBounty(draft,killer);
      const encounter=evidence.encounter,killerLife=draft.data<{sequence:number}>(`combat:life:${killer}`);
      const defensiveEncounter=!!encounter&&encounter.initiator===victim&&encounter.defender===killer&&encounter.initiatorLife===lifeSequence&&encounter.defenderLife===killerLife?.sequence&&now>=encounter.lastHitAt&&now<encounter.lastHitAt+10000;
      const counterKill=defensiveEncounter&&defendingHunt?.target===killer&&defendingHunt.episode===defenderBounty.episode&&
        ((defenderBounty.civic>0&&now<defenderBounty.civicExpiry)||defenderBounty.contributions.some(c=>now<c.expires));
      if(counterKill){
        releaseStreakReserve(draft,victim);
        const transferred=Math.min(5,draft.account(victim).coins);
        if(transferred){draft.debit(victim,transferred);const hold=`counter:${victim}:${lifeSequence}`;draft.put(hold,'BOUNTY_ESCROW',transferred);
          payNotice(draft,hold,killer,transferred,`counter_${victim}_${lifeSequence}`,'BOUNTY',victim);draft.removeEmpty(hold);}
        draft.removeEmpty(huntKey(victim,killer));draft.removeEmpty(`combat:hunt:${victim}`);
        const vLicenses=(draft.data<string[]>(hunterLicensesKey(victim))??[]).filter(t=>t!==killer);
        if(vLicenses.length)draft.state(hunterLicensesKey(victim),vLicenses);else draft.removeEmpty(hunterLicensesKey(victim));
        queueCombatEffect(draft,killer,{id:`counter_${victim}_${lifeSequence}`,kind:'COUNTER_HEAL',healHp:6,createdAt:now});
        outlaw.streak=processStreakReset(outlaw.streak,'WILDERNESS_PVP_DEATH').newState;draft.state(profileId(victim),outlaw);
        return {eligible:false,payout:transferred,streak:hunter.streak.currentStreak,ascension:false};
      }
      const funds=target.civic+target.contributions.reduce((sum,c)=>sum+c.amount,0);
      if((target.civic&&now>=target.civicExpiry)||target.contributions.some(c=>now>=c.expires))throw new Error('Expired bounty must settle before kill receipt');
      const event=`kill_${victim}_${lifeSequence}`;
      let result:StreakKillResult|undefined;
      if(funds) {
        const acceptance=draft.data<AcceptedHunt>(huntKey(killer,victim))??draft.data<AcceptedHunt>(`combat:hunt:${killer}`);
        if(acceptance?.target!==victim||acceptance.episode!==target.episode)throw new Error('Hunter has not accepted this bounty episode');
        const own=readBounty(draft,killer);
        result=processWildernessBountyKill(hunter.streak,{killerAccountId:killer,killerDisplayName:draft.account(killer).displayName,
          victimAccountId:victim,victimDisplayName:draft.account(victim).displayName,isEligibleWildernessBounty:true,inArena:false,
          activeCivicBountyOnKiller:own.civic,activePlayerBountyOnKiller:own.contributions.reduce((sum,c)=>sum+c.amount,0),timestamp:now});
        const combat=streakNoticeFacts(result);
        if(combat&&'milestone' in combat&&combat.milestone!==10&&!result.isRampage){
          queueStreakUnlock(draft,`streak_${event}`,killer,combat);
        }
        if(result.isRampage) {
          if(own.civic)throw new Error('Civic episode already funded');
          if(!own.civic&&own.contributions.length===0)own.episode++;
          draft.move(streakReserveId(killer),bountyId(killer),'BOUNTY_ESCROW',50,killer);
          own.civic=50;own.civicExpiry=calculateBountyExpiry(now);saveBounty(draft,own);
          queueRewardNotice(draft,{id:`rampage_${killer}_${lifeSequence}_${victim}`,kind:'RAMPAGE',accountId:killer,amount:50,paidCoins:0,pendingCoins:0,timestamp:now,combat});
        }
        if(result.isAscension) {
          const ownFunds=own.civic+own.contributions.reduce((sum,c)=>sum+c.amount,0);
          const awardHold=`ascension:${killer}`;
          draft.move(streakReserveId(killer),awardHold,'ROYAL_TREASURY',200);
          if(ownFunds)draft.move(bountyId(killer),awardHold,'ROYAL_TREASURY',ownFunds);
          payNotice(draft,awardHold,killer,200+ownFunds,`ascension_${killer}_${hunter.streak.totalAscensions+1}`,'ASCENSION',undefined,combat);
          own.civic=0;own.civicExpiry=0;own.contributions=[];saveBounty(draft,own);
          draft.state(`combat:hall:${killer}`,result.ascensionResult!.hallOfFameEntry);
        }
        hunter.streak=result.newState;draft.state(profileId(killer),hunter);
        if(result.killRewards)queueCombatEffect(draft,killer,{id:event,kind:'KILL_REWARDS',rewards:result.killRewards,createdAt:now,streak:result.newState.currentStreak});
        payNotice(draft,bountyId(victim),killer,funds,event,'BOUNTY',victim,{claim:true,stoppedStreak:outlaw.streak.currentStreak});
        for(const poster of new Set(target.contributions.map(contribution=>contribution.poster)))queueTrophy(draft,
          {key:`trophy:${poster}:${victim}:${lifeSequence}`,poster,target:victim,hunter:killer,streak:outlaw.streak.currentStreak,timestamp:now});
        target.civic=0;target.civicExpiry=0;target.contributions=[];saveBounty(draft,target);
        revokeTargetHunts(draft,victim,target.episode);
      }
      outlaw.streak=processStreakReset(outlaw.streak,'WILDERNESS_PVP_DEATH').newState;draft.state(profileId(victim),outlaw);
      releaseStreakReserve(draft,victim);
      // Keep large effects/Hall records in service state; bounded financial receipt carries result identity only.
      return {eligible:funds>0,payout:funds,streak:hunter.streak.currentStreak,ascension:result?.isAscension??false};
    });
  }
  joinArena(accountId:string,mode:ColosseumMode,stake:StakeTier,sequence:number,now:number,eligible:(account:string)=>boolean):Readonly<{queued:boolean;matchId?:string}> {
    if(!['1v1','2v2'].includes(mode)||![5,10,25].includes(stake)||!eligible(accountId))throw new Error('Arena admission unavailable');
    return this.enqueueArena({accountId,mode,stake,queuedAt:now},sequence,now,eligible);
  }
  joinCasualArena(accountId:string,mode:ColosseumMode,entryVitals:ArenaEntryVitals,sequence:number,now:number,eligible:(account:string)=>boolean):Readonly<{queued:boolean;matchId?:string}> {
    if(!['1v1','2v2'].includes(mode)||!eligible(accountId))throw Error('Casual admission unavailable');validateEntryVitals(entryVitals);
    return this.enqueueArena({accountId,mode,stake:null,kind:'CASUAL',queuedAt:now,entryVitals:{...entryVitals}},sequence,now,eligible);
  }
  joinFfaPractice(accountId:string,entryVitals:ArenaEntryVitals,sequence:number,now:number,eligible:(account:string)=>boolean):Readonly<{queued:boolean;matchId?:string}> {
    if(!eligible(accountId))throw Error('Practice is unavailable while your current arena or combat obligations are unresolved');validateEntryVitals(entryVitals);
    return this.enqueueArena({accountId,mode:'ffa',stake:null,kind:'FFA',queuedAt:now,entryVitals:{...entryVitals}},sequence,now,eligible);
  }
  private reserveArenaParticipant(draft:FinancialDraft,entry:QueueEntry,matchId:string):void {
    const p=profile(draft,entry.accountId),life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${entry.accountId}`)??{sequence:1,dead:false};
    if(p.arenaMatch||life.dead||(entry.lifeSequence!==undefined&&life.sequence!==entry.lifeSequence)||draft.data(`arena:respawn:${entry.accountId}`)||draft.data(`arena:practice_return:${entry.accountId}`)||draft.data(`combat:pending_death:${entry.accountId}`))throw Error('Previous arena/life recovery must finish before admission');
    if(entry.kind==='CASUAL'||entry.kind==='FFA')validateEntryVitals(entry.entryVitals!);
    p.arenaMatch=matchId;draft.state(profileId(entry.accountId),p);draft.state(`combat:life:${entry.accountId}`,life);
    draft.state(`arena:respawn:${entry.accountId}`,{matchId,phase:'RESERVED',lifeSequence:life.sequence});
    if(entry.entryVitals)draft.state(`arena:entry:${entry.accountId}`,{matchId,lifeSequence:life.sequence,...entry.entryVitals});
  }
  private enqueueArena(entry:QueueEntry,sequence:number,now:number,eligible:(account:string)=>boolean):Readonly<{queued:boolean;matchId?:string}> {
    const {accountId,mode,stake}=entry;
    return this.gateway.transact({issuer:`arena:${accountId}`,sequence,body:{mode,stake,...(entry.kind?{kind:entry.kind}:{})},now},draft=>{
      draft.account(accountId);const queue=draft.data<ArenaQueue>('arena:queue')??{entries:[],nextMatch:1};
      if(queue.entries.length>=64||queue.entries.some(e=>e.accountId===accountId)||profile(draft,accountId).arenaMatch||draft.data(`arena:respawn:${accountId}`)||draft.data(`arena:practice_return:${accountId}`)||
        this.pendingArenaSpawnCleanup().some(r=>r.accountId===accountId))throw Error('Account already admitted, recovering or queue full');
      if(!eligible(accountId))throw Error('Arena eligibility changed before confirmation');
      const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${accountId}`)??{sequence:1,dead:false};
      if(life.dead||draft.data(`combat:pending_death:${accountId}`))throw Error('Finish the current death/respawn before joining an arena');
      entry={...entry,lifeSequence:life.sequence};
      // Hosted lobby: an expired lobby resolves first, then this entrant joins the open lobby
      // (same kind, format and stake only) or hosts a new one when the arena is free.
      if(this.resolveExpiredLobby(draft,queue,now,eligible))throw Error('Match in progress. Wait for the arena to be free.');
      let lobby=draft.data<ArenaLobby>(ARENA_LOBBY);
      if(lobby){
        if(lobby.key!==entryKey(entry))throw Error('Another match is open. Join it or wait for it to finish.');
        if(queue.entries.length>=lobbySize(lobby.mode))throw Error('This match is full.');
      }else{
        if(this.arenaBusyIn(draft))throw Error('Match in progress. Wait for the arena to be free.');
        if(queue.entries.length)throw Error('Arena queue needs recovery before a new lobby');
        const generation=(queue.nextLobby??0)+1;
        if(!Number.isSafeInteger(generation)||generation<1)throw Error('Invalid arena lobby generation');
        queue.nextLobby=generation;
        lobby={version:1,key:entryKey(entry),kind:entry.kind??'RANKED',mode,stake,host:accountId,openedAt:now,expiresAt:now+LOBBY_MS,generation};
        draft.state(ARENA_LOBBY,lobby);
      }
      if(stake!==null)draft.debit(accountId,stake);
      draft.put(`arena:queue:${accountId}`,'ARENA_ESCROW',stake??0,undefined,accountId);queue.entries.push(entry);
      const matchId=this.reserveReadyArena(draft,queue,now,eligible,false,accountId);draft.state('arena:queue',queue);
      const admitted=matchId?draft.data<ColosseumMatch>(`arena:match:${matchId}`)?.participants.some(p=>p.playerId===accountId):false;
      return {queued:!admitted,...(matchId?{matchId}:{})};
    });
  }
  /** True while a match, its reservation or its cleanup/return obligations hold the arena. */
  private arenaBusyIn(draft:FinancialDraft):boolean {
    releaseArenaReservation(draft);
    if(draft.data(ARENA_RESERVATION))return true;
    if(draft.holds.arenaSpawnCleanups.size||draft.holds.arenaPracticeReturns.size||draft.holds.arenaPendingResults.size)return true;
    for(const key of draft.holds.arenaStakeMatches){
      const match=draft.data<ColosseumMatch>(key);
      if(match&&!['SETTLED','CANCELLED'].includes(match.state))return true;
    }
    return false;
  }
  /**
   * Lobby timer end: start a ready lobby (FFA with two or more), otherwise refund everyone and
   * close it. Entries queued before lobbies existed (no lobby record) resolve the same way.
   * Returns the started match id, if any.
   */
  private resolveExpiredLobby(draft:FinancialDraft,queue:ArenaQueue,now:number,eligible:(account:string)=>boolean):string|undefined {
    const lobby=draft.data<ArenaLobby>(ARENA_LOBBY),legacy=!lobby&&queue.entries.length>0;
    if(!legacy&&(!lobby||now<lobby.expiresAt))return;
    const matchId=this.reserveReadyArena(draft,queue,now,eligible,true);
    if(matchId)return matchId;
    const minNeeded=lobby?(lobby.mode==='ffa'?2:lobbySize(lobby.mode)):Infinity;
    const ready=lobby&&queue.entries.length>=minNeeded&&this.arenaBusyIn(draft)?queue.entries.filter(e=>eligible(e.accountId)).length>=minNeeded:false;
    // A ready lobby waiting only for arena cleanup keeps its entrants; it starts once the arena frees.
    if(ready)return;
    for(const entry of queue.entries){
      const hold=`arena:queue:${entry.accountId}`;
      draft.pay(hold,entry.accountId,entry.stake??0,`claim:queue:${entry.accountId}:${draft.hold(hold)!.createdAt}`);draft.removeEmpty(hold);
    }
    queue.entries=[];if(draft.hold(ARENA_LOBBY))draft.removeEmpty(ARENA_LOBBY);draft.state('arena:queue',queue);
    return;
  }
  private createReservedMatch(draft:FinancialDraft,queue:ArenaQueue,candidates:readonly QueueEntry[],now:number):string {
    const first=candidates[0],kind=first.kind??'RANKED',matchId=`arena_${queue.nextMatch++}`,participants=candidates.map((entry,index)=>({playerId:entry.accountId,
      team:(kind==='FFA'?`ffa_${index}`:index<candidates.length/2?'team_a':'team_b') as MatchTeam,initialRating:profile(draft,entry.accountId).elo}));
    const common={matchId,participants,createdAt:now,readyProtocol:1 as const};
    const match=createMatch(kind==='FFA'?{...common,kind,mode:'ffa',stakeTier:null}:
      kind==='CASUAL'?{...common,kind,mode:first.mode as ColosseumMode,stakeTier:null}:
      {...common,mode:first.mode as ColosseumMode,stakeTier:first.stake as StakeTier});
    const publicLobby=draft.data<ArenaLobby>(ARENA_LOBBY);
    const reserved=publicLobby?{...match,publicLobbyGeneration:publicLobby.generation??publicLobby.openedAt}:match;
    const key=`arena:match:${matchId}`;draft.put(key,'ARENA_ESCROW',0,reserved);
    for(const entry of candidates){
      if(entry.stake!==null)draft.move(`arena:queue:${entry.accountId}`,key,'ARENA_ESCROW',entry.stake);
      draft.removeEmpty(`arena:queue:${entry.accountId}`);this.reserveArenaParticipant(draft,entry,matchId);
    }
    draft.put(key,'ARENA_ESCROW',isRankedMatch(match)?match.stakeTier*candidates.length:0,reserved);
    queue.entries=queue.entries.filter(e=>!candidates.includes(e));draft.state(ARENA_RESERVATION,{matchId});
    // The lobby's match has started. Anyone left (ineligible entrants) is refunded in full.
    for(const entry of queue.entries){
      const hold=`arena:queue:${entry.accountId}`;
      draft.pay(hold,entry.accountId,entry.stake??0,`claim:queue:${entry.accountId}:${draft.hold(hold)!.createdAt}`);draft.removeEmpty(hold);
    }
    queue.entries=[];if(draft.hold(ARENA_LOBBY))draft.removeEmpty(ARENA_LOBBY);
    return matchId;
  }
  private reserveReadyArena(draft:FinancialDraft,queue:ArenaQueue,now:number,eligible:(account:string)=>boolean,expired=false,precheckedAccount?:string):string|undefined {
    if(this.arenaBusyIn(draft))return;
    if(!Array.isArray(queue.entries)||queue.entries.length>64||!Number.isSafeInteger(queue.nextMatch)||queue.nextMatch<1||!Number.isSafeInteger(queue.nextMatch+1))throw Error('Invalid arena queue');
    const groups=new Map<string,QueueEntry[]>();
    for(const entry of queue.entries){
      const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${entry.accountId}`);
      if(life?.dead||(entry.lifeSequence!==undefined&&life&&life.sequence!==entry.lifeSequence))continue;
      const key=`${entry.kind??'RANKED'}:${entry.mode}:${entry.stake??'free'}`,group=groups.get(key)??[];
      group.push(entry);
      groups.set(key,group);
    }
    // A lobby starts when full; at its timer end an FFA starts with two or more.
    // Check per-entrant eligibility only once a group has enough entrants to start.
    const need=(g:QueueEntry[])=>g[0].mode==='ffa'&&expired?Math.min(2,lobbySize('ffa')):lobbySize(g[0].mode);
    const ready:QueueEntry[][]=[];
    for(const group of groups.values()){
      const minNeeded=need(group);
      if(group.length<minNeeded)continue;
      const eligibleEntries=group.filter(entry=>entry.accountId===precheckedAccount||eligible(entry.accountId));
      if(eligibleEntries.length>=minNeeded)ready.push(eligibleEntries.slice(0,lobbySize(group[0].mode)));
    }
    ready.sort((a,b)=>a[a.length-1].queuedAt-b[b.length-1].queuedAt||queue.entries.indexOf(a[0])-queue.entries.indexOf(b[0]));
    const candidates=ready[0];if(!candidates)return;
    return this.createReservedMatch(draft,queue,candidates,now);
  }
  /** Host-only early/explicit start of an open lobby. Revalidates exact displayed
   * generation, kind, mode, stake, host, roster, non-expiry, and live eligibility
   * inside one financial transaction; any mismatch leaves funding unchanged. */
  startArenaLobby(
    actorAccountId:string,
    expected:StartLobbyExpectation,
    sequence:number,
    now:number,
    eligible:(account:string)=>boolean
  ):Readonly<{started:boolean;matchId:string}> {
    if(!expected||!Number.isSafeInteger(expected.generation)||expected.generation<1||
      !['RANKED','CASUAL','FFA'].includes(expected.kind)||!['1v1','2v2','ffa'].includes(expected.mode)||
      typeof expected.host!=='string'||!expected.host||!Array.isArray(expected.roster)||
      expected.roster.length<2||expected.roster.length>8||new Set(expected.roster).size!==expected.roster.length){
      throw Error('Invalid lobby start expectation');
    }
    const body={
      action:'start_now',
      generation:expected.generation,
      kind:expected.kind,
      mode:expected.mode,
      stake:expected.stake,
      host:expected.host,
      count:expected.roster.length,
      rosterHash:hashRoster(expected.roster),
    };
    return this.gateway.transact({issuer:`arena_start:${actorAccountId}`,sequence,body,now},draft=>{
      const lobby=draft.data<ArenaLobby>(ARENA_LOBBY);
      if(!lobby)throw Error('Open lobby is closed');
      if(now>=lobby.expiresAt)throw Error('Lobby timer already expired; reopen to review');
      const generation=lobby.generation??lobby.openedAt;
      if(generation!==expected.generation)throw Error('Open lobby changed; reopen to review');
      if(lobby.kind!==expected.kind||lobby.mode!==expected.mode||lobby.stake!==expected.stake)throw Error('Open lobby mode or stake changed');
      if(lobby.host!==actorAccountId||expected.host!==actorAccountId)throw Error('Only the current lobby host can start this lobby');
      const queue=draft.data<ArenaQueue>('arena:queue')??{entries:[],nextMatch:1};
      if(!Array.isArray(queue.entries)||queue.entries.length>64||!Number.isSafeInteger(queue.nextMatch)||queue.nextMatch<1||!Number.isSafeInteger(queue.nextMatch+1))throw Error('Invalid arena queue');
      const minNeeded=lobby.mode==='ffa'?2:lobbySize(lobby.mode);
      const maxAllowed=lobbySize(lobby.mode);
      if(queue.entries.length<minNeeded||queue.entries.length>maxAllowed)throw Error('Lobby does not have enough entrants to start');
      if(queue.entries.length!==expected.roster.length||queue.entries.some((e,i)=>e.accountId!==expected.roster[i])){
        throw Error('Open lobby roster changed; reopen to review');
      }
      if(this.arenaBusyIn(draft))throw Error('Match in progress. Wait for the arena to be free.');
      for(const entry of queue.entries){
        const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${entry.accountId}`);
        if(!eligible(entry.accountId)||life?.dead||(entry.lifeSequence!==undefined&&life&&life.sequence!==entry.lifeSequence)){
          throw Error('An entrant is no longer eligible; reopen lobby to review');
        }
      }
      const matchId=this.createReservedMatch(draft,queue,queue.entries,now);
      draft.state('arena:queue',queue);
      return {started:true,matchId};
    });
  }
  advanceArenaQueue(now:number,eligible:(account:string)=>boolean):string|undefined {
    const queue=this.gateway.read<ArenaQueue>('arena:queue'),lobby=this.gateway.read<ArenaLobby>(ARENA_LOBBY);
    const expired=lobby?now>=lobby.expiresAt:!!queue?.entries.length;
    if(!queue?.entries.length&&!expired)return;
    if(!expired){
      if(this.arenaBusy())return;
      const groups=new Map<string,QueueEntry[]>();
      for(const entry of queue!.entries){const key=entryKey(entry),group=groups.get(key)??[];group.push(entry);groups.set(key,group);}
      let ready=false;
      for(const group of groups.values()){
        const minNeeded=lobbySize(group[0].mode);
        if(group.length<minNeeded)continue;
        let count=0;
        for(const entry of group)if(eligible(entry.accountId)&&++count>=minNeeded){ready=true;break;}
        if(ready)break;
      }
      if(!ready)return;
    }
    const issuer='arena_queue_advance';
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{at:now},now},draft=>{
      const current=draft.data<ArenaQueue>('arena:queue')??{entries:[],nextMatch:1};
      if(expired){
        const started=this.resolveExpiredLobby(draft,current,now,eligible);
        draft.state('arena:queue',current);return {matchId:started??null};
      }
      const matchId=this.reserveReadyArena(draft,current,now,eligible);draft.state('arena:queue',current);return {matchId:matchId??null};
    }).matchId??undefined;
  }
  /** Read-only and audit-free. True when no lobby is saved and the queue is empty: advanceArenaQueue()
   * then returns without a transaction and there is no lobby to announce or cancel. Any read failure
   * answers false so the caller keeps the authoritative path. */
  arenaQueueIdle():boolean {
    try{return !this.gateway.read<ArenaLobby>(ARENA_LOBBY)&&!this.gateway.read<ArenaQueue>('arena:queue')?.entries.length;}
    catch{return false;}
  }
  /** The open lobby, for the attendant. Undefined when none is open. */
  arenaLobby(now:number):ArenaLobbyView|undefined {
    const lobby=this.gateway.read<ArenaLobby>(ARENA_LOBBY);if(!lobby)return;
    const joined=(this.gateway.read<ArenaQueue>('arena:queue')?.entries??[]).map(e=>e.accountId);
    return {generation:lobby.generation??lobby.openedAt,kind:lobby.kind,mode:lobby.mode,stake:lobby.stake,host:lobby.host,joined,needed:lobbySize(lobby.mode),expiresAt:lobby.expiresAt,
      secondsLeft:Math.max(0,Math.ceil((lobby.expiresAt-now)/1000))};
  }
  /** O(1) indexed lookup of the currently reserved arena match ID, if any. */
  reservedArenaMatchId():string|undefined {
    const reservation=this.gateway.read<{matchId?:unknown}>(ARENA_RESERVATION);
    return typeof reservation?.matchId==='string'&&reservation.matchId?reservation.matchId:undefined;
  }
  /** A match, its reservation or its cleanup holds the arena: nobody can host. */
  arenaBusy():boolean {
    return !!this.gateway.read(ARENA_RESERVATION)||this.matches().length>0||this.pendingArenaSpawnCleanup().length>0||this.pendingPracticeReturns().length>0;
  }
  matches():readonly ColosseumMatch[] {
    const holds=this.gateway.engine.getLedger().publicHolds;
    const candidateIds=new Set<string>();
    const reservedId=this.reservedArenaMatchId();
    if(reservedId){
      const hold=holds.get(`arena:match:${reservedId}`);
      if(hold&&hold.kind==='ARENA_ESCROW'&&hold.status==='HELD')candidateIds.add(hold.holdId);
    }
    for(const key of holds.arenaPendingResults){
      const matchHold=holds.get(`arena:match:${key.slice(ARENA_PENDING_RESULT.length)}`);
      if(matchHold&&matchHold.kind==='ARENA_ESCROW'&&matchHold.status==='HELD')candidateIds.add(matchHold.holdId);
    }
    for(const key of holds.arenaStakeMatches)candidateIds.add(key);
    const live:ColosseumMatch[]=[];
    for(const holdId of candidateIds){
      const match=this.gateway.read<ColosseumMatch>(holdId);
      if(match&&!['SETTLED','CANCELLED'].includes(match.state))live.push(match);
    }
    return live;
  }
  /** Read-only owned-participant settled ranked match history from existing zero-coin ARENA_ESCROW holds.
   * Excludes cancelled, casual/FFA, in-flight, unrelated, partial and unavailable rows.
   * Bounded newest-first query (default 8, capped at 50) with deterministic tie ordering. */
  rankedHistory(accountId:string,limit=DEFAULT_RANKED_HISTORY_LIMIT):readonly RankedMatchHistoryEntry[] {
    if(typeof accountId!=='string'||!accountId)return Object.freeze([]);
    if(typeof limit!=='number'||!Number.isFinite(limit)||limit<=0)return Object.freeze([]);
    const maxResults=Math.min(MAX_RANKED_HISTORY_LIMIT,Math.floor(limit));
    if(maxResults<=0)return Object.freeze([]);
    const holds=this.gateway.engine.getLedger()?.publicHolds;
    if(!holds)return Object.freeze([]);
    const rows:Array<{createdAt:number;entry:RankedMatchHistoryEntry}>=[];
    for(const hold of holds.values()){
      if(!hold.holdId.startsWith('arena:match:')||hold.kind!=='ARENA_ESCROW'||hold.coins!==0||(hold.status!=='HELD'&&hold.status!=='SETTLED'))continue;
      const matchId=hold.holdId.slice('arena:match:'.length);
      if(!matchId)continue;
      let match:ColosseumMatch|undefined;
      try{match=this.gateway.read<ColosseumMatch>(hold.holdId);}catch{continue;}
      if(!match||typeof match!=='object'||match.matchId!==matchId||match.state!=='SETTLED')continue;
      if(!isRankedMatch(match)||!isValidMode(match.mode)||!isValidStakeTier(match.stakeTier))continue;
      if(match.outcome!=='team_a'&&match.outcome!=='team_b'&&match.outcome!=='DRAW')continue;
      const settlement=match.settlement;
      if(!settlement||typeof settlement!=='object'||settlement.matchId!==matchId||settlement.mode!==match.mode||
        settlement.stakeTier!==match.stakeTier||(settlement.kind!==undefined&&settlement.kind!=='RANKED')||settlement.outcome!==match.outcome)continue;
      const settledAtMs=Number.isSafeInteger(match.settledAt)&&(match.settledAt as number)>=0?(match.settledAt as number):
        Number.isSafeInteger(settlement.settledAt)&&settlement.settledAt>=0?settlement.settledAt:undefined;
      if(settledAtMs===undefined)continue;
      const expectedPlayers=match.mode==='1v1'?2:4;
      if(!Array.isArray(match.participants)||!Array.isArray(settlement.playerSettlements)||
        match.participants.length!==expectedPlayers||settlement.playerSettlements.length!==expectedPlayers)continue;
      if(!settlement.playerSettlements.every(ps=>isValidRankedPlayerSettlement(ps,match.stakeTier)))continue;
      const seenIds=new Set(settlement.playerSettlements.map(ps=>ps.playerId));
      if(seenIds.size!==expectedPlayers)continue;
      if(!match.participants.every((p,i)=>!!p&&typeof p==='object'&&p.playerId===settlement.playerSettlements[i].playerId&&p.team===settlement.playerSettlements[i].team))continue;
      const me=settlement.playerSettlements.find(ps=>ps.playerId===accountId);
      if(!me)continue;
      const createdAt=Number.isSafeInteger(match.createdAt)&&match.createdAt>=0?match.createdAt:0;
      const entry:RankedMatchHistoryEntry=Object.freeze({
        matchId,
        accountId,
        kind:'RANKED',
        mode:match.mode,
        label:`Ranked ${match.mode}`,
        outcome:settlement.outcome,
        outcomeText:formatRankedOutcomeText(settlement.outcome,me),
        participants:Object.freeze(settlement.playerSettlements.map(ps=>ps.playerId)),
        opponents:Object.freeze(settlement.playerSettlements.filter(ps=>ps.team!==me.team).map(ps=>ps.playerId)),
        teammates:Object.freeze(settlement.playerSettlements.filter(ps=>ps.team===me.team&&ps.playerId!==accountId).map(ps=>ps.playerId)),
        settledAtMs,
        stake:match.stakeTier,
        payout:me.payout,
        refund:me.refund,
        netCoinChange:me.netCoinChange,
        eloDelta:me.ratingDelta,
        initialRating:me.initialRating,
        newRating:me.newRating,
        isDisconnected:me.isDisconnected,
        isEliminated:me.isEliminated,
      });
      rows.push({createdAt,entry});
    }
    rows.sort((a,b)=>{
      if(b.entry.settledAtMs!==a.entry.settledAtMs)return b.entry.settledAtMs-a.entry.settledAtMs;
      if(b.createdAt!==a.createdAt)return b.createdAt-a.createdAt;
      const aNum=parseArenaMatchNumber(a.entry.matchId),bNum=parseArenaMatchNumber(b.entry.matchId);
      if(aNum!==undefined&&bNum!==undefined&&bNum!==aNum)return bNum-aNum;
      return b.entry.matchId>a.entry.matchId?1:b.entry.matchId<a.entry.matchId?-1:0;
    });
    return Object.freeze(rows.slice(0,maxResults).map(r=>r.entry));
  }
  savePracticeState(updated:ColosseumMatch,now:number):void {
    if(isRankedMatch(updated)||!['QUEUED','STAGING','ACTIVE'].includes(updated.state))throw Error('Only a current casual admission phase can be saved here');
    const key=`arena:match:${updated.matchId}`,issuer=`arena_phase:${updated.matchId}`,order=['QUEUED','STAGING','ACTIVE'];
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{phase:updated.state,at:now},now},draft=>{
      const current=draft.data<ColosseumMatch>(key);
      if(!current||!sameArenaRoster(current,updated)||isRankedMatch(current)||!order.includes(current.state)||order.indexOf(updated.state)<order.indexOf(current.state)||
        current.participants.some((p,i)=>(p.isEliminated&&!updated.participants[i].isEliminated)||(p.isWithdrawn&&!updated.participants[i].isWithdrawn)))throw Error('Casual phase or participation regressed');
      draft.put(key,'ARENA_ESCROW',0,updated);return {saved:true};
    });
  }
  /** Publish inactive participation and protected return before a native
   * teleport/health write. This transition never damages or kills a player. */
  withdrawPractice(accountId:string,sequence:number,now:number):ColosseumMatch {
    const matchId=this.profile(accountId).arenaMatch;if(!matchId)throw Error('No casual round is assigned to this player');
    const issuer=`arena_withdraw:${accountId}`;
    this.gateway.transact({issuer,sequence,body:{matchId},now},draft=>{
      const match=draft.data<ColosseumMatch>(`arena:match:${matchId}`),entry=draft.data<ArenaEntryVitals&{matchId:string;lifeSequence:number}>(`arena:entry:${accountId}`),
        life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${accountId}`),marker=draft.data<{matchId:string;phase:string;lifeSequence:number}>(`arena:respawn:${accountId}`);
      if(!match||isRankedMatch(match)||!entry||entry.matchId!==matchId||!marker||marker.matchId!==matchId||!['RESERVED','STAGING','ADMITTED'].includes(marker.phase)||!life||life.dead||life.sequence!==entry.lifeSequence||marker.lifeSequence!==life.sequence)throw Error('Casual life or admission changed before withdrawal');
      validateEntryVitals(entry);const updated=recordWithdrawal(match,accountId,now);
      draft.put(`arena:match:${matchId}`,'ARENA_ESCROW',0,updated);
      if(marker.phase==='RESERVED')draft.state(`arena:respawn:${accountId}`,{...marker,phase:'WITHDRAWN'});
      else{
        const pending:PracticeReturn={version:1,matchId,accountId,lifeSequence:life.sequence,requestedAt:now,health:entry.health,maxHealth:entry.maxHealth,hunger:entry.hunger,saturation:entry.saturation};
        draft.state(`arena:practice_return:${accountId}`,pending);draft.state(`arena:respawn:${accountId}`,{...marker,phase:'RETURN_PENDING'});
      }
      return {matchId,withdrawn:true};
    });
    return this.gateway.read<ColosseumMatch>(`arena:match:${matchId}`)!;
  }
  pendingPracticeReturns():readonly PracticeReturn[] {
    return [...this.gateway.engine.getLedger().publicHolds.arenaPracticeReturns].map(key=>{
      const record=this.gateway.read<PracticeReturn>(key);
      if(!record||record.version!==1||key!==`arena:practice_return:${record.accountId}`||!record.matchId||!Number.isSafeInteger(record.lifeSequence)||record.lifeSequence<1||!Number.isSafeInteger(record.requestedAt)||record.requestedAt<0)throw Error('Invalid saved casual return');
      validateEntryVitals(record);return record;
    });
  }
  practiceTransportProtected(accountId:string):boolean {
    const marker=this.gateway.read<{phase:string}>(`arena:respawn:${accountId}`);
    return marker?.phase==='STAGING'||marker?.phase==='RETURN_PENDING';
  }
  isPracticeReturnPending(accountId:string):boolean {return this.gateway.read(`arena:practice_return:${accountId}`)!==undefined;}
  acknowledgePracticeReturn(accountId:string,matchId:string,lifeSequence:number,now:number,assertNativeReturned:()=>void):void {
    assertNativeReturned();const issuer=`arena_return:${accountId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{matchId,lifeSequence},now},draft=>{
      assertNativeReturned();const key=`arena:practice_return:${accountId}`,record=draft.data<PracticeReturn>(key),marker=draft.data<{matchId:string;phase:string;lifeSequence:number}>(`arena:respawn:${accountId}`),life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${accountId}`);
      if(!record||record.matchId!==matchId||record.lifeSequence!==lifeSequence||marker?.matchId!==matchId||marker.phase!=='RETURN_PENDING'||marker.lifeSequence!==lifeSequence||life?.sequence!==lifeSequence||life.dead)throw Error('Native casual return does not match the protected incarnation');
      draft.removeEmpty(key);
      // Keep the old round identity until it settles. It blocks a new admission
      // without treating a successfully returned player as an active fighter.
      const match=draft.data<ColosseumMatch>(`arena:match:${matchId}`);
      if(match&&['SETTLED','CANCELLED'].includes(match.state))draft.removeEmpty(`arena:respawn:${accountId}`);
      else draft.state(`arena:respawn:${accountId}`,{...marker,phase:'WITHDRAWN'});
      releaseArenaReservation(draft);return {returned:true};
    });
  }
  cancelQueue(accountId:string,now:number):void {
    const queue=this.gateway.read<ArenaQueue>('arena:queue');if(!queue?.entries.some(e=>e.accountId===accountId))return;
    const issuer=`arena_queue_cancel:${accountId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{accountId},now},draft=>{
      const state=draft.data<ArenaQueue>('arena:queue')!,entry=state.entries.find(e=>e.accountId===accountId);
      if(!entry)return {refunded:0};
      draft.pay(`arena:queue:${accountId}`,accountId,entry.stake??0,`claim:queue:${accountId}:${draft.hold(`arena:queue:${accountId}`)!.createdAt}`);
      draft.removeEmpty(`arena:queue:${accountId}`);state.entries=state.entries.filter(e=>e.accountId!==accountId);draft.state('arena:queue',state);
      // The last entrant leaving closes the lobby so anyone can host again.
      if(!state.entries.length){
        if(draft.hold(ARENA_LOBBY))draft.removeEmpty(ARENA_LOBBY);
      }else{
        const lobby=draft.data<ArenaLobby>(ARENA_LOBBY);
        if(lobby&&lobby.host===accountId)draft.state(ARENA_LOBBY,{...lobby,host:state.entries[0].accountId});
      }
      return {refunded:entry.stake??0};
    });
  }
  isArenaAdmitted(accountId:string):boolean {
    const marker=this.gateway.read<{phase:string;matchId:string;lifeSequence:number}>(`arena:respawn:${accountId}`);
    if(!marker)return !!this.profile(accountId).arenaMatch; // Preserve older admitted records conservatively.
    if(!['RESERVED','STAGING','ADMITTED','DEAD','RETURN_PENDING','WITHDRAWN'].includes(marker.phase)||typeof marker.matchId!=='string'||!marker.matchId||
      !Number.isSafeInteger(marker.lifeSequence)||marker.lifeSequence<1)throw Error('Invalid arena admission record');
    return marker.phase!=='RESERVED'&&marker.phase!=='WITHDRAWN';
  }
  isCurrentArenaReservation(accountId:string,matchId:string):boolean {
    const marker=this.gateway.read<{phase:string;matchId:string;lifeSequence:number}>(`arena:respawn:${accountId}`);
    const life=this.gateway.read<{sequence:number;dead:boolean}>(`combat:life:${accountId}`);
    return !!marker&&marker.matchId===matchId&&['RESERVED','STAGING','ADMITTED'].includes(marker.phase)&&!!life&&life.dead===false&&
      Number.isSafeInteger(marker.lifeSequence)&&marker.lifeSequence>0&&life.sequence===marker.lifeSequence;
  }
  readyArenaStake(matchId:string):number {
    const key=`arena:match:${matchId}`,match=this.gateway.read<ColosseumMatch>(key);
    if(this.reservedArenaMatchId()!==matchId||match?.readyProtocol!==1||match.state!=='QUEUED')
      throw Error('Arena Ready reservation changed');
    const stake=isRankedMatch(match)?match.stakeTier:0;
    if(this.gateway.engine.getLedger().publicHolds.get(key)?.coins!==stake*match.participants.length)
      throw Error('Arena collateral is unavailable');
    return stake;
  }
  markReadyArenaArmAttempt(matchId:string,accountId:string,now:number):void {
    const issuer=`arena_arm:${matchId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{accountId},now},draft=>{
      const match=draft.data<ColosseumMatch>(`arena:match:${matchId}`),key=`arena:respawn:${accountId}`;
      const marker=draft.data<{matchId:string;phase:string;lifeSequence:number}>(key);
      const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${accountId}`);
      if(match?.readyProtocol!==1||match.state!=='QUEUED'||!match.participants.some(p=>p.playerId===accountId)||
        marker?.matchId!==matchId||marker.phase!=='RESERVED'||!life||life.dead||life.sequence!==marker.lifeSequence)
        throw Error('Arena ARM identity or life changed');
      draft.state(key,{...marker,nativeArmAttempted:true});
      return {prepared:true};
    });
  }
  refreshPracticeEntry(accountId:string,entryVitals:ArenaEntryVitals,now:number):void {
    validateEntryVitals(entryVitals);const issuer=`arena_entry:${accountId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{at:now},now},draft=>{
      const marker=draft.data<{matchId:string;phase:string;lifeSequence:number}>(`arena:respawn:${accountId}`),life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${accountId}`);
      const match=marker&&draft.data<ColosseumMatch>(`arena:match:${marker.matchId}`),participant=match?.participants.find(p=>p.playerId===accountId);
      if(!marker||marker.phase!=='RESERVED'||!life||life.dead||life.sequence!==marker.lifeSequence||!match||isRankedMatch(match)||!['QUEUED','STAGING'].includes(match.state)||
        !participant||participant.isEliminated||participant.isWithdrawn||participant.isDisconnected)throw Error('Casual entry snapshot can only be refreshed before native admission');
      draft.state(`arena:entry:${accountId}`,{matchId:marker.matchId,lifeSequence:life.sequence,...entryVitals});return {saved:true};
    });
  }
  /** Commit transport intent before native teleport. A reservation alone must
   * never restore stale queued health or move an outside waiting player. */
  preparePracticeTransport(matchId:string,accountIds:readonly string[],now:number):void {
    if(!accountIds.length||new Set(accountIds).size!==accountIds.length)throw Error('Invalid practice transport group');
    const issuer=`arena_transport:${matchId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{at:now},now},draft=>{
      const match=draft.data<ColosseumMatch>(`arena:match:${matchId}`);
      if(!match||isRankedMatch(match)||!['QUEUED','STAGING'].includes(match.state))throw Error('Practice transport phase changed');
      for(const id of accountIds){
        const participant=match.participants.find(p=>p.playerId===id),marker=draft.data<{matchId:string;phase:string;lifeSequence:number}>(`arena:respawn:${id}`),life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${id}`),entry=draft.data<ArenaEntryVitals&{matchId:string;lifeSequence:number}>(`arena:entry:${id}`);
        if(!participant||participant.isEliminated||participant.isWithdrawn||participant.isDisconnected||!marker||marker.matchId!==matchId||marker.phase!=='RESERVED'||!life||life.dead||life.sequence!==marker.lifeSequence||!entry||entry.matchId!==matchId||entry.lifeSequence!==life.sequence)throw Error('Practice transport identity or life changed');
        validateEntryVitals(entry);draft.state(`arena:respawn:${id}`,{...marker,phase:'STAGING'});
      }
      return {prepared:true};
    });
  }
  prepareRankedTransport(matchId:string,accountId:string,now:number):void {
    const issuer=`arena_transport:${matchId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{accountId},now},draft=>{
      const match=draft.data<ColosseumMatch>(`arena:match:${matchId}`),key=`arena:respawn:${accountId}`;
      const marker=draft.data<{matchId:string;phase:string;lifeSequence:number}>(key);
      const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${accountId}`);
      if(!match||!isRankedMatch(match)||match.readyProtocol!==1||match.state!=='QUEUED'||
        !match.participants.some(p=>p.playerId===accountId)||marker?.matchId!==matchId||marker.phase!=='RESERVED'||
        !life||life.dead||life.sequence!==marker.lifeSequence)throw Error('Ranked transport identity or life changed');
      draft.state(key,{...marker,phase:'STAGING',rankedTransport:true});
      return {prepared:true};
    });
  }
  activateArenaAdmission(matchId:string,now:number,accountIds?:readonly string[]):void {
    const issuer=`arena_admission:${matchId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{matchId},now},draft=>{
      const match=draft.data<ColosseumMatch>(`arena:match:${matchId}`);
      if(!match||draft.hold(`arena:match:${matchId}`)?.coins!==(isRankedMatch(match)?match.stakeTier*match.participants.length:0))throw Error('Arena collateral is unavailable');
      if(accountIds&&(match.kind!=='FFA'||!accountIds.length||new Set(accountIds).size!==accountIds.length||accountIds.some(id=>!match.participants.some(p=>p.playerId===id))))throw Error('Individual admission is reserved for current FFA participants');
      for(const participant of match.participants){
        if(accountIds&&!accountIds.includes(participant.playerId))continue;
        if(participant.isEliminated||participant.isDisconnected||participant.isWithdrawn)continue;
        if(!this.isCurrentArenaReservation(participant.playerId,matchId))throw Error('Arena reservation or player life changed before staging');
        const key=`arena:respawn:${participant.playerId}`,marker=draft.data<{phase:string}>(key)!;
        draft.state(key,{...marker,phase:'ADMITTED'});
      }
      return {staged:true};
    });
  }
  recordArenaDeath(accountId:string,now:number):void {
    const marker=this.gateway.read<{matchId:string;phase:string;lifeSequence:number}>(`arena:respawn:${accountId}`);
    if(!marker)return;
    // Arena and wilderness deaths share the native life sequence. Record a
    // zero-award arena receipt in that same cursor, otherwise a later wilderness
    // death skips a financial sequence and its legitimate payout is fenced.
    const issuer=`death:${accountId}`;
    this.gateway.transact({issuer,sequence:marker.lifeSequence,body:{victim:accountId,arenaMatch:marker.matchId},now},draft=>{
      const saved=draft.data<typeof marker>(`arena:respawn:${accountId}`);
      const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${accountId}`);
      if(!saved||saved.matchId!==marker.matchId||!life||life.sequence!==marker.lifeSequence)throw Error('Arena death identity changed');
      if(saved.phase==='DEAD')return {recorded:true};
      if(saved.phase!=='ADMITTED')throw Error('Invalid arena respawn phase');
      draft.state(`arena:respawn:${accountId}`,{...saved,phase:'DEAD'});
      draft.state(`combat:life:${accountId}`,{...life,dead:true});return {recorded:true};
    });
  }
  beginLife(accountId:string,respawn:boolean,now:number):number {
    checkedCoins(now,'life timestamp');if(!Number.isSafeInteger(now+30000))throw Error('Invalid respawn shield deadline');
    const key=`combat:life:${accountId}`,existing=this.gateway.read<{sequence:number;dead:boolean}>(key);
    if(existing&&!respawn)return existing.sequence;
    const issuer=`life:${accountId}`;
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{respawn},now},draft=>{
      const previous=draft.data<{sequence:number;dead:boolean}>(key);
      if(previous&&!previous.dead)return {sequence:previous.sequence};
      const sequence=(previous?.sequence??0)+1;checkedCoins(sequence,'player incarnation');
      const arena=draft.data<{phase:string}>(`arena:respawn:${accountId}`);
      if(respawn&&arena?.phase==='DEAD')draft.removeEmpty(`arena:respawn:${accountId}`);
      draft.state(key,{sequence,dead:false,...(this.newTermsVersion!==1&&respawn?{spawnedAt:now,shieldUntil:now+30000}:{})});releaseArenaReservation(draft);return {sequence};
    }).sequence;
  }
  respawnShieldUntil(accountId:string,now:number):number|undefined {
    checkedCoins(now,'shield observation time');
    const life=this.gateway.read<{sequence:number;dead:boolean;spawnedAt?:number;shieldUntil?:number}>(`combat:life:${accountId}`);
    if(life?.shieldUntil===undefined)return;
    if(!Number.isSafeInteger(life.spawnedAt)||life.spawnedAt!<0||!Number.isSafeInteger(life.shieldUntil)||life.shieldUntil!==life.spawnedAt!+30000)throw Error('Invalid respawn shield checkpoint');
    return !life.dead&&now<life.shieldUntil?life.shieldUntil:undefined;
  }
  /** The native producer calls this only after an authorized outgoing hit, never
   * on menu opens, joining, relogging, rejected attacks or incoming damage. */
  breakRespawnShield(accountId:string,lifeSequence:number,now:number):void {
    if(this.respawnShieldUntil(accountId,now)===undefined)return;
    const issuer=`respawn_shield:${accountId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{lifeSequence},now},draft=>{
      const life=draft.data<{sequence:number;dead:boolean;spawnedAt?:number;shieldUntil?:number}>(`combat:life:${accountId}`);
      if(!life||life.dead||life.sequence!==lifeSequence)throw Error('Outgoing attack belongs to a different incarnation');
      delete life.shieldUntil;delete life.spawnedAt;draft.state(`combat:life:${accountId}`,life);return {removed:true};
    });
  }
  pendingDeath(evidence:DeathEvidence):void {
    if(!Number.isSafeInteger(evidence.lifeSequence)||evidence.lifeSequence<1||!Number.isSafeInteger(evidence.now)||evidence.now<0||
      (evidence.killerLifeSequence!==undefined&&(!Number.isSafeInteger(evidence.killerLifeSequence)||evidence.killerLifeSequence<1)))throw Error('Invalid captured death identity/time');
    if(evidence.encounter)validateEncounter(evidence.encounter);
    const issuer=`death_capture:${evidence.victim}`,key=`combat:pending_death:${evidence.victim}`;
    const existing=this.gateway.read<DeathEvidence>(key);
    if(existing){if(existing.lifeSequence===evidence.lifeSequence)return;throw new Error('Previous death consequence unresolved');}
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{life:evidence.lifeSequence},now:evidence.now,nativeDeathCapture:{victim:evidence.victim,lifeSequence:evidence.lifeSequence}},draft=>{
      const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${evidence.victim}`);
      if(!life||life.dead||life.sequence!==evidence.lifeSequence)throw new Error('Death does not belong to an active incarnation');
      const saved=this.capturesCredit?this.captureCompetitiveDeath(draft,evidence):evidence;
      draft.state(key,saved);draft.state(`combat:life:${evidence.victim}`,{...life,dead:true});return {recorded:true};
    });
  }
  resolvePendingDeaths(now=this.gateway.engine.financialNow(),onSettledCredit?:(event:DeathEvidence,credit:KillCredit)=>void):void {
    const events=[...this.gateway.engine.getLedger().publicHolds.values()].filter(h=>h.holdId.startsWith('combat:pending_death:'))
      .map(h=>this.gateway.read<DeathEvidence|CapturedDeath>(h.holdId)!);
    for(const event of events) {
      this.wildernessDeath(event);
      this.cancelQueue(event.victim,now);
      const issuer=`death_ack:${event.victim}`;
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{life:event.lifeSequence},now},draft=>{
        draft.removeEmpty(`combat:pending_death:${event.victim}`);return {acknowledged:true};
      });
      if('credit' in event)onSettledCredit?.(event,event.credit);
    }
  }
  saveArenaOutcome(outcome:ColosseumMatch,now:number):void {
    if(outcome.state!=='GG'||!(outcome.outcome==='DRAW'||outcome.participants.some(p=>p.team===outcome.outcome))||
      !Number.isSafeInteger(outcome.ggStartedAt)||outcome.ggStartedAt!<outcome.createdAt)throw Error('Arena result is not final');
    const key=`arena:match:${outcome.matchId}`,existing=this.gateway.read<ColosseumMatch>(key);
    if(!existing||!sameArenaRoster(existing,outcome))throw Error('Arena result does not match its reserved roster');
    if(existing.state==='GG'){
      if(existing.outcome!==outcome.outcome||JSON.stringify(existing.participants)!==JSON.stringify(outcome.participants))throw Error('A different arena result is already saved');
      return;
    }
    if(existing.state==='SETTLED')return;
    if(existing.state!=='QUEUED'&&existing.state!=='STAGING'&&existing.state!=='ACTIVE')throw Error('Arena result was already cancelled');
    this.gateway.transact({issuer:`arena_outcome:${outcome.matchId}`,sequence:1,// The complete immutable result belongs in the authoritative match record,
      // not the bounded replay cursor (a four-player result exceeds 512 bytes).
      body:{matchId:outcome.matchId,outcome:outcome.outcome,ggStartedAt:outcome.ggStartedAt},now},draft=>{
      const current=draft.data<ColosseumMatch>(key);
      if(!current||!sameArenaRoster(current,outcome)||draft.hold(key)?.coins!==(isRankedMatch(outcome)?outcome.stakeTier*outcome.participants.length:0))throw Error('Arena result collateral changed');
      draft.put(key,'ARENA_ESCROW',draft.hold(key)!.coins,outcome);
      draft.state(`${ARENA_PENDING_RESULT}${outcome.matchId}`,{matchId:outcome.matchId,ggStartedAt:outcome.ggStartedAt!});
      return {saved:true};
    });
  }
  settleSavedArenaOutcomes(now:number):void {
    const holds=this.gateway.engine.getLedger().publicHolds;
    const checked=new Set<string>();
    for(const key of holds.arenaPendingResults){
      const pending=this.gateway.read<{matchId:string;ggStartedAt:number}>(key);
      if(!pending||key!==`${ARENA_PENDING_RESULT}${pending.matchId}`)throw Error('Invalid saved arena result marker');
      checked.add(pending.matchId);
      if(!Number.isSafeInteger(pending.ggStartedAt)||now<pending.ggStartedAt+6000)continue;
      const match=this.gateway.read<ColosseumMatch>(`arena:match:${pending.matchId}`);
      if(match?.state==='GG')this.settleArena(match,now);
    }
    const reservedId=this.reservedArenaMatchId();
    if(reservedId&&!checked.has(reservedId)){
      checked.add(reservedId);
      const hold=holds.get(`arena:match:${reservedId}`);
      if(hold&&hold.kind==='ARENA_ESCROW'&&hold.status==='HELD'){
        const match=this.gateway.read<ColosseumMatch>(hold.holdId);
        if(match?.state==='GG'&&Number.isSafeInteger(match.ggStartedAt)&&now>=match.ggStartedAt!+6000)this.settleArena(match,now);
      }
    }
    for(const key of holds.arenaStakeMatches){
      const matchId=key.slice('arena:match:'.length);
      if(checked.has(matchId))continue;
      checked.add(matchId);
      const match=this.gateway.read<ColosseumMatch>(key);
      if(match?.state==='GG'&&Number.isSafeInteger(match.ggStartedAt)&&now>=match.ggStartedAt!+6000)this.settleArena(match,now);
    }
  }
  settleArena(outcome:ColosseumMatch,now:number):void {
    const issuer=`arena_result:${outcome.matchId}`;
    this.gateway.transact({issuer,sequence:1,body:{matchId:outcome.matchId,outcome:outcome.outcome??'CANCELLED'},now},draft=>{
      const key=`arena:match:${outcome.matchId}`,original=draft.data<ColosseumMatch>(key);
      if(!original||!sameArenaRoster(original,outcome))throw new Error('Arena outcome does not match reserved entrants');
      if(original.state==='GG'&&(outcome.state==='CANCELLED'||original.outcome!==outcome.outcome))throw Error('A saved arena result cannot be replaced or refunded');
      const settled=outcome.state==='CANCELLED'?cancelMatch(original,outcome.cancelReason??'Interrupted',now):outcome.state==='SETTLED'?outcome:settleMatch(outcome,now);
      const result=settled.settlement;if(!result)throw new Error('Arena outcome not final');
      if(draft.hold(key)?.coins!==result.totalPot)throw new Error('Arena collateral mismatch');
      for(const player of result.playerSettlements) {
        draft.pay(key,player.playerId,player.payout+player.refund,`claim:${outcome.matchId}:${player.playerId}`);
        const p=profile(draft,player.playerId);delete p.arenaMatch;
        const arena=draft.data<{matchId:string;phase:string;lifeSequence:number;rankedTransport?:true;nativeArmAttempted?:true}>(`arena:respawn:${player.playerId}`);
        const returnLifeSequence=settled.state==='CANCELLED'&&arena?.matchId===outcome.matchId&&arena.rankedTransport===true?
          arena.lifeSequence:undefined;
        if(settled.readyProtocol!==1||settled.state!=='CANCELLED'||arena?.nativeArmAttempted===true||returnLifeSequence!==undefined){
          draft.state(`arena:spawn_cleanup:${outcome.matchId}:${player.playerId}`,{matchId:outcome.matchId,accountId:player.playerId,
            ...(returnLifeSequence===undefined?{}:{returnLifeSequence})} satisfies ArenaSpawnCleanup);
        }else if(arena?.phase==='RESERVED'&&draft.data<{matchId:string}>(`arena:entry:${player.playerId}`)?.matchId===outcome.matchId){
          draft.removeEmpty(`arena:entry:${player.playerId}`);
        }
        if(!isRankedMatch(settled)&&arena&&['ADMITTED','STAGING'].includes(arena.phase)){
          const entry=draft.data<ArenaEntryVitals&{matchId:string;lifeSequence:number}>(`arena:entry:${player.playerId}`),life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${player.playerId}`);
          if(!entry||entry.matchId!==outcome.matchId||entry.lifeSequence!==arena.lifeSequence||life?.sequence!==arena.lifeSequence||life.dead)throw Error('Casual terminal return snapshot or live incarnation changed');
          validateEntryVitals(entry);draft.state(`arena:practice_return:${player.playerId}`,{version:1,accountId:player.playerId,matchId:outcome.matchId,lifeSequence:life.sequence,requestedAt:now,health:entry.health,maxHealth:entry.maxHealth,hunger:entry.hunger,saturation:entry.saturation} satisfies PracticeReturn);
          draft.state(`arena:respawn:${player.playerId}`,{...arena,phase:'RETURN_PENDING'});
        }else if(arena&&['ADMITTED','RESERVED','STAGING','WITHDRAWN'].includes(arena.phase))draft.removeEmpty(`arena:respawn:${player.playerId}`);
        if(settled.state!=='CANCELLED'&&isRankedMatch(settled)){
          p.elo=player.newRating;
          if(result.outcome==='DRAW')p.arenaDraws++;else if(player.payout>0)p.arenaWins++;else p.arenaLosses++;
        }
        draft.state(profileId(player.playerId),p);
      }
      draft.reduce(key,result.houseFee);draft.routeFee(result.houseFee,'arenaHouse');
      draft.put(key,'ARENA_ESCROW',0,settled,undefined,'SETTLED');
      const pendingKey=`${ARENA_PENDING_RESULT}${outcome.matchId}`;
      if(draft.hold(pendingKey))draft.removeEmpty(pendingKey);
      releaseArenaReservation(draft);
      return {matchId:outcome.matchId,settled:true};
    });
  }
  pendingArenaSpawnCleanup():ReadonlyArray<ArenaSpawnCleanup> {
    return [...this.gateway.engine.getLedger().publicHolds.arenaSpawnCleanups].map(key=>{
      const entry=this.gateway.read<ArenaSpawnCleanup>(key);
      if(!entry||typeof entry.matchId!=='string'||!entry.matchId||typeof entry.accountId!=='string'||!entry.accountId||
        (entry.returnLifeSequence!==undefined&&(!Number.isSafeInteger(entry.returnLifeSequence)||entry.returnLifeSequence<1))||
        key!==`arena:spawn_cleanup:${entry.matchId}:${entry.accountId}`)throw Error('Invalid arena spawn cleanup record');
      return entry;
    });
  }
  acknowledgeRankedPreFightReturn(record:ArenaSpawnCleanup,now:number,assertReturned:()=>void):void {
    const key=`arena:spawn_cleanup:${record.matchId}:${record.accountId}`;
    const issuer=`arena_ranked_return:${record.accountId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{matchId:record.matchId},now},draft=>{
      const current=draft.data<ArenaSpawnCleanup>(key);
      if(record.returnLifeSequence===undefined||current?.returnLifeSequence!==record.returnLifeSequence)
        throw Error('Ranked return reservation changed');
      const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${record.accountId}`);
      if(!life)throw Error('Ranked return player life is unavailable');
      if(!life.dead&&life.sequence===record.returnLifeSequence)assertReturned();
      draft.state(key,{matchId:record.matchId,accountId:record.accountId} satisfies ArenaSpawnCleanup);
      return {returned:true};
    });
  }
  acknowledgeArenaSpawnCleanup(matchId:string,accountId:string,now:number):void {
    const key=`arena:spawn_cleanup:${matchId}:${accountId}`;
    if(!this.gateway.read(key))return;
    const issuer=`arena_spawn_ack:${accountId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{matchId},now},draft=>{
      const entry=draft.data<ArenaSpawnCleanup>(key);
      if(!entry||entry.matchId!==matchId||entry.accountId!==accountId)throw Error('Arena spawn cleanup identity changed');
      if(entry.returnLifeSequence!==undefined)throw Error('Ranked fighter must finish the verified entrance return first');
      draft.removeEmpty(key);
      if(draft.data<{matchId:string}>(`arena:entry:${accountId}`)?.matchId===matchId)draft.removeEmpty(`arena:entry:${accountId}`);
      releaseArenaReservation(draft);return {acknowledged:true};
    });
  }
  beginIssuanceWrite(hunter:string,target:string,episode:number,now:number):void {
    const issuer=`hunt_native:${hunter}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{target,episode},now},draft=>{
      beginHuntNativeWrite(draft,hunter,target,episode,now);return {started:true};
    });
  }
  recordIssuanceDelivery(hunter:string,target:string,episode:number,witness:HuntDeliveryWitness,now:number):Readonly<HuntIssuanceRecord> {
    const issuer=`hunt_deliv:${hunter}`;
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{target,episode,action:'witness_delivery'},now},draft=>{
      return witnessHuntDelivery(draft,hunter,target,episode,witness,now);
    });
  }
  recordIssuanceSpaceBlocked(hunter:string,target:string,episode:number,now:number,reason='INVENTORY_FULL'):Readonly<HuntIssuanceRecord> {
    const issuer=`hunt_space:${hunter}`;
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{target,episode,action:'space_blocked'},now},draft=>{
      return recordHuntSpaceBlocked(draft,hunter,target,episode,now,reason);
    });
  }
  recordIssuanceAmbiguousBlocked(hunter:string,target:string,episode:number,reason:string,now:number):Readonly<HuntIssuanceRecord> {
    const issuer=`hunt_ambig:${hunter}`;
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{target,episode,reason,action:'ambig_blocked'},now},draft=>{
      return recordHuntAmbiguousBlocked(draft,hunter,target,episode,reason,now);
    });
  }
  getIssuance(hunter:string,target:string,episode:number):HuntIssuanceRecord|undefined {
    return getHuntIssuance(this.gateway,hunter,target,episode);
  }
  hunterIssuances(hunter:string):readonly HuntIssuanceRecord[] {
    return getHunterIssuances(this.gateway,hunter);
  }
}
