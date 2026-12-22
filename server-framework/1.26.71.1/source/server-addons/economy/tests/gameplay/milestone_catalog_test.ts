import { it, describe } from "node:test";
import assert from "node:assert/strict";
import {
  system,
  world,
  PlayerPermissionLevel,
  ScriptEventSource,
  type Player,
} from "@minecraft/server";
import {
  BAClient,
  SERVER_MILESTONES_DEFINITIONS,
  ServerMilestonesCompanion,
  ALLOWED_MILESTONE_IDS,
  ALLOWED_MILESTONE_SET,
  CURRENT_MILESTONE_IDS,
  MAX_CONFIRMED_MILESTONES,
  APPLICATION_UTF8_BUDGET,
  CONFIRMED_MILESTONES_PROPERTY,
  normalizeMilestoneId,
  getUtf8ByteLength,
} from "../../src/gameplay/advancements.js";

// Mock harness
interface SentScriptEvent {
  readonly id: string;
  readonly message: string;
}

let sentScriptEvents: SentScriptEvent[] = [];
let scriptEventSubscribers: ((event: any) => void)[] = [];
let activePlayers: Player[] = [];

function resetHarness(): void {
  sentScriptEvents = [];
  scriptEventSubscribers = [];
  activePlayers = [];

  (system as any).sendScriptEvent = (id: string, message: string) => {
    sentScriptEvents.push({ id, message });
  };

  (system as any).runTimeout = (callback: () => void) => {
    callback();
    return 1;
  };

  (system as any).runInterval = (_callback: () => void, _interval: number) => {
    return 1;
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
    playerInteractWithBlock: { subscribe: () => {} },
    playerSpawn: { subscribe: () => {} },
  };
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
): Player & { _sentMessages: string[]; _props: Map<string, unknown> } {
  const sentMessages: string[] = [];
  const props = new Map<string, unknown>();
  const player = {
    id,
    name,
    typeId: "minecraft:player",
    isValid: true,
    isSleeping: false,
    playerPermissionLevel: level,
    location: { x: 0, y: 64, z: 0 },
    dimension: { id: "minecraft:overworld" },
    getDynamicProperty: (key: string) => props.get(key),
    setDynamicProperty: (key: string, val: unknown) => {
      if (val === undefined) props.delete(key);
      else props.set(key, val);
    },
    sendMessage: (msg: string) => {
      sentMessages.push(msg);
    },
    _sentMessages: sentMessages,
    _props: props,
  } as unknown as Player & { _sentMessages: string[]; _props: Map<string, unknown> };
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

describe("Milestones Catalog Foundation Tests (16 IDs, Allowlist, Persistence & Invariants)", () => {
  it("Catalog structure: exactly 1 tab and 16 frozen advancement definitions", () => {
    assert.strictEqual(SERVER_MILESTONES_DEFINITIONS.tabs.length, 1, "Must have exactly 1 tab (no duplicate tabs)");
    assert.strictEqual(SERVER_MILESTONES_DEFINITIONS.tabs[0].id, "server_milestones");
    assert.strictEqual(SERVER_MILESTONES_DEFINITIONS.advancements.length, 16, "Must define exactly 16 advancements");

    const expectedLocalIds = [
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
    ];

    const actualLocalIds = SERVER_MILESTONES_DEFINITIONS.advancements.map((a) => a.id);
    assert.deepStrictEqual(actualLocalIds, expectedLocalIds, "Local IDs must match frozen 16 order");

    // All local IDs must normalize to ALLOWED_MILESTONE_IDS
    const normalizedCatalogIds = actualLocalIds.map(normalizeMilestoneId);
    assert.deepStrictEqual(normalizedCatalogIds, [...ALLOWED_MILESTONE_IDS]);
    assert.strictEqual(ALLOWED_MILESTONE_IDS.length, 16);
    assert.strictEqual(ALLOWED_MILESTONE_SET.size, 16);
    assert.strictEqual(MAX_CONFIRMED_MILESTONES, 16, "MAX_CONFIRMED_MILESTONES must be derived from allowlist length");
    assert.strictEqual(APPLICATION_UTF8_BUDGET, 1024, "Application UTF-8 budget guard must be 1024");
  });

  it("Frames and layout: exact frames for 1–16, valid parents, and valid icons", () => {
    const expectedFrames: Record<string, "task" | "goal" | "challenge"> = {
      welcome_to_smp: "task",
      loud_and_clear: "task",
      night_owl: "task",
      staking_your_claim: "goal",
      edge_of_known_world: "challenge",
      bounced_back: "task",
      nether_frontier: "challenge",
      open_for_business: "goal",
      market_maker: "goal",
      special_delivery: "task",
      dont_blink: "challenge",
      central_banker: "challenge",
      back_in_stock: "task",
      help_wanted: "task",
      reliable_courier: "goal",
      back_from_the_dead: "goal",
    };

    const localIdSet = new Set(SERVER_MILESTONES_DEFINITIONS.advancements.map((a) => a.id));

    for (const adv of SERVER_MILESTONES_DEFINITIONS.advancements) {
      assert.strictEqual(adv.frame, expectedFrames[adv.id], `Frame mismatch for milestone ${adv.id}`);
      assert.ok(adv.icon.startsWith("textures/items/"), `Icon must be valid item texture for ${adv.id}`);
      assert.ok(adv.title && adv.title.length > 0, `Title must be nonempty for ${adv.id}`);
      assert.ok(adv.description && adv.description.length > 0, `Description must be nonempty for ${adv.id}`);
      assert.ok(adv.criteria && Object.keys(adv.criteria).length > 0, `Criteria must be defined for ${adv.id}`);

      // Parents: root (welcome_to_smp) has no parent; 9-16 must reference a valid local ID in the tab
      if (adv.parent) {
        assert.ok(
          localIdSet.has(adv.parent),
          `Parent '${adv.parent}' of milestone '${adv.id}' must be a valid local ID in the tab`
        );
      }
    }

    // Explicit parent hierarchy check for 9-16
    const advMap = new Map(SERVER_MILESTONES_DEFINITIONS.advancements.map((a) => [a.id, a]));
    assert.strictEqual(advMap.get("market_maker")?.parent, "open_for_business");
    assert.strictEqual(advMap.get("special_delivery")?.parent, "welcome_to_smp");
    assert.strictEqual(advMap.get("dont_blink")?.parent, "welcome_to_smp");
    assert.strictEqual(advMap.get("central_banker")?.parent, "open_for_business");
    assert.strictEqual(advMap.get("back_in_stock")?.parent, "open_for_business");
    assert.strictEqual(advMap.get("help_wanted")?.parent, "special_delivery");
    assert.strictEqual(advMap.get("reliable_courier")?.parent, "special_delivery");
    assert.strictEqual(advMap.get("back_from_the_dead")?.parent, "welcome_to_smp");
  });

  it("Descriptions contract: 500 gross coins not 1000, courier allows same poster, no fake mob kills", () => {
    const advMap = new Map(SERVER_MILESTONES_DEFINITIONS.advancements.map((a) => [a.id, a]));

    // Milestone 9: Market Maker (500 gross coins, NOT 1000)
    const mm = advMap.get("market_maker")!;
    assert.ok(mm.description.includes("500"), "Market Maker description must specify 500 coins");
    assert.ok(!mm.description.includes("1000") && !mm.description.includes("1,000"), "Market Maker must NOT mention 1000");
    assert.ok(
      mm.description.toLowerCase().includes("gross") || mm.description.toLowerCase().includes("stall sales"),
      "Market Maker description must reflect completed gross sales"
    );

    // Milestone 12: Central Banker (500 wealth coins, NOT 1000)
    const cb = advMap.get("central_banker")!;
    assert.ok(cb.description.includes("500"), "Central Banker description must specify 500 coins");
    assert.ok(!cb.description.includes("1000") && !cb.description.includes("1,000"), "Central Banker must NOT mention 1000");
    assert.ok(
      cb.description.toLowerCase().includes("wealth"),
      "Central Banker description must reflect verified wealth"
    );

    // Milestone 15: Reliable Courier (5 distinct completed requests, SAME POSTER ALLOWED)
    const rc = advMap.get("reliable_courier")!;
    assert.ok(rc.description.includes("5"), "Reliable Courier description must specify 5 requests");
    assert.ok(
      rc.description.toLowerCase().includes("same poster"),
      "Reliable Courier description must explicitly state same poster is allowed"
    );
    assert.ok(
      !rc.description.toLowerCase().includes("distinct poster") &&
      !rc.description.toLowerCase().includes("different poster"),
      "Reliable Courier must NOT require distinct posters"
    );

    // Keep earned history addressable while excluding retired encounters from current goals.
    const db = advMap.get("dont_blink")!;
    assert.equal(db.hidden, true);
    assert.match(db.description, /Legacy milestone/);
    assert.equal(CURRENT_MILESTONE_IDS.length, 15);
    assert.equal(CURRENT_MILESTONE_IDS.includes("server_milestones:dont_blink"), false);
    assert.equal(ALLOWED_MILESTONE_SET.has("server_milestones:dont_blink"), true);

    // Milestone 16: Back from the Dead (grave key release of stored items)
    const bfd = advMap.get("back_from_the_dead")!;
    assert.ok(
      bfd.description.toLowerCase().includes("grave key") || bfd.description.toLowerCase().includes("key"),
      "Back from the Dead must specify Grave Key"
    );
    assert.ok(
      bfd.description.toLowerCase().includes("release") || bfd.description.toLowerCase().includes("stored items"),
      "Back from the Dead must require releasing items from nonempty grave"
    );
  });

  it("Localized names contract: english dictionary provides title and description for all 16 advancements", () => {
    assert.ok(SERVER_MILESTONES_DEFINITIONS.english, "english dictionary must be present in definitions");
    const dict = SERVER_MILESTONES_DEFINITIONS.english!;

    assert.ok(dict["server_milestones.title"], "Tab title translation must exist");

    for (const adv of SERVER_MILESTONES_DEFINITIONS.advancements) {
      const titleKey = `server_milestones:${adv.id}.title`;
      const descKey = `server_milestones:${adv.id}.description`;
      assert.strictEqual(dict[titleKey], adv.title, `Missing or mismatched english title translation for ${adv.id}`);
      assert.strictEqual(dict[descKey], adv.description, `Missing or mismatched english description translation for ${adv.id}`);
    }
  });

  it("16 confirmed milestones: persistence roundtrip, reload, and UTF-8 byte budget guard (<=1024 bytes)", () => {
    resetHarness();
    const { platform } = createPlatformFixture();
    const player = createMockPlayer("p1", "Champion");
    const companion = new ServerMilestonesCompanion(platform);

    // Persist all 16 milestones one by one
    for (const id of ALLOWED_MILESTONE_IDS) {
      companion.persistConfirmedMilestone(player, id);
    }

    // Inspect the stored dynamic property
    const raw = player._props.get(CONFIRMED_MILESTONES_PROPERTY) as string;
    assert.ok(typeof raw === "string" && raw.length > 0, "Dynamic property must contain serialized string");

    const charLen = raw.length;
    const utf8ByteLen = getUtf8ByteLength(raw);
    assert.ok(charLen <= APPLICATION_UTF8_BUDGET, `Character length (${charLen}) must not exceed budget ${APPLICATION_UTF8_BUDGET}`);
    assert.ok(utf8ByteLen <= APPLICATION_UTF8_BUDGET, `UTF-8 byte length (${utf8ByteLen}) must not exceed budget ${APPLICATION_UTF8_BUDGET}`);

    // Verify exact parsed content
    const parsed = JSON.parse(raw);
    assert.ok(Array.isArray(parsed));
    assert.strictEqual(parsed.length, 16, "Serialized array must contain exactly 16 confirmed milestones");
    assert.deepStrictEqual(parsed.sort(), [...ALLOWED_MILESTONE_IDS].sort(), "All 16 allowed milestone IDs must be persisted");

    // Simulate server reload / fresh companion instance
    const freshCompanion = new ServerMilestonesCompanion(platform);
    const loadedSet = freshCompanion.loadPersistedMilestones(player);
    assert.strictEqual(loadedSet.size, 16, "Fresh companion must load all 16 milestones from dynamic property");

    for (const id of ALLOWED_MILESTONE_IDS) {
      assert.strictEqual(freshCompanion.isMilestoneConfirmed(player, id), true, `Milestone ${id} must be confirmed after reload`);
      // Also test local ID normalization
      const localId = id.replace("server_milestones:", "");
      assert.strictEqual(freshCompanion.isMilestoneConfirmed(player, localId), true, `Local ID ${localId} must be confirmed`);
    }
  });

  it("Unknown future oversize fails closed: array > 16 elements fails closed and does not false-confirm", () => {
    resetHarness();
    const { platform } = createPlatformFixture();
    const player = createMockPlayer("p2", "OversizeCandidate");
    const companion = new ServerMilestonesCompanion(platform);

    // Create an oversize array with 17 items (16 valid + 1 extra future milestone)
    const oversizeArray = [
      ...ALLOWED_MILESTONE_IDS,
      "server_milestones:unauthorized_future_seventeen",
    ];
    player._props.set(CONFIRMED_MILESTONES_PROPERTY, JSON.stringify(oversizeArray));

    const loaded = companion.loadPersistedMilestones(player);
    assert.strictEqual(loaded.size, 0, "Oversize array (>16) must fail closed and return empty set");
    assert.strictEqual(companion.isMilestoneConfirmed(player, "server_milestones:welcome_to_smp"), false);
    assert.strictEqual(companion.isMilestoneConfirmed(player, "server_milestones:unauthorized_future_seventeen"), false);
  });

  it("Unknown future oversize fails closed: raw payload exceeding 1024 UTF-8 bytes fails closed", () => {
    resetHarness();
    const { platform } = createPlatformFixture();
    const player = createMockPlayer("p3", "BigPayloadUser");
    const companion = new ServerMilestonesCompanion(platform);

    // Create a payload > 1024 characters
    const hugePayload = JSON.stringify(["server_milestones:welcome_to_smp"]) + " ".repeat(1025);
    player._props.set(CONFIRMED_MILESTONES_PROPERTY, hugePayload);

    const loaded = companion.loadPersistedMilestones(player);
    assert.strictEqual(loaded.size, 0, "Payload exceeding 1024 bytes must fail closed");
  });

  it("Untrusted and unknown IDs fail closed: unapproved IDs cannot be persisted and are never false-confirmed", () => {
    resetHarness();
    const { platform } = createPlatformFixture();
    const player = createMockPlayer("p4", "SecurityTester");
    const companion = new ServerMilestonesCompanion(platform);

    // Attempt to persist unapproved ID
    companion.persistConfirmedMilestone(player, "server_milestones:invented_free_coins");
    assert.strictEqual(player._props.get(CONFIRMED_MILESTONES_PROPERTY), undefined, "Unapproved ID must not be persisted");
    assert.strictEqual(companion.isMilestoneConfirmed(player, "server_milestones:invented_free_coins"), false);

    companion.persistConfirmedMilestone(player, "custom_mod:teleport");
    assert.strictEqual(player._props.get(CONFIRMED_MILESTONES_PROPERTY), undefined, "Non-namespace ID must not be persisted");

    // Dynamic property with an untrusted ID alongside a valid ID
    player._props.set(
      CONFIRMED_MILESTONES_PROPERTY,
      JSON.stringify(["server_milestones:welcome_to_smp", "server_milestones:forged_item"])
    );

    const loaded = companion.loadPersistedMilestones(player);
    assert.strictEqual(loaded.has("server_milestones:welcome_to_smp"), true);
    assert.strictEqual(loaded.has("server_milestones:forged_item"), false, "Untrusted ID must not be loaded into confirmed set");
    assert.strictEqual(companion.isMilestoneConfirmed(player, "server_milestones:forged_item"), false);
  });

  it("Malformed JSON in dynamic property fails closed safely without throwing", () => {
    resetHarness();
    const { platform } = createPlatformFixture();
    const player = createMockPlayer("p5", "MalformedTester");
    const companion = new ServerMilestonesCompanion(platform);

    const badInputs = [
      "{not-json",
      "12345",
      "true",
      "null",
      "{\"object\": true}",
      "",
      "   ",
    ];

    for (const bad of badInputs) {
      player._props.set(CONFIRMED_MILESTONES_PROPERTY, bad);
      assert.doesNotThrow(() => {
        const loaded = companion.loadPersistedMilestones(player);
        assert.strictEqual(loaded.size, 0, `Input '${bad}' must fail closed to empty set`);
      });
    }
  });

  it("BA completed ACK verification: Server origin, player validity, and idempotency across milestones", () => {
    resetHarness();
    const { platform, accounts } = createPlatformFixture();
    const player = createMockPlayer("p10", "AckTarget");
    accounts.set("p10", { hasListedBefore: true, firstListingMilestonePending: true });

    const companion = new ServerMilestonesCompanion(platform);
    companion.initialize();

    // 1. Forged player-entity origin script event must be ignored
    dispatchScriptEvent(
      "ba:completed",
      JSON.stringify({
        id: "server_milestones:special_delivery",
        tab: "server_milestones",
        frame: "task",
        playerId: "p10",
        player: "AckTarget",
      }),
      player, // sourceEntity present -> non-server origin
      ScriptEventSource.Entity
    );
    assert.strictEqual(companion.isMilestoneConfirmed(player, "special_delivery"), false, "Entity-source event must be ignored");

    // 2. Mismatched player ID must be ignored
    dispatchScriptEvent(
      "ba:completed",
      JSON.stringify({
        id: "server_milestones:special_delivery",
        tab: "server_milestones",
        frame: "task",
        playerId: "mismatched_p999",
        player: "AckTarget",
      })
    );
    assert.strictEqual(companion.isMilestoneConfirmed(player, "special_delivery"), false, "Mismatched playerId must be ignored");

    // 3. Valid Server origin ACK confirms and persists milestone 10
    dispatchScriptEvent(
      "ba:completed",
      JSON.stringify({
        id: "server_milestones:special_delivery",
        tab: "server_milestones",
        frame: "task",
        playerId: "p10",
        player: "AckTarget",
      })
    );
    assert.strictEqual(companion.isMilestoneConfirmed(player, "special_delivery"), true, "Valid server ACK must confirm milestone 10");
    const rawProps1 = player._props.get(CONFIRMED_MILESTONES_PROPERTY) as string;
    assert.ok(rawProps1.includes("special_delivery"), "Confirmed milestone must be persisted to dynamic property");

    // 4. Duplicate ACK is idempotent
    dispatchScriptEvent(
      "ba:completed",
      JSON.stringify({
        id: "server_milestones:special_delivery",
        tab: "server_milestones",
        frame: "task",
        playerId: "p10",
        player: "AckTarget",
      })
    );
    assert.strictEqual(companion.isMilestoneConfirmed(player, "special_delivery"), true);

    // 5. Milestone 8 pending flag clearance semantics preserved
    assert.strictEqual(accounts.get("p10")?.firstListingMilestonePending, true, "M8 pending flag remains true before M8 ACK");
    dispatchScriptEvent(
      "ba:completed",
      JSON.stringify({
        id: "server_milestones:open_for_business",
        tab: "server_milestones",
        frame: "goal",
        playerId: "p10",
        player: "AckTarget",
      })
    );
    assert.strictEqual(accounts.get("p10")?.firstListingMilestonePending, false, "M8 ACK must clear firstListingMilestonePending");
    assert.strictEqual(companion.isMilestoneConfirmed(player, "open_for_business"), true);
  });
});
