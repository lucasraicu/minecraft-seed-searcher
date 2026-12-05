import {CURRENT_COMPETITIVE_TERMS,personalCycleTerms} from './competitive_policy.js';
import type {FinancialDraft} from './financial_gateway.js';

export const STAFF_RESERVE_CONFIG = 'royal:staff_reserve_config';
export const STARTING_TREASURY_DIAMONDS = 1280;
export const STARTING_TREASURY_COINS = STARTING_TREASURY_DIAMONDS * 10;
export const TREASURY_LOW_FREE_COINS = 250;
export const TREASURY_ALERT_INTERVAL_MS = 30 * 60 * 1000;
export const FUNDED_ASCENSION_ACTIVATION='royal:funded_ascension_activation';
export const CYCLE_FUNDING_SHORTAGE='royal:cycle_funding_shortage';
export const STAFF_REFILL_TRIGGER_COINS=3000;
export const STAFF_REFILL_TARGET_COINS=5000;
export const STAFF_REFILL_MAX_DIAMONDS=500;
/** Only free Treasury participates. Existing commitments must stay in their
 * own holds. A partial refill may continue toward its original target. */
export function staffRefillPlan(freeCoins:number,verifiedStock:number,continuing=false):{diamonds:number;neededDiamonds:number;shortage:boolean;complete:boolean}{
  if(!Number.isSafeInteger(freeCoins)||freeCoins<0||!Number.isSafeInteger(verifiedStock)||verifiedStock<0||typeof continuing!=='boolean')throw Error('Invalid staff reserve snapshot');
  if(freeCoins>=STAFF_REFILL_TARGET_COINS||(!continuing&&freeCoins>=STAFF_REFILL_TRIGGER_COINS))return {diamonds:0,neededDiamonds:0,shortage:false,complete:true};
  const neededDiamonds=Math.min(STAFF_REFILL_MAX_DIAMONDS,Math.ceil((STAFF_REFILL_TARGET_COINS-freeCoins)/10));
  return {diamonds:Math.min(neededDiamonds,verifiedStock),neededDiamonds,shortage:verifiedStock<neededDiamonds,complete:false};
}
export interface TreasuryAlertState { version: 1; low: boolean; attemptedAt: number; }
export function treasuryAlertDecision(freeCoins: number, now: number, previous?: TreasuryAlertState):
  { notify: boolean; checkpoint: TreasuryAlertState } {
  if (!Number.isSafeInteger(freeCoins) || freeCoins < 0 || !Number.isSafeInteger(now) || now < 0) throw new Error('Invalid Treasury monitor snapshot');
  if (previous && (previous.version !== 1 || typeof previous.low !== 'boolean' || !Number.isSafeInteger(previous.attemptedAt) || previous.attemptedAt < 0)) throw new Error('Invalid Treasury notification checkpoint');
  const low = freeCoins < TREASURY_LOW_FREE_COINS;
  const notify = low && (!previous?.low || now >= previous.attemptedAt + TREASURY_ALERT_INTERVAL_MS);
  return { notify, checkpoint: { version: 1, low, attemptedAt: notify ? now : (previous?.attemptedAt ?? 0) } };
}


export interface FundedAscensionActivation {
  version:1;termsVersion:typeof CURRENT_COMPETITIVE_TERMS;enabledAt:number;enabledBy:string;
  freeCoinsAtActivation:number;sourceId:string;sourceRevision:number;
}

export function fundedAscensionActivation(value:FundedAscensionActivation|undefined):FundedAscensionActivation|undefined {
  if(value===undefined)return undefined;
  if(!value||value.version!==1||value.termsVersion!==CURRENT_COMPETITIVE_TERMS||
     !Number.isSafeInteger(value.enabledAt)||value.enabledAt<0||typeof value.enabledBy!=='string'||!value.enabledBy||
     !Number.isSafeInteger(value.freeCoinsAtActivation)||value.freeCoinsAtActivation<STARTING_TREASURY_COINS||
     typeof value.sourceId!=='string'||!value.sourceId||!Number.isSafeInteger(value.sourceRevision)||value.sourceRevision<1){
    throw Error('Funded Ascension activation proof is unreadable');
  }
  return value;
}

export interface CycleFundingShortage {version:1;observedAt:number;freeCoins:number;requiredCoins:number;}
export function recordCycleFundingShortage(draft:FinancialDraft,freeCoins:number,requiredCoins:number):void {
  const current=draft.data<CycleFundingShortage>(CYCLE_FUNDING_SHORTAGE);
  if(current&&current.observedAt>draft.now)return;
  draft.state(CYCLE_FUNDING_SHORTAGE,{version:1,observedAt:draft.now,freeCoins,requiredCoins} satisfies CycleFundingShortage);
}

export function cycleCapacity(freeCoins:number,megaHeadroom:number):number {
  if(!Number.isSafeInteger(freeCoins)||freeCoins<0||!Number.isSafeInteger(megaHeadroom)||megaHeadroom<0)throw Error('Invalid Treasury headroom');
  return Math.max(0,Math.floor((freeCoins-megaHeadroom)/personalCycleTerms(CURRENT_COMPETITIVE_TERMS).reserveCoins));
}
