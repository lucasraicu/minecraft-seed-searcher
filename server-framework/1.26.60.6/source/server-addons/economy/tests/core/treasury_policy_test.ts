import { test } from 'node:test';
import assert from 'node:assert/strict';
import { treasuryAlertDecision, STARTING_TREASURY_DIAMONDS, STARTING_TREASURY_COINS, TREASURY_ALERT_INTERVAL_MS } from '../../src/core/treasury_policy.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockStoragePort, MockInventoryPort, MockEscrowPort } from './mock_ports.js';
test('initial Treasury funding is1280 physical diamonds for12800 backed coins', () => {
  assert.equal(STARTING_TREASURY_DIAMONDS,1280); assert.equal(STARTING_TREASURY_COINS,12800);
});
test('starting funds require actual1280diamond custody and survive restart without a personal credit', () => {
  const storage=new MockStoragePort(), inventory=new MockInventoryPort(), escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
  assert.equal(engine.initialize().ok,true); engine.getOrCreateAccount('operator','Operator');
  inventory.getOrCreateInventory('operator').diamonds=1279;
  assert.equal(engine.depositRoyalDiamonds('operator',1280,1).ok,false);
  assert.equal(engine.getLedger().reserveDiamonds,0);
  inventory.getOrCreateInventory('operator').diamonds=1280;
  assert.equal(engine.depositRoyalDiamonds('operator',1280,1).ok,true);
  assert.equal(engine.getAccount('operator')!.coins,0);
  assert.equal(inventory.getOrCreateInventory('operator').diamonds,0);
  const cold=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
  assert.equal(cold.initialize().ok,true);
  assert.equal(cold.getLedger().publicHolds.get('royal:free')!.coins,12800);
  assert.equal(cold.getLedger().reserveDiamonds,1280);
  assert.equal(cold.getDiagnostics().invariantHolds,true);
  const replay=cold.depositRoyalDiamonds('operator',1280,1);
  assert.equal(replay.ok,false); // old nonce cannot perform a second physical deposit
  assert.equal(cold.getLedger().publicHolds.get('royal:free')!.coins,12800);
});
test('low reserve alerts are private-monitor decisions below250 with bounded repeat and rearming', () => {
  assert.equal(treasuryAlertDecision(250,1).notify,false);
  const first=treasuryAlertDecision(249,2); assert.equal(first.notify,true);
  assert.equal(treasuryAlertDecision(0,3,first.checkpoint).notify,false);
  assert.equal(treasuryAlertDecision(0,1,first.checkpoint).notify,false);
  assert.equal(treasuryAlertDecision(0,2+TREASURY_ALERT_INTERVAL_MS,first.checkpoint).notify,true);
  const funded=treasuryAlertDecision(12800,5,first.checkpoint);
  assert.equal(treasuryAlertDecision(249,6,funded.checkpoint).notify,true);
  assert.throws(()=>treasuryAlertDecision(-1,1));
});
