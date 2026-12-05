import {getAccountRequestHolds} from './verified_wealth_snapshot.js';
import type {Player} from '@minecraft/server';
import type {EconomyPlatform} from './types.js';
import type {ServerMilestonesCompanion} from './advancements.js';
/** Eligibility comes from committed records. BA submission is not acknowledgement:
 * evidence remains available across reconnects until BA confirms durably. */
export function retryFinancialMilestones(player:Player,platform:EconomyPlatform,companion:Pick<ServerMilestonesCompanion,'isMilestoneConfirmed'|'grantMilestone'>):void {
 if(!player.isValid)return;
 const account=platform.account(player),diag=platform.engine.getDiagnostics();
 if(!diag.healthy||!diag.invariantHolds||diag.discrepancyCoins!==0||platform.engine.isFrozen()||platform.engine.isAccountFenced(account))return;
 const record=platform.engine.getAccount(account);if(!record)return;
 const eligible:string[]=[];
 if(record.centralBankerMilestoneEligible||record.coins+record.pendingCoins+getAccountRequestHolds(account,platform)>=500)eligible.push('central_banker');
 if(record.lifetimeSalesCoins>=500)eligible.push('market_maker');
 if(record.hasSoldRestockedStock||platform.restock?.templates().some(template=>template.owner===account&&template.completedRestockedSales>0))eligible.push('back_in_stock');
 if(platform.requests){
  const paid=platform.requests.all().filter(job=>job.rewardState==='PAID'&&job.fulfiller&&job.fulfiller!==job.poster);
  const deliveries=new Set(paid.filter(job=>job.fulfiller===account).map(job=>job.id));
  if(deliveries.size>=1)eligible.push('special_delivery');
  if(deliveries.size>=5)eligible.push('reliable_courier');
  if(paid.some(job=>job.poster===account))eligible.push('help_wanted');
 }
 for(const id of eligible){const milestone=`server_milestones:${id}`;if(!companion.isMilestoneConfirmed(player,milestone))companion.grantMilestone(player,milestone);}
}
export function installFinancialMilestones(platform:EconomyPlatform,companion:ServerMilestonesCompanion):void {
 companion.registerPendingRetryProvider(player=>retryFinancialMilestones(player,platform,companion));
}
