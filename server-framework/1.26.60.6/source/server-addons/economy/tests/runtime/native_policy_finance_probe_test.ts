import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore native-shaped runner fixture
import {world,Container,mockControl} from '@minecraft/server';
import {qualifyNativePolicyFinance,verifyStoppedNativePolicyFinance} from '../../../../reviews/competitive-survival-2026-10-28/policy_finance_service.js';
test('the exact future policy probe preserves legacy promises, freezes tied winners before payment and verifies saved rights after a cold object reload',async()=>{
 mockControl.reset();const players=['native_policy_a','native_policy_b','native_policy_admin'].map(id=>{
  const container=new Container(36),player:any={id,isValid:true,name:id,getComponent:()=>({container}),getDynamicProperty:(key:string)=>key==='bedrock_econ:account_id'?id:undefined};
  world.setDynamicProperty(`bedrock_econ:account_binding:${id}`,id);world.setDynamicProperty(`bedrock_econ:player_binding:${id}`,id);return player;
 });
 world.getAllPlayers=()=>players;const platform:any={account:(player:any)=>player.id},receipt:any={checks:{}};
 await qualifyNativePolicyFinance(platform,players as [any,any,any],receipt);assert.equal(receipt.checks.nativeVersionedOldAndNewPromises,true);assert.equal(receipt.checks.nativeEveningFreezeBeforePayout,true);assert.equal(receipt.checks.nativeWeeklyTieChartersAndSnapshots,true);assert.equal(receipt.policyDeathCreditsSeeded,true);
 verifyStoppedNativePolicyFinance(platform,receipt);assert.equal(receipt.checks.nativeCompetitionStoppedRecovery,true);
 // This runner is an offline fixture check. Only a later actual BDS process
 // capture and exact stopped restore can qualify the native policy gate.
});
