// Read-only source probe: bundle in memory and use only mock persistence/inventories.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('../../server-addons/economy/', import.meta.url));
const require = createRequire(`${root}package.json`);
const {build} = require('esbuild');
const bundle = await build({
  stdin: {contents: "export {EconomyEngine} from './src/core/engine.ts'; export {MockStoragePort, MockEscrowPort, MockInventoryPort} from './tests/core/mock_ports.ts';", resolveDir: root},
  bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'silent',
});
const {EconomyEngine, MockStoragePort, MockEscrowPort, MockInventoryPort} = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
function fixture() {
  const store = new MockStoragePort(), escrow = new MockEscrowPort(), inventory = new MockInventoryPort();
  const engine = new EconomyEngine(store, escrow, inventory);
  assert.equal(engine.initialize().ok, true);
  inventory.getOrCreateInventory('alice').diamonds = 20;
  assert.equal(engine.deposit('alice', 20).ok, true);
  return {engine, reload: () => new EconomyEngine(store, escrow, inventory)};
}
const results = {};
for (const [name, burned, reserveDecrease] of [['market_tax', 5, 0], ['cashout_fee', 1, 1]]) {
  const {engine, reload} = fixture();
  // Simulate the specification's final coin/reserve state, not a physical withdrawal.
  engine.getLedger().accounts.get('alice').coins -= burned + 10 * reserveDecrease;
  engine.getLedger().reserveDiamonds -= reserveDecrease;
  engine.getLedger().totalTaxBurnedCoins = burned;
  const invariant = engine.getLedger().checkInvariant();
  assert.equal(invariant.holds, false);
  assert.equal(invariant.diff, -burned);
  engine.commit();
  const restarted = reload();
  assert.equal(restarted.initialize().ok, false);
  results[name] = {invariant, reloadRefused: true};
}
{
  const {engine, reload} = fixture();
  engine.getLedger().accounts.get('alice').recentSales = [{grossCoins: 100, taxCoins: 5, netCoins: 95}];
  engine.getLedger().totalTaxBurnedCoins = 0;
  engine.commit();
  const restarted = reload();
  assert.equal(restarted.initialize().ok, true);
  assert.equal(restarted.getLedger().accounts.get('alice').recentSales, undefined);
  assert.equal(restarted.getLedger().totalTaxBurnedCoins, undefined);
  results.persistence = {recentSalesDropped: true, burnCounterDropped: true};
}
{
  const {engine, reload} = fixture();
  engine.getLedger().operations[0] = {...engine.getLedger().operations[0], type: 'TRANSFER'};
  engine.commit();
  const restarted = reload();
  assert.equal(restarted.initialize().ok, false);
  results.newOperationType = {reloadRefused: true};
}
console.log(JSON.stringify({status: 'PASS', scope: 'Current-source behavior; proposed features are not implemented', results}, null, 2));
