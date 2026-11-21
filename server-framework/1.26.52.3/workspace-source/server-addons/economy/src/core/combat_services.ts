import {validateEncounter,type EncounterEvidence} from './combat_encounters.js';
import {queueTrophy} from './combat_trophies.js';
import {queueCombatEffect} from './combat_effects.js';
import { FinancialGateway, type FinancialDraft, type PaymentResult, ROYAL_FREE_HOLD } from './financial_gateway.js';
import { checkedCoins } from './financial_state.js';
import { calculateBountyExpiry,calculatePostingFee,isBountyGracePeriod } from './bounty_engine.js';
import { createMatch,settleMatch,cancelMatch,type ColosseumMatch,type ColosseumMode,type StakeTier } from './colosseum_engine.js';
import { createInitialStreakState,processWildernessBountyKill,processStreakReset,type PlayerStreakState,type StreakKillResult } from './streak_powers.js';
import { queueRewardNotice } from './lottery_services.js';
import {
  createHuntIssuanceIntent,
  beginHuntNativeWrite,
  witnessHuntDelivery,
  recordHuntSpaceBlocked,
  recordHuntAmbiguousBlocked,
  revokeHunterAllIssuances,
  revokeTargetAllIssuances,
  getHuntIssuance,
  getHunterIssuances,
  type HuntIssuanceRecord,
  type HuntDeliveryWitness,
} from './hunt_issuance.js';

interface Contribution { id:string;poster:string;amount:number;fee:number;posted:number;unlock:number;expires:number;survivalForfeited?:boolean; }
export interface FundedBounty { target:string;episode:number;civic:number;civicExpiry:number;nextContribution:number;contributions:Contribution[]; }
export interface CombatProfile { streak:PlayerStreakState;elo:number;arenaWins:number;arenaLosses:number;arenaDraws:number;arenaMatch?:string; }
interface QueueEntry { accountId:string;mode:ColosseumMode;stake:StakeTier;queuedAt:number; }
interface ArenaQueue { entries:QueueEntry[];nextMatch:number; }
export interface DeathEvidence { victim:string;killer?:string;lifeSequence:number;now:number;wilderness:boolean;serverVerified:boolean;encounter?:EncounterEvidence; }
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
  return a.matchId===b.matchId&&a.stakeTier===b.stakeTier&&a.mode===b.mode&&
    JSON.stringify(a.participants.map(p=>[p.playerId,p.team,p.initialRating]))===JSON.stringify(b.participants.map(p=>[p.playerId,p.team,p.initialRating]));
}
const bountyId=(account:string)=>`combat:bounty:${account}`;
const streakReserveId=(account:string)=>`royal:streak:${account}`;
const huntKey=(hunter:string,target:string)=>`combat:hunt:${hunter}:${target}`;
const hunterLicensesKey=(hunter:string)=>`combat:hunter_licenses:${hunter}`;
const targetHuntersKey=(target:string,episode:number)=>`combat:target_hunters:${target}:${episode}`;

function revokeHunterLicenses(draft:FinancialDraft,hunter:string):void {
  const targets=draft.data<string[]>(hunterLicensesKey(hunter))??[];
  for(const t of targets)draft.removeEmpty(huntKey(hunter,t));
  draft.removeEmpty(hunterLicensesKey(hunter));
  draft.removeEmpty(`combat:hunt:${hunter}`);
  revokeHunterAllIssuances(draft,hunter,draft.now);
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
  if(!state||typeof state.target!=='string'||!Number.isSafeInteger(state.episode)||state.episode<0||![0,50].includes(state.civic)||!Number.isSafeInteger(state.civicExpiry)||state.civicExpiry<0||
    !Number.isSafeInteger(state.nextContribution)||state.nextContribution<1||!Array.isArray(state.contributions)||state.contributions.length>5||
    new Set(state.contributions.map(c=>c.id)).size!==state.contributions.length||state.contributions.some(c=>
      !c.id||!c.poster||![10,20,30,40,50].includes(c.amount)||c.fee!==c.amount/10||!Number.isSafeInteger(c.posted)||
      c.unlock!==c.posted+14400000||c.expires!==calculateBountyExpiry(c.posted))||
    state.contributions.reduce((sum,c)=>sum+c.amount,0)>50||coins!==state.civic+state.contributions.reduce((sum,c)=>sum+c.amount,0))throw new Error('Corrupt bounty collateral');
  return state;
}
function profile(draft:FinancialDraft,account:string):CombatProfile {
  const value=draft.data<CombatProfile>(profileId(account))??{streak:createInitialStreakState(account,draft.account(account).displayName),elo:1000,arenaWins:0,arenaLosses:0,arenaDraws:0};
  if(!value.streak||value.streak.accountId!==account||!Number.isSafeInteger(value.elo)||value.elo<500||
    [value.arenaWins,value.arenaLosses,value.arenaDraws,value.streak.currentStreak,value.streak.killStreakBest,value.streak.slayerKillsTotal].some(n=>!Number.isSafeInteger(n)||n<0))throw new Error('Corrupt combat profile');
  return value;
}
function readBounty(draft:FinancialDraft,account:string):FundedBounty {
  return validateBounty(draft.data<FundedBounty>(bountyId(account))??blankBounty(account),draft.hold(bountyId(account))?.coins??0);
}
function saveBounty(draft:FinancialDraft,state:FundedBounty):void {
  const coins=state.civic+state.contributions.reduce((sum,c)=>sum+c.amount,0);
  draft.put(bountyId(state.target),'BOUNTY_ESCROW',coins,state,state.target);
}
function payNotice(draft:FinancialDraft,from:string,to:string,amount:number,event:string,kind:'BOUNTY'|'ASCENSION',target?:string):PaymentResult {
  const payment=draft.pay(from,to,amount,`claim:${event}:${to}`);
  if(amount)queueRewardNotice(draft,{id:event,kind,accountId:to,targetId:target,amount,...payment,timestamp:draft.now});
  return payment;
}

/** Gameplay transitions own no storage; financial gateway publishes every account,
 * escrow, progress, outcome and notification change together in the shared root. */
export class CombatServices<TItem=unknown> {
  constructor(readonly gateway:FinancialGateway<TItem>) {}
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
  isAcceptedHunter(hunter:string,target:string,now:number):boolean {
    if(!this.isWanted(target,now))return false;
    const bounty=this.gateway.read<FundedBounty>(bountyId(target));
    if(!bounty)return false;
    const accepted=this.gateway.read<AcceptedHunt>(huntKey(hunter,target))??this.gateway.read<AcceptedHunt>(`combat:hunt:${hunter}`);
    if(!accepted||accepted.target!==target)return false;
    return bounty.episode===accepted.episode;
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
    if(!wilderness||!Number.isFinite(damage)||damage<=0||target===hunter||isBountyGracePeriod(now)||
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
    if(hunter===target||isBountyGracePeriod(now))throw new Error('Hunt acceptance pauses during grace');
    return this.gateway.transact({issuer:`hunt:${hunter}`,sequence,body:{target,action:isFreeRampage?'open_deputize':'accept'},now},draft=>{
      if(this.isArenaAdmitted(hunter))throw new Error('Leave the arena before accepting a hunt');
      const state=readBounty(draft,target);
      if(!this.isWanted(target,now))throw new Error('Target has no active funded bounty');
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
        draft.routeFee(2,now);
      }

      const currentProfile=profile(draft,hunter),required=currentProfile.streak.currentStreak<5?250:200;
      const already=draft.hold(streakReserveId(hunter))?.coins??0;
      if(already<required){
        const needed=required-already;
        const freeHold=draft.hold(ROYAL_FREE_HOLD)?.coins??0;
        if(freeHold<needed){
          throw new Error(`Insufficient royal treasury reserve to back hunt: required ${needed}, available ${freeHold}`);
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
    const accepted=this.acceptedHunt(hunter,now);if(!accepted||isBountyGracePeriod(now))throw new Error('Accept an active hunt outside grace first');
    return {target:accepted.target,cost:0};
  }
  postBounty(poster:string,target:string,amount:number,sequence:number,now:number):Readonly<{contributionId:string;cost:number;expires:number}> {
    if(poster===target||![10,20,30,40,50].includes(amount))throw new Error('Choose another target and a bounty of 10/20/30/40/50');
    return this.gateway.transact({issuer:`bounty:${poster}`,sequence,body:{target,amount},now},draft=>{
      draft.account(target);const state=readBounty(draft,target);
      if(!state.civic&&state.contributions.length===0)state.episode++;
      if(state.contributions.some(c=>c.expires<=now)||(state.civic&&state.civicExpiry<=now))throw new Error('Bounty expiry is being settled; reopen board');
      if(state.contributions.reduce((sum,c)=>sum+c.amount,0)+amount>50)throw new Error('Player bounty pool capped at 50 coins');
      const fee=calculatePostingFee(amount),cost=amount+fee;draft.debit(poster,cost);draft.routeFee(fee);
      const contribution={id:`${target}_${state.nextContribution++}`,poster,amount,fee,posted:now,unlock:now+14400000,expires:calculateBountyExpiry(now)};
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
        const state=readBounty(draft,pending.target);let payout=0;
        if(state.civic&&state.civicExpiry<=now){payout+=state.civic;state.civic=0;state.civicExpiry=0;}
        for(const contribution of state.contributions.filter(c=>c.expires<=now)) {
          const refund=contribution.survivalForfeited?contribution.amount:contribution.amount/2;
          payout+=contribution.amount-refund;
          draft.pay(bountyId(state.target),contribution.poster,refund,`claim:survival:${contribution.id}:poster`);
        }
        if(payout)payNotice(draft,bountyId(state.target),state.target,payout,`survival_${state.target}_${issuer.split(':')[0]}_${draft.hold(bountyId(state.target))!.revision}`,'BOUNTY');
        state.contributions=state.contributions.filter(c=>c.expires>now);
        if(!state.civic&&state.contributions.length===0)revokeTargetHunts(draft,state.target,state.episode);
        saveBounty(draft,state);return {payout};
      });
    }
  }
  wildernessDeath(evidence:DeathEvidence):Readonly<{eligible:boolean;payout:number;streak:number;ascension:boolean;result?:StreakKillResult}> {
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
        if(result.isRampage) {
          if(own.civic)throw new Error('Civic episode already funded');
          if(!own.civic&&own.contributions.length===0)own.episode++;
          draft.move(streakReserveId(killer),bountyId(killer),'BOUNTY_ESCROW',50,killer);
          own.civic=50;own.civicExpiry=calculateBountyExpiry(now);saveBounty(draft,own);
          queueRewardNotice(draft,{id:`rampage_${killer}_${lifeSequence}_${victim}`,kind:'RAMPAGE',accountId:killer,amount:50,paidCoins:0,pendingCoins:0,timestamp:now});
        }
        if(result.isAscension) {
          const ownFunds=own.civic+own.contributions.reduce((sum,c)=>sum+c.amount,0);
          const awardHold=`ascension:${killer}`;
          draft.move(streakReserveId(killer),awardHold,'ROYAL_TREASURY',200);
          if(ownFunds)draft.move(bountyId(killer),awardHold,'ROYAL_TREASURY',ownFunds);
          payNotice(draft,awardHold,killer,200+ownFunds,`ascension_${killer}_${hunter.streak.totalAscensions+1}`,'ASCENSION');
          own.civic=0;own.civicExpiry=0;own.contributions=[];saveBounty(draft,own);
          draft.state(`combat:hall:${killer}`,result.ascensionResult!.hallOfFameEntry);
        }
        hunter.streak=result.newState;draft.state(profileId(killer),hunter);
        if(result.killRewards)queueCombatEffect(draft,killer,{id:event,kind:'KILL_REWARDS',rewards:result.killRewards,createdAt:now});
        payNotice(draft,bountyId(victim),killer,funds,event,'BOUNTY',victim);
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
    return this.gateway.transact({issuer:`arena:${accountId}`,sequence,body:{mode,stake},now},draft=>{
      const queue=draft.data<ArenaQueue>('arena:queue')??{entries:[],nextMatch:1};
      if(queue.entries.length>=64||queue.entries.some(e=>e.accountId===accountId)||profile(draft,accountId).arenaMatch)throw new Error('Account already admitted or queue full');
      draft.debit(accountId,stake);draft.put(`arena:queue:${accountId}`,'ARENA_ESCROW',stake,undefined,accountId);
      queue.entries.push({accountId,mode,stake,queuedAt:now});
      const candidates=queue.entries.filter(e=>e.mode===mode&&e.stake===stake&&eligible(e.accountId)).slice(0,mode==='1v1'?2:4);
      let matchId:string|undefined;
      if(candidates.length===(mode==='1v1'?2:4)) {
        matchId=`arena_${queue.nextMatch++}`;
        const match=createMatch({matchId,mode,stakeTier:stake,createdAt:now,participants:candidates.map((entry,index)=>({
          playerId:entry.accountId,team:index<candidates.length/2?'team_a':'team_b',initialRating:profile(draft,entry.accountId).elo}))});
        draft.put(`arena:match:${matchId}`,'ARENA_ESCROW',0,match);
        for(const entry of candidates){draft.move(`arena:queue:${entry.accountId}`,`arena:match:${matchId}`,'ARENA_ESCROW',stake);
          draft.removeEmpty(`arena:queue:${entry.accountId}`);const p=profile(draft,entry.accountId);p.arenaMatch=matchId;draft.state(profileId(entry.accountId),p);
          const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${entry.accountId}`)??{sequence:1,dead:false};
          if(life.dead||draft.data(`arena:respawn:${entry.accountId}`))throw Error('Previous arena respawn must finish before admission');
          draft.state(`combat:life:${entry.accountId}`,life);
          draft.state(`arena:respawn:${entry.accountId}`,{matchId,phase:'RESERVED',lifeSequence:life.sequence});}
        draft.put(`arena:match:${matchId}`,'ARENA_ESCROW',stake*candidates.length,match);
        queue.entries=queue.entries.filter(e=>!candidates.includes(e));
      }
      draft.state('arena:queue',queue);return {queued:!matchId,...(matchId?{matchId}:{})};
    });
  }
  matches():readonly ColosseumMatch[] {
    return [...this.gateway.engine.getLedger().publicHolds.values()].filter(h=>h.holdId.startsWith('arena:match:')&&h.coins>0)
      .map(h=>this.gateway.read<ColosseumMatch>(h.holdId)!);
  }
  cancelQueue(accountId:string,now:number):void {
    const queue=this.gateway.read<ArenaQueue>('arena:queue');if(!queue?.entries.some(e=>e.accountId===accountId))return;
    const issuer=`arena_queue_cancel:${accountId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{accountId},now},draft=>{
      const state=draft.data<ArenaQueue>('arena:queue')!,entry=state.entries.find(e=>e.accountId===accountId);
      if(!entry)return {refunded:0};
      draft.pay(`arena:queue:${accountId}`,accountId,entry.stake,`claim:queue:${accountId}:${draft.hold(`arena:queue:${accountId}`)!.createdAt}`);
      draft.removeEmpty(`arena:queue:${accountId}`);state.entries=state.entries.filter(e=>e.accountId!==accountId);draft.state('arena:queue',state);
      return {refunded:entry.stake};
    });
  }
  isArenaAdmitted(accountId:string):boolean {
    const marker=this.gateway.read<{phase:string;matchId:string;lifeSequence:number}>(`arena:respawn:${accountId}`);
    if(!marker)return !!this.profile(accountId).arenaMatch; // Preserve older admitted records conservatively.
    if(!['RESERVED','ADMITTED','DEAD'].includes(marker.phase)||typeof marker.matchId!=='string'||!marker.matchId||
      !Number.isSafeInteger(marker.lifeSequence)||marker.lifeSequence<1)throw Error('Invalid arena admission record');
    return marker.phase!=='RESERVED';
  }
  isCurrentArenaReservation(accountId:string,matchId:string):boolean {
    const marker=this.gateway.read<{phase:string;matchId:string;lifeSequence:number}>(`arena:respawn:${accountId}`);
    const life=this.gateway.read<{sequence:number;dead:boolean}>(`combat:life:${accountId}`);
    return !!marker&&marker.matchId===matchId&&['RESERVED','ADMITTED'].includes(marker.phase)&&!!life&&life.dead===false&&
      Number.isSafeInteger(marker.lifeSequence)&&marker.lifeSequence>0&&life.sequence===marker.lifeSequence;
  }
  activateArenaAdmission(matchId:string,now:number):void {
    const issuer=`arena_admission:${matchId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{matchId},now},draft=>{
      const match=draft.data<ColosseumMatch>(`arena:match:${matchId}`);
      if(!match||draft.hold(`arena:match:${matchId}`)?.coins!==match.stakeTier*match.participants.length)throw Error('Arena collateral is unavailable');
      for(const participant of match.participants){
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
    const key=`combat:life:${accountId}`,existing=this.gateway.read<{sequence:number;dead:boolean}>(key);
    if(existing&&!respawn)return existing.sequence;
    const issuer=`life:${accountId}`;
    return this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{respawn},now},draft=>{
      const previous=draft.data<{sequence:number;dead:boolean}>(key);
      if(previous&&!previous.dead)return {sequence:previous.sequence};
      const sequence=(previous?.sequence??0)+1;checkedCoins(sequence,'player incarnation');
      const arena=draft.data<{phase:string}>(`arena:respawn:${accountId}`);
      if(respawn&&arena?.phase==='DEAD')draft.removeEmpty(`arena:respawn:${accountId}`);
      draft.state(key,{sequence,dead:false});return {sequence};
    }).sequence;
  }
  pendingDeath(evidence:DeathEvidence):void {
    const issuer=`death_capture:${evidence.victim}`,key=`combat:pending_death:${evidence.victim}`;
    const existing=this.gateway.read<DeathEvidence>(key);
    if(existing){if(existing.lifeSequence===evidence.lifeSequence)return;throw new Error('Previous death consequence unresolved');}
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{life:evidence.lifeSequence},now:evidence.now},draft=>{
      const life=draft.data<{sequence:number;dead:boolean}>(`combat:life:${evidence.victim}`);
      if(!life||life.dead||life.sequence!==evidence.lifeSequence)throw new Error('Death does not belong to an active incarnation');
      draft.state(key,evidence);draft.state(`combat:life:${evidence.victim}`,{...life,dead:true});return {recorded:true};
    });
  }
  resolvePendingDeaths():void {
    const events=[...this.gateway.engine.getLedger().publicHolds.values()].filter(h=>h.holdId.startsWith('combat:pending_death:'))
      .map(h=>this.gateway.read<DeathEvidence>(h.holdId)!);
    for(const event of events) {
      this.wildernessDeath(event);
      const issuer=`death_ack:${event.victim}`;
      this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{life:event.lifeSequence},now:Date.now()},draft=>{
        draft.removeEmpty(`combat:pending_death:${event.victim}`);return {acknowledged:true};
      });
    }
  }
  saveArenaOutcome(outcome:ColosseumMatch,now:number):void {
    if(outcome.state!=='GG'||!['team_a','team_b','DRAW'].includes(outcome.outcome??'')||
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
      if(!current||!sameArenaRoster(current,outcome)||draft.hold(key)?.coins!==outcome.stakeTier*outcome.participants.length)throw Error('Arena result collateral changed');
      draft.put(key,'ARENA_ESCROW',draft.hold(key)!.coins,outcome);return {saved:true};
    });
  }
  settleSavedArenaOutcomes(now:number):void {
    for(const match of this.matches())if(match.state==='GG'&&Number.isSafeInteger(match.ggStartedAt)&&now>=match.ggStartedAt!+6000)this.settleArena(match,now);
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
        draft.state(`arena:spawn_cleanup:${outcome.matchId}:${player.playerId}`,{matchId:outcome.matchId,accountId:player.playerId});
        const p=profile(draft,player.playerId);delete p.arenaMatch;
        const arena=draft.data<{phase:string}>(`arena:respawn:${player.playerId}`);
        if(arena?.phase==='ADMITTED'||arena?.phase==='RESERVED')draft.removeEmpty(`arena:respawn:${player.playerId}`);
        if(settled.state!=='CANCELLED'){
          p.elo=player.newRating;
          if(result.outcome==='DRAW')p.arenaDraws++;else if(player.payout>0)p.arenaWins++;else p.arenaLosses++;
        }
        draft.state(profileId(player.playerId),p);
      }
      draft.reduce(key,result.houseFee);draft.routeFee(result.houseFee);draft.put(key,'ARENA_ESCROW',0,settled);return {matchId:outcome.matchId,settled:true};
    });
  }
  pendingArenaSpawnCleanup():ReadonlyArray<{matchId:string;accountId:string}> {
    return [...this.gateway.engine.getLedger().publicHolds.keys()].filter(key=>key.startsWith('arena:spawn_cleanup:')).map(key=>{
      const entry=this.gateway.read<{matchId:string;accountId:string}>(key);
      if(!entry||typeof entry.matchId!=='string'||!entry.matchId||typeof entry.accountId!=='string'||!entry.accountId||
        key!==`arena:spawn_cleanup:${entry.matchId}:${entry.accountId}`)throw Error('Invalid arena spawn cleanup record');
      return entry;
    });
  }
  acknowledgeArenaSpawnCleanup(matchId:string,accountId:string,now:number):void {
    const key=`arena:spawn_cleanup:${matchId}:${accountId}`;
    if(!this.gateway.read(key))return;
    const issuer=`arena_spawn_ack:${accountId}`;
    this.gateway.transact({issuer,sequence:this.gateway.nextSequence(issuer),body:{matchId},now},draft=>{
      const entry=draft.data<{matchId:string;accountId:string}>(key);
      if(!entry||entry.matchId!==matchId||entry.accountId!==accountId)throw Error('Arena spawn cleanup identity changed');
      draft.removeEmpty(key);return {acknowledged:true};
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
