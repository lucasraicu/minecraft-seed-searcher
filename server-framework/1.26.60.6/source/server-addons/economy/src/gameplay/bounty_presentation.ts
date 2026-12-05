import type {FundedBounty} from '../core/combat_services.js';
import {eveningWindow,personalCycleTerms,type CombatTermsVersion} from '../core/competitive_policy.js';
import {isBountyGracePeriod} from '../core/bounty_engine.js';
import {utcEpochToChicagoCivil} from '../core/lottery_schedule.js';
export function bountyTime(epoch:number):string{const date=utcEpochToChicagoCivil(epoch);return `${date.dateKey} ${String(date.hour).padStart(2,'0')}:${String(date.minute).padStart(2,'0')} Chicago`;}
export function bountyRow(bounty:FundedBounty,now:number,wanted:boolean,mode:CombatTermsVersion):string{
 const deadlines=[...(bounty.civic>0?[bounty.civicExpiry]:[]),...bounty.contributions.map(row=>row.expires)],active=deadlines.filter(expiry=>expiry>now),reward=(bounty.civicExpiry>now?bounty.civic:0)+bounty.contributions.filter(row=>row.expires>now).reduce((sum,row)=>sum+row.amount,0);
 const paused=mode===2?eveningWindow(now).huntPaused:isBountyGracePeriod(now);
 return `${reward} coins · ${!wanted?'Resolving':paused?'Hunting paused':'Active'}\n${active.length?`Next expiry: ${bountyTime(Math.min(...active))}`:'Settlement pending'}`;
}
export function bountyDetails(bounty:FundedBounty):string{
 return `Funded civic reward: ${bounty.civic} coins${bounty.civic?` · expiry ${bountyTime(bounty.civicExpiry)} · recorded ${bounty.civicTermsVersion===2?'competitive':'original'} terms`:''}\n`+
 bounty.contributions.map(row=>`${row.amount} player coins · expiry ${bountyTime(row.expires)}\n${row.survivalForfeited?'Target survival share forfeited; unclaimed principal fully refunds at its saved expiry.':'Recorded survival split: half principal to a surviving target, half refunded to its poster.'}\nManual cancellation unlocks ${bountyTime(row.unlock)}; posting fee ${row.fee} coins stays paid.`).join('\n\n');
}
export function bountyRules(mode:CombatTermsVersion):string{
 const terms=personalCycleTerms(mode);
 return `Bounties are PvP contracts. Item Requests pay for goods; Jobs pay for services.\n\nPost 10–50 coins in steps of 10, plus 10% posting fee. The combined player pool is capped at 50 coins. The fee is retained on refunds. Unclaimed contributions may be cancelled after four hours.\nAccepting a hunt costs 2 coins and includes a target-bound compass. Carry your paired Server Card and leave a free inventory slot. Only accepted hunters can start the target hunt.\n${mode===2?'Hunting and tracking pause 21:45–midnight Chicago. New contracts use two sessions ending at 22:00. Wilderness peace starts at 22:00.':'Hunting and tracking pause 21:30–midnight Chicago. Original contracts retain their saved 21:30 deadlines.'}\n\nNew funded civic hunting rewards use ${terms.civicHunterCoins} coins. Existing contracts keep their actual saved amounts, deadlines and survival/refund terms; inspect each target. An eligible hunter receives its remaining active funded rewards. Target survival shares can be forfeited by qualifying deaths; never assume every contract still pays that share.\n\nNo payout or refund occurs just by browsing. Full or uncertain native deliveries remain protected for recovery.`;
}
