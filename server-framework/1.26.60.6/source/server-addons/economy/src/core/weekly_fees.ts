import {checkedCoins,checkedCoinSum,validatePublicHold,type PublicHoldRecord} from './financial_state.js';
import {dayOfWeek,shiftDateKey,utcEpochToChicagoCivil} from './lottery_schedule.js';

export const FEE_SOURCES=['marketTax','withdrawal','stallOpening','stallUpgrade','requestUpgrade','bountyPosting','arenaHouse','huntLicence','ticket','crownPeek','templatePurchase'] as const;
export type CollectedSource=typeof FEE_SOURCES[number];
export type FeeTally=Partial<Record<CollectedSource,number>>;
export const WEALTH_SHARE_PERCENT=10;
const PREFIX='weekly:fees:';
export function feeWeek(now:number):string{
 const date=utcEpochToChicagoCivil(now),weekday=dayOfWeek(date.year,date.month,date.day);
 return shiftDateKey(date.dateKey,weekday===6&&date.hour>=22?1:-weekday);
}
export function readWeeklyFees(holds:Map<string,PublicHoldRecord>,week:string):FeeTally{
 const hold=holds.get(PREFIX+week);if(!hold)return {};
 validatePublicHold(hold);
 if(hold.kind!=='SERVICE_STATE'||hold.coins!==0||!hold.payload)throw Error('Invalid weekly fee record');
 const data=JSON.parse(hold.payload).data;
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid weekly fee totals');
 for(const [key,value] of Object.entries(data)){
  if(!FEE_SOURCES.includes(key as CollectedSource))throw Error('Unknown recorded fee source');
  checkedCoins(value as number,'weekly fee total');
 }
 return data;
}
export function recordWeeklyFee(holds:Map<string,PublicHoldRecord>,coins:number,now:number,source:CollectedSource):void{
 if(!FEE_SOURCES.includes(source))throw Error('Unknown collected fee source');
 checkedCoins(coins,'collected amount');if(!coins)return;
 const week=feeWeek(now),key=PREFIX+week,previous=holds.get(key),data=readWeeklyFees(holds,week);
 data[source]=checkedCoinSum([data[source]??0,coins],'weekly fee total');
 if(!previous){
  const oldest=shiftDateKey(week,-7*7);
  for(const id of holds.keys())if(id.startsWith(PREFIX)&&id.slice(PREFIX.length)<oldest){
   readWeeklyFees(holds,id.slice(PREFIX.length));holds.delete(id);
  }
  if(holds.size>=8192)throw Error('Weekly fee record capacity reached');
 }
 holds.set(key,validatePublicHold({holdId:key,kind:'SERVICE_STATE',status:'HELD',coins:0,
  createdAt:previous?.createdAt??now,revision:(previous?.revision??0)+1,payload:JSON.stringify({version:1,data})}));
}
// Lottery tickets, template purchases and the Crown Auction peek are tallied but never shared.
export const UNSHARED_FEE_SOURCES:readonly CollectedSource[]=['ticket','templatePurchase','crownPeek'];
export function weeklyWealthShare(tally:FeeTally):number{
 const eligible=checkedCoinSum(FEE_SOURCES.filter(s=>!UNSHARED_FEE_SOURCES.includes(s)).map(s=>tally[s]??0),'eligible weekly fees');
 return Math.floor(eligible/100)*WEALTH_SHARE_PERCENT+Math.floor((eligible%100)*WEALTH_SHARE_PERCENT/100);
}
