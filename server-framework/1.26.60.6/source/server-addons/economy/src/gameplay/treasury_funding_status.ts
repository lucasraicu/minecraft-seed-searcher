import {ROYAL_FREE_HOLD} from '../core/financial_gateway.js';
import {computeMegaRoundSchedule,megaFundingCloseEpochMs,MEGA_PRIZE_COINS} from '../core/mega_lottery.js';
import {CYCLE_FUNDING_SHORTAGE,cycleCapacity,STAFF_REFILL_TRIGGER_COINS,STAFF_REFILL_TARGET_COINS,STAFF_REFILL_MAX_DIAMONDS,type CycleFundingShortage} from '../core/treasury_policy.js';
import type {Installed} from './financial_gameplay.js';

export function staffFundingLines(state:Installed,now:number):string[] {
  const ledger=state.gateway.engine.getLedger(),holds=ledger.publicHolds;
  const free=holds.get(ROYAL_FREE_HOLD)?.coins??0,mega=holds.get('mega:prize')?.coins??0;
  let cycleCoins=0,otherRoyal=0;
  for(const hold of holds.values()){
    if(hold.kind!=='ROYAL_TREASURY'||hold.holdId===ROYAL_FREE_HOLD)continue;
    if(hold.holdId.startsWith('royal:streak:'))cycleCoins+=hold.coins;
    else otherRoyal+=hold.coins;
  }
  const week=computeMegaRoundSchedule(now),beforeFundingClose=now<megaFundingCloseEpochMs(week);
  let megaLabel:string,megaHeadroom=0,verifiedMega=true;
  try{
    const clock=state.lottery.megaClock();
    if(clock?.roundId===week.roundId&&(clock.status==='DRAWN'||clock.status==='CANCELLED')){
      megaLabel='Current Mega round settled';
    }else if(clock?.roundId===week.roundId){
      if(mega!==MEGA_PRIZE_COINS)throw Error('Current Mega prize backing differs');
      megaLabel=`Current Mega prize backed: ${mega} coins`;
    }else if(beforeFundingClose){
      megaHeadroom=MEGA_PRIZE_COINS;
      megaLabel=`Current Mega needs ${MEGA_PRIZE_COINS} coins of backing before the funding cutoff`;
    }else{
      megaLabel='Current Mega missed its funding cutoff';
    }
  }catch{megaLabel='Mega funding is unreadable. Capacity estimate unavailable';verifiedMega=false;}
  const stock=state.staffReserve.verifiedStock(),fault=state.gateway.read<CycleFundingShortage>(CYCLE_FUNDING_SHORTAGE);
  return [
    `Free Treasury: ${free} coins. Streak reserves: ${cycleCoins} coins. Other Royal holds: ${otherRoyal} coins.`,
    megaLabel+'.',
    ...(!verifiedMega?[]:[`New funded cycles affordable ${megaHeadroom?'with Mega headroom reserved in this estimate':'from free Treasury'}: ${cycleCapacity(free,megaHeadroom)}.`]),
    stock.status==='VERIFIED'?`Verified staff stock: ${stock.diamonds} ordinary diamonds.`:
      stock.status==='UNCONFIGURED'?'No registered staff chest.':'Staff chest stock is unavailable.',
    `Refill below ${STAFF_REFILL_TRIGGER_COINS} free coins, toward ${STAFF_REFILL_TARGET_COINS}, at most ${STAFF_REFILL_MAX_DIAMONDS} diamonds per operation.`,
    ...(fault?[`Last unfunded cycle needed ${fault.requiredCoins} coins and found ${fault.freeCoins} free. At the time it needed ${fault.requiredCoins-fault.freeCoins} more coins.`]:[]),
  ];
}
