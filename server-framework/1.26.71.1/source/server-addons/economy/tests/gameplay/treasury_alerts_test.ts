import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notifyTreasuryOperators } from '../../src/gameplay/treasury_alerts.js';
import { MockPlayer } from './mock_minecraft.js';
test('Treasury warnings go only to operators and saved checkpoints prevent repeats after reload', () => {
  const operator=new MockPlayer('op','Operator',true), player=new MockPlayer('member','Member');
  const props=new Map<string,unknown>();
  (operator as any).getDynamicProperty=(key:string)=>props.get(key);
  (operator as any).setDynamicProperty=(key:string,value:unknown)=>props.set(key,value);
  notifyTreasuryOperators([operator,player] as any,249,1000);
  assert.equal(operator.messagesSent.length,1);assert.equal(player.messagesSent.length,0);
  notifyTreasuryOperators([operator,player] as any,0,2000);
  assert.equal(operator.messagesSent.length,1);
  notifyTreasuryOperators([operator] as any,12800,3000);
  notifyTreasuryOperators([operator] as any,249,4000);
  assert.equal(operator.messagesSent.length,2);
  assert.match(operator.messagesSent[0],/249 coins/);
  assert.match(operator.messagesSent[0],/Reserved rewards are excluded/);
});
