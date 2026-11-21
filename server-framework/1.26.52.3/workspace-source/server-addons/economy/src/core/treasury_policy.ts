export const STARTING_TREASURY_DIAMONDS = 1280;
export const STARTING_TREASURY_COINS = STARTING_TREASURY_DIAMONDS * 10;
export const TREASURY_LOW_FREE_COINS = 250;
export const TREASURY_ALERT_INTERVAL_MS = 30 * 60 * 1000;
export interface TreasuryAlertState { version: 1; low: boolean; attemptedAt: number; }
export function treasuryAlertDecision(freeCoins: number, now: number, previous?: TreasuryAlertState):
  { notify: boolean; checkpoint: TreasuryAlertState } {
  if (!Number.isSafeInteger(freeCoins) || freeCoins < 0 || !Number.isSafeInteger(now) || now < 0) throw new Error('Invalid Treasury monitor snapshot');
  if (previous && (previous.version !== 1 || typeof previous.low !== 'boolean' || !Number.isSafeInteger(previous.attemptedAt) || previous.attemptedAt < 0)) throw new Error('Invalid Treasury notification checkpoint');
  const low = freeCoins < TREASURY_LOW_FREE_COINS;
  const notify = low && (!previous?.low || now >= previous.attemptedAt + TREASURY_ALERT_INTERVAL_MS);
  return { notify, checkpoint: { version: 1, low, attemptedAt: notify ? now : (previous?.attemptedAt ?? 0) } };
}
