import {recordWeeklyFee,type CollectedSource} from './weekly_fees.js';
import { checkedCoins,checkedCoinSum,validatePublicHold,type MonetaryState,type PublicHoldRecord } from './financial_state.js';
import { utcEpochToChicagoCivil,dayOfWeek } from './lottery_schedule.js';
export const TREASURY_HOLD_ID='royal:free';
/** Latest approved policy: future overflow replenishes Treasury, never burns.
 * Already burned amounts are historical backing and remain untouched. */
export function routeCollectedFee(state:{monetary:MonetaryState;publicHolds:Map<string,PublicHoldRecord>},coins:number,commitTimestamp:number,source:CollectedSource):void {
  checkedCoins(coins,'collected fee');const date=utcEpochToChicagoCivil(commitTimestamp);
  recordWeeklyFee(state.publicHolds,coins,commitTimestamp,source);
  const daily=dayOfWeek(date.year,date.month,date.day)===6?0:Math.min(coins,100-state.monetary.lotteryPotCoins);
  state.monetary.lotteryPotCoins+=daily;
  const treasury=coins-daily;if(!treasury)return;
  const previous=state.publicHolds.get(TREASURY_HOLD_ID);
  if(previous&&(previous.kind!=='ROYAL_TREASURY'||previous.status!=='HELD'))throw new Error('Invalid Treasury root hold');
  const hold=validatePublicHold({...previous,holdId:TREASURY_HOLD_ID,kind:'ROYAL_TREASURY',status:'HELD',
    coins:checkedCoinSum([previous?.coins??0,treasury],'Treasury replenishment'),revision:checkedCoinSum([previous?.revision??0,1],'Treasury revision'),
    createdAt:previous?.createdAt??commitTimestamp});
  state.publicHolds.set(TREASURY_HOLD_ID,hold);
  state.monetary.publicHeldCoins=checkedCoinSum([state.monetary.publicHeldCoins,treasury],'public held coins');
}
