import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { installVendorMilestoneBridges } from '../../src/gameplay/vendor_milestone_bridges.js';

describe('Vendor Milestone Bridges Consumer Tests', () => {
  function setupTest() {
    const hooks = new Map<string, { eventKey: string; verifier: (player: any, raw: any) => boolean }>();
    const fakeCompanion: any = {
      registerExternalHook(milestoneId: string, eventKey: string, verifier: (player: any, raw: any) => boolean) {
        hooks.set(milestoneId, { eventKey, verifier });
      },
    };

    let bankState: any = { cx: 100, cz: -200 };
    const fakePlatform: any = {
      bank: {
        getState: () => bankState,
      },
    };

    installVendorMilestoneBridges(fakePlatform, fakeCompanion, { stalkerEncounters: true });

    return {
      hooks,
      getVerifier: (milestoneId: string) => hooks.get(milestoneId)?.verifier,
      setBankState: (state: any) => { bankState = state; },
    };
  }

  describe('Milestone #2: Loud and Clear (voice_linked)', () => {
    it('verifies valid linked player with dynamic property', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('loud_and_clear');
      assert.ok(verifier, 'Verifier for loud_and_clear must be registered');

      const player: any = {
        id: 'player-1',
        isValid: true,
        getDynamicProperty: (key: string) => key === 'vcmc:account_linked' ? true : undefined,
      };
      const payload = {
        version: 1,
        player: 'player-1',
        status: 'verified',
      };

      assert.strictEqual(verifier(player, payload), true);
    });

    it('accepts verified identity independently of VCMC-private storage', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('loud_and_clear')!;

      const playerUnlinked: any = {
        id: 'player-1',
        isValid: true,
        getDynamicProperty: () => false,
      };
      const payload = { version: 1, player: 'player-1', status: 'verified' };
      assert.strictEqual(verifier(playerUnlinked, payload), true);

      const playerMissing: any = {
        id: 'player-1',
        isValid: true,
        getDynamicProperty: () => undefined,
      };
      assert.strictEqual(verifier(playerMissing, payload), true);
    });

    it('rejects invalid payload, status, forged player ID, or invalid player', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('loud_and_clear')!;

      const player: any = {
        id: 'player-1',
        isValid: true,
        getDynamicProperty: () => true,
      };

      assert.strictEqual(verifier(player, { version: 1, player: 'forged-id', status: 'verified' }), false);
      assert.strictEqual(verifier(player, { version: 1, player: 'player-1', status: 'unverified' }), false);
      assert.strictEqual(verifier(player, { version: 2, player: 'player-1', status: 'verified' }), false);
      assert.strictEqual(verifier(player, null), false);
      assert.strictEqual(verifier({ ...player, isValid: false }, { version: 1, player: 'player-1', status: 'verified' }), false);
    });
  });

  describe('Milestone #4: Homestead (staking_your_claim)', () => {
    it('verifies owner sleeping in bed > 200m from bank centroid inside OW border', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('staking_your_claim');
      assert.ok(verifier, 'Verifier for staking_your_claim must be registered');

      const bedLocation = { x: 350, y: 64, z: -200 };
      const playerLocation = { x: 351, y: 64, z: -200 };

      const player: any = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        isSleeping: true,
        dimension: { id: 'minecraft:overworld' },
        location: playerLocation,
      };

      const payload = {
        version: 1,
        player: 'player-1',
        ownerName: 'Steve',
        bedLocation,
        dimension: 'minecraft:overworld',
        timestamp: Date.now() - 50,
      };

      assert.strictEqual(verifier(player, payload), true);

      const payloadFallback = { ...payload, ownerName: undefined, owner: 'Steve' };
      assert.strictEqual(verifier(player, payloadFallback), true);
    });

    it('rejects expired or future timestamp', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('staking_your_claim')!;

      const player: any = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        isSleeping: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 350, y: 64, z: -200 },
      };

      const basePayload = {
        version: 1,
        player: 'player-1',
        ownerName: 'Steve',
        bedLocation: { x: 350, y: 64, z: -200 },
        dimension: 'minecraft:overworld',
      };

      assert.strictEqual(verifier(player, { ...basePayload, timestamp: Date.now() - 10005 }), false);
      assert.strictEqual(verifier(player, { ...basePayload, timestamp: Date.now() + 5000 }), false);
      assert.strictEqual(verifier(player, { ...basePayload, timestamp: NaN }), false);
    });

    it('rejects forged player ID, forged owner name, or not sleeping', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('staking_your_claim')!;

      const player: any = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        isSleeping: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 350, y: 64, z: -200 },
      };

      const validPayload = {
        version: 1,
        player: 'player-1',
        ownerName: 'Steve',
        bedLocation: { x: 350, y: 64, z: -200 },
        dimension: 'minecraft:overworld',
        timestamp: Date.now() - 50,
      };

      assert.strictEqual(verifier(player, { ...validPayload, player: 'forged-player' }), false);
      assert.strictEqual(verifier(player, { ...validPayload, ownerName: 'Alex' }), false);
      assert.strictEqual(verifier({ ...player, isSleeping: false }, validPayload), false);
      assert.strictEqual(verifier({ ...player, isValid: false }, validPayload), false);
    });

    it('rejects distance <= 200m from bank centroid, player > 3m from bed, or outside OW border', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('staking_your_claim')!;

      const player: any = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        isSleeping: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 350, y: 64, z: -200 },
      };

      assert.strictEqual(verifier(
        { ...player, location: { x: 150, y: 64, z: -200 } },
        {
          version: 1,
          player: 'player-1',
          ownerName: 'Steve',
          bedLocation: { x: 150, y: 64, z: -200 },
          dimension: 'minecraft:overworld',
          timestamp: Date.now() - 50,
        }
      ), false);

      assert.strictEqual(verifier(
        { ...player, location: { x: 355, y: 64, z: -200 } },
        {
          version: 1,
          player: 'player-1',
          ownerName: 'Steve',
          bedLocation: { x: 350, y: 64, z: -200 },
          dimension: 'minecraft:overworld',
          timestamp: Date.now() - 50,
        }
      ), false);

      assert.strictEqual(verifier(
        { ...player, location: { x: 1124, y: 64, z: -200 } },
        {
          version: 1,
          player: 'player-1',
          ownerName: 'Steve',
          bedLocation: { x: 1124, y: 64, z: -200 },
          dimension: 'minecraft:overworld',
          timestamp: Date.now() - 50,
        }
      ), false);
    });
  });

  describe('Milestone #6: Bounced Back (bounced_back)', () => {
    it('verifies safe Overworld border repulsion from 1024.1 outside to inside', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('bounced_back');
      assert.ok(verifier, 'Verifier for bounced_back must be registered');

      const from = { x: 100 + 1024.1, y: 64, z: -200 };
      const to = { x: 100 + 1020, y: 64, z: -200 };
      const loc = { x: 100 + 1020, y: 64, z: -200 };

      const player: any = {
        id: 'player-1',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: loc,
      };

      const payload = {
        version: 1,
        player: 'player-1',
        dimension: 'minecraft:overworld',
        center: { x: 100, z: -200 },
        halfSize: 1024,
        from,
        to,
        success: true,
        timestamp: Date.now() - 50,
      };

      assert.strictEqual(verifier(player, payload), true);
    });

    it('verifies safe Nether border repulsion with negative center floor(cx/8)', () => {
      const { getVerifier, setBankState } = setupTest();
      setBankState({ cx: -75, cz: 105 });

      const verifier = getVerifier('bounced_back')!;
      const expectedCenterX = Math.floor(-75 / 8);
      const expectedCenterZ = Math.floor(105 / 8);
      const expectedHalf = 512;

      const from = { x: expectedCenterX + 513, y: 64, z: expectedCenterZ };
      const to = { x: expectedCenterX + 500, y: 64, z: expectedCenterZ };
      const loc = { x: expectedCenterX + 500, y: 64, z: expectedCenterZ };

      const player: any = {
        id: 'player-1',
        isValid: true,
        dimension: { id: 'minecraft:nether' },
        location: loc,
      };

      const payload = {
        version: 1,
        player: 'player-1',
        dimension: 'minecraft:nether',
        center: { x: expectedCenterX, z: expectedCenterZ },
        halfSize: expectedHalf,
        from,
        to,
        success: true,
        timestamp: Date.now() - 50,
      };

      assert.strictEqual(verifier(player, payload), true);
      assert.strictEqual(verifier(player, { ...payload, center: { x: -9, z: expectedCenterZ } }), false);
    });

    it('rejects center mismatch, halfSize mismatch, non-finite coords, or wrong dimension', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('bounced_back')!;

      const from = { x: 100 + 1024.1, y: 64, z: -200 };
      const to = { x: 100 + 1020, y: 64, z: -200 };
      const player: any = {
        id: 'player-1',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 100 + 1020, y: 64, z: -200 },
      };

      const validPayload = {
        version: 1,
        player: 'player-1',
        dimension: 'minecraft:overworld',
        center: { x: 100, z: -200 },
        halfSize: 1024,
        from,
        to,
        success: true,
        timestamp: Date.now() - 50,
      };

      assert.strictEqual(verifier(player, { ...validPayload, center: { x: 101, z: -200 } }), false);
      assert.strictEqual(verifier(player, { ...validPayload, halfSize: 512 }), false);
      assert.strictEqual(verifier(player, { ...validPayload, from: { x: NaN, y: 64, z: -200 } }), false);
      assert.strictEqual(verifier(player, { ...validPayload, to: { x: 100, y: Infinity, z: -200 } }), false);
      assert.strictEqual(verifier(
        { ...player, dimension: { id: 'minecraft:the_end' } },
        { ...validPayload, dimension: 'minecraft:the_end' }
      ), false);
      assert.strictEqual(verifier(player, { ...validPayload, dimension: 'minecraft:nether' }), false);
      assert.strictEqual(verifier(player, { ...validPayload, timestamp: Date.now() - 10005 }), false);
    });

    it('rejects if from was not outside, to was not inside, or current loc not inside', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('bounced_back')!;

      const player: any = {
        id: 'player-1',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 100 + 1020, y: 64, z: -200 },
      };

      const basePayload = {
        version: 1,
        player: 'player-1',
        dimension: 'minecraft:overworld',
        center: { x: 100, z: -200 },
        halfSize: 1024,
        success: true,
        timestamp: Date.now() - 50,
      };

      assert.strictEqual(verifier(player, {
        ...basePayload,
        from: { x: 100 + 1000, y: 64, z: -200 },
        to: { x: 100 + 1020, y: 64, z: -200 },
      }), false);

      assert.strictEqual(verifier(player, {
        ...basePayload,
        from: { x: 100 + 1025, y: 64, z: -200 },
        to: { x: 100 + 1025, y: 64, z: -200 },
      }), false);

      assert.strictEqual(verifier(
        { ...player, location: { x: 100 + 1025, y: 64, z: -200 } },
        {
          ...basePayload,
          from: { x: 100 + 1025, y: 64, z: -200 },
          to: { x: 100 + 1020, y: 64, z: -200 },
        }
      ), false);

      assert.strictEqual(verifier(player, {
        ...basePayload,
        from: { x: 100 + 1025, y: 64, z: -200 },
        to: { x: 100 + 1020, y: 64, z: -200 },
        success: false,
      }), false);
    });
  });

  describe('Milestone #11: Don\'t Blink (dont_blink)', () => {
    function createStalkerFixture() {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('dont_blink')!;
      assert.ok(verifier, 'Verifier for dont_blink must be registered');

      const properties = new Map<string, unknown>();
      const player: any = {
        id: 'player-1',
        name: 'Alex',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        getDynamicProperty: (k: string) => properties.get(k),
        setDynamicProperty: (k: string, v: unknown) => properties.set(k, v),
      };

      const validPayload = {
        version: 1,
        eventId: 'economy:stalker_eye_contact_retreat',
        player: 'Alex',
        playerId: 'player-1',
        entityType: 'pntmc:cave_stalker',
        entityId: 'ent-cave-101',
        dimension: 'minecraft:overworld',
        durationTicks: 35,
        encounterId: 'pntmc:cave_stalker:ent-cave-101:5000',
        reason: 'eye_contact_retreat',
        timestamp: Date.now() - 86400000, // 1 day old offline proof
      };

      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(validPayload));

      return { verifier, player, validPayload, properties };
    }

    it('verifies genuine Overworld cave stalker retreat (>=30 ticks) matching pending DP', () => {
      const { verifier, player, validPayload } = createStalkerFixture();
      assert.strictEqual(verifier(player, validPayload), true);
    });

    it('verifies tree peek stalker retreat (>=40 ticks) matching pending DP', () => {
      const { verifier, player, properties } = createStalkerFixture();
      const treePayload = {
        version: 1,
        eventId: 'economy:stalker_eye_contact_retreat',
        player: 'Alex',
        playerId: 'player-1',
        entityType: 'pntmc:tree_peek',
        entityId: 'ent-tree-202',
        dimension: 'minecraft:overworld',
        durationTicks: 45,
        encounterId: 'pntmc:tree_peek:ent-tree-202:6000',
        reason: 'eye_contact_retreat',
        timestamp: Date.now(),
      };
      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(treePayload));
      assert.strictEqual(verifier(player, treePayload), true);
    });

    it('rejects insufficient duration (<30 for cave, <40 for tree peek)', () => {
      const { verifier, player, validPayload, properties } = createStalkerFixture();
      const shortCave = { ...validPayload, durationTicks: 29 };
      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(shortCave));
      assert.strictEqual(verifier(player, shortCave), false);

      const shortTree = {
        ...validPayload,
        entityType: 'pntmc:tree_peek',
        durationTicks: 39,
      };
      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(shortTree));
      assert.strictEqual(verifier(player, shortTree), false);
    });

    it('rejects invalid retreat reasons (timeout, proximity, stalkRepel, teleport, debug)', () => {
      const { verifier, player, validPayload, properties } = createStalkerFixture();
      const badReasons = [
        'timeout',
        'proximity_escape',
        'stalk_repel',
        'stalker_repels_player',
        'teleport_despawn',
        'debug_forced',
        'despawn_timeout',
      ];
      for (const reason of badReasons) {
        const payload = { ...validPayload, reason };
        properties.set('economy:stalker_eye_contact_pending', JSON.stringify(payload));
        assert.strictEqual(verifier(player, payload), false, `Should reject reason: ${reason}`);
      }
    });

    it('rejects non-Overworld origin dimension', () => {
      const { verifier, player, validPayload, properties } = createStalkerFixture();
      const netherPayload = { ...validPayload, dimension: 'minecraft:nether' };
      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(netherPayload));
      assert.strictEqual(verifier(player, netherPayload), false);
    });

    it('rejects ineligible entity types', () => {
      const { verifier, player, validPayload, properties } = createStalkerFixture();
      const badEntityPayload = { ...validPayload, entityType: 'minecraft:zombie' };
      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(badEntityPayload));
      assert.strictEqual(verifier(player, badEntityPayload), false);
    });

    it('rejects when pending DP is missing or encounterId does not match', () => {
      const { verifier, player, validPayload, properties } = createStalkerFixture();

      properties.delete('economy:stalker_eye_contact_pending');
      assert.strictEqual(verifier(player, validPayload), false, 'Missing pending DP must reject');

      properties.set('economy:stalker_eye_contact_pending', JSON.stringify({
        ...validPayload,
        encounterId: 'different_encounter_999',
      }));
      assert.strictEqual(verifier(player, validPayload), false, 'Mismatched encounterId must reject');
    });

    it('rejects forged player ID or mismatched player', () => {
      const { verifier, player, validPayload, properties } = createStalkerFixture();
      const forgedPayload = { ...validPayload, playerId: 'attacker-id' };
      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(forgedPayload));
      assert.strictEqual(verifier(player, forgedPayload), false);
      assert.strictEqual(verifier({ ...player, isValid: false }, validPayload), false);
    });

    it('does not reject days-old offline proof (no 10-second freshness expiry)', () => {
      const { verifier, player, validPayload, properties } = createStalkerFixture();
      const oldPayload = { ...validPayload, timestamp: Date.now() - 7 * 86400000 };
      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(oldPayload));
      assert.strictEqual(verifier(player, oldPayload), true, '7 days old genuine offline proof must be valid');
    });

    it('rejects oversized pending DP (> 1024 UTF-8 bytes)', () => {
      const { verifier, player, validPayload, properties } = createStalkerFixture();
      const oversizedPayload = { ...validPayload, reason: 'r'.repeat(1100) };
      properties.set('economy:stalker_eye_contact_pending', JSON.stringify(oversizedPayload));
      assert.strictEqual(verifier(player, oversizedPayload), false);
    });
  });

  describe('Milestone #16: Back from the Dead (back_from_the_dead)', () => {
    function createGraveFixture() {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('back_from_the_dead')!;
      assert.ok(verifier, 'Verifier for back_from_the_dead must be registered');

      const properties = new Map<string, unknown>();
      const player: any = {
        id: 'player-1',
        name: 'Alex',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        getDynamicProperty: (k: string) => properties.get(k),
        setDynamicProperty: (k: string, v: unknown) => properties.set(k, v),
      };

      const validPayload = {
        version: 1,
        encounterId: 'player-1:grave-99:1700000000',
        graveId: 'grave-99',
        graveIds: ['grave-99'],
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:overworld',
        quantity: 12,
        itemCount: 3,
        time: Date.now() - 3600000,
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };

      properties.set('economy:grave_key_release_pending', JSON.stringify(validPayload));

      return { verifier, player, validPayload, properties };
    }

    it('verifies keyed release of own nonempty grave matching pending DP', () => {
      const { verifier, player, validPayload } = createGraveFixture();
      assert.strictEqual(verifier(player, validPayload), true);
    });

    it('accepts verified direct inventory recovery but never a discard receipt', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      for (const phase of ['inventory_transfer_verified', 'items_discarded']) {
        const payload = { ...validPayload, releasePhase: phase, provenReleasePhase: phase };
        properties.set('economy:grave_key_release_pending', JSON.stringify(payload));
        assert.strictEqual(verifier(player, payload), phase === 'inventory_transfer_verified');
      }
    });

    it('verifies release across eligible vendor dimensions (Overworld, Nether, The End)', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      for (const dim of ['minecraft:overworld', 'minecraft:nether', 'minecraft:the_end']) {
        const payload = { ...validPayload, dimension: dim };
        properties.set('economy:grave_key_release_pending', JSON.stringify(payload));
        assert.strictEqual(verifier(player, payload), true, `Should accept dimension: ${dim}`);
      }
    });

    it('accepts pending proof even if player reconnected in different dimension', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      const netherPayload = { ...validPayload, dimension: 'minecraft:nether' };
      properties.set('economy:grave_key_release_pending', JSON.stringify(netherPayload));
      // Player is in Overworld now, but event occurred in Nether:
      player.dimension = { id: 'minecraft:overworld' };
      assert.strictEqual(verifier(player, netherPayload), true);
    });

    it('rejects quantity <= 0 (barehand/empty grave/no items)', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      for (const quantity of [0, -1, NaN, 1.5]) {
        const payload = { ...validPayload, quantity };
        properties.set('economy:grave_key_release_pending', JSON.stringify(payload));
        assert.strictEqual(verifier(player, payload), false, `Should reject quantity: ${quantity}`);
      }
    });

    it('rejects unproven releasePhase (must be spawn_item_triggered)', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      const badPhasePayload = {
        ...validPayload,
        releasePhase: 'destroyed_without_spawn',
        provenReleasePhase: 'destroyed_without_spawn',
      };
      properties.set('economy:grave_key_release_pending', JSON.stringify(badPhasePayload));
      assert.strictEqual(verifier(player, badPhasePayload), false);
    });

    it('rejects mismatched encounterId or missing pending DP', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      properties.delete('economy:grave_key_release_pending');
      assert.strictEqual(verifier(player, validPayload), false);

      properties.set('economy:grave_key_release_pending', JSON.stringify({
        ...validPayload,
        encounterId: 'other_encounter',
      }));
      assert.strictEqual(verifier(player, validPayload), false);
    });

    it('rejects forged playerId (player A cannot claim player B grave event)', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      const forged = { ...validPayload, playerId: 'player-2', player: 'player-2' };
      properties.set('economy:grave_key_release_pending', JSON.stringify(forged));
      assert.strictEqual(verifier(player, forged), false);
    });

    it('does not reject days-old offline proof (no 10-second freshness expiry)', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      const oldPayload = { ...validPayload, time: Date.now() - 5 * 86400000 };
      properties.set('economy:grave_key_release_pending', JSON.stringify(oldPayload));
      assert.strictEqual(verifier(player, oldPayload), true);
    });

    it('rejects oversized pending DP (> 1024 UTF-8 bytes)', () => {
      const { verifier, player, validPayload, properties } = createGraveFixture();
      const oversizedPayload = { ...validPayload, encounterId: 'e'.repeat(1100) };
      properties.set('economy:grave_key_release_pending', JSON.stringify(oversizedPayload));
      assert.strictEqual(verifier(player, oversizedPayload), false);
    });
  });
});
