import type {StreakKillResult} from './streak_powers.js';
import type {FinancialDraft} from './financial_gateway.js';
import {queueRewardNotice} from './lottery_services.js';

/** Facts captured by a confirmed wilderness result, before the streak is reset. */
export type CombatTownNotice =
  | {milestone:3|4|7|9}
  | {milestone:5;civicCoins:number}
  | {milestone:10;treasuryCoins:0|100|200;sweptCoins:number;bestStreak:number;careerKills:number}
  | {claim:true;stoppedStreak:number}
  | {expiry:'SURVIVAL'|'REFUND'|'FORFEITED';target:string;episode:number;forfeited:boolean};

/** Zero-money unlocks use the same guarded notice outbox as paid settlements.
 * Financial facts attached to a paid notice travel with that existing receipt. */
export function queueStreakUnlock(draft:FinancialDraft,id:string,accountId:string,combat:CombatTownNotice):void {
  if(draft.holds.rewardNotices.size>=1024)return;
  queueRewardNotice(draft,{
    id,kind:'STREAK_UNLOCK',accountId,amount:0,paidCoins:0,pendingCoins:0,timestamp:draft.now,combat,
  });
}

/** Derive notice facts from the exact successful rules result and saved coin terms. */
export function streakNoticeFacts(result:Readonly<StreakKillResult>):CombatTownNotice|undefined {
  if(!result.success)return undefined;
  const ascension=result.ascensionResult;
  if(result.isAscension&&ascension){
    const treasuryCoins=ascension.treasuryJackpotCoins;
    if(treasuryCoins!==0&&treasuryCoins!==100&&treasuryCoins!==200)return undefined;
    return {milestone:10,treasuryCoins,sweptCoins:ascension.civicBountySweptCoins+ascension.playerBountySweptCoins,
      bestStreak:result.newState.killStreakBest,careerKills:result.newState.slayerKillsTotal};
  }
  const milestone=result.newState.currentStreak;
  if(milestone===5)return {milestone,civicCoins:result.civicBountyStaked?result.civicBountyAmount:0};
  if(milestone===3||milestone===4||milestone===7||milestone===9)return {milestone};
  return undefined;
}
