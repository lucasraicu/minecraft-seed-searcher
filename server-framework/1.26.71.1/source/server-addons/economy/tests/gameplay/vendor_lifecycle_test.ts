import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  system,
  world,
  PlayerPermissionLevel,
  ScriptEventSource,
  type Player,
} from '@minecraft/server';
import {
  ServerMilestonesCompanion,
  BAClient,
  CONFIRMED_MILESTONES_PROPERTY,
} from '../../src/gameplay/advancements.js';
import {
  installVendorMilestoneBridges,
  STALKER_EYE_CONTACT_EVENT_ID,
  STALKER_EYE_CONTACT_PENDING_PROP,
  GRAVE_KEY_RELEASED_EVENT_ID,
  GRAVE_KEY_RELEASE_PENDING_PROP,
  GRAVE_KEY_RELEASE_ACK_EVENT_ID,
  GRAVE_ORPHAN_PREFIX,
} from '../../src/gameplay/vendor_milestone_bridges.js';

interface SentEvent {
  id: string;
  message: string;
}

describe('Vendor Milestones 11 & 16 Full Lifecycle & Retry Tests', () => {
  let sentEvents: SentEvent[] = [];
  let scriptEventSubscribers: ((e: any) => void)[] = [];
  let spawnSubscribers: ((e: any) => void)[] = [];
  let timeoutQueue: { callback: () => void; delay: number }[] = [];
  let intervalQueue: { callback: () => void; interval: number }[] = [];
  let activePlayers: Player[] = [];
  let worldDynamicProperties = new Map<string, unknown>();

  function resetHarness() {
    sentEvents = [];
    scriptEventSubscribers = [];
    spawnSubscribers = [];
    timeoutQueue = [];
    intervalQueue = [];
    activePlayers = [];
    worldDynamicProperties = new Map<string, unknown>();

    (system as any).currentTick = 1000;

    (system as any).sendScriptEvent = (id: string, message: string) => {
      sentEvents.push({ id, message });
      for (const cb of [...scriptEventSubscribers]) {
        try {
          cb({
            id,
            message,
            sourceType: ScriptEventSource.Server,
            sourceEntity: undefined,
            sourceBlock: undefined,
          });
        } catch {}
      }
    };

    (system as any).runTimeout = (cb: () => void, delay = 1) => {
      timeoutQueue.push({ callback: cb, delay });
      return timeoutQueue.length;
    };

    (system as any).runInterval = (cb: () => void, interval = 1) => {
      intervalQueue.push({ callback: cb, interval });
      return intervalQueue.length;
    };

    (system as any).afterEvents = {
      scriptEventReceive: {
        subscribe: (cb: (e: any) => void) => {
          scriptEventSubscribers.push(cb);
          return cb;
        },
      },
    };

    (world as any).getAllPlayers = () => activePlayers;
    (world as any).getDynamicProperty = (k: string) => worldDynamicProperties.get(k);
    (world as any).setDynamicProperty = (k: string, v: unknown) => {
      if (v === undefined) worldDynamicProperties.delete(k);
      else worldDynamicProperties.set(k, v);
    };

    (world as any).afterEvents = {
      playerSpawn: {
        subscribe: (cb: (e: any) => void) => {
          spawnSubscribers.push(cb);
          return cb;
        },
      },
      playerInteractWithBlock: { subscribe: () => {} },
    };
  }

  function flushTimeouts() {
    while (timeoutQueue.length > 0) {
      const item = timeoutQueue.shift();
      item?.callback();
    }
  }

  function stepInterval(targetInterval = 200) {
    for (const item of [...intervalQueue]) {
      if (item.interval === targetInterval) {
        item.callback();
      }
    }
  }

  function dispatchScriptEvent(
    id: string,
    message: string,
    sourceEntity?: unknown,
    sourceType: string = ScriptEventSource.Server,
    sourceBlock?: unknown
  ) {
    const event = { id, message, sourceEntity, sourceType, sourceBlock };
    for (const cb of [...scriptEventSubscribers]) {
      cb(event);
    }
  }

  function dispatchPlayerSpawn(player: Player, initialSpawn = true) {
    for (const cb of [...spawnSubscribers]) {
      cb({ player, initialSpawn });
    }
  }

  function createTestPlayer(id: string, name: string) {
    const properties = new Map<string, unknown>();
    const messages: string[] = [];
    const player: any = {
      id,
      name,
      isValid: true,
      playerPermissionLevel: PlayerPermissionLevel.Member,
      dimension: { id: 'minecraft:overworld' },
      location: { x: 0, y: 64, z: 0 },
      getDynamicProperty: (k: string) => properties.get(k),
      setDynamicProperty: (k: string, v: unknown) => {
        if (v === undefined) properties.delete(k);
        else properties.set(k, v);
      },
      sendMessage: (msg: string) => messages.push(msg),
      _properties: properties,
      _messages: messages,
    };
    activePlayers.push(player);
    return player;
  }

  function setupFullBridge(stalkerEncounters = true) {
    resetHarness();
    const bankState = { cx: 0, cz: 0 };
    const fakePlatform: any = {
      account: (p: Player) => p.id,
      engine: {
        getAccount: () => ({ hasListedBefore: false, firstListingMilestonePending: false }),
        clearMilestonePending: () => ({ ok: true }),
      },
      bank: { getState: () => bankState },
    };

    const companion = new ServerMilestonesCompanion(fakePlatform);
    installVendorMilestoneBridges(fakePlatform, companion, { stalkerEncounters });
    companion.initialize();

    return { companion, fakePlatform };
  }

  it('accepts the verified server VCMC message with isolated properties and rejects entity sends',()=>{
    const {companion}=setupFullBridge(),player=createTestPlayer('vc-1','Voice');
    const message=JSON.stringify({version:1,player:player.id,status:'verified'});
    dispatchScriptEvent('economy:voice_linked',message,player,'Entity');
    assert.equal(sentEvents.filter(e=>e.id==='ba:grant').length,0);
    dispatchScriptEvent('economy:voice_linked',message);
    assert.equal(sentEvents.filter(e=>e.id==='ba:grant').length,1);
    dispatchScriptEvent('ba:completed',JSON.stringify({id:'server_milestones:loud_and_clear',tab:'server_milestones',frame:'task',playerId:player.id,player:player.name}));
    assert.ok(companion.isMilestoneConfirmed(player,'server_milestones:loud_and_clear'));
  });

  describe('Milestone #11: Don\'t Blink (Stalker eye-contact retreat) Lifecycle', () => {
    it('ignores live encounters after retirement and honors previously stored proof', () => {
      const { companion } = setupFullBridge(false);
      const player = createTestPlayer('legacy-player', 'LegacyPlayer');
      const id = 'server_milestones:dont_blink';
      const proof = JSON.stringify({
        version: 1, eventId: STALKER_EYE_CONTACT_EVENT_ID,
        player: player.name, playerId: player.id, entityType: 'pntmc:cave_stalker', entityId: 'ent-1',
        dimension: 'minecraft:overworld', durationTicks: 32, encounterId: 'pntmc:cave_stalker:ent-1:1000',
        reason: 'eye_contact_retreat', timestamp: Date.now()
      });

      dispatchScriptEvent(STALKER_EYE_CONTACT_EVENT_ID, proof);
      companion.retryPendingMilestone(player);
      assert.equal(sentEvents.filter(event => event.id === 'ba:grant').length, 0);
      assert.equal(player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP), undefined);

      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, proof);
      companion.retryPendingMilestone(player);
      assert.equal(sentEvents.filter(event => event.id === 'ba:grant').length, 1);
      dispatchScriptEvent('ba:completed', JSON.stringify({id, tab:'server_milestones', frame:'challenge', playerId:player.id, player:player.name}));
      assert.equal(companion.loadPersistedMilestones(player).has(id), true);
      assert.equal(player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP), undefined);
    });

    it('executes full happy path: durable pending -> live event -> ba.grant -> ba:completed -> local persistence -> pending clear', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'StalkerTarget');

      const encounterId = 'pntmc:cave_stalker:ent-1:1000';
      const proofPayload = {
        version: 1,
        eventId: STALKER_EYE_CONTACT_EVENT_ID,
        player: 'StalkerTarget',
        playerId: 'player-1',
        entityType: 'pntmc:cave_stalker',
        entityId: 'ent-1',
        dimension: 'minecraft:overworld',
        durationTicks: 32,
        encounterId,
        reason: 'eye_contact_retreat',
        timestamp: Date.now(),
      };

      const outbox=new Map([[STALKER_EYE_CONTACT_PENDING_PROP,JSON.stringify(proofPayload)]]);
      const message=outbox.get(STALKER_EYE_CONTACT_PENDING_PROP)!;
      dispatchScriptEvent(STALKER_EYE_CONTACT_EVENT_ID,message,player,'Entity');
      assert.equal(player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),undefined);
      assert.equal(sentEvents.filter(e=>e.id==='ba:grant').length,0);
      sentEvents=[];
      dispatchScriptEvent(STALKER_EYE_CONTACT_EVENT_ID,message);

      // 3. Companion verifier verifies against pending proof -> sends ba:grant
      const grants = sentEvents.filter((e) => e.id === 'ba:grant');
      assert.strictEqual(grants.length, 1, 'Must send ba:grant for dont_blink');
      assert.deepStrictEqual(JSON.parse(grants[0].message), {
        player: 'StalkerTarget',
        id: 'server_milestones:dont_blink',
      });

      // 4. Pending proof is NOT cleared merely because ba.grant was sent
      assert.ok(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        'Pending proof must be retained until ba:completed arrives'
      );

      // 5. BA completed event arrives
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:dont_blink',
          tab: 'server_milestones',
          frame: 'challenge',
          playerId: 'player-1',
          player: 'StalkerTarget',
        })
      );

      // 6. Confirmed milestone is durably persisted on player
      assert.strictEqual(companion.isMilestoneConfirmed(player, 'server_milestones:dont_blink'), true);
      const confirmedJson = player.getDynamicProperty(CONFIRMED_MILESTONES_PROPERTY);
      assert.ok(typeof confirmedJson === 'string' && confirmedJson.includes('dont_blink'));

      const ack=sentEvents.filter(e=>e.id==='economy:stalker_eye_contact_ack');
      assert.equal(ack.length,1);
      assert.deepEqual(JSON.parse(ack[0].message),{playerId:player.id,encounterId});
      // 7. Stalker pending DP is CLEARED after durable confirmation
      assert.strictEqual(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        undefined,
        'Pending proof must be cleared upon durable confirmation'
      );
    });

    it('fault leaves retry: dropped confirmed write retains pending proof and allows interval retry', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'WriteFaultPlayer');

      const encounterId = 'pntmc:cave_stalker:fault-1:2000';
      const proofPayload = {
        version: 1,
        eventId: STALKER_EYE_CONTACT_EVENT_ID,
        player: 'WriteFaultPlayer',
        playerId: 'player-1',
        entityType: 'pntmc:cave_stalker',
        entityId: 'ent-fault-1',
        dimension: 'minecraft:overworld',
        durationTicks: 35,
        encounterId,
        reason: 'eye_contact_retreat',
        timestamp: Date.now(),
      };

      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(proofPayload));
      dispatchScriptEvent(STALKER_EYE_CONTACT_EVENT_ID, JSON.stringify(proofPayload));

      // Simulate dropped confirmed write: setDynamicProperty fails during ba:completed
      const originalSet = player.setDynamicProperty.bind(player);
      player.setDynamicProperty = (k: string, v: unknown) => {
        if (k === CONFIRMED_MILESTONES_PROPERTY) {
          // Drop write: do nothing, simulating storage write failure
          return;
        }
        originalSet(k, v);
      };

      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:dont_blink',
          tab: 'server_milestones',
          frame: 'challenge',
          playerId: 'player-1',
          player: 'WriteFaultPlayer',
        })
      );

      // Readback failed, so milestone was NOT durably persisted
      assert.strictEqual(
        companion.loadPersistedMilestones(player).has('server_milestones:dont_blink'),
        false,
        'Milestone must not be durably confirmed when write was dropped'
      );

      // Pending proof MUST be retained (fault leaves retry)
      assert.ok(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        'Pending proof must be retained when confirmed write was dropped'
      );

      // Restore working storage
      player.setDynamicProperty = originalSet;

      // When the 200-tick interval runs, it retries granting the milestone
      sentEvents = [];
      stepInterval(200);

      const retriedGrants = sentEvents.filter((e) => e.id === 'ba:grant');
      assert.strictEqual(retriedGrants.length, 1, 'Interval pump must retry unconfirmed pending milestone');
    });

    it('new proof replacement: does not clear newer encounter when older encounter completes', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'NewerProofPlayer');

      // First encounter A
      const encounterA = 'pntmc:cave_stalker:first-encounter:1000';
      const proofA = {
        version: 1,
        eventId: STALKER_EYE_CONTACT_EVENT_ID,
        player: 'NewerProofPlayer',
        playerId: 'player-1',
        entityType: 'pntmc:cave_stalker',
        entityId: 'ent-1',
        dimension: 'minecraft:overworld',
        durationTicks: 30,
        encounterId: encounterA,
        reason: 'eye_contact_retreat',
        timestamp: Date.now() - 1000,
      };

      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(proofA));
      dispatchScriptEvent(STALKER_EYE_CONTACT_EVENT_ID, JSON.stringify(proofA));

      // In the meantime, newer encounter B replaces encounter A in pending property
      const encounterB = 'pntmc:cave_stalker:newer-encounter:2000';
      const proofB = {
        ...proofA,
        encounterId: encounterB,
        timestamp: Date.now(),
      };
      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(proofB));

      // Now ba:completed arrives for player (responding to encounter A's grant)
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:dont_blink',
          tab: 'server_milestones',
          frame: 'challenge',
          playerId: 'player-1',
          player: 'NewerProofPlayer',
        })
      );

      // Milestone is confirmed durably
      assert.strictEqual(companion.isMilestoneConfirmed(player, 'server_milestones:dont_blink'), true);

      // Stored pending B EXACTLY remains after encounter A completed
      assert.strictEqual(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        JSON.stringify(proofB),
        'Pending proof B must EXACTLY remain after encounter A completed'
      );

      // Then valid already confirmed reload cleanup: cleans up leftover pending DP without duplicate grant
      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();

      assert.strictEqual(
        sentEvents.filter((e) => e.id === 'ba:grant').length,
        0,
        'Must NOT grant again for already-confirmed milestone on reload cleanup'
      );
      assert.strictEqual(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        undefined,
        'Pending proof B must be cleaned up on reload after milestone is already confirmed'
      );
    });

    it('repeat old A ACK preserves newer encounter B across first and duplicate ACK, missing/pruned awaiter negative does not clear B, and 200-tick retry cleans valid B without duplicate grant', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'StalkerRepeatPlayer');

      const encounterA = 'pntmc:cave_stalker:repeat-A:1000';
      const proofA = {
        version: 1,
        eventId: STALKER_EYE_CONTACT_EVENT_ID,
        player: 'StalkerRepeatPlayer',
        playerId: 'player-1',
        entityType: 'pntmc:cave_stalker',
        entityId: 'ent-1',
        dimension: 'minecraft:overworld',
        durationTicks: 30,
        encounterId: encounterA,
        reason: 'eye_contact_retreat',
        timestamp: Date.now() - 1000,
      };

      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(proofA));
      dispatchScriptEvent(STALKER_EYE_CONTACT_EVENT_ID, JSON.stringify(proofA));

      // Newer encounter B arrives before confirmation
      const encounterB = 'pntmc:cave_stalker:repeat-B:2000';
      const proofB = {
        ...proofA,
        encounterId: encounterB,
        timestamp: Date.now(),
      };
      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(proofB));

      // 1. First ba:completed arrives (first ACK for encounter A)
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:dont_blink',
          tab: 'server_milestones',
          frame: 'challenge',
          playerId: 'player-1',
          player: 'StalkerRepeatPlayer',
        })
      );
      assert.strictEqual(companion.isMilestoneConfirmed(player, 'server_milestones:dont_blink'), true);
      assert.strictEqual(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        JSON.stringify(proofB),
        'Pending proof B must survive first ACK for encounter A'
      );

      // 2. Duplicate ba:completed arrives (repeat old A ACK)
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:dont_blink',
          tab: 'server_milestones',
          frame: 'challenge',
          playerId: 'player-1',
          player: 'StalkerRepeatPlayer',
        })
      );
      assert.strictEqual(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        JSON.stringify(proofB),
        'Pending proof B must survive duplicate ACK when awaiting entry is already consumed'
      );

      // 3. Missing awaiter negative: player with confirmed milestone and pending DP but no awaiter bound
      const noAwaiterPlayer = createTestPlayer('player-no-await', 'NoAwaiterStalker');
      noAwaiterPlayer.setDynamicProperty(
        CONFIRMED_MILESTONES_PROPERTY,
        JSON.stringify(['server_milestones:dont_blink'])
      );
      const noAwaiterProof = {
        ...proofA,
        player: 'NoAwaiterStalker',
        playerId: 'player-no-await',
        encounterId: 'pntmc:cave_stalker:no-awaiter:3000',
      };
      noAwaiterPlayer.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(noAwaiterProof));

      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:dont_blink',
          tab: 'server_milestones',
          frame: 'challenge',
          playerId: 'player-no-await',
          player: 'NoAwaiterStalker',
        })
      );
      assert.strictEqual(
        noAwaiterPlayer.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        JSON.stringify(noAwaiterProof),
        'Current pending proof must NOT be cleared when no bound awaiting proof exists'
      );

      // 4. Pruned awaiter negative: player had awaiter bound, but it was pruned on disconnect
      const prunedPlayer = createTestPlayer('player-pruned', 'PrunedStalker');
      const prunedProofA = {
        ...proofA,
        player: 'PrunedStalker',
        playerId: 'player-pruned',
        encounterId: 'pntmc:cave_stalker:pruned-A:4000',
      };
      prunedPlayer.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(prunedProofA));
      dispatchScriptEvent(STALKER_EYE_CONTACT_EVENT_ID, JSON.stringify(prunedProofA));

      // Disconnect player so activeIds excludes them, then trigger cleanup via stepInterval(200)
      const prunedIndex = activePlayers.indexOf(prunedPlayer);
      if (prunedIndex >= 0) activePlayers.splice(prunedIndex, 1);
      stepInterval(200);

      // Reconnect with new proof B and durable confirmed milestone
      activePlayers.push(prunedPlayer);
      prunedPlayer.setDynamicProperty(
        CONFIRMED_MILESTONES_PROPERTY,
        JSON.stringify(['server_milestones:dont_blink'])
      );
      const prunedProofB = {
        ...prunedProofA,
        encounterId: 'pntmc:cave_stalker:pruned-B:5000',
      };
      prunedPlayer.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(prunedProofB));

      // ba:completed arrives after awaiter was pruned
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:dont_blink',
          tab: 'server_milestones',
          frame: 'challenge',
          playerId: 'player-pruned',
          player: 'PrunedStalker',
        })
      );
      assert.strictEqual(
        prunedPlayer.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        JSON.stringify(prunedProofB),
        'Pending proof B must NOT be cleared when awaiting proof was pruned'
      );

      // 5. Bounded 200-tick interval retry legitimately cleans valid B without duplicate BA grant
      sentEvents = [];
      stepInterval(200);

      const grants = sentEvents.filter((e) => e.id === 'ba:grant');
      assert.strictEqual(grants.length, 0, 'Must NOT send duplicate ba:grant on 200-tick interval retry');

      assert.strictEqual(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        undefined,
        'Pending proof B on player 1 must be cleaned up on 200-tick interval'
      );
      assert.strictEqual(
        noAwaiterPlayer.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        undefined,
        'Pending proof on noAwaiterPlayer must be cleaned up on 200-tick interval'
      );
      assert.strictEqual(
        prunedPlayer.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        undefined,
        'Pending proof on prunedPlayer must be cleaned up on 200-tick interval'
      );
    });

    it('malformed, oversized, or wrong-owner stored stalker proof is not cleared on reload when already confirmed', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'StalkerCorruptPlayer');

      player.setDynamicProperty(
        CONFIRMED_MILESTONES_PROPERTY,
        JSON.stringify(['server_milestones:dont_blink'])
      );

      const validProof = {
        version: 1,
        eventId: STALKER_EYE_CONTACT_EVENT_ID,
        player: 'StalkerCorruptPlayer',
        playerId: 'player-1',
        entityType: 'pntmc:cave_stalker',
        entityId: 'ent-1',
        dimension: 'minecraft:overworld',
        durationTicks: 35,
        encounterId: 'valid-encounter-1',
        reason: 'eye_contact_retreat',
        timestamp: Date.now(),
      };

      // 1. Malformed JSON
      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, '{ corrupt: json');
      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();
      assert.strictEqual(player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP), '{ corrupt: json');
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);

      // 2. Oversized (> 1024 bytes)
      const oversized = JSON.stringify({ ...validProof, reason: 'r'.repeat(1100) });
      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, oversized);
      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();
      assert.strictEqual(player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP), oversized);
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);

      // 3. Wrong owner (mismatched playerId)
      const wrongOwner = JSON.stringify({ ...validProof, playerId: 'other-player' });
      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, wrongOwner);
      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();
      assert.strictEqual(player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP), wrongOwner);
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);
    });

    it('already confirmed on join/reload: cleans up leftover pending DP without duplicate grant', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'ReloadedPlayer');

      // Player already has milestone 11 persisted from previous session
      player.setDynamicProperty(
        CONFIRMED_MILESTONES_PROPERTY,
        JSON.stringify(['server_milestones:dont_blink'])
      );

      // Player also has leftover un-cleared pending DP
      const leftoverProof = {
        version: 1,
        eventId: STALKER_EYE_CONTACT_EVENT_ID,
        player: 'ReloadedPlayer',
        playerId: 'player-1',
        entityType: 'pntmc:cave_stalker',
        entityId: 'ent-1',
        dimension: 'minecraft:overworld',
        durationTicks: 35,
        encounterId: 'leftover-encounter-123',
        reason: 'eye_contact_retreat',
        timestamp: Date.now() - 50000,
      };
      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(leftoverProof));

      sentEvents = [];
      // Player spawns (reconnect)
      dispatchPlayerSpawn(player, true);
      flushTimeouts();

      // Verified: no duplicate grant was sent!
      const grants = sentEvents.filter((e) => e.id === 'ba:grant');
      assert.strictEqual(grants.length, 0, 'Must NOT grant again for already-confirmed milestone');

      // Leftover pending proof was cleaned up
      assert.strictEqual(
        player.getDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP),
        undefined,
        'Leftover pending DP must be cleaned up on join'
      );
    });

    it('gap branch rejection: script events with sourceBlock or sourceEntity are rejected', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'SecurityTarget');

      const proofPayload = {
        version: 1,
        eventId: STALKER_EYE_CONTACT_EVENT_ID,
        player: 'SecurityTarget',
        playerId: 'player-1',
        entityType: 'pntmc:cave_stalker',
        entityId: 'ent-sec-1',
        dimension: 'minecraft:overworld',
        durationTicks: 35,
        encounterId: 'sec-encounter-1',
        reason: 'eye_contact_retreat',
        timestamp: Date.now(),
      };
      player.setDynamicProperty(STALKER_EYE_CONTACT_PENDING_PROP, JSON.stringify(proofPayload));

      // 1. Rejected if sourceBlock is set (command block injection gap branch)
      sentEvents = [];
      dispatchScriptEvent(
        STALKER_EYE_CONTACT_EVENT_ID,
        JSON.stringify(proofPayload),
        undefined,
        ScriptEventSource.Server,
        { typeId: 'minecraft:command_block' } // sourceBlock set!
      );
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);

      // 2. Rejected if sourceEntity is set
      sentEvents = [];
      dispatchScriptEvent(
        STALKER_EYE_CONTACT_EVENT_ID,
        JSON.stringify(proofPayload),
        player, // sourceEntity set!
        ScriptEventSource.Entity
      );
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);

      // 3. Rejected if sourceType is not Server
      sentEvents = [];
      dispatchScriptEvent(
        STALKER_EYE_CONTACT_EVENT_ID,
        JSON.stringify(proofPayload),
        undefined,
        ScriptEventSource.NPCDialogue
      );
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);
    });
  });

  describe('Milestone #16: Back from the Dead (Grave Key release) Lifecycle', () => {
    it('executes full happy path: durable pending -> live event -> ba.grant -> ba:completed -> local persistence -> ACK emitted -> producer clears matching DP', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'GraveRetriever');

      const encounterId = 'player-1:grave-ent-10:1700000000';
      const proofPayload = {
        version: 1,
        encounterId,
        graveId: 'grave-ent-10',
        graveIds: ['grave-ent-10'],
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:overworld',
        quantity: 24,
        itemCount: 4,
        time: Date.now(),
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };

      const producer=new Map([[GRAVE_KEY_RELEASE_PENDING_PROP,JSON.stringify(proofPayload)]]);
      dispatchScriptEvent(GRAVE_KEY_RELEASED_EVENT_ID,producer.get(GRAVE_KEY_RELEASE_PENDING_PROP)!,player,'Entity');
      assert.equal(player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),undefined);
      assert.equal(sentEvents.filter(e=>e.id==='ba:grant').length,0);

      // Simulate grave.js ACK listener behavior:
      (system as any).afterEvents.scriptEventReceive.subscribe((e: any) => {
        if (
          (e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID || e.id === 'economy:grave_key_released_ack') &&
          e.sourceType === 'Server' &&
          !e.sourceEntity &&
          !e.sourceBlock
        ) {
          try {
            const data = JSON.parse(e.message);
            const targetPlayerId = data?.playerId ?? data?.player;
            const ackEncounterId = data?.encounterId;
            if (targetPlayerId === player.id && ackEncounterId === encounterId) {
              // Producer clears matching pending DP
              producer.delete(GRAVE_KEY_RELEASE_PENDING_PROP);
            }
          } catch {}
        }
      });

      // 2. Producer emits economy:grave_key_released event
      sentEvents = [];
      dispatchScriptEvent(GRAVE_KEY_RELEASED_EVENT_ID, JSON.stringify(proofPayload));

      // 3. Consumer verifies matching proof -> sends ba:grant
      const grants = sentEvents.filter((e) => e.id === 'ba:grant');
      assert.strictEqual(grants.length, 1);
      assert.deepStrictEqual(JSON.parse(grants[0].message), {
        player: 'GraveRetriever',
        id: 'server_milestones:back_from_the_dead',
      });

      // 4. ACK is NOT sent yet (must wait for ba:completed)
      const acksBeforeCompleted = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.strictEqual(acksBeforeCompleted.length, 0, 'ACK must not be emitted before ba:completed');

      // 5. BA completed event arrives
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:back_from_the_dead',
          tab: 'server_milestones',
          frame: 'goal',
          playerId: 'player-1',
          player: 'GraveRetriever',
        })
      );

      // 6. Confirmed milestone is durably persisted
      assert.strictEqual(companion.isMilestoneConfirmed(player, 'server_milestones:back_from_the_dead'), true);
      const confirmedJson = player.getDynamicProperty(CONFIRMED_MILESTONES_PROPERTY);
      assert.ok(typeof confirmedJson === 'string' && confirmedJson.includes('back_from_the_dead'));

      // 7. ACK event was emitted with exact playerId and encounterId
      const acks = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.strictEqual(acks.length, 1, 'ACK event must be emitted after durable confirmation');
      assert.deepStrictEqual(JSON.parse(acks[0].message), {
        playerId: 'player-1',
        encounterId,
      });

      assert.equal(producer.size,0);
      // 8. Producer ACK subscriber processed the ACK and cleared the pending DP
      assert.strictEqual(
        player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        undefined,
        'Pending DP must be cleared by producer after ACK'
      );
    });

    it('dropped confirmed write: does not emit ACK and pending proof is retained for retry', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'GraveFaultPlayer');

      const encounterId = 'player-1:grave-fault-1:1700000000';
      const proofPayload = {
        version: 1,
        encounterId,
        graveId: 'grave-fault-1',
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:overworld',
        quantity: 8,
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };

      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(proofPayload));
      dispatchScriptEvent(GRAVE_KEY_RELEASED_EVENT_ID, JSON.stringify(proofPayload));

      // Simulate dropped confirmed write
      const originalSet = player.setDynamicProperty.bind(player);
      player.setDynamicProperty = (k: string, v: unknown) => {
        if (k === CONFIRMED_MILESTONES_PROPERTY) return;
        originalSet(k, v);
      };

      sentEvents = [];
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:back_from_the_dead',
          tab: 'server_milestones',
          frame: 'goal',
          playerId: 'player-1',
          player: 'GraveFaultPlayer',
        })
      );

      // ACK must NOT be emitted because confirmed write failed
      const acks = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.strictEqual(acks.length, 0, 'ACK must NOT be sent if confirmed write dropped');

      // Pending proof retained
      assert.ok(player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP));
    });

    it('already confirmed on join/ba:ready: emits ACK without duplicate ba:grant', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'GraveAlreadyConfirmedPlayer');

      // Milestone 16 already confirmed in storage
      player.setDynamicProperty(
        CONFIRMED_MILESTONES_PROPERTY,
        JSON.stringify(['server_milestones:back_from_the_dead'])
      );

      const encounterId = 'already-ack-encounter-99';
      const leftoverProof = {
        version: 1,
        encounterId,
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:the_end',
        quantity: 5,
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };
      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(leftoverProof));

      sentEvents = [];
      // ba:ready event arrives
      dispatchScriptEvent('ba:ready', '');
      flushTimeouts();

      // Zero duplicate grants sent!
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);

      // ACK was emitted to clean up the pending proof
      const acks = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.strictEqual(acks.length, 1);
      assert.strictEqual(JSON.parse(acks[0].message).encounterId, encounterId);
    });

    it('world orphan fallback: accepts valid world orphan DP when player DP is empty', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'OrphanPlayer');

      const encounterId = 'orphan-encounter-42';
      const proofPayload = {
        version: 1,
        encounterId,
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:nether',
        quantity: 10,
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };

      // Set on world orphan instead of player
      worldDynamicProperties.set(GRAVE_ORPHAN_PREFIX + 'player-1', JSON.stringify(proofPayload));

      sentEvents = [];
      dispatchScriptEvent(GRAVE_KEY_RELEASED_EVENT_ID, JSON.stringify(proofPayload));

      const grants = sentEvents.filter((e) => e.id === 'ba:grant');
      assert.strictEqual(grants.length, 1, 'Must accept valid world orphan DP');
      assert.strictEqual(JSON.parse(grants[0].message).id, 'server_milestones:back_from_the_dead');
    });

    it('offline proof retention: 7-day-old proof is retried on reconnect and granted without freshness expiration', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'OfflinePlayer');

      const oldProof = {
        version: 1,
        encounterId: 'old-encounter-7days',
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:the_end',
        quantity: 18,
        time: Date.now() - 7 * 86400000, // 7 days old
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };

      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(oldProof));

      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();

      const grants = sentEvents.filter((e) => e.id === 'ba:grant');
      assert.strictEqual(grants.length, 1, '7-day-old proof must be retried and granted');
      assert.strictEqual(JSON.parse(grants[0].message).id, 'server_milestones:back_from_the_dead');
    });

    it('new proof replacement: does not clear newer encounter when older encounter completes', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'GraveNewerProofPlayer');

      // Setup grave.js producer subscriber
      (system as any).afterEvents.scriptEventReceive.subscribe((e: any) => {
        if (
          (e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID || e.id === 'economy:grave_key_released_ack') &&
          e.sourceType === 'Server' &&
          !e.sourceEntity &&
          !e.sourceBlock
        ) {
          try {
            const data = JSON.parse(e.message);
            const targetPlayerId = data?.playerId ?? data?.player;
            const ackEncounterId = data?.encounterId;
            if (targetPlayerId === player.id) {
              const currentRaw = player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP);
              if (currentRaw) {
                const parsed = JSON.parse(String(currentRaw));
                if (parsed?.encounterId === ackEncounterId) {
                  player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, undefined);
                }
              }
            }
          } catch {}
        }
      });

      const encounterA = 'player-1:grave-encounter-A:1000';
      const proofA = {
        version: 1,
        encounterId: encounterA,
        graveId: 'grave-ent-A',
        graveIds: ['grave-ent-A'],
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:overworld',
        quantity: 15,
        itemCount: 3,
        time: Date.now() - 1000,
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };

      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(proofA));
      sentEvents = [];
      dispatchScriptEvent(GRAVE_KEY_RELEASED_EVENT_ID, JSON.stringify(proofA));

      // Consumer verified proof A and sent ba:grant
      const grants = sentEvents.filter((e) => e.id === 'ba:grant');
      assert.strictEqual(grants.length, 1);

      // In the meantime, newer encounter B replaces encounter A in pending property
      const encounterB = 'player-1:grave-encounter-B:2000';
      const proofB = {
        ...proofA,
        encounterId: encounterB,
        graveId: 'grave-ent-B',
        time: Date.now(),
      };
      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(proofB));

      // Now ba:completed arrives for player (responding to encounter A's grant)
      sentEvents = [];
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:back_from_the_dead',
          tab: 'server_milestones',
          frame: 'goal',
          playerId: 'player-1',
          player: 'GraveNewerProofPlayer',
        })
      );

      // Milestone is confirmed durably
      assert.strictEqual(companion.isMilestoneConfirmed(player, 'server_milestones:back_from_the_dead'), true);

      // Emitted ACK must match encounter A, NEVER encounter B!
      const acks = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.strictEqual(acks.length, 1, 'Must emit ACK for encounter A');
      assert.deepStrictEqual(JSON.parse(acks[0].message), {
        playerId: 'player-1',
        encounterId: encounterA,
      });

      // Stored pending B EXACTLY remains because grave.js refused to clear B when ACK was for A!
      assert.strictEqual(
        player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        JSON.stringify(proofB),
        'Pending proof B must EXACTLY remain after encounter A ACK'
      );

      // Then valid already confirmed reload cleanup: cleans up leftover pending B without duplicate grant
      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();

      assert.strictEqual(
        sentEvents.filter((e) => e.id === 'ba:grant').length,
        0,
        'Must NOT grant again for already-confirmed milestone on reload cleanup'
      );
      const reloadAcks = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.strictEqual(reloadAcks.length, 1, 'Must emit ACK for encounter B on reload cleanup');
      assert.strictEqual(JSON.parse(reloadAcks[0].message).encounterId, encounterB);

      // Producer processed ACK for B and cleared pending DP
      assert.strictEqual(
        player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        undefined,
        'Pending proof B must be cleared by producer after receiving ACK for encounter B'
      );
    });

    it('repeat old A ACK preserves newer encounter B across first and duplicate ACK, missing/pruned awaiter negative does not emit ACK or clear B, and 200-tick retry cleans valid B without duplicate grant', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'GraveRepeatPlayer');

      // Setup grave.js producer subscriber
      (system as any).afterEvents.scriptEventReceive.subscribe((e: any) => {
        if (
          (e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID || e.id === 'economy:grave_key_released_ack') &&
          e.sourceType === 'Server' &&
          !e.sourceEntity &&
          !e.sourceBlock
        ) {
          try {
            const data = JSON.parse(e.message);
            const targetPlayerId = data?.playerId ?? data?.player;
            const ackEncounterId = data?.encounterId;
            const targetPlayer = activePlayers.find((p) => p.id === targetPlayerId);
            if (targetPlayer) {
              const currentRaw = targetPlayer.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP);
              if (currentRaw) {
                const parsed = JSON.parse(String(currentRaw));
                if (parsed?.encounterId === ackEncounterId) {
                  targetPlayer.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, undefined);
                }
              }
            }
          } catch {}
        }
      });

      const encounterA = 'player-1:grave-repeat-A:1000';
      const proofA = {
        version: 1,
        encounterId: encounterA,
        graveId: 'grave-ent-A',
        graveIds: ['grave-ent-A'],
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:overworld',
        quantity: 12,
        itemCount: 2,
        time: Date.now() - 1000,
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };

      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(proofA));
      sentEvents = [];
      dispatchScriptEvent(GRAVE_KEY_RELEASED_EVENT_ID, JSON.stringify(proofA));

      // Consumer verified proof A and sent ba:grant
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 1);

      // In the meantime, newer encounter B replaces encounter A in pending property
      const encounterB = 'player-1:grave-repeat-B:2000';
      const proofB = {
        ...proofA,
        encounterId: encounterB,
        graveId: 'grave-ent-B',
        time: Date.now(),
      };
      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(proofB));

      // 1. First ba:completed arrives (first ACK for encounter A)
      sentEvents = [];
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:back_from_the_dead',
          tab: 'server_milestones',
          frame: 'goal',
          playerId: 'player-1',
          player: 'GraveRepeatPlayer',
        })
      );

      // Milestone confirmed durably
      assert.strictEqual(companion.isMilestoneConfirmed(player, 'server_milestones:back_from_the_dead'), true);

      // Emitted ACK matches encounter A, NOT B
      const firstAcks = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.strictEqual(firstAcks.length, 1, 'Must emit ACK for encounter A');
      assert.strictEqual(JSON.parse(firstAcks[0].message).encounterId, encounterA);

      // Proof B survives first ACK
      assert.strictEqual(
        player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        JSON.stringify(proofB),
        'Pending proof B must survive first ACK for encounter A'
      );

      // 2. Duplicate ba:completed arrives (repeat old A ACK)
      sentEvents = [];
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:back_from_the_dead',
          tab: 'server_milestones',
          frame: 'goal',
          playerId: 'player-1',
          player: 'GraveRepeatPlayer',
        })
      );

      // Must NOT emit duplicate or fallback ACK for B
      const duplicateAcks = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.strictEqual(duplicateAcks.length, 0, 'Must NOT emit duplicate ACK when awaiting entry is already consumed');

      // Proof B survives duplicate ACK
      assert.strictEqual(
        player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        JSON.stringify(proofB),
        'Pending proof B must survive duplicate ACK'
      );

      // 3. Missing awaiter negative: player with confirmed milestone and pending DP but no awaiter bound
      const noAwaiterPlayer = createTestPlayer('player-no-await', 'NoAwaiterGrave');
      noAwaiterPlayer.setDynamicProperty(
        CONFIRMED_MILESTONES_PROPERTY,
        JSON.stringify(['server_milestones:back_from_the_dead'])
      );
      const noAwaiterProof = {
        ...proofA,
        playerId: 'player-no-await',
        player: 'player-no-await',
        encounterId: 'player-no-await:grave-no-await:3000',
      };
      noAwaiterPlayer.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(noAwaiterProof));

      sentEvents = [];
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:back_from_the_dead',
          tab: 'server_milestones',
          frame: 'goal',
          playerId: 'player-no-await',
          player: 'NoAwaiterGrave',
        })
      );
      assert.strictEqual(
        sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID).length,
        0,
        'Must NOT emit ACK when no awaiter entry exists'
      );
      assert.strictEqual(
        noAwaiterPlayer.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        JSON.stringify(noAwaiterProof),
        'Pending proof must remain when no awaiter exists'
      );

      // 4. Pruned awaiter negative: player had awaiter bound, but it was pruned on disconnect
      const prunedPlayer = createTestPlayer('player-pruned', 'PrunedGrave');
      const prunedProofA = {
        ...proofA,
        playerId: 'player-pruned',
        player: 'player-pruned',
        encounterId: 'player-pruned:grave-pruned-A:4000',
      };
      prunedPlayer.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(prunedProofA));
      dispatchScriptEvent(GRAVE_KEY_RELEASED_EVENT_ID, JSON.stringify(prunedProofA));

      // Disconnect and prune via stepInterval(200)
      const prunedIdx = activePlayers.indexOf(prunedPlayer);
      if (prunedIdx >= 0) activePlayers.splice(prunedIdx, 1);
      stepInterval(200);

      // Reconnect with new proof B and durable confirmed milestone
      activePlayers.push(prunedPlayer);
      prunedPlayer.setDynamicProperty(
        CONFIRMED_MILESTONES_PROPERTY,
        JSON.stringify(['server_milestones:back_from_the_dead'])
      );
      const prunedProofB = {
        ...prunedProofA,
        encounterId: 'player-pruned:grave-pruned-B:5000',
      };
      prunedPlayer.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, JSON.stringify(prunedProofB));

      sentEvents = [];
      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:back_from_the_dead',
          tab: 'server_milestones',
          frame: 'goal',
          playerId: 'player-pruned',
          player: 'PrunedGrave',
        })
      );
      assert.strictEqual(
        sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID).length,
        0,
        'Must NOT emit ACK when awaiter was pruned'
      );
      assert.strictEqual(
        prunedPlayer.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        JSON.stringify(prunedProofB),
        'Pending proof B must remain when awaiter was pruned'
      );

      // 5. Bounded 200-tick interval retry legitimately cleans valid B without duplicate BA grant
      sentEvents = [];
      stepInterval(200);

      // Verified: no duplicate grant
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0, 'Must NOT send duplicate ba:grant on 200-tick interval retry');

      // Verified: ACKs were emitted on 200-tick interval for remaining valid proofs
      const intervalAcks = sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID);
      assert.ok(intervalAcks.length >= 1, 'Must emit ACK on 200-tick interval for valid proofs');

      // Producer subscriber processed the ACKs and cleared the pending DPs
      assert.strictEqual(
        player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        undefined,
        'Pending proof B on player 1 must be cleared by producer after receiving ACK on 200-tick interval'
      );
      assert.strictEqual(
        noAwaiterPlayer.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        undefined,
        'Pending proof on noAwaiterPlayer must be cleared by producer after receiving ACK on 200-tick interval'
      );
      assert.strictEqual(
        prunedPlayer.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP),
        undefined,
        'Pending proof on prunedPlayer must be cleared by producer after receiving ACK on 200-tick interval'
      );
    });

    it('malformed, oversized, or wrong-owner stored grave proof is not ACKed or cleared on reload when already confirmed', () => {
      const { companion } = setupFullBridge();
      const player = createTestPlayer('player-1', 'GraveCorruptPlayer');

      player.setDynamicProperty(
        CONFIRMED_MILESTONES_PROPERTY,
        JSON.stringify(['server_milestones:back_from_the_dead'])
      );

      const validProof = {
        version: 1,
        encounterId: 'valid-encounter-1',
        playerId: 'player-1',
        player: 'player-1',
        dimension: 'minecraft:overworld',
        quantity: 10,
        releasePhase: 'spawn_item_triggered',
        provenReleasePhase: 'spawn_item_triggered',
      };

      // 1. Malformed JSON
      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, '{ corrupt: json');
      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();
      assert.strictEqual(sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID).length, 0);
      assert.strictEqual(player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP), '{ corrupt: json');
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);

      // 2. Oversized (> 1024 bytes)
      const oversized = JSON.stringify({ ...validProof, encounterId: 'e'.repeat(1100) });
      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, oversized);
      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();
      assert.strictEqual(sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID).length, 0);
      assert.strictEqual(player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP), oversized);
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);

      // 3. Wrong owner (mismatched playerId)
      const wrongOwner = JSON.stringify({ ...validProof, playerId: 'other-player', player: 'other-player' });
      player.setDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP, wrongOwner);
      sentEvents = [];
      dispatchPlayerSpawn(player, true);
      flushTimeouts();
      assert.strictEqual(sentEvents.filter((e) => e.id === GRAVE_KEY_RELEASE_ACK_EVENT_ID).length, 0);
      assert.strictEqual(player.getDynamicProperty(GRAVE_KEY_RELEASE_PENDING_PROP), wrongOwner);
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 0);
    });
  });

  describe('Integration regressions and operator policies', () => {
    it('preserves existing Milestone 8 behavior: firstListingMilestonePending retried and cleared on ba:completed', () => {
      const { companion, fakePlatform } = setupFullBridge();
      const player = createTestPlayer('p8', 'ListingPlayer');

      let pending = true;
      fakePlatform.engine.getAccount = () => ({
        hasListedBefore: true,
        firstListingMilestonePending: pending,
      });
      fakePlatform.engine.clearMilestonePending = () => {
        pending = false;
        return { ok: true };
      };

      sentEvents = [];
      companion.retryPendingMilestone(player);

      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 1);
      assert.strictEqual(JSON.parse(sentEvents[0].message).id, 'server_milestones:open_for_business');
      assert.strictEqual(pending, true, 'Pending must be retained before ba:completed');

      dispatchScriptEvent(
        'ba:completed',
        JSON.stringify({
          id: 'server_milestones:open_for_business',
          tab: 'server_milestones',
          frame: 'goal',
          playerId: 'p8',
          player: 'ListingPlayer',
        })
      );

      assert.strictEqual(pending, false, 'Pending must clear on ba:completed');
      assert.ok(player._messages.some((m: string) => m.includes('Open for Business')));
    });

    it('preserves operator-only awardVerifiedMilestone policy', () => {
      const { companion } = setupFullBridge();
      const target = createTestPlayer('target-1', 'TargetUser');
      const member = createTestPlayer('member-1', 'MemberUser');
      member.playerPermissionLevel = PlayerPermissionLevel.Member;
      const op = createTestPlayer('op-1', 'AdminUser');
      op.playerPermissionLevel = PlayerPermissionLevel.Operator;

      // Member cannot award
      assert.strictEqual(
        companion.awardVerifiedMilestone(target, 'dont_blink', 'Audited', member),
        false
      );

      // Operator without proof cannot award
      assert.strictEqual(
        companion.awardVerifiedMilestone(target, 'dont_blink', '', op),
        false
      );

      // Operator with proof can award
      sentEvents = [];
      assert.strictEqual(
        companion.awardVerifiedMilestone(target, 'dont_blink', 'Verified manual audit', op),
        true
      );
      assert.strictEqual(sentEvents.filter((e) => e.id === 'ba:grant').length, 1);
    });
  });
});
