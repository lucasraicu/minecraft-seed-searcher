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

    installVendorMilestoneBridges(fakePlatform, fakeCompanion);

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

    it('rejects if dynamic property vcmc:account_linked is false or missing', () => {
      const { getVerifier } = setupTest();
      const verifier = getVerifier('loud_and_clear')!;

      const playerUnlinked: any = {
        id: 'player-1',
        isValid: true,
        getDynamicProperty: () => false,
      };
      const payload = { version: 1, player: 'player-1', status: 'verified' };
      assert.strictEqual(verifier(playerUnlinked, payload), false);

      const playerMissing: any = {
        id: 'player-1',
        isValid: true,
        getDynamicProperty: () => undefined,
      };
      assert.strictEqual(verifier(playerMissing, payload), false);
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
});
