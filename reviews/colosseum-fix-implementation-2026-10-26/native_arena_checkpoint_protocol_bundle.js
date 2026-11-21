// server-addons/economy/tools/bedrock/native_arena_checkpoint_probe.js
import { world, system, GameMode, ItemStack, EntityDamageCause } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";

// server-addons/economy/src/gameplay/arena_checkpoint.ts
var ArenaCheckpoint = class {
  constructor(ports, dimension, block, entrance, timeoutTicks = 3600) {
    this.ports = ports;
    this.dimension = dimension;
    this.block = block;
    this.entrance = entrance;
    this.timeoutTicks = timeoutTicks;
    if (![block.x, block.y, block.z].every(Number.isSafeInteger) || ![entrance.x, entrance.y, entrance.z].every(Number.isFinite) || !Number.isSafeInteger(timeoutTicks) || timeoutTicks < 1) throw Error("Invalid arena checkpoint configuration");
    this.subscriptions = [];
    try {
      this.subscriptions.push(ports.subscribeTap((event) => this.tap(event)));
      this.subscriptions.push(ports.subscribeAck((payload, trusted) => this.ack(payload, trusted)));
    } catch (error) {
      for (const dispose of this.subscriptions) try {
        dispose();
      } catch {
      }
      throw error;
    }
  }
  pending = /* @__PURE__ */ new Map();
  subscriptions;
  disposed = false;
  activeMatch;
  finishing = /* @__PURE__ */ new Map();
  isHere(player) {
    return player.isValid && player.dimension.id === this.dimension && Math.hypot(player.location.x - this.block.x, player.location.y - this.block.y, player.location.z - this.block.z) <= 6;
  }
  tap(event) {
    if (event.block.dimension.id !== this.dimension || event.block.location.x !== this.block.x || event.block.location.y !== this.block.y || event.block.location.z !== this.block.z) return;
    event.cancel = true;
    const entry = this.pending.get(event.player.id);
    if (!entry) {
      this.ports.defer(() => {
        if (event.player.isValid) event.player.sendMessage("\xA7e[Colosseum] Join a match first, then use this checkpoint when prompted.");
      });
      return;
    }
    if (entry.sent) return;
    if (entry.player !== event.player || !entry.valid() || !this.isHere(entry.player)) {
      this.fail(entry, "Player session or arena readiness changed");
      return;
    }
    entry.sent = true;
    this.ports.defer(() => {
      if (this.pending.get(entry.player.id) !== entry) return;
      try {
        if (!entry.valid() || !this.isHere(entry.player)) throw Error("Return to the arena checkpoint");
        this.ports.send({
          version: 1,
          action: "ARM",
          playerId: entry.player.id,
          matchId: entry.matchId,
          requestId: entry.requestId,
          entrance: { ...this.entrance, dimension: this.dimension }
        });
      } catch (error) {
        this.fail(entry, String(error));
      }
    });
  }
  ack(payload, trusted) {
    if (!trusted || !payload || typeof payload !== "object") return;
    const value = payload;
    if (value.version !== 1 || typeof value.playerId !== "string") return;
    if (typeof value.requestId === "string") {
      const finish = this.finishing.get(value.requestId);
      if (finish && finish.matchId === value.matchId && finish.playerId === value.playerId && value.ready === true) {
        this.finishing.delete(value.requestId);
        if (this.activeMatch === finish.matchId && ![...this.finishing.values()].some((entry2) => entry2.matchId === finish.matchId)) this.activeMatch = void 0;
        return;
      }
    }
    const entry = this.pending.get(value.playerId);
    if (!entry || !entry.sent || value.matchId !== entry.matchId || value.requestId !== entry.requestId) return;
    if (value.ready !== true || !entry.valid() || !entry.player.isValid || entry.nearCheckpoint && !this.isHere(entry.player)) {
      this.fail(entry, "Entrance respawn could not be verified; match will not start");
      return;
    }
    this.pending.delete(entry.player.id);
    this.ports.clear(entry.timer);
    entry.resolve();
  }
  fail(entry, message) {
    if (this.pending.get(entry.player.id) !== entry) return;
    this.pending.delete(entry.player.id);
    this.ports.clear(entry.timer);
    entry.reject(Error(message));
  }
  async prepare(matchId, players, valid) {
    if (this.disposed || this.activeMatch || this.pending.size || ![2, 4].includes(players.length) || new Set(players.map((p) => p.id)).size !== players.length)
      throw Error("Arena checkpoint is unavailable or another match is preparing");
    if (!valid() || players.some((player) => !player.isValid)) throw Error("Player session or arena readiness changed");
    this.activeMatch = matchId;
    try {
      await Promise.all(players.map((player) => new Promise((resolve, reject) => {
        const entry = { player, matchId, requestId: this.ports.nonce(), timer: 0, sent: false, nearCheckpoint: true, valid, resolve, reject };
        this.pending.set(player.id, entry);
        entry.timer = this.ports.schedule(() => this.fail(entry, "Arena checkpoint timed out; reserved stakes will be refunded"), this.timeoutTicks);
        player.sendMessage(`\xA7e[Colosseum] Your group is ready. Use the entrance checkpoint within ${Math.ceil(this.timeoutTicks / 20)} seconds to accept and confirm your respawn point.`);
      })));
      if (!valid() || players.some((player) => !this.isHere(player))) throw Error("Return to the arena checkpoint before staging");
    } catch (error) {
      for (const entry of [...this.pending.values()]) if (entry.matchId === matchId) this.fail(entry, "Match preparation cancelled");
      this.finish(matchId, players.map((player) => player.id));
      throw error;
    }
  }
  async activate(matchId, players, valid) {
    if (this.disposed || this.activeMatch !== matchId || this.pending.size || !valid()) throw Error("Arena checkpoint is not ready for staging");
    try {
      await Promise.all(players.map((player) => new Promise((resolve, reject) => {
        const entry = { player, matchId, requestId: this.ports.nonce(), timer: 0, sent: true, nearCheckpoint: false, valid, resolve, reject };
        this.pending.set(player.id, entry);
        entry.timer = this.ports.schedule(() => this.fail(entry, "Arena protection acknowledgement timed out"), 100);
        this.ports.defer(() => {
          if (this.pending.get(player.id) !== entry) return;
          try {
            if (!valid()) throw Error("Arena readiness changed");
            this.ports.send({ version: 1, action: "ACTIVATE", playerId: player.id, matchId, requestId: entry.requestId });
          } catch (error) {
            this.fail(entry, String(error));
          }
        });
      })));
    } catch (error) {
      for (const entry of [...this.pending.values()]) if (entry.matchId === matchId) this.fail(entry, "Arena activation cancelled");
      throw error;
    }
  }
  async countdown(players, valid) {
    for (let seconds = 30; seconds >= 1; seconds--) {
      if (this.disposed || !valid() || players.some((player) => !player.isValid)) throw Error("Match preparation failed during countdown");
      for (const player of players) this.ports.showCountdown(player, seconds);
      await new Promise((resolve) => this.ports.schedule(resolve, 20));
    }
  }
  announceFight(players) {
    for (const player of players) this.ports.showCountdown(player, 0);
  }
  finish(matchId, playerIds) {
    let failure;
    for (const playerId of playerIds) try {
      const requestId = this.ports.nonce();
      this.finishing.set(requestId, { matchId, playerId });
      this.ports.send({ version: 1, action: "FINISH", playerId, matchId, requestId });
    } catch (error) {
      failure = error;
    }
    if (failure) throw Error(`Arena spawn cleanup must be retried: ${String(failure)}`);
  }
  dispose() {
    this.disposed = true;
    for (const unsubscribe of this.subscriptions) unsubscribe();
    for (const entry of [...this.pending.values()]) this.fail(entry, "Arena service stopped");
  }
};

// server-addons/economy/tools/bedrock/native_arena_checkpoint_probe.js
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
var assert = (value, message) => {
  if (!value) throw Error(message);
};
var scripted = true;
system.run(async () => {
  const receipt = {
    probe: scripted ? "native-arena-checkpoint-protocol-v1" : "native-arena-checkpoint-v1",
    status: "FAIL",
    checks: {},
    errors: [],
    interactions: [],
    liveWorldModified: false,
    scriptedPortInput: scripted,
    physicalCheckpointInputQualified: false,
    financialMatchIntegrationQualified: false,
    fullSpectatorProtectionQualified: false,
    clientRenderingQualified: false
  };
  const players = [];
  let checkpoint;
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("arena_checkpoint", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 110, z: 143 } });
    await wait(3);
    for (let x = 118; x <= 138; x++) for (let z = 118; z <= 123; z++) dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
    for (let i = 0; i < 2; i++) {
      const p = gameTest.spawnSimulatedPlayer({ dimension, x: 121 + i * 2, y: 80, z: 120 }, `Checkpoint${i}`, GameMode.Survival);
      players.push(p);
      p.setSpawnPoint({ dimension, x: 136, y: 80, z: 120 });
    }
    await wait(4);
    let nonce = 0, phase = "WAITING", tapHandler;
    const titles = [];
    const valid = () => players.every((p) => p.isValid);
    checkpoint = new ArenaCheckpoint({
      subscribeTap(callback) {
        const handler = (event) => {
          receipt.interactions.push({ player: event.player?.id, sameObject: players.includes(event.player), injected: scripted });
          callback(event);
        };
        tapHandler = handler;
        world.beforeEvents.playerInteractWithBlock.subscribe(handler);
        return () => world.beforeEvents.playerInteractWithBlock.unsubscribe(handler);
      },
      subscribeAck(callback) {
        const handler = (event) => {
          if (event.id === "economy:arena_respawn_ack") try {
            callback(JSON.parse(event.message), event.sourceType === "Server" && !event.sourceEntity && !event.sourceBlock);
          } catch {
          }
        };
        system.afterEvents.scriptEventReceive.subscribe(handler);
        return () => system.afterEvents.scriptEventReceive.unsubscribe(handler);
      },
      send: (packet) => dimension.runCommand("scriptevent economy:arena_respawn " + JSON.stringify(packet)),
      schedule: (callback, ticks) => system.runTimeout(callback, ticks),
      clear: (id) => system.clearRun(id),
      defer: (callback) => system.run(callback),
      nonce: () => `native_checkpoint_${++nonce}`,
      showCountdown(player, seconds) {
        titles.push({ player: player.id, seconds, tick: system.currentTick });
        player.onScreenDisplay.setTitle(seconds ? `Fight in ${seconds}` : "Fight!", { stayDuration: 25, fadeInDuration: 0, fadeOutDuration: 0 });
      }
    }, dimension.id, { x: 120, y: 79, z: 120 }, { x: 120.5, y: 80, z: 120.5 });
    const prepared = checkpoint.prepare("native_checkpoint", players, valid);
    for (const player of players) {
      if (scripted) tapHandler({ player, block: dimension.getBlock({ x: 120, y: 79, z: 120 }), cancel: false });
      else player.interactWithBlock({ x: 120, y: 79, z: 120 });
      await wait(2);
    }
    await Promise.race([prepared, wait(100).then(() => {
      throw Error("Actual checkpoint interactions did not complete readiness");
    })]);
    assert(receipt.interactions.length >= 2 && players.every((p) => p.getSpawnPoint()?.x === 120), "Native physical checkpoint or saved spawn failed");
    if (scripted) receipt.checks.nativeCheckpointServerProtocolAndAcknowledgement = true;
    else {
      receipt.checks.nativeCheckpointInteractionAndAcknowledgement = true;
      receipt.physicalCheckpointInputQualified = true;
    }
    for (let i = 0; i < players.length; i++) players[i].teleport({ x: 126.5 + i * 5, y: 80, z: 120.5 }, { dimension });
    phase = "STAGING";
    await checkpoint.activate("native_checkpoint", players, () => valid() && phase === "STAGING");
    receipt.checks.nativeStagedActivationAcknowledged = true;
    const start = system.currentTick;
    await checkpoint.countdown(players, () => valid() && phase === "STAGING");
    assert(system.currentTick - start >= 600, "Native countdown was shorter than thirty server seconds");
    phase = "ACTIVE";
    checkpoint.announceFight(players);
    assert(titles.filter((t) => t.seconds === 30).length === 2 && titles.filter((t) => t.seconds === 0).length === 2 && titles.length === 62, "Native countdown titles did not cover every second and fighter");
    receipt.countdown = { elapsedTicks: system.currentTick - start, titleCount: titles.length };
    receipt.checks.nativeFullThirtySecondCountdown = true;
    players[1].addExperience(137);
    const xp = players[1].getTotalXp();
    players[1].getComponent("minecraft:inventory").container.setItem(0, new ItemStack("minecraft:diamond", 7));
    players[1].applyDamage(1e3, { cause: EntityDamageCause.entityAttack, damagingEntity: players[0] });
    await wait(6);
    const grave = dimension.getEntities({ type: "entity:grave_inventory" }).find((value) => value.hasTag(players[1].id));
    assert(grave?.getComponent("minecraft:inventory").container.getItem(0)?.amount === 7, "Activated arena death did not preserve the real grave contents");
    assert(players[1].respawn() !== false, "Native arena player did not respawn");
    await wait(6);
    assert(players[1].getTotalXp() === xp && players[1].getSpawnPoint()?.x === 136 && Math.abs(players[1].location.x - 120.5) < 0.1, "Activated arena respawn did not preserve XP/entrance/home");
    checkpoint.finish("native_checkpoint", players.map((p) => p.id));
    await wait(6);
    assert(players[0].getSpawnPoint()?.x === 136, "Surviving fighter home spawn not restored");
    receipt.checks.nativeActivatedDeathAndHomeRestore = true;
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    checkpoint?.dispose();
    for (const player of players) try {
      player.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
