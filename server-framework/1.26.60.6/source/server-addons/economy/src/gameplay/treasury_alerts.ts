import type {Installed} from './financial_gameplay.js';
import { PlayerPermissionLevel, type Player } from '@minecraft/server';
import { CYCLE_FUNDING_SHORTAGE,STAFF_REFILL_MAX_DIAMONDS,TREASURY_ALERT_INTERVAL_MS,type CycleFundingShortage,treasuryAlertDecision, TREASURY_LOW_FREE_COINS, STARTING_TREASURY_DIAMONDS, type TreasuryAlertState } from '../core/treasury_policy.js';
const CHECKPOINT = 'economy:treasury_low_alert';
/** Only notification bookkeeping lives on the player. All balances come from the ledger. */
export function notifyTreasuryOperators(players: readonly Player[], freeCoins: number, now: number): void {
  for (const player of players) {
    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) continue;
    try {
      const raw = player.getDynamicProperty(CHECKPOINT);
      const previous: TreasuryAlertState | undefined = raw === undefined ? undefined : JSON.parse(String(raw));
      const decision = treasuryAlertDecision(freeCoins, now, previous);
      if (JSON.stringify(previous) !== JSON.stringify(decision.checkpoint)) {
        const encoded = JSON.stringify(decision.checkpoint);
        player.setDynamicProperty(CHECKPOINT, encoded);
        if (player.getDynamicProperty(CHECKPOINT) !== encoded) throw new Error('Alert checkpoint could not be verified');
      }
      if (decision.notify) player.sendMessage(`§e[Treasury — operators only] Free reserve is ${freeCoins} coins, below ${TREASURY_LOW_FREE_COINS}. Reserved rewards are excluded. Replenish through Royal Treasury at the bank. Starting reserve target: ${STARTING_TREASURY_DIAMONDS} diamonds.`);
    } catch (error) { console.warn(`[Treasury alerts] ${String(error)}`); }
  }
}

const STAFF_CHECKPOINT='economy:staff_funding_alert_v1';
export function notifyStaffFunding(state:Installed,players:readonly Player[],now:number):void {
  const staff=players.filter(player=>player.isValid&&player.playerPermissionLevel===PlayerPermissionLevel.Operator);
  if(!staff.length)return;
  try{
    const stock=state.staffReserve.verifiedStock();
    const shortage=state.gateway.read<CycleFundingShortage>(CYCLE_FUNDING_SHORTAGE);
    const low=stock.status==='VERIFIED'&&stock.diamonds!==undefined&&stock.diamonds<STAFF_REFILL_MAX_DIAMONDS;
    for(const player of staff)try{
      const raw=player.getDynamicProperty(STAFF_CHECKPOINT);
      const seen=raw===undefined?{}:JSON.parse(String(raw));
      const failedStart=shortage!==undefined&&shortage.observedAt>(seen.faultAt??-1);
      const lowAlert=low&&(!seen.low||now-(seen.stockAt??0)>=TREASURY_ALERT_INTERVAL_MS);
      if(!failedStart&&!lowAlert&&low===Boolean(seen.low))continue;
      const bytes=JSON.stringify({low,stockAt:lowAlert?now:seen.stockAt,faultAt:failedStart?shortage.observedAt:seen.faultAt});
      player.setDynamicProperty(STAFF_CHECKPOINT,bytes);
      if(player.getDynamicProperty(STAFF_CHECKPOINT)!==bytes)continue;
      if(failedStart)player.sendMessage(`§e[Treasury] A new streak started without a cash guarantee. It needed ${shortage.requiredCoins} coins and found ${shortage.freeCoins} free. Shortfall: ${shortage.requiredCoins-shortage.freeCoins} coins.`);
      if(lowAlert)player.sendMessage(`§e[Treasury] The verified staff chest holds ${stock.diamonds} diamonds. Restock it with ordinary diamonds before the next refill.`);
    }catch{/* Stale alert bookkeeping cannot block Treasury or combat. */}
  }catch{/* The operator can inspect unverified stock without blocking other services. */}
}
