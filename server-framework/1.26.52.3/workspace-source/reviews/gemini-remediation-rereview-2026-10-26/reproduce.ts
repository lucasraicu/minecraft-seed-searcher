import assert from 'node:assert/strict';
import {EconomyEngine} from '../../server-addons/economy/src/core/engine.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../../server-addons/economy/tests/core/mock_ports.js';
const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
assert.equal(engine.initialize().ok,true);
engine.getOrCreateAccount('seller','Seller');
inventory.getOrCreateInventory('seller').diamonds=10;
assert.equal(engine.deposit('seller',10).ok,true);
assert.equal(engine.activateBankCard('seller').ok,true);
assert.equal(engine.claimStall('seller','stall1','Shop',{dimension:'overworld',x:0,y:64,z:0}).ok,true);
const first=engine.upgradeStall('seller','stall1');assert.equal(first.ok,true);
const warm=engine.getLedger().stalls.get('stall1')!;
assert.equal(warm.tier,10);assert.equal(warm.columnId,'col_stall1');
const cold=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
const reloaded=cold.getLedger().stalls.get('stall1')!;
assert.equal(reloaded.tier,undefined);assert.equal(reloaded.columnId,undefined);
const coinsBefore=cold.getAccount('seller')!.coins;
const repurchase=cold.upgradeStall('seller','stall1');assert.equal(repurchase.ok,true);
assert.equal(cold.getAccount('seller')!.coins,coinsBefore-10);
assert.equal(cold.getLedger().stalls.get('stall1')!.tier,10);
// A stale confirmation for 5->10 is indistinguishable to this API from buying 10->20.
const stale=cold.upgradeStall('seller','stall1');assert.equal(stale.ok,true);
if(stale.ok){assert.equal(stale.value.cost,20);assert.equal(stale.value.newTier,20);}
console.log(JSON.stringify({reproduced:{purchased_tier_and_column_disappear_on_cold_load:true,same_upgrade_charged_again_after_restart:true,stale_upgrade_request_can_charge_next_tier:true}},null,2));
