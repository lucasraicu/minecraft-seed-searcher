import test, { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const landclaimBridgePath = fileURLToPath(new URL('../vendor/landclaim/scripts/milestone-bridge.js', import.meta.url));
const worldborderBridgePath = fileURLToPath(new URL('../vendor/worldborder/scripts/milestone-bridge.js', import.meta.url));

function loadScriptInVm(filePath, customSandbox = {}) {
  const rawCode = fs.readFileSync(filePath, 'utf8');
  let transformed = rawCode.replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];?/g, '');
  transformed = transformed.replace(/export\s+function\s+([a-zA-Z0-9_$]+)/g, 'function $1');

  const sandbox = {
    Date,
    Math,
    JSON,
    Number,
    Boolean,
    String,
    Map,
    Set,
    Array,
    Object,
    RegExp,
    console,
    ...customSandbox,
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(transformed, context);
  return sandbox;
}

describe('ProducerJS Tests: milestone-bridge producers', () => {
  describe('LandClaim milestone-bridge producer (#4 Homestead)', () => {
    let sandbox;
    let interactListeners;
    let leaveListeners;
    let dimChangeListeners;
    let intervals;
    let scriptEvents;
    let claims;
    let storageReady;
    let nextIntervalId;

    beforeEach(() => {
      interactListeners = [];
      leaveListeners = [];
      dimChangeListeners = [];
      intervals = new Map();
      scriptEvents = [];
      claims = new Map();
      storageReady = true;
      nextIntervalId = 1;

      const mockWorld = {
        afterEvents: {
          playerInteractWithBlock: {
            subscribe: (fn) => interactListeners.push(fn),
          },
          playerLeave: {
            subscribe: (fn) => leaveListeners.push(fn),
          },
          playerDimensionChange: {
            subscribe: (fn) => dimChangeListeners.push(fn),
          },
        },
      };

      const mockSystem = {
        runInterval: (cb, interval) => {
          const id = nextIntervalId++;
          intervals.set(id, cb);
          return id;
        },
        clearRun: (id) => {
          intervals.delete(id);
        },
        sendScriptEvent: (id, payloadStr) => {
          scriptEvents.push({ id, payload: JSON.parse(payloadStr) });
        },
      };

      const mockGetClaimAt = (location, dimId) => {
        const key = `${location.x},${location.y},${location.z}:${dimId}`;
        return claims.get(key) || null;
      };

      sandbox = loadScriptInVm(landclaimBridgePath, {
        world: mockWorld,
        system: mockSystem,
        getClaimAt: mockGetClaimAt,
        ownsBase: (player, claim) => claim.owner === player.name,
        isStorageReady: () => storageReady,
        ALL_DATA: {},
      });

      sandbox.installMilestoneBridge();
    });

    it('verifies owner bed tap rejected and sleep observed emits once', () => {
      claims.set('10,64,20:minecraft:overworld', { owner: 'Steve' });

      let isSleeping = false;
      const player = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        get isSleeping() { return isSleeping; },
        location: { x: 10, y: 64, z: 20 },
        dimension: {
          id: 'minecraft:overworld',
          getBlock: (loc) => ({ typeId: 'minecraft:red_bed', location: loc }),
        },
      };

      const block = {
        typeId: 'minecraft:red_bed',
        location: { x: 10, y: 64, z: 20 },
      };

      interactListeners[0]({ player, block });
      assert.strictEqual(intervals.size, 1, 'Polling interval should start');

      const tickPolling = () => {
        for (const cb of Array.from(intervals.values())) {
          cb();
        }
      };

      tickPolling();
      assert.strictEqual(scriptEvents.length, 0, 'Must not emit on bed tap alone');
      assert.strictEqual(intervals.size, 1, 'Interval must keep polling');

      isSleeping = true;
      tickPolling();
      assert.strictEqual(scriptEvents.length, 1, 'Must emit after sleep is observed');
      assert.strictEqual(scriptEvents[0].id, 'economy:homestead_sleep');
      assert.strictEqual(scriptEvents[0].payload.version, 1);
      assert.strictEqual(scriptEvents[0].payload.player, 'player-1');
      assert.strictEqual(scriptEvents[0].payload.ownerName, 'Steve');
      assert.deepStrictEqual(scriptEvents[0].payload.bedLocation, { x: 10, y: 64, z: 20 });
      assert.strictEqual(scriptEvents[0].payload.dimension, 'minecraft:overworld');
      assert.strictEqual(typeof scriptEvents[0].payload.timestamp, 'number');

      tickPolling();
      assert.strictEqual(scriptEvents.length, 1, 'Must emit only once');
      assert.strictEqual(intervals.size, 0, 'Polling should stop when candidates empty');
    });

    it('rejects bedrock interaction as not a bed block', () => {
      claims.set('10,64,20:minecraft:overworld', { owner: 'Steve' });
      const player = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
      };
      const block = {
        typeId: 'minecraft:bedrock',
        location: { x: 10, y: 64, z: 20 },
      };

      interactListeners[0]({ player, block });
      assert.strictEqual(intervals.size, 0, 'Interacting with bedrock must not start candidate polling');
    });

    it('rejects claim member who is not owner', () => {
      claims.set('10,64,20:minecraft:overworld', { owner: 'Alex', members: ['Steve'] });
      const player = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
      };
      const block = {
        typeId: 'minecraft:white_bed',
        location: { x: 10, y: 64, z: 20 },
      };

      interactListeners[0]({ player, block });
      assert.strictEqual(intervals.size, 0, 'Claim members must not trigger homestead bridge');
    });

    it('clears active candidates and stops polling when isStorageReady becomes false', () => {
      claims.set('10,64,20:minecraft:overworld', { owner: 'Steve' });
      const player = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        isSleeping: false,
        location: { x: 10, y: 64, z: 20 },
        dimension: { id: 'minecraft:overworld' },
      };
      const block = {
        typeId: 'minecraft:red_bed',
        location: { x: 10, y: 64, z: 20 },
      };

      interactListeners[0]({ player, block });
      assert.strictEqual(intervals.size, 1);

      storageReady = false;
      for (const cb of Array.from(intervals.values())) {
        cb();
      }

      assert.strictEqual(intervals.size, 0, 'Polling interval must clear when storage unready');
      assert.strictEqual(scriptEvents.length, 0);
    });

    it('clears candidate when player moves away or disconnects', () => {
      claims.set('10,64,20:minecraft:overworld', { owner: 'Steve' });
      const playerLocation = { x: 10, y: 64, z: 20 };
      const player = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        isSleeping: false,
        location: playerLocation,
        dimension: { id: 'minecraft:overworld' },
      };
      const block = {
        typeId: 'minecraft:red_bed',
        location: { x: 10, y: 64, z: 20 },
      };

      interactListeners[0]({ player, block });
      assert.strictEqual(intervals.size, 1);
      playerLocation.x = 20;
      for (const cb of Array.from(intervals.values())) {
        cb();
      }
      assert.strictEqual(intervals.size, 0, 'Must clear candidate when player moves away');

      playerLocation.x = 10;
      interactListeners[0]({ player, block });
      assert.strictEqual(intervals.size, 1);
      for (const fn of leaveListeners) {
        fn({ playerId: 'player-1' });
      }
      assert.strictEqual(intervals.size, 0, 'Must clear candidate when player leaves');
    });
  });

  describe('WorldBorder milestone-bridge producer (#6 Bounced Back)', () => {
    let sandbox;
    let scriptEvents;

    beforeEach(() => {
      scriptEvents = [];
      const mockSystem = {
        sendScriptEvent: (id, payloadStr) => {
          scriptEvents.push({ id, payload: JSON.parse(payloadStr) });
        },
      };

      sandbox = loadScriptInVm(worldborderBridgePath, {
        system: mockSystem,
      });
    });

    it('emits event preserving unrounded from 1024.1 coordinate with safe geometry', () => {
      const geometry = {
        centerX: 0,
        centerZ: 0,
        size: 1024,
      };

      const from = { x: 1024.1, y: 64, z: 0 };
      const to = { x: 1020, y: 64, z: 0 };
      const player = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 1020.5, y: 64, z: 0 },
      };

      sandbox.emitBorderRepelled(player, from, to, geometry);

      assert.strictEqual(scriptEvents.length, 1);
      const ev = scriptEvents[0];
      assert.strictEqual(ev.id, 'economy:border_repulsed');
      assert.strictEqual(ev.payload.version, 1);
      assert.strictEqual(ev.payload.player, 'player-1');
      assert.strictEqual(ev.payload.playerName, 'Steve');
      assert.strictEqual(ev.payload.from.x, 1024.1, 'Unrounded 1024.1 from coordinate must be preserved');
      assert.strictEqual(ev.payload.to.x, 1020);
      assert.strictEqual(ev.payload.center.x, 0);
      assert.strictEqual(ev.payload.center.z, 0);
      assert.strictEqual(ev.payload.halfSize, 1024);
      assert.strictEqual(ev.payload.dimension, 'minecraft:overworld');
      assert.strictEqual(ev.payload.success, true);
    });

    it('handles Nether repulsion with canonical dimension name', () => {
      const geometry = {
        cx: 12,
        cz: -25,
        halfSize: 512,
      };

      const from = { x: 12 + 513, y: 64, z: -25 };
      const to = { x: 12 + 500, y: 64, z: -25 };
      const player = {
        id: 'player-1',
        name: 'Steve',
        isValid: true,
        dimension: { id: 'nether' },
        location: { x: 12 + 500, y: 64, z: -25 },
      };

      sandbox.emitBorderRepelled(player, from, to, geometry);

      assert.strictEqual(scriptEvents.length, 1);
      assert.strictEqual(scriptEvents[0].payload.dimension, 'minecraft:nether', 'Canonical dimension required');
      assert.strictEqual(scriptEvents[0].payload.halfSize, 512);
    });

    it('rejects teleport attempt if player is not at destination (validatedTP current ~ to)', () => {
      const geometry = { centerX: 0, centerZ: 0, size: 1024 };
      const from = { x: 1024.1, y: 64, z: 0 };
      const to = { x: 1020, y: 64, z: 0 };
      const player = {
        id: 'player-1',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 0, y: 64, z: 0 },
      };

      sandbox.emitBorderRepelled(player, from, to, geometry);
      assert.strictEqual(scriptEvents.length, 0, 'Must not emit if player location does not match to location');
    });

    it('rejects attempt if from was not outside, to was outside, or current loc is outside', () => {
      const geometry = { centerX: 0, centerZ: 0, size: 1024 };

      const player = { 
        id: 'player-1',
        isValid: true,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 1020, y: 64, z: 0 },
      };

      sandbox.emitBorderRepelled(player, { x: 1000, y: 64, z: 0 }, { x: 1020, y: 64, z: 0 }, geometry);
      assert.strictEqual(scriptEvents.length, 0);

      sandbox.emitBorderRepelled(
        { ...player, location: { x: 1025, y: 64, z: 0 } },
        { x: 1024.1, y: 64, z: 0 },
        { x: 1025, y: 64, z: 0 },
        geometry
      );
      assert.strictEqual(scriptEvents.length, 0);

      sandbox.emitBorderRepelled(
        { ...player, location: { x: 1025, y: 64, z: 0 } },
        { x: 1024.1, y: 64, z: 0 },
        { x: 1020, y: 64, z: 0 },
        geometry
      );
      assert.strictEqual(scriptEvents.length, 0);
    });

    it('rejects invalid player or non-finite coordinate values', () => {
      const geometry = { centerX: 0, centerZ: 0, size: 1024 };
      const from = { x: 1024.1, y: 64, z: 0 };
      const to = { x: 1020, y: 64, z: 0 };
      const player = {
        id: 'player-1',
        isValid: false,
        dimension: { id: 'minecraft:overworld' },
        location: { x: 1020, y: 64, z: 0 },
      };

      sandbox.emitBorderRepelled(player, from, to, geometry);
      assert.strictEqual(scriptEvents.length, 0);

      sandbox.emitBorderRepelled({ ...player, isValid: true }, { ...from, x: NaN }, to, geometry);
      assert.strictEqual(scriptEvents.length, 0);

      sandbox.emitBorderRepelled({ ...player, isValid: true }, from, { ...to, y: Infinity }, geometry);
      assert.strictEqual(scriptEvents.length, 0);

      sandbox.emitBorderRepelled({ ...player, isValid: true }, from, to, { ...geometry, size: NaN });
      assert.strictEqual(scriptEvents.length, 0);
    });
  });
});
