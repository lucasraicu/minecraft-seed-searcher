import type {FundedBounty} from '../core/combat_services.js';
import {eveningWindow,personalCycleTerms,type CombatTermsVersion} from '../core/competitive_policy.js';
import {
  CANCELLATION_LOCK_DURATION_MS,
  CIVIC_BOUNTY_REQUIRED_STREAK,
  MAX_PLAYER_POOL,
  POSTING_FEE_PERCENT,
  TURN_THE_TABLES_HEARTS_HEALED,
  TURN_THE_TABLES_HP_HEALED,
  TURN_THE_TABLES_MAX_COIN_TRANSFER,
  VALID_PLAYER_CONTRIBUTION_AMOUNTS,
  calculateBountySchedule,
  isBountyGracePeriod,
} from '../core/bounty_engine.js';
import {
  HEARTBEAT_TRIGGER_RADIUS_BLOCKS,
  NORMAL_SAMPLING_INTERVAL_SECONDS,
  RADAR_OVERDRIVE_INTERVAL_SECONDS,
  RADAR_OVERDRIVE_STREAK_THRESHOLD,
  TRACKER_LICENSE_COST,
} from '../runtime/tracker_compass.js';
import {utcEpochToChicagoCivil} from '../core/lottery_schedule.js';
import {tone} from './ui/menu.js';

export function bountyTime(epoch:number):string{
  const date=utcEpochToChicagoCivil(epoch);
  return `${date.dateKey} ${String(date.hour).padStart(2,'0')}:${String(date.minute).padStart(2,'0')} Chicago`;
}

export function bountyClock(epoch:number,referenceNow?:number):string{
  const date=utcEpochToChicagoCivil(epoch);
  const hhmm=`${String(date.hour).padStart(2,'0')}:${String(date.minute).padStart(2,'0')}`;
  if(referenceNow!==undefined&&utcEpochToChicagoCivil(referenceNow).dateKey===date.dateKey){
    return `${hhmm} Chi`;
  }
  return `${date.dateKey.slice(5)} ${hhmm}`;
}

export function bountyActiveReward(bounty:FundedBounty,now:number):number{
  return (bounty.civic>0&&bounty.civicExpiry>now?bounty.civic:0)+
    bounty.contributions.filter(row=>row.expires>now).reduce((sum,row)=>sum+row.amount,0);
}

export function bountyTotalEscrow(bounty:FundedBounty):number{
  return bounty.civic+bounty.contributions.reduce((sum,row)=>sum+row.amount,0);
}

export function bountyNextExpiry(bounty:FundedBounty,now:number):number|undefined{
  const active=[...(bounty.civic>0?[bounty.civicExpiry]:[]),...bounty.contributions.map(row=>row.expires)]
    .filter(expiry=>expiry>now);
  return active.length?Math.min(...active):undefined;
}

export function isBountyHuntingPaused(mode:CombatTermsVersion,now:number):boolean{
  return mode!==1?eveningWindow(now).huntPaused:isBountyGracePeriod(now);
}

export function bountyTargetSummary(
  bounty:FundedBounty,
  now:number,
  wanted:boolean,
  mode:CombatTermsVersion,
  huntTag?:string
):string{
  const reward=bountyActiveReward(bounty,now);
  const nextExpiry=bountyNextExpiry(bounty,now);
  const paused=isBountyHuntingPaused(mode,now);
  if(!wanted||nextExpiry===undefined)return `${reward}c · Resolving`;
  const stateTag=huntTag??(paused?'Paused':'Active');
  return `${reward}c · ${stateTag} · ${bountyClock(nextExpiry,now)}`;
}

export function contributionRowDetail(
  contribution:{amount:number;fee:number;unlock:number;expires:number},
  now:number
):string{
  if(now>=contribution.expires)return `${contribution.amount}c (+${contribution.fee}c fee) · Settling`;
  if(now>=contribution.unlock)return `${contribution.amount}c (+${contribution.fee}c fee) · Cancellable`;
  return `${contribution.amount}c (+${contribution.fee}c fee) · Unlock ${bountyClock(contribution.unlock,now)}`;
}

export function bountyPolicySummary(mode:CombatTermsVersion,now:number):string{
  const terms=personalCycleTerms(mode);
  const paused=isBountyHuntingPaused(mode,now);
  if(mode!==1){
    const win=eveningWindow(now);
    const phase=win.wildernessPeace?'Wilderness peace active':paused?'Hunt pause active':'Active hunting window';
    return `Competitive terms (${phase}): hunts pause 21:45–00:00 Chicago, wilderness peace at 22:00. Civic reward: ${terms.civicHunterCoins}c.`;
  }
  return `Original terms (${paused?'Grace pause active':'Active hunting window'}): hunts pause 21:30–00:00 Chicago. Civic reward: ${terms.civicHunterCoins}c.`;
}

export function bountyRow(bounty:FundedBounty,now:number,wanted:boolean,mode:CombatTermsVersion):string{
  const nextExpiry=bountyNextExpiry(bounty,now),reward=bountyActiveReward(bounty,now);
  const paused=isBountyHuntingPaused(mode,now);
  return `${reward} coins · ${!wanted?'Resolving':paused?'Hunting paused':'Active'}\n${nextExpiry!==undefined?`Next expiry: ${bountyTime(nextExpiry)}`:'Settlement pending'}`;
}

export function bountyDetails(bounty:FundedBounty,now?:number):string{
  const civicExpired=bounty.civic>0&&now!==undefined&&bounty.civicExpiry<=now;
  const civicLine=`Funded civic reward: ${bounty.civic} coins${bounty.civic?` · expiry ${bountyTime(bounty.civicExpiry)}${civicExpired?' (expired)':''} · recorded ${(bounty.civicTermsVersion??1)!==1?'competitive':'original'} terms`:''}`;
  const contribLines=bounty.contributions.map(row=>{
    const expired=now!==undefined&&row.expires<=now;
    const unlocked=now!==undefined&&!expired&&now>=row.unlock;
    return `${row.amount} player coins · expiry ${bountyTime(row.expires)}${expired?' (expired)':''}\n`+
      `${row.survivalForfeited?'Target survival share forfeited; unclaimed principal fully refunds at its saved expiry.':'Recorded survival split: half principal to a surviving target, half refunded to its poster.'}\n`+
      `Manual cancellation ${unlocked?'unlocked':'unlocks'} ${bountyTime(row.unlock)}${unlocked?' (cancellable now)':''}; posting fee ${row.fee} coins stays paid.`;
  });
  return [civicLine,...contribLines].join('\n\n');
}

function clockHHMM(epoch:number):string{
  const date=utcEpochToChicagoCivil(epoch);
  return `${String(date.hour).padStart(2,'0')}:${String(date.minute).padStart(2,'0')}`;
}

export function bountyRules(mode:CombatTermsVersion):string{
  const terms=personalCycleTerms(mode);
  const legacyTerms=personalCycleTerms(1);
  const compTerms=personalCycleTerms(2);
  const minAmount=VALID_PLAYER_CONTRIBUTION_AMOUNTS[0];
  const maxAmount=VALID_PLAYER_CONTRIBUTION_AMOUNTS[VALID_PLAYER_CONTRIBUTION_AMOUNTS.length-1];
  const stepAmount=VALID_PLAYER_CONTRIBUTION_AMOUNTS.length>1?VALID_PLAYER_CONTRIBUTION_AMOUNTS[1]-VALID_PLAYER_CONTRIBUTION_AMOUNTS[0]:10;
  const lockHours=Math.round(CANCELLATION_LOCK_DURATION_MS/3_600_000);
  const refDay=Date.UTC(2026,0,15,18,0,0);
  const v2Win=eveningWindow(refDay);
  const v1Sched=calculateBountySchedule(refDay);
  const v2Pause=clockHHMM(v2Win.warningAt);
  const v2Cutoff=clockHHMM(v2Win.cutoffAt);
  const v1Cutoff=clockHHMM(v1Sched.firstCutoff);
  const resumeClock=clockHHMM(v2Win.resumesAt);
  const survivalTopup=terms.civicSurvivalCoins-terms.civicHunterCoins;

  const scheduleLines=mode!==1
    ?[
        `• Active mode (Competitive): hunting and tracking pause ${v2Pause}–midnight (${resumeClock}) Chicago; wilderness peace starts at ${v2Cutoff} (Arena matches may continue).`,
        `• New contracts span two hunting sessions, each closing at ${v2Cutoff} Chicago.`,
        `• Old saved contracts: existing contracts keep their recorded rules, saved ${v1Cutoff} or ${v2Cutoff} deadlines, and saved amounts—inspect each target.`,
      ]
    :[
        `• Active mode (Original): hunting and tracking pause ${v1Cutoff}–midnight (${resumeClock}) Chicago.`,
        `• New contracts span two hunting sessions, each closing at ${v1Cutoff} Chicago.`,
        `• Old saved contracts: existing contracts keep their recorded rules, saved ${v1Cutoff} deadlines, and saved amounts—inspect each target.`,
      ];

  const civicLine=mode!==1
    ?`• New funded civic bounty (${CIVIC_BOUNTY_REQUIRED_STREAK}+ kill Rampage): ${terms.civicHunterCoins} coins for an eligible hunter; ${terms.civicSurvivalCoins} coins on survival when funded (+${survivalTopup}c reserve top-up).`
    :`• New funded civic bounty (${CIVIC_BOUNTY_REQUIRED_STREAK}+ kill Rampage): ${terms.civicHunterCoins} coins for an eligible hunter (${terms.civicSurvivalCoins} coins on survival when funded).`;

  return [
    'Bounties are PvP contracts. Item Requests pay for goods; Jobs pay for services.',
    '',
    tone('value','Posting, Stakes & Caps'),
    `• Post ${minAmount}–${maxAmount} coins in steps of ${stepAmount}, plus ${POSTING_FEE_PERCENT}% posting fee.`,
    `• Combined player pool is capped at ${MAX_PLAYER_POOL} coins per target.`,
    '',
    tone('value','Cancellation & Retained Fees'),
    `• The ${POSTING_FEE_PERCENT}% posting fee is non-refundable and retained on all cancellations, survival settlements, and refunds.`,
    `• Unclaimed contributions unlock for manual cancellation after ${lockHours} hours (100% principal refunded).`,
    '',
    tone('value','Hunting, Server Card & Tracking'),
    `• Accepting a hunt costs ${TRACKER_LICENSE_COST} coins (0c for Open Season Rampage unless lost to a counter-kill) and includes a tracking license. Acceptance starts tracking one target at a time. Stop tracking hides it.`,
    '• Carry your paired Server Card. Only accepted hunters can start a regular target hunt (no teammates in Competitive mode).',
    `• Your HUD shows an arrow, approximate distance and sample age. Samples update every ${NORMAL_SAMPLING_INTERVAL_SECONDS}s (${RADAR_OVERDRIVE_INTERVAL_SECONDS}s at ${RADAR_OVERDRIVE_STREAK_THRESHOLD}+ streak); offline, other-dimension and paused targets show their status. The target receives a warning within ${HEARTBEAT_TRIGGER_RADIUS_BLOCKS} blocks.`,
    '',
    tone('value','Schedule & Saved Contracts'),
    ...scheduleLines,
    '',
    tone('value','Survival, Counter-Kill & Rewards'),
    civicLine,
    `• New funded cycles reserve ${terms.reserveCoins} coins and pay a base Ascension prize of ${terms.ascensionCoins} coins. Previously saved prizes retain their recorded amounts.`,
    '• Hunter kill: eligible accepted hunter receives all active funded rewards; posters receive a trophy head.',
    '• Target survival: surviving target takes active civic reward + 50% of non-forfeited player principal (other 50% refunds to posters).',
    '• Forfeiture: qualifying non-hunter deaths forfeit civic funds and return 100% of unclaimed player principal to posters at saved expiry (never assume every contract still pays survival split).',
    `• Turn the Tables: if a target slays their active hunter, the target heals ${TURN_THE_TABLES_HEARTS_HEALED} hearts (${TURN_THE_TABLES_HP_HEALED} HP), takes up to ${TURN_THE_TABLES_MAX_COIN_TRANSFER} coins from the hunter, and revokes that hunter’s license.`,
    `• Civic terms reference: Original ${legacyTerms.civicHunterCoins}c/${legacyTerms.civicSurvivalCoins}c; Competitive ${compTerms.civicHunterCoins}c/${compTerms.civicSurvivalCoins}c.`,
    '',
    '• Viewing rules is read-only: no payout or refund occurs just by viewing. Full or uncertain native deliveries stay protected for recovery.',
  ].join('\n');
}
