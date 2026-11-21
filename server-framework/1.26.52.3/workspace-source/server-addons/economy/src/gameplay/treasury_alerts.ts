import { PlayerPermissionLevel, type Player } from '@minecraft/server';
import { treasuryAlertDecision, TREASURY_LOW_FREE_COINS, STARTING_TREASURY_DIAMONDS, type TreasuryAlertState } from '../core/treasury_policy.js';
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
