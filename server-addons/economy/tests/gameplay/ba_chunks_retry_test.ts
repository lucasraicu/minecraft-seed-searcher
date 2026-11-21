import { it } from "node:test";
import assert from "node:assert";
import { system, world, PlayerPermissionLevel, ScriptEventSource, type Player } from "@minecraft/server";
import {
  BAClient,
  SERVER_MILESTONES_DEFINITIONS,
  ServerMilestonesCompanion,
  type BADefinitions,
} from "../../src/gameplay/advancements.js";

interface SentScriptEvent {
  readonly id: string;
  readonly message: string;
}

let sentScriptEvents: SentScriptEvent[] = [];
let scriptEventSubscribers: ((event: any) => void)[] = [];
let blockInteractSubscribers: ((event: any) => void)[] = [];
let timeoutQueue: { callback: () => void; delayTicks: number }[] = [];
let intervalQueue: { callback: () => void; intervalTicks: number }[] = [];
let activePlayers: Player[] = [];

function resetHarness(): void {
  sentScriptEvents = [];
  scriptEventSubscribers = [];
  blockInteractSubscribers = [];
  timeoutQueue = [];
  intervalQueue = [];
  activePlayers = [];

  (system as any).sendScriptEvent = (id: string, message: string) => {
    sentScriptEvents.push({ id, message });
  };

  (system as any).runTimeout = (callback: () => void, delayTicks = 1) => {
    timeoutQueue.push({ callback, delayTicks });
    return timeoutQueue.length;
  };

  (system as any).runInterval = (callback: () => void, intervalTicks = 1) => {
    intervalQueue.push({ callback, intervalTicks });
    return intervalQueue.length;
  };

  (system as any).currentTick = 1000;
  (system as any).afterEvents = {
    scriptEventReceive: {
      subscribe: (cb: (event: any) => void) => {
        scriptEventSubscribers.push(cb);
      },
    },
  };

  (world as any).getAllPlayers = () => activePlayers;
  (world as any).getTimeOfDay = () => 1000;
  (world as any).afterEvents = {
    playerInteractWithBlock: {
      subscribe: (cb: (event: any) => void) => {
        blockInteractSubscribers.push(cb);
      },
    },
    playerSpawn: { subscribe: () => {} },
  };
}

function dispatchBlockInteract(player: Player, block: unknown): void {
  for (const cb of [...blockInteractSubscribers]) {
    cb({ player, block });
  }
}

function stepIntervals(): void {
  for (const item of [...intervalQueue]) {
    item.callback();
  }
}

function createMockBlock(typeId = "minecraft:red_bed", location = { x: 0, y: 64, z: 0 }) {
  return {
    isValid: true,
    typeId,
    location,
    dimension: { id: "minecraft:overworld" },
  };
}

function flushTimeouts(): void {
  while (timeoutQueue.length > 0) {
    const item = timeoutQueue.shift();
    item?.callback();
  }
}

function dispatchScriptEvent(
  id: string,
  message: string,
  sourceEntity?: unknown,
  sourceType: string = ScriptEventSource?.Server ?? "Server"
): void {
  const evt = { id, message, sourceEntity, sourceType };
  for (const cb of [...scriptEventSubscribers]) {
    cb(evt);
  }
}

function createMockPlayer(
  id: string,
  name: string,
  level: PlayerPermissionLevel = PlayerPermissionLevel.Member
): Player & { _sentMessages: string[]; isSleeping: boolean } {
  const sentMessages: string[] = [];
  const player = {
    id,
    name,
    typeId: "minecraft:player",
    isValid: true,
    isSleeping: false,
    playerPermissionLevel: level,
    location: { x: 0, y: 64, z: 0 },
    dimension: { id: "minecraft:overworld" },
    getDynamicProperty: () => undefined,
    sendMessage: (msg: string) => {
      sentMessages.push(msg);
    },
    _sentMessages: sentMessages,
  } as unknown as Player & { _sentMessages: string[]; isSleeping: boolean };
  activePlayers.push(player);
  return player;
}

function createPlatformFixture() {
  let clearPendingCount = 0;
  const accounts = new Map<string, { hasListedBefore: boolean; firstListingMilestonePending: boolean }>();
  const platform = {
    account: (p: Player) => p.id,
    engine: {
      getAccount: (id: string) => accounts.get(id),
      clearMilestonePending: (id: string) => {
        clearPendingCount++;
        const acc = accounts.get(id);
        if (acc) {
          acc.firstListingMilestonePending = false;
        }
        return { ok: true, value: undefined };
      },
    },
    bank: {
      getState: () => ({ cx: 0, cz: 0 }),
    },
  } as any;

  return { platform, accounts, getClearCount: () => clearPendingCount };
}

const testCases: [string, () => void | Promise<void>][] = [];
function test(name: string, fn: () => void | Promise<void>): void {
  testCases.push([name, fn]);
}

test("BAClient - chunks SERVER_MILESTONES_DEFINITIONS (>1800 chars) using ~key:i/total:part <=2048 chars", () => {
  const client = new BAClient("server_milestones", { pack: "Central Bank & Economy" });
  client.sendRegistrationChunks(SERVER_MILESTONES_DEFINITIONS, 1800);

  assert.ok(sentScriptEvents.length > 1, `Expected > 1 chunk for definitions >1800 chars, got ${sentScriptEvents.length}`);

  const totalParts = sentScriptEvents.length;
  const assembledParts: string[] = [];
  let commonKey = "";

  for (let i = 0; i < totalParts; i++) {
    const event = sentScriptEvents[i];
    assert.strictEqual(event.id, "ba:register");
    assert.ok(event.message.length <= 2048, `Chunk ${i} exceeded 2048 chars (${event.message.length})`);

    const match = event.message.match(/^~([^:]+):(\d+)\/(\d+):(.*)$/s);
    assert.ok(match, `Chunk ${i} did not match protocol ~key:i/n:part -> ${event.message.slice(0, 40)}`);

    const [, key, chunkIndexStr, totalPartsStr, part] = match;
    if (i === 0) commonKey = key;
    assert.strictEqual(key, commonKey, "All chunks must share consistent transaction key");
    assert.strictEqual(Number(chunkIndexStr), i, "Chunks must be zero-based indexed sequentially");
    assert.strictEqual(Number(totalPartsStr), totalParts, "Total parts count must match chunk count");
    assembledParts.push(part);
  }

  const serialized = assembledParts.join("");
  const parsed = JSON.parse(serialized);
  assert.strictEqual(parsed.plugin, "server_milestones");
  assert.strictEqual(parsed.source, "Central Bank & Economy");
  assert.strictEqual(parsed.tabs.length, 1);
  assert.strictEqual(parsed.tabs[0].id, "server_milestones");

  const localIds = parsed.advancements.map((a: { id: string }) => a.id);
  assert.deepStrictEqual(localIds, [
    "welcome_to_smp",
    "loud_and_clear",
    "night_owl",
    "staking_your_claim",
    "edge_of_known_world",
    "bounced_back",
    "nether_frontier",
    "open_for_business",
    "market_maker",
    "special_delivery",
    "dont_blink",
    "central_banker",
    "back_in_stock",
    "help_wanted",
    "reliable_courier",
    "back_from_the_dead",
  ]);
});

test("BAClient - huge single advancement (>2000 chars) splits into finite chunks <=2048", () => {
  const client = new BAClient("test_mod");
  const hugeDef: BADefinitions = {
    tabs: [{ id: "test_tab", title: "Test", icon: "icon" }],
    advancements: [
      {
        id: "huge_adv",
        tab: "test_tab",
        title: "Huge Achievement",
        description: "H".repeat(3000),
        icon: "icon",
      },
    ],
  };

  client.sendRegistrationChunks(hugeDef, 1800);
  assert.ok(sentScriptEvents.length >= 2, "Huge payload must split into finite chunks");
  for (const evt of sentScriptEvents) {
    assert.ok(evt.message.length <= 2048);
  }

  const parts = sentScriptEvents.map((e) => e.message.match(/^~[^:]+:\d+\/\d+:(.*)$/s)![1]);
  const parsed = JSON.parse(parts.join(""));
  assert.strictEqual(parsed.advancements[0].description.length, 3000);
});

test("BAClient - payload requiring >512 chunks is refused with explicit error", () => {
  const client = new BAClient("overflow_mod");
  const giantDef: BADefinitions = {
    tabs: [{ id: "t", title: "T", icon: "i" }],
    advancements: [
      {
        id: "giant",
        tab: "t",
        title: "G",
        description: "X".repeat(920_000),
        icon: "i",
      },
    ],
  };

  assert.throws(
    () => client.sendRegistrationChunks(giantDef, 1800),
    /exceeding BA 512 chunk limit/
  );
});

test("BAClient - failed script event send aborts transmission without fake granting", () => {
  (system as any).sendScriptEvent = () => {
    throw new Error("Engine script event channel disconnected");
  };
  const client = new BAClient("err_client");
  assert.doesNotThrow(() => client.sendRegistrationChunks(SERVER_MILESTONES_DEFINITIONS));
});

test("ServerMilestonesCompanion - awardMilestone8 RETAINS firstListingMilestonePending until confirmed", () => {
  const { platform, accounts } = createPlatformFixture();
  const player = createMockPlayer("p1", "Alice");
  accounts.set("p1", { hasListedBefore: true, firstListingMilestonePending: true });

  const companion = new ServerMilestonesCompanion(platform);
  companion.awardMilestone8(player, "p1");

  const acc = platform.engine.getAccount("p1");
  assert.strictEqual(acc?.firstListingMilestonePending, true, "Pending flag must be retained in engine on initial send");

  const grants = sentScriptEvents.filter((e) => e.id === "ba:grant");
  assert.strictEqual(grants.length, 1);
  assert.strictEqual(JSON.parse(grants[0].message).id, "server_milestones:open_for_business");
});

test("ServerMilestonesCompanion - missing BA or failed send retains firstListingMilestonePending", () => {
  const { platform, accounts } = createPlatformFixture();
  const player = createMockPlayer("p1", "Bob");
  accounts.set("p1", { hasListedBefore: true, firstListingMilestonePending: true });

  (system as any).sendScriptEvent = () => {
    throw new Error("Script event unavailable");
  };

  const companion = new ServerMilestonesCompanion(platform);
  companion.awardMilestone8(player, "p1");

  const acc = platform.engine.getAccount("p1");
  assert.strictEqual(acc?.firstListingMilestonePending, true, "Pending flag must remain true when sendScriptEvent throws");
});

test("ServerMilestonesCompanion - matching ba:completed clears pending flag ONCE and sends message", () => {
  const { platform, accounts, getClearCount } = createPlatformFixture();
  const player = createMockPlayer("p1", "Charlie");
  accounts.set("p1", { hasListedBefore: true, firstListingMilestonePending: true });

  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  dispatchScriptEvent(
    "ba:completed",
    JSON.stringify({
      id: "server_milestones:open_for_business",
      tab: "server_milestones",
      frame: "goal",
      playerId: "p1",
      player: "Charlie",
    })
  );

  const acc = platform.engine.getAccount("p1");
  assert.strictEqual(acc?.firstListingMilestonePending, false, "Pending flag must clear on matching ba:completed");
  assert.strictEqual(getClearCount(), 1, "clearMilestonePending must be called once");
  assert.strictEqual(player._sentMessages.length, 1);
  assert.ok(player._sentMessages[0].includes("Open for Business"));
});

test("ServerMilestonesCompanion - duplicate ba:completed ACK does not toast player twice", () => {
  const { platform, accounts } = createPlatformFixture();
  const player = createMockPlayer("p1", "Dana");
  accounts.set("p1", { hasListedBefore: true, firstListingMilestonePending: true });

  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  const payload = JSON.stringify({
    id: "server_milestones:open_for_business",
    tab: "server_milestones",
    frame: "goal",
    playerId: "p1",
    player: "Dana",
  });

  dispatchScriptEvent("ba:completed", payload);
  assert.strictEqual(player._sentMessages.length, 1);

  dispatchScriptEvent("ba:completed", payload);
  assert.strictEqual(player._sentMessages.length, 1, "Player must not receive milestone unlocked message twice");
});

test("ServerMilestonesCompanion - ba:ready triggers re-registration and retries pending players after tick delay", () => {
  const { platform, accounts } = createPlatformFixture();
  const player = createMockPlayer("p1", "Evan");
  accounts.set("p1", { hasListedBefore: true, firstListingMilestonePending: true });

  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  sentScriptEvents = [];
  dispatchScriptEvent("ba:ready", "");

  assert.ok(sentScriptEvents.some((e) => e.id === "ba:register"), "Must re-send registration chunks on ba:ready");
  assert.ok(timeoutQueue.length > 0, "Must schedule ready listener execution with tick delay");

  flushTimeouts();

  const grants = sentScriptEvents.filter((e) => e.id === "ba:grant");
  assert.strictEqual(grants.length, 1, "Must retry pending milestone for online player");
  assert.strictEqual(JSON.parse(grants[0].message).player, "Evan");
});

test("ServerMilestonesCompanion - mismatched playerId despite matching name is ignored", () => {
  const { platform, accounts, getClearCount } = createPlatformFixture();
  const player = createMockPlayer("p1", "Frank");
  accounts.set("p1", { hasListedBefore: true, firstListingMilestonePending: true });

  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  dispatchScriptEvent(
    "ba:completed",
    JSON.stringify({
      id: "server_milestones:open_for_business",
      tab: "server_milestones",
      frame: "goal",
      playerId: "mismatched_p999",
      player: "Frank",
    })
  );

  const acc = platform.engine.getAccount("p1");
  assert.strictEqual(acc?.firstListingMilestonePending, true, "Must ignore event when playerId does not match active player id");
  assert.strictEqual(getClearCount(), 0);
  assert.strictEqual(player._sentMessages.length, 0);
});

test("ServerMilestonesCompanion - malformed or invalid JSON in ba:completed is handled safely", () => {
  const { platform, accounts } = createPlatformFixture();
  createMockPlayer("p1", "Grace");
  accounts.set("p1", { hasListedBefore: true, firstListingMilestonePending: true });

  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  assert.doesNotThrow(() => dispatchScriptEvent("ba:completed", "{broken-json"));
  assert.doesNotThrow(() => dispatchScriptEvent("ba:completed", ""));
  assert.doesNotThrow(() => dispatchScriptEvent("ba:completed", "null"));
  assert.doesNotThrow(() => dispatchScriptEvent("ba:completed", "12345"));

  assert.strictEqual(accounts.get("p1")?.firstListingMilestonePending, true);
});

test("ServerMilestonesCompanion - reconcilePendingMilestone8 denies Member but permits Operator with proof", () => {
  const { platform, accounts } = createPlatformFixture();
  const target = createMockPlayer("p1", "Harry");
  const member = createMockPlayer("m1", "MemberUser", PlayerPermissionLevel.Member);
  const operator = createMockPlayer("op1", "AdminUser", PlayerPermissionLevel.Operator);
  accounts.set("p1", { hasListedBefore: true, firstListingMilestonePending: true });

  const companion = new ServerMilestonesCompanion(platform);

  assert.strictEqual(
    companion.reconcilePendingMilestone8(target, "Ledger check", member),
    false,
    "Member reconciliation must be denied"
  );
  assert.strictEqual(accounts.get("p1")?.firstListingMilestonePending, true);

  assert.strictEqual(
    companion.reconcilePendingMilestone8(target, "  ", operator),
    false,
    "Operator reconciliation without proof must be denied"
  );
  assert.strictEqual(accounts.get("p1")?.firstListingMilestonePending, true);

  assert.strictEqual(
    companion.reconcilePendingMilestone8(target, "Audited listing lot #42", operator),
    true,
    "Authorized operator reconciliation with proof must succeed"
  );
  assert.strictEqual(accounts.get("p1")?.firstListingMilestonePending, false);
  assert.ok(target._sentMessages.some((m) => m.includes("Milestone Reconciled")));
});

test("ServerMilestonesCompanion - unregistered external script event prefix never grants", () => {
  const { platform } = createPlatformFixture();
  createMockPlayer("p1", "Iris");

  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  sentScriptEvents = [];
  dispatchScriptEvent("unknown_vendor:award", JSON.stringify({ player: "Iris" }));
  const grants = sentScriptEvents.filter((e) => e.id === "ba:grant");
  assert.strictEqual(grants.length, 0, "Unregistered hook events must never grant milestones");
});

test("ServerMilestonesCompanion - forged player-source event without server verification is rejected", () => {
  const { platform } = createPlatformFixture();
  const player = createMockPlayer("p1", "Jack");

  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();
  companion.registerExternalHook("bounced_back", "server_border:repelled");

  sentScriptEvents = [];
  dispatchScriptEvent("server_border:repelled", "{}", player, ScriptEventSource?.Entity ?? "Entity");

  const grants = sentScriptEvents.filter((e) => e.id === "ba:grant");
  assert.strictEqual(grants.length, 0, "Unverified player-entity script events must not grant external milestone");
});

test("ServerMilestonesCompanion - actual sleep night observed grants night_owl even if awake at dawn", () => {
  const { platform } = createPlatformFixture();
  const player = createMockPlayer("p1", "Sleeper");
  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  (world as any).getTimeOfDay = () => 13000;
  (system as any).currentTick = 1000;

  const bedBlock = createMockBlock("minecraft:red_bed");
  dispatchBlockInteract(player, bedBlock);

  (player as any).isSleeping = true;
  (system as any).currentTick = 1020;
  stepIntervals();

  (player as any).isSleeping = false;
  (world as any).getTimeOfDay = () => 0;
  (system as any).currentTick = 1035;

  sentScriptEvents = [];
  stepIntervals();

  const grants = sentScriptEvents.filter(
    (e) => e.id === "ba:grant" && JSON.parse(e.message).id === "server_milestones:night_owl"
  );
  assert.strictEqual(grants.length, 1, "Must grant night_owl when observed sleeping transitions to dawn");
});

test("ServerMilestonesCompanion - bed tap without actual sleep does not grant night_owl at dawn", () => {
  const { platform } = createPlatformFixture();
  const player = createMockPlayer("p2", "Tapper");
  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  (world as any).getTimeOfDay = () => 13000;
  (system as any).currentTick = 1000;

  const bedBlock = createMockBlock("minecraft:cyan_bed");
  dispatchBlockInteract(player, bedBlock);

  (player as any).isSleeping = false;
  (system as any).currentTick = 1020;
  stepIntervals();

  (world as any).getTimeOfDay = () => 0;
  (system as any).currentTick = 1035;

  sentScriptEvents = [];
  stepIntervals();

  const grants = sentScriptEvents.filter(
    (e) => e.id === "ba:grant" && JSON.parse(e.message).id === "server_milestones:night_owl"
  );
  assert.strictEqual(grants.length, 0, "Tapping bed without sleeping must not grant night_owl");
});

test("ServerMilestonesCompanion - interaction with bedrock or daytime bed interaction does not grant night_owl", () => {
  const { platform } = createPlatformFixture();
  const player = createMockPlayer("p3", "NonBedUser");
  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  (world as any).getTimeOfDay = () => 13000;
  (system as any).currentTick = 1000;
  const bedrockBlock = createMockBlock("minecraft:bedrock");
  dispatchBlockInteract(player, bedrockBlock);
  (player as any).isSleeping = true;
  stepIntervals();

  (player as any).isSleeping = false;
  (world as any).getTimeOfDay = () => 0;
  (system as any).currentTick = 1020;
  sentScriptEvents = [];
  stepIntervals();

  let grants = sentScriptEvents.filter(
    (e) => e.id === "ba:grant" && JSON.parse(e.message).id === "server_milestones:night_owl"
  );
  assert.strictEqual(grants.length, 0, "Interacting with bedrock must not grant night_owl");

  (world as any).getTimeOfDay = () => 1000;
  (system as any).currentTick = 2000;
  const bedBlock = createMockBlock("minecraft:white_bed");
  dispatchBlockInteract(player, bedBlock);
  (player as any).isSleeping = true;
  stepIntervals();

  (player as any).isSleeping = false;
  (world as any).getTimeOfDay = () => 0;
  (system as any).currentTick = 2020;
  sentScriptEvents = [];
  stepIntervals();

  grants = sentScriptEvents.filter(
    (e) => e.id === "ba:grant" && JSON.parse(e.message).id === "server_milestones:night_owl"
  );
  assert.strictEqual(grants.length, 0, "Interacting with bed during daytime must not grant night_owl");
});

test("ServerMilestonesCompanion - player who left sleep long before dawn does not grant night_owl", () => {
  const { platform } = createPlatformFixture();
  const player = createMockPlayer("p4", "EarlyWaker");
  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  (world as any).getTimeOfDay = () => 13000;
  (system as any).currentTick = 1000;

  const bedBlock = createMockBlock("minecraft:blue_bed");
  dispatchBlockInteract(player, bedBlock);

  (player as any).isSleeping = true;
  (system as any).currentTick = 1010;
  stepIntervals();

  (player as any).isSleeping = false;
  (system as any).currentTick = 1020;
  stepIntervals();

  (world as any).getTimeOfDay = () => 0;
  (system as any).currentTick = 1100;

  sentScriptEvents = [];
  stepIntervals();

  const grants = sentScriptEvents.filter(
    (e) => e.id === "ba:grant" && JSON.parse(e.message).id === "server_milestones:night_owl"
  );
  assert.strictEqual(grants.length, 0, "Leaving sleep long before dawn (>40 ticks) must not grant night_owl");
});

test("ServerMilestonesCompanion - duplicate poll at dawn does not grant night_owl multiple times", () => {
  const { platform } = createPlatformFixture();
  const player = createMockPlayer("p5", "SingleGrantSleeper");
  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();

  (world as any).getTimeOfDay = () => 13000;
  (system as any).currentTick = 1000;

  const bedBlock = createMockBlock("minecraft:red_bed");
  dispatchBlockInteract(player, bedBlock);

  (player as any).isSleeping = true;
  (system as any).currentTick = 1010;
  stepIntervals();

  (player as any).isSleeping = false;
  (world as any).getTimeOfDay = () => 0;
  (system as any).currentTick = 1025;

  sentScriptEvents = [];
  stepIntervals();

  let grants = sentScriptEvents.filter(
    (e) => e.id === "ba:grant" && JSON.parse(e.message).id === "server_milestones:night_owl"
  );
  assert.strictEqual(grants.length, 1, "First dawn poll must grant night_owl");

  (system as any).currentTick = 1035;
  stepIntervals();

  (system as any).currentTick = 1045;
  stepIntervals();

  grants = sentScriptEvents.filter(
    (e) => e.id === "ba:grant" && JSON.parse(e.message).id === "server_milestones:night_owl"
  );
  assert.strictEqual(grants.length, 1, "Duplicate dawn polls must not grant extra night_owl");
});

test("proximity awards throttle until acknowledgement and respect both border axes", () => {
  const { platform, accounts } = createPlatformFixture();
  const player = createMockPlayer("p1", "Walker");
  accounts.set("p1", {});
  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();
  const proximity = intervalQueue.find(entry => entry.intervalTicks === 20)!;
  sentScriptEvents = [];
  (system as any).currentTick = 1000;
  (player as any).location = { x: 0, y: 64, z: 0 };
  proximity.callback(); proximity.callback();
  assert.equal(sentScriptEvents.filter(event => event.id === "ba:grant").length, 1);
  (system as any).currentTick += 400;
  proximity.callback();
  assert.equal(sentScriptEvents.filter(event => event.id === "ba:grant").length, 2);
  dispatchScriptEvent("ba:completed", JSON.stringify({ player: player.name, playerId: player.id, id: "server_milestones:welcome_to_smp", tab: "server_milestones:server_milestones", frame: "task" }));
  (system as any).currentTick += 400;
  proximity.callback();
  assert.equal(sentScriptEvents.filter(event => event.id === "ba:grant").length, 2);
  (player as any).location = { x: 1014, y: 64, z: 50000 };
  proximity.callback();
  assert.equal(sentScriptEvents.filter(event => event.id === "ba:grant").length, 2);
  (player as any).location.z = 0;
  proximity.callback();
  assert.equal(sentScriptEvents.filter(event => event.id === "ba:grant").length, 3);
  (player as any).dimension = { id: "minecraft:nether" };
  (player as any).location = { x: 503, y: 64, z: 0 };
  proximity.callback();
  assert.equal(sentScriptEvents.filter(event => event.id === "ba:grant").length, 3);
  (player as any).location.x = 504;
  proximity.callback();
  assert.equal(sentScriptEvents.filter(event => event.id === "ba:grant").length, 4);
});

test("sleep waiting more than 20 seconds retains actual sleeper until dawn", () => {
  const { platform } = createPlatformFixture();
  const player = createMockPlayer("p1", "PatientSleeper");
  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();
  (world as any).getTimeOfDay = () => 13000;
  (system as any).currentTick = 1000;
  dispatchBlockInteract(player, createMockBlock("minecraft:red_bed"));
  (player as any).isSleeping = true;
  for (let tick = 1010; tick <= 1450; tick += 10) {
    (system as any).currentTick = tick;
    stepIntervals();
  }
  (player as any).isSleeping = false;
  (world as any).getTimeOfDay = () => 0;
  (system as any).currentTick = 1460;
  sentScriptEvents = [];
  stepIntervals();
  assert.equal(sentScriptEvents.filter(e => e.id === "ba:grant" && JSON.parse(e.message).id === "server_milestones:night_owl").length, 1);
});

test("trusted milestone completion persists and suppresses reconnect/restart proximity retry", () => {
  const { platform, accounts } = createPlatformFixture();
  const player = createMockPlayer("p1", "ReturningPlayer");
  const properties = new Map<string, unknown>();
  (player as any).getDynamicProperty = (key: string) => properties.get(key);
  (player as any).setDynamicProperty = (key: string, value: unknown) => properties.set(key, value);
  accounts.set("p1", {});
  const companion = new ServerMilestonesCompanion(platform);
  companion.initialize();
  dispatchScriptEvent("ba:completed", JSON.stringify({ player: player.name, playerId: player.id, id: "server_milestones:welcome_to_smp", tab: "server_milestones:server_milestones", frame: "task" }));
  assert.ok(String(properties.get("server_milestones:confirmed")).includes("welcome_to_smp"));
  const restarted = new ServerMilestonesCompanion(platform);
  assert.equal(restarted.isMilestoneConfirmed(player, "welcome_to_smp"), true);
  assert.equal(restarted.isMilestoneConfirmed(player, "invented"), false);
  (system as any).currentTick = 1000;
  sentScriptEvents = [];
  (restarted as any).checkProximityMilestones();
  assert.equal(sentScriptEvents.filter(e => e.id === "ba:grant").length, 0);
});

for (const [name, fn] of testCases) {
  it(name, async () => { resetHarness(); await fn(); });
}
