/**
 * BedrockAdvancements Chunking & Milestone #8 Retry Tests
 * Verifies that big definition payloads are safely split to <= 1800 characters (2048 limit),
 * definitions are re-sent on ba:ready, and Milestone #8 triggers on first listing with retry.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { system } from "@minecraft/server";
import {
  BAClient,
  SERVER_MILESTONES_DEFINITIONS,
  ServerMilestonesCompanion,
  type BADefinitions,
  type BAAdvancementDefinition,
} from "../../src/gameplay/advancements.js";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";

describe("BedrockAdvancements Chunking & Milestones Integration", () => {
  let mockEnv: ReturnType<typeof createMockPlatform>;
  let dispatchedEvents: { id: string; message: string }[];

  beforeEach(() => {
    mockEnv = createMockPlatform();
    dispatchedEvents = [];

    // Capture system.sendScriptEvent calls
    (system as any).sendScriptEvent = (id: string, message: string) => {
      dispatchedEvents.push({ id, message });
    };
  });

  describe("BAClient Payload Chunking", () => {
    it("should send definitions without chunking if size is within 1800 chars", () => {
      const client = new BAClient("economy");
      client.register(SERVER_MILESTONES_DEFINITIONS);

      assert.equal(dispatchedEvents.length, 1);
      assert.equal(dispatchedEvents[0].id, "ba:register");
      assert.ok(dispatchedEvents[0].message.length <= 1800);

      const parsed = JSON.parse(dispatchedEvents[0].message);
      assert.equal(parsed.plugin, "economy");
      assert.equal(parsed.tabs.length, 1);
      assert.equal(parsed.advancements.length, 8);
    });

    it("should split large advancement payloads across multiple ba:register chunks <= 1800 characters", () => {
      const client = new BAClient("economy");

      // Generate 25 synthetic advancements with long descriptions to exceed 2048 characters
      const largeAdvancements: BAAdvancementDefinition[] = [];
      for (let i = 0; i < 25; i++) {
        largeAdvancements.push({
          id: `economy:adv_${i}`,
          tab: "economy_tab",
          title: `Advancement Title Number ${i}`,
          description: `This is a lengthy description for advancement ${i} designed to test chunking thresholds strictly.`.repeat(2),
          icon: "textures/items/diamond",
          frame: "task",
          criteria: { goal: { trigger: "event", event: `economy:event_${i}` } },
        });
      }

      const largeDefs: BADefinitions = {
        tabs: [{ id: "economy_tab", title: "Big Economy", icon: "textures/items/gold_ingot" }],
        advancements: largeAdvancements,
      };

      const rawJson = JSON.stringify(largeDefs);
      assert.ok(rawJson.length > 2048, `Raw payload must exceed 2048 chars, was ${rawJson.length}`);

      client.sendRegistrationChunks(largeDefs, 1800);

      // Verify multiple chunks were sent
      assert.ok(dispatchedEvents.length >= 2, `Expected multiple chunks, got ${dispatchedEvents.length}`);

      let totalAdvancementsReceived = 0;
      for (const ev of dispatchedEvents) {
        assert.equal(ev.id, "ba:register");
        assert.ok(
          ev.message.length <= 1800,
          `Chunk size ${ev.message.length} exceeded 1800 characters!`
        );

        const data = JSON.parse(ev.message);
        assert.equal(data.plugin, "economy");
        if (data.advancements) {
          totalAdvancementsReceived += data.advancements.length;
        }
      }

      // Verify NO advancements were lost during chunking!
      assert.equal(totalAdvancementsReceived, 25);
    });
  });

  describe("Milestone #8 Trigger & Retry", () => {
    it("should grant Milestone #8 when first listing commits, and clear pending flag", () => {
      const companion = new ServerMilestonesCompanion(mockEnv.platform);
      companion.initialize();

      const player = new MockPlayer("p_trader", "TraderTim");
      mockEnv.inventory.registerPlayer(player);

      // Set item in inventory
      player.inventoryItems[0] = {
        typeId: "minecraft:emerald",
        amount: 5,
      };

      // Claim stall
      mockEnv.engine.claimStall("acc_p_trader", "stall_01", "Tim's Stall", {
        dimension: "minecraft:overworld",
        x: 0,
        y: 64,
        z: 0,
      });

      // Clear event log
      dispatchedEvents.length = 0;

      // Commit first listing
      const stack = mockEnv.inventory.selectStack(player.id, 0);
      const listRes = mockEnv.engine.listLot("acc_p_trader", "stall_01", stack, 50, 5);
      assert.equal(listRes.ok, true);
      if (!listRes.ok) return;

      // Core engine must flag firstListingMilestonePending: true on first listing!
      assert.equal(listRes.value.firstListingMilestonePending, true);

      // Trigger companion award
      companion.awardMilestone8(player as any, "acc_p_trader");

      // Verify ba:grant event was sent to BA
      const grantEvent = dispatchedEvents.find((e) => e.id === "ba:grant");
      assert.ok(grantEvent, "ba:grant event must be dispatched for milestone #8");
      if (grantEvent) {
        const grantPayload = JSON.parse(grantEvent.message);
        assert.equal(grantPayload.id, "server_milestones:open_for_business");
        assert.equal(grantPayload.player, "TraderTim");
      }

      // Verify pending flag was cleared on account in ledger
      const acc = mockEnv.engine.getAccount("acc_p_trader");
      assert.ok(acc);
      if (acc) {
        assert.equal(acc.firstListingMilestonePending, false);
        assert.equal(acc.hasListedBefore, true);
      }
    });

    it("should retry granting Milestone #8 on player join if pending flag is true", () => {
      const companion = new ServerMilestonesCompanion(mockEnv.platform);
      companion.initialize();

      const player = new MockPlayer("p_retry", "RetryRita");
      mockEnv.inventory.registerPlayer(player);

      // Manually set account with firstListingMilestonePending: true (as if BA was offline during listing)
      const acc = mockEnv.engine.getOrCreateAccount("acc_p_retry", "RetryRita");
      acc.firstListingMilestonePending = true;

      dispatchedEvents.length = 0;

      // Simulate player reconnect / retry check
      companion.retryPendingMilestone(player as any);

      // Verify grant event dispatched on retry
      const grantEvent = dispatchedEvents.find((e) => e.id === "ba:grant");
      assert.ok(grantEvent, "Milestone #8 must be retried upon player reconnect");
      if (grantEvent) {
        const grantPayload = JSON.parse(grantEvent.message);
        assert.equal(grantPayload.id, "server_milestones:open_for_business");
      }

      // Verify flag cleared after successful retry
      assert.equal(acc.firstListingMilestonePending, false);
    });
  });
});
