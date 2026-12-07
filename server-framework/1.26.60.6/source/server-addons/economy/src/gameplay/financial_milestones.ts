import {getAccountRequestHolds} from './verified_wealth_snapshot.js';
import type {Player} from '@minecraft/server';
import type {EconomyPlatform} from './types.js';
import type {ServerMilestonesCompanion} from './advancements.js';

const FINANCIAL_MILESTONES = ['central_banker', 'market_maker', 'back_in_stock', 'special_delivery', 'reliable_courier', 'help_wanted'] as const;
type FinancialMilestone = typeof FINANCIAL_MILESTONES[number];

/** Eligibility comes from committed records. BA submission is not acknowledgement:
 * evidence remains available across reconnects until BA confirms durably. */
export function retryFinancialMilestones(player:Player,platform:EconomyPlatform,companion:Pick<ServerMilestonesCompanion,'loadPersistedMilestones'|'isMilestoneConfirmed'|'grantMilestone'>):void {
 if(!player.isValid)return;
 const account=platform.account(player);
 if(platform.engine.isFrozen()||platform.engine.isAccountFenced(account))return;
 const record=platform.engine.getAccount(account);if(!record)return;
 const confirmed = companion.loadPersistedMilestones(player);
 const open = (id: FinancialMilestone) => !confirmed.has(`server_milestones:${id}`);
 if (!FINANCIAL_MILESTONES.some(open)) return;

 const eligible:FinancialMilestone[]=[];
 if(open('central_banker')&&(record.centralBankerMilestoneEligible||record.coins+record.pendingCoins+getAccountRequestHolds(account,platform)>=500))eligible.push('central_banker');
 if(open('market_maker')&&record.lifetimeSalesCoins>=500)eligible.push('market_maker');
 if(open('back_in_stock')&&(record.hasSoldRestockedStock||platform.restock?.templates().some(template=>template.owner===account&&template.completedRestockedSales>0)))eligible.push('back_in_stock');
 if(platform.requests&&(open('special_delivery')||open('reliable_courier')||open('help_wanted'))){
  const paid=platform.requests.all().filter(job=>job.rewardState==='PAID'&&job.fulfiller&&job.fulfiller!==job.poster);
  const deliveries=new Set(paid.filter(job=>job.fulfiller===account).map(job=>job.id));
  if(open('special_delivery')&&deliveries.size>=1)eligible.push('special_delivery');
  if(open('reliable_courier')&&deliveries.size>=5)eligible.push('reliable_courier');
  if(open('help_wanted')&&paid.some(job=>job.poster===account))eligible.push('help_wanted');
 }
 if (!eligible.length) return;
 // Readiness is required for every potential award. The synchronous retry loop
 // can call other providers between players, so a verdict is scoped to this player.
 const diag=platform.engine.getDiagnostics();
 if(!diag.healthy||!diag.invariantHolds||diag.discrepancyCoins!==0||platform.engine.isFrozen()||platform.engine.isAccountFenced(account))return;
 for(const id of eligible){const milestone=`server_milestones:${id}`;if(!companion.isMilestoneConfirmed(player,milestone))companion.grantMilestone(player,milestone);}
}
export function installFinancialMilestones(platform:EconomyPlatform,companion:ServerMilestonesCompanion):void {
 companion.registerPendingRetryProvider(player=>retryFinancialMilestones(player,platform,companion));
}
