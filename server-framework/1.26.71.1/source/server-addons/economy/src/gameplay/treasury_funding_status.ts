import {ROYAL_FREE_HOLD} from '../core/financial_gateway.js';
import {computeMegaRoundSchedule,megaFundingCloseEpochMs,MEGA_PRIZE_COINS} from '../core/mega_lottery.js';
import {CYCLE_FUNDING_SHORTAGE,cycleCapacity,staffRefillPlan,STAFF_REFILL_TRIGGER_COINS,STAFF_REFILL_TARGET_COINS,STAFF_REFILL_MAX_DIAMONDS,type CycleFundingShortage} from '../core/treasury_policy.js';
import type {Installed} from './financial_gameplay.js';

/** Why a staff refill will or won't run on the next check, so the funding screen shows the actual condition. */
export function staffRefillStatusLine(input:{launched:boolean;maintenance:boolean;free:number;active:boolean;
  stock:{status:'UNCONFIGURED'|'UNAVAILABLE'|'VERIFIED';diamonds?:number}}):string {
  const {launched,maintenance,free,active,stock}=input;
  if(!launched)return 'Staff refill: inactive until the competitive season is launched.';
  if(stock.status==='UNCONFIGURED')return 'Staff refill: blocked, no registered staff chest.';
  if(maintenance)return 'Staff refill: paused while the bank is in maintenance mode.';
  if(stock.status!=='VERIFIED')return 'Staff refill: blocked, the registered staff chest cannot be verified.';
  const plan=staffRefillPlan(free,stock.diamonds??0,active);
  if(plan.complete)return `Staff refill: not needed while free Treasury is at least ${STAFF_REFILL_TRIGGER_COINS} coins.`;
  if(!plan.diamonds)return `Staff refill: blocked, the staff chest has no ordinary diamonds (${plan.neededDiamonds} needed).`;
  return `Staff refill: the next check moves ${plan.diamonds} diamonds (${plan.diamonds*10} coins) into free Treasury${plan.shortage?`; ${plan.neededDiamonds-plan.diamonds} more diamonds are needed to reach ${STAFF_REFILL_TARGET_COINS}`:''}.`;
}

/** The latest automatic staff transfer recorded in the ledger, if any. */
export function lastStaffRefillLine(operations:readonly {type:string;status:string;initiatorAccountId:string;timestamp:number;details:Record<string,unknown>;failureReason?:string}[]):string|undefined {
  for(let i=operations.length-1;i>=0;i--){
    const op=operations[i];
    if(op.type!=='ROYAL_DEPOSIT'||op.initiatorAccountId!=='staff_reserve_monitor')continue;
    const when=new Date(op.timestamp).toISOString().slice(0,16).replace('T',' ')+' UTC';
    if(op.status==='COMMITTED')return `Last staff refill: ${Number(op.details.depositedDiamonds)} diamonds (${Number(op.details.treasuryCredit)} coins) at ${when}.`;
    return `Last staff refill attempt: ${op.status.toLowerCase()} at ${when}${op.failureReason?` (${op.failureReason.slice(0,80)})`:''}.`;
  }
  return undefined;
}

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
    staffRefillStatusLine({launched:Boolean(state.weekly.launch()),maintenance:state.platform.bank.isMaintenance()===true,free,
      active:state.gateway.read<{active?:boolean}>('royal:staff_reserve_monitor')?.active===true,stock}),
    ...[lastStaffRefillLine(ledger.operations)].filter((line):line is string=>line!==undefined),
    ...(fault?[`Last unfunded cycle needed ${fault.requiredCoins} coins and found ${fault.freeCoins} free. At the time it needed ${fault.requiredCoins-fault.freeCoins} more coins.`]:[]),
  ];
}
