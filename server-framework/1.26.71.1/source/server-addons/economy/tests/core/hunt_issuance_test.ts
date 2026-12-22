import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { FinancialGateway, ROYAL_FREE_HOLD } from '../../src/core/financial_gateway.js';
import { CombatServices } from '../../src/core/combat_services.js';
import {
  witnessHuntDelivery,
  recordHuntSpaceBlocked,
  canRetryDelivery,
} from '../../src/core/hunt_issuance.js';
import { MockStoragePort, MockInventoryPort, MockEscrowPort } from './mock_ports.js';
import { chicagoCivilToUtcEpoch } from '../../src/core/lottery_schedule.js';

const T = chicagoCivilToUtcEpoch(2026, 10, 26, 14, 0).epochMs;

function fixture(royalReserveCoins = 1000) {
  const storage = new MockStoragePort();
  const inventory = new MockInventoryPort();
  const escrow = new MockEscrowPort();
  const engine = new EconomyEngine(storage, escrow, inventory, { storageBackend: 'cow' });
  assert.equal(engine.initialize().ok, true);

  for (const name of ['hunter1', 'hunter2', 'outlaw', 'poster', 'treasurer']) {
    inventory.getOrCreateInventory(name).diamonds = 100;
    assert.equal(engine.deposit(name, 100).ok, true);
  }

  const gateway = new FinancialGateway(engine);
  const service = new CombatServices(gateway);

  if (royalReserveCoins > 0) {
    gateway.transact({ issuer: 'test_seed', sequence: 1, body: { coins: royalReserveCoins }, now: T }, draft => {
      draft.debit('treasurer', royalReserveCoins);
      draft.put(ROYAL_FREE_HOLD, 'ROYAL_TREASURY', royalReserveCoins);
      return { funded: royalReserveCoins };
    });
  }

  return { storage, inventory, escrow, engine, gateway, service };
}

describe('Hunt Issuance & Delivery Lifecycle (Core)', () => {
  it('creates pre-native intent record and maintains idempotency', () => {
    const f = fixture();
    f.service.postBounty('poster', 'outlaw', 20, 1, T);

    const receipt1 = f.service.acceptHunt('hunter1', 'outlaw', 1, T + 1);
    assert.equal(receipt1.accepted, true);
    assert.equal(receipt1.cost, 2);
    assert.ok(receipt1.licenseId);
    assert.ok(receipt1.issuanceId);

    const issuance1 = f.service.getIssuance('hunter1', 'outlaw', 1);
    assert.ok(issuance1);
    assert.equal(issuance1.status, 'READY');
    assert.equal(issuance1.kind, 'PAID');
    assert.equal(issuance1.cost, 2);
    assert.equal(issuance1.hunter, 'hunter1');
    assert.equal(issuance1.target, 'outlaw');
    assert.equal(issuance1.episode, 1);
    assert.equal(canRetryDelivery(issuance1), true);

    // Repeat acceptance returns existing record without extra charge
    const beforeCoins = f.engine.getAccount('hunter1')!.coins;
    const receipt2 = f.service.acceptHunt('hunter1', 'outlaw', 2, T + 2);
    assert.equal(receipt2.cost, 0);
    assert.equal(f.engine.getAccount('hunter1')!.coins, beforeCoins);
  });

  it('witnesses delivery and updates status to DELIVERED with delivery witness', () => {
    const f = fixture();
    f.service.postBounty('poster', 'outlaw', 20, 1, T);
    const receipt = f.service.acceptHunt('hunter1', 'outlaw', 1, T + 1);

    f.service.beginIssuanceWrite('hunter1','outlaw',1,T+9);
    const witnessed = f.service.recordIssuanceDelivery(
      'hunter1',
      'outlaw',
      1,
      {
        slot: 3,
        typeId: 'economy:bounty_compass',
        licenseId: receipt.licenseId,
        target: 'outlaw',
        hunter: 'hunter1',
        episode: 1,
        deliveredAt: T + 10,
      },
      T + 10
    );

    assert.equal(witnessed.status, 'DELIVERED');
    assert.equal(witnessed.attempts, 2);
    assert.ok(witnessed.witness);
    assert.equal(witnessed.witness.slot, 3);
    assert.equal(witnessed.witness.typeId, 'economy:bounty_compass');
    assert.equal(canRetryDelivery(witnessed), false);

    const readback = f.service.getIssuance('hunter1', 'outlaw', 1);
    assert.equal(readback?.status, 'DELIVERED');
  });

  it('records capacity space block (zero-delivery proven) and permits bounded retry', () => {
    const f = fixture();
    f.service.postBounty('poster', 'outlaw', 20, 1, T);
    f.service.acceptHunt('hunter1', 'outlaw', 1, T + 1);

    const blocked = f.service.recordIssuanceSpaceBlocked('hunter1', 'outlaw', 1, T + 5, 'INVENTORY_FULL');
    assert.equal(blocked.status, 'PENDING_INVENTORY_SPACE');
    assert.equal(blocked.failureReason, 'INVENTORY_FULL');
    assert.equal(canRetryDelivery(blocked), true);

    // Can be witnessed later when space becomes available
    f.service.beginIssuanceWrite('hunter1','outlaw',1,T+9);
    const delivered = f.service.recordIssuanceDelivery(
      'hunter1',
      'outlaw',
      1,
      {
        typeId: 'economy:bounty_compass',
        licenseId: blocked.licenseId,
        target: 'outlaw',
        hunter: 'hunter1',
        episode: 1,
        deliveredAt: T + 20,
      },
      T + 20
    );
    assert.equal(delivered.status, 'DELIVERED');
  });

  it('records ambiguous write state and strictly blocks automatic retry', () => {
    const f = fixture();
    f.service.postBounty('poster', 'outlaw', 20, 1, T);
    f.service.acceptHunt('hunter1', 'outlaw', 1, T + 1);

    const ambiguous = f.service.recordIssuanceAmbiguousBlocked(
      'hunter1',
      'outlaw',
      1,
      'ADD_ITEM_THROW: Simulated native failure',
      T + 5
    );

    assert.equal(ambiguous.status, 'AMBIGUOUS_BLOCKED');
    assert.ok(/Simulated native failure/.test(ambiguous.failureReason!));
    assert.equal(canRetryDelivery(ambiguous), false);

    // Cannot downgrade to space blocked or witness delivery on ambiguous record
    const issuer1 = 'test_downgrade_space';
    assert.throws(
      () =>
        f.gateway.transact({ issuer: issuer1, sequence: 1, body: {}, now: T + 6 }, draft => {
          recordHuntSpaceBlocked(draft, 'hunter1', 'outlaw', 1, T + 6);
        }),
      /Cannot downgrade ambiguous blocked issuance/
    );

    const issuer2 = 'test_downgrade_witness';
    assert.throws(
      () =>
        f.gateway.transact({ issuer: issuer2, sequence: 1, body: {}, now: T + 7 }, draft => {
          witnessHuntDelivery(
            draft,
            'hunter1',
            'outlaw',
            1,
            {
              typeId: 'economy:bounty_compass',
              licenseId: ambiguous.licenseId,
              target: 'outlaw',
              hunter: 'hunter1',
              episode: 1,
              deliveredAt: T + 7,
            },
            T + 7
          );
        }),
      /Cannot witness delivery on ambiguous blocked issuance/
    );
  });

  it('revokes issuances on target death while preserving other targets', () => {
    const f = fixture();
    f.service.postBounty('poster', 'outlaw', 20, 1, T);
    f.service.postBounty('poster', 'hunter2', 20, 2, T); // hunter2 is also wanted

    f.service.acceptHunt('hunter1', 'outlaw', 1, T + 1);
    f.service.acceptHunt('hunter1', 'hunter2', 2, T + 2);

    assert.equal(f.service.hunterIssuances('hunter1').length, 2);

    // Outlaw dies to hunter1
    f.service.wildernessDeath({
      victim: 'outlaw',
      killer: 'hunter1',
      lifeSequence: 1,
      now: T + 10,
      wilderness: true,
      serverVerified: true,
    });

    const outlawIssuance = f.service.getIssuance('hunter1', 'outlaw', 1);
    assert.equal(outlawIssuance?.status, 'REVOKED');

    // The other hunt on hunter2 remains intact
    const hunter2Issuance = f.service.getIssuance('hunter1', 'hunter2', 1);
    assert.ok(hunter2Issuance);
    assert.equal(hunter2Issuance.status, 'READY');
  });

  it('revokes hunter issuances on hunter death', () => {
    const f = fixture();
    f.service.postBounty('poster', 'outlaw', 20, 1, T);
    f.service.acceptHunt('hunter1', 'outlaw', 1, T + 1);
    f.service.acceptHunt('hunter2', 'outlaw', 1, T + 2);

    assert.equal(f.service.getIssuance('hunter1', 'outlaw', 1)?.status, 'READY');
    assert.equal(f.service.getIssuance('hunter2', 'outlaw', 1)?.status, 'READY');

    // hunter1 dies in wilderness (PvE)
    f.service.wildernessDeath({
      victim: 'hunter1',
      lifeSequence: 1,
      now: T + 10,
      wilderness: true,
      serverVerified: true,
    });

    assert.equal(f.service.getIssuance('hunter1', 'outlaw', 1)?.status, 'REVOKED');
    // hunter2's hunt on outlaw is completely unaffected
    assert.equal(f.service.getIssuance('hunter2', 'outlaw', 1)?.status, 'READY');
  });

  it('free Rampage hunt acceptance costs 0 coins and requires Rampage outlaw state', () => {
    const f = fixture();
    f.service.postBounty('poster', 'outlaw', 20, 1, T);

    // outlaw is not yet in Rampage state
    assert.throws(
      () => f.service.acceptHunt('hunter1', 'outlaw', 1, T + 1, true),
      /Target is not in Rampage state/
    );

    // Elevate outlaw to Rampage (kill streak 5 / civic bounty 50)
    let postSeq = 1;
    for (let life = 1; life <= 5; life++) {
      f.service.postBounty('poster', 'hunter2', 10, ++postSeq, T + life * 100);
      f.service.acceptHunt('outlaw', 'hunter2', life, T + life * 100);
      f.service.wildernessDeath({
        victim: 'hunter2',
        killer: 'outlaw',
        lifeSequence: life,
        now: T + life * 100 + 1,
        wilderness: true,
        serverVerified: true,
      });
    }

    const outlawBounty = f.service.bounties().find(b => b.target === 'outlaw');
    assert.ok(outlawBounty);
    assert.equal(outlawBounty.civic, 50);

    // Free Rampage hunt acceptance succeeds with 0 coins debited
    const beforeCoins = f.engine.getAccount('hunter1')!.coins;
    const freeReceipt = f.service.acceptHunt('hunter1', 'outlaw', 1, T + 1000, true);
    assert.equal(freeReceipt.accepted, true);
    assert.equal(freeReceipt.cost, 0);
    assert.equal(f.engine.getAccount('hunter1')!.coins, beforeCoins);

    const issuance = f.service.getIssuance('hunter1', 'outlaw', outlawBounty.episode);
    assert.ok(issuance);
    assert.equal(issuance.kind, 'FREE_RAMPAGE');
    assert.equal(issuance.cost, 0);
    assert.equal(issuance.status, 'READY');
  });

  it('free Rampage grant fails clearly when royal treasury reserve has insufficient funds without minting', () => {
    // Fixture with 0 royal treasury reserve
    const f = fixture(0);
    f.service.postBounty('poster', 'outlaw', 20, 1, T);

    // Make outlaw in Rampage state via streak profile >= 5
    f.gateway.transact({ issuer: 'seed_streak', sequence: 1, body: {}, now: T }, draft => {
      draft.state('combat:profile:outlaw', {
        streak: {
          accountId: 'outlaw',
          displayName: 'outlaw',
          currentStreak: 5,
          killStreakBest: 5,
          slayerKillsTotal: 5,
          totalAscensions: 0,
          activePerks: [],
        },
        elo: 1000,
        arenaWins: 0,
        arenaLosses: 0,
        arenaDraws: 0,
      });
      return { ok: true };
    });

    const beforeHunterCoins = f.engine.getAccount('hunter1')!.coins;
    const beforeTreasuryCoins = f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins ?? 0;

    // Must fail closed because royal treasury cannot fund the required 250 streak reserve!
    assert.throws(
      () => f.service.acceptHunt('hunter1', 'outlaw', 1, T + 10, true),
      /Insufficient royal treasury reserve to back hunt/
    );

    // Zero coins deducted from hunter, zero coins minted
    assert.equal(f.engine.getAccount('hunter1')!.coins, beforeHunterCoins);
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins ?? 0, beforeTreasuryCoins);
    assert.equal(f.service.isAcceptedHunter('hunter1', 'outlaw', T + 10), false);

    // A paid acceptance blocked by the Treasury explains the count (fee included) and charges nothing.
    assert.throws(
      () => f.service.acceptHunt('hunter1', 'outlaw', 1, T + 11),
      (error: Error) => /available \d+\. You were not charged\. .*!treasury/.test(error.message)
    );
    assert.equal(f.engine.getAccount('hunter1')!.coins, beforeHunterCoins);
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins ?? 0, beforeTreasuryCoins);
  });
});

it('never retries a native intent after cold restart, even when the item write acknowledgement is missing', () => {
 const f=fixture();f.service.postBounty('poster','outlaw',20,1,T);
 f.service.acceptHunt('hunter1','outlaw',1,T+1);
 f.service.beginIssuanceWrite('hunter1','outlaw',1,T+2);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
 assert.equal(cold.initialize().ok,true);
 const service=new CombatServices(new FinancialGateway(cold));
 assert.equal(service.getIssuance('hunter1','outlaw',1)?.status,'INTENT');
 assert.equal(canRetryDelivery(service.getIssuance('hunter1','outlaw',1)),false);
 assert.throws(()=>service.beginIssuanceWrite('hunter1','outlaw',1,T+3));
});
