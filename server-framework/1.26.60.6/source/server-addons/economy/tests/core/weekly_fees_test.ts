import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
import {feeWeek,readWeeklyFees,recordWeeklyFee,weeklyWealthShare} from '../../src/core/weekly_fees.js';
import type {PublicHoldRecord} from '../../src/core/financial_state.js';
test('Saturday 22:00 Chicago moves both winter and summer fees to the next open week',()=>{
 for(const [month,day] of [[7,4],[12,5]]){
  const cutoff=chicagoCivilToUtcEpoch(2026,month,day,22,0).epochMs,holds=new Map<string,PublicHoldRecord>();
  assert.notEqual(feeWeek(cutoff-1),feeWeek(cutoff));
  recordWeeklyFee(holds,29,cutoff-1,'marketTax');recordWeeklyFee(holds,10,cutoff-1,'ticket');recordWeeklyFee(holds,100,cutoff-1,'templatePurchase');
  recordWeeklyFee(holds,1,cutoff,'marketTax');
  const cold=new Map<string,PublicHoldRecord>(JSON.parse(JSON.stringify([...holds])));
  assert.deepEqual(readWeeklyFees(cold,feeWeek(cutoff-1)),{marketTax:29,ticket:10,templatePurchase:100});
  assert.equal(weeklyWealthShare(readWeeklyFees(cold,feeWeek(cutoff-1))),2);
  assert.deepEqual(readWeeklyFees(cold,feeWeek(cutoff)),{marketTax:1});
  assert.throws(()=>recordWeeklyFee(holds,1,cutoff,'other' as any),/Unknown/);
 }
});
test('the Crown Auction peek is tallied but excluded from the weekly wealth share',()=>{
 const now=chicagoCivilToUtcEpoch(2026,12,2,12,0).epochMs,holds=new Map<string,PublicHoldRecord>();
 recordWeeklyFee(holds,50,now,'crownPeek');recordWeeklyFee(holds,50,now,'crownPeek');
 assert.deepEqual(readWeeklyFees(holds,feeWeek(now)),{crownPeek:100});
 assert.equal(weeklyWealthShare(readWeeklyFees(holds,feeWeek(now))),0);
 recordWeeklyFee(holds,100,now,'arenaHouse');recordWeeklyFee(holds,30,now,'ticket');recordWeeklyFee(holds,20,now,'templatePurchase');
 assert.equal(weeklyWealthShare(readWeeklyFees(holds,feeWeek(now))),10);
});
