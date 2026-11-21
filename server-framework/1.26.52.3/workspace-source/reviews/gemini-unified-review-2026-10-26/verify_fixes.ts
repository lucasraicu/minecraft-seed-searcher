import assert from 'node:assert/strict';
import { EconomyEngine } from '../../server-addons/economy/src/core/engine.js';
import { MockStoragePort, MockInventoryPort, MockEscrowPort } from '../../server-addons/economy/tests/core/mock_ports.js';
import { CombatRuntime } from '../../server-addons/economy/src/runtime/combat_runtime.js';
import { SessionManager } from '../../server-addons/economy/src/gameplay/validation.js';
import { hasPlayerBountyCompass } from '../../server-addons/economy/src/runtime/tracker_compass.js';

// 1. Zero-Coin Stall Claim is Rejected; 10-Coin Paid Claim Succeeds with Tier 5
const storage = new MockStoragePort();
const inventory = new MockInventoryPort();
const escrow = new MockEscrowPort();
const engine = new EconomyEngine(storage, escrow, inventory, { storageBackend: 'cow' });
assert.equal(engine.initialize().ok, true);

engine.getOrCreateAccount('broke_seller', 'BrokeSeller');
assert.equal(engine.activateBankCard('broke_seller').ok, true);
const brokeClaim = engine.claimStall('broke_seller', 'stall_broke', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });
assert.equal(brokeClaim.ok, false, 'Zero-coin stall claim must be rejected');
assert.equal(brokeClaim.error?.code, 'INSUFFICIENT_FUNDS');

engine.getOrCreateAccount('seller', 'Seller');
assert.equal(engine.activateBankCard('seller').ok, true);
// Legitimately deposit 3 diamonds -> 30 coins preserving macro monetary invariant
inventory.getOrCreateInventory('seller').diamonds = 3;
assert.equal(engine.deposit('seller', 3).ok, true);
assert.equal(engine.getAccount('seller')!.coins, 30);

const claim = engine.claimStall('seller', 'stall1', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });
assert.equal(claim.ok, true, '10-coin stall claim must succeed');
assert.equal(engine.getAccount('seller')!.coins, 20, '10 coins debited for stall opening (30 - 10 = 20)');
assert.equal(claim.value.tier, 5, 'Stall initialized with tier 5');

// 2. Listing Limits (5 allowed on Tier 5; 6th rejected; upgrading to Tier 10 allows 6th)
for (let i = 0; i < 5; i++) {
  const item = { id: `item${i}`, typeId: 'minecraft:carrot', amount: 16 };
  inventory.getOrCreateInventory('seller').items.push(item);
  const listed = engine.listLot('seller', 'stall1', item, 10, 1);
  assert.equal(listed.ok, true, `Lot ${i + 1} must be listed`);
}

const sixthItem = { id: 'item5', typeId: 'minecraft:carrot', amount: 16 };
inventory.getOrCreateInventory('seller').items.push(sixthItem);
const sixthList = engine.listLot('seller', 'stall1', sixthItem, 10, 1);
assert.equal(sixthList.ok, false, '6th lot on tier 5 stall must be rejected');
assert.equal(sixthList.error?.code, 'LOT_LIMIT_EXCEEDED');

// Upgrade to tier 10 (costs 10 coins)
const upgrade = engine.upgradeStall('seller', 'stall1');
if (!upgrade.ok) console.error("UPGRADE ERROR:", upgrade.error);
assert.equal(upgrade.ok, true, 'Upgrade to tier 10 must succeed');
assert.equal(engine.getAccount('seller')!.coins, 10, '10 coins debited for tier 10 upgrade (20 - 10 = 10)');
assert.equal(upgrade.value.newTier, 10);

// Now 6th listing succeeds
const sixthListRetry = engine.listLot('seller', 'stall1', sixthItem, 10, 1);
assert.equal(sixthListRetry.ok, true, '6th lot listing succeeds after upgrade to tier 10');

// 3. Arena Native Identity Resolution
const runtime = new CombatRuntime({} as any);
runtime.bindPlayerIdentity('native-entity-alice', 'account-alice');
runtime.registerMatch({ matchId: 'match1', participants: [{ playerId: 'account-alice' }, { playerId: 'account-bob' }] } as any);
assert.ok(runtime.getPlayerActiveMatch('account-alice'), 'Account ID resolves active match');
assert.ok(runtime.getPlayerActiveMatch('native-entity-alice'), 'Native entity ID resolves active match');

// 4. Foreign / Stale Bounty Compass Validation
const foreign = {
  typeId: 'economy:bounty_compass',
  getDynamicProperty: (key: string) => key === 'economy:target' ? 'target1' : key === 'economy:hunter' ? 'another-owner' : 'stale-license'
};
const player = {
  getComponent: (key: string) => key === 'inventory' ? { container: { size: 1, getItem: () => foreign } } : undefined
};
assert.equal(hasPlayerBountyCompass(player as any, 'target1'), false, 'Foreign compass must NOT satisfy presence check');

// 5. Market Board Session Manager No Leaks
assert.equal(SessionManager.acquire('native-one' as any, 'market_board'), true);
SessionManager.release('native-one');
assert.equal(SessionManager.acquire('native-two' as any, 'market_board'), true, 'Player two can acquire after player one releases');
SessionManager.release('native-two');

console.log(JSON.stringify({
  fixes_verified: {
    zero_coin_stall_claim_blocked: true,
    paid_stall_claim_10_coins_debited: true,
    tier_5_listing_limit_enforced: true,
    stall_tier_upgrade_and_expansion_verified: true,
    arena_native_id_lookup_resolved: true,
    foreign_stale_compass_rejected: true,
    market_session_lock_released_cleanly: true
  }
}, null, 2));
